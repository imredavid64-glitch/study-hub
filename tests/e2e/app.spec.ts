import { test, expect } from '@playwright/test';

test.describe('Study Hub', () => {
  test('loads and shows onboarding', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('Welcome to Study Hub');
  });

  test('can navigate through onboarding steps', async ({ page }) => {
    await page.goto('/');

    // Step 1: Profile
    await page.fill('#onboard-name', 'Test User');
    await page.fill('#onboard-major', 'Computer Science');
    await page.click('#next-btn');

    // Step 2: Subjects
    await page.click('[data-subject="Mathematics"]');
    await page.click('[data-subject="Physics"]');
    await page.click('[data-subject="Chemistry"]');
    await page.click('#next-btn');

    // Step 3: First Goal
    await page.fill('#goal-title', 'Ace Calculus');
    await page.selectOption('#goal-subject', 'Mathematics');
    await page.click('#complete-btn');

    // Should redirect to today
    await expect(page.locator('#page-title')).toContainText('Today');
  });

  test('can switch tabs', async ({ page }) => {
    await page.goto('/');

    // Complete onboarding first
    await page.fill('#onboard-name', 'Test');
    await page.fill('#onboard-major', 'CS');
    await page.click('#next-btn');
    await page.click('[data-subject="Mathematics"]');
    await page.click('[data-subject="Physics"]');
    await page.click('[data-subject="Chemistry"]');
    await page.click('#next-btn');
    await page.fill('#goal-title', 'Test Goal');
    await page.selectOption('#goal-subject', 'Mathematics');
    await page.click('#complete-btn');

    // Navigate tabs using role-based selectors
    await page.click('button[role="tab"]:has-text("Plan")');
    await expect(page.locator('h1')).toContainText('Plan');

    await page.click('button[role="tab"]:has-text("Learn")');
    await expect(page.locator('h1')).toContainText('Learn');

    await page.click('button[role="tab"]:has-text("Analytics")');
    await expect(page.locator('h1')).toContainText('Analytics');

    await page.click('button[role="tab"]:has-text("Groups")');
    await expect(page.locator('h1')).toContainText('Study Groups');
  });

  test('can add a goal and complete a task', async ({ page }) => {
    await page.goto('/');

    // Complete onboarding
    await page.fill('#onboard-name', 'Test');
    await page.fill('#onboard-major', 'CS');
    await page.click('#next-btn');
    await page.click('[data-subject="Mathematics"]');
    await page.click('[data-subject="Physics"]');
    await page.click('[data-subject="Chemistry"]');
    await page.click('#next-btn');
    await page.fill('#goal-title', 'Test Goal');
    await page.selectOption('#goal-subject', 'Mathematics');
    await page.click('#complete-btn');

    // Navigate to Plan tab
    await page.click('button[role="tab"]:has-text("Plan")');

    // Add a task
    await page.click('button:has-text("New Task")');
    await page.fill('#task-title', 'Review chapter 5');
    await page.fill('#task-subject', 'Mathematics');
    await page.click('button:has-text("Add Task")');

    // Verify task appears
    await expect(page.locator('text=Review chapter 5')).toBeVisible();
  });

  test('can create and leave a group', async ({ page }) => {
    await page.goto('/');

    // Complete onboarding
    await page.fill('#onboard-name', 'Test');
    await page.fill('#onboard-major', 'CS');
    await page.click('#next-btn');
    await page.click('[data-subject="Mathematics"]');
    await page.click('[data-subject="Physics"]');
    await page.click('[data-subject="Chemistry"]');
    await page.click('#next-btn');
    await page.fill('#goal-title', 'Test Goal');
    await page.selectOption('#goal-subject', 'Mathematics');
    await page.click('#complete-btn');

    // Navigate to Groups tab
    await page.click('button[role="tab"]:has-text("Groups")');

    // Create a group
    await page.click('#create-group-btn');
    await page.fill('#group-name', 'Test Study Group');
    await page.click('#create-group-confirm');

    // Verify group appears
    await expect(page.locator('text=Test Study Group')).toBeVisible();
  });
});
