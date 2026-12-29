import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const validId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
const validVerdict = (value) => [null, 'love', 'maybe', 'no'].includes(value);
const validNote = (text) => typeof text === 'string' && text.length <= 240 && !/[\r\n]/.test(text);

function install(server) {
  const root = server.config.root;
  const folder = join(root, 'workshop');
  const file = join(folder, 'verdicts.json');
  mkdirSync(folder, { recursive: true });
  if (!existsSync(file)) writeFileSync(file, '{}\n', { flag: 'wx' });

  function read() {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        !Object.entries(data).every(([id, row]) => validId(id) && validVerdict(row?.verdict) && validNote(row.note))) {
      throw new Error('Invalid workshop/verdicts.json');
    }
    return data;
  }

  server.middlewares.use(async (req, res, next) => {
    // The dedicated workshop port opens the grid. A tour query still reaches index.html.
    if (req.url === '/' && req.socket.localPort === 5210) {
      res.writeHead(302, { Location: '/companions.html' }).end();
      return;
    }
    if (req.url !== '/__workshop/verdicts') return next();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const reject = (code) => res.writeHead(code).end('{}');
    if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) return reject(403);
    try {
      if (req.method === 'GET') return res.end(JSON.stringify(read()));
      if (req.method !== 'POST') return reject(405);
      if (!req.headers.origin || req.headers['content-type'] !== 'application/json') return reject(403);
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return reject(413);
      }
      let patch;
      try { patch = JSON.parse(body); } catch { return reject(400); }
      const { id, note, verdict } = patch ?? {};
      if (!validId(id) || !existsSync(join(root, 'src/gl/candidates/takes', id + '.json')) ||
          (note === undefined && verdict === undefined) ||
          (note !== undefined && !validNote(note)) ||
          (verdict !== undefined && !validVerdict(verdict))) return reject(400);

      // No await between read and rename. A tab edits only the fields it changed.
      const data = read();
      const row = Object.hasOwn(data, id) ? data[id] : { verdict: null, note: '' };
      if (note !== undefined) row.note = note;
      if (verdict !== undefined) row.verdict = verdict;
      if (row.note || row.verdict) data[id] = row;
      else delete data[id];
      const tmp = file + '.' + process.pid + '.tmp';
      writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
      renameSync(tmp, file);
      res.end(JSON.stringify(row));
    } catch (error) {
      server.config.logger.error(String(error));
      reject(500);
    }
  });
}

export function workshop() {
  return {
    name: 'sirium-workshop',
    apply: 'serve',
    configureServer: install,
    configurePreviewServer(server) {
      if (server.config.mode === 'studio') install(server);
    },
  };
}
