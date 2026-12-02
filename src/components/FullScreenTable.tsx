import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { refreshing } from '../lib/api';
import { FULL_ICON, REFRESH_ICON, useFullScreen } from '../lib/fullScreen';

/**
 * The standard Full screen and Refresh for a major table (as on Budget, Spending and Tasks).
 *
 *   const fs = useTableFullScreen('mp-scenes-full', { what: 'scenes', refresh: load, enter: closeForm });
 *   options = { ..., toolbarButtons: fs.toolbarButtons }
 *   <FullScreenTable fs={fs} title="Scenes" summary="8 scenes">
 *     {(t) => <LatticeGrid ... columnsTarget={t.columnsTarget} height={t.height ?? gridHeight(...)} />}
 *   </FullScreenTable>
 *   {selected && !fs.full && <Panel ... />}
 *
 * Refresh and Full screen sit at the right of the table's toolbar. Full screen shows just the
 * table under a slim bar (title, summary, anything in `bar`, Columns), edited in place with no
 * forms; Esc or the icon leaves it. It's kept for the browser tab, so a reload or Back keeps it,
 * but a link that opens one item's form (`?open=`) starts out of it.
 */
export function useTableFullScreen(key: string, { what, refresh, enter }: {
  /** What the table lists, for Refresh's tooltip, e.g. 'scenes'. */
  what: string;
  /** Reloads the table's data. */
  refresh: () => Promise<unknown>;
  /** Before going full screen: close any open form (return false to stay, e.g. unsaved changes kept). */
  enter?: () => boolean | void;
}) {
  const { full, setFull, screenH } = useFullScreen(key);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const enterRef = useRef(enter);
  enterRef.current = enter;
  const fullRef = useRef(full);
  fullRef.current = full;
  const busy = useRef(false);
  // A link to one item opens its form, which full screen doesn't have.
  const [checked, setChecked] = useState(false);
  if (!checked) {
    setChecked(true);
    const p = new URLSearchParams(window.location.search);
    const reopen = (window.history.state as { usr?: { reopen?: string } } | null)?.usr?.reopen;
    if (full && (p.has('open') || reopen)) setFull(false);
  }
  // Stable, so a table's options don't rebuild for them.
  const toolbarButtons = useMemo(() => [
    {
      label: 'Refresh', title: `Refresh: load the latest ${what}, including changes other people made`, className: 'budget-fs', html: REFRESH_ICON,
      onClick: async () => {
        if (busy.current) return;
        busy.current = true;
        try { await refreshing(() => refreshRef.current()); } catch { /* the page shows the error */ } finally { busy.current = false; }
      },
    },
    {
      label: 'Full screen', title: 'Full screen on or off (Esc leaves it)', className: 'budget-fs', html: FULL_ICON,
      onClick: () => {
        if (fullRef.current) { setFull(false); return; }
        if (enterRef.current?.() === false) return;
        setFull(true);
      },
    },
  ], [what]); // eslint-disable-line react-hooks/exhaustive-deps
  return { full, setFull, screenH, toolbarButtons };
}

export type TableFullScreen = ReturnType<typeof useTableFullScreen>;

/** What the table inside gets: where its Columns button goes, and its height in full screen. */
export interface FullScreenSlot { columnsTarget: HTMLElement | null; height: number | undefined }

export function FullScreenTable({ fs, title, summary, bar, messages, children }: {
  fs: TableFullScreen;
  title: string;
  summary?: ReactNode;
  /** Extra controls in the full screen bar's row (e.g. an Add button or a view picker). */
  bar?: ReactNode;
  /** Errors and notices, shown in the bar in full screen (the page's own are behind it). */
  messages?: ReactNode;
  children: (slot: FullScreenSlot) => ReactNode;
}) {
  const { full, screenH } = fs;
  const [columnsSlot, setColumnsSlot] = useState<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [barH, setBarH] = useState(0);
  const [gridTop, setGridTop] = useState(0);
  const [below, setBelow] = useState(0);
  useLayoutEffect(() => {
    if (!full) return;
    setBarH(barRef.current?.offsetHeight ?? 0);
    const box = boxRef.current, g = box?.querySelector('.lg-root');
    if (!box || !g) return;
    const b = box.getBoundingClientRect(), r = g.getBoundingClientRect();
    setGridTop(Math.round(r.top - b.top));
    // Anything under the grid in its box (a paged table's pager) needs room too: the
    // elements after it, which don't change with the grid's height.
    let under = 0;
    for (let el: Element | null = g; el && el !== box; el = el.parentElement) {
      for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) {
        const cs = getComputedStyle(sib);
        under += (sib as HTMLElement).offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
      }
    }
    setBelow(Math.round(under));
  });
  // The same elements in and out of full screen, so the table isn't rebuilt.
  return (
    <div className={full ? 'budget-full fixed inset-0 z-30 flex flex-col bg-bg' : 'contents'} role={full ? 'dialog' : undefined}
      aria-modal={full || undefined} aria-label={full ? `${title}, full screen` : undefined}>
      {full && (
        <div ref={barRef} className="flex flex-col gap-2 border-b border-line bg-surface px-3 py-2 sm:px-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 truncate font-semibold">{title}{summary != null && summary !== '' && <span className="hidden font-normal text-muted sm:inline"> · {summary}</span>}</p>
            {bar}
            <span ref={setColumnsSlot} className="shrink-0" />
          </div>
          {messages}
        </div>
      )}
      <div ref={boxRef} className={full ? 'min-h-0 flex-1 p-2 sm:p-3' : 'contents'}>
        {children(full ? { columnsTarget: columnsSlot, height: Math.max(240, screenH - barH - gridTop - below - 12) } : { columnsTarget: null, height: undefined })}
      </div>
    </div>
  );
}
