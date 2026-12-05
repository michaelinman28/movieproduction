import { createRoute, z } from '@hono/zod-openapi';
import { authed, found, must } from '../context.ts';
import { Alert, AlertCount, AlertPage, AlertQuery, AlertUpdate, IdParam } from '../schemas.ts';
import { body, errors, ok, peopleById, router, secured, send } from './common.ts';

// Your alerts: things that need your attention, such as a journal entry shared with
// you, a task given to you, someone mentioning you with @ in a note, or (budget managers) a
// budget account reaching its warning or over-budget level. The database makes them; you only see your own and mark them read or unread.
export const alerts = router();
const tags = ['Alerts'];

// deno-lint-ignore no-explicit-any
type Row = any;
// deno-lint-ignore no-explicit-any
type Db = any;

const personName = (p: Row) => (p ? (p.full_name?.trim() || p.email || null) : null);

const dayLabel = (d: Row) => `Day ${d.day_number}`;

/** What a mention alert opens: kind and id, as the app's links take them. */
const openKind: Record<string, string> = {
  task: 'task', scene: 'scene', character: 'character', element: 'element', shoot_day: 'shoot_day', team: 'person', journal: 'journal', budget: 'budget', expense: 'expense', purchase_order: 'purchase_order', petty_cash: 'petty_cash', funding: 'funding',
};

/** Alerts about a budget account reaching its warning or over level, or projected to go over. */
const budgetKinds = new Set(['budget_warning', 'budget_over', 'budget_projected']);

/** Name each alert from what it points to. An alert whose item you can no longer see is left out. */
async function present(db: Db, rows: Row[]) {
  if (!rows.length) return [];
  // Each alert opens one item: a journal entry, a task, or (for a mention) what the note is on.
  const ids = (kind: string) => [...new Set(rows.flatMap((r) => {
    if (r.kind === 'journal_shared') return kind === 'journal' ? [r.item_id] : [];
    if (r.kind === 'task_assigned') return kind === 'task' ? [r.item_id] : [];
    if (r.kind === 'expense_submitted' || r.kind === 'expense_reviewed') return kind === 'expense' ? [r.item_id] : [];
    if (budgetKinds.has(r.kind)) return kind === 'budget' ? [r.item_id] : [];
    if (r.kind === 'call_reminder') return kind === 'shoot_day' ? [r.item_id] : [];
    return r.source === kind && r.target_id ? [r.target_id] : [];
  }))];
  const pick = (table: string, kind: string, cols: string) => {
    const list = ids(kind);
    return list.length ? db.from(table).select(cols).in('id', list) : { data: [], error: null };
  };
  const projectIds = [...new Set(rows.map((r) => r.project_id).filter(Boolean))];
  const actorIds = rows.map((r) => r.actor_id).filter(Boolean);
  const [entries, tasks, scenes, characters, elements, days, teamNotes, projects, budgetAccounts, budgetLines, expenses, purchaseOrders, floats, funding] = await Promise.all([
    pick('journal_entries', 'journal', 'id, title, body'),
    pick('tasks', 'task', 'id, title'),
    pick('scenes', 'scene', 'id, number, set_name'),
    pick('characters', 'character', 'id, name'),
    pick('elements', 'element', 'id, name'),
    pick('shoot_days', 'shoot_day', 'id, day_number, shoot_date'),
    // Team notes: only company admins and the person a note is about can read it.
    pick('team_notes', 'team', 'id, user_id'),
    projectIds.length ? db.from('projects').select('id, name, budget_alert_warn, budget_alert_over').in('id', projectIds) : { data: [], error: null },
    // Budget notes are on a category, account or line; only people who can read the budget see them.
    pick('budget_accounts', 'budget', 'id, number, name'),
    pick('budget_lines', 'budget', 'id, description'),
    // Expenses: budget managers and viewers, and the person who submitted one.
    pick('expenses', 'expense', 'id, description, status'),
    // Purchase orders: budget managers and viewers, and whoever requested one.
    pick('purchase_orders', 'purchase_order', 'id, number, description'),
    // Petty cash floats: budget managers and viewers, and whoever holds one.
    pick('petty_cash_floats', 'petty_cash', 'id, number, purpose'),
    // Funding sources: budget managers only.
    pick('funding_sources', 'funding', 'id, name'),
  ]);
  const byId = (res: Row) => new Map(must<Row[]>(res).map((x) => [x.id, x]));
  const entry = byId(entries);
  const named: Record<string, Map<string, Row>> = {
    task: byId(tasks), scene: byId(scenes), character: byId(characters), element: byId(elements), shoot_day: byId(days), team: byId(teamNotes), journal: entry,
    budget: new Map([...must<Row[]>(budgetAccounts), ...must<Row[]>(budgetLines)].map((x) => [x.id, x])),
    expense: byId(expenses), purchase_order: byId(purchaseOrders), petty_cash: byId(floats), funding: byId(funding),
  };
  const projectRows = new Map(must<Row[]>(projects).map((p) => [p.id, p]));
  const project = new Map([...projectRows.values()].map((p) => [p.id, p.name]));
  // Budget alerts show the account's figures now, worked out as on the cost report.
  const budgetProjects = [...new Set(rows.filter((r) => budgetKinds.has(r.kind) && r.project_id).map((r) => r.project_id))];
  const figures = new Map<string, Row>();
  for (const res of await Promise.all(budgetProjects.map((pid) => db.rpc('budget_alert_figures', { pid })))) {
    for (const f of must<Row[] | null>(res) ?? []) figures.set(f.account_id, f);
  }
  // Who did it, and who team notes are about.
  const personIds = [...new Set([...actorIds, ...must<Row[]>(teamNotes).map((n) => n.user_id)])];
  const person = await peopleById(db, personIds);
  const label = (e: Row) => {
    if (e.title) return e.title;
    const text = String(e.body ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    return text ? (text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text) : 'Untitled entry';
  };
  const nameOf = (source: string, x: Row): string => {
    switch (source) {
      case 'task': return x.title;
      case 'scene': return `Scene ${x.number}${x.set_name ? `: ${x.set_name}` : ''}`;
      case 'character': case 'element': case 'funding': return x.name;
      case 'shoot_day': return dayLabel(x);
      case 'team': return personName(person.get(x.user_id)) ?? 'Team member';
      case 'expense': return x.description;
      case 'purchase_order': return `PO-${String(x.number).padStart(3, '0')}: ${x.description}`;
      case 'petty_cash': return `PC-${String(x.number).padStart(2, '0')}: ${x.purpose}`;
      case 'budget': return x.name != null ? `${x.number ? `${x.number} ` : ''}${x.name}` : (x.description || 'Budget line');
      default: return label(x);
    }
  };
  const target = (r: Row): { kind: string; id: string; label: string } | null => {
    if (r.kind === 'journal_shared') return entry.has(r.item_id) ? { kind: 'journal', id: r.item_id, label: label(entry.get(r.item_id)) } : null;
    if (budgetKinds.has(r.kind)) {
      const a = named.budget.get(r.item_id);
      return a && figures.has(r.item_id) ? { kind: 'budget', id: r.item_id, label: nameOf('budget', a) } : null;
    }
    if (r.kind === 'call_reminder') {
      const d = named.shoot_day.get(r.item_id);
      return d ? { kind: 'shoot_day', id: r.item_id, label: nameOf('shoot_day', d) } : null;
    }
    if (r.kind === 'task_assigned') return named.task.has(r.item_id) ? { kind: 'task', id: r.item_id, label: named.task.get(r.item_id)!.title } : null;
    if (r.kind === 'expense_submitted' || r.kind === 'expense_reviewed') {
      return named.expense.has(r.item_id) ? { kind: 'expense', id: r.item_id, label: named.expense.get(r.item_id)!.description } : null;
    }
    const x = named[r.source]?.get(r.target_id);
    if (!x) return null;
    return { kind: openKind[r.source], id: r.source === 'team' ? x.user_id : r.target_id, label: nameOf(r.source, x) };
  };
  const budgetOf = (r: Row) => {
    const f = figures.get(r.item_id)!;
    const p = projectRows.get(r.project_id);
    return {
      budget: Number(f.budget), actual: Number(f.actual), committed: Number(f.committed), projected: Number(f.projected),
      warn: p ? p.budget_alert_warn : 80, over: p?.budget_alert_over ?? 100,
    };
  };
  return rows.map((r) => ({ r, t: target(r) })).filter(({ t }) => t !== null).map(({ r, t }) => ({
    id: r.id, kind: r.kind, project_id: r.project_id, project_name: project.get(r.project_id) ?? null,
    item_id: r.item_id, item_label: t!.label,
    open: { kind: t!.kind, id: t!.id },
    ...(t!.kind === 'expense' && named.expense.has(t!.id) ? { expense_status: named.expense.get(t!.id)!.status } : {}),
    ...(budgetKinds.has(r.kind) ? { budget: budgetOf(r) } : {}),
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
