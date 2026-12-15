import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-19: Saved forms keep saying "Unsaved changes"', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-19: Known bug - Form shows "Unsaved changes" after successful save');

  test('character form should not show unsaved after save', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/characters`);
    await authenticatedPage.waitForLoadState('networkidle');

    const characterCard = authenticatedPage.locator('[class*="card"]').first()
      .or(authenticatedPage.locator('[data-testid="character-card"]').first());

    if (!(await characterCard.isVisible())) {
      test.skip(true, 'No character card found');
      return;
    }

    await characterCard.click();
    await authenticatedPage.waitForTimeout(500);

    const saveBtn = authenticatedPage.getByRole('button', { name: /save/i });
    
    if (await saveBtn.isVisible() && await saveBtn.isEnabled()) {
      await saveBtn.click();
      await authenticatedPage.waitForTimeout(1000);

      const hasUnsavedMessage = await authenticatedPage.locator('text=/unsaved changes/i').isVisible();
      expect(hasUnsavedMessage).toBe(false);
    }
  });
});
