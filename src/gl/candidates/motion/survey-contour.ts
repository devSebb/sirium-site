import { perform } from './perform';
import { Color, Group } from 'three';
import { TONE } from '../kit';
import { amber, gold, ivory, light, mint, ring, type Instrument } from './instrument';

const turn = Math.PI * 2;
const third = turn / 3;
const radius = .111;
const champagne = new Color(gold);
const honey = new Color(amber);
const white = new Color(ivory);

export const instrument: Instrument = root => {
  // Work in the plane of the dial, with local Z pointing up when level.
  const dial = new Group();
  root.add(dial);
  const arcs = [-1, 0, 1].map(index => {
    const carrier = new Group();
    dial.add(carrier);
    const edge = ring(radius, .0042, TONE.bronze, third);
    const band = ring(radius, .0035, gold, third);
    const lip = ring(radius - .003, .0012, ivory, third);
    for (const mesh of [edge, band, lip]) {
      mesh.rotation.set(0, 0, -third / 2);
      carrier.add(mesh);
    }
    edge.position.z = -.0016;
    band.position.z = .001;
    lip.position.z = .002;
    return { carrier, band, lip, index };
  });

  // A short tangent of concentrated light, like a bevel catching a window.
  const focus = new Group();
  arcs[1]!.carrier.add(focus);
  const glint = light(.006);
  glint.position.set(radius, 0, .004);
  const streak = ring(radius, .0019, ivory, .39);
  streak.rotation.set(0, 0, -.195);
  streak.position.z = .0045;
  focus.add(glint, streak);

  const seal = ring(radius, .0047, mint);
  seal.rotation.set(0, 0, -turn / 4);
  seal.position.z = .003;
  seal.material.transparent = true;
  seal.material.depthWrite = false;
  dial.add(seal);
  const leading = light(.007);
  dial.add(leading);

  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    const split = w.thinking;
    const pulse = g.voice * w.speaking;
    const sweep = Math.min(1, g.phase / .78);
    const flash = w.approved * Math.max(0, 1 - Math.max(0, g.phase - .8) / .44);
    const reach = .052 * wait + .018 * w.listening;
    const lift = .037 * w.listening + .027 * wait - .019 * w.approved;
    root.position.x -= reach * .5;
    root.position.z += reach;
    root.position.y += lift;
    g.right.copy(root.position);
    g.right.y -= .055;
    // Leave room under the lower rim throughout the quarter turn.
    const tilt = wait * turn / 4;
    root.position.y += .092 * Math.sin(tilt) + .022 * split + .013 * w.approved;
    dial.rotation.x = tilt - turn / 4 + .105 * (1 - wait);
    dial.scale.setScalar(1 + .105 * pulse + .035 * w.speaking - .09 * w.approved);

    for (const { carrier, band, lip, index } of arcs) {
      const slide = Math.sin(g.t * 1.55 + index * third);
      carrier.rotation.z = index * third - .55 + split * (.78 * slide + .32 * index);
      carrier.position.z = split * index * .029;
      band.material.color.copy(champagne).lerp(honey, wait);
      lip.material.color.copy(white).lerp(honey, wait);
    }
    focus.rotation.z = .22 + .48 * w.listening + .35 * pulse - .79 * w.approved;
    glint.signal(wait, flash);
    glint.scale.setScalar(.006 + .003 * pulse + .002 * wait);
    streak.material.color.copy(white).lerp(honey, wait);

    seal.visible = flash > .001;
    seal.geometry.setDrawRange(0, Math.floor(72 * sweep) * 7 * 6);
    seal.material.opacity = flash;
    leading.visible = seal.visible && sweep < 1;
    leading.position.set(radius * Math.sin(turn * sweep), -radius * Math.cos(turn * sweep), .006);
    leading.signal(0, flash);
  };
};

export const create = () => perform({
  cut: 'coat', sitter: 'contour', finish: 'slice', anchor: 'palm',
  spacing: 0.015,
}, instrument);
