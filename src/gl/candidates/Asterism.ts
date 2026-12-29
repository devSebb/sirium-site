import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { Follow, Spring, TONE, glowTexture, type Candidate } from './kit';

/**
 * Asterism: a host cut out of the night sky.
 *
 * The body is a robed silhouette of deep indigo with a gold edge, so it reads on sunlit stone.
 * Inside it is a constellation: stars at the joints, joined by fine lines, with the brightest
 * star at the heart. The stars do the acting. When it leaves, or is not assigned, the figure
 * lets go and the stars drift apart.
 */

type P = readonly [number, number, number];

// The joints of the figure, at rest. Metres, facing +Z.
const HEAD: P = [0, 1.607, 0.01];
const NECK: P = [0, 1.47, 0];
const HEART: P = [0, 1.26, 0.147];
const WAIST: P = [0, 0.98, 0.112];
const TIP: P = [0, 0.15, 0.149];
const SHOULDER = 0.2;

/** Where the elbows and hands go for each state: [elbow, hand] for its right side (+X), then its left. */
const ARMS = {
  idle: [[0.3, 1.19, 0.04], [0.194, 0.99, 0.17], [-0.32, 1.21, 0.03], [-0.28, 0.91, 0.095]],
  listening: [[0.435, 1.31, 0.03], [0.233, 1.615, 0.12], [-0.26, 1.17, 0.02], [-0.2, 0.95, 0.14]],
  thinking: [[0.26, 1.055, 0.11], [-0.174, 1.105, 0.22], [-0.20, 1.16, 0.17], [-0.14, 1.478, 0.206]],
  speaking: [[0.334, 1.21, 0.1], [0.465, 1.45, 0.16], [-0.317, 1.16, 0.1], [-0.416, 1.105, 0.228]],
  'needs-you': [[0.365, 1.146, 0.1], [0.334, 1.377, 0.258], [-0.253, 1.12, 0.05], [-0.129, 1.189, 0.203]],
  approved: [[0.31, 1.54, 0.02], [0.45, 1.709, 0.06], [-0.31, 1.54, 0.02], [-0.45, 1.709, 0.06]],
  unbound: [[0.24, 1.17, 0.0], [0.2, 0.95, 0.06], [-0.24, 1.17, 0.0], [-0.2, 0.95, 0.06]],
} as const;
const STATES = Object.keys(ARMS) as (keyof typeof ARMS)[];

// The robe: radius at each height, before it is flattened front to back.
const ROBE: [number, number][] = [
  [0, 0.16], [0.12, 0.17], [0.24, 0.21], [0.29, 0.27], [0.3, 0.31], [0.284, 0.39],
  [0.237, 0.55], [0.159, 0.83], [0.132, 0.99], [0.15, 1.13], [0.187, 1.27],
  [0.228, 1.37], [0.218, 1.41], [0.126, 1.48], [0.075, 1.53], [0, 1.54],
];
const DEPTH = 0.76;
const { sin, cos, PI } = Math;
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

// The folds open out from the waist. Draw the hem to a point along each fold.
function mantle() {
  const geometry = new LatheGeometry(ROBE.map(([r, y]) => new Vector2(r, y)), 96);
  const p = geometry.getAttribute('position');
  const trail = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const a = Math.atan2(p.getX(i), p.getZ(i));
    const low = smooth((1.14 - y) / 0.87);
    trail[i] = low * low;
    const fold = cos(8 * a + 1.5 * (1 - low));
    const width = 1 + (0.025 + 0.09 * low) * fold;
    p.setXYZ(i, p.getX(i) * width, y - low * low * (0.058 * fold + 0.061 * cos(a * 2)),
      p.getZ(i) * width * DEPTH - 0.106 * low);
  }
  geometry.setAttribute('trail', new BufferAttribute(trail, 1));
  geometry.computeVertexNormals();
  return geometry;
}

// A hanging sleeve follows a quadratic through the arm. Its lower edge is
// weighted toward the ground even when the wrist rises above the shoulder.
function sleeve(material: ShaderMaterial, side: number) {
  const n = 24, m = 32;
  const geometry = new BufferGeometry();
  const vertices = new BufferAttribute(new Float32Array(3 * n * (m + 1)), 3).setUsage(DynamicDrawUsage);
  const indices: number[] = [];
  for (let i = 0; i < n * m; i++) {
    const j = i % n === n - 1 ? i - n + 1 : i + 1;
    indices.push(i, j, i + n, j, j + n, i + n);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', vertices);
  geometry.setAttribute('trail', new BufferAttribute(new Float32Array(vertices.count), 1));
  const normals = new BufferAttribute(new Float32Array(vertices.count * 3), 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('normal', normals);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const d = new Vector3(), u = new Vector3(), v = new Vector3(), p = new Vector3();
  const start = new Vector3(side * 0.157, 1.389, 0);
  function drape(elbow: Vector3, hand: Vector3) {
    u.set(side, 0, 0);
    for (let j = 0; j <= m; j++) {
      const t = j / m, h = 1 - t;
      p.copy(start).multiplyScalar(h * h).addScaledVector(elbow, 2 * h * t).addScaledVector(hand, t * t);
      d.subVectors(elbow, start).multiplyScalar(h).addScaledVector(hand, t).addScaledVector(elbow, -t).normalize();
      u.addScaledVector(d, -u.dot(d)).normalize();
      v.crossVectors(u, d);
      const radius = (0.087 - 0.026 * sin(t * PI) + 0.015 * t) * (1 - smooth((t - 0.86) / 0.14));
      const drop = (0.096 + 0.17 * smooth((hand.y - 0.93) / 0.42)) * sin(PI * t ** 2) ** 2;
      for (let i = 0; i < n; i++) {
        const a = 2 * PI * i / n;
        const x = sin(a), z = cos(a);
        const fold = drop * (0.5 - 0.5 * x);
        vertices.setXYZ(n * j + i, p.x + radius * (u.x * x + v.x * z),
          p.y + radius * (u.y * x + v.y * z) - fold, p.z + radius * (u.z * x + v.z * z) - fold * 0.23);
      }
    }
    // Use the ring before the pointed cuff for its limiting tangent.
    for (let j = 0; j <= m; j++) {
      const row = n * Math.min(j, m - 1);
      for (let i = 0; i < n; i++) {
        u.fromBufferAttribute(vertices, row + (i + 1) % n)
          .sub(p.fromBufferAttribute(vertices, row + (i + n - 1) % n));
        v.fromBufferAttribute(vertices, n * Math.min(m, j + 1) + i)
          .sub(p.fromBufferAttribute(vertices, n * Math.max(0, j - 1) + i));
        d.crossVectors(u, v).normalize();
        normals.setXYZ(j * n + i, d.x, d.y, d.z);
      }
    }
    vertices.needsUpdate = normals.needsUpdate = true;
  }
  return { mesh, drape };
}

const nightVertex = /* glsl */ `
attribute float trail;
uniform vec2 sway;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  // The hem trails behind when it moves.
  world.xz += sway * trail;
  vWorld = position;
  vec4 mv = viewMatrix * world;
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const nightFragment = /* glsl */ `
uniform vec3 sky;
uniform vec3 deep;
uniform vec3 edge;
uniform float cover;
uniform float level;
uniform float time;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorld;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  float rim = pow(1.0 - facing, 2.2);
  // A sky inside the figure: small fixed stars that twinkle, denser toward the heart.
  vec3 grid = vWorld * 46.0;
  float seed = hash(floor(grid));
  float round = 1.0 - smoothstep(0.08, 0.3, length(fract(grid) - 0.5));
  float star = step(0.965, seed) * round * (0.55 + 0.45 * sin(time * (1.0 + 3.0 * fract(seed * 91.0)) + seed * 40.0));
  // Deep at the hem, a little violet toward the head, like a sky clearing upward.
  vec3 colour = mix(deep, sky, smoothstep(0.3, 1.8, vWorld.y) * 0.16);
  colour += edge * (pow(rim, 1.6) * 1.1 + star * 1.2) * level;
  gl_FragColor = vec4(colour, cover);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= cover;
}`;

const starVertex = /* glsl */ `
attribute vec3 centre;
attribute vec3 tone;   // size, brightness, twinkle seed
uniform float time;
uniform float spread;
uniform vec3 gaze;
varying vec2 vPoint;
varying float vBright;
varying float vSize;
void main() {
  vPoint = position.xy;
  bool eye = gl_InstanceID == 1 || gl_InstanceID == 2;
  float phase = .5 + .5 * sin(time * (1.3 + tone.z * 2.4) + tone.z * 31.0);
  float twinkle = 0.73 + 0.64 * phase * phase * phase;
  // Eye stars live on the face. Mask them as their hemisphere turns away.
  if (eye) {
    vec3 facing = mat3(modelViewMatrix) * centre;
    twinkle = smoothstep(-.08,.15,dot(normalize(mat3(modelViewMatrix)*gaze), normalize(-facing-modelViewMatrix[3].xyz)));
  }
  vBright = tone.y * twinkle;
  vSize = eye ? 0.0 : tone.x;
  vec4 mv = modelViewMatrix * vec4(centre, 1.0);
  // Draw the stars just in front of the body they sit in.
  mv.z += 0.006;
  vec2 size = eye ? vec2(.84, 1.32) : vec2(.94 + .08 * phase);
  mv.xy += position.xy * size * tone.x * spread * length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * mv;
}`;

const starFragment = /* glsl */ `
uniform vec3 tint;
uniform vec3 hot;
uniform vec3 ink;
uniform float level;
uniform float cover;
varying vec2 vPoint;
varying float vBright;
varying float vSize;
void main() {
  float r = length(vPoint);
  float core = exp(-r * r / 0.022);
  float halo = exp(-r * r / 0.12) * 0.21;
  // The four-pointed glint of a bright star, longer on the larger ones.
  float reach = 0.28 + 0.72 * smoothstep(0.03, 0.09, vSize);
  float flare = exp(-abs(vPoint.x) / 0.034) * max(0.0, 1.0 - abs(vPoint.y) / reach)
              + exp(-abs(vPoint.y) / 0.034) * max(0.0, 1.0 - abs(vPoint.x) / reach);
  if (vSize == 0.0) flare *= .29;
  float light = (core * 1.6 + halo + flare * 1.03) * vBright * level;
  // The inner penumbra covers sunlit stone without dulling the diffraction rays.
  float shade = exp(-r * r / .087) * smoothstep(.46, .86, cover) * .76 * min(1., vBright);
  float alpha = clamp(cover * (core + flare * .5) * vBright + shade, 0., 1.);
  gl_FragColor = vec4(mix(tint, hot, core) * light + ink * shade, alpha);
  #include <colorspace_fragment>
}`;

const lineVertex = /* glsl */ `
attribute vec3 from;
attribute vec3 to;
attribute vec2 corner;  // along 0 or 1, side -1 or 1
uniform float width;
varying float vSide;
varying float vAlong;
void main() {
  vSide = corner.y;
  vAlong = corner.x;
  vec4 a = modelViewMatrix * vec4(from, 1.0);
  vec4 b = modelViewMatrix * vec4(to, 1.0);
  vec2 heading = normalize(b.xy - a.xy + vec2(1e-6, 0.0));
  vec4 p = mix(a, b, corner.x);
  p.z += 0.004;
  p.xy += vec2(-heading.y, heading.x) * corner.y * width * length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * p;
}`;

const lineFragment = /* glsl */ `
uniform vec3 tint;
uniform float level;
uniform float cover;
uniform float time;
varying float vSide;
varying float vAlong;
void main() {
  float core = exp(-vSide * vSide / 0.05);
  // The line stops short of each star, and a pulse runs along it.
  float ends = smoothstep(0.0, 0.14, vAlong) * (1.0 - smoothstep(0.86, 1.0, vAlong));
  float pulse = 0.72 + 0.28 * sin(vAlong * 9.0 - time * 3.0);
  float light = core * ends * pulse * level;
  gl_FragColor = vec4(tint * light, cover * core * ends * 0.7);
  #include <colorspace_fragment>
}`;

/** A small repeatable generator, so the sky is the same every time. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const robeRadius = (y: number) => {
  for (let i = 1; i < ROBE.length; i++) {
    const [r0, y0] = ROBE[i - 1];
    const [r1, y1] = ROBE[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
};

export function asterism(): Candidate {
  const root = new Group();
  const figure = new Group();
  root.add(figure);
  const random = seeded(7);

  // ── The night it is cut from ──────────────────────────────────────────────────────────────
  const night = new ShaderMaterial({
    uniforms: {
      sway: { value: new Vector2() },
      sky: { value: new Color(TONE.violet) },
      deep: { value: new Color(TONE.ink) },
      edge: { value: new Color(TONE.light) },
      cover: { value: 0.9 },
      level: { value: 1 },
      time: { value: 0 },
    },
    vertexShader: nightVertex,
    fragmentShader: nightFragment,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const robe = new Mesh(mantle(), night);
  // A cowl swept back at the nape, with a vaulted brow and a soft point.
  const hood = new LatheGeometry([
    new Vector2(0, -0.18), new Vector2(0.109, -0.149), new Vector2(0.137, -0.123),
    new Vector2(0.143, -0.063), new Vector2(0.14, 0.01), new Vector2(0.122, 0.079),
    new Vector2(0.087, 0.12), new Vector2(0.036, 0.15), new Vector2(0, 0.16),
  ], 64);
  const shell = hood.getAttribute('position');
  for (let i = 0; i < shell.count; i++) {
    const y = shell.getY(i);
    shell.setZ(i, shell.getZ(i) * 0.98 - 0.063 * smooth(-y / 0.16) - 0.061 * smooth(y / 0.17));
  }
  hood.setAttribute('trail', new BufferAttribute(new Float32Array(shell.count), 1));
  hood.computeVertexNormals();
  const head = new Mesh(hood, night);
  const sleeves = [sleeve(night, 1), sleeve(night, -1)];
  figure.add(robe, head, sleeves[0].mesh, sleeves[1].mesh);

  // ── Its stars ─────────────────────────────────────────────────────────────────────────────
  // Named stars sit on the joints and move with them. The rest are fixed in the robe.
  interface Star {
    at: Vector3;
    size: number;
    bright: number;
    /** Where it drifts to when the figure lets go: low when unassigned, high when arriving. */
    low: Vector3;
    high: Vector3;
    lag: number;
  }
  const stars: Star[] = [];
  const star = (p: P, size: number, bright = 1): number => {
    const a = random() * Math.PI * 2;
    const r = 0.1 + 0.31 * Math.sqrt(random());
    stars.push({
      at: new Vector3(...p),
      size,
      bright,
      low: new Vector3(Math.cos(a) * r, 0.1 + 0.34 * random() * random(), Math.sin(a) * r * 0.8),
      high: new Vector3(Math.cos(a) * (0.04 + r), 1.0 + 0.72 * random(), Math.sin(a) * r),
      lag: 0.3 + 0.7 * random(),
    });
    return stars.length - 1;
  };
  const S = {
    heart: star(HEART, 0.13, 1.5),
    eyeR: star([0.051, 1.609, 0.135], 0.042, 1.2),
    eyeL: star([-0.051, 1.609, 0.135], 0.042, 1.2),
    neck: star(NECK, 0.035),
    shoulderR: star([SHOULDER, 1.41, 0.02], 0.055),
    shoulderL: star([-SHOULDER, 1.41, 0.02], 0.055),
    elbowR: star(ARMS.idle[0], 0.04),
    handR: star(ARMS.idle[1], 0.07, 1.25),
    elbowL: star(ARMS.idle[2], 0.04),
    handL: star(ARMS.idle[3], 0.07, 1.25),
    waist: star(WAIST, 0.04),
    hemR: star([0.17, 0.62, 0.05], 0.05),
    hemL: star([-0.17, 0.62, 0.05], 0.05),
    kneeR: star([0.1, 0.36, 0.04], 0.035),
    kneeL: star([-0.1, 0.36, 0.04], 0.035),
    tip: star(TIP, 0.06, 1.1),
    collarR: star([0.113, 1.425, 0.107], 0.036),
    collarL: star([-0.113, 1.425, 0.107], 0.036),
    throat: star([0, 1.368, 0.153], 0.046),
  };
  // A wreath of five small stars over the head.
  const crown = [-2, -1, 0, 1, 2].map((i) =>
    star([0.105 * Math.sin(i * 0.52), 1.76 + 0.035 * Math.cos(i * 0.52) - 0.035, 0.02], i === 0 ? 0.069 : 0.037, 0.9),
  );
  // Dust: faint stars scattered through the robe.
  const dustStart = stars.length;
  for (let i = 0; i < 38; i++) {
    const y = 0.3 + 1.05 * random();
    const a = (random() - 0.5) * 2.2;
    const r = robeRadius(y) * (0.25 + 0.6 * random());
    star([Math.sin(a) * r * 1.16, y, Math.cos(a) * r * DEPTH + 0.02], 0.014 + 0.014 * random(), 0.55);
  }
  const links: [number, number][] = [
    [S.neck, S.collarR], [S.neck, S.collarL], [S.collarR, S.shoulderR], [S.collarL, S.shoulderL],
    [S.collarR, S.throat], [S.collarL, S.throat], [S.shoulderR, S.elbowR], [S.elbowR, S.handR],
    [S.shoulderL, S.elbowL], [S.elbowL, S.handL], [S.shoulderR, S.heart], [S.shoulderL, S.heart],
    [S.heart, S.waist], [S.waist, S.hemR], [S.waist, S.hemL], [S.hemR, S.kneeR], [S.hemL, S.kneeL],
    [S.kneeR, S.tip], [S.kneeL, S.tip], [crown[0], crown[1]], [crown[1], crown[2]], [crown[2], crown[3]],
    [crown[3], crown[4]],
  ];

  const now = stars.map((s) => s.at.clone());
  const quad = new PlaneGeometry(2, 2);
  const starGeometry = new InstancedBufferGeometry();
  starGeometry.index = quad.index;
  starGeometry.setAttribute('position', quad.getAttribute('position'));
  const centres = new InstancedBufferAttribute(new Float32Array(3 * stars.length), 3).setUsage(DynamicDrawUsage);
  const tones = new InstancedBufferAttribute(new Float32Array(3 * stars.length), 3).setUsage(DynamicDrawUsage);
  stars.forEach((s, i) => tones.setXYZ(i, s.size, s.bright, random()));
  starGeometry.setAttribute('centre', centres);
  starGeometry.setAttribute('tone', tones);
  starGeometry.instanceCount = stars.length;
  const starMaterial = new ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      spread: { value: 1 },
      gaze: { value: new Vector3() },
      tint: { value: new Color(TONE.light) },
      hot: { value: new Color(TONE.lightHot) },
      ink: { value: new Color(TONE.ink) },
      level: { value: 1 },
      cover: { value: 0.6 },
    },
    vertexShader: starVertex,
    fragmentShader: starFragment,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const sky = new Mesh(starGeometry, starMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = 4;

  const from = new BufferAttribute(new Float32Array(12 * links.length), 3).setUsage(DynamicDrawUsage);
  const to = new BufferAttribute(new Float32Array(12 * links.length), 3).setUsage(DynamicDrawUsage);
  const corner = new Float32Array(8 * links.length);
  const index: number[] = [];
  links.forEach((_, i) => {
    corner.set([0, -1, 0, 1, 1, -1, 1, 1], 8 * i);
    index.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 1, 4 * i + 3, 4 * i + 2);
  });
  const lineGeometry = new BufferGeometry();
  lineGeometry.setAttribute('position', new BufferAttribute(new Float32Array(12 * links.length), 3));
  lineGeometry.setAttribute('from', from);
  lineGeometry.setAttribute('to', to);
  lineGeometry.setAttribute('corner', new BufferAttribute(corner, 2));
  lineGeometry.setIndex(index);
  const lineMaterial = new ShaderMaterial({
    uniforms: {
      width: { value: 0.012 },
      tint: { value: new Color(TONE.light) },
      level: { value: 1 },
      cover: { value: 0.5 },
      time: { value: 0 },
    },
    vertexShader: lineVertex,
    fragmentShader: lineFragment,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
  });
  const web = new Mesh(lineGeometry, lineMaterial);
  web.frustumCulled = false;
  web.renderOrder = 3;
  figure.add(web, sky);

  const pool = new Mesh(
    new PlaneGeometry(1.5, 1.5),
    new MeshBasicMaterial({ map: glowTexture(), color: TONE.light, blending: AdditiveBlending, depthWrite: false, transparent: true }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.012;
  root.add(pool);

  // ── Acting ────────────────────────────────────────────────────────────────────────────────
  const arm = [0, 1, 2, 3].map(() => new Vector3());
  const v = new Vector3();
  const headYaw = new Follow(0, 0.11);
  const headPitch = new Follow(0, 0.11);
  const lean = new Follow(0, 0.16);
  const bow = new Spring(0, 70, 11);
  const dragX = new Spring(0, 40, 9);
  const dragZ = new Spring(0, 40, 9);
  const gold = new Color(TONE.light);
  const mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);
  const tint = new Color();
  let last = 'idle', changedAt = 0, orbit = 0;
  // Snap exactly on a still frame, even when coming out of a moving pose.
  const follow = (track: Follow, target: number, dt: number) => dt ? track.to(target, dt) : (track.value = target);
  const vHead = new Vector3(...HEAD);
  const eyes = [S.eyeR, S.eyeL];

  return {
    root,
    update(frame) {
      const { weight: w, reduced, night: dark } = frame;
      const t = reduced ? 0.8 : frame.time, dt = reduced ? 0 : frame.dt;
      const beat = reduced ? 0 : frame.beat, voice = reduced ? 0.52 * w.speaking : frame.voice;
      if (frame.mood !== last) {
        last = frame.mood;
        changedAt = frame.time;
      }
      const age = dt ? frame.time - changedAt : 2;
      const accent = last === 'needs-you' || last === 'approved' ? 1 : 0;
      const gather = accent * smooth(age / 0.1) * (1 - smooth((age - 0.12) / 0.13));
      const release = accent * smooth((age - 0.11) / 0.22) * (1 - smooth((age - 0.33) / 0.34));
      const ask = w['needs-you'], yes = w.approved;
      root.visible = frame.presence > 0.002;
      const alive = frame.reduced ? 0 : 1;
      const arrive = Math.min(1, frame.presence);
      // How far the figure has let go of its stars: fully when away, and while it arrives.
      const adrift = Math.max(w.unbound, 1 - arrive * arrive * (3 - 2 * arrive));
      const held = 1 - adrift;
      const beatT = (t * 0.85) % 1;
      const pulse =
        alive * w['needs-you'] * (Math.exp(-((beatT - 0.12) ** 2) / 0.004) + 0.7 * Math.exp(-((beatT - 0.36) ** 2) / 0.005));

      // The whole figure: it floats, leans toward you and bows.
      const forward = follow(lean, 0.064 * w.listening + 0.061 * w['needs-you'] + 0.021 * w.speaking, dt);
      const dip = bow.to(0.035 * beat * (w.approved + 0.5 * w.speaking + 0.5 * w.listening), dt);
      figure.position.set(0, alive * held * (0.018 * Math.sin(1.4 * t) + 0.006 * Math.sin(0.7 * t)), 0.022 * w['needs-you']);
      figure.rotation.set(forward + dip, 0.25 * held * frame.look.yaw, -0.026 * dragX.to(alive * Math.tanh(frame.travel.x), dt));
      night.uniforms.sway.value.set(-0.16 * dragX.value, -0.16 * dragZ.to(alive * Math.tanh(frame.travel.z), dt));

      // Its arms.
      for (let i = 0; i < 4; i++) {
        arm[i].set(0, 0, 0);
        for (const state of STATES) arm[i].addScaledVector(v.fromArray(ARMS[state][i]), w[state]);
      }
      // Gather the light into the chest before casting it out.
      arm[1].x += (ask + yes) * (0.03 * release - 0.37 * gather);
      arm[1].y += ask * (0.05 * release - 0.19 * gather) + yes * (0.079 * release - 0.43 * gather);
      arm[1].z -= 0.15 * ask * gather;
      arm[3].x -= yes * (0.03 * release - 0.37 * gather);
      arm[3].y += yes * (0.079 * release - 0.43 * gather);
      const gesture = voice * w.speaking;
      arm[1].y += 0.06 * gesture * Math.sin(t * 5.1) + 0.01 * alive * Math.sin(t * 1.1);
      arm[3].y += 0.06 * gesture * Math.sin(t * 5.1 + 1.7) + 0.01 * alive * Math.sin(t * 1.1 + 2);
      arm[1].z += 0.026 * gesture + 0.012 * pulse;
      arm[1].y += 0.03 * pulse;
      sleeves[0].drape(arm[0], arm[1]);
      sleeves[1].drape(arm[2], arm[3]);

      // Its head.
      const yaw = follow(headYaw, frame.look.yaw * 0.75 + 0.22 * w.thinking - 0.16 * w.listening, dt);
      const pitch = follow(headPitch, frame.look.pitch - forward - dip + 0.19 * w.thinking + 0.39 * ask * gather - 0.18 * release * yes, dt);
      const tilt = 0.25 * w.listening - 0.225 * w.thinking + 0.088 * ask;
      head.position.set(HEAD[0] + 0.117 * tilt, HEAD[1], HEAD[2]);
      head.rotation.set(pitch, yaw, -tilt, 'YXZ');

      starMaterial.uniforms.gaze.value.set(0, 0, 1).applyEuler(head.rotation);

      // Where every star is now.
      for (let i = 0; i < stars.length; i++) now[i].copy(stars[i].at);
      // Carry the stars on the fabric, at the midpoint of each curved sleeve.
      for (let i = 0; i < 2; i++) {
        const hand = arm[2 * i + 1];
        now[i ? S.elbowL : S.elbowR].set(i ? -0.157 : 0.157, 1.389, 0)
          .lerp(hand, 0.5).lerp(arm[2 * i], 0.5).z += 0.063;
        now[i ? S.handL : S.handR].copy(hand).z += 0.01;
      }
      for (const eye of eyes) {
        v.copy(stars[eye].at).sub(vHead).applyEuler(head.rotation).add(head.position);
        now[eye].copy(v);
      }
      // The wreath turns when it thinks and rises on approval.
      if (reduced || w.thinking < 0.001) orbit = 0;
      else orbit = (orbit + dt * 1.5 * w.thinking) % (2 * PI);
      const turn = Math.atan2(sin(orbit), cos(orbit)) * smooth(w.thinking);
      for (let n = 0; n < crown.length; n++) {
        const a = (n - 2) * 0.52 + turn;
        const lift = 0.005 * w.approved + 0.009 * w.thinking;
        v.set(0.151 * Math.sin(a), 0.123 + lift + 0.046 * Math.cos(a) * (1 - w.thinking), 0.123 * Math.cos(a) * w.thinking + 0.063)
          .applyEuler(head.rotation)
          .add(head.position);
        now[crown[n]].copy(v);
      }
      const drift = alive * held * 0.012;
      const disperse = smooth((1 - arrive) / Math.max(0.001, 1 - arrive + w.unbound));
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (adrift > 0.001) {
          // Away, they lie low. Arriving, they come down out of the air.
          v.copy(s.low).lerp(s.high, disperse);
          v.x += drift * 3 * Math.sin(t * 0.5 + s.lag * 20);
          v.y += drift * 2 * Math.sin(t * 0.7 + s.lag * 31);
          const k = Math.min(1, adrift * (0.76 + 0.8 * s.lag));
          now[i].lerp(v, k * k * (3 - 2 * k));
        }
        const trail = smooth((1.14 - now[i].y) / 0.87);
        const lag = held * trail * trail * (i <= S.tip ? 1 : 0.7 + 0.65 * s.lag);
        now[i].x -= 0.16 * lag * dragX.value;
        now[i].z -= 0.16 * lag * dragZ.value;
        if (i >= dustStart) {
          const scatter = held * smooth((s.lag - 0.36) / 0.64);
          now[i].x -= 0.155 * dragX.value * scatter;
          now[i].z -= 0.155 * dragZ.value * scatter;
          now[i].y += 0.13 * scatter * (Math.abs(dragX.value) + Math.abs(dragZ.value));
        }
        centres.setXYZ(i, now[i].x, now[i].y, now[i].z);
      }
      centres.needsUpdate = true;
      for (let i = 0; i < links.length; i++) {
        const a = links[i][0], b = links[i][1];
        for (let k = 0; k < 4; k++) {
          from.setXYZ(4 * i + k, now[a].x, now[a].y, now[a].z);
          to.setXYZ(4 * i + k, now[b].x, now[b].y, now[b].z);
        }
      }
      from.needsUpdate = to.needsUpdate = true;

      // Light.
      tint.copy(gold).lerp(amber, 0.8 * w['needs-you']).lerp(mint, w.approved);
      const energy = (0.4 + 0.6 * (1 - w.unbound)) * (1 + 0.3 * voice + 0.3 * beat + 0.3 * pulse) * arrive;
      // The heart is the Dog Star: it swells with the voice. The offered hand carries the question.
      tones.setX(S.heart, 0.153 * (1 + 0.31 * voice + 0.24 * beat - 0.42 * w.thinking) * (0.5 + 0.5 * held));
      tones.setX(S.handR, 0.079 * (1 + 1.71 * w['needs-you'] * (0.7 + 0.3 * pulse) + 0.8 * w.approved));
      tones.setX(S.handL, 0.07 * (1 + 0.8 * w.approved + 0.6 * w.thinking));
      const open = alive * Math.max(Math.exp(-(((t % 5.7) - 2.3) ** 2) / 0.004), Math.exp(-(((t % 5.7) - 4.9) ** 2) / 0.004));
      const lid = (1 - open) * (1 + 0.19 * w.listening + 0.12 * w['needs-you'] - 0.3 * w.thinking) * (1 - 0.8 * w.unbound);
      tones.setX(S.eyeR, 0.065 * lid);
      tones.setX(S.eyeL, 0.065 * lid);
      tones.needsUpdate = true;

      starMaterial.uniforms.time.value = t * alive;
      starMaterial.uniforms.tint.value.copy(tint);
      starMaterial.uniforms.level.value = energy;
      starMaterial.uniforms.cover.value = arrive * (0.88 - 0.43 * dark);
      starMaterial.uniforms.spread.value = 1 + 0.13 * dark;
      lineMaterial.uniforms.time.value = t * alive;
      lineMaterial.uniforms.tint.value.copy(tint);
      lineMaterial.uniforms.level.value = energy * held * held * (0.81 - 0.11 * w.thinking) * smooth((held - 0.51) / 0.32);
      lineMaterial.uniforms.cover.value = (0.63 - 0.3 * dark) * held * held * smooth((held - 0.51) / 0.32);
      night.uniforms.time.value = t * alive;
      night.uniforms.edge.value.copy(tint);
      night.uniforms.level.value = energy * (0.75 + 0.4 * dark);
      night.uniforms.cover.value = (0.97 - 0.21 * dark) * held * held;
      const solid = held > 0.02;
      web.visible = held > 0.51;
      robe.visible = head.visible = solid;
      sleeves[0].mesh.visible = sleeves[1].mesh.visible = solid;
      pool.material.color.copy(tint);
      pool.material.opacity = (0.05 + 0.3 * dark) * energy;
    },
  };
}
