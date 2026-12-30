import {
  BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Group, Mesh, TubeGeometry, Vector3,
  type Material,
} from 'three';

export type Section = [y: number, halfWidth: number, halfDepth: number, centreZ?: number, centreX?: number];
export const pi = Math.PI;
export const { cos, sin, abs } = Math;
export const limit = (n: number) => Math.max(0, Math.min(1, n));
export const bell = (d: number) => Math.exp(-d * d);
type Shape = (p: Vector3, angle: number, v: number) => void;

/** Closed horizontal sections. Catmull tangents keep a shoulder round and a cuff crisp.
 * Angles start at the centre front and increase towards the offering hand. */
export function cut(rows: Section[], shape?: Shape, sides = 36, detail = 3) {
  const vertices: number[] = [], index: number[] = [], uv: number[] = [];
  const point = new Vector3();
  const last = rows.length - 1;
  const steps = last * detail;
  for (let j = 0; j <= steps; j++) {
    const i = Math.min(last - 1, Math.floor(j / detail)), k = j / detail - i;
    const at = (n: number) => {
      const a = rows[Math.max(0, i - 1)][n] ?? 0, b = rows[i][n] ?? 0;
      const c = rows[i + 1][n] ?? 0, d = rows[Math.min(i + 2,last)][n] ?? 0;
      return b + .5 * k * (c - a + k * (2*a - 5*b + 4*c - d + k * (3*(b-c) + d-a)));
    };
    const y = at(0), w = at(1), r = at(2), z = at(3), x = at(4);
    for (let h = 0; h < sides; h++) {
      const angle = h * 2 * pi / sides;
      point.set(x + sin(angle) * w, y, z + cos(angle) * r);
      shape?.(point, angle, j / steps);
      vertices.push(point.x, point.y, point.z);
      uv.push(h/sides, j/steps);
      if (j === steps) continue;
      const v = j * sides + h, u = j * sides + (h + 1) % sides;
      index.push(v, u, u+sides, v, u+sides, v+sides);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv,2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function add(parent: Group, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x,y,z);
  parent.add(mesh);
  return mesh;
}
export function piping(parent: Group, material: Material, width: number, ...points: number[][]) {
  const path = new CatmullRomCurve3(points.map(([x,y,z])=>new Vector3(x,y,z)));
  return add(parent,new TubeGeometry(path,points.length*5,width,6),material);
}
