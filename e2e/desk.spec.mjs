// The GC's desk review: pick answers, send them, and the server gets exactly those. The API is faked; nothing is sent.
import { test, expect } from '@playwright/test';

test('desk review sends the quick answers', async ({ page }) => {
  let sent;
  const deal = { id: 'D1', k: 'k', address: '1 Test St, Fort Wayne, IN 46835', sqft: 1100, bedsBaths: '2/1.5', asking: 125000, offer: 110000, arv: 183000, photoLink: 'https://example.com/p',
    rehab: [['kitchen', 'Kitchen'], ['paint', 'Paint']], kitchen: 10000, paint: 8000, extraLines: [], deskAsk: 'Ceiling stain? | Looks old | Looks active | Can\'t tell', budget: { max: 22138, method: 'profit', holdPct: 11.4, target: 30000, level: 'Light', tiers: [] } };
  await page.route(/script\.google\.com/, async (r) => {
    const b = JSON.parse(r.request().postData());
    if (b.action !== 'bid.get') sent = b;
    await r.fulfill({ json: { ok: true, result: b.action === 'bid.get' ? deal : '2026-12-18 14:00' }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto('/bid/?bid=D1&k=k&desk=1');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Pick an answer for')).toBeVisible();
  await page.getByText('Yes', { exact: true }).click();
  await page.getByText('Looks old').click();
  await expect(page.locator('#num')).toBeHidden();
  await page.getByText('Too low').click();
  await page.locator('#num').fill('25k');
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(sideways).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Got it, thanks')).toBeVisible();
  expect(sent).toEqual({ action: 'desk.submit', bid: 'D1', k: 'k', data: { worth: 'Yes', ask: 'Looks old', rehab: 'Too low', number: 25000, missed: '' } });
});
