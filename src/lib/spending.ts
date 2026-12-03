import { useEffect, useState } from 'react';
import type { PickChoice } from '../components/PickManyMenu';
import { gridEsc } from '../components/LatticeGrid';
import { api, type BudgetAlertSettings, type ExpenseAccount, type ExpenseInput, type ExpenseLine, type PettyCashFloat, type PurchaseOrder, type Vendor } from './api';
import { EXPENSE_STATUSES, PO_STATUSES, budgetTotals, cents, money } from './budgetMath';
import { DEFAULT_BUDGET_ALERTS, spendLevel } from './costReport';
import { NONE, valueOf } from './format';

/** Helpers shared by the Spending page's expenses and purchase orders. */

export const today = () => new Date().toLocaleDateString('en-CA');
/** An amount for a box: 62.4 shows as 62.40, 12 as 12. */
export const amountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
export const accountLabel = (a: Pick<ExpenseAccount, 'number' | 'name'>) => `${a.number ? `${a.number} ` : ''}${a.name}`;
/** People on the team are told apart from vendors with the same name. */
export const personLabel = (name: string) => `${name} (team)`;
export const statusPill = (label: string) =>
  `<span class="task-pill task-pill-ex-${valueOf(EXPENSE_STATUSES, label) ?? 'submitted'}">${gridEsc(label)}</span>`;
/** The categories, each followed by its accounts, in budget order. */
export function accountsInOrder(accounts: ExpenseAccount[]) {
  const byOrder = (a: ExpenseAccount, b: ExpenseAccount) => a.sort_order - b.sort_order;
  const cats = accounts.filter((a) => !a.parent_id).sort(byOrder);
  return cats.flatMap((c) => [c, ...accounts.filter((a) => a.parent_id === c.id).sort(byOrder)]);
}

/** Search-list choices for who was paid: vendors, then people on the project ('' is none). */
export function paidToChoicesOf(vendors: Vendor[], people: { id: string; name: string }[], newVendor?: string): PickChoice[] {
  return [
    { id: '', name: NONE },
    ...vendors.map((v) => ({ id: `v:${v.id}`, name: v.name, group: 'Vendors' })),
    ...(newVendor ? [{ id: newVendor, name: 'New vendor…', group: 'Vendors' }] : []),
    ...people.map((p) => ({ id: `p:${p.id}`, name: p.name, group: 'People on the project' })),
  ];
}
/** The vendor or person a Paid to choice stands for. */
export function paidToPatch(id: string): Pick<ExpenseInput, 'vendor_id' | 'person_id'> {
  return id.startsWith('v:') ? { vendor_id: id.slice(2), person_id: null } : id.startsWith('p:') ? { vendor_id: null, person_id: id.slice(2) } : { vendor_id: null, person_id: null };
}
/** Search-list choices for the account: each category, with its accounts under it. With
 * `room` (people who can read the budget), each shows what's left of its budget. */
export function accountChoicesOf(accounts: ExpenseAccount[], room?: BudgetRoom | null): PickChoice[] {
  return [{ id: '', name: NONE }, ...accounts.map((a) => ({ id: a.id, name: accountLabel(a), indent: !!a.parent_id, ...roomNote(room, room?.account.get(a.id)) }))];
}
/** Search-list choices for an account's budget lines (with what's left of each, given `room`). */
export function lineChoicesFor(byAccount: Map<string, { key: string; label: string }[]>, accountId: string | null, room?: BudgetRoom | null): PickChoice[] {
  return [{ id: '', name: NONE }, ...(accountId ? byAccount.get(accountId) ?? [] : []).map((l) => ({ id: l.key, name: l.label, ...roomNote(room, room?.line.get(l.key)) }))];
}

// ---- What's left of the budget, while coding expenses and purchase orders -------------------

/** An account's or line's budget (the baseline version's), what's spent or committed, and what's left. */
export interface Room { budget: number; actual: number; committed: number; used: number; left: number; level: 'over' | 'warn' | null }
export interface BudgetRoom {
  /** By account or category id. */
  account: Map<string, Room>;
  /** By budget line key (detail lines). */
  line: Map<string, Room>;
  /** Money in the budget's currency. */
  fmt: (n: number) => string;
  /** The version the budget comes from. */
  versionName: string;
}

const roomOf = (budget: number, actual: number, committed: number, levels: Pick<BudgetAlertSettings, 'warn' | 'over'>): Room => {
  const used = cents(actual + committed);
  return { budget: cents(budget), actual: cents(actual), committed: cents(committed), used, left: cents(budget - used), level: spendLevel(budget, actual, committed, levels) };
};

/** "$40 left" or "$25 over". */
export const roomShort = (r: Room, fmt: (n: number) => string) => (r.left >= 0 ? `${fmt(r.left)} left` : `${fmt(-r.left)} over`);
/** "Budget $200 · $160 spent or committed (80%) · $40 left". */
export const roomLong = (r: Room, fmt: (n: number) => string) =>
  `Budget ${fmt(r.budget)} · ${fmt(r.used)} spent or committed${r.budget > 0 ? ` (${Math.round((r.used / r.budget) * 100)}%)` : ''} · ${roomShort(r, fmt)}`;
/** Amber at the budget alerts' warning level, red at the over level. */
export const roomClass = (r: Room | undefined) => (r?.level === 'over' ? 'budget-over' : r?.level === 'warn' ? 'budget-warn' : '');
function roomNote(room: BudgetRoom | null | undefined, r: Room | undefined): Pick<PickChoice, 'note' | 'noteClass'> {
  if (!room || !r || (!r.budget && !r.used)) return {};
  return { note: roomShort(r, room.fmt), noteClass: roomClass(r) };
}

/**
 * Each account's and line's budget against what's spent or committed, for people who can read
 * the budget (`on`): the baseline version's (the newest when none is the baseline), as on the
 * cost report. Loads again whenever `reload` changes (after a save). Null until loaded, or off.
 */
export function useBudgetRoom(projectId: string, on: boolean, reload: unknown): BudgetRoom | null {
  const [room, setRoom] = useState<BudgetRoom | null>(null);
  useEffect(() => {
    if (!on) { setRoom(null); return; }
    let live = true;
    (async () => {
      const b = await api.budget(projectId);
      const v = b.versions.find((x) => x.is_baseline) ?? [...b.versions].sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
      if (!v) { if (live) setRoom(null); return; }
      const d = await api.budgetVersion(v.id);
      const t = budgetTotals({ sections: b.sections, accounts: b.accounts, lines: d.lines, globals: d.globals, markups: d.markups, shootDays: b.shoot_days });
      const levels = b.alerts ?? DEFAULT_BUDGET_ALERTS;
      const committedOf = new Map<string, number>();
      for (const a of b.accounts) {
        const c = Number(a.committed) || 0;
        committedOf.set(a.id, (committedOf.get(a.id) ?? 0) + c);
        if (a.parent_id) committedOf.set(a.parent_id, (committedOf.get(a.parent_id) ?? 0) + c);
      }
      const account = new Map(b.accounts.map((a) => [a.id, roomOf(t.estimate.get(a.id) ?? 0, t.actual.get(a.id) ?? 0, committedOf.get(a.id) ?? 0, levels)]));
      const line = new Map(d.lines.filter((l) => l.kind === 'detail' && l.line_key).map((l) => [l.line_key!, roomOf(t.line.get(l.id) ?? 0, Number(l.spent) || 0, Number(l.committed) || 0, levels)]));
      if (live) setRoom({ account, line, fmt: (n) => money(n, v.currency), versionName: v.name });
    })().catch(() => { if (live) setRoom(null); });
    return () => { live = false; };
  }, [projectId, on, reload]);
  return room;
}

/** Each account's budget lines in order, named so that two lines with the same name differ
 * ("Driver", "Driver (2)"); lines no longer in the current version say so. */
export function linesByAccount(lines: ExpenseLine[]) {
  const out = new Map<string, { key: string; label: string }[]>();
  const sorted = [...lines].sort((a, b) => Number(b.current) - Number(a.current) || a.sort_order - b.sort_order);
  for (const l of sorted) {
    const list = out.get(l.account_id) ?? [];
    const base = (l.description || 'Line') + (l.current ? '' : ' (not in this version)');
    const n = list.filter((x) => x.label === base || x.label.startsWith(`${base} (`)).length;
    list.push({ key: l.line_key, label: n ? `${base} (${n + 1})` : base });
    out.set(l.account_id, list);
  }
  return out;
}

/** PO-001: a purchase order's number as people see it. */
export const poNumber = (po: Pick<PurchaseOrder, 'number'>) => `PO-${String(po.number).padStart(3, '0')}`;
export const poStatusPill = (label: string) =>
  `<span class="task-pill task-pill-po-${valueOf(PO_STATUSES, label) ?? 'draft'}">${gridEsc(label)}</span>`;
/** What an approved purchase order still has open: its amount less what's been billed (never below 0). */
export const poOpen = (po: Pick<PurchaseOrder, 'status' | 'amount' | 'billed'>) =>
  (po.status === 'approved' ? Math.max(Number(po.amount) - Number(po.billed ?? 0), 0) : 0);
/** A PO's name in lists: "PO-001 Camera package (Camera House)". */
export const poLabel = (po: PurchaseOrder, vendorName?: string | null) => `${poNumber(po)} ${po.description}${vendorName ? ` (${vendorName})` : ''}`;

/** PC-01: a petty cash float's number as people see it. */
export const floatNumber = (f: Pick<PettyCashFloat, 'number'>) => `PC-${String(f.number).padStart(2, '0')}`;
export const FLOAT_STATUSES: { value: 'open' | 'closed'; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
];
export const floatStatusPill = (label: string) =>
  `<span class="task-pill task-pill-pc-${valueOf(FLOAT_STATUSES, label) ?? 'open'}">${gridEsc(label)}</span>`;
/** A float's name in lists: "PC-01 Art department (Sam Lee)". */
export const floatLabel = (f: PettyCashFloat, holderName?: string | null) => `${floatNumber(f)} ${f.purpose}${holderName ? ` (${holderName})` : ''}`;
