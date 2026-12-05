-- Project phases (Development, Pre-production, Shoot, Post, Delivery…) with their dates,
-- for the timeline on a project's Overview. Everyone on the project sees them; company
-- admins add, change, reorder and delete them. A new project starts with none; the
-- Overview offers the usual five, dated from the project's start and end.

create table if not exists public.project_phases (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 60),
  start_date date not null,
  end_date   date not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists project_phases_project_idx on public.project_phases (project_id, sort_order);

drop trigger if exists project_phases_tidy on public.project_phases;
create trigger project_phases_tidy before insert or update on public.project_phases
  for each row execute function public.tidy_name();

alter table public.project_phases enable row level security;
drop policy if exists project_phases_select on public.project_phases;
create policy project_phases_select on public.project_phases for select to authenticated
  using (public.can_access_project(project_id));
drop policy if exists project_phases_write on public.project_phases;
create policy project_phases_write on public.project_phases for all to authenticated
  using (public.is_company_admin(public.project_company(project_id)))
  with check (public.is_company_admin(public.project_company(project_id)));
grant select, insert, update, delete on public.project_phases to authenticated;

-- ---- Audit trail ----------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'project_phases' then
    pid := (r->>'project_id')::uuid; label := r->>'name';
  else
    label := null;
  end case;$r$);
  if src not like '%''project_phases''%' then
    raise exception 'audit_row changed; update the project phases migration';
  end if;
  execute src;
end;
$$;
drop trigger if exists "Audit change" on public.project_phases;
create trigger "Audit change" after insert or update or delete on public.project_phases
  for each row execute function public.audit_row();
