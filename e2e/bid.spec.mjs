// The GC's full bid: add a listed line, add and name his own, rename one of ours. The API is faked; nothing is sent.
import { test, expect } from '@playwright/test';

test('bid page adds, names and renames lines', async ({ page }) => {
  let sent;
  const deal = { id: 'D1', k: 'k', address: '1 Test St, Fort Wayne, IN 46835', sqft: 1100, bedsBaths: '2/1', asking: 60000, offer: 40000, arv: 165000,
    rehab: [['kitchen', 'Kitchen'], ['ext', 'Exterior/Landscaping']], kitchen: 9000, ext: 6000, extraLines: [{ label: 'Garage door', value: 1000 }], rehabExtra: ['Windows', 'Drywall'],
    budget: { max: 74000, method: 'profit', holdPct: 13.8, target: 30000, level: 'Medium', tiers: [] } };
  await page.route(/script\.google\.com/, async (r) => {
    const b = JSON.parse(r.request().postData());
    if (b.action !== 'bid.get') sent = b;
    await r.fulfill({ json: { ok: true, result: b.action === 'bid.get' ? deal : '2026-12-29 16:30' }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto('/bid/?bid=D1&k=k');
  const names = page.locator('.name'), costs = page.locator('[data-x]');
  await expect(names).toHaveCount(1);
  await names.first().fill('Garage doors, both');

  await page.getByRole('button', { name: 'Windows' }).click();
  await expect(costs.nth(1)).toBeFocused();
  await costs.nth(1).fill('4.5k');

  await page.getByRole('button', { name: 'Something else' }).click();
  await expect(names.nth(2)).toBeFocused();
  await costs.nth(2).fill('2000'); // no name yet: still counted, still sent
  await page.getByRole('button', { name: 'Drywall' }).click();
  await page.getByRole('button', { name: 'Remove this line' }).last().click();
  await expect(names).toHaveCount(3);

  await expect(page.locator('#total')).toHaveText('$22,500');
  await page.locator('#adds').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath('adds.png') });
  await page.getByRole('button', { name: 'Send bid' }).click();
  await expect(page.getByText('Got it, thanks')).toBeVisible();
  expect(sent.data).toEqual({ kitchen: 9000, ext: 6000, gcNotes: '', extraLines: [
    { label: 'Garage doors, both', value: 1000 }, { label: 'Windows', value: 4500 }, { label: 'Other', value: 2000 } ] });
});
