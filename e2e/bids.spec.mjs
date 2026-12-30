// The contractor's signed-in list. The session and the API are faked; nothing is sent.
import { test, expect } from '@playwright/test';

test('bids page lists his houses and opens one', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fundOwnerSession', 'fake'));
  const bids = [
    { id: 'D1', k: 'k1', address: '1 Test St, Fort Wayne, IN 46807', sqft: 1100, bedsBaths: '2/1', asking: 60000, status: 'Sent to GC', bidUpdated: '', desk: false, total: 0 },
    { id: 'D2', k: 'k2', address: '2 Test St, Huntington, IN 46750', sqft: 1500, bedsBaths: '4/1', asking: 50000, status: 'Bid in', bidUpdated: '2026-12-29 14:41', desk: false, total: 71500 },
    { id: 'D3', k: 'k3', address: '3 Test St', asking: 40000, status: 'New', bidUpdated: '', total: 9000 },
    { id: 'D4', k: 'k4', address: '4 Test St', asking: 40000, status: 'Passed', bidUpdated: '', total: 0 }];
  await page.route(/script\.google\.com/, async (r) => {
    const b = JSON.parse(r.request().postData());
    await r.fulfill({ json: { ok: true, result: b.action === 'getGcBids' ? { me: 'David', owner: false, gc: 'David', bids } : { id: 'D1', k: 'k1', address: '1 Test St', rehab: [['roof', 'Roof']], budget: {} } }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto('/bids/');
  await expect(page.getByText('Needs your numbers (1)')).toBeVisible();
  await expect(page.getByText('$71,500')).toBeVisible();
  await expect(page.getByText("Other deals we're looking at (1)")).toBeVisible();
  await expect(page.getByText('$9,000')).toHaveCount(0); // our own guess isn't shown as his bid
  await expect(page.getByText('4 Test St')).toBeHidden();
  await page.getByText('Passed and closed (1)').click();
  await expect(page.getByText('4 Test St')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath('bids.png') });
  await page.getByRole('link', { name: /1 Test St/ }).click();
  await expect(page).toHaveURL(/\/bid\/\?bid=D1&k=k1$/);
  await page.getByRole('link', { name: 'All bids' }).click();
  await expect(page.getByText('Needs your numbers (1)')).toBeVisible();
});
