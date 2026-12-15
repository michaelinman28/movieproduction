import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('BUG-14: Edit project dialog auto-opens after create', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-14: Known cosmetic bug - Edit dialog opens automatically after creating project');

  test('edit dialog should not auto-open or should explain why', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/');
    await authenticatedPage.waitForLoadState('networkidle');

    const newProjectBtn = authenticatedPage.getByRole('button', { name: /new project/i })
      .or(authenticatedPage.getByRole('button', { name: /create project/i }));

    if (!(await newProjectBtn.isVisible())) {
      test.skip(true, 'New project button not found');
      return;
    }

    await newProjectBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const projectName = uniqueName('Auto Open Test');
    const nameInput = authenticatedPage.getByLabel(/name/i)
      .or(authenticatedPage.locator('input[name="name"]'));

    if (await nameInput.isVisible()) {
      await nameInput.fill(projectName);

      const createBtn = authenticatedPage.getByRole('button', { name: /create|save/i });
      await createBtn.click();
      await authenticatedPage.waitForTimeout(2000);

      const editDialog = authenticatedPage.locator('[role="dialog"]')
        .or(authenticatedPage.locator('[class*="modal"]'));

      if (await editDialog.isVisible()) {
        const hasExplanation = await editDialog.locator('text=/configure|setup|next step/i').isVisible();
        expect(hasExplanation).toBe(true);
      }
    }
  });
});
