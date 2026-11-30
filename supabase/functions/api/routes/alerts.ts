import { createRoute, z } from '@hono/zod-openapi';
import { authed, found, must } from '../context.ts';
import { Alert, AlertCount, AlertPage, AlertQuery, AlertUpdate, IdParam } from '../schemas.ts';
import { body, errors, ok, profileFields, router, secured, send } from './common.ts';

// Your alerts: things that need your attention, such as a journal entry shared with
// you or a task given to you. The database makes them; you only see your own and mark them read or unread.
export const alerts = router();
const tags = ['Alerts'];

// deno-lint-ignore no-explicit-any
type Row = any;
// deno-lint-ignore no-explicit-any
type Db = any;

const personName = (p: Row) => (p ? (p.full_name?.trim() || p.email || null) : null);

/** Name each alert from what it points to. An alert whose item you can no longer see is left out. */
async function present(db: Db, rows: Row[]) {
  if (!rows.length) return [];
  const entryIds = [...new Set(rows.filter((r) => r.kind === 'journal_shared').map((r) => r.item_id))];
  const taskIds = [...new Set(rows.filter((r) => r.kind === 'task_assigned').map((r) => r.item_id))];
  const projectIds = [...new Set(rows.map((r) => r.project_id).filter(Boolean))];
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))];
  const [entries, tasks, projects, people] = await Promise.all([
    entryIds.length ? db.from('journal_entries').select('id, title, body').in('id', entryIds) : { data: [], error: null },
    taskIds.length ? db.from('tasks').select('id, title').in('id', taskIds) : { data: [], error: null },
    projectIds.length ? db.from('projects').select('id, name').in('id', projectIds) : { data: [], error: null },
    actorIds.length ? db.from('profiles').select(profileFields).in('id', actorIds) : { data: [], error: null },
  ]);
  const entry = new Map(must<Row[]>(entries).map((e) => [e.id, e]));
  const task = new Map(must<Row[]>(tasks).map((t) => [t.id, t.title as string]));
  const project = new Map(must<Row[]>(projects).map((p) => [p.id, p.name]));
  const person = new Map(must<Row[]>(people).map((p) => [p.id, p]));
  const label = (e: Row) => {
    if (e.title) return e.title;
    const text = String(e.body ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    return text ? (text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text) : 'Untitled entry';
  };
  const itemLabel = (r: Row): string | null => (r.kind === 'task_assigned'
    ? task.get(r.item_id) ?? null
    : entry.has(r.item_id) ? label(entry.get(r.item_id)) : null);
  return rows.filter((r) => itemLabel(r) !== null).map((r) => ({
    id: r.id, kind: r.kind, project_id: r.project_id, project_name: project.get(r.project_id) ?? null,
    item_id: r.item_id, item_label: itemLabel(r)!,
    actor: { id: r.actor_id, name: personName(person.get(r.actor_id)) },
    created_at: r.created_at, read_at: r.read_at,
  }));
}

alerts.openapi(createRoute({
  method: 'get', path: '/alerts', tags, security: secured,
  summary: 'Your alerts, newest first, a page at a time',
  request: { query: AlertQuery },
  responses: { 200: ok(z.union([AlertPage, z.array(Alert)])), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { unread, offset, limit } = c.req.valid('query');
  let q = db.from('alerts').select('*').order('created_at', { ascending: false }).order('id').limit(500);
  if (unread === 'true') q = q.is('read_at', null);
  // Paged after leaving out alerts you can no longer open, so pages and the total agree.
  const all = await present(db, must<Row[]>(await q));
  // Without offset or limit: the plain list, for older copies of the app.
  if (offset === undefined && limit === undefined) return send(c, all, 200);
  const from = offset ?? 0;
  return send(c, { alerts: all.slice(from, from + (limit ?? 5)), total: all.length }, 200);
});

alerts.openapi(createRoute({
  method: 'get', path: '/alerts/count', tags, security: secured,
  summary: 'How many of your alerts are unread, and in all',
  responses: { 200: ok(AlertCount), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  // Counted the same way as the list, so the bell and the page always agree.
  const rows = await present(db, must<Row[]>(await db.from('alerts').select('*').order('created_at', { ascending: false }).limit(500)));
  return send(c, { unread: rows.filter((r) => !r.read_at).length, total: rows.length }, 200);
});

alerts.openapi(createRoute({
  method: 'patch', path: '/alerts/{id}', tags, security: secured,
  summary: 'Mark one of your alerts read or unread',
  request: { params: IdParam, ...body(AlertUpdate) },
  responses: { 204: { description: 'Saved' }, 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const read = c.req.valid('json').read;
  found(must<Row[]>(await db.from('alerts').update({ read_at: read ? new Date().toISOString() : null }).eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

alerts.openapi(createRoute({
  method: 'post', path: '/alerts/read-all', tags, security: secured,
  summary: 'Mark all your alerts read',
  responses: { 204: { description: 'Saved' }, 401: errors[401] },
}), async (c) => {
  const { db, userId } = await authed(c);
  must(await db.from('alerts').update({ read_at: new Date().toISOString() }).eq('user_id', userId).is('read_at', null).select('id'));
  return c.body(null, 204);
});
