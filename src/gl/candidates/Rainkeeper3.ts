import {
  BackSide, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, Group, InstancedMesh, LatheGeometry, Mesh, MeshPhysicalMaterial,
  Object3D, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry,
  AdditiveBlending, Vector2, Vector3, type Material, type MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, finish, glow, glowTexture, type Candidate, type Mood } from './kit';

/*
 * Pipkin: a porcelain cloud duckling under an umbrella with its handle on top.
 *
 * The umbrella is the actor. It is one sprung sheet of cloth on eight ribs that can dome, furl,
 * twist, tip back into a halo or blow inside out, and every state is a different shape of it.
 * The figure is posed from a table (POSE); each group of joints has its own spring, so the body
 * leads, the hands follow and the hat arrives last.
 */

const { PI, sin, cos, max, min, abs, tanh, exp, log, sqrt, floor } = Math;
const turn = PI * 2;
const unit = (x: number) => min(1, max(0, x));
const ease = (x: number) => unit(x) ** 2 * (3 - 2 * unit(x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
type Point = [number, number, number];
type Puff = [number, number, number, number];

// ---------------------------------------------------------------- sculpting

const ball = (x: number, y: number, z: number, n = 32) => new SphereGeometry(1, n, n / 2).scale(x, y, z);
const spun = (points: number[][], n = 48) => new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), n);
const cord = (points: Point[], r: number, closed = false, steps = 48, sides = 8) =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), closed), steps, r, sides, closed);

function group(parent: Group) {
  const g = new Group();
  parent.add(g);
  return g;
}
function add(parent: Group, material: Material, ...pieces: BufferGeometry[]) {
  if (pieces.length > 1) for (const part of pieces) part.deleteAttribute('uv');
  const mesh = new Mesh(pieces.length === 1 ? pieces[0] : mergeGeometries(pieces), material);
  parent.add(mesh);
  return mesh;
}

/** A stack of closed contours, bottom to top. `shade` returns the darkening in a crease, 0 to 1. */
function loft(n: number, rows: number, point: (a: number, t: number) => Point, shade?: () => number) {
  const vertices: number[] = [], faces: number[] = [], colours: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < n; i++) {
      vertices.push(...point((turn * i) / n, j / rows));
      if (shade) {
        const d = shade();
        colours.push(1 - 0.36 * d, 1 - 0.46 * d, 1 - 0.53 * d);
      }
      if (j === 0) continue;
      const k = n * j + i, l = n * j + ((i + 1) % n);
      faces.push(k, k - n, l, l, k - n, l - n);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  if (shade) geo.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  // Where a contour closes to a point, its copies should share one normal.
  const p = geo.getAttribute('position'), m = geo.getAttribute('normal');
  for (const row of [0, rows]) {
    const o = row * n, half = o + (n >> 1);
    if (abs(p.getX(o) - p.getX(half)) + abs(p.getZ(o) - p.getZ(half)) > 1e-4) continue;
    const mean = new Vector3();
    for (let i = 0; i < n; i++) mean.add(new Vector3().fromBufferAttribute(m, o + i));
    mean.normalize();
    for (let i = 0; i < n; i++) m.setXYZ(o + i, mean.x, mean.y, mean.z);
  }
  return geo;
}

/**
 * Cumulus. A ray from the middle meets an ellipsoid and a set of puffs; the surface is a soft
 * maximum of where they end, so lobes swell and meet in real creases. Glaze pools in the creases.
 */
function cloud(core: Point, puffs: Puff[], n = 128, rows = 72, k = 62, trim?: (p: Point) => Point) {
  let crease = 0;
  return loft(n, rows, (a, t) => {
    const [p, c] = billow(core, puffs, k, a, (t - 0.5) * PI);
    crease = c;
    return trim ? trim(p) : p;
  }, () => crease);
}
/** Where the cloud's surface is in one direction, and how deep in a crease. */
function billow(core: Point, puffs: Puff[], k: number, a: number, b: number): [Point, number] {
  const x = cos(b) * sin(a), y = sin(b), z = cos(b) * cos(a);
  const base = 1 / sqrt((x / core[0]) ** 2 + (y / core[1]) ** 2 + (z / core[2]) ** 2);
  let sum = 1, most = 1;
  for (const [px, py, pz, r] of puffs) {
    const along = x * px + y * py + z * pz;
    const inside = along * along - px * px - py * py - pz * pz + r * r;
    if (inside <= 0) continue;
    const e = exp(k * (along + sqrt(inside) - base));
    sum += e;
    most = max(most, e);
  }
  const r = base + log(sum) / k;
  return [[r * x, r * y, r * z], ease((1 - most / sum) * 1.7) * 0.85];
}

function along(rows: number[][], t: number): number[] {
  const x = unit(t) * (rows.length - 1), i = min(rows.length - 2, floor(x)), f = x - i;
  const at = (j: number) => rows[max(0, min(rows.length - 1, j))];
  return rows[0].map((_, c) => {
    const p = at(i - 1)[c], q = at(i)[c], r = at(i + 1)[c], s = at(i + 2)[c];
    return q + 0.5 * f * (r - p + f * (2 * p - 5 * q + 4 * r - s + f * (3 * (q - r) + s - p)));
  });
}

// The visor: a soft heart of dark glass, bowed around the head.
function mask(a: number, t: number): Point {
  const x = 0.268 * t * sin(a);
  const y = 0.166 * t * cos(a) - 0.004 - (0.036 * max(0, cos(a)) ** 12 - 0.02 * max(0, -cos(a)) ** 8) * t * t;
  return [x, y, 0.286 - 1.5 * x * x - 2.1 * y * y];
}
/** Where the hood meets the visor it rolls back under the brass, all the way round. */
function hem([x, y, z]: Point): Point {
  if (z < 0) return [x, y, z];
  const out = sqrt((x / 0.268) ** 2 + ((y + 0.004) / 0.168) ** 2);
  const over = z - (0.27 - 1.5 * x * x - 2.1 * y * y + 0.11 * ease((out - 1.03) / 0.3));
  return [x, y, z - (over > -0.012 ? (over + 0.012) ** 2 / (over + 0.024) : 0)];
}
function rim(point: (a: number, t: number) => Point, t: number, width: number) {
  return cord(Array.from({ length: 120 }, (_, i) => point((i * turn) / 120, t)), width, true, 168);
}

// Height, half width, centre and half length of a wellington, sole to cuff.
const LAST = [
  [-0.08, 0.074, 0.042, 0.122], [-0.066, 0.086, 0.047, 0.138], [-0.044, 0.091, 0.05, 0.143],
  [-0.02, 0.087, 0.045, 0.134], [0.001, 0.077, 0.03, 0.111], [0.018, 0.069, 0.012, 0.087],
  [0.034, 0.066, 0.003, 0.074], [0.05, 0.068, 0, 0.071], [0.068, 0.074, 0, 0.076],
];
function boot(a: number, t: number, grow = 0): Point {
  const [y, w, z, l] = along(LAST, t);
  const front = max(0, cos(a));
  // A fat round toe, a narrow waist, and two creases where the ankle bends.
  const wide = w * (1 + 0.13 * front - 0.09 * exp(-(((a > PI ? turn - a : a) - 1.75) ** 2) * 5) * (1 - t)) + grow;
  const fold = 0.0042 * sin((y - 0.002) * 260) * exp(-((y - 0.012) ** 2) * 1900) * (0.35 + front);
  return [wide * sin(a), y, z + (l + grow + fold) * cos(a)];
}

// ---------------------------------------------------------------- moving surfaces

/** A sheet of rows × columns whose points are rewritten every frame. */
function sheet(rows: number, cols: number, closed: boolean, flip = false) {
  const geo = new BufferGeometry(), faces: number[] = [], uv: number[] = [];
  const wide = closed ? cols : cols + 1;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < wide; i++) {
      uv.push(i / cols, j / rows);
      if (j === 0 || (!closed && i === cols)) continue;
      const k = wide * j + i, l = wide * j + ((i + 1) % wide);
      if (flip) faces.push(k, l, k - wide, l, l - wide, k - wide);
      else faces.push(k, k - wide, l, l, k - wide, l - wide);
    }
  }
  const count = wide * (rows + 1);
  const position = new Float32BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage) as Float32BufferAttribute;
  const normal = new Float32BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage) as Float32BufferAttribute;
  geo.setAttribute('position', position);
  geo.setAttribute('normal', normal);
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(faces);
  return { geo, wide, p: position.array as Float32Array, n: normal.array as Float32Array, done() { position.needsUpdate = normal.needsUpdate = true; } };
}

const T = new Vector3(), N = new Vector3(), B = new Vector3(), C = new Vector3(), D = new Vector3();

/** A rubber hose: arms, legs and scarf tails. `size` gives half width and half thickness along it. */
class Hose {
  private readonly sheet;
  readonly mesh: Mesh;
  constructor(parent: Group, material: Material, private readonly rows: number, private readonly cols: number,
    private readonly size: (t: number) => [number, number]) {
    this.sheet = sheet(rows, cols, true);
    this.mesh = new Mesh(this.sheet.geo, material);
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  /** Sweep along a curve. `across` is the direction the width should keep to. */
  sweep(curve: (t: number, out: Vector3) => void, across: Vector3) {
    const { p, n } = this.sheet;
    let k = 0;
    for (let j = 0; j <= this.rows; j++) {
      const t = j / this.rows;
      curve(max(0, t - 0.02), C);
      curve(min(1, t + 0.02), T);
      T.sub(C).normalize();
      curve(t, C);
      B.copy(across).addScaledVector(T, -across.dot(T)).normalize();
      N.crossVectors(B, T);
      const [w, h] = this.size(t);
      for (let i = 0; i < this.cols; i++) {
        const a = (turn * i) / this.cols, x = sin(a), z = cos(a);
        D.copy(B).multiplyScalar(x * h).addScaledVector(N, z * w).normalize();
        p[k] = C.x + B.x * x * w + N.x * z * h; n[k++] = D.x;
        p[k] = C.y + B.y * x * w + N.y * z * h; n[k++] = D.y;
        p[k] = C.z + B.z * x * w + N.z * z * h; n[k++] = D.z;
      }
    }
    this.sheet.done();
  }
}

const RIBS = 8, GORE = 16, COLS = RIBS * GORE, ROWS = 22;

/** The umbrella. Ribs are sprung arcs of fixed length; the cloth is stretched between them. */
class Canopy {
  readonly cloth = sheet(ROWS, COLS, false, true);
  readonly ribs = Array.from({ length: RIBS }, () => sheet(ROWS, 6, true));
  readonly piping = sheet(COLS, 8, true);
  /** Rib ends and the middle of each rib, where the stretchers meet it. */
  readonly tips = Array.from({ length: RIBS }, () => new Vector3());
  readonly mids = Array.from({ length: RIBS }, () => new Vector3());
  private readonly r = new Float32Array(ROWS + 1);
  private readonly h = new Float32Array(ROWS + 1);
  private readonly q = new Float32Array(ROWS + 1);

  /** Angles below the horizontal at the crown and at the tips, rib length, twist and wind. */
  shape(from: number, to: number, length: number, twist: number, billow: number, time: number, flutter: number) {
    const { p, n, wide } = this.cloth, { r, h, q } = this;
    for (let j = 1; j <= ROWS; j++) {
      const s = (j - 0.5) / ROWS;
      q[j] = from + (to - from) * (j / ROWS) ** 1.25;
      const angle = from + (to - from) * s ** 1.25;
      r[j] = r[j - 1] + (cos(angle) * length) / ROWS;
      h[j] = h[j - 1] - (sin(angle) * length) / ROWS;
    }
    q[0] = from;
    // Cloth that isn't stretched has to go somewhere: it pleats.
    const slack = unit(1 - r[ROWS] / (length * 0.72));
    for (let j = 0; j <= ROWS; j++) {
      const s = j / ROWS, down = sin(q[j]), out = cos(q[j]);
      for (let i = 0; i <= COLS; i++) {
        const u = ((i % GORE) / GORE) * 2 - 1, f = 1 - u * u;
        const wave = flutter * sin(time * 7 + i * 0.41 + s * 3) * s * s * f;
        const cut = 0.085 * length * f * s ** 5;
        // Taut cloth sits just inside the ribs, with stress lines running to each tip.
        const strain = 0.0045 * sin(abs(u) * 17) * abs(u) ** 2 * s ** 4;
        const swell = (billow * sin(PI * min(1, s * 0.86)) - 0.026 * s * (1.35 - 0.6 * s)) * f + strain + wave;
        const radius = r[j] - out * cut + down * swell + (f - 0.25) * slack * 0.105 * s;
        const y = h[j] + down * cut + out * swell;
        const a = (turn * i) / COLS + twist * s ** 1.4, k = 3 * (wide * j + i);
        p[k] = radius * sin(a); p[k + 1] = y; p[k + 2] = radius * cos(a);
      }
    }
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= COLS; i++) {
        const k = 3 * (wide * j + i);
        const l = 3 * (wide * j + (i === 0 ? COLS - 1 : i - 1)), m = 3 * (wide * j + (i === COLS ? 1 : i + 1));
        const e = 3 * (wide * max(0, j - 1) + i), g = 3 * (wide * min(ROWS, j + 1) + i);
        const ax = p[m] - p[l], ay = p[m + 1] - p[l + 1], az = p[m + 2] - p[l + 2];
        const bx = p[g] - p[e], by = p[g + 1] - p[e + 1], bz = p[g + 2] - p[e + 2];
        let x = by * az - bz * ay, y = bz * ax - bx * az, z = bx * ay - by * ax;
        const d = sqrt(x * x + y * y + z * z);
        if (j === 0 || d < 1e-9) { x = 0; y = 1; z = 0; } else { x /= d; y /= d; z /= d; }
        n[k] = x; n[k + 1] = y; n[k + 2] = z;
      }
    }
    this.cloth.done();
    for (let c = 0; c < RIBS; c++) {
      const { p: tp, n: tn } = this.ribs[c];
      for (let j = 0; j <= ROWS; j++) {
        const at = 3 * (wide * j + c * GORE), up = 3 * (wide * max(0, j - 1) + c * GORE), dn = 3 * (wide * min(ROWS, j + 1) + c * GORE);
        T.set(p[dn] - p[up], p[dn + 1] - p[up + 1], p[dn + 2] - p[up + 2]).normalize();
        this.ring(tp, tn, j, 6, p, n, at, 0.0062 - 0.002 * (j / ROWS), 0.002);
      }
      this.ribs[c].done();
      this.tips[c].fromArray(p, 3 * (wide * ROWS + c * GORE));
      this.mids[c].fromArray(p, 3 * (wide * 12 + c * GORE));
    }
    const edge = 3 * wide * ROWS;
    for (let i = 0; i <= COLS; i++) {
      const at = edge + 3 * i, a = edge + 3 * (i === 0 ? COLS - 1 : i - 1), b = edge + 3 * (i === COLS ? 1 : i + 1);
      T.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]).normalize();
      this.ring(this.piping.p, this.piping.n, i, 8, p, n, at, 0.0095, 0);
    }
    this.piping.done();
  }

  private ring(tp: Float32Array, tn: Float32Array, row: number, sides: number, p: Float32Array, n: Float32Array, at: number, r: number, lift: number) {
    N.fromArray(n, at).addScaledVector(T, -N.dot(T)).normalize();
    B.crossVectors(N, T);
    let k = 3 * sides * row;
    for (let i = 0; i < sides; i++) {
      const a = (turn * i) / sides, x = sin(a), y = cos(a);
      for (let c = 0; c < 3; c++) {
        const d = B.getComponent(c) * x + N.getComponent(c) * y;
        tn[k] = d;
        tp[k++] = p[at + c] + d * r + N.getComponent(c) * lift;
      }
    }
  }
}

// ---------------------------------------------------------------- paint

/** The shower gives off its own light. Everything on the figure takes it from below. */
const light = () => ({ night: { value: 0 }, pool: { value: new Color(TONE.light) }, lit: { value: 0 } });

/**
 * Glaze: a warm core, a cool edge that holds it against sunlit stone and night sky, and the
 * glow of the rain on every surface that looks down. `paint` can recolour by the sheet's own
 * coordinates (`q`), before lighting.
 */
function dress<M extends MeshStandardMaterial>(m: M, shared: ReturnType<typeof light>, name: string, paint = '', after = ''): M {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    if (paint) {
      shader.vertexShader = 'varying vec2 q;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nq = uv;');
    }
    shader.fragmentShader = (paint ? 'varying vec2 q;\n' : '') + 'uniform float night, lit; uniform vec3 pool;\n' + shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + paint)
      .replace('#include <opaque_fragment>', /* glsl */ `
        vec3 upward = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        float facing = abs(dot(normal, normalize(vViewPosition)));
        float edge = pow(1. - facing, 2.6), below = .5 - .5 * dot(normal, upward);
        outgoingLight *= .84 + .2 * smoothstep(.95, .25, below);
        float pale = dot(diffuseColor.rgb, vec3(.35, .5, .15));
        outgoingLight += edge * (vec3(.05, .085, .19) * (.12 + pale) * (1. + 2.4 * night) + diffuseColor.rgb * .24);
        outgoingLight += (diffuseColor.rgb * .82 + .06) * pool * below * below * (.1 + 1.2 * night);
        ${after}
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'pipkin-' + name;
  return m;
}

// Persimmon lacquer, deepening to the hall's felt red, with an arcade of gilt arches at the hem.
const OUTSIDE = /* glsl */ `
  float gore = q.x * 8., s = q.y, w = fwidth(s) * .75 + .0005;
  float pane = mod(floor(gore), 2.);
  vec3 deep = vec3(.15, .018, .01), red = vec3(.52, .062, .013);
  diffuseColor.rgb = mix(deep, red, smoothstep(-.12, .62, s)) * (1. - .2 * pane);
  float hem = smoothstep(.842 - w, .842 + w, s);
  diffuseColor.rgb = mix(diffuseColor.rgb, deep * .72, hem);
  vec2 cell = vec2(fract(gore * 5.) - .5, (.985 - s) * 7.1);
  float arch = max(abs(cell.x), cell.y - .42 > 0. ? length(vec2(cell.x, cell.y - .42)) : abs(cell.x));
  float aw = fwidth(cell.y) + .012;
  float line = (1. - smoothstep(.055, .055 + aw, abs(arch - .33))) * hem * step(s, .99);
  line = max(line, 1. - smoothstep(.0035, .0035 + w, abs(s - .842)));
  line = max(line, .75 * (1. - smoothstep(.0018, .0018 + w, abs(s - .815))));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .43, .13), line);
  metalnessFactor = mix(metalnessFactor, .55, line);
`;
// Inside is a small rotunda: cream coffers in stepped frames between the ribs.
const INSIDE = /* glsl */ `
  float u = fract(q.x * 8.) * 2. - 1., s = q.y;
  float row = clamp((s - .16) / .205, 0., 3.99), c = fract(row) * 2. - 1.;
  float box = max(abs(u) * 1.12, abs(c)), e = fwidth(box) + .01;
  float used = step(.16, s) * step(s, .98);
  diffuseColor.rgb = mix(vec3(.5, .33, .19), vec3(.68, .5, .31), s);
  float one = (1. - smoothstep(.8, .8 + e, box)) * used, two = (1. - smoothstep(.56, .56 + e, box)) * used;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .13, .06), one);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .055, .03), two);
  float lip = (1. - smoothstep(.03, .03 + e, abs(box - .8))) * used;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .5, .17), lip);
`;
const CLOTH = /* glsl */ `
  float w = fwidth(q.y) + .002;
  float band = 1. - smoothstep(.02, .02 + w, abs(q.y - .84));
  band = max(band, 1. - smoothstep(.009, .009 + w, abs(q.y - .765)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.74, .42, .14), band);
`;

/** Liquid light. Solid and dark-edged by day, hot by night. */
function liquid(tint: { value: Color }, night: { value: number }, deep = 0.34) {
  return new ShaderMaterial({
    uniforms: { tint, night, deep: { value: deep }, grow: { value: 9 }, thick: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 n, v;
      uniform float grow, thick;
      void main() {
        #ifdef USE_INSTANCING
          mat4 m = modelViewMatrix * instanceMatrix;
        #else
          mat4 m = modelViewMatrix;
        #endif
        // Anything still being drawn ends in a round nose at grow.
        float nose = clamp((uv.x - grow) / .018 + 1., 0., 1.);
        vec4 p = m * vec4(position - normal * thick * (1. - sqrt(1. - nose * nose)), 1.);
        n = mat3(m) * normal;
        v = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 n, v;
      uniform vec3 tint;
      uniform float night, deep;
      void main() {
        vec3 N = normalize(n);
        float l = abs(dot(N, normalize(v)));
        vec3 rich = tint * tint * vec3(1., .8, .75);
        vec3 c = mix(rich * mix(deep, 1., night * .7), mix(tint, vec3(1., .96, .86), .24 + .12 * night), smoothstep(.12, .85, l));
        c += .75 * pow(max(0., dot(N, normalize(vec3(-.35, .6, .7)))), 26.);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** Two candle flames on the visor. They bow, tilt, narrow, blink, and look at what it looks at. */
function expression(night: { value: number }) {
  return new ShaderMaterial({
    uniforms: {
      lids: { value: new Vector2() }, aim: { value: new Vector2() }, brow: { value: new Vector2() },
      joy: { value: 0 }, sleep: { value: 0 }, night,
    },
    vertexShader: /* glsl */ `
      varying vec3 p, n, v;
      void main() {
        p = position;
        n = normalMatrix * normal;
        vec4 q = modelViewMatrix * vec4(p, 1.);
        v = -q.xyz;
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 p, n, v;
      uniform vec2 lids, aim, brow;
      uniform float joy, sleep, night;
      float soft;
      float ink(float d) { return 1. - smoothstep(-soft, soft, d); }
      void main() {
        vec3 N = normalize(n), V = normalize(v);
        float fres = 1. - abs(dot(N, V));
        vec3 c = vec3(.009, .008, .012) + vec3(.036, .021, .02) * smoothstep(-.12, .17, p.y)
          + vec3(.13, .085, .12) * pow(fres, 3.);
        // The hall's arch, reflected once, high on the glass.
        vec2 g = p.xy - vec2(-.175, .062);
        float pane = max(abs(g.x + g.y * .3) - .016, abs(g.y) - .034);
        c += vec3(.16, .13, .11) * (1. - smoothstep(-.008, .014, pane)) * (1. - .5 * sleep);
        // Measured before the two sides are folded together, or the fold shows as a seam.
        soft = max(fwidth(p.x), fwidth(p.y));
        vec2 q = p.xy;
        float right = step(0., q.x);
        q.x = abs(q.x) - .108;
        vec2 spot = q - vec2(0., .016) - vec2(aim.x * (right * 2. - 1.), aim.y);
        float h = mix(lids.x, lids.y, right);
        float arc = joy - sleep * .55 - .32 * (1. - smoothstep(.01, .36, h)) * (1. - joy);
        float y = spot.y + arc * (1. - cos(spot.x * 36.)) * .036 + spot.x * mix(brow.x, brow.y, right);
        vec2 radius = vec2(.036 + .014 * joy, .0105 + .056 * h);
        float d = (length(vec2(spot.x, y) / radius) - 1.) * min(radius.x, radius.y);
        vec3 light = mix(vec3(1., .66, .21), vec3(.2, 1., .65), joy);
        float on = 1. - .8 * sleep;
        c += light * on * (.34 * exp(-abs(d) * 93.) + .06 * exp(-length(spot) * 17.));
        vec3 flame = light * vec3(1., 1.24, 1.65) + vec3(.22) * smoothstep(.015, .045, y);
        flame -= vec3(.02, .16, .2) * smoothstep(-.01, -.05, y) * (1. - joy);
        c = mix(c, flame, ink(d) * on);
        vec2 cheek = (q - vec2(.058, -.057)) / vec2(.032, .0125);
        c += vec3(.8, .16, .06) * (1. - smoothstep(.55, 1., length(cheek))) * (1. - sleep) * (.8 - .3 * night);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- acting

/*
 * One row of joints per state. Arms are [hand xyz, elbow xyz, curl] and boots [x, y, z, pitch,
 * splay, roll], both measured outward from the middle, so +x is always away from the body.
 * `a` and `c` are the viewer's left hand and boot; `b` and `d` the right.
 */
const JOINTS = {
  y: 0, stretch: 0, pitch: 0, roll: 0, yaw: 0,
  headPitch: 0, headYaw: 0, headRoll: 0, headUp: 0, headSize: 1,
  hatX: 0, hatY: 0.385, hatZ: 0, hatPitch: -0.03, hatRoll: -0.06,
  from: 0.05, to: 0.78, length: 0.61, twist: 0, billow: 0,
  lidL: 0.92, lidR: 0.92, browL: 0, browR: 0, aimX: 0, aimY: 0, joy: 0, sleep: 0,
};
type Joint = keyof typeof JOINTS;
const JOINT = Object.keys(JOINTS) as Joint[];
interface Pose extends Partial<Record<Joint, number>> { a?: number[]; b?: number[]; c?: number[]; d?: number[] }

const POSE: Record<Mood | 'drift', Pose> = {
  // Compact. Hands folded on the tummy, toes out, the brim level: a bell.
  idle: {},
  // Tips the brim right down on one side, water sliding off it, and cups the ear that leaves bare.
  listening: {
    roll: -0.05, yaw: 0.1, headRoll: 0.2, headYaw: 0.1, headPitch: 0.04, stretch: 0.03,
    hatX: -0.19, hatY: 0.385, hatRoll: 0.54, hatPitch: -0.04, lidL: 1.12, lidR: 1.22, browL: -0.1, browR: 0.1,
    a: [0.425, -0.1, 0.17, 0.33, -0.27, 0.12, 0.2], b: [0.385, 0.03, 0.1, 0.38, -0.24, 0.04, -0.5],
    c: [0.1, -0.41, 0.03, 0, 0.2, 0], d: [0.15, -0.39, -0.03, 0.42, 0.42, 0],
  },
  // Furls the umbrella into a twisted spire and winds the rain up around it.
  thinking: {
    y: -0.115, yaw: 0.3, roll: 0.04, headRoll: -0.16, headYaw: -0.2, headPitch: -0.12, stretch: -0.03,
    hatX: 0.035, hatY: 0.565, hatRoll: -0.1, headUp: -0.012, from: 1.32, to: 0.5, length: 0.475, twist: 1.7,
    lidL: 0.38, lidR: 0.8, browL: 0.24, browR: -0.22, aimX: 0.026, aimY: 0.03,
    a: [0.02, -0.265, 0.24, 0.27, -0.33, 0.14, 0.1], b: [0.09, -0.115, 0.31, 0.27, -0.27, 0.2, 0.35],
    c: [0.1, -0.41, 0, 0, 0.25, 0], d: [0.125, -0.4, 0.05, -0.2, 0.3, 0],
  },
  // The umbrella blows inside out and the words come up it like a fountain.
  speaking: {
    y: -0.06, pitch: 0.05, stretch: 0.03, headPitch: -0.06, hatY: 0.31, hatRoll: 0.05, hatPitch: 0,
    from: -0.12, to: -0.92, billow: 0.01, lidL: 0.84, lidR: 0.84,
    a: [0.4, -0.235, 0.17, 0.3, -0.36, 0.08, 0.25], b: [0.415, -0.1, 0.18, 0.33, -0.3, 0.07, 0.25],
    c: [0.115, -0.375, 0.08, -0.42, 0.34, 0], d: [0.11, -0.41, -0.01, 0, 0.34, 0],
  },
  // The rain stops. The umbrella swings back into a halo and both hands bring you the last drop.
  'needs-you': {
    y: -0.02, pitch: 0.075, headPitch: 0.02, stretch: 0.02, hatY: 0.08, hatZ: -0.37, hatPitch: -1.24, hatRoll: 0, from: 0.08, to: 0.72,
    lidL: 1.1, lidR: 1.1, browL: 0.34, browR: 0.34, aimY: -0.004,
    a: [0.066, -0.315, 0.36, 0.27, -0.33, 0.16, 0.2], b: [0.066, -0.315, 0.36, 0.27, -0.33, 0.16, 0.2],
    c: [0.09, -0.41, 0.03, 0.05, 0.06, 0], d: [0.09, -0.41, 0.03, 0.05, 0.06, 0],
  },
  // A star jump.
  approved: {
    y: 0.012, stretch: 0.05, roll: -0.05, headRoll: 0.1, headPitch: -0.1, hatY: 0.4, hatRoll: -0.2, hatX: 0.03,
    from: 0.02, to: 1.0, billow: 0.035, lidL: 0, lidR: 0, joy: 1,
    a: [0.42, 0.06, 0.12, 0.3, -0.18, 0.06, 0.1], b: [0.42, 0.12, 0.12, 0.31, -0.14, 0.06, 0.1],
    c: [0.235, -0.36, 0.03, 0.05, 0.62, -0.42], d: [0.225, -0.33, 0.05, -0.12, 0.62, 0.46],
  },
  // Sits down and pulls the umbrella over itself. Only the soles of its boots stick out.
  unbound: {
    y: -0.13, stretch: -0.1, headPitch: 0.3, headUp: -0.1, headSize: 0.8, hatY: 0.22, hatRoll: 0.04, hatPitch: 0.1,
    from: 0.0, to: 1.46, lidL: 0, lidR: 0, sleep: 1, hatZ: 0.02,
    a: [0.17, -0.38, 0.17, 0.25, -0.34, 0.08, 0.2], b: [0.17, -0.38, 0.17, 0.25, -0.34, 0.08, 0.2],
    c: [0.115, -0.415, 0.2, -1.12, 0.3, 0], d: [0.115, -0.415, 0.2, -1.12, 0.3, 0],
  },
  // Not a mood: how it comes in, hanging from its own parachute.
  drift: {
    stretch: 0.16, headPitch: 0.16, headUp: -0.02, hatY: 0.42, from: 0, to: 0.98, billow: 0.05, lidL: 1.15, lidR: 1.15,
    a: [0.33, 0.13, 0.16, 0.32, -0.12, 0.08, 0], b: [0.33, 0.13, 0.16, 0.32, -0.12, 0.08, 0],
    c: [0.07, -0.43, -0.01, 0.75, 0.04, 0], d: [0.085, -0.45, -0.04, 0.95, 0.04, 0],
  },
};
const HAND = [0.268, -0.302, 0.075, 0.225, -0.245, 0.05, -0.1], FOOT = [0.108, -0.41, 0.005, 0, 0.3, 0];
const ROW = [...MOODS, 'drift' as const].map((m) => {
  const pose = POSE[m];
  return [...JOINT.map((j) => pose[j] ?? JOINTS[j]), ...(pose.a ?? HAND), ...(pose.b ?? HAND), ...(pose.c ?? FOOT), ...(pose.d ?? FOOT)];
});
const at = Object.fromEntries(JOINT.map((j, i) => [j, i])) as Record<Joint, number>;
const HANDS = [JOINT.length, JOINT.length + 7], FEET = [JOINT.length + 14, JOINT.length + 20];
const SIZE = 0.9, HOME = 1.31, SOLE = -0.51;
/** The waterline, a hair under its boots. */
const DEPTH = SOLE * SIZE - 0.013;

/** Body first, then hands and feet, then the umbrella, which is big and has air in it. */
function springFor(i: number): Spring {
  if (i >= at.lidL && i <= at.sleep) return new Spring(ROW[0][i], 420, 40);
  if (i >= at.hatX && i <= at.hatRoll) return new Spring(ROW[0][i], 130, 14.5);
  if (i >= at.from && i <= at.billow) return new Spring(ROW[0][i], 150, 13);
  if (i >= HANDS[0]) return new Spring(ROW[0][i], 210, 18);
  return new Spring(ROW[0][i], 230, 19);
}

export function rainkeeper3(): Candidate {
  const root = new Group(), carrier = group(root), lean = group(carrier), figure = group(lean);
  lean.position.y = SOLE;
  figure.position.y = -SOLE;
  const body = group(figure), head = group(figure), hat = group(figure), dome = group(hat);
  const shared = light();

  const porcelain = dress(new MeshPhysicalMaterial({
    color: TONE.ceramic, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.24, vertexColors: true,
    emissive: TONE.ceramic, emissiveIntensity: 0.035,
  }), shared, 'porcelain');
  const limb = dress(new MeshPhysicalMaterial({
    color: TONE.ceramic, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.24, emissive: TONE.ceramic, emissiveIntensity: 0.035,
  }), shared, 'limb');
  const lacquer = dress(new MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.6, clearcoat: 0.22, clearcoatRoughness: 0.35, envMapIntensity: 0.7,
  }), shared, 'outside', OUTSIDE, 'outgoingLight += diffuseColor.rgb * (.1 + .16 * night);');
  const lining = dress(finish(0xffffff, 0.62), shared, 'inside', INSIDE,
    'outgoingLight += diffuseColor.rgb * (.12 + .16 * night + lit * vec3(1.15, .78, .36));');
  lining.side = BackSide;
  const brass = dress(finish(TONE.gilt, 0.27, 0.72, TONE.gilt, 0.1), shared, 'brass');
  const rubber = dress(new MeshPhysicalMaterial({
    color: 0xd98a26, roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.16, emissive: 0xb45a10, emissiveIntensity: 0.1,
  }), shared, 'rubber');
  const felt = dress(finish(0x6d2a19, 0.86), shared, 'felt', CLOTH, 'outgoingLight += diffuseColor.rgb * .22 * night;');
  const wool = dress(finish(0x6d2a19, 0.86), shared, 'wool', '', 'outgoingLight += diffuseColor.rgb * .22 * night;');
  const walnut = dress(finish(TONE.walnut, 0.5), shared, 'walnut');

  // ---- head
  // Heavy at the cheeks, narrow at the crown, one big billow behind: weather, not wool.
  const core: Point = [0.29, 0.21, 0.246];
  const puffs: Puff[] = [
    [-0.21, -0.062, 0.02, 0.15], [0.222, -0.052, 0.02, 0.136], [-0.206, 0.082, -0.02, 0.108], [0.18, 0.092, -0.02, 0.122],
    [-0.05, 0.122, 0.02, 0.122], [0.075, 0.146, 0.0, 0.092], [-0.04, 0.03, -0.13, 0.218], [0.176, -0.02, -0.15, 0.142],
    [-0.19, -0.112, -0.12, 0.11], [0.05, -0.13, -0.17, 0.112], [-0.13, -0.146, 0.09, 0.098], [0.17, -0.142, 0.07, 0.092], [0.03, -0.158, 0.11, 0.078],
  ];
  add(head, porcelain, cloud(core, puffs, 152, 80, 88, hem));
  // Cloud scrolls inlaid in the glaze, in the same brass line as the hall floor.
  const scroll = (a: number, b: number, size: number, hand: number, from: number, long = 5.4) => taper(Array.from({ length: 40 }, (_, i): Point => {
    const u = i / 39, w = from + hand * u * long, r = size * (1 - 0.86 * u ** 0.75);
    const [p] = billow(core, puffs, 88, a + (r * cos(w)) / cos(b), b + r * sin(w));
    return hem(p).map((c) => c * 1.002) as Point;
  }), (t) => 0.0047 * sin(PI * min(1, 0.06 + t * 0.94)) ** 0.5 + 0.0004, 90, 6);
  add(head, brass, scroll(-1.3, -0.24, 0.27, -1, 2.6), scroll(1.27, -0.2, 0.25, 1, 0.5), scroll(-2.92, 0.16, 0.46, 1, 3.4, 7.2),
    scroll(1.95, 0.42, 0.24, -1, 5.4), scroll(-1.62, 0.44, 0.2, 1, 3.6), scroll(2.25, -0.3, 0.27, 1, 0.2));
  // A ceramic lip carries the glass out of the cloud.
  add(head, limb, loft(120, 10, (a, t) => {
    const [x, y, z] = mask(a, 1), roll = 1 + 0.052 * sin(PI * t) + 0.02 * (1 - t);
    return [x * roll, y * roll, z - 0.11 * (1 - t) + 0.004 * sin(PI * t)];
  }));
  add(head, brass, rim(mask, 1, 0.0078));
  const eyes = expression(shared.night);
  add(head, eyes, loft(72, 16, mask));
  // One curl that never lies flat.
  const curl = add(head, limb, taper([[0.0, 0.2, 0.12], [0.01, 0.245, 0.15], [0.045, 0.262, 0.185], [0.075, 0.24, 0.205], [0.066, 0.214, 0.21], [0.045, 0.222, 0.212]],
    (t) => 0.027 * sqrt(1 - t * t * 0.93), 36));

  const beak = group(head), chin = group(beak);
  beak.position.set(0, -0.058, 0.262);
  // A duck's bill: pinched at the bridge, spooned at the end, the corners turned up.
  const bill = (a: number, t: number, w: number, l: number, lift: number): Point => {
    const b = (t - 0.5) * PI, r = max(0, cos(b)) ** 0.62, f = max(0, cos(a));
    const spoon = 0.78 + 0.3 * f * f;
    return [w * r * sin(a) * spoon, lift * sin(b) * (1 - 0.45 * f) + 0.013 * (r * sin(a)) ** 2 + 0.011 * f ** 3 * r, 0.03 + l * r * cos(a)];
  };
  add(beak, rubber, loft(44, 18, (a, t) => bill(a, t, 0.104, 0.112, 0.033)));
  add(beak, walnut, ball(0.0042, 0.003, 0.0075, 12).rotateX(0.35).translate(-0.022, 0.03, 0.08), ball(0.0042, 0.003, 0.0075, 12).rotateX(0.35).translate(0.022, 0.03, 0.08));
  add(chin, walnut, ball(0.05, 0.03, 0.04).translate(0, -0.006, 0.014), ball(0.054, 0.007, 0.052).translate(0, -0.0165, 0.036));
  add(chin, rubber, loft(48, 14, (a, t) => {
    const [x, y, z] = bill(a, t, 0.082, 0.09, 0.015);
    return [x, y - 0.03, z];
  }));

  // ---- body: a cumulus skirt over the boots
  const skirt: Puff[] = Array.from({ length: 9 }, (_, i) => {
    const a = ((i + 0.5) * turn) / 9, big = 0.064 + 0.013 * sin(i * 2.4 + 0.6);
    return [0.128 * sin(a), -0.052 + 0.012 * sin(i * 1.7), 0.11 * cos(a), big];
  });
  const torso = add(body, porcelain, cloud([0.158, 0.118, 0.138], [
    ...skirt, [0, 0.0, 0.075, 0.092], [-0.09, 0.05, 0.02, 0.08], [0.09, 0.05, 0.02, 0.08], [0.0, 0.03, -0.08, 0.09],
  ], 100, 54));
  torso.position.y = -0.272;
  const tail = group(body);
  tail.position.set(0.0, -0.3, -0.155);
  add(tail, porcelain, cloud([0.068, 0.055, 0.08], [[-0.04, 0.0, -0.03, 0.048], [0.042, 0.004, -0.026, 0.046], [0.002, 0.04, -0.066, 0.046], [0.0, 0.088, -0.084, 0.03]], 52, 34, 60));

  // ---- scarf: two turns of felt, a knot, a bell on it, and two tails with weight in them
  add(body, felt, ringed((a, b) => {
    const wrap = 1 + 0.028 * sin(a * 2 + 0.6), sag = 0.012 * sin(a - 0.9) - 0.008 * cos(2 * a);
    const pleat = 0.0052 * sin(3 * b + 2 * a) + 0.003 * sin(5 * b - 3 * a + 1);
    const over = 0.01 * sin(b * 2 - 0.4);
    return [(0.168 * wrap + (0.043 + pleat) * cos(b)) * sin(a), -0.186 + sag + (0.047 + pleat + over) * sin(b), (0.148 * wrap + (0.043 + pleat) * cos(b)) * cos(a)];
  }));
  // The knot: a turn of cloth pulled tight over the crossing, with a pucker either side.
  add(body, wool, loft(56, 26, (a, t) => {
    const b = (t - 0.5) * PI, waist = 0.8 + 0.34 * sin(b) ** 2, pucker = 1 + 0.07 * cos(a * 9 + b * 2) * cos(b);
    const r = cos(b) ** 0.55 * pucker;
    return [0.043 * r * sin(a) * waist, 0.05 * sin(b), 0.034 * r * cos(a)];
  }).rotateZ(-0.35).rotateY(-0.55).translate(-0.112, -0.2, 0.158));
  const bell = group(body);
  bell.position.set(-0.112, -0.238, 0.186);
  add(bell, brass, ball(0.031, 0.031, 0.031).translate(0, -0.034, 0), new TorusGeometry(0.031, 0.0038, 8, 40).rotateX(PI / 2).translate(0, -0.034, 0),
    new TorusGeometry(0.009, 0.003, 8, 20).translate(0, 0, 0));
  add(bell, walnut, ball(0.005, 0.005, 0.004, 12).translate(0, -0.05, 0.026), ball(0.0028, 0.013, 0.003, 12).translate(0, -0.056, 0.0235));
  const ribbon = (t: number): [number, number] => {
    const end = sqrt(max(0, 1 - max(0, (t - 0.93) / 0.07) ** 2));
    return [(0.03 + 0.034 * t ** 0.7) * (0.35 + 0.65 * end) * (t > 0.999 ? 0.02 : 1), 0.0125 * (0.3 + 0.7 * end) * (t > 0.999 ? 0.02 : 1)];
  };
  const LINKS = 6;
  const tails = [0, 1].map(() => ({
    hose: new Hose(figure, felt, 26, 14, ribbon),
    side: Array.from({ length: LINKS }, (_, i) => new Spring(0, 92 - i * 9, 7.2)),
    back: Array.from({ length: LINKS }, (_, i) => new Spring(0, 92 - i * 9, 7.2)),
    points: Array.from({ length: LINKS + 1 }, () => new Vector3()),
  }));

  // ---- arms and hands
  const arms = [0, 1].map(() => new Hose(figure, limb, 18, 16, (t) => {
    const r = mix(0.064, 0.043, ease(t * 1.1)) * (1 + 0.05 * sin(t * 13)) * sqrt(max(0.0004, 1 - max(0, (t - 0.8) / 0.2) ** 2));
    return [r, r];
  }));
  const hands = [-1, 1].map((s) => {
    const hand = group(figure);
    add(hand, porcelain, cloud([0.056, 0.094, 0.034], [
      [-s * 0.012, 0.064, 0.002, 0.036], [s * 0.022, 0.052, 0, 0.036], [s * 0.04, 0.018, 0, 0.034], [s * 0.046, -0.02, 0, 0.028],
    ], 48, 34, 58));
    return hand;
  });

  // ---- boots
  const legs = [0, 1].map(() => new Hose(carrier, limb, 8, 14, () => [0.05, 0.05]));
  const boots = [-1, 1].map((s) => {
    const shoe = group(carrier);
    const heavy = (a: number, y: number, grow: number): Point => {
      const [x, , z] = boot(a, 0.14, grow);
      return [x, y, z];
    };
    add(shoe, rubber, loft(52, 28, (a, t) => boot(a, t)),
      // Rolled cuff, and the toe cap that takes the weight.
      cord(Array.from({ length: 40 }, (_, i) => boot((i * turn) / 40, 1, 0.003)), 0.0125, true, 64, 12));
    add(shoe, brass, loft(72, 14, (a, t) => {
        const f = ease((cos(a) - 0.46) / 0.1), high = 0.4 - 0.1 * (1 - cos(a));
        return boot(a, 0.02 + t * high, 0.0056 * f * max(0, sin(PI * t)) ** 0.3 - 0.005 * (1 - f) - (t > 0.99 ? 0.004 : 0));
      }));
    add(shoe, walnut,
      loft(112, 9, (a, t) => {
        const step = [[-0.1, -0.5], [-0.1, 0], [-0.099, 0.003], [-0.086, 0.006], [-0.083, 0.0085], [-0.07, 0.0085], [-0.067, 0.006], [-0.066, 0], [-0.066, -0.02], [-0.066, -0.03]][Math.round(t * 9)];
        const lug = t < 0.35 ? 0.0032 * tanh(4 * sin(a * 22)) : 0;
        if (step[1] < -0.4) return [0, -0.1, 0.045];
        return heavy(a, step[0], step[1] + lug);
      }),
      ball(0.066, 0.006, 0.066).translate(0, 0.064, 0));
    add(shoe, brass,
      cord(Array.from({ length: 48 }, (_, i) => heavy((i * turn) / 48, -0.0765, 0.0095)), 0.0028, true, 80, 6),
      // Strap, buckle, and a loop to pull them on by.
      cord(Array.from({ length: 40 }, (_, i) => boot((i * turn) / 40, 0.68, 0.003)), 0.0042, true, 56, 6),
      new TorusGeometry(0.0125, 0.0034, 8, 4).rotateZ(PI / 4).rotateY((s * PI) / 2).translate(s * 0.072, 0.0235, 0.012),
      cord([[-0.014, 0.06, -0.074], [-0.015, 0.096, -0.092], [0, 0.108, -0.096], [0.015, 0.096, -0.092], [0.014, 0.06, -0.074]], 0.0048, false, 24));
    return shoe;
  });

  // ---- umbrella
  let surface = HOME + DEPTH;
  const canopy = new Canopy();
  dome.rotation.y = PI / RIBS;
  for (const [geo, material] of [[canopy.cloth.geo, lacquer], [canopy.cloth.geo, lining], [canopy.piping.geo, brass]] as const) {
    const m = new Mesh(geo, material);
    m.frustumCulled = false;
    dome.add(m);
  }
  for (const rib of canopy.ribs) {
    const m = new Mesh(rib.geo, brass);
    m.frustumCulled = false;
    dome.add(m);
  }
  const fittings = (geo: BufferGeometry, material: Material) => {
    const m = new InstancedMesh(geo, material, RIBS);
    m.frustumCulled = false;
    dome.add(m);
    return m;
  };
  const rain = new Color(TONE.light).lerp(new Color(0xffa62e), 0.5), gold = { value: rain.clone() };
  const drop = spun([[0, -0.9], [0.36, -0.83], [0.64, -0.63], [0.81, -0.31], [0.84, 0.04], [0.75, 0.39], [0.56, 0.66], [0.28, 1.01], [0.1, 1.37], [0, 1.68]], 10);
  const water = liquid(gold, shared.night);
  const caps = fittings(mergeGeometries([ball(0.017, 0.017, 0.017, 16), new TorusGeometry(0.0135, 0.0042, 6, 18).rotateX(PI / 2).translate(0, -0.012, 0)]), brass);
  const beads = fittings(drop.clone().scale(0.0125, 0.0125, 0.0125).translate(0, -0.028, 0), water);
  const struts = fittings(new CylinderGeometry(0.0036, 0.0036, 1, 6), brass);
  // The crown is a fluted capital; the handle grows out of it.
  const hook = group(hat);
  const crown = add(hat, brass, loft(72, 8, (a, t) => {
    const [y, r] = along([[-0.012, 0.074], [0.004, 0.07], [0.01, 0.05], [0.03, 0.03], [0.042, 0.029]], t);
    const flute = 1 - 0.07 * (0.5 + 0.5 * cos(a * 12)) * ease((t - 0.3) * 4);
    return [r * flute * sin(a), y, r * flute * cos(a)];
  }), new TorusGeometry(0.03, 0.0055, 8, 32).rotateX(PI / 2).translate(0, 0.043, 0),
    spun([[0, -0.1], [0.013, -0.098], [0.017, -0.08], [0.016, -0.062], [0.007, -0.056], [0.007, 0]], 20));
  hook.position.y = 0.043;
  add(hook, brass, taper([[0, -0.01, 0], [0, 0.03, 0], [0.004, 0.062, 0], [0.024, 0.092, 0], [0.056, 0.1, 0], [0.085, 0.084, 0], [0.093, 0.054, 0], [0.084, 0.032, 0]], (t) => 0.0185 - 0.003 * t, 48),
    ball(0.02, 0.02, 0.02, 20).translate(0.083, 0.029, 0), new TorusGeometry(0.0185, 0.004, 8, 28).rotateX(PI / 2).translate(0, 0.028, 0));

  // ---- the last drop
  const gem = group(figure), aura = glow(TONE.amber, 0.5);
  const amber = new ShaderMaterial({
    uniforms: { night: shared.night },
    vertexShader: /* glsl */ `
      varying vec3 n, v, p;
      void main() {
        p = position;
        n = normalMatrix * normal;
        vec4 q = modelViewMatrix * vec4(p, 1.);
        v = -q.xyz;
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 n, v, p;
      uniform float night;
      void main() {
        vec3 N = normalize(n);
        float l = max(0., dot(N, normalize(v)));
        vec3 c = mix(vec3(.5, .06, 0.), vec3(1., .41, .012), smoothstep(.05, .8, l));
        // Light gathers at the far side of a drop, low and opposite the sun.
        c += vec3(.35, .42, .16) * smoothstep(.45, .97, dot(N, normalize(vec3(.35, -.62, .7))));
        c += vec3(1., .95, .8) * pow(max(0., dot(N, normalize(vec3(-.42, .5, .75)))), 60.);
        c += vec3(.5, .2, .02) * night * l * l;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  add(gem, amber, spun([[0, -0.9], [0.36, -0.83], [0.64, -0.63], [0.81, -0.31], [0.84, 0.04], [0.75, 0.39], [0.56, 0.66], [0.28, 1.01], [0.1, 1.37], [0, 1.68]], 48).scale(0.086, 0.082, 0.086));
  gem.add(aura);

  // ---- weather, in the room's own space
  const DROPS = 56, SPRAY = 26;
  const drops = new InstancedMesh(drop, water, DROPS), spray = new InstancedMesh(ball(1, 1, 1, 10), water, SPRAY);
  const mist = new InstancedMesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    uniforms: { tint: gold, map: { value: glowTexture() }, level: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 q;
      void main() {
        q = uv;
        vec4 p = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
        p.xy += position.xy * length((modelMatrix * instanceMatrix * vec4(1., 0., 0., 0.)).xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 q;
      uniform sampler2D map;
      uniform vec3 tint;
      uniform float level;
      void main() {
        float a = texture2D(map, q).a;
        gl_FragColor = vec4(tint * a * a * level, 1.);
        #include <colorspace_fragment>
      }`,
    blending: AdditiveBlending, transparent: true, depthWrite: false,
  }), DROPS);
  for (const m of [drops, spray, mist]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    root.add(m);
  }

  const puddle = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, premultipliedAlpha: true,
    uniforms: { time: { value: 0 }, tint: gold, amount: { value: 1 }, splash: { value: 9 }, night: shared.night },
    vertexShader: /* glsl */ `
      varying vec2 xz;
      void main() {
        xz = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 xz;
      uniform float time, amount, splash, night;
      uniform vec3 tint;
      void main() {
        float a = atan(xz.y, xz.x), r0 = length(xz);
        float r = r0 + .012 * sin(a * 4. + time) + .006 * sin(a * 11. - time * 3.);
        float body = 1. - smoothstep(.515, .53, r);
        float wave = fract(r * 5. - time * .76);
        float line = exp(-abs(wave - .65) * mix(15., 34., night)) * mix(.6, .85, night) * smoothstep(.06, .2, r) + exp(-abs(.507 - r) * 150.);
        line += exp(-abs(r - splash * .62) * 60.) * max(0., 1. - splash * 1.05) * 1.6;
        float gleam = .5 + .5 * cos(a * 7. + time * 1.5);
        // The boots and the red canopy, upside down in it.
        vec3 deep = mix(vec3(.13, .05, .022), vec3(.03, .02, .024), smoothstep(.05, .42, r));
        vec3 lightOn = tint * (line * (.62 + .5 * gleam) + (.05 + .13 * night) * exp(-r * r * 16.) + .025 * night);
        float veil = (.5 + line * .4 + .22 * night) * body;
        float halo = (1. - body) * exp(-(r - .52) * 38.) * smoothstep(.578, .54, r0);
        gl_FragColor = vec4(deep * veil + lightOn * body * (.9 + .5 * night) + tint * halo * (.12 + .5 * night), veil) * amount;
        #include <colorspace_fragment>
      }`,
  });
  puddle.forceSinglePass = true;
  const pond = group(root);
  add(pond, puddle, loft(72, 1, (a, t) => [0.578 * t * sin(a), 0, 0.578 * t * cos(a)]));

  // Thought: three streamers of rain wound round the figure and up to the hook.
  // Their orbit leans, like the ring outside, so they pass under the bill and over the back.
  const orbit = group(root), cyclone = group(orbit);
  orbit.rotation.x = 0.34;
  add(cyclone, water, ...[0, 1, 2].map((j) => taper(Array.from({ length: 34 }, (_, i): Point => {
    const u = i / 33, a = u * turn * 1.18 + (j * turn) / 3, r = mix(0.5, 0.41, u ** 1.3);
    return [r * sin(a), 0.43 * u ** 1.15 + 0.02 * j, r * cos(a)];
  }), (t) => 0.0105 * sin(PI * t) ** 0.7 + 0.0004, 110, 8)));

  const arch = group(root);
  const mint = new Color(TONE.mint);
  const bands = [TONE.mint, TONE.lightHot, 0x2fbf96].map((color, i) => {
    const geo = taper(Array.from({ length: 60 }, (_, j): Point => {
      // It bends round behind the umbrella rather than through it.
      const a = (j / 59 - 0.5) * PI, r = 0.555 - 0.036 * i;
      return [r * sin(a), (0.962 - 0.036 * i) * cos(a), -0.94 * r * cos(a)];
    }), (t) => [0.0195, 0.0125, 0.0155][i] * sqrt(max(0.0001, 1 - max(0, abs(t * 2 - 1) * 50 - 49) ** 2)), 120, 12);
    const paint = liquid({ value: new Color(color) }, shared.night, 0.5);
    paint.uniforms.thick.value = [0.0195, 0.0125, 0.0155][i];
    return { mesh: add(arch, paint, geo), grow: paint.uniforms.grow, total: geo.index!.count };
  });

  // ---- state
  const dummy = new Object3D(), up = new Vector3(0, 1, 0), v = new Vector3(), w = new Vector3(), spin4 = new Quaternion();
  const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3(), side = new Vector3(1, 0, 0), front = new Vector3(0, 0, 1);
  const ends = Array.from({ length: RIBS }, () => new Vector3());
  const springs = ROW[0].map((_, i) => springFor(i));
  const q = Float64Array.from(ROW[0]), blend = [1, 0, 0, 0, 0, 0, 0];
  const yaw = new Follow(0), pitch = new Follow(0), hatYaw = new Follow(0, 0.24), talk = new Follow(0, 0.045);
  const leanX = new Spring(0, 90, 11), leanZ = new Spring(0, 90, 11), drag = new Spring(0, 60, 7), lag = new Spring(0, 60, 7);
  const bounce = new Spring(0, 260, 11), wobble = new Spring(0, 240, 8), ring = new Spring(0, 130, 5);
  let current: Mood = 'idle', previous: Mood = 'idle', age = 9, spin = 0, flow = 0, splash = 9, landed = 1, first = true;

  const curve = (t: number, out: Vector3) => {
    const s = 1 - t;
    out.set(
      s * s * shoulder.x + 2 * s * t * elbow.x + t * t * wrist.x,
      s * s * shoulder.y + 2 * s * t * elbow.y + t * t * wrist.y,
      s * s * shoulder.z + 2 * s * t * elbow.z + t * t * wrist.z);
  };
  let chain = tails[0].points;
  const trail = (t: number, out: Vector3) => {
    const x = t * LINKS, i = min(LINKS - 1, floor(x)), f = x - i;
    const a = chain[max(0, i - 1)], b = chain[i], c = chain[i + 1], d = chain[min(LINKS, i + 2)];
    for (let k = 0; k < 3; k++) {
      const p0 = a.getComponent(k), p1 = b.getComponent(k), p2 = c.getComponent(k), p3 = d.getComponent(k);
      out.setComponent(k, p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0))));
    }
  };

  return {
    root,
    update(f) {
      const { reduced, weight, presence, night } = f;
      const snapped = reduced || f.dt <= 0 || first;
      const dt = snapped ? 0 : f.dt, t = reduced ? 2.25 : f.time;
      first = false;
      root.visible = presence > 0.001;
      if (!root.visible) return;

      // -- timing. Asking and celebrating are held back a moment, while the body winds up.
      if (f.mood !== current) {
        previous = current;
        current = f.mood;
        age = 0;
      }
      age += dt;
      const big = current === 'needs-you' ? 1 : current === 'approved' ? 1.25 : 0;
      const hold = 0.17 * big, wound = snapped || age > hold * 1.6 ? 0 : sin(PI * age / (hold * 1.6)) ** 2 * big;
      const aim = !snapped && age < hold ? previous : current;
      for (let i = 0; i < 7; i++) {
        blend[i] = snapped ? weight[MOODS[i]] : blend[i] + ((MOODS[i] === aim ? 1 : 0) - blend[i]) * (1 - Math.pow(0.5, dt / 0.045));
      }
      const [idle, listen, think, speak, ask, yes, off] = blend;
      const live = 1 - off;

      // -- arrival: the umbrella first, then the duckling hanging from it, then the ground.
      const gone = 1 - ease((presence - 0.34) / 0.66), size = ease(presence * 9) * mix(0.3, 1, min(1, presence * 1.04) ** 1.15);
      const fall = 1 - ease((presence - 0.18) / 0.76);
      for (let i = 0; i < q.length; i++) {
        let target = 0;
        for (let m = 0; m < 7; m++) target += blend[m] * ROW[m][i];
        q[i] = springs[i].to(mix(target, ROW[7][i], gone), dt);
      }
      const J = (j: Joint) => q[at[j]];
      if (presence < 0.9) landed = 0;
      else if (!landed) {
        landed = 1;
        if (dt) { bounce.velocity -= 3.1; wobble.velocity += 3; splash = 0; }
      }

      const voice = talk.to(speak * (reduced ? 0.7 : f.voice), dt);
      const ly = yaw.to(f.look.yaw * live, dt), lp = pitch.to(f.look.pitch * live, dt), hy = hatYaw.to(f.look.yaw * live, dt);
      const tx = leanX.to(tanh(f.travel.x * 1.7), dt), tz = leanZ.to(tanh(f.travel.z * 1.7), dt);
      const dx = drag.to(tanh(f.travel.x * 1.7), dt), dz = lag.to(tanh(f.travel.z * 1.7), dt);
      const going = min(1, Math.hypot(tx, tz) * 1.5), stride = reduced ? 0 : sin(t * 9) * going;
      const beat = reduced ? 0 : f.beat;

      // Every few seconds, when nothing is wanted of it, it stamps in its puddle.
      const lap = (t + 1.1) % 5.2, before = lap - dt;
      const stamp = idle * (1 - going) * (1 - gone) * (reduced ? 0 : 1);
      const knee = stamp * (lap < 0.34 ? sin((PI * lap) / 0.68) ** 2 : lap < 0.44 ? 1 - ((lap - 0.34) / 0.1) ** 2 : 0);
      if (dt && stamp > 0.6 && lap >= 0.44 && before < 0.44) { bounce.velocity -= 1.5; wobble.velocity += 2.2; ring.velocity += 9; splash = 0; }
      // Launch and landing of the star jump.
      const took = hold, hop = snapped ? 0 : yes * max(0, sin(PI * unit((age - took) / 0.46)));
      if (dt && current === 'approved' && age >= took && age - dt < took) { bounce.velocity += 2.6; ring.velocity += 14; }
      if (dt && current === 'approved' && age >= took + 0.46 && age - dt < took + 0.46) { bounce.velocity -= 2.3; wobble.velocity += 4; splash = 0; }
      if (dt && current !== previous && age === dt) { wobble.velocity += 1.6; ring.velocity += 7; }
      splash += dt * 1.5;
      const boing = max(-0.16, min(0.09, bounce.to(0, dt))), jig = max(-0.3, min(0.3, wobble.to(0, dt)));

      const breath = (reduced ? 0 : 0.011) * sin(t * 2.3) * (1 - 0.5 * off);
      const jive = yes * (reduced ? 0 : sin(t * 8.4)) * ease((age - 0.9) * 2) * 0.6;
      const stretch = max(-0.24, min(0.2, J('stretch') + boing + breath + 0.045 * voice - 0.17 * wound));

      // -- body
      const scale = SIZE * size, sway = gone * (0.3 * sin(t * 2.1 + 0.8));
      const home = HOME + J('y') + 0.03 * hop - 0.012 * going;
      const top = 1.8 - 0.56 * scale;
      surface = HOME + J('y') + DEPTH;
      carrier.scale.setScalar(max(0.0001, scale));
      carrier.position.set(-0.56 * scale * sin(-sway) * 0.7, mix(home, top, fall), 0);
      carrier.rotation.set(0, J('yaw') + ly * 0.42, sway);
      lean.scale.set(1 - 0.42 * stretch, 1 + stretch, 1 - 0.42 * stretch);
      lean.rotation.set(J('pitch') + 0.075 * tz - 0.09 * wound * ask, 0, J('roll') - 0.15 * tx + 0.03 * jive);
      head.position.set(0, 0.05 + J('headUp') + 0.008 * voice, 0.01 * ask);
      head.scale.setScalar(J('headSize'));
      curl.scale.setScalar(max(0.01, 1 - 0.9 * think - 0.6 * off));
      const furled = 1 - 0.55 * think;
      crown.scale.set(furled, 1, furled);
      head.rotation.set(J('headPitch') + lp * 0.6 + 0.2 * wound, J('headYaw') + ly * 0.42, J('headRoll') + (reduced ? 0 : 0.018 * sin(t * 1.3)) * live - 0.05 * jive, 'YXZ');
      body.rotation.set(0, 0.06 * jive, -0.05 * jive);
      tail.rotation.set(-0.12 + 0.25 * stretch * 3, (reduced ? 0 : 0.34 * sin(t * 13)) * max(yes, 0.5 * stamp * exp(-abs(lap - 0.9) * 4)), 0);
      bell.rotation.set(0.1 + 0.5 * jig, 0, -0.5 * dx + 0.8 * jig + (reduced ? 0 : 0.05 * sin(t * 2.3)));
      chin.rotation.x = 0.62 * voice + 0.12 * speak + 0.32 * yes + 0.12 * gone;
      chin.position.y = -0.004 * voice;
      beak.rotation.x = -0.12 * voice - 0.06 * yes;

      // -- umbrella
      spin += dt * think * 2.6;
      if (dt) spin += (Math.round(spin / (turn / RIBS)) * (turn / RIBS) - spin) * (1 - think) ** 4 * (1 - exp(-dt * 9));
      const pumped = 0.24 * voice * speak;
      hat.position.set(J('hatX') + (0.075 * tx - 0.05 * dx) * live, J('hatY') + lp * -0.02 + 0.016 * jig - 0.03 * hop - 0.028 * wound, J('hatZ') + 0.02 * lp);
      hat.rotation.set(J('hatPitch') + lp * 0.28 * (1 - ask) + 0.12 * dz, hy * 0.3 * (1 - ask), J('hatRoll') + 0.16 * tx - 0.26 * dx + 0.12 * jig - 0.06 * jive);
      dome.rotation.y = PI / RIBS + (reduced ? 0 : spin);
      hook.rotation.set(0.6 * jig, 0, ring.to(0, dt) * 0.5 - 0.22 * dx);
      canopy.shape(J('from') + 0.02 * jig, J('to') + pumped + 0.2 * jig + 0.2 * boing * (1 - speak) + 0.12 * wound, J('length'), J('twist'),
        J('billow') + 0.02 * jig, t, reduced ? 0 : 0.0035 * (0.35 + going + 2 * gone + 0.8 * voice) * live);
      hat.updateMatrix();
      dome.updateMatrix();
      lean.updateMatrix();
      figure.updateMatrix();
      carrier.updateMatrix();
      for (let i = 0; i < RIBS; i++) {
        const tip = canopy.tips[i];
        dummy.position.copy(tip);
        dummy.quaternion.identity();
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        caps.setMatrixAt(i, dummy.matrix);
        // A bead hangs straight down from each tip, whatever the brim is doing.
        dummy.quaternion.copy(hat.quaternion).multiply(dome.quaternion).invert();
        dummy.scale.setScalar(max(0.001, live * (1 - 0.9 * ask) * (0.86 + 0.25 * sin(i * 5 + (reduced ? 0 : t * 1.7)))));
        dummy.updateMatrix();
        beads.setMatrixAt(i, dummy.matrix);
        v.set(0, -0.078, 0);
        w.copy(canopy.mids[i]).sub(v);
        dummy.position.copy(v).addScaledVector(w, 0.5);
        const l = w.length();
        dummy.quaternion.setFromUnitVectors(up, w.divideScalar(l));
        dummy.scale.set(1, l, 1);
        dummy.updateMatrix();
        struts.setMatrixAt(i, dummy.matrix);
        ends[i].copy(tip).applyMatrix4(dome.matrix).applyMatrix4(hat.matrix).applyMatrix4(figure.matrix).applyMatrix4(lean.matrix).applyMatrix4(carrier.matrix);
      }
      // Whatever the springs do, it stays inside the space the hall keeps for it: a tip that
      // would leave the cylinder pushes the whole figure back.
      let high = v.set(0.045, 0.166, 0).applyMatrix4(hat.matrix).applyMatrix4(figure.matrix).applyMatrix4(lean.matrix).applyMatrix4(carrier.matrix).y, wide = 0, far = ends[0];
      for (const tip of ends) {
        high = max(high, tip.y + 0.017);
        const r = Math.hypot(tip.x, tip.z);
        if (r > wide) { wide = r; far = tip; }
      }
      const shy = max(0, wide - 0.572) / max(wide, 0.1);
      v.set(-far.x * shy, -max(0, high - 1.832), -far.z * shy);
      carrier.position.add(v);
      carrier.updateMatrix();
      for (const tip of ends) tip.add(v);
      caps.instanceMatrix.needsUpdate = beads.instanceMatrix.needsUpdate = struts.instanceMatrix.needsUpdate = true;

      // -- arms, hands, boots
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1, h = HANDS[i], g = FEET[i];
        const chat = speak * (reduced ? 0 : 1) * (i ? voice : 0.5 * sin(t * 3.1) * 0.6 + 0.3 * voice);
        shoulder.set(s * 0.125, -0.215, 0.015);
        wrist.set(s * (q[h] - 0.03 * chat), q[h + 1] + 0.12 * chat + 0.02 * jive * s + 0.012 * jig, q[h + 2] + 0.03 * chat);
        wrist.x -= 0.03 * dx * (1 - ask);
        elbow.set(s * q[h + 3], q[h + 4] + 0.05 * chat, q[h + 5]);
        if (wound) {
          wrist.addScaledVector(v.set(s * 0.05, -0.07, -0.09), wound);
          elbow.addScaledVector(v.set(s * 0.04, 0, -0.08), wound);
        }
        arms[i].sweep(curve, front);
        const hand = hands[i];
        v.subVectors(wrist, elbow).normalize();
        hand.quaternion.setFromUnitVectors(up, v);
        hand.quaternion.multiply(spin4.setFromAxisAngle(front, s * q[h + 6]));
        hand.position.copy(wrist).addScaledVector(v, 0.018);

        const shoe = boots[i], step = stride * s;
        const tap = i ? think * (reduced ? 0 : max(0, sin(t * 7.5)) ** 2) : 0;
        shoe.position.set(s * q[g] - 0.05 * dx,
          q[g + 1] + 0.05 * max(0, step) + (i ? 0.1 * knee : 0) + 0.05 * hop + 0.028 * max(0, jive * s) - 0.02 * gone * sin(t * 3 + i),
          q[g + 2] + 0.06 * step + (i ? 0.03 * knee : 0) + 0.06 * gone * sin(t * 2.6 + i * 1.1));
        shoe.rotation.set(q[g + 3] - 0.3 * step + (i ? 0.22 * knee : 0) - 0.3 * tap + 0.3 * gone * sin(t * 2.6 + i * 1.1), s * q[g + 4], s * q[g + 5]);
        // The leg runs from under the skirt, which stretches, into the cuff, which does not.
        shoulder.set(s * 0.07, -0.31, 0).applyMatrix4(figure.matrix).applyMatrix4(lean.matrix);
        wrist.set(0, 0.045, 0).applyQuaternion(shoe.quaternion).add(shoe.position);
        elbow.set(0, 0.11, 0).applyQuaternion(shoe.quaternion).add(shoe.position).lerp(shoulder, 0.3);
        legs[i].sweep(curve, front);
      }

      // -- scarf: each link chases the one before it, so a move runs down the cloth
      for (let i = 0; i < 2; i++) {
        const tailing = tails[i], flap = reduced ? 0 : 1;
        chain = tailing.points;
        chain[0].set(-0.085 + 0.02 * i, -0.19 - 0.012 * i, -0.135);
        let a = 0.34 - 0.62 * i + 0.8 * tx - 0.9 * J('roll') + 0.25 * yes * (i ? -1 : 1) - 0.3 * listen, b = 0.62 + 0.75 * tz + 0.25 * yes + 0.25 * going - 0.2 * off + 1.6 * boing - 0.35 * ask + 0.4 * gone;
        for (let j = 0; j < LINKS; j++) {
          a = tailing.side[j].to(a + flap * 0.07 * sin(t * 2.4 - j * 0.75 + i * 1.7) * live, dt);
          b = tailing.back[j].to(b + flap * 0.09 * sin(t * 3.1 - j * 0.9 + i) * live * (0.4 + going + yes), dt);
          const link = 0.047, bend = max(-0.2, min(1.35, b * (1 - 0.1 * j)));
          chain[j + 1].set(-sin(a) * link * cos(bend * 0.6), -cos(a) * cos(bend) * link, -sin(bend) * link * 0.86).add(chain[j]);
          chain[j + 1].z = max(-0.4, chain[j + 1].z);
        }
        tailing.hose.sweep(trail, side);
      }

      // -- face
      const blink = reduced ? 0 : ease((abs(sin(0.94 * t + 0.7)) - 0.992) * 125) * live * (1 - yes);
      const u = eyes.uniforms, open = 1 + 0.12 * beat * (listen + ask) - 0.55 * wound;
      u.lids.value.set(max(0, J('lidL') * open * (1 - blink)), max(0, J('lidR') * open * (1 - blink)));
      u.brow.value.set(J('browL'), J('browR'));
      u.aim.value.set(ly * 0.05 + J('aimX'), -lp * 0.075 + J('aimY') + 0.014 * knee);
      u.joy.value = unit(J('joy'));
      u.sleep.value = unit(J('sleep'));

      // -- the drop on offer
      const given = unit((q[HANDS[1] + 2] - 0.27) / 0.09) * ask;
      gem.visible = given > 0.02;
      gem.position.set(0, -0.222 + (reduced ? 0 : 0.008 * sin(t * 2.6)) + 0.02 * jig, 0.372);
      gem.scale.setScalar(max(0.001, given * (1 + 0.5 * boing)));
      aura.material.opacity = (0.4 + 0.3 * night) * (0.9 + (reduced ? 0 : 0.1 * sin(t * 2.6)));

      // -- light
      shared.night.value = night;
      gold.value.copy(rain).lerp(mint, yes);
      const wet = live * (1 - gone);
      shared.pool.value.copy(gold.value).multiplyScalar(wet * (1 - 0.72 * ask) + 0.1);
      shared.lit.value = given * (0.3 + 0.2 * night) + 0.16 * night * wet * (1 - given);

      // -- weather
      const pondSize = ease((presence - 0.2) / 0.72);
      pond.visible = pondSize * live > 0.01;
      pond.position.y = surface;
      pond.scale.setScalar(max(0.001, pondSize * (0.94 + 0.02 * yes - 0.25 * ask) * mix(0.55, 1, live)));
      puddle.uniforms.time.value = t;
      puddle.uniforms.splash.value = splash;
      puddle.uniforms.amount.value = live * (1 - 0.55 * ask) * pondSize;
      orbit.visible = think > 0.02;
      cyclone.rotation.y = reduced ? 0.4 : -spin * 1.6;
      orbit.position.y = surface + 0.155;
      cyclone.scale.set(mix(0.6, 1, think), max(0.001, think), mix(0.6, 1, think));

      const drawn = snapped ? yes : ease((age - took - 0.06) / 0.5) * ease(yes * 1.4);
      arch.visible = yes > 0.02 && drawn > 0.01;
      arch.position.set(0, surface - 0.005, 0);
      arch.scale.setScalar(max(0.001, mix(0.9, 1, yes)));
      for (let i = 0; i < 3; i++) {
        const front = drawn >= 0.999 ? 1.05 : unit(drawn * 1.25 - 0.12 * i) * 1.02;
        bands[i].grow.value = front;
        bands[i].mesh.visible = front > 0.03;
        bands[i].mesh.geometry.setDrawRange(0, floor((unit(front + 0.01) * bands[i].total) / 72) * 72);
      }

      flow += dt * (0.62 + 0.3 * beat + 0.12 * speak + 0.35 * yes + 0.1 * think);
      let low = 0;
      for (let i = 1; i < RIBS; i++) if (ends[i].y < ends[low].y) low = i;
      const rainy = ease(wet * 2 - 1) * unit(1 - 1.02 * ask);
      drops.visible = mist.visible = wet > 0.01 && (rainy > 0.01 || wound > 0);
      const gx = 0.37 * SIZE * sin(carrier.rotation.y), gz = 0.37 * SIZE * cos(carrier.rotation.y), gy = carrier.position.y - 0.17;
      for (let i = 0; i < DROPS; i++) {
        const phase = (reduced ? 0.23 : flow) + floor(i / RIBS) / 7 + (i % RIBS) * 0.381 + 0.035 * sin(i * 53.4);
        const r = phase - floor(phase), pin = ends[i % RIBS], pour = ends[low];
        const jitter = 0.022 * sin(i * 17.3), fallen = r * (0.35 + 0.65 * r);
        // From the tips, or all off the lowest one when the brim is tipped.
        const some = listen * (i % 7 ? 1 : 0);
        let x = mix(pin.x, pour.x + jitter, some), y = mix(pin.y, pour.y, some) - 0.03, z = mix(pin.z, pour.z + 0.022 * cos(i * 11), some);
        const over = ease((z - 0.2) * 5) * (1 - some);
        x -= 0.05 * dx * r;
        y = mix(y, surface, fallen);
        let bigness = (0.0085 + 0.0065 * (0.5 + 0.5 * sin(i * 74))) * ease(r * 9) * ease((1 - r) * 12);
        bigness *= 1 - over * ease((0.62 - r) * 12);
        let tall = 1.35 + 1.1 * r;
        const a = i * 2.39996;
        if (speak > 0.001) {
          // Up the shaft, over the rim, down outside: a fountain.
          const cup = hat.position.y * SIZE + carrier.position.y, rise = unit(r / 0.42), sink = unit((r - 0.42) / 0.58);
          const reach = 0.07 + 0.455 * ease(r * 1.5) * (0.93 + 0.07 * sin(i * 9)), crest = min(1.815, cup + 0.2 + 0.05 * voice + 0.012 * sin(i * 5));
          x = mix(x, sin(a) * reach, speak); z = mix(z, cos(a) * reach, speak);
          y = mix(y, mix(mix(cup + 0.03, crest, sin((PI / 2) * rise)), surface, sink * sink), speak);
          bigness = mix(bigness, (0.0085 + 0.007 * (0.5 + 0.5 * sin(i * 74))) * ease(r * 9) * ease((1 - r) * 12) * (1 - ease((cos(a) - 0.72) * 9) * ease(sink * 4) * ease((0.8 - sink) * 5)), speak);
          tall = mix(tall, 1.1 + 1.1 * sink, speak);
        }
        if (think > 0.001) {
          const c = a - r * 7.4 + (reduced ? 0 : -spin), reach = mix(0.49, 0.12, r ** 1.25);
          x = mix(x, sin(c) * reach, think); z = mix(z, cos(c) * reach, think); y = mix(y, surface + 0.02 + 0.86 * r ** 1.1, think);
          bigness = mix(bigness, 0.0105 * ease(r * 6) * ease((1 - r) * 5) * (1 - ease((cos(c) - 0.35) * 5) * ease((r - 0.2) * 9) * ease((0.75 - r) * 9)), think);
        }
        if (yes > 0.001) {
          const leap = 4 * r * (1 - r), reach = mix(0.2, 0.52, r);
          x = mix(x, sin(a) * reach, yes); z = mix(z, cos(a) * reach, yes); y = mix(y, surface + leap * (0.24 + 0.2 * sin(i * 4.1) ** 2), yes);
          bigness = mix(bigness, 0.0125 * ease(r * 9) * ease((1 - r) * 9), yes);
        }
        const pull = ease(ask * 1.1) * (1 - given * 0);
        x = mix(x, gx, pull); y = mix(y, gy, pull); z = mix(z, gz, pull);
        const s = max(0.00001, bigness * rainy);
        dummy.position.set(x, y, z);
        dummy.quaternion.identity();
        dummy.scale.set(s, s * tall, s);
        dummy.updateMatrix();
        drops.setMatrixAt(i, dummy.matrix);
        dummy.scale.setScalar(s * 13);
        dummy.updateMatrix();
        mist.setMatrixAt(i, dummy.matrix);
      }
      drops.instanceMatrix.needsUpdate = mist.instanceMatrix.needsUpdate = true;
      mist.material.uniforms.level.value = (0.07 + 0.6 * night) * (1 - 0.62 * listen);

      const burstUp = max(0, 1 - splash) * (1 - gone);
      spray.visible = rainy > 0.01;
      for (let i = 0; i < SPRAY; i++) {
        const a = i * 2.39996, phase = (reduced ? 0.4 : t) * (1.2 + sin(i) * 0.4) + i * 0.618, r = phase - floor(phase);
        const burst = i % 2 ? burstUp : 0;
        const reach = mix(0.36 + 0.12 * r, 0.16 + 0.34 * splash, burst > 0 ? 1 : 0);
        const lift = burst > 0 ? 0.17 * 4 * splash * (1 - splash) * (0.6 + 0.4 * sin(i * 7)) : (0.03 + 0.03 * cos(i * 28) ** 2 + 0.05 * voice) * sin(PI * r);
        const s = max(0.00001, (0.0085 + 0.003 * cos(i * 61)) * (burst > 0 ? 1.3 * sqrt(burstUp) : sin(PI * r)) * rainy);
        dummy.position.set(reach * sin(a), surface + 0.004 + max(0, lift), reach * cos(a));
        dummy.quaternion.identity();
        dummy.scale.set(s, s * 1.25, s);
        dummy.updateMatrix();
        spray.setMatrixAt(i, dummy.matrix);
      }
      spray.instanceMatrix.needsUpdate = true;
    },
  };
}

/** A tube whose thickness changes along it. */
function taper(points: Point[], width: (t: number) => number, steps: number, sides = 14) {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const geo = new TubeGeometry(curve, steps, 1, sides, false), p = geo.getAttribute('position'), n = geo.getAttribute('normal');
  for (let j = 0; j <= steps; j++) {
    const r = width(j / steps);
    for (let i = 0; i <= sides; i++) {
      const k = j * (sides + 1) + i;
      p.setXYZ(k, p.getX(k) + n.getX(k) * (r - 1), p.getY(k) + n.getY(k) * (r - 1), p.getZ(k) + n.getZ(k) * (r - 1));
    }
  }
  return geo;
}

/** A closed ring with a drawn cross-section. */
function ringed(point: (a: number, b: number) => Point, around = 90, across = 22) {
  const vertices: number[] = [], faces: number[] = [], uv: number[] = [];
  for (let j = 0; j < around; j++) {
    for (let i = 0; i < across; i++) {
      vertices.push(...point((turn * j) / around, (turn * i) / across));
      // Folded over, so the seam of the pattern is out of sight against the neck.
      uv.push(j / around, abs(1 - (2 * ((i + across / 2) % across)) / across) * 1.02);
      const a = j * across + i, b = j * across + ((i + 1) % across);
      const c = ((j + 1) % around) * across + i, d = ((j + 1) % around) * across + ((i + 1) % across);
      faces.push(a, c, b, b, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return geo;
}
