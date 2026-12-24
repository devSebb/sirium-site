import {
  CanvasTexture,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  SRGBColorSpace,
  Sphere,
  Vector3,
} from 'three';
import { clamp, lerp } from '../../math';
import { SAMPLE_MARK, ui } from '../../tokens';
import type { LookRig } from '../look/LookRig';

/**
 * The shop's instrument: the day's sales as a sun.
 *
 * Twenty-four rays, one for each hour, round a disc that carries the count.
 * An hour that is done stands as long as its orders; the hour you are in is
 * the brightest and still growing; the hours to come are only marked.
 *
 * It fills when it is told how far the day has come. Sample figures.
 */
const HOURS = 24;
/** Orders in each hour of a sample day: a quiet night, a swell after noon. */
const ORDERS = [1, 1, 0, 0, 1, 2, 4, 6, 8, 9, 11, 13, 14, 15, 14, 12, 11, 10, 9, 8, 6, 4, 3, 2];
const BUSIEST = Math.max(...ORDERS);

export class SalesSun {
  /** Built upright, facing +z. */
  readonly group = new Group();
  /** How much of its light is on, 0 to 1: for the lamp that stands in for it. */
  glow = 0;
  private readonly rays: InstancedMesh;
  private readonly materials: MeshBasicMaterial[] = [];
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly axis = new Vector3(0, 0, 1);
  private readonly place = new Vector3();
  private readonly scale = new Vector3();
  private readonly shade = new Color();
  private shown = -1;
  private count = -1;

  constructor(rig: LookRig, private readonly radius: number) {
    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    const lit = (levels: { day: number; dusk: number; night: number }): MeshBasicMaterial => {
      const material = new MeshBasicMaterial({ transparent: true });
      rig.level(levels, (v) => material.color.copy(tone).multiplyScalar(v));
      this.materials.push(material);
      return material;
    };

    const rim = new Mesh(new RingGeometry(radius * 0.975, radius, 128), lit({ day: 1.3, dusk: 1.5, night: 1.5 }));
    const inner = new Mesh(new RingGeometry(radius * 0.4, radius * 0.412, 96), lit({ day: 0.9, dusk: 1.1, night: 1.1 }));
    this.group.add(rim, inner);

    // A fine scale on the rim, five marks per hour, behind the moving rays.
    const tickCount = HOURS * 5;
    const marks = new InstancedMesh(new PlaneGeometry(1, 1), lit({ day: 0.9, dusk: 1.2, night: 1.1 }), tickCount);
    for (let i = 0; i < tickCount; i++) {
      const angle = 2 * Math.PI * i / tickCount;
      const major = i % 5 === 0;
      const length = major ? 0.075 : 0.027;
      const r = radius * (0.965 - length * 0.5);
      this.turn.setFromAxisAngle(this.axis, angle);
      this.place.set(-Math.sin(angle) * r, Math.cos(angle) * r, -0.001);
      this.scale.set(radius * (major ? 0.012 : 0.006), radius * length, 1);
      marks.setMatrixAt(i, this.matrix.compose(this.place, this.turn, this.scale));
      marks.setColorAt(i, this.shade.setScalar(major ? 0.54 : 0.21));
    }
    this.group.add(marks);

    // A ray grows outward from the inner ring.
    const ray = new PlaneGeometry(1, 1);
    ray.translate(0, 0.5, 0);
    this.rays = new InstancedMesh(ray, lit({ day: 1.4, dusk: 1.55, night: 1.55 }), HOURS);
    this.rays.boundingSphere = new Sphere(new Vector3(), radius);
    this.group.add(this.rays);

    this.canvas.width = this.canvas.height = 512;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    const face = new MeshBasicMaterial({ map: this.texture, toneMapped: false, transparent: true });
    this.materials.push(face);
    const disc = new Mesh(new PlaneGeometry(radius * 0.74, radius * 0.74), face);
    disc.position.z = 0.002;
    this.group.add(disc);
    this.set(0);
  }

  /** How far the day has come: 0 the morning, 1 five in the afternoon. */
  set(progress: number): void {
    if (progress === this.shown) return;
    this.shown = progress;
    const now = lerp(8.2, 17.4, clamp(progress));
    const r0 = this.radius * 0.45;
    const reach = this.radius * 0.448;
    const width = ((Math.PI * 2 * r0) / HOURS) * 0.62;
    let orders = 0;
    let lit = 0;
    for (let hour = 0; hour < HOURS; hour++) {
      const done = clamp(now - hour);
      const full = 0.08 + 0.92 * (ORDERS[hour] / BUSIEST);
      orders += ORDERS[hour] * done;
      // Midnight at the top, and round with the clock.
      const angle = -(hour + 0.5) * ((Math.PI * 2) / HOURS);
      this.turn.setFromAxisAngle(this.axis, angle);
      this.place.set(-Math.sin(angle) * r0, Math.cos(angle) * r0, 0);
      const current = done > 0 && done < 1;
      this.scale.set(width, reach * (done > 0 ? full * (current ? Math.max(done, 0.12) : 1) : 0.06), 1);
      this.matrix.compose(this.place, this.turn, this.scale);
      this.rays.setMatrixAt(hour, this.matrix);
      const level = done <= 0 ? 0.2 : current ? 1 : 0.55;
      this.rays.setColorAt(hour, this.shade.setScalar(level));
      lit += done * full;
    }
    this.rays.instanceMatrix.needsUpdate = true;
    if (this.rays.instanceColor) this.rays.instanceColor.needsUpdate = true;
    this.glow = clamp(lit / 9);
    // 126 orders by five: the figure the Steward gives when you ask.
    const count = Math.round(orders);
    if (count !== this.count) {
      this.count = count;
      this.draw();
    }
  }

  setOpacity(amount: number): void {
    for (const material of this.materials) material.opacity = amount;
    this.group.visible = amount > 0.004;
  }

  /** Draws the count again: when it changes, and when the faces have loaded. */
  draw(): void {
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, 512, 512);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillStyle = ui.ivorySecondary;
    c.font = '45px "Share Tech Mono", monospace';
    c.fillText('ORDERS TODAY', 256, 150);
    c.fillStyle = ui.ivory;
    c.font = '190px "Share Tech Mono", monospace';
    c.fillText(String(Math.max(this.count, 0)), 256, 330);
    c.fillStyle = SAMPLE_MARK;
    c.font = '44px "Share Tech Mono", monospace';
    c.fillText('✱', 256, 410);
    this.texture.needsUpdate = true;
  }
}
