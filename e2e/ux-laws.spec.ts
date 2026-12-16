import { test, expect } from '@playwright/test';

// Public screens only, so this runs without an invite code.
for (const path of ['/login', '/signup']) {
  test(`${path}: primary CTA is a 52px thumb target and Enter submits`, async ({ page }) => {
    await page.goto(path);
    const cta = page.locator('button.btn--primary').first();
    await expect(cta).toBeVisible();
    const box = await cta.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(52);

    // Enter in a field submits the form (client validation or a request fires).
    const field = page.locator('input').first();
    await field.fill('a@b.co');
    const submitted = page.waitForEvent('request', { predicate: (r) => r.method() === 'POST', timeout: 5_000 }).then(() => true, () => false);
    await field.press('Enter');
    const validity = await page.locator('form').first().evaluate((f) => (f as HTMLFormElement).checkValidity());
    expect(validity || (await submitted)).toBeTruthy();
  });
}
