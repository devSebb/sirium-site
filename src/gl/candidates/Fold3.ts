import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  Sphere,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Frame, type Mood } from './kit';

/**
 * Menagerie: two hundred small folded papers that are one familiar.
 *
 * Every facet you see is one sheet: four corners and one crease. In flight a sheet is a paper bird
 * and the crease is its spine. For each state the flock bursts, wheels round a lantern and snaps
 * into a different animal whose body is the verb:
 *
 *   owl      on watch              hare     all ears
 *   dragon   chasing a thought     lion     a mane that is the voice
 *   cat      offering, amber      phoenix  approved, wings thrown up
 *   packet   sealed and asleep
 *
 * The eyes, the lantern heart and the red-gold seal never change, so it is always the same person.
 */

const { PI, sin, cos, abs, min, max, sqrt, floor, sign, pow, exp } = Math;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Arrives late, overshoots, settles: a sheet snapping flat. */
const snapEase = (x: number) => {
  const t = clamp(x) - 1;
  return 1 + 2.5 * t * t * t + 1.5 * t * t;
};
const hash = (n: number) => {
  const s = sin(n * 127.1 + 11.7) * 43758.5453;
  return s - floor(s);
};

/** Sheets in the flock, and how many of them never join the body. */
const COUNT = 216;
const FREE = 9;
const SIGNALS = 16;

type V = readonly [number, number, number];

// ── Paper colours. Deeper ink and one saturated red on top of Sirium's own tones. ───────────────
const WASHI = 0;
const CREAM = 1;
const INDIGO = 2;
const RED = 3;
const GOLD = 4;
const NIGHT = 5;
const AMBER = 6;
const SHEETS = [TONE.ceramic, TONE.travertine, 0x25283d, 0xbf3922, TONE.gilt, TONE.ink, TONE.amber].map((c) => new Color(c));

// ── Brush marks, one tile each in the atlas. ────────────────────────────────────────────────────
const PLAIN = 0;
const FEATHER = 1;
const ARCH = 2;
const DOTS = 3;
const WAVES = 4;
const TIPPED = 5;
const STRIPES = 6;
const EYE = 7;
const LETTER = 8;
const FLAME = 9;
const GRID = 4;

interface Paint {
  c: number;
  t?: number;
  /** Weight of the inked edge. */
  e?: number;
  /** How much lantern light comes through. */
  g?: number;
}

interface Slot {
  p: number[];
  bone: number;
  paint: Paint;
  kite: boolean;
  signal: number;
  push: V;
}

interface Bone {
  parent: number;
  pivot: V;
}

interface Eyes {
  bone: number;
  at: V;
  /** Turned out and tipped back, to sit on the face. */
  yaw: number;
  pitch: number;
  size: number;
}

interface Look {
  open: number;
  smile: number;
  slant: number;
  round: number;
  pupil: number;
}

/** What a pose may read, and the joint values it writes. */
interface Live {
  t: number;
  yaw: number;
  pitch: number;
  voice: number;
  beat: number;
  speed: number;
  still: number;
  /** Seconds since this animal began to form. */
  age: number;
  /** Seven numbers a joint: rotation xyz, offset xyz, scale. */
  joint: Float32Array;
  signal: Float32Array;
}

interface Form {
  rest: Float32Array;
  bone: Uint8Array;
  colour: Float32Array;
  data: Float32Array;
  kite: Uint8Array;
  signal: Uint8Array;
  push: Float32Array;
  order: Float32Array;
  bones: Bone[];
  used: number;
  eyes: Eyes;
  look: Look;
  seal: { bone: number; at: V; yaw: number; pitch: number; size: number };
  heart: V;
  heartSize: number;
  free: boolean;
  pose(live: Live): void;
}

const rot = (l: Live, b: number, x: number, y: number, z: number) => {
  l.joint[b * 7] = x;
  l.joint[b * 7 + 1] = y;
  l.joint[b * 7 + 2] = z;
};
const off = (l: Live, b: number, x: number, y: number, z: number, s = 1) => {
  l.joint[b * 7 + 3] = x;
  l.joint[b * 7 + 4] = y;
  l.joint[b * 7 + 5] = z;
  l.joint[b * 7 + 6] = s;
};

// ── The folding table: sheets are laid here, one animal at a time. ──────────────────────────────

interface Ring {
  y: number;
  z?: number;
  x: number;
  /** Depth in front and behind. */
  f: number;
  b?: number;
}

const va = new Vector3();
const vb = new Vector3();
const vn = new Vector3();

class Table {
  readonly slots: Slot[] = [];
  readonly bones: Bone[] = [{ parent: -1, pivot: [0, 0, 0] }];
  /** The bone on the other side, for mirrored sheets. */
  private readonly twin = new Map<number, number>();
  signal = 0;
  /** Pieces on this hinge should be seated before the gesture begins. */
  offer = -1;
  push: V = [0, 0, 0];
  /** The middle of the part being folded. */
  core: V | null = null;

  joint(pivot: V, parent = 0): number {
    this.bones.push({ parent, pivot });
    return this.bones.length - 1;
  }
  /** A left and right pair. Returns the +X one. */
  joints(pivot: V, parent = 0): number {
    const other = this.twin.get(parent) ?? parent;
    const a = this.joint(pivot, parent);
    const b = this.joint([-pivot[0], pivot[1], pivot[2]], other);
    this.twin.set(a, b);
    return a;
  }

  private lay(p: number[], bone: number, paint: Paint, kite: boolean, both: boolean) {
    this.slots.push({ p, bone, paint, kite, signal: this.signal, push: this.push });
    if (!both) return;
    // Swapping the two side corners keeps the mirrored sheet facing out.
    const m = (i: number) => [-p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
    this.slots.push({
      p: [...m(0), ...m(3), ...m(2), ...m(1)],
      bone: this.twin.get(bone) ?? bone,
      paint,
      kite,
      signal: this.signal,
      push: [-this.push[0], this.push[1], this.push[2]],
    });
  }

  /** A flat or bent four-cornered sheet, creased from the first corner to the third. */
  quad(bone: number, a: V, b: V, c: V, d: V, paint: Paint, both = false) {
    let turned = false;
    if (this.core) {
      // Show the printed side to the outside.
      va.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      vb.set(d[0] - b[0], d[1] - b[1], d[2] - b[2]);
      vn.crossVectors(va, vb);
      const o = this.core;
      turned = vn.x * ((a[0] + c[0]) / 2 - o[0]) + vn.y * ((a[1] + c[1]) / 2 - o[1]) + vn.z * ((a[2] + c[2]) / 2 - o[2]) < 0;
    }
    if (turned) this.lay([...a, ...d, ...c, ...b], bone, paint, false, both);
    else this.lay([...a, ...b, ...c, ...d], bone, paint, false, both);
  }

  /** A pleated ribbon along a path in the plane that faces you. */
  strip(bone: number, path: V[], wide: number, thin: number, paint: (i: number) => Paint, both = false) {
    const side = (i: number): [V, V] => {
      const [a, b] = [path[max(0, i - 1)], path[min(path.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const k = (mix(wide, thin, i / (path.length - 1)) * 0.5) / l;
      const [x, y, z] = path[i];
      const pleat = i % 2 ? 0.02 : -0.02;
      return [[x + (b[1] - a[1]) * k, y - (b[0] - a[0]) * k, z + pleat], [x - (b[1] - a[1]) * k, y + (b[0] - a[0]) * k, z + pleat]];
    };
    for (let i = 0; i < path.length - 1; i++) {
      const [r0, l0] = side(i);
      const [r1, l1] = side(i + 1);
      const keep = this.core;
      this.core = [r0[0], r0[1], r0[2] - 9];
      this.quad(bone, l0, r0, r1, l1, paint(i), both);
      this.core = keep;
    }
  }

  /** A kite: base to tip along the crease, folded down each side of it. */
  kite(bone: number, base: V, tip: V, width: number, out: V, paint: Paint, { fold = 0.25, belly = 0.4, both = false } = {}) {
    va.set(tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]);
    vn.set(...out).normalize();
    vb.crossVectors(va, vn).normalize();
    vn.crossVectors(vb, va).normalize();
    const drop = -fold * width * 0.5;
    const mid = (s: number): number[] => [
      base[0] + va.x * belly + vb.x * s * width * 0.5 + vn.x * drop,
      base[1] + va.y * belly + vb.y * s * width * 0.5 + vn.y * drop,
      base[2] + va.z * belly + vb.z * s * width * 0.5 + vn.z * drop,
    ];
    this.lay([...tip, ...mid(-1), ...base, ...mid(1)], bone, paint, true, both);
  }

  /** A faceted body from a stack of rings. Returns a way to find a point on it. */
  loft(bone: number, rings: Ring[], n: number, square: number, paint: (row: number, turn: number) => Paint | null) {
    this.core = null;
    const at = (r: Ring, turn: number): V => {
      const s = sin(turn);
      const c = cos(turn);
      const e = 2 / square;
      return [r.x * sign(s) * pow(abs(s), e), r.y, (r.z ?? 0) + (c > 0 ? r.f : (r.b ?? r.f)) * sign(c) * pow(abs(c), e)];
    };
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < n; j++) {
        const t0 = ((j - 0.5) / n) * 2 * PI;
        const t1 = ((j + 0.5) / n) * 2 * PI;
        const mid = (j / n) * 2 * PI;
        const p = paint(i, mid > PI ? mid - 2 * PI : mid);
        if (!p) continue;
        const [a, b, c, d] = [at(rings[i], t0), at(rings[i], t1), at(rings[i + 1], t1), at(rings[i + 1], t0)];
        // Mountain and valley alternate, mirrored about the middle.
        const lean = (i + (j > n / 2 ? n - j : j) + (j > n / 2 ? 1 : 0)) % 2 === 0;
        if (lean) this.quad(bone, a, b, c, d, p);
        else this.quad(bone, b, c, d, a, p);
      }
    }
    return (y: number, turn: number, lift = 0): V => {
      let i = 0;
      while (i < rings.length - 2 && rings[i + 1].y < y) i++;
      const [r0, r1] = [rings[i], rings[i + 1]];
      const k = clamp((y - r0.y) / (r1.y - r0.y), -0.4, 1.4);
      const m = (a: number, b: number) => max(0.01, mix(a, b, k)) + lift;
      return at({ y, z: mix(r0.z ?? 0, r1.z ?? 0, k), x: m(r0.x, r1.x), f: m(r0.f, r1.f), b: m(r0.b ?? r0.f, r1.b ?? r1.f) }, turn);
    };
  }

  /** A row of overlapping sheets hanging on a body. */
  scales(
    bone: number,
    skin: (y: number, turn: number, lift?: number) => V,
    { y, n, from, to, long, wide, lift = 0.05, fold = 0.3, belly = 0.5 }: { y: number; n: number; from: number; to: number; long: number; wide: number; lift?: number; fold?: number; belly?: number },
    paint: (i: number) => Paint,
  ) {
    for (let i = 0; i < n; i++) {
      const turn = n === 1 ? (from + to) / 2 : mix(from, to, i / (n - 1));
      this.kite(bone, skin(y, turn, 0.008), skin(y - long, turn, lift), wide, [sin(turn), 0.15, cos(turn)], paint(i), { fold, belly });
    }
  }

  bake(rest: Omit<Form, 'rest' | 'bone' | 'colour' | 'data' | 'kite' | 'signal' | 'push' | 'order' | 'bones' | 'used'>): Form {
    const used = this.slots.length;
    const room = COUNT - FREE;
    if (used > room) console.warn('Menagerie: too many sheets', used);
    const f: Form = {
      ...rest,
      rest: new Float32Array(COUNT * 12),
      bone: new Uint8Array(COUNT),
      colour: new Float32Array(COUNT * 3),
      data: new Float32Array(COUNT * 3),
      kite: new Uint8Array(COUNT),
      signal: new Uint8Array(COUNT),
      push: new Float32Array(COUNT * 3),
      order: new Float32Array(COUNT),
      bones: this.bones,
      used,
    };
    // Match nearby sheets across bodies. A short reply can change a brow to
    // an ear without pulling a foot all the way through the face.
    const sorted = Array.from({ length: COUNT }, (_, index) => {
      const slot = this.slots[index >= used ? (index * 7) % used : index];
      const p = slot.p;
      const band = floor((p[1] + p[4] + p[7] + p[10]) * 1.75);
      return { slot, spare: index >= used, key: index >= room ? 100 : band * 8 + p[0] + p[3] + p[6] + p[9] };
    }).sort((a, b) => a.key - b.key);
    for (let i = 0; i < COUNT; i++) {
      // Sheets the animal does not need lie doubled behind ones it does.
      const { spare, slot: s } = sorted[i];
      const mid = [0, 1, 2].map((k) => (s.p[k] + s.p[3 + k] + s.p[6 + k] + s.p[9 + k]) / 4);
      va.set(s.p[6] - s.p[0], s.p[7] - s.p[1], s.p[8] - s.p[2]);
      vb.set(s.p[9] - s.p[3], s.p[10] - s.p[4], s.p[11] - s.p[5]);
      vn.crossVectors(va, vb).normalize().multiplyScalar(-0.006);
      const shift = [vn.x, vn.y, vn.z];
      for (let c = 0; c < 12; c++) f.rest[i * 12 + c] = spare ? mix(mid[c % 3], s.p[c], 0.86) + shift[c % 3] : s.p[c];
      f.bone[i] = s.bone;
      f.kite[i] = s.kite ? 1 : 0;
      f.signal[i] = s.signal;
      f.push.set(s.push, i * 3);
      SHEETS[s.paint.c].toArray(f.colour, i * 3);
      f.data.set([s.paint.t ?? PLAIN, s.paint.e ?? 1, s.paint.g ?? 1], i * 3);
      f.order[i] = s.bone === this.offer ? 0.85 : clamp(mid[1] / 1.6 + (hash(i) - 0.5) * 0.3);
    }
    return f;
  }
}

/** A mitten of five sheets, palm to the front, with pads. */
function mitten(T: Table, bone: number, [x, y, z]: V, s: number, back: Paint) {
  const at = (a: number, b: number, c: number): V => [x + a * s, y + b * s, z + c * s];
  T.core = at(0, 0.13, 0);
  T.quad(bone, at(-0.075, 0, 0.05), at(0.075, 0, 0.05), at(0.115, 0.15, 0.075), at(-0.115, 0.15, 0.075), w(PLAIN, 1));
  T.quad(bone, at(-0.115, 0.15, 0.075), at(0.115, 0.15, 0.075), at(0.065, 0.26, 0.04), at(-0.065, 0.26, 0.04), w(PLAIN, 1));
  T.quad(bone, at(0.075, 0, 0.05), at(0.07, 0, -0.06), at(0.105, 0.18, -0.06), at(0.115, 0.15, 0.075), back);
  T.quad(bone, at(-0.07, 0, -0.06), at(-0.075, 0, 0.05), at(-0.115, 0.15, 0.075), at(-0.105, 0.18, -0.06), back);
  T.quad(bone, at(0.105, 0.18, -0.06), at(-0.105, 0.18, -0.06), at(-0.065, 0.26, 0.04), at(0.065, 0.26, 0.04), back);
  T.kite(bone, at(0, 0.025, 0.072), at(0, 0.115, 0.095), 0.1 * s, [0, 0, 1], red(PLAIN, 0.4), { belly: 0.6, fold: 0.1 });
  for (const k of [-1, 0, 1]) T.kite(bone, at(k * 0.06, 0.135 + (k ? 0 : 0.02), 0.092), at(k * 0.066, 0.195 + (k ? 0 : 0.02), 0.08), 0.05 * s, [0, 0, 1], red(PLAIN, 0.4), { belly: 0.5, fold: 0.1 });
}

const w = (t = PLAIN, e = 0.5, g = 1): Paint => ({ c: WASHI, t, e, g });
const ink = (t = PLAIN, e = 0.5): Paint => ({ c: INDIGO, t, e, g: 0.3 });
const red = (t = PLAIN, e = 0.6): Paint => ({ c: RED, t, e, g: 0.7 });
const gold = (t = PLAIN, e = 0.6): Paint => ({ c: GOLD, t, e, g: 0.6 });

// ── The animals ─────────────────────────────────────────────────────────────────────────────────

/** At rest: an owl on watch. Broad, calm, all brow. */
function owl(): Form {
  const T = new Table();
  const head = T.joint([0, 1.08, 0]);
  const wing = T.joints([0.33, 1.0, 0]);
  const body: Ring[] = [
    { y: 0.1, x: 0.17, f: 0.15 },
    { y: 0.34, x: 0.33, f: 0.29 },
    { y: 0.68, x: 0.4, f: 0.34 },
    { y: 0.98, x: 0.35, f: 0.29 },
    { y: 1.12, x: 0.26, f: 0.22 },
  ];
  const skin = T.loft(0, body, 10, 2.2, (_, a) => (abs(a) < 1.1 ? null : ink(PLAIN, 0.4)));
  for (const [y, n, spread, long, wide] of [
    [1.12, 4, 0.8, 0.3, 0.2],
    [0.93, 5, 0.98, 0.31, 0.21],
    [0.73, 4, 0.8, 0.31, 0.24],
    [0.53, 5, 0.98, 0.3, 0.21],
    [0.33, 4, 0.72, 0.26, 0.17],
  ]) {
    T.signal++;
    T.push = [0, 0.03, 0.09];
    T.scales(0, skin, { y, n, from: -spread, to: spread, long, wide, lift: 0.045 }, () => w(y === 0.93 ? ARCH : FEATHER, 0.8));
  }

  // Folded wings: long primaries over short coverts.
  T.signal = 6;
  T.push = [0.05, 0, 0.02];
  for (let i = 0; i < 5; i++)
    T.kite(wing, [0.37, 0.98 - i * 0.05, 0.13 - i * 0.075], [0.45 - i * 0.03, 0.2 + i * 0.03, 0.12 - i * 0.11], 0.2, [1, 0, 0.35 - i * 0.2], ink(TIPPED, 1), { both: true, belly: 0.55 });
  T.signal = 0;
  for (let i = 0; i < 3; i++)
    T.kite(wing, [0.27, 1.12, 0.13 - i * 0.11], [0.475, 0.6, 0.16 - i * 0.13], 0.2, [1, 0.2, 0.3 - i * 0.25], red(FEATHER, 1), { both: true, belly: 0.5 });

  const skull: Ring[] = [
    { y: 1.04, x: 0.25, f: 0.2, b: 0.24 },
    { y: 1.18, x: 0.4, f: 0.29, b: 0.32 },
    { y: 1.4, x: 0.42, f: 0.31, b: 0.34 },
    { y: 1.57, x: 0.29, f: 0.22, b: 0.24 },
    { y: 1.64, x: 0.012, f: 0.012 },
  ];
  T.loft(head, skull, 10, 2.5, (r, a) => (abs(a) < 0.9 ? (r === 3 ? ink() : w(PLAIN, 0.3)) : ink(r === 1 ? ARCH : PLAIN, 0.4)));
  // The two facial discs, each a rosette of sheets round an eye.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 2 * PI + 0.3;
    const [cx, cy] = [0.172, 1.33];
    const r = 0.225;
    const dip = 0.02 + 0.07 * max(0, cos(a));
    T.kite(head, [cx + cos(a) * 0.07, cy + sin(a) * 0.07, 0.345 - 0.02 * max(0, cos(a))], [cx + cos(a) * r, cy + sin(a) * r, 0.35 - dip], 0.17, [0.18, 0, 1], w(FEATHER, 0.8), { both: true, belly: 0.62, fold: 0.2 });
  }
  // Brows that become horns.
  T.kite(head, [0.015, 1.47, 0.35], [0.43, 1.79, 0.1], 0.19, [0.2, 0.3, 1], ink(TIPPED, 1), { both: true, belly: 0.55, fold: 0.5 });
  T.kite(head, [0.02, 1.475, 0.405], [0.39, 1.53, 0.29], 0.09, [0.2, 0.5, 1], red(PLAIN, 1), { both: true, belly: 0.5, fold: 0.6 });
  T.kite(head, [0, 1.35, 0.41], [0, 1.12, 0.46], 0.11, [0, 0.1, 1], gold(PLAIN, 1), { belly: 0.35, fold: 0.9 });

  for (const x of [0.07, 0.15, 0.23]) T.kite(0, [0.15, 0.13, 0.08], [x, 0.012, 0.31 - abs(x - 0.15) * 0.4], 0.075, [0, 1, 0.3], gold(PLAIN, 1), { both: true, fold: 0.8 });
  for (const x of [-0.13, 0, 0.13]) T.kite(0, [x * 0.5, 0.45, -0.26], [x, 0.05, -0.36], 0.18, [0, 0.2, -1], ink(TIPPED, 1));
  return T.bake({
    eyes: { bone: head, at: [0.172, 1.325, 0.372], yaw: 0.16, pitch: 0, size: 0.232 },
    look: { open: 1, smile: 0, slant: -0.04, round: 1, pupil: 1.4 },
    seal: { bone: head, at: [0, 1.493, 0.404], yaw: 0, pitch: -0.26, size: 1 },
    heart: [0, 0.72, 0],
    heartSize: 1,
    free: true,
    pose(l) {
      const breath = sin(l.t * 1.5) * l.still;
      // An owl's head moves in quick, exact turns with long holds between.
      const tick = floor(l.t / 2.6);
      const k = smooth((l.t / 2.6 - tick) * 7);
      const tilt = (mix(hash(tick), hash(tick + 1), k) * 2 - 1) * l.still;
      rot(l, head, l.pitch * 0.7 + 0.02 * breath, l.yaw * 0.95 + tilt * 0.22, tilt * 0.16);
      off(l, head, 0, 0.008 * breath, 0);
      const spread = clamp(l.speed * 1.2) * 0.5 + 0.03 * breath;
      rot(l, wing, 0, 0, spread);
      rot(l, wing + 1, 0, 0, -spread);
      l.signal[6] = 0.12 * breath + spread;
      // Now and then a ruffle runs down its front.
      const r = (l.t % 5.2) - 3.9;
      for (let i = 0; i < 5; i++) l.signal[1 + i] = l.still * (0.06 * sin(l.t * 1.5 - i * 0.5) + 0.9 * smooth(1 - abs(r - i * 0.09) * 6));
    },
  });
}

/** Listening: a hare, up on its toes, and mostly ears. */
function hare(): Form {
  const T = new Table();
  const chest = T.joint([0, 0.1, 0]);
  const head = T.joint([0, 0.78, 0], chest);
  const ear = T.joints([0.12, 1.24, -0.02], head);
  const cup = T.joint([-0.18, 0.66, 0.06], chest);
  const rest = T.joint([0.18, 0.66, 0.06], chest);
  const body: Ring[] = [
    { y: 0.05, x: 0.27, f: 0.24 },
    { y: 0.22, x: 0.32, f: 0.28 },
    { y: 0.5, x: 0.26, f: 0.22 },
    { y: 0.8, x: 0.15, f: 0.13 },
  ];
  // A short indigo coat, open at the front.
  const skin = T.loft(chest, body, 8, 2.1, (r, a) => (abs(a) < 0.6 ? null : r === 0 ? w(WAVES, 0.6) : ink(r === 1 ? ARCH : PLAIN, 0.6)));
  for (const [y, n, spread, long, wide] of [
    [0.7, 3, 0.55, 0.3, 0.17],
    [0.5, 2, 0.32, 0.28, 0.2],
    [0.34, 3, 0.55, 0.27, 0.18],
  ])
    T.scales(chest, skin, { y, n, from: -spread, to: spread, long, wide, lift: 0.04 }, () => w(FEATHER, 0.8));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 2 * PI;
    T.kite(chest, [sin(a) * 0.08, 0.83, cos(a) * 0.08], [sin(a) * 0.31, 0.71, cos(a) * 0.29], 0.17, [sin(a) * 0.3, 1, cos(a) * 0.3], i % 2 ? red(PLAIN, 1) : gold(PLAIN, 1), { belly: 0.6, fold: 0.4 });
  }
  // A wedge of a head: narrow brow, full cheeks, split lip.
  const skull: Ring[] = [
    { y: 0.8, x: 0.16, f: 0.2, b: 0.13, z: 0.04 },
    { y: 0.92, x: 0.31, f: 0.29, b: 0.21, z: 0.03 },
    { y: 1.08, x: 0.31, f: 0.27, b: 0.27, z: 0.01 },
    { y: 1.24, x: 0.2, f: 0.19, b: 0.2, z: -0.01 },
    { y: 1.31, x: 0.012, f: 0.012, z: -0.02 },
  ];
  T.loft(head, skull, 10, 2.2, (r, a) => (abs(a) > 1.8 && r > 0 ? ink(PLAIN, 0.4) : r === 0 ? { c: CREAM, e: 0.4 } : w(PLAIN, 0.3)));
  T.core = [0, 1.05, 0.05];
  // Flared whisker folds and a pair of sweeping lapels over the hips.
  for (let i = 0; i < 3; i++) {
    T.kite(head, [0.174, 0.972, 0.253], [0.374 - i * 0.024, 0.996 - i * 0.071, 0.16],
      0.078, [0.6, 0, 1], i === 1 ? gold() : w(TIPPED), { both: true, fold: 0.55 });
    T.kite(chest, [0.14, 0.64, 0.155 - i * 0.065], [0.34 + i * 0.02, 0.155 + 0.055 * i, 0.195 - 0.19 * i],
      0.2, [1, 0.1, 0.8 - i * 0.5], i === 1 ? red(TIPPED) : ink(TIPPED), { both: true, belly: 0.64, fold: 0.67 });
  }
  T.kite(chest, [0.27, 0.74, 0.14], [0.028, 0.47, 0.324], 0.121, [0.2, 0.35, 1], red(TIPPED), { both: true, fold: 0.4 });
  T.quad(head, [0.002, 0.855, 0.343], [0.037, 0.858, 0.336], [0.043, 0.92, 0.345], [0.002, 0.92, 0.352], w(PLAIN, 1), true);
  T.kite(head, [0.0, 1.0, 0.345], [0.175, 0.895, 0.29], 0.135, [0.25, 0.1, 1], w(DOTS, 0.9), { both: true, belly: 0.55, fold: 0.55 });
  T.kite(head, [0, 1.045, 0.325], [0, 0.965, 0.385], 0.095, [0, 0.35, 1], red(PLAIN, 1), { belly: 0.3, fold: 0.6 });
  // Cheek tufts.
  T.kite(head, [0.22, 0.96, 0.2], [0.42, 0.86, 0.1], 0.15, [0.5, 0, 1], w(TIPPED, 1), { both: true, fold: 0.4 });
  T.core = [0.2, 1.5, -0.03];

  // Ear cups. Each station has a folded ink back, ceramic lip and a valley of red paper.
  // Bend in the plane of the fan, keeping every corner on the crease shared.
  for (const side of [1, -1]) {
    const b = side > 0 ? ear : ear + 1;
    const outer = side > 0;
    const sections = outer
      ? [[0.105, 1.21, 0.0, 0.055], [0.17, 1.415, -0.015, 0.108],
         [0.215, 1.62, -0.03, 0.105], [0.24, 1.745, -0.06, 0.066], [0.232, 1.822, -0.09, 0.004]]
      : [[0.105, 1.21, 0, 0.054], [0.173, 1.411, 0.015, 0.101],
         [0.264, 1.563, 0.044, 0.111], [0.394, 1.647, 0.1, 0.071], [0.465, 1.641, 0.146, 0.004]];
    const stations = sections.map(([x, y, z, r], i) => {
      const [x0, y0] = sections[max(0, i - 1)], [x1, y1] = sections[min(i + 1, sections.length - 1)];
      const a = Math.atan2(x1 - x0, y1 - y0);
      const at = (u: number, d: number): V => [side * (x + r * cos(a) * u), y - r * sin(a) * u, z + r * d];
      return [at(-1, 0.28), at(-0.68, 0.43), at(0, -0.04), at(0.68, 0.43), at(1, 0.28), at(0, -0.63)];
    });
    for (let i = 0; i < stations.length - 1; i++) {
      const a = stations[i], h = stations[i + 1];
      for (let j = 0; j < 6; j++) {
        const k = (j + 1) % 6;
        const liner = j === 1 || j === 2;
        const pigment = i === 3 ? gold() : j >= 4 ? ink(i === 1 ? ARCH : PLAIN) : liner ? red(PLAIN, 0.32) : w(PLAIN, 0.55);
        T.core = [a[2][0], a[2][1], a[2][2] - 0.022];
        T.quad(b, a[j], a[k], h[k], h[j], pigment);
      }
    }
    T.kite(b, [side * 0.1, 1.24, 0.04], outer ? [0.216, 1.68, 0.005] : [-0.335, 1.608, 0.099],
      0.06, [0, 0, 1], gold(FEATHER, 0.3), { fold: 0.45, belly: 0.61 });
  }

  // One paw cupped behind an ear, the other held still.
  T.core = [-0.35, 0.78, 0.03];
  T.quad(cup, [-0.13, 0.58, 0.12], [-0.15, 0.74, 0.1], [-0.4, 0.86, 0.09], [-0.46, 0.74, 0.1], ink(ARCH, 1));
  T.quad(cup, [-0.13, 0.58, 0.12], [-0.46, 0.74, 0.1], [-0.46, 0.76, -0.03], [-0.16, 0.6, -0.03], ink(PLAIN, 1));
  T.quad(cup, [-0.46, 0.74, 0.1], [-0.36, 0.8, 0.12], [-0.37, 0.96, 0.12], [-0.49, 0.95, 0.1], w(PLAIN, 1));
  mitten(T, cup, [-0.427, 0.921, 0.06], 0.87, w(PLAIN, 1));
  T.quad(cup, [-0.49, 0.95, 0.1], [-0.46, 0.74, 0.1], [-0.46, 0.76, -0.03], [-0.49, 0.95, 0.008], { c: CREAM });
  T.quad(cup, [-0.49, 0.95, 0.008], [-0.46, 0.76, -0.03], [-0.36, 0.76, -0.03], [-0.36, 0.95, 0.01], w());
  T.core = [0.15, 0.6, 0];
  T.quad(rest, [0.15, 0.74, 0.12], [0.14, 0.56, 0.14], [0.22, 0.42, 0.3], [0.32, 0.5, 0.26], ink(ARCH, 1));
  T.quad(rest, [0.32, 0.5, 0.26], [0.27, 0.72, -0.02], [0.17, 0.76, 0.02], [0.15, 0.74, 0.12], ink(PLAIN, 1));
  T.kite(rest, [0.28, 0.5, 0.24], [0.1, 0.42, 0.37], 0.14, [0.3, 0.7, 0.7], w(PLAIN, 1), { belly: 0.6, fold: 0.7 });
  T.kite(0, [0.2, 0.1, -0.04], [0.18, 0.02, 0.44], 0.18, [0.2, 1, 0], w(PLAIN, 1), { both: true, belly: 0.65, fold: 0.7 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 2 * PI;
    T.kite(chest, [0, 0.22, -0.27], [cos(a) * 0.12, 0.22 + sin(a) * 0.12, -0.4], 0.12, [cos(a) * 0.4, sin(a) * 0.4, -1], w(PLAIN, 1));
  }
  return T.bake({
    eyes: { bone: head, at: [0.165, 1.1, 0.262], yaw: 0.42, pitch: -0.1, size: 0.18 },
    look: { open: 1, smile: 0, slant: -0.08, round: 1, pupil: 1.35 },
    seal: { bone: head, at: [0, 1.205, 0.248], yaw: 0, pitch: -0.48, size: 0.88 },
    heart: [0, 0.4, 0],
    heartSize: 0.8,
    free: true,
    pose(l) {
      const s = l.still;
      const twitch = (n: number) => {
        const u = l.t * 0.8 + n * 0.37;
        const c = floor(u);
        return hash(c + n * 9) > 0.35 ? sin(min(1, (u - c) * 3.2) * PI * 2) * (1 - (u - c)) : 0;
      };
      // Leaning in, head cocked, the near ear bent down toward the voice.
      rot(l, chest, 0.07, l.yaw * 0.15, 0.05);
      rot(l, head, 0.02 + l.pitch * 0.7 - 0.04 * l.beat, l.yaw * 0.7, 0.085 + 0.03 * sin(l.t * 1.3) * s);
      off(l, head, 0.0, 0.01 * sin(l.t * 1.3) * s, 0.03);
      rot(l, ear, 0.04, -0.15 + l.yaw * 0.25, -0.12 + 0.09 * twitch(1) * s);
      rot(l, ear + 1, 0.20 + 0.09 * l.beat, 0.06 - l.yaw * 0.21, -0.02 + 0.08 * twitch(2) * s);
      rot(l, cup, 0, 0, 0.03 * sin(l.t * 2.1) * s);
      rot(l, rest, 0.05 * sin(l.t * 1.3) * s, 0, 0);
    },
  });
}

/** Thinking: a dragon chasing its own tail round the light, and round again. */
function dragon(): Form {
  const T = new Table();
  const SEG = 17;
  const [cy, R] = [0.86, 0.4];
  const head = T.joint([0, 1.3, 0.05]);
  const coil = T.joint([0, cy, 0]);
  const first = T.bones.length;
  for (let k = 0; k < SEG; k++) {
    const b = T.joint([0, 0, 0], coil);
    // One link, lying along +X with +Y away from the middle of the ring.
    const L = 0.119;
    // A folded spine closes the gap between overlapping scales at the outside bend.
    T.quad(b, [-L, 0.102, 0], [L, 0.102, 0], [L, -0.062, 0.034], [-L, -0.062, 0.034], ink());
    T.kite(b, [-0.115, 0.021, -0.067], [0.145, -0.017, -0.135], 0.22, [0, 0, -1],
      k % 2 ? ink(TIPPED) : { c: CREAM, t: STRIPES }, { fold: 0.45, belly: 0.57 });
    if (k === 0) {
      T.kite(b, [0.07, 0, 0], [-0.54, -0.01, 0.005], 0.285, [0, 0, 1], red(EYE), { fold: 0.64, belly: 0.62 });
      T.kite(b, [0.04, 0, 0.013], [-0.32, 0.246, -0.093], 0.133, [0, 0, 1], gold(), { fold: 0.68 });
    }
    T.kite(b, [-0.09, 0.1, 0.0], [0.13, 0.125, 0.06], 0.21, [0, 0.8, 1], ink(k % 2 ? ARCH : WAVES, 1), { belly: 0.55, fold: 0.3 });
    T.kite(b, [-0.09, 0.02, 0.1], [0.13, 0.0, 0.135], 0.2, [0, 0.05, 1], ink(TIPPED, 1), { belly: 0.55, fold: 0.3 });
    T.kite(b, [-0.09, -0.07, 0.07], [0.12, -0.09, 0.09], 0.15, [0, -0.7, 1], w(STRIPES, 1), { belly: 0.55, fold: 0.3 });
    T.quad(b, [L, 0.11, 0.0], [-L, 0.11, 0], [-L, 0, -0.1], [L, 0, -0.1], ink(PLAIN, 0.5));
    T.quad(b, [L, 0, -0.1], [-L, 0, -0.1], [-L, -0.09, 0], [L, -0.09, 0], w(PLAIN, 0.5));
    T.kite(b, [0.05, 0.09, 0], [-0.07, 0.23, 0], 0.12, [0, 0, 1], k % 2 ? red(FLAME, 1) : gold(PLAIN, 1), { belly: 0.45, fold: 0.1 });
    T.quad(b, [-L, -0.1, 0.03], [L, -0.1, 0.03], [L, -0.03, -0.09], [-L, -0.03, -0.09], w(PLAIN, 0.4));
  }
  // The head: a long wedge under a pair of gold horns.
  const skull: Ring[] = [
    { y: 1.2, x: 0.12, f: 0.12, b: 0.12, z: 0.1 },
    { y: 1.29, x: 0.21, f: 0.21, b: 0.18, z: 0.08 },
    { y: 1.44, x: 0.22, f: 0.17, b: 0.18, z: 0.06 },
    { y: 1.56, x: 0.012, f: 0.012, z: 0.02 },
  ];
  T.loft(head, skull, 8, 2.4, (r, a) => (abs(a) > 1.9 || (r === 2 && abs(a) > 0.5) ? ink(PLAIN, 0.6) : w(PLAIN, 0.5)));
  // Snout.
  T.core = [0, 1.32, 0.15];
  T.quad(head, [0, 1.42, 0.24], [0.0, 1.32, 0.42], [0.1, 1.29, 0.38], [0.11, 1.38, 0.22], w(PLAIN, 0.8), true);
  T.quad(head, [0.1, 1.29, 0.38], [0, 1.32, 0.42], [0, 1.23, 0.4], [0.1, 1.22, 0.34], w(DOTS, 0.8), true);
  T.kite(head, [0.04, 1.31, 0.4], [0.09, 1.33, 0.41], 0.05, [0, 0.3, 1], red(PLAIN, 1), { both: true });
  T.quad(head, [0.11, 1.38, 0.22], [0.1, 1.29, 0.38], [0.1, 1.22, 0.34], [0.153, 1.255, 0.174], { c: CREAM }, true);
  T.quad(head, [0, 1.23, 0.4], [0.1, 1.22, 0.34], [0.153, 1.255, 0.174], [0, 1.195, 0.162], w(), true);
  // Horns, brows, whiskers, cheek flames.
  T.kite(head, [0.08, 1.5, 0.05], [0.3, 1.8, -0.1], 0.1, [0.4, 0.2, 1], gold(STRIPES, 1), { both: true, belly: 0.25, fold: 0.7 });
  T.kite(head, [0.16, 1.62, 0.0], [0.38, 1.68, -0.04], 0.06, [0.2, 0.4, 1], gold(PLAIN, 1), { both: true, belly: 0.3, fold: 0.7 });
  T.kite(head, [0.02, 1.445, 0.26], [0.32, 1.53, 0.13], 0.1, [0.2, 0.4, 1], red(PLAIN, 1), { both: true, belly: 0.5, fold: 0.6 });
  T.signal = 2;
  T.push = [0.02, 0.05, 0];
  for (let i = 0; i < 4; i++) {
    const a = -0.75 + i * 0.42;
    T.kite(head, [0.16, 1.32, 0.04 - i * 0.02], [0.17 + cos(a) * 0.26, 1.33 + sin(a) * 0.26, -0.06], 0.12, [0.1, 0, 1], i % 2 ? ink(FLAME, 1) : red(FLAME, 1), { both: true, belly: 0.4, fold: 0.4 });
  }
  T.signal = 3;
  T.push = [0.03, 0.08, 0];
  T.kite(head, [0.09, 1.27, 0.38], [0.42, 1.2, 0.36], 0.035, [0, 0.4, 1], gold(PLAIN, 0.8), { both: true, belly: 0.3 });
  T.signal = 0;
  T.push = [0, 0, 0];
  return T.bake({
    eyes: { bone: head, at: [0.136, 1.391, 0.276], yaw: 0.4, pitch: -0.1, size: 0.16 },
    look: { open: 0.83, smile: 0, slant: 0.14, round: 0.92, pupil: 1.2 },
    seal: { bone: head, at: [0, 1.498, 0.224], yaw: 0, pitch: -0.55, size: 0.79 },
    heart: [0, 0.86, 0.02],
    heartSize: 1.25,
    free: true,
    pose(l) {
      // A wave travels from the neck to the tip. No link vanishes or changes neighbours.
      const phase = l.t * 3.1;
      rot(l, coil, 0.05, -0.54 + 0.115 * sin(l.t * 1.28) * l.still, 0);
      for (let k = 0; k < SEG; k++) {
        const u = k / (SEG - 1);
        const wave = sin(phase + u * 10.5) * l.still;
        const arc = u * (0.39 + u * (1.36 - 0.75 * u));
        const a = PI / 2 - 0.395 - (1 - arc) * (2 * PI - 1.46) + 0.14 * wave * (1 - u);
        const fat = mix(0.385, 1, smooth(u * 1.93)) * (1 - 0.12 * smooth((u - 0.75) * 4));
        const r = R + 0.024 * wave;
        const b = first + k;
        rot(l, b, 0, 0, a + PI / 2);
        off(l, b, cos(a) * r, cy + sin(a) * r, 0.052 * sin(a * 2 + 0.6) + 0.022 * wave, fat);
      }
      rot(l, head, 0.12 + l.pitch * 0.5 + 0.05 * sin(l.t * 2) * l.still, l.yaw * 0.7 + 0.12 * sin(l.t * 1.1) * l.still, -0.1 + 0.08 * sin(l.t * 1.7) * l.still);
      off(l, head, 0.02, 0.012 * sin(l.t * 3) * l.still, 0.03);
      l.signal[2] = sin(l.t * 5) * l.still;
      l.signal[3] = sin(l.t * 3.4 + 1) * l.still;
    },
  });
}

/** Speaking: a lion. The mane is the voice. */
function lion(): Form {
  const T = new Table();
  const head = T.joint([0, 0.98, 0]);
  const jaw = T.joint([0, 0.98, 0.16], head);
  const tail = T.joint([0.2, 0.15, -0.2]);
  const [cy, cz] = [1.12, 0.06];
  // Three rings of mane. Each sheet listens to one band of the voice.
  for (const [n, r0, r1, wide, z, turn, set] of [
    [16, 0.2, 0.545, 0.2, -0.1, 0, 0],
    [14, 0.2, 0.455, 0.185, -0.02, 0.5, 1],
    [12, 0.18, 0.36, 0.16, 0.07, 0, 2],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = ((i + turn) / n) * 2 * PI;
      const [s, c] = [sin(a), cos(a)];
      const band = min(i, n - i);
      T.signal = 4 + ((band + set * 2) % 8);
      T.push = [s * (0.085 - set * 0.015), c * (0.15 - set * 0.03), 0.05];
      const long = r1 * (set === 0 ? 0.92 + 0.08 * cos(a) : 1);
      const paint = set === 0 ? (i % 2 ? red(FLAME, 1) : ink(FLAME, 1)) : set === 1 ? (i % 2 ? gold(TIPPED, 1) : red(FEATHER, 1)) : w(TIPPED, 1);
      T.kite(head, [s * r0, cy + c * r0, cz + z], [s * long, cy + c * long, cz + z - 0.1 + set * 0.035], wide, [s * 0.25, c * 0.25, 1], paint, { belly: 0.55, fold: 0.45 });
    }
  }
  T.signal = 0;
  T.push = [0, 0, 0];
  const face: Ring[] = [
    { y: 0.96, x: 0.2, f: 0.22, b: 0.1, z: 0.08 },
    { y: 1.08, x: 0.27, f: 0.25, b: 0.1, z: 0.08 },
    { y: 1.24, x: 0.27, f: 0.22, b: 0.1, z: 0.08 },
    { y: 1.38, x: 0.14, f: 0.12, b: 0.1, z: 0.08 },
  ];
  T.loft(head, face, 8, 2.5, (_, a) => (abs(a) > 1.6 ? null : w(PLAIN, 0.4)));
  T.core = [0, 1.1, 0.1];
  // A broad flat nose, a full muzzle either side, round ears.
  T.quad(head, [0, 1.25, 0.345], [0.05, 1.25, 0.325], [0.085, 1.115, 0.42], [0, 1.125, 0.445], { c: CREAM, e: 0.7 }, true);
  T.quad(head, [0, 1.125, 0.447], [0.09, 1.12, 0.42], [0.045, 1.055, 0.46], [0, 1.04, 0.475], red(PLAIN, 1), true);
  T.quad(head, [0, 1.055, 0.46], [0.075, 1.1, 0.425], [0.2, 1.06, 0.31], [0.17, 0.975, 0.37], w(DOTS, 0.9), true);
  T.quad(head, [0, 1.055, 0.46], [0.17, 0.975, 0.37], [0.09, 0.945, 0.42], [0, 0.985, 0.455], w(PLAIN, 0.9), true);
  T.kite(head, [0.06, 1.285, 0.335], [0.26, 1.345, 0.22], 0.075, [0.2, 0.4, 1], ink(PLAIN, 1), { both: true, belly: 0.55, fold: 0.6 });
  T.kite(head, [0.16, 1.35, 0.16], [0.31, 1.55, 0.13], 0.2, [0.1, 0, 1], w(PLAIN, 1), { both: true, belly: 0.55, fold: 0.4 });
  T.kite(head, [0.19, 1.39, 0.18], [0.285, 1.515, 0.155], 0.11, [0.1, 0, 1], red(PLAIN, 0.6), { both: true, belly: 0.55, fold: 0.1 });
  // The jaw, and the dark behind it.
  T.quad(jaw, [0, 0.965, 0.42], [0.12, 0.97, 0.36], [0.085, 0.885, 0.35], [0, 0.875, 0.395], w(PLAIN, 1), true);
  T.quad(jaw, [0.12, 0.97, 0.36], [0.17, 0.98, 0.14], [0.11, 0.88, 0.14], [0.085, 0.885, 0.35], { c: CREAM, e: 0.8 }, true);
  T.quad(jaw, [0, 0.875, 0.395], [0.085, 0.885, 0.35], [0.11, 0.88, 0.14], [0, 0.87, 0.14], { c: CREAM, e: 0.7 }, true);
  for (const x of [-0.06, 0, 0.06]) T.kite(jaw, [x, 0.9, 0.385 - abs(x) * 0.4], [x * 1.5, 0.74 + abs(x) * 0.6, 0.36], 0.09, [x * 3, 0, 1], x ? gold(FLAME, 1) : red(FLAME, 1), { belly: 0.45 });
  T.quad(head, [-0.15, 0.88, 0.24], [0.15, 0.88, 0.24], [0.17, 1.03, 0.3], [-0.17, 1.03, 0.3], { c: NIGHT, e: 0, g: 0 });

  // Sitting very straight in a wave-patterned wrap.
  const body: Ring[] = [
    { y: 0.04, x: 0.32, f: 0.2, b: 0.3 },
    { y: 0.22, x: 0.36, f: 0.21, b: 0.33 },
    { y: 0.56, x: 0.26, f: 0.17, b: 0.23 },
    { y: 0.88, x: 0.17, f: 0.12, b: 0.14 },
  ];
  const skin = T.loft(0, body, 8, 2.2, (_, a) => (abs(a) < 0.7 ? w(PLAIN, 0.4) : ink(ARCH, 0.6)));
  for (const [y, n, spread] of [
    [0.76, 3, 0.7],
    [0.6, 4, 0.95],
    [0.44, 3, 0.55],
  ])
    T.scales(0, skin, { y, n, from: -spread, to: spread, long: 0.27, wide: 0.2, lift: 0.06 }, () => w(FEATHER, 0.8));
  T.core = [0.12, 0.3, 0.05];
  for (const x of [0.09]) {
    T.quad(0, [x - 0.05, 0.1, 0.24], [x + 0.08, 0.1, 0.23], [x + 0.11, 0.5, 0.15], [x - 0.05, 0.5, 0.17], w(PLAIN, 1), true);
    T.quad(0, [x + 0.08, 0.1, 0.23], [x + 0.09, 0.08, 0.1], [x + 0.13, 0.5, 0.02], [x + 0.11, 0.5, 0.15], { c: CREAM, e: 1 }, true);
    T.core = [0.1, -0.2, 0.0];
    T.quad(0, [x - 0.08, 0.02, 0.36], [x + 0.11, 0.02, 0.34], [x + 0.09, 0.12, 0.22], [x - 0.06, 0.12, 0.23], w(PLAIN, 1), true);
    for (const k of [-0.055, 0.005, 0.065]) T.kite(0, [x + 0.01 + k, 0.065, 0.31], [x + 0.012 + k * 1.15, 0.012, 0.395], 0.055, [0, 1, 0.5], gold(PLAIN, 1), { both: true, fold: 0.8 });
  }
  T.strip(tail, [[0.2, 0.1, -0.22], [0.36, 0.1, -0.24], [0.46, 0.22, -0.24], [0.46, 0.38, -0.24]], 0.07, 0.05, (i) => (i % 2 ? gold(PLAIN, 1) : w(PLAIN, 1)));
  for (const a of [-0.5, 0, 0.5]) T.kite(tail, [0.44, 0.39, -0.24], [0.46 + sin(a + 0.1) * 0.2, 0.4 + cos(a) * 0.2, -0.24], 0.1, [0, 0, 1], red(FLAME, 1));
  return T.bake({
    eyes: { bone: head, at: [0.16, 1.195, 0.329], yaw: 0.36, pitch: -0.05, size: 0.15 },
    look: { open: 0.95, smile: 0, slant: 0.08, round: 0.9, pupil: 1.1 },
    seal: { bone: head, at: [0, 1.334, 0.288], yaw: 0, pitch: -0.4, size: 0.88 },
    heart: [0, 1.06, 0.02],
    heartSize: 1,
    free: true,
    pose(l) {
      const v = pow(l.voice, 0.7);
      rot(l, head, l.pitch * 0.6 + 0.04 - 0.2 * v, l.yaw * 0.8 + 0.05 * sin(l.t * 1.2) * l.still, 0.05 * sin(l.t * 1.9) * l.still);
      off(l, head, 0, 0.015 * v, 0.02 * v, 1 + 0.03 * v);
      rot(l, jaw, 0.04 + 0.62 * v, 0, 0);
      off(l, jaw, 0, -0.02 * v, 0);
      rot(l, tail, 0, 0, 0.2 * sin(l.t * 2.6) * l.still);
      for (let i = 0; i < 8; i++) {
        const wave = 0.5 + 0.5 * sin(l.t * (7 + i * 1.7) - i * 1.1);
        l.signal[4 + i] = l.still * v * (0.25 + 1.25 * wave) - 0.1 * (1 - v) * l.still;
      }
    },
  });
}

/** Waiting on you: a cat, very politely, not going away. */
function cat(): Form {
  const T = new Table();
  const chest = T.joint([0, 0.1, 0]);
  const head = T.joint([0, 0.82, 0.02], chest);
  const slip = T.joint([0, 0.54, 0.334], chest);
  T.offer = slip;
  const tail = T.joint([-0.2, 0.12, -0.16]);
  const ear = T.joints([0.2, 1.32, 0], head);
  const body: Ring[] = [
    { y: 0.03, x: 0.32, f: 0.27, b: 0.3 },
    { y: 0.2, x: 0.36, f: 0.29, b: 0.32 },
    { y: 0.52, x: 0.27, f: 0.21, b: 0.22 },
    { y: 0.88, x: 0.16, f: 0.13, b: 0.14 },
  ];
  const skin = T.loft(chest, body, 10, 2.1, (r, a) => (r === 0 ? (abs(a) < 0.5 ? w(PLAIN, 0.4) : a > 0 ? ink(ARCH, 0.6) : red(WAVES, 0.6)) : a > 1.0 && a < 2.6 ? ink(PLAIN, 0.6) : a < -1.5 && r < 2 ? red(PLAIN, 0.6) : w(PLAIN, 0.4)));
  for (const [y, n, from, to] of [
    [0.74, 3, -0.75, 0.75],
    [0.57, 4, -1.0, 0.6],
    [0.41, 3, -0.8, 0.0],
  ])
    T.scales(chest, skin, { y, n, from, to, long: 0.25, wide: 0.19, lift: 0.035 }, () => w(FEATHER, 0.8));
  const skull: Ring[] = [
    { y: 0.8, x: 0.18, f: 0.17, b: 0.14, z: 0.04 },
    { y: 0.91, x: 0.32, f: 0.28, b: 0.22, z: 0.04 },
    { y: 1.1, x: 0.345, f: 0.27, b: 0.27, z: 0.03 },
    { y: 1.28, x: 0.27, f: 0.21, b: 0.22, z: 0.01 },
    { y: 1.36, x: 0.012, f: 0.012, z: -0.02 },
  ];
  T.loft(head, skull, 10, 2.4, (r, a) => (r >= 2 && a > 0.3 && a < 2.4 ? ink(PLAIN, 0.5) : r >= 2 && a < -0.9 ? red(PLAIN, 0.5) : w(PLAIN, 0.35)));
  // Ears, muzzle, whiskers.
  T.core = [0.3, 1.36, -0.2];
  T.quad(ear, [0.09, 1.31, 0.09], [0.31, 1.2, 0.07], [0.33, 1.42, 0.03], [0.31, 1.56, 0.0], ink(PLAIN, 1));
  T.kite(ear, [0.21, 1.28, 0.095], [0.295, 1.47, 0.045], 0.11, [0.2, 0.2, 1], red(PLAIN, 0.8), { belly: 0.3, fold: 0.1 });
  T.quad(ear, [0.31, 1.2, 0.07], [0.12, 1.3, -0.08], [0.31, 1.56, 0], [0.33, 1.42, 0.03], ink(PLAIN, 1));
  T.core = [-0.3, 1.36, -0.2];
  T.quad(ear + 1, [-0.31, 1.2, 0.07], [-0.09, 1.31, 0.09], [-0.31, 1.56, 0], [-0.33, 1.42, 0.03], w(PLAIN, 1));
  T.kite(ear + 1, [-0.21, 1.28, 0.095], [-0.295, 1.47, 0.045], 0.11, [-0.2, 0.2, 1], red(PLAIN, 0.8), { belly: 0.3, fold: 0.1 });
  T.quad(ear + 1, [-0.12, 1.3, -0.08], [-0.31, 1.2, 0.07], [-0.33, 1.42, 0.03], [-0.31, 1.56, 0], w(PLAIN, 1));
  T.kite(head, [0.0, 1.0, 0.33], [0.13, 0.9, 0.31], 0.1, [0.2, 0.1, 1], w(DOTS, 0.8), { both: true, fold: 0.5 });
  T.kite(head, [0, 1.035, 0.32], [0, 0.975, 0.36], 0.075, [0, 0.3, 1], red(PLAIN, 1), { belly: 0.3, fold: 0.5 });
  for (const y of [0.05, -0.02]) T.kite(head, [0.16, 0.97 + y * 0.4, 0.3], [0.46, 0.99 + y * 1.6, 0.2], 0.022, [0, 0.2, 1], ink(PLAIN, 0), { both: true, belly: 0.2 });
  // A red collar.
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * 2 * PI;
    T.kite(chest, [sin(a) * 0.14, 0.89, cos(a) * 0.12], [sin(a) * 0.28, 0.74, cos(a) * 0.25], 0.2, [sin(a) * 0.6, 0.8, cos(a) * 0.6], red(TIPPED, 1), { belly: 0.6 });
  }
  // One offering. Both paws turn the letter face out, then slide it under your nose.
  // Keep the folded cuffs and finger tabs on the same hinge as the paper.
  T.core = [0, 0.51, 0];
  T.quad(slip, [-0.264, 0.341, 0.344], [0.264, 0.341, 0.344], [0.264, 0.719, 0.344], [-0.264, 0.719, 0.344],
    { c: AMBER, t: LETTER, e: 1.25, g: 1.6 });
  T.kite(slip, [0.25, 0.71, 0.355], [0.162, 0.632, 0.354], 0.111, [0, 0, 1], gold(), { both: true, fold: 0.08 });
  T.core = [0.25, 0.49, 0.23];
  T.quad(chest, [0.137, 0.534, 0.079], [0.274, 0.379, 0.274], [0.344, 0.514, 0.29], [0.18, 0.733, 0.066], ink(ARCH), true);
  T.quad(chest, [0.18, 0.733, 0.066], [0.344, 0.514, 0.29], [0.365, 0.42, 0.14], [0.214, 0.626, -0.065], ink(), true);
  T.quad(chest, [0.365, 0.42, 0.14], [0.344, 0.514, 0.29], [0.274, 0.379, 0.274], [0.19, 0.463, 0.04], w(), true);
  T.quad(slip, [0.231, 0.412, 0.085], [0.322, 0.356, 0.153], [0.32, 0.405, 0.347], [0.242, 0.477, 0.32], { c: CREAM }, true);
  T.quad(slip, [0.322, 0.356, 0.153], [0.331, 0.498, 0.126], [0.35, 0.516, 0.342], [0.32, 0.405, 0.347], w(), true);
  T.quad(slip, [0.331, 0.498, 0.126], [0.231, 0.412, 0.085], [0.242, 0.477, 0.32], [0.35, 0.516, 0.342], w(), true);
  T.quad(slip, [0.241, 0.392, 0.204], [0.326, 0.42, 0.22], [0.35, 0.516, 0.342], [0.249, 0.526, 0.36], w(), true);
  T.quad(slip, [0.249, 0.526, 0.36], [0.35, 0.516, 0.342], [0.316, 0.409, 0.38], [0.238, 0.383, 0.38], w(), true);
  for (let i = 0; i < 3; i++) {
    const y = 0.418 + i * 0.042;
    T.kite(slip, [0.321, y - 0.008, 0.371], [0.178 + 0.024 * abs(i - 1), y + 0.024, 0.383], 0.071,
      [0, 0, 1], w(PLAIN, 0.6), { both: true, belly: 0.63, fold: 0.5 });
  }
  T.kite(chest, [0.2, 0.09, 0.05], [0.18, 0.015, 0.42], 0.18, [0, 1, 0], w(PLAIN, 1), { both: true, belly: 0.65, fold: 0.7 });
  // A curious hook, just clear of the cheek even when seen three quarters on.
  T.strip(tail, [[-0.2, 0.11, -0.19], [-0.37, 0.133, -0.18], [-0.46, 0.27, -0.17],
    [-0.436, 0.455, -0.138], [-0.52, 0.599, -0.126], [-0.54, 0.755, -0.084],
    [-0.485, 0.862, -0.057], [-0.393, 0.85, -0.07], [-0.372, 0.76, -0.063]],
    0.103, 0.065, (i) => (i >= 6 ? ink() : i % 2 ? red() : w()));
  T.kite(tail, [-0.39, 0.815, -0.042], [-0.38, 0.676, -0.044], 0.079, [0, 0, 1], gold(), { fold: 0.6 });
  return T.bake({
    eyes: { bone: head, at: [0.165, 1.09, 0.292], yaw: 0.34, pitch: -0.1, size: 0.19 },
    look: { open: 1, smile: 0, slant: -0.1, round: 0.95, pupil: 1.4 },
    seal: { bone: head, at: [0, 1.217, 0.279], yaw: 0, pitch: -0.34, size: 0.93 },
    heart: [0, 0.45, 0.02],
    heartSize: 0.9,
    free: true,
    pose(l) {
      const s = l.still;
      // Draw it in, glance down, bow and extend. Then hold the question.
      const offer = snapEase((l.age - 0.72) / 0.47);
      const gather = (1 - offer) * s;
      const bow = exp(-((l.age - 0.87) ** 2) * 37) * s;
      const breath = 0.01 * sin(l.t * 2.4) * s;
      rot(l, chest, 0.042 + 0.08 * bow, l.yaw * 0.16, -0.032);
      rot(l, head, l.pitch * 0.64 - 0.061 + 0.18 * gather, l.yaw * 0.72, -0.147 + 3 * breath);
      off(l, head, 0.018, -0.026 * bow, 0.024);
      rot(l, slip, -0.13 - 0.63 * gather + breath, 0, 0.12 + 0.086 * gather);
      off(l, slip, 0, 0.05 - 0.128 * gather + breath, 0.066 - 0.095 * gather);
      rot(l, tail, 0.09 * sin(l.t * 2.2) * s, 0, 0.045 * sin(l.t * 2) * s - 0.15 * gather);
      const flick = pow(max(0, sin(l.t * 1.7)), 24) * s;
      rot(l, ear, 0, 0, -0.3 * flick);
      rot(l, ear + 1, 0, 0, 0);
    },
  });
}

/** Approved: a phoenix with everything thrown up in the air. */
function phoenix(): Form {
  const T = new Table();
  const head = T.joint([0, 1.12, 0.05]);
  const wing = T.joints([0.1, 0.92, 0]);
  const hand = T.joints([0.28, 1.18, -0.02], wing);
  const tail = T.joint([0, 0.6, -0.05]);
  const curl = T.joints([0.12, 0.4, -0.08], tail);
  const body: Ring[] = [
    { y: 0.5, x: 0.05, f: 0.05, z: -0.04 },
    { y: 0.64, x: 0.156, f: 0.19, z: -0.044 },
    { y: 0.84, x: 0.201, f: 0.233, z: 0.02 },
    { y: 1.02, x: 0.133, f: 0.164, z: 0.057 },
    { y: 1.2, x: 0.089, f: 0.105, z: 0.081 },
  ];
  const skin = T.loft(0, body, 8, 2.1, (_, a) => (abs(a) < 0.5 ? null : red(PLAIN, 0.6)));
  for (const [y, n, spread] of [
    [1.15, 2, 0.4],
    [1.0, 3, 0.75],
    [0.85, 2, 0.4],
    [0.72, 3, 0.7],
  ])
    T.scales(0, skin, { y, n, from: -spread, to: spread, long: 0.22, wide: 0.15, lift: 0.03 }, () => w(FEATHER, 0.8));
  // Wings thrown straight up: an arm of gold, primaries raking off the end of it.
  T.signal = 1;
  const flight = (n: number, bone: number, a0: number, a1: number, root0: V, root1: V, long0: number, long1: number, wide: number, z: number, paint: (i: number) => Paint) => {
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : i / (n - 1);
      const a = mix(a0, a1, u);
      const [x, y] = [mix(root0[0], root1[0], u), mix(root0[1], root1[1], u)];
      const long = mix(long0, long1, pow(u, 0.8));
      const [c, s] = [cos(a), sin(a)];
      const reach = min(long, (0.585 - x) / max(0.05, c), (1.835 - y) / max(0.05, s));
      T.push = [0.02 * c, 0.02 * s, -0.09 * u];
      // Primaries sweep back, the little coverts cup toward us.
      const sweep = bone === hand ? -0.268 + 0.342 * u : z > -0.01 ? 0.115 - 0.1 * u : -0.07 - 0.23 * u;
      T.kite(bone, [x, y, z], [x + c * reach, y + s * reach, z + sweep], wide, [0.22, 0.15, 1], paint(i), { both: true, belly: 0.68, fold: 0.4 });
    }
  };
  flight(6, hand, 1.36, 0.42, [0.27, 1.16, 0], [0.24, 1.08, 0], 0.66, 0.4, 0.15, -0.07, (i) => (i % 2 ? red(EYE, 1) : ink(EYE, 1)));
  flight(5, wing, 0.36, -0.4, [0.2, 1.06, 0], [0.12, 0.88, 0], 0.42, 0.34, 0.14, -0.06, (i) => (i % 2 ? ink(EYE, 1) : red(EYE, 1)));
  flight(6, wing, 1.25, -0.2, [0.24, 1.14, 0], [0.12, 0.9, 0], 0.37, 0.25, 0.13, 0.0, () => w(TIPPED, 1));
  flight(4, wing, 1.2, 0.1, [0.17, 1.08, 0], [0.1, 0.92, 0], 0.22, 0.17, 0.11, 0.05, () => gold(FEATHER, 1));
  T.kite(wing, [0.09, 0.9, 0.06], [0.33, 1.3, 0.02], 0.12, [0.1, 0, 1], red(PLAIN, 1), { both: true, belly: 0.4, fold: 0.7 });
  // Secondary flight feathers on the back form a second fan in profile.
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    T.kite(wing, [0.103, 0.96, -0.025], [0.244 + 0.16 * u, 1.41 - 0.6 * u, -0.37 + 0.095 * u],
      0.185, [0.4, 0.2, -1], i % 2 ? ink(EYE) : gold(EYE), { both: true, belly: 0.68, fold: 0.48 });
  }
  // Streamers: three ribbons of sheets, the outer two curling away.
  T.signal = 2;
  const ribbon = (bone: number, path: V[], wide: number, both: boolean) => {
    T.push = [0, 0, 0.04];
    T.strip(bone, path, wide * 0.6, wide, (i) => (i % 2 ? gold(PLAIN, 1) : ink(PLAIN, 1)), both);
    const [a, b] = [path[path.length - 2], path[path.length - 1]];
    const k = 0.17 / Math.hypot(b[0] - a[0], b[1] - a[1]);
    const back = 0.25;
    T.kite(bone, [mix(b[0], a[0], back), mix(b[1], a[1], back), b[2] + 0.03], [b[0] + (b[0] - a[0]) * k, b[1] + (b[1] - a[1]) * k, b[2] + 0.02], wide * 1.7, [0, 0, 1], red(EYE, 1), { both, belly: 0.55, fold: 0.3 });
  };
  ribbon(tail, [[0, 0.6, -0.05], [0, 0.5, -0.08], [0, 0.39, -0.178], [0, 0.28, -0.298], [0, 0.19, -0.37]], 0.09, false);
  ribbon(curl, [[0.03, 0.6, -0.06], [0.09, 0.5, -0.09], [0.18, 0.41, -0.062], [0.29, 0.36, 0.011], [0.39, 0.38, 0.087], [0.45, 0.45, 0.132]], 0.08, true);
  ribbon(curl, [[0.02, 0.56, -0.08], [0.05, 0.45, -0.12], [0.1, 0.34, -0.165], [0.18, 0.25, -0.216], [0.27, 0.19, -0.238]], 0.08, true);
  T.signal = 0;
  const skull: Ring[] = [
    { y: 1.16, x: 0.09, f: 0.1, z: 0.05 },
    { y: 1.25, x: 0.155, f: 0.15, z: 0.05 },
    { y: 1.38, x: 0.15, f: 0.13, z: 0.04 },
    { y: 1.46, x: 0.012, f: 0.012, z: 0.02 },
  ];
  T.loft(head, skull, 8, 2.2, (r, a) => (abs(a) > 1.5 ? red(PLAIN, 0.5) : w(PLAIN, r === 1 ? 0.3 : 0.4)));
  T.kite(head, [0, 1.32, 0.17], [0, 1.22, 0.34], 0.1, [0, 0.6, 1], gold(PLAIN, 1), { belly: 0.3, fold: 0.9 });
  for (let i = 0; i < 3; i++) {
    const a = (i - 1) * 0.3;
    T.kite(head, [sin(a) * 0.04, 1.42, 0.05], [sin(a) * 0.36, 1.42 + cos(a) * (i === 1 ? 0.36 : 0.28), -0.06], 0.08, [0, 0.2, 1], i === 1 ? red(EYE, 1) : gold(EYE, 1), { belly: 0.72, fold: 0.4 });
  }
  return T.bake({
    eyes: { bone: head, at: [0.085, 1.325, 0.168], yaw: 0.42, pitch: -0.05, size: 0.125 },
    look: { open: 0.16, smile: 1, slant: 0, round: 0.8, pupil: 1 },
    seal: { bone: head, at: [0, 1.408, 0.163], yaw: 0, pitch: -0.43, size: 0.68 },
    heart: [0, 0.84, 0.03],
    heartSize: 0.8,
    free: true,
    pose(l) {
      const s = l.still;
      // Thrown up too far on the way in, then a slow proud beat.
      const fling = l.age < 3 ? exp(-max(0, l.age - 0.75) * 3.4) * sin(max(0, l.age - 0.75) * 11) * s : 0;
      const gather = (1 - smooth((l.age - 0.52) / 0.24)) * s;
      const beat = 0.07 * sin(l.t * 2.6) * s + 0.31 * fling - 0.24 * gather;
      const late = 0.1 * sin(l.t * 2.6 - 0.8) * s + 0.35 * fling;
      for (let side = 0; side < 2; side++) {
        const d = side ? -1 : 1;
        rot(l, wing + side, -0.04 + beat * 0.55, -0.13 * d, (-0.03 + beat * 0.6) * d);
        rot(l, hand + side, 0.11 * sin(l.t * 2.6 - 1.2) * s, -0.095 * d, late * 0.7 * d);
        rot(l, curl + side, 0, 0, 0.09 * sin(l.t * 2.6 - 1.2) * s * d);
      }
      rot(l, head, -0.1 + l.pitch * 0.5, l.yaw * 0.6, 0.05 * sin(l.t * 2.6) * s);
      off(l, head, 0, 0.01 + 0.03 * fling, 0.076);
      rot(l, tail, 0.05 * sin(l.t * 2.6 - 1) * s, 0, 0.05 * sin(l.t * 1.3) * s);
      l.signal[1] = beat * 2;
      l.signal[2] = sin(l.t * 2.6 - 1.4) * s;
    },
  });
}

/** Away: folded into one thick packet, tied, sealed and asleep on the floor. */
function packet(): Form {
  const T = new Table();
  const sheets = 13;
  const [W, H] = [0.24, 0.5];
  for (let i = 0; i < sheets; i++) {
    const z = 0.13 - (i / (sheets - 1)) * 0.26;
    const k = (hash(i + 3) - 0.5) * 0.02;
    const c = i % 4 === 1 ? red(PLAIN, 1) : i % 4 === 3 ? ink(PLAIN, 1) : w(PLAIN, 1);
    const [a, b, t] = [-W + k, W + k, 0.03 + abs(k)];
    T.quad(0, [a, t, z], [b, t, z], [b, H + k, z], [a, H + k, z], c);
    T.quad(0, [a, H + k, z], [b, H + k, z], [0.09 + k, H + 0.14 + k, z], [-0.09 + k, H + 0.14 + k, z], c);
  }
  // The wrapper: a plain face, two waves folded over below it, a peaked lid.
  T.quad(0, [-W - 0.01, 0.02, 0.15], [W + 0.01, 0.02, 0.15], [W + 0.01, H, 0.15], [-W - 0.01, H, 0.15], w(PLAIN, 1));
  T.quad(0, [-W - 0.012, 0.018, 0.158], [0.05, 0.018, 0.168], [0.0, 0.2, 0.172], [-W - 0.012, 0.29, 0.158], ink(ARCH, 1));
  T.quad(0, [-0.05, 0.018, 0.17], [W + 0.012, 0.018, 0.16], [W + 0.012, 0.29, 0.16], [0.0, 0.2, 0.174], ink(ARCH, 1));
  T.quad(0, [-W - 0.012, H - 0.02, 0.158], [W + 0.012, H - 0.02, 0.158], [0.1, H + 0.15, 0.13], [-0.1, H + 0.15, 0.13], red(DOTS, 1));
  T.quad(0, [W + 0.01, 0.02, -0.15], [-W - 0.01, 0.02, -0.15], [-W - 0.01, H, -0.15], [W + 0.01, H, -0.15], ink(ARCH, 1));
  // The cord.
  T.quad(0, [-W - 0.015, 0.2, 0.17], [W + 0.015, 0.2, 0.176], [W + 0.015, 0.235, 0.176], [-W - 0.015, 0.235, 0.17], red(PLAIN, 0.8));
  T.quad(0, [W + 0.015, 0.2, 0.176], [W + 0.015, 0.2, -0.16], [W + 0.015, 0.235, -0.16], [W + 0.015, 0.235, 0.176], red(PLAIN, 0.8));
  T.quad(0, [-W - 0.015, 0.2, -0.16], [-W - 0.015, 0.2, 0.17], [-W - 0.015, 0.235, 0.17], [-W - 0.015, 0.235, -0.16], red(PLAIN, 0.8));
  T.kite(0, [0.02, 0.2, 0.2], [0.09, 0.05, 0.21], 0.05, [0, 0, 1], red(FLAME, 1), { both: true, belly: 0.8 });
  return T.bake({
    eyes: { bone: 0, at: [0.105, 0.385, 0.158], yaw: 0, pitch: 0, size: 0.125 },
    look: { open: 0.05, smile: -0.7, slant: 0, round: 0.7, pupil: 1 },
    seal: { bone: 0, at: [0, 0.217, 0.195], yaw: 0, pitch: 0, size: 0.8 },
    heart: [0, 0.3, 0],
    heartSize: 0.5,
    free: false,
    pose(l) {
      const b = sin(l.t * 0.9) * l.still;
      rot(l, 0, -0.03 + 0.008 * b, 0.12, 0.05);
      off(l, 0, 0, 0, 0, 1 + 0.01 * b);
    },
  });
}

const FORM: Record<Mood, number> = { idle: 0, listening: 1, thinking: 2, speaking: 3, 'needs-you': 4, approved: 5, unbound: 6 };

// ── Drawing ─────────────────────────────────────────────────────────────────────────────────────

/** Red channel: ink. Green: gold leaf. Blue: paper grain. */
function brushes(): CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S * GRID;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S * GRID, S * GRID);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.globalCompositeOperation = 'lighter';
  const INKED = '#f00';
  const LEAF = '#0f0';
  /** A loaded brush: heavy in the middle of the stroke, dry at the end. */
  const stroke = (x0: number, y0: number, x1: number, y1: number, width: number, bend = 0, colour = INKED) => {
    g.fillStyle = colour;
    const n = 26;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
    g.beginPath();
    const edge: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const press = width * (0.35 + 0.65 * sin(PI * pow(t, 0.6))) * (1 - 0.75 * pow(t, 5));
      const b = bend * sin(PI * t);
      const [x, y] = [mix(x0, x1, t) + nx * b, mix(y0, y1, t) + ny * b];
      const j = 0.85 + 0.3 * hash(i * 3.1 + x0 + y1);
      if (i === 0) g.moveTo(x + nx * press * 0.5, y + ny * press * 0.5);
      else g.lineTo(x + nx * press * 0.5 * j, y + ny * press * 0.5 * j);
      edge.push([x - nx * press * 0.5, y - ny * press * 0.5]);
    }
    for (const [x, y] of edge.reverse()) g.lineTo(x, y);
    g.fill();
  };
  // Tiles are drawn with the tip of the sheet at the top.
  const tile = (n: number, draw: () => void) => {
    g.save();
    g.beginPath();
    g.rect((n % GRID) * S, floor(n / GRID) * S, S, S);
    g.clip();
    g.translate((n % GRID) * S, floor(n / GRID) * S);
    draw();
    g.restore();
  };
  tile(FEATHER, () => {
    stroke(128, 235, 128, 40, 9);
    for (let i = 0; i < 4; i++) {
      const y = 180 - i * 30;
      stroke(134, y, 200 - i * 14, y - 34, 11, 6);
      stroke(122, y, 56 + i * 14, y - 34, 11, -6);
    }
  });
  tile(ARCH, () => {
    // The same recessed arch and stepped sill as the seal, stamped in foil.
    for (const r of [51, 31]) {
      g.strokeStyle = r === 51 ? LEAF : INKED;
      g.lineWidth = r === 51 ? 12 : 8;
      g.beginPath();
      g.moveTo(128 - r, 162);
      g.arc(128, 118, r, PI, PI * 2);
      g.lineTo(128 + r, 162);
      g.stroke();
    }
    stroke(65, 170, 191, 170, 12, 0, LEAF);
    stroke(78, 185, 178, 185, 8, 0, LEAF);
    g.fillStyle = LEAF;
    g.beginPath();
    g.arc(128, 150, 14, 0, 2 * PI);
    g.fill();
  });
  tile(DOTS, () => {
    g.fillStyle = INKED;
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 5; c++) {
        g.beginPath();
        g.arc(38 + c * 45 + (r % 2) * 22, 52 + r * 50, 8.5, 0, 7);
        g.fill();
      }
  });
  tile(WAVES, () => {
    g.strokeStyle = INKED;
    g.lineWidth = 6;
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 4; c++)
        for (const k of [36, 23, 10]) {
          g.beginPath();
          g.arc(c * 80 + (r % 2) * 40, 82 + r * 56, k, PI, 2 * PI);
          g.stroke();
        }
  });
  tile(TIPPED, () => {
    g.fillStyle = LEAF;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(S, 0);
    g.lineTo(S, 76);
    g.quadraticCurveTo(128, 30, 0, 76);
    g.fill();
    stroke(128, 230, 128, 90, 9);
    stroke(150, 190, 186, 122, 9, 8);
    stroke(106, 190, 70, 122, 9, -8);
  });
  tile(STRIPES, () => {
    for (let i = 0; i < 5; i++) stroke(46, 44 + i * 44, 210, 40 + i * 44, 15, i % 2 ? 9 : -9);
  });
  tile(EYE, () => {
    // A plume's eye near the tip.
    g.fillStyle = LEAF;
    g.beginPath();
    g.ellipse(128, 92, 46, 56, 0, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = INKED;
    g.beginPath();
    g.ellipse(128, 98, 24, 32, 0, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'lighter';
    stroke(128, 246, 128, 160, 9);
  });
  tile(LETTER, () => {
    g.strokeStyle = INKED;
    g.lineWidth = 7;
    g.strokeRect(20, 20, 216, 216);
    g.lineWidth = 10;
    g.strokeRect(6, 6, 244, 244);
    // The building itself, brushed: an arch within an arch, a sun on the sill, three steps down.
    g.lineWidth = 13;
    for (const [r, foot] of [[52, 150], [28, 150]]) {
      g.beginPath();
      g.moveTo(128 - r, foot);
      g.lineTo(128 - r, 104);
      g.arc(128, 104, r, PI, 2 * PI);
      g.lineTo(128 + r, foot);
      g.stroke();
    }
    g.fillStyle = INKED;
    g.beginPath();
    g.arc(128, 150, 13, PI, 2 * PI);
    g.fill();
    stroke(66, 168, 192, 167, 13);
    stroke(54, 187, 204, 186, 12);
    stroke(42, 206, 216, 204, 11);
  });
  tile(FLAME, () => {
    stroke(128, 240, 128, 60, 24, 10);
    stroke(92, 214, 72, 110, 17, -12);
    stroke(164, 214, 184, 110, 17, 12);
  });
  // Grain.
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 2600; i++) {
    const [x, y, a] = [hash(i) * S * GRID, hash(i + 0.31) * S * GRID, hash(i + 0.73) * 7];
    g.strokeStyle = `rgba(0,0,255,${0.12 + 0.3 * hash(i + 0.5)})`;
    g.lineWidth = 1 + hash(i + 0.9);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + cos(a) * 9, y + sin(a) * 9, x + cos(a + 0.8) * 20, y + sin(a + 0.8) * 20);
    g.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

export function fold3(): Candidate {
  const root = new Group();
  const envelope = new Group();
  const rig = new Group();
  root.add(envelope);
  envelope.add(rig);

  const forms = [owl(), hare(), dragon(), lion(), cat(), phoenix(), packet()];

  // ── The flock: one geometry, rewritten every frame. ─────────────────────────────────────────
  const VERTS = COUNT * 6;
  const geometry = new BufferGeometry();
  const make = (name: string, size: number) => {
    const a = new BufferAttribute(new Float32Array(VERTS * size), size);
    a.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const aPosition = make('position', 3);
  const aNormal = make('normal', 3);
  const aColour = make('color', 3);
  const aEdge = make('aEdge', 3);
  const aSheet = make('aSheet', 2);
  const aData = make('aData', 4);
  const aMid = make('aMid', 3);
  geometry.boundingSphere = new Sphere(new Vector3(0, 0.95, 0), 1.3);

  const shared = {
    uBrush: { value: brushes() },
    uFace: { value: new Vector3() },
    uHeart: { value: new Vector3() },
    uGlow: { value: new Color() },
    uLevel: { value: 1 },
    uNight: { value: 0 },
    uMint: { value: 0 },
    uWave: { value: 0 },
    uDim: { value: 0 },
  };
  const paper = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, side: DoubleSide });
  paper.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute vec3 aEdge; attribute vec2 aSheet; attribute vec4 aData;
        varying vec3 vEdge; varying vec2 vSheet; varying vec4 vData; varying vec3 vAt;`,
      )
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vEdge = aEdge; vSheet = aSheet; vData = aData; vAt = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uBrush; uniform vec3 uHeart, uFace; uniform vec3 uGlow;
        uniform float uLevel, uNight, uMint, uWave, uDim;
        varying vec3 vEdge; varying vec2 vSheet; varying vec4 vData; varying vec3 vAt;
        float gInk; float gLeaf; float gLine;
        const vec3 MINT = vec3(0.205, 0.913, 0.552);`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        vec3 sheet = vColor.rgb;
        float dark = 1.0 - smoothstep(0.02, 0.2, dot(sheet, vec3(0.3, 0.6, 0.1)));
        vec2 cell = vec2(mod(vData.x + 0.5, 4.0) - 0.5, floor((vData.x + 0.5) / 4.0));
        vec2 at = (cell + mix(vec2(0.02), vec2(0.98), vec2(vSheet.x, 1.0 - vSheet.y))) / 4.0;
        vec3 marks = texture2D(uBrush, vec2(at.x, 1.0 - at.y)).rgb;
        gInk = marks.r; gLeaf = marks.g;
        vec3 mark = mix(vec3(0.028, 0.026, 0.06), vec3(0.72, 0.49, 0.23), dark);
        sheet *= 0.93 + 0.14 * marks.b;
        // Shade pools in the fold.
        float crease = vEdge.z;
        sheet *= 1.0 - 0.34 * exp(-crease * 34.0) * step(0.5, vData.w) - 0.12 * exp(-crease * 120.0);
        sheet = mix(sheet, mark, gInk * mix(0.72, 0.94, dark));
        sheet = mix(sheet, vec3(0.8, 0.5, 0.17), gLeaf * 0.92);
        if (!gl_FrontFacing) { sheet = mix(vec3(0.72, 0.55, 0.37), vColor.rgb * 0.9, 0.78); gInk = 0.0; gLeaf = 0.0; }
        // The inked edge, uneven like a brush.
        float rim = min(vEdge.x, vEdge.y);
        float wob = 0.7 + 0.5 * marks.b + 0.35 * sin(vAt.y * 61.0 + vAt.x * 47.0);
        float wide = 0.0048 * vData.y * wob;
        float aa = max(0.00001, fwidth(rim) * 0.75);
        gLine = 1.0 - smoothstep(wide - aa, wide + aa, rim);
        sheet = mix(sheet, mix(vec3(0.03, 0.026, 0.055), vec3(0.62, 0.4, 0.16), dark), gLine * smoothstep(0.0, 0.62, vData.y));
        // Cool the paper under the approval foil so the green survives sun.
        float plume = 1.0 - step(0.5, abs(vData.x - 7.0));
        float letter = 1.0 - step(0.5, abs(vData.x - 8.0));
        sheet *= mix(vec3(1.0), vec3(1.0, 0.83, 0.56) * (1.0 - 0.62 * gInk), letter);
        sheet *= mix(vec3(1.0), vec3(0.49, 1.0, 0.93), uMint * (0.38 + 0.62 * plume));
        diffuseColor.rgb = sheet * mix(1.0, 0.55, uDim);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.31, gLeaf);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        /* glsl */ `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.68, gLeaf);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        float away = distance(vAt, uHeart);
        float through = exp(-away * away * 9.0) + mix(0.2, 0.8, uNight) * exp(-away * 1.7);
        float body = gl_FrontFacing ? (1.0 - 0.75 * gInk) * (1.0 - gLine) * vData.z * mix(1.0, 0.2, dark) : 1.5;
        totalEmissiveRadiance += uGlow * uLevel * through * body * (gl_FrontFacing ? 0.35 + 0.65 * sheet : vec3(0.75));
        totalEmissiveRadiance += vec3(0.9, 0.55, 0.2) * uNight * (gLeaf + gLine * dark + gInk * dark) * 0.3 * (1.0 - uDim);
        // Light carried up into the mask by the folds around the two eyes.
        vec3 delta = vAt - uFace;
        float mask = exp(-6.8 * dot(delta, delta)) * (1.0 - uDim);
        float shine = 1.0 - smoothstep(0.0, 0.016, crease);
        totalEmissiveRadiance += uGlow * mask * (0.08 + 0.86 * uNight) *
          (0.12 + sheet) * (1.0 - dark) * (1.0 - gLine);
        totalEmissiveRadiance += vec3(1., 0.57, 0.18) * (0.12 + 0.38 * uNight) *
          (gLeaf + shine * through * 0.6) * (1.0 - uDim);
        // Approval runs outward through the paper as mint.
        float front = exp(-49.0 * (away - uWave) * (away - uWave));
        totalEmissiveRadiance += MINT * uMint * (0.9 * front + gLeaf * 1.08 + 0.5 * gLine + 0.115 * (1.0 - dark) + 0.115 * plume);`,
      );
  };
  const flock = new Mesh(geometry, paper);
  flock.frustumCulled = false;

  // A drawn outline: each sheet again, a little larger and a little behind.
  const contour = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms: { ink: { value: new Color(0x14121f) }, wide: { value: 0.0085 } },
      vertexShader: /* glsl */ `
        attribute vec3 aMid;
        uniform float wide;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          vec4 m = modelViewMatrix * vec4(aMid, 1.0);
          vec2 d = p.xy - m.xy;
          float l = length(d);
          float reach = max(wide, -p.z * 0.00042);
          p.xy += l > 0.0001 ? d / l * reach * smoothstep(0.0, 0.03, l) : vec2(0.0);
          // Back along the line of sight, so it never slides out to one side.
          p.xyz *= 1.0 + 0.03 / length(p.xyz);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 ink;
        void main() {
          gl_FragColor = vec4(ink, 1.0);
          #include <colorspace_fragment>
        }`,
      side: DoubleSide,
    }),
  );
  contour.frustumCulled = false;
  rig.add(flock, contour);

  // ── The three things that never change. ─────────────────────────────────────────────────────
  // Eyes: lacquer, gold and two sparks.
  const eyePlane = new CircleGeometry(0.5, 32);
  const eyes = [1, -1].map((side) => {
    const mesh = new Mesh(
      eyePlane,
      new ShaderMaterial({
        uniforms: {
          open: { value: 1 },
          smile: { value: 0 },
          slant: { value: 0 },
          round: { value: 1 },
          pupil: { value: 1 },
          gaze: { value: new Vector2() },
          iris: { value: new Color(TONE.light) },
          side: { value: side },
          fade: { value: 1 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vP;
          void main() {
            vP = (uv - 0.5) * 2.5;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float open, smile, slant, round, pupil, side, fade;
          uniform vec2 gaze; uniform vec3 iris;
          varying vec2 vP;
          void main() {
            vec2 p = vP;
            float x = p.x * side;
            float y = p.y - slant * x;
            float a = max(0.0, 1.0 - x * x);
            float arc = pow(a, mix(0.95, 0.5, round));
            float bow = smile * 0.62 * (a - 0.45);
            float top = arc * max(open, 0.1) + bow;
            float low = -arc * max(open, 0.1) * 0.96 + bow;
            float d = min(top - y, y - low);
            float px = fwidth(p.y) * 1.2;
            float shape = smoothstep(-px, px, d) * step(abs(x), 1.0);
            vec3 col = vec3(0.012, 0.011, 0.03);
            vec2 q = p - gaze;
            float r = length(q);
            float lit = smoothstep(0.24, 0.42, open);
            float ring = (1.0 - smoothstep(0.70, 0.74, r)) * lit * smoothstep(0.10, 0.17, d);
            vec3 gold = mix(iris * 0.55, iris * 1.5, 1.0 - smoothstep(-0.6, 0.55, q.y));
            col = mix(col, gold, ring);
            float slot = length(q * vec2(1.15, 1.0));
            col = mix(col, vec3(0.012, 0.011, 0.03), (1.0 - smoothstep(0.40 * pupil - px, 0.40 * pupil + px, slot)) * lit);
            float spark = 1.0 - smoothstep(0.17 - px, 0.17 + px, length(q - vec2(-0.2, 0.26)));
            spark = max(spark, 0.8 * (1.0 - smoothstep(0.08 - px, 0.08 + px, length(q - vec2(0.2, -0.2)))));
            col = mix(col, vec3(1.0, 0.97, 0.9), spark * lit * step(0.05, d));
            gl_FragColor = vec4(col, shape * fade);
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -8,
      }),
    );
    mesh.renderOrder = 4;
    rig.add(mesh);
    return mesh;
  });

  // The seal: red lacquer in a gold rim, stamped with the arch.
  const seal = new Group();
  const rimGold = finish(TONE.gilt, 0.28, 0.85, TONE.gilt, 0.08);
  const rim = new Mesh(
    new LatheGeometry([[0.047, -0.004], [0.06, 0.0], [0.063, 0.008], [0.06, 0.017], [0.053, 0.019], [0.049, 0.012]].map(([x, y]) => new Vector2(x, y)), 40).rotateX(PI / 2),
    rimGold,
  );
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 128;
  {
    const g = stamp.getContext('2d')!;
    g.fillStyle = '#b3261a';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = g.fillStyle = '#ffd58c';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(42, 76);
    g.lineTo(42, 52);
    g.arc(64, 52, 22, PI, 2 * PI);
    g.lineTo(86, 76);
    g.stroke();
    g.beginPath();
    g.arc(64, 76, 11, PI, 2 * PI);
    g.fill();
    g.fillRect(34, 81, 60, 7);
    g.fillRect(27, 93, 74, 7);
  }
  const stampMap = new CanvasTexture(stamp);
  stampMap.colorSpace = SRGBColorSpace;
  const face = new Mesh(
    new CircleGeometry(0.051, 32).translate(0, 0, 0.012),
    new MeshStandardMaterial({ map: stampMap, emissiveMap: stampMap, emissive: 0xffffff, emissiveIntensity: 0.58, roughness: 0.35 }),
  );
  // A red, forked paper crest stays with the seal even while the flock is loose.
  const crest = new BufferGeometry();
  const ribbon: number[] = [];
  for (const d of [-1, 1]) {
    const a = [0, -0.036, 0], b = [0.096 * d, -0.024, -0.018];
    const c = [0.17 * d, 0.056, -0.054], h = [0.072 * d, 0.037, -0.02];
    ribbon.push(...a, ...b, ...c, ...a, ...c, ...h);
  }
  crest.setAttribute('position', new BufferAttribute(new Float32Array(ribbon), 3));
  crest.computeVertexNormals();
  const lacquer = finish(0xbc2918, 0.46, 0.12, 0xb72710, 0.38);
  lacquer.side = DoubleSide;
  const ribbons = new Mesh(crest, lacquer);
  seal.add(rim, face, ribbons);
  rig.add(seal);

  // The heart: a ribbed paper lantern between two brass caps.
  const heart = new Group();
  const ribs: Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    ribs.push(new Vector2(0.075 * sqrt(max(0, 1 - pow(abs(u * 2 - 1), 2.6) * 0.72)) + (i % 2 ? 0.0035 : 0), (u - 0.5) * 0.17));
  }
  const shell = new MeshStandardMaterial({ color: 0xffe2b0, emissive: TONE.light, emissiveIntensity: 1.6, roughness: 0.7, flatShading: true });
  const lantern = new Mesh(new LatheGeometry(ribs, 14), shell);
  const cap = (y: number, s: number) =>
    new LatheGeometry([[0.0, 0.014], [0.03, 0.014], [0.042, 0.004], [0.042, -0.008]].map(([x, h]) => new Vector2(x, y + h * s)), 20);
  const caps = [new Mesh(cap(0.088, 1), rimGold), new Mesh(cap(-0.088, -1), rimGold)];
  for (const c of caps) (c.material as MeshStandardMaterial).side = DoubleSide;
  const halo = glow(TONE.light, 0.9, 0.5);
  heart.add(lantern, ...caps, halo);
  rig.add(heart);

  // The brush ring that flashes as the flock lets go.
  const enso = new Mesh(
    new CircleGeometry(0.514, 64),
    new ShaderMaterial({
      uniforms: { sweep: { value: 0 }, level: { value: 0 }, tint: { value: new Color(TONE.light) } },
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() { vP = position.xy / 0.532; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float sweep, level; uniform vec3 tint;
        varying vec2 vP;
        float h(float n) { return fract(sin(n * 91.7) * 4375.5); }
        void main() {
          float r = length(vP);
          float a = fract(atan(vP.x, -vP.y) / 6.28318 + 0.5);
          float on = step(a, sweep);
          float press = 0.05 + 0.075 * sin(3.1416 * pow(clamp(a / max(sweep, 0.01), 0.0, 1.0), 0.7));
          float d = abs(r - 0.84 + 0.05 * a);
          float streak = h(floor((r + a * 0.05) * 90.0));
          float dry = smoothstep(0.45, 1.0, a) * step(0.45, streak);
          float body = (1.0 - smoothstep(press * 0.75, press, d)) * (1.0 - dry);
          gl_FragColor = vec4(tint, body * on * level);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  enso.position.set(0, 0.96, -0.154);
  rig.add(enso);
  const flash = glow(TONE.light, 1.1, 0);
  (flash.material as { blending: number }).blending = AdditiveBlending;
  rig.add(flash);

  // ── State ───────────────────────────────────────────────────────────────────────────────────
  const now = new Float32Array(COUNT * 12);
  const from = new Float32Array(COUNT * 12);
  const tint = new Float32Array(COUNT * 3);
  const fromTint = new Float32Array(COUNT * 3);
  const rand = Float32Array.from({ length: COUNT }, (_, i) => hash(i + 0.17));
  const rand2 = Float32Array.from({ length: COUNT }, (_, i) => hash(i + 0.61));
  const bones = Array.from({ length: 24 }, () => new Matrix4());
  const live: Live = { t: 0, yaw: 0, pitch: 0, voice: 0, beat: 0, speed: 0, still: 1, age: 9, joint: new Float32Array(24 * 7), signal: new Float32Array(SIGNALS) };
  const voice = new Follow(0, 0.035);
  const leanX = new Follow(0, 0.12);
  const leanZ = new Follow(0, 0.12);
  const speed = new Follow(0, 0.15);
  const pop = new Spring(0, 210, 13);
  const mint = new Follow(0, 0.12);
  const amber = new Follow(0, 0.12);
  const dim = new Follow(0, 0.2);
  const open = new Spring(1, 260, 22);
  const smile = new Follow(0, 0.05);
  const slant = new Follow(0, 0.05);
  const round = new Follow(1, 0.05);
  const pupil = new Spring(1, 160, 14);
  let form = forms[0];
  let clock = 99;
  let landed = true;
  let first = true;
  let previous = form;
  let requested = form;
  let held = 0;
  let quiet = false;

  const e = new Euler();
  const q = new Quaternion();
  const p = new Vector3();
  const s3 = new Vector3();
  const m = new Matrix4();
  const m2 = new Matrix4();
  const heartAt = new Vector3();
  const halves = [[0, 1, 2], [0, 2, 1]];
  const uv = aSheet.array as Float32Array;
  const putUV = (n: number, x: number, y: number, rotate: boolean, invert: boolean) => {
    uv[n] = rotate ? 1 - y : x;
    uv[n + 1] = rotate ? x : invert ? 1 - y : y;
  };
  const bird = new Float32Array(12);
  const goal = new Float32Array(12);
  const gold0 = new Color(TONE.light);
  const amber0 = new Color(TONE.amber);
  const mint0 = new Color(TONE.mint);
  const tone = new Color();
  const eyeAt = [new Vector3(), new Vector3()];
  const eyeTurn = [new Quaternion(), new Quaternion()];
  const eyeWas = [new Vector3(), new Vector3()];
  const eyeTurnWas = [new Quaternion(), new Quaternion()];
  const sealAt = new Vector3();
  const sealWas = new Vector3();
  const sealTurn = new Quaternion();
  const sealTurnWas = new Quaternion();
  const heartWas = new Vector3();
  let sizeWas = 0.2;
  let sealSizeWas = 1;
  let heartSizeWas = 1;

  /** Where bird i is in the murmuration. A ribbon that winds round the lantern and folds over itself. */
  const fly = (i: number, t: number, free: boolean, out: Float32Array, o: number) => {
    // Stride coprime to COUNT keeps each altitude band spread over the whole orbit.
    const u = ((i * 37) % COUNT) / COUNT;
    let a: number;
    let r: number;
    let y: number;
    if (free) {
      // Figures of eight behind and beside the animal, never across its face.
      const k = i - (COUNT - FREE);
      const go = t * (0.42 + 0.07 * (k % 3)) + k * 2.4;
      a = PI + (1.35 + 0.35 * rand[i]) * sin(go);
      r = 0.5 + 0.04 * sin(t * 0.9 + k * 2);
      y = 0.55 + (((k * 5) % FREE) / FREE) * 1.05 + 0.13 * sin(go * 2 + k);
    } else {
      a = u * 2 * PI * 2.4 + t * 6.2 + rand[i] * 0.7;
      r = 0.34 + 0.13 * sin(u * 4 * PI + t * 3.1) + (rand2[i] - 0.5) * 0.12;
      y = 0.95 + 0.6 * sin(u * 2 * PI + t * 1.7) + (rand[i] - 0.5) * 0.34;
    }
    out[o] = sin(a) * r;
    out[o + 1] = y;
    // Keep the upper arc behind the mask, including halfway through arrival.
    const z = cos(a) * r;
    out[o + 2] = free ? z : z - smooth((y - 0.72) / 0.43) * max(0, z - 0.048);
  };
  // Paper corners are constrained individually. If a rigid eye or the crest
  // reaches the wall in a hard turn, keep them seated by easing the whole rig in.
  const rigid = [...eyes, rim, face, ribbons];
  const fitFace = () => {
    seal.updateMatrix();
    let r2 = 0.591 ** 2;
    for (const part of rigid) {
      part.updateMatrix();
      m.copy(rig.matrix);
      if (part.parent === seal) m.multiply(seal.matrix);
      m.multiply(part.matrix);
      const vertices = part.geometry.attributes.position;
      for (let i = 0; i < vertices.count; i++) {
        p.fromBufferAttribute(vertices, i).applyMatrix4(m);
        r2 = max(r2, p.x * p.x + p.z * p.z);
      }
    }
    const shrink = 0.591 / sqrt(r2);
    envelope.scale.set(shrink, 1, shrink);
  };
  const here = new Float32Array(6);
  /** Heading over the floor, held when it stops. */
  const way = new Vector2(1, 0);
  const gust = new Vector2();

  const lerp3 = (out: Vector3, a: Vector3, b: Vector3, k: number) => out.copy(a).lerp(b, k);

  function update(f: Frame): void {
    const t = f.reduced ? 1.7 : f.time;
    const dt = f.reduced ? 0 : f.dt;
    const jump = first || f.reduced || dt <= 0;
    const next = forms[FORM[f.mood]];
    // A twitch of attention needn't release the whole flock. Coalesce requests
    // while the previous face is forming. A fast reply folds locally without a flash.
    if (next !== requested) {
      requested = next;
      held = 0;
    }
    held += dt;
    if (jump || (next !== form && held >= 0.085 && clock >= 0.32)) {
      quiet = !jump && clock < 1.04;
      if (!jump) {
        from.set(now);
        fromTint.set(tint);
        for (let i = 0; i < 2; i++) {
          eyeWas[i].copy(eyes[i].position);
          eyeTurnWas[i].copy(eyes[i].quaternion);
        }
        sizeWas = eyes[0].scale.y;
        sealWas.copy(seal.position);
        sealTurnWas.copy(seal.quaternion);
        sealSizeWas = seal.scale.x;
        heartWas.copy(heart.position);
        heartSizeWas = heart.scale.x;
        clock = 0;
        landed = false;
      } else {
        landed = true;
      }
      previous = form;
      form = next;
    }
    clock = jump ? 99 : clock + dt;
    first = false;

    // ── Pose the animal. ──────────────────────────────────────────────────────────────────────
    const v = voice.to(f.reduced ? 0 : f.voice, dt);
    const sp = speed.to(f.reduced ? 0 : min(1.5, sqrt(f.travel.x * f.travel.x + f.travel.z * f.travel.z)), dt);
    if (sp > 0.02) way.lerp(gust.set(f.travel.x, f.travel.z).normalize(), jump ? 1 : 1 - pow(0.5, dt / 0.1));
    live.t = t;
    live.yaw = f.look.yaw;
    live.pitch = f.look.pitch;
    live.voice = f.reduced && f.mood === 'speaking' ? 0.6 : v;
    live.beat = f.reduced ? 0 : f.beat;
    live.speed = sp;
    live.still = f.reduced ? 0.35 : 1;
    live.age = clock + (quiet ? 0.39 : 0.235);
    live.signal.fill(0);
    for (let b = 0; b < form.bones.length; b++) {
      for (let k = 0; k < 6; k++) live.joint[b * 7 + k] = 0;
      live.joint[b * 7 + 6] = 1;
    }
    form.pose(live);
    for (let b = 0; b < form.bones.length; b++) {
      const { pivot, parent } = form.bones[b];
      const J = live.joint;
      const j = b * 7;
      q.setFromEuler(e.set(J[j], J[j + 1], J[j + 2]));
      const sc = J[j + 6];
      m.compose(p.set(pivot[0] + J[j + 3], pivot[1] + J[j + 4], pivot[2] + J[j + 5]), q, s3.set(sc, sc, sc));
      m.multiply(m2.makeTranslation(-pivot[0], -pivot[1], -pivot[2]));
      if (parent >= 0) bones[b].multiplyMatrices(bones[parent], m);
      else bones[b].copy(m);
    }

    // ── The whole body: weight, lean, the slap of paper as it lands. ──────────────────────────
    if (!landed && live.age > 0.67) {
      landed = true;
      pop.velocity += quiet ? 0.55 : 1.55;
    }
    const k = pop.to(0, dt);
    rig.scale.set(1 - 0.35 * k, 1 + 0.45 * k, 1 - 0.35 * k);
    // It leans about its waist, so the feet swing as far as the head.
    const tiltZ = -clamp(leanX.to(f.reduced ? 0 : f.travel.x, dt) * 0.16, -0.123, 0.123);
    const tiltX = clamp(leanZ.to(f.reduced ? 0 : f.travel.z, dt) * 0.14, -0.097, 0.097);
    rig.rotation.set(tiltX, 0, tiltZ);
    const float = form === forms[2] || form === forms[5] ? 1 : 0;
    rig.position.set(0.9 * sin(tiltZ), 0.012 * sin(t * 1.8) * live.still * float, -0.9 * sin(tiltX));
    // Enforce the cylinder after lean and squash, in the frame of the floor.
    rig.updateMatrix();
    const world = rig.matrix;
    const localFromWorld = m2.copy(world).invert();

    // ── Every sheet: where it was, the bird it becomes, the facet it lands as. ────────────────
    const P = aPosition.array as Float32Array;
    const N = aNormal.array as Float32Array;
    const C = aColour.array as Float32Array;
    const E = aEdge.array as Float32Array;
    const D = aData.array as Float32Array;
    const M = aMid.array as Float32Array;
    const presence = f.presence;
    const arriving = presence < 0.999;
    const fold = clock * (quiet ? 1.7 : 1);

    for (let i = 0; i < COUNT; i++) {
      const o = i * 12;
      const free = form.free && i >= COUNT - FREE;
      const order = form.order[i];
      const ripple = quiet && !free && !arriving && fold < 0.54;
      const row = max(order, previous.order[i]);
      const turn = ripple ? smooth((fold - 0.041 - 0.219 * (1 - row)) / 0.195) : 1;
      const loose = smooth((fold - 0.041 * rand2[i]) / 0.11);
      const dye = ripple ? turn : smooth((fold - 0.055) / 0.16);
      const print = dye < 0.5 ? previous : form;
      let join = free ? 0 : ripple ? 1 : snapEase((fold - 0.132 - 0.174 * (1 - order) - 0.029 * rand[i]) / 0.19);
      if (arriving) join = min(join, snapEase((presence * 1.5 - order * 0.95 - 0.08) / 0.35));
      // On the move the body lets go from the feet up and streams behind the head as a flock.
      const peel = free ? 0 : smooth((min(0.95, sp * 1.75) - 0.14 - order * 1.15 - rand[i] * 0.16) / 0.22);
      join *= 1 - peel;

      if (join !== 1) {
        fly(i, t, free, here, 0);
        fly(i, t + 0.02, free, here, 3);
        let trail = 1;
        if (peel > 0) {
          for (let k = 0; k < 6; k += 3) {
            const u = (rand2[i] + (t + k * 0.0067) * 0.55) % 1;
            if (k === 0) trail = 1 - peel * (1 - smooth(min(u, 1 - u) * 11));
            const swirl = u * 7 + t * 5 + rand[i] * 6.28;
            const wide = 0.07 + 0.13 * sin(PI * u);
            const back = 0.06 + 0.42 * u;
            here[k] = mix(here[k], -way.x * back + cos(swirl) * wide, peel);
            here[k + 1] = mix(here[k + 1], 0.98 - 0.62 * pow(u, 1.3) + sin(swirl) * wide, peel);
            here[k + 2] = mix(here[k + 2], -way.y * back + sin(swirl + 1) * wide, peel);
          }
        }
        let fx = here[3] - here[0];
        let fy = here[4] - here[1];
        let fz = here[5] - here[2];
        const fl = 1 / max(1e-5, sqrt(fx * fx + fy * fy + fz * fz));
        fx *= fl;
        fy *= fl;
        fz *= fl;
        // Side is level, up is what is left.
        const sl = 1 / max(1e-4, sqrt(fx * fx + fz * fz));
        const sx = fz * sl;
        const sz = -fx * sl;
        const ux = fy * sz;
        const uy = fz * sx - fx * sz;
        const uz = -fy * sx;
        const shown = arriving ? smooth(presence * 3.4 - rand2[i] * 0.8) : 1;
        const big = (free ? 0.8 : 0.85 + 0.5 * rand2[i]) * shown * trail;
        const flap = 0.35 + 0.75 * sin(t * (free ? 7 : 17) + rand[i] * 6.28);
        const L = 0.075 * big;
        const wing = 0.085 * big;
        const cw = cos(flap) * wing, sw = sin(flap) * wing;
        const hx = here[0], hy = here[1], hz = here[2];
        bird[0] = hx + fx * L;
        bird[1] = hy + fy * L;
        bird[2] = hz + fz * L;
        bird[3] = hx - fx * L * 0.35 - sx * cw + ux * sw;
        bird[4] = hy - fy * L * 0.35 + uy * sw;
        bird[5] = hz - fz * L * 0.35 - sz * cw + uz * sw;
        bird[6] = hx - fx * L * 0.7;
        bird[7] = hy - fy * L * 0.7;
        bird[8] = hz - fz * L * 0.7;
        bird[9] = hx - fx * L * 0.35 + sx * cw + ux * sw;
        bird[10] = hy - fy * L * 0.35 + uy * sw;
        bird[11] = hz - fz * L * 0.35 + sz * cw + uz * sw;
      }
      if (join !== 0) {
        const B = bones[form.bone[i]].elements;
        const sig = live.signal[form.signal[i]];
        for (let c = 0; c < 4; c++) {
          // A signal moves the tip most, the sides half as far, the base not at all.
          const k = sig * (c === 0 ? 1 : c === 2 ? 0 : 0.5);
          const x = form.rest[o + c * 3] + form.push[i * 3] * k;
          const y = form.rest[o + c * 3 + 1] + form.push[i * 3 + 1] * k;
          const z = form.rest[o + c * 3 + 2] + form.push[i * 3 + 2] * k;
          goal[c * 3] = B[0] * x + B[4] * y + B[8] * z + B[12];
          goal[c * 3 + 1] = B[1] * x + B[5] * y + B[9] * z + B[13];
          goal[c * 3 + 2] = B[2] * x + B[6] * y + B[10] * z + B[14];
        }
      }
      for (let c = 0; c < 12; c++) {
        const air = join === 1 ? 0 : bird[c];
        const target = join === 1 ? goal[c] : join === 0 ? air : mix(air, goal[c], join);
        if (ripple) {
          // Accordion fold, from the ears down. Most of the animal holds its
          // shape while one row at a time hinges into its new position.
          const bend = c === 5 || c === 11 ? 0.19 * turn * (1 - turn) : 0;
          now[o + c] = mix(from[o + c], target, turn) - bend;
        } else {
          now[o + c] = join === 1 || loose === 1 ? target : mix(from[o + c], target, loose);
        }
      }
      // Nothing leaves the space it was given, even at the top of an overshoot.
      for (let c = o; c < o + 12; c += 3) {
        p.fromArray(now, c).applyMatrix4(world);
        const r2 = p.x * p.x + p.z * p.z;
        if (r2 > 0.589 ** 2 || p.y < 0.005 || p.y > 1.837) {
          const pull = 0.589 / sqrt(max(0.589 ** 2, r2));
          p.set(p.x * pull, clamp(p.y, 0.005, 1.837), p.z * pull).applyMatrix4(localFromWorld).toArray(now, c);
        }
      }
      for (let c = 0; c < 3; c++) tint[i * 3 + c] = mix(fromTint[i * 3 + c], form.colour[i * 3 + c], dye);

      // Write two triangles: A B C and A C D, creased along A C.
      const ax = now[o], ay = now[o + 1], az = now[o + 2];
      const cx = now[o + 6], cy = now[o + 7], cz = now[o + 8];
      const mx = (ax + cx + now[o + 3] + now[o + 9]) / 4;
      const my = (ay + cy + now[o + 4] + now[o + 10]) / 4;
      const mz = (az + cz + now[o + 5] + now[o + 11]) / 4;
      const acx = cx - ax;
      const acy = cy - ay;
      const acz = cz - az;
      const ac = sqrt(acx * acx + acy * acy + acz * acz);
      for (let h = 0; h < 2; h++) {
        const k = h === 0 ? 3 : 9;
        const bx = now[o + k], by = now[o + k + 1], bz = now[o + k + 2];
        const abx = bx - ax, aby = by - ay, abz = bz - az;
        let nx = aby * acz - abz * acy;
        let ny = abz * acx - abx * acz;
        let nz = abx * acy - aby * acx;
        const area = sqrt(nx * nx + ny * ny + nz * nz);
        const flip = (h === 0 ? 1 : -1) / max(1e-9, area);
        nx *= flip;
        ny *= flip;
        nz *= flip;
        const ab = sqrt(abx * abx + aby * aby + abz * abz);
        const bc = sqrt((cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2);
        const base = i * 18 + h * 9;
        // Order keeps both halves facing the same way.
        const slot = halves[h];
        const iA = base + slot[0] * 3;
        const iB = base + slot[1] * 3;
        const iC = base + slot[2] * 3;
        P[iA] = ax; P[iA + 1] = ay; P[iA + 2] = az;
        P[iB] = bx; P[iB + 1] = by; P[iB + 2] = bz;
        P[iC] = cx; P[iC + 1] = cy; P[iC + 2] = cz;
        E[iA] = 0; E[iA + 1] = area / max(1e-6, bc); E[iA + 2] = 0;
        E[iB] = 0; E[iB + 1] = 0; E[iB + 2] = area / max(1e-6, ac);
        E[iC] = area / max(1e-6, ab); E[iC + 1] = 0; E[iC + 2] = 0;
        for (let c = 0; c < 9; c += 3) {
          N[base + c] = nx; N[base + c + 1] = ny; N[base + c + 2] = nz;
          C[base + c] = tint[i * 3]; C[base + c + 1] = tint[i * 3 + 1]; C[base + c + 2] = tint[i * 3 + 2];
          M[base + c] = mx; M[base + c + 1] = my; M[base + c + 2] = mz;
        }
        const su = (base / 3) * 2;
        const kite = print.kite[i] === 1;
        const arch = print.data[i * 3] === ARCH;
        const rotate = arch && !kite && print.rest[o + 4] > print.rest[o + 1] + 0.01;
        const invert = arch && kite && print.rest[o + 1] < print.rest[o + 7];
        putUV(su, kite ? 0.5 : 0, kite ? 1 : 0, rotate, invert);
        putUV(su + slot[1] * 2, kite ? h : 1 - h, kite ? 0.5 : h, rotate, invert);
        putUV(su + slot[2] * 2, kite ? 0.5 : 1, kite ? 0 : 1, rotate, invert);
        const du = (base / 3) * 4;
        for (let c = 0; c < 12; c += 4) {
          D[du + c] = print.data[i * 3];
          D[du + c + 1] = mix(1, print.data[i * 3 + 1], ripple ? 1 : max(1 - loose, clamp(join)));
          D[du + c + 2] = print.data[i * 3 + 2];
          D[du + c + 3] = h;
        }
      }
    }
    aPosition.needsUpdate = aNormal.needsUpdate = aColour.needsUpdate = aEdge.needsUpdate = true;
    aSheet.needsUpdate = aData.needsUpdate = aMid.needsUpdate = true;

    // ── Eyes, seal and heart cross from one body to the next in the eye of the flock. ─────────
    const cross = smooth((fold - 0.079) / 0.175);
    const arc = fold < 0.37 ? sin(PI * clamp((fold - 0.018) / 0.352)) : 0;
    const hop = arc * (quiet ? 0.17 : 1);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      const E0 = form.eyes;
      eyeAt[i].set(E0.at[0] * side, E0.at[1], E0.at[2]).applyMatrix4(bones[E0.bone]);
      bones[E0.bone].decompose(p, q, s3);
      eyeTurn[i].setFromEuler(e.set(E0.pitch, E0.yaw * side, 0)).premultiply(q);
      lerp3(eyes[i].position, eyeWas[i], eyeAt[i], cross);
      eyes[i].position.z += 0.044 * arc * (1 - clamp(sp));
      eyes[i].quaternion.copy(eyeTurnWas[i]).slerp(eyeTurn[i], cross);
      const size = mix(sizeWas, E0.size * 1.25, cross) * (1 + 0.055 * hop);
      eyes[i].scale.set(size, size, size);
    }
    const Sl = form.seal;
    sealAt.set(...Sl.at).applyMatrix4(bones[Sl.bone]);
    bones[Sl.bone].decompose(p, q, s3);
    sealTurn.setFromEuler(e.set(Sl.pitch, Sl.yaw, 0)).premultiply(q);
    lerp3(seal.position, sealWas, sealAt, cross);
    seal.position.z += 0.035 * arc * (1 - clamp(sp));
    seal.quaternion.copy(sealTurnWas).slerp(sealTurn, cross);
    seal.rotateZ(hop * 0.22);
    const arrive = arriving ? smooth(presence * 2.4) : 1;
    seal.scale.setScalar(max(0.001, mix(sealSizeWas, Sl.size, cross) * arrive));
    fitFace();
    heartAt.set(...form.heart);
    lerp3(heart.position, heartWas, heartAt, cross);
    heart.scale.setScalar(max(0.001, mix(heartSizeWas, form.heartSize, cross) * arrive * (1 + 0.25 * hop + 0.03 * sin(t * 2.2) + 0.12 * live.voice)));
    heart.rotation.y = t * 0.7;

    // Expression.
    const look = form.look;
    const blinkAt = (t * 0.37 + 0.2) % 1;
    const blink = f.reduced ? 0 : sin(PI * clamp((blinkAt - 0.955) / 0.045)) * (f.mood === 'approved' || f.mood === 'unbound' ? 0 : 1);
    const ow = open.to(look.open * (1 + 0.12 * live.beat), dt);
    const sm = smile.to(look.smile, dt);
    const sl = slant.to(look.slant, dt);
    const ro = round.to(look.round, dt);
    const pu = pupil.to(look.pupil, dt);
    const mi = mint.to(form === forms[5] ? 1 : 0, dt);
    const am = amber.to(form === forms[4] ? 1 : 0, dt);
    const di = dim.to(form === forms[6] ? 1 : 0, dt);
    tone.copy(gold0).lerp(amber0, am).lerp(mint0, mi);
    for (let i = 0; i < 2; i++) {
      const u = (eyes[i].material as ShaderMaterial).uniforms;
      u.open.value = max(0.04, ow * (1 - blink));
      u.smile.value = sm;
      u.slant.value = sl;
      u.round.value = ro;
      u.pupil.value = pu;
      u.fade.value = arriving ? smooth(presence * 4) : 1;
      const think = f.reduced ? Number(f.mood === 'thinking') : f.weight.thinking;
      u.gaze.value.set(
        f.look.yaw * 0.28 + think * 0.2 * sin(t * 2.1),
        -f.look.pitch * 0.35 - think * 0.16,
      );
      u.iris.value.copy(tone);
    }

    // ── Light ─────────────────────────────────────────────────────────────────────────────────
    const pulse = am * (0.5 + 0.5 * sin(t * 3.9)) * 0.5 + 0.7 * live.voice;
    shared.uHeart.value.copy(heart.position);
    shared.uFace.value.addVectors(eyes[0].position, eyes[1].position).multiplyScalar(0.5);
    shared.uGlow.value.copy(gold0).lerp(amber0, am).lerp(mint0, mi * 0.5);
    shared.uLevel.value = mix(0.68, 1.35, f.night) * (1 + pulse + 0.8 * hop) * mix(1, 0.12, di);
    rimGold.emissiveIntensity = 0.18 + f.night * 0.48;
    shared.uNight.value = f.night;
    shared.uDim.value = di;
    shared.uMint.value = mi;
    shared.uWave.value = jump ? 3 : max(0, live.age - 0.53) * 1.5;
    shell.emissive.copy(tone);
    shell.emissiveIntensity = mix(1.15, 1.7, f.night) * (1 + 0.5 * pulse) * mix(1, 0.15, di);
    (halo.material as { opacity: number; color: Color }).opacity = mix(0.35, 0.6, f.night) * mix(1, 0.1, di) * arrive;
    (halo.material as { color: Color }).color.copy(tone);

    const eu = (enso.material as ShaderMaterial).uniforms;
    eu.sweep.value = clamp(clock / 0.24);
    eu.level.value = !quiet && form.free ? smooth(clock / 0.05) * (1 - smooth((clock - 0.235) / 0.31)) * 0.74 : 0;
    eu.tint.value.copy(tone).multiplyScalar(0.9);
    enso.visible = eu.level.value > 0.01;
    enso.rotation.z = clock * 0.8;
    flash.position.copy(heart.position);
    (flash.material as { opacity: number }).opacity = quiet ? 0 : 0.6 * hop;
    flash.visible = !quiet && hop > 0.01;

    rig.visible = presence > 0.004;
  }

  return { root, update };
}
