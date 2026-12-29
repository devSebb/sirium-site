import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, glow, type Candidate, type Mood } from './kit';

/**
 * A figure built the way a building is. Her gown is a double spiral stair, her body a tulip
 * column, her head a shell niche with one pearl of light in it. Twenty bone ribs spring from her
 * waist and re-span themselves for every state: a tulip bud, a sound shell, a turning lattice
 * tower, an organ, a vaulted passage that lacks its keystone, and the finished arch.
 *
 * The ribs and the stair are redrawn on the CPU each frame (about 20k vertices), so they are
 * ordinary lit, shadowed geometry. Everything is lit from inside by three lights that live in
 * the material: the pearl, the heart and the newel of the stair.
 */

const { PI, sin, cos, sqrt, min, max, exp, abs, floor, tanh } = Math;
const TAU = PI * 2;
const clamp = (x: number) => min(1, max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function ease(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const bell = (a: number) => exp(-a * a);

/** The waist: everything above hangs from here, everything below is stair. */
const WAIST = 0.8;

// ── Material: stone and metal that the figure's own light falls on ─────────────────────────────

interface Lamps {
  pearl: { value: Vector3 };
  heart: { value: Vector3 };
  newel: { value: Vector3 };
  /** Strength of pearl, heart, newel. */
  force: { value: Vector3 };
  ember: { value: Color };
  pearlTint: { value: Color };
  stairTint: { value: Color };
  /** Violet counter-light along the edges, for the night. */
  dusk: { value: Color };
  inlay: { value: Color };
  seamLight: { value: Color };
}

function lit(lamps: Lamps, color: number, roughness: number, metalness = 0, stone = 0) {
  const m = new MeshStandardMaterial({ color, roughness, metalness });
  m.defines = { ...m.defines, BEDDING: stone.toFixed(2) };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lamps);
    shader.vertexShader =
      `varying vec3 vPlace;
      varying vec3 vQuarry;
      #ifdef USE_COLOR
        attribute float goldEdge;
        varying float vEdge;
      #endif
      ` +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        vec4 place = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          place = instanceMatrix * place;
        #endif
        #ifdef USE_COLOR
          vEdge = goldEdge;
        #endif
        vQuarry = place.xyz;
        vPlace = (modelMatrix * place).xyz;`,
      );
    shader.fragmentShader =
      /* glsl */ `
      varying vec3 vPlace;
      varying vec3 vQuarry;
      uniform vec3 pearl, heart, newel, force, ember, pearlTint, stairTint, dusk, inlay;
      #ifdef USE_COLOR
        uniform vec3 seamLight;
        varying float vEdge;
      #endif
      float rock(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float grain(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(mix(rock(i), rock(i + vec2(1, 0)), f.x), mix(rock(i + vec2(0, 1)), rock(i + 1.), f.x), f.y);
      }
      float lamp(vec3 n, vec3 at, float reach) {
        vec3 d = at - vPlace;
        float l2 = dot(d, d);
        return max(0., dot(n, d) / sqrt(l2 + 1e-5) * .8 + .2) * reach / (l2 + reach);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `#include <color_fragment>
          {
            vec2 s = vec2(vQuarry.x + .7 * vQuarry.z, vQuarry.y + .1 * vQuarry.x);
            s.y += .03 * grain(s * 7.);
            float bed = grain(s * vec2(5., 90.)) * .6 + grain(s * vec2(24., 330.)) * .4;
            float pore = smoothstep(.8, .95, grain(s * vec2(90., 210.)));
            diffuseColor.rgb *= 1. + BEDDING * (bed * .5 - .3 - pore * .35);
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `#include <emissivemap_fragment>
          {
            vec3 n = inverseTransformDirection(normal, viewMatrix);
            vec3 axis = vec3(newel.x, clamp(vPlace.y, newel.y, newel.y + .72), newel.z);
            vec3 own = pearlTint * force.x * lamp(n, pearl, .012);
            own += ember * force.y * lamp(n, heart, .05);
            // Mint on gold stone would turn lime, so a cool lamp finds paler stone.
            vec3 body = mix(diffuseColor.rgb, vec3(.75, .55, .3), metalnessFactor * .5);
            float cool = clamp((ember.b - ember.r) * 3., 0., 1.);
            totalEmissiveRadiance += own * mix(body, vec3(dot(body, vec3(.4))) * vec3(.8, 1., 1.05), cool);
            totalEmissiveRadiance += body * stairTint * force.z * lamp(n, axis, .012);
            float edge = pow(clamp(1. - abs(dot(normal, normalize(vViewPosition))), 0., 1.), 2.5);
            // The thin blade glows through the ivory. Keep the bronze webs dark.
            #ifdef USE_COLOR
              totalEmissiveRadiance += seamLight * smoothstep(.15, 1., vEdge);
              float through = smoothstep(.16, .85, vColor.g);
              totalEmissiveRadiance += inlay * through * (.23 + 1.15 * edge + .56 * abs(n.y));
            #else
              totalEmissiveRadiance += inlay * body * (.18 + .32 * edge);
            #endif
            totalEmissiveRadiance += dusk * edge * (.35 + .65 * clamp(n.y * .5 + .5 - n.x * .4, 0., 1.));
          }`,
        );
  };
  return m;
}

/** A filament let into the edge of a rib or a handrail. Solid gilt by day, light by night. */
function filament() {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      gilt: { value: new Color(TONE.gilt) },
      tint: { value: new Color(TONE.light) },
      level: { value: 0.5 },
      flow: { value: 0 },
      surge: { value: 0 },
      head: { value: 2 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vRun;
      varying float vFacing;
      void main() {
        vRun = uv;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz)));
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 gilt, tint;
      uniform float level, flow, surge, head;
      varying vec2 vRun;
      varying float vFacing;
      void main() {
        float bead = pow(.5 + .5 * sin(vRun.x * 9. - flow * 4. + vRun.y * 1.7), 10.);
        float front = exp(-49. * (vRun.x - head) * (vRun.x - head));
        float glow = level * (.55 + .45 * vFacing) + surge * bead + front * 1.4;
        gl_FragColor = vec4(gilt * (.34 + .3 * vFacing) + tint * glow, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ── A strip of geometry that is redrawn every frame ────────────────────────────────────────────

/** [thickness, depth, normal thickness, normal depth] around the section, in unit half-sizes. */
type Section = number[][];

class Sweep {
  readonly geometry = new BufferGeometry();
  private readonly at: Float32Array;
  private readonly normal: Float32Array;
  private readonly m: number;
  constructor(
    count: number,
    private readonly rows: number,
    private readonly section: Section,
    shade?: (t: number, i: number) => Color,
  ) {
    const m = (this.m = section.length);
    const total = count * (rows + 1) * m;
    this.at = new Float32Array(total * 3);
    this.normal = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    const index: number[] = [];
    for (let k = 0; k < count; k++)
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i < m; i++) {
          const a = (k * (rows + 1) + j) * m + i;
          uv[a * 2] = j / rows;
          uv[a * 2 + 1] = k;
          if (j === rows) continue;
          const b = (k * (rows + 1) + j) * m + ((i + 1) % m);
          index.push(a, b, b + m, a, b + m, a + m);
        }
    this.geometry.setAttribute('position', new BufferAttribute(this.at, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('normal', new BufferAttribute(this.normal, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    if (shade) {
      const tone = new Float32Array(total * 3);
      for (let a = 0; a < total; a++) shade(uv[a * 2], a % m).toArray(tone, a * 3);
      this.geometry.setAttribute('color', new BufferAttribute(tone, 3));
    }
    this.geometry.setIndex(index);
  }
  /** Ring j of strip k: centre p, unit thickness axis a, unit depth axis b, half sizes sa and sb. */
  ring(k: number, j: number, p: Vector3, a: Vector3, b: Vector3, sa: number, sb: number) {
    let o = (k * (this.rows + 1) + j) * this.m * 3;
    for (const [x, y, nx, ny] of this.section) {
      const u = x * sa,
        v = y * sb;
      this.at[o] = p.x + a.x * u + b.x * v;
      this.at[o + 1] = p.y + a.y * u + b.y * v;
      this.at[o + 2] = p.z + a.z * u + b.z * v;
      this.normal[o] = a.x * nx + b.x * ny;
      this.normal[o + 1] = a.y * nx + b.y * ny;
      this.normal[o + 2] = a.z * nx + b.z * ny;
      o += 3;
    }
  }
  send() {
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.normal.needsUpdate = true;
  }
}

const round = (n: number): Section =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU;
    return [cos(a), sin(a), cos(a), sin(a)];
  });
/** A blade: broad flat cheeks, a rounded back and a square inner edge for the filament. */
const BLADE: Section = [
  [0.7, -1, 0, -1],
  [0.7, -1, 1, 0],
  [0.78, -0.42, 1, 0],
  [1, -0.36, 0.8, -0.6],
  [1, -0.1, 1, 0],
  [0.8, 0.55, 0.95, 0.2],
  [0.42, 0.9, 0.6, 0.8],
  [0, 1, 0, 1],
  [-0.42, 0.9, -0.6, 0.8],
  [-0.8, 0.55, -0.95, 0.2],
  [-1, -0.1, -1, 0],
  [-1, -0.36, -0.8, -0.6],
  [-0.78, -0.42, -1, 0],
  [-0.7, -1, -1, 0],
  [-0.7, -1, 0, -1],
];
/** The part of the section that is bronze: a deep web behind the bone face. */
const WEB = (i: number) => i < 3 || i > 12;
const BAND: Section = [
  [1, -1, 1, 0],
  [1, 1, 1, 0],
  [1, 1, 0, 1],
  [-1, 1, 0, 1],
  [-1, 1, -1, 0],
  [-1, -1, -1, 0],
  [-1, -1, 0, -1],
  [1, -1, 0, -1],
];

// ── Rib poses ──────────────────────────────────────────────────────────────────────────────────

const PAIRS = 10,
  RIBS = PAIRS * 2,
  POINTS = 9,
  /** Most poses are drawn with six points and resampled. The true arches use all nine. */
  DRAWN = 6,
  SPAN = POINTS * 3 + 4;
// Poses are written in waist space: y = 0 at the waist, +Z toward you.

interface Cue {
  time: number;
  voice: number;
  turn: number;
  breath: number;
  /** 1 when the front arches should be a hair open, 0 when the keystone has closed them. */
  gap: number;
}
type Put = (k: number, x: number, y: number, z: number) => void;
/** The point the blade turns its back on, and the feather: how far it is turned about its own length. */
const FOCUS = POINTS,
  FEATHER = POINTS + 1;

/** Pose i of ten pairs. s is the side, u runs 0 at the front of the waist to 1 at the back. */
type Pose = (put: Put, s: number, u: number, i: number, cue: Cue) => void | 'exact';
const round3 = (put: Put, k: number, phi: number, r: number, y: number) => put(k, r * sin(phi), y, r * cos(phi));

const POSES: Record<Mood, Pose> = {
  // A tulip: low petals turned out in front, tall ones closing over her at the back.
  idle(put, s, u, _i, { breath }) {
    const phi = s * (0.72 + 2.27 * u),
      b = 1 + 0.066 * breath;
    round3(put, 0, phi, 0.07, 0);
    round3(put, 1, phi, 0.19 * b, 0.03);
    round3(put, 2, phi, 0.31 * b, 0.18);
    round3(put, 3, phi, mix(0.37, 0.345, u) * b, mix(0.33, 0.46, u));
    round3(put, 4, phi, mix(0.42, 0.25, u) * b, mix(0.43, 0.75, u));
    round3(put, 5, phi, mix(0.5, 0.05, u) * b, mix(0.48, 0.94, u));
    put(FOCUS, 0, 0.38, 0);
    put(FEATHER, 0.3, 0, 0);
  },
  // A sound shell: every rib swings behind her into one cupped fan.
  listening(put, s, u, _i, { breath }) {
    const a = -0.2 + 1.7 * u,
      L = mix(0.5, 0.6, ease(0, 1, u)) * (1 + 0.032 * breath);
    put(0, s * 0.05, 0, -0.05);
    put(1, s * 0.06 * cos(a), 0.16, -0.13);
    for (let k = 2; k < DRAWN; k++) {
      const q = [0.28, 0.55, 0.8, 1][k - 2];
      put(k, s * q * L * cos(a), 0.34 + q * L * sin(a), -0.29 + 0.42 * q * q);
    }
    put(FOCUS, 0, 0.35, 3);
    put(FEATHER, 0.95, 0, 0);
  },
  // A lattice tower: straight members in two families, turning against each other.
  thinking(put, s, _u, i, { turn }) {
    // Leave the front bay open at head height. The two sets tick in opposite directions.
    const u = i / (PAIRS - 1);
    const crown = s * (1.31 + 3.63 * u + 0.18 * turn);
    const phi = crown - s * (1.98 - 0.15 * turn);
    const low = 0.32 + s * 0.025,
      high = 0.47 + s * 0.025;
    round3(put, 0, phi - s * 0.5, 0.07, 0);
    round3(put, 1, phi - s * 0.1, 0.2, -0.035);
    for (let k = 2; k < DRAWN; k++) {
      const q = [0.08, 0.36, 0.68, 1][k - 2];
      put(k, mix(low * sin(phi), high * sin(crown), q), -0.02 + q * 0.92, mix(low * cos(phi), high * cos(crown), q));
    }
    put(FOCUS, 0, 0.6, 0);
    put(FEATHER, 0.7, 0, 0);
  },
  // Two ranks of pipes that rise in thirds from the voice. The higher rank answers first.
  speaking(put, s, u, i, { voice, time }) {
    const x = s * mix(0.53, 0.028, u);
    const z = -0.21 + 0.62 * x * x;
    const wave = 0.5 + 0.5 * sin(time * 6.2 + x * 11);
    const note = (i % 3) / 2;
    const top = 0.195 + (s < 0 ? 0.63 : 0.43) * (1 - u) + 0.14 * note
      + 0.05 * wave + voice * (0.045 + 0.17 * wave) * (0.4 + u);
    const low = -0.12 + 0.28 * (1 - u) ** 2;
    put(0, s * 0.05, 0, -0.06);
    put(1, x * 0.6, low * 0.4 - 0.08, z * 0.8);
    put(2, x * 0.96, low + 0.0, z);
    put(3, x, low + 0.12, z);
    put(4, x, mix(low + 0.12, top, 0.5), z);
    put(5, x, top, z);
    put(FOCUS, 0, 0.3, 3);
    put(FEATHER, s * (0.52 + 0.6 * voice * (wave - 0.5)), 0, 0);
  },
  // A vaulted passage held out to you. The crown is open: it is waiting for its keystone.
  'needs-you'(put, s, u, _i, { gap, time }) {
    // Stepped like a church door: each arch smaller and further in, all centred on her pearl.
    const z = mix(0.375, 0.0, u) + 0.008 * sin(time * 2.2 - u * 3),
      w = mix(0.35, 0.198, u),
      spring = 0.58 + 0.046 * u,
      foot = mix(-0.3, 0.02, u);
    put(0, s * 0.07, 0, 0.02);
    put(1, s * w * 0.62, foot - 0.01, z * 0.5);
    put(2, s * w * 0.97, foot + 0.07, z * 0.95);
    put(3, s * w, mix(foot, spring, 0.55), z);
    for (let k = 4; k < POINTS; k++) {
      const a = (PI / 2) * (1 - (k - 4) / 4);
      put(k, s * max(w * sin(a), 0.004 + gap * mix(0.066, 0.026, u)), spring + w * cos(a), z);
    }
    put(FOCUS, 0, spring, z - 0.12);
    put(FEATHER, 0.35, 0, 0);
    return 'exact';
  },
  // The arch stands: every rib meets its twin in one great set of concentric rings.
  approved(put, s, u) {
    const r = mix(0.57, 0.225, u),
      y = 0.36,
      z = mix(-0.02, -0.25, u);
    put(0, s * 0.05, 0, -0.05);
    const start = 2.4;
    const foot = start * 0.93;
    put(1, s * (0.03 + r * 0.5 * sin(foot)), (y + r * cos(foot)) * 0.62 - 0.035, mix(-0.06, z, 0.6));
    for (let k = 2; k < POINTS; k++) {
      const a = start * (1 - 0.07 - 0.925 * ((k - 2) / (POINTS - 3)));
      put(k, s * r * sin(a), y + r * cos(a), z);
    }
    put(FOCUS, 0, y, 3);
    put(FEATHER, -0.5, 0, 0);
    return 'exact';
  },
  // Shut: a bud wound closed around her.
  unbound(put, s, u, i) {
    const phi = s * (0.16 + (i / PAIRS) * PI) + 0.1;
    const lift = 1 - 0.04 * u;
    const r = [0.07, 0.15, 0.185, 0.185, 0.11, 0.012],
      h = [0, 0.05, 0.22, 0.46, 0.7, 0.86];
    for (let k = 0; k < DRAWN; k++) round3(put, k, phi + k * 0.26, r[k], h[k] * lift);
    put(FOCUS, 0, 0.4, 0);
  },
};

// ── Fixed parts ────────────────────────────────────────────────────────────────────────────────

function add(parent: Group, m: Material, ...parts: BufferGeometry[]) {
  for (const g of parts) g.deleteAttribute('uv');
  const mesh = new Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts), m);
  parent.add(mesh);
  return mesh;
}
function nest(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
/** A surface from a closed u and an open v. */
function skin(n: number, rows: number, point: (a: number, v: number, p: Vector3) => void, flip = false) {
  const at: number[] = [],
    index: number[] = [],
    p = new Vector3();
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i < n; i++) {
      point((i / n) * TAU, j / rows, p);
      at.push(p.x, p.y, p.z);
      if (!j) continue;
      const a = j * n + i,
        b = j * n + ((i + 1) % n);
      if (flip) index.push(a - n, b, b - n, a - n, a, b);
      else index.push(a - n, b - n, b, a - n, b, a);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
/** A tube along a sampled path. */
function pipe(path: (t: number, p: Vector3) => void, steps: number, radius: number | ((t: number) => number), facets = 8, closed = false) {
  const c = Array.from({ length: steps + 1 }, (_, j) => {
    const p = new Vector3();
    path(j / steps, p);
    return p;
  });
  const t = new Vector3(),
    a = new Vector3(0.3, 0.2, 0.9).normalize(),
    b = new Vector3();
  const frames = c.map((_, j) => {
    const prev = closed ? c[(j - 1 + steps) % steps] : c[max(0, j - 1)],
      next = closed ? c[(j + 1) % steps] : c[min(steps, j + 1)];
    t.subVectors(next, prev).normalize();
    a.addScaledVector(t, -a.dot(t)).normalize();
    b.crossVectors(t, a);
    return [a.clone(), b.clone()];
  });
  return skin(facets, steps, (w, v, p) => {
    const j = Math.round(v * steps),
      r = typeof radius === 'number' ? radius : radius(v);
    p.copy(c[j])
      .addScaledVector(frames[j][0], r * cos(w))
      .addScaledVector(frames[j][1], r * sin(w));
  });
}
const lathe = (rows: number[][], n = 64) => new LatheGeometry(rows.map(([r, y]) => new Vector2(r, y)), n);

export function muse2(): Candidate {
  const root = new Group(),
    body = nest(root),
    chest = nest(body, 0, WAIST, 0),
    neck = nest(chest, 0, 0.4, -0.005),
    // The head tips on the end of the neck, not about its own middle.
    nape = nest(neck, 0, 0.1, -0.046),
    head = nest(nape, 0, 0.108, 0.058);

  body.scale.setScalar(0.96);

  const lamps: Lamps = {
    pearl: { value: new Vector3() },
    heart: { value: new Vector3() },
    newel: { value: new Vector3() },
    force: { value: new Vector3() },
    ember: { value: new Color(TONE.light) },
    pearlTint: { value: new Color(TONE.light) },
    stairTint: { value: new Color(TONE.light) },
    dusk: { value: new Color(0) },
    inlay: { value: new Color(0) },
    seamLight: { value: new Color(0) },
  };
  const bone = lit(lamps, 0xc9b8a0, 0.55, 0.02, 0.18),
    ribbed = lit(lamps, 0xccbba3, 0.5, 0.02, 0.12),
    plaster = lit(lamps, 0xd6bd9d, 0.62, 0.02, 0.32),
    stone = lit(lamps, TONE.travertine, 0.74, 0.02, 0.8),
    dark = lit(lamps, 0x3a2719, 0.5, 0.35),
    ink = lit(lamps, 0x261a1f, 0.42, 0.3),
    brass = lit(lamps, 0xc99a52, 0.3, 0.82);
  bone.side = stone.side = plaster.side = DoubleSide;
  ribbed.vertexColors = true;
  const wire = filament(),
    rail = filament();

  // ── The stair ──
  const TURNS = 1.2,
    FLIGHT = 96;
  const parapet = new Sweep(2, FLIGHT, BAND),
    soffit = new Sweep(2, FLIGHT, BAND),
    hand = new Sweep(2, FLIGHT, round(7)),
    lace = new Sweep(2, FLIGHT, round(5));
  const loose = (g: BufferGeometry, m: Material, parent: Group) => {
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  loose(parapet.geometry, plaster, body);
  loose(soffit.geometry, dark, body);
  loose(hand.geometry, brass, body);
  loose(lace.geometry, rail, body);
  const STEPS = 30;
  const wedge = (() => {
    // One tread, unit radius, swung about +Z: a bullnosed slab with a slight fall to the newel.
    const half = (TAU * TURNS) / STEPS / 2,
      n = 6;
    const at: number[] = [],
      index: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[]) => {
      const o = at.length / 3;
      at.push(...a, ...b, ...c, ...d);
      index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    };
    const p = (r: number, i: number, y: number) => {
      const w = mix(-half * 1.12, half * 1.12, i / n);
      return [r * sin(w), y, r * cos(w)];
    };
    for (let i = 0; i < n; i++) {
      quad(p(0.04, i, 0), p(0.97, i, 0), p(0.97, i + 1, 0), p(0.04, i + 1, 0));
      quad(p(0.04, i + 1, -1), p(0.97, i + 1, -1), p(0.97, i, -1), p(0.04, i, -1));
      quad(p(0.97, i, 0), p(0.97, i, -1), p(0.97, i + 1, -1), p(0.97, i + 1, 0));
    }
    quad(p(0.04, 0, -1), p(0.97, 0, -1), p(0.97, 0, 0), p(0.04, 0, 0));
    quad(p(0.97, n, -1), p(0.04, n, -1), p(0.04, n, 0), p(0.97, n, 0));
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  })();
  const treads = new InstancedMesh(wedge, stone, STEPS * 2);
  treads.frustumCulled = false;
  body.add(treads);
  const newel = add(body, brass, lathe([[0, 0], [0.05, 0], [0.052, 0.012], [0.03, 0.03], [0.02, 0.08], [0.017, 0.3], [0.02, 0.62], [0.034, 0.74], [0.06, WAIST]], 32));

  const shaft = newel.geometry.attributes.position;
  const shaftRest = shaft.array.slice();
  if (shaft instanceof BufferAttribute) shaft.setUsage(DynamicDrawUsage);
  newel.frustumCulled = false;

  // ── The tulip column ──
  // A bodice that opens like a capital. The neckline dips in front and stands up behind the neck.
  const neckline = (a: number) => 0.352 - 0.075 * bell(a / 0.55) - 0.075 * bell((a - TAU) / 0.55) + 0.05 * bell((a - PI) / 0.8);
  const bodice = (inset: number, from: number) => (a: number, v: number, p: Vector3) => {
    const y = mix(from, neckline(a), v),
      q = clamp(y / 0.36);
    let w = 0.064 + 0.1 * ease(0.25, 1.05, q) + 0.02 * bell((q - 0.55) / 0.22);
    let d = 0.058 + 0.034 * ease(0.1, 1, q) + 0.014 * bell((q - 0.6) / 0.25) * max(0, cos(a));
    const flute = 1 + 0.018 * cos(a * 20) * ease(0, 0.2, q) * (1 - ease(0.75, 1, q));
    w = (w - inset) * flute;
    d = (d - inset) * flute;
    p.set(w * sin(a), y, d * cos(a) - 0.004);
  };
  add(chest, bone, skin(120, 40, bodice(0, -0.02)));
  add(chest, dark, skin(120, 12, bodice(0.007, 0.16), true));
  add(
    chest,
    brass,
    pipe((t, p) => bodice(0.0035, 0)(t * TAU, 1, p), 120, 0.0052, 8, true),
    new TorusGeometry(0.078, 0.011, 10, 56).rotateX(PI / 2).translate(0, 0, 0),
    new TorusGeometry(0.07, 0.006, 8, 56).rotateX(PI / 2).translate(0, 0.022, 0),
    new TorusGeometry(0.084, 0.005, 8, 56).rotateX(PI / 2).translate(0, -0.017, 0),
  );
  // A lancet window down the front of the bodice: the heart shows through it.
  const pane = new ShaderMaterial({
    uniforms: { tint: { value: new Color(TONE.light) }, level: { value: 1 } },
    side: DoubleSide,
    vertexShader: 'varying vec2 q; void main(){ q=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level; varying vec2 q;
      void main() {
        float x = abs(q.x - .5) * 2.;
        float core = exp(-x * x * 3.5) * smoothstep(0., .5, q.y);
        vec3 fire = mix(tint * vec3(1., .62, .3), mix(tint, vec3(1.), .45) * 1.25, clamp(core * level, 0., 1.));
        gl_FragColor = vec4(mix(vec3(.045, .022, .014), fire, clamp(core * level * 1.6, 0., 1.)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const jamb = (h: number) => 0.017 * (h < 0.62 ? 1 : sqrt(max(0, 1 - ((h - 0.62) / 0.38) ** 1.7)));
  const front = (x: number, h: number, out: number, p: Vector3) => {
    const y = mix(0.05, 0.235, h),
      a = Math.asin(max(-1, min(1, x / 0.1)));
    // Read the profile at this height: v is solved from y.
    const v = y / neckline(a);
    bodice(-out, 0)(a < 0 ? a + TAU : a, v, p);
  };
  {
    const at: number[] = [],
      uv: number[] = [],
      index: number[] = [],
      p = new Vector3();
    const rows = 22;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= 4; i++) {
        const h = j / rows;
        front(jamb(h) * (i / 2 - 1), h, 0.0022, p);
        at.push(p.x, p.y, p.z);
        uv.push(i / 4, h);
        if (j && i) {
          const a = j * 5 + i;
          index.push(a - 6, a - 5, a, a - 6, a, a - 1);
        }
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(index);
    chest.add(new Mesh(g, pane));
    const edge = (t: number, p2: Vector3) => {
      const side = t < 0.5 ? -1 : 1,
        h = t < 0.5 ? t * 2 : 2 - t * 2;
      front(side * (jamb(h) + 0.002), h, 0.003, p2);
    };
    add(chest, brass, pipe(edge, 60, 0.0034, 6));
  }

  // ── Neck and head ──
  add(
    neck,
    bone,
    skin(32, 24, (a, v, p) => {
      const y = mix(-0.14, 0.118, v),
        r = 0.029 + 0.024 * ease(0.1, -0.16, y) + 0.006 * ease(0.03, 0.1, y);
      p.set(r * sin(a), y, r * cos(a) - 0.044 * v * v - 0.004);
    }),
  );
  add(neck, brass, ...[-0.02, -0.004, 0.012].map((y) => new TorusGeometry(0.0385 - 0.06 * (y + 0.02), 0.0036, 8, 40).rotateX(PI / 2 + 0.12).translate(0, y, -0.015)));

  // The niche: a pointed oval opening, a fluted shell inside it, a smooth swept-back dome outside.
  const outline = (a: number, p: Vector3) => {
    const c = cos(a),
      s = sin(a);
    p.set(0.098 * s * (1 + 0.12 * c), 0.128 * c + 0.03 * exp(-((min(a, TAU - a) / 0.42) ** 2)), 0);
    p.z = 0.062 - 0.05 * max(0, c) ** 2 - 0.018 * (s * s);
  };
  const shell = (a: number, v: number, p: Vector3) => {
    outline(a, p);
    // v: 0 at the rim, 1 at the pole behind and above.
    const g = cos((v * PI) / 2),
      swell = 1 + 0.2 * sin(v * PI) * (1 - 0.3 * v);
    p.x *= g * swell;
    p.y = p.y * g * swell + 0.075 * (1 - g);
    p.z = p.z * g - 0.185 * sin((v * PI) / 2) ** 1.15;
    const rib = 1 - 0.012 * abs(sin(a * 9)) * ease(0.08, 0.4, v) * (1 - ease(0.85, 1, v));
    p.x *= rib;
    p.y *= rib;
  };
  add(head, bone, skin(144, 36, shell));
  const FLUTES = 13;
  const niche = (a: number, v: number, p: Vector3) => {
    outline(a, p);
    const g = 1 - v;
    const scallop = abs(sin((a * FLUTES) / 2));
    p.x *= g * 0.985;
    p.y = p.y * g * 0.985 - 0.012 * v;
    p.z = p.z * g - 0.1 * sin((v * PI) / 2) ** 0.8 - 0.014 * scallop * sin(v * PI) ** 0.7;
  };
  add(head, ink, skin(FLUTES * 12, 22, niche, true));
  const arris: BufferGeometry[] = [];
  for (let i = 0; i < FLUTES; i++)
    arris.push(
      pipe(
        (t, p) => {
          niche((i / FLUTES) * TAU, 0.02 + t * 0.71, p);
          p.z += 0.002;
        },
        14,
        (t) => 0.0028 * (1 - 0.94 * t),
        5,
      ),
    );
  add(head, brass, ...arris, pipe((t, p) => outline(t * TAU, p), 120, 0.0062, 10, true));
  const pearlSkin = new MeshStandardMaterial({ color: TONE.lightHot, roughness: 0.25, emissive: TONE.light, emissiveIntensity: 1.6 });
  const pearl = new Mesh(new SphereGeometry(0.034, 32, 22), pearlSkin);
  // A translucent lip of honey around the light. Keep the centre warm white.
  pearlSkin.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
       outgoingLight = mix(emissive * .45, outgoingLight, smoothstep(.22, .96, facing));
       #include <opaque_fragment>`,
    );
  };
  head.add(pearl);
  const pearlGlow = glow(TONE.light, 0.3);
  pearl.add(pearlGlow);

  // ── The ribs ──
  const LENGTH = 56;
  const boneTone = new Color(1, 1, 1),
    webTone = new Color(0.34, 0.2, 0.11),
    tone = new Color();
  const blades = new Sweep(RIBS, LENGTH, BLADE, (q2, i) =>
      tone.copy(WEB(i) ? webTone : boneTone).multiplyScalar(0.5 + 0.5 * ease(0, 0.4, q2)),
    ),
    cores = new Sweep(RIBS, LENGTH, round(5));
  const gilding = new Float32Array(blades.geometry.attributes.position.count);
  for (let i = 0; i < gilding.length; i++) {
    const facet = i % BLADE.length;
    gilding[i] = facet === 3 || facet === 11 || facet === 7 ? 1 : 0;
  }
  blades.geometry.setAttribute('goldEdge', new BufferAttribute(gilding, 1));
  const ribs = loose(blades.geometry, ribbed, chest);
  const filamentMesh = loose(cores.geometry, wire, chest);
  const finial = new InstancedMesh(
    lathe([[0, -0.008], [0.006, -0.006], [0.0072, 0], [0.006, 0.006], [0, 0.009]], 14),
    brass,
    RIBS,
  );
  finial.frustumCulled = false;
  chest.add(finial);
  // A flared brass lip with a returned inner edge on each sounding pipe.
  const pipeBrass = lit(lamps, TONE.gilt, 0.24, 0.76);
  const bells = new InstancedMesh(
    lathe([[0.006, -0.1], [0.013, -0.096], [0.013, -0.089], [0.009, -0.087],
      [0.011, -0.032], [0.018, -0.012], [0.022, -0.006], [0.022, 0], [0.017, 0.002],
      [0.014, -0.006], [0.006, -0.045]], 18),
    pipeBrass, RIBS,
  );
  bells.frustumCulled = false;
  chest.add(bells);

  const state = new Float32Array(RIBS * SPAN),
    speed = new Float32Array(RIBS * SPAN),
    goal = new Float32Array(SPAN),
    part = new Float32Array(SPAN + 2);
  const put: Put = (k, x, y, z) => {
    part[k * 3] = x;
    part[k * 3 + 1] = y;
    part[k * 3 + 2] = z;
  };
  const six = new Float32Array(DRAWN * 3);
  function resample() {
    for (let i = 0; i < six.length; i++) six[i] = part[i];
    for (let k = 1; k < POINTS; k++) {
      const f = (k / (POINTS - 1)) * (DRAWN - 1),
        i = min(DRAWN - 2, floor(f));
      for (let c = 0; c < 3; c++)
        part[k * 3 + c] = catmull(
          six[max(0, i - 1) * 3 + c],
          six[i * 3 + c],
          six[i * 3 + 3 + c],
          six[min(DRAWN - 1, i + 2) * 3 + c],
          f - i,
        );
    }
  }
  const cue: Cue = { time: 0, voice: 0, turn: 0, breath: 0, gap: 1 };

  // ── The orbital ring ──
  const orbit = nest(body);
  const hoop = nest(orbit);
  {
    const ticks: BufferGeometry[] = [];
    for (let i = 0; i < 48; i++) {
      const g = new TorusGeometry(1, i % 4 ? 0.006 : 0.011, 5, 2, 0.012).rotateZ((i / 48) * TAU);
      g.scale(1.022, 1.022, 1);
      ticks.push(g);
    }
    add(hoop, brass, new TorusGeometry(1, 0.0125, 10, 160), new TorusGeometry(1.045, 0.004, 6, 160), ...ticks);
  }
  const moon = add(hoop, pearlSkin, new SphereGeometry(0.036, 18, 12).translate(1, 0, 0));
  const moonGlow = glow(TONE.light, 0.3);
  moonGlow.position.x = 1;
  hoop.add(moonGlow);

  // ── The keystone ──
  const key = nest(chest);
  const jewel = new MeshStandardMaterial({ color: TONE.amber, roughness: 0.3, emissive: TONE.amber });
  // Coloured glass with a gilt bevel and a bright window. Preserve saturation in direct sun.
  const glass = new ShaderMaterial({
    uniforms: { tint: { value: new Color() }, light: { value: 1 } },
    vertexShader: `
      varying vec3 p;
      varying vec3 n;
      void main() {
        p = position;
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float light;
      varying vec3 p;
      varying vec3 n;
      void main() {
        float facet = .65 + .35 * dot(normalize(n), normalize(vec3(-.4, .5, 1.)));
        float edge = smoothstep(.024, .041, abs(p.x) - .21 * p.y);
        vec3 color = tint * light * facet * (1. - .52 * edge + 3. * p.y);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`,
  });
  {
    // A voussoir: wider at the top, bevelled, with a lit lancet let through it and a brass cap.
    const slab = (points: number[][], depth: number, bevel: number) => {
      const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
      return new ExtrudeGeometry(shape, {
        depth: depth - bevel * 2,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 2,
        steps: 1,
      }).translate(0, 0, -depth / 2 + bevel);
    };
    const wedge2 = (w0: number, w1: number, y0: number, y1: number) => [
      [-w0, y0],
      [w0, y0],
      [w1, y1],
      [-w1, y1],
    ];
    const lancet = (w: number, y0: number, y1: number) => {
      const out = [
        [-w, y0],
        [w, y0],
      ];
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * 2 - 1;
        out.push([-w * a, y1 - w * 1.5 * abs(a) ** 1.8]);
      }
      return out;
    };
    add(key, glass, slab(wedge2(0.03, 0.05, -0.046, 0.044), 0.074, 0.005));
    add(
      key,
      brass,
      slab(wedge2(0.054, 0.057, 0.049, 0.056), 0.084, 0.002),
      slab(wedge2(0.03, 0.031, -0.053, -0.05), 0.08, 0.002),
      slab(lancet(0.0225, -0.036, 0.0385), 0.0765, 0.0015),
    );
    add(key, ink, slab(lancet(0.0195, -0.033, 0.0355), 0.0795, 0.001));
    add(key, jewel, slab(lancet(0.015, -0.029, 0.031), 0.083, 0.001));
  }
  const keyGlow = glow(TONE.amber, 0.44);
  keyGlow.position.z = -0.07;
  key.add(keyGlow);
  const heartGlow = glow(TONE.light, 0.4);
  heartGlow.position.set(0, 0.2, 0.1);
  chest.add(heartGlow);

  // The lamps are placed in the world just before anything lit by them is drawn.
  const place = () => {
    lamps.pearl.value.set(0, 0, 0.02).applyMatrix4(pearl.matrixWorld);
    lamps.heart.value.set(0, 0.16, 0).applyMatrix4(chest.matrixWorld);
    lamps.newel.value.set(0, 0.02, 0).applyMatrix4(body.matrixWorld);
  };
  root.traverse((o) => {
    if (o instanceof Mesh) o.onBeforeRender = place;
  });

  // ── Working vectors ──
  const p = new Vector3(),
    q = new Vector3(),
    tan = new Vector3(),
    A = new Vector3(),
    B = new Vector3(),
    focus = new Vector3(),
    one = new Vector3(1, 1, 1),
    UP = new Vector3(0, 1, 0);
  const unturn = new Quaternion();
  // Ease into the envelope in body space, leaving room for the full cross-section.
  function contain(point: Vector3, radius: number, ceiling: number) {
    point.applyQuaternion(chest.quaternion);
    const r = sqrt(point.x * point.x + point.z * point.z);
    const start = radius - 0.055;
    if (r > start) {
      const scale = (start + 0.055 * tanh((r - start) / 0.055)) / r;
      point.x *= scale;
      point.z *= scale;
    }
    point.y = min(ceiling - waist, point.y);
    point.applyQuaternion(unturn);
  }
  const matrix = new Matrix4(),
    quat = new Quaternion(),
    size = new Vector3();

  /** Where the newel is at height v (0 floor, 1 waist): the body can sway like a mast. */
  let swayX = 0,
    swayZ = 0;
  const bend = (v: number) => (v - 1) * (v - 1);

  let waist = WAIST;
  function drawStair(phase: number, built: number, flare: number, ripple: number, t: number) {
    const R = (v: number) => 0.07 + 0.335 * flare * (1 - v) ** 1.7 + 0.055 * sin(v * PI) ** 1.5;
    const Y = (v: number) => 0.042 + (waist - 0.06 - 0.042) * v ** 0.94;
    const turn = TAU * TURNS;
    for (let k = 0; k < 2; k++) {
      for (let j = 0; j <= FLIGHT; j++) {
        const raw = j / FLIGHT,
          v = min(raw, built),
          a = phase + k * PI + v * turn,
          r = R(v),
          tall = (0.014 + 0.062 * (1 - v) ** 0.9) * ease(0, 0.05, v + 0.02) * ease(0, 0.06, built - raw + 0.02);
        const lift = ripple * 0.018 * ease(0, 0.16, v) * sin(v * 16 - t * 7);
        p.set(swayX * bend(v) + r * sin(a), Y(v) + lift, swayZ * bend(v) + r * cos(a));
        A.set(sin(a), 0.28, cos(a)).normalize();
        B.set(-sin(a) * 0.28, 1, -cos(a) * 0.28).normalize();
        q.copy(p).addScaledVector(B, tall * 0.55);
        parapet.ring(k, j, q, A, B, 0.0045, tall);
        q.copy(p).addScaledVector(B, tall * 1.55 + 0.004);
        hand.ring(k, j, q, A, B, 0.0068, 0.0068);
        q.copy(p).addScaledVector(B, -tall * 0.45 - 0.004);
        lace.ring(k, j, q, A, B, 0.0042, 0.0042);
        // The dark lining under the flight, tucked inside the parapet.
        A.set(sin(a), 0, cos(a));
        q.copy(p).addScaledVector(A, -r * 0.5);
        q.y -= 0.03;
        soffit.ring(k, j, q, A, UP, r * 0.49, 0.004);
      }
      for (let i = 0; i < STEPS; i++) {
        const v = (i + 0.5) / STEPS,
          a = phase + k * PI + v * turn,
          grown = ease(v - 0.02, v + 0.1, built * 1.1),
          r = R(v) * grown;
        quat.setFromAxisAngle(UP, a);
        p.set(swayX * bend(v), Y(v) + ripple * 0.018 * ease(0, 0.16, v) * sin(v * 16 - t * 7) - (1 - grown) * 0.006, swayZ * bend(v));
        matrix.compose(p, quat, size.set(max(0.001, r), 0.026, max(0.001, r)));
        treads.setMatrixAt(k * STEPS + i, matrix);
      }
    }
    for (let i = 0; i < shaft.count; i++) {
      const offset = bend(shaftRest[i * 3 + 1] / WAIST);
      shaft.setX(i, shaftRest[i * 3] + swayX * offset);
      shaft.setZ(i, shaftRest[i * 3 + 2] + swayZ * offset);
    }
    shaft.needsUpdate = true;
    treads.instanceMatrix.needsUpdate = true;
    parapet.send();
    soffit.send();
    hand.send();
    lace.send();
  }

  const catmull = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const slope = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (c - a + 2 * (2 * a - 5 * b + 4 * c - d) * t + 3 * (3 * b - a - 3 * c + d) * t * t);

  function drawRibs(grown: number, speech: number, clearance: number) {
    for (let n = 0; n < RIBS; n++) {
      const o = n * SPAN,
        fo = o + FOCUS * 3;
      focus.set(state[fo], state[fo + 1], state[fo + 2]);
      const feather = state[o + FEATHER * 3] * (n % 2 ? 1 : -1),
        cf = cos(feather),
        sf = sin(feather);
      const full = ease(0.35 * ((n >> 1) / PAIRS), 0.65 + 0.35 * ((n >> 1) / PAIRS), grown);
      const reach = max(0.02, full);
      for (let j = 0; j <= LENGTH; j++) {
        const t = j / LENGTH,
          f = t * reach * (POINTS - 1),
          i = min(POINTS - 2, floor(f)),
          m = f - i;
        const a = o + max(0, i - 1) * 3,
          b = o + i * 3,
          c = b + 3,
          d = o + min(POINTS - 1, i + 2) * 3;
        p.set(
          catmull(state[a], state[b], state[c], state[d], m),
          catmull(state[a + 1], state[b + 1], state[c + 1], state[d + 1], m),
          catmull(state[a + 2], state[b + 2], state[c + 2], state[d + 2], m),
        );
        tan
          .set(
            slope(state[a], state[b], state[c], state[d], m),
            slope(state[a + 1], state[b + 1], state[c + 1], state[d + 1], m),
            slope(state[a + 2], state[b + 2], state[c + 2], state[d + 2], m),
          )
          .normalize();
        // Sweep the ribs wide on their way from behind the hood to the front doorway.
        p.x += (n % 2 ? 1 : -1) * clearance * ease(0.17, 0.56, p.y);
        contain(p, 0.587, 1.883);
        B.subVectors(p, focus);
        B.addScaledVector(tan, -B.dot(tan)).normalize();
        A.crossVectors(B, tan);
        q.copy(A);
        A.multiplyScalar(cf).addScaledVector(B, sf);
        B.multiplyScalar(cf).addScaledVector(q, -sf);
        const deep = 0.0105 + 0.024 * sin(PI * min(1, t * 0.9 + 0.1)) ** 0.9 * (1 - 0.25 * t),
          thin = (0.0092 - 0.0052 * t) * ease(-0.02, 0.05, full);
        blades.ring(n, j, p, A, B, thin, deep);
        q.copy(p).addScaledVector(B, -deep);
        cores.ring(n, j, q, A, B, thin * 0.5, thin * 0.5);
      }
      quat.setFromUnitVectors(UP, tan);
      matrix.compose(p, quat, size.copy(one).multiplyScalar(max(0.001, full)));
      finial.setMatrixAt(n, matrix);
      if (speech > 0.001) {
        // A pipe can point inward mid-swing. Retract the sleeve before its heel swings out.
        q.copy(p).applyQuaternion(chest.quaternion);
        A.copy(tan).applyQuaternion(chest.quaternion);
        const radial = (0.6 - sqrt(q.x * q.x + q.z * q.z)) / max(0.001, 0.1 * sqrt(A.x * A.x + A.z * A.z));
        const vertical = (1.9 - waist - q.y) / max(0.001, -0.1 * A.y);
        size.setScalar(max(0.001, full * speech));
        size.y = min(size.y, radial, vertical);
        matrix.compose(p, quat, size);
        bells.setMatrixAt(n, matrix);
      }
    }
    bells.visible = speech > 0.001;
    bells.instanceMatrix.needsUpdate = bells.visible;
    finial.instanceMatrix.needsUpdate = true;
    blades.send();
    cores.send();
  }

  const yaw = new Follow(0, 0.13),
    pitch = new Follow(0, 0.12),
    gazeX = new Follow(0, 0.028),
    gazeY = new Follow(0, 0.032),
    twist = new Follow(0, 0.3),
    talk = new Follow(0, 0.05),
    sunk = new Spring(0, 70, 13),
    leanX = new Spring(0, 60, 9),
    leanZ = new Spring(0, 60, 9),
    vault = new Spring(0, 119, 18),
    bow = new Spring(0, 90, 13),
    tilt = new Spring(0, 90, 11),
    nod = new Spring(0, 120, 10),
    keyX = new Spring(0, 160, 17),
    keyY = new Spring(0.6, 160, 17),
    keyZ = new Spring(0.5, 160, 17),
    keySize = new Spring(0, 170, 15),
    ringX = new Spring(0, 40, 8),
    ringY = new Spring(0, 40, 8),
    ringZ = new Spring(0, 40, 8),
    ringPitch = new Spring(0, 40, 7),
    ringRoll = new Spring(0, 40, 7),
    ringSize = new Spring(0.4, 60, 10);
  const gold = new Color(TONE.light),
    hot = new Color(TONE.lightHot),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber),
    honey = new Color(0xff8505),
    jade = new Color(0x19e6a2);
  let since = 9,
    last: Mood = 'idle',
    climb = 0,
    spin = 0,
    fresh = true;

  return {
    root,
    update(f) {
      const { weight: w, night, presence, reduced, mood } = f;
      const dt = reduced ? 0 : f.dt,
        t = reduced ? 0.6 : f.time;
      root.visible = presence > 0.001;
      if (mood !== last) {
        last = mood;
        since = 0;
      }
      since = dt <= 0 ? 9 : since + dt;
      // The keystone lands before light travels through the vault.
      const sealing = mood === 'approved' ? 1 - ease(0.29, 0.37, since) : 0;
      const ask = w['needs-you'] + w.approved * sealing,
        yes = w.approved * (1 - sealing),
        off = w.unbound,
        hear = w.listening,
        think = w.thinking,
        say = w.speaking,
        live = 1 - off,
        awake = live * ease(0.26, 0.65, presence);
      const v = talk.to(say * (reduced ? 0.6 : f.voice), dt);
      const beat = reduced ? 0 : f.beat;
      const breath = reduced ? 0 : sin(t * 1.5) * live;

      // The keystone lands 0.3 s into approval. Until then she still holds the open vault.
      const landing = mood === 'approved' ? since : 9;
      const struck = landing < 0.3 ? 0 : 1;
      const jolt = mood === 'approved' && since < 2 ? ease(0.27, 0.36, since) * exp(-max(0, since - 0.36) * 7) : 0;

      // ── Ribs ──
      const ly = yaw.to(f.look.yaw * live, dt),
        lp = pitch.to(f.look.pitch * live, dt);
      body.rotation.y = 0.35 * ly;
      const dx = leanX.to(reduced ? 0 : tanh(f.travel.x * 2.15) * live, dt);
      const dz = leanZ.to(reduced ? 0 : tanh(f.travel.z * 2.15) * live, dt);
      const length = max(1, sqrt(dx * dx + dz * dz));
      const lx = (dx * cos(body.rotation.y) - dz * sin(body.rotation.y)) / length;
      const lz = (dz * cos(body.rotation.y) + dx * sin(body.rotation.y)) / length;
      const travel = 1 - 0.86 * (ask + yes);
      cue.time = t;
      cue.voice = v;
      cue.breath = breath;
      cue.gap = mood === 'approved' ? 0.25 : 1;
      // The lattice turns by ticks, with a rest at each.
      const beatTime = t * 0.9,
        tick = floor(beatTime) + ease(0, 0.45, beatTime - floor(beatTime));
      cue.turn = reduced ? 0.3 : 0.9 * sin(tick * 0.55);
      // Anticipation: a short breath in before the vault is offered.
      const gather = mood === 'needs-you' ? 1 - 0.23 * bell((since - 0.14) / 0.09) + 0.09 * bell((since - 0.43) / 0.14) : 1;
      const bounce = mix(0.78, 0.42, yes);
      const shut = 1 - ease(0.18, 0.82, presence);
      // Unroll the ribs like a shallow bowl before they stand up around the hood.
      const open = ease(0.16, 0.5, presence) * (1 - ease(0.5, 0.88, presence));
      for (let n = 0; n < RIBS; n++) {
        const i = n >> 1,
          s = n % 2 ? 1 : -1,
          u = i / (PAIRS - 1);
        goal.fill(0);
        part.fill(0);
        let sum = 0;
        for (const m of MOODS) {
          let k = w[m];
          if (mood === 'approved' && !struck) k = m === 'needs-you' ? 1 : 0;
          else if (mood === 'approved') k = m === 'approved' ? 1 : 0;
          k = k * (1 - shut) + (m === 'unbound' ? shut : 0);
          if (k < 0.002) continue;
          part[FEATHER * 3] = 0;
          if (POSES[m](put, s, u, i, cue) !== 'exact') resample();
          for (let c = 0; c < SPAN; c++) goal[c] += k * part[c];
          sum += k;
        }
        // The leading petals keep an open sightline while the rear rank streams behind.
        const petal = s * (0.72 + 2.27 * u);
        const leading = ease(0, 0.42, lx * sin(petal) + lz * cos(petal));
        const trail = travel * (1 - (0.84 * w.idle + 0.52 * think) * (1 - ease(0.14, 0.67, u)))
          * (1 - 0.88 * w.idle * leading);
        const k = mix(150, 78, u) * (mood === 'approved' && struck ? 1.25 : 1),
          c = 2 * sqrt(k) * bounce;
        for (let e = 0; e < SPAN; e++) {
          const o = n * SPAN + e;
          const along = floor(e / 3) / (POINTS - 1);
          const span = e < FOCUS * 3 && e % 3 !== 1;
          const drag = span ? -trail * (0.1 + 0.32 * along) * along * along * (e % 3 ? lz : lx) : 0;
          const unfold = e >= FOCUS * 3 ? 1 : span ? gather + open * 0.57 : 1 - 0.69 * open;
          const to = drag + (goal[e] / sum) * unfold;
          if (dt <= 0 || fresh) {
            state[o] = to;
            speed[o] = 0;
          } else {
            for (let h = 0; h < 2; h++) {
              const step = min(dt, 1 / 30) / 2;
              speed[o] += (k * (to - state[o]) - c * speed[o]) * step;
              state[o] += speed[o] * step;
            }
          }
        }
      }
      fresh = false;
      // ── Body ──
      const reachOut = bow.to(ask, dt);
      swayX = -0.17 * lx + 0.012 * sin(t * 0.8) * live * (reduced ? 0 : 1) + 0.03 * hear;
      swayZ = -0.17 * lz - 0.05 * reachOut;
      const sway = max(1, sqrt(swayX * swayX + swayZ * swayZ) / 0.165);
      swayX /= sway;
      swayZ /= sway;

      chest.rotation.set(0.31 * travel * lz + 0.13 * reachOut + 0.05 * off - 0.03 * yes, 0, -0.31 * travel * lx - 0.05 * hear, 'YXZ');

      const climbed = ease(0.05, 0.6, presence);
      waist = mix(0.3, WAIST, climbed) - sunk.to(0.17 * off, dt) + 0.009 * breath - 0.04 * jolt;
      chest.position.set(0, waist, 0);
      unturn.copy(chest.quaternion).invert();
      const passage = clamp(vault.to(ask, dt));
      const clearance = 0.2 * sin(PI * passage) * (1 - yes);
      drawRibs(ease(0, 0.77, presence), ease(0.25, 0.94, say) * awake, clearance);
      climb += dt * (0.12 * live + 1.5 * think + 0.25 * say);
      if (reduced) climb = 0.4;
      drawStair(climb + twist.to(0.5 * hear - 0.4 * ask, dt), ease(-0.2, 0.75, presence), 1 + 0.04 * off - 0.05 * hear + 0.06 * yes + 0.05 * reachOut, say * v + 0.7 * jolt, t);
      newel.scale.y = waist / WAIST;
      const risen = ease(0, 0.4, presence);
      newel.scale.x = newel.scale.z = max(0.01, risen);
      chest.scale.setScalar(max(0.001, risen));
      nape.scale.setScalar(mix(0.6, 1.1, ease(0.26, 0.65, presence)));

      // A glance leads the hood. A second, smaller nod answers the first.
      const study = reduced ? 0 : bell(((t % 6.7) - 3.1) / 0.77) * (w.idle + hear);
      const glance = reduced ? 0 : (ease(2.39, 2.47, t % 6.7) - ease(3.31, 3.44, t % 6.7)) * (w.idle + hear);
      const checkStone = mood === 'needs-you' ? bell((since - 0.44) / 0.2) : 0;
      neck.position.y = 0.4 - 0.035 * reachOut;
      const dip = nod.to(beat * (0.23 * hear + 0.14 * ask + 0.09 * say)
        + yes * (0.27 * bell((since - 0.42) / 0.12) - 0.16 * bell((since - 0.76) / 0.2))
        - 0.09 * study - 0.18 * checkStone + 0.065 * breath, dt);
      neck.rotation.set(0.025 + 0.3 * lp + 0.055 * reachOut + 0.12 * off - 0.04 * think, 0.27 * ly, 0, 'YXZ');
      nape.rotation.set(
        0.65 * lp - 0.12 * reachOut + 0.22 * off - 0.12 * think - 0.11 * yes + dip + 0.09 * v,
        0.4 * ly + 0.17 * sin(tick * 1.3) * think - 0.08 * study,
        tilt.to(-0.36 * hear + 0.15 * think + 0.17 * ask - 0.09 * w.idle + 0.21 * study - 0.18 * ly, dt) + 0.044 * breath,
        'YXZ',
      );

      // ── Pearl ──
      const blinkTime = t % 7.3;
      const blink = reduced ? 0 : max(bell((blinkTime - 2.48) / 0.072), bell((blinkTime - 6.1) / 0.078),
        0.84 * bell((blinkTime - 6.34) / 0.055));
      const shine = awake * (1 - 0.91 * blink);
      const gx = gazeX.to(f.look.yaw * live, dt);
      const gy = gazeY.to(f.look.pitch * live, dt);
      pearl.position.set(
        0.045 * tanh(1.4 * gx + 1.7 * (gx - ly) - 0.43 * glance + 0.53 * think * sin(tick * 1.3)),
        0.007 - 0.043 * tanh(1.8 * gy + 2 * (gy - lp)) + 0.013 * think + 0.012 * glance - 0.008 * blink + 0.024 * checkStone,
        0.017 + 0.015 * reachOut + 0.012 * hear,
      );
      const dilation = (0.24 + 0.76 * awake) *
        (1 + 0.21 * hear - 0.16 * think + 0.16 * beat + 0.12 * ask + 0.09 * yes + 0.08 * study + 0.05 * breath);
      pearl.scale.set(1 + 0.07 * blink, 1.08 - 1.01 * blink, 1 - 0.45 * blink).multiplyScalar(dilation);
      pearlSkin.emissive.copy(gold).lerp(mint, yes * 0.75).lerp(amber, ask * 0.5);
      pearlSkin.color.copy(hot).multiplyScalar(0.25 + 0.75 * awake);
      pearlSkin.emissiveIntensity = shine * (1.3 + 0.7 * night + 0.7 * v);
      pearlGlow.material.color.copy(pearlSkin.emissive);
      pearlGlow.material.opacity = shine * (0.32 + 0.24 * night + 0.2 * v);
      lamps.pearlTint.value.copy(pearlSkin.emissive);

      // ── Own light ──
      lamps.ember.value.copy(gold).lerp(honey, ask).lerp(mint, yes);
      lamps.inlay.value.copy(gold).lerp(honey, ask).lerp(jade, yes)
        .multiplyScalar(night * (0.055 + 0.56 * live + 0.05 * breath) + 0.23 * ask + 0.21 * yes);
      lamps.seamLight.value.copy(gold).lerp(honey, ask).lerp(mint, yes)
        .multiplyScalar(live * (night * (0.73 + 0.17 * breath) + 0.32 * ask + 0.36 * yes + 0.28 * v));
      pipeBrass.emissive.copy(gold).multiplyScalar(0.07 + 0.28 * night + 0.75 * v);
      const day = 1 - night;
      lamps.force.value.set(
        shine * (0.8 * day + 2.4 * night + 0.8 * v),
        awake * (0.35 * day + 2 * night + (0.55 + 0.5 * night) * ask + 0.4 * v + 1.3 * yes),
        live * ease(0.1, 0.6, presence) * (0.5 * day + 1.6 * night + 0.6 * say * v),
      );
      lamps.stairTint.value.copy(gold).lerp(mint, yes * 0.2);
      lamps.dusk.value.set(TONE.violet).multiplyScalar(night * (0.5 + 0.35 * live));
      const u1 = wire.uniforms,
        u2 = rail.uniforms;
      (u1.tint.value as Color).copy(gold).lerp(amber, ask).lerp(mint, yes);
      (u2.tint.value as Color).copy(gold).lerp(mint, yes);
      u1.level.value = awake * (0.18 + 1.15 * night + 0.75 * ask + 0.7 * yes);
      u2.level.value = live * (0.2 + 1.0 * night + 0.35 * yes);
      u1.surge.value = awake * (0.25 + 0.9 * v + 0.5 * think + 0.5 * hear + 0.9 * ask);
      u2.surge.value = live * (0.25 + 0.6 * think + 0.6 * v);
      // Listening draws light in along the ribs, speaking sends it out.
      spin += dt * (hear > 0.5 ? -1.4 : 0.6 + 1.6 * say);
      u1.flow.value = reduced ? 0.4 : spin;
      u2.flow.value = reduced ? 0.4 : spin;
      u1.head.value = mood === 'approved' ? 1.25 - max(0, since - 0.3) * 1.8 : 2;
      u2.head.value = mood === 'approved' ? 1.1 - max(0, since - 0.6) * 1.5 : 2;
      pane.uniforms.tint.value.copy(lamps.ember.value);
      pane.uniforms.level.value = awake * (0.95 + 0.4 * ask + 0.5 * v + 0.12 * breath);
      heartGlow.material.color.copy(lamps.ember.value);
      heartGlow.material.opacity = awake * (0.16 + 0.22 * night + 0.3 * ask + 0.2 * v);

      // ── Ring ──
      const flat = PI / 2;
      ringX.to(0, dt);
      ringY.to(
        w.idle * 0.86 + hear * 1.17 + think * 0.98 + say * 0.86 + ask * 0.3 + yes * 1.16 + off * 0.03,
        dt,
      );
      ringZ.to(hear * -0.12 + yes * -0.13 + ask * 0.03, dt);
      ringPitch.to(w.idle * (flat - 0.12) + hear * 0 + think * (flat - 0.32) + say * (flat - 0.06) + ask * (flat - 0.12) + yes * 0 + off * flat, dt);
      ringRoll.to(w.idle * 0.16 + think * 0.31 + say * 0 + ask * 0, dt);
      ringSize.to(w.idle * 0.47 + hear * 0.4 + think * 0.49 + say * 0.55 + ask * 0.42 + yes * 0.2 + off * 0.4, dt);

      orbit.rotation.set(0, think * climb * 1.2, ringRoll.value, 'YZX');
      hoop.rotation.set(ringPitch.value, 0, reduced ? 0.9 : t * 0.35, 'XYZ');
      const orbitR = max(0.001, min(ringSize.value, (0.622 - abs(ringZ.value)) / 1.05) * ease(0.05, 0.45, presence));
      const normalY = cos(ringRoll.value) * sin(ringPitch.value);
      const extent = orbitR * (0.04 + 1.05 * sqrt(max(0, 1 - normalY * normalY)));
      orbit.scale.setScalar(orbitR);
      orbit.position.set(ringX.value, min(1.91 - extent, max(extent, ringY.value + 0.02 * v)), ringZ.value);
      moonGlow.material.opacity = live * (0.5 + 0.4 * night) * ease(0.2, 0.6, presence);
      moonGlow.material.color.copy(pearlSkin.emissive);
      moon.visible = live > 0.02;

      // ── Keystone ──
      const held = mood === 'needs-you' ? 1 : 0,
        set = mood === 'approved' ? 1 : 0;
      if (held) {
        keyX.to(0, dt);
        keyY.to(0.99 + 0.014 * sin(t * 2.6) * (reduced ? 0 : 1), dt);
        keyZ.to(0.375, dt);
      } else if (set) {
        keyX.to(0, dt);
        if (!struck) {
          keyY.to(0.91 + 0.08 * (1 - ease(0.08, 0.28, landing)), 0);
          keyZ.to(0.375, dt);
        } else {
          keyY.to(0.36 + 0.545, dt);
          keyZ.to(-0.02, dt);
        }
      }
      const there = max(0, keySize.to(held ? ease(0.12, 0.28, since) : set, dt)) * awake;
      key.visible = there > 0.03;
      key.scale.setScalar(max(0.01, there) * mix(1.12, 1.16, set));
      key.position.set(keyX.value, keyY.value, keyZ.value);
      contain(key.position, 0.506, 1.805);
      key.rotation.set(-chest.rotation.x, held * 0.3 * sin(t * 1.3) * (reduced ? 0 : 1), 0);
      const signal = glass.uniforms.tint.value as Color;
      const confirmed = set ? 1 - sealing : ease(0, 0.16, yes);
      signal.copy(honey).lerp(jade, confirmed);
      glass.uniforms.light.value = 1 + 0.12 * held * sin(t * 2.6) + 0.35 * jolt;
      jewel.color.copy(signal).multiplyScalar(0.15);
      jewel.emissive.copy(amber).lerp(mint, confirmed);
      jewel.emissiveIntensity = 1.45 + 0.5 * night + 0.25 * held * sin(t * 2.6) + 2 * jolt;
      keyGlow.material.color.copy(signal);
      keyGlow.material.opacity = there * (0.6 + 0.2 * night + 0.5 * jolt);
      ribs.visible = presence > 0.02;
      finial.visible = filamentMesh.visible = ribs.visible;
    },
  };
}
