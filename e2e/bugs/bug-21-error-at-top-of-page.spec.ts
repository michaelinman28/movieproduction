import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('BUG-21: Server-side error shown at top of page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-21: Known cosmetic bug - Form error appears at top of page instead of near field');

  test('phone validation error should appear near the field', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/locations`);
    await authenticatedPage.waitForLoadState('networkidle');

    const newBtn = authenticatedPage.getByRole('button', { name: /new location/i })
      .or(authenticatedPage.getByRole('button', { name: /add location/i }));

    if (!(await newBtn.isVisible())) {
      test.skip(true, 'New location button not found');
      return;
    }

    await newBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const nameInput = authenticatedPage.getByLabel(/name/i);
    const phoneInput = authenticatedPage.getByLabel(/phone/i)
      .or(authenticatedPage.locator('input[name*="phone" i]'));

    if (await nameInput.isVisible() && await phoneInput.isVisible()) {
      await nameInput.fill(uniqueName('Error Position Test'));
      await phoneInput.fill('abcdef');

      const saveBtn = authenticatedPage.getByRole('button', { name: /save|create/i });
      await saveBtn.click();
      await authenticatedPage.waitForTimeout(500);

      const error = authenticatedPage.locator('text=/phone|digits/i');
      
      if (await error.isVisible()) {
        const phoneBox = await phoneInput.boundingBox();
        const errorBox = await error.boundingBox();

        if (phoneBox && errorBox) {
          const distance = Math.abs(errorBox.y - phoneBox.y);
          expect(distance).toBeLessThan(100);
        }
      }
    }
  });
});
