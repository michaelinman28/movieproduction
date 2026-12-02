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
  style.textContent = isWebKit() ? '@page { size: letter; margin: 0.5in; }' : '@page { size: letter; margin: 0; }';
  const restore = () => {
    if (root.dataset.print === 'costreport') { if (before) root.dataset.print = before; else delete root.dataset.print; }
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  window.print();
}

/**
 * The cost report in a printed layout, for print and PDF: the company and project, the
 * baseline it compares with and the date, then the rows the report is showing (its Show
 * choice), with section totals, markups and the grand total.
 */
export function CostReportDocument({ rows, fmt, companyName, projectName, baselineName, currency, filtered }: {
  rows: CostReportRow[]; fmt: (n: number | null | undefined) => string; companyName: string; projectName: string;
  baselineName: string; currency: string; filtered: string | null;
}) {
  const money = (v: number | null | undefined) => (v == null ? '' : fmt(v));
  const today = new Date();
  const printed = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const anyTyped = rows.some((r) => r.typable && r.typed != null);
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
                {filtered && <tr><th>Showing</th><td>{filtered}</td></tr>}
                <tr><th>As of</th><td>{longDate(printed)}</td></tr>
              </tbody>
            </table>
          </div>
        </header>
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
            {rows.map((r) => r.kind === 'section' ? (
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
                <td className={`po-doc-num ${(r.overUnder ?? 0) < 0 ? 'ts-over' : ''}`}>{money(r.overUnder)}</td>
                <td className="po-doc-num">{r.used == null ? '' : `${r.used}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ts-doc-note">
          Amounts in {currency}. Budget is the {baselineName} version. Actual is approved and paid spending (petty cash included); Committed is what approved purchase orders still have open.
          Projected is actual + committed + to complete, and Over / under is budget less projected (red is over).
          {anyTyped ? ' * To complete typed by a budget manager; the others are what\'s left of the budget.' : ' To complete is what\'s left of the budget.'} Categories without a section aren't in the total.
        </p>
        <footer className="po-doc-foot">{companyName} · {projectName} · Cost report, {longDate(printed)}</footer>
      </div>
    </div>,
    document.body,
  );
}
