import {
  BufferGeometry, CatmullRomCurve3, Color, CustomBlending, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group,
  MathUtils, Matrix4, Mesh, MeshDepthMaterial, MeshPhysicalMaterial, Object3D, OneFactor, OneMinusSrcAlphaFactor,
  Quaternion, RGBADepthPacking, ShaderMaterial, TubeGeometry, Vector2, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three';
import { Follow, glow, TONE, type Candidate } from '../kit';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { light } from './instrument';
import { Engraving } from './etch';
import { sculpt } from './sculpt';

/**
 * Kintsu. A porcelain android that never quite finishes mending.
 *
 * One gold body stands inside. Everything outside it is a real shard, cut from a modelled
 * surface by the planes between neighbouring seeds, with its own thickness, hinge and place.
 * The shards breathe apart and refit. A little jar floats above the offering palm (+X) and
 * its steam is a river serpent.
 *
 * The body is modelled once in a rest pose, arms hanging. Bones are carried in a uniform
 * array, so all the porcelain is one draw and all the gold is another.
 */

const { max, min, sqrt } = Math;
const mix = MathUtils.lerp, step = MathUtils.smoothstep;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/* ------------------------------------------------------------------ skeleton */

interface Bone { node: Object3D; rest: Vector3; id: number }
const BONES = 44;

const Body = 0, Face = 1, Hair = 2, Petal = 3, Plain = 4, Jar = 5;

/* -------------------------------------------------------------------- kiln */

function dice(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Outward is du x dv. */
function grid(nu: number, nv: number, place: (u: number, v: number, p: Vector3) => void) {
  const position: number[] = [], index: number[] = [], p = V();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    place(i / nu, j / nv, p);
    position.push(p.x, p.y, p.z);
    if (i === nu || j === nv) continue;
    const k = j * (nu + 1) + i, n = k + nu + 1;
    index.push(k, k + 1, n + 1, k, n + 1, n);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

interface Firing {
  bone: Bone;
  kind: number;
  /** Typical distance between seeds, in metres. */
  size: (p: Vector3) => number;
  gap?: (p: Vector3) => number;
  /** How far this piece may wander from its place. */
  loose?: (p: Vector3) => number;
  shrink?: (p: Vector3) => number;
  paint?: (p: Vector3) => [cross: number, along: number];
  blue?: (p: Vector3, chance: number) => number;
  keep?: (p: Vector3, chance: number) => boolean;
  thick?: number;
  warp?: number;
  /** Seeds placed by hand. The fourth number widens that piece at the expense of its neighbours. */
  seeds?: [x: number, y: number, z: number, reach: number][];
  /** Length of the light escaping through the cracks. */
  shaft?: number;
}

class Kiln {
  position: number[] = []; normal: number[] = []; centre: number[] = []; axis: number[] = [];
  hinge: number[] = []; info: number[] = []; paint: number[] = []; index: number[] = [];
  readonly ray = { position: [] as number[], centre: [] as number[], axis: [] as number[], hinge: [] as number[], info: [] as number[], along: [] as number[], index: [] as number[] };
  readonly core = { position: [] as number[], normal: [] as number[], bone: [] as number[], index: [] as number[] };
  private random = dice(90117);

  /** The gold figure under the glaze: the same surface, drawn in by a few millimetres. */
  gild(g: BufferGeometry, bone: Bone, inset: number) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, c = this.core;
    const start = c.position.length / 3;
    for (let i = 0; i < p.length; i += 3) {
      c.position.push(p[i] - n[i] * inset, p[i + 1] - n[i + 1] * inset, p[i + 2] - n[i + 2] * inset);
      c.normal.push(n[i], n[i + 1], n[i + 2]);
      c.bone.push(bone.id);
    }
    for (const i of g.index!.array) c.index.push(start + i);
  }

  private vertex(p: number[], n: number[], piece: Piece, paint: number[]) {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.centre.push(piece.c.x, piece.c.y, piece.c.z);
    this.axis.push(piece.n.x, piece.n.y, piece.n.z);
    this.hinge.push(piece.h.x, piece.h.y, piece.h.z, piece.shrink);
    this.info.push(piece.seed, piece.bone, piece.kind, piece.loose);
    this.paint.push(paint[0], paint[1], paint[2], paint[3]);
    return this.position.length / 3 - 1;
  }

  /** One unbroken piece, hung from a chosen hinge. `rim` gives distance to its edge in metres. */
  whole(g: BufferGeometry, bone: Bone, kind: number, at: Vector3, axis: Vector3, hinge: Vector3, loose: number, blue: number,
    rim: (i: number) => [cross: number, along: number, edge: number]) {
    const piece: Piece = { c: at, n: axis, h: hinge, seed: this.random(), bone: bone.id, kind, loose, shrink: 0 };
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    const start = this.position.length / 3;
    for (let i = 0; i < p.length / 3; i++) {
      const k = i * 3;
      this.vertex([p[k], p[k + 1], p[k + 2]], [n[k], n[k + 1], n[k + 2]], piece, [...rim(i), blue]);
    }
    for (const i of g.index!.array) this.index.push(start + i);
  }

  /** Cut a surface along the planes between seeds, in a slightly warped space so no crack is ruled. */
  shatter(g: BufferGeometry, f: Firing) {
    const { random } = this;
    const { gap = () => .0026, loose = () => 1, shrink = () => 0, paint = () => [9, 0], blue = () => 0, keep, thick = .0055, warp = .006, shaft = .02 } = f;
    const P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index!.array;
    const count = P.length / 3, tris = I.length / 3;
    const bend = (x: number, y: number, z: number): [number, number, number] => [
      x + warp * (sin(y * 41 + z * 23) + .5 * sin(z * 97 + y * 61)),
      y + warp * (sin(x * 37 - z * 29 + 1.7) + .5 * sin(x * 89 + z * 71)),
      z + warp * (sin(x * 43 + y * 31 + 4.1) + .5 * sin(y * 83 - x * 57)),
    ];
    const W = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) W.set(bend(P[i], P[i + 1], P[i + 2]), i);

    // Scatter seeds by area, never closer than the local size asks.
    const sum = new Float32Array(tris);
    const a = V(), b = V(), c = V(), p = V(), n = V();
    let area = 0;
    for (let t = 0; t < tris; t++) {
      a.fromArray(P, I[t * 3] * 3); b.fromArray(P, I[t * 3 + 1] * 3).sub(a); c.fromArray(P, I[t * 3 + 2] * 3).sub(a);
      sum[t] = area += b.cross(c).length();
    }
    interface Seed { p: Vector3; n: Vector3; w: [number, number, number]; r: number; reach: number }
    const seeds: Seed[] = [];
    for (const [x, y, z, reach] of f.seeds ?? []) {
      let best = 0, d0 = Infinity;
      for (let i = 0; i < count; i++) {
        const d = (P[i * 3] - x) ** 2 + (P[i * 3 + 1] - y) ** 2 + (P[i * 3 + 2] - z) ** 2;
        if (d < d0) { d0 = d; best = i; }
      }
      p.fromArray(P, best * 3);
      seeds.push({ p: p.clone(), n: V().fromArray(N, best * 3), w: bend(p.x, p.y, p.z), r: f.size(p), reach });
    }
    for (let k = 0, miss = 0; k < 4200 && miss < 420; k++, miss++) {
      const at = random() * area;
      let lo = 0, hi = tris - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < at) lo = m + 1; else hi = m; }
      let u = random(), v = random();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const i = I[lo * 3] * 3, j = I[lo * 3 + 1] * 3, h = I[lo * 3 + 2] * 3, w = 1 - u - v;
      p.set(P[i] * w + P[j] * u + P[h] * v, P[i + 1] * w + P[j + 1] * u + P[h + 1] * v, P[i + 2] * w + P[j + 2] * u + P[h + 2] * v);
      const r = f.size(p);
      if (seeds.some(s => s.p.distanceToSquared(p) < ((s.r + r) * .5) ** 2 + s.reach * s.reach)) continue;
      n.set(N[i] * w + N[j] * u + N[h] * v, N[i + 1] * w + N[j + 1] * u + N[h + 1] * v, N[i + 2] * w + N[j + 2] * u + N[h + 2] * v).normalize();
      seeds.push({ p: p.clone(), n: n.clone(), w: bend(p.x, p.y, p.z), r, reach: 0 });
      miss = 0;
    }

    const count2 = seeds.length;
    let widest = 0;
    for (const s of seeds) widest = max(widest, s.r, s.reach);
    // Plane between every pair near enough to meet.
    const planes: (Float64Array | undefined)[] = new Array(count2 * count2);
    const near: number[][] = seeds.map(() => []);
    const pieces: Piece[] = [], gaps: number[] = [], kept: boolean[] = [], shade: number[] = [];
    seeds.forEach((s, i) => {
      const spin = random() * 2 * pi;
      a.set(cos(spin), sin(spin), cos(spin * 1.7)).cross(s.n).normalize();
      pieces.push({ c: s.p, n: s.n, h: a.clone(), seed: random(), bone: f.bone.id, kind: f.kind, loose: loose(s.p), shrink: shrink(s.p) });
      gaps.push(gap(s.p) * .5);
      kept.push(!keep || keep(s.p, random()));
      shade.push(blue(s.p, random()));
      seeds.forEach((o, j) => {
        const dx = o.w[0] - s.w[0], dy = o.w[1] - s.w[1], dz = o.w[2] - s.w[2];
        const l = sqrt(dx * dx + dy * dy + dz * dz);
        if (i === j || l > (s.r + o.r) * 1.7 + s.reach + o.reach) return;
        const k = o.w[0] ** 2 + o.w[1] ** 2 + o.w[2] ** 2 - s.w[0] ** 2 - s.w[1] ** 2 - s.w[2] ** 2 + s.reach ** 2 - o.reach ** 2;
        planes[i * count2 + j] = new Float64Array([dx / l, dy / l, dz / l, k / (2 * l)]);
        near[i].push(j);
      });
    });

    // Open rims of a sheet need a wall of their own.
    const seen = new Map<number, number>();
    const key = (i: number, j: number) => i < j ? i * count + j : j * count + i;
    for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
      const k = key(I[t + e], I[t + (e + 1) % 3]);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    const rim = new Uint8Array(count);
    for (const [k, times] of seen) if (times === 1) { rim[Math.floor(k / count)] = 1; rim[k % count] = 1; }

    const cache = new Map<number, number>();
    const power = new Float64Array(count2);
    const nearby: number[] = [];
    // A corner is three barycentric weights and the tag of the edge which leaves it.
    type Corner = [number, number, number, number];
    for (let t = 0; t < tris; t++) {
      const ia = I[t * 3], ib = I[t * 3 + 1], ic = I[t * 3 + 2];
      const x = (W[ia * 3] + W[ib * 3] + W[ic * 3]) / 3, y = (W[ia * 3 + 1] + W[ib * 3 + 1] + W[ic * 3 + 1]) / 3, z = (W[ia * 3 + 2] + W[ib * 3 + 2] + W[ic * 3 + 2]) / 3;
      const rad = sqrt(max((W[ia * 3] - x) ** 2 + (W[ia * 3 + 1] - y) ** 2 + (W[ia * 3 + 2] - z) ** 2,
        (W[ib * 3] - x) ** 2 + (W[ib * 3 + 1] - y) ** 2 + (W[ib * 3 + 2] - z) ** 2,
        (W[ic * 3] - x) ** 2 + (W[ic * 3 + 1] - y) ** 2 + (W[ic * 3 + 2] - z) ** 2)) + .004;
      let best = Infinity;
      for (let i = 0; i < count2; i++) {
        const w = seeds[i].w;
        const d = power[i] = (w[0] - x) ** 2 + (w[1] - y) ** 2 + (w[2] - z) ** 2 - seeds[i].reach ** 2;
        if (d < best) best = d;
      }
      nearby.length = 0;
      for (let i = 0; i < count2; i++) if (power[i] < best + 5 * widest * rad) nearby.push(i);
      const tag = (i: number, j: number) => rim[i] && rim[j] && seen.get(key(i, j)) === 1 ? -1 : 0;
      for (const i of nearby) {
        if (!kept[i]) continue;
        let poly: Corner[] = [[1, 0, 0, tag(ia, ib)], [0, 1, 0, tag(ib, ic)], [0, 0, 1, tag(ic, ia)]];
        const side = (q: Corner, m: Float64Array) =>
          (W[ia * 3] * q[0] + W[ib * 3] * q[1] + W[ic * 3] * q[2]) * m[0] + (W[ia * 3 + 1] * q[0] + W[ib * 3 + 1] * q[1] + W[ic * 3 + 1] * q[2]) * m[1]
          + (W[ia * 3 + 2] * q[0] + W[ib * 3 + 2] * q[1] + W[ic * 3 + 2] * q[2]) * m[2] - m[3];
        for (const j of nearby) {
          const m = planes[i * count2 + j];
          if (!m || !poly.length) continue;
          const next: Corner[] = [];
          for (let k = 0; k < poly.length; k++) {
            const q = poly[k], r = poly[(k + 1) % poly.length];
            const dq = side(q, m) + gaps[i], dr = side(r, m) + gaps[i];
            if (dq <= 0) next.push(q);
            if (dq <= 0 !== dr <= 0) {
              const s = dq / (dq - dr);
              next.push([mix(q[0], r[0], s), mix(q[1], r[1], s), mix(q[2], r[2], s), dq <= 0 ? j + 1 : q[3]]);
            }
          }
          poly = next;
        }
        if (poly.length < 3) continue;
        const piece = pieces[i];
        const points = poly.map(q => [0, 1, 2].map(k => P[ia * 3 + k] * q[0] + P[ib * 3 + k] * q[1] + P[ic * 3 + k] * q[2]));
        const normals = poly.map(q => [0, 1, 2].map(k => N[ia * 3 + k] * q[0] + N[ib * 3 + k] * q[1] + N[ic * 3 + k] * q[2]));
        const ids = poly.map((q, k) => {
          const whole = q[0] === 1 ? ia : q[1] === 1 ? ib : q[2] === 1 ? ic : -1;
          const slot = whole * count2 + i;
          if (whole >= 0 && cache.has(slot)) return cache.get(slot)!;
          let edge = whole >= 0 && rim[whole] ? .0005 : .05;
          for (const j of near[i]) edge = min(edge, -side(q, planes[i * count2 + j]!) - gaps[i]);
          p.fromArray(points[k]);
          const [cross, along] = paint(p);
          const id = this.vertex(points[k], normals[k], piece, [cross, along, max(0, edge), shade[i]]);
          if (whole >= 0) cache.set(slot, id);
          return id;
        });
        for (let k = 1; k < ids.length - 1; k++) this.index.push(ids[0], ids[k], ids[k + 1]);
        for (let k = 0; k < poly.length; k++) {
          if (!poly[k][3]) continue;
          const h = (k + 1) % poly.length, q = points[k], r = points[h], nq = normals[k], nr = normals[h];
          a.set(r[0] - q[0], r[1] - q[1], r[2] - q[2]).cross(n.fromArray(nq)).normalize();
          const out = [a.x, a.y, a.z], gold = [9, 0, -1, 0];
          const s = this.vertex(q, out, piece, gold);
          this.vertex(r, out, piece, gold);
          this.vertex([0, 1, 2].map(m => q[m] - nq[m] * thick), out, piece, gold);
          this.vertex([0, 1, 2].map(m => r[m] - nr[m] * thick), out, piece, gold);
          this.index.push(s, s + 2, s + 1, s + 1, s + 2, s + 3);
          if (!shaft || poly[k][3] - 1 < i) continue;
          const e = this.ray, base = e.position.length / 3;
          for (let m = 0; m < 4; m++) {
            const from = m & 1 ? r : q, up = m & 1 ? nr : nq, lift = m > 1 ? shaft : -.004;
            e.position.push(from[0] + up[0] * lift, from[1] + up[1] * lift, from[2] + up[2] * lift);
            e.centre.push(piece.c.x, piece.c.y, piece.c.z);
            e.axis.push(piece.n.x, piece.n.y, piece.n.z);
            e.hinge.push(piece.h.x, piece.h.y, piece.h.z, piece.shrink);
            e.info.push(piece.seed, piece.bone, piece.kind, piece.loose);
            e.along.push(m > 1 ? 1 : 0);
          }
          e.index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }
    }
  }

  build() {
    const pack = (index: number[], entries: [string, number[], number][]) => {
      const g = new BufferGeometry();
      for (const [name, data, n] of entries) g.setAttribute(name, new Float32BufferAttribute(data, n));
      g.setIndex(index);
      return g;
    };
    const r = this.ray, c = this.core;
    return {
      shards: pack(this.index, [['position', this.position, 3], ['normal', this.normal, 3], ['centre', this.centre, 3],
        ['axis', this.axis, 3], ['hinge', this.hinge, 4], ['info', this.info, 4], ['paint', this.paint, 4]]),
      rays: pack(r.index, [['position', r.position, 3], ['centre', r.centre, 3], ['axis', r.axis, 3], ['hinge', r.hinge, 4],
        ['info', r.info, 4], ['along', r.along, 1]]),
      gold: pack(c.index, [['position', c.position, 3], ['normal', c.normal, 3], ['bone', c.bone, 1]]),
    };
  }
}
interface Piece { c: Vector3; n: Vector3; h: Vector3; seed: number; bone: number; kind: number; loose: number; shrink: number }

/* ----------------------------------------------------------------- shaders */

const noise = /* glsl */ `
  float hash(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
  float noise3(vec3 p){
    vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }`;

/** Where one shard is now. Shared by the porcelain, its shadow and the light in the cracks. */
const placing = /* glsl */ `
  attribute vec3 centre, axis;
  attribute vec4 hinge, info;
  uniform mat4 bones[${BONES}];
  uniform float clock, open, voice, form;
  uniform vec2 petals, drift; uniform float adrift;
  uniform vec3 jar;
  vec3 turned(vec3 v, vec3 k, float a){ float c=cos(a), s=sin(a); return v*c + cross(k,v)*s + k*dot(k,v)*(1.-c); }
  float arrived(float y, float seed){ return clamp(form*2. - .62*clamp(y/1.8,0.,1.) - .36*seed, 0., 1.); }
  void place(inout vec3 p, inout vec3 n){
    float seed=info.x, kind=info.z, loose=abs(info.w), ph=seed*6.2832;
    float breath=.5+.5*sin(clock*.95 - centre.y*4.4 + ph*.3);
    // Every so often one piece lifts right out, turns and finds its place again.
    float pick=pow(max(0.,sin(clock*.41+ph*3.)),26.);
    float ripple=voice*(.5+.5*sin(clock*8.5 - 21.*length(centre-vec3(0.,1.32,.1))));
    float lift=loose*(open*(.001+.0075*breath*breath+.004*seed+.020*pick) + .013*ripple);
    float angle=loose*open*(.045*sin(clock*.8+ph) + .5*pick*(seed-.5));
    if (kind==${Petal}.) {
      angle=(info.w>0. ? petals.x : petals.y)*(.86+.28*seed) + .055*sin(clock*1.3+ph);
      lift=0.;
    } else if (kind==${Hair}.) {
      angle=.5*loose*(.05*sin(clock*1.05+ph) + .03*(open-1.) + .05*voice*sin(clock*5.+ph));
      lift*=.12;
    }
    lift=min(lift,.08);
    p=centre + turned(p-centre,hinge.xyz,angle)*(1.-hinge.w*min(1.,open)) + axis*lift;
    n=turned(n,hinge.xyz,angle);
    mat4 m=bones[int(info.y+.5)];
    vec3 home=(m*vec4(centre,1.)).xyz;
    vec3 rel=(m*vec4(p,1.)).xyz-home;
    n=mat3(m)*n;
    if (kind==${Body}. && centre.y<1.02) {
      float low=smoothstep(1.02,.2,centre.y);
      home.xz+=low*(drift+.012*vec2(sin(clock*.9+centre.x*7.+centre.y*5.),cos(clock*.77+centre.x*9.)));
      home.y+=low*.007*sin(clock*1.1+ph);
    }
    float q=kind==${Jar}. ? 1. : arrived(centre.y,seed);
    float e=q*q*(3.-2.*q), a=ph+clock*.9+4.*(1.-e);
    home=mix(jar,home,e)+vec3(cos(a),.5*sin(a*1.4),sin(a))*.46*e*(1.-e);
    // Away, a few pieces keep the jar company.
    float stay=adrift*step(seed,.085)*step(kind,.5)*(1.-e), o=seed*331.+clock*(.16+seed*2.);
    home+=stay*vec3(cos(o)*(.17+seed*1.6),.24*sin(seed*517.)+.02*sin(clock+ph),sin(o)*(.17+seed*1.6));
    p=home+rel*max(smoothstep(0.,.6,q),stay*.62);
  }
`;

/* ------------------------------------------------------------------- create */

export function create(): Candidate {
  const root = new Group(), figure = new Group();
  root.add(figure);
  root.scale.setScalar(.972);
  const rig = new Object3D();
  const skeleton: Bone[] = [];
  const bone = (x: number, y: number, z: number, parent?: Bone): Bone => {
    const node = new Object3D(), rest = V(x, y, z);
    node.position.copy(rest);
    if (parent) node.position.sub(parent.rest);
    (parent?.node ?? rig).add(node);
    const b = { node, rest, id: skeleton.length };
    skeleton.push(b);
    return b;
  };
  const kiln = new Kiln();

  const hips = bone(0, .95, 0), chest = bone(0, 1.05, 0, hips), neck = bone(0, 1.468, -.012, chest), head = bone(0, 1.522, -.006, neck);
  const jar = bone(0, 0, 0);

  /* The river runs from the resting shoulder, across the heart and round the coat. */
  const river = (p: Vector3): [number, number] => {
    const fall = limit((1.44 - p.y) / 1.2);
    let a = Math.atan2(p.x, p.z) - (-.95 + 3.1 * fall + .38 * sin(p.y * 8.5));
    a -= 2 * pi * Math.round(a / (2 * pi));
    return [a * Math.hypot(p.x, p.z) / (.034 + .062 * fall), Math.abs(a)];
  };

  /* Torso: a dancer's back, square shoulders and a waist left open to the gold. */
  const trunk: Section[] = [
    [1.060, .087, .068, .002], [1.10, .095, .074, .004], [1.16, .115, .087, .007], [1.22, .140, .099, .010],
    [1.28, .153, .104, .009], [1.335, .164, .099, .002], [1.38, .165, .084, -.007], [1.413, .138, .069, -.013],
    [1.438, .092, .058, -.015], [1.458, .062, .053, -.013], [1.474, .054, .050, -.012],
  ];
  const torso = cut(trunk, (p, a) => {
    const front = max(0, cos(a)), back = max(0, -cos(a));
    p.y -= .040 * step(1.16 - p.y, 0, .1) * (bell(p.x / .042) * (front + .7 * back) - .3);
    p.z += front * (.004 * bell((p.y - 1.30) / .07) - .003 * bell(p.x / .012) * bell((p.y - 1.27) / .11));
    p.z += front * .006 * bell((p.y - 1.412 + .12 * Math.abs(p.x)) / .010) * bell((Math.abs(p.x) - .07) / .05);
    p.z += back * (.009 * bell(p.x / .016) * step(p.y, 1.06, 1.2) - .008 * bell((Math.abs(p.x) - .075) / .04) * bell((p.y - 1.33) / .06));
  }, 46, 2);
  const mosaic = (p: Vector3) => .054 + .016 * sin(p.x * 31 + p.y * 17);
  const tint = (odds: number) => (_: Vector3, chance: number) => chance < odds ? 1 : 0;
  kiln.shatter(torso, { bone: chest, kind: Body, size: mosaic, paint: river, blue: tint(.06), seeds: [[.022, 1.345, .11, .030], [-.03, 1.235, .11, .012]] });
  kiln.gild(torso, chest, .010);
  const pelvis = cut([[.845, .120, .096, -.004], [.885, .147, .108, -.006], [.93, .150, .109, -.006], [.975, .131, .095, -.003], [1.012, .107, .080, 0]], undefined, 32, 2);
  kiln.shatter(pelvis, { bone: hips, kind: Body, size: mosaic, paint: river, blue: () => 1, loose: () => .4 });
  kiln.gild(pelvis, hips, .010);
  // Living waist and throat: turned gold, never covered.
  kiln.gild(cut([[.99, .092, .068], [1.015, .080, .060], [1.035, .076, .057], [1.055, .080, .060], [1.08, .09, .067]], (p) => {
    const flute = 1 + .035 * cos(18 * Math.atan2(p.x, p.z));
    p.x *= flute; p.z *= flute;
  }, 72, 2), hips, 0);
  kiln.gild(cut([[1.44, .042, .042, -.013], [1.47, .037, .038, -.012], [1.50, .0355, .038, -.009], [1.53, .038, .043, -.004], [1.56, .04, .046, .0]], (p, _a, v) => {
    const wave = 1 + .035 * cos(v * 2 * pi * 9);
    p.x *= wave; p.z = -.008 + (p.z + .008) * wave;
  }, 24, 16), neck, 0);

  /* The collar stands up behind the jaw like the lip of a broken bowl. */
  const collar = grid(40, 5, (u, v, p) => {
    const a = mix(.62, 2 * pi - .42, u), back = .5 - .5 * cos(a);
    const r = .066 + .012 * v + .030 * v * v, tall = .030 + .072 * back + .026 * bell((a - 4.6) / .7);
    p.set(sin(a) * r * 1.1, 1.440 + v * tall, -.013 + cos(a) * r * .98);
  });
  kiln.shatter(collar, { bone: chest, kind: Body, size: () => .046, paint: () => [2.4, 0], blue: tint(.42), warp: .003, loose: () => .8 });

  /* Coat: whole at the waist, wide apart by the hem. */
  const coatTop = 1.006;
  const coat = grid(80, 23, (u, w, p) => {
    const v = 1 - w;
    const a = mix(.03 + .74 * v ** 1.15, 2 * pi + .02 - .52 * v ** 1.2, u);
    const hem = .365 + .19 * cos(a) - .085 * sin(a) + .02 * sin(4 * a);
    const y = mix(coatTop, hem, v), drop = coatTop - y;
    const r = .122 + .040 * step(drop, 0, .11) + .235 * drop ** 1.35;
    const fold = 1 + .15 * step(drop, .08, .7) * (cos(6 * a + .7 + 1.5 * drop) * .62 + .38 * cos(11 * a - 1));
    const sweep = .16 * drop * drop;
    p.set(sin(a) * r * fold * 1.04 - sweep * .5, y, cos(a) * r * fold * .86 - sweep * .5 - .004);
  });
  kiln.shatter(coat, {
    bone: hips, kind: Body, paint: river, warp: .008, thick: .0045,
    size: p => .060 + .034 * limit((.95 - p.y) / .6),
    gap: p => .0026 + .006 * step(.75 - p.y, 0, .5),
    loose: p => 1 + 2.4 * step(.8 - p.y, 0, .55),
    shrink: p => .24 * step(.62 - p.y, 0, .42),
    blue: (p, chance) => chance < .10 + .20 * step(.7 - p.y, 0, .4) ? 1 : 0,
    keep: (p, chance) => chance > .5 * step(.42 - p.y, 0, .3),
    shaft: .028,
  });

  /* Legs. */
  const legs = [1, -1].map(s => {
    const x = s * .083;
    const thigh = bone(x, .905, 0, hips), shin = bone(x, .485, .004, thigh), foot = bone(x, .088, -.012, shin);
    const long = cut([[.505, .044, .046, .006, x], [.56, .049, .052, .008, x], [.68, .060, .065, .006, x], [.80, .070, .078, 0, x], [.885, .068, .076, -.004, x], [.93, .046, .05, -.004, x]], undefined, 20, 3);
    const calf = cut([[.118, .029, .034, -.010, x], [.18, .032, .037, -.012, x], [.27, .042, .048, -.018, x], [.35, .047, .054, -.018, x], [.42, .043, .048, -.008, x], [.464, .041, .043, .002, x]], undefined, 20, 3);
    for (const [g, b, blue] of [[long, thigh, .1], [calf, shin, .3]] as const) {
      kiln.shatter(g, { bone: b, kind: Body, size: () => .062, blue: tint(blue), paint: p => [3 + 3 * sin(p.y * 9), p.y], loose: () => .7, shaft: .012 });
      kiln.gild(g, b, .009);
    }
    kiln.gild(cut([[.435, .02, .02, .004, x], [.455, .034, .034, .005, x], [.485, .038, .040, .007, x], [.515, .034, .036, .006, x], [.535, .02, .02, .005, x]], undefined, 18, 3), shin, 0);
    const boot = cut([[.004, .034, .112, .046, x], [.012, .038, .118, .046, x], [.028, .037, .113, .042, x], [.047, .033, .090, .024, x],
      [.067, .029, .058, .001, x], [.09, .027, .036, -.012, x], [.112, .028, .034, -.011, x]], (p) => {
      // Drawn to a point at the toe, waisted under the arch.
      const toe = limit((p.z - .05) / .11);
      p.x = x + (p.x - x) * (1 - .42 * toe * toe) * (1 - .16 * bell((p.z + .004) / .03));
    }, 32, 2);
    kiln.shatter(boot, { bone: foot, kind: Body, size: () => .07, blue: () => 1, loose: () => .25, shaft: 0, warp: .003 });
    kiln.gild(boot, foot, .007);
    return { s, thigh, shin, foot };
  });

  /* Arms, petal wrists and hands. */
  const wristY = .872;
  const arms = [1, -1].map(s => {
    const x = s * .183;
    const upper = bone(x, 1.392, -.006, chest), fore = bone(x, 1.118, -.006, upper), hand = bone(x, wristY, -.006, fore);
    const arm = cut([[1.142, .030, .032, -.006, x], [1.17, .034, .036, -.006, x], [1.23, .038, .041, -.006, x], [1.30, .042, .046, -.006, x],
      [1.36, .049, .052, -.007, x], [1.40, .051, .053, -.008, x - s * .003], [1.428, .043, .046, -.009, x - s * .006], [1.446, .026, .029, -.009, x - s * .01], [1.451, .003, .003, -.009, x - s * .012]], undefined, 20, 2);
    const cuff = cut([[.905, .020, .021, -.006, x], [.95, .025, .026, -.006, x], [1.0, .031, .032, -.006, x], [1.05, .036, .037, -.006, x], [1.085, .034, .036, -.006, x], [1.1, .029, .031, -.006, x]], undefined, 20, 3);
    kiln.shatter(arm, { bone: upper, kind: Body, size: p => p.y > 1.33 ? .058 : .048, blue: tint(s < 0 ? .3 : .14), paint: p => s < 0 ? [(p.z + .01 - .03 * sin(p.y * 17)) / .022, p.y] : [4, p.y], loose: () => .8, shaft: .014 });
    kiln.shatter(cuff, { bone: fore, kind: Body, size: () => .048, blue: tint(.16), paint: () => [4, 0], loose: () => .7, shaft: .014 });
    kiln.gild(arm, upper, .009);
    kiln.gild(cuff, fore, .008);
    kiln.gild(cut([[1.082, .012, .012, -.006, x], [1.1, .025, .026, -.006, x], [1.118, .029, .030, -.006, x], [1.136, .026, .027, -.006, x], [1.156, .012, .012, -.006, x]], undefined, 18, 3), fore, 0);
    kiln.gild(cut([[.86, .012, .011, -.006, x], [.872, .0165, .0155, -.006, x], [.89, .0155, .015, -.006, x], [.915, .017, .017, -.006, x]], undefined, 14, 3), fore, 0);

    // Two whorls of glazed petals, each hung from a pin on the forearm.
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 6; i++) {
      const a = (i + ring * .5) * pi / 3 + .2, long = ring ? .098 : .146, wide = ring ? .020 : .030, top = ring ? .926 : .958, r0 = ring ? .025 : .030;
      const out = V(sin(a), 0, cos(a)), across = V(cos(a), 0, -sin(a));
      const nu = 6, nv = 12;
      const petal = grid(nu, nv, (u, v, p) => {
        const w = wide * (.34 + .66 * sin(pi * min(1, .12 + v * .93)) ** .8) * (1 - v ** 9), q = 2 * u - 1;
        const down = long * (1 - v), belly = .006 * sin(pi * (1 - v)) + .012 * (1 - v) ** 3;
        void down;
        const t = v;
        p.set(x, top - long * (1 - t), -.006).addScaledVector(out, r0 + belly - .010 * q * q + .0025 * bell(q / .14)).addScaledVector(across, q * w);
      });
      const at = V(x, top, -.006).addScaledVector(out, r0);
      kiln.whole(petal, fore, Petal, at, out, across.clone(), s, ring ? 1 : 0, k => {
        const u = (k % (nu + 1)) / nu, v = Math.floor(k / (nu + 1)) / nv;
        return [(u - .5) * 2, 1 - v, min(min(u, 1 - u) * wide * 1.8, v * .03 + .0004)];
      });
      kiln.gild(cut([[top - .005, .001, .001, at.z, at.x], [top - .003, .0042, .0042, at.z, at.x], [top + .003, .0042, .0042, at.z, at.x], [top + .005, .001, .001, at.z, at.x]], undefined, 7, 1), fore, 0);
    }

    const limb = (g: BufferGeometry, b: Bone, sides: number, length: number, blue = 0) => {
      const rows = g.attributes.position.count / sides;
      kiln.whole(g, b, Plain, b.rest, V(0, 0, 1), V(1, 0, 0), 0, blue, k => {
        const v = Math.floor(k / sides) / (rows - 1);
        return [9, 0, min(v, 1 - v) * length + .0002];
      });
    };
    limb(cut([[.783, .031, .0095, -.004, x], [.793, .0365, .0125, -.004, x], [.815, .0365, .0145, -.005, x], [.84, .030, .0145, -.006, x], [.856, .022, .013, -.006, x], [.866, .015, .010, -.006, x]], (p, a) => {
      if (cos(a) > 0) p.z -= .005 * bell((p.x - x) / .018) * bell((p.y - .815) / .022);
    }, 24, 3), hand, 24, .06);
    const fingers: Bone[][] = [];
    const finger = (px: number, py: number, pz: number, reach: number[], r: number) => {
      const chain: Bone[] = [];
      let y = py, parent = hand, girth = r;
      for (const length of reach) {
        const b = bone(px, y, pz, parent), end = y - length, tip = girth * .87;
        const last = chain.length === reach.length - 1;
        limb(cut([[end + (last ? -.001 : .002), tip * .25, tip * .25, pz, px], [end + .0035, tip * (last ? .72 : .86), tip * (last ? .7 : .84), pz, px], [end + length * .42, tip * 1.02, tip, pz, px], [y - .0045, girth, girth * .97, pz, px], [y - .0018, girth * .45, girth * .45, pz, px]], undefined, 10, 2), b, 10, length);
        kiln.gild(cut([[y - .006, .001, .001, pz, px], [y - .004, girth * .72, girth * .72, pz, px], [y + .004, girth * .72, girth * .72, pz, px], [y + .006, .001, .001, pz, px]], undefined, 7, 1), b, 0);
        chain.push(b);
        parent = b; y = end; girth = tip;
      }
      fingers.push(chain);
    };
    ([[.0275, .782, .080, .0082], [.0095, .777, .090, .0085], [-.0085, .780, .083, .0081], [-.026, .787, .066, .0072]] as const)
      .forEach(([dx, y, l, r]) => finger(x + s * dx, y, -.004, [l * .45, l * .30, l * .25], r));
    finger(x + s * .027, .838, .002, [.044, .034], .0098);
    return { s, upper, fore, hand, fingers, shoulder: upper.rest.clone().sub(chest.rest) };
  });

  /* The head: one modelled face, cut so that no crack crosses an eye or the mouth. */
  const pen = new Engraving(), who = 'eclipse' as const;
  const bust = sculpt(who, pen), stretch = pen.stretch;
  const headAt = (x: number, y: number, z: number, p: Vector3) =>
    p.set(x * .001, head.rest.y - .022 + (y - (stretch - 1) * max(0, 138 - y)) * .001, head.rest.z + (z < 0 ? z * .806 : z) * .001);
  const skullAt = (u: number, v: number, p: Vector3) => {
    const a = 2 * pi * (u - .5), y = v < .7 ? 27 + v * 195 : 163.5 + (bust.height - .4 - 163.5) * sin((v - .7) * pi / .6);
    const [x, h, z] = bust.skull(a - .42 * sin(a), y);
    headAt(x, h, z, p);
  };
  // Most of the sampling goes to the front of the face.
  const skull = grid(74, 62, skullAt);
  const faceY = head.rest.y - .022;
  kiln.shatter(skull, {
    bone: head, kind: Face, size: p => p.z > .02 ? .046 : .060, warp: .0045, thick: .004, shaft: .012,
    gap: () => .0018, loose: p => p.z > .03 && Math.abs(p.x) < .06 ? .34 : .10,
    paint: p => {
      const y = p.y - faceY, q = y < .138 ? (y + .138 * (stretch - 1)) / stretch : y;
      return [p.x + (p.z > head.rest.z + .004 ? 0 : 10), q];
    },
    seeds: [[-.006, faceY + .112, .09, .064]],
  });
  kiln.gild(grid(36, 30, skullAt), head, .0065);

  /* Hair: cobalt-glazed blades, swept from an off-centre parting and parted from each other at the ends. */
  const skullC = V(0, faceY + .137, head.rest.z - .013);
  const curl = (az: number, el: number, lift: number, p: Vector3) => {
    const c = cos(el);
    return p.set(skullC.x + sin(az) * c * (.079 + lift), skullC.y + sin(el) * (.108 + lift), skullC.z + cos(az) * c * (.093 + lift));
  };
  const strand = V(), ahead = V(), normal = V(), across = V();
  const blade = (from: [number, number], via: [number, number], to: [number, number], width: number, lift: number, flick: number, tail: number) => {
    const nu = 6, nv = 14;
    const path = (t: number, p: Vector3) => {
      const q = 1 - t;
      const az = q * q * from[0] + 2 * q * t * via[0] + t * t * to[0], el = q * q * from[1] + 2 * q * t * via[1] + t * t * to[1];
      curl(az, el, .004 + lift * sin(pi * min(1, t * .8 + .1)) + flick * t ** 3, p);
      p.z -= tail * t ** 4;
      p.y -= tail * .22 * t ** 3;
    };
    const g = grid(nu, nv, (u, v, p) => {
      const t = 1 - v, w = width * (.35 + .65 * sin(pi * min(1, .16 + .70 * t)) ** .7) * (1 - t ** 5), k = 2 * u - 1;
      path(t, strand); path(t + .01, ahead);
      ahead.sub(strand).normalize();
      normal.copy(strand).sub(skullC).normalize();
      across.crossVectors(normal, ahead).normalize();
      normal.crossVectors(ahead, across);
      p.copy(strand).addScaledVector(across, k * w).addScaledVector(normal, .0045 * (1 - k * k));
    });
    const at = V(); path(0, at);
    const out = at.clone().sub(skullC).normalize();
    kiln.whole(g, head, Hair, at, out, V(1, 0, 0).cross(out).normalize(), .8, 1, k => {
      const u = (k % (nu + 1)) / nu, v = Math.floor(k / (nu + 1)) / nv;
      return [u, 1 - v, min(min(u, 1 - u) * width * 1.6, v * .06 + .0004)];
    });
  };
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    const k = i / 8;
    // The parting runs over the crown, a little towards the offering side.
    const el0 = mix(.70, 2.05, k), front = el0 < pi / 2;
    const start: [number, number] = front ? [.24 + s * .10, el0] : [pi + .2 - s * .24, pi - el0];
    if (!front && s > 0) start[0] = pi - .2;
    if (!front && s < 0) start[0] = -pi + .2;
    const endAz = s * mix(1.92, 2.98, k), endEl = mix(-.60, -.95, k);
    blade(start, [s * mix(1.12, 2.3, k), mix(.86, .62, k)], [endAz, endEl], mix(.021, .027, sin(pi * k)), .009 + .004 * (i % 2), .012 + .012 * (i % 3), .030 + .022 * ((i * 2) % 3));
  }
  for (const a of [-.42, .30, -.06]) blade([pi + a * .7, 1.05], [pi + a, .45], [pi + a * 1.15, -.92 + a * .2], .029, .012, .016, .022);
  // One long forelock stays free of the rest.
  blade([.16, .86], [-.62, .92], [-1.22, -.52], .013, .016, .020, -.006);
  blade([.30, .84], [.98, .90], [1.50, -.12], .012, .013, .010, .0);

  /* A ginger jar the size of a plum, thrown, dropped and mended. */
  const jarForm = cut([[-.045, .003, .003], [-.0445, .017, .017], [-.041, .0205, .0205], [-.024, .034, .034], [-.004, .0405, .0405], [.014, .036, .036], [.027, .021, .021], [.034, .0155, .0155], [.042, .0165, .0165], [.047, .021, .021]], undefined, 32, 2);
  kiln.shatter(jarForm, { bone: jar, kind: Jar, size: () => .032, warp: .004, thick: .0025, gap: () => .0014, loose: () => .22, blue: tint(.16), shaft: .008, paint: p => [(p.y + .004 - .012 * sin(2 * Math.atan2(p.x, p.z))) / .013, Math.atan2(p.x, p.z) * .04] });
  kiln.gild(jarForm, jar, .003);

  const fired = kiln.build();

  /* ------------------------------------------------------------- materials */

  const bones = skeleton.map(() => new Matrix4());
  while (bones.length < BONES) bones.push(new Matrix4());
  const u = {
    bones: { value: bones }, clock: { value: 0 }, open: { value: 1 }, voice: { value: 0 }, form: { value: 1 },
    petals: { value: new Vector2() }, drift: { value: new Vector2() }, adrift: { value: 0 }, jar: { value: V() },
    seam: { value: new Color() }, dusk: { value: 0 }, flash: { value: 0 }, blink: { value: 0 }, gaze: { value: new Vector2() }, smile: { value: 0 },
  };
  const hook = (shader: WebGLProgramParametersWithUniforms) => { Object.assign(shader.uniforms, u); };

  const glaze = new MeshPhysicalMaterial({ color: 0xb9c0cc, roughness: .34, clearcoat: 1, clearcoatRoughness: .07, side: DoubleSide });
  glaze.customProgramCacheKey = () => 'kintsu-glaze';
  glaze.onBeforeCompile = shader => {
    hook(shader);
    shader.vertexShader = placing + `
      attribute vec4 paint;
      varying vec4 vPaint; varying vec3 vRest; varying vec2 vPiece;
      ` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal=normal, shardP=position; place(shardP,objectNormal);
        vPaint=paint; vRest=position; vPiece=vec2(info.x,info.z);`)
      .replace('#include <begin_vertex>', 'vec3 transformed=shardP;');
    shader.fragmentShader = noise + `
      varying vec4 vPaint; varying vec3 vRest; varying vec2 vPiece;
      uniform vec3 seam; uniform float clock, dusk, flash, blink, smile, voice; uniform vec2 gaze;
      float gWall, gGold, gBlue;
      float line(float d, float w){ float f=fwidth(d)+1e-5; return 1.-smoothstep(w-f,w+f,abs(d)); }
      float fill(float d){ float f=fwidth(d)+1e-5; return smoothstep(-f,f,d); }
      ` + shader.fragmentShader
      .replace('#include <color_fragment>', `
        gWall=step(vPaint.z,-.01); gGold=0.; gBlue=0.;
        float kind=floor(vPiece.y+.5);
        vec3 cobalt=mix(vec3(.003,.014,.13),vec3(.010,.050,.34),noise3(vRest*46.));
        if (gWall<.5) {
          if (kind==0. || kind==5.) {
            float c=vPaint.x, y=vRest.y;
            float w=noise3(vRest*vec3(26.,9.,26.));
            // Loaded brush: a body of wash, then separate hairs that run dry.
            float bank=1.-smoothstep(.80,1.02,abs(c)+.26*(w-.5));
            float hairs=.5+.5*sin(c*15.+5.*w+2.*sin(y*21.));
            float ink=bank*(.34+.66*smoothstep(.28,.8,hairs));
            ink=max(ink,.85*line(abs(c)-1.17-.1*w,.030)*step(.3,w));
            ink=max(ink,.50*line(abs(c)-1.36-.2*w,.020)*step(.45,w));
            // The far side of the turn, where the bearing wraps, stays bare.
            ink*=1.-step(1.9,vPaint.y);
            gBlue=mix(ink,1.,vPaint.w);
            if (vPaint.w>.5) {
              // Overglaze: a fine gilt wave across the solid pieces.
              vec2 g=vec2(atan(vRest.x,vRest.z)*7.,vRest.y*30.);
              g.x+=.5*mod(floor(g.y),2.);
              float d=length(vec2(fract(g.x)-.5,fract(g.y)*.72));
              gGold=.65*(line(d-.46,.022)+line(d-.31,.018))*step(.25,noise3(vRest*30.));
            }
          } else if (kind==1. && vPaint.x>5.) { gBlue=smoothstep(.088,.094,vPaint.y);
          } else if (kind==1.) {
            vec2 m=vPaint.xy*1000.;
            float s=sign(m.x), e=(abs(m.x)-33.)/17.2, yy=m.y;
            float edge=132.+1.3*e;
            float top=mix(edge+5.3-6.0*e*e, edge-1.9+1.0*e*e, blink), low=edge-3.3+3.0*e*e;
            float lens=min(top-yy,yy-low);
            float inside=fill(lens)*step(abs(e),1.12);
            vec2 eye=vec2(abs(m.x)-33.-s*gaze.x*3.6, yy-edge-.7+gaze.y*1.8);
            float r=length(eye*vec2(1.,.96));
            vec3 white=vec3(.80,.86,.95);
            float iris=1.-smoothstep(4.7,5.2,r);
            vec3 ring=mix(vec3(.02,.09,.42),vec3(.10,.36,.86),smoothstep(1.6,4.7,r));
            vec3 eyeC=mix(white,ring,iris);
            eyeC=mix(eyeC,vec3(.004,.010,.05),1.-smoothstep(1.8,2.2,r));
            eyeC=mix(eyeC,vec3(1.),1.-smoothstep(.55,.95,length(eye-vec2(-1.3*s,1.5))));
            eyeC*=.62+.38*smoothstep(0.,2.4,top-yy);
            diffuseColor.rgb=mix(diffuseColor.rgb,eyeC,inside);
            gGold=max(gGold,inside*.8*(1.-smoothstep(.35,.75,abs(r-4.1))));
            float wing=smoothstep(-1.1,1.25,e);
            float lash=line(yy-top-.45*wing,.6+.95*wing)*step(-1.03,e)*step(e,1.30);
            float crease=.45*line(yy-(edge+8.2-3.2*e*e),.28)*step(abs(e),1.0);
            float b=(abs(m.x)-34.)/19.;
            float brow=line(yy-(154.2+.5*b-3.9*b*b),1.5*sqrt(max(0.,1.-pow(abs(b*.96+.05),2.4)))+.05)*step(abs(b),1.);
            gBlue=max(max(max(lash,crease),brow*.84),smoothstep(-1.5,1.5,m.y-201.+.0135*m.x*m.x));
            float mx=abs(m.x);
            float mid=70.4+(1.2+1.4*smile)*pow(mx/22.,2.);
            float up=4.7*(1.-pow(mx/21.5,1.7))+.75*exp(-pow((mx-5.)/3.,2.))-.8*exp(-mx*mx/5.);
            float dn=6.1*(1.-pow(mx/19.,2.2));
            float lips=fill(min(mid+up-yy,yy-mid+dn))*step(mx,21.);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.42,.36),lips*.62);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.22,.07,.09),.8*line(yy-mid,.36+1.5*voice*(1.-pow(mx/20.,2.)))*step(mx,20.));
            float blush=exp(-pow((mx-47.)/15.,2.)-pow((yy-107.)/11.,2.));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.70,.62),.24*blush);
          } else if (kind==2.) {
            float hair=sin(vPaint.x*46.+3.*noise3(vRest*vec3(60.,20.,60.)));
            gBlue=.9+.1*hair; cobalt*=.62+.34*hair*hair+.45*vPaint.y;
            gGold=.35*line(vPaint.x-.5+.05*sin(vPaint.y*8.),.010)*step(.2,vPaint.y);
          } else if (kind==3.) {
            float q=abs(vPaint.x), t=vPaint.y;
            float vein=line(q-.20*t-.16*fract(t*7.),.035)*(1.-q);
            gBlue=mix(max(.75*vein*(1.-t),smoothstep(.55,1.05,t+.22*q)),1.,vPaint.w);
            gGold=.8*line(vPaint.x,.05*(1.1-t));
          }
        }
        if (kind==1.) diffuseColor.rgb*=vec3(1.17,1.10,1.02);
        diffuseColor.rgb=mix(diffuseColor.rgb,cobalt,gBlue);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.92,.55,.18),clamp(max(gWall,gGold),0.,1.));
        if (!gl_FrontFacing && gWall<.5 && kind!=3.) diffuseColor.rgb=mix(vec3(.003,.012,.085),vec3(.007,.028,.17),noise3(vRest*30.));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.24,gBlue*.6);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gWall<.5) {
          // The glaze draws back from every broken edge, so it rounds over and pools.
          float h=-.0021*exp(-max(0.,vPaint.z)/.0022)+.00016*noise3(vRest*34.);
          vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
          vec3 r1=cross(dy,normal), r2=cross(normal,dx);
          float det=dot(dx,r1)*faceDirection;
          vec3 grad=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);
          normal=normalize(abs(det)*normal-grad);
        }`)
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n clearcoatNormal=normal;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        // Bisque on the face, gloss everywhere else.
        if (kind==1. && gBlue<.5) { material.clearcoat*=.22; material.roughness=.52; }
        if (kind==2.) material.clearcoat*=.55;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edgeD=max(0.,vPaint.z);
        float rimF=pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),2.6);
        float tide=.72+.28*sin(clock*1.6-vRest.y*7.+vPiece.x*2.);
        float leak=exp(-edgeD/.0016)*1.15*(1.-.35*gBlue)+exp(-edgeD/.0075)*.24*(1.-.85*gBlue)*(gl_FrontFacing?1.:.25);
        float thin=vPiece.y>1.5&&vPiece.y<2.5?.55:vPiece.y>3.5&&vPiece.y<4.5?.45:1.;
        totalEmissiveRadiance+=seam*leak*thin*tide*(1.+1.6*flash)*(1.-gWall);
        totalEmissiveRadiance+=seam*gWall*(1.05+.8*flash);
        totalEmissiveRadiance+=seam*gGold*(.34+.3*dusk);
        // Lit from within: thin china passes a little of the light behind it.
        totalEmissiveRadiance+=diffuseColor.rgb*(1.-gWall)*mix(.05,.05+.17*pow(abs(dot(normal,normalize(vViewPosition))),1.5),dusk);
        totalEmissiveRadiance+=seam*dusk*(1.-gWall)*(1.-.8*gBlue)*(exp(-edgeD/.011)*.30+.035)*(kind==1.?.5:1.);
        totalEmissiveRadiance+=vec3(.20,.42,1.)*rimF*mix(.10,.5,dusk)*(gl_FrontFacing?1.:.3);
        if (!gl_FrontFacing) totalEmissiveRadiance+=vec3(.004,.022,.10)*(1.+dusk);
        if (kind==1.) totalEmissiveRadiance+=diffuseColor.rgb*mix(vec3(.13,.115,.10),vec3(.34,.27,.21),dusk);`);
  };
  const shadow = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  shadow.customProgramCacheKey = () => 'kintsu-shadow';
  shadow.onBeforeCompile = shader => {
    hook(shader);
    shader.vertexShader = placing + shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=position, unused=vec3(0.,0.,1.); place(transformed,unused);');
  };

  const gilt = new ShaderMaterial({
    uniforms: u,
    vertexShader: `
      attribute float bone;
      uniform mat4 bones[${BONES}];
      varying vec3 vN, vE, vP; varying float vJar;
      void main(){
        mat4 m=bones[int(bone+.5)];
        vec4 p=modelViewMatrix*m*vec4(position,1.);
        vN=normalMatrix*mat3(m)*normal; vE=-p.xyz; vP=position; vJar=step(abs(bone-${jar.id}.),.1);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: noise + `
      varying vec3 vN, vE, vP; varying float vJar;
      uniform vec3 seam; uniform float clock, form, flash, voice, dusk;
      void main(){
        // The gold is poured from the feet up, just behind the arriving pieces.
        float level=form*2.-.62*clamp(vP.y/1.8,0.,1.)-.36*noise3(vP*24.)-.55;
        if (vJar<.5 && level<0.) discard;
        vec3 n=normalize(vN);
        float face=abs(dot(n,normalize(vE)));
        float flow=noise3(vec3(vP.x*30.,vP.y*13.-clock*.55,vP.z*30.));
        float vein=exp(-pow((flow-.5)*11.,2.));
        float sun=max(0.,dot(n,normalize(vec3(-.5,.75,.45))));
        vec3 c=seam*(.34+.32*sun+.55*vein+.55*pow(1.-face,2.));
        c+=vec3(1.,.86,.62)*(pow(max(0.,dot(n,normalize(vec3(-.4,.55,.8)))),22.)*.55);
        c+=seam*(flash+.7*voice*exp(-abs(vP.y-1.3)*5.));
        if (vJar<.5) c+=vec3(1.,.9,.7)*exp(-level*34.)*step(form,.995);
        gl_FragColor=vec4(c*(1.-.12*dusk),1.);
        #include <colorspace_fragment>
      }`,
  });

  const shine = new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: DoubleSide,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: placing + `
      attribute float along;
      varying float vAlong, vPower;
      void main(){
        vec3 p=position, n=axis;
        place(p,n);
        vAlong=along;
        float mine=arrived(centre.y,info.x);
        vPower=(info.z==${Jar}.?1.:smoothstep(.8,1.,mine))*(.35+.65*pow(.5+.5*sin(clock*.7+info.x*6.28+centre.y*6.),2.));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying float vAlong, vPower;
      uniform vec3 seam; uniform float open, flash, dusk;
      void main(){
        float a=pow(1.-vAlong,2.2)*vPower*(.20+.09*open+.9*flash)*(.85+.4*dusk);
        gl_FragColor=vec4(seam*a,a*.12);
        #include <colorspace_fragment>
      }`,
  });

  const china = new Mesh(fired.shards, glaze), core = new Mesh(fired.gold, gilt), rays = new Mesh(fired.rays, shine);
  china.customDepthMaterial = shadow;
  for (const m of [china, core, rays]) { m.frustumCulled = false; figure.add(m); }
  // The gold never reaches past the porcelain, which casts for both.
  core.onBeforeShadow = () => { core.geometry.setDrawRange(0, 0); };
  core.onAfterShadow = () => { core.geometry.setDrawRange(0, Infinity); };

  const serpent = makeSerpent();
  figure.add(serpent.group);
  const pearl = light(.006, TONE.light);
  const warmth = glow(TONE.light, .30, .3), heart = glow(0x8fb2ff, 1.05, .1), pool = glow(TONE.light, .7, .16);
  heart.position.set(0, 1.25, -.16);
  pool.position.set(0, .05, 0);
  figure.add(pearl, warmth, heart, pool);

  /* --------------------------------------------------------------- posing */

  const down = V(0, -1, 0), T = V(), D = V(), E = V(), pole = V(), F = V(), N = V(), X = V();
  const qf = new Quaternion(), qh = new Quaternion(), inv = new Matrix4(), basis = new Matrix4();
  const upperL = 1.392 - 1.118, foreL = 1.118 - wristY;
  /** Wrist, finger direction and palm direction, all in the figure's own space. */
  function reach(arm: typeof arms[number], wrist: Vector3, fingers: Vector3, palm: Vector3) {
    inv.copy(chest.node.matrixWorld).invert();
    T.copy(wrist).applyMatrix4(inv).sub(arm.shoulder);
    const l = MathUtils.clamp(T.length(), .16, upperL + foreL - .006);
    D.copy(T).normalize();
    const along = (upperL ** 2 - foreL ** 2 + l * l) / (2 * l), h = sqrt(max(0, upperL ** 2 - along ** 2));
    pole.set(arm.s * .62, -.62, -.55);
    pole.addScaledVector(D, -pole.dot(D)).normalize();
    E.copy(D).multiplyScalar(along).addScaledVector(pole, h);
    T.copy(D).multiplyScalar(l).sub(E).normalize();
    arm.upper.node.quaternion.setFromUnitVectors(down, E.normalize());
    qf.setFromUnitVectors(down, T);
    arm.fore.node.quaternion.copy(arm.upper.node.quaternion).invert().multiply(qf);
    F.copy(fingers).normalize();
    N.copy(palm).addScaledVector(F, -palm.dot(F)).normalize();
    F.negate();
    X.crossVectors(F, N);
    qh.setFromRotationMatrix(basis.makeBasis(X, F, N));
    qf.premultiply(chest.node.quaternion).premultiply(hips.node.quaternion);
    arm.hand.node.quaternion.copy(qf.invert()).multiply(qh);
  }

  // idle, listening, thinking, speaking, needs-you, approved, unbound
  const order = ['idle', 'listening', 'thinking', 'speaking', 'needs-you', 'approved', 'unbound'] as const;
  type Pose = { wrist: number[]; fingers: number[]; palm: number[]; curl: number };
  const give: Pose[] = [
    { wrist: [.335, 1.115, .150], fingers: [.16, .12, 1], palm: [-.12, 1, -.06], curl: .30 },
    { wrist: [.300, 1.085, .150], fingers: [-.06, .06, 1], palm: [-.12, 1, 0], curl: .34 },
    { wrist: [.295, 1.125, .170], fingers: [-.18, .14, 1], palm: [-.1, 1, 0], curl: .36 },
    { wrist: [.305, 1.125, .160], fingers: [.14, .12, 1], palm: [-.1, 1, 0], curl: .26 },
    { wrist: [.238, 1.125, .222], fingers: [.06, .06, 1], palm: [0, 1, 0], curl: .20 },
    { wrist: [.150, 1.095, .235], fingers: [-.72, .10, .72], palm: [-.1, 1, 0], curl: .42 },
    { wrist: [.200, 1.020, .180], fingers: [-.2, -.3, 1], palm: [0, 1, .2], curl: .4 },
  ];
  const free: Pose[] = [
    { wrist: [-.268, .905, .085], fingers: [-.16, -1, .34], palm: [.62, -.1, -.5], curl: .32 },
    { wrist: [-.150, 1.215, .165], fingers: [.86, .46, .10], palm: [.05, -.06, -1], curl: .16 },
    { wrist: [-.082, 1.372, .185], fingers: [.40, .82, -.10], palm: [.35, -.1, -.9], curl: .62 },
    { wrist: [-.290, 1.165, .235], fingers: [-.42, .34, .86], palm: [.22, .92, -.22], curl: .20 },
    { wrist: [-.255, 1.045, .245], fingers: [-.18, -.10, 1], palm: [.14, 1, .16], curl: .18 },
    { wrist: [-.118, 1.095, .225], fingers: [.76, .10, .66], palm: [.1, 1, 0], curl: .42 },
    { wrist: [-.220, .900, .080], fingers: [0, -1, .2], palm: [.6, 0, -.5], curl: .3 },
  ];
  const blend = (poses: Pose[], key: 'wrist' | 'fingers' | 'palm', w: number[], out: Vector3) => {
    out.set(0, 0, 0);
    for (let i = 0; i < 7; i++) { out.x += poses[i][key][0] * w[i]; out.y += poses[i][key][1] * w[i]; out.z += poses[i][key][2] * w[i]; }
    return out;
  };
  const wrist = V(), fingers = V(), palm = V(), jarAt = V(), hold = V(), away3 = V(.02, 1.08, .06);
  const gold = new Color(1, .60, .20), amber = new Color(1, .43, .05), mint = new Color(.16, .95, .58);
  const w: number[] = new Array(7).fill(0);
  const sums = (a: number[]) => { let n = 0; for (let i = 0; i < 7; i++) n += a[i] * w[i]; return n; };
  const opening = [1, .62, 3.7, .85, .8, 0, 1.6], leftPetal = [.66, 1.06, .34, .92, 1.0, .18, .2], rightPetal = [.86, .72, .62, .84, 1.22, .26, .2];
  const spread = new Follow(1, .16), wideL = new Follow(.66, .15), wideR = new Follow(.86, .15), sway = new Follow(0, .2), haul = new Follow(0, .2);
  let walk = 0, gait = 0;

  return {
    root,
    update(f) {
      const still = f.reduced, t = still ? 2.2 : f.time, dt = still ? 0 : f.dt;
      order.forEach((m, i) => { w[i] = f.weight[m]; });
      const [, listen, think, speak, need, yes, gone] = w;
      const beat = still ? 0 : f.beat, voice = still ? .4 * speak : f.voice;
      const show = step(f.presence, 0, 1);
      root.visible = f.presence > .001;
      const form = step(f.presence, .06, 1) * (1 - step(gone, .06, .96));

      /* Stance. Weight on one leg, a slow rise through the ribs. */
      const breath = sin(t * 1.35), slow = sin(t * .47 + .6);
      const speed = still ? 0 : min(1, Math.hypot(f.travel.x, f.travel.z) * 1.7);
      gait = dt > 0 ? MathUtils.damp(gait, speed, 7, dt) : speed;
      walk += dt * 6.4 * gait;
      const nod = yes * (.10 + .22 * beat);
      figure.rotation.set(0, 0, 0);
      hips.node.position.set(.010 + .004 * slow, .95 - .004 * gait + .003 * breath, 0);
      hips.node.rotation.set(0, .05 * slow - .07 + .06 * sin(walk) * gait, -.028);
      chest.node.rotation.set(-.018 + .010 * breath + .07 * listen + .035 * think + .05 * need + nod * .75,
        .05 - .04 * slow + .22 * f.look.yaw * listen - .05 * think + .03 * speak * sin(t * 1.7), .046 - .012 * slow - .03 * listen + .02 * think);
      const attend = .45 * w[0] + .95 * listen + .85 * speak + .9 * need + .8 * yes + .2 * think;
      const yaw = .20 * w[0] * (1 + .5 * slow) + .30 * think + .05 * need + f.look.yaw * attend * .8;
      neck.node.rotation.set(.03 * listen + .3 * nod, yaw * .35, 0);
      head.node.rotation.set(.045 + .012 * breath + .20 * think - .02 * need + .6 * nod + .05 * voice + f.look.pitch * attend * .7,
        yaw * .65, .030 - .13 * listen + .075 * think + .03 * speak * sin(t * 2.1) - .05 * need, 'YXZ');
      for (const l of legs) {
        const swing = sin(walk + (l.s > 0 ? 0 : pi)) * gait, bend = max(0, cos(walk + (l.s > 0 ? 0 : pi))) * gait;
        const ease = l.s < 0 ? 1 - gait : 0;
        l.thigh.node.rotation.set(-.30 * swing - .12 * ease, .16 * l.s, .028 + .045 * l.s);
        l.shin.node.rotation.set(.42 * bend + .20 * ease, 0, -.045 * l.s);
        l.foot.node.rotation.set(-.06 * swing - .07 * ease, .05 * l.s, 0);
      }
      rig.updateMatrixWorld(true);

      /* The offering hand floats the jar. The free hand answers. */
      blend(give, 'wrist', w, wrist); blend(give, 'fingers', w, fingers); blend(give, 'palm', w, palm);
      wrist.y += .008 * sin(t * 1.35 - .5) - .05 * nod * .4;
      wrist.z += .018 * need * sin(t * 2.0);
      reach(arms[0], wrist, fingers, palm);
      jarAt.copy(wrist).addScaledVector(fingers.normalize(), .088).addScaledVector(palm.normalize(), .098 + .012 * sin(t * 1.1) + .02 * beat * yes);
      const curlR = sums(give.map(p => p.curl));
      blend(free, 'wrist', w, wrist); blend(free, 'fingers', w, fingers); blend(free, 'palm', w, palm);
      wrist.y += .007 * sin(t * 1.35 - 1.1) + speak * (.020 * sin(t * 2.3) + .03 * voice);
      wrist.x -= speak * .016 * sin(t * 1.6);
      fingers.y += .14 * speak * sin(t * 2.3 - .7);
      reach(arms[1], wrist, fingers, palm);
      const curlL = sums(free.map(p => p.curl));
      for (const a of arms) {
        const curl = a.s > 0 ? curlR : curlL;
        a.fingers.forEach((chain, i) => {
          if (i === 4) {
            chain[0].node.rotation.set(-.32 - .25 * curl, 0, a.s * (.66 - .2 * curl));
            chain[1].node.rotation.set(-.22 - .3 * curl, 0, -a.s * .12);
            return;
          }
          const each = curl * (.72 + .17 * i) + .035 * sin(t * 1.3 + i * .8 + a.s);
          chain[0].node.rotation.set(-each * .75, 0, a.s * (.075 - .05 * i));
          chain[1].node.rotation.x = -each * 1.05 - .05;
          chain[2].node.rotation.x = -each * .7 - .03;
        });
      }

      /* When it goes, everything folds into the jar, which waits with its serpent asleep. */
      hold.copy(jarAt).lerp(away3, max(step(gone, .2, 1), 1 - step(f.presence, .35, 1)));
      hold.y += .010 * gone * sin(t * .9);
      const size = 1.06 * step(f.presence, 0, .22);
      jar.node.position.copy(hold);
      jar.node.scale.setScalar(max(1e-4, size));
      jar.node.rotation.set(.05 * sin(t * .8), t * .22 + 1.2 * think * sin(t * .5), .05 * sin(t * .67 + 1) - .10 * listen);
      rig.updateMatrixWorld(true);
      skeleton.forEach((b, i) => {
        bones[i].copy(b.node.matrixWorld);
        inv.makeTranslation(-b.rest.x, -b.rest.y, -b.rest.z);
        bones[i].multiply(inv);
      });

      u.clock.value = t;
      u.open.value = spread.to(sums(opening) * (1 - .85 * beat * yes), dt);
      u.voice.value = voice;
      u.form.value = form;
      u.petals.value.set(wideR.to(sums(rightPetal) + .10 * beat, dt), wideL.to(sums(leftPetal) + .16 * voice, dt));
      u.drift.value.set(sway.to(still ? 0 : MathUtils.clamp(-f.travel.x * .09, -.08, .08), dt), haul.to(still ? 0 : MathUtils.clamp(-f.travel.z * .09, -.08, .08), dt));
      u.adrift.value = step(gone, .3, 1) * show;
      u.jar.value.copy(hold);
      u.seam.value.copy(gold).lerp(amber, need).lerp(mint, yes * (still ? .95 : limit(.88 + .2 * beat)));
      u.dusk.value = f.night;
      u.flash.value = .8 * yes * beat + .18 * need * (.5 + .5 * sin(t * 2.6)) + .12 * yes;
      const lid = still ? 0 : bell(((t % 5.3) - 4.9) / .075) + bell(((t % 13.1) - 7.2) / .08);
      u.blink.value = min(1, lid + .36 * think + .75 * nod);
      u.gaze.value.set(MathUtils.clamp(f.look.yaw * .9 + .35 * think - .1, -1, 1), MathUtils.clamp(f.look.pitch + .5 * think, -.8, .8));
      u.smile.value = .35 + .8 * yes + .4 * speak + .3 * listen;

      serpent.update(t, w, hold, size, voice, beat, f.look.yaw, f.night, u.seam.value, pearl.position);
      pearl.scale.setScalar(max(1e-4, size * (.0052 + .0075 * need * (1 + .16 * sin(t * 2.6)) + .0075 * yes + .001 * sin(t * 2))));
      pearl.signal(need, yes);
      warmth.position.copy(hold);
      warmth.material.color.copy(u.seam.value);
      warmth.material.opacity = show * (.24 + .20 * need + .3 * beat + .12 * f.night);
      heart.material.opacity = form * (.05 + .10 * f.night);
      pool.material.opacity = (.35 + .65 * form) * show * (.10 + .10 * f.night);
    },
  };
}

/* ----------------------------------------------------------------- serpent */

/** Steam that remembers being a river. One tube, one dorsal frill and one loose sleeve of vapour
 * follow a spine that always starts in the mouth of the jar. */
function makeSerpent() {
  const group = new Group();
  const segments = 84, sides = 12, ring = sides + 1, rows = segments + 1;
  const count = rows * ring * 2 + rows * 4;
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), code: number[] = [], index: number[] = [];
  for (let layer = 0; layer < 2; layer++) for (let j = 0; j < rows; j++) for (let i = 0; i < ring; i++) {
    code.push(j / segments, i / sides, layer);
    if (j === segments || i === sides) continue;
    const k = layer * rows * ring + j * ring + i;
    index.push(k, k + 1, k + ring + 1, k, k + ring + 1, k + ring);
  }
  const frill = rows * ring * 2;
  for (let j = 0; j < rows; j++) for (let i = 0; i < 4; i++) {
    code.push(j / segments, i / 3, 2);
    if (j === segments || i === 3) continue;
    const k = frill + j * 4 + i;
    index.push(k, k + 1, k + 5, k, k + 5, k + 4);
  }
  const g = new BufferGeometry();
  const at = new Float32BufferAttribute(position, 3).setUsage(DynamicDrawUsage), nr = new Float32BufferAttribute(normal, 3).setUsage(DynamicDrawUsage);
  g.setAttribute('position', at); g.setAttribute('normal', nr);
  g.setAttribute('code', new Float32BufferAttribute(code, 3));
  g.setIndex(index);

  const uniforms = { clock: { value: 0 }, level: { value: 1 }, dusk: { value: 0 }, seam: { value: new Color() }, signal: { value: 0 }, voice: { value: 0 } };
  const material = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: DoubleSide,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute vec3 code; varying vec3 vCode, vN, vE;
      void main(){ vec4 p=modelViewMatrix*vec4(position,1.); vCode=code; vN=normalMatrix*normal; vE=-p.xyz; gl_Position=projectionMatrix*p; }`,
    fragmentShader: noise + `
      varying vec3 vCode, vN, vE;
      uniform float clock, level, dusk, signal, voice; uniform vec3 seam;
      void main(){
        float s=vCode.x, a=vCode.y, layer=vCode.z;
        float face=abs(dot(normalize(vN),normalize(vE))), rim=pow(1.-face,1.7);
        vec3 water=vec3(.05,.24,.95), foam=vec3(.66,.90,1.);
        vec3 c; float o;
        if (layer<.5) {
          // Overlapping ripples for scales, with a current running through them to the head.
          vec2 q=vec2(s*64.,a*8.); q.y+=.5*mod(floor(q.x),2.);
          float d=length(vec2(fract(q.x),(fract(q.y)-.5)*1.25));
          float scale=1.-smoothstep(.05,.13,abs(d-.72));
          float current=pow(.5+.5*sin(s*46.-clock*3.4+sin(a*12.566)*1.4),5.);
          c=water*(.20+.35*rim)+foam*(.80*rim+.20*scale+.34*current);
          c+=seam*(.9*exp(-s*9.)+.30*current*signal+.5*signal*rim);
          o=.74+.2*rim;
          float root=smoothstep(.0,.07,s); c*=root; o*=root;
        } else if (layer<1.5) {
          float n=noise3(vec3(a*7.,s*15.-clock*.9,clock*.25))*noise3(vec3(a*15.+3.,s*32.-clock*1.7,2.));
          float wisp=smoothstep(.20,.62,n)*pow(face,1.4)*sin(3.1416*min(1.,s*1.05));
          c=mix(foam,seam,.35*signal+.4*exp(-s*5.))*wisp*.20; o=wisp*.07;
        } else if (layer<2.5) {
          float ray=.5+.5*sin(s*230.+a*3.);
          float fade=pow(1.-a,.8);
          c=(foam*(.12+.40*ray)+water*.35)*fade*.75; o=.40*fade;
        } else if (layer<3.5) {
          c=water*(.40+.35*face)+foam*(1.25*rim+.20)+seam*.4*signal*rim; o=.80;
        } else if (layer<4.5) {
          c=foam*(.75+.4*rim)+seam*.18; o=.5;
        } else { c=vec3(1.,.80,.42)*1.25; o=1.; }
        c*=1.+.35*voice;
        gl_FragColor=vec4(c*level*(1.-.14*dusk),o*level);
        #include <colorspace_fragment>
      }`,
  });
  const river = new Mesh(g, material);
  river.frustumCulled = false;
  river.renderOrder = 3;

  /* The head: a long soft muzzle, two swept fins, two reed-like horns and whiskers. */
  const hp: number[] = [], hn: number[] = [], hc: number[] = [], hi: number[] = [];
  const join = (part: BufferGeometry, layer: number) => {
    const start = hp.length / 3, p = part.attributes.position.array, n = part.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) { hp.push(p[i], p[i + 1], p[i + 2]); hn.push(n[i], n[i + 1], n[i + 2]); hc.push(.5, .5, layer); }
    for (const i of part.index!.array) hi.push(start + i);
  };
  join(cut([[-.010, .0085, .0085], [0, .0105, .0105, -.001], [.010, .0135, .0120, -.0015], [.020, .0128, .0110, -.001], [.030, .0088, .0078, .001], [.040, .0072, .0060, .002], [.048, .0068, .0056, .0018], [.054, .0045, .0040, .0015], [.0565, .0008, .0008, .0015]], (p) => {
    // Rolled a quarter turn below, so -z here is the brow.
    if (p.z < 0) p.z -= .0036 * bell((Math.abs(p.x) - .0075) / .0035) * bell((p.y - .019) / .006) + .0022 * bell((Math.abs(p.x) - .0035) / .002) * bell((p.y - .049) / .004);
  }, 24, 5).rotateX(pi / 2), 3);
  for (const s of [-1, 1]) {
    const tube = (r: number, ...points: number[][]) => join(new TubeGeometry(new CatmullRomCurve3(points.map(([x, y, z]) => V(x * s, y, z))), 18, r, 6), 4);
    tube(.0011, [.005, .010, .010], [.010, .020, -.002], [.012, .030, -.020], [.017, .036, -.034]);
    tube(.0008, [.0105, .023, -.006], [.017, .029, -.012], [.021, .036, -.013]);
    tube(.0006, [.0055, .001, .046], [.018, .000, .050], [.027, -.008, .038], [.033, -.007, .020], [.041, .002, .008]);
    join(grid(6, 12, (a, v, p) => {
      const long = .012 + .026 * sin(pi * (.15 + .8 * a)) ;
      p.set(s * (.0115 + v * long * .72), .003 + (a - .5) * .017 * (1 - .3 * v) + .008 * v * v, .006 - v * long);
    }), 4);
    const eye = cut([[-.0019, .0002, .0002], [-.0012, .0015, .0015], [0, .0020, .0020], [.0012, .0015, .0015], [.0019, .0002, .0002]], undefined, 10, 2);
    eye.scale(.55, .8, 1.15).translate(s * .0112, .0054, .0215);
    join(eye, 5);
  }
  const hg = new BufferGeometry();
  hg.setAttribute('position', new Float32BufferAttribute(hp, 3));
  hg.setAttribute('normal', new Float32BufferAttribute(hn, 3));
  hg.setAttribute('code', new Float32BufferAttribute(hc, 3));
  hg.setIndex(hi);
  const face = new Mesh(hg, material);
  face.frustumCulled = false;
  face.renderOrder = 4;
  group.add(river, face);

  const spine = Array.from({ length: rows }, () => V());
  const tan = V(), nor = V(), bin = V(), look = V(), P = V(), O = V(), up = V(0, 1, 0), m = new Matrix4();
  //            idle listen think speak  need  yes  gone
  const rise = [.255, .175, .125, .285, .270, .245, .062], wide = [.074, .070, .098, .070, .060, .088, .060];
  const turns = [1.30, 1.05, 1.75, 1.45, .85, 1.12, 1.95], lean = [.030, .070, .0, .050, .045, 0, 0];
  const sum = (a: number[], w: number[]) => { let n = 0; for (let i = 0; i < 7; i++) n += a[i] * w[i]; return n; };

  return {
    group,
    update(t: number, w: number[], mouth: Vector3, size: number, voice: number, beat: number, yaw: number, night: number, seam: Color, pearl: Vector3) {
      const [, listen, think, speak, need, yes, gone] = w;
      const H = sum(rise, w), R = sum(wide, w), K = sum(turns, w) * 2 * pi, L = sum(lean, w);
      const tip = .55 + .30 * sin(t * .43) + think * t * .0 + 1.1 * think * sin(t * .55) + .8 * gone;
      for (let j = 0; j < rows; j++) {
        const s = j / segments, p = spine[j];
        const a = tip + (s - 1) * K + .16 * sin(s * 9 - t * 1.7);
        const r = R * step(s, .02, .42) * (1 - .42 * step(s, .72, 1) * (1 - yes) * (1 - gone)) * (1 + .10 * sin(s * 13 - t * 2.1)) + .010 * voice * speak * sin(s * 24 - t * 9);
        p.set(sin(a) * r, .040 + H * (s ** 1.08) + .010 * sin(s * 11 - t * 1.9) * (1 - gone), cos(a) * r);
        // The neck draws an S and brings the head round to whoever is there.
        const n = step(s, .66, 1);
        p.z += L * n * n; p.x += L * n * n * yaw * .7;
        p.y += need * .020 * sin(pi * n);
        if (yes > .001) {
          // On a yes it closes a ring around the bead.
          const b = -.5 * pi + step(s, .16, 1) * 2 * pi * .955, rr = .076;
          O.set(cos(b) * rr * step(s, .1, .22), .068 + rr + sin(b) * rr - .03 * (1 - step(s, 0, .16)), .012 * sin(b * .5) + .010 * s);
          p.lerp(O, yes);
        }
      }
      let last = 0;
      nor.set(1, 0, 0);
      for (let j = 0; j < rows; j++) {
        const s = j / segments, p = spine[j];
        tan.subVectors(spine[min(rows - 1, j + 1)], spine[max(0, j - 1)]).normalize();
        nor.addScaledVector(tan, -nor.dot(tan)).normalize();
        bin.crossVectors(tan, nor);
        const body =   .0026 + .0138 * sin(pi * limit(s * .86 + .06)) ** .8 * (1 - .22 * step(s, .8, 1));
        for (let layer = 0; layer < 2; layer++) {
          const r = layer ? body * 2.3 + .006 + .004 * sin(s * 17 - t * 2) : body;
          for (let i = 0; i < ring; i++) {
            const a = i / sides * 2 * pi, k = (layer * rows * ring + j * ring + i) * 3, c = cos(a), d = sin(a);
            const nx = nor.x * c + bin.x * d, ny = nor.y * c + bin.y * d, nz = nor.z * c + bin.z * d;
            position[k] = p.x + nx * r; position[k + 1] = p.y + ny * r; position[k + 2] = p.z + nz * r;
            normal[k] = nx; normal[k + 1] = ny; normal[k + 2] = nz;
          }
        }
        // The frill stands outward from the coil and upward, whichever way the body turns.
        O.copy(up).multiplyScalar(.9); O.x += p.x * 7; O.z += p.z * 7;
        O.addScaledVector(tan, -O.dot(tan)).normalize();
        const tall = (.004 + .013 * sin(pi * s) + .003 * sin(s * 60 - t * 3)) * step(s, .1, .3);
        for (let i = 0; i < 4; i++) {
          const k = (frill + j * 4 + i) * 3, h = body * .8 + tall * i / 3, back = .010 * (i / 3) ** 2;
          position[k] = p.x + O.x * h - tan.x * back; position[k + 1] = p.y + O.y * h - tan.y * back; position[k + 2] = p.z + O.z * h - tan.z * back;
          normal[k] = tan.y; normal[k + 1] = tan.z; normal[k + 2] = tan.x;
        }
        last = j;
      }
      at.array.set(position); nr.array.set(normal);
      at.needsUpdate = nr.needsUpdate = true;

      P.copy(spine[last]);
      tan.subVectors(spine[last], spine[last - 3]).normalize();
      look.set(.45 * yaw + .12 * sin(t * .6), -.12 - .16 * listen + .10 * need + .06 * voice - .35 * gone, 1).normalize();
      look.lerp(tan, .42 + .2 * think + .45 * yes + .3 * gone).normalize();
      bin.crossVectors(up, look).normalize();
      nor.crossVectors(look, bin);
      m.makeBasis(bin, nor, look);
      face.quaternion.setFromRotationMatrix(m);
      face.rotateZ(.22 * listen + .05 * sin(t * .9));
      face.scale.setScalar(1.32);
      face.position.copy(P);

      // The bead it follows: a drop of gold at rest, held up when it needs you, ringed when agreed.
      pearl.copy(P).addScaledVector(look, .088 + .008 * sin(t * 1.3)).addScaledVector(up, .012 + .034 * need + .008 * sin(t * 1.9));
      O.set(0, .144, .01);
      pearl.lerp(O, yes).multiplyScalar(size).add(mouth);
      group.position.copy(mouth);
      group.scale.setScalar(max(1e-4, size));
      uniforms.clock.value = t; uniforms.voice.value = voice; uniforms.dusk.value = night;
      uniforms.seam.value.copy(seam);
      uniforms.signal.value = need + yes * (.6 + .4 * beat);
      uniforms.level.value = 1 - .25 * gone;
    },
  };
}
