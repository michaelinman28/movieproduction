// What a script file becomes in the browser before it's sent: its lines, in order.
// Only these lines are stored; the file itself never leaves the device.

export type ScriptFormat = 'fdx' | 'fountain' | 'pdf' | 'docx' | 'text';
export type LineKind = 'heading' | 'action' | 'character' | 'dialogue' | 'parenthetical' | 'transition' | 'shot' | 'lyric' | 'centered';

export interface ParsedLine {
  kind: LineKind;
  text: string;
  /** The page it starts on, from 1. */
  page: number;
  /** How far down the page it starts: 0 top, 1 bottom. */
  page_y: number;
  /** Headings: the scene number written in the script, e.g. "12A". */
  scene_number?: string | null;
}

export interface ParsedScript {
  format: ScriptFormat;
  lines: ParsedLine[];
  pageCount: number;
  /** Whether the pages were laid out by the app (Fountain, Final Draft, Word) rather than read from the file (PDF). */
  pagesEstimated: boolean;
}

/** A line before it has a page (formats with no fixed pages get one from `layOutPages`). */
export type RawLine = Omit<ParsedLine, 'page' | 'page_y'>;
