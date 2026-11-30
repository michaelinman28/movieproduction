-- A budget line can name the role it pays for (1st Assistant Director, Gaffer…). Who
-- fills it isn't stored here: the page reads it from the project's team (whoever holds
-- that role), so it's never recorded twice. Deleting a role leaves the line without one.

alter table public.budget_lines
  add column if not exists role_id uuid references public.roles (id) on delete set null;
create index if not exists budget_lines_role_idx on public.budget_lines (role_id);

-- The role must be a standard one or one of the project's company's own roles.
create or replace function public.check_budget_line_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role_id is not null and not exists (
    select 1 from roles r join projects p on p.id = new.project_id
    where r.id = new.role_id and (r.company_id is null or r.company_id = p.company_id)
  ) then
    raise exception 'That role belongs to another company';
  end if;
  return new;
end;
$$;
drop trigger if exists budget_role_check on public.budget_lines;
-- Named so it runs after budget_part_check (triggers run in name order), which fills in project_id.
create trigger budget_role_check before insert or update of role_id, project_id on public.budget_lines
  for each row execute function public.check_budget_line_role();

-- Copying a version keeps each line's role.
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
    insert into budget_lines (budget_id, project_id, account_id, parent_id, kind, description, amount, unit, x, rate, global_id, phase, notes, sort_order, role_id)
    values (nid, l.project_id, l.account_id, (lmap->>(l.parent_id::text))::uuid, l.kind, l.description, l.amount, l.unit, l.x, l.rate,
            (gmap->>(l.global_id::text))::uuid, l.phase, l.notes, l.sort_order, l.role_id)
    returning id into new_line;
    lmap := lmap || jsonb_build_object(l.id::text, new_line);
  end loop;
  insert into budget_markups (budget_id, project_id, name, percent, section_ids, sort_order)
  select nid, project_id, name, percent, section_ids, sort_order from budget_markups where budget_id = src;
  return nid;
end;
$$;
grant execute on function public.copy_budget(uuid, text) to authenticated;
