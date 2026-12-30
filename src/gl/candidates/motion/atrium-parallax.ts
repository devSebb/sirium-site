import { perform } from './perform';
import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, type Material } from 'three';
import { finish, TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

const box = new BoxGeometry();
const honey = new Color(amber);
const accepted = new Color(mint);
const warm = new Color(gold);

export const instrument: Instrument = root => {
  const bronze = finish(TONE.bronze, .38, .48, TONE.walnut, .32);
  const stone = finish(TONE.travertine, .78, 0, TONE.ceramic, .22);
  const glass = ink(gold);
  glass.transparent = true;
  glass.depthWrite = false;
  glass.opacity = .32;
  const matrix = new Matrix4();
  const floors = [0, 1, 2].map(i => {
    const deck = new Group();
    root.add(deck);
    function batch(material: Material, capacity: number) {
      const mesh = new InstancedMesh(box, material, capacity);
      mesh.count = 0;
      deck.add(mesh);
      return (x: number, y: number, z: number, w: number, h: number, d: number) => {
        matrix.makeScale(w, h, d).setPosition(x, y, z);
        mesh.setMatrixAt(mesh.count++, matrix);
      };
    }
    const edge = ink(gold);
    const rail = batch(edge, 36);
    const sill = batch(bronze, 16);
    const pane = batch(glass, 8);
    const pier = i < 2 ? batch(stone, 12) : undefined;
    // Two galleries flank a light well. Recess each successive terrace.
    const span = .21 - .019 * i;
    const width = span - .045;
    for (const s of [-1, 1]) {
      const x = s * (.045 + width / 2);
      const z = s * .063;
      pane(x, .007, 0, width, .008, .156);
      pane(0, .007, z, .09, .008, .034);
      sill(0, .005, s * .08, span * 2, .01, .009);
      rail(0, .012, s * .08, span * 2, .004, .01);
      sill(s * span, .005, 0, .008, .01, .16);
      rail(s * span, .012, 0, .005, .004, .16);
      rail(s * .045, .012, 0, .003, .003, .156);
      rail(0, .012, s * .046, .09, .003, .003);
      for (let j = 1; j <= 3; j++) rail(s * (.045 + width * j / 4), .012, 0, .002, .002, .156);
      if (!pier) continue;
      pane(s * .103, .046, .046, .113, .064, .004);
      pane(s * .157, .046, 0, .004, .064, .094);
      for (const u of [-1, 1]) {
        for (const offset of [.045, .101, .157]) {
          pier(s * offset, .046, u * .06, .013, .064, .014);
          sill(s * offset, .074, u * .06, .019, .008, .02);
        }
      }
      rail(s * .038, .027, .079, .005, .028, .006);
    }
    if (pier) {
      const arch = ring(.038, .0028, ivory, Math.PI);
      arch.rotation.x = 0;
      arch.position.set(0, .041, .079);
      deck.add(arch);
    }
    return { deck, edge, i };
  });
  const eye = ring(.046, .005, TONE.brass);
  const lip = ring(.042, .002, ivory);
  eye.position.y = lip.position.y = .018;
  floors[2]!.deck.add(eye, lip);
  const sun = light(.012);
  root.add(sun);

  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    const voice = w.speaking * g.voice;
    const wave = Math.sin(g.t * 1.6);
    const flash = w.approved * g.beat;
    const gap = .012 * w.idle + .021 * w.listening + (.046 + .012 * wave) * w.thinking
      + .052 * wait + .01 * w.speaking + .019 * voice;
    const lift = .027 * w.listening + .015 * wait - .012 * w.approved;
    root.position.y += lift;
    g.left.y += lift;
    g.right.y += lift;
    root.rotation.y = .12 * w.idle + .22 * w.listening + .12 * wave * w.thinking;
    for (const { deck, edge, i } of floors) {
      const direction = i === 1 ? 1 : i === 2 ? -.72 : 0;
      deck.position.set(direction * (.044 * wait + .032 * wave * w.thinking), i * (.078 + gap), 0);
      deck.rotation.z = direction * (.065 * wait + .05 * wave * w.thinking);
      edge.color.copy(warm).lerp(honey, i === 1 ? wait : 0).lerp(accepted, flash);
    }
    glass.opacity = .32 + .24 * voice + .14 * w.approved;
    sun.position.set(.044 * wait, .186 + gap * 2 - .13 * wait - (.08 + .075 * wave) * w.thinking, .079 * wait);
    sun.scale.setScalar(.012 + .007 * wait + .005 * voice);
    sun.signal(wait, flash);
    lip.material.color.setHex(ivory).lerp(accepted, flash);
  };
};

export const create = () => perform({
  cut: 'split', sitter: 'parallax', finish: 'slice', anchor: 'table',
  spacing: 0.033, stride: 0.081,
}, instrument);
