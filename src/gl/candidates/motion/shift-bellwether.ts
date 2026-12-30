import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide,
  ExtrudeGeometry, Float32BufferAttribute, Group, InstancedMesh, LatheGeometry, MathUtils, Mesh,
  MeshBasicMaterial, Object3D, PlaneGeometry, ShaderMaterial, Shape, SphereGeometry, SplineCurve,
  TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Frame } from '../kit';

const BEARING = .44;
const WHEEL = .105;
const ARCH = .66;

const profile = (points: number[][]) => {
  const samples = new SplineCurve(points.map(([y, r]) => new Vector2(y, r))).getPoints(80);
  return (y: number) => {
    let i = 1;
    while (i < samples.length - 1 && samples[i].x < y) i++;
    const a = samples[i - 1];
    const b = samples[i];
    return MathUtils.lerp(a.y, b.y, MathUtils.clamp((y - a.x) / (b.x - a.x || 1), 0, 1));
  };
};

const bellRadius = profile([[.62, .368], [.76, .335], [.92, .303], [1.07, .274], [1.19, .238], [1.28, .19], [1.34, .132], [1.372, .096]]);
const skirtRadius = profile([[.212, .5], [.33, .438], [.48, .378], [.64, .322], [.8, .288]]);

/** Lower edge of the walnut: a long mantle at the sides, an arched serving hatch in front. */
function hem(angle: number) {
  const a = Math.abs(angle);
  if (a < ARCH) return .765 + .205 * Math.pow(1 - Math.pow(a / ARCH, 4), .5);
  return MathUtils.lerp(.765, .625, MathUtils.smoothstep(a, ARCH, ARCH + .11));
}

const around = (angle: number, r: number, y: number) => new Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r);

function surface(columns: number, rows: number, at: (u: number, v: number, p: Vector3) => number, base: number, flat: boolean) {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const point = new Vector3();
  const tint = new Color();
  for (let i = 0; i <= columns; i++) {
    for (let j = 0; j <= rows; j++) {
      const shade = at(i / columns, j / rows, point);
      positions.push(point.x, point.y, point.z);
      tint.set(base).multiplyScalar(shade);
      colors.push(tint.r, tint.g, tint.b);
    }
  }
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j;
      const b = a + rows + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  let geometry = new BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  if (flat) geometry = geometry.toNonIndexed();
  geometry.computeVertexNormals();
  return geometry;
}

const tube = (points: Vector3[], radius: number, segments = 32, sides = 8, closed = false) =>
  new TubeGeometry(new CatmullRomCurve3(points, closed), segments, radius, sides, closed);

const lathe = (points: number[][], segments = 48) =>
  new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), segments);

function add(parent: Object3D, geometry: BufferGeometry, material: Mesh['material'], x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function merged(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

export function create(): Candidate {
  const terracotta = finish(0xffffff, .82, 0, 0x6b2b18, .06);
  terracotta.vertexColors = true;
  terracotta.side = DoubleSide;
  const walnut = finish(0xffffff, .47, .06, 0x3a1d0e, .16);
  walnut.vertexColors = true;
  walnut.side = DoubleSide;
  const hollow = finish(0x3b2115, .7, .04, 0x2a1208, .2);
  hollow.side = DoubleSide;
  const tabletop = finish(0x6e422a, .4, .08, 0x3a1d0e, .15);
  const porcelain = finish(0xeee4d2, .24, .03, 0xe2d6c4, .08);
  const brass = finish(0xd0a558, .3, .66, 0x7a5520, .16);
  const rubber = finish(0x292622, .85, .02);
  rubber.side = DoubleSide;
  const tea = finish(0x9a4a14, .16, .1, 0x5a2400, .3);
  const gem = finish(0xd99216, .14, .2, 0xd99216, .3);
  const lamp = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

  const root = new Group();
  const rover = new Group();
  root.add(rover);
  const upper = new Group();
  upper.position.y = .2;
  rover.add(upper);
  const coach = new Group();
  coach.position.y = -.2;
  upper.add(coach);

  // Pleated terracotta, folded knife-sharp: 46 pleats that deepen toward the hem.
  const PLEATS = 46;
  add(coach, surface(PLEATS * 4, 12, (u, v, p) => {
    const y = .212 + v * .588;
    const fold = [1, .35, -.75, .2][Math.round(u * PLEATS * 4) % 4];
    p.copy(around(u * Math.PI * 2, skirtRadius(y) * (1 + fold * (.04 - .022 * v)), y));
    return .94 + .09 * fold;
  }, 0x9c5138, true), terracotta);

  // Walnut bell in separate staves with fine seams and drifting grain.
  const STAVES = 26;
  add(coach, surface(STAVES * 10, 36, (u, v, p) => {
    const angle = u * Math.PI * 2 - Math.PI;
    const low = hem(angle);
    const y = low + (1.372 - low) * v;
    const s = (u * STAVES + .5) % 1;
    const seam = s < .09 || s > .91;
    p.copy(around(angle, bellRadius(y) * (seam ? .992 : 1), y));
    const stave = Math.floor(u * STAVES + .5) % STAVES;
    const grain = Math.sin(u * 610 + Math.sin(y * 11 + stave) * 2.6) * .07 + Math.sin(u * 1490 + y * 5) * .045;
    return seam ? .48 : .94 + .13 * Math.sin(stave * 2.4) + grain;
  }, 0x5f3824, false), walnut);

  const edge: Vector3[] = [];
  for (let i = 0; i <= 120; i++) {
    const a = -Math.PI + i / 120 * Math.PI * 2;
    if (i < 120) edge.push(around(a, bellRadius(hem(a)) + .002, hem(a)));
  }
  add(coach, tube(edge, .0045, 360, 6, true), brass);

  // The serving hatch has a real back wall and floor, so it reads as a cupboard in profile.
  add(coach, new CylinderGeometry(.19, .23, .25, 32, 1, true, -1.25, 2.5), hollow, 0, .882, 0);
  add(coach, lathe([[0, .752], [.305, .752], [.33, .765]]), hollow);

  add(coach, lathe([[.094, 1.365], [.135, 1.372], [.133, 1.386], [.098, 1.405], [.072, 1.445], [.074, 1.462], [.055, 1.474], [0, 1.474]]), porcelain);

  const pivot = new Group();
  pivot.position.y = 1.505;
  coach.add(pivot);
  add(pivot, new SphereGeometry(.056, 32, 20), porcelain);
  const fork = new Group();
  pivot.add(fork);
  const tines: Vector3[] = [];
  for (const [x, y] of [[-.044, .292], [-.044, .2], [-.042, .135], [-.028, .105], [0, .094], [.028, .105], [.042, .135], [.044, .2], [.044, .292]]) {
    tines.push(new Vector3(x, y, 0));
  }
  add(fork, merged([
    tube(tines, .0105, 64, 10),
    new CylinderGeometry(.011, .014, .06, 14).translate(0, .07, 0),
    new CylinderGeometry(.02, .022, .018, 20).translate(0, .056, 0),
    new SphereGeometry(.0105, 10, 8).translate(-.044, .292, 0),
    new SphereGeometry(.0105, 10, 8).translate(.044, .292, 0),
  ]), brass);
  const hum = glow(TONE.light, .2, 0);
  hum.position.y = .26;
  fork.add(hum);

  // Porcelain rail round the hem and a shaded chassis.
  add(coach, new TorusGeometry(.508, .017, 10, 120).rotateX(Math.PI / 2), porcelain, 0, .209, 0);
  add(coach, lathe([[0, .17], [.34, .18], [.47, .203], [.5, .212]]), rubber);

  const tyre = merged([
    new TorusGeometry(WHEEL - .032, .032, 14, 36).rotateY(Math.PI / 2),
    ...Array.from({ length: 28 }, (_, i) => {
      const a = i / 28 * Math.PI * 2;
      return new BoxGeometry(.05, .004, .007).rotateY(i % 2 ? .45 : -.45).translate(0, WHEEL - .001, 0).rotateX(a);
    }).map((g) => {
      const solid = g.toNonIndexed();
      g.dispose();
      return solid;
    }),
  ].map((g) => {
    if (!g.index) return g;
    const solid = g.toNonIndexed();
    g.dispose();
    return solid;
  }));
  const wheels: Group[] = [];
  for (const x of [-.29, .29]) {
    for (const z of [-.25, .25]) {
      const wheel = new Group();
      wheel.position.set(x, WHEEL, z);
      rover.add(wheel);
      wheels.push(wheel);
      const out = Math.sign(x);
      add(wheel, tyre, rubber);
      add(wheel, new SphereGeometry(.067, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .48, 1).rotateZ(-out * Math.PI / 2), porcelain, out * .018);
      add(wheel, new TorusGeometry(.068, .0055, 8, 36).rotateY(Math.PI / 2), brass, out * .025);
      // An off-centre stud makes the rolling legible.
      add(wheel, new SphereGeometry(.008, 10, 8), brass, out * .045, .036, 0);
      add(rover, new BoxGeometry(.035, .1, .045), brass, x * .86, .155, z);
    }
  }

  // Rim lights: a short run on each flank of the mantle, then all the way round the back.
  const LAMPS = 34;
  const lights = new InstancedMesh(new SphereGeometry(.0072, 8, 6), lamp, LAMPS);
  const dummy = new Object3D();
  for (let i = 0; i < LAMPS; i++) {
    const a = .86 + i / (LAMPS - 1) * (Math.PI * 2 - 1.72);
    const y = hem(a) + .032;
    dummy.position.copy(around(a, bellRadius(y) + .003, y));
    dummy.updateMatrix();
    lights.setMatrixAt(i, dummy.matrix);
    lights.setColorAt(i, new Color(TONE.light));
  }
  coach.add(lights);

  // Tray: everything on it turns about the body axis, so it can swing into reach.
  const carriage = new Group();
  coach.add(carriage);
  const tray = new Group();
  tray.position.set(0, .762, .365);
  carriage.add(tray);
  add(tray, new CylinderGeometry(1, .97, .018, 64).scale(.29, 1, .165), tabletop);
  const rim: Vector3[] = [];
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2;
    rim.push(new Vector3(Math.sin(a) * .293, .008, Math.cos(a) * .168));
  }
  add(tray, tube(rim, .011, 128, 8, true), brass);
  for (const side of [-1, 1]) {
    add(tray, new CylinderGeometry(.024, .024, .03, 20).rotateZ(Math.PI / 2), brass, side * .299, .006, -.01);
  }

  const service = new Group();
  service.position.set(.075, .01, .018);
  tray.add(service);
  add(service, lathe([[0, .004], [.05, .004], [.086, .015], [.092, .021], [.086, .022], [.05, .013], [0, .012]]), porcelain);
  const cup = lathe([[0, .013], [.031, .014], [.034, .022], [.05, .042], [.06, .072], [.064, .103], [.058, .103], [.054, .074], [.045, .046], [0, .034]], 80);
  const cupPoints = cup.getAttribute('position');
  for (let i = 0; i < cupPoints.count; i++) {
    const x = cupPoints.getX(i);
    const z = cupPoints.getZ(i);
    const flute = 1 + .025 * Math.cos(Math.atan2(x, z) * 20);
    cupPoints.setXYZ(i, x * flute, cupPoints.getY(i), z * flute);
  }
  cup.computeVertexNormals();
  add(service, cup, porcelain);
  add(service, new CylinderGeometry(.055, .055, .004, 32), tea, 0, .093, 0);
  add(service, new TorusGeometry(.061, .0025, 6, 64).rotateX(Math.PI / 2), brass, 0, .104, 0);
  add(service, tube([new Vector3(.055, .089, 0), new Vector3(.088, .093, 0), new Vector3(.092, .065, 0), new Vector3(.05, .043, 0)], .0065), porcelain);

  const steamMaterial = new ShaderMaterial({
    uniforms: { time: { value: 0 }, night: { value: 0 }, level: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float time;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.x += sin(uv.y * 8.0 - time * 1.4) * .022 * uv.y;
        p.z += cos(uv.y * 6.0 - time) * .014 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float night;
      uniform float level;
      varying vec2 vUv;
      void main() {
        float across = pow(max(0.0, 1.0 - abs(vUv.x * 2.0 - 1.0)), 2.0);
        float along = smoothstep(0.0, .2, vUv.y) * (1.0 - smoothstep(.45, 1.0, vUv.y));
        gl_FragColor = vec4(mix(vec3(1.0, .98, .95), vec3(.8, .84, .95), night), across * along * .55 * level);
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const wisp = new PlaneGeometry(.026, .19, 1, 24).translate(0, .2, 0);
  add(service, wisp, steamMaterial, -.012);
  add(service, wisp, steamMaterial, .016, -.025, .004).rotation.y = 1.3;

  // Telescoping arms: a bowed brass sleeve with a polished rod sliding out of it.
  const sleeve = tube([new Vector3(0, 0, 0), new Vector3(0, .046, .07), new Vector3(0, .04, .17), new Vector3(0, 0, .24)], .018, 28, 10);
  const rod = new CylinderGeometry(.011, .011, 1, 10).rotateX(Math.PI / 2).translate(0, 0, .5);
  const arms = [-1, 1].map((side) => {
    const shoulder = new Vector3(side * (bellRadius(1.045) + .024), 1.045, -.01);
    const hub = new Group();
    hub.position.copy(shoulder);
    coach.add(hub);
    add(hub, new CylinderGeometry(.05, .056, .035, 32).rotateZ(Math.PI / 2), brass, -side * .012);
    add(hub, new TorusGeometry(.032, .006, 8, 32).rotateY(Math.PI / 2), brass, side * .009);
    add(hub, new SphereGeometry(.02, 16, 10), porcelain, side * .007);
    const limb = new Group();
    limb.rotation.order = 'YXZ';
    limb.position.copy(shoulder);
    coach.add(limb);
    add(limb, sleeve, brass);
    add(limb, new TorusGeometry(.019, .006, 8, 20), brass, 0, 0, .238);
    const slide = add(limb, rod, brass, 0, 0, .235);
    const hand = add(coach, new SphereGeometry(.024, 18, 12), brass);
    return { side, shoulder, limb, slide, hand };
  });

  // The one decision.
  const lozenge = new Group();
  coach.add(lozenge);
  const diamond = new Shape();
  diamond.moveTo(0, .083);
  diamond.quadraticCurveTo(.012, .08, .054, .008);
  diamond.quadraticCurveTo(.059, 0, .054, -.008);
  diamond.quadraticCurveTo(.012, -.08, 0, -.083);
  diamond.quadraticCurveTo(-.012, -.08, -.054, -.008);
  diamond.quadraticCurveTo(-.059, 0, -.054, .008);
  diamond.quadraticCurveTo(-.012, .08, 0, .083);
  add(lozenge, new ExtrudeGeometry(diamond, { depth: .014, bevelThickness: .009, bevelSize: .008, bevelSegments: 3, curveSegments: 8 }).translate(0, 0, -.007), gem);
  const bezel = diamond.getPoints(8).slice(0, -1).map((p) => new Vector3(p.x * 1.14, p.y * 1.12, 0));
  add(lozenge, tube(bezel, .0045, 96, 6, true), brass);
  const halo = glow(TONE.amber, .3, .3);
  lozenge.add(halo);

  const amber = new Color(0xdc9418);
  const mint = new Color(TONE.mint);
  const warm = new Color(TONE.light);
  const colour = new Color();
  const grip = new Vector3();
  const aloft = new Vector3();
  const beside = new Vector3();
  const resting = new Vector3();
  const up = new Vector3(0, 1, 0);
  let roll = 0;

  function update(f: Frame) {
    const w = f.weight;
    const t = f.reduced ? 1.2 : f.time;
    const listen = w.listening;
    const think = w.thinking;
    const speak = w.speaking;
    const wait = w['needs-you'];
    const yes = w.approved;
    const away = w.unbound;
    const p = f.presence;
    const come = MathUtils.smoothstep(p, 0, .85);
    const lift = MathUtils.smootherstep(wait, 0, 1);

    root.visible = p > .002;
    rover.scale.setScalar(.72 + .28 * MathUtils.smoothstep(p, 0, .4));
    rover.position.set(-.06 * Math.sin(Math.PI * come), 0, -.07 * (1 - come) - .065 * away);
    const sway = f.reduced ? 0 : Math.sin(t * .62) * .045;
    rover.rotation.y = BEARING + sway * (1 - listen) + (f.look.yaw - BEARING * .6) * listen
      + f.look.yaw * .2 * (1 - listen) + Math.PI * away - (1 - come) * .5;
    upper.rotation.set(
      MathUtils.clamp(f.travel.z * .07, -.045, .045) + .022 * listen + .008 * f.voice * speak,
      0,
      MathUtils.clamp(-f.travel.x * .07, -.045, .045) + (f.reduced ? 0 : .006 * Math.sin(t * 1.3)),
    );
    coach.position.y = -.2 + (f.reduced ? 0 : .004 * Math.sin(t * 1.9));

    if (!f.reduced) roll += f.dt * (f.travel.z / WHEEL + away * (1 - away) * 14 + away * .9);
    for (const wheel of wheels) wheel.rotation.x = f.reduced ? 0 : roll;

    const nod = speak * (f.reduced ? .5 : f.voice);
    pivot.rotation.x = .2 * nod + .05 * listen + f.look.pitch * .2;
    pivot.position.y = 1.505 - .008 * nod;
    const sweep = f.reduced ? .8 : Math.sin(t * 1.75);
    fork.rotation.set(
      .08 * listen + .66 * yes + .12 * yes * f.beat,
      -BEARING * .5 * (1 - listen) + .25 * listen,
      -.19 + .02 * Math.sin(t * 1.1) - .24 * listen + .47 * think * sweep + .19 * think + .19 * wait + .19 * yes,
    );
    hum.material.opacity = listen * (.3 + .14 * Math.sin(t * 6)) + speak * f.voice * .28;

    // Tray swings into reach on arrival and draws into the hatch on leaving.
    carriage.rotation.y = -1.15 * (1 - come);
    tray.position.set(0, .762 + .025 * away, .365 - .05 * lift - .175 * away);
    tray.scale.set(1 - .48 * away, 1, 1 - .55 * away);
    service.scale.setScalar(Math.max(.001, 1 - away * 1.15));
    steamMaterial.uniforms.time.value = t;
    steamMaterial.uniforms.night.value = f.night;
    steamMaterial.uniforms.level.value = come * (1 - away);

    for (const arm of arms) {
      grip.set(arm.side * .312 * (1 - .46 * away), tray.position.y + .007, tray.position.z - .01)
        .applyAxisAngle(up, carriage.rotation.y);
      aloft.set(arm.side * .077, 1.21 + (f.reduced ? 0 : .007 * Math.sin(t * 2.1)), .49);
      grip.lerp(aloft, lift);
      grip.x += arm.side * .11 * Math.sin(Math.PI * lift);
      const dx = grip.x - arm.shoulder.x;
      const dy = grip.y - arm.shoulder.y;
      const dz = grip.z - arm.shoulder.z;
      const length = Math.hypot(dx, dy, dz);
      arm.limb.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0);
      // The sleeve shortens only when the hand folds in closer than its own length.
      const reach = Math.min(1, length / .27);
      arm.limb.scale.z = reach;
      arm.slide.scale.z = Math.max(.001, length / reach - .235);
      arm.hand.position.copy(grip);
    }

    beside.set(.425, 1.02 + (f.reduced ? 0 : .018 * Math.sin(t * 1.45)), .25);
    beside.x -= .03 * speak;
    aloft.set(0, 1.215 + (f.reduced ? 0 : .007 * Math.sin(t * 2.1)), .49);
    resting.set(-.135, tray.position.y + .028, tray.position.z + .012);
    lozenge.position.copy(beside).lerp(aloft, lift).lerp(resting, yes);
    lozenge.position.y += .1 * Math.sin(Math.PI * yes);
    lozenge.rotation.set(
      -Math.PI / 2 * yes,
      (f.reduced ? -.25 : -.25 + .3 * Math.sin(t * .8)) * (1 - yes) * (1 - wait) - BEARING * wait,
      .7 * yes,
    );
    lozenge.scale.setScalar(Math.max(.001, come * (1 - away) * (.9 + .3 * wait + .1 * wait * f.beat)));
    colour.copy(amber).lerp(mint, yes);
    gem.color.copy(colour);
    gem.emissive.copy(colour);
    gem.emissiveIntensity = .14 + .45 * wait + .25 * yes + .25 * f.night;
    halo.material.color.copy(colour);
    halo.material.opacity = (.08 + .34 * wait + .2 * yes + .22 * f.night) * come * (1 - away);

    for (let i = 0; i < LAMPS; i++) {
      const chase = f.reduced ? (i % 4 === 0 ? 1 : .1) : Math.pow(.5 + .5 * Math.cos(i * .74 - t * 4.6), 5);
      const flank = i < 6 || i >= LAMPS - 6 ? 1 : 0;
      const level = Math.max(
        flank * (.75 + .25 * f.night),
        think * chase * 1.25,
        speak * f.voice * (.5 + .5 * Math.sin(i * 1.7) ** 2),
        listen * .7, wait * .85, yes * .85,
        .12 + .28 * f.night,
      ) * come * (1 - away * .7);
      colour.copy(warm).lerp(amber, wait).lerp(mint, yes).multiplyScalar(level);
      lights.setColorAt(i, colour);
    }
    lights.instanceColor!.needsUpdate = true;
    walnut.emissiveIntensity = .12 + .22 * f.night;
    terracotta.emissiveIntensity = .05 + .18 * f.night;
    porcelain.emissiveIntensity = .05 + .1 * f.night;
    brass.emissiveIntensity = .12 + .25 * f.night;
  }

  return { root, update };
}
