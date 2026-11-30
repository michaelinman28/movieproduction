-- A budget line with a role can name who it pays, when more than one person holds that
-- role (two producers paid differently). Blank means anyone in the role, as before.
-- The person must be on the project team; whether they still hold the role is shown on
-- the page (the line keeps them, flagged), not enforced here. Leaving the team clears it.

alter table public.budget_lines add column if not exists person_id uuid;
alter table public.budget_lines drop constraint if exists budget_lines_person_fk;
alter table public.budget_lines add constraint budget_lines_person_fk
  foreign key (project_id, person_id) references public.project_members (project_id, user_id)
  on update cascade on delete set null (person_id);
create index if not exists budget_lines_person_idx on public.budget_lines (project_id, person_id);

-- Copying a version keeps each line's role and person.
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
    insert into budget_lines (budget_id, project_id, account_id, parent_id, kind, description, amount, unit, x, rate, global_id, phase, notes, sort_order, role_id, person_id)
    values (nid, l.project_id, l.account_id, (lmap->>(l.parent_id::text))::uuid, l.kind, l.description, l.amount, l.unit, l.x, l.rate,
            (gmap->>(l.global_id::text))::uuid, l.phase, l.notes, l.sort_order, l.role_id, l.person_id)
    returning id into new_line;
    lmap := lmap || jsonb_build_object(l.id::text, new_line);
  end loop;
  insert into budget_markups (budget_id, project_id, name, percent, section_ids, sort_order)
  select nid, project_id, name, percent, section_ids, sort_order from budget_markups where budget_id = src;
  return nid;
end;
$$;
grant execute on function public.copy_budget(uuid, text) to authenticated;
