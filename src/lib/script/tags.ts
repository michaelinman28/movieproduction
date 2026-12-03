// Highlights on the script: where they fall in each line, which scene words are in,
// and finding the same words elsewhere. Pure functions, so they're tested on their own.
import type { ScriptLine, ScriptTag, ScriptTagSpan } from '../api';

/** A stretch of one line's text and the highlights covering it (none for plain text). */
export interface Segment { from: number; to: number; tags: ScriptTag[] }

/** Lines that can hold a highlight: not the names above dialogue, which link to their character already. */
export const taggable = (l: Pick<ScriptLine, 'kind'>) => l.kind !== 'character';

/**
 * Each line's text cut into segments at the edges of the highlights on it. A highlight
 * running over several lines covers the end of its first line, all of the ones between
 * and the start of its last. Lines with no highlights aren't in the map.
 */
export function lineSegments(lines: ScriptLine[], tags: ScriptTag[]): Map<string, Segment[]> {
  const index = new Map(lines.map((l, i) => [l.id, i]));
  const ranges = new Map<string, { from: number; to: number; tag: ScriptTag }[]>();
  for (const t of tags) {
    const a = index.get(t.start_line_id);
    const b = index.get(t.end_line_id);
    if (a == null || b == null || b < a) continue;
    for (let i = a; i <= b; i++) {
      const l = lines[i];
      const from = i === a ? Math.min(t.start_offset, l.text.length) : 0;
      const to = i === b ? Math.min(t.end_offset, l.text.length) : l.text.length;
      if (to <= from) continue;
      const list = ranges.get(l.id) ?? [];
      list.push({ from, to, tag: t });
      ranges.set(l.id, list);
    }
  }
  const out = new Map<string, Segment[]>();
  for (const [id, list] of ranges) {
    const text = lines[index.get(id)!].text;
    const cuts = [...new Set([0, text.length, ...list.flatMap((r) => [r.from, r.to])])].sort((x, y) => x - y);
    const segs: Segment[] = [];
    for (let k = 0; k < cuts.length - 1; k++) {
      const from = cuts[k], to = cuts[k + 1];
      if (to <= from) continue;
      segs.push({ from, to, tags: list.filter((r) => r.from <= from && r.to >= to).map((r) => r.tag) });
    }
    out.set(id, segs);
  }
  return out;
}

/** The scene a line is in: the one linked to the nearest heading at or above it. */
export function sceneAt(lines: ScriptLine[], index: number): string | null {
  for (let i = Math.min(index, lines.length - 1); i >= 0; i--) if (lines[i].kind === 'heading') return lines[i].scene_id;
  return null;
}

const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}'’-]/u.test(ch);

/**
 * Tidies a selection: drops spaces and punctuation at its ends and widens it to whole
 * words, so "the dro" becomes "the drone". Returns null if nothing is left.
 */
export function snapSpan(lines: ScriptLine[], s: { start: number; startOffset: number; end: number; endOffset: number }) {
  let { start, startOffset, end, endOffset } = s;
  const text = (i: number) => lines[i]?.text ?? '';
  // Ends that sit at a line's very end or start move onto the next/previous line's text.
  while (start < end && startOffset >= text(start).length) { start++; startOffset = 0; }
  while (end > start && endOffset <= 0) { end--; endOffset = text(end).length; }
  // Skip spaces and punctuation at the ends.
  while (startOffset < text(start).length && !isWordChar(text(start)[startOffset])) startOffset++;
  while (endOffset > 0 && !isWordChar(text(end)[endOffset - 1])) endOffset--;
  if (start === end && endOffset <= startOffset) return null;
  // Widen to whole words.
  while (startOffset > 0 && isWordChar(text(start)[startOffset - 1])) startOffset--;
  while (endOffset < text(end).length && isWordChar(text(end)[endOffset])) endOffset++;
  const quote = start === end
    ? text(start).slice(startOffset, endOffset)
    : [text(start).slice(startOffset), ...lines.slice(start + 1, end).map((l) => l.text), text(end).slice(0, endOffset)].join(' ');
  const clean = quote.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 500) return null;
  return { start, startOffset, end, endOffset, quote: clean };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every other place the same words appear (whole words, any case) in lines that can be
 * highlighted, leaving out places already highlighted as `item` and `skip` itself.
 */
export function otherMentions(lines: ScriptLine[], tags: ScriptTag[], quote: string, item: (t: ScriptTag) => boolean, skip?: { lineId: string; from: number }): ScriptTagSpan[] {
  const words = quote.trim();
  if (!words || words.includes('\n')) return [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}'’-])${escapeRe(words).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}'’-])`, 'giu');
  const mine = tags.filter(item);
  const out: ScriptTagSpan[] = [];
  lines.forEach((l, i) => {
    if (!taggable(l)) return;
    for (const m of l.text.matchAll(re)) {
      const from = m.index ?? 0, to = from + m[0].length;
      if (skip && skip.lineId === l.id && skip.from === from) continue;
      const covered = mine.some((t) => t.start_line_id === l.id && t.end_line_id === l.id && t.start_offset < to && t.end_offset > from)
        || mine.some((t) => t.start_line_id !== t.end_line_id && (t.start_line_id === l.id || t.end_line_id === l.id));
      if (covered) continue;
      out.push({ scene_id: sceneAt(lines, i), start_line_id: l.id, start_offset: from, end_line_id: l.id, end_offset: to, quote: m[0] });
    }
  });
  return out;
}

/** A color at about a quarter strength, for the highlight behind the words. */
export const tint = (hex: string) => `${hex}47`;

/** The background for words under one or more highlights: one color, or stripes of each. */
export function markBackground(colors: string[]) {
  const list = [...new Set(colors)];
  if (list.length <= 1) return tint(list[0] ?? '#64748b');
  const step = 100 / list.length;
  return `linear-gradient(to bottom, ${list.map((c, i) => `${tint(c)} ${i * step}% ${(i + 1) * step}%`).join(', ')})`;
}
