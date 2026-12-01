-- Budgeting phase 2: an expense can name the budget line it pays for, as well as its account.
-- Lines belong to one version and are copied with it, so each line has a line_key that its
-- copies keep. An expense stores the key, so its actual shows on that line in every version
-- that has a copy of it. A line deleted in a version just stops showing it: the money still
-- counts on the account. Lines are never matched by name.

alter table public.budget_lines add column if not exists line_key uuid not null default gen_random_uuid();
create unique index if not exists budget_lines_key_idx on public.budget_lines (budget_id, line_key);
create index if not exists budget_lines_line_key_idx on public.budget_lines (line_key);

alter table public.expenses add column if not exists line_key uuid;
create index if not exists expenses_line_key_idx on public.expenses (line_key);

-- A tagged line must be a detail line in the expense's account (in some version).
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
  if new.line_key is not null and (tg_op = 'INSERT' or new.line_key is distinct from old.line_key or new.account_id is distinct from old.account_id) then
    if new.account_id is null then raise exception 'Pick the account before the budget line'; end if;
    if not exists (select 1 from budget_lines where line_key = new.line_key and project_id = new.project_id
                   and account_id = new.account_id and kind = 'detail') then
      raise exception 'That budget line isn''t in the expense''s account';
    end if;
  end if;
  return new;
end;
$$;

-- The lines an expense can name (names only, so submitters can pick one): the detail lines of
-- the baseline version, or of the newest version when none is the baseline, marked current;
-- plus any other line an expense already names, so it keeps its name.
create or replace function public.expense_lines(pid uuid)
returns table (line_key uuid, account_id uuid, description text, sort_order int, current boolean)
language sql stable security definer set search_path = public as $$
  with cur as (
    select id from budgets where project_id = pid
    order by is_baseline desc, created_at desc limit 1
  ), picks as (
    select distinct on (l.line_key) l.line_key, l.account_id, l.description, l.sort_order, (l.budget_id = (select id from cur)) as current
    from budget_lines l join budgets b on b.id = l.budget_id
    where l.project_id = pid and l.kind = 'detail'
      and (l.budget_id = (select id from cur) or l.line_key in (select e.line_key from expenses e where e.project_id = pid and e.line_key is not null))
    order by l.line_key, (l.budget_id = (select id from cur)) desc, b.is_baseline desc, b.created_at desc
  )
  select * from picks where public.budget_level(pid) is not null
  order by current desc, sort_order;
$$;
revoke all on function public.expense_lines(uuid) from public, anon;
grant execute on function public.expense_lines(uuid) to authenticated;

-- What approved and paid expenses add to each line's Actual (readers of the budget).
create or replace function public.budget_line_spent(pid uuid)
returns table (line_key uuid, amount numeric, n int) language sql stable security invoker set search_path = public as $$
  select e.line_key, sum(e.amount), count(*)::int from expenses e
  where e.project_id = pid and e.line_key is not null and e.status in ('approved', 'paid') and public.can_read_budget(pid)
  group by e.line_key;
$$;
grant execute on function public.budget_line_spent(uuid) to authenticated;

-- Copies keep each line's key, so expenses follow the line into the new version.
create or replace function public.copy_budget(src uuid, new_name text)
returns uuid language plpgsql security invoker set search_path = public as $$
declare nid uuid; gmap jsonb := '{}'; lmap jsonb := '{}'; g record; l record; new_line uuid;
begin
  -- Copied lines carry their notes, but the people in them were already alerted.
  perform set_config('mp.copying_budget', 'on', true);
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
    insert into budget_lines (budget_id, project_id, account_id, parent_id, kind, description, amount, unit, x, rate, global_id, phase, notes, sort_order, role_id, person_id, line_key)
    values (nid, l.project_id, l.account_id, (lmap->>(l.parent_id::text))::uuid, l.kind, l.description, l.amount, l.unit, l.x, l.rate,
            (gmap->>(l.global_id::text))::uuid, l.phase, l.notes, l.sort_order, l.role_id, l.person_id, l.line_key)
    returning id into new_line;
    lmap := lmap || jsonb_build_object(l.id::text, new_line);
  end loop;
  insert into budget_markups (budget_id, project_id, name, percent, section_ids, sort_order)
  select nid, project_id, name, percent, section_ids, sort_order from budget_markups where budget_id = src;
  perform set_config('mp.copying_budget', 'off', true);
  return nid;
end;
$$;
