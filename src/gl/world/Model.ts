import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  MeshBasicMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { SAMPLE_MARK, stateColour, ui } from '../../tokens';
import type { LookRig } from '../look/LookRig';
import type { BoardState } from './Boards';
import type { Building } from './Building';
import { archWall, Batch, eyedSlab, Kit } from './kit';
import { Bounce, dial, reeded } from './Joinery';
import { HALL, PLAN } from './Plan';

/**
 * The hub's instrument: your whole headquarters on one table, under the eye in the roof.
 *
 * Each room is a block of light, placed as the room itself is placed, so the table
 * points the way. Above each stands its state: a mark, the room's name, and the word.
 *
 * Sample states. The last room has nothing bound to it yet, and says so.
 */
const STATE_WORD: Record<BoardState, string> = {
  working: 'Working',
  waiting: 'Waiting on you',
  stale: 'Stale',
  disconnected: 'Disconnected',
  unbound: 'Unbound',
};

export type RoomName = 'hub' | 'trading' | 'shop' | 'ideas' | 'engineering' | 'studio' | 'memory' | 'clients' | 'yours';

interface Room {
  name: RoomName;
  title?: string;
  state?: BoardState;
  /** Its footprint in the building, and how high it stands. */
  box: [x0: number, x1: number, z0: number, z1: number, height: number];
  /** How high over its block the label stands, on the table. */
  lift?: number;
  /** Horizontal offset, in metres, to keep markers off the Steward and the edge of the table. */
  labelOffset?: number;
}

const { hub, trading: tf, shop, idea, doors } = PLAN;
const lastBay = doors.rooms.length - 1;
const bay = (i: number): [number, number, number, number, number] => [doors.face, doors.back, doors.rooms[i] + doors.inside, doors.rooms[i] - doors.inside, doors.height];

const ROOMS: Room[] = [
  { name: 'hub', box: [hub.west, hub.east, hub.north, hub.south, hub.height] },
  { name: 'trading', title: 'Trading', state: 'working', box: [tf.x - tf.half, tf.x + tf.half, tf.z + tf.half, tf.z - tf.half, tf.height], lift: 0.48, labelOffset: 0.38 },
  { name: 'shop', title: 'Shop', state: 'working', box: [shop.west, shop.east, shop.north, shop.south, shop.height], lift: 0.28 },
  { name: 'ideas', title: 'Ideas', state: 'working', box: [idea.x - idea.half, idea.x + idea.half, idea.z + idea.half, idea.z - idea.half, idea.height], lift: 0.32 },
  { name: 'engineering', title: 'Engineering', state: 'waiting', box: bay(0), lift: 0.8 },
  { name: 'studio', box: bay(1) },
  { name: 'memory', title: 'Memory', state: 'stale', box: bay(2), lift: 0.55 },
  { name: 'clients', title: 'Clients', state: 'disconnected', box: bay(3), lift: 0.31 },
  // Yours: the way through, and the empty hall behind the row.
  { name: 'yours', state: 'unbound', box: bay(lastBay) },
  { name: 'yours', title: 'Yours', state: 'unbound', box: [HALL.west, HALL.east, HALL.north, HALL.south, HALL.height], lift: 0.08, labelOffset: -0.17 },
];

/** One metre of building is this much of the table. */
const SCALE = 1 / 42;
/** The point of the building that sits at the middle of the table. */
const ORIGIN = { x: 12.1, z: -29 };
export const TABLE = { halfX: 1.05, halfZ: 1.25, top: 0.9 };

export class Model {
  readonly group = new Group();
  /** A place just over each room's block, in the world: where an agent keeps it. */
  readonly posts = new Map<RoomName, Vector3>();
  private readonly labels = new Map<RoomName, { canvas: HTMLCanvasElement; texture: CanvasTexture; title: string; state: BoardState }>();
  private readonly lights: (MeshBasicMaterial | LineBasicMaterial | SpriteMaterial)[] = [];
  private readonly bounce: Bounce;
  private readonly levels = new Map<object, number>();

  constructor(rig: LookRig, building: Building) {
    const table = new Kit();
    const bounce = this.bounce = new Bounce(rig);
    const cx = hub.x;
    const cz = hub.z;
    const top = TABLE.top;

    // A fluted stone drum supports a walnut writing edge and the recessed chart.
    const { halfX: u, halfZ: v } = TABLE;
    table.frame.drum(cx, cz, 0, 0.07, 0.88, 64);
    table.stone.drum(cx, cz, 0.07, 0.14, 0.86, 64, 0.81);
    table.brass.drum(cx, cz, 0.14, 0.17, 0.8, 64);
    table.stone.add(reeded(cx, cz, 0.17, 0.66, 0.79, 0.71, 48));
    table.brass.drum(cx, cz, 0.66, 0.68, 0.72, 64);
    table.stone.drum(cx, cz, 0.68, 0.77, 0.72, 64, 0.93);
    table.frame.slab(cx - u + 0.05, cx + u - 0.05, 0.76, 0.79, cz - v + 0.05, cz + v - 0.05);
    table.light.slab(cx - u + 0.045, cx + u - 0.045, 0.79, 0.797, cz - v + 0.045, cz + v - 0.045);
    table.walnut.slab(cx - u, cx + u, 0.797, 0.875, cz - v, cz + v);
    table.brass.slab(cx - u, cx + u, 0.875, 0.891, cz - v, cz + v);
    table.frame.slab(cx - u + 0.014, cx + u - 0.014, 0.891, top, cz - v + 0.014, cz + v - 0.014);
    table.brass.ring(cx, cz, 1, 0.993, top, top + 0.002);
    table.brass.add(dial(cx, top + 0.002, cz, 0.93, 0.003));
    for (const side of [-1, 1]) {
      for (let i = -20; i <= 20; i++) {
        const x = cx + i * 0.048;
        const length = i % 5 === 0 ? 0.07 : 0.025;
        table.brass.slab(x - 0.002, x + 0.002, top, top + 0.003, cz + 1.03 * side, cz + (1.03 + length) * side);
      }
    }
    bounce.stamp(cx, 0.007, cz, 3.9, 4.1, -0.82);
    // A fine grid and routes between the miniatures are cut into the dark surface.
    for (let i = -9; i <= 9; i++) {
      const offset = i * 0.1;
      table.brass.slab(cx - 0.99, cx + 0.99, top, top + 0.001, cz + offset - 0.0007, cz + offset + 0.0007);
      table.brass.slab(cx + offset - 0.0007, cx + offset + 0.0007, top, top + 0.001, cz - 0.99, cz + 0.99);
    }
    for (const [x0, x1, z] of [[-0.76, -0.28, 0.54], [-0.3, 0.46, -0.12], [0.16, 0.72, -0.69]]) {
      table.light.slab(cx + x0, cx + x1, top + 0.002, top + 0.004, cz + z - 0.004, cz + z + 0.004);
    }
    table.light.slab(cx + 0.16, cx + 0.168, top + 0.002, top + 0.004, cz - 0.69, cz - 0.11);

    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    const fill = new MeshBasicMaterial({ transparent: true, depthWrite: false });
    rig.level({ day: 1.1, dusk: 1.2, night: 1.2 }, (v) => fill.color.copy(tone).multiplyScalar(v));
    const edge = new LineBasicMaterial({ transparent: true });
    rig.level({ day: 1.3, dusk: 1.5, night: 1.5 }, (v) => edge.color.copy(tone).multiplyScalar(v));
    this.own(fill, 0.115);
    this.own(edge, 0.65);

    // Batch the glass and every edge together, including the leaders to the labels.
    const glass = new Batch();
    const leaders: number[] = [];
    for (const room of ROOMS) {
      const [x0, x1, z0, z1, height] = room.box;
      const w = Math.abs(x1 - x0) * SCALE;
      const d = Math.abs(z1 - z0) * SCALE;
      const h = height * SCALE;
      const x = cx + ((x0 + x1) / 2 - ORIGIN.x) * SCALE;
      const z = cz + ((z0 + z1) / 2 - ORIGIN.z) * SCALE;
      const block = new BoxGeometry(w, h, d);
      block.translate(x, top + h / 2 + 0.003, z);
      // Where a room exists, the luminous envelope encloses a small architectural model.
      if (room.state !== 'unbound') {
        glass.add(block);
        const a = x - w / 2 + 0.005;
        const b = x + w / 2 - 0.005;
        const back = z - d / 2 + 0.005;
        const face = z + d / 2 - 0.005;
        const roof = top + h;
        const base = top + 0.01;
        const door = Math.min(0.045, w * 0.18, h * 0.22);
        table.walnut.slab(a, b, top + 0.004, base, back, face);
        table.stone.add(archWall('x', a, b, base, roof - 0.016, face, -0.012,
          [{ at: x, half: door, spring: base + door * 1.45, sill: base + 0.001 }]));
        table.frame.slab(a, b, base, roof - 0.016, back, face - 0.02);
        for (const side of [a, b]) {
          const count = Math.max(2, Math.round(d / 0.056));
          for (let i = 0; i < count; i++) {
            const rib = back + i * (face - back) / count;
            table.stone.slab(side - 0.004, side + 0.004, base, roof - 0.016, rib, rib + 0.012);
          }
        }
        table.light.slab(a, b, roof - 0.016, roof - 0.012, back, face);
        if (room.name === 'hub') {
          table.stone.add(eyedSlab(a, b, back, face, roof - 0.012, 0.012, x, z, 0.075));
          table.brass.add(dial(x, roof + 0.002, z, 0.086, 0.012, 40));
        } else {
          table.stone.slab(a, b, roof - 0.012, roof, back, face);
        }
      }
      const outline = new EdgesGeometry(block);
      leaders.push(...outline.getAttribute('position').array);
      outline.dispose();
      if (room.state === 'unbound') block.dispose();
      this.posts.set(room.name, new Vector3(x, top + h + 0.1, z));

      if (!room.title || !room.state) continue;
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 112;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      const material = new SpriteMaterial({ map: texture, transparent: true, toneMapped: false, depthWrite: false });
      this.own(material, 1);
      const sprite = new Sprite(material);
      const y = top + h + (room.lift ?? 0.1) + 0.06;
      sprite.center.set(0, 0.5);
      const labelX = x + (room.labelOffset ?? 0);
      sprite.position.set(labelX, y, z);
      sprite.scale.set(0.54, 0.108, 1);
      sprite.renderOrder = 5;
      this.group.add(sprite);
      leaders.push(x, top + h, z, labelX, y, z);
      this.labels.set(room.name, { canvas, texture, title: room.title, state: room.state });
    }
    this.group.add(glass.mesh(fill, false));
    table.into(this.group, building.finishes);
    bounce.into(this.group);
    const lines = new BufferGeometry();
    lines.setAttribute('position', new Float32BufferAttribute(leaders, 3));
    this.group.add(new LineSegments(lines, edge));

    building.lamp(cx, top + 1.3, cz, 'inlayLight', { day: 0.4, dusk: 2.4, night: 3 }, 7);
    this.draw();
  }

  /** A room's state changes: its mark and its word change together. */
  setState(name: RoomName, state: BoardState): void {
    const label = this.labels.get(name);
    if (!label || label.state === state) return;
    label.state = state;
    this.letter(label);
  }

  /** In the glasses the table's light stays, drawn low. */
  setMass(mass: number): void {
    this.bounce.set(mass);
    const amount = 0.22 + 0.78 * mass;
    for (const material of this.lights) material.opacity = (this.levels.get(material) ?? 1) * amount;
  }

  /** Draws every label again, for when the faces have loaded. */
  draw(): void {
    for (const label of this.labels.values()) this.letter(label);
  }

  private own(material: MeshBasicMaterial | LineBasicMaterial | SpriteMaterial, level: number): void {
    material.opacity = level;
    this.lights.push(material);
    this.levels.set(material, level);
  }

  private letter(label: { canvas: HTMLCanvasElement; texture: CanvasTexture; title: string; state: BoardState }): void {
    const c = label.canvas.getContext('2d')!;
    const { width, height } = label.canvas;
    c.clearRect(0, 0, width, height);
    c.textBaseline = 'middle';
    c.font = '36px Michroma, sans-serif';
    const named = 64 + c.measureText(label.title.toUpperCase()).width;
    c.font = '42px "Share Tech Mono", monospace';
    const w = Math.max(named + 62, c.measureText(STATE_WORD[label.state]).width + 90);
    c.fillStyle = ui.graphite;
    c.globalAlpha = 0.92;
    c.fillRect(0, 0, w, height);
    c.globalAlpha = 1;
    c.fillStyle = stateColour[label.state];
    // Waiting is a square: a shape as well as a colour.
    if (label.state === 'waiting') c.fillRect(18, 16, 30, 30);
    else {
      c.beginPath();
      c.arc(33, 31, 15, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = ui.ivory;
    c.font = '36px Michroma, sans-serif';
    c.fillText(label.title.toUpperCase(), 64, 32);
    c.fillStyle = SAMPLE_MARK;
    c.font = '32px "Share Tech Mono", monospace';
    c.fillText('✱', named + 14, 27);
    c.fillStyle = ui.ivorySecondary;
    c.font = '42px "Share Tech Mono", monospace';
    c.fillText(STATE_WORD[label.state], 64, 80);
    label.texture.needsUpdate = true;
  }
}
