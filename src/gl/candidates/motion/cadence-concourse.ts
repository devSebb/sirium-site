import { perform } from './perform';
import { BackSide, Color, ConeGeometry, MathUtils, Mesh, Vector3 } from 'three';
import { TONE } from '../kit';
import { gold, ink, ivory, light, mint, ring, type Instrument } from './instrument';

export const instrument: Instrument = root => {
  // The two strokes share a silhouette, with a bronze underside for daylight.
  const rail = ring(.405, .006, TONE.bronze);
  const filament = ring(.405, .0045, gold);
  const arcs = [rail, filament];
  for (const arc of arcs) {
    // Group each cross-section's triangles so the stroke can draw around the waist.
    const index = arc.geometry.getIndex()!.array;
    const original = index.slice();
    for (let i = 0; i < 72; i++) {
      for (let j = 0; j < 7; j++) {
        const start = (j * 72 + i) * 6;
        index.set(original.subarray(start, start + 6), (i * 7 + j) * 6);
      }
    }
    arc.scale.y = .31 / .405;
    arc.rotation.x -= .195;
    root.add(arc);
  }
  filament.position.set(0, .0035, .0045);

  const rim = ink(gold);
  rim.side = BackSide;
  const pearls = [-1.22, -.68, -.23, .265, 1.18].map(angle => {
    const pearl = light(.041);
    const shell = new Mesh(pearl.geometry, rim);
    shell.scale.setScalar(1.1);
    pearl.add(shell);
    root.add(pearl);
    return { angle, pearl };
  });

  // The narrow end stays behind at the point of release.
  const trail = new Mesh(new ConeGeometry(.015, 1, 12), ink(ivory));
  const mintColor = new Color(mint);
  const up = new Vector3(0, 1, 0);
  const direction = new Vector3();
  const palm = new Vector3();
  root.add(trail);

  let progress = 0;
  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    if (g.mood === 'approved') progress = MathUtils.smoothstep(g.phase, .5, .98);
    const tap = g.mood === 'approved' ? w.approved * g.beat : 0;
    const release = w.approved * progress;
    const offer = wait + w.approved;
    const speak = w.speaking * (.035 + .104 * g.voice);
    const arrival = MathUtils.smoothstep(g.presence, .05, .95);
    for (const arc of arcs) {
      arc.geometry.setDrawRange(0, Math.round(72 * arrival) * 7 * 6);
    }

    for (let i = 0; i < pearls.length; i++) {
      const { angle, pearl } = pearls[i];
      const lead = i === 3;
      let a = angle;
      if (i === 2) a += .105 * w.thinking - .085 * w.listening;
      if (lead) a -= .14 * w.thinking + angle * w.listening;
      const front = Math.cos(a);
      const p = pearl.position;
      p.set(.405 * Math.sin(a), -.06 * front + .08 * (1 - arrival), .304 * front);
      let radius = .041;
      if (lead) {
        p.x += .094 * offer + .119 * release;
        p.y += speak + .225 * offer - .12 * release;
        p.z += .017 * offer + .039 * release;
        radius += .007 * wait + .009 * tap + .006 * w.listening;
        pearl.signal(wait, tap);
        trail.visible = release > .01;
        direction.set(-.119, .12, -.039).multiplyScalar(release);
        trail.position.copy(p).addScaledVector(direction, .5);
        trail.scale.y = direction.length();
        trail.quaternion.setFromUnitVectors(up, direction.normalize());
        trail.material.color.setHex(ivory).lerp(mintColor, tap);
      }
      pearl.scale.setScalar(radius * arrival);
    }

    // Maintain a hovering fingertip above the lamp through the tap, then withdraw.
    const reach = offer + w.speaking + w.thinking;
    if (reach > 0) {
      palm.set(.283 * offer + .157 * w.speaking + .113 * w.thinking + .026 * release,
        .331 * offer - .087 * tap + .13 * w.speaking + speak + .1 * w.thinking,
        .257 * offer + .26 * w.speaking + .248 * w.thinking);
      palm.divideScalar(reach).add(root.position);
      g.right.lerp(palm, reach);
    }
  };
};

export const create = () => perform({
  cut: 'shirt', sitter: 'concourse', finish: 'slice', anchor: 'orbit',
  spacing: 0.019,
}, instrument);
