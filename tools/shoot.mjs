// Capture a Steward study from the dev server, for review.
//   node tools/shoot.mjs <out.png> "<query>" [width] [height]
// Examples
//   node tools/shoot.mjs /tmp/fold.png "sheet=fold"            every state on one sheet
//   node tools/shoot.mjs /tmp/fold.png "sheet=fold&night=1&at=0.4"
//   node tools/shoot.mjs /tmp/fold.png "solo=fold&mood=speaking&t=3.1&yaw=0.6" 900 900
//   node tools/shoot.mjs /tmp/page.png  ""  1440 1800            the studio page itself
// Set CHROME_PATH to a Chromium executable and BASE to another origin if needed.
import { base, launch, studio } from './steward-capture.mjs';

const [out, query = '', w = '1920', h = '960'] = process.argv.slice(2);
if (!out) throw new Error('usage: node tools/shoot.mjs <out.png> "<query>" [width] [height]');
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(m.type().toUpperCase(), m.text()));
  const still = /(^|&)(sheet=|t=)/.test(query);
  if (still) await studio(page, query);
  else await page.goto(base + '/companions.html' + (query ? '?' + query : ''));
  if (!query) {
    // Walk the lazy gallery before taking a full-page shot. A draft has no canvas.
    await page.waitForSelector('.card');
    await page.waitForFunction(() => {
      const picture = [...document.querySelectorAll('.card .picture:not(.pending)')].find((pic) =>
        !pic.querySelector('canvas:not(.preview)') && !pic.querySelector('img')?.complete);
      if (!picture) return true;
      picture.scrollIntoView({ block: 'center' });
      return false;
    }, null, { polling: 100 });
    await page.evaluate(() => window.scrollTo(0, 0));
  } else if (!still) await page.waitForTimeout(2500);
  await page.screenshot({ path: out, fullPage: !query });
} finally {
  await browser.close();
}
