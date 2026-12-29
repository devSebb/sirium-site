import {
  AddEquation,
  Bone,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CustomBlending,
  DetachedBindMode,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  AdditiveBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  TubeGeometry,
  Vector2,
  Vector3,
  Vector4,
  type IUniform,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, finish, glowTexture, type Candidate, type Mood } from './kit';

/**
 * Kit: a fox spirit with a tail for every agent at work.
 *
 * - The body is a shrine statue in warm ceramic: one sculpted skin, described as a distance field.
 *   It is meshed once standing. The seated and the sleeping poses are sculpted too: the skin is
 *   carried there by its bones and then pressed onto that pose's own form, so a haunch folds like
 *   clay under a thumb and never like a rubber hose.
 * - The head is a mask. Brass brow marks, a star on the forehead, two almond lights in dark glass.
 * - The five tails are light: fifty sprung knots, so they trail, overshoot and settle on their own.
 */

const { PI, sin, cos, abs, min, max, exp, atan2, hypot, pow } = Math;
const TAU = 2 * PI;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Math.hypot is slow, and sculpting calls this some millions of times. */
const norm = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
type P3 = readonly [number, number, number];
type Field = (x: number, y: number, z: number) => number;

// ── Sculpting ─────────────────────────────────────────────────────────────────────────────────

/** Smooth union with a fillet about k wide. */
const join = (a: number, b: number, k: number) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
};

/** A tapered limb from a to b. `flat` narrows it across x. */
function limb(a: P3, b: P3, ra: number, rb: number, flat = 1): Field {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz || 1e-9;
  return (x, y, z) => {
    const px = x - a[0],
      py = y - a[1],
      pz = z - a[2];
    const t = clamp((px * bx + py * by + pz * bz) / l2);
    return norm((px - bx * t) / flat, py - by * t, pz - bz * t) - (ra + (rb - ra) * t * (1.5 - 0.5 * t));
  };
}

const egg =
  (c: P3, r: P3): Field =>
  (x, y, z) => {
    const px = (x - c[0]) / r[0],
      py = (y - c[1]) / r[1],
      pz = (z - c[2]) / r[2];
    const k0 = norm(px, py, pz);
    const k1 = norm(px / r[0], py / r[1], pz / r[2]);
    return k1 < 1e-9 ? -min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  };

/** Surface nets on a grid of cells h wide. Vertices are then walked onto the true surface. */
function carve(field: Field, lo: P3, hi: P3, h: number): BufferGeometry {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / h) + 1);
  const [nx, ny, nz] = n;
  const sx = 1,
    sy = nx,
    sz = nx * ny;
  const d = new Float32Array(nx * ny * nz);
  const BLOCK = 4;
  for (let k = 0; k < nz; k += BLOCK)
    for (let j = 0; j < ny; j += BLOCK)
      for (let i = 0; i < nx; i += BLOCK) {
        const mid = field(lo[0] + (i + 1.5) * h, lo[1] + (j + 1.5) * h, lo[2] + (k + 1.5) * h);
        const skip = abs(mid) > 5 * h;
        for (let c = k; c < min(nz, k + BLOCK); c++)
          for (let b = j; b < min(ny, j + BLOCK); b++)
            for (let a = i; a < min(nx, i + BLOCK); a++)
              d[a + sy * b + sz * c] = skip ? mid : field(lo[0] + a * h, lo[1] + b * h, lo[2] + c * h);
      }
  const id = new Int32Array(d.length).fill(-1);
  const pos: number[] = [],
    index: number[] = [];
  const corner = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => (c & 1) * sx + ((c >> 1) & 1) * sy + ((c >> 2) & 1) * sz);
  const edges: [number, number][] = [];
  for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) if (!(c & bit)) edges.push([c, c | bit]);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const at = i + sy * j + sz * k;
        // Most cells lie wholly outside the shape. Test the eight signs
        // before walking twelve edges and solving intersections.
        const sign = d[at] < 0;
        let c = 1;
        while (c < 8 && (d[at + corner[c]] < 0) === sign) c++;
        if (c === 8) continue;
        let x = 0,
          y = 0,
          z = 0,
          count = 0;
        for (const [p, q] of edges) {
          const a = d[at + corner[p]],
            b = d[at + corner[q]];
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          x += mix(p & 1, q & 1, t);
          y += mix((p >> 1) & 1, (q >> 1) & 1, t);
          z += mix((p >> 2) & 1, (q >> 2) & 1, t);
          count++;
        }
        if (!count) continue;
        id[at] = pos.length / 3;
        pos.push(lo[0] + (i + x / count) * h, lo[1] + (j + y / count) * h, lo[2] + (k + z / count) * h);
      }
  const strides = [sx, sy, sz];
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const at = i + sy * j + sz * k;
        const inside = d[at] < 0;
        for (let axis = 0; axis < 3; axis++) {
          if (inside === d[at + strides[axis]] < 0) continue;
          const u = strides[(axis + 1) % 3],
            v = strides[(axis + 2) % 3];
          const a = id[at - u - v],
            b = id[at - v],
            c = id[at],
            e = id[at - u];
          if (a < 0 || b < 0 || c < 0 || e < 0) continue;
          if (inside) index.push(a, b, c, a, c, e);
          else index.push(a, c, b, a, e, c);
        }
      }
  const p = new Float32Array(pos),
    nor = new Float32Array(p.length);
  const g3 = [0, 0, 0];
  for (let i = 0; i < p.length; i += 3) {
    const s = slope(field, p[i], p[i + 1], p[i + 2], h * 0.35, g3);
    const step = clamp(field(p[i], p[i + 1], p[i + 2]) / s, -h, h) * 0.95;
    for (let a = 0; a < 3; a++) p[i + a] -= g3[a] * step;
    slope(field, p[i], p[i + 1], p[i + 2], h * 0.35, g3);
    nor.set(g3, i);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(p, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setIndex(index);
  return g;
}

/** Unit gradient of a field into `out`; returns its length. */
function slope(field: Field, x: number, y: number, z: number, e: number, out: number[]): number {
  const gx = field(x + e, y, z) - field(x - e, y, z),
    gy = field(x, y + e, z) - field(x, y - e, z),
    gz = field(x, y, z + e) - field(x, y, z - e);
  const l = max(norm(gx, gy, gz), 1e-9);
  out[0] = gx / l;
  out[1] = gy / l;
  out[2] = gz / l;
  return max(0.3, l / (2 * e));
}

// ── The skeleton, as points ───────────────────────────────────────────────────────────────────

/** Joints. Legs come in pairs, +x first: front legs from S, hind legs from HIP. */
const enum J {
  pelvis,
  loin,
  chest,
  neck,
  nape,
  head,
  front, // shoulder, elbow, wrist, toe
  hind = 14, // hip, knee, hock, toe
  count = 22,
}
const enum B {
  pelvis,
  loin,
  chest,
  neck,
  nape,
  head,
  front, // upper, lower, paw
  hind = 12, // thigh, shin, hock, paw
  count = 20,
}

type Joints = P3[];
const pair = (list: P3[]): P3[] => [...list, ...list.map(([x, y, z]): P3 => [-x, y, z])];
const joints = (spine: P3[], front: P3[], hind: P3[]): Joints => [...spine, ...pair(front), ...pair(hind)];

const STAND = joints(
  [
    [0, 0.348, -0.15],
    [0, 0.352, -0.04],
    [0, 0.352, 0.07],
    [0, 0.402, 0.118],
    [0, 0.482, 0.146],
    [0, 0.568, 0.158],
  ],
  [
    [0.04, 0.33, 0.092],
    [0.041, 0.205, 0.074],
    [0.034, 0.048, 0.088],
    [0.034, 0.013, 0.11],
  ],
  [
    [0.042, 0.34, -0.142],
    [0.052, 0.225, -0.082],
    [0.042, 0.122, -0.2],
    [0.04, 0.013, -0.168],
  ],
);
/** Seated: one long S from the base of the spine to the ears. */
const SIT = joints(
  [
    [0, 0.088, -0.118],
    [0, 0.182, -0.112],
    [0, 0.302, -0.03],
    [0, 0.378, 0.008],
    [0, 0.462, 0.016],
    [0, 0.546, 0.014],
  ],
  [
    [0.033, 0.292, 0.014],
    [0.032, 0.172, 0.022],
    [0.0205, 0.042, 0.066],
    [0.0205, 0.013, 0.088],
  ],
  [
    [0.044, 0.102, -0.104],
    [0.066, 0.13, -0.014],
    [0.064, 0.024, -0.078],
    [0.06, 0.013, 0.018],
  ],
);
/** Asleep: a ring on the floor, nose to tail. */
const CURL: Joints = [
  [0.075, 0.078, -0.125],
  [-0.04, 0.09, -0.142],
  [-0.128, 0.082, -0.072],
  [-0.142, 0.074, 0.0],
  [-0.118, 0.068, 0.066],
  [-0.062, 0.062, 0.104],
  [-0.09, 0.06, -0.05],
  [-0.06, 0.03, -0.01],
  [-0.01, 0.02, 0.03],
  [0.02, 0.014, 0.035],
  [-0.11, 0.05, -0.03],
  [-0.075, 0.026, 0.02],
  [-0.02, 0.018, 0.05],
  [0.01, 0.014, 0.058],
  [0.08, 0.07, -0.085],
  [0.105, 0.05, 0.0],
  [0.03, 0.025, -0.02],
  [0.075, 0.014, 0.035],
  [0.05, 0.06, -0.09],
  [0.06, 0.04, -0.01],
  [0.0, 0.02, -0.03],
  [0.04, 0.014, 0.02],
];

/** The form of the body for a set of joints. `sit` 0 to 1 fills the haunch. */
function form(j: Joints, sit: number, mirrored: boolean): Field {
  const [pel, loin, chest, neck, nape, head] = j;
  const dx = chest[0] - loin[0],
    dy = chest[1] - loin[1],
    dz = chest[2] - loin[2];
  // The breastbone stands forward of the spine.
  const l = hypot(dx, dy, dz);
  const keelAt: P3 = mirrored
    ? [0, chest[1] - (dz / l) * 0.03 + (dy / l) * 0.004, chest[2] + (dy / l) * 0.032 + (dz / l) * 0.006]
    : [chest[0] * 0.8, chest[1] - 0.02, chest[2] * 0.8];
  const spine: [Field, number][] = [
    [limb(pel, loin, 0.064 + 0.014 * sit, 0.05 + 0.01 * sit, 0.96), 0.05],
    [limb(loin, chest, 0.05 + 0.01 * sit, 0.066, 0.9), 0.05],
    [limb(chest, neck, 0.073, 0.05, 0.97), 0.05],
    [limb(keelAt, neck, 0.055, 0.041, 0.96), 0.06],
    [limb(neck, nape, 0.052, 0.039, 0.96), 0.045],
    [limb(nape, head, 0.0315, 0.033), 0.04],
    [egg([head[0], head[1] + 0.024, head[2] + 0.01], [0.044, 0.044, 0.048]), 0.05],
  ];
  const legs: Field[] = [];
  for (const side of mirrored ? [0] : [0, 1]) {
    const [s, e, w, t] = j.slice(J.front + side * 4);
    const [h, k, o, p] = j.slice(J.hind + side * 4);
    const pad = (at: P3, r: number): Field => limb([at[0], at[1], at[2] - 0.006], [at[0], at[1] - 0.001, at[2] + 0.017], r, r * 0.86, 1.06);
    const parts: [Field, number][] = [
      [limb(s, e, 0.04, 0.02, 0.72), 0],
      [limb(e, w, 0.0235, 0.0165), 0.02],
      [limb(w, t, 0.0165, 0.0175), 0.012],
      [pad(t, 0.0205), 0.012],
    ];
    const back: [Field, number][] = [
      [limb(h, k, mix(0.066, 0.08, sit), mix(0.027, 0.038, sit), mix(0.62, 0.6, sit)), 0],
      [limb(k, o, 0.025, 0.0125), 0.03],
      [limb(o, p, 0.0132, 0.0122), 0.014],
      [pad(p, 0.0156), 0.014],
    ];
    for (const set of [parts, back])
      legs.push((x, y, z) => {
        let d = set[0][0](x, y, z);
        // The lower limb cannot reach this far up, so leave it out.
        if (y > 0.3 && d > 0.05) return d;
        for (let i = 1; i < set.length; i++) d = join(d, set[i][0](x, y, z), set[i][1]);
        return d;
      });
  }
  const n = spine.length;
  return (sx, y, z) => {
    const x = mirrored ? abs(sx) : sx;
    let d = spine[0][0](x, y, z);
    for (let i = 1; i < n; i++) d = join(d, spine[i][0](x, y, z), spine[i][1]);
    for (let i = 0; i < legs.length; i++) d = join(d, legs[i](x, y, z), i % 2 ? mix(0.03, 0.046, sit) : 0.036);
    // It stands on the floor.
    return max(d, -y);
  };
}

/** Which joint each bone starts at, and which it points to. A paw keeps level. */
const BONES: [from: number, to: number][] = [
  [J.pelvis, J.loin],
  [J.loin, J.chest],
  [J.chest, J.neck],
  [J.neck, J.nape],
  [J.nape, J.head],
  [J.head, -1],
];
for (const s of [0, 4]) {
  const a = J.front + s;
  BONES.push([a, a + 1], [a + 1, a + 2], [a + 2, -1]);
}
for (const s of [0, 4]) {
  const a = J.hind + s;
  BONES.push([a, a + 1], [a + 1, a + 2], [a + 2, a + 3], [a + 3, -1]);
}

const vx = new Vector3(),
  vy = new Vector3(),
  vz = new Vector3();
/** A frame at a point whose z runs along `dir` and whose x stays as near as it can to `right`. */
function aim(out: Matrix4, dir: Vector3, right: Vector3, at: Vector3): Matrix4 {
  vz.copy(dir).normalize();
  vx.copy(right).addScaledVector(vz, -right.dot(vz)).normalize();
  vy.crossVectors(vz, vx);
  return out.makeBasis(vx, vy, vz).setPosition(at);
}

interface Rig {
  joints: Vector3[];
  /** 0 the body lies along z, 1 it follows its own curve across the floor. */
  curl: number;
  /** Orientation of the head, and of each paw. */
  head: Quaternion;
  paws: Quaternion[];
}

class Bones {
  readonly rest: Matrix4[] = [];
  readonly now: Matrix4[] = Array.from({ length: B.count }, () => new Matrix4());
  private readonly dir = new Vector3();
  private readonly right = new Vector3();
  private readonly turn = new Matrix4();

  constructor() {
    const stand: Rig = {
      joints: STAND.map((p) => new Vector3(...p)),
      curl: 0,
      head: new Quaternion(),
      paws: [0, 1, 2, 3].map(() => new Quaternion()),
    };
    this.frames(stand, this.now);
    for (const m of this.now) this.rest.push(m.clone().invert());
  }

  private frames(rig: Rig, out: Matrix4[]): void {
    for (let b = 0; b < B.count; b++) {
      const [from, to] = BONES[b];
      const at = rig.joints[from];
      if (to < 0) {
        const q = b === B.head ? rig.head : b < B.hind ? rig.paws[b === B.front + 2 ? 0 : 1] : rig.paws[b === B.hind + 3 ? 2 : 3];
        out[b].makeRotationFromQuaternion(q).setPosition(at);
        continue;
      }
      this.dir.subVectors(rig.joints[to], at);
      this.right.set(1, 0, 0);
      if (rig.curl > 0 && b < B.head) {
        const l = hypot(this.dir.x, this.dir.z) || 1;
        this.right.lerp(vx.set(this.dir.z / l, 0, -this.dir.x / l), rig.curl).normalize();
      }
      aim(out[b], this.dir, this.right, at);
    }
  }

  pose(rig: Rig, into?: Float32Array): void {
    this.frames(rig, this.now);
    for (let b = 0; b < B.count; b++) {
      this.now[b].multiply(this.rest[b]);
      if (into) this.now[b].toArray(into, b * 16);
    }
    void this.turn;
  }
}

/** The sculpted body with its weights and the two pressed poses. */
function sculpt(bones: Bones): BufferGeometry {
  const stand = form(STAND, 0, true);
  const g = carve(stand, [-0.115, -0.012, -0.24], [0.115, 0.65, 0.23], 0.0071);
  const p = g.getAttribute('position').array as Float32Array;
  const nor = g.getAttribute('normal').array as Float32Array;
  const n = p.length / 3;
  const index = g.index!.array;

  // Weights: each vertex follows the limbs nearest to it, then neighbours share.
  const reach = BONES.map(([from, to]): Field => {
    const a = STAND[from];
    if (to < 0) return from === J.head ? egg([a[0], a[1] + 0.03, a[2] + 0.01], [0.04, 0.03, 0.05]) : limb(a, [a[0], a[1] - 0.01, a[2] + 0.02], 0.013, 0.014);
    return limb(a, STAND[to], 0.02, 0.012);
  });
  const own = [0.05, 0.05, 0.055, 0.045, 0.036, 0.03];
  let w = new Float32Array(n * B.count);
  for (let i = 0; i < n; i++) {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2];
    let sum = 0;
    for (let b = 0; b < B.count; b++) {
      if (b >= B.front) {
        const right = b >= B.hind ? b >= B.hind + 4 : b >= B.front + 3;
        if (right !== x < 0) continue;
      }
      const thick = b < 6 ? own[b] : b === B.front || b === B.front + 3 ? 0.03 : b === B.hind || b === B.hind + 4 ? 0.045 : 0.008;
      const s = exp(-max(0, reach[b](x, y, z) - thick + 0.016) / 0.011);
      w[i * B.count + b] = s + 1e-7;
      sum += s + 1e-7;
    }
    for (let b = 0; b < B.count; b++) w[i * B.count + b] /= sum;
  }
  const relax = (values: Float32Array, size: number, passes: number): Float32Array<ArrayBuffer> => {
    let from = new Float32Array(values);
    for (let pass = 0; pass < passes; pass++) {
      const next = new Float32Array(from);
      const count = new Float32Array(n).fill(1);
      for (let t = 0; t < index.length; t += 3)
        for (let e = 0; e < 3; e++) {
          const a = index[t + e],
            b = index[t + ((e + 1) % 3)];
          for (let k = 0; k < size; k++) next[a * size + k] += from[b * size + k];
          count[a]++;
        }
      for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) next[i * size + k] /= count[i];
      from = next;
    }
    return from;
  };
  w = relax(w, B.count, 7);
  const si = new Uint16Array(n * 4),
    sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let slot = 0; slot < 4; slot++) {
      let best = 0,
        top = -1;
      for (let b = 0; b < B.count; b++)
        if (w[i * B.count + b] > top) {
          top = w[i * B.count + b];
          best = b;
        }
      si[4 * i + slot] = best;
      sw[4 * i + slot] = max(0, top);
      sum += max(0, top);
      w[i * B.count + best] = -1;
    }
    for (let slot = 0; slot < 4; slot++) sw[4 * i + slot] /= sum;
  }
  g.setAttribute('skinIndex', new BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new BufferAttribute(sw, 4));

  // Press the skin onto each sculpted pose, and store the difference in the rest pose.
  const morphP: BufferAttribute[] = [],
    morphN: BufferAttribute[] = [];
  const blend = new Matrix4(),
    back = new Matrix4();
  const v = new Vector3(),
    m = new Vector3(),
    grad = [0, 0, 0];
  for (const [target, sit, mirrored, curl] of [
    [SIT, 1, true, 0],
    [CURL, 1, false, 1],
  ] as [Joints, number, boolean, number][]) {
    const field = form(target, sit, mirrored);
    bones.pose({
      joints: target.map((q) => new Vector3(...q)),
      curl,
      head: curl ? SLEEP_HEAD : new Quaternion(),
      paws: [0, 1, 2, 3].map(() => new Quaternion()),
    });
    const inverse: Float32Array = new Float32Array(n * 16);
    const posed = new Float32Array(p.length);
    const shift = new Float32Array(p.length);
    const buried = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const e = blend.elements.fill(0);
      for (let s = 0; s < 4; s++) {
        const k = bones.now[si[4 * i + s]].elements,
          weight = sw[4 * i + s];
        for (let c = 0; c < 16; c++) e[c] += k[c] * weight;
      }
      back.copy(blend).invert().toArray(inverse, i * 16);
      v.fromArray(p, 3 * i).applyMatrix4(blend).toArray(posed, 3 * i);
      buried[i] = smooth(-0.022, -0.008, field(v.x, v.y, v.z));
    }
    const press = (steps: number, limit: number) => {
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < steps; k++) {
          const x = posed[3 * i] + shift[3 * i],
            y = posed[3 * i + 1] + shift[3 * i + 1],
            z = posed[3 * i + 2] + shift[3 * i + 2];
          const distance = field(x, y, z);
          if (!buried[i] || abs(distance) < 0.00016) break;
          const s = slope(field, x, y, z, 0.002, grad);
          const step = clamp(distance / s, -limit, limit) * buried[i];
          for (let a = 0; a < 3; a++) shift[3 * i + a] -= grad[a] * step;
        }
      }
    };
    press(3, 0.014);
    shift.set(relax(shift, 3, 4));
    press(2, 0.008);
    const dp = new Float32Array(p.length),
      dn = new Float32Array(p.length);
    for (let i = 0; i < n; i++) {
      back.fromArray(inverse, i * 16);
      v.set(posed[3 * i] + shift[3 * i], posed[3 * i + 1] + shift[3 * i + 1], posed[3 * i + 2] + shift[3 * i + 2]);
      slope(field, v.x, v.y, v.z, 0.002, grad);
      v.applyMatrix4(back);
      dp[3 * i] = v.x - p[3 * i];
      dp[3 * i + 1] = v.y - p[3 * i + 1];
      dp[3 * i + 2] = v.z - p[3 * i + 2];
      m.fromArray(grad).transformDirection(back);
      for (let a = 0; a < 3; a++) dn[3 * i + a] = (m.getComponent(a) - nor[3 * i + a]) * buried[i];
    }
    morphP.push(new BufferAttribute(dp, 3));
    morphN.push(new BufferAttribute(dn, 3));
  }
  g.morphAttributes.position = morphP;
  g.morphAttributes.normal = morphN;
  g.morphTargetsRelative = true;
  return g;
}

const SLEEP_HEAD = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.75).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.12));

// ── The mask ──────────────────────────────────────────────────────────────────────────────────

/** Eye, as the mask is seen from the front: centre, half length, half height, tilt. */
const EYE = { x: 0.038, y: 0.0295, long: 0.024, high: 0.022, tilt: 0.235 };

function maskField(): Field {
  const skull = egg([0, 0.034, 0.012], [0.064, 0.056, 0.063]);
  // A straight fine wedge from the brow to the nose: no stop, or it turns into a dog.
  const muzzle = limb([0, 0.012, 0.05], [0, -0.024, 0.166], 0.04, 0.0088, 0.84);
  const bridge = limb([0, 0.045, 0.052], [0, -0.012, 0.16], 0.02, 0.0075, 0.9);
  const jaw = limb([0, -0.014, 0.03], [0, -0.033, 0.132], 0.03, 0.0072, 0.86);
  // Swept cheeks: two points a side, like the rim of a carved mask.
  const cheek = limb([0.032, 0.006, 0.036], [0.102, -0.006, -0.026], 0.036, 0.0035);
  const ruff = limb([0.024, -0.014, 0.03], [0.074, -0.044, -0.016], 0.027, 0.0035);
  const brow = limb([0.014, 0.05, 0.062], [0.05, 0.058, 0.036], 0.014, 0.012);
  return (sx, y, z) => {
    const x = abs(sx);
    let d = join(skull(x, y, z), muzzle(x, y, z), 0.05);
    d = join(d, bridge(x, y, z), 0.024);
    d = join(d, jaw(x, y, z), 0.022);
    d = join(d, cheek(x, y, z), 0.026);
    d = join(d, ruff(x, y, z), 0.02);
    d = join(d, brow(x, y, z), 0.022);
    // The eye lies on a smooth plane, set back a little under the brow.
    return d + 0.0035 * exp(-(((x - 0.041) / 0.026) ** 2 + ((y - 0.024) / 0.014) ** 2)) * smooth(0.02, 0.05, z);
  };
}

/** A tall ear, a leaf of clay curled round its length. Its foot is the origin, its hollow faces +z. */
function ear(): { shell: BufferGeometry; tip: BufferGeometry; lining: BufferGeometry; bead: BufferGeometry } {
  const TALL = 0.205,
    WIDE = 0.049;
  const half = (u: number) => WIDE * pow(1 - u, 0.78) * (0.86 + 0.62 * u * (1 - u) * 2) * (0.7 + 0.3 * smooth(0, 0.22, u)) + 0.0006;
  const at = (u: number, v: number, lift: number, out: number[]) => {
    const w = half(u);
    const x = v * w + 0.02 * u * u;
    const hollow = 0.024 * (1 - v * v) * pow(1 - u, 0.55) + 0.01 * u - 0.026 * u * u;
    out.push(x, u * TALL, -hollow + lift);
  };
  const sheet = (u0: number, u1: number, nu: number, v1: number, lift: (u: number, v: number) => number, front: boolean) => {
    const pos: number[] = [],
      index: number[] = [];
    const nv = 24;
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const u = mix(u0, u1, i / nu),
          v = ((j / nv) * 2 - 1) * v1;
        at(u, v, lift(u, v), pos);
        if (i < nu && j < nv) {
          const a = i * (nv + 1) + j,
            b = a + 1,
            c = a + nv + 1,
            d = c + 1;
          if (front) index.push(a, b, d, a, d, c);
          else index.push(a, d, b, a, c, d);
        }
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  const thick = (u: number, v: number) => 0.0075 * (1 - v ** 4) * (1 - 0.6 * u) + 0.0001;
  const DIP = 0.66;
  const outer = (u0: number, u1: number, n: number) =>
    mergeGeometries([sheet(u0, u1, n, 1, (u, v) => -thick(u, v), false), sheet(u0, u1, n, 1, (_, v) => 0.0012 * (1 - v ** 6), true)])!;
  const lining = sheet(0.03, 0.9, 40, 0.74, (u, v) => 0.0016 + 0.0013 * (1 - u) * pow(abs(cos((v / 0.74) * PI * 2.5)), 0.7), true);
  const path: Vector3[] = [];
  const point: number[] = [];
  for (let i = -24; i <= 24; i++) {
    const u = 0.03 + 0.88 * (1 - abs(i) / 24);
    point.length = 0;
    at(u, 0.76 * Math.sign(i || 1) * (i === 0 ? 0 : 1), 0.0022, point);
    path.push(new Vector3(point[0], point[1], point[2]));
  }
  const bead = new TubeGeometry(new CatmullRomCurve3(path), 110, 0.0014, 6);
  bead.deleteAttribute('uv');
  return { shell: outer(0, DIP, 30), tip: outer(DIP, 1, 20), lining, bead };
}

// ── Ceramic with inlay ────────────────────────────────────────────────────────────────────────

interface Glaze {
  [name: string]: IUniform;
  tint: IUniform<Color>;
  /** Light in the inlay. */
  inlay: IUniform<number>;
  /** Night: the clay holds a little of its own light, more towards its edges. */
  ember: IUniform<number>;
  /** Light that falls on it from its own tails, from behind. */
  wash: IUniform<number>;
  floorY: IUniform<number>;
  /** Height up to which it exists, for arrival. */
  reveal: IUniform<number>;
  lookAt: IUniform<Vector2>;
  /** Openness of the eyes, how far they smile, and their light. */
  open: IUniform<number>;
  smile: IUniform<number>;
  /** Lids of clay: 1 shut in sleep. */
  shut: IUniform<number>;
  eye: IUniform<number>;
  eyeTint: IUniform<Color>;
}

const PAINT_COMMON = /* glsl */ `
  uniform vec3 tint; uniform float inlay; uniform float wash; uniform float ember; uniform float floorY; uniform float reveal;
  uniform vec2 lookAt; uniform float open; uniform float smile; uniform float shut; uniform float eye; uniform vec3 eyeTint;
  uniform vec3 cClay; uniform vec3 cBrass; uniform vec3 cBronze; uniform vec3 cInk; uniform vec3 cFelt; uniform vec3 cHot;
  varying vec3 vRest; varying vec3 vRestN; varying float vHigh; varying vec3 vBack;
  float cover(float d) { float a = fwidth(d) * 0.75 + 1e-6; return 1.0 - smoothstep(-a, a, d); }
  float seg(vec2 p, vec2 a, vec2 b, float wa, float wb) {
    vec2 q = p - a, e = b - a; float t = clamp(dot(q, e) / dot(e, e), 0.0, 1.0);
    return length(q - e * t) - mix(wa, wb, t);
  }
  // A brush stroke: thin, full, thin, along a bent line.
  float stroke(vec2 p, vec2 a, vec2 c, vec2 b, float w) {
    float d = 1.0; vec2 last = a;
    for (int i = 1; i <= 7; i++) {
      float t = float(i) / 7.0; vec2 q = mix(mix(a, c, t), mix(c, b, t), t);
      float t0 = t - 1.0 / 7.0;
      d = min(d, seg(p, last, q, w * sin(3.1416 * pow(t0, 0.7)), w * sin(3.1416 * pow(t, 0.7)) ));
      last = q;
    }
    return d;
  }
  float star4(vec2 p, vec2 r) { p = abs(p) / r; return (pow(p.x, 0.56) + pow(p.y, 0.56) - 1.0) * min(r.x, r.y) * 0.6; }`;

const PAINT_HEAD = /* glsl */ `
  float brass = 0.0, glass = 0.0, bronze = 0.0, felt = 0.0; vec3 lit = vec3(0.0);
  vec2 f = vec2(abs(vRest.x), vRest.y);
  float ahead = step(0.0, vRestN.z);
  // Eyes.
  vec2 e = f - vec2(${EYE.x}, ${EYE.y});
  float ct = ${cos(EYE.tilt).toFixed(5)}, st = ${sin(EYE.tilt).toFixed(5)};
  e = vec2(e.x * ct + e.y * st, -e.x * st + e.y * ct);
  float along = e.x / ${EYE.long};
  float lens = (abs(e.y + 0.0016 * along * along) / ${EYE.high} + along * along - 1.0) * 0.0145;
  glass = cover(lens) * ahead;
  // A lid of clay comes down over the glass, to sleep or to smile. A brass lash closes it.
  float closed = max(shut, smile);
  float opening = glass * cover(e.y - mix(${EYE.high}, -${EYE.high} * 1.3, closed));
  float lash = abs(e.y + mix(-0.0052 + 26.0 * e.x * e.x, 0.0042 - 14.0 * e.x * e.x, step(smile, shut))) - mix(0.0016, 0.0032, smile);
  float lashes = cover(lash) * step(abs(e.x), 0.0185) * smoothstep(0.75, 1.0, closed) * ahead;
  brass = max(brass, cover(abs(lens - 0.001) - 0.0012) * ahead * (1.0 - closed));
  brass = max(brass, lashes * (1.0 - smile));
  glass = max(opening, lashes * smile);
  // The liner draws out to the ear.
  brass = max(brass, cover(stroke(f, vec2(0.052, 0.036), vec2(0.066, 0.045), vec2(0.0705, 0.062), 0.0030)) * ahead);
  brass = max(brass, cover(stroke(f, vec2(0.023, 0.016), vec2(0.014, 0.004), vec2(0.0125, -0.014), 0.0019)) * ahead);
  brass *= 1.0 - glass;
  float side = vRest.x > 0.0 ? 1.0 : -1.0;
  vec2 g = vec2(lookAt.x * side, lookAt.y);
  g = vec2(g.x * ct + g.y * st, -g.x * st + g.y * ct);
  float lid = (abs(e.y + 0.0016 * along * along) / (${EYE.high} * 0.86 * max(open, 0.02)) + pow(e.x / (${EYE.long} * 0.86), 2.0) - 1.0) * 0.006;
  float gleam = cover(lid);
  vec2 k = e - g;
  float pupil = 1.0 - smoothstep(0.007, 0.0105, length(k * vec2(1.02, 0.92)));
  float glint = cover(length(k - vec2(-0.003 * side, 0.004)) - 0.0034);
  float iris = 1.0 - smoothstep(0.0135, 0.015, length(k * vec2(0.92, 0.86)));
  // Brightest low in the iris: a lamp seen through amber.
  float fire = mix(0.7, 1.25, smoothstep(0.014, 0.002, length(k + vec2(0.0, 0.006)))) ;
  vec3 gold = mix(eyeTint * vec3(1.0, 0.74, 0.36), mix(eyeTint, cHot, 0.4), smoothstep(0.0125, 0.002, length(k + vec2(0.0, 0.004))));
  lit += gold * eye * (opening * gleam * (iris * fire * (1.0 - pupil) + 0.025 + glint) + cover(lash + 0.00095) * step(abs(e.x), 0.0165) * smile * smoothstep(0.75, 1.0, closed) * ahead);
  // Brow marks, forehead star, the line of the nose, two strokes on the cheek.
  float marks = cover(stroke(f, vec2(0.0125, 0.0475), vec2(0.021, 0.063), vec2(0.036, 0.0665), 0.0036)) * ahead;
  float sigil = cover(star4(vec2(vRest.x, vRest.y - 0.0605), vec2(0.0115, 0.021))) * ahead;
  marks = max(marks, sigil);
  marks = max(marks, cover(seg(f, vec2(0.0, 0.032), vec2(0.0, -0.004), 0.0014, 0.0004)) * ahead);
  marks = max(marks, cover(stroke(f, vec2(0.056, 0.0075), vec2(0.073, 0.006), vec2(0.09, -0.0015), 0.0034)) * ahead);
  marks = max(marks, cover(stroke(f, vec2(0.049, -0.006), vec2(0.06, -0.0125), vec2(0.0705, -0.028), 0.0028)) * ahead);
  brass = max(brass, marks * (1.0 - glass));
  lit += tint * marks * inlay * (0.35 + sigil * 1.1);
  // Nose, and a fine lip that lifts at the corner.
  float tip = 0.1665 - vRest.z + 0.4 * (vRest.y + 0.02);
  bronze = cover(tip);
  brass = max(brass, cover(abs(tip) - 0.0009));
  float lip = vRest.y + 0.0285 - 0.21 * (0.17 - vRest.z) - 3.6 * pow(max(0.0, 0.118 - vRest.z), 2.0) * step(0.08, vRest.z);
  brass = max(brass, cover(abs(lip) - 0.00055) * smoothstep(0.082, 0.09, vRest.z) * step(vRest.z, 0.17) * step(0.2, abs(vRestN.x)));
`;

const PAINT_BODY = /* glsl */ `
  float brass = 0.0, glass = 0.0, bronze = 0.0, felt = 0.0; vec3 lit = vec3(0.0);
  float ahead = step(0.0, vRest.z);
  // Stockings: bronze glaze to a pointed hem.
  float hem = ahead > 0.5
    ? vRest.y - 0.118 - 0.022 * vRestN.z
    : vRest.y - 0.1 - 0.02 * vRestN.z;
  bronze = cover(hem);
  brass = max(brass, cover(abs(hem - 0.004) - 0.0016));
  brass = max(brass, cover(abs(hem - 0.0105) - 0.0006));
  // A sundial on each haunch, five hours marked.
  vec2 h = vRest.zy - vec2(-0.112, 0.288);
  float flank = smoothstep(0.35, 0.5, vRestN.x * sign(vRest.x)) * step(vRest.z, -0.02);
  float r = length(h), a = atan(h.y, h.x);
  float dial = min(abs(r - 0.044) - 0.0010, abs(r - 0.0165) - 0.0009);
  float hour = mod(a + 0.5236 * 0.5, 0.5236) - 0.5236 * 0.5;
  dial = min(dial, max(abs(hour) * r - 0.0009, abs(r - 0.036) - 0.0045));
  float sun = star4(h, vec2(0.0125));
  dial = min(dial, sun);
  float marks = cover(dial) * flank;
  // The bib of a shrine fox, in terracotta glaze with a brass hem.
  float fore = smoothstep(-0.012, 0.03, vRest.z - 0.128 + 0.25 * (vRest.y - 0.43));
  float under = vRest.y - mix(0.425, 0.334 + 1.25 * abs(vRest.x) - 2.2 * vRest.x * vRest.x, fore);
  float over = 0.468 - vRest.y + 0.36 * (vRest.z - 0.14);
  float bib = min(under, over);
  float torso = step(0.075, vRest.z + 0.4 * (vRest.y - 0.4));
  felt = cover(-bib) * torso;
  brass = max(brass, cover(abs(bib) - 0.0017) * torso);
  brass = max(brass, cover(abs(under - 0.0068) - 0.0006) * step(0.0, over) * torso);
  // A spine line, and a star on the breast.
  float back = cover(abs(vRest.x) - 0.0011) * smoothstep(0.3, 0.6, vRestN.y - vRestN.z * 0.8) * step(vRest.z, 0.15);
  marks = max(marks, back);
  vec2 c = vec2(vRest.x, vRest.y - 0.385);
  float chest = smoothstep(0.3, 0.5, vRestN.z) * step(0.03, vRest.z);
  float jewel = cover(star4(c, vec2(0.0225, 0.036))) * chest;
  marks = max(marks, jewel);
  brass = max(brass, marks);
  lit += tint * marks * inlay * (0.3 + 1.2 * jewel);
`;

function glaze(paint: string, light: Glaze): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.34 });
  // Each part is painted by its own program.
  m.customProgramCacheKey = () => paint;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, {
      cClay: { value: new Color(TONE.ceramic) },
      cBrass: { value: new Color(TONE.brass) },
      cBronze: { value: new Color(TONE.bronze) },
      cInk: { value: new Color(TONE.ink) },
      cFelt: { value: new Color(TONE.felt) },
      cHot: { value: new Color(TONE.lightHot) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float floorY; varying vec3 vRest; varying vec3 vRestN; varying float vHigh; varying vec3 vBack;')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n#ifdef USE_SKINNING\ntransformed.y = max(0.0, transformed.y);\n#endif')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvRestN = objectNormal;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvRest = position; vHigh = (modelMatrix * vec4(transformed, 1.0)).y - floorY; vBack = normalize((viewMatrix * vec4(0.0, 0.45, -0.9, 0.0)).xyz);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINT_COMMON}`)
      .replace(
        '#include <color_fragment>',
        `if (vHigh > reveal) discard;
        ${paint}
        vec3 stock = cClay;
        stock = mix(stock, cBronze * 0.62, bronze);
        stock = mix(stock, cFelt, felt);
        stock = mix(stock, cBrass * 1.12, brass);
        stock = mix(stock, cInk * 0.55, glass);
        diffuseColor.rgb = stock;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(mix(mix(roughness, 0.24, bronze), 0.52, felt), 0.27, brass), 0.08, glass);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(mix(0.02, 0.35, bronze), 0.72, brass) * (1.0 - glass);')
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += lit;
        float behind = clamp(dot(normal, normalize(vBack)) * 0.8 + 0.2, 0.0, 1.0);
        totalEmissiveRadiance += tint * stock * behind * behind * wash * (1.0 - glass);
        float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        totalEmissiveRadiance += tint * stock * vec3(1.0, 0.86, 0.62) * ember * (0.32 + 0.92 * edge * edge * edge) * (1.0 - glass);
        totalEmissiveRadiance += tint * 2.2 * smoothstep(0.03, 0.0, reveal - vHigh) * step(reveal, 1.5);`,
      );
  };
  return m;
}

// ── Tails of light ────────────────────────────────────────────────────────────────────────────

const TAILS = 5;
const KNOTS = 10;

function plumes() {
  const uniforms = {
    knots: { value: Array.from({ length: TAILS * KNOTS }, () => new Vector3()) },
    tint: { value: new Color(TONE.light) },
    deep: { value: new Color(TONE.gilt) },
    hot: { value: new Color(TONE.lightHot) },
    /** Per tail: girth, brightness, flare at the tip, how amber it is. */
    state: { value: Array.from({ length: TAILS }, () => new Vector4(1, 1, 0, 0)) },
    amber: { value: new Color(TONE.amber) },
    time: { value: 0 },
    night: { value: 0 },
    grown: { value: 1 },
  };
  const curve = /* glsl */ `
    uniform vec3 knots[${TAILS * KNOTS}]; uniform vec4 state[${TAILS}]; uniform float time; uniform float grown;
    vec3 at(int tail, float t) {
      float x = clamp(t, 0.0, 0.9999) * ${(KNOTS - 1).toFixed(1)}; int i = int(x); float u = x - float(i); int o = tail * ${KNOTS};
      vec3 a = knots[o + max(i - 1, 0)], b = knots[o + i], c = knots[o + min(i + 1, ${KNOTS - 1})], d = knots[o + min(i + 2, ${KNOTS - 1})];
      return 0.5 * (2.0 * b + (c - a) * u + (2.0 * a - 5.0 * b + 4.0 * c - d) * u * u + (3.0 * (b - c) + d - a) * u * u * u);
    }`;
  const STEPS = 56,
    ROUND = 18;
  const pos: number[] = [],
    index: number[] = [];
  // Back to front, so the middle tail lies over its neighbours.
  for (const tail of [0, 4, 1, 3, 2]) {
    const base = pos.length / 3;
    for (let i = 0; i <= STEPS; i++)
      for (let j = 0; j <= ROUND; j++) {
        pos.push(i / STEPS, j / ROUND, tail);
        if (i < STEPS && j < ROUND) {
          const a = base + i * (ROUND + 1) + j;
          index.push(a, a + 1, a + ROUND + 2, a, a + ROUND + 2, a + ROUND + 1);
        }
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  const blend = {
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  } as const;
  const body = new ShaderMaterial({
    ...blend,
    side: DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      ${curve}
      varying vec3 vN; varying vec3 vV; varying vec3 vAt; varying vec4 vState;
      void main() {
        float t = position.x, a = position.y * 6.2831853; int tail = int(position.z + 0.5);
        vec4 s = state[tail];
        float r = t * grown;
        vec3 p = at(tail, r);
        vec3 along = normalize(at(tail, r + 0.03) - at(tail, r - 0.03) + vec3(0.0, 1e-5, 0.0));
        vec3 n1 = normalize(cross(along, normalize(mix(vec3(0.13, 0.09, 1.0), vec3(1.0, 0.06, 0.0), s.w)))), n2 = cross(along, n1);
        // A fox's brush: slim at the root, full past the middle, drawn to a point.
        float girth = 0.0075 * (1.0 - t) + 0.0435 * s.x * 3.42 * pow(t, 1.25) * pow(1.0 - t, 0.78) * mix(0.75, 1.0, grown);
        girth *= 1.0 + 0.05 * sin(t * 9.0 - time * 2.6 + float(tail) * 1.7);
        vec3 n = n1 * cos(a) + n2 * sin(a);
        p += n * girth;
        p.y = max(0.001, p.y);
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        float lean = 0.35 * (0.5 - t);
        vN = normalize(normalMatrix * (n - along * lean)); vV = normalize(-view.xyz);
        vAt = vec3(t, position.y, position.z); vState = s;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform vec3 deep; uniform vec3 hot; uniform vec3 amber; uniform float time; uniform float night;
      varying vec3 vN; varying vec3 vV; varying vec3 vAt; varying vec4 vState;
      float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
      void main() {
        if (!gl_FrontFacing) discard;
        float t = vAt.x, around = vAt.y;
        float facing = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        vec3 own = mix(tint, amber, vState.w);
        // Locks of light run along it, each at its own pace.
        float lanes = around * 9.0 + 0.6 * sin(t * 5.0 + vAt.z);
        float lock = floor(lanes), across = abs(fract(lanes) - 0.5) * 2.0;
        float seam = smoothstep(0.55, 1.0, across);
        float run = 0.5 + 0.5 * sin(t * 13.0 - time * (2.2 + hash(lock) * 1.6) + hash(lock + vAt.z * 7.0) * 6.28);
        // The tip is white fire with a toothed edge, as a fox's is.
        float teeth = 0.77 + 0.05 * abs(fract(around * 6.0 + 0.25) - 0.5) * 2.0 - 0.05;
        float tip = smoothstep(teeth, teeth + 0.02, t);
        float core = pow(facing, 2.4);
        float rim = pow(1.0 - facing, 2.2);
        // Honey at the edge, champagne at the heart.
        vec3 honey = deep * vec3(0.92, 0.66, 0.36);
        vec3 c = mix(honey, own * vec3(1.0, 0.93, 0.8), 0.12 + 0.88 * core);
        c = mix(c, hot, core * core * (0.3 + 0.35 * run) * smoothstep(0.1, 0.6, t));
        c *= mix(vec3(1.0), vec3(0.86, 0.68, 0.45), seam * (1.0 - tip));
        c = mix(c, mix(own * vec3(1.06, 0.9, 0.62), hot * 1.12, smoothstep(0.1, 0.75, facing)) * (0.96 + 0.1 * run), tip * 0.95);
        float root = smoothstep(0.0, 0.1, t);
        float level = vState.y * (0.86 + 0.18 * run + 0.2 * tip * vState.z);
        float alpha = root * mix(0.93, 0.84, night) * smoothstep(0.02, 0.4, facing + 0.12) * min(1.0, 0.35 + vState.y);
        vec3 light = c * level * root * mix(0.9, 0.78, night) * smoothstep(0.0, 0.3, facing + 0.05) + own * rim * 0.22 * vState.y * root;
        gl_FragColor = vec4(light, alpha);
        #include <colorspace_fragment>
      }`,
  });
  // Back faces are discarded in the shader. Neither pass needs back-to-front sorting.
  body.forceSinglePass = true;
  const mesh = new Mesh(g, body);
  mesh.frustumCulled = false;

  // A flame stands on each tip.
  const quad: number[] = [],
    qi: number[] = [];
  for (let k = 0; k < TAILS; k++) {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      quad.push(x, y, k);
    qi.push(4 * k, 4 * k + 1, 4 * k + 2, 4 * k, 4 * k + 2, 4 * k + 3);
  }
  const fg = new BufferGeometry();
  fg.setAttribute('position', new Float32BufferAttribute(quad, 3));
  fg.setIndex(qi);
  const flame = new ShaderMaterial({
    ...blend,
    side: DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      ${curve}
      varying vec2 vP; varying vec4 vState; varying float vTail;
      void main() {
        int tail = int(position.z + 0.5); vState = state[tail]; vTail = position.z;
        vec3 end = at(tail, grown), before = at(tail, grown - 0.06);
        vec4 view = modelViewMatrix * vec4(end, 1.0), v0 = modelViewMatrix * vec4(before, 1.0);
        vec2 off = normalize(view.xy - v0.xy + vec2(0.0, 0.004));
        // A flame burns upward, more so the one that is held out.
        vec2 up = normalize(mix(off, vec2(0.0, 1.0), 0.45 + 0.55 * vState.w)), right = vec2(up.y, -up.x);
        float size = 0.07 * (0.8 + 0.75 * vState.z) * smoothstep(0.1, 0.5, grown);
        view.xy += (right * position.x + up * position.y + off * 0.52) * size;
        view.z += 0.01;
        vP = position.xy; gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform vec3 hot; uniform vec3 amber; uniform float time; uniform float night;
      varying vec2 vP; varying vec4 vState; varying float vTail;
      void main() {
        vec3 own = mix(tint, amber, vState.w);
        vec2 p = vP + vec2(0.04 * vP.y * sin(vP.y * 4.0 - time * 5.0 + vTail), 0.12);
        // A bead of fire with a little lick above it, standing just off the tip.
        float ball = length(p) - 0.2;
        float lick = abs(p.x) - 0.15 * pow(max(0.0, 1.0 - max(p.y - 0.06, 0.0) / 0.5), 1.4);
        float d = min(ball, max(lick, -p.y));
        float inside = smoothstep(0.025, -0.03, d) * step(p.y, 0.55);
        float halo = exp(-dot(p, p) * 6.0) * smoothstep(1.0, 0.6, length(vP));
        vec3 c = mix(own * 1.05, hot * 1.1, smoothstep(-0.02, -0.14, d)) * inside + own * halo * (0.25 + 0.4 * night);
        float k = vState.y * (0.75 + 0.5 * vState.z);
        gl_FragColor = vec4(c * k, inside * 0.9 * min(1.0, vState.y));
        #include <colorspace_fragment>
      }`,
  });
  flame.forceSinglePass = true;
  const flames = new Mesh(fg, flame);
  flames.frustumCulled = false;
  mesh.renderOrder = 1;
  flames.renderOrder = 2;
  return { mesh, flames, uniforms };
}

// ── The character ─────────────────────────────────────────────────────────────────────────────

/** Where a tail wants to be. i from -2 to 2, s from root to tip, relative to the root of the tails. */
type Fan = (out: Vector3, i: number, s: number, t: number, live: number) => void;
const FANS: Record<Mood, Fan> = {
  // At rest: an open hand of flames, each swaying out of step.
  idle(out, i, s, t, live) {
    const sway = 0.035 * live * sin(t * 0.9 + i * 1.3);
    arc(out, i, s, 0.2, 0.93, 0.04);
    // An S in each, tips turning out.
    out.x += sway * s * s + 0.13 * s * (1.05 - s) * sin(4.6 * s - 2.2 - t * 1.1 * live + i * 0.8) + 0.03 * i * s ** 4;
  },
  // Listening: held up straight and still, close together like a raised fan.
  listening(out, i, s) {
    arc(out, i, s, 0.091, 1.1, 0.038);
    out.x += 0.03 * i * sin(PI * s);
  },
  // Thinking: they plait themselves into one column. The odd one taps.
  thinking(out, i, s, t, live) {
    const turn = s * 7.4 - t * 0.9 * live + (i * TAU) / 5;
    const r = 0.075 * sin(PI * min(1, s * 1.08 + 0.02)) + 0.012 + 0.05 * smooth(0.82, 1, s);
    out.set(r * cos(turn) + 0.1 * sin(PI * s * 0.9), 0.96 * s, r * sin(turn) - 0.1 * sin(PI * min(1, s * 0.8)) - 0.05);
    if (i === 2) {
      const tap = pow(max(0, sin(t * 5.2 * live + 0.6)), 6) * live;
      const k = smooth(0.55, 1, s);
      out.x += 0.19 * k;
      out.y -= (0.07 + 0.075 * tap) * k * k;
    }
  },
  // Speaking: a wide fan, the tips rolled outward like a lily.
  speaking(out, i, s, t, live) {
    arc(out, i, s, 0.244, 0.89, 0.055);
    const roll = pow(s, 4);
    out.x += 0.035 * i * roll + 0.012 * s * live * sin(6 * s - t * 3 + i);
    out.y -= 0.033 * i * i * roll;
    out.z += (0.08 + 0.035 * i * i) * s * s;
  },
  // Waiting on you: one reaches over the head with its light. The rest lie back, low, out of the way.
  'needs-you'(out, i, s, t, live) {
    if (i === 0) {
      const bob = 0.02 * sin(t * 2.6) * live;
      // One long bow: up behind, over the ears, and down in front, turning up at the end.
      const a = 1 - s,
        b0 = a * a * a * a,
        b1 = 4 * a * a * a * s,
        b2 = 6 * a * a * s * s,
        b3 = 4 * a * s * s * s,
        b4 = s * s * s * s;
      out.set(
        -(b2 * 0.02 + b3 * 0.23 + b4 * 0.266),
        b1 * 0.52 + b2 * 1.32 + b3 * 0.67 + b4 * (0.59 + bob),
        b0 * 0 - b1 * 0.3 - b2 * 0.12 + b3 * 0.66 + b4 * 0.6,
      );
      return;
    }
    const k = i * 0.5;
    out.set(k * 0.34 * s + 0.1 * k * s * s, -0.07 * sin(PI * s) + 0.2 * s * s + 0.012 * sin(t * 1.4 * live + i) * s, -0.27 * s + 0.05 * s * s * abs(k));
  },
  // Approved: the whole fan bursts open, wide and flat as a peacock's.
  approved(out, i, s, t, live) {
    arc(out, i, s, 0.262, 1.1, 0.095);
    out.x += 0.012 * live * sin(t * 3 + i * 2) * s;
    out.y += 0.02 * i * i * s;
  },
  // Asleep: drawn round the body like a quilt.
  unbound(out, i, s) {
    // Five bands side by side, from the rump round in front of the nose.
    const a = -1.15 + (3.5 - 0.16 * i) * s;
    const r = 0.185 + 0.021 * (2 - i) * (0.4 + 0.6 * s) + 0.03 * sin(PI * s);
    const k = smooth(0, 0.3, s);
    out.set((r * cos(a) * 1.05 - 0.075) * k, (-0.012 + 0.012 * (i + 2) * sin(PI * s) - 0.02 * s) * k, (r * sin(a) + 0.2) * k + 0.02 * s);
  },
};
/** One rib of a fan: `wide` is the reach across per step from the middle, `drop` lowers the outer tips. */
function arc(out: Vector3, i: number, s: number, wide: number, tall: number, drop: number): void {
  const top = tall - drop * i * i;
  // They leave the root together, then open.
  out.set(i * wide * s * (0.55 + 0.45 * s), top * s * (1.12 - 0.12 * s), -0.12 * sin(PI * min(1, s * 0.8)) - 0.012 * abs(i));
}

function flick(t: number, at: number) {
  const x = (t + at) % 5.3;
  return x < 0.34 ? sin((x / 0.34) * PI) * sin((x / 0.34) * TAU * 1.5) : 0;
}

export function kit(): Candidate {
  const root = new Group();
  const rig = new Group();
  root.add(rig);

  const light: Glaze = {
    tint: { value: new Color(TONE.light) },
    inlay: { value: 0.2 },
    wash: { value: 0.2 },
    ember: { value: 0 },
    floorY: { value: 0 },
    reveal: { value: 9 },
    lookAt: { value: new Vector2() },
    open: { value: 1 },
    smile: { value: 0 },
    shut: { value: 0 },
    eye: { value: 1 },
    eyeTint: { value: new Color(TONE.light) },
  };

  const bones = new Bones();
  const skeleton = new Skeleton(Array.from({ length: B.count }, () => new Bone()));
  skeleton.computeBoneTexture();
  skeleton.update = () => {};
  const skin = new SkinnedMesh(sculpt(bones), glaze(PAINT_BODY, light));
  skin.bindMode = DetachedBindMode;
  skin.bind(skeleton, new Matrix4());
  skin.frustumCulled = false;
  skin.updateMorphTargets();
  rig.add(skin);

  const head = new Group();
  rig.add(head);
  head.add(new Mesh(carve(maskField(), [-0.112, -0.075, -0.062], [0.112, 0.1, 0.186], 0.004), glaze(PAINT_HEAD, light)));

  const clay = glaze('float brass = 0.0, glass = 0.0, bronze = 0.0, felt = 0.0; vec3 lit = vec3(0.0);', light);
  const dipped = glaze('float brass = 0.0, glass = 0.0, bronze = 1.0, felt = 0.0; vec3 lit = vec3(0.0);', light);
  const gilt = finish(TONE.gilt, 0.28, 0.75, TONE.light, 0);
  const lined = finish(TONE.bronze, 0.38, 0.45, TONE.light, 0);
  // The last bone rotates about the wrist. A rigid three-toed glaze cap preserves
  // the toe silhouette through the extreme wrist bend of the approval wave.
  const palm = egg([0, 0.002, 0], [0.022, 0.0165, 0.022]);
  const toe = egg([0.014, 0.002, 0.019], [0.0108, 0.014, 0.017]);
  const middle = egg([0, 0.003, 0.023], [0.0105, 0.015, 0.018]);
  const padGlaze = glaze(`
    float brass = 0.0, glass = 0.0, bronze = 1.0, felt = 0.0;
    vec2 p = vRest.xz;
    float pad = length((p - vec2(0.0, 0.002)) * vec2(0.89, 1.0)) - 0.011;
    float toe = min(length(vec2(abs(p.x) - 0.014, p.y - 0.02)), length(p - vec2(0.0, 0.026))) - 0.0055;
    brass = cover(min(pad, toe)) * smoothstep(0.3, 0.72, -vRestN.y);
    vec3 lit = brass * tint * (0.14 + 0.82 * smile);
  `, light);
  const pawShape = carve((x, y, z) => max(-0.013 - y,
    join(palm(x, y, z), join(toe(abs(x), y, z), middle(x, y, z), 0.002), 0.006)),
    [-0.031, -0.02, -0.026], [0.031, 0.023, 0.046], 0.0026);
  const paws = [0, 1].map(() => {
    const pad = new Mesh(pawShape, padGlaze);
    rig.add(pad);
    return pad;
  });
  const parts = ear();
  const ears = [1, -1].map((side) => {
    const pivot = new Group();
    const leaf = new Group();
    pivot.position.set(0.0395 * side, 0.058, 0.004);
    leaf.scale.set(side * 0.87, 0.83, 0.95);
    pivot.add(leaf);
    for (const [geometry, material] of [
      [parts.shell, clay],
      [parts.tip, dipped],
      [parts.lining, lined],
      [parts.bead, gilt],
    ] as const)
      leaf.add(new Mesh(geometry, material));
    head.add(pivot);
    return { pivot, side, lie: new Spring(0, 170, 13), splay: new Spring(0, 150, 13), turn: new Spring(0, 150, 13) };
  });

  const tails = plumes();
  root.add(tails.mesh, tails.flames);
  const pool = new Mesh(
    new PlaneGeometry(1.3, 1.3),
    new MeshBasicMaterial({ map: glowTexture(), color: TONE.light, blending: AdditiveBlending, depthWrite: false, transparent: true }),
  );
  pool.rotation.x = -PI / 2;
  pool.position.set(0, 0.011, -0.08);
  root.add(pool);

  // State that moves.
  const pose: Rig = {
    joints: STAND.map((p) => new Vector3(...p)),
    curl: 0,
    head: new Quaternion(),
    paws: [0, 1, 2, 3].map(() => new Quaternion()),
  };
  const morph = skin.morphTargetInfluences!;
  const up = new Follow(0, 0.085),
    sleep = new Follow(0, 0.16),
    go = new Follow(0, 0.1),
    heading = new Follow(0, 0.09),
    yaw = new Follow(0, 0.1),
    pitch = new Follow(0, 0.1),
    paw = new Follow(0, 0.07),
    step = new Follow(0, 0.13);
  const nod = new Spring(0, 120, 13),
    tilt = new Spring(0, 95, 10),
    rise = new Spring(0, 140, 14),
    squash = new Spring(0, 210, 12);
  const knot = new Float32Array(TAILS * KNOTS * 3),
    speed = new Float32Array(TAILS * KNOTS * 3);
  const want = new Vector3(),
    part = new Vector3(),
    base = new Vector3(),
    stem = new Vector3();
  const qa = new Quaternion(),
    qb = new Quaternion();
  const X = new Vector3(1, 0, 0),
    Y = new Vector3(0, 1, 0),
    Z = new Vector3(0, 0, 1);
  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber);
  let mood: Mood = 'idle';
  let since = 9;
  let gait = 0;
  let fresh = true;

  return {
    root,
    update(f) {
      const w = f.weight;
      const calm = f.reduced;
      const dt = calm ? 0 : f.dt;
      const t = calm ? 0.8 : f.time;
      const live = calm ? 0 : 1;
      const beat = calm ? 0 : f.beat;
      const voice = calm ? 0.55 * w.speaking : f.voice * w.speaking;
      if (f.mood !== mood) {
        mood = f.mood;
        since = 0;
      }
      since = dt <= 0 ? 9 : since + dt;
      const ask = w['needs-you'],
        yes = w.approved,
        hear = w.listening,
        think = w.thinking,
        speak = w.speaking,
        off = w.unbound;

      // Trot when it travels, nose into the motion.
      const pace = hypot(f.travel.x, f.travel.z);
      const running = go.to(calm ? 0 : smooth(0.1, 0.4, pace), dt);
      const course = heading.to(!calm && pace > 0.06 ? atan2(f.travel.x, f.travel.z) * smooth(0.06, 0.25, pace) : 0, dt);
      gait += dt * (5 + 12 * min(1, pace));
      const lying = sleep.to(off * (1 - running), dt);
      const stand = up.to(max(ask, running) * (1 - lying), dt);

      // Approved: it springs up and turns once in the air before it sits.
      const gather = sin(PI * smooth(0, 0.135, since)) * live;
      const leap = mood === 'approved' && since < 0.85 ? smooth(0.12, 0.85, since) : 0;
      const spin = TAU * smooth(0.02, 0.98, leap);
      const air = 0.165 * sin(PI * leap);
      const touch = sin(PI * smooth(0.78, 0.98, since));
      const land = squash.to(0.38 * sin(PI * leap) - yes * (1.55 * gather + 0.78 * touch), dt);
      const forward = step.to(ask * (0.09 - 0.08 * gather + 0.04 * beat), dt);
      rig.position.set(0, air, forward);
      rig.rotation.y = course + spin;
      const breath = live * sin(t * 1.7) * (1 - running);

      // The skeleton: a blend of three sculpted poses, then the acting on top.
      const j = pose.joints;
      for (let i = 0; i < J.count; i++) {
        const a = SIT[i],
          b = STAND[i],
          c = CURL[i];
        j[i].set(
          mix(mix(a[0], b[0], stand), c[0], lying),
          mix(mix(a[1], b[1], stand), c[1], lying),
          mix(mix(a[2], b[2], stand), c[2], lying),
        );
      }
      // A change of posture lifts through an arc instead of sliding.
      const awake = 1 - lying;
      const dy = yaw.to(f.look.yaw * awake, dt),
        dp = pitch.to(f.look.pitch * awake, dt);
      const lift = rise.to(0.02 * hear + 0.016 * speak + 0.03 * yes - 0.045 * think + 0.02 * ask - 0.088 * gather * ask + 0.017 * beat * (1 - think), dt) * awake;
      const bow = (0.05 * think - 0.012 * speak - 0.01 * hear) * awake;
      j[J.chest].y += (0.0025 * breath + 0.35 * lift) * awake;
      j[J.neck].y += 0.003 * breath * awake + 0.6 * lift;
      j[J.nape].y += 0.85 * lift;
      j[J.head].y += lift + 0.0035 * breath * awake - 0.012 * think * awake;
      j[J.neck].z += 0.15 * bow;
      j[J.nape].z += 0.5 * bow;
      j[J.head].z += bow;
      // The neck leads the head round.
      j[J.nape].x += 0.014 * dy;
      j[J.head].x += 0.03 * dy + 0.012 * hear * awake;
      j[J.head].z += 0.012 * running * stand;
      j[J.head].y -= 0.03 * running * stand;
      if (land) for (let i = 1; i <= J.head; i++) j[i].y *= 1 + 0.12 * land * (i / J.head);

      // The trot: diagonal pairs, a light bounce.
      if (running > 0.001) {
        for (let leg = 0; leg < 4; leg++) {
          const hindLeg = leg > 1;
          const o = (hindLeg ? J.hind : J.front) + (leg % 2) * 4;
          const p = gait + (leg === 0 || leg === 3 ? 0 : PI);
          const reach = 0.075 * cos(p) * running,
            raise = max(0, -sin(p)) * 0.055 * running;
          j[o + 1].z += reach * 0.4;
          j[o + 1].y += raise * 0.35;
          j[o + 2].z += reach * 0.9;
          j[o + 2].y += raise;
          j[o + 3].z += reach;
          j[o + 3].y += raise * 0.9;
        }
        const bounce = 0.014 * abs(sin(gait)) * running;
        for (let i = 0; i <= J.head; i++) j[i].y += bounce;
      }
      // One forepaw raised, to say yes.
      const wave = paw.to(yes * smooth(0.48, 0.7, since), dt) * awake;
      if (wave > 0.001) {
        const o = J.front;
        const beck = 0.012 * sin(t * 6.5) * live;
        j[o + 1].lerp(want.set(0.079, 0.192, 0.07), wave);
        j[o + 2].lerp(want.set(0.162 + 0.014 * wave * sin(t * 6.5) * live, 0.315 + beck, 0.105), wave);
        j[o + 3].lerp(want.set(0.128, 0.31 + beck, 0.161), wave);
      }
      pose.paws[0].setFromAxisAngle(X, (-1.82 + 0.14 * sin(t * 6.5) * live) * wave);
      // One forepaw a little ahead as it stands and waits.
      if (ask > 0.001) {
        j[J.front + 1].z += 0.016 * ask * stand;
        j[J.front + 2].z += 0.042 * ask * stand;
        j[J.front + 3].z += 0.042 * ask * stand;
      }
      pose.curl = lying;

      // Head: where it looks, how it is carried.
      const nodding = nod.to(
        -0.078 + 0.35 * think - 0.105 * speak - 0.02 * hear - 0.1 * ask - 0.1 * yes + 0.105 * voice + 0.1 * beat * (yes + ask) + 0.23 * gather * (yes + ask),
        dt,
      );
      const cock = tilt.to(-0.36 * hear + 0.14 * think + 0.19 * yes - 0.06 * ask + 0.071 * live * sin(t * 0.6) * w.idle + 0.105 * speak * live * sin(t * 2.4), dt);
      const wander = live * w.idle * 0.12 * sin(t * 0.37) * sin(t * 0.23 + 1);
      qa.setFromAxisAngle(Y, 0.85 * dy + wander + 0.12 * think);
      qb.setFromAxisAngle(X, 0.78 * dp + nodding);
      qa.multiply(qb).multiply(qb.setFromAxisAngle(Z, cock));
      pose.head.copy(qa).slerp(SLEEP_HEAD, lying);
      bones.pose(pose, skeleton.boneMatrices!);
      skeleton.boneTexture!.needsUpdate = true;
      for (let i = 0; i < 2; i++) {
        const pad = paws[i];
        pad.quaternion.copy(pose.paws[i]);
        pad.position.set(0, -0.03, 0.022).applyQuaternion(pad.quaternion).add(j[J.front + 4 * i + 2]);
        pad.position.y = max(0.013, pad.position.y);
        pad.scale.setScalar(1 - lying);
        pad.visible = lying < 0.98;
      }
      morph[0] = (1 - stand) * (1 - lying);
      morph[1] = lying;
      head.position.copy(j[J.head]);
      head.quaternion.copy(pose.head);
      head.scale.set(mix(1.52, 1.08, lying), mix(1.45, 1.08, lying), mix(1.1, 1.04, lying));

      // Ears. They speak before anything else does.
      for (const e of ears) {
        const lie = e.lie.to(
          -0.1 - 0.02 * w.idle + 0.34 * hear - 0.23 * think + 0.06 * speak + 0.16 * ask - 0.04 * yes - 0.95 * lying - 0.4 * running + 0.42 * live * awake * flick(t, e.side > 0 ? 1.2 : 3.6),
          dt,
        );
        const splay = e.splay.to(0.24 - 0.08 * hear + 0.26 * think + 0.02 * speak - 0.04 * ask + 0.12 * yes + 0.1 * lying, dt);
        const turn = e.turn.to(0.42 - 0.34 * hear + 0.5 * think - 0.18 * ask - 0.08 * speak, dt);
        e.pivot.rotation.set(lie, e.side * turn, -e.side * splay, 'ZXY');
      }

      // Tails.
      base.copy(j[J.pelvis]);
      stem.set(0, mix(-0.012, 0.01, stand), mix(-0.055, -0.06, stand)).multiplyScalar(1 - lying);
      stem.y -= 0.03 * lying;
      base.add(stem).applyAxisAngle(Y, rig.rotation.y).add(rig.position);
      const k = tails.uniforms.knots.value;
      const steps = 2;
      const h = min(dt, 1 / 30) / steps;
      for (let n = 0; n < TAILS; n++) {
        const i = n - 2;
        for (let m = 0; m < KNOTS; m++) {
          const s = m / (KNOTS - 1);
          want.set(0, 0, 0);
          for (const name of MOODS) {
            if (w[name] < 0.002) continue;
            FANS[name](part, i, s, t, live);
            want.addScaledVector(part, w[name]);
          }
          if (running > 0.001) {
            part.set(i * 0.115 * s + 0.03 * s * sin(5 * s - gait * 0.9 + i), 0.17 * s + 0.045 * i * i * s * 0.4 + 0.03 * s * sin(6 * s - gait * 1.1 + i * 1.3), -0.33 * s);
            want.lerp(part, running);
          }
          // Draw the offered plume in before it reaches. Keep its light
          // beside the cheek as it swings through the viewer's line of sight.
          if (i === 0) {
            want.x -= 0.136 * ask * beat * s * s;
            want.y -= 0.12 * ask * gather * s;
          }
          want.applyAxisAngle(Y, rig.rotation.y).add(base);
          const o = (n * KNOTS + m) * 3;
          if (dt <= 0 || fresh) {
            knot[o] = want.x;
            knot[o + 1] = want.y;
            knot[o + 2] = want.z;
            speed[o] = speed[o + 1] = speed[o + 2] = 0;
          } else {
            // Stiff at the root, loose at the tip.
            const stiff = m === 0 ? 0 : mix(420, 62, pow(s, 0.7));
            const drag = 1.05 * Math.sqrt(stiff);
            for (let a = 0; a < 3; a++) {
              const goal = want.getComponent(a);
              if (m === 0) {
                knot[o + a] = goal;
                continue;
              }
              for (let q = 0; q < steps; q++) {
                speed[o + a] += (stiff * (goal - knot[o + a]) - drag * speed[o + a]) * h;
                knot[o + a] += speed[o + a] * h;
              }
            }
          }
          // A gentle wall, so a tail that is flung wide bends instead of reaching too far.
          const out = hypot(knot[o], knot[o + 2]);
          const held = out > 0.5 ? (0.5 + 0.049 * Math.tanh((out - 0.5) / 0.049)) / out : 1;
          k[n * KNOTS + m].set(knot[o] * held, max(0.02, knot[o + 1]), knot[o + 2] * held);
        }
      }
      fresh = false;

      // Light.
      const u = tails.uniforms;
      const day = 1 - f.night;
      const arrive = f.presence;
      u.time.value = t;
      u.night.value = f.night;
      u.grown.value = clamp(smooth(0, 0.7, arrive), 0.001, 1);
      u.tint.value.copy(gold).lerp(mint, 0.92 * yes);
      u.deep.value.set(TONE.gilt).lerp(mint, 0.7 * yes);
      for (let n = 0; n < TAILS; n++) {
        const i = n - 2;
        const s = u.state.value[n];
        // The voice runs along the fan from one tip to the next.
        const turnOf = pow(0.5 + 0.5 * cos(t * 5.5 - n * 1.26), 3);
        const flare = voice * (0.35 + 1.5 * turnOf) * 1.2;
        const chosen = i === 0 ? ask : 0;
        const pulse = 0.5 + 0.5 * sin(t * 2.6);
        s.x = 1 + 0.34 * yes + 0.14 * flare - 0.2 * think - 0.12 * hear - 0.24 * (ask - chosen) - 0.1 * lying - 0.2 * running - 0.12 * chosen;
        s.y = (1 - (0.6 + 0.27 * f.night) * lying) * (1 + 0.22 * flare + 0.18 * beat * yes - 0.3 * (ask - chosen)) * (0.92 + 0.05 * f.night);
        s.z = flare + chosen * (1.5 + 0.5 * pulse) + 0.8 * yes + (i === 2 ? 0.5 * think : 0) - 0.7 * lying - 0.3 * (ask - chosen);
        s.w = chosen;
      }
      light.tint.value.copy(gold).lerp(mint, 0.85 * yes).lerp(amber, 0.4 * ask);
      light.inlay.value = (1 - 0.95 * lying) * (0.265 * day + 0.82 * f.night) * (1 + 0.6 * voice + 0.8 * beat);
      light.wash.value = (1 - 0.7 * lying) * (0.1 * day + 0.62 * f.night) * (1 + 0.4 * voice - 0.35 * yes);
      light.ember.value = (1 - 0.7 * lying) * f.night * (0.85 + 0.15 * voice);
      light.floorY.value = root.matrixWorld.elements[13];
      light.reveal.value = arrive >= 1 ? 9 : mix(-0.05, 1.02, smooth(0.03, 0.62, arrive));
      const blinkAt = (t + 0.7) % 4.1;
      const blink = live * (blinkAt < 0.16 ? sin((blinkAt / 0.16) * PI) : 0);
      light.open.value = clamp((0.93 + 0.15 * hear + 0.15 * ask - 0.36 * think - 0.04 * speak) * (1 - blink) * (1 - lying) + 0.0, 0.02, 1.1);
      light.smile.value = yes;
      light.shut.value = lying;
      light.eye.value = (1 - 0.97 * lying) * (2.05 + 0.35 * f.night + 0.4 * voice);
      light.eyeTint.value.copy(gold).lerp(mint, yes).lerp(amber, 0.35 * ask);
      light.lookAt.value.set(0.0065 * clamp(dy * 1.6 + wander * 2 + 0.5 * think, -1, 1), -0.004 * clamp(dp * 2.4 + 0.3 * think, -1, 1) + 0.0012 * ask);
      gilt.emissiveIntensity = (0.05 + 0.3 * f.night) * (1 - lying);
      lined.emissiveIntensity = (0.018 + 0.145 * f.night) * (1 - lying);
      const shown = arrive >= 1 || light.reveal.value > 0.72;
      for (const e of ears) e.pivot.visible = shown || light.reveal.value > head.position.y;
      rig.visible = arrive > 0.02;
      tails.mesh.visible = tails.flames.visible = arrive > 0.02;
      pool.material.color.copy(u.tint.value);
      pool.material.opacity = arrive * (1 - 0.7 * lying) * (0.05 + 0.4 * f.night);
    },
  };
}
