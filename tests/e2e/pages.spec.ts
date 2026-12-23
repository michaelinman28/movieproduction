import { test, expect } from './support';

const PROJECT = { '': null, tasks: 'Tasks', scenes: 'Scenes', characters: 'Characters', elements: 'Elements', 'elements/setup': 'Element setup', stripboard: 'Stripboard', 'shoot-days': 'Shoot days', locations: 'Locations', team: 'Team', 'team/setup': null, notes: null, journal: 'Journal', budget: 'Budget', spending: 'Spending', 'money-in': 'Money in', activity: 'Activity', 'activity/setup': null };
const COMPANY = ['', '/roles', '/task-settings', '/vendors', '/activity'];

test('PAGE-01 Every page opens without an error and never scrolls sideways', { tag: '@phone' }, async ({ page, production }) => {
  test.setTimeout(90_000);
  const { admin, companyId, projectId, url } = production;
  await admin.api('PATCH', `/companies/${companyId}`, { budgeting_enabled: true });
  await admin.api('PATCH', `/projects/${projectId}`, { budgeting_enabled: true });
  const failed: string[] = [];
  // BUG-01's menu counts have their own test.
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/counts')) failed.push(`${r.status()} ${r.url()}`); });
  const visits = [...Object.entries(PROJECT).map(([p, h]) => [`${url}/${p}`, h] as const), ...COMPANY.map((p) => [`/companies/${companyId}${p}`, null] as const), ['/', 'Your projects'] as const, ['/profile', null] as const, ['/alerts', null] as const];
  for (const [path, heading] of visits) {
    await test.step(path.replace(projectId, ':project').replace(companyId, ':company'), async () => {
      await page.goto(path);
      await expect(page.getByRole('main').getByRole('heading', { level: 1, ...(heading ? { name: heading } : {}) }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect.soft(page.locator('main p.error'), `errors on ${path}`).toHaveCount(0);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect.soft(over, `pixels wider than the screen on ${path}`).toBeLessThanOrEqual(0);
    });
  }
  expect(failed, 'requests that failed').toEqual([]);
});

test('PAGE-02 Moving between pages with the menu', { tag: '@phone' }, async ({ page, production, isMobile }) => {
  await page.goto(production.url);
  if (isMobile) {
    await page.getByRole('navigation').getByRole('link', { name: 'Story' }).or(page.getByRole('navigation').getByRole('button', { name: 'Story' })).first().click();
    await page.getByRole('link', { name: 'Characters', exact: false }).first().click();
  } else await page.getByRole('complementary', { name: 'Main menu' }).getByRole('link', { name: 'Characters' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Characters' })).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/characters/);
});

test('PAGE-03 Leaving a form with unsaved changes asks first', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  const asked: string[] = [];
  page.on('dialog', (d) => { asked.push(d.message()); void d.dismiss(); });
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('gridcell', { name: 'Rent drone' }).click();
  const name = page.getByRole('main').locator('[data-form-for]').getByRole('textbox', { name: 'Task', exact: true });
  await name.fill('Rent two drones');
  await page.getByRole('complementary', { name: 'Main menu' }).getByRole('link', { name: 'Scenes' }).click();
  await expect.poll(() => asked.length).toBe(1);
  await expect(name).toHaveValue('Rent two drones');
});

test('PAGE-04 Dark mode stays on after a reload', async ({ page, production }) => {
  await page.goto(production.url);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const before = await background();
  await page.getByRole('button', { name: /Your account/ }).click();
  await page.getByRole('button', { name: /dark/i }).or(page.getByRole('menuitem', { name: /dark/i })).or(page.getByRole('switch', { name: /dark/i })).first().click();
  await expect.poll(background).not.toBe(before);
  const dark = await background();
  await page.reload();
  await expect.poll(background).toBe(dark);
});
