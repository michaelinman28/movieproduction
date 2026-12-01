-- Alerts for @ mentions: writing a person's name with @ in a note (or a journal entry)
-- gives them an alert, if they have an account and can see what they were mentioned in.
--
-- * A note keeps a mention as a token in its text: @[Name](person:<id>). A journal
--   entry keeps it in its HTML: data-id="person:<id>".
-- * Each note's mentions make their own alerts (alerts.item_id names the note; for a
--   note kept in a field, an id made from the row and field). source and target_id say
--   what the alert opens: the task, scene, character, element, shoot day, team member
--   (target_id is the team note) or journal entry the note is on.
-- * Mentioning someone again makes their alert new and unread; taking the mention out,
--   or deleting the note, takes the alert away. Mentioning yourself never alerts you.
-- * Mentioning never lets anyone see anything: a person who can't see the note isn't
--   alerted (a private journal entry alerts only people it's shared with, team notes
--   only company admins and the person they're about).
--
-- Other tables attach with a small trigger that calls sync_mention_alerts (see below).

alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check check (kind in ('journal_shared', 'task_assigned', 'mentioned'));
alter table public.alerts add column if not exists source text;
alter table public.alerts add column if not exists target_id uuid;

-- The alert copies who and where, so only the read mark may change (now including these).
create or replace function public.alerts_only_read()
returns trigger language plpgsql as $$
begin
  if (new.user_id, new.kind, new.project_id, new.item_id, new.actor_id, new.created_at, new.source, new.target_id)
     is distinct from (old.user_id, old.kind, old.project_id, old.item_id, old.actor_id, old.created_at, old.source, old.target_id)
     and current_user = 'authenticated' then
    raise exception 'Only an alert''s read mark can be changed';
  end if;
  return new;
end;
$$;

-- Notes kept in a field have no id of their own; this makes a steady one from a name.
create or replace function public.note_key_id(key text)
returns uuid language sql immutable as $$ select md5(key)::uuid $$;

-- The people a text mentions (note tokens and journal HTML alike).
create or replace function public.mentioned_people(body text)
returns uuid[] language sql immutable as $$
  select coalesce(array_agg(distinct m[1]::uuid), '{}')
  from regexp_matches(coalesce(body, ''), '(?:\(|data-id=")person:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'g') as m;
$$;

-- Whether someone (not necessarily the caller) is on a project or an admin of its company.
create or replace function public.person_can_access_project(uid uuid, pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from project_members where project_id = pid and user_id = uid)
      or exists (select 1 from company_members where company_id = project_company(pid) and user_id = uid and is_admin);
$$;

/*
 * Keeps one note's mention alerts in step with its text. Call it from a trigger on
 * insert, update and delete of the table holding the note:
 *   note_id   the note (or note_key_id('<table>.<field>:<row id>') for a field)
 *   src       what the alert opens: 'task', 'scene', 'character', 'element', 'shoot_day',
 *             'team' or 'journal' (and more later, e.g. 'budget')
 *   target    the id of the item it opens
 *   pid       the project
 *   old_body  the text before (null on insert); new_body the text after (null on delete)
 *   allowed   who may be alerted: null means anyone on the project (project members and
 *             company admins); otherwise only these people
 */
create or replace function public.sync_mention_alerts(
  note_id uuid, src text, target uuid, pid uuid, old_body text, new_body text, allowed uuid[] default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  now_ids uuid[] := public.mentioned_people(new_body);
  was_ids uuid[] := public.mentioned_people(old_body);
begin
  -- People no longer mentioned (or the note's gone) lose the alert.
  delete from alerts where kind = 'mentioned' and item_id = note_id and not (user_id = any (now_ids));
  if new_body is null then return; end if;
  -- People newly mentioned get one, if they could open it.
  insert into alerts (user_id, kind, project_id, item_id, actor_id, source, target_id)
  select p.id, 'mentioned', pid, note_id, auth.uid(), src, target
  from profiles p
  where p.id = any (now_ids) and not (p.id = any (was_ids))
    and p.id is distinct from auth.uid() and p.has_account
    and (case when allowed is null then public.person_can_access_project(p.id, pid) else p.id = any (allowed) end)
  on conflict (user_id, kind, item_id) do update
    set created_at = now(), read_at = null, actor_id = excluded.actor_id, source = excluded.source, target_id = excluded.target_id;
end;
$$;
revoke all on function public.sync_mention_alerts(uuid, text, uuid, uuid, text, text, uuid[]) from public, anon, authenticated;

-- ---- Each kind of note ------------------------------------------------------------------
-- (r is the row as it is now, or as it was when deleted.)

create or replace function public.mention_alerts_task_note()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'task', r.task_id, task_project(r.task_id),
    case when tg_op <> 'INSERT' then old.body end, case when tg_op <> 'DELETE' then new.body end);
  return null;
end;
$$;
drop trigger if exists task_notes_mention_alerts on public.task_notes;
create trigger task_notes_mention_alerts after insert or update of body or delete on public.task_notes
  for each row execute function public.mention_alerts_task_note();

create or replace function public.mention_alerts_scene_note()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'scene', r.scene_id, scene_project(r.scene_id),
    case when tg_op <> 'INSERT' then old.body end, case when tg_op <> 'DELETE' then new.body end);
  return null;
end;
$$;
drop trigger if exists scene_notes_mention_alerts on public.scene_notes;
create trigger scene_notes_mention_alerts after insert or update of body or delete on public.scene_notes
  for each row execute function public.mention_alerts_scene_note();

create or replace function public.mention_alerts_character_note()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'character', r.character_id, (select project_id from characters where id = r.character_id),
    case when tg_op <> 'INSERT' then old.body end, case when tg_op <> 'DELETE' then new.body end);
  return null;
end;
$$;
drop trigger if exists character_notes_mention_alerts on public.character_notes;
create trigger character_notes_mention_alerts after insert or update of body or delete on public.character_notes
  for each row execute function public.mention_alerts_character_note();

-- Team notes: only company admins and the person the note is about can read them.
create or replace function public.mention_alerts_team_note()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'team', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.body end, case when tg_op <> 'DELETE' then new.body end,
    array(select user_id from company_members where company_id = project_company(r.project_id) and is_admin) || r.user_id);
  return null;
end;
$$;
drop trigger if exists team_notes_mention_alerts on public.team_notes;
create trigger team_notes_mention_alerts after insert or update of body or delete on public.team_notes
  for each row execute function public.mention_alerts_team_note();

-- Shot notes open their scene.
create or replace function public.mention_alerts_shot()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'scene', r.scene_id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end);
  return null;
end;
$$;
drop trigger if exists shots_mention_alerts on public.shots;
create trigger shots_mention_alerts after insert or update of notes or delete on public.shots
  for each row execute function public.mention_alerts_shot();

-- A shoot day's title note and its call sheet notes.
create or replace function public.mention_alerts_shoot_day()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(note_key_id('shoot_days.note:' || r.id), 'shoot_day', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.note end, case when tg_op <> 'DELETE' then new.note end);
  perform sync_mention_alerts(note_key_id('shoot_days.notes:' || r.id), 'shoot_day', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end);
  return null;
end;
$$;
drop trigger if exists shoot_days_mention_alerts on public.shoot_days;
create trigger shoot_days_mention_alerts after insert or update of note, notes or delete on public.shoot_days
  for each row execute function public.mention_alerts_shoot_day();

-- Notes in a day's schedule (the words of a schedule item).
create or replace function public.mention_alerts_shoot_day_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'shoot_day', r.shoot_day_id, r.project_id,
    case when tg_op <> 'INSERT' then old.label end, case when tg_op <> 'DELETE' then new.label end);
  return null;
end;
$$;
drop trigger if exists shoot_day_items_mention_alerts on public.shoot_day_items;
create trigger shoot_day_items_mention_alerts after insert or update of label or delete on public.shoot_day_items
  for each row execute function public.mention_alerts_shoot_day_item();

-- A note on someone's call.
create or replace function public.mention_alerts_shoot_day_call()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(note_key_id('shoot_day_calls.note:' || r.shoot_day_id || ':' || r.user_id), 'shoot_day', r.shoot_day_id, r.project_id,
    case when tg_op <> 'INSERT' then old.note end, case when tg_op <> 'DELETE' then new.note end);
  return null;
end;
$$;
drop trigger if exists shoot_day_calls_mention_alerts on public.shoot_day_calls;
create trigger shoot_day_calls_mention_alerts after insert or update of note or delete on public.shoot_day_calls
  for each row execute function public.mention_alerts_shoot_day_call();

-- Element notes, and an element's note for one scene.
create or replace function public.mention_alerts_element()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'element', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end);
  return null;
end;
$$;
drop trigger if exists elements_mention_alerts on public.elements;
create trigger elements_mention_alerts after insert or update of notes or delete on public.elements
  for each row execute function public.mention_alerts_element();

create or replace function public.mention_alerts_scene_element()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(note_key_id('scene_elements.note:' || r.scene_id || ':' || r.element_id), 'element', r.element_id, r.project_id,
    case when tg_op <> 'INSERT' then old.note end, case when tg_op <> 'DELETE' then new.note end);
  return null;
end;
$$;
drop trigger if exists scene_elements_mention_alerts on public.scene_elements;
create trigger scene_elements_mention_alerts after insert or update of note or delete on public.scene_elements
  for each row execute function public.mention_alerts_scene_element();

-- A character's look in one scene.
create or replace function public.mention_alerts_scene_character()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(note_key_id('scene_characters.look_note:' || r.scene_id || ':' || r.character_id), 'character', r.character_id, r.project_id,
    case when tg_op <> 'INSERT' then old.look_note end, case when tg_op <> 'DELETE' then new.look_note end);
  return null;
end;
$$;
drop trigger if exists scene_characters_mention_alerts on public.scene_characters;
create trigger scene_characters_mention_alerts after insert or update of look_note or delete on public.scene_characters
  for each row execute function public.mention_alerts_scene_character();

-- Journal entries: whoever can read the entry (public: the project; private: the people
-- it's shared with). The author is never alerted.
create or replace function public.mention_alerts_journal()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform sync_mention_alerts(r.id, 'journal', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.body end, case when tg_op <> 'DELETE' then new.body end,
    case when r.visibility = 'public' then null
         else array(select user_id from journal_entry_shares where entry_id = r.id) end);
  return null;
end;
$$;
drop trigger if exists journal_entries_mention_alerts on public.journal_entries;
create trigger journal_entries_mention_alerts after insert or update of body or delete on public.journal_entries
  for each row execute function public.mention_alerts_journal();

-- Mentions take up room in a note's text, so the shorter note fields get more room
-- (what people see stays within the old limits; the app counts mentions as their names).
alter table public.shoot_day_calls drop constraint if exists shoot_day_calls_note_check;
alter table public.shoot_day_calls add constraint shoot_day_calls_note_check check (length(note) <= 2000);
alter table public.scene_elements drop constraint if exists scene_elements_note_check;
alter table public.scene_elements add constraint scene_elements_note_check check (length(note) <= 2000);
alter table public.scene_characters drop constraint if exists scene_characters_look_note_check;
alter table public.scene_characters add constraint scene_characters_look_note_check check (length(look_note) <= 3000);
alter table public.shoot_day_items drop constraint if exists shoot_day_items_label_check;
alter table public.shoot_day_items add constraint shoot_day_items_label_check check (length(label) <= 1000);
