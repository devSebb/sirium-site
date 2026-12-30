import { perform } from './perform';
import { Color, Group, Mesh, type Material } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { finish, TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

export const instrument: Instrument = root => {
  const calf = finish(TONE.walnut, .74, 0, TONE.walnut, .24);
  const brass = finish(TONE.brass, .32, .66, TONE.bronze, .45);
  const tooling = ink(gold), edge = ink(ivory);
  function slab(parent: Group, mat: Material, w: number, h: number, d: number,
                x: number, y: number, z: number) {
    const mesh = new Mesh(new RoundedBoxGeometry(w, h, d, 1, Math.min(.006, h / 2, d / 2)), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  const lid = new Group(), page = new Group();
  root.add(lid, page);
  lid.position.set(0, .035, -.094);
  slab(root, calf, .414, .014, .2, 0, .007, 0);
  slab(root, brass, .418, .005, .203, 0, .015, 0);
  slab(root, brass, .422, .038, .015, 0, .022, -.095);
  slab(root, tooling, .392, .002, .002, 0, .015, .1015);
  slab(lid, brass, .418, .005, .203, 0, 0, .094);
  slab(lid, calf, .414, .013, .2, 0, .008, .094);
  for (const side of [-1, 1]) {
    slab(lid, tooling, .003, .016, .2, side * .177, .007, .094);
    slab(lid, brass, .023, .018, .026, side * .195, .007, .183);
  }
  slab(lid, brass, .052, .021, .026, 0, .004, .187);
  const clasp = light(.007);
  clasp.position.set(0, .003, .201);
  lid.add(clasp);

  // Local +Y runs up the sheet from its leading edge.
  const frost = finish(TONE.ceramic, .48, .12, ivory, .56);
  frost.transparent = true;
  frost.opacity = .84;
  slab(page, frost, .354, .164, .007, 0, 0, 0);
  slab(page, edge, .35, .003, .008, 0, .08, 0);
  const foil = finish(TONE.bronze, .3, .5, TONE.brass, .42);
  const arch = ring(.031, .003, gold, Math.PI);
  arch.rotation.x = 0;
  arch.position.set(-.102, .009, .005);
  page.add(arch);
  for (const x of [-.133, -.071]) slab(page, tooling, .006, .046, .003, x, -.014, .005);
  for (const [y, width] of [[.029, .145], [.006, .116], [-.029, .068]] as const)
    slab(page, foil, width, .003, .002, width / 2 - .012, y, .005);
  const glint = light(.009, mint);
  page.add(glint);
  const dots = Array.from({ length: 4 }, () => {
    const dot = new Mesh(clasp.geometry, edge);
    root.add(dot);
    return dot;
  });
  const honey = new Color(amber), milk = new Color(ivory), jade = new Color(mint);
  return g => {
    const w = g.weight, wait = w['needs-you'], ok = w.approved;
    const progress = Math.min(1, g.phase / 1.05);
    const returning = g.mood === 'approved' ? ok * (1 - progress ** 3) : 0;
    const offer = wait + returning;
    const part = .12 * w.thinking + (.12 + .58 * g.voice) * w.speaking;
    lid.rotation.x = -1.53 * offer - part;
    page.rotation.x = -Math.PI / 2 + 1.14 * offer;
    page.position.set(0, .024 + .091 * offer, .006 + .113 * offer);
    frost.emissive.copy(milk).lerp(honey, wait).lerp(jade, returning);
    edge.color.copy(milk).lerp(jade, ok);
    glint.visible = returning > .01;
    glint.position.set(.34 * (progress - .5), .048, .01);
    glint.signal(0, 1);
    clasp.signal(wait, ok);
    clasp.scale.setScalar(.006 + .005 * ok + .003 * w.listening);
    const lift = .026 * w.listening + .018 * offer - .018 * ok;
    root.position.y += lift;
    g.left.y += lift;
    g.right.y += lift;
    const cycle = g.reduced ? 1.9 : g.t % 2.6;
    for (let i = 0; i < dots.length; i++) {
      const p = Math.min(1, Math.max(0, (cycle - i * .14) / 1.65));
      const dot = dots[i]!;
      dot.position.set(-.19 + .32 * p - .009 * i, .023, .102);
      dot.scale.setScalar(.004 * w.thinking * Math.min(1, p * 8, (2.6 - cycle) * 4));
      dot.visible = dot.scale.x > .0001;
    }
  };
};

export const create = () => perform({
  cut: 'shirt', hair: 'cropped', finish: 'grain', anchor: 'table',
  spacing: 0.014, glasses: true,
}, instrument);
