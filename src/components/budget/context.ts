import type { BudgetVersionDetail, ProjectBudget, ProjectMember, Vendor } from '../../lib/api';
import type { Role } from '../../lib/database.types';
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
  /** The company's roles (standard and its own), for a line's Role. */
  roles: Role[];
  /** The project team, for who fills each line's role. */
  team: ProjectMember[];
  /** The company's vendors, for who a line pays (instead of someone in a role). */
  vendors: Vendor[];
  /** Money in this version's currency. */
  fmt: (n: number | null | undefined) => string;
}

/** Makes names unique in a tree path with zero-width spaces (lattice-grid builds the tree from paths). */
export const ZWSP = '​';
