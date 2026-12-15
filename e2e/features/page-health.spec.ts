import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
interface PageError {
  url: string;
  errors: string[];
  failedRequests: string[];
}

async function checkPage(page: import('@playwright/test').Page, url: string): Promise<PageError> {
  const errors: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!text.includes('Content Security Policy') && !text.includes('CORS') && !text.includes('/counts')) {
        errors.push(text);
      }
    }
  });

  page.on('response', (response) => {
    if (response.status() >= 400 && !response.url().includes('/counts')) {
      failedRequests.push(`${response.status()} ${response.url()}`);
    }
  });

  await page.goto(url);
  await page.waitForLoadState('networkidle');

  return { url, errors, failedRequests };
}

test.describe('Page Health - Public Pages', () => {
  const publicPages = [
    '/',
    '/help',
  ];

  for (const pagePath of publicPages) {
    test(`${pagePath} loads without unexpected errors`, async ({ page }) => {
      const result = await checkPage(page, pagePath);
      expect(result.errors).toHaveLength(0);
      expect(result.failedRequests).toHaveLength(0);
    });
  }
});

test.describe('Page Health - Authenticated Pages', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  const authenticatedPages = [
    '/',
    '/alerts',
    '/profile',
    `/companies/${KNOWN_IDS.company}/`,
    `/companies/${KNOWN_IDS.company}/activity`,
    `/companies/${KNOWN_IDS.company}/roles`,
    `/projects/${KNOWN_IDS.project}/`,
    `/projects/${KNOWN_IDS.project}/tasks`,
    `/projects/${KNOWN_IDS.project}/team`,
    `/projects/${KNOWN_IDS.project}/scenes`,
    `/projects/${KNOWN_IDS.project}/locations`,
    `/projects/${KNOWN_IDS.project}/characters`,
    `/projects/${KNOWN_IDS.project}/elements`,
    `/projects/${KNOWN_IDS.project}/shoot-days`,
    `/projects/${KNOWN_IDS.project}/journal`,
  ];

  for (const pagePath of authenticatedPages) {
    test(`${pagePath} loads without unexpected errors`, async ({ authenticatedPage }) => {
      const result = await checkPage(authenticatedPage, pagePath);
      expect(result.errors).toHaveLength(0);
      expect(result.failedRequests).toHaveLength(0);
    });
  }
});
