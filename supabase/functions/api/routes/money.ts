import { createRoute } from '@hono/zod-openapi';
import { authed, found, must } from '../context.ts';
import { FundingPayment, FundingPaymentInput, FundingSource, FundingSourceInput, IdParam, MoneyIn } from '../schemas.ts';
import { body, errors, ok, router, secured, send } from './common.ts';

// Money in (budgeting phase 3): where the production's money comes from, and the cash
// position. Funding is more sensitive than the budget, so only budget managers (and company
// admins) see sources and payments; viewers get the totals only. The database enforces it.
export const money = router();
const tags = ['Money in'];

// deno-lint-ignore no-explicit-any
type Row = any;
// deno-lint-ignore no-explicit-any
type Db = any;

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === '' ? null : v]));

/** The project's funding sources you can see, with their payments and totals. */
async function sourcesOf(db: Db, pid: string, only?: string) {
  let q = db.from('funding_sources').select('*').eq('project_id', pid).order('created_at').order('id');
  if (only) q = q.eq('id', only);
  let p = db.from('funding_payments').select('*').eq('project_id', pid).order('expected_on', { nullsFirst: false }).order('created_at').order('id').limit(10000);
  if (only) p = p.eq('source_id', only);
  const [rows, payments] = await Promise.all([q, p]);
  const pays = must<Row[]>(payments);
  return must<Row[]>(rows).map((s) => {
    const mine = pays.filter((x) => x.source_id === s.id);
    const received = mine.filter((x) => x.received_on).reduce((n, x) => n + Number(x.amount), 0);
    const expected = mine.filter((x) => !x.received_on).reduce((n, x) => n + Number(x.amount), 0);
    const dates = mine.filter((x) => !x.received_on && x.expected_on).map((x) => x.expected_on as string).sort();
    return {
      ...s, pledged: Number(s.pledged), received, expected,
      unscheduled: Math.max(Number(s.pledged) - received - expected, 0), next_expected: dates[0] ?? null,
      payments: mine.map((x) => ({ ...x, amount: Number(x.amount) })),
    };
  });
}
const oneSource = async (db: Db, row: Row) => (await sourcesOf(db, row.project_id, row.id))[0];

money.openapi(createRoute({
  method: 'get', path: '/projects/{id}/money-in', tags, security: secured,
  summary: 'A project\'s funding sources and cash flow',
  description: 'Budget managers get every source and payment; viewers only the money in and out by date (no source is named). Empty for anyone else, or while budgeting is off.',
  request: { params: IdParam },
  responses: { 200: ok(MoneyIn), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const pid = c.req.valid('param').id;
  const [level, flow] = await Promise.all([db.rpc('budget_level', { pid }), db.rpc('money_in_flow', { pid })]);
  const lvl = must<string | null>(level) ?? null;
  return send(c, {
    level: lvl,
    sources: lvl === 'manager' ? await sourcesOf(db, pid) : [],
    flow: (must<Row[] | null>(flow) ?? []).map((r: Row) => ({ on_date: r.on_date, kind: r.kind, amount: Number(r.amount) })),
  }, 200);
});

money.openapi(createRoute({
  method: 'post', path: '/projects/{id}/funding-sources', tags, security: secured,
  summary: 'Add a funding source (budget managers)',
  request: { params: IdParam, ...body(FundingSourceInput.required({ name: true })) },
  responses: { 201: ok(FundingSource, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const row = must<Row>(await db.from('funding_sources').insert({ ...clean(c.req.valid('json')), project_id: c.req.valid('param').id }).select('*').single());
  return send(c, await oneSource(db, row), 201);
});

money.openapi(createRoute({
  method: 'patch', path: '/funding-sources/{id}', tags, security: secured,
  summary: 'Change a funding source (budget managers)',
  request: { params: IdParam, ...body(FundingSourceInput) },
  responses: { 200: ok(FundingSource), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const row = found(must<Row[]>(await db.from('funding_sources').update(clean(c.req.valid('json'))).eq('id', c.req.valid('param').id).select('*')));
  return send(c, await oneSource(db, row), 200);
});

money.openapi(createRoute({
  method: 'delete', path: '/funding-sources/{id}', tags, security: secured,
  summary: 'Delete a funding source with no money received (budget managers)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('funding_sources').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

money.openapi(createRoute({
  method: 'post', path: '/funding-sources/{id}/payments', tags, security: secured,
  summary: 'Add a payment, expected or received (budget managers)',
  request: { params: IdParam, ...body(FundingPaymentInput.required({ amount: true })) },
  responses: { 201: ok(FundingPayment, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const sid = c.req.valid('param').id;
  const s = found(must<Row[]>(await db.from('funding_sources').select('project_id').eq('id', sid)));
  const row = must<Row>(await db.from('funding_payments').insert({ ...clean(c.req.valid('json')), source_id: sid, project_id: s.project_id }).select('*').single());
  return send(c, { ...row, amount: Number(row.amount) }, 201);
});

money.openapi(createRoute({
  method: 'patch', path: '/funding-payments/{id}', tags, security: secured,
  summary: 'Change a payment, or mark it received (budget managers)',
  request: { params: IdParam, ...body(FundingPaymentInput) },
  responses: { 200: ok(FundingPayment), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const row = found(must<Row[]>(await db.from('funding_payments').update(clean(c.req.valid('json'))).eq('id', c.req.valid('param').id).select('*')));
  return send(c, { ...row, amount: Number(row.amount) }, 200);
});

money.openapi(createRoute({
  method: 'delete', path: '/funding-payments/{id}', tags, security: secured,
  summary: 'Delete a payment (budget managers)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('funding_payments').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});
