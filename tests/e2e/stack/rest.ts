// A stand-in for Supabase's REST service (PostgREST): turns the requests supabase-js sends
// into SQL and runs them as the caller, so grants and row-level security apply exactly as in
// production. It covers what the API uses; anything else answers 501 and names what's missing,
// so a test can't pass by accident. Add to it when the API starts using something new.
import type { PGlite } from '@electric-sql/pglite';
import { asCaller, type Tx } from './database.ts';
import type { Reply } from './auth.ts';

class Unsupported extends Error {}
class NotOneRow extends Error {}
const unsupported = (what: string): never => { throw new Unsupported(`The test stack's REST service doesn't support ${what}. Add it to tests/e2e/stack/rest.ts.`); };

const id = (name: string) => `"${name.replaceAll('"', '""')}"`;
const lit = (value: string) => `'${value.replaceAll("'", "''")}'`;
/** Supabase answers with at most this many rows. */
const MAX_ROWS = 1000;

/** Split on commas that aren't inside brackets or quotes. */
function split(text: string): string[] {
  const parts: string[] = [];
  let depth = 0, quoted = false, start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '\\') i++; else if (ch === '"') quoted = false; }
    else if (ch === '"') quoted = true;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}
const unquote = (s: string) => (s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s);

const OPS: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike' };

/** One condition: column and "op.value", e.g. status + "not.eq.done". */
function condition(table: string, column: string, test: string): string {
  if (test.startsWith('not.')) return `not (${condition(table, column, test.slice(4))})`;
  const dot = test.indexOf('.');
  const op = test.slice(0, dot), value = test.slice(dot + 1);
  const col = `${table}.${id(column)}`;
  if (op === 'is' && /^(null|true|false)$/.test(value)) return `${col} is ${value}`;
  if (op === 'in') {
    const values = split(value.slice(1, -1)).map((v) => lit(unquote(v)));
    return values.length ? `${col} in (${values.join(',')})` : 'false';
  }
  if (!OPS[op]) unsupported(`the filter "${op}"`);
  return `${col} ${OPS[op]} ${lit(op.endsWith('like') ? value.replaceAll('*', '%') : value)}`;
}

/** An or=(…) / and=(…) tree. */
function logic(table: string, join: 'or' | 'and', list: string): string {
  const parts = split(list.replace(/^\(|\)$/g, '')).map((part) => {
    const nested = part.match(/^(not\.)?(or|and)(\(.*\))$/s);
    if (nested) return `${nested[1] ? 'not ' : ''}${logic(table, nested[2] as 'or' | 'and', nested[3])}`;
    const dot = part.indexOf('.');
    return condition(table, part.slice(0, dot), part.slice(dot + 1));
  });
  return `(${parts.join(` ${join} `)})`;
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']);
function where(table: string, params: URLSearchParams): string {
  const all = [...params].filter(([k]) => !RESERVED.has(k)).map(([k, v]) => (k === 'or' || k === 'and' ? logic(table, k, v) : condition(table, k, v)));
  return all.length ? ` where ${all.join(' and ')}` : '';
}

function orderBy(table: string, params: URLSearchParams): string {
  const order = params.get('order');
  if (!order) return '';
  return ` order by ${split(order).map((o) => {
    const [col, ...how] = o.split('.');
    return `${table}.${id(col)}${how.map((h) => ({ asc: ' asc', desc: ' desc', nullsfirst: ' nulls first', nullslast: ' nulls last' })[h] ?? unsupported(`ordering by "${h}"`)).join('')}`;
  }).join(', ')}`;
}

/** The select list. A related item, "scene:scenes(sort_order)", follows the foreign key to it. */
async function columns(tx: Tx, table: string, select: string | null, embeds = true): Promise<string> {
  const out: string[] = [];
  for (const part of split(select || '*')) {
    const m = part.match(/^(?:(\w+):)?(\w+|\*)(?:\((.*)\))?$/s) ?? unsupported(`selecting "${part}"`);
    const [, alias, name, inner] = m as RegExpMatchArray;
    if (inner === undefined) { out.push(name === '*' ? `${id(table)}.*` : `${id(table)}.${id(name)}${alias ? ` as ${id(alias)}` : ''}`); continue; }
    if (!embeds) unsupported('related items in the answer to a change');
    const { rows } = await tx.query<{ from_cols: string[]; to_cols: string[] }>(
      `select array(select attname::text from unnest(conkey) with ordinality k(n, i) join pg_attribute on attrelid = conrelid and attnum = n order by i) as from_cols,
              array(select attname::text from unnest(confkey) with ordinality k(n, i) join pg_attribute on attrelid = confrelid and attnum = n order by i) as to_cols
       from pg_constraint where contype = 'f' and conrelid = to_regclass($1) and confrelid = to_regclass($2)`, [`public.${id(table)}`, `public.${id(name)}`]);
    if (rows.length !== 1) unsupported(`"${name}" inside "${table}" (${rows.length} foreign keys between them)`);
    const on = rows[0].from_cols.map((c, i) => `${id(name)}.${id(rows[0].to_cols[i])} = ${id(table)}.${id(c)}`).join(' and ');
    out.push(`(select row_to_json(pgrst_item) from (select ${await columns(tx, name, inner)} from public.${id(name)} where ${on}) pgrst_item) as ${id(alias ?? name)}`);
  }
  return out.join(', ');
}

interface Request { method: string; url: URL; body: string; prefer: string; accept: string; userId: string | null }

interface Answer { json: string; rows: number; total?: number; nothing?: boolean }

async function readRows(tx: Tx, sql: string, params: unknown[] = []): Promise<Answer> {
  const { rows } = await tx.query<{ json: string; rows: number }>(`with pgrst_source as (${sql}) select coalesce(json_agg(pgrst_source), '[]')::text as json, count(*)::int as rows from pgrst_source`, params);
  return rows[0];
}

/** Call a database function with named arguments. */
async function callFunction(tx: Tx, name: string, r: Request): Promise<Answer> {
  const args = r.method === 'GET' ? Object.fromEntries(r.url.searchParams) : JSON.parse(r.body || '{}');
  const keys = Object.keys(args);
  const { rows: found } = await tx.query<{ is_set: boolean; is_row: boolean; returns: string; names: string[] | null; types: string[] }>(
    `select p.proretset as is_set, (t.typtype = 'c' or t.typname = 'record') as is_row, t.typname::text as returns, p.proargnames as names,
            array(select format_type(a, null) from unnest(p.proargtypes) with ordinality x(a, i) order by i) as types
     from pg_proc p join pg_type t on t.oid = p.prorettype where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [name]);
  const fn = found.find((f) => keys.every((k) => (f.names ?? []).slice(0, f.types.length).includes(k)));
  if (!fn) throw Object.assign(new Error(`Could not find the function public.${name}(${keys.join(', ')})`), { code: 'PGRST202' });
  const type = (k: string) => fn.types[fn.names!.indexOf(k)];
  const from = keys.length ? `json_to_record($1::json) as args(${keys.map((k) => `${id(k)} ${type(k)}`).join(', ')}), lateral ` : '';
  const call = `public.${id(name)}(${keys.map((k) => `${id(k)} := args.${id(k)}`).join(', ')})`;
  const params = keys.length ? [JSON.stringify(args)] : [];
  if (fn.returns === 'void') { await tx.query(`select 1 from ${from}${call} f`, params); return { json: '', rows: 0, nothing: true }; }
  if (fn.is_row) {
    const a = await readRows(tx, `select f.* from ${from}${call} f`, params);
    return fn.is_set ? a : { json: JSON.stringify(JSON.parse(a.json)[0] ?? null), rows: 1 };
  }
  const { rows } = await tx.query<{ json: string | null }>(
    `select ${fn.is_set ? `coalesce(json_agg(f.v), '[]')` : 'to_json(f.v)'}::text as json from ${from}${call} f(v)`, params);
  return { json: rows[0]?.json ?? 'null', rows: 1 };
}

async function run(tx: Tx, r: Request): Promise<Answer> {
  const path = r.url.pathname.replace('/rest/v1/', '');
  if (path.startsWith('rpc/')) return callFunction(tx, path.slice(4), r);
  const p = r.url.searchParams;
  const table = path, target = `public.${id(table)}`, filter = where(id(table), p);

  if (r.method === 'GET' || r.method === 'HEAD') {
    const from = `select ${await columns(tx, table, p.get('select'))} from ${target}${filter}`;
    const limit = Math.min(Number(p.get('limit') ?? MAX_ROWS), MAX_ROWS);
    const answer = await readRows(tx, `${from}${orderBy(id(table), p)} limit ${limit} offset ${Number(p.get('offset') ?? 0)}`);
    if (r.prefer.includes('count=exact')) {
      answer.total = (await tx.query<{ n: number }>(`select count(*)::int as n from ${target}${filter}`)).rows[0].n;
    }
    return answer;
  }

  const returning = r.prefer.includes('return=representation') ? ` returning ${await columns(tx, table, p.get('select'), false)}` : ' returning 1';
  let sql: string, params: unknown[] = [];
  if (r.method === 'DELETE') sql = `delete from ${target}${filter}${returning}`;
  else {
    const data = JSON.parse(r.body);
    const rows = Array.isArray(data) ? data : [data];
    params = [JSON.stringify(rows)];
    const cols = p.get('columns') ? split(p.get('columns')!).map(unquote) : Object.keys(rows[0] ?? {});
    const source = `json_populate_recordset(null::${target}, $1::json)`;
    if (r.method === 'PATCH') {
      if (!cols.length) return { json: '[]', rows: 0 };
      sql = `update ${target} set ${cols.map((c) => `${id(c)} = pgrst_body.${id(c)}`).join(', ')} from (select * from ${source}) pgrst_body${filter}${returning}`;
    } else if (r.method === 'POST') {
      const list = cols.map(id).join(', ');
      let conflict = '';
      if (r.prefer.includes('resolution=')) {
        const key = p.get('on_conflict') ? split(p.get('on_conflict')!) : (await tx.query<{ attname: string }>(
          `select attname::text from pg_index join pg_attribute on attrelid = indrelid and attnum = any(indkey) where indisprimary and indrelid = to_regclass($1)`, [target])).rows.map((k) => k.attname);
        const rest = cols.filter((c) => !key.includes(c));
        conflict = ` on conflict (${key.map(id).join(', ')}) do ${r.prefer.includes('merge') && rest.length ? `update set ${rest.map((c) => `${id(c)} = excluded.${id(c)}`).join(', ')}` : 'nothing'}`;
      }
      sql = cols.length ? `insert into ${target} (${list}) select ${list} from ${source}${conflict}${returning}` : `insert into ${target} default values${returning}`;
    } else return unsupported(r.method);
  }
  const answer = await readRows(tx, sql, params);
  return returning === ' returning 1' ? { ...answer, nothing: true } : answer;
}

export async function rest(db: PGlite, r: Request): Promise<Reply & { text?: string }> {
  const single = r.accept.includes('vnd.pgrst.object');
  try {
    const a = await asCaller(db, r.userId, async (tx) => {
      const answer = await run(tx, r);
      // Thrown inside the transaction, so a change that touched the wrong number of rows is undone.
      if (single && !answer.nothing && answer.rows !== 1) throw new NotOneRow(`The result contains ${answer.rows} rows`);
      return answer;
    });
    if (a.nothing) return { status: r.method === 'POST' && !r.url.pathname.includes('/rpc/') ? 201 : 204 };
    const isRows = !r.url.pathname.includes('/rpc/') || a.json.startsWith('[');
    const text = single && isRows ? JSON.stringify(JSON.parse(a.json)[0]) : a.json;
    const offset = Number(r.url.searchParams.get('offset') ?? 0);
    return {
      status: r.method === 'POST' && !r.url.pathname.includes('/rpc/') ? 201 : 200,
      headers: { 'Content-Range': `${a.rows ? `${offset}-${offset + a.rows - 1}` : '*'}/${a.total ?? '*'}` },
      text: r.method === 'HEAD' ? '' : text,
    };
  } catch (e) {
    const err = e as Error & { code?: string; detail?: string; hint?: string };
    if (err instanceof Unsupported) { console.error(err.message); return { status: 501, body: { message: err.message, code: 'E2E501' } }; }
    if (err instanceof NotOneRow) return { status: 406, body: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object', details: err.message, hint: null } };
    const code = err.code ?? '';
    const status = code === '42501' ? (r.userId ? 403 : 401) : code === '23505' || code === '23503' ? 409 : code === 'PGRST202' || code === '42P01' ? 404 : code.startsWith('XX') || !code ? 500 : 400;
    return { status, body: { code, message: err.message, details: err.detail ?? null, hint: err.hint ?? null } };
  }
}
