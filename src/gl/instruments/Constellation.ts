import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CircleGeometry,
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
import { clamp, lerp, smoothstep } from '../../math';
import type { LookRig } from '../look/LookRig';

/**
 * The idea room's instrument: a wall you pin things to, that grows.
 *
 * Notes go up at the bottom. Where agents find that two belong together, a line
 * joins them and a larger note forms above; the wall climbs. The one at the top
 * is ripe: ready for a room of its own.
 *
 * By night the notes draw down to points and the lines stay: the same wall, read as stars.
 * It grows when it is told how far, and not otherwise. Sample ideas.
 */
interface Note {
  u: number;
  v: number;
  tier: number;
  name?: string;
}

const TIERS: [count: number, from: number, to: number][] = [
  [15, 0.03, 0.2],
  [9, 0.3, 0.44],
  [5, 0.53, 0.66],
  [3, 0.74, 0.83],
  [1, 0.95, 0.95],
];
const NAMES: Record<string, string> = { '1:1': 'Pricing by seat', '1:6': 'Roof garden', '2:1': 'First film', '2:3': 'Podcast', '3:1': 'Second city', '4:0': 'Launch' };

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Constellation {
  /** Built upright, facing +z, its bottom edge at y = 0 and its middle at x = 0. */
  readonly group = new Group();
  /** The ripe idea, and one still growing, in this group's own space: where agents gather. */
  readonly ripe = new Vector3();
  readonly growing = new Vector3();
  private readonly notes: Note[] = [];
  private readonly links: [from: number, to: number][] = [];
  private readonly cards: InstancedMesh;
  private readonly cores: InstancedMesh;
  private readonly halos: InstancedMesh;
  private readonly lines: InstancedMesh;
  private readonly ring: Mesh;
  private readonly labels: { mesh: Mesh; canvas: HTMLCanvasElement; texture: CanvasTexture; note: Note }[] = [];
  private readonly materials: MeshBasicMaterial[] = [];
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly none = new Quaternion();
  private readonly axis = new Vector3(0, 0, 1);
  private readonly place = new Vector3();
  private readonly scale = new Vector3();
  private growth = -1;
  private night = -1;
  private opacity = 1;

  constructor(rig: LookRig, private readonly width: number, private readonly height: number, named: boolean) {
    const next = seeded(29);
    const starts: number[] = [];
    TIERS.forEach(([count, from, to], tier) => {
      starts.push(this.notes.length);
      for (let i = 0; i < count; i++) {
        const spread = count === 1 ? 0.56 : 0.06 + (0.88 * (i + 0.5)) / count + (next() - 0.5) * (0.5 / count);
        this.notes.push({ u: spread, v: lerp(from, to, next()), tier, name: NAMES[`${tier}:${i}`] });
      }
    });
    // Each note above the bottom row grew from the two below that lie nearest it.
    this.notes.forEach((note, index) => {
      if (note.tier === 0) return;
      const below = this.notes
        .map((other, i) => ({ i, tier: other.tier, d: Math.abs(other.u - note.u) }))
        .filter((other) => other.tier === note.tier - 1)
        .sort((a, b) => a.d - b.d)
        .slice(0, note.tier === 1 ? 2 : 3);
      for (const other of below) this.links.push([other.i, index]);
    });

    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    const lit = (levels: { day: number; dusk: number; night: number }): MeshBasicMaterial => {
      const material = new MeshBasicMaterial({ transparent: true });
      rig.level(levels, (v) => material.color.copy(tone).multiplyScalar(v));
      this.materials.push(material);
      return material;
    };
    // Every idea is a pinpoint with a drawn orbit. A soft penumbra catches the wall behind.
    this.lines = new InstancedMesh(new BoxGeometry(1, 1, 1), lit({ day: 0.52, dusk: 0.56, night: 0.53 }), this.links.length);
    this.cards = new InstancedMesh(new RingGeometry(0.418, 0.5, 32), lit({ day: 1.3, dusk: 1.45, night: 1.7 }), this.notes.length);
    this.cores = new InstancedMesh(new CircleGeometry(0.186, 20), lit({ day: 1.7, dusk: 1.95, night: 2.3 }), this.notes.length);
    const penumbra = document.createElement('canvas');
    penumbra.width = penumbra.height = 96;
    const ctx = penumbra.getContext('2d')!;
    const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    gradient.addColorStop(0, 'rgba(255,255,255,0.53)');
    gradient.addColorStop(0.34, 'rgba(255,255,255,0.12)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 96, 96);
    const halo = lit({ day: 1.1, dusk: 1.2, night: 1.2 });
    halo.map = new CanvasTexture(penumbra);
    halo.depthWrite = false;
    this.halos = new InstancedMesh(new PlaneGeometry(1, 1), halo, this.notes.length);
    this.cores.position.z = this.cards.position.z = width * 0.002;
    const extent = new Sphere(new Vector3(0, height * 0.5, 0), Math.hypot(width, height) * 0.64);
    for (const part of [this.lines, this.cards, this.cores, this.halos]) part.boundingSphere = extent;
    const last = this.notes[this.notes.length - 1];
    this.ring = new Mesh(new RingGeometry(width * 0.052, width * 0.056, 64), lit({ day: 1.3, dusk: 1.45, night: 1.7 }));
    this.ring.position.set(this.x(last), this.y(last), width * 0.002);
    this.group.add(this.halos, this.lines, this.cards, this.cores, this.ring);
    this.ripe.set(this.x(last), this.y(last), width * 0.03);
    const mid = this.notes[starts[2] + 3];
    this.growing.set(this.x(mid), this.y(mid), width * 0.03);

    if (named) {
      for (const note of this.notes) {
        if (!note.name) continue;
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 64;
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
        rig.level({ day: 1, dusk: 1.1, night: 1.2 }, (v) => material.color.copy(tone).multiplyScalar(v));
        const mesh = new Mesh(new PlaneGeometry(width * 0.26, width * 0.0325), material);
        mesh.position.set(this.x(note), this.y(note) + this.size(note) * 0.5 + width * 0.022, width * 0.002);
        this.group.add(mesh);
        this.labels.push({ mesh, canvas, texture, note });
      }
      this.draw();
    }
    this.set(0, 0);
  }

  /** `growth` is how far the wall has climbed, 0 to 1; `night` draws the notes down to stars. */
  set(growth: number, night: number): void {
    if (growth === this.growth && night === this.night) return;
    this.growth = growth;
    this.night = night;
    const star = this.width * 0.009;
    this.notes.forEach((note, i) => {
      const there = this.there(note);
      const size = lerp(this.size(note), star * (1 + note.tier * 0.35), night) * there;
      this.place.set(this.x(note), this.y(note), 0);
      const disk = size * (1 + 1.48 * night);
      this.cards.setMatrixAt(i, this.matrix.compose(this.place, this.none, this.scale.set(size, size, 1)));
      this.cores.setMatrixAt(i, this.matrix.compose(this.place, this.none, this.scale.set(disk, disk, 1)));
      this.halos.setMatrixAt(i, this.matrix.compose(this.place, this.none, this.scale.set(disk * 3, disk * 3, 1)));
    });
    const thick = this.width * 0.0017;
    this.links.forEach(([from, to], i) => {
      const a = this.notes[from];
      const b = this.notes[to];
      // A line is drawn from the lower note, once it is there, up to where the higher one will form.
      const drawn = clamp((growth - this.when(a) - 0.03) / Math.max(this.when(b) - this.when(a) - 0.03, 0.01));
      const dx = (this.x(b) - this.x(a)) * drawn;
      const dy = (this.y(b) - this.y(a)) * drawn;
      const span = Math.hypot(dx, dy);
      const r0 = lerp(this.size(a), star * (1 + a.tier * 0.35), night) * this.there(a) * 0.5;
      const r1 = lerp(this.size(b), star * (1 + b.tier * 0.35), night) * this.there(b) * 0.5;
      const length = Math.max(0, span - r0 - r1);
      this.turn.setFromAxisAngle(this.axis, Math.atan2(dy, dx));
      const centre = span ? (r0 + length / 2) / span : 0.5;
      this.place.set(this.x(a) + dx * centre, this.y(a) + dy * centre, 0);
      this.scale.set(length, length > 0 ? thick : 0, length > 0 ? thick : 0);
      this.matrix.compose(this.place, this.turn, this.scale);
      this.lines.setMatrixAt(i, this.matrix);
    });
    this.cards.instanceMatrix.needsUpdate = this.cores.instanceMatrix.needsUpdate = this.halos.instanceMatrix.needsUpdate = true;
    this.lines.instanceMatrix.needsUpdate = true;
    this.ring.scale.setScalar(smoothstep(0.94, 1, growth));
    this.fade();
  }

  setOpacity(amount: number): void {
    this.opacity = amount;
    for (const material of this.materials) material.opacity = amount;
    this.fade();
  }

  /** Draws the names again, for when the faces have loaded. */
  draw(): void {
    for (const label of this.labels) {
      const c = label.canvas.getContext('2d')!;
      c.clearRect(0, 0, 512, 64);
      c.fillStyle = '#ffffff';
      c.font = '52px "Share Tech Mono", monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label.note.name!, 256, 34);
      label.texture.needsUpdate = true;
    }
  }

  private fade(): void {
    this.group.visible = this.opacity > 0.004 && this.growth > 0;
    for (const label of this.labels) {
      const amount = this.there(label.note) * (1 - 0.75 * this.night) * this.opacity;
      (label.mesh.material as MeshBasicMaterial).opacity = amount;
      label.mesh.visible = amount > 0.004;
    }
  }

  private x(note: Note): number {
    return (note.u - 0.5) * this.width;
  }

  private y(note: Note): number {
    return note.v * this.height;
  }

  /** A note is larger the further it has grown. */
  private size(note: Note): number {
    return this.width * (0.034 + note.tier * 0.012);
  }

  /** When a note goes up: the bottom of the wall first. */
  private when(note: Note): number {
    return 0.02 + note.v * 0.9;
  }

  private there(note: Note): number {
    return smoothstep(this.when(note), this.when(note) + 0.05, this.growth);
  }
}
