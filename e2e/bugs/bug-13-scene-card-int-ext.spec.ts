import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-13: Scene card drops INT/EXT and shows "0/0 shots"', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-13: Known cosmetic bug - Scene card missing INT/EXT and shows 0/0 shots');

  test('scene card should show INT/EXT indicator', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/scenes`);
    await authenticatedPage.waitForLoadState('networkidle');

    const sceneCard = authenticatedPage.locator('[class*="card"]').first()
      .or(authenticatedPage.locator('[data-testid="scene-card"]').first());

    if (await sceneCard.isVisible()) {
      const cardText = await sceneCard.textContent() || '';
      
      const hasIntExt = /\bINT\b|\bEXT\b/i.test(cardText);
      const hasZeroZero = /0\/0 shots/i.test(cardText);

      expect(hasIntExt).toBe(true);
      expect(hasZeroZero).toBe(false);
    }
  });
});
