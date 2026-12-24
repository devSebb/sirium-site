import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, PlaneGeometry, RingGeometry, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type PointLight } from 'three';
import { lerp } from '../../math';
import type { LookRig } from '../look/LookRig';
import { Board, type BoardContent } from './Boards';
import type { Building } from './Building';
import { Bounce, dial, reeded } from './Joinery';
import { archWall, Kit, Sign } from './kit';
import { HALL, PLAN } from './Plan';

/**
 * More doors.
 *
 * Along the east side of the garden, a row of arches. You do not go into these;
 * you pass them, and each gives itself away at a glance: a hull on a slipway,
 * a wall that is all light, stacks with one drawer drawn out, a ring of standing stones.
 * The last arch has no room behind it. Its bay runs straight through, to a hall that goes
 * back three times as far as the others and stands half as tall again, with nothing in it.
 * That one is yours.
 */
const { doors, wall } = PLAN;
const X0 = doors.face + wall;
const X1 = doors.back;
const NORTH = doors.rooms[0] + doors.inside + 0.9;
const SOUTH = doors.rooms[doors.rooms.length - 1] - doors.inside - 0.9;

export const RELEASE_WAITING: BoardContent = {
  title: 'Release 2.4',
  state: 'waiting',
  lead: { label: 'Checks passed', value: '12 / 12' },
  rows: [
    { label: 'Built', value: '03:40' },
    { label: 'Ships on', value: 'Your word' },
  ],
};
export const RELEASE_SHIPPING: BoardContent = {
  title: 'Release 2.4',
  state: 'working',
  lead: { label: 'Shipping', value: '3 of 5' },
  rows: [
    { label: 'Approved', value: 'By you' },
    { label: 'Agents on it', value: '3' },
  ],
};

/** Turns a shell inside out, so its inner face is the one that shows. */
function inside(geometry: BufferGeometry): BufferGeometry {
  const index = geometry.getIndex()!;
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 2));
    index.setX(i + 2, a);
  }
  return geometry;
}

export class Doors {
  readonly group = new Group();
  /** Engineering's board: the release that waits for your word. */
  readonly release = new Board(RELEASE_WAITING, 3.0, true);
  /** Where an agent keeps each room, just inside its arch. */
  readonly posts: Vector3[];
  private readonly signs: Sign[] = [];
  private readonly light: PointLight;
  private mass = 1;
  private readonly bounce: Bounce;

  constructor(rig: LookRig, private readonly building: Building) {
    const k = new Kit();
    const bounce = this.bounce = new Bounce(rig);
    const top = doors.height + wall;
    const [engineering, studio, memory, clients, yours] = doors.rooms;

    // The wing: one long front with five arches, and a wall between each room and the next.
    const front = new Mesh(
      archWall(
        'z',
        SOUTH,
        NORTH,
        -0.3,
        top,
        doors.face,
        wall,
        doors.rooms.map((at) => ({ at, half: doors.arch.half, spring: doors.arch.spring, sill: -0.15 })),
      ),
      building.finishes.concrete,
    );
    front.castShadow = front.receiveShadow = true;
    this.group.add(front);
    k.concrete.slab(X1, X1 + wall, -0.3, top, HALL.north + wall, NORTH);
    k.concrete.slab(X0, X1, -0.3, top, NORTH - 0.9, NORTH);
    k.concrete.slab(X0, X1, -0.3, top, SOUTH, SOUTH + 0.9);
    for (let i = 0; i < doors.rooms.length - 1; i++) {
      const z = (doors.rooms[i] + doors.rooms[i + 1]) / 2;
      k.concrete.slab(X0, X1, -0.3, top, z - 0.3, z + 0.3);
    }
    k.concrete.slab(doors.face, X1, doors.height, top, SOUTH, NORTH);
    k.floor.slab(doors.face, X1 + wall, -0.3, 0, SOUTH, NORTH);
    for (const c of doors.rooms) {
      // A narrow metal return at each portal, and reflected light on the stone sill.
      const { half, spring } = doors.arch;
      const face = doors.face - 0.008;
      k.brass.add(new RingGeometry(half, half + 0.05, 64, 1, 0, Math.PI).rotateY(-Math.PI / 2).translate(face, spring, c));
      for (const side of [-1, 1]) {
        k.brass.slab(face, doors.face, 0, spring, c + side * half, c + side * (half + 0.05));
        k.walnut.slab(X0, X1, 0, 0.14, c + side * doors.inside, c + side * (doors.inside - 0.04));
      }
      bounce.stamp(doors.face + 1.1, 0.006, c, 3.8, 4.6, 0.12);
      // A threshold in brass, and a light in the ceiling: each room is lit from above.
      k.brass.slab(doors.face + 0.28, doors.face + 0.32, 0, 0.004, c - doors.arch.half, c + doors.arch.half);
      k.panel.slab(X0 + 1.2, X1 - 1.2, doors.height - 0.03, doors.height - 0.01, c - 1.7, c + 1.7);
    }
    for (const c of [engineering, clients]) {
      k.slits('x', X1, c - 2.25, 0.6, 6.2, -1);
      k.slits('x', X1, c + 2.25, 0.6, 6.2, -1);
      for (const side of [-1, 1]) bounce.stamp(X1 - 0.005, 3.4, c + side * 2.25, 2.6, 6.8, 0.36, -Math.PI / 2);
    }

    // Engineering: a hull on a slipway under a gantry, and the board that says it waits for you.
    {
      const c = engineering;
      const hull = new CapsuleGeometry(0.55, 3.2, 10, 28);
      hull.rotateZ(Math.PI / 2);
      hull.translate(30.0, 1.4, c);
      k.stone.add(hull);
      // A fan of swept blades nests inside the compression rings at the nose.
      for (const [radius, tube] of [[0.535, 0.034], [0.451, 0.022], [0.171, 0.018]]) {
        k.brass.add(new TorusGeometry(radius, tube, 6, 48).rotateY(Math.PI / 2).translate(27.78, 1.4, c));
      }
      k.frame.add(new CylinderGeometry(0.51, 0.51, 0.45, 48).rotateZ(Math.PI / 2).translate(28.02, 1.4, c));
      k.light.add(new RingGeometry(0.39, 0.417, 64).rotateY(-Math.PI / 2).translate(27.79, 1.4, c));
      for (let blade = 0; blade < 18; blade++) {
        k.stone.add(new BoxGeometry(0.028, 0.31, 0.076)
          .rotateY(0.6).rotateX(-0.27).translate(0, 0.308, 0).rotateX(blade * Math.PI / 9).translate(27.748, 1.4, c));
      }
      k.brass.add(new SphereGeometry(0.148, 20, 10).translate(27.77, 1.4, c));
      bounce.stamp(29.6, 0.006, c, 6.4, 3.2, -0.97);
      for (const x of [28.8, 29.6, 30.4, 31.2]) {
        const rib = new TorusGeometry(0.565, 0.016, 8, 40);
        rib.rotateY(Math.PI / 2);
        rib.translate(x, 1.4, c);
        k.brass.add(rib);
      }
      for (const x of [29.0, 31.0]) k.concrete.slab(x - 0.2, x + 0.2, 0, 0.92, c - 0.75, c + 0.75);
      for (const side of [-1, 1]) {
        k.frame.slab(29.9, 30.1, 0, 4.5, c + side * 2.2 - 0.1, c + side * 2.2 + 0.1);
        k.light.slab(28.5, 31.5, 1.39, 1.41, c + side * 0.552, c + side * 0.556);
      }
      k.frame.slab(29.85, 30.15, 4.5, 4.75, c - 2.35, c + 2.35);
      for (const side of [-1, 1]) {
        const z = c + side * 0.7;
        k.frame.slab(27.8, 32.2, 0, 0.09, z - 0.14, z + 0.14);
        k.brass.slab(27.8, 32.2, 0.09, 0.112, z - 0.08, z + 0.08);
      }
      // Keep the gantry clear of the release board.
      for (const side of [-1, 1]) {
        const z = c + side * 1.45;
        k.brass.slab(29.99, 30.01, 1.4, 4.5, z - 0.012, z + 0.012);
        k.frame.slab(29.91, 30.09, 1.32, 1.45, c + side * 0.54, z);
      }
      k.frame.slab(X1 - 0.06, X1, 1.66, 3.54, c - 1.58, c + 1.58);
      this.release.mesh.position.set(X1 - 0.075, 2.6, c);
      this.release.mesh.rotation.y = -Math.PI / 2;
      this.group.add(this.release.mesh);
    }

    // The studio: a luminous cyclorama and turntable.
    {
      const c = studio;
      const cove = new CylinderGeometry(2.55, 2.55, 5.4, 48, 1, true, 0, Math.PI);
      cove.translate(31.1, 2.7, c);
      k.panel.add(inside(cove));
      k.panel.slab(X0 + 0.6, X1 - 0.4, doors.height - 0.05, doors.height - 0.03, c - 2.4, c + 2.4);
      k.stone.drum(30.6, c, 0, 0.22, 0.95, 48);
      k.brass.drum(30.6, c, 0.22, 0.226, 0.95, 48, 0.95);
      // A bronze armillary on the cyclorama, staged by a pair of softboxes.
      const cx = 30.6;
      const y = 1.3;
      k.frame.drum(cx, c, 0.226, 0.28, 0.72, 48, 0.64);
      k.brass.drum(cx, c, 0.28, 0.45, 0.28, 32, 0.12);
      k.brass.drum(cx, c, 0.45, 0.505, 0.118, 32, 0.074);
      k.brass.add(dial(cx, .281, c, .613, .019, 56));
      k.brass.add(dial(cx, .281, c, .52, .009, 56));
      k.light.add(dial(cx, .005, c, 1.01, .016, 72));
      for (let i = 0; i < 48; i++) {
        k.brass.add(new BoxGeometry(.011, .005, i % 4 ? .025 : .062).translate(0, 0, .563)
          .rotateY(i * Math.PI / 24).translate(cx, .283, c));
      }
      for (const [radius, turn, pitch] of [[0.88, 0.12, 0.0], [0.75, 1.1, 0.5], [0.64, -0.72, 0.46], [0.53, 0.16, 1.1]]) {
        k.brass.add(new TorusGeometry(radius, 0.034, 6, 52).rotateY(turn + Math.PI / 2).rotateX(pitch).translate(cx, y, c));
      }
      k.walnut.add(new SphereGeometry(0.36, 28, 16).translate(cx, y, c));
      // Latitude bands, an inclined polar shaft and its end bearings.
      k.brass.add(new CylinderGeometry(.012, .012, 1.55, 10).rotateX(.5).translate(cx, y, c));
      for (const t of [-.207, -.117, 0, .117, .207]) {
        k.brass.add(new TorusGeometry(Math.sqrt(.36 * .36 - t * t), t === 0 ? .012 : .005, 5, 32)
          .rotateX(Math.PI / 2).translate(0, t, 0).rotateX(.5).translate(cx, y, c));
      }
      for (let meridian = 0; meridian < 5; meridian++) {
        k.brass.add(new TorusGeometry(.36, .004, 4, 32).rotateY(meridian * Math.PI / 5).rotateX(.5).translate(cx, y, c));
      }
      for (const side of [-1, 1]) {
        k.brass.add(new SphereGeometry(.054, 12, 8).translate(0, side * .75, 0).rotateX(.5).translate(cx, y, c));
        const z = c + side * 1.86;
        k.frame.drum(30.4, z, 0, 0.04, 0.28, 24);
        k.frame.drum(30.4, z, 0.04, 2.32, 0.024, 12);
        k.brass.drum(30.4, z, .041, .078, .104, 16, .053);
        k.brass.drum(30.4, z, 1.12, 1.19, .037, 12);
        for (const a of [-1, 1]) k.brass.add(new BoxGeometry(.3, .02, .73)
          .rotateY(side * .88).translate(30.4, 2.4 + .706 * a, z));
        bounce.stamp(30.4, .006, z, 1.12, 1.24, -.84);
        k.frame.add(new BoxGeometry(0.28, 1.44, 0.72).rotateY(side * 0.88).translate(30.4, 2.4, z));
        k.light.add(new BoxGeometry(0.03, 1.33, 0.6).translate(0.15, 0, 0).rotateY(side * 0.88).translate(30.4, 2.4, z));
      }
      bounce.stamp(31.42, 1.72, c, 5.32, 5.5, 0.58, -Math.PI / 2);
      bounce.stamp(cx, 0.008, c, 4.36, 3.96, -0.76);
      bounce.stamp(32.6, 0.01, c, 6, 5.3, 0.4);
      // Camera and tripod in front of the turntable.
      for (let leg = 0; leg < 3; leg++) {
        k.frame.add(new CylinderGeometry(.018, .011, 1.47, 8).rotateZ(.22)
          .translate(.161, .717, 0).rotateY(leg * Math.PI * 2 / 3).translate(28.35, 0, c + 1.4));
      }
      k.frame.drum(28.35, c + 1.4, 1.42, 1.51, .081, 12);
      k.frame.add(new BoxGeometry(.164, .179, .255).rotateY(.54).translate(28.35, 1.57, c + 1.4));
      const barrel = (r: number, length: number, distance: number) => new CylinderGeometry(r, r, length, 20)
        .rotateZ(Math.PI / 2).translate(distance, 0, 0).rotateY(.54).translate(28.35, 1.57, c + 1.4);
      k.frame.add(barrel(.084, .19, .16));
      k.brass.add(barrel(.088, .02, .24));
    }

    // Memory: stacks to the back of the room, every drawer a line of light, and one drawn out.
    {
      const c = memory;
      for (const at of [-2.2, -1.0, 1.0, 2.2]) {
        k.frame.slab(28.6, X1 - 0.3, 0, 4.2, c + at - 0.25, c + at + 0.25);
        bounce.stamp(30.4, 0.005, c + at, 8, 1.6, -0.75);
        for (let y = 0.5; y < 4.1; y += 0.5) {
          const z = c + at;
          k.light.slab(28.584, 28.6, y, y + 0.014, z - 0.21, z + 0.21);
          k.walnut.slab(28.59, 28.6, y - 0.46, y - 0.015, z - 0.23, z + 0.23);
          k.brass.slab(28.558, 28.59, y - 0.244, y - 0.199, z - 0.12, z + 0.12);
          // The drawers on the flat sides of the stacks only need their front veneers.
          for (let i = 0; i < 7; i++) {
            const x = 29.06 + i * 0.66;
            k.walnut.add(new PlaneGeometry(0.62, 0.395).translate(x, y - 0.2425, z + 0.255));
            k.walnut.add(new PlaneGeometry(0.62, 0.395).rotateY(Math.PI).translate(x, y - 0.2425, z - 0.255));
          }
        }
      }
      for (const side of [-1, 1]) {
        for (let y = 0.5; y < 4.1; y += 0.5) k.light.slab(28.7, X1 - 0.4, y, y + 0.014, c + side * 0.75, c + side * 0.744);
      }
      k.slits('x', X1, c, 0.25, 5.9, -1, 0.055, 0.28);
      bounce.stamp(X1 - 0.01, 2.9, c, 2.8, 5.8, 0.5, -Math.PI / 2);
      k.light.slab(28.15, 28.6, 1.5, 1.74, c + 0.8, c + 1.2);
      k.stone.slab(28.15, 28.6, 1.46, 1.5, c + 0.78, c + 1.22);
    }

    // Clients: six standing stones in an arc, one for each, round a table.
    {
      const c = clients;
      const cx = 29.4;
      for (let i = 0; i < 6; i++) {
        const a = ((-62 + i * 24.8) * Math.PI) / 180;
        const x = cx + Math.cos(a) * 2.5;
        const z = c + Math.sin(a) * 2.3;
        // Each client marker has a fluted stone shaft and a luminous medallion.
        k.stone.drum(x, z, 0, .118, .222, 24, .202);
        k.brass.drum(x, z, .118, .148, .202, 24, .188);
        k.stone.add(reeded(x, z, .147, 1.19, .186, .149, 12));
        k.brass.drum(x, z, 1.19, 1.23, .15, 24, .172);
        k.stone.drum(x, z, 1.23, 1.954, .17, 24);
        k.light.drum(x, z, 1.954, 1.979, .166, 24);
        k.brass.drum(x, z, 1.979, 2.017, .175, 24, .166);
        const face = (r: number, depth: number) => new CylinderGeometry(r, r, depth, 18)
          .rotateZ(Math.PI / 2).translate(x - .161, 1.603, z);
        k.brass.add(face(.135, .03));
        k.frame.add(face(.111, .035));
        k.light.add(face(.071, .039));
        bounce.stamp(x, .007, z, 1.04, 1.1, -.8);
        bounce.stamp(x - .185, 1.6, z, .435, .51, .4, -Math.PI / 2);
      }
      k.felt.drum(cx + 0.5, c, 0, 0.012, 1.55, 56);
      const centre = cx + 0.5;
      k.brass.add(dial(centre, 0.016, c, 1.46, 0.018));
      k.frame.drum(centre, c, 0.012, 0.06, 0.38, 32, 0.3);
      k.brass.add(reeded(centre, c, 0.06, 0.7, 0.21, 0.14, 16));
      k.light.add(dial(centre, 0.754, c, 0.59, 0.008));
      // Three curved walnut chairs with upholstered seats, facing the table.
      for (const a of [-1.34, 1.34, Math.PI]) {
        const x = centre + Math.cos(a);
        const z = c + Math.sin(a);
        k.frame.drum(x, z, 0.012, 0.056, 0.22, 24);
        k.brass.drum(x, z, 0.056, 0.35, 0.041, 12);
        k.walnut.drum(x, z, 0.35, 0.406, 0.283, 24);
        k.felt.drum(x, z, 0.406, 0.466, 0.26, 24);
        const angle = Math.PI / 2 - a - 1.18;
        const back = new CylinderGeometry(0.318, 0.28, 0.42, 24, 1, true, angle, 2.36);
        k.walnut.add(back.translate(x, 0.59, z));
        const inner = new CylinderGeometry(0.31, 0.274, 0.42, 24, 1, true, angle, 2.36);
        k.walnut.add(inside(inner).translate(x, 0.59, z));
        bounce.stamp(x, 0.016, z, 1.2, 1.2, -0.8);
      }
      for (const side of [-1, 1]) k.brass.drum(centre, c + side * 0.94, 2.9, doors.height, 0.012, 8);
      k.brass.add(new TorusGeometry(0.94, 0.038, 6, 64).rotateX(Math.PI / 2).translate(centre, 2.9, c));
      k.light.add(new RingGeometry(0.91, 0.97, 64).rotateX(Math.PI / 2).translate(centre, 2.87, c));
      bounce.stamp(centre, 0.017, c, 2.8, 2.8, -0.7);
      k.walnut.drum(centre, c, .7, .75, .72, 48);
      k.brass.drum(centre, c, .695, .714, .725, 48);
      k.frame.drum(centre, c, .751, .754, .533, 48);
      k.brass.add(dial(centre, .758, c, .51, .012, 56));
      for (const a of [-1.34, 1.34, Math.PI]) {
        const x = centre + Math.cos(a) * .44, z = c + Math.sin(a) * .44;
        k.brass.add(new BoxGeometry(.187, .01, .236).rotateY(-a).translate(x, .762, z));
        k.frame.add(new BoxGeometry(.177, .009, .225).rotateY(-a).translate(x, .77, z));
      }
      bounce.stamp(centre, .778, c, 1.23, 1.23, .29);
    }

    // The hall behind the row. Bare: four walls, beams overhead, slits, and its own outline in the floor.
    {
      const { west, east, north, south, height } = HALL;
      const roof = height + wall;
      const base = PLAN.forecourt - 0.3;
      const bayS = yours - doors.inside;
      const bayN = yours + doors.inside;
      k.concrete.slab(X1, west, base, roof, south - wall, bayS);
      k.concrete.slab(X1, west, base, roof, bayN, north + wall);
      k.concrete.slab(X1, west, doors.height, roof, bayS, bayN);
      k.concrete.slab(west, east + wall, base, roof, north, north + wall);
      k.concrete.slab(west, east + wall, base, roof, south - wall, south);
      k.concrete.slab(east, east + wall, base, roof, south, north);
      k.concrete.slab(west, east, height, roof, south, north);
      k.floor.slab(west, east, -0.3, 0, south, north);
      for (let x = west + 2.4; x < east - 0.3; x += 2.4) k.concrete.slab(x - 0.2, x + 0.2, height - 0.9, height, south, north);
      for (const side of [-1, 1]) k.slits('x', east, yours + side * 6.2, 0.6, 8.2, -1);
      for (let x = west + 3.6; x < east; x += 4.8) {
        k.slits('z', north, x, 0.6, 8.2, -1);
        k.slits('z', south, x, 0.6, 8.2, 1);
      }
      // A line of brass and of light leads in from the threshold, to the outline of what is yours to fill.
      const a = west + 1.2;
      const b = east - 1.2;
      const half = doors.hall.half - 1.2;
      k.brass.slab(doors.face + 0.34, b, 0, 0.004, yours - 0.02, yours + 0.02);
      k.light.slab(doors.face + 0.34, b, 0, 0.004, yours + 0.03, yours + 0.04);
      k.brass.slab(a, b, 0, 0.004, yours - half, yours - half + 0.03);
      k.brass.slab(a, b, 0, 0.004, yours + half - 0.03, yours + half);
      k.brass.slab(a, a + 0.03, 0, 0.004, yours - half, yours + half);
      k.brass.slab(b - 0.03, b, 0, 0.004, yours - half, yours + half);
    }

    bounce.into(this.group);
    k.into(this.group, building.finishes);

    // A name over each arch but the last, which gets its name when you give it one.
    const y = doors.arch.spring + doors.arch.half + 0.8;
    ['Engineering', 'Studio', 'Memory', 'Clients'].forEach((name, i) => {
      const sign = new Sign(name, 3.3, doors.face - 0.012, y, doors.rooms[i], -Math.PI / 2).lit(rig);
      this.signs.push(sign);
      this.group.add(sign.mesh);
    });

    // One light walks the row with you.
    this.light = building.lamp((X0 + X1) / 2, 4.4, engineering, 'cofferPanel', { day: 6, dusk: 14, night: 18 }, 14);
    this.posts = doors.rooms.map((c) => new Vector3(X0 + 1.4, 2.96, c === engineering ? c - 0.16 : c + 0.41));
  }

  /**
   * The light in the row stands in the room you are passing. At the last arch it goes on into the
   * hall (`inside`, 0 to 1), where it burns low until a room stands there (`lit`, 0 to 1).
   */
  walk(z: number, inside: number, lit: number): void {
    const last = doors.rooms[doors.rooms.length - 1];
    const light = this.light;
    light.position.set(
      lerp((X0 + X1) / 2, (HALL.west + HALL.east) / 2 - 0.8, inside),
      lerp(4.4, HALL.height - 2.4, inside),
      Math.min(Math.max(z, last), doors.rooms[0]),
    );
    light.distance = lerp(14, 30, inside);
    this.building.dim(light, lerp(1, lerp(1.0, 3.4, lit), inside));
  }

  setMass(mass: number): void {
    if (mass === this.mass) return;
    this.mass = mass;
    this.bounce.set(mass);
    const lines = 0.22 + 0.78 * mass;
    for (const sign of this.signs) sign.material.opacity = lines;
    this.release.setOpacity(lines);
  }

  draw(): void {
    for (const sign of this.signs) sign.draw();
    this.release.draw();
  }
}
