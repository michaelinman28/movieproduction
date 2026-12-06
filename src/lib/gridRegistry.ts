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
export const registerGrid = (box: Element, grid: unknown) => grids.set(box, grid as GridInternals);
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
