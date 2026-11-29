-- The project journal: a free log of entries, each with a date, an optional title and
-- formatted text (HTML from the app's editor). The entries table and its sharing
-- table were made with the first schema; this adds what the journal page needs.
--
-- * Who sees an entry: only its author (private), the author and the people they
--   share it with (private, shared), or everyone on the project (public). Company
--   admins count as on every project, so they see public entries; private means
--   private, from admins too.
-- * People an entry is shared with see who else it's shared with.
-- * Only the author edits an entry. The author deletes it, and so can a company
--   admin when it's public.
-- * Entries take tags from the company's tag list (the same tags tasks use).
-- * Mentions of scenes, shoot days, people and so on live only in the text, as
--   <span data-type="mention" data-id="<kind>:<id>">; nothing else stores them, so
--   "entries that mention this scene" is a search of the text that each person's
--   own access rules filter.

-- ---- Entries: tidy on save -------------------------------------------------------

create or replace function public.tidy_journal_entry()
returns trigger language plpgsql as $$
begin
  new.title := nullif(trim(new.title), '');
  new.body := coalesce(new.body, '');
  if tg_op = 'UPDATE' then
    new.project_id := old.project_id;
    new.author_id := old.author_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists journal_entries_tidy on public.journal_entries;
create trigger journal_entries_tidy before insert or update on public.journal_entries
  for each row execute function public.tidy_journal_entry();

do $$ begin
  alter table public.journal_entries add constraint journal_title_length check (length(title) <= 200);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.journal_entries add constraint journal_body_length check (length(body) <= 200000);
exception when duplicate_object then null; end $$;

-- An entry made public is for everyone on the project, so its private shares go.
create or replace function public.journal_public_drops_shares()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.visibility = 'public' and old.visibility = 'private' then
    delete from journal_entry_shares where entry_id = new.id;
  end if;
  return null;
end;
$$;
drop trigger if exists journal_entries_public on public.journal_entries;
create trigger journal_entries_public after update of visibility on public.journal_entries
  for each row execute function public.journal_public_drops_shares();

-- The author deletes an entry; a company admin can also delete a public one.
drop policy if exists journal_delete on public.journal_entries;
create policy journal_delete on public.journal_entries for delete to authenticated
  using (author_id = auth.uid()
         or (visibility = 'public' and public.is_company_admin(public.project_company(project_id))));

-- ---- Shares ------------------------------------------------------------------------

-- Only private entries are shared, and only with people on the project.
create or replace function public.check_journal_share()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select visibility from journal_entries where id = new.entry_id) <> 'private' then
    raise exception 'Only private journal entries are shared with chosen people';
  end if;
  if not exists (select 1 from project_members pm join journal_entries e on e.project_id = pm.project_id
                 where e.id = new.entry_id and pm.user_id = new.user_id) then
    raise exception 'Journal entries can only be shared with people on the project';
  end if;
  if new.user_id = (select author_id from journal_entries where id = new.entry_id) then
    raise exception 'The author always sees their own entry';
  end if;
  return new;
end;
$$;

-- Everyone an entry is shared with sees who else has it.
drop policy if exists journal_shares_select on public.journal_entry_shares;
create policy journal_shares_select on public.journal_entry_shares for select to authenticated
  using (public.is_journal_author(entry_id) or public.is_shared_with_me(entry_id));

-- ---- Tags ----------------------------------------------------------------------------

create table if not exists public.journal_entry_tags (
  entry_id uuid not null references public.journal_entries (id) on delete cascade,
  tag_id   uuid not null references public.task_tags (id) on delete cascade,
  primary key (entry_id, tag_id)
);
create index if not exists journal_entry_tags_tag_idx on public.journal_entry_tags (tag_id);

-- A tag must be one of the entry's company's tags.
create or replace function public.check_journal_tag()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select company_id from task_tags where id = new.tag_id)
     is distinct from (select project_company(project_id) from journal_entries where id = new.entry_id) then
    raise exception 'That tag belongs to another company';
  end if;
  return new;
end;
$$;
drop trigger if exists journal_entry_tags_check on public.journal_entry_tags;
create trigger journal_entry_tags_check before insert or update on public.journal_entry_tags
  for each row execute function public.check_journal_tag();

alter table public.journal_entry_tags enable row level security;

-- Seen by whoever can see the entry (the entries' own rules apply inside).
drop policy if exists journal_entry_tags_select on public.journal_entry_tags;
create policy journal_entry_tags_select on public.journal_entry_tags for select to authenticated
  using (exists (select 1 from public.journal_entries e where e.id = entry_id));
drop policy if exists journal_entry_tags_insert on public.journal_entry_tags;
create policy journal_entry_tags_insert on public.journal_entry_tags for insert to authenticated
  with check (public.is_journal_author(entry_id));
drop policy if exists journal_entry_tags_delete on public.journal_entry_tags;
create policy journal_entry_tags_delete on public.journal_entry_tags for delete to authenticated
  using (public.is_journal_author(entry_id));

grant select, insert, delete on public.journal_entry_tags to authenticated;

-- How many tasks use each category and tag, and how many journal entries each tag.
drop function if exists public.task_label_usage(uuid);
create or replace function public.task_label_usage(cid uuid)
returns table(kind text, id uuid, tasks bigint, entries bigint)
language sql stable security definer set search_path = public as $$
  select 'category', c.id, count(t.id), 0::bigint from task_categories c left join tasks t on t.category_id = c.id
   where c.company_id = cid and public.is_company_member(cid) group by c.id
  union all
  select 'tag', g.id,
         (select count(*) from task_tag_links l where l.tag_id = g.id),
         (select count(*) from journal_entry_tags j where j.tag_id = g.id)
    from task_tags g
   where g.company_id = cid and public.is_company_member(cid);
$$;

-- ---- Audit trail ----------------------------------------------------------------------

-- A tag on a private entry is private like the entry.
do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'journal_entry_tags' then
    k := (r->>'entry_id') || ':' || (r->>'tag_id'); ptable := 'journal_entries'; pkey := r->>'entry_id';
    pid := (select project_id from journal_entries where id = pkey::uuid);
    priv := coalesce((select visibility = 'private' from journal_entries where id = pkey::uuid), true);
    label := 'Tag ' || coalesce((select name from task_tags where id = (r->>'tag_id')::uuid), '');
  else
    label := null;
  end case;$r$);
  if src not like '%journal_entry_tags%' then
    raise exception 'audit_row changed; update the journal migration';
  end if;
  execute src;
end;
$$;

drop trigger if exists "Audit change" on public.journal_entry_tags;
create trigger "Audit change" after insert or update or delete on public.journal_entry_tags
  for each row execute function public.audit_row();
