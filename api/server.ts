// Run the API locally on Node: npm run api   (Swagger at http://localhost:8787/docs)
import { serve } from '@hono/node-server';
import { loadEnv } from 'vite';
import { createApp } from '../supabase/functions/api/app.ts';
import { mailConfigFrom } from '../supabase/functions/api/mail.ts';

const env = { ...loadEnv('development', process.cwd(), ''), ...process.env };
const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const supabaseKey = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local (see .env.example).');
  process.exit(1);
}

const port = Number(env.API_PORT || 8787);
// Emails the app sends itself: set SMTP_USER and SMTP_PASS in .env.local to try them locally.
const mail = mailConfigFrom((k) => env[k]);
const appUrl = env.APP_URL || 'http://localhost:5173/';
serve({ fetch: createApp({ supabaseUrl, supabaseKey, mail, appUrl, alertSecret: env.ALERT_EMAIL_SECRET }).fetch, port }, () => {
  console.log(`Movie Production API on http://localhost:${port}  (Swagger: http://localhost:${port}/docs)`);
});
