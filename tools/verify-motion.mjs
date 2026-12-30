// Exercise the real workshop worker and controls, without posting votes or notes.
import assert from 'node:assert/strict';
import { base, launch } from './steward-capture.mjs';

const browser = await launch();
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1250, height: 900 }, reducedMotion: 'no-preference' });
  await page.routeWebSocket('**/*', () => {});
  page.setDefaultTimeout(24_000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 250)); });
  await page.goto(base + '/companions.html');
  await page.locator('.card:visible').first().waitFor();
  const studies = await page.evaluate(async () => {
    const { roster } = await import('/src/gl/candidates/roster.ts');
    return roster.filter(e => !e.pending && e.states.arriving && e.live)
      .map(({id, artwork, image, portrait}) => ({id, art: !!(image || artwork), portrait}));
  });
  assert(studies.length > 0);
  const requested = process.argv.slice(2);
  const selected = studies.filter(s => !requested.length || requested.some(prefix => s.id.startsWith(prefix)));
  assert(selected.length, 'No models matched');
  const url = base + '/companions.html?id=';
  const view = page.locator('#viewer canvas');
  const pressed = async selector => (await page.locator(selector).getAttribute('aria-pressed')) === 'true';
  const ready = () => page.waitForFunction(() => document.querySelector('#viewer canvas')?.width > 300);
  const originals = page.locator('#originals button:visible');
  await originals.first().click();
  const source = page.locator('#viewer .source img');
  await source.evaluate(img => img.decode());
  const file = await source.evaluate(img => img.src);
  assert.equal(await page.locator('#full-art').evaluate(a => a.href), file);
  assert(await view.isHidden());
  await page.click('#crop-art');
  await page.click('#pair');
  await ready();
  assert(await source.isVisible() && await view.isVisible());
  assert(await pressed('#closeup'));
  await page.keyboard.press('ArrowRight');
  await source.evaluate(img => img.decode());
  assert.notEqual(await source.evaluate(img => img.src), file);
  assert(await view.isVisible());
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'hidden' });
  console.log('✓ Original opens first, links to its source and stays alongside the moving model');
  const snapshot = () => view.evaluate(c => {
    const thumb = document.createElement('canvas');
    thumb.width = thumb.height = 100;
    thumb.getContext('2d').drawImage(c, 0, 0, 100, 100);
    return thumb.toDataURL();
  });
  await page.uncheck('#hide');
  for (const {id, art, portrait} of selected) {
    process.stdout.write('Testing ' + id + ' ');
    await page.locator('.card[data-id="' + id + '"] .open').click();
    await ready();
    assert(await pressed('#tour'), id + ' did not start');
    const opening = await snapshot();
    await page.waitForSelector('#poses [data-state="idle"][aria-current]', { state: 'attached' });
    assert.notEqual(await snapshot(), opening, id + ' did not arrive');
    await page.click('#tour');
    await page.waitForTimeout(140);
    const idle = await snapshot();
    if (portrait) {
      await page.click('#closeup');
      await page.waitForTimeout(180);
      assert(await pressed('#closeup'));
      assert.notEqual(await snapshot(), idle, id + ' did not change framing');
    }
    await page.click('[data-mood="listening"]');
    await page.waitForTimeout(250);
    assert.notEqual(await snapshot(), idle, id + ' did not move');
    assert(await pressed('[data-mood="listening"]'));
    await page.keyboard.press('Space');
    assert(await pressed('[data-mood="thinking"]'));
    await page.click('#poses [data-state="speaking"] button');
    assert(await pressed('[data-mood="speaking"]'));
    for (const key of ['needs-you', 'approved', 'unbound']) {
      await page.click('[data-mood="' + key + '"]');
      assert(await pressed('[data-mood="' + key + '"]'));
    }
    await page.click('#summon');
    assert(await pressed('[data-mood="idle"]'));
    for (const feature of ['#move', '#night', '#far']) {
      await page.click(feature);
      assert(await pressed(feature));
    }
    if (art) {
      await page.click('#artwork');
      await page.locator('#viewer img').evaluate(img => img.decode());
      assert(await view.isHidden());
      await page.click('#artwork');
      assert(await view.isVisible());
    }
    if (await pressed('#night')) await page.click('#night');
    assert((await page.locator('#try').getAttribute('href')).includes('steward=' + id));
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'hidden' });
    console.log('✓');
  }
  await page.click('#portraits');
  const heads = studies.filter(s => s.portrait);
  assert.equal(await page.locator('.card:visible').count(), heads.length);
  await page.goto(url + heads.slice(0,3).map(s => s.id).join(',') + '&portrait=1');
  assert(await pressed('#closeup'));
  await page.waitForFunction(() => [...document.querySelectorAll('#viewer canvas')].filter(c=>c.width>300).length === 3);
  for (const key of ['listening', 'thinking', 'speaking', 'needs-you', 'approved', 'unbound', 'idle']) {
    await page.waitForSelector('[data-mood="' + key + '"][aria-pressed="true"]');
  }
  assert(!await pressed('#tour'));
  console.log('✓ Automatic sequence returns all three studies to idle');
  await page.click('[data-mood="thinking"]');
  await page.click('#tour');
  await page.click('#move');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('#tour[aria-pressed="false"]');
  assert(!await pressed('#move'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + heads[0].id + '&portrait=1');
  await ready();
  assert(!await pressed('#tour'));
  assert(await page.evaluate(() => document.querySelector('dialog').scrollWidth <= innerWidth));
  const before = await snapshot();
  await page.waitForTimeout(220);
  assert.equal(await snapshot(), before);
  await page.click('[data-mood="needs-you"]');
  await page.waitForTimeout(200);
  assert.notEqual(await snapshot(), before);
  assert.deepEqual(errors, []);
  console.log('✓ Three-way comparison and reduced-motion controls at phone width');
} finally {
  await browser.close();
}
