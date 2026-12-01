import { createRoute, z } from '@hono/zod-openapi';
import { authed, found, must } from '../context.ts';
import { Expense, ExpenseInput, IdParam, PurchaseOrder, PurchaseOrderInput, Spending, Vendor, VendorInput } from '../schemas.ts';
import { body, errors, ok, router, secured, send } from './common.ts';

// Spending (budgeting phase 2): a project's expenses and the company's vendors. Budget
// managers see and change everything; viewers read; submitters add and see only their
// own expenses, and change them only while they wait. The database enforces all of it.
export const spending = router();
const tags = ['Spending'];

// deno-lint-ignore no-explicit-any
type Row = any;
// deno-lint-ignore no-explicit-any
type Db = any;

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === '' ? null : v]));

/** Every row, a thousand at a time (the API returns at most 1,000 per request). */
async function all(q: () => Row): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const page = must<Row[]>(await q().range(from, from + 999));
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

async function vendorsOf(db: Db, companyId: string) {
  const [rows, used] = await Promise.all([
    db.from('vendors').select('*').eq('company_id', companyId).order('name'),
    all(() => db.from('expenses').select('vendor_id').not('vendor_id', 'is', null).order('id')),
  ]);
  const n = new Map<string, number>();
  for (const e of used) n.set(e.vendor_id, (n.get(e.vendor_id) ?? 0) + 1);
  return must<Row[]>(rows).map((v) => ({ ...v, expense_count: n.get(v.id) ?? 0 }));
}

spending.openapi(createRoute({
  method: 'get', path: '/projects/{id}/spending', tags, security: secured,
  summary: 'A project\'s expenses, the accounts to code them to, and the company\'s vendors',
  description: 'Managers and viewers get every expense; submitters only their own. Everything is empty without budget access or while budgeting is off.',
  request: { params: IdParam },
  responses: { 200: ok(Spending), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const pid = c.req.valid('param').id;
  const [level, project, accounts, lines, expenses, pos, billed] = await Promise.all([
    db.rpc('budget_level', { pid }),
    db.from('projects').select('company_id').eq('id', pid).maybeSingle(),
    db.rpc('expense_accounts', { pid }),
    db.rpc('expense_lines', { pid }),
    all(() => db.from('expenses').select('*').eq('project_id', pid).order('spent_on', { ascending: false }).order('created_at', { ascending: false })),
    all(() => db.from('purchase_orders').select('*').eq('project_id', pid).order('number', { ascending: false })),
    db.rpc('purchase_order_billed', { pid }),
  ]);
  const bill = new Map<string, { billed: number; n: number }>();
  for (const r of must<{ po_id: string; billed: number; n: number }[] | null>(billed) ?? []) bill.set(r.po_id, { billed: Number(r.billed), n: r.n });
  const lvl = must<string | null>(level) ?? null;
  const cid = must<Row>(project)?.company_id;
  return send(c, {
    level: lvl, expenses, accounts: must<Row[] | null>(accounts) ?? [], lines: must<Row[] | null>(lines) ?? [],
    vendors: lvl && cid ? await vendorsOf(db, cid) : [],
    purchase_orders: pos.map((p: Row) => ({ ...p, billed: bill.get(p.id)?.billed ?? 0, expense_count: bill.get(p.id)?.n ?? 0 })),
  }, 200);
});

spending.openapi(createRoute({
  method: 'post', path: '/projects/{id}/expenses', tags, security: secured,
  summary: 'Add an expense',
  description: 'Managers add any expense, approved or not. Submitters add their own, as Submitted, and the project\'s managers get an alert.',
  request: { params: IdParam, ...body(ExpenseInput.required({ description: true })) },
  responses: { 201: ok(Expense, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const row = must<Row>(await db.from('expenses').insert({ ...clean(c.req.valid('json')), project_id: c.req.valid('param').id }).select('*').single());
  return send(c, row, 201);
});

spending.openapi(createRoute({
  method: 'patch', path: '/expenses/{id}', tags, security: secured,
  summary: 'Change an expense, or approve, reject or mark it paid (managers)',
  description: 'Submitters change their own only while it\'s Submitted. Approving, rejecting or marking it paid records who and when, and alerts whoever submitted it.',
  request: { params: IdParam, ...body(ExpenseInput) },
  responses: { 200: ok(Expense), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const row = found(must<Row[]>(await db.from('expenses').update(clean(c.req.valid('json'))).eq('id', c.req.valid('param').id).select('*')));
  return send(c, row, 200);
});

spending.openapi(createRoute({
  method: 'delete', path: '/expenses/{id}', tags, security: secured,
  summary: 'Delete an expense (managers, or its submitter while it waits)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('expenses').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

// ---- Purchase orders --------------------------------------------------------------------

const withBilled = async (db: Db, row: Row) => {
  const r = must<{ po_id: string; billed: number; n: number }[] | null>(await db.rpc('purchase_order_billed', { pid: row.project_id })) ?? [];
  const b = r.find((x) => x.po_id === row.id);
  return { ...row, billed: b ? Number(b.billed) : 0, expense_count: b?.n ?? 0 };
};

spending.openapi(createRoute({
  method: 'post', path: '/projects/{id}/purchase-orders', tags, security: secured,
  summary: 'Add a purchase order (managers; submitters request a draft)',
  request: { params: IdParam, ...body(PurchaseOrderInput.required({ description: true })) },
  responses: { 201: ok(PurchaseOrder, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const row = must<Row>(await db.from('purchase_orders').insert({ ...clean(c.req.valid('json')), project_id: c.req.valid('param').id }).select('*').single());
  return send(c, { ...row, billed: 0, expense_count: 0 }, 201);
});

spending.openapi(createRoute({
  method: 'patch', path: '/purchase-orders/{id}', tags, security: secured,
  summary: 'Change, approve, close or cancel a purchase order (managers; submitters change their own drafts)',
  request: { params: IdParam, ...body(PurchaseOrderInput) },
  responses: { 200: ok(PurchaseOrder), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const row = found(must<Row[]>(await db.from('purchase_orders').update(clean(c.req.valid('json'))).eq('id', c.req.valid('param').id).select('*')));
  return send(c, await withBilled(db, row), 200);
});

spending.openapi(createRoute({
  method: 'delete', path: '/purchase-orders/{id}', tags, security: secured,
  summary: 'Delete a purchase order no expense names (managers; submitters their own drafts)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('purchase_orders').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

spending.openapi(createRoute({
  method: 'get', path: '/companies/{id}/vendors', tags, security: secured,
  summary: 'The company\'s vendors (anyone with budget access on one of its projects)',
  request: { params: IdParam },
  responses: { 200: ok(z.array(Vendor)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, await vendorsOf(db, c.req.valid('param').id), 200);
});

spending.openapi(createRoute({
  method: 'post', path: '/companies/{id}/vendors', tags, security: secured,
  summary: 'Add a vendor (anyone with budget access, so a submitter can add who they paid)',
  request: { params: IdParam, ...body(VendorInput.required({ name: true })) },
  responses: { 201: ok(Vendor, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const row = must<Row>(await db.from('vendors').insert({ ...clean(c.req.valid('json')), company_id: c.req.valid('param').id }).select('*').single());
  return send(c, { ...row, expense_count: 0 }, 201);
});

spending.openapi(createRoute({
  method: 'patch', path: '/vendors/{id}', tags, security: secured,
  summary: 'Change a vendor (budget managers)',
  request: { params: IdParam, ...body(VendorInput) },
  responses: { 200: ok(Vendor), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const id = c.req.valid('param').id;
  const row = found(must<Row[]>(await db.from('vendors').update(clean(c.req.valid('json'))).eq('id', id).select('*')));
  const used = must<Row[]>(await db.from('expenses').select('id').eq('vendor_id', id).limit(10000));
  return send(c, { ...row, expense_count: used.length }, 200);
});

spending.openapi(createRoute({
  method: 'delete', path: '/vendors/{id}', tags, security: secured,
  summary: 'Delete a vendor nobody has been paid through (budget managers)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('vendors').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});
