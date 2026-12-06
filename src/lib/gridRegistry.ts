// Finds the table a row's form belongs to, and steps that table's selection to the row
// before or after (the Previous and Next buttons in the pinned bar, PinnedAction.tsx).
// LatticeGrid.tsx registers each table's box here. `display`, `selected`, `o`,
// `_toggleSelectEntry`, `_setRange` and `ensureVisible` are lattice-grid internals.

interface Entry { kind?: string; node?: { id: string; data?: { id?: string } } }
interface GridInternals {
  display?: Entry[];
  visible?: { special?: string }[];
  o?: { selection?: string | null };
  selected?: Set<string>;
  _toggleSelectEntry?: (e: Entry, r: number, shift: boolean, fromRowClick: boolean) => void;
  _setRange?: (a: { r: number; c: number }, b: { r: number; c: number }) => void;
  ensureVisible?: (r: number, c: number) => void;
}

const grids = new WeakMap<Element, GridInternals>();
const boxes = new WeakMap<GridInternals, Element>();
export const registerGrid = (box: Element, grid: unknown) => { grids.set(box, grid as GridInternals); boxes.set(grid as GridInternals, box); };

// Tables that open a row's form from a tap (tappedRowId) rather than from lattice's selection
// (Budget, Spending, Money in) give the box around the table `ref={rowOpener(open)}`, so the
// pinned bar's ‹ › can open the row before or after too.
const openers = new WeakMap<Element, (id: string) => void>();
export const rowOpener = (open: (id: string) => void) => (el: HTMLElement | null) => { if (el) openers.set(el, open); };
function openerFor(grid: GridInternals) {
  for (let at: Element | null = boxes.get(grid) ?? null; at; at = at.parentElement) { const o = openers.get(at); if (o) return o; }
  return null;
}
export const unregisterGrid = (box: Element) => grids.delete(box);

/** The table whose row a form (`[data-form-for]`) belongs to: the nearest one before it, outside it. */
export function gridForForm(form: HTMLElement): GridInternals | null {
  for (let at: HTMLElement | null = form.parentElement; at && at.tagName !== 'MAIN'; at = at.parentElement) {
    // A table inside another table's row detail (master/detail) isn't the form's table.
    const boxes = [...at.querySelectorAll('[data-lattice]')].filter((b) =>
      !form.contains(b) && !b.parentElement?.closest('[data-lattice]') && (b.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING));
    for (const b of boxes.reverse()) { const g = grids.get(b); if (g) return g; }
  }
  return null;
}

const rowOf = (e: Entry | undefined) => (e?.node?.data ? e : null);

/** The rows before and after the form's row in the table as shown (sorted and filtered). */
export function neighbours(grid: GridInternals, id: string) {
  const list = grid.display ?? [];
  const at = list.findIndex((e) => e.node && (e.node.id === id || e.node.data?.id === id));
  if (at < 0) return { prev: -1, next: -1 };
  let prev = -1, next = -1;
  for (let i = at - 1; i >= 0; i--) if (rowOf(list[i]) && list[i].kind !== 'detail') { prev = i; break; }
  for (let i = at + 1; i < list.length; i++) if (rowOf(list[i]) && list[i].kind !== 'detail') { next = i; break; }
  return { prev, next, at };
}

/** Select the row at display index `r`, as a tap on it would, and bring it into view. */
export function selectRow(grid: GridInternals, r: number) {
  const e = grid.display?.[r];
  if (!e) return;
  const c = Math.max(0, grid.visible?.findIndex((col) => !col.special || col.special === 'group') ?? 0);
  grid.ensureVisible?.(r, c);
  const open = openerFor(grid);
  const id = e.node?.data?.id;
  if (open && id != null) { grid._setRange?.({ r, c }, { r, c }); open(String(id)); return; }
  // A table with one selected row opens its form from the selection; others (Tasks) follow the focused cell.
  if (grid.o?.selection === 'single') grid._toggleSelectEntry?.(e, r, false, true);
  grid._setRange?.({ r, c }, { r, c });
}

/** Unselect the row at `r` in a one-row-selection table, which closes its form. */
export function unselectRow(grid: GridInternals, r: number) {
  const e = grid.display?.[r];
  if (e && grid.o?.selection === 'single') grid._toggleSelectEntry?.(e, r, false, false);
}

/**
 * After a row's form is closed by its own × (not by unselecting the row), unselect that row
 * too, so tapping it again opens the form again. Call with the form's box before closing.
 */
export function unselectFormRow(form: HTMLElement | null) {
  const id = form?.dataset.formFor;
  const grid = form && id ? gridForForm(form) : null;
  if (!grid || grid.o?.selection !== 'single') return;
  setTimeout(() => {
    const { at } = neighbours(grid, id!);
    const node = at != null && at >= 0 ? grid.display?.[at]?.node : undefined;
    if (node && grid.selected?.has(node.id)) unselectRow(grid, at!);
  }, 0);
}

/** The row id under `target`, while it is still in the page. */
function idUnder(target: EventTarget | null): string | null {
  const el = target as HTMLElement | null;
  if (!el?.closest || el.closest('a, button, input, select, textarea, label, [data-toggle], .lg-header, .lg-editor, .lg-footer')) return null;
  const row = el.closest<HTMLElement>('.lg-body .lg-row');
  const box = row?.closest('[data-lattice]');
  const grid = box ? grids.get(box) : undefined;
  if (!row || !grid) return null;
  const id = grid.display?.[Number(row.dataset.r)]?.node?.data?.id;
  return id == null ? null : String(id);
}

// The table redraws its rows when a press focuses a cell, so the browser sends no click for
// the press: a tap is a press and release on the same row without moving.
let pressed: { id: string | null; x: number; y: number; at: number } = { id: null, x: 0, y: 0, at: 0 };
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => { pressed = { id: idUnder(e.target), x: e.clientX, y: e.clientY, at: Date.now() }; }, true);

  // A tap that opens a form (tapping a row) can open it under the finger: the phone then sends
  // the tap's mouse events to whatever is there now, such as a box in the new form, which takes
  // the cursor and pops up the keyboard. Drop mouse events from a touch that started outside a
  // form and land inside one.
  let touch: { el: Element | null; at: number } = { el: null, at: 0 };
  document.addEventListener('pointerdown', (e) => {
    touch = e.pointerType === 'mouse' ? { el: null, at: 0 } : { el: e.target as Element | null, at: Date.now() };
  }, true);
  const ghost = (e: Event) => {
    // Only the browser's own events: the pinned bar's buttons press the form's Save and × with click().
    if (!e.isTrusted || !touch.el || Date.now() - touch.at > 1000) return;
    const t = e.target as Node | null;
    if (!t || touch.el === t || touch.el.contains(t) || (t instanceof Element && t.contains(touch.el))) return;
    const form = t instanceof Element ? t.closest('[data-form-for]') : null;
    if (form && !form.contains(touch.el)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  for (const type of ['mousedown', 'mouseup', 'click']) document.addEventListener(type, ghost, true);
}

/**
 * The id of the row a tap landed on, for a table's `onPointerUp`: null for the header, a group
 * row, a button, link or box inside a cell, a drag or a long press. Tables open a row's form with it.
 */
export function tappedRowId(e: { target: EventTarget | null; clientX: number; clientY: number; button?: number }): string | null {
  if (e.button) return null;
  const id = idUnder(e.target);
  if (!id || id !== pressed.id || Date.now() - pressed.at > 800 || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 10) return null;
  return id;
}
