-- Alerts: a person's own list of things that need their attention, shown under the
-- bell in the header. The first kind is "a journal entry was shared with you".
--
-- * The database makes alerts itself (triggers), so nobody can send one by hand.
-- * Each person sees and changes only their own, and can only mark them read or
--   unread.
-- * An alert goes when what it points to can no longer be opened by that person:
--   the entry is unshared with them, made private to its author only, or deleted.
--   (An entry made public keeps its alerts: everyone on the project can read it.)
-- * Only people with an account get alerts.
-- * Alerts aren't in the activity log: they are only a copy of something that is
--   (the share), plus each person's read or unread mark.

create table if not exists public.alerts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade on update cascade,
  kind       text not null check (kind in ('journal_shared')),
  project_id uuid references public.projects (id) on delete cascade,
  item_id    uuid not null,
  actor_id   uuid references public.profiles (id) on delete set null on update cascade,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists alerts_user_idx on public.alerts (user_id, created_at desc);
create index if not exists alerts_item_idx on public.alerts (kind, item_id);
create unique index if not exists alerts_one_per_item on public.alerts (user_id, kind, item_id);

alter table public.alerts enable row level security;

drop policy if exists alerts_select on public.alerts;
create policy alerts_select on public.alerts for select to authenticated using (user_id = auth.uid());
drop policy if exists alerts_update on public.alerts;
create policy alerts_update on public.alerts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, update on public.alerts to authenticated;

-- Only the read mark changes.
create or replace function public.alerts_only_read()
returns trigger language plpgsql as $$
begin
  if (new.user_id, new.kind, new.project_id, new.item_id, new.actor_id, new.created_at)
     is distinct from (old.user_id, old.kind, old.project_id, old.item_id, old.actor_id, old.created_at)
     and current_user = 'authenticated' then
    raise exception 'Only an alert''s read mark can be changed';
  end if;
  return new;
end;
$$;
drop trigger if exists alerts_only_read on public.alerts;
create trigger alerts_only_read before update on public.alerts
  for each row execute function public.alerts_only_read();

-- Sharing an entry alerts the person it's shared with (if they have an account).
create or replace function public.alert_journal_shared()
returns trigger language plpgsql security definer set search_path = public as $$
declare e record;
begin
  if not coalesce((select has_account from profiles where id = new.user_id), false) then return null; end if;
  select project_id, author_id into e from journal_entries where id = new.entry_id;
  insert into alerts (user_id, kind, project_id, item_id, actor_id)
  values (new.user_id, 'journal_shared', e.project_id, new.entry_id, coalesce(auth.uid(), e.author_id))
  on conflict (user_id, kind, item_id) do update set created_at = now(), read_at = null, actor_id = excluded.actor_id;
  return null;
end;
$$;
drop trigger if exists journal_shares_alert on public.journal_entry_shares;
create trigger journal_shares_alert after insert on public.journal_entry_shares
  for each row execute function public.alert_journal_shared();

-- Unsharing (or deleting the entry) takes the alert away, unless the entry went public.
create or replace function public.unalert_journal_shared()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select visibility = 'public' from journal_entries where id = old.entry_id), false) then return null; end if;
  delete from alerts where kind = 'journal_shared' and item_id = old.entry_id and user_id = old.user_id;
  return null;
end;
$$;
drop trigger if exists journal_shares_unalert on public.journal_entry_shares;
create trigger journal_shares_unalert after delete on public.journal_entry_shares
  for each row execute function public.unalert_journal_shared();

-- A public entry made private again (only the author) takes its leftover alerts away.
create or replace function public.unalert_journal_private()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.visibility = 'private' and old.visibility = 'public' then
    delete from alerts a where a.kind = 'journal_shared' and a.item_id = new.id
      and not exists (select 1 from journal_entry_shares s where s.entry_id = new.id and s.user_id = a.user_id);
  end if;
  return null;
end;
$$;
drop trigger if exists journal_entries_unalert on public.journal_entries;
create trigger journal_entries_unalert after update of visibility on public.journal_entries
  for each row execute function public.unalert_journal_private();

-- Deleting an entry takes all its alerts away.
create or replace function public.unalert_journal_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from alerts where kind = 'journal_shared' and item_id = old.id;
  return null;
end;
$$;
drop trigger if exists journal_entries_deleted_unalert on public.journal_entries;
create trigger journal_entries_deleted_unalert after delete on public.journal_entries
  for each row execute function public.unalert_journal_deleted();
