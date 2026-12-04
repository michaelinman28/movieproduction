import { useEffect, useRef, useState } from 'react';
import { watchWork, type WorkState } from '../lib/api';

/** How long a save runs before the status shows, so quick saves don't flicker. */
const SHOW_AFTER = 250;
/** How long "Saved" stays up once everything is done. */
const DONE_FOR = 1400;

type Shown = { mode: 'busy'; text: string } | { mode: 'done'; ok: boolean; text: string } | null;

/**
 * The app-wide working status: a small pill at the bottom of the screen that says
 * "Saving…", "Sending…" or "Deleting…" while a change is on its way to the server (once it has taken
 * more than a moment), then "Saved" / "Deleted" (or "Couldn't save") briefly. It never
 * blocks the page. Every change goes through `call()` in api.ts, so it covers every page.
 */
export function SaveStatus() {
  const [shown, setShown] = useState<Shown>(null);
  const showTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const visible = useRef(false);

  useEffect(() => {
    const clear = () => { window.clearTimeout(showTimer.current); window.clearTimeout(hideTimer.current); };
    const unwatch = watchWork((w: WorkState) => {
      const busy = w.saving + w.deleting + w.refreshing + w.sending;
      if (busy) {
        window.clearTimeout(hideTimer.current);
        const text = w.sending ? 'Sending…' : w.saving ? 'Saving…' : w.deleting ? 'Deleting…' : 'Refreshing…';
        if (visible.current) setShown({ mode: 'busy', text });
        else if (!showTimer.current) {
          showTimer.current = window.setTimeout(() => {
            showTimer.current = undefined;
            visible.current = true;
            setShown({ mode: 'busy', text });
          }, SHOW_AFTER);
        }
        return;
      }
      // Nothing in flight. A quick change that never showed the pill shows nothing,
      // unless it failed (the page says why; this just makes sure it's noticed).
      window.clearTimeout(showTimer.current);
      showTimer.current = undefined;
      const last = w.last;
      // A refresh someone asked for always says it's done, however quick.
      if (!last || (!visible.current && last.ok && last.kind !== 'refresh')) return;
      visible.current = true;
      setShown({
        mode: 'done', ok: last.ok,
        text: last.ok ? (last.kind === 'delete' ? 'Deleted' : last.kind === 'refresh' ? 'Up to date' : last.kind === 'send' ? 'Sent' : 'Saved')
          : last.kind === 'delete' ? "Couldn't delete" : last.kind === 'refresh' ? "Couldn't refresh" : last.kind === 'send' ? "Couldn't send" : "Couldn't save",
      });
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => { visible.current = false; setShown(null); }, last.ok ? DONE_FOR : DONE_FOR * 2);
    });
    return () => { unwatch(); clear(); };
  }, []);

  return (
    <div className="no-print pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
      style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}>
      <div role="status" aria-live="polite"
        className={`flex min-h-[2.5rem] items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium shadow-lg transition-opacity duration-150 ${
          shown ? 'opacity-100' : 'opacity-0'
        } ${shown?.mode === 'done' && !shown.ok ? 'border-danger bg-surface text-danger' : 'border-line bg-surface text-fg'}`}>
        {shown?.mode === 'busy' && (
          <span aria-hidden className="h-4 w-4 shrink-0 rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin" />
        )}
        {shown?.mode === 'done' && shown.ok && (
          <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M4 10.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {shown?.text ?? ''}
      </div>
    </div>
  );
}
