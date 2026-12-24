import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp } from '../../math';
import type { LookRig } from '../look/LookRig';
import { Batch } from './kit';
import { Bounce } from './Joinery';

/**
 * A room you ask for, drawn where it will stand.
 *
 * It is drawn the way a room is designed. First the plan, laid out on the floor
 * in light; then everything stands up from it; then the tops close. Five agents
 * share the work, each finishing one piece before starting the next. When the
 * drawing is whole, the room becomes solid and its own lights come on. How far
 * along it is comes from outside: here, from the scroll.
 */
export type Finish = 'concrete' | 'stone' | 'walnut' | 'felt' | 'frame' | 'brass' | 'light';
export type Box = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, finish: Finish];

interface Edge {
  from: Vector3;
  to: Vector3;
  /** When this edge starts and ends being drawn, 0 to 1. */
  start: number;
  end: number;
}

export const PENS = 5;
const THICKNESS = 0.018;
/** The plan, the uprights, the tops: when each part of the drawing ends. */
const PHASES = [0.34, 0.64, 1];
/** A piece thinner than this is drawn as its outline alone. */
const THIN = 0.06;

export class DrawnRoom {
  readonly group = new Group();
  private readonly edges: Edge[][] = [];
  private readonly lines: InstancedMesh;
  private readonly solids: Material[] = [];
  private readonly bounce: Bounce;
  private readonly solidGroup = new Group();
  private readonly matrix = new Matrix4();
  private readonly tips: (Vector3 | null)[] = [];
  private readonly count: number;
  private drawn = -1;
  private solid = 0;
  private mass = 1;
  private shown = 1;

  /** `wall` is the building's own concrete, so what is drawn here is made of the same stuff. */
  constructor(rig: LookRig, furniture: Box[], wall?: Texture, millwork?: (batches: Record<Finish, Batch>, bounce: Bounce) => void) {
    // Each piece goes to one pen, whole. A pen draws its pieces' plans, then their uprights, then their tops.
    const phases: [Vector3, Vector3][][][] = [];
    for (let pen = 0; pen < PENS; pen++) phases.push([[], [], []]);
    furniture.forEach(([x0, x1, y0, y1, z0, z1], index) => {
      const [plan, up, top] = phases[index % PENS];
      const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
      const loop = (y: number): [Vector3, Vector3][] => [
        [p(x0, y, z0), p(x1, y, z0)],
        [p(x1, y, z0), p(x1, y, z1)],
        [p(x1, y, z1), p(x0, y, z1)],
        [p(x0, y, z1), p(x0, y, z0)],
      ];
      plan.push(...loop(y0));
      if (y1 - y0 <= THIN) return;
      for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) up.push([p(x, y0, z), p(x, y1, z)]);
      top.push(...loop(y1));
    });

    let total = 0;
    for (const pen of phases) {
      const list: Edge[] = [];
      pen.forEach((part, phase) => {
        const from = phase === 0 ? 0 : PHASES[phase - 1];
        const span = PHASES[phase] - from;
        const length = part.reduce((sum, [a, b]) => sum + a.distanceTo(b), 0) || 1;
        let at = 0;
        for (const [a, b] of part) {
          const start = from + (at / length) * span;
          at += a.distanceTo(b);
          list.push({ from: a, to: b, start, end: from + (at / length) * span });
        }
      });
      this.edges.push(list);
      this.tips.push(null);
      total += list.length;
    }
    this.count = total;

    const lineMaterial = new MeshBasicMaterial({ transparent: true });
    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    rig.level({ day: 1.1, dusk: 1.3, night: 1.3 }, (v) => lineMaterial.color.copy(tone).multiplyScalar(v));
    this.lines = new InstancedMesh(new BoxGeometry(1, 1, 1), lineMaterial, total);
    this.lines.frustumCulled = false;
    this.group.add(this.lines);

    // The solid room: one mesh for each finish it uses.
    const lit = new MeshBasicMaterial({ toneMapped: false });
    const finishes: Record<Finish, Material> = {
      concrete: new MeshStandardMaterial({ roughness: 0.93, map: wall ?? null }),
      stone: new MeshStandardMaterial({ roughness: 0.82 }),
      walnut: new MeshStandardMaterial({ roughness: 0.5 }),
      felt: new MeshStandardMaterial({ roughness: 1 }),
      frame: new MeshStandardMaterial({ roughness: 0.9 }),
      brass: new MeshStandardMaterial({ roughness: 0.36, metalness: 1 }),
      light: lit,
    };
    const tint = (finish: Finish): Color => (finishes[finish] as MeshStandardMaterial).color;
    rig.bind(tint('concrete'), (r) => r.concreteWall);
    rig.bind(tint('stone'), (r) => r.stonePale);
    rig.bind(tint('walnut'), (r) => r.walnut);
    rig.bind(tint('felt'), (r) => r.felt);
    rig.bind(tint('frame'), (r) => r.frame);
    rig.bind(tint('brass'), (r) => r.inlayBrass);
    rig.bind(lit.color, (r) => r.cofferPanel);
    const batches = { concrete: new Batch(), stone: new Batch(), walnut: new Batch(), felt: new Batch(), frame: new Batch(), brass: new Batch(), light: new Batch() };
    const bounce = this.bounce = new Bounce(rig);
    for (const [x0, x1, y0, y1, z0, z1, finish] of furniture) {
      if (finish === 'felt' && y1 - y0 > 0.06) {
        batches.felt.add(new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 1, 0.048)
          .translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
      } else {
        batches[finish].slab(x0, x1, y0, y1, z0, z1);
      }
      if (y0 <= 0.03 && y1 > 0.15) {
        bounce.stamp((x0 + x1) / 2, 0.015, (z0 + z1) / 2, x1 - x0 + 1.8, z1 - z0 + 1.8, -0.72);
      }
    }
    // Small details only resolve once the model becomes solid. The five pens draw the structure.
    millwork?.(batches, bounce);
    bounce.into(this.solidGroup);
    for (const finish of Object.keys(finishes) as Finish[]) {
      if (batches[finish].empty) {
        finishes[finish].dispose();
        continue;
      }
      this.solids.push(finishes[finish]);
      this.solidGroup.add(batches[finish].mesh(finishes[finish], false));
    }
    this.group.add(this.solidGroup);
    this.set(0, 0);
  }

  /** How much of the solid room is there to see: for whatever belongs to it and is not drawn here. */
  get presence(): number {
    return this.solid * this.shown;
  }

  /** Where a pen is now, or null when it has nothing left to draw. */
  tip(pen: number): Vector3 | null {
    return this.shown > 0.5 ? this.tips[pen] : null;
  }

  /** 1 as built; 0 as the glasses show it. */
  setMass(amount: number): void {
    if (amount === this.mass) return;
    this.mass = amount;
    this.fade();
  }

  /** 1 when this is the room that was chosen; 0 when the other was. */
  setShown(amount: number): void {
    if (amount === this.shown) return;
    this.shown = amount;
    this.fade();
  }

  /** How much of the drawing is done, and how solid the room has become. */
  set(drawn: number, solid: number): void {
    if (drawn !== this.drawn) {
      this.drawn = drawn;
      let index = 0;
      this.edges.forEach((list, pen) => {
        let tip: Vector3 | null = null;
        for (const edge of list) {
          const f = clamp((drawn - edge.start) / (edge.end - edge.start));
          if (f <= 0) {
            this.matrix.makeScale(0, 0, 0);
          } else {
            const dx = (edge.to.x - edge.from.x) * f;
            const dy = (edge.to.y - edge.from.y) * f;
            const dz = (edge.to.z - edge.from.z) * f;
            this.matrix.makeScale(Math.abs(dx) + THICKNESS, Math.abs(dy) + THICKNESS, Math.abs(dz) + THICKNESS);
            this.matrix.setPosition(edge.from.x + dx / 2, edge.from.y + dy / 2, edge.from.z + dz / 2);
            if (f < 1) tip = (this.tips[pen] ?? new Vector3()).set(edge.from.x + dx, edge.from.y + dy, edge.from.z + dz);
          }
          this.lines.setMatrixAt(index++, this.matrix);
        }
        const drawing = drawn > 0 && drawn < 1;
        this.tips[pen] = drawing ? (tip ?? this.tips[pen] ?? list[0]?.from.clone() ?? null) : null;
      });
      this.lines.count = this.count;
      this.lines.instanceMatrix.needsUpdate = true;
    }
    this.solid = solid;
    this.fade();
  }

  private fade(): void {
    // Ink gives way to furniture as the boards come on.
    const lines = this.lines.material as MeshBasicMaterial;
    lines.opacity = (1 - this.solid) * this.shown;
    this.lines.visible = this.drawn > 0 && lines.opacity > 0.004;
    const amount = this.solid * this.mass * this.shown;
    this.solidGroup.visible = amount > 0.004;
    this.bounce.set(amount);
    const whole = amount > 0.999;
    for (const material of this.solids) {
      if (material.transparent === whole) {
        material.transparent = !whole;
        material.needsUpdate = true;
      }
      material.opacity = amount;
      material.depthWrite = amount > 0.5;
    }
  }
}
