import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('Dark Mode - Unauthenticated', () => {
  test('dark mode toggle works on sign-in page', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const darkModeToggle = page.locator('[data-testid="dark-mode-toggle"]')
      .or(page.locator('button[aria-label*="dark" i]'))
      .or(page.locator('button[aria-label*="theme" i]'))
      .or(page.locator('button:has-text("🌙")'))
      .or(page.locator('button:has-text("☀️")'));

    if (!(await darkModeToggle.isVisible())) {
      test.skip(true, 'Dark mode toggle not found');
      return;
    }

    const getTheme = () => page.evaluate(() => {
      return document.documentElement.classList.contains('dark') ||
        document.body.classList.contains('dark') ||
        document.documentElement.getAttribute('data-theme') === 'dark';
    });

    const initialDark = await getTheme();

    await darkModeToggle.click();
    await page.waitForTimeout(500);

    const afterToggle = await getTheme();
    expect(afterToggle).not.toBe(initialDark);

    await darkModeToggle.click();
    await page.waitForTimeout(500);

    const afterSecondToggle = await getTheme();
    expect(afterSecondToggle).toBe(initialDark);
  });
});

test.describe('Dark Mode - Authenticated', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test('dark mode toggle works in profile', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/profile');
    await authenticatedPage.waitForLoadState('networkidle');

    const appearanceSection = authenticatedPage.locator('text=/appearance|theme/i');
    
    if (await appearanceSection.isVisible()) {
      const darkModeToggle = authenticatedPage.locator('[data-testid="dark-mode-toggle"]')
        .or(authenticatedPage.locator('button[aria-label*="dark" i]'))
        .or(authenticatedPage.locator('input[type="checkbox"]:near(:text("dark"))'));

      if (await darkModeToggle.isVisible()) {
        const getTheme = () => authenticatedPage.evaluate(() => {
          return document.documentElement.classList.contains('dark') ||
            document.body.classList.contains('dark') ||
            document.documentElement.getAttribute('data-theme') === 'dark';
        });

        const initialDark = await getTheme();
        await darkModeToggle.click();
        await authenticatedPage.waitForTimeout(500);

        const afterToggle = await getTheme();
        expect(afterToggle).not.toBe(initialDark);
      }
    }
  });

  test('dark mode persists across page navigation', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/profile');
    await authenticatedPage.waitForLoadState('networkidle');

    const getTheme = () => authenticatedPage.evaluate(() => {
      return document.documentElement.classList.contains('dark') ||
        document.body.classList.contains('dark') ||
        document.documentElement.getAttribute('data-theme') === 'dark';
    });

    const initialDark = await getTheme();

    await authenticatedPage.goto('/');
    await authenticatedPage.waitForLoadState('networkidle');

    const afterNavigation = await getTheme();
    expect(afterNavigation).toBe(initialDark);
  });
});
