import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { walnutTexture } from '../world/concrete';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

/**
 * Signet: the keeper of the seal.
 *
 * A desk seal press, turned into a small stout creature. The walnut bed is its lower jaw, the
 * brass head is its upper one, and the seam between them is a smile with light behind it. The
 * lever is its one arm. A crank slides in the turret above the ram. The lever can index
 * around the crown while the die stays registered to the tablet below.
 *
 * It asks by putting out a wax tablet with an empty ring on it. When you approve it takes the
 * tablet back, throws its whole weight on the lever, and shows you the mark.
 */

const { PI, sin, cos, abs, min, max, hypot, exp, sign, sqrt } = Math;
const TAU = PI * 2;
const clamp = (x: number, a: number, b: number) => min(max(x, a), b);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** One value per mood: idle, listening, thinking, speaking, needs-you, approved, unbound. */
const per = (w: Record<Mood, number>, idle: number, listen: number, think: number, speak: number, ask: number, yes: number, sleep: number) =>
  w.idle * idle + w.listening * listen + w.thinking * think + w.speaking * speak +
  w['needs-you'] * ask + w.approved * yes + w.unbound * sleep;

// ── Form ───────────────────────────────────────────────────────────────────────────────────
// The body is measured from the underside of the bed. The jaws meet at LIP.

const HALF_W = 0.222;
const HALF_D = 0.205;
const LIP = 0.2;
const CROWN = 0.268;
const SMILE = 0.058;

/** A squared-off round plan: soft corners, a flat enough front for a face. */
function plan(angle: number, r: number, out: Vector3, power = 3.3) {
  const s = sin(angle), c = cos(angle);
  const k = Math.pow(Math.pow(abs(s), power) + Math.pow(abs(c), power), -1 / power);
  return out.set(HALF_W * r * k * s, 0, HALF_D * r * k * c);
}
/** The lips lift from the middle to the corners, then run level round to the hinge. */
const grin = (angle: number) => (cos(angle) > 0 ? SMILE * sin(angle) ** 2 : SMILE);

type Surface = (u: number, v: number, out: Vector3) => Vector3;

/** Mesh a surface. When it closes on itself in u the normals are joined across the seam. */
function mesh(f: Surface, nu: number, nv: number, closed = true): BufferGeometry {
  const position = new Float32Array((nu + 1) * (nv + 1) * 3);
  const uv = new Float32Array((nu + 1) * (nv + 1) * 2);
  const index: number[] = [];
  const p = new Vector3();
  for (let j = 0, n = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++, n++) {
      f(i / nu, j / nv, p).toArray(position, n * 3);
      uv[2 * n] = i / nu;
      uv[2 * n + 1] = j / nv;
      if (i < nu && j < nv) index.push(n, n + 1, n + nu + 1, n + 1, n + nu + 2, n + nu + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (closed) {
    const n = g.getAttribute('normal');
    for (let j = 0; j <= nv; j++) {
      const a = j * (nu + 1), b = a + nu;
      p.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, p.x, p.y, p.z);
      n.setXYZ(b, p.x, p.y, p.z);
    }
  }
  return g;
}

/** A profile of [radius, height, how much of the grin] swept round the plan. */
type Row = readonly [number, number, number];
function shell(rows: readonly Row[], nu = 112, relief?: (angle: number, v: number) => number) {
  const f: Surface = (u, v, out) => {
    const at = v * (rows.length - 1);
    const i = min(rows.length - 2, Math.floor(at)), k = at - i;
    const angle = (u - 0.5) * TAU;
    const r = lerp(rows[i][0], rows[i + 1][0], k) * (relief ? relief(angle, v) : 1);
    plan(angle, r, out);
    out.y = lerp(rows[i][1], rows[i + 1][1], k) + lerp(rows[i][2], rows[i + 1][2], k) * grin(angle);
    return out;
  };
  return mesh(f, nu, rows.length - 1);
}

const HEAD_ROWS = 26;
/** The brass head, lip to crown. A superellipse in section, so it is a loaf and not a ball. */
function head(angle: number, v: number, out: Vector3, lift = 0) {
  const a = (v * PI) / 2;
  const r = Math.pow(max(cos(a), 0), 0.58), y = Math.pow(sin(a), 0.88);
  plan(angle, r + lift / 0.21, out);
  out.y = LIP + 0.014 + CROWN * y + lift * y + grin(angle) * Math.pow(1 - y, 1.4);
  return out;
}
/** The walnut bed, underside to lip. */
const bedRadius = (v: number) => 0.83 + 0.17 * Math.pow(sin((v * PI) / 2), 0.75);
function bed(angle: number, v: number, out: Vector3, lift = 0) {
  plan(angle, bedRadius(v) + lift / 0.21, out);
  out.y = 0.012 + (LIP - 0.018) * v + grin(angle) * v ** 2.2;
  return out;
}

const loose = (g: BufferGeometry) => {
  g.deleteAttribute('uv');
  if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
  return g;
};
const fuse = (...parts: BufferGeometry[]) => mergeGeometries(parts.map(loose))!;
const lathe = (profile: [number, number][], segments = 48) =>
  new LatheGeometry(profile.map((p) => new Vector2(...p)), segments);
const tube = (points: Vector3[], radius: number, closed = false, segments = points.length * 2, sides = 10) =>
  new TubeGeometry(new CatmullRomCurve3(points, closed, 'centripetal'), segments, radius, sides, closed);

/** A bead that follows a lip all the way round. */
function bead(r: number, y: number, thickness: number) {
  const points: Vector3[] = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const p = plan(a, r, new Vector3());
    p.y = y + grin(a);
    points.push(p);
  }
  return tube(points, thickness, true, 144);
}

/** A strap laid over a surface: raised, with a rolled edge. u runs across, v along. */
function strap(on: (a: number, v: number, out: Vector3, lift: number) => Vector3, middle: number, half: number, v0: number, v1: number, lift: number) {
  return mesh(
    (u, v, out) => {
      const x = u * 2 - 1;
      const edge = min(1, (1 - abs(x)) * 5) * min(1, min(v, 1 - v) * 14);
      return on(middle + half * x, lerp(v0, v1, v), out, lift * sqrt(max(0, 1 - (1 - edge) ** 2)) - 0.002);
    },
    14,
    24,
    false,
  );
}

/** The two rocker feet: a clog with a sole cut to one arc, so that it can roll. */
const ROCK = 0.2;
const sole = (z: number) => ROCK - sqrt(max(0, ROCK * ROCK - z * z));
function clog(): { upper: BufferGeometry; under: BufferGeometry; welt: BufferGeometry } {
  const NU = 44, NV = 40, CUT = 9;
  const whole = mesh(
    (u, v, out) => {
      const k = v * PI;
      const s = -cos(k);
      const z = 0.016 + 0.13 * s;
      // Seen from above it is a blunt almond, broad at the toe.
      const width = (0.056 + 0.012 * s) * Math.pow(max(0, sin(k)), 0.5);
      const floor = sole(z);
      const instep = 0.092 - 0.03 * smooth(-0.02, 0.1, z) + 0.028 * smooth(0.08, 0.15, z) ** 2;
      const top = lerp(floor + 0.03, instep, Math.pow(max(0, sin(k)), 0.42));
      const a = u * TAU;
      const c = sin(a), h = -cos(a);
      const e = 2 / 3;
      const y = 0.5 + 0.5 * sign(h) * Math.pow(abs(h), e);
      return out.set(width * sign(c) * Math.pow(abs(c), e), lerp(floor, top, y), z);
    },
    NU,
    NV,
  );
  // One surface, two materials: a walnut sole and a brass upper, with a welt over the join.
  const p = whole.getAttribute('position');
  const a: number[] = [], b: number[] = [];
  const all = whole.getIndex()!;
  for (let i = 0; i < all.count; i += 6) {
    const column = (i / 6) % NU;
    const into = column < CUT || column >= NU - CUT ? a : b;
    for (let j = 0; j < 6; j++) into.push(all.getX(i + j));
  }
  const upper = whole.clone(), under = whole.clone();
  upper.setIndex(b);
  under.setIndex(a);
  const line: Vector3[] = [];
  for (let j = 1; j < NV; j++) line.push(new Vector3().fromBufferAttribute(p, j * (NU + 1) + CUT));
  for (let j = NV - 1; j > 0; j--) line.push(new Vector3().fromBufferAttribute(p, j * (NU + 1) + NU - CUT));
  return { upper, under, welt: tube(line, 0.0042, true, 120, 8) };
}

/** The seal: the hall in plan. A round room, its piers, four ways out and the table at the middle. */
function seal(): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.translate(size / 2, size / 2);
  c.strokeStyle = c.fillStyle = '#fff';
  c.lineCap = 'butt';
  const ring = (r: number, w: number, from = 0, to = TAU) => {
    c.lineWidth = w;
    c.beginPath();
    c.arc(0, 0, r, from, to);
    c.stroke();
  };
  ring(236, 11);
  for (let i = 0; i < 4; i++) {
    const a = (i * PI) / 2;
    // The wall between two doors.
    ring(158, 30, a + 0.27, a + PI / 2 - 0.27);
    c.save();
    c.rotate(a);
    // A vaulted way out, with steps.
    c.lineWidth = 11;
    c.beginPath();
    c.moveTo(-44, -168);
    c.lineTo(-44, -212);
    c.moveTo(44, -168);
    c.lineTo(44, -212);
    c.stroke();
    c.fillRect(-26, -196, 52, 9);
    c.restore();
  }
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) * TAU) / 12;
    c.beginPath();
    c.arc(112 * cos(a), 112 * sin(a), 10, 0, TAU);
    c.fill();
  }
  ring(66, 10);
  c.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * TAU) / 16 - PI / 2, r = i % 4 === 0 ? 48 : i % 2 === 0 ? 24 : 15;
    c.lineTo(r * cos(a), r * sin(a));
  }
  c.fill();
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const eyeVertex = /* glsl */ `
varying vec3 vPlace;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vPlace = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-p.xyz);
  gl_Position = projectionMatrix * p;
}`;
const eyeFragment = /* glsl */ `
uniform vec3 glass;
uniform vec3 tint;
uniform vec3 hot;
uniform vec2 gaze;
uniform vec2 open;
uniform float happy;
uniform float lid;
uniform float slope;
uniform float level;
uniform float shine;
uniform vec3 brass;
uniform float shut;
varying vec3 vPlace;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  // Eye units: 1 is the half height of the socket.
  vec2 q = vPlace.xy / 0.058 - gaze;
  float round = (length(q / open) - 1.0) * min(open.x, open.y);
  vec2 h = q - vec2(0.0, -0.26);
  // A happy eye: one thick arch with round ends.
  float smile = abs(length(h) - 0.5) - 0.115;
  smile = h.y > 0.0 ? smile : length(vec2(abs(h.x) - 0.5, h.y)) - 0.115;
  float d = mix(round, smile, happy);
  // A brass eyelid. Its edge is level when it is up and bows as it comes down.
  vec2 s = vPlace.xy / 0.058;
  float edge = s.y - lid - slope * s.x - 0.42 * s.x * s.x * smoothstep(0.3, -0.4, lid);
  float lit = smoothstep(0.045, -0.045, d);
  // A pupil, so you can see where it is looking, and a catchlight in it.
  vec2 e = q - gaze * 0.75;
  float pupil = smoothstep(0.045, -0.045, (length(e * vec2(1.12, 1.0)) - 0.4)) * (1.0 - happy) * smoothstep(0.1, 0.3, open.y);
  float spark = smoothstep(0.04, -0.04, length(e - vec2(-0.13, 0.16)) - 0.105);
  lit *= 1.0 - pupil * (1.0 - 0.95 * spark);
  float aura = exp(-max(d, 0.0) * 5.5) * mix(0.3, 0.14, happy);
  vec3 light = mix(tint, hot, lit * smoothstep(0.1, -0.5, d) * 0.75);
  float facing = max(dot(normalize(vNormal), normalize(vView)), 0.0);
  float rim = pow(1.0 - facing, 3.0);
  vec3 n = normalize(vNormal);
  float window = smoothstep(0.93, 0.985, dot(n, normalize(vec3(-0.36, 0.52, 0.78))));
  vec3 colour = glass * (0.55 + 0.6 * rim) + vec3(1.0, 0.95, 0.88) * shine * (0.2 * window + 0.22 * rim);
  colour += light * (lit + aura) * level;
  float cover = max(smoothstep(-0.02, 0.02, edge), smoothstep(-0.085, -0.125, edge) * smoothstep(0.8, 1.0, shut));
  float shade = (0.34 + 0.5 * max(dot(n, normalize(vec3(-0.4, 0.75, 0.55))), 0.0) + 0.5 * window) * (0.16 + 0.84 * shine);
  colour = mix(colour * (1.0 - 0.45 * smoothstep(-0.2, 0.0, edge)), brass * (shade + 0.14 * level * (1.0 - shine)), cover);
  gl_FragColor = vec4(colour, 1.0);
  #include <colorspace_fragment>
}`;

const flat = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The wax: an empty ring that waits, then the mark. */
const waxFragment = /* glsl */ `
uniform sampler2D print;
uniform vec3 wax;
uniform vec3 amber;
uniform vec3 mint;
uniform vec3 hot;
uniform float ask;
uniform float pulse;
uniform float mark;
uniform float heat;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - vec2(0.5, 0.5)) * vec2(1.0, 1.12);
  float r = length(p);
  float turn = atan(p.y, p.x) / 6.2831853;
  float dash = smoothstep(0.17, 0.23, abs(fract(turn * 16.0) - 0.5));
  float ring = smoothstep(0.036, 0.022, abs(r - 0.35 - 0.02 * pulse)) * dash;

  float drawn = texture2D(print, p * 1.12 + 0.5).a * step(r, 0.445);
  float well = exp(-r * r * 9.0);
  vec3 colour = wax * (1.0 - 0.3 * mark * step(r, 0.42));
  colour += amber * ask * (ring * (0.82 + 0.18 * pulse) + well * (0.12 + 0.26 * pulse) * (1.0 - ring));
  colour += mark * (mix(mint, hot, 0.3 * heat) * drawn * (1.0 + 0.9 * heat) + mint * well * (0.16 + 0.5 * heat));
  gl_FragColor = vec4(colour, 1.0);
  #include <colorspace_fragment>
}`;

/** Light on the floor: the print it arrives on, and the ring that leaves with each stamp. */
const floorFragment = /* glsl */ `
uniform sampler2D print;
uniform vec3 tint;
uniform float printed;
uniform float ring;
uniform float strength;
uniform float pool;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float a = texture2D(print, p * 0.72 + 0.5).a * step(r, 0.68) * printed;
  float w = 0.02 + 0.05 * ring;
  a += exp(-pow((r - ring) / w, 2.0)) * strength;
  a += exp(-r * r * 5.0) * pool;
  a *= smoothstep(1.0, 0.86, r);
  gl_FragColor = vec4(tint, clamp(a, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

// The stamp, in seconds from the moment you approve. Wind up, fall, hold the contact, let go.
const WHEN = [0, 0.17, 0.265, 0.42, 0.62, 0.86] as const;
const STAMP = {
  lever: [62, 106, -4, -2, 100, 88],
  jaw: [0.1, 0.33, -0.01, -0.01, 0.3, 0.24],
  ram: [0, -0.012, 0.006, 0.006, -0.01, 0],
  rise: [0, 0.026, -0.05, -0.046, 0.062, 0],
  squash: [0, 0.075, -0.12, -0.1, 0.07, 0],
  pitch: [0, -0.12, 0.09, 0.08, -0.14, -0.1],
} as const;
const REACH = WHEN[2];
function key(e: number, v: readonly number[]) {
  if (e >= WHEN[5]) return v[5];
  let i = 0;
  while (e >= WHEN[i + 1]) i++;
  const k = (e - WHEN[i]) / (WHEN[i + 1] - WHEN[i]);
  // The blow gathers speed all the way to the wax. Everything else eases.
  return lerp(v[i], v[i + 1], i === 1 ? k * k * k : k * k * (3 - 2 * k));
}

const HIP = 0.128;
const STANCE = 0.112;

export function signet(): Candidate {
  const root = new Group();
  const rig = new Group();
  root.add(rig);
  const joint = (parent: Group, x = 0, y = 0, z = 0) => {
    const g = new Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const wear = (parent: Group, material: Material, ...parts: BufferGeometry[]) => {
    const m = new Mesh(parts.length > 1 ? fuse(...parts) : parts[0], material);
    parent.add(m);
    return m;
  };

  const ember = new Color(TONE.bronze).lerp(new Color(TONE.gilt), 0.12).getHex();
  const brass = finish(TONE.brass, 0.3, 0.72, ember, 0);
  brass.color.lerp(new Color(TONE.gilt), 0.35);
  brass.envMapIntensity = 1.5;
  const trim = finish(TONE.gilt, 0.2, 0.78, ember, 0);
  const bronze = finish(TONE.bronze, 0.36, 0.6, TONE.bronze, 0);
  // At night the room provides little reflection. Sweep a soft strip of the
  // instrument's own light across the brass, keeping the recesses dark.
  const edgeLight = { value: 0 };
  for (const metal of [brass, trim, bronze]) {
    metal.onBeforeCompile = (shader) => {
      shader.uniforms.edgeLight = edgeLight;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float edgeLight;')
        .replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          vec3 eye = normalize(vViewPosition);
          vec3 bounce = reflect(-eye, normal);
          float rim = pow(1.0 - clamp(dot(eye, normal), 0.0, 1.0), 3.0);
          float strip = exp(-28.0 * pow(abs(bounce.x + 0.38 + 0.15 * bounce.y), 2.0));
          totalEmissiveRadiance += edgeLight * diffuseColor.rgb * (0.66 * rim + 0.55 * strip + 0.19 * max(0.0, bounce.y));
        `);
    };
  }
  const walnut = finish(0xffffff, 0.4, 0.02, TONE.walnut, 0);
  walnut.color.set(TONE.walnut).multiplyScalar(2.1);
  walnut.map = walnutTexture();
  walnut.map.repeat.set(1, 1);
  const peg = finish(TONE.walnut, 0.36, 0.04, TONE.walnut, 0);
  peg.color.multiplyScalar(1.35);
  const dark = finish(TONE.walnut, 0.5, 0.2, TONE.light, 0);
  dark.color.multiplyScalar(0.45);
  const lamp = finish(TONE.light, 0.4, 0, TONE.light, 1);
  const print = seal();

  /** Where the seal comes down: forward of the middle, so it shows in the smile. */
  const BITE = 0.096;
  // ── The bed: lower jaw ─────────────────────────────────────────────────────────────────
  const body = joint(rig, 0, HIP);
  const REEDS = 34;
  const staves = mesh(
      (u, v, out) => {
        const angle = (u - 0.5) * TAU;
        // Reeded like the columns, dying out at the top and bottom.
        const reed = abs(cos((angle * REEDS) / 2)) ** 0.6 - 0.75;
        return bed(angle, v, out, 0.0105 * reed * smooth(0.1, 0.22, v) * smooth(0.84, 0.74, v));
      },
      340,
      26,
    );
  {
    // The grain runs up the staves.
    const uv = staves.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.3, uv.getX(i) * 3);
  }
  wear(body, walnut, staves);
  wear(
    body,
    trim,
    bead(0.972, LIP - 0.004, 0.0125),
    // The foot of the bed: a plain moulding.
    shell([
      [0.1, -0.012, 0],
      [0.76, -0.012, 0],
      [0.85, -0.009, 0],
      [0.885, 0.001, 0],
      [0.885, 0.009, 0],
      [0.86, 0.017, 0],
      [0.8, 0.02, 0],
    ]),
  );
  wear(
    body,
    dark,
    shell([
      [0.955, LIP, 1],
      [0.915, LIP - 0.006, 1],
      [0.89, LIP - 0.02, 0.7],
      [0.86, LIP - 0.032, 0.15],
      [0.8, LIP - 0.034, 0],
      [0.01, LIP - 0.034, 0],
    ]),
  );
  // Light behind the teeth: a thin lining just inside the lip, and the lower die.
  wear(
    body,
    lamp,
    shell([
      [0.905, LIP + 0.022, 1],
      [0.895, LIP - 0.014, 1],
    ]),
    lathe([
      [0.086, -0.004],
      [0.086, 0.002],
      [0.082, 0.006],
      [0, 0.006],
    ]).translate(0, LIP - 0.03, BITE),
  );
  const breath = glow(TONE.light, 0.4, 0.3);
  breath.position.set(0, LIP + 0.02, 0.12);
  body.add(breath);

  // A medallion of the seal on its chest.
  const medal = joint(body);
  {
    const p = bed(0, 0.42, new Vector3(), 0.002), q = bed(0, 0.56, new Vector3(), 0.002);
    medal.position.copy(p);
    medal.position.addScaledVector(new Vector3(0, p.z - q.z, q.y - p.y).normalize(), 0.006);
    medal.rotation.x = Math.atan2(q.z - p.z, q.y - p.y);
    wear(
      medal,
      trim,
      lathe([
        [0.058, -0.012],
        [0.058, 0.003],
        [0.056, 0.009],
        [0.051, 0.011],
        [0.047, 0.008],
        [0.046, 0.002],
      ]).rotateX(PI / 2),
    );
    const face = finish(TONE.bronze, 0.42, 0.5);
    wear(medal, face, new CircleGeometry(0.047, 48).translate(0, 0, 0.003));
    const lines = finish(TONE.gilt, 0.3, 0.7, TONE.brass, 0.12);
    lines.map = print;
    lines.alphaTest = 0.42;
    const etched = wear(medal, lines, new CircleGeometry(0.043, 48).translate(0, 0, 0.0045));
    etched.userData.quiet = true;
  }

  // ── The head: upper jaw, hung from a hinge at the back ─────────────────────────────────
  const HINGE = new Vector3(0, LIP + SMILE, -HALF_D - 0.006);
  const jaw = joint(body, HINGE.x, HINGE.y, HINGE.z);
  const skull = joint(jaw, -HINGE.x, -HINGE.y, -HINGE.z);
  wear(skull, brass, mesh((u, v, out) => head((u - 0.5) * TAU, v * 0.93, out), 128, HEAD_ROWS));
  wear(
    skull,
    trim,
    bead(0.972, LIP + 0.013, 0.013),
    strap(head, PI, 0.24, 0.0, 0.86, 0.026),
    strap(head, PI, 0.3, 0.0, 0.8, 0.008),
    strap(head, PI / 2, 0.16, 0.02, 0.8, 0.006),
    strap(head, -PI / 2, 0.16, 0.02, 0.8, 0.006),
    // Screw heads down each strap.
    ...[-1, 1].flatMap((side) =>
      [0.12, 0.6].map((v) => {
        const at = head((side * PI) / 2, v, new Vector3(), 0.006);
        const out = at.clone().sub(new Vector3(0, LIP + 0.06, 0)).normalize();
        return lathe([
          [0.0088, -0.002],
          [0.0088, 0.0012],
          [0.0066, 0.0034],
          [0.002, 0.0036],
          [0.002, 0.0016],
          [0, 0.0016],
        ], 20)
          .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), out))
          .translate(at.x, at.y, at.z);
      }),
    ),
  );
  wear(
    skull,
    dark,
    shell([
      [0.01, LIP + 0.075, 0],
      [0.8, LIP + 0.07, 0],
      [0.88, LIP + 0.05, 0.3],
      [0.92, LIP + 0.02, 1],
      [0.955, LIP + 0.012, 1],
    ]),
  );
  // Three hinge knuckles sit behind the bed. The carriage rises with the head.
  wear(
    body,
    bronze,
    ...[-0.062, 0, 0.062].map((x) => new CylinderGeometry(0.0205, 0.0205, 0.054, 28).rotateZ(PI / 2).translate(x, HINGE.y, HINGE.z - 0.014)),
  );
  wear(body, brass, strap(bed, PI, 0.24, 0.12, 1.0, 0.02));
  wear(body, trim, strap(bed, PI, 0.3, 0.1, 1.0, 0.007));
  const carriage = joint(body, 0, HINGE.y - 0.02, HINGE.z - 0.014);
  wear(carriage, bronze, new CylinderGeometry(0.04, 0.04, 1, 32).scale(1.55, 1, 0.52).translate(0, 0.5, 0));
  wear(carriage, trim, ...[-0.044, 0.044].map(x => new CylinderGeometry(0.007, 0.007, 1, 16).translate(x, 0.5, -0.018)));
  wear(jaw, brass, new CylinderGeometry(0.022, 0.022, 0.177, 28).rotateZ(PI / 2).translate(0, 0, -0.014));
  // A line of light down its back, so there is something to follow.
  wear(body, lamp, strap(bed, PI, 0.028, 0.2, 0.86, 0.0245));
  wear(skull, lamp, strap(head, PI, 0.032, 0.07, 0.8, 0.031));
  // Telescopic guides stay vertical in the bed, with a shoulder seated under the dome.
  const guides = joint(body, 0, LIP - 0.02, -0.115);
  for (const x of [-0.145, 0.145]) {
    wear(body, bronze, lathe([
      [0.038, 0], [0.038, 0.029], [0.032, 0.032], [0.029, 0.066],
      [0.032, 0.068], [0.032, 0.075], [0.018, 0.078],
    ], 28).translate(x, LIP - 0.022, -0.115));
    wear(guides, trim, new CylinderGeometry(0.019, 0.019, 1, 24).translate(x, 0.5, 0));
  }
  wear(
    jaw,
    trim,
    ...[-0.1, 0.1].map((x) => new SphereGeometry(0.017, 20, 12).scale(0.7, 1, 1).translate(x, 0, -0.014)),
  );

  // The face: two enamel sockets, close together, and two walnut brows.
  const eyeUniforms = {
    glass: { value: new Color(TONE.ink) },
    tint: { value: new Color(TONE.light) },
    hot: { value: new Color(TONE.lightHot) },
    shine: { value: 1 },
    brass: { value: new Color(TONE.brass).lerp(new Color(TONE.gilt), 0.35) },
  };
  const eyes = [-1, 1].map((side) => {
    const socket = joint(skull);
    const at = head(side * 0.3, 0.33, new Vector3(), 0);
    socket.position.set(side * 0.0585, at.y - 0.003, at.z + 0.0015);
    socket.rotation.set(-0.16, side * 0.13, 0, 'YXZ');
    const uniforms = {
      ...eyeUniforms,
      gaze: { value: new Vector2() },
      open: { value: new Vector2(0.55, 0.7) },
      happy: { value: 0 },
      lid: { value: 2 },
      shut: { value: 0 },
      slope: { value: 0 },
      level: { value: 1 },
    };
    wear(
      socket,
      new ShaderMaterial({ uniforms, vertexShader: eyeVertex, fragmentShader: eyeFragment }),
      new SphereGeometry(1, 40, 24).scale(0.0475, 0.058, 0.017),
    );
    const rim: Vector3[] = [];
    for (let i = 0; i < 40; i++) rim.push(new Vector3(0.05 * cos((i / 40) * TAU), 0.0605 * sin((i / 40) * TAU), 0.001));
    wear(socket, trim, tube(rim, 0.0068, true, 80));
    const brow = joint(socket);
    wear(brow, peg, new CapsuleGeometry(0.0108, 0.05, 8, 20).rotateZ(PI / 2).scale(1, 1, 0.85));
    return { side, uniforms, brow };
  });

  // ── The shaft: the turret turns above a registered die ───────────────────────────────────────
  const TOP = LIP + 0.014 + CROWN;
  wear(
    skull,
    trim,
    lathe([
      [0.098, -0.016],
      [0.1, -0.004],
      [0.095, 0.003],
      [0.08, 0.006],
      [0.076, 0.012],
      [0.07, 0.016],
      [0.03, 0.017],
    ]).translate(0, TOP - 0.004, 0),
  );
  const shaft = joint(skull);
  const ram = joint(skull);
  wear(
    ram,
    bronze,
    new CylinderGeometry(0.039, 0.039, 0.18, 32).translate(0, LIP + 0.12, BITE),
  );
  wear(
    ram,
    peg,
    lathe([
      [0.058, 0.036],
      [0.066, 0.042],
      [0.064, 0.052],
      [0.052, 0.06],
      [0.03, 0.062],
    ]).translate(0, LIP + 0.012, BITE),
  );
  const block = (half: number, corner: number, depth: number) => {
    const s = new Shape();
    s.moveTo(-half + corner, -half);
    s.lineTo(half - corner, -half);
    s.absarc(half - corner, -half + corner, corner, -PI / 2, 0, false);
    s.lineTo(half, half - corner);
    s.absarc(half - corner, half - corner, corner, 0, PI / 2, false);
    s.lineTo(-half + corner, half);
    s.absarc(-half + corner, half - corner, corner, PI / 2, PI, false);
    s.lineTo(-half, -half + corner);
    s.absarc(-half + corner, -half + corner, corner, PI, PI * 1.5, false);
    return new ExtrudeGeometry(s, { depth, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 3, curveSegments: 8 });
  };
  // A stepped tool holder and a matching stationary platen. Keep both
  // centred under the crosshead when the turret indexes to another mark.
  wear(ram, trim, block(0.075, 0.014, 0.024).rotateX(-PI / 2).translate(0, LIP + 0.016, BITE));
  wear(ram, bronze, block(0.068, 0.012, 0.007).rotateX(-PI / 2).translate(0, LIP + 0.004, BITE));
  wear(body, bronze, block(0.092, 0.018, 0.044).rotateX(-PI / 2).translate(0, LIP - 0.033, BITE));
  wear(body, trim, block(0.095, 0.016, 0.009).rotateX(-PI / 2).translate(0, LIP + 0.011, BITE));

  // The mirrored floor plan on the face of the die leaves the upright print on wax.
  const stamp = finish(TONE.gilt, 0.26, 0.72, TONE.brass, 0.32);
  stamp.map = print;
  stamp.alphaTest = 0.42;
  const relief = wear(ram, stamp, new CircleGeometry(0.063, 48).rotateX(PI / 2).translate(0, LIP - 0.001, BITE));
  relief.scale.x = -1;
  wear(ram, lamp, lathe([
    [0.039, 0.067], [0.047, 0.069], [0.047, 0.076], [0.039, 0.078],
  ]).translate(0, LIP, BITE));
  const turret = joint(shaft, 0, TOP + 0.012);
  wear(
    turret,
    brass,
    lathe([
      [0.066, 0],
      [0.067, 0.008],
      [0.062, 0.016],
      [0.05, 0.02],
      [0.046, 0.026],
      [0.046, 0.036],
      [0.04, 0.042],
      [0, 0.043],
    ]),
  );
  // Two cheeks and a pin.
  const cheek = (z: number) => {
    const s = new Shape();
    s.moveTo(-0.028, 0);
    s.lineTo(-0.024, 0.034);
    s.absarc(0, 0.034, 0.024, PI, 0, true);
    s.lineTo(0.028, 0);
    return new ExtrudeGeometry(s, { depth: 0.008, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 14 }).translate(0, 0.032, z);
  };
  const PIN = 0.085;
  wear(
    turret,
    trim,
    cheek(0.017).scale(1.2, 1.25, 1),
    cheek(-0.025).scale(1.2, 1.25, 1),
    new CylinderGeometry(0.0105, 0.0105, 0.064, 20).rotateX(PI / 2).translate(0, PIN, 0),
    new SphereGeometry(0.0135, 18, 10).scale(1, 1, 0.6).translate(0, PIN, 0.031),
    new SphereGeometry(0.0135, 18, 10).scale(1, 1, 0.6).translate(0, PIN, -0.031),
  );
  // The lever: its one arm. Bent so that when it is locked down it lies over the shoulder.
  const lever = joint(turret, 0, PIN);
  lever.scale.set(0.79, 0.79, 1);
  const arm = [
    [0.03, 0.0],
    [0, 0],
    [-0.06, 0.01],
    [-0.125, 0.012],
    [-0.185, -0.004],
    [-0.23, -0.036],
    [-0.258, -0.078],
  ].map(([x, y]) => new Vector3(x, y, 0));
  {
    const curve = new CatmullRomCurve3(arm, false, 'centripetal');
    const g = new TubeGeometry(curve, 48, 1, 18, false);
    // Forged: deep and strong at the pin, slim at the grip.
    const p = g.getAttribute('position');
    const centre = new Vector3();
    for (let i = 0; i <= 48; i++) {
      curve.getPointAt(i / 48, centre);
      const k = i / 48;
      const deep = lerp(0.027, 0.0145, Math.pow(k, 0.6)), broad = lerp(0.0145, 0.0125, k);
      for (let j = 0; j <= 18; j++) {
        const n = i * 19 + j;
        p.setXYZ(
          n,
          centre.x + (p.getX(n) - centre.x) * deep,
          centre.y + (p.getY(n) - centre.y) * deep,
          centre.z + (p.getZ(n) - centre.z) * broad,
        );
      }
    }
    g.computeVertexNormals();
    const end = arm[6].clone().sub(arm[5]).normalize();
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), end);
    wear(
      lever,
      trim,
      g,
      new SphereGeometry(0.027, 20, 14).scale(1, 1, 0.55).translate(0.03, 0, 0),
      lathe([
        [0.014, -0.014],
        [0.024, -0.012],
        [0.0275, -0.003],
        [0.025, 0.006],
        [0.02, 0.009],
      ])
        .applyQuaternion(turn)
        .translate(arm[6].x, arm[6].y, 0),
      new SphereGeometry(0.014, 18, 12).applyQuaternion(turn).translate(arm[6].x + end.x * 0.134, arm[6].y + end.y * 0.134, 0),
    );
    // The grip: turned walnut, big enough for a real hand.
    wear(
      lever,
      peg,
      lathe([
        [0.02, 0.004],
        [0.027, 0.01],
        [0.0285, 0.018],
        [0.026, 0.024],
        [0.029, 0.034],
        [0.036, 0.056],
        [0.0405, 0.08],
        [0.0415, 0.098],
        [0.0385, 0.114],
        [0.03, 0.127],
        [0.016, 0.133],
        [0, 0.134],
      ])
        .applyQuaternion(turn)
        .translate(arm[6].x, arm[6].y, 0),
    );
  }

  // A pair of crank pins drives the exposed rod on the front of the turret.
  const pin = joint(lever, -0.057, 0.01, 0.047);
  const slider = joint(turret, -0.047, 0, 0.047);
  const tie = joint(turret);
  for (const eye of [pin, slider]) {
    wear(eye, bronze, new CylinderGeometry(0.018, 0.018, 0.036, 28).rotateX(PI / 2).translate(0, 0, -0.01));
    wear(eye, trim, new CylinderGeometry(0.009, 0.009, 0.005, 24).rotateX(PI / 2).translate(0, 0, 0.01));
  }
  wear(tie, trim, new CylinderGeometry(0.008, 0.008, 1, 18).translate(0, 0.5, 0));
  wear(slider, bronze, new CylinderGeometry(0.012, 0.012, 0.112, 24).translate(0, -0.053, 0));
  wear(turret, trim, new CylinderGeometry(0.019, 0.022, 0.018, 24).translate(-0.047, 0.002, 0.047));

  // ── The tablet ─────────────────────────────────────────────────────────────────────────
  const tray = joint(body);
  const LONG = 0.191;
  const slate = joint(tray);
  const slide = joint(body, 0, LIP + 0.021, BITE);
  wear(slide, bronze, ...[-0.069, 0.069].map(x =>
    new CylinderGeometry(0.009, 0.009, 1, 16).rotateX(PI / 2).translate(x, 0, 0.5)));
  wear(tray, trim, new CylinderGeometry(0.012, 0.012, 0.17, 20).rotateZ(PI / 2).translate(0, -0.014, 0));
  const wax = {
    print: { value: print },
    wax: { value: new Color(TONE.graphite) },
    amber: { value: new Color(TONE.amber) },
    mint: { value: new Color(TONE.mint) },
    hot: { value: new Color(TONE.lightHot) },
    ask: { value: 0 },
    pulse: { value: 0 },
    mark: { value: 0 },
    heat: { value: 0 },
  };
  {
    const w = 0.088, l = LONG / 2, c = 0.016;
    const outline = (inset: number) => {
      const s = new Shape();
      const a = w - inset, b = l - inset, r = c - inset * 0.6;
      s.moveTo(-a + r, -b);
      s.lineTo(a - r, -b);
      s.absarc(a - r, -b + r, r, -PI / 2, 0, false);
      s.lineTo(a, b - r);
      s.absarc(a - r, b - r, r, 0, PI / 2, false);
      s.lineTo(-a + r, b);
      s.absarc(-a + r, b - r, r, PI / 2, PI, false);
      s.lineTo(-a, -b + r);
      s.absarc(-a + r, -b + r, r, PI, PI * 1.5, false);
      return s;
    };
    const frame = outline(0.002);
    frame.holes.push(outline(0.0105));
    wear(slate, trim, new ExtrudeGeometry(frame, { depth: 0.008, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, -0.004).rotateX(-PI / 2));
    wear(slate, peg, new ExtrudeGeometry(outline(0.006), { depth: 0.007, bevelEnabled: false }).translate(0, 0, -0.0055).rotateX(-PI / 2));
    wear(
      slate,
      new ShaderMaterial({ uniforms: wax, vertexShader: flat, fragmentShader: waxFragment }),
      new PlaneGeometry(2 * (w - 0.009), 2 * (l - 0.009)).rotateX(-PI / 2).translate(0, 0.0028, 0),
    );
  }
  const call = glow(TONE.amber, 0.42, 0);
  call.position.set(0, 0.03, 0);
  slate.add(call);

  // ── Legs and feet ──────────────────────────────────────────────────────────────────────
  const clogShape = clog();
  const legs = [-1, 1].map((side) => {
    const foot = joint(rig);
    const shoe = joint(foot, 0, -ROCK);
    wear(shoe, brass, clogShape.upper);
    wear(shoe, peg, clogShape.under);
    wear(
      shoe,
      trim,
      clogShape.welt,
      lathe([
        [0.03, 0.058],
        [0.038, 0.074],
        [0.039, 0.084],
        [0.033, 0.091],
        [0.018, 0.093],
      ]).translate(0, 0, -0.026),
    );
    const shin = joint(rig);
    wear(
      shin,
      bronze,
      lathe([
        [0.024, 0],
        [0.0215, 0.2],
        [0.027, 0.4],
        [0.027, 0.6],
        [0.0215, 0.8],
        [0.03, 1],
      ]),
    );
    return { side, foot, shoe, shin, plant: new Follow(0, 0.06) };
  });

  // ── Light on the floor ─────────────────────────────────────────────────────────────────
  const floor = {
    print: { value: print },
    tint: { value: new Color(TONE.light) },
    printed: { value: 0 },
    ring: { value: 0 },
    strength: { value: 0 },
    pool: { value: 0 },
  };
  const spill = new Mesh(
    new PlaneGeometry(1.16, 1.16),
    new ShaderMaterial({
      uniforms: floor,
      vertexShader: flat,
      fragmentShader: floorFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
    }),
  );
  spill.rotation.x = -PI / 2;
  spill.position.y = 0.006;
  root.add(spill);

  // Combine the rigid fittings on each moving part by finish.
  for (const parent of [body, skull, ram, guides, slider, turret]) {
    for (const material of [brass, trim, bronze, lamp]) {
      const parts = parent.children.filter((m): m is Mesh => m instanceof Mesh && m.material === material);
      if (parts.length < 2) continue;
      parent.remove(...parts);
      wear(parent, material, ...parts.map(m => m.geometry));
    }
  }
  const notches = [0, 1, 2, 1];
  // ── Acting ─────────────────────────────────────────────────────────────────────────────
  const gold = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const tint = new Color();
  const jawTo = new Spring(0.03, 230, 19);
  const leverTo = new Spring(58, 130, 11);
  const riseTo = new Spring(0, 190, 17);
  const liftTo = new Spring(0, 170, 18);
  const ramTo = new Follow(0, 0.07);
  const twistTo = new Spring(0, 210, 15);
  const rollTo = new Spring(0, 90, 12);
  const pitchTo = new Spring(0, 110, 14);
  const outTo = new Follow(0, 0.064);
  const tipTo = new Spring(0, 185, 16);
  const yaw = new Follow(0, 0.13);
  const gazeX = new Follow(0, 0.05);
  const gazeY = new Follow(0, 0.05);
  const face = new Follow(0, 0.12);
  const voice = new Follow(0, 0.035);
  const hip = new Vector3(), ankle = new Vector3(), up = new Vector3(0, 1, 0), along = new Vector3();
  let mood: Mood = 'idle';
  let since = 10;
  let stride = 0;
  let marked = 0;

  return {
    root,
    update(frame) {
      const { weight: w, night } = frame;
      const still = frame.reduced;
      const dt = still ? 0 : frame.dt;
      const t = still ? 0.9 : frame.time;
      if (frame.mood !== mood) {
        mood = frame.mood;
        since = 0;
      } else since += frame.dt;
      if (still || frame.dt <= 0) since = 10;
      const awake = 1 - w.unbound;
      const ask = w['needs-you'], yes = w.approved, think = w.thinking, hear = w.listening, talk = w.speaking;
      const v = still ? 0.45 * talk : voice.to(frame.voice * talk, dt);
      const beat = still ? 0 : frame.beat;

      // ── Arrival: the print is lit on the floor, then the press comes down on it.
      const p = clamp(frame.presence, 0, 1);
      const fall = smooth(0.18, 0.72, p) ** 2;
      const land = smooth(0.72, 0.78, p) * (1 - smooth(0.78, 1, p));
      const size = smooth(0.12, 0.5, p);
      rig.visible = p > 0.13;
      rig.scale.setScalar(max(0.001, size));

      // ── Walking.
      const speed = hypot(frame.travel.x, frame.travel.z);
      const walk = still ? 0 : smooth(0.04, 0.3, speed);
      stride += dt * speed * 13;
      const heading = walk * clamp(Math.atan2(frame.travel.x, abs(frame.travel.z) + 0.12), -1.15, 1.15);
      rig.rotation.y = face.to(heading, dt);
      rig.position.y = 0.142 * (1 - fall) + 0.03 * abs(sin(stride)) * walk;

      // ── Pose.
      const stamping = mood === 'approved' && since < WHEN[5];
      const act = stamping ? smooth(0, 0.06, since) : 0;
      const sway = sin(t * 1.55);
      // It indexes the turret one detent at a time.
      const tick = t / 0.72;
      const notch = notches[Math.floor(tick) % 4];
      const next = notches[(Math.floor(tick) + 1) % 4];
      const crosswise = still ? 1 : lerp(notch, next, smooth(0, 0.34, tick % 1));
      const wave = exp(-((((t * 0.55) % 1) - 0.25) ** 2) / 0.012) * sin(t * 15) * (still ? 0 : 1);

      const lean = per(w, 0.055, 0.129, -0.084, -0.132, 0, 0, 0);
      const roll = rollTo.to(lean + w.idle * 0.024 * sway * (still ? 0 : 1) + 0.05 * talk * sin(t * 3.1) * (still ? 0 : 1) - 0.12 * frame.travel.x * (still ? 0 : 1 - walk), dt);
      const waddle = walk * 0.085 * sin(stride);
      let jawAt = jawTo.to(per(w, 0.093, 0.27, 0.036, 0.166, 0.125, 0.19, -0.004) + 0.23 * v + 0.05 * beat * (1 - yes), dt);
      let leverAt = leverTo.to(per(w, 48, 68, 21, 28, 42, 82, -4) + 34 * v - 12 * ask * max(0, wave) + 3 * w.idle * sin(t * 1.55 + 0.8), dt);
      let ramAt = ramTo.to(per(w, 0, -0.02, 0.015, 0, -0.005, -0.012, 0.004), dt);
      let rise = riseTo.to(per(w, 0, 0.006, 0.0, 0.008, 0.012, 0.012, -0.078) + 0.018 * v + 0.04 * beat * (hear + ask) - 0.024 * ask * sin(PI * smooth(0, 0.24, since)), dt);
      let pitch = pitchTo.to(per(w, 0, 0.15, -0.03, 0, 0.055, -0.1, 0.02) + 0.135 * ask * sin(PI * smooth(0, 0.3, since)) + 0.3 * frame.look.pitch * awake + 0.1 * walk, dt);
      let squash = 0.35 * (rise - per(w, 0, 0, 0, 0, 0, 0, -0.078)) - 0.16 * land;
      if (act > 0) {
        jawAt = lerp(jawAt, key(since, STAMP.jaw), act);
        leverAt = lerp(leverAt, key(since, STAMP.lever), act);
        ramAt = lerp(ramAt, key(since, STAMP.ram), act);
        rise = lerp(rise, key(since, STAMP.rise), act);
        pitch = lerp(pitch, key(since, STAMP.pitch), act);
        squash = lerp(squash, key(since, STAMP.squash), act);
        // Hand over to the springs without a jump.
        jawTo.value = jawAt;
        leverTo.value = leverAt;
        riseTo.value = rise;
        pitchTo.value = pitch;
        jawTo.velocity = leverTo.velocity = riseTo.velocity = pitchTo.velocity = 0;
      }
      const release = stamping ? 1 - smooth(0.17, REACH, since) + smooth(0.42, 0.62, since) : 1;
      const lift = 0.044 + liftTo.to(per(w, 0.098, 0.056, 0.113, 0.077, 0.09, 0.07, -0.039), dt) * release;
      const twist = twistTo.to(think * crosswise * (PI / 3) - 0.5 * ask, dt);
      const turned = yaw.to(frame.look.yaw * awake * 0.93, dt);

      // Weight on one foot at rest: the body stands over it, the other foot rocks.
      const over = 0.026 * w.idle * (1 - walk);
      body.position.set(over + 0.02 * sin(stride) * walk, HIP + min(rise, 0.02) - 0.05 * land * awake, 0);
      const air = act > 0 ? max(0, key(since, STAMP.rise)) * (since > WHEN[3] ? 1 : 0) : 0;
      rig.position.y += air;
      body.rotation.set(pitch, turned * 0.8, -roll + waddle, 'YXZ');
      body.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);

      jaw.rotation.x = -jawAt;
      guides.scale.y = lift + 0.109 + 0.11 * jawAt;
      jaw.position.y = HINGE.y + lift - 0.004 * w.unbound;
      shaft.rotation.y = -twist;
      ram.position.y = -ramAt - max(0, lift - 0.044) * 0.91;
      lever.rotation.z = (-leverAt * PI) / 180;
      carriage.scale.y = max(0.005, jaw.position.y - HINGE.y + 0.021);
      along.copy(pin.position).multiply(lever.scale).applyEuler(lever.rotation).add(lever.position);
      slider.position.y = along.y - sqrt(max(0, 0.078 ** 2 - (slider.position.x - along.x) ** 2));
      tie.position.copy(slider.position);
      along.sub(slider.position);
      tie.scale.y = along.length();
      tie.quaternion.setFromUnitVectors(up, along.normalize());

      // ── Tablet. Slides out over the lip, then tips its face to you.
      const recall = stamping && since < 0.47 ? 0 : 1;
      // Look down at the wax, send it forward, then tip it up to wait.
      const presenting = mood === 'needs-you';
      const offer = presenting ? smooth(0.09, 0.28, since) : 1;
      const out = outTo.to((ask * offer + yes) * recall, stamping && since < 0.16 ? dt * 2.6 : dt);
      const tip = tipTo.to(smooth(0.72, 0.98, out) * (1.12 + 0.06 * ask * sin(t * 2.2) * (still ? 0 : 1)), dt);
      const offered = smooth(0.56, 1, out);
      tray.position.set(0, LIP + 0.031 + 0.027 * offered, HALF_D * 0.93 + 0.037 * offered);
      slate.scale.setScalar(1 + 0.21 * offered);
      slide.scale.z = tray.position.z - BITE;
      slide.position.y = tray.position.y - 0.014;
      tray.rotation.x = tip;
      slate.position.set(0, 0, lerp(BITE - HALF_D * 0.93, LONG / 2 - 0.018, out));
      slide.visible = tray.visible = awake > 0.05;

      if (still) marked = mood === 'approved' ? 1 : 0;
      else if (mood === 'approved' && since >= REACH) marked = 1;
      else if (mood !== 'approved' && out < 0.04) marked = 0;
      const heat = mood === 'approved' ? exp(-max(0, since - REACH) * 1.6) : 0;
      const pulse = still ? 0.6 : 0.5 + 0.5 * sin(t * 4.4);
      wax.ask.value = ask * (1 - marked);
      wax.pulse.value = pulse;
      wax.mark.value = marked;
      wax.heat.value = heat;

      // ── Feet.
      for (const { side, foot, shoe, shin, plant } of legs) {
        const free = side < 0 ? w.idle * (1 - walk) : 0;
        const phase = stride + (side > 0 ? PI : 0);
        const step = walk * max(0, cos(phase));
        const reach = -walk * 0.062 * sin(phase);
        const tuck = w.unbound;
        const rock =
          plant.to(free * (-0.34 - 0.13 * sway * (still ? 0 : 1)) - 0.16 * yes * (side < 0 ? 1 : 0) + 0.12 * hear, dt) +
          walk * (0.34 * cos(phase + 1.2)) - 0.32 * (1 - fall) * (p < 0.72 ? 1 : 0);
        foot.position.set(
          side * (STANCE + 0.012 * land + 0.03 * tuck + 0.01 * ask),
          ROCK + 0.04 * step,
          reach + ROCK * rock * 0.6 + 0.012 * side * (1 - tuck) * -w.idle,
        );
        foot.rotation.set(rock, side * (0.2 + 0.36 * tuck + 0.06 * ask), 0, 'YXZ');
        shoe.position.y = -ROCK;
        ankle.set(0, 0.075 - ROCK, -0.026).applyEuler(foot.rotation).add(foot.position);
        hip.set(side * 0.094, 0.004, -0.012).multiply(body.scale).applyEuler(body.rotation).add(body.position);
        along.subVectors(hip, ankle);
        const length = along.length();
        shin.position.copy(ankle);
        shin.scale.set(1, max(0.02, length), 1);
        shin.quaternion.setFromUnitVectors(up, along.multiplyScalar(1 / max(length, 1e-4)));
      }

      // ── Face.
      const closed = still ? 0 : smooth(0.12, 0.0, abs(((t + 1.1) % 4.3) - 2.2)) * (w.idle + talk + hear * 0.6);
      const wince = act * smooth(0.12, 0.24, since) * (1 - smooth(0.42, 0.56, since));
      const joy = yes * (stamping ? smooth(0.46, 0.6, since) : 1);
      const gx = gazeX.to(clamp(frame.look.yaw * 0.42 - turned * 0.12, -0.22, 0.22) + per(w, 0, 0, 0.17, 0, 0, 0, 0), dt);
      const gy = gazeY.to(-0.4 * frame.look.pitch + per(w, 0.02, -0.02, 0.19, 0.02, 0.1, 0, -0.1) - 0.29 * ask * sin(PI * smooth(0, 0.34, since)), dt);
      tint.copy(gold).lerp(mint, joy).lerp(amber, 0.25 * ask);
      eyeUniforms.tint.value.copy(tint);
      eyeUniforms.shine.value = lerp(1, 0.3, night);
      for (const { side, uniforms: u, brow } of eyes) {
        const cocked = side > 0 ? think : 0;
        u.gaze.value.set(gx, gy);
        u.open.value.set(
          per(w, 0.64, 0.67, 0.62, 0.64, 0.67, 0.5, 0.52) + 0.1 * wince,
          max(0.045, per(w, 0.82, 0.86, 0.76, 0.82, 0.86, 0.6, 0.5) - 0.05 * v),
        );
        u.happy.value = joy;
        const shut = max(closed, wince, w.unbound);
        u.lid.value = lerp(per(w, 0.58, 1.05, 0.3, 0.66, 0.66, 1.1, 0) + 0.32 * cocked, -0.42, shut);
        u.shut.value = shut;
        u.slope.value = -side * per(w, 0.05, 0, -0.18, 0.05, 0.36, 0, 0) * (1 - shut);
        u.level.value = awake * (1.0 + 0.25 * v + 0.2 * beat);
        brow.position.set(
          side * 0.002,
          0.0785 + per(w, 0, 0.016, -0.006, 0.006, 0.012, 0.014, -0.012) + 0.022 * cocked + 0.012 * v + 0.012 * beat - 0.02 * wince,
          0.0 - 0.1 * per(w, 0, 0.016, -0.006, 0.006, 0.012, 0.014, -0.012),
        );
        brow.rotation.z = side * per(w, -0.06, -0.14, 0.2, -0.08, -0.36, -0.16, 0.0) - side * 0.34 * cocked + side * 0.3 * wince;
      }

      // ── Light.
      const flash = mood === 'approved' ? exp(-(((since - REACH - 0.02) / 0.09) ** 2)) : 0;
      const struck = mood === 'approved' && since >= REACH - 0.03 ? 1 : 0;
      const warm = tint.lerp(mint, struck);
      const power = awake * smooth(0.4, 0.9, p) * (0.85 + 0.35 * night + 0.7 * v + 0.35 * beat + 2 * flash);
      lamp.color.copy(warm).multiplyScalar(0.15 + 0.5 * awake);
      lamp.emissive.copy(warm);
      lamp.emissiveIntensity = power;
      breath.material.color.copy(warm);
      breath.material.opacity = min(1, power * smooth(0.0, 0.05, jawAt) * (0.38 - 0.2 * smooth(0.06, 0.3, jawAt)) + 0.6 * flash);
      breath.scale.set(0.46 + 0.4 * flash, 0.2 + 0.3 * min(0.5, jawAt) + 0.5 * flash, 1);
      call.material.color.copy(amber).lerp(mint, marked);
      call.material.opacity = smooth(0.6, 1, out) * (0.14 + 0.2 * night) * (marked ? 0.8 + 1.4 * heat : 0.6 + 0.6 * pulse);
      dark.emissive.copy(warm);
      dark.emissiveIntensity = power * (0.13 + 0.1 * night);
      edgeLight.value = night * (0.22 + 0.78 * awake);
      brass.emissiveIntensity = 0.23 * night * awake;
      trim.emissiveIntensity = 0.77 * night * awake;
      walnut.emissiveIntensity = 0.56 * night * awake;
      peg.emissiveIntensity = 0.3 * night * awake;
      bronze.emissiveIntensity = 0.2 * night * awake;

      floor.tint.value.copy(warm);
      floor.printed.value = smooth(0.02, 0.2, p) * (1 - smooth(0.8, 0.98, p)) * 0.9 + 0.4 * land;
      const ripple = mood === 'approved' ? clamp((since - REACH) / 0.55, 0, 1) : 1;
      const thud = smooth(0.72, 1, p);
      floor.ring.value = p < 1 ? 0.2 + 0.7 * thud : 0.22 + 0.7 * (1 - (1 - ripple) ** 2);
      floor.strength.value = p < 1 ? land * 0.9 : struck * (1 - ripple) * 0.8;
      floor.pool.value = awake * p * (0.03 + 0.16 * night + 0.3 * flash) * (1 + 0.6 * v);
    },
  };
}
