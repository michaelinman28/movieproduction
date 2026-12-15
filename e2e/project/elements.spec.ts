import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('Elements Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/elements`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays elements list or empty state', async ({ authenticatedPage }) => {
    const hasElements = await authenticatedPage.locator('text=/element|no elements|props|wardrobe/i').first().isVisible();
    expect(hasElements).toBe(true);
  });

  test('new element button is visible', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new element/i })
      .or(authenticatedPage.getByRole('button', { name: /add element/i }))
      .or(authenticatedPage.locator('button:has-text("New")'));

    const isVisible = await newBtn.isVisible().catch(() => false);
    expect(isVisible).toBe(true);
  });

  test('elements setup page is accessible', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/elements/setup`);
    await authenticatedPage.waitForLoadState('networkidle');

    const hasSetup = await authenticatedPage.locator('text=/category|categories|setup/i').first().isVisible();
    expect(hasSetup).toBe(true);
  });
});
