import { test, expect, add, addToProject, createPerson, form, mailTo, openAs, unique, uniqueEmail, PASSWORD, signInAs, press, card } from './support';

test('CO-01 Start a company', async ({ page, context }) => {
  await signInAs(context, await createPerson('Cora Company'));
  const name = unique('Creek Films');
  await page.goto('/');
  await page.getByLabel('Company name').fill(name);
  await press(page, 'Create company');
  await expect(page).toHaveURL(/\/companies\//);
  // It opens with its details form.
  await expect(page.getByLabel('Company name')).toHaveValue(name);
  await page.goto('/');
  await expect(page.getByRole('heading', { name })).toBeVisible();
});

test('CO-02 Create a project; it opens with its details form', { tag: '@phone' }, async ({ page, production }) => {
  const name = unique('Winter Short');
  await page.goto(`/companies/${production.companyId}`);
  await add(page, 'New…');
  await page.getByRole('dialog').getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('textbox', { name: 'New project' }).fill(name);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/projects\//);
  await expect(page.getByRole('main').getByText(name).first()).toBeVisible();
  await expect(page.getByLabel('Logline')).toBeVisible();
});

test('TEAM-01 Add someone new by email; they join when they sign up', { tag: '@phone' }, async ({ page, browser, production }) => {
  const email = uniqueEmail('Ben Ortiz');
  await page.goto(`${production.url}/team`);
  await add(page, 'Add people');
  await form(page).getByRole('textbox', { name: 'Email' }).fill(email);
  await form(page).getByRole('textbox', { name: 'Name' }).fill('Ben Ortiz');
  await form(page).getByRole('button', { name: 'Add to project' }).click();
  await expect(page.getByRole('main')).toContainText('1 person on');
  await page.reload();
  await expect(card(page, 'Ben Ortiz')).toBeVisible();

  // Ben signs up with that email and finds the project waiting.
  const ben = await (await browser.newContext()).newPage();
  await ben.goto('/');
  await ben.getByRole('button', { name: 'New here? Create an account' }).click();
  await ben.getByLabel('Full name').fill('Ben Ortiz');
  await ben.getByLabel('Email').fill(email);
  await ben.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await ben.getByRole('button', { name: 'Create account' }).click();
  await expect(ben.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await ben.goto((await mailTo(email))[0].link);
  await expect(ben.getByText(production.project)).toBeVisible();
  await ben.context().close();
});

test('TEAM-02 Change someone\'s project role', async ({ page, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  await page.goto(`${production.url}/team`);
  await card(page, 'Rosa Diaz').click();
  await form(page).getByRole('button', { name: 'Remove Gaffer' }).click();
  await press(page, 'Save');
  await expect(card(page, 'Rosa Diaz')).not.toContainText('Gaffer');
  await page.reload();
  await expect(card(page, 'Rosa Diaz')).not.toContainText('Gaffer');
});

test('TEAM-03 Remove someone from the project; they can no longer open it', async ({ page, browser, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa);
  const hers = await openAs(browser, rosa);
  await hers.goto(production.url);
  await expect(hers.getByText(production.project).first()).toBeVisible();

  page.on('dialog', (d) => d.accept());
  await page.goto(`${production.url}/team`);
  await card(page, 'Rosa Diaz').click();
  await form(page).getByRole('button', { name: 'Remove from project' }).click();
  await expect(page.getByRole('main')).toContainText('0 people on');

  await hers.goto(production.url);
  await expect(hers.getByText('Not found, or you do not have access to it.')).toBeVisible();
  await expect(hers.getByText(production.project)).toHaveCount(0);
  await hers.context().close();
});

test('ACCESS-01 Someone outside the company sees none of it', async ({ browser, production }) => {
  const stranger = await openAs(browser, await createPerson('Sam Stranger'));
  await stranger.goto(`${production.url}/tasks`);
  await expect(stranger.getByText('Not found, or you do not have access to it.')).toBeVisible();
  await expect(stranger.getByText(production.project)).toHaveCount(0);
  await stranger.goto('/');
  await expect(stranger.getByRole('heading', { name: 'Welcome to Movie Production' })).toBeVisible();
  await stranger.context().close();
});

test('ACCESS-02 Crew who are not admins get no admin pages or buttons', async ({ browser, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  const page = await openAs(browser, rosa);
  await page.goto(`${production.url}/team`);
  await expect(card(page, 'Rosa Diaz')).toBeVisible();
  await expect(page.locator('.fab')).toHaveCount(0);
  await page.goto(`${production.url}/activity`);
  await expect(page.getByText('Only company admins can see the activity log.').first()).toBeVisible();
  await page.context().close();
});
