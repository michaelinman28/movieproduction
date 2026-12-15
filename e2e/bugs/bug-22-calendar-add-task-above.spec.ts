import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-22: Calendar says "Add a task above" but nothing above', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-22: Known cosmetic bug - Calendar day panel says "Add a task above" but button is below');

  test('calendar empty day should not say "add above"', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/tasks`);
    await authenticatedPage.waitForLoadState('networkidle');

    const calendarTab = authenticatedPage.getByRole('tab', { name: /calendar/i })
      .or(authenticatedPage.getByRole('button', { name: /calendar/i }));

    if (!(await calendarTab.isVisible())) {
      test.skip(true, 'Calendar tab not found');
      return;
    }

    await calendarTab.click();
    await authenticatedPage.waitForTimeout(500);

    const emptyDay = authenticatedPage.locator('[class*="day"]').first()
      .or(authenticatedPage.locator('[data-date]').first());

    if (await emptyDay.isVisible()) {
      await emptyDay.click();
      await authenticatedPage.waitForTimeout(500);

      const hasAboveText = await authenticatedPage.locator('text=/add.*above/i').isVisible();
      expect(hasAboveText).toBe(false);
    }
  });
});
