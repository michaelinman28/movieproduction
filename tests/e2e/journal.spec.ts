import { test, expect, addToProject, createPerson, openAs } from './support';

test('JOURNAL-01 Everyone on the project reads a public entry; a private one stays private', async ({ page, browser, production }) => {
  const rosa = await createPerson('Rosa Diaz');
  await addToProject(production, rosa, ['Gaffer']);
  await page.goto(`${production.url}/journal`);
  const post = async (text: string, who: 'Public' | 'Private') => {
    await page.getByRole('textbox', { name: /^New entry/ }).fill(text);
    await page.getByRole('radiogroup', { name: 'Who sees the new entry' }).getByRole('radio', { name: who }).click();
    await page.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page.getByRole('article').filter({ hasText: text })).toBeVisible();
  };
  await post('Great light at the creek today.', 'Public');
  await post('Worried about the grant money.', 'Private');

  const hers = await openAs(browser, rosa);
  await hers.goto(`${production.url}/journal`);
  await expect(hers.getByText('Great light at the creek today.')).toBeVisible();
  await expect(hers.getByText('Worried about the grant money.')).toHaveCount(0);
  await hers.context().close();
});

test('JOURNAL-02 The Activity log says a private entry was added, never what it says', async ({ page, production }) => {
  const { admin, projectId, url } = production;
  await admin.api('POST', `/projects/${projectId}/journal`, { body: '<p>Worried about the grant money.</p>', visibility: 'private' });
  await page.goto(`${url}/activity`);
  await expect(page.getByText('Private journal entry').first()).toBeVisible();
  await expect(page.getByText('Worried about the grant money.')).toHaveCount(0);
});
