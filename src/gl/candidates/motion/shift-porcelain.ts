import {
  BackSide, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, FrontSide, Group,
  InstancedMesh, MathUtils, Matrix4, Mesh, MeshPhysicalMaterial, Quaternion, RepeatWrapping, ShaderMaterial,
  SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, type Material, type Side,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, glow, MOODS, Spring, TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, limit, pi, sin } from './form';

/**
 * Porcelain. A tea host thrown, cut and fired as one landscape.
 *
 * The coat, the armadillo sleeves, the lidded vessel and the cup are thin glazed shells. One
 * river is brushed across all of them: over the shoulder, down the offering sleeve, over the
 * palm and into the cup. The wearer's right is -X, and that is the hand which offers.
 */

const tau = 2 * pi;
const { max, min, sqrt, exp } = Math;
const step = MathUtils.smoothstep;
const mix = MathUtils.lerp;

/* ------------------------------------------------------------------ surfaces */

type Place = (u: number, v: number, p: Vector3) => void;

/** A parametric shell. Normals come from the surface itself, so two shells cut from one
 * function meet without a seam. Outward is du x dv. */
function shell(nu: number, nv: number, place: Place, map?: (u: number, v: number) => [number, number]) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const p = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3();
  const e = 6e-4;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      place(u, v, p);
      const s = MathUtils.clamp(v, .002, .998);
      place(u + e, s, a); place(u - e, s, c); a.sub(c);
      place(u, min(1, s + e), b); place(u, max(0, s - e), c); b.sub(c);
      a.cross(b).normalize();
      position.push(p.x, p.y, p.z);
      normal.push(a.x, a.y, a.z);
      uv.push(...(map ? map(u, v) : [u, v]));
      if (i < nu && j < nv) {
        const k = j * (nu + 1) + i, n = k + nu + 1;
        index.push(k, k + 1, n + 1, k, n + 1, n);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** Monotone-ish interpolation through a table of rows keyed by the first column. */
function table(rows: number[][]) {
  return (x: number, n: number) => {
    let i = 0;
    while (i < rows.length - 2 && x > rows[i + 1][0]) i++;
    const a = rows[max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[min(rows.length - 1, i + 2)];
    const span = c[0] - b[0], t = limit((x - b[0]) / span);
    const from = (c[n] - a[n]) * span / (c[0] - a[0]), to = (d[n] - b[n]) * span / (d[0] - b[0]);
    return b[n] + t * (from + t * (3 * (c[n] - b[n]) - 2 * from - to + t * (2 * (b[n] - c[n]) + from + to)));
  };
}

/** A turned profile, [radius, y] from the foot up the outside. */
function turned(rows: [number, number][], sides: number, detail: number, wobble = 0) {
  const curve = new CatmullRomCurve3(rows.map(([r, y]) => new Vector3(r, y, 0)), false, 'centripetal');
  const samples = curve.getPoints((rows.length - 1) * 24);
  return shell(sides, (rows.length - 1) * detail, (u, v, p) => {
    const f = limit(v) * (samples.length - 1), i = min(samples.length - 2, Math.floor(f));
    const r = mix(samples[i].x, samples[i + 1].x, f - i), y = mix(samples[i].y, samples[i + 1].y, f - i);
    const a = (u - .5) * tau, q = max(1e-5, r) * (1 + wobble * sin(2 * a + 1.1 + 9 * y));
    p.set(q * sin(a), y, q * cos(a));
  });
}

/* ---------------------------------------------------------------------- coat */

const hem = .475, throat = 1.515;
// height, half width, half depth, centre z
const coatRow = table([
  [.44, .425, .372, -.012], [.475, .417, .364, -.012], [.56, .388, .334, -.012], [.70, .328, .275, -.01],
  [.85, .262, .215, -.006], [.98, .211, .168, 0], [1.08, .189, .147, .003], [1.18, .194, .15, .006],
  [1.28, .211, .157, .006], [1.36, .22, .149, .001], [1.42, .203, .127, -.005], [1.465, .155, .105, -.009],
  [1.495, .107, .089, -.01], [1.515, .091, .083, -.01], [1.55, .084, .08, -.01],
]);
/** Where the outer panel is cut: across to the buttons, then a long S to the hem. */
const lapRow = table([[.44, -.30], [.6, -.20], [.8, -.04], [1.0, .17], [1.15, .30], [1.28, .37], [1.4, .36], [1.47, .25], [1.515, .13], [1.55, .13]]);
const lap = (y: number) => lapRow(y, 1);

function coatPoint(a: number, y: number, lift: number, p: Vector3) {
  const w = coatRow(y, 1), d = coatRow(y, 2), z = coatRow(y, 3);
  const flare = step(1.02 - y, 0, .55);
  // Throwing marks and a slow warp from the kiln. They only show in the reflections.
  const hand = .0009 * sin(88 * y + 1.6 * sin(a + .4)) + .0016 * sin(3 * a + 11 * y) * (1 - flare);
  const fold = flare * (.013 * cos(5 * a + .9) + .007 * cos(8 * a - 2 + 2 * y));
  const r = 1 + (hand + fold + lift) / w;
  p.set(sin(a) * w * r, y - .012 * flare * cos(a + .5) * step(.7 - y, 0, .2), z + cos(a) * d * r);
}

/* ------------------------------------------------------------------ painting */

const cobalt = (alpha: number, tone = .5) => {
  const l = [mix(8, 78, tone), mix(20, 108, tone), mix(84, 178, tone)];
  return `rgba(${l[0] | 0},${l[1] | 0},${l[2] | 0},${alpha})`;
};

function brush(seed: number) {
  let s = seed;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return random;
}
type Pen = { c: CanvasRenderingContext2D; random: () => number };

function clay(width: number, height: number, seed: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  const random = brush(seed);
  c.fillStyle = '#a9a398';
  c.fillRect(0, 0, width, height);
  c.lineCap = c.lineJoin = 'round';
  // Glaze pools a little cooler and warmer, with pin holes of iron from the clay.
  for (let i = 0; i < 26; i++) {
    const x = random() * width, y = random() * height, r = (.08 + .16 * random()) * width;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const tint = i % 2 ? '206,214,222' : '236,216,186';
    g.addColorStop(0, `rgba(${tint},.11)`);
    g.addColorStop(1, `rgba(${tint},0)`);
    c.fillStyle = g;
    // Carry each pool across the seam at the back of the turn.
    for (const shift of [-width, 0, width]) {
      c.save();
      c.translate(shift, 0);
      c.fillRect(x - r, y - r, 2 * r, 2 * r);
      c.restore();
    }
  }
  const count = width * height / 2600;
  for (let i = 0; i < count; i++) {
    c.fillStyle = `rgba(116,88,62,${.08 + .28 * random() ** 3})`;
    const r = .5 + 1.2 * random() ** 4;
    c.fillRect(random() * width, random() * height, r * 1.4, r);
  }
  return { canvas, pen: { c, random } as Pen };
}

function bake(canvas: HTMLCanvasElement) {
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

/** A washed range: a wet ridge line that thins into mist, with a few dry strokes down each spur. */
function range({ c, random }: Pen, x: number, y: number, w: number, h: number, alpha: number, sx = 1, crag = .5) {
  const phase = random() * 9, n = 40;
  const ridge = (t: number) => {
    const swell = .62 * bell((t - .42) / .2) + .42 * bell((t - .75) / .13) + .34 * bell((t - .17) / .1);
    return h * (swell + crag * .12 * sin(t * 19 + phase) * sin(pi * t) + crag * .05 * sin(t * 47 + phase * 3)) * sin(pi * t) ** .4;
  };
  c.save();
  c.translate(x, y);
  c.scale(sx, 1);
  const g = c.createLinearGradient(0, -h, 0, h * .12);
  g.addColorStop(0, cobalt(alpha, .38));
  g.addColorStop(.45, cobalt(alpha * .5, .6));
  g.addColorStop(1, cobalt(0, .9));
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(-w / 2, h * .12);
  for (let i = 0; i <= n; i++) c.lineTo((i / n - .5) * w, -ridge(i / n));
  c.lineTo(w / 2, h * .12);
  c.fill();
  for (let pass = 0; pass < 2; pass++) {
    c.strokeStyle = cobalt(alpha * (pass ? .75 : .2), pass ? .16 : .5);
    c.lineWidth = pass ? 1.5 : 6;
    c.beginPath();
    for (let i = 2; i <= n - 2; i++) c.lineTo((i / n - .5) * w, -ridge(i / n) + pass);
    c.stroke();
  }
  const strokes = Math.round(w / 7);
  for (let i = 0; i < strokes; i++) {
    const t = .08 + .84 * random(), top = ridge(t), fall = top * (.2 + .5 * random()), run = (t - .45) * fall * 1.2;
    c.strokeStyle = cobalt(alpha * (.1 + .3 * random()), .3);
    c.lineWidth = 1 + 3.5 * random();
    c.beginPath();
    c.moveTo((t - .5) * w, -top + 3);
    c.quadraticCurveTo((t - .5) * w + run * .2, -top + fall * .6, (t - .5) * w + run, -top + fall);
    c.stroke();
  }
  c.restore();
}

/** A wind-shaped pine: one leaning trunk and flat pads of needles. */
function pine({ c, random }: Pen, x: number, y: number, h: number, sx = 1, lean = .15) {
  c.save();
  c.translate(x, y);
  c.scale(sx, 1);
  const at = (t: number) => lean * h * t + .05 * h * sin(t * 6);
  c.strokeStyle = cobalt(.95, .02);
  for (let i = 0; i < 6; i++) {
    c.lineWidth = h * .055 * (1 - i / 7.5);
    c.beginPath();
    c.moveTo(at(i / 6), -h * i / 6);
    c.lineTo(at((i + 1) / 6), -h * (i + 1) / 6);
    c.stroke();
  }
  for (let k = 0; k < 6; k++) {
    const t = .46 + .11 * k, side = k % 2 ? 1 : -1, reach = h * (.34 - .045 * k) * (k === 5 ? 0 : 1);
    const px = at(t) + side * reach, py = -h * t - .03 * h, r = h * (.21 - .015 * k);
    c.lineWidth = h * .02;
    c.beginPath();
    c.moveTo(at(t - .08), -h * (t - .08));
    c.quadraticCurveTo(at(t) + side * reach * .4, py + h * .05, px, py + h * .01);
    c.stroke();
    for (let i = 0; i < 24; i++) {
      const u = 2 * random() - 1, q = sqrt(1 - u * u);
      c.fillStyle = cobalt(.3 + .5 * random(), .3 * random());
      c.beginPath();
      c.ellipse(px + u * r, py - q * r * .33 * random(), h * .036, h * .017, u * .5, 0, tau);
      c.fill();
    }
  }
  c.restore();
}

/** The river. A loaded flat brush: a pale bleed, then separate bristles that open as it turns. */
function river({ c, random }: Pen, path: number[][], width: (t: number) => number, squash: (y: number) => number = () => 1) {
  const curve = new CatmullRomCurve3(path.map(([x, y]) => new Vector3(x, y, 0)), false, 'centripetal');
  const n = path.length * 10, points = curve.getPoints(n);
  const across = points.map((_, i) => {
    const a = points[max(0, i - 1)], b = points[min(n, i + 1)], s = squash(points[i].y);
    const dx = (b.x - a.x) / s, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    return [-dy / l * s, dx / l];
  });
  const line = (offset: number, from: number, to: number, wave: number) => {
    c.beginPath();
    for (let i = Math.floor(from * n); i <= to * n; i++) {
      const w = width(i / n) * (offset + .035 * sin(i * .33 + wave));
      c.lineTo(points[i].x + across[i][0] * w, points[i].y + across[i][1] * w);
    }
    c.stroke();
  };
  const body = width(.5);
  for (let i = 0; i < 9; i++) {
    c.strokeStyle = cobalt(.1, .75);
    c.lineWidth = body * .34;
    line((i / 8 - .5) * .92, 0, 1, i);
  }
  for (let i = 0; i < 46; i++) {
    const o = 2 * random() - 1, edge = Math.abs(o);
    const from = random() < .35 ? random() * .5 : 0, to = random() < .35 ? .55 + .45 * random() : 1;
    c.strokeStyle = cobalt(.3 + .42 * random(), .06 + .42 * random() * (1.15 - edge));
    c.lineWidth = body * (.022 + .075 * random());
    line(o * .5, from, to, random() * 9);
  }
  for (const s of [-1, 1]) {
    c.strokeStyle = cobalt(.62, .02);
    c.lineWidth = body * .05;
    line(s * .49, 0, 1, s);
    // A dry edge, where the hairs lift clear of the clay.
    c.strokeStyle = cobalt(.36, .34);
    c.lineWidth = body * .025;
    for (let i = 0; i < 3; i++) {
      const from = random() * .7;
      line(s * (.56 + .055 * i), from, from + .12 + .18 * random(), i * 3);
    }
  }
}

const paintTop = 1.56, paintFoot = .43;
function paintCoat() {
  const W = 2560, H = 1280;
  const { canvas, pen } = clay(W, H, 7411);
  const X = (a: number) => (a / tau + .5) * W;
  const Y = (y: number) => (paintTop - y) / (paintTop - paintFoot) * H;
  // Undo the pull of the cone, so a hill at the waist is as wide as one at the hem.
  const pull = (y: number) => .36 / coatRow(y, 1);
  // Anything near the back seam is painted twice with the same hand, once at each edge.
  const around = (a: number, y: number, draw: (p: Pen, x: number) => void) => {
    const seed = 1 + Math.floor(Math.abs(a * 9176 + y * 53197));
    draw({ c: pen.c, random: brush(seed) }, X(a));
    if (Math.abs(a) > 1.9) draw({ c: pen.c, random: brush(seed) }, X(a - Math.sign(a) * tau));
  };
  const hill = (a: number, y: number, w: number, h: number, alpha: number, crag = .5) =>
    around(a, y, (p, x) => range(p, x, Y(y), w, h, alpha, pull(y), crag));
  const tree = (a: number, y: number, h: number, lean = .15) => around(a, y, (p, x) => pine(p, x, Y(y), h, pull(y), lean));

  // Distance first. High ranges over the offering shoulder and right round the back.
  hill(-1.0, 1.37, 330, 84, .5); hill(-.55, 1.29, 330, 78, .5); hill(-1.75, 1.34, 330, 84, .42);
  hill(-2.55, 1.29, 420, 104, .5); hill(2.75, 1.33, 330, 78, .34);
  hill(.4, .80, 430, 74, .5, .3); hill(.95, .775, 430, 96, .52); hill(-.1, .775, 300, 60, .4, .3);
  hill(1.75, .80, 460, 84, .42); hill(2.6, .84, 520, 116, .5); hill(-2.5, .87, 520, 124, .52); hill(-1.7, .83, 400, 86, .42);
  // The back is one tall peak, seen when it turns to go.
  hill(3.0, 1.03, 560, 210, .74, 1); hill(-2.72, .99, 380, 120, .6, 1); hill(2.5, 1.0, 330, 104, .5, 1);
  tree(2.86, 1.10, 104, .2); tree(3.02, 1.085, 70, -.15); tree(-2.86, 1.06, 58); tree(2.72, 1.07, 62, -.2);
  // The middle distance.
  hill(-.42, 1.02, 240, 92, .8, 1); tree(-.36, 1.09, 70); tree(-.52, 1.075, 44, -.2); tree(-.22, 1.065, 38);
  hill(-1.06, .80, 380, 104, .85, 1); tree(-1.17, .87, 104, .1); tree(-1.0, .865, 118, .22); tree(-.84, .835, 66, .15);
  tree(-1.32, .84, 80, -.1); tree(-.68, .80, 44); hill(-2.35, .72, 420, 110, .8, 1); tree(-2.3, .80, 128, -.2); tree(-2.5, .785, 84);
  tree(-2.1, .775, 64, .3); tree(-2.68, .755, 52);
  // The near banks and the river.
  hill(.22, .625, 330, 92, .85, 1); tree(.22, .69, 122, .1); tree(.02, .665, 54); tree(.1, .68, 66, -.15); tree(.46, .655, 42);
  hill(1.02, .60, 420, 52, .5, .3);
  river(pen, [[-2.9, .74], [-2.6, .67], [-2.0, .68], [-1.6, .62], [-1.3, .56], [-1.65, .50], [-2.1, .42]].map(([a, y]) => [X(a), Y(y)]), (t) => (26 + 46 * t) * step(t, -.05, .3));
  river(pen, [[-.62, .795], [-.9, .755], [-1.0, .70], [-.78, .655], [-.28, .628], [.26, .602], [.46, .567], [.28, .525], [-.16, .49], [-.5, .42]]
    .map(([a, y]) => [X(a), Y(y)]), (t) => (34 + 52 * t + 18 * sin(pi * t)) * step(t, -.06, .16));
  hill(1.3, .505, 380, 96, .85, 1); tree(1.3, .575, 86, .15); tree(1.14, .55, 52); tree(1.47, .56, 60, -.2); tree(.93, .535, 40);
  hill(2.35, .50, 460, 84, .74, 1); tree(2.3, .56, 98, -.2); tree(2.5, .55, 62); tree(2.12, .54, 48);
  hill(-1.12, .505, 240, 44, .6, 1); tree(-1.18, .53, 52); tree(-1.04, .525, 34);
  // The river begins at the back of the shoulder and leaves over the sleeve.
  river(pen, [[-2.75, 1.46], [-2.5, 1.40], [-2.1, 1.41], [-1.9, 1.35], [-1.5, 1.34]].map(([a, y]) => [X(a), Y(y)]), (t) => (20 + 30 * t) * step(t, -.05, .5), (y) => pull(paintTop - y / H * (paintTop - paintFoot)));
  tree(-.95, 1.40, 58, .2); tree(-2.62, 1.365, 80, -.15); tree(-2.42, 1.35, 52);
  // One old repair, filled with gold, on the shoulder that does not offer.
  const { c } = pen;
  const crack = [[1.12, 1.45], [1.2, 1.415], [1.13, 1.39], [1.27, 1.345], [1.22, 1.31], [1.36, 1.26], [1.34, 1.225]];
  for (const [w, colour] of [[4.6, '#8e6126'], [2.7, '#e6b45e']] as const) {
    c.strokeStyle = colour;
    c.lineWidth = w;
    c.beginPath();
    for (const [a, y] of crack) c.lineTo(X(a), Y(y));
    c.moveTo(X(1.27), Y(1.345)); c.lineTo(X(1.46), Y(1.33)); c.lineTo(X(1.55), Y(1.30));
    c.moveTo(X(1.13), Y(1.39)); c.lineTo(X(.98), Y(1.375));
    c.stroke();
  }
  return bake(canvas);
}

/** Around the arm by its length. The river runs down the middle, the plain sleeve keeps to one side strip. */
function paintSleeve() {
  const W = 1280, H = 1024;
  const { canvas, pen } = clay(W, H, 919);
  const X = (a: number) => (a / tau + .5) * W * .8;
  range(pen, X(-.9), 190, 330, 100, .55); range(pen, X(1.1), 210, 320, 90, .5);
  range(pen, X(-1.4), 470, 320, 90, .5); range(pen, X(1.35), 520, 340, 110, .6, 1, 1);
  range(pen, X(-1.15), 800, 330, 150, .8, 1, 1); range(pen, X(1.3), 850, 340, 160, .72, 1, 1);
  pine(pen, X(.78), 176, 96, 1, -.15); pine(pen, X(1.25), 160, 60); pine(pen, X(-1.1), 690, 90); pine(pen, X(1.1), 742, 84, 1, -.2);
  river(pen, [[-.5, -20], [-.25, 80], [.42, 190], [.36, 290], [-.38, 390], [-.42, 480], [.26, 590], [.3, 690], [-.16, 800], [-.12, 900], [.1, 1040]]
    .map(([a, y]) => [X(a), y]), (t) => 66 - 12 * t);
  return bake(canvas);
}

function paintVessel(cup: boolean) {
  const W = 1024, H = 512;
  const { canvas, pen } = clay(W, H, cup ? 57 : 3301);
  const X = (a: number) => (a / tau + .5) * W;
  if (cup) {
    range(pen, X(-1.3), 330, 300, 130, .8, 1, 1); range(pen, X(1.5), 330, 340, 120, .7, 1, 1); range(pen, X(2.8), 330, 300, 100, .6); range(pen, X(-2.8), 330, 300, 90, .6);
    pine(pen, X(-1.2), 236, 90); pine(pen, X(-.9), 262, 66); pine(pen, X(1.6), 236, 94, 1, -.2);
    river(pen, [[-.9, 270], [-.1, 285], [.42, 330], [.1, 385], [-.36, 430], [-.1, 530]].map(([a, y]) => [X(a), y]), (t) => 46 + 40 * t);
  } else {
    // On the vessel the land stays low, a horizon under an open sky.
    for (const [a, w, h, k] of [[-.75, 260, 62, .5], [.8, 290, 72, .52], [2.0, 330, 84, .5], [-2.0, 330, 90, .55], [3.0, 300, 64, .4], [-3.0, 300, 64, .4]])
      range(pen, X(a), 322, w, h, k);
    range(pen, X(.52), 356, 210, 74, .82, 1, 1);
    pine(pen, X(.5), 296, 74, 1, -.18); pine(pen, X(.68), 306, 46); pine(pen, X(.34), 318, 34);
    pine(pen, X(-1.9), 262, 80, 1, .2); pine(pen, X(-2.1), 280, 48);
    river(pen, [[-1.0, 330], [-.5, 336], [-.12, 352], [-.3, 384], [.12, 412], [.3, 446], [.0, 500]].map(([a, y]) => [X(a), y]), (t) => (16 + 42 * t) * step(t, -.05, .3));
  }
  return bake(canvas);
}

/* ----------------------------------------------------------------- materials */

function kiln() {
  const shared = {
    toRig: { value: new Matrix4() }, front: { value: 3 }, clock: { value: 0 }, dusk: { value: 0 },
    pulse: { value: 0 }, signal: { value: new Color(TONE.light) },
  };
  /** Adds the rising glaze line, a lantern warmth at night and light that runs in the cobalt. */
  function fire(material: MeshPhysicalMaterial, painted: number, warmth: number, weave = 0) {
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared, { painted: { value: painted }, warmth: { value: warmth }, weave: { value: weave } });
      s.vertexShader = 'uniform mat4 toRig;\nvarying vec3 vRig;\nvarying vec2 vCloth;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 rigged = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          rigged = instanceMatrix * rigged;
        #endif
        vRig = (toRig * modelMatrix * rigged).xyz;
        vCloth = uv;`);
      s.fragmentShader = `uniform float front, clock, dusk, pulse, painted, warmth, weave;
        uniform vec3 signal;
        varying vec3 vRig;
        varying vec2 vCloth;
        ` + s.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
        float kilnEdge = front - vRig.y - .022*sin(vRig.x*17.+vRig.z*11.) - .012*sin(vRig.z*41.-vRig.x*23.);
        if (kilnEdge < 0.) discard;
        diffuseColor.rgb *= 1. - weave*(.12 + .12*sin(vCloth.x*560.));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
        float blue = painted * smoothstep(.05, .27, diffuseColor.b - diffuseColor.r);
        float gilt = painted * smoothstep(.16, .4, diffuseColor.r - diffuseColor.b);
        float along = vRig.y*9. + 1.3*sin(vRig.x*7.) + 1.1*sin(vRig.z*8.+1.);
        float run = pow(.5+.5*sin(along + clock*1.15), 7.);
        totalEmissiveRadiance += vec3(.055,.17,.86)*blue*(dusk*.34 + run*(.16+.5*dusk) + pulse*(.16+.2*dusk));
        totalEmissiveRadiance += vec3(1.,.62,.22)*gilt*(.12+.5*dusk);
        totalEmissiveRadiance += diffuseColor.rgb*vec3(1.,.72,.46)*warmth*(.0 + dusk*(.12+.2*facing*facing));
        totalEmissiveRadiance += vec3(1.,.62,.25)*2.4*exp(-kilnEdge*48.)*step(front, 1.95);`);
    };
    material.customProgramCacheKey = () => 'porcelain-kiln';
    return material;
  }
  const glaze = (map: CanvasTexture | null, side: Side = FrontSide, color = 0xffffff) => fire(new MeshPhysicalMaterial({
    map, color, side, roughness: .42, clearcoat: 1, clearcoatRoughness: .09, ior: 1.55, envMapIntensity: 1.5, shadowSide: BackSide,
  }), map ? 1 : 0, 1);
  return { shared, fire, glaze };
}

/* --------------------------------------------------------------------- poses */

interface Pose {
  /** Foot of the cup. */
  cup: number[];
  /** Direction of the offering fingers. The palm is always under the cup. */
  offer: number[];
  /** Other hand: centre of the palm, fingers, palm normal. */
  palm: number[]; fingers: number[]; normal: number[];
  /** Curl of the index, of the other three, and the thumb. */
  curl: number[];
  bow: number; roll: number; turn: number;
  /** Vessel: pitch, yaw, tilt. */
  head: number[];
}
const poses: Record<Mood, Pose> = {
  idle: { cup: [-.03, 1.12, .345], offer: [.62, .06, .78], palm: [.044, 1.155, .325], fingers: [-.12, .3, .95], normal: [-.98, -.05, -.12],
    curl: [.36, .42, .3], bow: .015, roll: 0, turn: -.05, head: [.07, -.12, -.09] },
  listening: { cup: [-.17, 1.045, .335], offer: [.3, .05, .95], palm: [.075, 1.255, .2], fingers: [-.86, .42, .2], normal: [-.18, -.05, -1],
    curl: [.2, .28, .1], bow: .075, roll: -.03, turn: .06, head: [.1, 0, -.27] },
  thinking: { cup: [-.05, 1.165, .365], offer: [.45, .04, .9], palm: [.054, 1.294, .345], fingers: [-.62, -.74, .22], normal: [-.66, -.5, -.5],
    curl: [.22, .95, .1], bow: .06, roll: .015, turn: -.04, head: [.34, -.1, .1] },
  speaking: { cup: [-.2, 1.09, .36], offer: [.12, .05, 1], palm: [.275, 1.17, .30], fingers: [.42, .34, .84], normal: [-.34, .92, .1],
    curl: [.12, .24, -.05], bow: .02, roll: .02, turn: .1, head: [.0, .04, .05] },
  'needs-you': { cup: [-.18, 1.235, .413], offer: [-.12, .03, 1], palm: [.29, 1.0, .33], fingers: [.24, .02, .97], normal: [-.1, 1, .06],
    curl: [.08, .16, -.1], bow: .05, roll: .015, turn: .03, head: [.05, -.03, -.1] },
  approved: { cup: [-.03, 1.19, .275], offer: [.7, .06, .7], palm: [.044, 1.225, .255], fingers: [-.12, .3, .95], normal: [-.98, -.05, -.12],
    curl: [.36, .42, .3], bow: .27, roll: 0, turn: 0, head: [.24, 0, 0] },
  unbound: { cup: [.05, 1.08, .29], offer: [.92, .04, .3], palm: [-.03, 1.115, .33], fingers: [-.95, .02, .25], normal: [.05, -.95, -.2],
    curl: [.4, .5, .2], bow: .05, roll: 0, turn: 0, head: [.1, .05, .04] },
};

/* --------------------------------------------------------------------- limbs */

const shoulderHeight = 1.385;
const upper = .285, fore = .265;
/** Start along the arm, length, radius where it tucks under, belly and lip. */
const tiers = [
  [0, .185, 0, .094, .088], [.225, .14, .058, .078, .085], [.41, .135, .058, .077, .086],
  [.585, .125, .057, .077, .088], [.72, .135, .055, .078, .1],
];

function sleeveTier(i: number, painted: boolean) {
  const [start, length, tuck, belly, lip] = tiers[i];
  return shell(44, 20, (u, v, p) => {
    const a = (u - .5) * tau - (painted ? .75 : 0);
    let r: number, y: number;
    if (v < .84) {
      const t = v / .84;
      y = i ? length * t : -.062 + (length + .062) * t;
      const dome = i ? 1 : sqrt(max(0, 1 - (1 - limit(t / .5)) ** 2));
      r = i ? tuck + (belly - tuck) * step(t, 0, .5) + (lip - belly) * t ** 2.4 : (belly + (lip - belly) * t ** 2.4) * max(.001, dome);
    } else {
      // The lip rolls over and returns up inside the bell.
      const t = (v - .84) / .16;
      y = length + .0045 * sin(min(1, t * 1.7) * pi) - .036 * max(0, t - .4) / .6;
      r = lip + .002 * sin(t * pi) - .009 * step(t, 0, .6);
    }
    r *= 1 + .012 * sin(2 * a + i * 1.7) + .004 * sin(70 * y);
    p.set(-sin(a) * r, y, cos(a) * r * .97);
  }, (u, v) => {
    const y = 1 - (start + v * length / .56) / 1.02;
    return painted ? [u * .8, y] : [.84 + .13 * Math.abs(u - .5), y];
  });
}

const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), basis = new Matrix4();
function frame(q: Quaternion, along: Vector3, face: Vector3) {
  Y.copy(along).normalize();
  Z.copy(face).addScaledVector(Y, -face.dot(Y)).normalize();
  X.crossVectors(Y, Z);
  q.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
}

interface Clays { lining: Material; sleeve: Material; plain: Material; rim: Material; bone: Material; brass: Material }

function makeArm(body: Group, side: number, m: Clays) {
  const painted = side < 0;
  const shoulder = new Vector3(side * .166, shoulderHeight + .006, -.008);
  const shells = tiers.map(([, length, , , lip], i) => {
    const group = new Group();
    group.add(new Mesh(sleeveTier(i, painted), m.sleeve));
    const rim = new Mesh(new TorusGeometry(lip + .0005, .0027, 8, 64).rotateX(pi / 2).scale(1, 1, .97).translate(0, length + .001, 0), m.rim);
    group.add(rim);
    if (i > 2) group.add(new Mesh(turned([[.001, length - .05], [.028, length - .049], [.05, length - .044], [.086, length - .03]], 48, 3), m.lining));
    body.add(group);
    return group;
  });
  const hand = new Group();
  hand.scale.setScalar(1.13);
  body.add(hand);
  // Heel, thenar and a hollow in the middle: a palm that a cup can sit in.
  const palm = shell(30, 26, (u, v, p) => {
    const a = (u - .5) * tau, y = -.03 + .125 * v;
    const close = sqrt(max(0, 1 - max(0, (v - .8) / .2) ** 2)) * sqrt(max(0, 1 - max(0, (.1 - v) / .1) ** 2));
    const w = mix(.021, .0415, step(y, -.012, .06)) * close, d = mix(.018, .0125, step(y, 0, .075)) * close;
    const x = -sin(a) * w;
    const thenar = bell((x + side * .024) / .015) * bell((y - .03) / .026);
    const hollow = bell(x / .02) * bell((y - .052) / .026);
    p.set(x - side * .007 * thenar, y, cos(a) * d + max(0, cos(a)) * (.009 * thenar - .006 * hollow) + 5 * x * x);
  }, (_, v) => [painted ? .4 : .9, .1 * (1 - v)]);
  const uv = palm.getAttribute('uv'), at = palm.getAttribute('position');
  if (painted) for (let i = 0; i < uv.count; i++) uv.setXY(i, .4 + at.getX(i) * 1.9, .075 - at.getY(i) * .8);
  hand.add(new Mesh(palm, m.sleeve));
  hand.add(new Mesh(mergeGeometries([
    new TorusGeometry(.022, .0045, 10, 36).rotateX(pi / 2).scale(1, 1, .86).translate(0, -.026, 0),
    new TorusGeometry(.02, .003, 8, 36).rotateX(pi / 2).scale(1, 1, .86).translate(0, -.04, 0),
    turned([[.001, -.075], [.016, -.074], [.014, -.06], [.018, -.05], [.017, -.025], [.001, -.024]], 24, 3),
  ]), m.brass));

  const phalanx = turned([[.0001, -.09], [.62, -.06], [.96, .06], [1, .22], [.9, .52], [.94, .8], [.7, .985], [.0001, 1.06]], 10, 2);
  const bones = new InstancedMesh(phalanx, m.bone, 14);
  const rings = new InstancedMesh(new TorusGeometry(1, .17, 7, 20).rotateX(pi / 2), m.brass, 14);
  bones.frustumCulled = rings.frustumCulled = false;
  hand.add(bones, rings);

  const wrist = new Vector3(), elbow = new Vector3(), reach = new Vector3(), pole = new Vector3();
  const control = new Vector3(), tangent = new Vector3(), face = new Vector3(), axis = new Vector3(), low = new Vector3();
  const chain = new Matrix4(), joint = new Matrix4(), size = new Matrix4();
  const lengths = [.078, .087, .081, .064];
  function finger(k: number, count: number, length: number, radius: number, curl: number) {
    for (let j = 0; j < count; j++) {
      const part = length * (count === 2 ? [.55, .45][j] : [.44, .31, .25][j]);
      const r = radius * (1 - .1 * j);
      joint.makeRotationX(curl * (j ? 1.12 : .95));
      chain.multiply(joint);
      size.makeScale(r, part, r);
      bones.setMatrixAt(k + j, joint.multiplyMatrices(chain, size));
      size.makeScale(r * .98, r * .98, r * .98);
      rings.setMatrixAt(k + j, joint.multiplyMatrices(chain, size));
      joint.makeTranslation(0, part, 0);
      chain.multiply(joint);
    }
  }
  /** Palm centre, finger direction and palm normal, all in the coat's own space. */
  return (centre: Vector3, along: Vector3, normal: Vector3, index: number, rest: number, thumb: number) => {
    frame(hand.quaternion, along, normal);
    hand.position.copy(centre).addScaledVector(Y, -.062).addScaledVector(Z, -.0135);
    wrist.copy(hand.position).addScaledVector(Y, -.04);
    reach.subVectors(wrist, shoulder);
    const d = min(reach.length(), upper + fore - .004);
    reach.normalize();
    pole.set(side * .74, -1, -.3);
    pole.addScaledVector(reach, -pole.dot(reach)).normalize();
    const u = (upper * upper - fore * fore + d * d) / (2 * d);
    elbow.copy(shoulder).addScaledVector(reach, u).addScaledVector(pole, sqrt(max(0, upper * upper - u * u)));
    // A soft bow through the elbow, so every plate shares the bend.
    control.copy(elbow).multiplyScalar(1.72).addScaledVector(shoulder, -.36).addScaledVector(wrist, -.36);
    axis.crossVectors(low.subVectors(wrist, elbow), tangent.subVectors(elbow, shoulder)).normalize();
    for (let i = 0; i < shells.length; i++) {
      const t = tiers[i][0], n = 1 - t, q = t + .1, o = 1 - q;
      shells[i].position.set(0, 0, 0).addScaledVector(shoulder, n * n).addScaledVector(control, 2 * n * t).addScaledVector(wrist, t * t);
      tangent.set(0, 0, 0).addScaledVector(shoulder, -o).addScaledVector(control, o - q).addScaledVector(wrist, q);
      face.crossVectors(tangent, axis);
      frame(shells[i].quaternion, tangent, face);
    }
    for (let i = 0; i < 4; i++) {
      const x = -side * (1.5 - i) * .0205;
      chain.makeTranslation(x, .083 - .0035 * (i - 1.2) ** 2, .002 + 5 * x * x);
      joint.makeRotationZ(-x * 3.4);
      chain.multiply(joint);
      finger(i * 3, 3, lengths[i], .0096 - .0008 * Number(i === 3), i ? rest + .035 * i : index);
    }
    chain.makeTranslation(-side * .031, .022, .01);
    joint.makeRotationZ(side * (.86 - .3 * thumb));
    chain.multiply(joint);
    joint.makeRotationY(side * .7);
    chain.multiply(joint);
    finger(12, 2, .07, .0112, .16 + .5 * thumb);
    bones.instanceMatrix.needsUpdate = rings.instanceMatrix.needsUpdate = true;
  };
}

function makeLeg(figure: Group, side: number, cloth: Material, shoe: Material, sole: Material, trim: Material) {
  const hip = new Group();
  figure.add(hip);
  // Height above the ankle, half width and depth. A full leg gathered into a ribbed band.
  const row = table([[0, .051, .056], [.045, .053, .058], [.062, .061, .067], [.10, .095, .1], [.17, .115, .118],
    [.27, .118, .121], [.40, .106, .11], [.56, .094, .1], [.72, .085, .09]]);
  hip.add(new Mesh(shell(88, 40, (u, v, p) => {
    const a = (u - .5) * tau, y = .72 * v * (.55 + .45 * v);
    const w = row(y, 1), d = row(y, 2);
    const full = step(y, .04, .11);
    // Gathers radiate from the band, then break into longer hanging folds.
    const gather = .0105 * sin(15 * a + 2 * sin(3 * a)) * full * exp(-max(0, y - .09) * 9);
    const hang = .015 * full * sin(6 * a + 1.9 * sin(2 * a + side) + 5 * y) * exp(-max(0, y - .2) * 2);
    const slump = .008 * bell((y - .125 - .025 * sin(2 * a + side)) / .02) * (.6 + .4 * sin(3 * a));
    const rib = .0014 * sin(38 * a) * (1 - full);
    const r = gather + hang + slump + rib;
    p.set(sin(a) * (w + r), y - .78 - .012 * bell((y - .1) / .05) * cos(2 * a + 1), cos(a) * (d + r) + .012 * bell((y - .3) / .16));
  }), cloth));

  const foot = new Group();
  figure.add(foot);
  const outline = (a: number, k: number, p: Vector3, y: number) => {
    const s = sin(a), c = cos(a), z = c > 0 ? c * .152 : c * .083;
    p.set(s * k * (.049 + .008 * bell((c - .45) / .5)) + side * .006 * max(0, c) ** 2, y, .02 + z * k);
  };
  foot.add(new Mesh(shell(56, 26, (u, v, p) => {
    const a = (u - .5) * tau, t = v * 1.0;
    const rise = .024 + .1 * t ** 1.25;
    outline(a, 1, p, rise);
    // The last: a low rounded toe climbing to the ankle opening.
    const k = step(t, .12, .95), top = .9 * k;
    p.x = mix(p.x, sin(a) * .047, top);
    p.z = mix(p.z, -.008 + cos(a) * .052, sin(top * pi / 2) ** .8);
    p.y += .008 * bell((t - .45) / .3) * max(0, cos(a)) + .004 * bell((t - .62) / .05) * max(0, cos(a));
  }), shoe));
  foot.add(new Mesh(shell(56, 10, (u, v, p) => {
    const a = (u - .5) * tau, k = v < .3 ? v / .3 : 1 + .035 * sin((v - .3) / .7 * pi);
    outline(a, max(.001, k) * 1.035, p, v < .3 ? .001 : .001 + .029 * (v - .3) / .7);
    if (v > .85) p.x *= 1 - .3 * (v - .85);
  }), sole));
  foot.add(new Mesh(shell(56, 2, (u, v, p) => outline((u - .5) * tau, 1.045, p, .0245 + .003 * v)), trim));

  const ankle = new Vector3();
  return (x: number, z: number, lift: number, toe: number, pitch: number) => {
    // Solve from the floor up. The coat covers the hip, so the leg may lengthen there.
    hip.position.set(side * .108, .868 + lift * .8, .0);
    ankle.set(x - hip.position.x, .088 + lift - hip.position.y, z);
    hip.quaternion.setFromUnitVectors(Z.set(0, -1, 0), Y.copy(ankle).normalize());
    foot.position.set(x, lift, z);
    foot.rotation.set(pitch, toe, 0, 'YXZ');
  };
}

/* -------------------------------------------------------------------- the host */

export function create(): Candidate {
  const root = new Group(), figure = new Group(), body = new Group();
  root.add(figure);
  figure.add(body);
  const { shared, fire, glaze } = kiln();

  const coatGlaze = glaze(paintCoat(), DoubleSide);
  const sleeveGlaze = glaze(paintSleeve(), DoubleSide);
  const bone = glaze(null, FrontSide, 0xa9a398);
  const rim = fire(new MeshPhysicalMaterial({ color: 0x12296e, roughness: .3, clearcoat: .8, clearcoatRoughness: .12 }), 1, 0);
  const brass = fire(new MeshPhysicalMaterial({ color: 0x9a7a4a, roughness: .3, metalness: .92 }), 0, .7);
  const cloth = fire(new MeshPhysicalMaterial({ color: 0x161a27, roughness: .95, sheen: .35, sheenRoughness: .55, sheenColor: new Color(0x3d4660) }), 0, .8, 1);
  const shoe = fire(new MeshPhysicalMaterial({ color: 0x171b29, roughness: .9, sheen: .35, sheenRoughness: .55, sheenColor: new Color(0x3d4660) }), 0, .8);
  const sole = fire(new MeshPhysicalMaterial({ color: 0xb5a88f, roughness: .7 }), 0, .8);
  const lining = fire(new MeshPhysicalMaterial({ color: 0x1b2340, roughness: .9, side: DoubleSide }), 0, .5);
  const clays: Clays = { lining, sleeve: sleeveGlaze, plain: bone, rim, bone, brass };
  const mesh = (parent: Group, geometry: BufferGeometry, material: Material) => {
    const m = new Mesh(geometry, material);
    parent.add(m);
    return m;
  };

  // The coat. The outer panel runs unbroken from the lap round the back. The offering side
  // is cut at the hip, and its lower plate hangs from there to clear the leading knee.
  const slit = tau - 1.72, tier = .748;
  const paintAt = (a: number, y: number): [number, number] => [a / tau + .5, (y - paintFoot) / (paintTop - paintFoot)];
  const panel = (nu: number, nv: number, from: (y: number) => number, to: (y: number) => number, low: number, high: number, lift: (s: number, y: number) => number) =>
    shell(nu, nv, (u, v, p) => {
      const y = mix(low, high, v), a = mix(from(y), to(y), u);
      coatPoint(a, y, lift(a - from(y), y), p);
    }, (u, v) => {
      const y = mix(low, high, v);
      return paintAt(mix(from(y), to(y), u), y);
    });
  mesh(body, panel(120, 76, lap, () => slit, hem, throat, (s) => .011 * exp(-s * 2.6)), coatGlaze);
  mesh(body, panel(44, 52, () => slit, (y) => tau + lap(y) + .16, tier, throat, (_, y) => .006 * exp(-(y - tier) * 22)), coatGlaze);
  const plate = new Group();
  plate.position.set(-.2, .8, .05);
  body.add(plate);
  const petal = panel(54, 30, () => slit - .1, (y) => tau + lap(y) + .2, hem + .012, tier + .05, (_, y) => -.007 - .006 * step(y, .7, .79));
  petal.translate(.2, -.8, -.05);
  mesh(plate, petal, coatGlaze);

  const p = new Vector3();
  const line = (n: number, width: number, trace: (t: number) => [number, number, number]) => {
    const points = Array.from({ length: n + 1 }, (_, i) => { coatPoint(...trace(i / n), p); return p.clone(); });
    return new TubeGeometry(new CatmullRomCurve3(points), n * 2, width, 7);
  };
  mesh(body, mergeGeometries([
    line(44, .0026, (t) => { const y = mix(hem, throat, t); return [lap(y), y, .0105]; }),
    line(72, .0036, (t) => [mix(lap(hem), slit, t), hem, .011 * exp(-t * 14)]),
    line(26, .0032, (t) => [mix(slit, tau + lap(tier) - .02, t), tier, .006]),
    line(14, .0022, (t) => [slit, mix(hem, tier, t), 0]),
  ]), rim);
  mesh(plate, line(26, .0034, (t) => [mix(slit - .1, tau + lap(hem) + .2, t), hem + .012, -.007]).translate(.2, -.8, -.05), rim);

  // The standing collar, one strip that laps over itself in front.
  const collarPoint = (a: number, v: number, o: number) => {
    const y = 1.506 + v * (.058 + .006 * cos(a)), r = mix(.0925, .087, v) + o;
    p.set(sin(a) * r, y - .012 * max(0, cos(a)) * (1 - v), -.01 + cos(a) * r * .93);
    return p;
  };
  const collarLift = (u: number) => .005 * exp(-u * 9) - .002 * u;
  mesh(body, shell(80, 8, (u, v, q) => { collarPoint(.16 + u * (tau + .14), v, collarLift(u)); q.copy(p); },
    (u, v) => [.52 + .07 * u, .93 + .03 * v]), coatGlaze);
  const collarLine = (v: number, w: number) => new TubeGeometry(new CatmullRomCurve3(
    Array.from({ length: 60 }, (_, i) => collarPoint(.16 + i / 59 * (tau + .14), v, collarLift(i / 59)).clone())), 120, w, 7);
  mesh(body, mergeGeometries([collarLine(1, .0027),
    new TubeGeometry(new CatmullRomCurve3([.02, .35, .7, 1].map((v) => collarPoint(.16, v, .005).clone())), 6, .0024, 7)]), rim);

  // Buttons follow the cut. The neck is a brass post in a dark well.
  const buttons = [1.452, 1.372, 1.29, 1.205].map((y) => {
    const g = turned([[.0001, -.004], [.0125, -.003], [.0135, .002], [.0112, .0052], [.0085, .0046], [.005, .0062], [.0001, .0068]], 24, 3);
    const a = lap(y) + .105 * .2 / coatRow(y, 1);
    const n = new Vector3(), side = new Vector3();
    coatPoint(a, y, .009, p);
    const centre = p.clone();
    coatPoint(a + .02, y, .009, p); n.copy(p).sub(centre);
    coatPoint(a, y + .01, .009, p); side.copy(p).sub(centre);
    n.cross(side).normalize();
    return g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n)).translate(centre.x, centre.y, centre.z);
  });
  mesh(body, mergeGeometries([...buttons, turned([[.0001, 1.44], [.05, 1.45], [.046, 1.5], [.03, 1.515], [.0145, 1.522], [.0125, 1.545], [.02, 1.552], [.019, 1.563], [.0001, 1.57]], 32, 4)]), brass);
  const well = fire(new MeshPhysicalMaterial({ color: 0x2a211b, roughness: .8 }), 0, .2);
  mesh(body, turned([[.088, 1.518], [.05, 1.511], [.0001, 1.51]].reverse() as [number, number][], 40, 3).scale(1, 1, .93).translate(0, 0, -.01), well).scale.y = 1;

  /* The vessel. A yoke yaws on the post, and the jar tips between its two pivots. */
  const neck = new Group(), jar = new Group(), lid = new Group();
  neck.position.set(0, 1.556, 0);
  body.add(neck);
  jar.position.set(0, .101, .004);
  neck.add(jar);
  const yoke = new CatmullRomCurve3(Array.from({ length: 15 }, (_, i) => {
    const a = (i / 14 - .5) * 2.62;
    return new Vector3(sin(a) * .1345, .101 - cos(a) * .1045, -.004 + .01 * cos(a));
  }));
  const pivots = [-1, 1].map((s) => {
    const end = yoke.getPoint(s < 0 ? 0 : 1);
    return turned([[.0001, -.012], [.009, -.011], [.0115, -.002], [.0115, .004], [.007, .009], [.0001, .0105]], 24, 3)
      .rotateZ(-s * pi / 2).translate(end.x, end.y + .001, end.z);
  });
  mesh(neck, mergeGeometries([new TubeGeometry(yoke, 48, .0046, 9), ...pivots,
    turned([[.0001, -.022], [.0115, -.021], [.0135, -.012], [.0105, -.004], [.012, .004], [.0001, .006]], 24, 3)]), brass);
  const jarGlaze = glaze(paintVessel(false), DoubleSide);
  mesh(jar, turned([[.0001, -.0945], [.034, -.0935], [.066, -.083], [.1, -.057], [.1235, -.019], [.1275, .015], [.115, .049], [.0945, .071],
    [.081, .0805], [.078, .0835], [.0745, .082], [.073, .07]], 72, 4, .006), jarGlaze);
  // The light of its voice sits below the lid and only leaves through the gap.
  const ember = new MeshPhysicalMaterial({ color: 0x3a2414, roughness: .6, emissive: TONE.light, emissiveIntensity: 1 });
  fire(ember, 0, 0);
  mesh(jar, turned([[.0001, .077], [.05, .0775], [.0755, .0785]].reverse() as [number, number][], 48, 3), ember);
  lid.position.set(0, .084, -.07);
  jar.add(lid);
  const lidShape = turned([[.0001, .0005], [.066, .0003], [.0845, .0012], [.0885, .0038], [.0865, .0068], [.072, .0115], [.045, .0175], [.02, .0212], [.0115, .024],
    [.0095, .03], [.013, .0355], [.024, .0385], [.0262, .0412], [.022, .0437], [.0001, .0432]], 56, 3, .005).translate(0, 0, .07);
  mesh(lid, lidShape, bone);
  mesh(lid, new TorusGeometry(.0882, .0017, 7, 72).rotateX(pi / 2).translate(0, .0042, .07), rim);
  const breath = glow(TONE.light, .34, 0);
  breath.position.set(0, .088, 0);
  jar.add(breath);

  /* The cup, its tea and the light that walks its rim. */
  const cup = new Group();
  body.add(cup);
  mesh(cup, turned([[.0001, .004], [.019, .0035], [.0215, 0], [.0245, .0008], [.0252, .007], [.033, .0125], [.0418, .026], [.0462, .046], [.0478, .068], [.0488, .0785],
    [.0478, .0802], [.0462, .0785], [.0445, .05], [.036, .022], [.0001, .012]], 48, 3, .008), glaze(paintVessel(true), DoubleSide));
  const tea = fire(new MeshPhysicalMaterial({ color: 0x9a5418, roughness: .08, clearcoat: 1, emissive: TONE.amber, emissiveIntensity: .3 }), 0, 0);
  mesh(cup, turned([[.0452, .0655], [.03, .0645], [.0001, .0645]].reverse() as [number, number][], 40, 2), tea);
  const halo = new ShaderMaterial({
    uniforms: { tint: { value: new Color(TONE.light) }, head: { value: 0 }, sweep: { value: 0 }, level: { value: .2 } },
    vertexShader: 'varying float a; void main(){ a=atan(position.x,position.z); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 tint; uniform float head, sweep, level; varying float a;
      void main(){ float d=abs(mod(a-head+3.14159,6.28318)-3.14159);
        gl_FragColor=vec4(mix(tint,vec3(1.),.16*sweep*exp(-d*d*9.)),clamp(level+sweep*exp(-d*d*2.6),0.,1.));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
  });
  mesh(cup, new TorusGeometry(.0481, .0021, 8, 72).rotateX(pi / 2).translate(0, .0806, 0), halo);
  const warmth = glow(TONE.light, .3, .2);
  warmth.position.y = .085;
  cup.add(warmth);
  // Two crossed veils of steam, shaped in the shader.
  const veil = (turn: number) => shell(8, 24, (u, v, q) => {
    const a = turn + v * 1.3;
    q.set((u - .5) * .07 * sin(a), v * .2, (u - .5) * .07 * cos(a));
  });
  const steam = new ShaderMaterial({
    uniforms: { clock: { value: 0 }, level: { value: .3 }, tint: { value: new Color(0xfff0dc) } },
    vertexShader: `uniform float clock; varying vec2 q; void main(){ q=uv; vec3 p=position;
      p.x+=.014*uv.y*sin(uv.y*7.-clock*1.3); p.z+=.011*uv.y*cos(uv.y*6.-clock);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform float clock, level; uniform vec3 tint; varying vec2 q; void main(){
      float c=.5+.2*sin(q.y*8.-clock*1.7)*q.y; float w=mix(.1,.24,q.y); float d=(q.x-c)/w;
      float edge=smoothstep(0.,.16,q.x)*smoothstep(1.,.84,q.x);
      float curl=.55+.45*sin(q.y*15.-clock*2.1+3.*q.x);
      gl_FragColor=vec4(tint,exp(-d*d)*curl*edge*smoothstep(0.,.14,q.y)*pow(1.-q.y,1.5)*level);
      #include <colorspace_fragment>
    }`,
    transparent: true, depthWrite: false, side: DoubleSide,
  });
  mesh(cup, mergeGeometries([veil(.4), veil(.4 + pi / 2)]).translate(0, .072, 0), steam);

  const offerArm = makeArm(body, -1, clays), freeArm = makeArm(body, 1, clays);
  const lead = makeLeg(figure, -1, cloth, shoe, sole, rim), trail = makeLeg(figure, 1, cloth, shoe, sole, rim);

  // A drawn arch of light: how it enters, and where it goes.
  const archPoints = [new Vector3(-.49, .006, 0), new Vector3(-.49, .7, 0)];
  for (let i = 0; i <= 18; i++) archPoints.push(new Vector3(-.49 * cos(i / 18 * pi), 1.35 + .49 * sin(i / 18 * pi), 0));
  archPoints.push(new Vector3(.49, .7, 0), new Vector3(.49, .006, 0));
  const arch = new ShaderMaterial({
    uniforms: { drawn: { value: 0 }, tint: { value: new Color(TONE.light) } },
    vertexShader: 'varying float s; void main(){ s=uv.x; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float drawn; uniform vec3 tint; varying float s; void main(){
      float d=min(s,1.-s)*2.; float a=smoothstep(drawn+.001,drawn-.06,d);
      gl_FragColor=vec4(mix(tint,vec3(1.,.95,.84),.4),a*min(1.,drawn*2.)); #include <colorspace_fragment>
    }`.replace('; #include', ';\n#include'),
    transparent: true, depthWrite: false, toneMapped: false,
  });
  const doorway = mesh(root, new TubeGeometry(new CatmullRomCurve3(archPoints, false, 'centripetal'), 120, .0034, 6), arch);
  doorway.position.z = -.31;

  const settle = () => { shared.toRig.value.copy(root.matrixWorld).invert(); };
  figure.traverse((o) => { if (o instanceof Mesh) o.onBeforeRender = settle; });

  const at = { cup: new Vector3(), offer: new Vector3(), palm: new Vector3(), fingers: new Vector3(), normal: new Vector3() };
  const upright = new Vector3(), centre = new Vector3(), amber = new Color(TONE.amber), mint = new Color(TONE.mint).multiply(new Color(.3, 1, .8)), gold = new Color(TONE.light);
  const sum = (key: 'cup' | 'offer' | 'palm' | 'fingers' | 'normal', w: Record<Mood, number>) => {
    const v = at[key].set(0, 0, 0);
    for (const m of MOODS) { const a = poses[m][key]; v.x += w[m] * a[0]; v.y += w[m] * a[1]; v.z += w[m] * a[2]; }
    return v;
  };
  const hinge = new Spring(0, 90, 11), lidSpring = new Spring(0, 210, 17), heading = new Follow(0, .22), pace = new Follow(0, .14);
  const turnAway = new Follow(0, .3);
  let walk = 0, previous: Mood = 'idle', phase = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, dt = live ? f.dt : 0;
    const t = live ? f.time : 0;
    if (f.mood !== previous) phase = 0;
    previous = f.mood;
    phase = live ? phase + f.dt : 1;
    const voice = live ? f.voice : .5 * w.speaking, beat = live ? f.beat : 0;
    const present = step(f.presence, 0, 1), arriving = 4 * f.presence * (1 - f.presence);
    const away = turnAway.to(w.unbound, dt);
    root.visible = f.presence > .001;
    figure.visible = f.presence > .02;

    shared.front.value = present > .995 ? 3 : -.03 + present * 1.98;
    shared.clock.value = t;
    shared.dusk.value = f.night;
    shared.pulse.value = .55 * voice + .6 * beat + .35 * w.approved;
    arch.uniforms.drawn.value = max(limit(arriving * 1.15), step(away, .15, .9)) * 1.02;
    doorway.visible = arch.uniforms.drawn.value > .01;

    // Walking. Idle weight shifts are slow enough to read as breathing.
    const going = live ? limit(Math.hypot(f.travel.x, f.travel.z) * 2) : 0;
    const speed = pace.to(max(going, live ? .52 * away : 0, live ? .6 * arriving : 0), dt);
    walk += speed * dt * 6.2;
    const stroll = live ? walk : 1.1, amount = max(speed, live ? 0 : .7 * away);
    const swing = sin(stroll) * amount, liftA = max(0, cos(stroll)) * amount, liftB = max(0, -cos(stroll)) * amount;
    const sway = live ? sin(t * .62) : 0, inhale = live ? sin(t * 1.35) : 0;

    figure.rotation.y = heading.to(limit(Math.abs(f.travel.x) * 2) * Math.sign(f.travel.x) * .62 * Number(live), dt) + 2.72 * away + .012 * sway;
    figure.position.z = -.12 * (1 - present) - .035 * away;
    figure.position.x = .008 * sway;

    let bow = 0, roll = 0, turn = 0, pitch = 0, yaw = 0, tilt = 0, index = 0, rest = 0, thumb = 0;
    for (const m of MOODS) {
      const q = poses[m], k = w[m];
      bow += k * q.bow; roll += k * q.roll; turn += k * q.turn;
      pitch += k * q.head[0]; yaw += k * q.head[1]; tilt += k * q.head[2];
      index += k * q.curl[0]; rest += k * q.curl[1]; thumb += k * q.curl[2];
    }
    bow += .05 * beat * w.approved + .028 * arriving + .01 * inhale + .02 * voice;
    const drop = -.012 * w.approved - .008 * w.listening + .004 * inhale - .012 * amount * Math.abs(sin(stroll));
    // Pitch about the hips, below the waist, so the bell of the coat stays over the feet.
    body.rotation.set(bow, turn + .10 * swing + .03 * sway + .12 * w.listening * f.look.yaw, roll + .012 * sway + .02 * swing, 'YXZ');
    body.position.set(0, .62 + drop, 0).sub(centre.set(0, .62, 0).applyQuaternion(body.quaternion));

    const stand = 1 - amount;
    const feet = .105 * stand;
    lead(-.178 * stand - .098 * amount, feet + .125 * swing, .052 * liftA + .012 * arriving, -.3 * stand - .06, .32 * liftA * -sin(stroll) - .02);
    trail(.178 * stand + .098 * amount, -feet - .125 * swing, .052 * liftB, .34 * stand + .06, .32 * liftB * sin(stroll));
    // The hip plate swings clear of the leading knee, then settles against the coat.
    plate.rotation.x = hinge.to(-.055 * max(0, swing) - .07 * arriving - .045 * beat - .02 * max(0, bow), dt);
    plate.rotation.z = plate.rotation.x * .5;

    // The cup leads both hands.
    const C = sum('cup', w), F = sum('offer', w), P = sum('palm', w), G = sum('fingers', w), N = sum('normal', w);
    const float = live ? sin(t * .9 + .4) : .3;
    C.y += .006 * float + .012 * w.speaking * voice;
    P.y += .006 * float + w.speaking * (.05 * voice - .015);
    P.x += w.speaking * (.022 * voice + (live ? .018 * sin(t * 1.1) : 0));
    P.z += w.speaking * (.018 * voice);
    C.z += .006 * w['needs-you'] * float - .06 * beat * w.approved;
    P.z -= .06 * beat * w.approved;
    G.y += .18 * w.speaking * voice;
    const turning = live ? sin(phase * .95) : .4;
    // Two fingers travel with the rim as it turns.
    P.x += .012 * w.thinking * turning; P.z += .016 * w.thinking * turning;
    cup.position.copy(C);
    cup.rotation.set(-bow * .85, -.12 + w.thinking * (.95 * turning) + .25 * w['needs-you'], -roll, 'XYZ');
    cup.scale.setScalar(1.22 * max(.001, 1 - step(away, .3, .8)));
    cup.visible = away < .8;
    upright.set(0, 1, -bow * .6);
    centre.copy(C).addScaledVector(upright, -.001);
    offerArm(centre, F, upright, .4, .42, .15);
    freeArm(P, G, N, index + .05 * voice, rest - .1 * voice * w.speaking, thumb);

    // The vessel attends. Its lid nods on the syllables.
    const heed = .3 * w.idle + .95 * w.listening + .1 * w.thinking + .75 * w.speaking + .8 * w['needs-you'] + .4 * w.approved;
    neck.rotation.set(0, yaw + heed * f.look.yaw - .7 * turn + .05 * sway * w.idle + .1 * w.unbound, 0);
    jar.rotation.set(pitch + heed * f.look.pitch + .05 * voice + .16 * beat * (w.approved + .5 * w.listening) - .4 * bow * w['needs-you'],
      0, tilt + .018 * (live ? sin(t * .8 + 1) : 0), 'ZXY');
    const open = lidSpring.to(.035 * w.listening + .30 * voice + .02 + .05 * beat, dt);
    lid.rotation.x = -max(0, open);
    ember.emissiveIntensity = (.7 + 3.4 * voice + 1.1 * w.listening + .5 * f.night) * present;
    breath.material.opacity = (.05 + .32 * voice + .1 * w.listening) * (.55 + .45 * f.night) * step(present, .85, 1);

    // Signals live on the rim: a waiting amber, or one mint glint going round.
    const wait = w['needs-you'], yes = w.approved, slow = live ? .5 + .5 * sin(t * 2.1) : .7;
    halo.uniforms.tint.value.copy(gold).lerp(amber, wait).lerp(mint, yes);
    halo.uniforms.head.value = yes > .5 ? -2.2 + 4.4 * step(phase, .15, 1.9) : t * .7;
    halo.uniforms.sweep.value = .25 + .45 * w.thinking + .75 * yes + .3 * wait;
    halo.uniforms.level.value = .12 + .12 * f.night + (.55 + .3 * slow) * wait + .5 * yes;
    warmth.material.color.copy(halo.uniforms.tint.value);
    warmth.material.opacity = ((.08 + .12 * f.night) + (.36 + .16 * slow) * wait + .5 * yes) * step(present, .8, 1) * (1 - away);
    tea.emissive.copy(amber).lerp(mint, .7 * yes);
    tea.emissiveIntensity = .22 + .3 * f.night + 1.5 * wait + 1.3 * yes;
    steam.uniforms.clock.value = t;
    steam.uniforms.level.value = (.34 + .16 * w.thinking) * step(present, .85, 1) * (1 - away);
    halo.visible = steam.visible = present > .7;
  } };
}
