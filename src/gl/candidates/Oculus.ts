import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, TONE, finish, glow, rimLight, type Candidate } from './kit';

const { PI, sin, cos } = Math;
const tau = PI * 2;
type Section = [radius: number, height: number][];

function turn(profile: Section, segments = 80) {
  return new LatheGeometry(
    profile.map(([r, h]) => new Vector2(r, h)),
    segments,
  );
}
const bezel = (profile: Section) => turn(profile).rotateX(PI / 2);
const wire = (r: number, thickness: number, n = 80) => new TorusGeometry(r, thickness, 8, n);

function part(parent: Group) {
  const group = new Group();
  parent.add(group);
  return group;
}

function fittings(parent: Group, material: Material, ...parts: BufferGeometry[]) {
  parent.add(new Mesh(mergeGeometries(parts), material));
  for (const geometry of parts) geometry.dispose();
}

/** Each leaf has a rolled leading edge, a concave sweep and a tail under the next leaf.
 * Morph the two stops of the diaphragm on the GPU. The outer race stays put. */
function diaphragm(radius: number) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const pitch = tau / 10;
  const cuts = [0, 0.025, 0.055, 0.12, 0.3, 0.55, 0.8, 1, 1.17];
  const tints = [
    TONE.bronze,
    TONE.gilt,
    TONE.brass,
    TONE.bronze,
    TONE.bronze,
    TONE.bronze,
    TONE.walnut,
    TONE.graphite,
    TONE.graphite,
  ].map((c) => new Color(c));
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j <= 18; j++) {
      const u = j / 18;
      for (let k = 0; k < cuts.length; k++) {
        const v = cuts[k];
        const a = pitch * (i + v) + u * (1.22 - 0.55 * u);
        const r = radius + (0.188 - radius) * u;
        const z = 0.392 - 0.009 * v - 0.005 * u * u - (k === 0 ? 0.0025 : 0);
        const n = positions.length / 3;
        positions.push(r * cos(a), r * sin(a), z);
        tints[k].toArray(colors, n * 3);
        if (j && k) {
          const b = n - cuts.length;
          indices.push(b - 1, n - 1, n, b - 1, n, b);
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** The flutes die into the smooth ceramic at both ends of the drum. */
function drum() {
  const sections: Section = [
    [0.13, -0.512],
    [0.162, -0.507],
    [0.173, -0.499],
    [0.181, -0.485],
    [0.186, -0.467],
    [0.189, -0.449],
    [0.198, -0.4],
    [0.214, -0.349],
    [0.235, -0.315],
    [0.258, -0.291],
    [0.283, -0.275],
    [0.302, -0.266],
    [0.31, -0.255],
    [0.31, -0.24],
    [0.28, -0.23],
  ];
  const geometry = turn(sections, 24 * 12);
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const row = i % sections.length;
    const depth = Math.min(1, Math.max(0, (row - 2) / 3), Math.max(0, (12 - row) / 3));
    const flute = (0.5 + 0.5 * cos((tau * Math.floor(i / sections.length)) / 12)) ** 0.56;
    const s = 1 - depth * flute * 0.062;
    p.setXYZ(i, p.getX(i) * s, p.getY(i), p.getZ(i) * s);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function oculus(): Candidate {
  const root = new Group();
  const mount = part(root),
    body = part(mount),
    head = part(body),
    eye = part(head);
  const lift = part(mount),
    echo = part(mount);
  const bronze = finish(TONE.bronze, 0.31, 0.72, TONE.bronze, 0);
  const gold = finish(TONE.gilt, 0.24, 0.8, TONE.brass, 0);
  const dark = finish(TONE.graphite, 0.32, 0.46);
  const porcelain = finish(TONE.ceramic, 0.38, 0.055, TONE.travertine, 0);
  const line = finish(TONE.gilt, 0.28, 0.35, TONE.light);
  const lamp = finish(TONE.light, 0.24, 0.18, TONE.light);
  const dial = finish(TONE.ink, 0.21, 0.4);
  const mint = new Color(TONE.mint),
    light = new Color(TONE.light);

  // The roof curves over an undercut eave. The standing seams stop at the crown light.
  const roof: Section = [
    [0, -0.198],
    [0.231, -0.198],
    [0.304, -0.167],
    [0.34, -0.141],
    [0.355, -0.111],
    [0.361, -0.062],
    [0.361, -0.032],
  ];
  const rib: Vector3[] = [new Vector3(0, -0.049, 0.361)];
  for (let i = 0; i <= 24; i++) {
    const a = (1.367 * i) / 24;
    const r = 0.36 * cos(a),
      y = -0.016 + 0.33 * sin(a);
    roof.push([r, y]);
    rib.push(new Vector3(0, y, r));
  }
  roof.push([0, 0.304]);
  const seams: BufferGeometry[] = [];
  const rim = rimLight(TONE.light, { core: 0, power: 3.2 });
  head.add(new Mesh(turn(roof).scale(1.001, 1.001, 1.001), rim));
  for (let i = 0; i < 16; i++) {
    seams.push(new TubeGeometry(new CatmullRomCurve3(rib), 24, 0.0045, 6).rotateY(((i + 0.5) * tau) / 16));
  }
  fittings(
    head,
    bronze,
    turn(roof),
    turn([
      [0.324, -0.135],
      [0.373, -0.121],
      [0.38, -0.112],
      [0.382, -0.092],
      [0.377, -0.086],
      [0.342, -0.084],
    ]),
  );
  fittings(
    head,
    dark,
    turn([
      [0.35, -0.09],
      [0.364, -0.087],
      [0.366, -0.059],
      [0.35, -0.054],
    ]),
    turn([
      [0.068, 0.309],
      [0.063, 0.314],
      [0, 0.314],
    ]),
  );
  fittings(
    head,
    gold,
    ...seams,
    turn([
      [0.35, -0.06],
      [0.368, -0.06],
      [0.373, -0.053],
      [0.373, -0.046],
      [0.369, -0.041],
      [0.36, -0.04],
    ]),
    turn([
      [0.357, -0.136],
      [0.375, -0.128],
      [0.377, -0.12],
      [0.372, -0.116],
      [0.345, -0.116],
    ]),
    turn([
      [0.098, 0.298],
      [0.095, 0.312],
      [0.089, 0.318],
      [0.071, 0.318],
      [0.062, 0.312],
      [0.062, 0.301],
    ]),
  );
  fittings(
    head,
    line,
    turn([
      [0.364, -0.08],
      [0.367, -0.079],
      [0.367, -0.072],
      [0.364, -0.071],
    ]),
    wire(0.054, 0.004)
      .rotateX(PI / 2)
      .translate(0, 0.315, 0),
  );

  // Recessed objective, retaining collar and a divided scale like the hall's solar dial.
  fittings(
    eye,
    dark,
    bezel([
      [0, 0.176],
      [0.2, 0.176],
      [0.221, 0.24],
      [0.222, 0.335],
      [0.218, 0.363],
      [0.207, 0.398],
      [0.2, 0.408],
      [0.176, 0.408],
      [0.17, 0.401],
      [0.17, 0.362],
      [0, 0.36],
    ]),
  );
  fittings(
    eye,
    bronze,
    bezel([
      [0.207, 0.319],
      [0.228, 0.323],
      [0.231, 0.333],
      [0.231, 0.357],
      [0.226, 0.373],
      [0.215, 0.386],
      [0.211, 0.391],
      [0.205, 0.389],
      [0.203, 0.369],
    ]),
  );
  eye.position.z = 0.014;
  const ticks: BufferGeometry[] = [];
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    ticks.push(
      new SphereGeometry(1, 8, 4)
        .scale(major ? 0.0026 : 0.0013, major ? 0.008 : 0.0035, 0.0017)
        .translate(0, major ? 0.191 : 0.195, 0.408)
        .rotateZ((i * tau) / 60),
    );
  }
  fittings(
    eye,
    gold,
    ...ticks,
    wire(0.22, 0.005).translate(0, 0, 0.38),
    bezel([
      [0.203, 0.383],
      [0.212, 0.389],
      [0.213, 0.4],
      [0.209, 0.409],
      [0.203, 0.411],
      [0.2, 0.408],
      [0.2, 0.39],
    ]),
  );
  fittings(eye, line, wire(0.174, 0.0035).translate(0, 0, 0.404));
  fittings(
    eye,
    dial,
    bezel([
      [0.176, 0.368],
      [0.164, 0.376],
      [0, 0.376],
    ]),
  );
  const blades = diaphragm(0.0001),
    open = diaphragm(0.171);
  blades.morphAttributes.position = [open.getAttribute('position')];
  blades.morphAttributes.normal = [open.getAttribute('normal')];
  const patina = finish(TONE.lightHot, 0.38, 0.52);
  patina.vertexColors = true;
  const iris = new Mesh(blades, patina);
  eye.add(iris);
  const glass = finish(TONE.ink, 0.125, 0.32);
  glass.transparent = true;
  glass.depthWrite = false;
  glass.opacity = 0.24;
  const lens = new SphereGeometry(1, 64, 16, 0, tau, 0, PI / 2)
    .scale(0.171, 0.038, 0.171)
    .rotateX(PI / 2)
    .translate(0, 0, 0.4);
  const sheen = rimLight(TONE.light, { level: 0.12, core: 0 });
  eye.add(new Mesh(lens, glass), new Mesh(lens, sheen));
  // Two open arcs frame a request, like the divided ring behind the Steward in the hall.
  const invitation = part(eye);
  const arc = (start: number) => new TorusGeometry(0.254, 0.0055, 8, 36, 1.22).rotateZ(start - 0.61);
  fittings(invitation, line, arc(0), arc(PI));
  invitation.position.z = 0.423;
  const pupil = part(eye);
  const heart = new Mesh(new SphereGeometry(0.041, 40, 20), lamp);
  const orbit = new Mesh(wire(0.066, 0.0065), lamp);
  const bloom = glow(TONE.light, 0.32);
  pupil.add(heart, orbit, bloom);

  // The ball race is recessed, so the roof can bow independently of the flutes.
  fittings(body, porcelain, drum());
  body.add(new Mesh(drum().scale(1.001, 1, 1.001), rim));
  fittings(
    body,
    dark,
    turn([
      [0.12, -0.269],
      [0.204, -0.247],
      [0.221, -0.21],
      [0.213, -0.177],
      [0, -0.15],
    ]),
    turn([
      [0, -0.575],
      [0.088, -0.575],
      [0.15, -0.54],
      [0.157, -0.493],
      [0, -0.493],
    ]),
  );
  fittings(
    body,
    bronze,
    turn([
      [0.26, -0.264],
      [0.32, -0.255],
      [0.327, -0.241],
      [0.326, -0.224],
      [0.313, -0.217],
      [0.247, -0.213],
      [0.184, -0.213],
    ]),
    turn([
      [0.11, -0.565],
      [0.153, -0.544],
      [0.169, -0.524],
      [0.168, -0.503],
      [0.15, -0.494],
    ]),
  );
  fittings(
    body,
    gold,
    turn([
      [0.287, -0.272],
      [0.32, -0.261],
      [0.325, -0.255],
      [0.324, -0.248],
      [0.31, -0.247],
    ]),
    turn([
      [0.311, -0.228],
      [0.332, -0.227],
      [0.334, -0.217],
      [0.325, -0.211],
      [0.221, -0.211],
    ]),
    turn([
      [0.146, -0.53],
      [0.178, -0.516],
      [0.179, -0.505],
      [0.174, -0.498],
      [0.155, -0.496],
    ]),
  );
  fittings(
    body,
    line,
    turn([
      [0.21, -0.211],
      [0.224, -0.209],
      [0.224, -0.177],
      [0.207, -0.174],
    ]),
    turn([
      [0, -0.591],
      [0.074, -0.585],
      [0.102, -0.572],
      [0.118, -0.556],
      [0, -0.55],
    ]),
  );
  const down = glow(TONE.light, 0.41);
  down.position.y = -0.6;
  body.add(down);

  fittings(
    lift,
    gold,
    turn([
      [0.264, -0.014],
      [0.288, -0.012],
      [0.296, -0.006],
      [0.296, 0.006],
      [0.288, 0.012],
      [0.264, 0.014],
      [0.258, 0.008],
      [0.258, -0.008],
      [0.264, -0.014],
    ]),
  );
  fittings(lift, line, wire(0.297, 0.003).rotateX(PI / 2), wire(0.259, 0.006).rotateX(PI / 2));
  fittings(echo, line, wire(0.282, 0.008).rotateX(PI / 2));

  // Two counterweights travel along the hoop and come to rest on either side of the offering.
  const runners = part(lift),
    stops = [-0.278, 0.278];
  fittings(
    runners,
    bronze,
    ...stops.map((x) =>
      bezel([
        [0, -0.029],
        [0.023, -0.029],
        [0.03, -0.022],
        [0.031, 0.022],
        [0.024, 0.029],
        [0, 0.029],
      ]).translate(x, 0, 0),
    ),
  );
  fittings(
    runners,
    gold,
    ...stops.flatMap((x) => [-0.018, 0.018].map((z) => wire(0.03, 0.003, 24).translate(x, 0, z))),
  );
  fittings(runners, line, ...stops.map((x) => wire(0.031, 0.004, 24).translate(x, 0, 0)));
  const yaw = new Follow(0, 0.085),
    pitch = new Follow(0, 0.1);
  return {
    root,
    update(f) {
      const {
        listening: hear,
        thinking: think,
        speaking: speak,
        approved: yes,
        unbound: off,
        'needs-you': ask,
      } = f.weight;
      const live = 1 - off,
        t = f.reduced ? 0 : f.time,
        dt = f.reduced ? 0 : f.dt;
      const beat = f.reduced ? 0 : f.beat,
        v = f.reduced ? 0.45 * speak : f.voice * speak;
      const bob = f.reduced ? 0 : sin(t * 1.86) * live;
      const arrive = f.presence,
        load = 1 - arrive;
      const x = yaw.to(f.look.yaw * live, dt),
        y = pitch.to(f.look.pitch * live, dt);
      mount.visible = arrive > 0;
      mount.scale.setScalar(arrive);
      mount.position.y = 1.365 + 0.022 * bob + 0.032 * hear - 0.048 * think - 0.13 * off + 0.021 * yes - 0.19 * load;
      body.rotation.set(0.088 * Math.tanh(f.travel.z) + 0.09 * ask, 0, -0.11 * Math.tanh(f.travel.x));
      head.position.set(0, 0.026 * hear + 0.03 * v + 0.02 * beat - 0.01 * off + 0.055 * load, 0.016 * ask);
      head.rotation.set(
        -0.48 * y - 0.09 * hear + 0.18 * think + 0.232 * yes * beat + 0.135 * off - 0.095 * v,
        0.77 * x - 0.39 * think + 0.54 * load + 0.045 * think * sin(t * 3),
        0.22 * hear - 0.13 * ask + 0.05 * speak,
        'YXZ',
      );
      // Raise the gimbal just enough for the near edge of the eave to clear the collar.
      const tilt = Math.hypot(head.rotation.z, head.rotation.x);
      head.position.y += Math.max(0, 0.255 * tilt - 0.032);
      // When looking up, the front rim can rise past the crown. Let the suspension
      // give way instead of cutting off the nod at the top of its travel.
      const rise = Math.max(0, -head.rotation.x - body.rotation.x + Math.abs(body.rotation.z) * 0.5);
      mount.position.y -= Math.max(0, rise - 0.15) * 0.31;
      const aperture = Math.min(
        1,
        0.66 * live + 0.32 * hear - 0.42 * think + 0.21 * ask + 0.23 * yes - 0.12 * speak + 0.36 * v + 0.105 * beat,
      );
      iris.morphTargetInfluences![0] = aperture;
      iris.rotation.z = -1.6 * aperture + 0.45 * think * sin(3.6 * t) + load;
      pupil.position.set(0.052 * x * aperture, 0.06 * y * aperture, 0.38 + 0.084 * ask);
      bloom.position.z = 0.056 + 0.016 * hear + 0.016 * ask + 0.021 * v;
      invitation.visible = ask > 0.13;
      invitation.scale.setScalar(ask * (1 + 0.045 * sin(t * 3.1) + 0.13 * beat));
      heart.visible = yes < 0.96 && off < 0.995;
      heart.scale.setScalar(live * (1 + 0.32 * hear + 0.38 * ask + 0.52 * v - 0.56 * think - yes));
      orbit.scale.setScalar(live * (1 + 0.49 * hear + 0.48 * ask + 0.42 * v - 0.55 * think + 0.54 * yes));
      orbit.scale.z *= 1 + yes;
      runners.rotation.y = live * (1 - ask) * 1.32 * sin(t * 0.84) + 0.65 * beat;
      lift.position.z = ask * 0.153;
      lift.position.y = -0.72 + 0.048 * ask - 0.026 * bob + 0.43 * think + 0.105 * off + 0.064 * beat + 0.12 * load;
      lift.rotation.set(0.1 + 0.19 * ask + 0.16 * think, 0, -0.22 * hear + 0.33 * think);
      lift.scale.setScalar(
        1 + 0.6 * Math.min(1, think * 1.8) + (1 - think) * (0.29 * ask + 0.25 * yes + 0.15 * v) - 0.47 * off,
      );
      echo.visible = speak > 0.01;
      echo.position.y = lift.position.y - 0.082 - 0.075 * v;
      echo.scale.setScalar(speak * (1.16 + 0.4 * v));
      echo.rotation.x = 0.1;
      const hue = lamp.emissive.copy(light).lerp(mint, yes);
      lamp.color.copy(hue);
      line.emissive.copy(hue);
      bloom.material.color.copy(hue);
      down.material.color.copy(hue);
      lamp.emissiveIntensity = 2.1 + 1.6 * v + beat;
      line.emissiveIntensity = live * (1.2 + v + beat + f.night);
      bloom.material.opacity = live * (0.59 + f.night * 0.4 + 0.36 * v + 0.3 * ask - 0.3 * think);
      down.material.opacity = live * (0.45 + f.night * 0.45 + 0.42 * v);
      rim.uniforms.level.value = live * (0.025 + 0.29 * f.night);
      sheen.uniforms.level.value = live * (0.09 + 0.22 * f.night);
      bronze.emissiveIntensity = f.night * live * 0.23;
      gold.emissiveIntensity = f.night * live * 0.18;
      porcelain.emissiveIntensity = f.night * live * 0.11;
    },
  };
}
