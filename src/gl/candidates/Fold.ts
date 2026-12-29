import {
  AdditiveBlending,
  Bone,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DetachedBindMode,
  Euler,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShapeUtils,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector2,
  Vector3,
  type IUniform,
  type Material,
} from 'three';
import { Follow, Spring, TONE, glow, glowTexture, type Candidate } from './kit';

/**
 * Fold: one square sheet of ceramic paper that folds itself into whatever the moment needs.
 *
 * It is a mechanism, not a morph. The sheet is cut into rigid panels joined by brass hinges, and a
 * figure is nothing but a crease pattern on that sheet and an angle for each hinge. No panel ever
 * stretches. Every figure starts from the same flat square, so a change of state is what it would
 * be with paper: unfold to the sheet, draw the next creases in light, fold again.
 *
 *   crane    at rest, and listening with its wings raised and cupped
 *   pinwheel thinking: four corners curl inward around one light
 *   fan      speaking: 24 pleats that open and close with the voice
 *   letter   waiting on you, with a light under the flap
 *   star     approved
 *   dart     travelling
 */

const { PI, sin, cos, tan, atan, atan2, acos, abs, min, max, sqrt, hypot } = Math;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const RAD = PI / 180;

/** Half the side, and half the diagonal, of the sheet. */
const HALF = 0.31;
const DIAG = HALF * Math.SQRT2;
const THICK = 0.0022;
const HEART = 1.25;

type P = readonly [number, number];
const flip = (p: P): P => [-p[0], p[1]];
const between = (a: P, b: P, t: number): P => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
/** Where the line through a and b meets the line through c and d. */
function cross(a: P, b: P, c: P, d: P): P {
  const rx = b[0] - a[0],
    ry = b[1] - a[1],
    sx = d[0] - c[0],
    sy = d[1] - c[1];
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / (rx * sy - ry * sx);
  return [a[0] + rx * t, a[1] + ry * t];
}
const same = (a: P, b: P) => hypot(a[0] - b[0], a[1] - b[1]) < 1e-5;

interface Hinge {
  a: P;
  b: P;
  phase: number;
}

const lift = new Matrix4();
const spin = new Matrix4();
const axis = new Vector3();

/** A crease pattern: rigid panels in the plane of the sheet, each hinged to the one before it. */
class Pattern {
  private readonly panels: { poly: P[]; parent: number; hinge?: Hinge; z: number }[] = [];
  readonly matrix: Matrix4[] = [];
  /** Radians. Positive folds a panel towards the front of the sheet. */
  readonly angle: number[] = [];
  /** Panels placed directly, not through their hinge: the ones that share the centre point. */
  readonly placed = new Set<number>();
  mesh!: Group;
  private skeleton!: Skeleton;

  /**
   * Add a panel. a-b is its hinge on `parent` (-1 is the mirror plane of the figure).
   * phase orders the hinge in time and in light. z moves the axis off the middle of the sheet so
   * that panels folded flat stack, as layers of paper do.
   */
  add(poly: P[], parent = -1, a?: P, b?: P, phase = 0, z = 0): number {
    const area = ShapeUtils.area(poly.map((p) => new Vector2(...p)));
    const ring = area < 0 ? [...poly].reverse() : poly;
    let hinge: Hinge | undefined;
    if (a && b) {
      let mx = 0,
        my = 0;
      for (const p of poly) {
        mx += p[0] / poly.length;
        my += p[1] / poly.length;
      }
      const left = (b[0] - a[0]) * (my - a[1]) - (b[1] - a[1]) * (mx - a[0]) > 0;
      hinge = left ? { a, b, phase } : { a: b, b: a, phase };
    }
    this.panels.push({ poly: ring, parent, hinge, z });
    this.matrix.push(new Matrix4());
    this.angle.push(0);
    return this.panels.length - 1;
  }

  solve(): void {
    for (let i = 0; i < this.panels.length; i++) {
      if (this.placed.has(i)) continue;
      const { parent, hinge, z } = this.panels[i];
      const m = this.matrix[i];
      if (parent < 0) m.identity();
      else m.copy(this.matrix[parent]);
      if (!hinge) continue;
      const { a, b } = hinge;
      axis.set(b[0] - a[0], b[1] - a[1], 0).normalize();
      m.multiply(lift.makeTranslation(a[0], a[1], z));
      m.multiply(spin.makeRotationAxis(axis, this.angle[i]));
      m.multiply(lift.makeTranslation(-a[0], -a[1], -z));
    }
    for (let i = 0; i < this.matrix.length; i++) this.matrix[i].toArray(this.skeleton.boneMatrices!, i * 16);
    this.skeleton.boneTexture!.needsUpdate = true;
  }

  build(paper: Material, rod: Material): void {
    const n = this.panels.length;
    this.skeleton = new Skeleton(Array.from({ length: n }, () => new Bone()));
    this.skeleton.computeBoneTexture();
    // The matrices are written by solve(). There is no bone hierarchy to read them from.
    this.skeleton.update = () => {};
    this.mesh = new Group();
    for (const [geometry, material] of [
      [this.sheet(), paper],
      [this.rods(), rod],
    ] as const) {
      const mesh = new SkinnedMesh(geometry, material);
      mesh.bindMode = DetachedBindMode;
      mesh.bind(this.skeleton, new Matrix4());
      mesh.frustumCulled = false;
      this.mesh.add(mesh);
    }
  }

  private sheet(): BufferGeometry {
    const pos: number[] = [],
      nor: number[] = [],
      far: number[] = [],
      pha: number[] = [],
      face: number[] = [],
      skin: number[] = [];
    this.panels.forEach(({ poly }, id) => {
      const hinges: Hinge[] = [];
      this.panels.forEach((q, j) => {
        if (q.hinge && (j === id || q.parent === id)) hinges.push(q.hinge);
      });
      if (hinges.length > 4) throw new Error('Fold: more than four hinges on a panel');
      const off = (p: P, h: Hinge) => {
        const dx = h.b[0] - h.a[0],
          dy = h.b[1] - h.a[1];
        return abs(dx * (p[1] - h.a[1]) - dy * (p[0] - h.a[0])) / hypot(dx, dy);
      };
      // Draw each edge in a little, so there is room for the hinge.
      const count = poly.length;
      const lines = poly.map((p, i) => {
        const q = poly[(i + 1) % count];
        const l = hypot(q[0] - p[0], q[1] - p[1]);
        const hinged = hinges.some((h) => off(p, h) < 1e-5 && off(q, h) < 1e-5);
        const inset = hinged ? 0.0003 : 0.0001;
        const nx = (-(q[1] - p[1]) / l) * inset,
          ny = ((q[0] - p[0]) / l) * inset;
        return [
          [p[0] + nx, p[1] + ny],
          [q[0] + nx, q[1] + ny],
        ] as [P, P];
      });
      const ring = poly.map((p, i): P => {
        const last = lines[(i + count - 1) % count];
        const q = cross(last[0], last[1], lines[i][0], lines[i][1]);
        return hypot(q[0] - p[0], q[1] - p[1]) < 0.02 ? q : p;
      });
      const put = (p: P, z: number, nx: number, ny: number, nz: number, side: number) => {
        pos.push(p[0], p[1], z);
        nor.push(nx, ny, nz);
        for (let k = 0; k < 4; k++) {
          far.push(k < hinges.length ? off(p, hinges[k]) : 9);
          pha.push(k < hinges.length ? hinges[k].phase : -9);
        }
        face.push(side);
        skin.push(id, 0, 0, 0);
      };
      const tris = ShapeUtils.triangulateShape(
        ring.map((p) => new Vector2(...p)),
        [],
      );
      for (const [a, b, c] of tris) {
        const h = THICK / 2;
        put(ring[a], h, 0, 0, 1, 1);
        put(ring[b], h, 0, 0, 1, 1);
        put(ring[c], h, 0, 0, 1, 1);
        put(ring[a], -h, 0, 0, -1, -1);
        put(ring[c], -h, 0, 0, -1, -1);
        put(ring[b], -h, 0, 0, -1, -1);
      }
      for (let i = 0; i < count; i++) {
        const p = ring[i],
          q = ring[(i + 1) % count];
        const l = hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const nx = (q[1] - p[1]) / l,
          ny = -(q[0] - p[0]) / l;
        const h = THICK / 2;
        for (const [r, z] of [
          [p, -h],
          [q, -h],
          [q, h],
          [p, -h],
          [q, h],
          [p, h],
        ] as [P, number][])
          put(r, z, nx, ny, 0, 0);
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('creaseFar', new Float32BufferAttribute(far, 4));
    g.setAttribute('creasePhase', new Float32BufferAttribute(pha, 4));
    g.setAttribute('face', new Float32BufferAttribute(face, 1));
    return weigh(g, skin);
  }

  /** The hinges: brass wire let into each crease, standing just proud of the sheet. */
  private rods(): BufferGeometry {
    const pos: number[] = [],
      nor: number[] = [],
      pha: number[] = [],
      skin: number[] = [],
      index: number[] = [];
    const sides = 8;
    const r = 0.0036;
    this.panels.forEach(({ hinge, parent, z }, id) => {
      if (!hinge) return;
      const { a, b, phase } = hinge;
      const l = hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / l,
        uy = (b[1] - a[1]) / l;
      const base = pos.length / 3;
      // A crease that ends up buried in a stack of layers gets a finer wire.
      const fine = z ? 0.62 : 1;
      const end = z ? 0.06 * l : 0.0008;
      for (const [t, k] of [
        [end, 0.35 * fine],
        [end + 0.003, fine],
        [l - end - 0.003, fine],
        [l - end, 0.35 * fine],
      ]) {
        for (let s = 0; s < sides; s++) {
          const w = (s / sides) * 2 * PI;
          const nx = -uy * cos(w),
            ny = ux * cos(w),
            nz = sin(w);
          pos.push(a[0] + ux * t + nx * r * k, a[1] + uy * t + ny * r * k, nz * r * k);
          nor.push(nx, ny, nz);
          pha.push(phase);
          skin.push(parent < 0 ? id : parent, 0, 0, 0);
        }
      }
      for (let i = 0; i < 3; i++)
        for (let s = 0; s < sides; s++) {
          const p = base + i * sides + s,
            q = base + i * sides + ((s + 1) % sides);
          index.push(p, q, p + sides, q, q + sides, p + sides);
        }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('creasePhase', new Float32BufferAttribute(pha, 1));
    g.setIndex(index);
    return weigh(g, skin);
  }
}

function weigh(g: BufferGeometry, skin: number[]): BufferGeometry {
  g.setAttribute('skinIndex', new Uint16BufferAttribute(skin, 4));
  const w = new Float32Array(skin.length);
  for (let i = 0; i < w.length; i += 4) w[i] = 1;
  g.setAttribute('skinWeight', new BufferAttribute(w, 4));
  return g;
}

// ── Material ──────────────────────────────────────────────────────────────────────────────────

interface Light {
  [name: string]: IUniform;
  tint: IUniform<Color>;
  /** Light in every crease. */
  base: IUniform<number>;
  /** One bright crease after another: where the light is, how wide, how strong. */
  run: IUniform<number>;
  runWide: IUniform<number>;
  runLevel: IUniform<number>;
  /** Light held in the paper itself. */
  body: IUniform<number>;
  /** 0 hides the creases in the sheet, 1 shows the brass. */
  show: IUniform<number>;
  /** A lamp inside the figure: where, what colour, how strong, how far it reaches. */
  lamp: IUniform<Vector3>;
  lampTint: IUniform<Color>;
  lampLevel: IUniform<number>;
  lampWide: IUniform<number>;
  /** How far light colours the paper as well as brightening it. Daylight needs it, night does not. */
  stain: IUniform<number>;
  diamond: IUniform<number>;
}

const LEVEL = /* glsl */ `
  uniform vec3 tint; uniform float base; uniform float run; uniform float runWide; uniform float runLevel; uniform float body; uniform float show;
  float level(float phase) { float d = (phase - run) / runWide; return base + runLevel * exp(-d * d); }`;

function paperMaterial(light: Light): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, {
      front: { value: new Color(TONE.ceramic).lerp(new Color(TONE.travertine), 0.28) },
      back: { value: new Color(TONE.bronze).lerp(new Color(TONE.gilt), 0.3) },
      rim: { value: new Color(TONE.gilt) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 creaseFar; attribute vec4 creasePhase; attribute float face; varying vec4 vFar; varying vec4 vPhase; varying float vFace; varying vec2 vFlat; varying vec3 vPosed;')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nvPosed = transformed;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFar = creaseFar; vPhase = creasePhase; vFace = face; vFlat = position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vFar; varying vec4 vPhase; varying float vFace; varying vec2 vFlat; varying vec3 vPosed;
        uniform vec3 lamp; uniform vec3 lampTint; uniform float lampLevel; uniform float lampWide; uniform float stain; uniform float diamond; uniform vec3 front; uniform vec3 back; uniform vec3 rim;
        ${LEVEL}
        float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }
        float cloud(vec2 p) { vec2 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
          return mix(mix(grain(i), grain(i + vec2(1, 0)), q.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), q.x), q.y); }`,
      )
      .replace(
        '#include <color_fragment>',
        `vec3 stock = vFace > 0.5 ? front : vFace < -0.5 ? back : mix(front, rim, 0.55);
        // Long soft fibres, as in handmade paper.
        float fibre = cloud(vFlat * vec2(90.0, 420.0)) * 0.6 + cloud(vFlat.yx * vec2(60.0, 330.0) + 7.0) * 0.4;
        stock *= 0.965 + 0.07 * fibre;
        // A bronze selvage follows the four outside cuts in either sheet orientation.
        float cut = mix(${HALF} - max(abs(vFlat.x), abs(vFlat.y)),
          (${DIAG} - abs(vFlat.x) - abs(vFlat.y)) * 0.7071, diamond);
        float border = 1.0 - smoothstep(0.004, 0.006 + fwidth(cut), cut);
        stock = mix(stock, back * 0.35, border);
        stock = mix(stock, rim, 0.9 * (1.0 - smoothstep(0.001, 0.002 + fwidth(cut), abs(cut - 0.01))));
        // The memory of other figures: every crease it has ever made leaves a faint line.
        float around = atan(vFlat.y, vFlat.x);
        float r = length(vFlat);
        float sector = 0.3926991;
        float bend = abs(mod(around + sector * 0.5, sector) - sector * 0.5) * r;
        float inOct = r * cos(mod(around, 0.7853982) - 0.3926991);
        float old = min(bend, min(abs(inOct - 0.143), abs(inOct - 0.0594)));
        float aa = fwidth(old) + 1e-6;
        float trace = (1.0 - smoothstep(0.0004, 0.0004 + aa * 1.2, old)) * smoothstep(0.012, 0.02, r) * step(0.5, abs(vFace));
        stock = mix(stock, rim * 0.8, trace * 0.16);
        // The sheet darkens a little into each fold.
        float near = min(min(vFar.x, vFar.y), min(vFar.z, vFar.w));
        stock *= mix(1.0, 0.24 + 0.76 * smoothstep(0.0, 0.018, near), show);
        diffuseColor.rgb = stock * 0.78;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Veil the planes turning away from the eye. A dark edge survives pale stone.
        float facing = abs(dot(geometryNormal, normalize(vViewPosition)));
        float veil = 0.24 + 0.76 * smoothstep(0.04, 0.6, facing);
        reflectedLight.directDiffuse *= veil;
        reflectedLight.indirectDiffuse *= veil;
        // Paper: some of the light that lands on the far side comes through, warmed.
        #if NUM_DIR_LIGHTS > 0
          for (int k = 0; k < NUM_DIR_LIGHTS; k++) {
            float through = saturate(-dot(geometryNormal, directionalLights[k].direction));
            reflectedLight.directDiffuse += through * directionalLights[k].color * diffuseColor.rgb * vec3(1.0, 0.8, 0.52) * 0.05 * (0.8 + 0.4 * fibre);
          }
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `float shine = 0.0;
        for (int k = 0; k < 4; k++) {
          float l = vPhase[k] < -1.0 ? 0.0 : level(vPhase[k]);
          shine += l * (0.62 * exp(-vFar[k] / 0.0045) + 0.3 * exp(-vFar[k] / 0.021));
        }
        vec3 toLamp = vPosed - lamp;
        float pool = lampLevel * exp(-dot(toLamp, toLamp) / (lampWide * lampWide)) * (0.8 + 0.4 * fibre) * (vFace < -0.5 ? 1.0 : 0.55);
        totalEmissiveRadiance += tint * (border * body * 1.6 + shine + body * (0.75 + 0.5 * fibre)) * (vFace == 0.0 ? 1.7 : 1.0) + lampTint * pool;
        // Pale paper in daylight has no room left to get brighter, so its own light also stains it.
        vec3 dye = mix(tint, lampTint, pool / (pool + shine + 0.001));
        dye *= dye;
        diffuseColor.rgb *= mix(vec3(1.0), dye, stain * (1.0 - exp(-1.9 * max(shine + pool - 0.07, 0.0) - 7.0 * max(body - 0.012, 0.0))));`,
      );
  };
  return m;
}

function rodMaterial(light: Light): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: TONE.brass, roughness: 0.34, metalness: 0.7 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float creasePhase; varying float vPhase; uniform float show;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPhase = creasePhase; transformed -= normal * 0.0019 * (1.0 - show);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vPhase; ${LEVEL}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += tint * level(vPhase) * 1.5;');
  };
  return m;
}

// ── The figures ───────────────────────────────────────────────────────────────────────────────

/** What a figure needs to know to pose itself. */
interface Pose {
  /** How far each stage of the fold has gone. Later phases follow earlier ones. */
  at(phase: number): number;
  t: number;
  voice: number;
  hear: number;
  ask: number;
  /** 1 asleep: the star hardly raised from the sheet. */
  rest: number;
  /** Small sprung overshoot, about ±1 as it lands. */
  spring: number;
  yaw: number;
  pitch: number;
  gust: number;
}

interface Figure {
  flap?: number;
  pattern: Pattern;
  pose(p: Pose): void;
  /** How far the sheet is turned in its own plane before it starts, so all flat sheets agree. */
  turn: number;
}

/**
 * The bend a mirrored pair of panels takes where a crease crosses their ridge at angle `theta`:
 * an origami reverse fold. Exact for every opening of the ridge, so the paper never gaps.
 */
const reverse = (ridge: number, theta: number) => 2 * atan(tan(ridge / 2) / cos(theta));

function crane(): Figure {
  const s = new Pattern();
  const H: P = [0, DIAG],
    T: P = [0, -DIAG],
    W: P = [DIAG, 0];
  const u = HALF / 0.27;
  const front: P = [0, 0.118 * u],
    rear: P = [0, -0.152 * u];
  const deep = 0.054 * u;
  const thetaN = 145 * RAD,
    thetaT = 156 * RAD,
    thetaH = 121 * RAD;
  const R0: P = [deep, front[1] + deep / tan(thetaN)],
    R1: P = [deep, rear[1] - deep / tan(thetaT)];
  const P0: P = [0.128 * u, 0.124 * u],
    P1: P = [0.128 * u, -0.142 * u];
  const E0 = cross(R0, P0, H, W),
    E1 = cross(R1, P1, T, W);
  const body: number[] = [];
  const neck: number[] = [];
  const head: number[] = [];
  const tail: number[] = [];
  const pleats: { id: number; sign: number; k: number; head: boolean }[] = [];
  const wings: Record<string, number>[] = [];
  const K: P = [0, DIAG - 0.082 * u];
  const N = 5;

  for (const side of [1, -1]) {
    const m = (p: P) => (side > 0 ? p : flip(p));
    const add = (poly: P[], parent: number, a: P, b: P, phase: number, z = 0) =>
      s.add(poly.map(m), parent, m(a), m(b), phase, z);
    const b = add([rear, front, R0, R1], -1, rear, front, 0);
    body.push(b);
    // Neck and tail: a long point, pleated to a fifth of its width.
    for (const [tip, foot, far, start, theta, list] of [
      [H, R0, E0, front, thetaN, neck],
      [T, R1, E1, rear, thetaT, tail],
    ] as [P, P, P, P, number, number[]][]) {
      void theta;
      const up = tip === H;
      const first = atan2(foot[0], abs(tip[1] - foot[1]));
      const ray = (k: number): P => {
        const a = k <= 1 ? first * k : mix(first, PI / 4, (k - 1) / (N - 1));
        return [tip[0] + sin(a), tip[1] - (up ? 1 : -1) * cos(a)];
      };
      const root = (k: number): P => (k === 0 ? start : k === 1 ? foot : k === N ? far : cross(tip, ray(k), foot, far));
      // The head is the same pleats, cut across where the beak folds down.
      const lip = (k: number): P => {
        const dir: P = [K[0] + sin(thetaH), K[1] + cos(thetaH)];
        const x = cross(K, dir, tip, ray(1));
        const r = k % 2 ? hypot(x[0] - tip[0], x[1] - tip[1]) : tip[1] - K[1];
        const e = ray(k);
        return [tip[0] + (e[0] - tip[0]) * r, tip[1] + (e[1] - tip[1]) * r];
      };
      let parent = b;
      let crown = -1;
      for (let k = 1; k <= N; k++) {
        const a0 = root(k - 1),
          a1 = root(k);
        const outer: P[] = up ? [a0, a1, lip(k), lip(k - 1)] : [a0, a1, tip];
        const z = (k % 2 ? -1 : 1) * 0.0013;
        const id =
          k === 1
            ? add(outer, b, start, foot, 0.18)
            : add(outer, parent, root(k - 1), up ? lip(k - 1) : tip, 0.3 + 0.06 * k, z);
        if (k === 1) list.push(id);
        else pleats.push({ id, sign: k % 2 ? -1 : 1, k, head: false });
        if (up) {
          const beak: P[] = [lip(k - 1), lip(k), tip];
          const h =
            k === 1 ? add(beak, id, lip(0), lip(1), 0.8) : add(beak, crown, lip(k - 1), tip, 0.34 + 0.06 * k, z);
          if (k === 1) head.push(h);
          else pleats.push({ id: h, sign: k % 2 ? 1 : -1, k, head: true });
          crown = h;
        }
        parent = id;
      }
    }
    // The wing: root and tip, each split along the span, with its two outer corners turned under.
    const mid = between(R0, R1, 0.42);
    const Q0 = between(P0, W, 0.46),
      Q1 = between(P1, W, 0.42);
    const M = cross(mid, W, Q0, Q1);
    const Y0 = between(E0, W, 0.46),
      Y1 = between(E1, W, 0.42);
    const lead = add([R0, P0, Q0, M, mid], b, R0, mid, 0.5);
    const trail = add([mid, M, Q1, P1, R1], lead, mid, M, 0.62);
    const leadTip = add([Q0, W, M], lead, Q0, M, 0.72);
    const trailTip = add([M, W, Q1], leadTip, M, W, 0.76);
    const u0 = add([P0, E0, Y0, Q0], lead, P0, Q0, 0.4, -0.0015);
    const u1 = add([Q0, Y0, W], leadTip, Q0, W, 0.44, -0.0015);
    const u2 = add([P1, E1, Y1, Q1], trail, P1, Q1, 0.4, -0.0015);
    const u3 = add([Q1, Y1, W], trailTip, Q1, W, 0.44, -0.0015);
    wings.push({ lead, trail, leadTip, trailTip, u0, u1, u2, u3 });
  }
  const A = s.angle;
  return {
    pattern: s,
    turn: PI,
    pose(p) {
      const open = mix(18, 34, p.hear) * RAD - 0.02 * p.spring;
      const ridge = -(PI - 2 * open) * p.at(0);
      for (const id of body) A[id] = ridge / 2;
      for (const id of neck) A[id] = reverse(ridge, thetaN);
      for (const id of tail) A[id] = reverse(ridge, thetaT);
      for (const id of head) A[id] = reverse(-ridge, thetaH);
      for (const { id, sign, k } of pleats) A[id] = sign * (PI - 0.05) * p.at(0.3 + 0.05 * k);
      const beat = sin(p.t * 2.5);
      const late = sin(p.t * 2.5 - 0.95);
      for (let i = 0; i < 2; i++) {
        const w = wings[i];
        const side = i ? -1 : 1;
        const rise =
          mix(0.54 + 0.21 * beat, 1.16, p.hear) + 0.1 * p.spring + p.gust * side * 0.16;
        A[w.lead] = (PI / 2 - open + rise) * p.at(0.5);
        A[w.leadTip] = (mix(0.29 - 0.32 * late, 0.12, p.hear) + 0.12 * p.spring) * p.at(0.72);
        A[w.trail] = mix(-0.1, 0.8, p.hear) * p.at(0.62);
        A[w.trailTip] = mix(-0.1, 0.8, p.hear) * p.at(0.62);
        A[w.u0] = A[w.u1] = A[w.u2] = A[w.u3] = -(PI - 0.035) * p.at(0.36);
      }
    },
  };
}

/** Four slits stop short of the hub. Turn one corner of each sail back
 * to the centre in three bends, keeping the other corner as a long point. */
function pinwheel(): Figure {
  const s = new Pattern();
  const folds: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + i * PI / 2;
    const hub: P = [0, 0];
    const tip = polar(DIAG, a);
    const root = polar(DIAG, a + PI / 2);
    const at = (k: number) => between(hub, root, k);
    const lip = (k: number) => between(tip, root, k);
    let parent = s.add([hub, tip, lip(0.35), at(0.35)]);
    for (let j = 0; j < 3; j++) {
      const lo = 0.35 + j * 0.15, hi = j === 2 ? 1 : lo + 0.15;
      const panel = hi === 1 ? [at(lo), lip(lo), root] : [at(lo), lip(lo), lip(hi), at(hi)];
      parent = s.add(panel, parent, at(lo), lip(lo), 0.1 + i * 0.16 + j * 0.12);
      folds.push(parent);
    }
  }
  return {
    pattern: s,
    turn: PI / 4,
    pose(p) {
      for (let i = 0; i < folds.length; i++) {
        const j = i % 3;
        s.angle[folds[i]] = (1.261 + 0.012 * sin(p.t * 3) + 0.03 * p.spring) *
          p.at(0.1 + Math.floor(i / 3) * 0.16 + j * 0.12);
      }
    },
  };
}

/** Put the panel whose edges leave the centre at flat angles u and v onto the directions p and q. */
const m0 = new Matrix4();
const m1 = new Matrix4();
const ex = new Vector3(),
  ey = new Vector3(),
  ez = new Vector3();
function place(out: Matrix4, u: number, v: number, p: Vector3, q: Vector3): void {
  ex.set(cos(u), sin(u), 0);
  ez.set(0, 0, v > u ? 1 : -1);
  ey.crossVectors(ez, ex);
  m0.makeBasis(ex, ey, ez).transpose();
  ex.copy(p);
  ez.crossVectors(p, q).normalize();
  ey.crossVectors(ez, ex);
  out.copy(m1.makeBasis(ex, ey, ez).multiply(m0));
}

/** Where a ray from the centre leaves the square. */
const edge = (a: number): number => HALF / max(abs(cos(a)), abs(sin(a)));
const polar = (r: number, a: number): P => [r * cos(a), r * sin(a)];

/** A fan of pleats round the centre, slit once below. The corners of the square turn over as a gilt border. */
function fan(): Figure {
  const s = new Pattern();
  const half = 12;
  const sigma = PI / half;
  const R = HALF;
  const leaves: { id: number; side: number; k: number }[] = [];
  const borders: { id: number; phase: number }[] = [];
  const tucks: number[] = [];
  for (const side of [1, -1])
    for (let k = 0; k < half; k++) {
      const a = PI / 2 - side * k * sigma,
        b = PI / 2 - side * (k + 1) * sigma;
      const phase = 0.05 + (0.62 * k) / half;
      const id = s.add([[0, 0], polar(R, a), polar(R, b)], -1, [0, 0], polar(R, a), phase);
      s.placed.add(id);
      leaves.push({ id, side, k });
      const rim: P[] = [polar(R, a), polar(edge(a), a), polar(edge(b), b), polar(R, b)].filter(
        (p, i, all) => !i || !same(p, all[i - 1]),
      ) as P[];
      if (same(rim[0], rim[rim.length - 1])) rim.pop();
      // The rim turns under. Its two outer corners turn in first, so it hides behind its own pleat.
      const [A, B] = [polar(R, a), polar(R, b)];
      const inward = (from: P, to: number): P => {
        const x = (a + b) / 2 + (to - (a + b) / 2) * -1.25;
        return cross(from, [from[0] + cos(x), from[1] + sin(x)], polar(edge(a), a), polar(edge(b), b));
      };
      const deepA = edge(a) - R > 1e-4,
        deepB = edge(b) - R > 1e-4;
      const XA = deepA ? inward(A, a) : A,
        XB = deepB ? inward(B, b) : B;
      const order = 0.1 + (0.5 * k) / half;
      const flap = s.add(rim.length === 3 || !deepA || !deepB ? ([A, XA, XB, B].filter((p, i, all) => !i || !same(p, all[i - 1])) as P[]) : [A, XA, XB, B], id, A, B, 0.92, -0.0014);
      borders.push({ id: flap, phase: order });
      if (deepA) tucks.push(s.add([A, polar(edge(a), a), XA], flap, A, XA, 0.85, 0.0012));
      if (deepB) tucks.push(s.add([B, XB, polar(edge(b), b)], flap, B, XB, 0.85, 0.0012));
    }
  const p0 = new Vector3(),
    p1 = new Vector3();
  let omega = sigma,
    tilt = 0;
  const dir = (out: Vector3, side: number, k: number) => {
    const e = k % 2 ? -tilt : tilt;
    const a = PI / 2 - side * k * omega;
    return out.set(cos(a) * cos(e), sin(a) * cos(e), sin(e));
  };
  return {
    pattern: s,
    turn: PI / 4,
    pose(p) {
      const q = p.at(0.3);
      // Pleats gather the fan from the full circle to what the voice asks for.
      const spread = 0.46 + 0.34 * p.voice + 0.05 * p.spring;
      omega = sigma * mix(1, spread, q);
      const deep = (cos(omega) - cos(sigma)) / (1 + cos(omega));
      tilt = Math.asin(sqrt(max(0, deep)));
      for (const { id, side, k } of leaves)
        place(s.matrix[id], PI / 2 - side * k * sigma, PI / 2 - side * (k + 1) * sigma, dir(p0, side, k), dir(p1, side, k + 1));
      for (const { id, phase } of borders) s.angle[id] = -(PI - 0.03) * p.at(phase * 0.6);
      for (const id of tucks) s.angle[id] = (PI - 0.03) * p.at(0);
    },
  };
}

/** Eight points: four from the corners of the square, four from its sides. */
function star(): Figure {
  const s = new Pattern();
  const n = 8;
  const sigma = PI / n;
  const inner = 0.146;
  const leaves: { id: number; k: number; way: number }[] = [];
  const flaps: number[] = [];
  for (let k = 0; k < n; k++)
    for (const way of [1, -1]) {
      const a = (k * 2 * PI) / n,
        b = a + way * sigma;
      const tip = polar(edge(a), a),
        low = polar(inner, b);
      const id = s.add([[0, 0], tip, low], -1, [0, 0], way > 0 ? tip : low, way > 0 ? 0.1 : 0.2);
      s.placed.add(id);
      leaves.push({ id, k, way });
      // What is left outside the point is pleated from its tip until it hides behind it.
      const side = polar(edge(b), b);
      const heading = (p: P) => atan2(p[1] - tip[1], p[0] - tip[0]);
      const turn = (x: number) => atan2(sin(x), cos(x));
      const from = heading(low);
      const span = turn(heading(side) - from);
      const own = abs(turn(atan2(-tip[1], -tip[0]) - from));
      const folds = Math.ceil(abs(span) / (own * 0.8));
      let parent = id;
      let last = low;
      for (let j = 1; j <= folds; j++) {
        const x = from + (span * j) / folds;
        const next = j === folds ? side : cross(tip, [tip[0] + cos(x), tip[1] + sin(x)], low, side);
        parent = s.add([tip, last, next], parent, tip, last, 0.75 - 0.1 * j, j % 2 ? -0.0012 : 0.0002);
        flaps.push(parent * (j % 2 ? -1 : 1));
        last = next;
      }
    }
  const p0 = new Vector3(),
    p1 = new Vector3();
  return {
    pattern: s,
    turn: PI / 4,
    pose(p) {
      const awake = 1 - p.rest;
      const q = p.at(0.25) * mix(1, 0.42, p.rest);
      const lean = (24 + 5 * sin(p.t * 2.1) - 9 * p.spring) * RAD * q;
      const a = PI / 2 - lean;
      // The valleys follow from the points: the angle of each panel at the centre cannot change.
      const x = cos(a),
        y = sin(a) * cos(sigma);
      const b = atan2(y, x) + acos(clamp(cos(sigma) / hypot(x, y), -1, 1));
      for (const { id, k, way } of leaves) {
        const u = (k * 2 * PI) / n,
          v = u + way * sigma;
        p0.set(cos(u) * sin(a), sin(u) * sin(a), cos(a));
        p1.set(cos(v) * sin(b), sin(v) * sin(b), cos(b));
        // Cone opens away from the viewer: the centre comes forward.
        p0.z *= -1;
        p1.z *= -1;
        p1.z = -cos(b);
        place(s.matrix[id], u, v, p0, p1);
      }
      for (const id of flaps) s.angle[abs(id)] = Math.sign(id) * (PI - 0.012) * p.at(0.1) * (awake + 0.07 * p.rest);
    },
  };
}

/** An envelope: the classic four-flap fold of a square, a little wider than tall. */
function letter(): Figure {
  const s = new Pattern();
  const w = 0.257,
    h = DIAG - w;
  const a: P = [-w, -h],
    b: P = [w, -h],
    c: P = [w, h],
    d: P = [-w, h];
  const base = s.add([a, b, c, d]);
  const right = s.add([b, [DIAG, 0], c], base, b, c, 0.1, -0.0014);
  const left = s.add([d, [-DIAG, 0], a], base, d, a, 0.1, -0.0014);
  const low = s.add([a, [0, -DIAG], b], base, a, b, 0.35, -0.0034);
  const flap = s.add([c, [0, DIAG], d], base, c, d, 0.75, -0.0052);
  const A = s.angle;
  return {
    pattern: s,
    turn: 0,
    flap,
    pose(p) {
      A[right] = -(PI - 0.012) * p.at(0.08);
      A[left] = -(PI - 0.012) * p.at(0.16);
      A[low] = -(PI - 0.03) * p.at(0.4);
      A[flap] = -(PI - 0.05 - (0.34 + 0.24 * p.ask) - 0.1 * p.spring) * p.at(0.8);
    },
  };
}

/** A paper dart: keel, wings and three pleats of leading edge, all from the nose. */
function dart(): Figure {
  const s = new Pattern();
  const nose: P = [0, HALF];
  const rays = [0, 8, 26.2, 47, 68, 90].map((x) => x * RAD);
  const out = (a: number): P => {
    if (a < 1e-6) return [0, -HALF];
    const r = min((2 * HALF) / max(1e-6, cos(a)), HALF / sin(a));
    return [nose[0] + r * sin(a), nose[1] - r * cos(a)];
  };
  const ids: number[][] = [];
  for (const side of [1, -1]) {
    const m = (p: P) => (side > 0 ? p : flip(p));
    let parent = -1;
    const list: number[] = [];
    for (let k = 1; k < rays.length; k++) {
      const p = out(rays[k - 1]),
        q = out(rays[k]);
      const poly: P[] = [nose, p, q];
      // The far corners of the square.
      const corner: P | undefined = k === 3 ? [HALF, -HALF] : undefined;
      if (corner && abs(p[1] + HALF) < 1e-6 && q[1] > -HALF + 1e-6) poly.splice(2, 0, corner);
      if (k === rays.length - 1) poly.splice(2, 1, [HALF, HALF]);
      parent = s.add(poly.map(m), parent, m(nose), m(p), [0, 0.45, 0.2, 0.12, 0.05][k - 1], k === 3 || k === 5 ? -0.0014 : k === 4 ? 0.0014 : 0);
      list.push(parent);
    }
    ids.push(list);
  }
  const A = s.angle;
  return {
    pattern: s,
    turn: PI / 4 + PI,
    pose(p) {
      for (let i = 0; i < 2; i++) {
        const [keel, wing, f1, f2, f3] = ids[i];
        const open = 10 * RAD;
        const roll = (i ? -1 : 1) * p.gust * 0.12;
        A[keel] = (PI / 2 - open) * p.at(0.45);
        A[wing] = -(PI / 2 - open - 0.13 - roll - 0.05 * sin(p.t * 9) - 0.12 * p.spring) * p.at(0.6);
        A[f1] = -(PI - 0.05) * p.at(0.3);
        A[f2] = (PI - 0.05) * p.at(0.15);
        A[f3] = -(PI - 0.05) * p.at(0);
      }
    },
  };
}

// ── The character ─────────────────────────────────────────────────────────────────────────────

const enum F {
  crane,
  pinwheel,
  fan,
  letter,
  star,
  dart,
}

const UNFOLD = 0.218;
const REFOLD = 0.5;

export function fold(): Candidate {
  const root = new Group();
  const carrier = new Group();
  root.add(carrier);

  const light: Light = {
    tint: { value: new Color(TONE.light) },
    base: { value: 0 },
    run: { value: 0 },
    runWide: { value: 0.1 },
    runLevel: { value: 0 },
    body: { value: 0 },
    show: { value: 1 },
    lamp: { value: new Vector3() },
    lampTint: { value: new Color(TONE.light) },
    lampLevel: { value: 0 },
    lampWide: { value: 0.1 },
    stain: { value: 0.8 },
    diamond: { value: 0 },
  };
  const paper = paperMaterial(light);
  const rod = rodMaterial(light);
  const figures = [crane(), pinwheel(), fan(), letter(), star(), dart()];
  for (const f of figures) {
    f.pattern.build(paper, rod);
    f.pattern.mesh.visible = false;
    carrier.add(f.pattern.mesh);
  }

  const halo = glow(TONE.light, 0.9, 0);
  halo.position.y = HEART;
  root.add(halo);
  // The wax seal: a pressed disc of amber light under the flap.
  const waxMaterial = new MeshStandardMaterial({ color: TONE.bronze, roughness: 0.32, metalness: 0.56, emissive: TONE.amber });
  const wax = new Mesh(
    new LatheGeometry(
      [
        [0.02, 0.006],
        [0.024, 0.0085],
        [0.029, 0.009],
        [0.033, 0.0065],
        [0.0345, 0.003],
        [0.034, 0],
      ]
        .reverse()
        .map(([x, y]) => new Vector2(x, y)),
      48,
    ),
    waxMaterial,
  );
  const waxCore = new Mesh(new CircleGeometry(0.0205, 40), new MeshStandardMaterial({
    color: TONE.amber, emissive: TONE.light, emissiveIntensity: 0.65,
  }));
  waxCore.rotation.x = -PI / 2;
  waxCore.position.y = 0.0062;
  wax.add(waxCore);
  wax.rotation.x = -PI / 2;
  carrier.add(wax);
  const seal = glow(TONE.amber, 0.26, 0);
  const sealHot = glow(TONE.lightHot, 0.07, 0);
  carrier.add(seal, sealHot);
  const pool = new Mesh(
    new PlaneGeometry(1.2, 1.2),
    new MeshBasicMaterial({ map: glowTexture(), color: TONE.light, blending: AdditiveBlending, depthWrite: false, transparent: true }),
  );
  pool.rotation.x = -PI / 2;
  pool.position.y = 0.012;
  root.add(pool);

  // The flat sheet between figures: a tile on its corner, tipped back to catch the light.
  const flat = new Quaternion();
  const goal = new Quaternion();
  const euler = new Euler(0, 0, 0, 'YXZ');
  const turnQ = new Quaternion();
  const zAxis = new Vector3(0, 0, 1);
  const spot = new Vector3();
  const spotNow = new Vector3();

  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber);

  let now: F = F.crane;
  let q = 1;
  let folding = true;
  let still = 0;
  let flying = false;
  let tumble = 0, home = 0;
  let run = 0;
  let snapped = true;
  let mood = 'idle', elapsed = 10;
  const settle = new Spring(0, 190, 9);
  const yaw = new Follow(0, 0.16),
    pitch = new Follow(0, 0.16),
    bank = new Follow(0, 0.14),
    hear = new Follow(0, 0.13),
    away = new Follow(0, 0.22),
    heading = new Follow(0, 0.13),
    voice = new Follow(0, 0.045),
    px = new Follow(0, 0.14),
    py = new Follow(0, 0.14),
    pz = new Follow(0, 0.14);
  const pose: Pose = { at: () => 0, t: 0, voice: 0, hear: 0, ask: 0, rest: 0, spring: 0, yaw: 0, pitch: 0, gust: 0 };
  const LAG = 0.85;
  pose.at = (phase) => smooth(q * (1 + LAG) - phase * LAG);

  return {
    root,
    update(f) {
      const { weight: w, night } = f;
      const beat = f.reduced ? 0 : f.beat;
      const day = 1 - night;
      const calm = f.reduced || f.dt <= 0;
      const dt = calm ? 0 : f.dt;
      const t = f.reduced ? 1.05 : f.time;
      if (mood !== f.mood) {
        mood = f.mood;
        elapsed = 0;
      }
      elapsed = calm ? 10 : elapsed + dt;
      const gather = (mood === 'approved' || mood === 'needs-you') ? sin(PI * smooth(elapsed / 0.18)) : 0;
      const speed = hypot(f.travel.x, f.travel.z);
      const asleep = f.mood === 'unbound';

      // Which figure, and whether the sheet is folding or unfolding.
      if (f.reduced) flying = false;
      else if (speed > 0.3) {
        flying = true;
        still = 0;
      } else if (flying && speed < 0.14) {
        still += f.dt;
        if (still > 0.3) flying = false;
      }
      const want: F = flying
        ? F.dart
        : f.mood === 'thinking'
          ? F.pinwheel
          : f.mood === 'speaking'
            ? F.fan
            : f.mood === 'needs-you'
              ? F.letter
              : f.mood === 'approved' || asleep
                ? F.star
                : F.crane;
      const arriving = smooth((f.presence - 0.42) / 0.58);
      const top = f.presence >= 1 ? 1 : arriving;
      if (calm || snapped) {
        now = want;
        q = top;
        folding = true;
        settle.to(0, 0);
      } else if (want !== now) {
        if (folding && now === F.pinwheel) home = Math.round(tumble / (PI / 2)) * (PI / 2);
        folding = false;
        q -= dt / UNFOLD;
        if (q <= 0) {
          q = 0;
          now = want;
          folding = true;
        }
      } else if (f.presence < 1) q = top;
      else if (q < top) {
        folding = true;
        const snap = now === F.star ? 1.65 : now === F.letter ? 1.25 : 1;
        const next = q + (dt / REFOLD) * snap;
        if (q < 0.9 && next >= 0.9) settle.velocity += now === F.star ? 16 : 9;
        q = min(top, next);
      } else if (q > top) q = max(top, q - dt / (UNFOLD * 2.2));
      snapped = false;
      const e = smooth(q * 1.12);
      const figure = figures[now];
      for (let i = 0; i < figures.length; i++) figures[i].pattern.mesh.visible = i === now && f.presence > 0.02;

      // Pose the hinges.
      pose.t = t;
      pose.voice = f.reduced ? 0.45 * w.speaking : voice.to(f.voice, dt);
      pose.hear = hear.to(w.listening, dt);
      pose.ask = f.reduced ? 0.6 : 0.5 + 0.5 * sin(t * 2.6);
      pose.rest = away.to(w.unbound, dt);
      pose.spring = settle.to(0, dt);
      const release = pose.spring * e;
      pose.yaw = yaw.to(f.look.yaw * (1 - w.unbound), dt);
      pose.pitch = pitch.to(f.look.pitch * (1 - w.unbound), dt);
      pose.gust = bank.to(f.reduced ? 0 : clamp(-f.travel.x, -1, 1), dt);
      figure.pose(pose);
      figure.pattern.solve();

      // Where the whole figure sits, and how it faces.
      const sway = f.reduced ? 0 : sin(t * 1.25);
      const low = pose.rest;
      const course = heading.to(flying ? atan2(f.travel.x, max(0.05, f.travel.z)) : 0, dt);
      tumble += dt * (0.77 + 0.48 * sin(t * 3.1) + 1.3 * beat);
      if (f.reduced) tumble = 0.25;
      if (now !== F.pinwheel) home = tumble = 0;
      euler.set(-0.36 + 0.05 * sway, 0.12 * sway, 0, 'YXZ');
      flat.setFromEuler(euler);
      flat.multiply(turnQ.setFromAxisAngle(zAxis, figure.turn));
      const dy = pose.yaw,
        dp = pose.pitch;
      spot.set(0, 0, 0);

      switch (now) {
        case F.crane:
          // Its back is the front of the sheet. Listening, it rears and leans to you.
          // At rest it stands three-quarters on, so both wings and the neck read. It turns to face you to listen.
          euler.set(-0.14 + 0.6 * dp + mix(0.03 * sway, 0.16, pose.hear), mix(0.72, 0.94, pose.hear) * dy + (1 - pose.hear) * (0.91 + 0.08 * sin(t * 0.43)), -0.2 * bank.value, 'YXZ');
          goal.setFromEuler(euler);
          goal.multiply(turnQ.setFromEuler(euler.set(-PI / 2, 0, 0))).multiply(turnQ.setFromAxisAngle(zAxis, PI));
          spot.y = -0.006 + 0.012 * sin(t * 2.5 + 2.6) * (1 - pose.hear);
          spot.z = 0.05 * pose.hear;
          break;
        case F.pinwheel:
          euler.set(-0.18 + 0.6 * dp, 0.23 + 0.65 * dy, 0, 'YXZ');
          goal.setFromEuler(euler);
          spot.z = -0.03;
          break;
        case F.fan:
          euler.set(-0.12 + 0.5 * dp, 0.7 * dy, 0.05 * sin(t * 1.9), 'YXZ');
          goal.setFromEuler(euler);
          spot.y = -0.1 + 0.02 * pose.voice;
          break;
        case F.letter:
          euler.set(0.1 + 0.5 * dp - 0.05 * sin(t * 2.6), PI + 0.7 * dy + 0.07 * sin(t * 1.3), 0.07 * sin(t * 1.3), 'YXZ');
          goal.setFromEuler(euler);
          spot.set(0, 0.02 * sin(t * 2.6) - 0.02, 0.143);
          break;
        case F.star:
          euler.set(0.5 * dp, 0.7 * dy, 0.1 * sin(t * 0.9) + 0.13 * release, 'YXZ');
          goal.setFromEuler(euler);
          spot.set(0, 0.03, 0.05);
          // Asleep, it lies back like a tile and rocks as it drifts.
          euler.set(-1.29 + 0.025 * sway, 0.25, 0.3 + 0.08 * sin(t * 0.8), 'YXZ');
          goal.slerp(turnQ.setFromEuler(euler), low);
          break;
        case F.dart:
          euler.set(-0.24 + 0.08 * sin(t * 2.1), course, 0.35 * bank.value * cos(course), 'YXZ');
          goal.setFromEuler(euler);
          goal.multiply(turnQ.setFromEuler(euler.set(-PI / 2, 0, 0))).multiply(turnQ.setFromAxisAngle(zAxis, PI));
          break;
      }
      carrier.quaternion.copy(flat).slerp(goal, e);
      if (now === F.pinwheel) {
        // Keep spinning as the blades open, returning to the nearest quarter turn.
        carrier.quaternion.multiply(turnQ.setFromAxisAngle(zAxis, mix(home, tumble, e)));
      }
      spotNow.set(px.to(spot.x * e, dt), py.to(spot.y * e, dt), pz.to(spot.z * e, dt));
      const fall = 1 - smooth(f.presence / 0.72);
      carrier.position.set(
        spotNow.x + 0.16 * sin(f.presence * 9) * fall,
        HEART + spotNow.y + 0.014 * sway * (1 - low) - (0.25 - 0.025 * sway) * low + 0.14 * fall,
        spotNow.z,
      );
      carrier.position.y -= 0.057 * gather;
      if (now === F.letter) carrier.position.z += 0.064 * release;
      if (now === F.star) carrier.position.y += 0.044 * release;
      const grow = smooth(f.presence / 0.16);
      const span = now === F.crane ? 1.3 : now === F.fan ? 1.18 : now === F.letter ? 1.12 : 1;
      carrier.scale.setScalar(max(0.001, grow * mix(1, span, smooth((q - 0.45) / 0.55))));

      // Light. Creases burn while they move and cool to brass when they hold.
      const awake = 1 - 0.985 * low;
      const moving = q < top - 1e-3 || !folding ? 1 : 0;
      light.tint.value.copy(gold).lerp(amber, 0.7 * w['needs-you']).lerp(mint, w.approved);
      light.diamond.value = now === F.crane || now === F.letter ? 1 : 0;
      light.show.value = smooth(q / 0.07);
      run = f.reduced ? 0.5 : (run + dt * (now === F.pinwheel ? 0.55 : 0.3)) % 1.5;
      const warm = 0.05 + 0.3 * night;
      light.base.value = awake * (warm + 0.35 * w.speaking * pose.voice + 0.5 * beat * w.approved + 0.22 * w.approved);
      if (moving) {
        light.run.value = q * (1 + LAG) - 0.35;
        light.runWide.value = 0.36;
        light.runLevel.value = 1.1 * (folding ? 1 : 0.6);
      } else {
        light.run.value = run - 0.2;
        light.runWide.value = now === F.pinwheel ? 0.13 : 0.16;
        light.runLevel.value = awake * (now === F.pinwheel ? 2.2 + 1.2 * day : 0.22 + 0.2 * night);
      }
      light.body.value = awake * (0.012 + 0.115 * night + (0.05 + 0.07 * day) * w.approved);
      light.stain.value = 0.85 * day;

      halo.material.color.copy(light.tint.value);
      halo.position.copy(carrier.position);
      halo.position.z -= 0.12;
      halo.material.opacity = awake * grow * (0.05 + 0.26 * night + 0.1 * moving + 0.3 * beat * w.approved);
      halo.scale.setScalar(0.95 + 0.5 * w.approved);
      const lit = now === F.letter ? smooth((q - 0.7) / 0.3) : 0;
      wax.rotation.x = PI / 2;
      wax.visible = lit > 0.01;
      if (figure.flap !== undefined) {
        // Register the seal to the moving tip, including while the flap overshoots.
        const leaf = figure.pattern.matrix[figure.flap];
        wax.position.set(0, DIAG - 0.036, 0.002).applyMatrix4(leaf);
        wax.quaternion.setFromRotationMatrix(leaf).multiply(turnQ.setFromEuler(euler.set(PI / 2, 0, 0)));
      }
      wax.scale.setScalar(max(0.01, lit * (1.56 + 0.075 * pose.ask)));
      waxMaterial.emissiveIntensity = 0.012 + 0.034 * pose.ask * day + (0.23 + 0.19 * pose.ask) * night;
      const inside = now === F.pinwheel ? smooth((q - 0.6) / 0.4) : 0;
      if (inside) {
        wax.visible = true;
        wax.position.set(0, 0, 0.027);
        wax.scale.setScalar(inside * 1.05);
        seal.position.set(0, 0, 0.045);
      } else seal.position.copy(wax.position);
      seal.material.color.copy(inside ? gold : amber);
      sealHot.position.copy(seal.position);
      light.lamp.value.copy(now === F.letter ? wax.position : spot.set(0, 0, now === F.pinwheel ? 0.035 : 0));
      light.lampTint.value.copy(now === F.letter ? amber : light.tint.value);
      light.lampWide.value = now === F.letter ? 0.085 : now === F.pinwheel ? 0.12 : 0.21;
      light.lampLevel.value =
        now === F.letter
          ? lit * (0.45 + 0.4 * pose.ask + 0.6 * night) + 0.12 * night
          : now === F.pinwheel
            ? smooth(q) * (0.5 + 1.1 * night)
            : awake * (0.05 + 0.75 * night) * (1 + 0.5 * pose.voice + 0.6 * beat * w.approved);
      seal.material.opacity = lit * (0.08 + 0.14 * pose.ask + 0.3 * night) + 0.2 * inside;
      sealHot.material.opacity = lit * (0.04 + 0.2 * pose.ask) * night + 0.27 * inside;
      seal.scale.setScalar(inside ? 0.24 : 0.26);
      sealHot.scale.setScalar(inside ? 0.12 : 0.07);
      pool.material.color.copy(light.tint.value);
      pool.material.opacity = awake * grow * (0.03 + 0.24 * night);
    },
  };
}
