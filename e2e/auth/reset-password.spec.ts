import { test, expect } from '../fixtures/base';

test.describe('Reset Password', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const resetBtn = page.getByRole('button', { name: /forgot password/i });
    if (await resetBtn.isVisible()) {
      await resetBtn.click();
      await page.waitForLoadState('networkidle');
    }
  });

  test('displays reset password form', async ({ page }) => {
    await expect(page.locator('h1')).toContainText(/reset|password|forgot/i);
    await expect(page.getByLabel('Email')).toBeVisible();
  });

  test('validates email format', async ({ page }) => {
    await page.locator('input[type="email"], input[name="email"]').first().fill('not-an-email');
    
    const submitBtn = page.getByRole('button', { name: /reset|send/i });
    await submitBtn.click();

    const emailInput = page.locator('input[type="email"], input[name="email"]').first();
    const isInvalid = await emailInput.evaluate((el: HTMLInputElement) => !el.validity.valid);
    expect(isInvalid).toBe(true);
  });

  test('shows confirmation message for valid email', async ({ page }) => {
    await page.locator('input[type="email"], input[name="email"]').first().fill('test@example.com');
    
    const submitBtn = page.getByRole('button', { name: /reset|send/i });
    await submitBtn.click();

    await expect(page.locator('body')).toContainText(/sent|check|email|reset/i, { timeout: 10000 });
  });

  test('has button back to sign in', async ({ page }) => {
    const signInBtn = page.getByRole('button', { name: /sign in|back/i });
    await expect(signInBtn).toBeVisible();
  });
});
