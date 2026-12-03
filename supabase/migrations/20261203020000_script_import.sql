-- Script import (step 1 of the script breakdown): an optional service, switched on
-- per company and then per project. An admin imports a draft of the script (Final
-- Draft, Fountain, PDF or Word); the app reads the file in the browser and sends
-- only its lines (the file itself is never stored). The import wizard then makes or
-- matches the project's scenes from the scene headings and its characters from the
-- names above dialogue, and remembers which line belongs to which scene and character.
--
-- Scripts are confidential: company admins and the project's crew read them; cast
-- don't. Only company admins import, fix or delete drafts. Turning the service off
-- (company or project) hides the script and keeps it.

alter table public.companies add column if not exists script_enabled boolean not null default false;
alter table public.projects add column if not exists script_enabled boolean not null default false;

create or replace function public.script_on(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.script_enabled and c.script_enabled
                   from projects p join companies c on c.id = p.company_id where p.id = pid), false);
$$;
revoke all on function public.script_on(uuid) from public, anon;
grant execute on function public.script_on(uuid) to authenticated;

-- Company admins and the project's crew read the script while the service is on.
create or replace function public.can_read_script(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select script_on(pid) and (is_company_admin(project_company(pid)) or is_project_crew(pid));
$$;
revoke all on function public.can_read_script(uuid) from public, anon;
grant execute on function public.can_read_script(uuid) to authenticated;

-- Only company admins import, fix and delete drafts.
create or replace function public.can_import_script(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select script_on(pid) and is_company_admin(project_company(pid));
$$;
revoke all on function public.can_import_script(uuid) from public, anon;
grant execute on function public.can_import_script(uuid) to authenticated;

do $$ begin
  create type public.script_format as enum ('fdx', 'fountain', 'pdf', 'docx', 'text');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.script_line_kind as enum ('heading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'shot', 'lyric', 'centered');
exception when duplicate_object then null; end $$;
do $$ begin
  -- Where an import stands in the wizard: checking scenes, confirming characters, or done.
  create type public.script_import_step as enum ('scenes', 'characters', 'done');
exception when duplicate_object then null; end $$;

-- ---- Drafts ----------------------------------------------------------------------------

create table if not exists public.script_versions (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  -- The draft's name, e.g. "White draft" or "Blue revision".
  label       text not null check (length(trim(label)) between 1 and 80),
  format      public.script_format not null,
  -- The name of the file it was read from (the file itself isn't kept).
  file_name   text check (length(file_name) <= 255),
  page_count  integer check (page_count between 0 and 2000),
  import_step public.script_import_step not null default 'scenes',
  -- The draft the Script page shows. Set when its import finishes; one per project.
  is_current  boolean not null default false,
  created_by  uuid default auth.uid() references public.profiles (id) on update cascade on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists script_versions_project_idx on public.script_versions (project_id, created_at);
create unique index if not exists script_versions_current_idx on public.script_versions (project_id) where is_current;

create or replace function public.tidy_script_version()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.label := trim(new.label);
  if tg_op = 'UPDATE' then
    new.project_id := old.project_id;
    new.format := old.format;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists script_versions_tidy on public.script_versions;
create trigger script_versions_tidy before insert or update on public.script_versions
  for each row execute function public.tidy_script_version();

alter table public.script_versions enable row level security;
drop policy if exists script_versions_select on public.script_versions;
create policy script_versions_select on public.script_versions for select to authenticated
  using (public.can_read_script(project_id));
drop policy if exists script_versions_insert on public.script_versions;
create policy script_versions_insert on public.script_versions for insert to authenticated
  with check (created_by = auth.uid() and public.can_import_script(project_id));
drop policy if exists script_versions_update on public.script_versions;
create policy script_versions_update on public.script_versions for update to authenticated
  using (public.can_import_script(project_id)) with check (public.can_import_script(project_id));
drop policy if exists script_versions_delete on public.script_versions;
create policy script_versions_delete on public.script_versions for delete to authenticated
  using (public.can_import_script(project_id));
grant select, insert, update, delete on public.script_versions to authenticated;

-- ---- Lines -----------------------------------------------------------------------------
-- One row per paragraph of the script, in order. A heading line links to the scene it
-- made or matched; a character line (the name above dialogue) to the character.
-- Lines aren't in the activity log one by one: they're written as a whole draft, and
-- the draft's import, changes and deletion are logged.

create table if not exists public.script_lines (
  id           uuid primary key default gen_random_uuid(),
  version_id   uuid not null references public.script_versions (id) on delete cascade,
  project_id   uuid not null references public.projects (id) on delete cascade,
  seq          integer not null check (seq >= 0),
  kind         public.script_line_kind not null,
  text         text not null check (length(text) <= 8000),
  -- The page it starts on (estimated for formats with no fixed pages).
  page         integer check (page between 1 and 2000),
  -- How far down that page it starts, from 0 (top) to 1 (bottom): with the page, it
  -- gives each scene's length in eighths of a page.
  page_y       real check (page_y between 0 and 1),
  -- The scene number written in the script (headings only), e.g. "12A".
  scene_number text check (length(scene_number) <= 20),
  scene_id     uuid references public.scenes (id) on delete set null,
  character_id uuid references public.characters (id) on delete set null,
  unique (version_id, seq)
);
create index if not exists script_lines_scene_idx on public.script_lines (scene_id) where scene_id is not null;
create index if not exists script_lines_character_idx on public.script_lines (character_id) where character_id is not null;
create index if not exists script_lines_project_idx on public.script_lines (project_id);

create or replace function public.tidy_script_line()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.version_id := old.version_id;
    new.seq := old.seq;
  end if;
  new.project_id := (select project_id from script_versions where id = new.version_id);
  if new.kind <> 'heading' then
    new.scene_number := null;
    new.scene_id := null;
  end if;
  if new.kind <> 'character' then new.character_id := null; end if;
  new.scene_number := nullif(trim(new.scene_number), '');
  if new.scene_id is not null and (select project_id from scenes where id = new.scene_id) is distinct from new.project_id then
    raise exception 'That scene belongs to another project';
  end if;
  if new.character_id is not null and (select project_id from characters where id = new.character_id) is distinct from new.project_id then
    raise exception 'That character belongs to another project';
  end if;
  return new;
end;
$$;
drop trigger if exists script_lines_tidy on public.script_lines;
create trigger script_lines_tidy before insert or update on public.script_lines
  for each row execute function public.tidy_script_line();

alter table public.script_lines enable row level security;
drop policy if exists script_lines_select on public.script_lines;
create policy script_lines_select on public.script_lines for select to authenticated
  using (public.can_read_script(project_id));
drop policy if exists script_lines_insert on public.script_lines;
create policy script_lines_insert on public.script_lines for insert to authenticated
  with check (public.can_import_script((select project_id from public.script_versions v where v.id = version_id)));
drop policy if exists script_lines_update on public.script_lines;
create policy script_lines_update on public.script_lines for update to authenticated
  using (public.can_import_script(project_id)) with check (public.can_import_script(project_id));
drop policy if exists script_lines_delete on public.script_lines;
create policy script_lines_delete on public.script_lines for delete to authenticated
  using (public.can_import_script(project_id));
grant select, insert, update, delete on public.script_lines to authenticated;

-- Make one draft the one the Script page shows (when its import finishes).
create or replace function public.make_script_current(vid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pid uuid := (select project_id from script_versions where id = vid);
begin
  if pid is null or not can_import_script(pid) then raise exception 'Only company admins can import the script'; end if;
  update script_versions set is_current = false where project_id = pid and is_current and id <> vid;
  update script_versions set is_current = true, import_step = 'done' where id = vid;
end;
$$;
revoke all on function public.make_script_current(uuid) from public, anon;
grant execute on function public.make_script_current(uuid) to authenticated;

-- ---- Activity log: drafts (not their lines) --------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'script_versions' then
    pid := (r->>'project_id')::uuid;
    label := 'script: ' || (r->>'label');
  else
    label := null;
  end case;$r$);
  if src not like '%''script_versions''%' then
    raise exception 'audit_row changed; update the script import migration';
  end if;
  execute src;
end;
$$;

drop trigger if exists "Audit change" on public.script_versions;
create trigger "Audit change" after insert or update or delete on public.script_versions
  for each row execute function public.audit_row();
