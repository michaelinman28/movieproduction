-- Hardening pass (2026-12-04).
--
-- 1. Database functions can't be called directly by anyone who isn't signed in,
--    except the three behind the call sheet links. Two helpers that answered yes/no
--    about any project (is budgeting on? is script import on?) can't be called
--    directly at all; the security rules still use them.
-- 2. Every function runs with a fixed search_path.
-- 3. Phones and emails show only to the person, their company's admins and people
--    on a project with them. Names stay visible across the company. The API reads
--    people through the "people" view, which blanks the contact details others
--    shouldn't see; profiles' email and phone columns aren't readable directly.
-- 4. A day's shared call sheet link stops working when whoever turned it on is no
--    longer crew on the project. Shared and personal links stop working a week
--    after the shoot day.
-- 5. Deleting an account no longer fails because the person created a company,
--    project or task (created_by is cleared instead).
-- 6. Indexes for the foreign keys the security rules look up by person.

-- 1. Who can call functions ------------------------------------------------------
do $$
declare f record; keep oid[];
begin
  -- Remember which functions signed-in people can call now, so revoking PUBLIC
  -- doesn't take any of them away.
  select coalesce(array_agg(p.oid), '{}') into keep from pg_proc p
  where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute');
  revoke execute on all functions in schema public from public, anon;
  for f in select p.oid::regprocedure as sig from pg_proc p where p.oid = any(keep) loop
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end;
$$;
revoke execute on function public.budget_on(uuid) from authenticated;
revoke execute on function public.script_on(uuid) from authenticated;
-- The call sheet links are opened without signing in.
grant execute on function public.call_sheet_for_link(uuid) to anon;
grant execute on function public.confirm_call_sheet_link(uuid) to anon;
grant execute on function public.call_sheet_for_share(uuid) to anon;

-- Functions added later: signed-in people can call them, others can't unless a
-- migration grants it (as above for the links).
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges in schema public grant execute on functions to authenticated;

-- 2. Fixed search_path -----------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
  loop
    execute format('alter function %s set search_path = public', f.sig);
  end loop;
end;
$$;

-- 3. Contact details --------------------------------------------------------------
-- Whether the signed-in person may see someone's phones and emails.
create or replace function public.can_see_contact(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select other = auth.uid()
    or public.is_admin_of_person(other)
    or exists (select 1 from project_members a join project_members b on b.project_id = a.project_id
               where a.user_id = auth.uid() and b.user_id = other);
$$;
revoke execute on function public.can_see_contact(uuid) from public, anon;
grant execute on function public.can_see_contact(uuid) to authenticated;

-- Everyone you share a company with, with contact details only where you may see them.
create or replace view public.people with (security_barrier) as
  select p.id, p.full_name, p.nickname, p.has_account, p.avatar_url, p.created_at,
    case when public.can_see_contact(p.id) then p.email end as email,
    case when public.can_see_contact(p.id) then p.phone end as phone
  from public.profiles p
  where p.id = auth.uid() or public.shares_company_with(p.id);
revoke all on public.people from public, anon, authenticated;
grant select on public.people to authenticated;

-- profiles' email and phone can be changed (by the rules on profiles) but not read
-- directly: read them through "people". A column added to profiles later: run
-- "select public.hide_contact_columns();" again.
create or replace function public.hide_contact_columns()
returns void language plpgsql set search_path = public as $$
declare cols text;
begin
  revoke select on public.profiles from anon, authenticated;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name not in ('email', 'phone');
  execute format('grant select (%s) on public.profiles to authenticated', cols);
end;
$$;
revoke all on function public.hide_contact_columns() from public, anon, authenticated;
select public.hide_contact_columns();

-- Extra phones and emails follow the same rule.
drop policy if exists person_contacts_select on public.person_contacts;
create policy person_contacts_select on public.person_contacts for select to authenticated
  using (public.can_see_contact(user_id));

-- 4. Call sheet links ------------------------------------------------------------
-- Links for days before this date no longer work: a week after the shoot day.
create or replace function public.link_cutoff()
returns date language sql stable set search_path = public as $$ select current_date - 7 $$;
revoke execute on function public.link_cutoff() from public, anon, authenticated;

alter table public.shoot_days
  add column if not exists share_by uuid references public.profiles(id) on update cascade on delete set null;
create index if not exists shoot_days_share_by_idx on public.shoot_days (share_by) where share_by is not null;

-- Who turned the link on is set only by share_call_sheet(), like the link itself.
create or replace function public.keep_shoot_day_share()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_setting('mp.sharing', true) is distinct from 'on' then
    if tg_op = 'INSERT' then
      new.share_token := null;
      new.share_phones := false;
      new.share_by := null;
    else
      new.share_token := old.share_token;
      new.share_phones := old.share_phones;
      new.share_by := old.share_by;
    end if;
  end if;
  return new;
end;
$$;

-- Links that are on now belong to whoever last turned them on or changed them
-- (from the activity log), or else whoever sent the sheet.
update public.shoot_days s set share_by = coalesce(
  (select l.actor_id from public.audit_log l
   where l.table_name = 'shoot_days' and l.row_key = s.id::text and l.changed && array['shared_link', 'shared_link_phones']
     and l.actor_id is not null
   order by l.id desc limit 1),
  s.sent_by, s.created_by)
where s.share_token is not null and s.share_by is null;

do $$
declare src text;
  old_set constant text := $r$update shoot_days set share_token = tok, share_phones = ph where id = day;$r$;
  new_set constant text := $r$update shoot_days set share_token = tok, share_phones = ph, share_by = case when tok is null then null else auth.uid() end where id = day;$r$;
  old_found constant text := $r$if not found or d.version = 0 then return null; end if;$r$;
  new_found constant text := $r$if not found or d.version = 0 then return null; end if;
  -- The link stops working a week after the day, or once whoever turned it on
  -- is no longer crew on the project.
  if d.shoot_date < link_cutoff() then return null; end if;
  if d.share_by is null or not person_can_access_project(d.share_by, d.project_id)
     or project_view_of(d.project_id, d.share_by) not in ('crew', 'both') then return null; end if;$r$;
  old_link constant text := $r$if d.version = 0 then return null; end if;$r$;
  new_link constant text := $r$if d.version = 0 then return null; end if;
  -- Personal links stop working a week after the day.
  if d.shoot_date < link_cutoff() then return null; end if;$r$;
  old_confirm constant text := $r$if day is null or v = 0 then$r$;
  new_confirm constant text := $r$if day is null or v = 0 or (select shoot_date from shoot_days where id = day) < link_cutoff() then$r$;
  old_audit constant text := $r$- 'share_phones' end;$r$;
  new_audit constant text := $r$- 'share_phones' - 'share_by' end;$r$;
  function_name text; old_text text; new_text text; times int;
begin
  for function_name, old_text, new_text, times in values
    ('share_call_sheet(uuid, boolean, boolean, boolean)', old_set, new_set, 1),
    ('call_sheet_for_share(uuid)', old_found, new_found, 1),
    ('call_sheet_for_link(uuid)', old_link, new_link, 1),
    ('confirm_call_sheet_link(uuid)', old_confirm, new_confirm, 1),
    ('audit_row()', old_audit, new_audit, 2)
  loop
    src := pg_get_functiondef(('public.' || function_name)::regprocedure);
    if (length(src) - length(replace(src, old_text, ''))) / length(old_text) <> times then
      raise exception '% changed; update the hardening migration', function_name;
    end if;
    execute replace(src, old_text, new_text);
  end loop;
end;
$$;
-- Column privileges are per column: grant the new one too (share_token stays hidden).
select public.hide_share_token();

-- 5. Deleting an account ---------------------------------------------------------
alter table public.companies alter column created_by drop not null;
alter table public.projects alter column created_by drop not null;
alter table public.tasks alter column created_by drop not null;
alter table public.companies drop constraint companies_created_by_fkey,
  add constraint companies_created_by_fkey foreign key (created_by) references public.profiles(id) on update cascade on delete set null;
alter table public.projects drop constraint projects_created_by_fkey,
  add constraint projects_created_by_fkey foreign key (created_by) references public.profiles(id) on update cascade on delete set null;
alter table public.tasks drop constraint tasks_created_by_fkey,
  add constraint tasks_created_by_fkey foreign key (created_by) references public.profiles(id) on update cascade on delete set null;

-- 6. Indexes ---------------------------------------------------------------------
create index if not exists company_members_user_idx on public.company_members (user_id);
create index if not exists project_members_user_idx on public.project_members (user_id);
create index if not exists company_member_roles_role_idx on public.company_member_roles (role_id);
create index if not exists project_member_roles_role_idx on public.project_member_roles (role_id);
create index if not exists journal_entry_shares_user_idx on public.journal_entry_shares (user_id);
create index if not exists roles_company_idx on public.roles (company_id);
create index if not exists alerts_project_idx on public.alerts (project_id);
create index if not exists shoot_day_calls_member_idx on public.shoot_day_calls (project_id, user_id);
