import { test as base, expect, add, addToProject, createPerson, form, openAs, row, type Production, press } from './support';

// These start with budgeting turned on and a budget made from the Indie template.
const test = base.extend<{ budget: Production & { budgetId: string; /** Head producer's account. */ accountId: string } }>({
  budget: async ({ production }, use) => {
    const { admin, companyId, projectId } = production;
    await admin.api('PATCH', `/companies/${companyId}`, { budgeting_enabled: true });
    await admin.api('PATCH', `/projects/${projectId}`, { budgeting_enabled: true });
    await admin.api('POST', `/projects/${projectId}/budget/start`, { template: 'indie' });
    const { versions, accounts } = await admin.api<{ versions: { id: string }[]; accounts: { id: string; name: string }[] }>('GET', `/projects/${projectId}/budget`);
    await use({ ...production, budgetId: versions[0].id, accountId: accounts.find((a) => a.name === 'Head producer')!.id });
  },
});

test('BUDGET-01 Start a budget from a template', async ({ page, production }) => {
  const { admin, companyId, projectId, url } = production;
  await admin.api('PATCH', `/companies/${companyId}`, { budgeting_enabled: true });
  await admin.api('PATCH', `/projects/${projectId}`, { budgeting_enabled: true });
  await page.goto(`${url}/budget`);
  await page.getByRole('combobox', { name: /Template/ }).selectOption('Indie (A to O)');
  await page.getByRole('button', { name: 'Start budget' }).click();
  await expect(page.getByRole('main')).toContainText('First draft · 13 categories, 66 accounts');
  await expect(row(page, 'Head producer').first()).toBeVisible();
});

test('BUDGET-02 A line adds up amount × x × rate, and the total follows', { tag: '@phone' }, async ({ page, budget }) => {
  await page.goto(`${budget.url}/budget`);
  await add(page, 'Add to budget');
  await page.getByRole('dialog').getByRole('button', { name: /^Add line/ }).click();
  await form(page).getByRole('button', { name: /^Account/ }).click();
  await page.getByPlaceholder(/search/i).last().fill('Head producer');
  await page.getByRole('option', { name: /Head producer/ }).click();
  await form(page).getByRole('textbox', { name: /Description/ }).first().fill('Prep weeks');
  await form(page).getByRole('textbox', { name: /^Amount/ }).fill('4');
  await form(page).getByRole('textbox', { name: /^X \(times\)/ }).fill('2');
  await form(page).getByRole('textbox', { name: /^Rate/ }).fill('500');
  await press(page, /^Create .*line/);
  await expect(page.getByRole('main')).toContainText(/Budget\s*\$4,000/);
});

test('BUDGET-03 An approved expense counts as spent; a submitted one does not', async ({ page, budget }) => {
  await page.goto(`${budget.url}/spending`);
  await add(page, 'New expense');
  await form(page).getByRole('textbox', { name: 'Description' }).fill('Drone batteries');
  await form(page).getByRole('textbox', { name: /^Amount/ }).fill('40 + 12.50');
  await press(page, 'Save expense');
  await expect(page.getByRole('main')).toContainText('1 expense · $0 approved');
  await form(page).getByLabel('Status').selectOption('Approved');
  await press(page, /^Save/);
  await expect(page.getByRole('main')).toContainText('1 expense · $52.50 approved');
});

test('BUDGET-04 An approved purchase order shows as Committed on the budget', async ({ page, budget }) => {
  const { admin, projectId, accountId, url } = budget;
  const vendor = await admin.api('POST', `/companies/${budget.companyId}/vendors`, { name: 'Camera House' });
  const po = await admin.api('POST', `/projects/${projectId}/purchase-orders`, { description: 'Camera package', amount: 1200, account_id: accountId, vendor_id: vendor.id });
  await page.goto(`${url}/spending`);
  await page.getByRole('radio', { name: 'POs' }).click();
  await expect(page.getByRole('main').getByText('Camera package').first()).toBeVisible();
  await admin.api('PATCH', `/purchase-orders/${po.id}`, { status: 'approved' });
  await page.goto(`${url}/budget`);
  await expect(page.getByRole('main')).toContainText(/Committed\s*\$1,200/);
});

test('BUDGET-05 Crew without budget access see no money pages', async ({ browser, budget }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(budget, rosa, ['Gaffer']);
  const page = await openAs(browser, rosa);
  await page.goto(budget.url);
  await expect(page.getByText(budget.project).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Budget', exact: true })).toHaveCount(0);
  await page.goto(`${budget.url}/budget`);
  await expect(page.getByRole('row')).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText('Head producer');
  await page.context().close();
});
