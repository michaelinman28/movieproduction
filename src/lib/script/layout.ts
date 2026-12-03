// Telling a scene heading from dialogue from a character's name by where each line
// sits across the page, for PDFs and Word files that have no screenplay styles. On a
// standard script, action starts 1.5" from the left edge, dialogue 2.5", parentheticals
// about 3.1" and character names about 3.7"; transitions sit at the right.
import { headingNumber, looksLikeHeading } from './text';
import type { LineKind } from './types';

export interface PlacedLine {
  text: string;
  /** Where the line starts, in points (1/72") from wherever the page's text starts. */
  x: number;
  /** A blank line (or more) above it. */
  gap: boolean;
  page: number;
  page_y: number;
  /** A scene number printed beside a heading, already taken off the text. */
  scene_number?: string | null;
  /** The first line after a (MORE): a speech carried over from the page before. */
  contd?: boolean;
}

export interface Classified extends PlacedLine { kind: LineKind }

const upper = (s: string) => /\p{Lu}/u.test(s) && s === s.toUpperCase();

/** The most common starting point, which on a script is the action margin. */
export function actionMargin(lines: { x: number; text: string }[]) {
  const counts = new Map<number, number>();
  for (const l of lines) {
    if (!l.text.trim()) continue;
    const k = Math.round(l.x / 6) * 6;
    counts.set(k, (counts.get(k) ?? 0) + l.text.length);
  }
  let best = 0;
  let most = -1;
  for (const [k, n] of counts) if (n > most || (n === most && k < best)) { best = k; most = n; }
  return best;
}

/** Sorts placed lines into kinds, then joins wrapped lines into paragraphs. */
export function classify(lines: PlacedLine[]): Classified[] {
  const base = actionMargin(lines);
  const kinds: Classified[] = lines.map((l) => {
    const t = l.text.trim();
    const rel = l.x - base;
    let kind: LineKind = 'action';
    if (rel < 30 && looksLikeHeading(headingNumber(t).text)) kind = 'heading';
    else if (upper(t) && (/(TO:|FADE OUT\.?|FADE TO BLACK\.?|CUT TO BLACK\.?)$/.test(t)) && (rel > 120 || l.gap)) kind = 'transition';
    else if (rel >= 100 && rel < 250 && upper(t.replace(/\([^)]*\)/g, '')) && t.length <= 45) kind = 'character';
    else if (rel >= 40 && rel < 180 && /^\(/.test(t)) kind = 'parenthetical';
    else if (rel >= 40 && rel < 130) kind = 'dialogue';
    else if (rel >= 250 && upper(t)) kind = 'transition';
    return { ...l, text: t, kind };
  });
  // Dialogue only follows a name; a name is only a name with dialogue after it.
  for (let i = 0; i < kinds.length; i++) {
    const k = kinds[i];
    const prev = kinds[i - 1];
    // A parenthetical that wraps: its second line starts without "(".
    if (prev?.kind === 'parenthetical' && !k.gap && !/\)\s*$/.test(prev.text) && k.kind === 'dialogue') k.kind = 'parenthetical';
    if ((k.kind === 'dialogue' || k.kind === 'parenthetical') && (k.gap || !prev || !['character', 'dialogue', 'parenthetical'].includes(prev.kind))) k.kind = 'action';
    if (k.kind === 'character') {
      const next = kinds[i + 1];
      if (!next || next.gap || !(next.x - base >= 40 && next.x - base < 180)) k.kind = 'action';
    }
  }
  // Join a paragraph's wrapped lines: same kind, no blank line between.
  const out: Classified[] = [];
  for (const k of kinds) {
    const prev = out[out.length - 1];
    const joins = prev && !k.gap && prev.kind === k.kind && (['action', 'dialogue', 'heading'].includes(k.kind) || (k.kind === 'parenthetical' && !/\)\s*$/.test(prev.text)))
      && !(k.kind === 'heading' && looksLikeHeading(k.text));
    if (joins) prev.text = `${prev.text} ${k.text}`;
    else out.push({ ...k });
  }
  return out;
}
