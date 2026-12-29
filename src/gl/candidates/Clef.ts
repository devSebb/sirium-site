import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

// Jewellery dimensions in mm. A single scale at the suspension converts to metres.
const { PI, sin, cos, abs, min, max, floor, exp } = Math;
const tau = 2 * PI;
const sat = (x: number) => min(1, max(0, x));
const ease = (x: number) => sat(x) ** 2 * (3 - 2 * sat(x));
function joint(parent: Group, y = 0) {
  const part = new Group();
  parent.add(part);
  part.position.y = y;
  return part;
}

function fit(parent: Group, finish: Material, ...parts: BufferGeometry[]) {
  const pieces = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of pieces) g.deleteAttribute('uv');
  parent.add(new Mesh(mergeGeometries(pieces), finish));
  for (const g of pieces) g.dispose();
}
type Profile = [number, number][];
const turn = (section: Profile, n = 48) =>
  new LatheGeometry(
    section.map((p) => new Vector2(...p)),
    n,
  );
const bezel = (section: Profile) => turn(section, 80).rotateX(PI / 2);
const wire = (r: number, d: number, z: number) => new TorusGeometry(r, d, 8, 64).translate(0, 0, z);
const collar = (r: number, d: number, y: number) =>
  wire(r, d, 0)
    .rotateX(PI / 2)
    .translate(0, y, 0);
function enamel(shape: Shape, depth: number, bevel: number) {
  return new ExtrudeGeometry(shape, {
    depth,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  }).translate(0, 0, -depth / 2);
}
function star(x: number, y: number, z: number, size: number) {
  const s = new Shape();
  s.moveTo(0, 1);
  s.quadraticCurveTo(0.1, 0.12, 0.82, 0);
  s.quadraticCurveTo(0.1, -0.12, 0, -1);
  s.quadraticCurveTo(-0.1, -0.12, -0.82, 0);
  s.quadraticCurveTo(-0.1, 0.12, 0, 1);
  return enamel(s, 0.09, 0.024).scale(size, size, size).translate(x, y, z);
}

// Sweep a rounded moulding along the normal of the arch, so that even the returns
// in the clefts between lobes keep the same thickness as the crown.
function bow(section: Profile) {
  const p: number[] = [],
    index: number[] = [];
  const n = 192;
  for (let i = 0; i < n; i++) {
    const a = (tau * i) / n,
      c = cos(a),
      s = sin(a);
    const r = 126 + 23 * cos(3 * a) - 3 * cos(6 * a);
    const dr = -69 * sin(3 * a) + 18 * sin(6 * a);
    const h = Math.hypot(r, dr);
    for (const [d, z] of section) {
      const k = p.length / 3,
        j = (k + section.length) % (n * section.length);
      p.push(r * s + (d * (r * s - dr * c)) / h, r * c + (d * (r * c + dr * s)) / h, z * 1.5);
      if (k % section.length) index.push(k - 1, j, k, k - 1, j - 1, j);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// A single luminous seed behind the glass. The same stroke can close into
// a hairline, flatten in concentration or curl up at either end into a happy arc.
function lightSeed() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      tint: { value: new Color(TONE.light) },
      gaze: { value: new Vector2() },
      size: { value: new Vector2() },
      joy: { value: 0 },
      power: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 xy;
      void main(){
        xy = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 xy;
      uniform vec3 tint;
      uniform vec2 size, gaze;
      uniform float joy, power;
      void main(){
        vec2 p = xy - gaze;
        p.y -= joy*(8. - .017*p.x*p.x);
        float radius = min(size.x,size.y);
        vec2 q = abs(p) - size + radius;
        float d = length(max(q,0.)) + min(max(q.x,q.y),0.) - radius;
        float aa = max(.55,fwidth(d)*.6);
        float edge = 1. - smoothstep(-aa,aa,d);
        float gleam = exp(-.022*dot(p-vec2(-6.,9.),p-vec2(-6.,9.)));
        vec3 outLight = tint * (edge*(.86 + .007*p.y + gleam) + .16*exp(-abs(d)*.12));
        gl_FragColor = vec4(outLight*power,1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Two silk filaments, drawn in view space to keep a fine edge when the key turns.
// Down the strand, gravity gives way to slipstream as the bit swings into flight.
function silk() {
  const points: number[] = [],
    index: number[] = [];
  for (let j = 0; j < 2; j++)
    for (let i = 0; i <= 60; i++) {
      const k = points.length / 3;
      for (const side of [-1, 1]) points.push(i / 60, side, j);
      if (i) index.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setIndex(index);
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    premultipliedAlpha: true,
    uniforms: {
      tint: { value: new Color(TONE.light) },
      time: { value: 0 },
      power: { value: 1 },
      hook: { value: 0 },
      flight: { value: 0 },
      wave: { value: 0 },
      draw: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float time, hook, flight, wave, draw;
      varying vec3 st;
      vec3 thread(float u,float j){
        float a = u*5.2 - time*1.9 + j*.9;
        float sway = wave*sin(a);
        vec3 p = vec3(-175.*sin(2.18*u) - u*(22.*sway + 45.*j),
          45.*sin(4.6*u) - u*u*(204. - j*68.) + 22.*u*sway, -55.*u + 20.*u*wave*cos(a));
        p = mix(p,vec3(u*(33.*sway+(j-.5)*60.), u*(239.-63.*j),-17.*u),flight);
        p = mix(p,vec3(0.,u*244.,0.),hook);
        return (modelViewMatrix * vec4(p,1.)).xyz;
      }
      void main(){
        st = position;
        float u=position.x*draw;
        vec3 p=thread(u,st.z);
        vec2 dir=normalize(thread(u+.002,st.z).xy-thread(u-.002,st.z).xy+vec2(1e-8));
        p.xy+=vec2(-dir.y,dir.x)*st.y*length(modelMatrix[0].xyz)*(16.-st.z*6.)*(1.-.44*u);
        gl_Position=projectionMatrix*vec4(p,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float power;
      uniform vec3 tint;
      varying vec3 st;
      void main(){
        float core=exp(-st.y*st.y*37.);
        float v=(1.-smoothstep(.72,1.,st.x))*power*(1.-st.z*.44);
        gl_FragColor=vec4(tint*v*(core+.07*exp(-5.*st.y*st.y)),core*v*.8);
        #include <colorspace_fragment>
      }`,
  });
  mat.forceSinglePass = true;
  const stream = new Mesh(g, mat);
  stream.frustumCulled = false;
  stream.position.set(0, 155, -4);
  return stream;
}

// The other half of the idea: a round lock plate that appears when something wants
// opening. The key waits at it. Say yes and it turns behind the key and throws its bolts.
function escutcheon(root: Group, gold: Material, clay: Material, ink: Material, bronze: Material) {
  const plate = joint(root), lamp = finish(TONE.amber, 0.4, 0, TONE.amber, 1.3);
  fit(plate, ink, turn([[0, -17], [82, -17], [86, -13], [86, 13], [82, 17], [0, 17]], 64).rotateX(PI / 2));
  fit(plate, gold,
    bezel([[78, 17], [80, 23], [88, 25], [97, 21], [100, 12], [100, -12], [97, -21], [88, -25], [80, -23], [78, -17]]),
    wire(56, 1.6, 17.5), wire(56, 1.6, -17.5));
  fit(plate, clay, bezel([[99, -8], [105, -6], [106, 0], [105, 6], [99, 8]]));
  const studs: BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) for (const s of [-1, 1])
    studs.push(new SphereGeometry(1, 12, 8).scale(3.6, 3.6, 2.4).translate(0, 68, s * 17).rotateZ((i + 0.5) * tau / 8));
  fit(plate, bronze, ...studs);
  const hole = new Shape();
  hole.moveTo(-9, 4);
  hole.lineTo(-19, -40);
  hole.lineTo(19, -40);
  hole.lineTo(9, 4);
  hole.absarc(0, 19, 19, -1.05, PI + 1.05, false);
  hole.closePath();
  const eye = joint(plate);
  fit(eye, lamp, enamel(hole, 39, 1.5));
  const bolts = joint(plate), rays: BufferGeometry[] = [], tips: BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const l = i % 2 ? 108 : 124;
    rays.push(
      turn([[0, 78], [6, 78], [6, l - 12], [9, l - 10], [9, l - 6], [6, l - 4]], 16).rotateZ(i * tau / 8));
    tips.push(turn([[0, l - 5], [8, l - 4], [9.5, l + 2], [7, l + 9], [2.6, l + 14], [0, l + 15]], 16).rotateZ(i * tau / 8));
  }
  fit(bolts, gold, ...rays);
  fit(bolts, lamp, ...tips);
  fit(plate, lamp, wire(75, 2.4, 18), wire(75, 2.4, -18));
  const halo = glow(TONE.amber, 420);
  halo.position.z = -30;
  plate.add(halo);
  return { plate, lamp, bolts, eye, halo };
}

/** Sprung weights for the two states with a wind-up, a throw and a settle. */
function acting() {
  const ask = new Spring(0, 125, 13.5), yes = new Spring(0, 125, 12.5);
  const out = { ask: 0, yes: 0, since: 9 };
  let last: Mood = 'idle';
  return (mood: Mood, weight: Record<Mood, number>, dt: number) => {
    out.since = mood === last ? out.since + dt : 0;
    last = mood;
    if (dt <= 0) out.since = 9;
    const wind = out.since < 0.14;
    out.ask = ask.to(dt <= 0 ? weight['needs-you'] : mood !== 'needs-you' ? 0 : wind ? -0.16 : 1, dt);
    out.yes = yes.to(dt <= 0 ? weight.approved : mood !== 'approved' ? 0 : wind ? -0.35 : 1, dt);
    return out;
  };
}

export function clef(): Candidate {
  const root = new Group(),
    hang = joint(root),
    spin = joint(hang),
    neck = joint(spin, 30);
  const head = joint(neck, 96),
    shaft = joint(spin, 26),
    bit = joint(shaft, -126);
  const gold = finish(TONE.gilt, 0.245, 0.77, TONE.brass, 0);
  const bronze = finish(TONE.bronze, 0.34, 0.58, TONE.bronze, 0),
    clay = finish(TONE.ceramic, 0.28, 0.07, TONE.light, 0);
  const ink = finish(TONE.ink, 0.315, 0.5),
    light = finish(TONE.light, 0.29, 0.23, TONE.light);
  ink.envMapIntensity = 0.24;

  // Outer frame, recessed brass stringing on both faces and three bridge pieces.
  const gilt = [
    bow([
      [-12, -12],
      [-13, -9],
      [-13, 9],
      [-12, 13],
      [-10, 15],
      [10, 15],
      [12, 13],
      [13, 9],
      [13, -9],
      [11, -14],
      [9, -15],
      [-10, -15],
      [-12, -12],
    ]),
    bezel([
      [0, -42],
      [36, -42],
      [56, -36],
      [69, -29],
      [74, -20],
      [75, -12],
      [75, 14],
      [73, 24],
      [68, 31],
      [61, 31],
      [60, 22],
      [0, 22],
    ]),
    wire(64, 2.4, 32),
    wire(73, 2, 20),
    wire(74, 2, -19),
    wire(12, 3.6, 0).translate(0, 163, 0),
  ];
  const porcelain = [
    bow([
      [12, 1.8],
      [13, 1.8],
      [14, 1],
      [14, -1],
      [13, -1.8],
      [12, -1.8],
    ]),
    bow([
      [-8, 14],
      [-8, 16],
      [-6.5, 18],
      [0, 19],
      [6.5, 18],
      [8, 16],
      [8, 14],
    ]),
    bow([
      [8, -14],
      [8, -16],
      [6.5, -18],
      [0, -19],
      [-6.5, -18],
      [-8, -16],
      [-8, -14],
    ]),
    bezel([
      [65, -31],
      [72, -26],
      [77, -16],
      [79, -4],
      [79, 6],
      [77, 17],
      [71, 24],
      [64, 25],
    ]),
    bezel([
      [0, -45],
      [33, -44],
      [51, -39],
      [61, -34],
      [65, -30],
      [0, -29],
    ]),
  ];
  const pins: BufferGeometry[] = [wire(58, 1.8, 32), wire(38, 1.8, -43), wire(72, 1.6, -26)];
  for (let i = 0; i < 3; i++) {
    const a = (i * tau) / 3;
    gilt.push(
      turn(
        [
          [0, 67],
          [17, 68],
          [16, 78],
          [8, 88],
          [9, 94],
          [14, 101],
          [13, 106],
          [0, 106],
        ],
        24,
      ).rotateZ(a + PI),
    );
    gilt.push(star(0, -99, 26, 18).rotateZ(a), star(0, -99, -26, 18).rotateZ(a));
    for (const side of [-1, 1]) {
      pins.push(
        new SphereGeometry(1, 16, 10)
          .scale(12, 14, 6)
          .translate(0, -99, side * 22)
          .rotateZ(a),
      );
    }
  }
  gilt.push(star(0, 0, -46, 34), wire(33, 1.4, -44), wire(78, 1.5, 2));
  for (let j = 0; j < 24; j++) {
    const a = (j * tau) / 24;
    gilt.push(
      new SphereGeometry(1, 8, 6)
        .scale(1.3, j % 3 ? 2.6 : 4.3, 1.3)
        .translate(0, 49, -40)
        .rotateZ(a),
    );
  }
  // A fourth lobe stands out behind the ball, square to the other three, so the
  // key still has a bow when you see it edge-on.
  const loop = (r: number, d: number, x: number) => new TorusGeometry(r, d, 12, 64).rotateY(PI / 2).translate(x, 2, -118);
  porcelain.push(loop(66, 13.5, 0).scale(1.25, 1, 1));
  gilt.push(loop(78.5, 5, 0), loop(66, 4.4, 15.5), loop(66, 4.4, -15.5), star(0, 0, 0, 19).rotateY(PI / 2).translate(18, 2, -184), star(0, 0, 0, 19).rotateY(PI / 2).translate(-18, 2, -184));
  fit(head, gold, ...gilt);
  fit(head, clay, ...porcelain);
  fit(head, bronze, ...pins);
  fit(
    head,
    light,
    wire(68.5, 1.2, 30.5),
    wire(28, 1.25, -44),
    ...[0, tau / 3, -tau / 3].map((a) => star(0, -99, 27, 10).rotateZ(a)),
  );
  const glass = new SphereGeometry(74, 72, 24, 0, tau, 0, 0.98).rotateX(PI / 2).translate(0, 0, -13);
  fit(head, ink, glass);
  const seed = lightSeed();
  head.add(new Mesh(glass.clone().translate(0, 0, 0.45), seed));
  const flare = glow(TONE.light, 145);
  flare.position.z = 64;
  const tail = silk();
  head.add(flare, tail);
  const lids = [-1, 1].map((side) => {
    const pivot = joint(head);
    pivot.position.z = -13;
    // Paired spherical shutters slip under the porcelain bezel.
    const cap = new SphereGeometry(76, 18, 56, PI / 2, 1.01).rotateZ(PI / 2);
    const edge = new TorusGeometry(76, 1.45, 8, 48, PI).rotateX(PI / 2);
    fit(pivot, gold, cap);
    fit(pivot, bronze, edge);
    pivot.rotation.order = 'ZXY';
    pivot.rotation.z = side < 0 ? PI : 0;
    return pivot;
  });

  fit(
    shaft,
    gold,
    turn([
      [0, -144],
      [16, -144],
      [20, -138],
      [20, -121],
      [22, -119],
      [22, -114],
      [18, -110],
      [17, -42],
      [19, -38],
      [23, -34],
      [23, -29],
      [28, -25],
      [32, -19],
      [31, -14],
      [24, -9],
      [23, 4],
      [26, 11],
      [0, 11],
    ]),
    collar(24, 2, -30),
    collar(19, 2, -106),
    collar(23, 2, 1),
    star(0, -71, 20, 13),
    star(0, -71, -20, 13),
    collar(19.7, 1, -94),
    collar(19.7, 1, -50),
  );
  fit(
    shaft,
    clay,
    turn([
      [16, -103],
      [19, -100],
      [20, -93],
      [20, -50],
      [19, -45],
      [16, -43],
    ]),
  );
  fit(shaft, bronze, collar(21, 1.8, -34), collar(19, 1.3, -103), collar(20, 1.4, -111), collar(25, 2, -10));
  fit(shaft, light, collar(24, 2.2, -5), collar(21, 1.6, -39), collar(20, 1.2, -116));
  fit(
    bit,
    gold,
    turn([
      [0, -151],
      [13, -151],
      [18, -148],
      [20, -142],
      [20, -134],
      [18, -131],
      [18, 4],
      [0, 4],
    ]),
    collar(19, 1.7, -128),
  );
  // A second, fixed row of teeth at right angles: a bit with depth.
  const comb = [66, 48, 72].map((reach, i) => {
    const tooth = new Shape();
    tooth.moveTo(0, -8);
    tooth.lineTo(reach, -8);
    tooth.lineTo(reach, 8);
    tooth.lineTo(0, 8);
    tooth.closePath();
    return enamel(tooth, 17, 2.4).rotateY(PI / 2).translate(0, -35 - 30 * i, 0);
  });
  fit(bit, gold, ...comb);
  fit(bit, bronze, collar(18, 1.5, -132), collar(18, 1.4, -5));
  fit(
    bit,
    light,
    turn([
      [0, -154],
      [9, -154],
      [13, -150],
      [0, -148],
    ]),
  );

  // Each ward runs on its own spindle. The flag has a heel and a raised tip,
  // with open notches between neighbours even when they sit flush together.
  const wards = [108, 60, 88, 120].map((reach, i) => {
    const wrist = joint(bit, -20 - 30 * i),
      slide = joint(wrist),
      track = joint(wrist);
    const runner = new Shape();
    runner.moveTo(0, -8);
    runner.lineTo(100, -8);
    runner.lineTo(100, 8);
    runner.lineTo(0, 8);
    runner.closePath();
    fit(track, gold, enamel(runner, 18, 2));
    const flag = new Shape();
    flag.moveTo(63, -9);
    flag.lineTo(78, -9);
    flag.lineTo(78, -12);
    flag.lineTo(100, -12);
    flag.lineTo(100, 12);
    flag.lineTo(78, 12);
    flag.lineTo(78, 9);
    flag.lineTo(63, 9);
    flag.closePath();
    fit(slide, gold, enamel(flag, 21, 2.4));
    const panel = new Shape();
    panel.moveTo(67, -6);
    panel.lineTo(93, -6);
    panel.lineTo(93, 6);
    panel.lineTo(67, 6);
    panel.closePath();
    fit(slide, clay, enamel(panel, 25, 1.6));
    fit(slide, bronze, wire(4, 1.15, 14).translate(85, 0, 0), wire(4, 1.15, -14).translate(85, 0, 0));
    fit(slide, light, new SphereGeometry(1, 12, 8).scale(3, 3, 15).translate(85, 0, 0));
    fit(
      wrist,
      bronze,
      turn(
        [
          [0, -13],
          [19, -13],
          [21, -10],
          [21, 10],
          [19, 13],
          [0, 13],
        ],
        28,
      ),
    );
    // The note each tooth plays: a bar of light that springs from its tip.
    const note = joint(slide);
    note.position.x = 106;
    fit(note, light, new SphereGeometry(1, 14, 10).scale(0.5, 11, 11).translate(0.5, 0, 0));
    return { wrist, slide, track, note, reach, cut: new Spring(reach, 680, 31) };
  });

  const lock = escutcheon(root, gold, clay, ink, bronze);
  const act = acting();
  const amber = new Color(TONE.amber),
    lit = new Color(TONE.light),
    mint = new Color(TONE.mint);
  const turnHead = new Follow(),
    pitch = new Follow(),
    bend = new Spring(),
    click = new Spring(0, 320, 21);
  const swing = new Spring(),
    speed = new Follow(0, 0.065);
  const down = new Vector3(0, -1, 0),
    path = new Vector3(),
    flight = new Quaternion(),
    heading = new Quaternion();
  let rotation = 0, spun = 0;
  return {
    root,
    update(f) {
      const { weight: w, presence: p, travel, reduced, night } = f;
      const {
        idle,
        listening: ear,
        thinking: think,
        speaking: talk,
        approved: yes,
        unbound: off,
        'needs-you': ask,
      } = w;
      const dt = reduced ? 0 : f.dt,
        t = reduced ? 0 : f.time,
        beat = reduced ? 0 : f.beat,
        live = 1 - off;
      const { ask: askA, yes: yesA, since } = act(f.mood, w, dt);
      const v = reduced ? 0.65 * talk : f.voice;
      const x = turnHead.to(f.look.yaw * live, dt),
        y = pitch.to(f.look.pitch * live, dt);
      const bob = sin(1.85 * t),
        spring = swing.to(beat * (0.28 * ear - 0.26 * think + 0.35 * yes + 0.08 * ask) + v * 0.19, dt);
      const joy = click.to(yes * ease((beat - 0.24) * 3), dt);
      const draw = ease(p * 1.42),
        extend = ease((p - 0.24) * 1.38);
      hang.visible = p > 0.001;
      // Knock, knock. Then a decent pause.
      const beatIn = reduced ? 9 : (since % 2.6) - 0.75;
      const knock = ask * (exp(-(((beatIn - 0.1) / 0.055) ** 2)) + exp(-(((beatIn - 0.36) / 0.055) ** 2)));
      hang.position.set(
        -0.095 * askA + 0.022 * knock,
        1.225 + 0.019 * bob * (live - 0.85 * ear) + 0.045 * spring - 0.03 * off + 0.055 * yesA - 0.02 * askA - 0.08 * (1 - p),
        (0.068 * ear + 0.05 * ask + 0.05 * yesA) * (1 - speed.value),
      );
      hang.scale.setScalar(0.00122 * max(0.001, draw) * (1 - 0.08 * speed.value));
      hang.rotation.set(
        0.09 * ear + 0.06 * bob * idle,
        0.36 * x - 0.52 * askA + 0.23 * idle * sin(0.82 * t) - 0.25 * talk,
        0.22 * idle +
          0.09 * bob * idle -
          0.51 * ear -
          0.14 * think +
          (0.5 + 0.1 * sin(3.1 * t)) * talk +
          1.57 * askA -
          0.06 * yesA +
          spring * (1 - yes),
        'YXZ',
      );
      path.set(travel.x, travel.y, travel.z);
      const moving = speed.to(reduced ? 0 : sat(path.length() * 2.7) * live, dt);
      if (path.lengthSq() > 0.000001) {
        heading.setFromUnitVectors(down, path.normalize());
        flight.slerp(heading, dt > 0 ? 1 - exp(-dt * 22) : 1);
      }
      hang.quaternion.slerp(flight, moving);
      if (reduced || dt <= 0) rotation = 0;
      else if (think > 0.1) rotation += dt * 2.35 * think;
      else rotation += (Math.round(rotation / tau) * tau - rotation) * (1 - exp(-dt * 8));
      if (f.mood === 'approved') spun = tau * ease((since - 0.12) / 0.62);
      else spun += (Math.round(spun / tau) * tau - spun) * (1 - exp(-dt * 9));
      spin.rotation.y = rotation + spun + (1 - draw) * PI;
      neck.rotation.set(
        0.55 * y + 0.38 * v - 0.13 * ear - 0.12 * yes + 0.09 * beat,
        0.38 * x + 0.5 * askA,
        -0.21 * ear - 0.12 * spring - 1.3 * askA,
      );
      shaft.scale.set(1.24, max(0.01, extend * (1 + 0.18 * spring - 0.16 * ear)), 1.24);
      shaft.rotation.z = bend.to(0.13 * ear + 0.09 * idle * sin(1.7 * t) + 0.3 * v, dt);
      bit.rotation.z = shaft.rotation.z * 0.55;
      bit.rotation.y = -0.22 * live - 0.1 * sin(2 * t) * talk;
      bit.scale.setScalar(max(0.001, ease((p - 0.35) * 1.7)));
      for (let i = 0; i < wards.length; i++) {
        const { wrist, slide, track, note, reach, cut } = wards[i];
        const phase = (t * 4 + 12 - i) / 4;
        const detent = (floor(phase) + i * 2) % 4;
        const length =
          reach +
          (detent * 23 + 42 - reach) * think +
          (64 - reach) * off +
          6 * idle * sin(t * 2 + i * 1.7) +
          talk * (i % 2 ? 6 : -14) + v * (i % 2 ? 34 : -20) +
          (44 - reach) * ear +
          (104 - reach) * ask +
          yes * (118 - reach);
        const stop = max(42, cut.to(length, dt));
        slide.position.x = stop - 100;
        track.scale.x = (stop - 31) * 0.01;
        wrist.rotation.z = (1.5 - i) * (0.3 * yesA + 0.08 * ear + 0.23 * talk + 0.14 * v);
        const tone = reduced ? 0.7 + 0.3 * (i % 2) : 0.5 + 0.5 * sin(t * (7.3 + 2.1 * i) + i * 2.2);
        note.scale.x = max(0.001, talk * (34 + 118 * v * tone));
        wrist.rotation.y = 0.22 * think * sin(phase * tau) + 0.16 * v * (i % 2 ? 1 : -1);
      }
      const blink = reduced ? 0 : ease(1 - abs(((t + 1.8) % 4.2) - 2.9) * 7);
      const shut = max(off, blink);
      for (let i = 0; i < 2; i++) lids[i].rotation.x = -(0.89 - 0.64 * think - 0.09 * ask) * (1 - shut);
      const tint = light.emissive.copy(lit).lerp(amber, ask).lerp(mint, yes);
      const energy = live * draw * (1 + 0.35 * night + 0.3 * v + 0.68 * max(0, joy));
      light.color.copy(tint).multiplyScalar(0.22 + 0.78 * live);
      light.emissiveIntensity = energy;
      bronze.emissiveIntensity = 0.32 * night * live;
      gold.emissiveIntensity = 0.5 * night * live;
      clay.emissiveIntensity = 0.27 * night * live;
      const u = seed.uniforms;
      u.tint.value.copy(tint);
      u.size.value.set(
        15 + 6 * ear + 12 * think + 11 * yes + 4 * ask,
        max(1, (28 + 8 * ear - 22 * think - 21 * yes + 4 * ask - 7 * v) * (1 - shut)),
      );
      u.gaze.value.set(x * 24 + 13 * ask + 7 * idle * sin(t * 1.3) + 6 * think, -y * 28 + 6 * ear + 8 * think - 13 * moving);
      u.joy.value = yes + 0.24 * v;
      u.power.value = energy * (1 - shut);
      flare.material.color.copy(tint);
      flare.material.opacity = (0.28 + 0.23 * joy) * energy * (1 - shut);
      flare.scale.setScalar(140 + 170 * joy);
      // The plate: beside the bit while it waits, behind the bow once it opens.
      const shown = max(max(0, askA) * (1 - yes) + max(0, yesA), f.mood === 'approved' ? ask + yes : 0);
      lock.plate.visible = shown > 0.01 && p > 0.2;
      const settled = yes / max(0.001, yes + ask);
      const thrown = ease((since - 0.3) / 0.16);
      lock.plate.position.set(
        (0.335 + 0.01 * knock) * (1 - settled) + (hang.position.x - 0.012) * settled,
        1.205 + 0.008 * bob * ask + settled * (hang.position.y + 0.15 - 1.205),
        0.235 * (1 - settled) - 0.075 * settled,
      );
      lock.plate.rotation.set(0, (0.3 * x - 0.12) * (1 - settled) + 0.36 * x * settled, -settled * (0.5 * thrown + 0.12 * joy) - 0.05 * knock);
      lock.plate.scale.setScalar(0.00122 * max(0.001, shown * ease(p * 1.6 - 0.3)) * (1 + 0.66 * settled));
      lock.bolts.scale.setScalar(0.74 + 0.5 * settled * (reduced ? 1 : thrown) + 0.12 * joy + 0.03 * knock);
      lock.lamp.color.copy(tint);
      lock.lamp.emissive.copy(tint);
      lock.lamp.emissiveIntensity = 1.05 + 0.45 * night + 0.5 * knock + 0.6 * max(0, joy);
      lock.halo.material.color.copy(tint);
      lock.halo.material.opacity = 0.3 + 0.2 * night + 0.25 * knock + 0.4 * max(0, joy);
      const silkUniforms = tail.material.uniforms;
      silkUniforms.tint.value.copy(tint);
      silkUniforms.power.value = 0.8 * energy + 0.15 * off;
      silkUniforms.wave.value = live - ear;
      silkUniforms.flight.value = moving;
      silkUniforms.time.value = t;
      silkUniforms.hook.value = off;
      silkUniforms.draw.value = p;
    },
  };
}
