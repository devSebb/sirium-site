import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Group,
  MathUtils, Mesh, ShaderMaterial, TubeGeometry, Vector3,
} from 'three';
import { glow, TONE, type Candidate } from '../kit';
import { Engraving } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import type { Gesture, Instrument } from './instrument';
import { perform } from './perform';
import type { Finish } from './projection';
import { sculpt, type Bust } from './sculpt';

type Surf = (u: number, v: number) => Vector3;
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Many thin veneers gathered into one buffer. `flow` lets a free end trail. */
class Batch {
  private p: number[] = [];
  private f: number[] = [];
  private s: number[] = [];
  private i: number[] = [];
  sheet(draw: Surf, cols: number, rows: number, flow: (u: number, v: number) => number = () => 0) {
    const start = this.p.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i / cols, v = j / rows;
      const q = draw(u, v);
      this.p.push(q.x, q.y, q.z);
      this.f.push(flow(u, v));
      this.s.push(u);
      if (i === cols || j === rows) continue;
      const a = start + j * (cols + 1) + i, b = a + cols + 1;
      this.i.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  wire(points: Vector3[], radius: number, flow: (t: number) => number = () => 0) {
    const steps = points.length * 3;
    const tube = new TubeGeometry(new CatmullRomCurve3(points), steps, radius, 5);
    const pos = tube.getAttribute('position'), start = this.p.length / 3;
    for (let k = 0; k < pos.count; k++) {
      this.p.push(pos.getX(k), pos.getY(k), pos.getZ(k));
      this.f.push(flow(Math.floor(k / 6) / steps));
      this.s.push(.5);
    }
    for (const n of tube.index!.array) this.i.push(start + n);
    tube.dispose();
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('rest', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('flow', new BufferAttribute(new Float32Array(this.f), 1));
    g.setAttribute('ply', new BufferAttribute(new Float32Array(this.s), 1));
    g.setIndex(this.i);
    return g;
  }
}

/** A veneer with its two long edges inlaid in gold. */
function leaf(wood: Batch, gilt: Batch, draw: Surf, cols: number, rows: number, wire = .00085,
  flow: (u: number, v: number) => number = () => 0, edges: (0 | 1)[] = [0, 1]) {
  wood.sheet(draw, cols, rows, flow);
  for (const u of edges) {
    gilt.wire(Array.from({ length: rows + 1 }, (_, j) => draw(u, j / rows)), wire, t => flow(u, t));
  }
}

function veneer(m: Finish) {
  const wind = { value: new Vector3() };
  const glint = { value: 0 }, run = { value: -1 };
  const tint = { value: new Color(TONE.mint) };
  const make = (gilt: number, under: number, seams = 0, glowing = false) => new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      toRig: m.shared.toRig, top: m.shared.top, dusk: m.shared.dusk, clock: m.shared.clock,
      voice: m.shared.voice, wind, gilt: { value: gilt }, under: { value: under }, seams: { value: seams },
      glint: glowing ? glint : { value: 0 }, run, tint,
    },
    vertexShader: `
      uniform mat4 toRig;
      uniform vec3 wind;
      uniform float clock;
      attribute vec3 rest;
      attribute float flow, ply;
      varying float grade;
      varying vec3 grain, eye, rig, nrm;
      void main() {
        vec3 q = position;
        float f = flow * flow;
        q += wind * f;
        q.x += .013 * f * sin(clock * 1.7 - flow * 4.);
        q.z += .017 * f * sin(clock * 1.35 - flow * 5. + position.x * 9.);
        grain = rest;
        grade = ply;
        nrm = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(q, 1.);
        rig = (toRig * modelMatrix * vec4(q, 1.)).xyz;
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float top, dusk, gilt, under, seams, glint, run, voice, clock;
      uniform vec3 tint;
      varying vec3 grain, eye, rig, nrm;
      varying float grade;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i+1.), f*f*(3.-2.*f)); }
      void main() {
        if (rig.y > top) discard;
        vec3 v = normalize(eye);
        vec3 n = normalize(cross(dFdx(eye), dFdy(eye)));
        vec3 s = normalize(nrm);
        if (dot(s, v) < 0.) s = -s;
        if (length(nrm) > .01) n = s;
        if (dot(n, v) < 0.) n = -n;
        float facing = clamp(dot(n, v), 0., 1.);
        float rim = pow(1. - facing, 3.);
        float key = max(0., dot(n, normalize(vec3(-.55, .55, .63))));
        float fill = max(0., dot(n, normalize(vec3(.85, .2, .35))));
        float satin = pow(max(0., dot(n, normalize(vec3(-.4, .55, .74)))), 18.);
        float q = atan(grain.x, grain.z + .012) * .12 - grain.y * .11
          + .0016 * sin(grain.y * 23. + grain.x * 11.) + .0006 * sin(grain.y * 67.);
        float g = .5 * noise(q * 120.) + .3 * noise(q * 290.) + .2 * noise(q * 57.);
        g = mix(g, .5, smoothstep(.3, 1.2, fwidth(q * 290.)));
        vec3 wood = mix(vec3(.062, .022, .008), vec3(.2, .082, .028), smoothstep(.25, .75, g));
        wood = mix(wood, mix(vec3(.3, .14, .045), vec3(.52, .28, .09), g), under * (gl_FrontFacing ? 1. : 0.));
        vec3 c = wood * (.42 + .82 * key + .32 * fill) * (.62 + .76 * grade);
        c += vec3(1., .6, .26) * (satin * (.1 + .17 * g) + rim * .42);
        float s1 = grain.y * 4.1 + atan(grain.x, grain.z) * .3183099;
        float d = abs(fract(s1) - .5);
        c *= 1. - seams * .35 * smoothstep(.55, 1., fract(s1));
        c += seams * vec3(.34, .18, .05) * (1. - smoothstep(.004, .004 + fwidth(s1) * 1.4, .5 - d));
        if (gilt > .5) c = vec3(.46, .23, .065) * (.6 + .8 * key) + vec3(1., .76, .4) * (satin * .8 + rim * .6);
        float travel = exp(-pow((grain.x - run) / .025, 2.));
        c += tint * glint * (.22 + .5 * rim + travel * 1.2 + gilt * .5);
        c += vec3(1., .65, .28) * voice * gilt * .25;
        c += vec3(1., .78, .48) * exp(-abs(top - rig.y) * 70.) * 1.5;
        c += dusk * (wood * .22 + vec3(.17, .11, .2) * rim);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  return { wood: make(0, 0, 0), tail: make(0, 1), leg: make(0, 0, 1), gold: make(1, 0),
    fold: make(0, 1, 0, true), foldEdge: make(1, 0, 0, true), wind, glint, run, tint };
}

// Half width, half depth and depth centre of the jacket at each height.
const trunk = [
  [.86, .186, .14, -.004], [.93, .186, .147, -.007], [1.03, .155, .115, -.009], [1.1, .147, .104, -.009],
  [1.18, .157, .114, -.002], [1.29, .179, .131, .006], [1.383, .22, .115, 0], [1.425, .208, .095, -.01],
  [1.455, .15, .08, -.014], [1.49, .07, .066, -.016],
];
/** A point on the jacket. `a` is zero at the sternum and grows toward +X. */
function torso(a: number, y: number, off: number) {
  let k = 0;
  while (k < trunk.length - 2 && y > trunk[k + 1][0]) k++;
  const p = trunk[k], q = trunk[k + 1], t = limit((y - p[0]) / (q[0] - p[0]));
  const w = MathUtils.lerp(p[1], q[1], t) + off, d = MathUtils.lerp(p[2], q[2], t) + off;
  return V(sin(a) * w, y, cos(a) * d + MathUtils.lerp(p[3], q[3], t));
}

function garment(wood: Batch, gilt: Batch) {
  // Overlapping bias strips. Each lifts a little along its lower edge.
  const strap = (a0: number, y0: number, a1: number, y1: number, width: number, off: number) =>
    leaf(wood, gilt, (u, v) => {
      const a = MathUtils.lerp(a0, a1, v);
      const w = width * (.35 + .65 * sin(pi * (.08 + .84 * v)));
      const y = MathUtils.lerp(y0, y1, v * v * (3 - 2 * v)) + (u - .5) * w;
      return torso(a, Math.min(1.475, y), off + .006 * (1 - u));
    }, 4, 30, .0009, undefined, [0]);
  // The overcoat crosses from the hip up over his left shoulder, front and back.
  strap(1.25, 1.01, -1.45, 1.415, .105, .012);
  strap(1.1, 1.12, -1.2, 1.445, .066, .019);
  strap(.62, 1.22, -.8, 1.45, .034, .026);
  strap(1.9, 1.02, 4.5, 1.41, .105, .012);
  strap(1.7, 1.16, 4.2, 1.44, .06, .019);
  strap(-1.2, 1.015, .75, 1.19, .058, .02);
  strap(-pi, 1.075, pi, 1.075, .052, .009);
  // A shoulder yoke in three stepped leaves.
  for (let k = 0; k < 3; k++) for (const side of [-1, 1]) {
    if (side > 0 && k > 0) continue;
    leaf(wood, gilt, (u, v) => {
      const a = side * MathUtils.lerp(.35, 2.75, v);
      const y = 1.458 - k * .024 - u * (.038 + .012 * sin(pi * v));
      return torso(a, y, .022 - k * .002 + u * .012 * sin(pi * v));
    }, 3, 24, .0012, undefined, [1]);
  }
  // Tall open collar: two pointed wings, lowest at the throat.
  for (const side of [-1, 1]) {
    leaf(wood, gilt, (u, v) => {
      const a = side * MathUtils.lerp(.38 + .34 * u, pi, v);
      const rise = .037 + .047 * bell((v - .17) / .2) + .017 * sin(pi * v);
      const r = .078 + u * (.014 + .016 * bell((v - .12) / .18));
      const front = Math.max(0, cos(a)) ** 2;
      return V(sin(a) * r, 1.443 + u * rise - .034 * front, -.018 + cos(a) * (r + .008) + .035 * front * (1 - u));
    }, 7, 30, .0013, undefined, [1]);
    gilt.wire(Array.from({ length: 9 }, (_, j) => {
      const u = j / 8, a = side * (.38 + .34 * u);
      const r = .078 + u * (.014 + .016 * bell(-.12 / .18));
      const front = cos(a) ** 2;
      return V(sin(a) * r, 1.443 + u * (.037 + .047 * bell(-.17 / .2)) - .034 * front,
        -.018 + cos(a) * (r + .008) + .035 * front * (1 - u));
    }), .0013);
  }
}

/** Long leaves from the waist that peel back into swooping points. */
function tails(wood: Batch, gilt: Batch) {
  const tail = (a0: number, a1: number, hem: number, flare: number, sweep: number, lift: number) =>
    leaf(wood, gilt, (u, v) => {
      const narrow = 1 - .62 * v ** 2.2;
      const a = (a0 + a1) / 2 + (u - .5) * (a1 - a0) * narrow + sweep * v * v;
      const r = .022 + .022 * sin(pi * v) + flare * v ** 1.7 + .009 * cos(u * pi * 3) * v;
      const base = torso(a, Math.max(.9, 1.07 - v * .2), r);
      const point = v ** 3 * (.5 - u) * .11 * Math.sign(sweep || 1);
      base.y = MathUtils.lerp(1.07, hem, v) + point + lift * v ** 5;
      return base;
    }, 14, 34, .0017, (_, v) => v);
  tail(-3.35, -1.55, .36, .2, .42, .1);
  tail(1.8, 3.25, .5, .13, -.22, .07);
  tail(-1.65, -.55, .57, .12, -.5, .06);
  tail(.62, 1.75, .71, .075, .3, .025);
}

/** Head millimetres, matched to the engraved face. */
function place(b: Bust, pen: Engraving, a: number, v: number, lift: number) {
  const arc = Math.abs(a);
  const front = limit((cos(a) + .24) / 1.06);
  const line = 82 + 19 * bell((arc - pi) / .7) + 114 * front + 47 * bell((arc - 1.55) / .35)
    + 13 * bell((arc - .9) / .22) + 9 * sin(a * 2.1 + .4) * front - 30 * bell((arc - 1.13) / .11);
  const y = line + (b.height - line) * sin(v * pi * .5);
  const [x, , z] = b.skull(a, y);
  const r = lift * cos(v * pi * .5);
  const X = x + r * sin(a), Y = y + lift * sin(v * pi * .5), Z = z + r * cos(a);
  return V(X * .001, (Y - (pen.stretch - 1) * Math.max(0, 138 - Y)) * .001, (Z < 0 ? Z * .806 : Z) * .001);
}

function hair(head: Group, b: Bust, pen: Engraving, mats: ReturnType<typeof veneer>) {
  const wood = new Batch(), gilt = new Batch();
  wood.sheet((u, v) => place(b, pen, (u * 2 - 1) * pi, v * .999, 3), 72, 18);
  // Broad shavings: up off the brow, over the crown and down behind the far ear.
  const lock = (from: number, to: number, v0: number, mid: number, v1: number, width: number, lift: number) => {
    leaf(wood, gilt, (u, t) => {
      const a = MathUtils.lerp(from, to, t);
      const v = (1 - t) * (1 - t) * v0 + 2 * t * (1 - t) * mid + t * t * v1;
      const w = width * sin(pi * (.2 + .76 * t));
      const wave = 6 * sin(t * 9 + from * 4);
      return place(b, pen, a + .06 * sin(t * 6 + from), limit(v + (u - .5) * w),
        5 + lift * sin(pi * t) ** .65 + wave * sin(pi * t) + u * 11 * sin(pi * t));
    }, 6, 32, .0008, undefined, [1]);
  };
  for (let i = 0; i < 7; i++) {
    const f = i / 6;
    lock(1.02 - 1.55 * f, -1.55 - 1.2 * f, .035, 1.08 - .12 * f, .28 - .2 * f, .31, 22 + 30 * sin(pi * (.2 + .7 * f)));
  }
  for (let i = 0; i < 4; i++) {
    const f = i / 3;
    lock(.82 + .07 * f, 2.55 + .3 * f, .5 - .14 * i, .48 - .13 * i, .2 - .06 * i, .18, 9);
    lock(-.85 - .08 * f, -2.6 - .28 * f, .5 - .14 * i, .45 - .12 * i, .18 - .05 * i, .18, 8);
  }
  head.add(new Mesh(wood.geometry(), mats.wood), new Mesh(gilt.geometry(), mats.gold));

  // Brows: one level, one raised in good humour.
  const brows = new Batch();
  for (const s of [-1, 1]) {
    brows.sheet((u, v) => {
      const x = s * (b.span - 18 + 38 * v);
      const y = 143.5 + (s > 0 ? 3.8 : 1) * sin(pi * v * .8) + 3 * v + (u - .5) * 4.6 * sin(pi * (.12 + .8 * v));
      const [px, py, pz] = b.surface(x, y, 1.9);
      return V(px * .001, py * .001, pz * .001);
    }, 3, 18);
  }
  head.add(new Mesh(brows.geometry(), mats.wood));
}

/** The messenger: two creased wings hinged on a shared keel. */
function messenger(mats: ReturnType<typeof veneer>) {
  const fold = new Group(), wings: Group[] = [];
  for (const side of [-1, 1]) {
    const wing = new Group();
    const wood = new Batch(), edge = new Batch();
    const tip = V(side * (side < 0 ? .083 : .102), side < 0 ? .074 : .059, -.004);
    const nose = V(0, .004, .043), stern = V(0, .002, -.038), keel = V(0, -.022, .006);
    const chine = V(side * .047, -.004, .02);
    for (const [a, b, c] of [[tip, nose, chine], [tip, chine, stern], [chine, nose, keel], [chine, keel, stern]]) {
      wood.sheet((u, v) => a.clone().lerp(b.clone().lerp(c, u), v), 4, 8);
    }
    for (const line of [[tip, nose], [tip, stern], [tip, chine], [nose, keel], [keel, stern], [nose, stern]]) {
      edge.wire([line[0], line[0].clone().lerp(line[1], .5), line[1]], .0011);
    }
    wing.add(new Mesh(wood.geometry(), mats.fold), new Mesh(edge.geometry(), mats.foldEdge));
    wings.push(wing);
    fold.add(wing);
  }
  return { fold, wings };
}

const hand: Instrument = () => g => {
  const w = g.weight;
  // The offering palm, a little higher when something waits for you.
  g.right.set(.325 + .022 * w['needs-you'], 1.135 + .055 * w['needs-you'] - .05 * w.thinking - .25 * w.unbound,
    .2 + .012 * sin(g.t * 1.1));
  g.left.set(-.262, .83 + .012 * w.listening, .06);
  g.yaw += .06 * w.listening;
  g.pitch += -.015 * w.idle + .07 * w.thinking;
};

const gold = new Color(TONE.lightHot), amber = new Color(TONE.amber), mint = new Color(TONE.mint);

export function create(): Candidate {
  let mats: ReturnType<typeof veneer>;
  return perform({
    cut: 'blazer', sitter: 'parallax', finish: 'slice', anchor: 'orbit',
    lean: -.34, bearing: .35, slim: true, stride: .092, trim: 0xffc36e,
    headpiece(head, finish) {
      mats = veneer(finish);
      const pen = new Engraving();
      const bust = sculpt('parallax', pen);
      pen.mount(head, finish, 0, false);
      hair(head, bust, pen, mats);
    },
    fittings({ body, head, figure, finish }) {
      // Dress the studio body in walnut, keeping the face and hands as light.
      const dress = (mesh: Mesh, material: ShaderMaterial) => {
        const geo = mesh.geometry;
        geo.setAttribute('rest', (geo.getAttribute('position') as BufferAttribute).clone());
        if (!geo.getAttribute('flow')) geo.setAttribute('flow', new BufferAttribute(new Float32Array(geo.getAttribute('position').count), 1));
        if (!geo.getAttribute('ply')) geo.setAttribute('ply', new BufferAttribute(new Float32Array(geo.getAttribute('position').count).fill(.5), 1));
        mesh.material = material;
      };
      const isCloth = (mesh: Mesh) => {
        const mat = mesh.material as ShaderMaterial;
        return mat.uniforms?.weave?.value === 1;
      };
      for (const node of body.children) if (node instanceof Mesh && isCloth(node)) dress(node, mats.wood);
      for (const node of [...figure.children]) if (node instanceof Mesh) dress(node, node.material === finish.face ? mats.wood : mats.leg);

      // Wraps wound round each sleeve ride its stretch, so they follow the elbow.
      const limbs = body.children.slice(-10);
      for (const i of [0, 1, 5, 6]) {
        const wood = new Batch(), gilt = new Batch(), lower = i % 5 === 1;
        for (let k = 0; k < 2; k++) {
          leaf(wood, gilt, (u, v) => {
            const a = v * pi * 2.3 + k * 2.2 + i;
            const y = (lower ? .08 : .14) + .52 * v + k * .23 + u * .13 * sin(pi * (.08 + .84 * v));
            const r = (lower ? MathUtils.lerp(.051, .04, y) : MathUtils.lerp(.068, .054, y)) + .0025 * (1 - u);
            return V(sin(a) * r, Math.min(.92, y), cos(a) * r);
          }, 3, 36, .0011, undefined, [0]);
        }
        (limbs[i] as Mesh).add(new Mesh(wood.geometry(), mats.wood), new Mesh(gilt.geometry(), mats.gold));
      }

      const wood = new Batch(), gilt = new Batch(), flyWood = new Batch(), flyGilt = new Batch();
      garment(wood, gilt);
      tails(flyWood, flyGilt);
      const skirts = [new Mesh(flyWood.geometry(), mats.tail), new Mesh(flyGilt.geometry(), mats.gold)];
      for (const s of skirts) s.frustumCulled = false;
      body.add(new Mesh(wood.geometry(), mats.wood), new Mesh(gilt.geometry(), mats.gold), ...skirts);

      const { fold, wings } = messenger(mats);
      body.add(fold);
      const halo = glow(TONE.light, .2, .25), bead = glow(TONE.mint, .06, 0);
      fold.add(halo, bead);
      halo.position.z = -.045;

      // The strip that rises from the collar before it creases.
      const n = 28;
      const strip = new BufferGeometry();
      const sp = new BufferAttribute(new Float32Array((n + 1) * 6), 3).setUsage(DynamicDrawUsage);
      const index: number[] = [];
      for (let i = 0; i < n; i++) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
      strip.setAttribute('position', sp);
      strip.setAttribute('rest', sp);
      strip.setAttribute('flow', new BufferAttribute(new Float32Array((n + 1) * 2), 1));
      strip.setAttribute('ply', new BufferAttribute(new Float32Array((n + 1) * 2).fill(.5), 1));
      strip.setAttribute('normal', new BufferAttribute(new Float32Array((n + 1) * 6), 3));
      strip.setIndex(index);
      const ribbon = new Mesh(strip, mats.fold);
      ribbon.frustumCulled = false;
      body.add(ribbon);

      const collar = V(.072, 1.49, -.045), home = new Vector3(), at = new Vector3(), mid = new Vector3(), a = new Vector3();
      const along = (t: number) => {
        mid.copy(collar).lerp(at, .5);
        mid.y += .12; mid.x += .06;
        const s = 1 - t;
        return a.set(s * s * collar.x + 2 * s * t * mid.x + t * t * at.x,
          s * s * collar.y + 2 * s * t * mid.y + t * t * at.y,
          s * s * collar.z + 2 * s * t * mid.z + t * t * at.z);
      };
      return (g: Gesture) => {
        const w = g.weight, wait = w['needs-you'], think = w.thinking;
        const breath = sin(g.t * 1.79 + .5);
        const out = MathUtils.smoothstep(g.presence, .5, .97) * (1 - MathUtils.smoothstep(w.unbound, 0, .5));
        home.set(.375 + .055 * wait - .03 * think, 1.405 + .085 * wait - .05 * think + .009 * breath,
          .22 + .03 * wait);
        at.copy(home);
        at.copy(along(out));
        fold.position.copy(at);
        fold.visible = out > .12;
        fold.scale.setScalar((.3 + .7 * MathUtils.smoothstep(out, .15, 1)) * (1 + .1 * wait));
        fold.rotation.set(.12 + .2 * think + .03 * sin(g.t * .9),
          .22 - .27 * w.listening + .12 * sin(g.t * .63) + (1 - out) * 2.4 + .25 * w.listening * g.look.yaw,
          .075 * breath * w.idle - .25 * w.listening);
        // Positive closes the two peaks over the keel.
        const speak = w.speaking * Math.min(1, g.voice * 1.25);
        const close = .045 * breath + .7 * think + .28 * w.speaking - .72 * speak - .12 * wait
          + (1 - out) * 1.25;
        wings[0].rotation.z = -close;
        wings[1].rotation.z = close;

        const nod = w.approved;
        mats.tint.value.copy(mint).lerp(amber, wait / Math.max(.001, wait + nod));
        mats.glint.value = Math.min(1, wait * (.85 + .12 * sin(g.t * 2.1)) + nod * .5);
        mats.run.value = g.reduced ? .02 : -.13 + .26 * ((g.phase * .8) % 1.6);
        (halo.material.color as Color).copy(gold).lerp(amber, wait).lerp(mint, nod);
        halo.material.opacity = .15 + .4 * wait + .2 * nod + .1 * speak;
        halo.scale.setScalar(.2 + .1 * wait);
        const sweep = g.reduced ? .5 : limit(g.phase / 1.1);
        bead.position.set(MathUtils.lerp(-.075, .09, sweep), Math.abs(sweep - .46) * .11 - .004, .02);
        bead.material.opacity = nod * (g.reduced ? .9 : sin(pi * sweep));

        const shown = bell((out - .5) / .27) * Number(out > .03 && out < .98);
        ribbon.visible = shown > .08;
        if (ribbon.visible) {
          for (let i = 0; i <= n; i++) {
            const t = i / n;
            const p = along(out * t);
            const width = .017 * shown * sin(pi * (.08 + .84 * t));
            const twist = t * 5 + out * 3;
            sp.setXYZ(i * 2, p.x + cos(twist) * width, p.y, p.z + sin(twist) * width);
            sp.setXYZ(i * 2 + 1, p.x - cos(twist) * width, p.y, p.z - sin(twist) * width);
          }
          sp.needsUpdate = true;
        }

        const still = Number(!g.reduced);
        mats.wind.value.set(
          MathUtils.clamp(-g.travel.x * .07, -.06, .06) * still - .012 * w.listening,
          .035 * Math.min(1, Math.abs(g.travel.z) + Math.abs(g.travel.x)) * still + .025 * wait - .012 * think,
          MathUtils.clamp(-g.travel.z * .09, -.07, .07) * still - .018 * w.speaking * g.voice);
        // A closer, warmer tilt of the head while he talks.
        head.rotation.z += .025 * w.speaking * sin(g.t * 1.4) * still;
      };
    },
  }, hand);
}
