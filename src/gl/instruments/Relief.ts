import { BoxGeometry, BufferAttribute, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Sphere, Vector3, type Material } from 'three';
import { clamp, lerp } from '../../math';
import type { LookRig } from '../look/LookRig';

/**
 * The trading floor's instrument: the market as land.
 *
 * A table of pins. Along it runs the day, morning at one end and now at the other;
 * the pins rise into a ridge as high as the price stood. Hours to come lie flat.
 * One wire is strung the length of it: the line you drew. Where the ridge
 * comes up through the wire, something needs you.
 *
 * It moves when it is told how far the day has come, and not otherwise.
 * Sample figures: the same ridge every time.
 */
export class Relief {
  readonly group = new Group();
  /** Where the ridge meets your line, in this group's own space. */
  readonly crossing = new Vector3();
  /** A point on the ridge earlier in the day, for an agent that only watches. */
  readonly watch = new Vector3();
  private readonly pins: InstancedMesh;
  private readonly materials: MeshBasicMaterial[] = [];
  private readonly crest: number[] = [];
  private readonly matrix = new Matrix4();
  private readonly shade = new Color();
  private readonly at: number;
  private shown = -1;
  private isCrossed = false;

  /** `size` across, `cells` pins a side, `high` the tallest a pin stands. */
  constructor(rig: LookRig, private readonly size: number, private readonly cells: number, private readonly high: number, post: Material) {
    const n = cells;
    // The day's price, hour by hour. It wanders, then climbs through the line late on.
    this.at = Math.round(n * 0.86);
    let top = 0;
    for (let i = 0; i < this.at; i++) {
      const t = i / (n - 1);
      const value = 0.36 + 0.2 * t + 0.08 * Math.sin(i * 0.82 + 0.4) + 0.05 * Math.sin(i * 2.3 + 1.1) - 0.07 * Math.exp(-(((t - 0.55) / 0.08) ** 2));
      this.crest.push(value);
      top = Math.max(top, value);
    }
    const line = top + 0.05;
    for (let i = this.at; i < n; i++) this.crest.push(line + 0.05 + 0.09 * ((i - this.at) / Math.max(n - this.at - 1, 1)));

    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    const lit = (levels: { day: number; dusk: number; night: number }): MeshBasicMaterial => {
      const material = new MeshBasicMaterial({ transparent: true });
      rig.level(levels, (v) => material.color.copy(tone).multiplyScalar(v));
      this.materials.push(material);
      return material;
    };

    // A pin: bright on its cap, fading down its sides, so a field of them reads as land.
    const pin = new BoxGeometry(1, 1, 1);
    pin.translate(0, 0.5, 0);
    const position = pin.getAttribute('position');
    const normal = pin.getAttribute('normal');
    const colours = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      // Preserve a luminous cap and a dark joint between neighbouring pins.
      const cap = normal.getY(i) > 0.5;
      const v = cap ? 1 : position.getY(i) > 0.5 ? 0.38 + 0.09 * normal.getX(i) : 0.012;
      colours.set([v, v, v], i * 3);
    }
    pin.setAttribute('color', new BufferAttribute(colours, 3));
    const pinMaterial = lit({ day: 1.15, dusk: 1.2, night: 1.2 });
    pinMaterial.vertexColors = true;
    this.pins = new InstancedMesh(pin, pinMaterial, n * n);
    // Bound all future heights, so the market does not draw while looking away from the pit.
    this.pins.boundingSphere = new Sphere(new Vector3(0, high * 0.5, 0), Math.hypot(size * 0.71, high));
    this.group.add(this.pins);

    // Your line, and the two posts that hold it.
    const y = high * line;
    const z = this.ridge(this.at) * size;
    const wire = new Mesh(new BoxGeometry(size * 1.04, size * 0.004, size * 0.004), lit({ day: 1.5, dusk: 1.6, night: 1.6 }));
    wire.position.set(0, y, z);
    this.group.add(wire);
    for (const side of [-1, 1]) {
      const holder = new Mesh(new BoxGeometry(size * 0.012, y + size * 0.012, size * 0.012), post);
      holder.position.set(side * size * 0.52, (y + size * 0.012) / 2, z);
      this.group.add(holder);
    }
    this.crossing.set((this.at / (n - 1) - 0.5) * size, y, z);
    const early = Math.round(n * 0.4);
    this.watch.set((early / (n - 1) - 0.5) * size, high * this.crest[early] + size * 0.03, this.ridge(early) * size);

    this.set(0);
  }

  /** True once the ridge has come up through your line. */
  get crossed(): boolean {
    return this.isCrossed;
  }

  /** How far the day has come: 0 mid-morning, 1 now. */
  set(progress: number): void {
    if (progress === this.shown) return;
    this.shown = progress;
    const n = this.cells;
    const pitch = this.size / n;
    const now = lerp(0.52, 1, clamp(progress)) * n;
    this.isCrossed = now > this.at + 0.6;
    let index = 0;
    for (let i = 0; i < n; i++) {
      const come = clamp(now - i);
      const centre = this.ridge(i);
      for (let j = 0; j < n; j++) {
        const across = j / (n - 1) - 0.5;
        const d = (across - centre) / 0.17;
        // Foothills either side, so the ridge stands on land and not on a bare table.
        const hills = 0.1 + 0.07 * Math.sin(i * 0.9 + j * 1.7) * Math.sin(j * 0.6 - i * 0.4);
        const value = this.crest[i] * Math.exp(-d * d) + hills * Math.exp(-((d / 2.6) ** 2));
        const height = this.high * lerp(0.03, Math.max(value, 0.03), come);
        this.matrix.makeScale(pitch * 0.72, height, pitch * 0.72);
        this.matrix.setPosition((i / (n - 1) - 0.5) * (this.size - pitch), 0, across * (this.size - pitch));
        this.pins.setMatrixAt(index, this.matrix);
        this.pins.setColorAt(index, this.shade.setScalar(0.045 + 1.4 * clamp(height / this.high)));
        index++;
      }
    }
    this.pins.instanceMatrix.needsUpdate = true;
    if (this.pins.instanceColor) this.pins.instanceColor.needsUpdate = true;
  }

  setOpacity(amount: number): void {
    for (const material of this.materials) material.opacity = amount;
    this.group.visible = amount > 0.004;
  }

  /** Where the ridge runs at an hour, across the table: it wanders a little. */
  private ridge(i: number): number {
    return 0.1 * Math.sin(i * 0.31 + 0.6);
  }
}
