import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-10: ?open= link for wrong page item fails silently', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-10: Known bug - ?open= with wrong page item ID fails silently');

  test('open param with invalid ID should show error or redirect', async ({ authenticatedPage }) => {
    const fakeJournalId = '00000000-0000-0000-0000-000000000000';
    
    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}?open=${fakeJournalId}`);
    await authenticatedPage.waitForLoadState('networkidle');
    await authenticatedPage.waitForTimeout(1000);

    const currentUrl = authenticatedPage.url();
    const hasOpenParam = currentUrl.includes(`open=${fakeJournalId}`);

    if (hasOpenParam) {
      const hasErrorMessage = await authenticatedPage.locator('text=/not found|error|invalid/i').isVisible();
      expect(hasErrorMessage).toBe(true);
    } else {
      expect(hasOpenParam).toBe(false);
    }
  });
});
