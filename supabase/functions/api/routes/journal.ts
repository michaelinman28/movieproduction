import { createRoute, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import { authed, found, must } from '../context.ts';
import { IdParam, JournalEntry, JournalEntryInput, JournalEntryUpdate, JournalQuery } from '../schemas.ts';
import { body, errors, ok, router, secured, send, withAuthors } from './common.ts';

// The project journal: a free log of dated entries with formatted text. An entry is
// private (its author, plus anyone they share it with) or public (everyone on the
// project, company admins included). Only the author changes an entry; the author,
// or a company admin for a public one, deletes it. The database's rules decide all
// of this, so every list here is already only what the caller may see.
export const journal = router();
const tags = ['Journal'];

// deno-lint-ignore no-explicit-any
type Row = any;
// deno-lint-ignore no-explicit-any
type Db = any;

/** Add each entry's author, tags and shares. */
async function complete(db: Db, rows: Row[]) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [t, s] = await Promise.all([
    db.from('journal_entry_tags').select('entry_id, tag_id').in('entry_id', ids),
    db.from('journal_entry_shares').select('entry_id, user_id').in('entry_id', ids),
  ]);
  const group = (list: Row[], key: string) => {
    const map = new Map<string, string[]>();
    for (const x of list) map.set(x.entry_id, [...(map.get(x.entry_id) ?? []), x[key]]);
    return map;
  };
  const tagMap = group(must<Row[]>(t), 'tag_id');
  const shareMap = group(must<Row[]>(s), 'user_id');
  return (await withAuthors(db, rows)).map((r) => ({ ...r, tag_ids: tagMap.get(r.id) ?? [], shared_with: shareMap.get(r.id) ?? [] }));
}

async function one(db: Db, id: string) {
  return (await complete(db, [must<Row>(await db.from('journal_entries').select('*').eq('id', id).single())]))[0];
}

/** Make the rows of `table` for this entry exactly `ids`. */
async function setLinks(db: Db, table: 'journal_entry_tags' | 'journal_entry_shares', key: 'tag_id' | 'user_id', entryId: string, ids: string[]) {
  const have = new Set(must<Row[]>(await db.from(table).select(key).eq('entry_id', entryId)).map((x) => x[key]));
  const want = new Set(ids);
  const remove = [...have].filter((x) => !want.has(x));
  const add = [...want].filter((x) => !have.has(x));
  if (remove.length) must(await db.from(table).delete().eq('entry_id', entryId).in(key, remove));
  if (add.length) must(await db.from(table).insert(add.map((x) => ({ entry_id: entryId, [key]: x }))));
}

type Input = z.infer<typeof JournalEntryInput>;
const fields = ({ tag_ids: _t, shared_with: _s, ...rest }: Input) => Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));

/** Tags and shares after the entry's own fields (a public entry can't keep shares). */
async function saveLinks(db: Db, id: string, input: Input, visibility: string) {
  if (input.shared_with?.length && visibility === 'public') {
    throw new HTTPException(400, { message: 'An entry for everyone on the project isn\'t shared with chosen people.' });
  }
  if (input.tag_ids) await setLinks(db, 'journal_entry_tags', 'tag_id', id, input.tag_ids);
  if (input.shared_with && visibility === 'private') await setLinks(db, 'journal_entry_shares', 'user_id', id, input.shared_with);
}

journal.openapi(createRoute({
  method: 'get', path: '/projects/{id}/journal', tags, security: secured,
  summary: 'The journal entries you may see, newest first',
  description: 'Your own entries, private entries shared with you, and public entries. With `mention`, only those that mention that item.',
  request: { params: IdParam, query: JournalQuery },
  responses: { 200: ok(z.array(JournalEntry)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { mention, limit } = c.req.valid('query');
  let q = db.from('journal_entries').select('*').eq('project_id', c.req.valid('param').id)
    .order('entry_date', { ascending: false }).order('created_at', { ascending: false });
  // The kind and id are letters, digits and dashes only (checked above), so they're safe in a pattern.
  if (mention) q = q.ilike('body', `%data-id="${mention}"%`);
  if (limit) q = q.limit(limit);
  return send(c, await complete(db, must<Row[]>(await q)), 200);
});

journal.openapi(createRoute({
  method: 'post', path: '/projects/{id}/journal', tags, security: secured,
  summary: 'Add a journal entry (anyone on the project); private unless you say otherwise',
  request: { params: IdParam, ...body(JournalEntryInput) },
  responses: { 201: ok(JournalEntry, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const input = c.req.valid('json');
  const row = must<Row>(await db.from('journal_entries').insert({ ...fields(input), project_id: c.req.valid('param').id }).select('*').single());
  try {
    await saveLinks(db, row.id, input, row.visibility);
  } catch (e) {
    // Don't leave half an entry behind.
    await db.from('journal_entries').delete().eq('id', row.id);
    throw e;
  }
  return send(c, await one(db, row.id), 201);
});

journal.openapi(createRoute({
  method: 'patch', path: '/journal/{id}', tags, security: secured,
  summary: 'Change a journal entry (its author)',
  description: 'Making an entry public removes its shares. Choosing private with no one in `shared_with` makes it only yours.',
  request: { params: IdParam, ...body(JournalEntryUpdate) },
  responses: { 200: ok(JournalEntry), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db, userId } = await authed(c);
  const { id } = c.req.valid('param');
  const input = c.req.valid('json');
  const current = must<Row>(await db.from('journal_entries').select('author_id, visibility').eq('id', id).single());
  if (current.author_id !== userId) throw new HTTPException(403, { message: 'Only the person who wrote an entry changes it.' });
  const f = fields(input);
  if (Object.keys(f).length) found(must<Row[]>(await db.from('journal_entries').update(f).eq('id', id).select('id')));
  await saveLinks(db, id, input, input.visibility ?? current.visibility);
  return send(c, await one(db, id), 200);
});

journal.openapi(createRoute({
  method: 'delete', path: '/journal/{id}', tags, security: secured,
  summary: 'Delete a journal entry (its author, or a company admin for a public entry)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('journal_entries').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});
