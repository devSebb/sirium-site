import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group,
  LatheGeometry, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, ShaderMaterial,
  SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3, type Material,
} from 'three';
import { Follow, glow, TONE, type Candidate, type Frame } from '../kit';

/** Pendulum: a garnet hoop on two casters that holds a library lantern over an open book. */

const { sin, cos, PI, abs, sign, min, max, hypot, acos } = Math;
const HALF_W = 0.478, HALF_H = 0.6, CENTRE = 0.99;
const UP = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0);

/** Lacquer and brass need a room to reflect. A warm sky, pale floor and one tall mullioned window. */
function gloss(material: MeshStandardMaterial, amount: number, night: { value: number }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.night = night;
    shader.uniforms.amount = { value: amount };
    shader.fragmentShader = 'uniform float night;\nuniform float amount;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        vec3 rv = reflect(-normalize(vViewPosition), normal);
        vec3 r = normalize((vec4(rv, 0.0) * viewMatrix).xyz);
        float az = atan(r.x, r.z);
        float pane = smoothstep(0.13, 0.08, abs(az + 0.82)) * smoothstep(-0.35, -0.1, r.y) * smoothstep(0.85, 0.6, r.y);
        pane *= 1.0 - 0.8 * smoothstep(0.035, 0.012, abs(r.y - 0.24));
        float strip = smoothstep(0.07, 0.025, abs(az - 1.25)) * smoothstep(-0.2, 0.1, r.y) * smoothstep(0.75, 0.45, r.y);
        vec3 room = mix(vec3(0.16, 0.10, 0.07), vec3(0.95, 0.82, 0.66), smoothstep(-0.45, 0.75, r.y));
        vec3 shine = mix(vec3(1.0, 0.96, 0.9), vec3(0.45, 0.42, 0.75), night);
        vec3 metal = mix(vec3(1.0), diffuseColor.rgb * 2.0, metalnessFactor);
        totalEmissiveRadiance += amount * (room * metal * mix(0.22, 0.07, night) * (0.25 + metalnessFactor)
          + shine * (pane * 0.75 + strip * 0.45) * mix(1.0, 0.5, night));
        totalEmissiveRadiance += diffuseColor.rgb * night * 0.14;
      }`,
    );
  };
  material.customProgramCacheKey = () => 'pendulum-gloss';
  return material;
}

/** A superellipse loft. `at` gives each station's centre, outward normal and half sizes. */
type Station = { x: number; y: number; nx: number; ny: number; radial: number; depth: number };
function loft(stations: number, sides: number, closed: boolean) {
  const positions = new Float32Array((stations + 1) * (sides + 1) * 3);
  const index: number[] = [];
  for (let i = 0; i < stations; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j, b = a + sides + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  const station: Station = { x: 0, y: 0, nx: 0, ny: 1, radial: 0, depth: 0 };
  const shape = (at: (u: number, s: Station) => void, power = 0.62) => {
    let k = 0;
    for (let i = 0; i <= stations; i++) {
      at(i / stations, station);
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * PI * 2, c = cos(a), s = sin(a);
        const r = sign(c) * abs(c) ** power * station.radial;
        positions[k++] = station.x + station.nx * r;
        positions[k++] = station.y + station.ny * r;
        positions[k++] = sign(s) * abs(s) ** power * station.depth;
      }
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
    // Weld the duplicated seam normals.
    const n = geometry.attributes.normal as BufferAttribute;
    const weld = (a: number, b: number) => {
      const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
      const l = hypot(x, y, z) || 1;
      n.setXYZ(a, x / l, y / l, z / l);
      n.setXYZ(b, x / l, y / l, z / l);
    };
    for (let i = 0; i <= stations; i++) weld(i * (sides + 1), i * (sides + 1) + sides);
    if (closed) for (let j = 0; j <= sides; j++) weld(j, stations * (sides + 1) + j);
  };
  return { geometry, shape };
}

function onHoop(angle: number, inset: number, s: Station) {
  const x = HALF_W * cos(angle), y = HALF_H * sin(angle);
  const nx = cos(angle) / HALF_W, ny = sin(angle) / HALF_H, l = hypot(nx, ny);
  s.nx = nx / l;
  s.ny = ny / l;
  s.x = x - s.nx * inset;
  s.y = CENTRE + y - s.ny * inset;
}

const lathe = (profile: [number, number][], sides = 32) =>
  new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides);

function put(parent: Group, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function create(): Candidate {
  const night = { value: 0 };
  const std = (color: number, roughness: number, metalness: number, shine: number) =>
    gloss(new MeshStandardMaterial({ color, roughness, metalness }), shine, night);
  const lacquer = std(0x8c0c18, 0.2, 0.18, 1);
  const brass = std(TONE.brass, 0.3, 0.68, 1);
  const rubber = std(TONE.graphite, 0.75, 0, 0.15);
  const walnut = std(TONE.walnut, 0.48, 0, 0.35);
  const leather = std(0x5c1a18, 0.55, 0, 0.3);
  const opal = new MeshStandardMaterial({ color: 0xf4eadb, roughness: 0.16, emissive: 0xffd9a6, emissiveIntensity: 0.3, side: DoubleSide });
  gloss(opal, 0.55, night);
  const lensMaterial = new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false });
  const edgeMaterial = new MeshBasicMaterial({ color: TONE.gilt, toneMapped: false });

  const root = new Group(), actor = new Group(), stage = new Group(), chassis = new Group(), hoop = new Group();
  root.add(actor);
  actor.add(chassis, stage);
  chassis.add(hoop);
  // The hoop pivots about its lowest point, so a lean never lifts it off its ankles.
  const rim = new Group();
  rim.position.y = -(CENTRE - HALF_H);
  hoop.add(rim);

  // The one unbroken hoop, with a fine gilt line inset on both faces.
  const band = loft(160, 28, true);
  band.shape((u, s) => { onHoop(u * PI * 2, 0, s); s.radial = 0.023; s.depth = 0.052; }, 0.55);
  put(rim, band.geometry, lacquer);
  for (const z of [-0.0525, 0.0525]) {
    const line = loft(160, 6, true);
    line.shape((u, s) => { onHoop(u * PI * 2, 0.008, s); s.radial = 0.0017; s.depth = 0.0017; }, 1);
    put(rim, line.geometry, edgeMaterial, 0, 0, z);
  }

  // The counterweight: a fat brushed crescent that hugs the inside of the lower curve.
  const weight = loft(56, 28, false);
  const weightEdge = loft(56, 6, false);
  let slid = 9;
  const slide = (centre: number) => {
    if (abs(centre - slid) < 0.0008) return;
    slid = centre;
    const place = (u: number, s: Station, edge: boolean) => {
      const v = u * 2 - 1, body = max(0, 1 - v * v) ** 0.8;
      const thick = 0.006 + 0.125 * body;
      onHoop(-PI / 2 + centre + v * 0.98, 0.018 + (edge ? thick : thick / 2), s);
      s.radial = edge ? 0.0022 : thick / 2;
      s.depth = edge ? 0.0022 : 0.008 + 0.058 * body ** 0.55;
    };
    weight.shape((u, s) => place(u, s, false), 0.72);
    weightEdge.shape((u, s) => place(u, s, true), 1);
  };
  slide(-0.1);
  put(rim, weight.geometry, brass).frustumCulled = false;
  put(rim, weightEdge.geometry, edgeMaterial).frustumCulled = false;

  // Turned links and knuckles.
  const linkGeometry = lathe([[0, -0.5], [0.022, -0.5], [0.022, -0.4], [0.013, -0.36], [0.0145, 0], [0.013, 0.36], [0.022, 0.4], [0.022, 0.5], [0, 0.5]], 20);
  const knuckleGeometry = lathe([[0, -0.031], [0.014, -0.031], [0.018, -0.024], [0.03, -0.022], [0.033, -0.016], [0.033, 0.016], [0.03, 0.022], [0.018, 0.024], [0.014, 0.031], [0, 0.031]]);
  knuckleGeometry.rotateX(PI / 2);
  const direction = new Vector3();
  const stretch = (mesh: Mesh, a: Vector3, b: Vector3) => {
    direction.subVectors(b, a);
    const length = direction.length();
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(UP, direction.divideScalar(length || 1));
    mesh.scale.y = length;
  };
  /** Two equal-thickness bones with a true elbow, bent toward `pole`. Moves `end` within reach. */
  const chord = new Vector3(), bend = new Vector3();
  const elbow = (start: Vector3, end: Vector3, l1: number, l2: number, pole: Vector3, out: Vector3) => {
    chord.subVectors(end, start);
    const d = MathUtils.clamp(chord.length(), abs(l1 - l2) + 0.001, l1 + l2 - 0.001);
    chord.normalize();
    end.copy(start).addScaledVector(chord, d);
    const a = acos(MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    bend.copy(pole).addScaledVector(chord, -pole.dot(chord)).normalize();
    out.copy(start).addScaledVector(chord, l1 * cos(a)).addScaledVector(bend, l1 * sin(a));
  };

  const tyre = lathe([[0.024, -0.026], [0.048, -0.028], [0.06, -0.018], [0.063, 0], [0.06, 0.018], [0.048, 0.028], [0.024, 0.026]], 40);
  tyre.rotateX(PI / 2);
  const hubGeometry = lathe([[0, -0.034], [0.01, -0.034], [0.014, -0.029], [0.031, -0.028], [0.037, -0.022], [0.037, 0.022], [0.031, 0.028], [0.014, 0.029], [0.01, 0.034], [0, 0.034]]);
  hubGeometry.rotateX(PI / 2);
  // Fork cheeks arch over the tyre from the swivel stem down to the axle.
  const cheek = loft(20, 16, false);
  cheek.shape((u, s) => {
    const a = u * PI * 0.5;
    s.x = -0.048 * sin(a * 0.15) + 0.048 * (1 - u) * 0.15;
    s.y = 0.084 * cos(a);
    s.x += 0.022 * sin(a * 2);
    s.nx = -1; s.ny = 0;
    s.radial = 0.026 - 0.01 * u; s.depth = 0.0055;
  }, 0.7);

  const legs = [-1, 1].map((side) => {
    const hip = put(chassis, knuckleGeometry, brass), knee = put(chassis, knuckleGeometry, brass);
    const thigh = put(chassis, linkGeometry, brass), shin = put(chassis, linkGeometry, brass);
    const foot = new Group(), wheel = new Group();
    chassis.add(foot);
    for (const z of [-0.033, 0.033]) put(foot, cheek.geometry, lacquer, 0, 0, z);
    put(foot, lathe([[0, 0], [0.028, 0], [0.028, 0.014], [0.016, 0.022], [0.016, 0.04], [0, 0.04]]), brass, 0, 0.078, 0);
    const crown = put(foot, new SphereGeometry(1, 24, 12), lacquer, 0, 0.078, 0);
    crown.scale.set(0.034, 0.013, 0.04);
    foot.add(wheel);
    put(wheel, tyre, rubber);
    put(wheel, hubGeometry, brass);
    put(wheel, new TorusGeometry(0.026, 0.0018, 6, 32), edgeMaterial, 0, 0, 0.0285);
    // A small off-centre screw makes the roll legible.
    put(wheel, new SphereGeometry(0.0045, 8, 6), rubber, 0, 0.019, 0.029);
    return { side, hip, knee, thigh, shin, foot, wheel };
  });

  // The rim collar rides the hoop. The swivel and lantern live in the chassis frame.
  const collar = new Group();
  rim.add(collar);
  const saddle = loft(12, 24, false);
  saddle.shape((u, s) => {
    const x = (0.5 - u) * 0.085;
    s.x = x; s.y = -x * x * 1.5; s.nx = 0; s.ny = 1;
    const lip = u < 0.08 || u > 0.92 ? 0.004 : 0;
    s.radial = 0.031 + lip; s.depth = 0.059 + lip;
  }, 0.55);
  put(collar, saddle.geometry, brass);
  put(collar, lathe([[0, 0], [0.028, 0], [0.026, 0.012], [0.013, 0.02], [0.013, 0.048], [0, 0.048]]), brass, 0, 0.026, 0);
  const joints = [0, 1, 2].map(() => put(chassis, knuckleGeometry, brass));
  const upper = put(chassis, linkGeometry, brass), fore = put(chassis, linkGeometry, brass);

  const lantern = new Group();
  chassis.add(lantern);
  // Origin is the pivot at the crown; the bell hangs down local -Y.
  put(lantern, lathe([[0, 0.012], [0.014, 0.01], [0.018, -0.008], [0.038, -0.018], [0.043, -0.034], [0, -0.034]]), brass);
  put(lantern, lathe([
    [0.074, -0.19], [0.082, -0.198], [0.095, -0.197], [0.108, -0.184], [0.116, -0.155], [0.116, -0.128],
    [0.108, -0.09], [0.088, -0.059], [0.06, -0.039], [0.035, -0.031], [0, -0.03],
  ], 56), opal);
  const lip = put(lantern, new TorusGeometry(0.081, 0.0055, 10, 64), brass, 0, -0.197, 0);
  lip.rotation.x = PI / 2;
  const lens = put(lantern, lathe([[0.076, -0.19], [0.05, -0.194], [0, -0.197]], 48), lensMaterial);
  lens.material.side = DoubleSide;
  const halo = glow(TONE.light, 0.3, 0.3);
  halo.position.y = -0.205;
  lantern.add(halo);

  // The reading stand: a turned walnut stem, a lipped ledge and a thick open book.
  const BOOK = new Vector3(0.31, 0.825, 0.105);
  put(stage, lathe([[0, 0], [0.105, 0], [0.108, 0.012], [0.09, 0.022], [0.035, 0.035], [0.018, 0.075], [0.014, 0.4], [0.022, 0.43], [0.014, 0.46], [0.018, 0.73], [0.045, 0.765], [0, 0.765]], 40), walnut, BOOK.x, 0, BOOK.z);
  put(stage, new TorusGeometry(0.019, 0.006, 8, 28).rotateX(PI / 2), brass, BOOK.x, 0.43, BOOK.z);
  const desk = new Group();
  desk.position.set(BOOK.x, 0.785, BOOK.z);
  desk.rotation.set(0.17, -0.12, 0);
  stage.add(desk);
  const slab = loft(2, 40, false);
  slab.shape((u, s) => { s.x = 0; s.y = (u - 0.5) * 0.028; s.nx = 1; s.ny = 0; s.radial = 0.18; s.depth = 0.125; }, 0.3);
  put(desk, slab.geometry, walnut);
  for (const u of [-1, 1]) {
    const cap = put(desk, new PlaneGeometry(0.352, 0.242), walnut, 0, u * 0.0142, 0);
    cap.rotation.x = (-u * PI) / 2;
  }
  put(desk, new CylinderGeometry(0.006, 0.006, 0.31, 10).rotateZ(PI / 2), brass, 0, 0.021, 0.115);

  const print = document.createElement('canvas');
  print.width = 256;
  print.height = 320;
  const ctx = print.getContext('2d')!;
  ctx.fillStyle = '#d9c9a8';
  ctx.fillRect(0, 0, 256, 320);
  ctx.fillStyle = '#665444';
  ctx.fillRect(30, 34, 120, 9);
  for (let i = 0; i < 17; i++) ctx.fillRect(30, 66 + i * 13, i % 6 === 5 ? 110 : 188 + ((i * 37) % 9), 3.5);
  const ink = new CanvasTexture(print);
  ink.colorSpace = SRGBColorSpace;
  const paper = new MeshStandardMaterial({ map: ink, roughness: 0.92, side: DoubleSide });
  const fore_edge = std(0xcab690, 0.85, 0, 0.1);
  const leaf = (side: number, lift: number) => {
    const g = new PlaneGeometry(0.152, 0.208, 24, 1);
    g.rotateX(-PI / 2);
    const p = g.attributes.position as BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 0.152 + 0.5;
      const rise = 0.008 + 0.03 * sin(PI * min(1, u * 1.35) * 0.5) * (1 - u * 0.65);
      p.setXY(i, side * u * 0.152, rise * lift);
    }
    // Keep the printed side reading left to right on the near page.
    if (side < 0) {
      const uv = g.attributes.uv as BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    g.computeVertexNormals();
    return g;
  };
  for (const side of [-1, 1]) {
    put(desk, new PlaneGeometry(0.16, 0.222).rotateX(-PI / 2), leather, side * 0.08, 0.017, 0);
    for (let i = 0; i < 4; i++) put(desk, leaf(side, 0.35 + i * 0.22), i === 3 ? paper : fore_edge, 0, 0.018, 0);
  }
  const turning = new Group();
  turning.position.y = 0.024;
  desk.add(turning);
  put(turning, leaf(1, 0.8), paper);
  put(desk, new PlaneGeometry(0.012, 0.09), leather, 0.012, 0.004, 0.14).rotation.x = -0.5;

  // Light on the page: a soft ellipse, which becomes a crisp ring to ask or to confirm.
  const uniforms = () => ({ tint: { value: new Color(TONE.light) }, level: { value: 0.5 }, ringed: { value: 0 } });
  const vertexShader = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
    void main() { vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }`;
  const poolMaterial = new ShaderMaterial({
    uniforms: uniforms(), vertexShader, transparent: true, depthWrite: false,
    fragmentShader: `uniform vec3 tint; uniform float level; uniform float ringed; varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float soft = smoothstep(1.0, 0.25, d);
        float ring = smoothstep(0.13, 0.05, abs(d - 0.7));
        gl_FragColor = vec4(tint, level * mix(soft, max(ring, soft * 0.3), ringed));
        #include <colorspace_fragment>
      }`,
  });
  const pool = put(desk, new PlaneGeometry(0.29, 0.2).rotateX(-PI / 2), poolMaterial, 0, 0.061, 0);
  pool.renderOrder = 2;
  const beamMaterial = new ShaderMaterial({
    uniforms: uniforms(), vertexShader, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    fragmentShader: `uniform vec3 tint; uniform float level; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float a = level * facing * facing * smoothstep(0.0, 0.75, vUv.y) * (0.35 + 0.65 * vUv.y);
        gl_FragColor = vec4(tint, a);
        #include <colorspace_fragment>
      }`,
  });
  // A unit cone from the lens (y = 0) to the page (y = -1).
  const beamGeometry = new CylinderGeometry(0.07, 0.13, 1, 48, 1, true).translate(0, -0.5, 0);
  const beam = put(chassis, beamGeometry, beamMaterial);
  beam.renderOrder = 3;

  const contact = new ShaderMaterial({
    transparent: true, depthWrite: false, vertexShader,
    fragmentShader: `varying vec2 vUv; void main() { float d = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(0.05, 0.03, 0.02, 0.42 * smoothstep(1.0, 0.1, d)); }`,
  });
  const shadowGeometry = new PlaneGeometry(1, 1).rotateX(-PI / 2);
  const shadows = legs.map(() => {
    const s = put(chassis, shadowGeometry, contact, 0, 0.002, 0);
    s.scale.set(0.2, 1, 0.12);
    return s;
  });

  const ease = () => new Follow(0, 0.16);
  const follow = { yaw: ease(), theta: ease(), x: ease(), y: ease(), z: ease(), ax: ease(), ay: ease(), az: ease(), slide: ease(), lean: ease() };
  const warm = new Color(TONE.light), amber = new Color(0xffa21f), mint = new Color(TONE.mint);
  const hue = new Color();
  const start = new Vector3(), end = new Vector3(), mid = new Vector3(), pole = new Vector3();
  const aim = new Vector3(), lensAt = new Vector3(), page = new Vector3();
  let roll = 0;

  function update(f: Frame) {
    const w = f.weight, wait = w['needs-you'], ok = w.approved, away = w.unbound;
    const live = !f.reduced, dt = live ? f.dt : 0;
    const t = live ? f.time : 0;
    const beat = live ? f.beat : 0;
    const voice = live ? f.voice : 0.5 * w.speaking;
    const moving = live ? min(1, hypot(f.travel.x, f.travel.z) * 1.8) : 0;
    const arrive = MathUtils.smoothstep(f.presence, 0, 1);
    const greet = sin(PI * arrive);
    night.value = f.night;
    root.visible = f.presence > 0;
    actor.scale.setScalar(max(0.001, MathUtils.smoothstep(f.presence, 0, 0.55)));
    // Still moods hold their aim: idle life fades while it waits on a decision.
    const calm = (1 - wait) * (1 - away);

    const yaw = follow.yaw.to(0.66 - 0.4 * w.listening - 0.22 * wait - 0.12 * w.speaking + 0.07 * w.thinking
      + f.look.yaw * (0.25 * w.listening + 0.12 * w.speaking) + 0.025 * sin(t * 0.43) * calm, dt);
    chassis.rotation.y = MathUtils.clamp(yaw, 0.2, 0.8);
    roll += f.travel.x * dt / 0.063;
    const entrance = -(1 - arrive) * 0.07;
    chassis.position.set(entrance - 0.03 * away, 0, -0.035);

    // The hoop: breathes on its ankles, leans toward the listener.
    const sway = sin(t * 0.9) * calm;
    const lean = follow.lean.to(-0.065 + 0.035 * w.listening - 0.025 * wait + 0.04 * w.thinking, dt);
    hoop.position.set(0, CENTRE - HALF_H + 0.006 * sin(t * 1.7) * calm - 0.018 * ok * beat - 0.02 * away, 0);
    hoop.rotation.set(0.035 * w.listening + 0.008 * sin(t * 1.3) * moving, 0, lean + 0.012 * sway - 0.03 * f.travel.x * Number(live));
    hoop.updateMatrix();
    rim.updateMatrix();

    slide(follow.slide.to(-0.11 + 0.055 * sin(t * 1.15) * (w.idle + 0.4 * w.speaking) + 0.04 * w.listening
      + w.thinking * (0.17 + 0.07 * sin(t * 1.4 + PI)) - 0.12 * wait + 0.11 * away, dt));

    // Casters stay planted; in travel they skate alternately.
    legs.forEach((leg, i) => {
      const gait = sin(t * 7 + i * PI) * moving + sin(PI * 2 * arrive + i * PI) * greet * 0.6;
      const x = leg.side * (0.29 - 0.015 * away) + 0.035 * gait - 0.01;
      const z = -leg.side * 0.012;
      leg.foot.position.set(x, 0.063, z);
      leg.wheel.rotation.z = -roll - (x + entrance) / 0.063;
      shadows[i].position.set(x, 0.002 + i * 0.0003, z);
      // Hip points are on the outer face of the lower hoop.
      start.set(leg.side * 0.215, 0, 0);
      start.y = CENTRE - HALF_H * Math.sqrt(1 - (start.x / HALF_W) ** 2) - 0.026;
      start.applyMatrix4(rim.matrix).applyMatrix4(hoop.matrix);
      end.set(x, 0.19, z);
      pole.set(leg.side, -0.15, 0);
      elbow(start, end, 0.155, 0.135, pole, mid);
      leg.hip.position.copy(start);
      leg.knee.position.copy(mid);
      stretch(leg.thigh, start, mid);
      // The shin always reaches the fork, even when the hoop dips.
      end.set(x, 0.186, z);
      stretch(leg.shin, mid, end);
    });

    // The collar travels the upper arc; thinking traces it.
    const theta = follow.theta.to(1.23 + 0.02 * sway - 0.1 * wait - 0.06 * w.listening
      + w.thinking * (0.45 + 0.42 * sin(t * 0.95)) + 0.55 * away, dt);
    collar.position.set(HALF_W * cos(theta), CENTRE + HALF_H * sin(theta), 0);
    collar.rotation.z = Math.atan2(sin(theta) / HALF_H, cos(theta) / HALF_W) - PI / 2;
    collar.updateMatrix();
    start.set(0, 0.074, 0).applyMatrix4(collar.matrix).applyMatrix4(rim.matrix).applyMatrix4(hoop.matrix);
    joints[0].position.copy(start);

    // Lantern pivot, relative to the collar so it rides with it.
    const nod = sin(t * 5.2) * voice * w.speaking;
    end.set(
      follow.x.to(0.135 - 0.02 * w.listening - 0.07 * w.thinking - 0.006 * wait - 0.16 * away, dt),
      follow.y.to(-0.005 - 0.075 * w.listening + 0.008 * w.thinking + 0.025 * wait + 0.025 * w.speaking - 0.2 * away, dt),
      follow.z.to(0.065 + 0.11 * w.listening + 0.04 * wait - 0.065 * away, dt),
    ).add(start);
    end.y += 0.022 * nod + 0.006 * sin(t * 1.7 + 1) * calm - 0.085 * beat * (ok + greet) - 0.05 * greet;
    pole.set(-0.25, 1, 0);
    elbow(start, end, 0.165, 0.15, pole, mid);
    joints[1].position.copy(mid);
    joints[2].position.copy(end);
    stretch(upper, start, mid);
    stretch(fore, mid, end);
    lantern.position.copy(end);

    // Aim at the book, expressed in the chassis frame.
    page.copy(BOOK).setY(0.84).sub(chassis.position).applyAxisAngle(UP, -chassis.rotation.y);
    aim.set(
      follow.ax.to(MathUtils.lerp(page.x, end.x + 0.03, away), dt),
      follow.ay.to(MathUtils.lerp(page.y, end.y - 0.5, away) + 0.34 * w.listening, dt),
      follow.az.to(MathUtils.lerp(page.z, end.z + 0.04, away) + 0.1 * w.listening, dt),
    ).sub(end).normalize();
    aim.x += f.look.yaw * 0.25 * w.listening;
    aim.y -= 0.14 * nod + f.look.pitch * 0.15 * w.listening;
    lantern.quaternion.setFromUnitVectors(DOWN, aim.normalize());

    // Light.
    hue.copy(warm).lerp(amber, wait).lerp(mint, ok);
    const on = (1 - away) * MathUtils.smoothstep(f.presence, 0.5, 1);
    lensMaterial.color.copy(hue).lerp(warm, 0.2 * (1 - on)).multiplyScalar(0.35 + 0.75 * on);
    opal.emissive.copy(hue);
    opal.emissiveIntensity = (0.14 + 0.26 * f.night + 0.14 * voice + 0.3 * max(wait, ok)) * (0.25 + 0.75 * on);
    halo.material.color.copy(hue);
    halo.material.opacity = on * (0.16 + 0.28 * f.night + 0.2 * voice + 0.18 * beat);
    edgeMaterial.color.setHex(TONE.gilt).multiplyScalar(0.62 + 0.42 * f.night + 0.3 * voice).lerp(hue, 0.7 * max(wait, ok));

    lensAt.set(0, -0.195, 0).applyQuaternion(lantern.quaternion).add(end);
    direction.subVectors(page, lensAt);
    const reach = direction.length();
    beam.position.copy(lensAt);
    beam.quaternion.setFromUnitVectors(DOWN, direction.divideScalar(reach));
    beam.scale.set(1 - 0.25 * wait, reach, 1 - 0.25 * wait);
    // The beam only lands on the page while the lantern is aimed there.
    const onPage = on * (1 - 0.92 * w.listening) * (1 - moving);
    beamMaterial.uniforms.tint.value.copy(hue);
    beamMaterial.uniforms.level.value = onPage * (0.2 + 0.1 * f.night + 0.1 * voice + 0.3 * max(wait, ok));
    poolMaterial.uniforms.tint.value.copy(hue).lerp(warm, 0.001);
    poolMaterial.uniforms.level.value = onPage * (0.55 + 0.15 * f.night + 0.45 * max(wait, ok) + 0.12 * voice);
    poolMaterial.uniforms.ringed.value = min(1, wait + ok);
    pool.scale.setScalar(1 - 0.12 * wait - 0.2 * ok * beat);

    paper.emissive.copy(hue);
    paper.emissiveIntensity = 0.03 + 0.09 * f.night * on;
    // While thinking, one leaf lifts and turns over.
    const cycle = live ? MathUtils.smoothstep((t * 0.34) % 1, 0.1, 0.9) : 0.3;
    turning.rotation.z = PI * cycle * w.thinking;
    turning.visible = w.thinking > 0.2;
    // The stand stays behind when it sets off.
    stage.scale.setScalar(max(0.001, 1 - moving));
    stage.visible = moving < 0.98;
  }

  update({
    time: 0, dt: 0, mood: 'idle', beat: 0, voice: 0, night: 0, presence: 1, reduced: true,
    weight: { idle: 1, listening: 0, thinking: 0, speaking: 0, 'needs-you': 0, approved: 0, unbound: 0 },
    look: { yaw: 0, pitch: 0 }, travel: { x: 0, y: 0, z: 0 },
  });
  return { root, update };
}
