// Checks the script readers against the same sample script in every format.
// Run with: npm run test:script (remake the samples with npx tsx tests/fixtures/make-scripts.ts)
import fs from 'fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseDocx } from '../src/lib/script/docx';
import { parseFdx } from '../src/lib/script/fdx';
import { parseFountain } from '../src/lib/script/fountain';
import { pagesFrom, parsePdfPages } from '../src/lib/script/pdf';
import { cueName, eighthsText, layOutPages, readHeading, sceneEighths, titleCase } from '../src/lib/script/text';
import type { ParsedLine, RawLine } from '../src/lib/script/types';

let pass = 0;
let fail = 0;
function expect(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else { fail++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)); }
}

const dir = 'tests/fixtures/scripts';
const buf = (f: string) => { const b = fs.readFileSync(`${dir}/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const HEADINGS = ['EXT. FOREST TRAIL - DAY', 'INT. CABIN - KITCHEN - NIGHT', 'EXT. RANGER STATION - DAWN', 'INT./EXT. CAR - MOVING - DAY', 'EXT. WATERFALL - DUSK'];
const CUES = ['DALE', 'ELLIE', 'GRACE', 'MARK', 'RANGER DALE'];

/** What every format should read from the sample. */
function checkScript(name: string, lines: (RawLine | ParsedLine)[], opts: { numbers?: boolean } = {}) {
  const heads = lines.filter((l) => l.kind === 'heading');
  expect(`${name}: five scene headings`, heads.length === 5 && heads.every((h, i) => h.text === HEADINGS[i]), heads.map((h) => h.text));
  if (opts.numbers !== false) expect(`${name}: scene numbers`, heads.map((h) => h.scene_number).join() === '1,2,3,4,5', heads.map((h) => h.scene_number));
  const cues = [...new Set(lines.filter((l) => l.kind === 'character').map((l) => cueName(l.text)))].sort();
  expect(`${name}: who speaks`, cues.join() === CUES.join(), cues);
  expect(`${name}: no title page`, !lines.some((l) => /Written by|Sample Writer|THE LOST DRONE/.test(l.text)), lines.slice(0, 3));
  expect(`${name}: starts with FADE IN:`, /FADE IN/.test(lines[0]?.text ?? ''), lines[0]);
  const paren = lines.find((l) => l.kind === 'parenthetical');
  expect(`${name}: a parenthetical`, !!paren && /^\(not looking at\s+him\)$/.test(paren.text), paren);
  const ellieInStation = lines.slice(lines.findIndex((l) => l.text === HEADINGS[2]), lines.findIndex((l) => l.text === HEADINGS[3]))
    .filter((l) => l.kind === 'character' && cueName(l.text) === 'ELLIE').length;
  expect(`${name}: Ellie speaks once at the ranger station`, ellieInStation === 1, ellieInStation);
  const dialogue = lines.filter((l) => l.kind === 'dialogue').map((l) => l.text).join(' ');
  expect(`${name}: dialogue is kept whole`, dialogue.includes('If the battery died, it came down somewhere between here and the falls.'), dialogue.slice(0, 200));
  expect(`${name}: transitions`, lines.filter((l) => l.kind === 'transition').map((l) => l.text).join() === 'CUT TO:,FADE OUT.', lines.filter((l) => l.kind === 'transition'));
  expect(`${name}: the O.S. cue`, lines.some((l) => l.kind === 'character' && l.text === 'ELLIE (O.S.)'));
}

// Headings and names
expect('heading parts', JSON.stringify(readHeading('INT. CABIN - KITCHEN - NIGHT')) === JSON.stringify({ int_ext: 'int', set_name: 'Cabin - Kitchen', time_of_day: 'night' }), readHeading('INT. CABIN - KITCHEN - NIGHT'));
expect('INT./EXT.', readHeading('INT./EXT. CAR - MOVING - DAY').int_ext === 'int_ext' && readHeading('INT./EXT. CAR - MOVING - DAY').set_name === 'Car - Moving');
expect('I/E and continuous', JSON.stringify(readHeading('I/E. TRUCK - CONTINUOUS')) === JSON.stringify({ int_ext: 'int_ext', set_name: 'Truck', time_of_day: null }), readHeading('I/E. TRUCK - CONTINUOUS'));
expect('no time of day', readHeading('EXT. WATERFALL').time_of_day === null && readHeading('EXT. WATERFALL').set_name === 'Waterfall');
expect('dawn and dusk', readHeading('EXT. LAKE - SUNSET').time_of_day === 'dusk' && readHeading('EXT. LAKE - EARLY MORNING').time_of_day === 'dawn');
expect('cue names', cueName("DALE (V.O.)") === 'DALE' && cueName("RANGER DALE (CONT'D)") === 'RANGER DALE' && cueName('@McKenzie') === 'MCKENZIE');
expect('title case', titleCase('RANGER DALE') === 'Ranger Dale' && titleCase("MCKENZIE'S CABIN OF THE WOODS") === "McKenzie's Cabin of the Woods", titleCase("MCKENZIE'S CABIN OF THE WOODS"));
expect('eighths text', eighthsText(11) === '1 3/8' && eighthsText(8) === '1' && eighthsText(3) === '3/8');

// Fountain
const fountain = parseFountain(fs.readFileSync(`${dir}/lost-drone.fountain`, 'utf8'));
checkScript('fountain', fountain);
expect('fountain: forced heading and notes', (() => {
  const l = parseFountain('.FLASHBACK #7A#\n\nShe [[note to self]] *runs*.\n\n!LOUD NOISE\n\n~La la\n');
  return l[0].kind === 'heading' && l[0].text === 'FLASHBACK' && l[0].scene_number === '7A' && l[1].text === 'She runs.' && l[2].kind === 'action' && l[3].kind === 'lyric';
})());
const laid = layOutPages(fountain);
expect('fountain: laid out on pages', laid.pageCount >= 2 && laid.lines.every((l) => l.page >= 1 && l.page_y >= 0 && l.page_y <= 1), laid.pageCount);
const eighths = sceneEighths(laid.lines);
expect('fountain: every scene has a length', eighths.size === 5 && [...eighths.values()].every((n) => n >= 1 && n <= 16), [...eighths.values()]);

// Final Draft
checkScript('fdx', parseFdx(fs.readFileSync(`${dir}/lost-drone.fdx`, 'utf8')));
expect('fdx: not a Final Draft file', (() => { try { parseFdx('<x/>'); return false; } catch { return true; } })());

// Word
checkScript('word with styles', await parseDocx(buf('lost-drone-styled.docx')), { numbers: false });
checkScript('word without styles', await parseDocx(buf('lost-drone-plain.docx')));

// PDF
const doc = await getDocument({ data: new Uint8Array(buf('lost-drone.pdf')), useSystemFonts: false }).promise;
const pdfPages = await pagesFrom(doc);
const pdf = parsePdfPages(pdfPages);
checkScript('pdf', pdf.lines);
expect('pdf: pages count from the script, not the title page', pdf.pageCount === pdfPages.length - 1 && pdf.lines[0].page === 1 && pdf.lines[pdf.lines.length - 1].page === pdf.pageCount, pdf.pageCount);
expect('pdf: no page numbers or (MORE)', !pdf.lines.some((l) => /^\d+\.$|MORE/.test(l.text)));
const pdfEighths = sceneEighths(pdf.lines);
expect('pdf: scene lengths', [...pdfEighths.values()].every((n) => n >= 1 && n <= 12), [...pdfEighths.values()]);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
