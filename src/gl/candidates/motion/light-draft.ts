import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, FloatType, FrontSide, GreaterDepth, Group, MathUtils,
  Matrix4, Mesh, NearestFilter, RGBAFormat, ShaderMaterial, Vector3,
} from 'three';
import { TONE, glow, type Candidate, type Mood } from '../kit';
import { Engraving } from './etch';
import { sculpt } from './sculpt';

/**
 * Draft. A skater drawn by the air she moves through.
 *
 * Every limb is a row of moving stations in a small float texture. The body of vapor and the
 * long exposure strokes both hang from those stations, so a stroke can follow a muscle for
 * most of its length and then leave it on the wind. The strokes about the leading arm
 * tighten into one folded gold arrowhead.
 */

const TAU = Math.PI * 2;
const K = 24;
const { sin, cos, min, max, sqrt, PI } = Math;
const smooth = MathUtils.smoothstep;
const lerp = MathUtils.lerp;

// Rows of stations. Fingers follow the palms, five to a hand, left first.
const TORSO = 0, LEG = 1, BOOT = 3, ARM = 5, PALM = 7, FINGER = 9, COURSE = 19, SKIRT = 20, ROWS = 21;
const STILL = -1, HEAD = -2;

const THIGH = .425, SHIN = .415, UPPER = .285, FORE = .25;

/** u, half width, front, back. The front of a limb is the side its joint folds from. */
type Section = readonly [number, number, number, number];
const torso: Section[] = [
  [0, .045, .05, .07], [.05, .1, .072, .1], [.11, .143, .083, .118], [.18, .151, .084, .117], [.28, .13, .08, .088],
  [.4, .107, .073, .071], [.52, .121, .087, .08], [.64, .14, .113, .09], [.73, .16, .097, .097],
  [.79, .158, .07, .085], [.845, .108, .053, .07], [.9, .057, .044, .054], [1, .048, .045, .048],
];
const limbLeg: Section[] = [
  [0, .03, .03, .035], [.05, .068, .066, .078], [.1, .081, .081, .09], [.22, .08, .084, .077], [.36, .065, .07, .058], [.46, .052, .056, .047],
  [.505, .05, .056, .043], [.56, .046, .045, .049], [.65, .051, .036, .069], [.74, .046, .031, .063],
  [.87, .032, .027, .039], [.95, .03, .029, .034], [1, .031, .032, .036],
];
const limbArm: Section[] = [
  [0, .012, .014, .012], [.05, .041, .043, .04], [.1, .048, .049, .047], [.17, .045, .046, .044], [.3, .036, .041, .038], [.43, .031, .032, .034],
  [.52, .032, .031, .034], [.62, .036, .034, .03], [.76, .03, .027, .025], [.92, .022, .017, .017], [1, .024, .015, .015],
];
const boot: Section[] = [
  [0, .009, .02, .02], [.05, .025, .048, .034], [.2, .032, .062, .038], [.42, .034, .046, .037], [.66, .039, .025, .036],
  [.85, .034, .013, .032], [.95, .021, .003, .025], [1, .003, -.012, .014],
];
const palm: Section[] = [
  [0, .023, .014, .014], [.3, .034, .015, .013], [.7, .04, .012, .012], [1, .037, .009, .009],
];
const digit: Section[] = [
  [0, .0092, .009, .009], [.35, .0084, .008, .008], [.7, .0074, .0072, .007], [.92, .0053, .005, .005], [1, .0008, .0008, .0008],
];

/** A short wrap at the hip, open at the front and lifted by the wind. */
const wrap: Section[] = [
  [0, .112, .08, .078], [.25, .14, .094, .108], [.5, .168, .118, .144], [.75, .19, .14, .176], [1, .206, .156, .2],
];

function section(table: readonly Section[], u: number, n: number): number {
  let k = 0;
  while (k < table.length - 2 && u > table[k + 1][0]) k++;
  const a = table[max(0, k - 1)], b = table[k], c = table[k + 1], d = table[min(table.length - 1, k + 2)];
  const h = c[0] - b[0], t = MathUtils.clamp((u - b[0]) / h, 0, 1);
  const m0 = (c[n] - a[n]) / (c[0] - a[0]) * h, m1 = (d[n] - b[n]) / (d[0] - b[0]) * h;
  return b[n] + t * (m0 + t * (3 * (c[n] - b[n]) - 2 * m0 - m1 + t * (2 * (b[n] - c[n]) + m0 + m1)));
}

const bump = (x: number) => Math.exp(-x * x);

/** Offset across and to the front of a station, with the planes of the muscles cut in. */
function loft(row: number, u: number, a: number): [number, number] {
  const table = row === TORSO ? torso : row < BOOT ? limbLeg : row < ARM ? boot : row < PALM ? limbArm : row < FINGER ? palm : row === SKIRT ? wrap : digit;
  const s = sin(a), c = cos(a);
  const x = section(table, u, 1) * Math.sign(s) * Math.abs(s) ** .93;
  let z = section(table, u, c > 0 ? 2 : 3) * c;
  if (row === TORSO) {
    // Spine, shoulder blades and the shallow line down the front.
    const back = max(0, -c), fore = max(0, c), q = Math.abs(x);
    z += back * (.013 * bump(x / .014) * bump((u - .45) / .3) - .011 * bump((q - .078) / .03) * bump((u - .69) / .08));
    z += fore * (.012 * bump((q - .062) / .038) * bump((u - .625) / .06) - .006 * bump(x / .012) * bump((u - .5) / .2));
    z -= back * .012 * (bump((q - .063) / .046) * bump((u - .13) / .06) - bump(x / .014) * bump((u - .08) / .07));
  } else if (row >= LEG && row < BOOT) {
    z += .005 * max(0, c) * bump(x / .025) * bump((u - .5) / .025);
    z += .006 * max(0, -c) * bump(x / .008) * bump((u - .64) / .1);
  }
  return [x, z];
}

/* ---------- Shaders ---------- */

const rigGLSL = /* glsl */ `
  uniform highp sampler2D stations;
  uniform mat4 skull;
  uniform float clock, flow, form, calm, tight;
  void rig(vec4 a, vec3 nl, out vec3 p, out vec3 n) {
    if (a.x < -1.5) { p = (skull * vec4(a.yzw, 1.)).xyz; n = mat3(skull) * nl; return; }
    if (a.x < -.5) { p = a.yzw; n = nl; return; }
    float q = clamp(a.y, 0., 1.) * ${(K - 1).toFixed(1)};
    int i = int(min(floor(q), ${(K - 2).toFixed(1)}));
    float f = q - float(i);
    int r = int(a.x + .5) * 3;
    vec3 o = mix(texelFetch(stations, ivec2(i, r), 0).xyz, texelFetch(stations, ivec2(i + 1, r), 0).xyz, f);
    vec3 x = mix(texelFetch(stations, ivec2(i, r + 1), 0).xyz, texelFetch(stations, ivec2(i + 1, r + 1), 0).xyz, f);
    vec3 z = mix(texelFetch(stations, ivec2(i, r + 2), 0).xyz, texelFetch(stations, ivec2(i + 1, r + 2), 0).xyz, f);
    vec3 y = normalize(cross(z, x));
    vec2 off = a.zw * (abs(a.x - ${COURSE}.) < .5 ? tight : 1.);
    p = o + x * off.x + z * off.y;
    n = normalize(x * nl.x + y * nl.y + z * nl.z);
  }
  // Keep the wake in the cylinder she is given, bending where it would leave.
  vec3 envelope(vec3 p) {
    float r = length(p.xz);
    float k = r > .49 ? .49 + .095 * (1. - exp((.49 - r) / .095)) : r;
    p.xz *= k / max(r, .0001);
    p.y = max(p.y, .006);
    return p;
  }
  vec3 eddy(vec3 p, float seed) {
    float t = clock * 1.35;
    return vec3(
      sin(p.z * 8.5 + t * 1.7 + p.y * 5. + seed) + .5 * sin(p.z * 19. + t * 2.9 - p.y * 9.),
      sin(p.z * 7.1 + t * 1.45 + p.x * 9. + seed * 1.3) + .5 * sin(p.z * 16. + t * 2.6 + seed),
      .6 * sin(p.y * 9. + t + seed));
  }`;

const noiseGLSL = /* glsl */ `
  float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3. - 2. * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

const bodyVertex = /* glsl */ `
  attribute vec4 anchor;
  ${rigGLSL}
  varying vec3 vP, vN, vV, vF;
  varying float vJoin;
  void main() {
    vec3 p, n;
    float row = anchor.x;
    vJoin = row < -.5 ? 1. : row < .5 ? smoothstep(.1, .2, anchor.y) : row < 2.5 ? smoothstep(.08, .2, anchor.y) : row < 4.5 ? 1. : row < 6.5 ? smoothstep(.09, .27, anchor.y) : 1.;
    rig(anchor, normal, p, n);
    vF = n;
    vP = p;
    p = envelope(p);
    vec4 m = modelViewMatrix * vec4(p, 1.);
    vN = normalMatrix * n;
    vV = -m.xyz;
    gl_Position = projectionMatrix * m;
  }`;

const bodyFragment = /* glsl */ `
  uniform float clock, night, form, voice, calm;
  uniform vec3 deep, air, ice, accent, hand;
  varying vec3 vP, vN, vV, vF;
  varying float vJoin;
  ${noiseGLSL}
  void main() {
    vec3 n = normalize(vN), v = normalize(vV), f = normalize(vF);
    float facing = clamp(dot(n, v), 0., 1.);
    float key = clamp((vP.z + .62) / 1.2, 0., 1.);
    vec3 q = vec3(vP.x * 13., vP.y * 13., vP.z * 4.6 + clock * 1.1);
    float mist = .62 * noise(q) + .38 * noise(q * 2.3 + 4.);
    float grown = smoothstep(key * .8 + mist * .2, key * .8 + mist * .2 + .12, form * 1.13);
    if (grown < .01) discard;
    // The leading side of a form is drawn hard. The lee side thins into its own wake.
    float lead = smoothstep(-.75, .6, f.z + .35 * f.y);
    // Where one volume grows out of another there is no contour to draw.
    float rim = pow(1. - facing, 2.5) * vJoin;
    float edge = smoothstep(.56, .93, 1. - facing) * vJoin;
    float lit = pow(max(0., dot(f, normalize(vec3(-.5, .55, .68)))), 2.2) * mix(.45, 1., vJoin);
    float vein = smoothstep(.1, .0, abs(mist - .5)) * .5 + .5 * mist;
    vec3 c = deep * (.42 + .5 * mist);
    c += air * (.2 * lit + .1 * vein * lead + .27 * rim);
    c += ice * (.15 * lit * lit + edge * (.18 + .8 * lead) + .55 * rim * lead);
    c += accent * exp(-dot(vP - hand, vP - hand) * 90.) * (.12 + .8 * lit + rim);
    c += air * voice * exp(-pow((vP.y - 1.2) * 5., 2.)) * .5;
    float a = mix(.62, .87, lead) + .18 * rim - .25 * (1. - lead) * (1. - mist) * (1. - calm);
    a = clamp(a * mix(1.06, .82, night), 0., .96) * grown;
    c += ice * (1. - smoothstep(.0, .5, abs(grown - .5))) * .7;
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a);
  }`;

const strokeVertex = /* glsl */ `
  attribute vec4 anchor, ahead;
  attribute vec4 mark; // side, distance along, seed, half width
  attribute vec4 kind; // peel, brightness, warmth, breadth of the brush
  ${rigGLSL}
  uniform float voice, course;
  varying vec2 vAcross;
  varying vec4 vInk;
  varying float vSeed, vAlpha;
  vec3 carry(vec4 a, float s, out vec3 n) {
    vec3 p;
    rig(a, normal, p, n);
    float lee = a.x < -1.5 ? 1. : a.x < -.5 ? .0 : smoothstep(.55, -.35, n.z);
    float free = kind.x * pow(s, 1.25) * mix(.15, 1., lee);
    vec3 e = eddy(p, mark.z * 6.28);
    float gust = flow * (.82 + .18 * sin(clock * 1.3 + mark.z * 9.));
    p += free * (vec3(0., .02, -1.) * gust + e * s * vec3(.1, .12, .05) * (.35 + .65 * flow));
    p += n * free * .04;
    // Before she arrives each stroke is only wind, further down the course.
    float key = clamp((p.z + .62) / 1.2, 0., 1.) * .8 + mark.z * .2;
    float grown = a.x < -.5 && a.x > -1.5 ? 1. : abs(a.x - ${COURSE}.) < .5 ? course : smoothstep(key, key + .12, form * 1.13);
    vAlpha = grown;
    p += (1. - grown) * (vec3(0., -.04, -.26) + e * .05);
    return envelope(p);
  }
  void main() {
    vec3 n, m;
    vec3 b = carry(ahead, min(1., mark.y + .04), m);
    vec3 a = carry(anchor, mark.y, n);
    vec4 p = modelViewMatrix * vec4(a, 1.);
    vec4 q = modelViewMatrix * vec4(b, 1.);
    vec2 d = q.xy / -q.z - p.xy / -p.z;
    d = length(d) > 1e-6 ? normalize(d) : vec2(0., 1.);
    float s = mark.y;
    float taper = pow(max(0., sin(3.14159 * clamp(s * .97 + .015, 0., 1.))), .55);
    float w = mark.w * taper;
    // A hair stays at least a pixel wide from across the room and gives up brightness instead.
    float least = -p.z * .00062;
    float shown = max(w, least);
    vAlpha *= clamp(w / shown, .3, 1.) * smoothstep(0., .1, taper);
    p.xy += vec2(-d.y, d.x) * shown * mark.x;
    p.z += .0025 + mark.w * .25;
    vAcross = vec2(mark.x, s);
    vInk = kind;
    vSeed = mark.z;
    gl_Position = projectionMatrix * p;
  }`;

const strokeFragment = /* glsl */ `
  uniform float clock, night, voice, flow, through;
  uniform vec3 deep, air, ice, accent;
  varying vec2 vAcross;
  varying vec4 vInk;
  varying float vSeed, vAlpha;
  ${noiseGLSL}
  void main() {
    float x = vAcross.x, s = vAcross.y;
    // A bright length of exposure runs down every stroke at its own pace.
    float run = fract(s * .8 - clock * (.16 + .2 * vSeed) * (.4 + .6 * flow) + vSeed * 7.);
    float dash = smoothstep(0., .55, run) * smoothstep(1., .86, run);
    float line = exp(-x * x * 2.6) * smoothstep(1., .8, abs(x));
    float hair = 1.;
    if (vInk.w > .01) {
      float fibre = noise(vec3(x * 5. * vInk.w + vSeed * 40., s * 2.2 - clock * .25 * flow, vSeed * 9.));
      float fine = noise(vec3(x * 11. * vInk.w + vSeed * 91., s * 3.1, 3.));
      hair = smoothstep(.3 + .33 * s, .7 + .2 * s, .55 * fibre + .55 * fine);
      line = smoothstep(1., .62, abs(x)) * mix(1., hair, .6);
      if (vInk.w > 1.5) line = .26 * exp(-x * x * 3.2) * smoothstep(1., .7, abs(x)) * (.4 + fibre);
    }
    float speech = voice * smoothstep(.65, 1., sin(s * 7. - clock * 11. + vSeed));
    float b = vInk.y * (.42 + .75 * dash + .8 * speech);
    vec3 cool = mix(mix(deep * 1.7, air, smoothstep(.02, .55, b)), ice, clamp(b * .95 - .3 + .2 * (1. - s), 0., 1.));
    vec3 c = mix(cool, accent * 1.25 + .1 * ice, vInk.z);
    c = mix(c, deep * 1.8 + air * .28, step(.01, vInk.w) * (1. - hair) * .75 * (1. - vInk.z));
    float a = clamp(line * vAlpha * (.18 + b) * through, 0., 1.);
    // By day a stroke has a little body, so it holds against stone. By night it only adds.
    float solid = mix(.96, .55, night);
    if (a < .004) discard;
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * solid);
  }`;

/* ---------- Poses ---------- */

/** Heading +Z. Left is +X. */
interface Pose {
  pelvis: number[]; hips: number[]; chest: number[];
  footL: number[]; footR: number[]; toeL: number[]; toeR: number[];
  handL: number[]; handR: number[]; curl: number[]; head: number[]; turn: number[];
}
// hips and chest are pitch, yaw, roll. toe is pitch, yaw. head is yaw, pitch, roll.
// turn is the heading of the whole figure, the strength of the wind and the calm of the body.
const poses: Record<Mood, Pose> = {
  idle: {
    pelvis: [.015, .845, -.12], hips: [.5, .12, .03], chest: [.63, -.2, -.02],
    footL: [.06, .098, .055], toeL: [0, .04], footR: [-.17, .165, -.475], toeR: [.42, -.42],
    handL: [.2, 1.13, -.45], handR: [-.185, 1.235, .4], curl: [.34, .2], head: [-.32, 0, -.05], turn: [.76, 1, 0],
  },
  listening: {
    pelvis: [.02, .905, -.055], hips: [.12, .05, .03], chest: [.17, -.06, -.02],
    footL: [.09, .098, .06], toeL: [0, .22], footR: [-.11, .125, -.2], toeR: [.2, -.5],
    handL: [.2, 1.47, .1], handR: [-.31, 1.03, .24], curl: [.4, .3], head: [-.34, .04, -.17], turn: [.44, .34, .8],
  },
  thinking: {
    pelvis: [0, .765, -.17], hips: [.5, .04, 0], chest: [.62, -.12, .02],
    footL: [.075, .098, .015], toeL: [0, .04], footR: [-.1, .16, -.405], toeR: [.3, -.16],
    handL: [.02, .985, -.21], handR: [-.36, 1.07, .22], curl: [.5, .3], head: [-.5, -.1, .06], turn: [.55, .72, .2],
  },
  speaking: {
    pelvis: [.01, .888, -.1], hips: [.24, .06, .02], chest: [.26, -.16, -.03],
    footL: [.08, .098, .055], toeL: [0, .14], footR: [-.14, .15, -.33], toeR: [.34, -.44],
    handL: [.37, 1.11, .2], handR: [-.42, 1.14, .19], curl: [.18, .16], head: [-.42, -.02, .05], turn: [.55, .7, .35],
  },
  'needs-you': {
    pelvis: [0, .892, -.09], hips: [.14, -.16, 0], chest: [.15, -.04, 0],
    footL: [.15, .098, .05], toeL: [0, .62], footR: [-.15, .098, -.09], toeR: [0, .46],
    handL: [.31, .93, .1], handR: [-.35, 1.17, .3], curl: [.2, .1], head: [-.16, .03, .09], turn: [.2, .16, 1],
  },
  approved: {
    pelvis: [.01, .9, -.06], hips: [.05, .1, .05], chest: [-.03, -.24, .1],
    footL: [.05, .098, .02], toeL: [0, .06], footR: [-.15, .21, -.37], toeR: [.62, -.35],
    handL: [.43, 1.0, -.06], handR: [-.39, 1.47, .1], curl: [.2, .1], head: [-.36, -.16, -.08], turn: [.62, .85, .15],
  },
  unbound: {
    pelvis: [0, .84, -.16], hips: [.6, .1, 0], chest: [.72, -.1, 0],
    footL: [.06, .098, .03], toeL: [0, .04], footR: [-.16, .19, -.47], toeR: [.5, -.4],
    handL: [.3, 1, -.35], handR: [-.15, 1.18, .37], curl: [.3, .2], head: [.05, .05, 0], turn: [1.3, 1, 0],
  },
};
const PARTS = Object.keys(poses.idle) as (keyof Pose)[];
const NAMES = Object.keys(poses) as Mood[];

export function create(): Candidate {
  // A repeatable sequence, so the same hand draws her every time.
  let state = 20261230;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let r = Math.imul(state ^ (state >>> 15), 1 | state);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };

  const root = new Group(), figure = new Group();
  root.add(figure);

  const data = new Float32Array(K * ROWS * 3 * 4);
  const stations = new DataTexture(data, K, ROWS * 3, RGBAFormat, FloatType);
  stations.minFilter = stations.magFilter = NearestFilter;

  const shared = {
    stations: { value: stations }, skull: { value: new Matrix4() }, clock: { value: 0 }, flow: { value: 1 }, form: { value: 1 },
    calm: { value: 0 }, night: { value: 0 }, voice: { value: 0 }, course: { value: 1 }, tight: { value: 1 }, hand: { value: new Vector3() },
    deep: { value: new Color(0x0b3468) }, air: { value: new Color(0x4db4ee) }, ice: { value: new Color(0xeefaff) },
    accent: { value: new Color(0xffb640) },
  };

  /* ---------- The body of vapor ---------- */
  const bust = sculpt('murmuration', new Engraving());
  const MM = .00097;
  {
    const anchor: number[] = [], normal: number[] = [], index: number[] = [];
    const du = new Vector3(), da = new Vector3();
    const lengths = (row: number) => row === TORSO ? .66 : row < BOOT ? .84 : row < ARM ? .25 : row < PALM ? .535 : row < FINGER ? .085 : .075;
    for (let row = 0; row < COURSE; row++) {
      const wide = row === TORSO ? 40 : row < ARM ? 26 : row < PALM ? 22 : row < FINGER ? 16 : 8;
      const tall = row === TORSO ? 44 : row < BOOT ? 40 : row < ARM ? 20 : row < PALM ? 32 : row < FINGER ? 7 : 8;
      const first = anchor.length / 4, h = .004;
      for (let j = 0; j <= tall; j++) for (let i = 0; i <= wide; i++) {
        const u = j / tall, a = TAU * i / wide;
        const [x, z] = loft(row, u, a);
        const lo = max(0, u - h), hi = min(1, u + h);
        const [x0, z0] = loft(row, lo, a), [x1, z1] = loft(row, hi, a);
        const [x2, z2] = loft(row, u, a - .05), [x3, z3] = loft(row, u, a + .05);
        du.set(x1 - x0, (hi - lo) * lengths(row), z1 - z0);
        da.set(x3 - x2, 0, z3 - z2);
        du.cross(da).normalize();
        if (du.x * sin(a) + du.z * cos(a) < 0) du.negate();
        anchor.push(row, u, x, z);
        normal.push(du.x, du.y, du.z);
        if (j < tall && i < wide) {
          const p = first + j * (wide + 1) + i, q = p + wide + 1;
          index.push(p, p + 1, q, p + 1, q + 1, q);
        }
      }
    }
    // The head keeps her profile. Samples crowd toward the front, where a millimetre matters.
    const wide = 76, tall = 78, first = anchor.length / 4;
    const points: number[] = [], faces: number[] = [];
    for (let j = 0; j <= tall; j++) for (let i = 0; i <= wide; i++) {
      const v = j / tall, a0 = (i / wide - .5) * TAU;
      const a = a0 - .62 * sin(a0);
      const y = v < .72 ? 27.2 + v / .72 * 138 : 165.2 + (bust.height - 165.3) * sin((v - .72) / .28 * PI / 2);
      const p = bust.skull(a, y);
      points.push(p[0] * MM, p[1] * MM, p[2] * MM);
      if (j < tall && i < wide) {
        const p0 = j * (wide + 1) + i, q = p0 + wide + 1;
        faces.push(p0, p0 + 1, q, p0 + 1, q + 1, q);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
    g.setIndex(faces);
    g.computeVertexNormals();
    const hn = g.getAttribute('normal');
    for (let i = 0; i < points.length / 3; i++) {
      anchor.push(HEAD, points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
      normal.push(hn.getX(i), hn.getY(i), hn.getZ(i));
    }
    for (const i of faces) index.push(i + first);
    g.dispose();

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(anchor.length / 4 * 3), 3));
    geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchor), 4));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
    geometry.setIndex(index);
    const make = (color: boolean) => new ShaderMaterial({
      uniforms: shared, vertexShader: bodyVertex, fragmentShader: bodyFragment, transparent: true, premultipliedAlpha: true,
      side: color ? FrontSide : DoubleSide, colorWrite: color, depthWrite: !color,
    });
    // Depth first, so only her nearest surface is ever blended.
    for (const color of [false, true]) {
      const mesh = new Mesh(geometry, make(color));
      mesh.frustumCulled = false;
      mesh.renderOrder = color ? 2 : 1;
      figure.add(mesh);
    }
  }

  /* ---------- The strokes ---------- */
  const POINTS = 14;
  type Anchor = [number, number, number, number];
  interface Ink { width: number; peel?: number; bright?: number; warm?: number; brush?: number; normal?: number[] }
  const strokes: { trace: (s: number) => Anchor; ink: Ink; seed: number }[] = [];
  const draw = (trace: (s: number) => Anchor, ink: Ink) => { strokes.push({ trace, ink, seed: random() }); };

  function graze(row: number, count: number, span: number, ink: () => Ink, sweep = .5, from = 0, to = 1) {
    for (let i = 0; i < count; i++) {
      const length = span * (.45 + .8 * random());
      const u0 = from + (to - from) * random() - length * .4, a0 = TAU * random(), turn = (random() - .5) * sweep;
      const stand = 1.012 + .05 * random() ** 3;
      draw(s => {
        const u = MathUtils.clamp(u0 + length * s, from, to);
        const [x, z] = loft(row, u, a0 + turn * s);
        return [row, u, x * stand, z * stand];
      }, { ...ink(), normal: [sin(a0), 0, cos(a0)] });
    }
  }
  const vapor = (peel: number, width = .0016) => () => {
    const r = random();
    return { width: width * (.6 + 1.5 * r ** 3), peel: peel * random() * .16, bright: .16 + .85 * random() ** 3 };
  };
  graze(TORSO, 430, .34, vapor(.27, .0017), .9, .03, .95);
  for (const s of [0, 1]) {
    graze(LEG + s, 270, .3, vapor(.22), .8);
    graze(ARM + s, 165, .32, vapor(.19, .0014), 1.1);
    graze(BOOT + s, 48, .6, vapor(.13, .0014), .5);
    graze(PALM + s, 18, .7, vapor(.05, .0009), .3);
    for (let f = 0; f < 5; f++) graze(FINGER + s * 5 + f, 6, .9, vapor(.05, .0008), .2);
  }
  // Long muscles cross the shoulder and the hip, so no limb begins at a joint.
  for (const s of [0, 1]) for (let i = 0; i < 128; i++) {
    const k = s ? -1 : 1, high = i % 2 === 0, broad = i % 8 < 4, a = k * (high ? 1.57 + (random() - .5) * 2 : 1.57 + (random() - .5) * 2.9);
    const row = (high ? ARM : LEG) + s, top = high ? .9 : .34, bottom = high ? .775 : .13, first = high ? .05 : .1, reach = .12 + .24 * random();
    const cut = .36 + .1 * random(), out = 1.02 + .03 * random();
    draw(q => {
      const upper = q < cut, u = upper ? lerp(top, bottom, q / cut) : first + reach * (q - cut) / (1 - cut);
      const [x, z] = loft(upper ? TORSO : row, u, upper ? a : -a);
      return [upper ? TORSO : row, u, x * out, z * out];
    }, { width: broad ? .007 + .006 * random() : .0009 + .0014 * random() ** 2, brush: +broad, bright: broad ? .14 + .22 * random() : .25 + .6 * random() ** 2, normal: [sin(a), 0, cos(a)] });
  }

  // The wake. Each stroke leaves the lee side and lies down along the wind, so the air stays legible.
  const wake = (row: number, count: number, peel: number, low = .05, high = .95, broad = .22, face = PI) => {
    for (let i = 0; i < count; i++) {
      const u0 = lerp(low, high, (i + random()) / count), a0 = face + (random() - .5) * 2.5, brush = random() < broad;
      const [x, z] = loft(row, u0, a0), slip = (random() - .3) * .05;
      draw(s => [row, MathUtils.clamp(u0 + slip * s, 0, 1), x, z], {
        width: brush ? .006 + .011 * random() : .0009 + .0016 * random() ** 2, brush: +brush,
        peel: peel * (.3 + 1.25 * random() ** 1.6), bright: brush ? .3 + .2 * random() : .3 + .8 * random() ** 2, normal: [0, 0, -1],
      });
    }
  };
  wake(TORSO, 74, .4, .1, .84);
  wake(LEG, 38, .34, .1, .98);
  wake(LEG + 1, 46, .26, .1, .98);
  wake(ARM, 30, .26);
  wake(ARM + 1, 22, .17, .05, .7);
  wake(BOOT, 9, .3);
  // Soft vapor between the strokes. It has no edge, only a drift.
  for (const [row, count, peel] of [[TORSO, 20, .42], [LEG, 13, .36], [LEG + 1, 14, .26], [ARM, 6, .24], [ARM + 1, 5, .2]]) {
    for (let i = 0; i < count; i++) {
      const u = .1 + .84 * (i + random()) / count, a = PI + (random() - .5) * 1.5, [x, z] = loft(row, u, a);
      draw(() => [row, u, x * .8, z * .8], { width: .02 + .028 * random(), brush: 2, peel: peel * (.6 + .6 * random()), bright: .35 + .2 * random(), normal: [0, 0, -1] });
    }
  }

  // The wrap. Broad panels overlap round the hip, with a gold thread at the waist.
  for (let i = 0; i < 118; i++) {
    const broad = i < 58, a0 = .34 + (TAU - .68) * (broad ? (i + random() * .6) / 58 : random()), sweep = (random() - .5) * .22;
    const reach = broad ? .82 + .18 * random() : .6 + .4 * random(), out = broad ? 1 : 1.03;
    draw(s => {
      const [x, z] = loft(SKIRT, s * reach, a0 + sweep * s + .16 * sin(a0) * s);
      return [SKIRT, s * reach, x * out, z * out];
    }, { width: broad ? .013 + .006 * random() : .0009 + .001 * random(), brush: +broad, peel: .05 + .16 * random() ** 2,
      bright: broad ? .12 + .26 * random() : .3 + .7 * random() ** 2, normal: [sin(a0), 0, cos(a0)] });
  }
  for (let i = 0; i < 7; i++) draw(s => {
    const a = TAU * (i + s * 1.5) / 7, [x, z] = loft(SKIRT, .03 + .012 * sin(a), a);
    return [SKIRT, .03 + .012 * sin(a), x * 1.04, z * 1.04];
  }, { width: .0028, bright: .85, warm: 1, normal: [0, 0, 1] });

  // Gold seams of the suit. They follow the outside of each limb and cross at the breastbone.
  const seam = (row: number, a0: number, a1: number, u0: number, u1: number, width = .0026) =>
    draw(s => {
      const u = lerp(u0, u1, s), [x, z] = loft(row, u, lerp(a0, a1, s));
      return [row, u, x * 1.03, z * 1.03];
    }, { width, bright: .8, warm: 1, normal: [sin(a0), 0, cos(a0)] });
  for (const s of [0, 1]) {
    const k = s ? -1 : 1;
    seam(LEG + s, -k * 1.45, -k * 1.25, .04, .97);
    seam(LEG + s, -k * 2.1, -k * 1.5, .5, .97, .0015);
    seam(ARM + s, -k * 1.5, -k * .9, .04, .98, .0022);
    seam(TORSO, k * 1.32, k * .32, .16, .81);
    seam(TORSO, k * 1.55, k * 2.75, .2, .84, .0018);
    // The runner of the skate, a little longer than the boot.
    draw(t => [BOOT + s, min(1, max(0, -.02 + 1.04 * t)), 0, -.067 + .022 * max(0, t - .86) / .14], { width: .0042, bright: 1.15, warm: .75, normal: [0, 0, -1] });
    for (const u of [.25, .72]) draw(t => [BOOT + s, u + .03 * t, 0, -.03 - .035 * t], { width: .005, bright: .8, warm: .55, normal: [0, 0, -1] });
  }

  // Her face is drawn in few lines, all of them resting on the sculpted relief.
  const line = (points: (s: number) => [number, number, number?], width: number, bright = .9, warm = 0) => draw(s => {
    const [x, y, lift = .8] = points(s), p = bust.surface(x, y, lift);
    return [HEAD, p[0] * MM, p[1] * MM, p[2] * MM];
  }, { width, bright, warm, normal: [0, 0, 1] });
  for (const k of [-1, 1]) {
    const c = bust.span;
    line(s => [k * (c - 14.5 + 31 * s), 131 + 1.6 * s + 5.1 * sin(PI * s ** .9), 1.8], .00125, .75);
    line(s => [k * (c - 10 + 22 * s), 129.6 + 1.2 * s - 2.6 * sin(PI * s), 1], .0006, .5);
    line(s => [k * (c - 12 + 27 * s), 140.5 + 4 * sin(PI * s), .8], .0006, .45);
    line(s => [k * (c - 17 + 38 * s), 150.5 + 5.6 * sin(PI * s ** .8) - 1.5 * s, 1.4], .0017, .75);
    // A lowered iris under the lash, enough to say where she is looking.
    line(s => [k * c - 3.6 + 7.2 * s, 132.6 - .9 * sin(PI * s), 2.2], .0027, .42, .65);
    line(s => [k * (3 + 9 * s), 95.5 + 2.6 * sin(PI * s), .8], .0008, .6);
    line(s => [k * (62 - 40 * s), 112 - 16 * s, .8], .0007, .22);
  }
  line(s => [-20 + 40 * s, 71 + 4.8 * (2 * s - 1) ** 2 + .8 * cos((2 * s - 1) * 9), 1.2], .001, .8);
  line(s => [-15 + 30 * s, 77.6 - 3 * (2 * s - 1) ** 2 - .7 * bump((s - .5) / .08), 1], .0007, .3);
  line(s => [-11 + 22 * s, 63.6 + 2.6 * (2 * s - 1) ** 2, 1], .0007, .28);
  line(s => [1.5, 143 - 42 * s, .8], .0008, .55);

  // Hair, swept from the brow and over the crown. The roots hold and the lengths fly.
  const lock = (side: number, high: number, length: number, ink: Ink) => {
    const rise = min(1, high / .8);
    const wave = random() * TAU, drop = .5 + .7 * random();
    draw(s => {
      const root = min(1, s / .52), free = max(0, s - .4) / .6;
      // From the parting, back across the skull to the nape side of the crown.
      const y = lerp(lerp(138, 213, rise ** .8), lerp(84, 219, rise), root ** 1.3) + sin(PI * root) * (9 + 17 * rise);
      const a = side * lerp(lerp(1.27, .02, rise ** 1.3), lerp(2.86, 3.2, (rise * 7.3) % 1), root ** .9);
      // The middle locks run straight over the crown.
      const over = high > .78, angle = side * (.03 + 3.1 * (1 - high));
      const p = !over ? bust.skull(a, min(bust.height - 1, y)) : root < .45 ? bust.skull(angle, lerp(212, bust.height - .5, sin(root / .45 * PI / 2)))
        : bust.skull(side * PI - angle, lerp(bust.height - .5, 192, ((root - .45) / .55) ** 1.6));
      const out = 1.045 + .055 * sin(PI * root) + ink.width * 2;
      return [HEAD, p[0] * MM * out + side * .008 * sin(wave + s * 5) * free,
        p[1] * MM * (1 + (out - 1) * .45) - .035 * drop * free * free + .009 * sin(wave + s * 6) * free,
        (p[2] * MM + .02) * out - .02 - length * free ** 1.15];
    }, ink);
  };
  for (let i = 0; i < 96; i++) {
    lock(i % 2 ? 1 : -1, ((i >> 1) + random()) / 48, .13 + .13 * random(), {
      width: .011 + .008 * random(), peel: .07 + .1 * random(), bright: .02 + .34 * random() ** 1.4, brush: 1, normal: [0, 0, -1],
    });
  }
  for (let i = 0; i < 250; i++) {
    lock(random() < .5 ? 1 : -1, random(), .12 + .2 * random(), {
      width: .0008 + .001 * random() ** 2, peel: .06 + .17 * random(), bright: .2 + .9 * random() ** 2.5, normal: [0, 0, -1],
    });
  }

  // The course. Loose turns about the forearm, drawn tighter until they meet at the arrow.
  for (let i = 0; i < 46; i++) {
    const a = TAU * i / 46 + random() * .3, turns = .7 + .8 * random(), wide = .022 + .032 * random(), start = .5 * random() ** 1.5;
    draw(s => {
      const u = lerp(start, 1, s), r = wide * (1 - u) ** .72 * (.35 + 1.1 * min(1, u * 5)) + .0008;
      return [COURSE, u, r * sin(a + turns * u * 3), r * cos(a + turns * u * 3)];
    }, { width: .001 + .0014 * random() ** 2, bright: .55 + .6 * random(), warm: .45 + .55 * random(), normal: [sin(a), 0, cos(a)] });
  }

  // One long curve in the ice, with finer returns inside it.
  const carve = (r: number, from: number, arc: number, width: number, bright: number, warm: number) => draw(s => {
    const a = from + arc * s;
    return [STILL, r * sin(a), .008, r * cos(a)];
  }, { width, bright, warm, normal: [0, 1, 0] });
  for (let i = 0; i < 18; i++) carve(.47, -2.7 + i * .27, .62, .0012 + .0024 * sin(PI * (i + .5) / 18), .85, .8);
  for (let i = 0; i < 26; i++) carve(.3 + .19 * random(), -PI * random() * 1.8, .35 + .5 * random(), .0011, .3 + .4 * random(), .1);

  {
    // Broad washes go down first, then the fine lines over them, in one draw.
    strokes.sort((a, b) => (b.ink.brush ?? 0) - (a.ink.brush ?? 0));
    const count = strokes.length * POINTS * 2;
    const anchor = new Float32Array(count * 4), ahead = new Float32Array(count * 4), mark = new Float32Array(count * 4);
    const kind = new Float32Array(count * 4), normal = new Float32Array(count * 3);
    const index = new Uint32Array(strokes.length * (POINTS - 1) * 6);
    let v = 0, k = 0;
    for (const { trace, ink, seed } of strokes) {
      const n = ink.normal ?? [0, 0, -1];
      for (let j = 0; j < POINTS; j++) {
        const s = j / (POINTS - 1), last = j === POINTS - 1;
        const p = trace(s), q = last ? [...p] : trace(min(1, s + .04));
        if (last) {
          // Continue the final direction, so the tip never twists.
          const b = trace(.96);
          for (let c = 1; c < 4; c++) q[c] = 2 * p[c] - b[c];
          if (p[0] >= 0) q[1] = p[1] + max(.001, p[1] - b[1]);
        }
        for (const side of [-1, 1]) {
          anchor.set(p, v * 4);
          ahead.set(q, v * 4);
          mark.set([side, s, seed, ink.width], v * 4);
          kind.set([ink.peel ?? 0, ink.bright ?? .6, ink.warm ?? 0, ink.brush ?? 0], v * 4);
          normal.set(n, v * 3);
          v++;
        }
        if (!last) {
          index.set([v - 2, v - 1, v, v - 1, v + 1, v], k);
          k += 6;
        }
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('anchor', new BufferAttribute(anchor, 4));
    geometry.setAttribute('ahead', new BufferAttribute(ahead, 4));
    geometry.setAttribute('mark', new BufferAttribute(mark, 4));
    geometry.setAttribute('kind', new BufferAttribute(kind, 4));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    // One stroke in three is enough to suggest the far side.
    const behind = geometry.clone();
    const part = (POINTS - 1) * 6;
    behind.setIndex([...index].filter((_, i) => Math.floor(i / part) % 3 === 0));
    // The far side shows faintly through her, which gives the vapor its depth.
    for (const far of [true, false]) {
      const material = new ShaderMaterial({
        uniforms: { ...shared, through: { value: far ? .16 : 1 } }, vertexShader: strokeVertex, fragmentShader: strokeFragment,
        transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide,
      });
      if (far) material.depthFunc = GreaterDepth;
      const mesh = new Mesh(far ? behind : geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = far ? 3 : 4;
      figure.add(mesh);
    }
  }

  /* ---------- The arrowhead ---------- */
  const arrow = new Group();
  const arrowInk = { accent: shared.accent, clock: shared.clock, night: shared.night, level: { value: 1 } };
  {
    const tip = [0, 0, .112], left = [.056, -.006, -.062], right = [-.056, -.006, -.062];
    const ridge = [0, .017, -.026], keel = [0, -.02, -.026];
    const triangles = [[tip, left, ridge], [ridge, right, tip], [tip, keel, left], [keel, tip, right], [left, keel, ridge], [ridge, keel, right]];
    const position: number[] = [], corner: number[] = [];
    for (const t of triangles) t.forEach((p, i) => {
      position.push(...p);
      corner.push(+(i === 0), +(i === 1), +(i === 2));
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('corner', new BufferAttribute(new Float32Array(corner), 3));
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, new ShaderMaterial({
      uniforms: arrowInk, side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 corner; varying vec3 vC, vN; varying float vZ;
        void main() { vC = corner; vN = normalMatrix * normal; vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 accent; uniform float clock, night, level; varying vec3 vC, vN; varying float vZ;
        void main() {
          vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
          vec3 w = fwidth(vC);
          vec3 e = 1. - smoothstep(w * 1., w * 2.3, vC);
          float edge = max(e.x, max(e.y, e.z));
          float light = .3 + .7 * pow(max(0., dot(n, normalize(vec3(-.35, .8, .5)))), 1.3);
          float glint = exp(-pow((vZ - .3 + .6 * fract(clock * .22)) * 26., 2.));
          vec3 c = accent * (light + .12) + vec3(1., .93, .78) * (edge * .85 + glint * .5 + .16 * light * light);
          gl_FragColor = vec4(c * level, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    arrow.add(mesh);
    figure.add(arrow);
  }
  const halo = glow(TONE.light, .36, .5);
  arrow.add(halo);

  /* ---------- The skeleton ---------- */
  const V = () => new Vector3();
  const now = Object.fromEntries(PARTS.map(p => [p, poses.idle[p].slice()])) as unknown as Pose;
  const axisX = V(), axisY = V(), axisZ = V(), hipX = V(), hipZ = V();
  const pelvis = V(), waist = V(), rib = V(), neck = V(), nape = V(), low = V();
  const up = V(), side = V(), fore = V(), point = V(), before = V(), after = V(), tan = V(), ref = V(), cross = V();
  const start = V(), joint = V(), end = V(), pole = V(), reach = V(), dir = V(), tailward = V();
  const wrists = [V(), V()], aims = [V(), V()], hinges = [V(), V()], palms = [V(), V()];
  const arrowAt = V(), arrowTo = V(), headX = V(), headY = V(), headZ = V(), tint = new Color();
  const gold = new Color(0xffb640), amber = new Color(0xff8a1c), mint = new Color(TONE.mint), basis = new Matrix4();
  const headTurn = new Matrix4(), turnY = new Matrix4(), turnX = new Matrix4(), turnZ = new Matrix4();

  /** Record a moving section. `front` is the direction its front faces. */
  function station(row: number, i: number, p: Vector3, tangent: Vector3, front: Vector3) {
    ref.copy(front).addScaledVector(tangent, -front.dot(tangent)).normalize();
    cross.crossVectors(tangent, ref).normalize();
    p.toArray(data, (row * 3 * K + i) * 4);
    cross.toArray(data, ((row * 3 + 1) * K + i) * 4);
    ref.toArray(data, ((row * 3 + 2) * K + i) * 4);
  }
  function spine(points: Vector3[], u: number, out: Vector3) {
    const p = MathUtils.clamp(u, 0, 1) * (points.length - 1), i = min(points.length - 2, Math.floor(p)), f = p - i;
    const a = points[max(0, i - 1)], b = points[i], c = points[i + 1], d = points[min(points.length - 1, i + 2)];
    return out.copy(b).multiplyScalar(1 + f * f * (1.5 * f - 2.5)).addScaledVector(a, -.5 * f * (1 - f) ** 2)
      .addScaledVector(c, f * (.5 + f * (2 - 1.5 * f))).addScaledVector(d, -.5 * f * f * (1 - f));
  }
  /** Two bones, with the joint pushed toward `pole`. A short radius keeps the bend from pinching. */
  function chain(row: number, a: Vector3, target: Vector3, l1: number, l2: number, toward: Vector3, front: number, round: number, out: Vector3) {
    reach.subVectors(target, a);
    const d = MathUtils.clamp(reach.length(), .12, (l1 + l2) * .995);
    dir.copy(reach).normalize();
    out.copy(a).addScaledVector(dir, d);
    pole.copy(toward).addScaledVector(dir, -toward.dot(dir)).normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), off = sqrt(max(0, l1 * l1 - along * along));
    joint.copy(a).addScaledVector(dir, along).addScaledVector(pole, off);
    const split = l1 / (l1 + l2);
    const at = (u: number, q: Vector3) => {
      const k = (u - split) / round;
      if (k <= -1) return q.lerpVectors(a, joint, u / split);
      if (k >= 1) return q.lerpVectors(joint, out, (u - split) / (1 - split));
      const h = (k + 1) / 2;
      start.lerpVectors(a, joint, (split - round) / split);
      end.lerpVectors(joint, out, round / (1 - split));
      return q.copy(start).multiplyScalar((1 - h) ** 2).addScaledVector(joint, 2 * h * (1 - h)).addScaledVector(end, h * h);
    };
    ref.copy(pole).multiplyScalar(front);
    tailward.copy(ref);
    for (let i = 0; i < K; i++) {
      const u = i / (K - 1);
      at(u, point);
      tan.subVectors(at(min(1, u + .012), after), at(max(0, u - .012), before)).normalize();
      station(row, i, point, tan, tailward);
    }
    tan.subVectors(out, joint).normalize();
  }

  let stride = 0, speed = 0, still = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced;
    const t = live ? f.time : 3.1, beat = live ? f.beat : 0, voice = live ? f.voice : .45 * w.speaking;
    const travel = live ? min(1, Math.hypot(f.travel.x, f.travel.z) * 1.6) : 0;
    speed = f.dt > 0 ? MathUtils.damp(speed, travel, 7, f.dt) : travel;
    stride += speed * f.dt * 5.4;
    root.visible = f.presence > .002;

    for (const part of PARTS) {
      const to = now[part];
      to.fill(0);
      for (const name of NAMES) {
        const from = poses[name][part];
        for (let i = 0; i < to.length; i++) to[i] += from[i] * w[name];
      }
    }
    const [heading, wind, calm] = now.turn;
    const breath = sin(t * 1.55), sway = sin(t * .78), drift = sin(t * .52 + 1);
    const loose = 1 - .72 * calm;

    // A skater's exchange. The legs trade places while the arms answer across the body.
    const swap = .5 - .5 * cos(stride);
    const change = swap * speed, passing = sin(PI * swap) * speed;
    const L = now.footL, R = now.footR;
    for (let i = 0; i < 3; i++) {
      const l = L[i], r = R[i], k = i ? 1 : -1;
      L[i] = lerp(l, k * r, change);
      R[i] = lerp(r, k * l, change);
    }
    R[1] += .055 * passing; L[1] += .02 * passing;
    for (const i of [0, 1]) {
      const l = now.toeL[i], r = now.toeR[i], k = i ? -1 : 1;
      now.toeL[i] = lerp(l, k * r, change);
      now.toeR[i] = lerp(r, k * l, change);
    }
    R[1] += (.018 * sway + .012) * loose * (1 - speed);
    R[2] += .014 * drift * loose;
    const counter = sin(stride) * speed;
    now.handL[2] += .2 * change + .022 * sway * loose;
    now.handL[1] += .016 * drift * loose + .03 * voice;
    now.handR[1] += .012 * breath + .026 * drift * loose + .035 * voice + .05 * beat * w.approved;
    now.handR[0] += .016 * sway * loose - .035 * voice;
    now.handR[2] -= .05 * change;

    pelvis.set(now.pelvis[0] + .012 * sway * loose + .02 * counter, now.pelvis[1] + .008 * breath + .012 * sway * loose - .02 * beat * w['needs-you'], now.pelvis[2]);
    const frameOf = (a: number[], extra: number, x: Vector3, y: Vector3, z: Vector3) => {
      basis.makeRotationY(a[1] + extra).multiply(turnX.makeRotationX(a[0])).multiply(turnZ.makeRotationZ(a[2] + .02 * sway * loose));
      basis.extractBasis(x, y, z);
    };
    frameOf(now.hips, -.09 * counter, hipX, up, hipZ);
    low.copy(pelvis).addScaledVector(up, -.075).addScaledVector(hipZ, .006);
    waist.copy(pelvis).addScaledVector(up, .165).addScaledVector(hipZ, .012);
    now.chest[0] += .02 * breath + .05 * beat * (w.listening - w.approved);
    frameOf(now.chest, .16 * counter + .1 * w.listening * f.look.yaw, axisX, axisY, axisZ);
    rib.copy(waist).addScaledVector(axisY, .165).addScaledVector(axisZ, -.004 + .003 * breath);
    neck.copy(rib).addScaledVector(axisY, .155).addScaledVector(axisZ, -.014);
    // The neck lifts out of the lean, as a skater's does.
    side.set(0, 1, 0).lerp(axisY, .55).addScaledVector(axisZ, .28).normalize();
    nape.copy(neck).addScaledVector(side, .085);
    const line3 = [low, pelvis, waist, rib, neck, nape];
    // Even stations by distance, so the anatomy stays where the table puts it.
    const marks = [0, .115, .37, .62, .86, 1];
    for (let i = 0; i < K; i++) {
      const u = i / (K - 1);
      const map = (q: number) => {
        let k = 0;
        while (k < 4 && q > marks[k + 1]) k++;
        return (k + (q - marks[k]) / (marks[k + 1] - marks[k])) / 5;
      };
      spine(line3, map(u), point);
      tan.subVectors(spine(line3, map(min(1, u + .03)), after), spine(line3, map(max(0, u - .03)), before)).normalize();
      fore.lerpVectors(hipZ, axisZ, smooth(u, .2, .6));
      station(TORSO, i, point, tan, fore);
    }

    // The wrap falls between the thighs' lean and plumb, then the wind takes it.
    side.set(0, -1, -.24 * wind).normalize().lerp(up, 0).addScaledVector(up, -.75).normalize();
    for (let i = 0; i < K; i++) {
      const u = i / (K - 1);
      point.copy(waist).addScaledVector(up, -.02).addScaledVector(side, .27 * u);
      point.z -= .03 * u * u * wind * (1 + .3 * sin(t * 1.9 - u * 2));
      point.addScaledVector(hipZ, .035 * u);
      station(SKIRT, i, point, tan.copy(side).negate(), hipZ);
    }

    for (const s of [0, 1]) {
      const k = s ? -1 : 1;
      // Hip to ankle.
      const foot = s ? R : L, toe = s ? now.toeR : now.toeL;
      const hip = start.copy(pelvis).addScaledVector(hipX, k * .078).addScaledVector(up, -.03).clone();
      axisToe.set(sin(toe[1]) * cos(toe[0]), -sin(toe[0]), cos(toe[1]) * cos(toe[0]));
      side.copy(axisToe).setY(0).normalize().multiplyScalar(.6).add(hipZ).addScaledVector(hipX, k * .1);
      chain(LEG + s, hip, dir.fromArray(foot).clone(), THIGH, SHIN, side.clone(), 1, .055, ankle);
      fore.set(0, 1, 0).addScaledVector(axisToe, -axisToe.y).normalize();
      for (let i = 0; i < K; i++) {
        const u = i / (K - 1);
        point.copy(ankle).addScaledVector(axisToe, -.062 + .245 * u).addScaledVector(fore, -.026);
        station(BOOT + s, i, point, axisToe, fore);
      }

      // Shoulder to wrist. The collar rises a little with the hand.
      const hand = s ? now.handR : now.handL;
      const lift = .05 * smooth(hand[1] - neck.y, -.2, .35);
      const shoulder = start.copy(neck).addScaledVector(axisX, k * .14).addScaledVector(axisY, -.054 + lift).addScaledVector(axisZ, .004).clone();
      side.copy(axisX).multiplyScalar(k * .65).addScaledVector(axisY, -1.05 - 1.1 * w.listening).addScaledVector(axisZ, -.35);
      chain(ARM + s, shoulder, dir.fromArray(hand).clone(), UPPER, FORE, side.clone(), -1, .045, wrists[s]);
      const aim = aims[s].copy(tan), hinge = hinges[s];
      // The palm turns down and in, and relaxes toward the line of travel.
      hinge.set(-k * .42, -.9, 0).lerp(dir.set(-.1 * k, 1, .25), max(w['needs-you'], s ? 0 : .9 * w.speaking));
      hinge.addScaledVector(aim, -hinge.dot(aim)).normalize();
      const curl = now.curl[s];
      cross.crossVectors(aim, hinge).normalize();
      const across = palms[s].copy(cross);
      for (let i = 0; i < K; i++) {
        const u = i / (K - 1);
        point.copy(wrists[s]).addScaledVector(aim, .088 * u - .004).addScaledVector(hinge, .012 * curl * u * u);
        station(PALM + s, i, point, aim, hinge);
      }
      const inner = Math.sign(across.dot(axisX)) * -k;
      for (let d = 0; d < 5; d++) {
        const thumb = d === 0, q = d - 2.5;
        const length = thumb ? .06 : [.074, .082, .077, .061][d - 1];
        const splay = thumb ? .72 : -q * .075;
        point.copy(wrists[s]).addScaledVector(aim, thumb ? .03 : .08 - .004 * q * q)
          .addScaledVector(across, inner * (thumb ? .027 : -q * .0195)).addScaledVector(hinge, .01 * curl + (thumb ? .008 : 0));
        const bend = (thumb ? .4 : .7 + .22 * (d - 1)) * (curl + .12) + .05 * sin(t * 1.1 + d) * loose * .5;
        let angle = bend * .4;
        for (let i = 0; i < K; i++) {
          tan.copy(aim).multiplyScalar(cos(angle)).addScaledVector(hinge, sin(angle)).addScaledVector(across, inner * splay).normalize();
          tailward.copy(hinge).multiplyScalar(cos(angle)).addScaledVector(aim, -sin(angle));
          station(FINGER + s * 5 + d, i, point, tan, tailward);
          point.addScaledVector(tan, length / (K - 1));
          angle += bend * 2.1 / K;
        }
      }
    }

    // The head keeps its own level. A person who listens gets all of it.
    const look = .14 * w.idle + .85 * w.listening + .6 * w.speaking + .75 * w['needs-you'] + .3 * w.approved;
    const headYaw = now.head[0] + look * f.look.yaw + .05 * sin(t * .43) * loose;
    const headPitch = now.head[1] + look * f.look.pitch + .16 * w.thinking * (1 + .3 * sin(t * .7)) + .15 * beat * (w.approved + .5 * w.listening) - .05 * voice;
    headTurn.makeRotationY(headYaw).multiply(turnX.makeRotationX(headPitch + .1)).multiply(turnZ.makeRotationZ(now.head[2] + .02 * breath * loose));
    headTurn.extractBasis(headX, headY, headZ);
    point.copy(nape).addScaledVector(headY, -.083).addScaledVector(headZ, .022);
    shared.skull.value.copy(turnY.makeTranslation(point.x, point.y, point.z)).multiply(headTurn);

    /* The arrow leads. It rests off the fingertips, and in thought it leaves them to try a route. */
    const away = w.unbound, gone = smooth(away, .15, .9);
    const arriving = f.presence;
    arrowTo.copy(aims[1]).multiplyScalar(.5).add(dir.set(0, .02, .75)).lerp(dir.set(-.2, 1, .12), w.approved)
      .lerp(dir.set(-.3, .85, .3), .85 * w.speaking).lerp(dir.set(-.3, -.75, .45), w.listening)
      .lerp(dir.set(-.12, 1, .42), w['needs-you']).normalize();
    const offer = w['needs-you'];
    const base = tailward.copy(wrists[1]).addScaledVector(aims[1], .15).addScaledVector(arrowTo, .055 + .035 * voice);
    base.y += .012 + .06 * beat * w.approved + offer * (.075 + .012 * sin(t * 2.6));
    base.addScaledVector(aims[1], -.07 * offer);
    const loop = (q: number, out: Vector3) => out.set(
      -.02 + .085 * sin(2 * q), .27 + .13 * sin(q), .02 + .05 * cos(q)).add(wrists[1]);
    const rest = (q: number, out: Vector3) => out.set(.43 * sin(q), .3 + .035 * sin(q * 2), .43 * cos(q));
    const clock = t * 1.25, orbit = t * .6;
    arrowAt.copy(base).lerp(loop(clock, point), w.thinking);
    arrowAt.lerp(rest(orbit, point), gone);
    loop(clock + .06, after).sub(loop(clock - .06, before)).normalize();
    arrowTo.lerp(after, w.thinking);
    rest(orbit + .06, after).sub(rest(orbit - .06, before)).normalize();
    arrowTo.lerp(after, gone).normalize();

    // Lay the course from the elbow, along the arm and into the notch.
    fore.copy(wrists[1]).addScaledVector(aims[1], -.2);
    const middle = side.copy(wrists[1]).addScaledVector(aims[1], .05).addScaledVector(hinges[1], -.012);
    const at = (u: number, out: Vector3) => {
      end.copy(arrowAt).addScaledVector(arrowTo, -.03);
      const a = (1 - u) ** 2, b = 2 * u * (1 - u), c = u * u;
      out.copy(fore).multiplyScalar(a).addScaledVector(middle, b).addScaledVector(end, c);
      if (w.thinking > .002) out.lerp(loop(clock - (1 - u) * 4.9 - .12, start), w.thinking);
      if (gone > .002) out.lerp(rest(orbit - (1 - u) * 3.2 - .07, start), gone);
      return out;
    };
    for (let i = 0; i < K; i++) {
      const u = i / (K - 1);
      at(u, point);
      tan.subVectors(at(min(1, u + .02), after), at(max(0, u - .02), before)).normalize();
      station(COURSE, i, point, tan, dir.set(.12, 1 - w.thinking, .1 + w.thinking));
    }
    shared.tight.value = 1 - .74 * w.thinking - .6 * gone - .35 * offer;
    stations.needsUpdate = true;

    arrow.position.copy(arrowAt);
    // Keep the point inside her circle, wherever the hand has carried it.
    const far = Math.hypot(arrowAt.x + arrowTo.x * .115, arrowAt.z + arrowTo.z * .115);
    if (far > .584) {
      arrow.position.x *= 1 - (far - .584) / far;
      arrow.position.z *= 1 - (far - .584) / far;
    }
    arrow.position.y = min(arrow.position.y, 1.84 - .135 * max(0, arrowTo.y));
    // Bank the flat of the arrow toward the viewer so its outline always reads.
    ref.set(-.75 * sin(heading), .6, .75 * cos(heading)).addScaledVector(arrowTo, -ref.dot(arrowTo)).normalize();
    cross.crossVectors(ref, arrowTo).normalize();
    basis.makeBasis(cross, ref, arrowTo);
    arrow.quaternion.setFromRotationMatrix(basis);
    const waiting = w['needs-you'];
    const pulse = .5 + .5 * sin(t * 2.6);
    arrow.scale.setScalar(max(.001, smooth(arriving, .02, .3)) * (1 + .22 * waiting + .05 * waiting * pulse + .18 * w.approved * beat - .12 * gone));
    tint.copy(gold).lerp(amber, waiting).lerp(mint, w.approved);
    shared.accent.value.copy(tint);
    arrowInk.level.value = 1 + .12 * voice + .14 * waiting * pulse;
    halo.material.color.copy(tint);
    halo.material.opacity = (.24 + .3 * f.night) * (1 + .4 * voice + .5 * waiting * pulse);
    halo.scale.setScalar(.34 + .1 * waiting + .12 * beat);

    figure.rotation.y = heading + .035 * sway * loose + .1 * w.listening * f.look.yaw - .5 * (1 - smooth(arriving, 0, 1)) + .15 * f.travel.x * Number(live) - .45 * speed;
    still = live ? 1 : .6;
    shared.clock.value = t;
    shared.flow.value = (wind + .45 * speed + .25 * beat) * still;
    shared.calm.value = calm;
    shared.night.value = f.night;
    shared.voice.value = voice;
    shared.form.value = arriving * (1 - gone);
    shared.course.value = smooth(arriving, .02, .3);
    shared.hand.value.copy(arrowAt);
  } };
}

const axisToe = new Vector3(), ankle = new Vector3();
