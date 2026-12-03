import type { CashFlowEntry, FundingKind, FundingStatus } from './api';
import { gridEsc } from '../components/LatticeGrid';
import { valueOf } from './format';

export const FUNDING_KINDS: { value: FundingKind; label: string }[] = [
  { value: 'investor', label: 'Investor (equity)' },
  { value: 'loan', label: 'Loan' },
  { value: 'grant', label: 'Grant' },
  { value: 'sponsor', label: 'Sponsor or product placement' },
  { value: 'tax_credit', label: 'Tax credit or rebate' },
  { value: 'presale', label: 'Pre-sale' },
  { value: 'crowdfunding', label: 'Crowdfunding' },
  { value: 'own_money', label: 'Own money' },
  { value: 'other', label: 'Other' },
];

export const FUNDING_STATUSES: { value: FundingStatus; label: string }[] = [
  { value: 'in_talks', label: 'In talks' },
  { value: 'pledged', label: 'Pledged' },
  { value: 'signed', label: 'Signed' },
  { value: 'declined', label: 'Declined' },
];
export const fundingStatusPill = (label: string) =>
  `<span class="task-pill task-pill-fund-${valueOf(FUNDING_STATUSES, label) ?? 'pledged'}">${gridEsc(label)}</span>`;
/** Pledged and signed sources count: what they still owe is expected. */
export const counts = (s: FundingStatus) => s === 'pledged' || s === 'signed';

/** The cash position now, from the money in and out. */
export interface CashSummary {
  received: number;
  /** Paid expenses (not float receipts) and actuals typed into the budget. */
  paid: number;
  /** Petty cash handed out, less cash handed back. */
  floats: number;
  /** received − paid − floats */
  onHand: number;
  /** Approved bills not yet paid. */
  bills: number;
  /** What approved purchase orders still have open. */
  committed: number;
  /** onHand − bills − committed */
  free: number;
  /** Still expected on a date. */
  expectedDated: number;
  /** Still expected with no date: payments with none, and pledged money not set up as a payment. */
  expectedUndated: number;
  /** free + everything still expected */
  afterExpected: number;
}

export function cashSummary(flow: CashFlowEntry[]): CashSummary {
  const sum = (kind: CashFlowEntry['kind'], dated?: boolean) =>
    flow.filter((f) => f.kind === kind && (dated == null || (f.on_date != null) === dated)).reduce((n, f) => n + Number(f.amount), 0);
  const received = sum('received');
  const paid = sum('paid') + sum('earlier');
  const floats = sum('float_given') - sum('float_returned');
  const onHand = received - paid - floats;
  const bills = sum('bills');
  const committed = sum('committed');
  const free = onHand - bills - committed;
  const expectedDated = sum('expected', true);
  const expectedUndated = sum('expected', false) + sum('unscheduled');
  return { received, paid, floats, onHand, bills, committed, free, expectedDated, expectedUndated, afterExpected: free + expectedDated + expectedUndated };
}

/** The Monday that starts a date's week (dates as YYYY-MM-DD, no time zone). */
export function weekOf(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, day));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}
const addDays = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, day + n));
  return t.toISOString().slice(0, 10);
};

export interface CashWeek {
  /** The week's Monday, or '' for the rows without a date. */
  week: string;
  /** 'before': actuals typed into the budget (no date); 'week'; 'nodate': money expected with no date. */
  kind: 'before' | 'week' | 'nodate';
  received: number;
  /** Paid expenses, and petty cash handed out less handed back. */
  paidOut: number;
  /** Money still expected this week (for this week: anything overdue too). */
  expected: number;
  /** Bills and open POs, all due now (shown in this week). */
  due: number;
  /** Cash at the end of the week: actual up to this week, then with expected money and what's due. */
  balance: number;
  /** This week or later: the balance is a forecast. */
  forecast: boolean;
  current: boolean;
}

/**
 * Week by week, oldest first: money received and paid out, then from this week on what's still
 * expected and what's due now, with the cash at each week's end. Actuals typed into the budget
 * have no date, so they come first; money expected with no date comes last.
 */
export function cashWeeks(flow: CashFlowEntry[], today: string): CashWeek[] {
  const now = weekOf(today);
  const byWeek = new Map<string, { received: number; paidOut: number; expected: number }>();
  const at = (w: string) => {
    let x = byWeek.get(w);
    if (!x) { x = { received: 0, paidOut: 0, expected: 0 }; byWeek.set(w, x); }
    return x;
  };
  let before = 0, due = 0, undated = 0;
  for (const f of flow) {
    const n = Number(f.amount);
    switch (f.kind) {
      case 'received': at(weekOf(f.on_date!)).received += n; break;
      case 'paid': at(weekOf(f.on_date!)).paidOut += n; break;
      case 'float_given': at(weekOf(f.on_date!)).paidOut += n; break;
      case 'float_returned': at(weekOf(f.on_date!)).paidOut -= n; break;
      case 'expected':
        if (!f.on_date) undated += n;
        // Overdue money is still expected: it counts this week.
        else at(weekOf(f.on_date) < now ? now : weekOf(f.on_date)).expected += n;
        break;
      case 'unscheduled': undated += n; break;
      case 'earlier': before += n; break;
      case 'bills': case 'committed': due += n; break;
    }
  }
  if (due) at(now);
  const weeks = [...byWeek.keys()].sort();
  const out: CashWeek[] = [];
  let balance = 0;
  if (before) {
    balance -= before;
    out.push({ week: '', kind: 'before', received: 0, paidOut: before, expected: 0, due: 0, balance, forecast: false, current: false });
  }
  if (weeks.length) {
    // Every week from the first to the last, so quiet weeks show too.
    for (let w = weeks[0]; w <= weeks[weeks.length - 1]; w = addDays(w, 7)) {
      const x = byWeek.get(w) ?? { received: 0, paidOut: 0, expected: 0 };
      const d = w === now ? due : 0;
      balance += x.received - x.paidOut + x.expected - d;
      out.push({ week: w, kind: 'week', ...x, due: d, balance, forecast: w >= now, current: w === now });
    }
  }
  if (undated) {
    balance += undated;
    out.push({ week: '', kind: 'nodate', received: 0, paidOut: 0, expected: undated, due: 0, balance, forecast: true, current: false });
  }
  return out;
}

/** The week's name in the table: "Week of Dec 7, 2026". */
export const weekEnd = (monday: string) => addDays(monday, 6);
