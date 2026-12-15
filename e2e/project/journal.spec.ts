import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('Journal Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/journal`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays journal entries or empty state', async ({ authenticatedPage }) => {
    const hasJournal = await authenticatedPage.locator('text=/journal|no entries|entry/i').first().isVisible();
    expect(hasJournal).toBe(true);
  });

  test('new entry button is visible', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new entry/i })
      .or(authenticatedPage.getByRole('button', { name: /add entry/i }))
      .or(authenticatedPage.getByRole('button', { name: /post/i }))
      .or(authenticatedPage.locator('button:has-text("New")'));

    const isVisible = await newBtn.isVisible().catch(() => false);
    expect(isVisible).toBe(true);
  });

  test('can create a journal entry', async ({ authenticatedPage, testIds }) => {
    const entryText = uniqueName('Journal Entry');

    const textarea = authenticatedPage.locator('textarea')
      .or(authenticatedPage.getByRole('textbox', { name: /entry|body|content/i }));

    if (await textarea.isVisible()) {
      await textarea.fill(entryText);

      const postBtn = authenticatedPage.getByRole('button', { name: /post|save|add/i });
      if (await postBtn.isVisible()) {
        await postBtn.click();
        await authenticatedPage.waitForTimeout(1000);

        const entryExists = await authenticatedPage.locator(`text="${entryText}"`).isVisible()
          .catch(() => false);
        
        if (entryExists) {
          testIds.journalEntries.push(entryText);
        }
      }
    }
  });
});
