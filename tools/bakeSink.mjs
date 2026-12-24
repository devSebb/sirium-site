import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Development only: saves a bake made in the page (src/gl/bake/run.ts) under public/baked/.
 * It takes a few named files (PNG, WebP or JSON) and writes nothing anywhere else.
 * Plain JavaScript, so the site needs no Node typings to check itself.
 */
export function bakeSink() {
  return {
    name: 'sirium-bake-sink',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__bake', (request, response) => {
        if (request.method !== 'POST') {
          response.statusCode = 405;
          response.end();
          return;
        }
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const folder = join(server.config.root, 'public', 'baked');
            mkdirSync(folder, { recursive: true });
            for (const [name, base64] of Object.entries(body.files)) {
              if (!/^[a-z0-9-]+\.(png|webp|json)$/.test(name)) throw new Error(`Not a bake file: ${name}`);
              writeFileSync(join(folder, name), Buffer.from(base64, 'base64'));
            }
            // The report is for whoever baked, not for visitors: it stays out of public/.
            if (body.report) writeFileSync(join(server.config.root, 'tools', 'last-bake.json'), JSON.stringify(body.report, null, 2));
            response.end('saved');
          } catch (error) {
            response.statusCode = 400;
            response.end(String(error));
          }
        });
      });
    },
  };
}
