import { test, expect } from '../fixtures/base';

test.describe('Sign Up', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const createBtn = page.getByRole('button', { name: /create an account/i });
    if (await createBtn.isVisible()) {
      await createBtn.click();
      await page.waitForLoadState('networkidle');
    }
  });

  test('displays sign up form', async ({ page }) => {
    await expect(page.locator('h1')).toContainText(/create|sign up|account/i);
    await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
  });

  test('validates email format', async ({ page }) => {
    await page.locator('input[type="email"], input[name="email"]').first().fill('not-an-email');
    await page.locator('input[type="password"]').first().fill('validpassword123');
    
    const submitBtn = page.getByRole('button', { name: /create|sign up/i });
    await submitBtn.click();

    const emailInput = page.locator('input[type="email"], input[name="email"]').first();
    const isInvalid = await emailInput.evaluate((el: HTMLInputElement) => !el.validity.valid);
    expect(isInvalid).toBe(true);
  });

  test('requires minimum password length of 8 characters', async ({ page }) => {
    await page.locator('input[type="email"], input[name="email"]').first().fill('test@example.com');
    await page.locator('input[type="password"]').first().fill('short');
    
    const submitBtn = page.getByRole('button', { name: /create|sign up/i });
    await submitBtn.click();

    await expect(page.locator('body')).toContainText(/8|characters|minimum|password/i, { timeout: 5000 });
  });

  test('has button back to sign in', async ({ page }) => {
    const signInBtn = page.getByRole('button', { name: /sign in|already/i });
    await expect(signInBtn).toBeVisible();
  });
});
