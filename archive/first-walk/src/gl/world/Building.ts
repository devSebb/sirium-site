import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  Shape,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ui } from '../../tokens';
import type { LookRig } from '../look/LookRig';
import { concreteTexture, MODULE } from './concrete';

/**
 * The headquarters.
 *
 * A concrete façade with one arched door above five widening steps: the mark,
 * built. Behind it a long hall on the 2.4 m module: coffers overhead, paired
 * light slits and boards down the west wall, a colonnade open to the Orbital on
 * the east, an arcade of rooms and then an empty bay where the next one is drawn,
 * and a great arch at the far end.
 *
 * Metres. The hall floor is y = 0; you walk in along -z.
 */
export const PLAN = {
  forecourt: -0.8,
  facade: { z: 10, thickness: 0.8, halfWidth: 7.2, top: 8.4 },
  door: { halfWidth: 1.5, spring: 2.67 },
  /** Five steps, top to bottom: half width and front edge. */
  steps: [
    { half: 2.2, front: 11.3 },
    { half: 3.1, front: 12.5 },
    { half: 4.1, front: 13.8 },
    { half: 5.2, front: 15.2 },
    { half: 6.4, front: 16.7 },
  ],
  rise: 0.16,
  hall: { west: -4.8, east: 4.8, north: 9.2, south: -36.7, beams: 4.8, roof: 5.15 },
  wall: 0.6,
  piers: [7.2, 2.4, -2.4, -7.2, -12, -16.8, -21.6, -26.4, -31.2, -36.25],
  terrace: 9.3,
  /**
   * Three rooms off the west side, each behind its own arch, on the piers' 4.8 m pitch.
   * `rooms` are their centres; `inside` is half a room's clear width.
   */
  arcade: { north: -11.7, rooms: [-14.4, -19.2, -24.0], halfWidth: 1.8, spring: 2.0, inside: 2.1 },
  /** The empty bay after the last room: where the one you ask for is drawn. */
  bay: { north: -26.7, south: -32.7, west: -10.8, height: 4 },
  endArch: { halfWidth: 2.1, spring: 2.3 },
  balcony: -40.7,
  boards: [5.4, 0.6, -4.2],
  slits: [7.9, 3.0, -1.8, -6.6, -10.2],
  /** Where you stop to ask. */
  pause: new Vector3(0, 0, -8.4),
  desk: { x: 2.9, z: -34.4, top: 0.75 },
  /** The west wing stops short, so the horizon is open beside the building. */
  wings: { west: -10.6, east: 26 },
} as const;

/** The two cypresses, one before each wing. */
const TREES = [-9.0, 9.2];

/** Stamps UVs in metres, so one texture tile is always one module. */
export function worldUV(geometry: BufferGeometry): BufferGeometry {
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, p.getZ(i), p.getY(i));
    else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, p.getX(i), p.getZ(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return geometry;
}

/** Collects boxes that share a material and merges them into one mesh. */
export class Batch {
  private readonly parts: BufferGeometry[] = [];

  slab(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): this {
    const g = new BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.parts.push(worldUV(g));
    return this;
  }

  add(geometry: BufferGeometry): this {
    this.parts.push(geometry);
    return this;
  }

  mesh(material: Material, shadows = true): Mesh {
    const merged = mergeGeometries(this.parts);
    for (const part of this.parts) part.dispose();
    const mesh = new Mesh(merged, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    return mesh;
  }
}

function archPath(x0: number, x1: number, y0: number, spring: number): Path {
  const path = new Path();
  path.moveTo(x0, y0);
  path.lineTo(x0, spring);
  path.absarc((x0 + x1) / 2, spring, (x1 - x0) / 2, Math.PI, 0, true);
  path.lineTo(x1, y0);
  path.closePath();
  return path;
}

/** A wall in the x-y plane with one arched opening, extruded toward +z. */
function archedWall(x0: number, x1: number, y0: number, y1: number, z: number, depth: number, arch: Path): BufferGeometry {
  const shape = new Shape();
  shape.moveTo(x0, y0);
  shape.lineTo(x1, y0);
  shape.lineTo(x1, y1);
  shape.lineTo(x0, y1);
  shape.closePath();
  shape.holes.push(arch);
  const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 40 });
  geometry.translate(0, 0, z);
  return geometry;
}

/** A wall in the y-z plane, pierced by arches, with its hall face at x. Each arch is drawn in (z, y). */
function arcadeWall(zSouth: number, zNorth: number, y0: number, y1: number, x: number, thickness: number, arches: Path[]): BufferGeometry {
  const shape = new Shape();
  shape.moveTo(zSouth, y0);
  shape.lineTo(zNorth, y0);
  shape.lineTo(zNorth, y1);
  shape.lineTo(zSouth, y1);
  shape.closePath();
  shape.holes.push(...arches);
  const geometry = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 40 });
  // The shape's x becomes z, and its depth runs back from the hall face.
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(x, 0, 0);
  return geometry;
}

/** The materials a room is furnished from. They belong to the building, so they fade with it in the glasses. */
export interface Finishes {
  concrete: MeshStandardMaterial;
  floor: MeshStandardMaterial;
  stone: MeshStandardMaterial;
  frame: MeshStandardMaterial;
  brass: MeshStandardMaterial;
  walnut: MeshStandardMaterial;
  felt: MeshStandardMaterial;
  /** A line of the building's own light. */
  light: MeshBasicMaterial;
}

export class Building {
  readonly group = new Group();
  /** Where each board hangs: its centre, facing +x. */
  readonly boardCentres: Vector3[];
  readonly finishes: Finishes;
  private readonly mass: Material[] = [];
  private readonly lines: MeshBasicMaterial[] = [];
  private readonly deskLamp = new PointLight(0xffffff, 0, 3.2, 1.7);

  constructor(rig: LookRig) {
    const { hall, facade, door, wall, bay, arcade } = PLAN;
    const F = PLAN.forecourt;

    // Materials. Mass fades in the glasses; light stays.
    const concrete = new MeshStandardMaterial({ map: concreteTexture('wall', 7), roughness: 0.93 });
    rig.bind(concrete.color, (r) => r.concreteWall);
    const floor = new MeshStandardMaterial({ map: concreteTexture('floor', 23), roughness: 0.6 });
    rig.bind(floor.color, (r) => r.concreteFloor);
    const stone = new MeshStandardMaterial({ map: concreteTexture('stone', 41), roughness: 0.82 });
    rig.bind(stone.color, (r) => r.stonePale);
    const frame = new MeshStandardMaterial({ roughness: 0.95 });
    rig.bind(frame.color, (r) => r.frame);
    const brass = new MeshStandardMaterial({ roughness: 0.36, metalness: 1 });
    rig.bind(brass.color, (r) => r.inlayBrass);
    const walnut = new MeshStandardMaterial({ roughness: 0.5 });
    rig.bind(walnut.color, (r) => r.walnut);
    const felt = new MeshStandardMaterial({ roughness: 1 });
    rig.bind(felt.color, (r) => r.felt);
    const leaf = new MeshStandardMaterial({ roughness: 1 });
    // Foliage shades itself: darker than its leaf colour in the open.
    const leafTone = rig.bind(new Color(), (r) => r.leaf);
    rig.level({ day: 0.62, dusk: 0.62, night: 0.8 }, (v) => leaf.color.copy(leafTone).multiplyScalar(v));
    const panel = new MeshBasicMaterial();
    const panelTone = rig.bind(new Color(), (r) => r.cofferPanel);
    rig.level({ day: 1.5, dusk: 1.25, night: 0.55 }, (v) => panel.color.copy(panelTone).multiplyScalar(v));
    this.mass.push(concrete, floor, stone, frame, brass, walnut, felt, leaf, panel);

    const slit = new MeshBasicMaterial();
    const slitTone = rig.bind(new Color(), (r) => r.slitLight);
    rig.level({ day: 1.2, dusk: 1.6, night: 1.5 }, (v) => slit.color.copy(slitTone).multiplyScalar(v));
    const inlayLight = new MeshBasicMaterial();
    const inlayTone = rig.bind(new Color(), (r) => r.inlayLight);
    rig.level({ day: 0.9, dusk: 1.2, night: 1.25 }, (v) => inlayLight.color.copy(inlayTone).multiplyScalar(v));
    this.lines.push(slit, inlayLight);
    this.finishes = { concrete, floor, stone, frame, brass, walnut, felt, light: inlayLight };

    // Concrete.
    const walls = new Batch();
    const top = hall.roof + 0.4;
    // Wings either side of the façade, set back from it.
    walls.slab(PLAN.wings.west, -facade.halfWidth, F, top, 8.6, 9.2);
    walls.slab(facade.halfWidth, PLAN.wings.east, F, top, 8.6, 9.2);
    // The west wall: solid behind the boards, then the arcade (its own mesh, below), then the open bay.
    walls.slab(hall.west - wall, hall.west, 0, top, hall.north, arcade.north);
    walls.slab(hall.west - wall, hall.west, 0, top, bay.south, hall.south - wall);
    walls.slab(hall.west - wall, hall.west, bay.height, top, bay.north, bay.south);
    // One back wall for the rooms and the bay, a wall north of each room, one ceiling over the rooms.
    walls.slab(bay.west - wall, bay.west, 0, bay.height + 0.3, arcade.north, bay.south - wall);
    for (const z of arcade.rooms) {
      walls.slab(bay.west, hall.west - wall, 0, bay.height + 0.3, z + arcade.inside, z + arcade.inside + wall);
    }
    walls.slab(bay.west, hall.west - wall, bay.height, bay.height + 0.3, bay.north + wall, arcade.north);
    // The bay: two sides, ceiling.
    walls.slab(bay.west, hall.west - wall, 0, bay.height + 0.3, bay.north, bay.north + wall);
    walls.slab(bay.west, hall.west - wall, 0, bay.height + 0.3, bay.south - wall, bay.south);
    walls.slab(bay.west, hall.west, bay.height, bay.height + 0.3, bay.north, bay.south);
    // The colonnade on the east, and the beam it carries.
    for (const z of PLAN.piers) walls.slab(hall.east, hall.east + 0.9, 0, hall.beams, z - 0.45, z + 0.45);
    walls.slab(hall.east, hall.east + 0.9, hall.beams, top, hall.north, hall.south - wall);
    // Parapets round the terrace and the balcony.
    walls.slab(PLAN.terrace, PLAN.terrace + 0.3, -0.3, 0.95, hall.north, PLAN.balcony - 0.3);
    walls.slab(hall.west - wall, PLAN.terrace, -0.3, 0.95, PLAN.balcony - 0.3, PLAN.balcony);
    // The roof.
    walls.slab(hall.west - wall, hall.east + 0.9, hall.roof, top, hall.north, hall.south - wall);
    // Planters.
    for (const x of TREES) walls.slab(x - 0.7, x + 0.7, F, F + 0.7, 11.6, 13);
    this.group.add(walls.mesh(concrete));

    // The façade, and the wall at the far end: each one arch.
    const front = new Mesh(
      archedWall(-facade.halfWidth, facade.halfWidth, F, facade.top, hall.north, facade.thickness,
        archPath(-door.halfWidth, door.halfWidth, 0, door.spring)),
      concrete,
    );
    const end = new Mesh(
      archedWall(hall.west - wall, hall.east + 0.9, 0, top, hall.south - wall, wall,
        archPath(-PLAN.endArch.halfWidth, PLAN.endArch.halfWidth, 0, PLAN.endArch.spring)),
      concrete,
    );
    // The arcade: one wall, an arch for each room.
    const rooms = new Mesh(
      arcadeWall(bay.north, arcade.north, -0.3, top, hall.west, wall,
        arcade.rooms.map((z) => archPath(z - arcade.halfWidth, z + arcade.halfWidth, 0, arcade.spring))),
      concrete,
    );
    for (const mesh of [front, end, rooms]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    // Floors.
    const floors = new Batch();
    floors.slab(hall.west - wall, PLAN.terrace + 0.3, -0.3, 0, facade.z, PLAN.balcony);
    floors.slab(bay.west - wall, hall.west - wall, -0.3, 0, arcade.north, bay.south - wall);
    this.group.add(floors.mesh(floor));

    // Pale stone: the forecourt and the five steps.
    const stones = new Batch();
    stones.slab(-70, 70, F - 0.3, F, 8, 90);
    // Each step is a slab that floats on a recessed dark base, so the five read as five bars.
    const gaps = new Batch();
    PLAN.steps.forEach((step, i) => {
      const yTop = -PLAN.rise * i;
      stones.slab(-step.half, step.half, yTop - 0.075, yTop, facade.z, step.front);
      gaps.slab(-step.half + 0.09, step.half - 0.09, F, yTop - 0.075, facade.z, step.front - 0.09);
    });
    this.group.add(stones.mesh(stone), gaps.mesh(frame));

    // Coffers: dark beams on the 1.2 m grid, a light panel in every cell.
    const beams = new Batch();
    for (let x = hall.west + 1.2; x < hall.east - 0.1; x += 1.2) {
      beams.slab(x - 0.1, x + 0.1, hall.beams, hall.roof, hall.north, hall.south);
    }
    for (let z = hall.north - 0.8; z > hall.south + 0.1; z -= 1.2) {
      beams.slab(hall.west, hall.east, hall.beams, hall.roof, z - 0.1, z + 0.1);
    }
    // The beams are concrete, warmed by the light of the panels they frame.
    const coffer = new MeshStandardMaterial({ roughness: 0.95 });
    rig.bind(coffer.color, (r) => r.concreteWall);
    rig.bind(coffer.emissive, (r) => r.cofferPanel);
    rig.level({ day: 0.3, dusk: 0.34, night: 0.13 }, (v) => (coffer.emissiveIntensity = v));
    this.mass.push(coffer);
    this.group.add(beams.mesh(coffer, false));
    const panels = new Mesh(new PlaneGeometry(hall.east - hall.west, hall.north - hall.south), panel);
    panels.rotation.x = Math.PI / 2;
    panels.position.set(0, hall.roof - 0.02, (hall.north + hall.south) / 2);
    this.group.add(panels);

    // Brass inlay on the module, with a line of light beside each run.
    const inlay = new Batch();
    const lines = new Batch();
    const y = 0.004;
    for (const x of [-MODULE, 0, MODULE]) {
      inlay.slab(x - 0.015, x + 0.015, 0, y, hall.north, hall.south);
      lines.slab(x + 0.022, x + 0.03, 0, y, hall.north, hall.south);
    }
    for (let z = 7.2; z > hall.south; z -= MODULE) {
      inlay.slab(hall.west, hall.east, 0, y, z - 0.015, z + 0.015);
    }
    // The line that leads to the door, and the nosing of each step.
    inlay.slab(-0.02, 0.02, F, F + y, 16.7, 62);
    lines.slab(0.03, 0.04, F, F + y, 16.7, 62);
    PLAN.steps.forEach((step, i) => {
      const yTop = -PLAN.rise * i;
      lines.slab(-step.half + 0.1, step.half - 0.1, yTop - 0.1, yTop - 0.082, step.front - 0.09, step.front - 0.084);
    });
    // The pause: a circle where you stop to ask.
    const circle = new RingGeometry(1.185, 1.215, 96).toNonIndexed();
    circle.rotateX(-Math.PI / 2);
    circle.translate(PLAN.pause.x, y + 0.001, PLAN.pause.z);
    const circleLight = new RingGeometry(1.24, 1.248, 96).toNonIndexed();
    circleLight.rotateX(-Math.PI / 2);
    circleLight.translate(PLAN.pause.x, y + 0.001, PLAN.pause.z);
    const inlayMesh = inlay.mesh(brass);
    inlayMesh.castShadow = false;
    const circleMesh = new Mesh(circle, brass);
    circleMesh.receiveShadow = true;
    this.group.add(inlayMesh, circleMesh, lines.mesh(inlayLight, false), new Mesh(circleLight, inlayLight));

    // Paired light slits. Never a lone slit.
    const slits = new Batch();
    const slitPair = (make: (offset: number) => void) => [-0.21, 0.21].forEach(make);
    for (const z of PLAN.slits) {
      slitPair((o) => slits.slab(hall.west, hall.west + 0.006, 0.5, 4.2, z + o - 0.05, z + o + 0.05));
    }
    slitPair((o) => slits.slab(-4.5 + o - 0.06, -4.5 + o + 0.06, 0.2, 5.4, facade.z, facade.z + 0.006));
    slitPair((o) => slits.slab(3.5 + o - 0.05, 3.5 + o + 0.05, 0.5, 4.2, hall.south, hall.south + 0.006));
    slitPair((o) => slits.slab(bay.west, bay.west + 0.006, 0.5, 3.4, bay.north - 1 + o - 0.05, bay.north - 1 + o + 0.05));
    this.group.add(slits.mesh(slit, false));

    // The light the slits and the doorway give.
    const lamp = (x: number, yy: number, z: number, levels: { day: number; dusk: number; night: number }, reach: number) => {
      const light = new PointLight(0xffffff, 1, reach, 1.6);
      light.position.set(x, yy, z);
      rig.bind(light.color, (r) => r.slitLight);
      rig.level(levels, (v) => (light.intensity = v));
      this.group.add(light);
    };
    lamp(hall.west + 0.7, 2.4, 3.0, { day: 0.6, dusk: 4, night: 6 }, 11);
    lamp(hall.west + 0.7, 2.4, -6.6, { day: 0.6, dusk: 4, night: 6 }, 11);
    lamp(bay.west + 0.8, 2.2, bay.north - 1.2, { day: 0.5, dusk: 4, night: 7 }, 9);
    lamp(0, 3.2, 8.2, { day: 1.5, dusk: 6, night: 6 }, 12);
    lamp(3.5, 2.6, hall.south + 0.8, { day: 0.3, dusk: 3, night: 7 }, 9);
    // The coffers' own light, in pools down the hall.
    const pool = (z: number) => {
      const light = new PointLight(0xffffff, 1, 16, 1.4);
      light.position.set(0, 4.3, z);
      rig.bind(light.color, (r) => r.cofferPanel);
      rig.level({ day: 9, dusk: 10, night: 4 }, (v) => (light.intensity = v));
      this.group.add(light);
    };
    [3.6, -7.2, -19.2, -31.2].forEach(pool);

    // Two cypresses at the door.
    const profile = [
      [0.0, 0], [0.26, 0.05], [0.4, 0.5], [0.46, 1.3], [0.45, 2.4], [0.38, 3.6], [0.27, 4.7], [0.14, 5.6], [0.04, 6.2], [0.0, 6.4],
    ].map(([r, h]) => new Vector2(r, h));
    const trees = new Batch();
    TREES.forEach((x, side) => {
      const crown = new LatheGeometry(profile, 40);
      // Foliage is not a turned cone: break the silhouette a little.
      const cp = crown.getAttribute('position');
      for (let i = 0; i < cp.count; i++) {
        const a = Math.atan2(cp.getZ(i), cp.getX(i));
        const h = cp.getY(i);
        const k = 1 + 0.06 * Math.sin(a * 5 + h * 3.1) + 0.04 * Math.sin(a * 11 - h * 7.3) + 0.04 * Math.sin(h * 13 + side);
        cp.setX(i, cp.getX(i) * k);
        cp.setZ(i, cp.getZ(i) * k);
      }
      crown.computeVertexNormals();
      crown.translate(x, F + 1.0, 12.3);
      const trunk = new CylinderGeometry(0.07, 0.09, 0.5, 8).toNonIndexed();
      trunk.translate(x, F + 0.9, 12.3);
      trees.add(crown.toNonIndexed()).add(trunk);
    });
    const treeMesh = trees.mesh(leaf);
    this.group.add(treeMesh);

    // A walnut desk by the far arch.
    const desk = new Batch();
    const d = PLAN.desk;
    desk.slab(d.x - 0.95, d.x + 0.95, d.top - 0.045, d.top, d.z - 0.42, d.z + 0.42);
    desk.slab(d.x - 0.9, d.x - 0.85, 0, d.top - 0.045, d.z - 0.36, d.z + 0.36);
    desk.slab(d.x + 0.85, d.x + 0.9, 0, d.top - 0.045, d.z - 0.36, d.z + 0.36);
    // The desk is yours in either world: it does not fade with the building.
    const deskWood = new MeshStandardMaterial({ roughness: 0.5 });
    rig.bind(deskWood.color, (r) => r.walnut);
    this.group.add(desk.mesh(deskWood));
    // A reading lamp's worth of light, for when the desk is all there is.
    this.deskLamp.position.set(d.x + 0.35, d.top + 0.85, d.z + 0.5);
    this.deskLamp.color.set(ui.ivory);
    this.deskLamp.intensity = 0;
    this.group.add(this.deskLamp);

    // Frames for the boards on the west wall.
    const frames = new Batch();
    this.boardCentres = PLAN.boards.map((z) => new Vector3(hall.west + 0.07, 2.15, z));
    for (const c of this.boardCentres) frames.slab(hall.west, c.x - 0.01, c.y - 0.96, c.y + 0.96, c.z - 1.66, c.z + 1.66);
    this.group.add(frames.mesh(frame));
  }

  /** 1 as built; 0 as the glasses show it. Light stays. */
  setMass(amount: number): void {
    const solid = amount > 0.999;
    for (const material of this.mass) {
      if (material.transparent === solid) {
        material.transparent = !solid;
        material.needsUpdate = true;
      }
      material.opacity = amount;
      material.depthWrite = amount > 0.5;
    }
    // In the glasses the building's own lines of light stay, drawn low, so what is on your desk leads.
    const lines = 0.22 + 0.78 * amount;
    for (const material of this.lines) {
      material.transparent = !solid;
      material.opacity = lines;
    }
    this.deskLamp.intensity = (1 - amount) * 2.6;
  }

  /** Adds another material to the mass that fades in the glasses. */
  addMass(...materials: Material[]): void {
    this.mass.push(...materials);
  }
}
