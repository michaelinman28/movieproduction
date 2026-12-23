// Starts everything the browser tests need on this computer, and nothing else:
//   the web app (built as for production) -> the real API -> a stand-in for Supabase -> Postgres in memory
// It never touches the live database, needs no keys or accounts, and starts empty every time.
// Playwright runs it for you (see playwright.config.ts); `npm run test:e2e:stack` starts it by hand.
import { createServer, type IncomingMessage } from 'node:http';
import fs from 'node:fs';
import { serve } from '@hono/node-server';
import { build, preview } from 'vite';
import { createApp } from '../../../supabase/functions/api/app.ts';
import { API, KEY, SUPABASE, WEB } from './ports.ts';
import { createAuth, type Reply } from './auth.ts';
import { startDatabase } from './database.ts';
import { rest } from './rest.ts';

const port = (url: string) => Number(new URL(url).port);
const outDir = 'node_modules/.e2e/site';

// Map and weather lookups go to outside services: in tests those are always "not available",
// so results don't depend on the network.
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  return url.hostname === 'localhost' ? realFetch(input, init) : Promise.resolve(new Response('{}', { status: 503 }));
};

const readBody = async (req: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString();
};

async function startSupabase() {
  const db = await startDatabase();
  const auth = createAuth(db, SUPABASE);
  await new Promise<void>((done) => createServer(async (req, res) => {
    const url = new URL(req.url!, SUPABASE);
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
    let reply: Reply & { text?: string };
    try {
      const body = await readBody(req);
      const authorization = req.headers.authorization;
      if (url.pathname.startsWith('/auth/v1/')) reply = await auth.handle(req.method!, url, body ? JSON.parse(body) : {}, { authorization, agent: req.headers['user-agent'] ?? '' });
      else if (url.pathname.startsWith('/rest/v1/')) {
        reply = await rest(db, { method: req.method!, url, body, prefer: String(req.headers.prefer ?? ''), accept: req.headers.accept ?? '', userId: auth.caller(authorization) });
      } else if (url.pathname === '/test/mail') reply = { status: 200, body: auth.mailTo(url.searchParams.get('to') ?? '') };
      else if (url.pathname === '/test/users') reply = { status: 200, body: await auth.createUser(JSON.parse(body)) };
      else reply = { status: 404, body: { message: `Nothing at ${url.pathname}` } };
    } catch (e) {
      console.error(e);
      reply = { status: 500, body: { message: (e as Error).message } };
    }
    res.writeHead(reply.status, { ...cors, 'Content-Type': 'application/json', ...reply.headers });
    res.end(reply.text ?? (reply.body === undefined ? '' : JSON.stringify(reply.body)));
  }).listen(port(SUPABASE), done));
}

async function startWeb() {
  Object.assign(process.env, { VITE_SUPABASE_URL: SUPABASE, VITE_SUPABASE_PUBLISHABLE_KEY: KEY, VITE_API_URL: API });
  await build({ logLevel: 'warn', build: { outDir, emptyOutDir: true, reportCompressedSize: false } });
  // The site's own security rules (Content Security Policy) from netlify.toml, so the tests
  // notice when they'd block something the app needs.
  const csp = fs.readFileSync('netlify.toml', 'utf8').match(/Content-Security-Policy = "([^"]+)"/)![1].replace(/connect-src [^;]+/, `connect-src 'self' ${SUPABASE} ${API}`);
  await preview({ build: { outDir }, preview: { port: port(WEB), strictPort: true, headers: { 'Content-Security-Policy': csp } } });
}

await Promise.all([
  startSupabase(),
  startWeb(),
  new Promise<void>((done) => serve({ fetch: createApp({ supabaseUrl: SUPABASE, supabaseKey: KEY, appUrl: `${WEB}/` }).fetch, port: port(API) }, () => done())),
]);
console.log(`Test stack ready: ${WEB}`);
