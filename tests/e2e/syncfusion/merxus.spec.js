import { test, expect } from '@playwright/test';

const today = new Date();
today.setDate(today.getDate() + 1);
today.setHours(12, 0, 0, 0);
const bookings = [
  {
    bookingId: 'pw-sfqa-merxus-01', status: 'pending_review',
    startAt: new Date(today.getTime() + 2 * 60 * 60 * 1000).toISOString(),
    endAt: new Date(today.getTime() + 3 * 60 * 60 * 1000).toISOString(),
    durationMinutes: 60, partySize: 4, customer: { name: 'PW-SFQA Fixture One', phone: '' },
    requestedAreaName: 'Patio', bookingType: 'standard', source: 'staff',
  },
  {
    bookingId: 'pw-sfqa-merxus-02', status: 'confirmed',
    startAt: new Date(today.getTime() + 4 * 60 * 60 * 1000).toISOString(),
    endAt: new Date(today.getTime() + 5 * 60 * 60 * 1000).toISOString(),
    durationMinutes: 60, partySize: 2, customer: { name: 'PW-SFQA Fixture Two', phone: '' },
    assignedAreaName: 'Dining Room', bookingType: 'standard', source: 'staff',
  },
];

async function mockBookingApi(page) {
  await page.route('https://api.merxus.ai/api/restaurant-bookings**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/areas')) return route.fulfill({ json: { areas: [{ areaId: 'fixture-patio', name: 'Patio', openTime: '09:00', closeTime: '22:00' }] } });
    if (route.request().method() === 'GET') return route.fulfill({ json: { bookings } });
    return route.fulfill({ status: 200, json: { booking: bookings[0] } });
  });
}

test('restaurant bookings renders real Scheduler appointments and supports date and view navigation @smoke', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await mockBookingApi(page);
  await page.goto('/tests/e2e/syncfusion/merxus-fixture.html', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible();
  await expect(page.getByText('PW-SFQA Fixture One')).toBeVisible();
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();

  const scheduler = page.locator('.e-schedule');
  await expect(scheduler).toBeVisible();
  await expect(scheduler.locator('.e-appointment').filter({ hasText: 'PW-SFQA Fixture One' })).toBeVisible();
  const range = scheduler.locator('.e-date-range');
  const initialRange = await range.innerText();
  await scheduler.getByRole('button', { name: 'Next' }).click();
  await expect(range).not.toHaveText(initialRange);
  await scheduler.getByRole('button', { name: 'Previous' }).click();
  await expect(range).toHaveText(initialRange);
  await scheduler.getByRole('button', { name: 'Month' }).click();
  await expect(scheduler.locator('.e-month-view')).toBeVisible();
  await scheduler.getByRole('button', { name: 'Agenda' }).click();
  await expect(scheduler.locator('.e-table-wrap.e-agenda-view')).toBeVisible();
  await scheduler.getByRole('button', { name: 'Next' }).click();
  await expect(range).not.toHaveText(initialRange);
  await scheduler.getByRole('button', { name: 'Today' }).click();
  await expect.poll(() => scheduler.evaluate(element => element.ej2_instances[0].selectedDate.toDateString()))
    .toBe(await page.evaluate(() => new Date().toDateString()));
  expect(pageErrors).toEqual([]);
});

test('estate showings DataGrid loads records, sorts, searches and pages actual application rows @smoke', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/tests/e2e/syncfusion/merxus-fixture.html?surface=showings-grid', { waitUntil: 'domcontentloaded' });
  const grid = page.locator('.e-grid');
  await expect(grid.locator('.e-row')).toHaveCount(25);
  await expect(grid.getByText('PW-SFQA-01 Example Street')).toBeVisible();
  await expect(grid.locator('.e-pager')).toContainText('2');
  await grid.locator('.e-nextpage:visible').click();
  await expect(grid.locator('.e-row')).toHaveCount(5);
  await grid.locator('.e-prevpage:visible').click();
  await expect(grid.locator('.e-row')).toHaveCount(25);

  const propertyHeader = grid.getByRole('columnheader', { name: 'Property' });
  await propertyHeader.click();
  const firstAscending = await grid.locator('.e-row').first().innerText();
  await propertyHeader.click();
  const firstDescending = await grid.locator('.e-row').first().innerText();
  expect(firstAscending).not.toBe(firstDescending);

  const search = grid.getByRole('searchbox', { name: 'Search' });
  await search.fill('PW-SFQA-17');
  await search.press('Enter');
  await expect(grid.locator('.e-row')).toHaveCount(1);
  await expect(grid.getByText('PW-SFQA-17 Example Street')).toBeVisible();
  await search.fill('');
  await search.press('Enter');
  await expect(grid.locator('.e-row')).toHaveCount(25);

  await propertyHeader.locator('.e-filtermenudiv').click();
  const filter = page.locator('.e-excelfilter');
  await expect(filter).toBeVisible();
  await filter.getByRole('checkbox', { name: 'Select All' }).click();
  await filter.getByText('PW-SFQA-17 Example Street', { exact: true }).click();
  await expect(filter.getByRole('button', { name: 'OK', exact: true })).toBeEnabled();
  await filter.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(grid.locator('.e-row')).toHaveCount(1);
  await expect(grid.getByText('PW-SFQA-17 Example Street')).toBeVisible();

  await page.reload();
  const resizeHeader = grid.getByRole('columnheader', { name: 'Property' });
  await resizeHeader.hover();
  const resizeHandle = resizeHeader.locator('.e-rhandler');
  const resizeBox = await resizeHandle.boundingBox();
  expect(resizeBox).not.toBeNull();
  await page.mouse.move(resizeBox.x + resizeBox.width / 2, resizeBox.y + resizeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(resizeBox.x + resizeBox.width / 2 + 45, resizeBox.y + resizeBox.height / 2);
  await page.mouse.up();
  const savedWidth = await page.evaluate(() => Number.parseFloat(JSON.parse(localStorage.getItem('merxus_estate_showings_grid_columns') || '{}').formattedAddress));
  expect(savedWidth).toBeGreaterThan(0);
  await page.reload();
  const restoredWidth = await grid.getByRole('columnheader', { name: 'Property' }).evaluate(element => element.getBoundingClientRect().width);
  expect(Math.abs(restoredWidth - savedWidth)).toBeLessThanOrEqual(2);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    grid.getByRole('button', { name: 'Excel Export' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^showings-.*\.xlsx$/);
  await expect(pageErrors).toEqual([]);
});









