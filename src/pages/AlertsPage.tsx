import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Section } from '../components/Section';
import { ALERTS_CHANGED } from '../components/AlertBell';
import { api, type Alert } from '../lib/api';
import { friendlyTime } from '../lib/activity';
import { errorText } from '../lib/format';
import { itemPath } from '../lib/links';
import { linkOut } from '../lib/backLink';

const changed = () => window.dispatchEvent(new Event(ALERTS_CHANGED));

/** Where an alert takes you. */
const pathOf = (a: Alert) => (a.project_id ? itemPath.journal(a.project_id, a.item_id) : '/');
const sentence = (a: Alert) => `${a.actor.name ?? 'Someone'} shared a journal entry with you`;

/**
 * Your alerts, newest first: open one to go to what it's about (which marks it read),
 * mark any read or unread again, or mark them all read. Opens on Unread when there are
 * any, else on All.
 */
export function AlertsPage() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  // null until the first load picks: Unread if there are any, else All.
  const [pick, setOnlyUnread] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const list = await api.alerts();
      setAlerts(list);
      setOnlyUnread((cur) => cur ?? list.some((a) => !a.read_at));
    } catch (e) { setError(errorText(e)); setAlerts([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function mark(a: Alert, read: boolean) {
    setError(null);
    // Show it straight away; put it back if the save fails.
    setAlerts((list) => list?.map((x) => (x.id === a.id ? { ...x, read_at: read ? new Date().toISOString() : null } : x)) ?? null);
    try { await api.markAlert(a.id, read); changed(); } catch (e) { setError(errorText(e)); await load(); }
  }
  async function open(a: Alert, from: HTMLElement) {
    if (!a.read_at) { try { await api.markAlert(a.id, true); changed(); } catch { /* still open it */ } }
    // As an item link, so the entry shows "‹ Back to Alerts".
    linkOut(navigate, pathOf(a), from);
  }
  async function readAll() {
    setError(null);
    try { await api.markAllAlertsRead(); changed(); await load(); } catch (e) { setError(errorText(e)); }
  }

  const onlyUnread = pick ?? false;
  const unread = alerts?.filter((a) => !a.read_at).length ?? 0;
  const shown = (alerts ?? []).filter((a) => !onlyUnread || !a.read_at);

  return (
    <section className="flex flex-col gap-6" data-page-label="Alerts">
      <header>
        <h1>Alerts</h1>
        <p className="mt-1 text-muted">Things that need your attention, such as a journal entry someone shared with you.</p>
      </header>
      <Section id="alerts.list" title="Your alerts" summary={alerts ? `${unread} unread` : undefined} bodyClassName="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group" aria-label="Show">
            <button type="button" className={`rt-btn ${onlyUnread ? 'rt-btn-on' : ''}`} aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>
              Unread <span className="ml-1 text-muted">{unread}</span>
            </button>
            <button type="button" className={`rt-btn ${!onlyUnread ? 'rt-btn-on' : ''}`} aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>
              All <span className="ml-1 text-muted">{alerts?.length ?? 0}</span>
            </button>
          </div>
          <button type="button" className="btn btn-secondary sm:ml-auto" disabled={!unread} onClick={readAll}>Mark all as read</button>
        </div>
        {error && <p className="error">{error}</p>}
        {alerts === null ? <p className="hint">Loading…</p>
          : !shown.length ? <p className="hint">{onlyUnread ? 'No unread alerts.' : 'No alerts yet. You get one when someone shares a journal entry with you.'}</p>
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
                    <span className="text-sm text-muted">{[a.project_name, friendlyTime(a.created_at)].filter(Boolean).join(' · ')}</span>
                  </Link>
                  <button type="button" className="btn btn-secondary shrink-0 sm:w-40" onClick={() => mark(a, !a.read_at)}>
                    {a.read_at ? 'Mark as unread' : 'Mark as read'}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </Section>
    </section>
  );
}
