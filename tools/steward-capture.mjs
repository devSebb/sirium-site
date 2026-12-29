import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

export const base = new URL(process.env.BASE ?? 'http://127.0.0.1:5210').origin;

export function launch() {
  return chromium.launch({
    executablePath: process.env.CHROME_PATH,
    channel: process.env.CHROME_PATH || existsSync(chromium.executablePath()) ? undefined : 'chrome',
    args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
  });
}

export async function hall(page, id) {
  // Within a batch, keep the lighting, camera and hall assets between takes.
  const picker = page.locator('select[aria-label="Preview a Steward"]');
  if (page.url() === 'about:blank') {
    await page.goto(base + '/?steward=' + encodeURIComponent(id) + '&still&t=2.6');
    await page.waitForSelector('html.live.ready #stage');
    if (!await picker.count() || await picker.inputValue() !== id) throw new Error('No model in the hall for ' + id);
  } else {
    await picker.selectOption(id);
  }
  await page.waitForFunction((id) => [id, 'pending'].includes(document.body.dataset.steward), id);
  return page.evaluate(async (id) => {
    const { stage, director } = window.sirium;
    stage.setGoal(2.6, true);
    director.cut();
    // Read the actual tour canvas in the render frame, before the drawing buffer clears.
    await new Promise(requestAnimationFrame);
    if (document.body.dataset.steward !== id || stage.time !== 2.6 || stage.renderer.getContext().isContextLost()) {
      throw new Error('Failed to render ' + id + ' in the hall');
    }
    return stage.renderer.domElement.toDataURL('image/png');
  }, id);
}

export async function studio(page, query) {
  await page.goto(base + '/companions.html?' + query);
  await page.waitForFunction(() => ['ready', 'in progress'].includes(document.title));
  if (await page.title() !== 'ready') throw new Error('Study unavailable for ' + query);
}
