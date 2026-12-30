import { perform } from './perform';
import { BoxGeometry, Color, Group, InstancedMesh, Mesh, Object3D, Vector3 } from 'three';
import { finish, TONE } from '../kit';
import { amber, gold, ink, light, mint, type Instrument } from './instrument';

// Bend a rectangular section around a continuous jamb, barrel vault and return jamb.
function vault(radius: number, width: number, depth: number) {
  const geo = new BoxGeometry(width, 34, depth, 1, 34, 1);
  const p = geo.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const step = p.getY(i) + 17;
    const a = Math.PI * Math.min(32, Math.max(0, step - 1)) / 32;
    const r = radius - p.getX(i);
    p.setXYZ(i, -r * Math.cos(a), step === 0 || step === 34 ? 0 : .108 + r * Math.sin(a), p.getZ(i));
  }
  geo.computeVertexNormals();
  return geo;
}

export const instrument: Instrument = root => {
  const casing = vault(.072, .018, .047), reveal = vault(.064, .005, .051);
  const bronze = finish(TONE.bronze, .32, .51, TONE.bronze, .23);
  const brass = finish(TONE.gilt, .29, .47, TONE.brass, .3);
  const cube = new BoxGeometry(), stamp = new Object3D();
  const gates = Array.from({ length: 5 }, (_, index) => {
    const gate = new Group(), rim = new Mesh(reveal, ink(gold)), lamp = light();
    const fittings = new InstancedMesh(cube, brass, 9);
    function block(n: number, x: number, y: number, w: number, h: number, d: number) {
      stamp.position.set(x, y, 0);
      stamp.scale.set(w, h, d);
      stamp.updateMatrix();
      fittings.setMatrixAt(n, stamp.matrix);
    }
    block(0, 0, 0, .177, .012, .065);
    block(1, 0, .18, .019, .031, .059);
    block(2, 0, -.009, .032, .013, .04);
    for (const s of [-1, 1]) {
      const x = s * .072, n = s < 0 ? 3 : 6;
      block(n, x, .014, .029, .017, .058);
      block(n+1, x, .108, .028, .009, .056);
      block(n+2, x, .062, .005, .084, .05);
    }
    gate.add(new Mesh(casing, bronze), rim, fittings, lamp);
    root.add(gate);
    return { gate, rim, lamp, k: index - 2 };
  });

  const links = new InstancedMesh(cube, brass, 4);
  links.frustumCulled = false;
  root.add(links);
  const axis = new Vector3(0, 0, 1), span = new Vector3();
  const warm = new Color(amber), cool = new Color(mint);
  return g => {
    const w = g.weight, wait = w['needs-you'], yes = w.approved, speech = w.speaking * g.voice;
    const sweep = 2 * Math.sin(g.t * 1.55);
    const fold = w.unbound;
    root.position.y += .016 + .004 * Math.sin(g.t * 1.2) + .052 * w.listening - .07 * fold;
    for (let i = 0; i < gates.length; i++) {
      const { gate, rim, lamp, k } = gates[i]!;
      const rank = Math.abs(k), offer = k === 1 ? wait : 0;
      const seek = w.thinking * Math.exp(-2 * (k - sweep) ** 2);
      const echo = speech * (1 - .34 * rank);
      const step = (2 - rank) * (.065 * yes + .038 * w.speaking) + .045 * rank * w.listening;
      const lift = step + .105 * seek + .063 * echo + .085 * offer + .035 * g.beat * yes;
      gate.position.set(.199 * k, lift, .38 - .058 * k * k + .093 * offer + .033 * seek - .09 * fold);
      gate.rotation.y = .28 * k * (1 - .72 * w.listening) - .28 * offer;
      gate.scale.y = 1 - .86 * fold;
      const flash = yes * g.beat;
      rim.material.color.setHex(gold).lerp(warm, offer).lerp(cool, flash);
      lamp.signal(offer, flash);
      lamp.position.set(0, .061 + .047 * w.listening + .029 * (seek + echo + offer + flash), .047 * offer);
      lamp.scale.setScalar(.014 + .016 * offer + .008 * (seek + echo + flash));
      if (rank === 1) {
        const hand = k > 0 ? g.right : g.left;
        hand.copy(gate.position).add(root.position);
        hand.y -= .032;
      }
      if (!i) continue;
      const prev = gates[i-1]!.gate.position;
      span.subVectors(gate.position, prev);
      stamp.position.copy(prev).lerp(gate.position, .5);
      stamp.position.y -= .009;
      stamp.scale.set(.012, .008, span.length());
      stamp.quaternion.setFromUnitVectors(axis, span.normalize());
      stamp.updateMatrix();
      links.setMatrixAt(i-1, stamp.matrix);
    }
    links.instanceMatrix.needsUpdate = true;
  };
};

export const create = () => perform({
  cut: 'blazer', sitter: 'arcade', finish: 'slice', anchor: 'orbit',
  spacing: 0.02, stride: 0.018,
}, instrument);
