import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Euler, ExtrudeGeometry,
  Float32BufferAttribute, Group, LatheGeometry, MathUtils, Matrix4, Mesh, MeshBasicMaterial, Path, Quaternion,
  ShaderMaterial, Shape, SphereGeometry, Sprite, TubeGeometry, Vector2, Vector3,
} from 'three';
import { glow, TONE, type Candidate } from '../kit';
import { Engraving, Hair, Shade, Skin, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import { light, type Gesture } from './instrument';
import { perform } from './perform';
import type { Finish } from './projection';
import { sculpt } from './sculpt';

/**
 * Cross Section. The coat is cut open along its wrap seam. Behind the cut is a real
 * interior, 15 cm deep: living room, reading room and drawing office, one stair
 * through all three. Everything inside is lit by its own three lamps.
 */

const FLOOR = [1.0, 1.135, 1.27, 1.412] as const;
const BACK = -.056, WEST = -.095;
const SIDES = 80, ROWS = 49;
const smooth = MathUtils.smoothstep;

// ---------------------------------------------------------------- the cut

/** Below 1 is open. A leaf whose upper edge follows the slope of the collar. */
function gate(x: number, y: number) {
  const t = limit((y - .985) / .42);
  const u = (x - .03 - .026 * t) / (.094 - .036 * t);
  const crest = 1.387 + .24 * (x - .05);
  const v = y > 1.195 ? (y - 1.195) / (crest - 1.195) : (1.195 - y) / .209;
  return u ** 4 + v ** 4;
}
const GATE = /* glsl */ `
  float gate(vec2 p) {
    float t = clamp((p.y - .985) / .42, 0., 1.);
    float u = (p.x - .03 - .026*t) / (.094 - .036*t);
    float crest = 1.387 + .24*(p.x - .05);
    float v = p.y > 1.195 ? (p.y - 1.195)/(crest - 1.195) : (1.195 - p.y)/.209;
    u *= u; v *= v;
    return u*u + v*v;
  }`;

/** The coat as cut, sampled at any height so the house fits inside this exact garment. */
function garment(coat: BufferGeometry) {
  const p = coat.getAttribute('position').array;
  function ring(y: number, inset = 0): Vector3[] {
    let row = 0;
    while (row < ROWS - 2 && p[(row + 1) * SIDES * 3 + 1] < y) row++;
    const a = row * SIDES * 3, b = a + SIDES * 3;
    const k = limit((y - p[a + 1]) / (p[b + 1] - p[a + 1]));
    return Array.from({ length: SIDES }, (_, i) => {
      const x = MathUtils.lerp(p[a + i * 3], p[b + i * 3], k);
      const z = MathUtils.lerp(p[a + i * 3 + 2], p[b + i * 3 + 2], k);
      const s = 1 - inset / Math.hypot(x, z);
      return new Vector3(x * s, y, z * s);
    });
  }
  function front(x: number, y: number) {
    const r = ring(y);
    for (let i = -20; i < 20; i++) {
      const a = r[(i + SIDES) % SIDES], b = r[(i + 1 + SIDES) % SIDES];
      if (a.x <= x && b.x >= x) return MathUtils.lerp(a.z, b.z, (x - a.x) / Math.max(1e-6, b.x - a.x));
    }
    return .06;
  }
  const plan = (y: number) => ring(y, .009).map(v => {
    // Leave the top of the sleeve its own space beside the upper rooms.
    v.x = MathUtils.clamp(v.x, WEST, .131 - .018 * smooth(y, 1.29, 1.38));
    v.z = Math.max(BACK, v.z);
    return v;
  });
  return { front, plan };
}
type Garment = ReturnType<typeof garment>;

/** The edge of the opening, stepped inwards by `inset` and set back by `depth`. */
function contour(coat: Garment, inset: number, depth: number, count = 128) {
  return Array.from({ length: count }, (_, i) => {
    const a = i / count * 2 * pi, dx = cos(a), dy = sin(a);
    let lo = 0, hi = .26;
    for (let n = 0; n < 22; n++) {
      const mid = (lo + hi) / 2;
      if (gate(.038 + dx * mid, 1.19 + dy * mid) < 1) lo = mid; else hi = mid;
    }
    let x = .038 + dx * lo, y = 1.19 + dy * lo;
    const e = .0005;
    const gx = gate(x + e, y) - gate(x - e, y), gy = gate(x, y + e) - gate(x, y - e);
    const g = Math.hypot(gx, gy) || 1;
    x -= gx / g * inset;
    y -= gy / g * inset;
    return new Vector3(x, y, coat.front(x, y) - depth + .0012);
  });
}

// ---------------------------------------------------------------- the house

const wood = 0x7a4a2a, dark = 0x4b2a19, plum = 0x4a2b26, linen = 0xe6cfa9, oat = 0xc9a678;
const brass = 0xd09a4c, paper = 0xfff0cf, leaf = 0x7d7a4a, clay = 0xb8663d;

/** What a surface does with light: plain, a lampshade 1–3, a gilded edge, a stair tread. */
const PLAIN = 0, GILT = 4, TREAD = 5, PANEL = 6;

/** One buffer for everything inside the coat, so a whole house costs one draw. */
function joiner() {
  const position: number[] = [], normal: number[] = [], colour: number[] = [], info: number[] = [];
  const tint = new Color(), m = new Matrix4(), q = new Quaternion(), e = new Euler(), one = new Vector3(1, 1, 1);
  let room = 0;
  function put(source: BufferGeometry, hex: number, kind = PLAIN, step = 0, edge?: number) {
    const g = source.index ? source.toNonIndexed() : source;
    const p = g.getAttribute('position').array, n = g.getAttribute('normal').array;
    for (let i = 0; i < p.length; i += 3) {
      position.push(p[i], p[i + 1], p[i + 2]);
      normal.push(n[i], n[i + 1], n[i + 2]);
      const side = edge !== undefined && Math.abs(n[i + 1]) < .5;
      tint.setHex(side ? edge : hex);
      colour.push(tint.r, tint.g, tint.b);
      info.push(room, side ? GILT : kind, step);
    }
    if (g !== source) g.dispose();
    source.dispose();
  }
  const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
    m.compose(new Vector3(x, FLOOR[room] + y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
  return {
    put,
    enter(n: number) { room = n; },
    /** x and z are the centre, y is the underside above this room's floor. */
    box(hex: number, x: number, y: number, z: number, w: number, h: number, d: number,
      { kind = PLAIN as number, step = 0, rx = 0, ry = 0, rz = 0 } = {}) {
      put(new BoxGeometry(w, h, d).applyMatrix4(at(x, y + h / 2, z, rx, ry, rz)), hex, kind, step);
    },
    turn(hex: number, x: number, y: number, z: number, profile: [number, number][], kind = PLAIN, rx = 0, rz = 0) {
      put(new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), 18).applyMatrix4(at(x, y, z, rx, 0, rz)), hex, kind);
    },
    /** Points are in the room: height is above its floor. */
    rod(hex: number, r: number, kind: number, ...points: Point[]) {
      const path = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y + FLOOR[room], z)));
      put(new TubeGeometry(path, points.length === 2 ? 1 : points.length * 4, r, 5), hex, kind);
    },
    build() {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(position, 3));
      g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
      g.setAttribute('colour', new Float32BufferAttribute(colour, 3));
      g.setAttribute('info', new Float32BufferAttribute(info, 3));
      return g;
    },
  };
}

const TREADS = 13;
const FLIGHTS = [[-.048, .022], [.027, .095]] as const;
const STAIR_Z = .043;
/** A point on the stair. 0 is the lowest tread, 1 the drawing-office floor. */
function stairAt(s: number, out: Vector3) {
  const k = limit(s) * 1.9999, f = Math.floor(k), t = k - f;
  const [from, to] = FLIGHTS[f];
  return out.set(MathUtils.lerp(from, to, t), MathUtils.lerp(FLOOR[f], FLOOR[f + 1], t) + .008, STAIR_Z);
}

const LAMPS = [
  new Vector3(.019, FLOOR[0] + .052, -.014),
  new Vector3(.024, FLOOR[1] + .087, -.006),
  new Vector3(.05, FLOOR[2] + .076, .004),
];

function house(coat: Garment) {
  const j = joiner();

  // Panelled shell, wound to face inwards. It follows the coat, then squares off at the back.
  for (let room = 0; room < 3; room++) {
    j.enter(room);
    const levels = 6, at: number[] = [], index: number[] = [];
    for (let k = 0; k <= levels; k++) {
      const y = MathUtils.lerp(room ? FLOOR[room] : .982, FLOOR[room + 1], k / levels);
      coat.plan(y).forEach((v, i) => {
        at.push(v.x, v.y, v.z);
        if (k === levels) return;
        const a = k * SIDES + i, b = k * SIDES + (i + 1) % SIDES;
        index.push(a, b + SIDES, b, a, a + SIDES, b + SIDES);
      });
    }
    const shell = new BufferGeometry();
    shell.setAttribute('position', new Float32BufferAttribute(at, 3));
    shell.setIndex(index);
    shell.computeVertexNormals();
    j.put(shell, wood, PANEL);
  }

  // Floors take the exact plan of the coat at their height, with a well for the stair.
  FLOOR.forEach((y, i) => {
    j.enter(Math.min(i, 2));
    const outline = new Shape(coat.plan(y).map(v => new Vector2(v.x, -v.z)));
    if (i === 1 || i === 2) {
      const end = FLIGHTS[i - 1][1], well = new Path();
      well.moveTo(end - .05, -.026);
      well.lineTo(end - .001, -.026);
      well.lineTo(end - .001, -.061);
      well.lineTo(end - .05, -.061);
      well.closePath();
      outline.holes.push(well);
    }
    const depth = i ? .0052 : .017;
    const slab = new ExtrudeGeometry(outline, { depth, bevelEnabled: false });
    slab.rotateX(-pi / 2).translate(0, y - depth, 0);
    j.put(slab, 0x8d5a33, PLAIN, 0, brass);
  });

  // The cut itself: three laminations of cloth, canvas and veneer, each with a gilded arris.
  j.enter(1);
  const layers = [[0, 0], [0, .0045], [.0032, .0045], [.0032, .0095], [.0062, .0095], [.0062, .02]]
    .map(([inset, depth]) => contour(coat, inset, depth));
  layers.slice(1).forEach((inner, k) => {
    const outer = layers[k], n = outer.length, at: number[] = [], index: number[] = [];
    for (const v of [...outer, ...inner]) at.push(v.x, v.y, v.z);
    for (let i = 0; i < n; i++) {
      const b = (i + 1) % n;
      index.push(i, b, b + n, i, b + n, i + n);
    }
    const band = new BufferGeometry();
    band.setAttribute('position', new Float32BufferAttribute(at, 3));
    band.setIndex(index);
    band.computeVertexNormals();
    j.put(band, [plum, plum, oat, oat, dark][k]);
  });
  [[0, .0014], [2, .0007], [4, .0006]].forEach(([layer, r]) =>
    j.put(new TubeGeometry(new CatmullRomCurve3(layers[layer], true), 112, r, 5, true), brass, GILT));

  // Stair. Open risers, so each room can be seen through it.
  FLIGHTS.forEach(([from, to], f) => {
    j.enter(f);
    const rise = FLOOR[f + 1] - FLOOR[f], run = to - from;
    for (let i = 0; i < TREADS; i++) {
      const t = (i + .5) / TREADS;
      j.box(oat, from + run * t, rise * (i + 1) / TREADS - .0034, STAIR_Z, run / TREADS + .0032, .0026, .029,
        { kind: TREAD, step: (f + t) / 2 });
    }
    for (const z of [STAIR_Z - .0125, STAIR_Z + .0125]) {
      j.rod(dark, .0011, PLAIN, [from, .001, z], [to, rise - .006, z]);
    }
    const z = STAIR_Z + .0142;
    j.rod(brass, .0008, GILT, [from, .03, z], [to, rise + .028, z]);
    for (const t of [0, .25, .5, .75, 1]) {
      const x = from + run * t, y = rise * t;
      j.rod(brass, .00045, GILT, [x, y, z], [x, y + .03, z]);
    }
  });

  const books = (x: number, y: number, z: number, count: number, seed: number) => {
    const spines = [clay, linen, leaf, 0x8f3f2c, oat, 0x5d4a52];
    for (let i = 0; i < count; i++) {
      const h = .0095 + .0036 * Math.abs(sin(i * 5.1 + seed));
      j.box(spines[(i * 5 + seed) % 6], x + i * .0031, y, z, .0025, h, .007, { rz: i % 5 === 4 ? .16 : 0 });
    }
  };
  const shelf = (x: number, y: number, w: number, tiers: number) => {
    const z = BACK + .006, h = tiers * .0175;
    for (const s of [-1, 1]) j.box(dark, x + s * w / 2, y, z, .0016, h, .011);
    for (let i = 0; i <= tiers; i++) j.box(dark, x, y + i * .0175 - .0008, z, w + .0016, .0016, .011);
    for (let i = 0; i < tiers; i++) books(x - w / 2 + .003, y + .0008 + i * .0175, z + .001, Math.floor(w / .0031) - 2 - (i % 2) * 2, i + tiers);
  };
  const cushion = (hex: number, x: number, y: number, z: number, r: number, rx: number, rz: number) => {
    const g = new SphereGeometry(1, 12, 8).scale(r, r * .86, r * .38);
    g.rotateX(rx).rotateZ(rz).translate(x, FLOOR[Math.round(y)] + (y % 1), z);
    j.put(g, hex);
  };

  // Ground: a sofa to come home to, under the long shelf.
  j.enter(0);
  j.box(0x9c5338, .052, 0, -.008, .094, .0012, .056);
  j.box(linen, .066, .006, -.029, .066, .011, .026);
  j.box(linen, .066, .016, -.041, .066, .016, .007, { rx: -.14 });
  for (const s of [-1, 1]) {
    j.box(linen, .066 + s * .034, .006, -.029, .006, .0185, .027);
    j.box(dark, .066 + s * .03, 0, -.02, .002, .006, .002);
    j.box(0xf3dfbd, .066 + s * .0155, .017, -.027, .0295, .0045, .022);
  }
  cushion(clay, .047, .027, -.032, .0085, -.3, .2);
  cushion(oat, .084, .027, -.032, .008, -.3, -.25);
  j.box(wood, .019, .0165, -.017, .023, .002, .02);
  for (const s of [-1, 1]) for (const d of [-1, 1]) j.box(dark, .019 + s * .0095, 0, -.017 + d * .008, .0014, .017, .0014);
  j.box(paper, .0135, .0185, -.012, .008, .0014, .0055, { ry: .2 });
  j.box(clay, .0135, .0199, -.012, .007, .0014, .005, { ry: -.15 });
  j.turn(brass, .021, .0185, -.018, [[.0052, 0], [.0052, .001], [.0012, .003], [.001, .03]]);
  j.turn(paper, .021, .046, -.018, [[.0132, 0], [.0128, .0032], [.0098, .0075], [.005, .0105], [0, .0114]], 1);
  shelf(.066, .058, .064, 2);
  shelf(-.05, .012, .034, 5);

  // Middle: the armchair kept for a guest, and a branch in flower.
  j.enter(1);
  j.box(0x74553c, .028, 0, -.012, .062, .0012, .044);
  j.box(oat, .031, .008, -.018, .027, .009, .025, { ry: -.32 });
  j.box(oat, .035, .013, -.031, .029, .027, .006, { rx: -.24, ry: -.32 });
  j.box(0xe8cb9d, .0305, .0165, -.017, .0215, .005, .021, { ry: -.32 });
  for (const s of [-1, 1]) {
    const x = .031 + s * .0145, z = -.018 + s * .005;
    j.box(oat, x, .008, z, .0048, .0155, .0255, { ry: -.32 });
    j.box(dark, x - .002, 0, z + .009, .0018, .009, .0018);
  }
  j.turn(dark, -.012, 0, -.024, [[.008, 0], [.0075, .0015], [.0015, .003], [.0013, .02], [.0125, .0215], [.0125, .0235], [0, .0236]]);
  j.turn(0xe9d9c0, -.012, .0236, -.024, [[.003, 0], [.0052, .004], [.0046, .009], [.0018, .013], [.0026, .016]]);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, r = .009 + .0024 * (i % 3), h = .058 + .0052 * (i % 4);
    const tip: Point = [-.012 + r * 1.35 * cos(a), h, -.024 + r * sin(a)];
    j.rod(dark, .00042, PLAIN, [-.012, .038, -.024], [-.012 + r * .4 * cos(a), .049, -.024 + r * .4 * sin(a)], tip);
    for (let k = 0; k < 4; k++) {
      const b = k * 2.1 + i;
      j.put(new SphereGeometry(.0017 + .0004 * (k % 2), 6, 4).translate(tip[0] + .0036 * cos(b),
        FLOOR[1] + h - k * .0045, tip[2] + .0032 * sin(b)), k % 2 ? 0xffe3c4 : 0xf0a884);
    }
  }
  j.rod(brass, .0005, PLAIN, [.024, .13, -.006], [.024, .1, -.006]);
  j.turn(paper, .024, .088, -.006, [[.0165, 0], [.015, .004], [.0095, .0085], [.003, .0112], [0, .0118]], 2);
  // A window onto the evening, set into the panelling.
  j.box(0x31465c, .072, .04, BACK + .002, .038, .046, .002);
  for (const x of [.053, .072, .091]) j.box(oat, x, .039, BACK + .0036, .0018, .048, .003);
  for (const y of [.039, .063, .0855]) j.box(oat, .072, y, BACK + .0036, .0398, .0018, .003);
  shelf(-.055, .012, .034, 5);
  j.box(0xc98a4c, -.012, .072, BACK + .002, .024, .03, .002);
  j.box(paper, -.012, .075, BACK + .0034, .018, .024, .0008);
  j.box(clay, -.013, .079, BACK + .0042, .008, .012, .0006);

  // Top: the drawing office, with today's plan pinned to the board.
  j.enter(2);
  const tilt = .5;
  j.box(paper, .047, .034, -.012, .044, .0012, .029, { rx: tilt });
  j.box(wood, .047, .0318, -.0125, .049, .0024, .033, { rx: tilt });
  const line = (x: number, d: number, w: number, l: number) =>
    j.box(0x7b4a25, x, .0353 - d * sin(tilt), -.0116 + d * cos(tilt), w, .0004, l, { rx: tilt });
  for (const d of [-.009, -.003, .008]) line(.047, d, .034, .0006);
  for (const x of [.032, .04, .047, .054, .062]) line(x, .002, .0006, .012);
  for (const s of [-1, 1]) {
    j.rod(dark, .0011, PLAIN, [.047 + s * .02, 0, .004], [.047 + s * .02, .034, -.014]);
    j.rod(dark, .0011, PLAIN, [.047 + s * .02, 0, -.03], [.047 + s * .02, .03, -.008]);
  }
  j.rod(dark, .0009, PLAIN, [.027, .01, -.022], [.067, .01, -.022]);
  j.turn(oat, .014, 0, -.004, [[.0068, 0], [.006, .001], [.001, .002], [.001, .0215], [.0085, .023], [.0085, .0255], [0, .0262]]);
  j.rod(brass, .0007, PLAIN, [.071, .036, -.024], [.0795, .064, -.02], [.0785, .069, -.018]);
  j.rod(brass, .0007, PLAIN, [.0785, .069, -.018], [.053, .09, .001]);
  j.turn(paper, .05, .076, .004, [[.0128, 0], [.0115, .0045], [.0055, .0105], [.0022, .014], [0, .0143]], 3, .12, .2);
  shelf(.016, .03, .036, 4);
  // An arched door out to the terrace of the shoulder.
  const door = new Shape();
  door.moveTo(-.014, 0); door.lineTo(-.014, .058); door.absarc(0, .058, .014, pi, 0, true); door.lineTo(.014, 0);
  j.put(new ExtrudeGeometry(door, { depth: .002, bevelEnabled: false }).translate(.088, FLOOR[2], BACK), 0x38424f);
  j.rod(brass, .0007, GILT, ...Array.from({ length: 13 }, (_, i): Point => {
    const a = pi * i / 12;
    return [.088 - .0145 * cos(a), .058 + .0145 * sin(a), BACK + .003];
  }));
  for (const s of [-1, 1]) j.rod(brass, .0007, GILT, [.088 + s * .0145, 0, BACK + .003], [.088 + s * .0145, .058, BACK + .003]);
  return j.build();
}

function interior(finish: Finish) {
  const uniforms = {
    toRig: finish.shared.toRig, top: finish.shared.top, dusk: finish.shared.dusk,
    lamp: { value: LAMPS },
    power: { value: new Vector3(1, 1, 1) },
    walker: { value: new Vector3() },
    climb: { value: 0 }, stair: { value: 0 }, trail: { value: 0 },
    stairTint: { value: new Color(TONE.light) },
    rim: { value: new Color(TONE.light) },
  };
  const material = new ShaderMaterial({
    uniforms,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      attribute vec3 colour, info;
      varying vec3 p, n, tint, eye, code;
      varying float level;
      void main() {
        p = position; n = normal; tint = colour; code = info;
        eye = (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz;
        level = (toRig * modelMatrix * vec4(position, 1.)).y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 lamp[3], power, walker, stairTint, rim;
      uniform float top, dusk, climb, stair, trail;
      varying vec3 p, n, tint, eye, code;
      varying float level;
      float hash(float x) { return fract(sin(x * 91.7) * 4375.5); }
      vec3 shine(vec3 at, vec3 N, vec3 V, float reach) {
        vec3 d = at - p;
        float r = length(d);
        vec3 L = d / r;
        float wrap = clamp((dot(N, L) + .28) / 1.28, 0., 1.);
        float gloss = pow(max(0., dot(N, normalize(L + V))), 38.) * .32;
        float fall = 1. / (1. + r*r / (reach*reach));
        return vec3(wrap * fall, gloss * fall, fall);
      }
      void main() {
        if (level > top) discard;
        vec3 V = normalize(eye - p), N = normalize(n);
        int room = int(code.x + .5), kind = int(code.y + .5);
        if (dot(N, V) < 0.) {
          if (kind == 6) discard;
          N = -N;
        }
        vec3 warm = vec3(1., .66, .31);
        vec3 base = tint;
        float ground = room == 0 ? ${FLOOR[0].toFixed(3)} : room == 1 ? ${FLOOR[1].toFixed(3)} : ${FLOOR[2].toFixed(3)};
        if (kind == 6) {
          // Vertical walnut boards with a shadow gap, quarter-sawn figure in each.
          float q = (abs(N.z) > abs(N.x) ? p.x : p.z) / .0105;
          float id = floor(q), f = fract(q), w = fwidth(q);
          float gap = 1. - smoothstep(.04, .07 + w, min(f, 1. - f));
          float grain = .5 + .5*sin(f*17. + 2.6*sin(p.y*60. + id*7.) + id*3.);
          base *= (.52 + .3*hash(id + code.x*13.)) * (.84 + .22*grain*(1. - smoothstep(.1, .5, w))) * (1. - .62*gap);
        }
        // Each room keeps its lamp. A little spills up and down the stairwell.
        vec3 lit = vec3(0.);
        float gloss = 0., home = 0.;
        for (int i = 0; i < 3; i++) {
          float own = i == room ? 1. : .07;
          float lvl = i == 0 ? power.x : i == 1 ? power.y : power.z;
          vec3 s = shine(lamp[i], N, V, .044);
          float under = i == 0 ? 1. : .5 + .5*smoothstep(-.012, .012, lamp[i].y - p.y);
          lit += warm * s.x * lvl * own * 2.35 * under;
          gloss += s.y * lvl * own;
          home += lvl * own;
        }
        float h = p.y - ground;
        float corner = smoothstep(0., .017, h) * .4 + .6;
        corner *= .62 + .38*smoothstep(0., .02, p.z + .056);
        corner *= .66 + .34*smoothstep(.142, .108, h);
        lit += warm * home * .2 + vec3(.045, .036, .05);
        lit *= corner;
        vec3 s = shine(walker, N, V, .024);
        lit += stairTint * s.x * stair * 1.5;
        vec3 c = base * lit + warm * gloss * .5;
        if (kind >= 1 && kind <= 3) {
          float lvl = kind == 1 ? power.x : kind == 2 ? power.y : power.z;
          float facing = abs(dot(N, V));
          c = mix(vec3(.2, .11, .05), mix(vec3(1., .57, .2), vec3(1., .88, .62), facing) * 1.25, clamp(lvl, 0., 1.)) * (.4 + .6*max(.3, lvl));
        }
        if (kind == 4) c = rim * (.42 + .4*home*.5 + .35*pow(1. - abs(dot(N, V)), 2.)) + base*lit*.3;
        if (kind == 5) {
          float d = code.z - climb;
          float on = exp(-d*d*620.) + trail * .4 * smoothstep(.02, -.02, d);
          c += stairTint * stair * on * 1.35 + base * warm * (.2 + .5*home);
          if (N.z > .5 && abs(n.y) < .5) c += warm * (.1 + .26*home);
        }
        c += vec3(1., .82, .54) * exp(-abs(top - level) * 190.) * .9;
        gl_FragColor = vec4(c * (1. - .06*dusk), 1.);
        #include <colorspace_fragment>
      }`,
  });
  return { material, uniforms };
}

// ---------------------------------------------------------------- the coat

/** Dense plum wool. The hologram shows only where the cloth turns, as fine gold sections. */
function wool(finish: Finish, drift: { value: Vector3 }, hang: boolean, open: boolean, trim = false) {
  return new ShaderMaterial({
    uniforms: { ...finish.shared, drift },
    side: DoubleSide,
    defines: { ...(hang && { HANG: 1 }), ...(open && { OPEN: 1 }), ...(trim && { TRIM: 1 }) },
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      uniform vec3 drift;
      varying vec3 rig, local, viewN, eye;
      void main() {
        vec3 q = position;
        #ifdef HANG
          float fall = clamp((.96 - q.y) / .64, 0., 1.);
          fall *= fall;
          q.xz += drift.xz * fall;
          q.x += .007 * fall * sin(drift.y + q.z*9.);
          q.z += .009 * fall * sin(drift.y*.8 + q.x*11.);
        #endif
        vec4 p = modelViewMatrix * vec4(q, 1.);
        rig = (toRig * modelMatrix * vec4(q, 1.)).xyz;
        local = position;
        viewN = normalMatrix * normal;
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float top, clock, dusk, voice;
      varying vec3 rig, local, viewN, eye;
      ${GATE}
      void main() {
        if (rig.y > top) discard;
        float ajar = 9.;
        #ifdef OPEN
          if (local.z > 0.) {
            ajar = gate(local.xy);
            if (ajar < 1.) discard;
          }
        #endif
        #if defined(HANG) && !defined(OPEN) && !defined(TRIM)
          // The root of the collar passes behind the coat. Keep it out of the top room.
          if (!gl_FrontFacing && local.y < 1.413) discard;
        #endif
        vec3 n = normalize(viewN), v = normalize(eye);
        if (dot(n, v) < 0.) n = -n;
        float facing = clamp(dot(n, v), 0., 1.);
        float graze = pow(1. - facing, 2.6);
        #if !defined(HANG)
          // Sleeves grow out of the shoulder and elbow without an outlined cap.
          graze *= smoothstep(-.02, .22, local.y);
          facing = mix(1., facing, smoothstep(-.02, .2, local.y));
        #endif
        float key = max(0., dot(n, normalize(vec3(-.62, .66, .42))));
        float back = pow(max(0., dot(n, normalize(vec3(.92, .3, -.1)))), 2.);
        vec3 gilt = vec3(1., .63, .25);
        #ifdef TRIM
          vec3 c = vec3(1., .56, .18) * (.5 + .4*key + .3*graze + .3*voice);
        #else
          // Twill, with a long nap that catches light at the edges.
          float a = (local.x*.8 + local.y + local.z*.6) * 620.;
          float twill = mix(.5 + .5*sin(a), .5, smoothstep(.8, 2.6, fwidth(a)));
          float nap = .5 + .5*sin(local.x*83. + 4.*sin(local.y*31.)) * sin(local.y*57. + local.z*41.);
          vec3 cloth = vec3(.030, .0112, .0078) * (.8 + .28*twill + .16*nap);
          vec3 c = cloth * (.38 + 1.45*key*key + .5*back);
          c += vec3(.42, .16, .06) * (.2*graze + .06*pow(1. - facing, 1.2)*key);
          c += gilt * .62 * pow(1. - facing, 5.5);
          float q = (rig.y + .1*rig.z + .0014*sin(rig.x*31.)) / .0125;
          float w = max(.001, fwidth(q)), d = abs(fract(q) - .5);
          float section = exp(-d*d / (.0022 + .3*w*w)) * .055 / sqrt(.0022 + .3*w*w);
          section = mix(section, .1, smoothstep(.3, .9, w));
          float sweep = exp(-70. * pow(abs(fract(.06*clock - rig.y*.4) - .5), 2.));
          c += gilt * section * (.006 + .2*graze + .03*back + .045*sweep + .022*key*key);
          // Lamplight leaks over the lip of the cut.
          c += gilt * .07 * exp(-max(0., ajar - 1.) * 2.6);
          c += vec3(.055, .04, .09) * dusk * graze;
          if (!gl_FrontFacing) c *= .6;
        #endif
        c += vec3(1., .82, .54) * exp(-abs(top - rig.y) * 190.) * .9;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- the head

/** Unruly silver-gold curls, a close beard, and brows with some opinion in them. */
function likeness(head: Group, finish: Finish) {
  const pen = new Engraving();
  const bust = sculpt('armillary', pen);
  const { skull, height } = bust;
  const noise = (n: number) => { const s = sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  const hairline = (a: number) => {
    const arc = Math.abs(a), temple = bell((arc - .9) / .22);
    return 84 + 19 * bell((arc - pi) / .7) + 112 * limit((cos(a) + .24) / 1.06) + 46 * bell((arc - 1.55) / .35)
      + 13 * temple + 3 * sin(a * 5 - .2);
  };
  const crown = (a: number, v: number, lift: number): Point => {
    const h = hairline(a), th = v * pi / 2;
    const y = h + (height - h) * sin(th);
    const [x, , z] = skull(a, y);
    const r = lift * cos(th);
    return [x + r * sin(a), y + lift * sin(th), z + r * cos(a)];
  };
  pen.patch(Hair, 96, 20, (u, v) => crown((u * 2 - 1) * pi, v, 1 + 7 * (1 - (1 - v) ** 5)
    + 1.4 * sin(u * 82) * sin(v * 21 + u * 30) * (1 - v)), 70, true);

  const n = new Vector3(), t = new Vector3(), b = new Vector3(), up = new Vector3(0, 1, 0);
  const curls = 272;
  for (let i = 0; i < curls; i++) {
    // Equal-area rows from the hairline to the crown, denser in front.
    const s = (i + .5) / curls;
    const v = Math.asin(Math.min(1, s ** .92)) / (pi / 2) * .97;
    let a = (i * 2.39996) % (2 * pi) - pi;
    a += .15 * sin(a);
    const th = v * pi / 2;
    n.set(sin(a) * cos(th), sin(th) * .95 + .08, cos(a) * cos(th)).normalize();
    t.crossVectors(up, n);
    if (t.lengthSq() < .01) t.set(1, 0, 0);
    t.normalize();
    b.crossVectors(n, t);
    const arc = Math.abs(a), ear = smooth(arc, .9, 1.4) * (1 - v) ** 2;
    if (ear > .6 && arc < 2) continue;
    // Cropped closer down the nape.
    const nape = smooth(arc, 1.6, 2.2) * (1 - v) ** 1.5;
    const c = crown(a, v, (6.5 + 2.2 * noise(i)) * (1 - .6 * nape));
    const front = limit(cos(a)) * (1 - v);
    const r = 3.2 + 2.6 * noise(i + 9) * (1 - .7 * bell((Math.abs(a) - 1.5) / .42)) + front;
    const reach = (15 + 13 * noise(i + 14) + 5 * front) * (1 - .7 * ear);
    // Comb outward from a crown whorl, then let every lock disagree a little.
    const heading = -1.57 + (noise(i + 21) - .5) * 2.1 + .5 * sin(a);
    const turn = (noise(i + 4) > .45 ? 1 : -1) * (.95 + .6 * noise(i + 2)) * 2 * pi;
    const start = noise(i + 31) * 6.28;
    const wisp = i % 5 === 0 && ear < .2;
    const path = Array.from({ length: 10 }, (_, k): Point => {
      const f = k / 9, w = start + turn * f, q = r * (.7 + .75 * f) * (wisp ? 1.25 : 1);
      const along = reach * (f - .42), dx = along * cos(heading), dy = along * sin(heading);
      const out = (1 - .65 * nape) * ((wisp ? 4 : 1) + 6.5 * sin(pi * f * .8) + 2.6 * sin(w * 1.1));
      const droop = (1 - v) * 3 * f * (1 - ear);
      return [c[0] + t.x * (dx + q * cos(w)) + b.x * (dy + q * sin(w)) + n.x * out,
        c[1] + t.y * (dx + q * cos(w)) + b.y * (dy + q * sin(w)) + n.y * out - droop,
        c[2] + t.z * (dx + q * cos(w)) + b.z * (dy + q * sin(w)) + n.z * out];
    });
    // Silver starts at the temples. Those locks take the brighter skin of light.
    const silver = bell((Math.abs(a) - 1.35) / .5) * (1 - v) > .3 + .6 * noise(i + 77);
    pen.stroke(Hair, path, wisp ? .62 : 2.45, wisp ? .62 : 2.2, .36, [n.x, n.y, n.z], silver ? 3.5 : 3, wisp ? 13 : 11);
  }

  // Beard: short hairs that follow the jaw. It stops clean below the cheekbone and round the lips.
  for (let i = 0; i < 400; i++) {
    const a = (noise(i * 1.7 + 3) * 2 - 1) * 1.42, arc = Math.abs(a);
    const limitY = 57 + 62 * smooth(arc, .5, 1.36);
    const lip = i % 7 === 0 && arc < .5;
    const y = lip ? 79.5 + 7 * noise(i + 5) - 9 * arc : 32 + (limitY - 32) * noise(i * 2.3 + 11);
    if (!lip && arc < .34 && y > 53 && !(arc < .09 && y < 60)) continue;
    const [x, , z] = skull(a, y);
    const lean = Math.sign(a) * (lip ? 3.2 : 1.1), len = lip ? 3 : 4.4 + 2.4 * noise(i);
    const curl = 1.3 * (noise(i + 8) - .5);
    const [x2, , z2] = skull(a, y - len);
    pen.stroke(i % 7 ? Skin : Hair, [
      [x, y, z + .1], [(x + x2) / 2 + lean * .5 + sin(a) * 1.1 + curl, y - len * .5, (z + z2) / 2 + cos(a) * 1.1],
      [x2 + lean + sin(a) * 1.4, y - len, z2 + cos(a) * 1.4],
    ], .36, .36, .3, [sin(a), 0, cos(a)], 1, 3);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 20; i++) {
    const u = i / 19, x = s * (15 + 36 * u);
    // One brow sits higher than the other.
    const y = 149 + 5.5 * sin(pi * Math.min(1, u * 1.1)) - 5 * u * u + (s > 0 ? 1.5 : 0) + (i % 3 - 1) * 1.1;
    const root = bust.surface(x, y, .5);
    const tip = bust.surface(x + s * (4.6 + 2 * u), y + 3.3 - 4.8 * u, 1.3);
    pen.stroke(Shade, [root, [(root[0] + tip[0]) / 2, (root[1] + tip[1]) / 2 + .5, (root[2] + tip[2]) / 2 + .9], tip],
      .95, .8, .4, [0, 0, 1], 1, 5);
  }
  pen.mount(head, finish, 0, false);
  // The portrait is drawn with hair-fine sections. Halve the pitch for this sitter only.
  for (const node of head.children) if (node instanceof Mesh && node.material instanceof ShaderMaterial) {
    node.material.fragmentShader = node.material.fragmentShader.replace('/ 6.8)', '/ 3.3)')
      // Let the shadow between the curls stay dark, so each lock keeps its own edge.
      .replace('gl_FragColor = vec4(c', `if (kind > .5 && kind < 1.5) {
            c *= mix(.16, .92, smoothstep(.42, .97, sky)) * (.62 + .38*facing);
            c = c * vec3(.86, .8, .78) + vec3(1., .62, .28) * .1 * satin;
            if (code.y > 3.4 && code.y < 3.6) c = c * vec3(1.35, 1.5, 1.8) + pearl * (.05 + .12*sun);
          }
          gl_FragColor = vec4(c`);
  }
}

// ---------------------------------------------------------------- the performance

export function create(): Candidate {
  let act: (g: Gesture) => void = () => {};
  return perform({
    sitter: 'parallax', cut: 'mantle', finish: 'slice', anchor: 'orbit', hip: true,
    bearing: -.12, stride: .078, spacing: .0095, tone: 0x9a5a2c,
    headpiece(head, finish) {
      likeness(head, finish);
      return g => {
        const w = g.weight;
        // The body is turned to show the cut. Bring the eyes back to the person.
        head.rotation.y += .27 * w.listening + .2 * w.speaking + .24 * w['needs-you'] + .2 * w.approved;
        head.rotation.y += .1 * w.thinking;
        head.rotation.x += -.045 * (w.idle + w['needs-you'] + w.approved) + .07 * w.thinking - .075 * w.listening - .04 * w.speaking;
      };
    },
    fittings({ body, figure, finish }) {
      const drift = { value: new Vector3() };
      const coatMesh = body.children.find((c): c is Mesh<BufferGeometry> =>
        c instanceof Mesh && c.geometry.getAttribute('position').count === SIDES * ROWS)!;
      const cloths = {
        open: wool(finish, drift, true, true), torso: wool(finish, drift, true, false), sleeve: wool(finish, drift, false, false),
        seam: wool(finish, drift, true, false, true), cuff: wool(finish, drift, false, false, true),
        trousers: wool(finish, drift, false, false),
      };
      for (const node of body.children) {
        if (!(node instanceof Mesh)) continue;
        node.geometry.computeBoundingBox();
        const torso = node.geometry.boundingBox!.max.y > 1.3;
        const gilt = node.material === finish.hem;
        // The lining is a clone of the cloth. Only skin keeps the projected light.
        if (gilt) node.material = torso ? cloths.seam : cloths.cuff;
        else if (node.material !== finish.face) node.material = node === coatMesh ? cloths.open : torso ? cloths.torso : cloths.sleeve;
      }
      for (const node of figure.children) if (node instanceof Mesh) node.material = cloths.trousers;

      // Draw the stand of the collar in towards the neck.
      for (const node of body.children) {
        if (!(node instanceof Mesh) || node.geometry.boundingBox!.max.y < 1.3) continue;
        const at = node.geometry.getAttribute('position'), neck = node.material === finish.face;
        for (let i = 0; i < at.count; i++) {
          const y = at.getY(i), k = 1 - (neck ? .24 * bell((y - 1.452) / .032) : .15 * smooth(y, 1.435, 1.5));
          at.setXYZ(i, at.getX(i) * k, y, -.014 + (at.getZ(i) + .014) * k);
        }
        node.geometry.computeVertexNormals();
      }
      const coat = garment(coatMesh.geometry);
      const { material, uniforms } = interior(finish);
      body.add(new Mesh(house(coat), material));
      const halos = LAMPS.map((at, i) => {
        const halo = glow(TONE.light, [.1, .105, .1][i], .5);
        halo.position.copy(at);
        body.add(halo);
        return halo;
      });
      const orb = light(.013, TONE.amber);
      orb.children[0].scale.setScalar(5.6);
      body.add(orb);

      // What stays when he has gone: the outline of an unlit house, and one lamp going out.
      const memory = new Group();
      figure.parent!.add(memory);
      const wire = new MeshBasicMaterial({ color: TONE.brass, transparent: true, depthWrite: false, blending: AdditiveBlending });
      const trace = (points: Vector3[], closed: boolean, r: number) =>
        memory.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(points, closed), closed ? 120 : 24, r, 5, closed), wire));
      trace(contour(coat, 0, 0, 96), true, .0016);
      for (const y of FLOOR.slice(0, 3)) {
        const xs = Array.from({ length: 41 }, (_, i) => -.07 + i * .0045).filter(x => gate(x, y) < 1);
        trace(xs.map(x => new Vector3(x, y, coat.front(x, y) - .012)), false, .001);
      }
      trace(Array.from({ length: 12 }, (_, i) => stairAt(i / 11, new Vector3())), false, .0008);
      const last = glow(TONE.light, .2, 0);
      last.position.copy(LAMPS[2]);
      memory.add(last);

      const target = new Vector3(), from = LAMPS[2];
      const gold = new Color(TONE.light), mint = new Color(TONE.mint), amber = new Color(TONE.amber);
      let blown = 0, side = 0;

      let settled = false;
      act = g => {
        if (!settled) {
          // The rig adds its haze level with the shoulder blades, where it cuts through the cloth.
          // Tuck it between the back wall of the rooms and the back of the coat.
          for (const node of body.children) if (node instanceof Sprite && node.position.z < -.09) node.position.z = -.064;
          settled = true;
        }
        const w = g.weight, wait = w['needs-you'], live = !g.reduced;
        const breath = .5 + .5 * sin(g.t * 1.15);
        const phrase = live ? .5 + .5 * sin(g.t * 2.3) : .7;

        // A slow turn of the shoulder, wide enough for the far wall to slide behind the stair.
        const turn = -.27 * w.idle - .2 * w.listening - .36 * w.thinking - .23 * w.speaking - .4 * wait - .2 * w.approved - .5 * w.unbound;
        body.rotation.y += turn + (.17 * w.idle + .12 * w.thinking + .06 * w.speaking + .035 * w.listening) * sin(g.t * .62);
        g.yaw += .1 * w.idle * sin(g.t * .62 + 2.4);

        // The free hand. The other rests at the hip and holds the coat clear.
        const swing = g.right.z - .052;
        g.right.set(.292, .83, .05 + swing);
        const pose = (k: number, x: number, y: number, z: number) => g.right.lerp(target.set(x, y, z), k);
        pose(w.listening, .262, 1.0, .2);
        body.rotation.x += .025 * w.listening;
        pose(w.thinking, .285, .965, .185);
        pose(w.speaking, .335, 1.0 + .15 * phrase + .02 * g.voice, .25 + .03 * phrase);
        pose(wait, .365, 1.12 + .006 * sin(g.t * 1.3), .265);
        pose(w.approved, .292, .93, .15);

        // Coat tails answer travel a moment late.
        const dt = g.dt > 0 && live ? g.dt : 1;
        blown = MathUtils.damp(blown, live ? MathUtils.clamp(-g.travel.z * .16, -.09, .09) : 0, 5, dt);
        side = MathUtils.damp(side, live ? MathUtils.clamp(-g.travel.x * .16, -.09, .09) : 0, 5, dt);
        drift.value.set(side, g.t * 1.3, blown);

        // Lamps come on from the ground up, and go out in the same order.
        const lampOn = (i: number) => smooth(g.presence, .6 + .12 * i, .72 + .12 * i) * (1 - smooth(w.unbound, .1 + .2 * i, .3 + .2 * i));
        const swell = (i: number) => .86 + .2 * sin(g.t * 1.79 + .5 - i * .75);
        const base = (i: number) => w.idle * swell(i) + (i === 1 ? 1.5 : .5) * w.listening + (.52 + .06 * breath) * w.thinking
          + (.74 + .3 * g.voice) * w.speaking + (i === 2 ? .06 : .55) * wait + .95 * w.approved + .7 * w.unbound;
        const p = uniforms.power.value.set(base(0) * lampOn(0), base(1) * lampOn(1), base(2) * lampOn(2));
        halos.forEach((halo, i) => { halo.material.opacity = .4 * Math.min(1.5, p.getComponent(i)); });

        // Whatever is happening on the stair.
        const tread = live ? (g.phase * 5) % 33 : 17;
        const step = Math.floor(tread) + smooth(tread % 1, .55, 1);
        const fall = live ? 1 - smooth(g.phase, .1, 1.7) * 1.12 + 1.2 * smooth(g.phase, 1.8, 2.6) : .5;
        const climb = w.thinking * step / 26 + w.speaking * (.08 + .84 * phrase) + w.approved * fall;
        const active = w.thinking + w.speaking + w.approved;
        uniforms.climb.value = climb / Math.max(.001, active);
        const ripple = live ? 1 - .5 * smooth(g.phase, 1.3, 2.2) : 1;
        uniforms.stair.value = w.thinking * (1 - smooth(tread, 27, 31)) + w.speaking * (.7 + .4 * g.voice) + 1.7 * w.approved * ripple;
        uniforms.trail.value = w.thinking + .8 * w.speaking + w.approved * (1 - ripple) * 2;
        stairAt(uniforms.climb.value, uniforms.walker.value).y += .006;
        uniforms.stairTint.value.copy(gold).lerp(mint, limit(w.approved * 1.4));
        uniforms.rim.value.copy(gold).lerp(amber, .4 * wait).lerp(mint, .8 * w.approved * ripple);

        // The desk lamp's light leaves the drawing office and settles above the palm.
        const carried = smooth(live ? g.phase : 5, .15, 1.15) * limit(wait * 1.2);
        orb.visible = wait > .03;
        orb.position.copy(from).lerp(target.set(g.right.x + .012, g.right.y + .062 + .004 * sin(g.t * 2), g.right.z + .035), carried);
        orb.position.z += .11 * sin(pi * carried);
        orb.scale.setScalar(Math.max(.0001, (.01 + .014 * carried) * wait));
        orb.signal(1, 0);

        const gone = smooth(w.unbound, .45, .98) * smooth(g.presence, 0, .4);
        memory.visible = gone > .01;
        memory.rotation.y = figure.rotation.y + body.rotation.y;
        wire.opacity = .95 * gone * (live ? .85 + .15 * sin(g.t * .9) : 1);
        last.material.opacity = gone * (live ? 1 - smooth(g.phase, .8, 2.2) : 0);
      };
      return g => act(g);
    },
  }, () => () => {});
}
