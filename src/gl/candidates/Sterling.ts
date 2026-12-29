import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute,
  Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, finish, glow, glowTexture, type Candidate, type Mood } from './kit';

const { sin, cos, PI, abs, max, min, tanh, sqrt } = Math;
/** 0 before a, 1 after b, smooth between. */
const step = (a: number, b: number, v: number) => {
  const k = max(0, min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
/** Rises over a..b, holds, falls over c..d. */
const hold = (a: number, b: number, c: number, d: number, v: number) => step(a, b, v) * (1 - step(c, d, v));
const sides = [-1, 1];
type Point = [number, number, number];
const bulb = (x: number, y: number, z: number) => new SphereGeometry(1, 32, 16).scale(x, y, z);
const wire = (r: number, t: number) => new TorusGeometry(r, t, 8, 48);
const cord = (r: number, points: Point[], steps = 30) =>
  new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), steps, r, 8);
function part(parent: Group, x = 0, y = 0, z = 0) {
  const node = new Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

// Each articulated piece gets one draw per finish. All the profiles share indexed topology.
function workshop() {
  const batches = new Map<Group, Map<Material, BufferGeometry[]>>();
  function fit(node: Group, material: Material, ...pieces: BufferGeometry[]) {
    let batch = batches.get(node);
    if (!batch) batches.set(node, batch = new Map());
    let list = batch.get(material);
    if (!list) batch.set(material, list = []);
    for (const g of pieces) {
      g.deleteAttribute('uv');
      list.push(g);
    }
  }
  function assemble() {
    for (const [node, batch] of batches) {
      for (const [mat, pieces] of batch) node.add(new Mesh(mergeGeometries(pieces), mat));
    }
    batches.clear();
  }
  return { fit, assemble };
}

function loft(rows: number, n: number, sample: (row: number, angle: number) => Point) {
  const points: number[] = [], faces: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < n; j++) {
      points.push(...sample(i, j * PI * 2 / n));
      if (!i) continue;
      const a = i * n + j, b = i * n + (j + 1) % n;
      faces.push(a - n, b - n, a, b - n, b, a);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

type Section = [height: number, width: number, depth?: number, z?: number, x?: number];
function turn(rows: Section[], n = 48) {
  return loft(rows.length, n, (i, a) => {
    const [y, w, d = w, z = 0, x = 0] = rows[i];
    return [x + w * sin(a), y, z + d * cos(a)];
  });
}

// A pinched four-point star like the one on Pilot's breastplate.
function star(r: number) {
  return loft(5, 64, (i, a) => {
    const k = r * [0, .91, 1, .84, 0][i] / (1 + 1.7 * abs(sin(2 * a)));
    return [k * sin(a), -k * cos(a), r * [-.12, -.05, .04, .15, .26][i]];
  });
}

// The shells are drawn as a few measured rows; a centripetal spline through them keeps the
// outline round in profile without moving a row or overshooting a rolled edge.
type Row = [number, number, number?];
function smooth(rows: Row[], per = 4) {
  const at = (i: number): [number, number, number] => {
    const n = rows.length - 1, k = max(0, i < 0 ? 0 : i > n ? n : i);
    const [z, r, bend = 0] = rows[k];
    if (k === i) return [z, r, bend];
    // Past a pole the profile comes back down the other side; past a hem it runs straight on.
    const [z1, r1, b1 = 0] = rows[i < 0 ? 1 : n - 1];
    return r === 0 ? [z1, -r1, b1] : [2 * z - z1, 2 * r - r1, 2 * bend - b1];
  };
  const gap = (a: number[], b: number[]) => max(1e-4, Math.hypot(a[0] - b[0], (a[1] - b[1]) * .25) ** .5);
  const out: Row[] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const t1 = gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d);
    for (let j = 0; j < per; j++) {
      const t = t1 + (t2 - t1) * j / per;
      out.push([0, 1, 2].map(k => {
        const p = (a[k] * (t1 - t) + b[k] * t) / t1;
        const q = (b[k] * (t2 - t) + c[k] * (t - t1)) / (t2 - t1);
        const r = (c[k] * (t3 - t) + d[k] * (t - t2)) / (t3 - t2);
        return ((p * (t2 - t) + q * t) / t2 * (t2 - t) + (q * (t3 - t) + r * (t - t1)) / (t3 - t1) * (t - t1)) / (t2 - t1);
      }) as Row);
    }
  }
  out.push(rows[rows.length - 1]);
  return out;
}

// The chin narrows, the forehead sweeps back, and the glass returns under a brass lip.
function mask(rows: [number, number, number?][]) {
  return loft(rows.length, 80, (i, a) => {
    const [z, scale, bend = 0] = rows[i];
    const x = scale * .166 * sin(a) * (1 - .125 * cos(a));
    const y = scale * (-.192 * cos(a) + .021 * cos(2 * a) + .012 * cos(3 * a));
    return [x, y, z - bend * x * x];
  });
}

function eyes() {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: {
      tint: { value: new Color(TONE.light) }, gaze: { value: new Vector2() },
      size: { value: new Vector2() }, smile: { value: 0 }, arch: { value: 0 }, power: { value: 1 },
      brow: { value: new Vector2() }, slant: { value: 0 }, mouth: { value: new Vector2() },
    },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 tint;
      uniform vec2 gaze, size, brow, mouth;
      uniform float smile, arch, power, slant;
      float pill(vec2 q, vec2 h) {
        float r = min(h.x,h.y);
        q = abs(q) - h + r;
        return length(max(q,0.)) + min(0., max(q.x,q.y)) - r;
      }
      float lit(float d) { return 1. - smoothstep(-.0004,.65*fwidth(d) + .0004,d); }
      void main() {
        vec2 v = p - gaze;
        float s = sign(v.x);
        // A raised brow does most of a butler's talking.
        vec2 b = vec2(abs(v.x) - .051, p.y - gaze.y*.6 - .057 - (s < 0. ? brow.x : brow.y));
        b.y += slant*b.x + b.x*b.x*9.;
        float line = lit(pill(b, vec2(.021,.0033)))*.8;
        vec2 m = p - vec2(gaze.x*.8, gaze.y*.6 - .064);
        line += mouth.x*lit(pill(m, vec2(.015 + .008*mouth.y, .0026 + .0105*mouth.y)))*.92;
        v.x = abs(v.x) - .051;
        v.y -= arch*s*.009 + smile*(.008 - .015*min(1.,pow(abs(v.x)/.026,2.)));
        vec2 h = size*vec2(1.,1. + arch*s*.36);
        float r = min(h.x,h.y);
        vec2 q = abs(v) - h + r;
        float d = length(max(q,0.)) + min(0., max(q.x,q.y)) - r;
        float aa = max(.0003,.65*fwidth(d));
        float core = 1. - smoothstep(-aa,aa,d);
        gl_FragColor = vec4(power*tint*(.86*core + line + .19*exp(-max(0.,d)*98.)),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Swallowtails are hollow-looking curved blades. From the back the inner edges
// almost meet at the waist, then open out like the nib of a fountain pen.
function blade(u: number, a: number): Point {
  const width = (.069 + .048 * sin(PI * u)) * (1 - u ** 1.45);
  const x = .061 + .105 * sin(PI * u) - .019 * u;
  const z = -.029 - .244 * u * u + .047 * sin(PI * 2 * u);
  const lateral = width * sin(a);
  return [x + lateral, .002 - .742 * u, z + lateral * (.76 - .9 * u) +
    (.06 - .043 * u) * (1 - u ** 5) * cos(a) - lateral ** 2 * 2.25];
}

// Front panels are sampled directly off the curved dinner jacket.
const jacket: Section[] = [
  [-.076, 0], [-.069, .086, .065], [-.044, .129, .094], [-.018, .138, .105],
  [.018, .133, .11], [.068, .135, .113], [.134, .149, .121], [.197, .18, .134],
  [.271, .224, .147], [.322, .254, .15], [.364, .265, .143], [.391, .255, .133],
  [.414, .228, .121], [.437, .167, .103], [.457, .091, .084], [.463, 0],
];
function front(y: number, x: number, lift = 0): Point {
  let i = 1;
  while (i < jacket.length - 1 && y > jacket[i][0]) i++;
  const [a, w, d = 0] = jacket[i - 1], [b, W, D = 0] = jacket[i];
  const k = (y - a) / (b - a);
  return [x, y, (d + k * (D - d)) * Math.sqrt(max(0, 1 - (x / (w + k * (W - w))) ** 2)) + lift];
}

function facing(rows: Point[], lift: number) {
  return loft(rows.length, 40, (i, a) => {
    const [y, x0, x1] = rows[i];
    return front(y, (x0 + x1 + (x1 - x0) * sin(a)) * .5, lift + .006 * cos(a));
  });
}

// ── Sleeves ───────────────────────────────────────────────────────────────────────────────
// Each arm is two bones and one piece of cloth. The cloth is cut again every frame from the
// shoulder, round a soft elbow, to the cuff, so there is no ball joint and nothing floats.
const RINGS = 34, SIDES = 22;
function tubeMesh(parent: Group, material: Material, sides: number) {
  const g = new BufferGeometry(), faces: number[] = [];
  for (const name of ['position', 'normal']) g.setAttribute(name, new BufferAttribute(new Float32Array(RINGS * sides * 3), 3));
  for (let i = 1; i < RINGS; i++) for (let j = 0; j < sides; j++) {
    const a = i * sides + j, b = i * sides + (j + 1) % sides;
    faces.push(a - sides, a, b - sides, b - sides, a, b);
  }
  g.setIndex(faces);
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  parent.add(mesh);
  return g;
}
function sleeve(parent: Group, cloth: Material, trim: Material) {
  const tube = tubeMesh(parent, cloth, SIDES), seam = tubeMesh(parent, trim, 6);
  const a = new Vector3(), b = new Vector3(), side = new Vector3(), at = new Vector3();
  const along = new Vector3(), out = new Vector3(), n = new Vector3(), q = new Vector3();
  function ring(g: BufferGeometry, i: number, sides: number, r: number, offset: number) {
    const p = g.getAttribute('position'), m = g.getAttribute('normal');
    for (let j = 0; j < sides; j++) {
      const t = j * PI * 2 / sides;
      n.copy(out).multiplyScalar(cos(t)).addScaledVector(side, sin(t));
      q.copy(at).addScaledVector(out, offset).addScaledVector(n, r);
      p.setXYZ(i * sides + j, q.x, q.y, q.z);
      m.setXYZ(i * sides + j, n.x, n.y, n.z);
    }
  }
  return (from: Vector3, elbow: Vector3, to: Vector3) => {
    a.subVectors(elbow, from);
    b.subVectors(to, elbow);
    const upper = a.length(), lower = b.length();
    a.divideScalar(upper);
    b.divideScalar(lower);
    side.crossVectors(b, a);
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
    side.normalize();
    const round = min(.085, upper * .62, lower * .8);
    for (let i = 0; i < RINGS; i++) {
      const u = i / (RINGS - 1);
      if (u < .36) {
        at.copy(from).addScaledVector(a, (upper - round) * u / .36);
        along.copy(a);
      } else if (u > .72) {
        at.copy(elbow).addScaledVector(b, round + (lower - round) * (u - .72) / .28);
        along.copy(b);
      } else {
        const k = (u - .36) / .36;
        at.copy(elbow).addScaledVector(a, -round * (1 - k) ** 2).addScaledVector(b, round * k * k);
        along.copy(a).multiplyScalar(1 - k).addScaledVector(b, k).normalize();
      }
      out.crossVectors(along, side).normalize();
      const cap = u < .13 ? sqrt(max(0, 1 - (1 - u / .13) ** 2)) : 1;
      const r = (.061 - .014 * step(.05, .5, u) - .004 * step(.6, 1, u)) * cap;
      ring(tube, i, SIDES, r, 0);
      ring(seam, i, 6, i && i < RINGS - 1 ? .0031 : 0, r);
    }
    for (const g of [tube, seam]) g.getAttribute('position').needsUpdate = g.getAttribute('normal').needsUpdate = true;
  };
}

// A pose for one arm, in the chest's own space. x runs outward from the centre line, so one
// table serves both arms. The forearm always follows the hand, and the wrist adds its own bend.
interface Reach {
  hand: Point; elbow: Point; palm: Point;
  flex?: number; tilt?: number; curl?: number; point?: number;
}
const UPPER = .215, FORE = .292;
const BEHIND: Reach = { hand: [.045, .075, -.215], elbow: [1, .05, .1], palm: [0, .1, -1], flex: .5, curl: .62 };
/** Right hand first, as he stands: -x, then +x. */
const REACH: Record<Mood, [Reach, Reach]> = {
  // One forearm level across the waistcoat, the other hand behind his back.
  idle: [{ hand: [.075, .118, .212], elbow: [1, -.5, -.35], palm: [0, -.25, -1], curl: .16 }, BEHIND],
  // A hand cupped behind the ear nearest you.
  listening: [BEHIND, { hand: [.292, .575, .03], elbow: [1, -.75, .25], palm: [-.75, 0, .8], flex: -.12, curl: .42, point: .1 }],
  // Chin on knuckle, elbow propped on the other wrist.
  thinking: [
    { hand: [-.03, .13, .222], elbow: [1, -.6, -.3], palm: [0, .5, -1], curl: .85 },
    { hand: [.09, .425, .235], elbow: [.7, -1, .3], palm: [-.35, .1, -1], flex: -.28, curl: 1.25, point: .9 },
  ],
  // Both arms open: the floor is his.
  speaking: [
    { hand: [.39, .19, .2], elbow: [.3, -1, -.3], palm: [-.1, 1, .35], flex: .5, curl: .14 },
    { hand: [.35, .29, .26], elbow: [.6, -1, -.3], palm: [-.1, 1, .5], flex: .42, curl: .2 },
  ],
  // The card, held out level, clear of the coat.
  'needs-you': [BEHIND, { hand: [.37, .265, .24], elbow: [.35, -1, -.2], palm: [0, 1, .1], flex: .55, curl: .1 }],
  // A hand on the heart, the other swept out behind the bow.
  approved: [
    { hand: [.105, .262, .2], elbow: [1, -.55, .1], palm: [0, 0, -1], curl: .1 },
    { hand: [.445, .03, -.13], elbow: [.1, -.1, -1], palm: [0, .25, 1], flex: .1, tilt: .5, curl: .08 },
  ],
  // Switched off: the arms simply hang.
  unbound: [
    { hand: [.262, -.128, .05], elbow: [.6, 0, -1], palm: [-1, 0, -.2], curl: .5 },
    { hand: [.262, -.128, .05], elbow: [.6, 0, -1], palm: [-1, 0, -.2], curl: .5 },
  ],
};
/** Into the breast pocket, for the card. */
const POCKET: Reach = { hand: [.072, .285, .212], elbow: [1, -.35, .2], palm: [0, 0, -1], curl: .5 };

// A rounded card, sampled front to back.
function slab(w: number, h: number, rows: [number, number][]) {
  const corner = (v: number) => Math.sign(v) * abs(v) ** .34;
  return loft(rows.length, 72, (i, a) => {
    const [z, inset] = rows[i];
    return [corner(sin(a)) * max(0, w - inset), -corner(cos(a)) * max(0, h - inset), z];
  });
}

export function sterling(): Candidate {
  const root = new Group(), waist = part(root), chest = part(waist), head = part(chest);
  const { fit, assemble } = workshop();
  const ivory = finish(TONE.ceramic, .26, .06, TONE.ceramic, 0);
  const onyx = finish(TONE.graphite, .31, .26);
  // Raking reflected light at night keeps the dark ceramic legible in silhouette.
  const rim = { value: 0 }, champagneRim = { value: new Color(TONE.light) };
  onyx.onBeforeCompile = shader => {
    shader.uniforms.sterlingRim = rim;
    shader.uniforms.sterlingTint = champagneRim;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float sterlingRim; uniform vec3 sterlingTint;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = 1. - abs(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += sterlingTint * sterlingRim * (.035 + pow(max(edge,0.), 2.5));`);
  };
  const satin = finish(TONE.ink, .21, .41);
  const shade = finish(TONE.ceramicShade, .41, .15);
  const bronze = finish(TONE.bronze, .31, .61);
  const gold = finish(TONE.gilt, .22, .7, TONE.brass, 0);
  const lamp = finish(TONE.light, .23, .22, TONE.light);
  const lining = finish(TONE.felt, .42, .08, TONE.felt, 0);
  const glass = finish(TONE.ink, .32, .45);
  glass.envMapIntensity = .31;

  fit(head, ivory, mask(smooth([[-.162, 0], [-.158, .24], [-.14, .49], [-.105, .74, -.4],
    [-.07, .9, -.6], [-.036, .974, -.55], [-.005, 1], [.008, .999], [.012, .97]])),
    mask(smooth([[.024, .97], [.028, .999], [.051, .996, .38], [.086, .965, 1.15],
      [.112, .92, 1.7], [.13, .86, 2], [.134, .816, 2], [.127, .78, 2]])));
  fit(head, onyx, mask([[.006, .978], [.012, .993], [.027, .993], [.033, .983]]),
    mask([[.122, .81, 2], [.14, .805, 2], [.145, .754, 2], [.133, .716, 2]]));
  fit(head, gold, mask([[.013, .99], [.015, 1], [.021, 1], [.023, .99]]),
    mask([[.129, .84, 2], [.135, .832, 2], [.139, .816, 2], [.14, .787, 2], [.134, .775, 2]]));
  const pane = mask([[.135, .756, 2], [.145, .756, 2], [.154, .718, 2], [.161, .644, 2],
    [.169, .51, 2], [.175, .36, 2], [.179, .18, 2], [.18, 0]]);
  const expression = eyes();
  const glyph = new Mesh(pane, expression);
  glyph.position.z = .0008;
  head.add(new Mesh(pane, glass), glyph);
  for (const s of sides) {
    const cap = (g: BufferGeometry) => g.rotateY(s * PI / 2).translate(s * .16, -.036, .018);
    fit(head, bronze, cap(bulb(.049, .058, .021)));
    fit(head, gold, cap(wire(.042, .004).scale(1, 1.15, 1).translate(0, 0, .014)));
    fit(head, ivory, cap(bulb(.036, .042, .013).translate(0, 0, .016)));
    fit(head, lamp, cap(wire(.015, .003).translate(0, 0, .029)));
  }
  for (let i = -1; i <= 1; i++) {
    const x = i * .012;
    fit(head, gold, cord(i ? .003 : .005, [[x, .195, .065], [x, .19, .098],
      [x, .179, .121], [x, .166, .134], [x, .152 + .006 * abs(i), .139]]));
  }
  fit(head, bronze, bulb(.048, .048, .013).translate(0, .013, -.157));
  fit(head, gold, wire(.04, .0035).translate(0, .013, -.165));
  fit(head, lamp, star(.027).rotateY(PI).translate(0, .013, -.17));

  fit(chest, onyx, turn(jacket, 96), turn([[.444, .072], [.49, .069], [.54, .061], [.55, 0]]));
  fit(chest, gold, turn([[.45, .091, .085], [.457, .094, .088], [.466, .093, .086], [.469, .075]]));
  fit(chest, lamp, turn([[.47, .072], [.483, .071], [.485, .069]]));
  fit(chest, ivory, facing([[.092, 0, 0], [.134, -.016, .016], [.197, -.037, .037],
    [.271, -.064, .064], [.322, -.08, .08], [.364, -.092, .092], [.391, -.095, .095],
    [.414, -.085, .085], [.437, -.065, .065], [.449, 0, 0]], .005));

  // Notched lapels with a travelling reflection from the collar to the fastening.
  const trace = new ShaderMaterial({
    uniforms: { mint: { value: new Color(TONE.mint) }, progress: { value: 0 }, level: { value: 0 } },
    transparent: true, depthWrite: false,
    vertexShader: `varying float h;
      void main(){ h = (.425-position.y)/.407;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying float h; uniform vec3 mint; uniform float progress,level;
      void main(){
        float d=progress-h;
        gl_FragColor=vec4(mint*(1.+1.6*exp(-abs(d)*13.)),level*smoothstep(-.05,.01,d));
        #include <colorspace_fragment>
      }`,
  });
  const folds: Point[] = [[.018, .004, .005], [.068, .009, .036], [.134, .023, .075],
    [.197, .042, .106], [.271, .066, .145], [.322, .084, .166], [.351, .091, .18],
    [.357, .093, .135], [.364, .095, .15], [.391, .089, .138], [.414, .079, .108], [.44, .066, .066]];
  for (const s of sides) {
    const path = folds.map(([y, , x]) => front(y, s * x, .012));
    const lapel = part(chest);
    lapel.scale.x = s;
    fit(lapel, satin, facing(folds, .009));
    fit(chest, gold, cord(.0046, path, 64),
      cord(.003, folds.map(([y, x]) => front(y, s * x, .012))));
    fit(chest, trace, cord(.0061, path, 64));
    fit(chest, bronze, cord(.005, [[s * .06, .444, -.076], [s * .191, .397, -.087],
      [s * .209, .324, -.085], [s * .144, .224, -.089], [s * .082, .067, -.089], [s * .079, .009, -.09]]));
    // Raised points of the wing collar, tucked beneath the tie.
    fit(chest, ivory, turn([[.36, 0, 0, .148, s * .045],
      [.393, .026, .009, .141, s * .053], [.419, .033, .012, .124, s * .048],
      [.446, .021, .01, .091, s * .059], [.455, 0, 0, .074, s * .066]], 28));
    fit(chest, gold, cord(.0027, [front(.426, s * .138, .002), front(.414, s * .176, .002),
      front(.391, s * .218, .002), front(.364, s * .248, .002), [s * .261, .35, .024],
      [s * .26, .344, -.013], [s * .245, .334, -.047], [s * .209, .324, -.086]]));
    const tie = turn([[.008, .013, .011], [.029, .019, .017], [.064, .033, .021],
      [.073, .032, .017], [.076, .023, .014], [.077, 0]], 32);
    fit(chest, gold, tie.rotateZ(-s * PI / 2).rotateY(s * .22).translate(0, .4, .16));
    for (const y of [.092, .15]) fit(chest, gold, bulb(.011, .011, .005).translate(...front(y, s * (.08 + .39 * (y - .092)), .004)));
  }
  fit(chest, bronze, bulb(.022, .024, .016).translate(0, .4, .164));
  fit(chest, gold, wire(.018, .003).translate(0, .4, .173));
  for (const y of [.234, .282, .33]) fit(chest, onyx, bulb(.008, .008, .005).translate(...front(y, 0, .011)));
  fit(chest, gold, turn([[-.015, .137, .105], [-.009, .141, .111], [.001, .14, .113], [.006, .133, .109]]));
  fit(chest, bronze, bulb(.045, .045, .016).translate(0, .022, .122));
  fit(chest, gold, wire(.041, .0045).translate(0, .022, .13));
  fit(chest, lamp, star(.034).translate(0, .022, .139));

  // From behind: a centre seam, a half belt on two buttons, and three pressed pleats.
  const back = (y: number, x: number, out = .002): Point => {
    const [, , z] = front(y, x);
    return [x, y, -z - out];
  };
  fit(chest, bronze, cord(.0028, [.43, .39, .32, .24, .16, .08, .02].map(y => back(y, 0))),
    ...sides.map(s => cord(.0022, [.42, .36, .28, .2, .12, .03].map((y, i) => back(y, s * (.055 - .004 * i))))));
  fit(chest, gold, cord(.0042, [-.085, -.05, 0, .05, .085].map(x => back(.052 - x * x * 1.6, x, .005))));
  for (const s of sides) fit(chest, gold, bulb(.014, .014, .007).translate(...back(.044, s * .085, .004)));
  // Three points of a pocket square over the heart, in a brass welt.
  for (const [x, y, k] of [[.158, .298, .9], [.171, .302, .82], [.183, .295, .7]])
    fit(chest, ivory, turn([[-.03, .012, .004], [-.008, .0125, .005], [.012 * k, .006, .004], [.02 * k, 0]], 20)
      .rotateZ(-.12).rotateY(.55).translate(...front(y, x, .004)));
  fit(chest, gold, cord(.0032, [front(.272, .15, .006), front(.276, .176, .006), front(.279, .2, .006)]));

  const tails = sides.map(s => {
    const fin = part(waist);
    fin.scale.x = s;
    fit(fin, onyx, loft(51, 44, (i, a) => blade(1 - i / 50, a)));
    // The turn-back: a russet silk lining, the red of the hall's own benches, on the inner edge.
    fit(fin, lining, loft(43, 28, (i, a) => {
      const u = .02 + (1 - i / 42) * .9, wide = .34 * sin(PI * min(1, u * 1.08)) ** .6;
      const [x, y, z] = blade(u, -1.2 + wide * (1 + sin(a)));
      return [x, y, z + .002 * cos(a) + .001];
    }));
    const piping = (a: number, n = 51) => Array.from({ length: n }, (_, i) => blade(i / 50, a));
    fit(fin, gold, cord(.004, piping(1.43), 56), cord(.004, piping(-1.42), 56));
    fit(fin, bronze, cord(.006, piping(PI, 48), 48));
    fit(fin, gold, cord(.0024, piping(.96, 48), 56), cord(.002, piping(-.93, 47), 56));
    fit(fin, lamp, cord(.003, piping(-1.24, 49), 56));
    return fin;
  });
  const glint = glow(TONE.light, .38);
  waist.add(glint);

  // Dress gloves on turned-back cuffs. Local +Y points to the fingertips, -Z is the open palm.
  // The cuff belongs to the forearm. The glove has its own wrist, and the fingers their own curl.
  const gloves = sides.map(s => {
    const hand = part(chest), mitt = part(hand, 0, -.03);
    hand.matrixAutoUpdate = true;
    mitt.scale.x = -s;
    fit(hand, onyx, turn([[-.171, 0], [-.162, .036], [-.126, .043], [-.082, .047],
      [-.053, .059], [-.047, .058], [-.045, 0]], 32));
    fit(hand, gold, turn([[-.065, .053], [-.061, .058], [-.054, .06], [-.051, .059]], 32),
      wire(.013, .0025).translate(0, -.093, .046));
    fit(hand, lamp, bulb(.009, .009, .003).translate(0, -.093, .046));
    fit(hand, gold, wire(.045, .002).rotateX(PI / 2).translate(0, -.083, 0));
    fit(hand, shade, turn([[-.046, .049], [-.044, .051], [-.022, .05], [-.018, .045], [-.017, 0]], 32));
    const up = (g: BufferGeometry) => g.translate(0, .03, 0);
    fit(mitt, ivory, up(turn([[-.034, 0], [-.025, .033, .023], [-.008, .042, .028],
      [.022, .055, .032], [.045, .054, .029], [.06, .044, .025], [.07, 0]], 32)),
      up(turn([[.001, 0, 0, -.01, -.025], [.019, .023, .02, -.016, -.045],
        [.04, .02, .019, -.03, -.059], [.064, .016, .016, -.043, -.062],
        [.074, .011, .011, -.048, -.059], [.078, 0, 0, -.049, -.057]], 20)),
      // Three raised points on the back of the glove, as on any good pair.
      ...[-1, 0, 1].map(j => up(cord(.0021, [[j * .013, .006, .027], [j * .017, .03, .032], [j * .021, .05, .028]], 10))));
    const curl = part(mitt, 0, .074), index = part(mitt, 0, .074);
    for (let j = -1; j <= 1; j++) {
      const length = .101 - .009 * j * j - .005 * j;
      const finger = turn([[-.008, .008, .012], [0, .017, .025], [.018, .018, .023], [length * .67, .016, .019, -.004],
        [length - .014, .015, .016, -.01], [length - .005, .012, .012, -.014],
        [length, 0, 0, -.016]], 20).translate(j * .034, 0, 0);
      fit(j < 0 ? index : curl, ivory, finger);
    }
    return {
      s, hand, mitt, curl, index, cut: sleeve(chest, onyx, gold),
      shoulder: new Vector3(s * .218, .328, -.012), elbow: new Vector3(), wrist: new Vector3(),
      travel: [new Spring(0, 150, 16), new Spring(0, 150, 16), new Spring(0, 150, 16)],
    };
  });

  // The decision itself: an amber card in a dark bezel, big enough to read from the door.
  const card = part(chest);
  const amber = finish(TONE.gilt, .5, 0, TONE.amber, .1);
  fit(card, onyx, slab(.083, .112, [[-.009, .2], [-.009, .006], [-.006, 0], [.004, 0], [.007, .004], [.007, .2]]));
  fit(card, gold, slab(.083, .112, [[-.003, .001], [-.002, -.0035], [.001, -.0035], [.002, .001]]),
    slab(.083, .112, [[.0068, .012], [.0088, .0128], [.0068, .0136]]));
  fit(card, amber, slab(.083, .112, [[.006, .0125], [.0076, .0132], [.0076, .2]]));
  fit(card, onyx, star(.05).scale(1, 1, .3).translate(0, .026, .0086),
    bulb(.043, .0036, .0016).translate(0, -.045, .0078), bulb(.028, .0036, .0016).translate(-.015, -.064, .0078));
  fit(card, gold, star(.05).scale(1, 1, .3).rotateY(PI).translate(0, 0, -.0095));
  const gleam = glow(TONE.amber, .5);
  gleam.position.z = -.03;
  card.add(gleam);

  // He never touches the floor, so his shadow and his light have to say where it is.
  const flat = (color: number, size: number, additive: boolean) => {
    const m = new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({
      map: glowTexture(), color, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      ...(additive ? { blending: AdditiveBlending } : {}),
    }));
    m.rotation.x = -PI / 2;
    m.position.y = additive ? .009 : .006;
    m.renderOrder = additive ? 2 : 1;
    root.add(m);
    return m;
  };
  const shadow = flat(0x000000, 1.05, false), pool = flat(TONE.light, 1.1, true);
  assemble();

  // The tails are cloth, not blades: they trail, kick and carry a slow ripple to the tips.
  const drapes: Mesh[] = [];
  for (const fin of tails) for (const child of fin.children) {
    const mesh = child as Mesh, p = mesh.geometry.getAttribute('position');
    const bends = [0, 1, 2].map(() => new Float32BufferAttribute(new Float32Array(p.count * 3), 3));
    for (let i = 0; i < p.count; i++) {
      const u = max(0, (.002 - p.getY(i)) / .742);
      bends[0].setX(i, .17 * u * u);
      bends[1].setXYZ(i, 0, .05 * u * u, -.2 * u * u);
      bends[2].setX(i, .045 * u * sin(4.4 * u));
    }
    mesh.geometry.morphAttributes.position = bends;
    mesh.geometry.morphTargetsRelative = true;
    mesh.updateMorphTargets();
    mesh.frustumCulled = false;
    drapes.push(mesh);
  }

  const champagne = new Color(TONE.light), mint = new Color(TONE.mint);
  const turnTo = new Follow(0, .1), nodTo = new Follow(0, .1), gazeX = new Follow(0, .045), gazeY = new Follow(0, .045);
  const mouth = new Follow(0, .035);
  const flare = new Spring(0, 95, 9), stoop = new Spring(0, 105, 12.5), rise = new Spring(0, 130, 13);
  const trailX = new Spring(0, 48, 6), trailZ = new Spring(0, 48, 6), offer = new Spring(0, 190, 14);
  const hand = new Vector3(), pole = new Vector3(), palm = new Vector3(), dir = new Vector3();
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), basis = new Matrix4();
  let age = 9, last: Mood = 'idle';
  const blinks = [2.6, 7.8, 11.9];
  return {
    root,
    update(f) {
      const { weight: w, reduced, presence, night, travel } = f;
      const { idle, listening: hear, thinking: think, 'needs-you': ask, speaking: talk, approved: yes, unbound: off } = w;
      const live = 1 - off, dt = reduced ? 0 : f.dt, t = reduced ? 0 : f.time;
      const beat = reduced ? 0 : f.beat;
      const v = mouth.to(reduced ? .45 * talk : f.voice * talk, dt);
      age = reduced ? 9 : f.mood !== last ? 0 : age + dt;
      last = f.mood;
      const yaw = turnTo.to(f.look.yaw * live, dt), pitch = nodTo.to(f.look.pitch * live, dt);
      const bank = reduced ? 0 : tanh(travel.x), glide = reduced ? 0 : tanh(travel.z);
      const breath = live * sin(1.7 * t), arrive = 1 - presence;

      // Needs you: glance down, reach inside the coat, then present the card and wait.
      const asking = f.mood === 'needs-you' ? ask : 0;
      const pocket = f.mood === 'needs-you' ? hold(0, .1, .24, .4, age) : 0;
      const shown = offer.to(f.mood === 'needs-you' && age > .26 ? 1 : 0, dt);
      const courtesy = asking * hold(.3, .5, .72, 1.1, age);
      // Approved: draw himself up, drop into a full court bow, and recover past upright.
      const glad = f.mood === 'approved' ? yes : 0;
      const wind = glad * hold(0, .1, .13, .24, age), bow = glad * hold(.15, .36, .66, .98, age);

      const bend = stoop.to(.2 * yes - .17 * wind + .47 * bow + .1 * ask + .09 * courtesy - .06 * pocket +
        .1 * hear - .045 * think - .035 * talk + .2 * off + .1 * beat * (hear + talk) + .24 * arrive, dt) + .07 * glide;
      const lift = rise.to(.034 * wind - .03 * bow + .012 * talk + .01 * ask + .016 * hear - .075 * off, dt);
      const spread = flare.to(.17 * yes - .1 * wind + .2 * bow + .045 * ask + .06 * talk + .012 * idle - .075 * off - .03 * think, dt);
      const swing = trailX.to(-.9 * bank + .22 * think - .16 * hear + .3 * beat * (hear - think), dt);
      const kick = trailZ.to(.75 * glide + .5 * bow - .4 * wind + .25 * ask - .75 * off + .1 * talk, dt);

      waist.visible = presence > .001;
      // He opens from the star at his waist: the tails fall last.
      waist.scale.setScalar(presence * (1 + .31 * arrive));
      waist.position.set(.012 * idle, .894 + .012 * breath + .012 * v + lift + (reduced ? 0 : .012 * tanh(travel.y)),
        .03 * ask - .16 * bend);
      waist.rotation.set(0, yaw * .4 + .1 * idle - .16 * hear + .06 * think + .12 * talk * sin(1.15 * t) - .1 * ask - arrive * .86,
        .03 * idle - .11 * bank, 'YXZ');
      chest.rotation.set(bend, -.06 * idle + .1 * pocket, -.1 * hear + .05 * think - .035 * idle - .05 * bank, 'YXZ');
      chest.scale.set(1 - .004 * breath, 1 + .006 * breath, 1 + .012 * breath);

      head.position.set(.012 * hear, .657 + .006 * breath - .05 * off + .016 * hear + .012 * wind, .018 + .026 * hear - .02 * off);
      const chin = .5 * pitch + .42 * off - .1 * think + .1 * hear - .55 * bend * live * (1 - yes) + .16 * yes - .12 * wind + .1 * bow +
        .34 * pocket + .1 * courtesy + .24 * arrive - .05 * v + .03 * talk * sin(2.3 * t);
      head.rotation.set(chin, yaw * .46 - .06 * idle + .12 * think + .24 * hear - .1 * talk * sin(1.15 * t + .5) + .2 * pocket + .05 * ask,
        -.3 * hear + .19 * think - .07 * ask + .03 * idle + .02 * breath + .05 * talk * sin(1.7 * t), 'YXZ');

      for (let i = 0; i < 2; i++) {
        const s = sides[i], fin = tails[i];
        fin.scale.y = 1 - .74 * arrive;
        fin.rotation.set(.05 * glide + .24 * spread, 0, s * (spread - .052 * arrive) - .06 * bank);
      }
      const ripple = live * (.5 + abs(swing)) * sin(2.1 * t);
      for (let i = 0; i < drapes.length; i++) {
        const bends = drapes[i].morphTargetInfluences!, s = i < drapes.length / 2 ? -1 : 1;
        bends[0] = s * swing;
        bends[1] = kick;
        bends[2] = s * ripple + (s > 0 ? .4 * live * sin(2.1 * t + .9) : 0) - .5 * off;
      }

      const u = expression.uniforms;
      let blink = 0;
      if (!reduced) for (let i = 0; i < blinks.length; i++) blink = max(blink, 1 - abs(t % 13.1 - blinks[i]) * 10);
      blink = max(blink, .9 * hold(0, .05, .07, .15, age) * (1 - idle));
      u.size.value.set(.015 + .005 * hear + .004 * think + .012 * yes + .003 * ask,
        (.034 + .009 * hear - .017 * think - .027 * yes - .031 * off + .005 * ask - .006 * v) * (1 - .93 * blink));
      u.gaze.value.set(gazeX.to(.034 * f.look.yaw * live + .008 * think + .012 * pocket, dt),
        gazeY.to(-.05 * f.look.pitch * live + .017 * think - .012 * yes - .03 * pocket - .012 * off, dt) + .004);
      u.smile.value = yes + .16 * talk;
      u.arch.value = .75 * think;
      u.brow.value.set(.003 * v + .009 * hear + .006 * ask - .004 * think - .004 * off + .006 * yes,
        .003 * v + .009 * hear + .006 * ask + .021 * think - .004 * off + .006 * yes);
      u.slant.value = .34 * ask + .16 * hear + .1 * talk - .12 * think + .2 * yes;
      u.mouth.value.set(talk, v);
      u.power.value = live * (.94 + .14 * beat + .1 * v) + .05 * off;

      const tint = lamp.emissive.copy(champagne).lerp(mint, yes);
      lamp.color.copy(tint);
      u.tint.value.copy(tint);
      lamp.emissiveIntensity = live * (1.1 + .67 * night + v);
      ivory.emissiveIntensity = live * night * .2;
      rim.value = live * (.009 + .06 * night);
      gold.emissiveIntensity = live * night * .42;
      lining.emissiveIntensity = live * night * .35;
      const hem = waist.position.y - .737 * (1 - .74 * arrive);
      glint.position.set(.17 * swing, (-.737 + .05 * kick + .1 * spread) * tails[0].scale.y, -.274 - .2 * kick - .2 * spread);
      glint.material.color.copy(tint);
      glint.material.opacity = live * (.72 + .4 * night + .22 * beat + .2 * v);
      shadow.material.opacity = presence * (.5 - .22 * night);
      shadow.position.set(0, .006, -.09);
      shadow.scale.setScalar(.74 + .5 * spread + .3 * max(0, hem - .14));
      pool.material.color.copy(tint);
      pool.material.opacity = presence * live * (.07 + .27 * night + .08 * beat);
      pool.position.set(glint.position.x, .009, glint.position.z);

      trace.uniforms.progress.value = (age - .12) * 1.9;
      trace.uniforms.level.value = yes;

      for (let i = 0; i < 2; i++) {
        const g = gloves[i], { s } = g;
        let flex = 0, tilt = 0, curl = 0, point = 0;
        hand.set(0, 0, 0);
        pole.set(0, 0, 0);
        palm.set(0, 0, 0);
        for (let m = -1; m < MOODS.length; m++) {
          const grab = i ? pocket : 0;
          const a = m < 0 ? grab : w[MOODS[m]] * (1 - grab), k = m < 0 ? POCKET : REACH[MOODS[m]][i];
          if (a < 1e-5) continue;
          hand.x += a * k.hand[0]; hand.y += a * k.hand[1]; hand.z += a * k.hand[2];
          pole.x += a * k.elbow[0]; pole.y += a * k.elbow[1]; pole.z += a * k.elbow[2];
          palm.x += a * k.palm[0]; palm.y += a * k.palm[1]; palm.z += a * k.palm[2];
          flex += a * (k.flex ?? 0); tilt += a * (k.tilt ?? 0);
          curl += a * (k.curl ?? 0); point += a * (k.point ?? 0);
        }
        // Speaking is a conversation between the hands: one makes the point, the other agrees.
        const phrase = talk * sin(1.9 * t + i * 2.2);
        hand.x += .03 * phrase + .02 * v * talk - .05 * wind + .03 * bow * i;
        hand.y += .04 * phrase + .075 * v * (i ? .6 : 1) + .006 * breath + .045 * wind + i * (.05 * bow + .02 * courtesy);
        hand.z += .03 * v - .05 * bow * i;
        if (i) hand.y += think * .008 * sin(2.4 * t);
        // Keep the glove outside the coat on its way from back to front.
        const near = 1 - step(.44, .54, hand.y);
        const wide = .2 + .1 * step(0, .32, hand.y), r = Math.hypot(hand.x / wide, hand.z / .185);
        if (r < 1 && near > 0) {
          if (abs(hand.x) < .02) hand.x = .02;
          const k = 1 + near * (min(4, 1 / max(.05, Math.hypot(hand.x / wide, hand.z / .185))) - 1);
          hand.x *= k;
          hand.z *= k;
        }
        const lag = s * bank * .05;
        hand.set(s * (g.travel[0].to(hand.x, dt) - lag), g.travel[1].to(hand.y, dt), g.travel[2].to(hand.z, dt) - .05 * glide);
        pole.x *= s;
        palm.x *= s;
        // Two bones.
        dir.subVectors(hand, g.shoulder);
        let d = dir.length();
        dir.divideScalar(d);
        if (d > UPPER + FORE - .004) hand.copy(g.shoulder).addScaledVector(dir, d = UPPER + FORE - .004);
        pole.addScaledVector(dir, -pole.dot(dir)).normalize();
        const along = (UPPER * UPPER - FORE * FORE + d * d) / (2 * d);
        g.elbow.copy(g.shoulder).addScaledVector(dir, along).addScaledVector(pole, sqrt(max(0, UPPER * UPPER - along * along)));
        Y.subVectors(hand, g.elbow).normalize();
        Z.copy(palm).addScaledVector(Y, -palm.dot(Y)).normalize().negate();
        X.crossVectors(Y, Z);
        g.hand.position.copy(hand);
        g.hand.quaternion.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
        g.wrist.copy(hand).addScaledVector(Y, -.12);
        g.cut(g.shoulder, g.elbow, g.wrist);
        g.mitt.rotation.set(flex + .1 * v * talk + .12 * phrase - .2 * wind, 0, -s * tilt);
        g.curl.rotation.x = -curl - .1 * phrase;
        g.index.rotation.x = -curl * (1 - point) + .06 * phrase;
      }

      card.visible = shown > .02;
      const palmSide = gloves[1].hand.position;
      card.position.set(palmSide.x + .035, palmSide.y + .085 + .115 * shown + .007 * sin(2.2 * t), palmSide.z + .05);
      card.scale.setScalar(max(.001, shown));
      card.rotation.set(-bend - .06, .1 - 1.5 * (1 - min(1, shown)) + .1 * sin(1.3 * t), -.04);
      amber.emissiveIntensity = .12 + .75 * night;
      gleam.material.opacity = min(1, shown) * (.3 + .4 * night + .1 * sin(2.2 * t));
    },
  };
}
