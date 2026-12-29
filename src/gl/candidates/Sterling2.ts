import {
  AdditiveBlending, BackSide, Bone, BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, DoubleSide, Euler, Float32BufferAttribute, Group,
  Matrix4, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderChunk, ShaderMaterial, Skeleton,
  SkinnedMesh, Uint16BufferAttribute, Vector2, Vector3,
} from 'three';
import { Follow, MOODS, Spring, TONE, glow, glowTexture, type Candidate, type Mood } from './kit';

/**
 * A long-legged ceramic retainer whose cape is twelve telescoping vanes, fluted like the hall's
 * columns. The same twelve parts make every state: a half cape, a scallop shell, a dial to sit on,
 * an open mantle, a train, a star, and at rest the niche it kneels in.
 *
 * Body and vanes are one skinned mesh of rigid pieces, so the whole figure costs two draws: the
 * surface, and an ink line round it.
 */

const { sin, cos, PI, abs, max, min, sqrt, tanh, exp } = Math;
const TAU = PI * 2;
const clamp01 = (v: number) => max(0, min(1, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const step = (a: number, b: number, v: number) => {
  const k = clamp01((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** Rises over a..b, holds, falls over c..d. */
const hold = (a: number, b: number, c: number, d: number, v: number) => step(a, b, v) * (1 - step(c, d, v));
type P2 = readonly [number, number];
type P3 = readonly [number, number, number];

// ── Glazes ────────────────────────────────────────────────────────────────────────────────
interface Glaze { c: Color; r: number; m: number; lamp?: number; k?: number }
const glaze = (hex: number, r: number, m = 0, lamp = 0, k = 0, dim = 1): Glaze =>
  ({ c: new Color(hex).multiplyScalar(dim), r, m, lamp, k });
const STONE = glaze(TONE.travertine, .63, .02, 0, 0, .57);
const CUT = glaze(TONE.concrete, .57, .06, 0, 0, .54);
const BONE = glaze(TONE.ceramic, .38, 0, 0, 0, .74);
const SHADE = glaze(TONE.ceramicShade, .46, .05, 0, 0, .62);
/** The building's own bench red, lacquered. */
const LACQUER = glaze(TONE.felt, .24, .1, 0, 0, .55);
const INK = glaze(TONE.ink, .36, .35);
INK.c.lerp(new Color(TONE.violet), .07);
/** Behind the visor, dull enough that only the eyes show. */
const GLASS = glaze(TONE.ink, .5, .1, 0, 0, .45);
const VIOLET = glaze(TONE.violet, .38, .3, 0, 0, .13);
const BRASS = glaze(TONE.gilt, .26, .72);
const BRONZE = glaze(TONE.bronze, .34, .6);
/** Lamp channels: 1 seams, 2 heart, 3 voice, then one for each vane. */
const VANE_LAMP = 4, COUNT = 12, LAMPS = VANE_LAMP + COUNT;
const lampGlaze = (lamp: number) => glaze(TONE.light, .4, 0, lamp, 1);
const SEAM = lampGlaze(1), HEART = lampGlaze(2), VOICE = lampGlaze(3);

// ── Forge ─────────────────────────────────────────────────────────────────────────────────
interface Piece { p: number[]; i: number[]; e?: number[]; /** How much of the glaze's lamp each point shows. */ k?: number[] }

/** Collects rigid pieces, each bound to one bone, into a single skinned geometry. */
class Forge {
  readonly bones: Bone[] = [];
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private s: number[] = [];
  private b: number[] = [];
  private i: number[] = [];
  readonly ink: number[] = [];

  bone(parent: Group | Bone, x = 0, y = 0, z = 0): Bone {
    const bone = new Bone();
    bone.position.set(x, y, z);
    parent.add(bone);
    this.bones.push(bone);
    return bone;
  }

  /** `side` -1 mirrors the piece in x. Normals are area weighted, so narrow bevels stay crisp. */
  add(bone: Bone, g: Glaze, piece: Piece, side = 1): this {
    const base = this.p.length / 3, count = piece.p.length / 3, which = this.bones.indexOf(bone);
    const n = new Float64Array(piece.p.length), p = piece.p;
    for (let k = 0; k < p.length; k += 3) this.p.push(p[k] * side, p[k + 1], p[k + 2]);
    for (let k = 0; k < piece.i.length; k += 3) {
      const a = piece.i[k] * 3, b = piece.i[k + 1] * 3, c = piece.i[k + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const v of [a, b, c]) { n[v] += x; n[v + 1] += y; n[v + 2] += z; }
      if (side > 0) this.i.push(base + a / 3, base + b / 3, base + c / 3);
      else this.i.push(base + a / 3, base + c / 3, base + b / 3);
    }
    // Reserve linework for silhouettes. Thin inlays and the overlapping leaves
    // already have a dark return and would resolve as a spray of black pixels.
    if (g === STONE || g === BONE || g === LACQUER || g === INK || g === GLASS) {
      for (let k = this.i.length - piece.i.length; k < this.i.length; k++) this.ink.push(this.i[k]);
    }
    for (let k = 0; k < count; k++) {
      const x = n[k * 3], y = n[k * 3 + 1], z = n[k * 3 + 2], l = sqrt(x * x + y * y + z * z) || 1;
      this.n.push(x / l * side, y / l, z / l);
      // A worn, paler edge: it is what makes a plate read as a thing with thickness.
      const wear = 1 + .5 * (piece.e?.[k] ?? 0);
      this.c.push(g.c.r * wear, g.c.g * wear, g.c.b * wear);
      this.s.push(g.r, g.m, g.lamp ?? 0, (g.k ?? 0) * (piece.k?.[k] ?? 1));
      this.b.push(which, 0, 0, 0);
    }
    return this;
  }

  both(l: Bone, r: Bone, g: Glaze, piece: Piece): this {
    return this.add(l, g, piece, -1).add(r, g, piece, 1);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry(), weights = new Float32Array(this.b.length);
    for (let k = 0; k < weights.length; k += 4) weights[k] = 1;
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.c, 3));
    g.setAttribute('surf', new Float32BufferAttribute(this.s, 4));
    g.setAttribute('skinIndex', new Uint16BufferAttribute(this.b, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
    g.setIndex(this.i);
    return g;
  }
}

/** A smooth curve through evenly spaced values. */
function pf(...v: number[]) {
  const n = v.length - 1;
  return (t: number) => {
    const x = clamp01(t) * n, i = min(n - 1, Math.floor(x)), f = x - i;
    const b = v[i], c = v[i + 1], a = v[i - 1] ?? 2 * b - c, d = v[i + 2] ?? 2 * c - b;
    return b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  };
}

type Surface = (u: number, v: number) => P3;
interface PlateOptions { nu?: number; nv?: number; t?: number; b?: number; cu?: number[]; cv?: number[] }
/** Grid lines, with a tight pair either side of any crease. */
function lines(n: number, creases: number[]) {
  const out = Array.from({ length: n + 1 }, (_, i) => i / n).filter((t) => creases.every((c) => abs(c - t) > .4 / n));
  for (const c of creases) out.push(c - .008, c + .008);
  return out.sort((a, b) => a - b);
}
/** A curved plate with real thickness and a bevelled edge. Returns its face and its lining. */
function plate(f: Surface, { nu = 10, nv = 8, t = .007, b = .0028, cu = [], cv = [] }: PlateOptions = {}): [Piece, Piece] {
  const us = lines(nu, cu), vs = lines(nv, cv), E = .012;
  const du = [t, b, ...us.map(() => 0), b, t], dv = [t, b, ...vs.map(() => 0), b, t];
  const pu = [0, 0, ...us.map((u) => mix(E, 1 - E, u)), 1, 1], pv = [0, 0, ...vs.map((v) => mix(E, 1 - E, v)), 1, 1];
  const face: Piece = { p: [], i: [], e: [] }, lining: Piece = { p: [], i: [] };
  const w = pu.length, h = pv.length, e = 1e-3;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = pu[i], v = pv[j], p = f(u, v);
    const cu0 = max(.02, min(.98, u)), cv0 = max(.02, min(.98, v));
    const a = f(cu0 - e, cv0), b1 = f(cu0 + e, cv0), c = f(cu0, cv0 - e), d = f(cu0, cv0 + e);
    const ux = b1[0] - a[0], uy = b1[1] - a[1], uz = b1[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = sqrt(x * x + y * y + z * z) || 1;
    x /= l; y /= l; z /= l;
    const k = max(du[i], dv[j]);
    face.p.push(p[0] - x * k, p[1] - y * k, p[2] - z * k);
    face.e!.push(k === b ? 1 : 0);
    lining.p.push(p[0] - x * t, p[1] - y * t, p[2] - z * t);
    if (!i || !j) continue;
    const q = j * w + i;
    face.i.push(q - w - 1, q - w, q - 1, q - w, q, q - 1);
    if (i > 1 && i < w - 1 && j > 1 && j < h - 1) lining.i.push(q - w - 1, q - 1, q - w, q - w, q - 1, q);
  }
  return [face, lining];
}

interface Wrap {
  a: P2; y: P2; rx: (v: number) => number; rz: (v: number) => number;
  oz?: (v: number) => number; top?: (u: number) => number; bot?: (u: number) => number;
  /** [angle, height, half width]: a keel down the plate. */
  keel?: P3;
}
/** A plate wrapped round a limb or trunk. Angles run from +Z towards +X. */
const wrap = ({ a, y, rx, rz, oz, top, bot, keel }: Wrap): Surface => (u, v) => {
  const t = mix(a[0], a[1], u), h = mix(y[0] + (bot?.(u) ?? 0), y[1] + (top?.(u) ?? 0), v);
  const k = keel ? keel[1] * max(0, 1 - abs(t - keel[0]) / keel[2]) : 0;
  return [(rx(v) + k) * sin(t), h, (rz(v) + k) * cos(t) + (oz?.(v) ?? 0)];
};
const peak = (at: number, h: number, w = .5) => (u: number) => h * max(0, 1 - abs(u - at) / w);

/** Polygon outlines for hulls, as (x, z), corners eased. */
function eased(points: P2[], k = .12): P2[] {
  return points.flatMap((p, i) => {
    const a = points[(i + points.length - 1) % points.length], b = points[(i + 1) % points.length];
    return [[mix(p[0], a[0], k), mix(p[1], a[1], k)], [mix(p[0], b[0], k), mix(p[1], b[1], k)]] as P2[];
  });
}
const ring = (n: number, flat = 0): P2[] => Array.from({ length: n }, (_, i) => {
  const a = i / n * TAU, s = sin(a), c = cos(a), p = 1 - flat * .5;
  return [Math.sign(s) * abs(s) ** p, Math.sign(c) * abs(c) ** p] as const;
});
const ROUND = ring(16), SOFT = ring(12, .7);
const SHARP = eased([[-.3, 1], [.3, 1], [.95, .35], [.9, -.5], [.45, -1], [-.45, -1], [-.9, -.5], [-.95, .35]]);
type Row = readonly [y: number, sx: number, sz?: number, ox?: number, oz?: number];
/** A closed hull through a stack of rows, bevelled at every row. */
function hull(rows: Row[], outline: P2[] = SHARP, crisp = .1): Piece {
  const full = rows.map(([y, sx, sz = sx, ox = 0, oz = 0]) => [y, sx, sz, ox, oz]);
  const all: number[][] = [];
  full.forEach((r, i) => {
    const near = (o?: number[]) => { if (o) all.push(r.map((v, k) => mix(v, o[k], crisp))); };
    if (!crisp) all.push(r);
    else if (i && i < full.length - 1) { near(full[i - 1]); near(full[i + 1]); }
    else all.push(r);
  });
  const lid = (r: number[], k: number) => [r[0], r[1] * k, r[2] * k, r[3], r[4]];
  all.unshift(lid(all[0], 0), lid(all[0], .92));
  all.push(lid(all[all.length - 1], .92), lid(all[all.length - 1], 0));
  const n = outline.length, out: Piece = { p: [], i: [] };
  all.forEach(([y, sx, sz, ox, oz], r) => outline.forEach(([x, z], j) => {
    out.p.push(ox + x * sx, y, oz + z * sz);
    if (!r) return;
    const a = r * n + j, b = r * n + (j + 1) % n;
    out.i.push(a - n, b - n, a, b - n, b, a);
  }));
  return out;
}
/** Rows run down when the first is the higher, so flip those. */
const down = (rows: Row[], outline?: P2[], crisp?: number) => hull([...rows].reverse(), outline, crisp);

/** A flat shape built up along z: windows, badges, tiles. Outline runs clockwise from the top. */
function prism(outline: P2[], rows: P2[], x = 0, y = 0): Piece {
  const g = hull(rows.map(([z, k]) => [z, k]), outline, 0);
  for (let k = 0; k < g.p.length; k += 3) {
    const [px, pz, py] = [g.p[k], g.p[k + 1], g.p[k + 2]];
    g.p[k] = px + x; g.p[k + 1] = py + y; g.p[k + 2] = pz;
  }
  // Swapping two axes turns the faces inside out.
  for (let k = 0; k < g.i.length; k += 3) [g.i[k], g.i[k + 1]] = [g.i[k + 1], g.i[k]];
  return g;
}
/** The hall's arch, w wide and h tall, standing on y = 0. */
const arch = (w: number, h: number): P2[] => {
  const top = Array.from({ length: 13 }, (_, i) => {
    const a = -PI / 2 + i / 12 * PI;
    return [w * sin(a), h - w + w * cos(a)] as P2;
  });
  return [...top, [w, 0], [0, 0], [-w, 0]];
};

const curve = (pts: P3[]) => new CatmullRomCurve3(pts.map((p) => new Vector3(...p)));
/** A lens-section blade swept along a curve: `w` across, `h` through. `flat` is the way it is wide. */
function sweep(pts: P3[], w: (t: number) => number, h: (t: number) => number, flat: P3, n = 14): Piece {
  const c = curve(pts), out: Piece = { p: [], i: [] }, t = new Vector3(), a = new Vector3(), b = new Vector3(), f = new Vector3(...flat);
  const lens: P2[] = eased([[1, 0], [0, 1], [-1, 0], [0, -1]], .06), m = lens.length;
  for (let r = 0; r <= n; r++) {
    const k = r / n, q = c.getPoint(k);
    c.getTangent(k, t);
    a.copy(f).addScaledVector(t, -f.dot(t)).normalize();
    b.crossVectors(a, t);
    for (let j = 0; j < m; j++) {
      const x = lens[j][0] * w(k), y = lens[j][1] * h(k);
      out.p.push(q.x + a.x * x + b.x * y, q.y + a.y * x + b.y * y, q.z + a.z * x + b.z * y);
      if (!r) continue;
      const u = r * m + j, v = r * m + (j + 1) % m;
      out.i.push(u - m, u, v - m, v - m, u, v);
    }
  }
  return out;
}
/** A thin wire along points: trims, piping, seams. */
function wire(pts: P3[], r = .002, n = 0, sides = 5, closed = false): Piece {
  const c = curve(pts), out: Piece = { p: [], i: [] }, t = new Vector3(), a = new Vector3(), b = new Vector3();
  c.closed = closed;
  const steps = n || pts.length * 3;
  for (let q = 0; q <= steps; q++) {
    const p = c.getPoint(q / steps);
    c.getTangent(q / steps, t);
    a.set(abs(t.y) > .9 ? 1 : 0, abs(t.y) > .9 ? 0 : 1, 0).cross(t).normalize();
    b.crossVectors(t, a);
    for (let j = 0; j < sides; j++) {
      const x = r * cos(j / sides * TAU), y = r * sin(j / sides * TAU);
      out.p.push(p.x + a.x * x + b.x * y, p.y + a.y * x + b.y * y, p.z + a.z * x + b.z * y);
      if (!q) continue;
      const u = q * sides + j, v = q * sides + (j + 1) % sides;
      out.i.push(u - sides, v - sides, u, v - sides, v, u);
    }
  }
  return out;
}
/** A line drawn on a plate, given in its own coordinates and lifted clear of it. */
const inlay = (f: Surface, uv: P2[], r = .0022, lift = 1) =>
  wire(uv.map(([u, v]) => { const p = f(u, v); return [p[0] * lift, p[1], p[2] * lift] as const; }), r, uv.length * 2, 4);
/** A scored panel line: straight between its points. */
const score = (f: Surface, uv: P2[], r = .0017) =>
  inlay(f, uv.flatMap(([u, v], i) => i ? run(5, (t) => [mix(uv[i - 1][0], u, t), mix(uv[i - 1][1], v, t)]).slice(1) : [[u, v] as P2]), r, 1.006);
const run = (n: number, f: (t: number) => P2): P2[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));
function move(g: Piece, x: number, y: number, z: number, turn?: Euler): Piece {
  const v = new Vector3();
  for (let k = 0; k < g.p.length; k += 3) {
    v.set(g.p[k], g.p[k + 1], g.p[k + 2]);
    if (turn) v.applyEuler(turn);
    g.p[k] = v.x + x; g.p[k + 1] = v.y + y; g.p[k + 2] = v.z + z;
  }
  return g;
}
/** A turned boss: a disc on edge, facing +X. */
const boss = (r: number, d: number, x: number, y: number, z: number) =>
  move(hull([[0, r * .86], [d * .5, r], [d, r * .82]], ROUND, .15), x, y, z, new Euler(0, 0, -PI / 2));

// ── Proportions ───────────────────────────────────────────────────────────────────────────
const THIGH = .435, SHIN = .435, UPPER = .235, FORE = .225, LEAF = .46;

function figure(rig: Group) {
  const f = new Forge();
  const pelvis = f.bone(rig), chest = f.bone(pelvis, 0, .115, 0), head = f.bone(chest, 0, .375, -.004);
  const pair = (parent: Group | Bone, x = 0, y = 0, z = 0) => [f.bone(parent, -x, y, z), f.bone(parent, x, y, z)] as const;

  // Trunk: a dark frame, a wasp waist, and two breastplates parted round an arch of light.
  f.add(pelvis, INK, hull([[-.075, .03, .035], [-.04, .082, .062], [.02, .088, .066], [.055, .06, .05], [.12, .05, .043]]));
  for (const [y, r] of [[.052, .066], [.075, .06], [.098, .057]] as const)
    f.add(pelvis, y === .075 ? BRONZE : SHADE, hull([[y, r * .96, r * .8], [y + .008, r, r * .86], [y + .017, r * .94, r * .78]], SHARP));
  f.add(chest, INK, hull([[-.012, .052, .044], [.05, .078, .062], [.15, .128, .088], [.27, .148, .092], [.325, .105, .075], [.35, .05, .05], [.4, .038, .042, 0, .004]]));
  const breast = wrap({
    a: [.19, 1.42], y: [.128, .315], rx: pf(.104, .15, .178, .182, .15), rz: pf(.094, .128, .139, .124, .082),
    bot: (u) => -.052 * (1 - u) ** 1.6 + .035 * u, top: (u) => .018 * sin(PI * min(1, u * 1.3)) - .03 * u * u,
    keel: [.62, .012, .5],
  });
  const [bf, bl] = plate(breast, { nu: 14, nv: 12, t: .011, b: .004, cu: [.35], cv: [.6] });
  f.both(chest, chest, VIOLET, bf).both(chest, chest, INK, bl);
  f.both(chest, chest, BRASS, inlay(breast, run(10, (t) => [.05, mix(.03, .97, t)]), .0036, 1.004));
  // Ribbed travertine spandrels flare out from the lit centre arch.
  const arcade: Surface = (u, v) => {
    const a = .055 + .89 * u;
    const p = breast(a, .15 + .84 * v - .11 * sin(PI * u) * (1 - v));
    const depth = 1.066 + .035 * sin(PI * 4 * u) ** 2 * sin(PI * v) ** .4;
    return [p[0] * depth, p[1], p[2] * depth];
  };
  f.both(chest, chest, STONE, plate(arcade, { nu: 30, nv: 9, t: .009 })[0]);
  f.both(chest, chest, BRASS, inlay(arcade, run(22, t => [t, .02]), .0038, 1.01));
  // Three vaulted recesses on either side, cut to the curvature of the cuirass.
  // Each has a brass reveal, a dark soffit and a smaller stone pier inside it.
  for (let i = 0; i < 3; i++) {
    for (const [g, half, rise, lift] of [[BRASS, .132, .17, .005], [INK, .105, .147, .008], [CUT, .066, .107, .011]] as const) {
      const niche: Surface = (u, v) => {
        const x = 2 * u - 1;
        const a = .175 + .293 * i + x * half;
        const h = .56 + rise * sqrt(max(0, 1 - x * x)) + .08 * (2 - i);
        const p = arcade(a, mix(.105, h, v));
        const theta = .19 + 1.23 * (.055 + .89 * a);
        return [p[0] + lift * sin(theta), p[1], p[2] + lift * cos(theta)];
      };
      f.both(chest, chest, g, plate(niche, { nu: 8, nv: 6, b: .0008, t: .0035 })[0]);
    }
  }
  const rib = wrap({ a: [.32, 1.75], y: [.012, .1], rx: pf(.066, .1, .124), rz: pf(.056, .083, .1), bot: (u) => .02 * u, top: (u) => .036 * u });
  const [rf] = plate(rib, { nu: 9, nv: 4, t: .009, b: .003 });
  f.both(chest, chest, LACQUER, rf);
  // The heart: the front door of the building, lit from inside, on two steps.
  f.add(chest, BRASS, prism(arch(.033, .132), [[.09, 1], [.152, 1], [.156, .96]], 0, .15));
  f.add(chest, INK, prism(arch(.026, .119), [[.14, 1], [.158, 1]], 0, .153));
  f.add(chest, HEART, prism(arch(.016, .101), [[.14, 1], [.16, 1], [.163, .8]], 0, .157));
  f.add(chest, BRASS, prism([[-.034, .009], [.034, .009], [.034, 0], [-.034, 0]], [[.09, 1], [.161, 1]], 0, .141));
  f.add(chest, BRONZE, prism([[-.026, .018], [.026, .018], [.017, 0], [-.017, 0]], [[.09, 1], [.125, 1]], 0, .108));
  // Back: shoulder blades, a spine of inlaid light, and the socket the vanes steer by.
  const scapula = wrap({ a: [1.72, 2.98], y: [.09, .315], rx: pf(.1, .158, .172, .14), rz: pf(.082, .112, .118, .08), bot: (u) => .09 * (1 - u), top: (u) => .01 * u });
  const [sf] = plate(scapula, { nu: 10, nv: 8, t: .01, b: .0035, cv: [.55] });
  f.both(chest, chest, BONE, sf);
  f.add(chest, SEAM, wire([[0, .02, -.066], [0, .12, -.094], [0, .22, -.106], [0, .3, -.09]], .004));
  f.add(chest, BRASS, move(hull([[0, .034], [.012, .04], [.02, .031]], ROUND, .15), 0, .235, -.098, new Euler(-PI / 2, 0, 0)));

  for (const [y, w] of [[.352, .05], [.37, .046], [.388, .043]] as const) f.add(chest, BRONZE, hull([[y, w * .96, w], [y + .005, w, w * 1.05], [y + .01, w * .95, w]], ROUND, .2));

  // A collar that stands to the jaw: the one piece of dress, and it is armour.
  const lo = curve([[.03, .3, .098], [.082, .322, .076], [.108, .342, .012], [.086, .356, -.062], [.028, .362, -.092]]);
  const hi = curve([[.062, .328, .136], [.12, .372, .096], [.146, .402, .006], [.112, .428, -.09], [.03, .43, -.126]]);
  const collar: Surface = (u, v) => {
    const a = lo.getPoint(u), b = hi.getPoint(u), k = v * v * .35 + v * .65;
    return [mix(a.x, b.x, k), mix(a.y, b.y, v), mix(a.z, b.z, k)];
  };
  const [cf, cl] = plate(collar, { nu: 12, nv: 4, t: .007, b: .0025 });
  f.both(chest, chest, VIOLET, cl).both(chest, chest, BONE, cf);
  f.both(chest, chest, BRASS, wire(run(14, (t) => [t, 1]).map(([u, v]) => collar(u, v)), .0032, 30));

  // ── Head: a heron's helm. Everything sweeps back from a face that is mostly eyes.
  const H = 1.16, big = (p: P3): P3 => [p[0] * H, p[1] * H, p[2] * H];
  const helm: Surface = (u, v) => {
    const a = mix(-PI, PI, u), q = abs(a), back = max(0, -cos(a));
    // The brow is a visor: level over the eyes, a small step up at the middle, then down behind the ear.
    const e0 = mix(mix(.36, .27, step(.1, .95, q)), -.62, step(1.12, 1.5, q)), e = mix(e0, PI / 2, v), c = cos(e);
    const hood = .014 * (1 - step(0, .22, v)) * (1 - step(.7, 1.3, q)), keel = .012 * max(0, 1 - q / .26) * c;
    return big([.082 * c * sin(a) * (1 + hood * 4), .118 + (.09 + .014 * back) * sin(e), (.093 + .03 * back) * c * cos(a) + keel + hood + .002]);
  };
  const [hf, hl] = plate(helm, { nu: 48, nv: 14, t: .01, b: .003, cu: [.5], cv: [.2] });
  f.add(head, STONE, hf).add(head, INK, hl);
  const brow = (lift: number) => (t: number): P3 => { const p = helm(mix(.3, .7, t), 0); return [p[0] * lift, p[1], p[2] * lift]; };
  f.add(head, BRASS, wire(Array.from({ length: 31 }, (_, i) => brow(1.005)(i / 30)), .0034, 60));
  f.add(head, BRASS, prism([[0, .034], [.009, .026], [.006, -.006], [-.006, -.006], [-.009, .026]], [[.09, 1], [.131, 1], [.134, .7]], 0, .178));
  // The dark glass the eyes live behind: one unbroken band from temple to temple.
  f.add(head, GLASS, hull(([[.005, .036, .046, 0, .01], [.04, .064, .076, 0, .006], [.08, .076, .086, 0, .003], [.15, .077, .086, 0, 0], [.17, .066, .074, 0, 0]] as Row[]).map((row) => row.map((n) => (n ?? 0) * H) as unknown as Row), ring(28), .2));
  const jaw = wrap({
    a: [-1.32, 1.32], y: [-.012, .062], rx: pf(.045, .068, .079, .082), rz: pf(.075, .089, .096, .094), oz: () => .004,
    top: (u) => .055 * (2 * abs(u - .5)) ** 2.4 - .006 * exp(-(((u - .5) / .08) ** 2)), bot: (u) => .036 * (2 * abs(u - .5)) ** 1.6, keel: [0, .01, .42],
  });
  const chin: Surface = (u, v) => big(jaw(u, v));
  f.add(head, BONE, plate(chin, { nu: 22, nv: 8, t: .008, b: .0028, cu: [.5], cv: [.5] })[0]);
  f.add(head, BRASS, inlay(chin, run(22, (t) => [mix(.03, .97, t), .99]), .0022, 1.004));
  // Louvres where a mouth would be. They light with the voice.
  for (const v of [.3, .52, .74]) f.both(head, head, VOICE, inlay(chin, run(4, (t) => [mix(.535, .6 + .05 * v, t), v + .05 * t]), .0026, 1.008));
  // Ear bosses, and swept blades that work like ears.
  f.both(head, head, BRASS, boss(.029, .016, .084 * H, .108 * H, -.012)).both(head, head, INK, boss(.021, .004, .084 * H + .015, .108 * H, -.012));
  f.both(head, head, SEAM, boss(.01, .006, .084 * H + .016, .108 * H, -.012));
  const [earL, earR] = pair(head, .1 * H, .11 * H, -.014), crest = f.bone(head, 0, .2 * H, .03);
  f.both(earL, earR, BONE, sweep([[.004, -.012, .04], [.012, .008, -.03], [.02, .034, -.12], [.022, .078, -.225]], pf(.012, .027, .02, .001), pf(.005, .007, .005, .001), [0, 1, .3], 16));
  f.both(earL, earR, BRASS, wire([[.01, -.01, .034], [.019, .008, -.03], [.0255, .034, -.12], [.024, .07, -.205]], .0024));
  // The crest: a heron's plume, from the brow over the crown and off the back.
  f.add(crest, BONE, sweep([[0, -.03, .062], [0, .012, .02], [0, .028, -.07], [0, .006, -.17], [0, -.03, -.27]], pf(.006, .024, .034, .024, .001), pf(.005, .011, .01, .006, .001), [0, 1, 0], 22));
  f.add(crest, BRASS, wire([[0, -.022, .07], [0, .037, .024], [0, .063, -.07], [0, .031, -.17], [0, -.027, -.268]], .003, 26));
  f.both(crest, crest, SHADE, sweep([[.018, -.026, .02], [.028, -.004, -.06], [.03, -.03, -.16], [.022, -.075, -.24]], pf(.004, .017, .014, .001), pf(.004, .006, .004, .001), [0, 1, 0], 14));

  // A canted brass orbit on the helm. The dark lower lip keeps it
  // distinct even against the bright key light in the rotunda.
  const orbit = (radius: number, h: number) => Array.from({ length: 32 }, (_, j): P3 => {
    const a = TAU * j / 32;
    return [radius * sin(a), h + .048 * (1 - cos(a)) + .04 * sin(a), radius * cos(a) - .016];
  });
  f.add(head, BRONZE, wire(orbit(.186, .209), .009, 64, 8, true));
  f.add(head, BRASS, wire(orbit(.189, .215), .006, 64, 8, true));
  f.add(head, SEAM, wire(orbit(.191, .21), .003, 64, 6, true));

  // A little sun on the brass rail, offset like the mark on the floor dial.
  const sun = orbit(.19, .214)[28];
  f.add(head, BRASS, move(hull([[-.017, .009], [0, .021], [.017, .009]], ROUND), ...sun));
  f.add(head, HEART, move(hull([[-.012, .01], [0, .014], [.012, .01]], ROUND), sun[0] - .009, sun[1], sun[2] + .012));

  // ── Shoulders: lames that flare like a cornice.
  const shoulders = pair(chest, .178, .292, -.004), uppers = pair(chest), fores = pair(chest);
  for (let j = 2; j >= 0; j--) {
    const rx = .098 - .011 * j, y0 = -.034 * j;
    const lame: Surface = (u, v) => {
      const b = mix(-1.28, 1.28, u), th = mix(j ? .75 : -.6, j ? 1.78 : 1.36, v), c = cos(b * .82), flare = (j ? .012 : .03) * v ** 3;
      const up = (j ? 0 : .018) * max(0, 1 - abs(b) / .8) * sin(PI * clamp01(v * 1.15));
      const flute = j ? 0 : .011 * sin(PI * u * 8) ** 2 * sin(PI * v) ** .5;
      return [(rx + up + flute) * sin(th) * c + flare - .012, (.09 + up + flute) * cos(th) * c + y0 + flare * .7, (.096 + flute) * sin(b)];
    };
    const [lf, ll] = plate(lame, { nu: j ? 12 : 40, nv: 8, t: .008, b: .003 });
    f.both(...shoulders, j === 1 ? LACQUER : j ? CUT : STONE, lf).both(...shoulders, VIOLET, ll);
    f.both(...shoulders, BRASS, wire(run(14, (t) => [mix(.02, .98, t), 1]).map(([u, v]) => lame(u, v)), j ? .002 : .0032, 28));
  }

  // ── Arms: thin inside, heavy at the gauntlet.
  f.both(...uppers, INK, down([[.01, .03], [-.05, .034, .036], [-.16, .028, .03], [-UPPER, .024, .026]]));
  const band = wrap({ a: [-1.9, 1.9], y: [-.175, -.09], rx: pf(.036, .041, .04), rz: pf(.036, .041, .041), top: peak(.5, .02), bot: peak(.5, -.018) });
  f.both(...uppers, LACQUER, plate(band, { nu: 12, nv: 3, t: .006, cu: [.5] })[0]);
  f.both(...fores, INK, down([[.012, .024], [-.03, .029], [-.12, .026], [-FORE, .02]]));
  for (const s of [-1, 1]) f.both(...fores, BRASS, move(boss(.021, .01, .021, 0, 0), 0, 0, 0, s < 0 ? new Euler(0, PI, 0) : undefined));
  const gaunt = wrap({
    a: [-2.5, 2.5], y: [-FORE + .012, -.035], rx: pf(.031, .036, .046, .05, .044), rz: pf(.031, .036, .045, .049, .043),
    top: (u) => .05 * (2 * abs(u - .5)) ** 2, bot: peak(.5, -.012), keel: [0, .009, .7],
  });
  const [gf, gl] = plate(gaunt, { nu: 18, nv: 9, t: .007, cu: [.5], cv: [.62] });
  f.both(...fores, BONE, gf).both(...fores, VIOLET, gl);
  f.both(...fores, SEAM, inlay(gaunt, run(8, (t) => [.5, mix(.1, .72, t)]), .0026, 1.02));
  f.both(...fores, BRASS, inlay(gaunt, run(16, (t) => [mix(.02, .98, t), .02]), .0034, 1.01));
  f.both(...fores, BONE, sweep([[0, -.15, -.034], [0, -.07, -.05], [0, .01, -.06], [0, .07, -.058]], pf(.006, .02, .016, .001), pf(.006, .009, .007, .001), [0, .3, 1]));

  // ── Hands. Fingers run down -Y, the palm looks +Z, the thumb is on the outside.
  const hands = pair(chest), grips = [0, 1].map((k) => {
    const root = hands[k], first = f.bone(root, 0, -.072, 0), last = f.bone(first, 0, -.042, 0);
    const index = f.bone(root, (k ? 1 : -1) * .026, -.07, 0), tip = f.bone(index, 0, -.042, 0), thumb = f.bone(root, (k ? 1 : -1) * .03, -.026, .006);
    return { root, first, last, index, tip, thumb };
  });
  const [L, R] = grips;
  f.both(L.root, R.root, INK, down([[.012, .018], [-.012, .024, .015], [-.05, .034, .014], [-.074, .032, .012]], SOFT));
  f.both(L.root, R.root, BONE, down([[-.006, .024, .008, 0, -.012], [-.03, .034, .01, 0, -.012], [-.066, .036, .009, 0, -.011], [-.074, .03, .006, 0, -.009]], SHARP));
  f.both(L.root, R.root, BRASS, down([[.016, .022], [.006, .026], [-.006, .023]], ROUND));
  const digit = (x: number, r: number, l: number, taper: number) => down([[.004, r * .8], [-.008, r], [-l * .8, r * .95], [-l, r * taper]].map(([y, w]) => [y, w, w, x, 0] as const), ring(8, .7), 0);
  for (const [x, l] of [[.0085, 1.04], [-.009, 1], [-.026, .86]] as const) {
    f.both(L.first, R.first, BONE, digit(x, .0092, .042 * l, .85)).both(L.last, R.last, BONE, digit(x, .0084, .044 * l, .45));
  }
  f.both(L.index, R.index, BONE, digit(0, .0092, .042, .85)).both(L.tip, R.tip, BONE, digit(0, .0084, .042, .45));
  f.both(L.thumb, R.thumb, BONE, digit(0, .0105, .062, .5));

  // ── Hips: a keel plate in front, a pair of winged tassets.
  const tabard = f.bone(pelvis, 0, .03, .066), tassets = pair(pelvis, .086, .03, 0), tail = f.bone(pelvis, 0, .03, -.06);
  const tab: Surface = (u, v) => {
    const y = 1 - v, w = (.042 + .012 * y) * (1 - max(0, (y - .62) / .38) ** 1.4), x = (u * 2 - 1) * max(.0015, w);
    return [x, -.27 * y, .012 + .022 * sin(PI * y * .6) - abs(x) * .42];
  };
  const [tf, tl] = plate(tab, { nu: 8, nv: 12, t: .007, cu: [.5] });
  for (const [bone, turn] of [[tabard, 0], [tail, PI]] as const) {
    f.add(bone, BONE, move({ ...tf, p: [...tf.p] }, 0, 0, 0, new Euler(0, turn, 0))).add(bone, VIOLET, move({ ...tl, p: [...tl.p] }, 0, 0, 0, new Euler(0, turn, 0)));
    f.add(bone, BRASS, move(wire([[0, -.02, .02], [0, -.1, .033], [0, -.18, .038], [0, -.262, .036]], .003), 0, 0, 0, new Euler(0, turn, 0)));
  }
  f.add(pelvis, BRASS, prism([[0, .024], [.03, .012], [.03, -.012], [0, -.026], [-.03, -.012], [-.03, .012]], [[.05, 1], [.082, 1], [.09, .7]], 0, .026));
  const tasset: Surface = (u, v) => {
    const a = mix(-1.05, 1.2, u), y = 1 - v, r = .042 + .052 * y ** 1.3;
    return [r * cos(a) - .02, -.21 * y * (1 - .28 * abs(u - .55)) + .02, .078 * sin(a) * (1 + .3 * y)];
  };
  // u runs front to back here, so the face looks out.
  const [ff, fl] = plate((u, v) => { const p = tasset(1 - u, v); return [p[0], p[1], p[2]]; }, { nu: 12, nv: 8, t: .008, cv: [.35] });
  f.both(...tassets, LACQUER, ff).both(...tassets, VIOLET, fl);
  f.both(...tassets, BRASS, wire(run(14, (t) => [mix(.02, .98, t), 0]).map(([u, v]) => tasset(1 - u, v)), .003, 28));

  // ── Legs: very long, and all the weight is below the knee.
  const thighs = pair(rig), shins = pair(rig), feet = pair(rig);
  f.both(...thighs, INK, down([[.02, .05, .055], [-.06, .058, .062], [-.22, .046, .05], [-.38, .034, .038], [-THIGH, .03, .034]]));
  const cuisse = wrap({
    a: [-1.15, 1.75], y: [-.355, -.075], rx: pf(.04, .052, .062, .066), rz: pf(.044, .056, .066, .07),
    bot: peak(.4, -.03, .4), top: (u) => .045 * u - .02, keel: [.05, .01, .8],
  });
  f.both(...thighs, SHADE, plate(cuisse, { nu: 14, nv: 10, t: .008, cu: [.414] })[0]);
  f.both(...thighs, INK, score(cuisse, [[.03, .62], [.414, .42], [.72, .5], [.97, .5]])).both(...thighs, INK, score(cuisse, [[.2, .97], [.2, .72], [.3, .64]]));
  f.both(...thighs, LACQUER, plate(wrap({ a: [.55, 1.95], y: [-.29, -.14], rx: pf(.058, .068, .072), rz: pf(.061, .07, .074), bot: (u) => .03 * u, top: (u) => .03 * u }), { nu: 8, nv: 4, t: .008, b: .003 })[0]);
  f.both(...thighs, BRASS, inlay(cuisse, run(14, (t) => [mix(.02, .98, t), .03]), .0026, 1.01));
  f.both(...thighs, SEAM, inlay(cuisse, run(8, (t) => [.72, mix(.25, .85, t)]), .0026, 1.012));
  f.both(...shins, INK, down([[.02, .03, .032], [-.06, .042, .046, 0, -.008], [-.17, .045, .054, 0, -.016], [-.33, .024, .03, 0, -.004], [-SHIN, .022, .026]]));
  for (const s of [-1, 1]) f.both(...shins, BRASS, move(boss(.027, .012, .028, 0, 0), 0, 0, 0, s < 0 ? new Euler(0, PI, 0) : undefined));
  const greave = wrap({
    a: [-2.15, 2.15], y: [-.41, -.05], rx: pf(.033, .036, .05, .062, .06), rz: pf(.034, .037, .05, .06, .056), oz: pf(0, 0, -.006, -.008, -.002),
    top: (u) => .012 - .02 * (2 * abs(u - .5)), bot: (u) => .03 * (2 * abs(u - .5)) - .012, keel: [0, .02, 1],
  });
  // The lower leg is fluted like the columns it stands among.
  const fluted = (g: Surface, n: number, deep: number, lo: number, hi: number): Surface => (u, v) => {
    const p = g(u, v), k = 1 - deep * (1 - abs(sin(PI * n * u))) ** 1.4 * hold(lo, lo + .06, hi - .08, hi, v) * step(.04, .12, 1 - abs(2 * u - 1) * .9);
    return [p[0] * k, p[1], p[2] * k];
  };
  const [ef, el] = plate(fluted(greave, 8, .18, .1, .74), { nu: 40, nv: 11, t: .008 });
  f.both(...shins, STONE, ef).both(...shins, VIOLET, el);
  f.both(...shins, BRASS, inlay(greave, run(18, (t) => [mix(.02, .98, t), .02]), .0032, 1.01));
  f.both(...shins, BRASS, inlay(greave, run(18, (t) => [mix(.03, .97, t), .8]), .0026, 1.012));
  f.both(...shins, SEAM, inlay(greave, run(10, (t) => [mix(.3, .7, t), .88]), .0028, 1.012));
  // Knee: a lancet that stands proud of the thigh.
  const knee = wrap({ a: [-1.1, 1.1], y: [-.058, .032], rx: pf(.034, .044, .04), rz: pf(.062, .062, .05), top: peak(.5, .066, .36), bot: peak(.5, -.02), keel: [0, .015, .6] });
  f.both(...shins, BONE, plate(knee, { nu: 12, nv: 6, t: .009, cu: [.5] })[0]);
  f.both(...shins, BRASS, inlay(knee, run(16, (t) => [mix(.03, .97, t), .98]), .0026, 1.01));
  // Heel spurs: a pair of fins off the calf.
  f.both(...shins, BONE, sweep([[.03, -.23, -.03], [.045, -.13, -.066], [.05, -.03, -.086], [.05, .05, -.092]], pf(.004, .024, .018, .001), pf(.004, .006, .005, .001), [0, .2, 1]));
  f.both(...feet, INK, hull([[-.055, .026, .034, 0, -.004], [-.02, .029, .034], [.02, .026, .03]]));
  const sole = wrap({ a: [-1.75, 1.75], y: [-.082, -.012], rx: pf(.041, .042, .035), rz: pf(.168, .112, .052), oz: pf(-.012, -.006, 0), keel: [0, .012, .9], top: (u) => .02 * (2 * abs(u - .5)) });
  f.both(...feet, BONE, plate(sole, { nu: 18, nv: 6, t: .008, cu: [.5] })[0]);
  f.both(...feet, BRASS, inlay(sole, run(20, (t) => [mix(.02, .98, t), .06]), .003, 1.01));
  f.both(...feet, INK, hull([[-.085, .034, .145, 0, .008], [-.074, .036, .15, 0, .008]], eased([[-.1, 1], [.1, 1], [.9, .3], [.9, -.5], [-.9, -.5], [-.9, .3]])));
  f.both(...feet, BONE, sweep([[0, -.075, -.04], [0, -.05, -.072], [0, .002, -.098]], pf(.018, .018, .001), pf(.018, .01, .001), [1, 0, 0]));

  // ── Vanes: three nested leaves, each a flute from the hall's own columns with an arched tip.
  const vanes = Array.from({ length: COUNT }, (_, i) => {
    const root = f.bone(rig), leaves = [f.bone(root), f.bone(root), f.bone(root)];
    const own = (g: Glaze, k = 0): Glaze => ({ ...g, lamp: VANE_LAMP + i, k });
    leaves.forEach((leaf, j) => {
      const W = .067 - .004 * j, z = -.009 * j;
      // The slides share one transverse profile in absolute units. Their
      // curvature agrees even where an arched tip passes over a wider section.
      const flute: Surface = (u, v) => {
        const span = 1 - .97 * max(0, (v - .62) / .38) ** 2;
        const x = (u * 2 - 1) * W * span * (j ? 1 : mix(.48, 1, step(0, .4, v)));
        return [x, LEAF * v, z + 3.6 * x * x];
      };
      const [face, lining] = plate(flute, { nu: 6, nv: 9, t: .005, b: .002 });
      // Broad enamel returns and a tapered groove formed in the surface itself.
      lining.k = Array.from({ length: lining.p.length / 3 }, (_, q) =>
        max(0, 1 - abs(lining.p[q * 3]) / .021) * hold(.025, .12, .36, .45, lining.p[q * 3 + 1]));
      f.add(leaf, own(j === 1 ? CUT : STONE), face).add(leaf, own(VIOLET, .31), lining);
      f.add(leaf, own(BRASS, .18), sweep([[0, .015, z], [0, .25, z], [0, .44, z]],
        pf(.003, .01, .001), pf(.001, .004, .001), [1, 0, 0], 6));
      f.add(leaf, own(SEAM, 1), sweep([[0, .045, z - .005], [0, .26, z - .005], [0, .422, z - .005]],
        pf(.001, .006, .001), pf(.001, .002, .001), [1, 0, 0], 5));
    });
    f.add(leaves[0], own(BRASS), move(hull([[-.018, .006], [-.006, .02, .013], [.016, .047, .014], [.026, .046, .012]], SOFT, .12), 0, 0, -.003));
    return { root, leaves };
  });

  return { forge: f, pelvis, chest, head, ears: [earL, earR], crest, shoulders, uppers, fores, grips, tabard, tail, tassets, thighs, shins, feet, vanes };
}

// ── Surface ───────────────────────────────────────────────────────────────────────────────
function surfaces() {
  const shared = {
    lamps: { value: Array.from({ length: LAMPS }, () => new Color(0)) },
    /** The height the body has been drawn up to, and how bright the line is. */
    reveal: { value: 9 }, scan: { value: new Color(TONE.light) },
    rim: { value: new Color() }, dusk: { value: new Color(TONE.violet) },
  };
  const skin = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  skin.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 surf; uniform vec3 lamps[${LAMPS}]; varying vec2 vSurf; varying vec3 vLamp; varying float vBody, vHigh;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        vSurf = surf.xy; vLamp = lamps[int(surf.z + .5)] * surf.w; vBody = step(surf.z, ${VANE_LAMP - .5}); vHigh = transformed.y;`);
    // Cel light: the key breaks in one clean step on ceramic, and metal keeps its own falloff.
    const cel = ShaderChunk.lights_physical_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
      `float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
       dotNL = mix( .18 * smoothstep( .0, .1, dotNL ) + .67 * smoothstep( .2, .29, dotNL ) + .15 * dotNL, dotNL, smoothstep( .3, .6, vSurf.y ) );`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float reveal; uniform vec3 scan, rim, dusk; varying vec2 vSurf; varying vec3 vLamp; varying float vBody, vHigh;`)
      .replace('#include <lights_physical_pars_fragment>', cel)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ahead = reveal - vHigh;
        if (vBody > .5 && ahead < 0.) discard;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', `
        float away = 1. - saturate( dot( normal, normalize( vViewPosition ) ) );
        totalEmissiveRadiance += vLamp + rim * smoothstep( .55, .8, away ) * ( .35 + .65 * saturate( normal.y * .6 + .5 ) );
        totalEmissiveRadiance += dusk * sqrt(diffuseColor.rgb) * ( 1. - vSurf.y );
        totalEmissiveRadiance += vBody * scan * 2.6 * exp( -ahead * 34. );`);
  };
  // The part of the body not yet drawn throws no shadow either.
  const shade = new MeshDepthMaterial();
  shade.onBeforeCompile = (s) => {
    s.uniforms.reveal = shared.reveal;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 surf; varying float vBody, vHigh;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>\nvBody = step(surf.z, ${VANE_LAMP - .5}); vHigh = transformed.y;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float reveal; varying float vBody, vHigh;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vBody > .5 && vHigh > reveal) discard;');
  };
  // Only the main silhouettes are inked, pushed out along their normals.
  const ink = new ShaderMaterial({
    side: BackSide, transparent: true, depthWrite: false,
    uniforms: { reveal: shared.reveal, width: { value: .0021 }, line: { value: new Color(TONE.graphite) } },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec4 surf; uniform float width; varying float vBody, vHigh;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vBody = step(surf.z, ${VANE_LAMP - .5}); vHigh = transformed.y;
        vec4 p = modelViewMatrix * vec4(transformed, 1.);
        vec3 n = normalize(normalMatrix * objectNormal);
        // Never thinner than about a pixel, so the line survives the walk across the hall.
        p.xyz += n * max(width, -p.z * .00016) * step(surf.w, .5);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 line; uniform float reveal; varying float vBody, vHigh;
      void main() {
        if (vBody > .5 && vHigh > reveal) discard;
        gl_FragColor = vec4(line, 1.);
        #include <colorspace_fragment>
      }`,
  });
  return { shared, skin, ink, shade };
}

/** Two cut-out eyes on a curved pane. They carry the whole face: lids, slant, gaze and a smile. */
function eyes() {
  const g = new PlaneGeometry(.19, .085, 24, 4), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) / .093;
    p.setXYZ(i, .0925 * sin(a), p.getY(i), .1035 * cos(a));
  }
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: {
      tint: { value: new Color(TONE.light) }, power: { value: 1 }, gaze: { value: new Vector2() },
      /** Openness of each eye, then slant and smile. */
      lids: { value: new Vector2(1, 1) }, slant: { value: 0 }, smile: { value: 0 }, big: { value: 1 },
    },
    vertexShader: `varying vec2 q; void main() { q = (uv - .5) * vec2(.19, .085); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `
      varying vec2 q; uniform vec3 tint; uniform vec2 gaze, lids; uniform float power, slant, smile, big;
      void main() {
        float s = sign(q.x);
        // x runs from the nose (-1) to the temple (+1).
        vec2 e = vec2((abs(q.x) - .041) / .0275, q.y / .0275) / big;
        e -= vec2(s * gaze.x, gaze.y);
        float open = s < 0. ? lids.x : lids.y;
        float bow = 1. - e.x * e.x;
        // A cut lid that falls to the nose, over a full round lower edge.
        float top = open * (.5 + .3 * bow) + slant * (e.x * .8 - .1);
        float low = -open * .8 * pow(max(0., bow), .62) + .05 + slant * e.x * .22;
        float d = max(max(e.y - top, low - e.y), abs(e.x) - .97);
        // A smile: both lids ride up into one bright arc.
        float arc = abs(e.y - (.42 - .85 * e.x * e.x)) - .17;
        d = mix(d, max(arc, abs(e.x) - .82), smile);
        float aa = fwidth(e.y) * .8;
        float core = 1. - smoothstep(-aa, aa, d);
        // Painted like an anime iris: deep under the lid, pale at the bottom, one catch-light.
        float depth = smoothstep(-.8, .7, e.y) * (1. - smile);
        float catchlight = 1. - smoothstep(.12, .2, length((e - vec2(.3 * s, .22)) * vec2(1., .8)));
        vec3 fill = mix(mix(tint, vec3(1., .93, .78), .45), tint * vec3(1., .74, .4), depth * .7);
        fill = mix(fill, vec3(1.), catchlight * (1. - smile) * step(.5, open)) * (1. - .25 * depth);
        gl_FragColor = vec4((fill * core + tint * .15 * exp(-max(0., d) * 3.)) * power, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.position.y = .117;
  return { mesh, u: material.uniforms };
}

// ── Acting ────────────────────────────────────────────────────────────────────────────────
interface Foot { at: P3; yaw?: number; toe?: number; knee?: P3 }
interface Hand { at: P3; elbow: P3; reach: P3; palm: P3; curl?: number; point?: number; thumb?: number }
interface Pose { hips: P3; hipTurn: P3; chest: P3; head: P3; feet: readonly [Foot, Foot]; hands: readonly [Hand, Hand] }
// Index 0 is -x, its right hand, on the viewer's left. Hands are placed from the chest, feet from the floor.
const HANG = [-1, 1].map((s): Hand => ({ at: [s * .285, -.12, .03], elbow: [s * .7, 0, -1], reach: [s * .12, -1, .12], palm: [-s, 0, .1], curl: .5, point: .4 }));
const KNEEL: Pick<Pose, 'feet'> = { feet: [{ at: [-.1, .195, -.34], toe: 1.2, knee: [-.1, -1, .2] }, { at: [.12, .085, .22], yaw: .1, knee: [.25, .4, 1] }] };
const POSES: Record<Mood, Pose> = {
  // Weight on one leg, a hand at the hip, the other open and low: ready, and in no hurry.
  idle: {
    hips: [.022, .938, 0], hipTurn: [0, .1, -.06], chest: [-.05, -.12, .09], head: [.03, .06, -.05],
    feet: [{ at: [-.125, .085, .075], yaw: -.38, knee: [-.25, 0, 1] }, { at: [.085, .085, -.03], yaw: .3 }],
    hands: [
      { at: [-.29, -.1, .09], elbow: [-.8, 0, -.8], reach: [-.25, -1, .35], palm: [.7, .1, .7], curl: .32, point: .2 },
      { at: [.075, .015, .165], elbow: [1, -.5, -.2], reach: [-.95, -.3, .15], palm: [0, .1, -1], curl: .45, point: .3 },
    ],
  },
  // A step in, the trunk inclined, one hand held back so as not to interrupt.
  listening: {
    hips: [-.02, .9, .02], hipTurn: [.12, -.22, .05], chest: [.27, -.12, -.12], head: [-.4, .25, -.33],
    feet: [{ at: [-.1, .085, .2], yaw: -.05 }, { at: [.1, .1, -.17], yaw: .5, toe: .2 }],
    hands: [
      { at: [-.035, .13, .215], elbow: [-1, -.7, .1], reach: [.85, .4, -.1], palm: [0, .1, -1], curl: .15 },
      { at: [.12, -.02, -.19], elbow: [1, .1, -.4], reach: [-1, -.1, 0], palm: [0, 0, -1], curl: .5 },
    ],
  },
  // It sits on nothing, and turns the problem round itself.
  thinking: {
    hips: [0, .66, -.03], hipTurn: [-.04, 0, 0], chest: [.14, .05, .03], head: [.1, .1, .12],
    feet: [{ at: [.13, .6, .19], yaw: 1.25, toe: .35, knee: [-1, .05, .5] }, { at: [-.13, .55, .23], yaw: -1.25, toe: .35, knee: [1, .05, .5] }],
    hands: [
      { at: [-.03, .03, .2], elbow: [-1, -.5, 0], reach: [1, .05, 0], palm: [0, .2, -1], curl: .5 },
      { at: [.05, .28, .185], elbow: [.7, -1, .4], reach: [-.35, .9, -.1], palm: [-.5, 0, -.9], curl: 1.1, point: .9 },
    ],
  },
  // The floor is open: one arm wide, the other marking the point.
  speaking: {
    hips: [0, .938, .02], hipTurn: [-.03, -.12, .03], chest: [-.1, .1, -.04], head: [-.02, .03, .04],
    feet: [{ at: [-.11, .085, .13], yaw: -.2 }, { at: [.12, .085, -.07], yaw: .5 }],
    hands: [
      { at: [-.38, .16, .2], elbow: [-.4, -1, -.3], reach: [-.75, .35, .5], palm: [.1, 1, .35], curl: .1 },
      { at: [.27, .24, .29], elbow: [.8, -1, -.2], reach: [.1, .9, .4], palm: [-.4, .1, 1], curl: .25, point: .6 },
    ],
  },
  // On one knee, the decision held up to you on an open palm.
  'needs-you': {
    hips: [0, .545, -.04], hipTurn: [.06, -.1, 0], chest: [.05, .02, 0], head: [-.2, .08, .05], ...KNEEL,
    hands: [
      { at: [-.24, .27, .37], elbow: [-.6, -1, 0], reach: [.1, .2, 1], palm: [.05, 1, -.1], curl: .16 },
      { at: [.2, -.08, .26], elbow: [1, .1, -.5], reach: [-.4, -.3, .8], palm: [0, -1, 0], curl: .35 },
    ],
  },
  // Heels together, fist to the heart, the other arm thrown wide.
  approved: {
    hips: [0, .965, .03], hipTurn: [-.02, 0, 0], chest: [-.065, .06, 0], head: [-.04, .04, 0],
    feet: [{ at: [-.07, .085, .01], yaw: -.35 }, { at: [.07, .085, .01], yaw: .35 }],
    hands: [
      { at: [-.055, .19, .205], elbow: [-1, -.25, .1], reach: [1, .1, -.15], palm: [0, 0, -1], curl: 1.5, point: 0, thumb: .8 },
      { at: [.395, .07, .13], elbow: [.2, -.4, -1], reach: [.85, -.45, .3], palm: [.1, .5, 1], curl: .06 },
    ],
  },
  // Kneeling asleep in its own niche.
  unbound: {
    hips: [0, .545, -.06], hipTurn: [.14, 0, 0], chest: [.22, 0, 0], head: [.14, .06, .05], ...KNEEL,
    hands: [
      { at: [.02, -.04, .3], elbow: [-1, -.3, 0], reach: [.8, -.4, .3], palm: [0, -1, -.3], curl: .5 },
      { at: [.06, .0, .29], elbow: [1, -.3, 0], reach: [-.8, -.4, .3], palm: [0, -1, -.3], curl: .5 },
    ],
  },
};

/** Where one vane goes in each mood: [root xyz, direction it points, the way its face looks, length 0..1]. */
type Slot = Float32Array;
function place(out: Slot, x: number, y: number, z: number, dx: number, dy: number, dz: number, fx: number, fy: number, fz: number, ext: number) {
  out[0] = x; out[1] = y; out[2] = z; out[3] = dx; out[4] = dy; out[5] = dz; out[6] = fx; out[7] = fy; out[8] = fz; out[9] = ext;
}
/** Signed position across the cape, from the long hem to the short shoulder. */
const RANK = Array.from({ length: COUNT }, (_, i) => i / (COUNT - 1) * 2 - 1);
function formation(out: Slot, mood: Mood, i: number, t: number, v: number, age: number) {
  const k = RANK[i];
  switch (mood) {
    case 'idle': {
      // A half cape off the left shoulder, cut on the diagonal: long behind, short where the hand comes out.
      const q = i / (COUNT - 1), sway = .024 * sin(t * 1.1 + i * .45);
      const a = PI - .35 - .82 * q;
      place(out, -.065 + .375 * q, 1.31 + .07 * q, -.35 + .06 * q * q, .18 * k + .145 + sway, -1, -.09 + .05 * q,
        sin(a), .1, cos(a), .91 - .74 * q ** 2);
      break;
    }
    case 'listening': {
      // A scallop shell behind the head, cupped towards you. It breathes as you talk.
      const a = k * 1.23, s = sin(a), c = cos(a), cup = .09 + .035 * sin(t * 1.6);
      place(out, .105 * s, 1.18 + .06 * c, -.365 + .066 * s * s, .89 * s, c, cup + .12 * s * s, s * .35, c * .35, -1, .16 * c * c + .02);
      break;
    }
    case 'thinking': {
      place(out, k * .21, .57, -.395, .15 * k, -1, -.1, 0, 0, -1, 0);
      break;
    }
    case 'speaking': {
      // Listening is the upper half of the circle, speaking the lower: a mantle thrown open at the
      // shoulders. Each word lifts it from the middle and runs out along the blades.
      const wave = v * (.55 + .45 * sin(t * 8 - abs(k) * 5)), a = PI - k * (1.26 + .09 * sin(t * 1.2) + .34 * wave), s = sin(a), c = cos(a);
      place(out, .13 * s, 1.27 + .09 * c, -.32, s, c + .03, -.14 + .2 * wave * (1 - k * k), -s * .3, .1, -1, .66 - .29 * abs(k) + .19 * wave);
      break;
    }
    case 'needs-you': {
      // A train laid back along the floor, out of the way of the offer.
      const a = PI - k * 1.46, s = sin(a), c = cos(a);
      place(out, .13 * s, .86 - .05 * abs(k), .08 * c - .21, s * .83, -.95, c * .74, s * .35, .15, -1, .3 + .06 * sin(t * 1.3 + abs(k) * 4));
      break;
    }
    case 'approved': {
      // A star with the heart at its centre; the lower rays reach the floor.
      const a = PI * k * 11 / 12, s = sin(a), c = cos(a), snap = 1 - .5 * hold(0, .1, .12, .3, age) + .18 * hold(.21, .34, .39, .82, age);
      place(out, .14 * s * snap, 1.26 + .14 * c * snap, -.33, s, c, -.32 * max(0, c), -.12 * s, 0, -1, (c < -.5 ? .5 * -c : 0) * snap);
      break;
    }
    case 'unbound': {
      // The niche: planted points, tallest behind, low at the front.
      const a = PI - (i + .5 - COUNT / 2) / COUNT * TAU * .58, s = sin(a), c = cos(a), h = .3 + .62 * (.5 - .5 * c);
      const top = LEAF * 1.0 + h * .9;
      place(out, .455 * s, top + .035, .46 * c - .09, -s * .03, -1, -c * .03, s, 0, c, h * .9 / (LEAF * 1.86));
      break;
    }
  }
}

export function sterling2(): Candidate {
  const root = new Group(), rig = new Group();
  // Work in the original armour proportions. Scale the whole armature,
  // including the offering, so the orbit clears the hall navigation.
  rig.scale.setScalar(.906);
  root.add(rig);
  const b = figure(rig), { shared, skin, ink, shade } = surfaces(), geometry = b.forge.build();
  const skeleton = new Skeleton(b.forge.bones, b.forge.bones.map(() => new Matrix4()));
  const contour = new BufferGeometry();
  for (const name of ['position', 'normal', 'skinIndex', 'skinWeight', 'surf'])
    contour.setAttribute(name, geometry.getAttribute(name));
  contour.setIndex(b.forge.ink);
  const body = new SkinnedMesh(geometry, skin), outline = new SkinnedMesh(contour, ink);
  for (const mesh of [body, outline]) {
    mesh.bind(skeleton, new Matrix4());
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  outline.renderOrder = -1;
  body.customDepthMaterial = shade;
  const face = eyes();
  face.mesh.scale.setScalar(1.12);
  b.head.add(face.mesh);

  // The decision: an amber door, small enough to hand over.
  const token = new Group(), door = new Forge(), doorBone = door.bone(token);
  door.add(doorBone, INK, prism(arch(.034, .098), [[-.012, .92], [-.009, 1], [.009, 1], [.012, .92]], 0, -.045));
  const amberGlaze = glaze(TONE.amber, .29, .47, 0, 0, .56);
  for (const s of [-1, 1]) {
    // Two leaves, standing ajar.
    const leaf = Array.from({ length: 7 }, (_, i) => [.027 * sin(i / 6 * PI / 2) - .027, .062 + .027 * cos(i / 6 * PI / 2)] as P2).concat([[0, 0], [-.026, 0], [-.026, .088]]);
    for (const face of [0, PI]) {
      const g = move(prism(leaf, [[-.0015, 1], [.0015, 1], [.003, .9]]), .027, -.041, .011, new Euler(0, .93, 0));
      door.add(doorBone, amberGlaze, face ? move(g, 0, 0, 0, new Euler(0, face, 0)) : g, face ? -s : s);
    }
  }
  door.add(doorBone, BRASS, prism([[0, .008], [.042, .008], [.042, 0], [0, 0], [-.042, 0], [-.042, .008]], [[-.02, 1], [.02, 1]], 0, -.052));
  const doorGeometry = door.build();
  doorGeometry.deleteAttribute('skinIndex');
  doorGeometry.deleteAttribute('skinWeight');
  const amber = new MeshStandardMaterial({ vertexColors: true, roughness: .35, emissive: TONE.amber, emissiveIntensity: .3 });
  token.add(new Mesh(doorGeometry, amber));
  const within = new Forge();
  within.add(within.bone(token), HEART, prism(arch(.027, .089), [[-.0128, 1], [.0128, 1]], 0, -.041));
  token.add(new Mesh(within.build(), new MeshBasicMaterial({ color: new Color(TONE.amber).lerp(new Color(TONE.lightHot), .72) })));
  const halo = glow(TONE.amber, .42);
  token.add(halo);
  rig.add(token);

  const heartGlow = glow(TONE.light, .3);
  heartGlow.position.set(0, .195, .17);
  b.chest.add(heartGlow);

  const flat = (color: number, size: number, additive: boolean) => {
    const m = new Mesh(new CircleGeometry(size * .5, 40), new MeshBasicMaterial({
      map: glowTexture(), color, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      ...(additive ? { blending: AdditiveBlending } : {}),
    }));
    m.rotation.x = -PI / 2;
    m.position.y = additive ? .009 : .006;
    m.renderOrder = additive ? -2 : -3;
    root.add(m);
    return m;
  };
  const shadow = flat(0x000000, 1.1, false), pool = flat(TONE.light, 1.15, true);
  // An arc of light struck on the floor: on arrival, while it thinks, and when you say yes.
  const sigil = new Mesh(new CircleGeometry(.595, 64), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -9,
    blending: AdditiveBlending,
    uniforms: { tint: { value: new Color(TONE.light) }, level: { value: 0 }, grow: { value: 1 }, turn: { value: 0 } },
    vertexShader: 'varying vec2 q; void main() { q = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      varying vec2 q; uniform vec3 tint; uniform float level, grow, turn;
      float band(float r, float at, float w) { return 1. - smoothstep(w, w + fwidth(r) * 1.5, abs(r - at)); }
      void main() {
        float r = length(q) / max(grow, .001), a = atan(q.x, q.y) + turn;
        float tick = step(.82, cos(a * 12.)), arcs = step(-.2, cos(a * 3. - turn * 2.4));
        float d = band(r, .92, .006) + band(r, .8, .012) * tick + band(r, .7, .004) * arcs;
        gl_FragColor = vec4(tint * d * level, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  sigil.rotation.x = -PI / 2;
  sigil.position.y = .011;
  sigil.renderOrder = -1;
  root.add(sigil);

  // ── State ──
  const light = new Color(TONE.light), mint = new Color(TONE.mint), amberTone = new Color(TONE.amber).lerp(new Color(TONE.felt), .42), tone = new Color(), edge = new Color();
  const slot = new Float32Array(10), sum = new Float32Array(10);
  const springs = b.vanes.map((_, i) => Array.from({ length: 10 }, () => new Spring(0, 88 - 26 * abs(RANK[i]), 12.5 - 2 * abs(RANK[i]))));
  const pose = Array.from({ length: 12 }, (_, i) => new Spring(0, i < 3 ? 105 : 120, i < 3 ? 15 : 14));
  const feet = [0, 1].map(() => Array.from({ length: 8 }, () => new Follow(0, .055)));
  const hands = [0, 1].map((_, k) => Array.from({ length: 15 }, () => new Spring(0, k ? 135 : 150, k ? 15 : 17)));
  const yaw = new Follow(0, .12), nod = new Follow(0, .12), gazeX = new Follow(0, .045), gazeY = new Follow(0, .045);
  const jaw = new Follow(0, .035), offer = new Spring(0, 150, 13), perk = new Spring(0, 160, 10);
  const swing = new Spring(0, 60, 7), kick = new Spring(0, 60, 7), blink = [2.1, 6.55, 6.78, 12.1];
  const from = new Vector3(), to = new Vector3(), pole = new Vector3(), dir = new Vector3(), joint = new Vector3();
  const trunk = new Matrix4(), inverse = new Matrix4(), deploy = new Follow(0, .048);
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), basis = new Matrix4(), q = new Quaternion();
  const s = new Float32Array(12);
  const bodyWeight = Object.fromEntries(MOODS.map(m => [m, 0])) as Record<Mood, number>;
  let initialized = false, age = 9, last: Mood = 'idle';

  /** Point a bone's -Y along `along`, with its front (+Z) towards `front`. */
  function aim(bone: Bone, at: Vector3, along: Vector3, front: Vector3) {
    Y.copy(along).normalize().negate();
    if (Y.lengthSq() < 1e-8) Y.set(0, 1, 0);
    Z.copy(front).addScaledVector(Y, -front.dot(Y));
    if (Z.lengthSq() < 1e-8) {
      Z.set(0, abs(Y.z) > .9 ? 1 : 0, abs(Y.z) > .9 ? 0 : 1);
      Z.addScaledVector(Y, -Z.dot(Y));
    }
    Z.normalize();
    X.crossVectors(Y, Z);
    bone.position.copy(at);
    bone.quaternion.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
  }
  /** Two bones from `from` to `to`, bending towards `pole`. `front` is 1 for a knee and -1 for an elbow. */
  function limb(upper: Bone, lower: Bone, a: number, c: number, front: number) {
    dir.subVectors(to, from);
    let d = dir.length();
    dir.divideScalar(d || 1);
    if (d > a + c - .002) to.copy(from).addScaledVector(dir, d = a + c - .002);
    d = max(d, abs(a - c) + .02);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const along = (a * a - c * c + d * d) / (2 * d);
    joint.copy(from).addScaledVector(dir, along).addScaledVector(pole, sqrt(max(0, a * a - along * along)));
    pole.multiplyScalar(front);
    aim(upper, from, dir.subVectors(joint, from), pole);
    aim(lower, joint, dir.subVectors(to, joint), pole);
  }

  return {
    root,
    update(f) {
      const { weight: w, reduced, presence, night, travel, mood } = f;
      const { listening: hear, thinking: think, speaking: talk, 'needs-you': ask, approved: yes, unbound: off } = w;
      // Keep the folded body planted while the arrival column is still shut.
      const dt = reduced || !initialized || presence <= .61 ? 0 : f.dt;
      const t = reduced ? 0 : f.time, live = 1 - off;
      if (mood !== last) { age = 0; last = mood; } else age += dt;
      if (reduced || !initialized) age = 9;
      initialized = true;
      const v = jaw.to(reduced ? .5 * talk : f.voice * talk, dt), breath = live * sin(1.5 * t);
      const lookYaw = yaw.to(f.look.yaw * live, dt), lookPitch = nod.to(f.look.pitch * live, dt);
      // Anchor the kneeling leg and still the upper body for the hand-off.
      const risen = step(.61, .94, presence);
      const stride = reduced ? 0 : live * (1 - .82 * ask) * risen;
      const bank = tanh(travel.x * 1.4) * stride, glide = tanh(travel.z * 1.2) * stride;
      const moving = min(1, sqrt(bank * bank + glide * glide)) * live;
      const lagX = swing.to(-bank, dt), lagZ = kick.to(-glide, dt);

      // Arrival: a column grows, splits down the front and reveals the rising figure.
      const grown = step(0, .46, presence), open = step(.62, .97, presence), shut = 1 - open;
      shared.reveal.value = presence > .995 ? 9 : mix(-.05, 1.95, step(.68, .94, presence));
      rig.visible = body.visible = outline.visible = presence > .002;

      for (const m of MOODS) bodyWeight[m] = w[m] * risen + (m === 'unbound' ? 1 - risen : 0);

      // Beats inside a mood: dip before the rise when you approve; a held breath before it kneels.
      const dip = mood === 'approved' ? hold(0, .12, .14, .32, age) * yes * risen : 0, burst = mood === 'approved' ? hold(.16, .3, .5, 1.3, age) : 0;
      const drawBack = mood === 'needs-you' ? hold(0, .12, .16, .36, age) * ask : 0;
      const plead = mood === 'needs-you' ? hold(.5, .8, 1.05, 1.5, age) : 0;

      // ── Trunk ──
      const target = pose;
      s.fill(0);
      for (const m of MOODS) {
        const k = bodyWeight[m];
        if (k < 1e-4) continue;
        const p = POSES[m];
        for (let j = 0; j < 3; j++) { s[j] += k * p.hips[j]; s[3 + j] += k * p.hipTurn[j]; s[6 + j] += k * p.chest[j]; s[9 + j] += k * p.head[j]; }
      }
      const hover = risen * think * .02 * sin(1.3 * t);
      b.pelvis.position.set(target[0].to(s[0], dt) + .02 * bank, target[1].to(s[1] - .1 * dip, dt) + hover + .003 * breath + .03 * moving * (1 - ask), target[2].to(s[2], dt));
      b.pelvis.rotation.set(target[3].to(s[3], dt) + .095 * glide, target[4].to(s[4], dt) + lookYaw * .2 * risen + .3 * bank * (1 - think), target[5].to(s[5], dt) - .24 * bank, 'YXZ');
      b.chest.rotation.set(target[6].to(s[6] + .17 * drawBack + .16 * dip - .06 * burst + .05 * plead, dt) - .012 * breath + .03 * v + .1 * moving, target[7].to(s[7], dt) + lookYaw * .25 + talk * .06 * sin(1.3 * t), target[8].to(s[8], dt) - .1 * bank, 'YXZ');
      b.head.rotation.set(
        target[9].to(s[9] + .3 * dip - .08 * plead, dt) + .55 * lookPitch + .02 * breath - .05 * v - .1 * moving,
        target[10].to(s[10], dt) + .5 * lookYaw + talk * .07 * sin(1.1 * t + .6) - .2 * bank,
        target[11].to(s[11], dt) + .02 * sin(.7 * t) * live + .1 * bank, 'YXZ');
      const lift = perk.to(1.0 * hear - .1 * ask + .3 * yes + .12 * talk - 1.3 * off + (reduced ? 0 : .35 * f.beat) + .3 * dip, dt) + .15 * v;
      for (let k = 0; k < 2; k++) {
        const e = k ? 1 : -1;
        b.ears[k].rotation.set(.75 * lift + (reduced ? 0 : .03 * sin(t * .9 + k)) + .2 * lagZ, -e * .1 * lift, -e * (.28 * lift + .1) + .2 * lagX);
      }
      b.crest.rotation.set(.32 * lift + .1 * lagZ, .15 * lagX, 0);

      // ── Legs ──
      b.pelvis.updateMatrix();
      const sit = clamp01((.93 - b.pelvis.position.y) / .45);
      for (let k = 0; k < 2; k++) {
        const e = k ? 1 : -1, F = feet[k];
        let x = 0, y = 0, z = 0, turn = 0, toe = 0, kx = 0, ky = 0, kz = 0;
        for (const m of MOODS) {
          const a = bodyWeight[m];
          if (a < 1e-4) continue;
          const p = POSES[m].feet[k], n = p.knee;
          x += a * p.at[0]; y += a * p.at[1]; z += a * p.at[2]; turn += a * (p.yaw ?? 0); toe += a * (p.toe ?? 0);
          kx += a * (n ? n[0] : e * .22); ky += a * (n ? n[1] : 0); kz += a * (n ? n[2] : 1);
        }
        // Travelling, it skates: a hand's breadth off the floor, toes down, the back leg trailing.
        const skate = moving * (1 - ask) * (1 - think);
        to.set(F[0].to(x, dt) * (1 - .3 * skate) - .1 * bank * skate, F[1].to(y, dt) + skate * (.06 + (k ? .07 : 0)) + hover, F[2].to(z, dt) - skate * (k ? .16 : -.02) - .1 * glide * skate);
        turn = F[3].to(turn, dt) * (1 - skate) + .3 * bank * skate;
        toe = F[4].to(toe, dt) + .75 * skate;
        // Pivot on the sole when a trailing toe rolls off the ground.
        to.y = max(to.y, .089 * cos(toe) + .17 * sin(toe));
        from.set(e * .068, -.03, .002).applyMatrix4(b.pelvis.matrix);
        pole.set(F[5].to(kx, dt), F[6].to(ky, dt), F[7].to(kz, dt));
        limb(b.thighs[k], b.shins[k], THIGH, SHIN, 1);
        b.feet[k].position.copy(to);
        b.feet[k].rotation.set(toe, turn, 0, 'YXZ');
        // Tassets ride up on a raised thigh.
        b.tassets[k].rotation.set(-.55 * sit * (k ? 1 : .35 + .65 * think), 0, e * (.1 + .28 * sit + .12 * yes + .05 * talk) + .12 * lagX);
      }
      b.tabard.rotation.set(-1.0 * sit * (1 - .25 * think) + .2 * lagZ - .06, 0, .2 * lagX);
      b.tail.scale.y = 1 - .39 * think;
      b.tail.rotation.set(.22 * sit - .32 * think + .14 * lagZ + .08, 0, .2 * lagX);

      // ── Arms ──
      b.chest.updateMatrix();
      trunk.multiplyMatrices(b.pelvis.matrix, b.chest.matrix);
      inverse.copy(trunk).invert();
      for (let k = 0; k < 2; k++) {
        const e = k ? 1 : -1, H = hands[k], G = b.grips[k];
        let curl = 0, point = 0, thumb = 0;
        sum.fill(0);
        let px = 0, py = 0, pz = 0;
        for (const m of MOODS) {
          const a = bodyWeight[m];
          if (a < 1e-4) continue;
          const p = POSES[m].hands[k];
          for (let j = 0; j < 3; j++) { sum[j] += a * p.at[j]; sum[3 + j] += a * p.elbow[j]; sum[6 + j] += a * p.reach[j]; }
          px += a * p.palm[0]; py += a * p.palm[1]; pz += a * p.palm[2];
          curl += a * (p.curl ?? 0); point += a * (p.point ?? 0); thumb += a * (p.thumb ?? .2);
        }
        if (moving > .01) {
          const h = HANG[k], a = moving * (.72 * w.idle + .24 * talk + .18 * hear);
          for (let j = 0; j < 3; j++) { sum[j] = mix(sum[j], h.at[j] - (j === 2 ? .055 : 0), a); sum[3 + j] = mix(sum[3 + j], h.elbow[j], a); sum[6 + j] = mix(sum[6 + j], h.reach[j], a); }
        }
        const beat = talk * sin(1.7 * t + k * 2.1);
        sum[0] += e * (.02 * beat - .06 * dip + .02 * burst * k);
        sum[1] += .035 * beat + .07 * v * (k ? 1 : .5) + .004 * breath + .02 * plead * (1 - k) - .1 * dip * k;
        sum[2] += .03 * v * k + (.03 * plead - .18 * drawBack) * (1 - k);
        to.set(H[0].to(sum[0], dt), H[1].to(sum[1], dt), H[2].to(sum[2], dt));
        // Reserve the length of the fingers beyond the wrist, even on a turn.
        to.applyMatrix4(trunk);
        const radius = Math.hypot(to.x, to.z);
        if (radius > .458) { to.x *= .458 / radius; to.z *= .458 / radius; }
        to.applyMatrix4(inverse);
        pole.set(H[3].to(sum[3], dt), H[4].to(sum[4], dt), H[5].to(sum[5], dt));
        from.set(e * .176, .284, -.004);
        limb(b.uppers[k], b.fores[k], UPPER, FORE, -1);
        dir.set(H[6].to(sum[6], dt), H[7].to(sum[7] + .25 * v * talk * k, dt), H[8].to(sum[8], dt));
        pole.set(H[9].to(px, dt), H[10].to(py, dt), H[11].to(pz, dt));
        aim(G.root, to, dir, pole);
        G.root.scale.setScalar(1.12);
        const c = H[12].to(curl, dt) + .12 * beat, pt = H[13].to(point, dt);
        G.first.rotation.x = -c; G.last.rotation.x = -c * 1.15;
        G.index.rotation.x = -c * (1 - pt); G.tip.rotation.x = -c * (1 - pt) * 1.1 - .05;
        const th = H[14].to(thumb, dt);
        G.thumb.rotation.set(-.35 - .5 * th, 0, e * (.75 - .7 * th));
        // The shoulder plate follows the arm about a third of the way, and lifts clear when it rises.
        q.copy(b.uppers[k].quaternion);
        b.shoulders[k].quaternion.identity().slerp(q, .3);
        b.shoulders[k].position.y = .292 + .012 * lift * live;
        b.shoulders[k].scale.setScalar(k ? 1.12 : 1);
      }

      // ── Vanes ──
      // Formations are drawn for a figure facing front; the group carries turn and lean.
      // Lower the folded fan behind the legs first. Spread it below the
      // crossed ankles only after they have cleared the sweep of the dial.
      const dial = deploy.to(step(.85, .99, think * open), dt);
      const tucked = step(.03, .32, off) * (1 - step(.84, .999, off));
      const turned = lookYaw * .36 * open + .25 * bank, ct = cos(turned), st = sin(turned);
      for (let i = 0; i < COUNT; i++) {
        const S = springs[i], bones = b.vanes[i];
        sum.fill(0);
        for (const m of MOODS) {
          const a = w[m] * open;
          if (a < 1e-3) continue;
          formation(slot, m, i, t, v, age);
          for (let j = 0; j < 10; j++) sum[j] += a * slot[j];
        }
        if (shut > 1e-3) {
          const a = PI - RANK[i] * mix(PI * 11 / 12, 1.22, step(.51, .72, presence));
          const sn = sin(a), cn = cos(a), radius = .245 + .22 * step(.5, .62, presence);
          place(slot, radius * sn, .02 + LEAF * 2.86, radius * cn, 0, -1, 0, sn, 0, cn, 1);
          for (let j = 0; j < 10; j++) sum[j] += shut * slot[j];
        }
        // Between two opposed directions, swing round the outside rather than through the body.
        const len = Math.hypot(sum[3], sum[4], sum[5]), turnOut = max(0, .5 - len);
        sum[3] += sum[6] * turnOut; sum[4] += sum[7] * turnOut; sum[5] += sum[8] * turnOut;
        const hang = max(0, -sum[4]) * (1 - ask) * (1 - off) * open;
        sum[3] += .21 * hang * lagX; sum[5] += .11 * hang * lagZ;
        for (let j = 0; j < 10; j++) sum[j] = S[j].to(sum[j], presence < 1 ? 0 : dt);
        if (dial > 0) {
          const a = i / COUNT * TAU + .28 * t, sn = sin(a), cn = cos(a);
          const tick = max(0, sin(t * 1.9 - i / COUNT * TAU)) ** 6;
          const tip = .34, rise = .02 + .1 * tick;
          place(slot, .13 * sn, .325 - .13 * cn * tip, .12 * cn, sn, rise - cn * tip, cn, sn * rise, -1, cn * rise - tip, 0);
          for (let j = 0; j < 10; j++) sum[j] = mix(sum[j], slot[j], dial);
        }
        // Swing round the back of the elbows before the niche closes.
        const x = sum[0], z = sum[2] - .16 * tucked * abs(RANK[i]) - .083 * moving * (1 - dial);
        from.set(x * ct + z * st + b.pelvis.position.x * .6, sum[1] + .004 * breath + hover, z * ct - x * st);
        dir.set(sum[3] * ct + sum[5] * st, sum[4], sum[5] * ct - sum[3] * st);
        pole.set(sum[6] * ct + sum[8] * st, sum[7], sum[8] * ct - sum[6] * st);
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
        const length = LEAF * (1 + 1.86 * clamp01(sum[9]));
        to.copy(from).addScaledVector(dir.normalize(), length);
        // Clip the segment in rig space, including the width of the blade.
        // A short slide contracts at the socket instead of moving its base.
        to.y = max(.04, min(1.84, to.y));
        // A skating boot trails further than the hem on a forward glide.
        to.z -= (.16 * moving + .11 * tucked) * (1 - step(.24, .66, to.y)) * (1 - dial);
        const baseRadius = Math.hypot(from.x, from.z);
        if (baseRadius > .58) { from.x *= .58 / baseRadius; from.z *= .58 / baseRadius; }
        const distance = Math.hypot(to.x, to.z);
        if (distance > .59) { to.x *= .59 / distance; to.z *= .59 / distance; }
        dir.subVectors(from, to);
        if (dir.lengthSq() < 1e-8) dir.set(0, .001, 0);
        const reach = max(.001, dir.length());
        aim(bones.root, from, dir, pole);
        const ext = max(0, reach / LEAF - 1) / 1.86, up = step(i / COUNT * .5, i / COUNT * .5 + .5, grown);
        const width = max(.001, min(1, up * 3));
        bones.root.scale.set(width, max(.001, up * min(1, reach / LEAF)), width);
        if (up < 1) bones.root.position.y *= max(.001, up);
        bones.leaves[1].position.y = ext * LEAF * .93;
        bones.leaves[2].position.y = ext * LEAF * 1.86;
        const wave = mood === 'approved' ? hold(.12 + .02 * i, .2 + .02 * i, .5, 1.4, age) : 0;
        const pulse = .5 + .5 * sin(t * 2.1 - i * .52);
        // The shoulder cape reads as one mass at rest. Save the bright
        // channels for attention, speech and the outward approval wave.
        shared.lamps.value[VANE_LAMP + i].copy(light).lerp(mint, yes).lerp(amberTone, ask).multiplyScalar(
          live * (.69 - .36 * w.idle * open + .5 * night + .66 * ask + .3 * yes + .5 * think * pulse + .9 * v * (1.1 - abs(RANK[i])) + 1.6 * wave + .35 * hear + .8 * shut) + .05 * off);
      }

      // ── Light ──
      // Cool reflected light on the stone keeps it separate from brass after dark.
      shared.dusk.value.setHex(TONE.violet).multiplyScalar(.1 + .54 * night);
      tone.copy(light).lerp(mint, yes);
      shared.lamps.value[1].copy(tone).multiplyScalar(live * (.8 + .5 * night) + .03);
      shared.lamps.value[2].copy(tone).lerp(amberTone, ask * .7).multiplyScalar(live * (1.25 + .3 * breath * .5 + .8 * v + 1.2 * burst) + .06);
      shared.lamps.value[3].copy(tone).multiplyScalar(live * (.28 + 1.9 * v) + .02);
      shared.rim.value.copy(edge.copy(light).lerp(mint, yes * .6)).multiplyScalar(live * (.1 + .44 * night) + .07 * off * night);
      heartGlow.material.color.copy(tone);
      heartGlow.material.opacity = live * step(.68, .84, presence) * (.3 + .3 * night + .3 * v + .5 * burst);

      const u = face.u;
      let shutEye = 0;
      if (!reduced) for (const at of blink) shutEye = max(shutEye, 1 - abs(t % 13.7 - at) * 11);
      shutEye = max(0, shutEye) * live;
      const wide = (.84 + .23 * hear + .02 * talk + .12 * ask - .12 * think) * (1 - .95 * shutEye) * live + .07 * off;
      u.lids.value.set(wide * (1 - .4 * think), wide * (1 + .1 * think));
      u.slant.value = .12 - .08 * hear - .2 * ask + .1 * think - .3 * off + .1 * v;
      u.smile.value = yes * (1 - dip);
      u.big.value = 1 + .08 * hear + .05 * ask;
      u.gaze.value.set(gazeX.to(.35 * f.look.yaw * live + .16 * think, dt), gazeY.to(-.4 * f.look.pitch * live + .18 * think + .1 * ask, dt));
      u.tint.value.copy(tone).lerp(amberTone, ask * .4);
      u.power.value = (live * (.86 + .14 * v) + .22 * off) * step(.83, .94, presence);

      // ── The offer ──
      const shown = offer.to(mood === 'needs-you' && age > .34 ? 1 : 0, dt) * step(.8, .97, presence);
      token.visible = shown > .02;
      from.copy(b.grips[0].root.position);
      from.y += .02; from.z += .045;
      from.applyMatrix4(trunk);
      token.position.set(from.x, from.y + .045 + .07 * shown + .008 * sin(1.9 * t), from.z);
      token.rotation.set(0, (1 - min(1, shown)) * 3 + .22 * sin(1.1 * t), 0);
      token.scale.setScalar(max(.001, shown * 1.5));
      amber.emissiveIntensity = .055 + .21 * night + .05 * sin(1.9 * t);
      halo.material.opacity = clamp01(shown) * (.2 + .3 * night + .1 * sin(1.9 * t));

      // ── Floor ──
      shadow.material.opacity = (.42 - .15 * night) * grown * (1 - .35 * think - .3 * moving);
      shadow.scale.setScalar(.85 + .2 * ask + .1 * think);
      pool.material.color.copy(tone).lerp(amberTone, ask);
      pool.material.opacity = live * grown * (.05 + .28 * night + .2 * burst);
      const sg = sigil.material.uniforms, arriving = hold(0, .15, .6, 1, presence);
      sg.tint.value.copy(tone).lerp(amberTone, ask);
      // While it waits, one slow ring at a time goes out along the floor towards you.
      const ripple = reduced ? .8 : (age * .42) % 1;
      sg.grow.value = yes > .1 ? mix(.35, 1, step(.16, .6, age)) : ask > .5 ? mix(.45, 1, ripple) : 1;
      sg.level.value = max(arriving, .5 * think, ask > .5 ? .9 * sin(PI * ripple) : 0, burst * 1.1 + .25 * yes) * (.7 + .4 * night);
      sg.turn.value = .12 * t;
      sigil.visible = sg.level.value > .01;
    },
  };
}
