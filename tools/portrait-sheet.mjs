// Shoot the workshop's close camera without reading or changing any verdicts.
import { writeFileSync } from 'node:fs';
import { base, launch, studio } from './steward-capture.mjs';

const [, , path, ...options] = process.argv;
if (!path) throw Error('Usage: node tools/portrait-sheet.mjs <out.png> [--night] [--front]');
const night = options.includes('--night');
const front = options.includes('--front');
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 560, height: 560 } });
  await page.routeWebSocket('**/*', () => {});
  await page.goto(base + '/companions.html?portrait=1');
  const entries = await page.evaluate(async () => {
    const { roster } = await import('/src/gl/candidates/roster.ts');
    return roster.filter(e => e.portrait && !e.pending)
      .map(({id, name, artwork, image}) => ({id, name, original: !!(artwork || image)}));
  });
  const sheet = await browser.newPage();
  await sheet.routeWebSocket('**/*', () => {});
  await sheet.goto(base + '/companions.html?portrait=1');
  const groups = [true, false].map(original => ({
    title: original ? 'From the original artwork' : 'Variations',
    cols: entries.length > 36 ? 6 : original ? 4 : 3,
    rows: entries.filter(e => e.original === original),
  })).filter(g => g.rows.length);
  const gap = 18;
  const width = 1680;
  let y = 76;
  const layout = groups.map(({ title, cols, rows }) => {
    const size = Math.floor((width - (cols + 1) * gap) / cols);
    const top = y;
    y += 72 + Math.ceil(rows.length / cols) * (size + 68);
    return { title, top, size, cols, rows };
  });
  await sheet.evaluate(async ({ width, height, gap, layout, night }) => {
    await Promise.all([document.fonts.load('32px Inter'), document.fonts.load('22px Tech')]);
    const canvas = document.querySelector('#solo');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#181612';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#eac68b';
    ctx.font = '22px Tech';
    ctx.fillText('SIRIUM    /    STEWARD     +     PORTRAITS', gap, 47);
    ctx.textAlign = 'right';
    ctx.fillText(night ? 'NIGHT' : 'DAY', width - gap, 47);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff3dc';
    ctx.font = '38px Inter';
    for (const group of layout) ctx.fillText(group.title, gap, group.top + 38);
  }, { width, height: y, gap, layout, night });
  for (const { top, size, cols, rows } of layout) {
    for (const [i, { id, name }] of rows.entries()) {
      const params = new URLSearchParams({ solo: id, portrait: '1', t: '2.6', pitch: '.034', night: night ? '1' : '0' });
      if (front) {
        params.set('yaw', '0');
        params.set('mood', 'listening');
      }
      await studio(page, params.toString());
      const src = await page.locator('#solo').evaluate(c => c.toDataURL());
      const x = gap + i % cols * (size + gap);
      const y = top + 64 + Math.floor(i / cols) * (size + 68);
      await sheet.evaluate(async ({ x, y, size, src, name }) => {
        const ctx = document.querySelector('#solo').getContext('2d');
        const image = new Image();
        image.src = src;
        await image.decode();
        ctx.drawImage(image, x, y, size, size);
        ctx.font = '28px Inter';
        ctx.fillText(name, x, y + 38, size);
      }, { x, y, size, src, name });
    }
  }
  const data = await sheet.locator('#solo').evaluate(c => c.toDataURL());
  writeFileSync(path, Buffer.from(data.split(',')[1], 'base64'));
  console.log(entries.length, 'portraits saved to', path);
} finally {
  await browser.close();
}
