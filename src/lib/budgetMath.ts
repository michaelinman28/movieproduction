import type { BudgetAccount, BudgetGlobal, BudgetLine, BudgetMarkup, BudgetSection } from './api';

// A budget's sums, worked out in the browser from its rows (nothing is stored twice).
//   detail line = (its global's value, or its amount) × x × rate
//   group line  = the sum of the lines inside it; a note line is 0
//   account     = the sum of its top-level lines; category = the sum of its accounts
//   section     = the sum of its categories; markup = percent of the chosen sections (all when none chosen)
//   grand total = every section + every markup
// Actuals are the quick actual typed on each account plus its approved and paid expenses, summed the same way.

/** A global's value: shoot day globals count the project's shoot days. */
export const globalValue = (g: Pick<BudgetGlobal, 'source' | 'value'>, shootDays: number) =>
  g.source === 'shoot_days' ? shootDays : Number(g.value) || 0;

/** Rounds to cents, so sums of many lines don't show float noise. */
export const cents = (n: number) => Math.round(n * 100) / 100;

export interface BudgetTotals {
  /** Each line's total (detail and group lines). */
  line: Map<string, number>;
  /** Each account's and category's estimate. */
  estimate: Map<string, number>;
  /** Each account's and category's actual. */
  actual: Map<string, number>;
  /** Each section's estimate and actual. */
  section: Map<string, { estimate: number; actual: number }>;
  /** Each markup's amount. */
  markup: Map<string, number>;
  /** All sections (before markups). */
  subtotal: number;
  actualTotal: number;
  markupTotal: number;
  grandTotal: number;
  /** Lines in each account, top level first (sort_order). */
  linesOf: Map<string, BudgetLine[]>;
}

export function budgetTotals(args: {
  sections: BudgetSection[]; accounts: BudgetAccount[]; lines: BudgetLine[];
  globals: BudgetGlobal[]; markups: BudgetMarkup[]; shootDays: number;
}): BudgetTotals {
  const { sections, accounts, lines, globals, markups, shootDays } = args;
  const gv = new Map(globals.map((g) => [g.id, globalValue(g, shootDays)]));
  const kids = new Map<string | null, BudgetLine[]>();
  for (const l of [...lines].sort((a, b) => a.sort_order - b.sort_order)) {
    const k = l.parent_id;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k)!.push(l);
  }
  const line = new Map<string, number>();
  const lineTotal = (l: BudgetLine, seen = new Set<string>()): number => {
    if (line.has(l.id)) return line.get(l.id)!;
    if (seen.has(l.id)) return 0;
    seen.add(l.id);
    let t = 0;
    if (l.kind === 'detail') {
      const amount = l.global_id && gv.has(l.global_id) ? gv.get(l.global_id)! : Number(l.amount) || 0;
      t = amount * (Number(l.x) || 0) * (Number(l.rate) || 0);
    } else if (l.kind === 'group') {
      t = (kids.get(l.id) ?? []).reduce((s, c) => s + lineTotal(c, seen), 0);
    }
    t = cents(t);
    line.set(l.id, t);
    return t;
  };
  const linesOf = new Map<string, BudgetLine[]>();
  for (const l of lines) {
    if (!linesOf.has(l.account_id)) linesOf.set(l.account_id, []);
    linesOf.get(l.account_id)!.push(l);
  }
  for (const list of linesOf.values()) list.sort((a, b) => a.sort_order - b.sort_order);

  const estimate = new Map<string, number>();
  const actual = new Map<string, number>();
  const accountsOf = new Map<string, BudgetAccount[]>();
  for (const a of accounts) if (a.parent_id) {
    if (!accountsOf.has(a.parent_id)) accountsOf.set(a.parent_id, []);
    accountsOf.get(a.parent_id)!.push(a);
  }
  const accountEstimate = (id: string) =>
    cents((linesOf.get(id) ?? []).filter((l) => !l.parent_id).reduce((s, l) => s + lineTotal(l), 0));
  for (const a of accounts) {
    if (a.parent_id) {
      estimate.set(a.id, accountEstimate(a.id));
      actual.set(a.id, cents((Number(a.quick_actual) || 0) + (Number(a.spent) || 0)));
    }
  }
  for (const c of accounts) {
    if (c.parent_id) continue;
    const kids = accountsOf.get(c.id) ?? [];
    // A category can hold lines of its own too (e.g. imported without accounts).
    estimate.set(c.id, cents(kids.reduce((s, a) => s + (estimate.get(a.id) ?? 0), 0) + accountEstimate(c.id)));
    actual.set(c.id, cents(kids.reduce((s, a) => s + (actual.get(a.id) ?? 0), 0) + (Number(c.quick_actual) || 0) + (Number(c.spent) || 0)));
  }
  const section = new Map<string, { estimate: number; actual: number }>();
  for (const s of sections) section.set(s.id, { estimate: 0, actual: 0 });
  for (const c of accounts) {
    if (c.parent_id || !c.section_id) continue;
    const t = section.get(c.section_id);
    if (!t) continue;
    t.estimate = cents(t.estimate + (estimate.get(c.id) ?? 0));
    t.actual = cents(t.actual + (actual.get(c.id) ?? 0));
  }
  const subtotal = cents([...section.values()].reduce((s, t) => s + t.estimate, 0));
  const actualTotal = cents([...section.values()].reduce((s, t) => s + t.actual, 0));
  const markup = new Map<string, number>();
  for (const m of markups) {
    const base = m.section_ids?.length
      ? m.section_ids.reduce((s, id) => s + (section.get(id)?.estimate ?? 0), 0)
      : subtotal;
    markup.set(m.id, cents(base * (Number(m.percent) || 0) / 100));
  }
  const markupTotal = cents([...markup.values()].reduce((s, n) => s + n, 0));
  return { line, estimate, actual, section, markup, subtotal, actualTotal, markupTotal, grandTotal: cents(subtotal + markupTotal), linesOf };
}

/** Money for tables and text: $1,234.50 (no cents when whole). */
export function money(n: number | null | undefined, currency = 'USD') {
  if (n == null || Number.isNaN(n)) return '';
  const whole = Math.round(n * 100) % 100 === 0;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(n);
  } catch {
    return n.toFixed(2);
  }
}

/** A plain number for a table cell: 1,234.5 (up to 3 decimals). */
export const plainNumber = (n: number | null | undefined) =>
  n == null || Number.isNaN(n) ? '' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(n);

/** Reads a typed number: "$1,234.50" → 1234.5; blank or not a number → null. */
/** A typed amount: "$1,500", "(200)" for -200, or simple math such as "100 + 200" or
 *  "5 * 650 / 2" (with + - * / and brackets, worked out in the usual order). Null when blank
 *  or not a number. */
export function parseMoney(text: unknown): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  const s = String(text ?? '').trim();
  if (!s || !/\d/.test(s)) return null;
  const t = s.replace(/[$€£,%\s]/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/');
  // Accounting style: (200) is -200.
  const acct = /^\((\d*\.?\d+)\)$/.exec(t);
  if (acct) return -Number(acct[1]);
  const n = evalMath(t);
  if (n != null) return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : null;
  // Not a sum: read the number in it, as before ("3 days" is 3).
  const neg = t.startsWith('-');
  const plain = Number(t.replace(/[^0-9.]/g, ''));
  return Number.isFinite(plain) ? (neg ? -plain : plain) : null;
}

/** Number cells take sums too (100 + 200 saves 300); anything else shows "Please enter a number". */
export const parseCell = (v: unknown) => {
  const n = parseMoney(v);
  return n == null && String(v ?? '').trim() ? NaN : n;
};

/** + - * / and brackets over plain numbers; null if anything else is in it. */
function evalMath(t: string): number | null {
  let i = 0;
  const peek = () => t[i];
  const num = (): number | null => {
    const m = /^\d*\.?\d+/.exec(t.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const factor = (): number | null => {
    if (peek() === '-') { i++; const v = factor(); return v == null ? null : -v; }
    if (peek() === '+') { i++; return factor(); }
    if (peek() === '(') {
      i++;
      const v = sum();
      if (v == null || peek() !== ')') return null;
      i++;
      return v;
    }
    return num();
  };
  const product = (): number | null => {
    let v = factor();
    while (v != null && (peek() === '*' || peek() === '/')) {
      const op = t[i++];
      const r = factor();
      if (r == null) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const sum = (): number | null => {
    let v = product();
    while (v != null && (peek() === '+' || peek() === '-')) {
      const op = t[i++];
      const r = product();
      if (r == null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  return i === t.length ? v : null;
}

export const PHASES: { value: BudgetLine['phase'] & string; label: string }[] = [
  { value: 'development', label: 'Development' }, { value: 'prep', label: 'Prep' }, { value: 'shoot', label: 'Shoot' },
  { value: 'wrap', label: 'Wrap' }, { value: 'post', label: 'Post' }, { value: 'delivery', label: 'Delivery' },
];

export const BUDGET_STATUSES: { value: 'draft' | 'bid' | 'approved' | 'revised'; label: string }[] = [
  { value: 'draft', label: 'Draft' }, { value: 'bid', label: 'Bid' }, { value: 'approved', label: 'Approved' }, { value: 'revised', label: 'Revised' },
];

export const BUDGET_LEVELS: { value: 'manager' | 'viewer' | 'submitter'; label: string; hint: string }[] = [
  { value: 'manager', label: 'Manager', hint: 'Sees and changes the whole budget' },
  { value: 'viewer', label: 'Viewer', hint: 'Sees the whole budget' },
  { value: 'submitter', label: 'Submitter', hint: 'Adds their own expenses on the Spending page; can\'t see the budget' },
];

/** An expense's status: waiting for a budget manager, counted in the Actual (approved, paid), or not counted. */
export const EXPENSE_STATUSES: { value: 'submitted' | 'approved' | 'paid' | 'rejected'; label: string }[] = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'approved', label: 'Approved' },
  { value: 'paid', label: 'Paid' },
  { value: 'rejected', label: 'Rejected' },
];
/** A purchase order's status: Requested (a draft, commits nothing), Approved (counts as Committed), Closed, Cancelled. */
export const PO_STATUSES: { value: 'draft' | 'approved' | 'closed' | 'cancelled'; label: string }[] = [
  { value: 'draft', label: 'Requested' },
  { value: 'approved', label: 'Approved' },
  { value: 'closed', label: 'Closed' },
  { value: 'cancelled', label: 'Cancelled' },
];
/** How an expense was paid. */
export const EXPENSE_METHODS: { value: 'card' | 'cash' | 'check' | 'transfer' | 'app' | 'petty_cash' | 'other'; label: string }[] = [
  { value: 'card', label: 'Card' },
  { value: 'cash', label: 'Cash' },
  { value: 'check', label: 'Check' },
  { value: 'transfer', label: 'Bank transfer' },
  { value: 'app', label: 'App (Venmo, Zelle)' },
  { value: 'petty_cash', label: 'Petty cash' },
  { value: 'other', label: 'Other' },
];
