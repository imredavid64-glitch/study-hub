import { test, expect, type Page } from '@playwright/test';

/**
 * Core user flows: first-run onboarding, tab navigation, planner tasks and study groups.
 * Run `npm run build` first; playwright.config.ts serves the build with `vite preview`.
 */

test.describe.configure({ retries: 1 });

test.beforeEach(async ({ page }) => {
  // Hermetic: never touch the real internet.
  await page.route(
    url => !/^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/|data:|blob:)/.test(url.href),
    r => r.abort(),
  );
});

async function dismissTips(page: Page): Promise<void> {
  const skip = page.getByRole('dialog', { name: 'Quick tips' }).getByRole('button', { name: 'Skip' });
  try {
    await skip.waitFor({ state: 'visible', timeout: 4000 });
    await skip.click();
  } catch {
    // dialog did not show
  }
}

async function completeOnboarding(page: Page, goalTitle = 'Ace Calculus'): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#onboarding-feature h1')).toContainText('Welcome to Study Hub');

  await page.fill('#onboard-name', 'Test User');
  await page.fill('#onboard-major', 'Computer Science');
  await page.click('#next-btn');

  for (const subject of ['Mathematics', 'Physics', 'Chemistry']) {
    await page.click(`[data-subject="${subject}"]`);
  }
  await page.click('#next-btn');

  await page.fill('#goal-title', goalTitle);
  await page.selectOption('#goal-subject', { label: 'Mathematics' });
  await page.click('#complete-btn');

  await expect(page.locator('#page-title')).toHaveText('Today');
  await dismissTips(page);
}

async function openTab(page: Page, id: string): Promise<void> {
  const nav = page.locator(`#nav-tabs button[data-nav="${id}"]`);
  // On phones the sidebar is an off-canvas drawer, so drive the router directly there.
  if (await nav.isVisible() && (page.viewportSize()?.width ?? 0) >= 1024) {
    await nav.click();
  } else {
    await page.evaluate(h => { window.location.hash = h; }, `#/${id}`);
  }
  await expect(page).toHaveURL(new RegExp(`#/${id}`));
}

test.describe('Study Hub', () => {
  test('loads and shows onboarding on a fresh profile', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#onboarding-feature h1')).toContainText('Welcome to Study Hub');
    // The router must not replace the wizard with the main app.
    await page.waitForTimeout(800);
    await expect(page.locator('#onboarding-feature')).toBeVisible();
  });

  test('requires at least three subjects', async ({ page }) => {
    await page.goto('/');
    await page.fill('#onboard-name', 'Test');
    await page.fill('#onboard-major', 'CS');
    await page.click('#next-btn');
    await page.click('[data-subject="Mathematics"]');
    await page.click('#next-btn');
    // Still on the subjects step.
    await expect(page.locator('#subject-chips')).toBeVisible();
    await expect(page.locator('#goal-title')).toHaveCount(0);
  });

  test('can walk through onboarding and land on Today', async ({ page }) => {
    await completeOnboarding(page);
    await expect(page.locator('#onboarding-feature')).toHaveCount(0);
  });

  test('can switch tabs', async ({ page }) => {
    await completeOnboarding(page);

    await openTab(page, 'plan');
    await expect(page.locator('main h1')).toContainText('Plan');

    await openTab(page, 'learn');
    await expect(page.locator('#page-title')).toHaveText('Learn');

    await openTab(page, 'analytics');
    await expect(page.locator('#page-title')).toHaveText('Analytics');

    await openTab(page, 'groups');
    await expect(page.locator('main h1')).toContainText('Study Groups');
  });

  test('can add a planner task', async ({ page }) => {
    await completeOnboarding(page);
    await openTab(page, 'plan');

    await page.getByRole('tab', { name: 'Tasks' }).click();
    await page.click('#add-task-btn');
    await page.fill('#new-task-title', 'Review chapter 5');
    await page.fill('#new-task-subject', 'Mathematics');
    await page.locator('#create-task-form button[type="submit"]').click();

    await expect(page.getByText('Review chapter 5').first()).toBeVisible();
  });

  test('can create a study group', async ({ page }) => {
    await completeOnboarding(page);
    await openTab(page, 'groups');

    await page.click('#create-group-btn');
    await page.fill('#group-name', 'Test Study Group');
    await page.click('#create-group-confirm');

    await expect(page.getByText('Test Study Group').first()).toBeVisible();
  });
});
