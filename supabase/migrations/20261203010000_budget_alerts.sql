-- Budget alerts: budget managers (company admins and people given Manager) get an alert under
-- the bell when an account's spending, actual plus committed, reaches a share of its budget:
--
--   budget_warning    reached the warning level (80% unless the project says otherwise)
--   budget_over       reached the over level (100% unless the project says otherwise)
--   budget_projected  the cost report's projection (actual + committed + to complete) is over
--                     its budget: the earlier warning, when an estimate to complete says so
--
-- The budget is the baseline version's (the newest version when none is the baseline), as on
-- the cost report. An account with no budget that has spending is over.
--
-- * The database keeps the alerts in step after every change that moves the numbers
--   (expenses, purchase orders, lines, globals, accounts, versions, shoot days, the settings,
--   who's a Manager), once per statement, so a big import works it out once.
-- * Each account alerts once per level. The alert stays while the account is at or past
--   that level and goes when it drops back below; crossing again makes a new one.
-- * Jumping past a level straight to a higher one (50% to 120%) makes only the higher alert
--   unread; the lower ones are made already read, so nobody gets three at once.
-- * Alerts aren't audited (see 20261129010000_alerts.sql); the settings are on projects,
--   which is.

alter table public.projects add column if not exists budget_alert_warn int default 80
  check (budget_alert_warn is null or budget_alert_warn between 1 and 999);
alter table public.projects add column if not exists budget_alert_over int not null default 100
  check (budget_alert_over between 1 and 999);
alter table public.projects add column if not exists budget_alert_projected boolean not null default true;
alter table public.projects drop constraint if exists projects_budget_alert_order;
alter table public.projects add constraint projects_budget_alert_order
  check (budget_alert_warn is null or budget_alert_warn < budget_alert_over);
comment on column public.projects.budget_alert_warn is 'Budget alerts: warn when an account''s actual + committed reaches this % of its budget (null = no warning)';
comment on column public.projects.budget_alert_over is 'Budget alerts: an account is over at this % of its budget';
comment on column public.projects.budget_alert_projected is 'Budget alerts: also alert when an account''s projected cost is over its budget';

alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check check (kind in (
  'journal_shared', 'task_assigned', 'mentioned', 'expense_submitted', 'expense_reviewed',
  'budget_warning', 'budget_over', 'budget_projected'));

-- ---- Each account's figures, worked out the same way as the cost report -----------------
--
-- Leaves only: accounts, and categories with no accounts. Lines are priced as in the app
-- (src/lib/budgetMath.ts): detail = (its global's value, or its amount) × x × rate, rounded to
-- cents; a group is the sum of its lines; an account is the sum of its top-level lines.

create or replace function public.budget_figures(pid uuid)
returns table (account_id uuid, budget numeric, actual numeric, committed numeric, projected numeric)
language sql stable security definer set search_path = public as $$
  with ver as (
    select id from budgets where project_id = pid order by is_baseline desc, created_at desc limit 1
  ), gv as (
    select g.id, case when g.source = 'shoot_days' then (select count(*) from shoot_days where project_id = pid)::numeric else g.value end as v
    from budget_globals g where g.budget_id = (select id from ver)
  ), detail as (
    select l.id, l.parent_id, l.account_id, round(coalesce(gv.v, l.amount) * l.x * l.rate, 2) as t
    from budget_lines l left join gv on gv.id = l.global_id
    where l.budget_id = (select id from ver) and l.kind = 'detail'
  ), tops as (
    select l.account_id, case l.kind
      when 'detail' then (select d.t from detail d where d.id = l.id)
      when 'group' then round(coalesce((select sum(d.t) from detail d where d.parent_id = l.id), 0), 2)
      else 0 end as t
    from budget_lines l where l.budget_id = (select id from ver) and l.parent_id is null
  ), est as (
    select t.account_id, round(sum(t.t), 2) as e from tops t group by t.account_id
  ), spent as (
    select e.account_id, sum(e.amount) as s from expenses e
    where e.project_id = pid and e.account_id is not null and e.status in ('approved', 'paid') group by e.account_id
  ), billed as (
    select e.po_id, sum(e.amount) as b from expenses e
    where e.project_id = pid and e.po_id is not null and e.status in ('approved', 'paid') group by e.po_id
  ), com as (
    select p.account_id, sum(greatest(p.amount - coalesce(b.b, 0), 0)) as c
    from purchase_orders p left join billed b on b.po_id = p.id
    where p.project_id = pid and p.status = 'approved' and p.account_id is not null group by p.account_id
  ), f as (
    select a.id, a.to_complete,
      coalesce(est.e, 0) as budget,
      round(coalesce(a.quick_actual, 0) + coalesce(spent.s, 0), 2) as actual,
      round(coalesce(com.c, 0), 2) as committed
    from budget_accounts a
    left join est on est.account_id = a.id
    left join spent on spent.account_id = a.id
    left join com on com.account_id = a.id
    where a.project_id = pid and exists (select 1 from ver)
      and (a.parent_id is not null or not exists (select 1 from budget_accounts k where k.parent_id = a.id))
  )
  select f.id, f.budget, f.actual, f.committed,
    round(f.actual + f.committed + coalesce(f.to_complete, greatest(f.budget - f.actual - f.committed, 0)), 2)
  from f;
$$;
revoke all on function public.budget_figures(uuid) from public, anon, authenticated;

-- The same figures for the people who can read the budget (the Alerts page shows them).
create or replace function public.budget_alert_figures(pid uuid)
returns table (account_id uuid, budget numeric, actual numeric, committed numeric, projected numeric)
language sql stable security definer set search_path = public as $$
  select * from budget_figures(pid) where can_read_budget(pid);
$$;
revoke all on function public.budget_alert_figures(uuid) from public, anon;
grant execute on function public.budget_alert_figures(uuid) to authenticated;

-- Which alerts each account should have now, and whether a new one starts out already read.
create or replace function public.budget_alerts_wanted(pid uuid)
returns table (account_id uuid, kind text, quiet boolean)
language sql stable security definer set search_path = public as $$
  with s as (
    select budget_alert_warn as warn, budget_alert_over as over, budget_alert_projected as proj from projects where id = pid
  ), q as (
    select f.account_id, f.budget, f.projected, f.actual + f.committed as used,
      (f.budget <= 0 and f.actual + f.committed > 0) as unbudgeted
    from budget_figures(pid) f
  ), lv as (
    select q.account_id, q.budget, q.projected,
      (s.warn is not null and (q.unbudgeted or (q.budget > 0 and q.used >= q.budget * s.warn / 100.0))) as warn_q,
      (q.unbudgeted or (q.budget > 0 and q.used >= q.budget * s.over / 100.0)) as over_q,
      (s.proj and q.projected > q.budget + 0.004) as proj_q
    from q, s
  )
  select account_id, 'budget_warning', over_q from lv where warn_q
  union all select account_id, 'budget_over', false from lv where over_q
  union all select account_id, 'budget_projected', over_q from lv where proj_q;
$$;
revoke all on function public.budget_alerts_wanted(uuid) from public, anon, authenticated;

-- Brings a project's budget alerts in step with its figures and its Managers.
create or replace function public.sync_budget_alerts(pid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare who uuid[];
begin
  if pid is null then return; end if;
  if not exists (select 1 from projects where id = pid) or not budget_on(pid) then
    delete from alerts where project_id = pid and kind in ('budget_warning', 'budget_over', 'budget_projected');
    return;
  end if;
  who := array(select p.id from profiles p where p.id = any (budget_managers(pid)) and p.has_account);
  -- Gone: no longer a Manager, or the account dropped back below that level.
  delete from alerts a where a.project_id = pid and a.kind in ('budget_warning', 'budget_over', 'budget_projected')
    and (not (a.user_id = any (who))
         or not exists (select 1 from budget_alerts_wanted(pid) w where w.account_id = a.item_id and w.kind = a.kind));
  -- New: the ones that aren't there yet (an alert already there keeps its read mark).
  insert into alerts (user_id, kind, project_id, item_id, actor_id, read_at)
  select u, w.kind, pid, w.account_id, auth.uid(), case when w.quiet then now() end
  from budget_alerts_wanted(pid) w cross join unnest(who) u
  on conflict (user_id, kind, item_id) do nothing;
end;
$$;
revoke all on function public.sync_budget_alerts(uuid) from public, anon, authenticated;

-- ---- Keeping them in step ----------------------------------------------------------------
-- Statement triggers with the changed rows (transition tables), so many rows changed at once
-- work each project out once. Postgres allows transition tables on one event per trigger,
-- hence three functions.

create or replace function public.budget_alerts_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform sync_budget_alerts(p) from (select distinct project_id as p from new_rows) x;
  return null;
end;
$$;
create or replace function public.budget_alerts_after_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform sync_budget_alerts(p) from (select project_id as p from new_rows union select project_id from old_rows) x;
  return null;
end;
$$;
create or replace function public.budget_alerts_after_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform sync_budget_alerts(p) from (select distinct project_id as p from old_rows) x;
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['expenses', 'purchase_orders', 'budget_lines', 'budget_globals', 'budget_accounts', 'budgets', 'shoot_days', 'project_budget_access'] loop
    execute format('drop trigger if exists budget_alerts_ins on public.%I', t);
    execute format('drop trigger if exists budget_alerts_upd on public.%I', t);
    execute format('drop trigger if exists budget_alerts_del on public.%I', t);
    execute format('create trigger budget_alerts_ins after insert on public.%I referencing new table as new_rows for each statement execute function public.budget_alerts_after_insert()', t);
    execute format('create trigger budget_alerts_upd after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function public.budget_alerts_after_update()', t);
    execute format('create trigger budget_alerts_del after delete on public.%I referencing old table as old_rows for each statement execute function public.budget_alerts_after_delete()', t);
  end loop;
end;
$$;

-- The project's settings, or budgeting turned on or off.
create or replace function public.budget_alerts_project_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform sync_budget_alerts(new.id);
  return null;
end;
$$;
drop trigger if exists budget_alerts_project on public.projects;
create trigger budget_alerts_project after update of budget_alert_warn, budget_alert_over, budget_alert_projected, budgeting_enabled on public.projects
  for each row execute function public.budget_alerts_project_changed();

-- The company turning budgeting on or off, and admins coming and going.
create or replace function public.budget_alerts_company_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform sync_budget_alerts(p.id) from projects p where p.company_id = new.id;
  return null;
end;
$$;
drop trigger if exists budget_alerts_company on public.companies;
create trigger budget_alerts_company after update of budgeting_enabled on public.companies
  for each row execute function public.budget_alerts_company_changed();

create or replace function public.budget_alerts_admins_changed()
returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  cid := case when tg_op = 'DELETE' then old.company_id else new.company_id end;
  if tg_op = 'UPDATE' and new.is_admin is not distinct from old.is_admin then return null; end if;
  if tg_op <> 'UPDATE' and not (case when tg_op = 'DELETE' then old.is_admin else new.is_admin end) then return null; end if;
  perform sync_budget_alerts(p.id) from projects p where p.company_id = cid and p.budgeting_enabled;
  return null;
end;
$$;
drop trigger if exists budget_alerts_admins on public.company_members;
create trigger budget_alerts_admins after insert or update of is_admin or delete on public.company_members
  for each row execute function public.budget_alerts_admins_changed();

-- Budget managers change the settings (projects themselves are changed by company admins).
create or replace function public.set_budget_alerts(pid uuid, warn int, over int, projected boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not can_edit_budget(pid) then raise exception 'Only budget managers can change budget alerts'; end if;
  if over is null then raise exception 'Give the over-budget level as a percent'; end if;
  if warn is not null and warn >= over then raise exception 'The warning level must be below the over-budget level'; end if;
  update projects set budget_alert_warn = warn, budget_alert_over = over, budget_alert_projected = coalesce(projected, true) where id = pid;
end;
$$;
revoke all on function public.set_budget_alerts(uuid, int, int, boolean) from public, anon;
grant execute on function public.set_budget_alerts(uuid, int, int, boolean) to authenticated;

-- The budgets as they are today.
do $$
declare p uuid;
begin
  for p in select id from projects where budgeting_enabled loop
    perform public.sync_budget_alerts(p);
  end loop;
end;
$$;
