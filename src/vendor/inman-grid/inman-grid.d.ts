// Minimal type declarations for the vendored inman-grid library.

export interface InmanColumn<Row = any> {
  field?: keyof Row & string | string;
  header?: string;
  type?: 'text' | 'number' | 'date' | 'boolean' | string;
  width?: number;
  children?: InmanColumn<Row>[];
  [option: string]: unknown;
}

export interface InmanGridOptions<Row = any> {
  columns: InmanColumn<Row>[];
  rows?: Row[];
  rowId?: (row: Row) => string | number;
  treeData?: boolean;
  getTreePath?: (row: Row) => string[];
  theme?: 'light' | 'dark';
  /** Above 1, text/number/date filter boxes can add conditions joined by AND or OR (v1.11; default 1). */
  maxFilterConditions?: number;
  /** A funnel button on each column header that opens its filter box (v1.11; default false). */
  filterButtons?: boolean;
  [option: string]: unknown;
}

export interface InmanGridInstance<Row = any> {
  setRows(rows: Row[]): void;
  getRows(): Row[];
  addRows(rows: Row[]): void;
  removeRows(ids: Array<string | number> | ((row: Row) => boolean)): void;
  updateRows(partials: Partial<Row>[]): void;
  refresh(): void;
  getSelectedRows(): Row[];
  setTheme(theme: 'light' | 'dark'): void;
  setQuickFilter(text: string): void;
  setFilterModel(model: Record<string, any>): void;
  clearFilters(): void;
  getFilterModel(): Record<string, any>;
  /** Events include cellValueChanged, selectionChanged, rowClicked ({ data, rowIndex, event }; v1.11), sortChanged, filterChanged. */
  on(event: string, handler: (payload: any) => void): void;
  off(event: string, handler: (payload: any) => void): void;
  destroy(): void;
}

export interface InmanGridConstructor {
  new <Row = any>(target: string | HTMLElement, options: InmanGridOptions<Row>): InmanGridInstance<Row>;
  version: string;
}

declare global {
  interface Window {
    InmanGrid: InmanGridConstructor;
  }
}
