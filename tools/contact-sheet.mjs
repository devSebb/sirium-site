import { writeFileSync } from 'node:fs';
import { base, hall, launch, studio } from './steward-capture.mjs';

const [out, batch, mode] = process.argv.slice(2);
const faces = mode === '--faces';
const bodies = mode === '--bodies';
const live = mode === '--live';
if (!out || !batch || (mode && !faces && !bodies && !live)) throw new Error('Usage: node tools/contact-sheet.mjs <out.png> "<batch name or dated label>" [--faces|--bodies|--live]');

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
    const entries = matches.map(({ id, name, image, face, body, tall, live, pending, family, artStyle, movement, palette, agents }) =>
      ({ id, name, image, face, body, tall, live, pending, family, artStyle, movement, palette, agents }));
    return { label: batchKey(matches[0]), entries };
  }, batch);

  async function still(id, night) {
    await studio(portrait, 'solo=' + encodeURIComponent(id) + '&t=2.6&night=' + night);
    return portrait.locator('#solo').evaluate((canvas) => canvas.toDataURL());
  }

  // A concept has a single key image. Give it the whole cell, with no empty hall columns.
  if (live) for (const e of entries) {
    if (e.pending || !e.live) throw new Error('Missing live model for ' + e.id);
    delete e.image;
  }
  const conceptsOnly = entries.every((entry) => entry.image);
  if (bodies) for (const e of entries) {
    if (!e.body && !e.tall) throw new Error('Missing full figure for ' + e.id);
    e.image = e.body || e.image;
    e.tall = true;
  }
  if (faces && !entries.every(e => e.face)) throw new Error('Face sheets need a portrait frame on every illustration.');
  const perPage = conceptsOnly ? 36 : 32;
  for (let start = 0; start < entries.length; start += perPage) {
    const rows = entries.slice(start, start + perPage);
    if (conceptsOnly) await sheet.evaluate(drawConcepts, { label, rows, start, faces });
    else await drawStudies(rows);
    const path = start ? out.replace(/(\.png)?$/i, '-' + (1 + start / perPage) + '.png') : out;
    const png = await sheet.locator('#solo').evaluate((canvas) => canvas.toDataURL());
    writeFileSync(path, Buffer.from(png.split(',')[1], 'base64'));
    console.log(label, path, rows.length, conceptsOnly ? 'concepts' : 'studies');
  }

  async function drawStudies(rows) {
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
  }
} finally {
  await browser.close();
}

async function drawConcepts({ label, rows, start, faces }) {
  await Promise.all([document.fonts.load('24px Inter'), document.fonts.load('18px Tech')]);
  const canvas = document.querySelector('#solo');
  // For an interleaved set of variants keep one column per family.
  const families = [...new Set(rows.map((e) => e.family))];
  const grouped = families.length >= 3 && families.length <= 6
    && rows.every((e, i) => (e.artStyle || e.tall) && e.family === families[i % families.length]);
  const portraits = rows.every(e => e.face);
  const columns = grouped ? families.length : Math.ceil(Math.sqrt(rows.length * (portraits ? 1.25 : 1)));
  const tall = !faces && rows.every(e => e.tall);
  const width = tall ? 280 : 380;
  const height = tall ? 420 : grouped || portraits ? width : 304;
  const pitch = height + 94;
  const gap = 16;
  canvas.width = columns * (width + gap) + gap;
  canvas.height = 112 + Math.ceil(rows.length / columns) * pitch;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#211f1c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#eac68b';
  ctx.font = '19px Tech';
  ctx.fillText('SIRIUM   /   STEWARD     +     ' + (faces ? 'DETAILS' : tall ? 'FULL FIGURES' : 'CONCEPTS'), gap, 37, canvas.width - gap * 2);
  ctx.fillStyle = '#f7f1e7';
  ctx.font = '35px Inter';
  ctx.fillText(label, gap, 83, canvas.width - gap * 2);
  for (const [i, entry] of rows.entries()) {
    const x = gap + i % columns * (width + gap);
    const y = 112 + Math.floor(i / columns) * pitch;
    ctx.fillStyle = '#141313';
    ctx.fillRect(x, y, width, height);
    const img = new Image();
    img.src = entry.image;
    const ready = !entry.pending && await img.decode().then(() => true, () => false);
    if (ready && faces) {
      const [cx, cy, zoom] = entry.face;
      const side = img.width / zoom;
      const offset = (centre, span) => Math.max(0, Math.min(span - side, span * centre / 100 - side / 2));
      ctx.drawImage(img, offset(cx, img.width), offset(cy, img.height), side, side, x, y, width, height);
    } else if (ready) {
      const scale = Math.min(width / img.width, height / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, x + (width - w) / 2, y + (height - h) / 2, w, h);
    }
    ctx.fillStyle = '#eac68b';
    ctx.font = '21px Tech';
    ctx.fillText(String(start + i + 1).padStart(2, '0'), x, y + height + 31);
    ctx.fillStyle = '#f7f1e7';
    ctx.font = '25px Inter';
    ctx.fillText(entry.name, x + 42, y + height + 31, width - 42);
    ctx.fillStyle = '#c6bcae';
    ctx.font = '18px Tech';
    const details = [entry.family, entry.artStyle, entry.movement, entry.palette, entry.agents].filter(Boolean).join('  /  ');
    ctx.fillText(ready ? details || entry.id : 'In progress', x + 42, y + height + 59, width - 42);
  }
}
