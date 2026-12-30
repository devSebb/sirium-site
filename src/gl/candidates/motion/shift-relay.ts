import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry,
  Float32BufferAttribute, Group, InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, Quaternion, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';

/** Relay: a retired racetrack machine on the morning document run. A rudder for a head, coachwork
 * in racing green, inline skates. The figure faces +Z; its right arm (-X) keeps the folio, its
 * left (+X) catches the task capsule. */

const THIGH = .42, SHIN = .435, UPPER = .29, FORE = .26;
const WHEEL = .042, AXLE = -.12, WHEELS = [-.032, .061, .154];
const smooth = MathUtils.smoothstep, mix = MathUtils.lerp;

// ---- Poses. Every channel is a number, so moods blend as one weighted sum. ----

const REST = {
  // Bearing, hips, then the lean and twist of the spine.
  yaw: 1.13, hx: 0, hy: .900, hz: .012, pitch: .46, twist: 0, side: 0,
  headYaw: -.10, headPitch: .06, headRoll: 0,
  // Skates: place, bearing, heel lift (pitch) and edge.
  rx: -.072, rz: .185, ry: 0, rp: 0, re: 0, lx: .088, lz: -.440, ly: .14, lp: .17, le: .10,
  // The catching wrist, the way its fingers point and the way its palm faces.
  ax: .175, ay: 1.105, az: .335, fx: -.05, fy: .12, fz: 1, nx: -.12, ny: 1, nz: -.10,
  curl: .30, index: .22, pinch: 0, hover: .078,
  // Folio: 0 tucked against the ribs, 1 brought round in front.
  folio: 0,
};
type Pose = typeof REST;
type Channel = keyof Pose;
const CHANNELS = Object.keys(REST) as Channel[];

const POSES: Record<Mood, Pose> = {
  idle: REST,
  listening: {
    ...REST, yaw: .16, hy: .835, hz: -.085, pitch: .37, headPitch: .10, headRoll: -.21, headYaw: .02,
    rx: -.092, rz: .055, ry: -.10, lx: .092, lz: -.035, ly: .12, lp: 0, le: 0,
    ax: .185, ay: 1.055, az: .245, fx: -.55, fy: .20, fz: .75, nx: -.15, ny: 1, nz: 0, curl: .72, index: .62, hover: .030,
  },
  thinking: {
    ...REST, yaw: .62, hy: .955, hz: -.015, pitch: .05, twist: .10, side: -.03, headPitch: .15, headRoll: .30, headYaw: .12,
    rx: -.066, rz: .035, lx: .078, lz: -.150, ly: .10, lp: .80, le: 0,
    ax: .185, ay: 1.300, az: .265, fx: -.12, fy: .90, fz: .30, nx: -.80, ny: -.10, nz: -.45, curl: 1.0, index: .50, pinch: 1, hover: .02,
  },
  speaking: {
    ...REST, yaw: .40, hy: .930, hz: -.025, pitch: .13, twist: .10, headPitch: .03, headRoll: -.06, headYaw: -.08,
    rx: -.080, rz: .085, ry: -.08, lx: .085, lz: -.120, ly: .52, lp: 0, le: 0,
    ax: .290, ay: 1.130, az: .255, fx: .32, fy: .28, fz: .85, nx: -.25, ny: .95, nz: -.18, curl: .16, index: .06, hover: .092,
  },
  'needs-you': {
    ...REST, yaw: .42, hy: .905, hz: -.150, pitch: .20, twist: -.34, headPitch: .06, headRoll: -.12, headYaw: -.16,
    rx: -.060, rz: .035, lx: .020, lz: -.255, ly: 1.32, lp: 0, le: .16,
    ax: .190, ay: 1.215, az: .372, fx: -.05, fy: .16, fz: 1, nx: -.10, ny: 1, nz: -.16, curl: .28, index: .16, hover: .060,
  },
  approved: {
    ...REST, yaw: .26, hy: .925, hz: -.035, pitch: .10, twist: -.06, headPitch: .22, headRoll: .05, headYaw: -.10,
    rx: -.078, rz: .040, ry: -.10, lx: .080, lz: -.030, ly: .16, lp: 0, le: 0,
    ax: .165, ay: 1.165, az: .275, fx: -1, fy: .02, fz: .02, nx: 0, ny: -.12, nz: -1, curl: .10, index: .06, hover: 0,
    folio: 1,
  },
  unbound: {
    ...REST, yaw: 2.72, hy: .855, pitch: .46, headPitch: .02,
    ax: .270, ay: .930, az: -.070, fx: .10, fy: -.75, fz: -.45, nx: -1, ny: 0, nz: .1, curl: .95, index: .85, hover: .012,
  },
};

/** One skating stroke: a long glide under the hips, a push out and back, a low recovery. */
interface Stroke { x: number; z: number; pitch: number; edge: number; lift: number }
function stroke(p: number, out: Stroke) {
  p -= Math.floor(p);
  const push = smooth(p, .26, .64), home = smooth(p, .68, 1);
  const wide = push * (1 - home);
  out.z = mix(.175 - .05 * smooth(p, 0, .3) - .545 * push, .175, home);
  out.x = .062 + .062 * wide;
  out.pitch = .30 * smooth(p, .46, .68) * (1 - smooth(p, .80, 1));
  out.edge = .20 * wide;
  out.lift = .052 * sin(pi * smooth(p, .66, .99));
}

// ---- Coachwork ----

const lathe = (sides: number, ...p: number[][]) => new LatheGeometry(p.map(([r, y]) => new Vector2(r, y)), sides);

/** A machined pivot: a chamfered cap, a turned groove and a proud centre bolt. Axis along X. */
function pivot(r: number, half: number, x = 0, y = 0, z = 0) {
  return lathe(30, [0, -half], [r * .9, -half], [r, -half * .8], [r, half * .62], [r * .91, half * .84], [r * .64, half * .90],
    [r * .60, half * .66], [r * .47, half * .66], [r * .43, half * 1.02], [r * .27, half * 1.05], [r * .24, half * .8],
    [r * .13, half * .8], [r * .11, half * 1.12], [0, half * 1.12]).rotateZ(x < 0 ? pi / 2 : -pi / 2).translate(x, y, z);
}
/** Folded rubber between two shells. */
function bellows(r: number, length: number, folds: number, waist = .1, depth = .11) {
  const p: number[][] = [];
  const n = folds * 6;
  for (let i = 0; i <= n; i++) {
    const v = i / n;
    p.push([r * (1 - waist * sin(pi * v) + depth * cos(v * folds * 2 * pi)), (v - .5) * length]);
  }
  return lathe(24, ...p);
}

function weld(parts: BufferGeometry[]) {
  if (parts.length === 1) return parts[0];
  const even = parts.every(g => g.index) ? parts : parts.map(g => g.index ? g.toNonIndexed() : g);
  const solid = mergeGeometries(even);
  parts.forEach(g => g.dispose());
  return solid;
}

function torsoShell() {
  const rows: Section[] = [
    [-.018, .058, .046], [-.012, .076, .060], [.03, .080, .064, .001], [.09, .090, .072, .006], [.15, .107, .085, .013],
    [.22, .123, .095, .017], [.285, .127, .088, .011], [.335, .111, .068, .002], [.368, .070, .050, 0], [.386, .044, .040, .003], [.392, .030, .030, .004],
  ];
  return cut(rows, (p, a, v) => {
    const front = Math.max(0, cos(a)), back = Math.max(0, -cos(a));
    const high = bell((v - .56) / .22);
    // Two broad planes meeting on a soft keel, and a long channel for the spine.
    p.z += front * high * (.009 * bell((Math.abs(p.x) - .056) / .034) - .006 * bell(p.x / .016));
    p.z += back * .010 * bell(p.x / .018) * smooth(v, .06, .3) * (1 - smooth(v, .72, .92));
    p.x *= 1 - .07 * bell((v - .28) / .14) * front;
  }, 64, 5);
}

function pelvisShell() {
  return cut([
    [-.084, .003, .004, -.006], [-.078, .026, .034, -.006], [-.045, .052, .064, -.010], [0, .072, .083, -.016],
    [.035, .080, .080, -.012], [.070, .079, .066, -.003], [.082, .074, .060, 0], [.084, .058, .046, 0],
  ], (p, a) => { p.z += .010 * bell(p.x / .014) * Math.max(0, -cos(a)); }, 48, 4);
}

function thighShell(side: number) {
  return cut([
    [-.372, .010, .012, -.002], [-.370, .035, .037, -.002], [-.345, .040, .043, .002], [-.25, .051, .058, .009], [-.13, .062, .075, .010],
    [-.03, .065, .084, -.002], [.035, .058, .077, -.012], [.070, .036, .050, -.014], [.082, .003, .004, -.014],
  ], (p, a, v) => {
    // Cut away behind the knee so the joint can fold.
    p.y += .030 * Math.max(0, -cos(a)) * (1 - smooth(v, 0, .16));
    p.x += side * .006 * bell((v - .55) / .25);
  }, 44, 4);
}

function shinShell() {
  return cut([
    [-.398, .010, .012, -.004], [-.396, .025, .028, -.004], [-.37, .026, .030, -.004], [-.27, .033, .039, -.010], [-.16, .043, .053, -.019],
    [-.08, .046, .053, -.012], [-.030, .045, .047, 0], [-.008, .043, .044, .003], [-.004, .034, .034, .003],
  ], (p, a, v) => {
    // The shell climbs in front as a knee cap and drops away behind it.
    const rise = smooth(v, .72, 1), front = cos(a);
    p.y += rise * (front > 0 ? .052 * front * front : -.026 * front * front);
    p.z += rise * Math.max(0, front) * .004;
    // A fine shin line, crisp enough to carry a highlight.
    p.z += .004 * bell(p.x / .010) * Math.max(0, front) * (1 - rise);
  }, 44, 4);
}

function upperArmShell() {
  return cut([
    [-.250, .008, .008], [-.248, .024, .026], [-.225, .028, .030], [-.14, .035, .038, .002], [-.055, .041, .045, .002],
    [0, .043, .047, 0], [.032, .034, .038, 0], [.047, .016, .018], [.050, .002, .002],
  ], (p, a, v) => { p.y += .020 * Math.max(0, cos(a)) * (1 - smooth(v, 0, .16)); }, 36, 4);
}
function forearmShell() {
  return cut([
    [-.232, .007, .007], [-.230, .019, .017], [-.20, .021, .020], [-.11, .030, .029, -.001], [-.05, .034, .035, -.003], [-.016, .032, .033], [-.012, .022, .022],
  ], (p, a, v) => { p.y += smooth(v, .74, 1) * -.026 * cos(a); }, 36, 4);
}

/** A low racing shoe, lofted heel to toe and cut flat along the sole. */
function shoeShell() {
  const sole = .067;
  return cut([
    [-.068, .003, .004, .045], [-.063, .017, .026, .036], [-.045, .027, .048, .020], [-.012, .031, .058, .010], [.022, .032, .050, .020],
    [.062, .035, .036, .038], [.110, .037, .026, .049], [.155, .031, .019, .055], [.182, .018, .011, .060], [.191, .003, .003, .064],
  ], (p, a, v) => {
    if (p.z > sole) p.z = sole + .05 * (p.z - sole);
    // The collar: an open scoop around the ankle housing.
    const mouth = bell((v - .33) / .13) * Math.max(0, -cos(a));
    p.z += .024 * mouth * mouth;
    p.x *= 1 + .10 * smooth(p.z, .040, .066);
  }, 40, 4).rotateX(pi / 2);
}

/** The inline rail: one machined plate with lightening windows, kept in profile. */
function railShell() {
  const s = new Shape();
  // A slim spine under the sole with three tapered lugs, so the wheels stay the bold shape.
  s.moveTo(-.050, -.066);
  s.lineTo(.170, -.066);
  s.lineTo(.171, -.078);
  for (let i = 2; i >= 0; i--) {
    const z = WHEELS[i];
    s.quadraticCurveTo(z + .016, -.086, z + .0095, -.118);
    s.absarc(z, AXLE, .0095, .15, -pi - .15, true);
    s.quadraticCurveTo(z - .016, -.086, i ? z - .032 : -.050, i ? -.076 : -.078);
  }
  s.closePath();
  const plates: BufferGeometry[] = [];
  for (const x of [-.0205, .0175]) {
    plates.push(new ExtrudeGeometry(s, { depth: .0022, bevelEnabled: true, bevelSize: .0008, bevelThickness: .0008, bevelSegments: 1, curveSegments: 6 })
      .rotateY(-pi / 2).translate(x + .0026, 0, 0));
  }
  // Shape X became +Z in the turn above. Axle bolts tie the plates together.
  for (const z of WHEELS) for (const x of [-1, 1]) plates.push(pivot(.0085, .003, x * .0225, AXLE, z));
  plates.push(new BoxGeometry(.040, .006, .205).translate(0, -.070, .057));
  return weld(plates);
}

/** The head: a swept rudder. Rows run from the chin point, forward and low, to the raked tip. */
const RUDDER: [y: number, front: number, back: number, half: number][] = [
  [-.092, .114, .108, .002], [-.084, .122, .088, .011], [-.062, .132, .056, .025], [-.034, .140, .020, .036], [-.004, .146, -.018, .043],
  [.034, .149, -.028, .046], [.076, .147, -.026, .045], [.118, .137, -.031, .041], [.158, .117, -.042, .034], [.194, .085, -.057, .025],
  [.224, .040, -.076, .016], [.245, -.014, -.094, .009], [.258, -.066, -.109, .004], [.263, -.108, -.116, .001],
];
function rudderShell() {
  return cut(RUDDER.map(([y, f, b, w]) => [y, w, (f - b) / 2, (f + b) / 2]), (p, a) => {
    // Full towards the leading edge, drawn fine towards the trailing one.
    p.x *= .98 + .26 * cos(a) - .10 * cos(2 * a);
  }, 56, 5);
}
function edgeLine(front: boolean, from: number, to: number, r: number) {
  const path = RUDDER.slice(from, to).map(([y, f, b]) => new Vector3(0, y, front ? f - r * .15 : b + r * .10));
  return new TubeGeometry(new CatmullRomCurve3(path), 60, r, 8);
}

/** Leather: a gusseted body with soft corners, and one flap that wraps the top edge. */
const FW = .292, FH = .205, FT = .030;
function slab(w: number, h: number, t: number, r: number, square = false) {
  const s = new Shape(), x = w / 2, y = h / 2, top = square ? .002 : r;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - top); s.quadraticCurveTo(x, y, x - top, y);
  s.lineTo(-x + top, y); s.quadraticCurveTo(-x, y, -x, y - top);
  s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelSize: .002, bevelThickness: .002, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -t / 2);
}
const FLAP = .094;
function flapSheet() {
  const nx = 32, ny = 20, v: number[] = [], uv: number[] = [], index: number[] = [];
  for (let layer = 0; layer < 2; layer++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx * 2 - 1, k = j / ny;
    // Over the top edge first, then down the face to a gently bowed hem.
    const reach = FLAP * (1 + .16 * (1 - u * u)) * (1 - .18 * smooth(Math.abs(u), .90, 1));
    const over = Math.min(1, k / .28), down = Math.max(0, (k - .28) / .72), off = layer ? 0 : .0032 * (1 - smooth(Math.abs(u), .95, 1));
    const turn = over * pi / 2, r = FT / 2 + .003 + off;
    v.push(u * (FW / 2 + .001), r * .42 * sin(pi / 2 + turn) - down * reach + .002, r * (2 * sin(turn) - 1) + (1 - down) * down * .004);
    uv.push(i / nx, k);
  }
  const row = nx + 1, back = (ny + 1) * row;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * row + i, b = a + row;
    index.push(a, b, b + 1, a, b + 1, a + 1, back + a, back + b + 1, back + b, back + a, back + a + 1, back + b + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
const hem = (u: number, inset: number) => -FLAP * (1 + .16 * (1 - u * u)) + inset;
function stitches() {
  const parts: BufferGeometry[] = [];
  const front = FT / 2 + .0066;
  for (let i = 0; i < 35; i++) {
    const u = (i / 34 * 2 - 1) * .92;
    parts.push(new BoxGeometry(.0046, .0011, .0011).rotateZ(.20 * u).translate(u * FW / 2, hem(u, .010), front));
  }
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    parts.push(new BoxGeometry(.0011, .0046, .0011).translate(s * FW * .46, -.012 - i * .0082, front));
  }
  return weld(parts);
}

/** Two gold halves with a proud seam. */
function capsuleShell() {
  return weld([
    new CapsuleGeometry(.0165, .030, 10, 28),
    lathe(28, [.0166, -.0026], [.0182, -.0020], [.0182, -.0006], [.0168, 0], [.0182, .0006], [.0182, .0020], [.0166, .0026]),
  ]);
}

function palmShell(side: number) {
  return weld([
    cut([
      [-.084, .012, .004, .002], [-.082, .031, .0085, .002], [-.060, .033, .0115, .001], [-.030, .029, .0125], [-.008, .019, .0125], [.004, .015, .013], [.008, .004, .004],
    ], (p, a, v) => {
      // A hollow in the palm and four tendon ridges on its back.
      if (cos(a) > 0) p.z -= .0055 * bell(p.x / .017) * bell((v - .40) / .28);
      else p.z -= .0016 * cos(p.x * 380) * (1 - smooth(v, .3, .7));
    }, 40, 4),
    lathe(24, [0, -.007], [.0165, -.007], [.019, -.005], [.019, .001], [.0165, .003], [.0165, .006], [.0185, .008], [.0185, .013], [.012, .015], [0, .015]),
    pivot(.012, .004, side * .021, -.002, 0),
  ]);
}
/** A finger bone, length 1 down -Y and half-width 1, with its hinge barrel at the root. */
function phalanx() {
  return weld([
    cut([[-1.06, .15, .12, .1], [-1.03, .62, .56, .08], [-.86, .80, .74, .05], [-.5, .76, .74], [-.16, .88, .84], [-.05, .6, .6]], undefined, 14, 2),
    new CylinderGeometry(1.03, 1.03, 2.04, 16).rotateZ(pi / 2).scale(1, .27, 1),
  ]);
}

// ---- Finishes ----

interface Shared {
  toRig: { value: Matrix4 }; gate: { value: number }; dusk: { value: number }; edge: { value: Color };
}
/** Adds the entrance, which reveals the machine as it glides through a line of light, plus an
 * evening rim and a little surface history, to an ordinary lit material. */
function coachwork<T extends MeshStandardMaterial>(material: T, shared: Shared, rim: number, grain: 'plain' | 'lacquer' | 'leather' = 'plain'): T {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { ...shared, rimLevel: { value: rim } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform mat4 toRig; varying vec3 vRig; varying vec3 vMade;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 rigPoint = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rigPoint = instanceMatrix * rigPoint;
        #endif
        vRig = (toRig * modelMatrix * rigPoint).xyz;
        vMade = position;`);
    const surface = grain === 'leather' ? `
        float hide = fibre(vMade * vec3(70., 70., 40.)) * .6 + fibre(vMade * 210.) * .4;
        float worn = smoothstep(.115, .152, abs(vMade.x)) * .5 + smoothstep(.07, .112, abs(vMade.y)) * .35;
        diffuseColor.rgb *= .74 + .42 * hide;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.75, 1.35, 1.1), worn * hide);`
      : grain === 'lacquer' ? `
        diffuseColor.rgb *= .93 + .14 * fibre(vMade * 16.);` : '';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float gate; uniform float dusk; uniform vec3 edge; uniform float rimLevel;
        varying vec3 vRig; varying vec3 vMade;
        float lattice(vec3 p) { p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float fibre(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
          return mix(mix(mix(lattice(i), lattice(i + vec3(1,0,0)), f.x), mix(lattice(i + vec3(0,1,0)), lattice(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(lattice(i + vec3(0,0,1)), lattice(i + vec3(1,0,1)), f.x), mix(lattice(i + vec3(0,1,1)), lattice(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float past = vRig.x - gate - .05 * sin(vRig.y * 3.4);
        if (past < 0.) discard;
        ${surface}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float turned = 1. - abs(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += edge * exp(-past * 95.) * 2.2 * step(-.69, gate);
        totalEmissiveRadiance += diffuseColor.rgb * dusk * .16 + edge * pow(turned, 3.2) * rimLevel * (.05 + .62 * dusk);`);
  };
  material.customProgramCacheKey = () => 'relay-' + grain;
  return material;
}

// ---- The machine ----

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);

export function create(): Candidate {
  const root = new Group(), figure = new Group();
  root.add(figure);

  const shared: Shared = {
    toRig: { value: new Matrix4() }, gate: { value: -2 }, dusk: { value: 0 }, edge: { value: new Color(TONE.light) },
  };
  const green = coachwork(new MeshPhysicalMaterial({
    color: 0x163d22, roughness: .38, metalness: .42, clearcoat: 1, clearcoatRoughness: .09,
  }), shared, .44, 'lacquer');
  const titanium = coachwork(finish(0xa9a093, .31, .82), shared, .42);
  const rubber = coachwork(finish(0x24221f, .74, .06), shared, .20);
  const ivory = coachwork(finish(0xe9dcc0, .46), shared, .30);
  const leather = coachwork(finish(0x3d1814, .52, .04), shared, .06, 'leather');
  const thread = coachwork(finish(0xcf9a62, .72), shared, .1);
  const gold = coachwork(finish(0xd79a3c, .20, .88, TONE.amber, 0), shared, .7);
  const line = coachwork(finish(0x100c06, .5, 0, TONE.lightHot, 1.5), shared, 0);
  const keel = coachwork(finish(0x173e22, .4, .3, TONE.light, .1), shared, 0);
  const seal = coachwork(finish(0x2a1410, .5, 0, TONE.mint, 0), shared, 0);

  const project = () => { shared.toRig.value.copy(root.matrixWorld).invert(); };
  const make = (parent: Object3D, material: Material, ...parts: BufferGeometry[]) => {
    const mesh = new Mesh(weld(parts), material);
    mesh.onBeforeRender = project;
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const bone = () => {
    const g = new Group();
    g.matrixAutoUpdate = false;
    figure.add(g);
    return g;
  };

  // Spine
  const pelvis = new Group(), chest = new Group(), neck = new Group(), head = new Group();
  figure.add(pelvis);
  pelvis.add(chest);
  chest.position.y = .090;
  chest.add(neck);
  neck.position.set(0, .385, .006);
  neck.add(head);
  head.name = 'portrait-focus';
  head.userData.eyeHeight = 0.057;
  head.position.set(0, .062, .010);
  make(pelvis, green, pelvisShell());
  make(pelvis, rubber, bellows(.066, .05, 2, 0).scale(1, 1, .80).translate(0, .080, 0),
    new SphereGeometry(.052, 20, 14).translate(-.066, 0, -.006), new SphereGeometry(.052, 20, 14).translate(.066, 0, -.006));
  make(chest, green, torsoShell());
  make(chest, rubber, bellows(.041, .036, 3, 0, .045).rotateZ(pi / 2).translate(-.108, .318, 0), bellows(.041, .036, 3, 0, .045).rotateZ(pi / 2).translate(.108, .318, 0),
    new SphereGeometry(.040, 20, 14).translate(-.134, .318, 0), new SphereGeometry(.040, 20, 14).translate(.134, .318, 0));
  make(neck, rubber, bellows(.0275, .082, 5, .06).rotateX(.10).translate(0, .018, .004));
  make(neck, titanium,
    lathe(36, [.030, -.006], [.040, -.006], [.043, -.002], [.043, .006], [.039, .009], [.030, .009]),
    lathe(36, [.024, .020], [.036, .020], [.038, .023], [.038, .031], [.035, .034], [.024, .034]).translate(0, 0, .004),
    pivot(.012, .005, .034, .027, .006), pivot(.012, .005, -.034, .027, .006));
  make(head, green, rudderShell());
  const trail = make(head, line, edgeLine(false, 4, 13, .0056));
  make(head, keel, edgeLine(true, 2, 11, .0021));
  make(head, titanium, lathe(32, [0, -.020], [.028, -.020], [.031, -.016], [.031, -.004], [.026, .002], [0, .002]).translate(0, 0, .002),
    pivot(.016, .004, .0445, .020, .040), pivot(.016, .004, -.0445, .020, .040));
  const halo = glow(TONE.light, .30, .2);
  halo.position.set(0, .10, -.055);
  head.add(halo);

  // Limbs
  const makeLeg = (side: number) => {
    const thigh = bone(), shin = bone(), knee = bone(), foot = bone();
    make(thigh, green, thighShell(side));
    make(thigh, titanium, pivot(.046, .013, side * .064, .002, -.006), pivot(.024, .009, side * .043, -THIGH, 0), pivot(.024, .009, -side * .043, -THIGH, 0));
    make(shin, green, shinShell());
    make(knee, rubber, bellows(.034, .100, 6, -.05));
    make(foot, green, shoeShell());
    make(foot, titanium, railShell(), pivot(.022, .008, .029, 0, 0), pivot(.022, .008, -.029, 0, 0));
    make(foot, rubber, bellows(.023, .070, 5, 0).translate(0, .020, -.001));
    return { side, thigh, shin, knee, foot, spin: 0, last: 0, hip: new Vector3(), ankle: new Vector3() };
  };
  const makeArm = (side: number) => {
    const upper = bone(), fore = bone(), elbow = bone(), hand = bone();
    make(upper, green, upperArmShell());
    make(upper, titanium, pivot(.031, .010, side * .040, 0, 0), pivot(.019, .008, side * .031, -UPPER, 0), pivot(.019, .008, -side * .031, -UPPER, 0));
    make(fore, green, forearmShell());
    make(elbow, rubber, bellows(.025, .078, 5, -.05));
    make(hand, titanium, palmShell(side));
    return { side, upper, fore, elbow, hand, shoulder: new Vector3(), wrist: new Vector3() };
  };
  const rightLeg = makeLeg(-1), leftLeg = makeLeg(1);
  const rightArm = makeArm(-1), leftArm = makeArm(1);

  const batch = (geometry: BufferGeometry, material: Material, count: number) => {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.onBeforeRender = project;
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    figure.add(mesh);
    return mesh;
  };
  const digits = batch(phalanx(), titanium, 30);
  const tyres = batch(lathe(36, [.0245, -.0105], [.031, -.0115], [.0375, -.0098], [.0412, -.0056], [WHEEL, 0], [.0412, .0056], [.0375, .0098], [.031, .0115], [.0245, .0105])
    .rotateZ(pi / 2), ivory, 6);
  const hub: BufferGeometry[] = [new TorusGeometry(.0235, .0026, 8, 30).rotateY(pi / 2), new CylinderGeometry(.0105, .0105, .026, 18).rotateZ(pi / 2)];
  for (let i = 0; i < 5; i++) hub.push(new BoxGeometry(.012, .016, .0062).translate(0, .0165, 0).rotateX(i * pi * .4));
  const hubs = batch(weld(hub), titanium, 6);

  // The run itself: one folio, one capsule.
  const folio = new Group(), flap = new Group();
  figure.add(folio);
  make(folio, leather, slab(FW, FH, FT * .30, .018).translate(0, 0, .0095), slab(FW, FH, FT * .30, .018).translate(0, 0, -.0095));
  make(folio, rubber, slab(FW - .014, FH - .016, FT * .34, .014, true));
  flap.position.set(0, FH / 2 + .001, 0);
  folio.add(flap);
  make(flap, leather, flapSheet());
  make(flap, leather, slab(.030, .046, .002, .009).translate(0, hem(0, -.004), FT / 2 + .0085));
  make(flap, thread, stitches());
  make(flap, titanium, lathe(20, [0, .005], [.0035, .005], [.0055, .0035], [.006, 0]).rotateX(pi / 2).translate(0, hem(0, -.014), FT / 2 + .010));
  const hemPath = Array.from({ length: 17 }, (_, i) => {
    const u = (i / 8 - 1) * .93;
    return new Vector3(u * FW / 2, hem(u, -.0018), FT / 2 + .0042);
  });
  make(flap, seal, new TubeGeometry(new CatmullRomCurve3(hemPath), 48, .0022, 6));
  const sealGlow = glow(TONE.mint, .34, 0);
  sealGlow.position.set(0, .01, .06);
  folio.add(sealGlow);

  const capsule = new Group();
  figure.add(capsule);
  make(capsule, gold, capsuleShell());
  const capsuleGlow = glow(TONE.light, .16, .3);
  figure.add(capsuleGlow);

  // One carved line on the floor, left by the skates and brightest where they have just been.
  const wake = coachwork(finish(0x000000, 1, 0, TONE.light, .6), shared, 0);
  const curve = new CatmullRomCurve3(Array.from({ length: 15 }, (_, i) => {
    const a = -.95 + i * .1357;
    return new Vector3(.40 * cos(a) - .40, 0, .50 * sin(a));
  }));
  const ribbon = new TubeGeometry(curve, 60, .0036, 6);
  { // Draw both ends out to nothing.
    const p = ribbon.getAttribute('position'), u = ribbon.getAttribute('uv'), c = new Vector3();
    for (let i = 0; i < p.count; i++) {
      curve.getPointAt(limit(u.getX(i)), c);
      const k = sin(pi * u.getX(i));
      p.setXYZ(i, mix(c.x, p.getX(i), k), mix(0, p.getY(i), .5 * k), mix(c.z, p.getZ(i), k));
    }
  }
  const track = make(figure, wake, ribbon);
  track.castShadow = false;
  track.position.set(-.004, .003, 0);

  // ---- Working values, allocated once ----
  const pose: Pose = { ...REST }, goal: Pose = { ...REST };
  const rightStroke: Stroke = { x: 0, z: 0, pitch: 0, edge: 0, lift: 0 }, leftStroke: Stroke = { ...rightStroke };
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), pole = new Vector3(), tip = new Vector3();
  const fingers = new Vector3(), palm = new Vector3(), pinchAt = new Vector3();
  const m = new Matrix4(), n = new Matrix4(), chestMatrix = new Matrix4(), scale = new Vector3();
  const q = new Quaternion(), r = new Quaternion(), tucked = new Quaternion(), shown = new Quaternion();
  const one = new Vector3(1, 1, 1);
  const tint = new Color(), champagne = new Color(TONE.light), hot = new Color(TONE.lightHot), amber = new Color(TONE.amber), mint = new Color(TONE.mint);

  /** Place a part at `at` with -Y along `down` and +Z as near `face` as it can be. */
  function aim(part: Group, at: Vector3, down: Vector3, face: Vector3) {
    b.copy(down).normalize().negate();
    d.crossVectors(b, face).normalize();
    c.crossVectors(d, b);
    part.matrix.makeBasis(d, b, c).setPosition(at);
  }
  const midway = new Vector3(), first = new Vector3(), second = new Vector3(), fold = new Vector3();
  /** Two bones and a hinge. The end moves to meet what the limb can really reach. */
  function limb(from: Vector3, to: Vector3, l1: number, l2: number, upper: Group, lower: Group, joint: Group, kneelike: boolean) {
    a.subVectors(to, from);
    const reach = MathUtils.clamp(a.length(), Math.abs(l1 - l2) + .06, (l1 + l2) * .9985);
    a.normalize();
    to.copy(from).addScaledVector(a, reach);
    const along = (l1 * l1 - l2 * l2 + reach * reach) / (2 * reach);
    pole.addScaledVector(a, -pole.dot(a)).normalize();
    midway.copy(from).addScaledVector(a, along).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
    first.subVectors(midway, from).normalize();
    second.subVectors(to, midway).normalize();
    // A knee faces its pole. An elbow points at it, so its shells face the other way.
    fold.copy(pole).multiplyScalar(kneelike ? 1 : -1);
    aim(upper, from, first, fold);
    aim(lower, midway, second, fold);
    aim(joint, midway, tip.addVectors(first, second), fold);
  }

  const ankleLift = (rotation: Quaternion) => {
    // Lowest point of three real wheels under any lean, so a skate never floats or sinks.
    let low = 1;
    a.copy(X).applyQuaternion(rotation);
    const drop = WHEEL * Math.sqrt(Math.max(0, 1 - a.y * a.y)) * .92 + .0035;
    for (const z of WHEELS) low = Math.min(low, b.set(0, AXLE, z).applyQuaternion(rotation).y - drop);
    return -low;
  };
  function moveLeg(leg: typeof rightLeg, x: number, z: number, yaw: number, pitch: number, edge: number, lift: number, roll: number, slot: number) {
    q.setFromAxisAngle(Y, yaw * leg.side).multiply(r.setFromAxisAngle(X, pitch)).multiply(r.setFromAxisAngle(c.set(0, 0, 1), edge * leg.side));
    leg.ankle.set(x, ankleLift(q) + lift, z);
    leg.hip.set(leg.side * .078, 0, -.006).applyMatrix4(pelvis.matrix);
    pole.set(sin(yaw * leg.side) * .28 + leg.side * .05, .12, 1);
    limb(leg.hip, leg.ankle, THIGH, SHIN, leg.thigh, leg.shin, leg.knee, true);
    leg.foot.matrix.compose(leg.ankle, q, one);
    leg.spin += (roll + (z - leg.last)) / WHEEL;
    leg.last = z;
    for (let i = 0; i < 3; i++) {
      m.makeRotationX(leg.spin + i * .7).setPosition(0, AXLE, WHEELS[i]).premultiply(leg.foot.matrix);
      tyres.setMatrixAt(slot * 3 + i, m);
      hubs.setMatrixAt(slot * 3 + i, m);
    }
  }
  const bend = (angle: number) => n.makeRotationX(-angle);
  function moveHand(arm: typeof leftArm, curl: number, index: number, pinch: number, slot: number) {
    aim(arm.hand, arm.wrist, fingers, palm);
    for (let i = 0; i < 5; i++) {
      const thumb = i === 4;
      const s = arm.side, size = thumb ? 1.12 : [1, 1.07, 1, .82][i];
      const width = thumb ? .0100 : .0090 - .0005 * i;
      if (thumb) {
        // Swings from open, beside the palm, across to meet the first finger.
        const k = Math.max(pinch, limit(curl - .45) * .55);
        fingers.set(s * mix(.80, -.10, k), mix(-.60, -.84, k), mix(.24, .56, k)).normalize();
        q.setFromUnitVectors(a.set(0, -1, 0), fingers);
        m.compose(b.set(s * .027, -.022, .006), q, one);
      } else {
        const spread = (1.5 - i) * s;
        m.makeRotationZ(spread * mix(.075, .015, limit(curl))).setPosition(spread * .0168, -.080 + .003 * Math.abs(i - 1.2), .001);
      }
      m.premultiply(arm.hand.matrix);
      const amount = thumb ? (.10 + .20 * curl) * (1 - .8 * pinch) : i === 0 ? index : curl * (1 + .10 * (i - 1)) + .03 * i;
      for (let j = 0; j < 3; j++) {
        const length = [.036, .027, .022][j] * size;
        if (!thumb || j > 0) m.multiply(bend(amount * [1, .95, .62][j]));
        n.copy(m).scale(scale.set(width * (1 - .09 * j), length, width * (1 - .09 * j)));
        digits.setMatrixAt(slot * 15 + i * 3 + j, n);
        m.multiply(n.makeTranslation(0, -length, 0));
      }
    }
  }

  let phase = 0, previous: Mood = 'idle', stride = 0, cadence = .10, speed = 0, headX = 0, headZ = 0, turned = REST.yaw, sway = 0, fresh = true;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, dt = live ? f.dt : 0;
    const snap = fresh || dt <= 0;
    const ease = (half: number) => snap ? 1 : 1 - Math.pow(.5, dt / half);
    const t = live ? f.time : 0;
    if (previous !== f.mood) phase = 0;
    previous = f.mood;
    phase = live && f.dt > 0 ? phase + dt : Math.max(phase, 5);
    const voice = live ? f.voice : .4 * w.speaking;
    const wait = w['needs-you'], yes = w.approved, away = w.unbound;
    const here = smooth(f.presence, 0, 1);
    root.visible = f.presence > .001;
    shared.dusk.value = f.night;

    // Blend the written poses, then let a second, slower ease give the machine its weight.
    const k = ease(.115);
    for (const channel of CHANNELS) {
      let sum = 0;
      for (const mood of MOODS) sum += w[mood] * POSES[mood][channel];
      goal[channel] = sum;
      pose[channel] += (sum - pose[channel]) * k;
    }

    // Travel: turn into the direction of motion and skate. Heading follows a smoothed vector so
    // a change of direction becomes a carve through the front.
    const velocity = live ? Math.hypot(f.travel.x, f.travel.z) : 0;
    const steer = ease(.13);
    headX += ((live ? f.travel.x : 0) - headX) * steer;
    headZ += ((live ? f.travel.z : 0) - headZ) * steer;
    speed += (Math.min(1, velocity * 2.1) - speed) * ease(.17);
    const skating = Math.max(speed, smooth(away, .25, 1), .85 * (1 - here));
    stride += (skating - stride) * ease(.10);
    cadence += dt * (.42 + .30 * Math.min(1.4, velocity) + .10 * away) * smooth(stride, .02, .3);
    const beatPhase = live ? cadence : .53;
    let heading = Math.atan2(headX, headZ + .10) - pose.yaw;
    heading -= 2 * pi * Math.round(heading / (2 * pi));
    const course = pose.yaw + heading * speed + .34 * away * sin(t * .43) - .55 * (1 - here);
    turned += (course - turned) * ease(.09);
    const carve = MathUtils.clamp((course - turned) * .55, -.14, .14);
    sway += (carve - sway) * ease(.12);

    stroke(beatPhase, rightStroke);
    stroke(beatPhase + .5, leftStroke);
    const swing = sin((beatPhase - .06) * 2 * pi);
    const idle = w.idle * (1 - stride), still = 1 - stride;
    const breath = sin(t * 1.35);
    // Rocking on the wheels: both skates roll under a body that stays nearly in place.
    const rock = (.020 * w.idle + .007 * w.listening + .008 * w.speaking + .006 * yes + .010 * w.thinking * sin(t * .7)) * sin(t * 1.12) * still;
    const settle = live ? Math.exp(-phase * 2.6) * sin(phase * 8.5) : 0;

    // Hips and spine
    figure.position.set(-.50 * (1 - here), 0, 0);
    figure.rotation.set(0, turned, 0);
    const brake = wait * settle * .045;
    const hips = mix(pose.hy, .884 + .014 * cos(beatPhase * 4 * pi), stride);
    const lean = mix(pose.pitch, .45, stride * (1 - .45 * Math.max(wait, w.listening, w.speaking, yes))) - brake * 2.2;
    pelvis.position.set(pose.hx + .036 * swing * stride, hips + .005 * breath - .020 * f.beat * (yes + .5 * w.listening), mix(pose.hz, -.045, stride) - rock * .30 + brake);
    pelvis.rotation.set(lean * .62, .08 * swing * stride, .045 * swing * stride - sway * .55, 'YXZ');
    chest.rotation.set(lean * .38 + .010 * breath - .02 * voice, pose.twist - .16 * swing * stride + .10 * w.speaking * sin(t * 1.9), pose.side - .035 * swing * stride + .012 * sin(t * .9), 'YXZ');
    pelvis.updateMatrix();
    chest.updateMatrix();
    chestMatrix.multiplyMatrices(pelvis.matrix, chest.matrix);

    // Rudder. It answers the gaze and stays level while the spine pitches under it.
    const attend = .30 * w.idle + .85 * w.listening + .65 * w.speaking + .45 * wait + .15 * w.thinking;
    const phrase = live ? Math.max(0, sin(t * 2.3 - 1.1)) ** 5 : .3;
    const tossTime = live ? (t % 4.6) / 1.05 : .5;
    const toss = tossTime < 1 ? 4 * tossTime * (1 - tossTime) : 0;
    const flight = toss * idle * (live ? .105 : 0);
    neck.rotation.set(-lean * .30, 0, 0);
    head.rotation.set(
      -lean * .66 + pose.headPitch * (1 - .6 * stride) + f.look.pitch * attend + .15 * phrase * w.speaking - .9 * flight + .10 * f.beat * yes + .018 * sin(t * .83),
      pose.headYaw + f.look.yaw * attend + .10 * w.idle * sin(t * .51) + .07 * w.thinking * sin(t * .9) - sway * 1.3 * stride,
      pose.headRoll + .045 * w.thinking * sin(t * 1.1) + .03 * w.listening * breath - .05 * swing * stride, 'YXZ');

    // Skates
    const roll = (live ? velocity * speed + .62 * away * (1 - speed) + .5 * (1 - here) : 0) * dt;
    const scissor = .030 * idle * sin(t * .56);
    moveLeg(rightLeg, mix(pose.rx, -rightStroke.x, stride), mix(pose.rz + rock, rightStroke.z, stride), mix(pose.ry, .10 * rightStroke.edge, stride),
      mix(pose.rp, rightStroke.pitch, stride), mix(pose.re, rightStroke.edge, stride), rightStroke.lift * stride, roll, 0);
    moveLeg(leftLeg, mix(pose.lx, leftStroke.x, stride), mix(pose.lz + rock + scissor, leftStroke.z, stride), mix(pose.ly, .10 * leftStroke.edge, stride),
      mix(pose.lp, leftStroke.pitch, stride), mix(pose.le, leftStroke.edge, stride), leftStroke.lift * stride, roll, 1);
    tyres.instanceMatrix.needsUpdate = hubs.instanceMatrix.needsUpdate = true;

    // Folio: under the arm, or brought round to be opened.
    const show = smooth(pose.folio, 0, 1);
    const act = live ? phase : 5;
    const drop = smooth(act, .50, .95), press = smooth(act, 1.0, 1.42);
    const open = yes * smooth(act, .05, .45) * (1 - press);
    tucked.setFromAxisAngle(X, -lean * .55 - .02).multiply(q.setFromAxisAngle(Y, -pi / 2));
    shown.setFromAxisAngle(X, -.34 - lean * .5);
    a.set(-.1475, .125, .050).lerp(b.set(-.055, .125, .205), show);
    a.x -= .05 * sin(pi * show);
    a.z += .058 * open;
    folio.position.copy(a.applyMatrix4(chestMatrix));
    r.setFromRotationMatrix(chestMatrix);
    folio.quaternion.copy(r).multiply(tucked.slerp(shown, show));
    folio.updateMatrix();
    flap.rotation.x = -3.3 * open - .02 * press * settle;

    rightArm.shoulder.set(-.156, .318, 0).applyMatrix4(chestMatrix);
    rightArm.wrist.set(mix(-.030, -.150, show), mix(-.066, -.118, show), mix(.042, .012, show)).applyMatrix4(folio.matrix);
    pole.set(-.75, -.15 - .5 * show, -1 + .5 * show);
    limb(rightArm.shoulder, rightArm.wrist, UPPER, FORE, rightArm.upper, rightArm.fore, rightArm.elbow, false);
    fingers.set(mix(.86, .97, show), mix(-.46, .06, show), mix(-.16, -.02, show)).transformDirection(folio.matrix);
    palm.set(0, mix(.10, 1, show), mix(-1, -.10, show)).transformDirection(folio.matrix);
    moveHand(rightArm, mix(.62, .22, show), mix(.44, .18, show), 0, 0);

    // The catching arm
    const reachOut = live ? sin(t * 1.55) : .35;
    const wrist = leftArm.wrist.set(pose.ax, pose.ay, pose.az);
    wrist.y += .006 * breath + pelvis.position.y - pose.hy;
    // Dip before the throw, give a little on the catch.
    const give = live ? bell((tossTime - 1.06) / .11) + .8 * bell((tossTime + .02) / .09) + .8 * bell((tossTime - 4.36) / .09) : 0;
    wrist.y -= .018 * give * idle;
    wrist.x += w.speaking * .044 * reachOut;
    wrist.y += w.speaking * (.062 * (1 - reachOut * reachOut) - .025 + .018 * voice);
    wrist.z += w.speaking * .030 * reachOut + .006 * wait * sin(t * 1.7);
    wrist.z -= (.05 * swing + .035) * stride * (1 - away);
    wrist.z += .16 * swing * away;
    wrist.y += .05 * Math.abs(swing) * away;
    const dropping = yes * (1 - press);
    if (dropping > .001) {
      // Above the open mouth, then down into it.
      a.set(.120, FH / 2 + mix(.165, .058, drop), .016).applyMatrix4(folio.matrix);
      wrist.lerp(a, dropping);
    }
    fingers.set(pose.fx + .32 * w.speaking * reachOut, pose.fy, pose.fz).lerp(a.set(-.50, -.85, .10), dropping);
    palm.set(pose.nx, pose.ny, pose.nz).lerp(a.set(-.75, .50, -.30), dropping);
    leftArm.shoulder.set(.156, .318, 0).applyMatrix4(chestMatrix);
    pole.set(.62 - .2 * w.thinking, -1, -.42).lerp(a.set(1, -.55, .35), dropping);
    limb(leftArm.shoulder, wrist, UPPER, FORE, leftArm.upper, leftArm.fore, leftArm.elbow, false);
    const pinch = Math.max(pose.pinch, dropping);
    const catching = live ? .22 * bell((tossTime - 1.02) / .13) * idle : 0;
    const roam = live ? .10 * w.thinking * sin(t * 2.4) : 0;
    moveHand(leftArm, mix(pose.curl, .85, dropping) + catching, mix(pose.index, .50, dropping) + catching + roam, pinch, 1);
    digits.instanceMatrix.needsUpdate = true;

    // Capsule: caught in the air above the palm, or held between finger and thumb.
    const cup = a.set(0, -.070, .012).applyMatrix4(leftArm.hand.matrix);
    pinchAt.set(.021, -.117, .066).applyMatrix4(leftArm.hand.matrix);
    cup.y += pose.hover + flight + (.006 * sin(t * 2.1)) * (1 - pinch);
    capsule.position.copy(cup.lerp(pinchAt, smooth(pinch, 0, 1)));
// In the hand it lies across the two fingertips and rolls between them.
    m.extractRotation(leftArm.hand.matrix);
    q.setFromRotationMatrix(m).multiply(r.setFromAxisAngle(c.set(0, 0, 1), -pi / 2)).multiply(r.setFromAxisAngle(Y, live ? 1.5 * w.thinking * sin(t * 2.4) : 0));
    r.setFromAxisAngle(c.set(.92, 0, .39), (live ? smooth(tossTime, 0, 1) * 2 * pi * idle : 0) + .14);
    capsule.quaternion.copy(r).slerp(q, smooth(pinch, 0, 1));
    const held = 1 - yes * drop;
    capsule.scale.setScalar(Math.max(.0001, held * (1 + .24 * wait)));
    capsule.visible = held > .02;

    // Light. Amber waits, mint confirms; the rudder repeats whichever is true.
    const pulse = live ? .5 + .5 * sin(t * 2.7) : .7;
    tint.copy(champagne).lerp(amber, wait).lerp(mint, yes);
    gold.emissive.copy(tint);
    gold.emissiveIntensity = .05 + .10 * f.night + wait * (.28 + .22 * pulse) + .75 * yes;
    capsuleGlow.position.copy(capsule.position);
    capsuleGlow.material.color.copy(tint);
    capsuleGlow.material.opacity = here * held * (.10 + .12 * f.night + .16 * toss * idle + wait * (.42 + .20 * pulse) + .5 * yes);
    capsuleGlow.scale.setScalar(.15 + .13 * wait + .06 * yes);
    line.emissive.copy(hot).lerp(tint, .85 * Math.max(wait, yes));
    line.emissiveIntensity = (1.15 + .35 * f.night + .75 * voice + .35 * w.listening + .5 * f.beat) * (1 - .45 * away);
    trail.scale.x = 1 + .30 * voice;
    keel.emissive.copy(tint);
    keel.emissiveIntensity = .10 + .30 * f.night + .75 * w.listening + .9 * voice + .5 * wait + .4 * yes;
    halo.material.color.copy(tint);
    halo.material.opacity = here * (.07 + .17 * f.night + .10 * voice + .05 * w.listening) * (1 - .5 * away);
    seal.emissiveIntensity = yes * press * (1.0 + .35 * pulse);
    sealGlow.material.opacity = yes * press * (.07 + .07 * f.night + .03 * pulse);
    wake.emissive.copy(tint);
    wake.emissiveIntensity = .45 + .45 * f.night + .5 * stride;
    shared.edge.value.copy(champagne).lerp(tint, .5);

    // The entrance: leading edge first, out of a line of light at the left.
    shared.gate.value = f.presence >= .8 ? -2 : mix(.56, -.68, smooth(f.presence, 0, .72));
    fresh = false;
  } };
}
