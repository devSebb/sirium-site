import {
  AdditiveBlending, Bone, BufferAttribute, BufferGeometry, CircleGeometry, Color, CustomBlending, DataTexture,
  DoubleSide, Euler, Float32BufferAttribute, FloatType, FrontSide, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, Points, Quaternion, RGBAFormat,
  ShaderMaterial, Skeleton, SkinnedMesh, SphereGeometry, Vector2, Vector3, Vector4, type IUniform,
} from 'three';
import { Follow, Spring, TONE, glow, type Candidate, type Mood } from './kit';

/**
 * A butterfly koi that hangs in the air of the hall as if the air were water.
 *
 * The body is one lofted, skinned surface with a real mouth cavity, gill covers and overlapping
 * scales. Every fin ray is a chain that chases the body through still water, so nothing in the
 * veil is keyed: it is wherever the fish has just been. The water itself is never drawn. You see
 * only what it does to light: caustics on the stone, a surface overhead, and rings on it.
 */
const { abs, sin, cos, PI, min, max, exp, hypot, sign, floor, sqrt } = Math;
const TAU = PI * 2;
const sat = (x: number) => max(0, min(1, x));
const ease = (a: number, b: number, x: number) => {
  const t = sat((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const nearest = (angle: number, reference: number) =>
  reference + Math.atan2(sin(angle - reference), cos(angle - reference));
const bump = (x: number, c: number, w: number) => exp(-(((x - c) / w) ** 2));

/** Snout to the root of the tail, in metres. Body stations below are fractions of this. */
const LONG = 0.84;
/** The skull is rigid as far back as this; the spine starts here. */
const NECK = 0.2;
const BONES = 30;
const STEP = (1 - NECK) / (BONES - 1);
/** Scale rows around the body. */
const ROWS = 30;
const REACH = 0.565;

// ── The body ──────────────────────────────────────────────────────────────────────────────
// Station, back, belly, half width: measured off the proportions of a mature koi.
const STATIONS = [
  [0.0, 0.026, -0.032, 0.036], [0.02, 0.041, -0.043, 0.048], [0.05, 0.061, -0.056, 0.063], [0.1, 0.089, -0.076, 0.082],
  [0.16, 0.116, -0.098, 0.097], [0.22, 0.137, -0.117, 0.106], [0.3, 0.153, -0.134, 0.111], [0.4, 0.158, -0.141, 0.108],
  [0.5, 0.15, -0.134, 0.099], [0.6, 0.131, -0.116, 0.085], [0.7, 0.106, -0.092, 0.066], [0.8, 0.081, -0.069, 0.047],
  [0.88, 0.066, -0.056, 0.033], [0.95, 0.06, -0.053, 0.0235], [0.985, 0.056, -0.05, 0.017], [1.015, 0.042, -0.038, 0.01], [1.035, 0.012, -0.01, 0.001],
];
function station(s: number, k: number): number {
  let i = 0;
  while (i < STATIONS.length - 2 && STATIONS[i + 1][0] < s) i++;
  const at = (n: number) => STATIONS[max(0, min(STATIONS.length - 1, n))];
  const a = at(i), b = at(i + 1), h = b[0] - a[0], t = sat((s - a[0]) / h);
  const slope = (n: number) => (at(n + 1)[k] - at(n - 1)[k]) / (at(n + 1)[0] - at(n - 1)[0]);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * h * slope(i + 1);
}
/** Where the eye sits: station and angle round from the crown. */
const EYE = { s: 0.108, a: 1.17, r: 0.033 };
/** The back edge of the gill cover, by height. */
const gillEdge = (a: number) => 0.262 - 0.085 * (cos(a) + 0.12) ** 2;

/** A point of the skin. `gill` lifts the gill covers. */
function skin(s: number, a: number, gill: number, out: Vector3): Vector3 {
  const top = station(s, 1), belly = station(s, 2), wide = station(s, 3);
  const n = 2 / mix(2.12, 2.5, ease(0.24, 0.08, s));
  const sa = sin(a), ca = cos(a), side = abs(sa);
  let x = wide * sign(sa) * side ** n, y = (ca > 0 ? top : -belly) * sign(ca) * abs(ca) ** n;
  if (s < 0.4) {
    // Sculpting, as a push along the section.
    const edge = gillEdge(a), flank = ease(0.28, 0.62, side), d = s - edge;
    let push = 0;
    push += flank * (0.0055 + 0.017 * gill * ease(-0.12, 0, d)) * ease(-0.085, -0.006, d) * (1 - ease(-0.002, 0.013, d));
    push -= flank * 0.0045 * bump(d, 0.009, 0.01);
    push -= flank * 0.0022 * bump(s, 0.178 - 0.05 * ca * ca, 0.006);
    const around = Math.atan2(side, ca), e = hypot((s - EYE.s) * 1, (around - EYE.a) * 0.082);
    push += 0.0065 * bump(e, EYE.r * 1.12, 0.0085) - 0.012 * (1 - ease(EYE.r * 0.55, EYE.r * 1.05, e));
    push -= 0.0035 * bump(hypot(s - 0.052, (around - 0.7) * 0.06), 0, 0.0055);
    push += 0.0022 * bump(hypot(s - 0.06, (around - 0.7) * 0.06), 0, 0.007);
    // A soft hollow under the cheek and the line where the jaw folds.
    push -= 0.004 * bump(s, 0.06, 0.022) * bump(around, 1.95, 0.3);
    x += push * sa;
    y += push * ca;
  }
  return out.set(x * LONG, y * LONG, -s * LONG);
}
// The mouth is a sleeve: throat, inner lip, lip, then out on to the face.
const SLEEVE = [
  // depth, share of the opening, thickness, dark
  [0.08, 0, -0.001, 1], [0.075, 0.45, 0, 1], [0.04, 0.9, 0, 1], [0.014, 1, 0, 1], [0.003, 1, 0.0008, 0.75], [-0.005, 1, 0.0042, 0.2],
  [-0.0068, 1, 0.0085, 0], [-0.003, 1, 0.0128, 0], [0.004, 1, 0.0145, 0],
];
function lip(row: number, a: number, open: number, out: Vector3): Vector3 {
  const [depth, share, thick] = SLEEVE[row];
  const w = mix(0.0225, 0.0185, open) * share + thick, h = mix(0.0012, 0.0185, open) * share + thick * mix(0.92, 1, open);
  const x = w * sin(a), y = h * cos(a);
  return out.set(x * LONG, (y - 0.007 - 0.004 * open - 7.5 * x * x * (1 - open)) * LONG, -(depth - 0.024 * open + 6 * x * x * (1 - open)) * LONG);
}

const AROUND = 96;
function carp(): BufferGeometry {
  const stations: number[] = [];
  for (let i = 0; i <= 84; i++) stations.push(mix(0.012, 0.3, (i / 84) ** 1.05));
  for (let i = 1; i <= 78; i++) stations.push(mix(0.3, 1.035, i / 78));
  const rows = SLEEVE.length + stations.length, wide = AROUND + 1, count = rows * wide;
  const shape = (open: number, gill: number) => {
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), p = new Vector3(), q = new Vector3();
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < wide; j++) {
        const a = PI - (j / AROUND) * TAU, k = (i * wide + j) * 3;
        if (i < SLEEVE.length) lip(i, a, open, p);
        else {
          const s = stations[i - SLEEVE.length];
          skin(s, a, gill, p);
          const near = 1 - ease(0.008, 0.075, s);
          if (near > 0) {
            // The face is drawn forward with the lips and hollows behind them.
            lip(SLEEVE.length - 1, a, open, q);
            const hug = 1 - ease(0.01, 0.034, s);
            p.z += 0.02 * open * near * LONG;
            p.lerp(q.setZ(min(q.z, p.z)), hug * 0.8);
          }
        }
        pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z;
      }
    const at = (i: number, j: number, c: number) => pos[(max(0, min(rows - 1, i)) * wide + ((j + AROUND) % AROUND)) * 3 + c];
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < wide; j++) {
        const k = (i * wide + j) * 3;
        const ux = at(i + 1, j, 0) - at(i - 1, j, 0), uy = at(i + 1, j, 1) - at(i - 1, j, 1), uz = at(i + 1, j, 2) - at(i - 1, j, 2);
        const vx = at(i, j + 1, 0) - at(i, j - 1, 0), vy = at(i, j + 1, 1) - at(i, j - 1, 1), vz = at(i, j + 1, 2) - at(i, j - 1, 2);
        const nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux, l = hypot(nx, ny, nz) || 1;
        nor[k] = -nx / l; nor[k + 1] = -ny / l; nor[k + 2] = -nz / l;
      }
    return { pos, nor };
  };
  const rest = shape(0, 0), open = shape(1, 0), gill = shape(0, 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(rest.pos, 3));
  g.setAttribute('normal', new BufferAttribute(rest.nor, 3));
  const less = (a: Float32Array, b: Float32Array) => new Float32BufferAttribute(a.map((v, i) => v - b[i]), 3);
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [less(open.pos, rest.pos), less(gill.pos, rest.pos)];
  g.morphAttributes.normal = [less(open.nor, rest.nor), less(gill.nor, rest.nor)];
  const body = new Float32Array(count * 4), shade = new Float32Array(count * 3);
  const bones = new Uint16Array(count * 4), weights = new Float32Array(count * 4);
  let along = 0, before = 0;
  for (let i = 0; i < rows; i++) {
    const mouth = i < SLEEVE.length, s = mouth ? 0 : stations[i - SLEEVE.length];
    const girth = PI * (3 * (station(s, 1) - station(s, 2) + 2 * station(s, 3)) * 0.5 - sqrt((1.5 * (station(s, 1) - station(s, 2)) + station(s, 3)) * (0.5 * (station(s, 1) - station(s, 2)) + 3 * station(s, 3))));
    const size = max(0.007, girth / ROWS);
    along += (s - before) / size;
    before = s;
    const f = max(0, (s - NECK) / STEP), b = min(BONES - 2, floor(f)), w = min(1, f - b);
    for (let j = 0; j < wide; j++) {
      const k = i * wide + j, a = PI - (j / AROUND) * TAU;
      body.set([s, a / PI, along, (j / AROUND) * ROWS], k * 4);
      const d = s - gillEdge(a), flank = ease(0.28, 0.62, abs(sin(a)));
      shade.set([mouth ? SLEEVE[i][3] : 0, flank * bump(d, 0.0065, 0.0065) * (mouth ? 0 : 1), size], k * 3);
      bones.set([b, b + 1, 0, 0], k * 4);
      weights.set([1 - w, w, 0, 0], k * 4);
    }
  }
  g.setAttribute('aBody', new BufferAttribute(body, 4));
  g.setAttribute('aShade', new BufferAttribute(shade, 3));
  g.setAttribute('skinIndex', new BufferAttribute(bones, 4));
  g.setAttribute('skinWeight', new BufferAttribute(weights, 4));
  const index: number[] = [];
  for (let i = 0; i < rows - 1; i++)
    for (let j = 0; j < AROUND; j++) {
      const a = i * wide + j, b = a + wide;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  g.setIndex(index);
  return g;
}

// ── The fins ──────────────────────────────────────────────────────────────────────────────
const NODES = 16;
interface Ray {
  fin: number;
  /** Side of the body: -1, 0 or 1. */
  side: number;
  /** Where in its fin, 0 to 1 from the leading edge. */
  v: number;
  s: number;
  x: number;
  y: number;
  length: number;
}
const TAIL = 0, PECTORAL = 1, PELVIC = 2, DORSAL = 3, ANAL = 4, BARBEL = 5;
interface Sheet { fin: number; from: number; to: number }

function anatomy() {
  const rays: Ray[] = [], sheets: Sheet[] = [];
  const fin = (id: number, n: number, make: (v: number) => Omit<Ray, 'fin' | 'v'>) => {
    const from = rays.length;
    for (let i = 0; i < n; i++) rays.push({ fin: id, v: i / (n - 1), ...make(i / (n - 1)) });
    sheets.push({ fin: id, from, to: rays.length - 1 });
  };
  fin(TAIL, 21, (v) => {
    const a = v * 2 - 1;
    return { side: 0, s: 1.0 - 0.05 * a * a, x: 0, y: -a * 0.052, length: 0.43 + 0.48 * abs(a) ** 1.7 * (a < 0 ? 1 : 0.88) - 0.1 * ease(0.88, 1, abs(a)) };
  });
  for (const side of [-1, 1]) {
    fin(PECTORAL, 13, (v) => ({
      side, s: 0.272 + 0.012 * v, x: side * (0.088 - 0.012 * v), y: -0.058 - 0.034 * v,
      length: 0.45 * (0.84 + 0.5 * v - 1.02 * v * v) + 0.02 * sin(v * 9),
    }));
    fin(PELVIC, 9, (v) => ({
      side, s: 0.49 + 0.02 * v, x: side * (0.056 - 0.026 * v), y: -0.118 - 0.008 * v, length: 0.31 * (0.9 + 0.35 * v - 0.75 * v * v),
    }));
  }
  fin(DORSAL, 17, (v) => ({
    side: 0, s: 0.39 + 0.42 * v, x: 0, y: station(0.39 + 0.42 * v, 1) - 0.006, length: 0.27 * ease(-0.14, 0.12, v) - 0.13 * ease(0.1, 0.62, v) + 0.1 * ease(0.62, 1, v),
  }));
  fin(ANAL, 9, (v) => ({ side: 0, s: 0.755 + 0.075 * v, x: 0, y: station(0.755 + 0.075 * v, 2) + 0.005, length: 0.33 - 0.15 * v }));
  const whiskers = rays.length;
  for (const side of [-1, 1]) {
    rays.push({ fin: BARBEL, side, v: 0, s: 0.022, x: side * 0.034, y: -0.024, length: 0.088 });
    rays.push({ fin: BARBEL, side, v: 1, s: 0.008, x: side * 0.022, y: 0.012, length: 0.045 });
  }
  return { rays, sheets, whiskers };
}

function sheetGeometry(sheets: Sheet[]) {
  const ray: number[] = [], fin: number[] = [], index: number[] = [];
  const down = 28;
  for (const { fin: id, from, to } of sheets) {
    const across = (to - from) * 4;
    const base = ray.length / 4;
    for (let i = 0; i <= across; i++)
      for (let j = 0; j <= down; j++) {
        ray.push(mix(from, to, i / across), from, to, j / down);
        fin.push(id, i / across);
        if (i && j) {
          const d = base + i * (down + 1) + j, c = d - 1, b = d - down - 1, a = b - 1;
          index.push(a, b, c, c, b, d);
        }
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array((ray.length / 4) * 3), 3));
  g.setAttribute('aRay', new Float32BufferAttribute(ray, 4));
  g.setAttribute('aFin', new Float32BufferAttribute(fin, 2));
  g.setIndex(index);
  return g;
}
function rayEdges(from: number, n: number, sheets: Sheet[]) {
  const ray: number[] = [], index: number[] = [], sides = 8, down = 26;
  // Tubular leading rays stay substantial even when the membrane is edge-on.
  const edges = Array.from({ length: n }, (_, i) => [from + i, i % 2 ? 0.0032 : 0.0046]);
  for (const sheet of sheets) {
    edges.push([sheet.from, sheet.fin === TAIL ? 0.0048 : 0.0033]);
    if (sheet.fin === TAIL) edges.push([sheet.to, 0.0042]);
  }
  for (const [r, thickness] of edges) {
    const base = ray.length / 4;
    for (let j = 0; j <= down; j++)
      for (let i = 0; i < sides; i++) {
        ray.push(r, (i / sides) * TAU, thickness, (j / down) * (r < from ? 0.925 : 1));
        if (j) {
          const a = base + (j - 1) * sides + i, b = base + (j - 1) * sides + ((i + 1) % sides);
          index.push(a, b, a + sides, a + sides, b, b + sides);
        }
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array((ray.length / 4) * 3), 3));
  g.setAttribute('aRay', new Float32BufferAttribute(ray, 4));
  g.setIndex(index);
  return g;
}

// ── Shaders ───────────────────────────────────────────────────────────────────────────────
const NOISE = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
/** Sunlight folded by a moving surface. */
float caustic(vec2 p, float t) {
  vec2 q = mod(p, 6.28318) - 250., i = q; float c = 1.;
  for (int n = 0; n < 4; n++) {
    float w = t * (1. - 3.5 / float(n + 1));
    i = q + vec2(cos(w - i.x) + sin(w + i.y), sin(w - i.y) + cos(w + i.x));
    c += 1. / length(vec2(q.x / (sin(i.x + w) / .005), q.y / (cos(i.y + w) / .005)));
  }
  c = 1.17 - pow(c / 4., 1.4);
  return clamp(pow(abs(c), 8.), 0., 1.6);
}`;
const RINGS = /* glsl */ `
uniform vec4 rings[8];
float swell(vec2 p) {
  float h = 0.;
  for (int i = 0; i < 8; i++) {
    float d = distance(p, rings[i].xy) - rings[i].z * .3, w = .022 + .035 * rings[i].z;
    h += rings[i].w * exp(-d * d / (w * w)) * cos(d * 85.) * exp(-rings[i].z * 1.1);
  }
  return h;
}`;
const CURVE = /* glsl */ `
uniform sampler2D nodes;
vec3 node(float r, float k) { return texelFetch(nodes, ivec2(int(k), int(r)), 0).xyz; }
vec4 weigh(float t) { float a = t * t, b = a * t; return .5 * vec4(-b + 2. * a - t, 3. * b - 5. * a + 2., -3. * b + 4. * a + t, b - a); }
vec4 slope(float t) { float a = t * t; return .5 * vec4(-3. * a + 4. * t - 1., 9. * a - 10. * t, -9. * a + 8. * t + 1., 3. * a - 2. * t); }`;

type Uniforms = Record<string, IUniform>;
const inject = (source: string, edits: [string, string][]) => {
  for (const [chunk, code] of edits) source = source.replace(`#include <${chunk}>`, code.replace('@', `#include <${chunk}>`));
  return source;
};

function bodyMaterial(u: Uniforms) {
  const m = new MeshPhysicalMaterial({ roughness: 0.4, metalness: 0, clearcoat: 0.75, clearcoatRoughness: 0.22 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = inject(shader.vertexShader, [
      ['common', '@\nattribute vec4 aBody; attribute vec3 aShade; varying vec4 vBody; varying vec3 vShade, vRig; varying float vUp;'],
      ['defaultnormal_vertex', '@\nvUp = objectNormal.y;'],
      ['skinning_vertex', '@\nvBody = aBody; vShade = aShade; vRig = transformed;'],
    ]);
    shader.fragmentShader = inject(shader.fragmentShader, [
      ['common', `@
uniform vec3 ivory, deep, gilt, ink, hot, mint, amber, light;
uniform float time, night, life, glad, need, sweep, rising;
varying vec4 vBody; varying vec3 vShade, vRig; varying float vUp;
${NOISE}
/** The red. Crisp behind, soft in front, as a breeder would want it. */
float field(float s, float c) {
  vec2 w = vec2(noise(vec2(s * 17., c * 5. + 3.)), noise(vec2(s * 15. + 9., c * 6.))) - .5;
  s += w.x * .05; c += w.y * .2;
  float f = 0.;
  f = max(f, 1. - length(vec2((s - .092) / .075, (c + .015) / .2)));
  f = max(f, 1. - length(vec2((s - .325) / .115, (c - .14) / .72)));
  f = max(f, 1. - length(vec2((s - .4) / .07, (c - .24) / .3)));
  f = max(f, 1. - length(vec2((s - .58) / .09, (c + .16) / .74)));
  f = max(f, 1. - length(vec2((s - .66) / .06, (c + .04) / .3)));
  f = max(f, 1. - length(vec2((s - .875) / .062, (c - .06) / .75)));
  return f;
}`],
      ['clipping_planes_fragment', 'if (vRig.y < .004) discard;\n@'],
      ['color_fragment', `@
  float s = vBody.x, c = vBody.y;
  vec2 cell = vBody.zw;
  // Overlapping scales: a plate nearer the head lies over the one behind it.
  const float PITCH = .56, R = .8;
  float row = floor(cell.x / PITCH);
  vec2 at = vec2(0.), id = vec2(0.); float rim = 0., tuck = 1.;
  for (int k = 0; k < 2; k++) {
    float i = row - 1. + float(k), o = mod(i, 2.) * .5, j = floor(cell.y - o + .5);
    vec2 d = vec2(cell.x - i * PITCH, cell.y - o - j);
    float r = length(d * vec2(1., 1.08 + .1 * d.x));
    if (r < R || k == 1) { at = d; id = vec2(i, mod(j + 60., 30.)); rim = R - r; break; }
    tuck = smoothstep(0., .2, r - R);
  }
  float px = max(length(dFdx(cell)), length(dFdy(cell)));
  float scaled = smoothstep(.0, .016, s - (.262 - .085 * (cos(c * 3.14159) + .12) * (cos(c * 3.14159) + .12)) - .008) * smoothstep(1.04, 1.02, s);
  scaled *= smoothstep(.16, .2, s);
  float fine = scaled * (1. - smoothstep(.22, .6, px));
  float dice = hash(id + 3.7);
  float cs = s - at.x * vShade.z * .8, cc = c + at.y / 15. * .8;
  float red = mix(field(s, c), field(cs, cc), scaled);
  red = smoothstep(.015, .06, red);
  float belly = smoothstep(.2, -.75, cos(c * 3.14159));
  vec3 skinTone = mix(ivory, ivory * vec3(1.02, .93, .84), belly);
  // Ink under the translucent plates along the back.
  float back = smoothstep(.45, 1., cos(c * 3.14159));
  skinTone = mix(skinTone, skinTone * vec3(.84, .85, .9), back * .6);
  vec3 redTone = deep * mix(.72, 1.28, smoothstep(-.4, .5, at.x)) * (.86 + .3 * dice);
  vec3 tone = mix(skinTone * (.93 + .12 * dice), redTone, red);
  float crease = (1. - tuck) * fine, lit = smoothstep(.13, .05, rim) * smoothstep(0., .03, rim) * step(0., at.x) * fine;
  tone = mix(tone, mix(tone * .42, gilt * .5, .3), crease * .85);
  tone = mix(tone, mix(ivory * 1.15, gilt, red), lit * mix(.5, .7, red));
  // A gilt lateral line, one pore to a scale.
  float line = smoothstep(.045, .0, abs(abs(c) - .52 - .04 * s)) * fine;
  tone = mix(tone, gilt * .55, line * smoothstep(.17, .1, length(at - vec2(.36, 0.))));
  // Skull: bone under thin skin, a faint blush at the nose, the cut of the gill.
  float skull = 1. - scaled;
  tone = mix(tone, tone * vec3(1., .9, .82), skull * .5 * noise(vec2(s * 60., c * 14.)));
  tone = mix(tone, vec3(.62, .3, .22), .3 * smoothstep(.045, .0, s) * (1. - red));
  float cr = cos(c * 3.14159), cut = s - (.262 - .085 * (cr + .12) * (cr + .12)), flank = smoothstep(.28, .62, abs(sin(c * 3.14159)));
  tone *= 1. - .8 * flank * (smoothstep(-.001, .003, cut) * smoothstep(.017, .004, cut));
  tone = mix(tone, tone * vec3(1.06, .86, .76), flank * .5 * smoothstep(-.012, .0, cut) * step(cut, 0.));
  tone = mix(tone, vec3(.12, .03, .025), vShade.x);
  tone *= mix(vec3(1.), vec3(.66, .69, .73), skull * (1. - red) * (1. - .42 * night));
  // A fine bronze rim under each gill, the colour of the hall's arch reveals.
  float trim = flank * (1. - smoothstep(.002, .005 + fwidth(s), abs(cut + .006)));
  tone = mix(tone, gilt * .72, trim * .87);
  float shine = step(.8, dice) * scaled * red;
  tone = mix(tone, gilt * 1.05, shine * .4);
  // Here and there an ivory plate has a pearl's bloom.
  float bloom = step(.72, hash(id + 1.3)) * scaled * (1. - red);
  tone = mix(tone, vec3(.98, .96, .95), bloom * .4);
  tone = mix(tone, vec3(dot(tone, vec3(.33))) * vec3(.62, .66, .75), .72 * (1. - life));
  diffuseColor.rgb = tone;
  float water = caustic(vRig.xz * 9. + vRig.y * 2., time * .55) * smoothstep(-.1, .75, vUp) * life;`],
      ['roughnessmap_fragment', '@\n  roughnessFactor = mix(.42, mix(.36, .2, shine), scaled) + .3 * vShade.x;'],
      ['metalnessmap_fragment', '@\n  metalnessFactor = .62 * trim + scaled * (.1 + .5 * shine + .5 * lit * red + .16 * bloom) * (1. - vShade.x);'],
      ['normal_fragment_maps', `@
  {
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 a0 = dFdx(cell), a1 = dFdy(cell);
    vec3 n1 = cross(q1, normal), n0 = cross(normal, q0);
    vec3 T = normalize(n1 * a0.x + n0 * a1.x + 1e-9), B = normalize(n1 * a0.y + n0 * a1.y + 1e-9);
    vec2 tilt = vec2(.2 + .1 * at.x, at.y * .42) + (vec2(dice, hash(id + 9.)) - .5) * .22;
    tilt.x += .55 * smoothstep(.09, .0, rim);
    normal = normalize(normal + (T * tilt.x + B * tilt.y) * fine * (1. - smoothstep(.14, .38, px)));
  }`],
      ['lights_physical_fragment', '@\n  material.clearcoat *= 1. - vShade.x;'],
      ['emissivemap_fragment', `@
  {
    float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.), edge = pow(1. - facing, 3.);
    vec3 own = tone * mix(.04, .035, night) + hot * edge * mix(.03, .5, night);
    // A lantern: warm from the belly, cool and dark along the back.
    own += tone * light * night * (.07 + .38 * smoothstep(.45, -.9, cr));
    own += deep * red * night * .22;
    own += hot * water * mix(.22, .14, night) * (1. - vShade.x) * mix(1., .4, red);
    // By night light threads the seams between the plates and runs toward the tail.
    float run = pow(.5 + .5 * sin(s * 15. - time * 2.1), 6.);
    own += mix(gilt, light, .5) * (crease * .75 + lit * .5 + line * .9) * night * (.3 + 1.1 * run) * 1.5;
    float wave = exp(-81. * (s - sweep) * (s - sweep));
    own += mint * glad * (wave * (.25 + .9 * lit + .5 * line) + .5 * line);
    own += amber * need * (1. - vShade.x) * (.55 * smoothstep(.12, .0, s) * edge + .05 * smoothstep(.2, 0., s));
    totalEmissiveRadiance += own * life;
    totalEmissiveRadiance += (1. - life) * night * (tone * .27 + vec3(.2,.24,.31) * edge);
    totalEmissiveRadiance += hot * 1.2 * rising * smoothstep(.03, .0, vRig.y - .004);
  }`],
    ]);
  };
  return m;
}

function finMaterial(u: Uniforms) {
  const m = new MeshStandardMaterial({ roughness: 0.34, metalness: 0.05, transparent: true, depthWrite: false, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = inject(shader.vertexShader, [
      ['common', `@
attribute vec4 aRay; attribute vec2 aFin; varying vec4 vRay; varying vec2 vFin; varying vec3 vRig;
uniform float drift;
${CURVE}`],
      ['beginnormal_vertex', `
  float k = aRay.w * ${(NODES - 1).toFixed(1)}, k0 = min(floor(k), ${(NODES - 2).toFixed(1)}), r0 = min(floor(aRay.x), aRay.z - 1.);
  vec4 wr = weigh(aRay.x - r0), dr = slope(aRay.x - r0), wk = weigh(k - k0), dk = slope(k - k0);
  vec3 P = vec3(0.), Pr = vec3(0.), Pk = vec3(0.);
  for (int i = 0; i < 4; i++) {
    float r = clamp(r0 + float(i) - 1., aRay.y, aRay.z);
    vec3 a = vec3(0.), b = vec3(0.);
    for (int j = 0; j < 4; j++) {
      vec3 p = node(r, clamp(k0 + float(j) - 1., 0., ${(NODES - 1).toFixed(1)}));
      a += p * wk[j]; b += p * dk[j];
    }
    P += a * wr[i]; Pr += a * dr[i]; Pk += b * wr[i];
  }
  vec3 N = normalize(cross(Pr, Pk) + 1e-9);
  // Pleats: each ray is a ridge, and the free edge ruffles between them.
  float ro = aRay.x - aRay.y, uu = aRay.w, soft = aFin.x < .5 ? 1. : .62;
  float ph = ro * 1.9 + uu * 5. - drift * 1.7;
  float bound = smoothstep(0., .85, min(ro, aRay.z - aRay.x));
  float fold = .0038 * uu * bound, ruff = .014 * soft * uu * uu * bound;
  P += N * (fold * cos(6.28318 * ro) + ruff * sin(ph));
  // Protect the ruffled edge as well as the ray nodes on hard turns.
  P.xz *= min(1., .592 / max(length(P.xz), .001));
  P.y = min(P.y, 1.835);
  Pr += N * (-fold * 6.28318 * sin(6.28318 * ro) + ruff * 1.9 * cos(ph));
  vec3 objectNormal = normalize(cross(Pr, Pk) + 1e-9);
  vRay = vec4(ro, aRay.z - aRay.y, uu, dot(P, vec3(1.)) * 0.); vFin = aFin; vRig = P;`],
      ['begin_vertex', 'vec3 transformed = P;'],
    ]);
    shader.fragmentShader = inject(shader.fragmentShader, [
      ['common', `@
uniform vec3 ivory, deep, gilt, ink, hot, mint, amber;
uniform float time, night, life, glad, need, rising;
varying vec4 vRay; varying vec2 vFin; varying vec3 vRig;
${NOISE}
float spine(float r, float w) { float d = abs(fract(r + .5) - .5), a = fwidth(r) * .8; return (1. - smoothstep(w, w + a, d)) * min(1., w / max(a, .0001) + .35); }`],
      ['clipping_planes_fragment', 'if (vRig.y < .004) discard;\n@'],
      ['color_fragment', `@
  float u = vRay.z, ro = vRay.x;
  // Rays branch as they run out, as real ones do.
  float bone = spine(ro, .1 * (1. - .5 * u));
  bone = max(bone, spine(ro * 2. + .5, .085) * smoothstep(.3, .42, u) * .8);
  bone = max(bone, spine(ro * 4. + .5, .1) * smoothstep(.62, .75, u) * .55);
  bone = max(bone, spine(ro / vRay.y, .012));
  float torn = .975 - .045 * noise(vec2(ro * 1.1 + vFin.x * 9., 2.)) - .012 * abs(sin(ro * 6.28318));
  float hem = smoothstep(torn - .035, torn - .012, u);
  float n = noise(vec2(ro * .7, u * 5. + vFin.x * 7.));
  float stain = smoothstep(.62, .08, u + (n - .5) * .5);
  float tint = vFin.x < .5 ? .95 : vFin.x < 1.5 ? .9 : vFin.x > 2.5 && vFin.x < 3.5 ? .55 : .3;
  vec3 film = mix(ivory, mix(ivory, gilt, .5), smoothstep(.9, .3, u));
  vec3 tone = mix(film, deep * .95, stain * tint * (vFin.x < .5 ? smoothstep(.0, .12, u + .04 * n) : 1.));
  tone = mix(tone, mix(ink * 1.6, deep * .4, .5), bone * mix(.62, .3, u) * (1. - .75 * night));
  tone = mix(tone, ivory * 1.08, hem * .85);
  float pleat = .5 + .5 * cos(ro * 6.28318);
  tone *= 1. - .27 * (1. - pleat) * (1. - smoothstep(.12, .6, fwidth(ro)));
  tone = mix(tone, vec3(dot(tone, vec3(.33))) * vec3(.62, .66, .75), .72 * (1. - life));
  diffuseColor.rgb = tone;
  float solid = mix(.93, .5, smoothstep(.05, .85, u)) + .28 * bone + .3 * hem;
  diffuseColor.a = clamp(solid, 0., .97) * (1. - smoothstep(torn - .004, torn, u)) * mix(.75, 1., life) * mix(1., .5 + .5 * max(bone, hem), night);
  if (diffuseColor.a < .01) discard;`],
      ['emissivemap_fragment', `@
  {
    float facing = min(1., abs(dot(normal, normalize(vViewPosition)))), edge = pow(1. - facing, 2.);
    // Light comes through the membrane from behind.
    vec3 own = tone * mix(.2, .05, night) + tone * edge * .12;
    own += (deep * 1.5 * stain * tint + gilt * .16 * (1. - u)) * night * .5;
    float run = pow(.5 + .5 * sin(u * 7. - time * 2.1 + ro * .3), 4.);
    own += mix(gilt, hot, u) * night * (bone * (.3 + .6 * run) * (.35 + u) + hem * .7 + edge * .16);
    own += hot * caustic(vRig.xz * 9. + vRig.y * 5., time * .55) * .12 * (1. - night * .5);
    own += mint * glad * (hem * 1.65 + bone * .66 * u + .14 * u);
    own += amber * need * (hem * .58 + bone * .2);
    totalEmissiveRadiance += own * life + (1. - life) * night * (tone * .22 + hot * (.13 * bone + .22 * hem)) + hot * rising * smoothstep(.03, 0., vRig.y - .004);
  }`],
    ]);
  };
  return m;
}

function whiskerMaterial(u: Uniforms) {
  const m = new MeshPhysicalMaterial({ color: TONE.gilt, roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.2 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = inject(shader.vertexShader, [
      ['common', `@\nattribute vec4 aRay; varying float vHigh;\n${CURVE}`],
      ['beginnormal_vertex', `
  float k = aRay.w * ${(NODES - 1).toFixed(1)}, k0 = min(floor(k), ${(NODES - 2).toFixed(1)});
  vec4 wk = weigh(k - k0), dk = slope(k - k0); vec3 P = vec3(0.), Pk = vec3(0.);
  for (int j = 0; j < 4; j++) { vec3 p = node(aRay.x, clamp(k0 + float(j) - 1., 0., ${(NODES - 1).toFixed(1)})); P += p * wk[j]; Pk += p * dk[j]; }
  P.xz *= min(1., .588 / max(length(P.xz), .001));
  P.y = min(P.y, 1.83);
  vec3 W = normalize(Pk + 1e-9), S = normalize(cross(W, vec3(.13, .4, .9))), V = cross(W, S);
  vec3 objectNormal = S * cos(aRay.y) + V * sin(aRay.y);`],
      ['begin_vertex', 'vec3 transformed = P + objectNormal * aRay.z * (1. - .55 * aRay.w) * sqrt(max(0., 1. - pow(aRay.w, 14.))); vHigh = transformed.y;'],
    ]);
    shader.fragmentShader = inject(shader.fragmentShader, [
      ['common', '@\nvarying float vHigh; uniform float life; uniform vec3 hot; uniform float night;'],
      ['clipping_planes_fragment', 'if (vHigh < .004) discard;\n@'],
      ['emissivemap_fragment', '@\n  totalEmissiveRadiance += diffuseColor.rgb * (.08 + .3 * night) * life; diffuseColor.rgb *= .32 + .68 * life;'],
    ]);
  };
  return m;
}

/** The lit things of the water hold a little shade under them, so they show on pale stone. */
const veiled = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, side: DoubleSide } as const;

function floorMaterial(u: Uniforms) {
  return new ShaderMaterial({
    ...veiled, uniforms: { ...u, rings: u.ground },
    vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
uniform vec3 hot, light, ink, mint, amber; uniform float time, night, water, glad, need; varying vec2 p;
${NOISE}${RINGS}
void main() {
  float r = length(p) / .58, fade = pow(max(0., 1. - r * r), 1.2);
  float h = swell(p), e = .004;
  vec2 g = vec2(swell(p + vec2(e, 0.)) - h, swell(p + vec2(0., e)) - h) / e;
  float c = caustic(p * 8. + g * .8, time * .5) * fade;
  vec3 tint = mix(mix(light, hot, clamp(c, 0., 1.)), mint, .7 * glad); tint = mix(tint, amber, .7 * need);
  float ring = smoothstep(.2, 1.4, abs(g.x + g.y * .6));
  // Sun dial reflected in the pool, with twelve short brass divisions.
  float dial = abs(fract(atan(p.y, p.x + 1e-6) * 1.90986 + .5) - .5);
  float mark = (1. - smoothstep(.01, .035, dial)) * smoothstep(.72, .73, r) * (1. - smoothstep(.81, .82, r));
  float orbit = 1. - smoothstep(.004, .008 + fwidth(r), abs(r - .79));
  vec3 col = tint * (c * mix(.75, .55, night) + ring * .8 * fade + .22 * (orbit + mark)) * water;
  gl_FragColor = vec4(col, (.42 * fade * (1. - night * .5) + ring * .3 * fade) * water);
  #include <colorspace_fragment>
}`,
  });
}
function surfaceMaterial(u: Uniforms) {
  return new ShaderMaterial({
    ...veiled, uniforms: { ...u, rings: u.sky },
    vertexShader: `varying vec2 p; varying vec3 v, up; ${RINGS}
void main() { p = position.xy; up = normalize(normalMatrix * vec3(0., 0., 1.)); vec4 q = modelViewMatrix * vec4(p, clamp(swell(p) * .55, -.025, .025), 1.); v = -q.xyz; gl_Position = projectionMatrix * q; }`,
    fragmentShader: /* glsl */ `
uniform vec3 hot, light, ink, mint, amber; uniform float time, night, film, glad, need, cruise; varying vec2 p; varying vec3 v, up;
${NOISE}${RINGS}
void main() {
  float r = length(p) / .58, fade = 1. - smoothstep(.72, 1., r), e = .003;
  float h = swell(p) + .0016 * (noise(p * 22. + time * .5) + noise(p * 31. - time * .4));
  vec2 g = (vec2(swell(p + vec2(e, 0.)), swell(p + vec2(0., e))) - swell(p)) / e;
  g += .05 * (vec2(noise(p * 18. + time * .6), noise(p * 18. + 7. - time * .5)) - .5);
  float s = dot(g, normalize(vec2(-.5, .8)));
  float bright = smoothstep(.12, .9, s), dark = smoothstep(.12, .9, -s);
  float meniscus = (1. - smoothstep(.004, .005 + fwidth(r) * 1.1, abs(r - .982)));
  meniscus *= 1. - cruise * (.75 + .24 * sin(p.x * 19. + p.y * 13. + time));
  float web = caustic(p * 9. + g * .4, time * .5) * (1. - smoothstep(.35, 1., r));
  vec3 tint = mix(hot, mint, glad * .8); tint = mix(tint, amber, need * .75);
  vec3 col = tint * (bright * fade * 1.05 + meniscus * .6 + web * (.34 + .28 * cruise));
  float a = max(max(bright, dark * mix(.6, .25, night)) * fade, meniscus * .7) + .04 * fade + web * (.22 + .25 * cruise);
  float seen = film * mix(.3, 1., smoothstep(.0, .05, abs(dot(normalize(v), up))));
  gl_FragColor = vec4((col + ink * dark * fade * .5) * seen, a * seen);
  #include <colorspace_fragment>
}`,
  });
}
/** Beads of water and light: bubbles, drops, the amber question. */
function beadMaterial(u: Uniforms, color: number, body: number) {
  return new ShaderMaterial({
    ...veiled, side: FrontSide, uniforms: { ...u, tint: { value: new Color(color) }, body: { value: body } },
    vertexShader: `varying vec3 n, v;
void main() { mat4 m = modelViewMatrix * instanceMatrix; vec4 q = m * vec4(position, 1.); n = mat3(m) * normal; v = -q.xyz; gl_Position = projectionMatrix * q; }`,
    fragmentShader: /* glsl */ `
uniform vec3 tint, hot, ink; uniform float night, body; varying vec3 n, v;
void main() {
  vec3 N = normalize(n); float f = clamp(dot(N, normalize(v)), 0., 1.), rim = pow(1. - f, 1.6);
  float star = smoothstep(.9, .97, dot(N, normalize(vec3(-.45, .6, .65)))), low = smoothstep(.55, 1., dot(N, normalize(vec3(.35, -.7, .5))));
  vec3 c = tint * (rim * 1.1 + body + low * .55) + hot * star * 1.3;
  float a = clamp(rim * .9 + body * .95 + star + low * .3, .1, 1.);
  gl_FragColor = vec4(c * a, a * mix(1., .6, night));
  #include <colorspace_fragment>
}`,
  });
}
/** The crown that stands up where it left the water. */
function crownMaterial(u: Uniforms) {
  return new ShaderMaterial({
    ...veiled, uniforms: { ...u, burst: { value: 0 } },
    vertexShader: `uniform float burst; varying vec2 q; varying vec3 n, v;
void main() {
  float a = position.x, h = position.y, b = burst;
  float spike = pow(max(.0001, .5 + .5 * cos(a * 13. + sin(a * 3.) * 1.4)), 2.2) * (.6 + .4 * sin(a * 5. + 1.));
  float tall = sin(3.14159 * pow(b, .62)) * (.1 + .17 * spike);
  float r = .1 + .3 * sqrt(max(b, 0.)) + h * h * .07 * (1. + spike);
  vec3 p = vec3(sin(a) * r, h * tall, cos(a) * r);
  q = vec2(spike, h); vec4 m = modelViewMatrix * vec4(p, 1.); v = -m.xyz; n = normalMatrix * vec3(sin(a), .35, cos(a)); gl_Position = projectionMatrix * m;
}`,
    fragmentShader: /* glsl */ `
uniform float burst, night; uniform vec3 mint, hot; varying vec2 q; varying vec3 n, v;
void main() {
  float f = min(1., abs(dot(normalize(n), normalize(v)))), rim = pow(1. - f, 1.5), lip = smoothstep(.72, 1., q.y);
  float a = (.2 + .6 * rim + .75 * lip * (.4 + .6 * q.x)) * (1. - smoothstep(.55, 1., burst)) * smoothstep(0., .06, burst);
  vec3 c = mix(mint * .85, hot, lip * .55 + rim * .2);
  gl_FragColor = vec4(c * a, a * .9);
  #include <colorspace_fragment>
}`,
  });
}

// ── The eye ───────────────────────────────────────────────────────────────────────────────
function iris(r: number): BufferGeometry {
  // A shallow dish under the cornea: black well, a bright inner ring, gilt fibres, a dark limbus.
  const g = new LatheGeometry(
    [[0, -0.1], [0.2, -0.09], [0.4, -0.06], [0.46, -0.02], [0.52, 0.02], [0.68, 0.05], [0.84, 0.1], [0.93, 0.14], [0.99, 0.02], [1, -0.6]].map(([x, y]) => new Vector2(x * r, y * r)), 72);
  g.rotateX(PI / 2);
  const p = g.getAttribute('position'), c = new Float32Array(p.count * 3), k = new Color(), dark = new Color(0x08090c), gold = new Color(TONE.gilt), rust = new Color(TONE.bronze), pale = new Color(TONE.lightHot);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / r, y = p.getY(i) / r, d = hypot(x, y), a = Math.atan2(y, x);
    if (d < 0.47) k.copy(dark);
    else if (d < 0.6) k.copy(gold).lerp(pale, 0.55);
    else if (d < 0.9) k.copy(gold).lerp(rust, 0.4 + 0.3 * sin(a * 23) + 0.25 * sin(a * 11 + 1));
    else k.copy(dark).lerp(rust, 0.25);
    k.toArray(c, i * 3);
  }
  g.setAttribute('color', new BufferAttribute(c, 3));
  return g;
}

// ── Acting ────────────────────────────────────────────────────────────────────────────────
/** One pose of the fish. Angles in radians, lengths in metres. */
const POSE = [
  'x', 'y', 'z', // where its shoulders are
  'pitch', 'yaw', 'roll', // the skull. Positive pitch lifts the nose
  'curl', 'hook', // sideways bend of the front and back half of the spine
  'drop', 'hang', // how far the front and back half fall away below it
  'open', 'lift', // pectorals: spread from the flank, raised from the horizontal
  'erect', 'fan', // dorsal and tail
  'twist', // roll of the tail against the head
  'beat', // strength of the swimming stroke
  'level', 'film', 'tip', // height and presence of the surface, and how far it tips toward you
] as const;
type Key = (typeof POSE)[number];
type Pose = Record<Key, number>;
const REST: Pose = { x: 0, y: 1.3, z: 0, pitch: 0.2, yaw: 0, roll: 0, curl: 0, hook: 0, drop: 0.3, hang: 0.5, open: 0.5, lift: 0, erect: 0.7, fan: 0.6, twist: 0.25, beat: 0.5, level: 1.7, film: 0.5, tip: 0.06 };

export function koi2(): Candidate {
  const root = new Group();
  const { rays, sheets, whiskers } = anatomy();
  const data = new Float32Array(rays.length * NODES * 4);
  const nodes = new DataTexture(data, NODES, rays.length, RGBAFormat, FloatType);
  const slots = () => Array.from({ length: 8 }, () => new Vector4(0, 0, 9, 0));
  const sky = slots(), ground = slots();
  const color = (c: number) => ({ value: new Color(c) });
  const u = {
    time: { value: 0 }, tall: { value: 500 }, drift: { value: 0 }, night: { value: 0 }, life: { value: 1 }, glad: { value: 0 }, need: { value: 0 },
    sweep: { value: 0 }, rising: { value: 0 }, water: { value: 1 }, cruise: { value: 0 }, film: { value: 0 }, nodes: { value: nodes }, sky: { value: sky }, ground: { value: ground },
    ivory: color(0xe2d5c1), deep: color(0xa62c12), gilt: color(TONE.gilt), ink: color(TONE.ink), light: color(TONE.light),
    hot: color(TONE.lightHot), mint: color(TONE.mint), amber: color(TONE.amber),
  };

  // Body.
  const bones = Array.from({ length: BONES }, (_, i) => {
    const b = new Bone();
    b.position.z = -(NECK + i * STEP) * LONG;
    root.add(b);
    return b;
  });
  root.updateMatrixWorld(true);
  const body = new SkinnedMesh(carp(), bodyMaterial(u));
  body.frustumCulled = false;
  root.add(body);
  body.bind(new Skeleton(bones));
  const mouth = body.morphTargetInfluences!;

  // Eyes.
  const head = bones[0], eyes: Group[] = [], v = new Vector3(), w = new Vector3();
  const dish = iris(EYE.r * LONG), wet = new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.5, emissive: TONE.light, emissiveIntensity: 0, side: DoubleSide });
  wet.onBeforeCompile = (shader) => {
    shader.fragmentShader = inject(shader.fragmentShader, [['emissivemap_fragment', 'totalEmissiveRadiance *= diffuseColor.rgb;']]);
  };
  const cornea = new MeshPhysicalMaterial({ color: 0x0a0a0c, roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 });
  const dome = new SphereGeometry(EYE.r * LONG * 1.0, 36, 18, 0, TAU, 0, PI * 0.5).rotateX(PI / 2).scale(1, 1, 0.62);
  const glint = new InstancedMesh(new SphereGeometry(1, 12, 8), new ShaderMaterial({
    uniforms: u, vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 hot; uniform float life; void main() { gl_FragColor = vec4(hot * (.25 + .75 * life), 1.); \n#include <colorspace_fragment>\n}',
  }), 4);
  glint.frustumCulled = false;
  for (const side of [-1, 1]) {
    const socket = new Group(), ball = new Group();
    skin(EYE.s, side * EYE.a, 0, v);
    v.x += side * 0.0095;
    v.z += 0.004;
    v.z += NECK * LONG;
    socket.position.copy(v);
    socket.rotation.set(-0.2, side * 0.98, 0, 'YXZ');
    ball.add(new Mesh(dish, wet));
    const glass = new Mesh(dome, cornea);
    glass.renderOrder = 3;
    socket.add(ball, glass);
    head.add(socket);
    eyes.push(ball);
    socket.updateMatrix();
    for (const [n, x, y, z, r] of [[0, -0.3, 0.36, 0.5, 0.13], [1, 0.3, -0.34, 0.5, 0.06]]) {
      const e = EYE.r * LONG;
      glint.setMatrixAt((side > 0 ? 2 : 0) + n, new Matrix4().makeScale(r * e, r * e, r * e * 0.5).setPosition(v.set(x * e, y * e, z * e)).premultiply(socket.matrix));
    }
  }
  head.add(glint);

  // Fins and barbels, all read from one small texture of positions.
  const veil = new Mesh(sheetGeometry(sheets), finMaterial(u));
  veil.renderOrder = 2;
  const feelers = new Mesh(rayEdges(whiskers, rays.length - whiskers, sheets), whiskerMaterial(u));
  veil.frustumCulled = feelers.frustumCulled = false;
  root.add(veil, feelers);

  // The water, told by light.
  const floorLight = new Mesh(new CircleGeometry(0.58, 64), floorMaterial(u));
  floorLight.rotation.x = -PI / 2;
  floorLight.position.y = 0.006;
  floorLight.material.forceSinglePass = true;
  const pond = new BufferGeometry(), surface = new Mesh(pond, surfaceMaterial(u));
  surface.material.forceSinglePass = true;
  surface.rotation.x = -PI / 2;
  surface.renderOrder = 4;
  // A disc only has a hub and a rim. The surface needs somewhere for its rings to stand.
  {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= 60; i++)
      for (let j = 0; j <= 96; j++) {
        const r = (i / 60) * 0.58, a = (j / 96) * TAU;
        pos.push(r * cos(a), r * sin(a), 0);
        if (i && j) {
          const d = i * 97 + j;
          idx.push(d - 98, d - 1, d, d - 98, d, d - 97);
        }
      }
    pond.setAttribute('position', new Float32BufferAttribute(pos, 3));
    pond.setIndex(idx);
  }
  surface.frustumCulled = false;
  const BUBBLES = 14, DROPS = 26;
  const bead = new SphereGeometry(1, 16, 10);
  const bubbles = new InstancedMesh(bead, beadMaterial(u, TONE.lightHot, 0.1), BUBBLES);
  const drops = new InstancedMesh(bead, beadMaterial(u, TONE.mint, 0.5), DROPS);
  const pearl = new InstancedMesh(new SphereGeometry(1, 32, 20), beadMaterial(u, TONE.amber, 0.72), 1);
  const pearlGlow = glow(TONE.amber, 0.16, 0);
  const crownShape = new BufferGeometry();
  {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= 256; i++)
      for (let j = 0; j <= 7; j++) {
        pos.push((i / 256) * TAU, j / 7, 0);
        if (i && j) {
          const d = i * 8 + j;
          idx.push(d - 9, d - 1, d, d - 9, d, d - 8);
        }
      }
    crownShape.setAttribute('position', new Float32BufferAttribute(pos, 3));
    crownShape.setIndex(idx);
  }
  const crownLook = crownMaterial(u), crown = new Mesh(crownShape, crownLook);
  crownLook.forceSinglePass = true;
  for (const m of [bubbles, drops, pearl, crown]) {
    m.frustumCulled = false;
    m.renderOrder = 5;
  }
  const motePos = new Float32Array(46 * 3);
  const moteShape = new BufferGeometry().setAttribute('position', new BufferAttribute(motePos, 3));
  const motes = new Points(moteShape, new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: 'uniform float time, tall; varying float a; void main() { vec4 q = modelViewMatrix * vec4(position, 1.); a = .5 + .5 * sin(time * 1.3 + position.x * 40.); gl_PointSize = max(1.5, (.005 + .006 * a) * tall * projectionMatrix[1][1] / -q.z); gl_Position = projectionMatrix * q; }',
    fragmentShader: 'uniform vec3 hot; uniform float night, water; varying float a; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(hot * exp(-d * d * 5.) * a * water * mix(.4, .6, night), 1.); }',
  }));
  motes.frustumCulled = false;
  const buffer = new Vector2();
  motes.onBeforeRender = (renderer) => { u.tall.value = renderer.getDrawingBufferSize(buffer).y * 0.5; };
  const halo = glow(TONE.light, 0.8, 0);
  root.add(floorLight, surface, bubbles, drops, pearl, pearlGlow, crown, motes, halo);

  // ── State ──
  const pose: Pose = { ...REST }, goal: Pose = { ...REST };
  // Reuse the six poses. Thinking follows a separate tilted path.
  const idlePose = { ...REST, curl: -0.82, hook: -0.63, twist: 1.2, drop: 0.24, hang: 1.02, open: 0.36, lift: -0.25, fan: 0.78, film: 0.48, level: 1.035, tip: 0.12 };
  const hearPose = { ...REST, x: 0.023, pitch: -0.55, yaw: 0.78, roll: -0.4, curl: -0.25, hook: -0.6, drop: 0.11, hang: 1.4, twist: 1.35, open: 0.95, lift: 1.1, erect: 1, fan: 1, film: 0, level: 0.91, tip: 0.04 };
  const talkPose = { ...REST, x: 0.05, z: 0.12, curl: 0.25, hook: 0.25, drop: 0.35, hang: 1.05, twist: 0.35, erect: 0.8, fan: 0.8, beat: 0.4, film: 0.8 };
  const askPose = { ...REST, x: 0, pitch: -0.02, yaw: 0, twist: 1.5, drop: 1.1, hang: 0.35, open: 1, erect: 0.55, fan: 0.75, beat: 0.4, level: 1.2, film: 1, tip: 0.13 };
  const yesPose = { ...REST, x: -0.14, z: 0.08, yaw: -0.8, roll: 0.15, curl: -0.1, hook: -0.25, hang: -1.35, open: 1, lift: 0.75, erect: 1, fan: 1.05, beat: 0.35, level: 0.56, film: 1 };
  const offPose = { ...REST, x: 0.155, y: 0.285, z: -0.07, pitch: -0.15, yaw: 1.27, roll: 0.09, curl: 0.47, hook: 0.89, twist: 1.35, drop: 0.15, hang: 0.28, open: 0.12, lift: 0.33, erect: 0.12, fan: 0.66, beat: 0.005, level: 1.5, film: 0 };
  function addPose(part: Pose, weight: number, yaw: number) {
    if (!weight) return;
    for (const k of POSE) goal[k] += weight * (k === 'yaw' ? nearest(part.yaw, yaw) : part[k]);
  }
  const follow = {} as Record<Key, Follow>;
  for (const k of POSE) follow[k] = new Follow(REST[k], k === 'x' || k === 'y' || k === 'z' ? 0.17 : 0.13);
  const curlSpring = new Spring(0, 60, 9), hookSpring = new Spring(0, 44, 7);
  const lookYaw = new Follow(0, 0.14), lookPitch = new Follow(0, 0.14), run = new Follow(0, 0.09), course = new Follow(0, 0.055);
  const previousFacing = new Quaternion(), previousCentre = new Vector3();
  const previousVelocity = new Vector3(), acceleration = new Vector3();
  const spine = Array.from({ length: BONES }, (_, i) => ({
    p: new Vector3(), q: new Quaternion(),
    radius: LONG * station(NECK + i * STEP, 1) + 0.018,
  }));
  const q = new Quaternion(), q2 = new Quaternion(), facing = new Quaternion(), e = new Euler(), m = new Matrix4(), size = new Vector3();
  const dir = new Vector3(), base = new Vector3(), centre = new Vector3(), nose = new Vector3();
  // Translate the entire rig together, never squash the skull or bend a
  // single vertebra to fit. Include the lips, brow and each loft section.
  function fit(p: Vector3, radius: number, floorAt: number) {
    const x = centre.x + p.x, z = centre.z + p.z, r = hypot(x, z), limit = 0.585 - radius;
    if (r > limit) {
      centre.x += x * (limit / r - 1);
      centre.z += z * (limit / r - 1);
    }
    centre.y = max(floorAt + radius - p.y, min(1.824 - radius - p.y, centre.y));
  }
  let mood: Mood | '' = '', since = 0, stroke = 0, scull = 0, orbit = 0, fresh = true;

  /** The direction a ray wants at a fraction `k` of its length, in the frame of the body where it is rooted. */
  function wants(r: Ray, k: number, p: Pose, flap: number, out: Vector3): Vector3 {
    const a = r.v * 2 - 1;
    if (r.fin === TAIL) {
      const t = -a * (0.92 * p.fan + 0.12) * (1 - 0.68 * k);
      const x = (0.4 * a * (1 - 0.5 * k) + 0.18 * sin(a * PI) * k + 0.28 * (a * a - 0.28) * (0.45 + k)) * p.fan, y = sin(t), z = p.twist * (0.35 + 0.35 * k), c = cos(z), s = sin(z);
      return out.set(x * c - y * s, x * s + y * c, -cos(t));
    }
    if (r.fin === PECTORAL) {
      const spread = mix(0.12, mix(0.42, 1.55, p.open), 1 - r.v) * (1 - 0.3 * k * (1 - 0.5 * p.open)) + 0.16;
      const tilt = -0.62 * (1 - p.open) - 0.12 + p.lift * (1 - 0.35 * k) + flap * (0.35 + 0.65 * k) * (1 - 0.5 * r.v) - 1.05 * r.v;
      return out.set(r.side * sin(spread) * cos(tilt), sin(spread) * sin(tilt), -cos(spread));
    }
    if (r.fin === PELVIC) {
      const t = mix(0.95, 0.35, r.v) * (0.55 + 0.45 * p.open) * (1 - 0.3 * k);
      return out.set(r.side * sin(t) * 0.55, -sin(t) * 0.85, -cos(t));
    }
    if (r.fin === DORSAL) {
      const t = mix(1.25, 0.5, r.v) * (0.3 + 0.7 * p.erect) * (1 - 0.62 * k);
      return out.set(0, sin(t), -cos(t));
    }
    if (r.fin === ANAL) {
      const t = mix(1.05, 0.4, r.v) * (1 - 0.5 * k);
      return out.set(0, -sin(t), -cos(t));
    }
    // Barbels: out from the corner of the mouth, down, then a curl forward.
    return out.set(r.side * (0.95 - 0.7 * k), r.v ? 0.12 - 0.7 * k : -0.6 - 0.4 * k + 0.9 * k * k, r.v ? 0.6 - 0.2 * k : 0.12 + 0.9 * k * p.open).normalize();
  }
  const RATE = [15, 20, 15, 19, 14, 30], SINK = [0.34, 0.12, 0.2, 0.03, 0.22, 0.06];

  /** Each node chases the one before it. In water nothing springs back: it only arrives late. */
  function swim(dt: number, t: number, wind: Vector3, flap: number, floorAt: number, limp: number) {
    const snap = dt <= 0, edgeTurn = Math.tanh(3 * pose.hook);
    for (let n = 0; n < rays.length; n++) {
      const r = rays[n], f = max(0, (r.s - NECK) / STEP), b = min(BONES - 2, floor(f)), g = f - b;
      const A = spine[b], B = spine[b + 1];
      q.copy(A.q).slerp(B.q, min(1, g));
      if (r.s < NECK) base.set(r.x * LONG, r.y * LONG, (NECK - r.s) * LONG).applyQuaternion(A.q).add(A.p);
      else base.set(r.x * LONG, r.y * LONG, 0).applyQuaternion(q).add(v.copy(A.p).lerp(B.p, g));
      const seg = r.length / (NODES - 1);
      let o = n * NODES * 4;
      data[o] = base.x; data[o + 1] = base.y; data[o + 2] = base.z;
      let px = base.x, py = base.y, pz = base.z;
      const own = flap * (0.88 + 0.12 * r.side), sink = SINK[r.fin] * (1 - 0.7 * limp);
      for (let k = 1; k < NODES; k++) {
        o += 4;
        const part = k / (NODES - 1);
        wants(r, part, pose, own, dir).applyQuaternion(q);
        dir.y -= sink * part * (0.35 + 0.65 * part) * 1.5;
        const roll = t * 1.15 - part * 3.1 + r.fin * 1.9 + r.side;
        const stir = (r.fin === BARBEL ? 0.05 : 0.135) * part * min(1, 0.04 + pose.beat * 2.6);
        dir.x += stir * sin(roll + r.v * 1.7) - wind.x * part;
        dir.y += stir * 0.5 * sin(roll * 0.83 + r.v * 2.6 + 1) - wind.y * part;
        dir.z += stir * 0.8 * cos(roll * 0.91 + r.v * 1.3) - wind.z * part;
        dir.normalize().multiplyScalar(seg);
        // Roll smoothly round the perimeter instead of compressing the
        // previous frame again on every solve. All lobes take the same turn.
        const rim = hypot(px, pz) || 1, ex = px / rim, ez = pz / rim;
        const outward = max(0, dir.x * ex + dir.z * ez) * ease(0.36, REACH, rim);
        dir.x -= outward * (ex - ez * edgeTurn);
        dir.z -= outward * (ez + ex * edgeTurn);
        dir.y -= outward * (1 - limp) * 0.72;
        dir.normalize().multiplyScalar(seg);
        if (py + dir.y < floorAt) {
          // It lands, and lies out along the stone.
          v.set(0, 0, -seg * 0.8).applyQuaternion(q);
          dir.x += v.x + (r.v - 0.5) * v.z * 0.7; dir.z += v.z - (r.v - 0.5) * v.x * 0.7;
          const fall = max(-seg, min(seg, floorAt - py)), flat = sqrt(seg * seg - fall * fall), run = hypot(dir.x, dir.z) || 1;
          dir.set((dir.x / run) * flat, fall, (dir.z / run) * flat);
        }
        const c = snap ? 1 : 1 - exp(-RATE[r.fin] * (1.25 - 0.45 * part) * dt);
        const x = data[o] + (px + dir.x - data[o]) * c, y = data[o + 1] + (py + dir.y - data[o + 1]) * c, z = data[o + 2] + (pz + dir.z - data[o + 2]) * c;
        const dx = x - px, dy = y - py, dz = z - pz, l = seg / (hypot(dx, dy, dz) || 1);
        px += dx * l; py += dy * l; pz += dz * l;
        const rad = hypot(px, pz);
        if (rad > REACH) { px *= REACH / rad; pz *= REACH / rad; }
        py = max(floorAt + 0.006 * part, min(1.8, py));
        data[o] = px; data[o + 1] = py; data[o + 2] = pz;
      }
    }
    // The membrane keeps neighbouring rays in step.
    for (const { from, to } of sheets)
      for (let pass = 0; pass < 2; pass++)
        for (let n = from + 1; n < to; n++)
          for (let k = 2; k < NODES; k++) {
            const o = (n * NODES + k) * 4, a = o - NODES * 4, b = o + NODES * 4, h = 0.16 * (k / NODES);
            for (let i = 0; i < 3; i++) data[o + i] += ((data[a + i] + data[b + i]) / 2 - data[o + i]) * h;
          }
    nodes.needsUpdate = true;
  }

  return {
    root,
    update(f) {
      const { weight, reduced, presence, look, night, travel } = f;
      const { idle, listening: hear, thinking: think, speaking: talk, 'needs-you': ask, approved: yes, unbound: off } = weight;
      const dt = reduced ? 0 : f.dt, t = reduced ? 3.4 : f.time, life = 1 - off;
      if (f.mood !== mood) {
        mood = f.mood;
        since = 0;
      }
      since += f.dt;
      const at = reduced ? 9 : since, voice = reduced ? 0.6 * talk : f.voice;
      const here = ease(0, 1, presence);
      root.visible = presence > 0.001;

      // Travel on the tangent. The head leads the shoulder around the bend,
      // and the peduncle follows the same arc a body length behind.
      const lap = t * 0.76 - 2.7, patrol = lap + 0.16 * sin(2 * lap);
      const speed = 1 + 0.32 * cos(2 * lap);
      const approach = reduced ? 0 : bump(at, 0.42, 0.21);
      const beat = reduced ? 0 : f.beat;
      const gather = reduced ? 0 : bump(at, 0.19, 0.12);
      const leap = reduced ? 1 : ease(0.28, 1.06, at), air = sin(PI * leap);
      const gulp = reduced ? 1 : 0.5 + 0.5 * sin(at * 3.4 - 1);
      idlePose.x = 0.29 * sin(patrol);
      idlePose.y = 1.27 + 0.06 * sin(patrol);
      idlePose.z = 0.29 * cos(patrol);
      idlePose.pitch = 0.11 * cos(patrol);
      idlePose.yaw = patrol + PI / 2 + 0.32;
      idlePose.roll = -0.17 * speed;
      idlePose.beat = 0.49 * speed;
      hearPose.y = 1.34 - 0.07 * approach;
      hearPose.z = 0.21 + 0.05 * approach;
      hearPose.beat = 0.003 + 0.48 * approach;
      talkPose.y = 1.34 + 0.015 * voice;
      talkPose.pitch = 0.22 + 0.1 * voice;
      talkPose.yaw = 0.5 + 0.12 * sin(t * 1.3);
      talkPose.roll = 0.06 * sin(t * 1.7);
      talkPose.open = 0.62 + 0.35 * voice;
      talkPose.lift = 0.2 + 0.35 * voice;
      askPose.y = 1.34 + 0.02 * gulp;
      askPose.z = 0.12 + 0.03 * gulp;
      askPose.roll = 0.05 * sin(t * 1.1);
      askPose.curl = 0.1 * sin(t * 1.1);
      askPose.hook = -0.2 * sin(t * 1.1);
      askPose.lift = 0.5 + 0.12 * gulp;
      yesPose.y = 0.99 + 0.16 * air;
      yesPose.pitch = mix(1.17, 0.62, leap);
      yesPose.drop = -0.85 - 0.3 * air;
      const reference = dt <= 0 ? 0 : pose.yaw;
      const total = 1 - think;
      for (const k of POSE) goal[k] = 0;
      addPose(idlePose, idle, reference);
      addPose(hearPose, hear, reference);
      addPose(talkPose, talk, reference);
      addPose(askPose, ask, reference);
      addPose(yesPose, yes, reference);
      addPose(offPose, off, reference);
      for (const k of POSE) goal[k] = total > 0.001 ? goal[k] / total : REST[k];

      // Going somewhere: level out, point the way, stretch, and stroke harder.
      // Look ahead into a braking turn. The head starts crossing the curve
      // while the centre still has forward speed, leaving the tail to catch up.
      const pace = hypot(travel.x, travel.z);
      v.set(travel.x, travel.y, travel.z);
      if (dt > 0 && !fresh) {
        acceleration.lerp(w.copy(v).sub(previousVelocity).divideScalar(dt).clampLength(0, 2.5), 1 - exp(-dt * 14));
      } else acceleration.setScalar(0);
      previousVelocity.copy(v);
      const braking = sat(-acceleration.dot(v) * 4);
      const going = run.to(ease(0.035, 0.42, pace + 0.22 * acceleration.length()) * life, dt);
      const bearing = Math.atan2(travel.x + 0.29 * acceleration.x, travel.z + 0.29 * acceleration.z + 0.24 * braking);
      const heading = course.to(going > 0.02 ? nearest(bearing, course.value) : 0, dt);
      const go = going * (1 - 0.35 * ask);
      const bank = Math.tanh(1.65 * (nearest(heading, reference) - reference)) * go;
      goal.yaw = mix(goal.yaw, nearest(heading, reference), go);
      goal.roll = mix(goal.roll, -0.48 * bank, go);
      goal.twist = mix(goal.twist, 0.41, go);
      goal.pitch = mix(goal.pitch, Math.atan2(travel.y, max(0.2, pace)), go);
      goal.drop = mix(goal.drop, 0.23, go); goal.hang = mix(goal.hang, 0.69, go); goal.curl = mix(goal.curl, -0.85 * bank, go); goal.hook = mix(goal.hook, -0.52 * bank, go);
      goal.open = mix(goal.open, 0.16, go); goal.beat = mix(goal.beat, 0.9 + 0.35 * braking, go); goal.x = mix(goal.x, 0.135 * sin(heading), go);
      goal.z = mix(goal.z, 0.135 * cos(heading), go);
      // Coming up through the floor.
      const rise = 1 - here;
      const breach = 1 - ease(0.36, 1, here);
      goal.pitch = mix(goal.pitch, 1.16, breach);
      goal.curl *= 1 - breach; goal.hook *= 1 - breach;
      goal.drop *= 1 - breach; goal.hang *= 1 - breach; goal.open = mix(goal.open, 0.64, rise);
      goal.lift = mix(goal.lift, 0.44, rise);
      goal.yaw = mix(goal.yaw, nearest(-0.64, reference), breach); goal.beat = mix(goal.beat, 1.1, rise);
      for (const k of POSE) pose[k] = follow[k].to(goal[k], dt);

      // Brake, throw the nose up, then surrender the last few centimetres.
      // The shoulder moves first. Fin rays finish the arc after the impulse.
      const rebound = reduced ? 0 : bump(at, 1.06, 0.17);
      pose.y += yes * (-0.27 * gather + 0.20 * beat - 0.065 * rebound)
        + ask * (-0.115 * gather + 0.08 * beat - 0.03 * rebound);
      pose.z += ask * (0.085 * beat - 0.048 * gather) + hear * 0.038 * beat;
      pose.pitch += (0.28 * beat - 0.38 * gather) * yes + (0.1 * beat - 0.18 * gather) * ask;
      pose.roll += yes * (0.34 * beat - 0.12 * rebound);
      pose.open = sat(pose.open - gather * (0.62 * yes + 0.47 * ask) + 0.12 * beat * hear);
      pose.beat += beat * (0.35 * yes + 0.25 * ask);
      const attention = (0.22 * idle + 0.73 * hear + 0.9 * talk + ask + 0.3 * yes) * (1 - 0.6 * go);
      const ly = lookYaw.to(look.yaw, dt), lp = lookPitch.to(look.pitch, dt);
      facing.setFromEuler(e.set(-pose.pitch + lp * attention * 0.7, pose.yaw + ly * attention, pose.roll, 'YXZ'));
      centre.set(pose.x * here, pose.y - 1.75 * rise, pose.z * here);

      // Thinking: round and round one tilted ring, so you look down on the pattern of its back.
      orbit = snapped(dt, t) ? 0.7 : orbit + dt * (0.35 + 0.95 * think);
      const RING = 0.32;
      if (think > 0.001) {
        const p = orbit + 0.4;
        q2.setFromEuler(e.set(0.72, 0, -0.12));
        w.set(RING * sin(p), 0, RING * cos(p)).applyQuaternion(q2);
        w.y += 1.12;
        q.setFromEuler(e.set(0, p + PI / 2 - 0.09, 0.13, 'YXZ')).premultiply(q2);
        const k = ease(0, 1, think) * here * (1 - go);
        facing.slerp(q, k);
        centre.lerp(w, k);
        pose.curl = mix(pose.curl, -0.86, k); pose.hook = mix(pose.hook, -0.98, k);
        pose.drop *= 1 - k; pose.hang *= 1 - k;
        pose.twist = mix(pose.twist, 0.1, k);
        pose.fan = mix(pose.fan, 0.68, k);
        pose.beat = mix(pose.beat, 0.4, k); pose.open = mix(pose.open, 0.45, k);
      }
      // During a cross-fade the two orbits can be on opposite sides of the
      // hall. Bound the turning speed, including the quaternion seam at pi.
      if (!fresh && dt > 0) {
        facing.copy(previousFacing.rotateTowards(facing, 6.4 * dt));
        v.copy(centre).sub(previousCentre).clampLength(0, (1.75 + 2.1 * u.rising.value) * dt);
        centre.copy(previousCentre).add(v);
      }
      previousFacing.copy(facing);
      previousCentre.copy(centre);
      // A C-start: it gathers to one side, then lets go.
      const start = reduced || off > 0.5 ? 0 : bump(at, 0.16, 0.11) * (yes + 0.55 * hear + 0.4 * ask + 0.3 * talk);
      const curl = curlSpring.to(pose.curl + 1.5 * start, dt), hook = hookSpring.to(pose.hook + 1.1 * start, dt);

      // The spine: from the skull back, each vertebra turned a little from the last.
      stroke = snapped(dt, t) ? t * 3.4 : stroke + dt * (2.5 + 3.2 * pose.beat);
      spine[0].q.copy(facing);
      spine[0].p.set(0, 0, 0);
      // Specify a travelling tangent, then differentiate it along the spine.
      // Integrating the wave itself as curvature made the rear half whip as a unit.
      const amp = 0.45 * pose.beat * life;
      let previous = 0;
      for (let i = 1; i < BONES; i++) {
        const s = i / (BONES - 1), front = 2 * (1 - ease(0.25, 0.75, s)), back = 2 * ease(0.25, 0.75, s);
        const wave = amp * (0.13 * s + s * s) * cos(stroke - s * 5.6);
        const bend = wave - previous;
        previous = wave;
        q.setFromEuler(e.set(-(pose.drop * front + pose.hang * back) / BONES, (curl * front + hook * back) / BONES + bend, (pose.twist * 0.5 * back) / BONES));
        spine[i].q.copy(spine[i - 1].q).multiply(q);
        spine[i].p.set(0, 0, -STEP * LONG).applyQuaternion(spine[i].q).add(spine[i - 1].p);
      }
      // Pivot about the shoulders so the skull recoils against the tail.
      v.copy(spine[7].p);
      for (const joint of spine) joint.p.sub(v);
      const floorAt = 0.023 - 4 * rise;
      nose.set(0, 0, NECK * LONG).applyQuaternion(facing).add(spine[0].p);
      v.set(0, 0, 0.085).applyQuaternion(facing).add(spine[0].p);
      for (let pass = 0; pass < 3; pass++) {
        fit(nose, 0.06, floorAt);
        fit(v, 0.109, floorAt);
        for (const joint of spine) fit(joint.p, joint.radius, floorAt);
      }
      for (let i = 0; i < BONES; i++) {
        const { p, q: turned } = spine[i];
        p.add(centre);
        bones[i].position.copy(p);
        bones[i].quaternion.copy(turned);
      }

      // The pectorals brake together, then hold almost still while listening.
      scull = snapped(dt, t) ? 0.9 : scull + dt * (2 + 3.6 * hear + 1.4 * ask + 2 * yes + 1.2 * talk);
      const flap = life * (0.14 - 0.135 * hear + 0.12 * ask + 0.1 * yes) * sin(scull);
      const wind = w.set(travel.x, travel.y, travel.z).clampLength(0, 1.5);
      wind.y += 0.48 * rise;
      const settle = fresh || snapped(dt, t);
      swim(settle ? 0 : min(dt, 0.05), t, wind, flap, floorAt, off);
      fresh = false;

      // Face.
      const rhythm = 0.5 + 0.5 * sin(t * 1.9);
      mouth[0] = sat(0.04 * rhythm + talk * (0.08 + 1.15 * voice) + ask * (0.25 + 0.65 * gulp) + 0.12 * think * rhythm + yes * 0.55 * bump(at, 0.75, 0.4)) * mix(1, 0.3, off);
      mouth[1] = (0.16 + 0.2 * (1 - rhythm) + 0.5 * voice + 0.35 * yes) * mix(1, 0.6, off);
      for (let i = 0; i < 2; i++) eyes[i].rotation.set(lp * 0.6 + 0.1 * ask - 0.12 * think, ly * 0.45 + (i ? -1 : 1) * (0.28 * ask + 0.2 * talk + 0.18 * hear), 0);
      nose.set(0, -0.012 * LONG, (NECK + 0.02) * LONG).applyQuaternion(spine[0].q).add(spine[0].p);
      const eyesUp = spine[0].p.y + 0.077 * sin(pose.pitch) > 0.012;
      for (const eye of eyes) eye.parent!.visible = eyesUp;
      glint.visible = eyesUp;

      // Light.
      const wetness = here * life;
      u.drift.value = reduced ? 3.4 : u.drift.value + dt * (1 - hear - off);
      u.cruise.value = idle + hear; u.time.value = t; u.night.value = night; u.life.value = life; u.glad.value = yes; u.need.value = ask;
      u.sweep.value = reduced ? 0.5 : (at * 0.75) % 1.5; u.water.value = max(wetness, 0.9 * bump(presence, 0.45, 0.3));
      u.rising.value = min(1, rise * 6);
      u.film.value = pose.film * mix(ease(0.75, 1.18, centre.y), 1, here ** 8) * here * (1 - go);
      wet.emissiveIntensity = (0.1 + 0.9 * night) * life;
      const ringed = ease(0, 1, think) * here * (1 - go);
      surface.position.set(0, mix(pose.level, 1.12, ringed), 0);
      surface.quaternion.setFromEuler(e.set(-PI / 2 + pose.tip, 0, 0)).slerp(q.setFromEuler(e.set(0.72, 0, -0.12)).multiply(q2.setFromEuler(e.set(-PI / 2, 0, 0))), ringed);
      u.film.value = mix(u.film.value, here, ringed);
      surface.visible = u.film.value > 0.001;
      halo.position.set(0, 1.13, 0);
      halo.material.opacity = 0.14 * night * life * here;

      // Rings are dated from the stroke or the start of the gesture.
      for (let i = 0; i < 8; i++) {
        const span = ask > 0.5 ? 2.4 : 3.2, c = (reduced ? 0.6 : at) / span + i / 4, age = (c % 1) * span;
        const far = i * 2.4;
        if (i < 4) {
          if (idle > max(think, ask, talk, yes)) {
            // A short train of expanding rings where the tail cuts the water.
            const lag = 0.08 + age * 0.5;
            const p = lap - 0.76 * lag;
            const wake = p + 0.16 * sin(2 * p) - 1.37;
            sky[i].set(0.3 * sin(wake), -0.3 * cos(wake), age * 0.68,
              0.023 * idle * ease(0, 0.14, age) * ease(2.18, 1.15, age));
          } else if (think > max(ask, talk, yes)) {
            // The wake: where it was, spreading.
            const lag = 0.25 + i * 0.42, p = orbit + 0.4 - 0.9 - lag * 1.3;
            sky[i].set(RING * sin(p), -RING * cos(p), lag, 0.012 * think);
          } else if (ask > max(talk, yes)) sky[i].set(nose.x, -nose.z, age, 0.02 * ask * ease(0, 0.2, age) * step(at, age));
          else if (yes > talk) sky[i].set(centre.x, -centre.z, age, 0.02 * yes * exp(-at * 0.12) * step(at, age));
          else sky[i].set(0.12 * sin(far) + nose.x * talk, 0.12 * cos(far) - nose.z * talk, age, (0.011 * talk + 0.012 * idle + 0.006 * hear) * ease(0, 0.2, age) * (i % 2 || talk > 0.5 ? 1 : 0));
        } else if (think > 0.5) {
          const lag = 0.25 + i * 0.42, p = orbit - 0.5 - lag * 1.3;
          sky[i].set(RING * sin(p), -RING * cos(p), lag, 0.012 * think);
        } else sky[i].set(0.3 * sin(far), 0.3 * cos(far), age, 0.006 * yes);
        ground[i].set(0, 0, i < 4 ? presence * 2.2 - i * 0.35 : 9, i < 4 && presence < 1 && presence * 2.2 > i * 0.35 ? 0.03 : 0);
      }

      // Words leave as bubbles and break on the surface.
      bubbles.visible = talk > 0.01;
      for (let i = 0; i < BUBBLES; i++) {
        const c = t * 0.52 + i / BUBBLES, p = c % 1, seed = floor(c) * 3.1 + i * 7.7, top = max(0.1, pose.level - nose.y);
        const r = (0.005 + 0.011 * (0.5 + 0.5 * sin(seed * 5))) * ease(0, 0.12, p) * (1 - ease(0.94, 1, p)) * talk;
        v.set(nose.x + 0.04 * sin(seed) * p + 0.014 * sin(p * 11 + seed), nose.y + top * p ** 1.15, nose.z + 0.06 * sat(p * 4) + 0.03 * cos(seed) * p);
        v.y = min(v.y, 1.81);
        const radius = hypot(v.x, v.z);
        if (radius > 0.57) { v.x *= 0.57 / radius; v.z *= 0.57 / radius; }
        bubbles.setMatrixAt(i, m.makeScale(r, r * (1 - 0.15 * sin(p * 20 + seed)), r).setPosition(v));
      }
      bubbles.instanceMatrix.needsUpdate = true;

      // The question: one amber bead, held up on the surface.
      pearl.visible = pearlGlow.visible = ask > 0.01;
      const lift = reduced ? 1 : ease(0.1, 0.7, at), br = 0.032 * ask * lift * (1 + 0.1 * gulp);
      v.set(nose.x, min(1.735, nose.y + 0.16 + 0.03 * gulp), nose.z + 0.05 + 0.04 * gulp);
      const extent = hypot(v.x, v.z);
      if (extent > 0.54) { v.x *= 0.54 / extent; v.z *= 0.54 / extent; }
      pearl.setMatrixAt(0, m.makeScale(br, br, br).setPosition(v));
      pearl.instanceMatrix.needsUpdate = true;
      pearlGlow.position.copy(v);
      const inset = min(1, 0.48 / max(0.001, extent));
      pearlGlow.position.x *= inset; pearlGlow.position.z *= inset;
      pearlGlow.material.opacity = ask * lift * (0.35 + 0.35 * gulp);

      // The leap.
      const burst = reduced ? 0.32 : sat((at - 0.235) / 1.26);
      drops.visible = yes > 0.01;
      crown.visible = drops.visible && burst > 0 && burst < 1;
      crown.position.set(centre.x * 0.1, min(1.54, pose.level), 0);
      crownLook.uniforms.burst.value = burst;
      for (let i = 0; i < DROPS; i++) {
        const seed = i * 2.399, late = 0.26 + 0.12 * (0.5 + 0.5 * sin(seed * 7));
        // The first throw is thrown hard. After it a few drops keep dancing.
        const c = reduced ? 0.42 : (at - late) / 1.25, once = c < 1;
        const p = once ? sat(c) : ((c - 1) * (0.62 + 0.19 * sin(seed))) % 1, small = once ? 1 : 0.55;
        const high = (0.5 + 0.38 * sin(seed * 3.3)) * small, r = (0.007 + 0.009 * (0.5 + 0.5 * sin(seed * 9))) * sin(PI * p) ** 0.5 * yes * mix(0.75, 1, small);
        const out = (0.12 + (0.2 + 0.14 * sin(seed * 5)) * p) * mix(1.2, 1, small);
        v.set(sin(seed) * out, pose.level + 4 * min(high, 1.8 - pose.level) * p * (1 - p), cos(seed) * out);
        drops.setMatrixAt(i, m.compose(v, q.identity(), size.set(r, r * (1 + 0.8 * abs(1 - 2 * p)), r)));
      }
      drops.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < 46; i++) {
        const seed = i * 2.399, y = ((i * 0.618 + t * 0.017 * (1 + 0.5 * sin(i))) % 1) * 1.62 + 0.06, r = 0.12 + 0.42 * ((i * 0.377) % 1);
        motePos[i * 3] = r * sin(seed + 0.1 * t); motePos[i * 3 + 1] = y; motePos[i * 3 + 2] = r * cos(seed + 0.1 * t);
      }
      moteShape.getAttribute('position').needsUpdate = true;
    },
  };
}
const step = (edge: number, x: number) => (x <= edge ? 1 : 0);
const snapped = (dt: number, t: number) => dt <= 0 || t < 0.02;
