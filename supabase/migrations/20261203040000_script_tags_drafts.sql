-- Script import: carrying highlights over to a new draft.
--
-- When a new draft is imported, its highlights are placed again where the same words
-- are in the same scene. A carried highlight takes over "made the link" from the one it
-- came from, so removing it in the new draft still takes the item off the scene; and
-- only highlights in the same draft keep a link alive (older drafts' highlights don't).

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
    -- Carried over from an earlier draft: if a highlight there made the link, this one stands for it now.
    if not new.made_link and exists (
      select 1 from script_tags t where t.version_id <> new.version_id and t.made_link and t.scene_id = new.scene_id and t.kind = new.kind
        and t.character_id is not distinct from new.character_id and t.location_id is not distinct from new.location_id
        and t.element_id is not distinct from new.element_id) then
      new.made_link := true;
    end if;
    -- The first highlight in a scene starts its breakdown.
    update scenes set breakdown = 'in_progress' where id = new.scene_id and breakdown = 'not_started';
  end if;
  return new;
end;
$$;
create or replace function public.unlink_script_tag()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not old.made_link or old.scene_id is null then return null; end if;
  if not exists (select 1 from script_versions where id = old.version_id) then return null; end if;
  if exists (select 1 from script_tags t where t.version_id = old.version_id and t.scene_id = old.scene_id and t.kind = old.kind
               and t.character_id is not distinct from old.character_id
               and t.location_id is not distinct from old.location_id
               and t.element_id is not distinct from old.element_id) then
    -- Another highlight marks it: that one now stands for the link.
    update script_tags set made_link = true
     where id = (select id from script_tags t where t.version_id = old.version_id and t.scene_id = old.scene_id and t.kind = old.kind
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
