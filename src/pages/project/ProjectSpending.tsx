import { tappedRowId, rowOpener } from '../../lib/gridRegistry';
import { Icon } from '../../components/Icon';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useKeepSelection } from '../../components/FullScreenTable';
import { EmptyStart } from '../../components/EmptyStart';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { ItemHistory } from '../../components/ItemHistory';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight, gridLinkHtml } from '../../components/LatticeGrid';
import { NoteBox } from '../../components/NoteBox';
import { NoteText } from '../../components/NoteText';
import { OpenLink } from '../../components/OpenLink';
import { FormTitle } from '../../components/FormTitle';
import { Section, openSection } from '../../components/Section';
import { TableHint } from '../../components/TableHint';
import { SearchSelect } from '../../components/SearchSelect';
import { RoomLine } from '../../components/budget/RoomLine';
import { api, refreshing, type Expense, type ExpenseAccount, type ExpenseInput, type ExpenseMethod, type ExpenseStatus, type PettyCashFloat, type PurchaseOrder, type Spending, type Vendor } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { EXPENSE_METHODS, EXPENSE_STATUSES, money, parseCell, parseMoney } from '../../lib/budgetMath';
import { NONE, displayName, errorText, labelOf, longDate, shortDate, valueOf } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { FULL_ICON, MONEY_FULL_KEY, PLUS_ICON, PO_FULL_KEY, REFRESH_ICON, TRASH_ICON, useFullScreen } from '../../lib/fullScreen';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../../lib/unsaved';
import { showSpending, useProject } from './ProjectLayout';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

import { PettyCash } from '../../components/budget/PettyCash';
import { PurchaseOrders } from '../../components/budget/PurchaseOrders';
import { Segmented } from '../../components/Segmented';
import { CardsOrTable, MoneyCards } from '../../components/budget/MoneyCards';
import type { PickChoice } from '../../components/PickManyMenu';
import { accountChoicesOf, accountLabel, accountsInOrder, amountText, floatLabel, floatNumber, lineChoicesFor, linesByAccount, paidToChoicesOf, paidToPatch, personLabel, poLabel, poNumber, poOpen, roomLong, statusPill, today, useBudgetRoom, type BudgetRoom, type Room } from '../../lib/spending';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

interface ExpenseRow {
  id: string; date: string; description: string; amount: number; tax: number | null; paidTo: string; account: string; accountId: string | null; line: string; lineKey: string | null; paidToId: string; method: string;
  status: string; by: string; notes: string; notesRaw: string; canChange: boolean;
  /** Another expense has the same date, amount and paid to: maybe the same receipt twice. */
  dup: boolean;
  /** The purchase order it pays (PO-001), and its id. */
  po: string; poId: string;
  /** The petty cash float it was paid from (PC-01), and its id. */
  float: string; floatId: string;
}

/** Floats a receipt can go on: open ones you can see (and the one it's on now), each with who holds it. '' is none. */
export function floatChoicesOf(floats: PettyCashFloat[], holderName: (id: string) => string | undefined, current?: string | null): PickChoice[] {
  return [
    { id: '', name: NONE },
    ...floats.filter((f) => f.status === 'open' || f.id === current).map((f) => ({ id: f.id, name: floatLabel(f, f.holder_id ? holderName(f.holder_id) : null) })),
  ];
}

/**
 * Purchase orders an expense can be put against: approved ones (and the one it's on now),
 * each named with its vendor. '' is none.
 */
export function poChoicesOf(pos: PurchaseOrder[], vendorName: (id: string) => string | undefined, current?: string | null): PickChoice[] {
  return [
    { id: '', name: NONE },
    ...pos.filter((p) => p.status === 'approved' || p.id === current).map((p) => ({ id: p.id, name: poLabel(p, p.vendor_id ? vendorName(p.vendor_id) : null) })),
  ];
}
/** Picking a PO fills in its vendor, account and line (the expense pays it). */
export function poPatch(po: PurchaseOrder | undefined): ExpenseInput {
  if (!po) return { po_id: null };
  const patch: ExpenseInput = { po_id: po.id };
  if (po.vendor_id) Object.assign(patch, { vendor_id: po.vendor_id, person_id: null });
  if (po.account_id) Object.assign(patch, { account_id: po.account_id, line_key: po.line_key ?? null });
  return patch;
}

/**
 * Expenses that look like the same receipt logged twice: the same date, amount and who was
 * paid (not counting rejected ones, or $0 rows still being filled in). Maps each to the others.
 */
export function duplicatesOf(expenses: Expense[]): Map<string, Expense[]> {
  const groups = new Map<string, Expense[]>();
  for (const e of expenses) {
    if (e.status === 'rejected' || e.not_duplicate || !Number(e.amount) || (!e.vendor_id && !e.person_id)) continue;
    const k = `${e.spent_on}|${Number(e.amount).toFixed(2)}|${e.vendor_id ?? ''}|${e.person_id ?? ''}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const out = new Map<string, Expense[]>();
  for (const list of groups.values()) if (list.length > 1) for (const e of list) out.set(e.id, list.filter((x) => x.id !== e.id));
  return out;
}

/**
 * Spending: the project's expenses and the company's vendors (budgeting, phase 2).
 * Budget managers add, change and approve every expense; viewers read them; submitters
 * add their own (from their phone) and see only those, changing them while they wait.
 * Approved and paid expenses add to their account's Actual on the Budget page.
 */
export function ProjectSpending() {
  const { project, projectId, isAdmin, team } = useProject();
  const { session } = useAuth();
  const me = session?.user.id;
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const [data, setData] = useState<Spending | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const allowed = showSpending(project);

  const load = useCallback(async () => {
    if (!allowed) return;
    try { setData(await api.spending(projectId)); } catch (e) { setError(errorText(e)); }
  }, [projectId, allowed]);
  useEffect(() => { void load(); }, [load]);

  const run: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  };

  const level = data?.level ?? project.budget_level ?? null;
  const isManager = level === 'manager';
  const canAdd = level === 'manager' || level === 'submitter';
  /** Budget managers and viewers can open the Budget page (Submitters can't). */
  const seesBudget = level === 'manager' || level === 'viewer';
  const expenses = useMemo(() => data?.expenses ?? [], [data]);
  const vendors = useMemo(() => data?.vendors ?? [], [data]);
  const pos = useMemo(() => data?.purchase_orders ?? [], [data]);
  const floats = useMemo(() => data?.floats ?? [], [data]);
  const floatById = useMemo(() => new Map(floats.map((f) => [f.id, f])), [floats]);
  const floatsRef = useRef(floats);
  floatsRef.current = floats;
  const budgetPeople = useMemo(() => new Set((data?.budget_people ?? []).map((p) => p.user_id)), [data]);
  const poById = useMemo(() => new Map(pos.map((p) => [p.id, p])), [pos]);
  const posRef = useRef(pos);
  posRef.current = pos;
  const accounts = useMemo(() => accountsInOrder(data?.accounts ?? []), [data]);
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const lineChoices = useMemo(() => linesByAccount(data?.lines ?? []), [data]);
  const lineLabel = useMemo(() => new Map([...lineChoices.values()].flat().map((l) => [l.key, l.label])), [lineChoices]);
  const lineChoicesRef = useRef(lineChoices);
  lineChoicesRef.current = lineChoices;
  // What's left of each account's and line's budget (managers and viewers), shown in the pick
  // lists, the form and on hover; loaded again after every save.
  const room = useBudgetRoom(projectId, seesBudget, data);
  const roomRef = useRef(room);
  roomRef.current = room;
  const vendorById = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const people = useMemo(() => team.map((m) => ({ id: m.user_id, name: displayName(m.profile) })).sort((a, b) => a.name.localeCompare(b.name)), [team]);
  const nameOf = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const canChange = useCallback((e: Expense) => isManager || (e.submitted_by === me && e.status === 'submitted'), [isManager, me]);

  const paidToLabel = useCallback((e: Pick<Expense, 'vendor_id' | 'person_id'>) =>
    e.vendor_id ? vendorById.get(e.vendor_id)?.name ?? '' : e.person_id ? personLabel(nameOf.get(e.person_id) ?? 'Someone') : '', [vendorById, nameOf]);

  const dups = useMemo(() => duplicatesOf(expenses), [expenses]);
  /** Expenses with no account yet (not rejected): they aren't in any Actual until coded. */
  const uncoded = expenses.filter((e) => !e.account_id && e.status !== 'rejected').length;
  const rows = useMemo<ExpenseRow[]>(() => expenses.map((e) => ({
    id: e.id, date: e.spent_on, description: e.description, amount: Number(e.amount), tax: e.tax == null ? null : Number(e.tax),
    paidTo: paidToLabel(e), account: e.account_id ? (accountById.get(e.account_id) ? accountLabel(accountById.get(e.account_id)!) : '') : '',
    accountId: e.account_id, line: e.line_key ? lineLabel.get(e.line_key) ?? '' : '', lineKey: e.line_key ?? null,
    paidToId: e.vendor_id ? `v:${e.vendor_id}` : e.person_id ? `p:${e.person_id}` : '',
    method: e.method ? labelOf(EXPENSE_METHODS, e.method) : '', status: labelOf(EXPENSE_STATUSES, e.status),
    by: e.submitted_by ? nameOf.get(e.submitted_by) ?? 'Someone' : '', notes: notePlain(e.notes), notesRaw: e.notes ?? '', canChange: canChange(e),
    dup: dups.has(e.id),
    po: e.po_id && poById.get(e.po_id) ? poNumber(poById.get(e.po_id)!) : '', poId: e.po_id ?? '',
    float: e.float_id && floatById.get(e.float_id) ? floatNumber(floatById.get(e.float_id)!) : '', floatId: e.float_id ?? '',
  })), [expenses, paidToLabel, accountById, lineLabel, nameOf, canChange, dups, poById, floatById]);

  // A budget row's Actual links here (?actual=<account or category>&lines=<keys>):
  // filter the table to the approved and paid expenses in it, with its own filters, so
  // they show in the filter row and Clear filters (or each filter) takes them off.
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const [grid, setGrid] = useState<LatticeGridInstance<ExpenseRow> | null>(null);
  // The table now (it's rebuilt when its lists change, e.g. after adding).
  const gridNow = useRef<LatticeGridInstance<ExpenseRow> | null>(null);
  gridNow.current = grid;

  // Full screen: just the table, filling the screen; add and fill in expenses right in it.
  const { full, setFull, screenH } = useFullScreen(MONEY_FULL_KEY, 'full', 'project.spending.expenses');
  // The purchase orders' own full screen: only one table is full screen at a time.
  const poFull = useFullScreen(PO_FULL_KEY, 'pofull', 'project.spending.pos');
  useEffect(() => { if (full && poFull.full) poFull.setFull(false); }, [full]); // eslint-disable-line react-hooks/exhaustive-deps
  // Expenses, POs or Petty cash (Material segmented buttons): one shows at a time; the others
  // stay in the page (hidden) so a link can open one of their rows, which switches to it.
  type Part = 'expenses' | 'pos' | 'petty';
  const partFor = (q: URLSearchParams): Part | null => (q.has('po') || q.has('pofull') && q.get('pofull') === '1' || q.has('committed') ? 'pos' : q.has('float') ? 'petty' : q.has('open') || q.has('actual') || q.has('account') || q.has('forpo') || q.has('forfloat') || q.get('full') === '1' ? 'expenses' : null);
  const [part, setPartState] = useState<Part>(() => partFor(params) ?? (() => { try { const v = sessionStorage.getItem('mp-spend-part'); return v === 'pos' || v === 'petty' ? v : 'expenses'; } catch { return 'expenses'; } })());
  const setPart = (v: Part) => { setPartState(v); try { sessionStorage.setItem('mp-spend-part', v); } catch { /* storage unavailable */ } };
  useEffect(() => { const p = partFor(params); if (p) setPart(p); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (poFull.full) setPart('pos'); }, [poFull.full]);
  useEffect(() => { if (full) setPart('expenses'); }, [full]);
  // Cards (newest first, loading more as you scroll) or Table: Cards every visit, except when a
  // link filters the table (a budget row's Actual, an account), which needs the table.
  const wantsTable = (q: URLSearchParams) => q.has('actual') || q.has('account') || q.get('full') === '1';
  const [view, setView] = useState<'cards' | 'table'>(() => (wantsTable(params) ? 'table' : 'cards'));
  useEffect(() => { if (wantsTable(params)) setView('table'); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const cardsView = view === 'cards' && !full;
  const [columnsSlot, setColumnsSlot] = useState<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const tableBoxRef = useRef<HTMLDivElement>(null);
  // Whatever was selected stays selected across full screen (see useKeepSelection).
  useKeepSelection(full, tableBoxRef, { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } });
  const [barH, setBarH] = useState(0);
  const [gridTop, setGridTop] = useState(0);
  useLayoutEffect(() => {
    if (!full) return;
    setBarH(barRef.current?.offsetHeight ?? 0);
    const box = tableBoxRef.current, g = box?.querySelector('.lg-root');
    if (box && g) setGridTop(Math.round(g.getBoundingClientRect().top - box.getBoundingClientRect().top));
  }, [full, screenH, error, notice, data]);
  const fullToggle = useRef<() => void>(() => {});
  const refreshRef = useRef<() => void>(() => {});
  const refreshBusy = useRef(false);
  const addRef = useRef<() => void>(() => {});
  refreshRef.current = async () => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    try { await refreshing(load); } finally { refreshBusy.current = false; }
  };
  useEffect(() => {
    const of = params.get('actual');
    if (!of || !grid || !data) return;
    const keys = (params.get('lines') ?? '').split(',').filter(Boolean);
    const accts = accounts.filter((a) => a.id === of || (!keys.length && a.parent_id === of)).map(accountLabel);
    const model: Record<string, unknown> = { status: { type: 'set', values: [labelOf(EXPENSE_STATUSES, 'approved'), labelOf(EXPENSE_STATUSES, 'paid')] } };
    if (accts.length) model.account = { type: 'set', values: accts };
    const lines = keys.map((k) => lineLabel.get(k)).filter((x): x is string => !!x);
    if (lines.length) model.line = { type: 'set', values: lines };
    grid.setFilterModel(model);
    // Done with the address; keep the history state so "Back to Budget" stays.
    setParams((p) => { p.delete('actual'); p.delete('lines'); p.delete('name'); p.delete('full'); return p; }, { replace: true, state: location.state });
  }, [params, grid, data]); // eslint-disable-line react-hooks/exhaustive-deps

  // A budget row's + menu (or its Assigned expenses) links here with ?add=1: open the
  // Add expense form filled in from it. Nothing is saved until Save expense.
  const [start, setStart] = useState<ExpenseStart | null>(null);
  // Each start gets a fresh form, even when one is already open.
  const [startN, setStartN] = useState(0);
  useEffect(() => {
    if (params.get('add') !== '1' || !data) return;
    const account = params.get('account') ?? '';
    const line = params.get('line') ?? '';
    const paid = params.get('paid') ?? '';
    const forPo = params.get('forpo') ?? '';
    const forFloat = params.get('forfloat') ?? '';
    const left = params.get('left');
    const known = accountById.has(account);
    setSelectedId(null);
    const from: ExpenseStart = {
      account_id: known ? account : '',
      line_key: known && line && lineChoices.get(account)?.some((l) => l.key === line) ? line : '',
      description: params.get('desc') ?? '',
      paid_to: (paid.startsWith('p:') && nameOf.has(paid.slice(2))) || (paid.startsWith('v:') && vendorById.has(paid.slice(2))) ? paid : '',
      left: left != null && left !== '' && !Number.isNaN(Number(left)) ? Number(left) : null,
      name: params.get('name') || 'a budget row',
      onLine: !!line,
      po_id: poById.has(forPo) ? forPo : '',
      float_id: floatById.has(forFloat) ? forFloat : '',
    };
    // Full screen has no forms: add it as a row, filled in, and start on its Amount.
    if (full && canAdd) void addInTable(from);
    else {
      openSection('project.spending.expenses');
      setStart(from);
      setStartN((n) => n + 1);
      // The form opens under the expenses table, often far above the link that started it
      // (a PO's or float's form lower down), so bring it into view whatever else is going on.
      setTimeout(() => {
        const el = document.querySelector('[data-form-for="new-expense"]');
        if (!el) return;
        const header = document.querySelector('body header')?.getBoundingClientRect().bottom ?? 0;
        const bar = document.querySelector('.pinned-action')?.getBoundingClientRect().height ?? 0;
        window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - header - Math.max(bar, 60) - 8, behavior: 'smooth' });
      }, 350);
    }
    setParams((p) => { for (const k of ['add', 'account', 'line', 'desc', 'paid', 'left', 'name', 'full', 'forpo', 'forfloat']) p.delete(k); return p; }, { replace: true, state: location.state });
  }, [params, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const blankExpense = useMemo<Expense>(() => ({
    id: 'new-expense', project_id: projectId, account_id: null, spent_on: today(), description: '', amount: 0, tax: null, vendor_id: null, person_id: null,
    method: null, status: 'submitted', notes: null, line_key: null, po_id: null, float_id: null, submitted_by: null, reviewed_by: null, reviewed_at: null, created_at: '', updated_at: '',
  }), [projectId]);

  const options = useMemo(() => {
    const sum = (list: ExpenseRow[]) => list.reduce((s, r) => s + (r.status === 'Rejected' ? 0 : r.amount), 0);
    const paidToChoices = paidToChoicesOf(vendors, people);
    const roomTip = (r?: Room) =>
      (r && roomRef.current ? roomLong(r, roomRef.current.fmt) : '');
    return {
      rowId: (r: ExpenseRow) => r.id,
      toolbar: { quickFilter: true }, searchPlaceholder: 'Search expenses', groupPanel: false, statusBar: false,
      // Refresh and Full screen sit at the right of the table's toolbar.
      toolbarButtons: [
        ...(full && canAdd ? [{ label: 'Add expense', title: 'Add an expense as a new row, then type its details in the table', className: 'budget-fs fs-add', html: `${PLUS_ICON}<span class="fs-add-label">Add expense</span>`, onClick: () => addRef.current() }] : []),
        { label: 'Refresh', title: 'Refresh: load the latest expenses, including changes other people made', className: 'budget-fs', html: REFRESH_ICON, onClick: () => refreshRef.current() },
        { label: 'Full screen', title: 'Full screen on or off (Esc leaves it)', className: 'budget-fs', html: FULL_ICON, onClick: () => fullToggle.current() },
      ],
      // Tapping a row opens its form below; full screen has no forms, so a trash can there
      // deletes the row instead.
      selection: null,
      totalsRow: true, totalsLabel: 'Total (not counting rejected)',
      emptyMessage: 'No expenses yet',
      columns: [
        ...(full ? [{
          field: 'del', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false, headerTooltip: 'Delete an expense',
          render: ({ data: r }: { data: ExpenseRow }) => (r && (isManager || (r.canChange && r.status === 'Submitted'))
            ? `<button type="button" class="budget-icon budget-icon-danger" data-expense-delete="${gridEsc(r.id)}" title="Delete this expense" aria-label="Delete ${gridEsc(r.description)}">${TRASH_ICON}</button>` : ''),
        }] : []),
        { field: 'date', header: 'Date', type: 'date', width: 130, editable: (r: ExpenseRow) => r.canChange, sort: 'desc' },
        // Paid to, Account and Budget line pick from long lists, so each opens a list with a search box.
        {
          field: 'paidTo', header: 'Paid to', width: 180, cellClass: 'font-semibold',
          pickMany: { single: true, editable: (r: ExpenseRow) => r.canChange, choices: () => paidToChoices, selected: (r: ExpenseRow) => [r.paidToId] },
          // Someone on the team links to them on the Team page.
          render: ({ value, data: r }: { value: string; data: ExpenseRow }) => {
            const who = r?.paidToId.startsWith('p:') ? r.paidToId.slice(2) : null;
            const ven = r?.paidToId.startsWith('v:') ? r.paidToId.slice(2) : null;
            const to = who ? { to: itemPath.teamMember(projectId, who), title: `Open ${value} on the Team page` }
              : ven ? { to: itemPath.vendor(project.company_id, ven), title: `Open ${value} on the Vendors page` } : undefined;
            if (r?.canChange) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
        },
        {
          field: 'description', header: 'Description', width: 220, editable: (r: ExpenseRow) => r.canChange,
          // Flags a possible duplicate (same date, amount and paid to as another).
          render: ({ value, data: r }: { value: string; data: ExpenseRow }) => (r?.dup
            ? `<span class="expense-dup" title="Possible duplicate: another expense has the same date, amount and paid to">⚠</span> ${gridEsc(value)}` : gridEsc(value)),
        },
        {
          field: 'account', header: 'Account', width: 200,
          pickMany: { single: true, editable: (r: ExpenseRow) => r.canChange, choices: () => accountChoicesOf(accounts, roomRef.current), selected: (r: ExpenseRow) => [r.accountId ?? ''] },
          tooltip: (_v: unknown, r?: ExpenseRow) => (r?.accountId ? roomTip(roomRef.current?.account.get(r.accountId)) : ''),
          // Opens the Budget table filtered to the account.
          render: ({ value, data: r }: { value: string; data: ExpenseRow }) => {
            const to = seesBudget && r?.accountId ? { to: itemPath.budgetFor(projectId, r.accountId, null, full), title: `Open ${value} on the Budget page` } : undefined;
            if (r?.canChange) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
          headerTooltip: 'The budget category or account it\'s coded to',
        },
        {
          field: 'line', header: 'Budget line', width: 180,
          pickMany: {
            single: true,
            editable: (r: ExpenseRow) => r.canChange && !!r.accountId && (lineChoicesRef.current.get(r.accountId)?.length ?? 0) > 0,
            choices: (r: ExpenseRow) => lineChoicesFor(lineChoicesRef.current, r.accountId, roomRef.current),
            selected: (r: ExpenseRow) => [r.lineKey ?? ''],
          },
          tooltip: (_v: unknown, r?: ExpenseRow) => (r?.lineKey ? roomTip(roomRef.current?.line.get(r.lineKey)) : ''),
          // Opens the Budget table filtered to the line's account, with the line selected.
          render: ({ value, data: r }: { value: string; data: ExpenseRow }) => {
            const to = seesBudget && r?.accountId && r.lineKey ? { to: itemPath.budgetFor(projectId, r.accountId, r.lineKey, full), title: `Open ${value} on the Budget page` } : undefined;
            if (r?.canChange && r.accountId && (lineChoicesRef.current.get(r.accountId)?.length ?? 0) > 0) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
          headerTooltip: 'Optional: the line in the account\'s budget it pays for, which then shows its own Actual',
        },
        {
          field: 'amount', header: 'Amount', type: 'number', width: 120, format: (v: number) => money(v), parse: parseCell, inputMode: 'text',
          editable: (r: ExpenseRow) => r.canChange, totalValue: sum, headerTooltip: 'The whole amount, tax included. A refund is negative',
        },
        ...(pos.length ? [{
          field: 'po', header: 'PO', width: 110,
          pickMany: {
            single: true, editable: (r: ExpenseRow) => r.canChange,
            choices: (r: ExpenseRow) => poChoicesOf(posRef.current, (id) => vendors.find((v) => v.id === id)?.name, r.poId),
            selected: (r: ExpenseRow) => [r.poId],
          },
          render: ({ value, data: r }: { value: string; data: ExpenseRow }) => {
            const to = r?.poId ? { to: itemPath.purchaseOrder(projectId, r.poId, full), title: `Open ${value}` } : undefined;
            if (r?.canChange) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
          headerTooltip: 'Optional: the purchase order it pays. Picking one fills in its vendor, account and line',
        }] : []),
        ...(floats.length ? [{
          field: 'float', header: 'Petty cash', width: 120,
          pickMany: {
            single: true, editable: (r: ExpenseRow) => r.canChange,
            choices: (r: ExpenseRow) => floatChoicesOf(floatsRef.current, (id) => nameOf.get(id), r.floatId),
            selected: (r: ExpenseRow) => [r.floatId],
          },
          render: ({ value, data: r }: { value: string; data: ExpenseRow }) => {
            const to = r?.floatId ? { to: itemPath.pettyCash(projectId, r.floatId), title: `Open ${value}` } : undefined;
            if (r?.canChange) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
          headerTooltip: 'Optional: the petty cash float it was paid from. Paid by is then Petty cash',
        }] : []),
        {
          field: 'status', header: 'Status', width: 130, editable: isManager, editor: 'select', editorOptions: EXPENSE_STATUSES.map((x) => x.label),
          render: ({ value }: { value: string }) => (isManager ? gridDropdown(statusPill(value)) : statusPill(value)),
          headerTooltip: 'Approved and Paid count in the budget\'s Actual',
        },
        {
          field: 'method', header: 'Paid by', width: 150, editable: (r: ExpenseRow) => r.canChange, editor: 'select',
          editorOptions: [NONE, ...EXPENSE_METHODS.map((x) => x.label)], render: ({ value }: { value: string }) => gridDropdown(gridEsc(value || NONE)),
        },
        { field: 'tax', header: 'Tax', type: 'number', width: 100, format: (v: number) => money(v), parse: parseCell, inputMode: 'text', editable: (r: ExpenseRow) => r.canChange },
        { field: 'by', header: 'Submitted by', width: 150, filter: 'set' },
        {
          field: 'notes', header: 'Notes', width: 220, editable: (r: ExpenseRow) => r.canChange, editor: 'textarea',
          render: ({ data: r }: { data: ExpenseRow }) => gridNoteHtml(r.notesRaw, projectId),
        },
      ],
    };
  }, [vendors, people, accounts, isManager, projectId, full, canAdd, seesBudget, pos.length > 0, floats.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveCell(ev: { data: ExpenseRow; column: string; newValue: unknown }) {
    const v = typeof ev.newValue === 'string' ? ev.newValue.trim() : ev.newValue;
    const text = typeof v === 'string' ? v : '';
    // Search lists (Paid to, Account, Budget line) give the picked id in a list.
    const picked = Array.isArray(ev.newValue) ? String(ev.newValue[0] ?? '') : '';
    const patch: ExpenseInput = {};
    switch (ev.column) {
      case 'date': if (!text) { await load(); return; } patch.spent_on = text.slice(0, 10); break;
      case 'description': if (!text) { await load(); return; } patch.description = text; break;
      case 'amount': { const n = typeof v === 'number' ? v : parseMoney(text); if (n == null || Number.isNaN(n)) { await load(); return; } patch.amount = n; break; }
      case 'tax': { const n = typeof v === 'number' ? v : parseMoney(text); if (Number.isNaN(n)) { await load(); return; } patch.tax = n ?? null; break; }
      case 'paidTo': Object.assign(patch, paidToPatch(picked)); break;
      case 'account': {
        patch.account_id = picked || null;
        // A line belongs to one account, so a new account clears it.
        if (patch.account_id !== ev.data.accountId) patch.line_key = null;
        break;
      }
      case 'line': patch.line_key = picked || null; break;
      case 'po': Object.assign(patch, poPatch(poById.get(picked))); break;
      case 'float': patch.float_id = picked || null; if (picked) patch.method = 'petty_cash'; break;
      case 'method': patch.method = (valueOf(EXPENSE_METHODS, text) as ExpenseMethod | undefined) ?? null; break;
      case 'status': { const s = valueOf(EXPENSE_STATUSES, text); if (!s) { await load(); return; } patch.status = s; break; }
      case 'notes': patch.notes = relinkMentions(text, ev.data.notesRaw, mentionRef.current) || null; break;
      default: await load(); return;
    }
    await run(() => api.updateExpense(ev.data.id, patch));
  }

  function open(id: string) {
    // A link opens the expense's form, which full screen doesn't have.
    setFull(false);
    setStart(null);
    openSection('project.spending.expenses');
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  useOpenFromLink((id) => expenses.some((x) => x.id === id), open);

  // Add expense opens the blank expense form (no boxes above the table); Save expense creates it.
  function startAdd() {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setStart({ account_id: '', line_key: '', description: '', paid_to: '', left: null, name: '', onLine: false, po_id: '', float_id: '' });
    setStartN((n) => n + 1);
    window.setTimeout(() => scrollToForm('new-expense'), 60);
  }

  // Full screen adds a row and starts typing its description in the table; one started
  // from a budget row comes filled in from it, and starts on its Amount.
  async function addInTable(from?: ExpenseStart) {
    let id = '';
    const input: ExpenseInput & { description: string } = { description: from?.description || 'New expense', amount: 0, spent_on: today() };
    if (from) {
      if (from.account_id) input.account_id = from.account_id;
      if (from.line_key) input.line_key = from.line_key;
      if (from.paid_to) Object.assign(input, paidToPatch(from.paid_to));
      if (from.po_id) input.po_id = from.po_id;
      if (from.float_id) Object.assign(input, { float_id: from.float_id, method: 'petty_cash' });
    }
    const what = from?.float_id ? 'float' : from?.po_id ? 'PO' : from?.onLine ? 'line' : 'account';
    if (!await run(async () => { id = (await api.createExpense(projectId, input)).id; },
      from
        ? `Added ${input.description}, filled in from ${from.name}${from.po_id || from.float_id ? '' : ' on the budget'}. Type its amount${from.left != null ? ` (${money(from.left)} ${from.float_id ? 'on hand' : 'left'} on this ${what})` : ''}, then fill in the rest of its row.`
        : 'Added a new expense. Type what it was for, then fill in the rest of its row.')) return;
    setReveal({ id, n: Date.now() });
    // Wait for the table to show the new row (it's rebuilt with the reloaded lists), then edit it.
    let tries = 0;
    const edit = () => {
      const now = gridNow.current;
      if (now && Object.keys(now.getFilterModel()).length) now.clearFilters();
      // lattice-grid internals: the shown rows and columns, to edit the new row's Description.
      const g = now as unknown as { display?: { node: { id: unknown } }[]; visible?: { id: string }[]; startEdit?: (r: number, c: number) => boolean } | null;
      const r = g?.display?.findIndex((x) => String(x.node.id) === id) ?? -1;
      const c = g?.visible?.findIndex((x) => x.id === (from ? 'amount' : 'description')) ?? -1;
      if (r >= 0 && c >= 0 && g?.startEdit?.(r, c) && document.activeElement?.classList.contains('lg-editor')) return;
      if (++tries < 15) setTimeout(edit, 100);
    };
    setTimeout(edit, 100);
  }
  // Full screen: the trash can on a row deletes it (after asking).
  async function removeRow(id: string) {
    const e = expenses.find((x) => x.id === id);
    if (!e || !window.confirm(`Delete the expense ${e.description}?`)) return;
    if (await run(() => api.deleteExpense(id), `Deleted ${e.description}.`) && selectedId === id) setSelectedId(null);
  }
  // Tapping a row opens its form below; × goes back to the row.
  function openDetails(id: string) {
    if (id === selectedId) { scrollToForm(id); return; }
    if (!confirmDiscard()) return;
    setStart(null);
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
    const del = (ev.target as HTMLElement).closest<HTMLElement>('[data-expense-delete]');
    if (!del || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    void removeRow(del.dataset.expenseDelete!);
  }
  /** Show just the expenses with no account (Account filtered to blank). */
  function showUncoded() {
    setView('table');
    window.setTimeout(() => gridNow.current?.setFilterModel({ account: { type: 'set', values: ['(Blanks)'] } }), 50);
  }
  function enterFull() {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setFull(true);
  }
  fullToggle.current = () => (full ? setFull(false) : enterFull());
  addRef.current = () => void addInTable();

  // The Cards view's search, shared with the table's: the row and the expense itself.
  const expenseById = new Map(expenses.map((x) => [x.id, x]));
  const search = useCardSearch('project.spending.expenses', rows, (r) => [expenseById.get(r.id), money(r.amount), r.tax != null ? money(r.tax) : '']);

  if (!allowed) {
    return <p className="hint">Spending is for company admins and people given budget access, while budgeting is on for this project.</p>;
  }
  if (!data) return error ? <p className="error">{error}</p> : <p className="text-muted">Loading…</p>;

  const selected = expenses.find((x) => x.id === selectedId) ?? null;
  const cardRows = [...search.shown].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const waiting = expenses.filter((x) => x.status === 'submitted').length;
  const counted = expenses.filter((x) => x.status === 'approved' || x.status === 'paid').reduce((s, x) => s + Number(x.amount), 0);
  const summary = expenses.length
    ? `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}, ${money(counted)} approved${waiting ? `, ${waiting} waiting` : ''}`
    : undefined;
  const mineOnly = level === 'submitter';
  const pageSummary = mineOnly ? summary : [
    `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}`, `${money(counted)} approved`,
    ...(waiting ? [`${waiting} waiting`] : []), `${pos.length} purchase order${pos.length === 1 ? '' : 's'}`,
    ...(floats.length ? [`${floats.length} petty cash float${floats.length === 1 ? '' : 's'}`] : []),
  ].join(' · ');
  const uncodedNote = uncoded > 0 && !mineOnly && (
    <p className={`hint ${full ? '' : 'mb-2'}`}>
      {uncoded === 1 ? '1 expense needs an account' : `${uncoded} expenses need an account`}, so {uncoded === 1 ? 'it isn\'t' : 'they aren\'t'} in any Actual on the budget yet.{' '}
      <button type="button" className="btn-link text-sm" onClick={showUncoded}>Show {uncoded === 1 ? 'it' : 'them'}</button>
    </p>
  );

  return (
    <Section id="project.spending" title="Spending" summary={pageSummary} bodyClassName="flex flex-col gap-4"
      actions={!mineOnly && !full && !poFull.full && (
        <Segmented label="Show" value={part} onChange={setPart}
          options={[{ value: 'expenses', label: 'Expenses' }, { value: 'pos', label: 'POs' }, { value: 'petty', label: 'Petty cash' }]} />
      )}>
      <div hidden={!mineOnly && part !== 'expenses'} className="contents">
      <Section id="project.spending.expenses" title={mineOnly ? 'My expenses' : 'Expenses'} summary={summary} headless={!mineOnly}>
        <div className={full ? 'budget-full fixed inset-0 z-30 flex flex-col bg-bg' : 'contents'} role={full ? 'dialog' : undefined}
          aria-modal={full || undefined} aria-label={full ? 'Expenses, full screen' : undefined}>
        {full && (
          <div ref={barRef} className="flex flex-col gap-2 border-b border-line bg-surface px-3 py-2 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <p className="min-w-0 flex-1 truncate font-semibold">{mineOnly ? 'My expenses' : 'Expenses'} <span className="font-normal text-muted">{summary ? `· ${summary}` : ''}</span></p>
              <span ref={setColumnsSlot} className="shrink-0" />
            </div>
            {error && <p className="error">{error}</p>}
            {notice && <p className="notice">{notice}</p>}
            {uncodedNote}
          </div>
        )}
        {canAdd && !full && (
          <div className="mb-2 flex justify-end">
            <button type="button" className="btn gap-2 sm:w-auto" data-pin data-fab="New expense" onClick={startAdd}><Icon name="add" size={18} />New expense</button>
          </div>
        )}
        {!full && error && <p className="error">{error}</p>}
        {!full && notice && <p className="notice">{notice}</p>}
        {!full && uncodedNote}
        {!full && mineOnly && <p className="hint mb-2">You see only the expenses you've added. A budget manager approves them; you can change or delete one until then.</p>}
        {!full && !rows.length && (
          <EmptyStart title={mineOnly ? "You haven't added any expenses" : 'No expenses yet'} help="project/spending" helpLabel="How spending works">
            {canAdd ? <>
              <p>Every receipt and bill for the project, each coded to a budget account so the budget's Actual keeps itself up to date.</p>
              <p>Tap <strong>New expense</strong> and fill in its form.</p>
            </> : <p>Every receipt and bill for the project shows here once someone adds one.</p>}
          </EmptyStart>
        )}
        {!full && rows.length > 0 && <CardsOrTable label="Show expenses as" value={view} onChange={setView} />}
        {cardsView && rows.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={rows.length} what="expenses" placeholder="Search expenses" />
        )}
        {cardsView && cardRows.length > 0 && (
          <MoneyCards items={cardRows} resetKey={search.text} selectedId={selectedId} onOpen={openDetails} render={(r) => (<>
            <span className="top">
              <span className="min-w-0 flex-1"><b>{r.description}</b><small>{[r.date && shortDate(r.date), r.paidTo].filter(Boolean).join(' · ')}</small></span>
              <b className="shrink-0">{money(r.amount)}</b>
            </span>
            <span className="stats">
              <span className={`task-pill task-pill-ex-${valueOf(EXPENSE_STATUSES, r.status) ?? 'submitted'}`}>{r.status}</span>
              <span className="min-w-0 truncate">{r.account || 'Needs an account'}{r.po ? ` · ${r.po}` : ''}{r.float ? ` · ${r.float}` : ''}</span>
            </span>
          </>)} />
        )}
        {!full && !cardsView && rows.length > 0 && (
          <TableHint more={`Tap Paid to, Account${isManager ? ', Status' : ''} or Paid by to pick from its list. Double-tap (or double-click) any other cell to type a change; amounts take sums like 40 + 12.50. ${isManager ? 'Approved and paid expenses add to their account\'s Actual on the Budget page. ' : ''}The total row leaves out rejected expenses and follows the filters.`}>
            Tap an expense to see and change everything about it{isManager ? ', or approve it' : ''}.
          </TableHint>
        )}
        <div ref={(el) => { tableBoxRef.current = el; rowOpener((id) => { if (id !== selectedId) openDetails(id); })(el); }} className={full ? 'min-h-0 flex-1 p-2 sm:p-3' : cardsView ? 'hidden' : ''} onMouseDownCapture={onTableDown}
          onPointerUp={(e) => { if (!full) { const id = tappedRowId(e); if (id && id !== selectedId) openDetails(id); } }}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('[data-expense-delete]')) { e.preventDefault(); return; }
          }}>
          <LatticeGrid stateId="project.spending.expenses" searchKey="project.spending.expenses" options={options} rows={rows} reveal={reveal} onReady={setGrid} columnsTarget={full ? columnsSlot : null}
            height={full ? Math.max(240, screenH - barH - gridTop - 12) : gridHeight(165, rows.length + 1, 580)}
            on={{
              cellValueChanged: saveCell,
            }} />
        </div>
        </div>
        {start && canAdd && !selected && !full && (
          <div className="mt-4">
            <ExpensePanel key={`new-expense-${startN}`} expense={blankExpense} accounts={accounts} lineChoices={lineChoices} vendors={vendors} people={people} nameOf={nameOf}
              companyId={project.company_id} isManager={isManager} isAdmin={isAdmin} canChange run={run} seesBudget={seesBudget}
              start={start} others={expenses} pos={pos} floats={floats} room={room} onDeleted={() => setStart(null)} onCreated={(id) => { setStart(null); open(id); }} />
          </div>
        )}
        {selected && !full && (
          <div className="mt-4">
            <ExpensePanel key={selected.id} expense={selected} accounts={accounts} lineChoices={lineChoices} vendors={vendors} people={people} nameOf={nameOf}
              companyId={project.company_id} isManager={isManager} isAdmin={isAdmin} canChange={canChange(selected)} run={run}
              onDeleted={() => setSelectedId(null)} onClose={closeDetails} seesBudget={seesBudget} others={expenses} pos={pos} floats={floats} room={room} />
          </div>
        )}
      </Section>
      </div>
      {/* Always there (behind the expenses' full screen too), so a PO link can open it. */}
      <div hidden={!mineOnly && part !== 'pos'} className="contents">
      {(
        <PurchaseOrders projectId={projectId} companyId={project.company_id} companyName={project.company.name} projectName={project.name} level={level} me={me} pos={pos} vendors={vendors} accounts={accounts}
          lineChoices={lineChoices} expenses={expenses} nameOf={nameOf} isAdmin={isAdmin} run={run} seesBudget={seesBudget} room={room}
          headless={!mineOnly} fs={{ full: poFull.full, screenH: poFull.screenH, enter: () => { setFull(false); poFull.setFull(true); }, exit: () => poFull.setFull(false) }}
          reload={() => refreshing(load)} />
      )}
      </div>
      <div hidden={!mineOnly && part !== 'petty'} className="contents">
      <PettyCash headless={!mineOnly} projectId={projectId} companyId={project.company_id} level={level} me={me} floats={floats} expenses={expenses}
        people={people} budgetPeople={budgetPeople} nameOf={nameOf} isAdmin={isAdmin} run={run} reload={load}
        onEnterFull={() => { setFull(false); poFull.setFull(false); }}
        messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>} />
      </div>
      {!mineOnly && (
        <p className="hint">
          Approved and paid expenses add to each account's Actual on the <Link to={`/projects/${projectId}/budget`}>Budget</Link> page.
          Who gets paid is kept on the company's <Link to={`/companies/${project.company_id}/vendors`}>Vendors</Link> page.
        </p>
      )}
    </Section>
  );
}

/** A new expense started from a budget row, filled in from it and saved only on Save. */
export interface ExpenseStart {
  account_id: string; line_key: string; description: string; paid_to: string;
  /** What's left on the budget row (its estimate less its actual), if known. */
  left: number | null;
  /** The budget row's name, for the form's hint. */
  name: string;
  /** The row is a budget line (else an account). */
  onLine: boolean;
  /** A purchase order it pays (started from the PO's form), or ''. */
  po_id: string;
  /** A petty cash float it was paid from (started from the float's form), or ''. */
  float_id: string;
}

/**
 * An expense's form. With `start`, a new expense: filled in from a budget row, created by
 * Save expense (Cancel drops it), with no review buttons, History or Delete.
 */
function ExpensePanel({ expense: ex, accounts, lineChoices, vendors, people, nameOf, companyId, isManager, isAdmin, canChange, run, onDeleted, onClose, seesBudget, start, onCreated, others, pos, floats, room }: {
  expense: Expense; accounts: ExpenseAccount[]; lineChoices: Map<string, { key: string; label: string }[]>; vendors: Vendor[]; people: { id: string; name: string }[]; nameOf: Map<string, string>;
  companyId: string; isManager: boolean; isAdmin: boolean; canChange: boolean; run: Run; onDeleted: () => void; seesBudget: boolean;
  start?: ExpenseStart; onCreated?: (id: string) => void;
  /** Every expense, to warn when this one looks like another logged twice. */
  others: Expense[];
  /** The project's purchase orders, to put it against one. */
  pos: PurchaseOrder[];
  /** Petty cash floats you can see, to put a receipt on one. */
  floats: PettyCashFloat[];
  /** What's left of each account's and line's budget (people who can read the budget). */
  room?: BudgetRoom | null;
  /** Close: back to the row in the table (a new expense's Close drops it, as Cancel does). */
  onClose?: () => void;
}) {
  const NEW = '__new';
  const isNew = !!start;
  const initial = useMemo(() => ({
    spent_on: ex.spent_on, description: ex.description, amount: isNew ? '' : amountText(Number(ex.amount)), tax: ex.tax == null ? '' : amountText(Number(ex.tax)),
    paid_to: ex.vendor_id ? `v:${ex.vendor_id}` : ex.person_id ? `p:${ex.person_id}` : '', new_vendor: '',
    account_id: ex.account_id ?? '', line_key: ex.line_key ?? '', po_id: ex.po_id ?? '', float_id: ex.float_id ?? '', method: (ex.method ?? '') as string, status: ex.status as string, notes: ex.notes ?? '',
  }), [ex]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState<Draft>(() => (start
    ? { ...initial, account_id: start.account_id, line_key: start.line_key, description: start.description, paid_to: start.paid_to, po_id: start.po_id, float_id: start.float_id, ...(start.float_id ? { method: 'petty_cash' } : {}) }
    : initial));
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = keys.some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  // What this expense adds once approved: all of it while it isn't counted yet (new, submitted or
  // rejected); for one already approved or paid, only a change in its amount or account.
  const typedAmount = parseMoney(draft.amount);
  const counted = !isNew && (ex.status === 'approved' || ex.status === 'paid');
  const adds = typedAmount == null || Number.isNaN(typedAmount) ? 0
    : !counted || draft.account_id !== (ex.account_id ?? '') ? typedAmount : typedAmount - Number(ex.amount);

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    await run(async () => {
      if (!d.description) throw new Error('An expense needs a description.');
      const amount = parseMoney(d.amount);
      if (amount == null || Number.isNaN(amount)) throw new Error('Type the amount as a number, like 42.50.');
      const tax = d.tax ? parseMoney(d.tax) : null;
      if (tax != null && Number.isNaN(tax)) throw new Error('Type the tax as a number, like 3.15.');
      const patch: ExpenseInput = {};
      if (d.spent_on !== initial.spent_on) patch.spent_on = d.spent_on || today();
      if (d.description !== initial.description) patch.description = d.description;
      if (d.amount !== initial.amount) patch.amount = amount;
      if (d.tax !== initial.tax) patch.tax = tax;
      if (d.account_id !== initial.account_id) patch.account_id = d.account_id || null;
      if (d.line_key !== initial.line_key || d.account_id !== initial.account_id) patch.line_key = d.line_key || null;
      if (d.method !== initial.method) patch.method = (d.method || null) as ExpenseMethod | null;
      if (d.status !== initial.status) patch.status = d.status as ExpenseStatus;
      if (d.notes !== initial.notes) patch.notes = d.notes || null;
      if (d.po_id !== initial.po_id) patch.po_id = d.po_id || null;
      if (d.float_id !== initial.float_id) patch.float_id = d.float_id || null;
      if (isNew && amount == null) throw new Error('Type the amount, like 42.50.');
      if (d.paid_to === NEW) {
        if (!d.new_vendor) throw new Error('Type the new vendor\'s name, or pick who was paid.');
        const v = vendors.find((x) => x.name.toLowerCase() === d.new_vendor.toLowerCase()) ?? await api.createVendor(companyId, { name: d.new_vendor });
        Object.assign(patch, { vendor_id: v.id, person_id: null });
      } else if (d.paid_to !== initial.paid_to) {
        Object.assign(patch, d.paid_to.startsWith('v:') ? { vendor_id: d.paid_to.slice(2), person_id: null }
          : d.paid_to.startsWith('p:') ? { vendor_id: null, person_id: d.paid_to.slice(2) } : { vendor_id: null, person_id: null });
      }
      if (isNew) {
        const made = await api.createExpense(ex.project_id, { ...patch, description: d.description, amount: amount ?? 0, spent_on: d.spent_on || today() });
        onCreated?.(made.id);
      } else if (Object.keys(patch).length) await api.updateExpense(ex.id, patch);
    }, isNew ? `Added ${d.description}.` : `Saved ${d.description}.`);
  }

  // Approve, reject or mark paid straight away (a manager reviewing on their phone).
  const review = (status: ExpenseStatus, word: string) => run(() => api.updateExpense(ex.id, { status }), `${word} ${ex.description}.`);

  async function remove() {
    if (window.confirm(`Delete the expense ${ex.description}?`) && await run(() => api.deleteExpense(ex.id), `Deleted ${ex.description}.`)) onDeleted();
  }

  const vendor = draft.paid_to.startsWith('v:') ? vendors.find((v) => v.id === draft.paid_to.slice(2)) : undefined;
  const person = draft.paid_to.startsWith('p:') ? people.find((p) => p.id === draft.paid_to.slice(2)) : undefined;
  const reviewer = ex.reviewed_by ? nameOf.get(ex.reviewed_by) ?? 'someone' : null;
  const disabled = !canChange;
  const typed = parseMoney(draft.amount);
  // The same date, amount and paid to as another expense: maybe the same receipt twice.
  // Marked "Not a duplicate" (by a manager): no warning, unless the date, amount or payee is changed here.
  const keyChanged = draft.spent_on !== initial.spent_on || draft.amount.trim() !== initial.amount.trim() || draft.paid_to !== initial.paid_to;
  const twins = typed && !Number.isNaN(typed) && draft.paid_to && draft.paid_to !== NEW && draft.status !== 'rejected' && (!ex.not_duplicate || keyChanged)
    ? others.filter((o) => o.id !== ex.id && o.status !== 'rejected' && !o.not_duplicate && o.spent_on === draft.spent_on && Number(o.amount).toFixed(2) === typed.toFixed(2)
      && (draft.paid_to === (o.vendor_id ? `v:${o.vendor_id}` : o.person_id ? `p:${o.person_id}` : '')))
    : [];
  const pickedPo = pos.find((p) => p.id === draft.po_id);
  const pickedFloat = floats.find((f) => f.id === draft.float_id);
  const over = start?.left != null && typed != null && !Number.isNaN(typed) && typed > start.left ? typed - start.left : 0;

  return (
    <aside data-pin-scope data-form-for={ex.id} data-form-label={isNew ? 'New expense' : ex.description} className="card gap-2">
      <FormTitle onClose={() => (isNew ? (!changed || window.confirm('Drop this new expense? It hasn\'t been saved.')) && onDeleted() : onClose?.())}>{isNew ? 'New expense' : ex.description}</FormTitle>
      {start && start.name && <p className="hint">Filled in from {start.name}{start.po_id || start.float_id ? '' : ' on the budget'}. Type the amount and anything else you know; nothing is saved until you tap <strong>Save expense</strong>.</p>}
      {!isNew && <p className="hint">
        {money(Number(ex.amount))}, {labelOf(EXPENSE_STATUSES, ex.status).toLowerCase()}.
        {ex.submitted_by && ` Added by ${nameOf.get(ex.submitted_by) ?? 'someone who left the project'}.`}
        {reviewer && ex.reviewed_at && ` ${labelOf(EXPENSE_STATUSES, ex.status)} by ${reviewer} on ${longDate(ex.reviewed_at.slice(0, 10))}.`}
        {!canChange && !isManager && ' It has been reviewed, so only a budget manager can change it now.'}
      </p>}
      {!isNew && isManager && ex.status === 'submitted' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={changed} onClick={() => review('approved', 'Approved')}>Approve</button>
          <button type="button" className="btn btn-secondary" disabled={changed} onClick={() => review('rejected', 'Rejected')}>Reject</button>
          {changed && <span className="hint self-center">Save or undo your changes first.</span>}
        </div>
      )}
      {!isNew && isManager && ex.status === 'approved' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" disabled={changed} onClick={() => review('paid', 'Marked paid:')}>Mark paid</button>
        </div>
      )}
      {twins.length > 0 && (
        <p className="error">
          Possible duplicate: {twins.length === 1 ? 'another expense has' : `${twins.length} other expenses have`} the same date, amount and paid to
          ({twins.map((t, n) => <span key={t.id}>{n ? ', ' : ''}<Link to={itemPath.expense(ex.project_id, t.id)}>{t.description}</Link></span>)}). Check it isn't the same receipt twice.
          {isManager && !isNew && !changed && <>{' '}<button type="button" className="btn-link text-sm" onClick={() => run(() => api.updateExpense(ex.id, { not_duplicate: true }), `Marked ${ex.description} as not a duplicate.`)}>Not a duplicate</button></>}
        </p>
      )}
      {ex.not_duplicate && !twins.length && <p className="hint">Checked: not a duplicate{isManager ? <>{' · '}<button type="button" className="btn-link text-sm" onClick={() => run(() => api.updateExpense(ex.id, { not_duplicate: false }), `${ex.description} can be flagged as a duplicate again.`)}>Undo</button></> : null}.</p>}
      <form className="flex flex-col gap-2" onSubmit={save}>
        <Section id="project.spending.expense" title="Details" level="h4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <label className="label md:col-span-2">Description
              <input className="field" value={draft.description} maxLength={200} required disabled={disabled} onChange={set('description')} />
            </label>
            <label className="label">Date
              <input className="field" type="date" value={draft.spent_on} required disabled={disabled} onChange={set('spent_on')} />
            </label>
            <label className="label">Amount
              <input className="field" value={draft.amount} inputMode="text" disabled={disabled} onChange={set('amount')} />
              <span className="hint font-normal">Tax included. A refund is negative. Sums like 40 + 12.50 work.</span>
              {start?.left != null && <span className="hint font-normal">{start.float_id ? 'On hand on this float' : start.po_id ? 'Open on this PO' : `Left on this ${start.onLine ? 'line' : 'account'}`}: {money(start.left)}.</span>}
              {over > 0 && <span className="font-normal text-danger">That's {money(over)} more than {start?.float_id ? 'is on hand on this float' : start?.po_id ? 'is open on this PO' : `is left on this ${start?.onLine ? 'line' : 'account'}`}.</span>}
            </label>
            <label className="label">Tax (part of the amount)
              <input className="field" value={draft.tax} inputMode="text" placeholder="0.00" disabled={disabled} onChange={set('tax')} />
            </label>
            <label className="label">Paid by
              <select className="field" value={draft.method} disabled={disabled} onChange={set('method')}>
                <option value="">{NONE}</option>
                {EXPENSE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
            <div className="label">Paid to
              <SearchSelect label="Paid to" value={draft.paid_to} disabled={disabled} choices={paidToChoicesOf(vendors, people, NEW)}
                onChange={(id) => setDraft({ ...draft, paid_to: id })} />
              {person && <OpenLink to={itemPath.teamMember(ex.project_id, person.id)}>Open {person.name} on the Team page</OpenLink>}
              {vendor && <span className="hint font-normal">{[vendor.supplies, vendor.contact_name, vendor.phone, vendor.email].filter(Boolean).join(' · ') || 'A vendor.'}</span>}
              {vendor && <OpenLink to={itemPath.vendor(companyId, vendor.id)}>Open {vendor.name} on the Vendors page</OpenLink>}
            </div>
            {draft.paid_to === NEW && (
              <label className="label">New vendor's name
                <input className="field" value={draft.new_vendor} maxLength={120} placeholder="e.g. Camera House Rentals" onChange={set('new_vendor')} />
              </label>
            )}
            <div className="label md:col-span-2">Account
              <SearchSelect label="Account" value={draft.account_id} disabled={disabled} choices={accountChoicesOf(accounts, room)}
                onChange={(id) => setDraft({ ...draft, account_id: id, line_key: '' })} />
              <RoomLine room={room} r={draft.account_id ? room?.account.get(draft.account_id) : undefined} add={adds} />
              {seesBudget && draft.account_id && !draft.line_key && <OpenLink to={itemPath.budgetFor(ex.project_id, draft.account_id)}>Open it on the Budget page</OpenLink>}
              {!draft.account_id && <span className="hint font-normal">Pick the budget account it's paid from{isManager ? '' : ', or leave it for a budget manager'}.</span>}
            </div>
            {!!draft.account_id && !!lineChoices.get(draft.account_id)?.length && (
              <div className="label md:col-span-2">Budget line (optional)
                <SearchSelect label="Budget line" value={draft.line_key} disabled={disabled} choices={lineChoicesFor(lineChoices, draft.account_id, room)}
                  onChange={(id) => setDraft({ ...draft, line_key: id })} />
                <RoomLine room={room} r={draft.line_key ? room?.line.get(draft.line_key) : undefined} add={adds} />
                <span className="hint font-normal">The line in the account it pays for, such as one person's fee. That line then shows its own Actual on the Budget page.</span>
                {seesBudget && <OpenLink to={itemPath.budgetFor(ex.project_id, draft.account_id, draft.line_key || null)}>{draft.line_key ? 'Open the line' : 'Open the account'} on the Budget page</OpenLink>}
              </div>
            )}
            {(pos.some((p) => p.status === 'approved') || !!draft.po_id) && (
              <div className="label md:col-span-2">Purchase order (optional)
                <SearchSelect label="Purchase order" value={draft.po_id} disabled={disabled}
                  choices={poChoicesOf(pos, (id) => vendors.find((v) => v.id === id)?.name, ex.po_id)}
                  onChange={(id) => {
                    // Picking a PO fills in its vendor, account and line.
                    const po = pos.find((p) => p.id === id);
                    setDraft({
                      ...draft, po_id: id,
                      ...(po?.vendor_id ? { paid_to: `v:${po.vendor_id}` } : {}),
                      ...(po?.account_id ? { account_id: po.account_id, line_key: po.line_key ?? '' } : {}),
                    });
                  }} />
                {pickedPo && <span className="hint font-normal">{money(poOpen(pickedPo))} open on it{pickedPo.status !== 'approved' ? ` (${pickedPo.status === 'closed' ? 'closed' : pickedPo.status})` : ''}. Its vendor, account and line fill in when you pick it.</span>}
                {pickedPo && <OpenLink to={itemPath.purchaseOrder(ex.project_id, pickedPo.id)}>Open {poNumber(pickedPo)}</OpenLink>}
              </div>
            )}
            {(floats.some((f) => f.status === 'open') || !!draft.float_id) && (
              <div className="label md:col-span-2">Petty cash float (optional)
                <SearchSelect label="Petty cash float" value={draft.float_id} disabled={disabled}
                  choices={floatChoicesOf(floats, (id) => nameOf.get(id), ex.float_id)}
                  onChange={(id) => setDraft({ ...draft, float_id: id, ...(id ? { method: 'petty_cash' } : {}) })} />
                {pickedFloat && <span className="hint font-normal">{money(Number(pickedFloat.on_hand))} on hand{pickedFloat.status === 'closed' ? ' (closed)' : ''}. Paid by is set to Petty cash.</span>}
                {pickedFloat && <OpenLink to={itemPath.pettyCash(ex.project_id, pickedFloat.id)}>Open {floatNumber(pickedFloat)}</OpenLink>}
              </div>
            )}
            {isManager && (
              <label className="label">Status
                <select className="field" value={draft.status} onChange={set('status')}>
                  {EXPENSE_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
            )}
            <div className="label md:col-span-2">Notes
              {disabled
                ? <span className="font-normal"><NoteText text={draft.notes || '—'} /></span>
                : <NoteBox rows={2} label="Notes" value={draft.notes} maxLength={3000} placeholder="Receipt kept by, what it covered (type @ to mention)" onChange={(notes) => setDraft({ ...draft, notes })} />}
            </div>
          </div>
        </Section>
        {canChange && (
          <>
            <div className="flex gap-2">
              <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save expense</button>
              {isNew
                ? <button type="button" className="btn btn-secondary" onClick={() => { setDraft(initial); onDeleted(); }}>Cancel</button>
                : <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>}
            </div>
            {changed && <p className="hint">{isNew ? 'Not saved yet.' : 'Unsaved changes.'}</p>}
          </>
        )}
      </form>
      {!isNew && isAdmin && <ItemHistory companyId={companyId} kind="expenses" id={ex.id} refresh={ex.updated_at} />}
      {!isNew && (isManager || (canChange && ex.status === 'submitted')) && <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete expense</button>}
    </aside>
  );
}

