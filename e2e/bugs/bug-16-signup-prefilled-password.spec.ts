import { test, expect } from '../fixtures/base';

test.describe('BUG-16: Sign-up password pre-filled from sign-in', () => {
  test.fail(true, 'BUG-16: Known cosmetic bug - Sign-up password field pre-filled with sign-in password');

  test('sign-up form should not have pre-filled password from sign-in', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    await page.locator('input[type="email"], input[name="email"]').first().fill('test@example.com');
    await page.locator('input[type="password"]').first().fill('mySecretPassword123');

    const createBtn = page.getByRole('button', { name: /create an account/i });
    if (await createBtn.isVisible()) {
      await createBtn.click();
      await page.waitForTimeout(500);

      const passwordInput = page.locator('input[type="password"]').first();
      const passwordValue = await passwordInput.inputValue();

      expect(passwordValue).toBe('');
    }
  });
});
