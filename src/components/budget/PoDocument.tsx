import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { PurchaseOrder, Vendor } from '../../lib/api';
import { PO_STATUSES, money } from '../../lib/budgetMath';
import { labelOf, longDate } from '../../lib/format';
import { notePlain } from '../../lib/mentions';
import { poNumber } from '../../lib/spending';

/** Safari's engine (iPad, iPhone, Mac Safari) keeps its own page margins when printing (see PrintButtons). */
const isWebKit = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Firefox|Edg\//.test(navigator.userAgent);

/**
 * Print (or save as PDF) the purchase order that's open. Only the PO goes to paper (the
 * app is hidden, html[data-print='po']). Other browsers print with no page margin, so they
 * add no header or footer of their own; the document keeps its own margin instead.
 */
export function printPo() {
  const root = document.documentElement;
  root.dataset.print = 'po';
  root.dataset.printEngine = isWebKit() ? 'webkit' : 'standard';
  let style = document.getElementById('po-page');
  if (!style) {
    style = document.createElement('style');
    style.id = 'po-page';
    document.head.appendChild(style);
  }
  style.textContent = isWebKit() ? '@page { size: letter; margin: 0.5in; }' : '@page { size: letter; margin: 0; }';
  window.print();
}

/**
 * A purchase order in the usual layout, for print and PDF: who it's from (the company and
 * project), the PO number and date, the vendor, one line with its account, the total, notes,
 * approval and a signature line. A PO not approved yet is marked as a draft.
 */
export function PoDocument({ po, vendor, companyName, projectName, account, line, requestedBy, approvedBy }: {
  po: PurchaseOrder; vendor: Vendor | undefined; companyName: string; projectName: string;
  account: string; line: string; requestedBy: string | null; approvedBy: string | null;
}) {
  // Printing from the browser's own menu (Ctrl+P / ⌘P, or Share on an iPad) prints the PO too.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.print = 'po';
    root.dataset.printEngine = isWebKit() ? 'webkit' : 'standard';
    return () => {
      if (root.dataset.print === 'po') { delete root.dataset.print; delete root.dataset.printEngine; }
      document.getElementById('po-page')?.remove();
    };
  }, []);
  const number = poNumber(po);
  const notes = notePlain(po.notes);
  const status = labelOf(PO_STATUSES, po.status);
  const draft = po.status === 'draft' || po.status === 'cancelled';
  return createPortal(
    <div className="po-print" aria-hidden="true">
      <div className="po-doc">
        {draft && <p className="po-doc-mark">{po.status === 'draft' ? 'Draft: not approved' : 'Cancelled'}</p>}
        <header className="po-doc-head">
          <div>
            <p className="po-doc-company">{companyName}</p>
            <p>{projectName}</p>
          </div>
          <div className="po-doc-title">
            <h1>Purchase order</h1>
            <table>
              <tbody>
                <tr><th>PO number</th><td>{number}</td></tr>
                <tr><th>Date</th><td>{longDate(po.issued_on)}</td></tr>
                <tr><th>Status</th><td>{status}</td></tr>
              </tbody>
            </table>
          </div>
        </header>
        <section className="po-doc-parties">
          <div>
            <h2>Vendor</h2>
            {vendor ? (
              <>
                <p className="po-doc-strong">{vendor.name}</p>
                {vendor.contact_name && <p>Attn: {vendor.contact_name}</p>}
                {vendor.address && <p>{vendor.address}</p>}
                {vendor.phone && <p>{vendor.phone}</p>}
                {vendor.email && <p>{vendor.email}</p>}
              </>
            ) : <p>Not chosen yet</p>}
          </div>
          <div>
            <h2>Bill to</h2>
            <p className="po-doc-strong">{companyName}</p>
            <p>Production: {projectName}</p>
            {requestedBy && <p>Requested by {requestedBy}</p>}
          </div>
        </section>
        <table className="po-doc-lines">
          <thead>
            <tr><th>Description</th><th>Account</th><th className="po-doc-num">Amount</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>{po.description}</td>
              <td>{account || '—'}{line && <><br /><span className="po-doc-muted">{line}</span></>}</td>
              <td className="po-doc-num">{money(Number(po.amount))}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr><th colSpan={2}>Total</th><td className="po-doc-num">{money(Number(po.amount))}</td></tr>
          </tfoot>
        </table>
        {notes && (
          <section className="po-doc-notes">
            <h2>Notes</h2>
            <p>{notes}</p>
          </section>
        )}
        <section className="po-doc-terms">
          <p>Please put {number} on every invoice and delivery note for this order. Amounts include tax. Bills over the total need a new or revised purchase order.</p>
        </section>
        <section className="po-doc-sign">
          <div>
            <p className="po-doc-line">{approvedBy ?? ''}</p>
            <p>Authorized by{po.approved_at ? `, ${longDate(po.approved_at.slice(0, 10))}` : ''}</p>
          </div>
          <div>
            <p className="po-doc-line" />
            <p>Vendor acceptance and date</p>
          </div>
        </section>
        <footer className="po-doc-foot">{companyName} · {number}</footer>
      </div>
    </div>,
    document.body,
  );
}
