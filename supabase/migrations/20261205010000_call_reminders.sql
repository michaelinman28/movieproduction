-- Call sheet reminders ("Remind the 3" on the Overview's Up next card): anyone who can send
-- a day's call sheet can remind the people called that day who haven't confirmed the latest
-- version yet. Each gets an alert (and, with alert emails on, an email) that opens the day.

alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check check (kind in (
  'journal_shared', 'task_assigned', 'mentioned', 'expense_submitted', 'expense_reviewed',
  'budget_warning', 'budget_over', 'budget_projected', 'call_reminder'));

-- Returns how many people were reminded.
create or replace function public.remind_unconfirmed(day uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare d record; n integer;
begin
  select id, project_id, version into d from shoot_days where id = day and can_access_project(project_id);
  if d.id is null then raise exception 'Not found, or you do not have access to it' using errcode = '42501'; end if;
  if d.version = 0 then raise exception 'Send the call sheet before reminding anyone'; end if;
  insert into alerts (user_id, kind, project_id, item_id, actor_id)
  select c.user_id, 'call_reminder', d.project_id, d.id, auth.uid()
    from shoot_day_calls c join profiles p on p.id = c.user_id
   where c.shoot_day_id = d.id and c.confirmed_version < d.version and p.has_account and c.user_id <> auth.uid()
  on conflict (user_id, kind, item_id) do update set created_at = now(), read_at = null, actor_id = excluded.actor_id, emailed_at = null;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.remind_unconfirmed(uuid) from public, anon;
grant execute on function public.remind_unconfirmed(uuid) to authenticated;

-- The reminder's line in alert emails.
do $$
declare src text;
begin
  src := pg_get_functiondef('public.alert_email_text(public.alerts)'::regprocedure);
  src := replace(src, $r$    else 'You have a new alert' end$r$, $r$    when 'call_reminder' then coalesce(who, 'Someone') || ' asked you to confirm your call'
      || coalesce(' for ' || (select to_char(shoot_date, 'Dy Mon FMDD') from shoot_days where id = a.item_id), '')
    else 'You have a new alert' end$r$);
  if src not like '%call_reminder%' then
    raise exception 'alert_email_text changed; update the call reminders migration';
  end if;
  execute src;
end;
$$;
revoke all on function public.alert_email_text(public.alerts) from public, anon, authenticated;
