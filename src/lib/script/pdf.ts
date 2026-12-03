// PDF: the text on each page and where it sits. Lines are sorted into kinds by their
// position across the page (see layout.ts). Page numbers, scene numbers in the margins,
// (MORE) and (CONTINUED) are taken out. A scanned PDF has no text to read.
import { classify, type PlacedLine } from './layout';
import { cueName, dropTitlePage, looksLikeHeading } from './text';
import type { ParsedLine } from './types';

/** A piece of text on a page, as pdf.js gives it. */
export interface PdfItem { str: string; x: number; y: number; width: number; height: number }
export interface PdfPage { width: number; height: number; items: PdfItem[] }

const NUM = /^[A-Z]?\d+[A-Z]*\.?$/;
const CONTINUED = /^\(?(MORE|CONTINUED|CONT'D|CONT’D)\)?:?$|^CONTINUED:?(\s*\(\d+\))?$/i;

/** Reads every page's text and positions with pdf.js (loaded only when a PDF is picked). */
export async function readPdfPages(data: ArrayBuffer): Promise<PdfPage[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  return pagesFrom(doc);
}

// deno-lint-ignore no-explicit-any
export async function pagesFrom(doc: any): Promise<PdfPage[]> {
  const pages: PdfPage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    // deno-lint-ignore no-explicit-any
    const items = content.items.filter((i: any) => typeof i.str === 'string' && i.str.trim()).map((i: any) => ({
      str: i.str, x: i.transform[4], y: i.transform[5], width: i.width, height: Math.abs(i.transform[3]) || i.height || 12,
    }));
    pages.push({ width: vp.width, height: vp.height, items });
  }
  return pages;
}

/** Turns pages of positioned text into script lines. */
export function parsePdfPages(pages: PdfPage[]): { lines: ParsedLine[]; pageCount: number } {
  const placed: PlacedLine[] = [];
  let more = false;
  pages.forEach((pg, pageIndex) => {
    // Rows of text, top to bottom: items within 2 points of each other share a row.
    const items = [...pg.items].sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: PdfItem[][] = [];
    for (const it of items) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(row[0].y - it.y) < 2) row.push(it); else rows.push([it]);
    }
    let lastY: number | null = null;
    let lineH = 12;
    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      // Scene numbers printed in the margins either side of a heading.
      let sceneNumber: string | null = null;
      if (row.length > 1 && NUM.test(row[0].str.trim()) && row[1].x - (row[0].x + row[0].width) > 12) sceneNumber = row.shift()!.str.trim().replace(/\.$/, '');
      if (row.length > 1 && NUM.test(row[row.length - 1].str.trim())) {
        const last = row[row.length - 1];
        const prev = row[row.length - 2];
        if (last.x - (prev.x + prev.width) > 24) { const n = row.pop()!.str.trim().replace(/\.$/, ''); sceneNumber ??= n; }
      }
      let text = '';
      let end = row[0].x;
      for (const it of row) {
        const space = text && it.x - end > it.height * 0.2 && !text.endsWith(' ') && !it.str.startsWith(' ');
        text += (space ? ' ' : '') + it.str;
        end = it.x + it.width;
      }
      text = text.replace(/\s+/g, ' ').trim();
      const y = row[0].y;
      lineH = row[0].height || lineH;
      // Page numbers at the top or bottom, and (MORE) / CONTINUED: marks.
      const nearEdge = y > pg.height - 60 || y < 60;
      if ((nearEdge && /^\d+\.?$/.test(text)) || CONTINUED.test(text)) { if (/MORE/i.test(text)) more = true; lastY = y; continue; }
      if (sceneNumber && !looksLikeHeading(text)) { text = `${sceneNumber} ${text}`; sceneNumber = null; }
      const gap = lastY == null ? true : lastY - y > lineH * 1.6;
      lastY = y;
      const top = Math.min(72, pg.height * 0.09);
      placed.push({
        text, x: row[0].x, gap: gap || placed.length === 0, page: pageIndex + 1, scene_number: sceneNumber, contd: more,
        page_y: Math.max(0, Math.min(1, (pg.height - y - top) / (pg.height - 2 * top))),
      });
      more = false;
    }
    if (pageIndex < pages.length - 1) lastY = null;
  });
  // A speech carried over a page break (MORE) repeats the name with (CONT'D): keep one.
  const kept: ReturnType<typeof classify> = [];
  let lastCue = '';
  for (const l of classify(placed)) {
    if (l.kind === 'character') {
      const cue = cueName(l.text);
      if (l.contd && cue === lastCue) continue;
      lastCue = cue;
    }
    kept.push(l);
  }
  let lines = dropTitlePage(kept).map((l) => ({
    kind: l.kind, text: l.kind === 'heading' ? l.text.toUpperCase() : l.text, page: l.page, page_y: l.page_y,
    ...(l.kind === 'heading' ? { scene_number: l.scene_number ?? null } : {}),
  }));
  // Pages count from the first page of the script itself, not a title page.
  const first = lines[0]?.page ?? 1;
  if (first > 1) lines = lines.map((l) => ({ ...l, page: l.page - first + 1 }));
  const pageCount = Math.max(1, pages.length - first + 1);
  return { lines, pageCount };
}
