import { notePlain } from './mentions';
import type { BudgetAccount, BudgetImportRow, BudgetLine, BudgetSection } from './api';
import type { BudgetTotals } from './budgetMath';

// CSV in and out of a budget version.
//  - Export: one row per line (an account with no lines gets one row), with its section,
//    category and account, so it opens in any spreadsheet and imports back.
//  - Import: reads this app's export, or a sheet laid out like Michael's Google Sheet
//    (a letter row such as "A  Pre-production" starts each category; the rows under it
//    are accounts with UNITS, RATE, ESTIMATE and ACTUAL), or any sheet with a header row
//    naming at least a description column and an amount column.

/** Splits CSV text into rows of cells (quotes, doubled quotes and new lines in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const num = (s: string | undefined): number | undefined => {
  const t = (s ?? '').trim();
  if (!t || !/\d/.test(t)) return undefined;
  const neg = /^\(.*\)$/.test(t) || t.startsWith('-');
  const n = Number(t.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : undefined;
};

type Field = 'section' | 'category_number' | 'category_name' | 'number' | 'name' | 'description' | 'amount' | 'unit' | 'x' | 'rate' | 'estimate' | 'actual' | 'notes';
// Header names each column may have (lower case, without punctuation).
const HEADERS: [Field, RegExp][] = [
  ['section', /^(section|top sheet group|group)$/],
  ['category_number', /^(category|cat) ?(#|no|number|num)$/],
  ['category_name', /^(category|category name|department|dept)$/],
  ['number', /^(account|acct)? ?(#|no|number|num|code)$|^(account|acct) ?(#|no|number|num|code)$/],
  ['name', /^(account|account name|acct name|item|name)$/],
  ['description', /^(description|desc|line|line description|detail)$/],
  ['amount', /^(units?|qty|quantity|amount|amt)$/],
  ['unit', /^(unit type|unit of measure|uom|per)$/],
  ['x', /^(x|times|multiplier|mult)$/],
  ['rate', /^(rate|unit rate|price|cost)$/],
  ['estimate', /^(estimate|est|budget|total|subtotal|estimated)$/],
  ['actual', /^(actual|actuals|actual cost|spent)$/],
  ['notes', /^(notes?|comments?|memo)$/],
];
const clean = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9# ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Finds the header row and which column holds what. */
function findHeader(rows: string[][]) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const map = new Map<Field, number>();
    rows[i].forEach((c, j) => {
      const h = clean(c);
      if (!h) return;
      for (const [f, re] of HEADERS) if (!map.has(f) && re.test(h)) { map.set(f, j); break; }
    });
    const named = map.has('name') || map.has('description');
    const priced = map.has('amount') || map.has('rate') || map.has('estimate') || map.has('actual');
    if (named && priced) return { at: i, map };
  }
  return null;
}

export interface CsvImport { rows: BudgetImportRow[]; skipped: number; problem?: string }

/** Reads a CSV into rows for the import API. */
export function readBudgetCsv(text: string): CsvImport {
  const all = parseCsv(text);
  const head = findHeader(all);
  if (!head) {
    return { rows: [], skipped: 0, problem: 'Couldn\'t find a header row. The sheet needs a row naming at least a Description (or Account) column and a Units, Rate, Estimate or Actual column.' };
  }
  const { map } = head;
  const get = (r: string[], f: Field) => (map.has(f) ? (r[map.get(f)!] ?? '').trim() : '');
  // A sheet without a name column uses its description column as the account name.
  const nameField: Field = map.has('name') ? 'name' : 'description';
  const hasCategoryColumns = map.has('category_name') || map.has('category_number');
  const out: BudgetImportRow[] = [];
  let skipped = 0;
  let cat: { number: string | null; name: string } | null = null;
  for (const r of all.slice(head.at + 1)) {
    const name = get(r, nameField) || get(r, 'description');
    let number = get(r, 'number');
    // The first cell often holds the number even when its header is blank.
    if (!number && !map.has('number') && map.get(nameField) !== 0) number = (r[0] ?? '').trim();
    if (/^(grand )?(sub)?totals?\b|^total /i.test(name) || /^(sub)?totals?$/i.test(number)) { skipped++; continue; }
    const amount = num(get(r, 'amount'));
    const rate = num(get(r, 'rate'));
    const estimate = num(get(r, 'estimate'));
    const actual = num(get(r, 'actual'));
    const priced = amount !== undefined || rate !== undefined || estimate !== undefined || actual !== undefined;
    if (!hasCategoryColumns) {
      // A letter row ("A", "B"…) or a 31-00 style number starts a category.
      const catNumber = /^[A-Z]{1,2}$/.test(number) || /^\d{2,4}-0{2}$/.test(number);
      if (catNumber && name) { cat = { number, name }; continue; }
      // A row with only a name and no money (and no number) is a heading too.
      if (!priced && !number && name) { cat = { number: null, name }; continue; }
    }
    if (!name) { if (priced || number) skipped++; continue; }
    // Plain account numbers (1, 2, 3) repeat in each category, so prefix the category's.
    if (/^\d{1,3}$/.test(number) && cat?.number) number = `${cat.number}${number}`;
    const row: BudgetImportRow = {
      category_number: hasCategoryColumns ? get(r, 'category_number') || null : cat?.number ?? null,
      category_name: hasCategoryColumns ? get(r, 'category_name') || null : cat?.name ?? null,
      number: number || null,
      name: name.slice(0, 120),
    };
    const desc = map.has('name') && map.has('description') ? get(r, 'description') : '';
    if (desc) row.description = desc.slice(0, 200);
    const unit = get(r, 'unit');
    if (unit) row.unit = unit.slice(0, 20);
    const x = num(get(r, 'x'));
    if (amount !== undefined || rate !== undefined) {
      row.amount = amount ?? 1;
      row.rate = rate ?? (estimate !== undefined && amount ? estimate / amount : 0);
      if (x !== undefined) row.x = x;
    } else if (estimate !== undefined) {
      row.amount = 1;
      row.rate = estimate;
    }
    if (actual !== undefined) row.actual = actual;
    const notes = get(r, 'notes');
    if (notes) row.notes = notes.slice(0, 500);
    out.push(row);
  }
  return { rows: out, skipped };
}

/** The version as CSV rows: a header, then one row per line. */
export function budgetCsvRows(args: {
  sections: BudgetSection[]; accounts: BudgetAccount[]; lines: BudgetLine[]; totals: BudgetTotals;
  globalName: (id: string | null) => string;
}): unknown[][] {
  const { sections, accounts, totals, globalName } = args;
  const out: unknown[][] = [['Section', 'Category #', 'Category', 'Account #', 'Account', 'Description', 'Units', 'Unit type', 'X', 'Rate', 'Global', 'Phase', 'Estimate', 'Actual', 'Notes']];
  const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;
  for (const s of [...sections].sort(bySort)) {
    for (const c of accounts.filter((a) => !a.parent_id && a.section_id === s.id).sort(bySort)) {
      const accts = accounts.filter((a) => a.parent_id === c.id).sort(bySort);
      for (const a of accts) {
        const lines = (totals.linesOf.get(a.id) ?? []).filter((l) => l.kind === 'detail');
        const base = [s.name, c.number ?? '', c.name, a.number ?? '', a.name];
        if (!lines.length) {
          out.push([...base, '', '', '', '', '', '', '', totals.estimate.get(a.id) ?? 0, a.quick_actual ?? '', notePlain(a.notes)]);
          continue;
        }
        lines.forEach((l, i) => out.push([
          ...base, l.description, l.amount, l.unit ?? '', l.x, l.rate, globalName(l.global_id), l.phase ?? '',
          totals.line.get(l.id) ?? 0, i === 0 ? a.quick_actual ?? '' : '', notePlain(l.notes),
        ]));
      }
    }
  }
  return out;
}

/** Saves text as a file on the device. */
export function downloadText(name: string, text: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
