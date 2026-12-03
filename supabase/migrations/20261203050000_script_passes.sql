-- Department passes on the script: each department (cast, locations, or an element
-- category such as Props or Wardrobe) goes through every scene for its own things and
-- ticks the scene off. One row per scene a department has checked.

create table if not exists public.script_passes (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  scene_id    uuid not null references public.scenes(id) on delete cascade,
  -- The department: characters (cast), locations, or one element category.
  kind        public.script_tag_kind not null,
  category_id uuid references public.element_categories(id) on delete cascade,
  checked_by  uuid default auth.uid() references public.profiles(id) on update cascade on delete set null,
  checked_at  timestamptz not null default now(),
  check ((kind = 'element') = (category_id is not null))
);
create unique index if not exists script_passes_one_idx
  on public.script_passes (scene_id, kind, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists script_passes_project_idx on public.script_passes (project_id);

-- The project comes from the scene, and a category must be the project's company's.
create or replace function public.tidy_script_pass()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.project_id := (select project_id from scenes where id = new.scene_id);
  if new.category_id is not null
     and (select company_id from element_categories where id = new.category_id) is distinct from project_company(new.project_id) then
    raise exception 'That category belongs to another company';
  end if;
  return new;
end;
$$;
drop trigger if exists script_passes_tidy on public.script_passes;
create trigger script_passes_tidy before insert on public.script_passes
  for each row execute function public.tidy_script_pass();

-- Admins and crew who read the script tick scenes off and untick them.
alter table public.script_passes enable row level security;
drop policy if exists script_passes_select on public.script_passes;
create policy script_passes_select on public.script_passes for select to authenticated
  using (public.can_read_script(project_id));
drop policy if exists script_passes_insert on public.script_passes;
create policy script_passes_insert on public.script_passes for insert to authenticated
  with check (checked_by = auth.uid()
    and public.can_read_script((select s.project_id from public.scenes s where s.id = scene_id)));
drop policy if exists script_passes_delete on public.script_passes;
create policy script_passes_delete on public.script_passes for delete to authenticated
  using (public.can_read_script(project_id));
grant select, insert, delete on public.script_passes to authenticated;

-- ---- Activity log ----------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'script_passes' then
    pid := (r->>'project_id')::uuid;
    label := coalesce((select name from element_categories where id = (r->>'category_id')::uuid),
                      case r->>'kind' when 'character' then 'Cast' else 'Locations' end)
      || ' pass: scene ' || coalesce((select number from scenes where id = (r->>'scene_id')::uuid), '?');
  else
    label := null;
  end case;$r$);
  if src not like '%''script_passes''%' then
    raise exception 'audit_row changed; update the script passes migration';
  end if;
  execute src;
end;
$$;

drop trigger if exists "Audit change" on public.script_passes;
create trigger "Audit change" after insert or update or delete on public.script_passes
  for each row execute function public.audit_row();
