// Run against the dev server. Pass a directory to review the plates before replacing public/tour.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? 'public/tour';
const base = process.env.BASE ?? 'http://localhost:5199/';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  channel: process.env.CHROME_PATH || existsSync(chromium.executablePath()) ? undefined : 'chrome',
  args: ['--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
});

// Four plates show the instrument or board from a different point on the same path.
const views = { rooms: 5.49, shop: 6.78, ideas: 7.57, doors: 8.15 };
const plates = new Map();
try {
  for (const phone of [false, true]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      deviceScaleFactor: phone ? 2 : 1,
    });
    // Keep all the plates on the same code, even if Vite announces an edit.
    await page.routeWebSocket('**/*', () => {});
    await page.goto(new URL('?still&t=0', base).href);
    await page.waitForSelector('html.live.ready #stage');
    const stops = await page.locator('section[data-stop]').evaluateAll((sections) =>
      sections.map((section) => [section.id === 'top' ? 'front' : section.id, Number(section.dataset.stop)]),
    );
    for (const [name, stop] of phone ? [['phone', 0]] : stops) {
      const data = await page.evaluate(async (t) => {
        if (!window.sirium) throw new Error('Capture requires the dev server');
        const { stage, director } = window.sirium;
        stage.setGoal(t, true);
        director.cut();
        // Read the canvas in the same frame as the render, before the browser clears its drawing buffer.
        await new Promise(requestAnimationFrame);
        const canvas = stage.renderer.domElement;
        if (stage.time !== t || stage.renderer.getContext().isContextLost()) throw new Error('Failed to render stop ' + t);
        return canvas.toDataURL('image/webp', 0.88);
      }, views[name] ?? stop);
      assert(data.startsWith('data:image/webp;base64,'));
      plates.set(name, Buffer.from(data.split(',')[1], 'base64'));
    }
    await page.close();
  }
} finally {
  await browser.close();
}

// Writing to public/ reloads the dev page, so finish both viewports first.
mkdirSync(out, { recursive: true });
for (const [name, bytes] of plates) {
  const path = join(out, name + '.webp');
  writeFileSync(path, bytes);
  console.log(path, bytes.length);
}
