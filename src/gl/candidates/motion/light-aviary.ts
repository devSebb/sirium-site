import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, ShaderMaterial, Vector3,
} from 'three';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Hair, Shade, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import { projection } from './projection';
import { sculpt } from './sculpt';

/**
 * Aviary. A woman drawn by a murmuration: every bird has a perch on her gown, sleeve or hair,
 * and flies with the bone beneath it. A sheet of tinted light under the flock keeps her outline.
 *
 * All motion runs on the GPU. The CPU poses nine bones and blends the moods.
 */

type Surface = (a: number, v: number, out: Vector3) => Vector3;
type Row = [y: number, width: number, depth: number, z: number, x: number];
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const smooth = (a: number, b: number, x: number) => { const t = limit((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (a: number) => Math.atan2(sin(a), cos(a));

const PELVIS = 0, CHEST = 1, HEAD = 2, RIGHT = 3, LEFT = 6;
const UPPER = .283, FORE = .243, REACH = UPPER + FORE;
const ROAM = 96;

/** Repeatable noise, so that she is the same woman on every visit. */
function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function loft(rows: Row[], shape?: (p: Vector3, a: number) => void): Surface {
  const last = rows.length - 1;
  return (a, v, out) => {
    const s = limit(v) * last, i = Math.min(last - 1, Math.floor(s)), k = s - i;
    const at = (n: number) => {
      const p = rows[Math.max(0, i - 1)][n], q = rows[i][n], r = rows[i + 1][n], t = rows[Math.min(last, i + 2)][n];
      return q + .5 * k * (r - p + k * (2 * p - 5 * q + 4 * r - t + k * (3 * (q - r) + t - p)));
    };
    out.set(at(4) + sin(a) * at(1), at(0), at(3) + cos(a) * at(2));
    shape?.(out, a);
    return out;
  };
}

// Her weight rests on one hip. The gown is close to the knee and then runs out in a train.
const gown = loft([
  [.045, .335, .285, -.075, -.075], [.13, .285, .25, -.055, -.05], [.27, .222, .2, -.03, -.022],
  [.44, .183, .165, -.012, .002], [.62, .172, .148, -.004, .017], [.78, .182, .143, -.006, .024],
  [.89, .178, .136, -.01, .02], [.98, .148, .114, -.008, .011], [1.065, .119, .094, -.003, .003],
  [1.13, .12, .095, .001, -.001], [1.21, .137, .107, .003, -.002], [1.285, .149, .112, .004, 0],
  [1.35, .159, .102, -.001, 0], [1.396, .162, .085, -.008, 0], [1.426, .142, .07, -.014, 0],
  [1.448, .092, .058, -.019, 0], [1.474, .058, .053, -.019, 0], [1.512, .045, .048, -.013, 0],
  [1.56, .0425, .045, -.006, 0], [1.6, .036, .034, .002, 0],
], (p, a) => {
  const skirt = limit((.8 - p.y) / .76), c = wrap(a);
  const fold = skirt ** 1.25 * (.075 * cos(8 * a + 5 * p.y) + .035 * cos(13 * a - 3 * p.y));
  p.x += sin(a) * .3 * fold;
  p.z += cos(a) * .3 * fold;
  // The forward knee presses against the cloth. The other side falls straight.
  p.z += .042 * bell((c - .5) / .42) * bell((p.y - .5) / .19);
  p.z += .027 * (bell((c - .57) / .36) + bell((c + .57) / .36)) * bell((p.y - 1.262) / .058);
  p.z -= .012 * bell((Math.abs(c) - pi) / .3) * bell((p.y - 1.2) / .16);
});
const gownRows = 19;

const sleeve = loft([
  [-.045, .004, .004, 0, 0], [-.032, .029, .034, 0, 0], [.008, .042, .046, 0, 0], [.08, .043, .045, 0, 0],
  [.18, .039, .041, 0, 0], [UPPER, .034, .036, 0, 0], [.35, .036, .036, 0, 0],
  [.45, .029, .028, 0, 0], [REACH - .012, .022, .019, 0, 0], [REACH + .012, .022, .017, 0, 0],
]);

class Flock {
  readonly at: number[] = [];
  readonly up: number[] = [];
  readonly way: number[] = [];
  readonly bone: number[] = [];
  /** Wingspan in metres, seed, gold, looseness. */
  readonly nature: number[] = [];
  readonly rank: number[] = [];
  constructor(readonly random: () => number) {}
  get count() { return this.rank.length; }

  land(p: Vector3, n: Vector3, d: Vector3, bone: Point, size: number, gold: number, loose: number, rank = -1) {
    this.at.push(p.x, p.y, p.z);
    this.up.push(n.x, n.y, n.z);
    this.way.push(d.x, d.y, d.z);
    this.bone.push(...bone);
    this.nature.push(size, this.random(), gold, loose);
    this.rank.push(rank);
  }

  /** Staggered courses, like coverts on a wing. The courses tighten where the form is small. */
  roost(face: Surface, from: number, to: number, o: {
    size: (p: Vector3, a: number) => number; bone: (p: Vector3) => Point; slant: (p: Vector3, a: number) => number;
    gold: (p: Vector3, a: number) => number; loose?: (p: Vector3) => number;
  }) {
    const p = V(), q = V(), du = V(), dv = V(), n = V();
    let course = 0;
    for (let v = from; v < to; course++) {
      let girth = 0;
      face(0, v, q);
      for (let i = 1; i <= 24; i++) { face(i * pi / 12, v, p); girth += p.distanceTo(q); q.copy(p); }
      const typical = Math.max(.016, o.size(p, pi)), count = Math.max(5, Math.round(girth / (typical * .76)));
      for (let i = 0; i < count; i++) {
        const a = (i + (course % 2) * .5 + (this.random() - .5) * .22) * 2 * pi / count;
        const w = Math.min(to, v + (this.random() - .5) * .0045);
        face(a, w, p);
        const eddy = sin(p.x * 13 + p.y * 9.5) * sin(p.y * 7.2 - p.z * 11 + 1.1);
        const size = o.size(p, a) * (1 + .24 * eddy);
        if (size <= 0) continue;
        face(a + .02, w, du).sub(p).normalize();
        face(a, Math.min(1, w + .002), dv).sub(p).normalize();
        n.crossVectors(du, dv).normalize();
        dv.addScaledVector(du, o.slant(p, a) + .42 * eddy).normalize();
        this.land(p, n, dv, o.bone(p), size * (.9 + .24 * this.random()), o.gold(p, a), Math.max(o.loose?.(p) ?? 0, this.random() < .035 ? .62 : 0));
      }
      face(0, v, p); face(0, Math.min(1, v + .004), q);
      const climb = Math.max(.02, Math.abs(q.y - p.y) / .004);
      v += typical * .56 / climb;
    }
  }
}

/** One sheet of paper with a ridge down the back, two creased wings and a forked tail. */
function swallow() {
  const pos: number[] = [], bary: number[] = [];
  const tri = (...p: Point[]) => { p.forEach((x, i) => { pos.push(...x); bary.push(+(i === 0), +(i === 1), +(i === 2)); }); };
  const nose: Point = [0, .012, .4], back: Point = [0, .085, .1], rump: Point = [0, .03, -.24];
  for (const s of [-1, 1]) {
    const side: Point = [s * .064, 0, .12], root: Point = [s * .05, .012, .19], heel: Point = [s * .045, .008, -.08];
    const wrist: Point = [s * .25, .05, .2], crook: Point = [s * .23, .012, -.01], tip: Point = [s * .54, .012, -.25];
    tri(nose, side, back);
    tri(back, side, rump);
    tri(root, heel, wrist);
    tri(heel, crook, wrist);
    tri(wrist, crook, tip);
    tri([0, .018, -.17], [s * .055, .01, -.21], [s * .15, .015, -.56]);
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('bary', new Float32BufferAttribute(bary, 3));
  return g;
}

/** Everything that glows as a continuous surface: the underside of the gown, arms and hands. */
class Film {
  private pos: number[] = [];
  private bone: number[] = [];
  private bare: number[] = [];
  private index: number[] = [];
  sheet(face: Surface, cols: number, rows: number, bone: (p: Vector3) => Point, bare: (p: Vector3, a: number) => number) {
    const start = this.pos.length / 3, p = V();
    for (let j = 0; j <= rows; j++) for (let i = 0; i < cols; i++) {
      const a = i * 2 * pi / cols;
      face(a, j / rows, p);
      this.pos.push(p.x, p.y, p.z);
      this.bone.push(...bone(p));
      this.bare.push(bare(p, a));
      if (j === rows) continue;
      const k = start + j * cols + i, m = start + j * cols + (i + 1) % cols;
      this.index.push(k, m, m + cols, k, m + cols, k + cols);
    }
  }
  /** A finger bends along three joints. Its section narrows only at the last one. */
  finger(path: Point[], r: number, bone: number) {
    const pts = path.map(p => V(...p)), n = pts.length - 1;
    const axis = V(), x = V(), z = V(), c = V();
    this.sheet((a, v, out) => {
      const s = v * n, i = Math.min(n - 1, Math.floor(s)), k = s - i;
      const p = pts[Math.max(0, i - 1)], q = pts[i], t = pts[i + 1], w = pts[Math.min(n, i + 2)];
      c.copy(q).lerp(t, k).addScaledVector(q, k * (1 - k) * .5).addScaledVector(t, k * (1 - k) * .5)
        .addScaledVector(p, -k * (1 - k) * .5).addScaledVector(w, -k * (1 - k) * .5);
      axis.subVectors(w, p).normalize();
      x.set(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
      z.crossVectors(x, axis);
      const radius = r * (1 - .3 * v) * Math.sqrt(Math.max(.002, 1 - Math.max(0, (v - .82) / .18) ** 2));
      return out.copy(c).addScaledVector(x, radius * sin(a)).addScaledVector(z, radius * cos(a));
    }, 8, 12, () => [bone, bone, 0], () => 1);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('bone', new Float32BufferAttribute(this.bone, 3));
    g.setAttribute('bare', new Float32BufferAttribute(this.bare, 1));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

// One shared description of how light, cloth and birds move with her.
const RIG = /* glsl */ `
  uniform mat4 bone[9];
  uniform float clock, voice, top;
  uniform vec3 drift;
  vec3 settle(vec3 p, float which) {
    if (which < .5) {
      float k = clamp((.82-p.y)/.78,0.,1.); k *= k;
      p.x += k*(.022*sin(clock*.83+p.y*4.) - drift.x*.17);
      p.z += k*(.018*sin(clock*.67+p.y*3.+p.x*5.) - drift.z*.17);
    } else if (which > 1.5 && which < 2.5) {
      float k = clamp((-p.z-.112)*5.5,0.,1.);
      p.y += k*(.014*sin(clock*1.05+p.x*11.) + .01*sin(clock*1.9+p.z*19.));
      p.x += k*(.012*sin(clock*.77+p.z*12.) - drift.x*.12);
    }
    return p;
  }
  vec3 carry(vec3 p, vec3 b) {
    p = settle(p,b.x);
    return mix((bone[int(b.x+.5)]*vec4(p,1.)).xyz, (bone[int(b.y+.5)]*vec4(p,1.)).xyz, b.z);
  }
  vec3 turn(vec3 n, vec3 b) {
    return normalize(mix(mat3(bone[int(b.x+.5)])*n, mat3(bone[int(b.y+.5)])*n, b.z));
  }`;

const LIGHT = /* glsl */ `
  uniform vec3 signal;
  uniform float call, dusk;
  const vec3 GOLD = vec3(1.,.565,.17), PEARL = vec3(1.,.88,.66), SEA = vec3(.11,.62,.83), OPAL = vec3(.47,.93,.98);
  /** Bare light: brow, throat, forearm and hand. Warm from the left, sea light from behind. */
  vec3 lit(vec3 n, vec3 v, float open) {
    float f = clamp(dot(n,v),0.,1.);
    float sun = max(0.,dot(n,normalize(vec3(-.52,.62,.59))));
    float sea = max(0.,dot(n,normalize(vec3(.93,.12,.1))));
    float rim = pow(1.-f,3.);
    vec3 c = vec3(.05,.045,.058) + GOLD*(.13+.42*sun*sun) + PEARL*.36*pow(sun,4.);
    c += SEA*(.34*sea*sea+.05) + mix(OPAL,PEARL,clamp(.5-n.x,0.,1.))*rim*.85;
    return c*(.62+.5*open);
  }
  /** Fine barbs, as on a feather. They widen into even light when too small to draw. */
  float barb(float q) {
    float w = fwidth(q), h = abs(fract(q)-.5);
    return mix(1.-smoothstep(.06,.06+max(.12,w),h),.2,smoothstep(.3,.8,w));
  }`;

function hairdo(pen: Engraving, flock: Flock) {
  // Millimetres in the sculptor's space, then the same metres as the finished head.
  const metres = (p: Point, out: Vector3) => out.set(p[0], p[1] - (pen.stretch - 1) * Math.max(0, 138 - p[1]), p[2] < 0 ? p[2] * .806 : p[2]).multiplyScalar(.001);
  const start = V(), mid = V(), end = V(-.36, -.3, -.88).normalize(), dir = V();
  /** The whole head of hair is one sheet, combed from the hairline to a knot behind the ear. */
  const comb = (a: number, v: number, lift: number): Point => {
    const c = wrap(a), arc = Math.abs(c);
    const front = smooth(1.5, .5, arc), nape = smooth(1.45, 2.15, arc);
    const height = 17 + 48 * front - 70 * nape + 9 * bell((c - .32) / .22) - 5 * bell((arc - 1.12) / .2);
    start.set(sin(c) * 77, height, cos(c) * 100).normalize();
    // The parting sits over her left brow. Hair rises from it before it turns away.
    mid.set(sin(c) * .8 - .1, .75 - 1.1 * nape, .1 * cos(c) - .28).normalize();
    const s = 1 - v;
    dir.copy(start).multiplyScalar(s * s).addScaledVector(mid, 2.1 * s * v).addScaledVector(end, v * v).normalize();
    const k = ((Math.abs(dir.x) / 77) ** 2.5 + (Math.abs(dir.y) / 103) ** 2.5 + (Math.abs(dir.z) / 107) ** 2.5) ** -.4;
    const wave = 2.6 * sin(13 * c + 6 * v) * sin(pi * v);
    const body = k + 1.5 + lift + wave + (10 + 15 * front) * sin(pi * Math.min(1, v * 1.05));
    return [dir.x * body, 143 + dir.y * body, -20 + dir.z * body];
  };
  pen.patch(Hair, 96, 22, (u, v) => comb(u * 2 * pi, v * .985, 0), 74, true);

  const sheet: Surface = (a, v, out) => metres(comb(a, v, 2.6), out);
  const p = V(), q = V(), n = V(), across = V();
  for (let i = 0; i < 36; i++) {
    const a = (i + .5) * 2 * pi / 36;
    for (let s = .012 + (i % 2) * .03; s < .93;) {
      sheet(a, s, p); sheet(a, s + .01, q);
      const pace = Math.max(.02, q.distanceTo(p) / .01);
      const d = q.sub(p).normalize().clone();
      sheet(a + .03, s, across).sub(p).normalize();
      n.crossVectors(across, d).normalize();
      if (n.dot(V(p.x, p.y - .143, p.z + .02)) < 0) n.negate();
      const size = .017 + .009 * s;
      // Birds fly out of the parting, towards the knot.
      flock.land(p, n, d, [HEAD, HEAD, 0], size, .3 + .7 * bell((wrap(a) + .25) / .75), 0);
      s += size * 1.2 / pace;
    }
  }

  // Locks cross the parting, and two loose ones fall in front of the ears.
  for (let i = 0; i < 26; i++) {
    const a = -1.5 + i * .118;
    pen.stroke(Hair, Array.from({ length: 9 }, (_, j) => comb(a - .16 * sin(pi * j / 8), .004 + j * .115, 1.6 + (i % 3) * .9)),
      5.4, 3, .5, [sin(a), .4, cos(a)], 6, 16);
  }
  const falls: Point[][] = [
    [[20, 211, 66], [-14, 214, 85], [-52, 191, 82], [-76, 155, 54], [-80, 118, 27], [-74, 86, 6], [-82, 58, -22]],
    [[26, 212, 64], [52, 204, 70], [75, 172, 46], [79, 140, 16], [80, 112, -14], [70, 92, -46]],
  ];
  falls.forEach((fall, k) => {
    for (let i = 0; i < 6; i++) {
      const shift = (i - 2.5) * 3.2;
      const path = fall.map(([x, y, z], j): Point => {
        const spread = .5 + .5 * sin(pi * j / 6.6);
        return [x + (k ? -.25 : .25) * shift * spread, y + (j < 3 ? shift * .9 : 0), z + (j < 2 ? 0 : -shift * spread * 1.2)];
      });
      pen.stroke(Hair, path, 4.3 - .3 * i, 2.4, .42, [k ? 1 : -1, .2, .8], 5, 20);
      if (i % 2) continue;
      const curve = new CatmullRomCurve3(path.map(p => V(...p))), steps = k ? 15 : 20;
      for (let j = 1; j < steps; j++) {
        const at = curve.getPointAt(j / steps), next = curve.getPointAt(Math.min(1, j / steps + .02));
        n.set(at.x * 1.2, at.y - 140, at.z + 30).normalize();
        at.addScaledVector(n, 3.4); next.addScaledVector(n, 3.4);
        metres([at.x, at.y, at.z], at); metres([next.x, next.y, next.z], next);
        next.sub(at).normalize();
        n.addScaledVector(next, -n.dot(next)).normalize();
        flock.land(at, n, next, [HEAD, HEAD, 0], .0155 + .006 * j / steps, 1 - .75 * j / steps, 0);
      }
    }
  });

  // The long sweep leaves the knot, falls past the shoulder and lifts again at its end.
  const spine = [V(-30, 116, -104), V(-72, 92, -134), V(-128, 52, -150), V(-194, 20, -150), V(-268, 16, -128), V(-345, 50, -96)];
  const river = (t: number, out: Vector3) => {
    const s = limit(t) * 5, i = Math.min(4, Math.floor(s)), k = s - i;
    const b = spine[i], c = spine[i + 1], a = spine[Math.max(0, i - 1)], d = spine[Math.min(5, i + 2)];
    return out.copy(b).addScaledVector(c, k * .5).addScaledVector(a, -k * .5)
      .addScaledVector(a, k * k).addScaledVector(b, -2.5 * k * k).addScaledVector(c, 2 * k * k).addScaledVector(d, -.5 * k * k)
      .addScaledVector(b, 1.5 * k ** 3).addScaledVector(c, -1.5 * k ** 3).addScaledVector(d, .5 * k ** 3).addScaledVector(a, -.5 * k ** 3);
  };
  const girth = (t: number) => 24 + 30 * sin(pi * Math.min(1, .1 + t * .8)) ** 1.2;
  const strand = (a: number, r: number, t: number): Point => {
    river(t, p);
    const g = girth(t) * r, twist = a + t * 2.4;
    return [p.x + g * .55 * sin(twist), p.y + g * cos(twist), p.z + g * .7 * sin(twist)];
  };
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4, r = .35 + .6 * ((i * .618) % 1), length = .72 + .2 * ((i * .37) % 1);
    pen.stroke(Hair, Array.from({ length: 9 }, (_, j) => strand(a, r, j / 8 * length)), 5.5, 3.1, .5, [0, .3, 1], 5, 16);
  }
  for (let i = 0; i < 400; i++) {
    const t = ((i + .5) / 400) ** .86, a = i * 2.39996, r = .55 + .5 * flock.random();
    const here = metres(strand(a, r * (1 + .35 * t * t), t), V());
    const next = metres(strand(a, r * (1 + .35 * t * t), t + .012), V());
    next.sub(here).normalize();
    n.set(sin(a + t * 2.4) * .5, cos(a + t * 2.4), .75).normalize();
    n.addScaledVector(next, -n.dot(next)).normalize();
    flock.land(here, n, next, [HEAD, HEAD, 0], .023 + .016 * t, .25 + .75 * bell((t - .3) / .34), smooth(.45, 1, t) * .6);
  }
}

/** When she is away, the flock flies as a single swallow. Each bird keeps its nearest place. */
function greatSwallow(flock: Flock) {
  const total = flock.count, spots: Point[] = [], random = flock.random;
  const inside = (x: number, y: number) => {
    const a = Math.abs(x);
    if ((x / .082) ** 2 + ((y - .045) / .25) ** 2 < 1 || (x / .056) ** 2 + ((y - .215) / .075) ** 2 < 1) return true;
    if (a < .53 && a > .03) {
      const lead = .07 + .115 * sin(Math.min(1, a / .23) * pi * .5) - .95 * Math.max(0, a - .2) ** 1.42;
      const chord = .21 * (1 - a / .54) ** .62;
      if (y < lead && y > lead - chord) return true;
    }
    // Two fine streamers leave a short, closed fan.
    const down = -.13 - y;
    return down > -.05 && down < .31 && a < .042 + .2 * down && a > (down < .13 ? 0 : .012 + .42 * (down - .13));
  };
  while (spots.length < total) {
    const x = (random() * 2 - 1) * .54, y = -.48 + random() * .8;
    if (inside(x, y)) spots.push([x, y, (random() - .5) * .045 * (1 - Math.abs(x))]);
  }
  spots.sort((a, b) => a[0] - b[0]);
  const order = Array.from({ length: total }, (_, i) => i).sort((a, b) => flock.at[a * 3] - flock.at[b * 3]);
  const away = new Float32Array(total * 4);
  order.forEach((bird, i) => away.set([...spots[i], random() < .52 ? 1 : 0], bird * 4));
  return away;
}

type Limb = [upper: Point, fore: Point, hand: Point, palm: Point];
// Directions in her chest's space. The right hand is on +X.
const poses: Record<Mood, [right: Limb, left: Limb]> = {
  idle: [[[.43, -.86, .25], [.42, .78, .42], [.5, .72, .4], [-.5, .1, .85]],
    [[-.34, -.94, .02], [-.2, -.94, .27], [-.12, -.97, .2], [.9, -.1, .35]]],
  listening: [[[.32, -.93, .16], [-.6, -.02, .8], [-.9, .1, .3], [0, .5, -.8]],
    [[-.55, -.76, .32], [.3, .93, .12], [.32, .94, .02], [.75, -.2, .55]]],
  thinking: [[[.4, -.85, .4], [-.52, .83, .22], [-.62, .74, -.12], [-.3, -.2, -.9]],
    [[-.36, -.92, .04], [-.26, .12, .9], [-.14, .16, .94], [.1, .98, -.1]]],
  speaking: [[[.38, -.89, .16], [.48, .46, .56], [.4, .62, .42], [-.35, .75, .4]],
    [[-.38, -.9, .08], [-.4, .14, .76], [-.36, .36, .7], [.35, .85, .15]]],
  'needs-you': [[[.38, -.9, -.02], [.16, .36, .85], [.02, .3, .93], [-.1, .97, -.15]],
    [[-.3, -.95, .05], [-.05, -.93, .33], [.1, -.96, .2], [.9, -.1, .35]]],
  approved: [[[.46, -.85, .26], [-.66, .58, .46], [-.95, .26, -.1], [0, .05, -1]],
    [[-.4, -.89, .18], [-.5, -.14, .75], [-.5, .05, .8], [.2, .95, .1]]],
  unbound: [[[.43, -.86, .25], [.42, .78, .42], [.5, .72, .4], [-.5, .1, .85]],
    [[-.34, -.94, .02], [-.2, -.94, .27], [-.12, -.97, .2], [.9, -.1, .35]]],
};

export function create(): Candidate {
  const root = new Group(), head = new Group();
  const flock = new Flock(dice(7241)), film = new Film(), pen = new Engraving();
  head.matrixAutoUpdate = false;
  root.add(head);

  // The gold train winds once around her, from the far shoulder to the hem.
  const sash = (y: number) => y > 1.05 ? -.85 + 3 * (1.4 - y) : .2 + 2.5 * (1.05 - y);
  const gilded = (p: Vector3, a: number) => {
    const d = wrap(a - sash(p.y)), width = .5 + .4 * limit(1.05 - p.y);
    return Math.min(1, bell(d / width) + .55 * bell((p.y - 1.392) / .02));
  };
  const spine = (p: Vector3): Point => [PELVIS, CHEST, smooth(.94, 1.22, p.y)];
  /** The neckline is open across both collarbones. */
  const neckline = (a: number) => 1.408 - .06 * Math.max(0, cos(a)) ** 2;
  film.sheet(gown, 80, 84, spine, (p, a) => smooth(-.012, .006, p.y - neckline(a)));
  flock.roost(gown, .012, 14.4 / gownRows, {
    bone: spine,
    size: (p, a) => p.y > neckline(a) ? 0 : .027 + .021 * smooth(1.36, .62, p.y) + .008 * smooth(.4, .05, p.y),
    slant: p => .3 + .5 * smooth(1.0, .2, p.y),
    gold: gilded,
    loose: p => smooth(.56, .04, p.y),
  });
  const gowned = flock.count;
  for (const [side, base] of [[1, RIGHT], [-1, LEFT]]) {
    const elbow = (p: Vector3): Point => p.y > .42 ? [base + 1, base + 2, smooth(REACH - .03, REACH + .02, p.y)]
      : [base, base + 1, smooth(UPPER - .045, UPPER + .045, p.y)];
    film.sheet(sleeve, 20, 34, elbow, p => smooth(.36, .45, p.y));
    flock.roost(sleeve, .13, .84, {
      bone: elbow,
      size: p => .0265 - .0125 * smooth(.2, .47, p.y),
      slant: () => .42 * side,
      gold: (p, a) => side > 0 ? .12 + .88 * bell(wrap(a - 9 * p.y) / .8) : .85 * bell(wrap(a + 7 * p.y) / .6),
    });
    const hand = base + 2, y = REACH;
    film.sheet(loft([[y - .012, .021, .0165, 0, 0], [y + .015, .026, .0145, 0, 0], [y + .05, .036, .0135, .001, 0],
      [y + .078, .037, .011, .001, 0], [y + .09, .031, .008, .002, 0], [y + .094, .004, .003, .002, 0]]), 20, 16,
    () => [hand, hand, 0], () => 1);
    // An open hand: the fingers fan a little and the smallest one curls first.
    [[-.027, .07, .006], [-.009, .078, .009], [.009, .073, .013], [.026, .057, .019]].forEach(([x, l, curl]) => {
      const s = -side * x;
      film.finger([[s * .92, y + .072, .001], [s * 1.06, y + .087 + l * .32, .001 + curl * .12],
        [s * 1.2, y + .087 + l * .68, curl * .48], [s * 1.26, y + .085 + l, curl]], .0083, hand);
    });
    film.finger([[side * .015, y + .012, .003], [side * .036, y + .034, .01], [side * .052, y + .062, .017],
      [side * .057, y + .087, .02]], .0102, hand);
  }

  const bust = sculpt('eclipse', pen);
  for (const s of [-1, 1]) {
    const line = (count: number, at: (t: number) => Point, width: number, kind: number, taper: number) =>
      pen.stroke(kind, Array.from({ length: count }, (_, i) => at(i / (count - 1))), width, width * .5, taper, [0, 0, 1], 3, 22);
    // A soft, full brow and a lash line that lengthens past the outer corner.
    line(9, t => bust.surface(s * (15 + 39 * t), 148.5 + 4.6 * sin(pi * (.12 + .66 * t)) - 3 * t, .7), 1.75, Shade, .55);
    line(9, t => bust.surface(s * (bust.span - 15.5 + 33 * t), 131.2 + 3.35 * sin(pi * Math.min(1, t * .95)) + 1.6 * t * t, 1.75), .8, Shade, .45);
  }
  hairdo(pen, flock);
  const away = greatSwallow(flock);
  const perched = flock.count;
  for (let i = 0; i < ROAM; i++) flock.land(V(), V(0, 0, 1), V(0, 1, 0), [CHEST, CHEST, 0], .05 + .012 * flock.random(), (i % 3) / 2.4, 0, i);
  const places = new Float32Array(flock.count * 4);
  places.set(away.subarray(0, perched * 4));

  const bones = Array.from({ length: 9 }, () => new Matrix4());
  const mood = (m: Mood) => ({ value: m === 'idle' ? 1 : 0 });
  const w = Object.fromEntries(MOODS.map(m => [m, mood(m)])) as Record<Mood, { value: number }>;
  const u = {
    bone: { value: bones }, clock: { value: 0 }, voice: { value: 0 }, top: { value: 2 }, drift: { value: V() },
    presence: { value: 1 }, away: w.unbound, listen: w.listening, think: w.thinking, speak: w.speaking,
    need: w['needs-you'], yes: w.approved, idle: w.idle, flare: { value: 0 },
    signal: { value: new Color(TONE.light) }, call: { value: 0 }, dusk: { value: 0 }, blink: { value: 0 },
    elbow: { value: V() }, tip: { value: V() }, offer: { value: V() }, cup: { value: V() },
  };

  const bird = swallow();
  bird.instanceCount = flock.count;
  const give = (name: string, data: ArrayLike<number>, size: number) =>
    bird.setAttribute(name, new InstancedBufferAttribute(new Float32Array(data), size));
  give('perch', flock.at, 3); give('up', flock.up, 3); give('way', flock.way, 3); give('bones', flock.bone, 3);
  give('nature', flock.nature, 4); give('place', places, 4); give('rank', flock.rank, 1);

  const plumage = (near: number) => new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: true,
    uniforms: { ...u, near: { value: near } },
    vertexShader: /* glsl */ `
      attribute vec3 bary, perch, up, way, bones;
      attribute vec4 nature, place;
      attribute float rank;
      uniform float presence, away, listen, think, speak, need, yes, idle, flare, near;
      uniform vec3 elbow, tip, offer, cup;
      varying vec3 edge, view;
      varying vec4 tone;
      varying float fade;
      ${RIG}
      vec3 arc(vec3 a, vec3 b, vec3 c, float t) { return mix(mix(a,b,t),mix(b,c,t),t); }
      vec3 chest(vec3 p) { return (bone[1]*vec4(p,1.)).xyz; }
      /** The birds that leave her. One continuous path for each thing they have to say. */
      vec3 roam(float id, float t) {
        float r = (id+.5)/${ROAM}.;
        float a = fract(r + t*.055), turn = 6.28318*a;
        vec3 axis = normalize(tip-elbow), e = normalize(cross(axis,vec3(.2,.1,1.))), f = cross(axis,e);
        float wide = mix(.104,.052,smoothstep(.45,1.,a));
        vec3 spiral = arc(elbow+vec3(-.03,-.3,.05),elbow+vec3(.03,.02,.03),tip+vec3(-.01,.055,0.),a);
        spiral += (wide+.016*sin(id*2.4))*(e*cos(turn*2.75+.3*sin(id*1.7))+f*sin(turn*2.75+.3*sin(id*1.7)));
        float b = fract(r + t*.085), pair = mod(id,2.)*2.-1.;
        vec3 heard = arc(chest(vec3(-.40,1.17,.36)),chest(vec3(-.46,1.47,.27)),chest(vec3(-.135,1.625,.06)),b);
        heard += pair*(1.-b)*.032*vec3(cos(b*11.),sin(b*11.),0.);
        float h = fract(r + t*.04), spin = h*8.6 + pair*1.5708 + t*.35;
        vec3 thought = cup + vec3(0.,.055+.34*h,0.) + (.042+.034*sin(3.1416*h))*vec3(cos(spin),0.,sin(spin));
        float s = fract(r + t*.12);
        vec3 said = arc(chest(vec3(.03,1.40,.15)),chest(vec3(.24,1.60,.3)),tip+vec3(0.,.06,0.),s);
        said += vec3(0.,1.,.3)*pair*.034*sin(3.1416*s)*(1.+voice)*cos(s*9.-t);
        float slot = floor(id*.5)*pair, row = floor(abs(slot)/7.), x = mod(abs(slot),7.)*sign(slot)*.0165;
        vec3 ask = offer + vec3(.028+x*1.12,.3-abs(x)*.92-row*.062+.008*sin(t*1.6),-.035);
        float q = fract(r + t*.07), swing = mix(-1.25,1.2,q);
        vec3 joy = chest(vec3(pair*(.235+.17*cos(swing)),1.32+.35*sin(swing),.02+.08*cos(swing)));
        return spiral*(idle+away)+heard*listen+thought*think+said*speak+ask*need+joy*yes;
      }
      void main() {
        float size = nature.x, seed = nature.y, loose = nature.w;
        vec3 p, n, d;
        float open = .0, flap = 0., glint = 0., life = 1.;
        if (rank > -.5) {
          p = roam(rank,clock);
          d = normalize(roam(rank,clock+.09)-p+vec3(0.,1e-5,0.));
          d = normalize(mix(d,vec3(0.,1.,0.),smoothstep(.4,1.,need)));
          // Alternate leaves turn out of the stem, so the green arcs read as laurel.
          d = normalize(d+yes*vec3((mod(floor(rank*.5),2.)*2.-1.)*.85,0.,0.));
          n = normalize(vec3(.22*sin(rank*2.1),.3,1.4));
          n = normalize(n-d*dot(n,d)+vec3(0.,0.,1e-4));
          float r = (rank+.5)/${ROAM}.;
          float a = fract(r + clock*mix(mix(.055,.085,listen),.12,speak));
          a = mix(mix(mix(a,fract(r+clock*.04),think),fract(r+clock*.07),yes),.5,need);
          life = smoothstep(0.,.1,a)*smoothstep(1.,.88,a);
          life *= 1.-need*step(27.5,rank);
          life *= smoothstep(.72,1.,presence)*(1.-smoothstep(0.,.45,away));
          size *= mix(1.,.8,max(need,max(think,listen)));
          open = 1.;
          flap = .2+.55*sin(clock*(4.+2.*seed)+rank*1.7)*(1.-.65*need);
          glint = .5+.3*voice;
          tone = vec4(nature.z,1.,glint,max(need,yes));
          fade = 1.;
        } else {
          p = carry(perch,bones);
          n = turn(up,bones);
          d = turn(way,bones);
          vec3 body = p;
          // A turn passes through the flock. Each bird opens its wings as its neighbours do.
          float path = dot(body,vec3(2.6,4.4,2.1)) + .8*sin(body.x*5.+clock*.31);
          float pulse = sin(path-clock*1.35);
          float crest = smoothstep(.42,1.,pulse)*(1.-.72*listen);
          float whirl = sin(atan(body.x,body.z)*2.+body.y*9.-clock*1.7);
          crest = mix(crest,smoothstep(.25,1.,whirl)*step(.9,body.y),think);
          float throat = distance(body,(bone[1]*vec4(0.,1.42,.05,1.)).xyz);
          float syllable = exp(-pow(fract(throat*1.45-clock*.95)-.5,2.)*46.)*smoothstep(1.35,.1,throat);
          crest = mix(crest,syllable*(.35+voice),speak);
          float cheer = exp(-pow((throat-1.7*(1.-flare))/.17,2.))*step(.001,flare);
          crest = max(crest,max(cheer,yes*(.3+.45*smoothstep(.2,1.,pulse))));
          glint = crest;
          open = .16+.84*max(crest,loose);
          flap = .1+.42*crest+.5*loose*sin(clock*(3.3+2.*seed)+seed*40.);
          p += n*(.0035+size*.5*crest+loose*(.014+.05*seed*seed));
          vec3 idleWander = vec3(sin(clock*.71+seed*51.),sin(clock*.93+seed*83.)*.55,cos(clock*.64+seed*37.));
          p += loose*loose*(.012+.026*seed)*idleWander;
          p.y = max(.018,p.y);
          d = normalize(d+cross(n,d)*(.25*sin(seed*70.)+.2*crest*sin(seed*31.)));
          // Arrivals climb in a wide turn and close on the figure from the hem to the hair.
          float come = smoothstep(0.,1.,clamp(presence*1.75-body.y*.38-seed*.1,0.,1.));
          float left = 1.-come, a = left*(3.6+seed*1.4), ca = cos(a), sa = sin(a);
          vec3 swirl = vec3(p.x*ca-p.z*sa,p.y,p.x*sa+p.z*ca);
          vec2 out2 = normalize(swirl.xz+vec2(1e-4));
          swirl.xz = mix(swirl.xz,out2*(.13+.4*fract(seed*7.3)),smoothstep(0.,.7,left));
          swirl.y = mix(p.y,.05+p.y*(.4+.65*fract(seed*13.7)),left);
          p = swirl;
          d = normalize(mix(d,normalize(vec3(-out2.y,.55,out2.x)),smoothstep(0.,.4,left)));
          life = smoothstep(.0,.3,come);
          open = mix(open,1.,left);
          flap += left*.6*sin(clock*8.+seed*60.);
          // While away they share one pair of wings and glide on the spot.
          float go = smoothstep(0.,1.,clamp(away*1.45-seed*.42,0.,1.));
          vec3 wing = place.xyz;
          float beat = .5+.5*sin(clock*.9);
          wing.z += pow(abs(wing.x),1.35)*(.12+.34*beat)-.05;
          wing.x *= .98-.07*beat;
          float bank = .32+.05*sin(clock*.45), cb = cos(bank), sb = sin(bank);
          wing.xy = vec2(wing.x*cb+wing.y*sb,-wing.x*sb+wing.y*cb);
          wing.yz = vec2(wing.y*.96-wing.z*.26,wing.y*.26+wing.z*.96);
          wing += vec3(-.01,1.16+.022*sin(clock*.9),0.);
          wing += .006*idleWander;
          float mid = 4.*go*(1.-go);
          p = mix(p,wing,go)+mid*vec3(.09*sin(seed*44.),.13*seed,.1*cos(seed*61.));
          vec3 ahead = normalize(vec3(sb,cb,.24));
          d = normalize(mix(d,ahead,go)+vec3(1e-4));
          n = normalize(mix(n,vec3(0.,-.25,1.),go)+vec3(0.,0.,1e-4));
          life *= mix(1.,place.w,go);
          open = mix(open,.6,go);
          flap = mix(flap,.18+.2*sin(clock*2.+seed*9.),go);
          glint = mix(glint,.35*smoothstep(.5,1.,sin(place.y*9.-clock*1.4)),go);
          vec4 eye = modelViewMatrix*vec4(p,1.);
          float facing = dot(normalize(normalMatrix*n),normalize(-eye.xyz));
          facing = bones.x > 1.5 && bones.x < 2.5 ? 1. : mix(facing,1.,max(go,loose*.5));
          // The far side is drawn first, and the film of her gown lies over it.
          if ((near > .5) != (facing > -.02)) life = 0.;
          fade = near > .5 ? 1. : .5;
          tone = vec4(nature.z,smoothstep(-.02,.5,facing),glint,max(cheer,yes*.6*crest));
        }
        vec3 r = normalize(cross(n,d)), q = position;
        n = cross(d,r);
        float reach = max(0.,abs(q.x)-.05);
        q.z -= reach*.62*(1.-open);
        q.x = sign(q.x)*(min(abs(q.x),.05)+reach*cos(flap)*mix(.72,1.,open));
        q.y += reach*sin(flap);
        p += (r*q.x+n*q.y+d*q.z)*size*life;
        vec4 eye = modelViewMatrix*vec4(p,1.);
        view = eye.xyz;
        edge = bary;
        gl_Position = life < .01 ? vec4(2.,2.,2.,1.) : projectionMatrix*eye;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 edge, view;
      varying vec4 tone;
      varying float fade;
      ${LIGHT}
      void main() {
        vec3 n = normalize(cross(dFdx(view),dFdy(view))), v = normalize(-view);
        if (dot(n,v) < 0.) n = -n;
        float sun = max(0.,dot(n,normalize(vec3(-.5,.63,.6))));
        float sea = max(0.,dot(n,normalize(vec3(.86,.2,.42))));
        float fold = 1.-dot(n,v);
        float gild = clamp(tone.x+.34*(sun-.62)-.25*fold,0.,1.);
        vec3 leaf = mix(SEA,GOLD,smoothstep(.12,.62,gild));
        vec3 hot = mix(OPAL,PEARL,smoothstep(.12,.62,gild));
        vec3 c = leaf*(.17+.86*sun*sun+.26*sea) + hot*(.62*pow(sun,9.)+.36*pow(sea,8.));
        // The crease in the paper turns opal as it leaves the light.
        c += mix(vec3(.5,.42,1.),OPAL,sun)*fold*fold*.3;
        vec3 w = fwidth(edge);
        vec3 s = smoothstep(vec3(0.),w*1.15,edge);
        float line = (1.-min(s.x,min(s.y,s.z)))*(1.-smoothstep(.2,.55,max(w.x,max(w.y,w.z))));
        c += hot*line*.42;
        c *= .42+.58*tone.y;
        c += hot*tone.z*(.16+.42*sun);
        vec3 told = signal*(.3+.85*sun+.5*line);
        c = mix(c,told,clamp(tone.w,0.,1.)*.92);
        c *= mix(1.,.72,call*(1.-tone.w));
        gl_FragColor = vec4(c*(1.-.1*dusk),fade);
        #include <colorspace_fragment>
      }`,
  });
  const layer = (geometry: BufferGeometry, material: ShaderMaterial, order: number, parent = root) => {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  // Only the gown has a far side to see through. Hair always has the head behind it.
  const far = swallow();
  for (const name of ['perch', 'up', 'way', 'bones', 'nature', 'place', 'rank']) far.setAttribute(name, bird.getAttribute(name));
  far.instanceCount = gowned;
  layer(far, plumage(0), 1);

  const veil = new ShaderMaterial({
    transparent: true, uniforms: u,
    vertexShader: /* glsl */ `
      attribute vec3 bone_;
      attribute float bare;
      varying vec3 normalV, eye, local;
      varying float skin;
      ${RIG}
      void main() {
        vec3 p = carry(position,bone_);
        vec4 e = modelViewMatrix*vec4(p,1.);
        normalV = normalMatrix*turn(normal,bone_);
        eye = -e.xyz;
        local = p;
        skin = bare;
        gl_Position = projectionMatrix*e;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 normalV, eye, local;
      varying float skin;
      uniform float top, clock, voice, away, speak;
      ${LIGHT}
      void main() {
        if (local.y > top) discard;
        vec3 n = normalize(normalV), v = normalize(eye);
        float f = clamp(dot(n,v),0.,1.);
        // Slow shafts climb the inside of the skirt from the floor.
        float shaft = pow(.5+.5*sin(atan(local.x,local.z)*9.+sin(local.y*3.-clock*.5)*1.4),5.);
        float depth = smoothstep(1.2,.05,local.y);
        vec3 c = vec3(.004,.022,.04)+SEA*(.05+.2*shaft*depth);
        float rim = pow(1.-f,3.2);
        c += mix(OPAL,PEARL,clamp(.5-.9*n.x,0.,1.))*rim*1.05;
        float alpha = mix(.7,.36,depth)+.5*rim;
        alpha *= smoothstep(.02,.2,local.y);
        vec3 flesh = lit(n,v,1.);
        flesh *= .96+.12*barb((local.y+1.5*local.x*local.x+.22*local.z+.06*local.x)*265.);
        flesh += PEARL*(.13*voice*speak)*exp(-pow((local.y-1.44)/.08,2.));
        c = mix(c,flesh,skin);
        alpha = mix(alpha,.94,skin);
        c += PEARL*exp(-abs(top-local.y)*60.)*(1.-smoothstep(1.7,1.95,top));
        gl_FragColor = vec4(c*(1.-.1*dusk)*mix(1.,.8,call),min(1.,alpha)*(1.-smoothstep(.1,.75,away)));
        #include <colorspace_fragment>
      }`,
  });
  // GLSL already uses "bone" for the matrices, so the attribute takes a different name.
  const shell = film.geometry();
  shell.setAttribute('bone_', shell.getAttribute('bone'));
  shell.deleteAttribute('bone');
  layer(shell, veil, 2);

  // Reuse the sculptor's occlusion pass, and light its surface as part of the flock.
  const bench = new Group();
  pen.mount(bench, projection('glass', .02), 3, false);
  const features = new ShaderMaterial({
    side: DoubleSide, transparent: true, uniforms: u,
    vertexShader: /* glsl */ `
      attribute vec3 pattern;
      attribute float exposure;
      varying vec3 normalV, eye, local;
      varying vec2 grain;
      varying float kind, grooves, open, level;
      ${RIG}
      uniform float speak;
      void main() {
        vec3 p = settle(position,2.);
        // The lower lip and chin drop a few millimetres with the voice.
        float jaw = smoothstep(.0715,.066,p.y)*smoothstep(.02,.06,p.z)*smoothstep(.05,.012,abs(p.x));
        p.y -= .0042*jaw*voice*speak;
        vec4 e = modelViewMatrix*vec4(p,1.);
        level = (bone[2]*vec4(p,1.)).y;
        normalV = normalMatrix*normal; eye = -e.xyz; local = position; grain = uv;
        kind = pattern.x; grooves = pattern.y; open = exposure;
        gl_Position = projectionMatrix*e;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 normalV, eye, local;
      varying vec2 grain;
      varying float kind, grooves, open, level;
      uniform float top, clock, voice, away, blink, speak;
      ${LIGHT}
      void main() {
        if (level > top) discard;
        vec3 n = normalize(normalV), v = normalize(eye), p = local*1000.;
        if (dot(n,v) < 0.) n = -n;
        float sky = smoothstep(.08,.85,open);
        vec3 c = lit(n,v,sky);
        vec2 lips = vec2(p.x/21.,(p.y-71.)/6.5);
        float mouth = exp(-pow(dot(lips,lips),2.))*smoothstep(50.,70.,p.z);
        c = mix(c,c*vec3(1.08,.62,.55),mouth*.55);
        float cheek = exp(-pow((abs(p.x)-41.)/17.,2.)-pow((p.y-107.)/16.,2.))*step(20.,p.z);
        c += vec3(.045,.012,.004)*cheek;
        float quiet = max(mouth,exp(-pow((abs(p.x)-33.)/21.,2.)-pow((p.y-134.)/13.,2.)))*step(20.,p.z);
        c *= mix(.93+.19*barb((p.y+.0016*p.x*p.x+.22*p.z+.06*p.x)*.3),1.,min(1.,quiet*1.4));
        if (kind > .5 && kind < 1.5) {
          float q = grain.x*grooves+.5*sin(grain.y*6.), fine = fwidth(q);
          float fibre = mix(pow(.5+.5*sin(q*6.283),3.),.31,smoothstep(.25,.6,fine));
          float sun = max(0.,dot(n,normalize(vec3(-.45,.8,.35))));
          c = vec3(.006,.028,.047)+mix(SEA*.62,GOLD,smoothstep(-.12,.02,local.z+.5*local.y-.06))*(.12+.72*sun*sun)*(.3+1.3*fibre)+SEA*.05;
          c += mix(OPAL,PEARL,clamp(.5-n.x,0.,1.))*pow(1.-clamp(dot(n,v),0.,1.),3.)*.6;
          c *= .5+.5*sky;
        }
        if (kind > 2.5 && kind < 3.5) c = vec3(.055,.025,.022)+c*.16;
        if (kind > 5.5) {
          vec2 q = (grain-vec2(.5,.54))*vec2(2.55,1.);
          float r = length(q);
          float iris = 1.-smoothstep(.40,.47,r), pupil = 1.-smoothstep(.15,.21,r);
          vec3 white = c*.62+vec3(.09,.12,.13);
          vec3 eyeC = mix(white,mix(vec3(.05,.17,.2),vec3(.55,.37,.13),smoothstep(.38,.17,r)),iris);
          eyeC = mix(eyeC,vec3(.012,.018,.025),pupil);
          eyeC += vec3(1.,.95,.85)*exp(-dot(q-vec2(-.13,.2),q-vec2(-.13,.2))*150.)*.9;
          eyeC *= .62+.38*smoothstep(1.,.62,grain.y);
          c = mix(eyeC,c*.85,blink);
        }
        c += PEARL*.12*voice*speak*exp(-abs(p.y-60.)*.03);
        c += PEARL*exp(-abs(top-level)*60.)*(1.-smoothstep(1.7,1.95,top));
        gl_FragColor = vec4(c*(1.-.1*dusk)*mix(1.,.9,call),1.-smoothstep(.1,.6,away));
        #include <colorspace_fragment>
      }`,
  });
  const mask = (bench.children[0] as Mesh).geometry, relief = mask.getAttribute('position');
  for (let i = 0; i < relief.count; i++) {
    // Open the eyes a little wider than the sculptor's resting face.
    const px = Math.abs(relief.getX(i)) * 1000 - bust.span, py = relief.getY(i) * 1000 - 131;
    if (relief.getZ(i) > .02) relief.setY(i, (131 + py * (1 + .72 * bell(px / 21) * bell(py / 8.5))
      + 2 * bell((px + bust.span - 21) / 7) * bell((py + 60) / 5)) / 1000);
  }
  mask.computeVertexNormals();
  // Leave out the part of the scalp that her hair always covers.
  const faces = mask.index!.array, seen: number[] = [], coat = mask.getAttribute('pattern');
  for (let i = 0; i < faces.length; i += 3) {
    const k = faces[i];
    if (coat.getX(k) === 0 && relief.getY(k) > .09 && (relief.getZ(k) < -.026 || relief.getY(k) > .224)) continue;
    seen.push(k, faces[i + 1], faces[i + 2]);
  }
  mask.setIndex(seen);
  layer(mask, features, 3, head);
  layer(bird, plumage(1), 4);

  // The projector is a slot in the floor. Its light opens upwards into the train.
  const cone = new CylinderGeometry(.4, .13, .62, 72, 1, true);
  cone.translate(-.035, .315, -.03);
  const beam = layer(cone, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: u,
    vertexShader: `varying vec2 at; varying vec3 n, e;
      void main(){ at=uv; vec4 p=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; e=-p.xyz; gl_Position=projectionMatrix*p; }`,
    fragmentShader: `varying vec2 at; varying vec3 n, e; uniform float clock, presence, away;
      void main(){
        float a = at.x*6.28318;
        float ray = pow(.5+.5*sin(a*7.+clock*.23),4.)*.7+pow(.5+.5*sin(a*17.-clock*.31),7.)*.5+.1;
        float soft = pow(abs(dot(normalize(n),normalize(e))),1.4);
        float k = ray*soft*pow(1.-at.y,1.7)*.42*max(.16,max(away,1.-presence))*smoothstep(0.,.15,presence);
        gl_FragColor = vec4(mix(vec3(1.,.72,.34),vec3(.25,.75,.95),at.y)*k,1.);
        #include <colorspace_fragment>
      }`,
  }), 5);
  const pool = glow(TONE.light, .5, .35);
  pool.position.set(-.03, .03, -.02);
  const aura = glow(0x3aa8c8, 1.15, .1);
  aura.position.set(0, 1.2, -.3);
  root.add(pool, aura);

  // Everything below is reused on every frame.
  const flat = MOODS.map(m => poses[m].map(limb => limb.map(d => V(...d).normalize())));
  const aim = [0, 1].map(() => [V(), V(), V(), V()]);
  const shoulder = [V(.146, 1.379, -.012), V(-.146, 1.379, -.012)];
  const pelvis = bones[PELVIS], chest = bones[CHEST], step = new Matrix4(), basis = new Matrix4();
  const x = V(), y = V(), z = V(), joint = V();
  const gold = new Color(TONE.light), amber = new Color(0xffa524), mint = new Color(TONE.mint);
  function bend(out: Matrix4, dir: Vector3, palm: Vector3, at: Vector3, along: number) {
    y.copy(dir);
    z.copy(palm).addScaledVector(y, -palm.dot(y)).normalize();
    x.crossVectors(y, z);
    basis.makeBasis(x, y, z).setPosition(at.x - y.x * along, at.y - y.y * along, at.z - y.z * along);
    out.multiplyMatrices(chest, basis);
  }
  let stage: Mood = 'idle', since = 0;

  return { root, update(f) {
    const weight = f.weight, live = !f.reduced, t = live ? f.time : 3.1;
    const voice = live ? f.voice : .45 * weight.speaking;
    if (f.mood !== stage) { stage = f.mood; since = 0; }
    since += f.dt;
    root.visible = f.presence > .002;
    for (const m of MOODS) w[m].value = weight[m];
    u.clock.value = t;
    u.voice.value = voice;
    u.presence.value = f.presence;
    u.dusk.value = f.night;
    u.drift.value.set(live ? f.travel.x : 0, 0, live ? f.travel.z : 0);
    // Assent crosses the flock once, from the hand on her heart to the hem.
    u.flare.value = live && f.mood === 'approved' ? Math.max(0, 1 - since / 1.5) : 0;
    const here = smooth(.3, 1, f.presence) * (1 - smooth(.2, .9, weight.unbound));
    u.top.value = here * 2;
    u.call.value = weight['needs-you'];
    u.signal.value.copy(gold).lerp(amber, weight['needs-you']).lerp(mint, weight.approved);
    const blink = live ? (t + .4) % 4.7 : 1;
    u.blink.value = blink < .17 ? sin(blink / .17 * pi) : 0;

    // Weight rolls from the hip. The chest answers late and the head arrives last.
    const breath = sin(t * 1.35), sway = sin(t * .47);
    const attend = .15 * weight.idle + .5 * weight.listening + .3 * weight.speaking + .25 * weight['needs-you'];
    const lean = -.12 * u.drift.value.x;
    step.makeRotationZ(-.012 + .008 * sway + lean * .5);
    pelvis.makeRotationY(.06 * sway + .1 * weight.listening - .14 * weight.thinking + .1 * weight['needs-you'] + attend * f.look.yaw * .3).multiply(step);
    pelvis.setPosition(.004 * sway, .006 * breath, 0);
    const tilt = .035 - .05 * weight.listening + .04 * weight.thinking - .02 * weight['needs-you'] + .008 * sway - lean * .3;
    const bow = .012 * breath + .07 * weight.listening + .035 * weight.thinking + .05 * weight['needs-you'] + .07 * f.beat * weight.approved;
    basis.makeTranslation(0, 1.03, 0);
    chest.multiplyMatrices(pelvis, basis);
    chest.multiply(step.makeRotationY(-.07 * sway + attend * f.look.yaw * .35 + .1 * weight.thinking));
    chest.multiply(step.makeRotationX(bow)).multiply(step.makeRotationZ(tilt));
    chest.multiply(step.makeTranslation(0, -1.03, 0));

    const nod = .035 * sin(t * 2.6) * weight.speaking - .05 * voice + .2 * f.beat * weight.approved;
    const gaze = .24 * weight.idle - .22 * weight.listening - .34 * weight.thinking + .1 * weight.speaking + .05 * weight['needs-you'];
    const skull = bones[HEAD];
    skull.multiplyMatrices(chest, step.makeTranslation(0, 1.499, .003));
    skull.multiply(step.makeRotationY(gaze + .06 * sin(t * .53 + .7) + attend * f.look.yaw));
    skull.multiply(step.makeRotationX(.02 + .05 * weight.listening + .17 * weight.thinking + nod + attend * f.look.pitch));
    skull.multiply(step.makeRotationZ(-.05 * weight.idle + .15 * weight.listening - .07 * weight.thinking - .06 * weight['needs-you'] - .02 * breath));
    skull.multiply(step.makeScale(.965, .955, .965));
    head.matrix.copy(skull);
    head.matrixWorldNeedsUpdate = true;

    for (let s = 0; s < 2; s++) {
      const limb = aim[s], base = s ? LEFT : RIGHT;
      for (let j = 0; j < 4; j++) {
        limb[j].set(0, 0, 0);
        for (let m = 0; m < MOODS.length; m++) limb[j].addScaledVector(flat[m][s][j], weight[MOODS[m]]);
      }
      const talk = weight.speaking * sin(t * 1.9 + s * 1.7), call = weight.idle * (s ? .3 : 1) * sin(t * .95);
      limb[0].y += .02 * breath;
      limb[1].y += .16 * talk + .05 * call;
      limb[1].x += (s ? -1 : 1) * .05 * talk;
      // She beckons from the wrist, with the fingers following the turn.
      limb[2].y += .2 * talk + .11 * call;
      limb[2].z += .19 * call - .08 * weight['needs-you'] * sin(t * 1.6);
      for (let j = 0; j < 4; j++) limb[j].normalize();
      joint.copy(shoulder[s]);
      bend(bones[base], limb[0], limb[3], joint, 0);
      joint.addScaledVector(limb[0], UPPER);
      if (!s) u.elbow.value.copy(joint).applyMatrix4(chest);
      bend(bones[base + 1], limb[1], limb[3], joint, UPPER);
      joint.addScaledVector(limb[1], FORE);
      bend(bones[base + 2], limb[2], limb[3], joint, REACH);
      joint.addScaledVector(limb[2], .1);
      if (s) u.cup.value.copy(joint).applyMatrix4(chest);
      else {
        u.offer.value.copy(joint).applyMatrix4(chest);
        u.tip.value.copy(joint).addScaledVector(limb[2], .06).applyMatrix4(chest);
      }
    }
    beam.visible = f.presence > .02;
    pool.material.color.copy(u.signal.value);
    pool.material.opacity = (.24 + .06 * breath + .25 * f.beat) * f.presence;
    aura.material.opacity = .1 * here;
  } };
}
