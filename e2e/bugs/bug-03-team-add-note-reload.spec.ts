import { test, expect, KNOWN_IDS, uniqueName, hasAuth } from '../fixtures/base';
test.describe('BUG-03: Add note in Team person form reloads the page', () => {
  test.skip(!hasAuth(), 'Requires authentication');

  test.fail(true, 'BUG-03: Known bug - Adding a note in Team person form reloads page and loses note');

  test('adding a team note should not reload the page', async ({ authenticatedPage }) => {
    await authenticatedPage.goto(`/projects/${KNOWN_IDS.project}/team`);
    await authenticatedPage.waitForLoadState('networkidle');

    const personCard = authenticatedPage.locator('[class*="card"]').first()
      .or(authenticatedPage.locator('[data-testid="person-card"]').first());

    if (!(await personCard.isVisible())) {
      test.skip(true, 'No person card found');
      return;
    }

    await personCard.click();
    await authenticatedPage.waitForTimeout(500);

    const teamNotesTab = authenticatedPage.locator('text=/team notes/i')
      .or(authenticatedPage.getByRole('tab', { name: /notes/i }));

    if (await teamNotesTab.isVisible()) {
      await teamNotesTab.click();
      await authenticatedPage.waitForTimeout(500);
    }

    const noteInput = authenticatedPage.locator('textarea')
      .or(authenticatedPage.getByRole('textbox'));

    if (await noteInput.isVisible()) {
      const testNote = uniqueName('Test Note');
      await noteInput.fill(testNote);

      const addNoteBtn = authenticatedPage.getByRole('button', { name: /add note/i });
      
      if (await addNoteBtn.isVisible()) {
        const initialUrl = authenticatedPage.url();
        
        authenticatedPage.on('dialog', dialog => dialog.dismiss());

        await addNoteBtn.click();
        await authenticatedPage.waitForTimeout(1000);

        const urlAfter = authenticatedPage.url();
        expect(urlAfter).toBe(initialUrl);

        const noteVisible = await authenticatedPage.locator(`text="${testNote}"`).isVisible();
        expect(noteVisible).toBe(true);
      }
    }
  });
});
