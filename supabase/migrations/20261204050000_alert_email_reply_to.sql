-- Alert emails follow the company's email settings too (Michael, 2026-12-04): any email
-- the app sends for a company that has a reply-to address sends replies there.
--
-- A person's alerts are now gathered into one email per company (alerts with no project
-- go in an email of their own), so each email can carry that company's send-as name and
-- reply-to address. Without a company reply-to, replies go to whoever caused the alerts
-- when that's one person; otherwise to the app's own address.

create or replace function public.alert_email_batch()
returns jsonb language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  with due as (
    select a.*, pr.company_id from alerts a
    join profiles p on p.id = a.user_id
    left join projects pr on pr.id = a.project_id
    where a.read_at is null
      and (a.emailed_at is null or a.emailed_at < a.created_at)
      and a.created_at <= now() - interval '2 minutes'
      and a.created_at > now() - interval '1 day'
      and p.has_account and p.email_alerts and p.email is not null
    order by a.created_at
    limit 500
  ), marked as (
    update alerts a set emailed_at = now() from due where a.id = due.id returning a.id
  ), grouped as (
    select d.user_id, d.company_id,
      jsonb_agg(jsonb_build_object(
        'text', alert_email_text(row(d.id, d.user_id, d.kind, d.project_id, d.item_id, d.actor_id, d.created_at, d.read_at, d.source, d.target_id, d.emailed_at)::alerts),
        'project', (select name from projects where id = d.project_id)
      ) order by d.created_at) as alerts,
      case when count(distinct d.actor_id) = 1 and count(d.actor_id) = count(*) then min(d.actor_id::text)::uuid end as only_actor
    from due d
    group by d.user_id, d.company_id
  )
  select coalesce(jsonb_agg(e order by e->>'to'), '[]'::jsonb) into out from (
    select jsonb_strip_nulls(jsonb_build_object(
      'to', p.email,
      'name', coalesce(nullif(trim(p.nickname), ''), nullif(split_part(trim(p.full_name), ' ', 1), '')),
      'from_name', c.email_from_name,
      'reply_to', coalesce(c.email_reply_to, case when g.only_actor <> g.user_id then a.email end),
      'reply_name', case when c.email_reply_to is not null then coalesce(c.email_from_name, c.name)
                         when g.only_actor <> g.user_id then coalesce(nullif(trim(a.full_name), ''), a.email) end,
      'alerts', g.alerts)) as e
    from grouped g
    join profiles p on p.id = g.user_id
    left join companies c on c.id = g.company_id
    left join profiles a on a.id = g.only_actor
  ) x;
  return out;
end;
$$;
revoke all on function public.alert_email_batch() from public, anon, authenticated;
