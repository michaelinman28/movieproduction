import { useEffect, useMemo, useRef, useState } from 'react';
import { LatticeGrid, gridEsc, gridHeight, gridOpenHtml } from '../LatticeGrid';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import { FullScreenTable, useTableFullScreen } from '../FullScreenTable';
import { api, type BudgetVersionDetail } from '../../lib/api';
import { budgetTotals, parseCell, parseMoney } from '../../lib/budgetMath';
import { costReport, DEFAULT_BUDGET_ALERTS, spendLevel, type CostFigures, type CostReportRow } from '../../lib/costReport';
import { showTableFirst, useOpenFromLink } from '../../lib/reveal';
import { openSection } from '../Section';
import { errorText, shortDate } from '../../lib/format';
import { itemPath } from '../../lib/links';
import type { BudgetCtx } from './context';
import { CostReportDocument, printCostReport } from './CostReportDocument';
import { useProject } from '../../pages/project/ProjectLayout';

/**
 * The cost report: for every category and account, the baseline budget against what it's now
 * going to cost (actual + committed + estimate to complete), and whether it's heading over or
 * under. Managers type an estimate to complete on an account when they know better than the
 * automatic one (what's left of its budget).
 */
export function CostReport({ ctx, onOpen }: { ctx: BudgetCtx; onOpen: (id: string) => void }) {
  const { data, detail, totals, canEdit, run, reload, fmt, projectId } = ctx;
  const { project } = useProject();
  const baseline = data.versions.find((v) => v.is_baseline) ?? null;
  // The budget column is the baseline's; when another version is showing, load the baseline too.
  const [other, setOther] = useState<BudgetVersionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const needOther = !!baseline && baseline.id !== detail.version.id;
  useEffect(() => {
    if (!needOther) { setOther(null); return; }
    let live = true;
    api.budgetVersion(baseline!.id).then((d) => { if (live) setOther(d); }, (e) => { if (live) setError(errorText(e)); });
    return () => { live = false; };
    // The shown version's detail changes on every reload, so the baseline reloads with it.
  }, [needOther, baseline?.id, detail]); // eslint-disable-line react-hooks/exhaustive-deps

  const against = needOther ? other : detail;
  const report = useMemo(() => {
    if (!against) return null;
    const budget = against === detail ? totals : budgetTotals({
      sections: data.sections, accounts: data.accounts, lines: against.lines, globals: against.globals, markups: against.markups, shootDays: data.shoot_days,
    });
    return costReport({ sections: data.sections, accounts: data.accounts, budget, markups: against.markups });
  }, [against, detail, totals, data]);

  /** The table's rows: accounts (grouped in the table by section and category) and markups. */
  const rows = useMemo(() => report?.leaves ?? [], [report]);
  const byId = useRef(new Map<string, CostReportRow>());
  byId.current = new Map(rows.map((r) => [r.id, r]));

  const fs = useTableFullScreen('mp-cost-report-full', { what: 'cost report', section: 'budget.costReport', refresh: reload });
  const gridRef = useRef<LatticeGridInstance<CostReportRow> | null>(null);
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;
  const fullRef = useRef(fs.full);
  fullRef.current = fs.full;
  // The project's budget alert levels: accounts at the warning level show amber, over red.
  const levels = data.alerts ?? DEFAULT_BUDGET_ALERTS;
  const levelsRef = useRef(levels);
  levelsRef.current = levels;
  const levelOf = (d?: CostReportRow) => (d && (d.kind === 'account' || d.kind === 'category') && d.budget != null
    ? spendLevel(d.budget, d.actual ?? 0, d.committed ?? 0, levelsRef.current) : null);

  // A budget alert opens its account here (?report=<account id>): the cost report open, the
  // account's row highlighted and in view.
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rowFor = (id: string) => rows.find((r) => r.accountId === id && (r.kind === 'account' || r.kind === 'category'));
  useOpenFromLink((id) => !!rowFor(id), (id) => {
    const r = rowFor(id)!;
    fs.setFull(false);
    openSection('budget.costReport');
    setReveal({ id: r.id, n: Date.now() });
    showTableFirst(() => wrapRef.current);
  }, 'report');

  const options = useMemo(() => {
    const cash = (v: unknown) => (v == null || v === '' ? '' : fmtRef.current(Number(v)));
    const label = (d: CostReportRow) => `${d.number ? `${d.number} ` : ''}${d.name}`.trim();
    const red = ({ value }: { value: unknown }) => (Number(value) < 0 ? 'budget-over' : '');
    const leafish = (d?: CostReportRow) => d?.kind === 'category' || d?.kind === 'account';
    const sum = (k: keyof CostReportRow) => (shown: CostReportRow[]) => shown.filter((r) => r.counted).reduce((n, r) => n + (Number(r[k]) || 0), 0);
    const money = (field: keyof CostReportRow, header: string, extra: Record<string, unknown> = {}) => ({
      field, header, type: 'number', width: 125, format: cash, aggregate: 'sum', totalValue: sum(field), ...extra,
    });
    return {
      rowId: (r: CostReportRow) => r.id,
      toolbar: { quickFilter: true }, searchPlaceholder: 'Search cost report',
      toolbarButtons: fs.toolbarButtons,
      // Grouped by section, then category: each group adds up its accounts. Drag a header into the
      // bar above the table to group differently, or drag a group out to list the accounts flat.
      groupBy: ['section', 'category'],
      groupPanel: true,
      groupDefaultExpanded: -1,
      groupColumnHeader: 'Section / category',
      groupColumnWidth: window.innerWidth < 640 ? 170 : 230,
      floatingFilters: true,
      statusBar: false,
      totalsRow: true,
      totalsLabel: 'Total',
      rowClass: (r: CostReportRow) => (r.kind === 'markup' ? 'budget-top-markup' : ''),
      emptyMessage: 'No categories yet',
      columns: [
        { field: 'section', header: 'Section', width: 170, filter: 'set' },
        { field: 'category', header: 'Category', width: 190, filter: 'set' },
        { field: 'number', header: '#', width: 75 },
        {
          field: 'name', header: 'Account', width: window.innerWidth < 640 ? 170 : 210,
          tooltip: (_v: unknown, d?: CostReportRow) => (leafish(d) ? 'Tap to find it in the budget table' : ''),
        },
        money('budget', 'Budget', { headerTooltip: 'The estimate in the baseline version' }),
        money('actual', 'Actual', {
          headerTooltip: 'Spent so far: approved and paid expenses (petty cash receipts too), plus any actual typed on the account',
          render: ({ value, data: d }: { value: unknown; data?: CostReportRow }) => {
            const text = cash(value);
            if (!text || !leafish(d) || !Number(value) || !d!.accountId) return gridEsc(text);
            return gridOpenHtml(gridEsc(text), { to: itemPath.actual(projectId, d!.accountId, label(d!), undefined, fullRef.current), title: `See the expenses in ${label(d!)} on the Spending page` }, true);
          },
        }),
        money('committed', 'Committed', {
          headerTooltip: 'What approved purchase orders still have open (not yet billed)',
          render: ({ value, data: d }: { value: unknown; data?: CostReportRow }) => {
            const text = cash(value);
            if (!text || !leafish(d) || !Number(value) || !d!.accountId) return gridEsc(text);
            return gridOpenHtml(gridEsc(text), { to: itemPath.committed(projectId, d!.accountId, label(d!), undefined, fullRef.current), title: `See the purchase orders in ${label(d!)} on the Spending page` }, true);
          },
        }),
        money('toComplete', 'To complete', {
          width: 140, parse: parseCell, inputMode: 'text',
          editable: (d: CostReportRow) => canEdit && !!d?.typable,
          headerTooltip: 'Estimate to complete: what\'s still to spend. Automatic (grey) is what\'s left of the budget; double-tap to type your own, clear it to go back to automatic',
          render: ({ value, data: d }: { value: unknown; data?: CostReportRow }) => {
            const text = gridEsc(cash(value));
            if (!d || !text || !d.typable) return text;
            return d.typed != null ? `<span class="cost-typed">${text}</span>` : `<span class="cost-auto">${text}</span>`;
          },
          tooltip: (_v: unknown, d?: CostReportRow) => (!d?.typable ? '' : d.typed != null ? 'Typed by a budget manager. Clear it to go back to automatic' : 'Automatic: the budget less actual and committed'),
        }),
        money('projected', 'Projected', { width: 130, cellClass: () => 'font-semibold', headerTooltip: 'Actual + committed + to complete: what it\'s going to cost' }),
        money('overUnder', 'Over / under', { width: 140, cellClass: red, groupCellClass: true, headerTooltip: 'Budget minus projected. Red means it\'s heading over budget' }),
        {
          field: 'used', header: 'Used', type: 'number', width: 150, format: (v: unknown) => (v == null ? '' : `${v}%`),
          // A bar, as on the Budget page: amber at the warning level, red when over.
          render: ({ value, data: d }: { value: unknown; data?: CostReportRow }) => {
            if (value == null || value === '') return '';
            const n = Number(value), l = levelOf(d);
            return `<span class="used-cell ${l ?? ''}"><span class="track"><i style="width:${Math.max(0, Math.min(100, n))}%"></i></span><b>${gridEsc(`${Math.round(n)}%`)}</b></span>`;
          },
          headerTooltip: 'Actual and committed as a share of the budget. Amber at the budget alerts\' warning level (80% unless changed), red at the over level',
          cellClass: ({ data: d }: { data?: CostReportRow }) => {
            const l = levelOf(d);
            return l === 'over' ? 'budget-over' : l === 'warn' ? 'budget-warn' : '';
          },
          tooltip: (_v: unknown, d?: CostReportRow) => {
            const l = levelOf(d);
            if (!l) return '';
            const { warn, over } = levelsRef.current;
            return l === 'over' ? (d!.budget ? `At or past ${over}% of its budget` : 'Spending with no budget') : `At or past ${warn}% of its budget`;
          },
          totalValue: (shown: CostReportRow[]) => {
            const c = shown.filter((r) => r.counted && r.kind !== 'markup');
            const b = c.reduce((n, r) => n + (r.budget ?? 0), 0);
            return b ? Math.round((c.reduce((n, r) => n + (r.actual ?? 0) + (r.committed ?? 0), 0) / b) * 1000) / 10 : null;
          },
        },
      ],
    };
  }, [canEdit, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tapping an account's name finds it in Budget detail. `display` and `visible` are lattice-grid internals.
  const onRange = (r: { r1: number; c1: number }) => {
    if (fullRef.current) return;
    const g = gridRef.current as unknown as { display?: { node?: { data?: CostReportRow } }[]; visible?: { id: string }[] } | null;
    const col = g?.visible?.[r.c1]?.id;
    const d = g?.display?.[r.r1]?.node?.data;
    if ((col === 'name' || col === 'number') && d?.accountId) onOpen(d.accountId);
  };

  async function onCellChanged(e: { data: CostReportRow; column: string; newValue: unknown }) {
    const row = byId.current.get(e.data.id) ?? e.data;
    if (e.column !== 'toComplete' || !row.accountId || !row.typable || !canEdit) { await reload(); return; }
    const text = e.newValue == null ? '' : String(e.newValue).trim();
    const n = text ? parseMoney(text) : null;
    if (text && (n == null || n < 0)) { setError('Type an amount of 0 or more, or clear it to go back to automatic.'); await reload(); return; }
    setError(null);
    await run(() => api.updateBudgetAccount(row.accountId!, { to_complete: n }));
  }

  const near = rows.filter((r) => levelOf(r) === 'warn').length;
  const total = report?.total;
  const pctOff = total && total.budget ? Math.abs(Math.round((total.overUnder / total.budget) * 1000) / 10) : 0;
  const contingency = report ? report.rows.filter((r) => r.kind === 'markup' && /contingenc/i.test(r.name)).reduce((n, r) => n + (r.budget ?? 0), 0) : 0;
  const sub = report?.rows.find((r) => r.id === 'sub');
  const contingencyLeft = Math.max(0, contingency + Math.min(0, sub?.overUnder ?? 0));
  const summary = total ? `As of ${shortDate(new Date().toISOString().slice(0, 10))} · projected final cost is ${total.overUnder < 0
    ? `${pctOff}% over budget${contingency && contingency >= -(sub?.overUnder ?? 0) ? ', covered by contingency' : ''}`
    : total.overUnder > 0 ? `${pctOff}% under budget` : 'on budget'}` : undefined;

  return (
    <Section id="budget.costReport" title="Cost report" summary={summary} bodyClassName="flex flex-col gap-3"
      actions={report && <button type="button" className="btn-link min-h-11 underline" onClick={printCostReport}
        title="Print the whole cost report, or save it as a PDF to share">
        <span className="sm:hidden">Print / PDF</span><span className="hidden sm:inline">Print or save as PDF</span>
      </button>}>
      {report && total && <CostKpis report={report} total={total} fmt={fmt} contingency={contingency} contingencyLeft={contingencyLeft} />}
      {report && <SectionBars rows={report.rows} fmt={fmt} />}
      <TableHint more={<>
        Projected is Actual + Committed + To complete; Over / under is Budget minus Projected, red when it's heading over. Actual includes petty cash receipts once they're approved.{' '}
        To complete starts out automatic (grey): what's left of the budget after actual and committed, never below zero. {canEdit ? 'Double-tap (or double-click) it to type your own when you know better, say three more days of a rental; clear it to go back to automatic.' : 'Budget managers can type their own.'}{' '}
        Accounts are grouped by section and category, each group adding up its accounts; drag a column header into the bar above the table to group by it, or a group out of the bar to stop. Type in the boxes under the headers to filter (e.g. {'<0'} under Over / under for what's heading over). The Total row adds up what's showing (categories without a section aren't counted).{' '}
        % used turns amber when an account reaches the warning level of the budget alerts ({levels.warn != null ? `${levels.warn}%` : 'off'}) and red at the over level ({levels.over}%); see Budget alerts below.{' '}
        Markups (contingency, fees) are projected as the same percent of the projected cost. Tap a name to find it in the budget table, or an amount's arrow to see its expenses or purchase orders.
      </>}>
        The baseline budget against what each account is now going to cost.
      </TableHint>
      {!baseline && <p className="hint">No version is the baseline yet, so this compares with {detail.version.name}. Pick the approved budget in the version chip at the top, then tap <strong>Version actions</strong> and <strong>Make baseline</strong>.</p>}
      {needOther && <p className="hint">Budget is from the baseline, {baseline!.name} (you're looking at {detail.version.name}).</p>}
      {error && <p className="error">{error}</p>}
      {!report && !error && <p className="hint">Loading the baseline…</p>}
      {report && (
        <>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {near > 0 && levels.warn != null && <span className="task-pill task-pill-warn" title={`Actual and committed at ${levels.warn}% or more of the budget`}>{near} at {levels.warn}%+</span>}
            {report.over > 0 && <span className="task-pill task-pill-blocked">{report.over} heading over</span>}
          </div>
          {/* The cost report in a printed layout, printed or saved as a PDF. */}
          <CostReportDocument rows={report.rows} fmt={fmt} companyName={project.company.name} projectName={project.name}
            baselineName={(baseline ?? detail.version).name} currency={(baseline ?? detail.version).currency} />
          <div ref={wrapRef}>
          <FullScreenTable fs={fs} title="Cost report" summary={summary} messages={error && <p className="error">{error}</p>}>
              {(t) => (
                <LatticeGrid stateId="budget.costReport" options={options} rows={rows} columnsTarget={t.columnsTarget} reveal={reveal}
                  height={t.height ?? gridHeight(190, rows.length + 12, 900)}
                  onReady={(g) => { gridRef.current = g; }} on={{ rangeChanged: onRange, cellValueChanged: onCellChanged }} />
              )}
          </FullScreenTable>
          </div>
        </>
      )}
    </Section>
  );
}

/** The cost report at a glance: four tiles (Material design). */
function CostKpis({ report, total, fmt, contingency, contingencyLeft }: {
  report: { leaves: CostReportRow[]; over: number }; total: CostFigures; fmt: (n: number) => string; contingency: number; contingencyLeft: number;
}) {
  const overNames = report.leaves.filter((r) => r.kind !== 'markup' && (r.overUnder ?? 0) < 0).map((r) => r.name);
  const tiles: [string, string, string, string?][] = [
    ['Projected final', fmt(total.projected), 'Actual + committed + estimate to complete'],
    ['Variance', total.overUnder < 0 ? `-${fmt(-total.overUnder)}` : fmt(total.overUnder), 'Budget minus projected', total.overUnder < 0 ? 'bad' : undefined],
    ['Over their line', `${report.over} ${report.over === 1 ? 'line' : 'lines'}`, overNames.slice(0, 2).join(', ') + (overNames.length > 2 ? '…' : '') || 'Nothing heading over'],
    ['Contingency left', fmt(contingencyLeft), !contingency ? 'No contingency markup' : contingencyLeft >= contingency ? 'Untouched so far' : `${fmt(contingency - contingencyLeft)} of it needed`],
  ];
  return (
    <div className="kpis">
      {tiles.map(([label, value, note, tone]) => (
        <div key={label} className={`kpi ${tone ?? ''}`}><span className="lbl">{label}</span><span className="val">{value}</span><span className="note">{note}</span></div>
      ))}
    </div>
  );
}

/** Budget against projected for each top sheet section, as bars on one scale. */
function SectionBars({ rows, fmt }: { rows: CostReportRow[]; fmt: (n: number) => string }) {
  const sections = rows.filter((r) => r.kind === 'subtotal' && r.id.startsWith('t:') && r.id !== 't:none' && (r.budget || r.projected));
  if (!sections.length) return null;
  const max = Math.max(...sections.map((r) => Math.max(r.budget ?? 0, r.projected ?? 0))) || 1;
  const w = (n: number | undefined) => `${Math.max(0, ((n ?? 0) / max) * 100)}%`;
  return (
    <Section id="budget.costBars" level="h4" title="Budget vs. projected, by section" summary="Bars share one scale">
      <div className="cost-legend" aria-hidden="true">
        <span><i className="cb-spent" />Spent</span><span><i className="cb-committed" />Committed</span><span><i className="cb-left" />Estimate to complete</span><span><i className="cb-line" />budget line</span>
      </div>
      <ul className="cost-bars">
        {sections.map((r) => {
          const over = (r.overUnder ?? 0) < 0;
          return (
            <li key={r.id}>
              <div className="cost-bar-head">
                <span className="font-medium">{r.name.replace(/^Total /, '')}</span>
                <span className="text-muted">{fmt(r.projected ?? 0)} projected · {fmt(r.budget ?? 0)} budget{over && <strong className="text-danger"> · {fmt(-(r.overUnder ?? 0))} over</strong>}</span>
              </div>
              <div className="cost-bar" role="img" aria-label={`${r.name}: spent ${fmt(r.actual ?? 0)}, committed ${fmt(r.committed ?? 0)}, to complete ${fmt(r.toComplete ?? 0)}, budget ${fmt(r.budget ?? 0)}`}>
                <span className="cb-spent" style={{ width: w(r.actual) }} />
                <span className="cb-committed" style={{ width: w(r.committed) }} />
                <span className="cb-left" style={{ width: w(r.toComplete) }} />
                <i className="cb-line" style={{ left: w(r.budget) }} />
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
