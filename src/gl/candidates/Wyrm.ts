import {
  BufferGeometry, CatmullRomCurve3, Color, Euler, Float32BufferAttribute, Group,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry,
  TorusGeometry, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

// A little gate dragon. A procession of fluted roof tiles locked together like
// armour. The first tile nests inside the skull and the last carries a flame.
const { sin, cos, min, max, PI, hypot, exp } = Math;
const tau = 2 * PI, links = 48, samples = 192;
const clamp = (n: number) => max(0, min(1, n));
const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n));
type Station = [z: number, width: number, height: number, lift?: number];
type Node = [x: number, y: number, z: number, radius: number];

// Section and sweep dimensions on the bench are in millimetres.
function surface(rows: number, sides: number, put: (i: number, a: number) => Vector3) {
  const positions: number[] = [], indices: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < sides; j++) {
      const p = put(i, tau * j / sides);
      const a = i * sides + j, b = i * sides + (j + 1) % sides;
      positions.push(0.001 * p.x, 0.001 * p.y, 0.001 * p.z);
      if (i) indices.push(a - sides, b - sides, b, a - sides, b, a);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function form(rows: Station[], sides = 40, flute = 0) {
  return surface(rows.length, sides, (i, a) => {
    const [z, w, h, dy = 0] = rows[i];
    const ridge = 0.5 + 0.5 * cos(4 * a);
    return new Vector3(w * cos(a), dy + h * sin(a), z - flute * ridge);
  });
}

// Tapered, curved metalwork and the flattened plumes of the mane. Transport
// the section along its tangent so even the reverse curls don't turn inside out.
function sweep(nodes: Node[], flat = 1, steps = 24, sides = 10) {
  const path = new CatmullRomCurve3(nodes.map(([x, y, z]) => new Vector3(x, y, z)));
  const frame = path.computeFrenetFrames(steps, false);
  return surface(steps + 1, sides, (i, a) => {
    const u = i / steps, f = u * (nodes.length - 1), k = min(nodes.length - 2, Math.floor(f));
    const r = nodes[k][3] * (1 - f + k) + nodes[k + 1][3] * (f - k);
    return path.getPoint(u).addScaledVector(frame.normals[i], r * cos(a))
      .addScaledVector(frame.binormals[i], r * flat * sin(a));
  });
}

function batch(parent: Group, material: Material, ...parts: BufferGeometry[]) {
  for (const g of parts) g.deleteAttribute('uv');
  const mesh = new Mesh(mergeGeometries(parts), material);
  parent.add(mesh);
  return mesh;
}

const oval = (x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) =>
  new SphereGeometry(1, 28, 16).scale(w, h, d).rotateY(yaw).translate(x, y, z);
const arc = (x: number, y: number, z: number, w: number, h: number, r: number, yaw: number) =>
  new TorusGeometry(1, r / w, 8, 40).scale(w, h, w).rotateY(yaw).translate(x, y, z);

function face(parent: Group) {
  const head = new Group(), jaw = new Group();
  parent.add(head);
  head.add(jaw);
  const clay = finish(TONE.ceramic, 0.29, 0.08, TONE.light, 0);
  const sand = finish(TONE.travertine, 0.34, 0.1, TONE.light, 0);
  const gilt = finish(TONE.gilt, 0.24, 0.73, TONE.brass, 0);
  const brass = finish(TONE.brass, 0.34, 0.72, TONE.bronze, 0);
  const glass = finish(TONE.ink, 0.2, 0.37);
  glass.envMapIntensity = 0.34;
  const line = finish(TONE.graphite, 0.49, 0.12);
  const lamp = new MeshBasicMaterial({ color: TONE.lightHot });
  const silk = new MeshBasicMaterial({ color: TONE.light, transparent: true, opacity: 0.76, depthWrite: false });
  const skull = [form([
    [-42, 0, 0], [-38, 28, 28], [-26, 52, 50, 4], [-8, 66, 63, 8], [12, 76, 70, 9],
    [31, 79, 71, 9], [49, 76, 68, 9], [65, 69, 60, 9], [82, 60, 49, 7],
    [98, 49, 39, 3], [114, 42, 31, -3], [129, 42, 24, -7], [144, 43, 27, -8],
    [157, 42, 27, -8], [168, 34, 24, -10], [175, 20, 18, -12], [178, 0, 0, -12],
  ], 56)];
  const metal: BufferGeometry[] = [], trim: BufferGeometry[] = [], dark: BufferGeometry[] = [];
  const wisps: BufferGeometry[] = [], sparks: BufferGeometry[] = [];
  const eyes: Group[] = [], brows: Group[] = [], lids: Group[] = [], smiles: Mesh[] = [], ears: Group[] = [];
  const feelers: Group[] = [], springs: Spring[] = [], eyeLights: ReturnType<typeof glow>[] = [];
  // A separate chin, hinged just in front of the cheek.
  batch(jaw, sand, form([
    [28, 0, 0, -24], [47, 42, 16, -35], [73, 53, 19, -38], [96, 46, 16, -39],
    [126, 40, 13, -43], [148, 40, 12, -46], [163, 32, 10, -45], [173, 19, 7, -42], [175, 0, 0, -41],
  ]));
  batch(jaw, line, form([
    [58, 0, 0, -27], [85, 51, 8, -26], [115, 43, 6, -29], [149, 43, 5, -34],
    [166, 33, 4, -34], [175, 15, 3, -33], [176, 0, 0, -33],
  ]));
  const shine: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // Reed-like antlers, wrapped at the root and with two swept branch tips.
    metal.push(
      sweep([[37 * s, 52, 7, 13], [48 * s, 86, -12, 11], [66 * s, 105, -43, 8],
        [78 * s, 119, -89, 5], [85 * s, 148, -121, 0.4]], 1, 32, 16),
      sweep([[50 * s, 85, -15, 9], [57 * s, 114, -17, 6], [65 * s, 135, -35, 0.4]]),
      sweep([[74 * s, 112, -72, 6], [92 * s, 117, -83, 4], [109 * s, 135, -91, 0.3]]),
    );
    trim.push(sweep([[35 * s, 49, 9, 16], [40 * s, 60, 2, 17], [43 * s, 66, -1, 16], [44 * s, 68, -3, 12]], 1, 10, 20));
    // Flared, upswept ear leaf and its inset brass vane.
    // They pivot at the root: pricked to listen, folded to sleep.
    const ear = new Group();
    ear.position.set(0.055 * s, 0.021, 0.012);
    head.add(ear);
    ears.push(ear);
    batch(ear, clay, sweep([[2 * s, 0, 2, 17], [30 * s, 14, -17, 25], [57 * s, 32, -42, 15], [73 * s, 54, -68, 0.5]], 0.42));
    batch(ear, gilt, sweep([[8 * s, 4, 5, 10], [34 * s, 15, -10, 13], [58 * s, 34, -42, 0.3]], 0.54));
    // The eyes are inlaid glass behind a rolled bezel. The small flame moves inside.
    const socket = new Group(), eye = new Group(), brow = new Group();
    socket.position.set(0.057 * s, 0.013, 0.079);
    socket.rotation.y = s * 0.69;
    head.add(socket);
    socket.add(eye, brow);
    batch(socket, glass, oval(0, 0, 0, 0.033, 0.032, 0.016));
    batch(socket, gilt, arc(0, 0, 0.001, 0.033, 0.031, 0.0026, 0));
    batch(eye, lamp, oval(0, 0, 0.0145, 0.0138, 0.0178, 0.0045));
    const glint = glow(TONE.light, 0.1, 0.5);
    glint.position.z = 0.017;
    eye.add(glint);
    eyeLights.push(glint);
    batch(brow, clay, sweep([[-29 * s, 26, 0, 5], [-14 * s, 38, 4, 10], [6 * s, 39, 5, 10], [29 * s, 32, 1, 8], [52 * s, 35, -13, 0.4]], 0.8));
    batch(brow, gilt, sweep([[-25 * s, 24, 5, 1], [-9 * s, 32, 10, 3], [13 * s, 31, 11, 3], [39 * s, 29, -1, 0.4]]));
    eyes.push(eye);
    // Contented eyes: one upturned stroke each.
    const happy = batch(socket, lamp, sweep([[-23, -9, 12, 2], [-14, 5, 17, 5], [0, 11, 19, 5.6], [14, 5, 17, 5], [23, -9, 12, 2]], 0.7, 24, 8));
    happy.visible = false;
    smiles.push(happy);
    // A ceramic lid that slides down under the brow, with a brass lash line.
    const orbit = new Group(), lid = new Group();
    orbit.scale.set(1, 1, 0.52);
    socket.add(orbit);
    orbit.add(lid);
    batch(lid, clay, new SphereGeometry(0.0345, 32, 16, 0, tau, 0, PI / 2).rotateX(PI / 2));
    batch(lid, gilt, new TorusGeometry(0.0326, 0.0019, 8, 40, PI).rotateX(PI / 2).translate(0, -0.012, 0.001));
    lids.push(lid);
    brows.push(brow);

    // Nostrils in the upturned nose, raked cheek scales and cheek lighting.
    dark.push(oval(s * 0.021, 0.007, 0.165, 0.009, 0.006, 0.004, 0.45 * s));
    metal.push(arc(s * 0.021, 0.007, 0.165, 0.01, 0.007, 0.0016, 0.45 * s));
    trim.push(sweep([[44 * s, -21, 99, 2], [61 * s, -26, 69, 5], [78 * s, -17, 27, 7], [84 * s, 1, -19, 0.2]], 0.65));
    shine.push(sweep([[58 * s, -28, 69, 1], [72 * s, -22, 45, 2.8], [83 * s, -8, 12, 0.1]]));
    // Each tendril curves down past the mouth and turns up at its tip.
    const whisker = new Group();
    head.add(whisker);
    whisker.position.set(0.039 * s, -0.02, 0.149);
    batch(whisker, gilt, sweep([[0, 0, 0, 4], [34 * s, -3, 8, 3.4], [70 * s, -22, -2, 2.8],
      [111 * s, -37, -41, 2.3], [142 * s, -26, -94, 1.9], [154 * s, 3, -130, 1.5], [149 * s, 14, -143, 0.6]], 1, 48));
    batch(whisker, lamp, oval(0.149 * s, 0.014, -0.143, 0.004, 0.006, 0.004));
    feelers.push(whisker);
    springs.push(new Spring(0, 73, 10));
    metal.push(arc(0.039 * s, -0.02, 0.149, 0.006, 0.006, 0.0018, 1.17 * s));
    shine.push(oval(0.085 * s, 0.035, -0.001, 0.004, 0.004, 0.004));
    // Three tongues of flame at each temple.
    for (let i = 0; i < 3; i++) {
      const x = s * (50 + 5 * i), y = 33 - 27 * i;
      wisps.push(sweep([[x, y, 23, 4], [x * 1.47, y + 6, -28, 18],
        [x * 1.33, y + 19, -81, 12], [x * 1.5, y + 41, -124 + i * 11, 0.2]], 0.53));
      sparks.push(sweep([[x, y, 21, 1], [x * 1.49, y + 7, -28, 4],
        [x * 1.39, y + 19, -81, 2], [x * 1.5, y + 41, -124 + i * 11, 0.1]]));
    }
  }
  // A fluted keystone between the brows.
  for (let j = -1; j <= 1; j++) {
    metal.push(sweep([[j * 15, 71, 3, 5], [j * 13, 78, 36, 6], [j * 10, 65, 67, 5], [0, 33, 106, 0.3]]));
  }
  wisps.push(sweep([[0, 54, 28, 7], [0, 81, -18, 20], [0, 88, -74, 16], [0, 114, -139, 0.1]], 0.64));
  // The smile follows the ceramic and the lip beneath it through the hinge.
  const smile = (g: BufferGeometry) => {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const side = Math.abs(p.getX(i)), front = smooth((p.getZ(i) - 0.074) / 0.057);
      const corner = smooth(side / 0.046);
      p.setY(i, p.getY(i) + front * (0.009 * corner - 0.003) * smooth(-p.getY(i) / 0.021));
    }
    g.computeVertexNormals();
  };
  smile(skull[0]);
  jaw.traverse(o => { if (o instanceof Mesh) smile(o.geometry); });
  batch(head, clay, ...skull);
  batch(head, gilt, ...metal);
  batch(head, brass, ...trim);
  batch(head, line, ...dark);
  batch(head, lamp, ...shine);
  const mane = new Group();
  head.add(mane);
  batch(mane, silk, ...wisps);
  batch(mane, lamp, ...sparks);
  const nimbus = glow(TONE.light, 0.36);
  nimbus.position.set(0, 0.035, -0.04);
  mane.add(nimbus);
  const pearl = new Group(), radiance = glow(TONE.amber, 0.23);
  jaw.add(pearl);
  pearl.position.set(0, -0.086, 0.151);
  const gem = finish(TONE.amber, 0.16, 0.4, TONE.amber, 0.88);
  batch(pearl, gem, oval(0, 0, 0, 0.033, 0.033, 0.033));
  batch(pearl, gilt, arc(0, 0, 0, 0.042, 0.042, 0.0024, 0));
  pearl.add(radiance);
  return { head, jaw, mane, nimbus, pearl, radiance, feelers, springs, eyes, eyeLights, brows, lids, smiles, ears, clay, sand, gilt, brass, lamp, silk };
}

type Waypoint = [number, number, number];
function route(points: Waypoint[]) {
  const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
  return path.getSpacedPoints(samples);
}

/** Sprung weights for the two states that wind up, overshoot and settle. */
function acting() {
  const ask = new Spring(0, 88, 11.5), yes = new Spring(0, 88, 12);
  const out = { ask: 0, yes: 0, since: 9 };
  let last: Mood = 'idle';
  return (mood: Mood, weight: Record<Mood, number>, dt: number) => {
    out.since = dt <= 0 ? 9 : mood === last ? out.since + dt : 0;
    last = mood;
    const wind = out.since < 0.15 ? -0.22 : 1;
    out.ask = ask.to(dt <= 0 ? weight['needs-you'] : mood === 'needs-you' ? wind : 0, dt);
    out.yes = yes.to(dt <= 0 ? weight.approved : mood === 'approved' ? wind : 0, dt);
    return out;
  };
}

export function wyrm(): Candidate {
  const root = new Group(), rig = new Group();
  root.add(rig);
  const dragon = face(rig);
  const { head, clay, gilt, brass, lamp, silk } = dragon;
  const core = new MeshBasicMaterial({ color: TONE.lightHot });
  const train: InstancedMesh[] = [];
  function repeat(shape: BufferGeometry, material: Material) {
    const part = new InstancedMesh(shape, material, links);
    part.frustumCulled = false;
    train.push(part);
    rig.add(part);
    return part;
  }
  // The front of one scale slides under the crimped back of the previous one.
  const tiles = repeat(form([
    [-14, 29, 27], [-17, 33, 31], [-16, 36, 34], [-13, 38, 36], [-6, 38, 36],
    [7, 35, 33], [14, 31, 29], [17, 28, 26], [16, 25, 24],
  ], 28, 6), clay);
  repeat(form([[-19, 29, 27], [-19, 33, 31], [-17, 36, 34], [-14, 36.6, 34.6]], 28, 6), gilt);
  repeat(form([[8, 32, 30], [12, 34, 32], [16, 34, 32], [18, 30, 28]], 24, 6), brass);
  const seam = repeat(form([[-24, 28, 26], [-15, 30, 28], [10, 32, 30], [24, 32, 30]], 24), core);
  const crest = repeat(sweep([[0, 29, 9, 7], [0, 37, 3, 9], [0, 45, -8, 6], [0, 51, -24, 0.1]], 0.59, 10, 8), gilt);
  const fire = repeat(sweep([[0, 23, 6, 3], [0, 42, -9, 7], [0, 55, -24, 4], [0, 61, -38, 0.1]], 0.72, 10, 8), core);
  // Pairs of flush, lozenge-shaped lamps under the ends of the flutes.
  const studs = repeat(mergeGeometries([-1, 1].map(s=>
    sweep([[34 * s, 0, 10, 0.1], [35 * s, 0, 6, 2.6], [36 * s, 0, 2, 3.8], [37 * s, 0, -6, 1.5], [37 * s, 0, -13, 0.1]], 0.81, 9, 6)
  )), core);
  // Allocate per-instance colour attributes once, before animation begins.
  for (const strip of [seam, fire, studs]) strip.setColorAt(0, core.color);
  // The glaze deepens towards the tail, with a dark-fired ring every sixth tile.
  const pale = new Color(0xffffff), fired = new Color(TONE.bronze), base = new Color(TONE.ceramic), glaze = new Color();
  fired.r /= base.r; fired.g /= base.g; fired.b /= base.b;
  for (let i = 0; i < links; i++) {
    const u = i / (links - 1);
    tiles.setColorAt(i, glaze.copy(pale).lerp(fired, i % 6 === 5 ? 0.86 : 0.62 * smooth((u - 0.42) / 0.58)));
  }
  const plume = new Group();
  rig.add(plume);
  const tails: BufferGeometry[] = [], filaments: BufferGeometry[] = [];
  for (let j = -2; j <= 2; j++) {
    const a = j * 1.25, x = sin(a), y = cos(a), l = 1 - 0.14 * Math.abs(j);
    tails.push(sweep([[0, 0, 0, 6], [x * 21, y * 22, -41, 17], [x * 35, y * 29 + 14, -102 * l, 10], [x * 31, y * 32 + 51, -161 * l, 0.1]], 0.63));
    filaments.push(sweep([[0, 0, 0, 2], [x * 23, y * 21, -41, 4], [x * 35, y * 30 + 14, -102 * l, 2], [x * 31, y * 32 + 51, -161 * l, 0.1]]));
  }
  batch(plume, silk, ...tails);
  batch(plume, lamp, ...filaments);
  const tip = glow(TONE.light, 0.21);
  tip.position.z = -0.06;
  plume.add(tip);

  // Posed paths begin at the atlas joint. A second pass below inverts the
  // cumulative length of the moving spline to find each hinge at equal spacing.
  const lookout = route([
    [0, 0.21, 0.15], [-0.033, 0.22, -0.01], [-0.161, 0.14, -0.106], [-0.205, -0.006, -0.07],
    [-0.123, -0.084, 0.136], [0.106, -0.104, 0.19], [0.226, -0.145, 0.035], [0.161, -0.192, -0.157],
    [-0.069, -0.218, -0.188], [-0.161, -0.24, -0.03], [-0.084, -0.25, 0.091], [0.076, -0.255, 0.1],
  ]);
  const address = route([
    [0, 0.165, 0.182], [0.082, 0.156, 0.021], [0.221, 0.093, -0.054], [0.216, -0.01, -0.114],
    [0.034, -0.101, -0.163], [-0.212, -0.149, -0.109], [-0.284, -0.24, 0.034], [-0.147, -0.298, 0.159],
    [0.116, -0.312, 0.136], [0.268, -0.254, -0.06], [0.279, -0.198, -0.232],
  ]);
  const offer = route([
    [0, -0.09, 0.331], [0, -0.086, 0.177], [0.002, -0.045, -0.041], [0.021, 0.101, -0.243],
    [0.156, 0.17, -0.328], [0.286, 0.113, -0.249], [0.266, -0.055, -0.143], [0.121, -0.177, -0.174],
    [-0.088, -0.196, -0.26], [-0.269, -0.123, -0.219], [-0.304, 0.063, -0.095],
  ]);
  const coords = Array.from({ length: samples + 1 }, () => new Vector3());
  const length = new Float32Array(samples + 1);
  const chain = Array.from({ length: links + 1 }, () => new Vector3());
  const turn = new Follow(0), tilt = new Follow(0), vx = new Follow(0, 0.09);
  const vz = new Follow(0, 0.09), vy = new Follow(0, 0.09);
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), temp = new Vector3(), prev = new Vector3();
  const basis = new Matrix4(), scale = new Vector3(), e = new Euler();
  const pose = new Quaternion(), fly = new Quaternion(), aim = new Quaternion();
  const gold = new Color(TONE.light), mint = new Color(TONE.mint), hot = new Color(TONE.lightHot), tint = new Color();
  const act = acting();
  let last = '', flight = 0, knot = 0;
  return {
    root,
    update(f) {
      const { weight: w, look, reduced, night, presence, travel } = f;
      const { listening: hear, thinking: think, speaking: talk, 'needs-you': ask, approved: yes, unbound: off } = w;
      const dt = reduced ? 0 : f.dt, t = reduced ? 3.6 : f.time;
      // Route weights always sum to one, with the sprung pair allowed past it.
      const { ask: askP, yes: yesP } = act(f.mood, w, dt);
      const calm = w.idle + hear + think + talk + off, rest = 1 - askP - yesP, share = calm > 0.001 ? rest / calm : 0;
      const idleP = calm > 0.001 ? w.idle * share : rest, hearP = hear * share, thinkP = think * share, talkP = talk * share, offP = off * share;
      const live = 1 - off, beat = reduced ? 0 : f.beat, voice = reduced ? 0.54 * talk : f.voice;
      if (last !== f.mood) {
        last = f.mood;
        if (last === 'approved') flight = 0;
        if (last === 'thinking') knot = 0;
      }
      flight += dt;
      knot += dt;
      const ax = turn.to(look.yaw * live, dt), ay = tilt.to(look.pitch * live, dt);
      const dx = vx.to(travel.x, dt), dz = vz.to(travel.z, dt), dy = vy.to(travel.y, dt);
      const speed = hypot(dx, dy, dz), move = smooth(speed / 0.43);
      fly.setFromEuler(e.set(-Math.atan2(dy, hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ'));
      rig.visible = presence > 0.001;
      rig.position.y = 1.25 - 0.12 * (1 - presence);
      rig.scale.setScalar(smooth(presence * 3.4));
      const rise = reduced ? 0.91 : smooth(flight / 1.23);
      const rotation = PI + (reduced ? 0 : 0.2 * sin(knot * 0.9));
      const bob = 0.017 * sin(t * 2.14) * live + 0.013 * beat;
      const orbit = -0.62 + 0.3 * sin(0.42 * t);
      for (let i = 0; i <= samples; i++) {
        const u = i / samples, p = coords[i], neck = (1 - u) ** 5;
        // Wheel in an oblique plane. All parts pass through the same orbit.
        const a = orbit - u * 4.98;
        p.set((0.321 + 0.016 * sin(9 * u - 1.9 * t)) * sin(a), 0.275 * cos(a), 0.15 * cos(a + 0.5) + 0.05 * sin(a * 2)).multiplyScalar(idleP);
        p.addScaledVector(lookout[i], hearP).addScaledVector(address[i], talkP).addScaledVector(offer[i], askP);
        // Three petals, with alternating over and under crossings.
        // The knot hangs behind. The neck climbs out of it, so the face stays clear.
        const tied = smooth(u / 0.3), k0 = max(0, (u - 0.13) / 0.87);
        const b = 3.3 - k0 * 5.9, x = 0.083 * (sin(b) + 2 * sin(2 * b)), y = 0.083 * (cos(b) - 2 * cos(2 * b));
        p.x += thinkP * tied * (x * cos(rotation) - y * sin(rotation));
        p.y += thinkP * (tied * (y * cos(rotation) + x * sin(rotation) - 0.05) + (1 - tied) * (0.275 - 0.5 * u));
        p.z += thinkP * (tied * (-0.09 - 0.095 * sin(3 * b)) + (1 - tied) * (0.2 - 0.4 * u));
        // The head climbs before the lower turns follow through the screw.
        const c = rise * tau + 0.28 * sin(t * 1.4) - u * 10.5;
        p.x += yesP * 0.157 * sin(c);
        p.y += yesP * (0.039 + 0.286 * rise - (0.498 + 0.2 * rise) * u - 0.14 * (1 - rise) * neck);
        p.z += yesP * 0.157 * cos(c);
        // A flat, tight spiral, taper tucked under the chin.
        const r = 0.213 - 0.115 * u, k = 0.93 - 10.67 * u;
        p.x += offP * r * sin(k);
        p.y += offP * (-0.265 - 0.085 * u + 0.038 * neck);
        p.z += offP * r * cos(k);
        p.y += bob + neck * (beat * (0.044 * hear + 0.035 * yes - 0.045 * ask) + voice * 0.042);
        p.x += neck * (0.072 * ax * (hear + talk + ask) + 0.011 * talk * sin(4 * t));
        p.z += neck * (0.046 * beat * hear + ask * 0.021 * sin(3.2 * t));
        // Forward flight: stream out in the velocity frame, with the spare
        // length taken up by a travelling transverse wave.
        const wind = t * 3.7 - 12.3 * u;
        temp.set(0.143 * sin(wind) * smooth(u * 6), 0.097 * cos(wind), 0.331 - 0.704 * u).applyQuaternion(fly);
        p.lerp(temp, move);
        if (i) length[i] = length[i - 1] + p.distanceTo(coords[i - 1]);
      }
      let j = 1;
      for (let i = 0; i <= links; i++) {
        const at = i * length[samples] / links;
        while (j < samples && length[j] < at)j++;
        chain[i].lerpVectors(coords[j - 1], coords[j], (at - length[j - 1]) / max(0.000001, length[j] - length[j - 1]));
      }
      // Independent attention at the atlas. During a turn, parallel transport
      // the crown direction all the way to the plume, avoiding flips at poles.
      head.position.copy(chain[0]);
      Z.subVectors(chain[0], chain[1]).normalize();
      // Use the horizontal tangent as a cue for a glance even on the
      // back half of the wheel, without snapping through pi at the rear.
      pose.setFromEuler(e.set(-0.73 * Z.y, 1.65 * Z.x, 0, 'YXZ'));
      aim.setFromEuler(e.set(ay - 0.016 * hear - 0.2 * think + 0.14 * ask - 0.12 * voice + 0.065 * yes + 0.07 * beat,
        ax - 0.025 * hear + 0.3 * think + 0.14 * talk - 0.46 * off - 0.23 * yes, 0.32 * hear - 0.2 * think - 0.13 * ask - 0.21 * yes + 0.08 * sin(2 * t) * talk, 'YXZ'));
      pose.slerp(aim, (0.84 * w.idle + 0.98 * (hear + talk + ask + think) + 0.86 * yes + 0.65 * off) * (1 - move));
      pose.slerp(fly, move);
      head.quaternion.copy(pose);
      head.scale.setScalar(1.24);
      Y.set(0, 1, 0).applyQuaternion(pose);
      prev.copy(Z);
      const lit = live * (1 + 0.3 * night);
      const race = reduced ? 0.46 : (t * 0.86) % 1.39 - 0.16;
      const muse = reduced ? 0.5 : 1.12 - (knot * 0.52) % 1.25;
      const confirm = reduced ? 0.55 : (flight * 1.16) % 1.5 - 0.19;
      for (let i = 0; i < links; i++) {
        const u = i / (links - 1), a = chain[i], b = chain[i + 1];
        temp.lerpVectors(a, b, 0.5);
        Z.subVectors(a, b);
        const span = Z.length();
        Z.normalize();
        const flex = 1 - clamp(prev.dot(Z));
        prev.copy(Z);
        X.crossVectors(Y, Z).normalize();
        Y.crossVectors(Z, X).normalize();
        basis.makeBasis(X, Y, Z);
        pose.setFromRotationMatrix(basis);
        const show = smooth((presence - 0.78 * u) / 0.22);
        const width = (1.07 + 0.12 * exp(-10 * u) - 0.75 * u ** 3) * show;
        scale.set(width, width, max(0.001, span / 0.035 * show));
        basis.compose(temp, pose, scale);
        for (let k = 0; k < train.length; k++) train[k].setMatrixAt(i, basis);
        const signal = talk * exp(-(((u - race) / 0.123) ** 2)) * (0.83 + 0.78 * voice)
          + think * 0.9 * exp(-(((u - muse) / 0.09) ** 2));
        const flash = yes * exp(-(((u - confirm) / 0.177) ** 2));
        tint.copy(gold).lerp(hot, min(1, signal)).lerp(mint, min(1, yes * 0.21 + flash));
        tint.multiplyScalar(0.016 + lit * (0.76 + 0.84 * signal + 0.87 * flash + min(1, flex * 13)));
        seam.setColorAt(i, tint);
        fire.setColorAt(i, tint);
        studs.setColorAt(i, tint);
        const height = 0.96 + 0.2 * (1 - u) + 0.06 * sin(21 * u - t * 4) * live;
        scale.y = width * height;
        crest.setMatrixAt(i, basis.compose(temp, pose, scale));
        scale.y = width * (height + 0.59 * signal + 0.75 * flash + 0.19 * beat) * live;
        temp.addScaledVector(Y, 0.029 * (width - scale.y));
        fire.setMatrixAt(i, basis.compose(temp, pose, scale));
      }
      for (let i = 0; i < train.length; i++) train[i].instanceMatrix.needsUpdate = true;
      seam.instanceColor!.needsUpdate = fire.instanceColor!.needsUpdate = studs.instanceColor!.needsUpdate = true;
      plume.position.copy(chain[links]);
      plume.quaternion.copy(pose);
      plume.rotateX(0.22 * sin(t * 3.7) * live);
      // Keep the tip of the longest plume in bounds, even when a change
      // in travel direction swings the last link radially outwards.
      const room = 0.592 - plume.position.length();
      plume.scale.setScalar(smooth((presence - 0.82) / 0.18) * live * clamp(room / 0.187));
      tip.material.opacity = lit * 0.48;
      tip.material.color.copy(gold).lerp(mint, yes);
      dragon.nimbus.material.color.copy(tip.material.color);
      dragon.jaw.rotation.x = 0.003 * live + 0.29 * voice + 0.12 * yes * beat;
      dragon.jaw.position.y = 0.071 * sin(dragon.jaw.rotation.x);
      dragon.jaw.position.z = 0.03 * sin(dragon.jaw.rotation.x);
      dragon.pearl.scale.setScalar(max(0.001, askP) * (1.28 + 0.076 * sin(t * 4) + 0.2 * beat));
      dragon.pearl.visible = ask > 0.01;
      dragon.radiance.material.opacity = 0.65 + 0.18 * sin(4 * t);
      dragon.mane.scale.set(1, live * (1 + 0.11 * sin(t * 3) + 0.26 * beat + 0.21 * yes), live);
      dragon.nimbus.material.opacity = lit * (0.19 + 0.49 * night + 0.12 * voice);
      const blink = reduced ? 0 : max(0, 1 - Math.abs((t % 4.17) - 0.2) * 11);
      for (let i = 0; i < 2; i++) {
        const s = i * 2 - 1, whisker = dragon.feelers[i], eye = dragon.eyes[i];
        const drift = dragon.springs[i].to(0.16 * live * sin(t * 2.7 + s) - 0.31 * beat + 0.15 * voice + 0.14 * ax * s + 0.14 * move, dt);
        whisker.rotation.set(drift, s * (0.55 * move - 0.68 * hear - 0.13 * beat), s * (-0.014 * hear - 0.32 * off + 0.32 * drift), 'YXZ');
        dragon.eyeLights[i].material.opacity = 0.55 * live;
        eye.position.set(0.01 * ax, -0.013 * ay, 0.001);
        eye.position.x += 0.006 * think - 0.005 * s;
        eye.position.y += 0.006 * think;
        eye.scale.setScalar(live * (1 + 0.14 * hear + 0.08 * ask - 0.1 * think));
        eye.visible = yes < 0.5 && off < 0.8;
        dragon.smiles[i].visible = yes >= 0.5;
        dragon.lids[i].rotation.x = -2.8 * (1 - max(blink, off)) + think * (1 - blink) * (i ? 0.5 : 0.9);
        const perk = 0.5 * hear + 0.24 * yes + 0.2 * voice - 0.16 * think - 0.75 * off + 0.05 * sin(t * 1.3 + i * 2) * live + 0.25 * beat;
        dragon.ears[i].rotation.set(0.2 * hear, s * 0.35 * hear, s * perk);
        dragon.brows[i].position.y = 0.008 * hear + 0.005 * voice - 0.006 * think - 0.013 * off;
        dragon.brows[i].rotation.z = s * (-0.27 - 0.12 * hear + 0.16 * think * (i ? -1 : 1) - 0.08 * yes - 0.1 * ask);
      }
      clay.emissiveIntensity = 0.27 * night * live;
      dragon.sand.emissiveIntensity = 0.2 * night * live;
      brass.emissiveIntensity = 0.24 * night * live;
      gilt.emissiveIntensity = (0.07 + 0.51 * night) * live;
      lamp.color.copy(hot).lerp(mint, yes).multiplyScalar(0.018 + live * (1.15 + 0.35 * night));
      silk.color.copy(gold).lerp(mint, yes);
      silk.opacity = live * (0.71 + 0.12 * night);
    },
  };
}
