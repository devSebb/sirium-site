import { writeFileSync } from 'node:fs';
import { base, hall, launch, studio } from './steward-capture.mjs';

const [out, batch] = process.argv.slice(2);
if (!out || !batch) throw new Error('Usage: node tools/contact-sheet.mjs <out.png> "<batch name or dated label>"');

const browser = await launch();
try {
  const sheet = await browser.newPage();
  const portrait = await browser.newPage({ viewport: { width: 480, height: 480 } });
  const tour = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  for (const page of [sheet, portrait, tour]) await page.routeWebSocket('**/*', () => {});
  await sheet.goto(base + '/companions.html');
  // Use the exact same discovery, ordering and concept URLs as the grid.
  const { label, entries } = await sheet.evaluate(async (batch) => {
    const { roster, batchKey, reference, production } = await import('/src/gl/candidates/roster.ts');
    const name = batch === 'reference' ? reference : batch === 'production' ? production : batch;
    const matches = roster.filter((e) => batchKey(e) === name || e.batch === name);
    const labels = new Set(matches.map(batchKey));
    if (labels.size !== 1) throw new Error('Choose one batch from ' + [...new Set(roster.map(batchKey))].join(' / '));
    return { label: batchKey(matches[0]), entries: matches.map(({ id, name, image, pending }) => ({ id, name, image, pending })) };
  }, batch);

  async function still(id, night) {
    await studio(portrait, 'solo=' + encodeURIComponent(id) + '&t=2.6&night=' + night);
    return portrait.locator('#solo').evaluate((canvas) => canvas.toDataURL());
  }

  // Keep long batches below browser canvas limits. Paint one row at a time.
  const perPage = 32;
  for (let start = 0; start < entries.length; start += perPage) {
    const rows = entries.slice(start, start + perPage);
    await sheet.evaluate(async ({ label, count }) => {
      await Promise.all([document.fonts.load('22px Inter'), document.fonts.load('15px Tech')]);
      const canvas = document.querySelector('#solo');
      canvas.width = 1200;
      canvas.height = 102 + count * 270;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#171512';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#f5eddd';
      ctx.font = '27px Inter';
      ctx.fillText(label, 20, 39, 1150);
      ctx.fillStyle = '#eac68b';
      ctx.font = '16px Tech';
      for (const [text, x] of [['STEWARD', 20], ['DAY', 208], ['NIGHT', 480], ['HALL   /   2.6', 752]]) ctx.fillText(text, x, 78);
    }, { label, count: rows.length });
    for (const [index, entry] of rows.entries()) {
      const { id, image } = entry;
      let frames = [];
      try {
        if (!entry.pending) frames = image ? [image] : [await still(id, 0), await still(id, 1), await hall(tour, id)];
      } catch (error) {
        console.warn(id, error.message);
        process.exitCode = 1;
      }
      await sheet.evaluate(async ({ entry, index, frames }) => {
        const ctx = document.querySelector('#solo').getContext('2d');
        const y = 92 + index * 270;
        ctx.fillStyle = '#f5eddd';
        ctx.font = '21px Inter';
        ctx.fillText(entry.name, 20, y + 122, 174);
        ctx.fillStyle = '#c0b3a2';
        ctx.font = '15px Tech';
        ctx.fillText(entry.id, 20, y + 148, 174);
        if (frames.length !== 3) ctx.fillText(frames.length ? 'Concept only' : 'In progress', 480, y + 130);
        for (const [i, src] of frames.entries()) {
          const img = new Image();
          img.src = src;
          try {
            await img.decode();
            const scale = Math.min((i === 2 ? 416 : 260) / img.width, 260 / img.height);
            const w = img.width * scale;
            const h = img.height * scale;
            ctx.drawImage(img, [338, 610, 960][i] - w / 2, y + 130 - h / 2, w, h);
          } catch {
            ctx.fillText('In progress', 208 + i * 272, y + 130);
          }
        }
      }, { entry, index, frames });
    }
    const path = start ? out.replace(/(\.png)?$/i, '-' + (1 + start / perPage) + '.png') : out;
    const png = await sheet.locator('#solo').evaluate((canvas) => canvas.toDataURL());
    writeFileSync(path, Buffer.from(png.split(',')[1], 'base64'));
    console.log(label, path, rows.length, 'studies');
  }
} finally {
  await browser.close();
}
