// Reads a script file in the browser. Nothing is uploaded here: the caller sends only
// the lines this returns.
import { parseDocx } from './docx';
import { parseFdx } from './fdx';
import { parseFountain } from './fountain';
import { parsePdfPages, readPdfPages } from './pdf';
import { layOutPages } from './text';
import type { ParsedScript, ScriptFormat } from './types';

export * from './types';
export { cueName, eighthsText, readHeading, sceneEighths, titleCase } from './text';

/** The file types the import takes, for the file picker. */
export const SCRIPT_ACCEPT = '.fdx,.fountain,.spmd,.txt,.pdf,.docx';

export function formatOf(fileName: string): ScriptFormat | null {
  const ext = fileName.toLowerCase().match(/\.([a-z]+)$/)?.[1];
  return ext === 'fdx' ? 'fdx' : ext === 'fountain' || ext === 'spmd' ? 'fountain' : ext === 'txt' ? 'text'
    : ext === 'pdf' ? 'pdf' : ext === 'docx' ? 'docx' : null;
}

export async function parseScriptFile(file: File): Promise<ParsedScript> {
  const format = formatOf(file.name);
  if (!format) throw new Error('Pick a Final Draft (.fdx), Fountain (.fountain), PDF (.pdf), Word (.docx) or plain text (.txt) file. For a Google Doc, choose File > Download > Microsoft Word first.');
  let result: ParsedScript;
  if (format === 'pdf') {
    const { lines, pageCount } = parsePdfPages(await readPdfPages(await file.arrayBuffer()));
    result = { format, lines, pageCount, pagesEstimated: false };
  } else {
    const raw = format === 'fdx' ? parseFdx(await file.text())
      : format === 'docx' ? await parseDocx(await file.arrayBuffer())
        : parseFountain(await file.text());
    const { lines, pageCount } = layOutPages(raw);
    result = { format, lines, pageCount, pagesEstimated: true };
  }
  if (!result.lines.length) {
    throw new Error(format === 'pdf'
      ? "There's no text in that PDF to read. It may be a scan or a photo; export the script as a PDF from your screenwriting app instead."
      : "There's no script text in that file.");
  }
  return result;
}
