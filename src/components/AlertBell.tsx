import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { linkOut } from '../lib/backLink';
import { api, DATA_CHANGED } from '../lib/api';

/** Fired after alerts are marked read or unread, so the bell's count follows straight away. */
export const ALERTS_CHANGED = 'mp:alerts-changed';

/**
 * The bell in the header: opens your Alerts, with a badge of how many are unread.
 * The count refreshes on every page change, after any save, when the app comes back
 * into view, and once a minute.
 *
 * Opening Alerts remembers where you were, so the Alerts page shows "‹ Back to …" (and
 * going back reopens the form that was open), like an item link.
 */
export function AlertBell() {
  const [unread, setUnread] = useState(0);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    let live = true;
    const load = () => api.alertCount().then((c) => { if (live) setUnread(c.unread); }).catch(() => {});
    load();
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener(DATA_CHANGED, load);
    window.addEventListener(ALERTS_CHANGED, load);
    document.addEventListener('visibilitychange', onShow);
    const timer = window.setInterval(load, 60000);
    return () => {
      live = false;
      window.removeEventListener(DATA_CHANGED, load);
      window.removeEventListener(ALERTS_CHANGED, load);
      document.removeEventListener('visibilitychange', onShow);
      window.clearInterval(timer);
    };
  }, [pathname]);
  const label = unread ? `Alerts: ${unread} unread` : 'Alerts';
  return (
    <Link to="/alerts" title={label} aria-label={label}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (!pathname.startsWith('/alerts')) linkOut(navigate, '/alerts', e.currentTarget);
      }}
      className="relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-fg no-underline hover:bg-accent-soft">
      <svg viewBox="0 0 24 24" className="size-5 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {unread > 0 && (
        <span aria-hidden="true" className="absolute right-0.5 top-1 min-w-5 rounded-full bg-accent px-1 text-center text-xs font-semibold leading-5 text-accent-fg">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
