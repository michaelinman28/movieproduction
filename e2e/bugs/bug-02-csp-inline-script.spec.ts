import { test, expect } from '../fixtures/base';

test.describe('BUG-02: Inline-script CSP error', () => {
  test.fail(true, 'BUG-02: Known bug - Inline script CSP error on every page load');

  test('page should not have CSP errors for inline scripts', async ({ page }) => {
    const cspErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('Content Security Policy')) {
        cspErrors.push(msg.text());
      }
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    expect(cspErrors).toHaveLength(0);
  });
});
