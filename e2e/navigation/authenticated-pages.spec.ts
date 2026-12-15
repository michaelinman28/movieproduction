import { test, expect, KNOWN_IDS, hasAuth } from '../fixtures/base';
test.describe('Authenticated Navigation', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/');
  });

  test('home page (projects list) loads', async ({ authenticatedPage }) => {
    await expect(authenticatedPage.locator('header')).toBeVisible();
    const hasProjectsOrNewButton = 
      await authenticatedPage.locator('text=Projects').isVisible() ||
      await authenticatedPage.getByRole('button', { name: /new/i }).isVisible();
    expect(hasProjectsOrNewButton).toBe(true);
  });

  test('can sign out', async ({ authenticatedPage }) => {
    const signOutBtn = authenticatedPage.getByRole('button', { name: /sign out/i });
    await expect(signOutBtn).toBeVisible();
  });
});

test.describe('Company Pages', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  const companyPaths = [
    { path: `/companies/${KNOWN_IDS.company}/`, name: 'Company overview' },
    { path: `/companies/${KNOWN_IDS.company}/roles`, name: 'Company roles' },
    { path: `/companies/${KNOWN_IDS.company}/task-settings`, name: 'Task settings' },
    { path: `/companies/${KNOWN_IDS.company}/activity`, name: 'Company activity' },
    { path: `/companies/${KNOWN_IDS.company}/activity/setup`, name: 'Activity setup' },
  ];

  for (const { path: pagePath, name } of companyPaths) {
    test(`${name} page loads`, async ({ authenticatedPage }) => {
      const errors: string[] = [];
      authenticatedPage.on('console', msg => {
        if (msg.type() === 'error') {
          const text = msg.text();
          if (!text.includes('Content Security Policy') && !text.includes('CORS')) {
            errors.push(text);
          }
        }
      });

      await authenticatedPage.goto(pagePath);
      await authenticatedPage.waitForLoadState('networkidle');
      
      const notAccessDenied = await authenticatedPage.locator('text=Not found').isHidden()
        .catch(() => true);
      
      expect(notAccessDenied).toBe(true);
      expect(errors).toHaveLength(0);
    });
  }
});

test.describe('Project Pages', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  const projectPaths = [
    { path: `/projects/${KNOWN_IDS.project}/`, name: 'Project overview' },
    { path: `/projects/${KNOWN_IDS.project}/tasks`, name: 'Tasks' },
    { path: `/projects/${KNOWN_IDS.project}/team`, name: 'Team' },
    { path: `/projects/${KNOWN_IDS.project}/team/setup`, name: 'Team setup' },
    { path: `/projects/${KNOWN_IDS.project}/journal`, name: 'Journal' },
    { path: `/projects/${KNOWN_IDS.project}/notes`, name: 'Notes' },
    { path: `/projects/${KNOWN_IDS.project}/activity`, name: 'Project activity' },
    { path: `/projects/${KNOWN_IDS.project}/activity/setup`, name: 'Activity setup' },
    { path: `/projects/${KNOWN_IDS.project}/scenes`, name: 'Scenes' },
    { path: `/projects/${KNOWN_IDS.project}/characters`, name: 'Characters' },
    { path: `/projects/${KNOWN_IDS.project}/elements`, name: 'Elements' },
    { path: `/projects/${KNOWN_IDS.project}/stripboard`, name: 'Stripboard' },
    { path: `/projects/${KNOWN_IDS.project}/shoot-days`, name: 'Shoot days' },
    { path: `/projects/${KNOWN_IDS.project}/call-sheet`, name: 'Call sheet' },
    { path: `/projects/${KNOWN_IDS.project}/locations`, name: 'Locations' },
  ];

  for (const { path: pagePath, name } of projectPaths) {
    test(`${name} page loads without unexpected errors`, async ({ authenticatedPage }) => {
      const unexpectedErrors: string[] = [];
      authenticatedPage.on('console', msg => {
        if (msg.type() === 'error') {
          const text = msg.text();
          if (!text.includes('Content Security Policy') && !text.includes('CORS') && !text.includes('/counts')) {
            unexpectedErrors.push(text);
          }
        }
      });

      await authenticatedPage.goto(pagePath);
      await authenticatedPage.waitForLoadState('networkidle');
      
      const hasHeader = await authenticatedPage.locator('header').isVisible();
      expect(hasHeader).toBe(true);
      expect(unexpectedErrors).toHaveLength(0);
    });
  }
});

test.describe('Other Authenticated Pages', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test('alerts page loads', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/alerts');
    await authenticatedPage.waitForLoadState('networkidle');
    await expect(authenticatedPage.locator('header')).toBeVisible();
  });

  test('profile page loads', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/profile');
    await authenticatedPage.waitForLoadState('networkidle');
    await expect(authenticatedPage.locator('header')).toBeVisible();
  });
});

test.describe('Access Control', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test('accessing another company shows not found message', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/companies/00000000-0000-0000-0000-000000000000/');
    await authenticatedPage.waitForLoadState('networkidle');
    
    const hasNotFound = await authenticatedPage.locator('text=/not found|access/i').isVisible();
    expect(hasNotFound).toBe(true);
  });

  test('accessing another project shows not found message', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/projects/00000000-0000-0000-0000-000000000000/');
    await authenticatedPage.waitForLoadState('networkidle');
    
    const hasNotFound = await authenticatedPage.locator('text=/not found|access/i').isVisible();
    expect(hasNotFound).toBe(true);
  });
});
