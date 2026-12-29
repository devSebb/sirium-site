import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Points,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, Follow, glow, MOODS, Spring, TONE, type Candidate, type Mood } from './kit';

// Datum. A person recorded as light, standing inside the ring that measures them.
//
// The skull and coat tails are lofted over a signed-distance body. The result is one
// surface posed by 37 bones on the GPU. The same surface is drawn as a dark veil with its
// own recorded light in raster lines and as lidar returns with a cool rim. It can be
// cut into level slabs, which is how it thinks, how it leaves and how it comes back.
// Metres throughout. +X is the figure's own left.

const { PI, sin, cos, min, max, abs, sqrt, floor, exp } = Math;
const TAU = PI * 2;
const clamp = (x: number, a = 0, b = 1) => max(a, min(b, x));
const ease = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
type V3 = [number, number, number];

// ── Distance functions ────────────────────────────────────────────────────────────────────
type Field = (x: number, y: number, z: number) => number;
function egg(x: number, y: number, z: number, a: number, b: number, c: number) {
  const p = x / a, q = y / b, r = z / c;
  const k = sqrt(p * p + q * q + r * r);
  const m = sqrt((p * p) / (a * a) + (q * q) / (b * b) + (r * r) / (c * c));
  return m < 1e-6 ? -min(a, b, c) : (k * (k - 1)) / m;
}
/** A limb: a capsule whose radius runs from r to s. */
function limb(
  x: number, y: number, z: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r: number, s: number,
) {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const px = x - ax, py = y - ay, pz = z - az;
  const t = clamp((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz));
  const dx = px - ux * t, dy = py - uy * t, dz = pz - uz * t;
  return sqrt(dx * dx + dy * dy + dz * dz) - (r + (s - r) * t);
}
/** Smooth union. */
function join(a: number, b: number, k: number) {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
}
/** Smooth intersection. */
const cut = (a: number, b: number, k: number) => -join(-a, -b, k);

// ── The body, at rest ─────────────────────────────────────────────────────────────────────
const SHOULDER: V3 = [0.168, 1.418, -0.018];
const UPPER = 0.285;
const FORE = 0.25;
const REST: V3 = [sin(0.38), -cos(0.38), 0];
const ELBOW: V3 = [SHOULDER[0] + REST[0] * UPPER, SHOULDER[1] + REST[1] * UPPER, SHOULDER[2]];
const WRIST: V3 = [ELBOW[0] + REST[0] * FORE, ELBOW[1] + REST[1] * FORE, ELBOW[2]];
const HIP: V3 = [0.088, 0.92, -0.005];
const KNEE: V3 = [0.09, 0.5, 0.008];
const ANKLE: V3 = [0.09, 0.09, -0.02];
const WAIST = 0.965; // where the bodice stops and the skirt of the coat begins
const HEM = 0.235;

const torso: Field = (x, y, z) => {
  const ax = abs(x);
  let d = egg(x, y - 1.285, z + 0.012, 0.158, 0.21, 0.118);
  d = join(d, limb(ax, y, z, 0, 1.412, -0.022, 0.165, 1.424, -0.02, 0.064, 0.046), 0.05);
  d = join(d, limb(ax, y, z, 0, 1.468, -0.034, 0.1, 1.443, -0.026, 0.058, 0.034), 0.04);
  d = join(d, egg(x, y - 1.33, z - 0.045, 0.12, 0.09, 0.07), 0.05);
  d = join(d, egg(x, y - 1.09, z + 0.006, 0.133, 0.17, 0.1), 0.07);
  d = join(d, egg(x, y - 0.945, z + 0.016, 0.172, 0.13, 0.128), 0.1);
  // Cloth hangs from the shoulder and is drawn in at the waist.
  const pull = exp(-(((y - 1.12) / 0.1) ** 2));
  return d + 0.0035 * pull * sin(y * 78 + x * 34 + z * 12) + 0.002 * sin(y * 24 - ax * 50);
};
const sleeve: Field = (x, y, z) => {
  const ax = abs(x);
  const px = ax - SHOULDER[0], py = y - SHOULDER[1];
  const along = px * REST[0] + py * REST[1];
  let d = limb(ax, y, z, ...SHOULDER, ...ELBOW, 0.054, 0.046);
  d = join(d, limb(ax, y, z, ...ELBOW, ...WRIST, 0.046, 0.041), 0.02);
  const crease = exp(-(((along - UPPER) / 0.075) ** 2)) + 0.55 * exp(-(((along - 0.5) / 0.05) ** 2));
  d += 0.0042 * crease * sin(along * 118 + z * 52);
  // Square the cuff.
  return cut(d, along - (UPPER + FORE - 0.004), 0.008);
};
const coat: Field = (x, y, z) => {
  // Outside the overlap region only one of the two fields can reach the surface.
  if (x > .255 || x < -.255) return sleeve(x, y, z);
  if (abs(x) < .075) return torso(x, y, z);
  return join(torso(x, y, z), sleeve(x, y, z), .045);
};

// Horizontal sections of the head, in millimetres. Keep the cheek, jaw angle and
// occiput independent. The last two columns describe the ridge of the nose.
const skull = [
  // y, half breadth, side plane z, front, back, bridge depth, half width
  [1534,  2, 62, 64, 59, 0, 11],
  [1537, 17, 55, 76, 27, 0, 11],
  [1543, 29, 42, 80,  3, 0, 11],
  [1551, 39, 26, 82, -19, 0, 11],
  [1561, 49, 13, 80, -43, 0, 11],
  [1571, 55,  6, 81, -60, 0, 11],
  [1581, 58,  4, 85, -73, 0, 11],
  [1591, 60,  2, 85, -83, 0, 11],
  [1600, 62,  0, 84, -91, 1, 12],
  [1605, 63, -1, 84, -94, 10, 13],
  [1609, 64, -2, 84, -96, 18, 12],
  [1614, 65, -3, 84, -98, 21, 11],
  [1620, 66, -4, 84,-100, 19, 10],
  [1630, 67, -5, 84,-103, 14, 10],
  [1641, 68, -6, 84,-106,  9, 11],
  [1651, 68, -7, 85,-108,  5, 12],
  [1660, 68, -8, 86,-109,  2, 13],
  [1670, 69, -9, 86,-109,  0, 14],
  [1683, 70,-10, 84,-108, 0, 14],
  [1700, 70,-11, 81,-105, 0, 14],
  [1714, 67,-12, 76,-101, 0, 14],
  [1731, 59,-13, 64, -90, 0, 14],
  [1745, 46,-15, 46, -75, 0, 14],
  [1754, 30,-16, 24, -55, 0, 14],
  [1759, 16,-16,  5, -37, 0, 14],
  [1761,  0,-16,-16, -16, 0, 14],
];
const bell = (x: number) => exp(-(x * x));
function portrait(u: number, v: number): V3 {
  const h = v * (skull.length - 1), i = min(floor(h), skull.length - 2), t = h - i;
  const sample = (k: number) => {
    const a = skull[max(0, i - 1)][k], b = skull[i][k], c = skull[i + 1][k], d = skull[min(skull.length - 1, i + 2)][k];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  };
  const y = sample(0);
  // Spend half the edges on the front 115 degrees, particularly the bridge.
  const angle = (u - 0.5) * TAU, a = angle - 0.50 * sin(angle);
  const c = cos(a), x = sin(a) * sample(1), ax = abs(x);
  let z = lerp(sample(2), sample(c > 0 ? 3 : 4), abs(c));
  if (c > 0) {
    const malar = 7.5 * bell((ax - 39) / 21) * bell((y - 1621) / 16);
    const orbit = 6 * bell((ax - 30) / 20) * bell((y - 1642) / 11);
    const brow = 3.5 * bell((ax - 29) / 23) * bell((y - 1658 - 0.08 * ax) / 8);
    z += ease(0, 0.5, c) * (malar - orbit + brow + sample(5) * bell(x / sample(6)));
  }
  // The swept crown stands proud of the forehead, receding at the temples.
  const growth = ease(-18, 19, hairline(x, y, z));
  const volume = growth * (4 + 15 * ease(1640, 1750, y) * ease(-15, 60, z)) * ease(1761, 1745, y);
  return [(x + sin(a) * volume) * .001, (y + growth * 13 * ease(1680, 1761, y)) * .001, (z + c * volume) * .001];
}
function hairline(x: number, y: number, z: number) {
  return y - 1563 - 143 * ease(-68, 72, z) - 9 * bell((abs(x) - 39) / 16);
}

const trouser: Field = (x, y, z) => {
  let d = limb(x, y, z, ...HIP, ...KNEE, 0.074, 0.056);
  d = join(d, limb(x, y, z, ...KNEE, ANKLE[0], 0.075, ANKLE[2], 0.06, 0.056), 0.03);
  d += 0.003 * exp(-(((y - 0.49) / 0.06) ** 2)) * sin(y * 120 + x * 40) + 0.004 * ease(0.2, 0.08, y) * sin(y * 95 + z * 20);
  return cut(d, 0.062 - y, 0.006);
};
const shoe: Field = (x, y, z) => {
  const t = clamp((z + 0.06) / 0.2);
  const d = limb(x, (y - 0.03) * (1 + 0.35 * t) + 0.03, z, 0.09, 0.036, -0.045, 0.1, 0.026, 0.125, 0.037, 0.036);
  return cut(join(d, limb(x, y, z, 0.09, 0.03, -0.02, 0.09, 0.09, -0.02, 0.038, 0.04), 0.03), 0.002 - y, 0.004);
};
const leg: Field = (x, y, z) => min(trouser(x, y, z), shoe(x, y, z));

/** The left hand in its own space: wrist at the origin, fingers up +Y, palm toward +Z. */
const FINGERS: { base: V3; dir: V3; length: number; r: number }[] = [
  { base: [-0.0285, 0.09, 0], dir: [-0.07, 0.997, 0], length: 0.071, r: 0.0084 },
  { base: [-0.0095, 0.095, -0.001], dir: [-0.015, 1, 0], length: 0.08, r: 0.0087 },
  { base: [0.0098, 0.091, 0], dir: [0.045, 0.999, 0], length: 0.073, r: 0.0082 },
  { base: [0.028, 0.081, 0.002], dir: [0.12, 0.993, 0], length: 0.057, r: 0.0072 },
];
const THUMB = { base: [-0.021, 0.022, 0.008] as V3, mid: [-0.046, 0.057, 0.017] as V3, tip: [-0.058, 0.101, 0.02] as V3 };
const hand: Field = (x, y, z) => {
  let d = limb(x * 0.78, y, z, 0, -0.045, 0, 0, 0.012, 0, 0.0185, 0.018);
  for (let i = 0; i < 4; i++) {
    const { base: b } = FINGERS[i];
    d = join(d, limb(x, y, z, b[0] * 0.55, 0.012, 0, b[0], b[1], b[2], 0.0135, 0.0098), 0.012);
  }
  d = join(d, egg(x + 0.02, y - 0.038, z - 0.009, 0.015, 0.028, 0.012), 0.012);
  d = join(d, egg(x - 0.02, y - 0.036, z - 0.006, 0.012, 0.03, 0.011), 0.012);
  let f = limb(x, y, z, ...THUMB.base, ...THUMB.mid, 0.0125, 0.0098);
  f = join(f, limb(x, y, z, ...THUMB.mid, ...THUMB.tip, 0.0098, 0.0078), 0.004);
  for (let i = 0; i < 4; i++) {
    const { base: b, dir: v, length: l, r } = FINGERS[i];
    f = min(f, limb(x, y, z, b[0], b[1], b[2], b[0] + v[0] * l, b[1] + v[1] * l, b[2], r, r * 0.78));
  }
  return join(d, f, 0.007);
};

// ── Surface nets ──────────────────────────────────────────────────────────────────────────
interface Net {
  p: number[];
  n: number[];
  index: number[];
}
/** Mesh the zero level of a field. `mirrored` fields are measured on +X only. */
function net(field: Field, lo: V3, hi: V3, h: number, mirrored = false): Net {
  const B = 4;
  const size = (i: number) => Math.ceil((hi[i] - lo[i]) / h / B) * B + 1;
  const half = mirrored ? size(0) - 1 : 0;
  const nx = mirrored ? 2 * half + 1 : size(0), ny = size(1), nz = size(2);
  const ox = mirrored ? -half * h : lo[0], oy = lo[1], oz = lo[2];
  const sy = nx, sz = nx * ny;
  const g = new Float32Array(nx * ny * nz).fill(1);
  const reach = h * B * 0.5 * 1.7321 * 1.35 + h;
  for (let kz = 0; kz < nz; kz += B)
    for (let ky = 0; ky < ny; ky += B)
      for (let kx = half; kx < nx; kx += B) {
        const d = field(ox + (kx + 1.5) * h, oy + (ky + 1.5) * h, oz + (kz + 1.5) * h);
        const near = abs(d) < reach;
        const ex = min(nx, kx + B), ey = min(ny, ky + B), ez = min(nz, kz + B);
        for (let z = kz; z < ez; z++)
          for (let y = ky; y < ey; y++)
            for (let x = kx; x < ex; x++) {
              const v = near ? field(ox + x * h, oy + y * h, oz + z * h) : d;
              g[x + y * sy + z * sz] = v;
              if (mirrored) g[2 * half - x + y * sy + z * sz] = v;
            }
      }
  const out: Net = { p: [], n: [], index: [] };
  const at = new Int32Array(nx * ny * nz).fill(-1);
  const c = new Float32Array(8);
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const o = x + y * sy + z * sz;
        let inside = 0;
        for (let i = 0; i < 8; i++) {
          c[i] = g[o + (i & 1) + ((i >> 1) & 1) * sy + (i >> 2) * sz];
          if (c[i] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let px = 0, py = 0, pz = 0, count = 0;
        for (let i = 0; i < 8; i++)
          for (let b = 1; b < 8; b <<= 1) {
            if (i & b) continue;
            const j = i | b;
            if (c[i] < 0 === c[j] < 0) continue;
            const t = c[i] / (c[i] - c[j]);
            px += (i & 1) + (b === 1 ? t : 0);
            py += ((i >> 1) & 1) + (b === 2 ? t : 0);
            pz += (i >> 2) + (b === 4 ? t : 0);
            count++;
          }
        px /= count; py /= count; pz /= count;
        // The slope of the field inside the cell is the normal.
        const X = 1 - px, Y = 1 - py, Z = 1 - pz;
        const gx = ((c[1] - c[0]) * Y + (c[3] - c[2]) * py) * Z + ((c[5] - c[4]) * Y + (c[7] - c[6]) * py) * pz;
        const gy = ((c[2] - c[0]) * X + (c[3] - c[1]) * px) * Z + ((c[6] - c[4]) * X + (c[7] - c[5]) * px) * pz;
        const gz = ((c[4] - c[0]) * X + (c[5] - c[1]) * px) * Y + ((c[6] - c[2]) * X + (c[7] - c[3]) * px) * py;
        const l = 1 / (sqrt(gx * gx + gy * gy + gz * gz) || 1);
        at[o] = out.p.length / 3;
        out.p.push(ox + (x + px) * h, oy + (y + py) * h, oz + (z + pz) * h);
        out.n.push(gx * l, gy * l, gz * l);
        // Close the quads around the three edges that meet at this cell's low corner.
        const s = c[0] < 0;
        const quad = (a: number, b: number, flip: boolean) => {
          const q = at[o], r = at[o - a], t = at[o - a - b], u = at[o - b];
          if (r < 0 || t < 0 || u < 0) return;
          if (flip) out.index.push(q, r, t, q, t, u);
          else out.index.push(q, t, r, q, u, t);
        };
        if (y > 0 && z > 0 && s !== c[1] < 0) quad(sy, sz, s);
        if (x > 0 && z > 0 && s !== c[2] < 0) quad(sz, 1, s);
        if (x > 0 && y > 0 && s !== c[4] < 0) quad(1, sy, s);
      }
  return out;
}

/** Leave out the flat face where a part was sliced off at height y, so nothing shows inside. */
function hollow(net: Net, y: number): Net {
  const index: number[] = [];
  for (let i = 0; i < net.index.length; i += 3) {
    const [a, b, c] = [net.index[i], net.index[i + 1], net.index[i + 2]];
    if (net.p[a * 3 + 1] > y || net.n[a * 3 + 1] + net.n[b * 3 + 1] + net.n[c * 3 + 1] > -2.2 || abs(net.p[a * 3]) > 0.2) index.push(a, b, c);
  }
  return { ...net, index };
}

// ── One skinned surface ───────────────────────────────────────────────────────────────────
const enum Bone { Pelvis, Spine, Chest, Neck, Head, UpperL, ForeL, UpperR, ForeR, ThighL, ShinL, FootL, ThighR, ShinR, FootR, HandL }
const HAND_BONES = 11; // the hand, then two for each finger and two for the thumb
const HAND_R = Bone.HandL + HAND_BONES;
const BONES = HAND_R + HAND_BONES;
const enum Kind { Coat, Skin, Hair, Trouser, Collar, Lining }

class Skin {
  p: number[] = []; n: number[] = []; index: number[] = [];
  bone: number[] = []; weight: number[] = [];
  /** kind, occlusion, how freely the cloth hangs, a second coordinate for pattern */
  info: number[] = [];
  private w = new Float32Array(BONES);
  private used: number[] = [];
  give(bone: number, amount: number) {
    if (amount <= 0.002) return;
    if (this.w[bone] === 0) this.used.push(bone);
    this.w[bone] += amount;
  }
  add(net: Net, rig: (x: number, y: number, z: number) => void, info: (x: number, y: number, z: number, i: number) => [number, number, number, number], mirror = false) {
    const start = this.p.length / 3;
    const m = mirror ? -1 : 1;
    for (let i = 0; i < net.p.length; i += 3) {
      const x = net.p[i], y = net.p[i + 1], z = net.p[i + 2];
      this.p.push(x * m, y, z);
      this.n.push(net.n[i] * m, net.n[i + 1], net.n[i + 2]);
      rig(x, y, z);
      if (this.used.length > 4) this.used.sort((a, b) => this.w[b] - this.w[a]);
      let sum = 0;
      for (let k = 0; k < min(4, this.used.length); k++) sum += this.w[this.used[k]];
      for (let k = 0; k < 4; k++) {
        const b = this.used[k];
        this.bone.push(b ?? 0);
        this.weight.push(b === undefined ? 0 : this.w[b] / sum);
      }
      for (const b of this.used) this.w[b] = 0;
      this.used.length = 0;
      this.info.push(...info(x, y, z, i / 3));
    }
    for (let i = 0; i < net.index.length; i += 3)
      this.index.push(start + net.index[i], start + net.index[i + (mirror ? 2 : 1)], start + net.index[i + (mirror ? 1 : 2)]);
  }
}
/** A swept sheet, wound so that +normal is outward for v rising and u running +Z → +X. */
function sheet(n: number, m: number, at: (u: number, v: number) => V3): Net {
  const p: number[] = [], index: number[] = [];
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= n; i++) {
      p.push(...at(i / n, j / m));
      if (i < n && j < m) {
        const k = j * (n + 1) + i;
        index.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return { p, index, n: Array.from(g.getAttribute('normal').array) };
}

function figure() {
  const skin = new Skin();
  const spine = (y: number, amount: number) => {
    const a = ease(0.98, 1.13, y), b = ease(1.12, 1.3, y);
    skin.give(Bone.Pelvis, (1 - a) * amount);
    skin.give(Bone.Spine, a * (1 - b) * amount);
    skin.give(Bone.Chest, a * b * amount);
  };
  const shade = (f: Field, x: number, y: number, z: number, nx: number, ny: number, nz: number, h: number) =>
    clamp(f(x + nx * h, y + ny * h, z + nz * h) / h) * 0.6 + clamp(f(x + nx * h * 2.6, y + ny * h * 2.6, z + nz * h * 2.6) / (h * 2.6)) * 0.4;

  // The bodice and sleeves of the coat.
  const upper = hollow(net((x, y, z) => cut(coat(x, y, z), WAIST - 0.02 - y, 0.001), [0, 0.86, -0.17], [0.45, 1.56, 0.17], 0.0148, true), WAIST - 0.01);
  let along = 0, armhole = 0;
  skin.add(upper, (x, y, z) => {
    const ax = abs(x), side = x > 0 ? 0 : 2;
    const px = ax - SHOULDER[0], py = y - SHOULDER[1];
    along = px * REST[0] + py * REST[1];
    armhole = ax > .255 ? 1 : ax < .075 ? 0
      : clamp((torso(x, y, z) - sleeve(x, y, z) + .012 * ease(.1, .24, along)) / .09 + .5);
    const arm = ease(0, 1, armhole);
    const fore = ease(UPPER - 0.06, UPPER + 0.06, along);
    skin.give(Bone.UpperL + side, arm * (1 - fore));
    skin.give(Bone.ForeL + side, arm * fore);
    spine(y, 1 - arm);
  }, (x, y, z, i) => {
    // The pattern lines: how far across the armhole, and how far down the sleeve.
    const ao = shade(coat, x, y, z, upper.n[i * 3], upper.n[i * 3 + 1], upper.n[i * 3 + 2], .03);
    return [Kind.Coat, ao, armhole > .5 ? min(-.001, -along) : -.001, armhole];
  });

  // The face is rigid down to the tip of the chin. Only the neck flexes.
  const rigid = () => skin.give(Bone.Head, 1);
  skin.add(sheet(88, 50, portrait), rigid, (x, y, z) =>
    [Kind.Skin, 0.93, 0, clamp(hairline(x * 1000, y * 1000, z * 1000) / 18, -.5, .5)]);
  const neck = sheet(32, 10, (u, v) => {
    const a = u * TAU;
    return [sin(a) * (.044 + .016 * (1 - v) ** 3), 1.454 + v * .146, -.029 + v * .028 + .053 * cos(a)];
  });
  skin.add(neck, (_x, y) => {
    const a = ease(1.46, 1.52, y), b = ease(1.53, 1.6, y);
    skin.give(Bone.Chest, 1 - a);
    skin.give(Bone.Neck, a * (1 - b));
    skin.give(Bone.Head, a * b);
  }, (_x, y) => [Kind.Skin, .45 + .32 * ease(1.48, 1.54, y), 0, -.5]);
  const ear = sheet(24, 12, (u, v) => {
    const a = u * TAU, b = v * PI, dy = sin(b) * cos(a);
    const helix = .0026 * bell((v - .675) / .11) * (.68 + .32 * dy);
    return [.0655 - .013 * cos(b) + .004 * dy + helix - .006 * ease(.72, .95, v),
      1.634 + .0275 * dy, -.005 + (.014 + .003 * dy) * sin(b) * sin(a) - .006 * dy];
  });
  for (const right of [false, true]) skin.add(ear, rigid, () => [Kind.Skin, .65, 0, -.5], right);

  // Legs and plain shoes.
  const limbs = net(leg, [-0.02, -0.02, -0.12], [0.2, 1.0, 0.19], 0.018);
  for (const right of [false, true]) {
    const base = right ? Bone.ThighR : Bone.ThighL;
    skin.add(limbs, (_x, y) => {
      const a = ease(0.57, 0.43, y), b = ease(0.115, 0.07, y);
      skin.give(base, 1 - a);
      skin.give(base + 1, a * (1 - b));
      skin.give(base + 2, a * b);
    }, (_x, y) => [y < 0.075 ? Kind.Lining : Kind.Trouser, 0.35 + 0.65 * ease(0.62, 0.25, y), 0, 0], right);
  }

  // Hands.
  const palm = net(hand, [-0.085, -0.05, -0.028], [0.06, 0.19, 0.04], 0.0048);
  const occlusion = new Float32Array(palm.p.length / 3);
  for (let i = 0; i < palm.p.length; i += 3) {
    occlusion[i / 3] = shade(hand, palm.p[i], palm.p[i + 1], palm.p[i + 2], palm.n[i], palm.n[i + 1], palm.n[i + 2], .008);
  }
  for (const right of [false, true]) {
    const base = right ? HAND_R : Bone.HandL;
    skin.add(palm, (x, y, z) => {
      let best = 9, which = -1, along = 0;
      for (let i = 0; i < 4; i++) {
        const { base: b, dir: v, length: l, r } = FINGERS[i];
        const d = limb(x, y, z, b[0], b[1], b[2], b[0] + v[0] * l, b[1] + v[1] * l, b[2], r, r);
        if (d < best) { best = d; which = i; along = ((x - b[0]) * v[0] + (y - b[1]) * v[1]) / l; }
      }
      const { base: a, mid: m, tip: t } = THUMB;
      const d = min(limb(x, y, z, ...a, ...m, 0.011, 0.0098), limb(x, y, z, ...m, ...t, 0.0098, 0.008));
      if (d < best && y < 0.11) {
        const u: V3 = [m[0] - a[0], m[1] - a[1], m[2] - a[2]];
        const s = ((x - a[0]) * u[0] + (y - a[1]) * u[1] + (z - a[2]) * u[2]) / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2);
        const on = ease(0.15, 0.75, s), tip = ease(0.85, 1.15, s);
        skin.give(base, 1 - on);
        skin.give(base + 9, on * (1 - tip));
        skin.give(base + 10, on * tip);
        return;
      }
      const on = ease(-0.12, 0.1, along), tip = ease(0.4, 0.56, along);
      skin.give(base, 1 - on);
      skin.give(base + 1 + which * 2, on * (1 - tip));
      skin.give(base + 2 + which * 2, on * tip);
    }, (_x, _y, _z, i) => [Kind.Skin, occlusion[i], 0, 1], right);
  }

  // The skirt of the coat: wrapped once around, open down the right thigh, fluted at the back.
  const ring: number[] = [];
  const RING = 72;
  for (let i = 0; i < RING; i++) {
    const a = (i / RING) * TAU, s = sin(a), c = cos(a);
    let r0 = 0.05, r1 = 0.3;
    for (let k = 0; k < 14; k++) {
      const r = (r0 + r1) / 2;
      if (torso(s * r, WAIST + 0.004, c * r) < 0) r0 = r;
      else r1 = r;
    }
    ring.push(r0);
  }
  const waist = (a: number) => {
    const x = ((((a / TAU) % 1) + 1) % 1) * RING, i = floor(x);
    return lerp(ring[i % RING], ring[(i + 1) % RING], x - i);
  };
  const skirt = sheet(120, 20, (u, w) => {
    const v = 1 - w; // from the hem up, so the sheet winds outward
    const fall = v ** 0.9;
    const from = -0.425 - 0.28 * v ** 1.4, to = TAU + 0.2 - 1.3 * ease(0.12, 1, v);
    const a = lerp(from, to, u);
    const s = sin(a), c = cos(a);
    const under = ease(TAU - 0.75, TAU - 0.35, a);
    const flute = abs(2 * ((((a * 24) / TAU) % 1 + 1) % 1) - 1) ** 1.5 - 0.35;
    const back = ease(0.55, -0.15, c) * 0.85 + 0.15;
    const hemR = 1 / sqrt((s / 0.212) ** 2 + (c / 0.186) ** 2);
    let r = 0.0015 + lerp(waist(a), hemR, fall) + 0.021 * flute * back * ease(0, 0.55, v);
    r -= 0.013 * under;
    // The free edge lifts away from the leg.
    r += 0.022 * exp(-(((a - from) / 0.16) ** 2)) * v;
    const hem = HEM + 0.035 * cos(a - 0.4);
    return [s * r, lerp(WAIST + 0.004, hem, v), c * r - 0.004 * v];
  });
  const span = (y: number) => clamp((WAIST - y) / (WAIST - HEM));
  skin.add(skirt, (x, y) => {
    const v = span(y), l = ease(-0.09, 0.09, x), legs = 0.68 * ease(0.02, 0.5, v);
    skin.give(Bone.Pelvis, 1 - legs);
    skin.give(Bone.ThighL, legs * l);
    skin.give(Bone.ThighR, legs * (1 - l));
  }, (_x, y, _z, i) => [Kind.Coat, 1, 0.004 + span(y), 2 + (i % 121) / 120]);

  // The collar: a standing arch, high behind the head, falling open at the throat.
  const collar = sheet(72, 14, (u, v) => {
    const a = lerp(0.3, TAU - 0.12, u);
    const back = 0.5 - 0.5 * cos(a);
    const ends = ease(0, 0.09, u) * ease(1, 0.93, u);
    const top = lerp(1.468, 1.574, ease(0.02, 0.62, back));
    const foot = lerp(1.405, 1.462, ease(0.0, 0.6, back));
    // Up the outside, over the lip, down the inside.
    const w = v < 0.5 ? v * 2 : 2 - v * 2;
    const thick = v < 0.5 ? 0.0035 : -0.0035;
    const lean = 0.004 * w + 0.006 * w * w * back;
    const rx = lerp(0.088, 0.084, w) + lean + thick, rz = lerp(0.086, 0.083, w) + lean + thick;
    return [sin(a) * rx, lerp(foot, top, w ** 0.9 * ends) - 0.02 * (1 - ends), cos(a) * rz - 0.022 - 0.004 * w];
  });
  skin.add(collar, (_x, y) => {
    skin.give(Bone.Chest, 1 - 0.35 * ease(1.47, 1.6, y));
    skin.give(Bone.Neck, 0.35 * ease(1.47, 1.6, y));
  }, (_x, y, _z, i) => {
    const v = floor(i / 73) / 14;
    return [Kind.Collar, v > 0.5 ? 0.25 + 0.5 * ease(1.45, 1.59, y) : 0.9, 0, 1 - abs(v * 2 - 1)];
  });

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(skin.p), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(skin.n), 3));
  g.setAttribute('bone', new BufferAttribute(new Float32Array(skin.bone), 4));
  g.setAttribute('weight', new BufferAttribute(new Float32Array(skin.weight), 4));
  g.setAttribute('info', new BufferAttribute(new Float32Array(skin.info), 4));
  g.setIndex(skin.index);
  return g;
}

/** Lidar returns: points scattered evenly over the surface, closer together on face and hands. */
function returns(g: BufferGeometry, count: number) {
  const index = g.getIndex()!.array;
  const names = ['position', 'normal', 'bone', 'weight', 'info'] as const;
  const src = names.map((k) => g.getAttribute(k).array as Float32Array);
  const p = src[0], info = src[4];
  const total = new Float32Array(index.length / 3 + 1);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const k = info[index[t] * 4];
    total[t / 3 + 1] = total[t / 3] + area * (k === Kind.Skin ? 3.4 : k === Kind.Hair ? 2 : 1);
  }
  const out = names.map((_, i) => new Float32Array(count * (i < 2 ? 3 : 4)));
  const seed = new Float32Array(count);
  let state = 7;
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
  let t = 0;
  for (let i = 0; i < count; i++) {
    const goal = ((i + random()) / count) * total[total.length - 1];
    while (total[t + 1] < goal) t++;
    let r = random(), s = random();
    if (r + s > 1) { r = 1 - r; s = 1 - s; }
    const a = index[t * 3], b = index[t * 3 + 1], c = index[t * 3 + 2];
    for (let k = 0; k < 5; k++) {
      const w = k < 2 ? 3 : 4;
      for (let j = 0; j < w; j++)
        out[k][i * w + j] = k < 2
          ? src[k][a * w + j] * (1 - r - s) + src[k][b * w + j] * r + src[k][c * w + j] * s
          : src[k][a * w + j];
    }
    seed[i] = random();
  }
  const cloud = new BufferGeometry();
  names.forEach((k, i) => cloud.setAttribute(k, new BufferAttribute(out[i], i < 2 ? 3 : 4)));
  cloud.setAttribute('seed', new BufferAttribute(seed, 1));
  return cloud;
}

// ── Light ─────────────────────────────────────────────────────────────────────────────────
const PITCH = 0.043; // one section slab
const COOL = new Color(0x4fb7c9); // the teal counter-light

function light(bones: Matrix4[]) {
  const u = {
    bones: { value: bones },
    time: { value: 0 },
    night: { value: 0 },
    pixel: { value: 0.002 }, // metres per pixel at one metre
    open: { value: 0 }, // sections coming apart
    sparse: { value: 0 }, // one section in three
    tear: { value: 0 }, // lost registration
    rise: { value: 2 }, // the height the scan has reached
    voice: { value: 0 },
    listen: { value: 0 }, yes: { value: 0 },
    heart: { value: 1 }, // the light held in the chest
    hem: { value: new Vector4() }, // swing x, z, flutter, lift
    wake: { value: new Vector3() }, // where the light trails when it moves
    gaze: { value: new Vector3() }, // yaw, pitch, lids
    pulse: { value: new Vector2(-1, 0) }, // height and strength of the mint pass
    level: { value: 1 },
    lamp: { value: new Vector4() }, // where the question floats, and how bright
    lampTint: { value: new Color(TONE.amber) },
    ink: { value: new Color(TONE.ink).lerp(new Color(TONE.violet), 0.12).lerp(COOL, 0.025) },
    gold: { value: new Color(TONE.light).lerp(new Color(TONE.lightHot), 0.16) },
    hot: { value: new Color(TONE.lightHot) },
    cool: { value: COOL },
    mint: { value: new Color(TONE.mint) },
  };
  const common = /* glsl */ `
    uniform mat4 bones[${BONES}];
    uniform float time, open, sparse, tear, rise, pixel;
    uniform vec4 hem;
    attribute vec4 bone, weight, info;
    varying vec3 vBind, vN, vPosed, vRay;
    varying vec4 vView, vInfo;
    varying float vLost, vScan;
    float hash(float x){ return fract(sin(x * 12.9898) * 43758.5453); }
    vec3 posed() {
      mat4 m = bones[int(bone.x)] * weight.x + bones[int(bone.y)] * weight.y
             + bones[int(bone.z)] * weight.z + bones[int(bone.w)] * weight.w;
      vec3 q = (m * vec4(position, 1.)).xyz;
      vN = normalize(mat3(m) * normal);
      float c = info.z;
      if (c > 0.) {
        float a = atan(position.x, position.z);
        q.xz += hem.xy * c * c;
        q += vN * hem.z * c * sin(a * 3. + position.y * 7. - time * 1.7) * .012;
        q.y += hem.w * c * c;
      }
      vPosed = q;
      vScan = q.y;
      // The scanner runs from the cuff to the fingertips even on a hanging hand.
      if (info.x == 1. && position.y < .3) {
        float wrist = bone.x < ${HAND_R}. ? bones[${Bone.HandL}][3].y : bones[${HAND_R}][3].y;
        vScan = max(q.y, wrist + position.y * .48);
      }
      // Slabs drift out of register around the spine.
      float slab = floor(q.y / ${PITCH} * .5);
      float loose = open * (1. - smoothstep(.15, .7, info.w)) * step(info.x, .1) * smoothstep(.75, 1.15, q.y);
      vec2 off = vec2(sin(slab * 1.9 + time * .8), cos(slab * 2.7 - time * .63));
      q.xz += off * .018 * loose;
      // Bands of the raster lose their place.
      float band = floor(q.y * 44.);
      float h = hash(band + floor(time * 21.) * 3.1);
      vLost = step(1. - tear * .62, h) * (1. - smoothstep(1.405, 1.53, q.y));
      q.x += vLost * (hash(band * 1.7 + floor(time * 21.)) - .5) * .09 * tear;
      q.xz *= min(1., .589 / max(.001, length(q.xz)));
      return q;
    }`;
  const cutGlsl = /* glsl */ `
    // Which light is missing here: between slabs, above the scan, or dropped.
    float hash(float x){ return fract(sin(x * 12.9898) * 43758.5453); }
    float apart;
    float section(out float lip) {
      float y = vPosed.y / ${PITCH};
      float slab = floor(y), f = fract(y);
      float skip = sparse * step(.5, mod(slab, 3.));
      float low = .74 * pow(1. - smoothstep(.02, .86, vPosed.y), 1.25);
      float coat = (1. - step(.1, vInfo.x)) * smoothstep(.74, .96, vPosed.y);
      float arm = step(vInfo.z, 0.) * smoothstep(.35, .75, vInfo.w);
      float tier = coat * (1. - sparse);
      float split = coat * (.27 + .84 * open) * (1. - arm * min(1., 1.2 * open));
      // Open every other joint above the waist. Keep the contour clipped
      // to an integral multiple of the base pitch, even through a blend.
      float fine = .5 - abs(f - .5);
      float broad = 1. - abs(fract(y * .5) * 2. - 1.);
      float gap = max(low, max(sparse * .72, skip * 1.02));
      apart = smoothstep(0., .18, max(gap, split));
      lip = min(fine - gap * .5 + tier, broad - split * .5 + (1. - coat));
      return lip;
    }`;
  const vertexShader = common + /* glsl */ `
    void main() {
      vec3 q = posed();
      vInfo = info; vBind = position;
      vView = modelViewMatrix * vec4(q, 1.);
      vRay = transpose(mat3(modelViewMatrix)) * vView.xyz; // the root may be scaled evenly
      gl_Position = projectionMatrix * vView;
    }`;
  const head = /* glsl */ `
    uniform float time, night, pixel, open, sparse, tear, rise, voice, listen, level, yes;
    uniform vec3 ink, gold, hot, cool, mint, gaze;
    uniform vec2 pulse;
    uniform float heart;
    uniform vec4 lamp;
    uniform vec3 lampTint;
    varying vec3 vBind, vN, vPosed, vRay;
    varying vec4 vView, vInfo;
    varying float vLost, vScan;
    ${cutGlsl}
    float clip() {
      float lip;
      if (section(lip) < 0.) discard;
      if (vScan > rise + .003 * sin(vPosed.x * 60. + time * 9.)) discard;
      return lip;
    }`;
  const mask = new ShaderMaterial({
    uniforms: u,
    forceSinglePass: true,
    vertexShader,
    fragmentShader: head + 'void main(){ clip(); gl_FragColor = vec4(0.); }',
    colorWrite: false,
    transparent: true, // sorted with the light, after the hall behind it is painted
    side: DoubleSide,
  });
  const body = new ShaderMaterial({
    uniforms: u,
    forceSinglePass: true,
    vertexShader,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    side: DoubleSide,
    fragmentShader: head + /* glsl */ `
    float square(float x) { return x * x; }
    // What is inside the glass: level sections of light threaded on the spine, marched so they
    // hold their place as you walk past.
    float inside(vec3 p, vec3 dir, float px) {
      float sum = 0.;
      float jitter = hash(gl_FragCoord.x * .71 + gl_FragCoord.y * 1.37);
      float soft = max(px * .9, .0016);
      for (int i = 0; i < 14; i++) {
        vec3 q = p + dir * (float(i) + .3 + .7 * jitter) * .019;
        float h = q.y - 1.0;
        // The section narrows at the waist and fills the ribs, a hand's width inside the coat.
        float wide = .1 + .026 * smoothstep(.1, .28, h) + .03 * (1. - smoothstep(-.08, .06, h)) - .06 * smoothstep(.36, .46, h);
        float rad = length(vec2(q.x, (q.z + .008) * 1.42));
        vec3 a = q - vec3(0., 1.29, .01);
        float glowing = .035 + .91 * exp(-dot(a * vec3(1., .8, 1.), a) * 46.) + .18 * exp(-dot(a.xz, a.xz) * 160.);
        float disc = (1. - smoothstep(wide * .35, wide, rad)) * .5;
        float ring = exp(-square((rad - wide) / .0045)) * .55;
        float pitch = mix(${(PITCH / 2).toFixed(4)}, ${PITCH}, step(.0062, px));
        float y = abs(fract(q.y / pitch + .5 - time * .05) - .5) * pitch;
        float sheet = 1. - smoothstep(soft * .4, soft * 1.6, y);
        float beat = 1. + voice * 1.6 * sin(q.y * 60. - time * 14.);
        sum += sheet * (disc + ring) * glowing * beat * min(1., .0036 / soft) + exp(-dot(a, a) * 80.) * (.028 + .06 * voice);
      }
      return sum;
    }
    void main() {
      float lip = clip();
      vec3 N = normalize(vN);
      float k = floor(vInfo.x + .5);
      if (k == 1. && vInfo.w < .7) k = vBind.y < 1.497 ? 5. : vInfo.w > 0. ? 2. : 1.;
      bool inner = !gl_FrontFacing;
      vec3 M = N; // the recorded light belongs to the recording, so it turns with the figure
      if (inner) M = -M;
      vec3 eyeN = normalize(cross(dFdx(vView.xyz), dFdy(vView.xyz)));
      float facing = clamp(abs(dot(eyeN, normalize(vView.xyz))), 0., 1.);
      float px = pixel * -vView.z;

      vec3 beam = normalize(vec3(-.62, .5, .6));
      vec3 eyeward = -normalize(vRay);
      if (k == 1.) beam = normalize(beam + eyeward * .65 + vec3(eyeward.z, 0., -eyeward.x) * -.17);
      float key = max(0., dot(M, beam));
      float fill = max(0., dot(M, normalize(vec3(.1, .1, 1.))));
      float under = max(0., -M.y * .8 + .3 * M.z) * (1. - smoothstep(.05, 1.1, vPosed.y));
      float back = pow(max(0., dot(M, normalize(vec3(.9, .22, -.32)))), 1.5);
      float ao = mix(k == 1. ? .3 : .15, 1., vInfo.y);
      float cloth = 1., glassy = 1.;
      if (k == 0.) { cloth = .07; }
      if (k == 1.) { cloth = .74; glassy = 0.; }
      if (k == 2.) { cloth = .14; glassy = .35; }
      if (k == 3.) cloth = .1;
      if (k == 4.) cloth = .22;
      if (k == 5.) cloth = .14;
      float lum = (1.05 * pow(key, k == 1. ? 2.3 : 2.6) + (k == 1. ? .06 : .05) * fill + .6 * under) * ao * cloth;

      // Raster: line weight carries the tone, and the pitch keeps to a few pixels at any distance.
      float want = max(px * 3.4, .003);
      float oct = log2(want / .003), lo = floor(oct), mixer = smoothstep(.35, .65, oct - lo);
      float p1 = .003 * exp2(lo), p2 = p1 * 2.;
      float y = vPosed.y - time * .006;
      float duty = clamp(.34 + lum * .8, .12, .95);
      float l1 = 1. - smoothstep(duty * .5 - .3 * px / p1 - .04, duty * .5 + .3 * px / p1 + .04, abs(fract(y / p1) - .5));
      float l2 = 1. - smoothstep(duty * .5 - .3 * px / p2 - .04, duty * .5 + .3 * px / p2 + .04, abs(fract(y / p2) - .5));
      float lines = mix(l1, l2, mixer);
      // Every slab boundary is a drawn section, so the figure keeps its level lines when closed.
      float secA = abs(fract(vPosed.y / ${PITCH} * 2. + .5) - .5) * ${PITCH} * .5;
      float secB = abs(fract(vPosed.y / ${PITCH} + .5) - .5) * ${PITCH};
      float far = smoothstep(.0018, .003, px);
      float lw = .0005 + max(px * 1.1, .0009);
      float level_ = mix(1. - smoothstep(.0005, lw, secA), 1. - smoothstep(.0005, lw, secB), far) * (1. - apart);
      if (k == 1.) glassy = .0;

      float phase = fract(vPosed.y * .42 - time * .11 + .62);
      float sweep = pow(phase, 5.);
      level_ *= .16 + 1.25 * sweep;
      float rim = pow(1. - facing, 3.2);
      lines = mix(.55, lines, k == 1. ? .0 : .35);
      // Dim light goes cool and thin, not brown: this is a projection, not a painted surface.
      vec3 lit = mix(mix(cool, hot, .5) * .8, gold, smoothstep(.02, .22, lum));
      vec3 c = ink * .34;
      c += lit * lum * (.55 + .72 * lines) + hot * pow(lum, 2.6) * .55;
      c += gold * sweep * (.012 + .3 * lum) * glassy;
      c += (gold * (.12 + 1.5 * lum + .5 * rim) + cool * back * .6) * level_ * glassy;
      c += cool * (back * (.34 + .34 * lines) + rim * .3 * smoothstep(-.2, .7, M.x)) * ao;
      c += (gold * 1.05 + hot * .35) * rim * (1. - smoothstep(-.5, .5, M.x)) * mix(.4, 1., ao);
      float alpha = mix(.88, .84, night) + .12 * rim + (k == 1. ? .1 : 0.);

      // The one bright line: where the coat closes.
      float seam = 1e3;
      if (k == 0. && vInfo.z < 0. && vBind.z > 0. && abs(vBind.x) < .2) {
        float t = clamp((1.44 - vBind.y) / (1.44 - ${WAIST}), 0., 1.);
        seam = vBind.x - mix(.052, -.0505, pow(t, .72));
      }
      if (k == 0. && vInfo.z > 0.) seam = (vInfo.w - 2.) * 1.35 - .004;
      if (k == 0. && vInfo.z < 0. && vBind.z < 0.) seam = abs(vBind.x) + .0006;
      if (k == 0. && vInfo.z > 0. && vBind.z < 0. && abs(vBind.x) < .05) seam = min(seam, abs(vBind.x) + .0006);
      if (k == 4.) seam = (1. - vInfo.w) * .1 - .002;
      float line = 1. - smoothstep(.0014, .0014 + max(px * 1.3, .0012), abs(seam));
      float halo = exp(-abs(seam) * 60.) * (k == 0. ? .2 : .06);
      c += mix(hot * .85 + gold * .3, mint * 1.2, yes) * line * (.85 + voice * .5) + gold * halo * (.7 + voice);

      if (k == 0. && vInfo.z < 0.) {
        float t = 1. - smoothstep(0., .9, abs(vInfo.w - .5) / max(fwidth(vInfo.w), .008) * .8);
        float cuff = 1. - smoothstep(.0006, .0006 + max(px, .0008), abs(-vInfo.z - ${(UPPER + FORE - 0.032).toFixed(4)}));
        c += mix(gold, mint * 1.6, yes) * max(t * .3, cuff * .7) * (.5 + .5 * ao);
      }
      if (k == 0.) c += gold * .4 * (1. - smoothstep(.0005, .0005 + max(px, .0007), abs(abs(seam) - .0085))) * step(seam, 1.) * step(px, .0022);

      // The question in the palm is a real lamp: it lights the hand, the coat and the face.
      vec3 toLamp = lamp.xyz - vPosed;
      float reach = dot(toLamp, toLamp);
      c += lampTint * lamp.w * (.25 + .75 * max(0., dot(M, normalize(toLamp)))) * (k == 1. ? .8 : .42) / (1. + reach * 34.);

      // Two illuminated cuts under the orbit. A moving caustic carries the gaze.
      if (k == 1. && vBind.y > 1.53 && vBind.z > .035) {
        float x = abs(vBind.x), s = x - .031, w = max(px * .65, .00055);
        float y = vBind.y - 1.642 - .012 * s + 9. * s * s;
        float lid = 1. - smoothstep(.010, .019, abs(s));
        float shade = exp(-s*s/.00045 - y*y/.000085);
        c *= 1. - .82 * shade;
        c *= 1. - .88 * lid * (1. - smoothstep(.001, .002 + w, abs(y)));
        float dx = vBind.x - sign(vBind.x) * .031 - gaze.x * .014;
        float dy = y + gaze.y * .003;
        float bar = exp(-dx*dx/.000080) * lid;
        float slit = 1. - smoothstep(.0004, .00085 + w, abs(dy));
        c += gold * slit * (.12 * lid + bar * .49) * gaze.z;
        c += hot * exp(-(dx*dx + dy*dy)/(.000005 + w*w*.42)) * gaze.z * 1.38;
        float mouth = vBind.y - 1.581 - 6.5 * x*x;
        c *= 1. - .52 * exp(-mouth*mouth/.000002 - x*x/.00033);
        c += gold * .18 * exp(-square((mouth+.004)/.002) - x*x/.00019);
        float arc = vBind.y - 1.642 + 9. * s*s - .024 * s;
        float brow = exp(-square((arc - .013)/.003) - s*s/.00034);
        c *= 1. - .39 * brow;
      }
      if (k == 1. && vBind.y > 1.50) {
        float temple = smoothstep(.038, .071, abs(vBind.x));
        float contour = abs(fract((vBind.y - .003 * sin(vBind.x*30.)) / .008) - .5);
        float etch = 1. - smoothstep(.04, .04 + max(.06, px * 115.), contour);
        c = mix(c, ink + cool * .04, (.17 + .21 * temple) * (1. - rim));
        c += (gold * .085 + cool * back * .2) * etch * temple * (1. - smoothstep(.002,.005,px));
        c += (gold * .36 + cool * back * .7) * pow(max(0., 1. - abs(dot(N,eyeward))), 2.);
      }
      if (k == 2.) {
        float strand = pow(.5 + .5 * sin(atan(vBind.x, vBind.y - 1.64) * 74. + sin(vBind.z * 40.) * 1.4), 2.);
        float sheen = exp(-square((M.y - .72 + M.z * .12) * 5.));
        c += gold * (sheen * .55 + .3 * lum + .05) * strand;
      }

      if (k == 0. && !inner && vBind.y > .5) {
        float torso_ = vInfo.z < 0. ? 1. - smoothstep(.35, .6, vInfo.w) : 1.;
        torso_ *= smoothstep(.5, .98, vBind.y) * heart;
        if (torso_ > .01) {
          float g = inside(vBind, normalize(vRay), px) * torso_ * (1. - .96 * open);
          c += mix(gold * .62 + hot * .12, lampTint * .7, min(1., lamp.w) * .6) * g * (.8 + .5 * night);
        }
      }
      // Inside of the slabs: the cut face is flat, bright light.
      if (inner && k != 4.) c = mix(ink * .5, gold * .5, .8 * apart) * (.7 + .3 * lines);
      float edge = (1. - smoothstep(0., .075, lip)) * mix(1., .25, step(fract(vPosed.y / ${PITCH}), .5) * (1. - sparse)) * apart;
      c += (gold * .62 + hot * .12) * edge * mix(1., .75, back);

      if (k == 1. && vBind.y < .3) c += gold * (.115 + .31 * open * smoothstep(1.24, 1.5, vPosed.y));
      // In thought the sleeve is a solid dark diagonal against the exposed sections.
      if (k == 0. && vInfo.z < -.15 && vBind.x > .16) {
        float rimLight = pow(1. - facing, 1.4);
        c += open * (cool * rimLight * .8 + gold * .38 * smoothstep(.4, .52, -vInfo.z));
      }
      // Voice leaves the breastbone in rings. Attention climbs to the ear.
      float d = distance(vPosed, vec3(0., 1.33, .1));
      c += gold * voice * pow(.5 + .5 * sin(d * 74. - time * 13.), 8.) * exp(-d * 4.) * .6;
      c += cool * listen * (k == 1. ? .25 : 1.) * pow(.5 + .5 * sin(vPosed.y * 30. - time * 3.2), 14.) * .3 * smoothstep(.3, 1.5, vPosed.y);

      float front = 1. - smoothstep(0., .084, rise - vScan);
      c += (gold * .8 + hot * .3) * front * front * (inner ? .35 : 1.);
      float pass = exp(-square((vPosed.y - pulse.x) * 13.)) * pulse.y;
      c = mix(c, mint * (.35 + 1.1 * lum + .5 * lines + rim), clamp(pass, 0., .92));
      c = mix(c, mint * (lum + .46 * rim + .4 * line + .35 * edge + .04) + .4 * c, yes * .64 * step(k, .1));
      c += gold * vLost * tear * .35;
      c *= 1. + .12 * night;

      float hum = .965 + .035 * sin(time * 31. + vPosed.y * 5.);
      float power = level * hum;
      gl_FragColor = vec4(c, clamp(alpha, 0., 1.) * min(1., level * 1.1));
      #include <colorspace_fragment>
      gl_FragColor.rgb *= power * mix(1., gl_FragColor.a, .25);
    }`,
  });
  const cloud = new ShaderMaterial({
    uniforms: { ...u, density: { value: 1 } },
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    vertexShader: common + /* glsl */ `
      uniform float night, density, level;
      uniform vec3 wake, gold, hot, cool;
      attribute float seed;
      varying vec4 vC;
      void main() {
        vec3 q = posed();
        // A scanner reads in level rings, so the returns line up.
        q.y += (floor(q.y / .00716 + .5) * .00716 - q.y) * step(q.y, rise);
        q += vN * .0015;
        float y = vPosed.y / ${PITCH};
        float slab = floor(y);
        // Returns that have lost their surface: above the scan, between slabs, or left behind.
        float above = smoothstep(0., .08, vScan - rise);
        float lost = above;
        float lag = pow(seed, 3.) * (1. - .45 * smoothstep(.4, 1.6, q.y));
        q += wake * lag;
        q.y += above * (.05 + .5 * seed * seed) * (1. - smoothstep(0., 1.9, vPosed.y) * .7);
        q.xz *= 1. - above * .35 * seed;
        q.x += sin(time * .7 + seed * 40.) * .012 * (above + length(wake));
        q.y += (seed - .5) * .012 * open;
        // Feather the tail before it can escape the scanner.
        float keep = (1. - smoothstep(.48, .585, length(q.xz))) * (1. - smoothstep(1.783, 1.839, q.y));
        q.y = clamp(q.y, .003, 1.84);
        q.xz *= min(1., .585 / max(.001, length(q.xz)));
        vec3 key = normalize(vec3(-.55, .62, .62));
        float lum = pow(max(0., dot(vN, key)), 1.3);
        float back = max(0., dot(vN, normalize(vec3(.86, .18, -.45))));
        // The beam goes round. A point is bright as it is hit and fades until the next pass.
        float phase = fract(vPosed.y * .42 - time * .11 + .62 + seed * .03);
        float fresh = pow(phase, 7.);
        float twinkle = step(.55, fract(seed * 91. + time * .4));
        vec3 c = gold * (.3 + .7 * lum + .5 * fresh) + hot * (fresh * .2 + lum * .2) + cool * back * .9;
        float low = 1. - .8 * (1. - smoothstep(.1, .7, vPosed.y));
        float a = (.07 + .5 * lum + .5 * fresh + .3 * back) * (.55 + .45 * twinkle) * low;
        float third = step(.5, mod(slab, 3.));
        a *= mix(1., (1. - third) * .8 + .16, sparse);
        a = mix(a, .66 * step(seed, .65) * (1. - smoothstep(.5, 1.5, vPosed.y - rise)), above);
        a *= density * level * (1. - .75 * open) * (floor(info.x + .5) == 1. ? .04 : 1.);
        a += .68 * (1. - smoothstep(.0, .068, abs(vPosed.y - rise)));
        vC = vec4(c, a * keep);
        vec4 v = modelViewMatrix * vec4(q, 1.);
        v.z += .012 * (1. - lost);
        gl_Position = projectionMatrix * v;
        float px = pixel * -v.z;
        gl_PointSize = clamp((.0017 + .0019 * seed * seed + .001 * fresh) / px, 1., 7.);
        vC.a *= clamp((.0026 / px), .25, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vC;
      void main() {
        float r = length(gl_PointCoord - .5);
        float a = vC.a * (1. - smoothstep(.28, .5, r));
        gl_FragColor = vec4(vC.rgb, a * .7);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= a;
      }`,
  });
  return { u, mask, body, cloud };
}

// ── The ring that measures ────────────────────────────────────────────────────────────────
const RING_R = 0.405;
const GAP = 0.42; // half the opening at the front, in radians
const LENSES = 10;

function station() {
  const root = new Group();
  const brass = finish(TONE.brass, 0.27, 0.92, TONE.brass, 0.06);
  const dark = finish(TONE.graphite, 0.42, 0.5);
  const glass = finish(TONE.ink, 0.1, 0.4, TONE.light, 0);
  const lathe = (points: [number, number][]) =>
    new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), 120, GAP, TAU - 2 * GAP);
  const gold: BufferGeometry[] = [
    lathe([[0.372, 0.001], [0.372, 0.01], [0.3755, 0.0135], [0.384, 0.0145], [0.3855, 0.0125], [0.389, 0.0125]]),
    lathe([[0.415, 0.0125], [0.42, 0.0125], [0.4215, 0.0145], [0.434, 0.0135], [0.4385, 0.0095], [0.44, 0.001]]),
  ];
  const black: BufferGeometry[] = [lathe([[0.389, 0.0125], [0.3895, 0.0085], [0.4145, 0.0085], [0.415, 0.0125]])];
  // Stops at both ends of the arc, and a graduation every six degrees.
  for (const s of [-1, 1])
    gold.push(new SphereGeometry(1, 20, 12).scale(0.034, 0.009, 0.011).translate(0.406, 0.009, 0).rotateY(-PI / 2 + s * GAP));
  for (let i = 0; i <= 52; i++) {
    const a = GAP + 0.05 + (i / 52) * (TAU - 2 * GAP - 0.1);
    const long = i % 4 === 0;
    gold.push(new CylinderGeometry(0.0009, 0.0009, long ? 0.02 : 0.011, 5).rotateX(PI / 2).translate(0, 0.0093, 0.402).rotateY(a));
  }
  const lens: BufferGeometry[] = [];
  for (let i = 0; i < LENSES; i++) {
    const a = lensAngle(i);
    const place = (g: BufferGeometry) => g.rotateX(-0.95).translate(0, 0.026, RING_R).rotateY(a);
    // A turned barrel, tilted in toward the figure.
    gold.push(place(new LatheGeometry([[0, -0.016], [0.0125, -0.015], [0.0145, -0.012], [0.0145, 0.004], [0.0165, 0.006], [0.0165, 0.012], [0.0145, 0.0145], [0.0118, 0.0145], [0.0112, 0.009]].map(([r, y]) => new Vector2(r, y)), 24)));
    black.push(new CylinderGeometry(0.013, 0.017, 0.016, 20).translate(0, 0.014, RING_R).rotateY(a));
    lens.push(place(new SphereGeometry(0.0118, 18, 8, 0, TAU, 0, PI / 2).scale(1, 0.5, 1).translate(0, 0.008, 0)));
  }
  root.add(new Mesh(mergeGeometries(gold), brass), new Mesh(mergeGeometries(black), dark));
  const eyes = new Mesh(mergeGeometries(lens), glass);
  root.add(eyes);
  return { root, glass };
}
const lensAngle = (i: number) => GAP + 0.16 + (i / (LENSES - 1)) * (TAU - 2 * GAP - 0.32);

/** Thin sheets of light from every lens to the figure's axis, with dust drifting through them. */
function beams() {
  const u = { time: { value: 0 }, power: { value: 1 }, top: { value: 1.75 }, night: { value: 0 }, gold: { value: new Color(TONE.light) }, pixel: { value: 0.002 } };
  const p: number[] = [], uv: number[] = [], index: number[] = [];
  const N = 12;
  for (let i = 0; i < LENSES; i++) {
    const a = lensAngle(i);
    for (let j = 0; j <= N; j++) {
      const k = p.length / 3;
      p.push(sin(a) * 0.396, 0.034, cos(a) * 0.396, sin(a) * 0.06, j / N, cos(a) * 0.06);
      uv.push(i, 0, j / N, i, 1, j / N);
      if (j < N) index.push(k, k + 1, k + 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('fan', new BufferAttribute(new Float32Array(uv), 3));
  g.setIndex(index);
  const make = (vertexShader: string, fragmentShader: string) =>
    new ShaderMaterial({ uniforms: u, vertexShader, fragmentShader, transparent: true, depthWrite: false, premultipliedAlpha: true, side: DoubleSide });
  const fans = new Mesh(g, make(/* glsl */ `
    attribute vec3 fan; uniform float top; varying vec3 v;
    void main() {
      v = fan;
      vec3 q = position;
      if (fan.y > .5) q.y = mix(.1, top, position.y);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
    }`, /* glsl */ `
    uniform float time, power, night; uniform vec3 gold; varying vec3 v;
    void main() {
      float ray = pow(.5 + .5 * sin(v.z / max(v.y, .02) * 46. + v.x * 9.), 5.);
      float sweep = pow(.5 + .5 * cos(v.x * 1.9 - time * .9), 4.);
      float a = (.025 + .1 * ray + .16 * sweep * ray) * pow(1. - v.y * .82, 1.5) * power * mix(.7, 1.2, night);
      gl_FragColor = vec4(gold, a * .3);
      #include <colorspace_fragment>
      gl_FragColor.rgb *= a;
    }`));
  fans.frustumCulled = false;
  const seed = new Float32Array(260 * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = (i * 0.61803 + 0.37 * sin(i * 7.13) + 1) % 1;
  const dustGeometry = new BufferGeometry();
  dustGeometry.setAttribute('position', new BufferAttribute(seed, 3));
  const dust = new Points(dustGeometry, make(/* glsl */ `
    uniform float time, top, pixel; varying float a;
    void main() {
      float h = fract(position.y + time * (.012 + .02 * position.z));
      float t = position.x * 6.283 + .1 * time * (position.z - .5);
      float r = mix(.38, .1, h) * sqrt(position.z) + .05;
      vec4 q = modelViewMatrix * vec4(sin(t) * r, .04 + h * top, cos(t) * r, 1.);
      a = (1. - smoothstep(1.42, 1.58, h * top)) * sin(3.14159 * h) * (.4 + .6 * sin(time * .8 + position.x * 50.) * sin(time * .8 + position.x * 50.));
      gl_Position = projectionMatrix * q;
      gl_PointSize = clamp((.0022 + .003 * position.x) / (pixel * -q.z), 1., 5.);
    }`, /* glsl */ `
    uniform float power; uniform vec3 gold; varying float a;
    void main() {
      float k = a * power * .6 * (1. - smoothstep(.1, .5, length(gl_PointCoord - .5)));
      gl_FragColor = vec4(gold, k * .4);
      #include <colorspace_fragment>
      gl_FragColor.rgb *= k;
    }`));
  dust.frustumCulled = false;
  return { u, fans, dust };
}

/** An arc of light with a gap in it: an open question. Closing it is the answer. */
function arc(tube: number) {
  const u = { arc: { value: 0.8 }, radius: { value: 0.07 }, tube: { value: tube }, power: { value: 1 }, tint: { value: new Color(TONE.amber) }, time: { value: 0 } };
  const g = new PlaneGeometry(1, 1, 80, 8);
  const mesh = new Mesh(g, new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, premultipliedAlpha: true, side: DoubleSide,
    vertexShader: /* glsl */ `
      uniform float arc, radius, tube; varying vec3 n, v; varying float s;
      void main() {
        float a = (uv.x - .5) * 6.28319 * arc, b = uv.y * 6.28319;
        s = uv.x;
        float cap = sqrt(clamp(1. - pow(abs(uv.x * 2. - 1.), 60.), 0., 1.));
        vec3 r = vec3(sin(a), 0., -cos(a));
        vec3 m = r * cos(b) + vec3(0., 1., 0.) * sin(b);
        vec4 q = modelViewMatrix * vec4(r * radius + m * tube * cap, 1.);
        n = normalMatrix * m; v = -q.xyz;
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float power, time; varying vec3 n, v; varying float s;
      void main() {
        float f = abs(dot(normalize(n), normalize(v)));
        float run = pow(.5 + .5 * cos(6.283 * (s - time * .6)), 12.);
        vec3 c = mix(tint * .13, tint * 1.22 + .02, smoothstep(.23, .68, f)) + run * .15;
        gl_FragColor = vec4(c, power);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= power;
      }`,
  }));
  mesh.frustumCulled = false;
  return { u, mesh };
}

function floorLight() {
  const u = { power: { value: 1 }, night: { value: 0 }, time: { value: 0 }, gold: { value: new Color(TONE.light) }, ink: { value: new Color(TONE.ink) }, tint: { value: 0 }, mint: { value: new Color(TONE.mint) } };
  const mesh = new Mesh(new CircleGeometry(.578, 72).rotateX(-PI / 2).translate(0, 0.0035, 0), new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, premultipliedAlpha: true,
    vertexShader: 'varying vec2 q; void main(){ q = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      uniform float power, night, time, tint; uniform vec3 gold, ink, mint; varying vec2 q;
      void main() {
        float r = length(q);
        // Contours of the two footprints, like levels on a site plan.
        float d = min(length((q - vec2(-.08, .02)) * vec2(1.5, .8)), length((q - vec2(.115, .06)) * vec2(1.5, .8)));
        float w = fwidth(d) + 1e-4;
        float ring = 1. - smoothstep(.0012, .0012 + w * 1.4, abs(fract(d / .032) - .5) * .032);
        ring *= (1. - smoothstep(.2, .37, r)) * step(.07, d);
        float inside = 1. - smoothstep(.33, .378, r);
        float shade = .5 * exp(-d * d * 60.) + .3 * inside;
        float pool = .3 * inside * exp(-r * r * 7.) + .12 * exp(-pow(abs(r - .45) * 24., 2.));
        vec3 c = mix(gold, mint, tint) * (ring * .32 + pool * mix(.5, 1., night)) * power;
        gl_FragColor = vec4(c, clamp(shade * mix(.85, .5, night) + ring * .3 * power, 0., 1.));
        #include <colorspace_fragment>
      }`,
  }));
  return { u, mesh };
}

// ── Acting ────────────────────────────────────────────────────────────────────────────────
interface Arm {
  /** Where the wrist is, which way the elbow points, the fingers and the palm. */
  at: V3; pole: V3; fingers: V3; palm: V3;
  /** Curl of index, middle, ring, little finger, and the thumb. */
  curl: [number, number, number, number, number];
}
interface Pose {
  /** Weight: pelvis shift, then pitch, yaw, roll of pelvis, chest and head. */
  hip: V3; pelvis: V3; chest: V3; head: V3;
  left: Arm; right: Arm;
  /** Feet: x, z and turn-out for left then right. */
  feet: [number, number, number, number, number, number];
}
const hang = (s: 1 | -1): Arm => ({
  at: [s * 0.262, 0.915, 0.012], pole: [s * 0.45, 0, -1], fingers: [s * 0.06, -1, 0.12], palm: [-s, 0.05, -0.25], curl: [0.28, 0.36, 0.42, 0.48, 0.2],
});
const pocket: Arm = { at: [-0.156, 0.95, -0.02], pole: [-1, 0, -0.75], fingers: [0.3, -1, 0.02], palm: [1, 0.2, 0.1], curl: [0.4, 0.4, 0.4, 0.4, 0.3] };
const STAND: Pose['feet'] = [0.125, 0.055, 0.42, -0.082, -0.01, -0.16];
const POSES: Record<Mood, Pose> = {
  idle: {
    hip: [-0.034, -0.012, 0], pelvis: [0, 0.1, -0.075], chest: [-0.01, -0.12, 0.085], head: [0.01, 0.03, -0.03],
    left: hang(1), right: pocket, feet: STAND,
  },
  listening: {
    hip: [0.012, -0.014, 0.018], pelvis: [0.05, 0.04, 0.03], chest: [0.20, 0.065, -0.10], head: [0.025, 0.13, -0.26],
    left: { at: [0.185, 1.49, .043], pole: [1, -.85, .76], fingers: [-.24, .96, -.2], palm: [-.95, -.1, .15], curl: [.16, .24, .29, .35, .12] },
    right: { at: [-0.085, 1.06, 0.185], pole: [-1, -0.25, -0.35], fingers: [1, -0.16, 0.1], palm: [0.05, 0.2, -1], curl: [0.35, 0.4, 0.45, 0.5, 0.3] },
    feet: [0.1, 0.02, 0.24, -0.09, 0.0, -0.24],
  },
  thinking: {
    hip: [-0.036, -0.014, -0.012], pelvis: [-0.02, -0.08, -0.07], chest: [0.05, -0.16, 0.07], head: [0.24, -0.3, 0.06],
    left: { at: [0.085, 1.42, 0.14], pole: [1.15, -.85, .34], fingers: [-0.62, 0.85, -0.12], palm: [-0.35, -0.2, -1], curl: [0.35, 0.95, 1.05, 1.1, 0.1] },
    right: { at: [0.072, 1.175, 0.172], pole: [-1, -0.7, 0.1], fingers: [1, 0.12, -0.12], palm: [0, 0.3, -1], curl: [0.35, 0.42, 0.48, 0.52, 0.2] },
    feet: STAND,
  },
  speaking: {
    hip: [0.014, -0.012, 0.012], pelvis: [0, -0.05, 0.035], chest: [0.02, 0.07, -0.03], head: [-0.02, -0.02, 0.02],
    left: { at: [.311, 1.155, .164], pole: [0.3, -1, -0.6], fingers: [.83, .26, .48], palm: [-0.12, 0.98, 0.1], curl: [0.1, 0.2, 0.3, 0.4, 0.1] },
    right: { at: [-.292, 1.31, .201], pole: [-0.5, -1, -0.45], fingers: [-.42, .88, .18], palm: [.53, .1, .78], curl: [0.06, 0.16, 0.28, 0.4, 0.0] },
    feet: [0.105, 0.035, 0.3, -0.09, -0.01, -0.22],
  },
  'needs-you': {
    hip: [-0.02, -0.022, 0.035], pelvis: [0.04, -0.1, -0.04], chest: [0.1, -0.14, 0.05], head: [0.0, 0.2, -0.07],
    left: { ...hang(1), at: [0.272, 0.925, -0.02] },
    right: { at: [-.317, 1.217, .175], pole: [-0.4, -1, -0.5], fingers: [-0.78, 0.1, 0.55], palm: [0.05, 1, 0.15], curl: [0.1, 0.13, 0.18, 0.24, -0.1] },
    feet: [0.115, -0.05, 0.42, -0.085, 0.085, -0.1],
  },
  approved: {
    hip: [0, -0.01, 0.0], pelvis: [0, 0, 0], chest: [0.16, 0.19, -0.055], head: [0.26, -0.15, 0.07],
    left: { at: [0.04, 1.275, 0.144], pole: [1, -0.55, 0], fingers: [-0.8, 0.6, 0.05], palm: [-0.1, -0.12, -1], curl: [0.1, 0.12, 0.16, 0.2, 0.15] },
    right: { at: [-.39, 1.345, -.046], pole: [-.72, -1, -.55], fingers: [-.92, .39, -.03], palm: [.22, .78, .75], curl: [.08, .12, .15, .21, .08] },
    feet: [0.085, 0.01, 0.2, -0.085, 0.01, -0.2],
  },
  unbound: {
    hip: [0, -0.008, -0.01], pelvis: [0, 0, 0], chest: [0.1, 0, 0], head: [0.42, 0, 0],
    left: hang(1), right: hang(-1), feet: [0.09, 0, 0.14, -0.09, 0, -0.14],
  },
};
const flat = (p: Pose) => [
  ...p.hip, ...p.pelvis, ...p.chest, ...p.head,
  ...[p.left, p.right].flatMap((a) => [...a.at, ...a.pole, ...a.fingers, ...a.palm, ...a.curl]),
  ...p.feet,
];
const HEADS = MOODS.map((m) => flat(POSES[m]));
const CHANNELS = HEADS[0].length;
const ARM_L = 12, ARM_R = ARM_L + 17, FEET = ARM_R + 17;

/** The skeleton. Writes one matrix per bone, straight from bind space to the posed figure. */
function skeleton(bones: Matrix4[]) {
  const e = new Euler(0, 0, 0, 'YXZ'), q = new Quaternion(), r = new Quaternion(), m = new Matrix4(), t = new Matrix4();
  const S = new Vector3(), W = new Vector3(), E = new Vector3(), D = new Vector3(), P = new Vector3(), F = new Vector3(), A = new Vector3(), B = new Vector3(), C = new Vector3();
  const rest = new Vector3(), one = new Vector3(1, 1, 1);
  const hold = (out: Matrix4, parent: Matrix4 | null, px: number, py: number, pz: number, pitch: number, yaw: number, roll: number, dx = 0, dy = 0, dz = 0) => {
    m.makeRotationFromEuler(e.set(pitch, yaw, roll));
    m.setPosition(px + dx, py + dy, pz + dz).multiply(t.makeTranslation(-px, -py, -pz));
    if (parent) out.multiplyMatrices(parent, m);
    else out.copy(m);
  };
  /** Swing a two-part limb from its rest line to reach W, elbow toward P. */
  const reach = (upper: Matrix4, lower: Matrix4, a: V3, b: V3, sx: number, l1: number, l2: number) => {
    D.subVectors(W, S);
    const d = clamp(D.length(), abs(l1 - l2) + 1e-4, (l1 + l2) * .9985);
    D.normalize();
    W.copy(S).addScaledVector(D, d);
    const x = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = sqrt(max(0, l1 * l1 - x * x));
    P.addScaledVector(D, -P.dot(D)).normalize();
    E.copy(S).addScaledVector(D, x).addScaledVector(P, h);
    A.subVectors(E, S).normalize();
    q.setFromUnitVectors(rest.set((b[0] - a[0]) * sx, b[1] - a[1], b[2] - a[2]).normalize(), A);
    upper.compose(S, q, one).multiply(t.makeTranslation(-a[0] * sx, -a[1], -a[2]));
    B.subVectors(W, E).normalize();
    r.setFromUnitVectors(A, B).multiply(q);
    lower.compose(E, r, one).multiply(t.makeTranslation(-b[0] * sx, -b[1], -b[2]));
  };
  const finger = new Matrix4(), focus = new Vector3();
  return (c: Float32Array, breath: number, shrug: number, thought: number, listen: number) => {
    hold(bones[Bone.Pelvis], null, 0, 0.95, 0, c[3], c[4], c[5], c[0], c[1], c[2]);
    hold(bones[Bone.Spine], bones[Bone.Pelvis], 0, 1.05, -0.02, c[6] * 0.45, c[7] * 0.45, c[8] * 0.5 - c[5] * 0.6);
    hold(bones[Bone.Chest], bones[Bone.Spine], 0, 1.2, -0.02, c[6] * 0.55 - breath * 0.018, c[7] * 0.55, c[8] * 0.5, 0, breath * 0.003, 0);
    hold(bones[Bone.Neck], bones[Bone.Chest], 0, 1.475, -0.03, c[9] * 0.35 - c[6] * 0.35, c[10] * 0.35, c[11] * 0.4 - c[8] * 0.3);
    hold(bones[Bone.Head], bones[Bone.Neck], 0, 1.575, -0.012, c[9] * 0.65 - c[6] * 0.4, c[10] * 0.65, c[11] * 0.6 - c[8] * 0.2);
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, o = i ? ARM_R : ARM_L, base = i ? HAND_R : Bone.HandL;
      S.set(SHOULDER[0] * s, SHOULDER[1] + shrug + breath * 0.003, SHOULDER[2]).applyMatrix4(bones[Bone.Chest]);
      // Ease between hip and chest coordinates as the wrist rises.
      W.set(c[o], c[o + 1], c[o + 2]).applyMatrix4(bones[Bone.Pelvis]);
      A.set(c[o], c[o + 1], c[o + 2]).applyMatrix4(bones[Bone.Chest]);
      W.lerp(A, ease(.96, 1.16, c[o + 1]));
      if (!i) {
        focus.set(.024, 1.562, .071).applyMatrix4(bones[Bone.Head]);
        focus.x += .075; focus.y -= .13; focus.z += .056;
        W.lerp(focus, thought);
        focus.set(.109, 1.63, -.004).applyMatrix4(bones[Bone.Head]);
        focus.x += .062; focus.y -= .14; focus.z += .03;
        W.lerp(focus, listen);
      }
      // Keep the whole hand inside the brass instrument, including during a turn.
      const radial = Math.hypot(W.x, W.z);
      if (radial > .402) { W.x *= .402 / radial; W.z *= .402 / radial; }
      P.set(c[o + 3], c[o + 4], c[o + 5]);
      reach(bones[Bone.UpperL + i * 2], bones[Bone.ForeL + i * 2], SHOULDER, ELBOW, s, UPPER, FORE);
      // The hand has its own frame: Y along the fingers, Z out of the palm.
      F.set(c[o + 6], c[o + 7], c[o + 8]);
      // Opposed targets (hang to ear) pass through a forward-pointing hand.
      // The farther the two directions cancel, the more room the wrist needs.
      F.z += .84 * ease(.84, .02, F.lengthSq());
      F.normalize();
      A.set(c[o + 9], c[o + 10], c[o + 11]);
      A.addScaledVector(F, -A.dot(F));
      if (A.lengthSq() < 1e-6) {
        A.set(0, 1, 0);
        if (abs(F.y) > .9) A.set(0, 0, 1);
        A.addScaledVector(F, -A.dot(F));
      }
      A.normalize();
      C.crossVectors(F, A);
      const h = bones[base];
      h.makeBasis(C, F, A).setPosition(W);
      for (let f = 0; f < 4; f++) {
        const { base: b, dir: v, length: l } = FINGERS[f];
        const curl = c[o + 12 + f];
        hold(finger, h, b[0] * s, b[1], b[2], curl * 0.85, 0, 0);
        bones[base + 1 + f * 2].copy(finger);
        hold(bones[base + 2 + f * 2], finger, (b[0] + v[0] * l * 0.48) * s, b[1] + v[1] * l * 0.48, b[2], curl * 1.05, 0, 0);
      }
      const { base: b, mid: d } = THUMB;
      hold(finger, h, b[0] * s, b[1], b[2], c[o + 16] * 0.5, c[o + 16] * 0.9 * s, -c[o + 16] * 0.5 * s);
      bones[base + 9].copy(finger);
      hold(bones[base + 10], finger, d[0] * s, d[1], d[2], c[o + 16] * 0.6, 0, -c[o + 16] * 0.4 * s);
    }
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, o = FEET + i * 3, thigh = Bone.ThighL + i * 3;
      S.set(HIP[0] * s, HIP[1], HIP[2]).applyMatrix4(bones[Bone.Pelvis]);
      W.set(c[o], ANKLE[1], c[o + 1] + ANKLE[2]);
      P.set(sin(c[o + 2]) * 0.6, 0, 1);
      reach(bones[thigh], bones[thigh + 1], HIP, KNEE, s, HIP[1] - KNEE[1], KNEE[1] - ANKLE[1]);
      hold(bones[thigh + 2], null, ANKLE[0] * s, ANKLE[1], ANKLE[2], 0, c[o + 2], 0, W.x - ANKLE[0] * s, W.y - ANKLE[1], W.z - ANKLE[2]);
    }
  };
}

export function lucius3(): Candidate {
  const root = new Group();
  const bones = Array.from({ length: BONES }, () => new Matrix4());
  const shell = figure();
  const { u, mask, body, cloud } = light(bones);
  const person = new Group();
  root.add(person);
  const size = new Vector2();
  const measure = (renderer: WebGLRenderer, _s: unknown, camera: { projectionMatrix: Matrix4 }) => {
    renderer.getDrawingBufferSize(size);
    u.pixel.value = beam.u.pixel.value = 2 / (camera.projectionMatrix.elements[5] * size.y);
  };
  [mask, body].forEach((material, i) => {
    const mesh = new Mesh(shell, material);
    mesh.renderOrder = 10 + i;
    mesh.frustumCulled = false;
    person.add(mesh);
  });
  const points = new Points(returns(shell, 21000), cloud);
  points.renderOrder = 15;
  points.frustumCulled = false;
  person.add(points);

  const base = station();
  base.root.name = 'ring';
  const beam = beams();
  const ground = floorLight();
  const threshold = arc(0.0045);
  const scan = arc(.004);
  scan.u.tint.value.set(TONE.lightHot);
  scan.mesh.renderOrder = 17;
  threshold.u.radius.value = RING_R;
  threshold.mesh.position.y = 0.012;
  threshold.mesh.rotation.y = PI;
  threshold.u.tint.value.set(TONE.mint);
  const question = arc(.009);
  const lamp = glow(TONE.amber, 0.46, 0);
  beam.fans.renderOrder = 8;
  beam.dust.renderOrder = 16;
  ground.mesh.renderOrder = 1;
  question.mesh.renderOrder = 17;
  lamp.renderOrder = 9;
  threshold.mesh.renderOrder = 5;
  root.add(base.root, beam.fans, beam.dust, ground.mesh, threshold.mesh, question.mesh, scan.mesh, lamp);
  person.children[0].onBeforeRender = measure as never;

  const target = new Float32Array(CHANNELS);
  const pose = new Float32Array(CHANNELS);
  // The hips lead, the chest follows, the hands arrive last.
  const drive = Array.from({ length: CHANNELS }, (_, i) =>
    i < 6 ? new Spring(0, 95, 17) : i < 12 ? new Spring(0, 80, 15) : i < FEET ? new Spring(0, 62, 13.4) : new Spring(0, 110, 21));
  const solve = skeleton(bones);
  const headYaw = new Follow(0, 0.16), headPitch = new Follow(0, 0.16), eyeYaw = new Follow(0, 0.045), eyePitch = new Follow(0, 0.045);
  const leanX = new Spring(0, 40, 9), leanZ = new Spring(0, 40, 9), hemX = new Spring(0, 26, 5), hemZ = new Spring(0, 26, 5);
  const speed = new Follow(0, 0.1), talk = new Follow(0, 0.05), ringSize = new Spring(0, 70, 11);
  const amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  let mood: Mood = 'idle';
  let since = 9, fromPalm = 0;
  const point = new Vector3(), heart = new Vector3();

  return {
    root,
    update(f) {
      const { weight: w, reduced } = f;
      const dt = reduced ? 0 : f.dt;
      const t = reduced ? 0.6 : f.time;
      if (f.mood !== mood) {
        fromPalm = mood === 'needs-you' ? 1 : 0;
        mood = f.mood;
        since = 0;
      }
      else since += dt;
      if (reduced || dt <= 0) since = 9;
      const live = reduced ? 0 : 1;

      // ── Pose
      target.fill(0);
      for (let m = 0; m < MOODS.length; m++) {
        const k = w[MOODS[m]];
        if (k > 0.0005) for (let i = 0; i < CHANNELS; i++) target[i] += HEADS[m][i] * k;
      }
      talk.to(reduced ? w.speaking * .32 : f.voice, dt);
      const alive = live * (1 - 0.85 * w.unbound);
      // Weight drifts from the standing leg and back, slowly.
      target[0] += alive * 0.007 * sin(t * 0.42);
      target[7] += alive * 0.02 * sin(t * 0.31 + 1);
      target[9] += alive * (0.012 * sin(t * 0.53) + 0.01 * sin(t * 1.17));
      target[10] += alive * 0.03 * sin(t * 0.37 + 2);
      // Speech: one hand makes the point, the other answers.
      const say = w.speaking * live;
      const a = sin(t * 2.1), b = sin(t * 1.35 + 1.1), beat = 0.35 + talk.value;
      target[ARM_R + 1] += say * (0.05 * a * beat + 0.03);
      target[ARM_R] += say * -0.03 * b;
      target[ARM_R + 2] += say * 0.025 * a;
      target[ARM_R + 7] += say * 0.25 * a * beat;
      target[ARM_L + 1] += say * (0.06 * b * beat);
      target[ARM_L] += say * 0.03 * sin(t * 1.7);
      target[ARM_L + 7] += say * 0.22 * b * beat;
      for (let i = 12; i < 16; i++) target[ARM_R + i] += say * 0.14 * sin(t * 2.1 - i * 0.5);
      target[9] += say * 0.05 * sin(t * 3.1) * beat;
      target[6] += say * 0.025 * a;
      // The offer is made twice: it lifts, waits, and lifts again.
      const ask = w['needs-you'] * live;
      const offer = max(0, sin(t * 1.5)) ** 6;
      target[ARM_R + 1] += ask * offer * 0.028;
      target[ARM_R + 2] += ask * offer * 0.018;
      target[9] -= ask * offer * 0.04;
      // Anticipation: draw in, then go. Approval: rise, nod, settle.
      const wind = live * max(0, sin(clamp(since / 0.34) * PI)) * (mood === 'needs-you' ? 1 : mood === 'approved' ? 0.8 : 0.35);
      // Draw the hand toward the ribs before unfolding the offer.
      const unfold = ask * bell((since - .43) / .155);
      target[ARM_R] += ask * .074 * wind - .016 * unfold;
      target[ARM_R + 1] += .072 * unfold - ask * .04 * wind;
      target[ARM_R + 2] += .044 * unfold - ask * .055 * wind;
      target[1] -= 0.022 * wind;
      target[6] += 0.05 * wind;
      const lift = live * exp(-(((since - 0.62) / 0.2) ** 2)) * (mood === 'approved' ? 1 : 0);
      target[ARM_R] += .075 * w.approved * wind;
      target[ARM_R + 1] += .1 * lift;
      target[1] += 0.012 * lift;
      target[6] -= 0.14 * lift;
      target[9] -= 0.34 * lift;
      // Both wrists swing outward during a gesture.
      const swing = live * f.beat;
      target[ARM_L + 2] += .044 * swing; target[ARM_R + 2] += .025 * swing;
      target[ARM_L] += .018 * swing; target[ARM_R] -= .012 * swing;

      // Attention: the eyes go first, the head follows, the shoulders come round last.
      const attend = 1 - 0.6 * w.thinking - w.unbound;
      const yaw = f.look.yaw * attend, pitch = f.look.pitch * attend;
      headYaw.to(yaw * 0.62, dt); headPitch.to(pitch * 0.7, dt);
      target[7] += headYaw.value * 0.22;
      const gx = clamp((yaw - headYaw.value) * 1.8 - 0.35 * w.thinking, -1, 1);
      eyeYaw.to(gx, dt); eyePitch.to(clamp((pitch - headPitch.value) * 2 + 0.55 * w.thinking, -1, 1), dt);

      const tx = clamp(f.travel.x, -1, 1) * live, tz = clamp(f.travel.z, -1, 1) * live;
      const go = Math.hypot(tx, tz);
      speed.to(clamp(go / 0.9), dt);
      const move = speed.value;
      leanX.to(clamp(tx * 0.16, -0.16, 0.16), dt); leanZ.to(clamp(tz * 0.14, -0.14, 0.14), dt);
      hemX.to(clamp(-tx * 0.13, -0.11, 0.11), dt); hemZ.to(clamp(-tz * 0.13, -0.11, 0.11), dt);
      target[5] -= leanX.value * 0.5; target[8] -= leanX.value * 0.6;
      target[3] += leanZ.value * 0.5; target[6] += leanZ.value * 0.6;
      target[0] += leanX.value * 0.18; target[2] += leanZ.value * 0.18;

      for (let i = 0; i < CHANNELS; i++) pose[i] = drive[i].to(target[i], dt);
      pose[10] += headYaw.value; pose[9] += headPitch.value;
      // Swing clear of the wrapped front as a hand rises from the pocket.
      for (let o = ARM_L; o <= ARM_R; o += 17) {
        const height = pose[o + 1];
        const front = ease(.95, 1.04, height) * ease(1.39, 1.19, height);
        const inside = ease(.245, .115, abs(pose[o]));
        pose[o + 2] = lerp(pose[o + 2], max(.158, pose[o + 2]), front * inside);
      }
      const breath = alive * sin(t * 1.25);
      const chin = ease(1.21, 1.415, pose[ARM_L + 1]) * ease(.4, .95, w.thinking);
      const ear = ease(1.29, 1.47, pose[ARM_L + 1]) * ease(.4, .95, w.listening);
      solve(pose, breath, .004 * (w.listening - w.unbound), chin, ear);

      // ── Light
      const here = clamp(f.presence);
      root.visible = here > 0;
      const locked = ease(0, 1, here);
      // It loses registration for a moment whenever it moves, then locks.
      const slip = live * (.28 * bell((since - .095) / .055) + .5 * move * move + .35 * sin(PI * here));
      u.time.value = t;
      u.night.value = f.night;
      u.tear.value = slip;
      u.open.value = w.thinking * (0.82 + 0.18 * sin(t * 0.9) * live) + 0.15 * move;
      u.sparse.value = ease(0.25, 0.9, w.unbound);
      u.voice.value = talk.value;
      u.listen.value = w.listening; u.yes.value = w.approved;
      // The chest dims behind the offer and the returning hand.
      const glad = live * exp(-(((since - 0.75) / 0.3) ** 2)) * w.approved;
      u.heart.value = 1 - .68 * w['needs-you'] - .25 * w.listening - .73 * w.approved + .32 * glad + .06 * breath;
      u.rise.value = here >= 1 ? 3 : lerp(-0.05, 1.86, locked);
      u.level.value = lerp(1, 0.66, w.unbound) * (1 - 0.2 * move) * ease(0, 0.08, here);
      u.hem.value.set(hemX.value + alive * 0.006 * sin(t * 0.8), hemZ.value + alive * 0.004 * cos(t * 0.63), alive * (0.5 + 2 * move), 0.02 * move);
      u.wake.value.set(-tx * .43, 0.05 * move, -tz * .43);
      const wink = live * max(0, 1 - abs(((t + 1.3) % 4.7) - 0.09) / 0.09);
      u.gaze.value.set(eyeYaw.value, eyePitch.value, max(0.06, (1 - wink) * (1 - 0.42 * w.thinking - 0.2 * w.approved) * (1 - w.unbound)));

      // Approval runs down the body once, from the closed ring to the floor.
      const yes = w.approved;
      const run = reduced || mood !== 'approved' ? 1 : clamp((since - 0.42) / 0.95);
      const falling = yes * (reduced ? 0 : ease(0, 0.06, run) * (1 - ease(0.9, 1, run)));
      const height = lerp(1.37, 0.02, ease(0, 1, run));
      u.pulse.value.set(height, falling);

      // ── The question, over the open palm
      const shown = w['needs-you'];
      const showLamp = shown * (mood === 'needs-you' ? ease(.16, .52, since) : 1);
      // The ring hangs level over the palm even while the hand rolls open.
      point.set(0, .065, .014).applyMatrix4(bones[HAND_R]);
      point.y += .115;
      heart.set(0, height, 0);
      const toward = mood === 'approved' ? 1 - fromPalm * (1 - ease(0, .38, since)) : 0;
      question.mesh.position.lerpVectors(point, heart, toward);
      ringSize.to(lerp(.094, .327, toward), dt);
      const radius = Math.hypot(question.mesh.position.x, question.mesh.position.z);
      const room = .586 - radius;
      question.u.radius.value = min(room, ringSize.value) * ease(0, 0.5, shown + yes);
      question.u.arc.value = lerp(0.8, 1, ease(0, 0.6, yes));
      question.u.tint.value.copy(amber).lerp(mint, ease(0.05, 0.5, yes));
      question.u.power.value = ease(1.18, 1.59, u.rise.value) * clamp(showLamp * 1.3
        + yes * (1 - ease(.90, 1, run)));
      question.mesh.visible = question.u.power.value > .002;
      question.u.time.value = t;
      question.mesh.rotation.set(1.05 * (1 - toward) + 0.06 * sin(t * 1.1) * live, 0, lerp(0.12, 0, toward));
      question.mesh.rotateY(live * (1 - toward) * 0.5 * sin(t * 0.7));
      lamp.visible = question.u.power.value * shown > .002;
      lamp.position.copy(question.mesh.position);
      lamp.scale.setScalar(min(.4, room * 1.4, max(.001, 1.84 - lamp.position.y), lamp.position.y));
      u.lamp.value.set(lamp.position.x, lamp.position.y, lamp.position.z, 1.9 * showLamp * (0.85 + 0.25 * offer) + 1.1 * falling);
      u.lampTint.value.copy(question.u.tint.value);
      lamp.material.opacity = question.u.power.value * shown * (0.42 + 0.2 * f.night) * (0.8 + 0.2 * offer);

      // ── The ring
      // The ring comes up out of the floor before anything stands in it.
      const up = ease(0, 0.14, here);
      scan.mesh.visible = here > .12 && here < .9;
      scan.mesh.position.y = clamp(u.rise.value, .035, 1.8);
      scan.u.power.value = ease(.12, .25, here) * ease(.9, .76, here);
      scan.u.radius.value = .29 + .06 * sin(PI * here);
      scan.u.arc.value = 1;
      scan.u.time.value = t;
      base.root.visible = ground.mesh.visible = up > 0.001;
      base.root.scale.y = up;
      const on = here * (1 - 0.8 * w.unbound);
      base.glass.emissiveIntensity = 0.25 + 2.6 * on * (1 + 0.3 * talk.value);
      beam.u.time.value = t;
      beam.u.night.value = f.night;
      beam.u.power.value = on * (1 + 0.5 * w.thinking + 0.6 * sin(PI * here) + 0.4 * move);
      beam.u.top.value = clamp(u.rise.value, .2, 1.78);
      ground.u.power.value = (0.15 + 0.85 * on) * up;
      ground.u.night.value = f.night;
      ground.u.tint.value = yes;
      threshold.mesh.visible = yes > 0.01 && here > .01 && run > .86;
      threshold.u.arc.value = ((2 * GAP) / TAU) * ease(0.86, 1, reduced ? 1 : run) * 0.94;
      threshold.u.power.value = here * yes;
      threshold.u.time.value = t;
    },
  };
}
