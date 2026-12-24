import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  type Texture,
} from 'three';
import { clamp } from '../../math';
import type { LookRig } from '../look/LookRig';
import { Batch, PLAN, type Building } from './Building';
import { Display, IDEA, SHOP, TRADING, type RoomBoards } from './Displays';
import type { TradingRoom } from './TradingRoom';

/**
 * The rooms behind the arcade: three that many people will want first.
 * A trading room, a shop, a room for ideas. Each has one large board on its
 * back wall, one on each side, and the few things you would work at there.
 *
 * The fourth bay is empty. That one is yours to ask for.
 */
const { arcade, bay, hall, wall } = PLAN;
/** The inner face of the back wall, and of the arcade. */
const BACK = bay.west;
const FRONT = hall.west - wall;

export interface RoomPlace {
  name: string;
  /** The middle of its main board. */
  focus: Vector3;
  /** Where the Steward stands in it: to one side, clear of the main board. */
  stand: [number, number, number];
  /** Where agents sent into it work. */
  posts: Vector3[];
  /** Where an agent raised for it settles. */
  raised: Vector3;
}

const ROOMS: [name: string, boards: RoomBoards][] = [
  ['Trading', TRADING],
  ['Shop', SHOP],
  ['Ideas', IDEA],
];

/** A round piece, standing on the floor or on a table. */
function drum(x: number, z: number, y0: number, y1: number, radius: number): CylinderGeometry {
  const geometry = new CylinderGeometry(radius, radius, y1 - y0, 56);
  geometry.translate(x, (y0 + y1) / 2, z);
  return geometry;
}

export class Rooms {
  readonly group = new Group();
  readonly places: RoomPlace[];
  private readonly displays: Display[] = [];
  private readonly signs: { material: MeshBasicMaterial; canvas: HTMLCanvasElement; texture: CanvasTexture; name: string }[] = [];
  private readonly residents: Sprite[] = [];
  private readonly lamp = new PointLight(0xffffff, 1, 9, 1.5);
  private lampLevel = 1;
  private mass = -1;

  /** `trading`, when given, is the trading room built to the finished standard; the sketch of it is then left out. */
  constructor(rig: LookRig, building: Building, glow: Texture, private readonly trading: TradingRoom | null = null) {
    const { concrete, stone, frame, brass, walnut, felt, light } = building.finishes;
    const batches = {
      concrete: new Batch(),
      stone: new Batch(),
      frame: new Batch(),
      brass: new Batch(),
      walnut: new Batch(),
      felt: new Batch(),
      light: new Batch(),
    };
    const b = batches;

    this.places = ROOMS.map(([name, boards], index) => {
      const c = arcade.rooms[index];
      const north = c + arcade.inside;
      const south = c - arcade.inside;
      const sideX = BACK + 2.25;
      const sketched = !(trading && index === 0);

      if (sketched) {
        // The main board, on the back wall.
        const main = new Display(boards.main[0], 'working', 3.84, 1280, 720, 1.25, boards.main[1]);
        main.mesh.position.set(BACK + 0.07, 2.1, c);
        main.mesh.rotation.y = Math.PI / 2;
        b.frame.slab(BACK, BACK + 0.06, 0.96, 3.24, c - 1.98, c + 1.98);
        // One on each side wall, toward the back.
        const left = new Display(boards.north[0], 'working', 2.4, 960, 720, 1, boards.north[1]);
        left.mesh.position.set(sideX, 2.1, north - 0.07);
        left.mesh.rotation.y = Math.PI;
        b.frame.slab(sideX - 1.26, sideX + 1.26, 1.14, 3.06, north - 0.06, north);
        const right = new Display(boards.south[0], 'working', 2.4, 960, 720, 1, boards.south[1]);
        right.mesh.position.set(sideX, 2.1, south + 0.07);
        b.frame.slab(sideX - 1.26, sideX + 1.26, 1.14, 3.06, south, south + 0.06);
        this.displays.push(main, left, right);
        this.group.add(main.mesh, left.mesh, right.mesh);

        // A line of brass, and of light, from the arch to the board.
        b.brass.slab(BACK + 0.5, FRONT, 0, 0.004, c - 0.015, c + 0.015);
        b.light.slab(BACK + 0.5, FRONT, 0, 0.004, c + 0.022, c + 0.03);
      }

      // The room's name, over its arch.
      this.sign(name, c);

      // The agents that work here whether or not you are looking.
      for (const at of [new Vector3(BACK + 0.28, 3.4, c + 1.72), new Vector3(BACK + 2.9, 1.02, c + 0.55)]) {
        const sprite = new Sprite(new SpriteMaterial({ map: glow, blending: AdditiveBlending, depthWrite: false, transparent: true }));
        sprite.position.copy(at);
        sprite.scale.setScalar(0.3);
        const spark = new Sprite(new SpriteMaterial({ map: glow, depthWrite: false, transparent: true }));
        spark.position.copy(at);
        spark.scale.setScalar(0.075);
        sprite.renderOrder = spark.renderOrder = 6;
        this.residents.push(sprite, spark);
        this.group.add(sprite, spark);
      }

      return {
        name,
        focus: new Vector3(BACK + 0.07, 2.1, c),
        stand: [FRONT - 0.85, 0, c - 1.5] as [number, number, number],
        posts: [
          new Vector3(BACK + 0.3, 3.4, c - 1.76),
          new Vector3(sideX + 0.4, 3.24, north - 0.3),
          new Vector3(BACK + 2.7, 1.0, c - 0.5),
        ],
        raised: new Vector3(BACK + 0.32, 1.3, c + 1.62),
      };
    });

    // The trading room: one long desk, facing the wall, with a line of light along its edge.
    if (!trading) {
      const c = arcade.rooms[0];
      const x0 = BACK + 2.5;
      const x1 = BACK + 3.3;
      b.walnut.slab(x0, x1, 0.71, 0.75, c - 1.3, c + 1.3);
      b.walnut.slab(x0 + 0.05, x1 - 0.05, 0, 0.71, c - 1.3, c - 1.24);
      b.walnut.slab(x0 + 0.05, x1 - 0.05, 0, 0.71, c + 1.24, c + 1.3);
      b.light.slab(x1, x1 + 0.006, 0.72, 0.74, c - 1.22, c + 1.22);
      for (const z of [c - 0.62, c + 0.62]) {
        b.walnut.add(drum(x1 + 0.5, z, 0, 0.02, 0.17));
        b.walnut.add(drum(x1 + 0.5, z, 0.02, 0.42, 0.028));
        b.walnut.add(drum(x1 + 0.5, z, 0.42, 0.45, 0.2));
        b.felt.add(drum(x1 + 0.5, z, 0.45, 0.49, 0.19));
      }
    }

    // The shop: a packing table with parcels on it, a low store under the board, a stack by the wall.
    {
      const c = arcade.rooms[1];
      const x0 = BACK + 2.3;
      const x1 = BACK + 3.5;
      b.walnut.slab(x0, x1, 0.86, 0.9, c - 0.95, c + 0.95);
      for (const x of [x0 + 0.06, x1 - 0.13]) {
        for (const z of [c - 0.89, c + 0.82]) b.walnut.slab(x, x + 0.07, 0, 0.86, z, z + 0.07);
      }
      b.walnut.slab(x0 + 0.06, x1 - 0.06, 0.2, 0.23, c - 0.86, c + 0.86);
      const parcel = (px0: number, px1: number, y0: number, y1: number, z0: number, z1: number): void => {
        b.stone.slab(px0, px1, y0, y1, z0, z1);
        // The band round it.
        const mid = (z0 + z1) / 2;
        b.brass.slab(px0 - 0.002, px1 + 0.002, y0, y1 + 0.002, mid - 0.014, mid + 0.014);
      };
      parcel(x0 + 0.15, x0 + 0.6, 0.9, 1.13, c - 0.72, c - 0.2);
      parcel(x0 + 0.5, x0 + 1.02, 0.9, 1.06, c + 0.12, c + 0.7);
      parcel(x0 + 0.1, x0 + 0.36, 0.9, 1.0, c - 0.02, c + 0.26);
      b.walnut.slab(BACK + 0.02, BACK + 0.5, 0, 0.8, c - 1.75, c + 1.75);
      b.frame.slab(BACK + 0.5, BACK + 0.515, 0.38, 0.42, c - 1.75, c + 1.75);
      parcel(BACK + 0.08, BACK + 0.44, 0.8, 0.98, c + 0.9, c + 1.45);
      parcel(BACK + 0.1, BACK + 0.4, 0.8, 0.93, c - 1.5, c - 1.05);
      parcel(FRONT - 1.5, FRONT - 0.75, 0, 0.44, c + 1.4, c + 2.02);
      parcel(FRONT - 1.42, FRONT - 0.85, 0.44, 0.8, c + 1.46, c + 1.98);
      parcel(FRONT - 1.3, FRONT - 0.95, 0.8, 1.02, c + 1.55, c + 1.92);
    }

    // The idea room: a round table, a bench, a rug, and one old thing made by hand.
    {
      const c = arcade.rooms[2];
      const x = BACK + 2.9;
      b.walnut.add(drum(x, c + 0.1, 0.7, 0.745, 0.85));
      b.walnut.add(drum(x, c + 0.1, 0.03, 0.7, 0.11));
      b.walnut.add(drum(x, c + 0.1, 0, 0.03, 0.42));
      b.stone.slab(x - 0.3, x - 0.08, 0.745, 0.75, c - 0.2, c - 0.05);
      b.stone.slab(x + 0.05, x + 0.3, 0.745, 0.75, c + 0.2, c + 0.37);
      b.stone.slab(x - 0.1, x + 0.12, 0.745, 0.75, c + 0.42, c + 0.58);
      b.concrete.slab(BACK + 1.4, BACK + 3.9, 0, 0.36, c + 1.52, c + 2.04);
      b.felt.slab(BACK + 1.4, BACK + 3.9, 0.36, 0.46, c + 1.52, c + 2.04);
      b.felt.add(drum(x, c + 0.1, 0.002, 0.012, 1.5));
      b.stone.slab(BACK + 0.2, BACK + 0.7, 0, 0.42, c - 1.98, c - 1.48);
      const profile = [
        [0.0, 0], [0.07, 0], [0.085, 0.02], [0.07, 0.05], [0.15, 0.18], [0.19, 0.32], [0.17, 0.44], [0.09, 0.53], [0.075, 0.6], [0.105, 0.63], [0.075, 0.635],
      ].map(([r, h]) => new Vector2(r, h));
      const jar = new LatheGeometry(profile, 48);
      jar.translate(BACK + 0.45, 0.42, c - 1.73);
      b.felt.add(jar);
    }

    if (trading) this.group.add(trading.group);
    this.group.add(
      b.concrete.mesh(concrete),
      b.stone.mesh(stone),
      b.frame.mesh(frame),
      b.brass.mesh(brass, false),
      b.walnut.mesh(walnut),
      b.felt.mesh(felt),
      b.light.mesh(light, false),
    );

    // One lamp for the rooms. It keeps to the room you are standing before.
    this.lamp.position.set(BACK + 2.9, 3.2, arcade.rooms[0]);
    rig.bind(this.lamp.color, (r) => r.slitLight);
    rig.level({ day: 2.5, dusk: 5.5, night: 6.5 }, (v) => {
      this.lampLevel = v;
      this.lamp.intensity = v * Math.max(this.mass, 0);
    });
    this.group.add(this.lamp);

    // The names are drawn in the building's own light.
    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    rig.level({ day: 0.5, dusk: 1.2, night: 1.25 }, (v) => {
      for (const sign of this.signs) sign.material.color.copy(tone).multiplyScalar(v);
    });
  }

  /** Draws every board and sign again, for when the faces have loaded. */
  draw(): void {
    for (const display of this.displays) display.draw();
    this.trading?.draw();
    for (const sign of this.signs) this.letter(sign);
  }

  /** Follows you along the arcade, and fades with the building in the glasses. */
  update(cameraZ: number, tone: Color, night: number, mass: number): void {
    this.lamp.position.z = clamp(cameraZ, arcade.rooms[arcade.rooms.length - 1], arcade.rooms[0]);
    for (let i = 0; i < this.residents.length; i++) {
      const material = this.residents[i].material;
      const spark = i % 2 === 1;
      material.color.copy(tone);
      if (spark) material.color.lerp(WHITE, 0.55);
      material.opacity = (spark ? 1 : 0.4 + 0.5 * night) * mass;
    }
    if (mass === this.mass) return;
    this.mass = mass;
    // In the glasses a far room's light stays, drawn low.
    const lines = 0.22 + 0.78 * mass;
    for (const display of this.displays) display.setOpacity(lines);
    for (const sign of this.signs) sign.material.opacity = lines;
    this.lamp.intensity = this.lampLevel * mass;
  }

  private sign(name: string, z: number): void {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 160;
    const texture = new CanvasTexture(canvas);
    const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new Mesh(new PlaneGeometry(2.4, 0.375), material);
    mesh.position.set(hall.west + 0.012, 4.34, z);
    mesh.rotation.y = Math.PI / 2;
    const sign = { material, canvas, texture, name };
    this.signs.push(sign);
    this.letter(sign);
    this.group.add(mesh);
  }

  private letter(sign: { canvas: HTMLCanvasElement; texture: CanvasTexture; name: string }): void {
    const c = sign.canvas.getContext('2d')!;
    const { width, height } = sign.canvas;
    c.clearRect(0, 0, width, height);
    c.fillStyle = '#ffffff';
    c.font = '76px Michroma, sans-serif';
    c.textBaseline = 'middle';
    const gap = 22;
    const text = sign.name.toUpperCase();
    let total = -gap;
    for (const ch of text) total += c.measureText(ch).width + gap;
    let x = (width - total) / 2;
    for (const ch of text) {
      c.fillText(ch, x, height / 2 + 4);
      x += c.measureText(ch).width + gap;
    }
    sign.texture.needsUpdate = true;
  }
}

const WHITE = new Color('#ffffff');
