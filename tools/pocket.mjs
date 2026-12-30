// Build a single file for reviewing the casts offline, without access to a verdict store.
// Run with the studio server active. Pass --reuse to bundle previously rendered sheets.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';

const dir = '.vite/relight';
mkdirSync(dir, { recursive: true });
if (!process.argv.includes('--reuse')) {
  for (const [name, batch] of [['light','Light shift'], ['shift','Day shift'], ['hours','After hours']]) {
    for (const poses of [false,true]) {
      const path = resolve(dir, name + (poses ? '-poses' : '') + '.webp');
      execFileSync(process.execPath, ['tools/performances.mjs', path, batch, ...(poses ? ['--poses'] : [])], {stdio:'inherit'});
    }
  }
}
const bundle = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  // Roster metadata also references the studio's concept artwork. The portable copy
  // gets rendered sheets instead, so no external image URLs should survive bundling.
  plugins: [{
    name: 'omit-concept-art',
    enforce: 'pre',
    load(id) {
      if (id.includes('/candidates/takes/') && id.endsWith('?url')) return 'export default ""';
    },
  }],
  build: {
    write: false, target: 'es2022', modulePreload: false, assetsInlineLimit: 0,
    rolldownOptions: { input: 'src/pocket.ts', output: { format: 'iife', codeSplitting: false } },
  },
});
const chunks = bundle.output.filter(x => x.type === 'chunk');
if (chunks.length !== 1) throw Error('Expected a single inline script');
const sheet = name => readFileSync(resolve(dir, name + '.webp')).toString('base64');
const html = readFileSync('tools/pocket.html', 'utf8')
  .replace(/SHEET_((?:light|shift|hours)(?:-poses)?)/g, (_, name) => 'data:image/webp;base64,' + sheet(name))
  .replace('/* PLAYER */', () => chunks[0].code.replace(/<\/script/gi, '<\\/script'));
writeFileSync(resolve(dir, 'Sirium.html'), html);
console.log('Sirium.html', (Buffer.byteLength(html) / 1048576).toFixed(2), 'MiB');
