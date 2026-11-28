-- Project types (Short, Feature, Commercial…), per company. Each company starts with
-- a short list that its admins can add to, rename, reorder and delete from; each
-- project has at most one type. Deleting a type leaves its projects with no type.

create table if not exists public.project_types (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 60),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists project_types_name_idx on public.project_types (company_id, lower(name));

drop trigger if exists project_types_tidy on public.project_types;
create trigger project_types_tidy before insert or update on public.project_types
  for each row execute function public.tidy_name();

alter table public.projects
  add column if not exists project_type_id uuid references public.project_types (id) on delete set null;
create index if not exists projects_type_idx on public.projects (project_type_id);

-- A project's type must belong to the project's company.
create or replace function public.check_project_type()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.project_type_id is not null
     and (select company_id from project_types where id = new.project_type_id) is distinct from new.company_id then
    raise exception 'That project type belongs to another company';
  end if;
  return new;
end;
$$;
drop trigger if exists projects_check_type on public.projects;
create trigger projects_check_type before insert or update of project_type_id, company_id on public.projects
  for each row execute function public.check_project_type();

-- Every company starts with these types, which its admins can change.
create or replace function public.seed_project_types(cid uuid)
returns void language sql security definer set search_path = public as $$
  insert into project_types (company_id, name, sort_order)
  select cid, n, i from unnest(array['Short', 'Feature', 'Commercial']) with ordinality as t(n, i)
  on conflict do nothing;
$$;
revoke execute on function public.seed_project_types(uuid) from public, anon, authenticated;

create or replace function public.on_company_created_project_types()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.seed_project_types(new.id);
  return new;
end;
$$;
drop trigger if exists companies_seed_project_types on public.companies;
create trigger companies_seed_project_types after insert on public.companies
  for each row execute function public.on_company_created_project_types();

select public.seed_project_types(id) from public.companies
 where not exists (select 1 from public.project_types t where t.company_id = companies.id);

-- Security rules: everyone in the company sees the list; admins change it.
alter table public.project_types enable row level security;
drop policy if exists project_types_select on public.project_types;
create policy project_types_select on public.project_types for select to authenticated
  using (public.is_company_member(company_id));
drop policy if exists project_types_write on public.project_types;
create policy project_types_write on public.project_types for all to authenticated
  using (public.is_company_admin(company_id)) with check (public.is_company_admin(company_id));
grant select, insert, update, delete on public.project_types to authenticated;

-- How many projects use each type, for the list of types.
create or replace function public.project_type_usage(cid uuid)
returns table(id uuid, projects bigint) language sql stable security definer set search_path = public as $$
  select t.id, count(p.id) from project_types t left join projects p on p.project_type_id = t.id
  where t.company_id = cid and is_company_member(cid) group by t.id;
$$;
revoke all on function public.project_type_usage(uuid) from public, anon;
grant execute on function public.project_type_usage(uuid) to authenticated;

-- ---- Audit trail ----------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'project_types' then cid := (r->>'company_id')::uuid; label := r->>'name';
  else
    label := null;
  end case;$r$);
  if src not like '%''project_types''%' then
    raise exception 'audit_row changed; update the project types migration';
  end if;
  execute src;
end;
$$;
drop trigger if exists "Audit change" on public.project_types;
create trigger "Audit change" after insert or update or delete on public.project_types
  for each row execute function public.audit_row();
