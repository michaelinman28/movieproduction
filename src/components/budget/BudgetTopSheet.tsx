import { useMemo, useRef } from 'react';
import { LatticeGrid, gridHeight } from '../LatticeGrid';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import type { BudgetCtx } from './context';
import { TopSheetDocument, printTopSheet } from './TopSheetDocument';
import { useProject } from '../../pages/project/ProjectLayout';
import { shortDate } from '../../lib/format';

interface TopRow {
  id: string;
  kind: 'section' | 'category' | 'subtotal' | 'markup' | 'total';
  number: string; name: string;
  estimate: number | null; actual: number | null; variance: number | null;
  /** What approved purchase orders still have open, and the estimate less actual and committed. */
  committed?: number | null; remaining?: number | null;
  /** Share of the grand total, in percent. */
  share: number | null;
  /** The category behind a row, to open it in the budget detail. */
  open?: string;
}

/**
 * The top sheet: each section's categories with their estimate, actual and variance, a
 * subtotal per section, the markups (contingency, fees) and the grand total. Read only;
 * tapping a category opens it in the budget detail below.
 */
export function BudgetTopSheet({ ctx, onOpen }: { ctx: BudgetCtx; onOpen: (id: string) => void }) {
  const { data, detail, totals, fmt } = ctx;
  const { project } = useProject();
  const rows = useMemo<TopRow[]>(() => {
    const out: TopRow[] = [];
    const grand = totals.grandTotal || 0;
    const share = (n: number) => (grand ? Math.round((n / grand) * 1000) / 10 : null);
    const sections = [...data.sections].sort((a, b) => a.sort_order - b.sort_order);
    const cats = data.accounts.filter((a) => !a.parent_id).sort((a, b) => a.sort_order - b.sort_order);
    // A category's Committed: on it, and on its accounts.
    const committedOf = (id: string) => data.accounts.filter((a) => a.id === id || a.parent_id === id).reduce((n, a) => n + (Number(a.committed) || 0), 0);
    const left = (e: number, a: number, c: number) => ({ committed: c || null, remaining: e - a - c });
    const groups: { id: string; name: string; cats: typeof cats; estimate: number; actual: number }[] = sections.map((s) => ({
      id: s.id, name: s.name, cats: cats.filter((c) => c.section_id === s.id),
      estimate: totals.section.get(s.id)?.estimate ?? 0, actual: totals.section.get(s.id)?.actual ?? 0,
    }));
    const loose = cats.filter((c) => !c.section_id || !sections.some((s) => s.id === c.section_id));
    if (loose.length) {
      groups.push({
        id: 'none', name: 'No section (not in the total)', cats: loose,
        estimate: loose.reduce((n, c) => n + (totals.estimate.get(c.id) ?? 0), 0), actual: loose.reduce((n, c) => n + (totals.actual.get(c.id) ?? 0), 0),
      });
    }
    for (const g of groups) {
      out.push({ id: `s:${g.id}`, kind: 'section', number: '', name: g.name, estimate: null, actual: null, variance: null, share: null });
      for (const c of g.cats) {
        const e = totals.estimate.get(c.id) ?? 0;
        const a = totals.actual.get(c.id) ?? 0;
        out.push({ id: `c:${c.id}`, kind: 'category', number: c.number ?? '', name: c.name, estimate: e, actual: a, variance: e - a, ...left(e, a, committedOf(c.id)), share: share(e), open: c.id });
      }
      const gc = g.cats.reduce((n, c) => n + committedOf(c.id), 0);
      out.push({ id: `t:${g.id}`, kind: 'subtotal', number: '', name: `Total ${g.name}`, estimate: g.estimate, actual: g.actual, variance: g.estimate - g.actual, ...left(g.estimate, g.actual, gc), share: share(g.estimate) });
    }
    // Committed on categories in a section (those without one aren't in the total, like their estimates).
    const allCommitted = cats.filter((c) => c.section_id && sections.some((x) => x.id === c.section_id)).reduce((n, c) => n + committedOf(c.id), 0);
    out.push({ id: 'sub', kind: 'subtotal', number: '', name: 'Subtotal', estimate: totals.subtotal, actual: totals.actualTotal, variance: totals.subtotal - totals.actualTotal, ...left(totals.subtotal, totals.actualTotal, allCommitted), share: share(totals.subtotal) });
    const sectionName = new Map(sections.map((s) => [s.id, s.name]));
    for (const m of [...detail.markups].sort((a, b) => a.sort_order - b.sort_order)) {
      const on = m.section_ids?.length ? m.section_ids.map((id) => sectionName.get(id)).filter(Boolean).join(', ') : 'all sections';
      const amt = totals.markup.get(m.id) ?? 0;
      out.push({ id: `m:${m.id}`, kind: 'markup', number: '', name: `${m.name} (${Number(m.percent)}% of ${on})`, estimate: amt, actual: null, variance: null, share: share(amt) });
    }
    out.push({ id: 'grand', kind: 'total', number: '', name: 'Grand total', estimate: totals.grandTotal, actual: totals.actualTotal, variance: totals.grandTotal - totals.actualTotal, ...left(totals.grandTotal, totals.actualTotal, allCommitted), share: grand ? 100 : null });
    return out;
  }, [data, detail.markups, totals]);

  const gridRef = useRef<LatticeGridInstance<TopRow> | null>(null);
  // Tapping a category row opens it below. `display` is a lattice-grid internal.
  const onRange = (r: { r1: number }) => {
    const g = gridRef.current as unknown as { display?: { node?: { data?: TopRow } }[] } | null;
    const id = g?.display?.[r.r1]?.node?.data?.open;
    if (id) onOpen(id);
  };
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;
  /** Some purchase order is in the project: show Committed and Remaining. */
  const hasCommitted = data.accounts.some((a) => (a.po_count ?? 0) > 0 || Number(a.committed) > 0);
  const options = useMemo(() => {
    const money = (v: unknown) => (v == null ? '' : fmtRef.current(Number(v)));
    return {
      rowId: (r: TopRow) => r.id,
      toolbar: false, groupPanel: false, statusBar: false, floatingFilters: false,
      rowClass: (r: TopRow) => `budget-top-${r.kind}`,
      columns: [
        { field: 'number', header: '#', width: 80, sortable: false, filter: false },
        { field: 'name', header: 'Category', width: window.innerWidth < 640 ? 190 : 280, sortable: false, filter: false },
        { field: 'estimate', header: 'Estimate', type: 'number', width: 140, format: money, sortable: false, filter: false },
        { field: 'actual', header: 'Actual', type: 'number', width: 130, format: money, sortable: false, filter: false },
        {
          field: 'variance', header: 'Variance', type: 'number', width: 130, format: money, sortable: false, filter: false,
          cellClass: ({ value }: { value: unknown }) => (Number(value) < 0 ? 'budget-over' : ''),
        },
        ...(hasCommitted ? [
          { field: 'committed', header: 'Committed', type: 'number', width: 130, format: money, sortable: false, filter: false, headerTooltip: 'Open on approved purchase orders' },
          {
            field: 'remaining', header: 'Remaining', type: 'number', width: 130, format: money, sortable: false, filter: false,
            cellClass: ({ value }: { value: unknown }) => (Number(value) < 0 ? 'budget-over' : ''), headerTooltip: 'Estimate minus actual and committed',
          },
        ] : []),
        { field: 'share', header: '% of total', type: 'number', width: 105, format: (v: unknown) => (v == null ? '' : `${v}%`), sortable: false, filter: false },
      ],
    };
  }, [hasCommitted]);

  return (
    <Section id="budget.topSheet" title="Top sheet" summary={`${detail.version.name}${detail.version.locked ? ` · locked ${shortDate(detail.version.updated_at.slice(0, 10))}` : ''} · ${fmt(totals.grandTotal)}`} bodyClassName="flex flex-col gap-2"
      actions={<button type="button" className="btn-link min-h-11 underline" onClick={printTopSheet}
        title="Print the top sheet, or save it as a PDF to share">
        <span className="sm:hidden">Print / PDF</span><span className="hidden sm:inline">Print or save as PDF</span>
      </button>}>
      <TableHint more="Each category's estimate is the sum of its accounts. Markups (such as contingency) are a percent of the sections they're set on, in Markups below. Categories without a section aren't counted in the total.">
        The budget at a glance. Tap a category to find it in the budget table.
      </TableHint>
      {/* The top sheet in a printed layout, printed or saved as a PDF. */}
      <TopSheetDocument rows={rows} fmt={fmt} companyName={project.company.name} projectName={project.name} version={detail.version} showCommitted={hasCommitted} />
      <div className="card topsheet-doc">
        <div className="topsheet-doc-head">
          <div className="min-w-0">
            <p className="topsheet-eyebrow">{project.company.name}</p>
            <p className="topsheet-title">{project.name} · Budget top sheet</p>
            <p className="hint">{[data.shoot_days ? `${data.shoot_days} shoot ${data.shoot_days === 1 ? 'day' : 'days'}` : '', detail.version.name, detail.version.locked ? 'locked' : ''].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="text-right">
            <p className="topsheet-eyebrow">Grand total</p>
            <p className="topsheet-total">{fmt(totals.grandTotal)}</p>
          </div>
        </div>
        <LatticeGrid stateId="budget.topSheet" options={options} rows={rows} height={gridHeight(50, rows.length, 900)}
          onReady={(g) => { gridRef.current = g; }} on={{ rangeChanged: onRange }} />
      </div>
    </Section>
  );
}
