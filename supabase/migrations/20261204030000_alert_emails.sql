-- Alert emails: the alerts under the bell also arrive by email, a few minutes after they
-- happen, gathered into one email per person.
--
-- * Each person turns them on or off on their profile (profiles.email_alerts, on by
--   default). Only the person can change it, not their admin.
-- * Every 5 minutes a scheduled job (pg_cron) gathers each person's unread alerts that
--   haven't been emailed yet and are at least 2 minutes old (so an alert that comes and
--   goes, like a budget level, or a task given and taken back, isn't emailed), and posts
--   them to the API (pg_net), which sends the emails through the app's mail server.
-- * An alert that comes back (it's given again) is emailed again. Alerts more than a day
--   old are never emailed, so turning emails on doesn't send a backlog.
-- * The API's address and a shared secret live in Supabase Vault (alert_email_url,
--   alert_email_secret); the API checks the secret (ALERT_EMAIL_SECRET). Until both are
--   set, the job does nothing.

alter table public.alerts add column if not exists emailed_at timestamptz;
alter table public.profiles add column if not exists email_alerts boolean not null default true;
select public.hide_contact_columns();

-- Only the person changes whether they get alert emails.
create or replace function public.guard_profile_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.email is distinct from old.email then
      if old.has_account then
        raise exception 'Your email is your sign-in. Change it on your profile, and confirm it from the email we send.';
      end if;
      new.email := public.check_email(new.email);
      if new.email is null then raise exception 'An email is needed, so they can be invited'; end if;
    end if;
    if new.id <> old.id or new.created_at <> old.created_at or new.has_account <> old.has_account then
      raise exception 'That can''t be changed';
    end if;
    if new.avatar_url is distinct from old.avatar_url and old.id <> auth.uid() then
      raise exception 'Only the person can change their picture';
    end if;
    if new.email_alerts is distinct from old.email_alerts and old.id <> auth.uid() then
      raise exception 'Only the person can choose whether they get alert emails';
    end if;
  end if;
  new.full_name := nullif(trim(new.full_name), '');
  new.nickname := nullif(trim(new.nickname), '');
  new.phone := nullif(trim(new.phone), '');
  return new;
end;
$$;

-- The read-mark rule also lets the email mark through (it's set by the job, not by people).
create or replace function public.alerts_only_read()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.user_id, new.kind, new.project_id, new.item_id, new.actor_id, new.created_at, new.source, new.target_id, new.emailed_at)
     is distinct from (old.user_id, old.kind, old.project_id, old.item_id, old.actor_id, old.created_at, old.source, old.target_id, old.emailed_at)
     and current_user = 'authenticated' then
    raise exception 'Only an alert''s read mark can be changed';
  end if;
  return new;
end;
$$;

-- Nothing already there gets emailed.
update public.alerts set emailed_at = now() where emailed_at is null;

-- One line of plain text saying what an alert is about.
create or replace function public.alert_email_text(a public.alerts)
returns text language sql stable security definer set search_path = public as $$
  select case a.kind
    when 'journal_shared' then coalesce(who, 'Someone') || ' shared a journal entry with you'
      || coalesce(': ' || nullif((select title from journal_entries where id = a.item_id), ''), '')
    when 'task_assigned' then coalesce(who, 'Someone') || ' gave you a task'
      || coalesce(': ' || (select title from tasks where id = a.item_id), '')
    when 'mentioned' then coalesce(who, 'Someone') || ' mentioned you in a note'
      || case a.source
           when 'task' then coalesce(' on the task ' || (select title from tasks where id = a.target_id), ' on a task')
           when 'scene' then coalesce(' on scene ' || (select number from scenes where id = a.target_id), ' on a scene')
           when 'character' then coalesce(' on ' || (select name from characters where id = a.target_id), ' on a character')
           when 'element' then coalesce(' on ' || (select name from elements where id = a.target_id), ' on an element')
           when 'shoot_day' then coalesce(' on the ' || (select to_char(shoot_date, 'Mon FMDD') from shoot_days where id = a.target_id) || ' shoot day', ' on a shoot day')
           when 'team' then ' on the Team page'
           when 'journal' then ' in the journal'
           when 'budget' then ' on the budget'
           when 'expense' then ' on an expense'
           when 'purchase_order' then ' on a purchase order'
           when 'petty_cash' then ' on a petty cash float'
           when 'funding' then ' on a funding source'
           else '' end
    when 'expense_submitted' then coalesce(who, 'Someone') || ' sent an expense for review'
      || coalesce(': ' || (select description from expenses where id = a.item_id), '')
    when 'expense_reviewed' then coalesce(who, 'Someone') || ' reviewed your expense'
      || coalesce(': ' || (select description || ' (' || replace(status, '_', ' ') || ')' from expenses where id = a.item_id), '')
    when 'budget_warning' then 'Budget account ' || coalesce(acct, '') || ' has reached its warning level'
    when 'budget_over' then 'Budget account ' || coalesce(acct, '') || ' is at or over its budget'
    when 'budget_projected' then 'Budget account ' || coalesce(acct, '') || ' is projected to go over its budget'
    else 'You have a new alert' end
  from (select
    (select coalesce(nullif(trim(nickname), ''), nullif(trim(full_name), '')) from profiles where id = a.actor_id) as who,
    (select trim(coalesce(number || ' ', '') || name) from budget_accounts where id = a.item_id) as acct) x;
$$;
revoke all on function public.alert_email_text(public.alerts) from public, anon, authenticated;

-- Gathers the alerts to email, one entry per person, and marks them emailed.
create or replace function public.alert_email_batch()
returns jsonb language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  with due as (
    select a.* from alerts a
    join profiles p on p.id = a.user_id
    where a.read_at is null
      and (a.emailed_at is null or a.emailed_at < a.created_at)
      and a.created_at <= now() - interval '2 minutes'
      and a.created_at > now() - interval '1 day'
      and p.has_account and p.email_alerts and p.email is not null
    order by a.created_at
    limit 500
  ), marked as (
    update alerts a set emailed_at = now() from due where a.id = due.id returning a.id
  )
  select coalesce(jsonb_agg(person order by person->>'to'), '[]'::jsonb) into out from (
    select jsonb_build_object(
      'to', p.email,
      'name', coalesce(nullif(trim(p.nickname), ''), nullif(split_part(trim(p.full_name), ' ', 1), '')),
      'alerts', jsonb_agg(jsonb_build_object(
        'text', alert_email_text(row(d.*)::alerts),
        'project', (select name from projects where id = d.project_id)
      ) order by d.created_at)) as person
    from due d join profiles p on p.id = d.user_id
    group by p.id, p.email, p.nickname, p.full_name
  ) x;
  return out;
end;
$$;
revoke all on function public.alert_email_batch() from public, anon, authenticated;

-- Run by the schedule: posts the batch to the API, which sends the emails.
create or replace function public.send_alert_emails()
returns void language plpgsql security definer set search_path = public as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'alert_email_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'alert_email_secret');
  batch jsonb;
begin
  if url is null or secret is null then return; end if;
  batch := public.alert_email_batch();
  if jsonb_array_length(batch) = 0 then return; end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('people', batch),
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Alert-Secret', secret),
    timeout_milliseconds := 60000);
end;
$$;
revoke all on function public.send_alert_emails() from public, anon, authenticated;

-- The schedule, where the database has pg_cron and pg_net (Supabase does; the tests don't).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_net';
    execute 'create extension if not exists pg_cron';
    execute $q$select cron.schedule('alert-emails', '*/5 * * * *', 'select public.send_alert_emails()')$q$;
  end if;
end;
$$;
