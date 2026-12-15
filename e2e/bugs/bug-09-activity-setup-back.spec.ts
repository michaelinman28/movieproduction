import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-09: Back from Activity Setup goes to Feed not Table', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-09: Known bug - Back from Activity Setup resets Table view to Feed');

  test('back from Activity Setup should preserve Table view', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}/activity`);
    await authenticatedPage.waitForLoadState('networkidle');

    const tableTab = authenticatedPage.getByRole('tab', { name: /table/i })
      .or(authenticatedPage.getByRole('button', { name: /table/i }));

    if (!(await tableTab.isVisible())) {
      test.skip(true, 'Table tab not found');
      return;
    }

    await tableTab.click();
    await authenticatedPage.waitForTimeout(500);

    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}/activity/setup`);
    await authenticatedPage.waitForLoadState('networkidle');

    await authenticatedPage.reload();
    await authenticatedPage.waitForLoadState('networkidle');

    const backLink = authenticatedPage.locator('a:has-text("Activity")')
      .or(authenticatedPage.getByRole('link', { name: /back|activity/i }));

    if (await backLink.isVisible()) {
      await backLink.click();
      await authenticatedPage.waitForLoadState('networkidle');

      const isTableView = await authenticatedPage.locator('table').isVisible();
      expect(isTableView).toBe(true);
    }
  });
});
