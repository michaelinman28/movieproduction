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
import type { Scene } from '../src/lib/api';
import { carryHighlights, draftChanges } from '../src/lib/script/carry';
import { omittedScenes, revisedLines, nextRevisionColor } from '../src/lib/script/revisions';
import { lineSegments, markBackground, otherMentions, sceneAt, snapSpan } from '../src/lib/script/tags';
import type { ScriptLine, ScriptTag } from '../src/lib/api';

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

// ---- Highlights ----
{
  const L = (seq: number, kind: ScriptLine['kind'], text: string, scene_id: string | null = null): ScriptLine =>
    ({ id: `l${seq}`, seq, kind, text, page: 1, page_y: 0, scene_number: null, scene_id, character_id: null });
  const lines = [
    L(0, 'heading', 'EXT. FOREST - DAY', 's1'), L(1, 'action', 'Ellie flies the drone over the trees.'),
    L(2, 'character', 'ELLIE'), L(3, 'dialogue', 'Come on, drone!'),
    L(4, 'heading', 'INT. CABIN - NIGHT', 's2'), L(5, 'action', 'A broken drone sits on the table. Drones everywhere.'),
  ];
  const tag = (id: string, a: string, af: number, b: string, bt: number, element_id = 'e1'): ScriptTag => ({
    id, version_id: 'v', project_id: 'p', scene_id: 's1', start_line_id: a, start_offset: af, end_line_id: b, end_offset: bt, quote: 'x',
    kind: 'element', character_id: null, location_id: null, element_id, made_link: true, created_by: null, created_at: '' });
  expect('scene of a line', sceneAt(lines, 3) === 's1' && sceneAt(lines, 5) === 's2' && sceneAt(lines, 4) === 's2');
  const snapped = snapSpan(lines, { start: 1, startOffset: 18, end: 1, endOffset: 22 });
  expect('snap widens to whole words', snapped?.quote === 'drone' && snapped.startOffset === 16 && snapped.endOffset === 21, snapped);
  const trimmed = snapSpan(lines, { start: 1, startOffset: 15, end: 1, endOffset: 22 });
  expect('snap drops spaces at the ends', trimmed?.quote === 'drone', trimmed);
  expect('nothing but spaces is nothing', snapSpan(lines, { start: 1, startOffset: 5, end: 1, endOffset: 6 }) === null);
  const across = snapSpan(lines, { start: 0, startOffset: 6, end: 1, endOffset: 5 });
  expect('a selection over two lines', across?.quote === 'FOREST - DAY Ellie' && across.start === 0 && across.end === 1, across);
  const segs = lineSegments(lines, [tag('t1', 'l1', 16, 'l1', 21), tag('t2', 'l1', 0, 'l1', 5, 'e2'), tag('t3', 'l1', 10, 'l1', 21, 'e3')]);
  const s1 = segs.get('l1')!;
  expect('segments cover the line', s1.map((g) => lines[1].text.slice(g.from, g.to)).join('') === lines[1].text);
  expect('overlapping highlights share a segment', s1.find((g) => lines[1].text.slice(g.from, g.to) === 'drone')?.tags.length === 2, s1.map((g) => [g.from, g.to, g.tags.length]));
  const multi = lineSegments(lines, [tag('t4', 'l0', 5, 'l1', 5)]);
  expect('a highlight over two lines', lines[0].text.slice(multi.get('l0')![1].from) === 'FOREST - DAY' && multi.get('l1')![0].to === 5);
  expect('lines with no highlight are left alone', !segs.has('l3'));
  const more = otherMentions(lines, [tag('t1', 'l1', 16, 'l1', 21)], 'drone', (t) => t.element_id === 'e1');
  expect('other mentions: whole words, any case, not the names above dialogue', more.length === 2 && more.every((m) => m.quote.toLowerCase() === 'drone') && more[1].scene_id === 's2', more);
  expect('other mentions skip "Drones"', !more.some((m) => m.start_line_id === 'l5' && m.start_offset > 40));
  expect('stripes for two colors', markBackground(['#111111', '#222222']).startsWith('linear-gradient') && markBackground(['#111111']) === '#11111147');
}

// ---- A new draft ----
{
  const L = (v: string, seq: number, kind: ScriptLine['kind'], text: string, scene_id: string | null = null, scene_number: string | null = null): ScriptLine =>
    ({ id: `${v}${seq}`, seq, kind, text, page: 1, page_y: 0, scene_number, scene_id, character_id: null });
  const old = [
    L('a', 0, 'heading', 'EXT. FOREST - DAY', 's1', '1'), L('a', 1, 'action', 'Ellie flies the drone. The drone dips.'),
    L('a', 2, 'heading', 'INT. CABIN - NIGHT', 's2', '2'), L('a', 3, 'action', 'Mark fixes the radio.'),
    L('a', 4, 'heading', 'EXT. LAKE - DAY', 's3', '3'), L('a', 5, 'action', 'Grace swims.'),
  ];
  const neu = [
    L('b', 0, 'heading', 'EXT. FOREST - DAY', 's1', '1'), L('b', 1, 'action', 'At dawn, Ellie flies the DRONE. The drone dips low.'),
    L('b', 2, 'heading', 'INT. CABIN - NIGHT', 's2', '2'), L('b', 3, 'action', 'Mark fixes the radio.'),
    L('b', 4, 'heading', 'EXT. ROAD - DAY', 's4', '4'), L('b', 5, 'action', 'Mark drives. The radio crackles.'),
  ];
  const t = (id: string, line: string, from: number, quote: string, scene_id: string, kind: ScriptTag['kind'] = 'element', item = 'e1'): ScriptTag => ({
    id, version_id: 'va', project_id: 'p', scene_id, start_line_id: line, start_offset: from, end_line_id: line, end_offset: from + quote.length, quote,
    kind, character_id: kind === 'character' ? item : null, location_id: kind === 'location' ? item : null, element_id: kind === 'element' ? item : null,
    made_link: true, created_by: null, created_at: '' });
  const tags = [
    t('t1', 'a1', 25, 'drone', 's1'), // the second drone
    t('t2', 'a1', 0, 'Ellie', 's1', 'character', 'c1'),
    t('t3', 'a3', 16, 'radio', 's2', 'element', 'e2'),
    t('t4', 'a5', 0, 'Grace', 's3', 'character', 'c2'), // scene cut
    t('t5', 'a3', 0, 'Mark', 's2', 'character', 'c3'),
  ];
  const r = carryHighlights(old, tags, neu);
  const span = (item: string) => r.groups.find((g) => g.item_id === item)?.spans[0];
  expect('carry: four placed, the cut scene\'s lost', r.placed === 4 && r.lost.length === 1 && r.lost[0].id === 't4', r);
  expect('carry: the second drone stays on the second', span('e1')?.start_line_id === 'b1' && neu[1].text.slice(span('e1')!.start_offset, span('e1')!.end_offset) === 'drone' && span('e1')!.start_offset > 30, span('e1'));
  expect('carry: words that moved along the line', span('c1')?.start_offset === 9 && span('c1')?.quote === 'Ellie', span('c1'));
  expect('carry: stays in its scene (not the radio in scene 4)', span('e2')?.start_line_id === 'b3' && span('e2')?.scene_id === 's2', span('e2'));
  const caseOnly = carryHighlights(old, [t('t6', 'a1', 15, 'drone', 's1')], neu.map((l) => l.id === 'b1' ? { ...l, text: 'Ellie flies the DRONE.' } : l));
  expect('carry: any case when the same case is gone', caseOnly.placed === 1 && caseOnly.groups[0].spans[0].quote === 'DRONE', caseOnly);
  const twice = carryHighlights(old, [t('t7', 'a1', 15, 'drone', 's1'), t('t8', 'a1', 25, 'drone', 's1')], neu.map((l) => l.id === 'b1' ? { ...l, text: 'The drone.' } : l));
  expect('carry: two highlights don\'t land on the same words', twice.placed === 1 && twice.lost.length === 1, twice);
  const d = draftChanges(old, neu);
  expect('changes: added, cut, changed, same', d.added.map((x) => x.number).join() === '4' && d.cut.map((x) => x.number).join() === '3'
    && d.changed.map((x) => x.number).join() === '1' && d.same === 1 && d.changed[0].headId === 'b0', d);
}

{
  const A = (kind: string, text: string) => ({ kind, text });
  const before = [A('heading', 'INT. KITCHEN - DAY'), A('action', 'Rain on the windows.'), A('character', 'GRACE'), A('dialogue', 'It came down.')];
  const after = [A('heading', 'INT. KITCHEN - DAY'), A('action', 'Rain  on the WINDOWS.'), A('character', 'GRACE'), A('dialogue', 'It came down hard.'), A('dialogue', 'It came down.'), A('dialogue', 'It came down.'), A('action', '')];
  expect('revised: changed and extra lines only (spacing and case don\'t count)', revisedLines(after, before).join() === 'false,false,false,true,false,true,false', revisedLines(after, before));
  expect('revised: a first draft has none', revisedLines(after, []).every((x) => !x));
  expect('colors: White, Blue … Cherry, then round again', nextRevisionColor('white') === 'blue' && nextRevisionColor('cherry') === 'white' && nextRevisionColor(null) === 'blue');
  const S = (id: string, sort_order: number, status: Scene['status'] = 'not_scheduled') => ({ id, sort_order, status });
  const prev = ['s1', 's2', 's3', 's4', 's5'].map((scene_id) => ({ kind: 'heading' as const, scene_id }));
  const scenes = [S('s1', 10), S('s2', 20), S('s3', 30), S('s4', 40), S('s5', 50), S('s0', 15, 'omitted'), S('hand', 999)];
  // The new draft keeps 1, 3 and 5, and adds a new scene between 3 and 5.
  const om = omittedScenes([{ scene_id: 's1' }, { scene_id: 's3' }, { scene_id: null }, { scene_id: 's5' }], prev, scenes);
  expect('omitted: dropped scenes keep their place after the scene before them', om.map((o) => `${o.scene_id}@${o.sort_order}`).join() === 's0@11,s2@12,s4@21', om);
  expect('omitted: none without a draft before', omittedScenes([{ scene_id: null }], [], [S('a', 10)]).length === 0);
  expect('omitted: a scene matched again comes back', omittedScenes([{ scene_id: 's0' }], [], scenes).length === 0);
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
