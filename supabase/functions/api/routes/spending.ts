import { createRoute, z } from '@hono/zod-openapi';
import { authed, found, must } from '../context.ts';
import {
  Expense, ExpenseInput, IdParam, NewPettyCashFloat, PettyCashFloat, PettyCashFloatInput, PettyCashMove, PettyCashMoveInput,
  PurchaseOrder, PurchaseOrderInput, Spending, Vendor, VendorInput,
} from '../schemas.ts';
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

/** The project's floats you can see, with their money and their cash given and returned. */
async function floatsOf(db: Db, pid: string, only?: string) {
  let q = db.from('petty_cash_floats').select('*').eq('project_id', pid).order('number', { ascending: false });
  if (only) q = q.eq('id', only);
  const [rows, totals, moves] = await Promise.all([
    q,
    db.rpc('petty_cash_totals', { pid }),
    all(() => {
      const m = db.from('petty_cash_moves').select('*').eq('project_id', pid).order('moved_on').order('created_at').order('id');
      return only ? m.eq('float_id', only) : m;
    }),
  ]);
  const t = new Map((must<Row[] | null>(totals) ?? []).map((r: Row) => [r.float_id, r]));
  return must<Row[]>(rows).map((f) => {
    const x = t.get(f.id);
    return {
      ...f, given: Number(x?.given ?? 0), returned: Number(x?.returned ?? 0), spent: Number(x?.spent ?? 0), on_hand: Number(x?.on_hand ?? 0),
      receipt_count: x?.n ?? 0, moves: moves.filter((m: Row) => m.float_id === f.id),
    };
  });
}
const oneFloat = async (db: Db, row: Row) => (await floatsOf(db, row.project_id, row.id))[0];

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
    floats: lvl ? await floatsOf(db, pid) : [],
    budget_people: lvl === 'manager' ? must<Row[] | null>(await db.rpc('budget_people', { pid })) ?? [] : [],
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

// ---- Petty cash ---------------------------------------------------------------------------

spending.openapi(createRoute({
  method: 'post', path: '/projects/{id}/petty-cash', tags, security: secured,
  summary: 'Give someone a petty cash float (budget managers)',
  description: 'The holder must have budget access. An amount records the first Cash given.',
  request: { params: IdParam, ...body(NewPettyCashFloat) },
  responses: { 201: ok(PettyCashFloat, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { amount, given_on, ...input } = c.req.valid('json');
  const row = must<Row>(await db.from('petty_cash_floats').insert({ ...clean(input), project_id: c.req.valid('param').id }).select('*').single());
  if (amount) {
    const { error } = await db.from('petty_cash_moves').insert({ float_id: row.id, project_id: row.project_id, kind: 'given', amount, ...(given_on ? { moved_on: given_on } : {}) });
    if (error) {
      await db.from('petty_cash_floats').delete().eq('id', row.id);
      must({ data: null, error });
    }
  }
  return send(c, await oneFloat(db, row), 201);
});

spending.openapi(createRoute({
  method: 'patch', path: '/petty-cash/{id}', tags, security: secured,
  summary: 'Change, close or reopen a float (budget managers)',
  description: 'Closing needs nothing on hand: record the cash returned (or the missing receipts) first.',
  request: { params: IdParam, ...body(PettyCashFloatInput) },
  responses: { 200: ok(PettyCashFloat), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const row = found(must<Row[]>(await db.from('petty_cash_floats').update(clean(c.req.valid('json'))).eq('id', c.req.valid('param').id).select('*')));
  return send(c, await oneFloat(db, row), 200);
});

spending.openapi(createRoute({
  method: 'delete', path: '/petty-cash/{id}', tags, security: secured,
  summary: 'Delete a float with no receipts (budget managers)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('petty_cash_floats').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

spending.openapi(createRoute({
  method: 'post', path: '/petty-cash/{id}/moves', tags, security: secured,
  summary: 'Record cash given to the holder (a top-up) or handed back (budget managers)',
  request: { params: IdParam, ...body(PettyCashMoveInput.required({ kind: true, amount: true })) },
  responses: { 201: ok(PettyCashMove, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const fid = c.req.valid('param').id;
  const f = found(must<Row[]>(await db.from('petty_cash_floats').select('project_id').eq('id', fid)));
  const row = must<Row>(await db.from('petty_cash_moves').insert({ ...clean(c.req.valid('json')), float_id: fid, project_id: f.project_id }).select('*').single());
  return send(c, row, 201);
});

spending.openapi(createRoute({
  method: 'patch', path: '/petty-cash-moves/{id}', tags, security: secured,
  summary: 'Change cash given or returned (budget managers, while the float is open)',
  request: { params: IdParam, ...body(PettyCashMoveInput) },
  responses: { 200: ok(PettyCashMove), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const row = found(must<Row[]>(await db.from('petty_cash_moves').update(clean(c.req.valid('json'))).eq('id', c.req.valid('param').id).select('*')));
  return send(c, row, 200);
});

spending.openapi(createRoute({
  method: 'delete', path: '/petty-cash-moves/{id}', tags, security: secured,
  summary: 'Delete cash given or returned (budget managers, while the float is open)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('petty_cash_moves').delete().eq('id', c.req.valid('param').id).select('id')));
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
