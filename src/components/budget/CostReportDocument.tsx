import { createPortal } from 'react-dom';
import { longDate } from '../../lib/format';
import type { CostReportRow } from '../../lib/costReport';

/** Safari's engine (iPad, iPhone, Mac Safari) keeps its own page margins when printing (see PrintButtons). */
const isWebKit = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Firefox|Edg\//.test(navigator.userAgent);

/**
 * Print (or save as PDF) the cost report. Only the report goes to paper (html[data-print='costreport']).
 * Afterwards the page goes back to printing the top sheet, which the browser's own Print menu
 * prints on the Budget page (see TopSheetDocument).
 */
export function printCostReport() {
  const root = document.documentElement;
  const before = root.dataset.print;
  root.dataset.print = 'costreport';
  root.dataset.printEngine = isWebKit() ? 'webkit' : 'standard';
  let style = document.getElementById('topsheet-page');
  if (!style) {
    style = document.createElement('style');
    style.id = 'topsheet-page';
    document.head.appendChild(style);
  }
  style.textContent = isWebKit() ? '@page { size: letter landscape; margin: 0.5in; }' : '@page { size: letter landscape; margin: 0; }';
  const restore = () => {
    if (root.dataset.print === 'costreport') { if (before) root.dataset.print = before; else delete root.dataset.print; }
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  window.print();
}

/** A row worth paper: any budget, spending, commitment or estimate to complete. */
function hasMoney(r: CostReportRow) {
  return [r.budget, r.actual, r.committed, r.toComplete, r.projected].some((n) => Math.abs(Number(n) || 0) > 0.004);
}

/**
 * The printed report leaves off empty accounts, empty categories, empty sections and
 * markups that come to nothing. Section totals, the subtotal and the grand total stay.
 */
function rowsForPrint(rows: CostReportRow[]) {
  const out: CostReportRow[] = [];
  let i = 0;
  while (i < rows.length) {
    const r = rows[i];
    if (r.kind === 'section') {
      const chunk: CostReportRow[] = [];
      i += 1;
      while (i < rows.length && rows[i].kind !== 'section' && rows[i].kind !== 'markup' && rows[i].id !== 'sub' && rows[i].kind !== 'total') {
        chunk.push(rows[i]);
        i += 1;
      }
      const body = chunk.filter((row) => row.kind !== 'subtotal' && hasMoney(row));
      const total = chunk.find((row) => row.kind === 'subtotal');
      if (body.length) out.push(r, ...body, ...(total ? [total] : []));
      continue;
    }
    if (r.kind === 'markup') { if (hasMoney(r)) out.push(r); i += 1; continue; }
    out.push(r);
    i += 1;
  }
  return out;
}

/**
 * The cost report in a printed layout, for print and PDF: landscape, the grand total
 * first, then the sections that have money. Accounts with nothing budgeted or spent
 * are left off.
 */
export function CostReportDocument({ rows, fmt, companyName, projectName, baselineName, currency }: {
  rows: CostReportRow[]; fmt: (n: number | null | undefined) => string; companyName: string; projectName: string;
  baselineName: string; currency: string;
}) {
  const money = (v: number | null | undefined) => (v == null ? '' : fmt(v));
  const variance = (v: number | null | undefined) => (v == null ? '' : v < 0 ? `(${fmt(-v)})` : fmt(v));
  const today = new Date();
  const printed = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const printedRows = rowsForPrint(rows);
  const grand = rows.find((r) => r.kind === 'total');
  const anyTyped = printedRows.some((r) => r.typable && r.typed != null);
  const omitted = rows.some((r) => (r.kind === 'account' || r.kind === 'category') && !hasMoney(r));
  return createPortal(
    <div className="po-print cr-print" aria-hidden="true">
      <div className="po-doc ts-doc cr-doc">
        <header className="po-doc-head">
          <div>
            <p className="po-doc-company">{companyName}</p>
            <p>{projectName}</p>
          </div>
          <div className="po-doc-title">
            <h1>Cost report</h1>
            <table>
              <tbody>
                <tr><th>Budget</th><td>{baselineName}</td></tr>
                <tr><th>As of</th><td>{longDate(printed)}</td></tr>
              </tbody>
            </table>
          </div>
        </header>
        {grand && (
          <p className={`cr-stand ${(grand.overUnder ?? 0) < 0 ? 'ts-over' : ''}`}>
            Projected {money(grand.projected)}
            {(grand.overUnder ?? 0) < 0 ? `, ${money(-(grand.overUnder ?? 0))} over` : (grand.overUnder ?? 0) > 0 ? `, ${money(grand.overUnder)} under` : ', on'} the {money(grand.budget)} budget.
            {' '}Actual {money(grand.actual)}, committed {money(grand.committed)}, to complete {money(grand.toComplete)}.
          </p>
        )}
        <table className="po-doc-lines ts-doc-lines">
          <thead>
            <tr>
              <th>#</th><th>Category / account</th>
              <th className="po-doc-num">Budget</th><th className="po-doc-num">Actual</th><th className="po-doc-num">Committed</th>
              <th className="po-doc-num">To complete</th><th className="po-doc-num">Projected</th><th className="po-doc-num">Over / under</th>
              <th className="po-doc-num">% used</th>
            </tr>
          </thead>
          <tbody>
            {printedRows.map((r) => r.kind === 'section' ? (
              <tr key={r.id} className="ts-section"><th colSpan={9}>{r.name}</th></tr>
            ) : (
              <tr key={r.id} className={r.kind === 'account' ? 'cr-account' : `ts-${r.kind}`}>
                <td>{r.number}</td>
                <td>{r.name}</td>
                <td className="po-doc-num">{money(r.budget)}</td>
                <td className="po-doc-num">{money(r.actual)}</td>
                <td className="po-doc-num">{money(r.committed)}</td>
                <td className="po-doc-num">{money(r.toComplete)}{r.typable && r.typed != null ? ' *' : ''}</td>
                <td className="po-doc-num">{money(r.projected)}</td>
                <td className={`po-doc-num ${(r.overUnder ?? 0) < 0 ? 'ts-over' : ''}`}>{variance(r.overUnder)}</td>
                <td className="po-doc-num">{r.used == null ? '' : `${r.used}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ts-doc-note">
          Amounts in {currency}. Budget is the {baselineName} version. Actual is approved and paid spending (petty cash included); Committed is what approved purchase orders still have open.
          Projected is actual + committed + to complete. Over / under is budget less projected, in red and in parentheses when over.
          {anyTyped ? ' * To complete typed by a budget manager; the others are what\'s left of the budget.' : ' To complete is what\'s left of the budget.'}
          {omitted ? ' Accounts with nothing budgeted or spent are left off; the totals still include them.' : ''} Categories without a section aren't in the total.
        </p>
        <footer className="po-doc-foot">{companyName} · {projectName} · Cost report, {longDate(printed)}</footer>
      </div>
    </div>,
    document.body,
  );
}
