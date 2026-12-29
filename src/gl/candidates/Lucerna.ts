import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Points,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

/**
 * Lucerna: somebody lives in the lamp.
 *
 * The lantern is the rotunda in miniature: a gadrooned brass bowl, paired columns, four round arches and a
 * ribbed dome with an oculus that lets the light out. It hangs from its ring as if from a hand
 * you cannot see, on a spring, so everything that happens inside it moves it.
 *
 * Inside is the flame, which is a person. The figure is a distance field drawn in one shader, so
 * it is a single soft body of light however it stands. It sits on the wick-post, runs to the
 * glass to hear you, paces, holds forth, hammers on the pane and opens the door when it needs
 * you, and sleeps as an ember at the bottom. The far wall of the glass is dark, which is what
 * makes a figure of light plain to see in full sun.
 */

const { PI, sin, cos, abs, min, max, hypot, exp } = Math;
const TAU = PI * 2;
const clamp = (x: number, a: number, b: number) => min(max(x, a), b);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Smoothstep. With a above b it falls instead of rising. */
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
type Weights = Record<Mood, number>;
/** One value per mood, in the order idle, listening, thinking, speaking, needs-you, approved, unbound. */
type Seven = readonly [number, number, number, number, number, number, number];
const per = (w: Weights, v: Seven) =>
  w.idle * v[0] +
  w.listening * v[1] +
  w.thinking * v[2] +
  w.speaking * v[3] +
  w['needs-you'] * v[4] +
  w.approved * v[5] +
  w.unbound * v[6];

// ── Measures, from the heart of the lantern ────────────────────────────────────────────────
const HEART = 1.25;
const BAYS = 4;
const GLASS = 0.13;
const WALL = 0.138;
const BAY = (TAU * WALL) / BAYS;
const FLOOR = -0.152;
const SPRING = 0.031;
const RISE = 0.086;
/** The columns stand in pairs. This is half the space between two. */
const PAIR = 0.0105;
const TOP = 0.142;
const PIVOT = 0.348;
/** The figure is modelled in its own units and drawn this much larger. */
const SIZE = 1.51;
const POST = 0.042;

// ── Geometry ───────────────────────────────────────────────────────────────────────────────
const plain = (g: BufferGeometry) => {
  g.deleteAttribute('uv');
  if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
  return g;
};
const fuse = (parts: BufferGeometry[]) => mergeGeometries(parts.map(plain))!;
const lathe = (profile: [number, number][], segments = 72) =>
  new LatheGeometry(
    profile.map((p) => new Vector2(...p)),
    segments,
  );
const hoop = (r: number, tube: number, y: number) => new TorusGeometry(r, tube, 8, 96).rotateX(PI / 2).translate(0, y, 0);
const tube = (points: Vector3[], radius: number, closed = false, sides = 8) =>
  new TubeGeometry(new CatmullRomCurve3(points, closed, 'centripetal'), points.length * 3, radius, sides, closed);

/** The arcade: one curved band with four round arches cut from its lower edge. */
function arcade() {
  // The lower edge, once round: impost, arch, impost.
  const edge: [number, number][] = [];
  const top = TOP - 0.016;
  for (let k = 0; k < BAYS; k++) {
    const c = k * BAY;
    for (let i = 0; i <= 6; i++) edge.push([c - BAY / 2 + ((BAY / 2 - RISE) * i) / 6, SPRING - 0.006]);
    for (let i = 0; i <= 48; i++) edge.push([c - RISE * cos((i / 48) * PI), SPRING + RISE * sin((i / 48) * PI)]);
    for (let i = 0; i <= 6; i++) edge.push([c + RISE + ((BAY / 2 - RISE) * i) / 6, SPRING - 0.006]);
  }
  const position: number[] = [], normal: number[] = [], index: number[] = [];
  const strip = (point: (x: number, y: number, side: number) => [number, number], out: (x: number, y: number) => [number, number], flip: boolean) => {
    const base = position.length / 3;
    edge.forEach(([x, y], i) => {
      const a = x / WALL;
      const [across, up] = out(x, y);
      for (const side of [0, 1]) {
        const [r, h] = point(x, y, side);
        position.push(r * sin(a), h, r * cos(a));
        if (up === 9) normal.push(across * sin(a), 0, across * cos(a));
        else normal.push(across * cos(a), up, -across * sin(a));
      }
      if (!i) return;
      const b = base + 2 * i;
      if (flip) index.push(b - 2, b - 1, b, b - 1, b + 1, b);
      else index.push(b - 2, b, b - 1, b - 1, b, b + 1);
    });
  };
  strip((_, y, side) => [WALL + 0.0032, side ? top : y], () => [1, 9], false);
  strip((_, y, side) => [WALL - 0.0055, side ? top : y], () => [-1, 9], true);
  strip(
    (_, y, side) => [side ? WALL + 0.0032 : WALL - 0.0055, y],
    (x, y) => {
      const c = Math.round(x / BAY) * BAY;
      return y > SPRING - 0.004 ? [(c - x) / RISE, (SPRING - y) / RISE] : [0, -1];
    },
    false,
  );
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setIndex(index);
  return g;
}

/** The outline of an arch within one bay, open at the sill. */
function archway(half: number, sill: number, count = 40, r = WALL, z = 0): Vector3[] {
  const s = new Shape();
  s.moveTo(-half, sill);
  s.lineTo(-half, SPRING);
  s.absarc(0, SPRING, half, PI, 0, true);
  s.lineTo(half, sill);
  return s.getSpacedPoints(count).map((p) => new Vector3((r + z) * sin(p.x / r), p.y, (r + z) * cos(p.x / r)));
}

/** A bowl whose skin swells into rounded lobes, like the underside of a silver cup. */
function gadroon(profile: [number, number][], lobes: number, depth: number) {
  const curve = new CatmullRomCurve3(profile.map(([r, y]) => new Vector3(r, y, 0)));
  const rows = 26, round = lobes * 10;
  const position: number[] = [], index: number[] = [];
  const p = new Vector3();
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    curve.getPoint(t, p);
    const swell = depth * Math.pow(sin(PI * clamp(t * 0.94 + 0.03, 0, 1)), 0.6);
    for (let i = 0; i <= round; i++) {
      const a = (i / round) * TAU;
      const r = p.x + swell * (Math.pow(abs(cos((a * lobes) / 2)), 0.62) - 0.7);
      position.push(r * sin(a), p.y, r * cos(a));
      if (j < rows && i < round) {
        const b = j * (round + 1) + i, c = b + round + 1;
        index.push(b, b + 1, c, b + 1, c + 1, c);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A piece of the glass cylinder. `top` gives its upper edge across the arc. */
function sheet(a0: number, a1: number, columns: number, top: (a: number) => number) {
  const position: number[] = [], normal: number[] = [], index: number[] = [];
  const rows = 14;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const a = lerp(a0, a1, i / columns);
      position.push(GLASS * sin(a), lerp(FLOOR, top(a), j / rows), GLASS * cos(a));
      normal.push(sin(a), 0, cos(a));
      if (j < rows && i < columns) {
        const b = j * (columns + 1) + i, c = b + columns + 1;
        index.push(b, b + 1, c, b + 1, c + 1, c);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setIndex(index);
  return g;
}

// ── Shaders ────────────────────────────────────────────────────────────────────────────────

/** Joints of the figure, in the order the shader reads them. */
const JOINT = { pelvis: 0, chest: 1, head: 2, tuft: 3, tip: 4, elbowR: 5, handR: 6, elbowL: 7, handL: 8, kneeR: 9, footR: 10, kneeL: 11, footL: 12 };
const JOINTS = 13;

const figureVertex = /* glsl */ `
varying vec3 vAt;
varying vec3 vEye;
void main() {
  vAt = position;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const figureFragment = /* glsl */ `
uniform vec3 J[${JOINTS}];
uniform mat3 face;
uniform vec3 tint, hot, deep, ink;
uniform float heart, level, cover, size, blink, smile, mouth, halo, time, ember;
uniform vec2 gaze;
varying vec3 vAt;
varying vec3 vEye;

float join(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float limb(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-7), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
/** A little tunic, flared to a hem, as a Lar or a candle flame might wear. */
float tunic(vec3 p) {
  float s = size;
  vec3 up = J[1] - J[0];
  float tall = length(up);
  up /= tall;
  float h = dot(p - J[0], up);
  float across = length(p - J[0] - up * h);
  float k = clamp(h / tall, -0.4, 1.0);
  float wide = mix(0.0265, 0.0115, smoothstep(-0.35, 1.0, k)) * s;
  float d = (across - wide) * 0.86;
  d = max(d, h - tall);
  d = join(d, length(p - J[1]) - 0.0118 * s, 0.006 * s);
  return -join(-d, h + 0.0085 * s, 0.004 * s);
}
float body(vec3 p) {
  float s = size;
  float d = tunic(p);
  vec3 q = p - J[2];
  q.y *= 1.06;
  float head = length(q) - 0.042 * s;
  // The top of the head is a lick of flame.
  head = join(head, limb(p, J[2] + (J[3] - J[2]) * 0.62, J[3], 0.026 * s, 0.0145 * s), 0.018 * s);
  head = join(head, limb(p, J[3], J[4], 0.0145 * s, 0.0024 * s), 0.009 * s);
  d = join(d, head, 0.009 * s);
  float arms = min(limb(p, J[5], J[6], 0.0058 * s, 0.0062 * s), limb(p, J[7], J[8], 0.0058 * s, 0.0062 * s));
  arms = min(arms, min(limb(p, J[1], J[5], 0.0062 * s, 0.0058 * s), limb(p, J[1], J[7], 0.0062 * s, 0.0058 * s)));
  arms = join(arms, min(length(p - J[6]), length(p - J[8])) - 0.0088 * s, 0.006 * s);
  float legs = min(limb(p, J[9], J[10], 0.0064 * s, 0.0066 * s), limb(p, J[11], J[12], 0.0064 * s, 0.0066 * s));
  legs = min(legs, min(limb(p, J[0], J[9], 0.0078 * s, 0.0064 * s), limb(p, J[0], J[11], 0.0078 * s, 0.0064 * s)));
  legs = join(legs, min(length((p - J[10]) * vec3(1.0, 1.25, 0.85)), length((p - J[12]) * vec3(1.0, 1.25, 0.85))) - 0.0096 * s, 0.006 * s);
  return min(join(d, arms, 0.0065 * s), join(d, legs, 0.0015 * s));
}
void main() {
  vec3 dir = normalize(vAt - vEye);
  float t = 0.0, near = 1.0, d = 1.0;
  vec3 p = vAt;
  bool struck = false;
  for (int i = 0; i < 44; i++) {
    p = vAt + dir * t;
    d = body(p);
    near = min(near, d);
    if (d < 0.0004) { struck = true; break; }
    t += d * 0.92;
    if (t > 0.34) break;
  }
  // The glow it throws round itself.
  float air = exp(-max(near, 0.0) / (0.016 * size)) * halo;
  vec3 colour = tint * air * level;
  float alpha = air * 0.42 * cover;
  if (struck) {
    vec2 e = vec2(1.0, -1.0) * 0.0007;
    vec3 n = normalize(e.xyy * body(p + e.xyy) + e.yyx * body(p + e.yyx) + e.yxy * body(p + e.yxy) + e.xxx * body(p + e.xxx));
    float facing = clamp(dot(n, -dir), 0.0, 1.0);
    // Light with a body: white-hot where it faces you, honey at the turn, amber at the edge.
    float s = size;
    float worn = 1.0 - smoothstep(-0.0004, 0.0008, tunic(p));
    float high = clamp(dot(p - J[3], normalize(J[4] - J[3])) / (0.03 * s) + 0.35, 0.0, 1.0) * smoothstep(0.05, 0.035, length(p - J[3]) / s);
    vec3 edge = tint * mix(deep, vec3(1.0), 0.15);
    vec3 light = mix(tint, hot, smoothstep(0.25, 0.92, facing) * 0.92);
    light = mix(edge, light, smoothstep(0.0, 0.5, facing));
    // The tunic and the tip of the flame burn a deeper gold than the face.
    vec3 robe = mix(edge * 0.85, tint * mix(deep, vec3(1.0), 0.45), smoothstep(0.05, 0.8, facing));
    light = mix(light, robe, max(worn, high * 0.85));
    // A heart, which beats with its voice.
    vec3 c = p - (J[1] + (J[0] - J[1]) * 0.22);
    light += hot * worn * smoothstep(0.35, 1.0, facing) * exp(-dot(c, c) / (0.00012 * s * s)) * (0.35 + heart);
    light *= 0.96 + 0.1 * n.y;
    // Asleep: an ember, dull at the skin and warm underneath.
    light = mix(light, tint * vec3(0.95, 0.6, 0.36) * (0.34 + 0.62 * facing * facing) + tint * 0.6 * exp(-dot(c, c) / (0.0011 * s * s)), ember);
    float veil = 0.985 + 0.015 * sin(p.y * 900.0 - time * 5.0);
    colour = light * veil * level;
    alpha = 1.0;
    // The face: two dots and, when there is something to say, a mouth.
    vec3 q = (p - J[2]) * face / size;
    if (q.z > 0.0 && length(q) < 0.052) {
      vec2 f = q.xy - gaze;
      float px = max(fwidth(q.x), 0.0003);
      vec2 e2 = vec2(abs(f.x) - 0.0165, f.y + 0.004);
      float open = mix(0.0112, 0.0017, blink);
      float dot_ = (length(e2 / vec2(0.0068, open)) - 1.0) * min(0.0068, open);
      float arc = abs(length(e2 + vec2(0.0, 0.004)) - 0.0078) - 0.0023;
      arc = max(arc, -e2.y - 0.002);
      // Asleep, the lids are two small curves.
      float lid = max(abs(length(e2 - vec2(0.0, 0.004)) - 0.0072) - 0.0015, e2.y + 0.0005);
      float mark = mix(mix(dot_, arc, smile), lid, ember);
      // Open, it is the lower half of an oval: a mouth that is glad to be talking.
      vec2 m = vec2(f.x, f.y + 0.0165);
      float jaw = max(0.0115 * mouth, 0.0004);
      float say = max((length(m / vec2(0.0088, jaw)) - 1.0) * jaw, m.y);
      mark = min(mark, mix(1.0, say, step(0.08, mouth)));
      float shape = 1.0 - smoothstep(-px * 0.8, px * 0.8, mark);
      vec2 g = e2 - vec2(-0.002, 0.0044);
      float glint = (1.0 - smoothstep(0.0016, 0.0027, length(g))) * (1.0 - blink) * (1.0 - smile);
      colour = mix(colour, mix(ink, hot * level, glint), shape);
    }
  }
  gl_FragColor = vec4(colour, alpha);
  #include <colorspace_fragment>
}`;

const localVertex = /* glsl */ `
varying vec3 vAt;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vAt = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-p.xyz);
  gl_Position = projectionMatrix * p;
}`;

/** The far wall: smoked glass, lit by whoever is in front of it. */
const wallFragment = /* glsl */ `
uniform vec3 ink, tint, lamp;
uniform float level, fill;
varying vec3 vAt;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 away = vAt - lamp;
  float near = exp(-dot(away, away) / 0.0135);
  float low = smoothstep(0.13, -0.16, vAt.y);
  vec3 c = ink * (0.5 + 0.5 * low);
  c += tint * (0.1 * near + 0.02) * level;
  c += tint * fill * (0.3 + 0.3 * near + 0.16 * low);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** The near wall: almost nothing, except where it catches the room or somebody touches it. */
const paneFragment = /* glsl */ `
uniform vec3 tint, sky, touch;
uniform float level, fill, day, press, ripple;
varying vec3 vAt;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  float facing = clamp(dot(n, normalize(vView)), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.2);
  // Two tall windows and a thin one, reflected.
  float x = n.x;
  float lintel = smoothstep(0.122, 0.112, vAt.y) * smoothstep(-0.148, -0.13, vAt.y);
  float bars = 1.0 - 0.75 * exp(-pow((vAt.y - 0.012) / 0.0032, 2.0));
  float a = smoothstep(-0.84, -0.81, x) * smoothstep(-0.63, -0.66, x);
  float b = smoothstep(0.8, 0.82, x) * smoothstep(0.89, 0.87, x);
  float room = (a * 0.17 + b * 0.16) * lintel * bars * (0.55 + 0.45 * smoothstep(-0.15, 0.12, vAt.y));
  float shine = (room + rim * 0.24) * day;
  // Hands on the glass: a warm print, and rings that run out from a knock.
  float r = distance(vAt, touch);
  float print = exp(-r * r / 0.0011) * press * 0.2;
  float ring = exp(-pow((r - 0.02 - 0.1 * ripple) / 0.0035, 2.0)) * (1.0 - ripple) * step(0.001, ripple);
  float body = fill * (0.2 + 0.5 * rim);
  vec3 light = sky * shine + tint * (print + ring * 0.85 + rim * level * 0.35 + body);
  gl_FragColor = vec4(light, clamp(shine * 0.5 + body * 0.6 + ring * 0.4, 0.0, 0.9));
  #include <colorspace_fragment>
}`;

/** Light with a solid edge, for the seam under the dome and the oculus. */
const lampFragment = /* glsl */ `
uniform vec3 tint, hot;
uniform float level;
varying vec3 vAt;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  gl_FragColor = vec4(mix(tint * vec3(0.8, 0.55, 0.4), mix(tint, hot, 0.5 * facing), smoothstep(0.0, 0.6, facing)) * level, 1.0);
  #include <colorspace_fragment>
}`;

export function lucerna(): Candidate {
  const root = new Group();
  const nest = (parent: Object3D, y = 0) => {
    const g = new Group();
    g.position.y = y;
    parent.add(g);
    return g;
  };
  const add = <G extends BufferGeometry, M extends Material>(parent: Object3D, g: G, m: M) => {
    const mesh = new Mesh(g, m);
    parent.add(mesh);
    return mesh;
  };
  const gold = new Color(TONE.light);
  const mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);
  const hot = new Color(TONE.lightHot);

  const hand = nest(root, HEART + PIVOT);
  const swing = nest(hand);
  const lantern = nest(swing, -PIVOT);

  const gilt = finish(TONE.gilt, 0.24, 0.82, TONE.gilt, 0);
  const brass = finish(TONE.gilt, 0.4, 0.78, TONE.brass, 0);
  const bronze = finish(TONE.bronze, 0.36, 0.68);
  const ceramic = finish(TONE.ceramic, 0.42, 0.02, TONE.light, 0);
  const dark = finish(TONE.graphite, 0.5, 0.4);

  const lamp = (level = 1) =>
    new ShaderMaterial({
      uniforms: { tint: { value: gold.clone() }, hot: { value: hot }, level: { value: level } },
      vertexShader: localVertex,
      fragmentShader: lampFragment,
      side: DoubleSide,
    });

  // ── The foot: a turned stage on a gadrooned bowl, ending in a drop.
  const foot = nest(lantern);
  add(
    foot,
    fuse([
      gadroon([[0.022, -0.242], [0.05, -0.239], [0.088, -0.226], [0.12, -0.206], [0.138, -0.186]], 16, 0.0135),
    ]),
    brass,
  );
  add(
    foot,
    fuse([
      lathe([[0, -0.298], [0.005, -0.297], [0.0088, -0.292], [0.0088, -0.287], [0.005, -0.282], [0.0048, -0.279], [0.0105, -0.274], [0.015, -0.265], [0.0155, -0.257], [0.0115, -0.25], [0.011, -0.247], [0.021, -0.2445], [0.024, -0.24], [0.02, -0.234]], 40),
      lathe([[0.13, -0.19], [0.143, -0.189], [0.147, -0.185], [0.147, -0.181], [0.143, -0.178], [0.1405, -0.176]]),
      lathe([[0.15, -0.1655], [0.159, -0.1645], [0.162, -0.161], [0.162, -0.156], [0.158, -0.1525], [0.1, -0.1515]]),
      hoop(0.1475, 0.0028, -0.1525),
      ...Array.from({ length: 54 }, (_, i) => new SphereGeometry(0.0034, 10, 8).translate(0.1545, -0.1505, 0).rotateY((i / 54) * TAU)),
    ]),
    gilt,
  );
  add(foot, lathe([[0.14, -0.177], [0.1425, -0.1745], [0.1475, -0.172], [0.1505, -0.169], [0.1512, -0.1655]]), bronze);
  add(foot, lathe([[0.1535, -0.1513], [0.06, -0.1505], [0, -0.1505]]), dark);
  // The wick-post is a small drum of a stool, with a warm collar.
  add(
    foot,
    lathe([[0.034, FLOOR], [0.034, FLOOR + 0.005], [0.027, FLOOR + 0.008], [0.0185, FLOOR + 0.012], [0.0165, FLOOR + 0.022], [0.0195, FLOOR + 0.03], [0.0265, FLOOR + 0.034], [0.0275, FLOOR + 0.038], [0.0255, FLOOR + 0.0415], [0, FLOOR + POST]], 40),
    gilt,
  );

  // ── The arcade. It draws up into the dome when the lantern folds away.
  const cage = nest(lantern);
  const columns: BufferGeometry[] = [];
  for (let k = 0; k < BAYS * 2; k++) {
    const a = ((Math.floor(k / 2) + 0.5) / BAYS) * TAU + ((k % 2 ? 1 : -1) * PAIR) / WALL;
    columns.push(
      lathe(
        [
          [0.0098, FLOOR + 0.0005], [0.0098, FLOOR + 0.005], [0.0078, FLOOR + 0.0065], [0.009, FLOOR + 0.0095], [0.009, FLOOR + 0.0115], [0.0066, FLOOR + 0.0145],
          [0.0062, FLOOR + 0.02], [0.0064, -0.07], [0.0055, SPRING - 0.03], [0.0055, SPRING - 0.0275], [0.0076, SPRING - 0.026], [0.0076, SPRING - 0.0235], [0.0057, SPRING - 0.022],
          [0.006, SPRING - 0.017], [0.0085, SPRING - 0.0115], [0.0099, SPRING - 0.01], [0.0099, SPRING - 0.005], [0, SPRING - 0.004],
        ],
        20,
      ).translate(0, 0, WALL + 0.0015).rotateY(a),
    );
  }
  add(cage, fuse(columns), gilt);
  add(cage, arcade(), bronze);
  // A bright bead follows every arch, with a keystone at its crown.
  const beads: BufferGeometry[] = [hoop(WALL + 0.0052, 0.0017, TOP - 0.0225)];
  for (let k = 0; k < BAYS; k++) {
    const turn = (k / BAYS) * TAU;
    const line = archway(RISE + 0.004, SPRING - 0.004, 56, WALL, 0.0042);
    beads.push(tube(line, 0.0021, false, 6).rotateY(turn));
    const stone = new Shape();
    stone.moveTo(-0.0044, -0.0065).lineTo(0.0044, -0.0065).lineTo(0.006, 0.0055).lineTo(-0.006, 0.0055);
    beads.push(
      new ExtrudeGeometry(stone, { depth: 0.004, bevelEnabled: true, bevelSize: 0.0009, bevelThickness: 0.0009, bevelSegments: 2 })
        .translate(0, SPRING + RISE + 0.0045, WALL + 0.0015)
        .rotateY(turn),
    );
  }
  add(cage, fuse(beads), gilt);

  // ── Glass: a dark far wall, a clear near one and a door in the front bay.
  const wall = add(
    cage,
    new CylinderGeometry(GLASS - 0.002, GLASS - 0.002, TOP - FLOOR, 72, 1, true).translate(0, (TOP + FLOOR) / 2, 0),
    new ShaderMaterial({
      side: BackSide,
      uniforms: {
        ink: { value: new Color(TONE.ink) },
        tint: { value: gold.clone() },
        lamp: { value: new Vector3() },
        level: { value: 1 },
        fill: { value: 0 },
      },
      vertexShader: localVertex,
      fragmentShader: wallFragment,
    }),
  );
  const paneMaterial = new ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      tint: { value: gold.clone() },
      sky: { value: hot },
      touch: { value: new Vector3(0, 0, GLASS) },
      level: { value: 1 },
      fill: { value: 0 },
      day: { value: 1 },
      press: { value: 0 },
      ripple: { value: 0 },
    },
    vertexShader: localVertex,
    fragmentShader: paneFragment,
  });
  const halfBay = PI / BAYS;
  const fixed = add(cage, sheet(halfBay, TAU - halfBay, 70, () => TOP), paneMaterial);
  fixed.renderOrder = 6;
  const DOOR = 0.0815;
  const reach = DOOR / GLASS;
  const doorTop = (a: number) => SPRING + Math.sqrt(max(DOOR * DOOR - (a * GLASS) ** 2, 0));
  const hinge = nest(cage);
  hinge.position.set(-GLASS * sin(reach) - 0.002, 0, GLASS * cos(reach) + 0.004);
  const leaf = nest(hinge);
  leaf.position.copy(hinge.position).negate();
  const doorPane = add(leaf, sheet(-reach, reach, 28, doorTop), paneMaterial);
  doorPane.renderOrder = 6;
  const frame = archway(DOOR, FLOOR + 0.0045, 72, GLASS, 0.003);
  add(
    leaf,
    fuse([
      tube(frame, 0.0041, false, 6),
      tube(Array.from({ length: 13 }, (_, i) => {
        const a = lerp(-reach, reach, i / 12);
        return new Vector3((GLASS + 0.003) * sin(a), FLOOR + 0.0045, (GLASS + 0.003) * cos(a));
      }), 0.0041, false, 6),
      new SphereGeometry(0.0075, 16, 12).translate((GLASS + 0.0095) * sin(reach * 0.94), -0.045, (GLASS + 0.0095) * cos(reach * 0.94)),
      new CylinderGeometry(0.0021, 0.0021, 0.009, 10).rotateX(PI / 2).translate((GLASS + 0.005) * sin(reach * 0.94), -0.045, (GLASS + 0.005) * cos(reach * 0.94)),
      ...[-0.115, 0.012].map((y) => new CylinderGeometry(0.0034, 0.0034, 0.017, 12).translate(hinge.position.x, y, hinge.position.z)),
    ]),
    gilt,
  );

  // ── The dome: an entablature with dentils, twelve ribs, and an oculus for the smoke and light.
  const crown = nest(lantern);
  add(
    crown,
    fuse([
      lathe([[0.12, TOP - 0.0165], [0.1445, TOP - 0.0165], [0.146, TOP - 0.012], [0.1465, TOP - 0.005], [0.15, TOP - 0.003], [0.1525, TOP + 0.002], [0.1585, TOP + 0.0045], [0.1625, TOP + 0.0085], [0.1625, TOP + 0.0125], [0.158, TOP + 0.015], [0.14, TOP + 0.0165]]),
      ...Array.from({ length: 60 }, (_, i) => new BoxGeometry(0.0072, 0.0058, 0.006).translate(0, TOP - 0.0068, 0.1488).rotateY(((i + 0.5) / 60) * TAU)),
    ]),
    gilt,
  );
  const DOME: [number, number][] = [
    [0.144, TOP + 0.0155], [0.1415, TOP + 0.024], [0.135, TOP + 0.039], [0.1225, TOP + 0.055], [0.104, TOP + 0.0695], [0.081, TOP + 0.0805], [0.057, TOP + 0.0875], [0.038, TOP + 0.0905],
  ];
  const shell = new CatmullRomCurve3(DOME.map(([r, y]) => new Vector3(r, y, 0)));
  add(crown, lathe(shell.getPoints(36).map((p): [number, number] => [p.x, p.y]), 96), ceramic);
  const ribs: BufferGeometry[] = [];
  const spine = shell.getPoints(22).map((p) => new Vector3(p.x + 0.0008, p.y + 0.0008, 0));
  const rib = tube(spine, 0.0034, false, 8);
  for (let k = 0; k < 12; k++) ribs.push(rib.clone().rotateY(((k + 0.5) / 12) * TAU));
  // Coffers: two rings let into the shell.
  const at = (t: number) => shell.getPoint(t);
  for (const t of [0.3, 0.62]) ribs.push(hoop(at(t).x + 0.0004, 0.0018, at(t).y + 0.0004));
  ribs.push(
    lathe([[0.043, TOP + 0.088], [0.0455, TOP + 0.09], [0.0455, TOP + 0.094], [0.041, TOP + 0.0965], [0.0355, TOP + 0.098]], 48),
    lathe([[0.034, TOP + 0.1215], [0.0415, TOP + 0.1225], [0.044, TOP + 0.1255], [0.0415, TOP + 0.129], [0.034, TOP + 0.134], [0.024, TOP + 0.141], [0.0145, TOP + 0.147], [0.0085, TOP + 0.154], [0.0075, TOP + 0.158], [0.011, TOP + 0.161], [0.011, TOP + 0.165], [0.0065, TOP + 0.169], [0.0055, TOP + 0.174], [0, TOP + 0.176]], 48),
  );
  for (let k = 0; k < 10; k++) ribs.push(new CylinderGeometry(0.0031, 0.0034, 0.027, 10).translate(0.0345, TOP + 0.11, 0).rotateY((k / 10) * TAU));
  // The eye the ring passes through.
  ribs.push(new TorusGeometry(0.0115, 0.0036, 10, 32).translate(0, PIVOT - 0.0135, 0));
  add(crown, fuse(ribs), gilt);
  add(crown, lathe([[0.125, TOP - 0.017], [0.06, TOP - 0.0165], [0, TOP - 0.0165]]), dark);
  const oculus = lamp();
  add(crown, new CylinderGeometry(0.0275, 0.0275, 0.026, 32, 1, true).translate(0, TOP + 0.11, 0), oculus);
  // The seam that opens when the dome lifts, and the four pins that guide it.
  const seam = lamp();
  const gap = add(lantern, new CylinderGeometry(0.129, 0.129, 1, 72, 1, true), seam);
  const pins = add(
    lantern,
    fuse([0, 1, 2, 3].map((k) => new CylinderGeometry(0.0034, 0.0034, 0.094, 10).translate(0.137, TOP - 0.021, 0).rotateY((k / 4) * TAU + PI / 4))),
    bronze,
  );

  // The carrying ring stays in the hand. The lantern swings beneath it.
  const grip = nest(hand);
  add(
    grip,
    fuse([
      new TorusGeometry(0.0425, 0.0048, 12, 72).translate(0, 0.0395, 0),
      new TorusGeometry(0.0425, 0.0072, 12, 24, 0.9).rotateZ(PI / 2 - 0.45).translate(0, 0.0395, 0),
      ...[-0.45, 0.45].map((a) => new SphereGeometry(0.0082, 16, 12).translate(0.0425 * sin(a), 0.0395 + 0.0425 * cos(a), 0)),
    ]),
    gilt,
  );

  // ── The one who lives there.
  const joints = Array.from({ length: JOINTS }, () => new Vector3());
  const figure = new ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    uniforms: {
      J: { value: joints },
      face: { value: new Matrix3() },
      tint: { value: gold.clone() },
      hot: { value: hot },
      deep: { value: new Color(TONE.gilt) },
      heart: { value: 0 },
      ink: { value: new Color(TONE.graphite) },
      level: { value: 1 },
      cover: { value: 1 },
      size: { value: SIZE },
      blink: { value: 0 },
      smile: { value: 0 },
      mouth: { value: 0 },
      halo: { value: 0.5 },
      time: { value: 0 },
      ember: { value: 0 },
      gaze: { value: new Vector2() },
    },
    vertexShader: figureVertex,
    fragmentShader: figureFragment,
  });
  const body = add(lantern, new CylinderGeometry(GLASS - 0.004, GLASS - 0.004, TOP - FLOOR + 0.02, 48, 1).translate(0, (TOP + FLOOR) / 2, 0), figure);
  body.renderOrder = 4;

  // The path it has paced, winding up behind it.
  const TRAIL = 120;
  const trailGeometry = new BufferGeometry();
  {
    const p = new Float32Array((TRAIL + 1) * 6), index: number[] = [];
    for (let i = 0; i <= TRAIL; i++) {
      p.set([i / TRAIL, -1, 0, i / TRAIL, 1, 0], i * 6);
      if (i < TRAIL) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    }
    trailGeometry.setAttribute('position', new BufferAttribute(p, 3));
    trailGeometry.setIndex(index);
  }
  const trail = add(
    lantern,
    trailGeometry,
    new ShaderMaterial({
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { tint: { value: gold.clone() }, turn: { value: 0 }, level: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float turn; varying float vBack; varying float vSide;
        vec3 path(float s) {
          float a = turn - s * 8.5;
          return vec3(0.074 * sin(a), ${(FLOOR + 0.05).toFixed(4)} + 0.049 * s, 0.074 * cos(a));
        }
        void main() {
          vBack = position.x; vSide = position.y;
          vec4 here = modelViewMatrix * vec4(path(vBack), 1.0);
          vec4 next = modelViewMatrix * vec4(path(vBack + 0.01), 1.0);
          vec2 along = normalize(next.xy - here.xy + 1e-6);
          here.xy += vec2(-along.y, along.x) * vSide * 0.0055 * (1.0 - 0.6 * vBack);
          gl_Position = projectionMatrix * here;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 tint; uniform float level; varying float vBack; varying float vSide;
        void main() {
          float line = exp(-vSide * vSide * 5.0) * pow(1.0 - vBack, 1.3) * smoothstep(0.0, 0.05, vBack) * level;
          gl_FragColor = vec4(tint * line, line * 0.5);
          #include <colorspace_fragment>
        }`,
    }),
  );
  trail.frustumCulled = false;
  trail.renderOrder = 5;

  // Sparks that leave through the oculus.
  const SPARKS = 46;
  const seeds = new Float32Array(SPARKS * 3);
  for (let i = 0; i < SPARKS; i++) {
    seeds[3 * i] = (i * 0.61803) % 1;
    seeds[3 * i + 1] = (i * 0.75488) % 1;
    seeds[3 * i + 2] = (i * 0.5698) % 1;
  }
  const sparkGeometry = new BufferGeometry();
  sparkGeometry.setAttribute('position', new BufferAttribute(seeds, 3));
  const sparks = new Points(
    sparkGeometry,
    new ShaderMaterial({
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      uniforms: { tint: { value: mint.clone() }, hot: { value: hot }, age: { value: 0 }, level: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float age; varying float vLife;
        void main() {
          float f = age * 0.75 - position.x * 0.55;
          f = f < 0.0 ? -1.0 : fract(f);
          vLife = f < 0.0 ? 0.0 : (1.0 - f) * smoothstep(0.0, 0.08, f);
          float a = position.y * 6.2832 + f * (position.z - 0.5) * 5.0;
          float r = 0.018 + 0.15 * f * (0.35 + position.z);
          vec3 p = vec3(r * cos(a), ${(TOP + 0.115).toFixed(4)} + 0.165 * f * (0.55 + 0.45 * position.z), r * sin(a));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = projectionMatrix[1][1] * 0.0055 * (0.5 + position.z) * 900.0 / -mv.z * step(0.001, vLife);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 tint, hot; uniform float level; varying float vLife;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float star = exp(-dot(p, p) * 9.0) + 0.5 * exp(-abs(p.x) * 14.0 - abs(p.y) * 3.0) + 0.5 * exp(-abs(p.y) * 14.0 - abs(p.x) * 3.0);
          float light = star * vLife * level;
          gl_FragColor = vec4(mix(tint, hot, exp(-dot(p, p) * 20.0)) * light, light * 0.5);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sparks.frustumCulled = false;
  sparks.renderOrder = 7;
  lantern.add(sparks);

  // ── Glow, and the light it lays on the floor: four windows, and the shadows of the columns.
  const heart = glow(TONE.light, 0.8, 0.2);
  heart.renderOrder = 3;
  lantern.add(heart);
  const vent = glow(TONE.light, 0.24, 0.3);
  vent.position.y = TOP + 0.112;
  crown.add(vent);
  const pool = new Mesh(
    new PlaneGeometry(1.2, 1.2),
    new ShaderMaterial({
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      uniforms: { tint: { value: gold.clone() }, level: { value: 0 }, sway: { value: new Vector2() } },
      vertexShader: 'varying vec2 at; void main() { at = position.xy / 0.6; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 at; uniform vec3 tint; uniform float level; uniform vec2 sway;
        void main() {
          vec2 p = at - sway;
          float r = length(p), a = atan(p.x, -p.y);
          float post = abs(cos(a * 2.0));
          float windows = smoothstep(0.08, 0.3, post);
          float spread = smoothstep(0.2, 0.34, r) * exp(-r * r * 3.4) * smoothstep(1.0, 0.7, length(at));
          float soft = exp(-r * r * 7.0) * 0.35;
          float light = (windows * spread * 1.15 + soft) * level;
          gl_FragColor = vec4(tint * light, 0.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  pool.rotation.x = -PI / 2;
  pool.position.y = 0.01;
  root.add(pool);

  // ── Acting ───────────────────────────────────────────────────────────────────────────────
  /** Where each part of the figure is for each mood, in its own units: origin at its feet, facing +Z. */
  const POSE = {
    front: [0, 0.04, 0, 0, 0.044, 0, 0.038] as Seven,
    yaw: [0, 0.5, -0.11, 0, 0, 0, 0.12] as Seven,
    pitch: [0.02, 0.02, 0.075, -0.06, -0.12, -0.2, 0.26] as Seven,
    roll: [0.03, -0.34, 0.06, 0, 0, 0, 0.36] as Seven,
    flame: [1, 1.05, 0.85, 0.75, 1.3, 1.1, 0.3] as Seven,
    elbowOut: [0.012, 0.012, 0.02, 0.01, 0.01, 0.004, 0.01] as Seven,
    elbowDrop: [0.004, 0.016, 0.014, 0.012, 0.004, 0.002, 0] as Seven,
    kneeOut: [1, 1, 1, 1, 1.05, 0.62, 1.2] as Seven,
    kneeLift: [0.012, 0.001, 0.001, 0.0005, 0.001, 0.004, 0.026] as Seven,
    kneeForward: [0.015, 0.005, 0.005, 0.002, 0.004, 0.004, 0.012] as Seven,
    tilt: [0, -0.13, 0, 0, -0.2, 0, 0.0] as Seven,
    rise: [0, 0.026, -0.04, 0.041, 0.03, 0.035, -0.16] as Seven,
    up: [0.0, 0, 0, POST / SIZE, 0, 0.024, 0] as Seven,
    pelvis: { y: [0.043, 0.031, 0.036, 0.028, 0.036, 0.028, 0.02] as Seven, z: [-0.002, -0.006, 0, 0, 0, 0, -0.014] as Seven },
    chest: { y: [0.075, 0.059, 0.065, 0.055, 0.062, 0.055, 0.047] as Seven, z: [0, 0.003, 0.005, 0, 0.003, 0, -0.002] as Seven },
    head: { y: [0.11, 0.097, 0.1, 0.091, 0.098, 0.091, 0.073] as Seven, z: [0.004, 0.008, 0.012, 0.002, 0.005, 0, 0.021] as Seven },
    // Right hand and left hand. x is out from the body.
    right: [[0.034, 0.044, -0.008, 0.041, 0.041, 0.048, 0.016], [0.044, 0.118, 0.044, 0.078, 0.146, 0.13, 0.022], [0.006, 0.034, 0.032, 0.026, 0.014, 0.004, 0.052]] as [Seven, Seven, Seven],
    left: [[0.034, 0.04, -0.012, 0.041, 0.041, 0.048, 0.02], [0.044, 0.088, 0.061, 0.066, 0.146, 0.13, 0.017], [0.006, 0.034, 0.05, 0.026, 0.014, 0.004, 0.052]] as [Seven, Seven, Seven],
    feet: [[0.0125, 0.0125, 0.0105, 0.0115, 0.0145, 0.03, 0.014], [0.022, 0.0065, 0.0065, 0.0065, 0.0065, 0.006, 0.0065], [0.04, -0.004, 0, 0, 0, -0.004, 0.044]] as [Seven, Seven, Seven],
  };
  // The wind-up of the lantern: a heavy thing on a ring.
  const swingX = new Spring(0, 40, 2.6), swingZ = new Spring(0, 40, 2.6), twist = new Spring(-0.2, 34, 5);
  const bob = new Spring(0, 90, 9);
  const placeX = new Follow(0, 0.09), placeZ = new Follow(0, 0.09), placeY = new Spring(0, 260, 20);
  const heading = new Follow(0, 0.07);
  const door = new Spring(0, 158, 14), lid = new Spring(0, 130, 9);
  const headYaw = new Follow(0, 0.08), headPitch = new Follow(0, 0.08), headRoll = new Spring(0, 160, 14);
  const flick = new Spring(0, 120, 7), flickZ = new Spring(0, 120, 7);
  const squash = new Spring(0, 260, 15);
  const fillLevel = new Follow(0, 0.09);
  const lookYaw = new Follow(0, 0.1);
  const tint = new Color();
  const v = new Vector3(), elbow = new Vector3();
  const spot = new Vector3();
  const turnBody = new Matrix4(), turnHead = new Matrix4();
  const q = new Quaternion(), qa = new Quaternion();
  const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
  let since = 9, last: Mood = 'idle';
  let walk = 0, stride = 0;
  let px = 0, pz = 0;
  let scale = SIZE, tall = 1, py = 0;
  const put = (i: number, x: number, y: number, z: number) =>
    joints[i].set(x, y * tall + py, z).applyMatrix4(turnBody).multiplyScalar(scale).add(spot);

  return {
    root,
    update(f) {
      const w = f.weight;
      const still = f.reduced;
      const dt = still ? 0 : f.dt;
      const t = still ? 0.35 : f.time;
      const live = still ? 0 : 1;
      const ask = w['needs-you'], yes = w.approved, think = w.thinking, hear = w.listening, talk = w.speaking, off = w.unbound, idle = w.idle;
      const awake = 1 - off;
      const voice = still ? 0.45 * talk : f.voice * talk;
      if (f.mood !== last) {
        last = f.mood;
        since = 0;
      }
      since = still ? 9 : since + f.dt;

      // ── Coming and going: the ring first, then the lantern lets itself down, then the light.
      const p = clamp(f.presence, 0, 1);
      const shown = smooth(0, 0.3, p);
      const drawn = smooth(0.22, 0.72, p);
      const lit = smooth(0.62, 1, p);
      hand.visible = p > 0.001;
      hand.scale.set(1.29, 1.08, 1.29).multiplyScalar(max(0.001, shown));

      // ── Where it is standing.
      // The lantern turns its door nearly to you, and keeps a little three-quarter view for depth. What is left over is for the figure.
      const turn = twist.to(f.look.yaw * awake - 0.045 + 0.1 * clamp(f.travel.x, -1, 1) + live * 0.04 * sin(t * 0.7) * awake, dt);
      const gaze = lookYaw.to(f.look.yaw * awake, dt) - turn;
      const knocking = live * ask * (1 - smooth(0.12, 0.24, since));
      const tuck = live * exp(-(((since - 0.135) / 0.09) ** 2));
      const release = live * exp(-(((since - 0.41) / 0.145) ** 2));
      // Pace an ellipse inside one bay. Keep the mullions outside the face.
      walk = still ? 0 : (walk + dt * think * 2.4) % TAU;
      const stand = gaze + think * 0.2 * sin(walk);
      const front = per(w, POSE.front);
      const tx = front * sin(stand) + 0.018 * think * sin(walk);
      const tz = front * cos(stand) + 0.048 * think * cos(walk);
      const oldX = px, oldZ = pz;
      px = placeX.to(tx, dt);
      pz = placeZ.to(tz, dt);
      const vx = dt > 0 ? (px - oldX) / dt : 0, vz = dt > 0 ? (pz - oldZ) / dt : 0;
      const pace = hypot(vx, vz);
      stride += dt * (6 + 95 * min(pace, 0.35)) * (pace > 0.012 ? 1 : 0);
      const run = min(1, pace / 0.07) * live * (1 - yes);
      const jump = live * ask * (1 - knocking) * max(0, sin(t * 8.4)) * 0.009;
      const leap = live * yes * 0.006 * sin(t * 5);
      const hopIn = f.beat * live * (0.006 * talk + 0.012 * think) - (yes + ask) * 0.008 * tuck;
      py = placeY.to(per(w, POSE.up) + jump + leap + hopIn, dt);
      squash.to(clamp(placeY.velocity * 0.12, -0.14, 0.14), dt);
      tall = 1 + squash.value;

      const facing = stand + heading.to(0.26 * think * cos(walk) + yes * live * 0.5 * sin(t * 2.4), dt);
      turnBody.makeRotationY(facing);
      spot.set(px, FLOOR, pz);
      scale = SIZE * (0.12 + 0.88 * lit);

      // ── Its body.
      const breath = live * 0.0012 * sin(t * 2.2);
      const side = live * (0.004 * talk * sin(t * 2.7) + 0.006 * ask * (1 - knocking) * sin(t * 8.4)) + 0.004 * run * sin(stride);
      const pelvisY = per(w, POSE.pelvis.y) + 0.0035 * run * abs(cos(stride)), pelvisZ = per(w, POSE.pelvis.z);
      const chestY = per(w, POSE.chest.y) + breath, chestZ = per(w, POSE.chest.z) + 0.006 * run * (1 - think * 0.5);
      put(JOINT.pelvis, side * 0.3, pelvisY, pelvisZ);
      put(JOINT.chest, side, chestY, chestZ);

      // Its head turns to you, to the glass, to the floor.
      const glance = live * idle * (smooth(0.55, 0.62, (t / 4.4) % 1) - smooth(0.86, 0.94, (t / 4.4) % 1)) * (sin(Math.floor(t / 4.4) * 2.1) > 0 ? 1 : -1);
      const toYou = clamp(stand - facing, -1.1, 1.1);
      const hy = headYaw.to(per(w, POSE.yaw) + toYou * (1 - think) + 0.41 * glance + 0.12 * talk * live * sin(t * 1.9), dt);
      const hp = headPitch.to(per(w, POSE.pitch) + f.look.pitch * 0.8 * awake + 0.12 * voice, dt);
      const hr = headRoll.to(per(w, POSE.roll) + live * (0.1 * talk * sin(t * 3.3) + 0.12 * ask * (1 - knocking) * sin(t * 8.4) + 0.05 * think * sin(stride)), dt);
      const headX = side * 1.5 - 0.004 * hear, headY = per(w, POSE.head.y) + breath * 1.6 + 0.004 * voice, headZ = per(w, POSE.head.z) + 0.008 * run * (1 - think);
      put(JOINT.head, headX, headY, headZ);
      q.setFromAxisAngle(Y, facing + hy).multiply(qa.setFromAxisAngle(X, hp)).multiply(qa.setFromAxisAngle(Z, hr));
      turnHead.makeRotationFromQuaternion(q);
      (figure.uniforms.face.value as Matrix3).setFromMatrix4(turnHead);
      // The flame on its head leans away from where it is going.
      const lickX = flick.to(clamp(-vx * 0.09, -0.02, 0.02) + live * 0.0035 * sin(t * 3.7) * awake, dt);
      const lickZ = flickZ.to(clamp(-vz * 0.09, -0.02, 0.02) + live * 0.002 * sin(t * 2.9), dt);
      const flame = (per(w, POSE.flame) + 0.3 * voice + 0.3 * f.beat * live) * scale;
      v.set(0, 0.041, 0).applyQuaternion(q);
      joints[JOINT.tuft].copy(joints[JOINT.head]).addScaledVector(v, scale * 0.98);
      joints[JOINT.tuft].x += lickX * 0.4 * scale;
      joints[JOINT.tuft].z += lickZ * 0.4 * scale;
      v.set(0.007 * sin(t * 5.1) * live + 0.009, 0.019, -0.004).applyQuaternion(q);
      joints[JOINT.tip].copy(joints[JOINT.tuft]).addScaledVector(v, flame);
      joints[JOINT.tip].x += lickX * scale;
      joints[JOINT.tip].z += lickZ * scale;

      // Hands.
      const said = t * 5.4;
      const knock = knocking * max(0, sin(t * 19));
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1;
        const pose = i ? POSE.left : POSE.right;
        let x = per(w, pose[0]) * s, y = per(w, pose[1]), z = per(w, pose[2]);
        const beatHand = sin(said + i * 1.9);
        y += talk * live * (0.022 * beatHand + 0.034 * voice * (i ? 0.5 : 1));
        x += talk * live * s * 0.01 * cos(said * 0.7 + i);
        z += talk * live * 0.012 * sin(said * 0.5 + i * 2);
        const waving = live * ask * (1 - knocking);
        x += waving * 0.009 * sin(t * 12.6 + (i ? 0.7 : 0));
        // First it knocks, with the hand nearer the light.
        const rap = knocking * (i ? 0.7 : 1);
        x = lerp(x, s * (i ? 0.044 : 0.026), rap);
        y = lerp(y, i ? 0.08 : 0.1, rap);
        z = lerp(z, 0.04 + (i ? 0 : 0.012 * knock), rap);
        y += yes * live * 0.008 * sin(t * 7 + i * PI);
        // Arms swing as it runs.
        const pump = run * (1 - think) * (1 - hear * smooth(0.2, 0.5, since));
        x = lerp(x, s * 0.026, pump * 0.7);
        y = lerp(y, 0.055, pump * 0.7);
        z = lerp(z, 0.026 * sin(stride) * s, pump * 0.7);
        const hand = i ? JOINT.handL : JOINT.handR;
        put(hand, x, y, z);
        // The elbow drops below the line from shoulder to hand.
        elbow.set((x + side) * 0.5 + s * per(w, POSE.elbowOut), (y + chestY) * 0.5 - per(w, POSE.elbowDrop), (z + chestZ) * 0.5 - 0.004);
        put(i ? JOINT.elbowL : JOINT.elbowR, elbow.x, elbow.y, elbow.z);
      }
      // Feet.
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1;
        const kick = live * idle * sin(t * 3.1 + (i ? PI * 0.8 : 0));
        const cycle = stride + (i ? PI : 0);
        const x = per(w, POSE.feet[0]) * s;
        const y = per(w, POSE.feet[1]) + 0.006 * idle * abs(kick) + run * 0.013 * max(0, cos(cycle)) + yes * live * 0.006 * sin(t * 7 + i * PI);
        const z = per(w, POSE.feet[2]) + 0.011 * kick + run * 0.021 * sin(cycle);
        put(i ? JOINT.footL : JOINT.footR, x, y, z);
        put(
          i ? JOINT.kneeL : JOINT.kneeR,
          x * per(w, POSE.kneeOut),
          (y + pelvisY) * 0.5 + per(w, POSE.kneeLift),
          (z + pelvisZ) * 0.5 + per(w, POSE.kneeForward) + 0.008 * run,
        );
      }

      // ── Its light.
      tint.copy(gold).lerp(amber, 0.75 * ask + talk).lerp(mint, yes);
      const pulse = live * ask * (0.5 + 0.5 * sin(t * 4.2));
      const u = figure.uniforms;
      const blinkAt = (t + 0.7) % 3.9;
      const blink = live * max(exp(-((blinkAt - 1.4) ** 2) / 0.003), exp(-((blinkAt - 3.3) ** 2) / 0.003), exp(-((since - 0.08) ** 2) / 0.0018));
      u.tint.value.copy(tint);
      u.size.value = scale;
      u.blink.value = clamp(max(blink, 0.45 * think, off), 0, 1);
      u.smile.value = yes;
      u.mouth.value = clamp(max(voice * 1.3 * talk, 0.62 * ask * (0.55 + 0.45 * live * sin(t * 8.4)), 0.95 * yes), 0, 1);
      u.gaze.value.set(0.003 * think, -0.006 * think + 0.002 * ask);
      u.level.value = lit * (awake * (1.02 + 0.16 * voice + 0.1 * f.beat * live) + (0.38 + 0.07 * live * sin(t * 1.3)) * off);
      u.halo.value = 0.22 + 0.1 * f.night + 0.12 * voice + 0.12 * pulse - 0.12 * off;
      u.heart.value = 0.9 * voice + 0.4 * pulse;
      u.time.value = t;
      u.ember.value = off;

      const energy = lit * (0.1 * off + awake * (0.48 + 0.18 * f.night + 0.58 * talk + 0.76 * voice + 0.25 * pulse + 0.3 * f.beat * live));
      const flood = fillLevel.to(yes * (0.72 + 0.28 * exp(-since * 2) + 0.08 * live * sin(t * 5)) + 0.2 * ask * (0.6 + 0.4 * pulse) + 0.12 * voice, dt) * lit;
      const wallU = wall.material.uniforms;
      wallU.tint.value.copy(tint);
      wallU.lamp.value.copy(joints[JOINT.chest]);
      wallU.level.value = energy;
      wallU.fill.value = flood * 0.5;
      const paneU = paneMaterial.uniforms;
      paneU.tint.value.copy(tint);
      paneU.level.value = energy;
      paneU.fill.value = flood * 0.2;
      paneU.day.value = lerp(1, 0.32, f.night);
      paneU.press.value = hear + knocking;
      paneU.touch.value.copy(joints[JOINT.handR]);
      paneU.touch.value.y = joints[JOINT.handR].y;
      v.set(joints[JOINT.handR].x, 0, joints[JOINT.handR].z).normalize();
      paneU.touch.value.x = v.x * GLASS;
      paneU.touch.value.z = v.z * GLASS;
      paneU.ripple.value = knocking > 0.2 ? ((t * 19) / TAU + 0.75) % 1 : 0;

      // ── The lantern answers.
      const open = door.to(ask * smooth(0.095, 0.22, since), dt);
      hinge.rotation.y = -2.97 * clamp(open, 0, 1.09);
      const lifted = max(0, lid.to(yes * (0.022 + 0.047 * release) * smooth(0.14, 0.32, since) + 0.057 * talk + 0.022 * voice, dt));
      // Douse the lamp by lowering its cap and drawing in the arcade.
      const folded = 1 - drawn + drawn * off * 0.27;
      const drop = (TOP - FLOOR) * folded * 0.9;
      // Folded, the bowl rides up under the dome and the arcade is drawn in.
      cage.scale.y = 1 - 0.9 * folded;
      cage.position.y = TOP * (1 - cage.scale.y);
      foot.position.y = drop;
      body.position.y = drop;
      wallU.lamp.value.y = (wallU.lamp.value.y + drop - cage.position.y) / cage.scale.y;
      body.visible = drawn > 0.9 && lit > 0.02;
      // The dome hangs from the ring, so it is the rest of the lantern that drops away from it.
      crown.position.y = lifted;
      lantern.position.y = -PIVOT - lifted;
      gap.scale.y = lifted + 0.004;
      gap.position.y = TOP - 0.018 + lifted / 2;
      pins.position.y = lifted * 0.5;
      seam.uniforms.tint.value.copy(tint);
      seam.uniforms.level.value = 0.12 + energy * 0.9;
      oculus.uniforms.tint.value.copy(tint);
      oculus.uniforms.level.value = 0.08 + min(1.5, energy * 0.95 + 0.4 * yes);

      // Every step, leap and knock inside goes into the swing.
      const shove = live * (1 - off) * (1 - think);
      swingX.to(
        per(w, POSE.tilt) - 0.5 * f.travel.z * 0.6 + shove * (vz * 0.42 - 0.05 * knock + 0.035 * voice * sin(said * 0.5) + 0.03 * ask * (1 - knocking) * sin(t * 4.2)),
        dt,
      );
      swingZ.to(
        -0.42 * clamp(f.travel.x, -1.2, 1.2) + shove * (-vx * 0.42 + 0.058 * talk * sin(said * 0.5) + 0.012 * idle * sin(t * 1.35) + 0.075 * ask * (1 - knocking) * sin(t * 4.2 + 1)) + 0.245 * hear - 0.185 * talk + 0.07 * ask - 0.2 * ask * tuck,
        dt,
      );
      // Leave space for the full sweep of the door when the lamp is moving.
      const arc = 0.39 - 0.145 * clamp(open, 0, 1);
      const limit = arc / max(arc, hypot(swingX.value, swingZ.value));
      swing.rotation.set(limit * swingX.value, 0, limit * swingZ.value);
      lantern.rotation.y = turn;
      grip.rotation.set(-0.12 * swingX.value, turn * 0.6, -0.35 * swingZ.value);
      const rise = bob.to(per(w, POSE.rise) + (yes + ask) * (0.051 * release - 0.059 * tuck), dt);
      hand.position.set(0, HEART + PIVOT + rise + live * awake * (0.012 * sin(t * 1.15) + 0.004 * sin(t * 2.6)) + 0.12 * (1 - shown), 0.03 * hear + 0.02 * ask);

      // ── The rest of the light.
      const trailU = trail.material.uniforms;
      trailU.tint.value.copy(gold);
      trailU.turn.value = walk;
      trailU.level.value = think * lit * 0.85 * smooth(0, 0.9, since);
      trail.visible = think > 0.01;
      const sparkU = sparks.material.uniforms;
      sparkU.age.value = min(since, 40);
      sparkU.level.value = yes * lit * live * 1.2;
      sparks.visible = yes > 0.02 && live > 0;
      heart.position.copy(joints[JOINT.chest]);
      heart.material.color.copy(tint);
      heart.material.opacity = energy * (0.08 + 0.16 * f.night) + flood * 0.35;
      heart.scale.setScalar(0.51 + 0.3 * flood + 0.39 * talk + 0.18 * voice);
      vent.material.color.copy(tint);
      vent.material.opacity = energy * (0.22 + 0.3 * f.night) + 0.4 * yes;
      const poolU = pool.material.uniforms;
      poolU.tint.value.copy(tint);
      poolU.level.value = (0.1 + 0.55 * f.night) * (energy + 0.7 * flood);
      poolU.sway.value.set(swingZ.value * 0.8, swingX.value * 0.8);
      gilt.emissiveIntensity = 0.16 * f.night * energy;
      brass.emissiveIntensity = 0.12 * f.night * energy;
      // The shell is thin enough to glow, like alabaster.
      ceramic.emissive.copy(tint);
      ceramic.emissiveIntensity = (0.05 + 0.2 * f.night) * energy + 0.12 * yes;
    },
  };
}
