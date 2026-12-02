import { useEffect, useMemo, useRef, useState } from 'react';
import { LatticeGrid, gridEsc, gridHeight, gridOpenHtml } from '../LatticeGrid';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import { FullScreenTable, useTableFullScreen } from '../FullScreenTable';
import { api, type BudgetVersionDetail } from '../../lib/api';
import { budgetTotals, parseCell, parseMoney } from '../../lib/budgetMath';
import { costReport, type CostReportRow } from '../../lib/costReport';
import { errorText } from '../../lib/format';
import { itemPath } from '../../lib/links';
import type { BudgetCtx } from './context';
import { CostReportDocument, printCostReport } from './CostReportDocument';
import { useProject } from '../../pages/project/ProjectLayout';

type Show = 'all' | 'categories' | 'over';
const SHOW_KEY = 'mp-cost-report-show';
const readShow = (): Show => { try { const v = localStorage.getItem(SHOW_KEY); return v === 'categories' || v === 'over' ? v : 'all'; } catch { return 'all'; } };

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

  // Show: every account, the categories (their groups folded), or only what's heading over.
  const [show, setShowState] = useState<Show>(readShow);
  const showRef = useRef(show);
  showRef.current = show;
  const setShow = (s: Show) => { setShowState(s); try { localStorage.setItem(SHOW_KEY, s); } catch { /* storage unavailable */ } };
  /** The table's rows: accounts (grouped in the table by section and category) and markups. */
  const rows = useMemo(() => {
    const all = report?.leaves ?? [];
    return show === 'over' ? all.filter((r) => r.kind !== 'markup' && (r.overUnder ?? 0) < 0) : all;
  }, [report, show]);
  /** The printed report: sections, categories, accounts and totals, as Show picks. */
  const printRows = useMemo(() => {
    const all = report?.rows ?? [];
    if (show === 'categories') return all.filter((r) => r.kind !== 'account');
    if (show === 'over') return all.filter((r) => ((r.kind === 'category' || r.kind === 'account') && (r.overUnder ?? 0) < 0) || r.kind === 'total');
    return all;
  }, [report, show]);
  const byId = useRef(new Map<string, CostReportRow>());
  byId.current = new Map(rows.map((r) => [r.id, r]));

  const fs = useTableFullScreen('mp-cost-report-full', { what: 'cost report', section: 'budget.costReport', refresh: reload });
  const gridRef = useRef<LatticeGridInstance<CostReportRow> | null>(null);
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;
  const fullRef = useRef(fs.full);
  fullRef.current = fs.full;

  // Categories only folds the category groups and leaves the sections open; the others open every
  // group. `_walkGroups`, `expandState`, `_flatten` and `_afterModelChange` are lattice-grid internals.
  const fold = () => {
    const g = gridRef.current as unknown as { _walkGroups?: (fn: (n: { id: string; level: number }) => void) => void; expandState?: Map<string, boolean>; _flatten?: () => void; _afterModelChange?: () => void } | null;
    if (!g?._walkGroups || !g.expandState) return;
    const cats = showRef.current === 'categories';
    g._walkGroups((n) => g.expandState!.set(n.id, !cats || n.level < 1));
    g._flatten?.();
    g._afterModelChange?.();
  };
  useEffect(() => { fold(); }, [show, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  // The Show picker sits in the table's toolbar, by Refresh and Full screen (in full screen too).
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onChange = (e: Event) => {
      const t = e.target as HTMLSelectElement;
      if (t.matches?.('[data-cost-show]')) setShow(t.value as Show);
    };
    box.addEventListener('change', onChange);
    return () => box.removeEventListener('change', onChange);
  });

  const options = useMemo(() => {
    const cash = (v: unknown) => (v == null || v === '' ? '' : fmtRef.current(Number(v)));
    const label = (d: CostReportRow) => `${d.number ? `${d.number} ` : ''}${d.name}`.trim();
    const red = ({ value }: { value: unknown }) => (Number(value) < 0 ? 'budget-over' : '');
    const leafish = (d?: CostReportRow) => d?.kind === 'category' || d?.kind === 'account';
    const sum = (k: keyof CostReportRow) => (shown: CostReportRow[]) => shown.filter((r) => r.counted).reduce((n, r) => n + (Number(r[k]) || 0), 0);
    const opt = (v: Show, text: string) => `<option value="${v}"${showRef.current === v ? ' selected' : ''}>${text}</option>`;
    const money = (field: keyof CostReportRow, header: string, extra: Record<string, unknown> = {}) => ({
      field, header, type: 'number', width: 125, format: cash, aggregate: 'sum', totalValue: sum(field), ...extra,
    });
    return {
      rowId: (r: CostReportRow) => r.id,
      toolbar: {},
      toolbarEnd: `<label class="cost-show"><span class="sr-only">Show</span><select class="field" data-cost-show aria-label="Show" title="What the cost report shows">${opt('all', 'All accounts')}${opt('categories', 'Categories only')}${opt('over', 'Heading over')}</select></label>`,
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
      emptyMessage: showRef.current === 'over' ? 'Nothing is heading over budget' : 'No categories yet',
      columns: [
        { field: 'section', header: 'Section', width: 170, filter: 'set' },
        { field: 'category', header: 'Category', width: 190, filter: 'set' },
        { field: 'number', header: '#', width: 75 },
        {
          field: 'name', header: 'Account', width: window.innerWidth < 640 ? 170 : 210,
          tooltip: (_v: unknown, d?: CostReportRow) => (leafish(d) ? 'Tap to find it in Budget detail' : ''),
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
          field: 'used', header: '% used', type: 'number', width: 115, format: (v: unknown) => (v == null ? '' : `${v}%`), headerTooltip: 'Actual and committed as a share of the budget',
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

  const total = report?.total;
  const summary = total ? `Projected ${fmt(total.projected)} · ${total.overUnder < 0 ? `${fmt(-total.overUnder)} over` : `${fmt(total.overUnder)} under`}` : undefined;

  return (
    <Section id="budget.costReport" title="Cost report" summary={summary} bodyClassName="flex flex-col gap-2">
      <TableHint more={<>
        Projected is Actual + Committed + To complete; Over / under is Budget minus Projected, red when it's heading over. Actual includes petty cash receipts once they're approved.{' '}
        To complete starts out automatic (grey): what's left of the budget after actual and committed, never below zero. {canEdit ? 'Double-tap (or double-click) it to type your own when you know better, say three more days of a rental; clear it to go back to automatic.' : 'Budget managers can type their own.'}{' '}
        Accounts are grouped by section and category, each group adding up its accounts; drag a column header into the bar above the table to group by it, or a group out of the bar to stop. Type in the boxes under the headers to filter. The Total row adds up what's showing (categories without a section aren't counted).{' '}
        Markups (contingency, fees) are projected as the same percent of the projected cost. Tap a name to find it in Budget detail, or an amount's arrow to see its expenses or purchase orders.
      </>}>
        The baseline budget against what each account is now going to cost.
      </TableHint>
      {!baseline && <p className="hint">No version is the baseline yet, so this compares with {detail.version.name}. Tap <strong>Make baseline</strong> under Version on the approved budget.</p>}
      {needOther && <p className="hint">Budget is from the baseline, {baseline!.name} (you're looking at {detail.version.name}).</p>}
      {error && <p className="error">{error}</p>}
      {!report && !error && <p className="hint">Loading the baseline…</p>}
      {report && (
        <>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {report.over > 0 && <span className="task-pill task-pill-blocked">{report.over} heading over</span>}
            <button type="button" className="btn-link min-h-11 underline" onClick={printCostReport}
              title="Print the cost report as Show picks, or save it as a PDF to share">
              <span className="sm:hidden">Print / PDF</span><span className="hidden sm:inline">Print or save as PDF</span>
            </button>
          </div>
          {/* The cost report in a printed layout, printed or saved as a PDF. */}
          <CostReportDocument rows={printRows} fmt={fmt} companyName={project.company.name} projectName={project.name}
            baselineName={(baseline ?? detail.version).name} currency={(baseline ?? detail.version).currency}
            filtered={show === 'categories' ? 'Categories only' : show === 'over' ? 'Heading over' : null} />
          <div ref={boxRef} className="contents">
            <FullScreenTable fs={fs} title="Cost report" summary={summary} messages={error && <p className="error">{error}</p>}>
              {(t) => (
                <LatticeGrid stateId="budget.costReport" options={options} rows={rows} columnsTarget={t.columnsTarget}
                  height={t.height ?? gridHeight(190, rows.length + 12, 900)}
                  onReady={(g) => { gridRef.current = g; fold(); }} on={{ rangeChanged: onRange, cellValueChanged: onCellChanged }} />
              )}
            </FullScreenTable>
          </div>
        </>
      )}
    </Section>
  );
}
