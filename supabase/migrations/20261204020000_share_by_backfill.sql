-- The hardening migration's backfill of shoot_days.share_by was undone by the
-- trigger that keeps the shared link's columns (keep_shoot_day_share), so links
-- that were already on had no sharer and stopped working. Fill it in again with
-- the trigger told this is a sharing change.
select set_config('mp.sharing', 'on', true);
update public.shoot_days s set share_by = coalesce(
  (select l.actor_id from public.audit_log l
   where l.table_name = 'shoot_days' and l.row_key = s.id::text and l.changed && array['shared_link', 'shared_link_phones']
     and l.actor_id is not null
   order by l.id desc limit 1),
  s.sent_by, s.created_by)
where s.share_token is not null and s.share_by is null;
select set_config('mp.sharing', 'off', true);
