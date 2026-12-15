import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-18: Duplicate element category shows raw DB error', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-18: Known bug - Duplicate category shows raw "duplicate key value violates unique constraint" error');

  test('duplicate category should show user-friendly error', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/elements/setup`);
    await authenticatedPage.waitForLoadState('networkidle');

    const categoryInput = authenticatedPage.getByPlaceholder(/category/i)
      .or(authenticatedPage.locator('input[name*="category" i]'));

    if (!(await categoryInput.isVisible())) {
      test.skip(true, 'Category input not found');
      return;
    }

    await categoryInput.fill('Props');

    const addBtn = authenticatedPage.getByRole('button', { name: /add category/i })
      .or(authenticatedPage.getByRole('button', { name: /add/i }));

    if (await addBtn.isVisible()) {
      await addBtn.click();
      await authenticatedPage.waitForTimeout(1000);

      const pageText = await authenticatedPage.locator('body').textContent() || '';

      const hasRawError = /duplicate key value|unique constraint/i.test(pageText);
      const hasFriendlyError = /already exists|duplicate|category.*exists/i.test(pageText);

      expect(hasRawError).toBe(false);
      expect(hasFriendlyError).toBe(true);
    }
  });
});
