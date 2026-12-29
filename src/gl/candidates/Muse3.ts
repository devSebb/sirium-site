import {
  BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh,
  MeshPhysicalMaterial, OctahedronGeometry, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector3, Vector4, type Material, type MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { PI, sin, cos, min, max, sqrt, abs, exp, hypot } = Math;
const tau = 2 * PI;
const unit = (x: number) => max(0, min(1, x));
function ease(x: number) {
  const k = unit(x);
  return k * k * (3 - 2 * k);
}
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
function joint(parent: Group, x = 0, y = 0, z = 0) {
  const j = new Group();
  j.position.set(x, y, z);
  parent.add(j);
  return j;
}
function mount(parent: Group, m: Material, ...pieces: BufferGeometry[]) {
  for (const g of pieces) g.deleteAttribute('uv');
  const mesh = new Mesh(pieces.length === 1 ? pieces[0] : mergeGeometries(pieces), m);
  parent.add(mesh);
  return mesh;
}
const orb = (x: number, y: number, z: number, a: number, b = a, c = a) =>
  new SphereGeometry(1, 32, 20).scale(a, b, c).translate(x, y, z);
const ring = (r: number, d: number) => new TorusGeometry(r, d, 8, 64);
const gem = (x: number, y: number, z: number, w: number, h: number) =>
  new OctahedronGeometry(1).scale(w, h, w).translate(x, y, z).setIndex(Array.from({ length: 24 }, (_, i) => i));
const wire = (path: Vector3[], r: number, n = 32) =>
  new TubeGeometry(new CatmullRomCurve3(path), n, r, 7, false);

function skin(n: number, rows: number, point: (angle: number, t: number) => Vector3) {
  const pos = new Float32Array((rows + 1) * n * 3);
  const index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + (i + 1) % n;
      point(i * tau / n, j / rows).toArray(pos, 3 * a);
      if (j) index.push(a - n, b - n, b, a - n, b, a);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// Tapered locks. Cross-sections follow the spine in the picture plane,
// with separate control of width and depth at each knot.
type Knot = [number, number, number, number, number?];
function lock(knots: Knot[], steps = 32, flute = 0) {
  const path = new CatmullRomCurve3(knots.map(([x, y, z]) => V(x, y, z)), false, 'catmullrom');
  const widths = new CatmullRomCurve3(knots.map(([, , , w, d]) => V(w, d ?? w, 0)), false, 'catmullrom');
  const p = V(), tangent = V(), size = V();
  return skin(20, steps, (a, t) => {
    if (a === 0) {
      path.getPoint(t, p);
      path.getTangent(t, tangent);
      tangent.z = 0;
      tangent.normalize();
      widths.getPoint(t, size);
    }
    const f = 1 + flute * cos(a * 6 + t * 2);
    const w = max(0.00001, size.x) * f * sin(a);
    return V(p.x + w * tangent.y, p.y - w * tangent.x, p.z + max(0.00001, size.y) * f * cos(a));
  });
}
function star(r: number) {
  return skin(12, 16, (a, t) => {
    const w = r * (0.03 + 0.61 * (1 - abs(2 * t - 1)) ** 3);
    return V(w * sin(a), r * (2 * t - 1), w * cos(a));
  });
}

// ---------------------------------------------------------------- strands
// Hair and sleeves are drawn along simulated strands. A strand is five nodes on
// springs that soften towards the tip. The pose moves the goals, the head and body
// drag the nodes, and everything that hangs off them arrives late and overshoots.
const NODES = 5;
const smooth = (a: number, b: number, x: number) => ease((x - a) / (b - a));
/** Catmull-Rom weights, and their derivative, for one point along five nodes. */
function basis(t: number): [number[], number[]] {
  const x = min(t, 0.99999) * (NODES - 1), k = Math.floor(x), f = x - k;
  const w = [
    [-0.5 * f + f * f - 0.5 * f ** 3, -0.5 + 2 * f - 1.5 * f * f],
    [1 - 2.5 * f * f + 1.5 * f ** 3, -5 * f + 4.5 * f * f],
    [0.5 * f + 2 * f * f - 1.5 * f ** 3, 0.5 + 4 * f - 4.5 * f * f],
    [-0.5 * f * f + 0.5 * f ** 3, -f + 1.5 * f * f],
  ];
  const value = Array<number>(NODES).fill(0), slope = Array<number>(NODES).fill(0);
  const add = (i: number, m: number, [a, b]: number[]) => { value[i] += m * a; slope[i] += m * b; };
  w.forEach((pair, j) => {
    const i = k + j - 1;
    // Past either end, continue the last segment in a straight line.
    if (i < 0) { add(0, 2, pair); add(1, -1, pair); }
    else if (i >= NODES) { add(NODES - 1, 2, pair); add(NODES - 2, -1, pair); }
    else add(i, 1, pair);
  });
  return [value, slope];
}

const q = V();
class Strand {
  readonly node = Array.from({ length: NODES }, () => V());
  readonly goal = Array.from({ length: NODES }, () => V());
  private readonly speed = Array.from({ length: NODES }, () => V());
  /** Which way the broad face looks: a fixed direction, or away from the head's own axis. */
  readonly face = V(0, 0, 1);
  wrap = 0;
  /** Depth of the axis it wraps around, so front locks keep their glaze to the front at the parting. */
  axis = 0;
  /** 0 hides it: a sleeve narrows to nothing as it goes back into its socket. */
  body = 1;
  /** 1 when a raised arm lets its sleeve fall to the elbow. */
  slide = 0;
  constructor(readonly girth: number, private readonly k = [0, 190, 125, 82, 58], private readonly free = 0.92) {}
  /** `carry` takes last frame's local space to this frame's, so a turn leaves the tips behind. */
  step(dt: number, carry: Matrix4, frame: Matrix4, back: Matrix4, skull: boolean, floor: number) {
    const { node, goal, speed } = this;
    for (let i = 0; i < NODES; i++) {
      const p = node[i], g = goal[i], v = speed[i];
      if (dt <= 0 || i === 0) {
        p.copy(g);
        v.set(0, 0, 0);
      } else {
        q.copy(p).applyMatrix4(carry);
        p.lerp(q, this.free * i / (NODES - 1));
        const k = this.k[i], c = 1.02 * sqrt(k), h = min(dt, 1 / 30) / 2;
        for (let n = 0; n < 2; n++) {
          v.x += (k * (g.x - p.x) - c * v.x) * h;
          v.y += (k * (g.y - p.y) - c * v.y) * h;
          v.z += (k * (g.z - p.z) - c * v.z) * h;
          p.addScaledVector(v, h);
        }
        // Elastic, but never a rubber band.
        const want = g.distanceTo(goal[i - 1]), is = p.distanceTo(node[i - 1]);
        const keep = max(0.8 * want, min(1.22 * want, is));
        if (is > 1e-5) p.sub(node[i - 1]).multiplyScalar(keep / is).add(node[i - 1]);
        if (skull && i > 1) {
          q.set(p.x, p.y - 0.03, p.z + 0.01);
          const d = q.length();
          if (d < 0.228) p.addScaledVector(q, 0.228 / max(d, 1e-3) - 1);
        }
      }
      if (i === 0) continue;
      // The envelope the hall gives every Steward.
      q.copy(p).applyMatrix4(frame);
      const r = hypot(q.x, q.z), limit = 0.577 - this.girth * (0.72 - 0.17 * i);
      const top = 1.822 - this.girth * [0, 1, 0.95, 0.62, 0.1][i];
      if (r > limit || q.y > top || q.y < floor) {
        q.x *= min(1, limit / r);
        q.z *= min(1, limit / r);
        q.y = max(floor, min(q.y, top));
        p.copy(q.applyMatrix4(back));
      }
    }
  }
  at(t: number, target: Vector3) {
    const [w] = basis(t);
    target.set(0, 0, 0);
    for (let i = 0; i < NODES; i++) target.addScaledVector(this.node[i], w[i]);
    return target;
  }
}

/** Points round a cross-section: position and normal in the unit (width, depth) plane, and 0 under / 1 over. */
type Outline = [number, number, number, number, number][];
function outline(over: (u: number) => number, under: (u: number) => number, n: number, m: number): Outline {
  const out: Outline = [];
  const side = (f: (u: number) => number, count: number, dir: number) => {
    for (let i = 0; i <= count; i++) {
      const u = dir * (2 * i / count - 1), e = 0.02;
      const a = max(-1, u - e), b = min(1, u + e);
      const slope = max(-1.1, min(1.1, (f(b) - f(a)) / (b - a))), l = hypot(slope, 1);
      out.push([u, f(u), -dir * slope / l, dir / l, dir > 0 ? 1 : 0]);
    }
  };
  side(over, n, 1);
  side(under, m, -1);
  // Both faces share one sideways normal on the edge, so it never draws a dark hairline.
  return out.map(([u, d, nu, nd, o]) => !o && abs(u) > 0.98 ? [u, d, u * 0.98, 0.2, o] : [u, d, nu, nd, o]);
}
// A blade of hair: a carved ridge, three combed grooves and a knife edge.
const BLADE = outline(
  u => (1 - u * u) ** 0.72 * (0.88 + 0.12 * cos(u * 13)) + 0.1 * exp(-((u / 0.16) ** 2)),
  u => -0.42 * (1 - u * u), 18, 4,
);
const ROUND: Outline = Array.from({ length: 9 }, (_, i) => {
  const a = tau * i / 8;
  return [sin(a), cos(a), sin(a), cos(a), 1];
});

interface Piece {
  strand: Strand;
  shape: Outline;
  width(t: number): number;
  depth(t: number): number;
  /** Shift across the blade, in blade widths. */
  shift?(t: number): number;
  tint?(t: number, over: number): Color;
  /** Width once the sleeve has slid down. */
  slid?(t: number): number;
  /** How far the open end hangs. */
  hang?: number;
  from?: number;
  to?: number;
}
const T = V(), N = V(), W = V(), D = V(), P = V();
function weave(parent: Group, m: Material, pieces: Piece[], rows: number, fixed: BufferGeometry[] = []) {
  const color: number[] = [], comb: number[] = [], index: number[] = [];
  let count = 0;
  const plan = pieces.map((piece, seed) => {
    const { shape, from = 0, to = 1, tint } = piece, n = shape.length, first = count;
    const lines = Array.from({ length: rows + 1 }, (_, j) => {
      const t = from + (to - from) * j / rows, [w, s] = basis(t);
      const width = piece.width(t), depth = piece.depth(t), shift = piece.shift?.(t) ?? 0;
      shape.forEach(([u, , , , over]) => {
        (tint?.(t, abs(u) > 0.98 ? 1 : over) ?? new Color(1, 1, 1)).toArray(color, color.length);
        comb.push(u, t, seed + 0.25 + over * 0.5);
      });
      return { w, s, width, depth, shift, loose: smooth(0.42, 1, t), slid: piece.slid?.(t) ?? width, loose2: t < 0.67 ? smooth(0.3, 0.66, t) : 0 };
    });
    for (let j = 0; j < rows; j++) for (let i = 0; i < n - 1; i++) {
      const a = first + j * n + i;
      index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    }
    count += (rows + 1) * n;
    return { ...piece, first, lines };
  });
  let size = count;
  for (const g of fixed) size += g.getAttribute('position').count;
  const pos = new Float32Array(3 * size), nor = new Float32Array(3 * size);
  let o = count;
  for (const g of fixed) {
    const gp = g.getAttribute('position'), gn = g.getAttribute('normal'), gi = g.getIndex()!;
    pos.set(gp.array, 3 * o);
    nor.set(gn.array, 3 * o);
    for (let i = 0; i < gp.count; i++) {
      const under = 1 - ease((gp.getY(i) - 0.1) / 0.11);
      new Color(TONE.ceramic).lerp(new Color(0x3a2a66), under).toArray(color, color.length);
      comb.push(3 * Math.atan2(gp.getX(i), gp.getZ(i)), 0.3, -1);
    }
    for (let i = 0; i < gi.count; i++) index.push(o + gi.getX(i));
    o += gp.count;
  }
  const geo = new BufferGeometry();
  const position = new Float32BufferAttribute(pos, 3), normal = new Float32BufferAttribute(nor, 3);
  position.array = pos;
  normal.array = nor;
  geo.setAttribute('position', position);
  geo.setAttribute('normal', normal);
  geo.setAttribute('color', new Float32BufferAttribute(color, 3));
  geo.setAttribute('comb', new Float32BufferAttribute(comb, 3));
  geo.setIndex(index);
  const mesh = new Mesh(geo, m);
  mesh.frustumCulled = false;
  parent.add(mesh);
  return () => {
    for (const { strand, shape, lines, first, hang = 0 } of plan) {
      const { node, face, wrap, body, axis, slide } = strand;
      let k = 3 * first;
      for (const { w, s, width: worn, depth: thick, shift, loose: open, slid, loose2 } of lines) {
        const width = worn + (slid - worn) * slide, depth = thick + (slid * 0.95 - thick) * slide;
        const loose = open + (loose2 - open) * slide;
        P.set(0, 0, 0);
        T.set(0, 0, 0);
        for (let i = 0; i < NODES; i++) {
          P.addScaledVector(node[i], w[i]);
          T.addScaledVector(node[i], s[i]);
        }
        T.normalize();
        const r = wrap / max(0.05, hypot(P.x, P.z - axis));
        N.set(face.x * (1 - wrap) + P.x * r, face.y * (1 - wrap) + 0.001, face.z * (1 - wrap) + (P.z - axis) * r + 0.001);
        W.crossVectors(T, N).normalize();
        D.crossVectors(W, T);
        P.addScaledVector(W, shift);
        const iw = 1 / max(width, 1e-4), id = 1 / max(depth, 1e-4);
        for (const [u, d, nu, nd] of shape) {
          const a = u * width * body, b = d * depth * body;
          let x = nu * iw, y = nd * id;
          const l = 1 / max(1e-6, hypot(x, y));
          x *= l;
          y *= l;
          let slip = 0, drop = 0;
          if (hang && loose) {
            // The lower lip of the cuff pours down, and the hem runs in soft waves.
            const low = max(0, -(W.y * u + D.y * d));
            drop = hang * body * loose * low ** 1.4;
            slip = 0.016 * body * loose * cos(3 * Math.atan2(u, d) + 0.6);
          }
          pos[k] = P.x + W.x * a + D.x * b + T.x * slip;
          nor[k++] = W.x * x + D.x * y;
          pos[k] = P.y + W.y * a + D.y * b + T.y * slip - drop;
          // The hall's labels start here. Pool the silk rather than dip behind them.
          if (hang && pos[k] < -0.35) pos[k] = -0.35 + 0.3 * (pos[k] + 0.35);
          nor[k++] = W.y * x + D.y * y;
          pos[k] = P.z + W.z * a + D.z * b + T.z * slip;
          nor[k++] = W.z * x + D.z * y;
        }
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  };
}

// ---------------------------------------------------------------- hair poses
// Head space, centimetres, for the +X side. Each row is five nodes, root to tip.
// The whole hairstyle is the actor: eaves, a pricked ear, an onion dome, a gull's
// wing, hanging ears, a sunburst and a shut bud.
type Pose = 'rest' | 'ear' | 'lop' | 'dome' | 'gull' | 'plead' | 'burst' | 'bud';
interface Blade { cap?: boolean; width: number; depth: number; face: [number, number, number]; tail?: boolean; pose: Partial<Record<Pose, number[]>> & { rest: number[] } }
const WING: Blade[] = [
  { width: 0.1, depth: 0.085, face: [0, 0.25, 1], pose: {
    rest: [4, 17, -6, 17, 23, -6, 31, 21, -4, 43, 23, -1, 53, 33, 2],
    ear: [4, 17, -6, 13, 27, -5, 19, 34, -2, 25, 38, 3, 32, 41, 9],
    lop: [4, 17, -6, 17, 18, -6, 29, 10, -4, 38, 0, -1, 47, -3, 2],
    dome: [8, 22, -6, 12, 27, -6, 10, 35, -5, 5, 42, -5, 2, 50, -4],
    gull: [4, 17, -6, 17, 23, -5, 31, 24, -2, 44, 19, 2, 54, 8, 6],
    plead: [4, 17, -6, 18, 19, -5, 28, 9, -2, 32, -5, 2, 38, -16, 6],
    burst: [4, 17, -6, 15, 26, -5, 28, 33, -3, 41, 39, 0, 52, 44, 2],
    bud: [4, 17, -6, 21, 16, -2, 25, 1, 4, 19, -16, 11, 5, -29, 15],
  } },
  { width: 0.082, depth: 0.074, face: [0, 0.1, 1], pose: {
    rest: [7, 14, -1, 19, 16, 1, 32, 11, 3, 43, 11, 5, 54, 20, 7],
    ear: [7, 14, -1, 19, 20, 1, 28, 26, 5, 35, 30, 10, 42, 33, 15],
    lop: [7, 14, -1, 18, 10, 2, 28, 0, 4, 35, -10, 6, 43, -14, 8],
    dome: [17, 14, 2, 18, 22, 3, 14, 30, 3, 8, 38, 2, 2, 45, 2],
    gull: [7, 14, -1, 19, 15, 2, 33, 14, 5, 45, 7, 8, 53, -4, 11],
    plead: [7, 14, -1, 18, 11, 2, 25, 0, 5, 27, -12, 9, 32, -21, 12],
    burst: [7, 14, -1, 19, 18, 1, 32, 21, 2, 45, 24, 4, 56, 27, 5],
    bud: [7, 14, -1, 20, 12, 9, 20, -2, 17, 13, -16, 21, 3, -26, 21],
  } },
  { width: 0.06, depth: 0.056, face: [0, 0, 1], pose: {
    rest: [10, 10, 3, 19, 7, 7, 29, 2, 9, 38, 0, 10, 47, 8, 9],
    ear: [10, 10, 3, 21, 12, 7, 31, 15, 11, 38, 18, 15, 45, 22, 19],
    lop: [10, 10, 3, 18, 3, 8, 25, -7, 10, 31, -15, 11, 38, -17, 11],
    dome: [12, 19, 9, 13, 24, 9, 11, 30, 7, 7, 36, 5, 4, 42, 4],
    gull: [10, 10, 3, 20, 7, 8, 32, 3, 11, 42, -4, 13, 48, -13, 15],
    plead: [10, 10, 3, 17, 3, 8, 22, -7, 11, 23, -16, 14, 27, -23, 16],
    burst: [10, 10, 3, 21, 10, 6, 33, 10, 8, 45, 10, 9, 56, 11, 9],
    bud: [10, 10, 3, 17, 6, 15, 16, -5, 23, 9, -15, 25, 1, -23, 23],
  } },
  { width: 0.095, depth: 0.075, face: [0, 0.3, -1], pose: {
    rest: [5, 15, -12, 17, 18, -17, 29, 14, -20, 38, 13, -21, 46, 21, -20],
    ear: [5, 15, -12, 14, 25, -16, 19, 34, -14, 22, 40, -9, 25, 45, -2],
    lop: [5, 15, -12, 16, 12, -18, 27, 3, -20, 34, -7, -20, 41, -11, -19],
    dome: [13, 16, -14, 15, 23, -15, 13, 31, -13, 7, 39, -10, 2, 47, -7],
    gull: [5, 15, -12, 17, 17, -17, 29, 15, -19, 40, 9, -20, 47, -1, -20],
    plead: [5, 15, -12, 17, 14, -18, 25, 4, -19, 29, -9, -18, 34, -19, -17],
    burst: [5, 15, -12, 15, 23, -16, 26, 29, -19, 37, 35, -21, 46, 41, -22],
    bud: [5, 15, -12, 20, 12, -16, 23, -4, -15, 19, -20, -11, 7, -32, -7],
  } },
  // The glazed violet eave under them all. It carries the gilt edge and the pendant.
  { width: 0.098, depth: 0.066, face: [0, 0, 1], pose: {
    rest: [6, 8, -8, 18, 8, -8, 30, 1, -6, 40, 0, -3, 49, 9, 0],
    ear: [6, 8, -8, 20, 11, -8, 32, 14, -4, 41, 18, 2, 48, 24, 8],
    lop: [6, 8, -8, 18, 4, -8, 28, -6, -5, 36, -14, -2, 43, -17, 1],
    dome: [8, 20, -8, 10, 26, -8, 8, 31, -7, 5, 35, -6, 4, 39, -5],
    gull: [6, 8, -8, 19, 8, -8, 32, 5, -5, 43, -2, -2, 50, -12, 2],
    plead: [6, 8, -8, 18, 5, -7, 26, -6, -4, 30, -18, 0, 36, -25, 4],
    burst: [6, 8, -8, 19, 5, -8, 31, 3, -6, 43, -1, -4, 53, -6, -3],
    bud: [6, 8, -8, 22, 8, -7, 26, -6, -2, 23, -22, 6, 12, -33, 11],
  } },
  // The back of the roof: two swept tails, so the profile has a silhouette of its own.
  { width: 0.085, depth: 0.066, face: [0.5, 1, 0], tail: true, pose: {
    rest: [3, 20, -10, 5, 21, -23, 6, 14, -34, 7, 11, -42, 9, 19, -49],
    ear: [3, 20, -10, 5, 22, -23, 6, 18, -34, 7, 20, -42, 9, 28, -48],
    lop: [3, 20, -10, 5, 22, -23, 6, 16, -34, 7, 14, -42, 9, 20, -48],
    dome: [4, 20, -17, 6, 26, -19, 5, 33, -16, 3, 40, -12, 0, 48, -7],
    gull: [3, 20, -10, 5, 18, -21, 6, 6, -26, 7, -7, -27, 11, -17, -26],
    plead: [3, 20, -10, 5, 19, -23, 6, 8, -33, 7, -4, -38, 9, -14, -40],
    burst: [3, 20, -10, 6, 26, -20, 9, 33, -30, 12, 39, -38, 14, 44, -43],
    bud: [3, 20, -10, 5, 16, -22, 6, 0, -26, 5, -17, -22, 2, -31, -15],
  } },
  { width: 0.082, depth: 0.05, face: [0.4, 1, -0.7], tail: true, pose: {
    rest: [5, 12, -16, 8, 5, -26, 9, -6, -32, 10, -12, -38, 12, -9, -46],
    dome: [8, 14, -20, 9, 21, -21, 8, 29, -19, 5, 36, -14, 1, 43, -9],
    gull: [5, 12, -16, 8, 3, -25, 10, -9, -26, 12, -19, -25, 17, -26, -24],
    plead: [5, 12, -16, 8, 3, -26, 9, -9, -31, 10, -20, -34, 12, -29, -36],
    burst: [5, 12, -16, 9, 12, -27, 12, 12, -37, 15, 13, -45, 17, 16, -50],
    bud: [5, 12, -16, 9, 4, -23, 10, -10, -23, 8, -23, -17, 3, -33, -11],
  } },
  // Sidelock.
  { width: 0.042, depth: 0.03, face: [0.3, 0, 1], pose: {
    rest: [15, 11, 7, 20, 3, 11, 20.5, -6, 13, 20, -14, 13, 24, -21, 13],
    gull: [15, 11, 7, 20, 3, 11, 23, -5, 13, 27, -11, 13, 34, -12, 12],
    plead: [15, 11, 7, 19, 2, 11, 18, -8, 14, 16, -16, 15, 17, -23, 16],
    burst: [15, 11, 7, 21, 4, 11, 26, -3, 12, 32, -7, 12, 40, -6, 11],
    bud: [15, 11, 7, 18, 0, 13, 16, -10, 17, 12, -18, 17, 6, -24, 16],
  } },
  // Cap locks: combed from the parting over the temple, the ear and the back of the head.
  { width: 0.088, depth: 0.034, face: [1, 0.6, 0.3], cap: true, pose: {
    rest: [1, 24, -1, 14, 22, 0, 23, 11, 1, 25, -1, 1, 28, -12, 2],
    dome: [13, -9, 2, 24.5, 4, 3, 22, 17, 1, 13, 25, -1, 4, 29, -3],
    bud: [1, 24, -1, 14, 22, 0, 23, 11, 1, 24, -2, 3, 18, -15, 8],
  } },
  { width: 0.096, depth: 0.034, face: [1, 0.6, -0.3], cap: true, pose: {
    rest: [1, 24.5, -5, 14, 22, -8, 23, 11, -10, 24.5, -2, -10, 27, -14, -9],
    dome: [12, -10, -6, 24, 2, -10, 22, 15, -10, 13, 24, -8, 4, 29, -6],
    bud: [1, 24.5, -5, 14, 22, -8, 23, 11, -10, 24, -2, -9, 17, -18, -4],
  } },
  { width: 0.1, depth: 0.034, face: [0.6, 0.6, -1], cap: true, pose: {
    rest: [1, 24.5, -8, 9, 21, -17, 14, 10, -22, 16, -3, -21, 19, -15, -19],
    dome: [6, -12, -12, 14, 2, -21, 13, 14, -21, 8, 23, -15, 2, 29, -8],
  } },
  { width: 0.066, depth: 0.04, face: [0.4, 0, -1], pose: {
    rest: [8, 7, -20, 11, -4, -23, 12, -12, -22, 14, -18, -21, 19, -22, -21],
    bud: [8, 7, -20, 11, -4, -22, 11, -12, -20, 9, -19, -17, 6, -24, -14],
  } },
];
const FRINGE: Blade[] = [
  { width: 0.07, depth: 0.042, face: [-0.5, 0.5, 1], pose: { rest: [1, 24, 0, -9, 20.5, 11, -15, 12, 17, -19, 6, 16.5, -24, 0, 14] } },
  { width: 0.066, depth: 0.042, face: [0.5, 0.5, 1], pose: { rest: [5, 23.5, 1, 12, 19.5, 11, 17, 12, 16, 20, 6, 16, 24, 2, 14] } },
  { width: 0.038, depth: 0.03, face: [-0.3, 0.5, 1], pose: { rest: [2, 24, 4, -5, 20, 16, -9, 14, 20.5, -11.5, 9.5, 21, -13, 5, 20.5] } },
  { width: 0.036, depth: 0.03, face: [0.3, 0.5, 1], pose: { rest: [6, 23, 5, 8.5, 18, 15, 10.5, 12.5, 19.5, 12, 8, 20.5, 12, 4.5, 20.5] } },
  { width: 0.07, depth: 0.042, face: [0, 0.5, 1], pose: { rest: [4, 24.5, -2, 4, 23.5, 10, 1, 18, 18.5, -1, 11.5, 22, 0, 5.5, 22.5] } },
  // The fall down the middle of the back.
  { width: 0.112, depth: 0.045, face: [0, 0.4, -1], cap: true, pose: {
    rest: [0, 25, -7, 0, 17, -24, 0, 3, -28, 0, -10, -27, 0, -20, -29],
    dome: [0, -12, -11, 0, 3, -24, 0, 15, -23, 0, 25, -15, 0, 29, -8],
    bud: [0, 25, -7, 0, 17, -24, 0, 2, -28, 0, -13, -24, 0, -28, -17],
    burst: [0, 25, -7, 0, 17, -24, 0, 3, -29, 0, -8, -31, 0, -14, -36],
  } },
  // One stray lock at the crown. It pricks, droops and salutes.
  { width: 0.024, depth: 0.018, face: [0, 0.3, 1], pose: {
    rest: [1, 24, -4, 1, 31, -6, 4, 36, -5, 9, 37, -1, 13, 34, 3],
    ear: [1, 24, -4, 0, 31, -5, 1, 37, -4, 4, 41, -2, 9, 43, 1],
    dome: [1, 24, -4, 1, 33, -3, 1, 42, -2, 4, 50, 0, 10, 50, 3],
    gull: [1, 24, -4, 0, 31, -5, 2, 37, -3, 7, 41, 1, 13, 41, 5],
    plead: [1, 24, -4, 2, 30, -2, 5, 32, 4, 8, 29, 10, 9, 24, 14],
    burst: [1, 24, -4, 1, 30, -4, 1, 36, -4, 1, 41, -3, 2, 46, -2],
    bud: [1, 24, -4, 1, 29, -3, 3, 30, 3, 5, 27, 9, 6, 23, 13],
  } },
];
const WRAP: Record<Pose, number> = { rest: 0.12, ear: 0.1, lop: 0.15, dome: 0.92, gull: 0.1, plead: 0.4, burst: 0.08, bud: 1 };
const HAIR: Record<Mood, [Pose, Pose]> = {
  idle: ['rest', 'rest'], listening: ['lop', 'ear'], thinking: ['dome', 'dome'], speaking: ['gull', 'gull'],
  'needs-you': ['plead', 'plead'], approved: ['burst', 'burst'], unbound: ['bud', 'bud'],
};

// ---------------------------------------------------------------- arm poses
// Body space, metres, mirrored for -X. Fingers point along `f`, the palm looks along `p`.
interface Arm { hand: number[]; elbow: number[]; f: number[]; p: number[]; curl: number; tail: number[] }
const REST: Arm = {
  hand: [0.112, -0.225, 0.196], elbow: [0.272, -0.165, 0.075], f: [-0.8, -0.5, 0.12], p: [-0.1, 0.1, -1], curl: 0.3,
  tail: [0.315, -0.225, 0.045, 0.345, -0.3, -0.005, 0.335, -0.365, -0.07, 0.4, -0.385, -0.12],
};
const ARMS: Record<Mood, [Arm, Arm]> = {
  idle: [REST, REST],
  unbound: [REST, REST],
  listening: [{
    hand: [0.118, -0.075, 0.172], elbow: [0.275, -0.18, 0.11], f: [-0.93, 0.3, 0.05], p: [0, 0.05, -1], curl: 0.25,
    tail: [0.3, -0.25, 0.09, 0.305, -0.32, 0.05, 0.28, -0.375, 0, 0.32, -0.395, -0.05],
  }, {
    hand: [0.345, 0.115, 0.17], elbow: [0.4, -0.1, 0.1], f: [0.02, 0.97, 0.2], p: [-0.55, -0.1, 0.8], curl: 0.42,
    tail: [0.44, -0.19, 0.07, 0.445, -0.28, 0.02, 0.41, -0.35, -0.04, 0.44, -0.385, -0.1],
  }],
  thinking: [{
    hand: [0.07, 0.0, 0.258], elbow: [0.245, -0.17, 0.18], f: [-0.2, 0.95, 0.12], p: [-0.35, 0.05, -0.92], curl: 0.62,
    tail: [0.37, -0.23, 0.06, 0.4, -0.19, -0.13, 0.25, -0.13, -0.33, -0.03, -0.1, -0.4],
  }, {
    hand: [0.0, -0.17, 0.225], elbow: [0.262, -0.2, 0.12], f: [-0.98, 0.12, -0.02], p: [0, 0.25, -0.95], curl: 0.35,
    tail: [0.38, -0.28, 0.03, 0.38, -0.32, -0.16, 0.21, -0.3, -0.34, -0.06, -0.26, -0.39],
  }],
  speaking: [{
    hand: [0.385, -0.215, 0.24], elbow: [0.29, -0.13, 0.09], f: [0.72, -0.25, 0.6], p: [0.1, 0.9, 0.4], curl: 0.16,
    tail: [0.43, -0.16, 0, 0.52, -0.06, -0.08, 0.545, 0.06, -0.12, 0.46, 0.15, -0.13],
  }, {
    hand: [0.465, -0.035, 0.2], elbow: [0.33, -0.12, 0.085], f: [0.72, 0.62, 0.3], p: [-0.35, 0.35, 0.87], curl: 0.08,
    tail: [0.445, -0.185, 0.05, 0.525, -0.24, -0.02, 0.53, -0.33, -0.08, 0.42, -0.385, -0.11],
  }],
  'needs-you': [{
    hand: [0.2, -0.235, 0.335], elbow: [0.29, -0.205, 0.15], f: [-0.3, 0.86, 0.42], p: [-0.86, -0.3, -0.1], curl: 0.6,
    tail: [0.36, -0.22, 0.04, 0.43, -0.2, -0.12, 0.44, -0.11, -0.26, 0.38, 0.02, -0.35],
  }, {
    hand: [0.2, -0.235, 0.335], elbow: [0.29, -0.205, 0.15], f: [-0.3, 0.86, 0.42], p: [-0.86, -0.3, -0.1], curl: 0.6,
    tail: [0.36, -0.22, 0.04, 0.43, -0.2, -0.12, 0.44, -0.11, -0.26, 0.38, 0.02, -0.35],
  }],
  approved: [{
    hand: [0.33, 0.49, 0.1], elbow: [0.42, 0.17, 0.09], f: [-0.12, 0.97, 0.05], p: [-0.5, 0.05, 0.86], curl: 0.2,
    tail: [0.5, 0.07, 0.03, 0.55, -0.06, -0.03, 0.5, -0.18, -0.08, 0.38, -0.2, -0.1],
  }, {
    hand: [0.33, 0.49, 0.1], elbow: [0.42, 0.17, 0.09], f: [-0.12, 0.97, 0.05], p: [-0.5, 0.05, 0.86], curl: 0.2,
    tail: [0.5, 0.07, 0.03, 0.55, -0.06, -0.03, 0.5, -0.18, -0.08, 0.38, -0.2, -0.1],
  }],
};

// ---------------------------------------------------------------- the halo
// It always leaves home the same way it comes back, so it never cuts through her.
interface Orbit { at: [number, number, number]; size: number; tilt: number; roll: number; rays: number; first: 'size' | 'depth' | 'none' }
const HOME = { y: 0.55, z: -0.035, tilt: 1.47 };
const HALO: Record<Mood, Orbit> = {
  idle: { at: [0, HOME.y, HOME.z], size: 1, tilt: HOME.tilt, roll: 0, rays: 0, first: 'none' },
  listening: { at: [0.2, 0.545, 0.0], size: 1.02, tilt: 1.25, roll: -0.42, rays: 0, first: 'none' },
  thinking: { at: [0, 0.455, -0.03], size: 1.4, tilt: 1.36, roll: 0.24, rays: 0, first: 'size' },
  speaking: { at: [0, 0.27, -0.37], size: 1.44, tilt: 0.02, roll: 0, rays: 1, first: 'depth' },
  'needs-you': { at: [0, -0.095, 0.39], size: 0.8, tilt: -0.08, roll: 0, rays: 0, first: 'depth' },
  approved: { at: [0, 0.61, 0.05], size: 1.36, tilt: 1.44, roll: 0, rays: 0.8, first: 'none' },
  unbound: { at: [0, -0.345, 0], size: 1.5, tilt: PI / 2, roll: 0, rays: 0, first: 'size' },
};

// ---------------------------------------------------------------- the face
// Drawn in the lacquer itself. Every eye is one band with a centre line and two lids.
interface Eye { w: number; top: number; low: number; bow: number; slant: number; lid: number; brow: number; angry: number; iris: number }
const eye = (w: number, top: number, low: number, bow: number, slant: number, lid: number, brow: number, angry: number, iris = 1): Eye =>
  ({ w, top, low, bow, slant, lid, brow, angry, iris });
interface Look { eyes: [Eye, Eye]; mouth: [number, number, number, number, number] }
const both = (e: Eye): [Eye, Eye] => [e, e];
// mouth: half width, smile, opening, tilt, sideways
const LOOKS: Record<Mood, Look> = {
  idle: { eyes: both(eye(0.04, 0.052, 0.047, 0, 0, 0.043, 0.068, 0)), mouth: [0.021, 0.011, 0.0, 0, 0] },
  listening: { eyes: both(eye(0.046, 0.058, 0.055, 0, 0, 0.09, 0.084, -0.008)), mouth: [0.012, 0.007, 0.0, 0, 0] },
  thinking: {
    eyes: [eye(0.043, 0.03, 0.026, 0.004, 0.006, 0.014, 0.046, 0.012), eye(0.041, 0.052, 0.045, 0, 0, 0.045, 0.082, -0.006)],
    mouth: [0.017, -0.003, 0.0, 0.007, 0.016],
  },
  speaking: { eyes: both(eye(0.043, 0.056, 0.036, 0.004, 0, 0.09, 0.076, -0.003)), mouth: [0.036, 0.012, 0.012, 0, 0] },
  'needs-you': { eyes: both(eye(0.049, 0.06, 0.056, 0, -0.012, 0.09, 0.083, -0.017)), mouth: [0.015, -0.011, 0.0, 0, 0] },
  approved: { eyes: both(eye(0.05, 0.0085, 0.0085, 0.05, 0, 0.09, 0.09, 0, 0)), mouth: [0.046, 0.018, 0.045, 0, 0] },
  unbound: { eyes: both(eye(0.044, 0.005, 0.005, -0.024, -0.002, 0.09, 0.05, 0, 0)), mouth: [0.009, 0.003, 0, 0, 0] },
};

function maskZ(x: number, y: number) {
  const h = y / 0.194;
  return 0.043 - 0.046 * h + 0.169 * sqrt(max(0, 1 - h * h - (x / (0.205 * (1 + 0.21 * h))) ** 2));
}
const FACE_GLSL = /* glsl */ `
  uniform vec4 eyeA[2], eyeB[2];
  uniform vec4 browed, mouthA;
  uniform vec3 hue, gazing;
  uniform float shine, mouthOpen;
  float facet = .001;
  // Signed distance, roughly: above zero inside the band.
  float band(vec2 p, float w, float bow, float slant, float up, float low) {
    float u = p.x / w, k = 1. - u * u;
    if (k <= 0.) return -length(vec2(abs(p.x) - w, p.y + .5 * bow - slant * sign(u))) - .0002;
    float c = bow * (k - .5) + slant * u, e = pow(k, .44);
    return min(c + up * e - p.y, p.y - c + low * e);
  }
  float ink(float d) { return smoothstep(-facet, facet, d); }
  vec3 drawFace(vec3 p) {
    vec3 c = vec3(0.);
    facet = max(.0004, .75 * fwidth(p.y));
    if (p.z < .02) return c;
    vec3 hot = mix(hue, vec3(1.), .4), deep = hue * hue * hue * .5;
    for (int i = 0; i < 2; i++) {
      float s = i == 0 ? -1. : 1.;
      vec4 a = eyeA[i], b = eyeB[i];
      vec2 e = vec2(p.x * s - .085, p.y + .028);
      float d = band(e, a.x, a.w, b.x, a.y, a.z);
      d = min(d, b.y + b.x * e.x / a.x - e.y);
      float open = b.z, inside = ink(d);
      // Lit from below, a dark crescent under the lid, then a keyhole for a pupil.
      float h = clamp((e.y + a.z) / (a.y + a.z), 0., 1.);
      vec3 rich = hue * mix(vec3(1.), hue, .75) + vec3(0., .045, 0.);
      vec3 iris = mix(mix(hot, rich, smoothstep(.02, .42, h)), mix(rich, deep, .8), smoothstep(.45, 1., h));
      vec2 g = e - vec2(gazing.x * s, gazing.y);
      float hole = min(length((g - vec2(0., .006)) * vec2(1.06, 1.)) - .0125, max(abs(g.x) - .0035 - .16 * (.006 - g.y), max(g.y - .006, -.024 - g.y)));
      float cut = ink(-hole);
      iris = mix(iris, deep * .16, cut * .95);
      float rim = 1. - smoothstep(.0, .007, d);
      iris = mix(iris, hue, rim * .55);
      vec2 l = vec2(p.x - s * .085, p.y + .028) - vec2(-.014, .022 + .004 * gazing.z);
      float glint = ink(.0098 + .0042 * gazing.z - length(l * vec2(1., .82)));
      glint = max(glint, ink(.0044 + .0026 * gazing.z - length(l - vec2(.027, -.041))));
      iris = mix(iris, vec3(1.25, 1.2, 1.1), glint);
      c += inside * mix(hue * 1.02, iris, open) * (.92 + .2 * shine);
      c += hue * .1 * shine * exp(min(d, 0.) * 60.) * (1. - inside);
      // A stroke of gilt for the brow.
      vec2 m = e - vec2(.004, i == 0 ? browed.x : browed.z);
      float tilt = i == 0 ? browed.y : browed.w;
      c += hue * .62 * shine * ink(band(m, .03, .012, tilt, .0036, .0032));
    }
    vec2 m = vec2(p.x - mouthA.w, p.y + .112);
    float d = band(m, mouthA.x, -mouthA.y, mouthA.z, .0034, .0034 + mouthOpen);
    float lip = ink(d);
    c += lip * mix(hue, mix(hot, hue * vec3(.95, .55, .42), smoothstep(.0, .022, d) * step(.012, mouthOpen)), .85) * (.4 + .6 * shine);
    return c * smoothstep(.02, .06, p.z);
  }`;

// Local +Y follows the middle finger. The fingers have two sets of
// sculpted knuckles so the palm can soften without shrinking the hand.
function fingers(curl: number) {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const u = i - 1.5, start = u * 0.018, reach = 0.061 - 0.009 * u * u - 0.004 * u;
    const f = curl * (1 + 0.16 * u);
    const x = start * (1.58 - 0.45 * f);
    parts.push(lock([
      [start, 0.037, 0, 0.009],
      [start * 1.11, 0.057, 0.002, 0.011],
      [start * 1.34, 0.057 + reach * 0.51, 0.006 + 0.017 * f, 0.0097],
      [x, 0.057 + reach * (0.94 - 0.45 * f), 0.008 + 0.039 * f, 0.0082],
      [x * 1.04, 0.057 + reach * (1 - 0.52 * f), 0.009 + 0.041 * f, 0],
    ], 16));
  }
  return mergeGeometries(parts);
}
function glove(hand: Group, shine: Material, gold: Material) {
  mount(hand, shine,
    lock([
      [0, -0.012, 0, 0],
      [0, 0, 0, 0.029, 0.023],
      [0, 0.031, 0, 0.041, 0.024],
      [0, 0.054, 0, 0.039, 0.017],
      [0, 0.063, 0, 0]
    ]),
    lock([
      [-0.012, 0.009, 0.003, 0.003],
      [-0.033, 0.026, 0.012, 0.016],
      [-0.052, 0.047, 0.017, 0.012],
      [-0.059, 0.064, 0.021, 0.008],
      [-0.058, 0.072, 0.025, 0]
    ], 18));
  const open = fingers(0), bent = fingers(1);
  open.morphAttributes.position = [bent.getAttribute('position')];
  open.morphAttributes.normal = [bent.getAttribute('normal')];
  const digits = mount(hand, shine, open);
  mount(hand, gold, ring(0.036, 0.008).rotateX(PI / 2), ring(0.034, 0.003).rotateX(PI / 2).translate(0, 0.012, 0));
  return digits;
}

/** Pleated light. Dark body, bright folds, a hem that is always the brightest line. */
function sunlight() {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      hue: { value: new Color(TONE.light) }, time: { value: 0 }, flash: { value: 0 }, night: { value: 0 }, slide: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 comb;
      varying vec3 st, vn, ve;
      void main() {
        st = comb;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vn = normalMatrix * normal;
        ve = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 st, vn, ve;
      uniform vec3 hue;
      uniform float time, flash, night, slide;
      void main() {
        vec3 n = normalize(vn) * (gl_FrontFacing ? 1. : -1.);
        float facing = clamp(dot(n, normalize(ve)), 0., 1.);
        float t = st.y, a = st.x;
        float tail = step(2., st.z);
        float rim = pow(1. - facing, 2.2);
        float wrap = .5 + .5 * dot(n, normalize(vec3(-.4, .8, .5)));
        float thread = pow(.5 + .5 * cos(a * 12. + t * 2.), 9.);
        float rush = pow(.5 + .5 * cos(11. * t - time * 3.2 + a), 7.);
        float hem = mix(smoothstep(.962, .972, t), smoothstep(.615, .63, t) * (1. - .74 * smoothstep(.67, .7, t)), slide) * (1. - tail);
        float inner = gl_FrontFacing ? 0. : 1.;
        vec3 deep = hue * hue * vec3(.6, .58, .62) + vec3(.02, .0, .03);
        // The tails cool towards violet as the light runs out.
        deep = mix(deep, vec3(.2, .13, .36) * (.7 + .5 * hue), tail * smoothstep(.45, 1., t) * .62);
        vec3 c = deep * (.5 + .75 * wrap + .15 * night);
        c = mix(c, hue * 1.08, clamp(.86 * rim + .32 * thread * (1. - .5 * t) + .3 * rush + hem + .4 * flash, 0., 1.));
        c = mix(c, hue * mix(.35, 1.05, smoothstep(.8, 1., t)), inner * (1. - tail) * .85 * (1. - .6 * slide));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

const taper = (t: number) => t < 0.34 ? 0.3 + 0.7 * ease(t / 0.34) : 1 - ((t - 0.34) / 0.66) ** 1.75;

/** Vesper, the bell of the rotunda. Light can grow new arms from the empty sockets. */
export function muse3(): Candidate {
  const root = new Group(), float = joint(root), body = joint(float), head = joint(body, 0, 0.207, 0.016);
  const SIZE = 0.918, LIFT = 1.2;
  float.scale.setScalar(SIZE);
  // Arrival: nothing below this height has come through the ring yet.
  const cut = { value: -99 }, seam = { value: new Color(TONE.light) };
  const patch = <M extends MeshStandardMaterial>(m: M, extra = '', declare = '', uniforms: Record<string, { value: unknown }> = {}) => {
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { cut, seam }, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vCut;\nvarying vec3 vLocal;' + (declare.includes('vComb') ? '\nattribute vec3 comb;\nvarying vec3 vComb;' : ''))
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCut=(modelMatrix*vec4(transformed,1.)).y;\nvLocal=position;' + (declare.includes('vComb') ? '\nvComb=comb;' : ''));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vCut;\nvarying vec3 vLocal;\nuniform float cut;\nuniform vec3 seam;\n' + declare)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif(vCut<cut)discard;\n' + extra
          + '\ntotalEmissiveRadiance+=seam*1.4*exp(-max(0.,vCut-cut)*38.);');
    };
    m.customProgramCacheKey = () => extra + declare;
    return m;
  };
  const graze = /* glsl */ `
    float silhouette = pow(1.0-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.);
    float high = max(0.,dot(normal,normalize(vec3(-0.39,0.84,0.32))));
    totalEmissiveRadiance *= 0.44 + 0.96*high + silhouette*vec3(0.75,0.79,1.36);`;
  const clay = patch(finish(TONE.ceramic, 0.34, 0.07, TONE.ceramic, 0), graze);
  const hairClay = patch(new MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.24, emissive: 0xffffff, emissiveIntensity: 0,
    vertexColors: true,
  }), /* glsl */ `
    float silhouette = pow(1.0-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.4);
    float high = max(0.,dot(normal,normalize(vec3(-0.35,0.9,0.26))));
    totalEmissiveRadiance *= vColor.rgb * (vec3(.3,.29,.36) + 1.35*high*vec3(1.,.96,.9)) + silhouette*vec3(.5,.52,1.05);`, 'varying vec3 vComb;');
  const comb = hairClay.onBeforeCompile;
  hairClay.onBeforeCompile = (shader, renderer) => {
    comb.call(hairClay, shader, renderer);
    // Combed lines that run root to tip, and the broken band of shine every drawn head of hair has.
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      {
        float a = vComb.x, t = vComb.y, id = floor(vComb.z), over = step(.5, fract(vComb.z)) * step(0., vComb.z) + step(vComb.z, -.5);
        float line = a * 5.5 + .8 * sin(id * 7.1) + t * a * 1.5;
        float w = fwidth(line);
        float groove = (1. - smoothstep(.05, .05 + w * 1.5 + .05, abs(fract(line) - .5))) * (1. - smoothstep(.18, .5, w));
        diffuseColor.rgb *= 1. - .36 * groove * over * smoothstep(.04, .2, t);
        float zig = .36 + .05 * sin(id * 3.7) + .045 * abs(fract(a * 2.75 + .5) - .5) * 2.;
        float shineBand = smoothstep(.055, .035, abs(t - zig)) * over * step(0., id);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .985, .95), .55 * shineBand * smoothstep(.3, .6, vColor.g));
      }`);
  };
  hairClay.customProgramCacheKey = () => 'vesper-hair';
  const ink = patch(finish(0x181324, 0.43, 0.13));
  const pair = () => [new Vector4(), new Vector4()];
  const face = {
    eyeA: { value: pair() }, eyeB: { value: pair() }, browed: { value: new Vector4() }, mouthA: { value: new Vector4() },
    hue: { value: new Color(TONE.light) }, gazing: { value: V() }, shine: { value: 1 }, mouthOpen: { value: 0 },
  };
  const lacquer = patch(new MeshPhysicalMaterial({ color: 0x150f22, roughness: 0.36, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.16 }),
    'totalEmissiveRadiance+=drawFace(vLocal);', FACE_GLSL, face);
  const indigo = patch(finish(0x47366f, 0.39, 0.22, TONE.violet, 0));
  const gold = patch(finish(TONE.gilt, 0.25, 0.78, TONE.gilt, 0));
  const shine = patch(finish(TONE.light, 0.29, 0.14, TONE.light, 1.1));
  const dark = patch(finish(0x211936, 0.53, 0.1, TONE.violet, 0));
  const sides = [-1, 1];

  mount(head, lacquer, skin(72, 42, (a, t) => {
    const b = PI * t, y = -cos(b);
    return V(0.205 * sin(b) * (1 + 0.21 * y) * sin(a), 0.194 * y, 0.043 + 0.169 * sin(b) * cos(a) - 0.046 * y);
  }));
  mount(head, gold, ...sides.flatMap(s => [0, 1, 2].map(i => {
    const x = s * (0.124 + 0.013 * i), y = -0.102 + 0.008 * i;
    return gem(x, y, maskZ(x, y) + 0.002, i === 1 ? 0.0055 : 0.004, i === 1 ? 0.011 : 0.007);
  })));

  // ---- hair
  const porcelain = new Color(TONE.ceramic).lerp(new Color(0xffffff), 0.05), shade = new Color(TONE.ceramicShade);
  const glaze = new Color(0x4a3580), dusk = new Color(0x8d7cc0);
  const hue = new Color();
  // Neighbouring locks differ a little in value, so the layers hold even in flat light.
  const paint = (violet: boolean, plain: boolean, value: number) => (t: number, over: number) => {
    if (violet) return hue.copy(glaze).lerp(dusk, 0.35 * smooth(0.5, 1, t));
    if (!over && !plain) return hue.copy(glaze).lerp(dusk, 0.3);
    return hue.copy(shade).lerp(porcelain, smooth(-0.12, 0.42, t)).multiplyScalar(value).lerp(dusk, 0.85 * smooth(0.7, 1, t));
  };
  interface Lock { strand: Strand; goals: Partial<Record<Pose, Vector3[]>>; side: number; blade: Blade; phase: number; i: number }
  const locks: Lock[] = [];
  const pieces: Piece[] = [], trims: Piece[] = [];
  const grow = (blade: Blade, side: number, mirror: number, phase: number) => {
    const strand = new Strand(blade.width);
    strand.face.set(mirror * blade.face[0], blade.face[1], blade.face[2]).normalize();
    strand.axis = blade.tail || blade.face[2] < 0 ? 0 : -0.13;
    const goals: Lock['goals'] = {};
    for (const name in blade.pose) {
      const n = blade.pose[name as Pose]!;
      goals[name as Pose] = Array.from({ length: NODES }, (_, i) => V(mirror * n[3 * i], n[3 * i + 1], n[3 * i + 2]).divideScalar(100));
    }
    // Where the two halves cross in the dome, one passes in front of the other.
    if (side && goals.dome) goals.dome.forEach((p, i) => { p.z += mirror * 0.006 * i; p.y -= mirror < 0 ? 0.008 * i : 0; p.x += blade.cap ? 0 : 0.0035 * i * i; });
    if (side && goals.bud) goals.bud.forEach((p, i) => { p.z += mirror * 0.005 * i; });
    pieces.push({
      strand, shape: BLADE, tint: paint(blade === WING[4], !!blade.tail, [1, 0.88, 0.95, 0.83][pieces.length % 4]),
      width: t => blade.width * taper(t), depth: t => blade.depth * taper(t) ** 0.8,
    });
    locks.push({ strand, goals, side: mirror, blade, phase, i: locks.length });
    return strand;
  };
  const eaves = sides.map(s => WING.map((blade, i) => grow(blade, 1, s, i * 0.55 + (s > 0 ? 0.3 : 0)))[4]);
  FRINGE.forEach((blade, i) => grow(blade, 0, 1, i * 0.9));
  eaves.forEach((strand, i) => {
    const s = sides[i], edge = WING[4].width;
    trims.push({ strand, shape: ROUND, width: () => 0.0055, depth: () => 0.0055, shift: t => s * edge * taper(t) * 0.985, from: 0.12, to: 0.985 });
  });
  const cap = orb(0, 0.052, -0.048, 0.238, 0.214, 0.2);
  cap.deleteAttribute('uv');
  const drawHair = weave(head, hairClay, pieces, 20, [cap]);
  const drawTrim = weave(head, gold, trims, 30);
  mount(head, gold, orb(-0.004, 0.135, 0.232, 0.03, 0.03, 0.017), ring(0.025, 0.005).translate(-0.004, 0.135, 0.247));
  mount(head, indigo, orb(-0.004, 0.135, 0.25, 0.021, 0.021, 0.005));
  mount(head, shine, star(0.019).translate(-0.004, 0.135, 0.257));
  const drops = sides.map(() => {
    const drop = joint(float);
    mount(drop, gold, ring(0.015, 0.004), wire([V(0, -0.014, 0), V(0, -0.06, 0)], 0.003, 4), gem(0, -0.066, 0, 0.017, 0.026));
    mount(drop, shine, star(0.034).translate(0, -0.108, 0));
    return { drop, swing: new Spring(0, 60, 4), last: V() };
  });

  // ---- halo
  const halo = joint(float), dial = joint(halo);
  // Not cut by the arrival: this is what does the cutting.
  const brass = finish(TONE.gilt, 0.25, 0.78, TONE.gilt, 0), glory = finish(TONE.light, 0.29, 0.14, TONE.light, 1.1);
  mount(dial, brass, ring(0.219, 0.0105), ring(0.246, 0.0038));
  mount(dial, glory, ring(0.2325, 0.005), star(0.044).translate(0.22, 0, 0), star(0.021).translate(-0.244, 0, 0));
  const RAYS = 24;
  const ray = (length: number) => mergeGeometries(Array.from({ length: RAYS }, (_, i) => {
    const l = length * (i % 2 ? 0.55 : 1);
    return new OctahedronGeometry(1).scale(0.001 + 0.05 * l, 0.0005 + l, 0.001 + 0.05 * l)
      .translate(0, 0.25 + l, 0).rotateZ(i * tau / RAYS);
  }));
  const shortRays = ray(0), longRays = ray(0.027);
  shortRays.morphAttributes.position = [longRays.getAttribute('position')];
  shortRays.setAttribute('normal', longRays.getAttribute('normal'));
  const rays = mount(dial, glory, shortRays);

  // ---- body
  const skirt = joint(body, 0, -0.12, 0);
  const hem = (a: number, t: number) => {
    const r = 0.091 + 0.15 * (1 - t) ** 1.9 + 0.012 * cos(10 * a) * (1 - t);
    return V(sin(a) * r, -0.228 * (1 - t) + (0.014 * cos(5 * a) + 0.034 * cos(a)) * (1 - t) ** 3, 0.86 * cos(a) * r);
  };
  dark.side = DoubleSide;
  mount(skirt, dark, skin(120, 32, hem));
  const lining = patch(finish(0x5a4590, 0.39, 0.22, TONE.violet, 0));
  lining.side = DoubleSide;
  mount(skirt, lining, skin(100, 20, (a, t) => hem(a, t).multiplyScalar(0.88).add(V(0, -0.062 + 0.013 * cos(10 * a), -0.012))));
  const arcade: BufferGeometry[] = [];
  const doors: BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) {
    const arch = [];
    for (let j = 0; j <= 24; j++) {
      const theta = PI * unit((j - 6) / 12);
      const a = i * tau / 10 - 0.189 * cos(theta);
      const h = 0.084 + 0.204 * unit(min(j, 24 - j) / 6) + 0.163 * sin(theta);
      arch.push(hem(a, h));
    }
    arcade.push(wire(arch, 0.0034, 26));
    const p = hem(i * tau / 10, 0.201);
    doors.push(star(0.025).translate(p.x, p.y, p.z));
  }
  mount(skirt, shine, ...doors);
  // The tongue of the bell. It just shows under the hem.
  const clapper = joint(skirt, 0, -0.06, 0);
  mount(clapper, gold, wire([V(0, 0, 0), V(0, -0.15, 0)], 0.008, 6), orb(0, -0.165, 0, 0.026));
  mount(clapper, shine, star(0.044).translate(0, -0.215, 0));
  mount(skirt, gold, ...arcade, wire(Array.from({ length: 121 }, (_, i) => hem(PI + i * tau / 120, 0)), 0.008, 128));
  mount(body, clay, lock([
    [0, -0.175, 0, 0],
    [0, -0.136, 0, 0.092, 0.079],
    [0, -0.069, 0, 0.125, 0.098],
    [0, -0.018, 0, 0.169, 0.106],
    [0, 0.028, 0, 0.125, 0.076],
    [0, 0.07, 0, 0.04, 0.04]
  ]));
  mount(body, indigo, orb(0, -0.059, 0.09, 0.046, 0.049, 0.023), orb(0, -0.063, -0.093, 0.046, 0.046, 0.019));
  mount(body, gold, ring(0.044, 0.005).translate(0, -0.058, 0.103), ring(0.042, 0.005).translate(0, -0.063, -0.103), ring(0.095, 0.012).rotateX(PI / 2).scale(1, 1, 0.86).translate(0, -0.13, 0));
  mount(body, shine, star(0.035).translate(0, -0.063, -0.117));

  const key = joint(float);
  mount(key, gold, ring(0.057, 0.013), wire([V(0, -0.054, 0), V(0, -0.233, 0)], 0.012, 5),
    wire([V(0, -0.176, 0), V(0.041, -0.176, 0)], 0.011, 5), wire([V(0, -0.218, 0), V(0.06, -0.218, 0)], 0.014, 5),
    ring(0.022, 0.005).rotateX(PI / 2).translate(0, -0.089, 0), ring(0.019, 0.004).rotateX(PI / 2).translate(0, -0.1, 0),
    gem(0, -0.233, 0, 0.015, 0.024), orb(0.042, -0.176, 0, 0.012), orb(0.06, -0.218, 0, 0.014));
  mount(key, shine, star(0.045).translate(0, 0, 0.012));
  mount(key, indigo, orb(0, 0, 0, 0.047, 0.047, 0.009));
  const flare = glow(TONE.light, 0.33);
  flare.position.z = 0.027;
  key.add(flare);
  const burst = sides.map(side => {
    const spray = joint(float);
    mount(spray, shine, star(0.04), star(0.019).translate(-side * 0.057, 0.051, 0.021),
      star(0.015).translate(side * 0.026, 0.089, -0.025));
    return spray;
  });

  // ---- sleeves
  const silk = sunlight();
  // Hands need more form than a lamp has, so they glow less and shade more.
  const palm = patch(finish(TONE.light, 0.42, 0.05, TONE.light, 0.5));
  const petal = (lobes: number, amount: number): Outline => Array.from({ length: 31 }, (_, i) => {
    const a = tau * i / 30, r = 1 + amount * cos(lobes * a), dr = -amount * lobes * sin(lobes * a);
    const nx = r * sin(a) - dr * cos(a), ny = r * cos(a) + dr * sin(a), l = hypot(nx, ny);
    return [r * sin(a), r * cos(a), nx / l, ny / l, 1];
  });
  const arms = sides.map(s => {
    const shoulder = joint(body, s * 0.146, -0.041, 0);
    const hand = joint(float);
    mount(shoulder, gold, ring(0.058, 0.01).rotateY(s * PI / 2), ring(0.046, 0.004).rotateY(s * PI / 2).translate(s * 0.012, 0, 0));
    mount(shoulder, ink, orb(0, 0, 0, 0.012, 0.056, 0.056));
    const digits = glove(hand, palm, gold);
    const sleeve = new Strand(0.06), tail = new Strand(0.095, [0, 120, 74, 46, 32], 0.96);
    tail.wrap = 0.6;
    const tip = joint(float);
    mount(tip, shine, star(0.032));
    return {
      digits, hand, sleeve, tail, tip, turn: new Quaternion(),
      at: [new Spring(0, 120, 13), new Spring(0, 120, 13), new Spring(0, 120, 13)],
      elbow: [new Spring(0, 80, 11), new Spring(0, 80, 11), new Spring(0, 80, 11)],
      curl: new Follow(0.3, 0.09),
    };
  });
  const drawSilk = weave(float, silk, [
    ...arms.map(({ sleeve }): Piece => ({
      strand: sleeve, shape: petal(8, 0.05), hang: 0.078,
      slid: t => t > 0.67 ? 0.026 + 0.004 * smooth(0.85, 1, t) : 0.04 + 0.056 * smooth(0.22, 0.66, t) ** 1.4,
      width: t => 0.04 + 0.052 * smooth(0.3, 1, t) ** 1.5, depth: t => 0.04 + 0.045 * smooth(0.3, 1, t) ** 1.5,
    })),
    ...arms.map(({ tail }): Piece => ({
      strand: tail, shape: petal(3, 0.24),
      width: t => (0.024 + 0.044 * smooth(0.02, 0.35, t)) * (1 - t) ** 0.6, depth: t => (0.024 + 0.03 * smooth(0.02, 0.35, t)) * (1 - t) ** 0.6,
    })),
  ], 34);

  const amber = new Color(0xffac38), mint = new Color(TONE.mint), sun = new Color(TONE.light), white = new Color(TONE.lightHot);
  const yaw = new Follow(), pitch = new Follow(), volume = new Follow(0, 0.043);
  const leap = new Spring(0, 115, 10), reach = new Spring(0, 120, 13), swing = new Spring(0, 70, 7), rise = new Spring(1, 210, 19);
  const trail = [new Spring(0, 60, 9), new Spring(0, 60, 9), new Spring(0, 60, 9)];
  const orbit = new Spring(0, 150, 17), rays01 = new Spring(0, 140, 11);
  let orbiting: Mood = 'idle', hold = 0, angle = 0.6;
  const style = Object.fromEntries(MOODS.map(m => [m, new Follow(m === 'idle' ? 1 : 0, 0.05)])) as Record<Mood, Follow>;
  const act = Object.fromEntries(MOODS.map(m => [m, 0])) as Record<Mood, number>;
  const now = new Matrix4(), back = new Matrix4(), carry = new Matrix4(), was = new Matrix4();
  const fNow = new Matrix4(), fBack = new Matrix4(), fCarry = new Matrix4(), fWas = new Matrix4();
  const m4 = new Matrix4(), F = V(), Q = V(), X = V(), H = V(), E = V(), S = V(), quat = new Quaternion();
  let last: Mood = 'idle', from: Mood = 'idle', elapsed = 10;

  return {
    root,
    update(f) {
      const { weight: w, night, presence, reduced } = f;
      const { listening: listen, thinking: think, speaking: say, 'needs-you': ask, approved: yes, unbound: off } = w;
      const dt = reduced ? 0 : f.dt, t = reduced ? 1 : f.time, beat = reduced ? 0 : f.beat;
      if (last !== f.mood) {
        from = last;
        last = f.mood;
        elapsed = 0;
      }
      elapsed = dt > 0 ? elapsed + dt : 10;
      const live = 1 - off;
      const speech = volume.to(reduced ? 0.55 * say : say * f.voice, dt);
      const breath = live * (1 - 0.8 * listen) * sin(1.7 * t);
      const turn = yaw.to(live * f.look.yaw, dt), nod = pitch.to(live * f.look.pitch, dt);
      const move = (i: number, v: number) => trail[i].to(reduced ? 0 : Math.tanh(v), dt);
      const goX = move(0, f.travel.x), goY = move(1, f.travel.y), goZ = move(2, f.travel.z);

      // ---- anticipation. She gathers everything in for a moment before the two big gestures.
      const big = last === 'needs-you' || last === 'approved';
      const wind = big && elapsed < 0.24 ? sin(PI * elapsed / 0.24) : 0;
      const ready = !big || elapsed > 0.13;
      const jump = leap.to(last === 'approved' && ready ? 1 : 0, dt);
      const offer = reach.to(last === 'needs-you' && ready ? 1 : 0, dt);

      // ---- arrival. A ring is drawn in the air, she climbs up through it with her hair still
      // shut, it rises over her like a hoop, and the hair opens once it is clear.
      const drawn = ease(presence / 0.09), climb = rise.to(smooth(-0.06, 0.8, presence), dt);
      const hoop = smooth(0.72, 0.93, presence), lit = live * smooth(0.84, 1, presence);
      const awake = smooth(0.86, 0.97, presence);
      const entering = 1 - smooth(0.93, 0.99, presence);

      // Nothing that hangs dips behind the hall's labels, once she is up.
      const floor = climb > 0.97 ? 0.79 : -1;
      root.visible = presence > 0.001;
      float.position.set(0, LIFT + 0.012 * breath - 0.03 * off - 0.05 * think + 0.02 * jump + 0.05 * (jump - yes) - 0.04 * wind - 0.014 * ask
        + 0.012 * goY - 0.92 * (1 - climb), 0);
      float.rotation.set(0.12 * goZ, 0.3 * turn + 2.6 * (1 - climb) * (climb < 1 ? 1 : 0), -0.13 * goX, 'YXZ');
      const sag = 0.3 * wind;
      body.rotation.set(0.17 * offer * live - 0.1 * jump * yes - 0.05 * think - 0.12 * wind * (last === 'approved' ? -1 : 1) + 0.03 * speech,
        -0.16 * listen + 0.14 * think - 0.08 * say, 0.07 * listen - 0.05 * think - 0.05 * say, 'YXZ');
      body.scale.set(1 + 0.04 * sag, 1 - 0.1 * sag + 0.03 * (jump - yes), 1 + 0.04 * sag);
      const nodding = say * 0.05 * sin(5.1 * t);
      head.rotation.set(0.3 * off - 0.2 * think + 0.04 * listen + 0.55 * nod - 0.1 * ask * live + 0.2 * wind - 0.13 * yes + 0.05 * speech + nodding,
        0.66 * turn + 0.3 * think - 0.17 * listen - 0.12 * say + 0.03 * breath,
        0.27 * listen + 0.15 * think + 0.13 * ask + 0.03 * breath - 0.07 * say + 0.05 * say * sin(2.6 * t) + 0.05 * beat * think, 'YXZ');
      for (const g of [float, body, head]) g.updateMatrix();
      fNow.copy(float.matrix);
      fBack.copy(fNow).invert();
      now.copy(fNow).multiply(body.matrix).multiply(head.matrix);
      back.copy(now).invert();
      if (dt > 0) {
        carry.multiplyMatrices(back, was);
        fCarry.multiplyMatrices(fBack, fWas);
      }
      was.copy(now);
      fWas.copy(fNow);

      // ---- halo. One pose at a time, always by way of home.
      if (dt <= 0) orbiting = last;
      const settled = orbiting === last;
      if (!settled && orbit.value < 0.06) {
        orbiting = last;
        hold = last === 'thinking' || last === 'unbound' ? (from === 'thinking' ? 0.32 : 0.2) : big || last === 'speaking' ? 0.1 : 0;
        orbit.velocity = 0;
      }
      hold -= dt;
      const a = orbit.to(settled && hold <= 0 && orbiting !== 'idle' ? 1 : 0, dt);
      const o = HALO[orbiting], k = max(0, a);
      const early = o.first === 'none' ? k : k < 1 ? ease(k * 1.9) : k, late = o.first === 'none' ? k : k < 1 ? ease(1.7 * k - 0.7) : k;
      const lift = o.first === 'size' ? early : o.first === 'depth' ? late : k;
      halo.position.set(o.at[0] * k, HOME.y + (o.at[1] - HOME.y) * late, HOME.z + (o.at[2] - HOME.z) * (o.first === 'depth' ? early : k));
      let size = 1 + (o.size - 1) * lift;
      const tilt = HOME.tilt + (o.tilt - HOME.tilt) * (o.first === 'depth' ? early : k);
      size *= (1 + 0.035 * speech + 0.05 * beat * live) * (o.first === 'depth' && k < 1 ? 1 - 0.42 * sin(PI * k) : 1);
      if (entering > 0) {
        // The hoop: fixed in the room, not to her.
        halo.position.x *= 1 - entering;
        halo.position.y += ((0.8 + 0.93 * hoop - float.position.y) / SIZE - halo.position.y) * entering;
        halo.position.z += (0 - halo.position.z) * entering;
        size += (1.5 * drawn - size) * entering;
      }
      halo.position.x -= 0.05 * goX;
      halo.position.z -= 0.04 * goZ;
      halo.rotation.set(tilt + (PI / 2 - tilt) * entering + 0.05 * goZ, 0, o.roll * k + 0.035 * live * sin(1.4 * t) * (1 - say) + 0.08 * goX, 'ZXY');
      // Upright, it needs headroom: duck under the ceiling of her envelope.
      const reachUp = 0.265 * size * hypot(cos(halo.rotation.x), sin(halo.rotation.z)) + 0.04;
      halo.position.y = min(halo.position.y, (1.799 - float.position.y) / SIZE - reachUp);
      halo.scale.setScalar(max(0.001, size));
      angle += dt * (0.55 * live + (orbiting === 'thinking' ? 2.4 * k : 0) + 4 * entering);
      dial.rotation.z = angle;
      rays.morphTargetInfluences![0] = max(0, rays01.to(o.rays * k * (0.45 + 0.75 * speech + (orbiting === 'speaking' ? 0 : 0.5)), dt)) * (1 - entering);
      rays.visible = rays.morphTargetInfluences![0] > 0.02;

      // ---- hair
      // Keep it gathered until the halo has lifted clear.
      const shut = entering > 0.5 || (orbiting === 'unbound' && a > 0.3);
      // The up-do comes down before the bud closes, so nothing is dragged across the face.
      const letDown = from === 'thinking' && last === 'unbound' && elapsed < 0.26 && entering < 0.5;
      const wearing: Mood = letDown ? (a > 0.3 && orbiting === 'thinking' ? 'thinking' : 'idle') : shut ? 'unbound' : (orbiting === 'thinking' || orbiting === 'speaking') && a > 0.3 ? orbiting : last;
      let sum = 0;
      for (const m of MOODS) sum += act[m] = style[m].to(m === wearing ? 1 : 0, dt);
      const gust = 0.045 * speech, pull = 0.55 * wind;
      for (const { strand, goals, side, blade, phase } of locks) {
        let wrap = 0;
        for (const g of strand.goal) g.set(0, 0, 0);
        for (const m of MOODS) {
          const part = act[m] / sum;
          if (part < 0.0005) continue;
          const pose = HAIR[m][side > 0 ? 1 : 0], nodes = goals[pose] ?? goals.rest!;
          for (let i = 0; i < NODES; i++) strand.goal[i].addScaledVector(nodes[i], part);
          wrap += part * (blade.cap ? 0.3 : blade.tail ? (pose === 'rest' || pose === 'ear' || pose === 'lop' || pose === 'plead' || pose === 'burst' ? 0 : 1) : WRAP[pose]);
        }
        strand.wrap = wrap;
        if (blade === WING[4]) strand.body = 1 - 0.75 * act.thinking / sum;
        const calm = act.unbound / sum;
        for (let i = 1; i < NODES; i++) {
          const r = (i / (NODES - 1)) ** 2, g = strand.goal[i];
          const wave = (1 - calm) * (0.013 * live * sin(1.7 * t - i * 0.55 - phase) + gust * sin(7.4 * t - i * 0.9 - phase * 0.6));
          g.y += r * (wave - 0.09 * goY - 0.02 * abs(goX));
          g.x += r * (0.35 * wave * side - 0.13 * goX);
          g.z += r * (0.4 * wave - 0.12 * goZ);
          if (pull) {
            g.x *= 1 - 0.3 * pull * r;
            g.y -= 0.11 * pull * r;
          }
        }
        strand.step(dt, carry, now, back, side !== 0 && !blade.cap, floor);
      }
      drawHair();
      drawTrim();
      const inFloat = m4.multiplyMatrices(body.matrix, head.matrix);
      drops.forEach(({ drop, swing: pendulum, last: before }, i) => {
        eaves[i].at(0.8, X);
        X.y -= 0.045 * (1 - 0.6 * act.unbound / sum) ;
        X.applyMatrix4(inFloat);
        const push = dt > 0 ? max(-0.9, min(0.9, -6 * (X.x - before.x))) : 0;
        before.copy(X);
        drop.position.copy(X);
        drop.scale.setScalar(max(0.001, 1 - 1.2 * act.thinking / sum));
        drop.rotation.z = pendulum.to(push - float.rotation.z * 0.8 - 0.3 * goX, dt) + 0.05 * live * sin(1.9 * t + i);
      });

      // ---- arms
      const speakUp = say * (0.5 + 0.5 * sin(2.3 * t));
      arms.forEach((arm, i) => {
        const s = sides[i], { hand, sleeve, tail, tip, digits } = arm;
        H.set(0, 0, 0);
        E.set(0, 0, 0);
        F.set(0, 0, 0);
        Q.set(0, 0, 0);
        let curl = 0;
        for (const g of tail.goal) g.set(0, 0, 0);
        for (const m of MOODS) {
          // Hold the old pose through the wind-up, then go all at once.
          const part = w[m], p = ARMS[m][i];
          H.add(X.fromArray(p.hand).multiplyScalar(part));
          E.add(X.fromArray(p.elbow).multiplyScalar(part));
          F.add(X.fromArray(p.f).multiplyScalar(part));
          Q.add(X.fromArray(p.p).multiplyScalar(part));
          curl += part * p.curl;
          for (let n = 1; n < NODES; n++) tail.goal[n].add(X.fromArray(p.tail, 3 * (n - 1)).multiplyScalar(part));
        }
        const wave = sin(1.7 * t - 0.6 + i);
        H.y += 0.008 * breath + (i ? 0.045 : 0.03) * speakUp + 0.05 * speech * say - 0.1 * wind + 0.03 * beat * listen * i;
        H.x += 0.02 * speakUp - 0.09 * wind * (last === 'approved' ? 1 : 0.3);
        H.z -= 0.1 * wind;
        H.x -= s * 0.05 * goX;
        H.z -= 0.05 * goZ;
        E.y -= 0.05 * wind;
        E.z -= 0.05 * wind;
        S.set(s * 0.15, -0.041, 0).applyMatrix4(body.matrix);
        H.x *= s;
        E.x *= s;
        [H.x, H.y, H.z].forEach((v, n) => arm.at[n].to(v, dt));
        [E.x, E.y, E.z].forEach((v, n) => arm.elbow[n].to(v, dt));
        H.set(arm.at[0].value, arm.at[1].value, arm.at[2].value);
        E.set(arm.elbow[0].value, arm.elbow[1].value, arm.elbow[2].value);
        // Fingertips stay inside the envelope even at full stretch and full speed.
        F.x *= s;
        X.copy(H).addScaledVector(q.copy(F).normalize(), 0.13).applyMatrix4(fNow);
        const far = hypot(X.x, X.z), high = X.y - 1.8;
        if (far > 0.553) H.addScaledVector(q.set(H.x, 0, H.z).normalize(), -(far - 0.553) / SIZE * 1.15);
        if (high > 0) H.y -= high / SIZE;
        // Light grows out of the socket and folds back into it.
        H.lerp(S, 1 - lit);
        E.lerp(S, 1 - lit);
        const on = lit > 0.01;
        hand.visible = tip.visible = on;
        hand.position.copy(H);
        hand.scale.set(s * lit * 1.06, lit * 1.06, lit * 1.06);
        Q.x *= s;
        F.y += 0.25 * speakUp;
        F.normalize();
        X.crossVectors(F, Q).normalize();
        Q.crossVectors(X, F);
        quat.setFromRotationMatrix(m4.makeBasis(X, F, Q));
        arm.turn.slerp(quat, dt > 0 ? 1 - 0.5 ** (dt / 0.05) : 1);
        hand.quaternion.copy(arm.turn);
        digits.morphTargetInfluences![0] = arm.curl.to(unit(curl + 0.18 * think * i * sin(5 * t) + 0.12 * speech), dt);
        const [n0, n1, n2, n3, n4] = sleeve.node;
        n0.copy(S);
        n2.copy(E);
        F.set(0, 1, 0).applyQuaternion(arm.turn);
        n4.copy(H).addScaledVector(F, 0.004 * lit);
        n1.lerpVectors(S, E, 0.5).add(X.set(s * 0.012, 0.018, 0).multiplyScalar(lit));
        n3.lerpVectors(E, H, 0.52).add(X.set(s * 0.008, -0.016, 0).multiplyScalar(lit));
        sleeve.face.set(0, 0.2, 1);
        sleeve.slide = ease(yes);
        for (let n = 1; n < NODES; n++) {
          const r = n / (NODES - 1), g = tail.goal[n];
          g.x = s * g.x + r * (0.02 * live * wave * s - 0.12 * goX);
          g.y += r * (0.014 * sin(1.7 * t - n * 0.8 + i) + say * 0.03 * sin(3.1 * t - n * 0.9 + 2 * i) - 0.08 * goY - 0.05 * wind);
          g.z += r * (0.03 * live * sin(1.3 * t - n * 0.7) - 0.15 * goZ);
          g.lerp(S, 1 - lit);
        }
        tail.goal[0].lerpVectors(n2, n3, 0.04);
        tail.wrap = 0.5 + 0.5 * think;
        tail.step(dt, fCarry, fNow, fBack, false, floor);
        sleeve.body = tail.body = lit;
        if (!on) for (const st of [sleeve, tail]) for (const p of st.node) p.copy(S);
        tip.position.copy(tail.node[4]);
        tip.scale.setScalar(max(0.001, lit));
        const spark = yes * smooth(0.5, 1, jump);
        burst[i].visible = spark > 0.01;
        burst[i].position.set(s * (0.5 + 0.02 * beat), 0.17 + 0.09 * beat, 0.16);
        burst[i].scale.setScalar(max(0.001, spark * (0.7 + 0.6 * beat + 0.12 * breath)));
      });
      drawSilk();

      // ---- the key
      const carryKey = live * offer;
      X.set(0, -0.063, 0.123).applyMatrix4(body.matrix);
      H.set(-0.034, -0.05 + 0.01 * breath + 0.02 * sin(2.4 * t) * ask, 0.385 - 0.09 * wind);
      key.position.lerpVectors(X, H, carryKey);
      key.rotation.set(body.rotation.x * (1 - carryKey), 0.35 * carryKey * sin(1.5 * t), 0.34 * carryKey + 2.4 * carryKey * (1 - unit(carryKey)), 'YXZ');
      key.scale.setScalar(0.48 + 0.6 * carryKey);
      flare.material.opacity = live * awake * (0.12 + 0.65 * ask + 0.11 * beat + 0.21 * speech);

      // ---- the bell
      const toll = swing.to(0.1 * goX + 0.09 * listen - 0.12 * think + 0.05 * say * sin(2.6 * t) - 0.25 * body.rotation.z, dt);
      skirt.rotation.set(0.17 * goZ - 0.13 * offer * live + 0.09 * jump * yes, 0.1 * breath + 0.35 * think, toll);
      skirt.scale.set(1 + 0.12 * (jump - 0.4 * yes) - 0.03 * off, 1 - 0.05 * wind + 0.04 * (jump - yes), 1 + 0.12 * (jump - 0.4 * yes) - 0.03 * off);
      clapper.rotation.z = -1.4 * toll + 0.16 * live * sin(1.7 * t - 0.8) + 0.3 * beat * sin(16 * t);

      // ---- the face
      const blink = reduced || last === 'approved' || elapsed < 1 ? 0 : live * exp(-((((t + 0.25) % 4.65 - 2.27) / 0.075) ** 2));
      const wideAwake = awake * live;
      const mouth = [0, 0, 0, 0, 0];
      const e: Eye = eye(0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let i = 0; i < 2; i++) {
        for (const n in e) e[n as keyof Eye] = 0;
        for (const m of MOODS) {
          const from = LOOKS[m].eyes[i];
          for (const n in e) e[n as keyof Eye] += w[m] * from[n as keyof Eye];
          if (!i) LOOKS[m].mouth.forEach((v, n) => { mouth[n] += w[m] * v; });
        }
        const closed = max(blink, wind * 0.9, 1 - awake);
        const open = 1 - 0.9 * closed;
        face.eyeA.value[i].set(e.w, max(0.0042, e.top * open), max(0.0042, e.low * open), e.bow - 0.02 * closed * (1 - yes) * live);
        face.eyeB.value[i].set(e.slant, e.lid + 0.05 * closed, unit(e.iris * (1 - 1.6 * closed)), 0);
        if (i) { face.browed.value.z = e.brow; face.browed.value.w = e.angry; } else { face.browed.value.x = e.brow; face.browed.value.y = e.angry; }
      }
      face.mouthA.value.set(mouth[0] * (1 - 0.25 * speech * sin(9 * t) * say), mouth[1], mouth[3], mouth[4]);
      face.mouthOpen.value = mouth[2] + 0.042 * speech;
      face.gazing.value.set(0.026 * turn + 0.014 * think, -0.03 * nod + 0.016 * think - 0.004 * ask, ask + 0.3 * listen);
      face.shine.value = (0.12 + 0.88 * wideAwake) * (1 + 0.12 * night);

      // ---- light
      cut.value = -99;
      if (climb < 0.995 && hoop < 0.99) {
        root.updateWorldMatrix(true, false);
        const el = root.matrixWorld.elements;
        cut.value = el[13] + 0.8 * hypot(el[4], el[5], el[6]);
      }
      seam.value.copy(sun).multiplyScalar(cut.value > -90 ? 1 : 0);
      clay.emissiveIntensity = night * (0.4 - 0.25 * off);
      hairClay.emissiveIntensity = night * (0.52 - 0.28 * off);
      dark.emissiveIntensity = indigo.emissiveIntensity = lining.emissiveIntensity = night * 0.14;
      brass.emissiveIntensity = night * 0.49;
      gold.emissiveIntensity = night * (0.49 - 0.3 * off);
      // Amber turns to mint through a flash of white, never through khaki.
      shine.emissive.copy(sun).lerp(amber, ask).lerp(mint, yes).lerp(white, min(0.8, 3.4 * yes * (1 - yes)));
      shine.color.copy(shine.emissive);
      palm.color.copy(shine.emissive);
      palm.emissive.copy(shine.emissive);
      palm.emissiveIntensity = 0.42 + 0.34 * night;
      glory.emissive.copy(shine.emissive);
      glory.color.copy(shine.emissive);
      flare.material.color.copy(shine.emissive);
      face.hue.value.copy(shine.emissive);
      silk.uniforms.hue.value.copy(shine.emissive);
      silk.uniforms.slide.value = ease(yes);
      silk.uniforms.time.value = t;
      silk.uniforms.night.value = night;
      silk.uniforms.flash.value = beat * 0.4 + speech * 0.3;
      shine.emissiveIntensity = (1 - 0.92 * off) * (0.85 + 0.38 * speech);
      glory.emissiveIntensity = max(shine.emissiveIntensity, entering);
    },
  };
}
