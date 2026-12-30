import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide,
  Group, IcosahedronGeometry, LatheGeometry, MathUtils, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry,
  TubeGeometry, Vector2, Vector3, Vector4, type IUniform,
} from 'three';
import { glow, TONE, type Candidate, type Frame, type Mood } from '../kit';

/**
 * Stack, a lift attendant drawn in level contours. The coat has no solid inside: it is a shaft.
 * Three gilt landings ride through it, each with a miniature world, and the contours part around
 * every landing and close again behind it. One car always takes the outside way up, on the hand.
 */

const TAU = Math.PI * 2;
const { smoothstep, lerp, clamp, damp } = MathUtils;
const bump = (x: number, width: number) => Math.exp(-((x / width) ** 2));

/** Monotone reading of a table of stations: [height, ...values]. */
function stations(table: readonly (readonly number[])[]) {
  return (y: number, n: number): number => {
    let i = 0;
    while (i < table.length - 2 && y > table[i + 1][0]) i++;
    const a = table[Math.max(0, i - 1)], b = table[i], c = table[i + 1], d = table[Math.min(table.length - 1, i + 2)];
    const span = c[0] - b[0], t = clamp((y - b[0]) / span, 0, 1);
    const m0 = ((c[n] - a[n]) / (c[0] - a[0])) * span, m1 = ((d[n] - b[n]) / (d[0] - b[0])) * span;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * b[n] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[n] + (t3 - t2) * m1;
  };
}

// ---------------------------------------------------------------- the coat

const HEM = 0.35;
const coatAt = stations([
  [0.33, 0.268, 0.226, -0.016], [0.5, 0.24, 0.2, -0.012], [0.7, 0.203, 0.166, -0.007], [0.88, 0.168, 0.133, -0.002],
  [1.0, 0.145, 0.111, 0.002], [1.09, 0.149, 0.111, 0.004], [1.2, 0.176, 0.122, 0.008], [1.29, 0.198, 0.124, 0.006],
  [1.355, 0.2, 0.108, -0.002], [1.4, 0.168, 0.09, -0.01], [1.43, 0.112, 0.077, -0.015], [1.455, 0.076, 0.069, -0.016],
  [1.49, 0.066, 0.064, -0.013], [1.53, 0.07, 0.068, -0.012],
]);

/** Half the angle the coat stands open at the front: lapels above, a parted skirt below. */
const parting = (y: number) =>
  0.03 + 0.46 * clamp((y - 1.12) / 0.36, 0, 1) ** 1.25 + 0.44 * smoothstep(0.98 - y, 0, 0.62);

function coatPoint(a: number, y: number, inset = 0): Vector3 {
  const w = coatAt(y, 1) - inset, d = coatAt(y, 2) - inset, z = coatAt(y, 3);
  const s = Math.sin(a), c = Math.cos(a), low = smoothstep(0.95 - y, 0, 0.58);
  // Pleats gather at the waist and open towards the hem. The two front edges roll outwards.
  const pleat = 1 + low * (0.052 * Math.cos(a * 9 + 0.7 * Math.sin(a)) + 0.026 * Math.cos(a * 4 + 1.3));
  const edge = Math.abs(Math.atan2(s, c)) - parting(y);
  const roll = inset ? 0 : 0.011 * bump(edge, 0.24) * (smoothstep(y, 1.1, 1.25) + 0.9 * low);
  const x = Math.sign(s) * Math.abs(s) ** 0.9 * w * pleat;
  return new Vector3(x + s * roll, y, z + Math.sign(c) * Math.abs(c) ** 0.92 * d * pleat + c * roll);
}

/** Fine box-section strokes. The shader keeps them wider than a pixel and displaces them whole. */
class Strokes {
  private p: number[] = []; private n: number[] = []; private up: number[] = [];
  private off: number[] = []; private info: number[] = []; private index: number[] = [];

  /** tone: 0 cloth, 1 gilt, 2 ivory. home: where this stroke parks when the coat is folded. */
  add(points: Vector3[], normals: Vector3[], tone: number, thick: number, deep = thick, closed = false, home = -1, up?: Vector3[]) {
    const base = this.p.length / 3, count = points.length;
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    points.forEach((q, i) => {
      const n = normals[i], u = up?.[i];
      for (const [r, h] of corners) {
        this.p.push(q.x, q.y, q.z); this.n.push(n.x, n.y, n.z);
        this.up.push(u?.x ?? 0, u?.y ?? 1, u?.z ?? 0);
        this.off.push((r * deep) / 2, (h * thick) / 2);
        this.info.push(tone, home);
      }
    });
    for (let i = 0; i < (closed ? count : count - 1); i++) for (let k = 0; k < 4; k++) {
      const a = base + i * 4 + k, b = base + i * 4 + ((k + 1) % 4);
      const c = base + ((i + 1) % count) * 4 + k, d = base + ((i + 1) % count) * 4 + ((k + 1) % 4);
      this.index.push(a, c, b, b, c, d);
    }
  }
  build() {
    const g = new BufferGeometry();
    const put = (name: string, data: number[], size: number) => g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    put('position', this.p, 3); put('normal', this.n, 3); put('aUp', this.up, 3); put('aOff', this.off, 2); put('aInfo', this.info, 2);
    g.setIndex(this.index);
    return g;
  }
}

function outward(points: Vector3[], closed: boolean): Vector3[] {
  const n = points.length;
  return points.map((_, i) => {
    const a = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    return new Vector3(-(b.z - a.z), 0, b.x - a.x).normalize();
  });
}

function coatLines(): BufferGeometry {
  const s = new Strokes();
  const levels: number[] = [];
  for (let y = HEM; y < 1.525; y += lerp(0.0235, 0.0165, smoothstep(y, 0.5, 1.35))) levels.push(y);
  levels.forEach((y, i) => {
    const open = parting(y), points: Vector3[] = [];
    for (let k = 0; k <= 68; k++) points.push(coatPoint(lerp(open, TAU - open, k / 68), y));
    // Every fifth level is an index contour, as on a map.
    const major = i % 5 === 0 || i === levels.length - 1;
    const bunch = Math.floor((i / levels.length) * 3), j = i - Math.ceil((bunch * levels.length) / 3);
    s.add(points, outward(points, false).map((n) => n.negate()), major ? 1 : 0, major ? 0.0052 : 0.0034, 0.0045, false, bunch + clamp(j / 26, 0, 0.99));
  });
  // The shirt front, held a little behind the lapels.
  for (let y = 1.165; y < 1.5; y += 0.0125) {
    const reach = parting(y) + 0.1, points: Vector3[] = [];
    for (let k = 0; k <= 20; k++) points.push(coatPoint(lerp(-reach, reach, k / 20), y, 0.009));
    s.add(points, outward(points, false).map((n) => n.negate()), 2, 0.0026, 0.003);
  }
  // Both edges of the coat, from the collar to the hem, and one row of buttons each side.
  for (const side of [-1, 1]) {
    const points: Vector3[] = [], normals: Vector3[] = [], ups: Vector3[] = [];
    for (let k = 0; k <= 90; k++) {
      const y = lerp(1.525, HEM, k / 90), a = side * parting(y);
      points.push(coatPoint(a, y).add(new Vector3(0, 0, 0.001)));
      normals.push(new Vector3(Math.sin(a), 0, Math.cos(a)));
      ups.push(new Vector3(Math.cos(a), 0, -Math.sin(a)));
    }
    s.add(points, normals, 1, 0.0062, 0.005, false, -1, ups);
    for (let b = 0; b < 4; b++) {
      const y = 1.135 - b * 0.052, points2: Vector3[] = [];
      const centre = coatPoint(side * (0.36 + b * 0.012), y).add(new Vector3(0, 0, 0.003));
      for (let k = 0; k < 12; k++) points2.push(centre.clone().add(new Vector3(0.0055 * Math.cos((k / 12) * TAU), 0.0055 * Math.sin((k / 12) * TAU), 0)));
      s.add(points2, points2.map(() => new Vector3(0, 0, 1)), 1, 0.005, 0.005, true, -1, points2.map((p) => p.clone().sub(centre).normalize()));
    }
  }
  return s.build();
}

/** A sheet over (u, v) with analytic-by-difference normals. */
function sheet(nu: number, nv: number, at: (u: number, v: number) => Vector3): BufferGeometry {
  const p: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const q = at(i / nu, j / nv);
    p.push(q.x, q.y, q.z); uv.push(i / nu, j / nv);
    if (i < nu && j < nv) {
      const a = j * (nu + 1) + i, b = a + nu + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- legs and shoes

const legAt = stations([
  [0.07, 0.036, 0.112, 0.055], [0.08, 0.043, 0.124, 0.056], [0.1, 0.044, 0.116, 0.048], [0.122, 0.041, 0.082, 0.02],
  [0.145, 0.039, 0.053, 0.0], [0.19, 0.042, 0.05, -0.004], [0.32, 0.05, 0.06, -0.006], [0.47, 0.057, 0.068, -0.004],
]);
function legPoint(side: number, a: number, y: number) {
  const s = Math.sin(a), c = Math.cos(a), shoe = 1 - smoothstep(y, 0.1, 0.15);
  // One foot hangs a little behind the other, with the toes lower than the heels.
  const z = legAt(y, 3) + c * legAt(y, 2) * (c > 0 ? 1 : 0.86);
  const taper = 1 - 0.32 * shoe * Math.max(0, c) ** 2;
  return new Vector3(side * 0.066 + s * legAt(y, 1) * taper + side * 0.16 * shoe * z, y - 0.13 * shoe * z + (side > 0 ? 0.012 : 0), z + side * 0.028 * (1 - y));
}
function legLines(): BufferGeometry {
  const s = new Strokes();
  for (const side of [-1, 1]) for (let i = 0; i < 21; i++) {
    const y = 0.072 + i * 0.0165, points: Vector3[] = [];
    for (let k = 0; k < 32; k++) points.push(legPoint(side, (k / 32) * TAU, y));
    s.add(points, outward(points, true).map((n) => n.negate()), i === 0 || i === 5 ? 1 : 3, i === 0 ? 0.0048 : 0.003, 0.004, true);
  }
  return s.build();
}

// ---------------------------------------------------------------- the head

const headAt = stations([
  [34, 14, 78, 38], [38, 29, 86, 8], [48, 44, 88, -26], [62, 54, 86, -54], [80, 62, 84, -76], [100, 68, 84, -93],
  [120, 72, 84, -103], [140, 73.5, 85, -108], [160, 74, 86, -108], [180, 73, 82, -104], [200, 69, 71, -94],
  [220, 56, 47, -74], [232, 40, 20, -52], [240, 1, -14, -18],
]);
function relief(x: number, y: number): number {
  x = Math.abs(x);
  const eye = (x - 32) / 13;
  return 24 * bump(x, 7.6 + 0.1 * Math.max(0, 128 - y)) * (0.78 * bump(y - 102, 11) + 0.62 * bump(y - 121, 17) + 0.16 * bump(y - 143, 13))
    + 6.2 * bump(x - 11.5, 5.4) * bump(y - 98, 6.4)
    - 7.5 * bump(eye, 1.35) * bump(y - 137, 11) + 6 * bump(eye, 1) * bump(y - 133, 7)
    + 3.4 * bump(x - 32, 20) * bump(y - 152, 7)
    + 5.2 * bump(x - 44, 17) * bump(y - 112, 15) - 1.8 * bump(x - 50, 14) * bump(y - 86, 14)
    + 5 * bump(x, 20) * (bump(y - 77.5 + 0.8 * bump(x, 3), 3.4) + 1.12 * bump(y - 69.5, 4)) - 2.4 * bump(x, 21) * bump(y - 73.6 - (x / 21) ** 2 * 2.2, 1.7)
    - 2.2 * bump(x, 17) * bump(y - 59, 5) + 3 * bump(x, 16) * bump(y - 47, 8) + 2.4 * bump(x, 26) * bump(y - 82, 14);
}
/** Hair sits outside the scalp: parted on one side, swept over the temple and gathered low. */
function hairline(a: number, y: number): number {
  const front = Math.cos(a), side = Math.sin(a);
  const limit = lerp(178 + 9 * side, 84, smoothstep(-front, -0.42 - 0.1 * side, 0.42));
  return smoothstep(y, limit - 3, limit + 4);
}
function headPoint(a: number, y: number): [Vector3, number] {
  const w = headAt(y, 1), f = headAt(y, 2), b = headAt(y, 3), s = Math.sin(a), c = Math.cos(a), mid = lerp((f + b) / 2, -10, smoothstep(y, 40, 90) * (1 - smoothstep(y, 190, 236)));
  const x = w * s;
  let z = c > 0 ? mid + (f - mid) * c ** 0.8 + relief(x, y) * smoothstep(c, 0.05, 0.4) : mid + (mid - b) * c;
  // The angle of the jaw rises towards the ear.
  const h = hairline(a, y);
  const lift = 12 * bump(y - 48, 20) * smoothstep(-c, -0.55, 0.4);
  const swell = h * (8 + 2.2 * Math.sin(y * 0.16 + a * 4)) * (1 - 0.35 * smoothstep(y, 215, 240));
  z += c * swell;
  return [new Vector3((x + s * swell) / 1000, (y + lift) / 1000, z / 1000), h];
}

interface Painted { geometry: BufferGeometry; paint: number }
/** Merge plain geometry, stamping each part with one number for the shader to read. */
function merge(parts: Painted[], name = 'aPaint'): BufferGeometry {
  const p: number[] = [], n: number[] = [], paint: number[] = [], index: number[] = [];
  for (const { geometry: g, paint: value } of parts) {
    const base = p.length / 3, pos = g.getAttribute('position'), nor = g.getAttribute('normal'), own = g.getAttribute(name);
    for (let i = 0; i < pos.count; i++) {
      p.push(pos.getX(i), pos.getY(i), pos.getZ(i)); n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      paint.push(own ? own.getX(i) : value);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(base + g.index.getX(i));
    else for (let i = 0; i < pos.count; i++) index.push(base + i);
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  out.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
  out.setAttribute(name, new BufferAttribute(new Float32Array(paint), 1));
  out.setIndex(index);
  return out;
}

const tube = (points: Vector3[], radius: number, steps = 20, sides = 6, taper = 0) => {
  const curve = new CatmullRomCurve3(points), g = new TubeGeometry(curve, steps, radius, sides, false);
  if (taper) {
    const pos = g.getAttribute('position'), v = new Vector3(), c = new Vector3();
    for (let i = 0; i <= steps; i++) {
      curve.getPointAt(i / steps, c);
      const k = 1 - taper * Math.abs((i / steps) * 2 - 1) ** 2;
      for (let j = 0; j <= sides; j++) {
        const q = i * (sides + 1) + j;
        v.fromBufferAttribute(pos, q).sub(c).multiplyScalar(k).add(c);
        pos.setXYZ(q, v.x, v.y, v.z);
      }
    }
  }
  return g;
};

// paint for the figure: 0 skin, 1 hair, 2 cap cloth, 3 gilt, 4 dark line, 5 glove, 6 lip
function headGeometry(): BufferGeometry {
  const parts: Painted[] = [];
  const hair: number[] = [];
  const skull = sheet(84, 76, (u, v) => {
    const [q, h] = headPoint((0.5 - u) * TAU, 34 + 206 * v);
    hair.push(h);
    return q;
  });
  skull.setAttribute('aPaint', new BufferAttribute(new Float32Array(hair), 1));
  parts.push({ geometry: skull, paint: 0 });
  // The neck leans forward into the jaw.
  parts.push({ paint: 0, geometry: sheet(36, 12, (u, v) => {
    const a = (0.5 - u) * TAU, y = lerp(-0.05, 0.092, v), w = 0.047 + 0.006 * (1 - v) ** 2;
    return new Vector3(Math.sin(a) * w, y, -0.022 + 0.02 * v + Math.cos(a) * (w + 0.004));
  }) });
  // A low knot at the nape, wound from two strands.
  parts.push({ paint: 1, geometry: sheet(40, 26, (u, v) => {
    const a = (0.5 - u) * TAU, b = (v - 0.5) * Math.PI, r = 0.034 * (1 + 0.075 * Math.sin(a * 2 + b * 5));
    return new Vector3(Math.cos(b) * Math.sin(a) * r * 1.18, 0.092 + Math.sin(b) * r, -0.121 + Math.cos(b) * Math.cos(a) * r * 0.86);
  }) });
  const onFace = (x: number, y: number, out: number) => {
    const [q] = headPoint(Math.asin(clamp(x / headAt(y, 1), -1, 1)), y);
    return q.add(new Vector3(0, 0, out / 1000));
  };
  for (const s of [-1, 1]) {
    // A curved almond follows the relief of the socket, with a pinpoint of reflected brass.
    parts.push({ paint: 5, geometry: sheet(20, 6, (u,v) => {
      const arch = Math.sin(Math.PI*u);
      return onFace(s*(20+26*u),131.5+1.8*u+arch*(7.9*v-3.6),.75+.25*arch);
    }) });
    const gaze = onFace(32.6*s+1.6,132.8,1.32);
    parts.push({ paint: 4, geometry: new SphereGeometry(.004,14,8).scale(1,.96,.54).translate(gaze.x,gaze.y,gaze.z) });
    parts.push({ paint: 5, geometry: new SphereGeometry(.00091,8,5).translate(gaze.x-.001,gaze.y+.0013,gaze.z+.0019) });
    const trace = (count: number, at: (t: number) => Vector3) => Array.from({ length: count }, (_, i) => at(i / (count - 1)));
    parts.push({ paint: 4, geometry: tube(trace(9, (t) => onFace(s * (20 + 26 * t), 131.5 + 4.4 * Math.sin(Math.PI * t) + 1.8 * t, 0.7)), 0.00125, 18, 6, 0.75) });
    parts.push({ paint: 4, geometry: tube(trace(8, (t) => onFace(s * (20 + 25 * t), 139 + 3.4 * Math.sin(Math.PI * t), 0.1)), 0.0006, 16, 5, 0.7) });
    parts.push({ paint: 4, geometry: tube(trace(9, (t) => onFace(s * (17 + 34 * t), 150 + 5.6 * Math.sin(Math.PI * (0.18 + 0.72 * t)), 0.5)), 0.0017, 18, 6, 0.8) });
    const ear = sheet(26, 12, (u, v) => {
      const a = u * TAU, r = v, rim = 0.0042 * bump(r - 0.82, 0.16) - 0.002 * bump(r, 0.45);
      const y = 0.121 + 0.029 * r * Math.cos(a) * (1 - 0.1 * Math.sin(a)), z = -0.014 + 0.0165 * r * Math.sin(a) * (1 + 0.22 * Math.cos(a)) - 0.006 * r * Math.cos(a);
      return new Vector3(s * (0.0735 + rim + 0.005 * (1 - r) + 0.22 * Math.max(0, -z - 0.014)), y, z);
    });
    parts.push({ paint: 0, geometry: ear });
    parts.push({ paint: 3, geometry: new SphereGeometry(0.0042, 12, 8).translate(s * 0.077, 0.089, -0.011) });
  }
  parts.push({ paint: 6, geometry: tube(Array.from({ length: 11 }, (_, i) => { const t = i / 5 - 1; return onFace(23 * t, 73.4 + 2.8 * t * t, 0.3); }), 0.00085, 22, 5, 0.8) });
  return merge(parts);
}

function capGeometry(): BufferGeometry {
  const wall = (y: number, grow: number) => (u: number) => {
    const a = (0.5 - u) * TAU;
    return new Vector3(Math.sin(a) * (0.069 + grow), y, Math.cos(a) * (0.084 + grow));
  };
  const profile = [[0, 0], [0.012, 0.0008], [0.024, 0.0012], [0.036, 0.0014], [0.044, 0.0006], [0.0485, -0.003], [0.051, -0.012], [0.053, -0.034], [0.054, -0.068]];
  const read = stations(profile.map((q, i) => [i, ...q]));
  const parts: Painted[] = [{ paint: 2, geometry: sheet(64, 32, (u, v) => wall(read(v * 8, 1), read(v * 8, 2))(u)) }];
  for (const [y, h, g] of [[0.001, 0.0044, 0.0022], [0.0455, 0.0022, 0.0012]]) parts.push({ paint: 3, geometry: sheet(64, 8, (u, v) => {
    const a = v * TAU;
    return wall(y + h * Math.sin(a), g + 0.0018 * Math.cos(a))(u);
  }) });
  // A small badge in the shape of the three landings.
  for (let i = 0; i < 3; i++) parts.push({ paint: 3, geometry: new BoxGeometry(0.021 - i * 0.005, 0.0026, 0.004).translate(0, 0.016 + i * 0.0065, 0.0865) });
  return merge(parts);
}

/** A gloved hand. Wrist at the origin, fingers along +Y, palm towards +Z. `curl` closes it. */
function handParts(side: number, curl: number): BufferGeometry {
  const parts: Painted[] = [];
  const palm = stations([[0, 0.024, 0.019], [0.02, 0.027, 0.017], [0.05, 0.037, 0.0155], [0.078, 0.041, 0.0135], [0.094, 0.037, 0.0105], [0.1, 0.028, 0.006]]);
  parts.push({ paint: 5, geometry: sheet(28, 14, (u, v) => {
    const a = (0.5 - u) * TAU, y = 0.1 * v, c = Math.cos(a);
    return new Vector3(Math.sin(a) * palm(y, 1), y, c * palm(y, 2) - 0.004 * (c > 0 ? bump(Math.sin(a), 0.6) * bump(y - 0.055, 0.03) : 0));
  }) });
  const finger = (root: Vector3, spread: number, long: number, thick: number, bend: number, lean: number) => {
    const points = [root.clone()], q = root.clone();
    let angle = lean;
    [0.46, 0.31, 0.23].forEach((share, joint) => {
      angle += bend * (joint === 0 ? 0.7 : 1);
      for (let k = 0; k < 2; k++) {
        q.add(new Vector3(Math.sin(spread) * Math.cos(angle), Math.cos(spread) * Math.cos(angle), Math.sin(angle)).multiplyScalar((long * share) / 2));
        points.push(q.clone());
      }
    });
    const curve = new CatmullRomCurve3(points);
    const normal = new Vector3(), across = new Vector3(), t = new Vector3();
    parts.push({ paint: 5, geometry: sheet(10, 16, (u, v) => {
      const s = Math.min(1, v * 1.0), c = curve.getPointAt(s);
      curve.getTangentAt(s, t);
      across.set(Math.cos(spread), -Math.sin(spread), 0);
      normal.crossVectors(across, t).normalize();
      const round = Math.sqrt(Math.max(0, 1 - smoothstep(s, 0.86, 1) ** 2));
      const r = thick * lerp(1.04, 0.76, s) * round * (1 + 0.05 * bump(s - 0.46, 0.07) + 0.05 * bump(s - 0.77, 0.06));
      const a = (0.5 - u) * TAU;
      return c.addScaledVector(across, Math.sin(a) * r).addScaledVector(normal, Math.cos(a) * r);
    }) });
  };
  [[-0.0285, 0.088, 0.066, 0.0083], [-0.0098, 0.095, 0.076, 0.0088], [0.0095, 0.094, 0.071, 0.0085], [0.0275, 0.086, 0.056, 0.0074]].forEach(([x, y, long, thick], i) =>
    finger(new Vector3(-side * -x, y - 0.008, 0), -side * -x * 3.1 * (1 - 0.6 * curl), long, thick, 0.12 + curl * (0.62 + 0.09 * i) + 0.03 * i, 0.02));
  finger(new Vector3(-side * 0.02, 0.024, 0.006), -side * (0.68 - 0.3 * curl), 0.068, 0.0103, 0.12 + 0.18 * curl, 0.26 + 0.2 * curl);
  return merge(parts);
}
function handGeometry(side: number): BufferGeometry {
  const open = handParts(side, 0.06), closed = handParts(side, 0.82);
  open.setAttribute('aFold', closed.getAttribute('position'));
  open.setAttribute('aFoldN', closed.getAttribute('normal'));
  return open;
}

// ---------------------------------------------------------------- three small worlds

type Paint = [color: number, kind: number];
const GOLD: Paint = [0xe6a94e, 1];
class World {
  private p: number[] = []; private n: number[] = []; private c: number[] = []; private k: number[] = []; private index: number[] = [];
  /** kind: 0 matte, 1 brass, 2 lamp, 3 water, 4 leaf, 5 window. */
  add(g: BufferGeometry, [color, kind]: Paint) {
    const base = this.p.length / 3, pos = g.getAttribute('position'), nor = g.getAttribute('normal'), tint = new Color(color);
    for (let i = 0; i < pos.count; i++) {
      this.p.push(pos.getX(i), pos.getY(i), pos.getZ(i)); this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.c.push(tint.r, tint.g, tint.b); this.k.push(kind);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.index.push(base + g.index.getX(i));
    else for (let i = 0; i < pos.count; i++) this.index.push(base + i);
    g.dispose();
    return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, paint: Paint, turn = 0) {
    return this.add(new BoxGeometry(w, h, d).rotateY(turn).translate(x, y, z), paint);
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('aKind', new BufferAttribute(new Float32Array(this.k), 1));
    g.setIndex(this.index);
    return g;
  }
}
const DISC = 0.146;
const turned = (profile: number[][], segments = 72) => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments);

function landing(): World {
  const w = new World();
  // A shallow gilt tray with a rolled lip, a waist and a small hub beneath.
  w.add(turned([[0, -0.021], [0.016, -0.021], [0.021, -0.0145], [0.052, -0.0125], [0.056, -0.009], [0.128, -0.0075], [0.1405, -0.006], [DISC, -0.0015], [DISC, 0.0028],
    [0.1435, 0.0052], [0.1395, 0.005], [0.1375, 0.0012], [0.118, 0]]), GOLD);
  return w;
}
function roomWorld(): BufferGeometry {
  const w = landing(), plaster: Paint = [0xe9b983, 0], wood: Paint = [0x7a3a1e, 0], cloth: Paint = [0xb2372f, 0];
  w.add(turned([[0.1385, 0.0022], [0, 0.0022]]), [0x9c5a2e, 0]);
  w.add(turned([[0.066, 0.0036], [0, 0.0036]], 40), [0xcf6a4a, 0]);
  // A curved wall follows the back of the landing, with a tall arched window let into it.
  const R = 0.122, H = 0.128, from = 1.62, half = 0.36;
  const wall = (r: number, a0: number, a1: number, low: (a: number) => number, high: (a: number) => number, flip: boolean) =>
    sheet(28, 5, (u, v) => { const a = lerp(a0, a1, flip ? 1 - u : u); return new Vector3(Math.sin(a) * r, lerp(low(a), high(a), v), Math.cos(a) * r); });
  const arch = (a: number) => 0.074 + 0.036 * Math.sqrt(Math.max(0, 1 - ((a - Math.PI) / half) ** 2));
  const floor = () => 0.002, top = () => H, sill = () => 0.034;
  for (const [r, flip] of [[R, true], [R + 0.006, false]] as const) {
    w.add(wall(r, from, Math.PI - half, floor, top, flip), plaster);
    w.add(wall(r, Math.PI + half, TAU - from, floor, top, flip), plaster);
    w.add(wall(r, Math.PI - half, Math.PI + half, floor, sill, flip), plaster);
    w.add(wall(r, Math.PI - half, Math.PI + half, arch, top, flip), plaster);
  }
  w.add(wall(R + 0.003, Math.PI - half, Math.PI + half, sill, arch, true), [0x4f8fd8, 5]);
  w.add(sheet(60, 6, (u, v) => { const a = lerp(from, TAU - from, u), b = v * TAU; return new Vector3(Math.sin(a) * (R + 0.003 + 0.005 * Math.cos(b)), H + 0.0024 * Math.sin(b), Math.cos(a) * (R + 0.003 + 0.005 * Math.cos(b))); }), GOLD);
  for (const x of [-0.021, 0, 0.021]) w.box(0.0022, x ? 0.066 : 0.074, 0.003, x, x ? 0.068 : 0.072, -R + 0.002, GOLD);
  w.box(0.084, 0.0022, 0.003, 0, 0.07, -R + 0.0035, GOLD).box(0.092, 0.004, 0.013, 0, 0.034, -R + 0.008, wood);
  // An armchair, a reading lamp, a table with a cup, and shelves with a few books.
  const cx = -0.034, cz = -0.012, tilt = 0.5;
  const put = (g: BufferGeometry, paint: Paint) => w.add(g.rotateY(tilt).translate(cx, 0, cz), paint);
  put(new CylinderGeometry(0.027, 0.025, 0.017, 28).scale(1, 1, 0.95).translate(0, 0.018, 0.003), cloth);
  put(sheet(30, 12, (u, v) => {
    const a = lerp(1.25, TAU - 1.25, u), b = v * TAU, tall = 0.029 + 0.021 * smoothstep(-Math.cos(a), 0.1, 0.9);
    return new Vector3(Math.sin(a) * (0.029 + 0.0055 * Math.cos(b)), 0.01 + tall / 2 + (tall / 2) * Math.sin(b), Math.cos(a) * (0.028 + 0.0055 * Math.cos(b)));
  }), cloth);
  w.add(new CylinderGeometry(0.0009, 0.0009, 0.082, 6).translate(0.026, 0.043, -0.046), GOLD);
  w.add(new CylinderGeometry(0.0105, 0.012, 0.002, 20).translate(0.026, 0.003, -0.046), GOLD);
  w.add(new CylinderGeometry(0.0095, 0.0185, 0.021, 28, 1, true).translate(0.026, 0.088, -0.046), [0xffd289, 2]);
  w.add(new CylinderGeometry(0.0175, 0.0165, 0.003, 24).translate(0.031, 0.029, 0.012), wood).add(new CylinderGeometry(0.0022, 0.0045, 0.027, 10).translate(0.031, 0.015, 0.012), GOLD);
  w.add(turned([[0.003, 0], [0.0052, 0.003], [0.0058, 0.008], [0.0046, 0.0078], [0, 0.006]], 16).translate(0.029, 0.031, 0.013), [0xfff0d8, 0]);
  for (let shelf = 0; shelf < 3; shelf++) {
    const a = 1.98, x = Math.sin(a) * 0.111, z = Math.cos(a) * 0.111, y = 0.036 + shelf * 0.03;
    w.box(0.054, 0.0025, 0.014, x, y, z, wood, a);
    for (let b = 0; b < 6; b++) {
      const along = -0.02 + b * 0.0072, h = 0.014 + 0.005 * Math.abs(Math.sin(b * 2.3 + shelf * 1.7));
      w.box(0.0052, h, 0.009, x + Math.cos(a) * along, y + h / 2 + 0.001, z - Math.sin(a) * along, [[0xc65a35, 0], [0xf0cf96, 0], [0x39687a, 0], [0x8e2f33, 0]][(b + shelf) % 4] as Paint, a);
    }
  }
  return w.build();
}
function treeWorld(): BufferGeometry {
  const w = landing();
  // Three terraces cut to level curves, then the tree.
  const terrace = (r: number, y: number, h: number, phase: number, color: number) => {
    const edge = (a: number) => r * (1 + 0.13 * Math.sin(a * 2 + phase) + 0.07 * Math.sin(a * 3 - phase));
    w.add(sheet(60, 2, (u, v) => { const a = -u * TAU; return new Vector3(Math.sin(a) * edge(a), y + h * v, Math.cos(a) * edge(a)); }), GOLD);
    w.add(sheet(60, 3, (u, v) => { const a = -u * TAU; return new Vector3(Math.sin(a) * edge(a) * (1 - v), y + h, Math.cos(a) * edge(a) * (1 - v)); }), [color, 0]);
  };
  w.add(turned([[0.1385, 0.0022], [0, 0.0022]]), [0x4a5b2a, 0]);
  terrace(0.096, 0.002, 0.005, 0.4, 0x75833a); terrace(0.066, 0.007, 0.005, 1.5, 0x98994a); terrace(0.037, 0.012, 0.005, 2.6, 0xb9ac5e);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const leaf = (at: Vector3, size: number) => {
    const g = new IcosahedronGeometry(size, 0).scale(1, 0.24, 0.55).rotateZ((random() - 0.5) * 1.5).rotateY(random() * TAU).translate(at.x, at.y, at.z);
    w.add(g, [[0xffc765, 0xf0a845, 0xffdd92, 0xd98a34][Math.floor(random() * 4)], 4]);
  };
  const branch = (from: Vector3, dir: Vector3, long: number, thick: number, depth: number) => {
    const side = new Vector3(random() - 0.5, 0.25, random() - 0.5).multiplyScalar(long * 0.34);
    const end = from.clone().addScaledVector(dir, long), middle = from.clone().lerp(end, 0.52).add(side);
    const g = new TubeGeometry(new CatmullRomCurve3([from, middle, end]), 6, thick, depth > 2 ? 9 : 5, false);
    w.add(g, [0xc9803a, 1]);
    if (depth <= 1) for (let i = 0; i < 9; i++) leaf(end.clone().add(new Vector3(random() - 0.5, random() * 0.7 - 0.25, random() - 0.5).multiplyScalar(0.036)), 0.0054 + 0.0032 * random());
    if (depth === 0) return;
    const count = depth > 2 ? 4 : 3, start = random() * TAU;
    for (let i = 0; i < count; i++) {
      const a = start + (i / count) * TAU + random() * 0.6, out = depth > 2 ? 0.95 : 0.8;
      branch(end, dir.clone().multiplyScalar(0.62).add(new Vector3(Math.sin(a) * out, 0.28, Math.cos(a) * out)).normalize(), long * 0.6, thick * 0.58, depth - 1);
    }
  };
  branch(new Vector3(0.004, 0.015, 0), new Vector3(0.1, 1, 0.04).normalize(), 0.05, 0.0052, 3);
  // A bench below it, so that the tree has a size.
  w.box(0.027, 0.002, 0.009, 0.05, 0.0175, 0.05, [0xffdca6, 0], -0.7);
  for (const s of [-1, 1]) w.box(0.002, 0.009, 0.008, 0.05 + s * 0.0085, 0.0125, 0.05 + s * 0.0072, GOLD, -0.7);
  return w.build();
}
function lagoonWorld(): BufferGeometry {
  const w = landing(), stone: Paint = [0xf0cda2, 0], shade: Paint = [0xb98a62, 0];
  w.add(sheet(72, 20, (u, v) => { const a = u * TAU, r = 0.1385 * v; return new Vector3(Math.sin(a) * r, 0.003, Math.cos(a) * r); }), [0x1f9fc4, 3]);
  // A curved arcade standing in the water, open on both sides, with a walk along the top.
  const R = 0.086, bays = 5, a0 = Math.PI - 1.28, a1 = Math.PI + 1.28, bay = (a1 - a0) / bays;
  const under = (u: number) => {
    const t = ((u * bays) % 1) * 2 - 1, q = Math.abs(t) / 0.76;
    return q >= 1 ? 0.001 : 0.044 + 0.025 * Math.sqrt(1 - q * q);
  };
  const at = (u: number, y: number, r: number) => { const a = lerp(a0, a1, u); return new Vector3(Math.sin(a) * r, y, Math.cos(a) * r); };
  for (const [r, flip] of [[R - 0.008, true], [R + 0.008, false]] as const)
    w.add(sheet(90, 4, (u, v) => { const q = flip ? 1 - u : u; return at(q, lerp(under(clamp(q, 0, 0.99999)), 0.082, v), r); }), stone);
  w.add(sheet(90, 2, (u, v) => at(u, under(clamp(u, 0, 0.99999)), lerp(R - 0.008, R + 0.008, v))), shade);
  w.add(sheet(60, 8, (u, v) => { const b = v * TAU; return at(u, 0.0835 + 0.0024 * Math.sin(b), R + 0.0112 * Math.cos(b)); }), GOLD);
  for (const u of [0, 1]) w.add(sheet(2, 2, (p, v) => at(u, 0.002 + 0.08 * v, lerp(R - 0.008, R + 0.008, u ? 1 - p : p))), stone);
  for (let i = 0; i <= bays; i++) { const q = at(clamp(i / bays, 0.012, 0.988), 0.095, R); w.add(new SphereGeometry(0.0028, 8, 6).translate(q.x, q.y + 0.004, q.z), [0xffdc9a, 2]); w.box(0.0012, 0.013, 0.0012, q.x, 0.0905, q.z, GOLD, a0 + bay * i); }
  // A full moon low over the walk and one small boat coming in.
  w.add(new SphereGeometry(0.0185, 28, 18).translate(0.03, 0.123, -0.05), [0xfff3da, 2]);
  const boat = new Vector3(-0.022, 0.004, 0.036);
  w.add(sheet(24, 8, (u, v) => {
    const t = u * 2 - 1, b = (v - 0.5) * Math.PI, wide = 0.0098 * (1 - Math.abs(t) ** 2.4);
    return new Vector3(t * 0.029, 0.0065 + 0.004 * t * t - Math.cos(b) * 0.007 * (1 - 0.6 * t * t), Math.sin(b) * wide).applyAxisAngle(new Vector3(0, 1, 0), 0.5).add(boat);
  }), [0xa33b2c, 0]);
  w.add(new CylinderGeometry(0.0007, 0.0009, 0.058, 6).translate(boat.x, boat.y + 0.033, boat.z), GOLD);
  for (const [long, tall, dir] of [[0.024, 0.047, 1], [0.016, 0.038, -1]]) w.add(sheet(8, 10, (u, v) =>
    new Vector3(dir * (0.0012 + long * u * (1 - v)), 0.012 + tall * v, 0.0055 * Math.sin(Math.PI * u) * (1 - v)).applyAxisAngle(new Vector3(0, 1, 0), 0.5).add(boat)), [0xffe9c8, 4]);
  return w.build();
}

// ---------------------------------------------------------------- light

const COMMON = /* glsl */ `
  uniform vec3 car[3];      // height of each opening, its strength
  uniform vec2 lag, gaze;
  uniform float clock, voice, breath, rise, hush, wave, amber, mint, night;
  const vec3 AMBER = vec3(1., .57, .1), MINT = vec3(.2, .95, .62);
  // The contours part around a landing. A level that a car crosses sweeps over its small world.
  float open(float y){ float g = 0.; for(int i=0;i<3;i++){ float d=(y-car[i].x)/(.086); g=max(g, car[i].y*(1.-smoothstep(.72,1.,abs(d)))); } return g; }
  float part(float y){
    float s = 0.;
    for(int i=0;i<3;i++){ float d=y-car[i].x; float g=.088*car[i].y; s += d/sqrt(d*d+.00016)*(sqrt(d*d+g*g)-abs(d))*exp(-d*d*26.); }
    return y + s;
  }
  vec3 live(vec3 p){
    float k = max(0., 1.4-p.y);
    float chest = exp(-pow((p.y-1.23)/.2,2.));
    p.xz *= 1. + .012*breath*chest + voice*.05*sin(p.y*34.-clock*8.)*exp(-pow((p.y-1.12)/.3,2.));
    p.xz *= 1. + .012*sin(p.y*7.-clock*1.1)*smoothstep(1.05,.5,p.y);
    p.xz += lag*k*k + .009*vec2(sin(clock*.8+p.y*4.),cos(clock*.63+p.y*3.))*k;
    p.xz += gaze*hush*.017*sin(p.y*26.-clock*2.6)*smoothstep(.4,.9,p.y);
    return p;
  }`;
const ARM = /* glsl */ `
  uniform vec3 S, E, W, N;
  float sleeve(float s){ return mix(.061,.039,smoothstep(0.,.86,s)) + .006*smoothstep(.86,1.,s) + .0045*exp(-pow((s-.52)/.09,2.)) - .012*exp(-pow(s/.05,2.)); }
  void limb(float s, float a, float grow, float along, out vec3 p, out vec3 n){
    vec3 c, T; const float r=.15;
    vec3 u=E-S, v=W-E;
    if(s<.5-r){ c=mix(S,E,s*2.); T=u; }
    else if(s>.5+r){ c=mix(E,W,s*2.-1.); T=v; }
    else { float t=(s-.5+r)/(2.*r); vec3 A=E-u*2.*r, B=E+v*2.*r; c=mix(mix(A,E,t),mix(E,B,t),t); T=mix(u,v,t); }
    T=normalize(T);
    vec3 e=cross(T,N);
    n = N*sin(a)+e*cos(a);
    vec3 o = n*(sleeve(s)+grow);
    p = c+o;
    // Rings lie level where the arm hangs and turn with it where it reaches.
    p += T*(-o.y*T.y/(T.y*T.y+.13)*.92 + along);
  }`;

type Shared = Record<string, IUniform>;
const palette = /* glsl */ `
  vec3 tone(float id, float y){
    vec3 cloth = mix(vec3(1.,.13,.06), vec3(1.,.36,.15), smoothstep(.4,1.4,y));
    return id<.5 ? cloth : id<1.5 ? vec3(1.,.66,.24) : id<2.5 ? vec3(1.,.83,.6) : vec3(.78,.24,.2);
  }`;

function strokeMaterial(shared: Shared, own: Shared = {}, kind = 'COAT') {
  return new ShaderMaterial({
    uniforms: { ...shared, ...own }, defines: { [kind]: 1 }, side: DoubleSide,
    vertexShader: COMMON + (kind === 'ARM' ? ARM : '') + /* glsl */ `
      attribute vec3 aUp; attribute vec2 aOff, aInfo;
      varying vec3 vN, vV; varying float vY, vTone, vDim;
      void main(){
        vec3 p = position, n = normal, up = aUp; float width = 1.; vDim = 1.;
        float stage = smoothstep(0.,1.,rise*1.75-.75*clamp(p.y/1.5,0.,1.));
        #ifdef ARM
          limb(position.x, position.y, 0., 0., p, n);
          up = vec3(0.,1.,0.); up = normalize(up - n*dot(up,n)+vec3(.0001));
          width = smoothstep(.7+.14*position.x,.8+.18*position.x,rise);
        #else
          #ifdef COAT
            float y0 = p.y, gap = open(p.y);
            p.y = part(p.y);
            vDim = mix(1., .4, gap*(1.-smoothstep(.0,.03,abs(p.y-y0))));
            if (aInfo.y < 0.) width = stage*(1.-smoothstep(.02,.3,open(p.y)));
          #endif
          p = live(p);
          if (aInfo.y >= 0.) {
            // Folded, each third of the coat lies in a neat sheaf beneath its own landing.
            float row = floor(aInfo.y), leafn = fract(aInfo.y);
            vec2 flat_ = normalize(p.xz+vec2(.00001))*(.13-.03*leafn);
            p = mix(vec3(flat_.x, .105+row*.215-leafn*.07, flat_.y), p, stage);
            width *= car[0].z;
          } else width *= smoothstep(.8,1.,stage);
          #ifdef LEG
            width *= 1.-smoothstep(.3,.4,position.y);
          #endif
        #endif
        vec4 q = modelViewMatrix*vec4(p,1.);
        float px = -q.z*2./(projectionMatrix[1][1]*900.);
        vec2 off = aOff; off.y = sign(off.y)*max(abs(off.y), px*.62);
        p += (n*off.x + up*off.y)*width;
        q = modelViewMatrix*vec4(p,1.);
        vN = normalMatrix*n; vV = -q.xyz; vY = p.y; vTone = aInfo.x;
        gl_Position = projectionMatrix*q;
      }`,
    fragmentShader: COMMON + palette + /* glsl */ `
      varying vec3 vN, vV; varying float vY, vTone, vDim;
      void main(){
        float f = dot(normalize(vN), normalize(vV));
        float front = smoothstep(-.12,.22,f), rim = pow(1.-abs(f),2.);
        vec3 c = tone(vTone, vY);
        float scan = exp(-pow((fract(vY*.52-clock*.085)-.5)*13.,2.));
        float hot = .72 + .75*rim + .5*scan + .55*voice*exp(-pow((vY-1.2)/.22,2.));
        c = mix(c*.3, c*hot + vec3(1.,.75,.45)*(.2*rim+.16*scan), front);
        float up = exp(-pow((vY-wave)*7.,2.));
        c = mix(c, AMBER*(.5+.8*front)*(1.+.3*sin(clock*2.4-vY*9.)), amber*(vTone>.5?.85:.4));
        c = mix(c, MINT*(.45+.9*front), mint*clamp(up+(vTone>.5&&vTone<1.5?.85:.22),0.,1.));
        gl_FragColor = vec4(c*vDim*(1.+.12*night),1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** The air held between the contours: a garnet veil, clear face on and dense at the turn. */
function veilMaterial(shared: Shared, own: Shared = {}, kind = 'COAT') {
  return new ShaderMaterial({
    uniforms: { ...shared, ...own }, defines: { [kind]: 1 }, side: DoubleSide, transparent: true, depthWrite: false,
    vertexShader: COMMON + (kind === 'ARM' ? ARM : '') + /* glsl */ `
      varying vec3 vN, vV; varying float vY, vU;
      void main(){
        vec3 p = position, n = normal;
        #ifdef ARM
          limb(uv.y, uv.x*6.2831853, -.002, 0., p, n); vU = uv.y;
        #else
          p = live(p); vU = 0.;
        #endif
        vec4 q = modelViewMatrix*vec4(p,1.);
        vN = normalMatrix*n; vV = -q.xyz; vY = p.y;
        gl_Position = projectionMatrix*q;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vN, vV; varying float vY, vU;
      void main(){
        float f = abs(dot(normalize(vN), normalize(vV))), rim = pow(1.-f,2.2);
        float a = .36+.5*rim;
        vec3 c = mix(vec3(.115,.012,.018), vec3(.62,.1,.05), rim);
        #ifdef COAT
          a *= 1.-.64*open(vY);
          float lip = 0.;
          for(int i=0;i<3;i++) lip += car[i].y*exp(-pow((abs(vY-car[i].x)-.092)/.026,2.));
          c += vec3(.5,.2,.06)*lip*.5;
        #endif
        #ifdef LEG
          c = mix(vec3(.05,.022,.03), vec3(.5,.26,.14), rim); a = (.72+.28*rim)*(1.-smoothstep(.3,.42,vY));
        #endif
        c += vec3(.5,.16,.05)*voice*exp(-pow((vY-1.2)/.2,2.));
        c = mix(c, AMBER*(.16+.6*rim), amber*.45);
        c = mix(c, MINT*(.1+.6*rim), mint*(.35+.5*exp(-pow((vY-wave)*5.,2.))));
        a *= smoothstep(.72,1.,rise);
        gl_FragColor = vec4(c,a);
        #include <colorspace_fragment>
      }`,
  });
}

/** Face, hair, cap and gloves: a surface of light engraved with level lines that sharpen as you near. */
function figureMaterial(shared: Shared, fold: IUniform<number>, shown: IUniform<number>, hand = false) {
  return new ShaderMaterial({
    uniforms: { ...shared, fold, shown }, defines: hand ? { HAND: 1 } : {}, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aPaint; uniform float fold;
      #ifdef HAND
        attribute vec3 aFold, aFoldN;
      #endif
      varying vec3 vN, vV, vP, vW; varying float vPaint;
      void main(){
        vec3 p = position, n = normal;
        #ifdef HAND
          p = mix(p,aFold,fold); n = normalize(mix(n,aFoldN,fold));
        #endif
        vec4 q = modelViewMatrix*vec4(p,1.);
        vP = p; vPaint = aPaint; vN = normalMatrix*n; vV = -q.xyz; vW = mat3(modelMatrix)*n;
        gl_Position = projectionMatrix*q;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform float shown; varying vec3 vN, vV, vP, vW; varying float vPaint;
      float level(float q){ float w=fwidth(q); return (1.-smoothstep(.1,.1+w*1.4,abs(fract(q)-.5)))*(1.-smoothstep(.28,.7,w)); }
      void main(){
        float q = vP.y*230. + vP.z*14.;
        if (shown<.995 && abs(fract(q*.5)-.5)*2. > shown*1.05) discard;
        vec3 n=normalize(vN), v=normalize(vV); if(dot(n,v)<0.) n=-n;
        float f=dot(n,v), rim=pow(1.-f,2.6);
        float key=max(0.,dot(n,normalize(vec3(-.5,.62,.62)))), side=max(0.,dot(n,normalize(vec3(.9,.1,.25))));
        float line=level(q);
        vec3 deep=vec3(.2,.055,.03), lit=vec3(.86,.4,.19), edge=vec3(1.,.72,.36);
        float gain=1.;
        if(vPaint>.5&&vPaint<1.5){ deep=vec3(.05,.013,.012); lit=vec3(.42,.12,.055); line=level(vP.y*150.+sin(atan(vP.x,vP.z)*3.)*3.+vP.x*60.)*.75; }
        else if(vPaint>1.5&&vPaint<2.5){ deep=vec3(.13,.01,.018); lit=vec3(.68,.09,.07); }
        else if(vPaint>2.5&&vPaint<3.5){ deep=vec3(.4,.19,.05); lit=vec3(1.35,.86,.36); }
        else if(vPaint>3.5&&vPaint<4.5){ deep=vec3(.045,.012,.01); lit=vec3(.12,.035,.02); edge=deep; line=0.; }
        else if(vPaint>4.5&&vPaint<5.5){ deep=vec3(.42,.24,.15); lit=vec3(1.05,.84,.62); edge=vec3(1.,.9,.7); }
        else if(vPaint>5.5){ deep=vec3(.14,.02,.02); lit=vec3(.5,.1,.07); edge=deep; line=0.; }
        float under = vPaint<.5 ? 1.-.62*smoothstep(.055,.03,vP.y)*smoothstep(-.045,.02,vP.y) : 1.;
        vec3 c = mix(deep, lit, .03+1.02*key*key*key+.1*side)*under;
        c += edge*(.62*rim + line*(.07+.16*key+.2*rim));
        float scan = exp(-pow((fract(vP.y*2.2-clock*.09)-.5)*12.,2.));
        c += edge*scan*.09;
        c = mix(c, AMBER*(.2+key*.8+rim), amber*(vPaint>2.5&&vPaint<3.5?.8:.13));
        c = mix(c, MINT*(.2+key*.8+rim), mint*(vPaint>2.5&&vPaint<3.5?.8:.13));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
}

function worldMaterial(shared: Shared, lamp: IUniform<number>, call: IUniform<number>) {
  return new ShaderMaterial({
    uniforms: { ...shared, lamp, call }, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aKind; uniform float clock;
      varying vec3 vN, vV, vC, vP, vR; varying float vK;
      void main(){
        vec3 p=position;
        if(aKind>3.5&&aKind<4.5) p += .0016*vec3(sin(clock*1.7+p.y*60.+p.x*40.),.5*sin(clock*2.1+p.z*70.),cos(clock*1.4+p.x*55.))*smoothstep(.02,.1,p.y);
        if(aKind>2.5&&aKind<3.5) p.y += .0012*sin(length(p.xz-vec2(-.022,.036))*170.-clock*2.4);
        vec4 q=modelViewMatrix*vec4(p,1.);
        vN=normalMatrix*normal; vV=-q.xyz; vC=aColor; vP=p; vK=aKind;
        vR=mat3(modelMatrix)*reflect(normalize(p-(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz),normal);
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform float lamp, call; varying vec3 vN, vV, vC, vP, vR; varying float vK;
      void main(){
        vec3 n=normalize(vN), v=normalize(vV); if(dot(n,v)<0.) n=-n;
        float f=max(0.,dot(n,v)), rim=pow(1.-f,2.5), key=max(0.,dot(n,normalize(vec3(-.45,.7,.55))));
        vec3 c;
        if(vK<.5){
          // The little lamp really does light its room.
          vec3 d=vec3(.026,.088,-.046)-vP; float fall=1./(1.+dot(d,d)*420.);
          c=vC*(.13+.42*key+1.35*fall*lamp)+vec3(1.,.6,.25)*rim*.16;
        } else if(vK<1.5){
          vec3 r=normalize(vR); float band=smoothstep(-.35,.2,r.y)*.55+smoothstep(.3,.42,r.y+.15*r.x)*.65+pow(max(0.,dot(r,normalize(vec3(-.5,.4,.75)))),16.)*1.5;
          c=vC*vec3(1.,.86,.66)*(.3+band)+vec3(1.,.72,.36)*rim*.5;
          c=mix(c,(vC.r*.3+.7)*AMBER*(.4+band+rim),amber*call); c=mix(c,MINT*(.3+band+rim),mint*.62);
        } else if(vK<2.5) c=vC*(.75+.65*lamp)+vec3(.3,.18,.05)*rim;
        else if(vK<3.5){
          float d=length(vP.xz-vec2(-.022,.036)), w=sin(d*170.-clock*2.4), g=pow(.5+.5*sin(vP.x*210.+3.*sin(vP.z*95.+clock)),10.)*exp(-pow((vP.x-.012)/.026,2.));
          c=vC*(.34+.3*smoothstep(.2,1.,w)+.3*rim)+vec3(1.,.82,.52)*g*.85+vec3(.2,.7,.8)*smoothstep(.12,.1385,length(vP.xz))*.35;
        } else if(vK<4.5) c=vC*(.36+.72*key+.3*lamp)+vec3(1.,.7,.3)*rim*.3, c=mix(c,MINT*(.35+.8*key),mint*.7);
        else c=mix(vec3(.95,.45,.3),vC*.62,smoothstep(.03,.11,vP.y))*(.85+.2*lamp);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
}

function shaftMaterial(shared: Shared, level: IUniform<number>, power: number) {
  return new ShaderMaterial({
    uniforms: { ...shared, level }, side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `varying vec2 vU; varying vec3 vN, vV; void main(){ vU=uv; vec4 q=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-q.xyz; gl_Position=projectionMatrix*q; }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform float level; varying vec2 vU; varying vec3 vN, vV;
      void main(){
        float f=abs(dot(normalize(vN),normalize(vV)));
        float ray=.62+.38*sin(vU.x*88.+sin(clock*.4+vU.x*19.)*2.)*sin(vU.x*37.-clock*.3);
        float a=pow(1.-vU.y,${power.toFixed(1)})*smoothstep(0.,.5,f)*ray*level;
        vec3 c=mix(mix(vec3(1.,.55,.22),AMBER,amber),MINT,mint);
        gl_FragColor=vec4(c*a,1.);
        #include <colorspace_fragment>
      }`,
  });
}
function floorMaterial(shared: Shared) {
  return new ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false,
    vertexShader: `varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec2 vP;
      void main(){
        // Level curves of the ground below, always settling outwards.
        float a=atan(vP.y,vP.x), r=length(vP);
        float h=r*(1.+.07*sin(a*2.+clock*.16)+.045*sin(a*3.-clock*.11));
        float q=h*22.-clock*.22, w=fwidth(q);
        float line=1.-smoothstep(.05,.05+w*1.5,abs(fract(q)-.5));
        float ring=1.-smoothstep(.0022,.0022+fwidth(r)*1.4,abs(r-.415));
        float fade=smoothstep(.43,.3,r)*smoothstep(.02,.16,r);
        vec3 c=mix(mix(vec3(1.,.5,.2),AMBER,amber),MINT,mint);
        float on=line*fade*.6+ring*.95+exp(-r*r*46.)*.34;
        gl_FragColor=vec4(c*(.75+.35*ring),clamp(on*rise_(),0.,1.));
        #include <colorspace_fragment>
      }`.replace('rise_()', '(.35*car[0].z+.65*rise*car[0].z)'),
  });
}

// ---------------------------------------------------------------- performance

interface Pose { wrist: Vector3; fingers: Vector3; palm: Vector3; pole: Vector3; fold: number }
const pose = (w: number[], f: number[], p: number[], e: number[], fold: number): Pose =>
  ({ wrist: new Vector3(...w), fingers: new Vector3(...f), palm: new Vector3(...p), pole: new Vector3(...e), fold });
// Right is +X. Every mood has a clear gesture that a lift attendant would make.
const RIGHT: Record<Mood, Pose> = {
  idle: pose([0.29, 1.0, 0.17], [0.3, 0.1, 1], [0, 1, 0.05], [0.7, -0.5, -0.7], 0.2),
  listening: pose([0.115, 1.2, 0.185], [-0.9, 0.42, 0.05], [0, -0.1, -1], [0.9, -0.6, -0.1], 0.16),
  thinking: pose([0.058, 1.392, 0.158], [-0.42, 0.9, -0.12], [-0.4, -0.1, -1], [0.55, -1, 0.15], 0.72),
  speaking: pose([0.325, 1.12, 0.24], [0.42, 0.42, 0.85], [-0.25, 0.9, -0.2], [0.7, -0.7, -0.5], 0.12),
  'needs-you': pose([0.185, 0.985, 0.265], [-0.42, 0.06, 1], [-0.5, 1, 0], [0.9, -0.5, -0.4], 0.12),
  approved: pose([0.2, 1.628, 0.1], [-0.72, 0.62, 0.1], [-0.35, -0.3, -0.9], [1, -0.12, -0.05], 0.1),
  unbound: pose([0.24, 0.86, 0.05], [0, -1, 0.1], [-1, 0, 0], [0.5, 0, -1], 0.3),
};
const LEFT: Record<Mood, Pose> = {
  idle: pose([-0.05, 0.985, -0.185], [0.9, -0.3, -0.05], [0, 0, -1], [-1, 0, -0.35], 0.34),
  listening: pose([-0.05, 0.985, -0.185], [0.9, -0.3, -0.05], [0, 0, -1], [-1, 0, -0.35], 0.34),
  thinking: pose([-0.05, 0.985, -0.185], [0.9, -0.3, -0.05], [0, 0, -1], [-1, 0, -0.35], 0.34),
  speaking: pose([-0.31, 1.03, 0.22], [-0.36, 0.2, 0.9], [0.2, 0.95, -0.1], [-0.7, -0.6, -0.6], 0.14),
  'needs-you': pose([-0.185, 0.985, 0.265], [0.42, 0.06, 1], [0.5, 1, 0], [-0.9, -0.5, -0.4], 0.12),
  approved: pose([-0.05, 0.985, -0.185], [0.9, -0.3, -0.05], [0, 0, -1], [-1, 0, -0.35], 0.34),
  unbound: pose([-0.24, 0.86, 0.05], [0, -1, 0.1], [1, 0, 0], [-0.5, 0, -1], 0.3),
};
const MOOD_LIST = Object.keys(RIGHT) as Mood[];
// Order of travel: the ground floor goes up outside, then everyone comes down inside.
const FLOORS = [0.455, 1.115, 0.785];
const UPPER = 0.288, LOWER = 0.262;

export function create(): Candidate {
  const root = new Group(), figure = new Group(), head = new Group(), cap = new Group();
  root.add(figure);
  figure.add(head, cap);

  const cars = [0, 1, 2].map(() => new Vector3(0, 0, 1));
  const shared = {
    car: { value: cars }, lag: { value: new Vector2() }, gaze: { value: new Vector2() }, clock: { value: 0 }, voice: { value: 0 },
    breath: { value: 0 }, rise: { value: 1 }, hush: { value: 0 }, wave: { value: -1 }, amber: { value: 0 }, mint: { value: 0 }, night: { value: 0 },
  };
  const add = (parent: Group, geometry: BufferGeometry, material: ShaderMaterial, order = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false; mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  };

  const strokes = strokeMaterial(shared), veil = veilMaterial(shared);
  add(figure, coatLines(), strokes);
  add(figure, sheet(64, 40, (u, v) => {
    const y = lerp(HEM, 1.525, v), open = parting(y);
    return coatPoint(lerp(open, TAU - open, u), y).multiply(new Vector3(0.992, 1, 0.992));
  }), veil, 2);
  const legs = new Group();
  figure.add(legs);
  add(legs, legLines(), strokeMaterial(shared, {}, 'LEG'));
  add(legs, merge([-1, 1].map((side) => ({ paint: 0, geometry: sheet(36, 26, (u, v) => legPoint(side, u * TAU, lerp(0.071, 0.46, v))) }))), veilMaterial(shared, {}, 'LEG'), 2);

  // Sleeves are one unit strip each. The shader bends it from the shoulder to the wrist.
  const sleeveLines = new Strokes();
  for (let i = 0; i < 33; i++) {
    const s = 0.035 + (i / 32) * 0.96, ring: Vector3[] = [];
    for (let k = 0; k < 28; k++) ring.push(new Vector3(s, (k / 28) * TAU, 0));
    const trim = i === 32 || i === 29;
    sleeveLines.add(ring, ring, trim || i % 5 === 1 ? 1 : 0, trim ? 0.0055 : 0.0034, 0.0045, true);
  }
  const sleeveGeometry = sleeveLines.build(), sleeveSheet = sheet(24, 28, (u, v) => new Vector3(u, v, 0));
  const shownHand = { value: 1 }, shownHead = { value: 1 }, shownCap = { value: 1 };
  const arms = [1, -1].map((side) => {
    const own = { S: { value: new Vector3(side * 0.172, 1.352, -0.006) }, E: { value: new Vector3() }, W: { value: new Vector3() }, N: { value: new Vector3(0, 0, 1) } };
    const lines = add(figure, sleeveGeometry, strokeMaterial(shared, own, 'ARM'));
    const skin = add(figure, sleeveSheet, veilMaterial(shared, own, 'ARM'), 3);
    const fold = { value: 0.2 }, hand = new Group();
    figure.add(hand);
    add(hand, handGeometry(side), figureMaterial(shared, fold, shownHand, true));
    return { side, own, fold, hand, lines, skin, table: side > 0 ? RIGHT : LEFT, at: new Vector3(), fingers: new Vector3(), palm: new Vector3(), pole: new Vector3(), ready: false };
  });

  const none = { value: 0 };
  add(head, headGeometry(), figureMaterial(shared, none, shownHead));
  add(cap, capGeometry(), figureMaterial(shared, none, shownCap));

  const lifts = [lagoonWorld(), roomWorld(), treeWorld()].map((geometry, i) => {
    const group = new Group(), turntable = new Group(), lamp = { value: 0.6 }, call = { value: 0 }, level = { value: 0.3 };
    figure.add(group);
    group.add(turntable);
    add(turntable, geometry, worldMaterial(shared, lamp, call));
    add(group, new CylinderGeometry(0.15, 0.138, 0.15, 56, 1, true).translate(0, 0.078, 0), shaftMaterial(shared, level, 1.7), 4);
    const light = glow([0x5fd0ff, 0xffb060, 0xffd070][i], 0.4, 0.2);
    light.position.y = 0.06; light.renderOrder = 1;
    group.add(light);
    return { group, turntable, lamp, call, level, light, out: 0, front: 0 };
  });

  const ground = add(root, new PlaneGeometry(0.88, 0.88).rotateX(-Math.PI / 2), floorMaterial(shared), 1);
  // The plane's shader reads its flat coordinates, so keep them before the turn.
  { const p = ground.geometry.getAttribute('position'), flat = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { flat[i * 3] = p.getX(i); flat[i * 3 + 1] = p.getZ(i); } ground.geometry.setAttribute('position', new BufferAttribute(flat, 3)); }
  ground.rotation.x = Math.PI / 2; ground.position.y = 0.004;
  (ground.material as ShaderMaterial).side = DoubleSide;
  const beam = { value: 0.3 };
  add(root, new CylinderGeometry(0.2, 0.4, 0.36, 64, 1, true).translate(0, 0.186, 0), shaftMaterial(shared, beam, 1.5), 4);
  const halo = glow(0xff8a4a, 0.62, 0.2), under = glow(TONE.light, 0.7, 0.2);
  halo.position.set(0, 1.62, -0.14); under.position.set(0, 0.03, 0);
  halo.renderOrder = -1;
  figure.add(halo); root.add(under);

  // ---- motion state
  let ride = 0, first = true, phase = 0, before: Mood = 'idle';
  const lag = new Vector2(), goal = new Vector3(), dir = new Vector3(), mid = new Vector3(), side = new Vector3(), basis = new Matrix4();
  const fingers = new Vector3(), palm = new Vector3(), pole = new Vector3(), held = new Vector4();

  function reach(arm: (typeof arms)[number]) {
    const { S, E, W, N } = arm.own;
    dir.copy(arm.at).sub(S.value);
    const d = Math.min(dir.length(), UPPER + LOWER - 0.004);
    dir.normalize();
    W.value.copy(S.value).addScaledVector(dir, d);
    const along = (d * d + UPPER * UPPER - LOWER * LOWER) / (2 * d), high = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
    mid.copy(arm.pole).addScaledVector(dir, -arm.pole.dot(dir)).normalize();
    E.value.copy(S.value).addScaledVector(dir, along).addScaledVector(mid, high);
    N.value.crossVectors(dir, mid).normalize();
    // The glove starts just inside the cuff.
    arm.hand.position.copy(W.value);
    fingers.copy(arm.fingers).normalize();
    palm.copy(arm.palm).addScaledVector(fingers, -arm.palm.dot(fingers)).normalize();
    side.crossVectors(fingers, palm);
    basis.makeBasis(side, fingers, palm);
    arm.hand.quaternion.setFromRotationMatrix(basis);
    arm.hand.position.addScaledVector(fingers, -0.006);
  }

  function update(f: Frame) {
    const w = f.weight, still = f.reduced, t = still ? 0 : f.time, dt = still ? 0 : f.dt;
    if (f.mood !== before) { phase = 0; before = f.mood; }
    phase = still ? 9 : phase + dt;
    const away = smoothstep(w.unbound, 0.04, 0.96), here = smoothstep(f.presence, 0, 1);
    const rise = here * (1 - away), voice = still ? 0.4 * w.speaking : f.voice, wait = w['needs-you'];
    root.visible = f.presence > 0.002;

    // Cars rest, then all three change floors together. Attention lets a ride finish, then holds it.
    if (first) { ride = still ? 0 : t * 0.15; first = false; }
    const going = ride % 1 > 0.24;
    const calm = clamp(w.listening + wait + w.approved + w.unbound + 0.55 * w.speaking, 0, 1);
    const rate = 0.15 * (1 + 0.75 * w.thinking);
    if (still) ride = w.thinking > 0.5 ? 0.62 : 0;
    else ride += dt * rate * (going ? 1 + 0.5 * calm : 1 - calm);
    const step = Math.floor(ride), move = smoothstep(ride - step, 0.24, 1);
    const swell = Math.sin(Math.PI * smoothstep(move, 0, 1));

    // A person of light has weight too: lean into travel and let the coat follow.
    const vx = still ? 0 : clamp(f.travel.x, -1, 1), vz = still ? 0 : clamp(f.travel.z, -1, 1), speed = Math.min(1, Math.hypot(vx, vz));
    lag.x = dt ? damp(lag.x, -vx * 0.14, 5, dt) : -vx * 0.14;
    lag.y = dt ? damp(lag.y, -vz * 0.14, 5, dt) : -vz * 0.14;
    const breath = Math.sin(t * 1.55), nod = still ? 0 : f.beat;
    figure.position.set(0.006 * Math.sin(t * 0.6), 0.012 * breath * (1 - 0.6 * w.listening) + 0.008, 0);
    figure.rotation.set(0.05 * vz + 0.045 * w.listening + 0.05 * wait + 0.03 * nod * w.approved, 0.12 * Math.sin(t * 0.37) * w.idle + f.look.yaw * (0.4 * w.listening + 0.22 * w.speaking + 0.12 * wait) - 0.12 * w.thinking,
      -0.05 * vx + 0.012 * Math.sin(t * 0.6) + 0.018 * w.thinking - 0.02 * w.listening);
    legs.position.set(lag.x * 0.55, 0.004 * breath, lag.y * 0.55);
    legs.rotation.set(-0.12 * vz + 0.012 * Math.sin(t * 0.9), 0, 0.1 * vx);

    shared.clock.value = t; shared.voice.value = voice; shared.breath.value = breath; shared.rise.value = rise;
    shared.lag.value.copy(lag); shared.hush.value = w.listening; shared.amber.value = wait; shared.mint.value = w.approved; shared.night.value = f.night;
    shared.gaze.value.set(Math.sin(f.look.yaw), Math.cos(f.look.yaw));
    shared.wave.value = w.approved > 0.01 ? (still ? 1.2 : 0.2 + 1.5 * ((phase * 0.55) % 1.35)) : -2;

    held.set(0, 0, 0, 0);
    lifts.forEach((lift, i) => {
      const slot = (i + step) % 3, y = lerp(FLOORS[slot], FLOORS[(slot + 1) % 3], move), outside = slot === 0 ? swell ** 0.62 * (1 - 0.42 * Math.min(1, lag.length() / 0.14)) : 0;
      goal.set(0.392 * outside, y, 0.165 * outside);
      const k = Math.max(0, 1.4 - y);
      goal.x += lag.x * k * k; goal.z += lag.y * k * k;
      // The top car is the one it offers. The other two wait where they are.
      const offered = (slot === 1 && move < 0.5) || (slot === 0 && move >= 0.5) ? 1 : 0;
      lift.front = dt ? damp(lift.front, offered * wait, 9, dt) : offered * wait;
      goal.lerp(mid.set(0, 1.012 + 0.008 * breath, 0.335), lift.front);
      goal.y += 0.006 * Math.sin(t * 1.1 + i * 2.1) + 0.02 * nod * w.approved;
      // Away, they park one above another over the floor plate.
      goal.lerp(mid.set(0, 0.125 + i * 0.215 + 0.004 * Math.sin(t * 0.8 + i), 0), away);
      goal.y = lerp(0.03 + 0.05 * i, goal.y, here);
      lift.group.position.copy(goal);
      lift.group.scale.setScalar(Math.max(0.0001, smoothstep(here, 0.02 + i * 0.1, 0.45 + i * 0.1)));
      lift.turntable.rotation.y = i === 2 ? t * 0.16 : 0.3 * Math.sin(t * 0.23 + i * 1.7) - (i === 1 ? 0.1 : 0);
      const inside = (1 - smoothstep(Math.hypot(goal.x, goal.z), 0.05, 0.3)) * (1 - lift.front);
      cars[i].set(goal.y + 0.062, inside * (1 - 0.3 * w.listening) * smoothstep(rise, 0.5, 1), smoothstep(here, 0, 0.3));
      const glowUp = 0.62 + 0.09 * Math.sin(t * 1.3 + i * 2) + 0.75 * voice + 0.4 * w.approved + 0.35 * lift.front - 0.34 * away;
      lift.lamp.value = glowUp; lift.call.value = 0.25 + 0.75 * lift.front;
      lift.level.value = (0.05 + 0.1 * glowUp + 0.08 * lift.front) * here;
      lift.light.material.opacity = (0.05 + 0.09 * glowUp) * here;
      if (slot === 0) held.set(goal.x, goal.y, goal.z, outside * smoothstep(goal.y, 0.72, 0.9) * w.idle);
    });

    // Hands: blend the written poses, then let the right palm take the passing car.
    for (const arm of arms) {
      goal.set(0, 0, 0); fingers.set(0, 0, 0); palm.set(0, 0, 0); pole.set(0, 0, 0);
      let fold = 0;
      for (const mood of MOOD_LIST) {
        const k = w[mood], q = arm.table[mood];
        goal.addScaledVector(q.wrist, k); fingers.addScaledVector(q.fingers, k); palm.addScaledVector(q.palm, k); pole.addScaledVector(q.pole, k);
        fold += q.fold * k;
      }
      const talk = still ? 0 : w.speaking;
      goal.x += arm.side * 0.022 * talk * Math.sin(t * 1.9 + arm.side); goal.y += talk * (0.03 * Math.sin(t * 2.3 + arm.side * 0.9) + 0.03 * voice);
      goal.y += 0.006 * breath * w.idle; goal.z -= 0.05 * speed * w.idle;
      if (arm.side > 0 && held.w > 0) {
        goal.lerp(mid.set(held.x - 0.03, held.y - 0.036, held.z - 0.085), held.w);
        fold = lerp(fold, 0.05, held.w);
      }
      const ease = arm.ready && dt ? 1 - Math.exp(-11 * dt) : 1;
      arm.at.lerp(goal, ease); arm.fingers.lerp(fingers, ease); arm.palm.lerp(palm, ease); arm.pole.lerp(pole, ease);
      arm.fold.value = lerp(arm.fold.value, fold, ease);
      arm.ready = true;
      reach(arm);
      arm.hand.visible = rise > 0.86; arm.lines.visible = arm.skin.visible = rise > 0.7;
    }
    shownHand.value = smoothstep(rise, 0.86, 1); shownHead.value = smoothstep(rise, 0.66, 1);
    head.visible = rise > 0.66;
    legs.visible = rise > 0.02;

    const look = 0.2 * w.idle + 0.85 * w.listening + 0.6 * w.speaking + 0.5 * wait + 0.4 * w.approved;
    // At rest it watches the car on its hand.
    const watch = held.w * w.idle;
    head.position.set(0.002, 1.482, -0.004);
    head.scale.setScalar(1.07);
    head.rotation.set(f.look.pitch * look + 0.03 + 0.1 * w.thinking + 0.13 * wait + 0.14 * nod * w.approved + 0.06 * w.listening + 0.09 * watch - 0.05 * voice,
      f.look.yaw * look * 0.7 + 0.38 * w.idle * (1 - watch) + 0.63 * watch - 0.2 * w.thinking + 0.05 * Math.sin(t * 0.43), -0.13 * w.listening + 0.06 * w.thinking - 0.03 * wait + 0.012 * breath, 'YXZ');
    // The cap is worn slightly to one side. Off duty, it waits on top of the stack.
    mid.set(0.007, 0.212, -0.016).applyEuler(head.rotation).add(head.position);
    const lifted = 1 - rise;
    cap.position.copy(mid).lerp(goal.set(0, 0.735 + 0.012 * Math.sin(t * 0.9), 0), smoothstep(lifted, 0, 0.5));
    cap.rotation.set(head.rotation.x - 0.1, head.rotation.y, head.rotation.z - 0.17, 'YXZ');
    cap.rotation.y += lifted * 0.4;
    shownCap.value = smoothstep(here, 0.12, 0.42); cap.visible = here > 0.12;
    cap.scale.set(1.08, 0.84, 1.08);

    halo.material.opacity = 0.2 * smoothstep(rise, 0.7, 1) + 0.12 * voice;
    under.material.opacity = (0.14 + 0.14 * rise) * here;
    beam.value = (0.06 + 0.1 * rise + 0.08 * voice) * here;
  }
  return { root, update };
}
