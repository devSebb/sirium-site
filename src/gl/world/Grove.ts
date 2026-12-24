import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  Quaternion,
  type Material,
} from 'three';
import type { LookRig } from '../look/LookRig';
import { Batch, Kit } from './kit';
import { column } from './Joinery';
import type { Building } from './Building';

const TAU = 2 * Math.PI;
function sequence() {
  let seed = 124653;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** The cypress trunk is hidden by overlapping fans. Flexible ends respond more to the breeze. */
class Foliage {
  private readonly points: number[] = [];
  private readonly tints: number[] = [];
  private readonly normal: number[] = [];
  private readonly indices: number[] = [];
  private readonly wind: number[] = [];
  private readonly random = sequence();
  private readonly bark = new Batch();

  private spear(x: number, y: number, z: number, angle: number, length: number, width: number, tilt: number, tone: number, olive = false) {
    const dx = Math.cos(angle),
      dz = Math.sin(angle),
      l = length * tilt;
    const i = this.points.length / 3;
    this.points.push(
      x,
      y,
      z,
      x - dz * width + dx * l * 0.55,
      y + length * 0.46,
      z + dx * width + dz * l * 0.55,
      x + dx * l,
      y + length,
      z + dz * l,
      x + dz * width + dx * l * 0.55,
      y + length * 0.46,
      z - dx * width + dz * l * 0.55,
    );
    const amount = olive ? 0.06 : 0.018 * y;
    this.wind.push(amount * 0.7, amount, amount * 1.08, amount);
    this.indices.push(i, i + 1, i + 2, i + 2, i + 3, i);
    for (const m of [0.41, 0.81, 1, 0.72]) {
      const v = tone * m;
      this.normal.push(dx, 0.35 + 0.44 * m, dz);
      this.tints.push(v * (olive ? 1.11 : 0.85), v, v * (olive ? 0.74 : 0.57));
    }
  }

  cypress(x: number, base: number, z: number, height: number, radius: number, count: number) {
    const random = this.random;
    this.bark.drum(x, z, base, base + height * 0.69, 0.112, 7, 0.047);
    const crown = height * 0.9,
      lean = (random() - 0.5) * 0.31;
    for (let i = 0; i < count; i++) {
      const q = i / count,
        a = i * 2.3999632 + random() * 0.26;
      const width = radius * Math.pow(Math.sin(Math.pow(q, 0.48) * Math.PI), 0.61);
      const r = width * (0.6 + 0.36 * random());
      const h = base + height * 0.085 + crown * q;
      const b = x + lean * q + Math.cos(a) * r,
        c = z + Math.sin(a) * r;
      const length = 0.16 + 0.42 * random();
      const value = 0.45 + random() * 0.76 + Math.cos(h * 7 + a * 2) * 0.1;
      this.spear(b, h, c, a, length, 0.056 + width * 0.147, 0.12 + random() * 0.32, value);
      if (i % 2 === 1) this.spear(b, h, c, a + 0.57, length * 0.88, 0.065, 0.31 + random() * 0.54, value * 0.85);
    }
  }

  /** Branch from node to node, then grow pairs of opposing leaves along the outer shoots. */
  olive(root: Vector3, reach: Vector3, radius: number, depth: number) {
    const random = this.random;
    const end = root.clone().add(reach);
    const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), reach.clone().normalize());
    const center = root.clone().lerp(end, 0.5);
    this.bark.add(
      new CylinderGeometry(radius * 0.6, radius, reach.length(), depth >= 2 ? 8 : 4, 1, true)
        .applyQuaternion(rotation)
        .translate(center.x, center.y, center.z),
    );
    if (depth > 0) {
      for (let i = 0; i < (depth > 2 ? 3 : 4); i++) {
        const a = random() * TAU;
        const v = reach
          .clone()
          .multiplyScalar(0.56)
          .add(new Vector3(Math.cos(a), random() - 0.48, Math.sin(a)).multiplyScalar(reach.length() * 0.49));
        this.olive(root.clone().lerp(end, 0.53 + random() * 0.47), v, radius * 0.52, depth - 1);
      }
    } else {
      for (let i = 0; i < 17; i++) {
        const p = root.clone().lerp(end, random() * 1.3);
        const a = i * 2.48;
        this.spear(p.x, p.y, p.z, a, 0.067 + 0.106 * random(), 0.026 + random() * 0.016, 1.1 + random() * 0.92, 0.52 + random() * 1.46, true);
      }
    }
  }

  append(group: Group, material: Material, trunk: Material) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.points, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.tints, 3));
    g.setAttribute('breeze', new Float32BufferAttribute(this.wind, 1));
    g.setIndex(this.indices);
    const leaves = new Mesh(g, material);
    leaves.castShadow = true;
    group.add(leaves, this.bark.mesh(trunk));
  }
}

export class Grove {
  readonly group = new Group();
  private readonly gardens = new Group();
  private readonly pool = new Group();
  private readonly clock = { value: 0 };

  constructor(rig: LookRig, building: Building) {
    const leaves = new MeshStandardMaterial({ side: DoubleSide, vertexColors: true, roughness: 0.83 });
    const tint = rig.bind(new Color(), (r) => r.leaf);
    rig.level({ day: 1.12, dusk: 0.93, night: 0.51 }, (v) => leaves.color.copy(tint).multiplyScalar(v));
    leaves.onBeforeCompile = (shader) => {
      shader.uniforms.breezeTime = this.clock;
      shader.vertexShader =
        'attribute float breeze; uniform float breezeTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        transformed.x += breeze * (.45*sin(position.y*1.4 + breezeTime*1.3 + position.z) + .31*sin(position.x*3. + breezeTime*1.62));
        transformed.z += breeze*.31*sin(breezeTime*1.3 + position.x);`,
        );
    };
    const f = building.finishes;
    const front = new Foliage(),
      garden = new Foliage(),
      k = new Kit();
    for (const s of [-1, 1])
      for (let i = 0; i < 6; i++) {
        const x = s * (8.24 + i * 2.93),
          z = 18.76 + Math.sin(i * 21.4) * 0.9;
        front.cypress(x, -0.28, z, 6.85 + 0.93 * Math.sin(i * 21.6 + s), 0.48 + 0.078 * Math.cos(i * 21.3), 780);
      }
    // Shadow of the near colonnade, with a view out between the shafts as we leave the shore.
    k.stone.slab(-22, -14.7, -1.19, -0.56, 28.8, 51.9);
    k.frame.slab(-22, -14.8, 7.7, 8.04, 28.8, 52);
    for (let i = 0; i < 6; i++) column(k, -15.6, 30.2 + 4 * i, -0.56, 8.29, 0.75);

    // A live branch at the edge of the frame. The trunk rises from a square basin beside the walk.
    for (const [x, z] of [
      [-2.04, 38.24],
      [10, 31],
    ]) {
      k.stone.slab(x - 1.17, x + 1.17, -1.2, -0.23, z - 1.28, z + 1.28);
      k.frame.slab(x - 1.06, x + 1.06, -0.23, -0.17, z - 1.19, z + 1.19);
      k.brass.slab(x - 1.18, x + 1.18, -0.41, -0.375, z - 1.29, z + 1.29);
      front.olive(new Vector3(x, -0.18, z), new Vector3(0.18, 3.06, -0.14), 0.19, 2);
      for (let i = 0; i < 5; i++) {
        const a = 1.256 * i;
        front.olive(
          new Vector3(x + 0.18, 2.88, z - 0.14),
          new Vector3(1.33 * Math.cos(a), 1.59 + 0.48 * Math.cos(a * 2), 1.44 * Math.sin(a)),
          0.085,
          3,
        );
      }
    }
    k.into(this.pool, f);
    front.append(this.pool, leaves, f.walnut);
    for (const [x, z] of [
      [12.3, 5.6],
      [23.7, 5.6],
      [23.7, -19.4],
      [23.7, -25],
      [7.2, -22.4],
      [7.2, -48.6],
      [10.6, -63.4],
    ]) {
      garden.cypress(x, 0.5, z, 6.5 + Math.sin(z) * 0.6, 0.48, 620);
    }
    for (const [x, z] of [
      [6.5, -67.9],
      [13.35, -67.7],
      [24.5, -67.9],
      [31, -66.9],
      [54, -48.2],
      [54, -55.3],
      [54, -62.7],
      [54, -68.6],
    ]) {
      garden.cypress(x, 0, z, 4.2 + Math.sin(z * 0.7) * 0.96, 0.45, 444);
    }
    garden.append(this.gardens, leaves, f.walnut);
    this.group.add(this.gardens, this.pool);
  }

  update(t: number, elapsed: number) {
    this.clock.value = elapsed;
    this.pool.visible = t < 1.4 || t > 11.4;
    this.gardens.visible = t > 1.36;
  }
}
