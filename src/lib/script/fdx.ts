// Final Draft (.fdx): XML where every paragraph says what it is ("Scene Heading",
// "Character"…) and headings carry their scene numbers. Read with plain text matching
// so it works the same in the browser and in tests.
import { xmlText } from './text';
import type { LineKind, RawLine } from './types';

const KINDS: Record<string, LineKind | null> = {
  'scene heading': 'heading', action: 'action', general: 'action', character: 'character', dialogue: 'dialogue',
  parenthetical: 'parenthetical', transition: 'transition', shot: 'shot', lyrics: 'lyric',
  'cast list': null, 'new act': null, 'end of act': null,
};

const attr = (attrs: string, name: string) => attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

export function parseFdx(xml: string): RawLine[] {
  const body = xml
    .replace(/<TitlePage>[\s\S]*?<\/TitlePage>/g, '')
    .replace(/<HeaderAndFooter[\s\S]*?<\/HeaderAndFooter>/g, '')
    // Dual dialogue wraps two speeches in one paragraph: read them one after the other.
    .replace(/<Paragraph\b[^>]*>\s*<DualDialogue>([\s\S]*?)<\/DualDialogue>\s*<\/Paragraph>/g, '$1');
  const content = body.match(/<Content>([\s\S]*?)<\/Content>/)?.[1] ?? '';
  if (!content) throw new Error("That doesn't look like a Final Draft file: it has no script content.");
  const out: RawLine[] = [];
  for (const m of content.matchAll(/<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g)) {
    const type = (attr(m[1], 'Type') ?? 'Action').toLowerCase();
    const kind = type in KINDS ? KINDS[type] : 'action';
    if (!kind) continue;
    const text = xmlText([...m[2].matchAll(/<Text\b[^>]*>([\s\S]*?)<\/Text>/g)].map((t) => t[1]).join(''))
      .replace(/\r/g, '').replace(/\t/g, ' ').trim();
    if (!text) continue;
    out.push(kind === 'heading'
      ? { kind, text: text.toUpperCase(), scene_number: attr(m[1], 'Number') || null }
      : { kind, text });
  }
  return out;
}
