import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { HTTPException } from 'hono/http-exception';
import type { Context } from 'hono';
import type { MailConfig } from './mail.ts';

export interface ApiConfig {
  /** Path the API is mounted under, e.g. '/api' on Supabase Edge Functions. */
  basePath?: string;
  /** Public address of the API, when it differs from the request URL (e.g. behind
   * Supabase's /functions/v1 prefix). Used for Swagger links and the spec's server. */
  publicUrl?: string;
  /** Where /docs sends browsers instead of serving Swagger UI itself. Supabase Edge
   * Functions serve HTML as plain text, so there Swagger UI lives on the web app's
   * host (/api-docs/). Left out locally, where /docs serves Swagger UI directly. */
  docsPageUrl?: string;
  supabaseUrl: string;
  /** The project's publishable (anon) key. Never the secret key: the database's
   * row-level security decides what each caller can see and change. */
  supabaseKey: string;
  /** The mail server for the emails the app sends itself. Left out, those emails are
   * off and the web app opens people's own email app instead. */
  mail?: MailConfig;
  /** The web app's address (ending in /), for links in emails the app sends itself. */
  appUrl?: string;
  /** The secret the database's alert email job sends with each batch (X-Alert-Secret). */
  alertSecret?: string;
}

export type Env = { Variables: { config: ApiConfig } };

/** A Supabase client with no signed-in user, for the sign-in endpoints. */
export function anonClient(c: Context<Env>): SupabaseClient {
  const { supabaseUrl, supabaseKey } = c.get('config');
  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** The caller's Supabase client and user id, from their Bearer access token. */
export async function authed(c: Context<Env>) {
  const header = c.req.header('Authorization') ?? '';
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new HTTPException(401, { message: 'Sign in first: send an access token as "Authorization: Bearer <token>".' });
  const { supabaseUrl, supabaseKey } = c.get('config');
  const db = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  // Checks the token's signature and expiry here (the project signs tokens with an
  // asymmetric key, published at /auth/v1/.well-known/jwks.json), instead of asking
  // Supabase Auth on every request. The database checks the same token again.
  const { data, error } = await db.auth.getClaims(token);
  const userId = data?.claims?.sub;
  if (error || !userId || data.claims.role !== 'authenticated') {
    throw new HTTPException(401, { message: 'Your session has expired. Sign in again.' });
  }
  return { db, userId };
}

interface DbError { message: string; code?: string; details?: string | null }

/** Turn a Supabase/Postgres error into an HTTP error with a sensible status. */
export function fail(error: DbError): never {
  const status =
    error.code === 'PGRST116' ? 404 // .single() found nothing
    : error.code === '42501' ? 403 // row-level security refused
    : error.code === '23505' ? 409 // duplicate
    : error.code === 'P0001' || error.code === 'P0002' || error.code?.startsWith('22') || error.code?.startsWith('23') ? 400
    : 500;
  // Anything unexpected is logged, not shown: its text can describe the database's insides.
  if (status === 500) console.error('Database error', error.code, error.message, error.details ?? '');
  const message = status === 404 ? 'Not found, or you do not have access to it.'
    : status === 403 ? 'You do not have permission to do that.'
    : status === 500 ? 'Something went wrong on the server. Try again, and if it keeps happening, tell your admin.'
    : status === 409 ? duplicateText(error)
    : error.message;
  throw new HTTPException(status, { message });
}

/** A duplicate in plain words, naming what was typed when the database says it
 * ("Key (company_id, lower(name))=(…, props) already exists"), never the constraint's insides. */
function duplicateText(error: DbError): string {
  const values = /=\((.*)\) already exists/.exec(error.details ?? '')?.[1]?.split(', ') ?? [];
  const typed = values.reverse().find((v) => v && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v));
  return typed ? `"${typed}" is already used here, so it can't be added twice.` : "That is already used here, so it can't be added twice.";
}

/** Unwrap a Supabase result, failing on error. Rows are untyped here; the route's
 * OpenAPI response schema documents their shape. */
// deno-lint-ignore no-explicit-any
export function must<T = any>(res: { data: unknown; error: DbError | null }): T {
  if (res.error) fail(res.error);
  return res.data as T;
}

/** Fail with 404 when a row we expected isn't visible (e.g. update matched nothing). */
// deno-lint-ignore no-explicit-any
export function found<T = any>(rows: T[] | null): T {
  if (!rows || rows.length === 0) throw new HTTPException(404, { message: 'Not found, or you do not have permission to change it.' });
  return rows[0];
}
