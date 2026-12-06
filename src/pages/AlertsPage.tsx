import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Section } from '../components/Section';
import { ALERTS_CHANGED } from '../components/AlertBell';
import { api, type Alert } from '../lib/api';
import { friendlyTime } from '../lib/activity';
import { errorText } from '../lib/format';
import { itemPath } from '../lib/links';
import { mentionPath } from '../lib/journal';
import { linkOut } from '../lib/backLink';
import { money } from '../lib/budgetMath';

/** Alerts are shown this many at a time; Show more loads the next ones. */
const PAGE = 5;

const changed = () => window.dispatchEvent(new Event(ALERTS_CHANGED));

/** Where an alert takes you. */
export function pathOf(a: Alert): string {
  if (!a.project_id) return '/';
  if (a.kind === 'task_assigned') return itemPath.task(a.project_id, a.item_id);
  if (a.kind === 'call_reminder') return itemPath.callSheet(a.project_id, a.item_id);
  if (isBudgetAlert(a)) return itemPath.costReport(a.project_id, a.item_id);
  if (a.kind === 'expense_submitted' || a.kind === 'expense_reviewed' || a.open?.kind === 'expense') return itemPath.expense(a.project_id, a.open?.id ?? a.item_id);
  if (a.open?.kind === 'purchase_order') return itemPath.purchaseOrder(a.project_id, a.open.id);
  if (a.open?.kind === 'petty_cash') return itemPath.pettyCash(a.project_id, a.open.id);
  if (a.open?.kind === 'funding') return itemPath.funding(a.project_id, a.open.id);
  if (a.kind === 'mentioned' && a.open?.kind === 'budget') return itemPath.budget(a.project_id, a.open.id);
  if (a.kind === 'mentioned' && a.open && a.open.kind !== 'journal') return mentionPath(a.project_id, a.open.kind, a.open.id) ?? '/';
  return itemPath.journal(a.project_id, a.open?.id ?? a.item_id);
}
// What a note you're mentioned in is on: "a note on the Scenes page", "a note about Rosa".
const noteOn: Record<string, string> = {
  task: 'a task note', scene: 'a scene note', character: 'a character note', element: 'an element note',
  shoot_day: 'a shoot day note', person: 'a team note', journal: 'a journal entry', budget: 'a budget note', expense: 'an expense note',
};
const isBudgetAlert = (a: Alert) => a.kind === 'budget_warning' || a.kind === 'budget_over' || a.kind === 'budget_projected';
export function sentence(a: Alert) {
  const who = a.actor.name ?? 'Someone';
  if (a.kind === 'budget_warning') return `Budget at ${a.budget?.warn ?? 80}% or more`;
  if (a.kind === 'budget_over') return a.budget && a.budget.budget <= 0 ? 'Spending with no budget' : `Budget at ${a.budget?.over ?? 100}% or more`;
  if (a.kind === 'budget_projected') return 'Projected to go over budget';
  if (a.kind === 'task_assigned') return `${who} assigned you a task`;
  if (a.kind === 'call_reminder') return `${who} asked you to confirm your call`;
  if (a.kind === 'expense_submitted') return `${who} submitted an expense for approval`;
  if (a.kind === 'expense_reviewed') {
    const did = a.expense_status === 'rejected' ? 'rejected' : a.expense_status === 'paid' ? 'marked paid' : 'approved';
    return `${who} ${did} your expense`;
  }
  if (a.kind === 'mentioned') return `${who} mentioned you in ${noteOn[a.open?.kind ?? ''] ?? 'a note'}`;
  return `${who} shared a journal entry with you`;
}

/** A budget alert's figures now: "$8,500 of $10,000 spent or committed (85%) · projected $10,300". */
function budgetLine(a: Alert) {
  const b = a.budget!;
  const used = b.actual + b.committed;
  const pct = b.budget > 0 ? ` (${Math.round((used / b.budget) * 100)}%)` : '';
  const head = b.budget > 0 ? `${money(used)} of ${money(b.budget)} spent or committed${pct}` : `${money(used)} spent or committed, no budget`;
  return a.kind === 'budget_projected' || b.projected > b.budget ? `${head} · projected ${money(b.projected)}` : head;
}

/**
 * Your alerts, newest first: open one to go to what it's about (which marks it read),
 * mark any read or unread again, or mark them all read. Opens on Unread when there are
 * any, else on All. Shows 5 at a time, with Show more for the next 5.
 */
export function AlertsPage() {
  // How many there are: unread, and in all (for the buttons and the first choice).
  const [counts, setCounts] = useState<{ unread: number; total: number } | null>(null);
  // null until the counts pick: Unread if there are any, else All.
  const [pick, setOnlyUnread] = useState<boolean | null>(null);
  // The alerts loaded so far (5 at a time), and how many match the filter in all.
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [matching, setMatching] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const onlyUnread = pick ?? false;

  const loadCounts = useCallback(async () => {
    try {
      const c = await api.alertCount();
      setCounts(c);
      setOnlyUnread((cur) => cur ?? c.unread > 0);
    } catch (e) { setError(errorText(e)); setOnlyUnread((cur) => cur ?? false); }
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  /** The first page for the filter shown. */
  const loadFirst = useCallback(async (unread: boolean) => {
    setAlerts(null);
    try {
      const page = await api.alerts({ unread, offset: 0, limit: PAGE });
      setAlerts(page.alerts);
      setMatching(page.total);
    } catch (e) { setError(errorText(e)); setAlerts([]); setMatching(0); }
  }, []);
  useEffect(() => { if (pick !== null) loadFirst(pick); }, [pick, loadFirst]);

  // How many of those loaded still match the filter on the server: the next page starts
  // after them. (Under Unread, one marked read here has left the server's list.)
  const loaded = (alerts ?? []).filter((a) => !onlyUnread || !a.read_at).length;
  async function more() {
    setError(null);
    setLoadingMore(true);
    try {
      const page = await api.alerts({ unread: onlyUnread, offset: loaded, limit: PAGE });
      setAlerts((list) => {
        const have = new Set((list ?? []).map((a) => a.id));
        return [...(list ?? []), ...page.alerts.filter((a) => !have.has(a.id))];
      });
      setMatching(page.total);
    } catch (e) { setError(errorText(e)); } finally { setLoadingMore(false); }
  }

  async function mark(a: Alert, read: boolean) {
    setError(null);
    // Show it straight away; put it back if the save fails.
    setAlerts((list) => list?.map((x) => (x.id === a.id ? { ...x, read_at: read ? new Date().toISOString() : null } : x)) ?? null);
    setCounts((c) => c && { ...c, unread: c.unread + (read ? -1 : 1) });
    if (onlyUnread) setMatching((n) => n + (read ? -1 : 1));
    try { await api.markAlert(a.id, read); changed(); } catch (e) { setError(errorText(e)); await loadCounts(); await loadFirst(onlyUnread); }
  }
  async function open(a: Alert, from: HTMLElement) {
    if (!a.read_at) { try { await api.markAlert(a.id, true); changed(); } catch { /* still open it */ } }
    // As an item link, so the entry shows "‹ Back to Alerts".
    linkOut(navigate, pathOf(a), from);
  }
  async function readAll() {
    setError(null);
    try { await api.markAllAlertsRead(); changed(); await loadCounts(); await loadFirst(onlyUnread); } catch (e) { setError(errorText(e)); }
  }

  const unread = counts?.unread ?? 0;
  // Under Unread, one just marked read stays in view (so it can be marked unread again).
  const shown = alerts ?? [];

  return (
    <section className="flex flex-col gap-6" data-page-label="Alerts">
      <header>
        <h1>Alerts</h1>
        <p className="mt-1 text-muted">Things that need your attention, such as a task assigned to you, a journal entry someone shared with you, a note that mentions you, or (for budget managers) a budget account getting close to or over its budget.</p>
      </header>
      <Section id="alerts.list" title="Your alerts" summary={counts ? `${unread} unread` : undefined} bodyClassName="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group" aria-label="Show">
            <button type="button" className={`rt-btn ${onlyUnread ? 'rt-btn-on' : ''}`} aria-pressed={onlyUnread} onClick={() => { if (!onlyUnread) setOnlyUnread(true); }}>
              Unread <span className="ml-1 text-muted">{unread}</span>
            </button>
            <button type="button" className={`rt-btn ${!onlyUnread ? 'rt-btn-on' : ''}`} aria-pressed={!onlyUnread} onClick={() => { if (onlyUnread || pick === null) setOnlyUnread(false); }}>
              All <span className="ml-1 text-muted">{counts?.total ?? 0}</span>
            </button>
          </div>
          <button type="button" className="btn btn-secondary sm:ml-auto" disabled={!unread} onClick={readAll}>Mark all as read</button>
        </div>
        {error && <p className="error">{error}</p>}
        {alerts === null ? <p className="hint">Loading…</p>
          : !shown.length ? <p className="hint">{onlyUnread ? 'No unread alerts.' : 'No alerts yet. You get one when someone assigns you a task, shares a journal entry with you, or mentions you with @ in a note.'}</p>
          : (
            <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-surface">
              {shown.map((a) => (
                <li key={a.id} className={`flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4 ${a.read_at ? '' : 'bg-accent-soft/40'}`}>
                  <span aria-hidden="true" className={`hidden size-2.5 shrink-0 rounded-full sm:block ${a.read_at ? 'bg-transparent' : 'bg-accent'}`} />
                  <Link to={pathOf(a)} data-to={pathOf(a)} onClick={(e) => { e.preventDefault(); open(a, e.currentTarget); }}
                    className="flex min-h-11 min-w-0 flex-1 flex-col justify-center text-fg no-underline hover:text-accent">
                    <span className={a.read_at ? '' : 'font-semibold'}>
                      <span aria-hidden="true" className={`mr-2 inline-block size-2.5 rounded-full sm:hidden ${a.read_at ? 'bg-transparent' : 'bg-accent'}`} />
                      {!a.read_at && <span className="sr-only">Unread: </span>}
                      {sentence(a)}: <span className="text-accent-strong">{a.item_label}</span>
                    </span>
                    {a.budget && <span className="text-sm">{budgetLine(a)}</span>}
                    <span className="text-sm text-muted">{[a.project_name, friendlyTime(a.created_at)].filter(Boolean).join(' · ')}</span>
                  </Link>
                  <button type="button" className="btn btn-secondary shrink-0 sm:w-40" onClick={() => mark(a, !a.read_at)}>
                    {a.read_at ? 'Mark as unread' : 'Mark as read'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        {alerts && loaded < matching && (
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
            <button type="button" className="btn btn-secondary" disabled={loadingMore} onClick={more}>
              {loadingMore ? 'Loading…' : 'Show more'}
            </button>
            <span className="text-sm text-muted">Showing {loaded} of {matching}</span>
          </div>
        )}
      </Section>
    </section>
  );
}
