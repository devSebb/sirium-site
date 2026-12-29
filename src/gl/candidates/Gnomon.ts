import {
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Sphere,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type IUniform,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

/**
 * Gnomon: the long shadow.
 *
 * A brass pin stands on the floor, as it would on a sundial. Its shadow is a valet, and the
 * shadow is made of light and stands up. The pin's turned profile continues into the long
 * fluted robe, following the same bend through the waist as the shadow.
 *
 * Only three things about him are solid. The cap of the pin, which he wears as a hat, and his
 * gloves. When there is nobody for him to serve the light folds back into the pin and the hat
 * comes down on it like a lid.
 */

const { PI, sin, cos, abs, min, max, sqrt } = Math;
const TAU = PI * 2;
const clamp = (x: number, a: number, b: number) => min(max(x, a), b);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** One value per mood: idle, listening, thinking, speaking, needs-you, approved, unbound. */
type Seven<T = number> = readonly [T, T, T, T, T, T, T];
type Weights = Record<Mood, number>;
const per = (w: Weights, idle: number, listen: number, think: number, speak: number, ask: number, yes: number, sleep: number) =>
  w.idle * idle + w.listening * listen + w.thinking * think + w.speaking * speak +
  w['needs-you'] * ask + w.approved * yes + w.unbound * sleep;
type Triple = readonly [number, number, number];
function blend(w: Weights, v: Seven<Triple>, out: Vector3) {
  out.set(0, 0, 0);
  for (let i = 0; i < 3; i++) out.setComponent(i, per3(w, v, i));
  return out;
}
const per3 = (w: Weights, v: Seven<Triple>, i: number) =>
  w.idle * v[0][i] +
  w.listening * v[1][i] +
  w.thinking * v[2][i] +
  w.speaking * v[3][i] +
  w['needs-you'] * v[4][i] +
  w.approved * v[5][i] +
  w.unbound * v[6][i];

const FOOT = 0.166;
const NECK = 1.4;

// Revolve the two silhouettes about the pin, then flatten their depth.
// A continuous surface keeps the outline intact through three-quarter views.
function contour(points: [number, number][], depth: number) {
  const curve = new CatmullRomCurve3(points.map(([r, h]) => new Vector3(r, h, 0)));
  const rows = curve.getPoints(points.length * 6).map(({ x, y }) => new Vector2(max(x, 0), y));
  return new LatheGeometry(rows, 64).scale(1, 1, depth);
}

// ── Light ──────────────────────────────────────────────────────────────────────────────────

const JOINTS = 20;

const palette = /* glsl */ `
uniform vec3 gold;
uniform vec3 hot;
uniform vec3 shade;
uniform vec3 deep;
uniform float night;
uniform float level;
uniform float voice;
uniform float time;
`;

const castVertex = /* glsl */ `
#define JOINTS ${JOINTS}
uniform mat4 spine[JOINTS];
uniform mat4 own;
uniform float rigid;
uniform vec3 base;
uniform float time;
uniform float voice;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vLocal = position;
  mat4 m;
  if (rigid > 0.5) m = own;
  else {
    float at = clamp((position.y - ${FOOT.toFixed(4)}) / ${(NECK - FOOT).toFixed(4)}, 0.0, 1.0) * float(JOINTS - 1);
    int i = int(min(floor(at), float(JOINTS - 2)));
    m = spine[i] + (spine[i + 1] - spine[i]) * (at - float(i));
  }
  vec3 p = position;
  p.xz *= 1.0 + (1.0 - rigid) * voice * 0.055 * sin(position.y * 26.0 - time * 17.0);
  vec4 v = modelViewMatrix * vec4((m * vec4(p, 1.0)).xyz - base, 1.0);
  vNormal = normalize(normalMatrix * mat3(m) * normal);
  vView = normalize(-v.xyz);
  gl_Position = projectionMatrix * v;
}`;

const castFragment = /* glsl */ `
${palette}
uniform float rigid;
uniform vec2 gaze;
uniform vec2 eye;
uniform float smile;
uniform float brow;
uniform vec3 accent;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 n = normalize(vNormal);
  float rim = 1.0 - abs(dot(n, normalize(vView)));
  float line = smoothstep(0.47, 0.62, rim);
  float h = vLocal.y;
  float source = exp(-max(h - 0.166, 0.0) * 3.0);
  float lit = 0.5 + 0.5 * dot(n.xy, normalize(vec2(-0.45, 0.9)));
  vec3 edge = mix(gold, hot, lit);
  vec3 colour = mix(deep, shade, min(1.0, 0.12 + 0.77 * rim + 0.7 * source));
  float alpha = mix(0.91, 0.7, night);
  vec3 extra = gold * (rim + line) * (0.14 + 0.6 * night);
  if (rigid < 0.5) {
    float a = atan(vLocal.x, vLocal.z / 0.59);
    float band = smoothstep(1.294, 1.3, h - 0.032 * abs(sin(a))) * (1.0 - smoothstep(1.35, 1.36, h));
    float rib = abs(sin(6.0 * a));
    float pleat = (1.0 - smoothstep(0.04, 0.15 + fwidth(rib), rib)) * smoothstep(0.27, 0.38, h) * (1.0 - smoothstep(0.82, 1.25, h));
    float echo = voice * pow(0.5 + 0.5 * cos(h * 24.0 - time * 17.0), 6.0);
    colour = mix(colour, accent, 0.48 * pleat + 0.35 * echo);
    // A dial at the throat mirrors the instrument under his feet.
    vec2 d = vec2(vLocal.x, h - 1.238);
    float radius = length(d);
    float sun = 1.0 - smoothstep(0.016, 0.021, radius);
    float orbit = 1.0 - smoothstep(0.002, 0.005, abs(radius - 0.042));
    float disc = (sun + orbit) * smoothstep(0.02, 0.06, vLocal.z);
    colour = mix(colour, hot, band);
    colour = mix(colour, accent, disc);
    extra += accent * (0.45 + 0.65 * voice) * disc;
    colour = mix(colour, edge, line);
    alpha = mix(alpha, 1.0, max(band, line));
  } else {
    vec2 vFlat = vLocal.xy;
    float hair = smoothstep(0.153, 0.158, h - 0.69 * (vLocal.z - 0.067));
    colour = mix(mix(hot, gold, rim), colour, hair);
    colour = mix(colour, mix(shade, edge, night), line);
    alpha = 0.98;
    vec3 ink = deep * 0.42;
    float seen = smoothstep(0.0, 0.024, vLocal.z);
    vec2 q = vFlat - gaze;
    q.x = abs(q.x) - 0.0275;
    q.y -= 0.088;
    vec2 r = eye;
    float ball = (length(q / r) - 1.0) * min(r.x, r.y);
    vec2 archPoint = q + vec2(0.0, 0.006);
    float arc = max(abs(length(archPoint) - 0.0135) - 0.0042, -archPoint.y - 0.001);
    ball = mix(ball, arc, smile);
    float shine = smoothstep(0.0008, -0.0008, ball) * seen;
    float glint = smoothstep(0.0008, -0.0008, length((q - r * vec2(-0.25, 0.42)) * vec2(1.0, 0.85)) - r.x * 0.36) * (1.0 - smile) * smoothstep(0.006, 0.01, r.y);
    vec2 b = vFlat - gaze * 0.6;
    float across = abs(b.x) - 0.0285;
    float arch = b.y - brow - 0.1215 + 11.0 * across * across + 0.1 * across;
    float ridge = max(abs(arch) - 0.0021 + 0.0014 * smoothstep(0.003, 0.0145, abs(across)), abs(across) - 0.0145);
    float strip = smoothstep(0.0008, -0.0008, ridge) * seen;
    colour = mix(colour, mix(ink, deep, 0.5), strip * 0.9);
    colour = mix(colour, mix(ink, hot, glint), shine);
    extra *= 1.0 - max(shine * (1.0 - glint), strip);
    {
      // A nose and the beginning of a smile, one stroke each.
      vec2 m = b - vec2(-0.003, 0.0);
      float nose = max(abs(m.x + 0.06 * (m.y - 0.08)) - 0.0012, abs(m.y - 0.071) - 0.013);
      nose = min(nose, max(abs(m.y - 0.058 - 0.2 * m.x) - 0.0012, abs(m.x - 0.004) - 0.0035));
      float curl = b.y - 0.0325 - 14.0 * b.x * b.x - 0.12 * b.x;
      nose = min(nose, max(abs(curl) - 0.0013, abs(b.x - 0.001) - 0.0125));
      colour = mix(colour, mix(ink, deep, 0.7), smoothstep(0.0008, -0.0008, nose) * seen * 0.8);
    }
  }
  gl_FragColor = vec4((colour * alpha + extra) * level, alpha * min(level, 1.0));
  #include <colorspace_fragment>
}`;

/** A sleeve: a flattened tube bent at the elbow in the shader. */
const sleeveVertex = /* glsl */ `
attribute vec2 round;
attribute float along;
uniform vec3 shoulder;
uniform vec3 elbow;
uniform vec3 wrist;
uniform vec3 front;
uniform vec3 base;
uniform float stout;
varying vec3 vNormal;
varying vec3 vView;
varying float vAlong;
varying float vUp;
void main() {
  float upper = distance(shoulder, elbow), fore = distance(elbow, wrist);
  vec3 a = (elbow - shoulder) / upper, b = (wrist - elbow) / fore;
  float l = along * (upper + fore);
  float r = 0.075 * stout;
  vec3 centre, heading;
  float k = clamp((l - upper + r) / (2.0 * r), 0.0, 1.0);
  if (k <= 0.0) centre = shoulder + a * l;
  else if (k >= 1.0) centre = elbow + b * (l - upper);
  else centre = mix(mix(elbow - a * r, elbow, k), mix(elbow, elbow + b * r, k), k);
  heading = normalize(mix(a, b, k));
  vec3 side = normalize(cross(heading, front) + vec3(1e-5, 0.0, 0.0));
  vec3 out_ = cross(side, heading);
  float width = mix(0.043, 0.029, smoothstep(0.0, 0.95, along)) * sqrt(clamp(along * 14.0 + 0.12, 0.0, 1.0));
  width += 0.004 * smoothstep(0.885, 0.9, along);
  width *= stout;
  float deep = width * 0.62;
  vec3 p = centre + side * round.x * width + out_ * round.y * deep;
  vNormal = normalize(normalMatrix * (side * round.x * deep + out_ * round.y * width));
  vec4 v = modelViewMatrix * vec4(p - base, 1.0);
  vView = normalize(-v.xyz);
  vAlong = along;
  vUp = p.y;
  gl_Position = projectionMatrix * v;
}`;
const sleeveFragment = /* glsl */ `
${palette}
varying vec3 vNormal;
varying vec3 vView;
varying float vAlong;
varying float vUp;
void main() {
  vec3 n = normalize(vNormal);
  float facing = abs(dot(n, normalize(vView)));
  float rim = 1.0 - facing;
  // The shoulder melts into the robe, so there is no seam there.
  float clear_ = smoothstep(0.05, 0.2, vAlong);
  float line = smoothstep(0.37, 0.46, rim) * clear_;
  float warm = smoothstep(0.02, 0.5, rim) * clear_;
  float lit = 0.5 + 0.5 * dot(n.xy, normalize(vec2(-0.45, 0.9)));
  vec3 colour = mix(deep, shade, 0.3 + 0.7 * warm);
  float alpha = mix(0.86, 0.62, night) * smoothstep(0.0, 0.16, vAlong);
  float cuff = smoothstep(0.888, 0.894, vAlong);
  colour = mix(colour, mix(gold, hot, 0.62) * mix(1.0, 0.86, night), cuff);
  alpha = mix(alpha, 0.97, cuff);
  vec3 edge = mix(gold * 0.8, hot, lit * 0.85);
  colour = mix(colour, edge, line);
  alpha = mix(alpha, 1.0, line);
  vec3 extra = gold * warm * (0.05 + 0.36 * night) + edge * line * 0.35 * night;
  gl_FragColor = vec4((colour * alpha + extra) * level, alpha * min(level, 1.0));
  #include <colorspace_fragment>
}`;

const flatVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
/** The dial he stands on, drawn on the floor in light: the hours, and the hand that points. */
const dialFragment = /* glsl */ `
uniform vec3 gold;
uniform vec3 accent;
uniform float night;
uniform float level;
uniform float hour;
uniform float hand;
uniform float pool;
varying vec2 vUv;
const float TAU = 6.2831853;
void main() {
  vec2 p = (vUv - 0.5) * 1.16;
  float r = length(p);
  float a = atan(p.x, p.y) / TAU;
  float mark = abs(fract(a * 24.0 + 0.5) - 0.5) / 24.0 * TAU * r;
  float long_ = step(abs(fract(a * 6.0 + 0.5) - 0.5), 0.13);
  float tick = smoothstep(0.0036, 0.0018, mark) * smoothstep(0.0, 0.004, r - mix(0.232, 0.212, long_)) * smoothstep(0.0, 0.004, 0.262 - r);
  tick = max(tick, smoothstep(0.0032, 0.0014, abs(r - 0.274)));
  float off = abs(fract(a - hour + 0.5) - 0.5) * TAU;
  float near = exp(-off * off * 14.0);
  float point = smoothstep(0.004, 0.0, off * r - 0.026 * smoothstep(0.54, 0.29, r)) * smoothstep(0.286, 0.292, r) * smoothstep(0.52, 0.42, r) * step(off, 1.0);
  float glow_ = exp(-r * r * 13.0) * smoothstep(0.56, 0.3, r) * pool;
  float ink = max(tick * (0.5 + 0.5 * near), point * hand);
  vec3 colour = mix(gold, accent, near);
  float alpha = ink * mix(0.8, 0.72, night) * min(level, 1.0);
  gl_FragColor = vec4(colour * (ink * mix(0.85, 1.0, night) + glow_ * (0.1 + 0.42 * night)) * level, alpha);
  #include <colorspace_fragment>
}`;

/** The path of his bow, left in the air: an arc with its minutes marked. */
const arcFragment = /* glsl */ `
uniform vec3 accent;
uniform float drawn;
uniform float level;
uniform float night;
varying vec2 vUv;
void main() {
  float u = vUv.x, v = abs(vUv.y - 0.5) * 2.0;
  float shown = smoothstep(drawn, drawn - 0.03, u) * smoothstep(0.0, 0.12, u);
  float head = exp(-max(drawn - u, 0.0) * 9.0);
  float line = exp(-v * v * 60.0);
  float mark = smoothstep(0.12, 0.05, abs(fract(u * 15.0) - 0.5)) * smoothstep(0.62, 0.5, v);
  float a = min(1.0, shown * max(line, mark * 0.8) * (0.6 + 0.6 * head));
  float haze = shown * exp(-v * v * 5.0) * 0.16 * (0.5 + night);
  gl_FragColor = vec4(accent * (a * mix(0.86, 1.1, night) + haze * mix(0.3, 1.0, night)) * level, min(1.0, a * mix(1.0, 0.3, night) * level));
  #include <colorspace_fragment>
}`;

// ── Solid parts ────────────────────────────────────────────────────────────────────────────

const loose = (g: BufferGeometry) => {
  g.deleteAttribute('uv');
  if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
  return g;
};
const fuse = (...parts: BufferGeometry[]) => mergeGeometries(parts.map(loose))!;
const lathe = (profile: [number, number][], segments = 72) =>
  new LatheGeometry(profile.map((p) => new Vector2(...p)), segments);
const hoop = (r: number, thickness: number, y: number) => new TorusGeometry(r, thickness, 10, 72).rotateX(PI / 2).translate(0, y, 0);

/** A dress glove. Fingers along +y, the back of the hand toward +z, the thumb toward +x. */
function glove(curl: number): BufferGeometry {
  const parts: BufferGeometry[] = [new SphereGeometry(1, 28, 20).scale(0.0245, 0.031, 0.0125).translate(0, 0.036, 0)];
  const up = new Vector3(0, 1, 0);
  const bone = (from: Vector3, to: Vector3, r: number) => {
    const along = to.clone().sub(from), length = along.length();
    parts.push(
      new CapsuleGeometry(r, length, 6, 14)
        .applyQuaternion(new Quaternion().setFromUnitVectors(up, along.normalize()))
        .translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2),
    );
  };
  const finger = (x: number, y: number, splay: number, length: number, bend: number, r: number) => {
    const at = new Vector3(x, y, 0);
    let tilt = bend * 0.35;
    for (let i = 0; i < 3; i++) {
      const next = at.clone().add(new Vector3(sin(splay) * cos(tilt), cos(splay) * cos(tilt), -sin(tilt)).multiplyScalar(length * [0.44, 0.32, 0.24][i]));
      bone(at, next, r * (1 - 0.09 * i));
      at.copy(next);
      tilt += bend;
    }
  };
  finger(0.0165, 0.058, 0.07, 0.056, curl * 0.55, 0.0082);
  finger(0.0052, 0.062, 0.02, 0.062, curl * 0.85, 0.0085);
  finger(-0.006, 0.06, -0.04, 0.057, curl * 1.05, 0.0082);
  finger(-0.0165, 0.054, -0.12, 0.045, curl * 1.2, 0.0074);
  finger(0.018, 0.024, 0.72, 0.05, 0.12 + curl * 0.3, 0.0088);
  // A rolled cuff.
  parts.push(
    lathe(
      [
        [0, 0.001],
        [0.014, 0],
        [0.0225, -0.003],
        [0.0245, 0.003],
        [0.022, 0.0085],
        [0.0195, 0.012],
        [0.021, 0.03],
      ],
      32,
    ).scale(1, 1, 0.72),
  );
  return fuse(...parts);
}

export function gnomon(): Candidate {
  const root = new Group();
  const figure = new Group();
  root.add(figure);
  const wear = (parent: Group, material: Material, ...parts: BufferGeometry[]) => {
    const m = new Mesh(parts.length > 1 ? fuse(...parts) : parts[0], material);
    parent.add(m);
    return m;
  };

  const ember = new Color(TONE.bronze).lerp(new Color(TONE.gilt), 0.2).getHex();
  const brass = finish(TONE.brass, 0.3, 0.74, ember, 0);
  brass.color.lerp(new Color(TONE.gilt), 0.6);
  brass.envMapIntensity = 1.5;
  const trim = finish(TONE.gilt, 0.2, 0.78, ember, 0);
  const bronze = finish(TONE.bronze, 0.4, 0.55, ember, 0);
  const mouth = finish(TONE.light, 0.4, 0, TONE.light, 1);
  const kid = finish(TONE.lightHot, 0.52, 0, TONE.light, 0.2);

  // ── The pin ────────────────────────────────────────────────────────────────────────────
  wear(
    root,
    brass,
    lathe([
      [0, 0],
      [0.158, 0],
      [0.166, 0.004],
      [0.168, 0.012],
      [0.163, 0.02],
      [0.152, 0.024],
      [0.118, 0.027],
      [0.112, 0.032],
      [0.108, 0.04],
      [0.094, 0.054],
      [0.081, 0.076],
      [0.076, 0.1],
      [0.078, 0.122],
      [0.088, 0.136],
      [0.094, 0.144],
      [0.094, 0.153],
      [0.088, 0.158],
      [0.062, 0.159],
      [0.058, 0.156],
      [0.056, 0.148],
    ]),
  );
  // Hours cut into the foot of it.
  wear(
    root,
    bronze,
    ...Array.from({ length: 24 }, (_, i) => {
      const a = (i * TAU) / 24, big = i % 6 === 0;
      return new CylinderGeometry(big ? 0.0036 : 0.0022, big ? 0.0036 : 0.0022, big ? 0.028 : 0.018, 8)
        .rotateX(PI / 2)
        .scale(1, 0.5, 1)
        .translate(0, 0.0258, 0.136)
        .rotateY(a);
    }),
    lathe([
      [0, 0.142],
      [0.057, 0.142],
    ]),
  );
  wear(root, trim, hoop(0.0785, 0.0042, 0.112), hoop(0.114, 0.003, 0.03), hoop(0.094, 0.0032, 0.1485));
  wear(
    root,
    mouth,
    lathe([
      [0.05, 0.146],
      [0.05, 0.15],
      [0.044, 0.152],
      [0, 0.152],
    ]),
  );
  const well = glow(TONE.light, 0.36, 0.5);
  well.position.y = FOOT + 0.01;
  root.add(well);

  // ── The hat, which is the cap of the pin ───────────────────────────────────────────────
  const hat = new Group();
  root.add(hat);
  wear(
    hat,
    brass,
    lathe([
      [0.054, 0.002],
      [0.09, -0.003],
      [0.106, 0.001],
      [0.11, 0.006],
      [0.107, 0.0105],
      [0.092, 0.0085],
      [0.092, 0.017], [0.082, 0.025], [0.025, 0.026], [0.018, 0.036], [0, 0.036],
    ]),
  );
  wear(
    hat, trim,
    hoop(0.1085, 0.0036, 0.0055),
    hoop(0.081, 0.0026, 0.025),
    ...Array.from({ length: 24 }, (_, i) =>
      new CylinderGeometry(0.0016, 0.0016, i % 3 ? 0.009 : 0.024, 6)
        .rotateX(PI / 2).translate(0, 0.026, i % 3 ? 0.07 : 0.062).rotateY((i * TAU) / 24),
    ),
  );
  wear(hat, bronze, hoop(0.093, 0.003, 0.014), lathe([[0.055, 0.002], [0, 0.002]]));
  const spark = glow(TONE.amber, 0.4, 0);
  figure.add(spark);
  // One small lit stone: the question he has been keeping under his hat.
  const amberStar = finish(TONE.amber, 0.35, 0, TONE.amber, 1.1);
  const star = new Mesh(
    (() => {
      // Cut with eight sides and a girdle, long enough to read as a light and not a pin.
      const g = lathe([
        [0, -0.042],
        [0.0235, -0.003],
        [0.0235, 0.003],
        [0, 0.042],
      ], 8).toNonIndexed();
      g.computeVertexNormals();
      return g;
    })(),
    amberStar,
  );
  figure.add(star);

  // ── The valet ──────────────────────────────────────────────────────────────────────────
  const shared: Record<string, IUniform> = {
    gold: { value: new Color(TONE.light) },
    hot: { value: new Color(TONE.lightHot) },
    shade: { value: new Color(TONE.brass).lerp(new Color(TONE.gilt), 0.75) },
    deep: { value: new Color(TONE.bronze) },
    accent: { value: new Color(TONE.light) },
    night: { value: 0 },
    level: { value: 1 },
    voice: { value: 0 },
    time: { value: 0 },
  };
  const spine = Array.from({ length: JOINTS }, () => new Matrix4());
  const headPose = new Matrix4();
  const faceUniforms = {
    gaze: { value: new Vector2() },
    eye: { value: new Vector2(0.008, 0.0135) },
    smile: { value: 0 },
    brow: { value: 0 },
  };
  const projection = (shape: BufferGeometry, rigid: number) => {
    const material = new ShaderMaterial({
      uniforms: {
        ...shared,
        ...faceUniforms,
        spine: { value: spine },
        own: { value: headPose },
        rigid: { value: rigid },
        base: { value: new Vector3(0, 1, rigid * 0.004) },
      },
      vertexShader: castVertex,
      fragmentShader: castFragment,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
    // Sort at the same origin as the sleeves. The shader places the vertices.
    shape.boundingSphere = new Sphere(new Vector3(), 2);
    const mesh = new Mesh(shape, material);
    mesh.position.copy(material.uniforms.base.value);
    mesh.frustumCulled = false;
    figure.add(mesh);
    return mesh;
  };
  const light = [
    projection(contour([
      [0.046, FOOT], [0.065, 0.231], [0.102, 0.296], [0.174, 0.346],
      [0.157, 0.54], [0.125, 0.81], [0.114, 1.008], [0.153, 1.17],
      [0.169, 1.294], [0.144, 1.33], [0.048, 1.374], [0.038, 1.443],
    ], 0.59), 0),
    projection(contour([
      [0, -0.014], [0.032, -0.005], [0.058, 0.025], [0.074, 0.075],
      [0.076, 0.128], [0.062, 0.17], [0.035, 0.188], [0, 0.193],
    ], 0.94), 1),
  ];

  const aura = glow(TONE.light, 0.53);
  figure.add(aura);
  const sleeve = (() => {
    const ROWS = 44, SIDES = 22;
    const round: number[] = [], along: number[] = [], index: number[] = [];
    for (let j = 0; j <= ROWS; j++)
      for (let i = 0; i <= SIDES; i++) {
        const a = (i / SIDES) * TAU;
        round.push(cos(a), sin(a));
        along.push(j / ROWS);
        if (i < SIDES && j < ROWS) {
          const n = j * (SIDES + 1) + i, m = n + SIDES + 1;
          index.push(n, m, n + 1, n + 1, m, m + 1);
        }
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(along.length * 3), 3));
    g.setAttribute('round', new BufferAttribute(new Float32Array(round), 2));
    g.setAttribute('along', new BufferAttribute(new Float32Array(along), 1));
    g.setIndex(index);
    g.boundingSphere = new Sphere(new Vector3(), 2);
    return g;
  })();
  const relaxed = glove(0.42), gripping = glove(0.95);
  const UPPER = 0.236, FORE = 0.232;
  const arms = [-1, 1].map((s) => {
    const uniforms = {
      ...shared,
      shoulder: { value: new Vector3() },
      elbow: { value: new Vector3() },
      wrist: { value: new Vector3() },
      front: { value: new Vector3(0, 0, 1) },
      base: { value: new Vector3() },
      stout: { value: 1 },
    };
    const mesh = new Mesh(
      sleeve,
      new ShaderMaterial({
        uniforms,
        vertexShader: sleeveVertex,
        fragmentShader: sleeveFragment,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
      }),
    );
    mesh.frustumCulled = false;
    figure.add(mesh);
    const hand = new Group();
    figure.add(hand);
    const open = wear(hand, kid, relaxed), grip = wear(hand, kid, gripping);
    return { side: s, uniforms, mesh, hand, open, grip, at: new Vector3(), aim: new Vector3(), back: new Vector3() };
  });
  light.push(...arms.map((a) => a.mesh));

  // ── The path of the bow ────────────────────────────────────────────────────────────────
  const arcUniforms = { ...shared, accent: { value: new Color(TONE.mint) }, drawn: { value: 0 }, level: { value: 0 } };
  const ARC = 0.71;
  const arc = new Mesh(
    (() => {
      const g = new PlaneGeometry(1, 1, 60, 1);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) + 0.5, r = ARC + p.getY(i) * 0.075;
        const a = lerp(-0.62, 0.91, u);
        p.setXYZ(i, r * sin(a), r * cos(a), 0);
      }
      return g;
    })(),
    new ShaderMaterial({
      uniforms: arcUniforms,
      vertexShader: flatVertex,
      fragmentShader: arcFragment,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  arc.frustumCulled = false;
  arc.position.set(0, 1.005, 0);
  figure.add(arc);

  const dialUniforms = { ...shared, level: { value: 1 }, hour: { value: 0.1 }, hand: { value: 1 }, pool: { value: 1 } };
  const dial = new Mesh(
    new PlaneGeometry(1.16, 1.16),
    new ShaderMaterial({
      uniforms: dialUniforms,
      vertexShader: flatVertex,
      fragmentShader: dialFragment,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  dial.rotation.x = -PI / 2;
  dial.position.y = 0.006;
  dial.renderOrder = -1;
  root.add(dial);

  // ── Acting ─────────────────────────────────────────────────────────────────────────────
  // Where each hand goes, measured on him standing straight. Then where the fingers point, and
  // which way the back of the hand faces. The first of each pair is his right hand.
  const PLACE: [Seven<Triple>, Seven<Triple>] = [
    [
      [-0.03, 1.035, 0.105],
      [-0.165, 1.43, 0.03],
      [-0.052, 1.262, 0.13],
      [-0.36, 1.2, 0.15],
      [-0.323, 1.55, 0.118],
      [-0.08, 1.166, 0.15],
      [-0.16, 0.9, 0.02],
    ],
    [
      [0.04, 1.0, -0.1],
      [0.04, 1.0, -0.1],
      [-0.05, 1.11, 0.11],
      [0.03, 1.035, 0.105],
      [0.04, 1.0, -0.1],
      [0.33, 1.3, -0.1],
      [0.16, 0.9, 0.02],
    ],
  ];
  const POINT: [Seven<Triple>, Seven<Triple>] = [
    [
      [1, 0.08, 0.1],
      [0.16, 1, 0],
      [0.42, 1, -0.1],
      [-0.85, 0.3, 0.45],
      [0.15, 1, 0],
      [0.9, 0.35, 0.1],
      [0, -1, 0],
    ],
    [
      [-1, 0.1, 0],
      [-1, 0.1, 0],
      [-1, 0.15, 0.1],
      [-1, 0.08, 0.1],
      [-1, 0.1, 0],
      [0.9, 0.35, -0.2],
      [0, -1, 0],
    ],
  ];
  const BACK: [Seven<Triple>, Seven<Triple>] = [
    [
      [0, 0, 1],
      [-0.75, 0, -0.65],
      [-0.4, 0, 1],
      [0.1, -1, 0.3],
      [-0.3, 0, 1],
      [0, 0, 1],
      [-1, 0, 0.3],
    ],
    [
      [0, 0, -1],
      [0, 0, -1],
      [0, 0, 1],
      [0, 0, 1],
      [0, 0, -1],
      [0, 1, 0.4],
      [1, 0, 0.3],
    ],
  ];

  const gold = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const cast = new Follow(1, 0.13);
  const tall = new Spring(1, 90, 12);
  const sideways = new Spring(0, 70, 11);
  const forward = new Spring(0, 70, 11);
  const trail = new Spring(0, 60, 8);
  const nod = new Spring(0, 110, 14);
  const tilt = new Spring(0, 110, 14);
  const turnTo = new Follow(0, 0.13);
  const headTurn = new Follow(0, 0.08);
  const doff = new Spring(0, 85, 12);
  const voice = new Follow(0, 0.04);
  const HOUR = 0.415;
  const hourTo = new Follow(HOUR, 0.1);
  const euler = new Euler();
  const quaternion = new Quaternion();
  const point = new Vector3(), step = new Vector3(), scale = new Vector3(), one = new Vector3(1, 1, 1);
  const chest = new Matrix4(), work = new Matrix4(), crown = new Matrix4(), held = new Matrix4();
  const x = new Vector3(), y = new Vector3(), z = new Vector3(), pole = new Vector3();
  const pa = new Vector3(), pb = new Vector3(), qa = new Quaternion(), qb = new Quaternion();
  let mood: Mood = 'idle';
  let since = 10;

  /** The matrix that carries a point of him, drawn standing straight, to where it is now. */
  function frameAt(height: number, out: Matrix4) {
    const at = clamp((height - FOOT) / (NECK - FOOT), 0, 1) * (JOINTS - 1);
    const i = min(JOINTS - 2, Math.floor(at)), k = at - i;
    const a = spine[i].elements, b = spine[i + 1].elements, o = out.elements;
    for (let n = 0; n < 16; n++) o[n] = lerp(a[n], b[n], k);
    return out;
  }

  return {
    root,
    update(frame) {
      const { weight: w, night } = frame;
      const still = frame.reduced;
      const dt = still ? 0 : frame.dt;
      const t = still ? 0.8 : frame.time;
      const alive = still ? 0 : 1;
      if (frame.mood !== mood) {
        mood = frame.mood;
        since = 0;
      } else since += frame.dt;
      if (still || frame.dt <= 0) since = 10;
      const ask = w['needs-you'], yes = w.approved, think = w.thinking, hear = w.listening, talk = w.speaking;
      const v = still ? 0.4 * talk : voice.to(frame.voice * talk, dt);
      const beat = still ? 0 : frame.beat;
      const breath = alive * sin(t * 1.35);

      // How far out of the pin he is. Leaving, and being dismissed, are the same fold.
      const p = clamp(frame.presence, 0, 1);
      const here = cast.to(mood === 'unbound' ? 0 : 1, dt) * p;
      const grown = smooth(0.06, 0.92, here);
      const swing = (1 - smooth(0.04, 0.78, here)) * 1.25;

      // ── Bend him.
      const height = tall.to(per(w, 1, 0.97, 0.76, 1.045, 1, 1, 1) + 0.02 * v + 0.012 * breath * (w.idle + ask) + 0.015 * beat * (talk + ask) - 0.03 * ask * sin(PI * smooth(0, 0.22, since)) - 0.05 * beat * think, dt);
      const bow = mood === 'approved'
        ? smooth(0.11, 0.49, since) - 0.17 * sin(PI * smooth(0, 0.2, since))
        : 1;
      const lean = sideways.to(per(w, 0.05, -0.27, 0.06, -0.05, 0.06, 0.34 * bow, 0) + 0.02 * w.idle * breath, dt);
      const fore = forward.to(per(w, 0.02, 0.245, 0.03, -0.03, 0.05, 0.58 * bow, 0) + 0.12 * frame.look.pitch * (1 - w.unbound), dt);
      const drag = trail.to(clamp(-frame.travel.x * 0.14 * alive, -0.16, 0.16), dt);
      const yaw = turnTo.to(frame.look.yaw * 0.45 + per(w, 0.12, -0.1, 0.2, 0, -0.06, 0.08, 0), dt);
      const wide = lerp(0.3, 1, smooth(0, 0.5, grown)) * (1 + 0.34 * (1 - min(1, height)));
      point.set(0, FOOT, 0);
      const ds = ((NECK - FOOT) / (JOINTS - 1)) * height * grown;
      for (let i = 0; i < JOINTS; i++) {
        const k = i / (JOINTS - 1);
        const waist = smooth(0.46, 0.84, k), low = smooth(0, 0.5, k);
        // The hips go the other way, so that his weight stays over the pin.
        const a = lean * (1.35 * waist - 0.42 * low * (1 - waist)) + drag * (0.3 + 0.7 * k) + swing;
        const f = fore * (1.3 * waist - 0.22 * low * (1 - waist)) + clamp(frame.travel.z * -0.12 * alive, -0.15, 0.15) * k;
        euler.set(f, yaw * (0.25 + 0.75 * k), -a, 'ZYX');
        quaternion.setFromEuler(euler);
        if (i > 0) point.addScaledVector(step.set(0, 1, 0).applyQuaternion(quaternion), ds);
        scale.set(wide, max(0.0001, height * grown), wide);
        spine[i].compose(point, quaternion, scale);
        // Measured from the height on the pattern that this joint sits at.
        work.makeTranslation(0, -(FOOT + (NECK - FOOT) * k), 0);
        spine[i].multiply(work);
      }

      // ── Head.
      const headYaw = headTurn.to(frame.look.yaw * 0.5 + per(w, -0.06, 0.05, -0.34, 0, 0.02, -0.1, 0) + 0.12 * talk * alive * sin(t * 1.7), dt);
      const headNod = nod.to(per(w, -0.02, -0.34, 0.02, -0.06, 0.02, -0.3 * bow, 0.3) + frame.look.pitch * 0.4 + 0.07 * v * sin(t * 5.2) + 0.12 * beat * hear, dt);
      const headTilt = tilt.to(per(w, 0.03, -0.16, 0.14, 0.04, 0.12, 0.05, 0) + 0.02 * breath * w.idle, dt);
      frameAt(NECK, headPose);
      headPose.decompose(pa, qa, scale);
      const skull = 1.2 * lerp(0.35, 1, smooth(0, 0.6, grown));
      pa.set(0, NECK + 0.014, 0).applyMatrix4(frameAt(NECK, work));
      qa.multiply(qb.setFromEuler(euler.set(headNod, headYaw, -headTilt, 'YXZ')));
      headPose.compose(pa, qa, scale.set(skull * (0.5 + 0.5 * wide), skull * lerp(1, height, 0.4), skull * (0.5 + 0.5 * wide)));

      // ── Hands and sleeves.
      frameAt(1.2, chest);
      chest.decompose(pa, qa, scale);
      const wave = alive * sin(t * 2.6);
      // The hand goes to the brim first, and only then does the hat leave his head.
      const hold = min(1, ask + yes);
      const off = clamp(doff.to(smooth(0.4, 0.8, hold), dt), 0, 1.1);
      const fetch = smooth(0, 0.45, hold) * (1 - clamp(off, 0, 1));
      const small = smooth(0.12, 0.75, grown);
      for (let n = 0; n < 2; n++) {
        const arm = arms[n], s = arm.side, u = arm.uniforms;
        blend(w, PLACE[n], arm.at);
        blend(w, POINT[n], arm.aim);
        blend(w, BACK[n], arm.back);
        if (n === 0) {
          arm.at.y += 0.09 * v + 0.012 * wave * talk + 0.012 * wave * ask + 0.015 * beat * ask;
          arm.at.x -= 0.05 * v + 0.05 * beat * talk;
          arm.at.y += 0.01 * think * alive * max(0, sin(t * 6)) * (sin(t * 0.9) > 0 ? 1 : 0);
        } else arm.at.y += 0.012 * wave * yes;
        // On a shortened man the hands still have to reach the face.
        u.shoulder.value.set(s * 0.133, 1.298, 0).applyMatrix4(frameAt(1.298, work));
        u.wrist.value.copy(arm.at).applyMatrix4(arm.at.y > 1.3 ? frameAt(NECK, work) : chest);
        if (n === 0) {
          u.wrist.value.lerp(step.set(-0.092, 0.105, 0.024).applyMatrix4(headPose), fetch);
          // Out and round on the way down to his heart, clear of his face.
          const round = yes * sin(PI * clamp(off, 0, 1));
          u.wrist.value.x -= 0.24 * round;
          u.wrist.value.z += 0.08 * round;
        }
        // Leave room for the fingertips and the dial when leaning into travel.
        const radius = Math.hypot(u.wrist.value.x, u.wrist.value.z);
        const reachLimit = n === 0 ? 0.447 - 0.043 * hold : 0.446;
        if (radius > reachLimit) {
          u.wrist.value.x *= reachLimit / radius;
          u.wrist.value.z *= reachLimit / radius;
        }
        u.stout.value = max(small, 0.01);
        const reach = (UPPER + FORE) * lerp(0.02, 1, small);
        step.subVectors(u.wrist.value, u.shoulder.value);
        const far = min(step.length(), reach * 0.985);
        step.normalize();
        u.wrist.value.copy(u.shoulder.value).addScaledVector(step, far);
        const half = UPPER * (reach / (UPPER + FORE)), rest = reach - half;
        const run = clamp((far * far + half * half - rest * rest) / (2 * max(far, 1e-3)), -half, half);
        // Elbows out and down, never through the robe.
        pole.set(s * 1, -0.75, n === 0 ? -0.1 - 0.3 * talk : -0.35 + 0.5 * think).applyQuaternion(qa);
        pole.addScaledVector(step, -pole.dot(step)).normalize();
        u.elbow.value.copy(u.shoulder.value).addScaledVector(step, run).addScaledVector(pole, sqrt(max(0, half * half - run * run)));
        u.front.value.set(0, 0, 1).applyQuaternion(qa);
        // In front of him, or behind, and on its own side.
        const depth = clamp((arm.at.z - 0.0) * 1.2, -0.07, 0.07);
        u.base.value.set(s * 0.11, 1, depth);
        arm.mesh.position.copy(u.base.value);
        arm.hand.position.copy(u.wrist.value);
        y.copy(arm.aim).normalize().applyQuaternion(qa);
        z.copy(arm.back).applyQuaternion(qa);
        z.addScaledVector(y, -z.dot(y)).normalize();
        x.crossVectors(y, z);
        work.makeBasis(x, y, z);
        arm.hand.quaternion.setFromRotationMatrix(work);
        const size = 1.18 * smooth(0.35, 0.8, grown);
        arm.hand.visible = size > 0.02;
        arm.hand.scale.set(s * size, size, size);
        const holding = n === 0 && ask + yes > 0.5;
        arm.grip.visible = holding;
        arm.open.visible = !holding;
      }

      // ── The hat: on his head, in his hand, or shut on the pin.

      crown.copy(headPose).multiply(work.makeTranslation(0, 0.165, -0.003));
      crown.multiply(work.makeRotationFromEuler(euler.set(-0.1, 0, 0.1)));
      crown.decompose(pa, qa, scale);
      const hand = arms[0].hand;
      held.compose(hand.position, hand.quaternion, one);
      // Held by the brim: tipped up when he asks, flat to the heart when he bows.
      work.makeRotationFromEuler(euler.set(0.48 * ask + 1.5 * yes, 0, 0.65 * ask - 0.2 * yes));
      work.setPosition(0.02 * yes, 0.072 * ask + 0.05 * yes, 0.03 * ask - 0.02 * yes);
      held.multiply(work);
      held.decompose(pb, qb, scale);
      const taken = smooth(0, 0.39, off);
      pa.lerp(pb, taken);
      // Lift clear of the brow before the hand draws the cap down to the heart.
      const sweep = sin(PI * taken);
      pa.x -= 0.079 * sweep;
      pa.y += 0.079 * sweep;
      qa.slerp(qb, taken);
      const shut = 1 - smooth(0.0, 0.22, here);
      pb.set(0, FOOT - 0.006, 0);
      pa.lerp(pb, shut);
      qa.slerp(qb.identity(), shut);
      hat.position.copy(pa);
      hat.quaternion.copy(qa);
      hat.scale.setScalar(lerp(1.06, 0.98, shut));

      // ── Face.
      const closed = alive * smooth(0.1, 0.02, abs(((t + 0.7) % 4.6) - 2.3)) * (1 - yes);
      faceUniforms.gaze.value.set(clamp(frame.look.yaw * 0.012, -0.007, 0.007) + per(w, 0, 0, 0.006, 0, 0, 0, 0), -frame.look.pitch * 0.012 + per(w, 0, 0, 0.005, 0, 0, 0, 0));
      faceUniforms.eye.value.set(
        per(w, 0.0102, 0.0112, 0.0108, 0.0102, 0.0115, 0.0095, 0.0095),
        max(0.0014, per(w, 0.0165, 0.0185, 0.0102, 0.0165, 0.0185, 0.012, 0.002) * (1 - 0.9 * closed)),
      );
      faceUniforms.smile.value = yes;

      faceUniforms.brow.value = per(w, 0, 0.005, -0.004, 0.002, 0.007, 0.004, 0) + 0.004 * v + 0.004 * beat;

      // ── Light.
      const tint = shared.accent.value.copy(gold).lerp(amber, 0.6 * ask).lerp(mint, yes);
      shared.night.value = night;
      shared.voice.value = v;
      shared.time.value = t * alive + (still ? 0.4 : 0);
      shared.level.value = smooth(0.02, 0.25, here) * (1 + 0.12 * v + 0.12 * beat);
      aura.position.set(0, 0.092, -0.06).applyMatrix4(headPose);
      aura.material.opacity = smooth(0.1, 0.9, here) * (0.06 + 0.24 * night + 0.13 * v);
      const shown = here > 0.02;
      for (const m of light) m.visible = shown;
      for (let n = 0; n < 2; n++) arms[n].mesh.visible = small > 0.02;
      const lamp = smooth(0.02, 0.3, here);
      mouth.color.copy(tint).multiplyScalar(0.1 + 0.6 * lamp);
      mouth.emissive.copy(tint);
      mouth.emissiveIntensity = lamp * (1 + 0.5 * v);
      well.material.color.copy(tint);
      well.material.opacity = lamp * (0.22 + 0.3 * night + 0.25 * v + 0.2 * beat);
      kid.emissiveIntensity = lerp(0.14, 0.85, night) + 0.1 * beat;
      brass.emissiveIntensity = 0.76 * night * (0.25 + 0.75 * lamp);
      trim.emissiveIntensity = 0.84 * night * (0.25 + 0.75 * lamp);
      bronze.emissiveIntensity = 0.2 * night * lamp;

      // What was under the hat: the one thing that is waiting on you.
      const lift = smooth(0.35, 0.95, off) * smooth(0.3, 0.9, ask);
      spark.position.set(0, 0.17 + 0.098 * lift + 0.006 * alive * sin(t * 2.1), 0).applyMatrix4(headPose);
      star.position.copy(spark.position);
      star.visible = lift > 0.02;
      star.scale.setScalar(lift * (1 + 0.1 * alive * sin(t * 4.2)));
      star.rotation.y = alive * t * 0.9 + 0.2;
      spark.material.opacity = smooth(0.5, 1, off) * ask * (0.55 + 0.3 * alive * sin(t * 4.2));
      spark.material.color.copy(amber);

      // The hand of the dial wanders with him, and hunts round the hours when he thinks.
      const hunt = Math.floor(t / 0.3) / 24;
      if (think < 0.5) hourTo.value -= Math.round(hourTo.value - HOUR);
      else if (hunt - hourTo.value > 0.7) hourTo.value += Math.round(hunt - hourTo.value);
      dialUniforms.hour.value = still ? HOUR : hourTo.to(think > 0.5 ? hunt : HOUR + 0.006 * sin(t * 0.4), dt);
      dialUniforms.hand.value = lamp * (1 - 0.5 * yes);
      dialUniforms.pool.value = lamp * (1 + 0.7 * v);
      dialUniforms.level.value = lerp(0.16, 1, lamp);

      const drawn = mood === 'approved' ? smooth(0.1, 0.62, since) : 1;
      arc.visible = yes > 0.01;
      arc.rotation.y = -0.9 + yaw;
      arcUniforms.drawn.value = drawn * 1.04;
      arcUniforms.level.value = yes * (1 + 0.5 * beat * night);
    },
  };
}
