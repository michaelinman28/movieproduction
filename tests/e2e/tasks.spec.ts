import { test, expect, add, addToProject, createPerson, form, openAs, row, press } from './support';

test('TASK-01 Add a task with who, when and priority', { tag: '@phone' }, async ({ page, production }) => {
  await addToProject(production, await createPerson('Rosa Diaz'));
  await page.goto(`${production.url}/tasks`);
  await add(page, 'New task');
  await form(page).getByRole('textbox', { name: 'Task', exact: true }).fill('Get filming permit');
  await form(page).getByLabel('Priority').selectOption('Urgent');
  await form(page).getByLabel('Assigned to').selectOption('Rosa Diaz');
  await form(page).getByRole('textbox', { name: 'Due', exact: true }).fill('2030-04-15');
  await press(page, 'Create task');
  await expect(row(page, 'Get filming permit')).toBeVisible();
  await page.reload();
  await expect(row(page, 'Get filming permit')).toContainText('Rosa Diaz');
  await expect(row(page, 'Get filming permit')).toContainText('Urgent');
  await expect(row(page, 'Get filming permit')).toContainText('Apr 15, 2030');
});

test('TASK-02 Change a task in its form; nothing is saved until Save', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('gridcell', { name: 'Rent drone' }).click();
  await form(page).getByLabel('Status').selectOption('In progress');
  await expect(row(page, 'Rent drone')).toContainText('To do');
  await press(page, 'Save');
  await expect(row(page, 'Rent drone')).toContainText('In progress');
  await page.reload();
  await expect(row(page, 'Rent drone')).toContainText('In progress');
});

test('TASK-03 Undo changes puts the form back', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('gridcell', { name: 'Rent drone' }).click();
  const name = form(page).getByRole('textbox', { name: 'Task', exact: true });
  await name.fill('Something else');
  await form(page).getByRole('button', { name: 'Undo changes' }).click();
  await expect(name).toHaveValue('Rent drone');
  await expect(form(page).getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
});

test('TASK-04 Rename a task in the table', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('gridcell', { name: 'Rent drone' }).dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Rent two drones');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Rent two drones')).toBeVisible();
  await page.reload();
  await expect(row(page, 'Rent two drones')).toBeVisible();
});

test('TASK-05 Add a sub-task from a task', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Lock locations' });
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('gridcell', { name: 'Lock locations' }).click();
  await form(page).getByRole('button', { name: 'Sub-tasks' }).click();
  await form(page).getByRole('textbox', { name: 'Add a sub-task' }).fill('Scout the creek');
  await form(page).getByRole('button', { name: 'Add sub-task' }).click();
  await expect(page.getByRole('main')).toContainText('2 tasks');
  await page.reload();
  await expect(page.getByRole('main')).toContainText('2 tasks');
  await expect(page.getByRole('gridcell', { name: /Lock locations/ }).first()).toContainText('(1)');
});

test('TASK-06 Mine and Blocked show only those tasks', async ({ page, production }) => {
  const { admin, projectId, url } = production;
  await addToProject(production, admin).catch(() => admin.api('POST', `/projects/${projectId}/members`, { user_id: admin.id }));
  await admin.api('POST', `/projects/${projectId}/tasks`, { title: 'My own job', assignee_id: admin.id });
  await admin.api('POST', `/projects/${projectId}/tasks`, { title: 'Stuck job', status: 'blocked' });
  await page.goto(`${url}/tasks`);
  await expect(row(page, 'Stuck job')).toBeVisible();
  await page.getByRole('button', { name: 'Mine', exact: true }).click();
  await expect(row(page, 'My own job')).toBeVisible();
  await expect(row(page, 'Stuck job')).toHaveCount(0);
  await page.getByRole('button', { name: 'Blocked', exact: true }).click();
  await expect(row(page, 'Stuck job')).toBeVisible();
  await expect(row(page, 'My own job')).toHaveCount(0);
});

test('TASK-07 Delete a task', async ({ page, production }) => {
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Rent drone' });
  page.on('dialog', (d) => d.accept());
  await page.goto(`${production.url}/tasks`);
  await page.getByRole('gridcell', { name: 'Rent drone' }).click();
  await form(page).getByRole('button', { name: 'Delete task' }).click();
  await expect(row(page, 'Rent drone')).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('No tasks yet')).toBeVisible();
});

test('TASK-08 A task assigned to someone shows on their Overview', async ({ browser, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  await production.admin.api('POST', `/projects/${production.projectId}/tasks`, { title: 'Order gels', assignee_id: rosa.id });
  const page = await openAs(browser, rosa);
  await page.goto(production.url);
  await expect(page.getByRole('main').getByRole('link', { name: /Order gels/ }).first()).toBeVisible();
  await page.context().close();
});
