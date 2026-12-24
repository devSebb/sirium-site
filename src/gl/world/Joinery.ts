import {
  AdditiveBlending,
  type BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
} from 'three';
import { ui } from '../../tokens';
import type { LookRig } from '../look/LookRig';
import { Batch, type Kit } from './kit';

/** A turned column, fluted rather than faceted. Keep the side normals smooth within each flute. */
export function reeded(x: number, z: number, y0: number, y1: number, r0: number, r1: number, reeds: number): BufferGeometry {
  const body = new CylinderGeometry(r1, r0, y1 - y0, reeds * 4, 1, true);
  const p = body.getAttribute('position');
  const n = body.getAttribute('normal');
  const depth = Math.min(0.09, 1.5 / reeds);
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i));
    const wave = (1 - Math.cos(a * reeds)) * 0.5;
    const r = (p.getY(i) > 0 ? r1 : r0) * (1 - depth * wave);
    const b = a + 0.5 * depth * reeds * Math.sin(a * reeds);
    p.setXYZ(i, x + Math.sin(a) * r, (y0 + y1) / 2 + p.getY(i), z + Math.cos(a) * r);
    n.setXYZ(i, Math.sin(b), n.getY(i), Math.cos(b));
  }
  return body;
}

/** Brass inlay or a thin line of light on a horizontal face. */
export function dial(x: number, y: number, z: number, radius: number, width: number, count = 80): RingGeometry {
  return new RingGeometry(radius - width, radius, count).rotateX(-Math.PI / 2).translate(x, y, z);
}

/** Restrained profile used on the plinths, above and below the reeding. */
export function column(k: Kit, x: number, z: number, y: number, h: number, r: number): void {
  const cap = Math.min(h * 0.12, 0.32);
  // A hollow profile avoids drawing the hidden end caps of every course.
  const course = (batch: Batch, from: number, to: number, bottom: number, top: number): void => {
    batch.add(new CylinderGeometry(r * top, r * bottom, to - from, 24, 1, true).translate(x, y + (from + to) / 2, z));
  };
  course(k.stone, 0, cap * 0.5, 1.18, 1.13);
  course(k.brass, cap * 0.5, cap * 0.64, 1.13, 1.1);
  course(k.stone, cap * 0.64, cap, 1.1, 1);
  k.stone.add(reeded(x, z, y + cap, y + h - cap, r, 0.88 * r, 20));
  course(k.brass, h - cap, h - cap * 0.86, 0.88, 0.9);
  course(k.stone, h - cap * 0.86, h, 0.9, 1.18);
  k.stone.add(dial(x, y + cap, z, r, r * 0.09, 32));
  k.brass.add(new RingGeometry(r * 0.8, r * 0.88, 32).rotateX(Math.PI / 2).translate(x, y + h - cap, z));
}

/**
 * Soft contact shadows and reflected light, stamped on the receiving surface.
 * Each room gets at most two batches, regardless of the number of lights or objects.
 * The falloff lives on the vertices, so there are no image requests or render targets.
 */
export class Bounce {
  private readonly shadows = new Batch();
  private readonly pools = new Batch();
  private readonly shade = new MeshBasicMaterial({ color: ui.ink, transparent: true, vertexColors: true, depthWrite: false });
  private readonly light = new MeshBasicMaterial({ transparent: true, vertexColors: true, depthWrite: false, blending: AdditiveBlending });
  private readonly group = new Group();

  constructor(rig: LookRig) {
    rig.bind(this.light.color, (r) => r.inlayLight);
  }

  /** A positive strength adds light, a negative one shades. Optional wall angle faces along z at zero. */
  stamp(x: number, y: number, z: number, w: number, d: number, strength: number, wall?: number): void {
    const g = new PlaneGeometry(w, d, 6, 6);
    const uv = g.getAttribute('uv');
    const colours = new Float32Array(uv.count * 4);
    for (let i = 0; i < uv.count; i++) {
      const s = 2 * uv.getX(i) - 1;
      const t = 2 * uv.getY(i) - 1;
      const falloff = (1 - s * s) * (1 - t * t);
      colours.set([1, 1, 1, Math.abs(strength) * falloff * falloff], 4 * i);
    }
    g.setAttribute('color', new Float32BufferAttribute(colours, 4));
    if (wall === undefined) g.rotateX(-Math.PI / 2);
    else g.rotateY(wall);
    g.translate(x, y, z);
    (strength < 0 ? this.shadows : this.pools).add(g);
  }

  into(parent: Group): void {
    if (!this.shadows.empty) this.group.add(this.shadows.mesh(this.shade, false));
    if (!this.pools.empty) this.group.add(this.pools.mesh(this.light, false));
    this.group.renderOrder = -2;
    parent.add(this.group);
  }

  set(amount: number): void {
    this.group.visible = amount > 0.004;
    this.shade.opacity = this.light.opacity = amount;
  }
}
