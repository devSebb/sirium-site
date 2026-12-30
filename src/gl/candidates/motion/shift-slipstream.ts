import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, Mesh,
  MeshBasicMaterial, SphereGeometry, Vector3,
} from 'three';
import { TONE, type Candidate } from '../kit';

const TAU = Math.PI * 2;
const STEPS = 32;
const SIDES = 5;
type Section = [number, number, number, number, number, number, number];
type Strand = { points: Vector3[]; width: number; phase: number; pulse: number };

export function create(): Candidate {
  const root = new Group();
  const figure = new Group();
  root.add(figure);
  root.scale.set(.965, 1, .965);
  const strands: Strand[] = [];

  function line(count: number, width: number, phase: number, pulse = 0) {
    const points = Array.from({ length: count }, () => new Vector3());
    strands.push({ points, width, phase, pulse });
    return points;
  }

  // Each muscle is an open skein. Oval cross sections describe the silhouette
  // while their changing twist gathers the filaments across the joints.
  function bundle(count: number, sections: Section[], width: number, pulse = 0) {
    const paths = Array.from({ length: count }, (_, i) =>
      line(sections.length, width * (i % 4 === 0 ? 1.65 : 0.72), i * 1.7, pulse));
    return (spread: number) => {
      for (let i = 0; i < count; i++) {
        for (let j = 0; j < sections.length; j++) {
          const [x, y, z, rx, ry, rz, twist] = sections[j];
          const a = TAU * i / count + twist;
          paths[i][j].set(
            x + Math.cos(a) * rx * spread,
            y + Math.sin(a) * ry * spread,
            z + Math.sin(a) * rz * spread,
          );
        }
      }
    };
  }

  const torso: Section[] = [
    [0, .84, -.12, .115, .023, .089, -.4],
    [0, .99, -.14, .084, .019, .075, .24],
    [0, 1.11, -.084, .091, .018, .076, .63],
    [0, 1.25, -.016, .139, .024, .102, .91],
    [0, 1.38, .046, .174, .032, .073, 1.34],
    [0, 1.45, .091, .082, .018, .054, 1.62],
    [0, 1.54, .147, .045, .015, .044, 1.89],
    [0, 1.59, .177, .044, .018, .053, 2.1],
  ];
  const ribcage = bundle(21, torso, .0058, .2);
  const stance: Section[] = [
    [.078, .89, -.12, .077, .009, .082, .3],
    [.079, .73, -.013, .068, .035, .069, .78],
    [.054, .49, .144, .045, .025, .052, 1.22],
    [.038, .31, .103, .052, .019, .056, 1.7],
    [.021, .088, .077, .028, .008, .029, 2],
    [.022, .031, .138, .04, .009, .027, 2.45],
    [.024, .018, .226, .041, .003, .01, 2.8],
  ];
  const planted = bundle(13, stance, .0052);
  const lifted: Section[] = [
    [-.076, .88, -.144, .068, .02, .071, .9],
    [-.096, .715, -.223, .067, .018, .058, 1.38],
    [-.119, .49, -.302, .044, .034, .035, 1.8],
    [-.125, .512, -.436, .044, .045, -.012, 2.25],
    [-.127, .603, -.523, .026, .025, .008, 2.7],
    [-.129, .549, -.545, .032, .018, .014, 3.1],
    [-.13, .477, -.565, .033, .009, .009, 3.4],
  ];
  const rearLeg = bundle(12, lifted, .0049);

  const arms = [-1, 1].map((side) => {
    const sections: Section[] = [
      [side * .118, 1.37, .046, .056, .06, .058, .2],
      [side * .2, 1.31, .016, .053, .049, .047, .66],
      [side * .231, 1.12, .017, .03, .029, .031, 1.12],
      [side * .239, 1.15, .113, .036, .034, .037, 1.64],
      [side * .249, 1.27, .24, .023, .023, .023, 2.1],
      [side * .251, 1.318, .263, .028, .026, .02, 2.4],
    ];
    return {
      side, sections, skin: bundle(11, sections, .0041, 1),
      fingers: Array.from({ length: 5 }, (_, i) => line(5, .0034, i, 1)),
    };
  });

  // Meridians converge along a sculpted nose, mouth and chin. The scalp
  // filaments continue beyond the skull in long, wind-swept strokes.
  const profile = [
    [1.545, .208, .024, .024], [1.574, .236, .045, .034],
    [1.602, .254, .059, .063], [1.621, .249, .063, .067],
    [1.636, .260, .064, .075], [1.65, .256, .068, .083],
    [1.665, .283, .066, .094], [1.682, .265, .067, .086],
    [1.71, .256, .069, .081], [1.745, .246, .065, .075],
    [1.781, .218, .052, .059], [1.797, .174, .022, .024],
  ];
  const face = Array.from({ length: 17 }, (_, i) => line(profile.length, i === 0 ? .005 : .0028, i));
  const hair = Array.from({ length: 16 }, (_, i) => line(7, i % 4 === 0 ? .008 : .0034, i));
  const streamers = Array.from({ length: 4 }, (_, i) => line(6, i === 1 ? .005 : .0029, i));
  const circuits = [line(17, .0032, 0), line(17, .0024, 1)];
  const beads = Array.from({ length: 6 }, (_, i) => {
    const bead = new Mesh(new SphereGeometry(i === 0 ? .017 : .009, 10, 8),
      new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false }));
    figure.add(bead);
    return bead;
  });

  const positions = new Float32Array(strands.length * (STEPS + 1) * SIDES * 3);
  const colors = new Float32Array(positions.length);
  const indices: number[] = [];
  for (let s = 0; s < strands.length; s++) {
    for (let j = 0; j < STEPS; j++) {
      for (let k = 0; k < SIDES; k++) {
        const a = (s * (STEPS + 1) + j) * SIDES;
        const b = a + SIDES;
        const next = (k + 1) % SIDES;
        indices.push(a + k, a + next, b + k, a + next, b + next, b + k);
      }
    }
  }
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
  const color = new BufferAttribute(colors, 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', color);
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  mesh.frustumCulled = false;
  figure.add(mesh);

  const center = new Vector3();
  const previous = new Vector3();
  const next = new Vector3();
  const tangent = new Vector3();
  const normal = new Vector3();
  const binormal = new Vector3();
  const reference = new Vector3(1, 0, 0);
  const vertical = new Vector3(0, 1, 0);
  const brass = new Color(TONE.bronze);
  const hot = new Color(TONE.lightHot);
  const amber = new Color(TONE.amber);
  const mint = new Color(TONE.mint);
  const gold = new Color(TONE.light).lerp(new Color(TONE.gilt), .26);

  function sample(points: Vector3[], u: number, out: Vector3) {
    const p = Math.max(0, Math.min(1, u)) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(p));
    const f = p - i;
    const a = points[Math.max(0, i - 1)];
    const b = points[i];
    const c = points[i + 1];
    const d = points[Math.min(i + 2, points.length - 1)];
    out.copy(b).addScaledVector(a, -.5 * f * (1 - f) ** 2)
      .addScaledVector(b, f * f * (1.5 * f - 2.5))
      .addScaledVector(c, f * (.5 + f * (2 - 1.5 * f)))
      .addScaledVector(d, -.5 * f * f * (1 - f));
  }

  return {
    root,
    update(frame) {
      const w = frame.weight;
      const t = frame.reduced ? 0 : frame.time;
      const beat = frame.reduced ? 0 : frame.beat;
      const voice = frame.reduced ? .3 * w.speaking : frame.voice;
      const arrival = 1 - frame.presence;
      const away = w.unbound;
      const motion = frame.reduced ? 0 : Math.min(1, Math.hypot(frame.travel.x, frame.travel.z));
      const cadence = Math.sin(t * 8) * motion;
      const breath = Math.sin(t * 2.2);
      const offer = w['needs-you'];
      const release = w.approved;
      const listen = w.listening;
      const thought = w.thinking;
      const speak = w.speaking;
      const dip = .095 * arrival + .026 * away + .012 * cadence;
      const lean = .039 * away + .031 * motion - .031 * listen;
      figure.visible = frame.presence > .005;
      figure.scale.setScalar(1 - .36 * arrival - .09 * away);
      figure.position.z = -.12 * arrival + .14 * away;
      figure.rotation.y = .62 + .72 * away + .16 * frame.look.yaw - .44 * listen;
      ribcage(1 + .036 * breath + .035 * voice);
      planted(1);
      for (let i = 0; i < lifted.length; i++) {
        lifted[i][1] -= .015 * cadence * i / 6;
      }
      rearLeg(1);
      for (let i = 0; i < lifted.length; i++) {
        lifted[i][1] += .015 * cadence * i / 6;
      }

      for (const { side, sections, skin, fingers } of arms) {
        const front = side === -1;
        const palm = sections[5];
        const wrist = sections[4];
        const elbow = sections[2];
        palm[0] = side * (.25 - .074 * thought - (front ? .11 * listen : 0) + (front ? .055 * offer : 0));
        palm[1] = (front ? 1.355 : 1.03) + (front ? .212 * listen - .1 * offer : 0)
          + thought * (front ? -.137 : .19) + speak * (front ? -.01 : .15)
          + release * (front ? .05 + .055 * beat : .02) + .008 * breath - dip;
        palm[2] = (front ? .392 : -.348) + (front ? -.175 * listen + .07 * offer : 0)
          + thought * (front ? -.101 : .62) + speak * (front ? -.03 : .52)
          + (front ? .047 * release : 0) + .028 * cadence * side + lean;
        elbow[1] = (front ? 1.114 : 1.23) - dip;
        elbow[2] = (front ? .178 : -.205) + (front ? -.03 * listen : .26 * thought + .22 * speak) + lean;
        sections[0][1] = 1.37 - dip;
        sections[1][1] = 1.32 - dip;
        for (const j of [3, 4]) {
          const blend = j === 3 ? .48 : .82;
          for (let axis = 0; axis < 3; axis++) {
            sections[j][axis] = elbow[axis] + blend * (palm[axis] - elbow[axis]);
          }
        }
        skin(1);
        for (let i = 0; i < fingers.length; i++) {
          const offset = (i - 2) * .013;
          for (let j = 0; j < 5; j++) {
            const u = j / 4;
            const curled = front ? 1 - listen * .69 - offer * .72 : .20;
            fingers[i][j].set(
              palm[0] + offset * (.76 + .36 * u) + (palm[0] - wrist[0]) * u * .57,
              palm[1] + (front ? 1 : -1) * .047 * Math.sin(u * (1.75 + curled)) - .007 * Math.abs(i - 2),
              palm[2] + (front ? .046 : -.048) * u - (front ? .056 : .01) * curled * u ** 2,
            );
          }
        }
      }

      const turn = frame.look.yaw * .45 - .24 * listen;
      const pitch = frame.look.pitch * .52 + .1 * thought;
      function headPoint(p: Vector3, x: number, y: number, z: number) {
        const h = y - 1.55;
        const d = z - .153;
        const yp = h * Math.cos(pitch) - d * Math.sin(pitch);
        const zp = d * Math.cos(pitch) + h * Math.sin(pitch);
        p.set(x * Math.cos(turn) + zp * Math.sin(turn), 1.55 + yp - dip,
          .153 + zp * Math.cos(turn) - x * Math.sin(turn) + lean);
      }
      for (let i = 0; i < face.length; i++) {
        const a = TAU * i / face.length;
        for (let j = 0; j < profile.length; j++) {
          const [y, front, width, depth] = profile[j];
          headPoint(face[i][j], Math.sin(a) * width, y, .245 + (front - .245) * Math.max(0, Math.cos(a)) ** 4 + (Math.cos(a) - 1) * depth);
        }
      }
      for (let i = 0; i < hair.length; i++) {
        const a = (i / 15 - .5) * Math.PI;
        for (let j = 0; j < 7; j++) {
          const u = j / 6;
          headPoint(hair[i][j], Math.sin(a) * (.061 + .028 * u),
            1.723 + .075 * Math.sin(u * 3.4 + .34) - .043 * Math.abs(Math.sin(a))
              - .032 * u + .011 * u * Math.sin(t * 2.5 + i * .24),
            .22 - u * (.34 + .071 * Math.cos(a) + .04 * motion));
        }
      }

      const back = arms[1].sections[5];
      for (let i = 0; i < streamers.length; i++) {
        for (let j = 0; j < 6; j++) {
          const u = j / 5;
          streamers[i][j].set(back[0] * (1 - .71 * u) + .017 * i * u,
            back[1] - (.14 + .5 * arrival) * u + .053 * Math.sin(u * 4.7 + i * .49 - t * 2) * u,
            back[2] + (-.548 - back[2]) * u);
        }
      }
      const lead = arms[0].sections[5];
      for (let i = 0; i < circuits.length; i++) {
        for (let j = 0; j <= 16; j++) {
          const a = TAU * j / 16 + i * Math.PI;
          circuits[i][j].set(
            lead[0] * (1 - thought) + (.046 + .147 * thought) * Math.sin(a),
            lead[1] + .057 * ((1 - thought) * Math.sin(a) + thought * Math.sin(2 * a)),
            lead[2] + .037 * Math.cos(a),
          );
        }
      }

      for (let i = 0; i < beads.length; i++) {
        const bead = beads[i];
        bead.visible = i < 2 || offer + thought < .4;
        if (thought > .5 || offer > .5) {
          sample(circuits[i % 2], offer > .5 ? .25 + i * .5 : (t * .43 + i * .5) % 1, bead.position);
        } else {
          sample(streamers[1], (.16 * i + t * (.13 + .67 * release)) % 1, bead.position);
        }
        bead.material.color.copy(hot).lerp(amber, offer).lerp(mint, release);
        bead.scale.setScalar(1 - .59 * arrival);
      }

      let offset = 0;
      for (const strand of strands) {
        const circuit = strand.points === circuits[0] || strand.points === circuits[1];
        const reveal = circuit ? Math.max(.001, offer + thought) : 1;
        const core = strand.points === streamers[1] ? release * .7 : 0;
        for (let j = 0; j <= STEPS; j++) {
          const u = j / STEPS;
          sample(strand.points, u, center);
          sample(strand.points, u - .003, previous);
          sample(strand.points, u + .003, next);
          tangent.subVectors(next, previous).normalize();
          normal.crossVectors(Math.abs(tangent.x) < .88 ? reference : vertical, tangent).normalize();
          binormal.crossVectors(tangent, normal);
          const shimmer = .5 + .5 * Math.sin(u * 15 - t * 5.8 + strand.phase * .22);
          const pulse = voice * strand.pulse * (.5 + .5 * Math.cos(u * 12 - t * 12));
          const radius = strand.width * reveal * (.24 + .76 * Math.sin(Math.PI * u) ** .36)
            * (1 + pulse * .36);
          // Keep the figure supported while the upper strands settle into their run.
          if (strand.pulse === .2) {
            center.y -= dip * u;
            center.z += lean * u;
          }
          for (let k = 0; k < SIDES; k++) {
            const a = TAU * k / SIDES;
            const x = Math.cos(a) * radius;
            const y = Math.sin(a) * radius * .78;
            positions[offset] = center.x + normal.x * x + binormal.x * y;
            positions[offset + 1] = Math.max(.005, center.y + normal.y * x + binormal.y * y);
            positions[offset + 2] = center.z + normal.z * x + binormal.z * y;
            const bright = .38 + .25 * frame.night + .16 * shimmer + .26 * Math.cos(a - .7) + .13 * pulse;
            colors[offset] = brass.r + (gold.r - brass.r) * bright + .28 * bright ** 3;
            colors[offset + 1] = brass.g + (gold.g - brass.g) * bright + .16 * bright ** 3 + .16 * core;
            colors[offset + 2] = brass.b + (gold.b - brass.b) * bright + .21 * core;
            offset += 3;
          }
        }
      }
      position.needsUpdate = true;
      color.needsUpdate = true;
    },
  };
}
