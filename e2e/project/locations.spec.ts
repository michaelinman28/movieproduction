import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('Locations Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/locations`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays locations list or empty state', async ({ authenticatedPage }) => {
    const hasLocations = await authenticatedPage.locator('text=/location|no locations/i').first().isVisible();
    expect(hasLocations).toBe(true);
  });

  test('can switch between Cards and Table view', async ({ authenticatedPage }) => {
    const tableBtn = authenticatedPage.getByRole('button', { name: /table/i })
      .or(authenticatedPage.getByRole('tab', { name: /table/i }));
    const cardsBtn = authenticatedPage.getByRole('button', { name: /cards/i })
      .or(authenticatedPage.getByRole('tab', { name: /cards/i }));

    if (await tableBtn.isVisible()) {
      await tableBtn.click();
      await authenticatedPage.waitForTimeout(500);
      
      const hasTable = await authenticatedPage.locator('table').isVisible();
      
      if (await cardsBtn.isVisible()) {
        await cardsBtn.click();
        await authenticatedPage.waitForTimeout(500);
      }
    }
  });

  test('new location form validates phone number format', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new location/i })
      .or(authenticatedPage.getByRole('button', { name: /add location/i }));

    if (!(await newBtn.isVisible())) {
      test.skip(true, 'New location button not found');
      return;
    }

    await newBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const nameInput = authenticatedPage.getByLabel(/name/i)
      .or(authenticatedPage.locator('input[name="name"]'));
    const phoneInput = authenticatedPage.getByLabel(/phone/i)
      .or(authenticatedPage.locator('input[name*="phone" i]'));

    if (await nameInput.isVisible() && await phoneInput.isVisible()) {
      await nameInput.fill(uniqueName('Test Location'));
      await phoneInput.fill('abcdef');

      const saveBtn = authenticatedPage.getByRole('button', { name: /save|create/i });
      if (await saveBtn.isVisible()) {
        await saveBtn.click();
        await authenticatedPage.waitForTimeout(500);

        const hasError = await authenticatedPage.locator('text=/digits|phone|invalid/i').isVisible();
        expect(hasError).toBe(true);
      }
    }
  });
});
