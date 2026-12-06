#!/usr/bin/env node
// Match-and-fix comparer: screenshots a build and scores it against a reference.
//
// Usage:
//   node compare.mjs --url http://localhost:5173/page --ref ref.png [--out .match] [--threshold 0.1]
//   node compare.mjs --url http://localhost:5173 --ref-url https://example.com [--width 1280 --height 800]
//   node compare.mjs --url ... --ref-url ... --steps steps.json   (behavior check: same actions on both)
//
// steps.json: [{"click":"#start"},{"type":["#email","a@b.com"]},{"press":"ArrowUp"},{"wait":300},{"shot":"after-start"}]
// A "shot" step screenshots both pages at that moment and scores them. With --ref (an image) only the
// final state is compared, since a still image can't be clicked.
//
// Output: <out>/build.png, <out>/ref.png, <out>/diff.png (red = different pixels), <out>/score.json
// Exit code 0 always; read score.json. Needs: npm i -D playwright pixelmatch pngjs && npx playwright install chromium

import { chromium } from 'playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, [])
);
if (!args.url || (!args.ref && !args['ref-url'])) {
  console.error('Need --url and one of --ref (image) or --ref-url (live page).');
  process.exit(1);
}
const out = args.out || '.match';
const threshold = Number(args.threshold ?? 0.1); // per-pixel color tolerance, 0..1
fs.mkdirSync(out, { recursive: true });

let width = Number(args.width) || 1280;
let height = Number(args.height) || 800;
let refPng = null;
if (args.ref) {
  refPng = PNG.sync.read(fs.readFileSync(args.ref));
  // Match the viewport to the reference so sizes line up (device scale 1).
  width = Number(args.width) || refPng.width;
  height = Number(args.height) || refPng.height;
}

function score(a, b, name) {
  const w = Math.min(a.width, b.width);
  const h = Math.min(a.height, b.height);
  const crop = (img) => {
    if (img.width === w && img.height === h) return img;
    const c = new PNG({ width: w, height: h });
    PNG.bitblt(img, c, 0, 0, w, h, 0, 0);
    return c;
  };
  const A = crop(a), B = crop(b);
  const diff = new PNG({ width: w, height: h });
  const bad = pixelmatch(A.data, B.data, diff.data, w, h, { threshold, includeAA: false });
  fs.writeFileSync(path.join(out, `${name}-diff.png`), PNG.sync.write(diff));
  // Size mismatch counts against the score: pixels outside the overlap are all "different".
  const total = Math.max(a.width, b.width) * Math.max(a.height, b.height);
  const different = bad + (total - w * h);
  return {
    name,
    match: Math.round((1 - different / total) * 1000) / 10, // percent
    differentPixels: different,
    sizeBuild: [a.width, a.height],
    sizeRef: [b.width, b.height],
    diff: path.join(out, `${name}-diff.png`),
  };
}

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  // Freeze animations and blinking carets so screenshots are stable.
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' }).catch(() => {});
  await page.waitForTimeout(250);
}

async function runStep(page, s) {
  if (s.click) await page.click(s.click);
  else if (s.type) await page.fill(s.type[0], s.type[1]);
  else if (s.press) await page.keyboard.press(s.press);
  else if (s.wait) await page.waitForTimeout(s.wait);
  else if (s.goto) await page.goto(new URL(s.goto, page.url()).href);
}

// CHROME_PATH lets you use an installed Chrome/Chromium instead of Playwright's download.
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const results = [];
try {
  const build = await ctx.newPage();
  await build.goto(args.url);
  await settle(build);

  let ref = null;
  if (args['ref-url']) {
    ref = await ctx.newPage();
    await ref.goto(args['ref-url']);
    await settle(ref);
  }

  const shoot = async (name) => {
    const b = PNG.sync.read(await build.screenshot({ fullPage: !!args['full-page'] }));
    fs.writeFileSync(path.join(out, `${name}-build.png`), PNG.sync.write(b));
    let r = refPng;
    if (ref) {
      r = PNG.sync.read(await ref.screenshot({ fullPage: !!args['full-page'] }));
      fs.writeFileSync(path.join(out, `${name}-ref.png`), PNG.sync.write(r));
    } else {
      fs.copyFileSync(args.ref, path.join(out, `${name}-ref.png`));
    }
    results.push(score(b, r, name));
  };

  const steps = args.steps ? JSON.parse(fs.readFileSync(args.steps, 'utf8')) : [];
  if (steps.length && !ref) console.warn('Steps ignored for clicks on the reference: --ref is a still image. Use --ref-url for behavior checks.');
  for (const s of steps) {
    if (s.shot) { await shoot(s.shot); continue; }
    await runStep(build, s);
    if (ref) await runStep(ref, s);
    await settle(build); if (ref) await settle(ref);
  }
  if (!steps.some((s) => s.shot)) await shoot('final');
} finally {
  await browser.close();
}

const overall = Math.min(...results.map((r) => r.match));
const report = { overall, viewport: [width, height], threshold, shots: results };
fs.writeFileSync(path.join(out, 'score.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
