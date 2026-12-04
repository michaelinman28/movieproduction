// Supabase Edge Function entry point. Deployed as the function "api", so requests
// arrive with paths like /api/companies.
import { createApp } from './app.ts';
import { mailConfigFrom } from './mail.ts';

const app = createApp({
  basePath: '/api',
  publicUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/api`,
  // Supabase serves HTML to browsers as plain text, so Swagger UI lives on the web app's host.
  docsPageUrl: Deno.env.get('API_DOCS_PAGE') ?? 'https://movie-prod.netlify.app/api-docs/',
  supabaseUrl: Deno.env.get('SUPABASE_URL')!,
  supabaseKey: Deno.env.get('SUPABASE_ANON_KEY')!,
  // Emails the app sends itself: on once SMTP_USER and SMTP_PASS are set as secrets.
  mail: mailConfigFrom((k) => Deno.env.get(k)),
  appUrl: Deno.env.get('APP_URL') ?? 'https://movie-prod.netlify.app/',
  alertSecret: Deno.env.get('ALERT_EMAIL_SECRET'),
});

Deno.serve(app.fetch);
