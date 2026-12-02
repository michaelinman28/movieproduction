import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { BUDGET_STATUSES } from '../../lib/budgetMath';
import { labelOf, longDate } from '../../lib/format';

/** Safari's engine (iPad, iPhone, Mac Safari) keeps its own page margins when printing (see PrintButtons). */
const isWebKit = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Firefox|Edg\//.test(navigator.userAgent);

/** One row of the top sheet, as the Top sheet table shows it. */
export interface TopSheetDocRow {
  id: string;
  kind: 'section' | 'category' | 'subtotal' | 'markup' | 'total';
  number: string; name: string;
  estimate: number | null; actual: number | null; variance: number | null;
  committed?: number | null; remaining?: number | null;
  share: number | null;
}

/**
 * Print (or save as PDF) the budget's top sheet. Only the top sheet goes to paper (the app is
 * hidden, html[data-print='topsheet']), as with a purchase order (see printPo).
 */
export function printTopSheet() {
  const root = document.documentElement;
  root.dataset.print = 'topsheet';
  root.dataset.printEngine = isWebKit() ? 'webkit' : 'standard';
  let style = document.getElementById('topsheet-page');
  if (!style) {
    style = document.createElement('style');
    style.id = 'topsheet-page';
    document.head.appendChild(style);
  }
  style.textContent = isWebKit() ? '@page { size: letter; margin: 0.5in; }' : '@page { size: letter; margin: 0; }';
  window.print();
}

/**
 * The top sheet in a printed layout, for print and PDF: the company and project, the version
 * (its status, estimate date, and whether it's the baseline or locked), then each section's
 * categories with estimate, actual and variance (and committed and remaining once there are
 * purchase orders), section totals, markups and the grand total.
 */
export function TopSheetDocument({ rows, fmt, companyName, projectName, version, showCommitted }: {
  rows: TopSheetDocRow[]; fmt: (n: number | null | undefined) => string; companyName: string; projectName: string;
  version: { name: string; status: string; is_baseline: boolean; locked: boolean; currency: string; estimate_date: string | null };
  showCommitted: boolean;
}) {
  // Printing from the browser's own menu (Ctrl+P / ⌘P, or Share on an iPad) on the Budget page prints the top sheet too.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.print = 'topsheet';
    root.dataset.printEngine = isWebKit() ? 'webkit' : 'standard';
    return () => {
      if (root.dataset.print === 'topsheet') { delete root.dataset.print; delete root.dataset.printEngine; }
      document.getElementById('topsheet-page')?.remove();
    };
  }, []);
  const money = (v: number | null | undefined) => (v == null ? '' : fmt(v));
  const today = new Date();
  const printed = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const notes = [version.is_baseline ? 'Baseline' : '', version.locked ? 'Locked' : ''].filter(Boolean).join(', ');
  const cols = showCommitted ? 8 : 6;
  return createPortal(
    <div className="po-print ts-print" aria-hidden="true">
      <div className="po-doc ts-doc">
        <header className="po-doc-head">
          <div>
            <p className="po-doc-company">{companyName}</p>
            <p>{projectName}</p>
          </div>
          <div className="po-doc-title">
            <h1>Budget top sheet</h1>
            <table>
              <tbody>
                <tr><th>Version</th><td>{version.name}{notes ? ` (${notes})` : ''}</td></tr>
                <tr><th>Status</th><td>{labelOf(BUDGET_STATUSES, version.status)}</td></tr>
                {version.estimate_date && <tr><th>Estimate date</th><td>{longDate(version.estimate_date)}</td></tr>}
                <tr><th>Printed</th><td>{longDate(printed)}</td></tr>
              </tbody>
            </table>
          </div>
        </header>
        <table className="po-doc-lines ts-doc-lines">
          <thead>
            <tr>
              <th>#</th><th>Category</th>
              <th className="po-doc-num">Estimate</th><th className="po-doc-num">Actual</th><th className="po-doc-num">Variance</th>
              {showCommitted && <><th className="po-doc-num">Committed</th><th className="po-doc-num">Remaining</th></>}
              <th className="po-doc-num">%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => r.kind === 'section' ? (
              <tr key={r.id} className="ts-section"><th colSpan={cols}>{r.name}</th></tr>
            ) : (
              <tr key={r.id} className={`ts-${r.kind}`}>
                <td>{r.number}</td>
                <td>{r.name}</td>
                <td className="po-doc-num">{money(r.estimate)}</td>
                <td className="po-doc-num">{money(r.actual)}</td>
                <td className={`po-doc-num ${r.variance != null && r.variance < 0 ? 'ts-over' : ''}`}>{money(r.variance)}</td>
                {showCommitted && <>
                  <td className="po-doc-num">{money(r.committed)}</td>
                  <td className={`po-doc-num ${r.remaining != null && r.remaining < 0 ? 'ts-over' : ''}`}>{money(r.remaining)}</td>
                </>}
                <td className="po-doc-num">{r.share == null ? '' : `${r.share}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ts-doc-note">
          Amounts in {version.currency}. Variance is estimate less actual{showCommitted ? '; Committed is what approved purchase orders still have open, and Remaining is estimate less actual and committed' : ''}. Categories without a section aren't in the total.
        </p>
        <footer className="po-doc-foot">{companyName} · {projectName} · Top sheet, {version.name}</footer>
      </div>
    </div>,
    document.body,
  );
}
