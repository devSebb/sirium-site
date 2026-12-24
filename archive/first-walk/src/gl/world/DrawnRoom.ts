import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import { clamp } from '../../math';
import type { LookRig } from '../look/LookRig';
import { PLAN } from './Building';

/**
 * The room you ask for, drawn in the empty bay.
 *
 * Five agents draw its edges in light, each from its own corner; when the
 * drawing is whole, the room becomes solid. How far along it is comes from
 * outside: here, from the scroll.
 */
type Finish = 'walnut' | 'felt' | 'frame' | 'concrete';
type Box = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, finish: Finish];

const { bay, hall } = PLAN;
const W = bay.west;
const S = bay.south;
/** The middle of the bay, along the hall. */
const C = (bay.north + bay.south) / 2;

/** A room to launch something from: a long table, a bench, a board, shelves, a rug. */
const FURNITURE: Box[] = [
  // The table and its two legs.
  [W + 2.0, W + 4.4, 0.7, 0.76, C - 0.55, C + 0.55, 'walnut'],
  [W + 2.15, W + 2.23, 0, 0.7, C - 0.4, C + 0.4, 'walnut'],
  [W + 4.17, W + 4.25, 0, 0.7, C - 0.4, C + 0.4, 'walnut'],
  // A bench along the back, with its cushion.
  [W + 0.12, W + 0.72, 0, 0.36, C - 1.7, C + 1.7, 'concrete'],
  [W + 0.12, W + 0.72, 0.36, 0.46, C - 1.7, C + 1.7, 'felt'],
  // The frame of a board on the back wall.
  [W + 0.01, W + 0.06, 1.3, 3.0, C - 1.5, C + 1.5, 'frame'],
  // Shelves on the south wall.
  [W + 1.4, W + 4.0, 0, 2.3, S + 0.02, S + 0.38, 'walnut'],
  [W + 1.4, W + 4.0, 0.74, 0.78, S + 0.38, S + 0.4, 'frame'],
  [W + 1.4, W + 4.0, 1.5, 1.54, S + 0.38, S + 0.4, 'frame'],
  // A rug.
  [W + 1.3, hall.west - 0.9, 0.002, 0.012, C - 1.5, C + 1.5, 'felt'],
];

interface Edge {
  from: Vector3;
  to: Vector3;
  /** When this edge starts and ends being drawn, 0 to 1. */
  start: number;
  end: number;
}

const PENS = 5;
const THICKNESS = 0.022;

export class DrawnRoom {
  readonly group = new Group();
  private readonly edges: Edge[][] = [];
  private readonly lines: InstancedMesh;
  private readonly solids: MeshStandardMaterial[] = [];
  private readonly solidGroup = new Group();
  private readonly matrix = new Matrix4();
  private readonly tips: (Vector3 | null)[] = [];
  private drawn = -1;
  private solid = -1;
  private mass = 1;

  constructor(rig: LookRig) {
    // Every edge of every piece, shared out between five pens.
    const all: [Vector3, Vector3][] = [];
    for (const [x0, x1, y0, y1, z0, z1] of FURNITURE) {
      const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
      for (const y of [y0, y1]) {
        all.push([p(x0, y, z0), p(x1, y, z0)], [p(x1, y, z0), p(x1, y, z1)], [p(x1, y, z1), p(x0, y, z1)], [p(x0, y, z1), p(x0, y, z0)]);
      }
      if (y1 - y0 > 0.05) {
        for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) all.push([p(x, y0, z), p(x, y1, z)]);
      }
    }
    for (let pen = 0; pen < PENS; pen++) this.edges.push([]);
    all.forEach(([from, to], i) => this.edges[i % PENS].push({ from, to, start: 0, end: 0 }));
    for (const list of this.edges) {
      const total = list.reduce((sum, e) => sum + e.from.distanceTo(e.to), 0);
      let at = 0;
      for (const edge of list) {
        edge.start = at / total;
        at += edge.from.distanceTo(edge.to);
        edge.end = at / total;
      }
      this.tips.push(null);
    }

    const lineMaterial = new MeshBasicMaterial();
    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    rig.level({ day: 1.1, dusk: 1.3, night: 1.3 }, (v) => lineMaterial.color.copy(tone).multiplyScalar(v));
    this.lines = new InstancedMesh(new BoxGeometry(1, 1, 1), lineMaterial, all.length);
    this.lines.frustumCulled = false;
    this.group.add(this.lines);

    // The solid room.
    const finishes: Record<Finish, MeshStandardMaterial> = {
      walnut: new MeshStandardMaterial({ roughness: 0.5 }),
      felt: new MeshStandardMaterial({ roughness: 1 }),
      frame: new MeshStandardMaterial({ roughness: 0.9 }),
      concrete: new MeshStandardMaterial({ roughness: 0.93 }),
    };
    rig.bind(finishes.walnut.color, (r) => r.walnut);
    rig.bind(finishes.felt.color, (r) => r.felt);
    rig.bind(finishes.frame.color, (r) => r.frame);
    rig.bind(finishes.concrete.color, (r) => r.concreteWall);
    this.solids.push(...Object.values(finishes));
    for (const [x0, x1, y0, y1, z0, z1, finish] of FURNITURE) {
      const mesh = new Mesh(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0), finishes[finish]);
      mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      mesh.castShadow = mesh.receiveShadow = true;
      this.solidGroup.add(mesh);
    }
    this.group.add(this.solidGroup);
    this.set(0, 0);
  }

  /** Where the room's own board hangs, facing +x. */
  get boardCentre(): Vector3 {
    return new Vector3(W + 0.075, 2.15, C);
  }

  /** Where a pen is now, or null when it has nothing left to draw. */
  tip(pen: number): Vector3 | null {
    return this.tips[pen];
  }

  /** 1 as built; 0 as the glasses show it. */
  setMass(amount: number): void {
    this.mass = amount;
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
          const dx = (edge.to.x - edge.from.x) * f;
          const dy = (edge.to.y - edge.from.y) * f;
          const dz = (edge.to.z - edge.from.z) * f;
          this.matrix.makeScale(Math.abs(dx) + THICKNESS, Math.abs(dy) + THICKNESS, Math.abs(dz) + THICKNESS);
          this.matrix.setPosition(edge.from.x + dx / 2, edge.from.y + dy / 2, edge.from.z + dz / 2);
          if (f <= 0) this.matrix.makeScale(0, 0, 0);
          this.lines.setMatrixAt(index++, this.matrix);
          if (f > 0 && f < 1) tip = new Vector3(edge.from.x + dx, edge.from.y + dy, edge.from.z + dz);
        }
        if (!tip && drawn > 0 && drawn < 1) tip = list[0].from;
        this.tips[pen] = drawn > 0 && drawn < 1 ? tip : null;
      });
      this.lines.instanceMatrix.needsUpdate = true;
      this.lines.visible = drawn > 0;
    }
    if (solid !== this.solid) {
      this.solid = solid;
      // Once the room is real the drawing rests: a trace of it stays on the edges.
      const lines = this.lines.material as MeshBasicMaterial;
      lines.transparent = solid > 0;
      lines.opacity = 1 - 0.6 * solid;
      this.fade();
    }
  }

  private fade(): void {
    const amount = this.solid * this.mass;
    this.solidGroup.visible = amount > 0.004;
    for (const material of this.solids) {
      const whole = amount > 0.999;
      if (material.transparent === whole) {
        material.transparent = !whole;
        material.needsUpdate = true;
      }
      material.opacity = amount;
      material.depthWrite = amount > 0.5;
    }
  }
}
