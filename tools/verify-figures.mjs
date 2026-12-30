// Run on the local workshop. Never edit a real vote or note.
import assert from 'node:assert/strict';
import { base, launch } from './steward-capture.mjs';

const browser = await launch();
try {
  const page = await browser.newPage({ viewport: {width: 1440, height: 990} });
  page.setDefaultTimeout(10_000);
  await page.routeWebSocket('**/*', () => {});
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('requestfailed', req => {
    if (!req.failure()?.errorText.includes('ABORTED')) errors.push(req.url());
  });
  const open = async query => {
    await page.goto(base + '/companions.html?batch=' + query);
    await page.waitForSelector('.card:visible .picture');
  };
  const capture = async name => {
    if (!process.env.PROOF_DIR) return;
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.querySelectorAll('dialog[open] img, .card:not([hidden]) img'))
        .filter(i => i.getBoundingClientRect().top < innerHeight && i.getBoundingClientRect().width)
        .map(i => i.decode()));
    });
    await page.screenshot({path: process.env.PROOF_DIR + '/' + name + '.png'});
  };
  const cards = page.locator('.card:visible');
  const unobstructed = async () => assert(await cards.evaluateAll(nodes => nodes.every(n => {
    const picture = n.querySelector('.picture').getBoundingClientRect();
    const compare = n.querySelector('.add').getBoundingClientRect();
    return compare.top >= picture.bottom && compare.right <= n.getBoundingClientRect().right;
  })), 'Comparison controls must leave the artwork clear');
  const art = page.locator('#viewer .model:not(.plate) img');
  const expectSize = async (w, h) => {
    const [width,height,url] = await art.evaluate(async i => {
      await i.decode();
      return [i.naturalWidth, i.naturalHeight, i.src];
    });
    assert.deepEqual([width,height],[w,h]);
    assert.equal(await page.locator('#full-print').evaluate(a => a.href), url);
  };
  await open('Day+shift');
  const ids = await cards.evaluateAll(nodes => nodes.map(n => n.dataset.id));
  assert.equal(ids.length, 30);
  assert.equal(await page.locator('#family option').count(), 7);
  for (const family of ['Robots','Cyborgs','Butlers','Humanoids','Androids','Avatars']) {
    await page.selectOption('#family', family);
    assert.equal(await cards.count(),5);
  }
  await page.selectOption('#family','');
  await unobstructed();
  await capture('grid');
  await cards.first().locator('.open').click();
  await page.waitForFunction(() => document.querySelector('#viewer canvas')?.width > 300);
  await page.click('#artwork');
  for (const id of ids) {
    assert.equal(new URL(page.url()).searchParams.get('id'),id);
    await expectSize(1024,1536);
    assert.equal(await page.locator('#poses > div').count(),8);
    assert(await page.isHidden('#controls'));
    if (id === ids[0]) await capture('whole');
    await page.click('#zoom-face');
    assert(await page.isVisible('#viewer.portraits'));
    if (id === ids[0]) await capture('detail');
    await page.click('#zoom-face');
    await page.keyboard.press('ArrowRight');
  }
  console.log('✓ Six families, 30 figures, detail framing, state descriptions and full-size links');
  await open('After+hours');
  assert.equal(await cards.locator('.tall').count(),24);
  await capture('old-grid');
  await page.click('.body-mode:visible');
  assert.equal(await cards.locator('.tall').count(),0);
  await page.click('.body-mode:visible');
  await cards.first().locator('.open').click();
  await page.waitForFunction(() => document.querySelector('#viewer canvas')?.width > 300);
  await page.click('#artwork');
  for (let i=0; i<24; i++) {
    await expectSize(1024,1536);
    const id = new URL(page.url()).searchParams.get('id');
    await page.click('#figure');
    await expectSize(1254,1254);
    assert.equal(new URL(page.url()).searchParams.get('id'),id);
    await page.click('#figure');
    await expectSize(1024,1536);
    await page.keyboard.press('ArrowRight');
  }
  await page.click('#zoom-face');
  await expectSize(1254,1254);
  await page.click('#zoom-face');
  await expectSize(1024,1536);
  await page.click('#with-atrium');
  await expectSize(1254,1254);
  await page.locator('#viewer .source img').evaluate(i => i.decode());
  await page.waitForSelector('#viewer .source img');
  await open('After+hours&portrait=1');
  await cards.first().locator('.open').click();
  await page.waitForFunction(() => document.querySelector('#viewer canvas')?.width > 300);
  await page.click('#artwork');
  await page.click('#figure');
  await expectSize(1024,1536);
  await page.keyboard.press('ArrowRight');
  await expectSize(1024,1536);
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog', {state:'hidden'});
  assert.equal(await cards.locator('.tall').count(), 0);
  assert(await page.isVisible('#groups.portraits'));
  console.log('✓ All 24 full figures share the correct original, framing and verdict ID');
  await open('Day+shift&view=art&id=' + ids.slice(0,3).join(','));
  await page.waitForSelector('#viewer .tall');
  assert.equal(await art.count(),3);
  await capture('comparison');
  await open('After+hours&id=hours-daybreak');
  await page.waitForFunction(() => document.querySelector('#viewer canvas')?.width > 300);
  await page.click('#pair');
  await page.waitForSelector('#viewer .source .tall img');
  await page.waitForSelector('#poses [data-state="idle"][aria-current]', {state:'attached'});
  await capture('full-body-pair');
  await open('Light+shift');
  assert.equal(await cards.count(),30);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await card.locator('.picture canvas').waitFor();
  }
  await page.evaluate(() => scrollTo(0,0));
  await capture('light-grid');
  await page.click('.card[data-id="light-brocade"] .open');
  await page.click('#original');
  await page.waitForFunction(() => [...document.querySelectorAll('#viewer canvas')].filter(c => c.width > 300).length === 2);
  assert.equal(new URL(page.url()).searchParams.get('id'), 'shift-loom,light-brocade');
  await page.waitForSelector('#poses [data-state="idle"][aria-current]', {state:'attached'});
  await capture('light-comparison');
  console.log('✓ All 30 rendered thumbnails, full-body art pairing and live comparison to Day shift');
  await page.setViewportSize({width:390, height:844});
  await open('Day+shift&portrait=1');
  await unobstructed();
  await capture('phone-grid');
  await open('Day+shift&view=art&id=shift-waypoint');
  await expectSize(1024,1536);
  await capture('phone');
  await page.click('#zoom-face');
  await capture('phone-detail');
  assert(await page.evaluate(() => document.querySelector('dialog').scrollWidth <= innerWidth));
  await open('After+hours&view=art&id=hours-daybreak');
  await expectSize(1024,1536);
  await capture('phone-old');
  assert(await page.evaluate(() => document.querySelector('dialog').scrollWidth <= innerWidth));
  assert.deepEqual(errors,[]);
  console.log('✓ Three-way comparison and phone layouts, no browser or network errors');
} finally {
  await browser.close();
}
