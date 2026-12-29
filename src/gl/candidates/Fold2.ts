import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group,
  LatheGeometry, Mesh, MeshStandardMaterial, Shape, Vector2, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { PI, sin, cos, max, min, exp, abs, sqrt, tanh, floor } = Math;
const TAU = PI * 2, DEG = PI / 180;
const clamp = (v: number, a = 0, b = 1) => max(a, min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number) => {
  const x = clamp(v);
  return x * x * (3 - 2 * x);
};
/** Runs past the end and comes back: a leaf of a pop-up book snapping upright. */
const popUp = (v: number) => {
  const x = clamp(v) - 1;
  return 1 + 2.4 * x * x * x + 1.4 * x * x;
};
const wrap = (a: number) => a - TAU * Math.round(a / TAU);

function group(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------- materials
// Every solid finish shares one material. Colour, roughness, metalness and stone grain ride on the
// vertices, so each moving part of the machine costs one draw for its body and one for its light.
interface Finish { color: Color; rough: number; metal: number; grain: number }
const coat = (color: number, rough: number, metal: number, grain = 0): Finish => ({ color: new Color(color), rough, metal, grain });
const STONE = coat(TONE.travertine, 0.72, 0, 1);
const PALE = coat(TONE.ceramic, 0.64, 0, 1);
PALE.color.lerp(new Color(TONE.ceramicShade), 0.28);
STONE.color.lerp(new Color(TONE.concrete), 0.16);
const SHELL = coat(TONE.ceramic, 0.5, 0, 0.18);
const BRASS = coat(TONE.brass, 0.3, 0.82);
const GILT = coat(TONE.gilt, 0.24, 0.8);
const BRONZE = coat(TONE.bronze, 0.38, 0.62);
const WALNUT = coat(TONE.walnut, 0.46, 0.1);
const INK = coat(0x18202a, 0.36, 0.4);

function shellMaterial() {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, emissive: 0x000000 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec3 fin;\nvarying vec3 vFin;\nvarying vec3 vCut;\nvarying vec3 vSide;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvFin = fin;\nvCut = position;\nvSide = normal;');
    shader.fragmentShader = `
      varying vec3 vFin;
      varying vec3 vCut;
      varying vec3 vSide;
      float fleck(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float pores(vec2 p) {
        vec2 a = floor(p), b = smoothstep(vec2(0.), vec2(1.), fract(p));
        return mix(mix(fleck(a), fleck(a + vec2(1, 0)), b.x), mix(fleck(a + vec2(0, 1)), fleck(a + 1.), b.x), b.y);
      }
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vFin.z > .01) {
          // Bedding runs along each cut face: round the back of an arch, level across a pier.
          vec2 p = abs(vSide.z) > .6 ? vCut.xy + vec2(.4, .18) * vCut.z
            : vCut.y > 0. ? vec2(atan(vCut.x, vCut.y) * .42, vCut.z * .9 + .3) : vec2(vCut.z + vCut.x, vCut.y);
          p.y += .014 * pores(p * 15.) + .07 * p.x;
          float vein = pores(p * vec2(13., 150.));
          float pit = smoothstep(.76, .95, pores(p * vec2(190., 420.)));
          diffuseColor.rgb *= mix(1., .86 + .2 * vein - .2 * pit, vFin.z);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vFin.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vFin.y;')
      .replace('#include <emissivemap_fragment>', `
        // Every part is modelled about the lantern, so the lantern's light can be worked out in place.
        float far = length(vCut);
        float faced = max(0., dot(normalize(vSide), -vCut / max(far, .001)));
        totalEmissiveRadiance *= diffuseColor.rgb * (1. - .75 * vFin.y) * (.16 + 1.9 * faced / (.35 + 9. * far * far));`);
  };
  return m;
}

/** Gathers the fixed fittings of one moving part, then builds one solid mesh and one light mesh. */
function stock(parent: Group, solid: Material, light?: Material) {
  const bodies: BufferGeometry[] = [], lights: BufferGeometry[] = [];
  const plain = (g: BufferGeometry) => {
    const out = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
    return out;
  };
  return {
    add(f: Finish, geometry: BufferGeometry) {
      const g = plain(geometry), n = g.attributes.position.count;
      const color = new Float32Array(n * 3), fin = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        f.color.toArray(color, i * 3);
        fin[i * 3] = f.rough;
        fin[i * 3 + 1] = f.metal;
        fin[i * 3 + 2] = f.grain;
      }
      g.setAttribute('color', new Float32BufferAttribute(color, 3));
      g.setAttribute('fin', new Float32BufferAttribute(fin, 3));
      bodies.push(g);
    },
    lit(geometry: BufferGeometry) {
      lights.push(plain(geometry));
    },
    build() {
      if (bodies.length) parent.add(new Mesh(mergeGeometries(bodies), solid));
      if (lights.length && light) parent.add(new Mesh(mergeGeometries(lights), light));
    },
  };
}

// ---------------------------------------------------------------- geometry
type Point = [number, number];
const block = (w: number, h: number, d: number, x: number, y: number, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
const axle = (r: number, length: number, x: number, y = 0, z = 0, sides = 40) =>
  new CylinderGeometry(r, r, length, sides).rotateZ(PI / 2).translate(x, y, z);
const post = (r: number, r2: number, length: number, x: number, y: number, z = 0, sides = 28) =>
  new CylinderGeometry(r, r2, length, sides).translate(x, y, z);
const turned = (profile: Point[]) => new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 72);

/** Turn a closed profile (radius, z) about the Z axis from angle a to b, with flat end caps. */
function sweep(profile: Point[], a: number, b: number) {
  const n = profile.length, pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const edge = profile.map((p, i) => {
    const q = profile[(i + 1) % n], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1;
    return [dz / l, -dx / l] as Point;
  });
  const blend = (e: Point, f: Point): Point => {
    if (e[0] * f[0] + e[1] * f[1] < 0.93) return e;
    const x = e[0] + f[0], z = e[1] + f[1], l = Math.hypot(x, z);
    return [x / l, z / l];
  };
  const steps = max(1, Math.ceil((b - a) * 26));
  for (let k = 0; k < n; k++) {
    const p = profile[k], q = profile[(k + 1) % n];
    const m0 = blend(edge[k], edge[(k + n - 1) % n]), m1 = blend(edge[k], edge[(k + 1) % n]);
    const base = pos.length / 3;
    for (let i = 0; i <= steps; i++) {
      const t = a + ((b - a) * i) / steps, c = cos(t), s = sin(t);
      pos.push(p[0] * c, p[0] * s, p[1], q[0] * c, q[0] * s, q[1]);
      nor.push(m0[0] * c, m0[0] * s, m0[1], m1[0] * c, m1[0] * s, m1[1]);
      if (i) {
        const j = base + i * 2;
        idx.push(j - 2, j, j - 1, j - 1, j, j + 1);
      }
    }
  }
  const mid = profile.reduce((m, p) => [m[0] + p[0] / n, m[1] + p[1] / n] as Point, [0, 0] as Point);
  for (const [t, dir] of [[a, -1], [b, 1]]) {
    const c = cos(t), s = sin(t), base = pos.length / 3;
    for (const p of [mid, ...profile]) {
      pos.push(p[0] * c, p[0] * s, p[1]);
      nor.push(-s * dir, c * dir, 0);
    }
    for (let i = 0; i < n; i++) {
      const u = base + 1 + i, v = base + 1 + ((i + 1) % n);
      if (dir < 0) idx.push(base, u, v);
      else idx.push(base, v, u);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/**
 * The section of an arch cut from a hollow sphere: flat cheeks, but the soffit and the back are
 * parts of two concentric spheres. That is what lets the nested arches turn inside one another
 * about any axis without ever touching.
 */
function shellSection(lo: number, hi: number, d: number, bevel: number): Point[] {
  const at = (r: number, z: number): Point => [sqrt(r * r - z * z), z];
  const out: Point[] = [], n = 6;
  for (let i = 0; i <= n; i++) out.push(at(hi, mix(-d + bevel, d - bevel, i / n)));
  out.push([at(hi, d)[0] - bevel, d], [at(lo, d)[0] + bevel, d]);
  for (let i = 0; i <= n; i++) out.push(at(lo, mix(d - bevel, -d + bevel, i / n)));
  out.push([at(lo, d)[0] + bevel, -d], [at(hi, d)[0] - bevel, -d]);
  return out;
}

/** An upright slab with softened edges: width x, depth z, from y0 to y1. */
function slab(w: number, d: number, y0: number, y1: number, x: number, z: number, bevel = 0.004) {
  const s = new Shape(), a = w / 2 - bevel, b = d / 2 - bevel;
  s.moveTo(-a, -b).lineTo(a, -b).lineTo(a, b).lineTo(-a, b).closePath();
  const g = new ExtrudeGeometry(s, { depth: y1 - y0 - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
  return g.rotateX(-PI / 2).translate(x, y0 + bevel, z);
}

/** A door-shaped outline: straight sides and a round head. */
function archShape(w: number, h: number) {
  const s = new Shape(), r = w / 2;
  s.moveTo(-r, 0).lineTo(r, 0).lineTo(r, h - r).absarc(0, h - r, r, 0, PI, false).lineTo(-r, 0);
  return s;
}
const relief = (shape: Shape, depth: number, bevel = 0.0015) =>
  new ExtrudeGeometry(shape, { depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 14 });

function seal(size: number, depth: number) {
  const s = new Shape(), w = 0.77 * size, k = 0.17 * size, m = 0.21 * size;
  s.moveTo(0, size);
  s.quadraticCurveTo(k, m, w, 0);
  s.quadraticCurveTo(k, -m, 0, -size);
  s.quadraticCurveTo(-k, -m, -w, 0);
  s.quadraticCurveTo(-k, m, 0, size);
  return new ExtrudeGeometry(s, { depth, curveSegments: 10, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 })
    .translate(0, 0, -depth / 2);
}

// ---------------------------------------------------------------- the kit of parts
/** Inner and outer radius of each arch, half its depth, pier length, and the pipe that folds into it. */
const BAYS = [
  { lo: 0.198, hi: 0.262, d: 0.066, pier: 0.43, pipe: 0 },
  { lo: 0.275, hi: 0.345, d: 0.076, pier: 0.465, pipe: 0.175 },
  { lo: 0.36, hi: 0.43, d: 0.086, pier: 0.365, pipe: 0.13 },
  { lo: 0.445, hi: 0.515, d: 0.096, pier: 0.27, pipe: 0.155 },
] as const;
const COUNT = BAYS.length;
const TREADS = [0.084, 0.046, 0.084, 0.046, 0.084, 0.046, 0.09];

/**
 * One pose of the machine. Angles in degrees, measured from straight up and growing toward the
 * viewer: an arch at 0 stands, at -90 lies back. A pier at 180 stands on its feet, at 270 points
 * away, at 360 points to the sky. A pier stays between 90 and 270 ahead of its own arch.
 */
interface Pose {
  arch: number[];
  pier: number[];
  /** 1 when the brass pipe is unfolded from the end of the pier. */
  pipe: number[];
  /** Turn of each arch in its own plane. */
  roll: number[];
  door: number;
  stair: number;
  y: number;
  tilt: number;
  /** Where the lantern moves to, and how far its cap lifts. */
  lamp: [y: number, z: number, pitch: number, tip: number, cap: number, size: number];
}
const POSES: Record<Mood, Pose> = {
  // A small domed niche on a tapering corbel.
  idle: { arch: [0, -14, -31, -50], pier: [180, 180, 180, 180], pipe: [0, 0, 0, 0], roll: [0, 0, 0, 0], door: 0, stair: 0, y: 1.17, tilt: 0, lamp: [0, 0.03, 0, 0, 0.1, 1] },
  // A theatre cut into a hill, tipped on its side like a hand behind an ear.
  listening: { arch: [0, 9, 19, 30], pier: [270, 270, 270, 270], pipe: [0, 0, 0, 0], roll: [-62, -62, -62, -62], door: 0, stair: 0, y: 1.2, tilt: 0, lamp: [0, 0.03, 0.05, 0.2, 0.7, 1.04] },
  // A labyrinth: alternate arches hang, so the four of them close into broken rings.
  thinking: { arch: [178, 0, 180, 0], pier: [270, 270, 270, 270], pipe: [0, 0, 0, 0], roll: [0, 0, 0, 0], door: 0, stair: 0, y: 1.2, tilt: 0, lamp: [0, 0, -0.1, 0, 0.25, 1] },
  // An organ: the piers swing overhead as pipes and the arches come down as the console.
  speaking: { arch: [0, 150, 136, 121], pier: [258, 360, 360, 360], pipe: [0, 1, 1, 1], roll: [0, 0, 0, 0], door: 0, stair: 0, y: 1.145, tilt: 0, lamp: [0, 0.04, 0, 0, 0.3, 1.04] },
  // An open door with a canopy, a stair and something held out to you.
  'needs-you': { arch: [0, 11, 23, 36], pier: [180, 176, 169, 161], pipe: [0, 0, 1, 1], roll: [0, 0, 0, 0], door: 1, stair: 1, y: 1.22, tilt: 0.05, lamp: [0, 0.07, 0.1, 0, 1, 1.04] },
  // The great door, shut and sealed.
  approved: { arch: [0, 0, 0, 0], pier: [180, 180, 180, 180], pipe: [0, 0, 1, 1], roll: [0, 0, 0, 0], door: 0, stair: 0, y: 1.14, tilt: 0, lamp: [0, 0.035, 0, 0, 0.6, 1.04] },
  // A closed book.
  unbound: { arch: [-90, -90, -90, -90], pier: [90, 90, 90, 90], pipe: [0, 0, 0, 0], roll: [0, 0, 0, 0], door: 0, stair: 0, y: 1.02, tilt: 0.14, lamp: [0.05, 0, 0, 0, -0.3, 0.97] },
};
const FLAT = POSES.unbound;

/** The face is drawn on the glass itself, so an eye can narrow, widen and curl without a join. */
function faceMaterial() {
  const uniforms = {
    tint: { value: new Color(TONE.light) },
    power: { value: 1 },
    gaze: { value: new Vector2() },
    open: { value: new Vector2(1, 1) },
    grow: { value: 1 },
    smile: { value: 0 },
    brow: { value: new Vector2(1, 0) },
  };
  const m = finish(0x0a0e17, 0.17, 0.25);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vFace;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFace = position;');
    shader.fragmentShader = `
      varying vec3 vFace;
      uniform vec3 tint; uniform float power, grow, smile; uniform vec2 gaze, open, brow;
      vec2 eye(vec2 p, float side, float lift) {
        vec2 r = vec2(.0255, .0445) * grow;
        vec2 q = p - vec2(side * .057, -.006) - gaze;
        float e = length(q / vec2(r.x * (1. + .28 * smile), r.y * max(.05, lift))) - 1.;
        float under = 1. - length((q + vec2(0., r.y * mix(2.6, .36, smile))) / (r * vec2(1.22, .98)));
        float lid = q.y / r.y - brow.x - brow.y * side * q.x / r.x;
        float d = max(max(e, under), lid);
        return vec2(d, length(q / r));
      }
    ` + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      vec2 fp = vec2(atan(vFace.x, vFace.z) * .155, vFace.y);
      vec2 l = eye(fp, -1., open.x), r = eye(fp, 1., open.y);
      vec2 near = l.x < r.x ? l : r;
      float aa = max(fwidth(near.x), .02);
      float lit = (1. - smoothstep(-aa, aa, near.x)) * step(0., vFace.z);
      float halo = exp(-max(near.x, 0.) * 2.2) * .16 * (1. - smile) * step(0., vFace.z);
      totalEmissiveRadiance += power * tint * (lit * (1.35 + .8 * exp(-near.y * near.y * 2.)) + halo);
    `);
  };
  return { m, uniforms };
}

/**
 * Portico. Four nested arches cut from four concentric spheres, each on a brass drum it shares with
 * its own pair of piers. Nothing stretches or fades: the same rigid parts pitch on the drums, turn
 * in their own planes or revolve on their crowns, and stand as seven different small buildings.
 */
export function fold2(): Candidate {
  const root = new Group();
  const body = group(root);
  const stage = group(body);
  stage.rotation.order = 'ZXY';
  const solid = shellMaterial();
  // Lit joints are hottest where you look straight into them and deepen toward their edges.
  const ember = () => {
    const m = finish(0x2a2118, 0.5, 0, TONE.light, 1);
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        float into = pow(abs(dot(normalize(normal), normalize(vViewPosition))), 2.5);
        totalEmissiveRadiance *= mix(vec3(.72, .6, .5), vec3(1.25, 1.3, 1.4), into);`);
    };
    return m;
  };

  // ---- arches and piers
  const bays = BAYS.map(({ lo, hi, d, pier, pipe }, i) => {
    const frame = group(stage);
    const arch = group(frame), piers = group(frame), pipes = pipe ? group(piers, 0, -pier + 0.02) : null;
    const light = ember();
    const r = (lo + hi) / 2, w = hi - lo, drum = d + 0.005;
    const face = i % 2 ? STONE : PALE;

    const top = stock(arch, solid, light);
    const from = (drum + 0.004) / r, span = PI - 2 * from, parts = i ? 5 : 3;
    const section = shellSection(lo, hi, d, 0.006), gap = 0.0075 / r;
    for (let j = 0; j < parts; j++) {
      top.add(face, sweep(section, from + (span * j) / parts + (j ? gap : 0), from + (span * (j + 1)) / parts - (j < parts - 1 ? gap : 0)));
    }
    // The lit core shows at every joint; the soffit carries the track the next arch rides in.
    top.lit(sweep(shellSection(lo + 0.007, hi - 0.007, d - 0.007, 0.003), from, PI - from));
    top.lit(sweep(shellSection(lo - 0.003, lo + 0.004, d * 0.42, 0.001), from, PI - from));
    for (const s of [-1, 1]) {
      const edge = sqrt(lo * lo - d * d);
      top.add(GILT, sweep([[edge + 0.0125, s * d - 0.004], [edge + 0.0175, s * d - 0.004], [edge + 0.0175, s * d + 0.004], [edge + 0.0125, s * d + 0.004]], from, PI - from));
      top.lit(sweep([[edge + 0.001, s * d - 0.006], [edge + 0.011, s * d - 0.006], [edge + 0.011, s * d + 0.0025], [edge + 0.001, s * d + 0.0025]], from, PI - from));
      // The middle of the hinge belongs to the arch, its two cheeks to the pier.
      const x = s * r;
      top.add(BRONZE, axle(drum - 0.003, w * 0.4, x));
      top.add(face, block(w * 0.38, drum, d * 1.7, x, drum * 0.72));
    }
    top.build();

    const low = stock(piers, solid, light);
    for (const s of [-1, 1]) {
      const x = s * r;
      for (const c of [-1, 1]) {
        low.add(BRASS, axle(drum, w * 0.27, x + c * w * 0.355));
        low.add(INK, axle(drum - 0.012, 0.003, x + c * w * 0.485));
        low.lit(axle(drum - 0.021, 0.003, x + c * w * 0.492));
        low.add(GILT, axle(drum - 0.03, 0.004, x + c * w * 0.495));
      }
      if (i === COUNT - 1) {
        // The two outermost drums are the ones you see square on from the side.
        const boss = (g: BufferGeometry, out: number) => g.rotateY(PI / 2).translate(s * out, 0, 0);
        low.add(INK, axle(drum - 0.034, 0.003, s * (hi + 0.0025)));
        low.add(GILT, boss(seal(0.05, 0.004), hi + 0.003));
      }
      if (pipe) {
        // A channel, open at the back, that the pipe folds up into.
        const t = 0.0105, y1 = -drum + 0.012;
        const front = d - 0.03;
        low.add(face, slab(w, front, -pier, y1, x, d - front / 2));
        for (const c of [-1, 1]) low.add(face, slab(t, 2 * d - 0.006, -pier, y1, x + c * (w - t) / 2, -0.001, 0.002));
        low.lit(block(w - 2 * t - 0.002, pier - drum - 0.03, 0.003, x, -(pier + drum) / 2, 0.0285));
        for (const c of [-1, 0, 1]) low.add(BRONZE, block(0.004, pier - drum - 0.07, 0.003, x + c * 0.016, -(pier + drum) / 2 + 0.002, d));
        low.add(GILT, slab(w + 0.005, front + 0.004, -pier - 0.006, -pier + 0.014, x, d - front / 2, 0.002));
        low.add(BRASS, axle(0.013, w + 0.004, x, -pier + 0.02, 0, 20));
      }
    }
    if (!pipe) {
      // The smallest bay is a real doorway: jambs, a glowing room behind, a sill below.
      for (const s of [-1, 1]) {
        low.add(face, slab(w, 2 * d, -pier + 0.01, -drum + 0.012, s * r, 0));
        low.lit(block(0.004, pier - drum - 0.03, d * 0.9, s * (lo - 0.001), -(pier + drum) / 2));
      }
      low.add(INK, slab(2 * lo, 0.012, -pier + 0.02, -0.172, 0, -d + 0.01, 0.002));
      low.lit(relief(archShape(0.25, 0.222), 0.003).translate(0, -pier + 0.03, -d + 0.016));
      low.add(INK, relief(archShape(0.19, 0.21), 0.003).translate(0, -pier + 0.03, -d + 0.021));
      low.lit(relief(archShape(0.13, 0.17), 0.003).translate(0, -pier + 0.03, -d + 0.026));
      // A blind arch closes the back.
      low.add(GILT, relief(archShape(0.27, 0.233), 0.003).rotateY(PI).translate(0, -pier + 0.026, -d + 0.003));
      low.add(face, relief(archShape(0.252, 0.224), 0.003).rotateY(PI).translate(0, -pier + 0.026, -d + 0.001));
      low.add(INK, relief(archShape(0.16, 0.17), 0.003).rotateY(PI).translate(0, -pier + 0.026, -d - 0.001));
      low.lit(relief(archShape(0.012, 0.13), 0.003).rotateY(PI).translate(0, -pier + 0.026, -d - 0.003));
      low.add(face, slab(2 * hi, 2 * d + 0.018, -pier - 0.014, -pier + 0.014, 0, 0));
      low.add(GILT, slab(2 * hi + 0.004, 2 * d + 0.022, -pier - 0.004, -pier + 0.003, 0, 0, 0.001));
    }
    low.build();

    if (pipes) {
      const rod = stock(pipes, solid, light);
      for (const s of [-1, 1]) {
        const x = s * r;
        rod.add(BRASS, post(0.0215, 0.0215, pipe - 0.02, x, -pipe / 2 - 0.008));
        rod.add(GILT, post(0.0235, 0.0235, 0.007, x, -0.03));
        rod.add(GILT, post(0.0235, 0.0225, 0.012, x, -pipe + 0.006));
        rod.lit(post(0.0165, 0.0165, 0.003, x, -pipe - 0.0005));
        // The lip of the pipe, on the side that faces you when it stands overhead.
        rod.add(INK, relief(archShape(0.022, 0.04), 0.004).rotateY(PI).translate(x, -0.085, -0.0185));
        rod.lit(block(0.02, 0.006, 0.004, x, -0.044, -0.0215));
      }
      rod.build();
    }
    return {
      frame, arch, piers, pipes, light,
      a: new Spring(0, 95, 13.5), p: new Spring(PI, 90, 14), k: new Spring(0, 120, 15), r: new Spring(0, 80, 14.5),
      spin: 1,
    };
  });

  // ---- doors, stair and star
  const gateLight = ember(), core = bays[0];
  const doors = [-1, 1].map((s) => {
    const w = 0.194, y = -BAYS[0].pier + 0.016, h = 0.238;
    const door = group(core.piers, s * 0.196, y, 0.05);
    const leaf = stock(door, solid, gateLight), x = (-s * w) / 2;
    leaf.add(WALNUT, slab(w - 0.004, 0.016, 0, h, x, 0, 0.003));
    for (const f of [-1, 1]) {
      const place = (g: BufferGeometry, lift: number, depth: number) =>
        (f > 0 ? g : g.rotateY(PI)).translate(x, lift, f * depth);
      leaf.add(GILT, place(relief(archShape(0.142, 0.204), 0.003), 0.018, 0.007));
      leaf.add(INK, place(relief(archShape(0.128, 0.19), 0.003), 0.025, 0.009));
      leaf.add(BRASS, place(relief(archShape(0.082, 0.146), 0.004), 0.034, 0.011));
      leaf.add(WALNUT, place(relief(archShape(0.066, 0.131), 0.003), 0.041, 0.0135));
      leaf.add(GILT, place(seal(0.024, 0.006), 0.135, 0.018));
      for (const c of [-1, 0, 1]) leaf.add(BRASS, place(block(0.005, 0.052, 0.005, c * 0.015, 0), 0.08, 0.017));
    }
    leaf.lit(block(0.006, h - 0.006, 0.02, -s * (w - 0.004), h / 2));
    leaf.add(BRASS, post(0.008, 0.008, h, 0, h / 2, 0, 16));
    leaf.build();
    return { door, s };
  });

  // The stair is one ribbon of seven boards, hinged on alternate faces, that packs flat under the sill.
  const stairLight = ember(), boards: Group[] = [], thick = 0.01;
  let carrier = core.piers, at: [number, number] = [-BAYS[0].pier - 0.014 - thick / 2, -0.014];
  TREADS.forEach((length, i) => {
    const board = group(carrier, 0, at[0], at[1]);
    const w = 0.4 + 0.013 * i, b = stock(board, solid, stairLight), flat = i % 2 === 0;
    b.add(flat ? PALE : WALNUT, slab(w, length - 0.004, -thick / 2 + 0.0005, thick / 2 - 0.0005, 0, length / 2, 0.002));
    if (flat) {
      b.lit(block(w - 0.03, 0.005, 0.006, 0, 0, length - 0.001));
      b.add(BRASS, block(w + 0.002, 0.004, 0.012, 0, thick / 2 - 0.001, length - 0.012));
    }
    if (i === TREADS.length - 1) {
      // The underside of the last board is the cover of the book when the whole machine lies closed.
      const under = (g: BufferGeometry, x: number, z: number) => g.rotateX(PI / 2).translate(x, -thick / 2, z);
      b.add(GILT, under(seal(0.036, 0.006), 0, length / 2));
      for (const c of [-1, 1]) {
        b.add(BRASS, under(block(w - 0.03, 0.004, 0.004, 0, 0), 0, length / 2 + c * (length / 2 - 0.01)));
        b.add(BRASS, under(block(0.1, 0.004, 0.004, 0, 0), c * 0.11, length / 2));
      }
    }
    b.build();
    boards.push(board);
    carrier = board;
    at = [(flat ? -1 : 1) * (thick / 2), length];
  });

  const starLight = finish(TONE.ink, 0.29, 0.18, TONE.amber, 1.3);
  const star = group(body);
  const s = stock(star, solid, starLight);
  s.add(GILT, seal(0.072, 0.02));
  for (const f of [-1, 1]) s.lit(seal(0.053, 0.006).translate(0, 0, f * 0.012));
  s.build();
  const starGlow = glow(TONE.amber, 0.34);
  star.add(starGlow);

  // ---- the lantern
  const lamp = group(body), lampLight = ember();
  const { m: glass, uniforms: face } = faceMaterial();
  lamp.add(new Mesh(turned([[0, -0.118], [0.09, -0.118], [0.128, -0.104], [0.149, -0.078], [0.157, -0.044], [0.158, 0],
    [0.155, 0.036], [0.144, 0.066], [0.12, 0.09], [0, 0.1]]), glass));
  const base = stock(lamp, solid, lampLight);
  base.add(BRASS, turned([[0, -0.158], [0.05, -0.157], [0.094, -0.146], [0.13, -0.122], [0.152, -0.092], [0.158, -0.074], [0.155, -0.068], [0.14, -0.07]]));
  base.add(INK, turned([[0.157, -0.082], [0.1605, -0.078], [0.1605, -0.072], [0.157, -0.068]]));
  base.lit(turned([[0.03, -0.1595], [0.062, -0.1575], [0.084, -0.1515], [0.06, -0.152]]));
  base.lit(turned([[0.09, 0.072], [0.138, 0.066], [0.138, 0.076], [0.09, 0.09]]));
  base.build();
  const cap = group(lamp, 0, 0.052);
  const lid = stock(cap, solid, lampLight);
  lid.add(SHELL, turned([[0.12, 0.004], [0.161, 0.004], [0.163, 0.009], [0.158, 0.024], [0.143, 0.046], [0.117, 0.068], [0.08, 0.085], [0.038, 0.094], [0, 0.095]]));
  lid.add(GILT, turned([[0.12, -0.004], [0.163, -0.004], [0.167, 0.001], [0.165, 0.008], [0.158, 0.01]]));
  lid.lit(turned([[0.1, -0.006], [0.157, -0.0055], [0.157, -0.0035], [0.1, -0.003]]));
  lid.add(GILT, turned([[0, 0.1], [0.016, 0.0995], [0.031, 0.0955], [0.034, 0.09]]));
  const badge = (g: BufferGeometry, out: number) => g.translate(0, 0, out).rotateX(-0.72).translate(0, 0.0465, 0.1365);
  lid.add(BRASS, badge(new CylinderGeometry(0.0285, 0.031, 0.012, 40).rotateX(PI / 2), 0));
  lid.add(INK, badge(new CylinderGeometry(0.0235, 0.0235, 0.003, 40).rotateX(PI / 2), 0.0065));
  lid.lit(badge(seal(0.017, 0.003), 0.0095));
  lid.build();
  const halos = [-1, 1].map((e) => {
    const h = glow(TONE.light, 0.17, 0.4);
    h.position.set(e * 0.055, -0.006, 0.16);
    lamp.add(h);
    return h;
  });

  const spill = glow(TONE.light, 0.95, 0);
  spill.position.z = -0.2;
  body.add(spill);
  const hearth = glow(TONE.amber, 0.5, 0);
  hearth.position.set(0, -0.31, 0.02);
  core.piers.add(hearth);
  // A breath of light over the mouth of each pipe.
  const puffs = [1, 2, 3].flatMap((i) => [-1, 1].map((e) => {
    const g = glow(TONE.light, 0.12, 0);
    stage.add(g);
    return { g, i, e, x: (e * (BAYS[i].lo + BAYS[i].hi)) / 2, top: BAYS[i].pier + BAYS[i].pipe };
  }));

  // ---- acting
  const gold = new Color(TONE.light), deep = new Color(0xffbb48), mint = new Color(TONE.mint), amber = new Color(0xff8a14), tint = new Color(), seam = new Color();
  const yaw = new Follow(0, 0.13), pitch = new Follow(0, 0.13), headYaw = new Follow(0, 0.07), headPitch = new Follow(0, 0.07);
  const leanZ = new Spring(0, 60, 9), leanX = new Spring(0, 60, 9), trail = new Spring(0, 34, 6);
  const level = new Follow(0, 0.045);
  const y = new Spring(POSES.idle.y, 90, 11), tilt = new Spring(0, 70, 10);
  const doorAngle = new Spring(0, 85, 10.5), stair = new Spring(0, 60, 13), starOut = new Spring(0, 70, 10.5), starUp = new Spring(0, 60, 11);
  const ly = new Spring(0, 120, 12), lz = new Spring(0.03, 120, 14), lp = new Spring(0, 120, 11), lr = new Spring(0, 90, 9), lc = new Spring(0.1, 170, 12), ls = new Spring(1, 120, 12);
  const smile = new Follow(0, 0.05), wide = new Follow(1, 0.07);
  const flash = [0, 0, 0, 0], angles = BAYS.map(() => [0, PI, 0]);
  let last: Mood | '' = '', elapsed = 9, turn = 0;

  return {
    root,
    update(f) {
      const { weight: w, night, reduced } = f;
      const dt = reduced ? 0 : f.dt, snap = dt <= 0, t = reduced ? 0.6 : f.time;
      // It always stands up as the plain portico first, and folds from there.
      const settling = f.presence < 0.98 && (f.mood === 'thinking' || f.mood === 'listening' || f.mood === 'speaking');
      const act: Mood = settling ? 'idle' : f.mood, pose = POSES[act];
      const changed = last !== act;
      if (changed) {
        const from = last ? POSES[last] : pose;
        last = act;
        elapsed = snap ? 9 : 0;
        if (f.mood === 'approved' && starOut.value < 0.2) starUp.value = 1;
        if (!snap && !bays.some((b) => b.spin > 0 && b.spin < 1)) {
          // Wind up first: every joint is knocked a little the wrong way before it goes.
          for (let i = 0; i < COUNT; i++) {
            bays[i].a.velocity -= 2.2 * tanh((pose.arch[i] - from.arch[i]) / 40);
            bays[i].p.velocity -= 1.6 * tanh((pose.pier[i] - from.pier[i]) / 60);
          }
          y.velocity -= f.mood === 'unbound' ? 0 : 0.55;
          lc.velocity -= 5;
          if (f.mood === 'approved') for (let i = 1; i < COUNT; i++) bays[i].spin = 0;
          if (f.mood === 'thinking') turn = 0;
        }
      } else if (!snap) elapsed += dt;
      const awake = (1 - w.unbound) * smooth((f.presence - 0.2) / 0.5);
      const voice = level.to(reduced ? 0.6 : f.voice, dt);
      const yes = w.approved, wait = w['needs-you'], think = w.thinking, talk = w.speaking;

      // ---- the machine
      const rolling = act === 'listening' || act === 'thinking';
      const packed = doorAngle.value < 0.12 && stair.value < 0.07 && starUp.value > 0.86;
      let level0 = true, away = true, upright = true, revolving = false;
      for (const b of bays) {
        if (abs(b.r.value) > 0.05) level0 = false;
        if (abs(b.p.value - 1.5 * PI) > 0.16) away = false;
        if (abs(b.a.value) > 0.06 || abs(b.p.value - PI) > 0.06) upright = false;
        if (b.spin > 0 && b.spin < 1) revolving = true;
      }
      // The labyrinth turns ring by ring: a quick sixth of a turn, a pause, then the next.
      if (act === 'thinking' && away) turn += dt;
      let most = -9, least = 9;
      for (let i = 0; i < COUNT; i++) {
        const b = bays[i], late = 0.05 * (COUNT - 1 - i);
        const go = snap || elapsed > late;
        let arch = pose.arch[i] * DEG, pier = pose.pier[i] * DEG, roll = pose.roll[i] * DEG, pipe = pose.pipe[i];
        if (act === 'thinking' && i) {
          const beatTime = snap ? 0 : turn * 0.62 - i * 0.16;
          const n = floor(max(0, beatTime)), e = smooth((max(0, beatTime) - n) / 0.5);
          roll = ((n + e) * 60 + 30 - 24 * i) * DEG;
        }
        if (snap) b.spin = 1;
        else if (revolving) {
          // Mid-revolution: finish the turn before anything else folds.
          arch = 0; pier = PI; roll = 0; pipe = i > 1 ? 1 : 0;
        } else if (rolling) {
          if (!away) roll = 0;
        } else if (!level0) {
          pier = 1.5 * PI; roll = 0; pipe = 0;
          arch = max(arch, 0);
        }
        // The porch waits for its stair and doors before it moves.
        if (i === 0 && !snap && (stair.value > 0.08 || doorAngle.value > 0.15)) pier = PI;
        if (roll === 0 && abs(b.r.value) > PI) b.r.value = wrap(b.r.value);
        if (go) {
          b.a.to(arch, dt);
          b.p.to(pier, dt);
          b.k.to(pipe, dt);
          b.r.to(roll, dt);
        }
        if (b.spin < 1 && (upright && packed || b.spin > 0) && !snap) {
          if (f.mood === 'approved' || b.spin > 0) {
            const was = b.spin;
            b.spin = min(1, b.spin + dt / (0.52 + 0.1 * i));
            if (b.spin === 1 && was < 1) flash[i] = 1;
          } else b.spin = 1;
        }
        flash[i] *= exp(-dt * 4.5);
        if (snap) flash[i] = 0;

        // Arrival is the book opening: outer leaves first, each running past upright and back.
        const open = popUp((f.presence - 0.24 - 0.075 * (COUNT - 1 - i)) / 0.5);
        const ripple = sin(6.2 * t - 1.5 * i);
        const breathe = reduced ? 0 : sin(1.35 * t - 0.5 * i);
        let A = mix(FLAT.arch[i] * DEG, b.a.value, open);
        let P = mix(FLAT.pier[i] * DEG, b.p.value, open);
        A += i * (0.022 * breathe * w.idle + 0.016 * breathe * w.listening + 0.02 * breathe * wait) + talk * (i ? 0.05 * ripple * voice : 0);
        A -= i * 0.05 * trail.value;
        P += talk * (i ? 0.035 * ripple * voice : 0);
        angles[i][1] = P;
        // An arch keeps square to its own piers and its neighbour's, and clear of every pier it encloses.
        const near = i ? angles[i - 1][1] : P;
        A = clamp(A, max(P - 272 * DEG, near - 274 * DEG, most - 310 * DEG), min(P - 88 * DEG, near - 86 * DEG, least - 50 * DEG));
        most = max(most, P);
        least = min(least, P);
        angles[i][0] = A;
        // A pier only unfolds its pipe near the vertical, so it never sweeps wide.
        const clear = smooth((0.5 - abs(sin(P))) / 0.25);
        const K = b.k.value * clear * clamp(open) - talk * clear * (i ? 0.055 * (1 + ripple) * voice : 0);
        angles[i][2] = K;
        b.arch.rotation.x = A;
        b.piers.rotation.x = P - PI;
        if (b.pipes) b.pipes.rotation.x = PI * clamp(1 - K);
        const e = b.spin < 1 ? b.spin : 0;
        const ease = e < 0.5 ? 4 * e * e * e : 1 - (-2 * e + 2) ** 3 / 2;
        b.frame.rotation.set(0, (i % 2 ? 1 : -1) * TAU * ease, b.r.value * clamp(open));
      }

      // ---- the body
      yaw.to(f.look.yaw * awake, dt);
      pitch.to(f.look.pitch * awake, dt);
      leanZ.to(reduced ? 0 : 0.13 * tanh(f.travel.z * 1.1), dt);
      leanX.to(reduced ? 0 : -0.15 * tanh(f.travel.x * 1.1), dt);
      trail.to(reduced ? 0 : tanh(f.travel.z) + 0.6 * abs(tanh(f.travel.x)), dt);
      tilt.to(pose.tilt, dt);
      y.to(pose.y, dt);
      const drift = reduced ? 0 : 0.012 * sin(1.5 * t) * awake;
      body.visible = f.presence > 0.001;
      body.scale.setScalar(max(0.001, smooth(f.presence / 0.22)));
      body.position.y = mix(0.92, y.value, smooth((f.presence - 0.2) / 0.6)) + drift;
      body.rotation.set(tilt.value + 0.2 * pitch.value + leanZ.value, 0.45 * yaw.value, leanX.value, 'YXZ');

      // ---- the lantern leads
      headYaw.to(f.look.yaw * awake, dt);
      headPitch.to(f.look.pitch * awake, dt);
      const [py, pz, pp, pr, pc, ps] = pose.lamp;
      const nod = f.mood === 'approved' ? 0.34 * exp(-(((elapsed - 0.95) / 0.13) ** 2)) - 0.16 * exp(-(((elapsed - 0.7) / 0.13) ** 2)) : 0;
      ly.to(py, dt);
      lz.to(pz, dt);
      lp.to(pp + (reduced ? 0 : nod), dt);
      lr.to(pr, dt);
      lc.to(pc, dt);
      ls.to(ps, dt);
      const musing = reduced ? 0 : think;
      const clearFront = 1 - smooth(abs(angles[0][0]) / 0.4) * (angles[0][0] > 0 ? 1 : 0);
      const laid = smooth((-angles[0][0] - 1) / 0.5);
      lamp.position.set(0, mix(min(ly.value, 0), FLAT.lamp[0], laid) + 0.01 * voice * talk, lz.value * clearFront);
      lamp.scale.setScalar(mix(1, ls.value, clearFront));
      lamp.rotation.set(
        lp.value + 0.55 * headPitch.value + 0.07 * voice * talk - 0.05 * musing * sin(0.9 * t),
        0.5 * headYaw.value + 0.2 * musing * sin(0.7 * t), lr.value - 0.7 * leanX.value + 0.05 * musing * sin(1.1 * t), 'YXZ');
      const lift = clamp(lc.value * awake + 0.35 * voice * talk, -0.15, 1.25);
      cap.position.y = 0.052 + 0.0115 * lift;
      cap.rotation.set(-0.05 * lift, 0, 0.07 * think - 0.06 * w.listening);

      // ---- colour
      tint.copy(gold).lerp(amber, wait * 0.8).lerp(mint, yes);
      // In sunlight a pale seam disappears into pale stone, so by day the creases burn a deeper gold.
      seam.copy(deep).lerp(gold, 0.55 * night).lerp(amber, wait).lerp(mint, yes);
      // The creases blaze for a moment as the book falls open.
      const dawn = reduced ? 0 : exp(-(((f.presence - 0.62) / 0.13) ** 2));
      const pulse = reduced ? 0.5 : 0.5 + 0.5 * sin(2.7 * t);
      face.tint.value.copy(tint);
      face.power.value = awake * (1 - 0.48 * wait) * (1.15 + 0.25 * night + 0.2 * voice * talk);
      face.gaze.value.set(0.02 * headYaw.value + 0.014 * musing * sin(1.3 * t), -0.024 * headPitch.value + 0.012 * think);
      const shut = reduced ? 1 : 1 - 0.97 * exp(-((sin(0.71 * t - 0.4) * 17) ** 2)) * (1 - yes);
      const open = awake * shut;
      face.open.value.set(open * (1 - 0.32 * think), open * (1 + 0.06 * w.listening));
      face.smile.value = smile.to(f.mood === 'approved' && (snap || elapsed > 0.22) ? 1 : 0, dt);
      face.grow.value = wide.to(1 + 0.2 * w.listening + 0.14 * wait + 0.06 * yes - 0.04 * think, dt);
      face.brow.value.set(mix(1.1, 0.45, think) + 0.2 * wait, 0.32 * wait - 0.1 * think);
      for (const h of halos) {
        h.material.color.copy(tint);
        h.material.opacity = open * (0.16 + 0.3 * night) * (1 - 0.8 * yes);
      }
      lampLight.emissive.copy(seam);
      lampLight.emissiveIntensity = awake * (1.1 + 0.5 * night + 0.7 * lift);
      solid.emissive.copy(tint);
      solid.emissiveIntensity = 0.03 * night + awake * (0.35 + 0.55 * night);
      for (let i = 0; i < COUNT; i++) {
        const ripple = 0.5 + 0.5 * sin(6.2 * t - 1.5 * i);
        const seek = 0.5 + 0.5 * sin(2.6 * t - 1.6 * i);
        const { light } = bays[i];
        light.emissive.copy(seam);
        light.emissiveIntensity = 0.05 + awake * (0.95 + 0.35 * night + 0.25 * w.listening + 0.8 * think * seek - 0.3 * think
          + talk * (1.7 * voice * ripple - 0.2) + wait * (0.05 + 0.4 * pulse) + yes * 0.35 + 2.2 * flash[i] + 1.1 * dawn);
      }

      // ---- doors, stair, star
      const ready = snap || elapsed > 0.2;
      const quick = f.mood === 'needs-you' ? 1 : 1.5;
      doorAngle.to(f.mood === 'needs-you' && ready ? 1 : 0, dt * quick);
      stair.to(f.mood === 'needs-you' && (snap || elapsed > 0.3) ? 1 : 0, dt * quick);
      const stood = smooth((f.presence - 0.86) / 0.14), swing = clamp(doorAngle.value, 0, 1.12) * stood;
      for (const d of doors) d.door.rotation.y = d.s * 1.92 * swing * clamp(awake * 1.4);
      gateLight.emissive.copy(seam);
      gateLight.emissiveIntensity = awake * (1 + 0.4 * night + yes + 2.5 * flash[COUNT - 1] + wait);
      hearth.material.color.copy(tint);
      hearth.material.opacity = awake * wait * swing * (0.5 + 0.3 * night + 0.12 * pulse);
      const lay = stair.value * awake * stood;
      stairLight.emissive.copy(seam);
      stairLight.emissiveIntensity = awake * (0.7 + 1.1 * wait * (0.6 + 0.4 * pulse));
      for (let i = 0; i < boards.length; i++) {
        // Boards let go from the sill outward. Treads end level, risers end upright.
        const u = clamp(lay * 2.2 - 0.18 * i, 0, 1), e = smooth(u);
        if (i) boards[i].rotation.x = (i % 2 ? 1 : -1) * mix(PI, PI / 2, e);
      }

      starOut.to(wait > 0.3 && f.mood === 'needs-you' && (snap || elapsed > 0.42) || f.mood === 'approved' ? 1 : 0, dt);
      if (f.mood === 'approved' || starOut.value > 0.05 && f.mood !== 'needs-you') starUp.to(f.mood === 'approved' || starUp.value > 0.5 ? 1 : 0, f.mood === 'approved' && elapsed < 0.1 ? min(dt, 1e-4) : dt);
      else starUp.to(0, starUp.value > 0.5 ? 0 : dt);
      const show = clamp(starOut.value, 0, 1.2) * awake * stood, up = starUp.value;
      star.visible = show > 0.02;
      const arc = sin(PI * clamp(up)), dock = smooth((up - 0.62) / 0.38), high = 1 - (1 - clamp(up)) ** 2;
      star.position.set(0,
        mix(mix(-0.32, -0.255, clamp(show)) + (reduced ? 0 : 0.012 * sin(2.4 * t) * (1 - clamp(up))), 0.592, high) + 0.05 * arc,
        mix(mix(0.02, 0.4, show), 0, dock));
      star.rotation.set(0, reduced ? 0 : 0.35 * sin(1.9 * t) * (1 - clamp(up)) + TAU * smooth(up), 0);
      star.scale.setScalar(max(0.001, clamp(show) * (1 + 0.06 * pulse * wait)));
      starLight.emissive.copy(tint);
      starLight.emissiveIntensity = 1.05 + 0.5 * yes + 0.5 * pulse + 1.5 * flash[COUNT - 1];
      starGlow.material.color.copy(tint);
      starGlow.material.opacity = clamp(show) * (0.42 + 0.2 * pulse + 0.15 * night);

      spill.material.color.copy(tint);
      spill.material.opacity = awake * (0.05 + 0.27 * night + 0.3 * flash[COUNT - 1] + 0.35 * dawn);
      for (const p of puffs) {
        const ripple = 0.5 + 0.5 * sin(6.2 * t - 1.5 * p.i);
        const reach = p.top * -cos(angles[p.i][1] - PI), rise = 0.02 + 0.05 * ripple * voice;
        const amount = talk * smooth((reach - 0.15) / 0.15) * clamp(angles[p.i][2]);
        p.g.visible = amount > 0.01;
        p.g.position.set(p.x, reach + rise, 0);
        p.g.scale.setScalar(0.09 + 0.12 * voice * ripple);
        p.g.material.color.copy(tint);
        p.g.material.opacity = amount * (0.22 + 0.85 * voice * ripple);
      }
    },
  };
}
