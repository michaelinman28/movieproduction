import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-06: Empty Alert mutes in person-created change', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-06: Known bug - Empty "Alert mutes:" shown in person-created activity entry');

  test('activity should not show empty Alert mutes field', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}/activity`);
    await authenticatedPage.waitForLoadState('networkidle');

    const hasEmptyAlertMutes = await authenticatedPage.locator('text=/Alert mutes: ;/').isVisible();

    expect(hasEmptyAlertMutes).toBe(false);
  });
});
