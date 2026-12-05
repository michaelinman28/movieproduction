import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { refreshing } from '../lib/api';
import { FULL_ICON, PLUS_ICON, REFRESH_ICON, useFullScreen } from '../lib/fullScreen';

/**
 * The standard Full screen and Refresh for a major table (as on Budget, Spending and Tasks).
 *
 *   const fs = useTableFullScreen('mp-scenes-full', { what: 'scenes', refresh: load, enter: closeForm, add: { label: 'Add scene', onAdd } });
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
export function useTableFullScreen(key: string, { what, section, refresh, enter, add, back, keep }: {
  /** What the table lists, for Refresh's tooltip, e.g. 'scenes'. */
  what: string;
  /** The id of the Section the table is in: full screen opens it if it's folded (or the page would lock with nothing shown). */
  section: string;
  /** Reloads the table's data. */
  refresh: () => Promise<unknown>;
  /** Before going full screen: close any open form (return false to stay, e.g. unsaved changes kept). */
  enter?: () => boolean | void;
  /**
   * Full screen's way to add a row (it has no forms): a "+ Add scene" button in the toolbar, before
   * Refresh, shown only in full screen (just + on phones). `onAdd` adds the row with defaults and
   * starts typing in it (`editNewRow`).
   */
  add?: { label: string; onAdd: () => void };
  /**
   * A sub-table opened from its parent's full screen (a scene's shot list from Scenes): "‹ Scenes"
   * in the bar, and leaving this full screen any way (that, the icon, Esc) calls `onBack`, which
   * puts the parent table back in full screen. See `openSubFull`.
   */
  back?: { label: string; onBack: () => void };
  /**
   * Keep the selection across full screen: the row selected before going full screen, or the
   * last row tapped in it, is selected again (with its form open) on leaving it. `selected`
   * is the page's selected row id, `select` selects one (and opens its form).
   */
  keep?: { selected: string | null; select: (id: string) => void };
}) {
  const { full, setFull, screenH } = useFullScreen(key, 'full', section);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const addRef = useRef(add?.onAdd);
  addRef.current = add?.onAdd;
  const addLabel = add?.label;
  const enterRef = useRef(enter);
  enterRef.current = enter;
  const fullRef = useRef(full);
  fullRef.current = full;
  const busy = useRef(false);
  const backRef = useRef(back?.onBack);
  backRef.current = back?.onBack;
  // The table's box (FullScreenTable sets it).
  const box = useRef<HTMLElement | null>(null);
  useKeepSelection(full, box, keep);
  const wasFull = useRef(full);
  useEffect(() => {
    if (wasFull.current && !full) backRef.current?.();
    wasFull.current = full;
  }, [full]);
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
    ...(addLabel ? [{
      label: addLabel, title: `${addLabel}: a new row, then type its details in the table`, className: 'budget-fs fs-add',
      html: `${PLUS_ICON}<span class="fs-add-label">${addLabel}</span>`, onClick: () => addRef.current?.(),
    }] : []),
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
  ], [what, addLabel]); // eslint-disable-line react-hooks/exhaustive-deps
  return { full, setFull, screenH, toolbarButtons, backLabel: back?.label, box };
}

export type TableFullScreen = ReturnType<typeof useTableFullScreen>;

/**
 * Whatever was selected stays selected across full screen: on leaving it, the row last tapped
 * in full screen (its focused cell; LatticeGrid marks it data-focused-id), or else the row that
 * was selected before going full screen, is selected again through `keep.select` (which opens
 * its form). `box` holds the table. Used by useTableFullScreen; hand-built full screens
 * (Tasks, Budget, Spending, Purchase orders) call it themselves.
 */
export function useKeepSelection(full: boolean, box: { current: HTMLElement | null }, keep?: { selected: string | null; select: (id: string) => void }) {
  const keepRef = useRef(keep);
  keepRef.current = keep;
  // The last row selected outside full screen (going full screen clears the selection).
  const before = useRef<string | null>(null);
  if (!full) before.current = keep?.selected ?? null;
  const picked = useRef<string | null>(null);
  const wasFull = useRef(full);
  const focusedRow = () => box.current?.querySelector<HTMLElement>('[data-lattice][data-focused-id]');
  useEffect(() => {
    if (!wasFull.current && full) {
      picked.current = before.current;
      focusedRow()?.removeAttribute('data-focused-id');
    } else if (wasFull.current && !full) {
      const id = focusedRow()?.dataset.focusedId ?? picked.current;
      picked.current = null;
      if (id && keepRef.current && keepRef.current.selected == null) keepRef.current.select(id);
    }
    wasFull.current = full;
  }, [full]); // eslint-disable-line react-hooks/exhaustive-deps
}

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
            {fs.backLabel && (
              <button type="button" className="-ml-1 min-h-11 shrink-0 px-1 font-semibold text-accent" title={`Back to ${fs.backLabel} in full screen`}
                onClick={() => fs.setFull(false)}>‹ {fs.backLabel}</button>
            )}
            <p className="min-w-0 flex-1 truncate font-semibold">{title}{summary != null && summary !== '' && <span className="hidden font-normal text-muted sm:inline"> · {summary}</span>}</p>
            {bar}
            <span ref={setColumnsSlot} className="shrink-0" />
          </div>
          {messages}
        </div>
      )}
      <div ref={(el) => { boxRef.current = el; fs.box.current = el; }} className={full ? 'min-h-0 flex-1 p-2 sm:p-3' : 'contents'}>
        {children(full ? { columnsTarget: columnsSlot, height: Math.max(240, screenH - barH - gridTop - below - 12) } : { columnsTarget: null, height: undefined })}
      </div>
    </div>
  );
}

/**
 * After a full screen Add: once the new row is in the table, clear any filters hiding it and
 * start typing in its `field` cell. `display`, `visible` and `startEdit` are lattice-grid internals.
 */
export function editNewRow(grid: () => unknown, id: string, field: string) {
  let tries = 0;
  const edit = () => {
    const g = grid() as { getFilterModel?: () => object; clearFilters?: () => void; display?: { node?: { id?: unknown; data?: { id?: string } } }[]; visible?: { id: string }[]; startEdit?: (r: number, c: number) => boolean } | null;
    if (g?.getFilterModel && Object.keys(g.getFilterModel()).length) g.clearFilters?.();
    const r = g?.display?.findIndex((x) => x.node?.data?.id === id || String(x.node?.id) === id) ?? -1;
    const c = g?.visible?.findIndex((x) => x.id === field) ?? -1;
    if (r >= 0 && c >= 0 && g?.startEdit?.(r, c) && document.activeElement?.classList.contains('lg-editor')) return;
    if (++tries < 15) setTimeout(edit, 100);
  };
  setTimeout(edit, 100);
}

/**
 * Opens a row's sub-table in full screen from its parent's full screen (a scene's shot list from
 * Scenes, a shoot day's schedule from Shoot days): the sub-table's `useTableFullScreen(key)` starts
 * full when it next mounts. The parent leaves full screen and opens the row's form, which holds the
 * sub-table; the sub-table's `back` puts the parent back in full screen.
 */
export function openSubFull(key: string) {
  try { sessionStorage.setItem(key, '1'); } catch { /* storage unavailable: it opens in the form */ }
}

/** The button in a parent table's full screen row that opens its sub-table (render in a cell). */
export function subFullButton(attr: string, id: string, label: string, title: string) {
  const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<button type="button" class="fs-sub" data-${attr}="${esc(id)}" title="${esc(title)}" aria-label="${esc(title)}">${esc(label)} <span aria-hidden="true">›</span></button>`;
}
