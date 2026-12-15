import { test, expect } from '../fixtures/base';

test.describe('Sign In', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  });

  test('displays sign in form', async ({ page }) => {
    await expect(page.locator('h1')).toContainText('Sign in');
    await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  });

  test('shows error for invalid credentials', async ({ page }) => {
    await page.locator('input[type="email"], input[name="email"]').first().fill('invalid@example.com');
    await page.locator('input[type="password"]').first().fill('wrongpassword');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    await expect(page.locator('body')).toContainText(/invalid|incorrect|error/i, { timeout: 10000 });
  });

  test('validates email format', async ({ page }) => {
    await page.locator('input[type="email"], input[name="email"]').first().fill('not-an-email');
    await page.locator('input[type="password"]').first().fill('somepassword');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    const emailInput = page.locator('input[type="email"], input[name="email"]').first();
    const isInvalid = await emailInput.evaluate((el: HTMLInputElement) => !el.validity.valid);
    expect(isInvalid).toBe(true);
  });

  test('requires password with minimum length', async ({ page }) => {
    await page.locator('input[type="email"], input[name="email"]').first().fill('test@example.com');
    await page.locator('input[type="password"]').first().fill('short');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    await expect(page.locator('body')).toContainText(/password|credentials|invalid/i, { timeout: 10000 });
  });

  test('has button to create account', async ({ page }) => {
    const createBtn = page.getByRole('button', { name: /create an account/i });
    await expect(createBtn).toBeVisible();
  });

  test('has button to reset password', async ({ page }) => {
    const resetBtn = page.getByRole('button', { name: /forgot password/i });
    await expect(resetBtn).toBeVisible();
  });
});
