import {
  BackSide, BufferAttribute, BufferGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, FrontSide, Group, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  RingGeometry, ShaderMaterial, TubeGeometry, CatmullRomCurve3, Vector3, type IUniform, type Object3D, type Side,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Skin, type Point } from './etch';
import { bell, cos, cut, pi, sin, type Section } from './form';
import { sculpt } from './sculpt';

type Uniforms = Record<string, IUniform>;
const { smoothstep, lerp } = MathUtils;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const tau = pi * 2;
/** The voice begins at the collar. Every reveal and every pulse travels out from here. */
const HEART = 1.38;
const random = (n: number) => { const x = sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/* ------------------------------------------------------------------ light */

// Everything is drawn premultiplied. A surface can add light and hold back
// the wall behind it together, so the figure survives a sunlit hall.
const blend = {
  transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
} as const;

const AUDIO = /* glsl */ `
  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  // Syllables inside phrases. One value per bar of the recording.
  float loudness(float bar, float seed) {
    float phrase = .5 + .5 * sin(bar * .131 + seed * 41.) * sin(bar * .047 + seed * 17.3);
    float syllable = .5 + .5 * sin(bar * .53 + seed * 9.);
    return (.10 + .90 * phrase * phrase) * (.42 + .58 * syllable) * (.55 + .45 * hash(bar + seed * 91.));
  }
  // A mirrored recording, half height 1. It settles to its own envelope when too fine to draw.
  float recording(float x, float s, float seed, float gain) {
    float bar = floor(x), fw = fwidth(x);
    float h = clamp(loudness(bar, seed) * gain, .04, .96);
    float edge = max(.05, fwidth(s) * .8);
    float tall = 1. - smoothstep(h - edge, h + edge, abs(s));
    float slot = 1. - smoothstep(.25, .25 + max(.12, fw), abs(fract(x) - .5));
    return tall * mix(slot, .55, smoothstep(.35, .9, fw));
  }`;

const BEND = /* glsl */ `
  #ifdef ARM
  uniform vec3 shoulder, elbow, wrist, hinge;
  // The sleeve is woven straight, then laid along the two bones and round the elbow.
  void pose(inout vec3 p, inout vec3 n) {
    float u = p.y, h = .15;
    vec3 a = elbow - shoulder, b = wrist - elbow, c, t;
    if (u < .5 - h) { c = shoulder + a * 2. * u; t = a; }
    else if (u > .5 + h) { c = elbow + b * (2. * u - 1.); t = b; }
    else {
      float k = (u - .5 + h) / (2. * h);
      vec3 from = elbow - a * 2. * h, to = elbow + b * 2. * h;
      c = mix(mix(from, elbow, k), mix(elbow, to, k), k);
      t = mix(a, b, k);
    }
    t = normalize(t);
    vec3 side = normalize(cross(hinge, t));
    p = c + hinge * p.x + side * p.z;
    n = hinge * n.x + side * n.z + t * n.y;
  }
  #elif defined(HAND)
  uniform float curl;
  void pose(inout vec3 p, inout vec3 n) {
    float d = max(0., p.y - .078), a = d * curl, k = max(curl, .001);
    float z = p.z, c = cos(a), s = sin(a);
    if (d > 0.) { p.y = .078 + s / k - z * s; p.z = (1. - c) / k + z * c; }
    n.yz = vec2(n.y * c - n.z * s, n.y * s + n.z * c);
  }
  #elif defined(GOWN)
  uniform vec3 drift;
  uniform float stride;
  void pose(inout vec3 p, inout vec3 n) {
    float low = smoothstep(1.05, .05, p.y);
    p.x += drift.x * low * low + .010 * low * sin(clock * .83 + p.y * 3.1 + p.z * 5.);
    p.z += drift.z * low * low + .008 * low * sin(clock * .67 + p.y * 2.3 + p.x * 6.);
    float knee = exp(-pow((p.y - .52) / .2, 2.)) * smoothstep(-.02, .12, p.z);
    p.z += stride * knee * sign(p.x) * smoothstep(0., .05, abs(p.x)) * .06;
  }
  #else
  void pose(inout vec3 p, inout vec3 n) {}
  #endif`;

function shared() {
  return {
    clock: { value: 0 }, voice: { value: 0 }, night: { value: 0 }, reveal: { value: 2 }, toRig: { value: new Matrix4() },
    signal: { value: new Color(TONE.light) }, gain: { value: .6 }, pulse: { value: 0 }, inward: { value: 0 }, hush: { value: 0 },
    drift: { value: V() }, stride: { value: 0 }, flash: { value: 0 },
  };
}
type Shared = ReturnType<typeof shared>;

const REVEAL = /* glsl */ `
  float frontier = reveal - fray * step(reveal, 1.6) - abs(level - ${HEART.toFixed(2)});
  if (frontier < 0.) discard;
  float birth = exp(-frontier * 70.) * step(reveal, 1.6);
  // A phrase crosses the figure. It leaves with speech and arrives with listening.
  float reach = abs(level - ${HEART.toFixed(2)});
  float wave = fract(reach * .95 - clock * .42 * (1. - 2. * inward));
  float phrase = exp(-pow((wave - .5) * 6.5, 2.)) * pulse;`;

/** The quiet volume inside the lines. It carries form, and keeps far layers behind near ones. */
function volume(u: Shared, own: Uniforms, defines: Record<string, string> = {}) {
  return new ShaderMaterial({
    ...blend, side: 'SOLID' in defines ? DoubleSide : FrontSide, depthWrite: true, defines, uniforms: { ...u, ...own },
    vertexShader: /* glsl */ `
      uniform mat4 toRig; uniform float clock;
      attribute float kind;
      #ifdef FACE
      attribute vec2 map;
      varying vec2 vMap;
      #endif
      varying vec3 vN, vEye, vRest; varying float level, vKind;
      ${BEND}
      void main() {
        vec3 p = position, n = normal;
        vRest = position; vKind = kind;
        #ifdef FACE
        vMap = map;
        #endif
        pose(p, n);
        vec4 q = modelViewMatrix * vec4(p, 1.);
        level = (toRig * modelMatrix * vec4(p, 1.)).y;
        vN = normalMatrix * n; vEye = -q.xyz;
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock, voice, night, reveal, gain, pulse, inward, hush, flash; uniform vec3 signal;
      varying vec3 vN, vEye, vRest; varying float level, vKind;
      #ifdef FACE
      varying vec2 vMap;
      #endif
      ${AUDIO}
      void main() {
        float fray = .10;
        ${REVEAL}
        vec3 n = normalize(vN), v = normalize(vEye);
        if (dot(n, v) < 0.) n = -n;
        float facing = clamp(dot(n, v), 0., 1.);
        float rim = pow(1. - facing, 2.7);
        float key = max(0., dot(n, normalize(vec3(-.62, .62, .48))));
        float back = max(0., dot(n, normalize(vec3(.86, .22, -.12))));
        vec3 cool = vec3(.20, .27, .62), pearl = vec3(1., .90, .74);
        float a = .60;
        vec3 c = cool * (.075 + .10 * back) + signal * (.004 + .035 * key * key);
        c += mix(signal, pearl, .35) * rim * .34 + vec3(.32, .42, 1.) * back * back * .07;
        #ifdef CAP
          a = .93; c = c * .7 + mix(signal, pearl, .3) * (.075 + .10 * key) + cool * .05;
        #endif
        #ifdef FACE
          // Stacked recordings bend over the brow, the bridge of the nose and the lips.
          vec3 mm = vRest * 1000.;
          a = .94;
          float lamp = max(0., dot(n, normalize(vec3(-.46, .52, .72))));
          vec3 flesh = mix(vec3(1., .46, .14), signal * mix(vec3(1.), signal, .5), .18);
          c = flesh * (.075 + .92 * pow(lamp, 2.8)) + cool * (.05 + .34 * back);
          c += mix(signal, pearl, .45) * rim * .55 + vec3(.32, .42, 1.) * back * back * .34;
          if (vKind < .5) {
            float row = (mm.y + .10 * mm.z) / 3.7;
            float id = floor(row);
            float x = mm.x * .30 + 40. + clock * 1.6;
            float amp = (.16 + .26 * gain) * loudness(floor(x), hash(id) * 3.) * (1. - .8 * smoothstep(0., 60., mm.z) * smoothstep(52., 30., abs(mm.x)));
            float fw = max(.02, fwidth(row));
            float d = abs(fract(row) - .5);
            float line = 1. - smoothstep((.05 + amp), (.05 + amp) + fw * 1.2, d);
            line = mix(line, .28, smoothstep(.35, .8, fw));
            vec2 eye = (vec2(abs(mm.x) - 32., mm.y - 134.)) / vec2(22., 12.);
            vec2 lip = (vec2(mm.x, mm.y - 71.)) / vec2(26., 11.);
            float calm = 1. - .92 * max(exp(-dot(eye, eye)), exp(-dot(lip, lip)));
            calm *= .18 + .82 * smoothstep(20., 58., length(vec2(mm.x, (mm.y - 105.) * .62)));
            c += flesh * vec3(.9, .34, .28) * exp(-dot(lip, lip) * 3.) * .16;
            c += mix(signal, pearl, .22) * line * calm * (.10 + .30 * key + .26 * back);
            c += signal * phrase * line * .3 * calm;
          } else if (vKind < 3.5) {
            c = flesh * .035 + cool * .02;
          } else {
            // Clear, lowered eyes: a warm iris, a dark centre and one small light.
            vec2 e = (vMap - .5) * vec2(30., 6.4);
            float r = length(e - vec2(0., .5));
            float iris = 1. - smoothstep(4.4, 5.1, r);
            c = pearl * (.17 + .12 * lamp) + cool * .09;
            c = mix(c, signal * signal * (.10 + .50 * smoothstep(1.4, 4.2, r)), iris);
            c = mix(c, vec3(.012, .010, .020), 1. - smoothstep(1.5, 2.1, r));
            c += pearl * (1. - smoothstep(.5, 1.0, length(e - vec2(-1.5, 1.6)))) * .9;
          }
        #endif
        #ifdef HAND
          a = .9;
          c += mix(signal, pearl, .3) * (.17 + .56 * key + .42 * rim) + cool * .20;
          float knuckle = sin(vRest.y * 900.) * .5 + .5;
          c += signal * knuckle * knuckle * .10;
        #endif
        c += signal * (phrase * .10 + flash * .10) + signal * birth * .5;
        c *= 1. - .30 * hush;
        a *= mix(1., .82, night);
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }`,
  });
}

/** One ribbon per recording. Its edges are empty air until somebody speaks. */
function strands(u: Shared, own: Uniforms, side: Side, defines: Record<string, string> = {}) {
  return new ShaderMaterial({
    ...blend, side, depthWrite: false, defines, uniforms: { ...u, ...own },
    vertexShader: /* glsl */ `
      uniform mat4 toRig; uniform float clock, voice, gain;
      attribute vec4 track;
      varying vec4 vTrack; varying vec3 vN, vEye; varying float level;
      ${BEND}
      void main() {
        vec3 p = position, n = normal;
        // The string itself moves in depth, so the wave has parallax.
        float hum = sin(track.y * 46. - clock * 5.2 + track.z * 40.) * sin(track.y * 13. - clock * 1.7 + track.z * 19.);
        #ifndef ARM
          p += n * hum * (.0016 + .0075 * voice) * track.w;
        #else
          p.xz += n.xz * hum * (.0012 + .006 * voice) * track.w;
        #endif
        pose(p, n);
        vec4 q = modelViewMatrix * vec4(p, 1.);
        level = (toRig * modelMatrix * vec4(p, 1.)).y;
        vTrack = track; vN = normalMatrix * n; vEye = -q.xyz;
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock, voice, night, reveal, gain, pulse, inward, hush, flash; uniform vec3 signal;
      varying vec4 vTrack; varying vec3 vN, vEye; varying float level;
      ${AUDIO}
      void main() {
        float fray = .13 * vTrack.z;
        ${REVEAL}
        vec3 n = normalize(vN), v = normalize(vEye);
        float front = gl_FrontFacing ? 1. : 0.;
        if (dot(n, v) < 0.) n = -n;
        float rim = pow(1. - clamp(dot(n, v), 0., 1.), 1.7);
        float key = max(0., dot(n, normalize(vec3(-.62, .62, .48))));
        float back = max(0., dot(n, normalize(vec3(.86, .22, -.12))));
        float s = vTrack.x, seed = vTrack.z;
        float speed = mix(9., 23., seed) * (1. - 2. * inward);
        float bars = recording(vTrack.y * 190. - clock * speed, s, seed, gain * (.85 + .8 * phrase + 1.1 * voice));
        float w = fwidth(s);
        float thread = exp(-pow(s / max(.12, w * .55), 2.)) * min(1., .55 + .12 / max(w, .12));
        float ink = max(thread * .62, bars) * vTrack.w;
        vec3 cool = vec3(.36, .48, 1.), pearl = vec3(1., .93, .80);
        vec3 tint = mix(signal * mix(vec3(1.), signal, .35), pearl, .04 + .30 * key * key + .24 * bars);
        tint = mix(tint, cool, clamp(.95 * back + .07 * (1. - key), 0., .86));
        float power = .30 + .66 * key + .30 * rim + .50 * back;
        power *= .72 + .55 * bars;
        #ifdef CAP
        power *= .70;
        #endif
        power += phrase * .30 + voice * .22 * bars + flash * .35;
        power *= mix(.40, 1., front) * (1. - .42 * hush);
        vec3 c = tint * ink * power + pearl * birth * ink;
        gl_FragColor = vec4(c, ink * mix(.35, .72, front));
        #include <colorspace_fragment>
      }`,
  });
}

/* --------------------------------------------------------------- geometry */

type Sample = { p: Vector3; n: Vector3 };

class Weave {
  private position: number[] = [];
  private normal: number[] = [];
  private track: number[] = [];
  private index: number[] = [];
  /** Lay a ribbon over a surface. `metric` converts the second axis into metres. */
  lay(path: Sample[], width: number, seed: number, metric = 1, narrow?: (y: number) => number) {
    const from = this.position.length / 3, last = path.length - 1;
    const t = V(), side = V();
    let length = 0;
    path.forEach(({ p, n }, i) => {
      t.subVectors(path[Math.min(last, i + 1)].p, path[Math.max(0, i - 1)].p);
      t.y *= metric;
      side.crossVectors(t, n).normalize().multiplyScalar(width / 2 * (narrow?.(p.y) ?? 1));
      side.y /= metric;
      if (i) {
        const q = path[i - 1].p;
        length += Math.hypot(p.x - q.x, (p.y - q.y) * metric, p.z - q.z);
      }
      const end = Math.min(1, i / 2.5, (last - i) / 2.5) * .92 + .08;
      for (const s of [-1, 1]) {
        this.position.push(p.x + s * side.x, p.y + s * side.y, p.z + s * side.z);
        this.normal.push(n.x, n.y, n.z);
        this.track.push(s, length, seed, end);
      }
      const k = from + i * 2;
      if (i < last) this.index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    });
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('track', new Float32BufferAttribute(this.track, 4));
    g.setIndex(this.index);
    return g;
  }
}

function plain(g: BufferGeometry, kind = 0) {
  g.setAttribute('kind', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(kind), 1));
  return g;
}

/** Far threads, the volume, then the near threads. The order holds from every side. */
function layers(parent: Object3D, u: Shared, own: Uniforms, body: BufferGeometry, weave: BufferGeometry | null,
  defines: Record<string, string> = {}, order = 0) {
  const parts: Mesh[] = [];
  const add = (g: BufferGeometry, m: ShaderMaterial, renderOrder: number) => {
    const mesh = new Mesh(g, m);
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    parent.add(mesh);
    parts.push(mesh);
  };
  if (weave) add(weave, strands(u, own, BackSide, defines), 1);
  add(body, volume(u, own, defines), 2 + order);
  if (weave) add(weave, strands(u, own, FrontSide, defines), 4);
  return parts;
}

// height, half width, half depth, centre z, centre x
const FIGURE: Section[] = [
  [.055, .262, .232, -.012, -.012], [.20, .246, .214, -.012, -.010], [.40, .216, .182, -.008, -.004],
  [.60, .190, .154, -.004, .004], [.80, .174, .130, -.004, .012], [.93, .156, .113, -.002, .012],
  [1.06, .121, .090, .006, .006], [1.17, .144, .105, .012, 0], [1.27, .176, .116, .012, -.002],
  [1.35, .190, .102, .004, -.003], [1.405, .168, .080, -.004, -.002], [1.445, .100, .062, -.006, 0],
  [1.475, .057, .055, -.006, 0], [1.52, .047, .049, -.004, 0], [1.60, .045, .046, -.008, 0],
];

function silhouette(angle: number, y: number, out: Vector3, lift = 0) {
  const a = Math.atan2(sin(angle), cos(angle));
  let i = 0;
  while (i < FIGURE.length - 2 && y > FIGURE[i + 1][0]) i++;
  const p = FIGURE[Math.max(0, i - 1)], q = FIGURE[i], r = FIGURE[i + 1], s = FIGURE[Math.min(FIGURE.length - 1, i + 2)];
  const h = r[0] - q[0], k = MathUtils.clamp((y - q[0]) / h, 0, 1);
  const at = (n: number) => {
    const b = q[n]!, c = r[n]!;
    const m0 = (c - p[n]!) / (r[0] - p[0]) * h, m1 = (s[n]! - b) / (s[0] - q[0]) * h;
    return b + k * (m0 + k * (3 * (c - b) - 2 * m0 - m1 + k * (2 * (b - c) + m0 + m1)));
  };
  // Folds open below the hip. One knee carries the cloth forward.
  const low = smoothstep(.98 - y, 0, .93);
  const fold = 1 + low * (.085 * sin(a * 7 + 2.2 * y) + .035 * sin(a * 12 - 3 * y + 1));
  const w = at(1) * fold + lift, d = at(2) * fold + lift;
  out.set(at(4) + sin(a) * w, y, at(3) + cos(a) * d);
  out.z += .034 * bell((y - .55) / .2) * bell((a - .55) / .5);
  // Shoulder blades, collarbones and the line of the sternum.
  out.z += .009 * bell((y - 1.36) / .035) * bell((Math.abs(a) - .75) / .4);
  return out;
}

function onFigure(a: number, y: number, lift = 0): Sample {
  const p = silhouette(a, y, V(), lift);
  const da = silhouette(a + .02, y, V(), lift).sub(silhouette(a - .02, y, V(), lift));
  const dy = silhouette(a, Math.min(1.60, y + .006), V(), lift).sub(silhouette(a, Math.max(.055, y - .006), V(), lift));
  return { p, n: da.cross(dy).normalize() };
}

function gown() {
  const rows = 84, sides = 96;
  const position: number[] = [], index: number[] = [], p = V();
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < sides; i++) {
      const a = i / sides * tau;
      silhouette(a, .10 + (1.60 - .10) * j / rows, p, -.004);
      position.push(p.x, p.y, p.z);
      if (j === rows) continue;
      const k = j * sides + i, m = j * sides + (i + 1) % sides;
      index.push(k, m, m + sides, k, m + sides, k + sides);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();

  const weave = new Weave();
  const count = 92;
  // The recordings wrap across the waist, then open into the long coat.
  for (let i = 0; i < count; i++) {
    const seed = random(i + 3), a0 = i / count * tau;
    const hem = .045 + .15 * seed * seed;
    const path: Sample[] = [];
    for (let j = 0; j <= 74; j++) {
      const y = 1.575 + (hem - 1.575) * j / 74;
      const twist = .62 * smoothstep(1.44 - y, 0, .58) - .34 * smoothstep(1.0 - y, 0, .9);
      path.push(onFigure(a0 + twist, y, .001));
    }
    weave.lay(path, .0135, seed, 1, (y) => 1 - .66 * smoothstep(y, 1.36, 1.49));
  }
  // A shawl collar crosses the heart in long parallel phrases and passes behind the neck.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const path: Sample[] = [];
      for (let j = 0; j <= 40; j++) {
        const t = j / 40;
        const a = side * (pi * (1 - t * 1.06) ** 1.0) - side * .02;
        const spread = i * .0112;
        const y = 1.490 - .035 * smoothstep(t, .15, .6) - spread * (1 - .3 * t) - (.335 + .07 * Number(side > 0)) * smoothstep(t, .48, 1) ** 1.25;
        path.push(onFigure(a, y, .010 + .010 * sin(pi * Math.min(1, t * 1.2)) - i * .0006));
      }
      weave.lay(path, .0066, random(i * 3 + side + 80));
    }
  }
  return { body: plain(g), weave: weave.geometry() };
}

/** A straight sleeve. Its second axis runs from 0 at the shoulder to 1 at the wrist. */
const BONES = [.283, .262] as const;
function sleeve(seed: number) {
  const span = BONES[0] + BONES[1];
  const radius = (u: number) => .058 - .013 * smoothstep(u, .05, .5) - .010 * smoothstep(u, .5, .72)
    + .026 * smoothstep(u, .66, .93) + .006 * bell((u - .62) / .12);
  const rows: Section[] = Array.from({ length: 15 }, (_, i) => {
    const u = i / 14 * .93;
    return [u, radius(u) - .002, (radius(u) - .002) * .93];
  });
  const body = plain(cut(rows, undefined, 28, 2));
  const weave = new Weave();
  const count = 26;
  for (let i = 0; i < count; i++) {
    const s = random(i + seed), path: Sample[] = [];
    const end = .955 - .07 * s * s;
    for (let j = 0; j <= 34; j++) {
      const u = j / 34 * end, a = i / count * tau + .9 * u;
      const r = radius(u);
      path.push({ p: V(sin(a) * r, u, cos(a) * r * .93), n: V(sin(a), 0, cos(a)).normalize() });
    }
    weave.lay(path, .0105, s, span);
  }
  return { body, weave: weave.geometry() };
}

/** Fingers along +Y, the palm toward +Z and the thumb on +X. */
function hand(side: number) {
  const palm = cut([
    [-.030, .019, .015], [0, .022, .0155], [.028, .034, .016], [.058, .0405, .0145], [.082, .039, .0115], [.094, .030, .006], [.097, .004, .002],
  ], undefined, 20, 2);
  const parts = [palm];
  const digit = (points: Point[], r: number) => {
    const g = new TubeGeometry(new CatmullRomCurve3(points.map((p) => V(...p))), 13, r, 9, false);
    const p = g.attributes.position, c = V(), q = V();
    const curve = g.parameters.path;
    for (let i = 0; i <= 13; i++) {
      curve.getPointAt(i / 13, c);
      const size = (1 - .24 * i / 13 + .07 * bell((i - 6) / 1.2)) * (i === 13 ? .06 : i === 12 ? .72 : 1);
      for (let j = 0; j <= 9; j++) {
        const k = i * 10 + j;
        q.fromBufferAttribute(p, k).sub(c).multiplyScalar(size).add(c);
        p.setXYZ(k, q.x, q.y, q.z);
      }
    }
    g.computeVertexNormals();
    parts.push(g);
  };
  const fingers = [[.0295, .076, .0088, .006], [.0105, .086, .0091, 0], [-.0095, .080, .0086, .004], [-.0285, .063, .0074, .011]];
  for (const [x, length, r, z] of fingers) {
    digit([[x * .93, .070, 0], [x * 1.02, .070 + length * .5, z * .3], [x * 1.08, .078 + length, z]], r);
  }
  digit([[.020, .012, .004], [.044, .036, .014], [.056, .064, .024], [.054, .088, .033]], .0104);
  const g = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  if (side < 0) {
    g.scale(-1, 1, 1);
    const index = g.index!.array;
    for (let i = 0; i < index.length; i += 3) { const k = index[i]; index[i] = index[i + 1]; index[i + 1] = k; }
  }
  return plain(g);
}

/** Collect the sculptor's relief as geometry. This figure supplies its own light. */
class Relief extends Engraving {
  private p: number[] = [];
  private i: number[] = [];
  private k: number[] = [];
  private m: number[] = [];
  at([x, y, z]: Point): Point {
    return [x * .001, (y - (this.stretch - 1) * Math.max(0, 138 - y)) * .001, (z < 0 ? z * .806 : z) * .001];
  }
  override patch(kind: number, cols: number, rows: number, draw: (u: number, v: number) => Point, _grooves = 1, loop = false) {
    const start = this.p.length / 3, count = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < count; i++) {
      this.p.push(...this.at(draw(i / cols, j / rows)));
      this.k.push(kind);
      this.m.push(i / cols, j / rows);
      if (j === rows || i === cols) continue;
      const a = start + j * count + i, b = start + j * count + (i + 1) % count;
      this.i.push(a, b, b + count, a, b + count, a + count);
    }
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('kind', new Float32BufferAttribute(this.k, 1));
    g.setAttribute('map', new Float32BufferAttribute(this.m, 2));
    g.setIndex(this.i);
    g.computeVertexNormals();
    return g;
  }
}

function bust() {
  const pen = new Relief();
  const form = sculpt('murmuration', pen);
  const { skull, height } = form;
  const face = pen.geometry();
  // The hair is parted high on one side. Each lock falls behind the cheek to a soft bob.
  const PART = -.42;
  const lock = (angle: number, v: number, lift: number, length = 0): Point => {
    const a = Math.atan2(sin(angle), cos(angle));
    // Sweep both ways from a high part, clearing the forehead.
    const parted = .40 * Math.tanh((a - PART) / .07) * bell((a + .12) / .95);
    const goal = a + parted, side = Math.abs(goal);
    const front = 1 - smoothstep(side, .72, 1.25);
    const end = 221 - 10 * side - 153 * smoothstep(side, .50, 1.34) - 14 * smoothstep(side, 1.7, 3) - length * (1 - front);
    // A fringe spends its whole length on the crown. Longer locks then hang.
    const share = lerp(.52, 1, smoothstep(end, 138, 172));
    const crown = Math.min(1, v / share);
    const top = Math.max(end, 150);
    const y = crown < 1 ? top + (height + 1 - top) * cos(crown * pi / 2)
      : top + (end - top) * (v - share) / Math.max(.001, 1 - share);
    const turn = a + parted * smoothstep(v, .10, .78) + .10 * sin(a) * v;
    const [x, , z] = skull(turn, Math.max(128, y));
    const fall = Math.max(0, 128 - y) / 80;
    const wave = 3.2 * sin(v * 9 + 1.4 * sin(turn)) * smoothstep(v, .35, .8);
    const r = 4 + lift + wave + 13 * smoothstep(v, .06, .7) + 9 * bell((turn - .5) / .7) * sin(pi * v) - 13 * fall * fall
      - front * smoothstep(v, .45, .97) * (12 + wave + 9 * bell((turn - .5) / .7) * sin(pi * v));
    return [x + sin(turn) * r - 10 * (1 - crown) * (1 - crown), y + (lift + 9) * cos(crown * pi / 2), z + cos(turn) * r];
  };
  const cap = new Relief();
  cap.stretch = pen.stretch;
  cap.patch(Skin, 110, 26, (u, v) => lock(PART + .05 + u * (tau - .10), .90 * (1 - v), -3.2));
  const weave = new Weave();
  const count = 136, p = V(), q = V();
  for (let layer = 0; layer < 2; layer++) for (let i = 0; i < count; i++) {
    const seed = random(i + layer * 200 + 7);
    const a = PART + .035 + (i + layer * .5) / count * (tau - .07);
    const path: Sample[] = [];
    const tip = layer ? .90 + .10 * seed : 1;
    for (let j = 0; j <= 26; j++) {
      const v = .03 + (tip - .03) * j / 26;
      const at = lock(a, v, layer * 4.5 + 1.8 * sin(i * .9), 12 * seed * seed);
      p.set(...cap.at(at));
      q.set(...cap.at(lock(a + .03, v, layer * 4.5))).sub(V(...cap.at(lock(a - .03, v, layer * 4.5))));
      const down = V(...cap.at(lock(a, Math.max(0, v - .02), layer * 4.5))).sub(V(...cap.at(lock(a, Math.min(1, v + .02), layer * 4.5))));
      path.push({ p: p.clone(), n: q.clone().cross(down).normalize() });
    }
    weave.lay(path, .0064, seed);
  }
  // Brows drawn as short overlapping notes, lifted a little at the inner end.
  for (const side of [-1, 1]) for (let i = 0; i < 11; i++) {
    const path: Sample[] = [], from = i / 11 * .74;
    for (let j = 0; j <= 8; j++) {
      const k = from + j / 8 * .30;
      const at = form.surface(side * (15 + 38 * k), 150.5 + 7.5 * sin(k * 2.5) - 5.5 * k + 1.3 * (i % 3 - 1), 1.5);
      path.push({ p: V(...cap.at(at)), n: V(side * .35 * k, .15, 1).normalize() });
    }
    // Keep the front of the ribbon facing out on both sides.
    if (side < 0) path.reverse();
    weave.lay(path, .0021, .2 + i * .05);
  }
  return { face, cap: cap.geometry(), weave: weave.geometry() };
}

/* ------------------------------------------------------------- the spools */

const REEL = .128;
function reel(u: Shared, own: Uniforms) {
  const node = new Group();
  const parts: BufferGeometry[] = [];
  const add = (g: BufferGeometry, part: number) => parts.push(plain(g.index ? g.toNonIndexed() : g, part));
  for (const z of [-.034, .034]) add(new RingGeometry(.012, REEL, 72, 1).translate(0, 0, z), 0);
  for (const z of [-.034, .034]) {
    add(new CylinderGeometry(REEL, REEL, .005, 72, 1, true).rotateX(pi / 2).translate(0, 0, z), 2);
  }
  add(new CylinderGeometry(.021, .021, .086, 28, 1, true).rotateX(pi / 2), 2);
  add(new CylinderGeometry(1, 1, .054, 56, 1, true).rotateX(pi / 2), 1);
  for (const z of [-.027, .027]) add(new RingGeometry(.2, 1, 56, 1).translate(0, 0, z), 3);
  const g = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  const mesh = new Mesh(g, new ShaderMaterial({
    ...blend, side: DoubleSide, depthWrite: false, uniforms: { ...u, ...own },
    vertexShader: /* glsl */ `
      uniform float pack;
      attribute float kind;
      varying vec3 vP, vN, vEye; varying float vKind;
      void main() {
        vec3 p = position;
        if (kind == 1. || kind == 3.) p.xy *= pack;
        vP = p; vKind = kind;
        vec4 q = modelViewMatrix * vec4(p, 1.);
        vN = normalMatrix * normal; vEye = -q.xyz;
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock, voice, night, hush, flash, pack, formed; uniform vec3 signal;
      varying vec3 vP, vN, vEye; varying float vKind;
      void main() {
        vec3 n = normalize(vN), v = normalize(vEye);
        float rim = pow(1. - abs(dot(n, v)), 2.2);
        float r = length(vP.xy), a = atan(vP.y, vP.x);
        vec3 pearl = vec3(1., .93, .80), c; float k;
        if (vKind < .5) {
          // Five long apertures. Only their cut edges and the engraved timing marks catch light.
          float u = r / ${REEL.toFixed(3)};
          float sweep = a * 5. / 6.2831853 + .55 * u;
          float x = abs(fract(sweep) - .5) * 6.2831853 * u / 5.;
          float half_ = .43 * u - .085;
          float slot = max(x - half_, abs(u - .60) - .25);
          float fw = max(.012, fwidth(u));
          if (slot < -.012) discard;
          float lip = 1. - smoothstep(0., fw * 1.3 + .012, abs(slot));
          float tick = step(.915, u) * step(u, .965) * (1. - smoothstep(.2, .42, abs(fract(a * 60. / 6.2831853) - .5)));
          float line = 1. - smoothstep(.006, .006 + fw, abs(u - .89));
          k = .42;
          c = signal * (.035 + .20 * rim) + vec3(.10, .16, .46) * .24;
          float ink = clamp(lip * .85 + tick * .55 + line * .5, 0., 1.);
          c += mix(signal, pearl, .45) * ink;
          k = mix(k, .8, ink);
        } else if (vKind < 2.) {
          float lay = .5 + .5 * sin(vP.z * 1500.);
          k = .5; c = signal * (.16 + .30 * lay + .5 * rim);
        } else if (vKind < 2.5) {
          k = .85; c = mix(signal, pearl, .5) * (.75 + .5 * rim);
        } else {
          // Every turn of the pack is a day already recorded.
          float turn_ = r * 620., fw = fwidth(turn_);
          float groove = mix(pow(.5 + .5 * sin(turn_), 3.), .32, smoothstep(1.4, 3.5, fw));
          float spoken = .4 + .6 * step(.35, fract(sin(floor(turn_ / 6.2831) * 12.99 + floor(a * 9.) * 3.7) * 437.5));
          k = .72; c = signal * (.12 + .74 * groove * spoken) + pearl * exp(-abs(r - pack) * 900.) * .6;
        }
        c *= (1. - .3 * hush) * (1. + .5 * flash);
        gl_FragColor = vec4(c, k * mix(1., .8, night)) * formed;
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = 5;
  node.add(mesh);
  return node;
}

/* --------------------------------------------------------------- the tape */

// Twelve stations in body space. The first and last meet the wound packs.
// Position, then the direction across the tape.
type Station = [number, number, number, number, number, number];
const OUT: Station = [-.366, 1.405, -.040, -.45, 0, .89];
const TAKE: Station = [.285, 1.498, .000, .45, 0, .89];
const PATHS: Record<Mood, Station[]> = {
  // A long bow below the waist, up through the hand, and one full curl beside the cheek.
  idle: [OUT, [-.405, 1.24, -.015, -.55, 0, .8], [-.425, 1.04, .075, -.5, .25, .8], [-.335, .885, .255, -.25, .8, .5],
    [-.120, .835, .385, .05, 1, .15], [.120, .905, .400, -.25, 1, 0], [.285, 1.060, .325, -.6, .8, .1],
    [.425, 1.215, .215, -.7, .55, .3], [.520, 1.395, .080, -.35, .2, .9], [.485, 1.575, .005, .1, .1, 1],
    [.385, 1.610, -.005, .35, 0, .9], TAKE],
  // Pulled straight. Nothing slackens while you talk.
  listening: [OUT, [-.385, 1.30, .015, -.5, .1, .8], [-.355, 1.215, .110, -.4, .5, .7], [-.265, 1.150, .225, -.2, .9, .4],
    [-.120, 1.105, .310, -.1, 1, .2], [.060, 1.085, .350, 0, 1, .05], [.240, 1.105, .320, -.15, 1, .1],
    [.360, 1.190, .220, -.4, .8, .3], [.430, 1.310, .110, -.4, .4, .8], [.430, 1.440, .030, .1, .1, 1],
    [.375, 1.510, .000, .4, 0, .9], TAKE],
  // The phrase in question is rolled into a loose scroll for a second look.
  thinking: [OUT, [-.400, 1.23, -.01, -.55, 0, .8], [-.375, 1.02, .100, -.4, .4, .8], [-.190, .905, .285, -.1, .85, .5],
    [.090, .900, .350, 0, .9, .4], [.300, .975, .330, -.45, .75, .5], [.355, 1.125, .285, -.7, .35, .6],
    [.235, 1.235, .290, .1, .75, .6], [.110, 1.120, .330, .6, .5, .6], [.235, 1.030, .380, 0, .85, .5],
    [.465, 1.200, .180, -.5, .5, .7], TAKE],
  // It opens wide, and the recorded voice travels its whole length.
  speaking: [OUT, [-.425, 1.27, .005, -.5, .1, .8], [-.485, 1.09, .110, -.4, .45, .75], [-.385, .955, .285, -.2, .9, .4],
    [-.165, .945, .430, 0, 1, .1], [.075, 1.010, .455, -.15, 1, 0], [.300, 1.095, .375, -.35, .9, .1],
    [.460, 1.225, .225, -.5, .6, .35], [.535, 1.410, .070, -.3, .2, .9], [.490, 1.600, .010, .1, .1, 1],
    [.380, 1.635, .000, .35, 0, .9], TAKE],
  // One memory is held upright between you, stopped on the frame that needs an answer.
  'needs-you': [OUT, [-.395, 1.24, .01, -.5, .1, .8], [-.365, 1.10, .140, -.4, .5, .7], [-.225, 1.080, .330, -.2, .9, .4],
    [-.065, 1.160, .475, 0, 1, .1], [.065, 1.215, .520, 0, 1, 0], [.200, 1.215, .490, 0, 1, 0],
    [.335, 1.200, .365, -.1, 1, .2], [.455, 1.270, .200, -.3, .7, .6], [.465, 1.430, .060, .1, .2, 1],
    [.385, 1.520, .005, .4, 0, .9], TAKE],
  // The finished reel closes overhead in one of the hall's arches.
  approved: [OUT, [-.425, 1.500, -.03, -.5, .1, .85], [-.418, 1.615, -.02, -.6, .15, .8], [-.345, 1.715, -.01, -.45, .45, .77],
    [-.225, 1.770, 0, -.25, .6, .76], [-.080, 1.800, 0, -.08, .64, .76], [.080, 1.800, 0, .08, .64, .76],
    [.225, 1.770, 0, .25, .6, .76], [.345, 1.715, 0, .45, .45, .77], [.418, 1.615, 0, .6, .15, .8],
    [.385, 1.530, 0, .5, 0, .85], TAKE],
  // The two spools keep a single loop turning between them.
  unbound: [OUT, [-.365, 1.27, .01, -.6, .1, .8], [-.290, 1.150, .05, -.5, .55, .7], [-.150, 1.075, .09, -.1, .8, .6],
    [.010, 1.100, .12, -.3, .75, .6], [.105, 1.200, .08, -.7, .3, .65], [.000, 1.295, .02, 0, .8, .6], [-.105, 1.200, -.03, .7, .3, .65],
    [-.010, 1.100, -.03, .3, .75, .6], [.160, 1.075, 0, .1, .8, .6], [.400, 1.300, 0, .6, .2, .75], TAKE],
};
const STATIONS = 12, STEPS = 156, TAPE = .092;

function tape(u: Shared, own: Uniforms) {
  const g = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array((STEPS + 1) * 6), 3).setUsage(DynamicDrawUsage);
  const normal = new BufferAttribute(new Float32Array((STEPS + 1) * 6), 3).setUsage(DynamicDrawUsage);
  const film = new BufferAttribute(new Float32Array((STEPS + 1) * 6), 3).setUsage(DynamicDrawUsage);
  const index: number[] = [];
  for (let i = 0; i < STEPS; i++) { const k = i * 2; index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  g.setAttribute('position', position); g.setAttribute('normal', normal); g.setAttribute('film', film);
  g.setIndex(index);
  const material = new ShaderMaterial({
    ...blend, side: DoubleSide, depthWrite: false, uniforms: { ...u, ...own },
    vertexShader: /* glsl */ `
      attribute vec3 film;
      varying vec3 vFilm, vN, vEye;
      void main() {
        vec4 q = modelViewMatrix * vec4(position, 1.);
        vFilm = film; vN = normalMatrix * normal; vEye = -q.xyz;
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock, voice, night, wound, extent, asking, flash; uniform vec3 signal;
      varying vec3 vFilm, vN, vEye;
      ${AUDIO}
      float stroke(float d, float w) { float f = fwidth(d); return 1. - smoothstep(w, w + f * 1.4, abs(d)); }
      // Small remembered places: an arch at noon, a moon on water, two people at a table.
      float memory(vec2 q, float id) {
        float kind = floor(hash(id) * 3.);
        float ink = stroke(q.y + .62, .025);
        if (kind < .5) {
          for (int i = 0; i < 2; i++) {
            float r = .56 - .20 * float(i);
            float d = q.y > 0. ? length(q) - r : max(abs(q.x) - r, -.62 - q.y);
            ink = max(ink, stroke(d, .028) * step(-.62, q.y));
          }
          ink = max(ink, 1. - smoothstep(.10, .14, length(q - vec2(.02, .02))));
        } else if (kind < 1.5) {
          ink = max(ink, 1. - smoothstep(.22, .26, length(q - vec2(.22, .30))));
          for (int i = 0; i < 4; i++) {
            float y = -.10 - .15 * float(i);
            ink = max(ink, stroke(q.y - y - .035 * sin(q.x * 9. + float(i) * 2. + clock), .02) * step(abs(q.x - .1), .62 - .09 * float(i)));
          }
        } else {
          for (int i = 0; i < 2; i++) {
            float s = float(i) * 2. - 1.;
            ink = max(ink, 1. - smoothstep(.12, .16, length(q - vec2(s * .42, .22))));
            float body = max(length((q - vec2(s * .46, -.34)) / vec2(.24, .40)) - 1., -.62 - q.y);
            ink = max(ink, 1. - smoothstep(0., .1, body));
          }
          ink = max(ink, stroke(q.y + .18, .03) * step(abs(q.x), .20));
        }
        return ink;
      }
      void main() {
        float s = vFilm.x, along = vFilm.y;
        if (vFilm.z > extent) discard;
        float x = along - wound;
        vec3 n = normalize(vN), v = normalize(vEye);
        float rim = pow(1. - abs(dot(n, v)), 2.);
        vec3 pearl = vec3(1., .95, .86);
        float cell = floor(x / .34), at = (fract(x / .34) - .5) * .34;
        float inside = step(abs(at), .048);
        float gain = .82 + .75 * voice;
        float voiceprint = recording(x * 205., s * 1.28, 1.7, gain) * step(.056, abs(at));
        float edges = stroke(abs(s) - .93, .035);
        float frame_ = stroke(max(abs(at) / .048, abs(s) / .80) - .97, .03) * step(abs(at), .052);
        float picture = memory(vec2(at / .046, s * 1.18), cell + 7.) * inside * step(abs(s), .80);
        float ink = max(max(voiceprint, edges * .85), max(frame_ * .75, picture));
        float sheen = pow(max(0., dot(faceforward(n, -v, n), normalize(vec3(-.35, .6, .72)))), 9.);
        vec3 c = signal * (.12 + .30 * rim + .24 * sheen) + signal * inside * (.10 + .30 * asking);
        c += mix(signal, pearl, .42 + .25 * voice) * ink * (1.02 + .4 * voice + .5 * flash);
        float end = smoothstep(0., .025, vFilm.z) * smoothstep(0., .025, 1. - vFilm.z);
        c += pearl * exp(-(extent - vFilm.z) * 60.) * step(extent, .995);
        gl_FragColor = vec4(c, mix(.64, .95, ink) * mix(1., .8, night)) * end;
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;

  const mixed = Array.from({ length: STATIONS + 2 }, () => new Float32Array(6));
  const centre = Array.from({ length: STEPS + 1 }, () => V());
  const across = Array.from({ length: STEPS + 1 }, () => V());
  const t = V(), n = V(), old = V();
  return {
    mesh, centre, across,
    lay(weight: Record<Mood, number>, clock: number, voice: number, ripple: number, trail: Vector3) {
      const lift = weight.approved * (1 - weight.approved);
      for (let i = 0; i < STATIONS; i++) {
        const row = mixed[i + 1];
        row.fill(0);
        for (const mood of MOODS) {
          const w = weight[mood];
          if (w < .0005) continue;
          const at = PATHS[mood][i];
          for (let k = 0; k < 6; k++) row[k] += at[k] * w;
        }
        // The arch passes in front of the face on its way overhead.
        const middle = sin(pi * i / (STATIONS - 1));
        row[2] += lift * middle * .52;
        row[0] -= trail.x * middle * .5;
        row[2] -= trail.z * middle * .5;
      }
      for (let k = 0; k < 6; k++) {
        mixed[0][k] = 2 * mixed[1][k] - mixed[2][k];
        mixed[STATIONS + 1][k] = 2 * mixed[STATIONS][k] - mixed[STATIONS - 1][k];
      }
      for (let j = 0; j <= STEPS; j++) {
        const u = j / STEPS * (STATIONS - 1), i = Math.min(STATIONS - 2, Math.floor(u)), f = u - i;
        const a = mixed[i], b = mixed[i + 1], c = mixed[i + 2], d = mixed[i + 3];
        const at = (k: number) => b[k] + .5 * f * (c[k] - a[k] + f * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + f * (3 * (b[k] - c[k]) + d[k] - a[k])));
        centre[j].set(at(0), at(1), at(2));
        across[j].set(at(3), at(4), at(5));
      }
      let length = 0;
      old.copy(centre[0]);
      for (let j = 0; j <= STEPS; j++) {
        t.subVectors(centre[Math.min(STEPS, j + 1)], centre[Math.max(0, j - 1)]).normalize();
        const w = across[j];
        w.addScaledVector(t, -w.dot(t)).normalize();
        n.crossVectors(t, w).normalize();
        length += old.distanceTo(centre[j]);
        old.copy(centre[j]);
        const v = j / STEPS, free = smoothstep(v, .05, .22) * (1 - smoothstep(v, .82, .96));
        // It stays quiet where the fingers hold it.
        const grip = 1 - .85 * bell((v - 6 / 11) / .055);
        const wave = free * grip * (ripple * sin(length * 9 - clock * 1.6) + voice * (.021 * sin(length * 31 - clock * 11) + .010 * sin(length * 57 - clock * 17)));
        for (let k = 0; k < 2; k++) {
          const s = (k * 2 - 1) * TAPE / 2;
          const m = j * 2 + k;
          position.setXYZ(m, centre[j].x + w.x * s + n.x * wave, centre[j].y + w.y * s + n.y * wave, centre[j].z + w.z * s + n.z * wave);
          normal.setXYZ(m, n.x, n.y, n.z);
          film.setXYZ(m, k * 2 - 1, length, v);
        }
      }
      position.needsUpdate = normal.needsUpdate = film.needsUpdate = true;
      return length;
    },
  };
}

/* -------------------------------------------------------------- the actor */

// Wrist, finger direction, palm direction, curl. Body space, for the hand at -X and at +X.
type Hold = [number, number, number, number, number, number, number, number, number, number];
const FREE: Record<Mood, Hold> = {
  idle: [-.262, .925, .190, .42, -.10, .90, .25, 1, -.05, 5],
  listening: [-.212, 1.455, .200, .20, .92, -.30, .80, .05, .45, 5],
  thinking: [-.085, 1.415, .175, .38, .88, -.22, .30, .12, -.95, 12],
  speaking: [-.340, 1.110, .240, -.52, .22, .82, .15, 1, -.05, 3],
  'needs-you': [-.120, 1.055, .165, .92, .10, .25, .1, .15, -1, 4],
  approved: [-.345, 1.080, .200, -.55, .15, .82, .12, 1, 0, 3],
  unbound: [-.262, .88, .15, .1, -1, .2, 1, 0, 0, 6],
};
const GUIDE: Record<Mood, Hold> = {
  idle: [.330, .985, .245, -.30, .62, .62, -.72, .30, -.62, 9],
  listening: [.300, 1.030, .235, -.35, .55, .68, -.72, .25, -.60, 9],
  thinking: [.415, 1.045, .215, -.22, .80, .45, -.85, .10, -.45, 9],
  speaking: [.350, 1.020, .290, -.28, .60, .68, -.72, .30, -.62, 9],
  'needs-you': [.245, 1.130, .405, -.26, .70, .60, -.70, .20, -.65, 8],
  approved: [.075, 1.245, .165, -.90, .32, .16, -.10, .10, -1, 3],
  unbound: [.262, .88, .15, -.1, -1, .2, -1, 0, 0, 6],
};

export function create(): Candidate {
  const root = new Group(), figure = new Group(), body = new Group(), head = new Group();
  root.add(figure);
  figure.add(body);
  const u = shared();
  const project = () => { u.toRig.value.copy(root.matrixWorld).invert(); };

  const torso = gown();
  const cloth: Mesh[] = layers(body, u, {}, torso.body, torso.weave, { GOWN: '' });

  const portrait = bust();
  head.position.set(0, 1.498, .004);
  head.scale.setScalar(.985);
  body.add(head);
  cloth.push(...layers(head, u, {}, portrait.face, null, { FACE: '', SOLID: '' }));
  cloth.push(...layers(head, u, {}, portrait.cap, portrait.weave, { CAP: '', SOLID: '' }, .1));

  const arms = [-1, 1].map((side) => {
    const own = {
      shoulder: { value: V(side * .182, 1.372, -.004) }, elbow: { value: V() }, wrist: { value: V() }, hinge: { value: V(1, 0, 0) },
      curl: { value: 6 },
    };
    const parts = sleeve(side * 40 + 60);
    cloth.push(...layers(body, u, own, parts.body, parts.weave, { ARM: '' }));
    const palm = new Group();
    body.add(palm);
    cloth.push(...layers(palm, u, own, hand(side), null, { HAND: '' }));
    return { side, own, palm, hold: new Float32Array(10) };
  });
  for (const mesh of cloth) mesh.onBeforeRender = project;

  const formed = { value: 1 };
  const spools = [-1, 1].map((side) => {
    const own = { pack: { value: .08 }, formed };
    const mount = new Group();
    mount.position.set(side * .285, 1.405, 0);
    mount.rotation.y = side * .47;
    const node = reel(u, own);
    mount.add(node);
    body.add(mount);
    return { side, node, mount, own };
  });
  const film = { wound: { value: 0 }, extent: { value: 1 }, asking: { value: 0 } };
  const strip = tape(u, film);
  body.add(strip.mesh);

  // One pool on the floor ties the projection to the room.
  const pool = glow(TONE.light, .9, .2);
  pool.position.y = .02;
  const warmth = glow(TONE.light, .52, .2);
  warmth.position.set(0, 1.34, .02);
  body.add(warmth);
  root.add(pool);
  // A soft bloom behind the shoulders and the coat carries across the room.
  const bloom = [[1.36, 1.15], [.66, 1.35]].map(([y, size]) => {
    const lamp = glow(TONE.light, size, .1);
    lamp.position.set(0, y, -.16);
    lamp.renderOrder = -1;
    body.add(lamp);
    return lamp;
  });

  const beam = new CylinderGeometry(.205, .185, .46, 96, 1, true).translate(0, .235, 0);
  const shafts = new Mesh(beam, new ShaderMaterial({
    ...blend, side: DoubleSide, depthWrite: false, uniforms: { ...u, formed },
    vertexShader: `
      varying vec2 vMap;
      void main() { vMap = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `
      uniform float clock, voice, formed; uniform vec3 signal;
      varying vec2 vMap;
      void main() {
        float a = vMap.x * 6.2831853;
        float ray = pow(.5 + .5 * sin(a * 23. + 2.6 * sin(clock * .31 + a * 2.)), 5.) + .5 * pow(.5 + .5 * sin(a * 41. - clock * .5), 9.);
        float fade = pow(1. - vMap.y, 1.7) * smoothstep(0., .22, vMap.y);
        vec3 c = signal * fade * (.015 + (.17 + .22 * voice) * ray) * formed;
        gl_FragColor = vec4(c, .03 * fade * formed);
        #include <colorspace_fragment>
      }`,
  }));
  shafts.renderOrder = 0;
  root.add(shafts);

  const gold = new Color(0xffbe70), amber = new Color(0xffa22e), mint = new Color(TONE.mint);
  const a = V(), b = V(), c = V(), pole = V(), fingers = V(), palmward = V(), thumb = V();
  const basis = new Matrix4(), trail = V();
  let wound = .12, spin = 0, walk = 0, pace = 0;

  function reach(arm: (typeof arms)[number], table: Record<Mood, Hold>, weight: Record<Mood, number>, sway: number) {
    const { side, own, palm, hold } = arm;
    hold.fill(0);
    for (const mood of MOODS) for (let k = 0; k < 10; k++) hold[k] += table[mood][k] * weight[mood];
    const s = own.shoulder.value, w = own.wrist.value, e = own.elbow.value;
    w.set(hold[0] - trail.x * .2, hold[1] + sway, hold[2] - trail.z * .2);
    a.subVectors(w, s);
    const d = Math.min(a.length(), BONES[0] + BONES[1] - .004);
    a.normalize();
    w.copy(s).addScaledVector(a, d);
    // Elbows hang outside the ribs, a little behind the hands.
    pole.set(side * .55, -1, -.28);
    b.copy(pole).addScaledVector(a, -pole.dot(a)).normalize();
    const x = (BONES[0] ** 2 - BONES[1] ** 2 + d * d) / (2 * d);
    e.copy(s).addScaledVector(a, x).addScaledVector(b, Math.sqrt(Math.max(0, BONES[0] ** 2 - x * x)));
    own.hinge.value.crossVectors(a, b).normalize();
    fingers.set(hold[3], hold[4], hold[5]).normalize();
    // The wrist only bends as far as a wrist should.
    c.subVectors(w, e).normalize();
    fingers.lerp(c, .30).normalize();
    palmward.set(hold[6], hold[7], hold[8]);
    palmward.addScaledVector(fingers, -palmward.dot(fingers)).normalize();
    thumb.crossVectors(fingers, palmward);
    basis.makeBasis(thumb, fingers, palmward);
    palm.quaternion.setFromRotationMatrix(basis);
    palm.position.copy(w);
    own.curl.value = hold[9];
  }

  return {
    root,
    update(f) {
      const w = f.weight, live = !f.reduced;
      const t = live ? f.time : 2.2, dt = live ? f.dt : 0;
      const voice = live ? f.voice : .55 * w.speaking;
      const wait = w['needs-you'], away = w.unbound, yes = w.approved;
      const beat = live ? f.beat : 0;
      root.visible = f.presence > .001;

      // The spools arrive first, the tape runs between them, then the voice draws a person.
      const come = f.presence;
      const whole = smoothstep(come, .34, 1) * (1 - smoothstep(away, .12, .96));
      u.clock.value = t;
      u.voice.value = voice;
      u.night.value = f.night;
      u.reveal.value = whole > .995 ? 2 : whole * 1.52;
      for (const mesh of cloth) mesh.visible = whole > .004;
      formed.value = smoothstep(come, 0, .26);
      film.extent.value = come > .7 ? 1 : smoothstep(come, .12, .7);
      strip.mesh.visible = come > .12;
      u.gain.value = .60 + .10 * sin(t * .7) - .28 * w.listening - .16 * w.thinking - .30 * wait + .22 * w.speaking + .12 * yes;
      u.pulse.value = .45 * w.idle + .95 * w.listening + .32 * w.thinking + .8 * w.speaking + 1.0 * yes;
      u.inward.value = w.listening > .5 ? 1 : 0;
      u.hush.value = wait;
      u.flash.value = beat * (.35 + .75 * yes);
      film.asking.value = wait * (.72 + .28 * sin(t * 2.4));
      u.signal.value.copy(gold).lerp(amber, wait).lerp(mint, yes);

      // Weight, breath and an unhurried walk under the coat.
      const vx = live ? f.travel.x : 0, vz = live ? f.travel.z : 0;
      const going = Math.min(1, Math.hypot(vx, vz) * 1.7);
      pace += (going - pace) * (dt > 0 ? 1 - Math.exp(-dt * 9) : 1);
      walk += dt * 6.4 * pace;
      const step = sin(walk) * pace, breath = sin(t * 1.35);
      const ease = dt > 0 ? 1 - Math.exp(-dt * 6) : 1;
      trail.x += (MathUtils.clamp(vx, -.8, .8) * .10 - trail.x) * ease;
      trail.z += (MathUtils.clamp(vz, -.8, .8) * .10 - trail.z) * ease;
      u.drift.value.set(-trail.x * .85, 0, -trail.z * .85);
      u.stride.value = step + .35 * sin(t * .55) * (1 - pace);
      figure.rotation.y = .035 * sin(t * .47) * (1 - away) + .25 * w.listening * f.look.yaw + .12 * wait * f.look.yaw - .10 * w.thinking;
      body.position.set(.006 * sin(t * .47) + .008 * step, .004 * breath + .008 * Math.abs(step) - .004, 0);
      body.rotation.set(
        .026 * w.listening + .030 * w.thinking + .020 * wait + .030 * beat * yes + trail.z * .30,
        .03 * step, .014 * sin(t * .47) - .022 * w.listening - trail.x * .30);

      // The same length leaves one spool and reaches the other.
      const speed = .085 * w.idle + .15 * w.listening - .13 * w.thinking + (.10 + .13 * voice) * w.speaking + .035 * away + .32 * yes * beat;
      wound += speed * dt;
      // Settle the held memory in the middle of the offered span.
      const ripple = .011 * w.idle + .002 * w.listening + .006 * w.thinking + .010 * w.speaking + .004 * yes + .008 * away;
      strip.lay(w, t, voice, live ? ripple : ripple * .5, trail);
      if (wait > .01) {
        const position = strip.mesh.geometry.attributes.film.getY(Math.round(STEPS * 5.05 / 11) * 2);
        const target = Math.round((position - wound) / .34 - .5) + .5;
        const error = position - target * .34 - wound;
        wound += error * wait * (dt > 0 ? 1 - Math.exp(-dt * 7) : 1);
      }
      film.wound.value = wound;
      // Fifteen minutes is a long way along this tape. The packs trade size slowly.
      const share = .5 + .32 * sin(wound * .16 - .5);
      spools.forEach(({ side, node, mount, own }) => {
        const amount = side < 0 ? 1 - share : share;
        own.pack.value = lerp(.056, .092, amount);
        spin = -wound / .085;
        node.rotation.z = spin * (side < 0 ? -1 : 1) * .085 / own.pack.value * .35 + side * .4;
        mount.scale.setScalar(Math.max(.001, smoothstep(come, 0, .3)) * (1 + .03 * beat));
      });

      const drift = .006 * sin(t * .9);
      reach(arms[0], FREE, w, drift + .016 * voice * sin(t * 3.1) - .012 * step);
      reach(arms[1], GUIDE, w, -drift * .5 + .010 * voice * sin(t * 2.6 + 1) + .012 * step);

      // The eyes rest on the passing tape. A person earns the whole face.
      const attend = .30 * w.idle + .95 * w.listening + .80 * w.speaking + .85 * wait + .7 * yes;
      head.rotation.set(
        .115 * w.idle + .02 * w.listening + .235 * w.thinking - .02 * w.speaking + .03 * wait + .20 * beat * yes + .035 * voice * sin(t * 4.3) + f.look.pitch * attend,
        (.17 + .07 * sin(t * .43)) * w.idle + .24 * w.thinking + .07 * w.speaking * sin(t * 1.1) + f.look.yaw * attend * .8,
        -.035 * w.idle + .115 * w.listening - .070 * w.thinking - .045 * wait + .012 * breath, 'YXZ');

      const night = lerp(.6, 1, f.night);
      warmth.material.color.copy(u.signal.value);
      warmth.material.opacity = whole * (.13 + .16 * voice + .08 * yes) * night;
      for (const lamp of bloom) {
        lamp.material.color.copy(u.signal.value);
        lamp.material.opacity = whole * (.17 + .09 * voice + .05 * yes - .05 * wait) * night;
      }
      pool.material.color.copy(u.signal.value);
      pool.material.opacity = smoothstep(come, 0, .4) * (.10 + .10 * whole + .10 * beat) * night;
      pool.scale.set(.9, .22, 1);
    },
  };
}
