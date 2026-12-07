import { tappedRowId, rowOpener } from '../../lib/gridRegistry';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useKeepSelection } from '../FullScreenTable';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { FormTitle } from '../FormTitle';
import { NewItemForm } from '../NewItemForm';
import { Icon } from '../Icon';
import { ItemHistory } from '../ItemHistory';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight, gridLinkHtml, gridTextLink } from '../LatticeGrid';
import { NoteBox } from '../NoteBox';
import { NoteText } from '../NoteText';
import { OpenLink } from '../OpenLink';
import { RoomLine } from './RoomLine';
import { SearchSelect } from '../SearchSelect';
import { Section, openSection } from '../Section';
import { TableHint } from '../TableHint';
import { api, type Expense, type ExpenseAccount, type PurchaseOrder, type PurchaseOrderInput, type PurchaseOrderStatus, type Vendor } from '../../lib/api';
import { EXPENSE_STATUSES, PO_STATUSES, money, parseCell, parseMoney } from '../../lib/budgetMath';
import { NONE, labelOf, longDate, shortDate, valueOf } from '../../lib/format';
import { CardsOrTable, MoneyCards } from './MoneyCards';
import { FULL_ICON, PLUS_ICON, REFRESH_ICON, TRASH_ICON } from '../../lib/fullScreen';
import { itemPath } from '../../lib/links';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { scrollToForm, showTableFirst, useOpenFromLink } from '../../lib/reveal';
import {
  accountChoicesOf, accountLabel, amountText, lineChoicesFor, poNumber, poOpen, poStatusPill, roomLong, today, type BudgetRoom, type Room,
} from '../../lib/spending';
import { confirmDiscard, useFollowSaved, useUnsaved } from '../../lib/unsaved';
import { PoDocument, printPo } from './PoDocument';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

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

/** The page's full screen for this table (only one table on Spending is full screen at a time). */
export interface PoFullScreen { full: boolean; enter: () => void; exit: () => void; screenH: number }

/** The link that starts an expense against an approved PO, filled in from it (Add expense opens it in the normal view). */
export function expenseFromPo(po: PurchaseOrder): string | null {
  if (po.status !== 'approved' || !po.account_id) return null;
  return itemPath.newExpense(po.project_id, {
    account: po.account_id, line: po.line_key, description: po.description, paidTo: po.vendor_id ? `v:${po.vendor_id}` : null,
    left: poOpen(po), name: poNumber(po), po: po.id,
  });
}

/**
 * Purchase orders: money promised to a vendor before the bill comes. Anyone who can add
 * expenses requests one (a draft); a budget manager approves it, and from then on what it
 * still has open (its amount less approved and paid expenses against it) shows as
 * Committed on the budget, until it's fully billed or closed. Like the expenses table, it
 * has a full screen of its own (no forms there: rows are added, changed and deleted in place).
 */
export function PurchaseOrders({ projectId, companyId, companyName, projectName, level, me, pos, vendors, accounts, lineChoices, expenses, nameOf, isAdmin, run, seesBudget, fs, reload, room, headless = false }: {
  /** No heading of its own (Spending's Expenses / POs / Petty cash switch names it). */
  headless?: boolean;
  projectId: string; companyId: string; companyName: string; projectName: string; level: string | null; me: string | undefined; pos: PurchaseOrder[]; vendors: Vendor[]; accounts: ExpenseAccount[];
  lineChoices: Map<string, { key: string; label: string }[]>; expenses: Expense[]; nameOf: Map<string, string>; isAdmin: boolean; run: Run; seesBudget: boolean;
  fs: PoFullScreen;
  /** Reloads Spending (Refresh). */
  reload: () => Promise<void>;
  /** What's left of each account's and line's budget (people who can read the budget). */
  room?: BudgetRoom | null;
}) {
  const { full } = fs;
  const isManager = level === 'manager';
  const canAdd = level === 'manager' || level === 'submitter';
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const lineChoicesRef = useRef(lineChoices);
  lineChoicesRef.current = lineChoices;
  const roomRef = useRef(room);
  roomRef.current = room;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  // Cards (newest first, loading more as you scroll) or Table: Cards every visit, except when a
  // link filters the table (a budget row's Committed, a PO from an expense).
  const [view, setView] = useState<'cards' | 'table'>(() => {
    const q = new URLSearchParams(window.location.search);
    return q.has('committed') || q.has('po') || q.get('pofull') === '1' ? 'table' : 'cards';
  });
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const vendorById = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const lineLabel = useMemo(() => new Map([...lineChoices.values()].flat().map((l) => [l.key, l.label])), [lineChoices]);
  const canChange = useCallback((p: PurchaseOrder) => isManager || (p.created_by === me && p.status === 'draft'), [isManager, me]);
  const posRef = useRef(pos);
  posRef.current = pos;

  const rows = useMemo<PoRow[]>(() => pos.map((p) => ({
    id: p.id, number: poNumber(p), n: p.number, date: p.issued_on, description: p.description,
    vendor: p.vendor_id ? vendorById.get(p.vendor_id)?.name ?? '' : '', vendorId: p.vendor_id ?? '',
    account: p.account_id && accountById.get(p.account_id) ? accountLabel(accountById.get(p.account_id)!) : '', accountId: p.account_id,
    line: p.line_key ? lineLabel.get(p.line_key) ?? '' : '', lineKey: p.line_key,
    amount: Number(p.amount), billed: Number(p.billed ?? 0), open: poOpen(p), status: labelOf(PO_STATUSES, p.status),
    by: p.created_by ? nameOf.get(p.created_by) ?? 'Someone' : '', notes: notePlain(p.notes), notesRaw: p.notes ?? '', canChange: canChange(p),
  })), [pos, vendorById, accountById, lineLabel, nameOf, canChange]);

  // Full screen: the table fills the screen under a slim bar (as the expenses table does).
  const [grid, setGrid] = useState<LatticeGridInstance<PoRow> | null>(null);
  const gridNow = useRef<LatticeGridInstance<PoRow> | null>(null);
  gridNow.current = grid;
  const [columnsSlot, setColumnsSlot] = useState<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const tableBoxRef = useRef<HTMLDivElement>(null);
  // Whatever was selected stays selected across full screen (see useKeepSelection).
  useKeepSelection(full, tableBoxRef, { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } });
  const [barH, setBarH] = useState(0);
  const [gridTop, setGridTop] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!full) return;
    setBarH(barRef.current?.offsetHeight ?? 0);
    const box = tableBoxRef.current, g = box?.querySelector('.lg-root');
    if (box && g) setGridTop(Math.round(g.getBoundingClientRect().top - box.getBoundingClientRect().top));
  }, [full, fs.screenH, error, notice, pos]);
  /** In full screen the page's own messages are hidden behind it, so the bar shows them. */
  const runHere: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    let failed: string | null = null;
    const done = await run(async () => { try { await fn(); } catch (e) { failed = e instanceof Error ? e.message : String(e); throw e; } }, ok);
    if (full) { if (failed) setError(failed); else if (ok) setNotice(ok); }
    return done;
  };
  const fullToggle = useRef<() => void>(() => {});
  fullToggle.current = () => (full ? fs.exit() : (confirmDiscard() && (setSelectedId(null), fs.enter())));
  const refreshRef = useRef<() => void>(() => {});
  const refreshBusy = useRef(false);
  refreshRef.current = async () => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    try { await reload(); } finally { refreshBusy.current = false; }
  };
  const addRef = useRef<() => void>(() => {});

  const options = useMemo(() => {
    const vendorChoices = vendorChoicesOf(vendors);
    const roomTip = (r?: Room) => (r && roomRef.current ? roomLong(r, roomRef.current.fmt) : '');
    const sum = (field: 'amount' | 'billed' | 'open') => (list: PoRow[]) => list.reduce((s, r) => s + (r.status === 'Cancelled' ? 0 : r[field]), 0);
    return {
      rowId: (r: PoRow) => r.id,
      toolbar: { quickFilter: true }, searchPlaceholder: 'Search purchase orders', groupPanel: false, statusBar: false,
      // Refresh and Full screen sit at the right of the table's toolbar.
      toolbarButtons: [
        ...(full && canAdd ? [{ label: isManager ? 'Add PO' : 'Request PO', title: 'Add a purchase order as a new row, then type its details in the table', className: 'budget-fs fs-add', html: `${PLUS_ICON}<span class="fs-add-label">${isManager ? 'Add PO' : 'Request PO'}</span>`, onClick: () => addRef.current() }] : []),
        { label: 'Refresh', title: 'Refresh: load the latest purchase orders, including changes other people made', className: 'budget-fs', html: REFRESH_ICON, onClick: () => refreshRef.current() },
        { label: 'Full screen', title: 'Full screen on or off (Esc leaves it)', className: 'budget-fs', html: FULL_ICON, onClick: () => fullToggle.current() },
      ],
      // Tapping a row opens its form below; full screen has no forms, so a trash can there
      // deletes the row instead.
      selection: null,
      totalsRow: true, totalsLabel: 'Total (not counting cancelled)',
      emptyMessage: 'No purchase orders yet',
      columns: [
        ...(full ? [{
          field: 'del', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false, headerTooltip: 'Delete a purchase order',
          render: ({ data: r }: { data: PoRow }) => (r && (isManager || (r.canChange && r.status === 'Requested'))
            ? `<button type="button" class="budget-icon budget-icon-danger" data-po-delete="${gridEsc(r.id)}" title="Delete this purchase order" aria-label="Delete ${gridEsc(r.number)}">${TRASH_ICON}</button>` : ''),
        }] : []),
        { field: 'number', header: 'PO', width: 100, sort: 'desc', filter: 'set' },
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
          pickMany: { single: true, editable: (r: PoRow) => r.canChange, choices: () => accountChoicesOf(accounts, roomRef.current), selected: (r: PoRow) => [r.accountId ?? ''] },
          tooltip: (_v: unknown, r?: PoRow) => (r?.accountId ? roomTip(roomRef.current?.account.get(r.accountId)) : ''),
          render: ({ value, data: r }: { value: string; data: PoRow }) => {
            const to = seesBudget && r?.accountId ? { to: itemPath.budgetFor(projectId, r.accountId, null, full), title: `Open ${value} on the Budget page` } : undefined;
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
            choices: (r: PoRow) => lineChoicesFor(lineChoicesRef.current, r.accountId, roomRef.current),
            selected: (r: PoRow) => [r.lineKey ?? ''],
          },
          tooltip: (_v: unknown, r?: PoRow) => (r?.lineKey ? roomTip(roomRef.current?.line.get(r.lineKey)) : ''),
          render: ({ value, data: r }: { value: string; data: PoRow }) => {
            const to = seesBudget && r?.accountId && r.lineKey ? { to: itemPath.budgetFor(projectId, r.accountId, r.lineKey, full), title: `Open ${value} on the Budget page` } : undefined;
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
        // Full screen has no form, so an approved PO's expense is started from its row.
        ...(full && canAdd ? [{
          field: 'addExpense', header: 'Expense', width: 120, filter: false, sortable: false, headerTooltip: 'Add an expense against an approved PO (opens its form, filled in)',
          render: ({ data: r }: { data: PoRow }) => {
            const po = r && posRef.current.find((p) => p.id === r.id);
            const to = po && expenseFromPo(po);
            return to ? `<span data-po-expense="${gridEsc(r.id)}">${gridTextLink('+ Expense', to, `Add an expense against ${r.number}`)}</span>` : '';
          },
        }] : []),
        { field: 'by', header: 'Requested by', width: 150, filter: 'set' },
        {
          field: 'notes', header: 'Notes', width: 220, editable: (r: PoRow) => r.canChange, editor: 'textarea',
          render: ({ data: r }: { data: PoRow }) => gridNoteHtml(r.notesRaw, projectId),
        },
      ],
    };
  }, [vendors, accounts, isManager, projectId, companyId, seesBudget, full, canAdd]);

  async function saveCell(ev: { data: PoRow; column: string; newValue: unknown }) {
    const v = typeof ev.newValue === 'string' ? ev.newValue.trim() : ev.newValue;
    const text = typeof v === 'string' ? v : '';
    const picked = Array.isArray(ev.newValue) ? String(ev.newValue[0] ?? '') : '';
    const patch: PurchaseOrderInput = {};
    const undo = () => void reload();
    switch (ev.column) {
      case 'date': if (!text) return undo(); patch.issued_on = text.slice(0, 10); break;
      case 'description': if (!text) return undo(); patch.description = text; break;
      case 'amount': { const n = typeof v === 'number' ? v : parseMoney(text); if (n == null || Number.isNaN(n)) return undo(); patch.amount = n; break; }
      case 'vendor': patch.vendor_id = picked || null; break;
      case 'account': patch.account_id = picked || null; if (patch.account_id !== ev.data.accountId) patch.line_key = null; break;
      case 'line': patch.line_key = picked || null; break;
      case 'status': { const s = valueOf(PO_STATUSES, text); if (!s) return undo(); patch.status = s; break; }
      case 'notes': patch.notes = relinkMentions(text, ev.data.notesRaw, mentionRef.current) || null; break;
      default: return;
    }
    await runHere(() => api.updatePurchaseOrder(ev.data.id, patch));
  }

  function open(id: string) {
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  // A PO link (?po=<id>&pofull=0|1), from an expense, an alert or the activity log: its
  // form, or (from a full screen table) its row highlighted in this table's full screen.
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  // The table is filtered to that PO (Clear filters shows them all again).
  const [onlyPo, setOnlyPo] = useState<{ number: string; n: number } | null>(null);
  useOpenFromLink((id) => pos.some((p) => p.id === id), (id) => {
    const p = pos.find((x) => x.id === id)!;
    openSection('project.spending.pos');
    setView('table');
    setOnlyPo({ number: poNumber(p), n: Date.now() });
    // Full screen highlights its row; otherwise the filtered table shows first, its form below.
    if (params.get('pofull') === '1') { setSelectedId(null); fs.enter(); setReveal({ id, n: Date.now() }); }
    else { fs.exit(); setSelectedId(id); setReveal({ id, n: Date.now() }); showTableFirst(() => tableBoxRef.current); }
  }, 'po');
  useEffect(() => {
    if (!onlyPo || !grid) return;
    // Going full screen rebuilds the table, so filter the one that's there once it settles.
    const t = setTimeout(() => { gridNow.current?.setFilterModel({ number: { type: 'set', values: [onlyPo.number] } }); setOnlyPo(null); }, 250);
    return () => clearTimeout(t);
  }, [onlyPo, grid]);
  // The full screen a link asked for is done with once it's applied.
  useEffect(() => {
    if (!params.has('pofull') || params.has('po') || params.has('committed')) return;
    setParams((p) => { p.delete('pofull'); return p; }, { replace: true, state: location.state });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  // A budget row's Committed links here (?committed=<account or category>&lines=<keys>):
  // filter the table to the approved POs in it, with its own filters (Clear filters takes them off).
  useEffect(() => {
    const of = params.get('committed');
    if (!of || !grid || !accounts.length) return;
    const keys = (params.get('lines') ?? '').split(',').filter(Boolean);
    const accts = accounts.filter((a) => a.id === of || (!keys.length && a.parent_id === of)).map(accountLabel);
    const model: Record<string, unknown> = { status: { type: 'set', values: [labelOf(PO_STATUSES, 'approved')] } };
    if (accts.length) model.account = { type: 'set', values: accts };
    const lines = keys.map((k) => lineLabel.get(k)).filter((x): x is string => !!x);
    if (lines.length) model.line = { type: 'set', values: lines };
    openSection('project.spending.pos');
    setView('table');
    if (params.get('pofull') === '1') fs.enter(); else { fs.exit(); showTableFirst(() => tableBoxRef.current); }
    // Going full screen rebuilds the table, so filter the one that's there once it settles.
    setTimeout(() => gridNow.current?.setFilterModel(model), 250);
    setParams((p) => { for (const k of ['committed', 'lines', 'name', 'pofull']) p.delete(k); return p; }, { replace: true, state: location.state });
  }, [params, grid, accounts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Add opens a blank form (no boxes above the table); Create saves it and opens its full form.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  async function create(v: Record<string, string>) {
    const d = v.description.trim();
    const n = v.amount.trim() ? parseMoney(v.amount) : 0;
    let id = '';
    const ok = await run(async () => {
      if (n == null || Number.isNaN(n)) throw new Error('Type the amount as a number, like 2500.');
      id = (await api.createPurchaseOrder(projectId, { description: d, amount: n, issued_on: v.issued_on || today(), vendor_id: v.vendor || null })).id;
    }, `${isManager ? 'Added' : 'Requested'} ${d}. Pick its account in its form${isManager ? ', then approve it' : '; a budget manager approves it'}.`);
    if (ok) { setAdding(false); open(id); }
    return !!ok;
  }

  // Full screen adds a row and starts typing its description in the table.
  async function addInTable() {
    let id = '';
    if (!await runHere(async () => { id = (await api.createPurchaseOrder(projectId, { description: 'New purchase order', amount: 0, issued_on: today() })).id; },
      'Added a purchase order. Type what it\'s for, then fill in the rest of its row.')) return;
    setReveal({ id, n: Date.now() });
    let tries = 0;
    const edit = () => {
      const now = gridNow.current;
      if (now && Object.keys(now.getFilterModel()).length) now.clearFilters();
      // lattice-grid internals: the shown rows and columns, to edit the new row's Description.
      const g = now as unknown as { display?: { node: { id: unknown } }[]; visible?: { id: string }[]; startEdit?: (r: number, c: number) => boolean } | null;
      const r = g?.display?.findIndex((x) => String(x.node.id) === id) ?? -1;
      const c = g?.visible?.findIndex((x) => x.id === 'description') ?? -1;
      if (r >= 0 && c >= 0 && g?.startEdit?.(r, c) && document.activeElement?.classList.contains('lg-editor')) return;
      if (++tries < 15) setTimeout(edit, 100);
    };
    setTimeout(edit, 100);
  }
  addRef.current = () => void addInTable();
  async function removeRow(id: string) {
    const p = pos.find((x) => x.id === id);
    if (!p) return;
    const label = `${poNumber(p)} ${p.description}`;
    if ((p.expense_count ?? 0) > 0) { setNotice(null); setError(`${label} has expenses against it, so it can't be deleted. Close or cancel it instead.`); return; }
    if (!window.confirm(`Delete the purchase order ${label}?`)) return;
    if (await runHere(() => api.deletePurchaseOrder(id), `Deleted ${label}.`) && selectedId === id) setSelectedId(null);
  }
  // Tapping a row opens its form below; × goes back to the row.
  function openDetails(id: string) {
    if (id === selectedId) { scrollToForm(id); return; }
    if (!confirmDiscard()) return;
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
  }
  function closeDetails() {
    if (!confirmDiscard()) return;
    const id = selectedId;
    setSelectedId(null);
    if (id) setReveal({ id, n: Date.now() });
    setTimeout(() => tableBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  }
  function onTableDown(ev: React.MouseEvent<HTMLDivElement>) {
    const el = ev.target as HTMLElement;
    const del = el.closest<HTMLElement>('[data-po-delete]');
    if (del && ev.button === 0) {
      ev.preventDefault();
      ev.stopPropagation();
      void removeRow(del.dataset.poDelete!);
    }
  }
  // + Expense in full screen goes back to the normal view, where the link opens the
  // expense's form filled in from the PO.
  function onTableClick(ev: React.MouseEvent<HTMLDivElement>) {
    const el = ev.target as HTMLElement;
    if (el.closest('[data-po-delete]')) { ev.preventDefault(); return; }
    if (el.closest('[data-po-expense]')) { fs.exit(); return; }

  }

  const selected = pos.find((p) => p.id === selectedId) ?? null;
  // The Cards view's search, shared with the table's: the row and the PO itself.
  const poById = new Map(pos.map((p) => [p.id, p]));
  const search = useCardSearch('project.spending.pos', rows, (r) => [poById.get(r.id), money(r.amount), money(r.billed), money(r.open)]);
  const cardsView = view === 'cards' && !full;
  const cardRows = [...search.shown].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.n - a.n);
  const committed = pos.reduce((s, p) => s + poOpen(p), 0);
  const waiting = pos.filter((p) => p.status === 'draft').length;
  const summary = pos.length ? `${pos.length} ${pos.length === 1 ? 'PO' : 'POs'}, ${money(committed)} committed${waiting ? `, ${waiting} waiting` : ''}` : undefined;

  return (
    <Section id="project.spending.pos" title="Purchase orders" summary={summary} headless={headless} bodyClassName="flex flex-col gap-2">
      <div className={full ? 'budget-full fixed inset-0 z-30 flex flex-col bg-bg' : 'contents'} role={full ? 'dialog' : undefined}
        aria-modal={full || undefined} aria-label={full ? 'Purchase orders, full screen' : undefined}>
        {full && (
          <div ref={barRef} className="flex flex-col gap-2 border-b border-line bg-surface px-3 py-2 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <p className="min-w-0 flex-1 truncate font-semibold">Purchase orders <span className="font-normal text-muted">{summary ? `· ${summary}` : ''}</span></p>
              <span ref={setColumnsSlot} className="shrink-0" />
            </div>
            {error && <p className="error">{error}</p>}
            {notice && <p className="notice">{notice}</p>}
          </div>
        )}
        {canAdd && !full && (
          <div className="flex justify-end">
            <button type="button" className="btn gap-2 sm:w-auto" data-fab={isManager ? 'New PO' : 'Request a PO'} onClick={startAdd}><Icon name="add" size={18} />{isManager ? 'New PO' : 'Request a PO'}</button>
          </div>
        )}
        {!full && level === 'submitter' && <p className="hint">You see only the purchase orders you've requested. A budget manager approves them.</p>}
        {!full && rows.length > 0 && <CardsOrTable label="Show purchase orders as" value={view} onChange={setView} />}
        {cardsView && rows.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={rows.length} what="purchase orders" placeholder="Search purchase orders" />
        )}
        {cardsView && cardRows.length > 0 && (
          <MoneyCards items={cardRows} resetKey={search.text} selectedId={selectedId} onOpen={openDetails} render={(r) => (<>
            <span className="top">
              <span className="min-w-0 flex-1"><b>{r.number} · {r.description}</b><small>{[r.date && shortDate(r.date), r.vendor].filter(Boolean).join(' · ')}</small></span>
              <b className="shrink-0">{money(r.amount)}</b>
            </span>
            <span className="stats">
              <span className={`task-pill task-pill-po-${valueOf(PO_STATUSES, r.status) ?? 'draft'}`}>{r.status}</span>
              <span className="min-w-0 truncate">{money(r.open)} open{r.account ? ` · ${r.account}` : ''}</span>
            </span>
          </>)} />
        )}
        {!full && !cardsView && rows.length > 0 && (
          <TableHint more={`Tap Vendor, Account${isManager ? ', Status' : ''} or Budget line to pick from its list. Double-tap (or double-click) any other cell to type a change. An approved PO's Open amount shows as Committed on the Budget page until expenses against it are approved, or it's closed. The totals leave out cancelled POs. Full screen (the square icon at the right of the toolbar) shows just this table.`}>
            Tap a purchase order to see it, {isManager ? 'approve it, ' : ''}print it or add an expense against it.
          </TableHint>
        )}
        <div ref={(el) => { tableBoxRef.current = el; rowOpener((id) => { if (id !== selectedId) openDetails(id); })(el); }} className={full ? 'min-h-0 flex-1 p-2 sm:p-3' : cardsView ? 'hidden' : ''} onMouseDownCapture={onTableDown} onClickCapture={onTableClick}
          onPointerUp={(e) => { if (!fs.full) { const id = tappedRowId(e); if (id && id !== selectedId) openDetails(id); } }}>
          <LatticeGrid stateId="project.spending.pos" searchKey="project.spending.pos" options={options} rows={rows} reveal={reveal} onReady={setGrid} columnsTarget={full ? columnsSlot : null}
            height={full ? Math.max(240, fs.screenH - barH - gridTop - 12) : gridHeight(165, rows.length + 1, 480)}
            on={{
              cellValueChanged: saveCell,
            }} />
        </div>
      </div>
      {adding && !selected && !full && (
        <NewItemForm title={isManager ? 'New purchase order' : 'Request a purchase order'} createLabel={isManager ? 'Create PO' : 'Request PO'} onClose={() => setAdding(false)} onCreate={create}
          fields={[
            { key: 'description', label: "What's it for?", required: true, placeholder: 'e.g. Camera package, 3 weeks', maxLength: 200, wide: true },
            { key: 'amount', label: 'Amount', placeholder: '0.00' },
            { key: 'vendor', label: 'Vendor', type: 'select', options: [['', '—'], ...vendors.map((x) => [x.id, x.name] as [string, string])] },
            { key: 'issued_on', label: 'Date', type: 'date', initial: today() },
          ]} />
      )}
      {selected && !full && (
        <div className="mt-2">
          <PoPanel key={selected.id} po={selected} companyId={companyId} companyName={companyName} projectName={projectName} vendors={vendors} accounts={accounts} lineChoices={lineChoices}
            expenses={expenses.filter((x) => x.po_id === selected.id)} nameOf={nameOf} isManager={isManager} isAdmin={isAdmin}
            canChange={canChange(selected)} canAddExpense={canAdd} seesBudget={seesBudget} room={room} run={run} onDeleted={() => setSelectedId(null)} onClose={closeDetails} />
        </div>
      )}
    </Section>
  );
}

function PoPanel({ po, companyId, companyName, projectName, vendors, accounts, lineChoices, expenses, nameOf, isManager, isAdmin, canChange, canAddExpense, seesBudget, room, run, onDeleted, onClose }: {
  po: PurchaseOrder; companyId: string; companyName: string; projectName: string; vendors: Vendor[]; accounts: ExpenseAccount[]; lineChoices: Map<string, { key: string; label: string }[]>;
  expenses: Expense[]; nameOf: Map<string, string>; isManager: boolean; isAdmin: boolean; canChange: boolean; canAddExpense: boolean; seesBudget: boolean;
  run: Run; onDeleted: () => void; onClose: () => void; room?: BudgetRoom | null;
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
  // What this PO adds to Committed once approved: all of it until it is; for one already
  // approved, only a change in its amount or account.
  const typedAmount = parseMoney(draft.amount);
  const counted = po.status === 'approved' && draft.account_id === (po.account_id ?? '');
  const adds = typedAmount == null || Number.isNaN(typedAmount) || draft.status === 'cancelled' || draft.status === 'closed' ? 0
    : counted ? typedAmount - Number(po.amount) : typedAmount;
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
  const newExpense = canAddExpense ? expenseFromPo(po) : null;

  return (
    <aside data-pin-scope data-form-for={po.id} data-form-label={poNumber(po)} className="card gap-2">
      <FormTitle onClose={onClose} actions={
        <button type="button" className="btn-link underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline" disabled={changed} onClick={printPo}
          title={changed ? 'Save or undo your changes first' : 'Print the purchase order, or save it as a PDF to send the vendor'}>
          <span className="sm:hidden">Print / PDF</span><span className="hidden sm:inline">Print or save as PDF</span>
        </button>
      }>{label}</FormTitle>
      {/* The PO in the usual purchase order layout, printed or saved as a PDF to send the vendor. */}
      <PoDocument po={po} vendor={vendors.find((v) => v.id === po.vendor_id)} companyName={companyName} projectName={projectName}
        account={po.account_id && accounts.find((a) => a.id === po.account_id) ? accountLabel(accounts.find((a) => a.id === po.account_id)!) : ''}
        line={po.line_key ? lineChoices.get(po.account_id ?? '')?.find((l) => l.key === po.line_key)?.label ?? '' : ''}
        requestedBy={po.created_by ? nameOf.get(po.created_by) ?? null : null} approvedBy={po.approved_by ? nameOf.get(po.approved_by) ?? null : null} />
      <p className="hint">
        {money(Number(po.amount))}, {labelOf(PO_STATUSES, po.status).toLowerCase()}
        {po.status === 'approved' ? `: ${money(billed)} billed, ${money(left)} open (Committed on the budget)` : billed ? `, ${money(billed)} billed` : ''}.
        {po.created_by && ` Requested by ${nameOf.get(po.created_by) ?? 'someone who left the project'}.`}
        {approver && po.approved_at && ` Approved by ${approver} on ${longDate(po.approved_at.slice(0, 10))}.`}
        {!canChange && !isManager && ' It has been approved, so only a budget manager can change it now.'}
        {changed ? ' Save or undo your changes to print it.' : po.status === 'draft' ? ' It prints marked as a draft until it\'s approved.' : ''}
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
              <SearchSelect label="Account" value={draft.account_id} disabled={disabled} choices={accountChoicesOf(accounts, room)}
                onChange={(id) => setDraft({ ...draft, account_id: id, line_key: '' })} />
              <RoomLine room={room} r={draft.account_id ? room?.account.get(draft.account_id) : undefined} add={adds} />
              {seesBudget && draft.account_id && !draft.line_key && <OpenLink to={itemPath.budgetFor(po.project_id, draft.account_id)}>Open it on the Budget page</OpenLink>}
            </div>
            {!!draft.account_id && !!lineChoices.get(draft.account_id)?.length && (
              <div className="label md:col-span-2">Budget line (optional)
                <SearchSelect label="Budget line" value={draft.line_key} disabled={disabled} choices={lineChoicesFor(lineChoices, draft.account_id, room)}
                  onChange={(id) => setDraft({ ...draft, line_key: id })} />
                <RoomLine room={room} r={draft.line_key ? room?.line.get(draft.line_key) : undefined} add={adds} />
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
