import { Group, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Relief } from '../instruments/Relief';
import { Ticker } from '../instruments/Ticker';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { Display, TRADING } from './Displays';
import { Bounce } from './Joinery';
import { Kit, Sign } from './kit';
import { PLAN } from './Plan';

/**
 * The trading floor.
 *
 * Under the ground, west of the hub: a stair goes down through the hub's floor and under its wall.
 * A square room with no window, stepped in three tiers round one table, the way a
 * trading pit steps down so that everyone sees everyone. The table is the market
 * as land; a band of figures runs right round the walls above it.
 * Those two give the room all the light it has.
 */
const { trading: tf, hub, stair, wall } = PLAN;
/** The level of the gallery you arrive on. */
const L = tf.level;
/** Where the stair starts, in the hub's floor. */
const HEAD = stair.head;

export class TradingFloor {
  readonly group = new Group();
  readonly relief: Relief;
  readonly ticker: Ticker;
  /** Where the market meets your line, in the world. */
  readonly crossing = new Vector3();
  /** Where agents work; where a raised one settles; what the Steward looks at. */
  readonly posts: Vector3[];
  readonly raised: Vector3;
  readonly focus: Vector3;
  private readonly displays: Display[] = [];
  private readonly sign: Sign;
  private mass = 1;
  private readonly bounce: Bounce;

  constructor(rig: LookRig, building: Building) {
    const k = new Kit();
    const bounce = this.bounce = new Bounce(rig);
    const dark = building.shade({ day: 0.23, dusk: 0.23, night: 0.48 });
    const { x, z, half, height } = tf;
    const out = half + wall;
    const ceiling = L + height;
    const roof = ceiling + 0.3;
    const pit = L - tf.tiers * tf.drop;
    const base = pit - 0.3;
    const pass = stair.half;
    const lintel = L + 3;

    // ---------- The stair down from the hub ----------
    for (let i = 0; i < stair.steps; i++) {
      const top = -(i + 1) * stair.rise;
      const from = HEAD - i * stair.tread;
      k.floor.slab(from - stair.tread, from, top - 0.6, top, z - pass, z + pass);
      // Each tread's edge is a line of light: the stair shows you the way down.
      k.light.slab(from - 0.012, from, top + 0.001, top + 0.005, z - pass + 0.1, z + pass - 0.1);
    }
    // In the hub the stair is an opening in the floor, with a low wall down each side and brass to hold.
    const rail = new Kit();
    const under = hub.west - wall;
    for (const side of [-1, 1]) {
      rail.concrete.slab(hub.west, HEAD, -0.3, 0.9, z + side * pass, z + side * (pass + 0.3));
      rail.brass.slab(hub.west, HEAD, 0.9, 0.93, z + side * (pass + 0.12), z + side * (pass + 0.18));
      // Below the floor, and on under the ground: its walls.
      k.concrete.slab(hub.west, HEAD, base, -0.3, z + side * pass, z + side * (pass + wall));
      k.concrete.slab(under, hub.west, base, -0.3, z + side * pass, z + side * (pass + wall));
      k.concrete.slab(x + half + wall, under, base, -1.15, z + side * pass, z + side * (pass + wall));
    }
    rail.into(this.group, building.finishes);
    // Past the hub's wall the roof steps down with the stair: two soffits, the second lower than the first.
    const foot = x + half;
    const run = (under - foot) / 2;
    for (let i = 0; i < 2; i++) {
      const soffit = -1.4 - i * 1.2;
      const from = under - i * run;
      k.concrete.slab(from - run, from, soffit, soffit + 0.25, z - pass, z + pass);
    }

    // ---------- The room ----------
    // Four walls, the east one round the foot of the stair, and a flat roof under the land.
    k.concrete.slab(x - out, x + out, base, roof, z + half, z + out);
    k.concrete.slab(x - out, x + out, base, roof, z - out, z - half);
    k.concrete.slab(x - out, x - half, base, roof, z - half, z + half);
    k.concrete.slab(foot, foot + wall, base, roof, z + pass, z + half);
    k.concrete.slab(foot, foot + wall, base, roof, z - half, z - pass);
    k.concrete.slab(foot, foot + wall, lintel, roof, z - pass, z + pass);
    k.concrete.slab(x - out, x + out, ceiling, roof, z - out, z + out);
    // Dark coffers: beams on the module, and no light in them.
    for (let i = 1; i < 6; i++) {
      const o = -half + i * 2.4;
      k.concrete.slab(x + o - 0.12, x + o + 0.12, ceiling - 0.45, ceiling, z - half, z + half);
      k.concrete.slab(x - half, x + half, ceiling - 0.45, ceiling, z + o - 0.12, z + o + 0.12);
    }

    // The floor: a gallery at the level you arrive on, then three tiers down to the pit.
    let outer: number = half;
    for (let tier = 0; tier <= tf.tiers; tier++) {
      const y = L - tier * tf.drop;
      const inner = tier === tf.tiers ? 0 : outer - tf.tread;
      if (inner > 0) {
        k.floor.ring(x, z, outer, inner, base, y);
        // A line of light along each edge you could step off.
        for (const side of [-1, 1]) {
          k.light.slab(x - inner, x + inner, y - 0.05, y - 0.035, z + side * inner, z + side * (inner - 0.006));
          k.light.slab(x + side * inner, x + side * (inner - 0.006), y - 0.05, y - 0.035, z - inner, z + inner);
        }
        // On the way in, one more step against each riser.
        k.stone.slab(x + inner - 0.5, x + inner, y - tf.drop, y - tf.drop / 2, z - 0.95, z + 0.95);
      } else {
        k.floor.slab(x - outer, x + outer, base, y, z - outer, z + outer);
      }
      outer = inner;
    }

    // Walnut stalls follow the upper gallery, leaving the central stair clear.
    // Low segmented seats catch light from the pin field.
    for (const side of [-1, 1]) {
      const end = z + side * (half - 0.44);
      const edge = x + side * (half - 0.44);
      for (const wing of [-1, 1]) {
        const u = x + wing * 3.9;
        const v = z + wing * 3.9;
        k.frame.slab(u - 1.88, u + 1.88, L, L + 0.3, end - 0.25, end + 0.25);
        k.frame.slab(edge - 0.25, edge + 0.25, L, L + 0.3, v - 1.88, v + 1.88);
        k.walnut.slab(u - 2, u + 2, L + 0.3, L + 0.36, end - 0.34, end + 0.34);
        k.walnut.slab(edge - 0.34, edge + 0.34, L + 0.3, L + 0.36, v - 2, v + 2);
        for (let i = -2; i <= 2; i++) {
          const m = i * 0.79;
          k.felt.add(new RoundedBoxGeometry(.77, .099, .62, 1, .041).translate(u + m, L + .406, end));
          k.felt.add(new RoundedBoxGeometry(.62, .099, .77, 1, .041).translate(edge, L + .406, v + m));
        }
        k.brass.slab(u - 1.89, u + 1.89, L + .26, L + .28, end - .255, end + .255);
        k.brass.slab(edge - .255, edge + .255, L + .26, L + .28, v - 1.89, v + 1.89);
        // Deep, narrow acoustic battens on each side of the wall screens.
        for (let i = 0; i < 9; i++) {
          const a = wing * (4.58 + i * 0.19);
          k.walnut.slab(x + a, x + a + 0.08, L, L + tf.band - 0.15, end + side * 0.44, end + side * 0.26);
          k.walnut.slab(edge + side * 0.44, edge + side * 0.26, L, L + tf.band - 0.15, z + a, z + a + 0.08);
        }
        bounce.stamp(u, L + 0.008, end, 7, 2.3, -0.96);
        bounce.stamp(edge, L + 0.008, v, 2.3, 7, -0.96);
      }
      const at = z + side * (half - 0.01);
      k.slits('z', at, x + 2.4, L + 0.65, L + 2.65, -side, 0.048, 0.19);
      bounce.stamp(x + 2.4, L + 1.64, at, 2.1, 3.5, 0.24, side > 0 ? Math.PI : 0);
      for (const wing of [-1, 1]) {
        const z0 = z + wing * 3.1;
        const face = x + side * (half - 0.01);
        k.slits('x', face, z0, L + 0.65, L + 2.65, -side, 0.048, 0.19);
        bounce.stamp(face, L + 1.64, z0, 2.1, 3.5, 0.24, -side * Math.PI / 2);
      }
    }

    // The table the market stands on.
    const t = tf.table;
    const top = pit + 0.9;
    k.frame.slab(x - t + 0.3, x + t - 0.3, pit, top - 0.14, z - t + 0.3, z + t - 0.3);
    k.brass.ring(x, z, t - 0.28, t - 0.31, pit + 0.06, pit + 0.095);
    k.frame.slab(x - t, x + t, top - 0.14, top - 0.04, z - t, z + t);
    k.light.ring(x, z, t + 0.002, t, top - 0.09, top - 0.078);
    bounce.stamp(x, pit + 0.008, z, 7.1, 7.1, -0.92);
    // Brass divisions along both sides of the day, one per column of pins.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 38; i++) {
        const u = x + ((i + 0.5) / 38 - 0.5) * 3.7;
        const length = i % 5 === 0 ? 0.095 : 0.043;
        k.brass.slab(u - 0.006, u + 0.006, top, top + 0.004, z + side * 1.89, z + side * (1.89 + length));
      }
    }
    k.walnut.slab(x - t - 0.05, x + t + 0.05, top - 0.04, top, z - t - 0.05, z + t + 0.05);
    k.brass.ring(x, z, t + 0.05, t + 0.03, top, top + 0.004);
    this.relief = new Relief(rig, t * 2 - 0.3, 38, 1.05, building.finishes.brass);
    this.relief.group.position.set(x, top + 0.004, z);
    this.group.add(this.relief.group);

    // The band of figures, with brass above and below it.
    const band = L + tf.band;
    this.ticker = new Ticker(x, z, half, band, band + 0.6);
    this.group.add(this.ticker.group);
    k.brass.ring(x, z, half - 0.001, half - 0.035, band - 0.06, band);
    k.brass.ring(x, z, half - 0.001, half - 0.035, band + 0.6, band + 0.66);

    // Charts on the walls, for reading closely: the day's candles opposite the stair, and one board each side.
    const at = L + 1.85;
    const main = new Display(TRADING.main[0], 'working', 3.84, 1280, 720, 1.25, TRADING.main[1]);
    main.mesh.position.set(x - half + 0.07, at, z);
    main.mesh.rotation.y = Math.PI / 2;
    k.frame.slab(x - half, x - half + 0.06, at - 1.14, at + 1.14, z - 1.98, z + 1.98);
    const north = new Display(TRADING.north[0], 'working', 2.4, 960, 720, 1, TRADING.north[1]);
    north.mesh.position.set(x - 2.4, at, z + half - 0.07);
    north.mesh.rotation.y = Math.PI;
    k.frame.slab(x - 3.66, x - 1.14, at - 0.96, at + 0.96, z + half - 0.06, z + half);
    const south = new Display(TRADING.south[0], 'working', 2.4, 960, 720, 1, TRADING.south[1]);
    south.mesh.position.set(x - 2.4, at, z - half + 0.07);
    k.frame.slab(x - 3.66, x - 1.14, at - 0.96, at + 0.96, z - half, z - half + 0.06);
    this.displays.push(main, north, south);
    this.group.add(main.mesh, north.mesh, south.mesh);

    k.into(this.group, building.finishes, dark);
    bounce.into(this.group);

    // Its name, over the arch in the hub.
    this.sign = new Sign('Trading', 2.4, hub.west + 0.012, 3.93, z, Math.PI / 2).lit(rig);
    this.group.add(this.sign.mesh);

    // The room's light is the table's and the band's; the stair has a little of its own.
    building.lamp(x, top + 1.5, z, 'inlayLight', { day: 26, dusk: 26, night: 22 }, 13);
    building.lamp(x, band - 0.4, z, 'inlayLight', { day: 12, dusk: 12, night: 10 }, 12);
    building.lamp(under - 1.6, -2.6, z, 'inlayLight', { day: 5, dusk: 5, night: 5 }, 8);

    this.crossing.copy(this.relief.crossing).add(this.relief.group.position);
    this.posts = [
      this.crossing.clone().setY(this.crossing.y + 0.56),
      this.relief.watch.clone().add(this.relief.group.position),
      new Vector3(x - half + 0.3, at + 1.3, z - 1.7),
    ];
    this.raised = new Vector3(x + 1.1, top + 0.95, z - 1.5);
    this.focus = new Vector3(x, top + 0.5, z);
  }

  /** How far you have come through the room: the day advances on the table, and the band runs. */
  set(progress: number): void {
    this.relief.set(progress);
    this.ticker.set(progress);
  }

  /** True once the market has come up through your line. */
  get crossed(): boolean {
    return this.relief.crossed;
  }

  setMass(mass: number): void {
    if (mass === this.mass) return;
    this.mass = mass;
    this.bounce.set(mass);
    const lines = 0.22 + 0.78 * mass;
    this.relief.setOpacity(lines);
    this.ticker.setOpacity(lines);
    this.sign.material.opacity = lines;
    for (const display of this.displays) display.setOpacity(lines);
  }

  draw(): void {
    this.ticker.draw();
    this.sign.draw();
    for (const display of this.displays) display.draw();
  }
}
