import { BufferAttribute, BufferGeometry } from 'three';
import { pchip } from '../../math';

/**
 * One horizontal section of a lofted form.
 *
 * The section is a superellipse: n = 2 is an ellipse, larger n squares it off.
 * That one exponent shapes a shoulder, a neck or a face from the same surface.
 */
export interface Ring {
  /** Height of the section, metres. Must increase from ring to ring. */
  y: number;
  /** Half width (x). */
  w: number;
  /** Half depth (z). */
  d: number;
  /** Superellipse exponent. */
  n?: number;
  /** Depth scale of the front half (z > 0). Below 1 flattens the front. */
  front?: number;
  /** Shift of the section along z. */
  z?: number;
}

export interface LoftOptions {
  /** Segments around the section. */
  around?: number;
  /** Optional spacing around each ring, so detail can be spent on the face. */
  sample?: (u: number) => number;
  /** Rows along the height. */
  rows?: number;
  /** Or the height of every row, lowest first: close together where the form turns, far apart where it runs straight. */
  heights?: number[];
}

const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

/**
 * Builds a smooth surface through the given sections.
 *
 * The light shader uses `around` in turns, with 0.25 at the front centre.
 * The first and last samples span one full turn, even if the seam is offset.
 */
export function loft(rings: Ring[], options: LoftOptions = {}): BufferGeometry {
  const around = options.around ?? 128;
  const rows = options.heights ? options.heights.length - 1 : (options.rows ?? 96);

  const ys = rings.map((r) => r.y);
  const fw = pchip(ys, rings.map((r) => r.w));
  const fd = pchip(ys, rings.map((r) => r.d));
  const fn = pchip(ys, rings.map((r) => r.n ?? 2));
  const ff = pchip(ys, rings.map((r) => r.front ?? 1));
  const fz = pchip(ys, rings.map((r) => r.z ?? 0));

  const y0 = ys[0];
  const y1 = ys[ys.length - 1];
  const cols = around + 1;
  const count = (rows + 1) * cols;
  const position = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const aroundAttr = new Float32Array(count);

  for (let i = 0; i <= rows; i++) {
    const y = options.heights ? options.heights[i] : y0 + ((y1 - y0) * i) / rows;
    const v = (y - y0) / (y1 - y0);
    const w = Math.max(fw(y), 0);
    const d = Math.max(fd(y), 0);
    const e = 2 / Math.max(fn(y), 1.2);
    const front = ff(y);
    const zo = fz(y);
    for (let j = 0; j < cols; j++) {
      const u = options.sample ? options.sample(j / around) : j / around;
      const a = u * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const k = (i * cols + j) * 3;
      const z = d * spow(s, e);
      position[k] = w * spow(c, e);
      position[k + 1] = y;
      position[k + 2] = (z > 0 ? z * front : z) + zo;
      uv[(i * cols + j) * 2] = u;
      uv[(i * cols + j) * 2 + 1] = v;
      aroundAttr[i * cols + j] = u;
    }
  }

  const index: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const dd = c + 1;
      index.push(a, c, b, b, c, dd);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('around', new BufferAttribute(aroundAttr, 1));
  geometry.setIndex(index);
  smoothNormals(geometry, rows, cols);
  return geometry;
}

/** Vertex normals, with the seam column averaged so no line shows down the back. */
export function smoothNormals(geometry: BufferGeometry, rows: number, cols: number): void {
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal') as BufferAttribute;
  for (let i = 0; i <= rows; i++) {
    const a = i * cols;
    const b = a + cols - 1;
    const x = normal.getX(a) + normal.getX(b);
    const y = normal.getY(a) + normal.getY(b);
    const z = normal.getZ(a) + normal.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    normal.setXYZ(a, x / l, y / l, z / l);
    normal.setXYZ(b, x / l, y / l, z / l);
  }
  normal.needsUpdate = true;
}
