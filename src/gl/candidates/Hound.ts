import {
  AddEquation,
  Bone,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Quaternion,
  RGBADepthPacking,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  TubeGeometry,
  Vector2,
  Vector3,
  type IUniform,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

/**
 * Sirius. The Dog Star as a sighthound in warm ceramic.
 *
 * - The body is one continuous sculpted skin. It is described as a distance field, meshed once at
 *   build time and bound to a small skeleton, so it can sit, bow and curl without a visible joint.
 * - Brass is inlaid by the material, in the coordinates of the rest pose: Canis Major runs down
 *   both flanks from the star on the chest. Each state plays through that line.
 * - The ears are its semaphore: long fluted wings lined like the bronze arch of the portico.
 * - The tail is light. One curve, evaluated in the vertex shader, that wags, trails and closes
 *   into a mint ring when you approve.
 */

const { PI, sin, cos, abs, min, max, sqrt, exp, atan2, floor, hypot } = Math;
const TAU = 2 * PI;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
type P3 = readonly [number, number, number];

// ── Sculpting: a distance field and a mesher ──────────────────────────────────────────────────

type Field = (x: number, y: number, z: number) => number;

/** Smooth union. k is the width of the fillet, metres. */
const blend = (a: number, b: number, k: number) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
};

/** A tapered capsule from a to b, optionally flattened across the body. */
function taper(a: P3, b: P3, ra: number, rb: number, flat = 1): Field {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz;
  return (x, y, z) => {
    const px = x - a[0],
      py = y - a[1],
      pz = z - a[2];
    const t = clamp((px * bx + py * by + pz * bz) / l2);
    const s = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
    return hypot((px - bx * t) / flat, py - by * t, pz - bz * t) - (ra + (rb - ra) * s);
  };
}

const egg =
  (c: P3, r: P3): Field =>
  (x, y, z) => {
    const px = (x - c[0]) / r[0],
      py = (y - c[1]) / r[1],
      pz = (z - c[2]) / r[2];
    const k0 = hypot(px, py, pz);
    const k1 = hypot(px / r[0], py / r[1], pz / r[2]);
    return k1 < 1e-9 ? -min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  };

/** Naive surface nets, then each vertex is walked onto the true surface. Smooth at any cell size. */
function carve(field: Field, lo: P3, hi: P3, h: number): BufferGeometry {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1,
    ny = Math.ceil((hi[1] - lo[1]) / h) + 1,
    nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const d = new Float32Array(nx * ny * nz).fill(1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const B = 4;
  // Most of the box is empty. Test a block at its centre before filling it.
  for (let k = 0; k < nz; k += B)
    for (let j = 0; j < ny; j += B)
      for (let i = 0; i < nx; i += B) {
        const c = field(lo[0] + (i + 1.5) * h, lo[1] + (j + 1.5) * h, lo[2] + (k + 1.5) * h);
        const far = abs(c) > h * 7;
        for (let kk = k; kk < min(nz, k + B); kk++)
          for (let jj = j; jj < min(ny, j + B); jj++)
            for (let ii = i; ii < min(nx, i + B); ii++)
              d[at(ii, jj, kk)] = far ? c : field(lo[0] + ii * h, lo[1] + jj * h, lo[2] + kk * h);
      }
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0,
          sy = 0,
          sz = 0,
          n = 0;
        const edge = (a: number, b: number, ax: number, ay: number, az: number, ux: number, uy: number, uz: number) => {
          if (a < 0 === b < 0) return;
          const t = a / (a - b);
          sx += ax + ux * t;
          sy += ay + uy * t;
          sz += az + uz * t;
          n++;
        };
        const c000 = d[at(i, j, k)],
          c100 = d[at(i + 1, j, k)],
          c010 = d[at(i, j + 1, k)],
          c110 = d[at(i + 1, j + 1, k)],
          c001 = d[at(i, j, k + 1)],
          c101 = d[at(i + 1, j, k + 1)],
          c011 = d[at(i, j + 1, k + 1)],
          c111 = d[at(i + 1, j + 1, k + 1)];
        edge(c000, c100, 0, 0, 0, 1, 0, 0);
        edge(c010, c110, 0, 1, 0, 1, 0, 0);
        edge(c001, c101, 0, 0, 1, 1, 0, 0);
        edge(c011, c111, 0, 1, 1, 1, 0, 0);
        edge(c000, c010, 0, 0, 0, 0, 1, 0);
        edge(c100, c110, 1, 0, 0, 0, 1, 0);
        edge(c001, c011, 0, 0, 1, 0, 1, 0);
        edge(c101, c111, 1, 0, 1, 0, 1, 0);
        edge(c000, c001, 0, 0, 0, 0, 0, 1);
        edge(c100, c101, 1, 0, 0, 0, 0, 1);
        edge(c010, c011, 0, 1, 0, 0, 0, 1);
        edge(c110, c111, 1, 1, 0, 0, 0, 1);
        if (!n) continue;
        id[at(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h);
      }
  const quad = (a: number, b: number, c: number, e: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (flip) index.push(a, c, b, a, e, c);
    else index.push(a, b, c, a, c, e);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const s = d[at(i, j, k)] < 0;
        if (s !== d[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
        if (s !== d[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
        if (s !== d[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
      }
  const p = new Float32Array(pos);
  const normal = new Float32Array(p.length);
  const e = h * 0.35;
  for (let i = 0; i < p.length; i += 3) {
    for (let pass = 0; pass < 4; pass++) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2];
      const gx = (field(x + e, y, z) - field(x - e, y, z)) / (2 * e),
        gy = (field(x, y + e, z) - field(x, y - e, z)) / (2 * e),
        gz = (field(x, y, z + e) - field(x, y, z - e)) / (2 * e);
      const g = max(hypot(gx, gy, gz), 1e-4);
      if (pass < 3) {
        const step = clamp(field(x, y, z) / (g * g), -h, h) * 0.9;
        p[i] -= gx * step;
        p[i + 1] -= gy * step;
        p[i + 2] -= gz * step;
      }
      normal[i] = gx / g;
      normal[i + 1] = gy / g;
      normal[i + 2] = gz / g;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(p, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setIndex(index);
  return g;
}

// ── The rest pose ─────────────────────────────────────────────────────────────────────────────

const PELVIS: P3 = [0, 0.375, -0.128];
const LOIN: P3 = [0, 0.388, -0.024];
const CHEST: P3 = [0, 0.37, 0.074];
const NECK: P3 = [0, 0.415, 0.118];
const HEAD: P3 = [0, 0.536, 0.172];
const TAIL: P3 = [0, 0.405, -0.184];
const FRONT: P3[] = [
  [0.05, 0.34, 0.09],
  [0.053, 0.205, 0.066],
  [0.047, 0.03, 0.094],
];
const HIND: P3[] = [
  [0.044, 0.35, -0.124],
  [0.064, 0.232, -0.062],
  [0.055, 0.124, -0.188],
  [0.053, 0.03, -0.162],
];
const mirror = (p: P3, side: number): P3 => [p[0] * side, p[1], p[2]];

const enum B {
  pelvis,
  loin,
  chest,
  neck,
  head,
  tail,
  // Then each front leg: upper, lower, paw. Then each hind leg: thigh, shin, hock, paw.
  front = 6,
  hind = 12,
  count = 20,
}

/** Where head and body meet, under the collar. */
const COLLAR: P3 = [0, 0.466, 0.142];
const collarAxis = v3(HEAD[0] - NECK[0], HEAD[1] - NECK[1], HEAD[2] - NECK[2]).normalize();
const aboveCollar = (y: number, z: number) => (y - COLLAR[1]) * collarAxis.y + (z - COLLAR[2]) * collarAxis.z;

const ribs = egg([0, 0.352, 0.056], [0.064, 0.098, 0.114]);
const keel = egg([0, 0.334, 0.112], [0.036, 0.084, 0.058]);
const belly = taper([0, 0.374, 0.04], [0, 0.4, -0.12], 0.056, 0.041, 0.95);
const rump = egg([0, 0.374, -0.13], [0.064, 0.066, 0.07]);
const stub = taper([0, 0.398, -0.166], [0, 0.424, -0.222], 0.027, 0.012);
const throat = taper([0, 0.385, 0.092], HEAD, 0.07, 0.039, 0.92);
const upper = taper(FRONT[0], FRONT[1], 0.048, 0.0195, 0.66);
const lower = taper(FRONT[1], FRONT[2], 0.0195, 0.0115);
const thigh = taper(HIND[0], HIND[1], 0.076, 0.0245, 0.6);
const shin = taper(HIND[1], HIND[2], 0.024, 0.0118);
const hock = taper(HIND[2], HIND[3], 0.0135, 0.0115);

const bodyField: Field = (sx, y, z) => {
  const x = abs(sx);
  let d = blend(ribs(x, y, z), keel(x, y, z), 0.05);
  d = blend(d, belly(x, y, z), 0.05);
  d = blend(d, rump(x, y, z), 0.045);
  d = blend(d, stub(x, y, z), 0.03);
  d = blend(d, throat(x, y, z), 0.05);
  const front = blend(upper(x, y, z), lower(x, y, z), 0.018);
  const hind = blend(blend(thigh(x, y, z), shin(x, y, z), 0.03), hock(x, y, z), 0.016);
  d = blend(d, blend(front, hind, 0.01), 0.032);
  return max(d, aboveCollar(y, z));
};

// The head, in the same rest coordinates. A long wedge: flat brow, almost no stop, a fine muzzle.
const hx = HEAD[0],
  hy = HEAD[1],
  hz = HEAD[2];
const skull = egg([hx, hy + 0.034, hz + 0.024], [0.069, 0.066, 0.084]);
const muzzle = taper([hx, hy - 0.004, hz + 0.066], [hx, hy - 0.031, hz + 0.218], 0.042, 0.0205, 0.86);
const bridge = taper([hx, hy + 0.026, hz + 0.086], [hx, hy - 0.016, hz + 0.21], 0.018, 0.0105);
const jaw = taper([hx, hy - 0.022, hz + 0.034], [hx, hy - 0.041, hz + 0.18], 0.035, 0.0145, 0.84);
const nose = egg([hx, hy - 0.018, hz + 0.232], [0.0145, 0.012, 0.012]);
const EYE: P3 = [0.0425, hy + 0.044, hz + 0.0905];
const socket = egg([EYE[0] - 0.0135, EYE[1] - 0.002, EYE[2] - 0.022], [0.031, 0.033, 0.034]);

const headField: Field = (sx, y, z) => {
  const x = abs(sx);
  let d = blend(skull(x, y, z), muzzle(x, y, z), 0.045);
  d = blend(d, bridge(x, y, z), 0.022);
  d = blend(d, jaw(x, y, z), 0.022);
  d = blend(d, nose(x, y, z), 0.008);
  d = blend(d, socket(x, y, z), 0.022);
  d = blend(d, throat(x, y, z), 0.035);
  return max(d, -aboveCollar(y, z));
};

/** Bind a carved skin: each vertex follows the volumes it is nearest to, then the weights are relaxed. */
function bind(g: BufferGeometry, volumes: [bone: number, field: Field, spread: number][], relax: number): void {
  const p = g.getAttribute('position');
  const n = p.count;
  let w = new Float32Array(n * B.count);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const [bone, field, spread] of volumes) {
      const s = exp(-max(field(p.getX(i), p.getY(i), p.getZ(i)), -0.012) / spread);
      w[i * B.count + bone] += s;
      sum += s;
    }
    for (let b = 0; b < B.count; b++) w[i * B.count + b] /= sum;
  }
  const index = g.index!;
  for (let pass = 0; pass < relax; pass++) {
    const next = new Float32Array(w);
    const count = new Float32Array(n).fill(1);
    for (let t = 0; t < index.count; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = index.getX(t + e),
          b = index.getX(t + ((e + 1) % 3));
        for (let k = 0; k < B.count; k++) next[a * B.count + k] += w[b * B.count + k];
        count[a]++;
      }
    for (let i = 0; i < n; i++) for (let k = 0; k < B.count; k++) next[i * B.count + k] /= count[i];
    w = next;
  }
  const si = new Uint16Array(n * 4),
    sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let slot = 0; slot < 4; slot++) {
      let best = 0,
        top = -1;
      for (let b = 0; b < B.count; b++) {
        const s = w[i * B.count + b];
        if (s > top) {
          top = s;
          best = b;
        }
      }
      si[i * 4 + slot] = best;
      sw[i * 4 + slot] = max(0, top);
      sum += max(0, top);
      w[i * B.count + best] = -1;
    }
    for (let slot = 0; slot < 4; slot++) sw[i * 4 + slot] /= sum;
  }
  g.setAttribute('skinIndex', new BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new BufferAttribute(sw, 4));
}

// ── Material: ceramic with inlaid brass ───────────────────────────────────────────────────────

const f = (x: number) => x.toFixed(5);
const vec = (p: readonly number[]) => `vec${p.length}(${p.map(f).join(',')})`;
const rgb = (hex: number) => {
  const c = new Color(hex);
  return `vec3(${f(c.r)},${f(c.g)},${f(c.b)})`;
};

/** Canis Major on the flank, as (z, y) in the rest pose. Sirius itself is the jewel on the chest. */
const STARS: [number, number][] = [
  [0.162, 0.375],
  [0.104, 0.366],
  [0.052, 0.418],
  [-0.03, 0.398],
  [-0.122, 0.416],
  [-0.128, 0.342],
  [-0.082, 0.268],
  [0.062, 0.312],
];
const LINES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [1, 7],
];

const PAINT = /* glsl */ `
  uniform vec3 uHeart; uniform vec3 uHeartTint; uniform float uHeartLevel;
  uniform vec3 uInlay; uniform float uInlayLevel; uniform float uRun; uniform float uRunLevel; uniform float uRunWidth;
  uniform float uReveal; uniform float uAura; uniform vec3 uEye; uniform float uEyeLevel; uniform float uLid; uniform float uSmile; uniform vec2 uGaze;
  varying vec3 vRest; varying vec3 vRestNormal;
  float cover(float d, float w) { float a = max(fwidth(d), 1e-5); return 1.0 - smoothstep(w - a * 0.6, w + a * 0.6, d); }
  float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float cloud(vec3 p) {
    vec3 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
    return mix(mix(mix(grain(i), grain(i + vec3(1,0,0)), q.x), mix(grain(i + vec3(0,1,0)), grain(i + vec3(1,1,0)), q.x), q.y),
      mix(mix(grain(i + vec3(0,0,1)), grain(i + vec3(1,0,1)), q.x), mix(grain(i + vec3(0,1,1)), grain(i + vec3(1,1,1)), q.x), q.y), q.z);
  }
  float soft(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
`;

const constellation = () => {
  // Distance along the figure from the chest, so a pulse can travel it.
  const along = [0];
  for (const [a, b] of LINES) along[b] = along[a] + hypot(STARS[a][0] - STARS[b][0], STARS[a][1] - STARS[b][1]);
  let code = 'float line = 1.0; float dots = 1.0; float seat = 1.0; float run = 0.0; vec2 q = vRest.zy;\n';
  for (const [a, b] of LINES) {
    code += `{ vec2 a = ${vec(STARS[a])}, e = ${vec([STARS[b][0] - STARS[a][0], STARS[b][1] - STARS[a][1]])};
      float t = clamp(dot(q - a, e) / dot(e, e), 0.0, 1.0); float d = length(q - a - e * t);
      if (d < line) { line = d; run = mix(${f(along[a])}, ${f(along[b])}, t); } }\n`;
  }
  STARS.forEach((s, i) => {
    if (i) code += `dots = min(dots, length(q - ${vec(s)}) - ${f(i === 1 || i === 4 ? 0.0022 : 0)});\n`;
  });
  return code;
};

const PAINT_BODY = /* glsl */ `
  float side = smoothstep(0.02, 0.028, abs(vRest.x)) * smoothstep(0.06, 0.2, abs(vRestNormal.x));
  ${constellation()}
  float trace = cover(line, 0.00125) * side;
  float bead = cover(dots, 0.0062) * side;
  float pip = cover(dots, 0.0034) * side;
  float spine = cover(abs(vRest.x), 0.0016) * smoothstep(0.35, 0.6, vRestNormal.y) * step(-0.235, vRest.z);
  // A mantle of night glass lies along the back and sweeps to a point on the shoulder and the haunch.
  float fore = (vRest.z - 0.068) / 0.044, aft = (vRest.z + 0.102) / 0.05;
  float hem = vRest.y - (0.392 - 0.118 / (1.0 + fore * fore * (1.0 + fore * fore)) - 0.172 / (1.0 + aft * aft * (1.0 + aft * aft)) + 0.55 * max(0.0, vRest.z - 0.1));
  hem /= max(1.0, length(vec2(dFdx(hem), dFdy(hem))) / max(length(fwidth(vRest)) * 0.8, 1e-6));
  hem = min(hem, vRest.z + 0.206);
  glass = cover(-hem, 0.0);
  float edge = cover(abs(hem), 0.0019);
  trace *= mix(0.0, 1.0, glass); bead *= glass; pip *= glass; spine *= glass;
  brass = max(max(trace * 0.6, bead), max(spine, edge));
  // Faint field stars, so the glass has depth at arm's length.
  vec3 cell = vRest * 150.0; float seed = grain(cell);
  lit += uInlay * glass * step(0.93, seed) * smoothstep(0.3, 0.05, length(fract(cell) - 0.5)) * (0.25 + seed * 0.4) * uInlayLevel;
  glass *= 1.0 - max(brass, bead);
  float glint = exp(-pow((run - uRun) / uRunWidth, 2.0)) * uRunLevel;
  lit += uInlay * (trace * (0.7 * uInlayLevel + 1.6 * glint) + pip * (2.0 * uInlayLevel + 2.6 * glint));
  // The legs warm to a deeper bisque where they meet the brass.
  shade = max(shade, smoothstep(0.2, 0.04, vRest.y) * 0.6);
`;

const eyeN = v3(0.52, 0.16, 0.84).normalize();
const eyeU = v3(-0.84, 0.0, 0.52).addScaledVector(eyeN, -v3(-0.84, 0, 0.52).dot(eyeN)).normalize();
const eyeV = eyeN.clone().cross(eyeU).multiplyScalar(-1);
if (eyeV.y < 0) eyeV.multiplyScalar(-1);

const PAINT_HEAD = /* glsl */ `
  vec3 m = vec3(abs(vRest.x), vRest.yz);
  vec3 c = m - ${vec(EYE)};
  vec2 e = vec2(dot(c, ${vec(eyeU.toArray())}), dot(c, ${vec(eyeV.toArray())}));
  // A lens of dark glass round each eye, drawn back to a fine point below the ear.
  vec3 wide = c / vec3(0.0285, 0.0275, 0.032);
  float mask = (length(wide) - 1.0) * 0.028;
  vec3 q = m - ${vec(EYE)};
  vec3 toEar = vec3(0.03, 0.026, -0.098);
  float s = clamp(dot(q, toEar) / dot(toEar, toEar), 0.0, 1.0);
  mask = soft(mask, length(q - toEar * s) - mix(0.0235, 0.0, pow(s, 0.8)), 0.012);
  glass = cover(mask, 0.0);
  brass = cover(mask, 0.0024) * (1.0 - glass);
  // The light inside the glass. It moves with attention, shuts to a line and arches when pleased.
  vec2 g = e - vec2(0.002, 0.0) - uGaze * vec2(vRest.x > 0.0 ? -1.0 : 1.0, 1.0);
  float open = mix(1.0, 0.09, uLid);
  vec2 disc = vec2(g.x * 1.04, (g.y + 0.006 * uLid) / open);
  float r = length(disc);
  float ball = 1.0 - smoothstep(0.0188, 0.0202, r);
  float bow = (1.0 - smoothstep(0.0032, 0.0046, abs(length(g + vec2(0.0, 0.0105)) - 0.0155))) * smoothstep(-0.005, -0.001, g.y);
  float iris = mix(ball * (0.6 + 0.7 * smoothstep(0.018, 0.0, r)), bow * 1.25, uSmile);
  lit += uEye * glass * uEyeLevel * (iris + 0.03 * smoothstep(0.04, 0.0, length(g)));
  // Nose, lip line and the brass that runs from brow to nose.
  float tip = m.z - ${f(hz + 0.225)} + 0.35 * (m.y - ${f(hy - 0.018)});
  float snout = cover(-tip, 0.0);
  glass = max(glass, snout);
  brass = max(brass, cover(abs(tip + 0.0012), 0.0011));
  float lip = m.y - ${f(hy - 0.037)} - 0.9 * pow(max(0.0, ${f(hz + 0.145)} - m.z), 1.35) + 0.02 * (m.z - ${f(hz + 0.145)});
  brass = max(brass, cover(abs(lip), 0.00085) * step(${f(hz + 0.096)}, m.z) * (1.0 - snout) * smoothstep(0.1, 0.4, abs(vRestNormal.x)));
  float crest = cover(abs(vRest.x), 0.0015) * smoothstep(0.2, 0.5, vRestNormal.y);
  brass = max(brass, crest * (1.0 - snout));
`;

function ceramic(paint: string, uniforms: Record<string, IUniform>): MeshStandardMaterial {
  const m = finish(TONE.ceramic, 0.4);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying vec3 vRestNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vRestNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PAINT)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        float brass = 0.0, glass = 0.0, shade = 0.0; vec3 lit = vec3(0.0);
        // It arrives from the star outward. The edge of what exists burns gold.
        float reach = distance(vRest, ${vec([0, 0.36, 0.17])}) + 0.012 * (cloud(vRest * 60.0) - 0.5);
        // Ahead of the edge a few specks have already arrived, like the first stars of an evening.
        vec3 speck = vRest * 170.0;
        float ahead = smoothstep(0.12, 0.0, reach - uReveal);
        bool early = grain(speck) > 1.0 - 0.3 * ahead && length(fract(speck) - 0.5) < 0.42;
        if (reach > uReveal && !early) discard;
        lit += uInlay * 1.3 * step(uReveal, reach);
        lit += ${rgb(TONE.light)} * 1.5 * pow(smoothstep(0.045, 0.0, abs(uReveal - reach)), 2.0) * step(uReveal, 0.9);
        ${paint}
        float fleck = step(0.9965, grain(vRest * 520.0));
        vec3 clay = mix(diffuseColor.rgb, ${rgb(TONE.ceramicShade)}, clamp(0.36 + shade + 0.1 * (cloud(vRest * 26.0) - 0.4), 0.0, 1.0));
        clay = mix(clay, ${rgb(TONE.bronze)}, fleck * 0.4);
        diffuseColor.rgb = mix(mix(clay, ${rgb(TONE.gilt)}, brass), ${rgb(TONE.ink)}, glass);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.27, brass), 0.07, glass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(brass * 0.78, 0.15, glass);')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        vec3 toHeart = (viewMatrix * vec4(uHeart, 1.0)).xyz + vViewPosition;
        float fall = 1.0 / (1.0 + dot(toHeart, toHeart) * 260.0);
        lit += diffuseColor.rgb * uHeartTint * uHeartLevel * fall * (0.15 + 0.85 * max(0.0, dot(normal, normalize(toHeart))));
        // After dark the glaze holds a little of its own light at the edges.
        lit += diffuseColor.rgb * ${rgb(TONE.light)} * uAura * (0.06 + pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2)) * (1.0 - glass);
        totalEmissiveRadiance += lit;`,
      );
  };
  m.customProgramCacheKey = () => 'sirius' + paint.length;
  return m;
}

/** The shadow dissolves with the body. */
function shadow(uniforms: Record<string, IUniform>) {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniforms.uReveal;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform float uReveal;')
      .replace('#include <map_fragment>', `#include <map_fragment>\nif (distance(vRest, ${vec([0, 0.36, 0.17])}) > uReveal) discard;`);
  };
  return m;
}

// ── Fittings ──────────────────────────────────────────────────────────────────────────────────

const EAR = 0.262;
/** Half width along the ear: a narrow root, a full blade, a drawn-out point. */
const earWidth = (u: number) => 0.0425 * (0.42 + 0.58 * smooth(0, 0.34, u)) * (1 - u ** 2.6) ** 0.72 + 0.0004;
/** The blade leans back along its length like a wing. */
const earSpine = (u: number, side: number) => side * (0.008 * u + 0.036 * u ** 2.4 - 0.016 * sin(PI * u));
const earCup = (u: number) => 0.021 * (1 - 0.75 * u);

/** One ear as two skins: the ceramic back with its rolled lip, and a fluted bronze lining edged in brass. */
function earParts(side: number): { back: BufferGeometry; lining: BufferGeometry } {
  const rows = 40;
  const at = (u: number, v: number, lift: number) =>
    v3(earSpine(u, side) + v * earWidth(u), u * EAR, earCup(u) * v * v + lift);
  const grid = (cols: number, point: (u: number, c: number) => Vector3, closed: boolean) => {
    const pos: number[] = [],
      index: number[] = [];
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) pos.push(...point(i / rows, j / cols).toArray());
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = i * (cols + 1) + j,
          b = a + 1,
          c = a + cols + 1,
          d = c + 1;
        index.push(a, b, d, a, d, c);
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    if (closed) {
      const nrm = g.getAttribute('normal');
      const t = v3(),
        o = v3();
      for (let i = 0; i <= rows; i++) {
        const a = i * (cols + 1),
          b = a + cols;
        t.fromBufferAttribute(nrm, a).add(o.fromBufferAttribute(nrm, b)).normalize();
        nrm.setXYZ(a, t.x, t.y, t.z);
        nrm.setXYZ(b, t.x, t.y, t.z);
      }
    }
    return g;
  };
  // A closed loop round the blade: across the back, over the lip, and back across the front.
  const back = grid(
    36,
    (u, c) => {
      const a = c * TAU;
      const v = cos(a) * 1.0;
      const thick = (0.0052 + 0.004 * (1 - u) ** 2) * (1 - 0.55 * u);
      const front = sin(a) > 0;
      return at(u, v, front ? -thick * 0.15 + thick * 0.45 * sin(a) ** 0.6 * abs(v) ** 6 : -thick * abs(sin(a)) ** 0.7);
    },
    true,
  );
  const flutes = 5;
  const lining = grid(
    50,
    (u, c) => {
      const v = (c * 2 - 1) * 0.84;
      const relief = 0.0016 * (1 - u) ** 0.5;
      return at(u * 0.955 + 0.004, v, 0.0014 + relief * sqrt(abs(cos(((c * 2 - 1) * PI * flutes) / 2))));
    },
    false,
  );
  // Brass edge: a fine bead that runs up one side of the lining and down the other.
  const path: Vector3[] = [];
  for (let i = 0; i <= 26; i++) path.push(at((i / 26) * 0.962 + 0.004, 0.85, 0.0022));
  for (let i = 25; i >= 0; i--) path.push(at((i / 26) * 0.962 + 0.004, -0.85, 0.0022));
  const bead = new TubeGeometry(new CatmullRomCurve3(path), 120, 0.0017, 7);
  bead.deleteAttribute('uv');
  const tint = (g: BufferGeometry, hex: number) => {
    const c = new Color(hex);
    const n = g.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new BufferAttribute(a, 3));
    return g;
  };
  // +Z must be the open side.
  if (lining.getAttribute('normal').getZ(25 + 51 * 10) < 0) {
    const ix = lining.index!;
    for (let i = 0; i < ix.count; i += 3) {
      const a = ix.getX(i);
      ix.setX(i, ix.getX(i + 1));
      ix.setX(i + 1, a);
    }
    lining.computeVertexNormals();
  }
  const merged = mergeGeometries([tint(lining, TONE.bronze), tint(bead, TONE.gilt)])!;
  for (const g of [back, merged]) {
    const p = g.getAttribute('position');
    const si = new Uint16Array(p.count * 4),
      sw = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const s = clamp(p.getY(i) / EAR) * 3 - 0.35;
      const k = clamp(floor(s), 0, 1);
      const t = smooth(0, 1, s - k);
      si[i * 4] = k;
      si[i * 4 + 1] = k + 1;
      sw[i * 4] = 1 - t;
      sw[i * 4 + 1] = t;
    }
    g.setAttribute('skinIndex', new BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new BufferAttribute(sw, 4));
  }
  return { back, lining: merged };
}

/** The jewel on the chest: an eight-point star, long on the vertical, cut like a glint. */
function starGeometry(long: number, wide: number, short: number, waist: number, rise: number): BufferGeometry {
  const pos: number[] = [];
  const ring: [number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const r = i % 2 ? waist : i % 4 ? short : i % 8 ? long : wide;
    ring.push([cos(a) * r, sin(a) * r]);
  }
  for (let i = 0; i < 16; i++) {
    const a = ring[i],
      b = ring[(i + 1) % 16];
    pos.push(0, 0, rise, a[0], a[1], 0, b[0], b[1], 0);
    pos.push(a[0], a[1], 0, a[0], a[1], -0.012, b[0], b[1], -0.012, a[0], a[1], 0, b[0], b[1], -0.012, b[0], b[1], 0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A brass foot: three toes cast in one piece with a turned cuff. Its origin is the ankle. */
function pawGeometry(): BufferGeometry {
  const pad = egg([0, -0.0185, 0.007], [0.0162, 0.0145, 0.0265]);
  const ankle = taper([0, -0.014, -0.002], [0, 0.03, 0], 0.0132, 0.0122);
  const cast = carve(
    (x, y, z) => {
      let d = blend(pad(x, y, z), ankle(x, y, z), 0.014);
      // Two short grooves suggest the toes. No more than that.
      const groove = hypot(abs(x) - 0.006, y + 0.018, (z - 0.036) * 0.4) - 0.0034;
      d = max(d, -groove);
      return max(d, -y - 0.029, y - 0.0165);
    },
    [-0.034, -0.036, -0.034],
    [0.034, 0.026, 0.05],
    0.0021,
  );
  const cuff = new LatheGeometry(
    [
      [0.01, 0.0138],
      [0.0128, 0.0138],
      [0.0136, 0.0145],
      [0.0139, 0.0156],
      [0.0136, 0.0167],
      [0.0128, 0.0174],
      [0.0098, 0.0176],
    ].map(([x, y]) => new Vector2(x, y)),
    36,
  );
  cuff.deleteAttribute('uv');
  return mergeGeometries([cast, cuff])!;
}

/** The collar: two brass rolls either side of a channel of light. Its axis is +Y. */
function collarGeometry(): { brass: BufferGeometry; channel: BufferGeometry } {
  const lathe = (rows: number[][]) => {
    const g = new LatheGeometry(
      rows.map(([x, y]) => new Vector2(x, y)),
      72,
    );
    g.deleteAttribute('uv');
    return g;
  };
  const roll = (y: number, dir: number, r: number) => {
    const rows = [
      [r - 0.012, 0.0105],
      [r - 0.002, 0.0112],
      [r + 0.001, 0.0095],
      [r + 0.0018, 0.0072],
      [r + 0.001, 0.0048],
      [r - 0.0006, 0.0042],
      [r - 0.0006, 0.0026],
      [r - 0.01, 0.0026],
    ].map(([x, h]) => [x, y + h * dir]);
    return lathe(dir > 0 ? rows.reverse() : rows);
  };
  const parts = [roll(0, 1, 0.0555), roll(0, -1, 0.0585)];
  return { brass: mergeGeometries(parts)!, channel: lathe([[0.053, -0.003], [0.0535, 0.003]]) };
}

// ── The tail ──────────────────────────────────────────────────────────────────────────────────

const KNOTS = 18;
const STRANDS = 7;

function comet() {
  const uniforms = {
    knots: { value: Array.from({ length: KNOTS }, () => v3()) },
    tint: { value: new Color(TONE.light) },
    level: { value: 1 },
    body: { value: 1 },
    time: { value: 0 },
    wide: { value: 1 },
    ring: { value: 0 },
  };
  const steps = 72;
  const a: number[] = [],
    index: number[] = [];
  for (let s = 0; s < STRANDS; s++)
    for (let i = 0; i <= steps; i++) {
      for (const side of [-1, 1]) a.push(i / steps, side, s);
      if (i < steps) {
        const k = 2 * (s * (steps + 1) + i);
        index.push(k, k + 1, k + 3, k, k + 3, k + 2);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(a, 3));
  g.setIndex(index);
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform vec3 knots[${KNOTS}]; uniform float time; uniform float wide; uniform float ring;
      varying vec3 vAt;
      vec3 curve(float t) {
        float x = clamp(t, 0.0, 0.9999) * ${f(KNOTS - 1)}; int i = int(x); float u = x - float(i);
        vec3 a = knots[max(i - 1, 0)], b = knots[i], c = knots[min(i + 1, ${KNOTS - 1})], d = knots[min(i + 2, ${KNOTS - 1})];
        return 0.5 * (2.0 * b + (c - a) * u + (2.0 * a - 5.0 * b + 4.0 * c - d) * u * u + (3.0 * (b - c) + d - a) * u * u * u);
      }
      void main() {
        float t = position.x, side = position.y, s = position.z;
        vec3 p = curve(t);
        vec3 along = normalize(curve(t + 0.02) - curve(t - 0.02) + vec3(0.0, 1e-5, 0.0));
        // A plume: it swells past the root, then the strands draw together to a point.
        float swell = mix(pow(sin(3.14159 * pow(clamp(t * 0.96 + 0.04, 0.0, 1.0), 0.62)), 0.85), 0.35 + 0.3 * sin(3.14159 * t), ring);
        vec3 n1 = normalize(cross(along, vec3(0.31, 0.2, 0.93))), n2 = cross(along, n1);
        float a = s * 2.0 * 3.14159 / ${f(STRANDS - 1)} + t * 2.6 - time * 0.7;
        float r = s < 0.5 ? 0.0 : 0.021 * swell * (0.75 + 0.25 * sin(t * 8.0 - time * 3.1 + s * 2.1));
        p += (n1 * cos(a) + n2 * sin(a)) * r;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        vec3 dir = (modelViewMatrix * vec4(along, 0.0)).xyz;
        vec2 across = normalize(vec2(-dir.y, dir.x) + 1e-5);
        float w = (s < 0.5 ? 0.034 : 0.0085) * wide * (0.1 + swell) * (1.0 - 0.55 * t);
        view.xy += across * side * w;
        vAt = vec3(t, side, s);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level; uniform float body; uniform float time; uniform float ring;
      varying vec3 vAt;
      void main() {
        float t = vAt.x, s = vAt.z;
        float across = 1.0 - abs(vAt.y);
        float fade = mix(pow(1.0 - t, 0.62), 1.0 - 0.25 * t, ring) * smoothstep(0.0, 0.03, t);
        float stream = 0.72 + 0.28 * sin(t * 26.0 - time * 7.0 + s * 1.9);
        float core = s < 0.5 ? pow(across, 1.6) * 0.5 : pow(across, 1.2) * stream * 0.62;
        float a = core * fade * level;
        vec3 hot = mix(tint, ${rgb(TONE.lightHot)}, clamp((1.0 - t * 2.2) * pow(across, 2.0), 0.0, 1.0) * (1.0 - ring) * 0.45);
        // By day it needs a body of its own against pale stone, so it covers as well as adds.
        gl_FragColor = vec4(hot * a * (s < 0.5 ? 0.85 : 1.0), a * body);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

// ── Poses ─────────────────────────────────────────────────────────────────────────────────────

/** Every angle is absolute, in radians, positive upward, so blending two poses never tumbles. */
const STAND = {
  px: 0,
  py: 0.375,
  pz: -0.128,
  hipYaw: 0,
  hipUp: 0,
  chestYaw: 0,
  chestUp: 0,
  neckYaw: 0,
  neckUp: 0,
  headYaw: 0,
  headUp: 0,
  headRoll: 0,
  flx: 0.047,
  fly: 0,
  flz: 0.094,
  frx: -0.047,
  fry: 0,
  frz: 0.094,
  hlx: 0.053,
  hly: 0,
  hlz: -0.162,
  hrx: -0.053,
  hry: 0,
  hrz: -0.162,
  /** Lean of the hind pastern: 0 upright, positive when it lies back along the floor. */
  hock: 0.27,
  /** Extra breadth in the haunch when it is folded under the body. */
  haunch: 0,
  /** Ears: how far each lies back, how far it opens sideways, how far it curls over. */
  earBackL: 0.5,
  earBackR: 0.5,
  earOutL: 0.42,
  earOutR: 0.42,
  earBendL: 0.3,
  earBendR: 0.3,
  tailUp: 0.7,
  tailSide: 0,
  tailCurl: 0.9,
  tailRoll: 0,
  /** Where in that plane a rolled tail sets off: 0 up, a quarter turn to the side. */
  tailStart: 0,
  tailLength: 0.44,
  tailRing: 0,
  wag: 0.16,
  wagRate: 2.2,
};
type Pose = typeof STAND;
const KEYS = Object.keys(STAND) as (keyof Pose)[];
const pose = (over: Partial<Pose>): Pose => ({ ...STAND, ...over });

const POSES: Record<Mood, Pose> = {
  // Sits upright, weight on straight front legs, tail swept round to one side.
  idle: pose({
    py: 0.112,
    pz: -0.105,
    hipUp: 1.12,
    chestUp: 0.86,
    neckUp: 0.24,
    headUp: 0.02,
    flx: 0.034,
    frx: -0.034,
    flz: 0.13,
    frz: 0.13,
    hlx: 0.074,
    hrx: -0.074,
    hlz: 0.004,
    hrz: 0.004,
    hock: 1.5,
    haunch: 1,
    tailUp: 0.12,
    tailSide: 0.95,
    tailCurl: 1.7,
    tailLength: 0.62,
    wag: 0.13,
    wagRate: 1.5,
  }),
  // On point: one forepaw lifted, ears forward, head tipped hard over.
  listening: pose({
    py: 0.37,
    pz: -0.14,
    chestUp: 0.12,
    neckUp: 0.12,
    headUp: 0.1,
    headRoll: 0.5,
    fly: 0.1,
    flz: 0.135,
    frz: 0.08,
    hlz: -0.2,
    hrz: -0.15,
    earBackL: -0.16,
    earBackR: -0.16,
    earOutL: 0.34,
    earOutR: 0.34,
    earBendL: -0.12,
    earBendR: -0.12,
    tailUp: 0.32,
    tailCurl: 0.25,
    tailLength: 0.46,
    wag: 0.03,
    wagRate: 1.2,
  }),
  // Nose to the floor, one ear fallen forward, tail straight and still.
  thinking: pose({
    py: 0.365,
    pz: -0.13,
    hipUp: -0.1,
    chestUp: -0.34,
    neckUp: -1.42,
    headUp: -0.86,
    flz: 0.11,
    frz: 0.045,
    hlz: -0.14,
    hrz: -0.19,
    earBackL: 0.55,
    earBackR: 0.35,
    earOutL: 0.6,
    earOutR: 1.8,
    earBendL: 0.3,
    earBendR: 0.35,
    tailUp: 0.18,
    tailCurl: -0.25,
    tailLength: 0.42,
    wag: 0.02,
    wagRate: 0.8,
  }),
  // Stands tall and square, chin up.
  speaking: pose({
    py: 0.386,
    pz: -0.12,
    hipUp: 0.05,
    chestUp: 0.2,
    neckUp: 0.36,
    headUp: 0.3,
    flz: 0.108,
    frz: 0.108,
    hlz: -0.172,
    hrz: -0.172,
    earBackL: 0.2,
    earBackR: 0.2,
    earOutL: 0.55,
    earOutR: 0.55,
    earBendL: 0.12,
    earBendR: 0.12,
    tailUp: 1.0,
    tailCurl: 1.2,
    tailLength: 0.46,
    wag: 0.24,
    wagRate: 3.4,
  }),
  // The play bow: elbows down, hips high, tail flying, eyes on you.
  'needs-you': pose({
    py: 0.375,
    pz: -0.15,
    hipUp: -0.52,
    chestUp: -0.62,
    neckUp: 0.12,
    headUp: 0.32,
    flx: 0.085,
    frx: -0.085,
    flz: 0.27,
    frz: 0.27,
    hlx: 0.066,
    hrx: -0.066,
    hlz: -0.17,
    hrz: -0.17,
    earBackL: 0.14,
    earBackR: 0.14,
    earOutL: 0.72,
    earOutR: 0.72,
    earBendL: 0.42,
    earBendR: 0.42,
    tailUp: 1.32,
    tailCurl: 0.75,
    tailLength: 0.5,
    wag: 0.72,
    wagRate: 8.5,
  }),
  // Proud, with the tail closed into a ring.
  approved: pose({
    py: 0.388,
    pz: -0.12,
    hipUp: 0.12,
    chestUp: 0.3,
    neckUp: 0.3,
    headUp: 0.2,
    flz: 0.108,
    frz: 0.108,
    hlz: -0.155,
    hrz: -0.155,
    earBackL: 0.02,
    earBackR: 0.02,
    earOutL: 0.62,
    earOutR: 0.62,
    earBendL: 0.06,
    earBendR: 0.06,
    tailUp: 1.45,
    tailCurl: -6.28,
    tailRoll: 1,
    tailStart: 1.57,
    tailLength: 1.16,
    tailRing: 1,
    wag: 0.07,
    wagRate: 4,
  }),
  // Asleep in a ring on the stone, nose to tail.
  unbound: pose({
    px: -0.075,
    py: 0.1,
    pz: -0.1,
    hipYaw: -0.6,
    chestYaw: 0.95,
    chestUp: 0.2,
    neckYaw: 2.1,
    neckUp: -1.72,
    headYaw: 2.95,
    headUp: 0.02,
    headRoll: 0.1,
    flx: 0.05,
    flz: 0.06,
    frx: 0.03,
    frz: 0.02,
    hlx: -0.05,
    hlz: 0.0,
    hrx: -0.08,
    hrz: -0.02,
    haunch: 0.8,
    hock: 1.5,
    earBackL: 1.45,
    earBackR: 1.45,
    earOutL: 0.35,
    earOutR: 0.35,
    earBendL: 0.3,
    earBendR: 0.3,
    tailUp: -0.1,
    tailSide: -2.1,
    tailCurl: 0,
    tailLength: 0.46,
    wag: 0,
    wagRate: 1,
  }),
};

/** The Deco ornament: at speed it stops trotting and simply flies, stretched fore and aft. */
const LEAP = pose({
  py: 0.42,
  hipUp: 0.02,
  chestUp: 0.1,
  neckUp: -0.42,
  headUp: 0.02,
  fly: 0.3,
  fry: 0.24,
  flz: 0.36,
  frz: 0.33,
  hly: 0.22,
  hry: 0.28,
  hlz: -0.46,
  hrz: -0.44,
  hock: -1.1,
  earBackL: 1.25,
  earBackR: 1.25,
  earOutL: 0.3,
  earOutR: 0.3,
  earBendL: 0.1,
  earBendR: 0.1,
  tailUp: 0.1,
  tailCurl: 0.15,
  tailLength: 0.56,
  wag: 0.06,
  wagRate: 5,
});

/** The voice made visible: rings that leave the star and thin out. Drawn on a disc in front of the chest. */
function ripples() {
  const uniforms = { tint: { value: new Color(TONE.light) }, level: { value: 0 }, time: { value: 0 }, body: { value: 1 } };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level; uniform float time; uniform float body; varying vec2 vAt;
      void main() {
        float r = length(vAt);
        float phase = r * 3.0 - time * 1.5;
        float d = abs(fract(phase) - 0.5) / max(fwidth(phase), 1e-4);
        float line = smoothstep(2.0, 0.6, d);
        float a = line * smoothstep(1.0, 0.45, r) * smoothstep(0.24, 0.36, r) * level;
        gl_FragColor = vec4(tint * a, a * body);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const mesh = new Mesh(new CircleGeometry(1, 64), material);
  mesh.scale.setScalar(0.17);
  return { mesh, uniforms };
}

export function hound(): Candidate {
  const root = new Group();
  const rig = new Group();
  root.add(rig);

  // Shared by every painted surface.
  const u = {
    uHeart: { value: v3() },
    uHeartTint: { value: new Color(TONE.light) },
    uHeartLevel: { value: 1 },
    uInlay: { value: new Color(TONE.light) },
    uInlayLevel: { value: 1 },
    uRun: { value: 0 },
    uRunLevel: { value: 0 },
    uRunWidth: { value: 0.05 },
    uReveal: { value: 9 },
    uAura: { value: 0 },
    uEye: { value: new Color(TONE.light) },
    uEyeLevel: { value: 1 },
    uLid: { value: 0 },
    uSmile: { value: 0 },
    uGaze: { value: new Vector2() },
  };

  // ── Skeleton. Bones are flat: each is placed directly in the rig's space ──
  const bones = Array.from({ length: B.count }, () => {
    const b = new Bone();
    rig.add(b);
    return b;
  });
  const basis = new Matrix4();
  const ax = v3(),
    ay = v3(),
    az = v3();
  /** Point a limb bone from a to b, keeping its hinge across the body. */
  const aim = (bone: Bone, a: Vector3, b: Vector3, right: Vector3) => {
    ay.subVectors(b, a).normalize();
    ax.copy(right).addScaledVector(ay, -right.dot(ay)).normalize();
    az.crossVectors(ax, ay);
    basis.makeBasis(ax, ay, az);
    bone.position.copy(a);
    bone.quaternion.setFromRotationMatrix(basis);
  };
  const rightAxis = v3(1, 0, 0);
  const put = (i: number, p: P3) => bones[i].position.set(...p);
  put(B.pelvis, PELVIS);
  put(B.loin, LOIN);
  put(B.chest, CHEST);
  put(B.neck, NECK);
  put(B.head, HEAD);
  put(B.tail, TAIL);
  const at = (p: P3, side: number) => v3(...mirror(p, side));
  [1, -1].forEach((side, s) => {
    const fr = B.front + s * 3,
      hd = B.hind + s * 4;
    for (let i = 0; i < 2; i++) aim(bones[fr + i], at(FRONT[i], side), at(FRONT[i + 1], side), rightAxis);
    for (let i = 0; i < 3; i++) aim(bones[hd + i], at(HIND[i], side), at(HIND[i + 1], side), rightAxis);
    bones[fr + 2].position.copy(at(FRONT[2], side));
    bones[hd + 3].position.copy(at(HIND[3], side));
  });
  rig.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);

  const sided = (side: number, field: Field): Field => (x, y, z) => field(x * side, y, z);
  const volumes: [number, Field, number][] = [
    [B.pelvis, rump, 0.022],
    [B.loin, taper([0, 0.388, 0.0], [0, 0.392, -0.06], 0.056, 0.05), 0.022],
    [B.chest, ribs, 0.022],
    [B.chest, keel, 0.022],
    [B.neck, throat, 0.018],
    [B.tail, stub, 0.012],
  ];
  [1, -1].forEach((side, s) => {
    const fr = B.front + s * 3,
      hd = B.hind + s * 4;
    volumes.push([fr, sided(side, upper), 0.012], [fr + 1, sided(side, lower), 0.008]);
    volumes.push([hd, sided(side, thigh), 0.014], [hd + 1, sided(side, shin), 0.009], [hd + 2, sided(side, hock), 0.007]);
  });
  const bodyGeometry = carve(bodyField, [-0.13, 0.012, -0.25], [0.13, 0.54, 0.22], 0.0058);
  bind(bodyGeometry, volumes, 5);
  const headGeometry = carve(headField, [-0.096, 0.42, 0.05], [0.096, 0.665, 0.43], 0.0046);
  bind(
    headGeometry,
    [
      [B.neck, taper(NECK, HEAD, 0.06, 0.03), 0.012],
      [B.head, skull, 0.012],
      [B.head, muzzle, 0.012],
      [B.head, jaw, 0.012],
    ],
    5,
  );
  const identity = new Matrix4();
  const depth = shadow(u);
  for (const [geometry, paint] of [
    [bodyGeometry, PAINT_BODY],
    [headGeometry, PAINT_HEAD],
  ] as const) {
    const skin = new SkinnedMesh(geometry, ceramic(paint, u));
    skin.bind(skeleton, identity);
    skin.frustumCulled = false;
    skin.customDepthMaterial = depth;
    rig.add(skin);
  }

  // ── Fittings ──
  const brass = finish(TONE.brass, 0.26, 0.86);
  const gilt = finish(TONE.gilt, 0.22, 0.8);
  const lamp = finish(TONE.graphite, 0.4, 0, TONE.light, 1);
  const channelLight = finish(TONE.graphite, 0.4, 0, TONE.light, 1);

  const paw = pawGeometry();
  const paws = [B.front + 2, B.front + 5, B.hind + 3, B.hind + 7];
  for (const i of paws) bones[i].add(new Mesh(paw, brass));

  const collar = new Group();
  const cg = collarGeometry();
  collar.add(new Mesh(cg.brass, gilt), new Mesh(cg.channel, channelLight));
  collar.position.set(COLLAR[0] - NECK[0], COLLAR[1] - NECK[1], COLLAR[2] - NECK[2]);
  collar.quaternion.setFromUnitVectors(v3(0, 1, 0), collarAxis);
  bones[B.neck].add(collar);

  // Seat the star on the true surface of the chest, square to it.
  const heading = v3(0, -0.12, 1).normalize();
  const seat = v3(0, 0.352, 0.05);
  for (let i = 0; i < 60; i++) seat.addScaledVector(heading, -bodyField(seat.x, seat.y, seat.z) * 0.8);
  const star = new Group();
  star.position.set(seat.x - CHEST[0], seat.y - CHEST[1], seat.z - CHEST[2] + 0.003);
  star.quaternion.setFromUnitVectors(v3(0, 0, 1), heading);
  const jewel = new Mesh(starGeometry(0.042, 0.024, 0.013, 0.0072, 0.0095), lamp);
  const setting = new Mesh(starGeometry(0.0505, 0.0315, 0.019, 0.0108, 0.004), gilt);
  jewel.position.z = 0.0016;
  const starGlow = glow(TONE.light, 0.2, 0.5);
  starGlow.position.z = 0.03;
  const voiceRings = ripples();
  voiceRings.mesh.position.z = 0.035;
  star.add(setting, jewel, starGlow, voiceRings.mesh);
  bones[B.chest].add(star);

  // Brass ferrule where the ceramic ends and the light begins.
  const ferrule = new Mesh(
    new LatheGeometry(
      [
        [0.0105, -0.012],
        [0.0158, -0.012],
        [0.0168, -0.01],
        [0.0168, -0.007],
        [0.0152, -0.0055],
        [0.0148, 0.0015],
        [0.016, 0.003],
        [0.016, 0.0055],
        [0.0142, 0.007],
        [0.011, 0.007],
        [0.009, 0.0],
        [0.0001, -0.002],
      ].map(([x, y]) => new Vector2(x, y)),
      36,
    ),
    gilt,
  );
  const stubAxis = v3(0, 0.026, -0.056).normalize();
  ferrule.quaternion.setFromUnitVectors(v3(0, 1, 0), stubAxis);
  ferrule.position.set(0, 0.424 - TAIL[1], -0.222 - TAIL[2]).addScaledVector(stubAxis, 0.004);
  bones[B.tail].add(ferrule);

  // ── Ears ──
  const earCeramic = finish(TONE.ceramic, 0.4);
  const earMetal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.33, metalness: 0.7 });
  const earLight = { value: 0 };
  const earTint = { value: new Color(TONE.light) };
  earMetal.onBeforeCompile = (shader) => {
    shader.uniforms.earLight = earLight;
    shader.uniforms.earTint = earTint;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvUp = position.y / ${f(EAR)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUp; uniform float earLight; uniform vec3 earTint;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Light wells up from the root of the ear and climbs the flutes with the voice.
        totalEmissiveRadiance += earTint * (0.35 + vColor.rgb) * earLight * (0.12 + 1.5 * smoothstep(0.25 + earLight * 0.55, 0.0, vUp));`,
      );
  };
  const ears = [1, -1].map((side) => {
    const base = new Bone(),
      mid = new Bone(),
      tip = new Bone();
    const mount = new Group();
    mount.position.set(side * 0.04, 0.079, -0.006);
    mount.add(base);
    base.add(mid);
    mid.add(tip);
    mid.position.y = EAR * 0.36;
    tip.position.y = EAR * 0.32;
    base.rotation.order = mid.rotation.order = tip.rotation.order = 'YXZ';
    const parts = earParts(side);
    mount.updateMatrixWorld(true);
    const sk = new Skeleton([base, mid, tip], [0, EAR * 0.36, EAR * 0.68].map((y) => new Matrix4().makeTranslation(0, -y, 0)));
    for (const [g, m] of [
      [parts.back, earCeramic],
      [parts.lining, earMetal],
    ] as const) {
      const mesh = new SkinnedMesh(g, m);
      mesh.bind(sk, identity);
      mesh.frustumCulled = false;
      root.add(mesh);
    }
    bones[B.head].add(mount);
    return {
      side,
      mount,
      base,
      mid,
      tip,
      back: new Spring(0.5, 150, 11),
      out: new Spring(0.4, 150, 12),
      bend: new Spring(0.3, 90, 6.5),
      lag: new Spring(0, 70, 5),
    };
  });

  const eyeGlows = [1, -1].map((side) => {
    const g = glow(TONE.light, 0.07, 0.4);
    g.position.set(side * (EYE[0] + 0.012), EYE[1] - HEAD[1], EYE[2] - HEAD[2] + 0.008);
    bones[B.head].add(g);
    return g;
  });

  const tail = comet();
  rig.add(tail.mesh);
  const nucleus = glow(TONE.light, 0.16, 0.6);
  rig.add(nucleus);

  // ── Motion state ──
  const now: Pose = { ...STAND };
  const heading01 = new Follow(0, 0.13);
  const stride = new Follow(0, 0.1);
  const flight = new Follow(0, 0.14);
  const squash = new Spring(0, 210, 13);
  const roll = new Spring(0, 130, 11);
  const nod = new Spring(0, 130, 12);
  const turn = new Spring(0, 110, 13);
  const wagLag = new Spring(0, 60, 7);
  const lid = new Follow(0, 0.045);
  let last: Mood = 'idle';
  let since = 9;
  let trot = 0;
  let wagPhase = 0;

  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber),
    tint = new Color();
  const qa = new Quaternion(),
    qb = new Quaternion();
  const flip = new Quaternion().setFromAxisAngle(v3(1, 0, 0), PI);
  const X = v3(1, 0, 0),
    Y = v3(0, 1, 0),
    Z = v3(0, 0, 1);
  const right = v3(),
    a = v3(),
    b = v3(),
    c = v3(),
    e = v3(),
    dir = v3(),
    side3 = v3(),
    lift3 = v3(),
    pastern = v3();
  const span = (p: P3, q: P3) => hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const frontL = [span(FRONT[0], FRONT[1]), span(FRONT[1], FRONT[2])];
  const hindL = [span(HIND[0], HIND[1]), span(HIND[1], HIND[2]), span(HIND[2], HIND[3])];
  const offset = (from: P3, to: P3) => v3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const toLoin = offset(PELVIS, LOIN),
    toChest = offset(LOIN, CHEST),
    toNeck = offset(CHEST, NECK),
    toHead = offset(NECK, HEAD),
    toTail = offset(PELVIS, TAIL);
  const shoulder = [1, -1].map((s) => offset(CHEST, mirror(FRONT[0], s)));
  const hip = [1, -1].map((s) => offset(PELVIS, mirror(HIND[0], s)));

  const orient = (q: Quaternion, yaw: number, up: number, tilt = 0) => {
    q.setFromAxisAngle(Y, yaw).multiply(qa.setFromAxisAngle(X, -up));
    if (tilt) q.multiply(qa.setFromAxisAngle(Z, tilt));
  };
  const hang = (child: Bone, parent: Bone, off: Vector3) => child.position.copy(off).applyQuaternion(parent.quaternion).add(parent.position);

  /** Two-bone reach from `from` to `to`. The joint bends toward `pole`. Writes the joint into `out`. */
  const reach = (from: Vector3, to: Vector3, l1: number, l2: number, pole: Vector3, out: Vector3) => {
    dir.subVectors(to, from);
    const d = clamp(dir.length(), abs(l1 - l2) + 0.002, l1 + l2 - 0.0006);
    dir.normalize();
    to.copy(from).addScaledVector(dir, d);
    const x = (d * d + l1 * l1 - l2 * l2) / (2 * d);
    const h = sqrt(max(0, l1 * l1 - x * x));
    side3.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    out.copy(from).addScaledVector(dir, x).addScaledVector(side3, h);
  };

  return {
    root,
    update(frame) {
      const { weight, look, travel, reduced } = frame;
      const dt = reduced ? 0 : frame.dt;
      const time = reduced ? 0.4 : frame.time;
      if (frame.mood !== last) {
        last = frame.mood;
        since = 0;
      } else since += dt;
      if (reduced) since = 9;

      // ── Blend the poses, then let travel take over the legs ──
      const speed = hypot(travel.x, travel.z);
      const going = stride.to(reduced ? 0 : smooth(0.03, 0.2, speed), dt);
      const flying = flight.to(reduced ? 0 : smooth(1.3, 2.8, speed), dt);
      for (const k of KEYS) {
        let sum = 0;
        for (const m of MOODS) sum += POSES[m][k] * weight[m];
        sum += (STAND[k] - sum) * going;
        now[k] = sum + (LEAP[k] - sum) * flying;
      }
      const facing = heading01.to(going > 0.02 ? atan2(travel.x, travel.z) * going : 0, dt);
      const awake = 1 - weight.unbound;
      const calm = 1 - going;

      trot += dt * TAU * clamp(speed * 3.2, 0, 3.1);
      const gait = going * (1 - flying);
      const step = (phase: number) => 0.075 * gait * cos(trot + phase);
      const raise = (phase: number) => 0.055 * gait * max(0, -sin(trot + phase));
      now.flz += step(0);
      now.fly += raise(0);
      now.frz += step(PI);
      now.fry += raise(PI);
      now.hlz += step(PI + 0.25);
      now.hly += raise(PI + 0.25);
      now.hrz += step(0.25);
      now.hry += raise(0.25);
      now.py += gait * (0.011 * cos(2 * trot + 0.5) + 0.004);
      now.neckUp += gait * 0.05 * sin(2 * trot);
      now.chestUp += gait * 0.03 * sin(2 * trot + 0.8);

      // ── Life on top of the pose ──
      const breath = sin(time * (awake > 0.5 ? 1.9 : 1.1));
      now.chestUp += 0.012 * breath * calm;
      now.neckUp += 0.014 * breath * awake * calm;
      now.py += 0.0025 * breath;
      // Thinking: the nose reads the floor in a slow arc, with quick sniffs.
      const think = weight.thinking * calm;
      const sweep = reduced ? 0.25 : sin(time * 1.05);
      now.neckYaw += think * 0.42 * sweep;
      now.headYaw += think * 0.62 * sweep;
      now.chestYaw += think * 0.08 * sweep;
      now.headUp += think * 0.05 * max(0, sin(time * 13)) * smooth(0.2, 0.9, sin(time * 1.7));
      // Speaking: the chin and the whole forehand ride the voice.
      const voice = frame.voice;
      now.headUp += nod.to(voice * 0.2 * weight.speaking, dt);
      now.chestUp += voice * 0.03;
      now.earBackL -= voice * 0.32;
      now.earBackR -= voice * 0.32;
      now.earOutL += voice * 0.28;
      now.earOutR += voice * 0.28;
      // Needs you: a small impatient bounce in the bow.
      const beg = weight['needs-you'] * calm;
      const bounce = reduced ? 0 : max(0, sin(time * 4.25)) ** 3;
      now.py += beg * 0.02 * bounce;
      now.neckUp += beg * 0.08 * bounce;
      now.headRoll += beg * 0.16 * (reduced ? 1 : sin(time * 0.9));
      // The change of mood itself.
      const beat = reduced ? 0 : frame.beat;
      now.earBackL -= beat * 0.34 * weight.listening;
      now.earBackR -= beat * 0.34 * weight.listening;
      now.py += beat * (0.012 * weight.listening + 0.03 * weight.speaking - 0.04 * weight['needs-you']);
      now.headUp += beat * 0.18 * weight.speaking;
      now.headRoll += beat * weight.thinking * 0.3 * sin(since * 26);

      // Attention: the head leads, the neck follows, the chest gives a little.
      const lookYaw = turn.to(look.yaw * awake * (1 - 0.5 * going), dt);
      now.chestYaw += lookYaw * 0.12;
      now.neckYaw += lookYaw * 0.55;
      now.headYaw += lookYaw;
      now.headUp -= look.pitch * awake * 0.9;
      now.neckUp -= look.pitch * awake * 0.3;

      // ── Approval: gather, spring up through one full turn, land ──
      let hop = 0,
        spin = 0,
        gather = 0;
      if (weight.approved > 0.05 && since < 1.2) {
        const air = clamp((since - 0.16) / 0.46);
        hop = 4 * air * (1 - air) * 0.2;
        spin = smooth(0.1, 0.72, since) * TAU;
        gather = smooth(0, 0.12, since) * (1 - smooth(0.14, 0.24, since)) * 0.8 + smooth(0.6, 0.66, since) * (1 - smooth(0.66, 0.85, since)) * 0.7;
        now.fly += hop * 0.35;
        now.fry += hop * 0.35;
        now.hly += hop * 0.2;
        now.hry += hop * 0.2;
      }
      const press = squash.to(gather, dt);
      now.py -= press * 0.07;
      rig.scale.set(1 + press * 0.05, 1 - press * 0.07, 1 + press * 0.05);
      rig.position.y = hop + travel.y * 0.02;
      rig.rotation.y = facing + spin;
      rig.rotation.z = -clamp(travel.x, -1, 1) * 0.03 * gait;

      // ── Solve the skeleton ──
      const pelvis = bones[B.pelvis],
        loin = bones[B.loin],
        chest = bones[B.chest],
        neck = bones[B.neck],
        head = bones[B.head];
      pelvis.position.set(now.px, now.py, now.pz);
      orient(pelvis.quaternion, now.hipYaw, now.hipUp);
      orient(loin.quaternion, (now.hipYaw + now.chestYaw) / 2, (now.hipUp + now.chestUp) / 2);
      hang(loin, pelvis, toLoin);
      orient(chest.quaternion, now.chestYaw, now.chestUp);
      hang(chest, loin, toChest);
      orient(neck.quaternion, now.neckYaw, now.neckUp);
      hang(neck, chest, toNeck);
      const tilt = roll.to(now.headRoll, dt);
      orient(head.quaternion, now.headYaw, now.headUp, tilt);
      hang(head, neck, toHead);
      chest.scale.setScalar(1 + 0.008 * breath);

      for (let s = 0; s < 2; s++) {
        const sign = s ? -1 : 1;
        // Front
        const fr = B.front + s * 3;
        right.copy(X).applyQuaternion(chest.quaternion);
        a.copy(shoulder[s]).applyQuaternion(chest.quaternion).add(chest.position);
        b.set(s ? now.frx : now.flx, (s ? now.fry : now.fly) + 0.03, s ? now.frz : now.flz);
        c.set(sign * 0.25, 0.15, -1).applyQuaternion(chest.quaternion);
        reach(a, b, frontL[0], frontL[1], c, e);
        aim(bones[fr], a, e, right);
        aim(bones[fr + 1], e, b, right);
        const fp = bones[fr + 2];
        fp.position.copy(b);
        const hung = smooth(0.02, 0.1, s ? now.fry : now.fly);
        fp.quaternion.setFromAxisAngle(Y, now.chestYaw * 0.8);
        // On the floor a paw lies flat. In the air it takes the line of its leg.
        fp.quaternion.slerp(qb.copy(bones[fr + 1].quaternion).multiply(flip), hung);
        // Hind: the pastern is posed, the rest reaches for its top.
        const hd = B.hind + s * 4;
        right.copy(X).applyQuaternion(pelvis.quaternion);
        a.copy(hip[s]).applyQuaternion(pelvis.quaternion).add(pelvis.position);
        b.set(s ? now.hrx : now.hlx, (s ? now.hry : now.hly) + 0.03, s ? now.hrz : now.hlz);
        const push = now.hock + gait * 0.35 * max(0, sin(trot + (s ? 0.25 : PI + 0.25) - 0.6));
        c.set(0, cos(push), -sin(push)).applyAxisAngle(Y, now.hipYaw).multiplyScalar(hindL[2]);
        pastern.copy(c);
        c.add(b);
        dir.set(sign * 0.12, 0.2, 1).applyAxisAngle(Y, now.hipYaw);
        lift3.copy(dir);
        reach(a, c, hindL[0], hindL[1], lift3, e);
        b.copy(c).sub(pastern); // If the leg cannot reach, the foot leaves its mark rather than the leg.
        aim(bones[hd], a, e, right);
        aim(bones[hd + 1], e, c, right);
        bones[hd].scale.set(1 + now.haunch * 0.1, 1, 1 + now.haunch * 0.12);
        aim(bones[hd + 2], c, b, right);
        const hp = bones[hd + 3];
        hp.position.copy(b);
        hp.quaternion.setFromAxisAngle(Y, now.hipYaw);
        hp.quaternion.slerp(qb.copy(bones[hd + 2].quaternion).multiply(flip), smooth(0.02, 0.1, s ? now.hry : now.hly));
      }

      // ── Ears: stiff at the root, loose at the tip ──
      const drag = speed * 0.22;
      const flick = reduced ? 0 : smooth(0.93, 1, sin(time * 0.83 + 1.1)) * sin(time * 34) * (weight.idle + weight.speaking * 0.3);
      for (const ear of ears) {
        const left = ear.side > 0;
        const back = ear.back.to((left ? now.earBackL : now.earBackR) + drag + press * 0.5 - hop * 1.6, dt);
        const out = ear.out.to((left ? now.earOutL : now.earOutR) + (left ? flick * 0.16 : 0), dt);
        const bend = ear.bend.to((left ? now.earBendL : now.earBendR) + drag * 0.6 + press * 0.9 - hop * 2.2, dt);
        const lag = ear.lag.to(lookYaw * 0.5 + (left ? flick * 0.3 : 0), dt);
        ear.base.rotation.set(-back, ear.side * (0.42 - 0.25 * weight.listening), -ear.side * out);
        ear.mid.rotation.set(-bend * 0.5, 0, -lag * 0.18 - ear.side * bend * 0.12);
        ear.tip.rotation.set(-bend * 0.75, 0, -lag * 0.3 - ear.side * bend * 0.2);
      }

      // ── Tail: one curve in a plane that can lie along or across the body ──
      const tb = bones[B.tail];
      wagPhase += dt * now.wagRate;
      const swing = reduced ? 0.4 : sin(wagPhase);
      const whip = wagLag.to(-lookYaw * 0.25, dt);
      const yaw0 = now.hipYaw + now.tailSide * 0.35;
      tb.quaternion.setFromAxisAngle(Y, yaw0 + swing * now.wag * 0.5).multiply(qa.setFromAxisAngle(X, now.tailUp - 0.37));
      hang(tb, pelvis, toTail);
      const knots = tail.uniforms.knots.value;
      a.copy(ferrule.position).applyQuaternion(tb.quaternion).add(tb.position);
      const segment = now.tailLength / (KNOTS - 1);
      for (let i = 0; i < KNOTS; i++) {
        const t = i / (KNOTS - 1);
        knots[i].copy(a);
        const wave = now.wag * (reduced ? 0.4 : sin(wagPhase - t * 2.1)) * (0.5 + t) + whip * t;
        const curl = now.tailCurl * t;
        // In-plane: from the root direction toward "up" or, rolled, toward the side.
        const up = now.tailUp + curl * (1 - now.tailRoll);
        dir.set(0, sin(up), -cos(up)).applyAxisAngle(Y, now.hipYaw + now.tailSide * smooth(0, 0.7, t) + wave);
        if (now.tailRoll > 0.001) {
          lift3.set(0, sin(now.tailUp), -cos(now.tailUp)).applyAxisAngle(Y, now.hipYaw + now.tailSide + wave);
          side3.set(1, 0, 0).applyAxisAngle(Y, now.hipYaw + now.tailSide + wave);
          lift3.multiplyScalar(cos(curl + now.tailStart)).addScaledVector(side3, sin(curl + now.tailStart));
          dir.lerp(lift3, now.tailRoll).normalize();
        }
        a.addScaledVector(dir, segment);
        if (a.y < 0.03) a.y = 0.03;
      }

      // ── Light ──
      const presence = frame.presence;
      const night = frame.night;
      const w = weight;
      tint.copy(gold).lerp(amber, w['needs-you'] * 0.55).lerp(mint, w.approved);
      const live = awake * smooth(0, 0.25, presence);
      const pulse = 0.5 + 0.5 * sin(time * 2.1);
      const energy = (0.85 + 0.15 * pulse + voice * 1.3 + w['needs-you'] * 0.35 * bounce + w.approved * 0.4) * live;
      (lamp.emissive as Color).copy(tint);
      lamp.emissiveIntensity = 0.03 + 1.7 * energy;
      channelLight.emissive.copy(tint);
      channelLight.emissiveIntensity = 0.03 + 1.15 * energy;
      starGlow.material.color.copy(tint);
      starGlow.material.opacity = (0.3 + 0.35 * night) * energy;
      starGlow.scale.setScalar(0.15 + 0.12 * voice + 0.03 * pulse);
      voiceRings.uniforms.level.value = w.speaking * live * (reduced ? 0.6 : 0.25 + 0.75 * clamp(voice * 1.6));
      voiceRings.uniforms.time.value = time;
      voiceRings.uniforms.body.value = 0.7 - 0.5 * night;
      voiceRings.mesh.visible = w.speaking > 0.02;
      u.uHeartTint.value.copy(tint);
      u.uHeartLevel.value = (0.35 + 1.5 * night) * energy;
      u.uAura.value = night * 0.75 * live;
      u.uInlay.value.copy(tint);
      u.uInlayLevel.value = (0.55 + 0.35 * night + voice * 1.2) * live + 0.02;
      // The pulse through the constellation: slow at rest, a steady search when thinking.
      const lap = w.thinking > 0.5 ? (time * 0.42) % 0.62 : w.approved > 0.5 ? min(since * 0.9, 0.9) : (time * 0.13) % 0.9;
      u.uRun.value = lap - 0.06;
      u.uRunWidth.value = 0.035 + 0.03 * w.thinking;
      u.uRunLevel.value = (0.5 + 1.3 * w.thinking + 1.5 * w.approved) * live;
      earTint.value.copy(tint);
      earLight.value = (0.1 + 0.18 * night + 0.5 * w.listening + 1.0 * voice + 0.25 * w.approved + 0.12 * w['needs-you']) * live;

      const blink = reduced ? 0 : smooth(0.985, 0.998, sin(time * 1.31)) + smooth(0.996, 0.999, sin(time * 0.77 + 2));
      u.uLid.value = clamp(lid.to(clamp(w.unbound + 0.42 * w.thinking), dt) + blink * awake * (1 - w.approved));
      u.uSmile.value = smooth(0.4, 0.8, w.approved);
      u.uGaze.value.set(lookYaw * 0.007 + think * sweep * 0.003, -look.pitch * 0.007 - think * 0.003 + w['needs-you'] * 0.0025);
      u.uEye.value.copy(gold).lerp(mint, w.approved * 0.75);
      u.uEyeLevel.value = (1.9 - 1.45 * w.unbound + voice * 0.5) * smooth(0.55, 0.9, presence);
      for (const g of eyeGlows) {
        g.material.color.copy(u.uEye.value);
        g.material.opacity = (0.16 + 0.3 * night) * (1 - u.uLid.value * 0.85) * live * smooth(0.6, 1, presence);
      }

      const t = tail.uniforms;
      t.time.value = time;
      t.tint.value.copy(tint).lerp(gilt.color, (1 - night) * 0.6 * (1 - w.approved));
      t.ring.value = now.tailRing;
      t.level.value = (0.84 + voice * 0.4 + 0.15 * w['needs-you'] - 0.8 * w.unbound) * smooth(0, 0.3, presence);
      t.body.value = 0.75 - 0.45 * night;
      t.wide.value = 1 + 0.12 * voice;
      nucleus.position.copy(knots[1]);
      nucleus.material.color.copy(tint);
      nucleus.material.opacity = (0.32 + 0.3 * night) * t.level.value;
      nucleus.scale.setScalar(0.13 + 0.05 * voice);

      // ── Arrival: the star first, then the body grows out of it ──
      u.uReveal.value = presence > 0.995 ? 9 : smooth(0.08, 1, presence) * 0.62;
      const grown = smooth(0.35, 0.9, presence);
      star.scale.setScalar(max(0.001, smooth(0, 0.2, presence)));
      collar.visible = presence > 0.36;
      for (const ear of ears) ear.mount.scale.setScalar(max(0.001, smooth(0.55, 0.95, presence)));
      for (let n = 0; n < 4; n++) bones[paws[n]].scale.setScalar(max(0.001, n < 2 ? smooth(0.6, 0.9, presence) : grown ** 2));
      ferrule.scale.setScalar(max(0.001, smooth(0.7, 0.9, presence)));
      root.visible = presence > 0.002;

      root.updateMatrixWorld(true);
      star.getWorldPosition(u.uHeart.value);
      dir.set(0, 0, 1).applyQuaternion(chest.quaternion).applyQuaternion(rig.quaternion);
      u.uHeart.value.addScaledVector(dir, 0.045);
    },
  };
}
