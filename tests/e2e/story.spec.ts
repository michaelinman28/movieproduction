import { test, expect, add, addToProject, createPerson, form, press, card } from './support';

test('SCENE-01 Add a scene', { tag: '@phone' }, async ({ page, production }) => {
  await page.goto(`${production.url}/scenes`);
  await add(page, 'New scene');
  await form(page).getByLabel('Interior or exterior').selectOption('EXT');
  await form(page).getByLabel('Time of day').selectOption('Day');
  await form(page).getByRole('textbox', { name: 'Set' }).fill('BOND PARK');
  await form(page).getByRole('textbox', { name: 'Pages (eighths)' }).fill('1 3/8');
  await form(page).getByRole('textbox', { name: 'Synopsis' }).fill('The drone flies away.');
  await press(page, 'Create scene');
  await expect(page.getByRole('main')).toContainText('1 scene · 1 3/8 pages');
  await page.reload();
  await expect(card(page, 'BOND PARK')).toContainText('1 3/8 pg');
});

test('SCENE-02 Change a scene and see it on the Stripboard', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/scenes`, { number: '7', set_name: 'KITCHEN', int_ext: 'int', time_of_day: 'day' });
  await page.goto(`${production.url}/scenes`);
  await card(page, 'KITCHEN').click();
  await form(page).getByRole('textbox', { name: 'Set' }).fill('LIVING ROOM');
  await press(page, /^Save/);
  await expect(card(page, 'LIVING ROOM')).toBeVisible();
  await page.goto(`${production.url}/stripboard`);
  await expect(page.getByRole('main')).toContainText('LIVING ROOM');
});

test('SCENE-03 Add a shot to a scene', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/scenes`, { number: '1', set_name: 'KITCHEN' });
  await page.goto(`${production.url}/scenes`);
  await card(page, 'KITCHEN').click();
  await form(page).getByRole('textbox', { name: /shot/i }).first().fill('Wide of the kitchen table');
  await form(page).getByRole('button', { name: 'Add shot' }).click();
  await expect(form(page).getByText('Wide of the kitchen table').first()).toBeVisible();
  await page.reload();
  await expect(card(page, 'KITCHEN')).toContainText('0/1');
});

test('SCENE-04 A name typed in a scene\'s Cast becomes a character', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/scenes`, { number: '1', set_name: 'KITCHEN' });
  await page.goto(`${production.url}/scenes`);
  await card(page, 'KITCHEN').click();
  await form(page).getByRole('combobox', { name: 'Add a character' }).fill('Ellie');
  await page.keyboard.press('Enter');
  await press(page, /^Save/);
  await expect(card(page, 'KITCHEN')).toContainText('Ellie');
  await page.goto(`${production.url}/characters`);
  await expect(card(page, 'Ellie')).toContainText('1scene');
});

test('SCENE-05 Add a note to a scene', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/scenes`, { number: '1', set_name: 'KITCHEN' });
  await page.goto(`${production.url}/scenes`);
  await card(page, 'KITCHEN').click();
  await form(page).getByRole('textbox', { name: 'New note' }).fill('Hide the fridge magnets.');
  await form(page).getByRole('button', { name: 'Add note' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Hide the fridge magnets.' })).toBeVisible();
  await page.goto(`${production.url}/notes`);
  await expect(page.getByRole('main')).toContainText('Hide the fridge magnets.');
});

test('CHAR-01 Add a character and cast someone from the team', async ({ page, production }) => {
  await addToProject(production, await createPerson('Ava Lin'));
  await page.goto(`${production.url}/characters`);
  await add(page, 'New character');
  await form(page).getByRole('textbox', { name: 'Name', exact: true }).fill('Ellie');
  await form(page).getByLabel('Type').selectOption('Lead');
  await form(page).getByLabel('Actor').selectOption('Ava Lin');
  await press(page, 'Create character');
  await expect(page.getByRole('main')).toContainText('1 character · 1 cast');
  await page.goto(`${production.url}/team`);
  await expect(card(page, 'Ava Lin')).toContainText('Ellie');
});

test('ELEM-01 Add an element to a category', async ({ page, production }) => {
  await page.goto(`${production.url}/elements`);
  await add(page, 'New element');
  await form(page).getByRole('textbox', { name: 'Name', exact: true }).fill('Hero drone');
  await form(page).getByLabel('Category').selectOption('Props');
  await form(page).getByRole('textbox', { name: 'Quantity' }).fill('2');
  await press(page, 'Create element');
  await expect(page.getByRole('main')).toContainText('1 element');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Props' })).toBeVisible();
});

test('LOC-01 Add a location, then stop using it', async ({ page, production }) => {
  await page.goto(`${production.url}/locations`);
  await add(page, 'New location');
  await form(page).getByRole('textbox', { name: 'Name', exact: true }).fill('Boathouse');
  await form(page).getByRole('textbox', { name: 'Address' }).fill('801 High House Rd, Cary, NC');
  await form(page).getByRole('textbox', { name: 'Contact phone' }).fill('(919) 555-0199');
  await press(page, 'Create location');
  await expect(card(page, 'Boathouse')).toContainText('801 High House Rd');
  await page.reload();
  await card(page, 'Boathouse').click();
  await expect(form(page).getByRole('textbox', { name: 'Contact phone' })).toHaveValue('919-555-0199');
  await form(page).getByLabel('Status').selectOption('Not using');
  await press(page, /^Save/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Locations' })).toBeVisible();
  await expect(card(page, 'Boathouse')).toHaveCount(0);
});
