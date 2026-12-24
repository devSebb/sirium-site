import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';

/**
 * Geometry that carries baked light.
 *
 * Every face is given its own rectangle of one shared sheet, the lightmap, at a
 * chosen number of texels to the metre. The same code lays the sheet out when
 * the light is baked and when the page is shown, so the two always agree.
 */
export type V3 = [number, number, number];

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));

/** A rectangle of the lightmap, in texels. The face runs from its first texel's centre to its last. */
export interface Chart {
  w: number;
  h: number;
  x: number;
  y: number;
}

export class Atlas {
  readonly charts: Chart[] = [];
  /** Rows in use, once packed. */
  used = 0;
  private packed = false;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly gutter = 2,
  ) {}

  chart(wMetres: number, hMetres: number, density: number): Chart {
    if (this.packed) throw new Error('The lightmap is already laid out; no face can be added to it.');
    const chart = {
      w: Math.max(2, Math.round(wMetres * density) + 1),
      h: Math.max(2, Math.round(hMetres * density) + 1),
      x: 0,
      y: 0,
    };
    this.charts.push(chart);
    return chart;
  }

  /** Lays the charts out in rows, tallest first. The same charts always land in the same places. */
  pack(): void {
    if (this.packed) return;
    this.packed = true;
    const order = this.charts.map((_, i) => i).sort((a, b) => this.charts[b].h - this.charts[a].h || a - b);
    const g = this.gutter;
    let x = g;
    let y = g;
    let shelf = 0;
    for (const i of order) {
      const c = this.charts[i];
      if (c.w + 2 * g > this.width) throw new Error(`A face ${c.w} texels wide does not fit a lightmap ${this.width} wide.`);
      if (x + c.w + g > this.width) {
        x = g;
        y += shelf + g;
        shelf = 0;
      }
      c.x = x;
      c.y = y;
      x += c.w + g;
      shelf = Math.max(shelf, c.h);
    }
    this.used = y + shelf + g;
    if (this.used > this.height) throw new Error(`The lightmap needs ${this.used} rows and has ${this.height}.`);
  }

  /** A short mark of the layout: a bake made for another layout must not be shown on this one. */
  signature(): string {
    this.pack();
    let h = 2166136261;
    for (const c of this.charts) {
      for (const v of [c.x, c.y, c.w, c.h]) {
        h ^= v;
        h = Math.imul(h, 16777619);
      }
    }
    return `${this.width}x${this.height}-${this.charts.length}-${(h >>> 0).toString(16)}`;
  }
}

/** A flat face already made: where it is, and its place on the lightmap. */
export interface Face {
  o: V3;
  eu: V3;
  ev: V3;
  chart: Chart;
}

/** Texture coordinates in metres, so one tile of a texture is always the same size on any face. */
function metres(p: V3, n: V3, turn: boolean): [number, number] {
  const ax = Math.abs(n[0]);
  const ay = Math.abs(n[1]);
  const az = Math.abs(n[2]);
  let u: number;
  let v: number;
  if (ax >= ay && ax >= az) [u, v] = [p[2], p[1]];
  else if (ay >= az) [u, v] = [p[0], p[2]];
  else [u, v] = [p[0], p[1]];
  return turn ? [v, u] : [u, v];
}

/** The six faces of a box: which way each looks, and the two edges that give it that facing. */
const SIDES: { id: string; axis: 0 | 1 | 2; sign: 1 | -1; u: V3; v: V3 }[] = [
  { id: 'e', axis: 0, sign: 1, u: [0, 0, -1], v: [0, 1, 0] },
  { id: 'w', axis: 0, sign: -1, u: [0, 0, 1], v: [0, 1, 0] },
  { id: 'u', axis: 1, sign: 1, u: [1, 0, 0], v: [0, 0, -1] },
  { id: 'd', axis: 1, sign: -1, u: [1, 0, 0], v: [0, 0, 1] },
  { id: 'n', axis: 2, sign: 1, u: [1, 0, 0], v: [0, 1, 0] },
  { id: 's', axis: 2, sign: -1, u: [-1, 0, 0], v: [0, 1, 0] },
];

export interface BoxOptions {
  /** Metres. A small flat cut along every edge, so the edge catches the light as a real one does. */
  bevel?: number;
  /** Faces to leave out, by letter: e, w (x), u, d (y), n, s (z). Only ones pressed against another surface. */
  skip?: string;
  /** Turns the texture a quarter, for grain that runs the other way. */
  turn?: boolean;
}

export class Lit {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly st: number[] = [];
  private readonly chartOf: Chart[] = [];
  private readonly index: number[] = [];

  /** `albedo` is how much light the surface gives back, linear RGB: what the bake bounces off it. */
  constructor(
    private readonly atlas: Atlas,
    readonly albedo: V3,
  ) {}

  private vertex(p: V3, n: V3, uv: [number, number], chart: Chart, s: number, t: number): number {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.uv.push(uv[0], uv[1]);
    this.st.push(Math.min(Math.max(s, 0), 1), Math.min(Math.max(t, 0), 1));
    this.chartOf.push(chart);
    return this.chartOf.length - 1;
  }

  private at(i: number, from: number[]): V3 {
    return [from[i * 3], from[i * 3 + 1], from[i * 3 + 2]];
  }

  /** Adds a triangle, wound so that it faces the way its corners' normals do. */
  private tri(a: number, b: number, c: number): void {
    const pa = this.at(a, this.position);
    const face = cross(sub(this.at(b, this.position), pa), sub(this.at(c, this.position), pa));
    if (len(face) < 1e-12) return;
    const want = add(add(this.at(a, this.normal), this.at(b, this.normal)), this.at(c, this.normal));
    if (dot(face, want) >= 0) this.index.push(a, b, c);
    else this.index.push(a, c, b);
  }

  /** A flat rectangle from a corner and two edges. It faces along eu × ev. */
  quad(o: V3, eu: V3, ev: V3, density: number, turn = false): Face {
    const n = unit(cross(eu, ev));
    const chart = this.atlas.chart(len(eu), len(ev), density);
    const corners: [V3, number, number][] = [
      [o, 0, 0],
      [add(o, eu), 1, 0],
      [add(add(o, eu), ev), 1, 1],
      [add(o, ev), 0, 1],
    ];
    const [a, b, c, d] = corners.map(([p, s, t]) => this.vertex(p, n, metres(p, n, turn), chart, s, t));
    this.tri(a, b, c);
    this.tri(a, c, d);
    return { o, eu, ev, chart };
  }

  /** A flat piece lying on a face already made, such as an inlay. It takes that face's light. */
  on(face: Face, o: V3, eu: V3, ev: V3, turn = false): void {
    const n = unit(cross(eu, ev));
    const uu = dot(face.eu, face.eu);
    const vv = dot(face.ev, face.ev);
    const corners = [o, add(o, eu), add(add(o, eu), ev), add(o, ev)];
    const [a, b, c, d] = corners.map((p) => {
      const r = sub(p, face.o);
      return this.vertex(p, n, metres(p, n, turn), face.chart, dot(r, face.eu) / uu, dot(r, face.ev) / vv);
    });
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** A box, with its edges cut if asked. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, density: number, options: BoxOptions = {}): void {
    const lo: V3 = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)];
    const hi: V3 = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)];
    const r = options.bevel ?? 0;
    const skip = options.skip ?? '';
    const turn = options.turn ?? false;
    const axisOf = (d: V3): 0 | 1 | 2 => (d[0] !== 0 ? 0 : d[1] !== 0 ? 1 : 2);

    const faces = new Map<string, Face>();
    for (const side of SIDES) {
      if (skip.includes(side.id)) continue;
      const o: V3 = [0, 0, 0];
      o[side.axis] = side.sign > 0 ? hi[side.axis] : lo[side.axis];
      const edges = [side.u, side.v].map((d): V3 => {
        const k = axisOf(d);
        const sign = d[k];
        o[k] = sign > 0 ? lo[k] + r : hi[k] - r;
        return mul(d, hi[k] - lo[k] - 2 * r);
      });
      faces.set(side.id, this.quad([o[0], o[1], o[2]], edges[0], edges[1], density, turn));
    }
    if (r <= 0) return;

    const side = (axis: number, sign: number) => SIDES.find((s) => s.axis === axis && s.sign === sign)!;
    const normalOf = (axis: number, sign: number): V3 => {
      const n: V3 = [0, 0, 0];
      n[axis] = sign;
      return n;
    };
    /** A corner of the face that looks along `axis`, pulled in by the bevel on the other two axes. */
    const corner = (axis: number, signs: V3): V3 => {
      const p: V3 = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        if (k === axis) p[k] = signs[k] > 0 ? hi[k] : lo[k];
        else p[k] = signs[k] > 0 ? hi[k] - r : lo[k] + r;
      }
      return p;
    };
    const placeOn = (face: Face, p: V3): [number, number] => {
      const rel = sub(p, face.o);
      return [dot(rel, face.eu) / dot(face.eu, face.eu), dot(rel, face.ev) / dot(face.ev, face.ev)];
    };

    // The twelve edges: a narrow strip between two faces, shaded from one to the other.
    for (let a = 0; a < 3; a++) {
      for (let b = a + 1; b < 3; b++) {
        const c = 3 - a - b;
        for (const sa of [1, -1]) {
          for (const sb of [1, -1]) {
            const ownA = faces.get(side(a, sa).id);
            const ownB = faces.get(side(b, sb).id);
            const owner = ownA ?? ownB;
            if (!owner) continue;
            const ownerAxis = ownA ? a : b;
            const made: number[] = [];
            for (const sc of [-1, 1]) {
              const signs: V3 = [0, 0, 0];
              signs[a] = sa;
              signs[b] = sb;
              signs[c] = sc;
              const pa = corner(a, signs);
              const pb = corner(b, signs);
              const [s, t] = placeOn(owner, ownerAxis === a ? pa : pb);
              const ownerNormal = normalOf(ownerAxis, ownerAxis === a ? sa : sb);
              made.push(
                this.vertex(pa, normalOf(a, sa), metres(pa, ownerNormal, turn), owner.chart, s, t),
                this.vertex(pb, normalOf(b, sb), metres(pb, ownerNormal, turn), owner.chart, s, t),
              );
            }
            const [a0, b0, a1, b1] = made;
            this.tri(a0, a1, b1);
            this.tri(a0, b1, b0);
          }
        }
      }
    }
    // The eight corners.
    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        for (const sz of [1, -1]) {
          const signs: V3 = [sx, sy, sz];
          const ownerAxis = [0, 1, 2].find((k) => faces.has(side(k, signs[k]).id));
          if (ownerAxis === undefined) continue;
          const owner = faces.get(side(ownerAxis, signs[ownerAxis]).id)!;
          const [s, t] = placeOn(owner, corner(ownerAxis, signs));
          const ownerNormal = normalOf(ownerAxis, signs[ownerAxis]);
          const made = [0, 1, 2].map((k) => {
            const p = corner(k, signs);
            return this.vertex(p, normalOf(k, signs[k]), metres(p, ownerNormal, turn), owner.chart, s, t);
          });
          this.tri(made[0], made[1], made[2]);
        }
      }
    }
  }

  /**
   * A turned piece: a profile of (radius, height) spun round an upright axis.
   * Give the profile from the bottom, up the outside, and in across the top.
   */
  lathe(cx: number, cz: number, profile: [number, number][], density: number, options: { segments?: number; smooth?: boolean } = {}): void {
    const segments = options.segments ?? 48;
    const along: number[] = [0];
    for (let i = 1; i < profile.length; i++) {
      along.push(along[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
    }
    const total = along[along.length - 1];
    const widest = Math.max(...profile.map((p) => p[0]));
    const chart = this.atlas.chart(Math.PI * 2 * widest, total, density);
    // Each band's own facing, in (radius, height).
    const bands: [number, number][] = [];
    for (let i = 0; i < profile.length - 1; i++) {
      const dr = profile[i + 1][0] - profile[i][0];
      const dy = profile[i + 1][1] - profile[i][1];
      const l = Math.hypot(dr, dy) || 1;
      bands.push([dy / l, -dr / l]);
    }
    const facing = (band: number, end: 0 | 1): [number, number] => {
      if (!options.smooth) return bands[band];
      const point = band + end;
      const before = bands[Math.max(point - 1, 0)];
      const after = bands[Math.min(point, bands.length - 1)];
      const l = Math.hypot(before[0] + after[0], before[1] + after[1]) || 1;
      return [(before[0] + after[0]) / l, (before[1] + after[1]) / l];
    };
    for (let band = 0; band < bands.length; band++) {
      const rings: number[][] = [];
      for (const end of [0, 1] as const) {
        const [radius, height] = profile[band + end];
        const [nr, ny] = facing(band, end);
        const ring: number[] = [];
        for (let k = 0; k <= segments; k++) {
          const angle = (k / segments) * Math.PI * 2;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          ring.push(
            this.vertex(
              [cx + radius * cos, height, cz + radius * sin],
              [nr * cos, ny, nr * sin],
              [angle * widest, along[band + end]],
              chart,
              k / segments,
              total > 0 ? along[band + end] / total : 0,
            ),
          );
        }
        rings.push(ring);
      }
      for (let k = 0; k < segments; k++) {
        this.tri(rings[0][k], rings[0][k + 1], rings[1][k + 1]);
        this.tri(rings[0][k], rings[1][k + 1], rings[1][k]);
      }
    }
  }

  /** A flat face of any outline, with holes: `outline` and `holes` are in metres along eu and ev from o. */
  shape(o: V3, eu: V3, ev: V3, outline: [number, number][], holes: [number, number][][], density: number, turn = false): Face {
    const u = unit(eu);
    const v = unit(ev);
    const n = unit(cross(u, v));
    const u0 = Math.min(...outline.map((p) => p[0]));
    const u1 = Math.max(...outline.map((p) => p[0]));
    const v0 = Math.min(...outline.map((p) => p[1]));
    const v1 = Math.max(...outline.map((p) => p[1]));
    const chart = this.atlas.chart(u1 - u0, v1 - v0, density);
    const points = [...outline, ...holes.flat()];
    const made = points.map(([pu, pv]) => {
      const p = add(add(o, mul(u, pu)), mul(v, pv));
      return this.vertex(p, n, metres(p, n, turn), chart, (pu - u0) / (u1 - u0), (pv - v0) / (v1 - v0));
    });
    const toVectors = (ring: [number, number][]) => ring.map(([x, y]) => new Vector2(x, y));
    for (const [a, b, c] of ShapeUtils.triangulateShape(toVectors(outline), holes.map(toVectors))) {
      this.tri(made[a], made[b], made[c]);
    }
    return { o: add(add(o, mul(u, u0)), mul(v, v0)), eu: mul(u, u1 - u0), ev: mul(v, v1 - v0), chart };
  }

  /** A band swept along a path, such as the inside of an arch: each point with its facing, drawn out along `depth`. */
  strip(path: { p: V3; n: V3 }[], depth: V3, density: number): void {
    const along: number[] = [0];
    for (let i = 1; i < path.length; i++) along.push(along[i - 1] + len(sub(path[i].p, path[i - 1].p)));
    const total = along[along.length - 1];
    const chart = this.atlas.chart(total, len(depth), density);
    const rows = path.map(({ p, n }, i) => {
      const far = add(p, depth);
      return [
        this.vertex(p, n, [along[i], 0], chart, along[i] / total, 0),
        this.vertex(far, n, [along[i], len(depth)], chart, along[i] / total, 1),
      ];
    });
    for (let i = 0; i < rows.length - 1; i++) {
      this.tri(rows[i][0], rows[i + 1][0], rows[i + 1][1]);
      this.tri(rows[i][0], rows[i + 1][1], rows[i][1]);
    }
  }

  /** The finished mesh data. Its second set of texture coordinates is each vertex's place on the lightmap. */
  geometry(): BufferGeometry {
    this.atlas.pack();
    const { width, height } = this.atlas;
    const uv1: number[] = [];
    for (let i = 0; i < this.chartOf.length; i++) {
      const c = this.chartOf[i];
      uv1.push((c.x + 0.5 + this.st[i * 2] * (c.w - 1)) / width, (c.y + 0.5 + this.st[i * 2 + 1] * (c.h - 1)) / height);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('uv1', new Float32BufferAttribute(uv1, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}
