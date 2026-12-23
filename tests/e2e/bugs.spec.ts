// One test for each confirmed finding in the outside QA report on version 129. While a bug is on
// the list in known-bugs.ts, its test must still find it; once it's fixed and taken off the list,
// the same test keeps it fixed. (Findings 02, 09, 10 and 14 have no test: see docs/TEST-CASES.md.)
import { test, expect, addToProject, bugCheck, card, createPerson, form, press, uniqueEmail } from './support';

test('BUG-01 The menu shows how many of everything there are', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/scenes`, { number: '1' });
  await page.goto(production.url);
  const scenes = page.getByRole('complementary', { name: 'Main menu' }).getByRole('link', { name: /^Scenes/ });
  await expect(scenes).toBeVisible();
  await bugCheck('BUG-01', () => expect(scenes).toContainText('1'));
});

test('BUG-03a A note added in a person\'s form is kept', async ({ page, production }) => {
  await addToProject(production, await createPerson('Rosa Diaz'));
  await page.goto(`${production.url}/team`);
  await card(page, 'Rosa Diaz').click();
  await form(page).getByRole('textbox', { name: 'New note' }).fill('Lands at 6 PM on Sunday.');
  await form(page).getByRole('button', { name: 'Add note' }).click();
  await bugCheck('BUG-03', () => expect(page.getByRole('listitem').filter({ hasText: 'Lands at 6 PM on Sunday.' })).toBeVisible());
});

test('BUG-03b A note added in a task\'s form is kept', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('gridcell', { name: 'Rent drone' }).click();
  await form(page).getByRole('textbox', { name: 'New note' }).fill('Called the rental house.');
  await form(page).getByRole('button', { name: 'Add note' }).click();
  await bugCheck('BUG-03', () => expect(page.getByRole('listitem').filter({ hasText: 'Called the rental house.' })).toBeVisible());
});

test('BUG-03c No form sits inside another form', async ({ page, production }) => {
  const { admin, projectId, url } = production;
  await addToProject(production, await createPerson('Rosa Diaz'));
  const items: [string, string][] = [['scenes', 'KITCHEN'], ['characters', 'Ellie'], ['elements', 'Hero drone'], ['locations', 'Boathouse'], ['team', 'Rosa Diaz'], ['tasks', 'Rent drone']];
  await admin.api('POST', `/projects/${projectId}/scenes`, { number: '1', set_name: 'KITCHEN' });
  await admin.api('POST', `/projects/${projectId}/characters`, { name: 'Ellie' });
  await admin.api('POST', `/projects/${projectId}/elements`, { name: 'Hero drone' });
  await admin.api('POST', `/projects/${projectId}/locations`, { name: 'Boathouse' });
  await admin.api('POST', `/projects/${projectId}/tasks`, { title: 'Rent drone' });
  const nested: string[] = [];
  for (const [where, name] of items) {
    await page.goto(`${url}/${where}`);
    await (where === 'tasks' ? page.getByRole('gridcell', { name }) : card(page, name)).click();
    await expect(form(page)).toBeVisible();
    if (await page.locator('form form').count()) nested.push(where);
  }
  // A browser may treat a button in the inner form as the outer form's: the page reloads and what was typed is lost.
  await bugCheck('BUG-03', async () => expect(nested, 'pages with a form inside a form').toEqual([]));
});

test('BUG-04 Activity says it is searching while the answer loads', async ({ page, production }) => {
  await page.goto(`${production.url}/activity`);
  await expect(page.getByRole('article').first()).toBeVisible();
  await page.route(/\/activity\?.*q=/, async (r) => { await new Promise((done) => setTimeout(done, 4000)); await r.continue().catch(() => {}); });
  const asked = page.waitForRequest(/\/activity\?.*q=/);
  await page.getByRole('textbox', { name: 'Search the entries' }).fill('nothing like this');
  await asked;
  await bugCheck('BUG-04', () => expect(page.getByText(/searching/i).first()).toBeVisible({ timeout: 2000 }));
});

test('BUG-05 Journal entries read as plain text in Activity', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/journal`, { body: '<p>Great light at the creek.</p>', visibility: 'public' });
  await page.goto(`${production.url}/activity`);
  const entry = page.getByRole('article').filter({ hasText: 'Great light at the creek.' });
  await expect(entry).toBeVisible();
  await bugCheck('BUG-05', () => expect(entry).not.toContainText('<p>', { timeout: 1000 }));
});

test('BUG-06 Adding a person logs no empty "Alert mutes"', async ({ page, production }) => {
  await production.admin.api('POST', `/companies/${production.companyId}/members`, { email: uniqueEmail('Ben Ortiz'), name: 'Ben Ortiz' });
  await page.goto(`/companies/${production.companyId}/activity`);
  await expect(page.getByRole('article').filter({ hasText: 'Ben Ortiz' }).first()).toBeVisible();
  await bugCheck('BUG-06', () => expect(page.getByRole('article').filter({ hasText: 'Alert mutes' })).toHaveCount(0, { timeout: 1000 }));
});

test('BUG-07 A sign-in in Activity names the browser in plain words', async ({ page, production }) => {
  // Sign in through the page, so the log gets a real browser's description of itself.
  await page.goto('/');
  await page.getByRole('button', { name: /Your account/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).or(page.getByRole('menuitem', { name: 'Sign out' })).click();
  await page.getByLabel('Email').fill(production.admin.email);
  await page.getByRole('textbox', { name: 'Password' }).fill('correct horse 1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  await page.goto(`/companies/${production.companyId}/activity`);
  const signIn = page.getByRole('article').filter({ hasText: 'Signed in' }).first();
  await expect(signIn).toBeVisible();
  await bugCheck('BUG-07', () => expect(signIn).not.toContainText('Mozilla/5.0', { timeout: 1000 }));
});

test('BUG-08 Activity setup explains the clean-up tool clearly', async ({ page, production }) => {
  await page.goto(`${production.url}/activity/setup`);
  await expect(page.getByRole('main')).toContainText('Clean up');
  await bugCheck('BUG-08', () => expect(page.getByRole('main')).not.toContainText("switched off once the log is in real use, so entries can't be removed", { timeout: 1000 }));
});

test('BUG-11 A project with no tasks shows one message, not two', async ({ page, production }) => {
  await page.goto(`${production.url}/tasks`);
  await expect(page.getByText('No tasks yet')).toBeVisible();
  await bugCheck('BUG-11', () => expect(page.getByText('No tasks match these filters')).toBeHidden({ timeout: 1000 }));
});

test('BUG-12 A project with no team says how to add people', async ({ page, production }) => {
  await page.goto(`${production.url}/team`);
  await expect(page.getByRole('main')).toContainText('0 people on');
  await bugCheck('BUG-12', () => expect(page.getByRole('region', { name: 'Team' })).toContainText('Add people', { timeout: 2000 }));
});

test('BUG-13 A scene card says INT or EXT, and "No shots yet"', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/scenes`, { number: '1', set_name: 'KITCHEN', int_ext: 'int' });
  await page.goto(`${production.url}/scenes`);
  const scene = card(page, 'KITCHEN');
  await expect(scene).toBeVisible();
  await bugCheck('BUG-13', async () => {
    await expect(scene).toContainText('INT', { timeout: 1000 });
    await expect(scene).not.toContainText('0/0', { timeout: 1000 });
  });
});

test('BUG-15 A wrong password says "Email or password is incorrect"', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill(uniqueEmail('nobody'));
  await page.getByRole('textbox', { name: 'Password' }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('p.error')).toBeVisible();
  await bugCheck('BUG-15', () => expect(page.locator('p.error')).toContainText('Email or password is incorrect', { timeout: 1000 }));
});

test('BUG-16 Switching to Create an account clears the password, not the email', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('dana@example.com');
  await page.getByRole('textbox', { name: 'Password' }).fill('my sign-in password');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await expect(page.getByLabel('Email')).toHaveValue('dana@example.com');
  await bugCheck('BUG-16', () => expect(page.getByRole('textbox', { name: 'Password' })).toHaveValue('', { timeout: 1000 }));
});

test('BUG-17 A negative cast number is refused in the form, where you can see it', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/characters`, { name: 'Ellie' });
  await page.goto(`${production.url}/characters`);
  await card(page, 'Ellie').click();
  await form(page).getByRole('textbox', { name: 'Cast number' }).fill('-5');
  await press(page, /^Save/);
  // It is refused; the message just appears at the top of the page, away from the form.
  await expect(page.locator('main p.error').first()).toBeVisible();
  await bugCheck('BUG-17', () => expect(form(page).locator('p.error')).toBeVisible({ timeout: 1000 }));
});

test('BUG-18 A category name that is taken gives a clear message', async ({ page, production }) => {
  await page.goto(`${production.url}/elements/setup`);
  await page.getByRole('textbox', { name: 'New element category' }).fill('Props');
  await page.getByRole('button', { name: 'Add category' }).click();
  const error = page.locator('main p.error').first();
  await expect(error).toBeVisible();
  await bugCheck('BUG-18', () => expect(error).not.toContainText('duplicate key value', { timeout: 1000 }));
});

test('BUG-19 A saved character form no longer says "Unsaved changes"', async ({ page, production }) => {
  await addToProject(production, await createPerson('Ava Lin'));
  await production.admin.api('POST', `/projects/${production.projectId}/characters`, { name: 'Ellie' });
  await page.goto(`${production.url}/characters`);
  await card(page, 'Ellie').click();
  await form(page).getByLabel('Actor').selectOption('Ava Lin');
  await press(page, /^Save/);
  await expect(page.getByRole('main')).toContainText('1 cast');
  await bugCheck('BUG-19', () => expect(form(page).getByText('Unsaved changes')).toBeHidden({ timeout: 3000 }));
});

test('BUG-20 A very long description is cut short on its card', async ({ page, production }) => {
  const { admin, projectId, url } = production;
  const long = 'Black with orange propellers. '.repeat(33);
  await admin.api('POST', `/projects/${projectId}/scenes`, { number: '1', set_name: 'KITCHEN', synopsis: long });
  await admin.api('POST', `/projects/${projectId}/characters`, { name: 'Ellie', description: long });
  await admin.api('POST', `/projects/${projectId}/elements`, { name: 'Hero drone', description: long });
  await admin.api('POST', `/projects/${projectId}/locations`, { name: 'Boathouse', description: long });
  for (const [where, name] of [['scenes', 'KITCHEN'], ['characters', 'Ellie'], ['elements', 'Hero drone'], ['locations', 'Boathouse']]) {
    await page.goto(`${url}/${where}`);
    await expect(card(page, name)).toBeVisible();
    expect((await card(page, name).boundingBox())!.height, `height of the card on ${where}`).toBeLessThan(260);
  }
});

test('BUG-21a A location\'s phone error shows in the form, where you can see it', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/locations`, { name: 'Boathouse' });
  await page.goto(`${production.url}/locations`);
  await card(page, 'Boathouse').click();
  await form(page).getByRole('textbox', { name: 'Contact phone' }).fill('12');
  await press(page, /^Save/);
  await expect(page.locator('main p.error').first()).toBeVisible();
  await bugCheck('BUG-21', () => expect(form(page).locator('p.error')).toBeVisible({ timeout: 1000 }));
});

test('BUG-21b Activity writes a task\'s status as "To do"', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  await page.goto(`${production.url}/activity`);
  const entry = page.getByRole('article').filter({ hasText: 'Rent drone' }).first();
  await expect(entry).toBeVisible();
  await bugCheck('BUG-21', () => expect(entry).toContainText('Status: To do', { timeout: 1000 }));
});

test('BUG-22 An empty calendar day says how to add a task', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('radio', { name: 'Calendar' }).click();
  await expect(page.getByText(/Nothing on this day/)).toBeVisible();
  await bugCheck('BUG-22', () => expect(page.getByText(/Nothing on this day/)).not.toContainText('Add a task above', { timeout: 1000 }));
});

test('BUG-23 A call sheet with one scene says "1 scene"', async ({ page, production }) => {
  const { admin, projectId, url } = production;
  const scene = await admin.api('POST', `/projects/${projectId}/scenes`, { number: '1' });
  const day = await admin.api('POST', `/projects/${projectId}/shoot-days`, { shoot_date: '2030-05-06' });
  await admin.api('POST', `/shoot-days/${day.id}/items`, { kind: 'scene', scene_id: scene.id });
  await page.goto(`${url}/shoot-days/${day.id}`);
  const schedule = page.getByRole('article').getByRole('button', { name: /^Schedule/ });
  await expect(schedule).toContainText('1 scene');
  await bugCheck('BUG-23', () => expect(schedule).not.toContainText('1 scenes', { timeout: 1000 }));
});
