import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('Team Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/team`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays team members or add button', async ({ authenticatedPage }) => {
    const hasTeamContent = 
      await authenticatedPage.locator('text=/team|people|member/i').first().isVisible() ||
      await authenticatedPage.getByRole('button', { name: /add/i }).isVisible();
    expect(hasTeamContent).toBe(true);
  });

  test('add people button is visible', async ({ authenticatedPage }) => {
    const addBtn = authenticatedPage.getByRole('button', { name: /add people/i })
      .or(authenticatedPage.getByRole('button', { name: /add member/i }))
      .or(authenticatedPage.locator('button:has-text("Add")'));

    const isVisible = await addBtn.isVisible().catch(() => false);
    expect(isVisible).toBe(true);
  });

  test('team setup page is accessible', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/team/setup`);
    await authenticatedPage.waitForLoadState('networkidle');

    const hasSetup = await authenticatedPage.locator('header').isVisible();
    expect(hasSetup).toBe(true);
  });
});
