import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('Shoot Days Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/shoot-days`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays shoot days list or empty state', async ({ authenticatedPage }) => {
    const hasShootDays = await authenticatedPage.locator('text=/shoot day|no shoot days|schedule/i').first().isVisible();
    expect(hasShootDays).toBe(true);
  });

  test('new shoot day button is visible', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new shoot day/i })
      .or(authenticatedPage.getByRole('button', { name: /add shoot day/i }))
      .or(authenticatedPage.locator('button:has-text("New")'));

    const isVisible = await newBtn.isVisible().catch(() => false);
    expect(isVisible).toBe(true);
  });
});

test.describe('Call Sheet Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test('call sheet page redirects or shows content', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/call-sheet`);
    await authenticatedPage.waitForLoadState('networkidle');

    const hasContent = await authenticatedPage.locator('text=/call sheet|no shoot days|schedule/i').first().isVisible()
      .or(authenticatedPage.locator('header').isVisible());
    expect(hasContent).toBe(true);
  });
});
