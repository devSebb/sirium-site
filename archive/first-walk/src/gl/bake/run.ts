import type { TradingRoom } from '../world/TradingRoom';
import { LIGHT_GROUPS } from '../world/TradingRoom';
import { LIGHT, TEXEL, type Job } from './tracer';

/**
 * Bakes a room's light and saves it. Development only: called by hand from the
 * console (`sirium.bake()`), it never runs for a visitor and is not in the build.
 *
 * It reads the room exactly as the page builds it, hands every texel of the
 * lightmap to the tracer, cleans the result, and sends the pictures to the
 * development server, which writes them under public/baked/.
 */
export interface BakeOptions {
  samples?: number;
  bounces?: number;
  /** 0 to 1: how much to smooth what noise is left. */
  smooth?: number;
  workers?: number;
  /** 'webp' (the default) is a tenth the size of 'png' and, on light this smooth, looks the same. */
  format?: 'webp' | 'png';
  /** For webp: 0 to 1. */
  quality?: number;
}

export interface BakeReport {
  texels: number;
  triangles: number;
  seconds: number;
  files: Record<string, number>;
  groups: { name: string; scale: number; mean: number }[];
}

const state = { running: false, done: 0, total: 0, note: '' };
/** How far along a bake is, for whoever is waiting on it. */
export const progress = (): typeof state => state;

function picture(canvas: HTMLCanvasElement, gw: number, gh: number): Float32Array {
  const small = document.createElement('canvas');
  small.width = gw;
  small.height = gh;
  const c = small.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(canvas, 0, 0, gw, gh);
  const data = c.getImageData(0, 0, gw, gh).data;
  const out = new Float32Array(gw * gh * 3);
  const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      // The sheet's first row is its top; a light's rows count up from its bottom edge.
      const from = ((gh - 1 - y) * gw + x) * 4;
      const to = (y * gw + x) * 3;
      for (let k = 0; k < 3; k++) out[to + k] = toLinear(data[from + k] / 255);
    }
  }
  return out;
}

export async function bake(room: TradingRoom, options: BakeOptions = {}): Promise<BakeReport> {
  if (state.running) throw new Error('A bake is already running.');
  state.running = true;
  state.done = 0;
  state.note = 'reading the room';
  const started = performance.now();
  const samples = options.samples ?? 256;
  const bounces = options.bounces ?? 5;
  const groups = LIGHT_GROUPS.length;
  const { width: W, height: H } = room.atlas;
  room.atlas.pack();

  // ---------- Triangles, and whose they are ----------
  const tris: number[] = [];
  const triSurface: number[] = [];
  const triLight: number[] = [];
  const albedo: number[] = [];
  room.surfaces.forEach((surface, index) => {
    albedo.push(...surface.albedo);
    const p = surface.geometry.getAttribute('position');
    const ix = surface.geometry.getIndex()!;
    for (let i = 0; i < ix.count; i += 3) {
      for (let v = 0; v < 3; v++) {
        const at = ix.getX(i + v);
        tris.push(p.getX(at), p.getY(at), p.getZ(at));
      }
      triSurface.push(index);
      triLight.push(-1);
    }
  });

  // ---------- Lights ----------
  const lights: number[] = [];
  const grids: number[] = [];
  room.emitters.forEach((e, k) => {
    const n = [e.eu[1] * e.ev[2] - e.eu[2] * e.ev[1], e.eu[2] * e.ev[0] - e.eu[0] * e.ev[2], e.eu[0] * e.ev[1] - e.eu[1] * e.ev[0]];
    const area = Math.hypot(n[0], n[1], n[2]);
    let gw = 0;
    let gh = 0;
    let offset = 0;
    if (e.picture) {
      gw = 48;
      gh = Math.max(1, Math.round((48 * e.picture.height) / e.picture.width));
      offset = grids.length;
      grids.push(...picture(e.picture, gw, gh));
    }
    lights.push(...e.o, ...e.eu, ...e.ev, n[0] / area, n[1] / area, n[2] / area, area, e.group, e.level, gw, gh, offset);
    const a = e.o;
    const b = [a[0] + e.eu[0], a[1] + e.eu[1], a[2] + e.eu[2]];
    const c = [b[0] + e.ev[0], b[1] + e.ev[1], b[2] + e.ev[2]];
    const d = [a[0] + e.ev[0], a[1] + e.ev[1], a[2] + e.ev[2]];
    tris.push(...a, ...b, ...c, ...a, ...c, ...d);
    albedo.push(...e.albedo);
    triSurface.push(room.surfaces.length + k, room.surfaces.length + k);
    triLight.push(k, k);
  });
  if (lights.length !== room.emitters.length * LIGHT) throw new Error('A light was written with the wrong number of fields.');

  // ---------- Texels: where each one is in the room ----------
  const owner = new Int32Array(W * H).fill(-1);
  room.atlas.charts.forEach((chart, index) => {
    for (let y = chart.y; y < chart.y + chart.h; y++) owner.fill(index, y * W + chart.x, y * W + chart.x + chart.w);
  });
  const taken = new Uint8Array(W * H);
  const cells: number[] = [];
  const records: number[] = [];
  for (const surface of room.surfaces) {
    const g = surface.geometry;
    const p = g.getAttribute('position');
    const nr = g.getAttribute('normal');
    const uv = g.getAttribute('uv1');
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i += 3) {
      const [i0, i1, i2] = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)];
      // In texel units, with a texel's centre on a whole number.
      const ax = uv.getX(i0) * W - 0.5;
      const ay = uv.getY(i0) * H - 0.5;
      const bx = uv.getX(i1) * W - 0.5;
      const by = uv.getY(i1) * H - 0.5;
      const cx = uv.getX(i2) * W - 0.5;
      const cy = uv.getY(i2) * H - 0.5;
      const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(det) < 1e-4) continue;
      const e1 = [p.getX(i1) - p.getX(i0), p.getY(i1) - p.getY(i0), p.getZ(i1) - p.getZ(i0)];
      const e2 = [p.getX(i2) - p.getX(i0), p.getY(i2) - p.getY(i0), p.getZ(i2) - p.getZ(i0)];
      const du = [0, 1, 2].map((k) => (e1[k] * (cy - ay) - e2[k] * (by - ay)) / det);
      const dv = [0, 1, 2].map((k) => (-e1[k] * (cx - ax) + e2[k] * (bx - ax)) / det);
      const xa = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.01));
      const xb = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) + 0.01));
      const ya = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.01));
      const yb = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) + 0.01));
      for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
          const cell = y * W + x;
          if (taken[cell]) continue;
          let w1 = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det;
          let w2 = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / det;
          let w0 = 1 - w1 - w2;
          if (w0 < -2e-3 || w1 < -2e-3 || w2 < -2e-3) continue;
          w0 = Math.max(w0, 0);
          w1 = Math.max(w1, 0);
          w2 = Math.max(w2, 0);
          const sum = w0 + w1 + w2;
          w0 /= sum;
          w1 /= sum;
          w2 /= sum;
          taken[cell] = 1;
          cells.push(cell);
          const at = (get: (i: number) => number): number => get(i0) * w0 + get(i1) * w1 + get(i2) * w2;
          const n = [at((j) => nr.getX(j)), at((j) => nr.getY(j)), at((j) => nr.getZ(j))];
          const nl = Math.hypot(n[0], n[1], n[2]) || 1;
          // A sample may stray half a texel, but never off the edge of its face.
          const chart = room.atlas.charts[owner[cell]];
          const stray = chart
            ? [x === chart.x ? 0 : -0.5, x === chart.x + chart.w - 1 ? 0 : 0.5, y === chart.y ? 0 : -0.5, y === chart.y + chart.h - 1 ? 0 : 0.5]
            : [0, 0, 0, 0];
          records.push(at((j) => p.getX(j)), at((j) => p.getY(j)), at((j) => p.getZ(j)), n[0] / nl, n[1] / nl, n[2] / nl, ...du, ...dv, ...stray);
        }
      }
    }
  }
  const count = cells.length;
  if (records.length !== count * TEXEL) throw new Error('A texel was written with the wrong number of fields.');
  state.total = count;
  state.note = 'tracing';

  // ---------- Trace, on every core but one ----------
  const workers = Math.max(1, Math.min(options.workers ?? (navigator.hardwareConcurrency || 4) - 1, 12));
  const base: Omit<Job, 'texels' | 'seed'> = {
    tris: new Float32Array(tris),
    triSurface: new Uint16Array(triSurface),
    triLight: new Int16Array(triLight),
    albedo: new Float32Array(albedo),
    lights: new Float32Array(lights),
    grids: new Float32Array(grids),
    groups,
    samples,
    bounces,
  };
  const all = new Float32Array(records);
  const doneBy = new Array<number>(workers).fill(0);
  const parts = await Promise.all(
    Array.from({ length: workers }, (_, w) => {
      const from = Math.floor((count * w) / workers);
      const to = Math.floor((count * (w + 1)) / workers);
      return new Promise<{ from: number; light: Float32Array; valid: Float32Array }>((resolve, reject) => {
        const worker = new Worker(new URL('./tracer.worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = (event) => reject(new Error(event.message));
        worker.onmessage = (event: MessageEvent<{ done?: number; light?: Float32Array; valid?: Float32Array }>) => {
          if (event.data.done !== undefined) {
            doneBy[w] = event.data.done;
            state.done = doneBy.reduce((a, b) => a + b, 0);
            return;
          }
          worker.terminate();
          resolve({ from, light: event.data.light!, valid: event.data.valid! });
        };
        worker.postMessage({ ...base, texels: all.slice(from * TEXEL, to * TEXEL), seed: w });
      });
    }),
  );

  // ---------- Onto the sheet ----------
  state.note = 'cleaning';
  const span = groups * 3;
  const sheet = new Float32Array(W * H * span);
  const good = new Uint8Array(W * H);
  for (const part of parts) {
    for (let i = 0; i < part.valid.length; i++) {
      // A texel most of whose samples began inside something solid is hidden: it borrows from its neighbours below.
      if (part.valid[i] < 0.25) continue;
      const cell = cells[part.from + i];
      good[cell] = 1;
      sheet.set(part.light.subarray(i * span, (i + 1) * span), cell * span);
    }
  }
  const measured = good.slice();

  // Smooth what noise is left, never across the edge of a face.
  const smooth = options.smooth ?? 0.6;
  if (smooth > 0) {
    const before = sheet.slice();
    const sum = new Float64Array(span);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const cell = y * W + x;
        if (!good[cell]) continue;
        sum.fill(0);
        let weight = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const xx = x + ox;
            const yy = y + oy;
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            const other = yy * W + xx;
            if (!good[other] || owner[other] !== owner[cell]) continue;
            const k = (ox === 0 ? 2 : 1) * (oy === 0 ? 2 : 1);
            weight += k;
            for (let c = 0; c < span; c++) sum[c] += before[other * span + c] * k;
          }
        }
        for (let c = 0; c < span; c++) sheet[cell * span + c] = before[cell * span + c] * (1 - smooth) + (sum[c] / weight) * smooth;
      }
    }
  }

  // Spread outward into hidden texels and the gaps between faces, so nothing dark bleeds in at an edge.
  for (let pass = 0; pass < 8; pass++) {
    const was = good.slice();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const cell = y * W + x;
        if (was[cell]) continue;
        let n = 0;
        const sum = new Float64Array(span);
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const xx = x + ox;
            const yy = y + oy;
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            const other = yy * W + xx;
            if (!was[other]) continue;
            n++;
            for (let c = 0; c < span; c++) sum[c] += sheet[other * span + c];
          }
        }
        if (n === 0) continue;
        for (let c = 0; c < span; c++) sheet[cell * span + c] = sum[c] / n;
        good[cell] = 1;
      }
    }
  }

  // ---------- One picture a group ----------
  state.note = 'saving';
  const exact = options.format === 'png';
  const files: Record<string, string> = {};
  const sizes: Record<string, number> = {};
  const summary: BakeReport['groups'] = [];
  const manifest = { signature: room.atlas.signature(), width: W, height: H, samples, bounces, groups: [] as { name: string; file: string; scale: number }[] };
  for (let g = 0; g < groups; g++) {
    // The brightest texels sit against the lights themselves. Let the very brightest clip, to keep the dark end fine.
    const peaks: number[] = [];
    let mean = 0;
    let n = 0;
    for (let cell = 0; cell < W * H; cell++) {
      if (!measured[cell]) continue;
      const at = cell * span + g * 3;
      const peak = Math.max(sheet[at], sheet[at + 1], sheet[at + 2]);
      peaks.push(peak);
      mean += peak;
      n++;
    }
    peaks.sort((a, b) => a - b);
    const scale = Math.max(peaks[Math.floor(peaks.length * 0.998)] ?? 1, 1e-6);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d')!;
    const image = c.createImageData(W, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const from = (y * W + x) * span + g * 3;
        // The picture's first row is the sheet's top row.
        const to = ((H - 1 - y) * W + x) * 4;
        // A different nudge for every texel, so a slow fade is carried by fine grain and never shows as steps.
        // (Only where every texel is kept exactly: grain is the one thing webp cannot afford.)
        const nudge = exact ? (52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1 : 0.5;
        for (let k = 0; k < 3; k++) {
          const v = Math.sqrt(Math.min(Math.max(sheet[from + k] / scale, 0), 1));
          image.data[to + k] = Math.min(255, Math.floor(v * 255 + nudge));
        }
        image.data[to + 3] = 255;
      }
    }
    c.putImageData(image, 0, 0);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), exact ? 'image/png' : 'image/webp', options.quality ?? 0.9));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const file = `trading-${LIGHT_GROUPS[g]}.${exact ? 'png' : 'webp'}`;
    files[file] = btoa(binary);
    sizes[file] = bytes.length;
    manifest.groups.push({ name: LIGHT_GROUPS[g], file, scale });
    summary.push({ name: LIGHT_GROUPS[g], scale, mean: mean / Math.max(n, 1) });
  }
  files['trading.json'] = btoa(JSON.stringify(manifest, null, 2));

  const report: BakeReport = { texels: count, triangles: tris.length / 9, seconds: (performance.now() - started) / 1000, files: sizes, groups: summary };
  state.note = 'done';
  state.running = false;
  // The server writes the files; the page then reloads itself to show them.
  const response = await fetch('/__bake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ files, report }) });
  if (!response.ok) throw new Error(`The development server did not save the bake: ${response.status}.`);
  return report;
}
