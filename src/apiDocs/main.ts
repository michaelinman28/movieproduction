// Swagger UI for the API, built into the web app and served at /api-docs/ (api-docs/index.html).
// Supabase Edge Functions send HTML to browsers as plain text, so the API's own /docs page
// can't render there; it redirects here. The spec still comes from the API itself.
import SwaggerUIBundle from 'swagger-ui-dist/swagger-ui-es-bundle.js';
import 'swagger-ui-dist/swagger-ui.css';

const api = ((import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8787').replace(/\/$/, '');

SwaggerUIBundle({
  url: `${api}/openapi.json`,
  dom_id: '#swagger-ui',
  persistAuthorization: true,
});
