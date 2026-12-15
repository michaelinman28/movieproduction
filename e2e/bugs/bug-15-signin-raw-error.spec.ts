import { test, expect } from '../fixtures/base';

test.describe('BUG-15: Sign-in error shows raw backend message', () => {
  test.fail(true, 'BUG-15: Known cosmetic bug - Sign-in shows raw "Invalid login credentials" message');

  test('sign-in error should show user-friendly message', async ({ page }) => {
    await page.goto('/');

    await page.getByLabel('Email').fill('wrong@example.com');
    await page.getByLabel('Password').fill('wrongpassword123');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await page.waitForTimeout(3000);

    const pageText = await page.locator('body').textContent() || '';

    const hasRawMessage = /invalid login credentials/i.test(pageText);
    const hasFriendlyMessage = /email or password is incorrect|invalid email|wrong password/i.test(pageText);

    expect(hasRawMessage).toBe(false);
    expect(hasFriendlyMessage).toBe(true);
  });
});
