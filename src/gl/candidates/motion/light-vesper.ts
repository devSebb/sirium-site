import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, FrontSide, BackSide, Group, MathUtils, Matrix4, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, Points, ShaderMaterial, Vector2, Vector3, type IUniform, type Side, type WebGLRenderer,
} from 'three';
import { MOODS, TONE, type Candidate, type Frame, type Mood } from '../kit';

/**
 * Vesper kneels, and holds the evening star out on one fingertip.
 *
 * Everything here is drawn light. The body is a set of anatomical lofts skinned to one small skeleton
 * on the GPU, and each loft is inked by its own long filaments: the far wall first, then a depth pass,
 * then the near wall, so the figure is transparent without turning into a tangle. The head is a real
 * spiral. Its points, strokes and haze share one winding equation, so it can tighten or open as a whole.
 */

const { smoothstep, lerp, damp, clamp } = MathUtils;
const { sin, cos, PI, max, min, abs, sqrt, exp, hypot, floor } = Math;
const TAU = PI * 2;
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/* ---------- Skeleton ---------- */

const THIGH = .45, SHIN = .46, UPPER = .29, FORE = .325, NECK = .56, WAIST = .13, REACH = UPPER + FORE + .165;
const SHOULDER = v3(.166, .462, -.012), HEAD = v3(0, .872, .0);
const PELVIS = 0, CHEST = 1, SKULL = 2, ARM = [3, 21], LEG = [39, 42], DISC = 45, WRIST = [46, 47], BONES = 48;
/** Finger roots in hand space (x is toward the thumb), then length. Fingers hang along -Y. The thumb is last. */
const FINGERS = [[.0245, -.083, .085], [.0085, -.088, .094], [-.0075, -.085, .087], [-.0225, -.077, .069], [.027, -.026, .076]];
const SPLIT = [.44, .31, .25];

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let q = Math.imul(s ^ (s >>> 15), 1 | s);
    q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q;
    return ((q ^ (q >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Lofts ---------- */

/** One station: distance along the part, centre x, centre z, half width, depth forward, depth back. */
type Station = [y: number, cx: number, cz: number, w: number, f: number, b: number];
type Bind = (y: number) => [a: number, b: number, w: number];
interface Loft { at: Station[]; bind: Bind; lines: number; twist: number; kind: number; map?: (p: Vector3) => void }

function station(at: Station[], t: number, out: number[]) {
  const x = clamp(t, 0, 1) * (at.length - 1), i = min(at.length - 2, floor(x)), f = x - i;
  const p = at[max(0, i - 1)], q = at[i], r = at[i + 1], s = at[min(at.length - 1, i + 2)];
  for (let k = 0; k < 6; k++) {
    const c = .5 * (2 * q[k] + (r[k] - p[k]) * f + (2 * p[k] - 5 * q[k] + 4 * r[k] - s[k]) * f * f + (3 * q[k] - p[k] - 3 * r[k] + s[k]) * f ** 3);
    out[k] = k > 2 ? max(.0005, c) : c;
  }
}
const row = [0, 0, 0, 0, 0, 0];
function onLoft(l: Loft, t: number, angle: number, inflate: number, out: Vector3): number {
  station(l.at, t, row);
  const s = sin(angle), c = cos(angle);
  out.set(row[1] + s * (row[3] + inflate), row[0], row[2] + c * ((c > 0 ? row[4] : row[5]) + inflate));
  l.map?.(out);
  return row[0];
}

function weave(lofts: Loft[]): BufferGeometry {
  const position: number[] = [], normal: number[] = [], bind: number[] = [], ink: number[] = [], index: number[] = [];
  const p = v3(), a = v3(), b = v3();
  lofts.forEach((l, part) => {
    const rows = (l.at.length - 1) * (l.kind === 3 ? 3 : l.kind === 4 ? 3 : 4), around = l.kind === 3 ? 8 : l.kind === 1 ? 56 : 24;
    const base = position.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= around; i++) {
      const t = j / rows, u = i / around, y = onLoft(l, t, u * TAU, 0, p), e = .004;
      onLoft(l, min(1, t + e), u * TAU, 0, a); onLoft(l, max(0, t - e), u * TAU, 0, b); a.sub(b);
      const c = v3();
      onLoft(l, t, u * TAU + .02, 0, b); onLoft(l, t, u * TAU - .02, 0, c); b.sub(c);
      c.crossVectors(b, a).normalize();
      if (l.at[0][0] > l.at[l.at.length - 1][0]) c.negate();
      if (l.map) c.negate();
      position.push(p.x, p.y, p.z); normal.push(c.x, c.y, c.z); bind.push(...l.bind(y));
      ink.push(u * l.lines + l.twist * y, y, part + l.kind * 100, t);
      if (i < around && j < rows) {
        const q = base + j * (around + 1) + i, d = q + around + 1;
        index.push(q, d, q + 1, q + 1, d, d + 1);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('bind', new BufferAttribute(new Float32Array(bind), 3));
  g.setAttribute('ink', new BufferAttribute(new Float32Array(ink), 4));
  // Wind every triangle to agree with its normal.
  const n = v3();
  for (let i = 0; i < index.length; i += 3) {
    const [q, r, s] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    a.set(position[r] - position[q], position[r + 1] - position[q + 1], position[r + 2] - position[q + 2]);
    b.set(position[s] - position[q], position[s + 1] - position[q + 1], position[s + 2] - position[q + 2]);
    n.set(normal[q] + normal[r] + normal[s], normal[q + 1] + normal[r + 1] + normal[s + 1], normal[q + 2] + normal[r + 2] + normal[s + 2]);
    if (a.cross(b).dot(n) < 0) { const k = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = k; }
  }
  g.setIndex(index);
  return g;
}

const torsoBind: Bind = (y) => y < .4 ? [PELVIS, CHEST, smoothstep(y, .05, .23)] : [CHEST, SKULL, smoothstep(y, .5, .635)];
const armBind = (i: number): Bind => (y) => y > -UPPER - .12
  ? [ARM[i], ARM[i] + 1, smoothstep(-y, UPPER - .035, UPPER + .035)]
  : [ARM[i] + 1, WRIST[i], smoothstep(-y, UPPER + FORE - .022, UPPER + FORE + .012)];

function body(): Loft[] {
  const torso: Loft = {
    kind: 1, lines: 92, twist: 9, bind: torsoBind, at: [
      [-.095, 0, -.012, .012, .012, .014], [-.07, 0, -.01, .066, .05, .062], [-.02, 0, -.008, .108, .073, .09], [.035, 0, -.004, .112, .073, .083],
      [.09, 0, .002, .092, .067, .064], [.14, 0, .004, .078, .063, .056], [.2, 0, .002, .084, .07, .064], [.27, 0, -.002, .106, .083, .078],
      [.34, 0, -.006, .127, .09, .086], [.4, 0, -.01, .146, .083, .085], [.445, 0, -.014, .147, .064, .075], [.48, 0, -.016, .112, .047, .058],
      [.508, 0, -.014, .062, .037, .044], [.54, 0, -.01, .036, .031, .034], [.58, 0, -.005, .029, .027, .028], [.62, 0, 0, .025, .024, .024],
      [.65, 0, 0, .019, .018, .018], [.664, 0, 0, .006, .006, .006]],
  };
  const parts: Loft[] = [torso];
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, bind = armBind(i);
    parts.push({ kind: 0, lines: 26, twist: 11 * s, bind, at: [
      [.048, -s * .008, -.002, .006, .006, .006], [.034, -s * .005, -.002, .034, .034, .036], [.002, s * .003, -.002, .046, .044, .046], [-.05, s * .005, 0, .042, .042, .043],
      [-.12, s * .001, .002, .034, .038, .036], [-.2, 0, .001, .028, .031, .03], [-.262, 0, 0, .025, .025, .026], [-.292, 0, -.002, .024, .022, .025],
      [-.33, s * .002, 0, .029, .027, .028], [-.385, s * .003, .001, .029, .028, .027], [-.46, 0, .001, .023, .023, .022], [-.54, 0, 0, .017, .017, .016],
      [-.598, 0, 0, .0148, .0125, .0125], [-.612, 0, 0, .005, .005, .005]] });
    parts.push({ kind: 2, lines: 18, twist: 0, bind: () => [ARM[i] + 2, ARM[i] + 2, 0], at: [
      [.006, 0, 0, .004, .004, .004], [-.004, 0, 0, .0145, .0105, .01], [-.026, s * .003, .001, .021, .0125, .0105], [-.055, s * .002, .001, .031, .0125, .0105],
      [-.078, s * .001, 0, .0325, .0105, .0098], [-.09, 0, 0, .027, .007, .007], [-.096, 0, 0, .012, .003, .003]] });
    FINGERS.forEach(([, , length], k) => SPLIT.forEach((share, j) => {
      const L = length * share, r = (k === 4 ? .0082 : k === 3 ? .0062 : .0071) * (1 - j * .13), tip = j === 2 ? .52 : .84;
      const bone = ARM[i] + 3 + k * 3 + j;
      parts.push({ kind: 3, lines: 6, twist: 0, bind: () => [bone, bone, 0], at: [
        [.0035, 0, 0, .001, .001, .001], [.001, 0, 0, r * .94, r * .94, r * .9], [-L * .4, 0, 0, r * .93, r * .93, r * .86], [-L * .82, 0, 0, r * tip, r * tip, r * tip], [-L, 0, 0, .001, .001, .001]] });
    }));
    const hip = LEG[i];
    parts.push({ kind: 0, lines: 42, twist: 10 * s, bind: () => [hip, hip, 0], at: [
      [.052, 0, 0, .008, .008, .008], [.03, 0, 0, .046, .05, .054], [-.03, 0, 0, .066, .068, .072], [-.1, 0, .002, .066, .07, .07], [-.2, 0, .004, .056, .062, .056],
      [-.31, 0, .003, .045, .049, .043], [-.4, 0, .002, .038, .039, .036], [-.445, 0, .003, .036, .036, .031], [-.476, 0, .002, .023, .025, .02], [-.488, 0, 0, .004, .004, .004]] });
    parts.push({ kind: 0, lines: 32, twist: -9 * s, bind: () => [hip + 1, hip + 1, 0], at: [
      [-.43, 0, -.004, .004, .004, .004], [-.446, 0, -.004, .026, .024, .024], [-.49, 0, -.004, .034, .031, .035], [-.56, s * .002, -.008, .037, .03, .049], [-.63, s * .001, -.01, .034, .029, .049],
      [-.72, 0, -.006, .026, .026, .033], [-.81, 0, -.002, .0195, .022, .022], [-.88, 0, 0, .018, .019, .019], [-.915, 0, 0, .015, .016, .016], [-.928, 0, 0, .004, .004, .004]] });
    // The foot is lofted heel to toe, then laid forward: high arch, long instep.
    parts.push({ kind: 2, lines: 22, twist: 0, bind: () => [hip + 2, hip + 2, 0], map: (p) => p.set(p.x, p.z, p.y), at: [
      [-.05, 0, -.046, .003, .003, .003], [-.043, 0, -.043, .018, .026, .019], [-.018, 0, -.036, .023, .044, .028], [.012, 0, -.031, .023, .04, .026], [.05, -s * .002, -.036, .026, .028, .022],
      [.095, -s * .003, -.049, .033, .019, .018], [.13, -s * .003, -.057, .031, .013, .01], [.16, -s * .005, -.06, .021, .008, .007], [.176, -s * .006, -.062, .003, .002, .002]] });
  }
  return parts;
}

/* ---------- Strokes ---------- */

/** Fine ribbons that always turn their width to the eye. They ride the skeleton a little off the skin. */
class Strokes {
  private p: number[] = []; private d: number[] = []; private b: number[] = []; private s: number[] = []; private i: number[] = [];
  add(points: Vector3[], bind: (n: number) => [number, number, number], width: number | ((t: number) => number), kind: number, seed: number) {
    const n = points.length, base = this.p.length / 3, dir = v3();
    for (let k = 0; k < n; k++) {
      dir.subVectors(points[min(n - 1, k + 1)], points[max(0, k - 1)]).normalize().multiplyScalar(.004);
      const t = k / (n - 1), w = typeof width === 'number' ? width : width(t);
      for (const side of [-1, 1]) {
        this.p.push(...points[k].toArray()); this.d.push(dir.x, dir.y, dir.z, side * w);
        this.b.push(...bind(k)); this.s.push(t, seed, kind);
      }
      if (k < n - 1) { const q = base + k * 2; this.i.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
  }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('along', new BufferAttribute(new Float32Array(this.d), 4));
    g.setAttribute('bind', new BufferAttribute(new Float32Array(this.b), 3));
    g.setAttribute('trace', new BufferAttribute(new Float32Array(this.s), 3));
    g.setIndex(this.i);
    return g;
  }
}

/** Where the star winds around the offered arm, in the arm's straight rest space. */
function helix(s: number, out: Vector3): Vector3 {
  const y = -.02 - s * (REACH - .02), a = 1.1 + s * TAU * 4.25, r = lerp(.078, .026, Math.pow(s, .8)) * (.82 + .18 * cos(s * PI));
  return out.set(sin(a) * r, y, cos(a) * r);
}

function strokes(parts: Loft[]): BufferGeometry {
  const set = new Strokes(), rnd = random(71);
  const trace = (l: Loft, from: number, to: number, a0: number, a1: number, off: number, width: number, seed: number, n = 54) => {
    const line: Vector3[] = [], ys: number[] = [];
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1), p = v3();
      ys.push(onLoft(l, lerp(from, to, t), lerp(a0, a1, smoothstep(t, 0, 1) * .5 + t * .5), off * sin(PI * clamp(t * .94 + .03, 0, 1)) + .0015, p));
      line.push(p);
    }
    set.add(line, (k) => l.bind(ys[k]), (t) => width * (.25 + .75 * sin(PI * t)), 0, seed);
  };
  // The long sweeps: neck to hip, parting around the open chest and closing at the hip.
  const torso = parts[0];
  for (let k = 0; k < 9; k++) for (const s of [-1, 1]) {
    trace(torso, .9 - k * .014, .1 + k * .012, s * (.3 + k * .19), s * (1.25 + k * .2), .003 + k * .0013, .0009, rnd(), 72);
  }
  for (const l of parts.slice(1)) {
    if (l.kind !== 0) continue;
    const n = l.lines > 30 ? 7 : 6;
    for (let k = 0; k < n; k++) {
      const a = k / n * TAU + rnd() * .3, s = l.twist > 0 ? 1 : -1;
      trace(l, .04 + rnd() * .1, .97 - rnd() * .12, a, a + s * (1.1 + rnd() * .5), .004 + rnd() * .007, .00095, rnd());
    }
  }
  const path: Vector3[] = [];
  for (let k = 0; k < 190; k++) path.push(helix(k / 189, v3()));
  set.add(path, (k) => armBind(0)(path[k].y), .0017, 1, .5);
  // A spine of light seen through the open chest.
  for (let k = 0; k < 4; k++) {
    const line: Vector3[] = [], a = k / 4 * TAU;
    for (let j = 0; j < 50; j++) {
      const t = j / 49, y = lerp(-.03, .6, t), r = .0085 * sin(PI * t) + .001;
      line.push(v3(sin(a + t * 4) * r, y, cos(a + t * 4) * r - .012));
    }
    set.add(line, (j) => torsoBind(line[j].y), .0014, 2, k / 5);
  }
  // Two rings of hair-fine light at each hinge.
  const ring = (centre: Vector3, r: number, bone: number, axis: number, w = .0013) => {
    const line: Vector3[] = [];
    for (let j = 0; j <= 40; j++) {
      const a = j / 40 * TAU;
      line.push((axis ? v3(cos(a) * r, 0, sin(a) * r) : v3(0, cos(a) * r, sin(a) * r)).add(centre));
    }
    set.add(line, () => [bone, bone, 0], w, 3, rnd());
  };
  for (let i = 0; i < 2; i++) for (const s of [-1, 1]) {
    ring(v3(s * .041, -THIGH, .002), .0225, LEG[i], 0);
    ring(v3(s * .041, -THIGH, .002), .011, LEG[i], 0);
    ring(v3(s * .028, -UPPER, 0), .0145, ARM[i], 0);
    ring(v3(0, -.602 - s * .003, 0), .0175, ARM[i] + 1, 1, .001);
    ring(v3(0, -.9 + s * .004, 0), .0225, LEG[i] + 1, 1, .001);
  }
  return set.build();
}

/* ---------- The yoke ---------- */

const TALL = [[0, -.21], [.055, -.2], [.12, -.165], [.176, -.1], [.203, -.015], [.198, .078], [.158, .158], [.092, .212], [.012, .234]];
const SHORT = [[0, -.21], [-.05, -.2], [-.108, -.166], [-.156, -.112], [-.182, -.045], [-.186, .012]];
function yoke(): Loft[] {
  return [TALL, SHORT].map((line, side) => {
    // The loft runs along t. Its section is carried by the curve: a blade, broad to the side and thin to the front.
    const n = 15, at: Station[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), w = side ? lerp(.0115, .0062, t) : .0105 + .006 * sin(PI * min(1, t * 1.1)) - .0085 * smoothstep(t, .55, 1);
      const end = i === 0 || i === n - 1 ? .06 : 1;
      at.push([t, 0, 0, w * end, w * 1.15 * end, w * 1.15 * end]);
    }
    const p = v3(), q = v3();
    const curve = (t: number, out: Vector3) => {
      const x = clamp(t, 0, 1) * (line.length - 1), i = min(line.length - 2, floor(x)), f = x - i;
      const a = line[max(0, i - 1)], b = line[i], c = line[i + 1], d = line[min(line.length - 1, i + 2)];
      const g = (k: number) => .5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3);
      return out.set(g(0), g(1), 0);
    };
    return { kind: 4, lines: 12, twist: 0, bind: () => [SKULL, SKULL, 0], at, map: (o: Vector3) => {
      const t = o.y, x = o.x, z = o.z;
      curve(t - .01, p); curve(t + .01, q); q.sub(p).normalize();
      curve(t, o);
      o.x += q.y * x; o.y += -q.x * x; o.z = z;
      o.add(HEAD);
    } } satisfies Loft;
  });
}

/* ---------- The galaxy ---------- */

const RADIUS = .168;
function stars(count: number): BufferGeometry {
  const rnd = random(9), g = new BufferGeometry();
  const orbit = new Float32Array(count * 4), look = new Float32Array(count * 3);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  for (let i = 0; i < count; i++) {
    const core = i < count * .15, loose = i > count * .86, q = rnd();
    const r = core ? .045 * Math.pow(q, .8) : RADIUS * (loose ? .3 + .72 * sqrt(q) : lerp(.17, 1, Math.pow(q, .85)));
    const spread = loose || core ? rnd() * TAU : (i % 2) * PI + (rnd() < .24 ? PI * .5 : 0) + gauss() * lerp(.62, .34, r / RADIUS);
    orbit[i * 4] = r; orbit[i * 4 + 1] = spread; orbit[i * 4 + 2] = gauss() * (core ? .026 * (1 - r / .06) + .004 : .0075); orbit[i * 4 + 3] = rnd();
    look[i * 3] = rnd() < .035 ? 2.5 + rnd() * 1.5 : .65 + rnd() * .95;
    look[i * 3 + 1] = clamp(r / RADIUS + gauss() * .16, 0, 1.1);
    look[i * 3 + 2] = .4 + .6 * rnd();
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('orbit', new BufferAttribute(orbit, 4));
  g.setAttribute('look', new BufferAttribute(look, 3));
  return g;
}

/** Spiral pen strokes. x is radius, y the offset in angle, z the lift. */
function arms(): BufferGeometry {
  const rnd = random(33), at: number[] = [], pen: number[] = [], index: number[] = [];
  for (let k = 0; k < 26; k++) {
    const arm = k % 2, main = k < 2, off = main ? 0 : (rnd() - .5) * 1.25, from = main ? .1 : .12 + rnd() * .3, to = main ? 1.04 : from + .3 + rnd() * .55, z = (rnd() - .5) * .016, seed = rnd();
    const base = at.length / 3, n = 64;
    for (let j = 0; j < n; j++) {
      const t = j / (n - 1);
      for (const side of [-1, 1]) {
        at.push(RADIUS * min(1.05, lerp(from, to, t)), arm * PI + off * (1 - .3 * t), z);
        pen.push(side * (main ? .0023 : .0009) * sin(PI * min(.985, t + .015)) ** .6, t, seed, main ? 1 : .55);
      }
      if (j < n - 1) { const q = base + j * 2; index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('pen', new BufferAttribute(new Float32Array(pen), 4));
  g.setIndex(index);
  return g;
}

/* ---------- The shoulder cloth ---------- */

function cloth(): BufferGeometry {
  const cols = 97, rows = 56, uv = new Float32Array(cols * rows * 3), index: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = j * cols + i;
    uv[q * 3] = i / (cols - 1); uv[q * 3 + 1] = j / (rows - 1);
    if (i < cols - 1 && j < rows - 1) index.push(q, q + cols, q + 1, q + 1, q + cols, q + cols + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(uv, 3));
  g.setIndex(index);
  return g;
}
function shower(count: number): BufferGeometry {
  const rnd = random(5), a = new Float32Array(count * 3), b = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    a[i * 3] = rnd(); a[i * 3 + 1] = .42 + .6 * Math.pow(rnd(), .7); a[i * 3 + 2] = rnd();
    b[i * 3] = rnd() - .5; b[i * 3 + 1] = rnd(); b[i * 3 + 2] = rnd() < .1 ? 2 + rnd() : .6 + rnd() * .8;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(a, 3));
  g.setAttribute('fate', new BufferAttribute(b, 3));
  return g;
}

/* ---------- Light ---------- */

const SKIN = /* glsl */ `
  uniform vec4 uBone[${BONES * 3}];
  vec3 posed(float bone, vec4 p){ int i=int(bone+.5)*3; return vec3(dot(uBone[i],p),dot(uBone[i+1],p),dot(uBone[i+2],p)); }
  vec3 skin(vec3 bind, vec4 p){ return mix(posed(bind.x,p),posed(bind.y,p),bind.z); }`;
const AIR = /* glsl */ `
  uniform float uTime, uNight, uShow, uDim, uVoice, uFlow, uAmber, uMint, uStarLevel, uAway;
  uniform vec3 uStar, uHeart, uTint;
  float hash(float n){ return fract(sin(n*127.1)*43758.5453); }
  float hash2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y); }
  const vec3 HOT=vec3(1.,.9,.7), GOLD=vec3(1.,.6,.235), VIOLET=vec3(.36,.24,.86), INK=vec3(.05,.022,.035);
  /** The body is poured from the head down. Above zero is present. */
  float poured(vec3 p){ return uShow*1.75-distance(p,uHeart)-.12*noise(p.xy*26.+p.z*19.); }
  vec4 finish(vec3 light, float cover){ light=1.-exp(-light); return vec4(light,cover); }`;
const VIEW = /* glsl */ `
  uniform vec2 uView;
  float dot_(float size, vec4 clip){ return size*projectionMatrix[1][1]*uView.y*.5/clip.w; }`;
/** Both the cloth and its sparks are born from this one drape. */
const DRAPE = /* glsl */ `
  uniform float uFloat; uniform vec3 uDrag; uniform mat4 uFigure;
  vec3 drape(float u, float v){
    float a=u*3.1415927;
    // The collar line: outside of the near shoulder, over its crest, behind the neck.
    vec3 top=vec3(mix(.196,-.105,u*u*.35+u*.65), .468+.052*sin(a*.92+.25)-.03*u, mix(.022,-.104,smoothstep(0.,.55,u)));
    vec3 from=skin(vec3(1.,1.,0.),vec4(top,1.));
    vec3 low=vec3(mix(.42,-.2,u), .05+.14*pow(abs(u-.42)*1.7,2.), -.25-.28*sin(a*.86+.35));
    low+=uFloat*vec3(-.07*u-.06,.36,.06);
    vec3 hem=(uFigure*vec4(low,1.)).xyz;
    vec3 knee=(uFigure*vec4(low+vec3(-.17*(1.-u)-.02,.2,.11+.05*sin(a)),1.)).xyz;
    vec3 out_=normalize((uFigure*vec4(mix(.9,-.5,u),.0,-.75,0.)).xyz);
    vec3 crest=from+out_*.13+vec3(0.,-.09,0.);
    float w=1.-v; vec3 p=w*w*w*from+3.*w*w*v*crest+3.*w*v*v*knee+v*v*v*hem;
    float fall=smoothstep(.02,.75,v);
    float fold=sin(u*31.+1.7*sin(u*5.+v*1.4)+.55*sin(uTime*.62+v*2.6));
    p+=out_*fall*(.027*fold+.008*sin(u*67.+v*3.-uTime*.5)+.014*sin(uTime*.8-v*4.2+u*4.));
    p+=uDrag*v*v;
    return p;
  }`;

export function create(): Candidate {
  const root = new Group(), figure = new Matrix4();
  const bones = new Float32Array(BONES * 12);
  const u: Record<string, IUniform> = {
    uBone: { value: bones }, uTime: { value: 0 }, uNight: { value: 0 }, uShow: { value: 1 }, uDim: { value: 1 }, uVoice: { value: 0 },
    uFlow: { value: 0 }, uAmber: { value: 0 }, uMint: { value: 0 }, uStar: { value: v3() }, uHeart: { value: v3() }, uTint: { value: new Color(TONE.light) },
    uStarLevel: { value: 1 }, uView: { value: new Vector2(1, 1000) }, uFloat: { value: 0 }, uDrag: { value: v3() }, uFigure: { value: figure },
    uWind: { value: 2.4 }, uTurn: { value: 0 }, uOpen: { value: 1 }, uTrail: { value: 1 }, uThink: { value: 0 }, uAway: { value: 0 }, uPlumb: { value: 1 },
  };
  const material = (vertexShader: string, fragmentShader: string, side: Side = DoubleSide, extra: Record<string, IUniform> = {}) => new ShaderMaterial({
    uniforms: { ...u, ...extra }, vertexShader, fragmentShader: fragmentShader.replace(/}\s*$/, '\n#include <colorspace_fragment>\n}'),
    transparent: true, depthWrite: false, side, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  });
  const put = <T extends Mesh | Points>(object: T, order: number): T => {
    object.frustumCulled = false; object.renderOrder = order; root.add(object); return object;
  };

  // ---- Body: far wall, depth, near wall.
  const parts = body(), shape = weave([...parts, ...yoke()]);
  const bodyVertex = SKIN + /* glsl */ `
    attribute vec3 bind; attribute vec4 ink;
    varying vec4 vInk; varying vec3 vN, vAt, vEye, vRest;
    void main(){
      vec3 p=skin(bind,vec4(position,1.)); vec3 n=skin(bind,vec4(normal,0.));
      vec4 m=modelViewMatrix*vec4(p,1.);
      vInk=ink; vAt=p; vRest=position; vN=n; vEye=(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz-p;
      gl_Position=projectionMatrix*m;
    }`;
  const bodyCut = AIR + /* glsl */ `
    varying vec4 vInk; varying vec3 vN, vAt, vEye, vRest;
    /** A leaf-shaped opening over the sternum, and a second low on the back. */
    float leaf(){
      if(vInk.z<100.||vInk.z>=200.) return 1.;
      float y=vRest.y-.325, h=clamp(1.-y*y/(y>0.?.0169:.0324),0.,1.);
      float front=abs(vRest.x)-.034*h*h+.0005*step(h,.001);
      y=vRest.y-.24; h=clamp(1.-abs(y)/.19,0.,1.);
      float back=abs(vRest.x)-.026*h*h;
      return vRest.z>0.?front:back;
    }`;
  const wall = (near: boolean) => bodyCut + /* glsl */ `
    void main(){
      float show=poured(vAt), cut=leaf();
      if(show<0.||cut<0.) discard;
      vec3 n=normalize(vN), eye=normalize(vEye);
      float kind=floor(vInk.z/100.), facing=abs(dot(n,eye)), rim=pow(1.-facing,${near ? '2.3' : '3.2'});
      float f=vInk.x+.35*sin(vInk.y*17.+vInk.z), fw=max(fwidth(f),1e-4), id=floor(f+.5);
      float d=abs(f-id)/fw, own=hash(id+vInk.z*7.3);
      // Every third or so filament is a leader. The others stay hair-fine.
      float lead=step(.66,own), wide=mix(.42,.95,lead);
      float line=(1.-smoothstep(wide-.5,wide+.62,d))*mix(.36,1.,lead);
      line=mix(line,.4,smoothstep(.32,.8,fw));
      float run=fract(vInk.y*1.15+own*9.-uTime*(.07+.09*own)-uFlow*.3);
      float glint=pow(run,14.)*lead;
      // A slow band of contour light passes down through the whole figure, one section after another.
      float slice=vAt.y*150., cw=max(fwidth(slice),1e-4), ring=1.-smoothstep(.4,1.4,abs(fract(slice)-.5)/cw);
      float sweep=exp(-pow((fract(uTime*.085+.34)*2.1-.3-(1.5-vAt.y))*7.,2.));
      vec3 toHead=uHeart-vAt, toStar=uStar-vAt;
      float warm=.5+.5*dot(n,normalize(toHead)), dh=dot(toHead,toHead), ds=dot(toStar,toStar);
      float key=warm*(.42+.75/(1.+dh*5.)), lit=(.35+.65*max(0.,dot(n,normalize(toStar))))*uStarLevel/(1.+ds*150.);
      vec3 tone=mix(VIOLET*.8+GOLD*.22,mix(GOLD,HOT,.12+.5*key*key+.35*rim),smoothstep(.1,.36,key+rim*.2));
      tone=mix(tone,VIOLET*.8+.12,uAway*.62);
      float seam=1.-smoothstep(.0014,.0038,cut);
      float bright=kind>3.5?1.7:kind>1.5?1.25:1.;
      vec3 light=tone*(line*(.4+.95*key)+rim*1.25+glint*line*2.6+ring*sweep*.55)*bright;
      light+=HOT*seam*1.5+uTint*lit*(line*1.6+.3+rim*2.);
      light+=mix(GOLD,HOT,.5)*uVoice*line*exp(-pow((fract(uTime*.9)*1.1-distance(vAt,uHeart))*9.,2.))*1.6;
      light+=vec3(.2,1.,.62)*uMint*(rim*.55+line*.4)*exp(-ds*1.2);
      light+=HOT*3.*exp(-show*34.)*step(uShow,.995);
      light*=uDim*mix(1.12,1.,uNight);
      ${near ? `float cover=(mix(.6,.3,uNight)+.32*rim)*smoothstep(0.,.05,show);
      vec3 depth=mix(INK,VIOLET*.07+GOLD*.11*key,.6)*cover;
      vec4 c=finish(light,cover); c.rgb+=depth*(1.-c.rgb); gl_FragColor=c;`
      : `float cover=.22*(1.-uNight); gl_FragColor=finish(light*.42,cover);`}
    }`;
  put(new Mesh(shape, material(bodyVertex, wall(false), BackSide)), 1);
  const depth = material(bodyVertex, bodyCut + 'void main(){ if(poured(vAt)<0.||leaf()<0.) discard; gl_FragColor=vec4(0.); }', FrontSide);
  depth.depthWrite = true; depth.colorWrite = false;
  put(new Mesh(shape, depth), 3);
  put(new Mesh(shape, material(bodyVertex, wall(true), FrontSide)), 4);

  // ---- Strokes.
  const strokeVertex = SKIN + VIEW + /* glsl */ `
    attribute vec3 bind, trace; attribute vec4 along; varying vec3 vTrace, vAt; varying float vEdge, vThin;
    void main(){
      vec3 p=skin(bind,vec4(position,1.)), q=skin(bind,vec4(position+along.xyz,1.));
      vec4 a=modelViewMatrix*vec4(p,1.), b=modelViewMatrix*vec4(q,1.);
      vec3 side=normalize(cross(b.xyz-a.xyz,a.xyz)+vec3(1e-7));
      vec4 clip=projectionMatrix*a; float px=dot_(abs(along.w),clip), least=max(px,.85);
      vThin=px/least; a.xyz+=side*sign(along.w)*abs(along.w)*least/max(px,1e-4);
      vEdge=sign(along.w); vTrace=trace; vAt=p; gl_Position=projectionMatrix*a;
    }`;
  const strokeFragment = AIR + /* glsl */ `
    uniform float uTrail, uThink; varying vec3 vTrace, vAt; varying float vEdge, vThin;
    void main(){
      float show=poured(vAt); if(show<0.) discard;
      float s=vTrace.x, seed=vTrace.y, kind=vTrace.z, soft=(1.-vEdge*vEdge)*(.35+.65*vThin);
      float level, heat=.4; vec3 tone=mix(GOLD,HOT,.45);
      if(kind<.5){ // drawn, held and drawn again
        float pen=fract(uTime*.055+seed)*2.2-.35, tail=pen-s;
        level=.38+1.9*exp(-max(tail,0.)*5.)*step(0.,tail); level*=smoothstep(0.,.08,s)*smoothstep(1.,.86,s);
      } else if(kind<1.5){
        float behind=uTrail-s; level=(.55+2.8*exp(-max(behind,0.)*3.4))*smoothstep(-.004,.004,behind)+.2;
        float bead=pow(fract(s*5.-uTime*.32),22.); level+=bead*1.4; tone=mix(uTint,HOT,.35); level*=smoothstep(0.,.1,s);
      } else if(kind<2.5){ level=1.1+1.5*pow(.5+.5*sin(s*13.-uTime*1.7-seed*6.),4.)+uVoice*2.; tone=HOT; }
      else level=1.5;
      tone=mix(tone,VIOLET+.1,uAway*.6);
      vec4 c=finish(tone*level*uDim*1.35,1.); gl_FragColor=c*soft*clamp(level,0.,1.);
    }`;
  const pen = put(new Mesh(strokes(parts), material(strokeVertex, strokeFragment)), 5);
  const buffer = new Vector2();
  pen.onBeforeRender = (renderer: WebGLRenderer) => { (u.uView.value as Vector2).copy(renderer.getDrawingBufferSize(buffer)); };

  // ---- Galaxy.
  const WHIRL = /* glsl */ `
    uniform float uWind, uTurn, uOpen, uThink;
    vec3 whirl(float r, float a, float z){
      float open=max(uOpen,.001), k=a+uTurn-uWind*log(max(r,.004)/${RADIUS.toFixed(3)});
      float R=r*mix(.06,1.,open); k+=(1.-open)*3.2*(1.-r*4.);
      return vec3(cos(k)*R, sin(k)*R, z*(1.+uThink)-.014*(1.-R*R*30.)*.4+uVoice*.011*sin(r*62.-uTime*8.));
    }
    vec3 heat(float t){ vec3 c=mix(vec3(1.,.9,.7),vec3(1.,.55,.17),smoothstep(.04,.4,t)); c=mix(c,vec3(.5,.3,1.),smoothstep(.6,1.04,t));
      return mix(mix(c,vec3(1.,.5,.12),uAmber*.45),vec3(.3,1.,.66),uMint*.55*smoothstep(1.1,.1,t)); }`;
  const disc = new PlaneGeometry(RADIUS * 2.5, RADIUS * 2.5);
  const haze = (z: number, level: number) => put(new Mesh(disc, material(SKIN + /* glsl */ `
    uniform float uLift; varying vec2 vAt; void main(){ vAt=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(posed(${DISC}.,vec4(position.xy,uLift,1.)),1.); }`,
    AIR + WHIRL + /* glsl */ `
    uniform float uLevel; varying vec2 vAt;
    void main(){
      float r=length(vAt)/mix(.06,1.,max(uOpen,.001)), a=atan(vAt.y,vAt.x), t=r/${RADIUS.toFixed(3)};
      float k=a-uTurn+uWind*log(max(r,.004)/${RADIUS.toFixed(3)}), arm=pow(.5+.5*cos(2.*k),2.2), spur=pow(.5+.5*cos(2.*k-1.5),5.);
      float grain=noise(vec2(k*3.,t*17.))*.6+noise(vec2(cos(a),sin(a))*t*21.)*.4;
      float fall=smoothstep(1.2,.5,t), core=exp(-t*t*30.);
      float body=(arm*(.35+.9*grain)+spur*.22)*fall*smoothstep(.05,.3,t)*.8+core*.62+.05*fall;
      vec3 light=heat(t)*body*(.35+.65*smoothstep(1.1,.4,t))*uLevel*(1.+uVoice*.6)*uDim*uShow;
      float cover=(mix(.6,.14,uNight)*smoothstep(1.12,.5,t)*(.12+.88*arm))*uLevel*uShow;
      vec4 c=finish(light,cover); c.rgb+=(1.-c.rgb)*cover*vec3(.04,.018,.075); gl_FragColor=c;
    }`, DoubleSide, { uLift: { value: z }, uLevel: { value: level } })), 6);
  haze(-.012, .62); haze(.004, .8);
  put(new Mesh(arms(), material(SKIN + VIEW + WHIRL.replace('uniform float uWind', 'uniform float uTime, uVoice, uAmber, uMint, uWind') + /* glsl */ `
    attribute vec4 pen; varying vec4 vPen; varying float vT, vEdge, vThin;
    void main(){
      vec3 p=whirl(position.x,position.y,position.z), q=whirl(position.x*1.02,position.y,position.z);
      vec4 a=modelViewMatrix*vec4(posed(${DISC}.,vec4(p,1.)),1.), b=modelViewMatrix*vec4(posed(${DISC}.,vec4(q,1.)),1.);
      vec3 side=normalize(cross(b.xyz-a.xyz,a.xyz)+vec3(1e-7)); vec4 clip=projectionMatrix*a;
      float w=abs(pen.x), px=dot_(w,clip), least=max(px,.8); vThin=px/least;
      a.xyz+=side*sign(pen.x)*w*least/max(px,1e-4); vPen=pen; vEdge=sign(pen.x); vT=position.x/${RADIUS.toFixed(3)};
      gl_Position=projectionMatrix*a;
    }`, AIR + WHIRL + /* glsl */ `
    varying vec4 vPen; varying float vT, vEdge, vThin;
    void main(){
      float run=fract(vPen.z-uTime*.11), pulse=exp(-abs(vPen.y-run*1.3+.15)*9.);
      vec4 c=finish(heat(vT)*(1.5+2.*pulse+uVoice)*uDim,1.); gl_FragColor=c*(1.-vEdge*vEdge)*vPen.w*(.3+.7*vThin)*uShow*(.6+.4*pulse);
    }`)), 7);
  put(new Points(stars(2300), material(SKIN + VIEW + WHIRL.replace('uniform float uWind', 'uniform float uTime, uVoice, uAmber, uMint, uDim, uShow, uWind') + /* glsl */ `
    attribute vec4 orbit; attribute vec3 look; varying vec3 vTone; varying float vLevel, vBig;
    void main(){
      vec3 p=whirl(orbit.x,orbit.y+.07*sin(uTime*.4+orbit.w*40.),orbit.z);
      vec4 clip=projectionMatrix*modelViewMatrix*vec4(posed(${DISC}.,vec4(p,1.)),1.);
      float twinkle=.7+.3*sin(uTime*(1.+orbit.w*2.2)+orbit.w*70.), px=dot_(look.x*.0031,clip), least=max(px,1.6);
      vTone=heat(look.y); vBig=step(2.,look.x); vLevel=look.z*twinkle*(px/least)*uDim*uShow*(1.+uVoice*.5)*(1.+vBig);
      gl_Position=clip; gl_PointSize=least*(1.+vBig*.6);
    }`, AIR + /* glsl */ `
    varying vec3 vTone; varying float vLevel, vBig;
    void main(){ vec2 q=gl_PointCoord*2.-1.; float d=dot(q,q); if(d>1.) discard;
      float s=exp(-d*5.)*(1.-d)+vBig*.5*exp(-abs(q.x*q.y)*60.)*(1.-d);
      vec4 c=finish(vTone*2.2*vLevel*s,0.); c.a=max(c.r,max(c.g,c.b))*.85; gl_FragColor=c; }`)), 8);

  // ---- Shoulder cloth, and the sparks it becomes.
  const clothVertex = SKIN + 'uniform float uTime;' + DRAPE + /* glsl */ `
    varying vec2 vUv; varying vec3 vAt, vN, vEye;
    void main(){ float a=position.x, b=position.y; vec3 p=drape(a,b);
      vec3 du=drape(a+.004,b)-drape(a-.004,b), dv=drape(a,b+.006)-drape(a,max(0.,b-.006));
      vN=cross(du,dv); vUv=vec2(a,b); vAt=p; vEye=(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz-p;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`;
  put(new Mesh(cloth(), material(clothVertex, AIR + /* glsl */ `
    varying vec2 vUv; varying vec3 vAt, vN, vEye;
    void main(){
      float show=poured(vAt); if(show<0.) discard;
      float u=vUv.x, v=vUv.y, id=floor(u*150.), own=hash(id);
      // Each thread lets go at its own height, then breaks into shorter and shorter dashes.
      float loose=smoothstep(.5+.2*own,1.04,v+.13*(noise(vec2(u*9.,v*3.+uTime*.12))-.5));
      float dash=noise(vec2(id*3.7,v*mix(30.,64.,own)-uTime*(.5+own*.5)));
      float hold=smoothstep(loose-.12,loose+.06,dash+.02)*(1.-smoothstep(.93,1.,v));
      float f=u*150., fw=max(fwidth(f),1e-4), line=1.-smoothstep(.0,1.15,abs(fract(f)-.5)/fw); line=mix(line,.42,smoothstep(.35,.8,fw));
      float w=v*64., ww=max(fwidth(w),1e-4), weft=(1.-smoothstep(0.,1.1,abs(fract(w)-.5)/ww))*(1.-loose);
      float facing=abs(dot(normalize(vN),normalize(vEye))), rim=pow(1.-facing,1.9);
      float hem=exp(-v*90.)+.6*(exp(-u*320.)+exp(-(1.-u)*320.));
      vec3 toHead=uHeart-vAt; float key=1./(1.+dot(toHead,toHead)*3.2);
      vec3 tone=mix(VIOLET+GOLD*.12,mix(GOLD,HOT,.05+.2*rim),smoothstep(.2,.56,key+rim*.3)); tone=mix(tone,VIOLET,uAway*.5);
      vec3 light=tone*(line*(.38+.5*own*own)+weft*.13+rim*.4+hem*1.2)*(.45+.85*key)+mix(GOLD,HOT,.4)*line*loose*hold*.8;
      float cover=mix(.42,.16,uNight)*(1.-loose)*(.55+.45*rim);
      vec4 c=finish(light*uDim*1.15+HOT*2.*exp(-show*30.)*step(uShow,.995),cover); c.rgb+=(1.-c.rgb)*cover*INK*1.6; gl_FragColor=c*hold*mix(1.,clamp(line*1.25,0.,1.),smoothstep(.04,.3,loose));
    }`)), 5.5);
  put(new Points(shower(1300), material(SKIN + VIEW + 'uniform float uTime, uDim, uShow;' + DRAPE + /* glsl */ `
    attribute vec3 fate; varying float vLevel, vCool;
    void main(){
      float life=fract(position.z+uTime*(.09+.08*fate.y)), fall=life*life;
      vec3 p=drape(position.x,min(position.y,1.)); vec3 away=normalize(vec3(p.x,0.,p.z)+vec3(1e-4));
      p+=vec3(fate.x*.2*life,-fall*(.1+.34*fate.y),fate.x*.05*sin(life*9.+fate.y*20.))+uDrag*life*.7;
      p.y=max(p.y,.006+.02*fate.y); float far=length(p.xz);
      vec4 clip=projectionMatrix*modelViewMatrix*vec4(p,1.);
      float px=dot_(fate.z*.0043,clip), least=max(px,1.5);
      vCool=life; vLevel=smoothstep(0.,.12,life)*(1.-smoothstep(.62,1.,life))*(.55+.45*sin(uTime*(3.+fate.y*4.)+fate.x*50.))*(px/least)*uDim*smoothstep(.75,1.,uShow)*smoothstep(.6,.55,far);
      gl_Position=clip; gl_PointSize=least;
    }`, AIR + /* glsl */ `
    varying float vLevel, vCool;
    void main(){ vec2 q=gl_PointCoord*2.-1.; float d=dot(q,q); if(d>1.) discard;
      vec3 tone=mix(HOT,mix(GOLD,VIOLET,smoothstep(.5,1.,vCool)),smoothstep(0.,.5,vCool)); tone=mix(tone,VIOLET,uAway*.5);
      vec4 c=finish(tone*3.6*vLevel*exp(-d*3.4)*(1.-d),0.); c.a=max(c.r,max(c.g,c.b))*.85; gl_FragColor=c; }`)), 9);

  // ---- The star, its plumb line, and the pool on the floor.
  const card = new PlaneGeometry(2, 2);
  const starSize: IUniform = { value: .1 };
  put(new Mesh(card, material(/* glsl */ `
    uniform vec3 uStar; uniform float uSize; varying vec2 vAt;
    void main(){ vAt=position.xy; vec4 m=modelViewMatrix*vec4(uStar,1.); m.xy+=position.xy*uSize; m.z+=.02; gl_Position=projectionMatrix*m; }`, AIR + /* glsl */ `
    varying vec2 vAt;
    void main(){
      float r=length(vAt); if(r>1.) discard; float edge=(1.-r)*(1.-r); vec2 q=abs(vAt), e=abs(vec2(vAt.x+vAt.y,vAt.x-vAt.y))*.7071;
      float ray=.0075/(q.x+.0075)*exp(-q.y*3.1)+.0075/(q.y+.0075)*exp(-q.x*4.6), slant=.006/(e.x+.006)*exp(-e.y*11.)+.006/(e.y+.006)*exp(-e.x*11.);
      float core=exp(-r*r*340.)*5., halo=.32*exp(-r*7.5), ring=exp(-pow((r-.27)*70.,2.))*.6*(uAmber+.35*uMint);
      vec3 light=mix(uTint,vec3(1.,.97,.9),clamp(core,0.,1.)*.8)*(core+ray*2.1+slant*.6+ring)*edge+uTint*halo*edge;
      vec4 c=finish(light*1.5*uStarLevel,0.); c.a=clamp((halo*1.1+core+ray+ring)*edge*uStarLevel,0.,1.)*mix(.9,.4,uNight); gl_FragColor=c;
    }`, DoubleSide, { uSize: starSize })), 11);
  put(new Mesh(new PlaneGeometry(1, 1, 1, 24), material(/* glsl */ `
    uniform vec3 uStar; varying vec2 vAt;
    void main(){ vAt=vec2(position.x*2.,position.y+.5); vec3 p=vec3(uStar.x,mix(.004,uStar.y-.012,vAt.y),uStar.z);
      vec4 m=modelViewMatrix*vec4(p,1.); m.x+=position.x*mix(.05,.004,vAt.y); gl_Position=projectionMatrix*m; }`, AIR + /* glsl */ `
    uniform float uPlumb; varying vec2 vAt; void main(){
      float soft=1.-vAt.x*vAt.x, thread=exp(-vAt.x*vAt.x*30.), fall=pow(fract(vAt.y*1.5+uTime*.16),9.);
      float level=(soft*soft*.16+thread*(.12+.5*fall))*smoothstep(0.,.1,vAt.y)*(.3+.7*vAt.y)*uStarLevel*uPlumb;
      gl_FragColor=finish(uTint*level,level*.25*(1.-uNight));
    }`)), 10);
  const pool = new PlaneGeometry(1.36, 1.36); pool.rotateX(-PI / 2);
  put(new Mesh(pool, material(/* glsl */ `varying vec2 vAt; void main(){ vAt=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position.x,.003,position.z,1.); }`, AIR + /* glsl */ `
    uniform float uTurn, uWind; varying vec2 vAt;
    void main(){
      float r=length(vAt), t=r/.58; if(t>1.16) discard;
      float k=atan(vAt.y,vAt.x)*2.+uTurn*.7+uWind*1.6*log(t+.05)+.5*noise(vAt*9.+uTime*.1);
      float arm=pow(.5+.5*cos(k),4.), fine=k*5., fw=max(fwidth(fine),1e-4), line=(1.-smoothstep(.1,1.2,abs(fract(fine/6.2832)-.5)*6.2832/fw))*smoothstep(3.,.8,fw);
      float edge=smoothstep(1.,.35,t), near=exp(-dot(vAt-uStar.xz,vAt-uStar.xz)*150.);
      vec3 light=mix(GOLD,VIOLET,smoothstep(.3,.9,t))*(arm*.2+line*(.12+.45*arm)+.05)*edge*edge+uTint*near*.5*uStarLevel*smoothstep(1.16,.98,t);
      gl_FragColor=finish(light*uDim*uShow*mix(.7,1.,uNight),.14*edge*(1.-uNight)*uShow);
    }`)), 0);

  /* ---------- Performance ---------- */

  // Offered wrist, its reach, its palm, curl. Then the resting hand likewise.
  // Then torso yaw, pitch, roll. Head yaw toward the viewer, pitch, roll. Disc yaw, pitch. Height and set of the hips, bearing, winding.
  const POSES: Record<Mood | 'glide', number[]> = {
    idle: [-.27, 1.235, .39, -.17, -.12, 1, .1, 1, .12, .2, .375, .52, -.22, .36, -.88, -.1, -.75, -.2, -.6, .12, .3, .02, .1, .34, .02, -.13, -.16, -.05, .45, -.16, -.98, 2.4],
    listening: [-.17, .6, .3, -.02, -.25, 1, -.1, -1, -.25, .3, .27, 1.13, -.02, -.12, 1, .12, -.9, .0, .45, .16, .1, .14, -.13, .42, .15, .2, -.12, .02, .43, -.15, -.74, 1.9],
    thinking: [-.02, 1.0, .13, .32, 1, .1, -.1, .1, -1, .62, .02, .74, .13, -.95, -.05, .35, -.1, 1, .25, .35, -.14, .15, .08, -.5, .22, -.08, -.85, .12, .42, -.17, -.95, 3.7],
    speaking: [-.36, .9, .3, -.42, .42, 1, .3, 1, .1, .16, .42, .8, .12, .55, .38, .8, -.3, 1, -.1, .24, .1, -.03, .02, .12, -.04, .06, .0, .0, .44, -.15, -.7, 2.2],
    'needs-you': [-.4, 1.2, .18, -.22, 1, .25, .35, .1, 1, .16, .03, .82, .1, -.9, .25, .1, -.1, .2, -1, .3, .2, .1, .1, .06, .1, -.1, .0, .06, .44, -.12, -.68, 2.4],
    approved: [-.36, 1.12, .24, -.35, .75, 1, .2, .8, -.6, .03, .36, .56, .1, .5, -.2, .7, .1, 1, .2, .18, .12, -.06, .05, .1, .3, -.12, .1, .05, .45, -.14, -.78, 2.1],
    unbound: [-.1, .6, .24, .12, -.3, 1, 0, 1, .3, .22, .0, .625, .22, -.5, -.3, .85, 0, 1, .3, .2, -.05, .36, -.05, -.62, .46, .3, -.2, .2, .41, -.18, -1.15, 4.0],
    glide: [-.24, 1.13, .28, -.05, -.05, 1, -.1, 1, .1, .2, .27, .98, -.26, .2, -.5, -1, .4, -1, .3, .22, .12, .3, .02, .5, -.12, 0, .1, .05, .78, .02, 0, 2.8],
  };
  const LENGTH = POSES.idle.length;
  const pose = POSES.idle.slice(), m4 = new Matrix4(), n4 = new Matrix4(), o4 = new Matrix4(), hand = new Matrix4();
  const chest = new Matrix4(), skull = new Matrix4(), pelvis = new Matrix4();
  const a = v3(), b = v3(), c = v3(), d = v3(), e = v3(), from = v3(), mid = v3(), to = v3(), pole = v3(), tip = v3(), rest = v3();
  const starAt = v3(), tint = new Color(TONE.light), goalTint = new Color();
  const champagne = new Color(1, .74, .4), amber = new Color(1, .43, .05), mint = new Color(TONE.mint);
  const PATHS = [v3(), v3()];
  let last: Mood = 'idle', clock = 9, started = false, glide = 0, yaw = -.98, turn = .9, travelStar = 1, voice = 0, spinRate = .16, dragX = 0, dragZ = 0, cycle = 0, release = 0;

  const write = (i: number, m: Matrix4) => {
    const s = m.elements, o = i * 12;
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) bones[o + r * 4 + k] = s[k * 4 + r];
  };
  const read = (i: number, p: Vector3, out: Vector3) => {
    const o = i * 12, { x, y, z } = p;
    return out.set(bones[o] * x + bones[o + 1] * y + bones[o + 2] * z + bones[o + 3], bones[o + 4] * x + bones[o + 5] * y + bones[o + 6] * z + bones[o + 7],
      bones[o + 8] * x + bones[o + 9] * y + bones[o + 10] * z + bones[o + 11]);
  };
  const euler = (out: Matrix4, y: number, x: number, z: number) => {
    out.makeRotationY(y); out.multiply(o4.makeRotationX(x)); return out.multiply(o4.makeRotationZ(z));
  };
  /** Bend about a pivot in torso rest space. */
  const hinge = (out: Matrix4, parent: Matrix4, at: Vector3, y: number, x: number, z: number) => {
    euler(n4, y, x, z);
    out.copy(parent).multiply(o4.makeTranslation(at.x, at.y, at.z));
    out.multiply(n4); return out.multiply(o4.makeTranslation(-at.x, -at.y, -at.z));
  };
  const set3 = (out: Matrix4, x: Vector3, y: Vector3, z: Vector3, at: Vector3) => out.makeBasis(x, y, z).setPosition(at);
  /** Two bones from `from` to `to`, bending toward `pole`. Both are written for geometry in straight rest space. */
  function limb(l1: number, l2: number, bone: number, arm: boolean) {
    a.subVectors(to, from);
    let l = a.length(); a.divideScalar(l);
    if (l > l1 + l2 - .003) { l = l1 + l2 - .003; to.copy(from).addScaledVector(a, l); }
    b.copy(pole).addScaledVector(a, -pole.dot(a)).normalize();
    const k = (l1 * l1 - l2 * l2 + l * l) / (2 * l), h = sqrt(max(0, l1 * l1 - k * k));
    mid.copy(from).addScaledVector(a, k).addScaledVector(b, h);
    d.crossVectors(b, a).normalize(); if (arm) d.negate();
    c.subVectors(from, mid).normalize(); e.crossVectors(d, c);
    write(bone, set3(m4, d, c, e, from));
    c.subVectors(mid, to).normalize(); e.crossVectors(d, c);
    set3(m4, d, c, e, mid).multiply(o4.makeTranslation(0, l1, 0));
    write(bone + 1, m4);
  }
  /** Where the star is on its way: 0 in the galaxy, 1 on the fingertip. */
  function path(p: number, out: Vector3) {
    const s = clamp((p - .2) / .8, 0, 1);
    helix(s, rest);
    const [i, j, w] = [rest.y > -UPPER - .12 ? ARM[0] : ARM[0] + 1, rest.y > -UPPER - .12 ? ARM[0] + 1 : WRIST[0],
      rest.y > -UPPER - .12 ? smoothstep(-rest.y, UPPER - .035, UPPER + .035) : smoothstep(-rest.y, UPPER + FORE - .022, UPPER + FORE + .012)];
    read(i, rest, PATHS[0]); read(j, rest, PATHS[1]);
    out.lerpVectors(PATHS[0], PATHS[1], w);
    if (p < .2) {
      const q = p / .2, r = .15 * smoothstep(q, 0, .6);
      read(DISC, rest.set(-cos(q * 2.4) * r, -sin(q * 2.4) * r, .01 + .05 * q), PATHS[0]);
      out.lerpVectors(PATHS[0], out, smoothstep(q, .25, 1));
    }
    return out.lerp(tip, smoothstep(s, .86, 1));
  }

  function update(f: Frame) {
    const live = !f.reduced, snap = !live || f.dt <= 0 || !started, dt = min(f.dt, .05), w = f.weight, t = live ? f.time : 2.2;
    started = true;
    if (f.mood !== last) { clock = 0; last = f.mood; }
    clock = live ? clock + dt : 9;
    const ease = (x: number, y: number, rate: number) => snap ? y : damp(x, y, rate, dt);
    root.visible = f.presence > .004;
    if (!root.visible) return;

    const speed = hypot(f.travel.x, f.travel.z), going = live ? smoothstep(speed, .04, .3) : 0;
    glide = ease(glide, going, going > glide ? 3.4 : 1.3);
    const work = 1 - glide, breath = sin(t * 1.15), slow = sin(t * .47 + .7);
    voice = ease(voice, live ? f.voice : .45 * w.speaking, 13);
    for (let i = 0; i < LENGTH; i++) {
      let sum = 0;
      for (const m of MOODS) sum += POSES[m][i] * w[m];
      pose[i] = ease(pose[i], lerp(sum, POSES.glide[i], glide), 4.2);
    }
    const heading = glide > .25 && speed > .08 ? Math.atan2(f.travel.x, max(.22, abs(f.travel.z)) * (f.travel.z < 0 ? -1 : 1)) * .86 : glide > .25 ? yaw : POSES[f.mood][30];
    yaw = ease(yaw, heading, 3.1);
    figure.makeRotationY(yaw).setPosition(.06 * work * cos(yaw * .5), 0, -.02 * work);
    dragX = ease(dragX, -f.travel.x * .16, 3); dragZ = ease(dragZ, -f.travel.z * .16, 3);
    (u.uDrag.value as Vector3).set(dragX, .12 * glide * min(1, speed), dragZ);

    const nod = live && f.mood === 'approved' ? sin(PI * clamp(clock / 1.2, 0, 1)) ** 2 : 0;
    const attend = w.listening + .7 * w.speaking + .8 * w['needs-you'] + .2 * w.idle, still = 1 - .75 * w['needs-you'];
    // Pelvis, chest, head.
    from.set(.004 * slow, pose[28] + .005 * breath * still + glide * .012 * sin(t * 1.9), pose[29]).applyMatrix4(figure);
    pelvis.copy(figure).setPosition(from);
    pelvis.multiply(o4.makeRotationX(.1 * work + .12 * glide));
    write(PELVIS, pelvis);
    hinge(chest, pelvis, a.set(0, WAIST, 0), pose[20] + .018 * slow * still, pose[21] - .1 * work + .014 * breath * still + .05 * nod, pose[22] + .012 * slow * still);
    write(CHEST, chest);
    const face = lerp(pose[23], yaw * .4, glide) + attend * f.look.yaw + .05 * sin(t * .31) * still;
    hinge(skull, chest, a.set(0, NECK, 0), face - yaw - pose[20], pose[24] + .02 * breath * still + .22 * nod + attend * f.look.pitch * .6 - .05 * voice, pose[25] + .025 * slow * still);
    write(SKULL, skull);
    // The disc hangs free inside the yoke and answers a moment after it.
    m4.copy(skull).multiply(o4.makeTranslation(HEAD.x, HEAD.y, HEAD.z));
    euler(n4, pose[26] + .13 * sin(t * .37) * still + w.thinking * .5 * sin(t * .7), pose[27] + .07 * sin(t * .53 + 1) * still, 0);
    m4.multiply(n4);
    write(DISC, m4);
    (u.uHeart.value as Vector3).setFromMatrixPosition(m4);

    // Arms and their hands.
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, o = i * 10, bone = ARM[i];
      from.set(s * SHOULDER.x, SHOULDER.y, SHOULDER.z).applyMatrix4(chest);
      to.set(pose[o], pose[o + 1], pose[o + 2]);
      to.y += (i ? .009 * sin(t * .8 + 2) : .008 * breath) * still + voice * (i ? .018 : .034);
      to.x += .008 * sin(t * .6 + i) * still - s * -.012 * voice;
      if (!i) { to.x += w.thinking * .016 * sin(t * 1.3); to.y += w.thinking * .012 * cos(t * 1.3) + .05 * nod; }
      to.applyMatrix4(figure);
      pole.set(s * .62, -1, -.3).applyMatrix4(figure);
      if (i && w.listening > .02) pole.lerp(a.set(1, -.55, .1).applyMatrix4(figure), w.listening);
      limb(UPPER, FORE, bone, true);
      a.set(pose[o + 3], pose[o + 4], pose[o + 5]).normalize().applyMatrix4(figure);
      b.set(pose[o + 6], pose[o + 7], pose[o + 8]).applyMatrix4(figure);
      b.addScaledVector(a, -a.dot(b)).normalize();
      c.copy(a).negate(); d.crossVectors(c, b);
      set3(hand, d, c, b, to);
      m4.copy(hand).multiply(o4.makeTranslation(0, UPPER + FORE, 0));
      write(WRIST[i], m4);
      // The palm is modelled at its own origin. The wrist and the helix stay in straight arm space.
      write(bone + 2, hand);
      const curl = pose[o + 9];
      for (let k = 0; k < 5; k++) {
        const g = FINGERS[k], thumb = k === 4, ripple = .05 * sin(t * .75 + k * .75 + i * 2) * still + voice * .1 * sin(t * 3 + k);
        const bend = thumb ? .16 + curl * .35 : curl * [.32, 1.15, 1.75, 2.05][k] + [.02, .06, .1, .12][k] + ripple;
        m4.copy(hand).multiply(o4.makeTranslation(s * g[0], g[1], 0));
        m4.multiply(o4.makeRotationZ(s * (thumb ? .72 - .3 * curl : [.06, .012, -.035, -.085][k])));
        if (thumb) m4.multiply(o4.makeRotationY(s * -.7));
        for (let j = 0; j < 3; j++) {
          m4.multiply(o4.makeRotationX(-bend * [.75, .95, .55][j]));
          write(bone + 3 + k * 3 + j, m4);
          m4.multiply(o4.makeTranslation(0, -g[2] * SPLIT[j], 0));
        }
        if (!i && !k) tip.setFromMatrixPosition(m4);
      }
    }

    // Legs: one long knee raised, one folded under. In transit both trail like a swimmer's.
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, sway = .02 * sin(t * 1.7 + i * 2.2) * glide;
      from.set(s * .066, -.012, 0).applyMatrix4(pelvis);
      if (i) to.set(lerp(.085, .055, glide), lerp(.056, .21, glide) + sway, lerp(-.335, -.33, glide));
      else to.set(lerp(-.1, -.05, glide), lerp(.072, .19, glide) - sway, lerp(.335, -.2, glide));
      to.y += .1 * sin(PI * glide);
      to.applyMatrix4(figure);
      pole.set(s * .12, i ? -.35 * work : .3 * work, 1).applyMatrix4(figure);
      limb(THIGH, SHIN, LEG[i], false);
      // Rear foot points away, top of the foot to the floor.
      a.set(0, i ? lerp(-.2, -.86, glide) : -.9 * glide, i ? lerp(-1, -.5, glide) : lerp(1, -.4, glide)).normalize().applyMatrix4(figure);
      b.set(0, i ? lerp(-1, .5, smoothstep(glide, .2, 1)) : 1, i ? .1 : 2 * glide).applyMatrix4(figure);
      b.addScaledVector(a, -a.dot(b)).normalize();
      d.crossVectors(b, a);
      write(LEG[i] + 2, set3(m4, d, b, a, to));
    }

    // The star. At rest it stays on the fingertip. Every so often it goes home and winds back down.
    cycle = live && f.mood === 'idle' && glide < .1 ? (cycle + dt) % 17 : 0;
    const trip = cycle < 8 ? 1 : cycle < 10.4 ? 1 - smoothstep(cycle, 8, 10.4) : smoothstep(cycle, 11.2, 15.8);
    const thought = live ? .56 + .42 * cos(clock * .95) : .55;
    const goal = trip * (1 - w.thinking) + thought * w.thinking;
    travelStar = ease(travelStar, lerp(goal, 0, w.unbound), f.mood === 'idle' || f.mood === 'thinking' ? 7 : 3);
    path(travelStar, e);
    if (travelStar > .97) e.y += .013 + .003 * sin(t * 1.3) * still;
    release = f.mood === 'approved' ? (live ? smoothstep(clock, .45, 2.1) : 1) : ease(release, 0, 5);
    if (release > .001) {
      // Released, it climbs in one arc and takes its place at the centre.
      a.copy(u.uHeart.value as Vector3); b.lerpVectors(e, a, .4); b.y += .24; b.y = min(b.y, 1.62);
      const q = release, r = 1 - q;
      e.multiplyScalar(r * r).addScaledVector(b, 2 * r * q).addScaledVector(a, q * q);
    }
    if (snap) starAt.copy(e); else starAt.lerp(e, 1 - exp(-20 * dt));
    (u.uStar.value as Vector3).copy(starAt);
    goalTint.copy(champagne).lerp(amber, w['needs-you']).lerp(mint, w.approved);
    if (snap) tint.copy(goalTint); else tint.lerp(goalTint, 1 - exp(-7 * dt));
    (u.uTint.value as Color).copy(tint);
    const beat = w['needs-you'] * (.5 + .5 * sin(t * 2));
    starSize.value = (.115 + .075 * w['needs-you'] + .05 * w.approved + .012 * beat + .02 * voice + .02 * f.night) * lerp(.5, 1, smoothstep(travelStar + release, .05, .3)) * (1 - .5 * w.unbound);
    u.uStarLevel.value = smoothstep(f.presence, .02, .2) * (1 + .3 * beat) * (1 - .6 * w.unbound);
    u.uTrail.value = clamp((travelStar - .2) / .8, 0, 1) * 1.02;

    u.uPlumb.value = smoothstep(travelStar, .25, .55) * (1 - smoothstep(release, .0, .4));

    // The spiral turns faster in thought, and almost stops to listen.
    spinRate = ease(spinRate, live ? .17 + .75 * w.thinking - .1 * w.listening - .13 * w['needs-you'] + .25 * voice - .1 * w.unbound + .5 * nod : 0, 3);
    turn += dt * spinRate;
    const open = smoothstep(f.presence, .08, .62);
    u.uTurn.value = turn; u.uWind.value = pose[31]; u.uOpen.value = open * (1 - .34 * w.unbound) * (1 + .06 * w.listening + .035 * voice);
    u.uShow.value = smoothstep(f.presence, .12, 1); u.uTime.value = t; u.uNight.value = f.night; u.uVoice.value = voice;
    u.uFlow.value = 0; u.uAmber.value = w['needs-you']; u.uMint.value = w.approved; u.uThink.value = w.thinking; u.uAway.value = w.unbound; u.uFloat.value = glide;
    u.uDim.value = 1 - .42 * w.unbound - .16 * w['needs-you'];
  }
  return { root, update };
}
