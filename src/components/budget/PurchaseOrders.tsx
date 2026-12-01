import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ItemHistory } from '../ItemHistory';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight, gridLinkHtml } from '../LatticeGrid';
import { NoteBox } from '../NoteBox';
import { NoteText } from '../NoteText';
import { OpenLink } from '../OpenLink';
import { SearchSelect } from '../SearchSelect';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import { api, type Expense, type ExpenseAccount, type PurchaseOrder, type PurchaseOrderInput, type PurchaseOrderStatus, type Vendor } from '../../lib/api';
import { EXPENSE_STATUSES, PO_STATUSES, money, parseCell, parseMoney } from '../../lib/budgetMath';
import { NONE, labelOf, longDate, valueOf } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import {
  accountChoicesOf, accountLabel, amountText, lineChoicesFor, poNumber, poOpen, poStatusPill, today,
} from '../../lib/spending';
import { confirmDiscard, useFollowSaved, useUnsaved } from '../../lib/unsaved';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

interface PoRow {
  id: string; number: string; n: number; date: string; description: string; vendor: string; vendorId: string; account: string; accountId: string | null;
  line: string; lineKey: string | null; amount: number; billed: number; open: number; status: string; by: string; notes: string; notesRaw: string; canChange: boolean;
}

/** Vendors to pick from, with a New vendor… choice at the end of the list. */
const vendorChoicesOf = (vendors: Vendor[], newVendor?: string) => [
  { id: '', name: NONE },
  ...vendors.map((v) => ({ id: v.id, name: v.name })),
  ...(newVendor ? [{ id: newVendor, name: 'New vendor…' }] : []),
];

/**
 * Purchase orders: money promised to a vendor before the bill comes. Anyone who can add
 * expenses requests one (a draft); a budget manager approves it, and from then on what it
 * still has open (its amount less approved and paid expenses against it) shows as
 * Committed on the budget, until it's fully billed or closed.
 */
export function PurchaseOrders({ projectId, companyId, level, me, pos, vendors, accounts, lineChoices, expenses, nameOf, isAdmin, run, seesBudget }: {
  projectId: string; companyId: string; level: string | null; me: string | undefined; pos: PurchaseOrder[]; vendors: Vendor[]; accounts: ExpenseAccount[];
  lineChoices: Map<string, { key: string; label: string }[]>; expenses: Expense[]; nameOf: Map<string, string>; isAdmin: boolean; run: Run; seesBudget: boolean;
}) {
  const isManager = level === 'manager';
  const canAdd = level === 'manager' || level === 'submitter';
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const lineChoicesRef = useRef(lineChoices);
  lineChoicesRef.current = lineChoices;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const vendorById = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const lineLabel = useMemo(() => new Map([...lineChoices.values()].flat().map((l) => [l.key, l.label])), [lineChoices]);
  const canChange = useCallback((p: PurchaseOrder) => isManager || (p.created_by === me && p.status === 'draft'), [isManager, me]);

  const rows = useMemo<PoRow[]>(() => pos.map((p) => ({
    id: p.id, number: poNumber(p), n: p.number, date: p.issued_on, description: p.description,
    vendor: p.vendor_id ? vendorById.get(p.vendor_id)?.name ?? '' : '', vendorId: p.vendor_id ?? '',
    account: p.account_id && accountById.get(p.account_id) ? accountLabel(accountById.get(p.account_id)!) : '', accountId: p.account_id,
    line: p.line_key ? lineLabel.get(p.line_key) ?? '' : '', lineKey: p.line_key,
    amount: Number(p.amount), billed: Number(p.billed ?? 0), open: poOpen(p), status: labelOf(PO_STATUSES, p.status),
    by: p.created_by ? nameOf.get(p.created_by) ?? 'Someone' : '', notes: notePlain(p.notes), notesRaw: p.notes ?? '', canChange: canChange(p),
  })), [pos, vendorById, accountById, lineLabel, nameOf, canChange]);

  const options = useMemo(() => {
    const vendorChoices = vendorChoicesOf(vendors);
    const accountChoices = accountChoicesOf(accounts);
    const sum = (field: 'amount' | 'billed' | 'open') => (list: PoRow[]) => list.reduce((s, r) => s + (r.status === 'Cancelled' ? 0 : r[field]), 0);
    return {
      rowId: (r: PoRow) => r.id,
      toolbar: { quickFilter: true }, groupPanel: false, statusBar: false,
      selection: 'single', rowClickSelection: true,
      totalsRow: true, totalsLabel: 'Total (not counting cancelled)',
      emptyMessage: 'No purchase orders yet',
      columns: [
        { field: 'number', header: 'PO', width: 100, sort: 'desc' },
        { field: 'date', header: 'Date', type: 'date', width: 130, editable: (r: PoRow) => r.canChange },
        { field: 'description', header: 'Description', width: 220, editable: (r: PoRow) => r.canChange },
        {
          field: 'vendor', header: 'Vendor', width: 180,
          pickMany: { single: true, editable: (r: PoRow) => r.canChange, choices: () => vendorChoices, selected: (r: PoRow) => [r.vendorId] },
          render: ({ value, data: r }: { value: string; data: PoRow }) => {
            const to = r?.vendorId ? { to: itemPath.vendor(companyId, r.vendorId), title: `Open ${value} on the Vendors page` } : undefined;
            if (r?.canChange) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
        },
        {
          field: 'account', header: 'Account', width: 200,
          pickMany: { single: true, editable: (r: PoRow) => r.canChange, choices: () => accountChoices, selected: (r: PoRow) => [r.accountId ?? ''] },
          render: ({ value, data: r }: { value: string; data: PoRow }) => {
            const to = seesBudget && r?.accountId ? { to: itemPath.budgetFor(projectId, r.accountId), title: `Open ${value} on the Budget page` } : undefined;
            if (r?.canChange) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
          headerTooltip: 'The budget account it\'s committed against',
        },
        {
          field: 'line', header: 'Budget line', width: 180,
          pickMany: {
            single: true,
            editable: (r: PoRow) => r.canChange && !!r.accountId && (lineChoicesRef.current.get(r.accountId)?.length ?? 0) > 0,
            choices: (r: PoRow) => lineChoicesFor(lineChoicesRef.current, r.accountId),
            selected: (r: PoRow) => [r.lineKey ?? ''],
          },
          render: ({ value, data: r }: { value: string; data: PoRow }) => {
            const to = seesBudget && r?.accountId && r.lineKey ? { to: itemPath.budgetFor(projectId, r.accountId, r.lineKey), title: `Open ${value} on the Budget page` } : undefined;
            if (r?.canChange && r.accountId && (lineChoicesRef.current.get(r.accountId)?.length ?? 0) > 0) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
        },
        {
          field: 'amount', header: 'Amount', type: 'number', width: 120, format: (v: number) => money(v), parse: parseCell, inputMode: 'text',
          editable: (r: PoRow) => r.canChange, totalValue: sum('amount'),
        },
        { field: 'billed', header: 'Billed', type: 'number', width: 120, format: (v: number) => money(v), totalValue: sum('billed'), headerTooltip: 'Approved and paid expenses against it' },
        { field: 'open', header: 'Open', type: 'number', width: 120, format: (v: number) => money(v), totalValue: sum('open'), headerTooltip: 'What an approved PO still has open: the Committed on the budget' },
        {
          field: 'status', header: 'Status', width: 130, editable: isManager, editor: 'select', editorOptions: PO_STATUSES.map((x) => x.label),
          render: ({ value }: { value: string }) => (isManager ? gridDropdown(poStatusPill(value)) : poStatusPill(value)),
          headerTooltip: 'Approved POs count as Committed on the budget until billed or closed',
        },
        { field: 'by', header: 'Requested by', width: 150, filter: 'set' },
        {
          field: 'notes', header: 'Notes', width: 220, editable: (r: PoRow) => r.canChange, editor: 'textarea',
          render: ({ data: r }: { data: PoRow }) => gridNoteHtml(r.notesRaw, projectId),
        },
      ],
    };
  }, [vendors, accounts, isManager, projectId, companyId, seesBudget]);

  async function saveCell(ev: { data: PoRow; column: string; newValue: unknown }) {
    const v = typeof ev.newValue === 'string' ? ev.newValue.trim() : ev.newValue;
    const text = typeof v === 'string' ? v : '';
    const picked = Array.isArray(ev.newValue) ? String(ev.newValue[0] ?? '') : '';
    const patch: PurchaseOrderInput = {};
    switch (ev.column) {
      case 'date': if (!text) return void run(async () => {}); patch.issued_on = text.slice(0, 10); break;
      case 'description': if (!text) return void run(async () => {}); patch.description = text; break;
      case 'amount': { const n = typeof v === 'number' ? v : parseMoney(text); if (n == null || Number.isNaN(n)) return void run(async () => {}); patch.amount = n; break; }
      case 'vendor': patch.vendor_id = picked || null; break;
      case 'account': patch.account_id = picked || null; if (patch.account_id !== ev.data.accountId) patch.line_key = null; break;
      case 'line': patch.line_key = picked || null; break;
      case 'status': { const s = valueOf(PO_STATUSES, text); if (!s) return void run(async () => {}); patch.status = s; break; }
      case 'notes': patch.notes = relinkMentions(text, ev.data.notesRaw, mentionRef.current) || null; break;
      default: return;
    }
    await run(() => api.updatePurchaseOrder(ev.data.id, patch));
  }

  function open(id: string) {
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  // A PO link (?po=<id>), from an expense, the budget's Committed or the activity log.
  useOpenFromLink((id) => pos.some((p) => p.id === id), open, 'po');

  async function add(e: FormEvent) {
    e.preventDefault();
    const d = description.trim();
    if (!d || !confirmDiscard()) return;
    const n = amount.trim() ? parseMoney(amount) : 0;
    if (n == null || Number.isNaN(n)) return void run(async () => { throw new Error('Type the amount as a number, like 2500.'); });
    let id = '';
    if (await run(async () => { id = (await api.createPurchaseOrder(projectId, { description: d, amount: n, issued_on: today() })).id; },
      `Requested ${d}. Pick the vendor and account in the form below the table${isManager ? ', then approve it' : '; a budget manager approves it'}.`)) {
      setDescription('');
      setAmount('');
      open(id);
    }
  }

  const selected = pos.find((p) => p.id === selectedId) ?? null;
  const committed = pos.reduce((s, p) => s + poOpen(p), 0);
  const waiting = pos.filter((p) => p.status === 'draft').length;
  const summary = pos.length ? `${pos.length} ${pos.length === 1 ? 'PO' : 'POs'}, ${money(committed)} committed${waiting ? `, ${waiting} waiting` : ''}` : undefined;

  return (
    <Section id="project.spending.pos" title="Purchase orders" summary={summary} bodyClassName="flex flex-col gap-2">
      {canAdd && (
        <form className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end" onSubmit={add}>
          <label className="label">What's it for?
            <input className="field" placeholder="e.g. Camera package, 3 weeks" value={description} maxLength={200} required onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label className="label">Amount
            <input className="field" placeholder="0.00" inputMode="text" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <button type="submit" className="btn whitespace-nowrap" data-pin>{isManager ? 'Add PO' : 'Request PO'}</button>
        </form>
      )}
      {level === 'submitter' && <p className="hint">You see only the purchase orders you've requested. A budget manager approves them.</p>}
      {rows.length > 0 && (
        <TableHint more={`Tap Vendor, Account${isManager ? ', Status' : ''} or Budget line to pick from its list. Double-tap (or double-click) any other cell to type a change. An approved PO's Open amount shows as Committed on the Budget page until expenses against it are approved, or it's closed. The totals leave out cancelled POs.`}>
          Select a purchase order to see it, {isManager ? 'approve it, ' : ''}or add an expense against it.
        </TableHint>
      )}
      <LatticeGrid stateId="project.spending.pos" options={options} rows={rows} reveal={reveal} height={gridHeight(165, rows.length + 1, 480)}
        on={{
          cellValueChanged: saveCell,
          selectionChanged: (r: PoRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
        }} />
      {selected && (
        <div className="mt-2">
          <PoPanel key={selected.id} po={selected} companyId={companyId} vendors={vendors} accounts={accounts} lineChoices={lineChoices}
            expenses={expenses.filter((x) => x.po_id === selected.id)} nameOf={nameOf} isManager={isManager} isAdmin={isAdmin}
            canChange={canChange(selected)} canAddExpense={canAdd} seesBudget={seesBudget} run={run} onDeleted={() => setSelectedId(null)} />
        </div>
      )}
    </Section>
  );
}

function PoPanel({ po, companyId, vendors, accounts, lineChoices, expenses, nameOf, isManager, isAdmin, canChange, canAddExpense, seesBudget, run, onDeleted }: {
  po: PurchaseOrder; companyId: string; vendors: Vendor[]; accounts: ExpenseAccount[]; lineChoices: Map<string, { key: string; label: string }[]>;
  expenses: Expense[]; nameOf: Map<string, string>; isManager: boolean; isAdmin: boolean; canChange: boolean; canAddExpense: boolean; seesBudget: boolean;
  run: Run; onDeleted: () => void;
}) {
  const NEW = '__new';
  const initial = useMemo(() => ({
    description: po.description, issued_on: po.issued_on, amount: amountText(Number(po.amount)), vendor_id: po.vendor_id ?? '', new_vendor: '',
    account_id: po.account_id ?? '', line_key: po.line_key ?? '', status: po.status as string, notes: po.notes ?? '',
  }), [po]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = keys.some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  const label = `${poNumber(po)} ${po.description}`;
  const disabled = !canChange;

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    await run(async () => {
      if (!d.description) throw new Error('A purchase order needs a description.');
      const amount = parseMoney(d.amount);
      if (amount == null || Number.isNaN(amount)) throw new Error('Type the amount as a number, like 2500.');
      const patch: PurchaseOrderInput = {};
      if (d.description !== initial.description) patch.description = d.description;
      if (d.issued_on !== initial.issued_on) patch.issued_on = d.issued_on || today();
      if (d.amount !== initial.amount) patch.amount = amount;
      if (d.account_id !== initial.account_id) patch.account_id = d.account_id || null;
      if (d.line_key !== initial.line_key || d.account_id !== initial.account_id) patch.line_key = d.line_key || null;
      if (d.notes !== initial.notes) patch.notes = d.notes || null;
      if (d.vendor_id === NEW) {
        if (!d.new_vendor) throw new Error('Type the new vendor\'s name, or pick a vendor.');
        const v = vendors.find((x) => x.name.toLowerCase() === d.new_vendor.toLowerCase()) ?? await api.createVendor(companyId, { name: d.new_vendor });
        patch.vendor_id = v.id;
      } else if (d.vendor_id !== initial.vendor_id) patch.vendor_id = d.vendor_id || null;
      // The status goes last, so a PO can be filled in and approved in one Save.
      if (d.status !== initial.status) patch.status = d.status as PurchaseOrderStatus;
      if (Object.keys(patch).length) await api.updatePurchaseOrder(po.id, patch);
    }, `Saved ${label}.`);
  }

  const setStatus = (status: PurchaseOrderStatus, word: string) => run(() => api.updatePurchaseOrder(po.id, { status }), `${word} ${label}.`);
  async function remove() {
    if (window.confirm(`Delete the purchase order ${label}?`) && await run(() => api.deletePurchaseOrder(po.id), `Deleted ${label}.`)) onDeleted();
  }

  const vendor = vendors.find((v) => v.id === draft.vendor_id);
  const approver = po.approved_by ? nameOf.get(po.approved_by) ?? 'someone' : null;
  const billed = Number(po.billed ?? 0);
  const left = poOpen(po);
  const newExpense = po.status === 'approved' && canAddExpense && po.account_id
    ? itemPath.newExpense(po.project_id, {
      account: po.account_id, line: po.line_key, description: po.description, paidTo: po.vendor_id ? `v:${po.vendor_id}` : null,
      left, name: poNumber(po), po: po.id,
    })
    : null;

  return (
    <aside data-pin-scope data-form-for={po.id} data-form-label={poNumber(po)} className="card gap-2">
      <h3>{label}</h3>
      <p className="hint">
        {money(Number(po.amount))}, {labelOf(PO_STATUSES, po.status).toLowerCase()}
        {po.status === 'approved' ? `: ${money(billed)} billed, ${money(left)} open (Committed on the budget)` : billed ? `, ${money(billed)} billed` : ''}.
        {po.created_by && ` Requested by ${nameOf.get(po.created_by) ?? 'someone who left the project'}.`}
        {approver && po.approved_at && ` Approved by ${approver} on ${longDate(po.approved_at.slice(0, 10))}.`}
        {!canChange && !isManager && ' It has been approved, so only a budget manager can change it now.'}
      </p>
      {isManager && po.status === 'draft' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={changed || !po.vendor_id || !po.account_id} onClick={() => setStatus('approved', 'Approved')}>Approve</button>
          <button type="button" className="btn btn-secondary" disabled={changed} onClick={() => setStatus('cancelled', 'Cancelled')}>Cancel PO</button>
          {changed ? <span className="hint self-center">Save or undo your changes first.</span>
            : (!po.vendor_id || !po.account_id) && <span className="hint self-center">Pick its vendor and account to approve it.</span>}
        </div>
      )}
      {isManager && po.status === 'approved' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" disabled={changed} onClick={() => setStatus('closed', 'Closed')}
            title="Done with it: whatever is still open stops counting as Committed">Close PO</button>
          {changed && <span className="hint self-center">Save or undo your changes first.</span>}
        </div>
      )}
      <form className="flex flex-col gap-2" onSubmit={save}>
        <Section id="project.spending.po" title="Details" level="h4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <label className="label md:col-span-2">Description
              <input className="field" value={draft.description} maxLength={200} required disabled={disabled} onChange={set('description')} />
            </label>
            <label className="label">Date
              <input className="field" type="date" value={draft.issued_on} required disabled={disabled} onChange={set('issued_on')} />
            </label>
            <label className="label">Amount
              <input className="field" value={draft.amount} inputMode="text" disabled={disabled} onChange={set('amount')} />
              <span className="hint font-normal">What you've agreed to pay, tax included. Sums like 1200 + 300 work.</span>
            </label>
            <div className="label">Vendor
              <SearchSelect label="Vendor" value={draft.vendor_id} disabled={disabled} choices={vendorChoicesOf(vendors, NEW)} onChange={(id) => setDraft({ ...draft, vendor_id: id })} />
              {vendor && <span className="hint font-normal">{[vendor.supplies, vendor.contact_name, vendor.phone, vendor.email].filter(Boolean).join(' · ') || 'A vendor.'}</span>}
              {vendor && <OpenLink to={itemPath.vendor(companyId, vendor.id)}>Open {vendor.name} on the Vendors page</OpenLink>}
            </div>
            {draft.vendor_id === NEW && (
              <label className="label">New vendor's name
                <input className="field" value={draft.new_vendor} maxLength={120} placeholder="e.g. Camera House Rentals" onChange={set('new_vendor')} />
              </label>
            )}
            <div className="label md:col-span-2">Account
              <SearchSelect label="Account" value={draft.account_id} disabled={disabled} choices={accountChoicesOf(accounts)}
                onChange={(id) => setDraft({ ...draft, account_id: id, line_key: '' })} />
              {seesBudget && draft.account_id && !draft.line_key && <OpenLink to={itemPath.budgetFor(po.project_id, draft.account_id)}>Open it on the Budget page</OpenLink>}
            </div>
            {!!draft.account_id && !!lineChoices.get(draft.account_id)?.length && (
              <div className="label md:col-span-2">Budget line (optional)
                <SearchSelect label="Budget line" value={draft.line_key} disabled={disabled} choices={lineChoicesFor(lineChoices, draft.account_id)}
                  onChange={(id) => setDraft({ ...draft, line_key: id })} />
                {seesBudget && draft.line_key && <OpenLink to={itemPath.budgetFor(po.project_id, draft.account_id, draft.line_key)}>Open the line on the Budget page</OpenLink>}
              </div>
            )}
            {isManager && (
              <label className="label">Status
                <select className="field" value={draft.status} onChange={set('status')}>
                  {PO_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
            )}
            <div className="label md:col-span-2">Notes
              {disabled
                ? <span className="font-normal"><NoteText text={draft.notes || '—'} /></span>
                : <NoteBox rows={2} label="Notes" value={draft.notes} maxLength={3000} placeholder="Quote number, terms, delivery dates (type @ to mention)" onChange={(notes) => setDraft({ ...draft, notes })} />}
            </div>
          </div>
        </Section>
        {canChange && (
          <>
            <div className="flex gap-2">
              <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save PO</button>
              <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
            </div>
            {changed && <p className="hint">Unsaved changes.</p>}
          </>
        )}
      </form>
      <Section id="project.spending.po.expenses" title="Expenses against it" level="h4" summary={expenses.length || undefined}>
        {expenses.length
          ? (
            <ul className="flex flex-col gap-1">
              {expenses.map((x) => (
                <li key={x.id} className="flex min-w-0 flex-wrap gap-x-2">
                  <Link to={itemPath.expense(po.project_id, x.id)} className="min-w-0">{x.description}</Link>
                  <span className="text-muted">{money(Number(x.amount))}, {labelOf(EXPENSE_STATUSES, x.status).toLowerCase()}</span>
                </li>
              ))}
            </ul>
          )
          : <p className="hint">None yet. When the bill comes, add it as an expense against this PO.</p>}
        {newExpense && <Link to={newExpense} className="btn btn-secondary mt-2 sm:w-auto sm:self-start">Add expense against this PO</Link>}
        {po.status === 'draft' && <p className="hint mt-1">Expenses can be added against it once it's approved.</p>}
      </Section>
      {isAdmin && <ItemHistory companyId={companyId} kind="purchase_orders" id={po.id} refresh={po.updated_at} />}
      {(isManager || (canChange && po.status === 'draft')) && (
        <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove} disabled={expenses.length > 0}
          title={expenses.length ? 'Expenses are against it. Cancel or close it instead.' : undefined}>Delete PO</button>
      )}
    </aside>
  );
}
