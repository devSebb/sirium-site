import { perform } from './perform';
import { BoxGeometry, Color, Group, InstancedMesh, Object3D } from 'three';
import { TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

const honey = new Color(amber);
const jade = new Color(mint);
const tau = Math.PI * 2;

export const instrument: Instrument = root => {
  const sky = new Group();
  root.add(sky);
  sky.scale.z = .62;
  const sun = light(.017);
  sky.add(sun);

  // Each hoop has a dark spine, a bright inner edge and a moving jewel.
  const hoops = [.158, .141, .119].map((radius, i) => {
    const plane = new Group();
    sky.add(plane);
    const spine = ring(radius, i ? .0035 : .005, TONE.bronze);
    const edge = ring(radius - .0025, i ? .002 : .0026, gold);
    spine.rotation.x = edge.rotation.x = 0;
    edge.position.z = .003;
    const jewel = light(i ? .0058 : .0075);
    plane.add(spine, edge, jewel);
    return { plane, edge, jewel, radius, i };
  });

  // Long divisions mark the twelve hours on the outer meridian.
  const scale = new InstancedMesh(new BoxGeometry(1, 1, 1), ink(ivory), 60);
  const stamp = new Object3D();
  for (let k = 0; k < 60; k++) {
    const a = k * tau / 60;
    const length = k % 5 ? .005 : .014;
    const r = .155 - length / 2;
    stamp.position.set(r * Math.cos(a), r * Math.sin(a), .003);
    stamp.rotation.z = a;
    stamp.scale.set(length, k % 5 ? .0013 : .0028, .002);
    stamp.updateMatrix();
    scale.setMatrixAt(k, stamp.matrix);
  }
  hoops[0]!.plane.add(scale);

  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    const lock = w.approved;
    const flash = lock * g.beat;
    const voice = w.speaking * g.voice;
    const t = g.t;
    const drift = Math.sin(.63 * t);
    const free = 1 - lock - wait;
    const lift = .027 * w.listening + .015 * w.thinking + .009 * voice - .02 * lock;
    const spread = .045 + .017 * wait + .01 * w.thinking - .029 * lock;
    g.right.x += spread;
    g.left.x -= spread;
    g.right.y += lift + .029 * wait;
    g.left.y += lift + .029 * wait;
    root.position.y += .21 + lift + free * .005 * drift;
    root.position.z += .012 * wait;
    sky.rotation.z = free * (-.39 + .09 * drift + .42 * w.listening);
    sky.scale.x = sky.scale.y = 1.12 - .25 * lock;
    sky.scale.z = .62 * sky.scale.x;

    for (const { plane, edge, jewel, radius, i } of hoops) {
      const direction = i === 1 ? -1 : 1;
      const turn = Math.sin(t * 1.7 + i * 2.1) * w.thinking;
      const tilt = i === 0 ? .24 : i === 1 ? 1.19 : -.64;
      const lean = i === 0 ? -.36 : i === 1 ? .26 : 1.03;
      plane.rotation.set(
        free * (tilt + .13 * drift) + .81 * turn + direction * .29 * voice,
        free * lean + .54 * turn + .42 * w.listening + direction * .19 * w.speaking,
        0,
      );
      plane.scale.setScalar(1 + lock * (.158 / radius - 1));
      plane.visible = !i || lock < .99;
      const a = Math.PI / 2 + free * direction * (i * 2 + 1.1 + 2.4 * Math.sin(.23 * t + i))
        + wait * i * tau / 3 + turn;
      jewel.position.set(radius * Math.cos(a), radius * Math.sin(a), .003);
      jewel.signal(wait, flash);
      edge.material.color.setHex(i === 2 ? ivory : gold).lerp(honey, wait).lerp(jade, flash);
    }
    scale.visible = lock < .98;
    scale.material.color.setHex(ivory).lerp(honey, wait);
    sun.position.y = .158 * lock;
    sun.scale.setScalar((.017 + .012 * voice + .005 * wait) * (1 - .56 * lock));
    sun.signal(wait, flash);
  };
};

export const create = () => perform({
  cut: 'mantle', hair: 'cropped', finish: 'copper', anchor: 'table',
  spacing: 0.024, glasses: false, lean: 0.07,
}, instrument);
