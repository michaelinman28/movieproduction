// The tests' database: Postgres in memory (PGlite) with every migration applied, so the real
// tables, triggers and security rules decide what each person can see and change.
import fs from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';

export type Tx = Transaction;

export async function startDatabase() {
  const db = new PGlite();
  // What Supabase sets up before the first migration: its auth tables, the two roles the API
  // uses, and the default grants (row-level security and later migrations narrow them).
  await db.exec(`
    set timezone to 'UTC';
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}', email_confirmed_at timestamptz);
    create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid, user_agent text, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
    create role anon;
    create role authenticated;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on all functions in schema auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  for (const file of fs.readdirSync('supabase/migrations').sort()) {
    await db.exec(fs.readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  return db;
}

/** Run `fn` as Supabase's REST service would for this caller: their role, their id, one transaction. */
export async function asCaller<T>(db: PGlite, userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.sub', $1, true), set_config('role', $2, true)`, [userId ?? '', userId ? 'authenticated' : 'anon']);
    return fn(tx);
  });
}
