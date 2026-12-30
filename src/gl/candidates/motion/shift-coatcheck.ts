import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry,
  DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, LatheGeometry, MathUtils, Matrix4,
  Mesh, MeshDepthMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, RGBADepthPacking, ShaderMaterial,
  SphereGeometry, TorusGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, Spring, TONE, type Candidate, type Mood } from '../kit';
import { cut } from './form';
import { ink, light } from './instrument';

/**
 * Coatcheck: one bentwood ribbon, a porcelain crescent and somebody's wet coat.
 *
 * The plan is drawn in the plane of the C, opening towards +X, then swivelled on its foot so the
 * cedar hollow turns to the guest. Everything above the waist bows as one: the ribbon bends in its
 * vertex shader and `upper` carries the hinge, disk and coat by the same two angles.
 */

const { sin, cos, PI, max, min, exp } = Math;
const { smoothstep, lerp, clamp } = MathUtils;
const TAU = PI * 2;

// ---------------------------------------------------------------- geometry

/** A sheet of cloth or veneer. Rows run down v; the face is dv × du. */
function sheet(nu: number, nv: number, at: (u: number, v: number, p: Vector3) => void,
  uvAt?: (u: number, v: number, p: Vector3) => [number, number], loose?: (u: number, v: number) => number[]) {
  const position: number[] = [], uv: number[] = [], index: number[] = [], slack: number[] = [];
  const p = new Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    at(u, v, p);
    position.push(p.x, p.y, p.z);
    uv.push(...(uvAt ? uvAt(u, v, p) : [u, v]));
    slack.push(...(loose ? loose(u, v) : [0, 0, 0, 0]));
    if (i === nu || j === nv) continue;
    const a = j * (nu + 1) + i, b = a + nu + 1;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('aLoose', new Float32BufferAttribute(slack, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Give a stock solid the coat's extra attribute so it can join the garment's buffers. */
function sewn(g: BufferGeometry, slack: number[] = [0, 0, 0, 0]) {
  const n = g.attributes.position.count;
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set(slack, i * 4);
  g.setAttribute('aLoose', new BufferAttribute(data, 4));
  return g;
}

/** A tapering limb along a curve, closed at both ends. */
function horn(curve: CatmullRomCurve3, radius: (u: number) => number, along = 44, around = 20) {
  const frames = curve.computeFrenetFrames(along);
  const c = new Vector3();
  return sheet(around, along, (u, v, p) => {
    const i = Math.round(v * along), a = -u * TAU;
    curve.getPoint(i / along, c);
    p.copy(c).addScaledVector(frames.normals[i], cos(a) * radius(v)).addScaledVector(frames.binormals[i], sin(a) * radius(v));
  });
}

// ---------------------------------------------------------------- the ribbon

const PLAN: [px: number, py: number, thick: number, half: number][] = [
  // The front edge of the cedar, traced from the drawing, with lacquer depth and half width.
  [412, 1322, .325, .196], [362, 1190, .245, .178], [380, 1070, .158, .118], [414, 950, .124, .092],
  [416, 850, .114, .088], [358, 748, .122, .104], [268, 655, .138, .132], [208, 562, .150, .152],
  [185, 478, .152, .160], [195, 396, .152, .160], [234, 322, .148, .152], [306, 246, .126, .134],
  [404, 182, .088, .108], [520, 143, .046, .076], [625, 127, .022, .047], [692, 129, .013, .026],
];
const plan = (px: number, py: number) => new Vector3((px - 490) / 750, (1355 - py) / 700, 0);
const spine = new CatmullRomCurve3(PLAN.map(([x, y]) => plan(x, y)), false, 'centripetal');
const WAIST = new Vector3(-.12, .70, 0);
const HINGE = new Vector3(-.394, 1.245, 0);
const TIP = plan(684, 129);
const ROWS = 170;

function ribbon() {
  const last = PLAN.length - 1;
  const edge = new Vector3(), along = new Vector3(), inward = new Vector3();
  const measure = (v: number, k: 2 | 3) => {
    const f = v * last, i = min(last - 1, Math.floor(f)), s = f - i;
    const [a, b, c, d] = [PLAN[max(0, i - 1)][k], PLAN[i][k], PLAN[i + 1][k], PLAN[min(last, i + 2)][k]];
    return b + .5 * s * (c - a + s * (2 * a - 5 * b + 4 * c - d + s * (3 * (b - c) + d - a)));
  };
  const frame = (v: number) => {
    spine.getPoint(v, edge);
    spine.getTangent(v, along);
    inward.set(along.y, -along.x, 0);
  };
  const place = (v: number, n: number, z: number, p: Vector3) => {
    frame(v);
    p.copy(edge).addScaledVector(inward, n);
    p.y = max(p.y, .034);
    p.z = z;
  };
  // A full, slightly squared belly so highlights run in long unbroken lines.
  const lacquer = sheet(40, ROWS, (u, v, p) => {
    const a = (.5 - u) * PI, D = measure(v, 3), T = measure(v, 2);
    place(v, -T * Math.pow(max(0, cos(a)), .82), D * Math.sign(sin(a)) * Math.pow(Math.abs(sin(a)), .9), p);
  });
  const lip = .009;
  const scoop = sheet(26, ROWS, (u, v, p) => {
    const k = 1 - 2 * u, D = max(.004, measure(v, 3) - lip), T = measure(v, 2);
    place(v, -.52 * T * (1 - k * k) * (.72 + .28 * (1 - k * k)), D * k, p);
  });
  const lips = [1, -1].map(side => sheet(3, ROWS, (u, v, p) => {
    const D = measure(v, 3), k = side > 0 ? u : 1 - u;
    place(v, .004 * sin(PI * u), side * (D - lip * k), p);
  }));
  const threads = [1, -1].map(side => {
    const points: Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const p = new Vector3();
      place(i / 64, .0025, side * measure(i / 64, 3), p);
      points.push(p);
    }
    return horn(new CatmullRomCurve3(points), () => .0021, ROWS, 5);
  });
  return { lacquer, cedar: mergeGeometries([scoop, ...lips]), thread: mergeGeometries(threads) };
}

// ---------------------------------------------------------------- the coat

const LENGTH = 1.08;
/** Coat yaw inside the figure: the open front faces the hinge and the guest. */
const FACING = -.24;
const SECTIONS: [t: number, y: number, w: number, d: number][] = [
  [0, 0, .072, .070], [.035, -.018, .105, .078], [.075, -.046, .150, .086], [.115, -.085, .181, .093],
  [.17, -.145, .188, .099], [.30, -.300, .176, .101], [.46, -.490, .150, .090], [.60, -.660, .180, .117],
  [.78, -.860, .222, .152], [1, -LENGTH, .262, .186],
];
const inCoat = (x: number, y: number, z: number) =>
  new Vector3(x * cos(FACING) - z * sin(FACING), y, x * sin(FACING) + z * cos(FACING));
const LEAN = inCoat(.132, 0, .01);
const drop = (y: number) => Math.pow(clamp(-y / LENGTH, 0, 1.1), 1.7);

function profile(t: number, k: 1 | 2 | 3) {
  const last = SECTIONS.length - 1;
  let i = 0;
  while (i < last - 1 && SECTIONS[i + 1][0] < t) i++;
  const a = SECTIONS[i], b = SECTIONS[i + 1];
  const h = b[0] - a[0], s = (t - a[0]) / h;
  const before = SECTIONS[max(0, i - 1)], after = SECTIONS[min(last, i + 2)];
  const m0 = (b[k] - before[k]) / (b[0] - before[0]) * h, m1 = (after[k] - a[k]) / (after[0] - a[0]) * h;
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a[k] + (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) * b[k] + (s3 - s2) * m1;
}
/** Where each front edge lies, as an angle from centre front. The left panel laps the right. */
const leftEdge = (t: number) => lerp(.98, -.40, smoothstep(t, .02, .37)) + .20 * smoothstep(t, .55, 1);
const rightEdge = (t: number) => TAU - lerp(1.34, -.02, smoothstep(t, .10, .42)) - .22 * smoothstep(t, .5, 1);

/** Heavy gabardine falls in broad rolls with narrow valleys between them. */
const fold = (a: number, t: number) => 1 - 1.75 * Math.pow(Math.abs(sin(3.5 * a + .9 + .8 * t + .35 * sin(2 * a))), 2.4);
/** Shade carried in the slack attribute wherever the cloth is not loose. */
const valley = (a: number, t: number) => .85 * smoothstep(t, .42, .85) * smoothstep(-fold(a, t), -.35, .75)
  + .30 * smoothstep(t, .36, .43) * (1 - smoothstep(t, .47, .56));

/** A point on the hanging cloth. Buttons, lapels, belt and rolling rain all share this surface. */
function skin(a: number, t: number, off: number, p: Vector3) {
  const y = profile(t, 1), w = profile(t, 2), d = profile(t, 3);
  const s = sin(a), c = cos(a);
  const heavy = Math.pow(smoothstep(t, .42, 1), 1.15);
  const pleat = fold(a, t);
  const gathers = smoothstep(t, .33, .46) * (1 - smoothstep(t, .48, .66));
  const slump = smoothstep(t, .10, .22) * (1 - smoothstep(t, .30, .48));
  const r = 1 + heavy * (.27 * pleat + .07 * sin(5 * a - 2.1 * t)) + .038 * gathers * sin(17 * a)
    + .035 * slump * sin(4 * a + 13 * t);
  const lap = .013 * (1 - smoothstep(a, -.1, .7)) * smoothstep(t, .1, .3);
  p.set(s * (w * r + off + lap), y, c * (d * r + off + lap));
  // Empty shoulders fall away from the hanging point, one lower than the other.
  const out = Math.abs(s) * smoothstep(t, .03, .13);
  p.y -= .030 * out + .016 * out * s - .026 * heavy * pleat;
  const down = drop(p.y);
  p.x += LEAN.x * down;
  p.z += LEAN.z * down;
  return p;
}

const clothUv = (a: number, p: Vector3): [number, number] => [a * .2, p.y];

function patch(a0: (t: number) => number, a1: (t: number) => number, t0: number, t1: number, off: number, nu = 22, nv = 20, puff = .004) {
  return sheet(nu, nv, (u, v, p) => {
    const t = lerp(t0, t1, v);
    // Turned edges sit down on the cloth below them.
    const hem = min(1, 5 * min(u, 1 - u, 1 - v));
    skin(lerp(a0(t), a1(t), u), t, off * (.62 + .38 * hem) + puff * sin(PI * u) * v, p);
  }, (u, v, p) => clothUv(lerp(a0(lerp(t0, t1, v)), a1(lerp(t0, t1, v)), u), p),
  (u, v) => [0, 0, 0, .8 * (1 - smoothstep(min(u, 1 - u, 1 - v), .0, .11))]);
}

function sleeve(path: Vector3[], widths: number[], swing: Vector3, phase: number) {
  const curve = new CatmullRomCurve3(path);
  const n = 46, frames = curve.computeFrenetFrames(n), c = new Vector3();
  const reach = (v: number) => {
    const f = v * (widths.length - 1), i = min(widths.length - 2, Math.floor(f));
    return lerp(widths[i], widths[i + 1], smoothstep(f - i, 0, 1));
  };
  const slack = (v: number) => [swing.x * v * v, swing.y * v * v, swing.z * v * v, phase + v * 1.1];
  const skinAt = (u: number, v: number, off: number, p: Vector3) => {
    const i = Math.round(v * n), a = -u * TAU;
    curve.getPoint(i / n, c);
    const elbow = exp(-(((v - .52) / .17) ** 2));
    const r = reach(v) * (1 + .042 * elbow * sin(v * 74 + 2.2 * cos(a)) + .045 * sin(3 * a + 8 * v)) + off;
    p.copy(c).addScaledVector(frames.normals[i], cos(a) * r).addScaledVector(frames.binormals[i], sin(a) * r * .84);
  };
  const tube = sheet(30, n, (u, v, p) => skinAt(u, v, 0, p), (u, _v, p) => [u * .36, p.y], (_u, v) => slack(v));
  const band = (from: number, to: number, off: number) => sheet(30, 6, (u, v, p) =>
    skinAt(u, lerp(from, to, v), off * min(1, 6 * min(v, 1 - v) + .2), p), (u, _v, p) => [u * .36, p.y], (_u, v) => slack(lerp(from, to, v)));
  return { cloth: [tube, band(.80, .885, .008)], curve, slack };
}

function solidAt(g: BufferGeometry, at: Vector3, normal: Vector3, slack?: number[]) {
  g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal));
  return sewn(g.translate(at.x, at.y, at.z), slack);
}

function buckle(width: number, height: number) {
  const bar = .0034;
  const parts: BufferGeometry[] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new Vector3(x * width, y * height, 0));
  corners.forEach((c, i) => {
    const d = corners[(i + 1) % 4].clone().sub(c), length = d.length();
    parts.push(new CylinderGeometry(bar, bar, length, 7).rotateZ(Math.atan2(d.y, d.x) - PI / 2)
      .translate(c.x + d.x / 2, c.y + d.y / 2, 0), new SphereGeometry(bar, 7, 5).translate(c.x, c.y, 0));
  });
  parts.push(new CylinderGeometry(bar * .7, bar * .7, 2 * width, 6).rotateZ(PI / 2).translate(0, 0, bar));
  return mergeGeometries(parts);
}

function trench() {
  const cloth: BufferGeometry[] = [], horns: BufferGeometry[] = [], metal: BufferGeometry[] = [];
  cloth.push(sheet(150, 84, (u, v, p) => { skin(lerp(leftEdge(v), rightEdge(v), u), v, 0, p); },
    (u, v, p) => clothUv(lerp(leftEdge(v), rightEdge(v), u), p),
    (u, v) => [0, 0, 0, valley(lerp(leftEdge(v), rightEdge(v), u), v)]));

  // Lapels turn back from the front edges and taper to the first button.
  const turnback = (t: number) => (.105 * smoothstep(t, .045, .10) + .014) * (1 - smoothstep(t, .13, .335)) / .15;
  cloth.push(
    patch(leftEdge, t => leftEdge(t) + turnback(t), .045, .335, .021, 22, 34, .012),
    patch(t => rightEdge(t) - turnback(t), rightEdge, .045, .335, .021, 22, 34, .012),
    // Storm flap, back yoke, epaulettes and the two welted pockets.
    patch(t => max(.72, leftEdge(t) + .55), () => 1.62, .09, .315, .013, 14, 16),
    patch(() => 1.80, () => 4.48, .07, .30, .011, 30, 14, .010),
    patch(() => 1.40, () => 1.80, .036, .128, .015, 6, 12),
    patch(() => 4.48, () => 4.88, .036, .128, .015, 6, 12),
    patch(() => .86, () => 1.16, .535, .665, .011, 6, 10),
    patch(() => 5.14, () => 5.44, .535, .665, .011, 6, 10),
    // The belt still runs through its loops.
    patch(() => .05, () => TAU - .30, .432, .474, .015, 110, 5, 0),
  );
  for (const a of [1.45, 2.75, 3.55, 4.80]) cloth.push(patch(() => a, () => a + .09, .418, .488, .021, 3, 6, 0));

  // A deep collar, stood up at the nape where the crescent holds it.
  cloth.push(sheet(84, 28, (u, v, p) => {
    const a = lerp(.86, TAU - .86, u), nape = sin(PI * u);
    skin(a, .012, 0, p);
    const stand = .034 + .030 * nape;
    const over = smoothstep(v, .34, .58), fall = max(0, v - .5) / .5;
    const point = 1 - smoothstep(min(u, 1 - u), 0, .16);
    const lift = stand * smoothstep(v, 0, .46) - fall * (.090 + .046 * point);
    const away = .006 + .017 * over + fall * (.046 + .008 * point);
    p.x += sin(a) * away;
    p.z += cos(a) * away;
    p.y += lift + .004 * sin(9 * u) * fall;
  }, (u, _v, p) => [u * .7, p.y],
  (u, v) => [0, 0, 0, .75 * (1 - smoothstep(min(3 * u, 3 - 3 * u, 1 - v), 0, .16)) * smoothstep(v, .3, .6)]));

  // One sleeve still carries the swing of being taken off; the other hangs.
  const thrown = sleeve([
    inCoat(.105, -.090, .070), inCoat(.182, -.165, .112), inCoat(.246, -.300, .132), inCoat(.318, -.405, .128), inCoat(.392, -.490, .112),
  ], [.066, .080, .067, .058, .062], inCoat(.075, .055, .02), 0);
  const hanging = sleeve([
    new Vector3(-.142, -.095, -.005), new Vector3(-.190, -.180, -.012), new Vector3(-.198, -.330, .000),
    new Vector3(-.172, -.480, .030), new Vector3(-.128, -.610, .062),
  ], [.062, .074, .062, .054, .057], new Vector3(.018, 0, .026), 1.8);
  cloth.push(...thrown.cloth, ...hanging.cloth);

  const p = new Vector3(), q = new Vector3(), n = new Vector3();
  const facing = (a: number, t: number, off: number) => {
    skin(a, t, off, p);
    skin(a + .02, t, off, q);
    n.copy(q).sub(p);
    skin(a, t + .01, off, q);
    q.sub(p).cross(n).normalize();
    return q.clone();
  };
  const button = (a: number, t: number, r = .0140, off = .007) => {
    const normal = facing(a, t, off);
    const g = new LatheGeometry([[0, .0015], [.55, .0025], [.72, .0055], [.94, .004], [1, .0015], [.94, -.003]]
      .map(([x, y]) => new Vector2(x * r, y)).reverse(), 18).rotateX(PI / 2);
    horns.push(solidAt(g, p.clone(), normal));
  };
  for (const t of [.355, .515, .635, .765]) { button(leftEdge(t) + .20, t); if (t < .7) button(leftEdge(t) + 1.02, t); }
  button(1.60, .050, .009, .018);
  button(4.68, .050, .009, .018);

  const sleeveEnd = thrown.curve.getPoint(.845), direction = thrown.curve.getTangent(.845);
  const side = inCoat(-.15, .28, .95).addScaledVector(direction, -inCoat(-.15, .28, .95).dot(direction)).normalize();
  metal.push(solidAt(buckle(.015, .017), sleeveEnd.clone().addScaledVector(side, .064), side, thrown.slack(.845)));

  // The loose end of the belt, caught mid-flight.
  const tail = new CatmullRomCurve3([
    skin(1.02, .454, .014, new Vector3()).clone(), inCoat(.200, -.565, .150), inCoat(.272, -.640, .138),
    inCoat(.338, -.684, .100), inCoat(.378, -.772, .066),
  ]);
  const beltSlack = (v: number) => { const k = inCoat(.055, .040, .035).multiplyScalar(v * v); return [k.x, k.y, k.z, .5 + 2.6 * v]; };
  const face = new Vector3(), across = new Vector3(), run = new Vector3();
  const strap = (v: number) => {
    tail.getPoint(v, face);
    tail.getTangent(v, run);
    across.copy(inCoat(.25 * v, 1, .55 * v)).addScaledVector(run, -across.dot(run)).normalize();
  };
  cloth.push(sheet(4, 48, (u, v, out) => {
    strap(v);
    out.copy(face).addScaledVector(across, (.5 - u) * -.042);
  }, (u, v) => [u * .042, v * .5], (_u, v) => beltSlack(v)));
  strap(1);
  const out = run.clone().cross(across).normalize();
  const clasp = buckle(.020, .026).applyMatrix4(new Matrix4().makeBasis(run.clone(), across.clone(), out))
    .translate(face.x + run.x * .014, face.y + run.y * .014, face.z + run.z * .014);
  metal.push(sewn(clasp, beltSlack(1)));

  return {
    cloth: mergeGeometries(cloth), buttons: mergeGeometries(horns), metal: mergeGeometries(metal),
    cuff: thrown.curve.getPoint(1), cuffSlack: thrown.slack(1), clasp: face.clone().addScaledVector(run, .03), claspSlack: beltSlack(1),
  };
}

// ---------------------------------------------------------------- surfaces

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
  }
  float fbm(vec2 p) { return .54 * noise(p) + .29 * noise(p * 2.03 + 7.1) + .17 * noise(p * 4.1 + 3.7); }`;

const HEAT = /* glsl */ `
  uniform vec3 uLamp; uniform float uHeat;
  float warmth(vec3 n) {
    vec3 l = (viewMatrix * vec4(uLamp, 1.)).xyz + vViewPosition;
    float d = length(l);
    return uHeat * max(0., .22 + .78 * dot(n, l / d)) / (.10 + 3.6 * d * d);
  }
  vec3 bump(vec3 n, float h) {
    vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), a = cross(dy, n), b = cross(n, dx);
    float det = dot(dx, a);
    return normalize(abs(det) * n - sign(det) * (dFdx(h) * a + dFdy(h) * b));
  }`;

type Uniforms = Record<string, { value: unknown }>;
interface Cloth { vertex: string; place: string; normal?: string; declare?: string; colour?: string; rough?: string; relief?: string; glow?: string; keep?: string }

function dress(material: Material, uniforms: Uniforms, s: Cloth, key: string) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vSeat; varying vec3 vRest;\n${s.vertex}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${s.normal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSeat = uv; vRest = position;\n${s.place}`);
    const depth = material instanceof MeshDepthMaterial;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vSeat; varying vec3 vRest;\n${NOISE}\n${s.declare ?? ''}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${s.keep ?? ''}`);
    if (depth) return;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${HEAT}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${s.colour ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${s.rough ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${s.relief ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${s.glow ?? ''}`);
  };
  material.customProgramCacheKey = () => 'coatcheck-' + key;
}

const FLEX: Pick<Cloth, 'vertex' | 'place' | 'normal'> = {
  vertex: /* glsl */ `
    uniform vec2 uFlex; uniform vec3 uWaist;
    vec3 flex(vec3 p, float w) {
      float b = uFlex.x * w, y = uFlex.y * w;
      p.xy = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.xy;
      p.xz = mat2(cos(y), -sin(y), sin(y), cos(y)) * p.xz;
      return p;
    }`,
  normal: 'objectNormal = flex(objectNormal, smoothstep(.36, 1.02, position.y));',
  place: 'transformed = uWaist + flex(position - uWaist, smoothstep(.36, 1.02, position.y));',
};
const GROW = 'uniform float uGrow;';
const GROWN = 'if (vSeat.y > uGrow) discard;';
const TIPLIGHT = 'totalEmissiveRadiance += vec3(1., .72, .36) * 1.8 * exp(-(uGrow - vSeat.y) * 46.) * step(uGrow, 1.01);';

const HANG: Pick<Cloth, 'vertex' | 'place'> = {
  vertex: /* glsl */ `
    attribute vec4 aLoose; varying float vShade; uniform vec3 uSwing; uniform float uToss; uniform float uClock;`,
  place: /* glsl */ `
    vShade = dot(aLoose.xyz, aLoose.xyz) > 0. ? 0. : aLoose.w;
    float low = pow(clamp(-position.y / ${LENGTH.toFixed(2)}, 0., 1.1), 1.7);
    float ripple = .010 * low * sin(uClock * 1.7 + position.y * 5.5 + position.x * 4.);
    transformed += low * uSwing + vec3(ripple, 0., ripple * .7);
    transformed += aLoose.xyz * (uToss + .34 * sin(uClock * 2.1 - aLoose.w));`,
};

// ---------------------------------------------------------------- the performance

const mintColor = new Color(TONE.mint), amberColor = new Color(TONE.amber), goldColor = new Color(TONE.light);

export function create(): Candidate {
  const root = new Group(), figure = new Group(), upper = new Group(), arm = new Group(), disk = new Group(), coat = new Group();
  root.add(figure);
  figure.scale.setScalar(.975);
  figure.rotation.order = 'YXZ';
  upper.rotation.order = disk.rotation.order = 'YXZ';
  upper.position.copy(WAIST);
  figure.add(upper);
  const upperAt = (v: Vector3) => v.clone().sub(WAIST);

  const u = {
    uFlex: { value: new Vector2() }, uWaist: { value: WAIST }, uGrow: { value: 2 }, uForm: { value: 2 },
    uLamp: { value: new Vector3() }, uHeat: { value: 1 }, uSwing: { value: new Vector3() }, uToss: { value: 0 },
    uClock: { value: 0 }, uVents: { value: .5 }, uSignal: { value: new Color(TONE.light) }, uPulse: { value: new Vector3() },
    uNight: { value: 0 },
  };
  const lampCentre = new Vector3();
  const follow = () => { u.uLamp.value.copy(lampCentre).applyMatrix4(disk.matrixWorld); };

  // -- Bentwood
  const lacquer = new MeshPhysicalMaterial({ color: 0xffffff, roughness: .40, clearcoat: .85, clearcoatRoughness: .17 });
  dress(lacquer, u, {
    ...FLEX, declare: GROW, keep: GROWN,
    colour: /* glsl */ `
      vec2 run = vec2(vSeat.x * 26. + 1.6 * noise(vec2(vSeat.x * 4., vSeat.y * 7.)), vSeat.y * 5.);
      float grain = fbm(run), pore = smoothstep(.60, .86, noise(vec2(vSeat.x * 210., vSeat.y * 34.)));
      diffuseColor.rgb = mix(vec3(.018, .0095, .006), vec3(.115, .052, .024), smoothstep(.28, .80, grain));
      diffuseColor.rgb *= 1. - .5 * pore;`,
    relief: 'normal = bump(normal, .00035 * fbm(vec2(vSeat.x * 150., vSeat.y * 26.)));',
    glow: `totalEmissiveRadiance += (diffuseColor.rgb + .008) * vec3(1., .66, .34) * warmth(normal) * 1.4;
      float turned = pow(1. - abs(dot(normal, normalize(vViewPosition))), 4.);
      totalEmissiveRadiance += vec3(.32, .20, .11) * turned * (.22 + .30 * uNightEdge);
      ${TIPLIGHT}`.replace('uNightEdge', 'uNight'),
  }, 'lacquer');
  const cedar = new MeshPhysicalMaterial({ color: 0xffffff, roughness: .47, clearcoat: .3, clearcoatRoughness: .3, side: DoubleSide });
  dress(cedar, u, {
    ...FLEX, declare: GROW, keep: GROWN,
    colour: /* glsl */ `
      float lam = fbm(vec2(vSeat.x * 15. + 1.2 * noise(vSeat * vec2(3., 9.)), vSeat.y * 4.));
      float line = smoothstep(.42, .5, abs(fract(lam * 7.) - .5));
      diffuseColor.rgb = mix(vec3(.135, .036, .012), vec3(.34, .118, .038), smoothstep(.25, .78, lam));
      diffuseColor.rgb *= 1. - .34 * line;
      // Dryer slots, staggered like brickwork through the veneer above the hinge.
      float lane = vSeat.x * 26., rank = floor(lane);
      float span = vSeat.y * 58. + mod(rank, 2.) * .5;
      float bay = smoothstep(.635, .645, vSeat.y) * (1. - smoothstep(.785, .795, vSeat.y))
        * smoothstep(.26, .27, vSeat.x) * (1. - smoothstep(.73, .74, vSeat.x));
      float slot = bay * smoothstep(.30, .22, abs(fract(lane) - .5)) * smoothstep(.41, .37, abs(fract(span) - .5));
      diffuseColor.rgb *= 1. - .93 * slot;`,
    glow: /* glsl */ `
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .70, .40) * (warmth(normal) * 1.9 + .10 + .12 * uNight);
      totalEmissiveRadiance += slot * uSignal * uVents * (.55 + .45 * sin(vSeat.y * 60. - uClock * 2.2));
      ${TIPLIGHT}`,
  }, 'cedar');
  for (const m of [lacquer, cedar]) {
    const compile = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      compile.call(m, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('void main() {',
        'uniform float uNight; uniform float uVents; uniform float uClock; uniform vec3 uSignal;\nvoid main() {');
    };
  }
  const thread = new MeshStandardMaterial({ color: 0xd9a35c, roughness: .3, metalness: .8, emissive: 0xffb866, emissiveIntensity: .3 });
  dress(thread, u, { ...FLEX, declare: GROW, keep: GROWN }, 'thread');
  const woodDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  dress(woodDepth, u, { ...FLEX, declare: GROW, keep: GROWN }, 'wood-depth');
  const bent = ribbon();
  for (const [g, m] of [[bent.lacquer, lacquer], [bent.cedar, cedar], [bent.thread, thread]] as const) {
    const mesh = new Mesh(g, m);
    mesh.customDepthMaterial = woodDepth;
    mesh.onBeforeRender = follow;
    mesh.frustumCulled = false;
    figure.add(mesh);
  }

  // -- Weighted foot, with a brass swivel seam
  const footwood = new MeshPhysicalMaterial({ color: 0x1b0f0a, roughness: .34, clearcoat: .8, clearcoatRoughness: .2 });
  const brass = finish(0xc79a58, .27, .88);
  const oval = (rows: [number, number, number][]) => cut(rows.map(([y, w, d]) => [y, w, d, 0, -.150]), undefined, 88, 4);
  const foot = new Mesh(oval([[.002, .345, .255], [.006, .362, .272], [.030, .368, .278], [.042, .355, .266], [.058, .315, .238], [.078, .262, .212], [.090, .20, .17], [.092, .001, .001]]), footwood);
  const seam = new Mesh(mergeGeometries([
    oval([[.0275, .3692, .2792], [.0305, .3702, .2802], [.0335, .3672, .2772]]),
  ]), brass);
  figure.add(foot, seam);

  // -- Hinge
  const hinge = new Group();
  hinge.position.copy(upperAt(HINGE));
  upper.add(hinge);
  const turned = (points: number[][], sides = 40) =>
    new LatheGeometry(points.map(([r, x]) => new Vector2(r, x)), sides).rotateZ(-PI / 2);
  const fittings: BufferGeometry[] = [turned([
    [.036, -.10], [.040, -.012], [.058, -.004], [.064, .002], [.064, .016], [.061, .020], [.050, .021], [.046, .025], [.032, .026], [.030, .030], [0, .030],
  ])];
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8 + .2;
    fittings.push(new CylinderGeometry(.0042, .0046, .006, 6).rotateZ(-PI / 2).translate(.0235, .054 * cos(a), .054 * sin(a)));
  }
  fittings.push(new CylinderGeometry(.019, .019, .074, 26).translate(.050, 0, 0),
    turned([[.013, .02], [.016, .045]], 20));
  for (const y of [-1, 1]) fittings.push(new SphereGeometry(.0125, 16, 8).scale(1, .45, 1).translate(.050, y * .037, 0));
  hinge.add(new Mesh(mergeGeometries(fittings.map(g => g.index ? g.toNonIndexed() : g)), brass));
  const pins = [0, 1, 2].map(i => {
    const pin = light(.0052, TONE.light);
    pin.position.set(.006 + i * .010, .088 + i * .036, .030);
    hinge.add(pin);
    return pin;
  });

  // -- Porcelain crescent. It bows towards the guest on its way under the collar.
  arm.position.set(.050, 0, 0);
  arm.rotation.order = 'YXZ';
  hinge.add(arm);
  const crescent = new CatmullRomCurve3([
    new Vector3(.030, 0, 0), new Vector3(.122, -.019, .044), new Vector3(.232, -.014, .070),
    new Vector3(.326, .036, .062), new Vector3(.384, .112, .028), new Vector3(.399, .168, .004),
  ]);
  const porcelain = new MeshPhysicalMaterial({ color: 0xf1e5d0, roughness: .24, clearcoat: .9, clearcoatRoughness: .1, emissive: 0xffe2b8, emissiveIntensity: .05 });
  dress(porcelain, u, {
    vertex: '', place: '', declare: '',
    glow: /* glsl */ `
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .78, .52) * warmth(normal) * 1.1;
      float pulse = (vSeat.y - uPulse.x) * 9.;
      totalEmissiveRadiance += uSignal * uPulse.y * exp(-pulse * pulse);`,
  }, 'porcelain');
  const glaze = porcelain.onBeforeCompile;
  porcelain.onBeforeCompile = (shader, renderer) => {
    glaze.call(porcelain, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform vec3 uSignal; uniform vec3 uPulse;\nvoid main() {');
  };
  const horned = new Mesh(horn(crescent, v => .0325 * Math.pow(max(0, 1 - v ** 2.6), .62) * (.80 + .20 * smoothstep(v, 0, .3)) + .0004, 60, 26), porcelain);
  horned.onBeforeRender = follow;
  const ferrule = turned([[.018, -.004], [.026, 0], [.028, .006], [.026, .012], [.029, .016], [.030, .034], [.027, .040], [.02, .040]]);
  arm.add(horned, new Mesh(ferrule, brass));
  const perch = crescent.getPoint(1);

  // The request: a stem slides out of the horn and lifts one amber drop above the collar.
  const stem = new Mesh(new CylinderGeometry(.0024, .0034, 1, 8).translate(0, .5, 0), brass);
  const token = light(.0195, TONE.amber);
  const runner = light(.012, TONE.mint);
  arm.add(stem, token, runner);

  // -- Gold leaf heater
  disk.position.copy(upperAt(TIP));
  upper.add(disk);
  const plate = new Group();
  plate.position.set(.064, -.044, 0);
  disk.add(plate);
  const R = .148;
  const shell = new LatheGeometry([[0, .017], [.03, .017], [.10, .013], [.138, .007], [R, .001], [R, -.004], [R - .004, -.006]].map(([x, y]) => new Vector2(x, y)).reverse(), 80);
  plate.add(new Mesh(shell, footwood));
  const rim = new Mesh(new TorusGeometry(R - .004, .0028, 8, 88).rotateX(PI / 2).translate(0, -.0055, 0), brass);
  plate.add(rim);
  const leaf = new MeshStandardMaterial({ color: 0xffffff, roughness: .34, metalness: .72 });
  dress(leaf, u, {
    vertex: '', place: '',
    colour: /* glsl */ `
      vec2 q = vRest.xz * 30.; q += 1.5 * vec2(noise(q * .7), noise(q * .7 + 9.));
      vec2 cell = floor(q); float near = 9., next = 9., id = 0.;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 c = cell + vec2(i, j); float r = length(c + .15 + .7 * vec2(hash(c), hash(c + 31.)) - q);
        if (r < near) { next = near; near = r; id = hash(c + 5.); } else next = min(next, r);
      }
      float crack = smoothstep(.10, .015, next - near) * smoothstep(.3, .6, noise(q * .55 + 4.));
      float worn = fbm(vRest.xz * 46. + 3.);
      diffuseColor.rgb = mix(vec3(.80, .42, .10), vec3(1., .70, .27), .5 * id + .5 * worn) * (1. - .72 * crack);`,
    rough: 'roughnessFactor += .22 * worn;',
    relief: 'normal = bump(normal, .0011 * worn - .0008 * crack);',
    glow: /* glsl */ `
      float radius = length(vRest.xz) / ${R.toFixed(3)};
      float ring = pow(.5 + .5 * cos(radius * 17. - uPulse.z), 6.);
      float core = mix(1.05, .32, smoothstep(0., 1., radius));
      totalEmissiveRadiance += uSignal * diffuseColor.rgb * uHeat * (core * (.62 + .5 * worn) + .8 * ring * uVents);`,
  }, 'leaf');
  const gild = leaf.onBeforeCompile;
  leaf.onBeforeCompile = (shader, renderer) => {
    gild.call(leaf, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform vec3 uSignal; uniform vec3 uPulse; uniform float uVents;\nvoid main() {');
  };
  plate.add(new Mesh(new CircleGeometry(R - .005, 72).rotateX(PI / 2).translate(0, -.0062, 0), leaf));
  const knuckle = mergeGeometries([
    new SphereGeometry(.0165, 20, 14), new CylinderGeometry(.027, .024, .012, 30).translate(0, .012, 0),
    new CylinderGeometry(.009, .013, .052, 16).rotateZ(.95).translate(.026, -.015, 0),
    new CylinderGeometry(.026, .033, .010, 30).translate(.064, -.026, 0),
  ]);
  disk.add(new Mesh(knuckle, brass));
  const halo = glow(TONE.light, .46, .3);
  halo.position.set(0, -.03, 0);
  plate.add(halo);
  const glint = light(.0065, TONE.light);
  plate.add(glint);
  lampCentre.set(.064, -.09, 0);

  // -- The coat
  const cloth = trench();
  coat.rotation.order = 'YXZ';
  arm.add(coat);
  const FORM = /* glsl */ `
    uniform float uForm;
    float leaving() { return -vRest.y / ${LENGTH.toFixed(2)} * .8 + .2 * fbm(vRest.xy * 21. + vRest.z * 13.) - uForm; }`;
  const FORMED = 'if (leaving() > 0.) discard;';
  const gabardine = new MeshPhysicalMaterial({ color: 0xffffff, roughness: .80, side: DoubleSide, clearcoat: .08, clearcoatRoughness: .34, sheen: .14, sheenRoughness: .5, sheenColor: 0x4f8a68 });
  dress(gabardine, u, {
    ...HANG, declare: FORM + /* glsl */ `
      uniform float uClock;
      float beads(vec2 p, float n, float amount) {
        p *= n; vec2 c = floor(p); float h = hash(c + n);
        vec2 at = .3 + .4 * vec2(hash(c + 3.1), hash(c + 8.7));
        float r = mix(.12, .36, hash(c + 1.9)) * step(h, amount);
        vec2 d = fract(p) - at; d.y *= .82;
        return sqrt(max(0., r * r - dot(d, d))) / n;
      }
      float wet; varying float vShade;`,
    keep: FORMED,
    colour: /* glsl */ `
      float soak = fbm(vRest.xy * vec2(9., 5.) + vRest.z * 6.);
      float twill = sin((vSeat.x + vSeat.y) * 1500.) * .5 + .5;
      diffuseColor.rgb = mix(vec3(.0085, .029, .017), vec3(.021, .057, .036), smoothstep(.25, .75, soak)) * (.80 + .30 * twill);
      if (!gl_FrontFacing) diffuseColor.rgb = vec3(.016, .025, .017) + .005 * twill;
      diffuseColor.rgb *= 1. - .80 * vShade;
      wet = beads(vSeat, 92., .20) + beads(vSeat + 3.7, 165., .30);
      // Rivulets run a crooked path down the folds.
      float lane = vSeat.x * 34. + .7 * noise(vec2(vSeat.x * 20., vSeat.y * 11.));
      float course = hash(vec2(floor(lane), 4.));
      float flow = smoothstep(.12, .0, abs(fract(lane) - .5)) * step(.62, course)
        * smoothstep(.45, 1., fract(vSeat.y * 1.3 + uClock * (.05 + .07 * course) + course * 9.));
      wet += flow * .0011;`,
    rough: 'roughnessFactor = mix(roughnessFactor - .16 * soak, .07, clamp(wet * 420., 0., 1.));',
    relief: /* glsl */ `
      float crease = fbm(vec2(vSeat.x * 17. + vSeat.y * 5., vSeat.y * 8.));
      normal = bump(normal, .0042 * crease + wet * .55);`,
    glow: /* glsl */ `
      float w = warmth(normal);
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .82, .52) * w * 2.4;
      float graze = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.2);
      totalEmissiveRadiance += (gl_FrontFacing ? 1. : .25) * graze * (vec3(.022, .040, .030) + vec3(.16, .11, .05) * w);
      totalEmissiveRadiance += vec3(1., .86, .62) * smoothstep(.0006, .0026, wet) * (.012 + .07 * w);
      totalEmissiveRadiance += vec3(1., .78, .44) * 1.6 * smoothstep(-.045, 0., leaving());`,
  }, 'gabardine');
  const hornwood = new MeshPhysicalMaterial({ color: 0x3a2115, roughness: .3, clearcoat: .7 });
  const clasps = finish(0xd2a45f, .26, .88);
  dress(hornwood, u, { ...HANG, declare: FORM, keep: FORMED }, 'button');
  dress(clasps, u, { ...HANG, declare: FORM, keep: FORMED }, 'clasp');
  const coatDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  dress(coatDepth, u, { ...HANG, declare: FORM, keep: FORMED }, 'coat-depth');
  for (const [g, m] of [[cloth.cloth, gabardine], [cloth.buttons, hornwood], [cloth.metal, clasps]] as const) {
    const mesh = new Mesh(g, m);
    mesh.customDepthMaterial = coatDepth;
    mesh.onBeforeRender = follow;
    mesh.frustumCulled = false;
    coat.add(mesh);
  }

  // -- Rain: beads that roll down the cloth, let go at the hem, or fly from the cuff
  const ROLL = 34, FALL = 54;
  const water = new MeshPhysicalMaterial({ color: 0x8fb3a4, roughness: .04, metalness: .1, clearcoat: 1, emissive: 0xffe3b4, emissiveIntensity: .07 });
  const rain = new InstancedMesh(new IcosahedronGeometry(1, 1), water, ROLL + FALL);
  rain.frustumCulled = false;
  coat.add(rain);
  const chance = (i: number, k: number) => { const n = sin(i * 127.1 + k * 311.7) * 43758.5453; return n - Math.floor(n); };
  const hems = Array.from({ length: FALL }, (_, i) => skin(chance(i, 2) * 5.9 + .1, 1, .001, new Vector3()));

  // -- Steam: thin sheets of rising vapour that turn to the viewer
  const steam = new ShaderMaterial({
    uniforms: { uClock: u.uClock, level: { value: .5 }, tint: { value: new Color(0xe9dccb) } },
    vertexShader: /* glsl */ `
      attribute vec4 aWisp; varying vec2 vQ; varying float vSeed; uniform float uClock;
      void main() {
        vQ = uv; vSeed = aWisp.w;
        vec4 p = modelViewMatrix * vec4(aWisp.xyz, 1.);
        p.xy += position.xy * vec2(.15, .34) + vec2(.035 * uv.y * sin(uClock * .7 + aWisp.w * 5.), 0.);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      varying vec2 vQ; varying float vSeed; uniform float uClock, level; uniform vec3 tint;
      void main() {
        vec2 p = vec2(vQ.x * 2.4 + vSeed * 7., vQ.y * 2.3 - uClock * .30);
        float bend = fbm(p) - .5;
        float x = vQ.x - .5 + bend * .75 * (.25 + vQ.y);
        float strands = pow(1. - abs(2. * fbm(vec2(x * 2.6 + vSeed * 3. + bend * 2., p.y * 1.1)) - 1.), 2.4);
        float a = strands * smoothstep(.36, .0, abs(x)) * smoothstep(0., .16, vQ.y) * smoothstep(1., .30, vQ.y)
          * smoothstep(.5, .34, abs(vQ.x - .5));
        gl_FragColor = vec4(tint, min(.75, a * level));
        #include <colorspace_fragment>
      }`,
    depthWrite: false, transparent: true, side: DoubleSide,
  });
  const wisps = mergeGeometries([[-.10, -.045, .02], [-.02, .01, -.03], [.06, .015, .02], [.13, -.055, .04], [.20, -.14, .10]].map((at, i) => {
    const g = sheet(1, 1, (x, y, p) => { p.set(x - .5, 1 - y, 0); }, (x, y) => [x, 1 - y]);
    const seat = inCoat(at[0], at[1], at[2]);
    const data = new Float32Array(16);
    for (let k = 0; k < 4; k++) data.set([seat.x, seat.y, seat.z, i * .37 + .2], k * 4);
    g.setAttribute('aWisp', new BufferAttribute(data, 4));
    return g;
  }));
  const vapour = new Mesh(wisps, steam);
  vapour.frustumCulled = false;
  coat.add(vapour);

  // -- One ring of light where the foot meets the floor
  const footlight = new Mesh(oval([[.0015, .372, .282], [.0035, .3755, .2855], [.0055, .372, .282]]), ink(TONE.light));
  figure.add(footlight);

  const swingX = new Spring(0, 34, 3.6), swingZ = new Spring(0, 34, 3.6), toss = new Spring(0, 42, 3.8), bow = new Spring(0, 60, 11);
  const p = new Vector3(), scale = new Vector3(), still = new Quaternion(), matrix = new Matrix4();
  const signal = new Color();
  let previous: Mood = 'idle', phase = 9;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, dt = live ? f.dt : 0;
    const wait = w['needs-you'], away = w.unbound, yes = w.approved, think = w.thinking, hear = w.listening, talk = w.speaking;
    const t = live ? f.time : 1.3;
    phase = !live ? 5 : previous !== f.mood ? 0 : phase + f.dt;
    previous = f.mood;
    const voice = live ? f.voice : .6 * talk, beat = live ? f.beat : 0;
    const presence = clamp(f.presence, 0, 1);
    const rise = smoothstep(presence, 0, .55), open = smoothstep(presence, .46, .86), hung = smoothstep(presence, .60, 1);
    const greeting = sin(PI * smoothstep(presence, .55, 1));
    const vx = live ? clamp(f.travel.x, -1, 1) : 0, vz = live ? clamp(f.travel.z, -1, 1) : 0;
    const here = open * (1 - away);
    root.visible = presence > .001;
    if (!root.visible) return;

    // The foot swivels first, then the waist follows. A bow is always from the waist.
    const yaw = -.29 - .20 * hear - .07 * wait + 1.02 * away + .5 * (1 - rise) + .018 * sin(t * .43) * (1 - think)
      + f.look.yaw * (.10 + .42 * hear + .20 * talk) * (1 - away);
    figure.rotation.set(0, yaw, 0);
    const bend = bow.to(-.012 + .010 * sin(t * .83) - .048 * hear + .022 * think - .026 * voice - .030 * wait
      - .055 * greeting - .030 * away - .035 * beat * yes - .034 * vx, dt);
    const twist = .022 * sin(t * .61 + 1) - .10 * hear - .06 * wait + .05 * think + f.look.yaw * .16 * (1 - away);
    u.uFlex.value.set(bend, twist);
    upper.rotation.set(0, twist, bend);
    u.uGrow.value = presence >= .55 ? 2 : rise * 1.01;
    u.uClock.value = t;
    u.uNight.value = f.night;

    // The disk is the attention: a hat brim at rest, a dish when it listens.
    const facing = -(yaw + twist);
    const orbit = t * 1.55;
    const nod = live ? .30 * (voice - .35) * talk : .12 * talk;
    disk.rotation.set(
      -.50 - .50 * hear - nod + .40 * think * sin(orbit) + .10 * think - .10 * wait + .34 * greeting + .26 * beat * yes + .42 * away
        + .5 * f.look.pitch * (hear + talk) + .022 * sin(t * .9),
      facing * (1 - .75 * away) * (.72 + .25 * hear) + f.look.yaw * .5 * (1 - away),
      -.24 + .17 * hear + .40 * think * cos(orbit) + .05 * wait + .014 * sin(t * 1.13), 'YXZ');
    disk.scale.setScalar(max(.0001, smoothstep(presence, .48, .66)));
    disk.visible = presence > .48;
    glint.position.set((R - .004) * cos(orbit), -.010, (R - .004) * sin(orbit));
    glint.scale.setScalar(.0001 + .0068 * think);
    glint.visible = think > .02;

    // The crescent rocks under a still disk. It reaches for you, or lifts once in assent.
    const rock = .020 * sin(t * 1.12) * (1 - .92 * think) * here;
    const lift = yes * (live ? .17 * sin(PI * clamp(phase / 1.25, 0, 1)) : .035);
    const fold = 1 - here;
    arm.rotation.set(0, -.11 * wait + .05 * hear - .35 * fold * open + 1.05 * (1 - open), rock + lift + .035 * wait + .86 * fold, 'YXZ');
    hinge.scale.setScalar(max(.0001, smoothstep(presence, .40, .54)));
    hinge.visible = presence > .4;

    // Coat: plumb whatever the arm does, trailing every move by the weight of its water.
    const cling = 1 - .8 * think;
    const sx = swingX.to(-.115 * vx + .024 * sin(t * 1.12 - .8) * cling + .05 * (1 - hung) + .030 * beat, dt);
    const sz = swingZ.to(-.09 * vz + .014 * sin(t * .87) * cling + .010 * wait, dt);
    const sleeveToss = toss.to(-.55 * vx + .10 * sin(t * 1.12 - 1.5) * cling + .8 * (1 - hung) + .35 * beat * (yes + talk), dt);
    const plumb = yaw + twist + arm.rotation.y + FACING;
    u.uSwing.value.set(cos(plumb) * sx - sin(plumb) * sz, 0, sin(plumb) * sx + cos(plumb) * sz);
    u.uToss.value = clamp(sleeveToss, -.7, 1);
    coat.rotation.set(0, FACING, -(arm.rotation.z + bend) * cos(FACING), 'YXZ');
    coat.rotation.x = (arm.rotation.z + bend) * sin(FACING);
    p.set(0, .006, .058).applyEuler(coat.rotation);
    coat.position.copy(perch).add(p);
    const formed = min(hung, 1 - smoothstep(away, .02, .72));
    u.uForm.value = formed >= .999 ? 2 : formed * 1.12 - .02;
    coat.visible = formed > .004;

    // Heat and signal light
    const yesGlow = yes * (live ? smoothstep(phase, .15, 1.15) : 1);
    signal.copy(goldColor).lerp(amberColor, .75 * wait).lerp(mintColor, .85 * yesGlow);
    u.uSignal.value.copy(signal);
    u.uHeat.value = disk.scale.x * (1 - .82 * away) * (.92 + .55 * f.night + .32 * voice + .14 * hear + .05 * sin(t * 1.4));
    u.uVents.value = here * (.45 + .10 * sin(t * 1.3) + 1.1 * voice + .35 * hear) + .05;
    halo.material.color.copy(signal);
    halo.material.opacity = (.13 + .20 * f.night + .13 * voice + .08 * hear) * disk.scale.x * (1 - .85 * away);
    thread.emissiveIntensity = (.20 + .75 * f.night + .25 * voice) * (1 - .6 * away);
    footlight.material.color.copy(signal).multiplyScalar((.42 + .3 * f.night + .25 * beat) * rise * (1 - .65 * away));

    // Ripples run into the leaf when listening and out of it when speaking.
    const travel = live ? clamp((phase - .10) / 1.05, 0, 1) : 1;
    const along = 1 - travel * travel * (3 - 2 * travel);
    const carrying = yes * (live ? smoothstep(phase, 0, .12) * (1 - smoothstep(phase, 1.02, 1.3)) : 0);
    u.uPulse.value.set(along, 1.15 * carrying + .10 * wait, t * (3.6 * talk - 2.4 * hear) + 1.5);
    crescent.getPoint(along, runner.position);
    runner.position.y += .031 * sin(PI * min(1, along * 1.1)) + .004;
    runner.position.z += .024;
    runner.scale.setScalar(.0001 + .0125 * carrying);
    runner.signal(0, 1);
    runner.visible = carrying > .01;
    pins.forEach((pin, i) => {
      const chase = live ? .5 + .5 * sin(t * 1.5 - i * .9) : .7;
      pin.signal(0, yesGlow);
      pin.scale.setScalar(.0001 + (.0043 + .0012 * chase + .0055 * yesGlow + .0022 * voice) * (1 - .55 * away));
    });

    // One amber drop, held clear above the collar.
    const offer = smoothstep(wait, .15, 1) * here;
    const height = .150 * offer;
    stem.visible = token.visible = offer > .01;
    stem.position.copy(perch);
    stem.position.y -= .012;
    stem.scale.y = max(.0001, height);
    token.position.set(perch.x, perch.y + height + .010, perch.z);
    const lure = .0265 + (live ? .0022 * sin(t * 2.5) : .001);
    token.scale.set(lure * offer + .0001, lure * 1.28 * offer + .0001, lure * offer + .0001);
    token.signal(1, 0);

    // Rolling beads accelerate, stall in the folds and leave at the hem.
    const shed = formed * (.8 + .2 * hung);
    for (let i = 0; i < ROLL + FALL; i++) {
      let size = 0;
      if (i < ROLL) {
        const life = (t * (.045 + .05 * chance(i, 1)) + chance(i, 3)) % 1;
        const run = life + .035 * sin(life * 22 + i);
        const tt = lerp(.13, .995, clamp(run, 0, 1));
        skin(lerp(.15, 2.3, chance(i, 4)) - (i % 4 ? 0 : 1.9 * chance(i, 5)) + .05 * sin(tt * 19 + i), tt, .0025, p);
        const down = drop(p.y);
        p.addScaledVector(u.uSwing.value, down);
        size = (.0018 + .0018 * chance(i, 6)) * smoothstep(life, 0, .08);
        scale.set(size, size * 1.5, size);
      } else {
        const k = i - ROLL, fling = k % 3 === 0;
        const clasp = k % 9 === 0;
        const life = (t * (fling ? .62 : .48) + chance(k, 1)) % 1;
        const fall = life * (fling ? .62 : .46);
        if (fling) {
          const from = clasp ? cloth.clasp : cloth.cuff, slack = clasp ? cloth.claspSlack : cloth.cuffSlack;
          const give = u.uToss.value + .34 * sin(t * 2.1 - slack[3]);
          p.copy(from).addScaledVector(u.uSwing.value, drop(from.y));
          p.x += slack[0] * give; p.y += slack[1] * give; p.z += slack[2] * give;
          const speed = clasp ? .03 : .10 + .10 * chance(k, 5);
          p.x += cos(FACING) * speed * fall + (chance(k, 6) - .5) * .05;
          p.z += sin(FACING) * speed * fall + (chance(k, 7) - .5) * .06;
          p.y += (clasp ? 0 : .16 + .16 * chance(k, 8)) * fall - 2.6 * fall * fall;
        } else {
          p.copy(hems[k]).addScaledVector(u.uSwing.value, drop(hems[k].y));
          p.y -= 1.9 * fall * fall;
        }
        size = (.0017 + .0022 * chance(k, 9)) * smoothstep(life, 0, .10) * (1 - smoothstep(life, .82, 1)) * smoothstep(p.y, -1.36, -1.27);
        scale.set(size * .85, size * (1.1 + 3.2 * fall), size * .85);
      }
      scale.multiplyScalar(max(.0001, shed));
      if (!size) p.set(0, 0, 0);
      rain.setMatrixAt(i, matrix.compose(p, still, scale));
    }
    rain.instanceMatrix.needsUpdate = true;
    steam.uniforms.level.value = formed * (.38 - .06 * f.night + .18 * voice + .10 * think) * (1 - .75 * wait);
  } };
}
