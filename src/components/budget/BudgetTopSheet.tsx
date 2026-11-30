import { useMemo, useRef } from 'react';
import { LatticeGrid, gridHeight } from '../LatticeGrid';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import type { BudgetCtx } from './context';

interface TopRow {
  id: string;
  kind: 'section' | 'category' | 'subtotal' | 'markup' | 'total';
  number: string; name: string;
  estimate: number | null; actual: number | null; variance: number | null;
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
  const rows = useMemo<TopRow[]>(() => {
    const out: TopRow[] = [];
    const grand = totals.grandTotal || 0;
    const share = (n: number) => (grand ? Math.round((n / grand) * 1000) / 10 : null);
    const sections = [...data.sections].sort((a, b) => a.sort_order - b.sort_order);
    const cats = data.accounts.filter((a) => !a.parent_id).sort((a, b) => a.sort_order - b.sort_order);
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
        out.push({ id: `c:${c.id}`, kind: 'category', number: c.number ?? '', name: c.name, estimate: e, actual: a, variance: e - a, share: share(e), open: c.id });
      }
      out.push({ id: `t:${g.id}`, kind: 'subtotal', number: '', name: `Total ${g.name}`, estimate: g.estimate, actual: g.actual, variance: g.estimate - g.actual, share: share(g.estimate) });
    }
    out.push({ id: 'sub', kind: 'subtotal', number: '', name: 'Subtotal', estimate: totals.subtotal, actual: totals.actualTotal, variance: totals.subtotal - totals.actualTotal, share: share(totals.subtotal) });
    const sectionName = new Map(sections.map((s) => [s.id, s.name]));
    for (const m of [...detail.markups].sort((a, b) => a.sort_order - b.sort_order)) {
      const on = m.section_ids?.length ? m.section_ids.map((id) => sectionName.get(id)).filter(Boolean).join(', ') : 'all sections';
      const amt = totals.markup.get(m.id) ?? 0;
      out.push({ id: `m:${m.id}`, kind: 'markup', number: '', name: `${m.name} (${Number(m.percent)}% of ${on})`, estimate: amt, actual: null, variance: null, share: share(amt) });
    }
    out.push({ id: 'grand', kind: 'total', number: '', name: 'Grand total', estimate: totals.grandTotal, actual: totals.actualTotal, variance: totals.grandTotal - totals.actualTotal, share: grand ? 100 : null });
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
        { field: 'share', header: '% of total', type: 'number', width: 105, format: (v: unknown) => (v == null ? '' : `${v}%`), sortable: false, filter: false },
      ],
    };
  }, []);

  return (
    <Section id="budget.topSheet" title="Top sheet" summary={fmt(totals.grandTotal)} bodyClassName="flex flex-col gap-2">
      <TableHint more="Each category's estimate is the sum of its accounts. Markups (such as contingency) are a percent of the sections they're set on, in Markups below. Categories without a section aren't counted in the total.">
        The budget at a glance. Tap a category to find it in Budget detail.
      </TableHint>
      <LatticeGrid stateId="budget.topSheet" options={options} rows={rows} height={gridHeight(50, rows.length, 900)}
        onReady={(g) => { gridRef.current = g; }} on={{ rangeChanged: onRange }} />
    </Section>
  );
}
