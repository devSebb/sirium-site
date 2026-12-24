import {
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PointLight,
  RingGeometry,
  Shape,
  Vector3,
  type Material,
} from 'three';
import { ui, type LightState, type LookRoles } from '../../tokens';
import type { LookRig } from '../look/LookRig';
import { fadeBoards, frameBoards } from './Boards';
import { concreteTexture, MODULE, walnutTexture } from './concrete';
import { archWall, Batch, eyedSlab, Kit, type Finishes } from './kit';
import { Atrium } from './Atrium';
import { PLAN } from './Plan';

export { PLAN };

type Levels = Record<LightState, number>;

/**
 * The headquarters: everything that is not one particular room.
 *
 * The façade with its arched door above five widening steps: the mark, built.
 * The vault behind it, low and dim. The hub, a square hall as tall as it is wide,
 * with one round eye in its roof. The colonnade, the garden and its water, the
 * end wall with its one arch onto the Orbital, and your desk beside it.
 *
 * The rooms themselves are built by their own files, from this building's materials.
 */
export class Building {
  readonly group = new Group();
  readonly finishes: Finishes;
  private readonly mass: Material[] = [];
  private readonly lines: Material[] = [];
  private readonly lamps: { light: PointLight; level: number; gain: number; priority: number }[] = [];
  private readonly ray = new Vector3();
  private readonly delta = new Vector3();
  private readonly guide = new MeshBasicMaterial();
  private readonly deskLamp = new PointLight(0xffffff, 0, 3.2, 1.7);
  private readonly maps = { wall: concreteTexture('wall', 7), floor: concreteTexture('floor', 23) };
  private amount = 1;
  readonly atrium: Atrium;

  constructor(private readonly rig: LookRig) {
    const { facade, door, hub, wall, stair, shop, garden, end } = PLAN;
    const F = PLAN.forecourt;

    // Materials. Mass fades in the glasses; light stays.
    const standard = (pick: (r: LookRoles) => string, options: object): MeshStandardMaterial => {
      const material = new MeshStandardMaterial(options);
      rig.bind(material.color, pick);
      return material;
    };
    const concrete = standard((r) => r.concreteWall, { map: this.maps.wall, roughness: .81 });
    const floor = standard((r) => r.concreteFloor, { map: this.maps.floor, roughness: .43 });
    const stone = standard((r) => r.stonePale, { map: concreteTexture('stone', 41), roughness: 0.82 });
    const frame = standard((r) => r.frame, { roughness: 0.95 });
    const brass = standard((r) => r.inlayBrass, { roughness: .31, metalness: .68 });
    const wood = walnutTexture();
    const walnut = standard((r) => r.walnut, { map: wood, roughness: .46 });
    const felt = standard((r) => r.felt, { roughness: 1 });
    // Foliage shades itself: darker than its leaf colour in the open.
    const leaf = new MeshStandardMaterial({ roughness: 1 });
    const leafTone = rig.bind(new Color(), (r) => r.leaf);
    rig.level({ day: 0.62, dusk: 0.62, night: 0.8 }, (v) => leaf.color.copy(leafTone).multiplyScalar(v));
    // Water takes the sky's colour; the land beyond the walls takes the Orbital's.
    const water = standard((r) => r.sky.mid, { roughness: 0.12 });
    const land = new MeshStandardMaterial({ roughness: 1 });
    const landTone = rig.bind(new Color(), (r) => r.sky.ground);
    rig.level({ day: 1.25, dusk: 1.1, night: 1.4 }, (v) => land.color.copy(landTone).multiplyScalar(v));
    const panel = new MeshBasicMaterial();
    const panelTone = rig.bind(new Color(), (r) => r.cofferPanel);
    rig.level({ day: 1.5, dusk: 1.25, night: 0.55 }, (v) => panel.color.copy(panelTone).multiplyScalar(v));
    this.mass.push(concrete, floor, stone, frame, brass, walnut, felt, leaf, water, land, panel);

    const slit = new MeshBasicMaterial();
    const slitTone = rig.bind(new Color(), (r) => r.slitLight);
    rig.level({ day: 1.2, dusk: 1.6, night: 1.5 }, (v) => slit.color.copy(slitTone).multiplyScalar(v));
    const light = new MeshBasicMaterial();
    const lightTone = rig.bind(new Color(), (r) => r.inlayLight);
    rig.level({ day: 0.9, dusk: 1.2, night: 1.25 }, (v) => light.color.copy(lightTone).multiplyScalar(v));
    this.lines.push(slit, light);
    this.finishes = { concrete, floor, stone, frame, brass, walnut, felt, leaf, water, land, panel, light, slit };
    frameBoards(frame, brass);

    const k = new Kit();
    const top = hub.height + wall;
    const hubN = hub.north + wall;
    const hubS = hub.south - wall;
    const hubW = hub.west - wall;
    const hubE = hub.east + wall;
    const doorArch = { at: 0, half: door.halfWidth, spring: door.spring, sill: -0.3 };

    // ---------- Outside: the land, the forecourt, the five steps ----------
    // The land. The trading floor lies under it, west of the hub.
    const tz = PLAN.trading.z;
    // It is open only under the hub's own floor, where the stair goes down through it.
    const wellN = tz + stair.half + wall;
    const wellS = tz - stair.half - wall;
    // The island sits just above sea level. Preserve the stair well over the trading pit.
    k.land.slab(-16, hub.west - wall, -1.12, F, 8, -28);
    k.land.slab(hub.west - wall, stair.head, -3.38, F, 8, wellN);
    k.land.slab(hub.west - wall, stair.head, -3.38, F, wellS, -28);
    k.land.slab(stair.head, 27.5, -3.38, F, 8, -28);
    k.land.slab(-7, 34.65, -3.38, F, -28, -47.9);
    k.land.slab(3.8, 52.4, -3.38, F, -47.9, -66.1);
    k.land.slab(4.6, 26.7, -3.38, F, -66, -71);
    k.land.slab(-27, 27, -3.38, -1.22, 8, 52);

    // Garden walls either side of the inner door.
    k.concrete.slab(-10.6, -facade.halfWidth, F, 5.55, 8.6, 9.2);
    k.concrete.slab(facade.halfWidth, garden.east + wall, F, 5.55, 8.6, 9.2);

    // ---------- The façade, and the vault behind it ----------
    const front = new Mesh(archWall('x', -facade.halfWidth, facade.halfWidth, F, facade.top, facade.back, facade.front - facade.back, [doorArch]), concrete);
    const dim = this.shade({ day: 0.52, dusk: 0.5, night: 0.62 });
    const vault = new Mesh(
      archWall('x', -facade.halfWidth, facade.halfWidth, F, PLAN.vestibule.top, hub.north, facade.back - hub.north, [doorArch]),
      dim.concrete,
    );
    k.floor.slab(-door.halfWidth, door.halfWidth, -0.3, 0, facade.front, hubN);
    k.slits('x', -door.halfWidth, 7.3, 0.4, 2.3, 1, 0.08, 0.34);
    k.slits('x', door.halfWidth, 7.3, 0.4, 2.3, -1, 0.08, 0.34);
    k.slits('x', -door.halfWidth, 5.1, 0.4, 2.3, 1, 0.08, 0.34);
    k.slits('x', door.halfWidth, 5.1, 0.4, 2.3, -1, 0.08, 0.34);

    // ---------- The hub ----------
    // North wall, round the vault.
    k.concrete.slab(hubW, -facade.halfWidth, F, top, hub.north, hubN);
    k.concrete.slab(facade.halfWidth, hubE, F, top, hub.north, hubN);
    k.concrete.slab(-facade.halfWidth, facade.halfWidth, PLAN.vestibule.top, top, hub.north, hubN);
    // West wall. The stair to the trading floor goes down under it, so there it stops below the floor.
    const well = stair.half;
    k.concrete.slab(hubW, hub.west, F, top, hub.north, tz + well);
    k.concrete.slab(hubW, hub.west, F, top, tz - well, hubS);
    k.concrete.slab(hubW, hub.west, -1.2, top, tz - well, tz + well);
    // South wall, round the way to the shop.
    const sl = shop.arch.half + 0.9;
    k.concrete.slab(hubW, -sl, F, top, hubS, hub.south);
    k.concrete.slab(sl, hub.east + hub.pier, F, top, hubS, hub.south);
    k.concrete.slab(-sl, sl, shop.arch.top, top, hubS, hub.south);
    const south = new Mesh(
      archWall('x', -sl, sl, F, shop.arch.top, hub.south, shop.north - hub.south, [{ at: 0, half: shop.arch.half, spring: shop.arch.spring, sill: -0.3 }]),
      dim.concrete,
    );
    k.floor.slab(-shop.arch.half, shop.arch.half, -0.3, 0, hubS, shop.north);
    // East: a colonnade of five openings, and the wall it carries.
    const bay = (hub.north - hub.south) / 5;
    for (let i = 0; i <= 5; i++) {
      const z = hub.north - bay * i;
      k.concrete.slab(hub.east, hub.east + hub.pier, 0, hub.colonnade, z - hub.pier / 2, z + hub.pier / 2);
    }
    k.concrete.slab(hub.east, hub.east + hub.pier, hub.colonnade, hub.colonnade + 0.6, hubN, hubS);
    k.concrete.slab(hub.east, hubE, hub.colonnade + 0.6, top, hubN, hubS);
    // The roof and its eye, with a curb round the opening.
    k.concrete.add(eyedSlab(hubW, hubE, hubN, hubS, hub.height, wall, hub.x, hub.z, hub.eye));
    k.concrete.add(annulus(hub.x, hub.z, hub.eye, hub.eye + 0.4, hub.height - 0.7, hub.height));
    k.panel.add(eyedSlab(hub.west, hub.east, hub.north, hub.south, hub.height - 0.03, 0.02, hub.x, hub.z, hub.eye + 0.4));
    // Coffers: beams on the module, stopped short of the eye.
    const clear = (x: number, z: number): boolean => Math.hypot(x - hub.x, z - hub.z) > hub.eye + 0.2;
    for (let i = 1; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        const a = hub.west + MODULE * i;
        const b0 = hub.south + MODULE * j;
        if (clear(a, b0) && clear(a, b0 + MODULE)) k.concrete.slab(a - 0.15, a + 0.15, hub.height - 0.7, hub.height, b0, b0 + MODULE);
        const c = hub.south + MODULE * i;
        const d0 = hub.west + MODULE * j;
        if (clear(d0, c) && clear(d0 + MODULE, c)) k.concrete.slab(d0, d0 + MODULE, hub.height - 0.7, hub.height, c - 0.15, c + 0.15);
      }
    }
    // The floor, open where the stair goes down.
    k.floor.slab(stair.head, hub.east + hub.pier, -0.3, 0, hubN, hubS);
    k.floor.slab(hubW, stair.head, -0.3, 0, hubN, tz + well);
    k.floor.slab(hubW, stair.head, -0.3, 0, tz - well, hubS);
    // Brass on the module, light along the two ways through, and a ring where the eye looks down.
    const y = 0.004;
    for (let i = 1; i < 8; i++) {
      const x = hub.west + MODULE * i;
      const z = hub.south + MODULE * i;
      // A line stops at the stair and goes on beyond it.
      if (x < stair.head) {
        k.brass.slab(x - 0.015, x + 0.015, 0, y, hub.north, tz + well);
        k.brass.slab(x - 0.015, x + 0.015, 0, y, tz - well, hub.south);
      } else k.brass.slab(x - 0.015, x + 0.015, 0, y, hub.north, hub.south);
      k.brass.slab(Math.abs(z - tz) < well ? stair.head : hub.west, hub.east, 0, y, z - 0.015, z + 0.015);
    }
    k.light.slab(0.022, 0.03, 0, y, facade.front, shop.north);
    k.light.slab(stair.head, hub.east, 0, y, hub.z + 0.022, hub.z + 0.03);
    const ring = (r0: number, r1: number): RingGeometry => {
      const g = new RingGeometry(r0, r1, 96);
      g.rotateX(-Math.PI / 2);
      g.translate(hub.x, y + 0.001, hub.z);
      return g;
    };
    k.brass.add(ring(hub.eye - 0.02, hub.eye + 0.02));
    k.light.add(ring(hub.eye + 0.045, hub.eye + 0.055));
    // Tall slits, in pairs, on the three solid walls.
    for (const x of [-5.4, 5.4]) {
      k.slits('z', hub.north, x, 1.2, 13.2, -1, 0.12, 0.5);
      k.slits('z', hub.south, x, 1.2, 13.2, 1, 0.12, 0.5);
    }
    for (const z of [hub.z + 7.6, hub.z - 7.6]) k.slits('x', hub.west, z, 1.2, 13.2, 1, 0.12, 0.5);
    for (const z of [hub.z + 4.8, hub.z - 4.8]) k.slits('x', hub.east, z, 9, 15, -1, 0.12, 0.5);

    // ---------- The garden ----------
    const gE = garden.east;
    k.floor.slab(hub.east + hub.pier, gE + 0.3, -0.3, 0, garden.north, hubS);
    k.floor.slab(sl, gE + 0.3, -0.3, 0, hubS, shop.north + wall);
    k.floor.slab(shop.east + 1.2, gE + 0.3, -0.3, 0, shop.north + wall, -30.4);
    k.floor.slab(shop.east + 1.2, gE, -0.3, 0, -30.4, shop.south - wall);
    k.floor.slab(shop.east + wall, gE, -0.3, 0, shop.south - wall, end.z - wall);
    k.floor.slab(shop.east + wall, gE + wall, -0.3, 0, end.z - wall, end.balcony - 0.3);
    // Parapets: the garden's east edge, its west edge past the shop, and the balcony.
    k.concrete.slab(gE, gE + 0.3, -0.3, 0.95, garden.north, -30.4);
    k.concrete.slab(gE, gE + 0.3, -0.3, 0.95, -61.6, end.z);
    k.concrete.slab(shop.east + wall, shop.east + wall + 0.3, -0.3, 0.95, shop.south - wall, end.z);
    k.concrete.slab(shop.east + wall, gE + wall, -0.3, 0.95, end.balcony - 0.3, end.balcony);
    k.concrete.slab(shop.east + wall, shop.east + wall + 0.3, -0.3, 0.95, end.z - wall, end.balcony);
    k.concrete.slab(gE + 0.3, gE + wall, -0.3, 0.95, end.z - wall, end.balcony);
    // Water, in a stone rim, where the hub looks out; and a smaller pool to the south.
    const pool = (x0: number, x1: number, z0: number, z1: number): void => {
      k.water.slab(x0, x1, 0, 0.16, z0, z1);
      k.stone.slab(x0 - 0.3, x1 + 0.3, 0, 0.26, z0, z0 + 0.3);
      k.stone.slab(x0 - 0.3, x1 + 0.3, 0, 0.26, z1 - 0.3, z1);
      k.stone.slab(x0 - 0.3, x0, 0, 0.26, z1, z0);
      k.stone.slab(x1, x1 + 0.3, 0, 0.26, z1, z0);
    };
    pool(14.4, 21.6, 1.6, -14.4);
    pool(8.2, 13, -47, -58);
    // Cypresses in the garden, each in its planter.
    const trees: [number, number][] = [[12.3, 5.6], [23.7, 5.6], [23.7, -19.4], [23.7, -25], [7.2, -22.4], [7.2, -48.6], [10.6, -63.4]];
    trees.forEach(([x, z]) => {
      k.concrete.slab(x - 0.7, x + 0.7, 0, 0.5, z - 0.7, z + 0.7);
    });

    // ---------- The south end: one arch onto the Orbital ----------
    const last = new Mesh(
      archWall('x', shop.east + wall, gE + wall, F, end.top, end.z, -wall, [{ at: end.x, half: end.arch.half, spring: end.arch.spring, sill: -0.3 }]),
      concrete,
    );
    k.slits('z', end.z, end.x + 3.5, 0.5, 4.2, 1);
    k.brass.slab(end.x - 0.015, end.x + 0.015, 0, y, end.z + 9, end.balcony);
    this.group.add(new Batch().slab(end.x + 0.022, end.x + 0.03, 0, y, end.z + 9, end.balcony).mesh(this.guide, false));

    for (const mesh of [front, vault, south, last]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    k.into(this.group, this.finishes);

    this.atrium = new Atrium(rig, this);

    // ---------- Light the architecture gives ----------
    this.lamp(0, 3.2, 8.2, 'slitLight', { day: 5.5, dusk: 6, night: 6 }, 12);
    this.lamp(hub.x, 12.5, hub.z, 'cofferPanel', { day: 27, dusk: 33, night: 22 }, 30);
    this.lamp(hub.west + 1, 4, hub.z + 7.6, 'slitLight', { day: 0.6, dusk: 5, night: 8 }, 13);
    this.lamp(hub.west + 1, 4, hub.z - 7.6, 'slitLight', { day: 0.6, dusk: 5, night: 8 }, 13);
    this.lamp(end.x + 3.5, 2.6, end.z + 0.8, 'slitLight', { day: 0.3, dusk: 3, night: 7 }, 9);

    // A walnut desk by the last arch. It is yours in either world: it does not fade with the building.
    const desk = new Batch();
    const d = PLAN.desk;
    desk.slab(d.x - 0.95, d.x + 0.95, d.top - 0.045, d.top, d.z - 0.42, d.z + 0.42);
    desk.slab(d.x - 0.9, d.x - 0.85, 0, d.top - 0.045, d.z - 0.36, d.z + 0.36);
    desk.slab(d.x + 0.85, d.x + 0.9, 0, d.top - 0.045, d.z - 0.36, d.z + 0.36);
    const trim = new Batch();
    for (const dx of [-.875, .875]) {
      const x = d.x + dx;
      trim.slab(x - .032, x + .032, .025, .072, d.z - .364, d.z + .364);
      for (let i = 0; i < 17; i++) {
        const z = d.z - .32 + .04 * i;
        desk.slab(x - .029, x + .029, .078, d.top - .056, z, z + .018);
      }
    }
    desk.slab(d.x - .845, d.x + .845, .545, .696, d.z - .347, d.z - .25);
    trim.slab(d.x - .948, d.x + .948, d.top - .052, d.top - .045, d.z - .418, d.z + .418);
    this.group.add(trim.mesh(new MeshStandardMaterial({ color: ui.brass, roughness: .3, metalness: .61 })));
    const deskWood = new MeshStandardMaterial({ map: wood, roughness: .38 });
    rig.bind(deskWood.color, (r) => r.walnut);
    this.group.add(desk.mesh(deskWood));
    // A reading lamp's worth of light, for when the desk is all there is.
    this.deskLamp.position.set(d.x + 0.35, d.top + 0.85, d.z + 0.5);
    this.deskLamp.color.set(ui.ivory);
    this.group.add(this.deskLamp);
  }

  /** Keep the point-light count constant across views to avoid recompiling material shaders.
   * Rank by distance to the visible part of the camera path, with extra range for tall coffers. */
  lightWalk(eye: Vector3, subject: Vector3): void {
    const ray = this.ray.subVectors(subject, eye);
    const reach = Math.max(.001, ray.lengthSq());
    for (const entry of this.lamps) {
      const relative = this.delta.subVectors(entry.light.position, eye);
      const along = Math.max(0, Math.min(1, relative.dot(ray) / reach));
      entry.priority = relative.addScaledVector(ray, -along).length() - entry.light.distance * .55;
    }
    this.lamps.sort((a,b) => a.priority - b.priority);
    for (let i = 0; i < this.lamps.length; i++) this.lamps[i].light.visible = i < 7;
  }

  setDesk(progress: number): void {
    this.deskLamp.intensity = progress * 2.6;
    this.guide.color.copy((this.finishes.light as MeshBasicMaterial).color).multiplyScalar(1 - .97 * progress);
  }

  /** The same concrete and floor, darker: for a room, or a way in, that keeps its own light. */
  shade(levels: Levels): { concrete: MeshStandardMaterial; floor: MeshStandardMaterial } {
    const make = (pick: (r: LookRoles) => string, options: object): MeshStandardMaterial => {
      const material = new MeshStandardMaterial(options);
      const tone = this.rig.bind(new Color(), pick);
      this.rig.level(levels, (v) => material.color.copy(tone).multiplyScalar(v));
      return material;
    };
    const concrete = make((r) => r.concreteWall, { map: this.maps.wall, roughness: .81 });
    const floor = make((r) => r.concreteFloor, { map: this.maps.floor, roughness: .43 });
    this.mass.push(concrete, floor);
    return { concrete, floor };
  }

  /** A light the architecture gives: from a slit, a coffer, an inlay. It goes out with the building in the glasses. */
  lamp(x: number, y: number, z: number, tone: 'slitLight' | 'cofferPanel' | 'inlayLight', levels: Levels, reach: number): PointLight {
    const light = new PointLight(0xffffff, 1, reach, 1.5);
    light.position.set(x, y, z);
    const entry = { light, level: 1, gain: 1, priority: 0 };
    this.rig.bind(light.color, (r) => r[tone]);
    this.rig.level(levels, (v) => {
      entry.level = v;
      light.intensity = v * entry.gain * this.amount;
    });
    this.lamps.push(entry);
    this.group.add(light);
    return light;
  }

  /** Turns one of those lights up or down from its hour's level: a room whose own lights come on. */
  dim(light: PointLight, gain: number): void {
    const entry = this.lamps.find((lamp) => lamp.light === light);
    if (!entry || entry.gain === gain) return;
    entry.gain = gain;
    light.intensity = entry.level * gain * this.amount;
  }

  /** 1 as built; 0 as the glasses show it. Light stays. */
  setMass(amount: number): void {
    this.amount = amount;
    this.atrium.setMass(amount);
    const solid = amount > 0.999;
    for (const material of this.mass) {
      if (material.transparent === solid) {
        material.transparent = !solid;
        material.needsUpdate = true;
      }
      material.visible = amount > .001;
      material.opacity = amount;
      material.depthWrite = amount > 0.5;
    }
    // Fade the distant strips completely so they never cross the desk instruments.
    for (const material of this.lines) {
      material.transparent = !solid;
      material.visible = amount > .001;
      material.opacity = amount;
      material.depthWrite = amount > 0.5;
    }
    for (const lamp of this.lamps) lamp.light.intensity = lamp.level * lamp.gain * amount;
    fadeBoards(amount);
    this.deskLamp.intensity = (1 - amount) * 2.6;
  }

  /** Adds materials to the mass that fades in the glasses. */
  addMass(...materials: Material[]): void {
    this.mass.push(...materials);
  }

  /** Architectural lights fade with the building as the desk takes over. */
  addLines(...materials: Material[]): void {
    this.lines.push(...materials);
  }
}

/** A flat ring of concrete: the curb round the eye. */
function annulus(x: number, z: number, r0: number, r1: number, y0: number, y1: number): ExtrudeGeometry {
  const shape = new Shape();
  shape.absarc(x, -z, r1, 0, Math.PI * 2, false);
  const hole = new Path();
  hole.absarc(x, -z, r0, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 48 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y0, 0);
  return geometry;
}
