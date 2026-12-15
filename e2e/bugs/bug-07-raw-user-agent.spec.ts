import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-07: Raw user-agent string in Signed in entries', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-07: Known bug - Raw Mozilla/5.0 user-agent shown in activity');

  test('activity should not show raw user-agent strings', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}/activity`);
    await authenticatedPage.waitForLoadState('networkidle');

    const hasRawUserAgent = await authenticatedPage.locator('text=/Mozilla\\/5\\.0.*AppleWebKit/').isVisible();

    expect(hasRawUserAgent).toBe(false);
  });
});
