// Word (.docx), including Google Docs downloaded as Word. A .docx is a zip; the script
// is word/document.xml. Paragraphs written with screenplay styles ("Scene Heading",
// "Character"…) are read by their style; the rest by their indent, like a PDF.
import { classify, type PlacedLine } from './layout';
import { dropTitlePage, headingNumber, xmlText } from './text';
import type { LineKind, RawLine } from './types';

/** Reads one file out of a zip, using the browser's own decompression. */
export async function unzipFile(data: ArrayBuffer, name: string): Promise<string | null> {
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  // The end of central directory record is in the last 64 KB.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("That file isn't a Word document (.docx).");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const fileName = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (fileName !== name) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) return decoder.decode(raw);
    if (method !== 8) throw new Error('That Word file is compressed in a way the app can\'t read.');
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).text();
  }
  return null;
}

/** Screenplay styles, by name or id with spaces and punctuation taken out. */
function styleKind(style: string): LineKind | null {
  const s = style.toLowerCase().replace(/[^a-z]/g, '');
  if (/sceneheading|slugline|scene$/.test(s)) return 'heading';
  if (/^character|charactername/.test(s)) return 'character';
  if (/parenthetical/.test(s)) return 'parenthetical';
  if (/dialog/.test(s)) return 'dialogue';
  if (/transition/.test(s)) return 'transition';
  if (/^(action|general|description)/.test(s)) return 'action';
  if (/^shot/.test(s)) return 'shot';
  return null;
}

export async function parseDocx(data: ArrayBuffer): Promise<RawLine[]> {
  const doc = await unzipFile(data, 'word/document.xml');
  if (!doc) throw new Error("That file isn't a Word document (.docx).");
  const stylesXml = (await unzipFile(data, 'word/styles.xml')) ?? '';
  const names = new Map<string, string>();
  for (const m of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    names.set(m[1], m[2].match(/<w:name w:val="([^"]+)"/)?.[1] ?? m[1]);
  }
  const body = doc.match(/<w:body>([\s\S]*)<\/w:body>/)?.[1] ?? doc;
  const placed: (PlacedLine & { style: LineKind | null })[] = [];
  let gap = false;
  for (const m of body.matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const p = m[1] ?? '';
    const props = p.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/)?.[1] ?? '';
    const styleId = props.match(/<w:pStyle w:val="([^"]+)"/)?.[1];
    const style = styleId ? styleKind(names.get(styleId) ?? styleId) ?? styleKind(styleId) : null;
    // Indent in twentieths of a point; tabs at the start count as half an inch each.
    const left = Number(props.match(/<w:ind\b[^>]*w:(?:left|start)="(-?\d+)"/)?.[1] ?? 0) / 20;
    const centered = /<w:jc w:val="(center|right|end)"/.exec(props)?.[1];
    const text = xmlText(p.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '')
      .replace(/<w:tab\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<[^>]+>/g, (_, t) => t ?? ''));
    const tabs = text.match(/^\t*/)?.[0].length ?? 0;
    const t = text.replace(/\t/g, ' ').replace(/[  ]+/g, ' ').trim();
    if (!t) { gap = true; continue; }
    const x = centered === 'right' || centered === 'end' ? 400 : centered === 'center' ? 200 : left + tabs * 36;
    placed.push({ text: t, x, gap, page: 1, page_y: 0, style });
    gap = false;
  }
  // Styled paragraphs keep their style; the rest are placed by indent.
  const guessed = classify(placed);
  const styledCount = placed.filter((l) => l.style).length;
  const lines: RawLine[] = styledCount >= placed.length / 2
    ? placed.map((l) => ({ kind: l.style ?? 'action', text: l.style === 'heading' ? l.text.toUpperCase() : l.text }))
    : guessed.map((l) => ({ kind: l.kind, text: l.kind === 'heading' ? l.text.toUpperCase() : l.text }));
  return dropTitlePage(lines.map((l) => (l.kind === 'heading' ? { ...l, ...headingNumber(l.text) } : l)));
}
