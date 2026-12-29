import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  FrontSide,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type IUniform,
  type Side,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, glowTexture, type Candidate, type Mood } from './kit';

/**
 * Gemini: Sirius is two stars, so the Steward is two characters.
 *
 * The big one is a sun in a gilt bezel with a mane of crystal rays hinged round its rim. It is
 * calm, warm and a little grand, and the mane is how it feels: cupped forward to hear you, wide
 * when it speaks, folded back when it rests. The small one is a six-pointed crystal, pale and
 * quick, that cannot keep still. A strand of light always runs from one to the other.
 *
 * Each carries two sparks behind a smoked lens. The rest is said with distance, height,
 * timing and who is looking at whom. Every state is a small
 * piece of choreography written as a function of time. A change of state carries the old position
 * and speed over as an offset on a loose spring, so each move winds up, overshoots and settles.
 */

const { PI, sin, cos, exp, abs, max, min } = Math;
const TAU = PI * 2;
const HEART = 1.25;
const BODY = 0.1;
const HINGE = 0.103;
const TRAIL = 56;

const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ── Crystal: the rays of both stars ───────────────────────────────────────────────────────

const crystalVertex = /* glsl */ `
attribute vec4 ray;      // angle, order, length, and 1 or -1 for a point along the axis
uniform float hinge;     // how far from the centre each one is rooted
uniform float fan;       // 0 in the plane of the disc, below 0 folded back, above 0 cupped forward
uniform float reach;
uniform float girth;
uniform float ripple;
uniform float time;
uniform float limbs[8];
uniform vec3 stream;     // the air, in its own frame
varying vec3 vWorld;
varying float vAlong;
varying float vRidge;
void main() {
  float a = ray.x;
  int id = int(ray.y + 0.5);
  float own = id < 8 && hinge < 0.01 ? limbs[id] : 1.0;
  vec3 radial = vec3(sin(a), cos(a), 0.0);
  vec3 along = vec3(0.0, 0.0, 1.0);
  float h = fan + ripple * sin(a * 2.0 - time * 3.2) + 0.05 * sin(time * 1.3 + ray.y * 2.4) * step(0.01, hinge);
  vec3 dir = ray.w == 0.0 ? radial * cos(h) + along * sin(h) : along * ray.w;
  vec3 across = ray.w == 0.0 ? vec3(cos(a), -sin(a), 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 thick = cross(dir, across);
  float len = reach * ray.z * own;
  vec3 p = radial * hinge * (1.0 - abs(ray.w)) - along * 0.012 * step(0.01, hinge);
  p += dir * position.x * len + across * position.y * girth + thick * position.z * girth;
  p += stream * position.x * position.x * len;
  vAlong = position.x;
  vRidge = position.y;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const crystalFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform vec3 cool;
uniform float shade;   // 0 warm shadows, 1 cool ones
uniform float level;
uniform float night;
uniform float formed;
varying vec3 vWorld;
varying float vAlong;
varying float vRidge;
void main() {
  // One flat facet at a time, cut like a gem.
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 v = normalize(cameraPosition - vWorld);
  n = dot(n, v) < 0.0 ? -n : n;
  vec3 key = normalize(vec3(-0.5, 0.72, 0.6));
  float lit = 0.5 + 0.5 * dot(n, key);
  float shine = pow(max(dot(reflect(-v, n), key), 0.0), 22.0);
  float graze = pow(1.0 - max(dot(n, v), 0.0), 2.0);
  // Cut glass: deep in colour, lit along its spine from the root, bright on every edge.
  float across = abs(vRidge);
  float edge = smoothstep(0.84, 1.0, across) + smoothstep(0.09, 0.0, across) * 0.5;
  // A second, smaller point seen through the first: the far facets, bent by the glass.
  float table = smoothstep(0.03, -0.03, across - 0.62 * (1.0 - vAlong * 1.25));
  float inside = exp(-across * across * 4.0);
  float ember = exp(-vAlong * 2.2);
  vec3 dark = mix(deep * 1.1, mix(cool, tint, 0.22), shade);
  vec3 body = mix(dark, mix(tint * tint * 0.95, tint, shade), smoothstep(0.36, 0.97, lit) * 0.8 + 0.2 * table);
  vec3 colour = body * mix(0.72, 0.26, night) * (0.6 + 0.4 * level);
  colour += tint * level * table * (0.1 + 0.42 * ember) * mix(1.0, 0.9, night);
  colour += (tint * 0.5 + hot * 0.45 * inside) * ember * ember * level;
  colour += mix(tint, hot, 0.6) * edge * level * mix(0.24, 0.36, night) * (0.3 + 0.7 * lit);
  colour += hot * shine * mix(0.8, 0.4, night) + tint * graze * 0.25 * level;
  float alpha = formed * mix(mix(0.8, 0.95, across), 0.66, night);
  gl_FragColor = vec4(colour * formed, alpha);
  #include <colorspace_fragment>
}`;

/** One cut point: rooted at 0, widest a fifth of the way out, sharp at 1. Four facets each end. */
function point(widest: number, flat: number): number[] {
  const root = [0, 0, 0];
  const tip = [1, 0, 0];
  const waist = [
    [widest, 1, 0],
    [widest, 0, flat],
    [widest, -1, 0],
    [widest, 0, -flat],
  ];
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = waist[i];
    const b = waist[(i + 1) % 4];
    out.push(...root, ...b, ...a, ...a, ...b, ...tip);
  }
  return out;
}

function crystals(rays: [angle: number, order: number, length: number, axis: number][], widest: number, flat: number) {
  const one = point(widest, flat);
  const position: number[] = [];
  const ray: number[] = [];
  for (const r of rays) {
    position.push(...one);
    for (let i = 0; i < one.length / 3; i++) ray.push(...r);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('ray', new BufferAttribute(new Float32Array(ray), 4));
  return g;
}

/** Give every triangle its own flat normal. */
function cut(g: BufferGeometry): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  return flat;
}

// ── The bodies ────────────────────────────────────────────────────────────────────────────

const orbVertex = /* glsl */ `
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorldN;
varying vec3 vView;
void main() {
  vLocal = normalize(position);
  vNormal = normalMatrix * normal;
  vWorldN = mat3(modelMatrix) * normal;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** The cut core. Each facet holds its own light, so it glitters as it turns. */
const coreFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform float level;
uniform float formed;
uniform float time;
varying vec3 vNormal;
varying vec3 vWorldN;
varying vec3 vLocal;
varying vec3 vView;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float own = fract(sin(dot(floor(vWorldN * 97.0 + 0.5), vec3(12.99, 78.2, 37.7))) * 4375.5);
  float glint = pow(max(dot(reflect(-v, n), normalize(vec3(-0.35, 0.6, 0.7))), 0.0), 10.0);
  vec3 colour = mix(mix(deep, tint, 0.35 + 0.35 * own), tint, facing * facing);
  colour = colour * (0.3 + 0.5 * facing * facing + 0.34 * own) + hot * glint * 0.75;
  colour *= level;
  gl_FragColor = vec4(colour, 0.95) * formed;
  #include <colorspace_fragment>
}`;

const orbFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform vec3 cool;
uniform vec3 ink;
uniform vec2 gaze;     // direction of the paired lights inside the lens
uniform float focus;   // how tight it is
uniform float lids, joy;
uniform float level;
uniform float night;
uniform float formed;
uniform float face;
uniform float time;
uniform float churn;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorldN;
varying vec3 vView;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  float facing = abs(dot(n, v));
  float rim = pow(1.0 - facing, 2.2);
  vec3 p = vLocal;

  // The surface of a star: slow cells of light between darker lanes.
  vec3 q = p * 5.2 + 0.7 * sin(p.yzx * 6.0 + time * vec3(0.7, 0.5, 0.6));
  float cells = sin(q.x + time * 0.8) * sin(q.y - time * 0.6) * sin(q.z + time * 0.5);
  float lanes = smoothstep(0.1, 0.0, abs(cells)) * (0.4 + churn);

  vec3 body = mix(mix(deep * 1.3, tint * tint, 0.42), cool, 0.14 * smoothstep(0.2, -0.9, p.z));
  float dense = mix(0.3, 0.9, pow(1.0 - facing, 1.4)) * mix(1.0, 0.7, night) * mix(0.7, 1.0, face);
  vec3 colour = body * dense * mix(1.0, 0.7, night) * (0.55 + 0.45 * min(level, 1.0));
  colour += tint * lanes * (0.1 + 0.25 * rim) * level * face;
  colour += mix(tint, hot, rim * 0.5) * rim * level * mix(0.34, 0.6, night);

  float alpha = dense;
  // A smoked hemisphere with two captive sparks and a narrow internal reflection.
  float mask = smoothstep(0.28, 0.59, p.z) * face;
  vec2 g = p.xy - gaze;
  vec2 eye = vec2(abs(g.x) - 0.31, g.y);
  float arch = 0.09 - 0.15 * pow(clamp(eye.x / 0.18, -1.0, 1.0), 2.0);
  eye.y -= arch * joy;
  float h = mix(0.24 * focus, 0.072, joy);
  float d = length(eye / vec2(0.15 + 0.04 * joy, mix(h, 0.03, lids)));
  float aa = clamp(fwidth(d), 0.04, 0.64);
  float spark = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
  vec3 glass = ink * (0.78 + facing) + cool * (0.045 + 0.25 * rim);
  glass += tint * (0.15 * pow(1.0 - facing, 3.0) + 0.22 * exp(-d * d * 0.35)) * level;
  glass += mix(tint, hot, 0.4) * spark * level * 1.55;
  colour = mix(colour, glass, mask);
  alpha = mix(alpha, 1.0, mask);

  if (face > 0.5) {
    vec3 w = normalize(vWorldN);
    vec3 key = normalize(vec3(-0.5, 0.68, 0.55));
    vec3 side = normalize(cross(key, vec3(0.0, 1.0, 0.0)));
    vec2 r = vec2(dot(w, side), dot(w, cross(side, key)));
    float pane = smoothstep(0.2, 0.16, abs(r.x)) * smoothstep(0.2, 0.15, abs(r.y)) * step(0.0, dot(w, key));
    pane *= 1.0 - 0.8 * smoothstep(0.022, 0.012, abs(r.x));
    colour += hot * pane * mix(0.5, 0.14, night);
    alpha += pane * 0.2 * (1.0 - night);
  }
  gl_FragColor = vec4(colour, clamp(alpha, 0.0, 1.0)) * formed;
  #include <colorspace_fragment>
}`;

// ── Flares: what a bright star does in an eye ─────────────────────────────────────────────

const flareVertex = /* glsl */ `
uniform float size;
varying vec2 vPoint;
void main() {
  vPoint = position.xy * size;
  vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  centre.xy += vPoint;
  gl_Position = projectionMatrix * centre;
}`;

const flareFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform float size;
uniform vec3 arms;     // half lengths: upright, level, the four between
uniform float six;     // 0 a four-pointed flare, 1 a tight six-pointed one
uniform float width;
uniform float turn;
uniform float level;
uniform float night;
uniform float time;
uniform vec3 corona;   // radius, reach, strength
varying vec2 vPoint;
float arm(vec2 p, vec2 dir, float len) {
  float t = 1.0 - abs(dot(p, dir)) / max(len, 1e-3);
  float x = dot(p, vec2(-dir.y, dir.x)) / (width * (0.1 + 0.9 * max(t, 0.0) * max(t, 0.0)));
  return t <= 0.0 ? 0.0 : t * sqrt(t) * exp(-x * x);
}
void main() {
  float c = cos(turn), s = sin(turn);
  vec2 p = mat2(c, -s, s, c) * vPoint;
  float star;
  if (six > 0.5) star = arm(p, vec2(0.0, 1.0), arms.x) + arm(p, vec2(0.866, 0.5), arms.y) + arm(p, vec2(0.866, -0.5), arms.y);
  else star = arm(p, vec2(0.0, 1.0), arms.x) + arm(p, vec2(1.0, 0.0), arms.y) + arm(p, vec2(0.7071), arms.z) + arm(p, vec2(0.7071, -0.7071), arms.z);
  float r = length(p), a = atan(p.y, p.x);
  // Streamers off the edge of the disc, never quite still.
  float hair = 0.55 + 0.25 * sin(a * 9.0 + time * 0.9) + 0.2 * sin(a * 23.0 - time * 1.4) * sin(a * 5.0 + time * 0.6);
  float out_ = max(r - corona.x, 0.0) / (corona.y * (0.45 + 0.9 * hair));
  float halo = exp(-out_ * out_ * 2.2) * step(corona.x * 0.9, r) * corona.z * (0.45 + 0.55 * hair);
  float edge = 1.0 - smoothstep(0.86, 1.0, r / size);
  vec3 colour = (mix(tint, hot, 0.45) * star * 1.25 + tint * halo * mix(0.5, 0.75, night)) * level * edge;
  float alpha = clamp(star * 0.95 + halo * 0.4, 0.0, 1.0) * mix(1.0, 0.25, night) * edge * min(1.0, level);
  colour += deep * halo * 0.25 * (1.0 - night) * edge * level;
  gl_FragColor = vec4(colour, alpha);
  #include <colorspace_fragment>
}`;

const burstFragment = /* glsl */ `
uniform vec3 tint;
uniform float age;
uniform float level;
uniform float night;
uniform float spokes;
uniform float thin;
varying vec2 vPoint;
void main() {
  float r = length(vPoint), a = atan(vPoint.y, vPoint.x);
  float front = 0.07 + 0.34 * (1.0 - pow(1.0 - age, 2.4));
  float fade = (1.0 - age) * (1.0 - age);
  float ring = exp(-pow((r - front) / ((0.006 + 0.006 * age) * thin), 2.0));
  float dash = smoothstep(0.75, 1.0, cos(a * 12.0)) * smoothstep(front * 1.02, front * 1.1, r) * smoothstep(front * 1.42, front * 1.2, r);
  float light = (ring + dash * spokes) * fade;
  gl_FragColor = vec4(tint * light * 1.2, light * mix(0.95, 0.2, night)) * level;
  #include <colorspace_fragment>
}`;

// ── The strand between them ───────────────────────────────────────────────────────────────

const strandVertex = /* glsl */ `
uniform vec3 from;
uniform vec3 to;
uniform vec3 bend;
uniform float time;
uniform float swell;
uniform float coil;     // radius of the last turn, round the small one
uniform float width;
varying float vU;
varying float vV;
varying float vId;
vec3 path(float u, float k) {
  // Lifts off the big star, crosses over, and winds once round the small one before it lands.
  float x = min(u / 0.68, 1.0);
  vec3 way = to - from;
  vec3 dir = normalize(way + vec3(1e-4, 0.0, 0.0));
  vec3 up = normalize(cross(vec3(0.16, 0.1, 0.98), dir));
  vec3 side = cross(dir, up);
  vec3 a = from + normalize(dir + 0.35 * up) * 0.108;
  vec3 b = to + up * coil;
  vec3 flat_ = normalize(vec3(dir.xy, dir.z * 0.2) + vec3(1e-4, 0.0, 0.0));
  vec3 c1 = mix(a, bend, 0.62), c2 = b - flat_ * coil * 1.15;
  float y = 1.0 - x;
  vec3 p = y * y * y * a + 3.0 * y * y * x * c1 + 3.0 * y * x * x * c2 + x * x * x * b;
  float turn = k * 2.0944 + x * 4.4 - time * 2.2;
  float wide = swell * sin(3.14159 * x);
  p += (cos(turn) * up + sin(turn) * side) * wide;
  float w = clamp((u - 0.68) / 0.32, 0.0, 1.0);
  float round = w * 5.6;
  float r = coil * (1.0 - 0.3 * w + 0.07 * k * w);
  vec3 wrap = to + (up * cos(round) + flat_ * sin(round)) * r + vec3(0.0, 0.0, 0.3 * r * sin(round));
  return mix(p, wrap, step(0.68, u));
}
void main() {
  float u = position.x, k = position.z;
  vec4 here = modelViewMatrix * vec4(path(u, k), 1.0);
  vec4 next = modelViewMatrix * vec4(path(min(u + 0.006, 1.0), k), 1.0);
  vec4 last = modelViewMatrix * vec4(path(max(u - 0.006, 0.0), k), 1.0);
  vec2 h = normalize(next.xy - last.xy + vec2(1e-6, 0.0));
  here.xy += vec2(-h.y, h.x) * position.y * width * (0.5 + 0.5 * sin(3.14159 * min(u * 1.1, 1.0)));
  vU = u; vV = position.y; vId = k;
  gl_Position = projectionMatrix * here;
}`;

const strandFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform float level;
uniform float night;
uniform float pace;
varying float vU;
varying float vV;
varying float vId;
void main() {
  float x2 = vV * vV;
  float core = exp(-x2 / 0.03), haze = exp(-x2 / 0.22);
  float ends = smoothstep(0.0, 0.08, vU) * smoothstep(1.0, 0.62, vU);
  float f = fract(vU * 1.6 - pace + vId * 0.29);
  float grain = exp(-(1.0 - f) * 7.0) + exp(-f * 40.0);
  float light = level * ends * (0.6 + 1.1 * grain);
  vec3 colour = mix(tint, hot, core * (0.35 + 0.5 * grain)) * (core * 0.95 + haze * 0.16) * light;
  colour += deep * haze * 0.22 * (1.0 - night) * ends * min(level, 1.0);
  float alpha = (core * 0.6 + haze * 0.3) * ends * mix(0.9, 0.2, night) * min(level, 1.0);
  gl_FragColor = vec4(colour, alpha);
  #include <colorspace_fragment>
}`;

const trailVertex = /* glsl */ `
uniform vec4 past[${TRAIL}];
uniform float width;
varying float vAge;
varying float vV;
varying float vRush;
vec4 at(float x) {
  float f = clamp(x, 0.0, ${(TRAIL - 1).toFixed(1)} - 0.001);
  int i = int(floor(f));
  float t = f - float(i);
  vec4 b = past[i], c = past[i + 1];
  vec4 a = past[max(i - 1, 0)], d = past[min(i + 2, ${TRAIL - 1})];
  return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t);
}
void main() {
  float x = position.x * ${(TRAIL - 1).toFixed(1)};
  vec4 p = at(x);
  vec4 here = modelViewMatrix * vec4(p.xyz, 1.0);
  vec4 next = modelViewMatrix * vec4(at(x - 0.4).xyz, 1.0);
  vec4 last = modelViewMatrix * vec4(at(x + 0.4).xyz, 1.0);
  vec2 h = normalize(next.xy - last.xy + vec2(1e-6, 0.0));
  vAge = position.x;
  vRush = clamp(p.w, 0.0, 1.0);
  here.xy += vec2(-h.y, h.x) * position.y * width * (1.0 - 0.85 * vAge) * smoothstep(0.12, 0.7, vRush);
  vV = position.y;
  gl_Position = projectionMatrix * here;
}`;

const trailFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 deep;
uniform float level;
uniform float night;
varying float vAge;
varying float vV;
varying float vRush;
void main() {
  float core = exp(-vV * vV / 0.05), haze = exp(-vV * vV / 0.3);
  float fade = pow(1.0 - vAge, 1.3) * smoothstep(0.1, 0.8, vRush) * smoothstep(0.0, 0.06, vAge);
  vec3 colour = mix(tint, hot, core * (1.0 - vAge)) * (core + 0.25 * haze) * fade * level;
  colour += deep * haze * fade * 0.3 * (1.0 - night);
  gl_FragColor = vec4(colour, (core * 0.85 + haze * 0.35) * fade * mix(0.95, 0.25, night) * min(level, 1.0));
  #include <colorspace_fragment>
}`;

function strips(count: number, steps: number): BufferGeometry {
  const at: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < count; k++)
    for (let i = 0; i <= steps; i++) {
      const n = at.length / 3;
      at.push(i / steps, -1, k, i / steps, 1, k);
      if (i < steps) index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setIndex(index);
  return g;
}

// ── Acting ────────────────────────────────────────────────────────────────────────────────

/** Where a performer wants to be this instant, and how it holds itself. */
class Pose {
  x = 0;
  y = HEART;
  z = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** Above 0 stretched tall, below 0 squashed flat. */
  stretch = 0;
  size = 1;
}

/** Follows a pose exactly, but carries the last mood's place and speed over on a loose spring. */
class Performer {
  readonly at = new Vector3(0, HEART, 0);
  readonly speed = new Vector3();
  private readonly gap = new Vector3();
  private readonly rush = new Vector3();
  private readonly was = new Vector3();
  private readonly turnY = new Spring(0, 90, 12);
  private readonly turnX = new Spring(0, 90, 11);
  private readonly turnZ = new Spring(0, 80, 9);
  private readonly squash = new Spring(0, 260, 15);
  private readonly scale = new Spring(1, 110, 12);
  private fresh = true;

  constructor(
    private readonly body: Group,
    private readonly stiff: number,
    private readonly damp: number,
    /** How far it winds up before a move. */
    private readonly windup: number,
  ) {}

  play(p: Pose, changed: boolean, dt: number) {
    const { at, speed, gap, rush, was, body } = this;
    if (dt <= 0 || this.fresh) {
      gap.set(0, 0, 0);
      rush.set(0, 0, 0);
      speed.set(0, 0, 0);
      at.set(p.x, p.y, p.z);
      this.fresh = false;
    } else {
      if (changed) {
        gap.set(at.x - p.x, at.y - p.y, at.z - p.z);
        rush.copy(speed).multiplyScalar(0.6).addScaledVector(gap, this.windup);
      }
      const h = min(dt, 0.05) / 2;
      for (let i = 0; i < 2; i++) {
        rush.addScaledVector(gap, -this.stiff * h).multiplyScalar(exp(-this.damp * h));
        gap.addScaledVector(rush, h);
      }
      at.set(p.x + gap.x, p.y + gap.y, p.z + gap.z);
      speed.subVectors(at, was).multiplyScalar(1 / dt);
    }
    was.copy(at);
    body.rotation.set(this.turnX.to(p.pitch, dt), this.turnY.to(p.yaw, dt), this.turnZ.to(p.roll, dt));
    const s = clamp(this.squash.to(p.stretch, dt), -0.4, 0.45);
    const size = max(0.001, this.scale.to(p.size, dt));
    body.scale.set(size * (1 - 0.5 * s), size * (1 + s), size * (1 - 0.5 * s));
  }

  /** Reserve room for the extended crystal points, including spring overshoot. */
  contain(reach: number) {
    const { body, at } = this;
    const extent = reach * max(body.scale.x, body.scale.y);
    const radius = min(0.57, extent);
    if (extent > radius) body.scale.multiplyScalar(radius / extent);
    const span = Math.hypot(at.x, at.z);
    if (span > 0.595 - radius) {
      const ratio = (0.595 - radius) / span;
      at.x *= ratio;
      at.z *= ratio;
    }
    at.y = clamp(at.y, 0.68 + radius, 1.835 - radius);
    body.position.copy(at);
  }
}

/** A hop: up and down once over 0..1, with hang time. */
const hop = (x: number) => (x <= 0 || x >= 1 ? 0 : 4 * x * (1 - x));
/** A knock: a sharp dip at c. */
const knock = (x: number, c: number, w: number) => exp(-((x - c) ** 2) / (w * w));

export function gemini(): Candidate {
  const root = new Group();
  const big = new Group();
  const small = new Group();
  big.rotation.order = small.rotation.order = 'YXZ';
  root.add(big, small);

  const gold = new Color(TONE.light);
  const pale = new Color(TONE.lightHot).lerp(new Color(TONE.ceramic), 0.35);
  const mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);
  const bigTint = gold.clone();
  const smallTint = pale.clone();
  const strandTint = gold.clone();
  const burstTint = amber.clone();

  const shared = {
    hot: { value: new Color(TONE.lightHot) },
    ink: { value: new Color(TONE.ink) },
    deep: { value: new Color(TONE.bronze) },
    cool: { value: new Color(TONE.violet) },
    night: { value: 0 },
    time: { value: 0 },
    formed: { value: 1 },
    joy: { value: 0 },
    lids: { value: 0 },
  };
  const veil = (
    vertexShader: string,
    fragmentShader: string,
    own: Record<string, IUniform>,
    side: Side = FrontSide,
    depthWrite = false,
  ) =>
    new ShaderMaterial({
      uniforms: { ...shared, ...own },
      vertexShader,
      fragmentShader,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite,
      side,
    });
  const add = (parent: Group, geometry: BufferGeometry, material: ShaderMaterial, order: number) => {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };

  const gilt = finish(TONE.gilt, 0.22, 0.85, TONE.brass, 0);

  // ── The big one ──
  const bigLevel = { value: 1 };
  const heat = { tint: { value: bigTint }, level: bigLevel };
  const mane = {
    ...heat,
    hinge: { value: HINGE },
    fan: { value: 0 },
    reach: { value: 0.135 },
    girth: { value: 0.024 },
    ripple: { value: 0 },
    limbs: { value: new Array<number>(8).fill(1) },
    stream: { value: new Vector3() },
    shade: { value: 0.12 },
  };
  // Sixteen rays in three lengths, like the inlay round a sundial.
  const order: [number, number, number, number][] = [];
  for (let i = 0; i < 16; i++) order.push([(i / 16) * TAU, i, i % 4 === 0 ? 1.08 : i % 2 === 0 ? 0.72 : 0.5, 0]);
  const maneMesh = add(big, crystals(order, 0.19, 1.06), veil(crystalVertex, crystalFragment, mane, DoubleSide, true), 2);

  const orb = new SphereGeometry(BODY, 64, 40);
  const gazeBig = { gaze: { value: new Vector2() }, focus: { value: 1 }, churn: { value: 0.3 } };
  add(big, orb, veil(orbVertex, orbFragment, { ...heat, ...gazeBig, face: { value: 0 } }, BackSide), 3);
  const core = add(big, cut(new IcosahedronGeometry(0.056, 1)), veil(orbVertex, coreFragment, heat), 4);
  add(big, orb, veil(orbVertex, orbFragment, { ...heat, ...gazeBig, face: { value: 1 } }), 5);

  // The bezel: a turned gilt ring with a bead and a step, and eight fine ribs down the back.
  const turned = (profile: [number, number][], segments = 96) =>
    new LatheGeometry(
      profile.map((p) => new Vector2(p[0], p[1])),
      segments,
    ).rotateX(PI / 2);
  const bezel: BufferGeometry[] = [
    turned([
      [0.0985, -0.016],
      [0.107, -0.0155],
      [0.1125, -0.011],
      [0.1135, -0.004],
      [0.111, 0.001],
      [0.107, 0.0025],
      [0.1062, 0.006],
      [0.1035, 0.0085],
      [0.0995, 0.0085],
      [0.0985, 0.004],
      [0.0985, -0.016],
    ]),
  ];
  for (let i = 0; i < 8; i++) {
    const points: Vector3[] = [];
    for (let j = 0; j <= 10; j++) {
      const t = PI / 2 + 0.12 + (j / 10) * (PI / 2 - 0.4);
      points.push(new Vector3(0, sin(t) * (BODY + 0.0012), cos(t) * (BODY + 0.0012)));
    }
    bezel.push(new TubeGeometry(new CatmullRomCurve3(points), 20, 0.0032, 8).rotateZ((i / 8) * TAU + PI / 8));
  }
  bezel.push(
    turned(
      [
        [0.0, -0.107],
        [0.012, -0.106],
        [0.024, -0.1015],
        [0.028, -0.096],
        [0.024, -0.093],
      ],
      48,
    ),
  );
  const strip = (g: BufferGeometry) => {
    g.deleteAttribute('uv');
    return g;
  };
  // The raised front lip frames the lens in profile.
  bezel.push(turned([[0.093, 0.003], [0.109, 0.003], [0.108, 0.016],
    [0.101, 0.021], [0.098, 0.032], [0.094, 0.036], [0.092, 0.032], [0.093, 0.003]]));
  const bezelMesh = new Mesh(mergeGeometries(bezel.map(strip)), gilt);
  big.add(bezelMesh);

  const bigFlare = {
    ...heat,
    level: { value: 1 },
    size: { value: 0.62 },
    arms: { value: new Vector3(0.4, 0.3, 0) },
    six: { value: 0 },
    width: { value: 0.011 },
    turn: { value: 0 },
    corona: { value: new Vector3(0.1, 0.09, 0.5) },
  };
  const plane = new PlaneGeometry(2, 2);
  // Eclipse shadow. Each penumbra follows its own star so the two overlap
  // naturally when they huddle together, even from the back.
  const penumbra = (parent: Group) => {
    const radius = { value: 0 };
    const shadow = veil(flareVertex, /* glsl */ `
      uniform float size, night, formed;
      uniform vec3 ink, deep;
      varying vec2 vPoint;
      void main() {
        float r = length(vPoint) / max(size, 0.0001);
        float edge = 1.0 - smoothstep(0.42, 1.0, r);
        float shade = edge * formed * mix(0.88, 0.36, night);
        gl_FragColor = vec4(mix(ink, deep, 0.045 * edge) * shade, shade);
        #include <colorspace_fragment>
      }`, { size: radius });
    add(parent, plane, shadow, -1);
    return radius;
  };
  const bigShade = penumbra(big);
  const smallShade = penumbra(small);
  add(big, plane, veil(flareVertex, flareFragment, bigFlare), 1);
  const bigGlow = glow(TONE.light, 0.8, 0.2);
  bigGlow.renderOrder = 0;
  big.add(bigGlow);

  // ── The small one ──
  const smallLevel = { value: 1 };
  const spark = { tint: { value: smallTint }, level: smallLevel };
  const points = {
    ...spark,
    hinge: { value: 0 },
    fan: { value: 0 },
    reach: { value: 0.1 },
    girth: { value: 0.029 },
    ripple: { value: 0 },
    limbs: { value: new Array<number>(8).fill(1) },
    stream: { value: new Vector3() },
    shade: { value: 0.85 },
  };
  // Up, two arms, two legs, down, and a short point behind.
  const star: [number, number, number, number][] = [];
  for (let i = 0; i < 6; i++) star.push([(i / 6) * TAU, i, 1, 0]);
  star.push([0, 6, 0.62, -1], [0, 7, 0.4, 1]);
  add(small, crystals(star, 0.3, 1), veil(crystalVertex, crystalFragment, points, DoubleSide, true), 2);
  const gazeSmall = { gaze: { value: new Vector2() }, focus: { value: 1.25 }, churn: { value: 0 } };
  const beadLevel = { value: 1 };
  const bead = new SphereGeometry(0.041, 40, 24);
  add(small, bead, veil(orbVertex, orbFragment, { ...spark, ...gazeSmall, level: beadLevel, face: { value: 1 } }), 5).position.z = 0.018;
  const collar = new Mesh(
    strip(
      turned(
        [
          [0.0285, 0.018],
          [0.0325, 0.0185],
          [0.034, 0.022],
          [0.0325, 0.0255],
          [0.029, 0.0258],
          [0.0275, 0.022],
          [0.0285, 0.018],
        ],
        48,
      ),
    ),
    gilt,
  );
  collar.scale.set(1.37, 1.37, 1);
  small.add(collar);
  const smallFlare = {
    ...spark,
    level: { value: 1 },
    size: { value: 0.34 },
    arms: { value: new Vector3(0.18, 0.18, 0) },
    six: { value: 1 },
    width: { value: 0.0075 },
    turn: { value: 0 },
    corona: { value: new Vector3(0.02, 0.05, 0.5) },
  };
  add(small, plane, veil(flareVertex, flareFragment, smallFlare), 1);
  const smallGlow = glow(TONE.lightHot, 0.4, 0.2);
  smallGlow.renderOrder = 0;
  small.add(smallGlow);

  // ── Between them ──
  const strand = {
    tint: { value: strandTint },
    level: { value: 1 },
    from: { value: new Vector3() },
    to: { value: new Vector3() },
    bend: { value: new Vector3() },
    swell: { value: 0.03 },
    coil: { value: 0.07 },
    width: { value: 0.012 },
    pace: { value: 0 },
  };
  add(root, strips(3, 140), veil(strandVertex, strandFragment, strand, DoubleSide), 3);

  const past: number[] = new Array<number>(TRAIL * 4).fill(0);
  const trail = { tint: { value: smallTint }, level: { value: 1 }, past: { value: past }, width: { value: 0.024 } };
  add(root, strips(1, 220), veil(trailVertex, trailFragment, trail, DoubleSide), 2);

  const burst = { size: { value: 0.6 }, tint: { value: burstTint }, age: { value: 1 }, level: { value: 0 }, spokes: { value: 0 }, thin: { value: 1 } };
  const burstMesh = add(root, plane, veil(flareVertex, burstFragment, burst), 6);

  const pools = [1.2, 0.7].map((size) => {
    const pool = new Mesh(
      new PlaneGeometry(size, size),
      new MeshBasicMaterial({ map: glowTexture(), blending: AdditiveBlending, depthWrite: false, transparent: true }),
    );
    pool.rotation.x = -PI / 2;
    pool.position.y = 0.012;
    root.add(pool);
    return pool;
  });

  // The calm one is heavy and barely winds up. The quick one is light and overshoots everything.
  const elder = new Performer(big, 62, 8.5, 1.2);
  const younger = new Performer(small, 120, 8, 4.5);
  const a = new Pose();
  const b = new Pose();
  const pair = [a, b];
  const fan = new Spring(0, 95, 9);
  const reach = new Spring(1, 120, 10);
  const limb = Array.from({ length: 8 }, () => new Spring(1, 170, 11));
  const bend = [new Spring(0, 60, 7), new Spring(HEART, 60, 7), new Spring(0, 60, 7)];
  const lookYaw = new Follow(0, 0.13);
  const lookPitch = new Follow(0, 0.13);
  const quickYaw = new Follow(0, 0.05);
  const heard = new Follow(0, 0.22);
  const answer = new Follow(0, 0.09);
  const local = new Vector3();
  let mood: Mood | '' = '';
  let since = 0;
  let orbit = -0.73;
  let chase = 0;
  let spin = 0;
  let pace = 0;
  let flash = 0;
  let spoke = false;
  let stamp = 0;

  return {
    root,
    update(frame) {
      const { weight: w, night, voice: said } = frame;
      const still = frame.reduced;
      const dt = still ? 0 : frame.dt;
      const t = still ? 0 : frame.time;
      const changed = frame.mood !== mood;
      if (changed) {
        mood = frame.mood;
        since = 0;
      } else since += dt;
      const s = still ? 9 : since;
      const awake = 1 - w.unbound;
      const voice = still ? 0.5 * w.speaking : said;
      if (still) {
        flash = 0;
        spoke = false;
        spin = 0;
      }
      const beat = still ? 0 : frame.beat;
      const yaw = lookYaw.to(frame.look.yaw, dt);
      const pitch = lookPitch.to(frame.look.pitch, dt);
      const quick = quickYaw.to(frame.look.yaw, dt);

      orbit += dt * 0.62;
      chase += dt * 6.4;

      // Neutral, then each state writes its own scene.
      a.x = a.z = b.x = b.z = 0;
      a.y = b.y = HEART;
      a.yaw = 0.78 * yaw;
      b.yaw = 0.8 * quick;
      a.pitch = b.pitch = 0.79 * pitch;
      a.roll = b.roll = a.stretch = b.stretch = 0;
      a.size = b.size = 1;
      let open = 0;
      let long = 1;
      let shine = 1;
      let up = 1; // the small one's top point
      let arms = 1;
      let legs = 1;
      let down = 1;
      let glare = 1;
      let amberRing = -1;

      if (mood === 'idle') {
        // A slow waltz about the point between them. Now and then the small one cannot resist a loop.
        const q = still ? -0.73 : orbit;
        const dx = cos(q);
        const dz = sin(q);
        a.x = -0.135 * dx;
        a.z = -0.105 * dz;
        a.y = HEART + 0.115 * dz + 0.012 * sin(1.3 * t);
        b.x = 0.327 * dx;
        b.z = 0.196 * dz;
        b.y = HEART - 0.289 * dz + 0.03 * sin(2.1 * t + 1);
        const wait = (t + 5.2) % 7.4;
        const l = still ? 0 : smooth(0, 1.15, wait);
        const ring = l * TAU;
        const reachOut = wait < 1.15 ? 1 : 0;
        b.x += 0.066 * sin(ring) * (dx < 0 ? -1 : 1) * reachOut;
        b.y += 0.063 * (1 - cos(ring)) * reachOut;
        b.roll = -0.22 * dx;
        b.stretch = 0.16 * sin(ring) * reachOut;
        // The big one watches it go round, and tilts a little at the trick.
        a.yaw += 0.23 * dx;
        a.pitch += 0.18 * dz - 0.12 * reachOut * sin(ring / 2);
        a.roll = 0.09 * dx;
        b.yaw -= 0.43 * dx;
        open = -0.16 + 0.05 * sin(1.3 * t);
      } else if (mood === 'listening') {
        // Side by side, leaning in. The small one hangs on the big one's shoulder and keeps peeking.
        const peek = still ? 1 : 0.5 + 0.5 * sin(1.9 * t - 0.6) ** 3;
        a.x = -0.105;
        a.y = HEART - 0.045 + 0.006 * sin(1.6 * t);
        a.z = 0.1;
        a.pitch -= 0.035;
        a.roll = -0.22;
        b.x = 0.135 + 0.051 * peek;
        b.y = HEART + 0.133 + 0.084 * peek;
        b.z = 0.04 + 0.05 * peek;
        b.roll = 0.19 + 0.17 * peek;
        b.pitch += 0.082;
        a.size = 1.02;
        open = 0.72;
        long = 1.12;
        up = 1.25;
        arms = 1.1;
        legs = 0.72;
        down = 0.62;
        shine = 0.6;
      } else if (mood === 'thinking') {
        // The small one runs the numbers. The big one shuts its mane halfway and breathes.
        const q = still ? 0.7 : chase;
        const breath = sin(1.9 * t);
        a.y = HEART + 0.008 * breath;
        a.pitch += -0.16;
        a.yaw += 0.16;
        a.size = 0.94 + 0.05 * breath;
        const x = 0.391 * cos(q);
        const z = 0.34 * sin(q);
        // A ring tipped toward the viewer and down to one side.
        b.x = x * 0.95;
        b.y = HEART + 0.135 * cos(q + 0.3) - 0.244 * sin(q);
        b.z = z * 0.9;
        b.roll = 0;
        b.size = 0.86;
        b.yaw = 0.8 * quick;
        b.stretch = 0.05;
        open = -0.78 + 0.2 * breath;
        long = 0.84;
        up = arms = legs = down = 0.8;
        shine = 0.55;
        glare = 0.8;
      } else if (mood === 'speaking') {
        // The big one has the floor. The small one bobs along and lands the end of every phrase.
        a.x = -0.163;
        a.y = HEART + 0.02 + 0.02 * voice;
        a.z = 0.06;
        a.yaw += 0.1 + 0.08 * sin(0.9 * t);
        a.pitch += -0.05 - 0.09 * voice;
        a.roll = 0.07 * sin(1.3 * t);
        a.stretch = 0.14 * voice - 0.08 * flash;
        a.size = 1.04 + 0.05 * voice;
        const nod = answer.to(voice, dt);
        b.x = 0.311 - 0.05 * flash;
        b.y = HEART - 0.147 + 0.19 * nod + 0.174 * flash;
        b.z = 0.12;
        b.yaw -= 0.45 - 0.49 * flash;
        b.roll = 0.14 + 0.38 * nod - 0.5 * flash;
        b.stretch = 0.2 * nod - 0.06;
        b.size = 1 + 0.14 * flash;
        open = -0.12 + 0.55 * voice;
        long = 0.92 + 0.42 * voice;
        shine = 0.75 + 0.5 * voice;
        glare = 0.8 + 0.45 * voice;
        up = 0.9 + 0.45 * flash + 0.2 * nod;
        arms = 0.9 + 0.45 * flash;
        legs = down = 0.9 + 0.25 * flash;
      } else if (mood === 'needs-you') {
        // It comes right up to you, hops twice, then looks back: "are you telling them, or am I?"
        const c = still ? 0.2 : max(0, s - 0.12) % 1.85;
        const tuck = knock(s, 0.11, 0.078);
        const h1 = hop(c / 0.42);
        const h2 = 0.72 * hop((c - 0.46) / 0.38);
        const land = knock(c, 0.44, 0.05) + 0.8 * knock(c, 0.87, 0.05) + 0.55 * knock(c, 0.0, 0.05);
        const back = smooth(0.94, 1.12, c) * (1 - smooth(1.62, 1.8, c));
        a.x = -0.233;
        a.y = HEART + 0.03 + 0.01 * sin(1.4 * t) - 0.018 * back;
        a.z = -0.133;
        a.yaw += 0.22;
        a.pitch += 0.04 + 0.2 * back * sin(PI * clamp((c - 1.15) / 0.45));
        a.roll = -0.1;
        a.size = 0.95;
        b.x = 0.244 - 0.024 * back;
        b.y = HEART - 0.05 + 0.15 * (h1 + h2) + 0.025 * back - 0.066 * tuck;
        b.z = 0.17 - 0.061 * back - 0.17 * tuck;
        b.yaw += -1.16 * back;
        b.pitch += -0.1 * (h1 + h2);
        b.roll = 0.14 * (h1 - h2) - 0.2 * back;
        b.stretch = 0.2 * (h1 + h2) - 0.23 * land - 0.09 * tuck;
        b.size = 1.29;
        open = -0.34 + 0.12 * back;
        long = 0.88;
        shine = 0.5;
        const wave = h1 + h2;
        up = 1.12 + 0.1 * wave;
        arms = 1 + 0.35 * wave;
        legs = 0.95 - 0.12 * wave;
        down = 0.85;
        glare = 0.6;
        amberRing = c < 0.44 ? c + 1.85 - 0.87 : c < 0.87 ? c - 0.44 : c - 0.87;
      } else if (mood === 'approved') {
        // Apart, round and in, a kiss of mint, flung out spinning, and up on its shoulders.
        const r =
          0.3 - 0.13 * smooth(0.14, 0.6, s) + 0.185 * smooth(0.6, 0.82, s) - 0.127 * smooth(0.9, 1.45, s) +
          0.03 * exp(-max(0, s - 1.45) * 3) * sin((s - 1.45) * 11) * (s > 1.45 ? 1 : 0);
        const turns = clamp(1 - s / 1.5);
        const q = PI / 2 - TAU * 2 * turns * turns;
        const cheer = still ? 0.6 : s > 1.5 ? abs(sin(3.4 * (s - 1.5))) : 0;
        a.x = -0.42 * r * cos(q);
        a.y = HEART - 0.03 - 0.42 * r * sin(q);
        a.z = -0.054 * knock(s, 0.6, 0.15);
        b.x = r * cos(q);
        b.y = HEART + 0.01 + r * sin(q) + 0.045 * cheer;
        b.z = 0.03 + 0.1 * cos(q) * turns + 0.097 * knock(s, 0.6, 0.15);
        b.stretch = 0.12 * cheer - 0.05;
        a.stretch = -0.05 * (1 - cheer) * smooth(1.3, 1.6, s);
        a.pitch += -0.1;
        b.pitch += -0.12;
        b.roll = still ? 0 : 0.22 * sin(3.4 * (s - 1.5)) * smooth(1.4, 1.7, s);
        a.roll = still ? 0 : -0.08 * sin(3.4 * (s - 1.5));
        const pop = still ? 0 : knock(s, 0.66, 0.16);
        a.size = 1.04 + 0.088 * pop;
        b.size = 1.12 + 0.2 * pop;
        open = 0.1 + 0.1 * cheer;
        long = 1.15 + 0.08 * cheer + 0.22 * pop;
        up = 1.15;
        arms = 1.3 + 0.12 * cheer;
        legs = 1;
        down = 0.72;
        shine = 1.05 + 0.8 * pop;
        glare = 1.15 + 0.9 * pop;
      } else {
        // Asleep: low, mane shut, the small one tucked in underneath.
        const breath = sin(0.9 * t);
        a.y = 0.95 + 0.006 * breath;
        a.pitch = 0.34;
        a.roll = 0.16;
        a.yaw = 0.1;
        b.x = 0.096;
        b.y = 0.795 + 0.006 * sin(0.9 * t - 0.5);
        b.z = 0.1;
        b.pitch = 0.42;
        b.roll = 0.5;
        b.yaw = -0.3;
        a.size = 0.94;
        b.size = 0.84;
        open = -1.36;
        long = 0.72;
        up = arms = legs = down = 0.68;
        shine = 0;
        glare = 0;
      }

      // Moving through the hall: the big one leans in, the small one is blown behind and hurries.
      const vx = frame.travel.x;
      const vz = frame.travel.z;
      a.roll -= 0.26 * Math.tanh(vx * 1.4);
      a.pitch += 0.2 * Math.tanh(vz);
      b.x -= 0.11 * Math.tanh(vx * 1.5);
      b.z -= 0.11 * Math.tanh(vz * 1.5);
      b.roll -= 0.5 * Math.tanh(vx * 1.4);

      // Arriving: one star. Then you see that it is two.
      const here = clamp(frame.presence);
      const born = smooth(0.02, 0.42, here);
      const parted = smooth(0.3, 1, here);
      if (here < 1) {
        const q = (1 - parted) * 4.2;
        const mx = lerp(a.x, b.x, 0.3);
        const my = lerp(a.y, b.y, 0.3);
        const mz = lerp(a.z, b.z, 0.3);
        for (const p of pair) {
          const x = (p.x - mx) * parted;
          const z = (p.z - mz) * parted;
          p.x = mx * parted + x * cos(q) - z * sin(q);
          p.z = mz * parted + x * sin(q) + z * cos(q);
          p.y = lerp(HEART, my, parted) + (p.y - my) * parted;
        }
        a.size *= 0.25 + 0.75 * smooth(0.1, 0.9, here);
        b.size *= smooth(0.28, 0.9, here);
      }
      root.visible = here > 0.002;
      shared.formed.value = born;

      a.size *= 1.43;
      b.size *= 1.62;
      elder.play(a, changed, dt);
      younger.play(b, changed, dt);

      // Full turns on top of the pose, always coming to rest upright.
      const whirl = mood === 'approved' && !still ? TAU * 2 * (1 - (1 - clamp((s - 0.1) / 1.6)) ** 2.4) : 0;
      if (mood === 'thinking') spin += dt * 9;
      else {
        const rest = Math.round(spin / TAU) * TAU;
        spin += (rest - spin) * (dt > 0 ? 1 - Math.pow(0.5, dt / 0.09) : 1);
      }
      const loop = mood === 'idle' && !still ? smooth(0, 1.15, (t + 5.2) % 7.4) * TAU : 0;
      small.rotation.z += spin - loop - whirl;
      big.rotation.z += whirl * 0.5;

      // The mane. It lags the body, so it flares as the big one stops and folds as it goes.
      const drag = elder.speed;
      mane.fan.value = fan.to(open - 0.5 * clamp(drag.z, -0.6, 0.6) + 0.34 * beat * (awake - 0.4 * w.thinking), dt);
      mane.reach.value = 0.113 * reach.to(long, dt) * (0.2 + 0.8 * parted);
      mane.ripple.value = 0.05 * w.idle + 0.04 * w.listening + 0.16 * voice + 0.12 * w.approved + 0.1 * w.thinking;
      local.set(-(vx + 0.55 * drag.x), -(0.55 * drag.y), 0);
      const roll = -big.rotation.z;
      mane.stream.value.set(
        0.85 * (local.x * cos(roll) - local.y * sin(roll)),
        0.85 * (local.x * sin(roll) + local.y * cos(roll)),
        -0.2 * Math.hypot(local.x, local.y),
      );

      // The small one's points are its arms and legs.
      const l = points.limbs.value;
      l[0] = limb[0].to(up, dt);
      l[1] = l[5] = limb[1].to(arms, dt);
      l[2] = l[4] = limb[2].to(legs, dt);
      l[3] = limb[3].to(down, dt);
      l[6] = 1;
      l[7] = 1;
      points.stream.value.set(0, 0, 0);
      mane.stream.value.clampLength(0, 0.22);
      elder.contain(0.105 + 1.08 * mane.reach.value * (1 + mane.stream.value.length()));
      younger.contain(points.reach.value * max(l[0], l[1], l[2], l[3], 0.68));

      // The end of a phrase, answered.
      const level = heard.to(voice, dt);
      if (voice > 0.32) spoke = true;
      if (spoke && voice < 0.07 && level > 0.05) {
        flash = 1;
        spoke = false;
      }
      flash = max(0, flash - dt * 2.6);
      const answered = flash * flash * w.speaking;

      // Light.
      const yes = w.approved;
      const ask = w['needs-you'];
      const kissed = still ? 1 : mood === 'approved' ? smooth(0.52, 0.66, s) : 1;
      bigTint.copy(gold).lerp(mint, 0.8 * yes * kissed);
      smallTint.copy(pale).lerp(amber, 0.92 * ask).lerp(mint, 0.85 * yes * kissed);
      strandTint.copy(gold).lerp(amber, ask).lerp(mint, yes * kissed);
      const low = 0.044 + 0.956 * awake;
      const hopLight = mood === 'needs-you' ? clamp(b.stretch * 3) : 0;
      bigLevel.value = low * (0.9 + 0.35 * voice + 0.2 * beat - 0.22 * ask + (still ? 0 : 0.14 * sin(1.9 * t) * w.thinking));
      smallLevel.value = low * (0.95 + 0.7 * answered + 0.3 * ask + 0.35 * hopLight + 0.15 * beat);
      shared.night.value = night;
      shared.time.value = t;
      shared.joy.value = yes * kissed;
      const blink = still ? 0 : knock(t % 5.4, 4.65, 0.078);
      shared.lids.value = clamp(w.unbound + blink);
      points.shade.value = 0.85 - 0.75 * ask - 0.3 * yes;
      beadLevel.value = smallLevel.value * (0.98 + 0.02 * ask);
      core.rotation.set(0.31 * t, 0.43 * t, 0);

      gazeBig.gaze.value.set(0.16 * yaw * awake + 0.09 * w.thinking, -0.16 * pitch * awake + 0.17 * w.thinking - 0.04);
      gazeBig.focus.value = 1 + 0.3 * w.listening - 0.54 * w.thinking + 0.28 * voice + 0.18 * yes - 0.45 * w.unbound;
      gazeBig.churn.value = 0.3 + 0.5 * voice + 0.4 * w.thinking;
      gazeSmall.focus.value = 1.25 + 0.2 * w.listening + 0.2 * ask + 0.3 * answered - 0.4 * w.unbound;
      gazeSmall.gaze.value.set(0.14 * quick * awake, -0.14 * pitch * awake);

      const arriving = here < 1 ? sin(PI * smooth(0, 1, here)) : 0;
      const breathe = still ? 0 : 0.02 * sin(1.1 * t);
      bigFlare.level.value = clamp(shine) * low * min(1, here * 6) * (1 + 0.8 * arriving) + 0.6 * arriving;
      bigFlare.arms.value.set(
        (0.36 + breathe) * glare + 0.2 * arriving,
        (0.27 + breathe) * glare + 0.26 * arriving,
        0.16 * yes * glare + 0.2 * arriving,
      );
      bigFlare.turn.value = big.rotation.z * parted;
      bigFlare.width.value = 0.0105 + 0.004 * voice + 0.004 * yes + 0.004 * arriving;
      bigFlare.corona.value.set(0.1 * big.scale.x, 0.075 + 0.05 * voice + 0.03 * yes, (0.29 + 0.34 * voice + 0.21 * beat) * low * parted);
      const twinkle = still ? 1 : 0.86 + 0.14 * sin(7.3 * t) * sin(4.1 * t + 1);
      const tight = (0.155 + 0.13 * answered + 0.05 * hopLight + 0.04 * yes) * small.scale.x * twinkle;
      smallFlare.arms.value.set(tight * 1.15, tight, 0);
      smallFlare.level.value = low * awake * (0.75 + 0.7 * answered + 0.25 * hopLight) * parted;
      smallFlare.turn.value = small.rotation.z;
      smallFlare.corona.value.set(0.043 * small.scale.x, 0.047 * small.scale.x, 0.34 * low);

      bigShade.value = 0.237 * big.scale.x;
      smallShade.value = 0.116 * small.scale.x;
      bigGlow.material.color.copy(bigTint);
      bigGlow.material.opacity = (0.08 + 0.24 * night) * bigLevel.value * born * awake;
      smallGlow.material.color.copy(smallTint);
      smallGlow.material.opacity = (0.09 + 0.26 * night) * smallLevel.value * parted * awake;
      gilt.emissiveIntensity = (0.04 + 0.85 * night) * low;

      // The strand sags behind whichever of them is moving.
      const from = elder.at;
      const to = younger.at;
      strand.from.value.copy(from);
      strand.to.value.copy(to);
      const gap = from.distanceTo(to);
      strand.bend.value.set(
        bend[0].to((from.x + to.x) / 2 - 0.1 * vx, dt),
        bend[1].to((from.y + to.y) / 2 + 0.05 - 0.14 * ask * 0.4, dt),
        bend[2].to((from.z + to.z) / 2 + 0.05, dt),
      );
      strand.coil.value = 0.074 * small.scale.x;
      strand.swell.value = 0.018 + 0.05 * voice + 0.02 * yes + 0.008 * w.idle;
      pace += dt * (0.42 + 1.3 * w.thinking + 1.1 * w.speaking * (0.3 + voice) + 0.5 * ask + 0.8 * yes);
      strand.pace.value = still ? 0.4 : pace;
      strand.level.value =
        low * parted * smooth(0.15, 0.26, gap) * (0.8 + 0.7 * voice - 0.5 * w.thinking) * (1 - 0.9 * w.unbound);

      // Where the small one has been. Sampled at an even pace, whatever the frame rate.
      const rush = clamp((younger.speed.length() - 0.32) / 0.8);
      if (dt <= 0 || stamp === 0) {
        for (let i = 0; i < TRAIL; i++) {
          past[4 * i] = to.x;
          past[4 * i + 1] = to.y;
          past[4 * i + 2] = to.z;
          past[4 * i + 3] = 0;
        }
        if (still && w.thinking > 0.5) {
          for (let i = 0; i < TRAIL; i++) {
            const q = 0.7 - (i / TRAIL) * 4.6;
            past[4 * i] = 0.37145 * cos(q);
            past[4 * i + 1] = HEART + 0.135 * cos(q + 0.3) - 0.244 * sin(q);
            past[4 * i + 2] = 0.306 * sin(q);
            past[4 * i + 3] = 1;
          }
        }
        stamp = 1e-4;
      } else {
        // Walk the new stretch in even steps, so no two samples land on the same spot.
        stamp += dt;
        const steps = Math.floor(stamp * 72);
        const [x0, y0, z0] = past;
        for (let i = 1; i <= steps; i++) {
          past.copyWithin(4, 0, 4 * (TRAIL - 1));
          const k = i / steps;
          past[4] = lerp(x0, to.x, k - 1 / steps + 1e-3);
          past[5] = lerp(y0, to.y, k - 1 / steps + 1e-3);
          past[6] = lerp(z0, to.z, k - 1 / steps + 1e-3);
          past[7] = rush;
        }
        stamp = max(stamp - steps / 72, 1e-5);
        past[0] = to.x;
        past[1] = to.y;
        past[2] = to.z;
        past[3] = rush;
      }
      trail.level.value = (0.25 + 0.92 * w.thinking + 0.47 * yes) * low * parted;
      trail.width.value = 0.014 + 0.018 * w.thinking;

      // Rings: amber where it lands in front of you, mint where they touch.
      const kiss = mood === 'approved' && !still ? (s - 0.6) / 0.9 : -1;
      const ping = mood === 'needs-you' ? (still ? 0.3 : 0.16 + 0.16 * smooth(0, 1.25, amberRing)) : -1;
      // While they listen the rings run inward: something is arriving.
      const hush = mood === 'listening' && here >= 1 ? (still ? 0.45 : 1 - ((s * 0.62) % 1)) : -1;
      const age = kiss >= 0 ? kiss : ping >= 0 ? ping : hush;
      const on = age >= 0 && age < 1;
      burstMesh.visible = on;
      burst.age.value = clamp(age);
      burst.level.value = on ? (hush >= 0 ? 0.8 * w.listening * (1 - smooth(0.8, 1, age)) * smooth(0, 0.2, age) : 1) : 0;
      burst.thin.value = hush >= 0 ? 0.45 : kiss >= 0 ? 1 : 0.6;
      burst.spokes.value = kiss >= 0 ? 1 : 0;
      burst.size.value = kiss >= 0 ? 0.62 : 0.55;
      burstTint.copy(kiss >= 0 ? mint : hush >= 0 ? gold : amber);
      if (kiss >= 0) burstMesh.position.set(0, HEART, 0.06);
      else burstMesh.position.copy(hush >= 0 ? from : to);

      pools[0].position.set(from.x, 0.012, from.z);
      pools[1].position.set(to.x, 0.013, to.z);
      pools[0].material.color.copy(bigTint);
      pools[1].material.color.copy(smallTint);
      pools[0].material.opacity = (0.07 + 0.34 * night) * bigLevel.value * born;
      pools[1].material.opacity = (0.06 + 0.3 * night) * smallLevel.value * parted;
      bezelMesh.visible = here > 0.12;
      collar.visible = here > 0.35;
      maneMesh.visible = here > 0.2;
    },
  };
}
