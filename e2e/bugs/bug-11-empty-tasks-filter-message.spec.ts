import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-11: Empty Tasks table shows filter message', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-11: Known bug - Empty tasks shows "No tasks match these filters" when no tasks exist');

  test('empty tasks should not show filter message when no tasks exist', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/tasks`);
    await authenticatedPage.waitForLoadState('networkidle');

    const hasNoTasksYet = await authenticatedPage.locator('text=/no tasks yet/i').isVisible();

    if (hasNoTasksYet) {
      const hasFilterMessage = await authenticatedPage.locator('text=/no tasks match these filters/i').isVisible();
      expect(hasFilterMessage).toBe(false);
    }
  });
});
