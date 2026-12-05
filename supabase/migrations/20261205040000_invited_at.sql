-- When someone without an account was last sent an invite from the app (Material redesign:
-- the Team page shows them as "Invited" with the date, rather than "No login").
-- Set by whoever sends it (the person themselves, or an admin of a company they're in:
-- the same rule as changing their name), through PATCH /people/{id} { invited: true }.
alter table public.profiles add column if not exists invited_at timestamptz;
select public.hide_contact_columns();

create or replace view public.people with (security_barrier) as
  select p.id, p.full_name, p.nickname, p.has_account, p.avatar_url, p.created_at,
    case when public.can_see_contact(p.id) then p.email end as email,
    case when public.can_see_contact(p.id) then p.phone end as phone,
    p.invited_at
  from public.profiles p
  where p.id = auth.uid() or public.shares_company_with(p.id);
revoke all on public.people from public, anon, authenticated;
grant select on public.people to authenticated;
