-- Budgeting phase 2, part 2: vendors get their own company page, a budget line can pay a
-- vendor, and purchase orders record money promised to vendors (Committed).

-- ---- Vendors: address and what they supply ---------------------------------------------

alter table public.vendors add column if not exists address text check (address is null or length(address) <= 300);
alter table public.vendors add column if not exists supplies text check (supplies is null or length(supplies) <= 120);

create or replace function public.tidy_vendor()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := trim(new.name);
  new.contact_name := nullif(trim(new.contact_name), '');
  new.address := nullif(trim(new.address), '');
  new.supplies := nullif(trim(new.supplies), '');
  new.phone := public.format_phone(nullif(trim(new.phone), ''));
  new.email := public.check_email(nullif(trim(new.email), ''));
  new.updated_at := now();
  if exists (select 1 from vendors where company_id = new.company_id and id <> new.id and lower(name) = lower(new.name)) then
    raise exception 'There is already a vendor called %', new.name;
  end if;
  return new;
end;
$$;

-- ---- A budget line can pay a vendor -------------------------------------------------------
-- A detail line pays either a person in its role or a vendor (picking a vendor clears the
-- person). Adding an expense from the line fills in who was paid.

alter table public.budget_lines add column if not exists vendor_id uuid references public.vendors (id) on delete set null;
create index if not exists budget_lines_vendor_idx on public.budget_lines (vendor_id);

create or replace function public.budget_line_vendor()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.vendor_id is not null and (tg_op = 'INSERT' or new.vendor_id is distinct from old.vendor_id) then
    if (select company_id from vendors where id = new.vendor_id) is distinct from project_company(new.project_id) then
      raise exception 'That vendor belongs to another company';
    end if;
    if new.kind <> 'detail' then raise exception 'Only a line (not a group or note) pays a vendor'; end if;
    new.person_id := null;
  elsif new.person_id is not null and tg_op = 'UPDATE' and new.person_id is distinct from old.person_id then
    new.vendor_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists budget_lines_vendor on public.budget_lines;
create trigger budget_lines_vendor before insert or update on public.budget_lines
  for each row execute function public.budget_line_vendor();

-- Copies keep the line's vendor too.
create or replace function public.copy_budget(src uuid, new_name text)
returns uuid language plpgsql security invoker set search_path = public as $$
declare nid uuid; gmap jsonb := '{}'; lmap jsonb := '{}'; g record; l record; new_line uuid;
begin
  -- Copied lines carry their notes, but the people in them were already alerted.
  perform set_config('mp.copying_budget', 'on', true);
  insert into budgets (project_id, name, currency, estimate_date, notes)
  select project_id, new_name, currency, estimate_date, notes from budgets where id = src
  returning id into nid;
  if nid is null then raise exception 'Version not found'; end if;
  for g in select * from budget_globals where budget_id = src order by sort_order loop
    insert into budget_globals (budget_id, project_id, name, value, source, sort_order)
    values (nid, g.project_id, g.name, g.value, g.source, g.sort_order) returning id into new_line;
    gmap := gmap || jsonb_build_object(g.id::text, new_line);
  end loop;
  -- Groups first, so lines inside them find their new group.
  for l in select * from budget_lines where budget_id = src order by (parent_id is not null), sort_order loop
    insert into budget_lines (budget_id, project_id, account_id, parent_id, kind, description, amount, unit, x, rate, global_id, phase, notes, sort_order, role_id, person_id, line_key, vendor_id)
    values (nid, l.project_id, l.account_id, (lmap->>(l.parent_id::text))::uuid, l.kind, l.description, l.amount, l.unit, l.x, l.rate,
            (gmap->>(l.global_id::text))::uuid, l.phase, l.notes, l.sort_order, l.role_id, l.person_id, l.line_key, l.vendor_id)
    returning id into new_line;
    lmap := lmap || jsonb_build_object(l.id::text, new_line);
  end loop;
  insert into budget_markups (budget_id, project_id, name, percent, section_ids, sort_order)
  select nid, project_id, name, percent, section_ids, sort_order from budget_markups where budget_id = src;
  perform set_config('mp.copying_budget', 'off', true);
  return nid;
end;
$$;

-- ---- Purchase orders -----------------------------------------------------------------------
-- A PO is money promised to a vendor before the bill comes. Approved POs count as Committed
-- on their account (and line) until expenses against them use the amount up, or the PO is
-- closed or cancelled. Submitters (e.g. department heads) request one as a Draft; a budget
-- manager approves it. Expenses name the PO they pay.

create table if not exists public.purchase_orders (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  -- PO-001, PO-002… numbered per project, never reused.
  number      int not null,
  vendor_id   uuid references public.vendors (id) on delete restrict,
  account_id  uuid references public.budget_accounts (id) on delete restrict,
  line_key    uuid,
  description text not null check (length(trim(description)) between 1 and 200),
  amount      numeric(14, 2) not null default 0 check (amount >= 0),
  issued_on   date not null default current_date,
  status      text not null default 'draft' check (status in ('draft', 'approved', 'closed', 'cancelled')),
  notes       text check (notes is null or length(notes) <= 3000),
  created_by  uuid references public.profiles (id) on update cascade on delete set null default auth.uid(),
  approved_by uuid references public.profiles (id) on update cascade on delete set null,
  approved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, number)
);
create index if not exists purchase_orders_account_idx on public.purchase_orders (account_id);
create index if not exists purchase_orders_vendor_idx on public.purchase_orders (vendor_id);

alter table public.expenses add column if not exists po_id uuid references public.purchase_orders (id) on delete restrict;
create index if not exists expenses_po_idx on public.expenses (po_id);

create or replace function public.check_purchase_order()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.description := trim(new.description);
  new.updated_at := now();
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('po:' || new.project_id::text));
    new.number := coalesce((select max(number) from purchase_orders where project_id = new.project_id), 0) + 1;
  elsif new.project_id <> old.project_id or new.number <> old.number then
    raise exception 'A purchase order keeps its project and number';
  end if;
  if new.account_id is not null and (select project_id from budget_accounts where id = new.account_id) is distinct from new.project_id then
    raise exception 'That budget account belongs to another project';
  end if;
  if new.vendor_id is not null and (select company_id from vendors where id = new.vendor_id) is distinct from project_company(new.project_id) then
    raise exception 'That vendor belongs to another company';
  end if;
  if new.line_key is not null and (tg_op = 'INSERT' or new.line_key is distinct from old.line_key or new.account_id is distinct from old.account_id) then
    if new.account_id is null then raise exception 'Pick the account before the budget line'; end if;
    if not exists (select 1 from budget_lines where line_key = new.line_key and project_id = new.project_id
                   and account_id = new.account_id and kind = 'detail') then
      raise exception 'That budget line isn''t in the purchase order''s account';
    end if;
  end if;
  if new.status = 'approved' and (new.vendor_id is null or new.account_id is null) then
    raise exception 'Pick the vendor and account before approving a purchase order';
  end if;
  return new;
end;
$$;
drop trigger if exists purchase_orders_check on public.purchase_orders;
create trigger purchase_orders_check before insert or update on public.purchase_orders
  for each row execute function public.check_purchase_order();

-- What the person saving may do: managers anything; submitters only their own drafts.
create or replace function public.purchase_order_rules()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if coalesce(public.budget_level(new.project_id), '') <> 'manager' then
    if tg_op = 'UPDATE' and old.status <> 'draft' then
      raise exception 'This purchase order has been approved. Ask a budget manager to change it.';
    end if;
    if new.status <> 'draft' then
      raise exception 'Only a budget manager can approve, close or cancel a purchase order';
    end if;
    if tg_op = 'INSERT' then new.created_by := auth.uid(); end if;
  end if;
  if tg_op = 'UPDATE' and new.created_by is distinct from old.created_by then
    raise exception 'Who requested a purchase order can''t change';
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status = 'draft' then new.approved_by := null; new.approved_at := null;
    elsif new.status = 'approved' or tg_op = 'INSERT' then new.approved_by := auth.uid(); new.approved_at := now();
    else new.approved_by := old.approved_by; new.approved_at := old.approved_at; end if;
  else
    new.approved_by := old.approved_by; new.approved_at := old.approved_at;
  end if;
  return new;
end;
$$;
drop trigger if exists purchase_orders_rules on public.purchase_orders;
create trigger purchase_orders_rules before insert or update on public.purchase_orders
  for each row execute function public.purchase_order_rules();

alter table public.purchase_orders enable row level security;
drop policy if exists purchase_orders_select on public.purchase_orders;
create policy purchase_orders_select on public.purchase_orders for select to authenticated using (
  public.can_read_budget(project_id) or (created_by = auth.uid() and public.budget_level(project_id) = 'submitter'));
drop policy if exists purchase_orders_insert on public.purchase_orders;
create policy purchase_orders_insert on public.purchase_orders for insert to authenticated with check (
  public.can_edit_budget(project_id) or (created_by = auth.uid() and public.budget_level(project_id) = 'submitter'));
drop policy if exists purchase_orders_update on public.purchase_orders;
create policy purchase_orders_update on public.purchase_orders for update to authenticated
  using (public.can_edit_budget(project_id) or (created_by = auth.uid() and public.budget_level(project_id) = 'submitter'))
  with check (public.can_edit_budget(project_id) or (created_by = auth.uid() and public.budget_level(project_id) = 'submitter'));
drop policy if exists purchase_orders_delete on public.purchase_orders;
create policy purchase_orders_delete on public.purchase_orders for delete to authenticated using (
  public.can_edit_budget(project_id) or (created_by = auth.uid() and public.budget_level(project_id) = 'submitter' and status = 'draft'));
grant select, insert, update, delete on public.purchase_orders to authenticated;

-- An expense paying a PO must be in the same project. Submitters may name only POs they can see.
create or replace function public.check_expense_po()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.po_id is not null and (tg_op = 'INSERT' or new.po_id is distinct from old.po_id) then
    if (select project_id from purchase_orders where id = new.po_id) is distinct from new.project_id then
      raise exception 'That purchase order belongs to another project';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists expenses_po_check on public.expenses;
create trigger expenses_po_check before insert or update on public.expenses
  for each row execute function public.check_expense_po();

-- What approved POs still have open: the amount less approved and paid expenses against it
-- (never below zero). Closed and cancelled POs commit nothing. Budget readers only.
create or replace function public.purchase_order_billed(pid uuid)
returns table (po_id uuid, billed numeric, n int) language sql stable security invoker set search_path = public as $$
  select e.po_id, coalesce(sum(e.amount) filter (where e.status in ('approved', 'paid')), 0), count(*)::int
  from expenses e where e.project_id = pid and e.po_id is not null
  group by e.po_id;
$$;
grant execute on function public.purchase_order_billed(uuid) to authenticated;

create or replace function public.budget_committed(pid uuid)
returns table (account_id uuid, line_key uuid, amount numeric, n int) language sql stable security invoker set search_path = public as $$
  select p.account_id, p.line_key, sum(greatest(p.amount - coalesce(b.billed, 0), 0)), count(*)::int
  from purchase_orders p
  left join (select e.po_id, sum(e.amount) as billed from expenses e
             where e.project_id = pid and e.po_id is not null and e.status in ('approved', 'paid') group by e.po_id) b on b.po_id = p.id
  where p.project_id = pid and p.status = 'approved' and p.account_id is not null and public.can_read_budget(pid)
  group by p.account_id, p.line_key;
$$;
grant execute on function public.budget_committed(uuid) to authenticated;

-- A vendor on an expense or purchase order can't be deleted.
create or replace function public.guard_vendor_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from companies where id = old.company_id) then return old; end if;
  select count(*) into n from expenses where vendor_id = old.id;
  if n > 0 then
    raise exception '% is on % expense%. Pick another vendor on those first.', old.name, n, case when n = 1 then '' else 's' end;
  end if;
  select count(*) into n from purchase_orders where vendor_id = old.id;
  if n > 0 then
    raise exception '% is on % purchase order%. Pick another vendor on those first.', old.name, n, case when n = 1 then '' else 's' end;
  end if;
  return old;
end;
$$;

-- An account with purchase orders can't be deleted either.
create or replace function public.guard_po_account_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from projects where id = old.project_id) then return old; end if;
  if exists (select 1 from purchase_orders where account_id = old.id) then
    raise exception 'It has purchase orders. Move them to another account first.';
  end if;
  return old;
end;
$$;
drop trigger if exists budget_accounts_po_guard on public.budget_accounts;
create trigger budget_accounts_po_guard before delete on public.budget_accounts
  for each row execute function public.guard_po_account_delete();

-- @ mentions in a PO's notes: people who can read the budget, and whoever requested it.
create or replace function public.mention_alerts_purchase_order()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if not exists (select 1 from projects where id = r.project_id) then return null; end if;
  perform sync_mention_alerts(note_key_id('purchase_orders.notes:' || r.id), 'purchase_order', r.id, r.project_id,
    case when tg_op <> 'INSERT' then old.notes end, case when tg_op <> 'DELETE' then new.notes end,
    budget_readers(r.project_id) || coalesce(array[r.created_by], '{}'::uuid[]));
  return null;
end;
$$;
drop trigger if exists purchase_orders_mention_alerts on public.purchase_orders;
create trigger purchase_orders_mention_alerts after insert or update of notes or delete on public.purchase_orders
  for each row execute function public.mention_alerts_purchase_order();

-- ---- Audit trail ----------------------------------------------------------------------------

do $$
declare src text;
begin
  src := pg_get_functiondef('public.audit_row()'::regprocedure);
  src := replace(src, $r$  else
    label := null;
  end case;$r$, $r$  when 'purchase_orders' then
    pid := (r->>'project_id')::uuid;
    label := concat_ws(': ', 'PO-' || lpad(r->>'number', 3, '0'), r->>'description');
  else
    label := null;
  end case;$r$);
  if src not like '%''purchase_orders''%' then
    raise exception 'audit_row changed; update the purchase orders migration';
  end if;
  execute src;
end;
$$;

drop trigger if exists "Audit change" on public.purchase_orders;
create trigger "Audit change" after insert or update or delete on public.purchase_orders
  for each row execute function public.audit_row();
