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

// A broad little gumdrop with a low brow, full cheeks and a shallow bridge.
function helmet(rows: [number, number, number?][]) {
  return loft(rows.length, 96, (i, a) => {
    const [z, k, bend = 0] = rows[i];
    const x = k * .316 * sin(a) * (1 + .09 * cos(a));
    const y = k * (-.237 * cos(a) + .029 * cos(2 * a) + .021 * cos(3 * a));
    return [x, y, z - x * x * bend];
  });
}

function face() {
  return new ShaderMaterial({
    blending: AdditiveBlending, transparent: true, depthWrite: false,
    uniforms: {
      tint: { value: new Color(TONE.light) }, level: { value: 1 },
      size: { value: new Vector2() }, look: { value: new Vector2() },
      smile: { value: 0 }, squint: { value: 0 }, blush: { value: 0 }, mouth: { value: new Vector2() },
    },
    vertexShader: `
      varying vec2 xy;
      void main(){
        xy=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 xy;
      uniform vec2 look, size, mouth;
      uniform vec3 tint;
      uniform float level, smile, squint, blush;
      void main(){
        vec2 p=xy-look;
        float s=sign(p.x);
        p.x=abs(p.x)-.103;
        vec2 cheek=p-vec2(.056,-.052);
        p.y-=squint*s*.014 + smile*(.018-.036*pow(min(1.,abs(p.x)/.045),2.));
        vec2 h=size*vec2(1.,1.+s*squint*.39);
        float r=min(h.x,h.y);
        vec2 q=abs(p)-h+r;
        float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r;
        float aa=max(.0004,.68*fwidth(d));
        float ink=1.-smoothstep(-aa,aa,d);
        float shine=exp(-max(d,0.)*70.);
        // A small open mouth, only while he has the floor.
        vec2 m=xy-vec2(look.x*.8,look.y*.7-.078);
        vec2 g=vec2(.017+.012*mouth.y,.004+.021*mouth.y);
        m.y-=.26*m.x*m.x/g.x;
        float w=min(g.x,g.y);
        vec2 e=abs(m)-g+w;
        float o=length(max(e,0.))+min(max(e.x,e.y),0.)-w;
        ink+=mouth.x*(1.-smoothstep(-aa,aa,o));
        float rosy=exp(-dot(cheek,cheek*vec2(940.,4200.)));
        gl_FragColor=vec4(tint*level*(ink*(.77+1.6*p.y)+.19*shine+.53*blush*rosy),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// A pleated silk wing, its turned gold edge returning into the knot.
function silk(u: number, a: number): Point {
  const roll = Math.sqrt(max(0, 1 - (max(0, u - .82) / .18) ** 2));
  const y = (.018 + .053 * u) * sin(a) * roll;
  const depth = .015 + .021 * sin(u * PI) + .003 * u;
  return [.012 + .162 * u, y + .008 * u,
    depth * cos(a) * roll * (1 - .37 * Math.exp(-y * y * 1800)) - .034 * u * u];
}

// ── Sleeves ───────────────────────────────────────────────────────────────────────────────
// Each arm is two rubber bones and one piece of cloth. The cloth is cut again every frame from the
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
    const round = min(.07, upper * .7, lower * .8);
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
      const r = (.066 - .012 * step(.05, .6, u) + .006 * step(.7, 1, u)) * cap;
      ring(tube, i, SIDES, r, 0);
      ring(seam, i, 6, i && i < RINGS - 1 ? .0031 : 0, r);
    }
    for (const g of [tube, seam]) g.getAttribute('position').needsUpdate = g.getAttribute('normal').needsUpdate = true;
  };
}

// A pose for one arm, in the coat's own space. x runs outward from the centre line, so one
// table serves both arms. The forearm follows the hand, and stretches: he is a cartoon.
interface Reach {
  hand: Point; elbow: Point; palm: Point;
  flex?: number; curl?: number; fan?: number; point?: number;
}
const UPPER = .105, FORE = .135;
/** Ready for anything: arms at his sides, hands flicked out like a penguin's. */
const READY: Reach = { hand: [.238, .085, .035], elbow: [.4, -.2, -1], palm: [-.1, -1, .15], flex: .95, curl: .1, fan: .12 };
/** -x, then +x. */
const REACH: Record<Mood, [Reach, Reach]> = {
  idle: [READY, READY],
  // A hand like a dish, right behind the ear.
  listening: [READY, { hand: [.415, .37, .04], elbow: [1, -1, -.1], palm: [-1, 0, .55], flex: -.75, curl: .28, fan: -.03 }],
  // One finger tapping the edge of the visor, the other hand behind his back.
  thinking: [
    { hand: [.215, .272, .272], elbow: [.7, -1, .15], palm: [-.8, 0, -1], flex: -.95, curl: 1.5, point: .97 },
    { hand: [.035, .13, -.2], elbow: [1, -.1, -.6], palm: [0, 0, 1], flex: -.8, curl: .35 },
  ],
  // An announcement: one arm flung wide, the other hand on the lapel.
  speaking: [
    { hand: [.405, .3, .13], elbow: [.2, -1, -.2], palm: [.1, .6, 1], flex: .35, curl: .05, fan: .22 },
    { hand: [.105, .15, .195], elbow: [1, -.7, .1], palm: [0, 0, -1], curl: .3 },
  ],
  // The decision, carried high on a tray. One arm behind the back. Not a wobble.
  'needs-you': [
    { hand: [.035, .13, -.2], elbow: [1, -.1, -.6], palm: [0, 0, 1], flex: -.8, curl: .35 },
    { hand: [.405, .465, .03], elbow: [1, -.35, -.2], palm: [-.2, 0, 1], flex: 1.25, curl: -.05, fan: .2 },
  ],
  // Hooray.
  approved: [
    { hand: [.415, .47, .05], elbow: [1, -.3, 0], palm: [0, 0, 1], flex: .2, curl: 0, fan: .3 },
    { hand: [.415, .47, .05], elbow: [1, -.3, 0], palm: [0, 0, 1], flex: .2, curl: 0, fan: .3 },
  ],
  // Put down, like a toy at the end of the day.
  unbound: [
    { hand: [.25, .05, .07], elbow: [1, .3, -.6], palm: [.3, 0, -1], flex: 1.25, curl: .1 },
    { hand: [.25, .05, .07], elbow: [1, .3, -.6], palm: [.3, 0, -1], flex: 1.25, curl: .1 },
  ],
};
/** Both hands to the bow tie. "Ahem." */
const TIE: Reach = { hand: [.182, .215, .232], elbow: [1, -.35, -.1], palm: [-.2, -.2, -1], curl: .75 };
/** Behind his back, for the tray. */
const FETCH: Reach = { hand: [.13, .1, -.215], elbow: [1, 0, .1], palm: [0, 0, 1], curl: .4 };

// A rounded card, sampled front to back.
function slab(w: number, h: number, rows: [number, number][]) {
  const corner = (v: number) => Math.sign(v) * abs(v) ** .34;
  return loft(rows.length, 72, (i, a) => {
    const [z, inset] = rows[i];
    return [corner(sin(a)) * max(0, w - inset), -corner(cos(a)) * max(0, h - inset), z];
  });
}

/** A soft finger: rooted in the palm, a touch fuller at the pad, properly round at the tip. */
function digit(length: number, root: number, pad: number) {
  const rows: Section[] = [[-.034, 0], [-.032, root * .7], [-.016, root], [length * .4, (root + pad) / 2], [length - pad, pad]];
  for (let i = 1; i <= 7; i++) {
    const a = i / 7 * PI / 2;
    rows.push([length - pad + pad * sin(a), i === 7 ? 0 : pad * cos(a), i === 7 ? 0 : pad * cos(a) * .96]);
  }
  return turn(rows, 32);
}

export function pip(): Candidate {
  const { fit, assemble } = workshop();
  const root = new Group(), shoes = part(root), hips = part(shoes, 0, .183);
  const coat = part(hips), head = part(coat), tie = part(coat, 0, .258, .172);
  const ivory = finish(TONE.ceramic, .27, .055, TONE.ceramic, 0);
  const cream = finish(TONE.ceramicShade, .36, .12);
  const ink = finish(TONE.ink, .32, .24);
  // By night the coat keeps a thin champagne edge, so the black never fills in flat.
  const rim = { value: 0 }, rimTint = { value: new Color(TONE.light) };
  ink.onBeforeCompile = shader => {
    shader.uniforms.pipRim = rim;
    shader.uniforms.pipTint = rimTint;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float pipRim; uniform vec3 pipTint;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += pipTint * pipRim * (.02 + pow(max(1. - abs(dot(normal, normalize(vViewPosition))), 0.), 2.6));`);
  };
  const patent = finish(TONE.graphite, .19, .38);
  const felt = finish(TONE.felt, .4, .13, TONE.felt, 0);
  const gilt = finish(TONE.gilt, .25, .68, TONE.brass, 0);
  const bronze = finish(TONE.bronze, .32, .54);
  const walnut = finish(TONE.walnut, .44, .06, TONE.walnut, 0);
  const lamp = finish(TONE.light, .24, .2, TONE.light);
  const glass = finish(TONE.ink, .42, .5);
  glass.envMapIntensity = .275;

  fit(head, ivory, helmet(smooth([[-.222, 0], [-.216, .32], [-.195, .57, -.09], [-.164, .75, -.21],
    [-.117, .884, -.3], [-.069, .968, -.29], [-.024, .999, -.17], [.006, 1], [.012, .97]])),
    helmet(smooth([[.027, .975], [.033, 1], [.059, .997, .15], [.104, .974, .34],
      [.148, .934, .53], [.173, .89, .61], [.179, .858, .63], [.173, .814, .63]])));
  fit(head, ink, helmet([[.004, .98], [.009, .996], [.031, .996], [.036, .985]]),
    helmet([[.168, .843, .63], [.189, .821, .64], [.189, .782, .64], [.169, .75, .64]]));
  fit(head, gilt, helmet([[.012, .994], [.015, 1], [.024, 1], [.026, .995]]),
    helmet([[.17, .875, .61], [.179, .865, .62], [.185, .852, .63], [.186, .824, .64], [.18, .81, .64]]));
  const glassSurface = helmet([[.177, .784, .64], [.191, .789, .64], [.205, .768, .64],
    [.217, .705, .64], [.229, .57, .64], [.237, .415, .64], [.243, .23, .64], [.246, 0]]);
  const eyes = face(), lights = new Mesh(glassSurface, eyes);
  lights.position.z = .001;
  head.add(new Mesh(glassSurface, glass), lights);

  for (const s of sides) {
    const side = (g: BufferGeometry) => g.rotateY(s * PI / 2).translate(.302 * s, -.045, .024);
    fit(head, bronze, side(bulb(.074, .074, .036)));
    fit(head, gilt, side(wire(.061, .007).translate(0, 0, .022)));
    fit(head, ivory, side(bulb(.053, .053, .021).translate(0, 0, .026)));
    fit(head, lamp, side(wire(.024, .004).translate(0, 0, .045)));
  }
  fit(head, cream, bulb(.084, .084, .012).translate(0, .015, -.218));
  fit(head, gilt, wire(.076, .005).translate(0, .015, -.222));
  fit(head, bronze, bulb(.042, .042, .009).translate(0, .015, -.228));
  fit(head, lamp, star(.031).rotateY(PI).translate(0, .015, -.237));

  // The lintel of Pilot's arch becomes a tiny swept forelock.
  const quiff = part(head, 0, .211, .119);
  fit(quiff, gilt, turn([[-.025, 0], [-.012, .027, .025], [.014, .033, .028, -.008, .004],
    [.043, .026, .022, -.022, .021], [.061, .017, .014, -.031, .046],
    [.071, .009, .009, -.036, .069], [.075, 0, 0, -.04, .087]], 36));
  fit(head, gilt, cord(.005, [[-.017, .202, .137], [-.019, .19, .166], [-.015, .174, .181]]),
    cord(.005, [[.017, .202, .137], [.019, .19, .166], [.015, .174, .181]]));

  // A concertina collar bridges the coat and head, even on the high note.
  fit(coat, ink, turn([[.278, .076], [.36, .071], [.39, .052], [.397, 0]]));
  for (const y of [.298, .323, .348]) {
    fit(coat, gilt, wire(.072, .005).rotateX(PI / 2).translate(0, y, 0));
  }
  fit(coat, lamp, turn([[.302, .072], [.314, .072]]));
  // A cutaway dinner jacket over a small, round belly.
  fit(coat, ink, turn([[-.035, 0], [-.03, .092, .081], [-.018, .135, .117], [.005, .163, .138],
    [.043, .174, .148], [.089, .172, .151], [.148, .159, .147], [.192, .161, .142],
    [.226, .177, .135], [.253, .168, .123], [.278, .136, .104], [.291, .079, .08], [.295, 0]], 64));
  fit(coat, ivory, turn([[.084, 0, 0, .148], [.12, .026, .007, .148],
    [.169, .054, .013, .139], [.21, .078, .018, .128], [.254, .096, .022, .111], [.28, 0, 0, .09]]));
  fit(coat, gilt, turn([[.269, .124, .102], [.282, .128, .1], [.287, .119, .097], [.292, 0]]));
  const tails = sides.map(s => {
    const tail = part(coat, s * .075, .111, -.092);
    tail.scale.x = s;
    fit(tail, ink, turn([[-.246, 0, 0, -.094, .084], [-.239, .021, .009, -.091, .081],
      [-.204, .047, .02, -.064, .067], [-.119, .078, .033, -.036, .03],
      [-.021, .076, .03, -.017, .006], [.043, .061, .02], [.06, 0]]));
    fit(tail, gilt, cord(.0035, [[.082, -.243, -.094], [.105, -.224, -.08],
      [.12, -.18, -.052], [.108, -.119, -.036], [.081, -.021, -.017]]));
    // The two back buttons anchor a gold half belt across the centre seam.
    fit(coat, gilt, bulb(.015, .015, .008).translate(.068 * s, .137, -.136),
      cord(.003, [[0, .13, -.152], [.036 * s, .131, -.148], [.068 * s, .137, -.136]]));
    fit(tail, bronze, cord(.0034, [[.072, -.235, -.096], [.029, -.17, -.081],
      [.005, -.107, -.066], [-.025, -.023, -.042]]));
    fit(coat, patent, turn([[.071, 0, 0, .149, s * .008], [.132, .023, .011, .143, s * .047],
      [.183, .032, .013, .127, s * .078], [.209, .035, .013, .111, s * .1],
      [.218, .018, .012, .119, s * .09], [.239, .031, .011, .102, s * .099],
      [.269, 0, 0, .086, s * .089]]));
    fit(coat, gilt, cord(.004, [[0, .065, .153], [s * .069, .132, .141],
      [s * .134, .209, .112], [s * .109, .218, .118], [s * .129, .24, .102], [s * .091, .269, .086]]));
    for (const y of [.04, .099]) {
      fit(coat, gilt, bulb(.017, .017, .008).translate(.075 * s, y, .136));
      fit(coat, bronze, wire(.011, .0016).translate(.075 * s, y, .142));
    }
    return tail;
  });

  const wings = sides.map(s => {
    const wing = part(tie);
    wing.scale.x = s;
    fit(wing, felt, loft(33, 32, (i, a) => silk(i / 32, -a)));
    const edging: Point[] = [];
    for (let j = 0; j <= 24; j++) edging.push(silk(j / 24, PI / 2));
    for (let j = 23; j >= 0; j--) edging.push(silk(j / 24, -PI / 2));
    fit(wing, gilt, cord(.0045, edging, 64));
    return wing;
  });
  fit(tie, bronze, bulb(.047, .047, .031));
  fit(tie, gilt, wire(.041, .0055).translate(0, 0, .016));
  fit(tie, lamp, star(.033).translate(0, 0, .031));
  const flash = glow(TONE.light, .2);
  flash.position.z = .04;
  tie.add(flash);

  // White spats fastened over patent leather. The sole projects past the toe.
  const boots = sides.map(s => {
    const boot = part(shoes, s * .094);
    // Stacked walnut soles, for when he puts his feet up.
    fit(boot, walnut, turn([[.006, 0], [.006, .073, .111, .029], [.011, .08, .12, .029],
      [.021, .081, .122, .029], [.026, .077, .118, .029], [.027, 0]]));
    fit(boot, gilt, turn([[.02, .08, .12, .029], [.023, .082, .123, .029], [.027, .081, .122, .029], [.029, .077, .117, .029]]));
    fit(boot, patent, turn([[.025, .079, .118, .029], [.039, .082, .121, .031],
      [.061, .079, .117, .032], [.08, .071, .103, .027], [.097, .063, .078, .012], [.114, .05], [.12, 0]]));
    fit(boot, ivory, turn([[.077, .062, .083, -.008], [.09, .069, .086, -.006],
      [.12, .065, .074, -.01], [.159, .062, .066, -.01], [.18, .055, .061, -.01], [.195, .053, .057, -.013], [.25, .05, .053, -.016], [.268, .034, .037, -.017], [.275, 0]]));
    fit(boot, gilt, star(.034).rotateX(PI / 2).translate(0, .005, .045));
    fit(boot, gilt, bulb(.009, .009, .008).translate(.061 * s, .123, .008));
    return boot;
  });

  // Cartoon gloves: three fat fingers and a thumb, large enough to act with from across a hall.
  // Local +Y points to the fingertips, -Z is the open palm.
  const arms = sides.map(s => {
    const hand = part(coat), mitt = part(hand, 0, -.02);
    mitt.scale.x = -s;
    fit(hand, ink, turn([[-.1, 0], [-.095, .05], [-.078, .057], [-.05, .066], [-.043, .063], [-.041, 0]], 36));
    fit(hand, gilt, turn([[-.062, .062], [-.058, .067], [-.048, .068], [-.044, .06]], 36),
      bulb(.012, .012, .006).translate(0, -.079, .058));
    fit(hand, cream, turn([[-.046, .057], [-.041, .061], [-.018, .06], [-.012, .05], [-.01, 0]], 36));
    fit(mitt, ivory, turn([[-.012, 0], [-.004, .044, .042], [.018, .064, .053], [.048, .076, .056],
      [.076, .077, .052], [.097, .064, .044], [.108, .036, .03], [.112, 0]], 44),
      digit(.086, .029, .0285).rotateX(-.35).rotateZ(.92).translate(-.045, .032, -.012));
    for (const j of [-1, 0, 1]) fit(mitt, cream, cord(.0024, [[j * .02, .03, .053], [j * .025, .055, .056], [j * .029, .08, .05]], 12));
    const fingers = [-1, 0, 1].map(j => {
      const finger = part(mitt, j * .046, .092 - .012 * j * j, 0);
      fit(finger, ivory, digit(.082 - .009 * j * j, .0285, .0285));
      return finger;
    });
    return {
      s, hand, mitt, fingers, cut: sleeve(coat, ink, gilt),
      shoulder: new Vector3(s * .138, .222, -.004), elbow: new Vector3(), wrist: new Vector3(),
      travel: [new Spring(0, 190, 15), new Spring(0, 190, 15), new Spring(0, 190, 15)],
    };
  });

  // A brass tray with a walnut bed, and the decision standing on it.
  const tray = part(coat);
  fit(tray, gilt, turn([[-.006, 0], [-.006, .075], [0, .1], [.012, .128], [.017, .134], [.02, .133], [.017, .127], [.007, .104], [.004, .1]], 64),
    turn([[-.02, 0], [-.02, .03], [-.012, .034], [-.004, .028]], 36));
  fit(tray, walnut, turn([[.002, .105], [.0055, .102], [.0055, 0]], 64));
  const card = part(tray, 0, .128);
  const amber = finish(TONE.gilt, .5, 0, TONE.amber, .1);
  const [w, h] = [.078, .104];
  fit(card, patent, slab(w, h, [[-.009, .2], [-.009, .006], [-.006, 0], [.004, 0], [.007, .004], [.007, .2]]));
  fit(card, gilt, slab(w, h, [[-.003, .001], [-.002, -.0035], [.001, -.0035], [.002, .001]]),
    star(.046).scale(1, 1, .3).rotateY(PI).translate(0, 0, -.0095));
  fit(card, amber, slab(w, h, [[.006, .0115], [.0076, .0122], [.0076, .2]]));
  fit(card, patent, star(.047).scale(1, 1, .3).translate(0, .024, .0086),
    bulb(.04, .0036, .0016).translate(0, -.042, .0078), bulb(.026, .0036, .0016).translate(-.014, -.06, .0078));
  const gleam = glow(TONE.amber, .5);
  gleam.position.z = -.03;
  card.add(gleam);

  const flat = (color: number, size: number, additive: boolean) => {
    const m = new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({
      map: glowTexture(), color, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      ...(additive ? { blending: AdditiveBlending } : {}),
    }));
    m.rotation.x = -PI / 2;
    m.position.y = additive ? .008 : .005;
    m.renderOrder = additive ? 2 : 1;
    root.add(m);
    return m;
  };
  const shadow = flat(0x000000, .92, false), pool = flat(TONE.light, 1.25, true);
  assemble();

  const bounce = new Spring(0, 174, 13), perk = new Spring(0, 120, 8), flap = new Spring(0, 80, 7);
  const sway = new Spring(0, 90, 9), tip = new Spring(0, 95, 6), pop = new Spring(0, 230, 15);
  const yaw = new Follow(0, .074), pitch = new Follow(0, .063), eyeX = new Follow(0, .04), eyeY = new Follow(0, .04);
  const mouth = new Follow(0, .03);
  const mint = new Color(TONE.mint), gold = new Color(TONE.light);
  const hand = new Vector3(), pole = new Vector3(), palm = new Vector3(), dir = new Vector3();
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), basis = new Matrix4();
  const blinks = [2.2, 5.9, 6.25, 10.4];
  let age = 9, last: Mood = 'idle';
  return {
    root,
    update(f) {
      const { weight: w, presence, reduced, night } = f;
      const { idle, listening: hear, thinking: think, speaking: talk, 'needs-you': ask, approved: yes, unbound: off } = w;
      const dt = reduced ? 0 : f.dt, t = reduced ? 0 : f.time, beat = reduced ? 0 : f.beat;
      const live = 1 - off, v = mouth.to(reduced ? talk * .6 : f.voice * talk, dt);
      const turn = yaw.to(f.look.yaw * live, dt), nod = pitch.to(f.look.pitch * live, dt);
      const speed = reduced ? 0 : tanh(Math.hypot(f.travel.x, f.travel.z) * 2);
      const bank = reduced ? 0 : tanh(f.travel.x), lean = reduced ? 0 : tanh(f.travel.z);
      const rock = sin(2.6 * t) * idle * (1 - speed), march = speed * sin(14 * t);
      age = reduced ? 9 : f.mood !== last ? 0 : age + dt;
      last = f.mood;

      // Speaking: both hands to the bow tie first. "Ahem."
      const fix = f.mood === 'speaking' ? hold(0, .12, .46, .62, age) : 0;
      // Needs you: duck, whip the tray out from behind his back, up on his toes, and hold.
      const fetch = f.mood === 'needs-you' ? hold(0, .08, .17, .3, age) : 0;
      const served = pop.to(f.mood === 'needs-you' && age > .17 ? 1 : 0, dt);
      const toes = ask * (1 - fetch) * step(.15, .45, age);
      // Approved: crouch, spring, hang, land in a heap, and keep bouncing.
      const glad = f.mood === 'approved' ? yes : 0;
      const crouch = glad * hold(0, .08, .11, .19, age), land = glad * hold(.63, .69, .73, .92, age);
      const jump = glad * max(0, 1 - ((age - .4) / .245) ** 2);
      const jig = glad * step(.95, 1.2, age) * abs(sin(6.4 * t));
      const bow = .57 * beat * idle;
      const squeeze = bounce.to(.03 * rock + .06 * toes - .13 * fetch + .1 * v - .06 * fix + .1 * jump - .24 * crouch - .22 * land +
        .05 * jig + .05 * hear - .04 * think - .06 * off, dt);
      const spring = perk.to(.32 * hear + .35 * ask + .4 * yes - .6 * off + .4 * v - .5 * fix + .5 * jump - .6 * land - .5 * fetch + .25 * rock, dt);
      const swing = sway.to(-.9 * bank + .3 * hear - .35 * think + .25 * rock + .35 * jig, dt);
      const air = flap.to(.6 * jump - .3 * crouch + .3 * speed + .22 * fetch + .1 * toes, dt);

      const away = 1 - presence, sit = step(0, 1, off);
      shoes.visible = presence > .001;
      // Wind out of a curtsey. The wide shoes land before the head springs up.
      const open = presence * (1 + .42 * away);
      shoes.scale.set(open, open * (1 - .32 * away), open);
      shoes.position.set(0, presence * (.17 * jump + .03 * jig + .009 * abs(march)), -.09 * sit);
      shoes.rotation.set(0, turn * .3 - .1 * hear + .1 * think + .08 * talk - .12 * ask + away * 1.52, .04 * hear - .03 * think);
      hips.scale.set(1 - .34 * squeeze, 1 + squeeze, 1 - .34 * squeeze);
      hips.position.set(.012 * rock - .02 * hear, .183 + .04 * toes + .012 * hear + .02 * jump - .148 * sit, -.112 * bow);
      coat.rotation.set(.68 * bow + .24 * away + .16 * hear - .05 * toes + .2 * fetch + .1 * think - .1 * talk * (1 - fix) - .06 * v + .05 * fix +
        .24 * land - .1 * jump + .14 * off + .1 * lean,
        .16 * talk * (1 - fix) - .14 * hear + .1 * think + .3 * fetch,
        -.12 * hear + .13 * think + .05 * rock + .08 * talk * (1 - fix) + .04 * toes - .104 * bank + .07 * glad * sin(6.4 * t) * step(.95, 1.2, age), 'YXZ');
      head.position.set(-.012 * hear, .517 + .02 * hear + .014 * v + .014 * toes - .05 * sit - .02 * land + .006 * sin(2.6 * t) * live * (1 - .8 * ask),
        .016 - .022 * bow + .03 * sit);
      head.rotation.set(.48 * nod - .1 * hear - .05 * toes + .03 * rock - .16 * away + .3 * sit + .42 * bow - .1 * v * talk + .2 * fix + .2 * fetch +
        .16 * land - .16 * jump - .12 * think,
        .48 * turn + .05 * think + .22 * hear + .1 * talk * sin(1.4 * t) * (1 - fix) + .12 * toes + .25 * fetch,
        -.2 * hear + .2 * think + .06 * talk * sin(2.1 * t) - .08 * toes + .16 * sit + .1 * glad * sin(6.4 * t + .7) * step(.95, 1.2, age), 'YXZ');
      quiff.rotation.set(.25 * spring, 0, -.42 * spring - .3 * swing + think * .24 * sin(2.4 * t));
      tie.rotation.set(0, 0, .32 * fix * sin(age * 26) + .05 * rock - .06 * think - .06 * hear);

      const u = eyes.uniforms;
      let blink = 0;
      if (!reduced) for (let i = 0; i < blinks.length; i++) blink = max(blink, 1 - abs(t % 12.7 - blinks[i]) * 10);
      blink = max(blink, .95 * hold(0, .04, .07, .15, age) * (1 - idle), fix * step(.16, .24, age)) * (1 - yes);
      u.size.value.set(.033 + .01 * hear + .006 * think + .02 * yes + .004 * ask,
        (.055 + .017 * hear + .015 * ask - .026 * think - .042 * yes - .051 * off - .008 * v) * (1 - .93 * blink));
      u.look.value.set(eyeX.to(.068 * f.look.yaw * live + .036 * think + .05 * fetch, dt),
        eyeY.to(-.065 * f.look.pitch * live + .032 * think + .012 * hear + .012 * talk - .03 * fetch - .02 * off, dt) - .008);
      u.smile.value = yes + .2 * talk + .11 * idle;
      u.squint.value = -.5 * think;
      u.blush.value = live * (.17 + .3 * ask + .7 * yes);
      u.mouth.value.set(talk * (1 - fix), v);
      u.level.value = live * (.96 + .22 * beat + .1 * v) + .05 * off;

      const tint = lamp.emissive.copy(gold).lerp(mint, yes);
      u.tint.value.copy(tint);
      lamp.color.copy(tint);
      lamp.emissiveIntensity = live * (1.25 + .73 * night + .72 * beat + v);
      flash.material.color.copy(tint);
      flash.material.opacity = live * (.32 + .34 * night + .7 * v + .29 * beat);
      rim.value = live * night * .075;
      ivory.emissiveIntensity = live * night * .2;
      felt.emissiveIntensity = live * night * .46;
      walnut.emissiveIntensity = live * night * .3;
      gilt.emissiveIntensity = live * night * .41;
      amber.emissiveIntensity = .12 + .75 * night;
      const height = .17 * jump + .03 * jig;
      shadow.material.opacity = presence * (.95 - .4 * night) * (1 - 2.2 * height);
      shadow.position.set(0, .005, .02 + .05 * sit);
      shadow.scale.setScalar(presence * (.84 + 1.3 * height + .3 * sit));
      pool.material.color.copy(tint);
      pool.material.opacity = presence * live * (.05 + .2 * night + .1 * beat + .12 * yes);

      for (let i = 0; i < 2; i++) {
        const s = sides[i], foot = boots[i];
        const skip = max(0, march * s), tap = i ? talk * max(0, sin(4.2 * t)) * .5 * (1 - fix) : 0;
        // On his toes for the tray; legs out in front when he is put away.
        foot.position.set(s * (.094 + .03 * sit + .012 * jump), .012 * max(0, -rock * s) + .048 * skip + .036 * toes + .085 * sit,
          .041 * march * s - .078 * bow - .062 * toes - .05 * jump + .3 * sit);
        foot.rotation.set(.3 * toes + .36 * jump - .14 * skip - .22 * tap - 1.42 * sit - .06 * max(0, rock * s),
          s * (.19 + .1 * think + .1 * hear), -s * (.16 * jump + .1 * sit), 'YXZ');
        tails[i].rotation.set(.11 + .75 * air + .12 * ask + .1 * hear + 0.68 * sit, 0,
          s * (.13 + .12 * yes + .3 * air + .1 * sit) + .22 * swing + .08 * march);
        wings[i].rotation.z = s * (.55 * spring + .1 * fix * sin(age * 26)) + .1 * think - s * .47 * away;

        const g = arms[i];
        let flex = 0, curl = 0, fan = 0, point = 0;
        hand.set(0, 0, 0);
        pole.set(0, 0, 0);
        palm.set(0, 0, 0);
        const busy = i ? max(fix, fetch) : fix, pose = i && fetch > fix ? FETCH : TIE;
        for (let m = -1; m < MOODS.length; m++) {
          const a = m < 0 ? busy : w[MOODS[m]] * (1 - busy), k = m < 0 ? pose : REACH[MOODS[m]][i];
          if (a < 1e-5) continue;
          hand.x += a * k.hand[0]; hand.y += a * k.hand[1]; hand.z += a * k.hand[2];
          pole.x += a * k.elbow[0]; pole.y += a * k.elbow[1]; pole.z += a * k.elbow[2];
          palm.x += a * k.palm[0]; palm.y += a * k.palm[1]; palm.z += a * k.palm[2];
          flex += a * (k.flex ?? 0); curl += a * (k.curl ?? 0); fan += a * (k.fan ?? 0); point += a * (k.point ?? 0);
        }
        const shout = i ? 0 : talk * (1 - fix), wave = glad * step(.95, 1.2, age) * sin(12.8 * t + i * PI);
        hand.x += .02 * shout * sin(1.9 * t) + .012 * fix * sin(age * 26) * s - .06 * crouch;
        hand.y += shout * (.09 * v + .03 * sin(2.3 * t)) + .012 * rock * s - .16 * crouch + .05 * jump - .16 * land + .035 * wave + .05 * speed * march * s;
        hand.z += .03 * march * -s + .03 * v * shout;
        if (!i) hand.y += .012 * think * sin(5 * t) * step(.2, .6, sin(.9 * t));
        const near = 1 - step(.22, .32, hand.y), wide = Math.hypot(hand.x / .2, hand.z / .19);
        if (wide < 1 && near > 0) {
          if (abs(hand.x) < .02) hand.x = .02;
          const k = 1 + near * (min(4, 1 / max(.05, Math.hypot(hand.x / .2, hand.z / .19))) - 1);
          hand.x *= k;
          hand.z *= k;
        }
        hand.set(s * g.travel[0].to(hand.x, dt) - .05 * bank, g.travel[1].to(hand.y, dt), g.travel[2].to(hand.z, dt) - .04 * lean);
        pole.x *= s;
        palm.x *= s;
        dir.subVectors(hand, g.shoulder);
        const d = dir.length(), stretch = max(1, d / (UPPER + FORE) * 1.025);
        const upper = UPPER * stretch, fore = FORE * stretch;
        dir.divideScalar(d);
        pole.addScaledVector(dir, -pole.dot(dir)).normalize();
        const along = (upper * upper - fore * fore + d * d) / (2 * d);
        g.elbow.copy(g.shoulder).addScaledVector(dir, along).addScaledVector(pole, sqrt(max(0, upper * upper - along * along)));
        Y.subVectors(hand, g.elbow).normalize();
        Z.copy(palm).addScaledVector(Y, -palm.dot(Y)).normalize().negate();
        X.crossVectors(Y, Z);
        g.hand.position.copy(hand);
        g.hand.quaternion.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
        g.wrist.copy(hand).addScaledVector(Y, -.074);
        g.cut(g.shoulder, g.elbow, g.wrist);
        g.mitt.rotation.set(flex + .16 * v * shout, 0, .2 * wave);
        for (let j = 0; j < 3; j++) g.fingers[j].rotation.set(-curl * (j ? 1 : 1 - point), 0, (1 - j) * (.06 + fan + .1 * v * shout));
      }

      // The tray stays level whatever he does, after one honest wobble.
      const carry = arms[1];
      const slop = tip.to(.05 * carry.travel[1].velocity * ask, dt);
      tray.visible = served > .02;
      tray.scale.setScalar(max(.001, served * 1.13));
      tray.position.copy(carry.hand.position).add(dir.set(.01, .052 + .012 * served, -.045));
      tray.rotation.set(-coat.rotation.x + .5 * slop, 0, -coat.rotation.z - .8 * slop);
      card.rotation.set(-.5 * slop, -coat.rotation.y - shoes.rotation.y * .6, 1.1 * slop);
      gleam.material.opacity = min(1, served) * (.3 + .4 * night + .08 * sin(2.2 * t));
    },
  };
}
