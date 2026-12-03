import { createRoute, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import { authed, found, must } from '../context.ts';
import { BUDGET_TEMPLATES } from '../budgetTemplates.ts';
import {
  BudgetAccess, BudgetAccessInput, BudgetAlertSettings, BudgetAccount, BudgetAccountInput, BudgetGlobal, BudgetGlobalInput, BudgetImport, BudgetImportResult,
  BudgetLine, BudgetLineInput, BudgetMarkup, BudgetMarkupInput, BudgetSection, BudgetSectionInput, BudgetStart, BudgetTemplateInfo,
  BudgetVersion, BudgetVersionCreate, BudgetVersionDetail, BudgetVersionInput, IdParam, MemberParams, ProjectBudget,
} from '../schemas.ts';
import { body, errors, ok, router, secured, send } from './common.ts';

// A project's budget (phase 1: the budget builder). Only company admins and people
// given Manager or Viewer access see it, and only admins and Managers change it; the
// database's security rules enforce that, and hide everything while the company or
// project has budgeting turned off.
export const budgets = router();
const tags = ['Budget'];

// deno-lint-ignore no-explicit-any
type Row = any;
// deno-lint-ignore no-explicit-any
type Db = any;

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === '' ? null : v]));

const byOrder = (a: Row, b: Row) => (a.sort_order ?? 0) - (b.sort_order ?? 0);

budgets.openapi(createRoute({
  method: 'get', path: '/budget-templates', tags, security: secured,
  summary: 'The starter templates a budget can begin from',
  responses: { 200: ok(z.array(BudgetTemplateInfo)), 401: errors[401] },
}), async (c) => {
  await authed(c);
  return send(c, BUDGET_TEMPLATES.map(({ key, name, description }) => ({ key, name, description })), 200);
});

async function projectBudget(db: Db, pid: string) {
  const [level, days, sections, accounts, versions, lineRefs, settings] = await Promise.all([
    db.rpc('budget_level', { pid }),
    db.rpc('budget_shoot_day_count', { pid }),
    db.from('budget_sections').select('*').eq('project_id', pid).order('sort_order'),
    db.from('budget_accounts').select('id, project_id, section_id, parent_id, number, name, sort_order, quick_actual, to_complete, notes').eq('project_id', pid).order('sort_order'),
    db.from('budgets').select('*').eq('project_id', pid).order('created_at'),
    db.rpc('budget_line_counts', { pid }),
    db.from('projects').select('budget_alert_warn, budget_alert_over, budget_alert_projected').eq('id', pid).maybeSingle(),
  ]);
  const s = must<Row | null>(settings);
  const [spentRows, expenseRefs, committedRows, poRefs] = await Promise.all([
    db.rpc('budget_spent', { pid }), db.rpc('expense_counts', { pid }), db.rpc('budget_committed', { pid }),
    db.from('purchase_orders').select('account_id').eq('project_id', pid).not('account_id', 'is', null).limit(10000),
  ]);
  // What approved purchase orders still have open on each account (lines add up to it).
  const committed = new Map<string, number>();
  for (const r of must<{ account_id: string; amount: number }[] | null>(committedRows) ?? []) committed.set(r.account_id, (committed.get(r.account_id) ?? 0) + Number(r.amount));
  const pos = new Map<string, number>();
  for (const r of must<{ account_id: string }[] | null>(poRefs) ?? []) pos.set(r.account_id, (pos.get(r.account_id) ?? 0) + 1);
  // What approved and paid expenses add to each account's Actual, and how many expenses (any status) each has.
  const spent = new Map<string, { amount: number; n: number }>();
  for (const r of must<{ account_id: string; amount: number; n: number }[] | null>(spentRows) ?? []) spent.set(r.account_id, { amount: Number(r.amount), n: r.n });
  const expenses = new Map<string, number>();
  for (const r of must<{ account_id: string; n: number }[] | null>(expenseRefs) ?? []) expenses.set(r.account_id, r.n);
  // How many lines each account has across every version: one with lines can't be deleted.
  const counts = new Map<string, number>();
  for (const r of must<{ account_id: string; n: number }[] | null>(lineRefs) ?? []) counts.set(r.account_id, r.n);
  return {
    level: must<string | null>(level) ?? null, shoot_days: must<number | null>(days) ?? 0,
    sections: must(sections), versions: must(versions),
    alerts: { warn: s ? s.budget_alert_warn : 80, over: s?.budget_alert_over ?? 100, projected: s?.budget_alert_projected ?? true },
    accounts: must<{ id: string }[]>(accounts).map((a) => ({
      ...a, line_count: counts.get(a.id) ?? 0, spent: spent.get(a.id)?.amount ?? 0, expense_count: expenses.get(a.id) ?? 0,
      committed: committed.get(a.id) ?? 0, po_count: pos.get(a.id) ?? 0,
    })),
  };
}

budgets.openapi(createRoute({
  method: 'get', path: '/projects/{id}/budget', tags, security: secured,
  summary: 'A project\'s budget: your access, sections, categories and accounts, and versions',
  description: 'Everything is empty for people without access, or while budgeting is off.',
  request: { params: IdParam },
  responses: { 200: ok(ProjectBudget), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, await projectBudget(db, c.req.valid('param').id), 200);
});

budgets.openapi(createRoute({
  method: 'put', path: '/projects/{id}/budget/alerts', tags, security: secured,
  summary: 'Set when budget managers get budget alerts (managers)',
  description: 'An account alerts at the warning level and at the over level (percent of its baseline budget used by actual + committed), and optionally when its projected cost goes over.',
  request: { params: IdParam, ...body(BudgetAlertSettings) },
  responses: { 200: ok(BudgetAlertSettings), 400: errors[400], 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const b = c.req.valid('json');
  must(await db.rpc('set_budget_alerts', { pid: c.req.valid('param').id, warn: b.warn, over: b.over, projected: b.projected }));
  return send(c, b, 200);
});

budgets.openapi(createRoute({
  method: 'post', path: '/projects/{id}/budget/start', tags, security: secured,
  summary: 'Start a budget from a template (managers)',
  description: 'Adds the template\'s sections, categories and accounts, and a first version with its globals and markups. Only for a project with no budget yet.',
  request: { params: IdParam, ...body(BudgetStart) },
  responses: { 201: ok(BudgetVersion, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const pid = c.req.valid('param').id;
  const { template, name } = c.req.valid('json');
  const t = BUDGET_TEMPLATES.find((x) => x.key === template)!;
  if (must<string | null>(await db.rpc('budget_level', { pid })) !== 'manager') {
    throw new HTTPException(403, { message: 'Only budget managers can start the budget.' });
  }
  const existing = must<Row[]>(await db.from('budget_sections').select('id').eq('project_id', pid).limit(1));
  if (existing.length) throw new HTTPException(400, { message: 'This project already has a budget. Add a version instead.' });

  const sections = must<Row[]>(await db.from('budget_sections')
    .insert(t.sections.map((s, i) => ({ project_id: pid, name: s.name, sort_order: i + 1 }))).select('id, sort_order'));
  sections.sort(byOrder);
  let order = 0;
  const cats = t.sections.flatMap((s, i) => s.categories.map((k) => ({ project_id: pid, section_id: sections[i].id, number: k.number, name: k.name, sort_order: ++order })));
  const catRows = cats.length ? must<Row[]>(await db.from('budget_accounts').insert(cats).select('id, number')) : [];
  const catId = new Map(catRows.map((r) => [r.number, r.id]));
  const accts = t.sections.flatMap((s) => s.categories.flatMap((k) => k.accounts.map(([number, n]) => ({ project_id: pid, parent_id: catId.get(k.number), number, name: n, sort_order: ++order }))));
  if (accts.length) must(await db.from('budget_accounts').insert(accts));

  const version = must<Row>(await db.from('budgets').insert({ project_id: pid, name: name ?? 'First draft' }).select('*').single());
  if (t.globals.length) {
    must(await db.from('budget_globals').insert(t.globals.map((g, i) => ({ budget_id: version.id, project_id: pid, name: g.name, value: g.value, source: g.source ?? 'manual', sort_order: i + 1 }))));
  }
  if (t.markups.length) {
    must(await db.from('budget_markups').insert(t.markups.map((m, i) => ({ budget_id: version.id, project_id: pid, name: m.name, percent: m.percent, sort_order: i + 1 }))));
  }
  return send(c, version, 201);
});

budgets.openapi(createRoute({
  method: 'get', path: '/budgets/{id}', tags, security: secured,
  summary: 'One budget version with its lines, globals and markups',
  request: { params: IdParam },
  responses: { 200: ok(BudgetVersionDetail), 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const id = c.req.valid('param').id;
  const [version, lines, globals, markups, lineSpent, lineCommitted] = await Promise.all([
    db.from('budgets').select('*').eq('id', id).single(),
    db.from('budget_lines').select('*').eq('budget_id', id).order('sort_order'),
    db.from('budget_globals').select('id, budget_id, name, value, source, sort_order').eq('budget_id', id).order('sort_order'),
    db.from('budget_markups').select('id, budget_id, name, percent, section_ids, sort_order').eq('budget_id', id).order('sort_order'),
    // Approved and paid expenses tagged to each line (by its key, which copies share).
    db.from('budgets').select('project_id').eq('id', id).maybeSingle().then(async (r: { data: { project_id: string } | null }) =>
      r.data ? db.rpc('budget_line_spent', { pid: r.data.project_id }) : { data: [], error: null }),
    // What approved POs tagged to each line still have open.
    db.from('budgets').select('project_id').eq('id', id).maybeSingle().then(async (r: { data: { project_id: string } | null }) =>
      r.data ? db.rpc('budget_committed', { pid: r.data.project_id }) : { data: [], error: null }),
  ]);
  const open = new Map<string, number>();
  for (const r of must<{ line_key: string | null; amount: number }[] | null>(lineCommitted) ?? []) if (r.line_key) open.set(r.line_key, (open.get(r.line_key) ?? 0) + Number(r.amount));
  const spent = new Map<string, number>();
  for (const r of must<{ line_key: string; amount: number }[] | null>(lineSpent) ?? []) spent.set(r.line_key, Number(r.amount));
  const withSpent = must<{ line_key: string }[]>(lines).map((l) => ({ ...l, spent: spent.get(l.line_key) ?? 0, committed: open.get(l.line_key) ?? 0 }));
  return send(c, { version: must(version), lines: withSpent, globals: must(globals), markups: must(markups) }, 200);
});

budgets.openapi(createRoute({
  method: 'post', path: '/projects/{id}/budgets', tags, security: secured,
  summary: 'Add a version, empty or copied from another (managers)',
  request: { params: IdParam, ...body(BudgetVersionCreate) },
  responses: { 201: ok(BudgetVersion, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const pid = c.req.valid('param').id;
  const { name, copy_from } = c.req.valid('json');
  let id: string;
  if (copy_from) id = must<string>(await db.rpc('copy_budget', { src: copy_from, new_name: name }));
  else id = must<Row>(await db.from('budgets').insert({ project_id: pid, name }).select('id').single()).id;
  return send(c, must(await db.from('budgets').select('*').eq('id', id).single()), 201);
});

/** Add, change and delete routes for one kind of budget item. */
function crud(opts: {
  table: string; path: string; parentPath: string; parentKey: 'project_id' | 'budget_id'; noun: string;
  // deno-lint-ignore no-explicit-any
  schema: any; input: any; create?: any; select?: string;
}) {
  const select = opts.select ?? '*';
  if (opts.create) budgets.openapi(createRoute({
    method: 'post', path: opts.parentPath, tags, security: secured,
    summary: `Add a ${opts.noun} (managers)`,
    request: { params: IdParam, ...body(opts.create) },
    responses: { 201: ok(opts.schema, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
  }), async (c) => {
    const { db } = await authed(c);
    const parent = c.req.valid('param').id;
    // project_id on lines, globals and markups is filled in from the version by the database.
    const extra = opts.parentKey === 'budget_id' ? { project_id: (must<Row>(await db.from('budgets').select('project_id').eq('id', parent).single())).project_id } : {};
    const row = must(await db.from(opts.table).insert({ ...clean(c.req.valid('json') as Row), ...extra, [opts.parentKey]: parent }).select(select).single());
    return send(c, row, 201);
  });
  budgets.openapi(createRoute({
    method: 'patch', path: opts.path, tags, security: secured,
    summary: `Change a ${opts.noun} (managers)`,
    request: { params: IdParam, ...body(opts.input) },
    responses: { 200: ok(opts.schema), 400: errors[400], 401: errors[401], 404: errors[404] },
  }), async (c) => {
    const { db } = await authed(c);
    return send(c, found(must(await db.from(opts.table).update(clean(c.req.valid('json') as Row)).eq('id', c.req.valid('param').id).select(select))), 200);
  });
  budgets.openapi(createRoute({
    method: 'delete', path: opts.path, tags, security: secured,
    summary: `Delete a ${opts.noun} (managers)`,
    request: { params: IdParam },
    responses: { 204: { description: 'Deleted' }, 400: errors[400], 401: errors[401], 404: errors[404] },
  }), async (c) => {
    const { db } = await authed(c);
    found(must(await db.from(opts.table).delete().eq('id', c.req.valid('param').id).select('id')));
    return c.body(null, 204);
  });
}

crud({ table: 'budget_sections', path: '/budget-sections/{id}', parentPath: '/projects/{id}/budget-sections', parentKey: 'project_id', noun: 'section (a top sheet group)', schema: BudgetSection, input: BudgetSectionInput, create: BudgetSectionInput.required({ name: true }) });
crud({ table: 'budget_accounts', path: '/budget-accounts/{id}', parentPath: '/projects/{id}/budget-accounts', parentKey: 'project_id', noun: 'category (with a section) or account (with a parent category)', schema: BudgetAccount, input: BudgetAccountInput, create: BudgetAccountInput.required({ name: true }), select: 'id, project_id, section_id, parent_id, number, name, sort_order, quick_actual, to_complete, notes' });
crud({ table: 'budgets', path: '/budgets/{id}', parentPath: '', parentKey: 'project_id', noun: 'version (deleting one deletes its lines)', schema: BudgetVersion, input: BudgetVersionInput });
crud({ table: 'budget_lines', path: '/budget-lines/{id}', parentPath: '/budgets/{id}/lines', parentKey: 'budget_id', noun: 'line: a detail line, a group of lines or a note', schema: BudgetLine, input: BudgetLineInput, create: BudgetLineInput.required({ account_id: true }) });
crud({ table: 'budget_globals', path: '/budget-globals/{id}', parentPath: '/budgets/{id}/globals', parentKey: 'budget_id', noun: 'global (a named number such as Shoot weeks)', schema: BudgetGlobal, input: BudgetGlobalInput, create: BudgetGlobalInput.required({ name: true }), select: 'id, budget_id, name, value, source, sort_order' });
crud({ table: 'budget_markups', path: '/budget-markups/{id}', parentPath: '/budgets/{id}/markups', parentKey: 'budget_id', noun: 'markup (a percent of chosen sections, such as contingency)', schema: BudgetMarkup, input: BudgetMarkupInput, create: BudgetMarkupInput.required({ name: true }), select: 'id, budget_id, name, percent, section_ids, sort_order' });

budgets.openapi(createRoute({
  method: 'get', path: '/projects/{id}/budget-access', tags, security: secured,
  summary: 'Who has been given access to the budget (company admins see everyone; others see themselves)',
  request: { params: IdParam },
  responses: { 200: ok(z.array(BudgetAccess)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, must(await db.from('project_budget_access').select('user_id, level').eq('project_id', c.req.valid('param').id)), 200);
});

budgets.openapi(createRoute({
  method: 'put', path: '/projects/{id}/budget-access/{userId}', tags, security: secured,
  summary: 'Give someone on the project budget access, change it, or take it away with null (company admins)',
  request: { params: MemberParams, ...body(BudgetAccessInput) },
  responses: { 200: ok(z.array(BudgetAccess)), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id, userId } = c.req.valid('param');
  const { level } = c.req.valid('json');
  if (level) must(await db.from('project_budget_access').upsert({ project_id: id, user_id: userId, level }).select('user_id'));
  else must(await db.from('project_budget_access').delete().match({ project_id: id, user_id: userId }));
  return send(c, must(await db.from('project_budget_access').select('user_id, level').eq('project_id', id)), 200);
});

budgets.openapi(createRoute({
  method: 'post', path: '/budgets/{id}/import', tags, security: secured,
  summary: 'Import rows from a spreadsheet into a version (managers)',
  description: 'Each row is an account with an optional category. Missing categories (in the first section) and accounts are added; '
    + 'each row with an amount or rate adds a detail line, and an actual sets the account\'s quick actual.',
  request: { params: IdParam, ...body(BudgetImport) },
  responses: { 200: ok(BudgetImportResult), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const bid = c.req.valid('param').id;
  const { rows } = c.req.valid('json');
  const pid = must<Row>(await db.from('budgets').select('project_id').eq('id', bid).single()).project_id;
  const data = await projectBudget(db, pid);
  const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
  let sectionId: string | undefined = (data.sections as Row[])[0]?.id;
  if (!sectionId) sectionId = must<Row>(await db.from('budget_sections').insert({ project_id: pid, name: 'Budget', sort_order: 1 }).select('id').single()).id;
  const accounts = data.accounts as Row[];
  let order = Math.max(0, ...accounts.map((a) => a.sort_order ?? 0));
  const catBy = new Map<string, Row>();
  const acctBy = new Map<string, Row>();
  for (const a of accounts) {
    const m = a.parent_id ? acctBy : catBy;
    if (a.number) m.set('#' + key(a.number), a);
    m.set('@' + key(a.name) + (a.parent_id ? ':' + a.parent_id : ''), a);
  }
  const result = { categories: 0, accounts: 0, lines: 0 };
  let lastCat: Row | undefined;
  let lineOrder = 0;
  for (const r of rows) {
    // The row's category: by number, then by name; added when new.
    if (r.category_number || r.category_name) {
      let cat = (r.category_number && catBy.get('#' + key(r.category_number))) || (r.category_name && [...catBy.values()].find((x) => key(x.name) === key(r.category_name)));
      if (!cat) {
        cat = must<Row>(await db.from('budget_accounts').insert({ project_id: pid, section_id: sectionId, number: r.category_number || null, name: r.category_name || r.category_number, sort_order: ++order }).select('*').single());
        if (cat.number) catBy.set('#' + key(cat.number), cat);
        catBy.set('@' + key(cat.name), cat);
        result.categories++;
      }
      lastCat = cat;
    }
    if (!lastCat) {
      lastCat = [...catBy.values()].find((x) => key(x.name) === 'imported') ?? must<Row>(await db.from('budget_accounts').insert({ project_id: pid, section_id: sectionId, name: 'Imported', sort_order: ++order }).select('*').single());
      catBy.set('@imported', lastCat);
    }
    let acct = (r.number && acctBy.get('#' + key(r.number))) || acctBy.get('@' + key(r.name) + ':' + lastCat.id);
    if (!acct) {
      acct = must<Row>(await db.from('budget_accounts').insert({ project_id: pid, parent_id: lastCat.id, number: r.number || null, name: r.name, sort_order: ++order }).select('*').single());
      if (acct.number) acctBy.set('#' + key(acct.number), acct);
      acctBy.set('@' + key(acct.name) + ':' + lastCat.id, acct);
      result.accounts++;
    }
    if (r.actual != null) must(await db.from('budget_accounts').update({ quick_actual: r.actual }).eq('id', acct.id));
    if (r.amount != null || r.rate != null) {
      must(await db.from('budget_lines').insert({
        budget_id: bid, project_id: pid, account_id: acct.id, description: r.description || r.name, amount: r.amount ?? 1, unit: r.unit || null,
        x: r.x ?? 1, rate: r.rate ?? 0, notes: r.notes || null, sort_order: ++lineOrder,
      }));
      result.lines++;
    }
  }
  return send(c, result, 200);
});
