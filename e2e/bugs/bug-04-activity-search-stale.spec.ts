import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-04: Activity feed search shows stale results', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-04: Known bug - Activity feed search shows previous query results during loading');

  test('activity search should show loading state, not stale results', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}/activity`);
    await authenticatedPage.waitForLoadState('networkidle');

    const searchInput = authenticatedPage.getByPlaceholder(/search/i)
      .or(authenticatedPage.locator('input[type="search"]'));

    if (!(await searchInput.isVisible())) {
      test.skip(true, 'Search input not found');
      return;
    }

    await searchInput.fill('Contract');
    await authenticatedPage.waitForTimeout(2000);

    const firstResultCount = await authenticatedPage.locator('text=/\\d+ found/').textContent();

    await searchInput.fill('zzz');

    await authenticatedPage.waitForTimeout(100);
    const intermediateCount = await authenticatedPage.locator('text=/\\d+ found/').textContent();
    
    expect(intermediateCount).not.toBe(firstResultCount);
  });
});
