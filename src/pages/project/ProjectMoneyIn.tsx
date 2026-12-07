import { tappedRowId, rowOpener } from '../../lib/gridRegistry';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { EmptyStart } from '../../components/EmptyStart';
import { helpUrl } from '../../components/HelpLink';
import { FormTitle } from '../../components/FormTitle';
import { FullScreenTable, editNewRow, openSubFull, subFullButton, useTableFullScreen } from '../../components/FullScreenTable';
import { ItemHistory } from '../../components/ItemHistory';
import { LatticeGrid, OPEN_ICON, gridDropdown, gridEsc, gridHeight, gridOpenHtml } from '../../components/LatticeGrid';
import { PickManyMenu } from '../../components/PickManyMenu';
import { NoteBox } from '../../components/NoteBox';
import { Section, openSection } from '../../components/Section';
import { TableHint } from '../../components/TableHint';
import { CashChart } from '../../components/budget/CashChart';
import { api, type FundingKind, type FundingPayment, type FundingPaymentInput, type FundingSource, type FundingSourceInput, type FundingStatus, type MoneyIn } from '../../lib/api';
import { money, parseCell, parseMoney } from '../../lib/budgetMath';
import { emailProblem, formatPhone } from '../../lib/contact';
import { errorText, labelOf, shortDate, tableDate, valueOf } from '../../lib/format';
import { TRASH_ICON } from '../../lib/fullScreen';
import { itemPath } from '../../lib/links';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { FUNDING_KINDS, FUNDING_STATUSES, cashSummary, cashWeeks, counts, fundingStatusPill, weekEnd, type CashWeek } from '../../lib/moneyIn';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { today } from '../../lib/spending';
import { confirmDiscard, useFollowSaved, useUnsaved } from '../../lib/unsaved';
import { showBudget, useProject } from './ProjectLayout';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

/** Open a payment in its source's Payments table, from All payments. */
interface Jump { source: string; payment: string; full: boolean; n: number; to?: 'payments' | 'source' }
type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
/** An icon column's total: a space, so the grid doesn't squeeze its "Total" label into it. */
const BLANK = () => '\u00a0';
/** On a phone the quick filter and the toolbar's icons wrap onto two lines. */
const phoneToolbar = () => (window.innerWidth < 640 ? 40 : 0);

/**
 * Money in: where the production's money comes from (funding sources and their payments) and
 * the cash position, combining it with what's been spent. Budget managers (company admins
 * included) see and change every source; viewers see only the cash position, which names no
 * source, since a viewer may be one of the investors.
 */
export function ProjectMoneyIn() {
  const { project, projectId, isAdmin } = useProject();
  const [data, setData] = useState<MoneyIn | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const allowed = showBudget(project);
  // All payments' open arrow: the payment in its source's Payments table (in full screen from
  // full screen, with "‹ All payments" back), and back again.
  const [jump, setJump] = useState<Jump | null>(null);
  const [backToAll, setBackToAll] = useState<{ payment: string; n: number } | null>(null);

  const load = useCallback(async () => {
    if (!allowed) return;
    try { setData(await api.moneyIn(projectId)); } catch (e) { setError(errorText(e)); }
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

  if (!allowed) {
    return <p className="hint">Money in is for company admins and people who can see the budget, while budgeting is on for this project.</p>;
  }
  if (!data) return error ? <p className="error">{error}</p> : <p className="text-muted">Loading…</p>;
  const isManager = data.level === 'manager';

  const messages = <>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>;

  return (
    <Section id="project.money" title="Money in" summary="Where the money comes from, and what has actually landed" bodyClassName="flex flex-col gap-4">
      {messages}
      <MoneyKpis data={data} />
      {isManager
        ? <>
          <FundingSources projectId={projectId} companyId={project.company_id} sources={data.sources} isAdmin={isAdmin} run={run} reload={load} messages={messages}
            jump={jump} onBackToAll={(payment) => setBackToAll((b) => ({ payment, n: (b?.n ?? 0) + 1 }))} />
          <AllPayments projectId={projectId} sources={data.sources} run={run} reload={load} messages={messages}
            onOpenPayment={(source, payment, full) => setJump((j) => ({ source, payment, full, n: (j?.n ?? 0) + 1 }))}
            onOpenSource={(source, payment) => setJump((j) => ({ source, payment, full: true, n: (j?.n ?? 0) + 1, to: 'source' }))} backToAll={backToAll} />
        </>
        : <p className="hint">Only budget managers see where the money comes from. You see the totals.</p>}
      <CashPosition data={data} isManager={isManager} reload={load} messages={messages} />
    </Section>
  );
}

/** Money in at a glance (Material: three tiles under the heading). */
function MoneyKpis({ data }: { data: MoneyIn }) {
  const s = cashSummary(data.flow);
  const live = data.sources.filter((x) => counts(x.status));
  const pledged = live.reduce((n, x) => n + Number(x.pledged), 0);
  const tiles: [string, number, string, boolean?][] = data.sources.length
    ? [['Pledged', pledged, `${live.length} funding source${live.length === 1 ? '' : 's'}`],
      ['Received', s.received, pledged ? `${Math.round((s.received / pledged) * 100)}% of pledged` : 'From all funding'],
      ['Cash on hand', s.onHand, 'Received minus spent', s.onHand < 0]]
    : [['Received', s.received, 'From all funding'], ['Cash on hand', s.onHand, 'Received minus spent', s.onHand < 0], ['Free cash', s.free, 'Less bills and open POs', s.free < 0]];
  return (
    <div className="kpis kpis-3">
      {tiles.map(([label, value, note, bad]) => (
        <div key={label} className={`kpi ${bad ? 'bad' : ''}`}><span className="lbl">{label}</span><span className="val">{money(value)}</span><span className="note">{note}</span></div>
      ))}
    </div>
  );
}

/** Each source's money received out of what it pledged, as a bar. */
function FundingBars({ sources }: { sources: FundingSource[] }) {
  if (!sources.length) return null;
  return (
    <div className="hbars">
      {sources.map((s) => {
        const pledged = Number(s.pledged);
        const pct = pledged > 0 ? Math.min(100, (s.received / pledged) * 100) : 0;
        return (
          <div key={s.id} className="hb">
            <div className="top"><b>{s.name} <span className="chip-status">{labelOf(FUNDING_KINDS, s.kind)}</span>{s.status !== 'signed' && <span className="text-muted font-normal"> · {labelOf(FUNDING_STATUSES, s.status)}</span>}</b>
              <span>{money(s.received)} of {money(pledged)}</span></div>
            <div className="track"><i style={{ width: `${pct}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}

// ---- Cash position ------------------------------------------------------------------------

function Stat({ label, value, tip, strong, warn }: { label: string; value: number; tip: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className="card min-w-0 gap-0.5 p-3" title={tip}>
      <span className="text-xs text-muted">{label}</span>
      <span className={`tabular-nums ${strong ? 'text-lg font-semibold' : 'font-medium'} ${warn ? 'text-danger' : ''}`}>{money(value)}</span>
    </div>
  );
}

interface WeekRow { id: string; when: string; received: number | null; paidOut: number | null; expected: number | null; due: number | null; balance: number; what: string }

function CashPosition({ data, isManager, reload, messages }: { data: MoneyIn; isManager: boolean; reload: () => Promise<unknown>; messages: React.ReactNode }) {
  const now = today();
  const s = useMemo(() => cashSummary(data.flow), [data.flow]);
  const weeks = useMemo(() => cashWeeks(data.flow, now), [data.flow, now]);
  const rows = useMemo<WeekRow[]>(() => weeks.map((w: CashWeek, i) => ({
    id: w.week || `${w.kind}${i}`,
    when: w.kind === 'before' ? 'Actuals typed into the budget (no date)' : w.kind === 'nodate' ? 'Expected, no date yet' : `${shortDate(w.week)} to ${shortDate(weekEnd(w.week))}${w.current ? ' (this week)' : ''}`,
    received: w.received || null, paidOut: w.paidOut || null, expected: w.expected || null, due: w.due || null, balance: w.balance,
    what: w.forecast ? 'Forecast' : 'Actual',
  })), [weeks]);

  const fs = useTableFullScreen('mp-cashflow-full', { what: 'the cash flow', section: 'project.money.cash', refresh: reload });
  const options = useMemo(() => {
    const cash = (field: keyof WeekRow, header: string, tip: string) => ({
      field, header, type: 'number', width: 125, format: (v: number | null) => (v == null ? '' : money(v)), headerTooltip: tip,
      totalValue: field === 'balance' ? undefined : (list: WeekRow[]) => list.reduce((n, r) => n + Number(r[field] ?? 0), 0),
    });
    return {
      rowId: (r: WeekRow) => r.id,
      toolbar: { quickFilter: false }, groupPanel: false, statusBar: false, selection: null,
      toolbarButtons: fs.toolbarButtons,
      totalsRow: true, totalsLabel: 'Total',
      emptyMessage: 'Nothing in or out yet',
      columns: [
        { field: 'when', header: 'Week', width: 270, sortable: false },
        { field: 'what', header: 'Kind', width: 105, filter: 'set', headerTooltip: 'Actual: what has happened. Forecast: this week on, counting money still expected and what\'s due now' },
        cash('received', 'Received', 'Money received from funding'),
        cash('paidOut', 'Paid out', 'Paid expenses, and petty cash handed out less handed back'),
        cash('expected', 'Expected in', 'Money still due from pledged or signed sources (anything overdue counts this week)'),
        cash('due', 'Due now', 'Approved bills not yet paid, and what approved purchase orders still have open'),
        {
          ...cash('balance', 'Cash at week end', 'The running cash: actual up to last week, then a forecast'),
          render: ({ value }: { value: number }) => `<span class="${value < 0 ? 'text-danger font-semibold' : ''}">${gridEsc(money(value))}</span>`,
        },
      ],
    };
  }, [fs.toolbarButtons]);

  const lowest = weeks.filter((w) => w.forecast).reduce<CashWeek | null>((m, w) => (!m || w.balance < m.balance ? w : m), null);
  const summary = `${money(s.onHand)} on hand, ${money(s.free)} free`;

  return (
    <Section id="project.money.cash" title="Cash position" summary={summary} bodyClassName="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Received" value={s.received} tip="Money received from all funding sources" />
        <Stat label="Spent" value={s.paid + s.floats} tip="Paid expenses, actuals typed into the budget, and petty cash handed out (less cash handed back)" />
        <Stat label="Cash on hand" value={s.onHand} strong warn={s.onHand < 0} tip="Received less spent" />
        <Stat label="Bills and open POs" value={s.bills + s.committed} tip={`${money(s.bills)} in approved bills not yet paid, ${money(s.committed)} still open on approved purchase orders`} />
        <Stat label="Free cash" value={s.free} strong warn={s.free < 0} tip="Cash on hand less bills and open purchase orders" />
        <Stat label="Still expected" value={s.expectedDated + s.expectedUndated} tip={`From pledged or signed sources: ${money(s.expectedDated)} with a date${s.expectedUndated ? `, ${money(s.expectedUndated)} with none yet` : ''}`} />
      </div>
      {s.free < 0 && (
        <p className="error">Bills and open purchase orders are {money(-s.free)} more than the cash on hand.</p>
      )}
      {lowest && lowest.balance < 0 && lowest.kind === 'week' && (
        <p className="hint text-danger">The forecast runs short in the week of {shortDate(lowest.week)} ({money(lowest.balance)}), even with the money expected by then.</p>
      )}
      <CashChart weeks={weeks} />
      <TableHint more={`Spent counts paid expenses, actuals typed straight into the budget, and petty cash when it's handed out (the receipts on a float don't count again). Approved bills that aren't paid yet and open purchase orders are due now, so the forecast takes them off this week.${isManager ? ' Money expected from sources marked In talks or Declined isn\'t counted.' : ''}`}>
        Week by week: what came in and went out, then the forecast with money still expected.
      </TableHint>
      <FullScreenTable fs={fs} title="Cash flow" summary={summary} messages={messages}>
        {(t) => (
          <LatticeGrid stateId="project.money.cashflow" options={options} rows={rows} columnsTarget={t.columnsTarget}
            height={t.height ?? gridHeight(130, rows.length + 1, 480)} />
        )}
      </FullScreenTable>
    </Section>
  );
}

// ---- Funding sources ----------------------------------------------------------------------

interface SourceRow {
  id: string; name: string; kind: string; status: string; pledged: number; received: number; expected: number; unscheduled: number;
  next: string; contact: string; email: string; phone: string; notes: string; notesRaw: string;
  /** Payments on it, and whether it can be deleted (no money received from it). */
  payments: number; canDelete: boolean;
}

function FundingSources({ projectId, companyId, sources, isAdmin, run, reload, messages, jump, onBackToAll }: {
  projectId: string; companyId: string; sources: FundingSource[]; isAdmin: boolean; run: Run; reload: () => Promise<unknown>; messages: React.ReactNode;
  jump: Jump | null; onBackToAll: (payment: string) => void;
}) {
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const gridRef = useRef<unknown>(null);
  const tableBoxRef = useRef<HTMLDivElement>(null);
  // Cards or Table: opens on Cards every visit.
  const [view, setView] = useState<'cards' | 'table'>('cards');

  const rows = useMemo<SourceRow[]>(() => sources.map((s) => ({
    id: s.id, name: s.name, kind: labelOf(FUNDING_KINDS, s.kind), status: labelOf(FUNDING_STATUSES, s.status),
    pledged: Number(s.pledged), received: s.received, expected: counts(s.status) ? s.expected : 0, unscheduled: counts(s.status) ? s.unscheduled : 0,
    next: counts(s.status) ? s.next_expected ?? '' : '', contact: s.contact_name ?? '', email: s.contact_email ?? '', phone: s.contact_phone ?? '',
    notes: notePlain(s.notes), notesRaw: s.notes ?? '',
    payments: s.payments.length, canDelete: !s.payments.some((p) => p.received_on),
  })), [sources]);

  // Opened from All payments' full screen: "‹ All payments" goes back there.
  const [sourcesBack, setSourcesBack] = useState<string | null>(null);
  const fs = useTableFullScreen('mp-funding-full', {
    what: 'funding sources', section: 'project.money.sources', refresh: reload,
    enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); },
    add: { label: 'Add source', onAdd: () => void addInTable() },
    back: sourcesBack ? { label: 'All payments', onBack: () => {
      const p = sourcesBack;
      setSourcesBack(null);
      (gridRef.current as { setFilterModel?: (m: object) => void } | null)?.setFilterModel?.({});
      onBackToAll(p);
    } } : undefined, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  async function addInTable() {
    let id = '';
    if (await run(async () => { id = (await api.createFundingSource(projectId, { name: 'New source' })).id; }, 'Added a funding source. Type its name.')) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => gridRef.current, id, 'name');
    }
  }

  const options = useMemo(() => {
    const cash = (field: 'pledged' | 'received' | 'expected' | 'unscheduled', header: string, tip: string, editable = false) => ({
      field, header, type: 'number', width: 125, format: (v: number) => money(v), aggregate: 'sum', headerTooltip: tip, editable,
      ...(editable ? { parse: parseCell, inputMode: 'text' } : {}),
      // Pledged counts only Pledged and Signed sources (In talks and Declined aren't promised), as in the heading.
      totalValue: (list: SourceRow[]) => list.filter((r) => field !== 'pledged' || counts(valueOf(FUNDING_STATUSES, r.status) ?? 'pledged'))
        .reduce((n, r) => n + r[field], 0),
    });
    return {
      rowId: (r: SourceRow) => r.id,
      toolbar: { quickFilter: true }, searchPlaceholder: 'Search sources', groupPanel: false, statusBar: false, selection: null,
      toolbarButtons: fs.toolbarButtons,
      totalsRow: true, totalsLabel: 'Total',
      emptyMessage: 'No funding sources yet',
      columns: [
        // Full screen has no forms: a trash can deletes the row, and Payments opens its payments
        // in full screen. Otherwise tapping a row opens the source's form under the table.
        ...(fs.full ? [{
          field: 'del', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false, totalValue: BLANK,
          render: ({ data: r }: { data: SourceRow }) => (!r ? '' : r.canDelete
            ? `<button type="button" class="budget-icon budget-icon-danger" data-source-delete="${gridEsc(r.id)}" title="Delete this source" aria-label="Delete ${gridEsc(r.name)}">${TRASH_ICON}</button>`
            : `<span class="budget-icon opacity-40" title="Money has come in from it, so it can't be deleted. Mark it Declined instead.">${TRASH_ICON}</span>`),
        }] : []),
        { field: 'name', header: 'Source', width: 190, editable: true, totalValue: () => 'Total' },
        ...(fs.full ? [{
          field: 'pay', header: 'Payments', width: 140, filter: false, sortable: false,
          render: ({ data: r }: { data: SourceRow }) => (r ? subFullButton('open-payments', r.id, `Payments${r.payments ? ` (${r.payments})` : ''}`, `Open ${r.name}'s payments in full screen`) : ''),
        }] : []),
        {
          field: 'kind', header: 'Kind', width: 190, editable: true, editor: 'select', editorOptions: FUNDING_KINDS.map((k) => k.label),
          render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)),
        },
        {
          field: 'status', header: 'Status', width: 120, editable: true, editor: 'select', editorOptions: FUNDING_STATUSES.map((k) => k.label),
          render: ({ value }: { value: string }) => gridDropdown(fundingStatusPill(value)),
          headerTooltip: 'Pledged and Signed count toward the money expected; In talks and Declined don\'t',
        },
        cash('pledged', 'Pledged', 'The amount promised in all. The total counts only Pledged and Signed sources', true),
        cash('received', 'Received', 'Payments received'),
        cash('expected', 'Expected', 'Payments set up but not received yet (pledged and signed sources)'),
        cash('unscheduled', 'Not scheduled', 'Pledged but not set up as a payment yet'),
        {
          field: 'next', header: 'Next due', type: 'date', width: 140, headerTooltip: 'The earliest payment still expected. Tap it to see the payments',
          render: ({ data: r }: { data: SourceRow }) => (r?.next
            ? `<button type="button" class="btn-link text-sm" data-open-payments="${gridEsc(r.id)}" title="See ${gridEsc(r.name)}'s payments">${gridEsc(tableDate(r.next))}</button>` : ''),
        },
        { field: 'contact', header: 'Contact', width: 160, editable: true },
        { field: 'phone', header: 'Phone', width: 140, editable: true },
        { field: 'email', header: 'Email', width: 200, editable: true },
        {
          field: 'notes', header: 'Terms and notes', width: 240, editable: true, editor: 'textarea',
          render: ({ data: r }: { data: SourceRow }) => (r ? gridNoteHtml(r.notesRaw, projectId) : ''),
        },
      ],
    };
  }, [projectId, fs.toolbarButtons, fs.full]);

  async function saveCell(ev: { data: SourceRow; column: string; newValue: unknown }) {
    const v = typeof ev.newValue === 'string' ? ev.newValue.trim() : ev.newValue;
    const text = typeof v === 'string' ? v : '';
    const patch: FundingSourceInput = {};
    switch (ev.column) {
      case 'name': if (!text) return void run(async () => {}); patch.name = text; break;
      case 'kind': { const k = valueOf(FUNDING_KINDS, text); if (!k) return; patch.kind = k; break; }
      case 'status': { const k = valueOf(FUNDING_STATUSES, text); if (!k) return; patch.status = k; break; }
      case 'pledged': {
        const n = typeof v === 'number' ? v : text ? parseMoney(text) : 0;
        if (n == null || Number.isNaN(n) || n < 0) return void run(async () => { throw new Error('Type the amount pledged, like 25000.'); });
        patch.pledged = n; break;
      }
      case 'contact': patch.contact_name = text || null; break;
      case 'phone': patch.contact_phone = text ? formatPhone(text) : null; break;
      case 'email': { const p = emailProblem(text); if (p) return void run(async () => { throw new Error(p); }); patch.contact_email = text || null; break; }
      case 'notes': patch.notes = relinkMentions(text, ev.data.notesRaw, mentionRef.current) || null; break;
      default: return;
    }
    await run(() => api.updateFundingSource(ev.data.id, patch));
  }

  // A link to a source (?source=<id>), from an alert, Project notes or the activity log: its form.
  useOpenFromLink((id) => sources.some((s) => s.id === id), (id) => {
    fs.setFull(false);
    openSection('project.money.sources');
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }, 'source');

  // Add opens a blank form (no boxes beside the table); Create saves it and opens its full form.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    if (fs.full) fs.setFull(false);
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  function openDetails(id: string) {
    if (fs.full) fs.setFull(false);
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
  // A source's payments: from full screen, in their own full screen (leaving it comes back
  // here, still full screen); otherwise in the source's form, scrolled to Payments.
  const [paymentsFrom, setPaymentsFrom] = useState<string | null>(null);
  // A payment opened from All payments: highlighted in its source's Payments, and (from full
  // screen) "‹ All payments" goes back there.
  const [payReveal, setPayReveal] = useState<{ id: string; n: number } | null>(null);
  const [allBack, setAllBack] = useState<string | null>(null);
  useEffect(() => {
    if (!jump || !sources.some((s) => s.id === jump.source)) return;
    if (jump.source !== selectedId && !confirmDiscard()) return;
    if (jump.to === 'source') {
      // The source's row in this table, in full screen like the table it came from.
      setSelectedId(null);
      setPaymentsFrom(null);
      setAllBack(null);
      openSection('project.money.sources');
      setSourcesBack(jump.payment);
      fs.setFull(true);
      setReveal({ id: jump.source, n: Date.now() + jump.n });
      // Like every table-to-table link: the table shows just what was tapped (clear the filter to see all).
      const name = sources.find((s) => s.id === jump.source)!.name;
      setTimeout(() => (gridRef.current as { setFilterModel?: (m: object) => void } | null)?.setFilterModel?.({ name: { type: 'text', op: 'equals', value: name } }), 250);
      return;
    }
    fs.setFull(false);
    setPaymentsFrom(null);
    openSection('project.money.sources');
    openSection('project.money.source.payments');
    setPayReveal({ id: jump.payment, n: Date.now() + jump.n });
    setReveal({ id: jump.source, n: Date.now() + jump.n });
    if (jump.full) {
      openSubFull('mp-payments-full');
      setAllBack(jump.payment);
      // Remount its Payments so it reads full screen, even when this source was already open.
      setSelectedId(null);
      setTimeout(() => setSelectedId(jump.source), 0);
    } else {
      setAllBack(null);
      setSelectedId(jump.source);
      setTimeout(() => document.querySelector(`[data-form-for="${jump.source}"] [data-payments]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400);
    }
  }, [jump?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  function backToAll() {
    const p = allBack;
    setAllBack(null);
    setSelectedId(null);
    if (p) onBackToAll(p);
  }
  function openPayments(id: string) {
    if (fs.full) {
      openSubFull('mp-payments-full');
      setSourcesBack(null);
      setPaymentsFrom(id);
      setSelectedId(id);
      fs.setFull(false);
      return;
    }
    openDetails(id);
    openSection('project.money.source.payments');
    setTimeout(() => document.querySelector(`[data-form-for="${id}"] [data-payments]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400);
  }
  function backFromPayments() {
    const id = paymentsFrom;
    setPaymentsFrom(null);
    setSelectedId(null);
    fs.setFull(true);
    if (id) setReveal({ id, n: Date.now() });
  }
  function removeRow(id: string) {
    const s = sources.find((x) => x.id === id);
    if (s && window.confirm(`Delete ${s.name}?${s.payments.length ? ' Its expected payments go with it.' : ''}`)) {
      void run(() => api.deleteFundingSource(s.id), `Deleted ${s.name}.`);
    }
  }
  function onTableDown(ev: React.MouseEvent<HTMLDivElement>) {
    if (ev.button !== 0) return;
    const el = ev.target as HTMLElement;
    const pay = el.closest<HTMLElement>('[data-open-payments]');
    const del = el.closest<HTMLElement>('[data-source-delete]');
    if (!pay && !del) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (pay) openPayments(pay.dataset.openPayments!);
    else if (del) removeRow(del.dataset.sourceDelete!);
  }

  const selected = sources.find((s) => s.id === selectedId) ?? null;
  const live = sources.filter((s) => counts(s.status));
  const pledgedTotal = live.reduce((n, s) => n + Number(s.pledged), 0);
  const received = sources.reduce((n, s) => n + s.received, 0);
  // Signed deals apart: a pledge can still fall through, a signed deal is money to count on.
  const signedTotal = sources.filter((s) => s.status === 'signed').reduce((n, s) => n + Number(s.pledged), 0);
  const summary = sources.length ? `${money(Math.max(0, pledgedTotal - received))} still to come · ${money(signedTotal)} signed of ${money(pledgedTotal)} pledged` : undefined;

  // The Cards view's search, shared with the table's: the source (its payments included) and its row.
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const search = useCardSearch('project.money.sources', sources, (s) => [rowById.get(s.id), money(Number(s.pledged)), money(s.received)]);

  return (
    <Section id="project.money.sources" title="Funding sources" summary={summary} bodyClassName="flex flex-col gap-2"
      actions={<>
        {rows.length > 0 && !fs.full && (
          <Segmented label="Show funding sources as" value={view} onChange={setView}
            options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        )}
        <button type="button" className="btn gap-2 !w-auto" data-pin data-fab="New source" onClick={startAdd}><Icon name="add" size={18} />New source</button>
      </>}>
      {!fs.full && view === 'table' && <FundingBars sources={sources} />}
      {!rows.length && !fs.full && (
        <EmptyStart title="No funding sources yet" help="project/money-in" helpLabel="How money in works">
          <p>Who's paying for the film: investors, grants, crowdfunding, tax credits, your own money. Each source has its payments, so the cash position below shows what's in the bank and what's still to come.</p>
          <p>Tap <strong>New source</strong> to fill in the first one, then add its payments in its form.</p>
        </EmptyStart>
      )}
      {rows.length > 0 && view === 'cards' && !fs.full && (
        <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={sources.length} what="funding sources" placeholder="Search sources" />
      )}
      {search.shown.length > 0 && view === 'cards' && !fs.full && (
        <div className="char-cards">
          {search.shown.map((src) => {
            const pledged = Number(src.pledged);
            const pct = pledged > 0 ? Math.min(100, Math.round((src.received / pledged) * 100)) : 0;
            return (
              <button key={src.id} type="button" className={`card char-card ${selectedId === src.id ? 'on' : ''}`} aria-pressed={selectedId === src.id}
                onClick={() => { if (selectedId !== src.id) openDetails(src.id); }}>
                <span className="top">
                  <span className="avatar-sm" aria-hidden="true">{src.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><b>{src.name}</b><small>{labelOf(FUNDING_KINDS, src.kind)}{src.contact_name ? ` · ${src.contact_name}` : ''}</small></span>
                  <span className={`task-pill task-pill-fund-${src.status}`}>{labelOf(FUNDING_STATUSES, src.status)}</span>
                </span>
                <span className="used-cell"><span className="track"><i style={{ width: `${pct}%` }} /></span></span>
                <small>{money(src.received)} received of {money(pledged)} pledged
                  {counts(src.status) && src.next_expected ? ` · next due ${shortDate(src.next_expected)}` : ''}
                  {` · ${src.payments.length} payment${src.payments.length === 1 ? '' : 's'}`}</small>
              </button>
            );
          })}
        </div>
      )}
      {rows.length > 0 && (view === 'table' || fs.full) && (
        <TableHint more="Only company admins and budget managers see this list; budget viewers see the cash position, never who put in what. Tap Kind or Status to pick from its list; double-tap (or double-click) any other white cell to type a change. Tap a Next due date to see the source's payments. In full screen, each row has a trash can and a Payments button.">
          Tap a source to open its form, with its payments.
        </TableHint>
      )}
      {(view === 'table' || fs.full || !rows.length) && <FullScreenTable fs={fs} title="Funding sources" summary={summary} messages={messages}>
        {(t) => (
          <div ref={(el) => { tableBoxRef.current = el; rowOpener((id) => { if (id !== selectedId) openDetails(id); })(el); }} onMouseDownCapture={onTableDown}
            onPointerUp={(e) => { if (!fs.full) { const id = tappedRowId(e); if (id && id !== selectedId) openDetails(id); } }}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-open-payments],[data-source-delete]')) { e.preventDefault(); return; }
            }}>
            <LatticeGrid stateId="project.money.sources" searchKey="project.money.sources" options={options} rows={rows} reveal={reveal} columnsTarget={t.columnsTarget}
              onReady={(g: unknown) => { gridRef.current = g; }}
              height={t.height ?? gridHeight(190 + phoneToolbar(), rows.length + 1, 440)} on={{ cellValueChanged: saveCell }} />
          </div>
        )}
      </FullScreenTable>}
      {adding && !selected && !fs.full && (
        <div className="mt-2">
          <SourcePanel key="new" s={null} projectId={projectId} companyId={companyId} isAdmin={isAdmin} run={run} reload={reload} messages={messages}
            onDeleted={() => undefined} onClose={() => setAdding(false)}
            onCreated={(id) => { setAdding(false); setSelectedId(id); setReveal({ id, n: Date.now() }); scrollToForm(id); }} />
        </div>
      )}
      {selected && !fs.full && (
        <div className="mt-2">
          <SourcePanel key={selected.id} s={selected} projectId={projectId} companyId={companyId} isAdmin={isAdmin} run={run} reload={reload} messages={messages}
            onPaymentsBack={paymentsFrom === selected.id ? backFromPayments : allBack ? backToAll : undefined}
            paymentsBackLabel={allBack ? 'All payments' : 'Funding sources'} revealPayment={payReveal}
            onDeleted={() => setSelectedId(null)} onClose={closeDetails} />
        </div>
      )}
    </Section>
  );
}

function SourcePanel({ s, projectId, companyId, isAdmin, run, reload, messages, onPaymentsBack, paymentsBackLabel, revealPayment, onDeleted, onClose, onCreated }: {
  /** null: a blank form for a new source (Create / Cancel). */
  s: FundingSource | null; projectId: string; companyId: string; isAdmin: boolean; run: Run; reload: () => Promise<unknown>; messages: React.ReactNode;
  /** Set when its payments were opened from the sources' full screen: leaving theirs goes back there. */
  onPaymentsBack?: () => void;
  paymentsBackLabel?: string;
  /** A payment to highlight (opened from All payments). */
  revealPayment?: { id: string; n: number } | null;
  onDeleted: () => void; onClose: () => void; onCreated?: (id: string) => void;
}) {
  const initial = useMemo(() => (s ? {
    name: s.name, kind: s.kind as string, status: s.status as string, pledged: String(Number(s.pledged) || ''),
    contact_name: s.contact_name ?? '', contact_phone: s.contact_phone ?? '', contact_email: s.contact_email ?? '', notes: s.notes ?? '',
  } : { name: '', kind: 'investor', status: 'pledged', pledged: '', contact_name: '', contact_phone: '', contact_email: '', notes: '' }), [s]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = keys.some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    let newId = '';
    const ok = await run(async () => {
      if (!d.name) throw new Error('Name the source.');
      const p = d.pledged ? parseMoney(d.pledged) : 0;
      if (p == null || Number.isNaN(p) || p < 0) throw new Error('Type the amount pledged as a number, like 25000.');
      const problem = emailProblem(d.contact_email);
      if (problem) throw new Error(problem);
      if (!s) {
        const made = await api.createFundingSource(projectId, {
          name: d.name, kind: d.kind as FundingKind, status: d.status as FundingStatus, pledged: p,
          contact_name: d.contact_name || null, contact_phone: d.contact_phone ? formatPhone(d.contact_phone) : null,
          contact_email: d.contact_email || null, notes: d.notes || null,
        });
        newId = made.id;
        return;
      }
      const patch: FundingSourceInput = {};
      if (d.name !== initial.name) patch.name = d.name;
      if (d.kind !== initial.kind) patch.kind = d.kind as FundingKind;
      if (d.status !== initial.status) patch.status = d.status as FundingStatus;
      if (d.pledged !== initial.pledged) patch.pledged = p;
      if (d.contact_name !== initial.contact_name) patch.contact_name = d.contact_name || null;
      if (d.contact_phone !== initial.contact_phone) patch.contact_phone = d.contact_phone ? formatPhone(d.contact_phone) : null;
      if (d.contact_email !== initial.contact_email) patch.contact_email = d.contact_email || null;
      if (d.notes !== initial.notes) patch.notes = d.notes || null;
      if (Object.keys(patch).length) await api.updateFundingSource(s.id, patch);
    }, s ? `Saved ${d.name}.` : `Added ${d.name}. Add its payments below.`);
    if (ok && newId) { setDraft(initial); onCreated?.(newId); }
  }
  async function remove() {
    if (s && window.confirm(`Delete ${s.name}? Its expected payments go with it.`) && await run(() => api.deleteFundingSource(s.id), `Deleted ${s.name}.`)) onDeleted();
  }
  const anyReceived = !!s?.payments.some((p) => p.received_on);
  const counted = s ? counts(s.status) : true;
  const cancel = () => { if (!changed || confirmDiscard()) { setDraft(initial); onClose(); } };

  return (
    <aside data-pin-scope data-form-for={s?.id ?? 'new'} data-form-label={s?.name ?? 'New funding source'} className="card gap-2">
      <FormTitle onClose={s ? onClose : cancel}>{s?.name ?? 'New funding source'}</FormTitle>
      {s && <p className="hint">
        {money(Number(s.pledged))} pledged, {money(s.received)} received
        {counted ? `, ${money(s.expected)} expected${s.unscheduled ? `, ${money(s.unscheduled)} not scheduled yet` : ''}` : ''}.
        {!counted && ` It's ${labelOf(FUNDING_STATUSES, s.status).toLowerCase()}, so nothing more from it counts as expected.`}
      </p>}
      <form className="flex flex-col gap-2" onSubmit={save}>
        <Section id="project.money.source" title="Details" level="h4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <label className="label">Source
              <input className="field" value={draft.name} maxLength={200} required onChange={set('name')} />
            </label>
            <label className="label">Kind
              <select className="field" value={draft.kind} onChange={set('kind')}>
                {FUNDING_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </label>
            <label className="label">Status
              <select className="field" value={draft.status} onChange={set('status')}>
                {FUNDING_STATUSES.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </label>
            <label className="label">Pledged
              <input className="field" inputMode="text" placeholder="0.00" value={draft.pledged} onChange={set('pledged')} />
            </label>
            <label className="label">Contact
              <input className="field" value={draft.contact_name} maxLength={200} onChange={set('contact_name')} />
            </label>
            <label className="label">Phone
              <input className="field" type="tel" value={draft.contact_phone} maxLength={30} onChange={set('contact_phone')} />
            </label>
            <label className="label md:col-span-2">Email
              <input className="field" type="email" value={draft.contact_email} maxLength={254} onChange={set('contact_email')} />
            </label>
            <div className="label md:col-span-2">Terms and notes
              <NoteBox rows={3} label="Terms and notes" value={draft.notes} maxLength={5000}
                placeholder="Equity share, interest, conditions, when it's paid back (type @ to mention)" onChange={(notes) => setDraft({ ...draft, notes })} />
            </div>
          </div>
        </Section>
        <div className="flex gap-2">
          {s ? <>
          <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save source</button>
          <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
          </> : <>
          <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!draft.name.trim()} data-pin="2">Create source</button>
          <button type="button" className="btn btn-secondary" onClick={cancel}>Cancel</button>
          </>}
        </div>
        {s && changed && <p className="hint">Unsaved changes.</p>}
      </form>
      {s && <>
      <Section id="project.money.source.payments" title="Payments" level="h4" summary={s.payments.length || undefined}>
        <div data-payments><Payments s={s} run={run} reload={reload} messages={messages} onBack={onPaymentsBack} backLabel={paymentsBackLabel} revealPayment={revealPayment} /></div>
      </Section>
      {isAdmin && <ItemHistory companyId={companyId} kind="funding_sources" id={s.id} refresh={s.updated_at} />}
      <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove} disabled={anyReceived}
        title={anyReceived ? 'Money has come in from it. Mark it Declined instead, or delete the received payments first.' : undefined}>Delete source</button>
      </>}
    </aside>
  );
}

interface PaymentRow { id: string; amount: number; status: string; expected: string; received: string; description: string }

const PAYMENT_STATUSES = ['Expected', 'Received'];

/** A payment's cell edit, from a source's Payments or All payments: saved at once. */
async function savePaymentCell(ev: { data: PaymentRow; column: string; newValue: unknown }, run: Run) {
  const v = typeof ev.newValue === 'string' ? ev.newValue.trim() : ev.newValue;
  const text = typeof v === 'string' ? v : '';
  const patch: FundingPaymentInput = {};
  switch (ev.column) {
    case 'amount': { const n = typeof v === 'number' ? v : parseMoney(text); if (n == null || Number.isNaN(n) || n <= 0) return void run(async () => { throw new Error('Type an amount above zero.'); }); patch.amount = n; break; }
    case 'status':
      if (text === 'Received' && !ev.data.received) patch.received_on = today();
      else if (text === 'Expected' && ev.data.received) patch.received_on = null;
      else return;
      break;
    case 'expected': patch.expected_on = text ? text.slice(0, 10) : null; break;
    case 'received': patch.received_on = text ? text.slice(0, 10) : null; break;
    case 'description': patch.description = text || null; break;
    default: return;
  }
  await run(() => api.updateFundingPayment(ev.data.id, patch));
}


/**
 * A payment's form: every field, held until Save (Undo changes beside it), or a blank one
 * (Create / Cancel) with the source to pick when it isn't fixed. Used in a source's Payments and
 * under All payments. `nested`: inside the source's form, where its Save pins above the source's.
 */
function PaymentForm({ p, sources, sourceId, run, onClose, onCreated, nested }: {
  p: FundingPayment | null; sources: FundingSource[]; sourceId?: string; run: Run;
  onClose: () => void; onCreated?: (id: string, source: string) => void; nested?: boolean;
}) {
  const initial = useMemo(() => (p ? {
    source: p.source_id, amount: String(Number(p.amount)), status: p.received_on ? 'Received' : 'Expected',
    expected: p.expected_on ?? '', received: p.received_on ?? '', note: p.description ?? '',
  } : (() => {
    const src = sources.find((x) => x.id === sourceId) ?? null;
    return { source: sourceId ?? '', amount: src && src.unscheduled > 0 ? String(src.unscheduled) : '', status: 'Expected', expected: '', received: '', note: '' };
  })()), [p, sources, sourceId]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = keys.some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  const src = sources.find((x) => x.id === (p?.source_id ?? draft.source)) ?? null;
  const label = p ? `${money(Number(p.amount))} from ${src?.name ?? 'a source'}` : 'New payment';

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    let newId = '';
    const ok = await run(async () => {
      if (!d.source) throw new Error('Pick the source it comes from.');
      const n = parseMoney(d.amount);
      if (n == null || Number.isNaN(n) || n <= 0) throw new Error('Type the amount, like 10000.');
      const received = d.status === 'Received' ? d.received || today() : null;
      const body: FundingPaymentInput = { amount: n, expected_on: d.expected || (received && !p ? received : null), received_on: received, description: d.note || null };
      if (!p) { newId = (await api.addFundingPayment(d.source, { ...body, amount: n })).id; return; }
      const patch: FundingPaymentInput = {};
      if (n !== Number(p.amount)) patch.amount = n;
      if ((d.expected || null) !== p.expected_on) patch.expected_on = d.expected || null;
      if (received !== p.received_on) patch.received_on = received;
      if ((d.note || null) !== p.description) patch.description = d.note || null;
      if (Object.keys(patch).length) await api.updateFundingPayment(p.id, patch);
    }, p ? 'Saved the payment.' : `Added the payment from ${src?.name ?? 'the source'}.`);
    if (ok && newId) { setDraft(initial); onCreated?.(newId, d.source); }
  }
  async function remove() {
    if (p && window.confirm(`Delete the ${money(Number(p.amount))} payment${p.received_on ? ` received on ${shortDate(p.received_on)}` : ''}?`)
      && await run(() => api.deleteFundingPayment(p.id), 'Deleted.')) onClose();
  }
  const cancel = () => { if (!changed || confirmDiscard()) { setDraft(initial); onClose(); } };

  return (
    <aside data-pin-scope data-form-for={p?.id ?? 'new-payment'} data-form-label={label} className="card gap-2">
      <FormTitle onClose={p ? onClose : cancel}>{label}</FormTitle>
      <form className="flex flex-col gap-2" onSubmit={save}>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
          <label className="label md:col-span-2">Source
            {p || sourceId
              ? <span className="min-h-11 content-center text-base text-fg">{src?.name ?? ''}</span>
              : <select className="field" value={draft.source} required onChange={set('source')}>
                <option value="">Pick a source…</option>
                {sources.map((x) => <option key={x.id} value={x.id}>{x.name}{x.unscheduled > 0 ? ` (${money(x.unscheduled)} not scheduled)` : ''}</option>)}
              </select>}
          </label>
          <label className="label">Amount
            <input className="field" inputMode="text" placeholder="0.00" value={draft.amount} onChange={set('amount')} />
          </label>
          <label className="label">Status
            <select className="field" value={draft.status} onChange={set('status')}>
              {PAYMENT_STATUSES.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          <label className="label">Expected on
            <input className="field" type="date" value={draft.expected} onChange={set('expected')} />
          </label>
          {draft.status === 'Received' && (
            <label className="label">Received on
              <input className="field" type="date" value={draft.received} onChange={set('received')} />
              {!draft.received && <span className="hint">Empty: today.</span>}
            </label>
          )}
          <label className="label md:col-span-2">Note
            <input className="field" placeholder="e.g. On signing" value={draft.note} maxLength={200} onChange={set('note')} />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {p ? <>
            <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin={nested ? '3' : '2'}>Save payment</button>
            <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
          </> : <>
            <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!draft.source || !draft.amount.trim()} data-pin={nested ? '3' : '2'}>Create payment</button>
            <button type="button" className="btn btn-secondary" onClick={cancel}>Cancel</button>
          </>}
        </div>
        {p && changed && <p className="hint">Unsaved changes.</p>}
      </form>
      {p && <button type="button" className="btn btn-danger sm:w-auto sm:self-start" onClick={() => void remove()}>Delete payment</button>}
    </aside>
  );
}

/** A source's payments: a table that saves as you go; tap a row for its form, Add payment for a blank one. */
function Payments({ s, run, reload, messages, onBack, backLabel = 'Funding sources', revealPayment }: {
  s: FundingSource; run: Run; reload: () => Promise<unknown>; messages: React.ReactNode; onBack?: () => void;
  backLabel?: string; revealPayment?: { id: string; n: number } | null;
}) {
  const gridRef = useRef<unknown>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(revealPayment ?? null);
  useEffect(() => { if (revealPayment) setReveal(revealPayment); }, [revealPayment]);
  const fs = useTableFullScreen('mp-payments-full', {
    what: 'payments', section: 'project.money.source.payments', refresh: reload,
    add: { label: 'Add payment', onAdd: () => void addInTable() },
    back: onBack ? { label: backLabel, onBack } : undefined,
  });
  /** Full screen's Add: a payment of what's not scheduled yet (or the last payment's amount), then type its date. */
  async function addInTable() {
    const last = s.payments[s.payments.length - 1];
    const guess = s.unscheduled > 0 ? s.unscheduled : last ? Number(last.amount) : Number(s.pledged) || 0;
    let id = '';
    if (await run(async () => { id = (await api.addFundingPayment(s.id, { amount: guess || 1 })).id; },
      guess ? `Added a ${money(guess)} payment from ${s.name}. Type the date it's expected.` : `Added a payment from ${s.name}. Type its amount.`)) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => gridRef.current, id, guess ? 'expected' : 'amount');
    }
  }
  // The payment whose form is open under the table ('new': a blank one).
  const [openPay, setOpenPay] = useState<string | null>(null);
  const payOpen = openPay && openPay !== 'new' ? s.payments.find((x) => x.id === openPay) ?? null : null;
  function openPayment(id: string | null) {
    if (id === openPay || !confirmDiscard()) return;
    setOpenPay(id);
    if (id) setReveal({ id, n: Date.now() });
    if (id) window.setTimeout(() => scrollToForm(id), 50);
  }
  const rows = useMemo<PaymentRow[]>(() => s.payments.map((p: FundingPayment) => ({
    id: p.id, amount: Number(p.amount), status: p.received_on ? 'Received' : 'Expected', expected: p.expected_on ?? '', received: p.received_on ?? '', description: p.description ?? '',
  })), [s.payments]);
  const options = useMemo(() => ({
    rowId: (r: PaymentRow) => r.id,
    toolbar: {}, groupPanel: false, statusBar: false, selection: null,
    toolbarButtons: fs.toolbarButtons,
    totalsRow: true, totalsLabel: 'Total',
    emptyMessage: 'No payments yet',
    columns: [
      {
        field: 'del', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false, totalValue: BLANK,
        render: ({ data: r }: { data: PaymentRow }) => (r ? `<button type="button" class="budget-icon budget-icon-danger" data-pay-delete="${gridEsc(r.id)}" title="Delete this payment" aria-label="Delete the ${gridEsc(money(r.amount))} payment">${TRASH_ICON}</button>` : ''),
      },
      { field: 'amount', header: 'Amount', type: 'number', width: 140, format: (v: number, r: PaymentRow | null) => (r ? money(v) : `Total ${money(v)}`), parse: parseCell, inputMode: 'text', editable: true,
        totalValue: (list: PaymentRow[]) => list.reduce((n, r) => n + r.amount, 0) },
      {
        field: 'status', header: 'Status', width: 125, editable: true, editor: 'select', editorOptions: PAYMENT_STATUSES,
        render: ({ value }: { value: string }) => gridDropdown(`<span class="task-pill ${value === 'Received' ? 'task-pill-fund-signed' : ''}">${gridEsc(value)}</span>`),
        headerTooltip: 'Pick Received when the money arrives: today becomes its Received date',
      },
      { field: 'expected', header: 'Expected', type: 'date', width: 140, editable: true, headerTooltip: 'When it\'s due' },
      { field: 'received', header: 'Received', type: 'date', width: 140, editable: true, headerTooltip: 'When it arrived. Empty: still expected' },
      { field: 'description', header: 'Note', width: 240, editable: true },
    ],
  }), [fs.toolbarButtons]);

  async function saveCell(ev: { data: PaymentRow; column: string; newValue: unknown }) {
    await savePaymentCell(ev, run);
  }
  async function markReceived(p: FundingPayment) {
    await run(() => api.updateFundingPayment(p.id, { received_on: today() }), `Marked ${money(Number(p.amount))} from ${s.name} received today.`);
  }
  function onDown(ev: React.MouseEvent<HTMLDivElement>) {
    const del = (ev.target as HTMLElement).closest<HTMLElement>('[data-pay-delete]');
    if (!del || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const p = s.payments.find((x) => x.id === del.dataset.payDelete);
    if (p && window.confirm(`Delete the ${money(Number(p.amount))} payment${p.received_on ? ` received on ${shortDate(p.received_on)}` : ''}?`)) {
      void run(() => api.deleteFundingPayment(p.id), 'Deleted.');
    }
  }
  const waiting = s.payments.filter((p) => !p.received_on);

  return (
    <div className="flex flex-col gap-2">
      <FullScreenTable fs={fs} title={`${s.name}: payments`} summary={`${money(s.received)} received, ${money(s.expected)} expected`} messages={messages}>
        {(t) => (
          <div ref={rowOpener((id) => openPayment(id))} onMouseDownCapture={onDown}
            onPointerUp={(e) => { if (!fs.full) { const id = tappedRowId(e); if (id && id !== openPay) openPayment(id); } }}
            onClick={(e) => { if ((e.target as HTMLElement).closest('[data-pay-delete]')) e.preventDefault(); }}>
            <LatticeGrid stateId="project.money.source.payments" options={options} rows={rows} reveal={reveal} columnsTarget={t.columnsTarget}
              onReady={(g: unknown) => { gridRef.current = g; }}
              height={t.height ?? gridHeight(150, Math.max(rows.length, 1) + 1, 380)} on={{ cellValueChanged: saveCell }} />
          </div>
        )}
      </FullScreenTable>
      {!rows.length && <p className="hint">No payments yet. Add each payment you expect, with its date, then mark it received when the money arrives.</p>}
      {waiting.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {waiting.slice(0, 3).map((p) => (
            <button key={p.id} type="button" className="btn btn-secondary" onClick={() => void markReceived(p)}>
              {money(Number(p.amount))}{p.expected_on ? ` (${shortDate(p.expected_on)})` : ''} received today
            </button>
          ))}
        </div>
      )}
      {!fs.full && (payOpen || openPay === 'new') && (
        <PaymentForm key={openPay!} p={payOpen} sources={[s]} sourceId={s.id} run={run} nested
          onClose={() => { if (confirmDiscard()) { const id = openPay; setOpenPay(null); if (id && id !== 'new') setReveal({ id, n: Date.now() }); } }}
          onCreated={(id) => { setOpenPay(id); setReveal({ id, n: Date.now() }); }} />
      )}
      {openPay !== 'new' && (
        <button type="button" className="btn btn-secondary gap-2 sm:self-start" onClick={() => { openPayment('new'); window.setTimeout(() => scrollToForm('new-payment'), 50); }}>
          <Icon name="add" size={18} />Add payment
        </button>
      )}
      <p className="hint">Tax credits usually arrive after wrap, so give them a date then. <a href={helpUrl('project/money-in')} target="_blank" rel="noopener">How money in works</a></p>
    </div>
  );
}


// ---- All payments -------------------------------------------------------------------------

interface AllPaymentRow extends PaymentRow { sourceId: string; source: string; kind: string; when: string; sort: string }

/** When a payment falls, for the When column and its filter. */
function whenOf(p: FundingPayment, s: FundingSource, now: string, in30: string) {
  if (p.received_on) return 'Received';
  if (!counts(s.status)) return 'Not counted';
  if (!p.expected_on) return 'No date';
  if (p.expected_on < now) return 'Overdue';
  return p.expected_on <= in30 ? 'Next 30 days' : 'Later';
}
const WHEN_PILL: Record<string, string> = { Received: 'task-pill-fund-signed', Overdue: 'task-pill-fund-overdue', 'Not counted': 'task-pill-fund-declined' };

/**
 * Every payment from every source in one list, oldest first, so "what's coming in, and when?"
 * has one answer. It edits the same payments as each source's Payments table.
 */
function AllPayments({ projectId, sources, run, reload, messages, onOpenPayment, onOpenSource, backToAll }: {
  projectId: string; sources: FundingSource[]; run: Run; reload: () => Promise<unknown>; messages: React.ReactNode;
  /** Open a payment in its source's Payments table. */
  onOpenPayment: (source: string, payment: string, full: boolean) => void;
  /** From full screen: the source's row in the Funding sources table, in full screen. */
  onOpenSource: (source: string, payment: string) => void;
  /** Back from that Payments full screen: this table in full screen again, with the payment highlighted. */
  backToAll: { payment: string; n: number } | null;
}) {
  const gridRef = useRef<unknown>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [pickAt, setPickAt] = useState<DOMRect | null>(null);
  // Cards or Table: opens on Cards every visit.
  const [view, setView] = useState<'cards' | 'table'>('cards');
  // The payment whose form is open under the list ('new': a blank one).
  const [openPay, setOpenPay] = useState<string | null>(null);
  const allPayments = useMemo(() => sources.flatMap((x) => x.payments), [sources]);
  const payOpen = openPay && openPay !== 'new' ? allPayments.find((x) => x.id === openPay) ?? null : null;
  function openPayment(id: string | null) {
    if (id === openPay || !confirmDiscard()) return;
    if (fs.full) fs.setFull(false);
    setOpenPay(id);
    if (id) { setReveal({ id, n: Date.now() }); window.setTimeout(() => scrollToForm(id === 'new' ? 'new-payment' : id), 50); }
  }
  const fs = useTableFullScreen('mp-allpayments-full', {
    what: 'all payments', section: 'project.money.payments', refresh: reload,
    add: sources.length ? { label: 'Add payment', onAdd: () => {
      const b = document.querySelector('[data-all-payments] .fs-add');
      setPickAt(b ? b.getBoundingClientRect() : null);
    } } : undefined,
  });
  useEffect(() => {
    if (!backToAll) return;
    fs.setFull(true);
    setReveal({ id: backToAll.payment, n: Date.now() + backToAll.n });
  }, [backToAll?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = today();
  const in30 = useMemo(() => {
    const [y, m, d] = now.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + 30)).toISOString().slice(0, 10);
  }, [now]);
  const rows = useMemo<AllPaymentRow[]>(() => sources.flatMap((s) => s.payments.map((p) => ({
    id: p.id, sourceId: s.id, source: s.name, kind: labelOf(FUNDING_KINDS, s.kind),
    amount: Number(p.amount), status: p.received_on ? 'Received' : 'Expected', expected: p.expected_on ?? '', received: p.received_on ?? '',
    description: p.description ?? '', when: whenOf(p, s, now, in30), sort: p.received_on ?? p.expected_on ?? '9999',
  }))).sort((a, b) => a.sort.localeCompare(b.sort) || a.source.localeCompare(b.source)), [sources, now, in30]);

  const toolbarButtons = fs.toolbarButtons;
  const options = useMemo(() => ({
    rowId: (r: AllPaymentRow) => r.id,
    toolbar: { quickFilter: true }, searchPlaceholder: 'Search payments', groupPanel: false, statusBar: false, selection: null,
    toolbarButtons,
    totalsRow: true, totalsLabel: 'Total',
    emptyMessage: 'No payments yet',
    columns: [
      {
        field: 'del', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false, totalValue: BLANK,
        render: ({ data: r }: { data: AllPaymentRow }) => (r ? `<button type="button" class="budget-icon budget-icon-danger" data-pay-delete="${gridEsc(r.id)}" title="Delete this payment" aria-label="Delete the ${gridEsc(money(r.amount))} payment from ${gridEsc(r.source)}">${TRASH_ICON}</button>` : ''),
      },
      {
        field: 'source', header: 'Source', width: 200, filter: 'set', totalValue: () => 'Total',
        headerTooltip: 'Tap the arrow to open the source: its details below, or its row in Funding sources in full screen',
        // The green arrow: the source's details form, or (full screen has no forms) its row in
        // the Funding sources table in full screen.
        render: ({ data: r, value }: { data: AllPaymentRow; value: string }) => (!r ? '' : fs.full
          ? `<span class="cell-link"><span class="cell-dd-value">${gridEsc(value)}</span><button type="button" class="cell-open" data-src-open="${gridEsc(r.id)}" title="Open ${gridEsc(value)} in Funding sources" aria-label="Open ${gridEsc(value)} in Funding sources">${OPEN_ICON}</button></span>`
          : gridOpenHtml(gridEsc(value), { to: itemPath.funding(projectId, r.sourceId), title: `Open ${value}` })),
      },
      { field: 'amount', header: 'Amount', type: 'number', width: 140, format: (v: number) => money(v), parse: parseCell, inputMode: 'text', editable: true,
        headerTooltip: 'Tap the arrow to open the payment in its source\'s Payments; double-tap (or double-click) the amount to change it',
        // The arrow opens the payment where it's kept; the amount itself still edits in place.
        render: ({ data: r, value }: { data: AllPaymentRow; value: number }) => (r
          ? `<span class="cell-link cell-link-end"><span class="cell-dd-value">${gridEsc(money(value))}</span><button type="button" class="cell-open" data-pay-open="${gridEsc(r.id)}" title="Open in ${gridEsc(r.source)}'s payments" aria-label="Open the ${gridEsc(money(value))} payment in ${gridEsc(r.source)}'s payments">${OPEN_ICON}</button></span>`
          : ''),
        totalValue: (list: AllPaymentRow[]) => list.reduce((n, r) => n + r.amount, 0) },
      {
        field: 'when', header: 'When', width: 135, filter: 'set',
        headerTooltip: 'Overdue, Next 30 days, Later or No date while it\'s expected; Not counted when its source is In talks or Declined',
        render: ({ value }: { value: string }) => (value ? `<span class="task-pill ${WHEN_PILL[value] ?? ''}">${gridEsc(value)}</span>` : ''),
      },
      {
        field: 'status', header: 'Status', width: 125, editable: true, editor: 'select', editorOptions: PAYMENT_STATUSES,
        render: ({ value }: { value: string }) => gridDropdown(`<span class="task-pill ${value === 'Received' ? 'task-pill-fund-signed' : ''}">${gridEsc(value)}</span>`),
        headerTooltip: 'Pick Received when the money arrives: today becomes its Received date',
      },
      { field: 'expected', header: 'Expected', type: 'date', width: 140, editable: true, headerTooltip: 'When it\'s due' },
      { field: 'received', header: 'Received', type: 'date', width: 140, editable: true, headerTooltip: 'When it arrived. Empty: still expected' },
      { field: 'description', header: 'Note', width: 240, editable: true },
      { field: 'kind', header: 'Kind', width: 180, filter: 'set' },
    ],
  }), [projectId, toolbarButtons, fs.full]);

  /** Add a payment to the picked source (what it hasn't scheduled yet, or its last payment's amount), then type its date. */
  async function addTo(sourceId: string) {
    const s = sources.find((x) => x.id === sourceId);
    if (!s) return;
    const last = s.payments[s.payments.length - 1];
    const guess = s.unscheduled > 0 ? s.unscheduled : last ? Number(last.amount) : Number(s.pledged) || 0;
    let id = '';
    if (await run(async () => { id = (await api.addFundingPayment(s.id, { amount: guess || 1 })).id; },
      guess ? `Added a ${money(guess)} payment from ${s.name}. Type the date it's expected.` : `Added a payment from ${s.name}. Type its amount.`)) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => gridRef.current, id, guess ? 'expected' : 'amount');
    }
  }
  function onDown(ev: React.MouseEvent<HTMLDivElement>) {
    if (ev.button !== 0) return;
    const el = ev.target as HTMLElement;
    const open = el.closest<HTMLElement>('[data-pay-open]');
    const src = el.closest<HTMLElement>('[data-src-open]');
    const del = el.closest<HTMLElement>('[data-pay-delete]');
    if (!open && !src && !del) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (open || src) {
      const r = rows.find((x) => x.id === (open ? open.dataset.payOpen : src!.dataset.srcOpen));
      if (!r) return;
      const full = fs.full;
      if (full) fs.setFull(false);
      if (open) onOpenPayment(r.sourceId, r.id, full);
      else onOpenSource(r.sourceId, r.id);
      return;
    }
    const r = rows.find((x) => x.id === del!.dataset.payDelete);
    if (r && window.confirm(`Delete the ${money(r.amount)} payment from ${r.source}${r.received ? ` received on ${shortDate(r.received)}` : ''}?`)) {
      void run(() => api.deleteFundingPayment(r.id), 'Deleted.');
    }
  }

  const sum = (w: string) => rows.filter((r) => r.when === w).reduce((n, r) => n + r.amount, 0);
  const overdue = sum('Overdue'), soon = sum('Next 30 days');
  const summary = rows.length
    ? [soon ? `${money(soon)} in the next 30 days` : '', overdue ? `${money(overdue)} overdue` : ''].filter(Boolean).join(', ') || `${rows.length} payment${rows.length === 1 ? '' : 's'}`
    : undefined;

  // The Cards view's search, shared with the table's: the payment's row and its amount as shown.
  const search = useCardSearch('project.money.payments', rows, (r) => money(r.amount));

  return (
    <Section id="project.money.payments" title="All payments" summary={summary} bodyClassName="flex flex-col gap-2"
      actions={<>
        {rows.length > 0 && !fs.full && (
          <Segmented label="Show payments as" value={view} onChange={setView}
            options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        )}
        {sources.length > 0 && <button type="button" className="btn btn-secondary gap-2 !w-auto" data-pin onClick={() => openPayment('new')}><Icon name="add" size={18} />New payment</button>}
      </>}>
      {rows.length > 0 && view === 'cards' && !fs.full && (
        <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={rows.length} what="payments" placeholder="Search payments" />
      )}
      {search.shown.length > 0 && view === 'cards' && !fs.full && (
        <div className="char-cards">
          {search.shown.map((r) => (
            <button key={r.id} type="button" className={`card char-card ${openPay === r.id ? 'on' : ''}`} aria-pressed={openPay === r.id}
              onClick={() => { if (openPay !== r.id) openPayment(r.id); }}>
              <span className="top">
                <span className="min-w-0 flex-1"><b>{money(r.amount)}</b><small>from {r.source}</small></span>
                <span className={`task-pill ${WHEN_PILL[r.when] ?? ''}`}>{r.when}</span>
              </span>
              <small>{r.received ? `Received ${shortDate(r.received)}` : r.expected ? `Expected ${shortDate(r.expected)}` : 'No date yet'}{r.description ? ` · ${r.description}` : ''}</small>
            </button>
          ))}
        </div>
      )}
      {rows.length > 0 && (view === 'table' || fs.full) && (
        <TableHint more="Tap When to see only Overdue or Next 30 days. Tap Status to mark a payment Received; double-tap (or double-click) an amount, date or note to change it. Drag Source to the bar above the table to group by it. The arrow beside an amount opens that payment in its source's Payments; the arrow beside a source opens its details (in full screen, its row in Funding sources). Each source's own Payments table shows the same payments.">
          Every payment from every source, oldest first. Tap a payment to open its form.
        </TableHint>
      )}
      {(view === 'table' || fs.full || !rows.length) && <FullScreenTable fs={fs} title="All payments" summary={summary} messages={messages}>
        {(t) => (
          <div data-all-payments ref={rowOpener((id) => openPayment(id))} onMouseDownCapture={onDown}
            onPointerUp={(e) => { if (!fs.full) { const id = tappedRowId(e); if (id && id !== openPay) openPayment(id); } }} onClick={(e) => { if ((e.target as HTMLElement).closest('[data-pay-delete],[data-pay-open],[data-src-open]')) e.preventDefault(); }}>
            <LatticeGrid stateId="project.money.payments" searchKey="project.money.payments" options={options} rows={rows} reveal={reveal} columnsTarget={t.columnsTarget}
              onReady={(g: unknown) => { gridRef.current = g; }}
              height={t.height ?? gridHeight(190 + phoneToolbar(), Math.max(rows.length, 1) + 1, 440)} on={{ cellValueChanged: (ev: { data: AllPaymentRow; column: string; newValue: unknown }) => savePaymentCell(ev, run) }} />
          </div>
        )}
      </FullScreenTable>}
      {!fs.full && (payOpen || openPay === 'new') && (
        <PaymentForm key={openPay!} p={payOpen} sources={sources} run={run}
          onClose={() => { if (confirmDiscard()) { const id = openPay; setOpenPay(null); if (id && id !== 'new') setReveal({ id, n: Date.now() }); } }}
          onCreated={(id) => { setOpenPay(id); setReveal({ id, n: Date.now() }); window.setTimeout(() => scrollToForm(id), 50); }} />
      )}
      {!rows.length && <p className="hint">{sources.length ? 'No payments yet. Tap New payment and pick the source it comes from.' : 'Add a funding source first, then its payments.'}</p>}
      {pickAt && (
        <PickManyMenu single rect={pickAt} selected={[]}
          choices={sources.map((s) => ({ id: s.id, name: `${s.name}${s.unscheduled > 0 ? ` (${money(s.unscheduled)} not scheduled)` : ''}` }))}
          done={(ids) => { setPickAt(null); if (ids?.[0]) void addTo(ids[0]); }} />
      )}
    </Section>
  );
}
