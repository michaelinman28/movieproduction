import type { BudgetVersionDetail, ProjectBudget } from '../../lib/api';
import type { BudgetTotals } from '../../lib/budgetMath';

/** What each part of the Budget page gets from the page. */
export interface BudgetCtx {
  projectId: string;
  companyId: string;
  /** Company admin: sees History and manages who can see the budget. */
  isAdmin: boolean;
  data: ProjectBudget;
  detail: BudgetVersionDetail;
  totals: BudgetTotals;
  /** Manager: changes the chart of accounts, sections and actuals. */
  canEdit: boolean;
  /** Manager, and the version isn't locked: changes lines, globals and markups. */
  linesEditable: boolean;
  /** Runs a change, shows any error (or `ok`), then reloads the budget. */
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
  reload: () => Promise<void>;
  /** Money in this version's currency. */
  fmt: (n: number | null | undefined) => string;
}

/** Makes names unique in a tree path with zero-width spaces (lattice-grid builds the tree from paths). */
export const ZWSP = '​';
