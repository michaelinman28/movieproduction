// Reading scene headings and character names, and laying out pages, the same way for
// every format.
import type { ParsedLine, RawLine } from './types';

/**
 * The name in a character cue, without extensions and marks: "DALE (V.O.)" and
 * "DALE (CONT'D)" are both DALE. Keep in step with cueName in
 * supabase/functions/api/routes/scripts.ts, which links cues to characters.
 */
export function cueName(text: string) {
  return text.replace(/\^\s*$/, '').replace(/\([^)]*\)/g, ' ').replace(/^@/, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

const HEADING = /^(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|INT\.?\s*-\s*EXT|I\s*\/\s*E|INT|EXT|EST)\.?(\s+|\.|$)/i;

/** Whether a line reads as a scene heading ("INT. CABIN - NIGHT"). */
export const looksLikeHeading = (text: string) => HEADING.test(text.trim());

export type IntExt = 'int' | 'ext' | 'int_ext';
export type TimeOfDay = 'day' | 'night' | 'dawn' | 'dusk';

const TIMES: [RegExp, TimeOfDay][] = [
  [/\b(DAWN|SUNRISE|FIRST LIGHT|EARLY MORNING)\b/, 'dawn'],
  [/\b(DUSK|SUNSET|MAGIC HOUR|TWILIGHT|GOLDEN HOUR)\b/, 'dusk'],
  [/\b(NIGHT|EVENING|MIDNIGHT|LATE NIGHT)\b/, 'night'],
  [/\b(DAY|MORNING|AFTERNOON|NOON|MIDDAY)\b/, 'day'],
];

/** "Ranger Station" from "RANGER STATION": words capitalised, small words kept small. */
export function titleCase(text: string) {
  const small = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
  return text.toLowerCase().split(/(\s+|-|\/)/).map((w, i) => (i > 0 && small.has(w) ? w : w.replace(/^(\p{L})/u, (c) => c.toUpperCase())))
    .join('').replace(/\b(Mc)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/'S\b/g, "'s");
}

/** The parts of a scene heading: INT/EXT, the set's name, and the time of day. */
export function readHeading(text: string): { int_ext: IntExt | null; set_name: string; time_of_day: TimeOfDay | null } {
  let t = text.trim().replace(/\s+/g, ' ');
  const m = t.match(HEADING);
  let int_ext: IntExt | null = null;
  if (m) {
    const p = m[1].toUpperCase().replace(/[\s.]/g, '');
    int_ext = p === 'INT' ? 'int' : p === 'EXT' || p === 'EST' ? 'ext' : 'int_ext';
    t = t.slice(m[0].length).trim();
  }
  let time_of_day: TimeOfDay | null = null;
  // The time of day is after the last dash: "CABIN - KITCHEN - NIGHT".
  const dash = t.search(/\s[-–—]+\s?[^-–—]*$/);
  if (dash >= 0) {
    const tail = t.slice(dash).replace(/^[\s\-–—]+/, '').toUpperCase();
    const found = TIMES.find(([re]) => re.test(tail));
    if (found || /\b(CONTINUOUS|LATER|MOMENTS LATER|SAME|SAME TIME)\b/.test(tail)) {
      time_of_day = found?.[1] ?? null;
      t = t.slice(0, dash).trim();
    }
  }
  return { int_ext, set_name: titleCase(t.replace(/[\s\-–—.]+$/, '')), time_of_day };
}

// ---- Pages ------------------------------------------------------------------------------
// For formats with no fixed pages (Fountain, Final Draft, Word), pages are laid out the
// way a standard screenplay prints: Courier 12, 55 lines a page, each kind of line its
// usual width, and a blank line before headings, action, characters and transitions.

const LINES_PER_PAGE = 55;
const WIDTH: Record<RawLine['kind'], number> = {
  heading: 61, action: 61, shot: 61, centered: 61, lyric: 35, transition: 61, character: 38, dialogue: 35, parenthetical: 28,
};
const SPACE_BEFORE: Record<RawLine['kind'], number> = {
  heading: 2, action: 1, shot: 1, centered: 1, lyric: 0, transition: 1, character: 1, dialogue: 0, parenthetical: 0,
};

/** How many printed lines a paragraph takes at its kind's width. */
export function printedRows(kind: RawLine['kind'], text: string) {
  const width = WIDTH[kind];
  return text.split('\n').reduce((n, part) => {
    const words = part.trim().split(/\s+/);
    let rows = 1;
    let len = 0;
    for (const w of words) {
      if (len && len + 1 + w.length > width) { rows++; len = w.length; } else len += (len ? 1 : 0) + w.length;
    }
    return n + rows;
  }, 0);
}

/** Gives each line a page and a place on it, as the script would print. */
export function layOutPages(raw: RawLine[]): { lines: ParsedLine[]; pageCount: number } {
  let page = 1;
  let row = 0;
  const lines = raw.map((l, i) => {
    const rows = printedRows(l.kind, l.text);
    const before = i === 0 || row === 0 ? 0 : SPACE_BEFORE[l.kind];
    if (row > 0 && row + before + Math.min(rows, 4) > LINES_PER_PAGE) { page++; row = 0; } else row += before;
    const at = { ...l, page, page_y: Math.min(1, row / LINES_PER_PAGE) };
    row += rows;
    while (row >= LINES_PER_PAGE) { row -= LINES_PER_PAGE; page++; }
    return at;
  });
  return { lines, pageCount: row === 0 ? Math.max(1, page - 1) : page };
}

/**
 * Each scene's length in eighths of a page (the industry's unit: 11 = 1 3/8 pages),
 * from where its heading starts to where the next one does. At least 1.
 */
export function sceneEighths(lines: (Pick<ParsedLine, 'kind' | 'text'> & { page: number | null; page_y: number | null })[]): Map<number, number> {
  const pos = (l: { page: number | null; page_y: number | null }) => (l.page ?? 1) - 1 + (l.page_y ?? 0);
  const out = new Map<number, number>();
  const heads = lines.map((l, i) => (l.kind === 'heading' ? i : -1)).filter((i) => i >= 0);
  const last = lines[lines.length - 1];
  const end = last ? pos(last) + printedRows(last.kind, last.text) / LINES_PER_PAGE : 0;
  heads.forEach((h, n) => {
    const to = n + 1 < heads.length ? pos(lines[heads[n + 1]]) : end;
    out.set(h, Math.max(1, Math.round((to - pos(lines[h])) * 8)));
  });
  return out;
}

/** "1 3/8" from 11 eighths. */
export function eighthsText(n: number | null | undefined) {
  if (n == null) return '';
  const whole = Math.floor(n / 8);
  const rest = n % 8;
  return [whole ? String(whole) : '', rest ? `${rest}/8` : ''].filter(Boolean).join(' ') || '0';
}

/**
 * Drops a title page: lines before the first scene heading (or FADE IN:) when they
 * include "Written by" and the like.
 */
export function dropTitlePage<T extends { kind: RawLine['kind']; text: string }>(lines: T[]): T[] {
  const start = lines.findIndex((l) => l.kind === 'heading' || /^\s*FADE IN/i.test(l.text));
  if (start <= 0) return lines;
  const before = lines.slice(0, start);
  return before.some((l) => /\b(written by|screenplay by|story by|teleplay by)\b|^\s*by\s*$/i.test(l.text)) ? lines.slice(start) : lines;
}

/** Decodes the five XML entities and numeric character references. */
export function xmlText(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k[0] === '#') return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[k];
  });
}

/** "12 INT. CABIN - NIGHT 12" → the heading and its number. */
export function headingNumber(text: string): { text: string; scene_number: string | null } {
  const m = text.match(/^([A-Z]?\d+[A-Z]*)\.?\s+(.*?)(?:\s+\1\.?)?$/i);
  return m && looksLikeHeading(m[2]) ? { text: m[2], scene_number: m[1] } : { text, scene_number: null };
}
