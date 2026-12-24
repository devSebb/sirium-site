import {
  BoxGeometry,
  CanvasTexture,
  RingGeometry,
  SRGBColorSpace,
  Sphere,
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
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type PointLight,
} from 'three';
import { ui } from '../../tokens';
import { Bounce, column, dial } from './Joinery';
import { SalesSun } from '../instruments/SalesSun';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { Display, SHOP } from './Displays';
import { Batch, Kit, Sign } from './kit';
import { PLAN } from './Plan';

/**
 * The shop.
 *
 * South of the hub, on the door's own axis: one long, bright hall. Its east side is
 * a row of columns open to the garden. Down the west side, what you sell stands on
 * plinths under glass. Down the middle runs a brass line, and each
 * order is a parcel of light that rides it to the far wall, where the day's sales hang as a sun.
 */
const { shop, hub, wall } = PLAN;
/** How many parcels are on the line at once, and how far apart. */
const PARCELS = 9;
const PITCH = 3.1;
/** Where the one that failed at payment stopped. */
const STOPPED = -29.6;

// An illuminated packing slip at each face. Larger divisions stay legible down the hall.
function parcelSurface(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = ui.panel;
  c.fillRect(0, 0, 256, 256);
  c.strokeStyle = ui.ivory;
  c.lineWidth = 10;
  c.strokeRect(4, 4, 248, 248);
  c.fillStyle = ui.ivory;
  c.fillRect(104, 0, 48, 256);
  c.fillRect(22, 27, 64, 30);
  for (let i = 0; i < 7; i++) c.fillRect(166 + i * 9, 192, i % 3 ? 3 : 7, 38);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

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
  private readonly bounce: Bounce;

  constructor(rig: LookRig, building: Building) {
    const k = new Kit();
    const bounce = this.bounce = new Bounce(rig);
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
      column(k, cols.x, z, 0.14, height - 1.18, 0.39);
      bounce.stamp(cols.x, 0.005, z, 2.8, 2.7, -0.74);
      k.stone.slab(cols.x - 0.48, cols.x + 0.48, height - 1.04, height - 0.9, z - 0.48, z + 0.48);
    }
    k.concrete.slab(cols.x - 0.4, edge, height - 0.9, height, south, north);
    k.brass.slab(cols.x - 0.43, edge, height - 0.84, height - 0.8, south, north);
    k.walnut.slab(west, west + 0.16, height - 0.9, height - 0.4, south, north);
    k.light.slab(west, west + 0.12, height - 0.915, height - 0.9, south, north);
    for (const side of [-1, 1]) {
      const x = side * 1.9;
      k.brass.slab(x, x + 0.016, 0, 0.003, south, north);
    }

    // The west wall: slits in pairs, and two boards for reading closely.
    for (const z of [-21.2, -29.2, -37.2, -42.4]) {
      k.slits('x', west, z, 0.5, 4.6, 1);
      bounce.stamp(west + 0.002, 2.55, z, 2.5, 5.1, 0.33, Math.PI / 2);
      bounce.stamp(west + 0.65, 0.004, z, 4, 1.1, 0.17);
    }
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
    const ceramic = new MeshStandardMaterial({ color: ui.ivorySecondary, roughness: .3, emissiveIntensity: .23 });
    rig.bind(ceramic.emissive, r => r.inlayLight);
    const forms = new Batch();
    // The glass is only a breath of the same light; it goes with the building in the glasses.
    const glass = new MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.07 });
    rig.level({ day: 0.9, dusk: 1, night: 1 }, (v) => glass.color.copy(tone).multiplyScalar(v));
    building.addMass(glass);
    const cased = lit(new LineBasicMaterial({ transparent: true }), { day: 0.9, dusk: 1.1, night: 1.1 });

    // Display the five stock items in the order they appear on the inventory board.
    for (let i = 0; i < 5; i++) {
      const x = west + 1.5;
      const z = -22.4 - i * 4;
      column(k, x, z, 0, 0.93, 0.32);
      k.walnut.slab(x - 0.39, x + 0.39, 0.93, 0.985, z - 0.39, z + 0.39);
      k.brass.slab(x - 0.39, x + 0.39, 0.985, 0.996, z - 0.39, z + 0.39);
      k.frame.slab(x - 0.38, x + 0.38, 0.996, 1.01, z - 0.38, z + 0.38);
      k.light.add(dial(x, 1.012, z, 0.25, 0.011, 48));
      k.brass.ring(x, z, 0.312, 0.29, 1.668, 1.683);
      bounce.stamp(x, 0.005, z, 2.1, 2.1, -0.71);
      bounce.stamp(x, 1.014, z, 0.7, 0.7, 0.42);
      const y = 1.016;
      const spin = (profile: [number, number][]) =>
        new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), 28).translate(x, y, z);
      // Face the approaching visitor, slightly turned towards the centre aisle.
      const yaw = .58;
      if (i === 0) {
        forms.add(spin([[.072, 0], [.074, .01], [.111, .045], [.128, .22], [.126, .225],
          [.116, .224], [.102, .055], [0, .042]]));
        forms.add(new TorusGeometry(.062, .016, 7, 22).translate(.138, .121, 0).rotateY(yaw).translate(x, y, z));
        k.brass.add(spin([[.127, .196], [.128, .208]]));
      } else if (i === 1) {
        const apron = new Shape();
        apron.moveTo(-.163, 0);
        apron.lineTo(.163, 0);
        apron.lineTo(.14, .22);
        apron.quadraticCurveTo(.078, .26, .078, .356);
        apron.lineTo(-.078, .356);
        apron.quadraticCurveTo(-.078, .26, -.14, .22);
        apron.closePath();
        forms.add(new ShapeGeometry(apron).rotateY(yaw).translate(x, y, z));
        forms.add(new TorusGeometry(.071, .009, 5, 20, Math.PI).translate(0, .356, 0).rotateY(yaw).translate(x, y, z));
        k.felt.add(new BoxGeometry(.156, .096, .009).translate(0, .148, .005).rotateY(yaw).translate(x, y, z));
        k.brass.add(new BoxGeometry(.277, .009, .01).translate(0, .222, .006).rotateY(yaw).translate(x, y, z));
      } else if (i === 2) {
        k.leaf.add(spin([[0, 0], [.074, 0], [.083, .013], [.083, .272], [.08, .289], [.066, .307],
          [.039, .324], [.03, .345], [.03, .42]]));
        k.brass.drum(x, z, y + .392, y + .448, .036, 24);
        forms.add(spin([[.084, .061], [.084, .227]]));
        for (const v of [.071, .204]) k.brass.add(spin([[.085, v], [.085, v + .009]]));
        k.leaf.add(new CylinderGeometry(.036, .036, .004, 20).rotateX(Math.PI / 2)
          .translate(0, .144, .085).rotateY(yaw).translate(x, y, z));
      } else if (i === 3) {
        // Two curved returns of an S-hook, suspended from the underside of the case.
        k.brass.drum(x, z, y + .445, 1.671, .007, 8);
        for (const side of [-1, 1]) {
          k.brass.add(new TorusGeometry(.107, .025, 8, 26, Math.PI * 1.62)
            .rotateZ(side > 0 ? -.42 : Math.PI - .42).translate(0, .229 + side * .107, 0)
            .rotateY(yaw).translate(x, y, z));
        }
      } else {
        forms.add(new BoxGeometry(.288, .391, .053).translate(.004, .2, 0).rotateY(yaw).translate(x, y, z));
        for (const side of [-1, 1]) k.felt.add(new BoxGeometry(.303, .4, .009).translate(0, .2, side * .031)
          .rotateY(yaw).translate(x, y, z));
        k.brass.add(new BoxGeometry(.012, .398, .076).translate(-.147, .2, 0).rotateY(yaw).translate(x, y, z));
        k.brass.add(new RingGeometry(.054, .061, 32).translate(0, .22, .036).rotateY(yaw).translate(x, y, z));
      }
      const box = new BoxGeometry(0.6, 0.66, 0.6).translate(x, 1.34, z);
      const pane = new Mesh(box, glass);
      pane.renderOrder = 4;
      this.group.add(pane, new LineSegments(new EdgesGeometry(box), cased));
    }
    this.group.add(forms.mesh(ceramic, false));

    // The line down the middle, from the hub to the sun.
    k.frame.slab(-0.30, 0.30, 0, 0.005, south, north);
    for (const side of [-1, 1]) {
      k.brass.slab(side * 0.3, side * 0.34, 0, 0.007, south, north);
      k.light.slab(side * 0.24, side * 0.25, 0.005, 0.008, south, north);
      for (let z = north; z > south + 0.2; z -= 0.3) {
        k.brass.slab(side * 0.16, side * 0.23, 0.005, 0.008, z, z - 0.035);
      }
    }
    // The stopped order is off the line, resting on its own docking ring.
    k.brass.add(dial(this.stopped.x, 0.012, STOPPED, 0.41, 0.023));
    k.light.add(dial(this.stopped.x, 0.013, STOPPED, 0.367, 0.01));
    bounce.stamp(this.stopped.x, 0.014, STOPPED, 1.35, 1.35, 0.35);
    // Orders on it: parcels of light. One stopped where its payment failed; it is drawn hollow.
    const parcel = new BoxGeometry(0.42, 0.3, 0.5);
    const envelope = lit(new MeshBasicMaterial({ transparent: true, map: parcelSurface() }), { day: 1.35, dusk: 1.4, night: 1.4 });
    this.parcels = new InstancedMesh(parcel, envelope, PARCELS);
    this.start = hub.south - 0.6;
    this.run = PARCELS * PITCH;
    this.parcels.boundingSphere = new Sphere(new Vector3(0, 0.2, this.start - this.run / 2), this.run / 2 + 0.5);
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

    // The sun sits in a recessed bronze bezel. The hours cast a broad pool onto the end wall.
    k.brass.add(new RingGeometry(r + 0.045, r + 0.11, 96).translate(0, shop.sun.y, south + 0.027));
    k.brass.add(new RingGeometry(r + 0.24, r + 0.26, 96).translate(0, shop.sun.y, south + 0.02));
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12;
      k.brass.add(new BoxGeometry(0.02, 0.08, 0.025).translate(0, r + 0.18, 0).rotateZ(a).translate(0, shop.sun.y, south + 0.02));
    }
    bounce.stamp(0, shop.sun.y, south + 0.005, 8, 7.4, 0.85, 0);
    bounce.stamp(0, 0.009, south + 0.7, 5.2, 5.8, 0.26);
    bounce.into(this.group);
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
    this.bounce.set(mass);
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
