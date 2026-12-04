import { createRoute, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import { authed, found, must } from '../context.ts';
import {
  IdParam, ScriptApplyResult, ScriptPass, ScriptPassCreate, ScriptTag, ScriptTagCreate, ScriptTagResult, ScriptCharacterApply, ScriptLine, ScriptLineUpdate, ScriptSceneApply, ScriptVersion, ScriptVersionCreate, ScriptVersionUpdate,
} from '../schemas.ts';
import { body, errors, ok, router, secured, send } from './common.ts';

// A project's script, when script import is on for its company and the project.
// The browser reads the file (Final Draft, Fountain, PDF or Word) and sends only its
// lines: the file itself is never stored. Company admins import drafts and run the
// import wizard (check scenes, then confirm characters), which makes or matches the
// project's scenes and characters. Admins and the project's crew read the script;
// cast don't.
export const scripts = router();
const tags = ['Script'];

// deno-lint-ignore no-explicit-any
type Row = any;
// deno-lint-ignore no-explicit-any
type Db = any;

const bad = (message: string): never => { throw new HTTPException(400, { message }); };

const LINE_FIELDS = 'id, seq, kind, text, page, page_y, scene_number, scene_id, character_id, revised';
const PAGE = 1000; // rows per read: the database hands out at most 1000 at a time

/**
 * The name in a character cue, without extensions and marks: "DALE (V.O.)" and
 * "DALE (CONT'D)" are both DALE. Keep in step with cueName in src/lib/script/cue.ts.
 */
export function cueName(text: string) {
  return text.replace(/\^\s*$/, '').replace(/\([^)]*\)/g, ' ').replace(/^@/, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Runs `fn` over `items` a few at a time. */
async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}
const chunks = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** All of a draft's lines (or only some kinds), in order. */
async function readLines(db: Db, versionId: string, kinds?: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = db.from('script_lines').select(LINE_FIELDS).eq('version_id', versionId);
    if (kinds) q = q.in('kind', kinds);
    const rows = must<Row[]>(await q.order('seq').range(from, from + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

const version = async (db: Db, id: string) => must<Row>(await db.from('script_versions').select('*').eq('id', id).single());

scripts.openapi(createRoute({
  method: 'get', path: '/projects/{id}/script-versions', tags, security: secured,
  summary: 'The project\'s script drafts, newest first (company admins and crew, while script import is on)',
  request: { params: IdParam },
  responses: { 200: ok(z.array(ScriptVersion)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, must<Row[]>(await db.from('script_versions').select('*').eq('project_id', c.req.valid('param').id).order('created_at', { ascending: false })), 200);
});

scripts.openapi(createRoute({
  method: 'post', path: '/projects/{id}/script-versions', tags, security: secured,
  summary: 'Import a draft: its lines, read from the file in the browser (company admins)',
  description: 'The draft starts at the import wizard\'s first step (check scenes). It becomes the one the Script page shows when its import finishes.',
  request: { params: IdParam, ...body(ScriptVersionCreate) },
  responses: { 201: ok(ScriptVersion, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { lines, ...v } = c.req.valid('json');
  const row = must<Row>(await db.from('script_versions').insert({ ...v, file_name: v.file_name || null, project_id: c.req.valid('param').id }).select('*').single());
  try {
    // project_id is filled in from the draft by the database.
    for (const [n, part] of chunks(lines, 1000).entries()) {
      must(await db.from('script_lines').insert(part.map((l, i) => ({
        version_id: row.id, project_id: row.project_id, seq: n * 1000 + i, kind: l.kind, text: l.text, page: l.page ?? null, page_y: l.page_y ?? null, scene_number: l.scene_number || null, revised: !!l.revised,
      }))));
    }
  } catch (e) {
    await db.from('script_versions').delete().eq('id', row.id);
    throw e;
  }
  return send(c, row, 201);
});

scripts.openapi(createRoute({
  method: 'patch', path: '/script-versions/{id}', tags, security: secured,
  summary: 'Rename a draft, or take its import back a step (company admins)',
  request: { params: IdParam, ...body(ScriptVersionUpdate) },
  responses: { 200: ok(ScriptVersion), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, found(must<Row[]>(await db.from('script_versions').update(c.req.valid('json')).eq('id', c.req.valid('param').id).select('*'))), 200);
});

scripts.openapi(createRoute({
  method: 'delete', path: '/script-versions/{id}', tags, security: secured,
  summary: 'Delete a draft and its lines (company admins); the scenes and characters it made stay',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('script_versions').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

scripts.openapi(createRoute({
  method: 'delete', path: '/projects/{id}/script', tags, security: secured,
  summary: 'Delete the project\'s script: every draft and its lines (company admins); the scenes and characters it made stay',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  must(await db.from('script_versions').delete().eq('project_id', c.req.valid('param').id));
  return c.body(null, 204);
});

scripts.openapi(createRoute({
  method: 'get', path: '/script-versions/{id}/lines', tags, security: secured,
  summary: 'A draft\'s lines, in order',
  request: { params: IdParam },
  responses: { 200: ok(z.array(ScriptLine)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, await readLines(db, c.req.valid('param').id), 200);
});

scripts.openapi(createRoute({
  method: 'patch', path: '/script-lines/{id}', tags, security: secured,
  summary: 'Fix a line the import read wrongly, e.g. make it a scene heading (company admins)',
  request: { params: IdParam, ...body(ScriptLineUpdate) },
  responses: { 200: ok(ScriptLine), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const b = c.req.valid('json');
  const patch: Row = {};
  if (b.kind !== undefined) patch.kind = b.kind;
  if (b.scene_number !== undefined) patch.scene_number = b.scene_number || null;
  return send(c, found(must<Row[]>(await db.from('script_lines').update(patch).eq('id', c.req.valid('param').id).select(LINE_FIELDS))), 200);
});

scripts.openapi(createRoute({
  method: 'post', path: '/script-versions/{id}/scenes', tags, security: secured,
  summary: 'Import step 1: add or match the scenes, one per scene heading (company admins)',
  description: 'Each heading line either matches an existing scene (whose number, set, INT/EXT, time of day and pages are updated) or adds a new one. '
    + 'The scenes take the script\'s order. A matched scene that was Omitted comes back (Scheduled if it\'s on a shoot day). '
    + 'Scenes in `omit` are marked Omitted and keep their number at the place given. Then the import moves on to confirming characters.',
  request: { params: IdParam, ...body(ScriptSceneApply) },
  responses: { 200: ok(ScriptApplyResult), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const v = await version(db, c.req.valid('param').id);
  const { scenes, omit = [] } = c.req.valid('json');
  const headings = new Map((await readLines(db, v.id, ['heading'])).map((l) => [l.id, l]));
  for (const s of scenes) if (!headings.has(s.line_id)) bad(`Line ${s.line_id} isn't a scene heading in this draft`);
  // Scenes already in the project sort after the script's.
  const ordered = [...scenes].sort((a, b) => headings.get(a.line_id).seq - headings.get(b.line_id).seq);
  let added = 0;
  let matched = 0;
  await inBatches(ordered.map((s, i) => ({ s, i })), 10, async ({ s, i }) => {
    const fields = { number: s.number, set_name: s.set_name || null, int_ext: s.int_ext, time_of_day: s.time_of_day, pages_eighths: s.pages_eighths, sort_order: (i + 1) * 10 };
    let sceneId = s.scene_id;
    if (sceneId) {
      const was = found(must<Row[]>(await db.from('scenes').update(fields).eq('id', sceneId).eq('project_id', v.project_id).select('id, status')));
      // Back in the script: no longer omitted.
      if (was.status === 'omitted') {
        const onDay = must<Row[]>(await db.from('shoot_day_items').select('id').eq('scene_id', sceneId).limit(1)).length > 0;
        must(await db.from('scenes').update({ status: onDay ? 'scheduled' : 'not_scheduled' }).eq('id', sceneId));
      }
      matched++;
    } else {
      sceneId = must<Row>(await db.from('scenes').insert({ ...fields, project_id: v.project_id }).select('id').single()).id;
      added++;
    }
    must(await db.from('script_lines').update({ scene_id: sceneId, scene_number: s.number }).eq('id', s.line_id));
  });
  const kept = new Set(scenes.map((s) => s.scene_id).filter(Boolean));
  let omitted = 0;
  await inBatches(omit.filter((o) => !kept.has(o.scene_id)), 10, async (o) => {
    found(must<Row[]>(await db.from('scenes').update({ status: 'omitted', sort_order: o.sort_order }).eq('id', o.scene_id).eq('project_id', v.project_id).select('id')));
    omitted++;
  });
  must(await db.from('script_versions').update({ import_step: 'characters' }).eq('id', v.id));
  return send(c, { added, matched, omitted }, 200);
});

scripts.openapi(createRoute({
  method: 'post', path: '/script-versions/{id}/characters', tags, security: secured,
  summary: 'Import step 2: add or match the characters who speak, and link them to their scenes (company admins)',
  description: 'Each cue (the name above dialogue) matches an existing character or adds a new one; cues given the same new name become one character, '
    + 'and a new name that a character already has matches it. Each character is linked to every scene they speak in (links already there are kept). '
    + 'This finishes the import: the draft becomes the one the Script page shows.',
  request: { params: IdParam, ...body(ScriptCharacterApply) },
  responses: { 200: ok(ScriptApplyResult), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const v = await version(db, c.req.valid('param').id);
  const { characters } = c.req.valid('json');
  const existing = must<Row[]>(await db.from('characters').select('id, name').eq('project_id', v.project_id));
  const byName = new Map(existing.map((ch) => [ch.name.toLowerCase(), ch.id as string]));
  const known = new Set(existing.map((ch) => ch.id as string));

  // Which character each cue belongs to, adding the new ones (once per name).
  const cueTo = new Map<string, string>();
  let added = 0;
  const matchedIds = new Set<string>();
  for (const ch of characters) {
    const cue = cueName(ch.cue);
    if (ch.character_id) {
      if (!known.has(ch.character_id)) bad('That character belongs to another project');
      cueTo.set(cue, ch.character_id);
      matchedIds.add(ch.character_id);
      continue;
    }
    const name = (ch.name || '').trim();
    if (!name) continue;
    let id = byName.get(name.toLowerCase());
    if (id) matchedIds.add(id);
    else {
      id = must<Row>(await db.from('characters').insert({ project_id: v.project_id, name, kind: ch.kind ?? null }).select('id').single()).id as string;
      byName.set(name.toLowerCase(), id);
      added++;
    }
    cueTo.set(cue, id);
  }

  // Each cue line takes its character; each character joins the scenes they speak in.
  const lines = await readLines(db, v.id, ['heading', 'character']);
  const linesOf = new Map<string | null, string[]>();
  const pairs = new Map<string, { scene_id: string; character_id: string }>();
  let scene: string | null = null;
  for (const l of lines) {
    if (l.kind === 'heading') { scene = l.scene_id; continue; }
    const id = cueTo.get(cueName(l.text)) ?? null;
    if (id === l.character_id && !id) continue;
    linesOf.set(id, [...(linesOf.get(id) ?? []), l.id]);
    if (id && scene) pairs.set(`${scene}:${id}`, { scene_id: scene, character_id: id });
  }
  for (const [id, ids] of linesOf) {
    for (const part of chunks(ids, 150)) must(await db.from('script_lines').update({ character_id: id }).in('id', part));
  }
  const sceneIds = [...new Set([...pairs.values()].map((p) => p.scene_id))];
  const have = new Set<string>();
  for (const part of chunks(sceneIds, 150)) {
    for (const l of must<Row[]>(await db.from('scene_characters').select('scene_id, character_id').in('scene_id', part))) have.add(`${l.scene_id}:${l.character_id}`);
  }
  const add = [...pairs.entries()].filter(([k]) => !have.has(k)).map(([, p]) => ({ ...p, project_id: null }));
  // project_id is filled in from the scene by the database.
  for (const part of chunks(add, 500)) must(await db.from('scene_characters').insert(part));
  must(await db.rpc('make_script_current', { vid: v.id }));
  return send(c, { added, matched: matchedIds.size, links: add.length }, 200);
});

// ---- Highlights ------------------------------------------------------------------------
// Admins and crew highlight words as a character, location or element. The database
// links the item to the scene the words are in, and unlinks it when the last highlight
// that made the link is removed.

const ITEM_TABLE = { character: 'characters', location: 'project_locations', element: 'elements' } as const;
const ITEM_COLUMN = { character: 'character_id', location: 'location_id', element: 'element_id' } as const;

scripts.openapi(createRoute({
  method: 'get', path: '/script-versions/{id}/tags', tags, security: secured,
  summary: 'A draft\'s highlights',
  request: { params: IdParam },
  responses: { 200: ok(z.array(ScriptTag)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const id = c.req.valid('param').id;
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = must<Row[]>(await db.from('script_tags').select('*').eq('version_id', id).order('created_at').order('id').range(from, from + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return send(c, out, 200);
});

scripts.openapi(createRoute({
  method: 'post', path: '/script-versions/{id}/tags', tags, security: secured,
  summary: 'Highlight words as a character, location or element (adding it first if it\'s new)',
  description: 'Each span links the item to its scene. Several spans highlight the same item in several places, e.g. every mention of a prop.',
  request: { params: IdParam, ...body(ScriptTagCreate) },
  responses: { 201: ok(ScriptTagResult, 'Highlighted'), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const vid = c.req.valid('param').id;
  const input = c.req.valid('json');
  const v = found(must<Row[]>(await db.from('script_versions').select('id, project_id').eq('id', vid)));
  let itemId = input.item_id;
  if (!itemId) {
    const name = input.new_name ?? bad('Give the new item a name');
    const fields: Row = { project_id: v.project_id, name };
    if (input.kind === 'element') fields.category_id = input.category_id ?? null;
    itemId = must<Row>(await db.from(ITEM_TABLE[input.kind]).insert(fields).select('id').single()).id as string;
  }
  const rows = input.spans.map((sp) => ({ ...sp, version_id: vid, project_id: v.project_id, kind: input.kind, [ITEM_COLUMN[input.kind]]: itemId }));
  const made: Row[] = [];
  // One at a time, so the first highlight in a scene is the one that makes the link.
  for (const r of rows) made.push(must<Row>(await db.from('script_tags').insert(r).select('*').single()));
  return send(c, { item_id: itemId, tags: made }, 201);
});

scripts.openapi(createRoute({
  method: 'delete', path: '/script-tags/{id}', tags, security: secured,
  summary: 'Remove a highlight (and the scene link it made, if nothing else marks the item there)',
  request: { params: IdParam },
  responses: { 204: { description: 'Removed' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('script_tags').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

// ---- Department passes -----------------------------------------------------------------

scripts.openapi(createRoute({
  method: 'get', path: '/projects/{id}/script-passes', tags, security: secured,
  summary: 'The scenes each department has checked in its pass through the script',
  request: { params: IdParam },
  responses: { 200: ok(z.array(ScriptPass)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const id = c.req.valid('param').id;
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = must<Row[]>(await db.from('script_passes').select('*').eq('project_id', id).order('checked_at').order('id').range(from, from + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return send(c, out, 200);
});

scripts.openapi(createRoute({
  method: 'post', path: '/script-passes', tags, security: secured,
  summary: 'Tick a scene off in a department\'s pass',
  request: body(ScriptPassCreate),
  responses: { 201: ok(ScriptPass, 'Checked'), 400: errors[400], 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const input = c.req.valid('json');
  const row = { scene_id: input.scene_id, kind: input.kind, category_id: input.kind === 'element' ? input.category_id ?? bad('Pick the category') : null };
  return send(c, must<Row>(await db.from('script_passes').insert(row).select('*').single()), 201);
});

scripts.openapi(createRoute({
  method: 'delete', path: '/script-passes/{id}', tags, security: secured,
  summary: 'Untick a scene in a department\'s pass',
  request: { params: IdParam },
  responses: { 204: { description: 'Unticked' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('script_passes').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});
