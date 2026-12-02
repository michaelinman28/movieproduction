-- Budgeting phase 2, part 4: the cost report.
--
-- The cost report compares each account's budget (in the baseline version) with what it's
-- going to cost: Actual (approved and paid expenses, petty cash receipts included, plus any
-- typed actual) + Committed (what approved purchase orders still have open) + an estimate
-- to complete. Everything but the estimate to complete is already worked out from other
-- records, so this only adds that one number.
--
-- to_complete is what's still to spend on the account beyond actual and committed. Empty
-- means "automatic": the budget less actual and committed, never below zero (so an account
-- that's already over projects at what it's cost so far). A manager types a number when they
-- know better (e.g. 3 more days of a hire). Like the typed actual, it belongs to the account,
-- not a version, and only managers change it (the existing update rule for accounts).

alter table public.budget_accounts add column if not exists to_complete numeric(14, 2)
  check (to_complete is null or to_complete >= 0);
comment on column public.budget_accounts.to_complete is
  'Estimate to complete, typed by a manager; null = automatic (budget less actual and committed, at least 0)';
