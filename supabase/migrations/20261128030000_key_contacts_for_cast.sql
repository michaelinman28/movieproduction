-- When a project shows phone numbers on all call sheets, people who are only cast see the
-- day's key contacts too (with their phones), in the app and on their personal link. They
-- still see no one else's call. Key contacts are the people called that day with one of these
-- project roles; keep the list the same as KEY_ROLES in src/components/CallSheetDocument.tsx.
create or replace function public.is_key_contact(pid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects p
    join project_member_roles m on m.project_id = p.id and m.user_id = uid
    join roles r on r.id = m.role_id
    where p.id = pid and p.call_sheet_phones
      and r.name in ('Producer', 'Line Producer', 'Production Manager', 'Director', '1st Assistant Director',
                     '2nd Assistant Director', 'Production Coordinator', 'Location Manager'));
$$;
revoke all on function public.is_key_contact(uuid, uuid) from public, anon;
grant execute on function public.is_key_contact(uuid, uuid) to authenticated;

-- In the app: cast see their own call, plus the key contacts' calls when phones are on.
drop policy if exists shoot_day_calls_select on public.shoot_day_calls;
create policy shoot_day_calls_select on public.shoot_day_calls for select to authenticated
  using (public.can_access_project(project_id)
         and (user_id = auth.uid() or public.is_project_crew(project_id) or public.is_key_contact(project_id, user_id)));

-- On personal links: the same.
do $$
declare src text;
  old_filter constant text := $r$(c.user_id = me.user_id or project_view_of(d.project_id, me.user_id) in ('crew', 'both'))$r$;
  new_filter constant text := $r$(c.user_id = me.user_id or project_view_of(d.project_id, me.user_id) in ('crew', 'both') or is_key_contact(d.project_id, c.user_id))$r$;
begin
  src := pg_get_functiondef('public.call_sheet_for_link(uuid)'::regprocedure);
  if (length(src) - length(replace(src, old_filter, ''))) / length(old_filter) <> 2 then
    raise exception 'call_sheet_for_link changed; update the key contacts for cast migration';
  end if;
  execute replace(src, old_filter, new_filter);
end;
$$;
