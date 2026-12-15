import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-05: Raw HTML shown in activity for journal entries', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-05: Known bug - Activity shows raw HTML tags for journal entries');

  test('activity should not show raw HTML tags', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/activity`);
    await authenticatedPage.waitForLoadState('networkidle');

    const rawHtmlPattern = /<p>|<\/p>|&lt;|&gt;/;
    const activityContent = await authenticatedPage.locator('main').textContent() || '';

    expect(activityContent).not.toMatch(rawHtmlPattern);
  });
});
