import { BufferAttribute, BufferGeometry } from 'three';
import { smoothstep } from '../../math';
import { loft, smoothNormals, type Ring } from './loft';

/**
 * A carved face above a fluted, translucent lantern. The pleats hang just
 * above the ground. The separate mantle follows the same shoulder line.
 *
 * Metres, in its own space: y = 0 is the ground beneath it, the front faces +z.
 */
const HEM = 0.115;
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
  restTilt: -0.065,
  collar: 1.482,
  crown: 1.86,
} as const;

const body: Ring[] = [
  { y: HEM, w: 0.257, d: 0.177, n: 2 },
  { y: 0.62, w: 0.202, d: 0.145, n: 2.18 },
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

/** The jaw narrows beneath the cheekbones. A tilted upper vault balances the chin. */
const head: Ring[] = [
  { y: 0, w: 0.002, d: 0.002, z: 0.044 },
  { y: 0.008, w: 0.024, d: 0.035, z: 0.027 },
  { y: 0.02, w: 0.042, d: 0.056, z: 0.013 },
  { y: 0.035, w: 0.056, d: 0.068, z: -0.001 },
  { y: 0.052, w: 0.065, d: 0.079, z: -0.012 },
  { y: 0.081, w: 0.073, d: 0.09, z: -0.024 },
  { y: 0.113, w: 0.083, d: 0.098, z: -0.029 },
  { y: 0.139, w: 0.084, d: 0.102, z: -0.031 },
  { y: 0.167, w: 0.084, d: 0.105, z: -0.03 },
  { y: 0.201, w: 0.085, d: 0.104, z: -0.033 },
  { y: 0.222, w: 0.081, d: 0.093, z: -0.034 },
  { y: 0.246, w: 0.063, d: 0.073, z: -0.035 },
  { y: 0.259, w: 0.039, d: 0.046, z: -0.036 },
  { y: 0.264, w: 0.001, d: 0.001, z: -0.036 },
];

/** Each pleat is one fold out and one fold in: four faces round, so it is creased, not rippled. */
const BODY_AROUND = FIGURE.pleats * 4;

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
  const azimuth = geometry.getAttribute('around') as BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    // Shallow where they leave the chest, deepest at the hem.
    const depth = (1 - smoothstep(FIGURE.chest - 0.3, FIGURE.chest, y)) * (0.03 + 0.016 * (1 - smoothstep(HEM, 1.0, y)));
    const angle = azimuth.getX(i) * Math.PI * 2;
    const fold = 1 + depth * Math.cos(angle * FIGURE.pleats);
    const x = position.getX(i) * fold;
    const z = position.getZ(i) * fold;
    // A small twist gives the flutes a flowing edge as the figure turns.
    const turn = 0.24 * (1 - smoothstep(HEM, FIGURE.chest, y));
    const lift = (0.06 + Math.sin(angle + 0.55) * 0.054) * (1 - smoothstep(HEM, 0.86, y));
    position.setXYZ(i, x * Math.cos(turn) - z * Math.sin(turn), y + lift, x * Math.sin(turn) + z * Math.cos(turn));
  }
  position.needsUpdate = true;
  smoothNormals(geometry, heights.length - 1, BODY_AROUND + 1);
  return geometry;
}

/** A marble mask carved in shallow relief. All distances in this study are millimetres. */
function faceRelief(x: number, y: number): number {
  const bump = (u: number, v: number, w: number, h: number) =>
    Math.exp(-(((x - u) / w) ** 2 + ((y - v) / h) ** 2));
  const eye = (x - 35) / 20;
  const lid = 129 + 4 * eye + 4 * eye * eye;
  const brow = 154 + 5 * eye - 6 * eye * eye;
  // Temples, cheekbones and a concave plane below them.
  const cheeks = 6 * bump(55, 109, 23, 24) - 5 * bump(49, 76, 19, 24);
  const sockets = -9 * bump(36, 136, 26, 15) + 7 * bump(35, brow, 27, 10);
  const eyelids = 6.5 * bump(35, lid + 5, 16, 6.5) - 3 * bump(35, lid, 17, 2) + 3 * bump(35, lid - 5, 17, 5);
  // The nose is a continuous plane from the brow, with the wings modelled separately.
  const bridge = 22 * smoothstep(73, 93, y) * (1 - smoothstep(89, 173, y)) * bump(0, 132, 11, 120);
  const nose = 8 * bump(0, 92, 11, 10) + 8 * bump(13, 86, 7, 9) - 3 * bump(9, 82, 4, 4);
  // The resting seam rises a little at the corners.
  const seam = 54 + 4 * (x / 28) ** 2;
  const mouth = 4 * bump(0, 54, 32, 18) + 6 * bump(8, seam + 5, 13, 4)
    + 6.7 * bump(0, seam - 4, 20, 4.5) - 3.6 * bump(0, seam, 23, 2);
  const chin = 4 * bump(0, 22, 19, 12) - 3 * bump(0, 38, 15, 5);
  return cheeks + sockets + eyelids + bridge + nose + mouth + chin;
}

export function buildHead(distant = false): BufferGeometry {
  const around = distant ? 52 : 128;
  // One half of the vertices describe the central ±45 degrees, including the eyelids.
  const heights = [0, 0.004, 0.008, 0.014, 0.02, 0.026];
  const spacing = distant ? 6 : 2;
  for (let y = 32; y <= 164; y += spacing) heights.push(y / 1000);
  for (let y = 172; y <= 252; y += 8) heights.push(y / 1000);
  heights.push(0.259, 0.263, 0.264);
  const geometry = loft(head, {
    around,
    heights,
    sample: u => u <= 0.5 ? 0.125 + 0.5 * u : 0.375 + 1.5 * (u - 0.5),
  });
  const position = geometry.getAttribute('position') as BufferAttribute;
  const azimuth = geometry.getAttribute('around') as BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const facing = Math.sin(azimuth.getX(i) * Math.PI * 2);
    if (facing <= 0) continue;
    const x = Math.abs(position.getX(i)) * 1000;
    const y = position.getY(i) * 1000;
    const relief = faceRelief(x, y) * smoothstep(0.15, 0.64, facing);
    position.setZ(i, position.getZ(i) + relief / 1000);
  }
  smoothNormals(geometry, heights.length - 1, around + 1);
  return geometry;
}
