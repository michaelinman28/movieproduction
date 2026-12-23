// Shared helpers for the browser tests: people, a production to work in, and signing in.
import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { OPEN_BUGS } from './known-bugs';
import { API, KEY, SUPABASE } from './stack/ports';

export { expect };

export const PASSWORD = 'correct horse 1';
let n = 0;
/** A name or email no other test uses. */
export const unique = (what: string) => `${what} ${process.pid.toString(36)}${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const uniqueEmail = (who: string) => `${unique(who).toLowerCase().replaceAll(' ', '.')}@example.com`;

async function http<T>(method: string, url: string, body?: unknown, token?: string): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', apikey: KEY, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Someone with an account, able to call the API as themselves (to set up what a test needs). */
export interface Person { id: string; name: string; email: string; session: { access_token: string }; api: <T = { id: string }>(method: string, path: string, body?: unknown) => Promise<T> }

export async function createPerson(name: string): Promise<Person> {
  const email = uniqueEmail(name);
  const { id } = await http<{ id: string }>('POST', `${SUPABASE}/test/users`, { email, password: PASSWORD, name });
  const session = await http<{ access_token: string }>('POST', `${SUPABASE}/auth/v1/token?grant_type=password`, { email, password: PASSWORD });
  return { id, name, email, session, api: (method, path, body) => http(method, API + path, body, session.access_token) };
}

/** The links in emails sent to an address, newest last. */
export const mailTo = (email: string) => http<{ kind: string; link: string }[]>('GET', `${SUPABASE}/test/mail?to=${encodeURIComponent(email)}`);

/** Open the browser already signed in as this person. */
export async function signInAs(context: BrowserContext, person: Person) {
  await context.addInitScript(([key, value]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, value); }, ['sb-localhost-auth-token', JSON.stringify(person.session)]);
}

/** A second person's browser, signed in. */
export async function openAs(browser: Browser, person: Person): Promise<Page> {
  const context = await browser.newContext();
  await signInAs(context, person);
  return context.newPage();
}

export interface Production { admin: Person; companyId: string; projectId: string; company: string; project: string; url: string }

/** A new company with one project, run by `admin`. Every test gets its own, so tests can't affect each other. */
export async function createProduction(): Promise<Production> {
  const admin = await createPerson('Ada Admin');
  const company = unique('Lost Drone Films'), project = unique('The Lost Drone');
  const { id: companyId } = await admin.api('POST', '/companies', { name: company });
  const { id: projectId } = await admin.api('POST', `/companies/${companyId}/projects`, { name: project });
  return { admin, companyId, projectId, company, project, url: `/projects/${projectId}` };
}

/** Put someone with an account on the company and the project, with roles by name. */
export async function addToProject(p: Production, person: Person, roles: string[] = []) {
  await p.admin.api('POST', `/companies/${p.companyId}/members`, { email: person.email });
  const all = roles.length ? await p.admin.api<{ id: string; name: string }[]>('GET', `/companies/${p.companyId}/roles`) : [];
  await p.admin.api('POST', `/projects/${p.projectId}/members`, { user_id: person.id });
  if (roles.length) await p.admin.api('PUT', `/projects/${p.projectId}/members/${person.id}/roles`, { role_ids: roles.map((r) => all.find((x) => x.name === r)!.id) });
}

/** Tests get `production` (a fresh one) and a `page` signed in as its admin. */
export const test = base.extend<{ production: Production; problems: string[] }>({
  production: async ({ context }, use) => {
    const production = await createProduction();
    await signInAs(context, production.admin);
    await use(production);
  },
  // Every test also fails if the page threw an error of its own along the way.
  problems: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await use(problems);
    expect(problems, 'errors thrown by the page').toEqual([]);
  }, { auto: true }],
});

/**
 * The one check a known bug fails. Everything before it in the test must work, so the test
 * can't "fail as expected" for some other reason. See known-bugs.ts.
 */
export async function bugCheck(bug: string, check: () => Promise<void>) {
  if (!OPEN_BUGS.has(bug)) return check();
  test.info().annotations.push({ type: 'known bug', description: `${bug} is still open` });
  try { await check(); } catch (e) {
    if ((e as { matcherResult?: unknown }).matcherResult) return;
    throw e;
  }
  throw new Error(`${bug} looks fixed. Delete it from tests/e2e/known-bugs.ts so this test guards the fix.`);
}

/** Press the page's floating Add button. */
export async function add(page: Page, name: string) {
  await page.locator('.fab', { hasText: name }).click();
}
/**
 * Press a form's main button (Save, Create…). It shows twice while the form is open, in the
 * form and in the bar pinned to the top; either does the job.
 */
export const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).first().click();
/** A person's, scene's or other item's card (not its name in the pinned bar). */
export const card = (page: Page, text: string) => page.getByRole('main').locator('button.card, button.scene-card, [class*="card"] > button, button[class*="card"]').filter({ hasText: text }).first();
/** The open form of an item (or of a new one). */
export const form = (page: Page) => page.getByRole('main').locator('[data-form-for]:not([data-fab-stays])');
/** The row of a table that holds this text. */
export const row = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text });
