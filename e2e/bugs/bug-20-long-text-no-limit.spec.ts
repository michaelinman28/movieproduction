import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-20: No length limit on long-text fields', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-20: Known bug - Long descriptions show in full on cards without truncation');

  test('location card should truncate long descriptions', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/locations`);
    await authenticatedPage.waitForLoadState('networkidle');

    const locationCard = authenticatedPage.locator('[class*="card"]').first()
      .or(authenticatedPage.locator('[data-testid="location-card"]').first());

    if (await locationCard.isVisible()) {
      const cardHeight = await locationCard.evaluate(el => el.getBoundingClientRect().height);
      
      expect(cardHeight).toBeLessThan(500);
    }
  });
});
