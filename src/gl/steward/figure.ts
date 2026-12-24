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
const HEM = 0.22;
const SHOULDER = 1.395;

export const FIGURE = {
  /** Where the pleats end, above the ground. */
  hem: HEM,
  shoulder: SHOULDER,
  /** The body fades in over this height band: the hem is never an edge. */
  fade: [HEM, HEM + 0.27] as [number, number],
  /** The pleats: how many, and the height by which they have smoothed out into the chest. */
  pleats: 24,
  chest: 1.35,
  /** The mind, in the chest. */
  core: [0, 1.245, 0.083] as [number, number, number],
  /** Where the head turns. */
  neck: 1.515,
  chin: [0, 1.535, 0.012] as [number, number, number],
  /** The head's resting tilt, radians: the crown leans back a little. */
  restTilt: -0.13,
  collar: 1.482,
  crown: 1.86,
} as const;

const body: Ring[] = [
  { y: HEM, w: 0.204, d: 0.159, n: 2 },
  { y: 0.62, w: 0.173, d: 0.128, n: 2.18 },
  { y: 0.93, w: 0.159, d: 0.11, n: 2.35 },
  { y: 1.07, w: 0.175, d: 0.111, n: 2.45 },
  { y: 1.24, w: 0.224, d: 0.123, n: 2.55 },
  { y: 1.345, w: 0.252, d: 0.115, n: 2.7 },
  { y: SHOULDER, w: 0.256, d: 0.108, n: 2.8 },
  { y: 1.423, w: 0.231, d: 0.093, n: 2.55 },
  { y: 1.46, w: 0.128, d: 0.073, n: 2.2 },
  { y: 1.482, w: 0.079, d: 0.06, n: 2 },
  { y: 1.515, w: 0.057, d: 0.051, n: 2 },
  { y: 1.567, w: 0.046, d: 0.044, n: 2 },
];

/** A Cycladic head: a long flat face, wider toward the crown, with a nose and nothing else. */
const head: Ring[] = [
  { y: 0, w: 0.003, d: 0.003, n: 2, z: 0.025 },
  { y: 0.014, w: 0.037, d: 0.04, n: 2.2, z: 0.007 },
  { y: 0.042, w: 0.059, d: 0.066, n: 2.2, front: 0.88, z: -0.008 },
  { y: 0.076, w: 0.069, d: 0.078, n: 2.35, front: 0.77, z: -0.009 },
  { y: 0.115, w: 0.082, d: 0.087, n: 2.48, front: 0.72, z: -0.01 },
  { y: 0.158, w: 0.087, d: 0.091, n: 2.35, front: 0.71, z: -0.012 },
  { y: 0.195, w: 0.091, d: 0.092, n: 2.5, front: 0.8, z: -0.016 },
  { y: 0.237, w: 0.087, d: 0.084, n: 2.45, front: 0.81, z: -0.017 },
  { y: 0.262, w: 0.064, d: 0.058, n: 2.2, front: 0.84, z: -0.017 },
  { y: 0.277, w: 0.002, d: 0.002, n: 2, z: -0.02 },
];

/** Each pleat is one fold out and one fold in: four faces round, so it is creased, not rippled. */
const BODY_AROUND = FIGURE.pleats * 4;
const HEAD_AROUND = 88;
const HEAD_ROWS = 44;

/** Rows where the form turns, and few where the pleats hang straight. */
function bodyRows(): number[] {
  const rows: number[] = [];
  for (let y = HEM; y < 1.19; y += 0.058) rows.push(y);
  for (let y = 1.2; y < SHOULDER - 0.01; y += 0.032) rows.push(y);
  for (let y = SHOULDER; y < 1.565; y += 0.0125) rows.push(y);
  rows.push(body[body.length - 1].y);
  return rows;
}

/** The pleats turn from the shoulders into the flowing hem. */
export function buildBody(): BufferGeometry {
  const heights = bodyRows();
  const geometry = loft(body, { around: BODY_AROUND, heights });
  const position = geometry.getAttribute('position') as BufferAttribute;
  const around = geometry.getAttribute('around') as BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    // Shallow where they leave the chest, deepest at the hem.
    const depth = (1 - smoothstep(FIGURE.chest - 0.3, FIGURE.chest, y)) * (0.024 + 0.027 * (1 - smoothstep(HEM, 1.0, y)));
    const angle = around.getX(i) * Math.PI * 2;
    const fold = 1 + depth * Math.cos(angle * FIGURE.pleats);
    const x = position.getX(i) * fold;
    const z = position.getZ(i) * fold;
    // A small twist gives the flutes a flowing edge as the figure turns.
    const turn = 0.29 * (1 - smoothstep(HEM, FIGURE.chest, y));
    const lift = (0.06 + Math.sin(angle + 0.55) * 0.054) * (1 - smoothstep(HEM, 0.86, y));
    position.setXYZ(i, x * Math.cos(turn) - z * Math.sin(turn), y + lift, x * Math.sin(turn) + z * Math.cos(turn));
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
  const height = 0.026;
  const tip = 0.101;
  const brow = 0.193;
  for (let i = 0; i < position.count; i++) {
    const facing = Math.sin(around.getX(i) * Math.PI * 2);
    if (facing <= 0) continue;
    const x = position.getX(i);
    const y = position.getY(i);
    const rise = smoothstep(tip - 0.022, tip, y);
    const fall = 1 - smoothstep(tip, brow, y) * 0.86;
    const end = 1 - smoothstep(brow - 0.004, brow + 0.016, y);
    const width = 0.008 + 0.005 * smoothstep(brow, tip, y);
    const ridge = Math.exp(-(x * x) / (2 * width * width));
    const cheek = Math.exp(-(((Math.abs(x) - 0.055) / 0.025) ** 2 + ((y - 0.109) / 0.03) ** 2));
    const relief = height * rise * fall * end * ridge + 0.006 * cheek;
    position.setZ(i, position.getZ(i) + relief * smoothstep(0.2, 0.75, facing));
  }
  position.needsUpdate = true;
  smoothNormals(geometry, HEAD_ROWS, HEAD_AROUND + 1);
  return geometry;
}
