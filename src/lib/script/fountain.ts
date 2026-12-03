// Fountain (https://fountain.io): a screenplay written as plain text. Scene headings
// start with INT./EXT. (or a "."), names above dialogue are in capitals, transitions
// end in "TO:", and so on.
import { looksLikeHeading } from './text';
import type { RawLine } from './types';

/** Takes out *bold*, _underline_, notes [[ ]], boneyard /* *\/ and escapes. */
function clean(s: string) {
  return s.replace(/\[\[[\s\S]*?\]\]/g, '').replace(/\\([*_])/g, '\u0000$1')
    .replace(/\*+/g, '').replace(/(^|[\s(])_(?=\S)/g, '$1').replace(/(\S)_(?=[\s.,!?;:)]|$)/g, '$1')
    .replace(/\u0000/g, '').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/g, '');
}

const upper = (s: string) => /\p{Lu}/u.test(s) && s === s.toUpperCase();

export function parseFountain(source: string): RawLine[] {
  let text = source.replace(/\r\n?/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
  // A title page: "Title: ..." keys before the first blank line.
  if (/^\s*[A-Za-z][A-Za-z ]*:/.test(text)) {
    const blank = text.search(/\n\s*\n/);
    text = blank >= 0 ? text.slice(blank) : '';
  }
  const rows = text.split('\n');
  const out: RawLine[] = [];
  const blank = (i: number) => i < 0 || i >= rows.length || rows[i].trim() === '';
  const push = (kind: RawLine['kind'], t: string, extra: Partial<RawLine> = {}) => {
    const v = clean(t).trim();
    if (v) out.push({ kind, text: v, ...extra });
  };

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const line = raw.trim();
    if (!line) continue;
    // Page breaks, sections and synopses aren't script text.
    if (/^={3,}$/.test(line) || /^#/.test(line) || (/^=[^=]/.test(line))) continue;

    // Scene heading: forced with "." or INT./EXT. on its own line.
    const forced = /^\.[^.]/.test(line);
    if ((forced || (looksLikeHeading(line) && blank(i - 1) && blank(i + 1)))) {
      let h = forced ? line.slice(1) : line;
      const num = h.match(/\s*#([^#]+)#\s*$/);
      if (num) h = h.slice(0, num.index);
      push('heading', h.toUpperCase(), { scene_number: num ? num[1].trim() : null });
      continue;
    }
    // Centered text >like this<, then transitions (">" or CAPITALS ending in TO:).
    if (/^>.*<$/.test(line)) { push('centered', line.slice(1, -1)); continue; }
    if (/^>/.test(line) || (upper(line) && /(TO:|^FADE OUT\.?|^FADE TO BLACK\.?|^CUT TO BLACK\.?)$/.test(line) && blank(i - 1) && blank(i + 1))) { push('transition', line.replace(/^>\s*/, '')); continue; }
    if (/^~/.test(line)) { push('lyric', line.slice(1)); continue; }

    // A character: CAPITALS (or "@Name") on their own line, with dialogue straight after.
    const cue = /^@/.test(line) || (upper(line.replace(/\([^)]*\)/g, '')) && !/^!/.test(line));
    if (cue && blank(i - 1) && !blank(i + 1)) {
      push('character', line.replace(/^@/, ''));
      let speech: string[] = [];
      const flush = () => { if (speech.length) push('dialogue', speech.join('\n')); speech = []; };
      for (i++; i < rows.length && rows[i].trim() !== ''; i++) {
        const d = rows[i].trim();
        if (/^\(.*\)$/.test(d)) { flush(); push('parenthetical', d); } else if (/^~/.test(d)) { flush(); push('lyric', d.slice(1)); } else speech.push(d);
      }
      flush();
      continue;
    }

    // Anything else is action, one paragraph per block of lines.
    const block = [line.replace(/^!/, '')];
    while (i + 1 < rows.length && rows[i + 1].trim() !== '') block.push(rows[++i].replace(/^!/, '').trimEnd());
    push('action', block.join('\n'));
  }
  return out;
}
