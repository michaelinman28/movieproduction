// Checks that docs/TEST-CASES.md lists every browser test, with the same name, and nothing else.
// Run with: npm run test:cases
import fs from 'fs';
const DOC = 'docs/TEST-CASES.md', DIR = 'tests/e2e/';
const doc = fs.readFileSync(DOC, 'utf8');
const listed = new Map(), problems = [];
for (const line of doc.split('\n')) {
  const cells = line.split('|').map((c) => c.trim());
  if (!/^[A-Z]+-\d+[a-z]?$/.test(cells[1] ?? '')) continue;
  if (listed.has(cells[1])) problems.push(`${cells[1]} is listed twice`);
  listed.set(cells[1], { title: cells[2], phone: cells[5] === 'Yes', now: cells[1].startsWith('BUG-') ? cells[4] : null });
}
const open = new Set(fs.readFileSync(DIR + 'known-bugs.ts', 'utf8').match(/'BUG-\d+'/g)?.map((b) => b.slice(1, -1)));
const seen = new Set();
for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.spec.ts'))) {
  for (const [, id, raw, rest] of fs.readFileSync(DIR + file, 'utf8').matchAll(/^test\('(\S+) ((?:\\'|[^'])*)',(.*)$/gm)) {
    const title = raw.replaceAll("\\'", "'"), phone = rest.includes('@phone'), was = listed.get(id);
    if (seen.has(id)) problems.push(`${id} is the name of two tests`);
    seen.add(id);
    if (!was) { problems.push(`${id} (${file}) isn't in ${DOC}`); continue; }
    if (was.title !== title) problems.push(`${id} is "${was.title}" in ${DOC} but "${title}" in ${file}`);
    if (was.now === null && was.phone !== phone) problems.push(`${id} ${phone ? 'runs' : "doesn't run"} at phone size, but ${DOC} says otherwise`);
    if (was.now !== null && (was.now === 'Open') !== open.has(id.replace(/[a-z]$/, ''))) problems.push(`${id} is "${was.now}" in ${DOC}, which doesn't match ${DIR}known-bugs.ts`);
  }
}
for (const id of listed.keys()) if (!seen.has(id)) problems.push(`${id} is in ${DOC} but has no test`);
for (const p of problems) console.log('FAIL', p);
console.log(`${seen.size} test cases, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
