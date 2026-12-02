-- Budgeting phase 3, part 1: money in.
--
-- Where the production's money comes from: investors, loans, grants, sponsors and product
-- placement, tax credits, pre-sales, crowdfunding and the filmmaker's own money. Each
-- source has the amount pledged, its terms (as notes) and a contact, and the payments
-- it makes: each one expected on a date, then received on a date.
--
-- The cash position combines it with what's gone out:
--
--   Cash on hand = money received − paid expenses − petty cash handed out (less returned)
--                  − actuals typed straight into the budget
--   Free cash    = cash on hand − approved bills not yet paid − open purchase orders
--
-- Who sees what (Michael's choice, 2026-12-02): funding is more sensitive than the budget,
-- since a Viewer can be an investor. Company admins and budget Managers see and change
-- every source and payment. Viewers see only the totals (money_in_flow, which never names
-- a source). Submitters see nothing.

create table if not exists public.funding_sources (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  kind          text not null default 'investor' check (kind in
                  ('investor', 'loan', 'grant', 'sponsor', 'tax_credit', 'presale', 'crowdfunding', 'own_money', 'other')),
  name          text not null check (length(trim(name)) between 1 and 200),
  -- in_talks: not counted yet; pledged and signed: what's still due is expected; declined: nothing more expected.
  status        text not null default 'pledged' check (status in ('in_talks', 'pledged', 'signed', 'declined')),
  pledged       numeric(14, 2) not null default 0 check (pledged >= 0),
  contact_name  text check (contact_name is null or length(contact_name) <= 200),
  contact_email text check (contact_email is null or length(contact_email) <= 320),
  contact_phone text check (contact_phone is null or length(contact_phone) <= 40),
  -- The terms (equity share, interest, conditions, when it's paid back) and anything else.
  notes         text check (notes is null or length(notes) <= 5000),
  created_by    uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists funding_sources_project_idx on public.funding_sources (project_id);

-- A payment from a source: expected (a date it's due, or none yet), then received.
create table if not exists public.funding_payments (
  id          uuid primary key default gen_random_uuid(),
  source_id   uuid not null references public.funding_sources (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  amount      numeric(14, 2) not null check (amount > 0),
  expected_on date,
  received_on date,
  description text check (description is null or length(description) <= 200),
  created_by  uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists funding_payments_source_idx on public.funding_payments (source_id);
create index if not exists funding_payments_project_idx on public.funding_payments (project_id);

create or replace function public.check_funding_source()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := trim(new.name);
  new.contact_name := nullif(trim(new.contact_name), '');
  new.contact_email := nullif(trim(new.contact_email), '');
  new.contact_phone := nullif(trim(new.contact_phone), '');
  if new.contact_email is not null then new.contact_email := public.check_email(new.contact_email); end if;
  if new.contact_phone is not null then new.contact_phone := public.format_phone(new.contact_phone); end if;
  new.notes := nullif(trim(new.notes), '');
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.project_id <> old.project_id then raise exception 'A funding source stays on its project'; end if;
  return new;
end;
$$;
drop trigger if exists funding_sources_check on public.funding_sources;
create trigger funding_sources_check before insert or update on public.funding_sources
  for each row execute function public.check_funding_source();

create or replace function public.check_funding_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.project_id := (select project_id from funding_sources where id = new.source_id);
  new.description := nullif(trim(new.description), '');
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.source_id <> old.source_id then raise exception 'A payment stays on its source'; end if;
  return new;
end;
$$;
drop trigger if exists funding_payments_check on public.funding_payments;
create trigger funding_payments_check before insert or update on public.funding_payments
  for each row execute function public.check_funding_payment();

-- Money that came in is the record of it: a source with received payments can't be deleted
-- (mark it Declined, or delete those payments first).
create or replace function public.guard_funding_source_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from projects where id = old.project_id) then return old; end if;
  select count(*) into n from funding_payments where source_id = old.id and received_on is not null;
  if n > 0 then
    raise exception '% has % received payment%. Delete those first if they were entered by mistake.', old.name, n, case when n = 1 then '' else 's' end;
  end if;
  return old;
end;
$$;
drop trigger if exists funding_sources_delete_guard on public.funding_sources;
create trigger funding_sources_delete_guard before delete on public.funding_sources
  for each row execute function public.guard_funding_source_delete();

alter table public.funding_sources enable row level security;
drop policy if exists funding_sources_select on public.funding_sources;
create policy funding_sources_select on public.funding_sources for select to authenticated using (public.can_edit_budget(project_id));
drop policy if exists funding_sources_insert on public.funding_sources;
create policy funding_sources_insert on public.funding_sources for insert to authenticated with check (public.can_edit_budget(project_id));
drop policy if exists funding_sources_update on public.funding_sources;
create policy funding_sources_update on public.funding_sources for update to authenticated
  using (public.can_edit_budget(project_id)) with check (public.can_edit_budget(project_id));
drop policy if exists funding_sources_delete on public.funding_sources;
create policy funding_sources_delete on public.funding_sources for delete to authenticated using (public.can_edit_budget(project_id));
grant select, insert, update, delete on public.funding_sources to authenticated;

alter table public.funding_payments enable row level security;
drop policy if exists funding_payments_select on public.funding_payments;
create policy funding_payments_select on public.funding_payments for select to authenticated using (public.can_edit_budget(project_id));
drop policy if exists funding_payments_insert on public.funding_payments;
create policy funding_payments_insert on public.funding_payments for insert to authenticated with check (
  public.can_edit_budget((select project_id from public.funding_sources where id = source_id)));
drop policy if exists funding_payments_update on public.funding_payments;
create policy funding_payments_update on public.funding_payments for update to authenticated
  using (public.can_edit_budget(project_id)) with check (public.can_edit_budget(project_id));
drop policy if exists funding_payments_delete on public.funding_payments;
create policy funding_payments_delete on public.funding_payments for delete to authenticated using (public.can_edit_budget(project_id));
grant select, insert, update, delete on public.funding_payments to authenticated;

-- The project's money in and out, by date and kind, without naming any source: what the
-- cash position is built from. Budget managers and viewers get it; anyone else nothing.
--   received        money received (by received_on)
--   expected        payments still to come from pledged or signed sources (by expected_on; null = no date yet)
--   unscheduled     pledged but not yet set as a payment (no date)
--   paid            paid expenses, not counting receipts on a float (by spent_on)
--   float_given     petty cash handed out (by moved_on)
--   float_returned  petty cash handed back (by moved_on)
--   earlier         actuals typed straight into the budget (no date)
--   bills           approved expenses not yet paid, not on a float (no date: due now)
--   committed       what approved purchase orders still have open (no date)
create or replace function public.money_in_flow(pid uuid)
returns table (on_date date, kind text, amount numeric) language sql stable security definer set search_path = public as $$
  select * from (
    select received_on, 'received', sum(amount) from funding_payments
      where project_id = pid and received_on is not null group by received_on
    union all
    select p.expected_on, 'expected', sum(p.amount) from funding_payments p join funding_sources s on s.id = p.source_id
      where p.project_id = pid and p.received_on is null and s.status in ('pledged', 'signed') group by p.expected_on
    union all
    select null::date, 'unscheduled', sum(greatest(s.pledged - coalesce((select sum(amount) from funding_payments where source_id = s.id), 0), 0))
      from funding_sources s where s.project_id = pid and s.status in ('pledged', 'signed')
    union all
    select spent_on, 'paid', sum(amount) from expenses
      where project_id = pid and status = 'paid' and float_id is null group by spent_on
    union all
    select moved_on, case kind when 'given' then 'float_given' else 'float_returned' end, sum(amount) from petty_cash_moves
      where project_id = pid group by moved_on, kind
    union all
    select null::date, 'earlier', sum(quick_actual) from budget_accounts where project_id = pid and quick_actual is not null
    union all
    select null::date, 'bills', sum(amount) from expenses
      where project_id = pid and status = 'approved' and float_id is null
    union all
    select null::date, 'committed', sum(c.amount) from budget_committed(pid) c
  ) x (on_date, kind, amount)
  where coalesce(amount, 0) <> 0 and can_read_budget(pid);
$$;
revoke all on function public.money_in_flow(uuid) from public, anon;
grant execute on function public.money_in_flow(uuid) to authenticated;

-- @ mentions in a source's notes: only people who can see funding (budget managers).
create or replace function public.mention_alerts_funding()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if not exists (select 1 from projects where id = r.project_id) then return null; end if;
  perform sync_mention_alerts(note_key_id('funding_sources.notes:' || r.id), 'funding', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end,
    budget_managers(r.project_id));
  return null;
end;
$$;
drop trigger if exists funding_sources_mention_alerts on public.funding_sources;
create trigger funding_sources_mention_alerts after insert or update of notes or delete on public.funding_sources
  for each row execute function public.mention_alerts_funding();

-- ---- Audit trail ----------------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'funding_sources' then
    pid := (r->>'project_id')::uuid;
    label := r->>'name';
  when 'funding_payments' then
    pid := (r->>'project_id')::uuid;
    label := concat_ws(' ', (select name from funding_sources where id = (r->>'source_id')::uuid),
      case when r->>'received_on' is not null then 'received ' || to_char((r->>'received_on')::date, 'Mon FMDD, YYYY')
           when r->>'expected_on' is not null then 'expected ' || to_char((r->>'expected_on')::date, 'Mon FMDD, YYYY')
           else 'payment' end);
  else
    label := null;
  end case;$r$);
  if src not like '%''funding_sources''%' then
    raise exception 'audit_row changed; update the money in migration';
  end if;
  execute src;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['funding_sources', 'funding_payments'] loop
    execute format('drop trigger if exists "Audit change" on public.%I', t);
    execute format('create trigger "Audit change" after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end;
$$;
