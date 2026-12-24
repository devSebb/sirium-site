import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, TextureLoader, TorusGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Bounce, column } from './Joinery';
import { Kit, type Batch } from './kit';
import { PLAN } from './Plan';
import type { Building } from './Building';
import type { LookRig } from '../look/LookRig';

/** A continuous convex moulding sweeping up one jamb, round the arch and down the other. */
function rib(batch: Batch, x: number, z: number, spring: number, radius: number, width: number): void {
  batch.add(new TorusGeometry(radius, width, 4, 38, Math.PI).translate(x, spring, z));
  for (const dx of [-radius, radius]) {
    batch.slab(x + dx - width, x + dx + width, 0, spring, z - width, z + width);
  }
}

/** Recessed bronze lining of the threshold. Light comes through the joints. */
function threshold(k: Kit, x: number, z: number, spring: number, radius: number, direction: number, count: number): void {
  rib(k.brass, x, z, spring, radius + 0.04, 0.058);
  rib(k.light, x, z, spring, radius + 0.155, 0.009);
  for (let i = 0; i < count; i++) {
    const depth = z + direction * (0.095 + i * 0.124);
    rib(k.walnut, x, depth, spring, radius - 0.012, 0.061);
    rib(k.brass, x, depth, spring, radius - 0.069, 0.02);
    if (i % 5 === 1) rib(k.light, x, depth, spring, radius - 0.09, 0.009);
  }
}

function orrery(k: Kit): void {
  const { x, z, height, eye } = PLAN.hub;
  const y = height - 1.24;
  // The suspended calendar sits just below the oculus. Five long pendants echo the approach.
  for (const [radius, width, lift] of [
    [eye, 0.065, 0.53],
    [3.33, 0.06, 0],
    [4.33, 0.032, 0.1],
    [5.12, 0.03, 0.36],
  ]) {
    k.brass.add(new TorusGeometry(radius, width, 5, 84).rotateX(Math.PI / 2).translate(x, y + lift, z));
  }
  for (const radius of [3.26, 4.4]) {
    k.light.add(new TorusGeometry(radius, 0.026, 5, 88).rotateX(Math.PI / 2).translate(x, y, z));
  }
  for (let i = 0; i < 120; i++) {
    const a = (Math.PI * 2 * i) / 120;
    const long = i % 5 === 0;
    const length = long ? 0.84 : 0.26;
    k.brass.add(
      new BoxGeometry(long ? 0.066 : 0.028, 0.072, length)
        .translate(0, y, 3.4 + length * 0.5)
        .rotateY(a)
        .translate(x, 0, z),
    );
    if (i % 24 === 0) {
      const px = x + Math.sin(a) * 4.34;
      const pz = z + Math.cos(a) * 4.34;
      k.brass.drum(px, pz, y - 2.2, height, 0.029, 8);
      k.brass.drum(px, pz, y - 2.62, y - 2.2, 0.135, 24, 0.07);
      k.light.drum(px, pz, y - 2.79, y - 2.62, 0.113, 24);
    }
  }
  // A second instrument, viewed obliquely, marks the orbit of the ring.
  k.brass.add(
    new TorusGeometry(4.88, 0.044, 5, 84)
      .rotateX(1.12)
      .rotateY(-0.7)
      .translate(x, y - 2.16, z),
  );
  k.light.add(
    new TorusGeometry(4.8, 0.018, 5, 84)
      .rotateX(1.12)
      .rotateY(-0.7)
      .translate(x, y - 2.16, z),
  );
}

/** The hall, the Steward's alcove, and the final loggia share the same details. */
export class Atrium {
  private readonly bounce: Bounce;
  private readonly vista = new MeshBasicMaterial({ fog: false, toneMapped: false, transparent: true });
  private night = 0;
  private readonly hall = new Group();
  private readonly entry = new Group();
  private readonly loggia = new Group();
  private readonly dial = new Group();

  constructor(rig: LookRig, building: Building, invalidate: () => void) {
    const { hub, shop, end, door } = PLAN;
    let k = new Kit();
    const bounce = (this.bounce = new Bounce(rig));

    threshold(k, 0, PLAN.facade.front + 0.015, door.spring, door.halfWidth, -1, 9);
    threshold(k, 0, hub.north - 0.01, door.spring, door.halfWidth, 1, 5);
    for (const dx of [-1, 1]) {
      for (const z of [4.1, 6.2, 8.36]) {
        rib(k.brass, 0, z, door.spring, door.halfWidth - 0.04, 0.058);
        rib(k.light, 0, z, door.spring, door.halfWidth - 0.1, 0.014);
        bounce.stamp((door.halfWidth - 0.014) * dx, 1.36, z, 1.8, 4.6, 0.26, (-dx * Math.PI) / 2);
        bounce.stamp(dx * 1.35, 0.002, z, 1.7, 1.33, 0.31);
      }
      k.walnut.slab(dx * 1.49, dx * 1.43, 0.01, 0.36, 3.36, 9.14);
      k.brass.slab(dx * 1.49, dx * 1.42, 0.36, 0.382, 3.36, 9.14);
      k.brass.slab(dx * 0.84, dx * 0.858, 0, 0.004, 10, 3.2);
      k.light.slab(dx * 0.89, dx * 0.898, 0, 0.004, 10, 3.2);
      k.slits('z', PLAN.facade.front, dx * 2.19, 1.35, 8.4, 1, 0.036, 0.154);
    }
    k.into(this.entry, building.finishes);
    k = new Kit();
    orrery(k);
    k.into(this.dial, building.finishes);
    const far = new Kit();
    threshold(far, end.x, end.z + 0.01, end.arch.spring, end.arch.half, -1, 5);
    k = new Kit();
    threshold(k, 0, hub.south + 0.01, shop.arch.spring, shop.arch.half, -1, 9);

    // Keep the main sight lines clear, including the stair to the trading floor.
    for (const dx of [-1, 1]) {
      for (const offset of [3.32, 7.94]) {
        const x = dx * offset;
        const z = hub.south + 0.92;
        column(k, x, z, 0, 8.26, 0.52);
        bounce.stamp(x, 0.008, z, 3, 4, -0.88);
        bounce.stamp(x, 3.2, hub.south + 0.014, 3.8, 12, -0.72, 0);
      }
      for (const x of [4.24, 6.5]) {
        k.walnut.slab(dx * x - 0.06, dx * x + 0.06, 0.42, 7.55, hub.south, hub.south + 0.14);
      }
      bounce.stamp(dx * 5.4, 4, hub.south + 0.01, 3, 10, 0.23, 0);
      for (const z of [0.72, -10.6, -14.12]) {
        column(k, hub.west + 0.62, z, 0, 8.2, 0.44);
        bounce.stamp(hub.west + 0.62, 0.008, z, 3, 3, -0.85);
      }
      const x = end.x + dx * 2.98;
      column(far, x, end.z + 0.46, 0, 7.58, 0.35);
      bounce.stamp(x, 0.006, end.z + 0.56, 2.3, 2.6, -0.94);
      bounce.stamp(end.x + dx * 2.23, 1.4, end.z + 0.015, 1.37, 5.8, 0.2, 0);
    }
    for (let i = 0; i <= 5; i++) {
      const z = hub.north - (i * (hub.north - hub.south)) / 5;
      column(k, hub.east - 0.38, z, 0, hub.colonnade, 0.43);
      bounce.stamp(hub.east - 0.38, 0.006, z, 3.2, 3, -0.7);
    }
    for (const [y, h, depth] of [
      [0.09, 0.04, 0.079],
      [7.94, 0.38, 0.55],
      [8.46, 0.06, 0.68],
      [14.74, 0.16, 0.48],
    ]) {
      const band = h > 0.1 ? k.stone : k.brass;
      band.slab(hub.west, hub.east, y, y + h, hub.south, hub.south + depth);
      band.slab(hub.west, hub.west + depth, y, y + h, hub.north, hub.south);
      if (y > 7) band.slab(hub.east - depth, hub.east, y, y + h, hub.north, hub.south);
    }

    // Bronze and walnut acoustic ribs frame the Steward. Narrow seams catch the low sun.
    const face = hub.west;
    for (let i = -54; i <= 54; i++) {
      const z = -3.4 + i * 0.116;
      if (Math.abs(z - hub.z) < 1.72) continue;
      const relief = 0.11 + 0.04 * Math.cos(i * 0.33);
      k.walnut.slab(face, face + relief, 0, 7.92, z - 0.04, z + 0.04);
      if (i % 5 === 0) k.brass.slab(face + relief, face + relief + 0.01, 0.15, 7.68, z - 0.011, z + 0.011);
    }
    for (const z of [-4.58, -0.92]) {
      k.slits('x', face + 0.163, z, 0.33, 7.92, 1, 0.022, 0.095);
      bounce.stamp(face + 0.177, 3.4, z, 0.81, 10, 0.18, Math.PI / 2);
    }
    for (const radius of [1.05, 1.11, 1.27]) {
      const material = radius === 1.11 ? k.light : k.brass;
      material.add(new TorusGeometry(radius, radius === 1.11 ? 0.005 : 0.017, 5, 80).rotateY(Math.PI / 2).translate(face + 0.2, 1.7, -3.32));
    }
    for (let i = 0; i < 72; i++) {
      const tick = new BoxGeometry(0.04, i % 6 ? 0.042 : 0.11, 0.012)
        .translate(0, 1.195, 0)
        .rotateX((Math.PI * i) / 36)
        .translate(face + 0.21, 1.7, -3.32);
      k.brass.add(tick);
    }
    bounce.stamp(face + 0.195, 1.6, -3.32, 5, 7.8, -0.75, Math.PI / 2);
    bounce.stamp(face + 0.3, 0.009, -2.4, 3.8, 9, -0.84);
    // Small reading bench under the wall instrument.
    k.frame.slab(face, face + 0.69, 0, 0.31, -4.53, 0.16);
    k.walnut.slab(face, face + 0.84, 0.31, 0.41, -4.6, 0.23);
    k.light.slab(face + 0.69, face + 0.697, 0.25, 0.261, -4.47, 0.1);
    for (let i = 0; i < 5; i++) {
      const pad = new RoundedBoxGeometry(0.6, 0.093, 0.89, 2, 0.037);
      k.felt.add(pad.translate(face + 0.49, 0.453, -4.04 + i * 0.93));
    }
    bounce.stamp(face + 0.82, 0.008, -2.2, 1.48, 6, 0.18);

    k.into(this.hall, building.finishes);
    far.into(this.loggia, building.finishes);
    building.group.add(this.entry, this.hall, this.loggia, this.dial);
    bounce.into(building.group);

    // A distant matte, seen only through the last opening at night. The physical reveal occludes it.
    const panorama = new Mesh(new PlaneGeometry(19.2, 10.8), this.vista);
    panorama.position.set(17.72, 3.12, -77.5);
    this.vista.visible = false;
    rig.level({ day: 0, dusk: 0, night: 1 }, (gain) => {
      this.night = gain;
      this.vista.opacity = gain;
    });
    new TextureLoader().load('/orbital/vista.webp', (texture) => {
      texture.colorSpace = SRGBColorSpace;
      this.vista.map = texture;
      this.vista.visible = true;
      this.vista.needsUpdate = true;
      invalidate();
    });
    building.group.add(panorama);
  }

  /** Batches that cannot be seen through the intervening walls also leave the shadow pass. */
  show(t: number): void {
    this.entry.visible = t < 1.86 || (t > 5.86 && t < 6.17);
    this.hall.visible = t < 5.2 || (t > 5.86 && t < 6.48);
    this.dial.visible = t > 1.33 && t < 2.12;
    this.loggia.visible = t > 8.66;
  }

  setMass(amount: number): void {
    this.bounce.set(amount);
    this.vista.opacity = amount * this.night;
  }
}
