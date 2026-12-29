import {
  AdditiveBlending,
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  Shape,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Curve,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, glowTexture, type Candidate, type Mood } from './kit';

/**
 * Lar: the keeper of the house.
 *
 * In Rome the Lares were the small guardians of a household, shown in high boots, on tiptoe, one
 * arm raised. This one is a bell of unglazed ceramic with a hood cut to the arch of the building.
 * The crown rolls into a volute, the scroll of an Ionic capital, and the scroll acts for it: it
 * lifts when it needs you, trails when it hurries and nods forward when it sleeps. It carries a ring of keys drawn in light, one to a room,
 * and it wears a keyhole at its throat. It arrives through a door that was not there before.
 *
 * The hood, hands and boots are sculpted as distance fields and meshed once at build time, so
 * every join is a continuous fillet, and the same fields place the brass on the surface.
 */

const { PI, sin, cos, abs, min, max, hypot, exp } = Math;
const TAU = PI * 2;
const clamp = (x: number, a: number, b: number) => min(max(x, a), b);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Smoothstep. With a above b it falls instead of rising. */
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
type Weights = Record<Mood, number>;
/** One value per mood, in the order idle, listening, thinking, speaking, needs-you, approved, unbound. */
type Seven = readonly [number, number, number, number, number, number, number];
const per = (w: Weights, v: Seven) =>
  w.idle * v[0] +
  w.listening * v[1] +
  w.thinking * v[2] +
  w.speaking * v[3] +
  w['needs-you'] * v[4] +
  w.approved * v[5] +
  w.unbound * v[6];

// ── Sculpting ──────────────────────────────────────────────────────────────────────────────

type Field = (x: number, y: number, z: number) => number;

/** Union and subtraction with a fillet of radius about k. */
function join(a: number, b: number, k: number) {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
}
const cut = (a: number, b: number, k: number) => -join(-a, b, k);
const overlap = (a: number, b: number, k: number) => -join(-a, -b, k);

// Metre-scale fields never approach overflow. Avoid rescaling every distance sample.
const length3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** A capsule whose two ends differ in radius. */
function limb(p: Vector3Tuple, a: Vector3Tuple, b: Vector3Tuple, ra: number, rb: number) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return length3(px - bx * h, py - by * h, pz - bz * h) - lerp(ra, rb, h);
}
type Vector3Tuple = [number, number, number];

function egg(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const k0 = length3(x / rx, y / ry, z / rz);
  const k1 = length3(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-6 ? -min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

const EPS = 0.0009;
function slope(f: Field, x: number, y: number, z: number, out: Vector3) {
  return out.set(
    f(x + EPS, y, z) - f(x - EPS, y, z),
    f(x, y + EPS, z) - f(x, y - EPS, z),
    f(x, y, z + EPS) - f(x, y, z - EPS),
  );
}

/** Mesh a field with surface nets, pull each vertex onto the surface and bake its occlusion. */
function sculpt(f: Field, lo: Vector3Tuple, hi: Vector3Tuple, cell: number, shade = 0.55): BufferGeometry {
  const [nx, ny, nz] = lo.map((v, i) => Math.ceil((hi[i] - v) / cell) + 1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const value = new Float32Array(nx * ny * nz);
  // Skip blocks that are clear of the surface.
  const B = 6;
  const reach = ((B + 2) * cell * Math.sqrt(3)) / 2 + cell;
  for (let k = 0; k < nz; k += B)
    for (let j = 0; j < ny; j += B)
      for (let i = 0; i < nx; i += B) {
        const c = f(lo[0] + (i + B / 2) * cell, lo[1] + (j + B / 2) * cell, lo[2] + (k + B / 2) * cell);
        const far = abs(c) > reach * 1.25;
        for (let kk = k; kk < min(k + B, nz); kk++)
          for (let jj = j; jj < min(j + B, ny); jj++)
            for (let ii = i; ii < min(i + B, nx); ii++)
              value[at(ii, jj, kk)] = far ? c : f(lo[0] + ii * cell, lo[1] + jj * cell, lo[2] + kk * cell);
      }
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const position: number[] = [], normal: number[] = [], color: number[] = [], index: number[] = [];
  const n = new Vector3();
  const corner = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          corner[c] = value[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
          if (corner[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, count = 0;
        for (let c = 0; c < 8; c++)
          for (let bit = 1; bit <= 4; bit *= 2) {
            if (c & bit) continue;
            const a = corner[c], b = corner[c | bit];
            if (a < 0 === b < 0) continue;
            const t = a / (a - b);
            sx += (c & 1) + (bit === 1 ? t : 0);
            sy += ((c >> 1) & 1) + (bit === 2 ? t : 0);
            sz += (c >> 2) + (bit === 4 ? t : 0);
            count++;
          }
        let x = lo[0] + (i + sx / count) * cell;
        let y = lo[1] + (j + sy / count) * cell;
        let z = lo[2] + (k + sz / count) * cell;
        for (let step = 0; step < 2; step++) {
          const d = f(x, y, z);
          if (abs(d) < 0.00008) break;
          slope(f, x, y, z, n).normalize();
          const move = clamp(d, -cell, cell) * 0.9;
          x -= n.x * move;
          y -= n.y * move;
          z -= n.z * move;
        }
        slope(f, x, y, z, n).normalize();
        id[at(i, j, k)] = position.length / 3;
        position.push(x, y, z);
        normal.push(n.x, n.y, n.z);
        let dark = 0;
        for (let s = 1; s <= 4; s++) {
          const r = 0.012 * s;
          dark += max(0, r - f(x + n.x * r, y + n.y * r, z + n.z * r)) / r / s;
        }
        const light = 1 - shade * min(1, dark * 0.62);
        color.push(light, light * (0.965 + 0.035 * light), light * (0.92 + 0.08 * light));
      }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const here = value[at(i, j, k)] < 0;
        if (here !== value[at(i + 1, j, k)] < 0)
          quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !here);
        if (here !== value[at(i, j + 1, k)] < 0)
          quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !here);
        if (here !== value[at(i, j, k + 1)] < 0)
          quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !here);
      }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  return g;
}

/** Walk from a point along a direction until the field is met. */
function meet(f: Field, from: Vector3, along: Vector3, lift = 0): Vector3 {
  const p = from.clone();
  for (let i = 0; i < 90; i++) {
    const d = f(p.x, p.y, p.z);
    if (abs(d) < 0.0001) break;
    p.addScaledVector(along, d * 0.8);
  }
  if (lift) p.add(slope(f, p.x, p.y, p.z, new Vector3()).normalize().multiplyScalar(lift));
  return p;
}

// ── Parts ──────────────────────────────────────────────────────────────────────────────────

const loose = (g: BufferGeometry) => {
  g.deleteAttribute('uv');
  if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
  return g;
};
const fuse = (parts: BufferGeometry[]) => mergeGeometries(parts.map(loose))!;
const lathe = (profile: [number, number][], segments = 48) =>
  new LatheGeometry(profile.map((p) => new Vector2(...p)), segments);
const tube = (points: Vector3[], radius: number, closed = false, segments = points.length * 3, sides = 8) =>
  new TubeGeometry(new CatmullRomCurve3(points, closed, 'centripetal') as Curve<Vector3>, segments, radius, sides, closed);

/** The face opening: a round arch on a rounded sill, as a 2D distance. */
const ARCH = { half: 0.13, spring: 0.662, sill: 0.549, corner: 0.055 };
function arch(x: number, y: number) {
  const ax = abs(x);
  if (y > ARCH.spring) return hypot(ax, y - ARCH.spring) - ARCH.half;
  const qx = ax - (ARCH.half - ARCH.corner);
  const qy = ARCH.sill + ARCH.corner - y;
  return hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - ARCH.corner;
}
/** Its outline, clockwise from the sill, grown by `out`. */
function archLine(out: number, count: number): Vector2[] {
  const { half, spring, sill, corner } = ARCH;
  const s = new Shape();
  const w = half + out, r = corner + out;
  s.moveTo(0, sill - out);
  s.lineTo(-w + r, sill - out);
  s.absarc(-w + r, sill - out + r, r, -PI / 2, PI, true);
  s.lineTo(-w, spring);
  s.absarc(0, spring, w, PI, 0, true);
  s.lineTo(w, sill - out + r);
  s.absarc(w - r, sill - out + r, r, 0, -PI / 2, true);
  s.lineTo(0, sill - out);
  return s.getSpacedPoints(count).slice(0, -1);
}

/** How far forward the rolled edge of the hood stands: a deep brow, a chin set back. */
const lip = (x: number, y: number) => 0.153 + 0.2 * (y - 0.6) - 1.45 * x * x;

/**
 * The crown of the hood rises in a soft stem and rolls into a volute, the scroll of an Ionic
 * capital. Each point has a place and a girth.
 */
const EYE: Vector3Tuple = [-0.036, 0.93, -0.02];
const STEM: [Vector3Tuple, number][] = [
  [[0.004, 0.725, -0.04], 0.138],
  [[0.034, 0.82, -0.052], 0.084],
];
const TURNS = 24;
const PEAK: [Vector3Tuple, number][] = [
  ...STEM,
  ...Array.from({ length: TURNS + 1 }, (_, i): [Vector3Tuple, number] => {
    const k = i / TURNS;
    const a = lerp(-0.12, TAU * 1.13, k);
    const r = lerp(0.07, 0.0165, Math.pow(k, 0.82));
    return [[EYE[0] + r * cos(a), EYE[1] + r * sin(a), EYE[2] - 0.022 * (1 - k)], lerp(0.052, 0.0195, Math.pow(k, 0.75))];
  }),
];

const HEM = 0.462;
const hoodField: Field = (x, y, z) => {
  const p: Vector3Tuple = [x, y, z];
  let d = egg(x, y - 0.665, z + 0.012, 0.19 + 0.16 * clamp(0.665 - y, 0, 0.1), 0.166, 0.182);
  // Skip the scroll where it is too far off to matter.
  const near = length3(x - EYE[0], y - EYE[1], z - EYE[2]) - 0.16 < d + 0.02;
  for (let i = 0; i < (near ? PEAK.length - 1 : 2); i++) d = join(d, limb(p, PEAK[i][0], PEAK[i + 1][0], PEAK[i][1], PEAK[i + 1][1]), i > 5 ? 0.007 : i ? 0.03 : 0.06);
  // The mantle: the hood spreads over the shoulders.
  const r = hypot(x, z * 1.1);
  const fall = clamp((0.6 - y) / 0.14, 0, 1);
  const mantle = overlap((r - (0.142 + 0.082 * Math.pow(fall, 1.35))) * 0.8, y - 0.61, 0.05);
  d = join(d, mantle, 0.07);
  // The rolled edge.
  const a = arch(x, y);
  const recess = z - lip(x, y);
  const roll = hypot(a - 0.014, recess * 0.92) - 0.0205;
  d = join(d, overlap(a - 0.026, max(recess, -0.02 - z), 0.012), 0.065);
  d = join(d, roll, 0.02);
  // The hollow behind it, and the open underside.
  d = cut(d, max(a, 0.058 - z), 0.014);
  // The underside cut cannot reach this sample, even at the highest pleat.
  if (y - HEM + d > 0.03) return d;
  const angle = Math.atan2(x, z);
  const hem = HEM - 0.014 * cos(angle) + 0.0035 * cos(angle * 9);
  d = cut(d, y - hem, 0.012);
  return d;
};

/** Which bone carries a point of the hood: shoulders, head or volute. */
const JOINTS: Vector3Tuple[] = [
  [0, 0.47, 0],
  [0, 0.535, -0.012],
  [0.03, 0.838, -0.05],
];
const nape = (y: number) => smooth(0.475, 0.532, y);
function carry(x: number, y: number, z: number, out: number[]) {
  const head = nape(y);
  // The scroll moves as one. It bends along the stem and is free of the crown beneath it.
  const stem = smooth(-0.03, 0.02, x);
  const scroll = smooth(lerp(0.829, 0.8, stem), lerp(0.843, 0.915, stem), y) * smooth(0.09, 0.06, z);
  out[0] = 1 - head;
  out[1] = head * (1 - scroll);
  out[2] = head * scroll;
}
function skin(g: BufferGeometry) {
  const p = g.getAttribute('position');
  const index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4);
  const w = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    carry(p.getX(i), p.getY(i), p.getZ(i), w);
    let slot = 0;
    for (let b = 0; b < 3; b++)
      if (w[b] > 1e-4) {
        index[4 * i + slot] = b;
        weight[4 * i + slot++] = w[b];
      }
  }
  g.setAttribute('skinIndex', new BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new BufferAttribute(weight, 4));
  return g;
}

// The cloak: a bell with soft pleats, parted at the front like a pair of curtains.
const BELL = new CatmullRomCurve3(
  (
    [
      [0.3, 0.048],
      [0.283, 0.084],
      [0.258, 0.142],
      [0.235, 0.21],
      [0.215, 0.28],
      [0.199, 0.34],
      [0.186, 0.39],
      [0.15, 0.45],
    ] as const
  ).map(([r, y]) => new Vector3(r, y, 0)),
);
const PLEATS = 13;
/** How far the cloak has parted at this height, as an angle from the front. */
const parting = (v: number) => 0.035 + 0.4 * Math.pow(1 - v, 1.8);
const spare = new Vector3();
/** u runs round from one front edge to the other, v from hem to shoulder. */
function drape(u: number, v: number, inset: number, out: Vector3) {
  BELL.getPoint(clamp(v, 0, 1), spare);
  const gap = parting(v);
  const angle = gap + (TAU - 2 * gap) * u;
  const wave = abs(cos(u * PI * PLEATS));
  const depth = 0.0185 * Math.pow(1 - clamp(v, 0, 1), 0.8) + 0.002;
  const r = spare.x + depth * (Math.pow(wave, 0.72) - 0.62) - inset;
  // The front edges lift and turn out a little.
  const turn = exp(-(min(u, 1 - u) ** 2) / 0.0009) * 0.014 * (1 - v);
  return out.set((r + turn) * sin(angle), spare.y + 0.012 * exp(-(min(u, 1 - u) ** 2) / 0.004) * (1 - v), (r + turn) * cos(angle) * 0.92);
}
function cloth(rows: number, columns: number, v0: number, v1: number, inset: number, flip = false, repeat = 1) {
  const position: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [];
  const p = new Vector3();
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const u = i / columns, v = lerp(v0, v1, j / rows);
      drape(u, v, inset, p);
      position.push(p.x, p.y, p.z);
      uv.push(u * repeat, j / rows);
      const valley = 1 - Math.pow(abs(cos(u * PI * PLEATS)), 0.6);
      const dark = 1 - 0.42 * valley * (1 - v * 0.7) - 0.34 * smooth(0.8, 1, v);
      color.push(dark, dark * 0.985, dark * 0.96);
      if (i < columns && j < rows) {
        const a = j * (columns + 1) + i, b = a + 1, c = a + columns + 1, d = c + 1;
        if (flip) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A running meander, brass let into dark clay, as colour and as roughness and metalness. */
function meander() {
  const draw = (ground: string, line: string, linear: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const c = canvas.getContext('2d')!;
    c.fillStyle = ground;
    c.fillRect(0, 0, 256, 128);
    c.strokeStyle = line;
    c.lineWidth = 15;
    c.lineJoin = 'miter';
    c.beginPath();
    // Two keys to the tile, each turning in on itself once.
    for (const x of [-128, 0, 128, 256]) {
      c.moveTo(x, 108);
      c.lineTo(x + 100, 108);
      c.lineTo(x + 100, 48);
      c.lineTo(x + 58, 48);
      c.lineTo(x + 58, 77);
      c.moveTo(x + 100, 55);
      c.moveTo(x + 24, 115);
      c.lineTo(x + 24, 20);
      c.lineTo(x + 135, 20);
      c.lineTo(x + 135, 115);
    }
    c.stroke();
    const t = new CanvasTexture(canvas);
    if (!linear) t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
  return { colour: draw(hex(TONE.graphite), hex(TONE.gilt), false), surface: draw('rgb(0,110,20)', 'rgb(0,80,205)', true) };
}

// ── Hands and boots ────────────────────────────────────────────────────────────────────────

/** Wrist at the origin, fingers along +Y, palm toward +Z, thumb toward +X. */
function hand(curl: number) {
  const finger = (x: number, long: number, splay: number): [Vector3Tuple, Vector3Tuple, Vector3Tuple] => {
    const base: Vector3Tuple = [x, 0.05, 0.002];
    const a = curl * 1.55, b = a + curl * 1.5 + 0.12;
    const knuckle: Vector3Tuple = [x + splay * 0.018, 0.05 + 0.017 * long * cos(a), 0.002 + 0.024 * long * sin(a)];
    return [base, knuckle, [knuckle[0] + splay * 0.012, knuckle[1] + 0.015 * long * cos(b), knuckle[2] + 0.017 * long * sin(b)]];
  };
  const fingers = [finger(-0.023, 0.83, -0.4), finger(0, 1.23, 0), finger(0.023, 1.04, 0.32)];
  const thumb: Vector3Tuple[] = [
    [0.024, 0.016, 0.004],
    [lerp(0.05, 0.038, curl), 0.03, 0.01 + 0.02 * curl],
    [lerp(0.06, 0.024, curl), lerp(0.045, 0.04, curl), 0.014 + 0.036 * curl],
  ];
  const f: Field = (x, y, z) => {
    const p: Vector3Tuple = [x, y, z];
    let d = egg(x, y - 0.034, z, 0.038, 0.034, 0.022);
    d = join(d, limb(p, [0, -0.012, 0], [0, 0.02, 0], 0.02, 0.024), 0.014);
    for (const [a, b, c] of fingers) d = join(d, min(limb(p, a, b, 0.0145, 0.0135), limb(p, b, c, 0.0135, 0.0118)), 0.009);
    d = join(d, min(limb(p, thumb[0], thumb[1], 0.016, 0.0155), limb(p, thumb[1], thumb[2], 0.0155, 0.0135)), 0.012);
    return d;
  };
  return sculpt(f, [-0.064, -0.045, -0.034], [0.086, 0.112, 0.082], 0.004, 0.5);
}

/** Heel at the back, a round turned-up toe. The ankle is the origin's column. */
const bootField: Field = (x, y, z) => {
  const p: Vector3Tuple = [x, y, z];
  let d = egg(x, y - 0.031, z - 0.052, 0.043, 0.034, 0.048);
  d = join(d, limb(p, [0, 0.03, -0.012], [0, 0.03, 0.03], 0.034, 0.034), 0.02);
  d = join(d, limb(p, [0, 0.035, -0.01], [0, 0.13, -0.01], 0.029, 0.034), 0.022);
  return cut(cut(d, y - 0.004, 0.008), 0.118 - y, 0.006);
};

// ── Keys ───────────────────────────────────────────────────────────────────────────────────

/** A key hangs from the origin: bow, collared shaft and bit. Each bow is a different room. */
function key(kind: number) {
  const parts: BufferGeometry[] = [];
  const wire = 0.0042;
  const C = -0.022;
  const loop = (n: number, r: (a: number) => number) =>
    tube(Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU;
      return new Vector3(r(a) * sin(a), C + r(a) * cos(a), 0);
    }), wire, true, 72);
  if (kind === 0) {
    // The arch.
    const s = new Shape();
    s.moveTo(-0.021, C - 0.018).lineTo(-0.021, C + 0.002).absarc(0, C + 0.002, 0.021, PI, 0, true).lineTo(0.021, C - 0.018).lineTo(-0.021, C - 0.018);
    parts.push(tube(s.getSpacedPoints(48).slice(0, -1).map((p) => new Vector3(p.x, p.y, 0)), wire, true, 120));
    parts.push(tube([new Vector3(0, C - 0.018, 0), new Vector3(0, C - 0.002, 0)], wire * 0.8, false, 4));
  } else if (kind === 1) {
    // The dial.
    parts.push(loop(32, () => 0.022), new TorusGeometry(0.009, wire * 0.7, 8, 24).translate(0, C, 0));
    for (let i = 0; i < 8; i++)
      parts.push(new BoxGeometry(0.0032, 0.0075, 0.0032).translate(0, 0.0165, 0).rotateZ((i * TAU) / 8).translate(0, C, 0));
  } else if (kind === 2) {
    // The star.
    parts.push(loop(32, () => 0.024));
    const s = new Shape();
    const R = 0.0175;
    s.moveTo(0, R);
    s.quadraticCurveTo(0.003, 0.003, R, 0).quadraticCurveTo(0.003, -0.003, 0, -R);
    s.quadraticCurveTo(-0.003, -0.003, -R, 0).quadraticCurveTo(-0.003, 0.003, 0, R);
    const outline = s.getSpacedPoints(32).slice(0, -1);
    parts.push(plump(outline, 0.004).translate(0, C, 0));
  } else if (kind === 3) {
    // The wave of water below.
    parts.push(loop(48, (a) => 0.0195 + 0.0045 * cos(a * 3)));
  } else {
    // The room: a square on its point.
    parts.push(loop(4, () => 0.026).translate(0, 0, 0), new SphereGeometry(0.0062, 16, 10).translate(0, C, 0));
  }
  parts.push(
    lathe(
      [
        [0, -0.146], [0.0066, -0.142], [0.0066, -0.138], [0.0046, -0.135], [0.0048, -0.066], [0.0052, -0.06], [0.0076, -0.0565], [0.0052, -0.053], [0.0066, -0.05], [0.0088, -0.046], [0.0066, -0.0415], [0, -0.04],
      ],
      16,
    ),
  );
  const teeth: [number, number, number][] = [
    [0.03, 0.007, 0], [0.021, 0.007, 1], [0.03, 0.007, 2], [0.014, 0.004, 0.5], [0.014, 0.004, 1.5],
  ];
  for (const [w, h, i] of teeth) {
    const width = w - (kind % 3) * 0.003 * (i % 2);
    parts.push(new BoxGeometry(width, h, 0.0062, 1, 1, 1).translate(width / 2, -0.133 + i * 0.0105, 0));
  }
  return fuse(parts);
}
/** A flat outline with a rounded, pillowed face on both sides. */
function plump(outline: Vector2[], thick: number) {
  const position: number[] = [], index: number[] = [];
  const n = outline.length;
  const stations: [number, number][] = [[-1, 0], [-0.8, 0.6], [-0.3, 0.94], [0.3, 0.94], [0.8, 0.6], [1, 0]];
  stations.forEach(([z, s], j) => {
    for (let i = 0; i < n; i++) {
      position.push(outline[i].x * s, outline[i].y * s, z * thick);
      if (!j) continue;
      const a = j * n + i, b = j * n + ((i + 1) % n);
      index.push(a - n, a, b, a - n, b, b - n);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A sleeve: a flared tube hung on a curve from shoulder to wrist, remade each frame in place. */
const ALONG = 16, ROUND = 20;
class Sleeve {
  readonly outer = new BufferGeometry();
  readonly tangent = new Vector3();
  private readonly position = new Float32Array((ALONG + 1) * (ROUND + 1) * 3);
  private readonly normal = new Float32Array((ALONG + 1) * (ROUND + 1) * 3);
  private readonly side = new Vector3();
  private readonly up = new Vector3();
  private readonly lead = new Vector3(0, 0, 1);
  constructor() {
    const index: number[] = [];
    const uv = new Float32Array((ALONG + 1) * (ROUND + 1) * 3).fill(1);
    for (let j = 0; j < ALONG; j++)
      for (let i = 0; i < ROUND; i++) {
        const a = j * (ROUND + 1) + i, c = a + ROUND + 1;
        index.push(a, a + 1, c, a + 1, c + 1, c);
      }
    this.outer.setAttribute('position', new BufferAttribute(this.position, 3));
    this.outer.setAttribute('normal', new BufferAttribute(this.normal, 3));
    this.outer.setAttribute('color', new BufferAttribute(uv, 3));
    this.outer.setIndex(index);
  }
  hang(from: Vector3, elbow: Vector3, to: Vector3) {
    const { side, up, tangent, position, normal, lead } = this;
    let o = 0;
    for (let j = 0; j <= ALONG; j++) {
      const t = j / ALONG, s = 1 - t;
      const x = s * s * from.x + 2 * s * t * elbow.x + t * t * to.x;
      const y = s * s * from.y + 2 * s * t * elbow.y + t * t * to.y;
      const z = s * s * from.z + 2 * s * t * elbow.z + t * t * to.z;
      tangent.set(
        s * (elbow.x - from.x) + t * (to.x - elbow.x),
        s * (elbow.y - from.y) + t * (to.y - elbow.y),
        s * (elbow.z - from.z) + t * (to.z - elbow.z),
      ).normalize();
      side.crossVectors(lead, tangent).normalize();
      up.crossVectors(tangent, side);
      // Full at the shoulder, gathered at the elbow, then the bell of the cuff.
      const r = 0.05 - 0.011 * sin(PI * min(1, t * 1.3)) + 0.0045 * smooth(0.45, 1, t);
      const flare = 0.25 * smooth(0.4, 1, t);
      for (let i = 0; i <= ROUND; i++) {
        const a = (i / ROUND) * TAU, c = cos(a), n = sin(a);
        const nx = side.x * c + up.x * n, ny = side.y * c + up.y * n, nz = side.z * c + up.z * n;
        // Cloth hangs: the underside of the cuff falls a little lower.
        const hangs = 1 + flare * max(0, -ny) * 0.8 * (1 - smooth(0.8, 1, t));
        position[o] = x + nx * r * hangs;
        position[o + 1] = y + ny * r * hangs;
        position[o + 2] = z + nz * r * hangs;
        normal[o] = nx;
        normal[o + 1] = ny;
        normal[o + 2] = nz;
        o += 3;
      }
    }
    this.outer.getAttribute('position').needsUpdate = true;
    this.outer.getAttribute('normal').needsUpdate = true;
  }
}

// ── Light ──────────────────────────────────────────────────────────────────────────────────

/** Two round lights in the dark of the hood. Distances are metres on the glass. */
const eyeShader = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      tint: { value: new Color(TONE.light) },
      hot: { value: new Color(TONE.lightHot) },
      gaze: { value: new Vector2() },
      size: { value: 0.034 },
      upper: { value: new Vector2(1, 1) },
      lower: { value: new Vector2(1, 1) },
      slant: { value: 0 },
      smile: { value: 0 },
      level: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 at;
      void main() {
        at = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 at;
      uniform vec3 tint, hot;
      uniform vec2 gaze, upper, lower;
      uniform float size, slant, smile, level;
      void main() {
        vec2 p = at - vec2(0.0, 0.637) - gaze;
        float near = exp(-max(length(p - vec2(0.064, 0.0)) - size, 0.0) * 46.0) + exp(-max(length(p + vec2(0.064, 0.0)) - size, 0.0) * 46.0);
        float right = step(0.0, p.x);
        float open = mix(upper.x, upper.y, right);
        float under = mix(lower.x, lower.y, right);
        p.x = abs(p.x) - 0.064;
        float d = length(p) - size;
        // Lids: two soft edges that close on the disc. The slant tips the upper one inward.
        float lid = p.y - size * (2.0 * open - 1.0) - slant * p.x;
        float sill = -p.y - size * (2.0 * under - 1.0);
        d = max(d, max(lid, sill));
        // A smile keeps only the top of the disc, as a thick arc.
        float arc = max(length(p + vec2(0.0, size * 0.3)) - size * 1.08, size * 0.66 - length(p + vec2(0.0, size * 0.42)));
        arc = max(arc, -p.y - size * 0.25);
        d = mix(d, arc, smile);
        float aa = max(0.0006, fwidth(d) * 0.75);
        float core = 1.0 - smoothstep(-aa, aa, d);
        float haze = near * clamp(min(upper.x + upper.y, lower.x + lower.y) * 0.65 - 0.4, 0.15, 1.0);
        // A warmer rim and a hot heart that sits toward where it looks.
        float heart = exp(-dot(p - gaze * 0.35, p - gaze * 0.35) / (size * size * 0.5));
        vec3 light = mix(tint * 0.86, hot, 0.75 * heart * (1.0 - smile * 0.6));
        gl_FragColor = vec4(level * (light * core + tint * 0.17 * haze * (1.0 - 0.5 * smile)), 1.0);
        #include <colorspace_fragment>
      }`,
  });

export function lar(): Candidate {
  const root = new Group();
  const rig = new Group();
  const torso = new Group();
  root.add(rig);
  rig.add(torso);
  const nest = (parent: Object3D) => {
    const g = new Group();
    parent.add(g);
    return g;
  };

  const gold = new Color(TONE.light);
  const mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);

  // ── Finishes. All of them can be cut by the plane of the door, and glow where it cuts.
  const door = { into: { value: new Matrix4() }, plane: { value: -9 }, edge: { value: gold.clone() } };
  const dress = (m: MeshStandardMaterial, speckle = 0) => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uInto = door.into;
      shader.uniforms.uPlane = door.plane;
      shader.uniforms.uEdge = door.edge;
      shader.uniforms.uSpeckle = { value: speckle };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uInto;\nuniform float uPlane;\nvarying float vDoor;\nvarying vec3 vRest;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvRest = position;\nvDoor = (uInto * modelMatrix * vec4(transformed, 1.0)).z - uPlane;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uEdge; uniform float uSpeckle; varying float vDoor; varying vec3 vRest;
          float grain(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float fleck(vec3 p) {
            vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(grain(i), grain(i + vec3(1,0,0)), f.x), mix(grain(i + vec3(0,1,0)), grain(i + vec3(1,1,0)), f.x), f.y),
              mix(mix(grain(i + vec3(0,0,1)), grain(i + vec3(1,0,1)), f.x), mix(grain(i + vec3(0,1,1)), grain(i + vec3(1,1,1)), f.x), f.y), f.z);
          }`,
        )
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vDoor < 0.0) discard;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if (uSpeckle > 0.0) {
            float body = fleck(vRest * 26.0) - 0.5;
            float dots = smoothstep(0.8, 0.93, fleck(vRest * 330.0));
            diffuseColor.rgb *= 1.0 + uSpeckle * (0.2 * body - 0.2 * dots);
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uEdge * 1.6 * exp(-max(vDoor, 0.0) * 55.0);',
        );
    };
    return m;
  };
  // Terracotta for the cloak, pale bisque for the hands, black slip and brass for the border.
  const clay = dress(finish(TONE.travertine, 0.68, 0, TONE.light, 0), 1);
  clay.emissive.set(TONE.bronze);
  clay.color.lerp(new Color(TONE.felt), 0.7);
  const bisque = dress(finish(TONE.ceramic, 0.58, 0, TONE.light, 0), 0.8);
  bisque.color.lerp(new Color(TONE.travertine), 0.6);
  clay.vertexColors = bisque.vertexColors = true;
  const lining = dress(finish(TONE.felt, 0.82));
  const under = dress(finish(TONE.walnut, 0.85));
  lining.side = under.side = DoubleSide;
  const leather = dress(finish(TONE.walnut, 0.42, 0.08));
  leather.vertexColors = true;
  const gilt = dress(finish(TONE.gilt, 0.27, 0.8, TONE.brass, 0));
  const bronze = dress(finish(TONE.bronze, 0.38, 0.62));
  const glass = dress(finish(TONE.ink, 0.3, 0.4));
  glass.envMapIntensity = 0.5;
  const pattern = meander();
  const border = dress(new MeshStandardMaterial({ map: pattern.colour, roughnessMap: pattern.surface, metalnessMap: pattern.surface, metalness: 1, roughness: 1 }));

  // ── The cloak.
  const add = (parent: Object3D, g: BufferGeometry, m: MeshStandardMaterial | ShaderMaterial) => {
    const mesh = new Mesh(g, m);
    parent.add(mesh);
    return mesh;
  };
  const cloak = nest(torso);
  add(cloak, cloth(26, PLEATS * 18, 0, 1, 0), clay);
  add(cloak, cloth(12, PLEATS * 10, 0, 0.96, 0.011, true), lining);
  const BAND: [number, number] = [0.085, 0.215];
  add(cloak, cloth(4, PLEATS * 18, BAND[0], BAND[1], -0.0013, false, 13), border);
  // An inner tunic, so the parting shows depth and not a void.
  add(
    cloak,
    lathe([[0.2, 0.108], [0.196, 0.17], [0.178, 0.26], [0.16, 0.36], [0.12, 0.44]]).scale(1, 1, 0.92),
    under,
  );
  const edges: BufferGeometry[] = [];
  const across = (v: number, inset: number, n: number, u0 = 0, u1 = 1) =>
    Array.from({ length: n + 1 }, (_, i) => drape(lerp(u0, u1, i / n), v, inset, new Vector3()));
  // One brass bead runs down one front edge, round the hem and up the other.
  const front = (u: number) => Array.from({ length: 19 }, (_, i) => drape(u, (i + 1) / 20, 0.005, new Vector3()));
  edges.push(tube([...front(0).reverse(), ...across(0, 0.005, PLEATS * 12), ...front(1)], 0.0068, false, PLEATS * 26, 8));
  for (const v of BAND) edges.push(tube(across(v, -0.001, PLEATS * 12), 0.0026, false, PLEATS * 24, 6));
  add(cloak, fuse(edges), gilt);

  // ── The hood.
  const bones = JOINTS.map((p, i) => {
    const bone = new Bone();
    const q = i ? JOINTS[i - 1] : [0, 0, 0];
    bone.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    return bone;
  });
  bones.forEach((bone, i) => i && bones[i - 1].add(bone));
  const cowl = nest(torso);
  cowl.add(bones[0]);
  const [, head, scroll] = bones;
  root.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);
  const wear = (g: BufferGeometry, m: MeshStandardMaterial) => {
    const mesh = new SkinnedMesh(skin(g), m);
    mesh.frustumCulled = false;
    cowl.add(mesh);
    mesh.bind(skeleton, new Matrix4());
    return mesh;
  };
  wear(sculpt(hoodField, [-0.262, 0.43, -0.262], [0.262, 1.07, 0.262], 0.0076, 0.62), bisque);
  const trims: BufferGeometry[] = [];
  const back = new Vector3(0, 0, -1);
  const ringed = (out: number, radius: number) =>
    tube(
      archLine(out, 90).map((p) => meet(hoodField, new Vector3(p.x, p.y, 0.32), back, -radius * 0.25)),
      radius,
      true,
      220,
    );
  trims.push(ringed(0.021, 0.0046));
  // The hem of the mantle.
  trims.push(
    tube(
      Array.from({ length: 108 }, (_, i) => {
        const a = (i / 108) * TAU;
        const y = HEM - 0.014 * cos(a) + 0.0035 * cos(a * 9) + 0.008;
        return meet(hoodField, new Vector3(0.4 * sin(a), y, 0.4 * cos(a)), new Vector3(-sin(a), 0, -cos(a)), -0.0005);
      }),
      0.0044,
      true,
      320,
    ),
  );
  // One brass line climbs from the crown of the arch and winds into the volute.
  const line: Vector3[] = [];
  const crown = ARCH.spring + ARCH.half + 0.034;
  const down = new Vector3(0, -1, 0);
  for (let i = 0; i < 7; i++) {
    const k = i / 6;
    line.push(meet(hoodField, new Vector3(0.024 * k * k, crown + 0.12, lerp(lip(0, crown) - 0.03, 0.05, k)), down, 0.0012));
  }
  for (let i = 2; i < PEAK.length - 1; i++) {
    const [x, y] = PEAK[i][0];
    line.push(meet(hoodField, new Vector3(x, y, 0.3), back, 0));
  }
  trims.push(tube(line, 0.0036, false, 200, 6));
  // The eye of the volute: a brass boss, front and back.
  for (const way of [1, -1])
    trims.push(
      lathe([[0.0235, -0.03], [0.0235, 0.017], [0.022, 0.0205], [0.0185, 0.0215], [0.0165, 0.02], [0.0135, 0.0225], [0.0075, 0.0255], [0, 0.0265]], 32)
        .rotateX((way * PI) / 2)
        .translate(EYE[0], EYE[1], EYE[2] + (way < 0 ? -0.003 : 0)),
    );
  wear(fuse(trims), gilt);

  // ── The dark inside, and the face.
  const face = nest(head);
  face.position.set(-JOINTS[1][0], -JOINTS[1][1], -JOINTS[1][2]);
  const outline = archLine(0.006, 96);
  const bowl = (zAt: (k: number, x: number, y: number) => number, rings: number) => {
    const position: number[] = [], index: number[] = [];
    const n = outline.length;
    for (let j = 0; j <= rings; j++) {
      const k = 1 - j / rings;
      for (let i = 0; i < n; i++) {
        const x = outline[i].x * k, y = 0.655 + (outline[i].y - 0.655) * k;
        position.push(x, y, zAt(k, x, y));
        if (!j) continue;
        const a = j * n + i, b = j * n + ((i + 1) % n);
        index.push(a - n, a, b - n, b - n, a, b);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const normal = g.getAttribute('normal');
    for (let i = 0; i < n; i++) normal.setXYZ(rings * n + i, 0, 0, 1);
    return g;
  };
  const pane = bowl((k) => 0.082 + 0.036 * Math.sqrt(1 - 0.92 * k * k), 18);
  add(face, pane, glass);
  const eyes = eyeShader();
  const lights = add(face, pane, eyes);
  lights.position.z = 0.0012;
  lights.renderOrder = 2;

  // ── The keyhole at its throat.
  const brooch = nest(cowl);
  const seat = meet(hoodField, new Vector3(0, 0.496, 0.4), back, 0);
  add(brooch, lathe([[0.03, -0.01], [0.033, -0.002], [0.031, 0.003], [0.025, 0.004], [0.021, 0.008], [0, 0.009]], 40).rotateX(PI / 2), bronze);
  add(
    brooch,
    fuse([new TorusGeometry(0.029, 0.0034, 8, 48).translate(0, 0, 0.004), new TorusGeometry(0.0215, 0.0016, 6, 40).translate(0, 0, 0.0085)]),
    gilt,
  );
  const holeShape = new Shape();
  holeShape.absarc(0, 0.0055, 0.0072, -PI * 0.28, PI * 1.28, false);
  holeShape.lineTo(-0.0068, -0.0135);
  holeShape.lineTo(0.0068, -0.0135);
  holeShape.closePath();
  const lit = () => {
    const m = new ShaderMaterial({
      uniforms: {
        tint: { value: gold.clone() },
        hot: { value: new Color(TONE.lightHot) },
        level: { value: 1 },
        uInto: door.into,
        uPlane: door.plane,
      },
      vertexShader: /* glsl */ `
        uniform mat4 uInto; uniform float uPlane;
        varying vec3 vNormal; varying vec3 vView; varying float vDoor;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vView = normalize(-p.xyz);
          vDoor = (uInto * modelMatrix * vec4(position, 1.0)).z - uPlane;
          gl_Position = projectionMatrix * p;
        }`,
      // Solid light: hot where it faces you and a deep gold at its edge, so it holds on pale clay.
      fragmentShader: /* glsl */ `
        uniform vec3 tint, hot; uniform float level;
        varying vec3 vNormal; varying vec3 vView; varying float vDoor;
        void main() {
          if (vDoor < 0.0) discard;
          float facing = clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
          vec3 edge = tint * tint * vec3(0.72, 0.5, 0.42);
          vec3 c = mix(edge, mix(tint, hot, 0.55 * facing), smoothstep(0.12, 0.8, facing));
          gl_FragColor = vec4(c * level, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    return m;
  };
  const wards = lit();
  add(brooch, plump(holeShape.getSpacedPoints(48).slice(0, -1).reverse(), 0.004).translate(0, 0, 0.0085), wards);

  // A big head on a small bell: bound at full size, worn a little larger and lower.
  rig.scale.setScalar(0.95);
  cowl.scale.setScalar(1.13);
  cowl.position.y = -0.117;

  // ── Boots.
  const bootShape = sculpt(bootField, [-0.055, -0.008, -0.06], [0.055, 0.13, 0.112], 0.0044, 0.4);
  const welt = tube(
    Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * TAU;
      return meet(bootField, new Vector3(0.12 * sin(a), 0.0125, 0.03 + 0.14 * cos(a)), new Vector3(-sin(a), 0, -cos(a)), 0.0004);
    }),
    0.0042,
    true,
    120,
  );
  const cuffs = new TorusGeometry(0.034, 0.0042, 8, 32).rotateX(PI / 2).translate(0, 0.117, -0.01);
  const weltAndCuff = fuse([welt, cuffs]);
  const feet = [-1, 1].map((side) => {
    const foot = nest(rig);
    add(foot, bootShape, leather);
    add(foot, weltAndCuff, gilt);
    add(foot, lathe([[0.029, 0.1], [0.027, 0.2], [0.03, 0.27]], 20).translate(0, 0, -0.01), under);
    return { foot, side };
  });

  // ── Arms.
  const openHand = hand(0.105), grip = hand(0.72);
  const cuffShape = fuse([
    lathe([[0.0465, -0.012], [0.0535, -0.009], [0.0555, -0.003], [0.0555, 0.004], [0.0525, 0.009], [0.0465, 0.01]], 36),
  ]);
  const cuffDark = lathe([[0.052, 0.004], [0.043, -0.004], [0.026, -0.01], [0, -0.012]], 28);
  const arms = [1, -1].map((side) => {
    const sleeve = new Sleeve();
    const cloth = add(torso, sleeve.outer, clay);
    cloth.frustumCulled = false;
    const cuff = nest(torso);
    add(cuff, cuffShape, gilt);
    add(cuff, cuffDark, lining);
    const wrist = nest(torso);
    const open = add(wrist, openHand, bisque);
    const shut = add(wrist, grip, bisque);
    // The left hand is the mirror of the right, so its thumb is on the inside too.
    for (const m of [open, shut]) m.scale.set(-side, 1, 1);
    const at = [0, 1, 2].map(() => new Spring(0, 230, 22));
    return {
      side,
      sleeve,
      cuff,
      wrist,
      open,
      shut,
      at,
      shoulder: new Vector3(side * 0.128, 0.385, 0.03),
      elbow: new Vector3(),
      hand: new Vector3(),
      fingers: new Vector3(),
      palm: new Vector3(),
      thumb: new Vector3(),
      hold: new Vector3(),
    };
  });
  const [bearer, free] = arms;

  // ── The ring and its keys.
  const RING = 0.057;
  const hoop = nest(torso);
  add(
    hoop,
    fuse([
      new TorusGeometry(RING, 0.0048, 10, 64),
      new SphereGeometry(0.0078, 16, 12).translate(RING, 0, 0),
      new SphereGeometry(0.0078, 16, 12).translate(-RING, 0, 0),
    ]),
    gilt,
  );
  const CHOSEN = 2;
  const keys = [0, 1, 2, 3, 4].map((i) => {
    const material = lit();
    const mesh = add(torso, key(i), material);
    return { i, mesh, material, turn: new Follow(0, 0.07), swing: new Spring(0, 85 + 13 * i, 3.4 + 0.3 * i), flare: new Follow(0, 0.06) };
  });
  const chosen = keys[CHOSEN];

  // ── Halos, the pool on the floor and the door.
  const ringGlow = glow(TONE.light, 0.42, 0.3);
  const keyGlow = glow(TONE.light, 0.34, 0);
  const eyeGlow = glow(TONE.light, 0.46, 0.1);
  eyeGlow.position.set(0, 0.64, 0.17);
  face.add(eyeGlow);
  torso.add(ringGlow, keyGlow);
  const pool = new Mesh(
    new PlaneGeometry(1.2, 1.2),
    new MeshBasicMaterial({ map: glowTexture(), color: TONE.light, blending: AdditiveBlending, depthWrite: false, transparent: true }),
  );
  pool.rotation.x = -PI / 2;
  pool.position.y = 0.008;
  root.add(pool);
  const burst = new Mesh(
    new PlaneGeometry(0.62, 0.62),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      side: DoubleSide,
      uniforms: { tint: { value: mint.clone() }, turn: { value: 0 }, grow: { value: 0 }, level: { value: 0 } },
      vertexShader: 'varying vec2 at; void main() { at = position.xy / 0.31; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // The lock it turns: a ring of wards that opens as the key goes round.
      fragmentShader: /* glsl */ `
        varying vec2 at; uniform vec3 tint; uniform float turn, grow, level;
        void main() {
          float r = length(at), a = atan(at.x, at.y);
          float ring = exp(-pow((r - mix(0.34, 0.86, grow)) / 0.022, 2.0));
          float dial = exp(-pow((r - mix(0.27, 0.7, grow)) / 0.045, 2.0)) * smoothstep(0.55, 0.75, cos((a - turn) * 8.0));
          float light = (ring + dial) * level;
          gl_FragColor = vec4(tint * light, light * 0.55);
          #include <colorspace_fragment>
        }`,
    }),
  );
  burst.renderOrder = 4;
  torso.add(burst);
  const DOOR = -0.345;
  const gate = new Mesh(
    new PlaneGeometry(0.9, 1.3).translate(0, 0.65, 0),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      side: DoubleSide,
      uniforms: { tint: { value: gold.clone() }, hot: { value: new Color(TONE.lightHot) }, wide: { value: 0 }, tall: { value: 0 }, level: { value: 0 } },
      vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 at; uniform vec3 tint, hot; uniform float wide, tall, level;
        void main() {
          float half_ = max(0.33 * wide, 0.002);
          float spring = max(1.09 * tall - half_, 0.0);
          vec2 p = vec2(abs(at.x), at.y);
          float d = p.y > spring ? length(p - vec2(0.0, spring)) - half_ : p.x - half_;
          float line = exp(-abs(d) / 0.0042);
          float second = exp(-abs(d - 0.026) / 0.0026) * 0.5 * wide;
          float halo = exp(-abs(d) / 0.026) * 0.28 * smoothstep(0.45, 0.4, p.x);
          float inside = smoothstep(0.004, -0.004, d);
          float veil = inside * (0.16 + 0.5 * exp(d / 0.07) + 0.16 * exp(-at.y / 0.25));
          float foot = smoothstep(0.0, 0.012, at.y);
          vec3 c = mix(tint, hot, line * 0.8) * (line * 1.2 + second + halo + veil) * foot * level;
          gl_FragColor = vec4(c, clamp(line + second + veil * 0.75, 0.0, 1.0) * level * foot * 0.9);
          #include <colorspace_fragment>
        }`,
    }),
  );
  gate.position.z = DOOR;
  gate.renderOrder = -1;
  root.add(gate);

  // ── Acting ───────────────────────────────────────────────────────────────────────────────
  const yaw = new Follow(0, 0.1), pitch = new Follow(0, 0.1), roll = new Spring(0, 110, 13);
  const nod = new Spring(0, 130, 14);
  const turnBody = new Follow(0, 0.16);
  const hop = new Spring(0, 210, 15);
  const squash = new Spring(0, 190, 13);
  const perk = new Spring(0, 95, 8), sway = new Spring(0, 70, 6), trail = new Spring(0, 60, 6.5);
  const ringX = new Spring(0, 70, 4.6), ringZ = new Spring(0, 70, 4.6);
  const held = new Follow(0, 0.032);
  const speed = new Follow(0, 0.09);
  const eyeSize = new Spring(0.034, 190, 17);
  const opened = [new Follow(1, 0.045), new Follow(1, 0.045)];
  const lowered = [new Follow(1, 0.05), new Follow(1, 0.05)];
  const tint = new Color(), keyTint = new Color();
  const inverse = new Matrix4();
  const basis = new Matrix4();
  const UP = new Vector3(0, 1, 0);
  const CURL = new Vector3(0, 0, 1);
  const SIDE = new Vector3(1, 0, 0);
  const q = new Quaternion(), qa = new Quaternion(), qb = new Quaternion();
  const v = new Vector3(), va = new Vector3(), vb = new Vector3(), vs = new Vector3();
  const Zed = new Vector3(0, 0, 1);
  const rest = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.3);
  let since = 9;
  let last: Mood = 'idle';
  let steps = 0;
  let lastZ = 0;

  const lids: readonly [Seven, Seven] = [[1.03, 1.06, 0.5, 1.03, 0.92, 1, 0.45], [1.03, 1.06, 0.74, 1.03, 0.92, 1, 0.45]];
  const sizes: Seven = [0.0335, 0.0385, 0.034, 0.0345, 0.0405, 0.037, 0.03];
  const lowerLids: Seven = [1.03, 1.05, 0.76, 1.03, 1.05, 1, 0.66];
  const slants: Seven = [0, -0.12, 0.03, 0, -0.5, 0, -0.3];
  const POSE = {
    // The hand that bears the ring, then the free hand. x is out from the body.
    bearer: {
      x: [0.185, 0.225, 0.085, 0.25, 0.21, 0.3, 0.135],
      y: [0.335, 0.35, 0.4, 0.375, 0.325, 0.52, 0.245],
      z: [0.225, 0.2, 0.285, 0.2, 0.2, 0.13, 0.25],
      fingers: [[-0.35, -0.4, 0.8, 0.1, -0.35, 0.35, -0.5], [-0.25, -0.35, 0.25, 0.25, -0.3, 0.85, -0.35], [0.85, 0.8, 0.55, 0.9, 0.85, 0.35, 0.75]],
      palm: [[-0.7, -0.7, -0.5, -0.6, -0.7, -0.5, -0.4], [-0.55, -0.55, -0.1, -0.35, -0.55, 0.1, -0.9], [-0.35, -0.3, 0.75, 0.3, -0.3, 0.85, -0.2]],
    },
    free: {
      x: [0.095, 0.288, -0.012, 0.336, 0.185, 0.29, 0.135],
      y: [0.32, 0.575, 0.345, 0.492, 0.8, 0.62, 0.245],
      z: [0.262, 0.16, 0.33, 0.23, 0.13, 0.17, 0.27],
      fingers: [[-0.8, -0.22, -0.35, 0.86, 0.05, 0.3, -0.5], [0.05, 0.97, 0.55, 0.29, 0.95, 0.93, -0.4], [0.5, 0.1, 0.55, 0.45, 0.25, 0.2, 0.7]],
      palm: [[-0.3, -0.62, -0.5, -0.35, -0.2, -0.3, -0.4], [-0.1, -0.05, -0.3, 0.93, -0.2, -0.1, -0.9], [-0.95, 0.75, -0.6, 0.44, 0.97, 0.95, -0.2]],
    },
  } as unknown as Record<'bearer' | 'free', { x: Seven; y: Seven; z: Seven; fingers: [Seven, Seven, Seven]; palm: [Seven, Seven, Seven] }>;

  return {
    root,
    update(f) {
      const w = f.weight;
      const still = f.reduced;
      const dt = still ? 0 : f.dt;
      const t = still ? 0 : f.time;
      const live = still ? 0 : 1;
      const awake = 1 - w.unbound;
      const ask = w['needs-you'], yes = w.approved, think = w.thinking, hear = w.listening, off = w.unbound;
      const voice = still ? 0.4 * w.speaking : f.voice * w.speaking;
      if (f.mood !== last) {
        last = f.mood;
        since = 0;
      }
      since = still ? 9 : since + f.dt;

      // ── Coming and going, through the door.
      const p = clamp(f.presence, 0, 1);
      const through = smooth(0.16, 0.8, p);
      rig.visible = p > 0.12;
      const homeZ = lerp(-0.76, 0, through);
      door.plane.value = p < 0.999 ? DOOR : -9;
      door.into.value.copy(inverse.copy(root.matrixWorld).invert());
      const gateU = gate.material.uniforms;
      const shutting = 1 - smooth(0.84, 1, p);
      gate.visible = p > 0 && p < 0.999;
      gateU.tall.value = smooth(0, 0.16, p) * (0.4 + 0.6 * shutting);
      gateU.wide.value = smooth(0.1, 0.34, p) * shutting;
      gateU.level.value = min(1, shutting * 1.6) * smooth(0, 0.06, p);

      // ── Hurrying: quick small steps under the cloak.
      const pace = dt > 0 ? hypot(f.travel.x, f.travel.z) + abs(homeZ - lastZ) / dt : 0;
      lastZ = homeZ;
      const go = speed.to(min(1, pace * 1.9), dt) * live * awake;
      steps += dt * (4 + 11 * min(1.4, pace));
      const step = sin(steps) * go, lift = abs(cos(steps)) * go;

      // Tiptoe and bounce while it waits; two hops when you approve.
      const beatT = (t * 1.55) % 1;
      const bounce = live * ask * max(0, sin(PI * min(1, beatT * 1.7)));
      const cheer = yes * live * (since > 0.42 ? abs(sin((since - 0.42) * 7.2)) * exp(-(since - 0.42) * 1.5) : 0);
      const start = f.beat * live;
      hop.to(0.05 * ask + 0.026 * bounce + 0.15 * cheer + 0.022 * start * (hear + w.speaking) + 0.01 * voice, dt);
      const breath = live * awake * sin(t * 1.9);
      const air = max(0, hop.value) + 0.02 * lift;
      const crouch = live * yes * exp(-(((since - 0.33) / 0.14) ** 2));
      squash.to(clamp(hop.velocity * 0.055, -0.12, 0.12) + 0.05 * ask - 0.035 * f.beat * live * think, dt);
      const tall = 1 + squash.value + 0.006 * breath - 0.03 * off - 0.055 * crouch;

      const lookX = yaw.to(f.look.yaw * awake, dt), lookY = pitch.to(f.look.pitch * awake, dt);
      // Its own small glances when nobody is asking for its attention.
      const wander = live * w.idle * (1 - go) * max(0, 1 - 3 * abs(f.look.yaw));
      const glance = wander * (smooth(0.62, 0.7, (t / 5.2) % 1) - smooth(0.9, 0.97, (t / 5.2) % 1)) * (sin(Math.floor(t / 5.2) * 2.4) > 0 ? 1 : -1);

      rig.position.set(0, 0, homeZ - 0.17 * off);
      rig.rotation.y = turnBody.to(0.3 * f.look.yaw * awake + clamp(f.travel.x, -1, 1) * 0.75 - 0.05 * ask, dt);
      torso.position.set(0, air + 0.021 * go - 0.016 * off, 0.02 * ask - 0.02 * off);
      torso.scale.set(1 / Math.sqrt(tall) + 0.05 * off, tall, 1 / Math.sqrt(tall) + 0.045 * off);
      torso.rotation.set(
        0.1 * go + 0.05 * hear - 0.055 * ask + 0.035 * think - 0.05 * yes + 0.05 * off,
        0.05 * step,
        0.115 * step + 0.03 * w.speaking * sin(t * 2.6) * live + 0.05 * ask - 0.03 * hear,
      );

      // ── Boots: alternate steps, tiptoe, or legs out in front when it sits.
      for (const { foot, side } of feet) {
        const mine = go * max(0, sin(steps) * side);
        const toes = ask + 0.6 * cheer;
        foot.position.set(
          side * (0.068 + 0.02 * off),
          0.034 * mine + 0.045 * off + (yes * air + 0.4 * bounce * 0.05) + 0.039 * toes,
          0.045 + 0.05 * go * cos(steps) * side + 0.3 * off - 0.02 * toes,
        );
        foot.rotation.set(0.5 * toes - 1.12 * off - 0.35 * mine, side * (0.2 + 0.12 * off), 0);
      }

      // ── Head. A tilt for listening is most of the character.
      roll.to(0.3 * hear - 0.1 * think - 0.13 * ask - 0.075 * step + 0.05 * w.speaking * sin(t * 3.1) * live + 0.075 * glance, dt);
      nod.to(
        -0.15 * w.idle - 0.15 * hear + 0.16 * think - 0.08 * w.speaking - 0.2 * ask - 0.17 * yes + 0.33 * off + 0.07 * voice +
          0.1 * go + lookY * 0.8 - 0.06 * start,
        dt,
      );
      head.rotation.set(nod.value, lookX * 0.72 + 0.12 * think - 0.1 * hear + 0.28 * glance, roll.value, 'YXZ');
      head.position.y = JOINTS[1][1] - JOINTS[0][1] + 0.006 * breath + 0.012 * hear + 0.02 * ask - 0.024 * off + 0.008 * start;
      head.position.z = JOINTS[1][2] - JOINTS[0][2] + 0.02 * hear + 0.012 * ask + 0.012 * off;

      // The keyhole rides on the cloth between the shoulders and the head.
      const share = nape(seat.y) * 0.9;
      head.updateMatrix();
      v.copy(seat).sub(vs.fromArray(JOINTS[1])).applyMatrix4(head.matrix).add(va.fromArray(JOINTS[0]));
      brooch.position.copy(seat).lerp(v, share);
      brooch.quaternion.copy(rest).slerp(q.copy(head.quaternion).multiply(rest), share);

      // ── The fold of the hood: down is more curl, up is less.
      const curl = perk.to(-0.12 * hear + 0.16 * think - 0.05 * w.speaking - 0.12 * voice - 0.3 * ask - 0.24 * yes + 0.34 * off - 0.2 * start - 0.1 * go, dt);
      const flop = sway.to(0.3 * off + 0.1 * think - 0.12 * ask - 0.2 * go + 0.03 * live * sin(t * 1.3) * awake, dt);
      const lean = trail.to(-hop.velocity * 0.12 + 0.12 * step + 0.3 * clamp(f.travel.x, -1, 1) + 0.12 * hear + 0.08 * glance, dt);
      scroll.quaternion.setFromAxisAngle(SIDE, flop * 1.25).multiply(q.setFromAxisAngle(CURL, curl * 1.15 + lean));
      const stretch = 1 + 0.1 * ask + 0.05 * yes + 0.5 * squash.value - 0.06 * off;
      scroll.scale.set(1 / Math.sqrt(stretch), stretch, 1);

      // ── Eyes.
      const cycle = (t + 1.7) % 4.6;
      const blink = live * max(exp(-((cycle - 1.2) ** 2) / 0.0035), exp(-((cycle - 1.52) ** 2) / 0.003) * 0.9, exp(-((cycle - 3.9) ** 2) / 0.0035), 0.9 * exp(-((since - 0.09) ** 2) / 0.002));
      const u = eyes.uniforms;
      const scan = live * think * sin(t * 2.1);
      u.size.value = eyeSize.to(per(w, sizes) + 0.0035 * start, dt);
      for (let i = 0; i < 2; i++) {
        opened[i].to((per(w, lids[i]) - 0.1 * voice) * (1 - blink) + 0.5 * blink, dt);
        lowered[i].to((per(w, lowerLids) - 0.12 * voice) * (1 - blink) + 0.56 * blink, dt);
      }
      u.upper.value.set(opened[0].value, opened[1].value);
      u.lower.value.set(lowered[0].value, lowered[1].value);
      u.slant.value = per(w, slants);
      u.smile.value = yes;
      u.gaze.value.set(
        0.026 * lookX + 0.012 * think + 0.006 * scan + 0.016 * glance,
        -0.03 * lookY - 0.024 * think + 0.006 * hear + 0.012 * ask + 0.004 * yes,
      );
      const arrived = smooth(0.4, 0.62, p);
      tint.copy(gold).lerp(amber, 0.4 * ask).lerp(mint, yes);
      u.tint.value.copy(tint);
      u.level.value = arrived * (1.12 * awake + 0.035 * off + 0.12 * start);

      // ── Hands.
      const said = t * 5.2;
      for (const arm of arms) {
        const pose = arm === bearer ? POSE.bearer : POSE.free;
        const s = arm.side;
        let x = per(w, pose.x), y = per(w, pose.y), z = per(w, pose.z);
        if (arm === bearer) {
          y += w.speaking * live * (0.03 * sin(said * 0.6) + 0.05 * voice) + 0.012 * think * sin(t * 3.2) * live;
          x += 0.012 * w.speaking * live * sin(said * 0.8);
          y += 0.03 * yes * cheer;
          // The habit of the job: a small shake of the ring, to hear that they are all there.
          const check = live * w.idle * exp(-(((t % 6.5) - 4.4) ** 2) / 0.09);
          y += check * (0.05 + 0.014 * sin(t * 26));
        } else {
          y += w.speaking * live * (0.031 * sin(said) + 0.069 * voice);
          x += w.speaking * live * 0.023 * cos(said * 0.5);
          z += w.speaking * live * 0.024 * sin(said * 0.5 + 1);
          y += 0.016 * hear * live * sin(t * 2.4);
          // Thinking: it flicks at each key as it passes.
          const flick = live * think * max(0, sin((t * 1.9 % 1) * PI * 2.4));
          x += 0.06 * flick;
          y -= 0.02 * flick;
          // Waiting on you: it plucks the right key off the ring before it holds it up.
          const pluck = live * ask * (1 - smooth(0.1, 0.22, since));
          // The key travels around the cheek on the way up.
          x += live * ask * 0.16 * exp(-(((since - 0.245) / 0.114) ** 2));
          x = lerp(x, -0.13, pluck);
          y = lerp(y, 0.27, pluck);
          z = lerp(z, 0.3, pluck);
          // Approved: first the key goes into the lock in front of it, and turns.
          const lock = live * yes * (1 - smooth(0.5, 0.72, since));
          x = lerp(x, 0.155, lock);
          y = lerp(y, 0.325, lock);
          z = lerp(z, 0.31, lock);
        }
        y += 0.012 * go * sin(steps * 2);
        z += 0.03 * go * cos(steps) * s;
        arm.hand.set(arm.at[0].to(x * s, dt), arm.at[1].to(y, dt), arm.at[2].to(z, dt));
        arm.fingers.set(per(w, pose.fingers[0]) * s, per(w, pose.fingers[1]), per(w, pose.fingers[2]));
        if (arm === free) {
          arm.fingers.x += 0.25 * s * w.speaking * live * sin(said * 0.9);
          arm.fingers.z += 0.3 * w.speaking * voice;
        }
        arm.fingers.normalize();
        arm.palm.set(per(w, pose.palm[0]) * s, per(w, pose.palm[1]), per(w, pose.palm[2]));
        arm.thumb.crossVectors(arm.fingers, arm.palm).normalize();
        arm.palm.crossVectors(arm.thumb, arm.fingers);
        basis.makeBasis(arm.thumb, arm.fingers, arm.palm);
        arm.wrist.quaternion.setFromRotationMatrix(basis);
        arm.wrist.position.copy(arm.hand);
        // The elbow hangs out and down from the line between them.
        arm.elbow.addVectors(arm.shoulder, arm.hand).multiplyScalar(0.5);
        arm.elbow.x += s * lerp(0.075, 0.05, ask);
        arm.elbow.y -= 0.045 * (1 - ask * (arm === free ? 0.8 : 0));
        arm.elbow.z -= 0.02;
        arm.sleeve.hang(arm.shoulder, arm.elbow, arm.hand);
        arm.cuff.position.copy(arm.hand);
        arm.cuff.quaternion.setFromUnitVectors(UP, arm.sleeve.tangent);
        const fist = arm === bearer ? 1 - off : ask + yes;
        arm.shut.visible = fist > 0.5;
        arm.open.visible = !arm.shut.visible;
        arm.hold.copy(arm.hand).addScaledVector(arm.fingers, 0.047).addScaledVector(arm.palm, 0.02);
      }

      // ── The ring hangs from its hand, and swings with it.
      ringZ.to(clamp(-bearer.at[0].velocity * 0.32 + 0.22 * step + 0.12 * live * w.speaking * sin(said * 0.7), -0.9, 0.9), dt);
      ringX.to(clamp(bearer.at[2].velocity * 0.3 + 0.05 * live * sin(t * 1.7), -0.8, 0.8), dt);
      const face0 = 0.35 * (1 - think) * (1 - off);
      hoop.quaternion.setFromAxisAngle(UP, face0).multiply(q.setFromAxisAngle(Zed, ringZ.value)).multiply(qa.setFromAxisAngle(v.set(1, 0, 0), ringX.value));
      hoop.position.copy(bearer.hold).add(v.set(0, -RING, 0).applyQuaternion(hoop.quaternion));
      // Asleep: laid flat on the floor beside it.
      if (off > 0) {
        qb.setFromAxisAngle(v.set(1, 0, 0), -PI / 2 + 0.06).premultiply(qa.setFromAxisAngle(UP, 0.5));
        hoop.quaternion.slerp(qb, off);
        hoop.position.lerp(v.set(0.28, 0.048 + 0.16 * (1 - off) - torso.position.y, 0.14), off);
      }

      // Each key hangs at its own place on the ring and has its own swing.
      const count = keys.length;
      const riffle = live * t * 1.9;
      const turning = held.to(since < 0.13 && live && f.mood === 'needs-you' ? 0 : smooth(0, 0.72, ask + yes), dt);
      keyTint.copy(gold).lerp(amber, ask).lerp(mint, yes);
      for (const k of keys) {
        const rank = k.i - 2;
        // Thinking: they go over the top of the pile one at a time, like pages.
        const place = (((k.i - riffle) % count) + count) % count;
        const page = place < 1 ? smooth(0.1, 0.9, place) : 1;
        const leaf = lerp(-0.95, 0.95 - 0.36 * (place - 1) * 0.9, page);
        const at = k.turn.to(lerp(rank * 0.4, place < 1 ? leaf : 0.62 - 0.42 * (place - 1), think * live) * (1 - off) + rank * 0.42 * off, still ? 0 : dt);
        const lively = k.swing.to(clamp(-ringZ.velocity * 0.11 - bearer.at[1].velocity * 0.12 * (rank || 0.6) + 0.16 * voice * sin(said * 1.7 + k.i), -1, 1), dt);
        const isUp = k.flare.to(place < 1 && live ? think : 0, dt);
        // On the hoop: out along the ring, then turned to hang.
        va.set(RING * sin(at), -RING * cos(at), 0.004 * rank);
        qa.setFromAxisAngle(Zed, at * (0.55 + 0.45 * off + 0.3 * think) + lively * 0.6 * (1 - off));
        qb.setFromAxisAngle(UP, (0.35 * rank + 0.3) * (1 - off) * (1 - 0.7 * think));
        qa.multiply(qb);
        va.applyQuaternion(hoop.quaternion).add(hoop.position);
        qa.premultiply(hoop.quaternion);
        let size = 1 + 0.16 * isUp;
        if (k === chosen && turning > 0.001) {
          // In its hand: bow in the fist and the bit held up. In the lock: pointing at you.
          const lock = live * yes * (1 - smooth(0.5, 0.72, since));
          const twist = live * yes * smooth(0.24, 0.46, since) * (PI / 2);
          qb.setFromAxisAngle(Zed, PI - 0.1 * ask + 0.16 * sin(t * 6.4) * ask * live - 0.25 * yes * (1 - lock));
          q.setFromAxisAngle(v.set(1, 0, 0), -1.05 * lock);
          qb.premultiply(q).multiply(q.setFromAxisAngle(UP, 0.35 + twist * 2 + 0.25 * ask));
          size = lerp(1, 1.42, turning);
          vb.set(0, 0.02 * size, 0).applyQuaternion(qb).add(free.hold);
          va.lerp(vb, turning);
          qa.slerp(qb, turning);
        }
        k.mesh.position.copy(va);
        k.mesh.quaternion.copy(qa);
        k.mesh.scale.setScalar(size);
        const special = k === chosen ? turning : 0;
        k.material.uniforms.tint.value.copy(gold).lerp(keyTint, special);
        k.material.uniforms.level.value = (0.32 + 0.68 * awake) * (0.94 + 0.3 * isUp + 0.12 * voice + special * (0.12 + 0.18 * bounce));
      }

      // ── Light.
      const shine = (0.12 + 0.88 * awake) * arrived;
      ringGlow.position.copy(hoop.position).add(v.set(0, -0.09, 0.03));
      ringGlow.material.opacity = shine * (0.16 + 0.34 * f.night + 0.14 * voice + 0.1 * think);
      keyGlow.position.copy(chosen.mesh.position).add(vs.set(0, -0.09, 0).applyQuaternion(chosen.mesh.quaternion));
      keyGlow.material.color.copy(keyTint);
      keyGlow.material.opacity = turning * (0.42 + 0.3 * f.night + 0.3 * bounce);
      keyGlow.scale.setScalar(0.36 + 0.1 * bounce + 0.12 * cheer);
      eyeGlow.material.color.copy(tint);
      eyeGlow.material.opacity = shine * (0.05 + 0.2 * f.night) * awake;
      wards.uniforms.tint.value.copy(gold).lerp(mint, yes);
      wards.uniforms.level.value = 0.3 + (0.55 + 0.35 * voice + 0.3 * yes) * awake;
      const lockU = burst.material.uniforms;
      const age = since;
      burst.visible = yes > 0.02 && age < 1.5;
      burst.position.copy(chosen.mesh.position).add(v.set(0, -0.135 * chosen.mesh.scale.y, 0).applyQuaternion(chosen.mesh.quaternion));
      lockU.turn.value = smooth(0.24, 0.46, age) * (PI / 2);
      lockU.grow.value = smooth(0.46, 1.4, age);
      lockU.level.value = yes * smooth(0.18, 0.3, age) * (1 - smooth(0.6, 1.45, age)) * 1.1;
      pool.material.color.copy(tint);
      pool.material.opacity = (0.05 + 0.26 * f.night) * shine;
      clay.emissiveIntensity = 0.36 * f.night * awake;
      bisque.emissiveIntensity = 0.11 * f.night * awake;
      gilt.emissiveIntensity = 0.16 * f.night * awake;
    },
  };
}
