import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-08: Activity Setup confusing wording', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-08: Known bug - Activity Setup page wording is self-contradictory');

  test('activity setup should have clear, non-contradictory wording', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}/activity/setup`);
    await authenticatedPage.waitForLoadState('networkidle');

    const pageText = await authenticatedPage.locator('main').textContent() || '';

    const hasConfusingWording = 
      pageText.includes('tidying up while') &&
      pageText.includes('switched off') &&
      pageText.includes("can't be removed");

    expect(hasConfusingWording).toBe(false);
  });
});
