import { BoxGeometry, Group, Mesh, RingGeometry, Vector3 } from 'three';
import { Constellation } from '../instruments/Constellation';
import type { LookRig } from '../look/LookRig';
import type { Building } from './Building';
import { Display, IDEA } from './Displays';
import { archWall, Kit, Sign } from './kit';
import { PLAN } from './Plan';

/**
 * The idea room.
 *
 * A tower in the garden: a small floor and a great height, lit from the top.
 * You come in under a low gallery and the room goes up. The north wall, floor to
 * roof, is where ideas are pinned; they grow upward as they are worked on.
 * At night the roof draws back, and the wall reads as stars under the real ones.
 */
const { idea, wall } = PLAN;
/** Half the opening in the roof. */
const OPENING = 2.4;

export class IdeaRoom {
  readonly group = new Group();
  readonly notes: Constellation;
  /** The ripe idea, in the world; where agents work; where a raised one settles. */
  readonly ripe = new Vector3();
  readonly posts: Vector3[];
  readonly raised: Vector3;
  readonly focus: Vector3;
  private readonly leaves: Mesh[] = [];
  private readonly displays: Display[] = [];
  private readonly sign: Sign;
  private mass = 1;

  constructor(rig: LookRig, building: Building) {
    const k = new Kit();
    const { x, z, half, height } = idea;
    const out = half + wall;
    const roof = height + wall;
    const arch = { at: z, half: idea.arch.half, spring: idea.arch.spring, sill: -0.15 };

    // The shell. You go in from the west and out to the east, under an arch at each end.
    const west = new Mesh(archWall('z', z - out, z + out, -0.3, roof, x - out, wall, [arch]), building.finishes.concrete);
    const east = new Mesh(archWall('z', z - out, z + out, -0.3, roof, x + half, wall, [arch]), building.finishes.concrete);
    for (const mesh of [west, east]) {
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    k.concrete.slab(x - half, x + half, -0.3, roof, z + half, z + out);
    k.concrete.slab(x - half, x + half, -0.3, roof, z - out, z - half);
    // The roof, open in the middle, with a curb round the opening.
    k.concrete.ring(x, z, out, OPENING, height, roof);
    k.concrete.ring(x, z, OPENING + 0.3, OPENING, height - 0.5, height);

    // A gallery over each way in: you enter low, and the room is released above you.
    const g = idea.gallery;
    for (const side of [-1, 1]) {
      const inner = x + side * (half - idea.deep);
      k.concrete.slab(x + side * half, inner, g - 0.2, g, z - half, z + half);
      k.brass.slab(inner - 0.02, inner + 0.02, g + 0.88, g + 0.92, z - half, z + half);
      for (let i = 0; i <= 4; i++) {
        const post = z - half + 0.05 + (i * (half * 2 - 0.1)) / 4;
        k.brass.slab(inner - 0.015, inner + 0.015, g, g + 0.88, post - 0.015, post + 0.015);
      }
      k.light.slab(inner - 0.004 * side, inner, g - 0.2, g - 0.17, z - half, z + half);
    }

    // The floor under the opening, marked in brass.
    k.brass.ring(x, z, OPENING, OPENING - 0.03, 0, 0.004);
    k.light.ring(x, z, OPENING - 0.05, OPENING - 0.06, 0, 0.004);
    const dot = new RingGeometry(0.16, 0.2, 48);
    dot.rotateX(-Math.PI / 2);
    dot.translate(x, 0.005, z);
    k.brass.add(dot);
    // A bench under the wall, to sit and look up from.
    k.stone.slab(x - 1.5, x + 1.5, 0, 0.36, z - half, z - half + 0.6);
    k.felt.slab(x - 1.5, x + 1.5, 0.36, 0.44, z - half, z - half + 0.6);

    // Slits in pairs: tall ones inside, and on the faces the garden sees.
    for (const at of [x - 3.7, x + 3.7]) k.slits('z', z - half, at, 3.4, 10.8, 1);
    for (const at of [z - 2.7, z + 2.7]) {
      k.slits('x', x - out, at, 3.6, 11, -1, 0.12, 0.5);
      k.slits('x', x + out, at, 3.6, 11, 1, 0.12, 0.5);
    }
    k.slits('z', z - out, x, 1.2, 11, -1, 0.12, 0.5);
    k.slits('z', z + out, x, 1.2, 11, 1, 0.12, 0.5);

    // The wall of notes: the north wall, floor to roof.
    this.notes = new Constellation(rig, half * 2 - 0.8, height - 1.3, true);
    this.notes.group.position.set(x, 0.55, z + half - 0.04);
    this.notes.group.rotation.y = Math.PI;
    this.group.add(this.notes.group);

    // Two boards on the south wall, for reading closely.
    const south: [number, (typeof IDEA)['north']][] = [[x - 1.4, IDEA.north], [x + 1.4, IDEA.south]];
    for (const [at, [title, paint]] of south) {
      const display = new Display(title, 'working', 2.4, 960, 720, 1, paint);
      display.mesh.position.set(at, 2.0, z - half + 0.07);
      k.frame.slab(at - 1.26, at + 1.26, 1.04, 2.96, z - half, z - half + 0.06);
      this.displays.push(display);
      this.group.add(display.mesh);
    }

    k.into(this.group, building.finishes);

    // The roof's two leaves: light when they are shut, and gone to either side at night.
    for (const side of [-1, 1]) {
      const leaf = new Mesh(new BoxGeometry(OPENING + 0.15, 0.1, OPENING * 2 + 0.3), building.finishes.panel);
      leaf.position.set(x + side * (OPENING + 0.15) * 0.5, roof + 0.05, z);
      this.leaves.push(leaf);
      this.group.add(leaf);
    }

    this.sign = new Sign('Ideas', 2.4, x - out - 0.012, idea.arch.half + idea.arch.spring + 0.75, z, -Math.PI / 2).lit(rig);
    this.group.add(this.sign.mesh);

    building.lamp(x, 7.4, z, 'cofferPanel', { day: 12, dusk: 15, night: 4 }, 17);
    building.lamp(x, 3.4, z + 2.2, 'inlayLight', { day: 2, dusk: 6, night: 8 }, 11);

    this.group.updateMatrixWorld(true);
    this.notes.group.localToWorld(this.ripe.copy(this.notes.ripe));
    const growing = this.notes.group.localToWorld(this.notes.growing.clone());
    this.posts = [this.ripe.clone(), growing, new Vector3(x + 1.6, 2.5, z - half + 0.4)];
    this.raised = new Vector3(x - 1.4, 2.2, z + 2.4);
    this.focus = new Vector3(x, 5.6, z + half);
    this.set(0, 0);
  }

  /** How far the wall has grown, and how far the roof has drawn back for the night. */
  set(growth: number, night: number): void {
    this.notes.set(growth, night);
    this.leaves.forEach((leaf, i) => {
      const side = i === 0 ? -1 : 1;
      leaf.position.x = idea.x + side * (OPENING + 0.15) * (0.5 + night);
    });
  }

  setMass(mass: number): void {
    if (mass === this.mass) return;
    this.mass = mass;
    const lines = 0.22 + 0.78 * mass;
    this.notes.setOpacity(lines);
    this.sign.material.opacity = lines;
    for (const display of this.displays) display.setOpacity(lines);
  }

  draw(): void {
    this.notes.draw();
    this.sign.draw();
    for (const display of this.displays) display.draw();
  }
}
