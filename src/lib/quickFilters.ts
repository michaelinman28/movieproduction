import { useRef, useState } from 'react';

/**
 * Quick filter chips (All, Mine, Overdue…) above a table only set the table's own column
 * filters, so the column headers show what's filtered and can change it, and a chip lights
 * up while the table's filters are exactly its own (none of them once they're changed).
 */
export type FilterModel = Record<string, { type: string; op?: string; value?: string; values?: string[] }>;

interface FilterGrid {
  getFilterModel(): unknown;
  setFilterModel(model: unknown): void;
}

const norm = (m: FilterModel) => JSON.stringify(Object.keys(m).sort().map((k) =>
  [k, m[k].type, m[k].op ?? '', m[k].value ?? '', [...(m[k].values ?? [])].sort()]));

/** Whether two sets of column filters are the same. */
export const sameFilters = (a: FilterModel, b: FilterModel) => norm(a) === norm(b);

/**
 * `presets` maps each chip's value to its column filters (the All chip to `{}`). Give the
 * table `onReady` and `on.filterChanged`, and the chips `value ?? ''`-style handling of null
 * (null: the table's filters match no chip). `initial` is the chip to start on (e.g. from a link).
 */
export function useQuickFilters(presets: Record<string, FilterModel>, initial: string) {
  const [value, setValue] = useState<string | null>(initial);
  const valueRef = useRef<string | null>(initial);
  const presetsRef = useRef(presets);
  presetsRef.current = presets;
  const gridRef = useRef<FilterGrid | null>(null);
  const set = (v: string | null) => { valueRef.current = v; setValue(v); };
  const match = (m: FilterModel) => Object.keys(presetsRef.current).find((k) => sameFilters(presetsRef.current[k], m)) ?? null;
  const current = () => (gridRef.current?.getFilterModel() ?? {}) as FilterModel;
  return {
    /** The chip the table's filters match, or null. */
    value,
    /** Tapping a chip replaces the table's column filters with the chip's. */
    pick(v: string) {
      set(v);
      try { gridRef.current?.setFilterModel(presetsRef.current[v] ?? {}); } catch { gridRef.current = null; } // a table already closed
    },
    /** A new table (or one rebuilt) takes the picked chip's filters. */
    onReady(g: unknown) {
      gridRef.current = g as FilterGrid;
      const v = valueRef.current;
      const want = v !== null ? presetsRef.current[v] : undefined;
      if (want && !sameFilters(want, current())) gridRef.current.setFilterModel(want);
      else set(match(current()));
    },
    /** The table is gone (e.g. switched to a feed): chips then only choose for the page's own list. */
    detach() { gridRef.current = null; },
    /** Any filter change in the table (a column's filter, Clear filters) updates which chip is lit. */
    onFilterChanged() {
      if (gridRef.current) set(match(current()));
    },
  };
}
