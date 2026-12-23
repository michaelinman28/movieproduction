// A stand-in for Supabase Auth: accounts, passwords, email links and access tokens, with the
// same addresses, answers and error messages the app gets from the real one. Emails aren't
// sent: they wait in a mailbox the tests read (GET /test/mail?to=…).
import { createHash, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';

export interface Reply { status: number; body?: unknown; headers?: Record<string, string> }
interface User { id: string; email: string; email_confirmed_at: string | null; raw_user_meta_data: Record<string, unknown> }
interface Mail { to: string; kind: 'signup' | 'recovery'; link: string }

const b64 = (x: string | Buffer) => Buffer.from(x).toString('base64url');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const problem = (status: number, code: string, msg: string): Reply => ({ status, body: { code: status, error_code: code, msg } });

export function createAuth(db: PGlite, publicUrl: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'e2e', alg: 'ES256', use: 'sig', key_ops: ['verify'] };
  const passwords = new Map<string, string>();
  const refresh = new Map<string, string>();
  const links = new Map<string, { userId: string; kind: Mail['kind'] }>();
  const mail: Mail[] = [];

  const one = async (sql: string, params: unknown[]) => (await db.query<User>(sql, params)).rows[0];
  const byEmail = (email: string) => one('select * from auth.users where email = $1', [email.trim().toLowerCase()]);
  const byId = (id: string) => one('select * from auth.users where id = $1', [id]);

  const publicUser = (u: User) => ({
    id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at,
    user_metadata: u.raw_user_meta_data, app_metadata: { provider: 'email' }, identities: [{ id: u.id, provider: 'email' }],
    created_at: '2026-01-01T00:00:00Z',
  });

  async function session(u: User, agent: string) {
    const now = Math.floor(Date.now() / 1000);
    const { rows } = await db.query<{ id: string }>('insert into auth.sessions (user_id, user_agent) values ($1, $2) returning id', [u.id, agent]);
    const head = `${b64(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'e2e' }))}.${b64(JSON.stringify({
      iss: `${publicUrl}/auth/v1`, sub: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, session_id: rows[0].id, iat: now, exp: now + 3600,
    }))}`;
    const token = `${head}.${b64(sign('sha256', Buffer.from(head), { key: privateKey, dsaEncoding: 'ieee-p1363' }))}`;
    const refreshToken = randomUUID();
    refresh.set(refreshToken, u.id);
    return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: refreshToken, user: publicUser(u) };
  }

  /** The signed-in person's id from a request's Authorization header, or null for nobody. */
  function caller(authorization: string | undefined): string | null {
    const [head, claims, sig] = (authorization ?? '').replace(/^Bearer /i, '').split('.');
    if (!sig || !verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))) return null;
    const c = JSON.parse(Buffer.from(claims, 'base64url').toString());
    return c.exp * 1000 > Date.now() ? c.sub : null;
  }

  function send(u: User, kind: Mail['kind'], redirectTo: string | null) {
    const token = randomUUID();
    links.set(token, { userId: u.id, kind });
    mail.push({ to: u.email, kind, link: `${publicUrl}/auth/v1/verify?token=${token}&type=${kind}&redirect_to=${encodeURIComponent(redirectTo ?? '')}` });
  }

  // deno-lint-ignore no-explicit-any
  async function handle(method: string, url: URL, body: any, headers: { authorization?: string; agent: string }): Promise<Reply> {
    const route = `${method} ${url.pathname.replace('/auth/v1', '')}`;
    const redirectTo = url.searchParams.get('redirect_to');
    switch (route) {
      case 'GET /.well-known/jwks.json': return { status: 200, body: { keys: [jwk] } };
      case 'POST /signup': {
        const had = await byEmail(body.email);
        // Like the real one: an address that's taken gets the same answer, with no email sent.
        if (had?.email_confirmed_at) return { status: 200, body: { ...publicUser(had), id: randomUUID(), identities: [] } };
        const u = had ?? (await one('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning *', [body.email.trim().toLowerCase(), JSON.stringify(body.data ?? {})]));
        passwords.set(u.id, hash(body.password));
        send(u, 'signup', redirectTo);
        return { status: 200, body: publicUser(u) };
      }
      case 'POST /resend': {
        const u = await byEmail(body.email);
        if (u && !u.email_confirmed_at) send(u, 'signup', redirectTo);
        return { status: 200, body: {} };
      }
      case 'POST /recover': {
        const u = await byEmail(body.email);
        if (u) send(u, 'recovery', redirectTo);
        return { status: 200, body: {} };
      }
      case 'GET /verify': {
        const token = url.searchParams.get('token') ?? '';
        const link = links.get(token);
        if (!link) return { status: 303, headers: { Location: `${redirectTo}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired` } };
        links.delete(token);
        await db.query('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1', [link.userId]);
        const s = await session(await byId(link.userId), headers.agent);
        const hashParams = new URLSearchParams({ access_token: s.access_token, refresh_token: s.refresh_token, expires_in: '3600', expires_at: String(s.expires_at), token_type: 'bearer', type: link.kind });
        return { status: 303, headers: { Location: `${redirectTo}#${hashParams}` } };
      }
      case 'POST /token': {
        if (url.searchParams.get('grant_type') === 'refresh_token') {
          const id = refresh.get(body.refresh_token);
          if (!id) return problem(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
          return { status: 200, body: await session(await byId(id), headers.agent) };
        }
        const u = await byEmail(body.email);
        if (!u || passwords.get(u.id) !== hash(body.password)) return problem(400, 'invalid_credentials', 'Invalid login credentials');
        if (!u.email_confirmed_at) return problem(400, 'email_not_confirmed', 'Email not confirmed');
        return { status: 200, body: await session(u, headers.agent) };
      }
      case 'POST /logout': return { status: 204 };
      case 'GET /user':
      case 'PUT /user': {
        const id = caller(headers.authorization);
        if (!id) return problem(403, 'bad_jwt', 'invalid JWT');
        if (method === 'PUT') {
          if (body.password) passwords.set(id, hash(body.password));
          if (body.data) await db.query('update auth.users set raw_user_meta_data = raw_user_meta_data || $2::jsonb where id = $1', [id, JSON.stringify(body.data)]);
        }
        return { status: 200, body: publicUser(await byId(id)) };
      }
      default: return problem(404, 'not_found', `The test stack has no auth endpoint ${route}`);
    }
  }

  /** For tests: a confirmed account, ready to sign in (no email round trip). */
  async function createUser(b: { email: string; password: string; name: string }) {
    const u = await one('insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning *', [b.email.toLowerCase(), JSON.stringify({ full_name: b.name })]);
    passwords.set(u.id, hash(b.password));
    return { id: u.id };
  }

  return { handle, caller, createUser, mailTo: (to: string) => mail.filter((m) => m.to === to.toLowerCase()) };
}
