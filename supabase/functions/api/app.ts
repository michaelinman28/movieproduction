import { OpenAPIHono } from '@hono/zod-openapi';
import { swaggerUI } from '@hono/swagger-ui';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { ApiConfig, Env } from './context.ts';
import { auth } from './routes/auth.ts';
import { companies } from './routes/companies.ts';
import { projects } from './routes/projects.ts';
import { tasks } from './routes/tasks.ts';
import { labels } from './routes/labels.ts';
import { locations } from './routes/locations.ts';
import { people } from './routes/people.ts';
import { scenes } from './routes/scenes.ts';
import { characters } from './routes/characters.ts';
import { elements } from './routes/elements.ts';
import { teamNotes } from './routes/teamNotes.ts';
import { shootDays } from './routes/shootDays.ts';
import { notes } from './routes/notes.ts';
import { audit } from './routes/audit.ts';
import { journal } from './routes/journal.ts';
import { alerts } from './routes/alerts.ts';
import { budgets } from './routes/budgets.ts';
import { spending } from './routes/spending.ts';
import { money } from './routes/money.ts';
import { scripts } from './routes/scripts.ts';
import { emails } from './routes/emails.ts';

export const API_VERSION = '0.1.0';

/** The Movie Production API. Runs on Supabase Edge Functions (index.ts) or Node (api/server.ts). */
export function createApp(config: ApiConfig) {
  const api = new OpenAPIHono<Env>({
    // Report request validation problems as { error } like every other failure.
    defaultHook: (result, c) => {
      if (!result.success) {
        const issues = result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`);
        return c.json({ error: issues.join('; ') }, 400);
      }
    },
  });

  api.use('*', cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type'], allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] }));
  api.use('*', async (c, next) => { c.set('config', config); await next(); });
  // The largest request is a script import (its lines as JSON); nothing needs more than this.
  api.use('*', bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => c.json({ error: 'That is too much to send at once (over 10 MB).' }, 413) }));

  api.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: 'Something went wrong on the server' }, 500);
  });
  api.notFound((c) => c.json({ error: `No endpoint ${c.req.method} ${c.req.path}` }, 404));

  api.route('/', auth);
  api.route('/', companies);
  api.route('/', projects);
  api.route('/', tasks);
  api.route('/', labels);
  api.route('/', locations);
  api.route('/', people);
  api.route('/', scenes);
  api.route('/', characters);
  api.route('/', elements);
  api.route('/', teamNotes);
  api.route('/', shootDays);
  api.route('/', notes);
  api.route('/', audit);
  api.route('/', journal);
  api.route('/', alerts);
  api.route('/', emails);
  api.route('/', budgets);
  api.route('/', spending);
  api.route('/', money);
  api.route('/', scripts);

  api.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http', scheme: 'bearer', bearerFormat: 'JWT',
    description: 'The access_token from POST /auth/signin',
  });

  const base = config.basePath ?? '';
  // Where browsers reach the API; on Supabase that includes the /functions/v1 prefix.
  const publicBase = (c: { req: { url: string } }) => config.publicUrl ?? new URL(c.req.url).origin + base;
  api.doc31('/openapi.json', (c) => ({
    openapi: '3.1.0',
    info: {
      title: 'Movie Production API',
      version: API_VERSION,
      description: 'Companies, projects, people and roles for running a movie production.\n\n'
        + '**To try it:** create an account with `POST /auth/signup` (or use one you have), call `POST /auth/signin`, '
        + 'then click **Authorize** and paste the `access_token`.\n\n'
        + 'Every request runs as the signed-in person, and the database\'s security rules decide what they can see and change.',
    },
    servers: [{ url: publicBase(c) }],
    tags: [
      { name: 'Account', description: 'Sign up, sign in and your profile' },
      { name: 'Companies' }, { name: 'Company people' }, { name: 'Roles' },
      { name: 'Projects' }, { name: 'Project team' },
      { name: 'Tasks', description: 'Tasks and sub-tasks in a project' },
      { name: 'Task notes', description: 'Any number of notes on a task' },
      { name: 'Task categories', description: 'Each company\'s list of task categories, set up by its admins' },
      { name: 'Task tags', description: 'Free-form task tags, shared across a company' },
      { name: 'People', description: 'People\'s names, phones and extra contacts. Admins look after the people in their company; only the person changes their sign-in email' },
      { name: 'Locations', description: 'A project\'s locations, with address and on-site contact; tasks can be assigned to one' },
      { name: 'Scenes', description: 'A project\'s scenes in order: set, interior or exterior, time of day, pages, characters, elements, other needs and location' },
      { name: 'Characters', description: 'A project\'s characters: cast number, type, casting (actor, stand-in, stunt double), continuity, and the scenes they\'re in' },
      { name: 'Elements', description: 'A project\'s breakdown elements (props, wardrobe, vehicles, effects…): category, status, owner, quantity, an optional character and location, and the scenes that use them' },
      { name: 'Element categories', description: 'The company\'s list of element categories, which its admins manage' },
      { name: 'Character notes', description: 'Any number of notes on a character' },
      { name: 'Team member notes', description: 'Notes about a person on a project, each with a type. Only company admins and the person see them' },
      { name: 'Team note types', description: 'Each company\'s list of team note types, set up by its admins' },
      { name: 'Shots', description: 'Each scene\'s shot list, in shooting order, ticked off on set' },
      { name: 'Shoot days', description: 'Each day of filming: location, times, weather, the day\'s schedule of scenes and breaks, and who is called when' },
      { name: 'Journal', description: 'The project journal: dated entries with formatted text, private (shared with chosen people or no one) or for everyone on the project' },
      { name: 'Email', description: 'Emails the app sends itself (invites, call sheets, task summaries) to people on your projects, from the app\'s mail account with replies to you' },
      { name: 'Alerts', description: 'Your own alerts, such as a journal entry shared with you. Mark them read or unread' },
      { name: 'Budget', description: 'A project\'s budget: sections, categories and accounts, versions with their lines, globals and markups, and who can see it. Only company admins and people given access see any of it' },
      { name: 'Spending', description: 'A project\'s expenses (money out, coded to budget accounts, approved by budget managers) and the company\'s vendors. Submitters add and see only their own expenses' },
      { name: 'Activity', description: 'The audit trail: every add, change and delete, sign-ins and call sheet views. Company admins only' },
      { name: 'Script', description: 'A project\'s script drafts and their lines, when script import is on. The browser reads the file and sends its lines; the file is never stored. Company admins import; admins and crew read' },
      { name: 'Call sheets', description: 'The call sheet built from a shoot day: send a new version, and each person opens and confirms it' },
    ],
  }));
  const docsUrl = config.publicUrl ? `${config.publicUrl}/openapi.json` : `${base}/openapi.json`;
  if (config.docsPageUrl) {
    const page = config.docsPageUrl;
    api.get('/docs', (c) => c.redirect(page));
    api.get('/', (c) => c.redirect(page));
  } else {
    api.get('/docs', swaggerUI({ url: docsUrl, version: '5.34.1', persistAuthorization: true, title: 'Movie Production API' }));
    api.get('/', (c) => c.redirect(config.publicUrl ? `${config.publicUrl}/docs` : `${base}/docs`));
  }

  if (!base) return api;
  return new OpenAPIHono<Env>().route(base, api);
}
