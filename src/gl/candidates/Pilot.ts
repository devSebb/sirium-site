import {
  AdditiveBlending,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  Shape,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, rimLight, type Candidate } from './kit';

const { PI, sin } = Math;
const sides = [-1, 1];
const ring = (radius: number, tube: number) => new TorusGeometry(radius, tube, 8, 48);
const lathe = (profile: [number, number][]) =>
  new LatheGeometry(
    profile.map((p) => new Vector2(...p)),
    64,
  );

function group(parent: Group) {
  const node = new Group();
  parent.add(node);
  return node;
}

function fit(parent: Group, material: Material, ...parts: BufferGeometry[]) {
  for (const geometry of parts) parent.add(new Mesh(geometry, material));
}

// Bake the small, fixed fittings into their parent, one draw per opaque finish.
// Only the head and hull have child groups, and both still have identity transforms.
function assemble(parent: Group) {
  const batches = new Map<Material, BufferGeometry[]>();
  parent.updateMatrixWorld(true);
  const pieces: Mesh[] = [];
  parent.traverse((child) => {
    if (!(child instanceof Mesh) || child.material.transparent) return;
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
    geometry.deleteAttribute('uv');
    const batch = batches.get(child.material) ?? [];
    batch.push(geometry);
    batches.set(child.material, batch);
    pieces.push(child);
  });
  for (const piece of pieces) piece.removeFromParent();
  for (const [material, parts] of batches) {
    parent.add(new Mesh(mergeGeometries(parts), material));
    for (const g of parts) g.dispose();
  }
}

/** Sweep a clockwise outline from back to front. Each station can bow towards the
 * viewer independently, so a continuous gilt gasket follows the compound visor. */
type Station = [z: number, scale: number, bend?: number, yOffset?: number];
function shell(contour: Vector2[], sections: Station[]) {
  const positions: number[] = [],
    faces: number[] = [];
  const count = contour.length;
  for (const [z, scale, bend = 0, dy = 0] of sections) {
    const base = positions.length / 3;
    for (let i = 0; i < count; i++) {
      const x = contour[i].x * scale;
      positions.push(x, dy + contour[i].y * scale, z - bend * x * x);
      if (!base) continue;
      const a = base + i,
        b = base + ((i + 1) % count);
      faces.push(a - count, a, b, a - count, b, b - count);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  for (const index of [0, sections.length - 1]) {
    if (sections[index][1] === 0) {
      for (let i = 0; i < count; i++) g.getAttribute('normal').setXYZ(index * count + i, 0, 0, index ? 1 : -1);
    }
  }
  return g;
}

// Raised bridge under the centre and two low, rounded ends, like the entry arch.
function arch() {
  const path = new Shape();
  path.moveTo(0, 0.248);
  path.bezierCurveTo(0.205, 0.248, 0.342, 0.12, 0.353, -0.069);
  path.bezierCurveTo(0.36, -0.192, 0.297, -0.25, 0.21, -0.222);
  path.bezierCurveTo(0.133, -0.198, 0.09, -0.165, 0, -0.165);
  const half = path.getSpacedPoints(48);
  return half.concat(
    half
      .slice(1, -1)
      .reverse()
      .map((p) => new Vector2(-p.x, p.y)),
  );
}

/** One continuous mitt, including its tucked thumb. Fingers point up in local space. */
function mitten() {
  const p = new Shape();
  p.moveTo(0, 0.124);
  p.bezierCurveTo(0.061, 0.124, 0.078, 0.068, 0.074, 0.015);
  p.bezierCurveTo(0.07, -0.04, 0.048, -0.084, 0, -0.084);
  p.bezierCurveTo(-0.037, -0.084, -0.09, -0.044, -0.1, 0.007);
  p.bezierCurveTo(-0.108, 0.047, -0.081, 0.057, -0.061, 0.033);
  p.bezierCurveTo(-0.046, 0.019, -0.079, 0.124, 0, 0.124);
  return p.getSpacedPoints(64).slice(0, -1);
}

/** The pair of lights live on the actual curved glass. Their centreline bends up into
 * an arch on approval. Distances are in metres and the feather is one screen pixel. */
function expression() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      tint: { value: new Color(TONE.light) },
      gaze: { value: new Vector2() },
      size: { value: new Vector2() },
      smile: { value: 0 },
      level: { value: 1 },
      focus: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 xy;
      void main() {
        xy = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 xy;
      uniform vec3 tint;
      uniform vec2 gaze, size;
      uniform float level, smile, focus;
      void main() {
        vec2 p = xy - gaze;
        float side = sign(p.x);
        p.x = abs(p.x) - .104;
        p.y -= .004 + focus * .012 * side;
        float arch = min(1.,abs(p.x)/.049);
        p.y -= smile * (.016 - .032 * arch * arch);
        vec2 halfSize = size * vec2(1.,1. + side * focus * .26);
        float radius = min(halfSize.x,halfSize.y);
        vec2 q = abs(p) - halfSize + radius;
        float d = length(max(q,0.)) + min(max(q.x,q.y),0.) - radius;
        float aa = max(.0005,fwidth(d)*.65);
        float core = 1. - smoothstep(-aa,aa,d);
        float haze = exp(-max(0.,d)*58.);
        gl_FragColor = vec4(tint * level * (core*(.81 + 1.3*p.y) + .15*haze),1.);
        #include <colorspace_fragment>
      }`,
  });
}

export function pilot(): Candidate {
  const root = new Group(),
    rig = group(root),
    head = group(rig),
    hull = group(rig);
  const clay = finish(TONE.ceramic, 0.3, 0.045, TONE.ceramic, 0);
  const bisque = finish(TONE.ceramicShade, 0.43, 0.09);
  const bronze = finish(TONE.bronze, 0.32, 0.64);
  const gilt = finish(TONE.gilt, 0.22, 0.75, TONE.brass, 0);
  const seal = finish(TONE.graphite, 0.4, 0.22);
  const glass = finish(TONE.ink, 0.26, 0.49);
  glass.envMapIntensity = 0.43;
  const glowLine = finish(TONE.light, 0.29, 0.14, TONE.light);
  const outline = rimLight(TONE.light, { power: 3.6, core: 0 });
  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint);

  const profile = arch();
  const crown = shell(profile, [
    [-0.226, 0],
    [-0.217, 0.34, -0.13],
    [-0.191, 0.59, -0.2],
    [-0.158, 0.76, -0.22],
    [-0.113, 0.89, -0.26],
    [-0.066, 0.963, -0.27],
    [-0.022, 0.994, -0.22],
    [0.013, 1, -0.09],
    [0.031, 0.998, 0.02],
    [0.037, 0.992, 0.04],
    [0.039, 0.963, 0.04],
  ]);
  const brow = shell(profile, [
    [0.055, 0.968, 0.08],
    [0.058, 0.994, 0.1],
    [0.067, 1, 0.15],
    [0.102, 0.997, 0.3],
    [0.139, 0.98, 0.43],
    [0.164, 0.958, 0.55],
    [0.186, 0.923, 0.65],
    [0.2, 0.872, 0.7],
    [0.201, 0.841, 0.71],
    [0.192, 0.81, 0.71],
    [0.145, 0.8, 0.7],
  ]);
  fit(head, clay, crown, brow);
  fit(
    head,
    seal,
    shell(profile, [
      [0.021, 0.97, 0],
      [0.036, 0.991, 0.04],
      [0.06, 0.991, 0.1],
      [0.071, 0.97, 0.13],
    ]),
    shell(profile, [
      [0.181, 0.83, 0.71],
      [0.212, 0.82, 0.72],
      [0.214, 0.792, 0.72],
      [0.191, 0.766, 0.72],
    ]),
  );
  fit(
    head,
    gilt,
    shell(profile, [
      [0.042, 0.99, 0.05],
      [0.045, 0.998, 0.06],
      [0.052, 0.998, 0.07],
      [0.054, 0.99, 0.08],
    ]),
    shell(profile, [
      [0.194, 0.85, 0.71],
      [0.202, 0.85, 0.71],
      [0.207, 0.84, 0.71],
      [0.208, 0.817, 0.71],
      [0.201, 0.81, 0.71],
    ]),
  );
  // A three-part brass keystone straddles the brow, like the one on the entry arch.
  const key: BufferGeometry[] = [];
  for (const i of [-1, 0, 1]) {
    const x = 0.014 * i;
    const curve = new CatmullRomCurve3([
      new Vector3(x, 0.238, 0.114),
      new Vector3(x, 0.243, 0.133),
      new Vector3(x, 0.238, 0.164),
      new Vector3(x, 0.229, 0.187),
      new Vector3(x, 0.216, 0.201),
      new Vector3(x, 0.206, 0.203),
    ]);
    key.push(new TubeGeometry(curve, 16, i ? 0.004 : 0.0065, 8));
  }
  fit(head, gilt, ...key);
  const visor = shell(profile, [
    [0.197, 0.8, 0.72],
    [0.214, 0.797, 0.72],
    [0.225, 0.776, 0.72],
    [0.234, 0.731, 0.72],
    [0.243, 0.634, 0.72],
    [0.251, 0.48, 0.72],
    [0.258, 0.3, 0.72],
    [0.261, 0.15, 0.72],
    [0.262, 0],
  ]);
  const face = expression();
  const glyphs = new Mesh(visor, face);
  glyphs.position.z = 0.0007;
  head.add(new Mesh(visor, glass), glyphs);
  const shellRim = new Mesh(crown, outline);
  shellRim.scale.setScalar(1.002);
  head.add(shellRim);

  // A sunken concentric service cap on the back, secured by three small fasteners.
  const cap = group(head);
  cap.position.set(0, 0.005, -0.221);
  cap.rotation.y = PI;
  fit(
    cap,
    bronze,
    lathe([
      [0, -0.019],
      [0.075, -0.019],
      [0.076, -0.008],
      [0.071, 0.003],
      [0.063, 0.009],
      [0, 0.009],
    ]).rotateX(PI / 2),
  );
  fit(cap, gilt, ring(0.065, 0.004).translate(0, 0, 0.009));
  fit(cap, bisque, new SphereGeometry(1, 32, 12).scale(0.057, 0.057, 0.009).translate(0, 0, 0.009));
  const screws: BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    screws.push(new SphereGeometry(0.005, 10, 6).translate(0, 0.041, 0.015).rotateZ((i * PI * 2) / 3));
  }
  fit(cap, bronze, ...screws);
  fit(cap, glowLine, ring(0.019, 0.003).translate(0, 0, 0.018));

  // Twin magnetic pivots flush with the returns of the arch.
  for (const side of sides) {
    const hub = group(head);
    hub.position.set(0.338 * side, -0.074, 0.037);
    hub.rotation.y = (side * PI) / 2;
    fit(
      hub,
      bronze,
      lathe([
        [0, -0.026],
        [0.066, -0.026],
        [0.074, -0.014],
        [0.075, 0.007],
        [0.068, 0.019],
        [0.058, 0.023],
        [0, 0.023],
      ]).rotateX(PI / 2),
    );
    fit(hub, gilt, ring(0.064, 0.005).translate(0, 0, 0.02), ring(0.037, 0.003).translate(0, 0, 0.025));
    fit(hub, clay, new SphereGeometry(1, 32, 14).scale(0.055, 0.055, 0.018).translate(0, 0, 0.019));
    fit(hub, glowLine, ring(0.022, 0.004).translate(0, 0, 0.036));
  }

  // The little bell has a broad rim and a recessed brass impeller in its underside.
  const bell = lathe([
    [0.079, -0.168],
    [0.115, -0.154],
    [0.146, -0.129],
    [0.171, -0.094],
    [0.188, -0.053],
    [0.2, 0.004],
    [0.203, 0.059],
    [0.198, 0.097],
    [0.189, 0.123],
    [0.169, 0.142],
    [0.157, 0.146],
    [0.138, 0.142],
    [0.129, 0.127],
  ]).scale(1, 1, 0.89);
  hull.add(new Mesh(bell, clay));
  const bellRim = new Mesh(bell, outline);
  bellRim.scale.setScalar(1.002);
  hull.add(bellRim);
  fit(
    hull,
    bronze,
    lathe([
      [0.059, -0.187],
      [0.092, -0.176],
      [0.106, -0.158],
      [0.103, -0.146],
      [0.07, -0.144],
    ]),
    lathe([
      [0.132, 0.115],
      [0.152, 0.146],
      [0.145, 0.158],
      [0.111, 0.16],
      [0, 0.156],
    ]).scale(1, 1, 0.89),
  );
  fit(
    hull,
    gilt,
    ring(0.102, 0.006)
      .rotateX(PI / 2)
      .scale(1, 1, 0.89)
      .translate(0, -0.159, 0),
    ring(0.156, 0.006)
      .rotateX(PI / 2)
      .scale(1, 1, 0.89)
      .translate(0, 0.144, 0),
  );
  fit(
    hull,
    glowLine,
    lathe([
      [0, -0.203],
      [0.043, -0.196],
      [0.067, -0.182],
      [0.073, -0.17],
      [0, -0.166],
    ]),
    lathe([
      [0.095, 0.149],
      [0.121, 0.157],
      [0.119, 0.167],
      [0.089, 0.176],
      [0, 0.178],
    ]),
  );
  // Graduated cooling slots across the back follow the taper of the bell.
  const vents: BufferGeometry[] = [];
  for (let i = -5; i <= 5; i++) {
    const length = 0.049 - 0.0013 * i * i;
    vents.push(
      new SphereGeometry(1, 12, 8)
        .scale(0.006, length, 0.007)
        .rotateX(-0.117)
        .translate(0, 0.019, -0.201)
        .rotateY(0.115 * i)
        .scale(1, 1, 0.89),
    );
  }
  fit(hull, bronze, ...vents);
  const gap = glow(TONE.light, 0.43),
    jet = glow(TONE.light, 0.31);
  gap.position.set(0, 0.193, 0.069);
  jet.position.y = -0.213;
  hull.add(gap, jet);

  const badge = group(hull);
  badge.position.set(0, 0.013, 0.177);
  badge.rotation.x = -0.075;
  fit(badge, bronze, new SphereGeometry(1, 32, 16).scale(0.051, 0.051, 0.014));
  fit(badge, gilt, ring(0.048, 0.005).translate(0, 0, 0.004));
  const star = new Shape();
  star.moveTo(0, 0.04);
  for (const s of sides) {
    star.bezierCurveTo(s * 0.006, -s * 0.011, s * 0.009, -s * 0.007, s * 0.033, 0);
    star.bezierCurveTo(s * 0.009, s * 0.007, s * 0.006, s * 0.011, 0, s * 0.04);
  }
  fit(
    badge,
    glowLine,
    shell(star.getSpacedPoints(48).slice(0, -1).reverse(), [
      [0.011, 1],
      [0.015, 1],
      [0.017, 0],
    ]),
  );

  const paw = mitten();
  const hands = sides.map((side) => {
    const hand = group(rig);

    const back = shell(paw, [
      [-0.065, 0],
      [-0.061, 0.42],
      [-0.048, 0.75],
      [-0.032, 0.92],
      [-0.015, 0.994],
      [-0.006, 1],
    ]);
    const palm = shell(paw, [
      [0.003, 1],
      [0.016, 0.985],
      [0.037, 0.89],
      [0.054, 0.67],
      [0.063, 0.38],
      [0.066, 0],
    ]);
    fit(hand, clay, back, palm);
    fit(
      hand,
      bisque,
      shell(paw, [
        [-0.009, 0.994],
        [-0.004, 0.999],
        [0.005, 0.996],
      ]),
    );
    fit(
      hand,
      gilt,
      lathe([
        [0, -0.096],
        [0.041, -0.091],
        [0.05, -0.08],
        [0.05, -0.073],
        [0.041, -0.065],
        [0, -0.064],
      ]),
      ring(0.024, 0.003).translate(0, 0.016, 0.064),
    );
    fit(
      hand,
      glowLine,
      new SphereGeometry(1, 16, 10).scale(0.034, 0.012, 0.034).translate(0, -0.093, 0),
      new SphereGeometry(1, 16, 10).scale(0.018, 0.018, 0.006).translate(0, 0.016, 0.066),
    );
    const spark = glow(TONE.light, 0.16);
    spark.position.y = -0.112;
    hand.add(spark);
    assemble(hand);
    hand.scale.set(0.91 * side, 0.94, 0.91);
    return { hand, side, spark, raise: new Spring(0, 150, 17) };
  });

  assemble(head);
  assemble(hull);
  const spring = new Spring(0, 145, 13),
    lift = new Spring(0, 175, 16);
  const turn = new Follow(0, 0.087),
    tilt = new Follow(0, 0.1);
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
        dt = f.reduced ? 0 : f.dt,
        t = f.reduced ? 0 : f.time;
      const v = f.reduced ? 0.5 * speak : f.voice * speak,
        beat = f.reduced ? 0 : f.beat;
      const arrive = f.presence,
        bob = live * sin(2.34 * t),
        wave = sin(5.8 * t);
      const x = turn.to(f.look.yaw * live, dt),
        y = tilt.to(f.look.pitch * live, dt);
      const hop = spring.to(beat * (0.101 * yes + 0.034 * hear + 0.039 * ask - 0.025 * think) + 0.047 * v, dt);
      const gapY = lift.to(
        0.023 * hear + 0.042 * yes + 0.027 * v - 0.022 * think - 0.026 * off + 0.04 * beat * (1 - think),
        dt,
      );
      rig.visible = arrive > 0;
      rig.position.y = 0.83 + hop + 0.022 * bob + 0.03 * yes - 0.135 * off - 0.19 * (1 - arrive);
      rig.scale.setScalar(arrive);
      const bank = Math.tanh(f.travel.x),
        lean = Math.tanh(f.travel.z);
      rig.rotation.y = 0.43 * x;
      rig.position.y += 0.019 * Math.tanh(f.travel.y);
      head.position.set(0.018 * bank, 0, 0.017 * lean);
      hull.rotation.z = -0.16 * bank;
      hull.rotation.x = 0.13 * lean + 0.09 * ask;
      head.position.y = 0.454 + gapY + 0.01 * bob + 0.08 * (1 - arrive);
      head.position.z += 0.044 * ask;
      head.rotation.set(
        0.09 * lean + 0.35 * y - 0.074 * hear + 0.11 * think + 0.075 * off - 0.072 * yes + beat * 0.072,
        0.38 * x + 0.17 * think - 0.32 * (1 - arrive),
        -0.055 * bank - 0.205 * hear + 0.12 * ask + 0.065 * speak * wave + 0.05 * bob,
        'YXZ',
      );
      const stretch = Math.max(-0.085, Math.min(0.09, 0.48 * hop + spring.velocity * 0.13));
      head.scale.set(0.92 - stretch * 0.39, 1 + stretch, 1 - stretch * 0.47);
      hull.scale.set(1 + stretch * 0.3, 1 - stretch * 0.66, 1 + stretch * 0.3);
      hull.rotation.y = -0.2 * x;
      const tint = glowLine.emissive.copy(gold).lerp(mint, yes);
      const u = face.uniforms;
      u.tint.value.copy(tint);
      u.gaze.value.set(0.062 * x + 0.033 * think, -0.072 * y + 0.019 * think + 0.009 * hear);
      const blink = f.reduced ? 0 : Math.max(0, 1 - Math.abs(((t + 1.13) % 4.35) - 1.45) * 10);
      u.size.value.set(
        0.028 + 0.008 * hear + 0.02 * think + 0.034 * yes + 0.009 * ask + 0.004 * v,
        (0.059 + 0.018 * hear - 0.047 * think - 0.043 * yes - 0.055 * off + 0.011 * ask - 0.022 * v) *
          (1 - 0.94 * blink),
      );
      u.smile.value = yes + 0.28 * v;
      u.focus.value = think;
      u.level.value = live * (0.88 + 0.23 * beat + 0.17 * v) + 0.036 * off;
      glowLine.color.copy(tint);
      glowLine.emissiveIntensity = live * (1.4 + 0.85 * f.night + 0.75 * beat + 0.62 * v);
      gap.material.color.copy(tint);
      jet.material.color.copy(tint);
      gap.material.opacity = live * (0.77 + 0.4 * f.night + 0.43 * beat + 0.37 * v);
      jet.material.opacity = live * (0.52 + 0.39 * f.night + 0.45 * yes);
      clay.emissiveIntensity = live * f.night * 0.105;
      gilt.emissiveIntensity = live * f.night * 0.17;
      outline.uniforms.level.value = live * (0.025 + 0.29 * f.night);
      for (let i = 0; i < hands.length; i++) {
        const { hand, side, spark, raise } = hands[i];
        const ear = i ? hear : 0,
          offer = i ? 0 : ask;
        const up = raise.to(ear + yes + offer * 0.71 + speak * (0.34 + 0.14 * v + side * wave * 0.064), dt);
        const spread = Math.min(1, Math.max(0, up * 3.4));
        // Trace an arc around the chest before folding the mitts together in front.
        const fold = 0.982 * think;
        const reach = 0.326 + 0.142 * spread - 0.04 * off * (1 - spread);
        const z = 0.038 + 0.072 * spread + 0.017 * offer - 0.012 * lean;
        const liftY =
          -0.038 + 0.481 * up + 0.135 * yes - 0.065 * offer + 0.013 * side * bob + 0.099 * think - 0.117 * off;
        const reachX = reach * Math.cos(fold) - z * sin(fold);
        const reachZ = z * Math.cos(fold) + reach * sin(fold);
        hand.position.set(side * reachX, liftY, reachZ);
        hand.rotation.set(
          -0.34 + 0.23 * spread + 0.37 * think - 0.16 * speak,
          side * (-0.43 + 0.15 * spread + 0.43 * think),
          side * (2.83 * (1 - spread) + 0.16 * ear - 0.17 * yes + 0.33 * wave * offer - 0.53 * speak - 1.38 * think),
        );
        spark.material.color.copy(tint);
        spark.material.opacity = live * (0.58 + 0.42 * f.night);
      }
    },
  };
}
