import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  FloatType,
  Group,
  Mesh,
  NearestFilter,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { Follow, MOODS, Spring, TONE, type Candidate, type Frame, type Mood } from './kit';

/**
 * Aureole: one line of light that writes itself into a figure for each state.
 *
 * A ring at rest. A bowl held open when it listens. A ball of thread it winds while it thinks, a
 * waveform when it speaks, a question that offers you a point of amber when it needs you, a tick
 * when you approve, a resting filament when it is away.
 *
 * The line is a string of points worked out here, not in the shader. That gives it a memory: a
 * change can start anywhere, even mid-stroke. The pearl can gather the old line and
 * write the next. In motion the tail follows the path it really took. Every layer reads
 * the same points from one small texture:
 *
 * - the glow. In the dark it adds light. On sunlit stone, where nothing more can be added, it
 *   deepens the stone to amber instead, and the line stands out against that;
 * - the silk, a sheet swept between the line and where the line has just been;
 * - the line itself, a lit filament in a gold body, never thinner than a set width on screen;
 * - the pearl and the motes it sheds. The pearl is the point of attention;
 * - the same figure again, soft, on the floor.
 */

const HEART = 1.25;
/** Points along the line. */
const N = 224;
/** The line, then where it has been: each row trails the one before. */
const ROWS = 7;
const MOTES = 44;
const SPARKS = MOTES + 2;
/** Soft rounds that make the glow. */
const GLOWS = 36;
/** Sample the centres of equal intervals, including near both ends. */
const GLOW_INDEX = `int((position.z + 0.5) * ${(N / GLOWS).toFixed(6)})`;
const TAU = Math.PI * 2;

// ── Small maths ───────────────────────────────────────────────────────────────────────────

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (lo: number, hi: number, v: number) => {
  const k = clamp((v - lo) / (hi - lo));
  return k * k * (3 - 2 * k);
};
const gauss = (v: number, width: number) => Math.exp(-(v * v) / (width * width));
/** A repeatable random number from a whole one. */
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

// ── Figures ───────────────────────────────────────────────────────────────────────────────
// Each puts the point u (0 at the tail, 1 at the head) somewhere near the heart, in metres.

const at = new Float64Array(3);
const put = (x: number, y: number, z: number) => {
  at[0] = x;
  at[1] = y;
  at[2] = z;
};

/** Sample a packed curve. Extrapolate from its last tangent for the tick's overshoot. */
function sample(curve: Float32Array, u: number) {
  const f = u * (N - 1);
  const a = Math.min(N - 2, Math.max(0, Math.floor(f)));
  for (let j = 0; j < 3; j++) at[j] = mix(curve[3 * a + j], curve[3 * a + 3 + j], f - a);
}

/** A drawn sign, resampled so that equal steps of u are equal lengths of line. */
function sign(points: [number, number, number][]): (u: number) => void {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const total = lengths[lengths.length - 1];
  const table = new Float32Array(3 * N);
  let k = 1;
  for (let i = 0; i < N; i++) {
    const s = (i / (N - 1)) * total;
    while (k < points.length - 1 && lengths[k] < s) k++;
    const f = (s - lengths[k - 1]) / (lengths[k] - lengths[k - 1]);
    for (let c = 0; c < 3; c++) table[3 * i + c] = mix(points[k - 1][c], points[k][c], f);
  }
  return (u) => sample(table, u);
}

/** A cubic curve through four handles, as a run of points. */
function bend(p: [number, number][], steps = 60, depth: (k: number) => number = () => 0): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const j = 1 - k;
    const w = [j * j * j, 3 * j * j * k, 3 * j * k * k, k * k * k];
    out.push([
      w[0] * p[0][0] + w[1] * p[1][0] + w[2] * p[2][0] + w[3] * p[3][0],
      w[0] * p[0][1] + w[1] * p[1][1] + w[2] * p[2][1] + w[3] * p[3][1],
      depth(k),
    ]);
  }
  return out;
}

const HOOK = { x: 0, y: 0.1, r: 0.168 };
const POINT = { x: 0, y: -0.265, z: 0.14 };
const question = (() => {
  const arc: [number, number, number][] = [];
  const from = 1.12 * Math.PI;
  const to = -0.24 * Math.PI;
  for (let i = 0; i <= 90; i++) {
    const a = mix(from, to, i / 90);
    arc.push([HOOK.x + HOOK.r * Math.cos(a), HOOK.y + HOOK.r * Math.sin(a), 0.05 - 0.05 * (i / 90)]);
  }
  const [x, y] = arc[90];
  // Leave the arc along its tangent, then drop straight toward the point.
  const run = 0.075;
  const stem = bend(
    [
      [x, y],
      [x + run * Math.sin(to), y - run * Math.cos(to)],
      [HOOK.x, HOOK.y - HOOK.r + 0.035],
      [HOOK.x, -0.155],
    ],
    60,
    (k) => 0.05 * k * k,
  );
  return sign([...arc, ...stem.slice(1)]);
})();

const TICK_CORNER = 0.31;
const tick = sign([
  ...bend([[-0.25, 0.015], [-0.2, -0.03], [-0.13, -0.105], [-0.085, -0.178]], 40),
  ...bend([[-0.085, -0.178], [-0.073, -0.198], [-0.06, -0.198], [-0.05, -0.178]], 14).slice(1),
  ...bend([[-0.05, -0.178], [0.03, -0.035], [0.14, 0.125], [0.29, 0.245]], 60).slice(1),
]);

/** What the figures need to know, set once per frame. */
const now = {
  t: 0,
  /** The voice as it was, from this moment back: it leaves the middle and runs to the ends. */
  voice: [0, 0, 0, 0],
  /** How far the ball of thread has turned. */
  turn: 0,
  /** How much of the tick has been written. */
  written: 1,
  still: false,
};

const RING_TURNS = 1.085;
const GATHER = 0.19;
const WIND = 0.8;

/** Ease the pen into and out of a constant-speed stroke. A full smoothstep
 * through the long thread sends the pen flying at the centre of the turn. */
function write(since: number, end: number): number {
  const x = clamp((since - GATHER) / (end - GATHER));
  const ramp = 0.15;
  const edge = Math.min(x, 1 - x);
  const d = edge < ramp ? edge * edge / (2 * ramp) : edge - ramp / 2;
  return x < 0.5 ? d / (1 - ramp) : 1 - d / (1 - ramp);
}

const sway = () => 0.16 * Math.sin(now.t * 0.31);
const ringAngle = (u: number) => Math.PI + (u - 0.5) * TAU * RING_TURNS + sway();
/** The point on the ring at an angle from the top, in turns. */
const ringPlace = (turns: number) => {
  const a = turns - sway() / TAU;
  return 0.5 + (a - Math.floor(a) - 0.5) / RING_TURNS;
};

const FIGURES: Record<Mood, (u: number) => void> = {
  /** A ring drawn in one stroke: its ends pass each other at the top. */
  idle(u) {
    const a = ringAngle(u);
    // Both passes through the crown share a tangent and a depth, even at a steep gaze.
    const r = 0.264 + 0.009 * Math.sin(now.t * 1.31) + 0.003 * Math.cos(a - now.t * 0.47);
    put(-r * Math.sin(a), r * Math.cos(a), 0.026 * Math.sin(2 * a + now.t * 0.6));
  },

  /** The ring opens into a bowl with a turned lip. Light runs down both sides to the bottom. */
  listening(u) {
    const e = 2 * u - 1;
    const lip = Math.pow(Math.abs(e), 5);
    const b = e * Math.PI * 0.68;
    const r = 0.272;
    put(
      r * Math.sin(b) + 0.085 * lip * Math.sign(e),
      0.02 - r * Math.cos(b) + 0.035 * lip,
      0.09 * e * e - 0.05,
    );
  },

  /** Thread wound on a ball, turned a third at a time as it works. */
  thinking(u) {
    // Each loop is a great circle, and each leans a little further round than the last.
    const a = u * TAU * 3.1 + now.t * 1.7;
    const p = u * TAU * 0.98 + now.turn;
    const r = 0.285;
    const lean = 0.98;
    const c = Math.cos(a), s = Math.sin(a);
    const x = r * (-Math.sin(p) * c - Math.cos(lean) * Math.cos(p) * s);
    const y = r * Math.sin(lean) * s;
    const z = r * (Math.cos(p) * c - Math.cos(lean) * Math.sin(p) * s);
    // Seen from a little above.
    put(x, y * 0.94 - z * 0.34, z * 0.94 + y * 0.34);
  },

  /** The voice, as a wave between two still ends. */
  speaking(u) {
    const out = Math.abs(2 * u - 1) * 2.999;
    const i = Math.floor(out);
    const level = mix(now.voice[i], now.voice[i + 1], out - i);
    // A voiced pair of tall lobes between quieter shoulders. Keep the zero crossing
    // near centre, even in a pause between syllables.
    const span = Math.sin(u * Math.PI);
    const swing = span * span * (0.145 + 0.155 * level);
    const a = (u - 0.5) * TAU * 2.32 + 0.66 * Math.sin(now.t * 5.2);
    put(
      (u - 0.5) * 0.84,
      swing * Math.sin(a),
      swing * 0.28 * Math.cos(a),
    );
  },

  'needs-you': question,

  /** Written by the pearl. Points not yet written wait at the pen. */
  approved(u) {
    tick(u * now.written);
  },

  /** Laid down. It rises and falls once in a while, as something asleep does. */
  unbound(u) {
    put((u - 0.5) * 0.65, -0.05 + 0.006 * Math.sin(now.t * 0.9 + u * 5), 0.02 * Math.sin(u * TAU));
  },
};

/** Projected CSS pixels per local metre account for the desk miniature, the
 * shifted phone lens and the camera's changing field of view. */
const VIEW = /* glsl */ `
uniform vec2 screen;
float unit() { return length(modelViewMatrix[0].xyz); }
float ppm() {
  return 0.5 * projectionMatrix[1][1] * screen.x * unit() / (screen.y * max(0.05, -modelViewMatrix[3].z));
}
float small() { return 1.0 - smoothstep(38.0, 170.0, ppm()); }
vec4 place(vec3 point) {
  float gain = 0.38 * small() + 1.04 * (1.0 - smoothstep(18.0, 68.0, ppm()));
  // Keep the arrival stroke on the floor. Ease out foreshortening where
  // a ring only has a few pixels of clearance around the agents.
  float body = smoothstep(-1.15, -0.35, point.y);
  vec3 offset = mix(mat3(modelViewMatrix) * point, unit() * point, 0.76 * small() * body);
  return modelViewMatrix[3] + vec4(offset * (1.0 + body * gain), 0.0);
}`;

// ── Shaders ───────────────────────────────────────────────────────────────────────────────

/** Reads the line and turns a strip to face you. `screen` is the height of the picture and its pixel ratio. */
const strip = /* glsl */ `
precision highp float;
uniform highp sampler2D path;
uniform float width;
uniform float reach;
varying float vAlong;
varying float vAcross;
varying float vSide;
varying float vPixels;
varying float vLight;
varying float vNear;
varying float vThere;
varying float vSmall;
const float LAST = ${(N - 1).toFixed(1)};
vec4 point(float i, int row) { return texelFetch(path, ivec2(int(clamp(i, 0.0, LAST) + 0.5), row), 0); }
${VIEW}
vec3 seen(float i) { return place(point(i, 0).xyz).xyz; }
void main() {
  float i = position.x;
  float side = position.y;
  vec4 here = point(i, 0);
  vec4 lit = point(i, ${ROWS});
  vec3 c = place(here.xyz).xyz;
  vec3 a = seen(i - 1.0);
  vec3 b = seen(i + 1.0);
  float depth = max(-c.z, 0.05);
  vec2 back = c.xy / depth - a.xy / max(-a.z, 0.05);
  vec2 fore = b.xy / max(-b.z, 0.05) - c.xy / depth;
  float lb = length(back), lf = length(fore);
  vec2 dir = (back + fore) / max(length(back + fore), 1e-6);
  float scale = unit();
  float pixel = 2.0 * depth / (projectionMatrix[1][1] * screen.x);
  float thick = max(width * scale * here.w, screen.y * pixel * mix(1.72, 1.24, small()) * min(1.0, here.w * 1.5));
  // The inside of a tight bend has only so much room. Stop there, or the glow doubles up.
  float turn = (back.x * fore.y - back.y * fore.x) / max(lb * lf, 1e-9);
  float room = 0.5 * (lb + lf) / max(abs(turn), 1e-4) * depth;
  // The inner pair of edges hold the body, the outer pair the glow.
  float wide = thick * 1.4 + pixel;
  if (abs(side) > 1.5) {
    float all = thick * reach + pixel;
    if (side * turn > 0.0) all = min(all, max(0.94 * room, wide));
    wide = all;
  }
  c.xy += vec2(-dir.y, dir.x) * sign(side) * wide;
  vAlong = i / LAST;
  vAcross = sign(side) * wide / max(thick, 1e-7);
  vSide = 0.5 * side;
  vPixels = thick / pixel;
  vLight = lit.x;
  vThere = lit.w;
  vSmall = small();
  vNear = clamp(0.5 + (c.z - modelViewMatrix[3].z) / max(0.6 * scale, 1e-6), 0.0, 1.0);
  gl_Position = projectionMatrix * vec4(c, 1.0);
}`;

/** Colours leave in the space of the screen, already multiplied by how much they add. */
const output = /* glsl */ `
vec3 show(vec3 colour) { return linearToOutputTexel(vec4(colour, 1.0)).rgb; }`;

const lineFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 deep;
uniform vec3 hot;
uniform float night;
uniform float time;
varying float vAlong;
varying float vAcross;
varying float vSide;
varying float vPixels;
varying float vLight;
varying float vNear;
varying float vThere;
varying float vSmall;
${output}
void main() {
  float d = min(16.0, abs(vAcross));
  float soft = clamp(1.0 / max(0.01, vPixels), 0.05, 0.9);
  float body = 1.0 - smoothstep(1.0 - 0.5 * soft, 1.0 + 0.5 * soft, d);
  float tube = sqrt(max(0.0, 1.0 - min(d * d, 1.0)));
  // Two fine threads twist round each other inside the body. They only show close up.
  float phase = vAlong * 64.0 - time;
  float a = clamp((vAcross - 0.5 * sin(phase)) / 0.2, -8.0, 8.0);
  float b = clamp((vAcross + 0.5 * sin(phase)) / 0.2, -8.0, 8.0);
  float thread = (exp(-a * a) * (0.6 + 0.4 * cos(phase)) + exp(-b * b) * (0.6 - 0.4 * cos(phase))) * smoothstep(3.0, 7.0, vPixels);
  float lit = vLight * mix(0.72, 1.15, vNear);
  // Less light means a deeper gold, not a greyer one.
  vec3 colour = mix(deep, tint, clamp(tube * (0.35 + 1.1 * lit), 0.0, 1.0));
  colour = mix(colour, hot, clamp(exp(-d * d * mix(2.4, 3.2, night)) * clamp(1.25 * lit - 0.3, 0.0, 1.0) + 0.4 * thread * lit, 0.0, 1.0));
  colour *= clamp(0.45 + 0.75 * lit, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.5, 1.0, abs(vSide));
  float halo = min(1.0, 0.8 * exp(-(d - 0.8) * 0.75) * edge * lit) * (1.0 - 0.58 * vSmall);
  // On pale stone a glow can only deepen the colour. In the dark it only adds.
  vec3 glow = show(mix(deep, tint, exp(-d * 0.45))) * halo;
  gl_FragColor = vec4(show(min(colour, 1.0)) * body + glow * (1.0 - body), max(body * mix(1.0, 0.7, night), 0.9 * halo * (1.0 - night)));
  // A little bronze outside the core separates it from busy inlays.
  float border = vSmall * (1.0 - body) * (1.0 - smoothstep(1.05, 2.05, d));
  gl_FragColor.a = max(gl_FragColor.a, border * (0.49 - 0.11 * night));
  gl_FragColor *= vThere;
}`;

/** The glow round the line: many soft rounds, so it pools inside a bend as light does. */
const glowVertex = /* glsl */ `
precision highp float;
uniform highp sampler2D path;
uniform float size;
varying vec2 vPos;
varying float vLight;
${VIEW}
void main() {
  int i = ${GLOW_INDEX};
  vec4 here = texelFetch(path, ivec2(i, 0), 0);
  vLight = texelFetch(path, ivec2(i, ${ROWS}), 0).z * (1.0 - 0.55 * small());
  vec4 p = place(here.xyz);
  float pixel = 2.0 * max(-p.z, 0.05) / (projectionMatrix[1][1] * screen.x);
  p.xy += position.xy * max(size * length(modelViewMatrix[0].xyz), 9.0 * screen.y * pixel);
  vPos = position.xy;
  gl_Position = projectionMatrix * p;
}`;

const glowFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 deep;
uniform float level;
uniform float night;
uniform float cover;
varying vec2 vPos;
varying float vLight;
${output}
void main() {
  float r = min(1.0, dot(vPos, vPos));
  float a = 1.0 - r;
  a *= a * a * level * vLight;
  // Many faint layers: a grain finer than one step of colour keeps their sum smooth.
  highp float grain = fract(52.9829 * fract(dot(gl_FragCoord.xy + 7.3 * vLight, vec2(0.06711, 0.00584)))) - 0.5;
  gl_FragColor = vec4(show(mix(deep, tint, 0.1 * night)) * a, a * cover * (1.0 - night)) + grain * min(a, 1.0 / 255.0);
}`;

const silkVertex = /* glsl */ `
precision highp float;
uniform highp sampler2D path;
uniform float gap;
varying vec2 vAt;
varying float vLight;
varying float vFine;
${VIEW}
void main() {
  ivec2 cell = ivec2(int(position.x + 0.5), int(position.y + 0.5));
  vec4 here = texelFetch(path, cell, 0);
  vAt = vec2(position.x / ${(N - 1).toFixed(1)}, position.y / ${(ROWS - 1).toFixed(1)});
  vLight = texelFetch(path, ivec2(cell.x, ${ROWS}), 0).y * (1.0 - 0.75 * small());
  vec4 p = place(here.xyz);
  // Its threads are only drawn when there are pixels enough between them.
  vFine = smoothstep(2.4, 4.6, 0.5 * gap * length(modelViewMatrix[0].xyz) * projectionMatrix[1][1] * screen.x / max(-p.z, 0.05));
  gl_Position = projectionMatrix * p;
}`;

const silkFragment = /* glsl */ `
uniform vec3 tint;
uniform float fade;
uniform float night;
varying vec2 vAt;
varying float vLight;
varying float vFine;
${output}
void main() {
  // Fine threads along the sheet, fading with age.
  float v = vAt.y;
  float weave = 0.5 + 0.5 * cos(v * 37.7);
  float a = mix(0.6, 0.35 + 0.65 * weave * weave, vFine) * pow(max(0.0, 1.0 - v), fade) * vLight;
  gl_FragColor = vec4(show(tint) * a * mix(0.62, 0.5, night), a * mix(0.34, 0.0, night));
}`;

const sparkVertex = /* glsl */ `
precision highp float;
uniform highp sampler2D path;
varying vec2 vPos;
varying vec4 vLook;
varying float vPixels;
${VIEW}
void main() {
  int i = int(position.z + 0.5);
  vec4 here = texelFetch(path, ivec2(i, ${ROWS + 1}), 0);
  vLook = texelFetch(path, ivec2(i, ${ROWS + 2}), 0);
  vec4 p = place(here.xyz);
  float pixel = 2.0 * max(-p.z, 0.05) / (projectionMatrix[1][1] * screen.x);
  float size = max(here.w * length(modelViewMatrix[0].xyz), step(1e-6, here.w) * screen.y * pixel * vLook.w);
  vPos = position.xy;
  vPixels = max(0.01, size / pixel);
  p.xy += position.xy * size * 8.0;
  gl_Position = projectionMatrix * p;
}`;

const sparkFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 pearl;
uniform vec3 hot;
uniform float night;
varying vec2 vPos;
varying vec4 vLook;
varying float vPixels;
${output}
void main() {
  float r = length(vPos);
  if (r > 1.0) discard;
  float fade = (1.0 - r) * (1.0 - r);
  float light = vLook.x;
  float kind = vLook.z;
  if (kind > 1.5) {
    gl_FragColor = vec4(show(tint) * fade * fade * light, 0.0);
    return;
  }
  float d = r * 8.0;
  if (kind < 0.5) {
    // A mote is only a point of warm light.
    float m = exp(-d * d * 0.9) + 0.12 * exp(-d * 0.7) * fade;
    gl_FragColor = vec4(show(mix(tint, hot, 0.5 * exp(-d * d * 2.0))) * m, 0.4 * m * (1.0 - night)) * light;
    return;
  }
  // The pearl: white in the middle, gold at the rim, with no edge you could put a finger on.
  // The one it offers you is amber, stands alone and has to hold back the stone by itself.
  float soft = max(clamp(1.0 / max(0.01, vPixels), 0.06, 0.9), mix(0.41, 0.22, vLook.y));
  float body = 1.0 - smoothstep(1.0 - 0.6 * soft, 1.0 + 0.4 * soft, d);
  vec3 glow = mix(tint, pearl, vLook.y);
  vec3 colour = mix(glow, hot, exp(-d * d * mix(0.37, 3.8, vLook.y)));
  float halo = min(1.0, (0.75 * exp(-d * 0.7) + 0.3 * exp(-d * 0.3)) * fade * mix(0.85, 1.0, night));
  float hide = body * mix(1.0, 0.93, night) + (1.0 - body) * halo * (1.0 - night);
  glow = mix(glow, hot, exp(-d * 0.55) * (1.0 - vLook.y));
  gl_FragColor = vec4(show(colour) * body + show(glow) * halo * (1.0 - body), hide) * light;
}`;

/** The same rounds of glow, laid on the floor: what is high goes back, what is low comes forward. */
const floorVertex = /* glsl */ `
precision highp float;
uniform highp sampler2D path;
uniform float size;
varying vec2 vPos;
varying float vLight;
void main() {
  int i = ${GLOW_INDEX};
  vec4 here = texelFetch(path, ivec2(i, 0), 0);
  vec2 c = vec2(here.x, here.z * 0.6 + 0.04 - here.y * 0.72);
  vLight = texelFetch(path, ivec2(i, ${ROWS}), 0).z * smoothstep(-0.6, -0.36, here.y) * (1.0 - smoothstep(0.6, 1.3, length(c)));
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(c.x + position.x * size, 0.0, c.y + position.y * size, 1.0);
}`;

const poolVertex = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy * 1.25;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const poolFragment = /* glsl */ `
uniform vec3 tint;
uniform float level;
uniform float shade;
varying vec2 vPos;
${output}
void main() {
  float r = min(1.0, length(vPos));
  float fade = (1.0 - r) * (1.0 - r);
  gl_FragColor = vec4(show(tint) * fade * fade * level, fade * shade);
}`;

function ribbon(rows: number, value: (row: number) => number): BufferGeometry {
  const points = new Float32Array(3 * N * rows);
  const index = new Uint16Array(6 * (N - 1) * (rows - 1));
  let k = 0;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < rows; j++) {
      const a = i * rows + j;
      points.set([i, value(j), 0], 3 * a);
      if (i < N - 1 && j < rows - 1) {
        index.set([a, a + 1, a + rows, a + 1, a + rows + 1, a + rows], k);
        k += 6;
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(points, 3));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

/** Trim the transparent corners of the overlapping lights. The eight
 * edges touch the unit circle, so there is no cut in the falloff. */
function discs(count: number): BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < count; i++) {
    const radius = 1 / Math.cos(Math.PI / 8);
    for (let j = 0; j < 8; j++) {
      const angle = TAU * (j + 0.5) / 8;
      points.push(radius * Math.cos(angle), radius * Math.sin(angle), i);
      if (j > 1) index.push(8 * i, 8 * i + j - 1, 8 * i + j);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  g.setIndex(index);
  return g;
}

// ── The character ─────────────────────────────────────────────────────────────────────────

export function aureole(): Candidate {
  const root = new Group();
  root.name = 'Aureole';

  const data = new Float32Array(4 * N * (ROWS + 3));
  const path = new DataTexture(data, N, ROWS + 3, RGBAFormat, FloatType);
  path.minFilter = path.magFilter = NearestFilter;
  path.generateMipmaps = false;
  const LIT = 4 * N * ROWS;
  const SPARK = LIT + 4 * N;
  const LOOK = SPARK + 4 * N;

  const gold = new Color(TONE.light);
  const mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);
  const tint = gold.clone();
  const deep = new Color();
  const warm = new Color();
  const pearl = new Color();
  const shared = {
    path: { value: path },
    screen: { value: [720, 1] },
    tint: { value: tint },
    hot: { value: new Color(TONE.lightHot) },
    night: { value: 0 },
    time: { value: 0 },
  };
  const make = (name: string, geometry: BufferGeometry, vertexShader: string, fragmentShader: string, uniforms: object) => {
    const material = new ShaderMaterial({
      name,
      vertexShader,
      fragmentShader,
      uniforms: { ...shared, ...uniforms },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = root.children.length;
    root.add(mesh);
    return { mesh, uniforms: material.uniforms };
  };
  const rounds = discs(GLOWS);
  const four = ribbon(4, (j) => [-2, -1, 1, 2][j]);
  const pool = make('Aureole pool', new PlaneGeometry(1.6, 1.6), poolVertex, poolFragment, { level: { value: 0 }, shade: { value: 0 } });
  pool.mesh.rotation.x = -Math.PI / 2;
  pool.mesh.position.y = 0.012;
  const floor = make('Aureole on the floor', rounds, floorVertex, glowFragment, {
    size: { value: 0.085 }, deep: { value: warm }, level: { value: 0 }, cover: { value: 0 },
  });
  floor.mesh.position.y = 0.014;
  const glow = make('Aureole glow', rounds, glowVertex, glowFragment, {
    size: { value: 0.116 }, deep: { value: deep }, level: { value: 0 }, cover: { value: 1 },
  });
  const silk = make('Aureole silk', ribbon(ROWS, (j) => j), silkVertex, silkFragment, { fade: { value: 2 }, gap: { value: 0.01 } });
  const line = make('Aureole line', four, strip, lineFragment, {
    width: { value: 0.0115 }, reach: { value: 4.8 }, deep: { value: deep },
  });
  const sparks = make('Aureole pearl', discs(SPARKS), sparkVertex, sparkFragment, { pearl: { value: pearl } });
  for (const part of [glow, silk, line, sparks]) part.mesh.position.y = HEART;

  // The least width is in pixels, so each pass has to know how tall its picture is.
  const viewport = new Vector4();
  const measure = (renderer: WebGLRenderer) => {
    renderer.getCurrentViewport(viewport);
    shared.screen.value[0] = viewport.w || 720;
    const target = renderer.getRenderTarget();
    // The optional film pass marks its full-size screen target as XR.
    const screenPass = !target || ('isXRRenderTarget' in target && target.isXRRenderTarget);
    shared.screen.value[1] = screenPass ? renderer.getPixelRatio() : 1;
  };
  for (const part of [glow, silk, line, sparks])
    part.mesh.onBeforeRender = (renderer) => {
      measure(renderer);
      (part.mesh.material as ShaderMaterial).uniformsNeedUpdate = true;
    };

  // Capture the actual pose on interruption, including any unfinished stroke.
  const source = new Float32Array(3 * N);
  const before = new Float32Array(3 * N);
  let redraw = false;
  let anchor = 0;
  const lines = Array.from({ length: ROWS }, () => new Float32Array(3 * N));

  // The path it has taken, newest first, in its own frame.
  const NODES = 48;
  const trail = new Float32Array(3 * NODES);
  let trailAge = 0;

  const motes = Array.from({ length: MOTES }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 1, size: 0 }));
  let nextMote = 0;
  let owed = 0;
  let born = 0;

  const yaw = new Spring(0, 130, 15);
  const pitch = new Spring(0, 130, 15);
  const roll = new Spring(0, 110, 12);
  const squash = new Spring(0, 210, 13);
  const push = new Spring(0, 130, 11);
  const stream = new Spring(0, 95, 12);
  const flare = new Follow(0, 0.14);
  const knownYaw = new Follow(0, 0.22);
  const knownPitch = new Follow(0, 0.22);
  let startled = false;
  const keen = new Follow(0, 0.1);
  const aimed = new Spring(0, 94, 14);
  const voices = [0, 1, 2, 3].map((i) => new Follow(0, i ? 0.045 : 0.02));
  const bead = { x: 0, y: 0, z: 0, u: 0.5, size: 1 };
  const offered = new Spring(0, 150, 13);
  const beadSize = new Spring(1, 180, 13);

  // The ring and bowl share a winding. Other open strokes run from left
  // to right. A change of winding needs the pearl to take the line up.
  const simple = (m: Mood) => m === 'listening' || m === 'speaking' || m === 'unbound';
  let mood: Mood = 'idle';
  let since = 9;
  let travelX = 0, travelY = 0, travelZ = 0;
  let lastBeat = 0;
  let lastPresence = 0;
  let struck = 0;

  /** A burst of motes from the pearl. */
  const shed = (count: number, strength: number, lift = 0.15) => {
    for (let n = 0; n < count; n++) {
      const m = motes[nextMote];
      nextMote = (nextMote + 1) % MOTES;
      const k = ++born;
      const a = hash(k) * TAU;
      const h = hash(k + 0.37) * 2 - 1;
      const s = strength * (0.35 + 0.65 * hash(k + 0.71));
      const c = Math.sqrt(1 - h * h);
      const loose = 0.045 * hash(k + 0.91);
      m.x = bead.x + loose * c * Math.cos(a);
      m.y = bead.y + loose * h;
      m.z = bead.z;
      m.vx = s * c * Math.cos(a);
      m.vy = s * (h + lift);
      m.vz = s * c * Math.sin(a);
      m.age = 0;
      m.life = 0.6 + 0.9 * hash(k + 0.13);
      m.size = 0.0026 + 0.0034 * hash(k + 0.53);
    }
  };

  /** Where the pearl belongs on the line in each mood. */
  function pearlPlace(): number {
    switch (mood) {
      case 'idle':
        return ringPlace(aimed.value);
      case 'listening':
        return 0.5;
      case 'thinking':
        return now.still ? 0.9 : 0.5 + 0.47 * Math.cos((since - WIND) * 1.92);
      case 'speaking':
        return 0.5 + 0.42 * Math.sin(now.still ? 0.6 : now.t * 1.5);
      case 'approved':
      case 'needs-you':
        return 1;
      default:
        return 0.5;
    }
  }

  function update(frame: Frame): void {
    const { weight: w, night, reduced, presence } = frame;
    const dt = reduced ? 0 : frame.dt;
    const snap = dt <= 0;
    now.still = reduced;
    now.t = reduced ? 1.9 : frame.time;

    // ── What has changed ──
    let changed = false;
    if (frame.mood !== mood) {
      changed = !snap;
      const opening = (mood === 'idle' && frame.mood === 'listening') || (mood === 'listening' && frame.mood === 'idle');
      redraw = since < 0.56 || !(opening || (simple(mood) && simple(frame.mood)));
      source.set(before);
      anchor = bead.u;
      mood = frame.mood;
      since = 0;
      struck = 0;
      if (changed) {
        squash.velocity -= mood === 'unbound' ? 0.8 : 2.6;
        push.velocity += mood === 'needs-you' ? 1.9 : mood === 'listening' ? 1.1 : 0.3;
        flare.value = 1;
      }
    } else since += dt;
    if (snap) {
      since = 9;
      redraw = false;
      struck = 2;
    }
    if (!snap && frame.beat > lastBeat && lastBeat < 0.02 && since > 0.2) {
      squash.velocity -= 2.6;
      flare.value = 1;
    }
    lastBeat = frame.beat;
    if (!snap && presence >= 0.985 && lastPresence < 0.985) {
      squash.velocity += 2.2;
      flare.value = 1;
      shed(6, 0.24);
    }
    const writing = snap ? 0 : Math.abs(presence - lastPresence) / dt;
    lastPresence = presence;

    now.voice[0] = voices[0].to(reduced ? 0.62 * w.speaking : frame.voice, dt);
    for (let i = 1; i < 4; i++) now.voice[i] = voices[i].to(now.voice[i - 1], dt);
    if (reduced) for (let i = 1; i < 4; i++) now.voice[i] = now.voice[0] * (1 - 0.16 * i);

    // It turns the ball a third, looks, turns it again.
    const pace = now.t / 1.15;
    now.turn = (Math.floor(pace) + smooth(0.1, 0.72, pace - Math.floor(pace))) * (TAU / 3) + now.t * 0.15;

    // The tick: down, a beat at the corner, then up and a little past the end.
    if (mood === 'approved') {
      const s = since;
      const down = smooth(GATHER, 0.31, s) * TICK_CORNER;
      const k = clamp((s - 0.33) / 0.42);
      const up = 1 - Math.pow(1 - k, 3) + 0.22 * Math.sin(k * Math.PI) * k;
      now.written = s < 0.33 ? down : mix(TICK_CORNER, 1, up);
      if (struck === 0 && s >= 0.3 && !snap) {
        struck = 1;
        squash.velocity -= 1.5;
        shed(7, 0.35);
      } else if (struck === 1 && s >= 0.58 && !snap) {
        struck = 2;
        flare.value = 1;
        squash.velocity += 1.4;
        shed(20, 0.8, 0.35);
      }
    } else now.written = 1;

    // ── The figure ──
    // Trim along the old curve towards the pearl. Transport the shortened
    // piece as a whole, so even a tightly wound loop keeps its tangents.
    // The pen leaves that same point on the first stroke of the new figure.
    const draw = FIGURES[mood];
    const gathering = redraw && since < GATHER;
    const gather = smooth(0, GATHER, since);
    const carry = smooth(0.046, GATHER, since);
    const blend = smooth(0, 0.38, since);
    const end = mood === 'thinking' ? WIND : mood === 'approved' ? 0.75 : mood === 'speaking' ? 0.6 : 0.54;
    const written = redraw && mood !== 'approved' ? write(since, end) : 1;
    let carryX = 0, carryY = 0, carryZ = 0;
    if (gathering) {
      sample(source, anchor);
      const x = at[0], y = at[1], z = at[2];
      draw(0);
      carryX = carry * (at[0] - x);
      carryY = carry * (at[1] - y);
      carryZ = carry * (at[2] - z);
    }
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const p = 3 * i;
      if (gathering) {
        sample(source, mix(u, anchor, gather));
        before[p] = at[0] + carryX;
        before[p + 1] = at[1] + carryY;
        before[p + 2] = at[2] + carryZ;
      } else {
        draw(u * written);
        for (let j = 0; j < 3; j++) {
          before[p + j] = redraw || blend === 1 ? at[j] : mix(source[p + j], at[j], blend);
        }
      }
    }

    // ── Attention ──
    const awake = 1 - 0.9 * w.unbound;
    const lookYaw = frame.look.yaw * awake;
    const lookPitch = frame.look.pitch * awake;
    // A sign has to stay readable, so it turns less than a ring does.
    const free = 1 - 0.55 * (w['needs-you'] + w.approved) - 0.35 * w.speaking;
    const interest = keen.to(smooth(0.06, 0.4, Math.hypot(lookYaw, lookPitch)) * (1 - w['needs-you'] - w.approved), dt);
    // Look, linger, come back. Leave long rests between the two small glances
    // and the occasional full turn. Absolute turns let the spring cross the seam.
    const cycle = now.t % 13.7;
    const glance = reduced ? 0 : 0.07 * (smooth(2.1, 2.42, cycle) - smooth(2.93, 3.65, cycle))
      - 0.046 * (smooth(5.91, 6.2, cycle) - smooth(6.65, 7.2, cycle));
    const lap = reduced ? 0 : smooth(9.2, 10.72, cycle);
    const target = interest > 0.025 && Math.hypot(lookYaw, lookPitch) > 0.035
      ? Math.atan2(-lookYaw, -lookPitch) / TAU
      : 0.642 + (reduced ? 0 : 0.035 * Math.sin(now.t * 0.92));
    const want = target + glance + lap;
    aimed.to(want + Math.round(aimed.value - want), dt);

    // It starts a little when its attention moves to something new, and again when it comes back to you.
    const fresh = Math.hypot(lookYaw - knownYaw.to(lookYaw, dt), lookPitch - knownPitch.to(lookPitch, dt));
    if (fresh > 0.13 && !startled && !snap) {
      startled = true;
      squash.velocity -= 1.45;
      push.velocity += 0.48;
      flare.value = Math.max(flare.value, 0.7);
    } else if (fresh < 0.04) startled = false;

    const breath = reduced ? 0 : Math.sin(1.5 * now.t);
    const size = 1 + squash.to(0, dt);
    const forward = push.to(0.05 * w.listening + 0.09 * w['needs-you'], dt);
    const ry = yaw.to(lookYaw * 0.62 * free, dt);
    const rx = pitch.to(lookPitch * 0.76 * free - 0.1 * w.listening + 0.06 * w['needs-you'], dt);
    const rz = roll.to(reduced ? 0 : clamp(-0.12 * frame.travel.x, -0.3, 0.3) * awake, dt);
    const lift = awake * (0.014 + 0.01 * w.idle) * breath + (reduced ? 0 : 0.012 * Math.sin(0.7 * now.t));
    const px = 0.08 * ry;
    const py = lift - 0.08 * rx;
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);
    const gx = Math.sin(ry), gy = -Math.sin(rx);
    const pointing = interest * w.idle;
    const gl = Math.max(1e-3, Math.hypot(gx, gy));

    // ── Travel: the path behind it ──
    const vx = frame.travel.x, vy = frame.travel.y, vz = frame.travel.z;
    if (snap) {
      trailAge = 0;
      trail.fill(0);
      travelX = travelY = travelZ = 0;
    } else {
      const k = 1 - Math.pow(0.5, dt / 0.05);
      travelX += (vx - travelX) * k;
      travelY += (vy - travelY) * k;
      travelZ += (vz - travelZ) * k;
      for (let i = 0; i < NODES; i++) {
        trail[3 * i] -= vx * dt;
        trail[3 * i + 1] -= vy * dt;
        trail[3 * i + 2] -= vz * dt;
      }
      trailAge += dt;
      if (trailAge > 0.022) {
        trailAge = 0;
        trail.copyWithin(3, 0, 3 * (NODES - 1));
      }
      trail[0] = trail[1] = trail[2] = 0;
    }
    const rate = Math.hypot(travelX, travelY, travelZ);
    // The travel loop only takes over a complete stroke. Keep signs legible
    // during a summons or a decision made while scrolling.
    const streamWeight = redraw && mood === 'idle' ? smooth(end - 0.12, end, since) : 1;
    const flow = clamp(stream.to(smooth(0.5, 3.4, rate), dt)) * w.idle * smooth(0.72, 1, presence) * streamWeight;
    const longest = Math.min(1.3, 0.25 + 0.2 * rate);
    const rush = smooth(5, 11, rate);
    const hold = 0.34 * flow;
    // Unwind the crown behind the direction of motion. Reparameterise
    // the loop as the tail grows, so its two poses never cancel each other.
    const sweep = clamp(travelX / Math.max(0.8, rate), -1, 1);
    const seam = flow * (0.25 + 0.25 * sweep);
    const co = Math.cos(TAU * seam), si = Math.sin(TAU * seam);

    // ── Arrival: the head comes up from the floor and writes; the tail follows it in ──
    const arrive = reduced ? 1 : clamp(presence);
    const head = 1 - 2 * Math.pow(1 - arrive, 1.8);
    // The ring curls in from the right. For strokes that start on the left,
    // lift the tail before writing across it, especially on the bowl and tick.
    const loop = w.idle;
    const tail = -1 + smooth(mix(0.1, 0.3, loop), mix(0.51, 1, loop), arrive);
    const handle = mix(0.135, 0.5, loop);
    const e0x = before[0], e0y = before[1], e0z = before[2];
    let tx = before[6] - e0x, ty = before[7] - e0y, tz = before[8] - e0z;
    const tl = Math.max(1e-5, Math.hypot(tx, ty, tz));
    tx /= tl; ty /= tl; tz /= tl;

    const row = lines[0];
    let node = 0;
    let gone = 0;
    for (let i = N - 1; i >= 0; i--) {
      const u = i / (N - 1);
      let x: number, y: number, z: number;
      const loopU = Math.max(0, u - hold) / (1 - hold);
      const s = arrive >= 1 ? loopU : mix(tail, head, loopU);
      if (s >= 0) {
        sample(before, s);
        x = at[0]; y = at[1]; z = at[2];
      } else {
        // A long curl from the floor to the start of the figure.
        const k = -s;
        const j = 1 - k;
        const a = j * j * j, b = 3 * j * j * k, c = 3 * j * k * k, d = k * k * k;
        x = a * e0x + b * (e0x - tx * handle) + c * mix(-0.52, 0.34, loop);
        y = a * e0y + b * (e0y - ty * handle) + c * -0.75 + d * (0.03 - HEART);
        z = a * e0z + b * (e0z - tz * handle) + c * 0.12 + d * 0.05;
      }

      // A smooth swell on the attended side. It follows the turn of the plane.
      if (pointing > 0.001 && s > -0.25) {
        const facing = clamp((x * gx + y * gy) / (0.265 * gl));
        const reach = 1 + 0.135 * pointing * facing ** 4 * smooth(-0.25, 0, s);
        x *= reach;
        y *= reach;
      }

      // Turn, swell and settle.
      x *= size; y *= size; z *= size;
      let a = x * cz - y * sz, b = x * sz + y * cz;
      x = a; y = b;
      a = x * cy + z * sy; b = -x * sy + z * cy;
      x = a; z = b;
      a = y * cx - z * sx; b = y * sx + z * cx;
      y = a; z = b;
      x += px; y += py; z += forward;

      // Run out along the path. At a walk the head keeps its ring and only the tail streams.
      // In a rush the ring draws out too.
      if (flow !== 0) {
        const loose = Math.max(0, 1 - u / hold);
        const want = longest * (Math.pow(loose, 1.25) * (1 - 0.5 * rush) + (0.08 + 0.42 * rush) * (1 - u));
        while (node < NODES - 2) {
          const step = Math.hypot(
            trail[3 * node + 3] - trail[3 * node],
            trail[3 * node + 4] - trail[3 * node + 1],
            trail[3 * node + 5] - trail[3 * node + 2],
          );
          if (gone + step >= want) break;
          gone += step;
          node++;
        }
        const step = Math.hypot(
          trail[3 * node + 3] - trail[3 * node],
          trail[3 * node + 4] - trail[3 * node + 1],
          trail[3 * node + 5] - trail[3 * node + 2],
        );
        const k = step > 1e-7 ? clamp((want - gone) / step) : 0;
        const r = mix(0.215, 0.135, rush);
        const turn = ringAngle(loopU) + TAU * seam;
        const hx = mix(trail[3 * node], trail[3 * node + 3], k) - r * Math.sin(turn);
        const hy = mix(trail[3 * node + 1], trail[3 * node + 4], k) + r * Math.cos(turn) - 0.18 * loose * loose;
        const hz = mix(trail[3 * node + 2], trail[3 * node + 5], k) + r * 0.24 * Math.sin(turn);
        const rotated = x * co - y * si;
        y = x * si + y * co;
        x = mix(rotated, hx, flow);
        y += (hy - y) * flow;
        z += (hz - z) * flow;
      }
      row[3 * i] = x;
      row[3 * i + 1] = y;
      row[3 * i + 2] = z;
    }

    // ── The pearl ──
    // Keep the pen at the writing tip. Once released it follows the line at
    // a bounded rate. A long thread would otherwise whip past in a few frames.
    const writingTip = redraw && since < end;
    const goal = gathering ? anchor : writingTip ? 1 : pearlPlace();
    let place = mix(goal, 1, Math.max(flow, 1 - smooth(0.89, 1, arrive)));
    if (!snap && !writingTip && arrive >= 0.89) {
      const ring = mood === 'idle' && blend === 1 && flow < 0.01;
      const limit = dt * (mood === 'thinking' ? 1 : mood === 'speaking' ? 1.28 : 1.9);
      let delta = place - bead.u;
      if (ring) delta -= Math.round(delta * RING_TURNS) / RING_TURNS;
      place = bead.u + clamp(delta, -limit, limit);
      if (ring && place < 0) place += 1 / RING_TURNS;
      if (ring && place > 1) place -= 1 / RING_TURNS;
    }
    place = clamp(place);
    sample(row, place);
    const asking = mood === 'needs-you';
    const reach = offered.to(asking && since > 0.48 ? 1 : 0, dt);
    const offer = clamp(reach, 0, 1.09) * (asking ? 1 : 1 - smooth(0, 0.14, since)) * (1 - flow) * smooth(0.9, 1, arrive);
    // Twice, then a rest: a knock, not a blink.
    const knock = (now.t * 0.62) % 1;
    const beat = reduced ? 0.4 : gauss(knock - 0.12, 0.05) + 0.75 * gauss(knock - 0.27, 0.055);
    bead.x = mix(at[0], px + POINT.x, offer);
    bead.y = mix(at[1], py + POINT.y + 0.012 * beat, offer);
    bead.z = mix(at[2], forward + POINT.z + 0.05 * beat, offer);
    bead.u = place;
    const glint = flare.to(0, dt);
    const glancing = w.idle * smooth(0.12, 0.84, Math.abs(aimed.velocity));
    const wantSize = 0.021 * (1 + 0.5 * w['needs-you'] * (1 + 0.35 * beat) + 0.5 * now.voice[0] * w.speaking
      + 0.12 * w.idle + 0.16 * glancing - 0.2 * w.approved - 0.35 * w.unbound - 0.2 * w.thinking)
      * (1 + (0.6 + 0.7 * w.approved) * glint);
    bead.size = Math.max(0.004, beadSize.to(wantSize / 0.021, dt) * 0.021);

    // ── Weight and light along the line ──
    // Away, only the middle of the filament still glows, and slowly.
    const ember = reduced ? 0.8 : 0.6 + 0.4 * Math.sin(now.t * 1.5);
    const energy = (1 - 0.47 * w.unbound - 0.16 * w.thinking * night) * (1 + 0.2 * now.voice[0] + 0.35 * glint);
    const shown = smooth(0, 0.05, presence);
    // The same light spread over a longer line is thinner, so the glow keeps its strength per metre.
    let length = 0;
    for (let i = 12; i < 3 * N; i += 12) length += Math.hypot(row[i] - row[i - 12], row[i + 1] - row[i - 11], row[i + 2] - row[i - 10]);
    const lengthwise = clamp(length / 1.7, 0, 1.3);
    const ink = smooth(0.005, 0.07, length);
    const winding = mood === 'idle' ? (redraw ? written : blend) : w.idle * (1 - (redraw ? gather : blend));
    const closed = winding * smooth(0.85, 1, arrive) * (1 - flow);
    const veil = (redraw ? 1 - smooth(0, 0.12, since) + smooth(end, end + 0.24, since)
      : 1 - 0.8 * Math.sin(Math.PI * blend)) * smooth(0.9, 1, arrive);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const p = 3 * Math.max(1, Math.min(N - 2, i));
      const dx = row[p + 3] - row[p - 3];
      const dy = row[p + 4] - row[p - 2];
      // A broad nib: the stroke is wide one way and fine the other.
      const heading = Math.atan2(dy, dx);
      const nib = 1 + 0.3 * Math.cos(2 * (heading - 0.85 - 0.12 * Math.sin(now.t * 0.5)));
      const ends = smooth(0, 0.07, u) * smooth(1, 0.94, u);
      const tailing = mix(1, 0.2 + 0.85 * smooth(0, 0.5, u), flow);
      data[4 * i + 3] = nib * mix(0.1, 1, ends) * tailing * mix(1, 0.62, w.unbound) * mix(1, 0.86, w.thinking) * mix(1, 1.18, w.approved + 0.5 * w['needs-you']);

      // A closed loop has no head or tail for the travelling highlight.
      const delta = u - bead.u;
      const around = delta - Math.round(delta * RING_TURNS) / RING_TURNS;
      const wake = Math.exp(delta * (delta < 0 ? 6 : -26));
      const wrapped = closed ? Math.exp(around * (around < 0 ? 6 : -26)) : 0;
      let lit = 0.8 - 0.12 * night + (0.9 - 0.35 * night) * mix(wake, wrapped, closed);
      if (w.listening > 0.01) lit += w.listening * 0.4 * Math.pow(0.5 + 0.5 * Math.sin(20 * Math.abs(2 * u - 1) + 6.5 * now.t), 3);
      if (w['needs-you'] > 0.01) lit += w['needs-you'] * (0.55 * gauss(u - 1.35 * ((knock + 0.75) % 1), 0.16) - 0.1);
      if (w.unbound > 0.01) lit += w.unbound * (1.9 * ember * gauss(u - 0.5, 0.17) - 0.25);
      const close = smooth(-0.01, 0.045, u) * smooth(1.01, 0.965, u);
      data[LIT + 4 * i + 3] = close * shown * ink;
      data[LIT + 4 * i] = lit * energy * mix(1, 0.4 + 0.6 * smooth(0, 0.5, u), flow);
      data[LIT + 4 * i + 2] = data[LIT + 4 * i] * shown * mix(0.2, 1, ends) * lengthwise;
      data[LIT + 4 * i + 1] = (1 - 0.78 * flow) * shown * veil * ends * (0.75 + 0.5 * glint) * mix(1, 0.15, w.unbound);
    }

    // ── Silk: a narrow twisting band at rest, a swept sheet when it moves ──
    const lag = 1 - Math.pow(0.5, dt / 0.028);
    const drift = Math.min(1, 2.6 / Math.max(0.01, rate)) * dt;
    for (let j = 1; j < ROWS; j++) {
      const q = lines[j], r = lines[j - 1];
      if (snap || veil === 0) q.set(r);
      else
        for (let i = 0; i < 3 * N; i += 3) {
          q[i] += (r[i] - q[i] + vx * drift) * lag - vx * drift;
          q[i + 1] += (r[i + 1] - q[i + 1] + vy * drift) * lag - vy * drift;
          q[i + 2] += (r[i + 2] - q[i + 2] + vz * drift) * lag - vz * drift;
        }
    }
    const settled = 1 - flow;
    let nx = 0, ny = 0, nz = 1;
    const band = 0.062 * (1 - 0.6 * w.unbound - 0.35 * w.thinking - 0.8 * w.listening - 0.7 * w.speaking);
    for (let i = 0; i < N; i++) {
      const p = 3 * Math.max(1, Math.min(N - 2, i));
      let dx = row[p + 3] - row[p - 3], dy = row[p + 4] - row[p - 2], dz = row[p + 5] - row[p - 1];
      const l = Math.max(1e-6, Math.hypot(dx, dy, dz));
      dx /= l; dy /= l; dz /= l;
      // Carry the band's edge along the line without letting it spin of its own accord.
      const dot = nx * dx + ny * dy + nz * dz;
      nx -= dot * dx; ny -= dot * dy; nz -= dot * dz;
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 1e-4) { nx /= nl; ny /= nl; nz /= nl; } else { nx = 0; ny = 0; nz = 1; }
      const twist = 0.9 + (i / (N - 1)) * TAU * 0.75 + now.t * 0.35;
      const c = Math.cos(twist), s = Math.sin(twist);
      const ox = nx * c + (dy * nz - dz * ny) * s;
      const oy = ny * c + (dz * nx - dx * nz) * s;
      const oz = nz * c + (dx * ny - dy * nx) * s;
      for (let j = 0; j < ROWS; j++) {
        const q = lines[j];
        const o = 4 * (j * N + i);
        const v = j / (ROWS - 1);
        const k = band * v;
        // Listening, the sheet gathers inward in arcs. Speaking, it carries quieter copies of the wave.
        const pull = v * (w.listening * (0.42 + 0.04 * Math.sin(9 * v + 5 * now.t))) * settled;
        const damp = 1 - 0.85 * v * w.speaking * settled;
        data[o] = q[3 * i] + ox * k + (px - q[3 * i]) * pull;
        data[o + 1] = py + (q[3 * i + 1] - py) * damp + oy * k + (py + 0.03 - q[3 * i + 1]) * pull;
        data[o + 2] = q[3 * i + 2] + oz * k;
      }
    }

    // ── Motes ──
    if (snap) for (const m of motes) m.age = 9;
    owed += dt * awake * shown * (3 + 12 * w.thinking + 8 * now.voice[0] * w.speaking + 5 * w['needs-you'] + 26 * flow + 17 * smooth(0.1, 0.6, writing));
    while (owed >= 1) {
      owed--;
      shed(1, 0.13, 0.5);
    }
    const drag = Math.pow(0.3, dt);
    for (let i = 0; i < MOTES; i++) {
      const m = motes[i];
      m.age += dt;
      m.vx *= drag; m.vz *= drag;
      m.vy = m.vy * drag + 0.035 * dt;
      m.x += (m.vx - vx) * dt;
      m.y += (m.vy - vy) * dt;
      m.z += (m.vz - vz) * dt;
      const k = m.age / m.life;
      const o = 4 * i;
      data[SPARK + o] = m.x;
      data[SPARK + o + 1] = m.y;
      data[SPARK + o + 2] = m.z;
      data[SPARK + o + 3] = k < 1 ? m.size : 0;
      data[LOOK + o] = k < 1 ? shown * smooth(0, 0.08, k) * (1 - k) * (1 - k) * 1.1 : 0;
      data[LOOK + o + 1] = 0.35;
      data[LOOK + o + 2] = 0;
      data[LOOK + o + 3] = 0.8;
    }
    const o = 4 * MOTES;
    data[SPARK + o] = 0;
    data[SPARK + o + 1] = 0;
    data[SPARK + o + 2] = -0.05;
    data[SPARK + o + 3] = 0.052;
    data[LOOK + o] = (0.012 + 0.09 * night) * energy * shown * (1 - 0.7 * flow);
    data[LOOK + o + 1] = 0;
    data[LOOK + o + 2] = 2;
    data[LOOK + o + 3] = 0;
    data[SPARK + o + 4] = bead.x;
    data[SPARK + o + 5] = bead.y;
    data[SPARK + o + 6] = bead.z;
    data[SPARK + o + 7] = bead.size;
    data[LOOK + o + 4] = Math.min(1, mix(1, 0.5, w.unbound)) * shown;
    data[LOOK + o + 5] = w['needs-you'];
    data[LOOK + o + 6] = 1;
    data[LOOK + o + 7] = 1.8 + 0.6 * w.idle + 0.55 * w['needs-you'];
    path.needsUpdate = true;

    // ── Colour and level ──
    tint.copy(gold).lerp(amber, 0.6 * w['needs-you']).lerp(mint, smooth(0.2, 0.8, w.approved));
    // The edge of a hot line is the same colour, only more so.
    deep.copy(tint).multiply(tint).multiplyScalar(0.62);
    warm.copy(deep).lerp(tint, 0.4);
    pearl.copy(amber).multiply(amber).lerp(tint, 0.06);
    shared.night.value = night;
    shared.time.value = (now.t * 1.6) % TAU;
    const spread = clamp(length / 1.9, 1, 1.35);
    glow.uniforms.size.value = 0.116 * spread;
    floor.uniforms.size.value = 0.085 * spread;
    glow.uniforms.level.value = mix(0.26, 0.126, night);
    silk.uniforms.fade.value = 2 - 1.35 * w.listening - 0.9 * w.speaking;
    silk.uniforms.gap.value = 0.0095 + 0.0105 * clamp(w.listening + w.speaking + flow);
    pool.uniforms.level.value = (0.1 + 0.24 * night) * energy * shown;
    pool.uniforms.shade.value = 0.34 * (1 - night) * shown;
    floor.uniforms.level.value = (0.098 + 0.068 * night) * (1 - 0.8 * flow);
    root.visible = presence > 0.001;
  }

  // Start in a complete figure, so the first picture is never empty.
  const weight = Object.fromEntries(MOODS.map((m) => [m, m === 'idle' ? 1 : 0])) as Record<Mood, number>;
  update({
    time: 0, dt: 0, mood: 'idle', weight, beat: 0, voice: 0, night: 0,
    look: { yaw: 0, pitch: 0 }, travel: { x: 0, y: 0, z: 0 }, presence: 1, reduced: false,
  });

  return { root, update };
}
