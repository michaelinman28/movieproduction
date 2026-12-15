import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-12: Empty Team page has no empty-state message', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-12: Known bug - Empty Team page shows no helpful message');

  test('empty team page should show an empty-state message', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/team`);
    await authenticatedPage.waitForLoadState('networkidle');

    const teamCards = authenticatedPage.locator('[class*="card"]')
      .or(authenticatedPage.locator('[data-testid="person-card"]'));
    const cardCount = await teamCards.count();

    if (cardCount === 0) {
      const hasEmptyMessage = await authenticatedPage.locator('text=/no people|no team|add people|empty/i').isVisible();
      expect(hasEmptyMessage).toBe(true);
    }
  });
});
