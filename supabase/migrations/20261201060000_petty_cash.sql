-- Budgeting phase 2, part 3: petty cash floats.
--
-- A float is cash handed to one person on the production (a PA, the art department) to
-- pay for small things. A budget manager gives it (and tops it up, or takes cash back),
-- and every move is kept with its date. What the holder buys is an expense on the float
-- (Paid by: Petty cash), coded to a budget account like any other, so it reaches the
-- budget's Actual once approved. The float itself isn't spending: it's cash out.
--
--   On hand = cash given − cash returned − receipts (every expense on it but rejected ones)
--
-- A float closes only at zero on hand, and a closed float takes no more receipts or cash.
--
-- Who does what:
-- * Managers give, top up, take back, close and delete floats, and add receipts to any.
-- * Viewers read every float.
-- * The holder (who must have budget access) sees their own floats and every receipt on
--   them, and adds their receipts to them as Submitted expenses.

create table if not exists public.petty_cash_floats (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  -- PC-01, PC-02… numbered per project, never reused.
  number      int not null,
  holder_id   uuid references public.profiles (id) on update cascade on delete set null,
  purpose     text not null check (length(trim(purpose)) between 1 and 200),
  status      text not null default 'open' check (status in ('open', 'closed')),
  notes       text check (notes is null or length(notes) <= 3000),
  created_by  uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  closed_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, number)
);
create index if not exists petty_cash_floats_holder_idx on public.petty_cash_floats (holder_id);

-- Cash given to the holder (the first amount and every top-up) or handed back.
create table if not exists public.petty_cash_moves (
  id          uuid primary key default gen_random_uuid(),
  float_id    uuid not null references public.petty_cash_floats (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  kind        text not null check (kind in ('given', 'returned')),
  amount      numeric(14, 2) not null check (amount > 0),
  moved_on    date not null default current_date,
  description text check (description is null or length(description) <= 200),
  created_by  uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists petty_cash_moves_float_idx on public.petty_cash_moves (float_id, moved_on);

alter table public.expenses add column if not exists float_id uuid references public.petty_cash_floats (id) on delete restrict;
create index if not exists expenses_float_idx on public.expenses (float_id);

-- Someone's access to a project's budget, for checks run as the caller (budget_level_of
-- itself isn't callable by them).
create or replace function public.person_budget_level(uid uuid, pid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when can_edit_budget(pid) then budget_level_of(uid, pid) end;
$$;
revoke all on function public.person_budget_level(uuid, uuid) from public, anon;
grant execute on function public.person_budget_level(uuid, uuid) to authenticated;

-- Who has budget access on a project (for budget managers picking who holds a float).
create or replace function public.budget_people(pid uuid)
returns table (user_id uuid, level text) language sql stable security definer set search_path = public as $$
  select u, l from (
    select user_id u, 'manager' l from company_members where company_id = project_company(pid) and is_admin
    union all
    select a.user_id, a.level from project_budget_access a
    where a.project_id = pid and not exists (select 1 from company_members m where m.company_id = project_company(pid) and m.user_id = a.user_id and m.is_admin)
  ) x where can_edit_budget(pid);
$$;
revoke all on function public.budget_people(uuid) from public, anon;
grant execute on function public.budget_people(uuid) to authenticated;

-- What a float has on hand, from everything on it (whoever can see what).
create or replace function public.float_on_hand(fid uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(case kind when 'given' then amount else -amount end) from petty_cash_moves where float_id = fid), 0)
       - coalesce((select sum(amount) from expenses where float_id = fid and status <> 'rejected'), 0);
$$;
revoke all on function public.float_on_hand(uuid) from public, anon, authenticated;

-- The caller holds this float (and still has budget access to its project).
create or replace function public.holds_float(fid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from petty_cash_floats f where f.id = fid and f.holder_id = auth.uid() and budget_level(f.project_id) is not null);
$$;
grant execute on function public.holds_float(uuid) to authenticated;

create or replace function public.check_petty_cash_float()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.purpose := trim(new.purpose);
  new.notes := nullif(trim(new.notes), '');
  new.updated_at := now();
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('pc:' || new.project_id::text));
    new.number := coalesce((select max(number) from petty_cash_floats where project_id = new.project_id), 0) + 1;
    if new.status <> 'open' then raise exception 'A new float starts open'; end if;
  elsif new.project_id <> old.project_id or new.number <> old.number then
    raise exception 'A float keeps its project and number';
  end if;
  if tg_op = 'INSERT' and new.holder_id is null then raise exception 'Pick who holds the cash'; end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'closed' then
      if float_on_hand(new.id) <> 0 then
        raise exception 'It still has % on hand. Record the cash returned (or the missing receipts) first.', to_char(float_on_hand(new.id), 'FM$999,999,990.00');
      end if;
      new.closed_at := now();
    else
      new.closed_at := null;
    end if;
  elsif tg_op = 'UPDATE' then
    new.closed_at := old.closed_at;
  end if;
  return new;
end;
$$;
drop trigger if exists petty_cash_floats_check on public.petty_cash_floats;
create trigger petty_cash_floats_check before insert or update on public.petty_cash_floats
  for each row execute function public.check_petty_cash_float();

-- Whoever saves it: the holder must have budget access, so they can add their receipts.
-- (Not checked when a waiting profile is claimed and its id follows into this link.)
create or replace function public.petty_cash_float_rules()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.holder_id is not null and (tg_op = 'INSERT' or new.holder_id is distinct from old.holder_id)
     and public.person_budget_level(new.holder_id, new.project_id) is null then
    raise exception 'Give them budget access first (Submitter is enough), so they can add their receipts';
  end if;
  return new;
end;
$$;
drop trigger if exists petty_cash_floats_rules on public.petty_cash_floats;
create trigger petty_cash_floats_rules before insert or update on public.petty_cash_floats
  for each row execute function public.petty_cash_float_rules();

alter table public.petty_cash_floats enable row level security;
drop policy if exists petty_cash_floats_select on public.petty_cash_floats;
create policy petty_cash_floats_select on public.petty_cash_floats for select to authenticated using (
  public.can_read_budget(project_id) or (holder_id = auth.uid() and public.budget_level(project_id) is not null));
drop policy if exists petty_cash_floats_insert on public.petty_cash_floats;
create policy petty_cash_floats_insert on public.petty_cash_floats for insert to authenticated with check (public.can_edit_budget(project_id));
drop policy if exists petty_cash_floats_update on public.petty_cash_floats;
create policy petty_cash_floats_update on public.petty_cash_floats for update to authenticated
  using (public.can_edit_budget(project_id)) with check (public.can_edit_budget(project_id));
drop policy if exists petty_cash_floats_delete on public.petty_cash_floats;
create policy petty_cash_floats_delete on public.petty_cash_floats for delete to authenticated using (public.can_edit_budget(project_id));
grant select, insert, update, delete on public.petty_cash_floats to authenticated;

create or replace function public.check_petty_cash_move()
returns trigger language plpgsql security definer set search_path = public as $$
declare f record;
begin
  select * into f from petty_cash_floats where id = new.float_id;
  new.project_id := f.project_id;
  new.description := nullif(trim(new.description), '');
  if tg_op = 'UPDATE' and new.float_id <> old.float_id then raise exception 'Cash given or returned stays on its float'; end if;
  if f.status = 'closed' then raise exception 'PC-% is closed. Reopen it first.', lpad(f.number::text, 2, '0'); end if;
  return new;
end;
$$;
drop trigger if exists petty_cash_moves_check on public.petty_cash_moves;
create trigger petty_cash_moves_check before insert or update on public.petty_cash_moves
  for each row execute function public.check_petty_cash_move();

-- Nothing comes off a closed float either.
create or replace function public.guard_petty_cash_move_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from petty_cash_floats where id = old.float_id and status = 'closed') then
    raise exception 'That float is closed. Reopen it first.';
  end if;
  return old;
end;
$$;
drop trigger if exists petty_cash_moves_delete_guard on public.petty_cash_moves;
create trigger petty_cash_moves_delete_guard before delete on public.petty_cash_moves
  for each row execute function public.guard_petty_cash_move_delete();

alter table public.petty_cash_moves enable row level security;
drop policy if exists petty_cash_moves_select on public.petty_cash_moves;
create policy petty_cash_moves_select on public.petty_cash_moves for select to authenticated using (
  public.can_read_budget(project_id) or public.holds_float(float_id));
drop policy if exists petty_cash_moves_insert on public.petty_cash_moves;
create policy petty_cash_moves_insert on public.petty_cash_moves for insert to authenticated with check (
  public.can_edit_budget((select project_id from public.petty_cash_floats where id = float_id)));
drop policy if exists petty_cash_moves_update on public.petty_cash_moves;
create policy petty_cash_moves_update on public.petty_cash_moves for update to authenticated
  using (public.can_edit_budget(project_id)) with check (public.can_edit_budget(project_id));
drop policy if exists petty_cash_moves_delete on public.petty_cash_moves;
create policy petty_cash_moves_delete on public.petty_cash_moves for delete to authenticated using (public.can_edit_budget(project_id));
grant select, insert, update, delete on public.petty_cash_moves to authenticated;

-- An expense on a float: same project, an open float, paid by petty cash; a submitter puts
-- receipts only on a float they hold. Receipts on a closed float stay as they are.
create or replace function public.check_expense_float()
returns trigger language plpgsql security definer set search_path = public as $$
declare f record;
begin
  if new.float_id is null then return new; end if;
  new.method := 'petty_cash';
  if tg_op = 'UPDATE' and new.float_id is not distinct from old.float_id
     and new.amount is not distinct from old.amount and new.status is not distinct from old.status then
    return new;
  end if;
  select * into f from petty_cash_floats where id = new.float_id;
  if f.project_id is distinct from new.project_id then raise exception 'That float belongs to another project'; end if;
  if f.status = 'closed' then raise exception 'PC-% is closed. A budget manager can reopen it.', lpad(f.number::text, 2, '0'); end if;
  return new;
end;
$$;
drop trigger if exists expenses_float_check on public.expenses;
create trigger expenses_float_check before insert or update on public.expenses
  for each row execute function public.check_expense_float();

-- Whoever saves it: anyone but a manager puts receipts only on a float they hold.
create or replace function public.expense_float_rules()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') or new.float_id is null then return new; end if;
  if (tg_op = 'INSERT' or new.float_id is distinct from old.float_id)
     and coalesce(public.budget_level(new.project_id), '') <> 'manager' and not public.holds_float(new.float_id) then
    raise exception 'Put receipts only on a float you hold';
  end if;
  return new;
end;
$$;
drop trigger if exists expenses_float_rules on public.expenses;
create trigger expenses_float_rules before insert or update on public.expenses
  for each row execute function public.expense_float_rules();

-- The holder sees every receipt on their float, including ones a manager added for them.
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select to authenticated using (
  public.can_read_budget(project_id)
  or (submitted_by = auth.uid() and public.budget_level(project_id) = 'submitter')
  or (float_id is not null and public.holds_float(float_id)));

-- Each float's money: given, returned, receipts (not rejected), on hand. Budget readers
-- get every float; a holder their own.
create or replace function public.petty_cash_totals(pid uuid)
returns table (float_id uuid, given numeric, returned numeric, spent numeric, on_hand numeric, n int)
language sql stable security definer set search_path = public as $$
  select f.id,
    coalesce(m.given, 0), coalesce(m.returned, 0), coalesce(e.spent, 0),
    coalesce(m.given, 0) - coalesce(m.returned, 0) - coalesce(e.spent, 0), coalesce(e.n, 0)
  from petty_cash_floats f
  left join (select float_id, sum(amount) filter (where kind = 'given') given, sum(amount) filter (where kind = 'returned') returned
             from petty_cash_moves group by float_id) m on m.float_id = f.id
  left join (select float_id, sum(amount) filter (where status <> 'rejected') spent, count(*)::int n
             from expenses where float_id is not null group by float_id) e on e.float_id = f.id
  where f.project_id = pid and (can_read_budget(pid) or (f.holder_id = auth.uid() and budget_level(pid) is not null));
$$;
revoke all on function public.petty_cash_totals(uuid) from public, anon;
grant execute on function public.petty_cash_totals(uuid) to authenticated;

-- A float with receipts can't be deleted (close it instead); its cash moves go with it.
create or replace function public.guard_float_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from projects where id = old.project_id) then return old; end if;
  select count(*) into n from expenses where float_id = old.id;
  if n > 0 then
    raise exception 'PC-% has % receipt%. Close it instead.', lpad(old.number::text, 2, '0'), n, case when n = 1 then '' else 's' end;
  end if;
  return old;
end;
$$;
drop trigger if exists petty_cash_floats_delete_guard on public.petty_cash_floats;
create trigger petty_cash_floats_delete_guard before delete on public.petty_cash_floats
  for each row execute function public.guard_float_delete();

-- @ mentions in a float's notes: people who can read the budget, and the holder.
create or replace function public.mention_alerts_petty_cash()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if not exists (select 1 from projects where id = r.project_id) then return null; end if;
  perform sync_mention_alerts(note_key_id('petty_cash_floats.notes:' || r.id), 'petty_cash', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end,
    budget_readers(r.project_id) || coalesce(array[r.holder_id], '{}'::uuid[]));
  return null;
end;
$$;
drop trigger if exists petty_cash_floats_mention_alerts on public.petty_cash_floats;
create trigger petty_cash_floats_mention_alerts after insert or update of notes or delete on public.petty_cash_floats
  for each row execute function public.mention_alerts_petty_cash();

-- ---- Audit trail ----------------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'petty_cash_floats' then
    pid := (r->>'project_id')::uuid;
    label := concat_ws(': ', 'PC-' || lpad(r->>'number', 2, '0'), r->>'purpose');
  when 'petty_cash_moves' then
    pid := (r->>'project_id')::uuid;
    label := concat_ws(' ', 'PC-' || lpad((select number::text from petty_cash_floats where id = (r->>'float_id')::uuid), 2, '0'),
      case r->>'kind' when 'given' then 'cash given' else 'cash returned' end, to_char((r->>'moved_on')::date, 'Mon FMDD, YYYY'));
  else
    label := null;
  end case;$r$);
  if src not like '%''petty_cash_floats''%' then
    raise exception 'audit_row changed; update the petty cash migration';
  end if;
  execute src;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['petty_cash_floats', 'petty_cash_moves'] loop
    execute format('drop trigger if exists "Audit change" on public.%I', t);
    execute format('create trigger "Audit change" after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end;
$$;
