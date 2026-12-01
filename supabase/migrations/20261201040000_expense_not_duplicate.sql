-- Spending: a budget manager can mark an expense "Not a duplicate" when it shares its date,
-- amount and payee with another, so the possible-duplicate warning goes. Changing the date,
-- amount or who was paid clears the mark, since it was about those values.

alter table public.expenses add column if not exists not_duplicate boolean not null default false;

create or replace function public.expense_not_duplicate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.not_duplicate = old.not_duplicate and old.not_duplicate
     and (new.spent_on is distinct from old.spent_on or new.amount is distinct from old.amount
          or new.vendor_id is distinct from old.vendor_id or new.person_id is distinct from old.person_id) then
    new.not_duplicate := false;
  end if;
  if (tg_op = 'INSERT' and new.not_duplicate) or (tg_op = 'UPDATE' and new.not_duplicate is distinct from old.not_duplicate and new.not_duplicate) then
    if coalesce(public.budget_level(new.project_id), '') <> 'manager' then
      raise exception 'Only a budget manager marks an expense as not a duplicate';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists expenses_not_duplicate on public.expenses;
create trigger expenses_not_duplicate before insert or update on public.expenses
  for each row execute function public.expense_not_duplicate();
