import { perform } from './perform';
import { BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Mesh, Path, Shape, ShapeGeometry, Vector2 } from 'three';
import { glow, TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

export const instrument: Instrument = root => {
  // The outer arc is concentric with the axle. Each leaf has a pierced round arch.
  const leaf = new Shape();
  leaf.moveTo(-.006, 0);
  leaf.lineTo(-.033, .18);
  leaf.absarc(0, 0, .187, Math.PI / 2 + .15, Math.PI / 2 - .15, true);
  leaf.lineTo(.033, .18);
  leaf.lineTo(.006, 0);
  leaf.closePath();
  const door = new Path();
  door.moveTo(.0115, .094);
  door.absarc(0, .145, .0115, 0, Math.PI);
  door.lineTo(-.0115, .094);
  door.closePath();
  leaf.holes.push(door);
  const pane = new ShapeGeometry(leaf, 12);
  const smoke = ink(TONE.ink);
  smoke.side = DoubleSide;
  smoke.transparent = smoke.forceSinglePass = true;
  smoke.opacity = .61;
  smoke.depthWrite = false;

  // Brass returns along the cut faces and a narrow polished lip facing the viewer.
  const xyz: number[] = [], rgb: number[] = [];
  const brass = new Color(TONE.brass), hot = new Color(ivory), honey = new Color(gold);
  function trim(points: Vector2[], width: number) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const k = width / a.distanceTo(b);
      const dx = (b.y - a.y) * k, dy = (a.x - b.x) * k;
      for (const wall of [true, false]) for (const j of [0, 1, 2, 2, 1, 3]) {
        const p = j & 1 ? a : b;
        const inset = !wall && j >= 2;
        xyz.push(p.x + (inset ? dx : 0), p.y + (inset ? dy : 0), wall && j >= 2 ? -.0014 : .0014);
        const c = wall ? brass : inset ? honey : hot;
        rgb.push(c.r, c.g, c.b);
      }
    }
  }
  trim(leaf.getPoints(12), .0042);
  trim(door.getPoints(12), .0021);
  const edging = new BufferGeometry();
  edging.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  edging.setAttribute('color', new Float32BufferAttribute(rgb, 3));
  const leaves = Array.from({ length: 7 }, (_, i) => {
    const plate = new Mesh(pane, smoke);
    plate.position.z = (i - 3) * .0036;
    const rim = new Mesh(edging, ink());
    rim.material.side = DoubleSide;
    rim.material.vertexColors = true;
    const shine = glow(gold, .068);
    shine.position.set(0, .185, .003);
    plate.add(rim, shine);
    root.add(plate);
    return { plate, rim, shine };
  });
  const hub = new Mesh(new CylinderGeometry(.019, .019, .03, 32), ink(TONE.bronze));
  hub.rotation.x = Math.PI / 2;
  const bezel = ring(.016, .0023);
  bezel.rotation.x = 0;
  bezel.position.z = .016;
  const pivot = light(.008);
  pivot.position.z = .018;
  root.add(hub, bezel, pivot);
  const wait = new Color(amber), yes = new Color(mint), clear = new Color(0xffffff);
  return g => {
    const w = g.weight, ask = w['needs-you'], pulse = w.approved * g.beat;
    const breath = Math.sin(g.t * .63), scan = Math.sin(g.t * 1.78), stress = w.speaking * g.voice;
    const lift = .052 * w.listening + .032 * ask + .018 * w.thinking + .012 * stress - .042 * w.approved;
    root.scale.setScalar(1.18);
    root.position.set(.221, 1.17 + lift, .26);
    g.right.copy(root.position).y -= .055;
    root.rotation.set(-.07, .08 * breath, -.16 + .21 * ask - .37 * w.approved + .22 * scan * w.thinking);
    const spread = (.331 + .045 * breath) * w.idle + .39 * w.listening + .45 * ask
      + (.22 + .146 * scan) * w.thinking + .245 * w.speaking + .135 * stress + .026 * w.approved + .35 * pulse;
    const sweep = 3 + 3.6 * (w.thinking * scan + (1 - w.thinking) * Math.sin(g.t * .87));
    for (let i = 0; i < leaves.length; i++) {
      const { plate, rim, shine } = leaves[i]!;
      plate.rotation.z = (3 - i) * spread * g.presence;
      const glint = Math.max(0, 1 - Math.abs(i - sweep)) ** 2;
      rim.material.color.copy(clear).multiplyScalar(.84 + glint).lerp(wait, ask).lerp(yes, pulse);
      shine.material.color.copy(honey).lerp(wait, ask).lerp(yes, pulse);
      shine.material.opacity = .12 + .83 * glint + .3 * ask + .5 * pulse;
    }
    pivot.signal(ask, pulse);
    pivot.scale.setScalar(.008 + .005 * ask + .003 * stress + .006 * pulse);
  };
};

export const create = () => perform({
  cut: 'split', sitter: 'iris', finish: 'silk', anchor: 'palm',
  spacing: 0.02, slim: true,
}, instrument);
