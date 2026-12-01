-- Budgeting, phase 1: the budget builder.
--
-- A company turns budgeting on, then each project can turn it on. A project's budget
-- has one chart of accounts shared by all its versions: sections (the top sheet's
-- groups, such as Above the line), categories in a section (A or 37-00 Director) and
-- accounts in a category (12 or 37-02 2nd Unit Director). Each version (Draft, Bid,
-- Approved, Revised) has its own lines under the accounts: detail lines priced as
-- amount x x x rate, groups of lines, and note lines with no money. Globals are named
-- numbers (Shoot days, Prep weeks) a line's amount can follow; markups (contingency,
-- insurance, production fee) are a percent of chosen sections.
--
-- Money is private: only company admins and the people given Manager or Viewer
-- access on the project see any of it, and only admins and Managers change it.
-- Turning budgeting off (company or project) hides the budget but keeps it.

alter table public.companies add column if not exists budgeting_enabled boolean not null default false;
alter table public.projects add column if not exists budgeting_enabled boolean not null default false;

-- ---- Who sees the budget --------------------------------------------------------------

create table if not exists public.project_budget_access (
  project_id uuid not null,
  user_id    uuid not null,
  level      text not null check (level in ('manager', 'viewer', 'submitter')),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (project_id, user_id) references public.project_members (project_id, user_id) on update cascade on delete cascade
);

create or replace function public.budget_on(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.budgeting_enabled and c.budgeting_enabled
                   from projects p join companies c on c.id = p.company_id where p.id = pid), false);
$$;

-- The caller's access to a project's budget: manager, viewer, submitter, or null.
-- Company admins are always managers. Nobody has access while budgeting is off.
create or replace function public.budget_level(pid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not budget_on(pid) then null
    when is_company_admin(project_company(pid)) then 'manager'
    else (select level from project_budget_access where project_id = pid and user_id = auth.uid())
  end;
$$;

create or replace function public.can_read_budget(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(budget_level(pid) in ('manager', 'viewer'), false);
$$;

create or replace function public.can_edit_budget(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(budget_level(pid) = 'manager', false);
$$;

grant execute on function public.budget_on(uuid), public.budget_level(uuid), public.can_read_budget(uuid), public.can_edit_budget(uuid) to authenticated;

alter table public.project_budget_access enable row level security;
drop policy if exists budget_access_select on public.project_budget_access;
create policy budget_access_select on public.project_budget_access for select to authenticated
  using (user_id = auth.uid() or public.is_company_admin(public.project_company(project_id)));
drop policy if exists budget_access_write on public.project_budget_access;
create policy budget_access_write on public.project_budget_access for all to authenticated
  using (public.is_company_admin(public.project_company(project_id)))
  with check (public.is_company_admin(public.project_company(project_id)));
grant select, insert, update, delete on public.project_budget_access to authenticated;

-- ---- The chart of accounts (shared by every version) ----------------------------------

create table if not exists public.budget_sections (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists budget_sections_project_idx on public.budget_sections (project_id, sort_order);

-- A category has a section and no parent; an account has a parent category and no section.
create table if not exists public.budget_accounts (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  section_id   uuid references public.budget_sections (id) on delete set null,
  parent_id    uuid references public.budget_accounts (id) on delete cascade,
  number       text check (number is null or length(trim(number)) between 1 and 20),
  name         text not null check (length(trim(name)) between 1 and 120),
  sort_order   int not null default 0,
  -- An actual typed straight into the account, as in a spreadsheet; later, expenses add to it.
  quick_actual numeric(14, 2),
  notes        text check (notes is null or length(notes) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (parent_id is null or section_id is null)
);
create index if not exists budget_accounts_project_idx on public.budget_accounts (project_id, sort_order);
create index if not exists budget_accounts_parent_idx on public.budget_accounts (parent_id);
-- Numbers are unique in a project, so "282" can't mean two things.
create unique index if not exists budget_accounts_number_idx on public.budget_accounts (project_id, lower(trim(number))) where number is not null;

create or replace function public.check_budget_account()
returns trigger language plpgsql security definer set search_path = public as $$
declare par record;
begin
  new.number := nullif(trim(new.number), '');
  new.name := trim(new.name);
  new.updated_at := now();
  if new.number is not null and exists (select 1 from budget_accounts where project_id = new.project_id and id <> new.id
                                        and lower(trim(number)) = lower(new.number)) then
    raise exception 'Number % is already used in this budget', new.number;
  end if;
  if new.parent_id is not null then
    select project_id, parent_id into par from budget_accounts where id = new.parent_id;
    if par.project_id is distinct from new.project_id then raise exception 'That category belongs to another project'; end if;
    if par.parent_id is not null then raise exception 'Accounts go in a category, not in another account'; end if;
    if tg_op = 'UPDATE' and old.parent_id is null and exists (select 1 from budget_accounts where parent_id = new.id) then
      raise exception 'A category with accounts can''t move into another category';
    end if;
  end if;
  if new.section_id is not null and (select project_id from budget_sections where id = new.section_id) is distinct from new.project_id then
    raise exception 'That section belongs to another project';
  end if;
  return new;
end;
$$;
drop trigger if exists budget_accounts_check on public.budget_accounts;
create trigger budget_accounts_check before insert or update on public.budget_accounts
  for each row execute function public.check_budget_account();

-- ---- Versions ------------------------------------------------------------------------

create table if not exists public.budgets (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 80),
  status        text not null default 'draft' check (status in ('draft', 'bid', 'approved', 'revised')),
  is_baseline   boolean not null default false,
  locked        boolean not null default false,
  currency      text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  estimate_date date,
  notes         text check (notes is null or length(notes) <= 2000),
  created_by    uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists budgets_project_idx on public.budgets (project_id, created_at);
-- One baseline (the approved budget the cost report compares against) per project.
create unique index if not exists budgets_baseline_idx on public.budgets (project_id) where is_baseline;

create or replace function public.touch_budget()
returns trigger language plpgsql as $$
begin
  new.name := trim(new.name);
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists budgets_touch on public.budgets;
create trigger budgets_touch before insert or update on public.budgets
  for each row execute function public.touch_budget();

-- ---- A version's lines, globals and markups ------------------------------------------

create table if not exists public.budget_globals (
  id         uuid primary key default gen_random_uuid(),
  budget_id  uuid not null references public.budgets (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 60),
  value      numeric(14, 4) not null default 0,
  -- 'shoot_days' follows the number of the project's shoot days instead of value.
  source     text not null default 'manual' check (source in ('manual', 'shoot_days')),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists budget_globals_name_idx on public.budget_globals (budget_id, lower(trim(name)));

create table if not exists public.budget_lines (
  id          uuid primary key default gen_random_uuid(),
  budget_id   uuid not null references public.budgets (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  account_id  uuid not null references public.budget_accounts (id) on delete cascade,
  -- A line inside a group of lines (01 Drivers) in the same account.
  parent_id   uuid references public.budget_lines (id) on delete cascade,
  kind        text not null default 'detail' check (kind in ('detail', 'group', 'note')),
  description text not null default '' check (length(description) <= 200),
  amount      numeric(14, 3) not null default 1,
  unit        text check (unit is null or length(unit) <= 20),
  x           numeric(12, 4) not null default 1,
  rate        numeric(14, 2) not null default 0,
  -- The amount follows this global (e.g. SHOOT 10 weeks follows Shoot weeks).
  global_id   uuid references public.budget_globals (id) on delete set null,
  phase       text check (phase in ('development', 'prep', 'shoot', 'wrap', 'post', 'delivery')),
  notes       text check (notes is null or length(notes) <= 500),
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists budget_lines_budget_idx on public.budget_lines (budget_id, account_id, sort_order);
create index if not exists budget_lines_parent_idx on public.budget_lines (parent_id);

create table if not exists public.budget_markups (
  id          uuid primary key default gen_random_uuid(),
  budget_id   uuid not null references public.budgets (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  percent     numeric(7, 3) not null default 0 check (percent between 0 and 1000),
  -- The sections whose total the percent applies to; empty means every section.
  section_ids uuid[] not null default '{}',
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists budget_markups_budget_idx on public.budget_markups (budget_id, sort_order);

-- Lines, globals and markups take their project from their version, can't change version,
-- and can't change while the version is locked.
create or replace function public.check_budget_part()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record; r record; par record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select project_id, locked into b from budgets where id = r.budget_id;
  if b.locked then raise exception 'This version is locked. Unlock it to change it'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and new.budget_id <> old.budget_id then raise exception 'A line can''t move to another version'; end if;
  new.project_id := b.project_id;
  if tg_table_name = 'budget_lines' then
    new.updated_at := now();
    if (select project_id from budget_accounts where id = new.account_id) is distinct from b.project_id
       or exists (select 1 from budget_accounts where id = new.account_id and parent_id is null) then
      raise exception 'Lines go in one of this project''s accounts';
    end if;
    if new.parent_id is not null then
      select budget_id, account_id, kind into par from budget_lines where id = new.parent_id;
      if par.budget_id is distinct from new.budget_id or par.account_id is distinct from new.account_id or par.kind <> 'group' then
        raise exception 'A line can only go in a group in the same account';
      end if;
      if new.kind = 'group' then raise exception 'Groups can''t go inside groups'; end if;
    end if;
    if new.global_id is not null and (select budget_id from budget_globals where id = new.global_id) is distinct from new.budget_id then
      raise exception 'That global belongs to another version';
    end if;
  elsif tg_table_name = 'budget_markups' then
    if exists (select 1 from unnest(new.section_ids) s
               where (select project_id from budget_sections where id = s) is distinct from b.project_id) then
      raise exception 'Markups apply to this project''s sections';
    end if;
  end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['budget_lines', 'budget_globals', 'budget_markups'] loop
    execute format('drop trigger if exists budget_part_check on public.%I', t);
    execute format('create trigger budget_part_check before insert or update or delete on public.%I for each row execute function public.check_budget_part()', t);
  end loop;
end;
$$;

-- Copy a version with its lines, globals and markups (a new Draft, unlocked).
create or replace function public.copy_budget(src uuid, new_name text)
returns uuid language plpgsql security invoker set search_path = public as $$
declare nid uuid; gmap jsonb := '{}'; lmap jsonb := '{}'; g record; l record; new_line uuid;
begin
  insert into budgets (project_id, name, currency, estimate_date, notes)
  select project_id, new_name, currency, estimate_date, notes from budgets where id = src
  returning id into nid;
  if nid is null then raise exception 'Version not found'; end if;
  for g in select * from budget_globals where budget_id = src order by sort_order loop
    insert into budget_globals (budget_id, project_id, name, value, source, sort_order)
    values (nid, g.project_id, g.name, g.value, g.source, g.sort_order) returning id into new_line;
    gmap := gmap || jsonb_build_object(g.id::text, new_line);
  end loop;
  -- Groups first, so lines inside them find their new group.
  for l in select * from budget_lines where budget_id = src order by (parent_id is not null), sort_order loop
    insert into budget_lines (budget_id, project_id, account_id, parent_id, kind, description, amount, unit, x, rate, global_id, phase, notes, sort_order)
    values (nid, l.project_id, l.account_id, (lmap->>(l.parent_id::text))::uuid, l.kind, l.description, l.amount, l.unit, l.x, l.rate,
            (gmap->>(l.global_id::text))::uuid, l.phase, l.notes, l.sort_order)
    returning id into new_line;
    lmap := lmap || jsonb_build_object(l.id::text, new_line);
  end loop;
  insert into budget_markups (budget_id, project_id, name, percent, section_ids, sort_order)
  select nid, project_id, name, percent, section_ids, sort_order from budget_markups where budget_id = src;
  return nid;
end;
$$;
grant execute on function public.copy_budget(uuid, text) to authenticated;

-- ---- Security rules ----------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['budget_sections', 'budget_accounts', 'budgets', 'budget_lines', 'budget_globals', 'budget_markups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_read_budget(project_id))', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.can_edit_budget(project_id)) with check (public.can_edit_budget(project_id))', t || '_write', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

-- How many shoot days the project has, for a Shoot days global (readers of the budget only).
create or replace function public.budget_shoot_day_count(pid uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when can_read_budget(pid) then (select count(*)::int from shoot_days where project_id = pid) end;
$$;
revoke all on function public.budget_shoot_day_count(uuid) from public, anon;
grant execute on function public.budget_shoot_day_count(uuid) to authenticated;

-- ---- Audit trail ----------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'project_budget_access' then
    k := r->>'user_id'; pid := (r->>'project_id')::uuid; subj := k::uuid;
    label := concat_ws(': ', audit_person_name(subj), 'budget ' || (r->>'level'));
  when 'budget_sections', 'budgets', 'budget_globals', 'budget_markups' then pid := (r->>'project_id')::uuid; label := r->>'name';
  when 'budget_accounts' then pid := (r->>'project_id')::uuid; label := concat_ws(' ', r->>'number', r->>'name');
  when 'budget_lines' then
    pid := (r->>'project_id')::uuid;
    label := concat_ws(': ', (select concat_ws(' ', number, name) from budget_accounts where id = (r->>'account_id')::uuid),
                       coalesce(nullif(r->>'description', ''), 'Line'));
  else
    label := null;
  end case;$r$);
  if src not like '%''budget_lines''%' then
    raise exception 'audit_row changed; update the budgeting migration';
  end if;
  execute src;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['project_budget_access', 'budget_sections', 'budget_accounts', 'budgets', 'budget_lines', 'budget_globals', 'budget_markups'] loop
    execute format('drop trigger if exists "Audit change" on public.%I', t);
    execute format('create trigger "Audit change" after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end;
$$;
