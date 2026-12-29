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

async function testPage(options) {
  const page = await browser.newPage(options);
  // A file save on a shared Vite server must not restart a hold or the full playback.
  await page.routeWebSocket((url) => url.host === base.host && url.searchParams.has('token'), () => {});
  return page;
}

async function open({ mobile = false, fallback = false, noJS = false, suffix = '', loader = false } = {}) {
  const page = await testPage({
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
    if (/solstice.*webp/i.test(url.pathname)) failures.push('Unexpected portrait request');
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
      if (detail.isScene) {
        window.scenes.push(detail);
        // Save the main camera after any reflection passes, including on a still frame.
        detail.onAfterRender = (_renderer, _scene, camera) => { detail.lastCamera = camera; };
      }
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

// Compare just the area around the line, with and without Aureole. A transparent
// or occluded mesh can make the draw list without contributing a single pixel.
async function checkSteward(page, approved = false) {
  const sample = await page.waitForFunction((approved) => {
    const scene = window.scenes.find((scene) => scene.getObjectByName('Aureole'));
    if (!scene) throw new Error('Aureole missing from the production scene');
    const figure = scene.getObjectByName('Aureole');
    const camera = scene.lastCamera;
    const { renderer } = window;
    const { opaque, transparent, transmissive } = renderer.renderLists.get(scene, 0);
    const drawn = new Set([...opaque, ...transparent, ...transmissive].map((item) => item.object));
    // The first frame of a new stroke is deliberately empty.
    if (!figure.visible || !drawn.has(figure.getObjectByName('Aureole line'))) return false;

    const gl = renderer.getContext();
    const centre = figure.localToWorld(figure.position.clone().set(0, 1.25, 0)).project(camera);
    const edge = figure.localToWorld(figure.position.clone().set(0, 1.7, 0)).project(camera);
    const size = Math.round(Math.abs(edge.y - centre.y) * gl.drawingBufferHeight);
    const x = Math.round(((1 + centre.x) * gl.drawingBufferWidth - size) / 2);
    const y = Math.round(((1 + centre.y) * gl.drawingBufferHeight - size) / 2);
    if (size < 12 || centre.z > 1 || Math.abs(centre.x) > 1 || Math.abs(centre.y) > 1) return false;
    const render = (visible) => {
      figure.visible = visible;
      renderer.render(scene, camera);
      const pixels = new Uint8Array(size * size * 4);
      gl.readPixels(x, y, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const background = render(false);
    const pixels = render(true);
    let lit = 0;
    let mint = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 1] - background[i + 1] < 30) continue;
      lit++;
      if (pixels[i + 1] - pixels[i] > 18) mint++;
    }
    if (lit < size * size * 0.01 || (approved && mint < size)) return false;
    return figure.matrixWorld.elements.slice(12, 15);
  }, approved, { polling: 150, timeout: 10_000 });
  const position = await sample.jsonValue();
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
  await checkSteward(page);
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
  await checkSteward(page);
  await page.click('#room-toggle');
  await page.keyboard.press('Escape');
  await visible(page, '#room-toggle[aria-expanded=false]:focus');
  await page.click('#room-toggle');
  await page.click('#room-list a[href="#doors"]');
  await scene(page, 'doors');
  await page.click('#review');
  await scene(page, 'ask');
  await visible(page, '#chip-steward[data-tone=waiting]');
  const before = await checkSteward(page);
  await page.click('#summon');
  await visible(page, '#summon[aria-pressed=true]');
  await page.waitForFunction((before) => {
    const figure = window.scenes.map((scene) => scene.getObjectByName('Aureole')).find(Boolean);
    return Math.hypot(...before.map((n, i) => n - figure.matrixWorld.elements[12 + i])) > 1.5;
  }, before);
  await page.locator('#chip-steward').filter({ hasText: 'Listening' }).waitFor();
  await checkSteward(page);
  console.log('✓ Aureole lit the scene and moved to listen when called');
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
  await visible(page, '#chip-steward[data-tone=approved]');
  await checkSteward(page, true);
  assert.match(await page.textContent('#release-status'), /three agents/i);
  assert.equal(await page.locator('#review').evaluate((el) => el.hidden), true);
  console.log('✓ Navigation, summon and return, short tap, hold to approve, release state');
  await page.click('#next');
  await scene(page, 'mind');
  for (const [value, pattern] of [['local', /on your Mac/i], ['cloud', /cloud/i]]) {
    await page.click('[name=mind][value=' + value + '] + span');
    assert.match(await page.textContent('#model-info'), pattern);
    await visible(page, '#chip-steward[data-tone=unbound]');
  }
  await checkSteward(page);
  for (const id of ['rooms', 'shop', 'ideas', 'doors', 'yours']) {
    await page.click('#next');
    await scene(page, id);
    await checkSteward(page);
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
  await checkSteward(page);
  await page.click('#next');
  await scene(page, 'access');
  // From the water the line would be an unreadable speck, so it must not be drawn at all.
  await page.waitForFunction(() => {
    const scene = window.scenes.find((scene) => scene.getObjectByName('Aureole'));
    const line = scene.getObjectByName('Aureole line');
    const { transparent } = window.renderer.renderLists.get(scene, 0);
    return transparent.length > 0 && !transparent.some((item) => item.object === line);
  });
  await checkAccess(page);
  await page.click('.bar .brand');
  await scene(page, 'top');
  assert.equal(await page.evaluate(() => document.querySelector('#stage').getContext('webgl2').getError()), 0);
  await page.close();
  console.log('✓ Aureole drawn in every room, AI model and room choices, XR, exit and return');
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
  await visible(page, '#chip-steward[data-tone=approved]');
  await checkSteward(page, true);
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

// A missing bronze lining is optional. A stalled load still trips the
// arrival watchdog. Expire only that timer, leaving animation and input alone.
async function assets() {
  for (const stall of [false, true]) {
    const page = await testPage({ viewport: { width: 960, height: 600 } });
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
    await page.route('**/models/portico.glb', async (route) => {
      requested = true;
      if (stall) await blocked;
      await route.abort();
    });
    try {
      const portico = stall && page.waitForRequest('**/models/portico.glb', { timeout: 15000 });
      await page.goto(new URL('#ask', base).href, { waitUntil: 'domcontentloaded' });
      if (stall) {
        await portico;
        await page.locator('#arrival-step').filter({ hasText: 'Lighting the hall' }).waitFor();
        await visible(page, 'html.live:not(.ready) #arrival-read');
        await page.evaluate(() => window.expireArrival());
        await page.waitForURL('**/?read#ask');
        await visible(page, 'html:not(.live) #court');
        await page.waitForFunction(() => Math.abs(document.querySelector('#ask').getBoundingClientRect().top) < 5);
        await page.locator('#ask .plate').evaluate((image) => image.decode());
      } else {
        await visible(page, 'html.live.ready #stage');
        await scene(page, 'ask');
      }
      assert(requested);
    } finally {
      release();
      await page.close();
    }
  }
  console.log('✓ Missing portico keeps the live chapter, stalled portico opens its illustration');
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
