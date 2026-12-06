-- Which alerts reach you (Material redesign: the Alerts section on Your profile).
-- profiles.alert_mutes lists the kinds of alert a person has turned off; an alert of a kind
-- they've turned off isn't made at all (not under the bell, not by email). Only the person
-- chooses, like email_alerts. The groups:
--   mentioned       someone @mentions you
--   task_assigned   someone gives you a task
--   journal_shared  someone shares a journal entry with you
--   expenses        expenses to approve, and yours approved, rejected or paid
--   budget          budget accounts reaching the warning or over-budget level, or projected over
--   call_reminder   someone asks you to confirm your call
alter table public.profiles add column if not exists alert_mutes text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_alert_mutes_known;
alter table public.profiles add constraint profiles_alert_mutes_known
  check (alert_mutes <@ array['mentioned', 'task_assigned', 'journal_shared', 'expenses', 'budget', 'call_reminder']::text[]);
select public.hide_contact_columns();

-- Only the person changes which alerts they get.
do $$
declare src text;
begin
  src := pg_get_functiondef('public.guard_profile_update()'::regprocedure);
  src := replace(src, $r$    if new.email_alerts is distinct from old.email_alerts and old.id <> auth.uid() then$r$,
    $r$    if new.alert_mutes is distinct from old.alert_mutes and old.id <> auth.uid() then
      raise exception 'Only the person can choose which alerts they get';
    end if;
    if new.email_alerts is distinct from old.email_alerts and old.id <> auth.uid() then$r$);
  if src not like '%alert_mutes%' then
    raise exception 'guard_profile_update changed; update the alert choices migration';
  end if;
  execute src;
end;
$$;

-- The group an alert kind belongs to.
create or replace function public.alert_group(kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when kind in ('expense_submitted', 'expense_reviewed') then 'expenses'
    when kind like 'budget\_%' then 'budget'
    else kind end
$$;

-- An alert of a kind its person has turned off is never made.
create or replace function public.skip_muted_alert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and public.alert_group(new.kind) = any (p.alert_mutes)) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists alerts_skip_muted on public.alerts;
create trigger alerts_skip_muted before insert on public.alerts
  for each row execute function public.skip_muted_alert();
revoke all on function public.skip_muted_alert() from public, anon, authenticated;
