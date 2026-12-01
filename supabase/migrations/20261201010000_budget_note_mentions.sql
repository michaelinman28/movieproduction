-- @ mentions in budget notes (categories, accounts and lines) alert the people mentioned,
-- like every other note (see sync_mention_alerts), but only people who can read the budget.

-- Who can read a project's budget: company admins, and Managers and Viewers given access.
-- Nobody while budgeting is off.
create or replace function public.budget_readers(pid uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select case when not budget_on(pid) then '{}'::uuid[] else coalesce((
    select array_agg(distinct u) from (
      select user_id u from company_members where company_id = project_company(pid) and is_admin
      union
      select user_id from project_budget_access where project_id = pid and level in ('manager', 'viewer')
    ) x), '{}') end;
$$;
revoke all on function public.budget_readers(uuid) from public, anon, authenticated;

create or replace function public.mention_alerts_budget_account()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  -- A deleted project takes its alerts with it; nothing to work out then.
  if not exists (select 1 from projects where id = r.project_id) then return null; end if;
  perform sync_mention_alerts(note_key_id('budget_accounts.notes:' || r.id), 'budget', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end,
    budget_readers(r.project_id));
  return null;
end;
$$;
drop trigger if exists budget_accounts_mention_alerts on public.budget_accounts;
create trigger budget_accounts_mention_alerts after insert or update of notes or delete on public.budget_accounts
  for each row execute function public.mention_alerts_budget_account();

create or replace function public.mention_alerts_budget_line()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if not exists (select 1 from projects where id = r.project_id) then return null; end if;
  -- A version being copied: its lines' mentions were alerted when first written.
  if tg_op = 'INSERT' and current_setting('mp.copying_budget', true) = 'on' then return null; end if;
  perform sync_mention_alerts(note_key_id('budget_lines.notes:' || r.id), 'budget', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end,
    budget_readers(r.project_id));
  return null;
end;
$$;
drop trigger if exists budget_lines_mention_alerts on public.budget_lines;
create trigger budget_lines_mention_alerts after insert or update of notes or delete on public.budget_lines
  for each row execute function public.mention_alerts_budget_line();

-- Copying a version doesn't alert the people its line notes mention again.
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
    insert into budget_lines (budget_id, project_id, account_id, parent_id, kind, description, amount, unit, x, rate, global_id, phase, notes, sort_order, role_id, person_id)
    values (nid, l.project_id, l.account_id, (lmap->>(l.parent_id::text))::uuid, l.kind, l.description, l.amount, l.unit, l.x, l.rate,
            (gmap->>(l.global_id::text))::uuid, l.phase, l.notes, l.sort_order, l.role_id, l.person_id)
    returning id into new_line;
    lmap := lmap || jsonb_build_object(l.id::text, new_line);
  end loop;
  insert into budget_markups (budget_id, project_id, name, percent, section_ids, sort_order)
  select nid, project_id, name, percent, section_ids, sort_order from budget_markups where budget_id = src;
  perform set_config('mp.copying_budget', 'off', true);
  return nid;
end;
$$;
