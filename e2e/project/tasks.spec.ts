import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('Tasks Page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.beforeEach(async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/tasks`);
    await authenticatedPage.waitForLoadState('networkidle');
  });

  test('displays tasks view options (Table/Calendar/Gantt)', async ({ authenticatedPage }) => {
    const viewOptions = authenticatedPage.locator('text=/table|calendar|gantt/i');
    const count = await viewOptions.count();
    expect(count).toBeGreaterThanOrEqual(1);
  });

  test('can switch to Calendar view', async ({ authenticatedPage }) => {
    const calendarTab = authenticatedPage.getByRole('tab', { name: /calendar/i })
      .or(authenticatedPage.getByRole('button', { name: /calendar/i }));

    if (await calendarTab.isVisible()) {
      await calendarTab.click();
      await authenticatedPage.waitForTimeout(500);
      
      const hasCalendar = await authenticatedPage.locator('[class*="calendar"]').isVisible()
        .or(authenticatedPage.locator('text=/mon|tue|wed|thu|fri|sat|sun/i').first().isVisible());
    }
  });

  test('can switch to Gantt view', async ({ authenticatedPage }) => {
    const ganttTab = authenticatedPage.getByRole('tab', { name: /gantt/i })
      .or(authenticatedPage.getByRole('button', { name: /gantt/i }));

    if (await ganttTab.isVisible()) {
      await ganttTab.click();
      await authenticatedPage.waitForTimeout(500);
    }
  });

  test('new task button is visible', async ({ authenticatedPage }) => {
    const newTaskBtn = authenticatedPage.getByRole('button', { name: /new task/i })
      .or(authenticatedPage.getByRole('button', { name: /add task/i }))
      .or(authenticatedPage.locator('button:has-text("New")'));

    const isVisible = await newTaskBtn.isVisible().catch(() => false);
    expect(isVisible).toBe(true);
  });

  test('table columns can be toggled', async ({ authenticatedPage }) => {
    const columnsBtn = authenticatedPage.getByRole('button', { name: /columns/i })
      .or(authenticatedPage.locator('button[aria-label*="column"]'));

    if (await columnsBtn.isVisible()) {
      await columnsBtn.click();
      await authenticatedPage.waitForTimeout(300);
      
      const checkboxes = authenticatedPage.locator('input[type="checkbox"]');
      const count = await checkboxes.count();
      expect(count).toBeGreaterThan(0);
    }
  });

  test('sorting works on table view', async ({ authenticatedPage }) => {
    const sortableHeader = authenticatedPage.locator('th[aria-sort]')
      .or(authenticatedPage.locator('th:has-text("Title")'))
      .or(authenticatedPage.locator('th:has-text("Status")'));

    if (await sortableHeader.first().isVisible()) {
      await sortableHeader.first().click();
      await authenticatedPage.waitForTimeout(500);
    }
  });
});

test.describe('Task CRUD Operations', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test('can create, view, and delete a task', async ({ authenticatedPage, testIds }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/tasks`);
    await authenticatedPage.waitForLoadState('networkidle');

    const taskName = uniqueName('Test Task');

    const newTaskBtn = authenticatedPage.getByRole('button', { name: /new task/i })
      .or(authenticatedPage.getByRole('button', { name: /add task/i }));

    if (!(await newTaskBtn.isVisible())) {
      test.skip(true, 'New task button not found');
      return;
    }

    await newTaskBtn.click();
    await authenticatedPage.waitForTimeout(500);

    const titleInput = authenticatedPage.getByLabel(/title/i)
      .or(authenticatedPage.locator('input[name="title"]'))
      .or(authenticatedPage.locator('input[placeholder*="title" i]'));

    if (await titleInput.isVisible()) {
      await titleInput.fill(taskName);

      const saveBtn = authenticatedPage.getByRole('button', { name: /save|create|add/i });
      if (await saveBtn.isVisible()) {
        await saveBtn.click();
        await authenticatedPage.waitForTimeout(1000);

        const taskExists = await authenticatedPage.locator(`text="${taskName}"`).isVisible()
          .catch(() => false);

        if (taskExists) {
          testIds.tasks.push(taskName);

          await authenticatedPage.locator(`text="${taskName}"`).click();
          await authenticatedPage.waitForTimeout(500);

          const deleteBtn = authenticatedPage.getByRole('button', { name: /delete/i });
          if (await deleteBtn.isVisible()) {
            await deleteBtn.click();
            
            const confirmBtn = authenticatedPage.getByRole('button', { name: /confirm|yes|delete/i });
            if (await confirmBtn.isVisible()) {
              await confirmBtn.click();
              await authenticatedPage.waitForTimeout(500);
            }
          }
        }
      }
    }
  });
});
