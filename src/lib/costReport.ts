import type { BudgetAccount, BudgetMarkup, BudgetSection } from './api';
import { cents, type BudgetTotals } from './budgetMath';

/**
 * The cost report's figures: for each account, what the baseline budget says it should cost
 * and what it's now going to cost.
 *
 *   Projected  = Actual + Committed + To complete
 *   Over/under = Budget − Projected   (negative = heading over)
 *
 * To complete is the account's typed estimate to complete, or, when empty, what's left of the
 * budget after actual and committed (never below zero, so an account already over projects at
 * what it's cost so far).
 */
export interface CostFigures {
  budget: number; actual: number; committed: number;
  toComplete: number; projected: number; overUnder: number;
  /** Actual and committed as a share of the budget, in percent (null with no budget). */
  used: number | null;
}

export interface CostReportRow extends Partial<CostFigures> {
  id: string;
  kind: 'section' | 'category' | 'account' | 'subtotal' | 'markup' | 'total';
  number: string; name: string;
  /** The category or account behind the row (to open it in Budget detail, or link its spending). */
  accountId?: string;
  /** To complete can be typed on this row (an account, or a category with no accounts). */
  typable?: boolean;
  /** The typed estimate to complete; null when it's automatic. */
  typed?: number | null;
  /** The category an account row belongs to. */
  categoryId?: string;
  /** Some account in the row's total has a typed estimate to complete. */
  anyTyped?: boolean;
  /** For the table's rows (`leaves`): the section and category they're in, to group and filter by. */
  section?: string; category?: string;
  /** In the grand total (not a category without a section). */
  counted?: boolean;
}

const autoLeft = (budget: number, actual: number, committed: number) => Math.max(0, cents(budget - actual - committed));

function figures(budget: number, actual: number, committed: number, toComplete: number): CostFigures {
  const projected = cents(actual + committed + toComplete);
  return {
    budget: cents(budget), actual: cents(actual), committed: cents(committed), toComplete: cents(toComplete), projected,
    overUnder: cents(budget - projected), used: budget ? Math.round(((actual + committed) / budget) * 1000) / 10 : null,
  };
}

function add(rows: CostFigures[]): CostFigures {
  const s = (k: keyof CostFigures) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  return figures(s('budget'), s('actual'), s('committed'), s('toComplete'));
}

/**
 * Builds the report. `budget` is the baseline version's totals (estimates and markups); the
 * actuals in it don't depend on the version, so they're the same in any version's totals.
 */
export function costReport(args: {
  sections: BudgetSection[]; accounts: BudgetAccount[]; budget: BudgetTotals; markups: BudgetMarkup[];
}): { rows: CostReportRow[]; leaves: CostReportRow[]; total: CostFigures; over: number } {
  const { sections, accounts, budget, markups } = args;
  const sortedSections = [...sections].sort((a, b) => a.sort_order - b.sort_order);
  const cats = accounts.filter((a) => !a.parent_id).sort((a, b) => a.sort_order - b.sort_order);
  const kidsOf = (id: string) => accounts.filter((a) => a.parent_id === id).sort((a, b) => a.sort_order - b.sort_order);
  const own = (a: BudgetAccount) => (Number(a.quick_actual) || 0) + (Number(a.spent) || 0);

  // One account's figures (or a category's own, without its accounts).
  const leaf = (a: BudgetAccount, est: number, canType: boolean) => {
    const actual = own(a), committed = Number(a.committed) || 0;
    const typed = canType && a.to_complete != null ? Number(a.to_complete) : null;
    return { f: figures(est, actual, committed, typed ?? autoLeft(est, actual, committed)), typed };
  };

  const rows: CostReportRow[] = [];
  let over = 0;
  const catFigures = new Map<string, CostFigures>();
  // A category's own figures beside its accounts (lines or actual on the category itself).
  const ownParts = new Map<string, CostReportRow>();
  for (const c of cats) {
    const kids = kidsOf(c.id);
    const kidRows: CostReportRow[] = kids.map((a) => {
      const { f, typed } = leaf(a, budget.estimate.get(a.id) ?? 0, true);
      if (f.overUnder < 0) over++;
      return { id: `a:${a.id}`, kind: 'account', number: a.number ?? '', name: a.name, accountId: a.id, categoryId: c.id, typable: true, typed, anyTyped: typed != null, ...f };
    });
    // A category's own lines and actual (e.g. imported without accounts) count too.
    const ownEst = cents((budget.estimate.get(c.id) ?? 0) - kids.reduce((n, a) => n + (budget.estimate.get(a.id) ?? 0), 0));
    const self = leaf(c, ownEst, !kids.length);
    if (kids.length && (self.f.budget || self.f.actual || self.f.committed)) {
      ownParts.set(c.id, { id: `o:${c.id}`, kind: 'account', number: c.number ?? '', name: `${c.name} (on the category)`, accountId: c.id, categoryId: c.id, typed: null, ...self.f });
    }
    const f = add([self.f, ...kidRows.map((r) => r as CostFigures)]);
    catFigures.set(c.id, f);
    rows.push({
      id: `c:${c.id}`, kind: 'category', number: c.number ?? '', name: c.name, accountId: c.id, typable: !kids.length,
      typed: kids.length ? null : self.typed, anyTyped: self.typed != null || kidRows.some((r) => r.anyTyped), ...f,
    });
    if (!kids.length && f.overUnder < 0) over++;
    rows.push(...kidRows);
  }

  // Grouped by section, as on the top sheet; categories with no section aren't in the total.
  const out: CostReportRow[] = [];
  const inTotal: CostFigures[] = [];
  const sectionProjected = new Map<string, number>();
  const groups = sortedSections.map((s) => ({ id: s.id, name: s.name, cats: cats.filter((c) => c.section_id === s.id), counted: true }));
  const loose = cats.filter((c) => !c.section_id || !sortedSections.some((s) => s.id === c.section_id));
  if (loose.length) groups.push({ id: 'none', name: 'No section (not in the total)', cats: loose, counted: false });
  // The table's rows: each account (a category with no accounts is its own row), grouped by
  // section and category in the table itself, then the markups.
  const leaves: CostReportRow[] = [];
  for (const g of groups) {
    for (const c of g.cats) {
      const category = `${c.number ? `${c.number} ` : ''}${c.name}`;
      const own = rows.filter((r) => r.categoryId === c.id);
      const mine = own.length ? [...own, ...(ownParts.has(c.id) ? [ownParts.get(c.id)!] : [])] : rows.filter((r) => r.accountId === c.id && r.kind === 'category');
      for (const r of mine) leaves.push({ ...r, section: g.name, category, counted: g.counted });
    }
  }
  for (const g of groups) {
    out.push({ id: `s:${g.id}`, kind: 'section', number: '', name: g.name });
    for (const c of g.cats) out.push(...rows.filter((r) => r.accountId === c.id || r.categoryId === c.id));
    const t = add(g.cats.map((c) => catFigures.get(c.id)!));
    out.push({ id: `t:${g.id}`, kind: 'subtotal', number: '', name: `Total ${g.name}`, ...t });
    if (g.counted) { inTotal.push(t); sectionProjected.set(g.id, t.projected); }
  }
  const sub = add(inTotal);
  out.push({ id: 'sub', kind: 'subtotal', number: '', name: 'Subtotal', ...sub });

  // Markups (contingency, fees) are a percent of their sections: budgeted on the baseline's
  // estimate, projected on the projected cost.
  const sectionName = new Map(sortedSections.map((s) => [s.id, s.name]));
  const markupRows: CostFigures[] = [];
  for (const m of [...markups].sort((a, b) => a.sort_order - b.sort_order)) {
    const on = m.section_ids?.length ? m.section_ids.map((id) => sectionName.get(id)).filter(Boolean).join(', ') : 'all sections';
    const base = m.section_ids?.length ? m.section_ids.reduce((n, id) => n + (sectionProjected.get(id) ?? 0), 0) : sub.projected;
    const projected = cents(base * (Number(m.percent) || 0) / 100);
    const f = figures(budget.markup.get(m.id) ?? 0, 0, 0, projected);
    markupRows.push(f);
    out.push({ id: `m:${m.id}`, kind: 'markup', number: '', name: `${m.name} (${Number(m.percent)}% of ${on})`, ...f, used: null });
    leaves.push({ id: `m:${m.id}`, kind: 'markup', number: '', name: `${m.name} (${Number(m.percent)}% of ${on})`, ...f, used: null, section: 'Markups', category: 'Markups', counted: true });
  }
  const total = add([sub, ...markupRows]);
  out.push({ id: 'grand', kind: 'total', number: '', name: 'Grand total', ...total });
  return { rows: out, leaves, total, over };
}

/** Budget alerts' levels when a project hasn't set its own: warn at 80%, over at 100%, and when projected over. */
export const DEFAULT_BUDGET_ALERTS = { warn: 80 as number | null, over: 100, projected: true };

/**
 * How far an account's spending (actual + committed) has got against its budget, by the
 * project's budget alert levels: 'over' at or past the over level, 'warn' at or past the
 * warning level, else null. Spending on an account with no budget is over. The database
 * works the alerts out the same way (sync_budget_alerts).
 */
export function spendLevel(budget: number, actual: number, committed: number, levels: { warn: number | null; over: number } = DEFAULT_BUDGET_ALERTS): 'over' | 'warn' | null {
  const used = (actual || 0) + (committed || 0);
  if (budget <= 0) return used > 0.004 ? 'over' : null;
  if (used >= budget * levels.over / 100) return 'over';
  if (levels.warn != null && used >= budget * levels.warn / 100) return 'warn';
  return null;
}
