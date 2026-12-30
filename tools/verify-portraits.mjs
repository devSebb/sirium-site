// Exercise illustration review on the live site without changing the owner's feedback.
import assert from 'node:assert/strict';
import { base, launch } from './steward-capture.mjs';

const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.routeWebSocket('**/*', () => {});
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 250)); });
  const batch = base + '/companions.html?batch=2026-12-29+%C2%B7+After+hours&bodies=0';
  await page.goto(batch);
  const cards = page.locator('.card:visible');
  await cards.first().waitFor();
  const ids = await cards.evaluateAll(nodes => nodes.map(n => n.dataset.id));
  assert(ids.length > 9 && ids.every(id => id.startsWith('hours-')));
  assert.equal(await page.locator('.card:visible .face').count(), ids.length);
  await cards.first().locator('.open').click();
  await page.click('#artwork');
  const viewer = page.locator('#viewer');
  const art = viewer.locator('.face img');
  const reference = viewer.locator('.source img');
  const decode = img => img.evaluate(async el => {
    await el.decode();
    return [el.naturalWidth, el.naturalHeight];
  });
  const zoomed = () => art.evaluate(img => getComputedStyle(img).transform !== 'none');
  assert(!await zoomed());
  await page.click('#with-atrium');
  for (const id of ids) {
    assert.equal(new URL(page.url()).searchParams.get('id'), id);
    assert.equal(new URL(page.url()).searchParams.get('view'), 'atrium');
    assert.deepEqual(await decode(art), [1254, 1254]);
    await decode(reference);
    assert.match(await reference.getAttribute('src'), /survey-atrium/);
    assert.equal(await page.locator('#full-print').evaluate(a => a.href), await art.evaluate(img => img.src));
    assert(await zoomed());
    assert.equal(await page.locator('#poses > div').count(), 8);
    assert.equal(await viewer.locator('canvas').count(), 0);
    assert(await page.locator('#controls').isHidden());
    await page.keyboard.press('ArrowRight');
  }
  console.log('✓', ids.length, 'full-resolution illustrations, eight gestures each, Atrium stays pinned');
  await page.click('#zoom-face');
  await page.keyboard.press('ArrowLeft');
  assert(!await zoomed());
  assert(await reference.isVisible());
  await page.click('#with-atrium');
  await page.keyboard.press('Space');
  assert.equal(await page.locator('#poses [aria-current]').count(), 1);
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'hidden' });
  await page.click('#portraits');
  assert.equal(await cards.count(), ids.length);
  await cards.first().locator('.open').click();
  await page.click('#artwork');
  assert(await zoomed());
  await page.click('#original');
  assert.equal(await viewer.locator('canvas').count(), 2);
  assert.equal(await art.count(), 0);
  await page.waitForFunction(() => document.querySelector('#viewer canvas')?.width > 300);
  await page.goto(batch + '&view=art&id=' + ids.slice(0, 3).join(','));
  await page.click('#zoom-face');
  assert.equal(await viewer.locator('.face img:visible').count(), 3);
  assert(await page.locator('#with-atrium').isHidden());
  assert(await page.locator('#full-print').isHidden());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(batch + '&id=' + ids[0] + '&view=atrium');
  await decode(art);
  await decode(reference);
  assert(await zoomed());
  assert(await page.evaluate(() => document.querySelector('dialog').scrollWidth <= innerWidth));
  await page.click('#with-atrium');
  assert.equal(await reference.count(), 0);
  assert.deepEqual(errors, []);
  console.log('✓ Grid, mixed 3D comparison, three portraits and phone deep link');
} finally {
  await browser.close();
}
