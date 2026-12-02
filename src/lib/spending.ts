import type { PickChoice } from '../components/PickManyMenu';
import { gridEsc } from '../components/LatticeGrid';
import type { ExpenseAccount, ExpenseInput, ExpenseLine, PettyCashFloat, PurchaseOrder, Vendor } from './api';
import { EXPENSE_STATUSES, PO_STATUSES } from './budgetMath';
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
/** Search-list choices for the account: each category, with its accounts under it. */
export function accountChoicesOf(accounts: ExpenseAccount[]): PickChoice[] {
  return [{ id: '', name: NONE }, ...accounts.map((a) => ({ id: a.id, name: accountLabel(a), indent: !!a.parent_id }))];
}
/** Search-list choices for an account's budget lines. */
export function lineChoicesFor(byAccount: Map<string, { key: string; label: string }[]>, accountId: string | null): PickChoice[] {
  return [{ id: '', name: NONE }, ...(accountId ? byAccount.get(accountId) ?? [] : []).map((l) => ({ id: l.key, name: l.label }))];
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
