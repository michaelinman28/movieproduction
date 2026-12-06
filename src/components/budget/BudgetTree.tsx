import { tappedRowId, rowOpener } from '../../lib/gridRegistry';
import type React from 'react';
import { useKeepSelection } from '../FullScreenTable';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight, gridLinkHtml, gridLinkList, gridOpenHtml } from '../LatticeGrid';
import { SearchSelect } from '../SearchSelect';
import { FormTitle } from '../FormTitle';
import { AddDialog } from '../shell/QuickAdd';
import { Icon } from '../Icon';
import { ItemHistory } from '../ItemHistory';
import { AssignedExpenses } from './AssignedExpenses';
import { Section, openSection } from '../Section';
import { TableHint } from '../TableHint';
import { api, refreshing, type BudgetAccount, type BudgetLine, type BudgetLineInput, type BudgetPhase } from '../../lib/api';
import { PHASES, globalValue, parseCell, parseMoney, plainNumber } from '../../lib/budgetMath';
import { budgetCsvRows, downloadText, readBudgetCsv, toCsv } from '../../lib/budgetCsv';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../../lib/unsaved';
import { displayName } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { DOWNLOAD_ICON, FULL_ICON, PLUS_ICON, REFRESH_ICON, UPLOAD_ICON, MONEY_FULL_KEY, startFull } from '../../lib/fullScreen';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { NoteBox } from '../NoteBox';
import { NoteText } from '../NoteText';
import { OpenLink } from '../OpenLink';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { scrollToForm, useOpenFromLink, showTableFirst } from '../../lib/reveal';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { ZWSP, type BudgetCtx } from './context';
import { DEFAULT_BUDGET_ALERTS, spendLevel } from '../../lib/costReport';

type Mode = 'simple' | 'detailed';
const MODE_KEY = 'mp-budget-mode';
const FULL_KEY = MONEY_FULL_KEY;
const readMode = (): Mode => { try { return localStorage.getItem(MODE_KEY) === 'detailed' ? 'detailed' : 'simple'; } catch { return 'simple'; } };

const NO_SECTION = 'No section';
const NO_GLOBAL = 'None';
const NO_PHASE = 'None';
const NO_ROLE = 'None';
/** Filled by: no one picked, so the line is for anyone holding its role. */
const ANYONE = 'Anyone in the role';
const DRAG_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';

interface TreeRow {
  id: string;
  kind: 'category' | 'account' | 'line';
  lineKind?: BudgetLine['kind'];
  path: string[];
  name: string;
  number: string;
  section: string;
  qty: number | null; unit: string; x: number | null; rate: number | null;
  global: string; phase: string;
  /** The role the line pays for, and who on the team holds it. */
  role: string; filledBy: { id: string; name: string }[];
  /** Who the line pays, picked when more than one person holds its role (null: anyone in the role). */
  person: { id: string; name: string; inRole: boolean } | null;
  estimate: number | null; actual: number | null; variance: number | null;
  /** What approved purchase orders still have open on it, and the estimate less actual and committed. */
  committed: number | null; remaining: number | null;
  /** A line's Committed: the keys of the detail lines whose POs make it up. */
  comKeys?: string[];
  /** The vendor a line pays (instead of someone in its role). */
  vendor: { id: string; name: string } | null;
  /** Notes as plain words (for filters and editing), and as stored, with @ mentions. */
  notes: string; notesRaw: string;
  /** Simple mode: an account whose units and rate are typed on its row (no lines, or one detail line). */
  simple?: boolean;
  /** Simple mode: that one line takes its units from a global, so Units isn't typed. */
  globalUnits?: boolean;
  /** Simple mode: that one line's id, when it has one. */
  lineId?: string | null;
  /** Simple mode: an account with several lines, which are changed in Detailed. */
  lineCount?: number;
  /** An account's approved and paid expenses (part of its Actual). */
  spent?: number;
  /** A line's approved and paid expenses: the keys of the detail lines they're tagged to. */
  lineKeys?: string[];
  /** The account (or category) whose expenses the row's Actual links to on the Spending page. */
  spentAccount?: string;
  /** An account's Actual that no line in this version shows (typed, or expenses not tagged to one of its lines). */
  offLine?: number;
  /** The category and account ids the row sits under (and its own), comma-separated, for the name filter. */
  under: string;
}

const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

/** The next free account number in a category, following its accounts' pattern (C1, C2 → C3;
 *  31-01, 31-02 → 31-03), or from the category's own number when it has none (C → C1, 31-00 → 31-01). */
function suggestNumber(catNumber: string | null, siblings: string[], taken: Set<string>): string | null {
  let prefix: string | null = null, width = 1, n = 0;
  for (const s of siblings) {
    const m = /^(.*?)(\d+)$/.exec(s.trim());
    if (!m) continue;
    if (prefix === null) prefix = m[1];
    if (m[1] !== prefix) continue;
    width = Math.max(width, m[2].length);
    n = Math.max(n, Number(m[2]));
  }
  if (prefix === null) {
    const c = (catNumber ?? '').trim();
    if (!c) return null;
    const m = /^(.*?)(\d+)([-.])0+$/.exec(c);
    if (m) { prefix = `${m[1]}${m[2]}${m[3]}`; width = c.length - prefix.length; } else prefix = c;
  }
  for (let i = n + 1; i < n + 1000; i++) {
    const s = `${prefix}${String(i).padStart(width, '0')}`;
    if (!taken.has(s)) return s;
  }
  return null;
}

/** The account's own figure: its one plain line, the kind Simple makes (same name as the account, X = 1,
 *  no global, phase or line notes). Simple and the account form change it in place; any other line,
 *  even a single one, holds detail only Detailed shows, so it's changed there. */
function ownLine(account: { name: string }, lines: BudgetLine[]): BudgetLine | null {
  if (lines.length !== 1) return null;
  const l = lines[0];
  const desc = l.description.trim().toLowerCase();
  const plain = l.kind === 'detail' && !l.global_id && !l.phase && !l.notes?.trim() && Number(l.x) === 1;
  return plain && (!desc || desc === account.name.trim().toLowerCase()) ? l : null;
}

/**
 * The budget itself: categories, their accounts and (in Detailed) each account's lines,
 * as a tree that's edited in place, with the selected row's form underneath.
 */
export function BudgetTree({ openRequest, ...ctx }: BudgetCtx & { openRequest?: { id: string; n: number } | null }) {
  const { data, detail, totals, canEdit, linesEditable, run, fmt, projectId, companyId } = ctx;
  const [mode, setModeState] = useState<Mode>(readMode);
  /** Full screen: just the table, filling the screen, edited in place (no forms). */
  // Full screen stays on through a page reload (kept for this browser tab).
  const [full, setFull] = useState(() => startFull(FULL_KEY));
  useEffect(() => { try { if (full) sessionStorage.setItem(FULL_KEY, '1'); else sessionStorage.removeItem(FULL_KEY); } catch { /* storage unavailable */ } }, [full]);
  // A folded Budget detail section doesn't draw the table: open it, or full screen would lock the page and show nothing.
  useEffect(() => { if (full) openSection('budget.detail'); }, [full]);
  const refreshBusy = useRef(false);
  async function refresh() {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    try { await refreshing(() => run(async () => {})); } catch { /* the page shows the error */ } finally { refreshBusy.current = false; }
  }
  const fullToggle = useRef<() => void>(() => {});
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  // Where the Columns button goes in full screen (the top row).
  const [columnsSlot, setColumnsSlot] = useState<HTMLElement | null>(null);
  const [screenH, setScreenH] = useState(() => window.visualViewport?.height ?? window.innerHeight);
  const barRef = useRef<HTMLDivElement>(null);
  const [barH, setBarH] = useState(0);
  // Full screen: space above the grid itself in its box (padding and the Columns button).
  const [gridTop, setGridTop] = useState(56);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gridRef = useRef<LatticeGridInstance<TreeRow> | null>(null);
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const fileRef = useRef<HTMLInputElement>(null);
  const exportRef = useRef<() => void>(() => undefined);
  const tableRef = useRef<HTMLDivElement>(null);
  // Whatever was selected stays selected across full screen (see useKeepSelection).
  useKeepSelection(full, tableRef, { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } });
  // Budget alert levels: an account's Actual turns amber at the warning level and red at the over
  // level (actual + committed against this version's estimate), as on the cost report.
  const alertLevels = useRef(data.alerts ?? DEFAULT_BUDGET_ALERTS);
  alertLevels.current = data.alerts ?? DEFAULT_BUDGET_ALERTS;
  const parents = useRef(new Set<string>());
  parents.current = new Set(data.accounts.filter((a) => a.parent_id).map((a) => a.parent_id!));

  const setMode = (m: Mode) => {
    setModeState(m);
    try { localStorage.setItem(MODE_KEY, m); } catch { /* storage unavailable */ }
  };

  const sections = useMemo(() => [...data.sections].sort(byOrder), [data.sections]);
  const sectionName = useMemo(() => new Map(sections.map((s) => [s.id, s.name])), [sections]);
  const globals = detail.globals;
  const globalName = useMemo(() => new Map(globals.map((g) => [g.id, g.name])), [globals]);
  const gvalue = useMemo(() => new Map(globals.map((g) => [g.id, globalValue(g, data.shoot_days)])), [globals, data.shoot_days]);
  const roles = useMemo(() => [...ctx.roles].sort((a, b) => a.name.localeCompare(b.name)), [ctx.roles]);
  const roleName = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);
  /** Who on the project holds a role (from the Team page; never stored on the line). */
  const holders = useCallback((roleId: string | null | undefined) => (roleId
    ? ctx.team.filter((m) => m.role_ids.includes(roleId)).map((m) => ({ id: m.user_id, name: displayName(m.profile) }))
    : []), [ctx.team]);
  /** The person a line names, and whether they still hold its role. */
  const personOf = useCallback((personId: string | null | undefined, roleId: string | null | undefined) => {
    const m = personId ? ctx.team.find((t) => t.user_id === personId) : null;
    return m ? { id: m.user_id, name: displayName(m.profile), inRole: !!roleId && m.role_ids.includes(roleId) } : null;
  }, [ctx.team]);
  const vendorName = useMemo(() => new Map(ctx.vendors.map((v) => [v.id, v.name])), [ctx.vendors]);
  const vendorsRef = useRef(ctx.vendors);
  vendorsRef.current = ctx.vendors;
  /** Some approved purchase order is open in this project: show Committed and Remaining. */
  const hasCommitted = data.accounts.some((a) => (a.po_count ?? 0) > 0 || Number(a.committed) > 0);
  const accountById = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);
  const lineById = useMemo(() => new Map(detail.lines.map((l) => [l.id, l])), [detail.lines]);

  const open = (id: string) => { setAdding(null); setSelectedId(id); setReveal({ id, n: Date.now() }); scrollToForm(id); };
  /** The floating Add button's blank form (a line, an account or a category). */
  const [adding, setAdding] = useState<BudgetLine['kind'] | null>(null);
  const [addMenu, setAddMenu] = useState(false);
  function startAdd(kind: BudgetLine['kind']) {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setAdding(kind);
    scrollToForm('new');
  }
  // The top sheet asks to open a category here.
  useEffect(() => {
    if (!openRequest) return;
    setReveal({ id: openRequest.id, n: Date.now() });
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }, [openRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  useOpenFromLink((id) => accountById.has(id) || lineById.has(id), (id) => {
    if (lineById.has(id) && mode === 'simple') setMode('detailed');
    // A link opens the item's form, which full screen doesn't have.
    setFull(false);
    open(id);
  });

  // An expense's Account or Budget line links here (?account=<id>&line=<key>): filter the
  // table to that account and select it, or the line with that key in this version.
  const [linkParams, setLinkParams] = useSearchParams();
  const location = useLocation();
  const [gridN, setGridN] = useState(0);
  useEffect(() => {
    const acct = linkParams.get('account');
    if (!acct || !accountById.has(acct) || !gridRef.current) return;
    const key = linkParams.get('line');
    const line = key ? detail.lines.find((l) => l.line_key === key && l.account_id === acct) : undefined;
    if (line && mode === 'simple') { setMode('detailed'); return; }
    gridRef.current.setFilterModel({ __group: { type: 'set', values: [acct] } });
    const target = line?.id ?? acct;
    // From another table: the filtered table first, the row's form below it.
    if (full) setReveal({ id: target, n: Date.now() }); else { setSelectedId(target); setReveal({ id: target, n: Date.now() }); showTableFirst(() => tableRef.current); }
    setLinkParams((p) => { p.delete('account'); p.delete('line'); p.delete('full'); return p; }, { replace: true, state: location.state });
  }, [linkParams, accountById, detail.lines, mode, gridN]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo<TreeRow[]>(() => {
    const out: TreeRow[] = [];
    const used = new Map<string, number>();
    const seg = (parent: string[], label: string) => {
      const key = parent.join('\u0001') + '\u0001' + label;
      const n = used.get(key) ?? 0;
      used.set(key, n + 1);
      return [...parent, label + ZWSP.repeat(n)];
    };
    const cats = data.accounts.filter((a) => !a.parent_id).sort((a, b) => {
      const sa = sections.findIndex((s) => s.id === a.section_id);
      const sb = sections.findIndex((s) => s.id === b.section_id);
      return (sa < 0 ? 1e6 : sa) - (sb < 0 ? 1e6 : sb) || a.sort_order - b.sort_order;
    });
    const blank = { qty: null, unit: '', x: null, rate: null, global: '', phase: '', notes: '', notesRaw: '', role: '', filledBy: [] as { id: string; name: string }[], person: null, vendor: null };
    const vendorOf = (id: string | null | undefined) => (id ? { id, name: vendorName.get(id) ?? 'A vendor' } : null);
    const comKeysOf = (list: BudgetLine[], l: BudgetLine): string[] => (l.kind === 'detail' ? (Number(l.committed) && l.line_key ? [l.line_key] : [])
      : l.kind === 'group' ? list.filter((x) => x.parent_id === l.id).flatMap((x) => comKeysOf(list, x)) : []);
    const remain = (est: number | null, act: number | null, com: number | null) => (est == null ? null : est - (act ?? 0) - (com ?? 0));
    // A line's Committed: what approved POs tagged to it still have open (a group adds up its lines).
    const lineCommitted = (list: BudgetLine[], l: BudgetLine): number => (l.kind === 'detail' ? Number(l.committed) || 0
      : l.kind === 'group' ? list.filter((x) => x.parent_id === l.id).reduce((s, x) => s + lineCommitted(list, x), 0) : 0);
    // Accounts and lines carry their category's section (shown only on the category), so
    // filtering on Section keeps everything under the categories in it.
    // Lines are numbered from their account's number by position (23.1, 23.2 … 23.101), counting
    // lines inside groups too and skipping notes; numbers follow the order, so they never go stale.
    // A line's Actual: approved and paid expenses tagged to it (a group adds up its lines).
    const lineActual = (list: BudgetLine[], l: BudgetLine): number => (l.kind === 'detail' ? Number(l.spent) || 0
      : l.kind === 'group' ? list.filter((x) => x.parent_id === l.id).reduce((s, x) => s + lineActual(list, x), 0) : 0);
    // The keys of the lines whose expenses make up a line's Actual.
    const spentKeys = (list: BudgetLine[], l: BudgetLine): string[] => (l.kind === 'detail' ? (Number(l.spent) && l.line_key ? [l.line_key] : [])
      : l.kind === 'group' ? list.filter((x) => x.parent_id === l.id).flatMap((x) => spentKeys(list, x)) : []);
    const lineRows = (list: BudgetLine[], parentPath: string[], parentLine: string | null, section: string, under: string, num: { prefix: string; n: number }, accountId: string) => {
      for (const l of list.filter((x) => x.parent_id === parentLine).sort(byOrder)) {
        const path = seg(parentPath, l.description || (l.kind === 'note' ? 'Note' : l.kind === 'group' ? 'Group' : 'Line'));
        const detailLine = l.kind === 'detail';
        out.push({
          id: l.id, kind: 'line', lineKind: l.kind, path, name: l.description, section, under,
          number: l.kind !== 'note' && num.prefix ? `${num.prefix}.${++num.n}` : '',
          // With a global, the amount is the global's value (Shoot days: 3), shown but not typed.
          qty: detailLine ? (l.global_id && gvalue.has(l.global_id) ? gvalue.get(l.global_id)! : Number(l.amount)) : null, globalUnits: detailLine && !!l.global_id, unit: l.unit ?? '', x: detailLine ? Number(l.x) : null, rate: detailLine ? Number(l.rate) : null,
          global: detailLine ? (l.global_id ? globalName.get(l.global_id) ?? '' : '') : '', phase: l.phase ? PHASES.find((p) => p.value === l.phase)?.label ?? '' : '',
          ...(() => {
            const est = l.kind === 'note' ? null : totals.line.get(l.id) ?? 0;
            const act = l.kind === 'note' ? 0 : lineActual(list, l);
            const com = l.kind === 'note' ? 0 : lineCommitted(list, l);
            return {
              estimate: est, actual: act ? act : null, variance: act && est != null ? est - act : null, spent: act, lineKeys: act ? spentKeys(list, l) : undefined, spentAccount: accountId,
              committed: com || null, remaining: l.kind === 'note' ? null : remain(est, act, com), comKeys: com ? comKeysOf(list, l) : undefined,
            };
          })(),
          notes: notePlain(l.notes), notesRaw: l.notes ?? '',
          role: detailLine && l.role_id ? roleName.get(l.role_id) ?? '' : '', filledBy: detailLine ? holders(l.role_id) : [],
          person: detailLine && l.role_id ? personOf(l.person_id, l.role_id) : null,
          vendor: detailLine ? vendorOf(l.vendor_id) : null,
        });
        if (l.kind === 'group') lineRows(list, path, l.id, section, under, num, accountId);
      }
    };
    for (const c of cats) {
      const cPath = seg([], c.name);
      const cSection = c.section_id ? sectionName.get(c.section_id) ?? NO_SECTION : NO_SECTION;
      const est = totals.estimate.get(c.id) ?? 0;
      const act = totals.actual.get(c.id) ?? 0;
      const com = (Number(c.committed) || 0) + data.accounts.filter((x) => x.parent_id === c.id).reduce((s, x) => s + (Number(x.committed) || 0), 0);
      out.push({
        ...blank, id: c.id, kind: 'category', path: cPath, name: c.name, number: c.number ?? '',
        section: cSection, under: c.id,
        estimate: est, actual: act, variance: est - act, committed: com || null, remaining: remain(est, act, com), notes: notePlain(c.notes), notesRaw: c.notes ?? '',
        spent: (Number(c.spent) || 0) + data.accounts.filter((x) => x.parent_id === c.id).reduce((s, x) => s + (Number(x.spent) || 0), 0), spentAccount: c.id,
      });
      // Lines kept directly on a category (rare) show under it in Detailed.
      if (mode === 'detailed') lineRows(totals.linesOf.get(c.id) ?? [], cPath, null, cSection, c.id, { prefix: (c.number ?? '').trim(), n: 0 }, c.id);
      for (const a of data.accounts.filter((x) => x.parent_id === c.id).sort(byOrder)) {
        const aPath = seg(cPath, a.name);
        const lines = totals.linesOf.get(a.id) ?? [];
        const only = ownLine(a, lines);
        const simple = mode === 'simple' && (lines.length === 0 || !!only);
        const ae = totals.estimate.get(a.id) ?? 0;
        // What's typed on the account plus its approved and paid expenses.
        const aa = a.quick_actual == null && !a.spent ? null : (Number(a.quick_actual) || 0) + (Number(a.spent) || 0);
        out.push({
          ...blank, id: a.id, kind: 'account', path: aPath, name: a.name, number: a.number ?? '', section: cSection, under: `${c.id},${a.id}`,
          ...(simple ? { qty: only ? (only.global_id && gvalue.has(only.global_id) ? gvalue.get(only.global_id)! : Number(only.amount)) * Number(only.x) : null, globalUnits: !!only?.global_id, unit: only?.unit ?? '', rate: only ? Number(only.rate) : null, role: only?.role_id ? roleName.get(only.role_id) ?? '' : '', filledBy: holders(only?.role_id), person: only?.role_id ? personOf(only.person_id, only.role_id) : null, vendor: vendorOf(only?.vendor_id) } : {}),
          estimate: ae, actual: aa, variance: ae - (aa ?? 0), committed: Number(a.committed) || null, remaining: remain(ae, aa, Number(a.committed) || 0), notes: notePlain(a.notes), notesRaw: a.notes ?? '', simple, lineId: only?.id ?? null, spent: Number(a.spent) || 0, spentAccount: a.id,
          offLine: (aa ?? 0) - lines.filter((l) => !l.parent_id).reduce((s, l) => s + lineActual(lines, l), 0),
          lineCount: mode === 'simple' && !simple ? lines.length : undefined,
        });
        if (mode === 'detailed') lineRows(lines, aPath, null, cSection, `${c.id},${a.id}`, { prefix: (a.number ?? '').trim(), n: 0 }, a.id);
      }
    }
    return out;
  }, [data.accounts, sections, sectionName, totals, globalName, gvalue, mode, roleName, holders, personOf, vendorName]);

  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const rowsRef = useRef(rowById);
  rowsRef.current = rowById;
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const rolesRef = useRef(roles);
  rolesRef.current = roles;
  const globalsRef = useRef(globals);
  globalsRef.current = globals;
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;

  const hasMarkups = detail.markups.length > 0;
  const options = useMemo(() => {
    const detailed = mode === 'detailed';
    const money = (v: unknown) => (v == null || v === '' ? '' : fmtRef.current(Number(v)));
    const qtyEditable = (d: TreeRow) => linesEditable && ((d.kind === 'line' && d.lineKind === 'detail') || (d.kind === 'account' && !!d.simple));
    const lineOnly = (d: TreeRow) => linesEditable && d.kind === 'line' && d.lineKind === 'detail';
    // Rows that take a + (categories while the chart can change; accounts and lines while the version is unlocked).
    // Accounts and lines also offer Add expense, even in a locked version.
    const canAdd = (d: TreeRow) => (d.kind === 'category' ? canEdit : linesEditable || (canEdit && d.lineKind !== 'note'));
    // Rows that can be dragged (the chart while it can change; lines while the version is unlocked).
    const canMove = (d: TreeRow) => (d.kind === 'line' ? linesEditable : canEdit);
    const strong = ({ data: d }: { data?: TreeRow }) => (d?.kind === 'category' ? 'font-semibold' : d?.kind === 'line' ? 'text-muted' : '');
    // The totals row adds up the top-most rows the filters keep (a category, or an account or line
    // shown without its category), so nothing is counted twice.
    const sumOf = (field: 'estimate' | 'actual' | 'variance' | 'committed' | 'remaining') => (shown: TreeRow[]) => {
      const keys = new Set(shown.map((r) => r.path.join('\u0001')));
      let sum = 0;
      for (const r of shown) {
        if (r.path.some((_, i) => i > 0 && keys.has(r.path.slice(0, i).join('\u0001')))) continue;
        sum += Number(r[field] ?? 0);
      }
      return sum;
    };
    return {
      rowId: (r: TreeRow) => r.id,
      treeData: true,
      getTreePath: (r: TreeRow) => r.path,
      treeColumnHeader: 'Category, account or line',
      // The drag grip sits at the start of the name, lined up on every row.
      // Details (opens the row's form below) and + (add or delete rows) sit as icons at the right of
      // the name. Full screen has no forms, so only + shows there.
      treeCellEnd: (d: TreeRow) => `<span class="budget-row-actions">${
        canAdd(d) ? `<button type="button" class="budget-icon" data-budget-add="${gridEsc(d.id)}" title="Add or delete rows here" aria-label="Add or delete rows at ${gridEsc(d.name || 'this row')}">${PLUS_ICON}</button>` : ''}</span>`,
      treeCellStart: (d: TreeRow) => (canMove(d) ? `<button type="button" class="budget-drag" data-budget-drag="${gridEsc(d.id)}" title="Drag to move" aria-label="Drag to move ${gridEsc(d.name || 'this row')}">${DRAG_ICON}</button>` : ''),
      // The name filter is a dropdown of categories and accounts (in budget order); picking one
      // keeps everything under it.
      treeColumnFilter: {
        value: (r: TreeRow) => r.under,
        setValues: () => {
          const all = [...rowsRef.current.values()];
          return all.filter((r) => r.kind !== 'line').map((r) => ({
            key: r.id,
            label: `${r.kind === 'account' ? '\u2003' : ''}${r.number ? `${r.number} ` : ''}${r.name}`,
            count: all.filter((x) => x.under.split(',').includes(r.id)).length,
          }));
        },
      },
      totalsRow: true,
      totalsLabel: hasMarkups ? 'Total before markups' : 'Total',
      // The tree column is the row's name and edits it (a local lattice-grid option).
      treeColumnField: 'name',
      groupColumnWidth: window.innerWidth < 640 ? 250 : 300,
      groupDefaultExpanded: detailed ? -1 : 1,
      groupPanel: false,
      readOnly: !canEdit,
      toolbar: { quickFilter: true },
      searchPlaceholder: 'Search accounts',
      // The table's toolbar: Search, Simple/Detailed in the middle, then Export CSV, Import CSV,
      // Columns, Refresh and Full screen (the four-corners button goes in and out of it).
      toolbarCenter: `<div role="radiogroup" aria-label="How much detail to show" class="seg seg-sm">${(['simple', 'detailed'] as Mode[]).map((m) =>
        `<button type="button" role="radio" data-budget-mode="${m}" aria-checked="${mode === m}">${m === 'simple' ? 'Simple' : 'Detailed'}</button>`).join('')}</div>`,
      toolbarButtons: [
        { label: 'Export CSV', title: 'Export CSV: download this version as a spreadsheet', className: 'budget-fs budget-csv', html: DOWNLOAD_ICON, onClick: () => exportRef.current() },
        ...(linesEditable ? [{ label: 'Import CSV', title: 'Import CSV: add categories, accounts and lines from a spreadsheet', className: 'budget-fs budget-csv', html: UPLOAD_ICON, onClick: () => fileRef.current?.click() }] : []),
        { label: 'Refresh', title: 'Refresh: load the latest numbers, including changes other people made', className: 'budget-fs', html: REFRESH_ICON, onClick: () => void refreshRef.current() },
        { label: 'Full screen', title: 'Full screen on or off (Esc leaves it)', className: 'budget-fs', html: FULL_ICON, onClick: () => fullToggle.current() },
      ],
      statusBar: false,
      emptyMessage: 'No categories yet. Add one above.',
      columns: [
        {
          field: 'number', header: '#', width: 90, editable: (d: TreeRow) => canEdit && d.kind !== 'line', cellClass: strong,
          headerTooltip: 'Category and account numbers are typed. Lines are numbered from their account (23.1, 23.2) in order',
        },
        {
          field: 'section', header: 'Section', width: 170, hidden: !detailed, editor: 'select', editable: (d: TreeRow) => canEdit && d.kind === 'category',
          editorOptions: () => [...sectionsRef.current.map((s) => s.name), NO_SECTION],
          render: ({ value, data: d }: { value: string; data: TreeRow }) => (d.kind === 'category' ? (canEdit ? gridDropdown(gridEsc(value)) : gridEsc(value)) : ''),
        },
        {
          field: 'qty', header: detailed ? 'Amount' : 'Units', type: 'number', width: 95, parse: parseCell, inputMode: 'text', editable: (d: TreeRow) => qtyEditable(d) && !d.globalUnits,
          format: (v: unknown) => (v == null ? '' : plainNumber(Number(v))),
          cellClass: ({ data: d }: { data?: TreeRow }) => (d?.globalUnits ? 'budget-from-global' : ''),
          headerTooltip: detailed ? 'How many (days, weeks…). With a Global picked, it\'s the global\'s value' : 'How many (days, weeks…)',
          // Simple: an account with several lines says so, and opens them in Detailed.
          render: ({ value, data: d }: { value: unknown; data: TreeRow }) => (d.lineCount
            ? `<button type="button" class="budget-lines-chip" data-budget-lines="${gridEsc(d.id)}" title="Show its lines in Detailed">${d.lineCount} line${d.lineCount === 1 ? '' : 's'} ›</button>`
            : value == null ? '' : gridEsc(plainNumber(Number(value)))),
        },
        { field: 'unit', header: 'Unit type', width: 105, hidden: !detailed, editable: qtyEditable },
        ...(detailed ? [
          { field: 'x', header: 'X', type: 'number', width: 70, parse: parseCell, inputMode: 'text', editable: lineOnly, headerTooltip: 'Times: a multiplier on top of the amount, e.g. 2 cameras. Usually 1', format: (v: unknown) => (v == null ? '' : plainNumber(Number(v))) },
        ] : []),
        { field: 'rate', header: 'Rate', type: 'number', width: 120, parse: parseCell, inputMode: 'text', editable: qtyEditable, format: money },
        ...(detailed ? [
          {
            field: 'global', header: 'Global', width: 140, editor: 'select', editable: lineOnly,
            editorOptions: () => [NO_GLOBAL, ...globalsRef.current.map((g) => g.name)],
            render: ({ value, data: d }: { value: string; data: TreeRow }) => (d.kind === 'line' && d.lineKind === 'detail' ? (linesEditable ? gridDropdown(value ? gridEsc(value) : '<span class="text-muted">None</span>') : gridEsc(value)) : ''),
          },
          {
            field: 'phase', header: 'Phase', width: 130, editor: 'select', editable: (d: TreeRow) => linesEditable && d.kind === 'line' && d.lineKind !== 'note',
            editorOptions: [NO_PHASE, ...PHASES.map((p) => p.label)],
            render: ({ value, data: d }: { value: string; data: TreeRow }) => (d.kind === 'line' && d.lineKind !== 'note' ? (linesEditable ? gridDropdown(value ? gridEsc(value) : '<span class="text-muted">None</span>') : gridEsc(value)) : ''),
          },
        ] : []),
        {
          // The role a line pays for (1st Assistant Director…); Filled by reads the Team page.
          field: 'role', header: 'Role', width: 190, hidden: !detailed, editor: 'select', editable: qtyEditable,
          editorOptions: () => [NO_ROLE, ...rolesRef.current.map((r) => r.name)],
          render: ({ value, data: d }: { value: string; data: TreeRow }) => (d.kind === 'line' && d.lineKind === 'detail') || (d.kind === 'account' && d.simple)
            ? (linesEditable ? gridDropdown(value ? gridEsc(value) : '<span class="text-muted">None</span>') : gridEsc(value)) : '',
        },
        {
          // Who holds the role (from the Team page). With more than one, pick who this line pays.
          field: 'filled', header: 'Filled by', width: 190, hidden: !detailed, filter: 'set', filterSplit: ',', editor: 'select',
          editable: (d: TreeRow) => qtyEditable(d) && !!d.role && (d.filledBy.length > 1 || (!!d.person && !d.person.inRole)),
          editorOptions: (d: TreeRow) => [ANYONE, ...d.filledBy.map((p) => p.name), ...(d.person && !d.person.inRole ? [d.person.name] : [])],
          getValue: (d: TreeRow) => (!d.role ? '' : d.person ? d.person.name : d.filledBy.map((p) => p.name).join(', ') || 'Unfilled'),
          render: ({ data: d }: { data: TreeRow }) => {
            if (!d.role) return '';
            const link = (p: { id: string; name: string }) => ({ to: itemPath.teamMember(projectId, p.id), title: `Open ${p.name} on the Team page` });
            const pickable = qtyEditable(d) && (d.filledBy.length > 1 || (!!d.person && !d.person.inRole));
            if (d.person) {
              const text = gridEsc(d.person.name) + (d.person.inRole ? '' : ' <span class="budget-over">(no longer in role)</span>');
              return pickable ? gridDropdown(text, link(d.person)) : gridLinkList([{ text: d.person.name, ...link(d.person) }]);
            }
            if (!d.filledBy.length) return '<span class="text-muted">Unfilled</span>';
            if (pickable) return gridDropdown(`<span class="text-muted">Anyone:</span> ${gridEsc(d.filledBy.map((p) => p.name).join(', '))}`);
            return gridLinkList(d.filledBy.map((p) => ({ text: p.name, ...link(p) })));
          },
          headerTooltip: 'Who on the Team page holds the line\'s role; pick one when more than one does',
        },
        {
          // A vendor the line pays (a rental house, a caterer), instead of someone in a role.
          field: 'vendor', header: 'Vendor', width: 180, hidden: !detailed,
          getValue: (d: TreeRow) => d.vendor?.name ?? '',
          pickMany: {
            single: true, editable: qtyEditable,
            choices: () => [{ id: '', name: 'None' }, ...vendorsRef.current.map((v) => ({ id: v.id, name: v.name }))],
            selected: (d: TreeRow) => [d.vendor?.id ?? ''],
          },
          render: ({ data: d }: { data: TreeRow }) => {
            if (!((d.kind === 'line' && d.lineKind === 'detail') || (d.kind === 'account' && d.simple))) return '';
            const to = d.vendor ? { to: itemPath.vendor(companyId, d.vendor.id), title: `Open ${d.vendor.name} on the Vendors page` } : undefined;
            if (qtyEditable(d)) return gridDropdown(d.vendor ? gridEsc(d.vendor.name) : '<span class="text-muted">None</span>', to);
            return d.vendor && to ? gridLinkHtml(d.vendor.name, to.to, to.title) : '';
          },
          headerTooltip: 'The vendor the line pays, if it isn\'t someone on the team. Add expense fills it in as Paid to',
        },
        { field: 'estimate', header: 'Estimate', type: 'number', width: 130, format: money, cellClass: strong, totalValue: sumOf('estimate') },
        {
          field: 'actual', header: 'Actual', type: 'number', width: 130, parse: parseCell, inputMode: 'text', format: money, totalValue: sumOf('actual'),
          // Typed straight in, until expenses are approved on the Spending page (then they add up there).
          editable: (d: TreeRow) => canEdit && d?.kind === 'account' && !d.spent,
          cellClass: ({ data: d }: { data?: TreeRow }) => {
            if (!d?.id || !(d.kind === 'account' || (d.kind === 'category' && !parents.current.has(d.id)))) return '';
            const l = spendLevel(d.estimate ?? 0, d.actual ?? 0, d.committed ?? 0, alertLevels.current);
            return l === 'over' ? 'budget-over' : l === 'warn' ? 'budget-warn' : '';
          },
          // With expenses in it, the Actual links to them on the Spending page.
          render: ({ value, data: d }: { value: unknown; data?: TreeRow }) => {
            const text = value == null || value === '' ? '' : money(Number(value));
            // Amounts without expenses keep the arrow's room, so the column's amounts line up.
            if (!d?.id || !d.spent || !d.spentAccount) return text ? `<span class="cell-link cell-link-end"><span class="cell-dd-value">${gridEsc(text)}</span><span class="cell-open" aria-hidden="true"></span></span>` : '';
            const name = `${d.number ? `${d.number} ` : ''}${d.name}`.trim();
            return gridOpenHtml(gridEsc(text), { to: itemPath.actual(projectId, d.spentAccount, name, d.kind === 'line' ? d.lineKeys : undefined, full), title: `See the expenses in ${name} on the Spending page` }, true);
          },
          tooltip: (_v: unknown, d?: TreeRow) => {
            if (!d?.spent) return '';
            if (d.kind === 'line') return `${money(d.spent)} of approved and paid expenses tagged to this line. Tap the arrow to see them on the Spending page.`;
            const off = d.offLine && d.offLine !== d.actual && Math.abs(d.offLine) >= 0.005 ? ` ${money(d.offLine)} of it isn't on a line.` : '';
            return `Includes ${money(d.spent)} of approved and paid expenses. Tap the arrow to see them on the Spending page.${off}`;
          },
          headerTooltip: 'What\'s been spent so far: typed on each account, plus approved and paid expenses. Amber when actual and committed reach the budget alerts\' warning level (80% unless changed), red at the over level',
        },
        {
          field: 'variance', header: 'Variance', type: 'number', width: 130, hidden: !detailed && hasCommitted, format: money, totalValue: sumOf('variance'),
          cellClass: ({ value }: { value: unknown }) => (Number(value) < 0 ? 'budget-over' : ''),
          headerTooltip: 'Estimate minus actual. Red means over budget',
        },
        ...(hasCommitted ? [
          {
            field: 'committed', header: 'Committed', type: 'number', width: 130, format: money, totalValue: sumOf('committed'),
            // Links to the purchase orders that make it up on the Spending page (filtered to them).
            render: ({ value, data: d }: { value: unknown; data?: TreeRow }) => {
              const text = value == null || value === '' ? '' : money(Number(value));
              if (!d?.id || !text || !d.spentAccount) return text ? `<span class="cell-link cell-link-end"><span class="cell-dd-value">${gridEsc(text)}</span><span class="cell-open" aria-hidden="true"></span></span>` : '';
              const name = `${d.number ? `${d.number} ` : ''}${d.name}`.trim();
              return gridOpenHtml(gridEsc(text), { to: itemPath.committed(projectId, d.spentAccount, name, d.kind === 'line' ? d.comKeys : undefined, full), title: `See the purchase orders in ${name} on the Spending page` }, true);
            },
            headerTooltip: 'What approved purchase orders still have open: promised, not billed yet. Tap the arrow to see them',
          },
          {
            field: 'remaining', header: 'Remaining', type: 'number', width: 130, format: money, totalValue: sumOf('remaining'),
            cellClass: ({ value }: { value: unknown }) => (Number(value) < 0 ? 'budget-over' : ''),
            headerTooltip: 'Estimate minus actual and committed: what\'s still free to spend. Red means over',
          },
        ] : []),
        {
          // How much of the estimate is spent or promised, as a bar (amber at the warning level, red when over).
          id: 'used', header: 'Used', width: 150, sortable: false, filter: false,
          getValue: (d: TreeRow) => (d && d.kind !== 'line' && (d.estimate ?? 0) > 0 ? ((d.actual ?? 0) + (d.committed ?? 0)) / (d.estimate ?? 1) : null),
          render: ({ data: d }: { data?: TreeRow }) => {
            if (!d?.id || d.kind === 'line') return '';
            const est = d.estimate ?? 0, used = (d.actual ?? 0) + (d.committed ?? 0);
            if (est <= 0 && used <= 0) return '';
            const pct = est > 0 ? Math.round((used / est) * 100) : 100;
            const l = spendLevel(est, d.actual ?? 0, d.committed ?? 0, alertLevels.current);
            return `<span class="used-cell ${l ?? ''}"><span class="track"><i style="width:${Math.min(100, pct)}%"></i></span><b>${pct}%</b></span>`;
          },
          headerTooltip: 'Actual and committed as a share of the estimate. Amber at the budget alerts\' warning level, red when over',
        },
        {
          field: 'notes', header: 'Notes', width: 220, hidden: !detailed, editor: 'textarea', editable: (d: TreeRow) => (d.kind === 'line' ? linesEditable : canEdit),
          render: ({ data: d }: { data: TreeRow }) => gridNoteHtml(d.notesRaw, projectId),
        },
      ],
    };
  }, [full, mode, canEdit, linesEditable, hasMarkups, hasCommitted]);

  /** Changes the one line behind an account's Units / Rate in Simple mode, adding it when there's none. */
  async function simpleLine(row: TreeRow, patch: BudgetLineInput) {
    if (row.lineId) return api.updateBudgetLine(row.lineId, patch);
    const a = accountById.get(row.id)!;
    return api.createBudgetLine(detail.version.id, { account_id: a.id, kind: 'detail', description: a.name, amount: 1, x: 1, rate: 0, ...patch, sort_order: 1 });
  }

  async function onCellChanged(e: { data: TreeRow; column: string; newValue: unknown }) {
    const row = rowsRef.current.get(e.data.id) ?? e.data;
    const v = e.newValue == null ? '' : String(e.newValue).trim();
    const isLine = row.kind === 'line';
    if ((isLine && !linesEditable) || !canEdit) { await ctx.reload(); return; }
    const numOr = (fallback: number | null) => parseMoney(v) ?? fallback;
    switch (e.column) {
      case '__group': case 'name':
        if (!v) { await ctx.reload(); return; }
        await run(async () => {
          if (isLine) return api.updateBudgetLine(row.id, { description: v });
          await api.updateBudgetAccount(row.id, { name: v });
          // The account's own line keeps its name, so it stays the account's own figure.
          if (row.lineId) await api.updateBudgetLine(row.lineId, { description: v });
        });
        return;
      case 'number':
        await run(() => api.updateBudgetAccount(row.id, { number: v || null }));
        return;
      case 'section':
        await run(() => api.updateBudgetAccount(row.id, { section_id: v === NO_SECTION ? null : sections.find((s) => s.name === v)?.id ?? null }));
        return;
      case 'notes':
        {
          // Keeps the @ mentions the plain text still names.
          const notes = relinkMentions(v, row.notesRaw, mentionRef.current) || null;
          await run(() => (isLine ? api.updateBudgetLine(row.id, { notes }) : api.updateBudgetAccount(row.id, { notes })));
        }
        return;
      case 'actual':
        await run(() => api.updateBudgetAccount(row.id, { quick_actual: parseMoney(v) }));
        return;
      case 'qty': {
        const n = numOr(0) ?? 0;
        // Simple mode's Units is amount × X, so it's stored as the amount with X = 1.
        await run(() => (isLine ? api.updateBudgetLine(row.id, { amount: n }) : simpleLine(row, { amount: n, x: 1 })));
        return;
      }
      case 'x': await run(() => api.updateBudgetLine(row.id, { x: numOr(1) ?? 1 })); return;
      case 'rate': {
        const n = numOr(0) ?? 0;
        await run(() => (isLine ? api.updateBudgetLine(row.id, { rate: n }) : simpleLine(row, { rate: n })));
        return;
      }
      case 'unit':
        await run(() => (isLine ? api.updateBudgetLine(row.id, { unit: v || null }) : simpleLine(row, { unit: v || null })));
        return;
      case 'global':
        await run(() => api.updateBudgetLine(row.id, { global_id: v === NO_GLOBAL || !v ? null : globals.find((g) => g.name === v)?.id ?? null }));
        return;
      case 'role': {
        const role_id = v === NO_ROLE || !v ? null : roles.find((r) => r.name === v)?.id ?? null;
        // A new role means a new set of people, so any pick goes.
        await run(() => (isLine ? api.updateBudgetLine(row.id, { role_id, person_id: null }) : simpleLine(row, { role_id, person_id: null })));
        return;
      }
      case 'filled': {
        const pick = v === ANYONE || !v ? null : [...row.filledBy, ...(row.person ? [row.person] : [])].find((p) => p.name === v) ?? null;
        await run(() => (isLine ? api.updateBudgetLine(row.id, { person_id: pick?.id ?? null }) : simpleLine(row, { person_id: pick?.id ?? null })));
        return;
      }
      case 'vendor': {
        // A vendor replaces any person picked (the database clears it too).
        const patch: BudgetLineInput = { vendor_id: v || null, ...(v ? { person_id: null } : {}) };
        await run(() => (isLine ? api.updateBudgetLine(row.id, patch) : simpleLine(row, patch)));
        return;
      }
      case 'phase':
        await run(() => api.updateBudgetLine(row.id, { phase: v === NO_PHASE || !v ? null : (PHASES.find((p) => p.label === v)?.value ?? null) as BudgetPhase | null }));
        return;
      default:
        await ctx.reload();
    }
  }

  // Tapping a row opens its form below (and closing the form goes back to the table).
  function openDetails(id: string) {
    if (id === selectedId) { scrollToForm(id); return; }
    if (confirmDiscard()) open(id);
  }
  function onDetailsDown(e: React.MouseEvent<HTMLDivElement>) {
    const many = (e.target as HTMLElement).closest<HTMLElement>('[data-budget-lines]');
    if (many && e.button === 0) {
      e.preventDefault();
      e.stopPropagation();
      showLines(many.dataset.budgetLines!);
      return;
    }
    const add = (e.target as HTMLElement).closest<HTMLElement>('[data-budget-add]');
    if (add && e.button === 0) {
      e.preventDefault();
      e.stopPropagation();
      setMenu({ id: add.dataset.budgetAdd!, rect: add.getBoundingClientRect() });
      return;
    }
  }
  /** Simple: show an account's lines by switching to Detailed, with the account in view. */
  function showLines(id: string) {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setMode('detailed');
    setTimeout(() => setReveal({ id, n: Date.now() }), 60);
  }

  // ---- Dragging rows --------------------------------------------------------------------
  // A row's grip moves it among rows of its kind: a category among categories (taking the
  // section of the one it lands by), an account to any category, a line to any account.
  const [drag, setDrag] = useState<{ name: string; x: number; y: number; text: string | null; mark: { top: number; left: number; width: number; height: number } | null } | null>(null);
  type Plan = { text: string; edge: 'before' | 'after' | 'into'; apply: () => Promise<unknown>; renumber?: { id: string; name: string; from: string; to: string } };
  /** After an account moves to another category: offer the number that fits there. */
  const [renumber, setRenumber] = useState<{ id: string; name: string; from: string; to: string } | null>(null);
  /** New sort orders for siblings with `id` placed at `at`: only the ones that change. */
  function order<T extends { id: string; sort_order: number }>(sibs: T[], id: string, at: number) {
    const ids = sibs.map((x) => x.id);
    ids.splice(at, 0, id);
    const was = new Map(sibs.map((x) => [x.id, x.sort_order]));
    return ids.map((x, i) => ({ id: x, sort_order: i + 1 })).filter((x) => x.id === id || was.get(x.id) !== x.sort_order);
  }
  function planDrop(d: TreeRow, t: TreeRow, after: boolean): Plan | null {
    if (t.id === d.id) return null;
    const [catId, acctId] = t.under.split(',');
    if (d.kind === 'category') {
      const x = accountById.get(catId);
      const me = accountById.get(d.id);
      if (!x || !me || x.id === me.id) return null;
      const before = t.kind === 'category' && !after;
      const sibs = data.accounts.filter((a) => !a.parent_id && a.section_id === x.section_id && a.id !== me.id).sort(byOrder);
      const at = sibs.findIndex((a) => a.id === x.id) + (before ? 0 : 1);
      const ups = order(sibs, me.id, at);
      return {
        text: `${before ? 'Before' : 'After'} ${x.name}`, edge: before ? 'before' : 'after',
        apply: () => Promise.all(ups.map((u) => api.updateBudgetAccount(u.id, { sort_order: u.sort_order, ...(u.id === me.id && me.section_id !== x.section_id ? { section_id: x.section_id } : {}) }))),
      };
    }
    if (d.kind === 'account') {
      const me = accountById.get(d.id);
      if (!me) return null;
      let parent: string, at: number, text: string, edge: Plan['edge'];
      if (t.kind === 'account' || (t.kind === 'line' && acctId)) {
        const x = accountById.get(t.kind === 'account' ? t.id : acctId);
        if (!x || !x.parent_id || x.id === me.id) return null;
        const before = t.kind === 'account' && !after;
        parent = x.parent_id;
        const sibs = data.accounts.filter((a) => a.parent_id === parent && a.id !== me.id).sort(byOrder);
        at = sibs.findIndex((a) => a.id === x.id) + (before ? 0 : 1);
        text = `${before ? 'Before' : 'After'} ${x.name}`;
        edge = before ? 'before' : 'after';
      } else {
        const c = accountById.get(catId);
        if (!c) return null;
        parent = c.id; at = 0; text = `First in ${c.name}`; edge = 'into';
      }
      const sibs = data.accounts.filter((a) => a.parent_id === parent && a.id !== me.id).sort(byOrder);
      const ups = order(sibs, me.id, at);
      const to = me.parent_id !== parent ? suggestNumber(accountById.get(parent)?.number ?? null, sibs.map((a) => a.number ?? ''), new Set(data.accounts.map((a) => a.number ?? '').filter(Boolean))) : null;
      const renumberOffer = to && to !== (me.number ?? '') ? { id: me.id, name: me.name, from: me.number ?? '', to } : undefined;
      return { text, edge, renumber: renumberOffer, apply: () => Promise.all(ups.map((u) => api.updateBudgetAccount(u.id, { sort_order: u.sort_order, ...(u.id === me.id && me.parent_id !== parent ? { parent_id: parent } : {}) }))) };
    }
    const me = lineById.get(d.id);
    if (!me) return null;
    let account: string, parent: string | null, at: number, text: string, edge: Plan['edge'];
    if (t.kind === 'line') {
      const x = lineById.get(t.id);
      if (!x) return null;
      // Not into itself (a group's own lines).
      for (let p = x.parent_id; p; p = lineById.get(p)?.parent_id ?? null) if (p === me.id) return null;
      account = x.account_id; parent = x.parent_id;
      const sibs = detail.lines.filter((l) => l.account_id === account && l.parent_id === parent && l.id !== me.id).sort(byOrder);
      at = sibs.findIndex((l) => l.id === x.id) + (after ? 1 : 0);
      text = `${after ? 'After' : 'Before'} ${x.description || 'the line'}`;
      edge = after ? 'after' : 'before';
    } else if (t.kind === 'account') {
      account = t.id; parent = null; at = 0; text = `First in ${t.name}`; edge = 'into';
    } else return null;
    const sibs = detail.lines.filter((l) => l.account_id === account && l.parent_id === parent && l.id !== me.id).sort(byOrder);
    const ups = order(sibs, me.id, at);
    return {
      text, edge,
      apply: () => Promise.all(ups.map((u) => api.updateBudgetLine(u.id, { sort_order: u.sort_order, ...(u.id === me.id && (me.account_id !== account || me.parent_id !== parent) ? { account_id: account, parent_id: parent } : {}) }))),
    };
  }
  function onDragDown(e: React.PointerEvent) {
    const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-budget-drag]');
    if (!handle || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const d = rowsRef.current.get(handle.dataset.budgetDrag!);
    const g = gridRef.current as unknown as { sorts?: unknown[]; display?: { node?: { data?: TreeRow } }[] } | null;
    if (!d) return;
    if (g?.sorts?.length) { setNotice('Clear the sort (tap the column heading) to drag rows into place.'); return; }
    const viewport = tableRef.current?.querySelector<HTMLElement>('.lg-viewport');
    let plan: Plan | null = null;
    let last = { x: e.clientX, y: e.clientY };
    let started = false;
    const at = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.lg-body .lg-row');
      const t = el ? g?.display?.[Number(el.dataset.r)]?.node?.data : undefined;
      if (!el || !t) { plan = null; return null; }
      const r = el.getBoundingClientRect();
      plan = planDrop(d, t, y > r.top + r.height / 2);
      const v = viewport?.getBoundingClientRect() ?? r;
      if (!plan) return null;
      return plan.edge === 'into' ? { top: r.top, left: v.left, width: v.width, height: r.height }
        : { top: (plan.edge === 'before' ? r.top : r.bottom) - 2, left: v.left, width: v.width, height: 4 };
    };
    const show = () => {
      const mark = at(last.x, last.y);
      setDrag({ name: d.name || 'row', x: last.x, y: last.y, text: plan?.text ?? null, mark });
    };
    const move = (ev: PointerEvent) => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!started && Math.abs(ev.clientY - e.clientY) < 4 && Math.abs(ev.clientX - e.clientX) < 4) return;
      started = true;
      ev.preventDefault();
      show();
    };
    // Near the top or bottom of the table, scroll it.
    const timer = window.setInterval(() => {
      if (!started || !viewport) return;
      const r = viewport.getBoundingClientRect();
      const dy = last.y < r.top + 90 ? -12 : last.y > r.bottom - 60 ? 12 : 0;
      if (dy) { viewport.scrollTop += dy; show(); }
    }, 30);
    const end = (drop: boolean) => {
      window.clearInterval(timer);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      setDrag(null);
      const p = plan;
      if (drop && started && p) {
        setRenumber(null);
        void run(p.apply).then((ok) => {
          if (!ok) return;
          if (p.renumber) setRenumber(p.renumber);
          setTimeout(() => setReveal({ id: d.id, n: Date.now() }), 60);
        });
      }
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
  }

  // ---- Full screen -----------------------------------------------------------------------
  useEffect(() => {
    if (!full) return;
    const vv = window.visualViewport;
    const size = () => setScreenH(vv?.height ?? window.innerHeight);
    size();
    const key = (e: KeyboardEvent) => {
      // Escape first ends a cell edit or closes a list; only then full screen.
      if (e.key === 'Escape' && !document.querySelector('.lg-editor, .lg-popup, .tag-menu')) setFull(false);
    };
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (vv ?? window).addEventListener('resize', size);
    document.addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = was;
      (vv ?? window).removeEventListener('resize', size);
      document.removeEventListener('keydown', key);
    };
  }, [full]);
  useLayoutEffect(() => {
    if (!full) return;
    setBarH(barRef.current?.offsetHeight ?? 0);
    const box = tableRef.current, grid = box?.querySelector('.lg-root');
    if (box && grid) setGridTop(Math.round(grid.getBoundingClientRect().top - box.getBoundingClientRect().top));
  }, [full, screenH, error, notice, renumber]);
  function enterFull() {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setAdding(null);
    setFull(true);
  }
  function exitFull() {
    setFull(false);
    setTimeout(() => tableRef.current?.scrollIntoView({ block: 'start' }), 50);
  }

  fullToggle.current = () => (full ? exitFull() : enterFull());
  refreshRef.current = refresh;
  function pickMode(m: Mode) {
    if (m !== mode && confirmDiscard()) { setSelectedId(null); setMode(m); }
  }

  function closeDetails() {
    if (!confirmDiscard()) return;
    const id = selectedId;
    setSelectedId(null);
    // Back to the row in the table.
    if (id) setReveal({ id, n: Date.now() });
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  }

  // ---- Adding --------------------------------------------------------------------------
  /**
   * Adding from the table (the + on a row) highlights the new row and starts typing its
   * name there; adding from a form opens the new item's form.
   */
  type Where = 'table' | 'form';
  const [typeIn, setTypeIn] = useState<{ id: string; n: number } | null>(null);
  const after = (id: string, where: Where) => {
    if (where === 'form') { open(id); return; }
    setSelectedId(null);
    setReveal({ id, n: Date.now() });
    setTypeIn({ id, n: Date.now() });
  };
  // Start typing the new row's name once it's in the table. `display`, `visible` and
  // `startEdit` are lattice-grid internals.
  useEffect(() => {
    if (!typeIn || !rowById.has(typeIn.id)) return;
    const t = setTimeout(() => {
      const g = gridRef.current as unknown as { display?: { node?: { data?: TreeRow } }[]; visible?: { special?: string }[]; startEdit?: (r: number, c: number) => boolean } | null;
      const r = g?.display?.findIndex((e) => e.node?.data?.id === typeIn.id) ?? -1;
      const c = g?.visible?.findIndex((col) => col.special === 'group') ?? -1;
      if (r >= 0 && c >= 0) g?.startEdit?.(r, c);
      setTypeIn(null);
    }, 120);
    return () => clearTimeout(t);
  }, [typeIn, rowById]);

  async function addAccount(cat: BudgetAccount, where: Where = 'form') {
    if (!confirmDiscard()) return;
    const order = Math.max(0, ...data.accounts.filter((a) => a.parent_id === cat.id).map((a) => a.sort_order)) + 1;
    let id = '';
    if (await run(async () => { id = (await api.createBudgetAccount(projectId, { name: 'New account', parent_id: cat.id, sort_order: order })).id; },
      where === 'form' ? `Added an account to ${cat.name}. Name it below.` : `Added an account to ${cat.name}. Type its name.`)) after(id, where);
  }

  async function addLine(accountId: string, kind: BudgetLine['kind'], parentLine: string | null = null, where: Where = 'form') {
    if (!confirmDiscard()) return;
    const siblings = (totals.linesOf.get(accountId) ?? []).filter((l) => l.parent_id === parentLine);
    const order = Math.max(0, ...siblings.map((l) => l.sort_order)) + 1;
    const description = kind === 'note' ? 'Note' : kind === 'group' ? 'New group' : 'New line';
    let id = '';
    if (await run(async () => {
      id = (await api.createBudgetLine(detail.version.id, { account_id: accountId, parent_id: parentLine, kind, description, amount: 1, x: 1, rate: 0, sort_order: order })).id;
    }, `Added a ${kind === 'detail' ? 'line' : kind}. ${where === 'form' ? 'Fill it in below.' : 'Type its description, then fill in the row.'}`)) {
      if (mode === 'simple') setMode('detailed');
      after(id, where);
    }
  }

  // ---- The + menu on each row ------------------------------------------------------------
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null);
  type MenuItem = { label: string; go?: () => void; to?: string; sub?: string; danger?: boolean; note?: string };
  /**
   * Add expense on an account or line: the Spending page's Add expense form, filled in from
   * the row (account, the line it pays for, its name, who it pays) with what's left on it.
   */
  const expenseItem = (row: TreeRow): MenuItem[] => {
    if (row.kind === 'category' || row.lineKind === 'note') return [];
    const line = row.kind === 'line' ? lineById.get(row.id) : row.lineId ? lineById.get(row.lineId) : undefined;
    const account = row.kind === 'line' ? line?.account_id : row.id;
    if (!account) return [];
    const key = line?.kind === 'detail' ? line.line_key ?? null : null;
    const who = row.person?.id ?? (row.filledBy.length === 1 ? row.filledBy[0].id : null);
    // Paid to: the line's vendor, else the person in its role.
    const paidTo = row.vendor ? `v:${row.vendor.id}` : who ? `p:${who}` : null;
    const name = `${row.number ? `${row.number} ` : ''}${row.name || (row.kind === 'line' ? 'a line' : 'an account')}`;
    return [{
      label: 'Expense', sub: full ? 'A new row on the Spending page, filled in from this one' : 'On the Spending page, filled in from this row',
      to: itemPath.newExpense(projectId, {
        account, line: key, description: row.name || accountById.get(account)?.name || '', paidTo,
        left: row.estimate != null ? row.estimate - (row.kind === 'line' ? row.spent ?? 0 : row.actual ?? 0) - (row.committed ?? 0) : null, name,
      }, full),
    }];
  };
  const delAccount = (a: BudgetAccount): MenuItem => {
    const block = deleteBlock(a, data.accounts);
    return { label: `Delete this ${a.parent_id ? 'account' : 'category'}`, go: () => removeAccount(a), danger: true, note: block ?? undefined };
  };
  const menuItems = (row: TreeRow): MenuItem[] => {
    if (!canEdit) return [];
    if (row.kind === 'category') {
      const cat = accountById.get(row.id)!;
      return [{ label: 'Account in this category', go: () => addAccount(cat, 'table') }, delAccount(cat)];
    }
    if (row.kind === 'account') {
      const acc = accountById.get(row.id)!;
      return [
        ...(linesEditable ? [
          { label: 'Line', go: () => addLine(row.id, 'detail', null, 'table') },
          { label: 'Group of lines', go: () => addLine(row.id, 'group', null, 'table') },
          { label: 'Note', go: () => addLine(row.id, 'note', null, 'table') },
        ] : []),
        ...expenseItem(row),
        delAccount(acc),
      ];
    }
    if (!linesEditable) return expenseItem(row);
    const line = lineById.get(row.id);
    if (!line) return [];
    const del = { label: `Delete this ${line.kind === 'detail' ? 'line' : line.kind}`, go: () => removeLine(line), danger: true };
    if (line.kind === 'group') {
      return [
        { label: 'Line in this group', go: () => addLine(line.account_id, 'detail', line.id, 'table') },
        { label: 'Note in this group', go: () => addLine(line.account_id, 'note', line.id, 'table') },
        ...expenseItem(row),
        del,
      ];
    }
    return [
      { label: 'Line', go: () => addLine(line.account_id, 'detail', line.parent_id, 'table') },
      { label: 'Note', go: () => addLine(line.account_id, 'note', line.parent_id, 'table') },
      ...(line.parent_id ? [] : [{ label: 'Group of lines', go: () => addLine(line.account_id, 'group', null, 'table') }]),
      ...expenseItem(row),
      del,
    ];
  }
  // Deleting from the + menu, so the table (and full screen) needs no form to delete.
  async function removeAccount(a: BudgetAccount) {
    const kids = data.accounts.filter((x) => x.parent_id === a.id).length;
    const what = a.parent_id ? `Delete the ${a.name} account?` : `Delete the ${a.name} category${kids ? ` and its ${kids} account${kids === 1 ? '' : 's'}` : ''}?`;
    if (!window.confirm(what)) return;
    if (await run(() => api.deleteBudgetAccount(a.id), `Deleted ${a.name}.`) && selectedId === a.id) setSelectedId(null);
  }
  async function removeLine(l: BudgetLine) {
    const inside = l.kind === 'group' ? detail.lines.filter((x) => x.parent_id === l.id).length : 0;
    const name = l.description || (l.kind === 'detail' ? 'this line' : `this ${l.kind}`);
    if (!window.confirm(`Delete ${name}${inside ? ` and the ${inside} line${inside === 1 ? '' : 's'} in it` : ''}?`)) return;
    if (await run(() => api.deleteBudgetLine(l.id), `Deleted ${l.description || l.kind}.`) && selectedId === l.id) setSelectedId(null);
  }

  // ---- CSV -------------------------------------------------------------------------------
  exportRef.current = exportCsv;
  function exportCsv() {
    const csv = toCsv(budgetCsvRows({ sections, accounts: data.accounts, lines: detail.lines, totals, globalName: (id) => (id ? globalName.get(id) ?? '' : '') }));
    const safe = (s: string) => s.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, ' ') || 'Budget';
    downloadText(`${safe(detail.version.name)}.csv`, csv);
  }
  async function importCsv(file: File) {
    setError(null);
    setNotice(null);
    const parsed = readBudgetCsv(await file.text());
    if (parsed.problem) { setError(parsed.problem); return; }
    if (!parsed.rows.length) { setError('That file has no budget rows to import.'); return; }
    if (!window.confirm(`Import ${parsed.rows.length} row${parsed.rows.length === 1 ? '' : 's'} into ${detail.version.name}? Categories and accounts it doesn't have yet are added; each row with an amount adds a line.`)) return;
    let result = { categories: 0, accounts: 0, lines: 0 };
    await run(async () => { result = await api.importBudget(detail.version.id, parsed.rows); },
      `Imported ${result.lines} line${result.lines === 1 ? '' : 's'}: ${result.categories} new categor${result.categories === 1 ? 'y' : 'ies'}, ${result.accounts} new account${result.accounts === 1 ? '' : 's'}${parsed.skipped ? `, skipped ${parsed.skipped} total or blank rows` : ''}.`);
    // run() shows the notice before result is known; show the real counts.
    setNotice(`Imported ${result.lines} line${result.lines === 1 ? '' : 's'}: ${result.categories} new categor${result.categories === 1 ? 'y' : 'ies'}, ${result.accounts} new account${result.accounts === 1 ? '' : 's'}${parsed.skipped ? `; skipped ${parsed.skipped} total or blank rows` : ''}.`);
  }

  const selected = selectedId ? rowById.get(selectedId) ?? null : null;
  // The page's summary line: the version, then its size and when alerts go off.
  const v = detail.version, lv = alertLevels.current;
  const counts = [
    `${v.name}${v.is_baseline ? ' (baseline)' : ''}${v.locked ? ' · locked' : ''}`,
    `${data.accounts.filter((a) => !a.parent_id).length} categories, ${data.accounts.filter((a) => a.parent_id).length} accounts`,
    lv.warn != null ? `alerts at ${lv.warn}% and ${lv.over}%` : `alerts at ${lv.over}%`,
  ].join(' · ');

  return (
    <Section id="budget.detail" title="Budget" summary={counts} bodyClassName="flex flex-col gap-2"
      actions={linesEditable && <button type="button" className="btn gap-2 !w-auto" data-fab="Add to budget" onClick={() => setAddMenu(true)}><Icon name="add" size={18} />Add to budget</button>}>
      {addMenu && <AddDialog title="Add to the budget" hint="Pick what to add; its form opens, ready to fill in." onClose={() => setAddMenu(false)} items={[
        { key: 'detail', label: 'Add line', sub: 'Amount × X × Rate in an account', icon: 'request_quote', go: () => startAdd('detail') },
        { key: 'group', label: 'Add group', sub: 'A group of lines in an account, such as a camera package', icon: 'table_rows', go: () => startAdd('group') },
        { key: 'note', label: 'Add note', sub: 'A note in an account, with no amount', icon: 'sticky_note_2', go: () => startAdd('note') },
      ]} />}
      <div className={full ? 'budget-full fixed inset-0 z-30 flex flex-col bg-bg' : 'flex flex-col gap-2'} role={full ? 'dialog' : undefined}
        aria-modal={full || undefined} aria-label={full ? `Budget, full screen: ${detail.version.name}` : undefined}>
      <div ref={barRef} className={full ? 'flex flex-col gap-2 border-b border-line bg-surface px-3 py-2 sm:px-4' : 'contents'}>
      {/* Full screen: one slim row (the version and total, and the Columns button); Simple/Detailed,
          Refresh and leaving full screen are in the table's own toolbar. */}
      {full && (
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1 truncate font-semibold" title={canEdit ? 'Double-tap a cell to change it. Tap + to add or delete rows.' : 'Read only.'}>
            {detail.version.name} <span className="font-normal text-muted">· {fmt(totals.grandTotal)}</span>
          </p>
          <span ref={setColumnsSlot} className="shrink-0" />
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {renumber && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface p-2" role="status">
          <p className="min-w-0 flex-1 text-sm">Moved {renumber.name}. Change its number{renumber.from ? ` from ${renumber.from}` : ''} to {renumber.to}?</p>
          <button type="button" className="btn w-auto" onClick={async () => {
            const r = renumber;
            setRenumber(null);
            await run(() => api.updateBudgetAccount(r.id, { number: r.to }));
          }}>Change to {renumber.to}</button>
          <button type="button" className="btn btn-secondary w-auto" onClick={() => setRenumber(null)}>{renumber.from ? `Keep ${renumber.from}` : 'No thanks'}</button>
        </div>
      )}
      </div>
      {!full && <TableHint more={<>
        <p><strong>Simple</strong> shows categories and accounts, with Units × Rate typed on each account. <strong>Detailed</strong> shows each account's lines, with Amount × X × Rate (for example 5 days × 2 cameras × $650), an optional Global such as Shoot weeks in place of the amount, and the Phase the money is spent in.</p>
        <p>Actual is what's been spent on each account so far. Variance is Estimate minus Actual, and shows red when an account is over.</p>
        {!linesEditable && canEdit && <p>This version is locked, so its lines can't change. Unlock it in Version above.</p>}
      </>}>
        {canEdit ? 'Double-tap (or double-click) a cell to change it. Tap a row for its full form below.' : 'Tap a row to see everything about it below.'}
      </TableHint>}
      {/* Import CSV's file picker (its button is in the table's toolbar). */}
      {linesEditable && <input ref={fileRef} type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importCsv(f); }} />}
      <div ref={(el) => { tableRef.current = el; rowOpener((id) => { if (id !== selectedId) openDetails(id); })(el); }} className={full ? 'min-h-0 flex-1 p-2 sm:p-3' : 'scroll-mt-24'} onMouseDownCapture={onDetailsDown} onPointerDownCapture={onDragDown}
        onPointerUp={(e) => { if (!full) { const id = tappedRowId(e); if (id && id !== selectedId) openDetails(id); } }} onClick={(e) => {
          const t = e.target as HTMLElement;
          const m = t.closest<HTMLElement>('[data-budget-mode]')?.dataset.budgetMode as Mode | undefined;
          if (m) { pickMode(m); return; }
          if (t.closest('[data-budget-add]')) { e.preventDefault(); return; }
        }}>
        <LatticeGrid stateId={mode === 'simple' ? 'budget.simple' : 'budget.detailed'} options={options} columnsTarget={full ? columnsSlot : null} rows={rows} reveal={reveal}
          height={full ? Math.max(240, screenH - barH - gridTop - 12) : gridHeight(110, rows.length + 1, 640)}
          onReady={(g) => { gridRef.current = g; setGridN((n) => n + 1); }}
          on={{ cellValueChanged: onCellChanged }} />
      </div>
      </div>
      {drag && (
        <div className="pointer-events-none fixed inset-0 z-50" aria-hidden="true">
          {drag.mark && <div className={drag.mark.height > 4 ? 'budget-drop-into' : 'budget-drop-line'} style={drag.mark} />}
          <div className="budget-drag-ghost" style={{ left: Math.min(drag.x + 14, window.innerWidth - 220), top: drag.y + 14 }}>
            <strong>{drag.name}</strong>
            <span>{drag.text ?? 'Can\'t go here'}</span>
          </div>
        </div>
      )}
      {menu && rowById.get(menu.id) && (
        <AddMenu rect={menu.rect} items={menuItems(rowById.get(menu.id)!)} onClose={() => setMenu(null)} />
      )}
      {adding && !selected && !full && (
        <NewBudgetItem key={adding} ctx={ctx} kind={adding} onClose={() => setAdding(null)}
          onCreated={(id) => { if (mode === 'simple') setMode('detailed'); open(id); }} />
      )}
      {selected && !full && (
        <RowForm key={selected.id} ctx={ctx} row={selected} mode={mode}
          onAddAccount={addAccount} onAddLine={addLine} onClose={closeDetails}
          onDeleted={() => setSelectedId(null)} addExpense={canEdit ? expenseItem(selected)[0]?.to : undefined} />
      )}
    </Section>
  );
}

/** The form for the selected category, account or line. */
function RowForm({ ctx, row, mode, onAddAccount, onAddLine, onDeleted, onClose, addExpense }: {
  ctx: BudgetCtx; row: TreeRow; mode: Mode; onClose: () => void;
  /** Link to the Spending page's Add expense form, filled in from this row. */
  addExpense?: string;
  onAddAccount: (cat: BudgetAccount) => void;
  onAddLine: (accountId: string, kind: BudgetLine['kind'], parentLine?: string | null) => void;
  onDeleted: () => void;
}) {
  const { data, detail, isAdmin, companyId, totals, fmt } = ctx;
  if (row.kind === 'line') {
    const line = detail.lines.find((l) => l.id === row.id);
    return line ? <LineForm ctx={ctx} line={line} onAddLine={onAddLine} onDeleted={onDeleted} onClose={onClose} addExpense={addExpense} /> : null;
  }
  const account = data.accounts.find((a) => a.id === row.id);
  if (!account) return null;
  const est = totals.estimate.get(account.id) ?? 0;
  const act = totals.actual.get(account.id) ?? 0;
  const label = `${account.number ? account.number + ' ' : ''}${account.name}`;
  return (
    <aside data-pin-scope data-form-for={account.id} data-form-label={label} className="card gap-2">
      <FormTitle onClose={onClose}>{label}</FormTitle>
      <p className="hint">
        {row.kind === 'category' ? 'Category' : 'Account'}: estimate {fmt(est)}, actual {fmt(act)}, variance <span className={est - act < 0 ? 'budget-over' : ''}>{fmt(est - act)}</span>.
        {!!row.committed && <> Committed {fmt(row.committed)} on <Link to={itemPath.committed(ctx.projectId, account.id, label)}>purchase orders</Link>, so {fmt(row.remaining ?? 0)} <span className={(row.remaining ?? 0) < 0 ? 'budget-over' : ''}>remaining</span>.</>}
        {row.kind === 'account' && mode === 'simple' && !row.simple && ' This account has several lines; switch to Detailed to change them.'}
        {row.kind === 'account' && !!row.offLine && Math.abs(row.offLine) >= 0.005 && row.offLine !== row.actual && ` ${fmt(row.offLine)} of the actual isn't on a line.`}
      </p>
      <AccountForm ctx={ctx} account={account} />
      {ctx.canEdit && (
        <div className="flex flex-wrap gap-2">
          {row.kind === 'category' && <button type="button" className="btn btn-secondary" onClick={() => onAddAccount(account)}>Add account</button>}
          {row.kind === 'account' && ctx.linesEditable && (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => onAddLine(account.id, 'detail')}>Add line</button>
              <button type="button" className="btn btn-secondary" onClick={() => onAddLine(account.id, 'group')}>Add group</button>
              <button type="button" className="btn btn-secondary" onClick={() => onAddLine(account.id, 'note')}>Add note</button>
            </>
          )}
        </div>
      )}
      <AssignedExpenses key={account.id} projectId={ctx.projectId} accountId={account.id} team={ctx.team} addExpense={addExpense}
        name={`${account.number ? `${account.number} ` : ''}${account.name}`}
        childIds={account.parent_id ? [] : ctx.data.accounts.filter((a) => a.parent_id === account.id).map((a) => a.id)} />
      {isAdmin && <ItemHistory companyId={companyId} kind="budget_accounts" id={account.id} refresh={JSON.stringify(account)} />}
      {ctx.canEdit && <DeleteAccount ctx={ctx} account={account} onDeleted={onDeleted} />}
    </aside>
  );
}

function AccountForm({ ctx, account }: { ctx: BudgetCtx; account: BudgetAccount }) {
  const { data, detail, canEdit, linesEditable, run, totals, fmt } = ctx;
  const isCategory = !account.parent_id;
  // An account with no lines, or one plain line, takes Units × Rate right here (as in Simple);
  // one with more lines is changed line by line in Detailed.
  const lines = totals.linesOf.get(account.id) ?? [];
  const only = ownLine(account, lines);
  // A line using a global (e.g. Shoot days) takes its units from the global.
  const global = only?.global_id ? detail.globals.find((g) => g.id === only.global_id) ?? null : null;
  const globalUnits = global ? globalValue(global, data.shoot_days) * Number(only!.x) : null;
  const simple = !isCategory && (lines.length === 0 || !!only);
  const initial = useMemo(() => ({
    number: account.number ?? '', name: account.name, section: account.section_id ?? '',
    actual: account.quick_actual == null ? '' : String(account.quick_actual), notes: account.notes ?? '',
    toComplete: account.to_complete == null ? '' : String(Number(account.to_complete)),
    units: only ? String(globalUnits ?? Number(only.amount) * Number(only.x)) : '', unit: only?.unit ?? '', rate: only ? String(Number(only.rate)) : '',
    role: only?.role_id ?? '', person: only?.person_id ?? '', vendor: only?.vendor_id ?? '',
  }), [account, only, globalUnits]);
  const [draft, setDraft] = useState(initial);
  const changed = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof typeof initial) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  // The cost report's estimate to complete: on an account, or a category with no accounts.
  const canType = !isCategory || !data.accounts.some((a) => a.parent_id === account.id);
  const badToComplete = !!draft.toComplete.trim() && (parseMoney(draft.toComplete) == null || (parseMoney(draft.toComplete) ?? 0) < 0);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft.name.trim() || badToComplete) return;
    const moneyChanged = simple && linesEditable && (['units', 'unit', 'rate', 'role', 'person', 'vendor'] as const).some((k) => draft[k].trim() !== initial[k].trim());
    await run(async () => {
      await api.updateBudgetAccount(account.id, {
        number: draft.number.trim() || null, name: draft.name.trim(), notes: draft.notes.trim() || null,
        ...(isCategory ? { section_id: draft.section || null } : { quick_actual: parseMoney(draft.actual) }),
        ...(canType && draft.toComplete.trim() !== initial.toComplete.trim() ? { to_complete: draft.toComplete.trim() ? Math.max(0, parseMoney(draft.toComplete) ?? 0) : null } : {}),
      });
      const renamed = draft.name.trim() !== account.name;
      if (only && renamed && !moneyChanged) await api.updateBudgetLine(only.id, { description: draft.name.trim() });
      if (!moneyChanged) return;
      const patch: BudgetLineInput = { ...(global ? {} : { amount: parseMoney(draft.units) ?? 0, x: 1 }), unit: draft.unit.trim() || null, rate: parseMoney(draft.rate) ?? 0, role_id: draft.role || null, person_id: (!draft.vendor && draft.role && draft.person) || null, vendor_id: draft.vendor || null };
      if (only) await api.updateBudgetLine(only.id, { ...patch, ...(renamed ? { description: draft.name.trim() } : {}) });
      else await api.createBudgetLine(detail.version.id, { account_id: account.id, kind: 'detail', description: draft.name.trim(), sort_order: 1, ...patch });
    }, `Saved ${draft.name.trim()}.`);
  }
  // What the estimate will be once saved, while Units or Rate are being typed.
  const preview = simple ? (parseMoney(draft.units) ?? 0) * (parseMoney(draft.rate) ?? 0) : totals.estimate.get(account.id) ?? 0;

  return (
    <form className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
      <label className="label">Number
        <input className="field" value={draft.number} maxLength={20} disabled={!canEdit} onChange={set('number')} />
      </label>
      <label className="label">Name
        <input className="field" value={draft.name} maxLength={120} required disabled={!canEdit} onChange={set('name')} />
      </label>
      {isCategory ? (
        <label className="label">Section
          <select className="field" value={draft.section} disabled={!canEdit} onChange={set('section')}>
            {[...data.sections].sort(byOrder).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="">{NO_SECTION}</option>
          </select>
        </label>
      ) : (
        <>
          <h4 className="mt-2 font-semibold md:col-span-2">Budget (in this version)</h4>
          {simple ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-x-4 md:col-span-2">
              <label className="label">Units
                <input className="field" value={draft.units} placeholder="0" disabled={!linesEditable || !!global} onChange={set('units')} />
                {global && <span className="hint font-normal">From the {global.name} global.</span>}
              </label>
              <label className="label">Unit type
                <input className="field" value={draft.unit} maxLength={20} placeholder="days, weeks, flat" disabled={!linesEditable} onChange={set('unit')} />
              </label>
              <label className="label">Rate
                <input className="field" value={draft.rate} placeholder="0.00" disabled={!linesEditable} onChange={set('rate')} />
              </label>
              <RolePicker ctx={ctx} value={draft.role} person={draft.person} disabled={!linesEditable} onChange={(role, person) => setDraft({ ...draft, role, person, ...(person ? { vendor: '' } : {}) })} className="sm:col-span-3" />
              <VendorPicker ctx={ctx} value={draft.vendor} disabled={!linesEditable} onChange={(vendor) => setDraft({ ...draft, vendor, ...(vendor ? { person: '' } : {}) })} className="sm:col-span-3" />
            </div>
          ) : null}
          <p className="label md:col-span-2">Estimate
            <span className="text-lg font-semibold">{fmt(preview)}</span>
            <span className="hint font-normal">{simple
              ? 'Units × Rate.'
              : lines.length === 1 ? 'From its line. Switch to Detailed and tap the line to change it.' : `The sum of its ${lines.length} lines. Switch to Detailed and tap a line to change it.`}</span>
          </p>
        </>
      )}
      {!isCategory && <h4 className="mt-2 font-semibold md:col-span-2">Spent so far</h4>}
      {!isCategory && (
        <label className="label">{account.spent ? 'Typed actual' : 'Actual so far'}
          <input className="field" value={draft.actual} disabled={!canEdit} placeholder="0.00" onChange={set('actual')} />
          {!!account.spent && <span className="hint font-normal">Plus <Link to={itemPath.actual(account.project_id, account.id, `${account.number ? `${account.number} ` : ''}${account.name}`)}>{fmt(account.spent)} of approved and paid expenses</Link>, for {fmt((parseMoney(draft.actual) ?? 0) + account.spent)} in all.</span>}
        </label>
      )}
      {canType && (
        <label className="label">To complete (cost report)
          <input className="field" value={draft.toComplete} disabled={!canEdit} placeholder="Automatic" inputMode="decimal" onChange={set('toComplete')} />
          <span className={badToComplete ? 'error font-normal' : 'hint font-normal'}>{badToComplete
            ? 'Type an amount of 0 or more, or leave it empty.'
            : 'What\'s still to spend beyond actual and committed. Leave it empty for automatic: what\'s left of the budget.'}</span>
        </label>
      )}
      {!isCategory && (account.expense_count ?? 0) > 0 && (
        <p className="hint md:col-span-2">
          {account.expense_count} expense{account.expense_count === 1 ? ' is' : 's are'} coded to this account. <OpenLink to={`/projects/${ctx.projectId}/spending`}>See them on the Spending page</OpenLink>
        </p>
      )}
      <div className="label md:col-span-2">Notes
        {canEdit
          ? <NoteBox rows={2} label="Notes" value={draft.notes} maxLength={2000} placeholder="Type @ to mention someone or something" onChange={(notes) => setDraft({ ...draft, notes })} />
          : <span className="font-normal"><NoteText text={draft.notes || '—'} /></span>}
      </div>
      {canEdit && (
        <>
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" className="btn flex-1 md:flex-none" disabled={!changed} data-pin="2">Save</button>
            <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
          </div>
          {changed && <p className="hint md:col-span-2">Unsaved changes.</p>}
        </>
      )}
    </form>
  );
}

function DeleteAccount({ ctx, account, onDeleted }: { ctx: BudgetCtx; account: BudgetAccount; onDeleted: () => void }) {
  const isCategory = !account.parent_id;
  const kids = ctx.data.accounts.filter((a) => a.parent_id === account.id).length;
  const block = deleteBlock(account, ctx.data.accounts);
  async function remove() {
    const what = isCategory
      ? `Delete the ${account.name} category${kids ? ` and its ${kids} empty account${kids === 1 ? '' : 's'}` : ''}?`
      : `Delete the ${account.name} account?`;
    if (window.confirm(what) && await ctx.run(() => api.deleteBudgetAccount(account.id), `Deleted ${account.name}.`)) onDeleted();
  }
  return (
    <div className="flex flex-col gap-1 sm:self-start">
      <button type="button" className="btn btn-danger" disabled={!!block} onClick={remove}>Delete {isCategory ? 'category' : 'account'}</button>
      {block && <p className="hint">{block}</p>}
    </div>
  );
}

function LineForm({ ctx, line, onAddLine, onDeleted, onClose, addExpense }: {
  ctx: BudgetCtx; line: BudgetLine; onClose: () => void; addExpense?: string;
  onAddLine: (accountId: string, kind: BudgetLine['kind'], parentLine?: string | null) => void;
  onDeleted: () => void;
}) {
  const { detail, linesEditable, run, fmt, isAdmin, companyId, totals } = ctx;
  const initial = useMemo(() => ({
    description: line.description, amount: String(line.amount ?? ''), unit: line.unit ?? '', x: String(line.x ?? ''), rate: String(line.rate ?? ''),
    global: line.global_id ?? '', phase: line.phase ?? '', notes: line.notes ?? '', role: line.role_id ?? '', person: line.person_id ?? '', vendor: line.vendor_id ?? '',
  }), [line]);
  const [draft, setDraft] = useState(initial);
  const changed = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof typeof initial) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  const isDetail = line.kind === 'detail';
  const kindName = isDetail ? 'Line' : line.kind === 'group' ? 'Group' : 'Note';

  async function save(e: FormEvent) {
    e.preventDefault();
    const patch: BudgetLineInput = { description: draft.description.trim(), notes: draft.notes.trim() || null };
    if (line.kind !== 'note') patch.phase = (draft.phase || null) as BudgetPhase | null;
    if (isDetail) {
      patch.amount = parseMoney(draft.amount) ?? 0;
      patch.unit = draft.unit.trim() || null;
      patch.x = parseMoney(draft.x) ?? 1;
      patch.rate = parseMoney(draft.rate) ?? 0;
      patch.global_id = draft.global || null;
      patch.role_id = draft.role || null;
      patch.person_id = (!draft.vendor && draft.role && draft.person) || null;
      patch.vendor_id = draft.vendor || null;
    }
    await run(() => api.updateBudgetLine(line.id, patch), patch.description ? `Saved ${patch.description}.` : 'Saved.');
  }
  async function remove() {
    const inside = line.kind === 'group' ? detail.lines.filter((l) => l.parent_id === line.id).length : 0;
    if (window.confirm(`Delete ${line.description || 'this ' + kindName.toLowerCase()}${inside ? ` and the ${inside} line${inside === 1 ? '' : 's'} in it` : ''}?`)
      && await run(() => api.deleteBudgetLine(line.id), `Deleted ${line.description || kindName.toLowerCase()}.`)) onDeleted();
  }

  const global = detail.globals.find((g) => g.id === draft.global);
  const total = totals.line.get(line.id) ?? 0;
  const label = line.description || kindName;
  return (
    <aside data-pin-scope data-form-for={line.id} data-form-label={label} className="card gap-2">
      <FormTitle onClose={onClose}>{kindName}: {label}</FormTitle>
      {line.kind !== 'note' && <p className="hint">Total {fmt(total)}{isDetail ? `: ${global ? `${global.name} (${global.source === 'shoot_days' ? ctx.data.shoot_days : global.value})` : line.amount} × ${line.x} × ${fmt(Number(line.rate))}` : ', the sum of the lines in it'}.</p>}
      {isDetail && !!Number(line.committed) && <p className="hint">Committed {fmt(Number(line.committed))}: open on approved <Link to={itemPath.committed(line.project_id, line.account_id, line.description || 'Line', line.line_key ? [line.line_key] : [])}>purchase orders</Link> tagged to this line.</p>}
      {isDetail && !!Number(line.spent) && <p className="hint">Actual {fmt(Number(line.spent))}, from <Link to={itemPath.actual(line.project_id, line.account_id, line.description || 'Line', line.line_key ? [line.line_key] : [])}>approved and paid expenses tagged to this line</Link> on the Spending page.</p>}
      {!linesEditable && <p className="hint">This version is locked{ctx.canEdit ? '; unlock it in Version above to change its lines' : ''}.</p>}
      <form className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-4 md:gap-x-4" onSubmit={save}>
        <label className="label md:col-span-2 lg:col-span-4">Description
          <input className="field" value={draft.description} maxLength={200} disabled={!linesEditable} onChange={set('description')} />
        </label>
        {isDetail && (
          <>
            <label className="label">Amount
              <input className="field" value={global ? String(globalValue(global, ctx.data.shoot_days)) : draft.amount} disabled={!linesEditable || !!global} onChange={set('amount')} />
              {global && <span className="hint font-normal">From the {global.name} global.</span>}
            </label>
            {/* X multiplies the amount (2 cameras); it's separate from the global. */}
            <label className="label">Unit type
              <input className="field" value={draft.unit} maxLength={20} placeholder="days, weeks, flat" disabled={!linesEditable} onChange={set('unit')} />
            </label>
            <label className="label">X (times)
              <input className="field" value={draft.x} disabled={!linesEditable} onChange={set('x')} />
              <span className="hint font-normal">Multiplies the amount, e.g. 2 cameras. Usually 1.</span>
            </label>
            <label className="label">Rate
              <input className="field" value={draft.rate} disabled={!linesEditable} onChange={set('rate')} />
            </label>
            <label className="label md:col-span-2">Global (used in place of the amount)
              <select className="field" value={draft.global} disabled={!linesEditable} onChange={set('global')}>
                <option value="">None</option>
                {detail.globals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          </>
        )}
        {isDetail && <RolePicker ctx={ctx} value={draft.role} person={draft.person} disabled={!linesEditable} onChange={(role, person) => setDraft({ ...draft, role, person, ...(person ? { vendor: '' } : {}) })} />}
        {isDetail && <VendorPicker ctx={ctx} value={draft.vendor} disabled={!linesEditable} onChange={(vendor) => setDraft({ ...draft, vendor, ...(vendor ? { person: '' } : {}) })} />}
        {line.kind !== 'note' && (
          <label className="label md:col-span-2">Phase
            <select className="field" value={draft.phase} disabled={!linesEditable} onChange={set('phase')}>
              <option value="">None</option>
              {PHASES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </label>
        )}
        <div className="label md:col-span-2 lg:col-span-4">Notes
          {linesEditable
            ? <NoteBox rows={2} label="Notes" value={draft.notes} maxLength={500} placeholder="Type @ to mention someone or something" onChange={(notes) => setDraft({ ...draft, notes })} />
            : <span className="font-normal"><NoteText text={draft.notes || '—'} /></span>}
        </div>
        {linesEditable && (
          <>
            <div className="flex gap-2 md:col-span-2 lg:col-span-4">
              <button type="submit" className="btn flex-1 md:flex-none" disabled={!changed} data-pin="2">Save</button>
              <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
            </div>
            {changed && <p className="hint md:col-span-2 lg:col-span-4">Unsaved changes.</p>}
          </>
        )}
      </form>
      {linesEditable && line.kind === 'group' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => onAddLine(line.account_id, 'detail', line.id)}>Add line to group</button>
          <button type="button" className="btn btn-secondary" onClick={() => onAddLine(line.account_id, 'note', line.id)}>Add note to group</button>
        </div>
      )}
      {line.kind !== 'note' && (
        <AssignedExpenses key={line.id} projectId={ctx.projectId} accountId={line.account_id} team={ctx.team} name={line.description || kindName} addExpense={addExpense}
          lineKeys={(line.kind === 'detail' ? [line] : detail.lines.filter((l) => l.parent_id === line.id && l.kind === 'detail')).map((l) => l.line_key).filter((k): k is string => !!k)} />
      )}
      {isAdmin && <ItemHistory companyId={companyId} kind="budget_lines" id={line.id} refresh={JSON.stringify(line)} />}
      {linesEditable && <button type="button" className="btn btn-danger sm:self-start" onClick={remove}>Delete {kindName.toLowerCase()}</button>}
    </aside>
  );
}


/**
 * The blank form the floating Add button opens: a line, a group of lines or a note, in any
 * account (and, for a line or note, optionally inside one of its groups). Create opens its form.
 */
type NewKind = BudgetLine['kind'];
function NewBudgetItem({ ctx, kind, onClose, onCreated }: {
  ctx: BudgetCtx; kind: NewKind; onClose: () => void; onCreated: (id: string) => void;
}) {
  const { data, detail, totals, run, fmt } = ctx;
  const accountChoices = useMemo(() => data.accounts.filter((c) => !c.parent_id).sort(byOrder).flatMap((c) => data.accounts.filter((a) => a.parent_id === c.id).sort(byOrder)
    .map((a) => ({ id: a.id, name: `${a.number ? `${a.number} ` : ''}${a.name}`, sub: `${c.number ? `${c.number} ` : ''}${c.name}` }))), [data.accounts]);
  const blank = { account: '', group: '', name: '', amount: '1', unit: '', x: '1', rate: '', global: '', phase: '', role: '', person: '', vendor: '', notes: '' };
  const [draft, setDraft] = useState(blank);
  const [busy, setBusy] = useState(false);
  const changed = (Object.keys(blank) as (keyof typeof blank)[]).some((k) => draft[k].trim() !== blank[k].trim());
  useUnsaved(changed);
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  const groups = (totals.linesOf.get(draft.account) ?? []).filter((l) => l.kind === 'group' && !l.parent_id).sort(byOrder);
  const global = detail.globals.find((g) => g.id === draft.global);
  const x = parseMoney(draft.x) ?? 1;
  const preview = (global ? globalValue(global, data.shoot_days) : parseMoney(draft.amount) ?? 0) * x * (parseMoney(draft.rate) ?? 0);
  const ready = !!draft.account && (kind === 'note' || !!draft.name.trim());
  const what = kind === 'detail' ? 'line' : kind;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const parent = kind === 'group' ? null : draft.group || null;
    const sibs = (totals.linesOf.get(draft.account) ?? []).filter((l) => (l.parent_id ?? null) === parent);
    const description = draft.name.trim() || (kind === 'note' ? 'Note' : '');
    const input: BudgetLineInput & { account_id: string } = {
      account_id: draft.account, parent_id: parent, kind, description, notes: draft.notes.trim() || null,
      sort_order: Math.max(0, ...sibs.map((l) => l.sort_order)) + 1, amount: 1, x: 1, rate: 0,
      ...(kind !== 'note' ? { phase: (draft.phase || null) as BudgetPhase | null } : {}),
      ...(kind === 'detail' ? {
        amount: parseMoney(draft.amount) ?? 0, x, rate: parseMoney(draft.rate) ?? 0, unit: draft.unit.trim() || null, global_id: draft.global || null,
        role_id: draft.role || null, person_id: (!draft.vendor && draft.role && draft.person) || null, vendor_id: draft.vendor || null,
      } : {}),
    };
    let id = '';
    try {
      if (await run(async () => { id = (await api.createBudgetLine(detail.version.id, input)).id; }, `Added ${description || `a ${what}`}.`) && id) onCreated(id);
    } finally { setBusy(false); }
  }
  const close = () => { if (!changed || confirmDiscard()) onClose(); };
  const label = kind === 'detail' ? 'Line' : kind === 'group' ? 'Group' : 'Note';

  return (
    <aside data-pin-scope data-form-for="new" data-form-label={`New ${what}`} className="card new-item-form">
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <FormTitle onClose={close}>New {what}</FormTitle>
        <p className="hint m-0">{kind === 'detail'
          ? 'A line in an account: Amount × X × Rate, for example 5 days × 2 cameras × $650.'
          : kind === 'group' ? 'A group of lines in an account (for example Camera package). Its total is the sum of the lines you add to it.'
            : 'A note in an account, such as an assumption behind its figures. It has no amount.'}</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4 md:gap-x-4">
          <div className="label min-w-0 md:col-span-2">Account
            <SearchSelect label="Account" value={draft.account} placeholder="Pick an account" choices={accountChoices} onChange={(account) => setDraft({ ...draft, account, group: '' })} />
          </div>
          {kind !== 'group' && groups.length > 0 && (
            <label className="label min-w-0 md:col-span-2">In group
              <select className="field" value={draft.group} onChange={set('group')}>
                <option value="">None (straight in the account)</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.description || 'Group'}</option>)}
              </select>
            </label>
          )}
          <label className="label min-w-0 md:col-span-2 lg:col-span-4">{kind === 'note' ? <span>Note <span className="font-normal text-muted">(optional)</span></span> : 'Description'}
            <input className="field" value={draft.name} maxLength={200} required={kind !== 'note'}
              placeholder={kind === 'detail' ? 'e.g. Camera body' : kind === 'group' ? 'e.g. Camera package' : 'e.g. Rates from the 2026 rate card'} onChange={set('name')} />
          </label>
          {kind === 'detail' && (
            <>
              <label className="label min-w-0">Amount
                <input className="field" value={global ? String(globalValue(global, data.shoot_days)) : draft.amount} inputMode="decimal" disabled={!!global} onChange={set('amount')} />
                {global && <span className="hint font-normal">From the {global.name} global.</span>}
              </label>
              <label className="label min-w-0">Unit type
                <input className="field" value={draft.unit} maxLength={20} placeholder="days, weeks, flat" onChange={set('unit')} />
              </label>
              <label className="label min-w-0">X (times)
                <input className="field" value={draft.x} inputMode="decimal" onChange={set('x')} />
                <span className="hint font-normal">Multiplies the amount, e.g. 2 cameras. Usually 1.</span>
              </label>
              <label className="label min-w-0">Rate
                <input className="field" value={draft.rate} inputMode="decimal" placeholder="0.00" onChange={set('rate')} />
              </label>
              <label className="label min-w-0 md:col-span-2">Global (used in place of the amount)
                <select className="field" value={draft.global} onChange={set('global')}>
                  <option value="">None</option>
                  {detail.globals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
              <p className="label md:col-span-2">Total
                <span className="text-lg font-semibold">{fmt(preview)}</span>
                <span className="hint font-normal">Amount × X × Rate.</span>
              </p>
              <RolePicker ctx={ctx} value={draft.role} person={draft.person} disabled={false} onChange={(role, person) => setDraft({ ...draft, role, person, ...(person ? { vendor: '' } : {}) })} />
              <VendorPicker ctx={ctx} value={draft.vendor} disabled={false} onChange={(vendor) => setDraft({ ...draft, vendor, ...(vendor ? { person: '' } : {}) })} />
            </>
          )}
          {kind !== 'note' && (
            <label className="label min-w-0 md:col-span-2">Phase
              <select className="field" value={draft.phase} onChange={set('phase')}>
                <option value="">None</option>
                {PHASES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </label>
          )}
          <div className="label min-w-0 md:col-span-2 lg:col-span-4"><span>Notes <span className="font-normal text-muted">(optional)</span></span>
            <NoteBox rows={2} label="Notes" value={draft.notes} maxLength={500} placeholder="Type @ to mention someone or something" onChange={(notes) => setDraft({ ...draft, notes })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn flex-1 sm:flex-none" disabled={!ready || busy} data-pin="2">{busy ? 'Creating…' : `Create ${label.toLowerCase()}`}</button>
          <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
        </div>
      </form>
    </aside>
  );
}

/** A line's Role, with who holds it on the project (from the Team page) under it. */
/**
 * Why a category or account can't be deleted yet, or null when it can: it mustn't have
 * lines in any version or an actual (the database enforces the same rule).
 */
function deleteBlock(a: BudgetAccount, accounts: BudgetAccount[]): string | null {
  const own = (x: BudgetAccount) => (x.line_count ?? 0) > 0 || Number(x.quick_actual ?? 0) !== 0 || (x.expense_count ?? 0) > 0;
  const n = a.line_count ?? 0;
  if (n) return `It has ${n} line${n === 1 ? '' : 's'} (counting every version). Delete ${n === 1 ? 'it' : 'them'} in Detailed first.`;
  const e = a.expense_count ?? 0;
  if (e) return `It has ${e} expense${e === 1 ? '' : 's'}. Move ${e === 1 ? 'it' : 'them'} to another account on the Spending page first.`;
  if (own(a)) return 'It has an actual. Clear its Actual first.';
  if (!a.parent_id) {
    const busy = accounts.filter((x) => x.parent_id === a.id && own(x));
    if (busy.length) return `${busy.length === 1 ? `Its account ${busy[0].name} has` : `${busy.length} of its accounts have`} lines, expenses or an actual. Delete those first.`;
  }
  return null;
}

function RolePicker({ ctx, value, person, disabled, onChange, className = 'md:col-span-2' }: {
  ctx: BudgetCtx; value: string; person: string; disabled: boolean;
  /** A new role clears the person, since they're picked from that role's holders. */
  onChange: (role: string, person: string) => void; className?: string;
}) {
  const roles = [...ctx.roles].sort((a, b) => a.name.localeCompare(b.name));
  const holders = value ? ctx.team.filter((m) => m.role_ids.includes(value)) : [];
  const picked = person ? ctx.team.find((m) => m.user_id === person) ?? null : null;
  const stale = !!picked && !holders.includes(picked);
  const open = (m: (typeof holders)[number]) => (
    <OpenLink key={m.user_id} to={itemPath.teamMember(ctx.projectId, m.user_id)} title={`Open ${displayName(m.profile)} on the Team page`}>{displayName(m.profile)}</OpenLink>
  );
  return (
    <div className={`grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-4 ${className}`}>
      <label className="label">Role (who it pays for)
        <select className="field" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value, '')}>
          <option value="">None</option>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      {value && (holders.length > 1 || stale ? (
        <label className="label">Filled by
          <select className="field" value={person} disabled={disabled} onChange={(e) => onChange(value, e.target.value)}>
            <option value="">Anyone in the role</option>
            {holders.map((m) => <option key={m.user_id} value={m.user_id}>{displayName(m.profile)}</option>)}
            {stale && <option value={picked.user_id}>{displayName(picked.profile)} (no longer in role)</option>}
          </select>
          {picked
            ? <span className="flex flex-wrap gap-x-3 font-normal">{open(picked)}{stale && <span className="text-danger">No longer has this role on the Team page.</span>}</span>
            : <span className="flex flex-wrap gap-x-3 font-normal">{holders.map(open)}</span>}
        </label>
      ) : (
        <p className="label">Filled by
          {holders.length
            ? <span className="flex flex-wrap gap-x-3 font-normal">{holders.map(open)}</span>
            : <span className="hint font-normal">Unfilled: no one on the team has this role yet.</span>}
        </p>
      ))}
    </div>
  );
}

/** The vendor a line pays (a rental house, a caterer), instead of someone in its role. */
function VendorPicker({ ctx, value, disabled, onChange, className = 'md:col-span-2' }: {
  ctx: BudgetCtx; value: string; disabled: boolean; onChange: (vendor: string) => void; className?: string;
}) {
  const vendor = ctx.vendors.find((v) => v.id === value);
  return (
    <div className={`label min-w-0 ${className}`}>Vendor (who it pays, if not someone on the team)
      <SearchSelect label="Vendor" value={value} disabled={disabled} choices={[{ id: '', name: 'None' }, ...ctx.vendors.map((v) => ({ id: v.id, name: v.name }))]} onChange={onChange} />
      {vendor
        ? <OpenLink to={itemPath.vendor(ctx.companyId, vendor.id)}>Open {vendor.name} on the Vendors page</OpenLink>
        : <span className="hint font-normal">Add expense from this line fills it in as Paid to. Vendors are kept on the company's <Link to={`/companies/${ctx.companyId}/vendors`}>Vendors</Link> page.</span>}
    </div>
  );
}

/** The + menu on a row: what can be added there. Closes on a pick, Escape or a tap elsewhere. */
function AddMenu({ rect, items, onClose }: { rect: DOMRect; items: { label: string; go?: () => void; to?: string; sub?: string; danger?: boolean; note?: string }[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 228));
  // Opens below the +, or above it when there isn't room below (near the bottom of a phone).
  const [top, setTop] = useState(rect.bottom + 4);
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    const room = (window.visualViewport?.height ?? window.innerHeight) - 8;
    if (rect.bottom + 4 + h > room) setTop(Math.max(8, rect.top - 4 - h));
  }, [rect]);
  return (
    <div ref={ref} role="menu" aria-label="Add or delete" className="tag-menu w-56" style={{ left, top }}>
      {items.some((i) => !i.danger) && <p className="px-3 pt-1 text-xs font-semibold uppercase text-muted">Add</p>}
      {items.map((i, n) => (i.to ? (
        <Link key={i.label} to={i.to} role="menuitem" className="tag-option block min-h-11 w-full border-t border-line text-left text-fg no-underline" onClick={onClose}>
          {i.label}
          {i.sub && <span className="block text-xs font-normal text-muted">{i.sub}</span>}
        </Link>
      ) : (
        <button key={i.label} type="button" role="menuitem" disabled={!!i.note} aria-disabled={!!i.note}
          className={`tag-option block min-h-11 w-full text-left ${i.danger && !i.note ? 'text-danger' : ''} ${i.note ? 'cursor-not-allowed text-muted' : ''} ${i.danger && n > 0 ? 'border-t border-line' : ''}`}
          onClick={() => { onClose(); i.go?.(); }}>
          {i.label}
          {i.note && <span className="block text-xs font-normal">{i.note}</span>}
        </button>
      )))}
    </div>
  );
}
