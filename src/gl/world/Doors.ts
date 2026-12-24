import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, TorusGeometry, Vector3, type BufferGeometry, type PointLight } from 'three';
import { lerp } from '../../math';
import type { LookRig } from '../look/LookRig';
import { Board, type BoardContent } from './Boards';
import type { Building } from './Building';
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

  constructor(rig: LookRig, private readonly building: Building) {
    const k = new Kit();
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
      // A threshold in brass, and a light in the ceiling: each room is lit from above.
      k.brass.slab(doors.face + 0.28, doors.face + 0.32, 0, 0.004, c - doors.arch.half, c + doors.arch.half);
      k.panel.slab(X0 + 1.2, X1 - 1.2, doors.height - 0.03, doors.height - 0.01, c - 1.7, c + 1.7);
    }
    for (const c of [engineering, clients]) {
      k.slits('x', X1, c - 2.25, 0.6, 6.2, -1);
      k.slits('x', X1, c + 2.25, 0.6, 6.2, -1);
    }

    // Engineering: a hull on a slipway under a gantry, and the board that says it waits for you.
    {
      const c = engineering;
      const hull = new CapsuleGeometry(0.55, 3.2, 10, 28);
      hull.rotateZ(Math.PI / 2);
      hull.translate(30.0, 1.4, c);
      k.stone.add(hull);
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
      k.brass.slab(29.99, 30.01, 1.95, 4.5, c - 0.01, c + 0.01);
      k.frame.slab(X1 - 0.06, X1, 1.66, 3.54, c - 1.58, c + 1.58);
      this.release.mesh.position.set(X1 - 0.075, 2.6, c);
      this.release.mesh.rotation.y = -Math.PI / 2;
      this.group.add(this.release.mesh);
    }

    // The studio: a back wall that curves and is all light, and something on a turntable in front of it.
    {
      const c = studio;
      const cove = new CylinderGeometry(2.55, 2.55, 5.4, 48, 1, true, 0, Math.PI);
      cove.translate(31.1, 2.7, c);
      k.panel.add(inside(cove));
      k.panel.slab(X0 + 0.6, X1 - 0.4, doors.height - 0.05, doors.height - 0.03, c - 2.4, c + 2.4);
      k.stone.drum(30.6, c, 0, 0.22, 0.95, 48);
      k.brass.drum(30.6, c, 0.22, 0.226, 0.95, 48, 0.95);
      const subject = new BoxGeometry(0.62, 0.62, 0.62);
      subject.rotateY(Math.PI / 4);
      subject.rotateX(0.62);
      subject.translate(30.6, 0.86, c);
      k.walnut.add(subject);
      k.frame.slab(28.3, 28.34, 0, 1.45, c + 1.38, c + 1.42);
      k.frame.slab(28.2, 28.5, 1.45, 1.65, c + 1.28, c + 1.52);
    }

    // Memory: stacks to the back of the room, every drawer a line of light, and one drawn out.
    {
      const c = memory;
      for (const at of [-2.2, -1.0, 1.0, 2.2]) {
        k.frame.slab(28.6, X1 - 0.3, 0, 4.2, c + at - 0.25, c + at + 0.25);
        for (let y = 0.5; y < 4.1; y += 0.5) k.light.slab(28.594, 28.6, y, y + 0.014, c + at - 0.21, c + at + 0.21);
      }
      for (const side of [-1, 1]) {
        for (let y = 0.5; y < 4.1; y += 0.5) k.light.slab(28.7, X1 - 0.4, y, y + 0.014, c + side * 0.75, c + side * 0.744);
      }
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
        k.stone.slab(x - 0.17, x + 0.17, 0, 2.1, z - 0.17, z + 0.17);
        k.light.slab(x - 0.17, x + 0.17, 2.1, 2.125, z - 0.17, z + 0.17);
        k.light.slab(x - 0.176, x - 0.17, 1.42, 1.7, z - 0.1, z + 0.1);
      }
      k.felt.drum(cx + 0.5, c, 0, 0.012, 1.55, 56);
      k.frame.drum(cx + 0.5, c, 0, 0.7, 0.07, 16);
      k.walnut.drum(cx + 0.5, c, 0.7, 0.75, 0.72, 48);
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
    this.posts = doors.rooms.map((c) => new Vector3(X0 + 1.4, 2.5, c + 1.2));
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
    const lines = 0.22 + 0.78 * mass;
    for (const sign of this.signs) sign.material.opacity = lines;
    this.release.setOpacity(lines);
  }

  draw(): void {
    for (const sign of this.signs) sign.draw();
    this.release.draw();
  }
}
