import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * Anki .apkg round trip in a real browser: export a starter set from the library
 * (sql.js wasm loaded via the bundler URL), then re-import the downloaded file through
 * the Import dialog's File tab.
 *   npm run build && npx playwright test tests/e2e/anki.spec.ts --project=chromium
 */
test.describe('anki apkg', () => {
  test.setTimeout(120_000);
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('studyhub_onboarding_complete', 'true'));
    await page.route(
      url => !/^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/|data:|blob:)/.test(url.href),
      r => r.abort(),
    );
  });

  test('export then re-import a set', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto('/#/library', { waitUntil: 'domcontentloaded' });
    const card = page.locator('[data-set-id="starter_spanish"]').first();
    await expect(card).toBeVisible({ timeout: 40_000 });
    // The first-run tour may open over the page; dismiss it.
    const skip = page.getByRole("dialog", { name: "Quick tips" }).getByRole("button", { name: "Skip" });
    if (await skip.isVisible().catch(() => false)) await skip.click();
    await expect(page.locator("[data-dialog]")).toHaveCount(0);
    await card.locator('[data-action="export"]').click();

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: /Anki \(\.apkg\)/ }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.apkg$/);
    const path = await download.path();
    const bytes = await readFile(path);
    expect(bytes.length).toBeGreaterThan(1000);
    // .apkg is a ZIP
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');

    // Re-import through the dialog.
    await page.getByRole('button', { name: /^Import$/ }).first().click();
    await page.getByRole('tab', { name: /File/ }).click();
    await page.locator('#file-input').setInputFiles({ name: download.suggestedFilename(), mimeType: "application/octet-stream", buffer: bytes });
    const commit = page.locator('[data-commit]');
    await expect(commit).toBeEnabled({ timeout: 60_000 });
    await commit.click();
    await expect(page.locator('[data-dialog]')).toHaveCount(0, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });
});
