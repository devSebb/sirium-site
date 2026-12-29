import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Path,
  RepeatWrapping,
  ShaderMaterial,
  Shape,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type IUniform,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { concreteTexture } from '../world/concrete';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

/**
 * Keystone. The top stone of an arch, cut into eight pieces around a seam of light.
 *
 * - Four courses, bottom to top: foot, lower, upper, crown. The lower and upper courses split
 *   into two leaves each, and the upper course carries a drawer: a small keystone inside the
 *   large one. The eighth piece is the brass core that never moves out of true.
 * - Every slab is drawn on a square grid and then pulled into the wedge, so all the joints
 *   converge like the joints of a real arch.
 * - It has no face. Opening, turning, breathing, offering and closing are the whole language.
 */

const { PI, sin, cos, abs, min, max, floor, exp, hypot } = Math;
const TAU = 2 * PI;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ── The wedge ─────────────────────────────────────────────────────────────────────────────────

const HEART = 1.25;
/** Half height of the whole stone. */
const H = 0.265;
/** How far each face leans out per metre of height. */
const SLOPE = 0.142;
/** Half width at a height y from the centre. The depth follows it. */
const halfWidth = (y: number) => 0.149 + SLOPE * y;
const DEPTH = 0.76;
/** Joint heights, from the bottom. */
const COURSES: [number, number][] = [
  [-H, -0.176],
  [-0.17, -0.034],
  [-0.028, 0.164],
  [0.17, H],
];
const JOINTS = [0, 1, 2].map((i) => (COURSES[i][1] + COURSES[i + 1][0]) / 2);
/** The travertine rib that runs the full height of the front: a keystone inside the keystone. */
const RIB = 0.33;

type P2 = [number, number];
const box = (x0: number, z0: number, x1: number, z1: number): P2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

/** A bevelled prism from a plan. Plan units are half widths: x and z run from -1 to 1. */
function prism(plan: P2[], y0: number, y1: number, { bevel = 0.004, hole = undefined as P2[] | undefined, wedge = true } = {}): BufferGeometry {
  const S = 0.15;
  const at = (p: P2): P2 => [p[0] * S, p[1] * S];
  const inset = (points: P2[], by: number) => {
    // Move every edge inward so the bevel finishes on the drawn line.
    const n = points.length;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const a = points[i],
        b = points[(i + 1) % n];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const s = area > 0 ? 1 : -1;
    return points.map((p, i): P2 => {
      const a = points[(i + n - 1) % n],
        b = points[(i + 1) % n];
      const l1 = hypot(p[0] - a[0], p[1] - a[1]),
        l2 = hypot(b[0] - p[0], b[1] - p[1]);
      const n1: P2 = [(-(p[1] - a[1]) / l1) * s, ((p[0] - a[0]) / l1) * s],
        n2: P2 = [(-(b[1] - p[1]) / l2) * s, ((b[0] - p[0]) / l2) * s];
      const k = by / max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
      return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
    });
  };
  const outline = inset(plan.map(at), bevel).map((p) => new Vector2(...p));
  const shape = new Shape(outline);
  if (hole) shape.holes.push(new Path(inset(hole.map(at), -bevel).map((p) => new Vector2(...p))));
  const g = new ExtrudeGeometry(shape, {
    depth: max(0.0004, y1 - y0 - 2 * bevel),
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 1,
    steps: 1,
  });
  g.translate(0, 0, bevel);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = y0 + p.getZ(i);
    const w = wedge ? halfWidth(y) / S : 1;
    p.setXYZ(i, p.getX(i) * w, y, p.getY(i) * w * DEPTH);
  }
  // (x, y) -> (x, z) flips the winding.
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i + 1),
      y = p.getY(i + 1),
      z = p.getZ(i + 1);
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    p.setXYZ(i + 2, x, y, z);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/** Box-mapped texture coordinates in metres, so every face shows the stone at one scale. */
function mapped(g: BufferGeometry, scale: number, ox = 0, oy = 0): BufferGeometry {
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const nx = abs(n.getX(i)),
      ny = abs(n.getY(i)),
      nz = abs(n.getZ(i));
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    if (ny > nx && ny > nz) {
      uv[i * 2] = (x + ox) * scale;
      uv[i * 2 + 1] = (z + oy) * scale;
    } else {
      uv[i * 2] = ((nx > nz ? z : x) + ox) * scale;
      uv[i * 2 + 1] = (y + oy) * scale;
    }
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}

/** A plain part joins its neighbours only if they share attributes. */
const plain = (g: BufferGeometry) => mapped(g.index ? g.toNonIndexed() : g, 1);

// ── Materials ─────────────────────────────────────────────────────────────────────────────────

/** The relief of rough-sawn formwork: boards, grain, the steps between them and a few blowholes. */
function boardRelief(): CanvasTexture {
  let seed = 9137;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const w = 512,
    h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  const boards = 6;
  for (let b = 0; b < boards; b++) {
    const y = (b * h) / boards,
      bh = h / boards;
    const level = 128 + (random() - 0.5) * 60;
    c.fillStyle = `rgb(${level},${level},${level})`;
    c.fillRect(0, y, w, bh);
    for (let i = 0; i < 30; i++) {
      const gy = y + random() * bh;
      const tone = random() > 0.5 ? 255 : 0;
      c.strokeStyle = `rgba(${tone},${tone},${tone},${0.02 + random() * 0.07})`;
      c.lineWidth = 0.6 + random() * 1.7;
      const wave = random() * TAU,
        amp = random() * 1.8;
      c.beginPath();
      for (let x = 0; x <= w; x += 16) c.lineTo(x, gy + amp * sin((x / w) * TAU + wave));
      c.stroke();
    }
    c.fillStyle = 'rgba(10,10,10,.85)';
    c.fillRect(0, y, w, 2.2);
    c.fillStyle = 'rgba(255,255,255,.4)';
    c.fillRect(0, y + 2.2, w, 1.4);
  }
  for (let i = 0; i < 150; i++) {
    c.fillStyle = `rgba(0,0,0,${0.35 + random() * 0.4})`;
    c.beginPath();
    c.ellipse(random() * w, random() * h, 0.8 + random() * 2.2, 0.7 + random() * 1.5, 0, 0, TAU);
    c.fill();
  }
  const t = new CanvasTexture(canvas);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

interface Lamp {
  [name: string]: IUniform;
  uHeart: { value: Vector3 };
  uTint: { value: Color };
  uLevel: { value: number };
  /** The seam light on the stone either side of each joint. */
  uLip: { value: number };
}

/**
 * The light in the core, as every slab receives it. A point source evaluated in the material, so it
 * reaches only the faces that look inward and costs the rest of the scene nothing.
 */
function lit<M extends MeshStandardMaterial>(m: M, lamp: Lamp, metal: number): M {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lamp);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHigh;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHigh = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHeart; uniform vec3 uTint; uniform float uLevel; uniform float uLip; varying float vHigh;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        vec3 toHeart = (viewMatrix * vec4(uHeart, 1.0)).xyz + vViewPosition;
        float near2 = dot(toHeart, toHeart);
        float faced = max(0.0, dot(normal, normalize(toHeart)));
        totalEmissiveRadiance += diffuseColor.rgb * uTint * uLevel * faced * ${metal.toFixed(2)} / (1.0 + near2 * 90.0);
        float lip = min(abs(vHigh - ${JOINTS[0].toFixed(4)}), min(abs(vHigh - ${JOINTS[1].toFixed(4)}), abs(vHigh - ${JOINTS[2].toFixed(4)})));
        totalEmissiveRadiance += diffuseColor.rgb * uTint * uLip * (exp(-lip * 95.0) + 0.3 * exp(-lip * 22.0));`,
      );
  };
  m.customProgramCacheKey = () => 'keystone' + metal;
  return m;
}

/** The seam: strips of light set just inside each joint. `s` runs once round the stone. */
function seamMaterial() {
  const uniforms = {
    tint: { value: new Color(TONE.light) },
    run: { value: new Color(TONE.mint) },
    level: { value: new Float32Array(4).fill(1) },
    head: { value: -1 },
    sweep: { value: 0 },
    all: { value: 0 },
    side: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 seam; varying vec2 vSeam; varying float vFront;
      void main() { vSeam = seam; vFront = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform vec3 run; uniform float level[4]; uniform float head; uniform float sweep; uniform float all; uniform float side;
      varying vec2 vSeam; varying float vFront;
      void main() {
        int j = int(vSeam.y + 0.5);
        float l = j == 0 ? level[0] : j == 1 ? level[1] : j == 2 ? level[2] : level[3];
        l *= 1.0 + side * smoothstep(-0.12, 0.14, vFront);
        // The mint line: a bright head with a long wake, racing the perimeter.
        float behind = fract(head - vSeam.x);
        float comet = sweep * (exp(-behind * 5.0) + 1.6 * exp(-behind * 60.0));
        vec3 c = mix(tint * l, run * max(l, 0.9), clamp(all, 0.0, 1.0)) + run * comet * 1.8;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { material, uniforms };
}

/** A band round the stone at height y, tagged with its joint and its place on the perimeter. */
function band(y: number, height: number, inset: number, joint: number): BufferGeometry {
  const pos: number[] = [],
    seam: number[] = [],
    index: number[] = [];
  const w = halfWidth(y) - inset,
    d = halfWidth(y) * DEPTH - inset;
  const corners: P2[] = [
    [-w, d],
    [w, d],
    [w, -d],
    [-w, -d],
    [-w, d],
  ];
  const total = 4 * (w + d);
  let run = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i],
      b = corners[i + 1];
    const l = hypot(b[0] - a[0], b[1] - a[1]);
    const n = pos.length / 3;
    pos.push(a[0], y - height / 2, a[1], b[0], y - height / 2, b[1], b[0], y + height / 2, b[1], a[0], y + height / 2, a[1]);
    for (const s of [run, run + l, run + l, run]) seam.push(s / total, joint);
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    run += l;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('seam', new Float32BufferAttribute(seam, 2));
  g.setIndex(index);
  return g;
}

/** Light spilling out of a joint: a soft skirt that stands off the faces and fades outward. */
function spillMaterial() {
  const uniforms = { tint: { value: new Color(TONE.light) }, level: { value: 0 } };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: 'attribute float out_; varying float vOut; void main() { vOut = out_; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level; varying float vOut;
      void main() {
        float a = pow(1.0 - vOut, 2.4) * level;
        gl_FragColor = vec4(tint * a, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  return { material, uniforms };
}

function skirt(y: number, reach: number): BufferGeometry {
  const pos: number[] = [],
    out: number[] = [],
    index: number[] = [];
  const w = halfWidth(y) - 0.012,
    d = halfWidth(y) * DEPTH - 0.012;
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const k = 1 / max(abs(cos(a)) / w, abs(sin(a)) / d);
    const x = cos(a) * k,
      z = sin(a) * k;
    pos.push(x, y, z, x + cos(a) * reach, y, z + sin(a) * reach);
    out.push(0, 1);
    if (i < n) index.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('out_', new Float32BufferAttribute(out, 1));
  g.setIndex(index);
  return g;
}

// ── Assembly ──────────────────────────────────────────────────────────────────────────────────

interface Slab {
  /** Turns with its course. */
  course: number;
  /** The hinge or centre the slab moves about. */
  pivot: Group;
  /** -1 left, 1 right, 0 whole. */
  side: number;
}

export function keystone(): Candidate {
  const root = new Group();
  const body = new Group();
  body.position.y = HEART;
  root.add(body);

  const lamp: Lamp = { uHeart: { value: new Vector3() }, uTint: { value: new Color(TONE.light) }, uLevel: { value: 1 }, uLip: { value: 0 } };
  const relief = boardRelief();
  const castMap = concreteTexture('floor', 411);
  const stoneMap = concreteTexture('stone', 187);
  castMap.repeat.set(0.4, 0.4);
  stoneMap.repeat.set(1, 1);
  castMap.colorSpace = stoneMap.colorSpace = SRGBColorSpace;
  const concrete = lit(new MeshStandardMaterial({ color: TONE.concrete, map: castMap, bumpMap: relief, bumpScale: 1.5, roughness: 0.86 }), lamp, 1.3);
  const travertine = lit(new MeshStandardMaterial({ color: TONE.travertine, map: stoneMap, bumpMap: stoneMap, bumpScale: 0.9, roughness: 0.56 }), lamp, 1.1);
  const brass = lit(finish(TONE.brass, 0.38, 0.76), lamp, 1.7);
  const gilt = lit(finish(TONE.gilt, 0.27, 0.66), lamp, 1.5);
  const dark = lit(finish(TONE.bronze, 0.42, 0.55), lamp, 1.6);
  /** The one brass line down the front. On approval it lights from foot to crown. */
  const line = lit(finish(TONE.gilt, 0.27, 0.66), lamp, 1.5);
  const seam = seamMaterial();
  const spill = spillMaterial();

  /** Collect parts by finish, then merge each finish into one mesh on its group. */
  const kits = new Map<Group, Map<Material, BufferGeometry[]>>();
  const fit = (g: Group, m: Material, ...parts: BufferGeometry[]) => {
    let kit = kits.get(g);
    if (!kit) kits.set(g, (kit = new Map()));
    kit.set(m, [...(kit.get(m) ?? []), ...parts]);
  };

  // Each course turns as one about the vertical axis. Its leaves hang from hinges at the back.
  const courses = COURSES.map(() => {
    const g = new Group();
    body.add(g);
    return g;
  });
  const slabs: Slab[] = [];
  const add = (course: number, side: number, hinge?: [number, number, number]) => {
    const pivot = new Group();
    if (hinge) {
      pivot.position.set(...hinge);
      const inner = new Group();
      inner.position.set(-hinge[0], -hinge[1], -hinge[2]);
      pivot.add(inner);
      courses[course].add(pivot);
      slabs.push({ course, pivot, side });
      return inner;
    }
    courses[course].add(pivot);
    slabs.push({ course, pivot, side });
    return pivot;
  };

  const stone = (g: BufferGeometry, k: number) => mapped(g, 1 / 0.62, k * 0.173, k * 0.091);
  const cast = (g: BufferGeometry, k: number) => mapped(g, 1 / 0.2, k * 0.067, 0);

  /** A tie hole: a turned brass-lipped cone sunk in the concrete, facing along +Z. */
  const tie = (r: number) =>
    plain(
      new LatheGeometry(
        [
          [0.0001, 0.0005],
          [r * 0.46, 0.0005],
          [r * 0.56, 0.0008],
          [r * 0.82, 0.0021],
          [r, 0.0018],
          [r * 1.06, 0],
          [r * 1.06, -0.003],
        ]
          .reverse()
          .map(([x, y]) => new Vector2(x, y)),
        22,
      ).rotateX(PI / 2),
    );
  const tieFront = (x: number, y: number, side = 1) => {
    // Sit square on the sloping face.
    const slope = SLOPE * DEPTH;
    const g = tie(0.0082);
    g.rotateX(slope);
    if (side < 0) g.rotateY(PI);
    return g.translate(x, y, side * (halfWidth(y) * DEPTH + 0.0004));
  };
  const tieSide = (z: number, y: number, side: number) => {
    const slope = SLOPE;
    const g = tie(0.0082);
    g.rotateX(slope).rotateY((side * PI) / 2);
    return g.translate(side * (halfWidth(y) + 0.0004), y, z);
  };

  // ── Foot: travertine on a brass shoe, stepping in to a point ──
  {
    const [y0, y1] = COURSES[0];
    const g = add(0, 0);
    fit(g, travertine, stone(prism(box(-1, -1, 1, 1), y0 + 0.02, y1 - 0.012), 1));
    fit(g, travertine, stone(prism(box(-0.86, -0.82, 0.86, 0.82), y1 - 0.016, y1 - 0.004, { bevel: 0.0015 }), 2));
    fit(g, brass, plain(prism(box(-1.02, -1.025, 1.02, 1.025), y0 + 0.012, y0 + 0.0225, { bevel: 0.0014 })));
    fit(g, brass, plain(prism(box(-0.9, -0.88, 0.9, 0.88), y0, y0 + 0.014, { bevel: 0.0028 })));
    fit(g, dark, plain(prism(box(-0.7, -0.64, 0.7, 0.64), y1 - 0.005, y1 - 0.0005, { bevel: 0.0012 })));
    fit(g, gilt, plain(prism(box(-0.74, -0.68, 0.74, 0.68), y1 - 0.0045, y1 - 0.0022, { bevel: 0.0008, hole: box(-0.7, -0.63, 0.7, 0.63) })));
    fit(g, travertine, stone(prism(box(-RIB, 0.9, RIB, 1.06), y0 + 0.022, y1 - 0.006, { bevel: 0.003 }), 5));
    fit(g, line, plain(prism(box(-0.022, 1.02, 0.022, 1.072), y0 + 0.024, y1 - 0.009, { bevel: 0.0006 })));
    fit(g, gilt, plain(prism(box(-0.02, -1.012, 0.02, -0.98), y0 + 0.024, y1 - 0.013, { bevel: 0.0006 })));
  }

  // ── Lower and upper courses: two leaves each, L-shaped in plan, wrapped round the core ──
  const leaf = (s: number): P2[] => {
    // An L in plan, open at the front for the rib, with a stepped inner face.
    const p: P2[] = [
      [RIB + 0.034, 1],
      [1, 1],
      [1, -1],
      [0.018, -1],
      [0.018, -0.66],
      [0.3, -0.66],
      [0.3, -0.48],
      [0.44, -0.48],
      [0.44, 0.5],
      [RIB + 0.034, 0.5],
    ];
    return s > 0 ? p : p.map(([x, z]): P2 => [-x, z]).reverse();
  };
  const cover = (s: number, x0: number, z0: number, x1: number, z1: number) => (s > 0 ? box(x0, z0, x1, z1) : box(-x1, z0, -x0, z1));
  for (const c of [1, 2]) {
    const [y0, y1] = COURSES[c];
    for (const s of [-1, 1]) {
      const hinge: [number, number, number] = [s * halfWidth(y1) * 0.62, (y0 + y1) / 2, -halfWidth(y1) * DEPTH * 0.96];
      const g = add(c, s, hinge);
      const upper = c === 2;
      const k = c * 2 + s;
      fit(g, concrete, cast(prism(leaf(s), y0 + 0.004, y1 - 0.004), k));
      // Brass reveal between concrete and rib.
      fit(g, brass, plain(prism(cover(s, RIB + 0.008, 0.52, RIB + 0.036, 1.004), y0 + 0.005, y1 - 0.005, { bevel: 0.001 })));
      for (let i = 0; i < 4; i++) fit(g, gilt, plain(prism(cover(s, RIB - 0.004, 0.56 + i * 0.1, RIB + 0.012, 0.6 + i * 0.1), y0 + 0.012, y1 - 0.012, { bevel: 0.0008 })));
      if (!upper) {
        // Here the rib is cut in two and each half opens with its leaf.
        fit(g, travertine, stone(prism(cover(s, 0.016, 0.76, RIB, 1.06), y0 + 0.002, y1 - 0.002, { bevel: 0.003 }), 5));
        fit(g, gilt, plain(prism(cover(s, 0.016, 0.74, RIB - 0.02, 0.765), y0 + 0.008, y1 - 0.008, { bevel: 0.001 })));
      }
      // Stepped tongues top and bottom: the joint is never a plain face.
      for (const [ya, yb] of [
        [y0, y0 + 0.006],
        [y1 - 0.006, y1],
      ]) {
        fit(g, dark, plain(prism(cover(s, 0.5, -0.86, 0.9, 0.86), ya, yb, { bevel: 0.001 })));
        fit(g, gilt, plain(prism(cover(s, 0.47, -0.88, 0.5, 0.88), ya, yb, { bevel: 0.0006 })));
      }
      // Brass lining on the inner step, with three fine fins to catch the core light.
      fit(g, brass, plain(prism(cover(s, 0.425, -0.46, 0.445, 0.42), y0 + 0.007, y1 - 0.007, { bevel: 0.001 })));
      for (let i = 0; i < 5; i++) {
        const z = -0.36 + i * 0.17;
        fit(g, gilt, plain(prism(cover(s, 0.365, z, 0.43, z + 0.035), y0 + 0.01, y1 - 0.01, { bevel: 0.0008 })));
      }
      // Meeting edges are shod in brass, front and back.
      if (!upper) fit(g, line, plain(prism(cover(s, 0.006, 1.02, 0.024, 1.072), y0 + 0.004, y1 - 0.004, { bevel: 0.0006 })));
      fit(g, brass, plain(prism(cover(s, 0.018, -1.012, 0.045, -0.955), y0 + 0.0035, y1 - 0.0035, { bevel: 0.0008 })));
      // Bronze register on the back. The fluting parts with the leaves.
      fit(g, dark, plain(prism(cover(s, 0.046, -1.025, 0.33, -0.97), y0 + 0.008, y1 - 0.008, { bevel: 0.002 })));
      for (let i = 0; i < 3; i++) {
        const x = 0.089 + i * 0.09;
        const inset = 0.013 + i * 0.012;
        fit(g, gilt, plain(prism(cover(s, x, -1.046, x + 0.023, -1.019), y0 + inset, y1 - inset, { bevel: 0.0009 })));
      }
      fit(g, brass, plain(prism(cover(s, 0.33, -1.034, 0.368, -0.982), y0 + 0.005, y1 - 0.005, { bevel: 0.0012 })));
      // Corner guards.
      if (upper) for (const z of [-1, 1]) fit(g, brass, plain(prism(cover(s, 0.94, z > 0 ? 0.94 : -1.012, 1.012, z > 0 ? 1.012 : -0.94), y0 + 0.003, y0 + 0.03, { bevel: 0.0012 })));
      // Tie holes on the formwork module.
      const ym = (y0 + y1) / 2;
      const rows = upper ? [ym - 0.045, ym + 0.045] : [ym];
      for (const y of rows) {
        const w = halfWidth(y);
        fit(g, brass, tieFront(s * w * 0.7, y, 1), tieFront(s * w * 0.55, y, -1));
        fit(g, brass, tieSide(w * DEPTH * 0.5, y, s), tieSide(-w * DEPTH * 0.5, y, s));
      }
    }
  }

  // ── The drawer: a small keystone in the front of the large one ──
  const drawer = new Group();
  courses[2].add(drawer);
  slabs.push({ course: 2, pivot: drawer, side: 0 });
  // Its face is hinged along the bottom edge, so it can also fall open like a drawbridge.
  const hingeY = COURSES[2][0] + 0.004,
    hingeZ = halfWidth(COURSES[2][0]) * DEPTH * 0.98;
  const face = new Group();
  face.position.set(0, hingeY, hingeZ);
  const faceParts = new Group();
  faceParts.position.set(0, -hingeY, -hingeZ);
  face.add(faceParts);
  drawer.add(face);
  const edgeLight = finish(TONE.graphite, 0.4, 0, TONE.amber, 0);
  {
    const y0 = COURSES[2][0] + 0.002,
      y1 = COURSES[2][1] - 0.002;
    fit(faceParts, travertine, stone(prism(box(-RIB, 0.85, RIB, 1.06), y0, y1, { bevel: 0.0035 }), 5));
    fit(faceParts, line, plain(prism(box(-0.022, 1.02, 0.022, 1.072), y0 + 0.004, y1 - 0.004, { bevel: 0.0006 })));
    fit(faceParts, edgeLight, plain(prism(box(-RIB - 0.014, 0.815, RIB + 0.014, 0.86), y0 + 0.001, y1 - 0.001, { bevel: 0.0008 })));
    fit(faceParts, brass, plain(prism(box(-RIB + 0.01, 0.8, RIB - 0.01, 0.822), y0 + 0.004, y1 - 0.004, { bevel: 0.0008 })));
    for (let i = -2; i <= 2; i++) fit(faceParts, gilt, plain(prism(box(i * 0.115 - 0.018, 0.775, i * 0.115 + 0.018, 0.802), y0 + 0.012, y1 - 0.012, { bevel: 0.0008 })));
    // Tray: a floor, two rails and a back, open to the sky.
    fit(drawer, brass, plain(prism(box(-0.3, 0.02, 0.3, 0.8), y0 + 0.008, y0 + 0.018, { bevel: 0.0012 })));
    for (const s of [-1, 1]) {
      fit(drawer, brass, plain(prism(box(min(s * 0.3, s * 0.27), 0.02, max(s * 0.3, s * 0.27), 0.8), y0 + 0.016, y0 + 0.07, { bevel: 0.0012 })));
      fit(drawer, gilt, plain(prism(box(min(s * 0.305, s * 0.262), 0.02, max(s * 0.305, s * 0.262), 0.8), y0 + 0.068, y0 + 0.0725, { bevel: 0.001 })));
    }
    fit(drawer, dark, plain(prism(box(-0.262, 0.05, 0.262, 0.79), y0 + 0.0175, y0 + 0.0205, { bevel: 0.0008 })));
  }

  // Two guides telescoping out of the housing keep the open tray connected.
  const runners = new Group();
  courses[2].add(runners);
  for (const s of [-1, 1]) {
    fit(runners, brass, plain(prism(cover(s, 0.19, 0, 0.25, 1), -0.009, 0.009, { bevel: 0.001, wedge: false })));
  }

  // ── Crown: the abacus. Concrete under a travertine cap that steps out like a cornice ──
  {
    const [y0, y1] = COURSES[3];
    const g = add(3, 0);
    fit(g, dark, plain(prism(box(-0.7, -0.64, 0.7, 0.64), y0 + 0.0005, y0 + 0.005, { bevel: 0.0012 })));
    fit(g, gilt, plain(prism(box(-0.74, -0.68, 0.74, 0.68), y0 + 0.0022, y0 + 0.0045, { bevel: 0.0008, hole: box(-0.7, -0.63, 0.7, 0.63) })));
    fit(g, concrete, cast(prism(box(-1, -1, 1, 1), y0 + 0.004, y0 + 0.03), 6));
    fit(g, brass, plain(prism(box(-1.03, -1.04, 1.03, 1.04), y0 + 0.028, y0 + 0.0335, { bevel: 0.0012 })));
    fit(g, travertine, stone(prism(box(-1.035, -1.045, 1.035, 1.045), y0 + 0.032, y0 + 0.047, { bevel: 0.0022 }), 7));
    fit(g, travertine, stone(prism(box(-1.085, -1.11, 1.085, 1.11), y0 + 0.046, y1 - 0.014, { bevel: 0.0035 }), 8));
    fit(g, travertine, stone(prism(box(-0.97, -0.96, 0.97, 0.96), y1 - 0.015, y1, { bevel: 0.003 }), 9));
    fit(g, brass, plain(prism(box(-0.84, -0.8, 0.84, 0.8), y1 - 0.003, y1 + 0.0012, { bevel: 0.0008, hole: box(-0.8, -0.75, 0.8, 0.75) })));
    fit(g, travertine, stone(prism(box(-RIB, 0.9, RIB, 1.14), y0 + 0.002, y1 - 0.008, { bevel: 0.003 }), 5));
    fit(g, line, plain(prism(box(-0.022, 1.06, 0.022, 1.152), y0 + 0.005, y1 - 0.011, { bevel: 0.0006 })));
  }

  // ── The core: a turned brass spindle in a cage of rods around a column of light ──
  const core = new Group();
  body.add(core);
  const lampMaterial = new ShaderMaterial({
    uniforms: { tint: { value: new Color(TONE.lightHot) }, level: { value: 1 } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level; varying vec3 vN; varying vec3 vV;
      void main() {
        float face = abs(dot(normalize(vN), normalize(vV)));
        gl_FragColor = vec4(tint * level * (0.55 + 0.75 * face), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const rod = new Mesh(new CylinderGeometry(0.0165, 0.0135, 0.352, 28), lampMaterial);
  core.add(rod);
  const turned = (rows: number[][], n = 48) =>
    plain(
      new LatheGeometry(
        rows.map(([x, y]) => new Vector2(x, y)),
        n,
      ),
    );
  const disc = (y: number, r: number, t: number) => turned([[0.018, y - t], [r - 0.0012, y - t], [r, y - t + 0.0012], [r, y + t - 0.0012], [r - 0.0012, y + t], [0.018, y + t]]);
  for (const [y, r] of [
    [-0.171, 0.036],
    [-0.033, 0.047],
    [-0.02, 0.041],
    [0.167, 0.054],
    [0.153, 0.047],
  ]) fit(core, gilt, disc(y, r, 0.0028));
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * TAU;
    const bar = (y0: number, y1: number, r: number) =>
      plain(new CylinderGeometry(0.0021, 0.0021, y1 - y0, 8).translate(cos(a) * r, (y0 + y1) / 2, sin(a) * r));
    fit(core, brass, bar(-0.171, -0.032, 0.0325), bar(-0.02, 0.166, 0.0385));
  }

  // The decision, offered on the tray: one cut gem of amber light.
  const token = new Mesh(new OctahedronGeometry(0.026, 0).scale(0.82, 1.25, 0.82), finish(TONE.graphite, 0.2, 0.1, TONE.amber, 1.4));
  const tokenGlow = glow(TONE.amber, 0.34, 0);
  const offering = new Group();
  const bezel = new Mesh(new OctahedronGeometry(0.031).scale(0.88, 1.29, 0.82), dark);
  token.scale.set(0.94, 0.94, 1.46);
  offering.add(bezel, token, tokenGlow);
  drawer.add(offering);

  // The central seam closes into a broad brass clasp across the rib.
  // Its two shoulders sit proud of the stone, catching the light in profile.
  const seal = new Group();
  body.add(seal);
  fit(seal, brass, plain(prism(box(-1.095, -1.12, 1.095, 1.16), -0.027, 0.027, { bevel: 0.003 })));
  fit(seal, line, plain(prism(box(-1.105, -1.13, 1.105, 1.17), -0.011, 0.011, { bevel: 0.002 })));
  fit(seal, dark, plain(prism(box(-0.35, 1.13, 0.35, 1.23), -0.053, 0.053, { bevel: 0.003 })));
  fit(seal, line, plain(new OctahedronGeometry(0.036).scale(1, 1.16, 0.34).translate(0, 0, 0.142)));

  for (const [g, kit] of kits)
    for (const [m, parts] of kit) {
      const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
      if (!merged) throw new Error('Keystone: parts do not merge');
      g.add(new Mesh(merged, m));
    }

  // Seams: each strip rides on the lower face of the course above it.
  const strips = JOINTS.map((y, j) => {
    const g = new Group();
    g.add(new Mesh(band(y, 0.009, 0.005, j).translate(0, -y, 0), seam.material));
    g.add(new Mesh(skirt(y, 0.024).translate(0, -y, 0), spill.material));
    body.add(g);
    return g;
  });

  // The snap of approval throws one square ring outward.
  const shock = spillMaterial();
  const shockRing = new Mesh(skirt(0, 0.05).translate(0, 0.068, 0), shock.material);
  shock.uniforms.tint.value.set(TONE.mint);
  body.add(shockRing);

  const halo = glow(TONE.light, 0.7, 0);
  body.add(halo);
  const heartGlow = glow(TONE.light, 0.3, 0);
  body.add(heartGlow);

  // ── Motion ──
  // Each course has its own spring, so a command arrives at the top first and runs down.
  const stiff = [120, 150, 180, 210];
  const lift = COURSES.map((_, i) => new Spring(0, stiff[i], 15));
  const spin = COURSES.map((_, i) => new Spring(0, 260 - i * 20, 19));
  const slideX = COURSES.map((_, i) => new Spring(0, 70 + i * 22, 12));
  const slideZ = COURSES.map((_, i) => new Spring(0, 70 + i * 22, 12));
  const open = [new Spring(0, 95, 13), new Spring(0, 125, 13)];
  const pull = new Spring(0, 210, 22);
  const tip = new Spring(0, 186, 21);
  const crownTip = new Spring(0, 95, 13);
  const footTip = new Spring(0, 85, 13);
  const sink = new Follow(0, 0.2);
  const yaw = new Follow(0, 0.13);
  const pitch = new Follow(0, 0.13);
  const leanX = new Spring(0, 60, 11);
  const leanZ = new Spring(0, 60, 11);
  const clap = new Spring(0, 420, 16);
  let last: Mood = 'idle';
  let since = 9;
  /** The clock of the lock while it thinks, in steps. */
  let combination = 0;
  const base = [0, 0, 0, 0];

  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber),
    tint = new Color();
  const world = new Vector3();
  /** Whole steps, each taken quickly and then held. */
  const ratchet = (t: number) => {
    const n = floor(t);
    return n + smooth(0, 0.34, t - n);
  };
  // For each course: which way it turns, when in the beat it moves, and how many eighths off true it
  // starts. Moves are quarter turns, so neighbours always hold 45 degrees apart: never square, never lost.
  const DIAL = [
    [1, 0.0, 0],
    [-1, 0.5, 1],
    [1, 0.25, 0],
    [-1, 0.75, 1],
  ];
  // Where each slab flies in from: direction, turn.
  const flights = slabs.map((slab, i) => {
    const a = i * 2.4 + 0.6;
    const up = slab.course === 0 ? -0.24 : slab.course === 3 ? 0.27 : (slab.course - 1.5) * 0.12;
    const out = slab.course === 0 || slab.course === 3 ? 0.05 : 0.24;
    return {
      x: slab.side ? slab.side * out : cos(a) * 0.05,
      y: up,
      z: slab.side ? -0.05 : i === 5 ? 0.3 : sin(a) * 0.05,
      rx: 0.9 * sin(a),
      ry: slab.side ? slab.side * 0.8 : 1.4,
      rz: 0.7 * cos(a * 1.7),
      start: [0.34, 0.16, 0.28, 0.02, 0.1, 0.5, 0.4][i % 7],
    };
  });

  return {
    root,
    update(frame) {
      const { weight: w, look, travel, reduced, night, presence } = frame;
      const dt = reduced ? 0 : frame.dt;
      const vx = reduced ? 0 : Math.tanh(travel.x), vz = reduced ? 0 : Math.tanh(travel.z);
      const time = reduced ? 0.8 : frame.time;
      if (frame.mood !== last) {
        if (frame.mood === 'thinking') combination = 0;
        last = frame.mood;
        since = 0;
      } else since += dt;
      if (!dt) since = 9;
      const elapsed = frame.mood === 'needs-you' || frame.mood === 'approved' ? since : 9;
      const need = w['needs-you'];
      const gather = smooth(0, 0.105, elapsed) * (1 - smooth(0.105, 0.24, elapsed));
      const followThrough = smooth(0.14, 0.32, elapsed) * (1 - smooth(0.32, 0.63, elapsed));
      const reach = need * (1 - gather + 0.21 * followThrough) * smooth(0.72, 1, presence);
      const beat = reduced ? 0 : frame.beat;
      const voice = reduced ? 0.55 * w.speaking : frame.voice;
      const awake = 1 - w.unbound;
      const breath = reduced ? 0.5 : 0.5 + 0.5 * sin(time * 1.25);

      // ── The lock ──
      combination += dt * 1.15 * smooth(0.3, 0.9, w.thinking);
      const dial = reduced ? 0.5 : combination;

      // ── Approval: everything closes with a snap, and the shock runs up through the stone ──
      const snapAt = 0.2;
      const shut = w.approved * smooth(snapAt - 0.05, snapAt, elapsed);
      const stamp = shut * (smooth(0.22, 0.43, elapsed) + 0.2 * followThrough) * smooth(0.84, 1, presence);
      seal.visible = stamp > 0.001;
      seal.position.y = JOINTS[1];
      seal.scale.set(1 + 0.025 * followThrough, stamp, 1);
      const flinch = clap.to(w.approved > 0.2 && elapsed > snapAt && elapsed < snapAt + 0.07 ? 1 : 0, dt);

      // ── Courses ──
      const idleGap = 0.006 + 0.009 * breath;
      const talk = w.speaking;
      for (let i = 0; i < 4; i++) {
        // Gaps are counted from the course below the drawer, so the middle of the stone holds still.
        const rank = i - 1.5;
        const wave = 0.5 + 0.5 * sin(time * 11 - i * 1.5);
        const gap =
          idleGap * (1 - talk) * awake * (1 - w.approved) +
          0.021 * w.thinking +
          talk * (0.034 + voice * (0.043 + 0.026 * wave)) +
          w.listening * (i === 3 ? 0.03 : i === 0 ? 0.026 : 0.012) +
          w['needs-you'] * (i === 3 ? 0.022 : 0.004) +
          w.approved * ((1 - shut) * 0.068 - shut * 0.004) -
          w.unbound * 0.0055;
        const target = rank * gap + (i === 3 ? beat * 0.022 * (w.listening + w['needs-you']) : 0);
        const y = lift[i].to(target, dt);
        const turn = w.thinking > 0.004 ? DIAL[i][0] * (2 * ratchet(dial * 0.5 + DIAL[i][1]) + DIAL[i][2]) * (PI / 4) : 0;
        // Leaving the lock, each course takes the short way home.
        if (w.thinking > 0.5) base[i] = turn;
        const home = Math.round(base[i] / TAU) * TAU;
        // Rebase accumulated turns on release so a second thought never
        // spins backwards through the entire previous combination.
        if (w.thinking <= 0.5 && home !== 0) {
          spin[i].value -= home;
          base[i] = 0;
        }
        const aimAt = w.thinking > 0.5 ? turn : 0;
        const s = spin[i].to(aimAt, dt);
        const c = courses[i];
        const slip = w.thinking * (i % 2 ? 0.037 : -0.037);
        c.position.set(slip + slideX[i].to(-vx * 0.035 * (3 - i) * 0.5, dt), y, slideZ[i].to(-vz * 0.035 * (3 - i) * 0.5, dt));
        c.rotation.y = s + talk * voice * 0.05 * (i % 2 ? 1 : -1);
      }

      // ── Leaves, drawer, crown and foot ──
      const bias = clamp(look.yaw * 0.42, -0.35, 0.35);
      const lower = open[0].to(w.listening * 0.86 + beat * w.listening * 0.2, dt);
      const upper = open[1].to(w.listening * 1.02 + beat * w.listening * 0.25, dt);
      const ajar = talk * (0.081 + voice * 0.118) + (0.018 + 0.021 * breath) * w.idle * (1 - w.approved) + w.approved * (1 - shut) * 0.16;
      const nudge = reduced ? 0 : smooth(0.72, 0.8, (time * 0.42) % 1) * (1 - smooth(0.8, 1, (time * 0.42) % 1));
      const presented = tip.to(reach * (1.14 + 0.055 * nudge), dt);
      const offered = pull.to(reach * (0.202 + 0.016 * nudge), dt);
      const crown = crownTip.to(-w.listening * 0.42, dt);
      const foot = footTip.to(w.listening * 0.34, dt);
      const p = presence >= 0.999 ? 1 : presence;
      for (let i = 0; i < slabs.length; i++) {
        const slab = slabs[i];
        const f = flights[i];
        const k = p === 1 ? 1 : smooth(f.start, f.start + 0.46, p);
        const away = (1 - k) * (1 - k * 0.4);
        const g = slab.pivot;
        const isDrawer = g === drawer;
        const swing = slab.side ? (slab.course === 1 ? lower : upper) * (1 - slab.side * bias) + ajar : 0;
        g.rotation.set(
          f.rx * away + (isDrawer ? -offered * 0.35 : slab.side ? (slab.course === 2 ? -0.16 : 0.2) * (slab.course === 1 ? lower : upper) : slab.course === 3 ? crown : foot),
          f.ry * away + slab.side * swing,
          f.rz * away,
        );
        if (slab.side) {
          const y0 = COURSES[slab.course];
          const hw = halfWidth(y0[1]);
          g.position.set(slab.side * hw * 0.62 + f.x * away + slab.side * upper * 0.018, (y0[0] + y0[1]) / 2 + f.y * away, -hw * DEPTH * 0.96 + f.z * away + upper * 0.02);
        } else {
          g.position.set(f.x * away, f.y * away, f.z * away);
          if (isDrawer) {
            g.position.z += offered;
            g.position.y += offered * 0.12;
          } else if (slab.course === 3) g.position.z -= upper * 0.045;
          else g.position.z -= lower * 0.02;
        }
        g.scale.setScalar(max(0.0001, smooth(f.start - 0.02, f.start + 0.24, p === 1 ? 2 : p)));
      }
      runners.visible = offered > 0.004 && p > 0.93;
      runners.position.set(0, -0.006, 0.055);
      runners.rotation.x = -0.12;
      runners.scale.z = max(0.01, (offered - 0.022) / (0.15 * DEPTH));
      face.rotation.x = upper * 1.32 + presented * 0.98;
      core.scale.setScalar(max(0.0001, smooth(0, 0.3, p === 1 ? 2 : p)));

      // Strips stay midway in their joints and turn with the course above.
      const built = smooth(0.78, 1, p);
      for (let j = 0; j < 3; j++) {
        const g = strips[j];
        const above = courses[j + 1];
        g.position.copy(above.position);
        g.position.y += JOINTS[j];
        g.position.y -= 0.5 * (above.position.y - courses[j].position.y);
        g.scale.y = max(0.001, (1 + w.idle * (0.48 + 0.5 * breath)) * (1 - smooth(0.1, 0.5, w.listening)));
        g.rotation.y = above.rotation.y;
        g.visible = built > 0.02 && w.listening < 0.5 && awake > 0.025;
      }

      // ── The whole stone ──
      const bob = reduced ? 0 : 0.012 * sin(time * 0.9) * awake;
      const down = sink.to(w.unbound, dt);
      const recoil = smooth(0, 0.15, elapsed) * (1 - smooth(0.17, 0.24, elapsed));
      body.position.y = HEART + bob - down * 0.296 + 0.02 * w.speaking + shut * 0.086 - flinch * 0.052 + w.approved * 0.03 * recoil;
      const idleTurn = reduced ? 0 : 0.209 * sin(time * 0.32) * w.idle;
      body.rotation.order = 'YXZ';
      body.rotation.y = yaw.to(look.yaw * awake + idleTurn + (0.502 - 0.38 * look.yaw) * reach, dt) + down * 0.22;
      body.rotation.x =
        pitch.to(look.pitch * awake, dt) +
        leanX.to(clamp(vz * 0.22, -0.45, 0.45), dt) +
        need * 0.14 - 0.24 * need * gather +
        w.listening * -0.04 +
        beat * w['needs-you'] * 0.12 +
        down * 0.05;
      body.rotation.z = leanZ.to(clamp(-vx * 0.22, -0.45, 0.45), dt) + down * 0.2;
      const squeeze = flinch * 0.074 + shut * 0.084;
      body.scale.set(1 + squeeze * 0.6, 1 - squeeze, 1 + squeeze * 0.6);

      // ── Light ──
      tint.copy(gold).lerp(amber, need * 0.85).lerp(mint, shut * 0.85);
      const tick = w.thinking * (1 - smooth(0, 0.3, (dial * 2) % 1));
      const energy =
        awake *
        (0.72 + w.idle * (0.31 + 0.37 * breath) +
          0.22 * breath +
          voice * 1.5 +
          w.listening * 0.75 +
          need * (-0.2 + 0.25 * nudge) +
          tick * 0.5 +
          w.approved * 0.35 * exp(-max(0, since - snapAt) * 2.2) * 3 * (since > snapAt ? 1 : 0));
      const shown = smooth(0, 0.35, p);
      const strip = seam.uniforms;
      strip.tint.value.copy(tint);
      for (let j = 0; j < 3; j++) {
        const centre = j === 1 ? w.idle * 0.76 * breath : 0;
        const chase = j === floor(dial * 2) % 3 ? 1.4 * tick : 0;
        strip.level.value[j] = (0.1 * awake + centre + energy * (1.05 + 0.5 * voice + chase)) * built + 0.012;
      }
      line.emissive.copy(gold).lerp(mint, shut);
      line.emissiveIntensity = 1.45 * shut + w.idle * (0.23 + 0.61 * breath);
      strip.side.value = clamp(0.4 * w.listening);
      strip.all.value = shut;
      strip.head.value = max(0, since - snapAt) * 1.5;
      strip.sweep.value = shut * (1 - smooth(0.72, 1.26, elapsed));
      spill.uniforms.tint.value.copy(tint);
      spill.uniforms.level.value = energy * built * (0.1 + 0.3 * night) * (0.5 + voice * 1.2 + 0.5 * need + 0.5 * shut);
      lamp.uTint.value.copy(tint);
      lamp.uLip.value = energy * built * (0.33 + 1.15 * night) * (1 - w.listening * 0.6) * (1 - w.approved * 0.45);
      lamp.uLevel.value = energy * shown * (1.15 + 1.5 * night + 0.35 * w.listening);
      lampMaterial.uniforms.tint.value.copy(tint);
      lampMaterial.uniforms.level.value = (0.05 + 1.7 * energy) * shown;
      const blast = clamp((elapsed - snapAt) / 0.7);
      shockRing.visible = frame.mood === 'approved' && w.approved > 0.2 && blast > 0 && blast < 1;
      shockRing.scale.set(1 + 0.95 * (1 - (1 - blast) ** 3), 1, 1 + 0.95 * (1 - (1 - blast) ** 3));
      shock.uniforms.level.value = 1.7 * (1 - blast) ** 1.6;
      const opened = clamp(w.listening + talk * (0.35 + voice) + need * 0.3 + (1 - built) * shown);
      heartGlow.material.color.copy(tint);
      heartGlow.material.opacity = opened * (0.3 + 0.3 * night) * awake;
      heartGlow.scale.setScalar(0.3 + 0.18 * w.listening + 0.12 * voice);
      heartGlow.position.z = 0.04;
      halo.material.color.copy(tint);
      halo.material.opacity = energy * (0.035 + 0.12 * night) * shown;
      halo.scale.setScalar(0.85 + 0.25 * voice);

      // The offered decision rises off the tray once the drawer is out.
      const ready = smooth(0.09, 0.16, offered);
      offering.visible = ready > 0.01;
      offering.position.set(0, -0.02 + 0.136 * ready + (reduced ? 0 : 0.006 * sin(time * 2.4)), halfWidth(0.05) * DEPTH * (0.6 + 0.83 * ready));
      offering.scale.setScalar(max(0.0001, ready * (1.62 + 0.15 * nudge)));
      offering.rotation.y = -0.6 + 0.27 * sin(time * 2.1);
      edgeLight.emissiveIntensity = need * (1.15 + 0.6 * nudge);
      edgeLight.emissive.copy(amber);
      (token.material as MeshStandardMaterial).emissiveIntensity = 1.54 + 0.5 * nudge;
      tokenGlow.material.opacity = ready * (0.225 + 0.23 * night + 0.12 * nudge);

      root.visible = presence > 0.002;
      body.updateMatrixWorld(true);
      lamp.uHeart.value.copy(world.set(0, 0.02, 0.02).applyMatrix4(body.matrixWorld));
    },
  };
}
