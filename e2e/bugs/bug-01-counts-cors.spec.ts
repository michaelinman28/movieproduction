import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('BUG-01: Project /counts CORS error', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-01: Known bug - /counts request fails with CORS error on every project page');

  test('project page should not have CORS errors on /counts endpoint', async ({ authenticatedPage }) => {
    const corsErrors: string[] = [];

    authenticatedPage.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('CORS') && msg.text().includes('/counts')) {
        corsErrors.push(msg.text());
      }
    });

    authenticatedPage.on('requestfailed', (request) => {
      if (request.url().includes('/counts')) {
        corsErrors.push(`Request failed: ${request.url()}`);
      }
    });

    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/tasks`);
    await authenticatedPage.waitForLoadState('networkidle');
    await authenticatedPage.waitForTimeout(2000);

    expect(corsErrors).toHaveLength(0);
  });
});
