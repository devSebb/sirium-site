import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  FrontSide,
  Group,
  LatheGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  Vector4,
  type IUniform,
  type MeshStandardMaterial,
  type Side,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate } from './kit';

/**
 * Aurelia: a jellyfish of light, made the way the building is made.
 *
 * The bell is fluted glass with a scalloped gilt hem. The four rings a moon jelly carries are
 * inlaid in its crown in gold, and they are how it attends: it tips its crown toward whatever
 * matters, so the clover opens to you like a flower turning to the sun. It has no face. It acts
 * with its stroke (a quick squeeze, a glide, a long slow opening), with the set of the bell, and
 * with four frilled arms, which are its hands.
 *
 * The bell is one function of (s, a): s runs from the crown to the hem, a runs round. The same
 * function lives here and in GLSL, so everything that hangs from the glass follows its pulse.
 * Arms and tentacles are chains of sprung directions. They never change length, each joint is
 * softer than the one above it, and moving through the air bends them back.
 */

const { PI, sin, cos, exp, abs, max, min } = Math;
const TAU = PI * 2;
const LOBES = 16;
const RADIUS = 0.222;
const ARMS = 4;
const ARM_JOINTS = 15;
const THREADS = 12;
const THREAD_JOINTS = 11;
const LEAF_S = 0.375;
const LEAF_R = 0.052;
/** Metres of glass per unit of s, near the leaves. */
const RUN = 0.345;
const ARM_TURN = PI / 16;

const smooth = (a: number, b: number, x: number) => {
  const t = min(1, max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── The bell ──────────────────────────────────────────────────────────────────────────────

const bellGLSL = /* glsl */ `
vec3 bell(float s, float a, float skin, vec3 sq, float op) {
  float c = mix(mix(sq.x, sq.y, s), mix(sq.y, sq.z, s), s);
  float q = s * 1.74;
  float lobe = pow(abs(cos(a * ${(LOBES / 2).toFixed(1)})), 0.8);
  float hem = smoothstep(0.76, 1.0, s);
  float ss = s * s;
  float r = ${RADIUS} * pow(sin(q), 0.94);
  r += 0.03 * hem * (1.0 - 1.7 * c) + (0.012 * hem + 0.009 * smoothstep(0.25, 0.9, s)) * lobe;
  r *= 1.0 - 0.37 * c * ss + 0.17 * op * ss;
  float y = 0.176 * cos(q) - 0.024 * hem * lobe;
  y += 0.034 * c * (1.0 - s) - 0.055 * c * ss + op * (0.05 * ss - 0.022 * (1.0 - s));
  float k = 1.0 - skin * (1.0 - ss * ss);
  return vec3(r * k * sin(a), y * k, r * k * cos(a));
}`;

const REST = [0, 0, 0];
/** The same surface on this side, for whatever is fastened to it. */
function bellPoint(s: number, a: number, sq: ArrayLike<number>, op: number, out: Vector3): Vector3 {
  const c = (sq[0] * (1 - s) + sq[1] * s) * (1 - s) + (sq[1] * (1 - s) + sq[2] * s) * s;
  const q = s * 1.74;
  const lobe = Math.pow(abs(cos((a * LOBES) / 2)), 0.8);
  const hem = smooth(0.76, 1, s);
  const ss = s * s;
  let r = RADIUS * Math.pow(sin(q), 0.94);
  r += 0.03 * hem * (1 - 1.7 * c) + (0.012 * hem + 0.009 * smooth(0.25, 0.9, s)) * lobe;
  r *= 1 - 0.37 * c * ss + 0.17 * op * ss;
  let y = 0.176 * cos(q) - 0.024 * hem * lobe;
  y += 0.034 * c * (1 - s) - 0.055 * c * ss + op * (0.05 * ss - 0.022 * (1 - s));
  return out.set(r * sin(a), y, r * cos(a));
}

function bellGrid(rows: number, columns: number): BufferGeometry {
  const at = new Float32Array((rows + 1) * (columns + 1) * 3);
  const index: number[] = [];
  let n = 0;
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= columns; j++) {
      // Close rows near the hem, where the flutes and scallops are.
      const s = 1 - Math.pow(1 - i / rows, 1.35);
      at[n++] = max(s, 0.0008);
      at[n++] = (j / columns) * TAU;
      at[n++] = 0;
      if (i < rows && j < columns) {
        const a = i * (columns + 1) + j;
        const b = a + columns + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(at, 3));
  g.setIndex(index);
  return g;
}

const glassVertex = /* glsl */ `
uniform vec3 squeeze;
uniform float open;
uniform float skin;
varying float vS;
varying float vA;
varying float vR;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vView;
${bellGLSL}
void main() {
  float s = position.x, a = position.y;
  vec3 p = bell(s, a, skin, squeeze, open);
  vec3 ds = bell(min(s + 0.004, 1.0), a, skin, squeeze, open) - bell(max(s - 0.004, 0.0), a, skin, squeeze, open);
  vec3 da = bell(s, a + 0.012, skin, squeeze, open) - bell(s, a - 0.012, skin, squeeze, open);
  vec3 n = normalize(cross(ds, da));
  vS = s; vA = a; vR = length(p.xz);
  vNormal = normalMatrix * n;
  vWorld = mat3(modelMatrix) * n;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const glassFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 accent;
uniform vec3 hot;
uniform vec3 deep;
uniform vec3 cool;
uniform float level;
uniform float night;
uniform float formed;
uniform float inner;    // 1 for the lining under the glass
uniform float face;     // 1 on the near side of the shell
uniform float lens;     // the light in the four leaves
uniform float wave;     // light leaving the crown along the canals: 0 to 1
uniform float waveLevel;
uniform vec3 chase;     // angle, strength, whole-hem level
uniform float time;
varying float vS;
varying float vA;
varying float vR;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vView;

float line(float d, float w) {
  float aa = max(fwidth(d), 1e-5);
  return (1.0 - smoothstep(w - aa * 0.5, w + aa, d)) * min(1.0, w * 2.4 / aa);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

void main() {
  float gleam = level * mix(0.4, 0.24, night);
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  float facing = abs(dot(n, v));
  float rim = pow(1.0 - facing, 2.3);
  float hem = smoothstep(0.7, 1.0, vS);

  // Glass: a cool shadowed crown that warms toward the hem, denser where you look along it.
  vec3 body = mix(cool * 0.45, mix(deep, tint, 0.21), smoothstep(0.12, 0.9, vS));
  body = mix(body, mix(deep * 1.5, accent, 0.42), 0.05 + 0.45 * hem);
  float dense = mix(0.43, 0.91, pow(1.0 - facing, 1.35)) * mix(1.0, 0.71, night);
  dense *= mix(0.62, 1.0, face);
  vec3 colour = body * dense * mix(1.0, 0.7, night) * mix(mix(0.6, 0.08, night), 1.0, min(level * 1.2, 1.0));
  float alpha = dense;

  if (inner > 0.5) {
    // The lining: rings of muscle, lit from the heart below.
    float bands = 0.5 + 0.5 * sin(vS * 92.0);
    float warm = exp(-vS * 2.6);
    colour = body * mix(0.2, 0.10, night) + tint * gleam * (0.02 + 0.13 * warm + 0.05 * bands * warm) + mix(cool, tint, vS) * rim * 0.2 * gleam;
    alpha = 0.3 * mix(1.0, 0.82, night) + 0.24 * rim;
  } else {
    // Canals: one down the middle of each lobe, which forks toward the hem.
    float cell = fract(vA * ${(LOBES / TAU).toFixed(6)} + 0.5) - 0.5;
    float wide = ${(TAU / LOBES).toFixed(6)} * vR;
    float fork = 0.27 * smoothstep(0.52, 0.9, vS);
    float canal = line(abs(abs(cell) - fork) * wide, 0.0009) * smoothstep(0.2, 0.3, vS);
    canal += 0.7 * line(abs(cell) * wide, 0.0008) * smoothstep(0.6, 0.72, vS);
    float front = vS - wave * 1.25;
    float run = exp(-front * front * mix(16.0, 90.0, step(0.0, front))) * waveLevel;
    colour += accent * canal * gleam * (0.2 + 1.3 * run) * mix(0.45, 1.0, face);
    alpha += canal * 0.3 * (1.0 - night);
    colour += accent * run * 0.1 * gleam * mix(0.4, 1.0, face);

    // The four leaves of a moon jelly. The gold is real geometry; this is the light set in it.
    float turn = mod(vA + ${(PI / 4).toFixed(6)}, ${(PI / 2).toFixed(6)}) - ${(PI / 4).toFixed(6)};
    vec2 q = vec2(turn * vR * 1.87, (vS - ${LEAF_S}) * ${RUN} * 0.72) / ${LEAF_R};
    float d = length(q);
    float petal = atan(q.x, q.y);
    float round = 1.0 - 0.22 * smoothstep(1.5, 2.7, abs(petal));
    float disc = 1.0 - smoothstep(0.84, 0.97, d / round);
    float frill = 1.0 - smoothstep(0.03, 0.13, abs(d - 0.58 - 0.07 * sin(petal * 9.0)));
    frill *= 1.0 - smoothstep(1.9, 2.5, abs(petal));
    float hold = exp(-dot(q - vec2(0.0, -0.1), q - vec2(0.0, -0.1)) * 2.4);
    float lit = disc * lens * mix(0.45, 1.0, face);
    colour += (mix(accent, hot, 0.3 * frill) * (0.08 + 0.4 * frill) + tint * hold * 0.08) * lit * level * mix(1.0, 0.5, night);
    alpha += disc * 0.2 * (1.0 - night);

    // Specks of light held in the crown. Close up they are a small sky.
    vec2 grid = vec2(vA * 15.0, vS * 26.0);
    vec2 id = floor(grid);
    float pick = hash(id);
    vec2 at = fract(grid) - 0.5 - 0.5 * (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5);
    at.x *= vR * 2.6 / 0.345;
    float speck = step(0.8, pick) * (1.0 - smoothstep(0.03, 0.13, length(at)));
    speck *= (0.55 + 0.45 * sin(time * 1.4 + pick * 90.0)) * (1.0 - disc) * smoothstep(0.1, 0.2, vS) * (1.0 - hem);
    colour += hot * speck * 0.6 * gleam * face;

    // Light gathered in the edge of the glass.
    colour += mix(accent, hot, 0.3 * rim) * rim * gleam * mix(0.42, 0.5, night) * mix(0.35, 1.0, face);
    colour += cool * pow(1.0 - facing, 1.2) * (1.0 - hem) * 0.42 * mix(0.5, 1.0, night) * min(0.35 + level, 1.0);
    // It chases round in the direction of a, brightest at its head.
    float tail = exp(-fract((chase.x - vA) / ${TAU.toFixed(6)}) * 5.0);
    float edge = exp(-(1.0 - vS) * 22.0);
    colour += mix(accent, hot, 0.2) * edge * gleam * (chase.z + chase.y * tail) * mix(0.35, 1.0, face);

    // Reflections: a tall window, a lower sill, and the warm light behind.
    if (face > 0.5) {
      vec3 w = normalize(vWorld);
      vec3 key = normalize(vec3(-0.5, 0.72, 0.52));
      vec3 side = normalize(cross(key, vec3(0.0, 1.0, 0.0)));
      vec3 up = cross(side, key);
      vec2 r = vec2(dot(w, side), dot(w, up));
      float towards = step(0.0, dot(w, key));
      float pane = smoothstep(0.17, 0.14, abs(r.x)) * smoothstep(0.24, 0.2, abs(r.y));
      pane *= 1.0 - 0.85 * smoothstep(0.016, 0.01, abs(r.x));
      colour += hot * pane * towards * mix(0.5, 0.12, night);
      alpha += pane * towards * 0.12 * (1.0 - night);
      float low = smoothstep(0.05, 0.0, abs(dot(w, normalize(vec3(0.75, 0.1, 0.62))) - 0.965));
      colour += tint * low * 0.22;
    }
  }
  float awake = smoothstep(0.02, 0.58, level);
  colour *= mix(0.36, 1.0, awake);
  alpha = clamp(alpha + 0.26 * (1.0 - awake), 0.0, 1.0);
  gl_FragColor = vec4(colour, alpha) * formed;
  #include <colorspace_fragment>
}`;

/** A gilt wire laid on the glass, along a path in bell coordinates. */
function inlay(steps: number, radius: number, path: (q: number) => [s: number, a: number]): BufferGeometry {
  const SIDES = 8;
  const position: number[] = [];
  const normal: number[] = [];
  const onBell: number[] = [];
  const index: number[] = [];
  const at = new Vector3();
  const next = new Vector3();
  const last = new Vector3();
  const out = new Vector3();
  const across = new Vector3();
  const e1 = new Vector3();
  const e2 = new Vector3();
  for (let i = 0; i <= steps; i++) {
    const q = i / steps;
    const [s, a] = path(q);
    bellPoint(s, a, REST, 0, at);
    bellPoint(...path((i + 0.5) / steps), REST, 0, next);
    bellPoint(...path((i - 0.5) / steps), REST, 0, last);
    next.sub(last).normalize();
    // Outward from the glass, squared to the wire.
    bellPoint(max(0.01, s - 0.02), a, REST, 0, e1);
    bellPoint(min(1, s + 0.02), a, REST, 0, e2);
    e2.sub(e1);
    e1.set(cos(a), 0, -sin(a));
    out.crossVectors(e2, e1).normalize();
    out.addScaledVector(next, -out.dot(next)).normalize();
    across.crossVectors(next, out);
    for (let j = 0; j <= SIDES; j++) {
      const b = (j / SIDES) * TAU;
      const nx = out.x * cos(b) + across.x * sin(b);
      const ny = out.y * cos(b) + across.y * sin(b);
      const nz = out.z * cos(b) + across.z * sin(b);
      position.push(at.x + nx * radius, at.y + ny * radius, at.z + nz * radius);
      normal.push(nx, ny, nz);
      onBell.push(s, a);
      if (i < steps && j < SIDES) {
        const k = i * (SIDES + 1) + j;
        index.push(k, k + SIDES + 1, k + 1, k + 1, k + SIDES + 1, k + SIDES + 2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('onBell', new BufferAttribute(new Float32Array(onBell), 2));
  g.setIndex(index);
  return g;
}

/** Let a standard finish ride on the pulsing glass. */
function rides(material: MeshStandardMaterial, shared: Record<string, IUniform>) {
  material.side = DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.squeeze = shared.squeeze;
    shader.uniforms.open = shared.open;
    shader.vertexShader =
      'attribute vec2 onBell;\nuniform vec3 squeeze;\nuniform float open;\n' +
      bellGLSL +
      '\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed += bell(onBell.x, onBell.y, 0.0, squeeze, open) - bell(onBell.x, onBell.y, 0.0, vec3(0.0), 0.0);`,
      );
  };
  return material;
}

// ── The heart ─────────────────────────────────────────────────────────────────────────────

const heartVertex = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
varying float vY;
varying float vLobe;
void main() {
  float a = atan(position.x, position.z);
  float lobe = abs(cos(a * 2.0));
  vec3 p = position;
  p.xz *= 0.74 + 0.36 * lobe;
  vLobe = lobe;
  vY = position.y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalMatrix * normal;
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const heartFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform float level;
uniform float night;
uniform float formed;
varying vec3 vNormal;
varying vec3 vView;
varying float vY;
varying float vLobe;
void main() {
  float facing = clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
  vec3 colour = mix(mix(deep, tint, 0.55), hot, pow(facing, 1.6) * (0.35 + 0.65 * vLobe));
  colour *= level * (0.5 + 0.7 * vLobe);
  colour *= mix(1.0, 0.72, night);
  gl_FragColor = vec4(colour, 0.85) * formed;
  #include <colorspace_fragment>
}`;

// ── The arms: four frilled sheets of light ────────────────────────────────────────────────

const armVertex = /* glsl */ `
#define N ${ARM_JOINTS}
uniform vec3 node[N];
uniform vec3 across[N];
uniform vec3 centre;
uniform float wide;
uniform float ruffle;
uniform float twist;
uniform float phase;
uniform float time;
varying float vU;
varying float vV;
varying vec3 vNormal;
varying vec3 vView;
varying float vFold;

vec3 spline(float x, out vec3 heading, out vec3 s) {
  float f = clamp(x, 0.0, 1.0) * float(N - 1);
  int i = int(min(floor(f), float(N - 2)));
  float t = f - float(i);
  vec3 b = node[i], c = node[i + 1];
  vec3 a = i > 0 ? node[i - 1] : 2.0 * b - c;
  vec3 d = i < N - 2 ? node[i + 2] : 2.0 * c - b;
  float t2 = t * t, t3 = t2 * t;
  heading = 0.5 * ((c - a) + 2.0 * (2.0 * a - 5.0 * b + 4.0 * c - d) * t + 3.0 * (3.0 * b - a - 3.0 * c + d) * t2);
  s = mix(across[i], across[i + 1], t);
  return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t2 + (3.0 * b - a - 3.0 * c + d) * t3);
}

vec3 sheet(float u, float v) {
  vec3 heading, s;
  vec3 p = spline(u, heading, s);
  vec3 t = normalize(heading);
  s = normalize(s - t * dot(s, t));
  vec3 b = cross(t, s);
  float turn = twist * u + phase;
  vec3 w = cos(turn) * s + sin(turn) * b;
  vec3 n = -sin(turn) * s + cos(turn) * b;
  float e = abs(v), side = v < 0.0 ? -1.0 : 1.0;
  float taper = smoothstep(-0.03, 0.2, u) * pow(max(1.0 - u, 0.0), 0.75) + 0.03;
  float width = wide * taper;
  // The hem is longer than the midrib, so it has to fold: deep ruffles, with a finer one on top.
  float run = u * 27.0 + side * 1.9 + phase * 3.0 - time * 0.9;
  float fold = sin(run) + 0.3 * e * sin(run * 2.17 + 1.1 + side);
  float deepness = e * sqrt(e) * ruffle * width * (1.0 + 0.5 * u);
  vFold = fold * e;
  p += w * v * width * (1.0 + 0.16 * cos(run * 0.5));
  p += n * (deepness * fold + 0.34 * width * e);
  p += t * deepness * 0.35 * cos(run);
  return p;
}

void main() {
  float u = position.x, v = position.y;
  vec3 p = sheet(u, v);
  vec3 du = sheet(min(u + 0.004, 1.0), v) - sheet(max(u - 0.004, 0.0), v);
  float side = v < 0.0 ? -1.0 : 1.0;
  float e = clamp(abs(v), 0.04, 0.97);
  vec3 dv = side * (sheet(u, side * (e + 0.03)) - sheet(u, side * (e - 0.03)));
  float f = vFold;
  p = sheet(u, v);
  vU = u; vV = v;
  vNormal = normalMatrix * normalize(cross(du, dv));
  vec4 mv = modelViewMatrix * vec4(p - centre, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const armFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 accent;
uniform vec3 hot;
uniform vec3 deep;
uniform vec3 cool;
uniform float level;
uniform float night;
uniform float formed;
uniform float pace;
uniform float flow;      // strength of the light running down
uniform vec2 band;       // a ring of light passing: place, strength
uniform vec3 bandTint;
uniform float tip;       // light held at the end
varying float vU;
varying float vV;
varying vec3 vNormal;
varying vec3 vView;
varying float vFold;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  float facing = abs(dot(n, v));
  float e = abs(vV);
  float aa = max(fwidth(vV), 1e-4);
  float hem = smoothstep(1.0 - 0.1 - aa, 1.0 - 0.03, e);
  float haze = exp(-(1.0 - e) * 6.5);
  float rib = exp(-e * e / 0.012);
  float veins = pow(0.5 + 0.5 * sin(vU * 150.0 - e * 9.0), 3.0) * smoothstep(0.08, 0.5, e) * (1.0 - e);

  // Light from above on one side of each fold, shadow in the other.
  float lit = 0.5 + 0.5 * dot(faceforward(n, -v, n), normalize(vec3(-0.35, 0.8, 0.45)));
  float turned = pow(1.0 - facing, 1.7);
  vec3 body = mix(mix(cool, deep * 1.5, 0.3 + 0.3 * vU), mix(deep * 1.6, tint, 0.72), 0.12 + 0.85 * lit * lit);
  body = mix(body, tint, max(hem, rib * 0.7) * 0.8);

  float behind = fract(pace - vU * 1.15);
  float packet = (exp(-behind * 6.0) + exp(-(1.0 - behind) * 30.0)) * flow;
  float near = vU - band.x;
  float ring = exp(-near * near * 150.0) * band.y;
  float ends = tip * smoothstep(0.62, 1.0, vU);

  float dense = (0.46 + 0.4 * turned + 0.13 * haze) * mix(1.0, 0.36, night);
  dense *= 1.0 - 0.28 * smoothstep(0.75, 1.0, vU);
  vec3 colour = body * dense * mix(0.8, 0.75, night) * mix(mix(0.55, 0.31, night), 1.0, min(level * 1.2, 1.0));
  float glowing = level * mix(0.72, 1.0, night) * (0.3 + 1.1 * packet + 0.8 * ends);
  colour += mix(accent, hot, 0.3 + 0.4 * packet) * (hem * 1.15 + rib * 0.6) * glowing;
  colour += tint * (haze * 0.26 + turned * 0.34 + veins * 0.12) * glowing;
  float washed = clamp(ring * (0.45 + 0.6 * hem + 0.5 * rib), 0.0, 1.0);
  colour *= mix(0.47, 1.0, smoothstep(0.02, 0.57, level));
  colour = mix(colour, bandTint * (0.55 + 0.5 * hem + 0.3 * rib) * mix(0.9, 0.75, night), washed);
  float alpha = clamp(dense + (hem * 0.6 + rib * 0.45 + washed * 0.8) * mix(1.0, 0.3, night), 0.0, 1.0);
  gl_FragColor = vec4(colour, alpha) * formed;
  #include <colorspace_fragment>
}`;

function sheetGeometry(along: number, over: number): BufferGeometry {
  const at = new Float32Array((along + 1) * (over + 1) * 3);
  const index: number[] = [];
  let n = 0;
  for (let i = 0; i <= along; i++)
    for (let j = 0; j <= over; j++) {
      const v = (j / over) * 2 - 1;
      at[n++] = i / along;
      at[n++] = Math.sign(v) * Math.pow(abs(v), 0.85);
      at[n++] = 0;
      if (i < along && j < over) {
        const a = i * (over + 1) + j;
        const b = a + over + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(at, 3));
  g.setIndex(index);
  return g;
}

// ── Tentacles, and the rings of light each stroke leaves behind ───────────────────────────

const threadVertex = /* glsl */ `
#define N ${THREAD_JOINTS}
uniform vec3 node[${THREADS * THREAD_JOINTS}];
uniform float width;
varying float vU;
varying float vV;
varying float vId;
vec3 at(int base, float x) {
  float f = clamp(x, 0.0, 1.0) * float(N - 1);
  int i = int(min(floor(f), float(N - 2)));
  float t = f - float(i);
  vec3 b = node[base + i], c = node[base + i + 1];
  vec3 a = i > 0 ? node[base + i - 1] : 2.0 * b - c;
  vec3 d = i < N - 2 ? node[base + i + 2] : 2.0 * c - b;
  return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t);
}
void main() {
  float u = position.x;
  int base = int(position.z + 0.5) * N;
  vec4 here = modelViewMatrix * vec4(at(base, u), 1.0);
  vec4 next = modelViewMatrix * vec4(at(base, u + 0.012), 1.0);
  vec4 last = modelViewMatrix * vec4(at(base, u - 0.012), 1.0);
  vec2 heading = normalize(next.xy - last.xy + vec2(1e-6, 0.0));
  here.xy += vec2(-heading.y, heading.x) * position.y * width * (1.0 - 0.55 * u);
  vU = u; vV = position.y; vId = position.z;
  gl_Position = projectionMatrix * here;
}`;

const threadFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform float level;
uniform float night;
uniform float formed;
uniform float pace;
uniform float flow;
uniform vec2 band;
uniform vec3 bandTint;
varying float vU;
varying float vV;
varying float vId;
void main() {
  float x2 = vV * vV;
  // Beads strung along a filament, closer together toward the end.
  float s = pow(vU, 0.8) * 13.0;
  float cell = fract(s) - 0.5;
  float girth = 1.0 - 0.55 * vU;
  float bead = 1.0 - smoothstep(0.0024, 0.0038, length(vec2(cell * 0.055, vV * 0.0125 * girth)));
  bead *= smoothstep(0.03, 0.1, vU);
  float wire = exp(-x2 / 0.009);
  float haze = exp(-x2 / 0.16);
  float behind = fract(pace - vU + vId * 0.381);
  float packet = (exp(-behind * 8.0) + exp(-(1.0 - behind) * 40.0)) * flow;
  float ring = exp(-pow((vU - band.x) * 9.0, 2.0)) * band.y;
  float fade = 1.0 - 0.75 * smoothstep(0.55, 1.0, vU);
  float light = level * fade * mix(0.8, 1.0, night) * (0.5 + 1.5 * packet);
  vec3 colour = mix(tint, hot, bead * 0.7) * (wire * 0.6 + bead * 0.95 + haze * 0.07) * light;
  float shade = exp(-x2 / 0.05);
  colour += deep * (shade * 0.5 - wire * 0.2) * (1.0 - night);
  colour += bandTint * ring * (wire + bead + haze * 0.3);
  float alpha = clamp(shade * 0.8 + bead * 0.9, 0.0, 1.0) * mix(0.95, 0.3, night) * fade;
  gl_FragColor = vec4(colour, alpha) * formed;
  #include <colorspace_fragment>
}`;

function threadGeometry(): BufferGeometry {
  const STEPS = 60;
  const at: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < THREADS; k++)
    for (let i = 0; i <= STEPS; i++) {
      const n = at.length / 3;
      at.push(i / STEPS, -1, k, i / STEPS, 1, k);
      if (i < STEPS) index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setIndex(index);
  return g;
}

const wakeVertex = /* glsl */ `
uniform float radius;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 p = position + vec3(normalize(position.xz), 0.0).xzy * (radius - 1.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalMatrix * normal;
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const wakeFragment = /* glsl */ `
uniform vec3 tint;
uniform float level;
uniform float night;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float f = clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
  float core = pow(f, 9.0);
  gl_FragColor = vec4(tint * (0.6 * core + 0.16 * f * f), core * 0.8 * (1.0 - night)) * level;
  #include <colorspace_fragment>
}`;

// ── The light it offers, and the light it drops on the floor ──────────────────────────────

const sparkVertex = /* glsl */ `
uniform float size;
varying vec2 vPoint;
void main() {
  vPoint = position.xy;
  vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  centre.xy += position.xy * size;
  gl_Position = projectionMatrix * centre;
}`;

const sparkFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform float level;
uniform float night;
varying vec2 vPoint;
float ray(float along, float across) {
  float t = max(0.0, 1.0 - abs(along));
  float w = 0.055 * (0.12 + t * t);
  return t * t * exp(-across * across / (w * w));
}
void main() {
  vec2 p = vPoint;
  float r = length(p);
  float star = ray(p.y, p.x) + ray(p.x * 1.35, p.y);
  float orb = 1.0 - smoothstep(0.13, 0.17, r);
  float halo = exp(-r * r * 9.0) * (1.0 - smoothstep(0.7, 1.0, r));
  float shade = mix(1.0, 0.72, smoothstep(0.06, 0.15, r));
  vec3 colour = mix(tint, hot, smoothstep(0.13, 0.03, r)) * orb * shade + tint * star * mix(0.9, 1.1, night) + tint * halo * mix(0.26, 0.4, night);
  float alpha = clamp(orb + star * 0.8, 0.0, 1.0) * mix(1.0, 0.45, night);
  gl_FragColor = vec4(colour, alpha) * level;
  #include <colorspace_fragment>
}`;

const floorVertex = /* glsl */ `
varying vec2 vPoint;
void main() {
  vPoint = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const floorFragment = /* glsl */ `
uniform vec3 tint;
uniform float level;
uniform float time;
uniform float gather;
varying vec2 vPoint;
void main() {
  // Light through ripples of glass: bright seams that drift, with the four leaves in the middle.
  vec2 p = vPoint * mix(15.0, 21.0, gather);
  vec2 q = p;
  float seams = 0.0;
  for (int i = 0; i < 3; i++) {
    float t = time * (0.5 + 0.13 * float(i)) + float(i) * 2.1;
    q = p + vec2(cos(t - q.x) + sin(t + q.y), sin(t - q.y) + cos(t + q.x));
    seams += 1.0 / length(vec2(p.x / (sin(q.x + t) * 26.0 + 1e-3), p.y / (cos(q.y + t) * 26.0 + 1e-3)));
  }
  seams = clamp(pow(seams / 62.0, 1.4), 0.0, 1.4);
  float r = length(vPoint) / 0.55;
  float a = atan(vPoint.y, vPoint.x);
  float leaf = exp(-pow((r - 0.42 - 0.1 * abs(cos(a * 2.0))) / 0.09, 2.0));
  float fade = pow(max(0.0, 1.0 - r), 1.4);
  gl_FragColor = vec4(tint * level * fade * (0.55 * exp(-r * r * 5.0) + 0.5 * seams + 0.35 * leaf), 1.0);
  #include <colorspace_fragment>
}`;

const stalkFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform float level;
uniform float night;
varying vec2 vPoint;
void main() {
  float w = 0.16 + 0.5 * pow(abs(vPoint.y * 0.5 - 0.5), 9.0) + 0.4 * pow(abs(vPoint.y * 0.5 + 0.5), 8.0);
  float x = vPoint.x / w;
  float core = exp(-x * x * 7.0);
  float haze = exp(-x * x * 1.6) * (1.0 - smoothstep(0.7, 1.0, abs(vPoint.x)));
  gl_FragColor = vec4(mix(tint, hot, core) * (core + 0.25 * haze), core * 0.6 * (1.0 - 0.6 * night)) * level;
  #include <colorspace_fragment>
}`;

const stalkVertex = /* glsl */ `
uniform float reach;
varying vec2 vPoint;
void main() {
  vPoint = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, (position.y * 0.5 + 0.5) * reach, 0.0, 1.0);
  mv.x += position.x * 0.03;
  gl_Position = projectionMatrix * mv;
}`;

// ── Chains ────────────────────────────────────────────────────────────────────────────────

/** Keep a gesture within arm's reach of the axis: it eases to a stop instead of passing. */
function rein(p: Vector3) {
  const r = Math.hypot(p.x, p.z);
  // Leave room for the pleated edge and the light above the offering.
  if (p.y > 1.63) p.y = 1.63 + 0.105 * (1 - exp(-(p.y - 1.63) / 0.105));
  if (r < 0.47) return;
  const k = (0.47 + 0.077 * (1 - exp(-(r - 0.47) / 0.077))) / r;
  p.x *= k;
  p.z *= k;
}

/** A hanging chain of fixed length. Each link is a direction on a spring, softer as it goes down. */
class Chain {
  readonly node: Vector3[];
  readonly across: Vector3[];
  /** Where each link wants to point. Write these, then call step. */
  readonly aim: Float32Array;
  private readonly heading: Float32Array;
  private readonly speed: Float32Array;
  private fresh = true;

  constructor(
    readonly joints: number,
    private readonly length: number,
    private readonly firm: number,
    private readonly loose: number,
    node?: Vector3[],
  ) {
    this.node = node ?? Array.from({ length: joints }, () => new Vector3());
    this.across = Array.from({ length: joints }, () => new Vector3(1, 0, 0));
    this.aim = new Float32Array(3 * joints);
    this.heading = new Float32Array(3 * joints);
    this.speed = new Float32Array(3 * joints);
  }

  step(anchor: Vector3, out: Vector3, grow: number, wx: number, wy: number, wz: number, dt: number) {
    const { node, across, aim, heading, speed, joints } = this;
    const link = (this.length * grow) / (joints - 1);
    const snap = dt <= 0 || this.fresh;
    this.fresh = false;
    const h = min(dt, 0.05) / 3;
    node[0].copy(anchor);
    let sx = out.x;
    let sy = out.y;
    let sz = out.z;
    for (let i = 0; i < joints - 1; i++) {
      const u = i / (joints - 2);
      const k = 3 * i;
      let ax = aim[k] + wx * (0.15 + u);
      let ay = aim[k + 1] + wy * (0.15 + u);
      let az = aim[k + 2] + wz * (0.15 + u);
      const al = Math.hypot(ax, ay, az) || 1;
      ax /= al;
      ay /= al;
      az /= al;
      if (snap) {
        heading[k] = ax;
        heading[k + 1] = ay;
        heading[k + 2] = az;
        speed[k] = speed[k + 1] = speed[k + 2] = 0;
      } else {
        const stiff = this.firm + (this.loose - this.firm) * u;
        // A little under critical, so the ends whip through and settle.
        const damp = 1.15 * Math.sqrt(stiff);
        for (let n = 0; n < 3; n++) {
          speed[k] += (stiff * (ax - heading[k]) - damp * speed[k]) * h;
          speed[k + 1] += (stiff * (ay - heading[k + 1]) - damp * speed[k + 1]) * h;
          speed[k + 2] += (stiff * (az - heading[k + 2]) - damp * speed[k + 2]) * h;
          heading[k] += speed[k] * h;
          heading[k + 1] += speed[k + 1] * h;
          heading[k + 2] += speed[k + 2] * h;
        }
      }
      const l = Math.hypot(heading[k], heading[k + 1], heading[k + 2]) || 1;
      const x = heading[k] / l;
      const y = heading[k + 1] / l;
      const z = heading[k + 2] / l;
      const here = node[i];
      node[i + 1].set(here.x + x * link, here.y + y * link, here.z + z * link);
      rein(node[i + 1]);
      // Carry the sheet's own sideways down the chain without letting it spin.
      const d = sx * x + sy * y + sz * z;
      sx -= x * d;
      sy -= y * d;
      sz -= z * d;
      const s = Math.hypot(sx, sy, sz) || 1;
      sx /= s;
      sy /= s;
      sz /= s;
      across[i].set(sx, sy, sz);
    }
    across[joints - 1].set(sx, sy, sz);
  }
}

/** One stroke of a real medusa: squeeze in a sixth of the time it takes to open again. */
function stroke(phase: number): number {
  const p = phase - Math.floor(phase);
  return p < 0.17 ? smooth(0, 0.17, p) : 1 - smooth(0.24, 0.86, p);
}
/** The height it gains from that stroke, then gives back as it glides. */
function loft(phase: number): number {
  const p = phase - Math.floor(phase);
  return p < 0.36 ? smooth(0.04, 0.36, p) : 1 - smooth(0.36, 1.03, p) * 0.985;
}

export function aurelia(): Candidate {
  const root = new Group();
  const crown = new Group();
  root.add(crown);

  const gold = new Color(TONE.light);
  const mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);
  const tint = gold.clone();
  const bandTint = gold.clone();
  /** The hem, the canals and the leaves: mint when you approve, its own gold otherwise. */
  const accent = gold.clone();

  /** Uniforms every part of it reads. */
  const shared = {
    squeeze: { value: [0, 0, 0] },
    open: { value: 0 },
    tint: { value: tint },
    accent: { value: accent },
    hot: { value: new Color(TONE.lightHot) },
    deep: { value: new Color(TONE.bronze) },
    cool: { value: new Color(TONE.violet) },
    level: { value: 1 },
    night: { value: 0 },
    formed: { value: 1 },
    time: { value: 0 },
    lens: { value: 1 },
    wave: { value: 0 },
    waveLevel: { value: 1 },
    chase: { value: new Vector3() },
    pace: { value: 0 },
    flow: { value: 1 },
    band: { value: new Vector2(-1, 0) },
    bandTint: { value: bandTint },
  };
  const veil = (vertexShader: string, fragmentShader: string, own: Record<string, IUniform>, side: Side = FrontSide) =>
    new ShaderMaterial({
      uniforms: { ...shared, ...own },
      vertexShader,
      fragmentShader,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side,
    });
  const add = (parent: Group, geometry: BufferGeometry, material: ShaderMaterial, order: number) => {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };

  // The glass: far wall, lining, then the near wall over everything inside.
  const grid = bellGrid(44, LOBES * 16);
  const lining = bellGrid(30, LOBES * 6);
  const glass = (skin: number, inner: number, face: number, side: Side) =>
    veil(glassVertex, glassFragment, { skin: { value: skin }, inner: { value: inner }, face: { value: face } }, side);
  add(crown, grid, glass(0, 0, 0, BackSide), 1);
  add(crown, lining, glass(0.2, 1, 0, BackSide), 2);
  add(crown, lining, glass(0.2, 1, 1, FrontSide), 5);
  add(crown, grid, glass(0, 0, 1, FrontSide), 6);

  // The gold: the hem, the clover, and a small star where its leaves meet.
  // Each leaf is a horseshoe that opens to the crown, its ends rolled in like a scroll.
  const leaf =
    (k: number) =>
    (q: number): [number, number] => {
      const b = (q * 2 - 1) * 3.3;
      const curl = smooth(1.9, 3.3, abs(b));
      const rho = LEAF_R * (1 - 0.6 * curl);
      const x = rho * sin(b) + Math.sign(b) * LEAF_R * 0.3 * curl;
      const down = rho * cos(b) - LEAF_R * 0.34 * curl;
      const s = LEAF_S + down / RUN / 0.72;
      return [s, (k * PI) / 2 + x / 1.87 / (RADIUS * Math.pow(sin(LEAF_S * 1.74), 0.94))];
    };
  const wires = [inlay(LOBES * 16, 0.0048, (q) => [1, q * TAU])];
  for (let k = 0; k < 4; k++) wires.push(inlay(110, 0.0034, leaf(k)));
  wires.push(inlay(96, 0.0024, (q) => [0.075 + 0.075 * Math.pow(abs(sin(q * TAU * 2)), 4), q * TAU]));
  const gilt = rides(finish(TONE.gilt, 0.24, 0.82, TONE.brass, 0), shared);
  const wire = new Mesh(mergeGeometries(wires), gilt);
  wire.frustumCulled = false;
  crown.add(wire);

  // A bead of light in every notch of the hem.
  const beads: BufferGeometry[] = [];
  for (let i = 0; i < LOBES; i++) {
    const a = ((i + 0.5) / LOBES) * TAU;
    const at = bellPoint(1, a, REST, 0, new Vector3());
    const g = new SphereGeometry(0.0072, 14, 10).translate(at.x, at.y, at.z);
    g.setAttribute('onBell', new BufferAttribute(new Float32Array(g.attributes.position.count * 2).map((_, n) => (n % 2 ? a : 1)), 2));
    beads.push(g);
  }
  const pearl = rides(finish(TONE.lightHot, 0.3, 0, TONE.light), shared);
  const pearls = new Mesh(mergeGeometries(beads), pearl);
  pearls.frustumCulled = false;
  crown.add(pearls);

  // The heart: a four-lobed lantern that hangs from the roof of the bell. The arms grow from it.
  const lantern = new LatheGeometry(
    [
      [0.0, -0.066],
      [0.017, -0.06],
      [0.03, -0.044],
      [0.033, -0.026],
      [0.043, -0.006],
      [0.058, 0.018],
      [0.062, 0.04],
      [0.052, 0.062],
      [0.03, 0.08],
      [0.014, 0.098],
      [0.0, 0.112],
    ].map((p) => new Vector2(p[0], p[1])),
    64,
  );
  const heartLevel = { value: 1 };
  const heart = add(crown, lantern, veil(heartVertex, heartFragment, { level: heartLevel }), 3);
  const halo = glow(TONE.light, 0.5, 0.4);
  halo.position.y = 0.03;
  halo.renderOrder = 4;
  const bloom = glow(TONE.light, 1.1, 0.2);
  bloom.renderOrder = 0;
  crown.add(halo, bloom);

  // Arms. Each mesh sits at the middle of its own arm, so they sort against one another.
  const sheet = sheetGeometry(170, 14);
  const LENGTHS = [0.8, 0.72, 0.76, 0.69];
  const arms = LENGTHS.map((length, k) => {
    const chain = new Chain(ARM_JOINTS, length, k === 0 ? 210 : 142, k === 0 ? 85 : 46);
    const own = {
      node: { value: chain.node },
      across: { value: chain.across },
      centre: { value: new Vector3() },
      wide: { value: 0.046 },
      ruffle: { value: 0.4 },
      twist: { value: 5 },
      phase: { value: k * 1.9 },
      tip: { value: 0 },
    };
    const mesh = add(root, sheet, veil(armVertex, armFragment, own, DoubleSide), 4);
    return { chain, own, mesh, angle: ARM_TURN + (k * PI) / 2, anchor: new Vector3(), out: new Vector3() };
  });

  // Tentacles: twelve threads from the notches, three to a quarter, in one draw.
  const strands: Vector3[] = Array.from({ length: THREADS * THREAD_JOINTS }, () => new Vector3());
  const threads = Array.from({ length: THREADS }, (_, i) => {
    const notch = Math.floor((i * LOBES) / THREADS) + 0.5;
    const length = 0.636 + 0.19 * abs(sin(i * 2.4 + 0.6));
    return {
      chain: new Chain(THREAD_JOINTS, length, 80, 15, strands.slice(i * THREAD_JOINTS, (i + 1) * THREAD_JOINTS)),
      angle: (notch / LOBES) * TAU,
      anchor: new Vector3(),
      out: new Vector3(1, 0, 0),
    };
  });
  add(root, threadGeometry(), veil(threadVertex, threadFragment, { node: { value: strands }, width: { value: 0.0125 } }, DoubleSide), 3);

  // The ring each stroke sheds, as a real one sheds a ring of water.
  const hoop = new TorusGeometry(1, 0.011, 12, 128).rotateX(PI / 2);
  const wakes = [0, 1].map(() => {
    const own = { radius: { value: 0.2 }, level: { value: 0 }, tint: { value: gold.clone() } };
    return { own, mesh: add(root, hoop, veil(wakeVertex, wakeFragment, own), 3) };
  });

  // The light it holds out to you.
  const offer = { size: { value: 0.12 }, level: { value: 0 }, tint: { value: amber.clone() } };
  const spark = add(root, new PlaneGeometry(2, 2), veil(sparkVertex, sparkFragment, offer), 7);

  // How it arrives: a polyp, a bud of light on a stalk.
  const stem = { reach: { value: 1.2 }, level: { value: 0 } };
  const stalk = add(root, new PlaneGeometry(2, 2, 1, 24), veil(stalkVertex, stalkFragment, stem), 1);

  const poolLevel = { value: 0 };
  const gather = { value: 0 };
  const pool = new Mesh(
    new PlaneGeometry(1.1, 1.1),
    new ShaderMaterial({
      uniforms: { ...shared, level: poolLevel, gather },
      vertexShader: floorVertex,
      fragmentShader: floorFragment,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  pool.rotation.x = -PI / 2;
  pool.position.y = 0.012;
  root.add(pool);

  const yaw = new Follow(0, 0.16);
  const nod = new Spring(0.1, 46, 8.5);
  const roll = new Spring(0, 40, 7.5);
  const rise = new Spring(1.33, 60, 11);
  const ahead = new Spring(0, 34, 9);
  const flare = new Spring(0, 70, 8);
  const grip = new Spring(0, 150, 15);
  const held = new Spring(0, 60, 9);
  const reach = new Spring(0, 189, 18);
  const turned = new Euler(0, 0, 0, 'YXZ');
  const at = new Vector3();
  const before = new Vector4(0, 1.33, 0, 0);
  const drift = new Vector3();
  let phase = 0.1;
  let pace = 0;
  let spin = 0;
  let since = 9, asking = 0;

  return {
    root,
    update(frame) {
      const { weight: w, night } = frame;
      const still = frame.reduced;
      const dt = still ? 0 : frame.dt;
      const t = still ? 2.2 : frame.time;
      const hear = w.listening;
      const think = w.thinking;
      const speak = w.speaking;
      const ask = w['needs-you'];
      const yes = w.approved;
      const off = w.unbound;
      const awake = 1 - off;
      const beat = still ? 0 : frame.beat;
      const voice = still ? 0.45 * speak : frame.voice;
      since = frame.mood === 'approved' ? since + dt : 0;
      if (still && frame.mood === 'approved') since = 0.9;
      asking = frame.mood === 'needs-you' ? (still ? 2 : asking + dt) : 0;
      const gatherIn = ask * exp(-(((asking - 0.11) / 0.078) ** 2));

      // Arriving: a bud on a stalk until about a third, then the bell opens and the arms unroll.
      const here = min(1, max(0, frame.presence));
      const bud = smooth(0, 0.28, here);
      const bloomed = smooth(0.26, 0.86, here);
      const grown = smooth(0.34, 1, here);
      root.visible = here > 0.002;
      shared.formed.value = bud;

      // The stroke. Quick and strong for joy, barely there while it listens.
      const rate = 0.25 * w.idle + 0.1 * hear + 0.24 * think + 0.36 * speak + 0.42 * ask + 0.62 * yes + 0.025 * off;
      phase += dt * rate;
      const depth = 0.72 * w.idle + 0.06 * hear + 0.3 * think + 0.3 * speak + 0.12 * ask + 0.8 * yes + 0.1 * off;
      const doubled = (t * 0.62) % 1;
      const knock = exp(-((doubled - 0.12) ** 2) / 0.0022) + 0.85 * exp(-((doubled - 0.33) ** 2) / 0.0026);
      const own = still ? 0 : ask * knock;
      const tuckIn = yes * exp(-(((since - 0.105) / 0.094) ** 2));
      const urge = ask - 0.58 * gatherIn + 0.21 * ask * exp(-(((asking - 0.32) / 0.11) ** 2));
      const hug = grip.to(0.42 * off + 0.2 * think + 0.42 * voice + 0.42 * own + 0.51 * gatherIn + 0.54 * tuckIn + beat * (0.21 * ask + 0.19 * think), dt);
      const shut = (1 - bloomed) * 1.15;
      const lag = 0.045;
      const q = shared.squeeze.value;
      const p = still ? 0.95 : phase;
      q[0] = depth * stroke(p) + hug * 0.8 + shut;
      q[1] = depth * stroke(p - lag) + hug * 0.95 + shut;
      q[2] = depth * stroke(p - 2 * lag) + hug + shut * 0.85;
      const splay = flare.to(
        1.22 * hear + 0.16 * speak + 0.14 * ask + 0.4 * yes - 0.1 * think - 0.3 * off + 0.12 * w.idle,
        dt,
      );
      shared.open.value = splay * bloomed;

      // Where it floats, and how it holds its head.
      const lift = still ? 0.4 : loft(p) - 0.45;
      const y = rise.to(
        1.33 + depth * 0.075 * lift + 0.02 * hear + 0.01 * think + 0.05 * yes - 0.115 * off + 0.022 * voice + 0.02 * own +
          0.07 * beat * yes - 0.045 * gatherIn - 0.088 * exp(-((since - 0.08) ** 2) / 0.004) * yes,
        dt,
      );
      const z = ahead.to(0.05 * hear + 0.06 * ask + 0.03 * speak - 0.05 * think, dt);
      const face = yaw.to(frame.look.yaw * 0.9 * awake, dt);
      const tip =
        0.24 + 0.4 * hear - 0.1 * think + 0.06 * speak + 0.2 * ask - 0.2 * yes + 0.24 * off + 0.75 * frame.look.pitch * awake;
      const sway = still ? 0 : awake * (1 - 0.85 * hear);
      turned.set(
        nod.to(tip + 0.03 * sway * sin(0.7 * t) + 0.22 * Math.tanh(frame.travel.z) - 0.05 * voice, dt),
        face + 0.1 * sway * sin(0.31 * t),
        roll.to(
          -0.34 * Math.tanh(frame.travel.x * 1.2) + 0.035 * sway * sin(0.53 * t + 1) - 0.13 * ask + 0.09 * hear + 0.24 * off +
            0.07 * speak * sin(2.1 * t),
          dt,
        ),
      );
      crown.rotation.copy(turned);
      crown.position.set(0.012 * sway * sin(0.43 * t), y - 0.06 * (1 - grown), z);
      crown.scale.setScalar((0.2 + 0.8 * smooth(0.05, 0.95, here)) * (1 + 0.035 * beat));
      crown.updateMatrix();

      // The air it feels: its own motion through the hall, and its own rise and fall.
      if (dt > 0) {
        drift.set((crown.position.x - before.x) / dt, (crown.position.y - before.y) / dt, (crown.position.z - before.z) / dt);
      } else drift.set(0, 0, 0);
      before.set(crown.position.x, crown.position.y, crown.position.z, 0);
      const wx = -1.15 * (frame.travel.x + drift.x);
      const wy = -0.55 * (frame.travel.y + max(-0.5, min(0.5, drift.y)));
      const wz = -1.15 * (frame.travel.z + drift.z);

      const extend = reach.to(urge, dt);
      const calm = 1 - 0.8 * hear;
      const wiggle = still ? 0.6 : calm;
      spin += dt * (0.4 + 1.3 * think);

      for (let k = 0; k < ARMS; k++) {
        const arm = arms[k];
        const { chain, own: u } = arm;
        const a = arm.angle + face;
        arm.out.set(cos(a), 0, -sin(a));
        arm.anchor.set(0.03 * sin(arm.angle), -0.035, 0.03 * cos(arm.angle)).applyMatrix4(crown.matrix);
        const ox = sin(a);
        const oz = cos(a);
        const leads = k === 0 ? min(1, max(0, extend)) : 0;
        const hx = sin(face + 1.08);
        const hz = cos(face + 1.08);
        const aim = chain.aim;
        for (let i = 0; i < ARM_JOINTS - 1; i++) {
          const s = i / (ARM_JOINTS - 2);
          // Hanging: out from the heart, in again, then away in a long slow S.
          let out =
            w.idle * (0.5 * cos(3.9 * s - 0.1) + 0.1 + 0.3 * s * s) +
            hear * (0.95 * cos(2.5 * s) + 0.12) +
            speak * (0.85 * cos(2.9 * s) + 0.32 + 0.3 * voice) +
            ask * (0.54 * cos(6.4 * s + 0.32 * k - 0.94) + 0.21) +
            off * (0.1 - 0.16 * s);
          let down = -1;
          let round = 0;
          // Gathered: each one winds round the same axis.
          const wind = a + s * 13.5 + (still ? 0.6 : spin);
          const wound = think * 0.66;
          // Joy: all four thrown out and up.
          const fling = 0.95 + 2.5 * s - 1.65 * tuckIn + (still ? 0 : 0.26 * s * sin(3.6 * t + k * PI));
          out += yes * 1.35 * sin(fling);
          down = down * (1 - yes) - yes * 1.35 * cos(fling);
          const slow = sin(5.2 * s - 1.25 * t + k * 1.7) * (0.08 + 0.34 * s) * (w.idle + 0.4 * ask + 0.25 * think * (1 - s) + 0.5 * yes);
          const talk = sin(9.5 * s - 7.2 * t + k * 1.6) * (0.12 + 0.5 * s) * speak * (0.4 + 1.3 * voice);
          round = (slow + talk) * wiggle;
          out += 0.6 * (slow + talk) * wiggle * cos(k * 2.1 + 1);
          let x = ox * out + oz * round + cos(wind) * wound;
          let yy = down;
          let zz = oz * out - ox * round - sin(wind) * wound;
          // Talking with its hands: the two at its sides open outward and beat with the words.
          const talks = k % 2 ? speak * (1 - extend) : 0;
          if (talks > 0.001) {
            const lift = k === 1 ? 0.5 + 0.5 * sin(2.1 * t) : 0.5 - 0.5 * sin(2.1 * t);
            const b = 1.0 + (0.75 + 0.7 * lift) * smooth(0.1, 0.7, s) - 0.5 * smooth(0.7, 1, s) + talk * 1.6 + 0.35 * voice * s;
            x += (ox * sin(b) + oz * talk * 0.7 - x) * talks;
            yy += (-cos(b) - yy) * talks;
            zz += (oz * sin(b) - ox * talk * 0.7 - zz) * talks;
          }
          if (leads > 0) {
            // The offer: out under the hem, up beside the bell, then level, like a palm under a tray.
            const b = 1.15 + 1.65 * smooth(0.18, 0.42, s) - 1.3 * smooth(0.56, 0.76, s) + 1.7 * smooth(0.84, 1, s) + 0.06 * sin(1.9 * t) * (still ? 0 : 1);
            x += (hx * sin(b) - x) * leads;
            yy += (-cos(b) - yy) * leads;
            zz += (hz * sin(b) - zz) * leads;
          } else {
            // Different lengths and delayed curls keep the resting veils apart.
            const curl = extend * (0.2 * sin(6.2 * s + k * 1.8 - 0.65 * t) - 0.1);
            x += hx * curl;
            zz += hz * curl;
          }
          aim[3 * i] = x;
          aim[3 * i + 1] = yy;
          aim[3 * i + 2] = zz;
        }
        const firm = leads > 0.05 ? 0.25 : 1;
        const short = 1 - 0.23 * off - 0.17 * leads - 0.14 * yes - 0.04 * max(0, extend - 1) * leads
          - (k % 2 ? 0.075 * ask + 0.16 * speak : 0);
        chain.step(arm.anchor, arm.out, max(0.02, grown * short), wx * firm, wy * firm, wz * firm, dt);
        const middle = chain.node[ARM_JOINTS >> 1];
        arm.mesh.position.copy(middle);
        u.centre.value.copy(middle);
        u.wide.value = (0.074 - 0.026 * think + 0.006 * hear + 0.008 * voice + 0.006 * yes - 0.012 * off - 0.006 * leads - 0.009 * ask) * (0.3 + 0.7 * grown);
        u.ruffle.value = 0.5 + 0.22 * voice + 0.12 * yes - 0.1 * think - 0.16 * off;
        u.twist.value = 3.6 - 1.2 * think - 1.6 * leads;
        u.tip.value = leads * 1.2;
      }

      const net = hear;
      for (let k = 0; k < THREADS; k++) {
        const thread = threads[k];
        const a = thread.angle + face;
        const ox = sin(a);
        const oz = cos(a);
        bellPoint(1, thread.angle, q, shared.open.value, thread.anchor).applyMatrix4(crown.matrix);
        const aim = thread.chain.aim;
        for (let i = 0; i < THREAD_JOINTS - 1; i++) {
          const s = i / (THREAD_JOINTS - 2);
          const slow = sin(4.4 * s - 1.1 * t + k * 2.3) * (0.06 + 0.3 * s) * (awake - 0.85 * hear - 0.5 * think);
          const talk = sin(8 * s - 7.2 * t + k * 0.9) * 0.34 * s * speak * (0.3 + voice);
          const out =
            0.36 * cos(3.1 * s) * (w.idle + ask + 0.8 * speak) +
            net * (1.35 * Math.pow(1 - s, 1.8) - 0.03) -
            think * (0.3 - 0.16 * s) +
            yes * (0.78 - 0.42 * s) -
            0.12 * off +
            talk * 0.7;
          const round = (slow + talk) * (still ? 0.6 : 1) + 0.42 * think * (1 - 0.4 * s);
          aim[3 * i] = ox * out + oz * round;
          aim[3 * i + 1] = -1 + 0.55 * net * (1 - s) + yes * (0.1 + 0.3 * s);
          aim[3 * i + 2] = oz * out - ox * round;
        }
        thread.chain.step(thread.anchor, thread.out, max(0.01, grown * (1 - 0.27 * off - 0.06 * ask)), wx, wy, wz, dt);
      }

      // Light.
      tint.copy(gold).lerp(amber, 0.6 * ask).lerp(mint, 0.55 * yes);
      accent.copy(tint).lerp(mint, 0.9 * yes);
      const energy = (0.066 + 0.934 * awake) * (1 + 0.22 * voice + 0.22 * beat + 0.22 * own) * (1 - 0.45 * yes * night);
      shared.level.value = energy;
      shared.night.value = night;
      shared.time.value = t;
      shared.lens.value = held.to((0.72 * w.idle + 1.1 * hear + 0.5 * think + 0.75 * speak + 0.9 * ask + 0.7 * yes + 0.1 * off), dt) + 0.35 * voice + 0.25 * own;
      const cycle = p - Math.floor(p);
      shared.wave.value = speak > 0.4 ? (t * 1.5) % 1 : cycle * 1.4;
      shared.waveLevel.value = (w.idle * 0.9 + 0.3 * think + speak * (0.25 + 1.1 * voice) + 0.5 * ask + yes) * (still ? 0.4 : 1);
      shared.chase.value.set((t * 4.4) % TAU, 4.2 * think, 0.2 + 0.4 * hear + 0.45 * voice + 0.95 * own + 1.0 * yes + 0.25 * ask);
      pace += dt * (0.3 + 0.25 * think + 0.75 * speak + 0.3 * yes);
      shared.pace.value = still ? 0.5 : pace;
      shared.flow.value = 0.5 * w.idle + 0.18 * hear + 0.55 * think + (0.3 + 1.2 * voice) * speak + 0.35 * ask + 0.4 * yes;

      // Joy leaves the bell as a ring of mint and runs down every arm.
      const fall = yes * (since < 0.25 ? 0 : 1);
      const down = still ? 0.45 : ((since - 0.25) * 0.85) % 1.25;
      shared.band.value.set(down, fall * 1.5 * (1 - 0.6 * down));
      bandTint.copy(mint);

      heartLevel.value = energy * (0.95 - 0.34 * night + 0.5 * voice + 0.3 * own + 0.35 * think * (still ? 0 : 0.5 + 0.5 * sin(5 * t)));
      heart.scale.setScalar(1 + 0.1 * voice + 0.12 * q[0] * bloomed);
      halo.material.color.copy(tint);
      halo.material.opacity = (0.14 - 0.046 * night) * energy * bud;
      halo.scale.setScalar(0.42 + 0.12 * voice + 0.3 * (1 - bloomed));
      bloom.material.color.copy(tint);
      bloom.material.opacity = (0.07 + 0.044 * night) * energy * bud;
      gilt.emissiveIntensity = (0.05 + 0.52 * night) * energy;
      gilt.color.set(TONE.gilt).multiplyScalar(0.34 + 0.66 * awake);
      pearl.emissive.copy(accent);
      pearl.emissiveIntensity = energy * (0.75 - 0.13 * night + 0.8 * own + 0.5 * voice);
      pearl.color.copy(accent).multiplyScalar(0.18 + 0.82 * awake);

      for (let k = 0; k < 2; k++) {
        const wake = wakes[k];
        const mine = k === 0 ? (cycle - 0.14) / 0.72 : yes > 0.05 ? down / 1.25 : (doubled - 0.12) / 0.6;
        const age = min(1, max(0, mine));
        const on = mine > 0 && mine < 1 ? sin(PI * Math.pow(age, 0.55)) : 0;
        const strength = k === 0 ? 0.5 * w.idle + 0.25 * speak : 0.9 * yes + 0.75 * ask;
        wake.own.level.value = still ? 0 : on * strength * grown;
        wake.own.radius.value = 0.17 + 0.13 * age;
        wake.own.tint.value.copy(k === 1 && yes > 0.05 ? mint : tint);
        wake.mesh.position.set(crown.position.x, y - 0.06 - 0.5 * age, z);
        wake.mesh.visible = wake.own.level.value > 0.003;
      }

      // The light sits in the curl of the arm it holds out.
      const hand = arms[0].chain.node;
      at.copy(hand[ARM_JOINTS - 4]).add(hand[ARM_JOINTS - 2]).multiplyScalar(0.5);
      spark.position.copy(at);
      spark.position.y += 0.062 + 0.012 * own;
      offer.level.value = extend > 0.02 ? min(1, extend) * grown : 0;
      offer.size.value = 0.13 * (0.5 + 0.5 * min(1.2, extend)) * (1 + 0.45 * own);
      spark.visible = offer.level.value > 0.01;

      stem.level.value = bud * (1 - smooth(0.45, 0.72, here));
      stem.reach.value = crown.position.y - 0.02;
      stalk.position.set(crown.position.x, 0, crown.position.z);
      stalk.visible = stem.level.value > 0.003;

      poolLevel.value = (0.16 + 0.62 * night) * energy * bud * (1 + 0.3 * q[2]);
      gather.value = min(1, q[2]);
      pool.position.x = crown.position.x;
    },
  };
}
