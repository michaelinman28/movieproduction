-- Budgeting, phase 2 (part 1): spending.
--
-- Expenses are money out. Each is coded to one of the project's budget accounts (the
-- chart shared by every version, so a new version never orphans them) and paid to a
-- vendor from the company's list or to someone on the project. Approved and paid
-- expenses add to their account's Actual, on top of anything typed straight into it.
--
-- Who does what:
-- * Managers (company admins and people given Manager) add, change, approve, reject,
--   mark paid and delete any expense, and look after the company's vendors.
-- * Viewers read expenses and vendors.
-- * Submitters add their own expenses (from their phone) and see only their own. While an
--   expense waits (Submitted) they may change or delete it; after that only a Manager can.
-- * Everyone else sees nothing, and nobody sees anything while budgeting is off.
--
-- Alerts: a submitted expense alerts the project's Managers; approving, rejecting or
-- marking it paid alerts whoever submitted it. @ mentions in an expense's notes alert
-- people who can read the budget, and the submitter.

-- ---- Who has budget access anywhere in a company (for its vendor list) -----------------

create or replace function public.company_budget_level(cid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not coalesce((select budgeting_enabled from companies where id = cid), false) then null
    when is_company_admin(cid) then 'manager'
    else (select a.level from project_budget_access a join projects p on p.id = a.project_id
          where p.company_id = cid and p.budgeting_enabled and a.user_id = auth.uid()
          order by case a.level when 'manager' then 1 when 'viewer' then 2 else 3 end limit 1)
  end;
$$;
grant execute on function public.company_budget_level(uuid) to authenticated;

-- ---- Vendors ------------------------------------------------------------------------------

create table if not exists public.vendors (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies (id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 120),
  contact_name text check (contact_name is null or length(contact_name) <= 120),
  email        text check (email is null or length(email) <= 254),
  phone        text check (phone is null or length(phone) <= 30),
  -- A W-9 (or the local equivalent) is on file. The tax ID itself is never stored here.
  w9_collected boolean not null default false,
  created_by   uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists vendors_name_idx on public.vendors (company_id, lower(trim(name)));

create or replace function public.tidy_vendor()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := trim(new.name);
  new.contact_name := nullif(trim(new.contact_name), '');
  new.phone := public.format_phone(nullif(trim(new.phone), ''));
  new.email := public.check_email(nullif(trim(new.email), ''));
  new.updated_at := now();
  if exists (select 1 from vendors where company_id = new.company_id and id <> new.id and lower(name) = lower(new.name)) then
    raise exception 'There is already a vendor called %', new.name;
  end if;
  return new;
end;
$$;
drop trigger if exists vendors_tidy on public.vendors;
create trigger vendors_tidy before insert or update on public.vendors
  for each row execute function public.tidy_vendor();

alter table public.vendors enable row level security;
drop policy if exists vendors_select on public.vendors;
create policy vendors_select on public.vendors for select to authenticated using (public.company_budget_level(company_id) is not null);
-- Anyone with budget access can add one (a submitter paying somewhere new).
drop policy if exists vendors_insert on public.vendors;
create policy vendors_insert on public.vendors for insert to authenticated with check (public.company_budget_level(company_id) is not null);
drop policy if exists vendors_update on public.vendors;
create policy vendors_update on public.vendors for update to authenticated
  using (public.company_budget_level(company_id) = 'manager') with check (public.company_budget_level(company_id) = 'manager');
drop policy if exists vendors_delete on public.vendors;
create policy vendors_delete on public.vendors for delete to authenticated using (public.company_budget_level(company_id) = 'manager');
grant select, insert, update, delete on public.vendors to authenticated;

-- ---- Expenses -----------------------------------------------------------------------------

create table if not exists public.expenses (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  -- Blank while a submitter doesn't know; a Manager codes it before approving.
  account_id   uuid references public.budget_accounts (id) on delete restrict,
  spent_on     date not null default current_date,
  description  text not null check (length(trim(description)) between 1 and 200),
  -- The whole amount paid, tax included. A refund is negative.
  amount       numeric(14, 2) not null default 0,
  tax          numeric(14, 2),
  vendor_id    uuid references public.vendors (id) on delete restrict,
  person_id    uuid references public.profiles (id) on update cascade on delete set null,
  method       text check (method in ('card', 'cash', 'check', 'transfer', 'app', 'petty_cash', 'other')),
  status       text not null default 'submitted' check (status in ('submitted', 'approved', 'paid', 'rejected')),
  notes        text check (notes is null or length(notes) <= 3000),
  submitted_by uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  reviewed_by  uuid references public.profiles (id) on update cascade on delete set null,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (vendor_id is null or person_id is null)
);
create index if not exists expenses_project_idx on public.expenses (project_id, spent_on desc);
create index if not exists expenses_account_idx on public.expenses (account_id);
create index if not exists expenses_vendor_idx on public.expenses (vendor_id);

-- What every expense must be, whoever writes it.
create or replace function public.check_expense()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.description := trim(new.description);
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.project_id <> old.project_id then raise exception 'An expense can''t move to another project'; end if;
  if new.account_id is not null and (select project_id from budget_accounts where id = new.account_id) is distinct from new.project_id then
    raise exception 'That budget account belongs to another project';
  end if;
  if new.vendor_id is not null and (select company_id from vendors where id = new.vendor_id) is distinct from project_company(new.project_id) then
    raise exception 'That vendor belongs to another company';
  end if;
  return new;
end;
$$;
drop trigger if exists expenses_check on public.expenses;
create trigger expenses_check before insert or update on public.expenses
  for each row execute function public.check_expense();

-- What the person saving may do (not checked when a waiting profile is claimed and its id
-- follows into these links).
create or replace function public.expense_rules()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.person_id is not null and (tg_op = 'INSERT' or new.person_id is distinct from old.person_id)
     and not public.person_can_access_project(new.person_id, new.project_id) then
    raise exception 'Pay someone on the project, or pick a vendor';
  end if;
  if coalesce(public.budget_level(new.project_id), '') <> 'manager' then
    if tg_op = 'UPDATE' and old.status <> 'submitted' then
      raise exception 'This expense has been reviewed. Ask a budget manager to change it.';
    end if;
    if new.status <> 'submitted' then
      raise exception 'Only a budget manager can approve, reject or mark an expense paid';
    end if;
    if tg_op = 'INSERT' then new.submitted_by := auth.uid(); end if;
  end if;
  if tg_op = 'UPDATE' and new.submitted_by is distinct from old.submitted_by then
    raise exception 'Who submitted an expense can''t change';
  end if;
  -- Who approved, rejected or paid it, and when.
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status = 'submitted' then new.reviewed_by := null; new.reviewed_at := null;
    else new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
  else
    new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
  end if;
  return new;
end;
$$;
drop trigger if exists expenses_rules on public.expenses;
create trigger expenses_rules before insert or update on public.expenses
  for each row execute function public.expense_rules();

alter table public.expenses enable row level security;
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select to authenticated using (
  public.can_read_budget(project_id) or (submitted_by = auth.uid() and public.budget_level(project_id) = 'submitter'));
drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses for insert to authenticated with check (
  public.can_edit_budget(project_id) or (submitted_by = auth.uid() and public.budget_level(project_id) = 'submitter'));
drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses for update to authenticated
  using (public.can_edit_budget(project_id) or (submitted_by = auth.uid() and public.budget_level(project_id) = 'submitter'))
  with check (public.can_edit_budget(project_id) or (submitted_by = auth.uid() and public.budget_level(project_id) = 'submitter'));
drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses for delete to authenticated using (
  public.can_edit_budget(project_id) or (submitted_by = auth.uid() and public.budget_level(project_id) = 'submitter' and status = 'submitted'));
grant select, insert, update, delete on public.expenses to authenticated;

-- The project's categories and accounts by name only, for anyone with budget access
-- (submitters pick an account without seeing any budget amounts).
create or replace function public.expense_accounts(pid uuid)
returns table (id uuid, parent_id uuid, number text, name text, sort_order int)
language sql stable security definer set search_path = public as $$
  select a.id, a.parent_id, a.number, a.name, a.sort_order from budget_accounts a
  where a.project_id = pid and public.budget_level(pid) is not null
  order by a.sort_order, a.number;
$$;
revoke all on function public.expense_accounts(uuid) from public, anon;
grant execute on function public.expense_accounts(uuid) to authenticated;

-- What approved and paid expenses add to each account's Actual (readers of the budget).
create or replace function public.budget_spent(pid uuid)
returns table (account_id uuid, amount numeric, n int) language sql stable security invoker set search_path = public as $$
  select e.account_id, sum(e.amount), count(*)::int from expenses e
  where e.project_id = pid and e.account_id is not null and e.status in ('approved', 'paid') and public.can_read_budget(pid)
  group by e.account_id;
$$;
grant execute on function public.budget_spent(uuid) to authenticated;

-- A category or account with expenses can't be deleted either (as with lines and actuals).
create or replace function public.guard_budget_account_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int; ver text;
begin
  if not exists (select 1 from projects where id = old.project_id) then return old; end if;
  select count(*), string_agg(distinct b.name, ', ') into n, ver from budget_lines l join budgets b on b.id = l.budget_id where l.account_id = old.id;
  if n > 0 then
    raise exception '% still has % line% (in %). Delete them first.', old.name, n, case when n = 1 then '' else 's' end, ver;
  end if;
  if coalesce(old.quick_actual, 0) <> 0 then
    raise exception '% has an actual of %. Clear its Actual first.', old.name, old.quick_actual;
  end if;
  select count(*) into n from expenses where account_id = old.id;
  if n > 0 then
    raise exception '% has % expense%. Move them to another account on the Spending page first.', old.name, n, case when n = 1 then '' else 's' end;
  end if;
  return old;
end;
$$;

-- Expenses per account (every status), so the Budget page knows what can be deleted.
create or replace function public.expense_counts(pid uuid)
returns table (account_id uuid, n int) language sql stable security invoker set search_path = public as $$
  select e.account_id, count(*)::int from expenses e where e.project_id = pid and e.account_id is not null group by e.account_id;
$$;
grant execute on function public.expense_counts(uuid) to authenticated;

-- A vendor that's been paid can't be deleted (its expenses would lose who was paid).
create or replace function public.guard_vendor_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from companies where id = old.company_id) then return old; end if;
  select count(*) into n from expenses where vendor_id = old.id;
  if n > 0 then
    raise exception '% is on % expense%. Pick another vendor on those first.', old.name, n, case when n = 1 then '' else 's' end;
  end if;
  return old;
end;
$$;
drop trigger if exists vendors_delete_guard on public.vendors;
create trigger vendors_delete_guard before delete on public.vendors
  for each row execute function public.guard_vendor_delete();

-- ---- Alerts ---------------------------------------------------------------------------------

alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check
  check (kind in ('journal_shared', 'task_assigned', 'mentioned', 'expense_submitted', 'expense_reviewed'));

-- Who manages a project's budget: company admins and people given Manager.
create or replace function public.budget_managers(pid uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select case when not budget_on(pid) then '{}'::uuid[] else coalesce((
    select array_agg(distinct u) from (
      select user_id u from company_members where company_id = project_company(pid) and is_admin
      union
      select user_id from project_budget_access where project_id = pid and level = 'manager'
    ) x), '{}') end;
$$;
revoke all on function public.budget_managers(uuid) from public, anon, authenticated;

create or replace function public.alert_expense()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from alerts where kind in ('expense_submitted', 'expense_reviewed') and item_id = old.id;
    return null;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  -- It no longer waits: the Managers' alerts go. Any earlier review alert goes too.
  delete from alerts where kind in ('expense_submitted', 'expense_reviewed') and item_id = new.id;
  if new.status = 'submitted' then
    -- Waiting for review: tell the Managers, unless a Manager added it themselves.
    if coalesce(budget_level(new.project_id), '') = 'manager' then return null; end if;
    insert into alerts (user_id, kind, project_id, item_id, actor_id)
    select p.id, 'expense_submitted', new.project_id, new.id, coalesce(auth.uid(), new.submitted_by)
    from profiles p where p.id = any (budget_managers(new.project_id)) and p.has_account and p.id is distinct from auth.uid()
    on conflict (user_id, kind, item_id) do update set created_at = now(), read_at = null, actor_id = excluded.actor_id;
  elsif new.submitted_by is not null and new.submitted_by is distinct from auth.uid()
        and coalesce((select has_account from profiles where id = new.submitted_by), false)
        and coalesce(budget_level_of(new.submitted_by, new.project_id), '') <> '' then
    -- Reviewed by someone else: tell whoever submitted it.
    insert into alerts (user_id, kind, project_id, item_id, actor_id)
    values (new.submitted_by, 'expense_reviewed', new.project_id, new.id, auth.uid())
    on conflict (user_id, kind, item_id) do update set created_at = now(), read_at = null, actor_id = excluded.actor_id;
  end if;
  return null;
end;
$$;

-- Someone's (not necessarily the caller's) access to a project's budget.
create or replace function public.budget_level_of(uid uuid, pid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not budget_on(pid) then null
    when exists (select 1 from company_members where company_id = project_company(pid) and user_id = uid and is_admin) then 'manager'
    else (select level from project_budget_access where project_id = pid and user_id = uid)
  end;
$$;
revoke all on function public.budget_level_of(uuid, uuid) from public, anon, authenticated;

drop trigger if exists expenses_alert on public.expenses;
create trigger expenses_alert after insert or update of status or delete on public.expenses
  for each row execute function public.alert_expense();

-- @ mentions in an expense's notes: people who can read the budget, and the submitter.
create or replace function public.mention_alerts_expense()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if not exists (select 1 from projects where id = r.project_id) then return null; end if;
  perform sync_mention_alerts(note_key_id('expenses.notes:' || r.id), 'expense', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end,
    budget_readers(r.project_id) || coalesce(array[r.submitted_by], '{}'::uuid[]));
  return null;
end;
$$;
drop trigger if exists expenses_mention_alerts on public.expenses;
create trigger expenses_mention_alerts after insert or update of notes or delete on public.expenses
  for each row execute function public.mention_alerts_expense();

-- ---- Audit trail ----------------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'vendors' then cid := (r->>'company_id')::uuid; label := r->>'name';
  when 'expenses' then
    pid := (r->>'project_id')::uuid;
    label := concat_ws(': ', to_char((r->>'spent_on')::date, 'Mon FMDD, YYYY'), r->>'description');
  else
    label := null;
  end case;$r$);
  if src not like '%''expenses''%' then
    raise exception 'audit_row changed; update the spending migration';
  end if;
  execute src;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['vendors', 'expenses'] loop
    execute format('drop trigger if exists "Audit change" on public.%I', t);
    execute format('create trigger "Audit change" after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end;
$$;
