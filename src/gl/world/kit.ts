import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Path,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LightState } from '../../tokens';
import type { LookRig } from '../look/LookRig';

/**
 * What the building is put together from: slabs, drums, walls with arches,
 * and letters of light. Plain shapes; the finish comes later.
 */

/** Stamps UVs in metres, so one texture tile is always one module. */
export function worldUV(geometry: BufferGeometry): BufferGeometry {
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, p.getZ(i), p.getY(i));
    else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, p.getX(i), p.getZ(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return geometry;
}

/** Collects pieces that share a material and merges them into one mesh. */
export class Batch {
  private readonly parts: BufferGeometry[] = [];

  get empty(): boolean {
    return this.parts.length === 0;
  }

  slab(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): this {
    const g = new BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.parts.push(worldUV(g));
    return this;
  }

  /** Four slabs round a square hole: a floor with a pit in it, a rim, a frame. */
  ring(x: number, z: number, outer: number, inner: number, y0: number, y1: number): this {
    this.slab(x - outer, x + outer, y0, y1, z + inner, z + outer);
    this.slab(x - outer, x + outer, y0, y1, z - outer, z - inner);
    this.slab(x - outer, x - inner, y0, y1, z - inner, z + inner);
    this.slab(x + inner, x + outer, y0, y1, z - inner, z + inner);
    return this;
  }

  /** A round piece standing at (x, z). */
  drum(x: number, z: number, y0: number, y1: number, radius: number, sides = 40, top = radius): this {
    const g = new CylinderGeometry(top, radius, y1 - y0, sides);
    g.translate(x, (y0 + y1) / 2, z);
    this.parts.push(g);
    return this;
  }

  add(geometry: BufferGeometry): this {
    this.parts.push(geometry);
    return this;
  }

  mesh(material: Material, shadows = true): Mesh {
    // Boxes carry an index and extrusions do not; a merge wants one kind.
    const mixed = this.parts.some((part) => !part.index);
    const parts = mixed ? this.parts.map((part) => (part.index ? part.toNonIndexed() : part)) : this.parts;
    const merged = mergeGeometries(parts);
    for (const part of new Set([...this.parts, ...parts])) part.dispose();
    const mesh = new Mesh(merged, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    return mesh;
  }
}

/** The materials every part of the building is made from. */
export interface Finishes {
  concrete: Material;
  floor: Material;
  stone: Material;
  frame: Material;
  brass: Material;
  walnut: Material;
  felt: Material;
  leaf: Material;
  water: Material;
  land: Material;
  /** The light panel in a coffer. */
  panel: Material;
  /** A line of the building's own light, and the light of a slit. Light stays in the glasses. */
  light: Material;
  slit: Material;
}

const CASTS: Record<keyof Finishes, boolean> = {
  concrete: true,
  floor: true,
  stone: true,
  frame: true,
  brass: false,
  walnut: true,
  felt: true,
  leaf: true,
  water: false,
  land: true,
  panel: false,
  light: false,
  slit: false,
};

/** One batch for each finish. Build a room into it, then turn it into a handful of meshes. */
export class Kit {
  readonly concrete = new Batch();
  readonly floor = new Batch();
  readonly stone = new Batch();
  readonly frame = new Batch();
  readonly brass = new Batch();
  readonly walnut = new Batch();
  readonly felt = new Batch();
  readonly leaf = new Batch();
  readonly water = new Batch();
  readonly land = new Batch();
  readonly panel = new Batch();
  readonly light = new Batch();
  readonly slit = new Batch();

  /** Two slits side by side on a wall that faces along x (`face` is its x) or along z. Never a lone slit. */
  slits(wall: 'x' | 'z', face: number, at: number, y0: number, y1: number, out: number, width = 0.1, gap = 0.42): this {
    for (const offset of [-gap / 2, gap / 2]) {
      const a = at + offset - width / 2;
      const b = at + offset + width / 2;
      if (wall === 'x') this.slit.slab(face, face + 0.006 * out, y0, y1, a, b);
      else this.slit.slab(a, b, y0, y1, face, face + 0.006 * out);
    }
    return this;
  }

  into(group: Group, finishes: Finishes, swap: Partial<Finishes> = {}): void {
    for (const key of Object.keys(CASTS) as (keyof Finishes)[]) {
      const batch = this[key];
      if (batch.empty) continue;
      group.add(batch.mesh(swap[key] ?? finishes[key], CASTS[key]));
    }
  }
}

export interface Arch {
  /** Its middle, along the wall. */
  at: number;
  half: number;
  spring: number;
  sill?: number;
}

function archPath(arch: Arch, flip: number): Path {
  const a = (arch.at - arch.half) * flip;
  const b = (arch.at + arch.half) * flip;
  const x0 = Math.min(a, b);
  const x1 = Math.max(a, b);
  const y0 = arch.sill ?? 0;
  const path = new Path();
  path.moveTo(x0, y0);
  path.lineTo(x0, arch.spring);
  path.absarc((x0 + x1) / 2, arch.spring, (x1 - x0) / 2, Math.PI, 0, true);
  path.lineTo(x1, y0);
  path.closePath();
  return path;
}

/**
 * A wall pierced by arches.
 *
 * `runs` is the direction the wall runs in: 'x' for a wall you walk through going along z,
 * 'z' for one you walk through going along x. `from` and `to` are its ends along that run,
 * `face` is where it starts in the other direction, and `depth` how far it goes from there
 * (negative to go the other way). A deep one is a passage.
 */
export function archWall(
  runs: 'x' | 'z',
  from: number,
  to: number,
  y0: number,
  y1: number,
  face: number,
  depth: number,
  arches: Arch[],
): BufferGeometry {
  // Seen from above, a wall that runs along z is the same shape turned a quarter; mirror it so the turn lands it right.
  const flip = runs === 'z' && depth > 0 ? -1 : 1;
  const u0 = Math.min(from * flip, to * flip);
  const u1 = Math.max(from * flip, to * flip);
  const shape = new Shape();
  shape.moveTo(u0, y0);
  shape.lineTo(u1, y0);
  shape.lineTo(u1, y1);
  shape.lineTo(u0, y1);
  shape.closePath();
  for (const arch of arches) shape.holes.push(archPath(arch, flip));
  const geometry = new ExtrudeGeometry(shape, { depth: Math.abs(depth), bevelEnabled: false, curveSegments: 32 });
  if (runs === 'x') {
    geometry.translate(0, 0, depth > 0 ? face : face + depth);
  } else if (depth > 0) {
    geometry.rotateY(Math.PI / 2);
    geometry.translate(face, 0, 0);
  } else {
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(face, 0, 0);
  }
  return geometry;
}

/** A flat slab with one round hole through it: a roof with an eye. Its underside is at y. */
export function eyedSlab(x0: number, x1: number, z0: number, z1: number, y: number, thickness: number, cx: number, cz: number, radius: number): BufferGeometry {
  const shape = new Shape();
  // Drawn in (x, -z), then laid flat.
  shape.moveTo(x0, -z0);
  shape.lineTo(x1, -z0);
  shape.lineTo(x1, -z1);
  shape.lineTo(x0, -z1);
  shape.closePath();
  const eye = new Path();
  eye.absarc(cx, -cz, radius, 0, Math.PI * 2, true);
  shape.holes.push(eye);
  const geometry = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 48 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y, 0);
  return geometry;
}

/** Letters in the building's own light: a room's name over its door. */
export class Sign {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;

  /** `turn` is its rotation about y: 0 faces +z, a quarter turn faces +x. */
  constructor(private readonly text: string, width: number, x: number, y: number, z: number, turn: number) {
    this.canvas.width = 1024;
    this.canvas.height = 160;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false });
    this.mesh = new Mesh(new PlaneGeometry(width, (width * 160) / 1024), this.material);
    this.mesh.position.set(x, y, z);
    this.mesh.rotation.y = turn;
    this.draw();
  }

  /** Lights the letters with the building's own light, at each hour's strength. */
  lit(rig: LookRig, levels: Record<LightState, number> = { day: 0.6, dusk: 1.2, night: 1.25 }): this {
    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    rig.level(levels, (v) => this.material.color.copy(tone).multiplyScalar(v));
    return this;
  }

  /** Draws again, for when the faces have loaded. */
  draw(): void {
    const c = this.canvas.getContext('2d')!;
    const { width, height } = this.canvas;
    c.clearRect(0, 0, width, height);
    c.fillStyle = '#ffffff';
    c.textBaseline = 'middle';
    const text = this.text.toUpperCase();
    // A long name is set smaller, so that it always fits.
    let size = 76;
    let gap = 22;
    let total = 0;
    for (let pass = 0; pass < 2; pass++) {
      c.font = `${size}px Michroma, sans-serif`;
      total = -gap;
      for (const ch of text) total += c.measureText(ch).width + gap;
      const fit = (width - 48) / total;
      if (fit >= 1) break;
      size *= fit;
      gap *= fit;
    }
    let x = (width - total) / 2;
    for (const ch of text) {
      c.fillText(ch, x, height / 2 + 4);
      x += c.measureText(ch).width + gap;
    }
    this.texture.needsUpdate = true;
  }
}
