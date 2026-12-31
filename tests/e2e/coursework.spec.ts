import { test, expect } from '@playwright/test';

/**
 * Coursework: importing a Google Classroom JSON export adds assignments once.
 *   npm run build && npx playwright test tests/e2e/coursework.spec.ts --project=chromium --workers=1
 */
test.describe('coursework', () => {
  test.setTimeout(90_000);
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('studyhub_onboarding_complete', 'true'));
    await page.route(
      url => !/^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/|data:|blob:)/.test(url.href),
      r => r.abort(),
    );
  });

  test('classroom import adds assignments and skips repeats', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/#/coursework', { waitUntil: 'domcontentloaded' });
    const skip = page.getByRole('dialog', { name: 'Quick tips' }).getByRole('button', { name: 'Skip' });
    await skip.waitFor({ state: 'visible', timeout: 5000 }).then(() => skip.click()).catch(() => undefined);

    const payload = JSON.stringify({
      courses: [{ name: 'Chemistry', courseWork: [{ title: 'Stoichiometry set', dueDate: { year: 2030, month: 5, day: 4 } }, { title: 'Lab report', dueDate: { year: 2030, month: 5, day: 9 } }] }],
    });
    const file = { name: 'classroom.json', mimeType: 'application/json', buffer: Buffer.from(payload) };

    const input = page.locator('[data-classroom-file]');
    await expect(input).toBeAttached({ timeout: 30_000 });
    await input.setInputFiles(file);
    await expect(page.getByText('Stoichiometry set')).toBeVisible();
    await expect(page.getByText('Lab report')).toBeVisible();

    await page.locator('[data-classroom-file]').setInputFiles(file);
    await expect(page.locator('[data-toast-id]').getByText('already in your tracker')).toBeVisible();
    await expect(page.getByText('Stoichiometry set')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
