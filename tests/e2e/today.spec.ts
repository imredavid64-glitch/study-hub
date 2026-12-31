import { test, expect } from '@playwright/test';

/**
 * Today tab in a real browser: the ported panels mount (queue, mission, achievements),
 * the warmup sticky board opens, and the "?" shortcuts dialog opens and closes.
 *   npm run build && npx playwright test tests/e2e/today.spec.ts --project=chromium
 */
test.describe('today', () => {
  test.setTimeout(90_000);
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('studyhub_onboarding_complete', 'true'));
    await page.route(
      url => !/^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/|data:|blob:)/.test(url.href),
      r => r.abort(),
    );
  });

  test('panels render and the help dialog works', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto('/#/today', { waitUntil: 'domcontentloaded' });
    const skip = page.getByRole('dialog', { name: 'Quick tips' }).getByRole('button', { name: 'Skip' });
    await skip.waitFor({ state: 'visible', timeout: 5000 }).then(() => skip.click()).catch(() => undefined);

    await expect(page.locator('#queue-mount')).not.toBeEmpty({ timeout: 30_000 });
    await expect(page.locator('#mission-mount')).not.toBeEmpty();
    await expect(page.locator('#achievements-mount')).toContainText(/Earned|Locked/, { timeout: 30_000 });

    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('?');
    await expect(page.locator('[data-dialog]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-dialog]')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('legacy v1 sticky notes are imported once into the warmup board', async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.getItem('seeded-legacy')) return;
      localStorage.setItem('seeded-legacy', '1');
      localStorage.setItem('studyhub_settings', JSON.stringify({
        stickyNotes: [{ id: 'old1', text: 'remember the mitochondria', createdAt: '2024-03-01T10:00:00.000Z' }],
      }));
    });
    await page.goto('/#/warmup', { waitUntil: 'domcontentloaded' });
    const skip = page.getByRole('dialog', { name: 'Quick tips' }).getByRole('button', { name: 'Skip' });
    await skip.waitFor({ state: 'visible', timeout: 5000 }).then(() => skip.click()).catch(() => undefined);
    await page.getByRole('tab', { name: /Study Room/ }).click();
    const note = page.locator('[data-note="old1"] textarea');
    await expect(note).toHaveValue('remember the mitochondria', { timeout: 30_000 });

    // Reload: the flag stops a second import, so the note must not be duplicated.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('tab', { name: /Study Room/ }).click();
    await expect(page.locator('[data-note="old1"]')).toHaveCount(1, { timeout: 30_000 });
    await expect(page.locator('[data-note]')).toHaveCount(1);
  });
});
