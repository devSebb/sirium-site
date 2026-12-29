// Capture a Steward study from the dev server, for review.
//   node tools/shoot.mjs <out.png> "<query>" [width] [height]
// Examples
//   node tools/shoot.mjs /tmp/ember.png "sheet=ember"            every state on one sheet
//   node tools/shoot.mjs /tmp/ember.png "sheet=ember&night=1&at=0.4"
//   node tools/shoot.mjs /tmp/ember.png "solo=ember&mood=speaking&t=3.1&yaw=0.6" 900 900
//   node tools/shoot.mjs /tmp/page.png  ""  1440 1800            the studio page itself
// Set CHROME_PATH to a Chromium executable and BASE to another origin if needed.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [out, query = '', w = '1920', h = '960'] = process.argv.slice(2);
if (!out) throw new Error('usage: node tools/shoot.mjs <out.png> "<query>" [width] [height]');
const base = process.env.BASE ?? 'http://localhost:5199';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  channel: process.env.CHROME_PATH || existsSync(chromium.executablePath()) ? undefined : 'chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(m.type().toUpperCase(), m.text()));
await page.goto(base + '/companions.html' + (query ? '?' + query : ''), { waitUntil: 'load' });
const still = /(^|&)(sheet=|t=)/.test(query);
if (still) await page.waitForFunction(() => document.title === 'ready', null, { timeout: 30000 });
else if (!query) {
  // Walk the lazy gallery before taking a full-page shot. A draft has no canvas.
  await page.waitForSelector('.card');
  await page.waitForFunction(() => {
    const picture = document.querySelector('.card .picture:not(.pending):not(:has(canvas:not(.preview)))');
    if (!picture) return true;
    picture.scrollIntoView({ block: 'center' });
    return false;
  }, null, { polling: 100 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => document.querySelector('#hero canvas').height !== 150);
} else await page.waitForTimeout(2500);
await page.screenshot({ path: out, fullPage: !query });
await browser.close();
