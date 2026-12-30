import {
  BufferGeometry, Color, CustomBlending, DoubleSide, Float32BufferAttribute, Group, LessEqualDepth,
  Mesh, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector2, Vector3, Vector4,
} from 'three';
import { Follow, glow, TONE, type Candidate, type Frame } from '../kit';

/**
 * Skylark, an airborne surveyor in the form of a ray. Blue silk is stretched over brass radials that
 * bend in the vertex shader, a spirit level across the brow carries its gaze, and a plumb spindle
 * below projects a fan of beams. Beams and relief share one height function, so every beam lands.
 */

const { PI, sin, cos, max, min, abs, exp, floor, sqrt } = Math;
const TAU = PI * 2;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number) => max(0, min(1, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
type P3 = [number, number, number];

/** Which deformation a vertex follows. */
const RIGID = 0, WING = 1, TAIL = 2, LOBE = 3;
/** How a surface is shaded beyond its colour. */
const PLAIN = 0, SILK = 1, VIAL = 2, LAMP = 3, ENAMEL = 4, ENGRAVED = 5;

const stock = (hex: number, rough: number, metal: number, kind = PLAIN) => ({ c: new Color(hex), rough, metal, kind });
type Stock = ReturnType<typeof stock>;
const ivory = stock(0xf0e2cb, 0.36, 0.04);
const brass = stock(0xc99a55, 0.27, 0.78);
const gilt = stock(0xf0c878, 0.22, 0.72);
const bronze = stock(0x84532c, 0.36, 0.7);
const steel = stock(0x18283a, 0.34, 0.5);
const enamel = stock(0x1f4f86, 0.18, 0.22, ENAMEL);
const silk = stock(0x1f5796, 0.42, 0.12, SILK);
const satin = stock(0xb58a4e, 0.4, 0.66, ENGRAVED);
const shield = stock(0xf0e2cb, 0.3, 0.04, ENGRAVED);
const vial = stock(0x10202c, 0.1, 0.1, VIAL);
const lamp = stock(TONE.lightHot, 0.3, 0, LAMP);

/** Collects parametric surfaces into one buffer, with normals taken from the surface itself. */
class Bench {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];
  private st: number[] = [];
  private index: number[] = [];

  skin(m: Stock, part: number, nu: number, nv: number, f: (u: number, v: number) => P3,
    st: (u: number, v: number) => [number, number] = (u, v) => [u, v]) {
    const base = this.pos.length / 3;
    const e = 1e-3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv;
      this.pos.push(...f(u, v));
      // Step in from the borders so that a pole still has a direction.
      const a = min(1 - e, max(e, u)), b = min(1 - e * 4, max(e * 4, v));
      const p = f(a - e, b), q = f(a + e, b), r = f(a, b - e), s = f(a, b + e);
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
      const vx = s[0] - r[0], vy = s[1] - r[1], vz = s[2] - r[2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = Math.hypot(x, y, z) || 1;
      this.nor.push(x / l, y / l, z / l);
      this.col.push(m.c.r, m.c.g, m.c.b);
      this.mat.push(m.rough, m.metal, m.kind, part);
      this.st.push(...st(u, v));
      if (i < nu && j < nv) {
        const k = base + i * (nv + 1) + j, n = k + nv + 1;
        this.index.push(k, n, k + 1, n, n + 1, k + 1);
      }
    }
  }

  /** A wire of changing gauge. `flat` squeezes its section vertically. */
  wire(m: Stock, part: number, path: (t: number) => P3, r0: number, r1 = r0, along = 20, around = 7, flat = 1) {
    const radius = (t: number) => mix(r0, r1, t) * sqrt(clamp(min(t, 1 - t) * 40 + 0.02));
    this.skin(m, part, along, around, (t, v) => {
      const c = path(t), a = path(max(0, t - 0.01)), b = path(min(1, t + 0.01));
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
      const l = Math.hypot(tx, ty, tz) || 1;
      tx /= l; ty /= l; tz /= l;
      // The side vector comes from whichever axis the wire runs across.
      const upright = abs(ty) > 0.9;
      let sx = upright ? 0 : -tz, sy = upright ? tz : 0, sz = upright ? -ty : tx;
      const k = Math.hypot(sx, sy, sz) || 1;
      sx /= k; sy /= k; sz /= k;
      const nx = sy * tz - sz * ty, ny = sz * tx - sx * tz, nz = sx * ty - sy * tx;
      const w = radius(t), g = cos(v * TAU) * w, h = sin(v * TAU) * w * flat;
      return [c[0] + sx * g + nx * h, c[1] + sy * g + ny * h, c[2] + sz * g + nz * h];
    });
  }

  bead(m: Stock, part: number, c: P3, rx: number, ry = rx, rz = rx, n = 12) {
    this.skin(m, part, n, n, (u, v) => [
      c[0] + rx * sin(PI * v) * cos(TAU * u), c[1] + ry * cos(PI * v), c[2] + rz * sin(PI * v) * sin(TAU * u)]);
  }

  /** Turned work about Y, from [height, radius] stations, with optional fluting. */
  turn(m: Stock, rows: [number, number][], around = 36, flute = 0, count = 12) {
    const n = rows.length - 1;
    this.skin(m, RIGID, around, n * 4, (u, v) => {
      const i = min(n - 1, floor(v * n)), t = v * n - i;
      const a = rows[max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[min(n, i + 2)];
      const at = (k: 0 | 1) => {
        const m0 = (c[k] - a[k]) * 0.4, m1 = (d[k] - b[k]) * 0.4;
        return b[k] + t * (m0 + t * (3 * (c[k] - b[k]) - 2 * m0 - m1 + t * (m0 + m1 - 2 * (c[k] - b[k]))));
      };
      const r = max(0, at(1)) * (1 - flute * abs(sin(u * PI * count)));
      return [r * cos(u * TAU), at(0), r * sin(u * TAU)];
    });
  }

  build(material: MeshStandardMaterial) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setAttribute('make', new Float32BufferAttribute(this.mat, 4));
    g.setAttribute('st', new Float32BufferAttribute(this.st, 2));
    g.setIndex(this.index);
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    return mesh;
  }
}

const RIBS = 9;

/** The wing at rest. r runs from the body to the hem, f from the leading edge round to the tail. */
function wing(side: number, r: number, f: number, lift = 0): P3 {
  const k = 1 - f;
  const panel = f * RIBS - floor(f * RIBS + 1e-6);
  const sag = sin(PI * clamp(panel));
  const x0 = mix(0.058, 0.026, f), z0 = mix(0.155, -0.215, f);
  const x1 = k * k * 0.555 + 2 * k * f * 0.27 + f * f * 0.05;
  const z1 = k * k * -0.075 + 2 * k * f * -0.045 + f * f * -0.30;
  const s = r * (1 - 0.05 * sag * r);
  return [
    side * mix(x0, x1, s),
    lift + 0.02 * sin(PI * f) * (1 - r) - 0.017 * sag * sin(PI * min(1, r * 0.86)),
    mix(z0, z1, s) + 0.078 * sin(PI * r ** 0.8) * k * k,
  ];
}

const halfWidth = (z: number) => 0.074 * sqrt(clamp((0.232 - z) / 0.1)) * (1 - 0.74 * smooth(0.1, -0.27, z)) + 0.004;
const crown = (z: number) => 0.05 * sqrt(clamp((0.24 - z) / 0.12)) * (1 - 0.66 * smooth(0.04, -0.27, z)) + 0.004;

function buildCraft(b: Bench) {
  // Hull: a dark core, a brass keel and five lapped ceramic lames.
  b.skin(steel, RIGID, 28, 26, (u, v) => {
    const z = mix(0.2319, -0.27, v ** 1.5), a = u * TAU;
    return [cos(a) * halfWidth(z) * 0.96, sin(a) * crown(z) * (sin(a) > 0 ? 0.9 : 0.72), z];
  });
  const cuts = [0.176, 0.098, 0.018, -0.062, -0.142, -0.226];
  for (let i = 0; i < 5; i++) {
    const a = cuts[i], c = cuts[i + 1] - 0.012;
    const shell = (u: number, v: number, off = 0): P3 => {
      const z = mix(a, c, v) - 0.016 * cos(PI * (u - 0.5) * 2) * v;
      const t = mix(0.05, 0.95, u) * PI, out = 1.02 + 0.09 * v * v + off;
      return [cos(t) * halfWidth(z) * out, 0.003 + sin(t) ** 0.86 * crown(z) * out, z];
    };
    b.skin(i ? satin : shield, RIGID, 30, 9, shell);
    b.wire(gilt, RIGID, (t) => shell(t, 1), 0.0024, 0.0024, 30, 6);
  }
  // A raised dorsal keel runs the length of the back, enamel set in a gilt channel.
  const ridge = (t: number, lift: number): P3 => {
    const z = mix(0.15, -0.25, t);
    return [0, crown(z) * 1.05 + lift * sin(PI * t) ** 0.6 + 0.002, z];
  };
  b.wire(gilt, RIGID, (t) => ridge(t, 0.004), 0.0125, 0.005, 44, 12, 0.5);
  b.wire(enamel, RIGID, (t) => ridge(t, 0.0095), 0.0082, 0.003, 44, 12, 0.6);
  b.bead(gilt, RIGID, [0, 0.001, 0.23], 0.0105, 0.0095, 0.007);
  b.bead(lamp, RIGID, [0, 0.001, 0.235], 0.0056, 0.0056, 0.0045);
  for (const s of [-1, 1]) {
    b.wire(brass, RIGID, (t) => {
      const z = mix(0.205, -0.262, t);
      return [s * (halfWidth(z) + 0.002), 0.001, z];
    }, 0.0062, 0.003, 34, 8);
    for (let i = 0; i < 7; i++) {
      const z = 0.13 - i * 0.052;
      b.bead(gilt, RIGID, [s * (halfWidth(z) + 0.0055), 0.0045, z], 0.0034, 0.0034, 0.0034, 7);
    }
    // Cephalic lobes: broad curled vanes with an enamel face.
    const lobe = (t: number): P3 => [
      s * (0.069 + 0.017 * sin(PI * t) - 0.03 * t * t), 0.004 - 0.052 * t * t, 0.165 + 0.125 * sin(t * 1.5)];
    const vane = (m: Stock, w: number, h: number, lift: number) => b.skin(m, LOBE, 18, 12, (t, v) => {
      const c = lobe(t), q = w * sqrt(clamp(t * 9 + 0.12)) * sqrt(clamp((1 - t) * 3.2));
      return [c[0] + cos(v * TAU) * q, c[1] + sin(v * TAU) * h + lift, c[2] + cos(v * TAU) * q * 0.25 * s];
    });
    vane(brass, 0.0185, 0.0058, 0);
    vane(enamel, 0.0135, 0.0042, 0.0032);
    b.wire(gilt, LOBE, (t) => { const c = lobe(mix(0.1, 0.94, t)); return [c[0], c[1] + 0.0082, c[2]]; }, 0.0017, 0.0009, 16, 5);
  }
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.016;
    b.wire(i === 2 ? gilt : brass, RIGID, (t) => {
      const z = mix(0.2, -0.2, t);
      return [x * (1 - 0.7 * t), -crown(z) * 0.72 * sqrt(max(0.1, 1 - (x / 0.08) ** 2)) - 0.001, z];
    }, 0.0032, 0.0018, 20, 6);
  }

  // The spirit level that serves as its brow and gaze.
  const level = (t: number): P3 => {
    const x = (t - 0.5) * 0.142;
    return [x, 0.047 - x * x * 2.4, 0.203 - x * x * 5.2];
  };
  b.wire(brass, RIGID, (t) => { const p = level(t); return [p[0] * 1.02, p[1] - 0.009, p[2] - 0.007]; }, 0.019, 0.019, 26, 12, 0.8);
  b.skin(vial, RIGID, 40, 14, (t, v) => {
    const p = level(mix(0.04, 0.96, t)), w = 0.0168 * sqrt(clamp(min(t, 1 - t) * 16 + 0.02));
    return [p[0], p[1] + sin(v * TAU) * w, p[2] + cos(v * TAU) * w];
  }, (t, v) => [t * 2 - 1, v]);
  for (const t of [0.035, 0.31, 0.69, 0.965]) {
    const p = level(t), end = t < 0.1 || t > 0.9;
    b.skin(gilt, RIGID, 18, 8, (u, v) => {
      const w = (end ? 0.0194 : 0.0176) + 0.0016 * cos(v * TAU), h = (end ? 0.0052 : 0.0018) * sin(v * TAU);
      return [p[0] + h, p[1] + sin(u * TAU) * w, p[2] + cos(u * TAU) * w - h * p[0] * 10];
    });
  }

  for (const s of [-1, 1]) {
    for (let i = 0; i < RIBS; i++) {
      b.skin(silk, WING, 26, 7, (r, v) => wing(s, r, (i + mix(0.0005, 0.9995, v)) / RIBS),
        (r, v) => [r, i + v]);
    }
    for (let i = 0; i <= RIBS; i++) {
      const f = min(0.99999, i / RIBS), lead = i === 0;
      b.wire(lead ? brass : gilt, WING, (r) => wing(s, r, f, lead ? 0.001 : 0.0022),
        lead ? 0.0085 : 0.0034, lead ? 0.0028 : 0.0013, 30, 7);
      const p = wing(s, 1, f);
      if (!lead) b.bead(gilt, WING, p, 0.0042, 0.0036, 0.0055, 8);
    }
    b.wire(gilt, WING, (t) => wing(s, 1, min(0.99999, t)), 0.0018, 0.0018, RIBS * 9, 5);
    // A second spar gives the shoulder its bowed, sprung line.
    b.wire(bronze, WING, (t) => wing(s, t * 0.72, 0.045 + 0.05 * sin(PI * t), 0.004), 0.004, 0.0015, 24, 6);
    b.bead(lamp, WING, wing(s, 0.995, 0), 0.0085, 0.006, 0.0085, 10);
  }

  // Tail: tapering vertebrae on a sprung cord, closed by a small glazed fluke.
  b.wire(brass, TAIL, (t) => [0, 0.002, mix(-0.25, -0.625, t)], 0.006, 0.0016, 50, 7);
  for (let i = 0; i < 17; i++) {
    const t = i / 17, z = -0.262 - 0.33 * t ** 0.94, w = 0.0155 * (1 - t) + 0.0035;
    b.bead(i % 5 === 4 ? enamel : i % 2 ? satin : brass, TAIL, [0, 0.002, z], w, w * 0.72, 0.0128 - 0.005 * t, 10);
  }
  for (const s of [-1, 1]) b.skin(silk, TAIL, 14, 6, (u, v) => [
    s * 0.03 * sin(PI * u) * v, 0.002 + 0.002 * (1 - v), -0.575 - 0.066 * u - 0.024 * v * u], (u, v) => [0.4 + 0.6 * v, u * 3]);
  b.bead(lamp, TAIL, [0, 0.002, -0.628], 0.0052, 0.004, 0.009);
}

function buildSpindle(b: Bench) {
  b.bead(gilt, RIGID, [0, 0, 0], 0.0125);
  // A lyre yoke hangs from the ball and holds the spindle by its waist pins.
  for (const s of [-1, 1]) {
    b.wire(brass, RIGID, (t) => [
      s * (0.006 + 0.047 * sin(PI * 0.5 * t) ** 1.5 + 0.014 * sin(PI * t)), -0.008 - 0.205 * t, 0], 0.0034, 0.0045, 28, 8);
    b.wire(gilt, RIGID, (t) => [s * mix(0.026, 0.058, t), -0.212, 0], 0.0052, 0.0038, 6, 10);
    b.bead(lamp, RIGID, [s * 0.0605, -0.212, 0], 0.0048);
  }
  b.wire(gilt, RIGID, (t) => [0, -0.01 - 0.12 * t, 0], 0.0022, 0.0022, 8, 7);
  b.turn(brass, [[-0.12, 0], [-0.123, 0.007], [-0.136, 0.0085], [-0.146, 0.013], [-0.155, 0.021], [-0.16, 0.0225], [-0.164, 0.021]]);
  b.turn(gilt, [[-0.2, 0.028], [-0.203, 0.0335], [-0.212, 0.036], [-0.221, 0.0335], [-0.224, 0.028]]);
  b.turn(enamel, [[-0.222, 0.0275], [-0.236, 0.0295], [-0.256, 0.0265], [-0.274, 0.0205]], 40);
  b.turn(ivory, [[-0.272, 0.021], [-0.276, 0.0235], [-0.281, 0.0225], [-0.284, 0.019]]);
  b.turn(brass, [[-0.283, 0.0185], [-0.3, 0.0145], [-0.32, 0.0095], [-0.334, 0.0085]], 48, 0.16, 9);
  b.turn(gilt, [[-0.332, 0.009], [-0.336, 0.0125], [-0.341, 0.0115], [-0.343, 0.009]]);
  b.turn(lamp, [[-0.342, 0.0092], [-0.35, 0.0098], [-0.359, 0.0062], [-0.363, 0]]);
}

/** The governor inside the spindle: twisted vanes around a lit core. */
function buildRotor(b: Bench) {
  b.turn(lamp, [[-0.163, 0.006], [-0.182, 0.0085], [-0.202, 0.006]]);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    b.wire(i % 2 ? brass : gilt, RIGID, (t) => {
      const q = a + 1.2 * t, r = 0.0195 + 0.007 * sin(PI * t);
      return [cos(q) * r, mix(-0.162, -0.202, t), sin(q) * r];
    }, 0.0026, 0.0026, 12, 6);
  }
}

const COMMON = /* glsl */ `
  uniform float uTime, uHeight, uDrift, uScan, uDir, uYaw, uFocus, uCone, uVoice, uRipple, uPeak, uPulse, uLevel, uGrow, uNight, uSpread;
  uniform vec2 uAim;
  uniform vec3 uTint, uApex;
  uniform float uSignal;
  const float R = .43;
  float bump(vec2 p, vec2 c, float s) { vec2 d = p - c; return exp(-dot(d, d) / (s * s)); }
  float trail(float z) { return .105 * sin(z * 7.4 + .7) + .035 * sin(z * 15.); }
  float offTrail(vec2 p) {
    float s = .777 * cos(p.y * 7.4 + .7) + .525 * cos(p.y * 15.);
    return abs(p.x - trail(p.y)) / sqrt(1. + s * s);
  }
  float relief(vec2 p) {
    vec2 q = p * 11. + vec2(uDrift, uDrift * .63);
    float h = .5 + .25 * sin(q.x + 1.3 * sin(q.y * .7)) + .25 * sin(q.y * 1.2 - .8 * sin(q.x * .8 + .5));
    h += .13 * sin(q.x * 2.3 + q.y * 1.7) + .06 * sin(q.x * 4.6 - q.y * 3.9);
    h = .3 * h + 1.05 * bump(p, vec2(-.21, -.12), .115) + .7 * bump(p, vec2(.23, -.17), .10)
      + .52 * bump(p, vec2(.24, .13), .085) + .42 * bump(p, vec2(-.25, .15), .08);
    h *= mix(.13, 1., smoothstep(.012, .13, offTrail(p)));
    h *= 1. + uVoice * .38 * sin(p.y * 24. - uTime * 5.5);
    h = mix(h, .16 + .13 * sin(length(p - uAim) * 62. - uTime * 3.) * exp(-length(p - uAim) * 3.6), uRipple);
    h = mix(h, h * .22 + 1.2 * bump(p, uAim, .085), uPeak);
    float r = length(p) / R;
    return h * .205 * uHeight * (1. - smoothstep(.72, 1., r));
  }
  vec2 land(float u) {
    float w = sqrt(max(0., R * R - uScan * uScan)) * uSpread;
    vec2 fan = vec2(u * w, uScan);
    float c = cos(uYaw), s = sin(uYaw);
    fan = vec2(c * fan.x + s * fan.y, -s * fan.x + c * fan.y);
    vec2 one = uAim + vec2(u, .35 * sin(u * 9.)) * .035;
    vec2 ring = .965 * R * vec2(sin(3.14159 * u), cos(3.14159 * u));
    return mix(mix(fan, one, uFocus), ring, uCone);
  }
`;

const FIELD_Y = 0.36;

/** Light that also carries a little body, so that it survives a bright hall. */
const projected = (uniforms: ShaderMaterial['uniforms'], vertexShader: string, fragmentShader: string) =>
  new ShaderMaterial({
    uniforms, vertexShader: COMMON + vertexShader, fragmentShader: COMMON + fragmentShader,
    transparent: true, depthWrite: false, side: DoubleSide, depthFunc: LessEqualDepth,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  });

function buildField(uniforms: ShaderMaterial['uniforms']) {
  const field = new Group();
  field.position.y = FIELD_Y;

  const rings = 84, spokes = 168;
  const pos: number[] = [], index: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= spokes; j++) {
    const r = 0.43 * (i / rings), a = (j / spokes) * TAU;
    pos.push(sin(a) * r, 0, cos(a) * r);
    const k = i * (spokes + 1) + j, n = k + spokes + 1;
    if (i < rings && j < spokes) index.push(k, n, k + 1, n, n + 1, k + 1);
  }
  const land = new BufferGeometry();
  land.setAttribute('position', new Float32BufferAttribute(pos, 3));
  land.setIndex(index);
  const vertex = /* glsl */ `
    varying vec2 vP; varying vec3 vV;
    void main() {
      vP = position.xz;
      vec4 p = modelViewMatrix * vec4(position.x, relief(vP), position.z, 1.);
      vV = p.xyz;
      gl_Position = projectionMatrix * p;
    }`;
  const surface = projected(uniforms, vertex, /* glsl */ `
    varying vec2 vP; varying vec3 vV;
    float line(float x, float w) { float d = fwidth(x) + 1e-5; return 1. - smoothstep(w * d, (w + 1.) * d, abs(fract(x - .5) - .5)); }
    void main() {
      float r = length(vP) / R;
      if (r > uGrow * 1.02) discard;
      float h = relief(vP), k = h / .205;
      vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
      float rim = pow(1. - abs(n.z), 1.6);
      vec3 cool = mix(vec3(.10, .42, .78), vec3(.42, .82, 1.), smoothstep(.02, .5, k));
      vec3 hue = mix(cool, vec3(1., .70, .30), smoothstep(.45, .85, k));
      hue = mix(hue, uTint, uSignal * .82);
      float steps = h / .0088;
      float fine = line(steps, .35), bold = line(steps / 4., .28 + .3 * uNight);
      // The scan leaves the ground bright behind it and lets it settle.
      float c = cos(uYaw), s = sin(uYaw);
      float d = (s * vP.x + c * vP.y) - uScan;
      float broad = (1. - uFocus) * (1. - uCone);
      float edge = exp(-abs(d) * 95.) * broad;
      float wake = exp(-max(0., -d * uDir) * 6.5) * step(0., -d * uDir) * broad;
      float spot = exp(-length(vP - uAim) * 17.) * max(uFocus, uPeak);
      float ring = exp(-abs(length(vP - vec2(.03, -.13)) - uPulse * .62) * 38.) * (1. - uPulse) * step(.001, uPulse);
      float route = offTrail(vP);
      float inside = 1. - smoothstep(.80, .87, r);
      float path = (1. - smoothstep(.0028, .0055, route)) * inside * step(-.13, vP.y) * (1. - uRipple) * (1. - uPeak * .7);
      float bead = pow(.5 + .5 * cos(vP.y * 26. + uTime * 2.1), 12.);
      float halo = exp(-route * 75.) * inside * (1. - uRipple) * step(-.14, vP.y);
      float a = atan(vP.x, vP.y);
      float rule = smoothstep(.945, .95, r) * (1. - smoothstep(.965, .97, r));
      float ticks = smoothstep(.90, .905, r) * (1. - step(.95, r)) * line(a * 72. / 6.28318, .7) * .8;
      float fade = 1. - smoothstep(.985, 1., r);
      float front = exp(-abs(r - uGrow) * 26.) * step(uGrow, .995);
      float ink = fine * .5 + bold * 1.05;
      float glow = ink * (.48 + .75 * wake + 1.5 * edge + spot + uVoice * .3) + rule * .7 + ticks * .55;
      glow += edge * .85 + spot * .5 + ring * 1.5 + rim * .16 + wake * .06 + front + .04 + .16 * k * k;
      vec3 col = hue * glow * (1. + .2 * uNight);
      vec3 warm = mix(vec3(1., .86, .58), uTint, uSignal);
      col += warm * (path * (.9 + bead * 1.3 + uCone) + halo * (.22 + .4 * bead));
      float body = (.62 - .16 * uNight) * (.7 + .3 * rim) + .4 * max(ink * .7, path);
      vec3 ground = mix(vec3(.012, .05, .10), vec3(.03, .12, .2), k);
      gl_FragColor = vec4((ground * body + col) * fade * uLevel, body * fade * uLevel);
      #include <colorspace_fragment>
    }`);
  // Lay the nearest slope into depth first so that ridges hide the valleys behind them.
  const depth = projected(uniforms, vertex, /* glsl */ `
    varying vec2 vP;
    void main() { if (length(vP) / R > uGrow * .98) discard; gl_FragColor = vec4(0.); }`);
  depth.colorWrite = false;
  depth.depthWrite = true;
  const first = new Mesh(land, depth), second = new Mesh(land, surface);
  first.renderOrder = 1;
  second.renderOrder = 3;

  // A curtain of fine threads gives the slice of land its thickness.
  const wall: number[] = [], wi: number[] = [];
  for (let j = 0; j <= 160; j++) for (let i = 0; i < 2; i++) {
    const a = (j / 160) * TAU;
    wall.push(sin(a), i, cos(a));
    if (j < 160 && !i) wi.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
  }
  const skirt = new BufferGeometry();
  skirt.setAttribute('position', new Float32BufferAttribute(wall, 3));
  skirt.setIndex(wi);
  const curtain = new Mesh(skirt, projected(uniforms, /* glsl */ `
    varying vec2 vW;
    void main() {
      vW = vec2(atan(position.x, position.z), position.y);
      float r = R * .957 * uGrow * (1. - .16 * vW.y * vW.y);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x * r, -.14 * vW.y, position.z * r, 1.);
    }`, /* glsl */ `
    varying vec2 vW;
    void main() {
      float x = vW.x * 144. / 6.28318;
      float drop = .55 + .45 * sin(floor(x + .5) * 2.4 + uTime * .5);
      float thread = (1. - smoothstep(.05, .22, abs(fract(x + .5) - .5))) * pow(max(0., 1. - vW.y / (.35 + .65 * drop)), 1.5);
      float strata = exp(-abs(fract(vW.y * 5. + .04 * sin(vW.x * 3.)) - .5) * 30.) * pow(1. - vW.y, 2.);
      vec3 hue = mix(vec3(.28, .66, .96), uTint, uSignal * .8);
      float g = (thread * .42 + strata * .25) * uLevel;
      gl_FragColor = vec4(hue * g, g * .3);
      #include <colorspace_fragment>
    }`));
  curtain.renderOrder = 2;

  // The fan: a translucent sheet, its beams and the point where each beam lands.
  const beams = 27, fp: number[] = [], fk: number[] = [], fi: number[] = [];
  const quad = (n: number) => fi.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  const cols = 64;
  for (let i = 0; i <= cols; i++) for (let j = 0; j < 2; j++) {
    fp.push((i / cols) * 2 - 1, j, 0);
    fk.push(0);
    if (i < cols && !j) quad(i * 2);
  }
  for (let i = 0; i < beams; i++) {
    const u = ((i + 0.5) / beams) * 2 - 1;
    for (const kind of [1, 2]) {
      const n = fp.length / 3;
      for (const v of [0, 1]) for (const s of [-1, 1]) {
        fp.push(u, v, s);
        fk.push(kind);
      }
      quad(n);
    }
  }
  const fan = new BufferGeometry();
  fan.setAttribute('position', new Float32BufferAttribute(fp, 3));
  fan.setAttribute('kind', new Float32BufferAttribute(fk, 1));
  fan.setIndex(fi);
  const rays = new Mesh(fan, projected(uniforms, /* glsl */ `
    attribute float kind;
    varying vec3 vF; varying float vK, vOpen;
    void main() {
      vF = position; vK = kind;
      // Seen along its own plane the fan stacks up, so each beam gives way a little.
      vec2 e0 = land(-.6), e1 = land(.6);
      vec3 plane = normalize(cross(vec3(e0.x, .05, e0.y) - uApex, vec3(e1.x, .05, e1.y) - uApex) + vec3(0., 1e-5, 0.));
      vOpen = mix(mix(.2, 1., smoothstep(0., .4, abs((modelViewMatrix * vec4(plane, 0.)).z))), 1., max(uFocus, uCone));
      vec2 q = land(position.x);
      vec3 hit = vec3(q.x, relief(q) + .002, q.y);
      vec4 a = modelViewMatrix * vec4(uApex, 1.), b = modelViewMatrix * vec4(hit, 1.);
      vec4 p = mix(a, b, kind > 1.5 ? 1. : position.y);
      if (kind > 1.5) p.xy += vec2(position.z, position.y * 2. - 1.) * .0085;
      else if (kind > .5) {
        vec2 d = normalize(b.xy - a.xy + vec2(1e-5));
        p.xy += vec2(-d.y, d.x) * position.z * mix(.0011, .0021, position.y);
      }
      gl_Position = projectionMatrix * p;
    }`, /* glsl */ `
    varying vec3 vF; varying float vK, vOpen;
    void main() {
      vec3 hue = mix(mix(vec3(1., .84, .56), vec3(.55, .86, 1.), smoothstep(.1, .95, vF.y)), uTint, uSignal * .85);
      float say = 1. + uVoice * 1.7 * sin(vF.x * 13. - uTime * 6.);
      float g;
      if (vK > 1.5) {
        float r = length(vec2(vF.z, vF.y * 2. - 1.));
        g = 1.5 * pow(max(0., 1. - r), 2.2) * mix(1., .4, uFocus);
      } else if (vK > .5) {
        float pulse = pow(.5 + .5 * cos(vF.y * 9. - uTime * 2.6 + vF.x * 5.), 9.);
        float edge = 1. - abs(vF.z);
        g = edge * (.46 + .5 * pulse + .35 * exp(-vF.y * 7.)) * mix(1., .28, uFocus) * mix(.16, 1., smoothstep(.02, .5, vF.y));
      } else {
        float shaft = .5 + .5 * sin(vF.x * 31. + uTime * .7) * sin(vF.x * 17. - uTime * .43);
        g = (.05 + .09 * shaft + (.2 * exp(-vF.y * 9.))) * mix(1., .35, max(uFocus, uCone));
      }
      g *= max(.12, say) * uLevel * vOpen * (.9 + .35 * uNight);
      gl_FragColor = vec4(hue * g, g * .22);
      #include <colorspace_fragment>
    }`));
  rays.renderOrder = 4;

  // The destination: a small seed of light on a stem, standing at the end of the route.
  const b = new Bench();
  b.turn(lamp, [[0, 0.0012], [0.05, 0.0012], [0.056, 0.004], [0.072, 0.0125], [0.09, 0.0095], [0.112, 0]], 6);
  const pin = b.build(new MeshStandardMaterial());
  pin.material.dispose();
  const seed = new Mesh(pin.geometry, projected(uniforms, /* glsl */ `
    varying vec3 vN; varying float vY;
    void main() {
      vN = normalMatrix * normal; vY = position.y;
      vec3 p = position + vec3(.03, relief(vec2(.03, -.13)) - .004, -.13);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
    }`, /* glsl */ `
    varying vec3 vN; varying float vY;
    void main() {
      float f = pow(1. - abs(normalize(vN).z), 1.3);
      vec3 hue = mix(vec3(1., .8, .46), uTint, uSignal);
      float g = (.55 + 1.1 * f + .4 * step(vY, .05)) * uLevel * (1. - uRipple * .8) * (1. - uPeak);
      gl_FragColor = vec4(hue * g, g * .5);
      #include <colorspace_fragment>
    }`));
  seed.renderOrder = 5;

  for (const m of [curtain, first, second, rays, seed]) {
    m.frustumCulled = false;
    field.add(m);
  }
  return field;
}

function fabric() {
  const uniforms = {
    kTime: { value: 0 }, kNight: { value: 0 }, kShow: { value: 1 }, kPower: { value: 1 }, kVoice: { value: 0 },
    kTint: { value: new Color(TONE.light) }, kSignal: { value: 0 }, kGaze: { value: 0 }, kBubble: { value: 0.2 },
    // Root angle, curl, ripple and sweep for each wing.
    kPort: { value: new Vector4() }, kStar: { value: new Vector4() },
    // Pitch at the base, pitch gained, lateral bend and wave for the tail.
    kTail: { value: new Vector4() }, kLobe: { value: 0 },
  };
  const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const shared = 'varying vec4 vMake; varying vec2 vSt; varying vec3 vPart; varying float vUnder;\n';
    shader.vertexShader = shared + /* glsl */ `
      attribute vec4 make; attribute vec2 st;
      uniform vec4 kPort, kStar, kTail; uniform float kTime, kLobe;
      void deform(inout vec3 p, inout vec3 n) {
        float part = make.w;
        if (part > .5 && part < 1.5) {
          float side = sign(p.x);
          vec4 w = side < 0. ? kPort : kStar;
          float x = max(0., abs(p.x) - .045);
          float z = p.z - w.w * x;
          x *= 1. - .34 * max(0., w.w);
          float cx = 0., cy = 0., th = 0., ds = x / 12.;
          for (int i = 0; i < 12; i++) {
            float s = (float(i) + .5) * ds / .51;
            th = w.x * smoothstep(0., .22, s) + w.y * s * s + w.z * s * sin(s * 4.4 - kTime * 1.25 + z * 5.);
            cx += cos(th) * ds; cy += sin(th) * ds;
          }
          float c = cos(th), s = sin(th);
          float y = p.y;
          p = vec3(side * (min(abs(p.x), .045) + cx - y * s), cy + y * c, z);
          float nx = n.x * side;
          n = vec3(side * (nx * c - n.y * s), nx * s + n.y * c, n.z);
        } else if (part > 1.5 && part < 2.5) {
          float l = max(0., -.25 - p.z), ds = l / 12., a = 0., b = 0.;
          vec3 q = vec3(0., 0., -.25);
          for (int i = 0; i < 12; i++) {
            float s = (float(i) + .5) * ds / .4;
            a = kTail.x * smoothstep(0., .3, s) + kTail.y * s * s;
            b = kTail.z * s + kTail.w * s * sin(s * 4. - kTime * 1.1);
            q += vec3(sin(b) * cos(a), sin(a), -cos(b) * cos(a)) * ds;
          }
          vec3 bx = vec3(cos(b), 0., sin(b)), by = vec3(-sin(b) * sin(a), cos(a), cos(b) * sin(a));
          vec3 bz = vec3(-sin(b) * cos(a), -sin(a), cos(b) * cos(a));
          p = q + bx * p.x + by * p.y;
          n = bx * n.x + by * n.y + bz * n.z;
        } else if (part > 2.5) {
          float side = sign(p.x), t = kLobe * side * smoothstep(.15, .2, p.z), c = cos(t), s = sin(t);
          vec2 q = p.xz - vec2(side * .069, .165);
          p.xz = vec2(side * .069, .165) + vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
          n.xz = vec2(c * n.x + s * n.z, -s * n.x + c * n.z);
        }
      }
    ` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', /* glsl */ `
        vec3 objectNormal = normal; vec3 bent = position;
        deform(bent, objectNormal);
        vMake = make; vSt = st; vPart = position;
        vUnder = -(modelMatrix * vec4(objectNormal, 0.)).y;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = bent;');
    shader.fragmentShader = shared + /* glsl */ `
      uniform float kTime, kNight, kShow, kPower, kVoice, kSignal, kGaze, kBubble;
      uniform vec3 kTint;
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        float reach = length(vPart) * 1.6 - kShow * 1.2;
        if (reach > 0.) discard;
        float kind = vMake.z, seam = 0., stitch = 0., cut = 0.;
        if (kind > 4.5) {
          // Fine engine turning follows the long curves of the shell.
          float g = vPart.x * 210. * (1. + .9 * smoothstep(.1, -.25, vPart.z)) + 1.3 * sin(vPart.z * 95.);
          float w = fwidth(g) + 1e-4;
          cut = (1. - smoothstep(.10, .10 + 1.3 * w, abs(fract(g) - .5))) * (1. - smoothstep(.35, .8, w));
          diffuseColor.rgb *= 1. - cut * mix(.30, .48, step(.3, vMake.y));
          if (vMake.y < .3) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .50, .24), cut * .55);
        }
        if (abs(kind - 1.) < .4) {
          float f = abs(fract(vSt.y + .5) - .5);
          seam = exp(-f * 15.);
          // Contours of a landscape, embroidered in the cloth it is worn on.
          vec2 q = vPart.xz * vec2(15., 19.);
          float g = 1.7 * sin(q.x + .9 * sin(q.y)) * cos(q.y * .8 + .5 * sin(q.x * .7)) + .5 * sin(q.x * 1.7 - q.y * 1.3);
          float w = fwidth(g) + 1e-4;
          stitch = (1. - smoothstep(.35 * w, 1.35 * w, abs(fract(g * 1.6) - .5) / 1.6)) * smoothstep(.02, .12, vSt.x)
            * mix(.22, 1., 1. - smoothstep(.02, .09, w));
          float warp = sin(vSt.y * 150.) * sin(vSt.x * 560.);
          diffuseColor.rgb *= mix(vec3(.55, .62, .8), vec3(1.7, 1.75, 1.45), smoothstep(.15, 1., vSt.x)) * (1. + .05 * warp);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.88, .72, .45), stitch * .38);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMake.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMake.y;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        float facing = abs(dot(normal, normalize(vViewPosition)));
        float rim = pow(1. - facing, 2.6);
        // The relief below lights every surface that looks down on it.
        vec3 floorLight = mix(vec3(.36, .68, .95), kTint, kSignal * .8) * max(0., vUnder) * .30 * kPower;
        totalEmissiveRadiance = diffuseColor.rgb * (.05 + .10 * kNight) + floorLight * (diffuseColor.rgb + .12);
        totalEmissiveRadiance += rim * mix(vec3(.10, .13, .17), kTint * .22, .4) * (.5 + .7 * kNight);
        if (abs(kind - 1.) < .4) {
          float run = pow(.5 + .5 * cos(vSt.x * 5.5 - kTime * 1.25 + vSt.y * .35), 6.);
          vec3 cool = mix(vec3(.30, .66, 1.), kTint, kSignal * .75);
          totalEmissiveRadiance += diffuseColor.rgb * (.13 + .1 * kNight);
          totalEmissiveRadiance += cool * seam * (.10 + .42 * run + .5 * kVoice) * kPower * (.65 + .35 * vSt.x);
          totalEmissiveRadiance += mix(vec3(1., .78, .42), kTint, kSignal) * stitch * (.05 + .34 * run + .10 * kNight) * kPower;
          totalEmissiveRadiance += cool * rim * .22;
        } else if (abs(kind - 2.) < .4) {
          float x = vSt.x - kGaze;
          float span = kBubble * sqrt(clamp(facing * 1.25 - .2, .02, 1.));
          float body = 1. - smoothstep(span * .84, span, abs(x));
          float shell = exp(-abs(abs(x) - span) * 38.);
          float scale = (1. - smoothstep(.006, .016, abs(fract(vSt.x * 6.) - .5) / 6.)) * .35;
          vec3 liquid = mix(vec3(.05, .20, .30), kTint * .32, .3) * (.8 + .5 * facing);
          totalEmissiveRadiance = (liquid * .8 + scale * kTint * .4 + kTint * body * (.9 + .75 * facing + kVoice * .6)
            + kTint * shell * .55) * (.2 + .8 * kPower);
        } else if (abs(kind - 3.) < .4) {
          totalEmissiveRadiance = kTint * (.12 + kPower * (1.05 + .35 * facing + .4 * kVoice));
        } else if (abs(kind - 4.) < .4) {
          totalEmissiveRadiance += diffuseColor.rgb * (.25 + rim * .8);
        }
        totalEmissiveRadiance += vec3(.6, .85, 1.) * exp(reach * 26.) * step(kShow, .985) * 1.6;`);
  };
  return { material, uniforms };
}

export function create(): Candidate {
  const root = new Group();
  const craft = new Group();
  const hang = new Group();
  root.add(craft, hang);
  craft.scale.setScalar(.968);

  const cloth = fabric();
  const k = cloth.uniforms;
  const hull = new Bench(), spindle = new Bench(), governor = new Bench();
  buildCraft(hull);
  buildSpindle(spindle);
  buildRotor(governor);
  craft.add(hull.build(cloth.material));
  const rotor = governor.build(cloth.material);
  hang.add(spindle.build(cloth.material), rotor);

  const tint = new Color(TONE.light);
  const f = {
    uTime: { value: 0 }, uHeight: { value: 1 }, uDrift: { value: 0 }, uScan: { value: 0 }, uDir: { value: 1 },
    uYaw: { value: 0 }, uFocus: { value: 0 }, uCone: { value: 0 }, uVoice: { value: 0 }, uRipple: { value: 0 },
    uPeak: { value: 0 }, uPulse: { value: 0 }, uLevel: { value: 1 }, uGrow: { value: 1 }, uNight: { value: 0 },
    uSpread: { value: 1 }, uAim: { value: new Vector2(0, 0.2) }, uTint: { value: tint }, uApex: { value: new Vector3() },
    uSignal: { value: 0 },
  };
  root.add(buildField(f));
  k.kTint.value = tint;

  const lens = glow(TONE.light, 0.15, 0.5);
  const brow = glow(TONE.light, 0.11, 0.3);
  brow.position.set(0, 0.05, 0.222);
  hang.add(lens);
  craft.add(brow);
  lens.position.y = -0.355;

  const amber = new Color(TONE.amber), mint = new Color(TONE.mint), light = new Color(TONE.light);
  const knot = new Vector3(0, -0.036, -0.005);
  const lagX = new Follow(0, 0.3), lagZ = new Follow(0, 0.3), dip = new Follow(0, 0.22);
  let yaw = 0, drift = 0, spin = 0, pulse = 0;

  return {
    root,
    update(frame: Frame) {
      const { weight: w, look, travel, presence, reduced, dt, beat } = frame;
      const t = reduced ? 1.6 : frame.time;
      const need = w['needs-you'], away = w.unbound, yes = w.approved;
      const here = smooth(0, 1, presence), gone = 1 - here;
      const voice = w.speaking * (reduced ? 0.45 : frame.voice);
      const sx = Math.tanh(travel.x * 1.2), sz = Math.tanh(travel.z * 1.2);
      const live = reduced ? 0 : 1;
      const breath = sin(t * 0.95) * live;
      // The nod: both wings fold down and the brow follows. A yes holds a little of it.
      const nod = clamp(yes * (0.46 + 0.54 * beat) + gone * 0.9);

      craft.position.set(
        0.012 * sin(t * 0.43) * live,
        1.365 + 0.014 * breath - 0.035 * nod - 0.075 * away + 0.01 * voice,
        0.02 - 0.06 * gone + 0.03 * w.listening);
      craft.rotation.set(
        0.60 + 0.024 * sin(t * 0.95 - 0.8) * live + look.pitch * 0.4 - 0.13 * w.listening + 0.2 * nod + 0.07 * voice + 0.16 * away + 0.16 * sz,
        look.yaw * (0.55 + 0.25 * w.listening) - 0.2 * need + 0.13 * w.thinking * sin(t * 0.7),
        0.045 * sin(t * 0.6) * live - 0.24 * sx + 0.17 * need + 0.09 * w.listening + 0.06 * w.thinking * sin(t * 0.9),
        'YXZ');

      // Wings: root angle, curl, ripple, sweep.
      const beatRoot = 0.20 + 0.10 * breath * (1 - away) + 0.07 * voice * sin(t * 3);
      const curl = -0.62 + 0.24 * sin(t * 0.95 - 1.1) * live;
      const down = 1.05 * nod + 0.92 * away;
      const pose = (side: number, out: Vector4) => out.set(
        beatRoot - down + 0.16 * w.listening + (side > 0 ? 0.42 : -0.16) * need + 0.1 * side * sx,
        curl - 0.55 * nod - 1.1 * away + 1.0 * w.listening + (side > 0 ? 0.62 : -0.1) * need - 0.1 * w.thinking,
        (0.13 + 0.10 * w.speaking + 0.05 * w.thinking) * live * (1 - 0.8 * away),
        0.10 * w.idle - 0.24 * w.listening + 0.22 * nod + 0.62 * away + 0.16 * clamp(sz));
      pose(-1, k.kPort.value);
      pose(1, k.kStar.value);
      k.kTail.value.set(
        -0.42 + 0.06 * breath - 0.35 * away + 0.12 * w.listening,
        0.75 - 0.5 * away + 0.3 * w.thinking,
        0.5 * sin(t * 0.37) * live + 0.42 - 0.9 * lagX.to(sx, dt) + 0.6 * need,
        0.3 * live);
      k.kLobe.value = -0.16 * w.listening + 0.24 * away + 0.12 * nod + 0.05 * sin(t * 0.7) * live - 0.12 * voice;

      craft.updateMatrix();
      hang.position.copy(knot).applyMatrix4(craft.matrix);
      const sway = live * (0.035 * sin(t * 0.95 - 1.7) + 0.05 * w.thinking * sin(t * 1.9));
      hang.rotation.set(
        dip.to(0.1 * voice - 0.14 * yes * beat, dt) + 0.22 * lagZ.to(sz, dt),
        0,
        sway - 0.24 * sx + 0.05 * need);
      hang.updateMatrix();
      f.uApex.value.set(0, -0.36, 0).applyMatrix4(hang.matrix);
      f.uApex.value.y -= FIELD_Y;

      if (reduced) {
        yaw = 0.8 * w.thinking;
        drift = 1.4 * w.thinking;
        spin = 0.3;
        pulse = 0.55 * yes;
      } else {
        yaw += dt * 0.95 * w.thinking;
        // A half turn brings the fan back to itself, so settle on the nearest one.
        yaw += (Math.round(yaw / PI) * PI - yaw) * (1 - exp(-dt * 2.4)) * (1 - w.thinking);
        drift += dt * 0.75 * w.thinking;
        spin += dt * (0.7 + 2.6 * w.thinking + 1.4 * voice) * (1 - 0.95 * away);
        pulse = frame.mood === 'approved' ? min(1, pulse + dt * 0.55) : 0;
      }
      rotor.rotation.y = spin;

      // A turning fan should run through the middle of the land.
      const phase = t * 0.62;
      const reachOut = 0.375 * (1 - 0.94 * w.thinking);
      f.uScan.value = reachOut * sin(phase);
      f.uDir.value = cos(phase) >= 0 ? 1 : -1;
      f.uYaw.value = yaw;
      f.uDrift.value = drift;
      f.uTime.value = t;
      f.uFocus.value = clamp(w.listening + need * 0.93);
      f.uCone.value = yes;
      f.uVoice.value = voice;
      f.uRipple.value = w.listening;
      f.uPeak.value = need * (0.9 + 0.1 * sin(t * 2.2) * live);
      f.uPulse.value = pulse;
      f.uAim.value.set(0.06 * need + look.yaw * 0.08, 0.17 + 0.05 * w.listening);
      f.uNight.value = k.kNight.value = frame.night;
      f.uSignal.value = k.kSignal.value = clamp(need + yes);
      const arrive = smooth(0.45, 1, presence);
      f.uGrow.value = max(0.001, arrive * (1 - 0.72 * away));
      f.uHeight.value = arrive * (1 - 0.95 * away) * (1 + 0.12 * yes * beat);
      f.uLevel.value = arrive * (1 - away) ** 1.5;
      f.uSpread.value = 1 - 0.12 * w.speaking;

      tint.copy(light).lerp(amber, need).lerp(mint, yes);
      k.kTime.value = t;
      k.kShow.value = here;
      k.kPower.value = here * (1 - 0.8 * away) * (1 + 0.25 * need * sin(t * 2.2) * live);
      k.kVoice.value = voice;
      k.kGaze.value = clamp(0.5 + look.yaw * 0.6) * 1.1 - 0.55 + 0.3 * w.thinking * sin(t * 1.1) + 0.1 * sin(t * 0.5) * live * w.idle + 0.2 * need;
      k.kBubble.value = 0.2 + 0.09 * w.listening + 0.07 * voice - 0.11 * away + 0.05 * yes;
      lens.material.color.copy(tint);
      brow.material.color.copy(tint);
      lens.material.opacity = here * (1 - away) * (0.5 + 0.2 * frame.night + 0.25 * voice);
      brow.material.opacity = here * (0.2 + 0.15 * w.listening + 0.2 * voice + 0.12 * frame.night) * (1 - 0.85 * away);
      brow.position.x = k.kGaze.value * 0.068;
    },
  };
}
