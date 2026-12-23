import { test, expect, add, addToProject, createPerson, form, openAs, type Person, type Production, press, card } from './support';

/** A day with a call time, a location, one scene and one person called. */
async function readyDay({ admin, projectId }: Production, person: Person) {
  const loc = await admin.api('POST', `/projects/${projectId}/locations`, { name: 'Boathouse', address: '801 High House Rd, Cary, NC' });
  const scene = await admin.api('POST', `/projects/${projectId}/scenes`, { number: '3', set_name: 'BOND PARK', int_ext: 'ext', time_of_day: 'day', pages_eighths: 11 });
  const day = await admin.api('POST', `/projects/${projectId}/shoot-days`, { shoot_date: '2030-05-06', title: 'Park day', crew_call: '07:00', location_ids: [loc.id] });
  await admin.api('POST', `/shoot-days/${day.id}/items`, { kind: 'scene', scene_id: scene.id, at_time: '08:15' });
  await admin.api('PUT', `/shoot-days/${day.id}/calls/${person.id}`, { call_time: '06:30' });
  return day.id;
}

test('DAY-01 Create a shoot day and schedule a scene on it', { tag: '@phone' }, async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/scenes`, { number: '3', set_name: 'BOND PARK', pages_eighths: 11 });
  await page.goto(`${production.url}/shoot-days`);
  await add(page, 'New shoot day');
  await form(page).getByRole('textbox', { name: 'Date' }).fill('2030-05-06');
  await form(page).getByRole('textbox', { name: 'Title' }).fill('Park day');
  await form(page).getByRole('textbox', { name: 'Crew call' }).fill('07:00');
  await press(page, 'Create shoot day');
  await expect(form(page).getByRole('heading', { name: 'Shoot day 1 of 1: Park day' })).toBeVisible();
  await form(page).getByRole('combobox', { name: 'Scene', exact: true }).selectOption({ label: '3 BOND PARK' });
  await form(page).getByRole('button', { name: 'Add to day' }).click();
  await expect(form(page).getByRole('list', { name: "The day's schedule, in order" })).toContainText('BOND PARK');
  await page.goto(`${production.url}/scenes`);
  await expect(card(page, 'BOND PARK')).toContainText('Scheduled');
});

test('DAY-02 Lunch is filled in six hours after crew call', async ({ page, production }) => {
  const day = await production.admin.api('POST', `/projects/${production.projectId}/shoot-days`, { shoot_date: '2030-05-06', title: 'Park day' });
  await page.goto(`${production.url}/shoot-day/${day.id}`);
  await form(page).getByRole('textbox', { name: 'General crew call' }).fill('07:30');
  await expect(form(page).getByRole('textbox', { name: 'Lunch' })).toHaveValue('13:30');
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok());
  await press(page, 'Save day');
  await saved;
  await page.goto(`${production.url}/shoot-day/${day.id}`);
  await expect(form(page).getByRole('textbox', { name: 'Lunch' })).toHaveValue('13:30');
});

test('DAY-03 Call someone and set their call time', async ({ page, production }) => {
  await addToProject(production, await createPerson('Rosa Diaz'), ['Gaffer']);
  const day = await production.admin.api('POST', `/projects/${production.projectId}/shoot-days`, { shoot_date: '2030-05-06', title: 'Park day', crew_call: '07:00' });
  await page.goto(`${production.url}/shoot-day/${day.id}`);
  await form(page).getByRole('combobox', { name: 'Person to call' }).selectOption({ label: 'Rosa Diaz' });
  await form(page).getByRole('button', { name: 'Call', exact: true }).click();
  await expect(form(page).getByText('Nobody called yet')).toHaveCount(0);
  await page.goto(`${production.url}/shoot-days/${day.id}`);
  await expect(page.getByRole('article')).toContainText('Rosa Diaz');
  await expect(page.getByRole('article')).toContainText('7:00 AM');
});

test('CALL-01 The call sheet shows the day, its schedule and who is called', { tag: '@phone' }, async ({ page, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  const day = await readyDay(production, rosa);
  await page.goto(`${production.url}/shoot-days/${day}`);
  const sheet = page.getByRole('article');
  for (const text of ['Monday, May 6, 2030', 'Park day', '7:00 AM', 'Boathouse', 'BOND PARK', '8:15 AM', 'Rosa Diaz', '6:30 AM', 'Draft, not sent']) await expect(sheet).toContainText(text);
});

test('CALL-02 Send the call sheet; the person called confirms it', async ({ page, browser, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  const day = await readyDay(production, rosa);
  await page.goto(`${production.url}/shoot-days/${day}`);
  await page.getByRole('button', { name: 'Send version 1' }).click();
  await expect(page.getByText('Version 1 sent, 0 of 1 confirmed')).toBeVisible();

  const hers = await openAs(browser, rosa);
  await hers.goto(`${production.url}/shoot-days/${day}`);
  await hers.getByRole('button', { name: /^Confirm/ }).first().click();
  await expect(hers.getByText(/confirmed/i).first()).toBeVisible();
  await hers.context().close();

  await page.reload();
  await expect(page.getByText('Version 1 sent, 1 of 1 confirmed')).toBeVisible();
});

test('CALL-03 The shared link opens the sheet without signing in, and stops when turned off', async ({ page, browser, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  const day = await readyDay(production, rosa);
  await production.admin.api('POST', `/shoot-days/${day}/send`);
  await page.goto(`${production.url}/shoot-days/${day}`);
  await page.getByRole('button', { name: 'Shared link', exact: true }).click();
  const on = page.getByRole('button', { name: 'Turn on shared link' });
  if (await on.isVisible()) await on.click();
  const link = await page.getByRole('textbox', { name: 'Shared call sheet link' }).inputValue();
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByText('BOND PARK').first()).toBeVisible();
  await expect(guest.getByText('Rosa Diaz').first()).toBeVisible();
  await expect(guest.getByText(rosa.email)).toHaveCount(0);

  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Share the shared link' }).click();
  await page.getByRole('menuitem', { name: 'Turn off' }).click();
  await expect(page.getByRole('button', { name: 'Turn on shared link' })).toBeVisible();
  await guest.reload();
  await expect(guest.getByText('BOND PARK')).toHaveCount(0);
  await guest.context().close();
});

test('CALL-04 A personal link shows that person\'s call and lets them confirm without signing in', { tag: '@phone' }, async ({ page, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  const day = await readyDay(production, rosa);
  await production.admin.api('POST', `/shoot-days/${day}/send`);
  const { calls } = await production.admin.api<{ calls: { user_id: string; link_token: string }[] }>('GET', `/shoot-days/${day}/call-sheet`);
  const guest = await (await page.context().browser()!.newContext()).newPage();
  await guest.goto(`/sheet/${calls.find((c) => c.user_id === rosa.id)!.link_token}`);
  await expect(guest.getByText('6:30 AM').first()).toBeVisible();
  await guest.getByRole('button', { name: /Confirm/ }).first().click();
  await expect(guest.getByText(/confirmed/i).first()).toBeVisible();
  await guest.context().close();
  await page.goto(`${production.url}/shoot-days/${day}`);
  await expect(page.getByText('Version 1 sent, 1 of 1 confirmed')).toBeVisible();
});
