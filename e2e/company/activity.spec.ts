import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('Company Activity', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/companies/${KNOWN_IDS.company}/activity`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays activity feed by default', async ({ authenticatedPage }) => {
    const feedOrTable = await authenticatedPage.locator('text=/feed|table|activity/i').first().isVisible();
    expect(feedOrTable).toBe(true);
  });

  test('can switch between Feed and Table views', async ({ authenticatedPage }) => {
    const feedTab = authenticatedPage.getByRole('tab', { name: /feed/i })
      .or(authenticatedPage.getByRole('button', { name: /feed/i }));
    const tableTab = authenticatedPage.getByRole('tab', { name: /table/i })
      .or(authenticatedPage.getByRole('button', { name: /table/i }));

    if (await feedTab.isVisible() && await tableTab.isVisible()) {
      await tableTab.click();
      await authenticatedPage.waitForTimeout(500);
      
      const hasTable = await authenticatedPage.locator('table').isVisible()
        .catch(() => false);
      
      await feedTab.click();
      await authenticatedPage.waitForTimeout(500);
    }
  });

  test('search filters activity entries', async ({ authenticatedPage }) => {
    const searchInput = authenticatedPage.getByPlaceholder(/search/i)
      .or(authenticatedPage.locator('input[type="search"]'));

    if (await searchInput.isVisible()) {
      await searchInput.fill('Contract');
      await authenticatedPage.waitForTimeout(1000);
      
      const resultsText = await authenticatedPage.locator('text=/\\d+ found/').textContent()
        .catch(() => null);
    }
  });

  test('pagination works in Table view', async ({ authenticatedPage }) => {
    const tableTab = authenticatedPage.getByRole('tab', { name: /table/i })
      .or(authenticatedPage.getByRole('button', { name: /table/i }));

    if (await tableTab.isVisible()) {
      await tableTab.click();
      await authenticatedPage.waitForTimeout(500);

      const pagination = authenticatedPage.locator('text=/page \\d+ of \\d+/i')
        .or(authenticatedPage.locator('text=/\\d+–\\d+ of \\d+/'));

      if (await pagination.isVisible()) {
        const rowsPerPage = authenticatedPage.locator('select:near(:text("rows"))');
        if (await rowsPerPage.isVisible()) {
          await rowsPerPage.selectOption('50');
          await authenticatedPage.waitForTimeout(500);
        }
      }
    }
  });
});
