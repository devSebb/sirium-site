import { writeFileSync } from 'node:fs';
import { hall, launch } from './steward-capture.mjs';

const [out, id] = process.argv.slice(2);
if (!out || !id) throw new Error('Usage: node tools/shoot-hall.mjs <out.png> <id>');
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const png = await hall(page, id);
  writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'));
  console.log(id, out);
} finally {
  await browser.close();
}
