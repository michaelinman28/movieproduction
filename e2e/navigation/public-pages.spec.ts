import { test, expect } from '../fixtures/base';

test.describe('Public Pages (Unauthenticated)', () => {
  test('sign in page loads without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('Content Security Policy') && !text.includes('CORS')) {
          errors.push(text);
        }
      }
    });

    await page.goto('/');
    await expect(page.locator('h1')).toContainText('Sign in');
    expect(errors).toHaveLength(0);
  });

  test('help page is accessible without authentication', async ({ page }) => {
    await page.goto('/help');
    await expect(page.locator('h1')).toContainText(/help/i);
  });

  test('dark mode toggle works on sign in page', async ({ page }) => {
    await page.goto('/');
    
    const darkModeToggle = page.getByRole('button', { name: /dark|light|theme/i })
      .or(page.locator('[data-testid="dark-mode-toggle"]'))
      .or(page.locator('button:has-text("🌙")'))
      .or(page.locator('button:has-text("☀️")'));
    
    if (await darkModeToggle.isVisible()) {
      const initialTheme = await page.evaluate(() => 
        document.documentElement.classList.contains('dark') || 
        document.body.classList.contains('dark')
      );
      
      await darkModeToggle.click();
      
      const newTheme = await page.evaluate(() => 
        document.documentElement.classList.contains('dark') || 
        document.body.classList.contains('dark')
      );
      
      expect(newTheme).not.toBe(initialTheme);
    }
  });

  test('deep link to protected page redirects to sign in', async ({ page }) => {
    await page.goto('/projects/some-project-id');
    await expect(page.locator('h1')).toContainText('Sign in');
  });

  test('help articles load correctly', async ({ page }) => {
    await page.goto('/help');
    
    const articleLinks = page.locator('a[href*="/help/"]');
    const count = await articleLinks.count();
    
    if (count > 0) {
      await articleLinks.first().click();
      await expect(page.locator('h1, h2')).toBeVisible();
    }
  });
});

test.describe('Help Articles', () => {
  const helpPaths = [
    '/help/project/scenes',
    '/help/company/activity-log',
    '/help/project/tasks',
    '/help/project/team',
    '/help/project/journal',
    '/help/project/locations',
    '/help/project/characters',
    '/help/project/elements',
    '/help/project/shoot-days',
    '/help/project/call-sheet',
  ];

  for (const path of helpPaths) {
    test(`help article ${path} loads without errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', msg => {
        if (msg.type() === 'error') {
          const text = msg.text();
          if (!text.includes('Content Security Policy') && !text.includes('CORS')) {
            errors.push(text);
          }
        }
      });

      await page.goto(path);
      await page.waitForLoadState('networkidle');
      
      const hasContent = await page.locator('h1, h2, article, main').first().isVisible();
      expect(hasContent).toBe(true);
      expect(errors).toHaveLength(0);
    });
  }
});
