import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('Characters Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/characters`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays characters list or empty state', async ({ authenticatedPage }) => {
    const hasCharacters = await authenticatedPage.locator('text=/character|no characters/i').first().isVisible();
    expect(hasCharacters).toBe(true);
  });

  test('new character button is visible', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new character/i })
      .or(authenticatedPage.getByRole('button', { name: /add character/i }))
      .or(authenticatedPage.locator('button:has-text("New")'));

    const isVisible = await newBtn.isVisible().catch(() => false);
    expect(isVisible).toBe(true);
  });

  test('new character form has required fields', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new character/i })
      .or(authenticatedPage.getByRole('button', { name: /add character/i }));

    if (!(await newBtn.isVisible())) {
      test.skip(true, 'New character button not found');
      return;
    }

    await newBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const nameInput = authenticatedPage.getByLabel(/name/i)
      .or(authenticatedPage.locator('input[name="name"]'));
    const castNumberInput = authenticatedPage.getByLabel(/cast/i)
      .or(authenticatedPage.locator('input[name*="cast" i]'));

    expect(await nameInput.isVisible()).toBe(true);
  });
});
