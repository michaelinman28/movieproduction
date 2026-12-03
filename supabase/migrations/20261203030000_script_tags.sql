-- Script import, step 2: highlighting the script.
--
-- A highlight (a "tag") marks some words of the script as a character, a location or an
-- element. It belongs to the scene the words are in, and tagging links the item to that
-- scene through the links the project already keeps (scene_characters, scene_elements,
-- the scene's location), so the Scenes page, the call sheet and the script all show the
-- same thing. Removing a highlight removes the link only if the highlight made it and no
-- other highlight in that scene still marks the same item.
--
-- Element categories get a highlight color (the usual breakdown sheet colors to start
-- with; company admins can change them). Scenes get a breakdown status.

-- ---- Category colors -------------------------------------------------------------------

alter table public.element_categories
  add column if not exists color text not null default '#64748b' check (color ~ '^#[0-9a-f]{6}$');

create or replace function public.standard_element_color(n text)
returns text language sql immutable as $$
  select case lower(trim(n))
    when 'props' then '#8b5cf6'
    when 'wardrobe' then '#d97706'
    when 'hair & makeup' then '#db2777'
    when 'set dressing' then '#92400e'
    when 'vehicles' then '#f472b6'
    when 'animals' then '#65a30d'
    when 'sfx' then '#2563eb'
    when 'vfx' then '#0891b2'
    when 'stunts' then '#ea580c'
    when 'extras' then '#16a34a'
    when 'sound/music' then '#a16207'
    when 'special equipment' then '#475569'
    else '#64748b'
  end;
$$;

update public.element_categories set color = public.standard_element_color(name);

create or replace function public.seed_element_categories(cid uuid)
returns void language sql security definer set search_path = public as $$
  insert into element_categories (company_id, name, sort_order, color)
  select cid, n, i, standard_element_color(n) from unnest(array[
    'Props', 'Wardrobe', 'Hair & makeup', 'Set dressing', 'Vehicles', 'Animals',
    'SFX', 'VFX', 'Stunts', 'Extras', 'Sound/music', 'Special equipment'
  ]) with ordinality as t(n, i)
  on conflict do nothing;
$$;
revoke execute on function public.seed_element_categories(uuid) from public, anon, authenticated;

-- A category added later starts with its standard color if its name has one.
create or replace function public.color_new_element_category()
returns trigger language plpgsql as $$
begin
  if new.color is null or new.color = '#64748b' then new.color := standard_element_color(new.name); end if;
  new.color := lower(new.color);
  return new;
end;
$$;
drop trigger if exists element_categories_color on public.element_categories;
create trigger element_categories_color before insert on public.element_categories
  for each row execute function public.color_new_element_category();

-- ---- Scene breakdown status ------------------------------------------------------------

do $$ begin
  create type public.scene_breakdown as enum ('not_started', 'in_progress', 'done');
exception when duplicate_object then null; end $$;

alter table public.scenes add column if not exists breakdown public.scene_breakdown not null default 'not_started';

-- ---- Highlights ------------------------------------------------------------------------

do $$ begin
  create type public.script_tag_kind as enum ('character', 'location', 'element');
exception when duplicate_object then null; end $$;

create table if not exists public.script_tags (
  id            uuid primary key default gen_random_uuid(),
  version_id    uuid not null references public.script_versions (id) on delete cascade,
  project_id    uuid not null references public.projects (id) on delete cascade,
  -- The scene the words are in (the one whose heading comes before them).
  scene_id      uuid references public.scenes (id) on delete set null,
  -- Where the words start and end: a line and a character offset in its text. The end
  -- is just after the last character.
  start_line_id uuid not null references public.script_lines (id) on delete cascade,
  start_offset  integer not null check (start_offset >= 0),
  end_line_id   uuid not null references public.script_lines (id) on delete cascade,
  end_offset    integer not null check (end_offset >= 0),
  -- The words themselves, to show and to find the same words elsewhere.
  quote         text not null check (length(trim(quote)) between 1 and 500),
  kind          public.script_tag_kind not null,
  character_id  uuid references public.characters (id) on delete cascade,
  location_id   uuid references public.project_locations (id) on delete cascade,
  element_id    uuid references public.elements (id) on delete cascade,
  -- Whether this highlight made the scene's link to the item (so removing it removes the link).
  made_link     boolean not null default false,
  created_by    uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  check ((kind = 'character') = (character_id is not null)),
  check ((kind = 'location') = (location_id is not null)),
  check ((kind = 'element') = (element_id is not null))
);
create index if not exists script_tags_version_idx on public.script_tags (version_id);
create index if not exists script_tags_scene_idx on public.script_tags (scene_id) where scene_id is not null;
create index if not exists script_tags_character_idx on public.script_tags (character_id) where character_id is not null;
create index if not exists script_tags_location_idx on public.script_tags (location_id) where location_id is not null;
create index if not exists script_tags_element_idx on public.script_tags (element_id) where element_id is not null;

-- Before a highlight is saved: check it's all in one project, then link the item to the scene.
create or replace function public.tidy_script_tag()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
  item_pid uuid;
  current_loc uuid;
begin
  if tg_op = 'UPDATE' then
    -- Only made_link moves (when another highlight takes over a link).
    if (to_jsonb(new) - 'made_link') <> (to_jsonb(old) - 'made_link') then
      raise exception 'A highlight can''t be changed: remove it and highlight again';
    end if;
    return new;
  end if;
  pid := (select project_id from script_versions where id = new.version_id);
  new.project_id := pid;
  new.quote := trim(new.quote);
  if (select version_id from script_lines where id = new.start_line_id) is distinct from new.version_id
     or (select version_id from script_lines where id = new.end_line_id) is distinct from new.version_id then
    raise exception 'Those lines are from another draft';
  end if;
  if new.scene_id is not null and (select project_id from scenes where id = new.scene_id) is distinct from pid then
    raise exception 'That scene belongs to another project';
  end if;
  item_pid := case new.kind
    when 'character' then (select project_id from characters where id = new.character_id)
    when 'location' then (select project_id from project_locations where id = new.location_id)
    else (select project_id from elements where id = new.element_id) end;
  if item_pid is distinct from pid then raise exception 'That item belongs to another project'; end if;

  new.made_link := false;
  if new.scene_id is not null then
    if new.kind = 'character' then
      insert into scene_characters (scene_id, character_id, project_id) values (new.scene_id, new.character_id, pid)
      on conflict do nothing;
      new.made_link := found;
    elsif new.kind = 'element' then
      insert into scene_elements (scene_id, element_id, project_id) values (new.scene_id, new.element_id, pid)
      on conflict do nothing;
      new.made_link := found;
    else
      current_loc := (select location_id from scenes where id = new.scene_id);
      if current_loc is distinct from new.location_id then
        update scenes set location_id = new.location_id where id = new.scene_id;
        new.made_link := true;
      end if;
    end if;
    -- The first highlight in a scene starts its breakdown.
    update scenes set breakdown = 'in_progress' where id = new.scene_id and breakdown = 'not_started';
  end if;
  return new;
end;
$$;
drop trigger if exists script_tags_tidy on public.script_tags;
create trigger script_tags_tidy before insert or update on public.script_tags
  for each row execute function public.tidy_script_tag();

-- After a highlight is removed: remove the link it made, unless another highlight in
-- the scene still marks the item. Deleting a draft or the script keeps every link.
create or replace function public.unlink_script_tag()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not old.made_link or old.scene_id is null then return null; end if;
  if not exists (select 1 from script_versions where id = old.version_id) then return null; end if;
  if exists (select 1 from script_tags t where t.scene_id = old.scene_id and t.kind = old.kind
               and t.character_id is not distinct from old.character_id
               and t.location_id is not distinct from old.location_id
               and t.element_id is not distinct from old.element_id) then
    -- Another highlight marks it: that one now stands for the link.
    update script_tags set made_link = true
     where id = (select id from script_tags t where t.scene_id = old.scene_id and t.kind = old.kind
                   and t.character_id is not distinct from old.character_id
                   and t.location_id is not distinct from old.location_id
                   and t.element_id is not distinct from old.element_id
                 order by created_at limit 1);
    return null;
  end if;
  if old.kind = 'character' then
    delete from scene_characters where scene_id = old.scene_id and character_id = old.character_id;
  elsif old.kind = 'element' then
    delete from scene_elements where scene_id = old.scene_id and element_id = old.element_id;
  else
    update scenes set location_id = null where id = old.scene_id and location_id = old.location_id;
  end if;
  return null;
end;
$$;
drop trigger if exists script_tags_unlink on public.script_tags;
create trigger script_tags_unlink after delete on public.script_tags
  for each row execute function public.unlink_script_tag();

alter table public.script_tags enable row level security;
drop policy if exists script_tags_select on public.script_tags;
create policy script_tags_select on public.script_tags for select to authenticated
  using (public.can_read_script(project_id));
drop policy if exists script_tags_insert on public.script_tags;
create policy script_tags_insert on public.script_tags for insert to authenticated
  with check (created_by = auth.uid()
    and public.can_read_script((select project_id from public.script_versions v where v.id = version_id)));
drop policy if exists script_tags_delete on public.script_tags;
create policy script_tags_delete on public.script_tags for delete to authenticated
  using (public.can_read_script(project_id));
grant select, insert, delete on public.script_tags to authenticated;

-- ---- Activity log ----------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'script_tags' then
    pid := (r->>'project_id')::uuid;
    label := 'highlight: ' || (r->>'quote');
  else
    label := null;
  end case;$r$);
  if src not like '%''script_tags''%' then
    raise exception 'audit_row changed; update the script tags migration';
  end if;
  execute src;
end;
$$;

drop trigger if exists "Audit change" on public.script_tags;
create trigger "Audit change" after insert or update or delete on public.script_tags
  for each row execute function public.audit_row();
