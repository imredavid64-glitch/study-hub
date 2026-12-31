import { test, expect, type Page } from '@playwright/test';

/**
 * Route smoke test: visits every top-level route (the TABS list in
 * src/core/config.ts) at desktop and phone widths and fails if the page shows
 * an error: the "This section failed to load" fallback, "[object HTML...]" or
 * "undefined"/"NaN" leaking into the UI, an uncaught exception, a console
 * error, or horizontal overflow on a phone.
 *
 * Run (chromium only; the test sets its own viewports):
 *   npx playwright test tests/e2e/routes.spec.ts --project=chromium
 *     -> playwright.config.ts starts `vite preview` on :4173 (run `npm run build` first).
 * Or against an already running server (dev or preview):
 *   E2E_BASE_URL=http://localhost:5231 npx playwright test tests/e2e/routes.spec.ts --project=chromium
 * Prefer a built/preview server: a dev server hot-reloads whenever someone edits src/.
 * Note the server must listen on "localhost" (the default); 127.0.0.1 may not be bound.
 */

const ROUTES = [
  'today', 'plan', 'learn', 'library', 'mastery', 'arcade', 'path', 'code', 'lab',
  'video', 'speak', 'notes', 'notebooks', 'workspace', 'analytics', 'ai-lab',
  'social', 'groups', 'export', 'settings', 'coursework', 'warmup', 'qbank', 'coach',
] as const;

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const;

/** Text that means a feature rendered garbage. Matched against the app shell <main> innerText. */
const BAD_TEXT = /failed to load|\[object \w*HTML|\bundefined\b|\bNaN\b/i;

/**
 * Console/network noise that is not an app bug. Each entry is documented.
 */
const IGNORED_CONSOLE: Array<{ re: RegExp; why: string }> = [
  // The dev/preview server has no backend: /api/* calls (proxied to :3210 by vite) fail.
  { re: /Failed to load resource.*(\/api\/|50\d|404|ERR_)/i, why: 'resource fetch failed: no backend, offline CDN, or missing optional asset' },
  { re: /\/api\//, why: 'API call to the absent backend' },
  // External fonts / CDNs / YouTube / model downloads are not reachable or not wanted in CI.
  { re: /fonts\.(googleapis|gstatic)\.com|cdn\.|youtube|ytimg|huggingface/i, why: 'third-party network resource' },
  // Service worker registration can fail against a dev server.
  { re: /ServiceWorker|service worker|sw\.js/i, why: 'service worker registration in dev mode' },
];

function isIgnored(text: string): boolean {
  return IGNORED_CONSOLE.some(i => i.re.test(text));
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = `${msg.text()} ${msg.location().url ?? ''}`;
    if (!isIgnored(text)) errors.push(`console.error: ${msg.text()} (${msg.location().url})`);
  });
  return errors;
}

async function settle(page: Page): Promise<void> {
  const main = page.locator('main[role="main"]');
  // Wait for the lazily-loaded feature to replace the (empty) container.
  await expect(main.locator('> *').first()).toBeAttached({ timeout: 40_000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  // Let async renders (IndexedDB reads, charts) finish.
  await page.waitForTimeout(500);
}

/** The first-run Quick tips dialog can sit on top of the page; skip it if it shows up. */
async function dismissTips(page: Page): Promise<void> {
  const skip = page.getByRole('dialog', { name: 'Quick tips' }).getByRole('button', { name: 'Skip' });
  try {
    await skip.waitFor({ state: 'visible', timeout: 3000 });
    await skip.click();
  } catch {
    // no dialog
  }
}

async function expectHealthy(page: Page, errors: string[], opts: { phone: boolean }): Promise<void> {
  const text = await page.locator('main[role="main"]').innerText();
  expect(text.trim().length, 'main content should not be empty').toBeGreaterThan(0);
  const match = text.match(BAD_TEXT);
  expect(match ? `found "${match[0]}" near: ${text.slice(Math.max(0, match.index! - 60), match.index! + 60)}` : null).toBeNull();
  expect(errors, 'no uncaught errors or console errors').toEqual([]);
  if (opts.phone) {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, 'no horizontal overflow at 390px').toBeLessThanOrEqual(clientWidth);
  }
}

test.describe('route smoke', () => {
  // Loopback connections on a busy Windows box occasionally stall for 10-20s (seen in
  // practice: index.html boots fine but chunk requests/'load' arrive late, leaving <main>
  // empty). That is environmental, so allow generous timeouts and one-two retries. A real
  // bug (error text, exception, overflow) fails deterministically on every attempt.
  test.setTimeout(90_000);
  test.describe.configure({ retries: 2 });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('studyhub_onboarding_complete', 'true'));
    // Hermetic: never touch the real internet (Google Fonts, CDNs, YouTube...). Besides
    // being flaky, a slow third-party stylesheet delays the window 'load' event.
    await page.route(
      url => !/^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/|data:|blob:)/.test(url.href),
      r => r.abort(),
    );
  });

  for (const vp of VIEWPORTS) {
    for (const route of ROUTES) {
      test(`${route} @ ${vp.name}`, async ({ page }) => {
        const errors = collectErrors(page);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/#/${route}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await settle(page);
        await expect(page.locator('#page-title')).toBeVisible();
        await expectHealthy(page, errors, { phone: vp.name === 'phone' });
      });
    }

    test(`notebooks detail @ ${vp.name}`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/#/notebooks', { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await settle(page);
      await dismissTips(page);
      await page.locator('[data-new]').first().click();
      await page.locator('input[name="title"]').fill('Smoke notebook');
      await page.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(page).toHaveURL(/#\/notebooks\?nb=/);
      await settle(page);
      await expectHealthy(page, errors, { phone: vp.name === 'phone' });
    });
  }
});
