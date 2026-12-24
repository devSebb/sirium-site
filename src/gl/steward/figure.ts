import { BufferAttribute, BufferGeometry } from 'three';
import { smoothstep } from '../../math';
import { loft, smoothNormals, type Ring } from './loft';

/**
 * The Steward's body: a head and narrow squared shoulders, and below them a column of
 * pleats that hangs to just above the floor and ends there, in the air. It is a lantern
 * more than a figure. It never stands on anything; it hovers, and it goes where you go.
 *
 * Metres, in its own space: y = 0 is the ground beneath it, the front faces +z.
 */
const HEM = 0.3;
const SHOULDER = 1.395;

export const FIGURE = {
  /** Where the pleats end, above the ground. */
  hem: HEM,
  shoulder: SHOULDER,
  /** The body fades in over this height band: the hem is never an edge. */
  fade: [HEM, HEM + 0.34] as [number, number],
  /** The pleats: how many, and the height by which they have smoothed out into the chest. */
  pleats: 26,
  chest: 1.3,
  /** The mind, in the chest. */
  core: [0, 1.24, 0.01] as [number, number, number],
  /** Where the head turns. */
  neck: 1.515,
  chin: [0, 1.535, 0.012] as [number, number, number],
  /** The head's resting tilt, radians: the crown leans back a little. */
  restTilt: -0.13,
  collar: 1.482,
  crown: 1.81,
} as const;

const body: Ring[] = [
  { y: HEM, w: 0.15, d: 0.122, n: 2 },
  { y: 0.62, w: 0.156, d: 0.12, n: 2.05 },
  { y: 0.98, w: 0.17, d: 0.112, n: 2.25 },
  { y: 1.2, w: 0.19, d: 0.106, n: 2.5 },
  { y: 1.32, w: 0.205, d: 0.105, n: 2.6 },
  { y: SHOULDER, w: 0.222, d: 0.098, n: 2.7 },
  { y: 1.435, w: 0.205, d: 0.084, n: 2.6 },
  { y: 1.46, w: 0.125, d: 0.066, n: 2.2 },
  { y: 1.482, w: 0.064, d: 0.054, n: 2 },
  { y: 1.515, w: 0.049, d: 0.048, n: 2 },
  { y: 1.57, w: 0.046, d: 0.046, n: 2 },
];

/** A Cycladic head: a long flat face, wider toward the crown, with a nose and nothing else. */
const head: Ring[] = [
  { y: 0, w: 0.012, d: 0.012, n: 2, front: 0.8 },
  { y: 0.012, w: 0.038, d: 0.033, n: 2.2, front: 0.78 },
  { y: 0.045, w: 0.062, d: 0.051, n: 2.3, front: 0.74 },
  { y: 0.1, w: 0.079, d: 0.061, n: 2.4, front: 0.7 },
  { y: 0.16, w: 0.089, d: 0.064, n: 2.4, front: 0.7 },
  { y: 0.215, w: 0.092, d: 0.06, n: 2.5, front: 0.72 },
  { y: 0.25, w: 0.084, d: 0.05, n: 2.5, front: 0.76 },
  { y: 0.268, w: 0.058, d: 0.036, n: 2.3, front: 0.8 },
  { y: 0.277, w: 0.012, d: 0.008, n: 2, front: 0.9 },
];

/** Each pleat is one fold out and one fold in: four faces round, so it is creased, not rippled. */
const BODY_AROUND = FIGURE.pleats * 4;
const HEAD_AROUND = 80;
const HEAD_ROWS = 40;

/** Rows where the form turns, and few where the pleats hang straight. */
function bodyRows(): number[] {
  const rows: number[] = [];
  for (let y = HEM; y < 1.19; y += 0.09) rows.push(y);
  for (let y = 1.2; y < SHOULDER - 0.01; y += 0.032) rows.push(y);
  for (let y = SHOULDER; y < 1.565; y += 0.0125) rows.push(y);
  rows.push(1.57);
  return rows;
}

/** The body: the shoulders as they were, and the pleats folded into the surface itself below the chest. */
export function buildBody(): BufferGeometry {
  const heights = bodyRows();
  const geometry = loft(body, { around: BODY_AROUND, heights });
  const position = geometry.getAttribute('position') as BufferAttribute;
  const around = geometry.getAttribute('around') as BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    // Shallow where they leave the chest, deepest at the hem.
    const depth = (1 - smoothstep(FIGURE.chest - 0.3, FIGURE.chest, y)) * (0.07 + 0.07 * (1 - smoothstep(HEM, 1.0, y)));
    const fold = 1 + depth * Math.cos(around.getX(i) * FIGURE.pleats * Math.PI * 2);
    position.setXYZ(i, position.getX(i) * fold, y, position.getZ(i) * fold);
  }
  position.needsUpdate = true;
  smoothNormals(geometry, heights.length - 1, BODY_AROUND + 1);
  return geometry;
}

/** The head, with the nose raised as one long wedge: strongest low on the face, gone by the brow. */
export function buildHead(): BufferGeometry {
  const geometry = loft(head, { around: HEAD_AROUND, rows: HEAD_ROWS });
  const position = geometry.getAttribute('position') as BufferAttribute;
  const around = geometry.getAttribute('around') as BufferAttribute;
  const height = 0.024;
  const tip = 0.098;
  const brow = 0.212;
  for (let i = 0; i < position.count; i++) {
    const facing = Math.sin(around.getX(i) * Math.PI * 2);
    if (facing <= 0) continue;
    const x = position.getX(i);
    const y = position.getY(i);
    const rise = smoothstep(tip - 0.022, tip, y);
    const fall = 1 - smoothstep(tip, brow, y) * 0.86;
    const end = 1 - smoothstep(brow - 0.004, brow + 0.016, y);
    const width = 0.0085 + 0.004 * smoothstep(brow, tip, y);
    const ridge = Math.exp(-(x * x) / (2 * width * width));
    position.setZ(i, position.getZ(i) + height * rise * fall * end * ridge * smoothstep(0.2, 0.75, facing));
  }
  position.needsUpdate = true;
  smoothNormals(geometry, HEAD_ROWS, HEAD_AROUND + 1);
  return geometry;
}
