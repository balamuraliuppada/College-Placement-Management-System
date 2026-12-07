import { expect, test } from '@playwright/test';

const users = [
  ['admin', '/admin', 'Administration'],
  ['officer', '/officer', 'Placement office'],
  ['student', '/student', 'Student portal'],
  ['recruiter', '/recruiter', 'Recruiter portal'],
];
for (const [account, path, navigation] of users) {
  test(account + ' can sign in, restore session and sign out', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Email').fill(account + '@placement-demo.example.test');
    await page.getByLabel('Password', { exact: true }).fill(process.env.DEMO_SEED_PASSWORD);
    const login = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/login'), { timeout: 45000 });
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    expect((await login).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(path + '$'));
    await expect(page.getByRole('navigation', { name: navigation })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('navigation', { name: navigation })).toBeVisible();
    await page.getByRole('button', { name: 'Dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Placement portal sign-in' })).toBeVisible();
  });
}
