import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type PointLight,
} from 'three';
import { SalesSun } from '../instruments/SalesSun';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { Display, SHOP } from './Displays';
import { Kit, Sign } from './kit';
import { PLAN } from './Plan';

/**
 * The shop.
 *
 * South of the hub, on the door's own axis: one long, bright hall. Its east side is
 * a row of columns open to the garden. Down the west side, what you sell stands on
 * plinths as forms of light under glass. Down the middle runs a brass line, and each
 * order is a parcel of light that rides it to the far wall, where the day's sales hang as a sun.
 */
const { shop, hub, wall } = PLAN;
/** How many parcels are on the line at once, and how far apart. */
const PARCELS = 9;
const PITCH = 3.1;
/** Where the one that failed at payment stopped. */
const STOPPED = -29.6;

export class Shop {
  readonly group = new Group();
  readonly sun: SalesSun;
  /** Where the stopped order waits; where agents work; where a raised one settles. */
  readonly stopped = new Vector3(-0.55, 0.62, STOPPED);
  readonly posts: Vector3[];
  readonly raised: Vector3;
  readonly focus: Vector3;
  private readonly parcels: InstancedMesh;
  private readonly lights: (MeshBasicMaterial | LineBasicMaterial)[] = [];
  private readonly displays: Display[] = [];
  private readonly sign: Sign;
  private readonly glow: PointLight;
  private readonly matrix = new Matrix4();
  private readonly start: number;
  private readonly run: number;
  private mass = 1;

  constructor(rig: LookRig, building: Building) {
    const k = new Kit();
    const { west, east, north, south, height } = shop;
    const roof = height + wall;
    const cols = shop.columns;
    const edge = cols.x + 0.8;

    // The shell: a north wall round the way in, a west wall, the end wall, the roof.
    const sl = shop.arch.half + 0.9;
    k.concrete.slab(west - wall, -sl, 0, roof, north, north + wall);
    k.concrete.slab(sl, edge, 0, roof, north, north + wall);
    k.concrete.slab(-sl, sl, shop.arch.top, roof, north, north + wall);
    k.concrete.slab(west - wall, west, 0, roof, south - wall, north);
    k.concrete.slab(west - wall, edge, 0, roof, south - wall, south);
    k.concrete.slab(west - wall, edge, height, roof, south - wall, north + wall);
    k.floor.slab(west - wall, edge, -0.3, 0, south - wall, north + wall);
    // Coffers with a light in each: this room is bright.
    for (let z = north - 2.4; z > south + 0.1; z -= 2.4) k.concrete.slab(west, east, height - 0.45, height, z - 0.12, z + 0.12);
    for (const x of [-1.33, 1.33]) k.concrete.slab(x - 0.12, x + 0.12, height - 0.45, height, south, north);
    k.panel.slab(west, east, height - 0.03, height - 0.01, south, north);

    // The east side: columns of pale stone on a low base, under one beam.
    for (let i = 0; i < cols.count; i++) {
      const z = cols.first - cols.pitch * i;
      k.stone.slab(cols.x - 0.5, cols.x + 0.5, 0, 0.14, z - 0.5, z + 0.5);
      k.stone.drum(cols.x, z, 0.14, height - 1.04, 0.4, 20, 0.34);
      k.stone.slab(cols.x - 0.48, cols.x + 0.48, height - 1.04, height - 0.9, z - 0.48, z + 0.48);
    }
    k.concrete.slab(cols.x - 0.4, edge, height - 0.9, height, south, north);

    // The west wall: slits in pairs, and two boards for reading closely.
    for (const z of [-21.2, -29.2, -37.2, -42.4]) k.slits('x', west, z, 0.5, 4.6, 1);
    const stock = new Display(SHOP.north[0], 'working', 2.4, 960, 720, 1, SHOP.north[1]);
    stock.mesh.position.set(west + 0.07, 2.5, -25.2);
    const front = new Display(SHOP.south[0], 'working', 2.4, 960, 720, 1, SHOP.south[1]);
    front.mesh.position.set(west + 0.07, 2.5, -33.2);
    for (const display of [stock, front]) {
      display.mesh.rotation.y = Math.PI / 2;
      const z = display.mesh.position.z;
      k.frame.slab(west, west + 0.06, 1.54, 3.46, z - 1.26, z + 1.26);
      this.displays.push(display);
      this.group.add(display.mesh);
    }

    // Lights: one tone, each at its own strength.
    const tone = rig.bind(new Color(), (r) => r.inlayLight);
    const lit = <T extends MeshBasicMaterial | LineBasicMaterial>(material: T, levels: { day: number; dusk: number; night: number }): T => {
      rig.level(levels, (v) => material.color.copy(tone).multiplyScalar(v));
      this.lights.push(material);
      return material;
    };
    const form = lit(new MeshBasicMaterial({ transparent: true }), { day: 1.3, dusk: 1.5, night: 1.5 });
    // The glass is only a breath of the same light; it goes with the building in the glasses.
    const glass = new MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.07 });
    rig.level({ day: 0.9, dusk: 1, night: 1 }, (v) => glass.color.copy(tone).multiplyScalar(v));
    building.addMass(glass);
    const cased = lit(new LineBasicMaterial({ transparent: true }), { day: 0.9, dusk: 1.1, night: 1.1 });

    // What you sell: five plinths down the west side, each a form of light under glass.
    const forms: BufferGeometry[] = [
      new LatheGeometry([[0, 0], [0.1, 0], [0.13, 0.2], [0.12, 0.22], [0, 0.22]].map(([r, h]) => new Vector2(r, h)), 28),
      new BoxGeometry(0.3, 0.36, 0.03).translate(0, 0.18, 0),
      new LatheGeometry([[0, 0], [0.075, 0], [0.075, 0.22], [0.03, 0.3], [0.03, 0.38], [0, 0.38]].map(([r, h]) => new Vector2(r, h)), 24),
      new TorusGeometry(0.1, 0.022, 10, 28, Math.PI * 1.3).translate(0, 0.16, 0),
      new BoxGeometry(0.22, 0.04, 0.3).translate(0, 0.02, 0),
    ];
    forms.forEach((geometry, i) => {
      const x = west + 1.5;
      const z = -22.4 - i * 4;
      k.stone.slab(x - 0.36, x + 0.36, 0, 1.0, z - 0.36, z + 0.36);
      k.brass.ring(x, z, 0.36, 0.34, 1.0, 1.004);
      const piece = new Mesh(geometry, form);
      piece.position.set(x, 1.03, z);
      const box = new BoxGeometry(0.6, 0.66, 0.6).translate(x, 1.34, z);
      const pane = new Mesh(box, glass);
      pane.renderOrder = 4;
      this.group.add(piece, pane, new LineSegments(new EdgesGeometry(box), cased));
    });

    // The line down the middle, from the hub to the sun.
    k.brass.slab(-0.02, 0.02, 0, 0.004, south, north);
    k.light.slab(0.03, 0.04, 0, 0.004, south, north);
    // Orders on it: parcels of light. One stopped where its payment failed; it is drawn hollow.
    const parcel = new BoxGeometry(0.42, 0.3, 0.5);
    this.parcels = new InstancedMesh(parcel, form, PARCELS);
    this.parcels.frustumCulled = false;
    this.start = hub.south - 0.6;
    this.run = PARCELS * PITCH;
    const hollow = new LineSegments(new EdgesGeometry(parcel), lit(new LineBasicMaterial({ transparent: true }), { day: 1.5, dusk: 1.7, night: 1.7 }));
    hollow.position.set(this.stopped.x, 0.2, STOPPED);
    hollow.rotation.y = -0.5;
    this.group.add(this.parcels, hollow);

    // The sun on the end wall.
    this.sun = new SalesSun(rig, shop.sun.radius);
    this.sun.group.position.set(0, shop.sun.y, south + 0.03);
    this.group.add(this.sun.group);
    const r = shop.sun.radius;
    k.frame.add(new CylinderGeometry(r + 0.12, r + 0.12, 0.02, 96).rotateX(Math.PI / 2).translate(0, shop.sun.y, south + 0.011));

    k.into(this.group, building.finishes);

    this.sign = new Sign('Shop', 2.4, 0, shop.arch.top + 0.55, hub.south + 0.012, 0).lit(rig);
    this.group.add(this.sign.mesh);

    building.lamp(0, 4.6, (north + south) / 2 + 5, 'cofferPanel', { day: 10, dusk: 14, night: 7 }, 17);
    this.glow = building.lamp(0, shop.sun.y, south + 2.2, 'inlayLight', { day: 6, dusk: 12, night: 12 }, 14);

    this.posts = [this.stopped.clone().setY(0.8), new Vector3(west + 1.5, 1.95, -30.4), new Vector3(1.4, shop.sun.y + 1.1, south + 0.4)];
    this.raised = new Vector3(-1.2, 1.5, north - 1.4);
    this.focus = new Vector3(0, shop.sun.y, south);
    this.set(0);
  }

  /** How far you have come down the hall: the orders ride the line, and the day fills on the sun. */
  set(progress: number): void {
    const length = this.start - (shop.south + 0.6);
    for (let i = 0; i < PARCELS; i++) {
      const along = (i * PITCH + progress * 15) % this.run;
      const z = this.start - along;
      // Off the end of the line, an order has gone into the sun.
      const on = along < length ? 1 : 0;
      this.matrix.makeScale(on, on, on);
      this.matrix.setPosition(0, 0.2, z);
      this.parcels.setMatrixAt(i, this.matrix);
    }
    this.parcels.instanceMatrix.needsUpdate = true;
    this.sun.set(progress);
  }

  /** The light that stands in for the sun's glow follows how full it is. */
  get lamp(): PointLight {
    return this.glow;
  }

  setMass(mass: number): void {
    if (mass === this.mass) return;
    this.mass = mass;
    const lines = 0.22 + 0.78 * mass;
    for (const material of this.lights) material.opacity = lines;
    this.sun.setOpacity(lines);
    this.sign.material.opacity = lines;
    for (const display of this.displays) display.setOpacity(lines);
  }

  draw(): void {
    this.sun.draw();
    this.sign.draw();
    for (const display of this.displays) display.draw();
  }
}
