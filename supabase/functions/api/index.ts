// Supabase Edge Function entry point. Deployed as the function "api", so requests
// arrive with paths like /api/companies.
import { createApp } from './app.ts';

const app = createApp({
  basePath: '/api',
  publicUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/api`,
  // Supabase serves HTML to browsers as plain text, so Swagger UI lives on the web app's host.
  docsPageUrl: Deno.env.get('API_DOCS_PAGE') ?? 'https://movie-prod.netlify.app/api-docs/',
  supabaseUrl: Deno.env.get('SUPABASE_URL')!,
  supabaseKey: Deno.env.get('SUPABASE_ANON_KEY')!,
});

Deno.serve(app.fetch);
