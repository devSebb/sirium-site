import { BufferAttribute, BufferGeometry } from 'three';
import { smoothstep } from '../../math';
import { loft, smoothNormals, type Ring } from './loft';

/**
 * The Steward's body: a head and shoulders of light that taper away below the
 * chest, so it never stands on anything. It hovers, and it goes where you go.
 *
 * Metres, in its own space: y = 0 is the ground beneath it, the front faces +z.
 */
const BASE = 0.74;

export const FIGURE = {
  /** The body fades in over this height band. */
  fade: [BASE + 0.02, BASE + 0.36] as [number, number],
  /** The lines of its robe are drawn in this band. */
  pleats: [BASE + 0.04, BASE + 0.66] as [number, number],
  /** The mind, in the chest. */
  core: [0, BASE + 0.5, 0.01] as [number, number, number],
  /** Where the head turns. */
  neck: BASE + 0.775,
  chin: [0, BASE + 0.795, 0.012] as [number, number, number],
  /** The head's resting tilt, radians: the crown leans back a little. */
  restTilt: -0.13,
  collar: BASE + 0.742,
  crown: BASE + 1.07,
} as const;

const torso: Ring[] = [
  { y: BASE, w: 0.008, d: 0.008, n: 2 },
  { y: BASE + 0.08, w: 0.045, d: 0.036, n: 2 },
  { y: BASE + 0.26, w: 0.105, d: 0.072, n: 2.2 },
  { y: BASE + 0.44, w: 0.16, d: 0.098, n: 2.4 },
  { y: BASE + 0.58, w: 0.2, d: 0.106, n: 2.6 },
  { y: BASE + 0.655, w: 0.222, d: 0.098, n: 2.7 },
  { y: BASE + 0.695, w: 0.205, d: 0.084, n: 2.6 },
  { y: BASE + 0.72, w: 0.125, d: 0.066, n: 2.2 },
  { y: BASE + 0.742, w: 0.064, d: 0.054, n: 2 },
  { y: BASE + 0.775, w: 0.049, d: 0.048, n: 2 },
  { y: BASE + 0.83, w: 0.046, d: 0.046, n: 2 },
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

const AROUND = 112;
const TORSO_ROWS = 96;
const HEAD_ROWS = 72;

export function buildTorso(): BufferGeometry {
  return loft(torso, { around: AROUND, rows: TORSO_ROWS });
}

/** The head, with the nose raised as one long wedge: strongest low on the face, gone by the brow. */
export function buildHead(): BufferGeometry {
  const geometry = loft(head, { around: AROUND, rows: HEAD_ROWS });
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
  smoothNormals(geometry, HEAD_ROWS, AROUND + 1);
  return geometry;
}
