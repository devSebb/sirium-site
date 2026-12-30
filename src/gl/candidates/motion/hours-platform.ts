import {
  BoxGeometry, CubicBezierCurve3, Curve, Group, InstancedMesh, MathUtils,
  Mesh, Object3D, SphereGeometry, TubeGeometry, Vector3,
} from 'three';
import { finish, TONE, type Candidate, type Frame } from '../kit';
import { ink, light, type Instrument } from './instrument';
import { perform } from './perform';

const turn = 2 * Math.PI;
const junction = .63;

class Loop extends Curve<Vector3> {
  getPoint(u: number, point = new Vector3()) {
    const a = junction + turn * u;
    return point.set(.389 * Math.sin(a), 0, .338 * Math.cos(a) + .023);
  }
}

const loop = new Loop();
const branch = new CubicBezierCurve3(
  loop.getPoint(0), new Vector3(.329, 0, .232),
  new Vector3(.526, 0, .245), new Vector3(.566, 0, .108),
);

function railway(parent: Group, miniature: boolean) {
  const bed = finish(TONE.bronze, .43, .69, TONE.bronze, .26);
  const edge = ink(TONE.gilt);
  for (const path of [loop, branch]) {
    const sections = path === loop ? 88 : 30;
    const base = new Mesh(new TubeGeometry(path, sections, .011, 7, path === loop), bed);
    const inlay = new Mesh(new TubeGeometry(path, sections, .0028, 5, path === loop), edge);
    inlay.position.y = .010;
    parent.add(base, inlay);
  }

  const sleepers = new InstancedMesh(new BoxGeometry(.025, .012, .044), bed, 38);
  const stamp = new Object3D();
  for (let i = 0; i < sleepers.count; i++) {
    const path = i < 31 ? loop : branch;
    const u = i < 31 ? i / 31 : (i - 30) / 8;
    path.getPoint(u, stamp.position);
    stamp.position.y = -.003;
    const tangent = path.getTangent(u);
    stamp.rotation.y = Math.atan2(-tangent.z, tangent.x);
    stamp.updateMatrix();
    sleepers.setMatrixAt(i, stamp.matrix);
  }
  parent.add(sleepers);
  const lamps = Array.from({ length: 5 }, () => light(miniature ? .018 : .014));
  parent.add(...lamps);

  return (f: Frame, phase: number, clock: number) => {
    const w = f.weight;
    const wait = w['needs-you'], away = w.unbound;
    const arrive = MathUtils.smoothstep(f.presence, 0, 1);
    const delay = miniature ? 0 : .16;
    const departure = MathUtils.smoothstep(phase - delay, .31, 1.65);
    const flash = w.approved * (f.reduced ? 1 :
      MathUtils.smoothstep(phase - delay, .29, .52) *
      (1 - MathUtils.smoothstep(phase - delay, .56, .98)));
    const queue = Math.max(w.listening, w.thinking, wait, w.approved, away, 1 - arrive);

    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i];
      const circuit = clock + i / 5;
      const station = -i * .043 - .026 * w.thinking * Math.sin(3 * clock * turn);
      const nearestStation = station + Math.round(circuit - station);
      const u = MathUtils.lerp(circuit, nearestStation, queue);
      const entry = MathUtils.smoothstep(f.presence, i * .1, .48 + i * .1);
      const leave = MathUtils.smoothstep(away, i * .09, .48 + i * .12);
      let brightness = 1 - leave * leave;

      if (entry < 1) {
        branch.getPoint(1 - MathUtils.smoothstep(entry, 0, .8), lamp.position);
        lamp.position.lerp(loop.getPoint(u, branchPoint), MathUtils.smoothstep(entry, .8, 1));
        brightness *= MathUtils.smoothstep(entry, 0, .29);
      } else if (i === 0 && wait + w.approved > .001) {
        loop.getPoint(u, lamp.position);
        lamp.position.lerp(branch.getPoint(.72 * wait + departure * w.approved, branchPoint),
          wait + w.approved);
      } else if (away > i * .09) {
        loop.getPoint(u, lamp.position);
        lamp.position.lerp(branch.getPoint(leave, branchPoint), MathUtils.smoothstep(leave, 0, .35));
      } else {
        loop.getPoint(u, lamp.position);
      }

      lamp.position.y += .024 + .014 * f.beat * w.speaking * (i === 0 ? 1 : .25);
      lamp.visible = brightness > .005;
      lamp.scale.setScalar((miniature ? .018 : .014) * brightness *
        (1 + (i === 0 ? .48 * wait + .36 * flash + .28 * f.voice : 0)));
      lamp.signal(i === 0 ? wait : 0, i === 0 ? flash : 0);
    }
  };
}

const branchPoint = new Vector3();

export function create(): Candidate {
  let clock = 0;
  let phase = 0;
  let mood: Frame['mood'] | undefined;
  const instrument: Instrument = root => {
    const model = new Group();
    model.scale.setScalar(.38);
    root.add(model);
    const run = railway(model, true);

    const metal = finish(TONE.gilt, .28, .72, TONE.bronze, .43);
    const walnut = finish(TONE.walnut, .45, .16, TONE.walnut, .35);
    const switchStand = new Group();
    switchStand.position.set(.105, 0, .083);
    const plinth = new Mesh(new BoxGeometry(.074, .018, .046), walnut);
    const plate = new Mesh(new BoxGeometry(.066, .005, .038), metal);
    plate.position.y = .011;
    switchStand.add(plinth, plate);
    const lever = new Group();
    lever.position.y = .017;
    const stem = new Mesh(new BoxGeometry(.009, .051, .008), metal);
    stem.position.y = .024;
    const handle = new Mesh(new SphereGeometry(1, 14, 9), metal);
    handle.scale.set(.014, .009, .011);
    handle.position.y = .049;
    lever.add(stem, handle);
    switchStand.add(lever);
    root.add(switchStand);

    return g => {
      const w = g.weight;
      const arrival = MathUtils.smoothstep(g.presence, .36, 1);
      const inspect = w.thinking * Math.sin(g.t * 2.8);
      const tap = w.speaking * (.16 + .84 * g.voice);
      const throwSwitch = w.approved * MathUtils.smoothstep(g.phase, .12, .42);
      lever.rotation.z = .26 + .31 * inspect - .24 * tap - .94 * throwSwitch - .39 * w['needs-you'];
      root.position.set(-.034 + .035 * w['needs-you'], 1.105 + .115 * arrival
        + .027 * w.listening - .035 * w.thinking + .008 * Math.sin(g.t * 1.4), .306);
      model.rotation.x = -.14 + .31 * (1 - arrival);
      g.right.set(root.position.x + .108 + .024 * throwSwitch + .016 * inspect,
        root.position.y + .017 - .017 * tap + .017 * w.listening, root.position.z - .036);
      g.left.set(root.position.x - .106, root.position.y - .083 + .02 * w['needs-you'],
        root.position.z - .023);
      g.right.x += .06 * w.unbound;
      g.left.x -= .055 * w.unbound;
      g.yaw -= .25 * w.thinking;
      g.pitch += .085 * w.thinking + .056 * w.idle;
      run(g, phase, clock);
    };
  };

  const actor = perform({
    balance: 0.63,
    cut: 'shirt', sitter: 'concourse', finish: 'grain', anchor: 'orbit',
    tone: TONE.walnut, trim: TONE.gilt, bearing: -.16, lean: -.105, stride: .125,
  }, instrument);
  // The railway occupies the shared rig's floor cue.
  actor.root.children.slice(1).forEach(child => { child.visible = false; });
  const floor = new Group();
  floor.position.y = .015;
  actor.root.add(floor);
  const runFloor = railway(floor, false);

  return {
    root: actor.root,
    update(f) {
      if (mood !== f.mood) phase = 0;
      mood = f.mood;
      phase = f.reduced ? 1.38 : phase + f.dt;
      clock = f.reduced ? .28 : (clock + f.dt * (.18 * f.weight.idle + .14 * f.weight.speaking
        + .076 * f.weight.thinking)) % 1;
      actor.update(f);
      runFloor(f, phase, clock);
    },
  };
}
