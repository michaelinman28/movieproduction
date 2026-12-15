import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('BUG-17: Negative numbers accepted without message', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-17: Known bug - Negative numbers accepted silently for Cast number and Quantity');

  test('character cast number should reject negative values with message', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/characters`);
    await authenticatedPage.waitForLoadState('networkidle');

    const newBtn = authenticatedPage.getByRole('button', { name: /new character/i })
      .or(authenticatedPage.getByRole('button', { name: /add character/i }));

    if (!(await newBtn.isVisible())) {
      test.skip(true, 'New character button not found');
      return;
    }

    await newBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const nameInput = authenticatedPage.getByLabel(/name/i);
    const castInput = authenticatedPage.getByLabel(/cast/i)
      .or(authenticatedPage.locator('input[name*="cast" i]'));

    if (await nameInput.isVisible() && await castInput.isVisible()) {
      await nameInput.fill(uniqueName('Negative Test'));
      await castInput.fill('-5');

      const saveBtn = authenticatedPage.getByRole('button', { name: /save|create/i });
      await saveBtn.click();
      await authenticatedPage.waitForTimeout(500);

      const hasError = await authenticatedPage.locator('text=/positive|greater|minimum|1 or more/i').isVisible();
      expect(hasError).toBe(true);
    }
  });

  test('element quantity should reject negative values with message', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/elements`);
    await authenticatedPage.waitForLoadState('networkidle');

    const newBtn = authenticatedPage.getByRole('button', { name: /new element/i })
      .or(authenticatedPage.getByRole('button', { name: /add element/i }));

    if (!(await newBtn.isVisible())) {
      test.skip(true, 'New element button not found');
      return;
    }

    await newBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const nameInput = authenticatedPage.getByLabel(/name/i);
    const qtyInput = authenticatedPage.getByLabel(/quantity/i)
      .or(authenticatedPage.locator('input[name*="quantity" i]'));

    if (await nameInput.isVisible() && await qtyInput.isVisible()) {
      await nameInput.fill(uniqueName('Negative Qty Test'));
      await qtyInput.fill('-3');

      const saveBtn = authenticatedPage.getByRole('button', { name: /save|create/i });
      await saveBtn.click();
      await authenticatedPage.waitForTimeout(500);

      const hasError = await authenticatedPage.locator('text=/positive|greater|minimum|1 or more/i').isVisible();
      expect(hasError).toBe(true);
    }
  });
});
