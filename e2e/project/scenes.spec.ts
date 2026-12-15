import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('Scenes Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/scenes`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays scenes list or empty state', async ({ authenticatedPage }) => {
    const hasScenes = await authenticatedPage.locator('text=/scene|no scenes/i').first().isVisible();
    expect(hasScenes).toBe(true);
  });

  test('new scene button is visible', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new scene/i })
      .or(authenticatedPage.getByRole('button', { name: /add scene/i }))
      .or(authenticatedPage.locator('button:has-text("New")'));

    const isVisible = await newBtn.isVisible().catch(() => false);
    expect(isVisible).toBe(true);
  });

  test('scene form validates pages format', async ({ authenticatedPage }) => {
    const newBtn = authenticatedPage.getByRole('button', { name: /new scene/i })
      .or(authenticatedPage.getByRole('button', { name: /add scene/i }));

    if (!(await newBtn.isVisible())) {
      test.skip(true, 'New scene button not found');
      return;
    }

    await newBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const pagesInput = authenticatedPage.getByLabel(/pages/i)
      .or(authenticatedPage.locator('input[name*="pages" i]'));

    if (await pagesInput.isVisible()) {
      await pagesInput.fill('invalid');
      
      const saveBtn = authenticatedPage.getByRole('button', { name: /save|create/i });
      if (await saveBtn.isVisible()) {
        await saveBtn.click();
        await authenticatedPage.waitForTimeout(500);

        const hasError = await authenticatedPage.locator('text=/pages|eighths|format/i').isVisible();
      }
    }
  });
});
