-- A category or account can only be deleted while nothing hangs off it: no lines in any
-- version (a locked or baseline version included) and no actual typed in. Deleting a
-- category deletes its accounts, so each of them is checked the same way. Deleting the
-- whole project (or company) still clears everything.

create or replace function public.guard_budget_account_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int; ver text;
begin
  -- The project is already gone: this is the project (or company) being deleted.
  if not exists (select 1 from projects where id = old.project_id) then return old; end if;
  select count(*), string_agg(distinct b.name, ', ') into n, ver from budget_lines l join budgets b on b.id = l.budget_id where l.account_id = old.id;
  if n > 0 then
    raise exception '% still has % line% (in %). Delete them first.', old.name, n, case when n = 1 then '' else 's' end, ver;
  end if;
  if coalesce(old.quick_actual, 0) <> 0 then
    raise exception '% has an actual of %. Clear its Actual first.', old.name, old.quick_actual;
  end if;
  return old;
end;
$$;
drop trigger if exists budget_account_delete_guard on public.budget_accounts;
create trigger budget_account_delete_guard before delete on public.budget_accounts
  for each row execute function public.guard_budget_account_delete();

-- Lines per account across every version, so the page knows what can be deleted
-- (counted here rather than fetching every line, which the API caps at 1,000 rows).
create or replace function public.budget_line_counts(pid uuid)
returns table (account_id uuid, n int) language sql stable security invoker set search_path = public as $$
  select l.account_id, count(*)::int from budget_lines l where l.project_id = pid group by l.account_id;
$$;
grant execute on function public.budget_line_counts(uuid) to authenticated;
