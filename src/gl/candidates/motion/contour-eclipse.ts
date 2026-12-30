import { perform } from './perform';
import { Color, Group, Mesh, SphereGeometry } from 'three';
import { finish, glow, TONE } from '../kit';
import { amber, gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

const honey = new Color(amber);
const clear = new Color(ivory);
const accepted = new Color(mint);
const lens = new SphereGeometry(1, 32, 18);

export const instrument: Instrument = root => {
  const dial = new Group();
  const rail = ring(.435, .009, TONE.bronze);
  const crown = ring(.438, .0046, gold);
  const wire = ring(.399, .0022, TONE.gilt);
  const gleam = ring(.438, .003, ivory, 1.72);
  const echo = ring(.399, .003, gold, 1.19);
  for (const edge of [rail, crown, wire, gleam, echo]) edge.rotation.x = 0;
  crown.position.z = .007;
  gleam.position.z = .011;
  echo.position.z = .003;
  dial.add(rail, crown, wire, gleam, echo);

  // Thin convex lenses ride on separate steps of the bezel.
  const sun = new Group();
  const moon = new Group();
  const disc = new Mesh(lens, ink(gold));
  disc.scale.set(.061, .061, .017);
  const glass = new Mesh(lens, finish(TONE.ink, .17, .52, TONE.ink, .72));
  glass.scale.set(.051, .051, .019);
  const limb = ring(.061, .0027, ivory);
  const lip = ring(.051, .0018, TONE.brass);
  const reflection = ring(.047, .0013, gold, 1.03);
  limb.rotation.x = lip.rotation.x = 0;
  reflection.rotation.set(0, 0, 1.44);
  reflection.position.z = .008;
  const halo = glow(gold, .39, .94);
  const flare = glow(mint, .52);
  const bead = light(.008);
  bead.position.set(.048, -.037, .012);
  sun.add(disc, limb, halo, flare, bead);
  moon.add(glass, lip, reflection);
  root.add(dial, sun, moon);

  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    const yes = w.approved;
    const voice = w.speaking * g.voice;
    const drift = Math.sin(g.t * .42);
    const search = Math.sin(g.t * 1.65);
    const flash = yes * g.beat;
    root.position.set(0, 1.156 + .024 * w.listening, -.066);
    dial.rotation.set(-.84 + .055 * w.listening - .09 * yes, 0,
      .41 + .031 * drift + .095 * w.thinking * search - .12 * wait, 'ZXY');
    const angle = -.28 + .15 * drift * w.idle + .84 * w.listening
      + .23 * search * w.thinking + .19 * voice - .19 * wait + .14 * yes;
    const gap = (2.33 + .24 * drift) * (w.idle + w.unbound) + 1.43 * w.listening
      + (.87 - .68 * search) * w.thinking + (1.85 - .38 * voice) * w.speaking + .098 * wait;
    const shadow = angle - gap;
    const radius = .399 + .039 * (wait + yes + w.thinking * (.5 + .5 * search));
    gleam.rotation.z = angle - .42;
    echo.rotation.z = shadow - .96;
    sun.position.set(.438 * Math.cos(angle), .438 * Math.sin(angle), 0).applyQuaternion(dial.quaternion);
    moon.position.set(radius * Math.cos(shadow), radius * Math.sin(shadow), 0).applyQuaternion(dial.quaternion);
    sun.position.z += .023;
    moon.position.z += .072;
    disc.material.color.setHex(gold).lerp(honey, wait).lerp(accepted, flash);
    crown.material.color.setHex(gold).lerp(honey, wait).lerp(accepted, flash);
    limb.material.color.copy(clear).lerp(accepted, flash);
    halo.material.color.copy(disc.material.color);
    halo.scale.setScalar(.39 + .15 * voice + .08 * wait);
    flare.material.opacity = flash;
    flare.scale.set(.72, .15, 1);
    bead.signal(wait, flash);
    bead.scale.setScalar(.008 + .006 * voice + .019 * flash);

    g.right.set(.368 + .028 * Math.sin(angle), root.position.y + sun.position.y - .081 + .13 * w.thinking,
      .184 + .041 * wait + .022 * w.thinking);
    g.left.set(-.329, .938 + .068 * w.listening + .065 * w.thinking * search + .046 * wait,
      .186 + .041 * w.thinking);
  };
};

export const create = () => perform({
  cut: 'cape', sitter: 'eclipse', finish: 'eclipse', anchor: 'orbit',
  spacing: 0.017, slim: true, lean: -0.13,
}, instrument);
