import { test, expect } from '@playwright/test';

test('production protects the authenticated booking workspace without changing data', async ({ page }) => {
  const pageErrors = [];
  const mutations = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('request', request => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) mutations.push(`${request.method()} ${request.url()}`);
  });

  await page.goto('/restaurant/bookings', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login(?:[/?#]|$)/i);
  await expect(page.getByRole('heading', { name: /sign in|log in|welcome/i }).first()).toBeVisible();
  expect(mutations).toEqual([]);
  expect(pageErrors).toEqual([]);
});
