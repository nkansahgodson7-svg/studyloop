import { test, expect } from '@playwright/test';

// Public screens only, so this runs without an invite code.
for (const path of ['/login', '/signup']) {
  test(`${path}: primary CTA is a 52px thumb target`, async ({ page }) => {
    await page.goto(path);
    const cta = page.locator('button.btn--primary').first();
    await expect(cta).toBeVisible();
    const box = await cta.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(52);
  });
}

test('login: Enter in the password field submits the form', async ({ page }) => {
  await page.goto('/login');
  await page.locator('input[autocomplete="username"]').fill('nobody@studyloop.local');
  const request = page.waitForRequest((r) => r.url().endsWith('/api/auth/login') && r.method() === 'POST');
  await page.locator('input[autocomplete="current-password"]').fill('wrong-password-1');
  await page.locator('input[autocomplete="current-password"]').press('Enter');
  await request;
});
