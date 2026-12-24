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
  Mesh,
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
import { Batch } from './kit';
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
}

const { hub, trading: tf, shop, idea, doors } = PLAN;
const lastBay = doors.rooms.length - 1;
const bay = (i: number): [number, number, number, number, number] => [doors.face, doors.back, doors.rooms[i] + doors.inside, doors.rooms[i] - doors.inside, doors.height];

const ROOMS: Room[] = [
  { name: 'hub', box: [hub.west, hub.east, hub.north, hub.south, hub.height] },
  { name: 'trading', title: 'Trading', state: 'working', box: [tf.x - tf.half, tf.x + tf.half, tf.z + tf.half, tf.z - tf.half, tf.height], lift: 0.2 },
  { name: 'shop', title: 'Shop', state: 'working', box: [shop.west, shop.east, shop.north, shop.south, shop.height], lift: 0.14 },
  { name: 'ideas', title: 'Ideas', state: 'working', box: [idea.x - idea.half, idea.x + idea.half, idea.z + idea.half, idea.z - idea.half, idea.height], lift: 0.1 },
  { name: 'engineering', title: 'Engineering', state: 'waiting', box: bay(0), lift: 0.56 },
  { name: 'studio', box: bay(1) },
  { name: 'memory', title: 'Memory', state: 'stale', box: bay(2), lift: 0.4 },
  { name: 'clients', title: 'Clients', state: 'disconnected', box: bay(3), lift: 0.24 },
  // Yours: the way through, and the empty hall behind the row.
  { name: 'yours', state: 'unbound', box: bay(lastBay) },
  { name: 'yours', title: 'Yours', state: 'unbound', box: [HALL.west, HALL.east, HALL.north, HALL.south, HALL.height], lift: 0.08 },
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
  private readonly labels = new Map<RoomName, { sprite: Sprite; canvas: HTMLCanvasElement; texture: CanvasTexture; title: string; state: BoardState }>();
  private readonly lights: (MeshBasicMaterial | LineBasicMaterial | SpriteMaterial)[] = [];
  private readonly levels = new Map<object, number>();

  constructor(rig: LookRig, building: Building) {
    const { stone, frame, brass } = building.finishes;
    const cx = hub.x;
    const cz = hub.z;
    const top = TABLE.top;

    // The table: a stone block, a dark bed, a brass edge.
    const table = { stone: new Batch(), frame: new Batch(), brass: new Batch() };
    table.stone.slab(cx - TABLE.halfX, cx + TABLE.halfX, 0, top - 0.04, cz - TABLE.halfZ, cz + TABLE.halfZ);
    table.frame.slab(cx - TABLE.halfX + 0.03, cx + TABLE.halfX - 0.03, top - 0.04, top, cz - TABLE.halfZ + 0.03, cz + TABLE.halfZ - 0.03);
    table.brass.ring(cx, cz, 1, 0.985, top, top + 0.004);
    this.group.add(table.stone.mesh(stone), table.frame.mesh(frame), table.brass.mesh(brass, false));

    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    const fill = new MeshBasicMaterial({ transparent: true, depthWrite: false });
    rig.level({ day: 1.1, dusk: 1.2, night: 1.2 }, (v) => fill.color.copy(tone).multiplyScalar(v));
    const edge = new LineBasicMaterial({ transparent: true });
    rig.level({ day: 1.3, dusk: 1.5, night: 1.5 }, (v) => edge.color.copy(tone).multiplyScalar(v));
    this.own(fill, 0.26);
    this.own(edge, 1);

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
      // A room with nothing bound yet is only its outline.
      if (room.state !== 'unbound') this.group.add(new Mesh(block, fill));
      this.group.add(new LineSegments(new EdgesGeometry(block), edge));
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
      sprite.position.set(x, y, z);
      sprite.scale.set(0.5, 0.0875, 1);
      sprite.renderOrder = 5;
      this.group.add(sprite);
      leaders.push(x, top + h, z, x, y, z);
      this.labels.set(room.name, { sprite, canvas, texture, title: room.title, state: room.state });
    }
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
    c.fillStyle = stateColour[label.state];
    // Waiting is a square: a shape as well as a colour.
    if (label.state === 'waiting') c.fillRect(6, 12, 30, 30);
    else {
      c.beginPath();
      c.arc(21, 27, 15, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = ui.ivory;
    c.font = '36px Michroma, sans-serif';
    c.fillText(label.title.toUpperCase(), 52, 29);
    const named = 52 + c.measureText(label.title.toUpperCase()).width;
    c.fillStyle = SAMPLE_MARK;
    c.font = '32px "Share Tech Mono", monospace';
    c.fillText('✱', named + 14, 27);
    c.fillStyle = ui.ivorySecondary;
    c.font = '38px "Share Tech Mono", monospace';
    c.fillText(STATE_WORD[label.state], 52, 84);
    label.texture.needsUpdate = true;
  }
}
