// Run against npm run preview. Use --tour to include wall-clock autoplay,
// or --only desktop|mobile|illustrated|assets|tour to reproduce a failure in isolation.
// Uses Chrome or Playwright Chromium. Set CHROME_PATH to use another Chromium executable.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  options: { tour: { type: 'boolean' }, only: { type: 'string' } },
  allowPositionals: true,
});
const base = new URL(positionals[0] ?? 'http://127.0.0.1:5199/');
assert(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) && base.protocol === 'http:', 'Use a local preview URL');
const suites = { desktop, mobile, illustrated, assets, tour };
if (values.only) assert(Object.hasOwn(suites, values.only), 'Select desktop, mobile, illustrated, assets or tour');

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH,
  channel: process.env.CHROME_PATH || existsSync(chromium.executablePath()) ? undefined : 'chrome',
  args: process.env.SOFTWARE_GL
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
});
const scenes = ['top', 'enter', 'see', 'ask', 'mind', 'rooms', 'shop', 'ideas', 'doors', 'yours', 'carry', 'access'];
const failures = [];
const visible = (page, selector) => page.locator(selector).waitFor({ state: 'visible' });
const scene = (page, id) => visible(page, 'html[data-scene="' + id + '"] #' + id + ' .pin.is-on:not([inert])');

async function open({ mobile = false, fallback = false, noJS = false, suffix = '', loader = false } = {}) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 960, height: 600 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: mobile ? 'reduce' : 'no-preference',
    javaScriptEnabled: !noJS, serviceWorkers: 'block',
  });
  page.setDefaultTimeout(30_000);
  page.on('pageerror', (error) => failures.push(String(error)));
  page.on('console', (message) => {
    if (!['error', 'warning'].includes(message.type())) return;
    if (fallback && /Error creating WebGL context|showing the illustrated tour without WebGL/i.test(message.text())) return;
    if (/GPU stall due to ReadPixels|preloaded .* but not used/.test(message.text())) return;
    failures.push(message.text().slice(0, 400));
  });
  page.on('response', (response) => {
    if (response.status() >= 400) failures.push(response.status() + ' ' + response.url());
  });
  // Never let a test communicate with an external service or a local POST handler.
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base.origin || request.method() !== 'GET') {
      failures.push('Unexpected ' + request.method() + ' ' + url.origin + url.pathname);
      return route.abort();
    }
    if (loader && url.pathname.endsWith('/portico.glb')) await gate;
    return route.continue();
  });
  await page.addInitScript((block) => {
    if (block) {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.startsWith('webgl') ? null : original.call(this, type, ...args);
      };
      return;
    }
    // Observe Three through its own developer-tools events. Production has no debug globals.
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.scenes = [];
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene) window.scenes.push(detail);
      if (detail.isWebGLRenderer) window.renderer = detail;
    });
    addEventListener('webglcontextlost', () => console.error('WebGL context lost'), true);
  }, fallback);
  await page.goto(new URL(suffix, base).href, { waitUntil: 'domcontentloaded' });
  try {
    if (loader) {
      await visible(page, 'html.live:not(.ready) #arrival-step');
      await visible(page, '#arrival-read');
      assert.equal(await page.locator('#arrival-read').evaluate((link) => link.search), '?read');
    }
  } finally {
    release();
  }
  if (fallback || noJS || suffix.includes('?read')) {
    await visible(page, 'html:not(.live) #court');
  } else {
    await visible(page, 'html.live.ready #stage');
    await page.locator('#arrival').waitFor({ state: 'hidden' });
    assert(await page.evaluate(() => window.renderer.info.render.frame > 0 && !window.renderer.getContext().isContextLost()));
  }
  return page;
}

async function checkSteward(page) {
  const position = await page.evaluate(() => {
    const scene = window.scenes.find((scene) => scene.getObjectByName('Aurelio'));
    if (!scene) throw new Error('Aurelio missing from the production scene');
    const figure = scene.getObjectByName('Aurelio');
    // Verify that the actual meshes made the draw list, even on a still frame.
    const { opaque, transparent, transmissive } = window.renderer.renderLists.get(scene, 0);
    const drawn = new Set([...opaque, ...transparent, ...transmissive].map((item) => item.object));
    for (const name of ['Solstice · head', 'Solstice · coat']) {
      if (!drawn.has(figure.getObjectByName(name))) throw new Error(name + ' missing from rendered Steward');
    }
    const tails = figure.getObjectByName('Aurelio · filaments');
    if (!tails?.children.some((mesh) => mesh.material?.name === 'Aurelio · silk' && drawn.has(mesh))) {
      throw new Error('Aurelio’s silk ribbons were not rendered');
    }
    return figure.matrixWorld.elements.slice(12, 15);
  });
  assert(position.every(Number.isFinite));
  return position;
}

async function checkAccess(page) {
  if (await page.isVisible('#access-form')) {
    const input = page.locator('#email');
    await input.fill('invalid');
    assert.equal(await input.evaluate((field) => field.checkValidity()), false);
    let payload;
    await page.route('**/*', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      payload = route.request().postDataJSON();
      return route.fulfill({ status: 204 });
    });
    await input.fill('tester@example.invalid');
    await page.click('#access-form button');
    await page.locator('#access-note').filter({ hasText: /received/i }).waitFor();
    assert.deepEqual(payload, { email: 'tester@example.invalid' });
    assert.equal(await input.inputValue(), '');
    console.log('✓ Simulated access request, no delivery');
  } else {
    assert.equal(await page.getAttribute('#access-form', 'hidden'), '');
    await page.click('#build-link');
    await scene(page, 'yours');
    console.log('✓ Access endpoint disabled, layout link active');
  }
}

async function desktop() {
  const page = await open({ loader: true });
  await scene(page, 'top');
  assert.deepEqual(await page.locator('section[data-act]').evaluateAll((sections) => sections.map((s) => s.id)), scenes);
  for (const hour of ['dusk', 'night', 'day']) {
    if (hour === 'night') await page.keyboard.press('n');
    else await page.click('[data-hour=' + hour + ']');
    await visible(page, 'html[data-light=' + hour + '] [data-hour=' + hour + '][aria-pressed=true]');
  }
  await page.click('#watch');
  await visible(page, 'html.playing #playback');
  await page.waitForFunction(() => scrollY > 0);
  await page.click('#playback');
  await visible(page, 'html:not(.playing)');
  await page.click('.bar .brand');
  await scene(page, 'top');
  console.log('✓ Loader, WebGL, light controls, play and pause');
  await page.click('.actions .button');
  await scene(page, 'enter');
  await page.click('#next');
  await scene(page, 'see');
  await page.click('#room-toggle');
  await page.keyboard.press('Escape');
  await visible(page, '#room-toggle[aria-expanded=false]:focus');
  await page.click('#room-toggle');
  await page.click('#room-list a[href="#doors"]');
  await scene(page, 'doors');
  await page.click('#review');
  await scene(page, 'ask');
  const before = await checkSteward(page);
  await page.click('#summon');
  await visible(page, '#summon[aria-pressed=true]');
  await page.waitForFunction((before) => {
    const figure = window.scenes.map((scene) => scene.getObjectByName('Aurelio')).find(Boolean);
    return Math.hypot(...before.map((n, i) => n - figure.matrixWorld.elements[12 + i])) > 0.1;
  }, before);
  await checkSteward(page);
  console.log('✓ Aurelio, head, coat and silk ribbons rendered before and during summon');
  await page.click('#summon');
  await visible(page, '#summon[aria-pressed=false]');
  await page.click('#approve', { delay: 65 });
  assert.equal(await page.getAttribute('#approve', 'aria-disabled'), null);
  // Hold through the state change. Software WebGL can stall the renderer for
  // longer than the nominal 850 ms before it dispatches the pointer event.
  await page.hover('#approve');
  await page.mouse.down();
  try {
    await visible(page, '#approve.done[aria-disabled=true]');
  } finally {
    await page.mouse.up();
  }
  assert.match(await page.textContent('#release-status'), /three agents/i);
  assert.equal(await page.locator('#review').evaluate((el) => el.hidden), true);
  console.log('✓ Navigation, summon and return, short tap, hold to approve, release state');
  await page.click('#next');
  await scene(page, 'mind');
  for (const [value, pattern] of [['local', /on your Mac/i], ['cloud', /cloud/i]]) {
    await page.click('[name=mind][value=' + value + '] + span');
    assert.match(await page.textContent('#model-info'), pattern);
  }
  for (const id of ['rooms', 'shop', 'ideas', 'doors', 'yours']) {
    await page.click('#next');
    await scene(page, id);
  }
  for (const [value, pattern] of [[1, /hearth/i], [0, /worktable/i]]) {
    await page.click('[name=plan][value="' + value + '"] + span');
    assert.match(await page.textContent('#plan-info'), pattern);
  }
  await page.click('#previous');
  await scene(page, 'doors');
  await page.click('a[data-step="4"]');
  await scene(page, 'carry');
  assert.match(await page.textContent('#truth'), /XR/);
  await page.click('#next');
  await scene(page, 'access');
  await checkAccess(page);
  await page.click('.bar .brand');
  await scene(page, 'top');
  assert.equal(await page.evaluate(() => document.querySelector('#stage').getContext('webgl2').getError()), 0);
  await page.close();
  console.log('✓ All chapters, AI model and room choices, XR, exit and return');
}

async function mobile() {
  const page = await open({ mobile: true, suffix: '#shop' });
  await scene(page, 'shop');
  await visible(page, 'html.still');
  await page.tap('#menu');
  await page.tap('#room-toggle');
  await page.tap('#room-list a[href="#ideas"]');
  await scene(page, 'ideas');
  await page.tap('#menu');
  await page.tap('.steps a[href="#ask"]');
  await scene(page, 'ask');
  await visible(page, '#menu[aria-expanded=false]');
  await checkSteward(page);
  await page.locator('#approve').press('Enter');
  await visible(page, '#approve.done');
  await page.tap('#playback');
  await visible(page, 'html.playing');
  await page.tap('#playback');
  await visible(page, 'html:not(.playing)');
  await page.setViewportSize({ width: 844, height: 390 });
  await scene(page, 'ask');
  await page.tap('.about');
  await scene(page, 'access');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.close();
  console.log('✓ Mobile deep link, reduced motion, touch, keyboard approval and rotation');
}

async function illustrated() {
  for (const options of [{ fallback: true }, { suffix: '?read', mobile: true }, { noJS: true }]) {
    const page = await open(options);
    assert.equal(await page.isVisible('.dock'), false);
    assert.equal(await page.isVisible('#approve'), false);
    if (options.mobile) await page.tap('#menu');
    await page.click('.steps a[href="#ask"]');
    await page.waitForFunction(() => Math.abs(document.querySelector('#ask').getBoundingClientRect().top) < 5);
    const images = page.locator('.plate');
    assert.equal(await images.count(), scenes.length - 1);
    await images.evaluateAll(async (images) => {
      for (const image of images) image.loading = 'eager';
      await Promise.all(images.map((image) => image.decode()));
    });
    await page.close();
  }
  console.log('✓ No WebGL, illustrated mobile tour, no JavaScript and every fallback plate');
}

// Simulate a missing or stalled portrait. Make only the arrival watchdog
// expire early, after the asset request. Leave browser animation and input alone.
async function assets() {
  for (const stall of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    page.on('pageerror', (error) => failures.push(String(error)));
    if (stall) await page.addInitScript(() => {
      const schedule = window.setTimeout;
      window.setTimeout = (fn, delay, ...args) => {
        if (delay === 45000) window.expireArrival = fn;
        return schedule(fn, delay, ...args);
      };
    });
    let release;
    const blocked = new Promise((resolve) => { release = resolve; });
    let requested = false;
    await page.route('**/*solstice*.webp', async (route) => {
      requested = true;
      if (stall) await blocked;
      await route.abort();
    });
    try {
      const portrait = stall && page.waitForRequest('**/*solstice*.webp', { timeout: 15000 });
      await page.goto(new URL('#ask', base).href, { waitUntil: 'domcontentloaded' });
      if (stall) {
        await portrait;
        await visible(page, 'html.live:not(.ready) #arrival-read');
        await page.evaluate(() => window.expireArrival());
        await page.waitForURL('**/?read#ask');
      }
      await visible(page, 'html:not(.live) #court');
      assert(requested);
      await page.waitForFunction(() => Math.abs(document.querySelector('#ask').getBoundingClientRect().top) < 5);
      await page.locator('#ask .plate').evaluate((image) => image.decode());
    } finally {
      release();
      await page.close();
    }
  }
  console.log('✓ Missing and stalled Aurelio portrait both recover to the illustrated Steward chapter');
}

async function tour() {
  console.log('Running full autoplay…');
  const started = Date.now();
  const page = await open();
  await page.evaluate(() => {
    const pins = [...document.querySelectorAll('.pin')];
    const report = window.report = { scenes: [], captions: [], expected: pins.length };
    function sample() {
      const current = document.documentElement.dataset.scene;
      if (current !== report.scenes.at(-1)) report.scenes.push(current);
      const index = pins.findIndex((pin) => pin.classList.contains('is-on'));
      if (index !== -1 && index !== report.captions.at(-1)) report.captions.push(index);
    }
    new MutationObserver(sample).observe(document.documentElement, { subtree: true, attributeFilter: ['data-scene', 'class'] });
    sample();
  });
  await page.click('#watch');
  await visible(page, 'html.playing');
  await page.waitForSelector('html:not(.playing)[data-scene=access]', { timeout: 480_000 });
  const report = await page.evaluate(() => window.report);
  assert.deepEqual(report.scenes, scenes);
  assert.deepEqual(report.captions, Array.from({ length: report.expected }, (_, index) => index));
  await page.close();
  console.log('✓ Full autoplay in order, ' + report.captions.length + ' passages in ' + Math.round((Date.now() - started) / 1000) + ' seconds');
}

try {
  if (values.only) await suites[values.only]();
  else {
    await desktop();
    await mobile();
    await illustrated();
    await assets();
    if (values.tour) await tour();
  }
  assert.deepEqual(failures, []);
  console.log('✓ No unexpected browser, network or GPU errors');
} finally {
  if (failures.length) console.error(failures);
  await browser.close();
}
