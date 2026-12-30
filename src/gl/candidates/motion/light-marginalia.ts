import {
  BackSide, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, FrontSide, Group,
  MathUtils, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4,
  type Side,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow, TONE, type Candidate } from '../kit';
import { Engraving, Gold, Hair, type Point } from './etch';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { projection } from './projection';
import { sculpt } from './sculpt';

const tau = 2 * pi;
const { lerp, smoothstep, damp } = MathUtils;
const hash = (n: number) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/* ---------------------------------------------------------------- the pen */

/** Everything the light shares: how far she is written, her stance and her ink. */
const COMMON = /* glsl */ `
  uniform float clock, top, night, voice, wait, consent, wave, hush;
  uniform vec4 stance;   // lean x, lean z, hip, twist
  uniform vec3 drift;    // cloth trailing behind her own travel
  vec3 carry(vec3 p) {
    float k = smoothstep(.15, 1.45, p.y);
    float a = stance.w * smoothstep(.55, 1.3, p.y);
    p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
    float hip = (p.y - .93) / .27;
    p.x += stance.x * k + stance.z * exp(-hip * hip);
    p.z += stance.y * k;
    return p;
  }
  vec3 air(vec3 p, vec3 n, float loose, float seed) {
    float a = clock * 1.15 - loose * 4.6 + seed * 6.283;
    float b = clock * .63 + seed * 17. + p.y * 5.;
    p += n * loose * loose * (.017 * sin(a) + .010 * sin(b));
    p += vec3(-n.z, 0., n.x) * loose * loose * .019 * sin(a * .71 + 1.);
    p.y += .012 * loose * loose * sin(b * 1.3);
    return p + drift * loose * loose;
  }`;

/** One line of handwriting in a band two units tall. Each cell is an italic
 * ellipse with a gap, drawn by a broad nib held at a fixed angle. */
const PEN = /* glsl */ `
  vec2 rand(float n, float s) {
    return fract(sin(vec2(n * 12.989 + s * 78.23, n * 39.34 + s * 11.13)) * 43758.545);
  }
  float nib(float d, float w, float aa) {
    return (1. - smoothstep(max(0., w - aa), w + aa, d)) * min(1., .35 + w / aa);
  }
  float script(vec2 p, float seed) {
    float aa = max(.012, .72 * length(fwidth(p)));
    float ink = 0., cell = floor(p.x);
    for (int k = -1; k <= 1; k++) {
      float c = cell + float(k);
      vec2 h = rand(c, seed), g = rand(c + 41., seed);
      if (g.y < .13) continue;
      vec2 r = vec2(.36 + .30 * g.x, .24 + .56 * h.x * h.x);
      vec2 d = p - vec2(c + .5, .20 * (h.y - .5) + (h.x > .72 ? .16 : -.06));
      d.x -= .52 * d.y;
      vec2 e = d / r;
      float l = length(e);
      float dist = abs(l - 1.) * l / max(.05, length(d / (r * r)));
      float a = atan(e.y, e.x);
      float open = smoothstep(-.96, -.72, cos(a - 6.283 * h.y));
      float w = .022 + .062 * pow(abs(sin(a + .72)), 1.6);
      ink = max(ink, nib(dist, w, aa) * open);
    }
    float line = -.24 + .15 * sin(6.283 * p.x + seed) + .07 * sin(2.1 * p.x);
    ink = max(ink, .62 * nib(abs(p.y - line) * .7, .018, aa));
    return ink * mix(1., .55, smoothstep(.16, .55, aa));
  }
  vec4 lay(vec3 film, float cover, vec3 light) {
    return vec4(linearToOutputTexel(vec4(film, 1.)).rgb * cover
      + linearToOutputTexel(vec4(max(light, 0.), 1.)).rgb, cover);
  }
  const vec3 PEARL = vec3(.86, .94, 1.);
  const vec3 AZURE = vec3(.20, .47, .98);
  const vec3 HONEY = vec3(1., .70, .34);
  const vec3 AMBER = vec3(1., .54, .12);
  const vec3 MINT = vec3(.21, .93, .56);`;

const GOWN_IN = /* glsl */ `
  attribute vec4 page;   // flow, across, loose, seed
  attribute vec2 kind;   // depth of the layer, warmth of its ink
  varying vec4 leaf;
  varying vec2 tone;
  varying vec3 normalV, eye;
  varying float height;`;

const GOWN_FRAGMENT = /* glsl */ `
  uniform float clock, top, night, voice, wait, consent, wave, hush;
  varying vec4 leaf;
  varying vec2 tone;
  varying vec3 normalV, eye;
  varying float height;
  ${PEN}
  void main() {
    // Strips rise at their own pace, each to a point like a loaded nib.
    float lag = rand(leaf.w * 91., 3.).x;
    float cutoff = top - (.62 * lag + .16 * leaf.y * leaf.y) * (1. - smoothstep(1.5, 2.3, top));
    if (height > cutoff) discard;
    vec3 n = normalize(normalV), v = normalize(eye);
    float facing = abs(dot(n, v));
    float rim = pow(1. - facing, 2.6);
    float sheen = pow(max(0., dot(n * sign(dot(n, v)), normalize(vec3(-.52, .62, .58)))), 5.);
    float seed = leaf.w * 57.;
    float ink = script(vec2(leaf.x, leaf.y * 1.12), seed);
    // The pen travels the length of each strip and leaves the line warm behind it.
    float pen = fract(leaf.x * .046 - clock * .075 + leaf.w * 7.3);
    float fresh = exp(-9. * (1. - pen)) + .75 * exp(-420. * (1. - pen) * (1. - pen));
    float edge = abs(leaf.y);
    float ea = fwidth(leaf.y);
    float selvedge = smoothstep(.93 - ea * 1.6, .985, edge) * min(1., .055 / max(ea, .02) + .2);
    vec3 cool = mix(PEARL, AZURE, tone.x);
    vec3 hue = mix(cool, HONEY, tone.y);
    hue = mix(hue, AMBER, wait * (.22 + .55 * tone.y));
    float ripple = exp(-pow((abs(height - 1.1) - wave * 1.35) * 6.5, 2.)) * consent;
    hue = mix(hue, MINT, consent * (.15 + .5 * tone.y) + .65 * ripple);
    float speech = voice * exp(-pow((height - 1.12) * 1.7, 2.));
    float level = mix(.40, .17, tone.x) + fresh * mix(1.15, .6, tone.x) * (1. - .5 * hush) + .9 * speech + 1.1 * ripple;
    vec3 light = hue * ink * level;
    light += hue * selvedge * (.20 + .3 * rim + .25 * fresh) * (1. - .5 * tone.x);
    light += mix(AZURE, PEARL, .35) * (.012 + .13 * rim + .07 * sheen) * (1. - .45 * tone.x);
    light += PEARL * 1.4 * exp(-abs(cutoff - height) * 45.) * (1. - smoothstep(1.7, 2.1, top));
    float cover = mix(.66, .60, night) * (.72 + .5 * rim) * (1. - .3 * tone.x);
    vec3 film = mix(vec3(.018, .047, .125), vec3(.03, .10, .26), sheen + .5 * rim);
    if (!gl_FrontFacing) light *= .58;
    light *= mix(.84, .66, night);
    gl_FragColor = lay(film, clamp(cover, 0., .9), light);
  }`;

type Uniforms = Record<string, { value: unknown }>;
const film = (uniforms: Uniforms, vertexShader: string, fragmentShader: string, side: Side = DoubleSide) =>
  new ShaderMaterial({ uniforms, vertexShader, fragmentShader, side, transparent: true, premultipliedAlpha: true, depthWrite: false });

/* --------------------------------------------------------------- the gown */

// Height, half width, half depth and centre of the figure under the cloth.
const PROFILE: Section[] = [
  [.03, .395, .355, -.060], [.14, .355, .322, -.054], [.33, .302, .278, -.043], [.58, .236, .214, -.022],
  [.82, .184, .158, -.010], [.97, .149, .123, -.006], [1.075, .118, .094, -.004], [1.17, .128, .105, .001],
  [1.285, .157, .127, .008], [1.375, .173, .102, -.003], [1.418, .142, .083, -.012], [1.446, .083, .068, -.016],
];
function figureAt(y: number) {
  let k = 0;
  while (k < PROFILE.length - 2 && y > PROFILE[k + 1][0]) k++;
  const a = PROFILE[Math.max(0, k - 1)], b = PROFILE[k], c = PROFILE[k + 1], d = PROFILE[Math.min(PROFILE.length - 1, k + 2)];
  const t = limit((y - b[0]) / (c[0] - b[0]));
  const at = (n: 1 | 2 | 3) => {
    const p = a[n] ?? 0, q = b[n] ?? 0, r = c[n] ?? 0, s = d[n] ?? 0;
    return q + .5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
  };
  return { w: at(1), d: at(2), z: at(3) };
}
function onBody(a: number, y: number, out: number, target: Vector3) {
  const { w, d, z } = figureAt(y);
  return target.set(sin(a) * (w + out), y, z + cos(a) * (d + out));
}

/** Long strips are laid side by side in one buffer. A strip is a path, a width and a tilt. */
class Folio {
  private position: number[] = [];
  private normal: number[] = [];
  private page: number[] = [];
  private kind: number[] = [];
  private index: number[] = [];

  strip(steps: number, cols: number, seed: number, layer: number, warm: number,
    draw: (s: number, u: number, p: Vector3) => number, outward: (p: Vector3, n: Vector3) => boolean) {
    const start = this.position.length / 3, wide = cols + 1;
    const grid: Vector3[] = [];
    const p = new Vector3(), n = new Vector3(), b = new Vector3();
    let flow = seed * 40;
    for (let j = 0; j <= steps; j++) {
      const s = j / steps;
      let loose = 0;
      for (let i = 0; i <= cols; i++) {
        loose = draw(s, 2 * i / cols - 1, p);
        grid.push(p.clone());
      }
      // Letters grow with the cloth. Advance by lengths of the local half width.
      if (j) {
        const mid = j * wide + (cols >> 1);
        const half = .5 * grid[j * wide].distanceTo(grid[j * wide + cols]);
        flow += grid[mid].distanceTo(grid[mid - wide]) / Math.max(.017, half);
      }
      for (let i = 0; i <= cols; i++) this.page.push(flow, 2 * i / cols - 1, loose, seed);
    }
    let votes = 0;
    for (let j = 0; j <= steps; j++) for (let i = 0; i <= cols; i++) {
      const g = (row: number, col: number) => grid[row * wide + col];
      n.subVectors(g(j, Math.min(cols, i + 1)), g(j, Math.max(0, i - 1)));
      b.subVectors(g(Math.min(steps, j + 1), i), g(Math.max(0, j - 1), i));
      n.cross(b).normalize();
      votes += outward(g(j, i), n) ? 1 : -1;
      this.normal.push(n.x, n.y, n.z);
      this.position.push(...g(j, i).toArray());
      this.kind.push(layer, warm);
    }
    const flip = votes < 0;
    if (flip) for (let k = start * 3; k < this.normal.length; k++) this.normal[k] *= -1;
    for (let j = 0; j < steps; j++) for (let i = 0; i < cols; i++) {
      const a = start + j * wide + i;
      const [l, r] = flip ? [a + 1, a] : [a, a + 1];
      this.index.push(l, r, r + wide, l, r + wide, l + wide);
    }
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('page', new Float32BufferAttribute(this.page, 4));
    g.setAttribute('kind', new Float32BufferAttribute(this.kind, 2));
    g.setIndex(this.index);
    return g;
  }
}
/** An open neck, cut to a soft point below the collarbones. */
const neckline = (a: number) => .088 * bell(Math.atan2(sin(a), cos(a)) / .50);
const awayFromSpine = (p: Vector3, n: Vector3) => p.x * n.x + p.z * n.z + .15 * n.y * .2 > 0;

function gown() {
  const folio = new Folio();
  // Two courses wrap the figure in opposite directions. The overskirt climbs to
  // one hip and falls to a train on the other side.
  for (const course of [0, 1]) {
    const count = course ? 18 : 16;
    for (let i = 0; i < count; i++) {
      const seed = hash(i * 3.17 + course * 71), a0 = (i + .3 * seed) / count * tau;
      const twist = course ? 1.75 : -.95;
      const last = a0 + twist;
      const climb = course ? .39 * Math.pow(.5 + .5 * cos(last - .62), 1.8) + .13 * seed : .05 * seed;
      const hem = .05 + .025 * course + climb;
      const span = tau / count;
      const warm = course && i % 5 === 2 ? 1 : 0;
      folio.strip(50, 5, seed, course ? 0 : .72, warm, (s, u, p) => {
        const high = 1.434 - .004 * course - neckline(a0 + u * span * .74);
        const y = lerp(high, hem, s);
        const skirt = limit((1.04 - y) / 1.0);
        const bodice = limit((high - y) / (high - 1.04));
        const a = a0 + twist * (.55 * bodice * bodice * (3 - 2 * bodice) + .45 * skirt);
        // Close to the waist the strips overlap. Below it they part and air shows between.
        const wide = span * lerp(.74, course ? .43 : .50, smoothstep(skirt, .05, .8));
        const nibbed = Math.sqrt(Math.max(.0004, 1 - limit((s - .90) / .10) ** 2));
        const curl = smoothstep(s, .84, 1) ** 2;
        const out = .006 + course * (.010 + .026 * skirt) + u * skirt * (course ? .017 : -.012)
          + .018 * skirt * sin(3 * a + 2 * seed) + curl * (.026 + .02 * seed);
        onBody(a + u * wide * nibbed, y, out, p);
        p.y += curl * .045;
        return skirt * (.6 + .4 * seed);
      }, awayFromSpine);
    }
  }
  // A tall collar opens behind the head like the leaves of a book.
  for (let i = 0; i < 17; i++) {
    const k = i / 16, a = lerp(.62, tau - .62, k), back = .5 - .5 * cos(a), seed = hash(i + 300);
    folio.strip(18, 4, seed, .25, i % 4 === 0 ? 1 : 0, (s, u, p) => {
      const wide = .24 * (1 - .3 * s) * Math.sqrt(Math.max(.001, 1 - limit((s - .72) / .28) ** 2));
      const angle = a + u * wide;
      const r = .078 + .108 * Math.pow(s, 1.45) + .004 * (i % 2);
      p.set(sin(angle) * r * 1.08, 1.437 + s * (.072 + .118 * back + .018 * (i % 2)) - .03 * (1 - back) * (1 - s),
        -.018 + cos(angle) * r - .025 * s * back);
      return .33 * s;
    }, awayFromSpine);
  }
  return folio.build();
}

const GOWN_VERTEX = /* glsl */ `
  ${COMMON}
  ${GOWN_IN}
  void main() {
    // Unfinished strips stand a little open and close round her as they reach the shoulder.
    float open = 1. - smoothstep(1.3, 2.3, top);
    vec3 p = carry(air(position + normal * open * (.02 + .035 * page.w) * smoothstep(1.4, .5, position.y) * (1. - .8 * page.z), normal, page.z, page.w));
    vec4 m = modelViewMatrix * vec4(p, 1.);
    leaf = page; tone = kind; height = position.y;
    // The slope of the travelling wave turns the sheen as the cloth moves.
    float a = clock * 1.15 - page.z * 4.6 + page.w * 6.283;
    normalV = normalMatrix * normalize(normal + vec3(0., .34, 0.) * page.z * cos(a));
    eye = -m.xyz;
    gl_Position = projectionMatrix * m;
  }`;

/** Sleeves hang from a curve through the shoulder, elbow and wrist. Below the
 * forearm the strips let go and fall as a long open bell. */
function sleeves() {
  const folio: number[] = [], grain: number[] = [], kind: number[] = [], index: number[] = [], zero: number[] = [];
  const strips = 13, steps = 34, cols = 3;
  for (const side of [1, -1]) for (let i = 0; i < strips; i++) {
    const seed = hash(i * 7.3 + side * 13 + 90), th = i / strips * tau, start = folio.length / 4;
    for (let j = 0; j <= steps; j++) for (let k = 0; k <= cols; k++) {
      const s = j / steps, u = 2 * k / cols - 1;
      folio.push(seed * 30 + 21 * s, u, s, seed);
      grain.push(th, tau / strips * .52, side);
      kind.push(i % 3 === 1 ? .5 : .05, i % 6 === 3 ? 1 : 0);
      zero.push(0, 0, 0);
      if (j === steps || k === cols) continue;
      const a = start + j * (cols + 1) + k;
      const [l, r] = side > 0 ? [a + 1, a] : [a, a + 1];
      index.push(l, r, r + cols + 1, l, r + cols + 1, l + cols + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(zero, 3));
  g.setAttribute('page', new Float32BufferAttribute(folio, 4));
  g.setAttribute('grain', new Float32BufferAttribute(grain, 3));
  g.setAttribute('kind', new Float32BufferAttribute(kind, 2));
  g.setIndex(index);
  return g;
}
const SLEEVE_VERTEX = /* glsl */ `
  ${COMMON}
  ${GOWN_IN}
  uniform vec3 joint[6];
  attribute vec3 grain;  // angle, half angle, side
  vec3 fall(float s, float th) {
    int o = grain.z > 0. ? 0 : 3;
    vec3 a = joint[o], b = joint[o + 1], c = joint[o + 2];
    float q = mix(-.10, .95, s);
    // Straight in the bones, with the cloth easing round the elbow.
    float h = clamp((q - .27) / .46, 0., 1.);
    vec3 from = mix(a, b, min(q, .27) * 2.), to = mix(b, c, max(q, .73) * 2. - 1.);
    vec3 spine = q < .27 ? from : q > .73 ? to : mix(mix(from, b, h), mix(b, to, h), h);
    vec3 t = normalize(mix(b - a, c - b, h));
    vec3 n = normalize(cross(t, vec3(grain.z, 0., -.22)));
    vec3 m = cross(n, t);
    vec3 d = m * cos(th) + n * sin(th) * grain.z;
    float open = smoothstep(.42, 1., q);
    float r = .061 * sqrt(clamp((q + .10) / .15, 0., 1.)) - .008 * smoothstep(.1, .5, q) + .022 * open;
    vec3 p = spine + d * r;
    float under = smoothstep(-.25, .95, -d.y);
    float drop = under * pow(open, 1.35) * (.33 + .10 * (page.w - .5));
    p.y -= drop;
    p.x += grain.z * drop * .22 + d.x * drop * .22;
    p.z += -.20 * drop + d.z * drop * .30;
    float loose = min(1., drop * 2.7);
    vec3 side = normalize(vec3(grain.z, 0., .4));
    p += side * loose * (.016 * sin(clock * 1.3 - drop * 15. + page.w * 3.) + .007 * sin(clock * 2.1 + th * 2.));
    return p + drift * loose * .6;
  }
  void main() {
    float s = page.z;
    float tip = sqrt(max(.001, 1. - pow(clamp((s - .93) / .07, 0., 1.), 2.)));
    float th = grain.x + page.y * grain.y * tip;
    vec3 p = fall(s, th);
    vec3 along = fall(s + .02, th) - p, across = fall(s, th + .05) - p;
    vec4 m = modelViewMatrix * vec4(p, 1.);
    leaf = page; tone = kind; height = p.y;
    normalV = normalMatrix * normalize(cross(along, across));
    eye = -m.xyz;
    gl_Position = projectionMatrix * m;
  }`;

/** Broad elliptical strokes float just clear of the cloth, each drawn in one
 * movement of the pen: thin on the turn, full on the downstroke. */
function flourishes() {
  const position: number[] = [], normal: number[] = [], page: number[] = [], kind: number[] = [], index: number[] = [];
  const p = new Vector3(), q = new Vector3(), n = new Vector3(), across = new Vector3();
  const steps = 44, count = 36;
  for (let i = 0; i < count; i++) {
    const seed = hash(i * 5.77 + 7), other = hash(i * 9.13 + 2), third = hash(i * 2.71 + 5);
    const upper = i % 5 === 0;
    const y0 = upper ? lerp(1.0, 1.31, other) : lerp(.17, .90, other);
    const a0 = i * 2.39996, size = upper ? .05 + .03 * seed : lerp(.10, .055, limit(y0)) * (.8 + .9 * seed);
    const tall = size * (.32 + .4 * third), slant = .5 + .5 * seed, reach = 3.6 + 3.4 * third, begin = tau * seed;
    const draw = (t: number, out: Vector3) => {
      const e = begin + reach * t, grow = 1 - .32 * t;
      const x = size * grow * cos(e), h = tall * grow * sin(e);
      const y = Math.max(.05, y0 + h * cos(slant) + x * sin(slant));
      const { w } = figureAt(y);
      onBody(a0 + (x * cos(slant) - h * sin(slant)) / w, y, .034 + .034 * limit((1 - y)) + .012 * sin(pi * t), out);
    };
    const start = position.length / 3;
    for (let j = 0; j <= steps; j++) {
      const t = j / steps, e = begin + reach * t;
      draw(t, p);
      draw(t + .01, q);
      n.set(p.x, .08, p.z).normalize();
      across.subVectors(q, p).cross(n).normalize();
      const w = (.0007 + .0024 * Math.abs(sin(e + .5)) ** 1.5) * (sin(pi * t) ** .35 + .05);
      for (const u of [-1, 1]) {
        position.push(p.x + across.x * w * u, p.y + across.y * w * u, p.z + across.z * w * u);
        normal.push(n.x, n.y, n.z);
        page.push(t, u, limit((1.02 - p.y) / 1.0) * .75, seed);
        kind.push(0, i % 3 === 0 ? 1 : 0);
      }
      if (j < steps) { const a = start + j * 2; index.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('page', new Float32BufferAttribute(page, 4));
  g.setAttribute('kind', new Float32BufferAttribute(kind, 2));
  g.setIndex(index);
  return g;
}
const FLOURISH_FRAGMENT = /* glsl */ `
  uniform float clock, top, night, voice, wait, consent, wave, hush;
  varying vec4 leaf;
  varying vec2 tone;
  varying vec3 normalV, eye;
  varying float height;
  ${PEN}
  void main() {
    if (height > top) discard;
    // Drawn, held, then lifted from its first point.
    float life = fract(clock * .055 + leaf.w * 3.7);
    float head = smoothstep(0., .24, life) * 1.04, tail = smoothstep(.72, 1., life) * 1.04;
    if (leaf.x > head || leaf.x < tail) discard;
    float tip = exp(-34. * (head - leaf.x)) * (1. - smoothstep(.24, .32, life));
    vec3 hue = mix(PEARL, HONEY, tone.y);
    hue = mix(mix(hue, AMBER, wait * .7), MINT, consent * .6);
    float front = smoothstep(-.25, .35, dot(normalize(normalV), normalize(eye)));
    gl_FragColor = lay(hue * .5, .35 * front, hue * (.07 + .66 * front) * (1. + 2. * tip + .6 * voice) * (1. - .35 * hush));
  }`;

/* ------------------------------------------------------ skin, hair, hands */

const BODY_VERTEX = /* glsl */ `
  ${COMMON}
  uniform mat4 toRig;
  uniform float curl, bent;
  attribute vec3 pattern;
  attribute float exposure;
  varying vec3 normalV, eye, local, feature;
  varying float sky, height;
  void main() {
    vec3 p = position, n = normal;
    float a = curl * clamp((p.y - .072) / .07, 0., 1.);
    if (a > 0.) {
      float y = p.y - .072, c = cos(a), s = sin(a);
      p.yz = vec2(.072 + y * c - p.z * s, y * s + p.z * c);
      n.yz = vec2(n.y * c - n.z * s, n.y * s + n.z * c);
    }
    local = p;
    if (bent > .5) p = carry(p);
    vec4 m = modelViewMatrix * vec4(p, 1.);
    height = (toRig * modelMatrix * vec4(p, 1.)).y;
    feature = vec3(pattern.x, uv);
    sky = exposure;
    normalV = normalMatrix * n;
    eye = -m.xyz;
    gl_Position = projectionMatrix * m;
  }`;
const BODY_FRAGMENT = /* glsl */ `
  uniform float clock, top, night, voice, wait, consent, written;
  varying vec3 normalV, eye, local, feature;
  varying float sky, height;
  ${PEN}
  void main() {
    // Her face is hatched in along even strokes, all at once.
    float hatch = fract(height * 92. + 1.6 * local.x * 14.);
    if (hatch > written * 1.02 || height > top + .02) discard;
    vec3 n = normalize(normalV), v = normalize(eye);
    if (dot(n, v) < 0.) n = -n;
    float facing = clamp(dot(n, v), 0., 1.);
    float rim = pow(1. - facing, 3.);
    float key = dot(n, normalize(vec3(-.42, .52, .74)));
    float wrap = smoothstep(-.62, .88, key);
    float bounce = max(0., dot(n, normalize(vec3(.86, -.18, .22))));
    float satin = pow(max(0., dot(n, normalize(vec3(-.36, .52, .78)))), 22.);
    float shut = mix(.56, 1., smoothstep(.15, .95, sky));
    vec3 c = mix(vec3(.055, .105, .25), vec3(.90, .655, .53), wrap * wrap * .83) * shut;
    c += vec3(.10, .24, .52) * bounce * .55 + vec3(1., .82, .66) * satin * .13;
    float lines = height * 178. + local.x * 9.;
    float fw = fwidth(lines);
    float etch = exp(-pow(abs(fract(lines) - .5) * 5.2, 2.)) * (1. - smoothstep(.25, .6, fw));
    c += PEARL * etch * .055 * (.4 + wrap);
    c += vec3(.46, .74, 1.) * rim * 1.05;
    if (feature.x > .5 && feature.x < 1.5) {
      vec3 root = c;
      float u = feature.y * 34., w = feature.z;
      float path = u + .5 * sin(5. * w + u * .4);
      float strand = .5 + .5 * sin(path * 1.9);
      float thread = pow(.5 + .5 * sin(path * 4.1 + 1.3 * sin(u)), 7.);
      float gloss = pow(max(0., dot(n, normalize(vec3(-.42, .80, .43)))), 5.);
      c = mix(vec3(.075, .13, .27), vec3(.60, .70, .86), wrap * (.35 + .65 * strand)) * mix(.42, 1., shut);
      c += PEARL * (gloss * (.20 + .50 * thread) + .11 * thread * wrap) + vec3(.52, .77, 1.) * rim * .8;
      c = mix(root, c, smoothstep(-.02, .13, feature.z + .035 * sin(u * 2.7)));
    }
    if (feature.x > 1.5 && feature.x < 2.5) c = HONEY * (.62 + .5 * wrap + .6 * rim);
    if (feature.x > 2.5 && feature.x < 3.5) c = vec3(.18, .115, .15) * (.4 + .8 * wrap);
    if (feature.x > 5.5) {
      vec2 e = (feature.yz - vec2(.5, .53)) * vec2(1., .30);
      float d = length(e);
      vec3 iris = mix(vec3(.10, .24, .38), vec3(.30, .52, .70), smoothstep(.06, .15, d));
      c = mix(vec3(.60, .63, .69) * (.55 + .5 * wrap), iris, 1. - smoothstep(.15, .175, d));
      c *= mix(.12, 1., smoothstep(.055, .075, d));
      c *= 1. - .45 * smoothstep(.70, 1., feature.z);
      vec2 s = e - vec2(-.045, .052);
      c += PEARL * .9 * exp(-dot(s, s) * 1500.);
    }
    c += mix(HONEY, mix(AMBER, MINT, consent), max(wait, consent)) * .10 * (1. + voice)
      * smoothstep(1.62, 1.42, height) * max(0., dot(n, normalize(vec3(0., -.55, .8))));
    c += PEARL * (1. - written) * .5;
    gl_FragColor = vec4(c * mix(1.04, .94, night), 1.);
    #include <colorspace_fragment>
  }`;

function dress(g: BufferGeometry, kind = 0) {
  const n = g.getAttribute('position').count;
  if (!g.getAttribute('pattern')) g.setAttribute('pattern', new Float32BufferAttribute(new Float32Array(n * 3).map((_, i) => i % 3 ? 0 : kind), 3));
  if (!g.getAttribute('exposure')) g.setAttribute('exposure', new Float32BufferAttribute(new Float32Array(n).fill(1), 1));
  return g;
}

/** A tapered, rounded form along a curve. Fingers are drawn with it. */
function limb(points: number[][], radius: number[], sides = 10, steps = 14) {
  const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const c = new Vector3(), t = new Vector3(), a = new Vector3(), b = new Vector3();
  for (let j = 0; j <= steps; j++) {
    const s = j / steps, k = s * (radius.length - 1), i = Math.min(radius.length - 2, Math.floor(k));
    const cap = Math.sqrt(Math.max(.0004, 1 - limit((s - .90) / .10) ** 2));
    const r = lerp(radius[i], radius[i + 1], k - i) * cap;
    path.getPoint(s, c); path.getTangent(s, t);
    a.set(0, 0, 1).addScaledVector(t, -t.z).normalize();
    b.crossVectors(t, a);
    for (let h = 0; h < sides; h++) {
      const q = h / sides * tau;
      position.push(c.x + r * (cos(q) * b.x + sin(q) * a.x), c.y + r * (cos(q) * b.y + sin(q) * a.y), c.z + r * (cos(q) * b.z + sin(q) * a.z));
      uv.push(h / sides, s);
      if (j === steps) continue;
      const v = j * sides + h, u = j * sides + (h + 1) % sides;
      index.push(v, u, u + sides, v, u + sides, v + sides);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Fingers along +Y, palm towards +Z, thumb on the `side` of X. */
function hand(side: number) {
  const parts = [cut([[-.03, .0195, .0155], [-.004, .021, .0148], [.018, .029, .0150], [.044, .0355, .0138], [.066, .0365, .0112],
    [.079, .034, .0088], [.087, .024, .004], [.088, .001, .001]], (p, a) => {
    // The heel of the thumb, the hollow of the palm and a gentle arch at the knuckles.
    p.z += .006 * bell((p.x * side - .019) / .012) * bell((p.y - .028) / .02) * Math.max(0, cos(a));
    p.z -= .0045 * bell(p.x / .017) * bell((p.y - .045) / .022) * Math.max(0, cos(a));
    p.z -= .003 * (p.x / .036) ** 2 * -1;
  }, 28, 3)];
  const bones: [number, number, number, number][] = [[.0265, .071, .072, .075], [.0092, .076, .081, .012], [-.0085, .074, .075, -.045], [-.0248, .067, .059, -.12]];
  bones.forEach(([x, y, length, splay], i) => {
    const bend = .20 + .17 * i;
    let px = x * side, py = y - .010, pz = .001, a = .04;
    const points = [[px, py, pz]];
    for (const [k, turn] of [[.42, .35], [.34, .75], [.24, .55], [.12, .2]]) {
      const l = length * k * 1.09;
      a += bend * turn;
      px += side * splay * l; py += l * cos(a); pz += l * sin(a);
      points.push([px, py, pz]);
    }
    const r = i === 3 ? .84 : 1;
    parts.push(limb(points, [.0092 * r, .0083 * r, .0082 * r, .0070 * r, .0068 * r, .0054 * r], 10, 16));
  });
  parts.push(limb([[side * .014, .006, .004], [side * .031, .026, .011], [side * .044, .046, .017], [side * .049, .066, .020], [side * .050, .079, .021]],
    [.0125, .0125, .0098, .0088, .0066], 12, 14));
  return dress(mergeGeometries(parts)!);
}

function portrait() {
  const pen = new Engraving();
  const { skull, surface, height } = sculpt('palimpsest', pen);
  const hairline = (a: number) => {
    const front = Math.max(0, cos(a)), side = Math.abs(sin(a));
    return 88 + 118 * front ** .62 + 30 * side ** 5 * Number(cos(a) > -.25) + 3 * sin(a * 2 + .6);
  };
  const crown: Point = [3, 198, -112];
  // A soft cap underneath, then long tapered locks swept into the knot.
  pen.patch(Hair, 72, 22, (u, v) => {
    const a = (u - .5) * tau, y = lerp(hairline(a), height, sin(v * pi / 2));
    const [x, , z] = skull(a, Math.min(height, y));
    const out = (2.5 + 5 * sin(v * pi / 2)) * cos(v * pi / 2 * .96);
    return [x + sin(a) * out, y + 6 * v, z + cos(a) * out];
  }, 6, true);
  // Follow the vault of the skull from the hairline to the knot.
  const heart = new Vector3(0, 158, -26), knotAt = new Vector3(...crown);
  const ray = new Vector3(), probe = new Vector3();
  const vault = (d: Vector3, out: number): Point => {
    let near = 20, far = 190;
    for (let k = 0; k < 20; k++) {
      const m = (near + far) / 2;
      probe.copy(d).multiplyScalar(m).add(heart);
      let inside = probe.y < height - .5;
      if (inside) {
        const [x, , z] = skull(Math.atan2(probe.x, (probe.z + 18) * .82), probe.y);
        inside = Math.hypot(probe.x, probe.z + 18) < Math.hypot(x, z + 18);
      }
      if (inside) near = m; else far = m;
    }
    probe.copy(d).multiplyScalar(near + out).add(heart);
    return [probe.x, probe.y, probe.z];
  };
  for (let i = 0; i < 58; i++) {
    const a0 = lerp(-2.65, 2.65, i / 57), w = hash(i + 40), side = Math.abs(sin(a0));
    const [hx, hy, hz] = skull(a0, hairline(a0));
    const from = new Vector3(hx, hy, hz).sub(heart).normalize(), to = knotAt.clone().sub(heart).normalize();
    const points: Point[] = [];
    for (let j = 0; j <= 7; j++) {
      const v = j / 7;
      ray.copy(from).lerp(to, v);
      // The parting falls to one side, and the front rolls up before it goes back.
      ray.y += (.30 * (1 - side) + .10) * sin(pi * v);
      ray.x += (a0 > -.38 ? .055 : -.045) * sin(pi * v) * cos(a0 * .7);
      ray.normalize();
      points.push(vault(ray, 1 + (5 + 9 * (1 - side) + 4 * w) * sin(pi * Math.min(1, .10 + v)) ** .7 + 1.6 * sin(v * 7 + i * 1.7)));
    }
    points.push([crown[0] + 14 * sin(a0), crown[1] + 14 * cos(a0), crown[2] - 14]);
    pen.stroke(Hair, points, 5.0 + .95 * w, 4.4, .5, [from.x, from.y + .4, from.z], 1, 20);
  }
  // The knot is one coil of loose turns, not a solid ball.
  const knot = (a: number, r: number, tilt: number, off: number): Point => {
    const x = r * cos(a), y = r * .88 * sin(a);
    return [3 + x * cos(tilt) - off * sin(tilt), 211 + y, -143 - off * cos(tilt) - x * sin(tilt) * .8];
  };
  pen.patch(Hair, 28, 14, (u, v) => {
    const a = u * tau, b = v * pi, r = 35 * sin(b);
    return [3 + r * cos(a), 211 + r * .9 * sin(a), -139 + 29 * cos(b)];
  }, 5, true);
  for (let i = 0; i < 13; i++) {
    const w = hash(i + 77), begin = i * 1.13, points: Point[] = [];
    for (let j = 0; j <= 10; j++) {
      const v = j / 10;
      points.push(knot(begin + v * (3.5 + 1.5 * w), 14 + 25 * hash(i + 11) + 6 * v, .5 * (w - .5), 25 * (1 - hash(i + 11)) + 3 * sin(v * 6)));
    }
    pen.stroke(Hair, points, 5.9, 5.6, .4, [0, 0, -1], 1, 22);
  }
  // Silver brows, lifted at the inner end.
  for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
    pen.stroke(Hair, [surface(side * 15, 147.5 + k * .8, 1), surface(side * 27, 152 + k * .5, 1.3), surface(side * 40, 152.4 - k * .2, 1.2), surface(side * 51, 146.5 - k * .4, .8)],
      1.25, .8, .5, [0, 0, 1], 1, 16);
  }
  // Her own pen is always within reach.
  pen.stroke(Gold, [[-78, 184, -146], [-24, 204, -166], [36, 226, -164], [92, 250, -136]], 2.8, 2.8, .16, [0, 1, 0], 1, 20);
  const holder = new Group();
  pen.mount(holder, projection('indigo', .019), 0, false);
  const geometry = (holder.children[0] as Mesh<BufferGeometry>).geometry;
  // Open the eyes a little and let the corners of the mouth settle upwards.
  const at = geometry.getAttribute('position');
  for (let k = 0; k < at.count; k++) {
    const px = Math.abs(at.getX(k)) * 1000, py = at.getY(k) * 1000, pz = at.getZ(k) * 1000;
    if (pz < 20) continue;
    const eye = bell((px - 30) / 19) * bell((py - 132.5) / 9), smile = bell((px - 21) / 8) * bell((py - 78) / 10);
    at.setY(k, (py + .42 * (py - 131) * eye + 1.7 * smile) * .001);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/* --------------------------------------------------------- the invitation */

const PAPER_VERTEX = /* glsl */ `
  varying vec2 at;
  varying vec3 eye;
  uniform float bow;
  void main() {
    at = uv;
    vec3 p = position;
    p.z += bow * (uv.y * uv.y - uv.y);
    vec4 m = modelViewMatrix * vec4(p, 1.);
    eye = -m.xyz;
    gl_Position = projectionMatrix * m;
  }`;
const PAPER_FRAGMENT = /* glsl */ `
  uniform float clock, voice, wait, consent, night, level, form, write;
  uniform vec2 size;
  varying vec2 at;
  varying vec3 eye;
  ${PEN}
  void main() {
    vec3 n = normalize(cross(dFdx(eye), dFdy(eye)));
    float facing = abs(dot(n, normalize(eye)));
    vec2 p = (at - vec2(.5, 0.)) * size;
    float edge = form < .5 ? min(p.y, (size.x * .5 * (1. - at.y) - abs(p.x)) * size.y / length(vec2(size.y, size.x * .5)))
      : min(min(p.y, size.y - p.y), size.x * .5 - abs(p.x));
    float aa = fwidth(edge) + .0002;
    float line = 1. - smoothstep(.0011, .0011 + aa, edge);
    line += .55 * (1. - smoothstep(.0005, .0005 + aa, abs(edge - .0055)));
    float ink = 0.;
    if (form > .5 && form < 1.5) {
      vec2 q = vec2(p.x / .0135, 0.);
      for (int i = 0; i < 4; i++) {
        float row = float(i);
        q.y = (p.y - size.y * (.80 - .19 * row)) / .0125;
        float edgeOf = size.x * (.36 - .06 * row);
        float drawn = smoothstep(0., .03, write * 5. - row - (p.x / edgeOf * .5 + .5));
        if (abs(q.y) < 1.) ink += script(q + vec2(row * 13., 0.), 4. + row) * step(abs(p.x), edgeOf) * drawn;
      }
    } else if (form < .5) {
      vec2 e = vec2(p.x, p.y - size.y * .33) / vec2(size.x * .21, size.y * .17);
      float l = abs(length(e) - 1.);
      ink = .6 * (1. - smoothstep(.03, .03 + fwidth(l) + .02, l));
    }
    vec3 hue = mix(mix(vec3(1., .80, .50), AMBER, .8 * wait), MINT, consent * .82);
    float grain = .92 + .08 * sin(p.x * 2100.) * sin(p.y * 1700.);
    vec3 paper = hue * (.13 + .27 * facing) * grain + PEARL * .03;
    vec3 light = mix(hue, vec3(1., .95, .84), .55) * (line * .85 + ink * (.75 + .8 * voice));
    float cover = .80 * level;
    gl_FragColor = lay(paper * .84, cover, light * level * .56 + hue * .032 * level);
  }`;

function triangle(width: number, depth: number) {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const rows = 9, cols = 6;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const v = j / rows, x = (i / cols - .5) * (1 - v);
    position.push(x * width, v * depth, 0);
    uv.push(x + .5, v);
    if (j === rows || i === cols) continue;
    const a = j * (cols + 1) + i;
    index.push(a, a + 1, a + cols + 2, a, a + cols + 2, a + cols + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/* ----------------------------------------------------------- living lines */

const TRAIL = new Vector3(.175, 1.262, .355);
function trace(a: number, out: Vector3) {
  return out.set(TRAIL.x + .082 * cos(a) + .030 * cos(.31 * a), TRAIL.y + .048 * sin(a) + .036 * sin(.23 * a) + .03 * cos(a), TRAIL.z + .022 * sin(a + .6));
}
/** One line leaves the gown for the letter. One follows her fingertip as she
 * works something out. The rest lift from the page as she speaks. */
function threads() {
  const line: number[] = [], zero: number[] = [], index: number[] = [];
  const steps = 130, counts = 8;
  for (let id = 0; id < counts; id++) for (let j = 0; j <= steps; j++) {
    const a = line.length / 3;
    line.push(j / steps, -1, id, j / steps, 1, id);
    zero.push(0, 0, 0, 0, 0, 0);
    if (j < steps) index.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(zero, 3));
  g.setAttribute('line', new Float32BufferAttribute(line, 3));
  g.setIndex(index);
  return g;
}
const THREAD_VERTEX = /* glsl */ `
  uniform float clock, think, talk, voice, turn, feed, amount, alone;
  uniform vec3 letter, source;
  attribute vec3 line;
  varying vec3 at;
  varying float level;
  vec3 place(float t) {
    if (line.z < .5) {
      vec3 b = source + vec3(-.17, -.17, .17), c = letter + vec3(-.15, -.20, .05);
      vec3 p = mix(mix(mix(source, b, t), mix(b, c, t), t), mix(mix(b, c, t), mix(c, letter - vec3(0., .060, .004), t), t), t);
      float loop = sin(3.1416 * t);
      float a = t * 25. - clock * .8;
      return p + loop * vec3(.030 * cos(a), .024 * sin(a), .020 * sin(a + .7));
    }
    if (line.z < 1.5) {
      if (alone > .5) {
        // While she is away, one line keeps the letter company.
        float a = clock * .55 - 5.2 * t, r = 1. + .12 * sin(a * 2.3);
        return letter + vec3(.185 * r * cos(a), .052 * sin(a + .5) + .02 * sin(a * 3.), .125 * r * sin(a));
      }
      float a = turn - 9.5 * t;
      return vec3(${TRAIL.x} + .082 * cos(a) + .030 * cos(.31 * a), ${TRAIL.y} + .048 * sin(a) + .036 * sin(.23 * a) + .03 * cos(a),
        ${TRAIL.z} + .022 * sin(a + .6));
    }
    float k = fract((line.z - 2.) / 6. + clock * .16);
    float a = mix(-2.7, 2.7, t) * (.72 + .2 * sin(line.z * 2.)) + 1.5708;
    float r = .045 + .10 * k;
    return letter + vec3(r * 1.25 * cos(a), .055 + .19 * k + r * .42 * sin(a), .02 + .04 * k + .012 * sin(a * 2. + clock));
  }
  void main() {
    float t = line.x;
    vec4 p = viewMatrix * modelMatrix * vec4(place(t), 1.);
    vec4 q = viewMatrix * modelMatrix * vec4(place(t + .006), 1.);
    vec2 d = normalize(q.xy - p.xy + 1e-6);
    float w = .0011 + .0017 * pow(abs(d.x * .6 + d.y * .8), 1.5);
    level = feed;
    if (line.z > .5) level = think * pow(1. - t, 1.2);
    if (line.z > 1.5) {
      float k = fract((line.z - 2.) / 6. + clock * .16);
      level = talk * sin(3.1416 * k) * (.35 + 1.1 * voice);
      w *= sin(3.1416 * t) + .1;
    }
    level *= amount;
    p.xy += vec2(-d.y, d.x) * w * line.y * step(.004, level);
    at = line;
    gl_Position = projectionMatrix * p;
  }`;
const THREAD_FRAGMENT = /* glsl */ `
  uniform float clock, wait, consent;
  varying vec3 at;
  varying float level;
  ${PEN}
  void main() {
    if (level < .004) discard;
    vec3 hue = mix(mix(mix(PEARL, HONEY, at.z < .5 ? at.x : .45), AMBER, wait), MINT, consent);
    float run = at.z < .5 ? .55 + 1.5 * pow(fract(at.x * 1.5 - clock * .32), 9.) : 1.1;
    gl_FragColor = lay(hue * .6, .5 * min(1., level), hue * run * min(1.3, level));
  }`;

/* -------------------------------------------------------------- the actor */

export function create(): Candidate {
  const root = new Group(), figure = new Group(), head = new Group(), letter = new Group();
  root.add(figure);
  const joints = Array.from({ length: 6 }, () => new Vector3());
  const shared = {
    clock: { value: 0 }, top: { value: 2 }, night: { value: 0 }, voice: { value: 0 }, wait: { value: 0 }, consent: { value: 0 },
    wave: { value: 0 }, hush: { value: 0 }, written: { value: 1 }, toRig: { value: new Matrix4() },
    drift: { value: new Vector3() }, joint: { value: joints },
    stance: { value: new Vector4() },
  };
  const own = (more: Uniforms = {}): Uniforms => ({ ...shared, ...more });
  const show = (geometry: BufferGeometry, material: ShaderMaterial, order: number, parent: Group = figure) => {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };

  // Transparent layers are composed from the far side of the gown to the near side.
  const cloth = gown(), sleeve = sleeves();
  show(cloth, film(own(), GOWN_VERTEX, GOWN_FRAGMENT, BackSide), 1);
  const slipShape = cut([[.36, .20, .18, -.03], [.58, .20, .18, -.02], [.82, .176, .150, -.010], [.97, .144, .118, -.006],
    [1.075, .114, .090, -.004], [1.17, .124, .101, .001], [1.285, .153, .123, .008], [1.375, .167, .097, -.003],
    [1.418, .134, .077, -.012], [1.446, .070, .060, -.016]], (p, a) => {
    p.z += .010 * bell((p.y - 1.275) / .05) * Math.max(0, bell((sin(a) - .48) / .3) + bell((sin(a) + .48) / .3)) * Math.max(0, cos(a));
  }, 56, 4);
  const slipVertex = /* glsl */ `${COMMON}
    varying vec3 normalV, eye; varying float height, neck;
    void main() {
      float a = atan(position.x / 1.55, position.z + .004) / .50;
      neck = 1.44 - .088 * exp(-a * a);
      vec4 m = modelViewMatrix * vec4(carry(position), 1.);
      height = position.y; normalV = normalMatrix * normal; eye = -m.xyz;
      gl_Position = projectionMatrix * m;
    }`;
  show(slipShape, film(own(), slipVertex, /* glsl */ `
    uniform float top, night;
    varying vec3 normalV, eye; varying float height, neck;
    ${PEN}
    void main() {
      float made = top - .75 * (1. - smoothstep(1.6, 2.35, top));
      if (height > made || height > neck) discard;
      float f = clamp(dot(normalize(normalV), normalize(eye)), 0., 1.);
      float rim = pow(1. - f, 2.4), body = smoothstep(.42, 1.02, height) * smoothstep(0., .22, made - height + step(2.3, top));
      float sun = max(0., dot(normalize(normalV), normalize(vec3(-.6, .6, .5))));
      gl_FragColor = lay(vec3(.020, .052, .15) + vec3(.03, .07, .16) * sun, body * .82, AZURE * body * (.40 * rim + .035 * sun));
    }`, FrontSide), 2);
  // The far sleeve must pass behind her, so the torso alone claims its depth.
  const mask = new ShaderMaterial({ uniforms: own(), vertexShader: slipVertex.replace('carry(position)', 'carry(position * vec3(.93, 1., .93))'),
    fragmentShader: 'uniform float top; varying vec3 normalV, eye; varying float height, neck; void main() { if (height > top || height > neck || height < .98) discard; gl_FragColor = vec4(0.); }',
    colorWrite: false, transparent: true });
  show(slipShape, mask, 2.5);
  show(cloth, film(own(), GOWN_VERTEX, GOWN_FRAGMENT, FrontSide), 3);
  show(sleeve, film(own(), SLEEVE_VERTEX, GOWN_FRAGMENT, BackSide), 4);
  show(sleeve, film(own(), SLEEVE_VERTEX, GOWN_FRAGMENT, FrontSide), 5);
  show(flourishes(), film(own(), GOWN_VERTEX, FLOURISH_FRAGMENT), 6);

  const skin = (curl = 0, bent = 0) => {
    const material = new ShaderMaterial({ uniforms: own({ curl: { value: curl }, bent: { value: bent } }),
      vertexShader: BODY_VERTEX, fragmentShader: BODY_FRAGMENT, side: DoubleSide });
    return material;
  };
  const body = (geometry: BufferGeometry, material: ShaderMaterial, parent: Group = figure) => {
    const mesh = show(geometry, material, 0, parent);
    mesh.onBeforeRender = () => { shared.toRig.value.copy(root.matrixWorld).invert(); };
    return mesh;
  };
  const neck = dress(cut([[1.31, .148, .117, .007], [1.355, .160, .100, -.001], [1.385, .150, .086, -.006], [1.415, .108, .069, -.012],
    [1.438, .069, .056, -.017], [1.468, .0450, .045, -.018], [1.505, .0385, .0415, -.013], [1.545, .0380, .040, -.007], [1.585, .032, .030, 0]], (p, a, v) => {
    const cord = bell((Math.abs(Math.atan2(sin(a), cos(a))) - .28 - 1.4 * v) / .25);
    p.x *= 1 + .05 * cord; p.z += .004 * cord - .005 * bell((p.y - 1.437) / .012) * bell(p.x / .02) * Math.max(0, cos(a));
  }, 48, 5));
  body(neck, skin(0, 1));
  // One continuous edge of light holds the open neck and closes at the nape.
  const rim: number[][] = [], q = new Vector3();
  for (let k = 0; k <= 72; k++) {
    const a = k / 72 * tau;
    onBody(a, 1.436 - neckline(a), .010, q);
    rim.push([q.x, q.y, q.z]);
  }
  const collarEdge = dress(limb(rim, [.0017, .0017], 6, 150), 2);
  body(collarEdge, skin(0, 1));
  const face = new Group();
  head.add(face);
  figure.add(head);
  face.scale.set(.955, .955, .965);
  body(portrait(), skin(), face);

  // The upper arm is only a shadow of colour inside the sleeve.
  const veil = film(own(), `varying vec3 normalV, eye; void main() { vec4 m = modelViewMatrix * vec4(position, 1.); normalV = normalMatrix * normal; eye = -m.xyz; gl_Position = projectionMatrix * m; }`,
    `uniform float top; varying vec3 normalV, eye; ${PEN} void main() { if (top < 1.38) discard; float f = abs(dot(normalize(normalV), normalize(eye))); gl_FragColor = lay(vec3(.022, .055, .15), .62, AZURE * .28 * pow(1. - f, 2.2)); }`, FrontSide);
  const limbs = [1, -1].map((side, i) => {
    const fore = dress(cut([[-.05, .001, .001], [-.02, .030, .031], [.10, .036, .036], [.35, .033, .033], [.70, .024, .023], [1, .0195, .0155], [1.03, .015, .012]], undefined, 20, 3));
    const upper = dress(cut([[-.08, .001, .001], [-.02, .040, .040], [.25, .043, .043], [.7, .037, .037], [1, .033, .033], [1.06, .001, .001]], undefined, 20, 3));
    const palm = skin(.25);
    return { side, i, upper: show(upper, veil, 2.6), fore: body(fore, skin()), hand: body(hand(-side), palm), curl: palm.uniforms.curl,
      reach: new Vector3(), finger: new Vector3(), palm: new Vector3() };
  });

  /* The letter: a back, a card and four hinged flaps. */
  const wide = .196, tall = .136;
  figure.add(letter);
  const level = { value: 1 }, write = { value: 1 };
  const paper = (w: number, h: number, form: number, bow = 0) => film(own({ size: { value: new Vector2(w, h) }, form: { value: form }, bow: { value: bow }, level, write }), PAPER_VERTEX, PAPER_FRAGMENT);
  const sheet = (w: number, h: number) => { const g = new PlaneGeometry(w, h, 1, 8); g.translate(0, h / 2, 0); return g; };
  const back = show(sheet(wide, tall), paper(wide, tall, 0), 7, letter);
  (back.material.uniforms.form as { value: number }).value = 2;
  back.position.y = -tall / 2;
  const card = show(sheet(wide * .91, tall * .90), paper(wide * .91, tall * .90, 1, .006), 8, letter);
  card.position.set(0, -tall * .45, .002);
  const flaps = [[1, 0], [-1, 0], [0, -1], [0, 1]].map(([x, y], k) => {
    const long = y !== 0, w = long ? wide : tall, depth = (long ? tall : wide) * (k === 3 ? .60 : .515);
    const edge = new Group(), hinge = new Group();
    edge.position.set(x * wide / 2, y * tall / 2, .004 + .0016 * k);
    edge.rotation.z = Math.atan2(x, -y);
    show(triangle(w, depth), paper(w, depth, 0, .012), 9 + k, hinge);
    edge.add(hinge);
    letter.add(edge);
    return hinge;
  });
  const sealColor = new Color(), honey = new Color(0xffc56e), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const sealMaterial = new MeshBasicMaterial({ transparent: true, toneMapped: false });
  const seal = new Mesh(new SphereGeometry(.0115, 24, 12), sealMaterial);
  seal.scale.z = .32;
  seal.position.set(0, tall * .56, -.004);
  seal.renderOrder = 14;
  flaps[3].add(seal);
  const sealGlow = glow(0xffc56e, .10, .7);
  sealGlow.renderOrder = 15;
  seal.add(sealGlow);
  sealGlow.scale.set(.075, .075, 1);

  const threadMaterial = film(own({ alone: { value: 0 }, think: { value: 0 }, talk: { value: 0 }, turn: { value: 0 }, feed: { value: 1 }, amount: { value: 1 },
    letter: { value: letter.position }, source: { value: new Vector3() } }), THREAD_VERTEX, THREAD_FRAGMENT);
  show(threads(), threadMaterial, 6.5);

  /* The well of light she is written from. */
  const floor = new PlaneGeometry(1.18, 1.18);
  floor.rotateX(-pi / 2);
  const well = show(floor, film(own({ open: { value: 1 } }), `varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, /* glsl */ `
    uniform float clock, wait, consent, open, voice, night;
    varying vec2 at;
    ${PEN}
    void main() {
      float r = length(at), a = atan(at.y, at.x);
      if (r > .585) discard;
      vec3 hue = mix(mix(PEARL, AMBER, wait), MINT, consent);
      float R = .505 * open, unit = .034;
      float x = (a / 6.2831853 + .5) * floor(6.2831853 * .505 / unit);
      float ink = 0.;
      float band = (r - R) / unit;
      if (abs(band) < 1.) ink = script(vec2(x, -band), 9.) * smoothstep(0., .03, .5 - abs(a / 6.2831853));
      float run = pow(fract(a / 6.2831853 - clock * .05), 5.);
      float aa = fwidth(r);
      float ring = 1. - smoothstep(.0012, .0012 + aa * 1.3, abs(r - .565 * open));
      ring += .6 * (1. - smoothstep(.0008, .0008 + aa * 1.3, abs(r - .446 * open)));
      float pool = exp(-r * r * 12.) * .11;
      vec3 light = hue * (ink * (.34 + 1.1 * run) + ring * (.45 + .6 * run)) + mix(AZURE, hue, .25) * pool;
      gl_FragColor = lay(vec3(.02, .05, .13), .42 * smoothstep(.585, .50, r), light);
    }`), 0);
  root.add(well);
  well.position.y = .006;
  const shaftShape = cut([[.01, .30, .30], [.30, .345, .345], [.75, .42, .42]], undefined, 72, 4);
  const shafts = show(shaftShape, film(own({ level }), `varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, /* glsl */ `
    uniform float clock, night, wait, consent; varying vec3 at;
    ${PEN}
    void main() {
      float a = atan(at.x, at.z);
      float beam = pow(.5 + .5 * sin(a * 9. + clock * .21), 6.) + .8 * pow(.5 + .5 * sin(a * 14. - clock * .17 + 2.), 9.);
      float fade = smoothstep(.75, .0, at.y) * smoothstep(.0, .22, at.y);
      vec3 hue = mix(mix(mix(AZURE, PEARL, .3), AMBER, wait * .6), MINT, consent * .5);
      gl_FragColor = lay(vec3(0.), 0., hue * beam * fade * fade * mix(.030, .06, night));
    }`), 1);
  root.add(shafts);

  const halo = glow(0x5f9dff, 1.15, .16), warmth = glow(0xffbf70, .46, .34), aura = glow(0x8fbcff, .62, .20);
  halo.position.set(0, .72, -.22);
  aura.position.set(0, 1.60, -.20);
  for (const lamp of [halo, warmth, aura]) { lamp.renderOrder = -1; figure.add(lamp); }

  /* Performance. */
  const up = new Vector3(0, 1, 0), v = new Vector3(), dir = new Vector3(), pole = new Vector3(), tip = new Vector3();
  const x = new Vector3(), y = new Vector3(), z = new Vector3(), basis = new Matrix4();
  const stance = shared.stance.value;
  const carry = (p: Vector3) => {
    const k = smoothstep(p.y, .15, 1.45), a = stance.w * smoothstep(p.y, .55, 1.3), hip = bell((p.y - .93) / .27);
    const px = p.x * cos(a) + p.z * sin(a), pz = -p.x * sin(a) + p.z * cos(a);
    p.x = px + stance.x * k + stance.z * hip;
    p.z = pz + stance.y * k;
    return p;
  };
  const sum = (target: Vector3, w: number, a: number, b: number, c: number) => { target.x += a * w; target.y += b * w; target.z += c * w; };
  const link = (mesh: Mesh, from: Vector3, to: Vector3) => {
    dir.subVectors(to, from);
    mesh.position.copy(from);
    mesh.scale.y = dir.length();
    mesh.quaternion.setFromUnitVectors(up, dir.normalize());
  };
  let phase = 5, mood = 'idle', trailX = 0, trailZ = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, t = live ? f.time : 3.4;
    if (mood !== f.mood) { mood = f.mood; phase = 0; }
    phase = live ? phase + f.dt : 5;
    const beat = live ? f.beat : 0, voice = live ? f.voice : .42 * w.speaking;
    const idle = w.idle, hear = w.listening, think = w.thinking, talk = w.speaking, need = w['needs-you'], yes = w.approved, away = w.unbound;
    const breath = sin(t * 1.35), slow = sin(t * .57 + .6);
    root.visible = f.presence > .001;
    const there = smoothstep(f.presence, 0, 1), here = there * (1 - smoothstep(away, .05, .98));

    shared.clock.value = t;
    shared.night.value = f.night;
    shared.voice.value = voice;
    shared.wait.value = need;
    shared.consent.value = yes;
    shared.wave.value = Math.min(2, phase * .9);
    shared.hush.value = hear;
    shared.top.value = here * 2.42 - .04;
    shared.written.value = smoothstep(here, .70, 1);
    head.visible = here > .72;

    const follow = live ? 4.5 : 1e3, step = Math.max(f.dt, live ? 0 : 1);
    trailX = damp(trailX, live ? MathUtils.clamp(-f.travel.x * .16, -.05, .05) : 0, follow, step);
    trailZ = damp(trailZ, live ? MathUtils.clamp(-f.travel.z * .16, -.05, .05) : 0, follow, step);
    shared.drift.value.set(trailX, 0, trailZ);

    // Weight rests on one hip. The rest of her follows the reader or the page.
    stance.x = .010 * slow - trailX * .35 + .012 * think - .010 * hear;
    stance.y = .004 * breath + .042 * hear + .020 * need + .012 * talk + .018 * yes * beat - trailZ * .3;
    stance.z = -.016 + .006 * slow - .008 * think + .010 * hear;
    stance.w = .10 * idle + .24 * f.look.yaw * (hear + talk + need) + .17 * think + .035 * sin(t * .8) * talk - .06 * yes;
    figure.position.y = .008 * breath + .006;
    figure.rotation.y = .30 * (1 - there) - .25 * away;

    // Where the letter floats in each part of the conversation.
    const p = letter.position.set(0, 0, 0);
    sum(p, idle, .002, 1.105 + .008 * sin(t * 1.35 + .7), .315);
    sum(p, hear, -.055, 1.085 + .005 * breath, .315);
    sum(p, think, -.075, 1.055, .315);
    sum(p, talk, -.035, 1.135 + .012 * voice, .325);
    sum(p, need, .004 * slow, 1.19 + .008 * sin(t * 1.9), .455);
    sum(p, yes, 0, 1.145 - .015 * beat, .235);
    sum(p, away, 0, 1.15 + .012 * breath, .10);
    letter.rotation.set(-.42 * idle - .62 * hear - .72 * think - .34 * talk - .09 * need - .16 * yes,
      .13 * idle + .10 * sin(t * .62) * idle + .20 * hear + .18 * think + .10 * talk + .06 * sin(t * .9) * need + .42 * sin(t * .5) * away,
      .04 * slow * idle - .07 * hear + .05 * think + .03 * sin(t * 1.4) * talk, 'YXZ');
    const present = smoothstep(there, .52, .92);
    letter.visible = present > .001;
    letter.scale.setScalar(Math.max(.001, present) * (1 + .13 * need + .05 * beat * yes));
    level.value = present;
    // Folds open in turn, like someone taking care with good paper.
    const open = (k: number) => {
      const turn = live ? smoothstep(phase, .10 + .13 * (3 - k), .75 + .13 * (3 - k)) : 1;
      const back = live ? 1 - smoothstep(phase, .10 + .15 * k, .55 + .15 * k) : 0;
      const ease = .10 + .05 * sin(t * 1.35 + k * 1.6);
      const page = .5 + .5 * sin(t * 1.25 - k * 1.57);
      return idle * (ease + (k === 3 ? .50 : .16)) + hear * (.85 + .05 * breath) * turn + think * (.35 + .75 * page)
        + talk * (2.05 + .16 * voice) * turn + need * (k === 3 ? 2.55 : 2.25) * turn + yes * 1.9 * back + away * .03;
    };
    flaps.forEach((hinge, k) => { hinge.rotation.x = open(k); });
    write.value = idle + hear + think + yes + away + (talk + need) * (live ? smoothstep(phase, .35, 1.9) : 1);
    const rise = (talk * .38 + need * .52) * (live ? smoothstep(phase, .45, 1.1) : 1);
    card.position.y = -tall * .45 + rise * tall;
    card.position.z = .002 + .012 * rise;
    sealColor.copy(honey).lerp(amber, need).lerp(mint, yes);
    sealMaterial.color.copy(sealColor).multiplyScalar(1.1);
    sealGlow.material.color.copy(sealColor);
    sealGlow.material.opacity = (.42 + .10 * breath + .4 * yes + .25 * need) * present;
    warmth.material.color.copy(sealColor);
    warmth.position.copy(p).setZ(p.z - .05);
    warmth.material.opacity = present * (.20 + .15 * need + .10 * voice + .12 * yes + .08 * beat);
    halo.material.opacity = .15 * here;
    aura.material.opacity = .19 * smoothstep(here, .7, 1);

    // The writing hand leads its line around the air.
    const turn = t * 1.75 + 1.2;
    trace(turn, tip);
    for (const { side, i, upper, fore, hand: mesh, curl, reach, finger, palm } of limbs) {
      const lead = side > 0;
      reach.set(0, 0, 0); finger.set(0, 0, 0); palm.set(0, 0, 0);
      const bob = .006 * sin(t * 1.35 + .3 + i * .5);
      // At rest the two hands cradle the letter without touching it.
      sum(reach, idle, side * .150, 1.005 + bob, .232); sum(finger, idle, -side * .50, .20, .82); sum(palm, idle, -side * .55, .82, -.10);
      if (lead) {
        sum(reach, hear, .176, 1.335 + .5 * bob, .172); sum(finger, hear, -.10, .92, .26); sum(palm, hear, -.42, -.10, .85);
        // Fingertips meet the line, so set the wrist back along the finger.
        sum(finger, think, -.30, .50, .81); sum(palm, think, -.62, -.55, .10);
        v.set(-.30, .50, .81).normalize();
        sum(reach, think, tip.x - v.x * .150 + .012, tip.y - v.y * .150, tip.z - v.z * .150);
        sum(reach, talk, .262 + .018 * sin(t * 1.7), 1.165 + .030 * sin(t * 2.3) + .03 * voice, .235);
        sum(finger, talk, .42, .42 + .2 * voice, .74); sum(palm, talk, -.38, .86, .22);
        sum(reach, yes, .062, 1.095 - .02 * beat, .178); sum(finger, yes, -.72, .55, .20); sum(palm, yes, -.10, .10, -1);
      } else {
        sum(reach, hear, -.165, .995 + bob, .222); sum(finger, hear, .55, .16, .80); sum(palm, hear, .38, .92, -.12);
        sum(reach, think, -.180, .965 + bob, .222); sum(finger, think, .55, .14, .80); sum(palm, think, .36, .92, -.12);
        sum(reach, talk, -.165, 1.015 + bob, .238); sum(finger, talk, .58, .22, .78); sum(palm, talk, .42, .90, -.12);
        sum(reach, yes, -.078, 1.065 - .02 * beat, .172); sum(finger, yes, .74, .50, .22); sum(palm, yes, .10, .10, -1);
      }
      sum(reach, need, side * .142, 1.075 + bob, .322); sum(finger, need, -side * .30, .34, .88); sum(palm, need, -side * .62, .78, -.05);
      sum(reach, away, side * .20, .90, .10); sum(finger, away, 0, -.9, .3); sum(palm, away, -side, 0, .1);
      curl.value = .30 * idle + .16 * hear + (lead ? .42 : .22) * think + (lead ? .05 + .12 * sin(t * 2.3) : .2) * talk + .12 * need + .10 * yes + .3 * away;

      const [shoulder, elbow, wrist] = [joints[i * 3], joints[i * 3 + 1], joints[i * 3 + 2]];
      carry(shoulder.set(side * .146, 1.377 + .003 * breath + (lead ? .008 * hear : 0), -.008));
      const a = .282, b = .262;
      wrist.copy(reach);
      v.subVectors(wrist, shoulder);
      const far = Math.min(v.length(), a + b - .004);
      v.normalize();
      wrist.copy(shoulder).addScaledVector(v, far);
      pole.set(side * .85, -1, -.55).addScaledVector(v, -v.dot(pole)).normalize();
      const along = (a * a - b * b + far * far) / (2 * far);
      elbow.copy(shoulder).addScaledVector(v, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
      link(upper, shoulder, elbow);
      link(fore, elbow, wrist);
      y.copy(finger).normalize();
      z.copy(palm).addScaledVector(y, -palm.dot(y)).normalize();
      x.crossVectors(y, z);
      mesh.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
      mesh.position.copy(wrist).addScaledVector(y, .012);
    }

    carry(head.position.set(0, 1.484, -.003));
    const attend = .30 * idle + .95 * hear + .72 * talk + .85 * need + .55 * yes;
    head.rotation.set(
      .13 * idle + .02 * breath * idle + .02 * hear + .24 * think + .03 * talk - .045 * voice + .02 * need + .06 * yes + .26 * beat * yes + f.look.pitch * attend,
      .06 * idle + .10 * sin(t * .43) * idle + .19 * think + .06 * sin(turn) * think + .05 * sin(t * 1.1) * talk + f.look.yaw * attend + stance.w * .4,
      .030 * slow * idle - .125 * hear + .055 * think + .025 * sin(t * 1.6) * talk - .050 * need, 'YXZ');

    const u = threadMaterial.uniforms;
    u.think.value = think * (live ? smoothstep(phase, .2, .9) : 1);
    u.talk.value = talk;
    u.turn.value = turn;
    u.feed.value = .9 * idle + .35 * hear + .55 * think + .6 * talk + .75 * need + .35 * yes;
    const alone = away > .6;
    u.alone.value = Number(alone);
    if (alone) u.think.value = smoothstep(away, .6, 1);
    if (alone) u.feed.value = 0;
    u.amount.value = alone ? present : here * present;
    carry((u.source.value as Vector3).set(-.135, 1.03, .06));
    (well.material.uniforms.open as { value: number }).value = .55 + .45 * there - .12 * away;
    shafts.visible = here > .02;
  } };
}
