import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-23: Call sheet says "1 scenes" (wrong plural)', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-23: Known cosmetic bug - Call sheet shows "1 scenes" instead of "1 scene"');

  test('call sheet should use correct singular/plural', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/shoot-days`);
    await authenticatedPage.waitForLoadState('networkidle');

    const shootDayCard = authenticatedPage.locator('[class*="card"]').first()
      .or(authenticatedPage.locator('a[href*="shoot-days"]').first());

    if (await shootDayCard.isVisible()) {
      await shootDayCard.click();
      await authenticatedPage.waitForLoadState('networkidle');

      const pageText = await authenticatedPage.locator('main').textContent() || '';

      const hasWrongPlural = /\b1 scenes\b/i.test(pageText);
      expect(hasWrongPlural).toBe(false);
    }
  });
});
