// Makes the sample script in every format the import reads, from lost-drone.fountain:
// Final Draft (.fdx), Word with screenplay styles, Word with plain indents (like a
// Google Doc downloaded as Word), and a PDF laid out like a printed script (title page,
// scene numbers in both margins, page numbers, and a speech carried over a page with
// (MORE) and (CONT'D)). Run with: npx tsx tests/fixtures/make-scripts.ts
import fs from 'fs';
import zlib from 'zlib';
import { createRequire } from 'module';
import { parseFountain } from '../../src/lib/script/fountain';
import type { RawLine } from '../../src/lib/script/types';

const dir = 'tests/fixtures/scripts';
const lines = parseFountain(fs.readFileSync(`${dir}/lost-drone.fountain`, 'utf8'));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- Final Draft --------------------------------------------------------------------------
const FDX: Record<string, string> = { heading: 'Scene Heading', action: 'Action', character: 'Character', dialogue: 'Dialogue', parenthetical: 'Parenthetical', transition: 'Transition', centered: 'Action', shot: 'Shot', lyric: 'Lyrics' };
fs.writeFileSync(`${dir}/lost-drone.fdx`, `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
<Content>
${lines.map((l) => `<Paragraph${l.kind === 'heading' && l.scene_number ? ` Number="${l.scene_number}"` : ''} Type="${FDX[l.kind]}">${l.kind === 'heading' ? '<SceneProperties Length="1/8" Page="1" Title=""/>' : ''}<Text>${esc(l.text)}</Text></Paragraph>`).join('\n')}
</Content>
<TitlePage><Content><Paragraph Alignment="Center" Type="Title"><Text>THE LOST DRONE</Text></Paragraph></Content></TitlePage>
</FinalDraft>
`);

// ---- Word ---------------------------------------------------------------------------------
function zip(files: Record<string, string>) {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8');
    const packed = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(packed.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt32LE(offset, 42);
    parts.push(local, nameBuf, packed);
    central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, end]);
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const para = (text: string, props: string) => `<w:p><w:pPr>${props}</w:pPr><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
const titleXml = para('THE LOST DRONE', '<w:jc w:val="center"/>') + para('Written by', '<w:jc w:val="center"/>') + para('Sample Writer', '<w:jc w:val="center"/>') + '<w:p/>';
const STYLE: Record<string, string> = { heading: 'SceneHeading', action: 'Action', character: 'Character', dialogue: 'Dialogue', parenthetical: 'Parenthetical', transition: 'Transition', centered: 'Action', shot: 'Action', lyric: 'Dialogue' };
// Indents in twentieths of a point, measured from the 1.5" margin.
const INDENT: Record<string, number> = { heading: 0, action: 0, character: 3168, dialogue: 1440, parenthetical: 2160, transition: 0, centered: 0, shot: 0, lyric: 1440 };
const docx = (body: string) => zip({
  '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
  'word/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>${Object.values(STYLE).filter((v, i, a) => a.indexOf(v) === i).map((id) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id.replace(/([a-z])([A-Z])/g, '$1 $2')}"/></w:style>`).join('')}</w:styles>`,
});
const blank = (l: RawLine) => ['heading', 'action', 'character', 'transition'].includes(l.kind) ? '<w:p/>' : '';
const withNumber = (l: RawLine) => (l.kind === 'heading' && l.scene_number ? `${l.scene_number} ${l.text} ${l.scene_number}` : l.text);
fs.writeFileSync(`${dir}/lost-drone-styled.docx`, docx(titleXml + lines.map((l) => para(l.text, `<w:pStyle w:val="${STYLE[l.kind]}"/>`)).join('')));
fs.writeFileSync(`${dir}/lost-drone-plain.docx`, docx(titleXml + lines.map((l) => blank(l) + para(withNumber(l), l.kind === 'transition' ? '<w:jc w:val="right"/>' : `<w:ind w:left="${INDENT[l.kind]}"/>`)).join('')));

// ---- PDF ----------------------------------------------------------------------------------
const CSS = `
@page { size: letter; margin: 1in 0.5in 1in 0.75in; @top-right { content: counter(page) "."; font: 12pt "Courier New", Courier, monospace; } }
@page:first { @top-right { content: none; } }
body { margin: 0 0.5in 0 0.75in; font: 12pt/12pt "Courier New", Courier, monospace; }
p { margin: 0; white-space: pre-wrap; }
.gap { margin-top: 12pt; } .heading { margin-top: 24pt; position: relative; }
.num-l { position: absolute; left: -0.5in; } .num-r { position: absolute; right: -0.4in; }
.character { margin-left: 2.2in; } .dialogue { margin-left: 1in; width: 3.5in; } .parenthetical { margin-left: 1.6in; width: 2in; }
.transition { text-align: right; } .title { text-align: center; } .break { break-before: page; }
`;
const html = [`<div style="height:3in"></div><p class="title">THE LOST DRONE</p><p class="title gap">Written by</p><p class="title gap">Sample Writer</p><div class="break"></div>`];
let first = true;
for (const l of lines) {
  const cls = [l.kind === 'centered' ? 'action' : l.kind, !first && ['action', 'character', 'transition'].includes(l.kind) ? 'gap' : ''].join(' ');
  first = false;
  if (l.kind === 'heading') {
    html.push(`<p class="${cls}"><span class="num-l">${l.scene_number}</span>${esc(l.text)}<span class="num-r">${l.scene_number}</span></p>`);
  } else if (l.kind === 'dialogue' && l.text.startsWith('We lost something')) {
    // Carry Ellie's speech over a page break the way screenwriting apps do.
    html.push(`<p class="dialogue">We lost something. A drone.</p><p class="character">(MORE)</p><div class="break"></div>`);
    html.push(`<p class="character">ELLIE (CONT'D)</p><p class="dialogue">It has a red stripe and a camera on the bottom and it cost all of my birthday money.</p>`);
  } else html.push(`<p class="${cls}">${esc(l.text)}</p>`);
}
// Playwright comes with the dev machine, not the project.
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(`<!doctype html><html><head><style>${CSS}</style></head><body>${html.join('\n')}</body></html>`);
await page.pdf({ path: `${dir}/lost-drone.pdf`, preferCSSPageSize: true });
await browser.close();
console.log('Made the sample scripts in', dir);
