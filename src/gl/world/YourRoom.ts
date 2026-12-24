import { Group, TorusGeometry, Vector3, type MeshStandardMaterial } from 'three';
import { approach } from '../../math';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { Display, LAUNCH } from './Displays';
import { DrawnRoom, type Box, type Finish } from './DrawnRoom';
import { dial, reeded, type Bounce } from './Joinery';
import { Sign, type Batch } from './kit';
import { HALL, PLAN } from './Plan';

/**
 * Yours.
 *
 * The last arch in the row leads to a hall with nothing in it. You ask for a room, and
 * you are shown two that would do: a workshop, or quarters to live in while the work lasts.
 * You choose, and it is drawn where it will stand, then made solid, and its lights come on.
 * The rooms you walked through were examples; this is the point.
 *
 * Both are laid out from the same few pieces, in metres, in the hall's own space.
 */
const { doors } = PLAN;
const { west: W, east: E, north: N, south: S, axis: C, height: TOP } = HALL;

/** A long table, standing across the hall at `x`: a top on two slab legs. */
function table(x: number, z0: number, z1: number): Box[] {
  return [
    [x - 0.6, x + 0.6, 0.72, 0.78, z0, z1, 'walnut'],
    [x - 0.45, x + 0.45, 0, 0.72, z0 + 0.4, z0 + 0.52, 'walnut'],
    [x - 0.45, x + 0.45, 0, 0.72, z1 - 0.52, z1 - 0.4, 'walnut'],
  ];
}

/** A bench: a felt seat that floats on a dark base set back from its edge. */
function bench(x0: number, x1: number, z0: number, z1: number): Box[] {
  const long = x1 - x0 > z1 - z0;
  const count = Math.ceil(Math.max(x1 - x0, z1 - z0) / 1.2);
  const u = (x1 - x0) / count;
  const v = (z1 - z0) / count;
  return [
    [x0 + 0.08, x1 - 0.08, 0, 0.24, z0 + 0.08, z1 - 0.08, 'frame'],
    [x0, x1, 0.24, 0.3, z0, z1, 'walnut'],
    ...Array.from({ length: count }, (_, i): Box => long
      ? [x0 + u * i, x0 + u * (i + 1) - 0.012, 0.3, 0.44, z0, z1, 'felt']
      : [x0, x1, 0.3, 0.44, z0 + v * i, z0 + v * (i + 1) - 0.012, 'felt']),
  ];
}

/** A bar of light over whatever stands across the hall at `x`, carried on two brass stems from its top. */
function lamp(x: number, z0: number, z1: number, from: number): Box[] {
  return [
    [x - 0.04, x + 0.04, 2.0, 2.04, z0, z1, 'light'],
    [x - 0.012, x + 0.012, from, 2.0, z0 + 0.3, z0 + 0.324, 'brass'],
    [x - 0.012, x + 0.012, from, 2.0, z1 - 0.324, z1 - 0.3, 'brass'],
  ];
}

/** Shelves along a side wall: a dark case, and a line of light under each shelf. `out` is the way the wall faces. */
function shelves(x0: number, x1: number, wall: number, out: number, top: number): Box[] {
  const face = wall + out * 0.5;
  const boxes: Box[] = [[x0, x1, 0, top, Math.min(wall, face), Math.max(wall, face), 'frame']];
  for (let y = 1.2; y < top - 0.1; y += 1.2) {
    boxes.push([x0 + 0.1, x1 - 0.1, y, y + 0.025, Math.min(face, face + out * 0.03), Math.max(face, face + out * 0.03), 'light']);
  }
  return boxes;
}

/** A light that hangs high over the middle of the floor, on rods from the roof: bars side by side, or a square. */
function crown(x: number, square: boolean): Box[] {
  const y = 5.2;
  const half = 1.5;
  const bar = (dx: number): Box => [x + dx - 0.03, x + dx + 0.03, y, y + 0.04, C - half, C + half, 'light'];
  const bars: Box[] = square
    ? [bar(-half + 0.03), bar(half - 0.03), ...[-1, 1].map((side): Box => [x - half, x + half, y, y + 0.04, C + side * half - 0.03, C + side * half + 0.03, 'light'])]
    : [bar(-1.2), bar(0), bar(1.2)];
  const rods = [-1, 1].flatMap((sx) => [-1, 1].map((sz): Box => {
    const rx = x + sx * (square ? half - 0.03 : 1.2);
    const rz = C + sz * (half - 0.2);
    return [rx - 0.01, rx + 0.01, y + 0.04, TOP - 0.9, rz - 0.01, rz + 0.01, 'frame'];
  }));
  return [...bars, ...rods];
}

// The wall of boards at the far end: one large, two either side of it. Both rooms keep it.
const GAP = 0.3;
const MAIN = { width: 4.8, height: 2.7 };
const BESIDE = { width: (((MAIN.height - GAP) / 2) * 16) / 9, height: (MAIN.height - GAP) / 2 };
/** The line through the middle of the boards. */
const MIDDLE = 3.75;
/** Each face: how far along the wall from its middle, how far above or below the middle line, its width and height. */
const FACES: [along: number, up: number, width: number, height: number][] = [
  [0, 0, MAIN.width, MAIN.height],
  ...[-1, 1].flatMap((side): [number, number, number, number][] => {
    const along = side * (MAIN.width / 2 + GAP + BESIDE.width / 2);
    const up = (GAP + BESIDE.height) / 2;
    return [
      [along, up, BESIDE.width, BESIDE.height],
      [along, -up, BESIDE.width, BESIDE.height],
    ];
  }),
];
const WALL_HALF = MAIN.width / 2 + GAP + BESIDE.width + 0.17;

/** The east wall, dressed for its boards: a dark ground, a seat for each face, and a line of light beneath. */
const BOARD_WALL: Box[] = [
  [E - 0.07, E, MIDDLE - MAIN.height / 2 - 0.2, MIDDLE + MAIN.height / 2 + 0.2, C - WALL_HALF, C + WALL_HALF, 'frame'],
  [E - 0.11, E - 0.07, MIDDLE - MAIN.height / 2 - 0.29, MIDDLE - MAIN.height / 2 - 0.25, C - WALL_HALF, C + WALL_HALF, 'light'],
  ...FACES.map(([along, up, width, height]): Box => [
    E - 0.1,
    E - 0.07,
    MIDDLE + up - height / 2 - 0.04,
    MIDDLE + up + height / 2 + 0.04,
    C + along - width / 2 - 0.04,
    C + along + width / 2 + 0.04,
    'frame',
  ]),
];

/** The middle of the floor, where each room keeps its heart; and the line across the far end, before the boards. */
const HEART = W + 9.6;
const ACROSS = E - 3.4;
/** How high the workshop's gallery stands, and where its front edge runs. */
const DECK = 3.0;
const EDGE = S + 2.2;

/**
 * A workshop. In the middle, the thing being made, as a model on a block of stone. At the far end a long
 * table before the wall of boards. Down the south side a gallery of desks, and a stair to it. Down the
 * north side, shelves that go up out of reach.
 */
const WORKSHOP: Box[] = [
  // The middle: a block of stone on a line of light, and on it a model of what is being made.
  [HEART - 0.94, HEART + 0.94, 0, 0.02, C - 0.94, C + 0.94, 'light'],
  [HEART - 0.9, HEART + 0.9, 0.02, 0.8, C - 0.9, C + 0.9, 'stone'],
  [HEART - 0.66, HEART + 0.66, 0.8, 0.815, C - 0.66, C + 0.66, 'brass'],
  [HEART - 0.54, HEART + 0.54, 0.815, 0.9, C - 0.54, C + 0.54, 'frame'],
  [HEART - 0.46, HEART + 0.46, 1.4, 1.45, C - 0.46, C + 0.46, 'stone'],
  // The far end: the long table, its benches, the chest under the boards.
  [ACROSS - 2.3, ACROSS + 2.3, 0.002, 0.012, C - 4.1, C + 4.1, 'felt'],
  ...table(ACROSS, C - 3.4, C + 3.4),
  ...bench(ACROSS - 1.6, ACROSS - 1.1, C - 3.2, C + 3.2),
  ...bench(ACROSS + 1.1, ACROSS + 1.6, C - 3.2, C + 3.2),
  [E - 0.62, E, 0, 0.86, C - WALL_HALF, C + WALL_HALF, 'walnut'],
  // The north side: two stands for things in the making, before the shelves.
  [W + 4.6, W + 5.8, 0, 0.9, N - 3.2, N - 2.0, 'stone'],
  [W + 9.4, W + 10.6, 0, 0.9, N - 3.2, N - 2.0, 'stone'],
  [W + 5.0, W + 5.4, 0.9, 1.3, N - 2.8, N - 2.4, 'brass'],
  [W + 9.7, W + 10.3, 0.9, 1.12, N - 2.9, N - 2.3, 'walnut'],
  ...shelves(W + 2.4, E - 1.2, N, -1, 6.4),
  // The south side: somewhere to sit under the gallery.
  [W + 9.4, W + 13.8, 0, 0.16, S + 0.4, S + 1.1, 'frame'],
  [W + 9.3, W + 13.9, 0.16, 0.42, S + 0.3, S + 1.2, 'felt'],
  [W + 9.3, W + 13.9, 0.42, 0.86, S + 0.1, S + 0.36, 'felt'],
  // The gallery: a deck on three piers, with a light under its edge.
  ...[4.8, 9.6, 14.4].map((along): Box => [W + along - 0.2, W + along + 0.2, 0, DECK, EDGE - 0.4, EDGE, 'concrete']),
  [W, E, DECK, DECK + 0.24, S, EDGE, 'concrete'],
  [W + 0.4, E - 0.4, DECK - 0.07, DECK - 0.04, EDGE - 0.3, EDGE - 0.24, 'light'],
  // The stair to it: sixteen treads standing free of the floor.
  ...Array.from({ length: 16 }, (_, step): Box => {
    const x = W + 8.6 + step * 0.3;
    const y = 0.2 * (step + 1) + 0.04;
    return [x, x + 0.3, y - 0.05, y, EDGE + 0.05, EDGE + 1.15, 'stone'];
  }),
  // Up there: a brass rail, and one long desk under its own line of light.
  ...[0, 1, 2, 3, 4, 5, 6].map((post): Box => {
    const x = W + 1.2 + post * 2.4;
    return [x - 0.015, x + 0.015, DECK + 0.24, DECK + 1.14, EDGE - 0.04, EDGE - 0.01, 'frame'];
  }),
  [W, E, DECK + 1.14, DECK + 1.18, EDGE - 0.05, EDGE, 'brass'],
  [W + 1.2, E - 1.2, DECK + 0.96, DECK + 1.0, S + 0.15, S + 0.85, 'walnut'],
  ...[1.5, 5.4, 10.6, 15.22].map((along): Box => [W + along, W + along + 0.08, DECK + 0.24, DECK + 0.96, S + 0.2, S + 0.8, 'walnut']),
  [W + 1.2, E - 1.2, DECK + 1.62, DECK + 1.65, S + 0.02, S + 0.2, 'light'],
  // What gives light: a bar over the long table, three high over the model, and the wall of boards.
  ...lamp(ACROSS, C - 3.0, C + 3.0, 0.78),
  ...crown(HEART, false),
  ...BOARD_WALL,
];

/** The berths: where their fronts run, how wide each is, how high the two rows reach. */
const BERTH = { front: S + 2.2, wide: 2.7, top: 4.9, from: W + 0.3, count: 6 };

/**
 * Quarters, for living where the work is. In the middle a hearth to sit round, under a square of light.
 * Down the south side, berths in two rows. At the far end a long counter before the wall of boards.
 * Down the north side, a table to eat at, and books.
 */
const QUARTERS: Box[] = [
  // The hearth: a block of stone on a line of light, a brass dish, three benches round it.
  [HEART - 3.1, HEART + 2.2, 0.002, 0.012, C - 2.8, C + 2.8, 'felt'],
  [HEART - 0.85, HEART + 0.85, 0, 0.02, C - 0.85, C + 0.85, 'light'],
  [HEART - 0.8, HEART + 0.8, 0.02, 0.42, C - 0.8, C + 0.8, 'stone'],
  [HEART - 0.32, HEART + 0.32, 0.42, 0.47, C - 0.32, C + 0.32, 'brass'],
  ...bench(HEART - 1.2, HEART + 1.2, C - 2.3, C - 1.7),
  ...bench(HEART - 1.2, HEART + 1.2, C + 1.7, C + 2.3),
  ...bench(HEART - 2.5, HEART - 1.9, C - 1.2, C + 1.2),
  [HEART - 1.2, HEART + 1.2, 0.32, 0.8, C - 2.42, C - 2.25, 'felt'],
  [HEART - 1.2, HEART + 1.2, 0.32, 0.8, C + 2.25, C + 2.42, 'felt'],
  // The far end: a counter of stone on walnut, five stools, and cupboards under the boards.
  [ACROSS - 0.35, ACROSS + 0.35, 0, 0.9, C - 3.2, C + 3.2, 'walnut'],
  [ACROSS - 0.48, ACROSS + 0.48, 0.9, 0.96, C - 3.4, C + 3.4, 'stone'],
  ...[-2, -1, 0, 1, 2].map((stool): Box => [ACROSS - 1.16, ACROSS - 0.76, 0.54, 0.62, C + stool * 1.3 - 0.2, C + stool * 1.3 + 0.2, 'felt']),
  [E - 0.62, E, 0, 1.96, C - WALL_HALF, C + WALL_HALF, 'walnut'],
  // The north side: a table to eat at, and books.
  [W + 4.4, W + 12.4, 0.002, 0.012, N - 4.4, N - 0.9, 'felt'],
  [W + 5.2, W + 11.6, 0.72, 0.78, N - 3.2, N - 2.0, 'walnut'],
  [W + 5.6, W + 5.72, 0, 0.72, N - 3.05, N - 2.15, 'walnut'],
  [W + 11.08, W + 11.2, 0, 0.72, N - 3.05, N - 2.15, 'walnut'],
  ...bench(W + 5.4, W + 11.4, N - 4.1, N - 3.6),
  ...bench(W + 5.4, W + 11.4, N - 1.6, N - 1.1),
  ...shelves(W + 2.4, E - 1.2, N, -1, 3.62),
  // The berths: two rows of six, each with its mattress and its own light, and poles to climb by.
  ...[0.36, 2.56, BERTH.top - 0.12].map((y): Box => [BERTH.from, BERTH.from + BERTH.count * BERTH.wide, y, y + 0.12, S, BERTH.front, 'walnut']),
  ...Array.from({ length: BERTH.count + 1 }, (_, fin): Box => {
    const x = BERTH.from + fin * BERTH.wide;
    return [x - 0.06, x + 0.06, 0, BERTH.top, S, BERTH.front, 'walnut'];
  }),
  ...Array.from({ length: BERTH.count }, (_, bay): Box[] => {
    const x = BERTH.from + bay * BERTH.wide;
    return [0.48, 2.68].flatMap((y): Box[] => [
      [x + 0.16, x + BERTH.wide - 0.16, y, y + 0.18, S + 0.1, BERTH.front - 0.12, 'felt'],
      [x + 0.3, x + BERTH.wide - 0.3, y + 1.5, y + 1.53, S + 0.03, S + 0.06, 'light'],
    ]);
  }).flat(),
  ...[1, 3, 5].map((fin): Box => {
    const x = BERTH.from + fin * BERTH.wide;
    return [x - 0.02, x + 0.02, 0, BERTH.top, BERTH.front + 0.1, BERTH.front + 0.14, 'frame'];
  }),
  // What gives light: a bar over the counter, a square high over the hearth, and the wall of boards.
  ...lamp(ACROSS, C - 3.0, C + 3.0, 0.96),
  ...crown(HEART, true),
  ...BOARD_WALL,
];

// The casework, mouldings and central figure resolve as the drawing turns solid.
function detail(quarters: boolean) {
  return (k: Record<Finish, Batch>, bounce: Bounce): void => {
    const cabinet = quarters ? 1.96 : 0.86;
    for (let i = -5; i < 5; i++) {
      const z = C + i;
      k.frame.slab(E - 0.63, E - 0.62, 0.06, cabinet - 0.06, z, z + 0.018);
      k.brass.slab(E - 0.66, E - 0.62, cabinet - 0.2, cabinet - 0.177, z + 0.38, z + 0.62);
    }
    // Battens over the boards and a line of reflected light under the canopy.
    for (let i = -25; i <= 25; i++) {
      const z = C + i * 0.2;
      k.walnut.slab(E - 0.18, E, 5.43, TOP, z - 0.043, z + 0.043);
    }
    k.brass.slab(E - 0.22, E, 5.31, 5.38, C - WALL_HALF, C + WALL_HALF);
    bounce.stamp(E - 0.008, 1.96, C, 13, 2.2, 0.31, -Math.PI / 2);
    bounce.stamp(E - 0.009, 5.4, C, 13, 3.1, 0.2, -Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const x = W + 2.6 + i * 2.4;
      k.walnut.slab(x, x + 0.06, 0, quarters ? 3.61 : 6.4, N - 0.58, N - 0.5);
    }
    if (quarters) {
      k.brass.drum(HEART, C, 0.47, 0.64, 0.25, 48, 0.42);
      k.light.drum(HEART, C, 0.64, 0.646, 0.36, 48);
      bounce.stamp(HEART, 0.423, C, 1.6, 1.6, 0.41);
      for (let i = -2; i <= 2; i++) {
        const x = ACROSS - 0.96;
        const z = C + 1.3 * i;
        k.frame.drum(x, z, 0, 0.05, 0.19, 20);
        k.brass.drum(x, z, 0.05, 0.54, 0.032, 10);
        k.brass.add(new TorusGeometry(0.168, 0.015, 5, 24).rotateX(Math.PI / 2).translate(x, 0.2, z));
        k.brass.slab(x - 0.16, x + 0.16, 0.19, 0.21, z - 0.01, z + 0.01);
        bounce.stamp(x, 0.008, z, 1.3, 1.3, -0.7);
      }
    } else {
      // A model of the colonnade, lit from the inside.
      for (const dx of [-0.36, 0, 0.36]) {
        for (const dz of [-0.36, 0, 0.36]) {
          if (!dx && !dz) continue;
          k.stone.add(reeded(HEART + dx, C + dz, 0.9, 1.39, 0.061, 0.054, 10));
        }
      }
      k.brass.slab(HEART - 0.43, HEART + 0.43, 1.39, 1.4, C - 0.43, C + 0.43);
      k.light.add(dial(HEART, 0.905, C, 0.22, 0.045, 32));
      k.light.drum(HEART, C, 0.905, 1.26, 0.082, 24);
      k.brass.slab(HEART - 0.91, HEART + 0.91, 0.66, 0.69, C - 0.91, C + 0.91);
      bounce.stamp(HEART, 0.907, C, 1.1, 1.1, 0.54);
    }
  };
}

export class YourRoom {
  readonly group = new Group();
  /** The middle of the hall: what the Steward looks at while the room is drawn. */
  readonly focus = new Vector3(HEART + 2, 2.4, C);
  private readonly plans: DrawnRoom[];
  /** The room's own board, and four beside it. Nothing is bound to them yet, and each says so. */
  private readonly boards: Display[];
  private readonly open: Sign;
  private readonly named: Sign;
  private readonly shown = [1, 0];
  private choice = 0;
  private solid = 0;
  private mass = 1;

  constructor(rig: LookRig, building: Building) {
    const wall = (building.finishes.concrete as MeshStandardMaterial).map ?? undefined;
    this.plans = [new DrawnRoom(rig, WORKSHOP, wall, detail(false)), new DrawnRoom(rig, QUARTERS, wall, detail(true))];
    for (const plan of this.plans) this.group.add(plan.group);

    this.boards = [
      new Display(LAUNCH.main[0], 'unbound', MAIN.width, 1280, 720, 1.25, LAUNCH.main[1], false),
      ...LAUNCH.beside.map(([title, paint]) => new Display(title, 'unbound', BESIDE.width, 960, 540, 1, paint, false)),
    ];
    this.boards.forEach((board, i) => {
      board.mesh.position.set(E - 0.112, MIDDLE + FACES[i][1], C + FACES[i][0]);
      board.mesh.rotation.y = -Math.PI / 2;
      this.group.add(board.mesh);
    });

    // Over the arch: "Yours", until the room is real and takes its name.
    const y = doors.arch.spring + doors.arch.half + 0.8;
    this.open = new Sign('Yours', 3.3, doors.face - 0.012, y, C, -Math.PI / 2).lit(rig);
    this.named = new Sign('Launch', 3.3, doors.face - 0.012, y, C, -Math.PI / 2).lit(rig);
    this.group.add(this.open.mesh, this.named.mesh);
    this.set(0, 0);
  }

  /** Which of the two you chose. */
  choose(index: number): void {
    this.choice = index === 1 ? 1 : 0;
  }

  /** How much of the drawing is done, and how solid the room has become. */
  set(drawn: number, solid: number): void {
    this.solid = solid;
    for (const plan of this.plans) plan.set(drawn, solid);
    this.fade();
  }

  /** Where a pen is now, on the room that was chosen. */
  tip(pen: number): Vector3 | null {
    return this.plans[this.choice].tip(pen);
  }

  /** One room gives way to the other. True while it is still changing. */
  update(dt: number): boolean {
    let moving = false;
    for (let i = 0; i < 2; i++) {
      const goal = i === this.choice ? 1 : 0;
      if (Math.abs(goal - this.shown[i]) < 0.002) {
        this.shown[i] = goal;
        continue;
      }
      this.shown[i] += (goal - this.shown[i]) * approach(dt, 0.09);
      moving = true;
    }
    if (moving) this.fade();
    return moving;
  }

  /** No easing: for reduced motion, and for a still. */
  snap(): void {
    for (let i = 0; i < 2; i++) this.shown[i] = i === this.choice ? 1 : 0;
    this.fade();
  }

  setMass(mass: number): void {
    if (mass === this.mass) return;
    this.mass = mass;
    for (const plan of this.plans) plan.setMass(mass);
    this.fade();
  }

  draw(): void {
    for (const board of this.boards) board.draw();
    this.open.draw();
    this.named.draw();
  }

  private fade(): void {
    const lines = 0.22 + 0.78 * this.mass;
    this.plans.forEach((plan, i) => plan.setShown(this.shown[i]));

    // Both rooms keep the boards in the same place, so they stay while one room gives way to the other.
    for (const board of this.boards) board.setOpacity(this.solid * lines);

    this.open.material.opacity = (1 - this.solid) * lines;
    this.named.material.opacity = this.solid * lines;
    this.open.mesh.visible = this.solid < 0.996;
    this.named.mesh.visible = this.solid > 0.004;
  }
}
