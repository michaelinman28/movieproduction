import { useState } from 'react';
import type { Task } from '../lib/api';
import { assigneeEmails, copySummary, summaryMailto, summaryText, type SummaryContext } from '../lib/taskSummary';
import { sendFromApp, useEmailOn } from '../lib/email';
import { errorText } from '../lib/format';

/**
 * Shown when tasks are ticked in the task table: email a summary of them to the people
 * assigned (from the app, when it can send email) or from your own email app, or copy it
 * to paste into an email, chat or text.
 */
export function TaskSummaryBar({ chosen, ctx, onClear, all = false }: { chosen: Task[]; ctx: SummaryContext; onClear: () => void; /** Nothing ticked: every task in the list. */ all?: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const emails = assigneeEmails(chosen, ctx);
  const [toAssignees, setToAssignees] = useState(true);
  const summary = summaryText(chosen, ctx);
  // Some email apps cut off very long mailto links; copying always works.
  const long = summary.body.length > 1800;
  const emailOn = useEmailOn();
  // The app sends to the people assigned; to pick anyone else, use your own email app.
  const appSend = Boolean(emailOn && toAssignees && emails.length);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function sendSummary() {
    setSending(true); setResult(null); setCopied(null);
    try { setResult({ ok: true, text: await sendFromApp([{ to: emails, subject: summary.subject, text: summary.body }], { project_id: ctx.projectId }) }); }
    catch (e) { setResult({ ok: false, text: errorText(e) }); }
    setSending(false);
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-accent-soft p-3" role="region" aria-label="Send a summary of the ticked tasks">
      <p className="m-0 text-sm font-semibold">{all ? `All ${chosen.length} task${chosen.length === 1 ? '' : 's'} in the list (tick some to send fewer)` : `${chosen.length} task${chosen.length === 1 ? '' : 's'} ticked`}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {appSend
          ? <button type="button" className="btn" disabled={sending} onClick={sendSummary}>Email summary</button>
          : <a className="btn no-underline" href={summaryMailto(summary, toAssignees ? emails : [])}>Email summary</a>}
        <button type="button" className="btn btn-secondary" onClick={async () => { setResult(null); setCopied(await copySummary(summary)); }}>Copy summary</button>
        {appSend && <a className="btn-link min-h-11 text-sm" href={summaryMailto(summary, emails)}>Open in my email app</a>}
        <button type="button" className="btn-link min-h-11 text-sm" onClick={() => { setCopied(null); setResult(null); onClear(); }}>{all ? 'Close' : 'Clear ticks'}</button>
      </div>
      {emails.length > 0 && (
        <label className="check text-sm">
          <input type="checkbox" checked={toAssignees} onChange={(e) => setToAssignees(e.target.checked)} />
          Address the email to the {emails.length === 1 ? 'person' : `${emails.length} people`} assigned
        </label>
      )}
      {appSend && <p className="hint m-0">Email summary sends it from the app, under your name, to the people assigned. Untick the box to pick who it goes to in your own email app.</p>}
      {result && <p className={`${result.ok ? 'notice' : 'error'} m-0`}>{result.text}</p>}
      {long && !appSend && <p className="hint m-0">That's a long summary. If your email app cuts it short, use Copy summary and paste it in.</p>}
      {copied === true && <p className="hint m-0">Summary copied. Paste it into an email, chat or text.</p>}
      {copied === false && <p className="error m-0">Your browser didn't allow copying. Use Email summary instead.</p>}
    </div>
  );
}
