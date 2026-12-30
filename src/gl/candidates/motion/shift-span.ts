import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, Color,
  CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Quaternion, SphereGeometry, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';

/** Span: a broad, mature architect whose left forearm is a brass drawbridge. */

const SKIN = 0x9a6043, RUST = 0x8c4129, RUST_DARK = 0x68301f, CREAM = 0xd9cbb0, CHALK = 0xd5c9b1,
  LEATHER = 0x4a2d1f, SOLE = 0x231b16, BRASS = 0xbd9555, JOINT = 0x66502f, WALNUT = 0x6a4128;

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
const hash = (x: number, y: number, z: number) => {
  const s = sin(x * 912.3 + y * 471.7 + z * 1319.1) * 43758.5453;
  return s - Math.floor(s);
};

/** Bake a colour into the vertices, with a little woven or weathered variation. */
function paint(g: BufferGeometry, color: number | ((p: Vector3) => Color), grain = 0) {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  const pos = out.getAttribute('position');
  const data = new Float32Array(pos.count * 3);
  const p = v3(0, 0, 0), flat = new Color(typeof color === 'number' ? color : 0);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const c = typeof color === 'number' ? flat : color(p);
    const k = 1 + grain * (hash(p.x, p.y, p.z) - 0.5);
    data.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  out.setAttribute('color', new BufferAttribute(data, 3));
  return out;
}

const tube = (width: number, points: Vector3[], sides = 6) =>
  new TubeGeometry(new CatmullRomCurve3(points), Math.max(2, points.length * 4), width, sides);

function rod(a: Vector3, b: Vector3, radius: number, sides = 8) {
  const d = b.clone().sub(a);
  const g = new CylinderGeometry(radius, radius, d.length(), sides);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

function ball(x: number, y: number, z: number, rx: number, ry = rx, rz = rx, w = 16, h = 12) {
  const g = new SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

export function create(): Candidate {
  const root = new Group();
  const shared = { dusk: { value: 0 }, top: { value: 3 }, toRig: { value: new Matrix4() } };

  /** Standard surface, plus a warm night rim and the arrival's rising edge of light. */
  function surface(roughness: number, metalness: number) {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness, metalness, side: DoubleSide });
    m.customProgramCacheKey = () => 'span-surface';
    m.onBeforeCompile = shader => {
      shader.uniforms.uDusk = shared.dusk;
      shader.uniforms.uTop = shared.top;
      shader.uniforms.uToRig = shared.toRig;
      shader.vertexShader = 'uniform mat4 uToRig;\nvarying float rigY;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n rigY = (uToRig * modelMatrix * vec4(transformed, 1.0)).y;');
      shader.fragmentShader = 'uniform float uDusk, uTop;\nvarying float rigY;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `if (rigY > uTop) discard;
         float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.6);
         vec3 bounce = mix(vec3(0.25, 0.32, 0.62), vec3(0.95, 0.58, 0.24), clamp(0.5 - normal.x * 0.7, 0.0, 1.0));
         outgoingLight += uDusk * (bounce * rim * 0.42 + diffuseColor.rgb * 0.13) + diffuseColor.rgb * 0.035;
         outgoingLight += vec3(1.0, 0.66, 0.3) * exp(-abs(uTop - rigY) * 55.0) * 1.4;
         #include <opaque_fragment>`);
    };
    return m;
  }
  const cloth = surface(0.93, 0), skin = surface(0.56, 0), metal = surface(0.34, 0.68), hide = surface(0.6, 0.05);
  const project = () => { shared.toRig.value.copy(root.matrixWorld).invert(); };

  function solid(parent: Group, material: MeshStandardMaterial, parts: BufferGeometry[]) {
    const mesh = new Mesh(mergeGeometries(parts)!, material);
    mesh.onBeforeRender = project;
    mesh.frustumCulled = false;
    parent.add(mesh);
    for (const g of parts) g.dispose();
    return mesh;
  }
  const group = (parent: Group, x = 0, y = 0, z = 0) => {
    const g = new Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  const figure = group(root);
  const lean = group(figure, 0, 0.93, 0);
  const body = group(lean, 0, -0.93, 0);

  // ── Torso ────────────────────────────────────────────────────────────────
  // height, half width, half depth, centre z
  const trunk: Section[] = [
    [0.84, 0.243, 0.162, 0], [0.93, 0.232, 0.164, 0.006], [1.03, 0.211, 0.16, 0.016], [1.13, 0.212, 0.154, 0.014],
    [1.24, 0.214, 0.138, 0.006], [1.33, 0.232, 0.132, -0.003], [1.39, 0.235, 0.116, -0.012],
    [1.43, 0.2, 0.098, -0.018], [1.465, 0.12, 0.082, -0.018], [1.49, 0.073, 0.07, -0.014],
  ];
  function at(y: number, n: number) {
    let i = 0;
    while (i < trunk.length - 2 && y > trunk[i + 1][0]) i++;
    const a = trunk[i], b = trunk[i + 1];
    return MathUtils.lerp(a[n]!, b[n]!, limit((y - a[0]) / (b[0] - a[0])));
  }
  /** A point on the jacket. Angle 0 is centre front; `off` lifts it from the cloth. */
  function on(a: number, y: number, off = 0) {
    const s = sin(a), c = cos(a);
    const fold = 0.0042 * sin(y * 118 + 3 * sin(a * 2)) * bell((y - 1.05) / 0.09)
      + 0.003 * sin(a * 17 + y * 9) * bell((y - 0.87) / 0.11);
    return v3(
      Math.sign(s) * Math.abs(s) ** 0.82 * (at(y, 1) + off + fold),
      y,
      at(y, 3) + Math.sign(c) * Math.abs(c) ** 0.82 * (at(y, 2) + off + fold),
    );
  }
  function sheet(cols: number, rows: number, f: (u: number, v: number) => Vector3) {
    const pos: number[] = [], index: number[] = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      pos.push(...f(i / cols, j / rows).toArray());
      if (i === cols || j === rows) continue;
      const k = j * (cols + 1) + i;
      index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }
  const opening = (y: number) => 0.34 + 0.34 * limit((y - 1.27) / 0.2) + 0.1 * limit((1.0 - y) / 0.16);
  const jacket = (u: number, v: number) => {
    const y = 0.842 + v * 0.645, gap = opening(y);
    return on(gap + (2 * pi - 2 * gap) * u, y + 0.004 * cos(u * pi * 4) * (1 - limit(v * 9)));
  };
  const coatParts = [paint(sheet(88, 46, jacket), RUST, 0.13)];
  // Stitched front edges, hem and shoulder seams.
  for (const side of [-1, 1]) {
    const edge = Array.from({ length: 17 }, (_, i) => {
      const y = 0.845 + i * 0.038;
      return on(side * opening(y), y, 0.003);
    });
    coatParts.push(paint(tube(0.0052, edge), RUST_DARK));
    const stitch = edge.map(p => {
      const a = Math.atan2(p.x, p.z - at(p.y, 3));
      return on(a + side * 0.09, p.y, 0.002);
    });
    coatParts.push(paint(tube(0.0014, stitch, 4), 0xa95c3c));
    coatParts.push(paint(tube(0.0028, [on(side * 1.35, 1.452, 0.002), on(side * 1.55, 1.418, 0.003), on(side * 1.65, 1.37, 0.003)]), RUST_DARK));
    // Patch pockets with turned edges, chest and hip.
    for (const [y0, y1, a0, a1] of [[1.225, 1.325, 0.52, 1.04], [0.895, 1.02, 0.55, 1.18]]) {
      const patch = (u: number, v: number) => on(side * MathUtils.lerp(a0, a1, u), MathUtils.lerp(y0, y1, v) - 0.01 * bell((u - 0.5) * 4) * (1 - v), 0.008);
      coatParts.push(paint(sheet(10, 6, patch), 0x84391f, 0.12));
      for (const v of [1, 0.84]) coatParts.push(paint(tube(v === 1 ? 0.0038 : 0.0016, [0, 0.25, 0.5, 0.75, 1].map(u => patch(u, v))), RUST_DARK));
      coatParts.push(paint(tube(0.0022, [patch(0, 1), patch(0, 0.5), patch(0, 0), patch(0.5, 0), patch(1, 0), patch(1, 0.5), patch(1, 1)]), RUST_DARK));
    }
    // Soft pointed collar, standing at the nape and folding over the chest.
    coatParts.push(paint(sheet(18, 5, (u, v) => {
      const a = side * MathUtils.lerp(pi, opening(1.43) - 0.04, u);
      const point = bell((u - 0.88) / 0.17);
      const inner = on(a, MathUtils.lerp(1.492, 1.425, u ** 1.7), 0.006);
      const outer = on(side * Math.abs(a) * (1 + 0.2 * point), MathUtils.lerp(1.462, 1.36, u ** 1.5) - 0.022 * point, 0.022);
      const p = inner.lerp(outer, v);
      p.y += 0.012 * sin(v * pi);
      return p;
    }), 0x97482e, 0.1));
  }
  solid(body, cloth, coatParts);
  const shirt = paint(sheet(40, 30, (u, v) => {
    const y = 0.87 + v * 0.595;
    const a = -1.2 + 2.4 * u;
    return on(a, y - 0.035 * bell(a / 0.4) * limit((v - 0.9) * 10), -0.009 + 0.0015 * cos(a * 46));
  }), CREAM, 0.07);
  solid(body, cloth, [
    shirt,
    paint(tube(0.0045, [-0.62, -0.32, 0, 0.32, 0.62].map(a => on(a, 1.462 - 0.037 * bell(a / 0.4), -0.004))), 0xc4b498),
    paint(cut([[0.8, 0.195, 0.126, 0.006], [0.84, 0.21, 0.135, 0.008], [0.93, 0.204, 0.137, 0.012], [0.985, 0.196, 0.135, 0.018]], undefined, 48), CHALK, 0.06),
    paint(tube(0.006, Array.from({ length: 13 }, (_, i) => on((i / 12 - 0.5) * 2.2, 0.962, -0.004))), 0xbfae90),
  ]);
  const trims: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const y = 0.96 + i * 0.115, p = on(-opening(y) - 0.075, y, 0.007);
    trims.push(paint(ball(p.x, p.y, p.z, 0.011, 0.011, 0.006), 0x2e1c14));
  }
  const clip = on(0.86, 1.3, 0.016);
  trims.push(paint(rod(clip, clip.clone().add(v3(0.003, 0.07, 0.004)), 0.0055, 6), 0xd39b3f));
  trims.push(paint(rod(clip.clone().add(v3(0.003, 0.07, 0.004)), clip.clone().add(v3(0.0036, 0.084, 0.0047)), 0.0058, 6), 0x3a3230));
  solid(body, hide, trims);

  // ── Head ─────────────────────────────────────────────────────────────────
  const neck = paint(cut([[1.43, 0.079, 0.07, -0.014], [1.48, 0.064, 0.06, -0.009], [1.53, 0.058, 0.056, -0.002], [1.575, 0.055, 0.052, 0.004]], undefined, 32), SKIN, 0.04);
  solid(body, skin, [neck]);
  const head = group(body, 0, 1.52, 0);
  head.rotation.order = 'YXZ';
  head.scale.set(1.08, 1.05, 1.05);

  const CY = 0.102;
  /** Front-of-face relief in head space, x and y in metres. */
  function relief(x: number, y: number) {
    const x1 = Math.abs(x);
    let z = 0;
    z += 0.0085 * bell((x1 - 0.031) / 0.029) * bell((y - 0.131) / 0.011); // brow
    z -= 0.014 * bell((x1 - 0.032) / 0.017) * bell((y - 0.112) / 0.012); // orbit
    z += 0.033 * bell(x / (0.0095 + 0.11 * limit(0.115 - y))) * bell((y - 0.088) / (y > 0.088 ? 0.033 : 0.011)); // broad nose
    z += 0.016 * bell((x1 - 0.0165) / 0.01) * bell((y - 0.08) / 0.009); // alae
    z += 0.009 * bell((x1 - 0.044) / 0.02) * bell((y - 0.084) / 0.017); // smiling cheeks
    z -= 0.0035 * bell((x1 - 0.027 - (0.08 - y) * 0.4) / 0.0045) * bell((y - 0.068) / 0.018);
    const mouth = 0.052 + 3.2 * x * x + 0.04 * x;
    z += 0.006 * bell(x / 0.027) * bell((y - mouth - 0.0055) / 0.005);
    z += 0.0065 * bell(x / 0.024) * bell((y - mouth + 0.008) / 0.0065);
    z -= 0.007 * bell(x / 0.031) * bell((y - mouth) / 0.0026);
    z += 0.009 * bell(x / 0.028) * bell((y - 0.022) / 0.015); // chin
    return z;
  }
  function skull(theta: number, phi: number) {
    const s = sin(phi), c = cos(phi); // phi 0 at the crown
    const y = CY + (c > 0 ? 0.113 : 0.122) * c;
    const jaw = limit((0.085 - y) / 0.09);
    const rx = 0.095 * (1 - 0.07 * jaw * jaw), rz = 0.106;
    const st = sin(theta), ct = cos(theta);
    const p = v3(rx * Math.sign(st) * Math.abs(st) ** 0.9 * s ** 0.82, y, rz * ct * s ** 0.82);
    if (ct < 0) p.z *= 1.02 - 0.34 * jaw;
    else p.z += 0.01 * jaw * ct;
    const front = limit(ct * 1.8 - 0.3);
    p.z += relief(p.x, y) * front;
    return p;
  }
  const beardAmount = (p: Vector3) => {
    if (p.z < -0.012) return 0;
    const x = Math.abs(p.x);
    const line = 0.042 + 0.055 * limit((x - 0.038) / 0.045);
    const lower = limit((line - p.y) / 0.01);
    const mouth = 0.052 + 3.2 * p.x * p.x + 0.04 * p.x;
    const lips = bell(p.x / 0.029) * bell((p.y - mouth) / 0.009);
    const tache = bell(p.x / 0.031) * bell((p.y - mouth - 0.013) / 0.0055);
    return limit(Math.max(lower * (1 - 1.3 * lips), tache * 1.3));
  };
  const tmp = new Color(), skinTone = new Color(SKIN), lipTone = new Color(0x874437), pepper = new Color(0x3b302b),
    salt = new Color(0x8e847d), rosy = new Color(0xa65c43), shade = new Color(0x3c2118);
  const complexion = (p: Vector3) => {
    const mouth = 0.052 + 3.2 * p.x * p.x + 0.04 * p.x, front = limit((p.z - 0.04) * 40);
    tmp.copy(skinTone).lerp(rosy, 0.45 * bell((Math.abs(p.x) - 0.04) / 0.022) * bell((p.y - 0.082) / 0.018) * front);
    tmp.lerp(lipTone, bell(p.x / 0.025) * bell((p.y - mouth + 0.002) / 0.008) * front);
    const beard = beardAmount(p);
    const flecks = hash(Math.round(p.x * 420), Math.round(p.y * 300), Math.round(p.z * 420));
    const silver = bell(p.x / 0.025) * bell((p.y - 0.02) / 0.02);
    if (beard > 0) tmp.lerp(flecks + 0.3 * silver > 0.8 ? salt : pepper, beard * 0.86);
    tmp.lerp(shade, 0.85 * bell(p.x / 0.027) * bell((p.y - mouth) / 0.0024) * front);
    // Fine creases across the forehead and at the corners of the eyes.
    const crease = bell(p.x / 0.045) * (bell((p.y - 0.166 - 2 * p.x * p.x) / 0.0014) + bell((p.y - 0.181 - 1.5 * p.x * p.x) / 0.0012));
    const crow = bell((Math.abs(p.x) - 0.058) / 0.008) * bell((p.y - 0.11 - 0.3 * (Math.abs(p.x) - 0.055)) / 0.0017);
    tmp.lerp(shade, (0.2 * crease + 0.35 * crow) * front);
    return tmp;
  };
  const headSheet = sheet(144, 120, (u, v) => skull((u - 0.5) * 2 * pi, v * pi));
  const faceParts = [paint(headSheet, complexion, 0.025)];
  for (const side of [-1, 1]) {
    faceParts.push(paint(ball(side * 0.09, 0.103, -0.008, 0.01, 0.029, 0.019), SKIN));
    faceParts.push(paint(tube(0.0048, [v3(side * 0.095, 0.082, 0.001), v3(side * 0.099, 0.107, 0.009), v3(side * 0.1, 0.132, -0.006), v3(side * 0.099, 0.118, -0.024), v3(side * 0.093, 0.085, -0.012)]), 0xa4664a));
    faceParts.push(paint(ball(side * 0.012, 0.078, 0.133, 0.0046, 0.0024, 0.004), 0x3b1d14));
  }
  solid(head, skin, faceParts);
  const features: BufferGeometry[] = [];
  const front = (x: number, y: number, off: number) => {
    const phi = Math.acos(MathUtils.clamp((y - CY) / 0.122, -1, 1));
    let lo = 0, hi = 1.3;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (skull(mid, phi).x < Math.abs(x)) lo = mid; else hi = mid;
    }
    const p = skull(Math.sign(x) * lo, phi);
    p.z += off;
    return p;
  };
  for (const side of [-1, 1]) {
    const ex = side * 0.032;
    const socket = front(ex, 0.112, 0).z;
    features.push(paint(ball(ex, 0.1115, socket - 0.0032, 0.0135, 0.0068, 0.006), 0xcdbcae));
    features.push(paint(ball(ex - side * 0.001, 0.111, socket + 0.0018, 0.0058, 0.0058, 0.0018), 0x2c1509));
    features.push(paint(ball(ex - side * 0.0028, 0.1132, socket + 0.0038, 0.0013), 0xfff4e4));
    const lid = (lift: number, z: number) => [-1, -0.5, 0, 0.5, 1].map(k => v3(ex + k * 0.0145, 0.1115 + lift * (1 - k * k * 0.85), socket + z - 0.0035 * k * k));
    features.push(paint(tube(0.0034, lid(0.0074, 0.0026)), 0x874f37));
    features.push(paint(tube(0.0012, lid(0.0052, 0.0046)), 0x301a12, 0.1));
    features.push(paint(tube(0.002, lid(-0.0064, 0.0015)), 0x9a5f44));
    features.push(paint(tube(0.0034, [0.014, 0.027, 0.042, 0.055].map((x, i) => front(side * x, [0.129, 0.136, 0.1365, 0.129][i], 0.001))), 0x483a33, 0.7));
  }
  solid(head, hide, features);
  // Short pepper-and-salt whiskers give the beard a soft outline in profile.
  const whiskers: BufferGeometry[] = [];
  const rows = headSheet.getAttribute('position'), normals = headSheet.getAttribute('normal');
  const p = v3(0, 0, 0), n = v3(0, 0, 0);
  for (let i = 0; i < rows.count && whiskers.length < 700; i += 5) {
    p.fromBufferAttribute(rows, i);
    if (beardAmount(p) < 0.85) continue;
    n.fromBufferAttribute(normals, i);
    if (n.dot(p.clone().sub(v3(0, CY, 0))) < 0) n.negate();
    const end = p.clone().addScaledVector(n, 0.003).add(v3((hash(i, 1, 2) - 0.5) * 0.004, -0.003, 0));
    const d = end.clone().sub(p);
    const g = new CylinderGeometry(0.00012, 0.00085, d.length(), 3, 1, true);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize()));
    g.translate((p.x + end.x) / 2, (p.y + end.y) / 2, (p.z + end.z) / 2);
    whiskers.push(paint(g, hash(i, 4, 5) > 0.78 ? 0x99908a : 0x40342e));
  }
  solid(head, hide, whiskers);

  // ── Legs ─────────────────────────────────────────────────────────────────
  function leg(side: number) {
    const trouser = cut([[0.105, 0.072, 0.081], [0.17, 0.077, 0.087], [0.3, 0.086, 0.094], [0.46, 0.091, 0.097],
      [0.52, 0.094, 0.101], [0.66, 0.108, 0.117], [0.79, 0.118, 0.128], [0.88, 0.108, 0.125], [0.93, 0.075, 0.095]], (q, a, t) => {
      const press = bell(sin(a / 2) / 0.09) + 0.8 * bell((Math.atan2(sin(a), cos(a)) - side * 0.62) / 0.11) * limit((t - 0.5) * 3);
      q.z += 0.02 * press * limit(1.2 - Math.abs(t - 0.65));
      const break_ = bell((q.y - 0.17) / 0.07) + 0.6 * bell((q.y - 0.5) / 0.07);
      q.x += 0.006 * break_ * sin(q.y * 150 + a * 2) * sin(a);
      q.z += 0.007 * break_ * sin(q.y * 135 - a * 3);
    }, 40, 6);
    const geometry = paint(trouser, CHALK, 0.07);
    const mesh = new Mesh(geometry, cloth);
    mesh.onBeforeRender = project;
    mesh.frustumCulled = false;
    figure.add(mesh);
    const position = geometry.getAttribute('position') as BufferAttribute;
    position.setUsage(DynamicDrawUsage);
    const rest = position.array.slice();

    const foot = group(figure);
    const toe = (rowsIn: Section[], color: number, sides = 32) => paint(cut(rowsIn, (q, a) => { q.x *= 1 + 0.14 * cos(a); }, sides), color, 0.1);
    const laces: BufferGeometry[] = [
      toe([[0, 0.05, 0.118, 0.046], [0.006, 0.062, 0.133, 0.046], [0.024, 0.062, 0.133, 0.046], [0.027, 0.055, 0.125, 0.045]], SOLE),
      toe([[0.025, 0.057, 0.127, 0.045], [0.05, 0.058, 0.124, 0.042], [0.072, 0.054, 0.101, 0.022], [0.092, 0.05, 0.074, -0.003], [0.13, 0.049, 0.062, -0.01], [0.142, 0.052, 0.064, -0.01]], LEATHER),
      paint(tube(0.0028, [-1.5, -0.8, 0, 0.8, 1.5].map(a => v3(sin(a) * 0.058, 0.047, 0.062 + cos(a) * 0.098))), 0x2f1c13),
    ];
    for (let i = 0; i < 3; i++) {
      const z = 0.098 - i * 0.022, y = 0.074 + i * 0.012;
      for (const d of [-1, 1]) laces.push(paint(tube(0.0028, [v3(-0.024 * d, y - 0.006, z), v3(0, y + 0.006, z - 0.008), v3(0.024 * d, y, z - 0.018)]), 0x21140e));
    }
    solid(foot, hide, laces);
    solid(foot, cloth, [
      paint(cut([[0.115, 0.082, 0.092], [0.12, 0.089, 0.1], [0.17, 0.09, 0.101], [0.176, 0.079, 0.089]], (q, a) => { q.y += 0.004 * sin(a * 2 + side); }, 40), 0xc9bb9f, 0.07),
      paint(tube(0.0018, Array.from({ length: 17 }, (_, i) => v3(sin(i / 8 * pi) * 0.091, 0.128 + 0.004 * sin(i / 4 * pi + side), cos(i / 8 * pi) * 0.102)), 4), 0xa8987c),
    ]);

    /** `ahead` is the ankle's z, `lift` its height, `splay` its x. */
    return (ahead: number, lift: number, splay: number, bend: number) => {
      const data = position.array;
      for (let i = 0; i < position.count; i++) {
        const y = rest[i * 3 + 1];
        const up = limit((y - 0.12) / 0.73), knee = sin(pi * up);
        data[i * 3] = rest[i * 3] + side * MathUtils.lerp(splay, 0.102, up);
        data[i * 3 + 1] = y + lift * (1 - up);
        data[i * 3 + 2] = rest[i * 3 + 2] + ahead * (1 - up) + bend * knee;
      }
      position.needsUpdate = true;
      foot.position.set(side * splay, lift, ahead);
      foot.rotation.set(lift * 2.6, side * 0.19, 0);
    };
  }
  const rightLeg = leg(-1), leftLeg = leg(1);

  // ── Arms ─────────────────────────────────────────────────────────────────
  const limb = (rowsIn: Section[], color: number, material: MeshStandardMaterial, wrinkle = 0, bands: [number, number][] = []) => {
    const holder = group(body);
    const parts = [paint(cut(rowsIn, (q, a) => {
      const k = 1 + wrinkle * sin(q.y * 58 + 3 * sin(a)) * (bell((q.y - 0.86) / 0.2) + 0.4 * bell((q.y - 0.12) / 0.15));
      q.x *= k; q.z *= k;
    }, 32, 6), color, material === cloth ? 0.12 : 0.04)];
    for (const [y, r] of bands) {
      parts.push(paint(tube(0.0075, Array.from({ length: 19 }, (_, i) => {
        const a = i / 9 * pi;
        return v3(sin(a) * r, y + 0.018 * sin(a + y * 20), cos(a) * r);
      })), color, 0.1));
    }
    solid(holder, material, parts);
    return holder;
  };
  const upperRows: Section[] = [[-0.06, 0.004, 0.004], [-0.025, 0.046, 0.052], [0.07, 0.071, 0.075], [0.3, 0.072, 0.073], [0.62, 0.064, 0.065], [0.88, 0.066, 0.064], [1.02, 0.061, 0.06], [1.08, 0.004, 0.004]];
  const rightUpper = limb(upperRows, RUST, cloth, 0.075), leftUpper = limb(upperRows, RUST, cloth, 0.075, [[0.86, 0.067], [0.99, 0.063]]);
  const rightSleeve = limb([[-0.06, 0.05, 0.05], [0.05, 0.063, 0.062], [0.24, 0.064, 0.062], [0.36, 0.056, 0.055], [0.38, 0.046, 0.046]], RUST, cloth, 0.05, [[0.23, 0.063], [0.33, 0.058]]);
  const rightFore = limb([[0.2, 0.045, 0.045], [0.42, 0.05, 0.048], [0.68, 0.041, 0.037], [0.9, 0.031, 0.025], [1.03, 0.03, 0.022]], SKIN, skin);

  const axisY = v3(0, 1, 0), delta = v3(0, 0, 0), pole = v3(0, 0, 0);
  function between(holder: Group, a: Vector3, b: Vector3) {
    delta.subVectors(b, a);
    holder.position.copy(a);
    holder.scale.y = delta.length();
    holder.quaternion.setFromUnitVectors(axisY, delta.normalize());
  }

  // The right hand: local +Z along the fingers, +Y out of the palm, thumb on -X.
  const hand = group(body);
  const digit = (parent: Group, points: Vector3[], r: number) => {
    const curve = new CatmullRomCurve3(points);
    const g = new TubeGeometry(curve, 14, r, 12);
    const q = g.getAttribute('position');
    const c = v3(0, 0, 0), w = v3(0, 0, 0);
    for (let i = 0; i <= 14; i++) {
      curve.getPointAt(i / 14, c);
      const k = 1.08 - 0.28 * (i / 14) + 0.07 * (bell((i - 5) / 1.2) + bell((i - 10) / 1.2));
      for (let j = 0; j <= 12; j++) {
        const at_ = i * 13 + j;
        w.fromBufferAttribute(q, at_).sub(c).multiplyScalar(k).add(c);
        q.setXYZ(at_, w.x, w.y, w.z);
      }
    }
    g.computeVertexNormals();
    const tip = points[points.length - 1];
    solid(parent, skin, [paint(g, 0xa3664a, 0.04), paint(ball(tip.x, tip.y, tip.z, r * 0.8), 0xa96b4f)]);
  };
  solid(hand, skin, [
    paint(cut([[-0.012, 0.031, 0.022], [0.025, 0.043, 0.021], [0.06, 0.047, 0.017], [0.086, 0.043, 0.012], [0.096, 0.02, 0.006]], undefined, 28)
      .rotateX(pi / 2), SKIN, 0.04),
    paint(ball(-0.023, 0.006, 0.033, 0.022, 0.019, 0.035), 0xa4664a),
    paint(ball(0.025, 0.005, 0.037, 0.018, 0.015, 0.033), 0xa4664a),
    paint(tube(0.0008, [v3(-0.029, 0.019, 0.07), v3(0, 0.019, 0.063), v3(0.033, 0.016, 0.069)], 4), 0x764330),
  ]);
  for (let i = 1; i < 4; i++) {
    const x = -0.032 + i * 0.022, len = [0.072, 0.077, 0.071, 0.056][i];
    digit(hand, [v3(x, 0, 0.082), v3(x * 1.08, -0.001, 0.082 + len * 0.45), v3(x * 1.13, 0.008, 0.082 + len * 0.77), v3(x * 1.15, 0.022, 0.082 + len)], 0.0115);
  }
  const index = group(hand, -0.031, 0, 0.082);
  digit(index, [v3(0, 0, 0), v3(-0.003, -0.001, 0.033), v3(-0.004, 0.005, 0.057), v3(-0.004, 0.013, 0.074)], 0.0118);
  digit(hand, [v3(-0.03, 0, 0.018), v3(-0.058, 0.007, 0.045), v3(-0.068, 0.021, 0.07), v3(-0.067, 0.036, 0.09)], 0.0138);

  // ── The bridge ───────────────────────────────────────────────────────────
  const HINGE = 0.34, TOP = 0.088, LENGTH = 0.66, W = 0.048;
  const chord = (x: number) => x <= HINGE ? MathUtils.lerp(0.082, 0.078, x / HINGE) : MathUtils.lerp(0.078, 0.008, (x - HINGE) / (LENGTH - HINGE));
  const bridge = group(body);
  bridge.rotation.order = 'YZX';
  const near = group(bridge);
  const hinge = group(bridge, HINGE, TOP, 0);
  const far = group(hinge, -HINGE, -TOP, 0);
  function span(parent: Group, from: number, to: number, bays: number) {
    const brass: BufferGeometry[] = [], wood: BufferGeometry[] = [], dark: BufferGeometry[] = [];
    for (const z of [-W, W]) {
      brass.push(paint(rod(v3(from, chord(from + 0.001), z), v3(to, chord(to), z), 0.0062), BRASS, 0.08));
      brass.push(paint(rod(v3(from, 0, z), v3(to, 0, z), 0.0068), BRASS, 0.08));
      for (let i = 0; i < bays; i++) {
        const a = MathUtils.lerp(from, to, i / bays), b = MathUtils.lerp(from, to, (i + 1) / bays), m = (a + b) / 2;
        const apex = v3(m, chord(m), z);
        brass.push(paint(rod(v3(a, 0, z), apex, 0.0033, 6), BRASS), paint(rod(apex, v3(b, 0, z), 0.0033, 6), BRASS));
        for (const q of [v3(a, 0, z), apex]) dark.push(paint(rod(q.clone().setZ(z - 0.0085), q.clone().setZ(z + 0.0085), 0.0052, 10), JOINT));
      }
      // A fine luminous fillet along the rail.
      brass.push(paint(rod(v3(from, 0.0075, z * 1.1), v3(to, 0.0075, z * 1.1), 0.0012, 4), 0xffe0a4));
    }
    for (let i = 0; i <= bays; i++) {
      const x = MathUtils.lerp(from, to, i / bays);
      brass.push(paint(rod(v3(x, -0.007, -W), v3(x, -0.007, W), 0.0034, 6), BRASS));
      if (i < bays) brass.push(paint(rod(v3(x, -0.009, -W), v3(x + (to - from) / bays, -0.009, W), 0.0018, 4), BRASS));
    }
    const slats = Math.round((to - from) / 0.021);
    for (let i = 0; i < slats; i++) {
      const g = new BoxGeometry((to - from) / slats - 0.0028, 0.008, W * 2 - 0.006);
      g.translate(from + (i + 0.5) * (to - from) / slats, 0, 0);
      wood.push(paint(g, i % 3 === 0 ? 0x7b4d30 : WALNUT, 0.16));
    }
    solid(parent, metal, [...brass, ...dark]);
    solid(parent, hide, wood);
  }
  span(near, 0.035, HINGE, 4);
  span(far, HINGE + 0.008, LENGTH, 5);
  // Twin towers, the elbow housing with its collar and screws, and the lifting linkage.
  const housing: BufferGeometry[] = [];
  const disc = (x: number, y: number, z: number, r: number, depth: number, color: number) =>
    paint(new CylinderGeometry(r, r, depth, 32).rotateX(pi / 2).translate(x, y, z), color, 0.06);
  housing.push(disc(0, 0.025, 0, 0.066, 0.108, BRASS), disc(0, 0.025, 0, 0.072, 0.052, JOINT));
  for (const s of [-1, 1]) {
    housing.push(disc(0, 0.025, s * 0.059, 0.047, 0.012, 0xcba463), disc(0, 0.025, s * 0.069, 0.022, 0.012, JOINT), disc(0, 0.025, s * 0.077, 0.012, 0.009, BRASS));
    for (let i = 0; i < 6; i++) {
      const a = i * pi / 3 + 0.3;
      housing.push(paint(ball(cos(a) * 0.035, 0.025 + sin(a) * 0.035, s * 0.066, 0.0048, 0.0048, 0.003, 8, 6), 0x4a3a22));
    }
    housing.push(paint(rod(v3(HINGE, -0.012, s * 0.062), v3(HINGE, 0.126, s * 0.062), 0.0085), BRASS));
    for (const y of [0, TOP, 0.12]) housing.push(disc(HINGE, y, s * 0.066, 0.014, 0.016, y === TOP ? JOINT : BRASS));
  }
  housing.push(
    paint(rod(v3(0.012, 0.086, 0), v3(0.04, 0.128, 0), 0.009), JOINT),
    paint(rod(v3(0.04, 0.128, 0), v3(HINGE, 0.122, 0), 0.0048), BRASS),
    paint(rod(v3(0.14, 0.1263, 0), v3(0.215, 0.1247, 0), 0.0105), JOINT),
    paint(rod(v3(HINGE, 0.122, -W * 1.3), v3(HINGE, 0.122, W * 1.3), 0.006), BRASS),
    paint(tube(0.0022, [v3(0.01, 0.07, 0.05), v3(0.13, 0.115, 0.03), v3(HINGE, 0.122, 0.045)]), 0xffd58c),
  );
  solid(bridge, metal, housing);
  const leaf = new BoxGeometry(0.035, 0.0055, W * 1.65).translate(LENGTH + 0.016, -0.001, 0);
  solid(far, metal, [paint(leaf, BRASS), paint(rod(v3(LENGTH, 0, -W), v3(LENGTH, 0, W), 0.0064), JOINT)]);
  // The collar where the rust sleeve ends and the limb becomes architecture.
  const collar = group(body);
  solid(collar, metal, [
    paint(cut([[-0.028, 0.055, 0.055], [-0.022, 0.064, 0.064], [0.022, 0.064, 0.064], [0.028, 0.052, 0.052]], undefined, 32), JOINT),
    paint(cut([[0.02, 0.066, 0.066], [0.03, 0.066, 0.066]], undefined, 32, 1), BRASS),
  ]);

  // ── Lights ───────────────────────────────────────────────────────────────
  const pool = new CircleGeometry(0.034, 24).rotateX(-pi / 2);
  function pearl() {
    const core = new Mesh(new SphereGeometry(0.0185, 20, 14), new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false }));
    const halo = glow(TONE.light, 0.14, 0.9);
    const spill = new Mesh(pool, new MeshBasicMaterial({ color: TONE.light, transparent: true, opacity: 0.3, blending: AdditiveBlending, depthWrite: false }));
    spill.position.y = -0.014;
    core.add(halo, spill);
    bridge.add(core);
    return { core, halo, spill };
  }
  const pearls = [pearl(), pearl()];

  // Travertine treads that rise only for the walk away.
  const stairs = group(root);
  const treads: BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const h = 0.035 * (i + 1);
    treads.push(paint(new BoxGeometry(0.54 - i * 0.04, h, 0.11).translate(0, h / 2, -0.09 - i * 0.11), TONE.travertine, 0.09));
    treads.push(paint(rod(v3(-0.27 + i * 0.02, h, -0.035 - i * 0.11), v3(0.27 - i * 0.02, h, -0.035 - i * 0.11), 0.004, 6), 0xf1d9b2));
  }
  solid(stairs, hide, treads);

  // ── Performance ──────────────────────────────────────────────────────────
  interface Pose {
    fold: number; yaw: number; lift: number; ex: number; ey: number; ez: number;
    hx: number; hy: number; hz: number; fx: number; fy: number; fz: number; turnOver: number;
    pitch: number; face: number; twist: number; bow: number;
  }
  // Right hand (h) and finger direction (f) are only used where the palm is not under the deck.
  const base: Pose = { fold: 0, yaw: -2.83, lift: -0.07, ex: 0.325, ey: 1.1, ez: 0.14, hx: -0.27, hy: 1.02, hz: 0.3, fx: 0.55, fy: 0, fz: 0.83, turnOver: 0, pitch: 0.3, face: -0.2, twist: 0, bow: 0.1 };
  const poses: Record<Mood, Pose> = {
    idle: { ...base, fold: 0.97, yaw: -2.82, lift: 0.04, ex: 0.3, hx: -0.02, hy: 1.035, hz: 0.245, fx: 0.93, fy: 0.08, fz: 0.36, pitch: 0.27, face: 0.02 },
    listening: { ...base, fold: 0.22, lift: 0.3, pitch: 0.02, face: 0, twist: 0.06, bow: 0.06 },
    thinking: { ...base, lift: 0.02, pitch: 0.37, face: -0.03, bow: 0.15 },
    speaking: { ...base, lift: 0.06, fx: 0.55, fy: -0.5, fz: 0.45, turnOver: 1, pitch: 0.08, face: 0, bow: 0.07 },
    'needs-you': { ...base, yaw: -2.5, lift: 0.43, ex: 0.355, ey: 1.11, ez: 0.165, hx: -0.34, hy: 0.99, hz: 0.2, fx: -0.2, fy: -0.1, fz: 1, pitch: -0.02, face: 0.05, bow: 0.04 },
    approved: { ...base, lift: -0.09, pitch: 0.25, face: -0.14, bow: 0.12 },
    unbound: { ...base, fold: 1, yaw: -1.45, lift: -1.34, ex: 0.3, ey: 1.11, ez: -0.05, hx: -0.3, hy: 0.86, hz: 0.04, fx: 0.05, fy: -1, fz: 0.14, pitch: 0.1, face: 0, bow: 0.07 },
  };
  const keys = Object.keys(base) as (keyof Pose)[];
  const now: Pose = { ...base };

  const shoulderR = v3(-0.214, 1.372, -0.014), shoulderL = v3(0.214, 1.372, -0.014);
  const elbowL = v3(0, 0, 0), elbowR = v3(0, 0, 0), wrist = v3(0, 0, 0), palm = v3(0, 0, 0), under = v3(0, 0, 0);
  const fingers = v3(0, 0, 0), normal = v3(0, 0, 0), side = v3(0, 0, 0), cuffEnd = v3(0, 0, 0), mid = v3(0, 0, 0);
  const basis = new Matrix4(), euler = new Matrix4(), rz = new Matrix4();
  const mintColor = new Color(TONE.mint), amberColor = new Color(TONE.amber), warm = new Color(TONE.light), hot = new Color(TONE.lightHot);
  let walk = 0, speed = 0;

  /** A point on the deck at distance s from the elbow, in bridge space. */
  function deck(s: number, height: number, fold: number, out: Vector3) {
    out.set(s, height, 0);
    if (s > HINGE) {
      const a = fold * 3.08, x = s - HINGE, y = height - TOP;
      out.set(HINGE + x * cos(a) - y * sin(a), TOP + x * sin(a) + y * cos(a), 0);
    }
    return out;
  }

  return {
    root,
    update(f) {
      const w = f.weight, live = !f.reduced, t = live ? f.time : 0;
      for (const key of keys) {
        let sum = 0;
        for (const mood of MOODS) sum += w[mood] * poses[mood][key];
        now[key] = sum;
      }
      const arrival = MathUtils.smoothstep(f.presence, 0, 1);
      const voice = live ? f.voice : 0.45 * w.speaking;
      const beat = live ? f.beat : 0;
      const breath = live ? sin(t * 1.55) : 0;
      const think = w.thinking * (live ? sin(t * 1.25) : 0.6);

      root.visible = f.presence > 0.002;
      shared.dusk.value = f.night;
      shared.top.value = arrival > 0.995 ? 3 : arrival * 1.9;

      const moving = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
      speed = f.dt > 0 && live ? MathUtils.damp(speed, moving, 10, f.dt) : moving;
      const stepping = live ? Math.max(speed, w.unbound * 0.75, sin(pi * arrival) * 0.8) : 0;
      walk += (live ? f.dt : 0) * (speed > stepping * 0.8 ? 6.8 : 4.4) * Number(stepping > 0.01);
      const swing = sin(walk) * stepping;

      const away = w.unbound;
      const climb = MathUtils.smoothstep(away, 0.35, 1);
      figure.position.set(0, 0.085 * climb + 0.012 * stepping * Math.abs(cos(walk)), -0.11 * climb - 0.13 * (1 - arrival));
      figure.rotation.y = -0.1 * (1 - away) + 2.82 * MathUtils.smoothstep(away, 0.05, 0.85) + now.twist;
      figure.scale.setScalar(0.985);
      stairs.visible = away > 0.05;
      stairs.scale.set(1, Math.max(0.001, MathUtils.smoothstep(away, 0.05, 0.6)), 1);

      // His left foot leads; at the top of the treads the feet settle unevenly.
      rightLeg(-0.085 * (1 - stepping) + swing * 0.13, Math.max(0, cos(walk)) * 0.055 * stepping, 0.135, 0.022 + 0.018 * w.approved * beat);
      leftLeg(0.11 * (1 - stepping) - swing * 0.13, Math.max(0, -cos(walk)) * 0.055 * stepping, 0.118, 0.035 + 0.018 * w.approved * beat);

      lean.rotation.set(now.bow + 0.006 * breath + 0.06 * beat * w.approved + MathUtils.clamp(f.travel.z * 0.04, -0.06, 0.06),
        0.016 * (live ? sin(t * 0.53) : 0), -0.025 * (live ? f.travel.x : 0) + 0.015 * swing);
      lean.position.y = 0.93 + 0.0035 * breath;

      // Bridge: elbow, aim, lift and fold.
      elbowL.set(now.ex, now.ey + 0.004 * breath, now.ez);
      const fold = limit(Math.max(now.fold + 0.025 * w.idle * breath, 1 - MathUtils.smoothstep(arrival, 0.55, 1)));
      const tilt = now.lift + 0.13 * think + 0.012 * w.idle * breath + 0.09 * beat * w['needs-you'] - 0.035 * beat * w.approved;
      bridge.position.copy(elbowL);
      bridge.rotation.set(0.11 * think, now.yaw + 0.035 * w.idle * (live ? sin(t * 0.7) : 0), tilt);
      hinge.rotation.z = fold * 3.08;
      const unfurl = 0.35 + 0.65 * MathUtils.smoothstep(arrival, 0.45, 0.9);
      bridge.scale.set(unfurl, 1, 1);
      bridge.updateMatrix();
      euler.makeRotationY(bridge.rotation.y);
      rz.makeRotationZ(tilt);
      euler.multiply(rz);

      // Left upper arm, ending in the brass collar.
      mid.copy(shoulderL).lerp(elbowL, 0.55);
      mid.x += 0.035;
      mid.z -= 0.035;
      cuffEnd.copy(elbowL).add(wrist.set(0.012, 0.035, -0.012));
      between(leftUpper, shoulderL, cuffEnd);
      delta.subVectors(cuffEnd, shoulderL).normalize();
      collar.position.copy(cuffEnd);
      collar.quaternion.setFromUnitVectors(axisY, delta);

      // Right palm: beneath the landing leaf, unless the mood takes it elsewhere.
      deck(LENGTH - 0.01, -0.034, fold, under).applyMatrix4(bridge.matrix);
      const landing = w.listening + w.thinking + w.approved;
      const elsewhere = 1 - landing;
      palm.set(under.x * landing, under.y * landing, under.z * landing);
      for (const mood of MOODS) {
        if (mood === 'listening' || mood === 'thinking' || mood === 'approved') continue;
        const q = poses[mood];
        if (mood === 'speaking') {
          // Above the slats, with the index fingertip resting on them.
          deck(LENGTH * 0.72, 0.075, fold, wrist).applyMatrix4(bridge.matrix);
          palm.addScaledVector(wrist.add(cuffEnd.set(-0.085, 0.052, -0.075)), w[mood]);
        } else {
          palm.addScaledVector(wrist.set(q.hx, q.hy, q.hz), w[mood]);
        }
      }
      const open = elsewhere > 0.001 ? 1 / elsewhere : 0;
      fingers.set(0.55, 0.02, 0.83).multiplyScalar(landing);
      for (const mood of MOODS) {
        if (mood === 'listening' || mood === 'thinking' || mood === 'approved') continue;
        const q = poses[mood];
        fingers.addScaledVector(wrist.set(q.fx, q.fy, q.fz).normalize(), elsewhere * open * w[mood]);
      }
      fingers.normalize();
      palm.z -= 0.11 * swing * away;
      normal.set(0, 1 - 2 * now.turnOver, 0);
      if (away > 0.01) normal.lerp(wrist.set(1, 0, 0), away);
      normal.addScaledVector(fingers, -normal.dot(fingers)).normalize();
      // The wrist sits back from the palm's centre along the fingers.
      wrist.copy(palm).addScaledVector(fingers, -0.055);

      const upper = 0.292, fore = 0.272;
      delta.subVectors(wrist, shoulderR);
      const reach = Math.min(delta.length(), upper + fore - 0.001);
      delta.normalize();
      wrist.copy(shoulderR).addScaledVector(delta, reach);
      pole.set(-0.9, -0.65, -0.55);
      pole.addScaledVector(delta, -pole.dot(delta)).normalize();
      const along = (upper * upper - fore * fore + reach * reach) / (2 * reach);
      elbowR.copy(shoulderR).addScaledVector(delta, along).addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)));
      between(rightUpper, shoulderR, elbowR);
      between(rightSleeve, elbowR, wrist);
      between(rightFore, elbowR, wrist);
      side.crossVectors(normal, fingers).normalize();
      basis.makeBasis(side, normal, fingers);
      hand.position.copy(wrist);
      hand.quaternion.setFromRotationMatrix(basis);
      const tap = w.speaking * (live ? Math.max(0, sin(t * 7.2)) * (0.35 + voice) : 0.2);
      index.rotation.x = 0.38 * w.speaking * w.speaking - 0.34 * tap;

      // Head: a private smile over the work, or up to meet you.
      const attend = 0.2 * w.idle + w.listening + 0.8 * w.speaking + 0.75 * w['needs-you'] + 0.2 * w.approved;
      const nod = w.approved * (beat * 0.2 + (live ? 0.035 * Math.max(0, sin(t * 1.9)) : 0));
      head.rotation.set(
        now.pitch - 0.09 * now.bow + nod + f.look.pitch * attend - 0.03 * voice + 0.012 * breath,
        now.face + 0.12 * think + f.look.yaw * attend,
        -0.07 * w.listening + 0.035 * w.thinking + 0.012 * breath);

      // Two agents of light.
      const travel = live ? (t * 0.13) % 1 : 0.25;
      const folded = 0.1 * fold;
      pearls.forEach((light, i) => {
        const lead = i === 0;
        const cycle = (travel + (lead ? 0.22 : 0)) % 1;
        const crossing = 0.2 + 0.43 * (live ? sin(cycle * pi / 2) : lead ? 0.86 : 0.42);
        let s = crossing;
        s += (0.42 + (lead ? 1 : -1) * (live ? 0.1 + 0.09 * sin(t * 1.25) : 0.06) - s) * w.thinking;
        s += (LENGTH - 0.025 - s) * w['needs-you'];
        s += (LENGTH - 0.085 - s) * w.approved;
        s += ((lead ? 0.29 : 0.18) - s) * limit(w.idle + w.unbound);
        deck(s, 0.031 + folded * (lead ? 0.6 : 0.5) + 0.004 * breath, fold * (1 - w.idle - w.unbound), light.core.position);
        const merged = lead ? 1 : 1 - limit(w['needs-you'] + w.approved);
        const size = lead ? 1 + 0.55 * w.approved + 0.3 * w['needs-you'] : merged;
        light.core.visible = size > 0.02 && arrival > 0.8;
        light.core.scale.set(size / unfurl, size, size);
        const color = light.halo.material.color;
        color.copy(warm).lerp(amberColor, w['needs-you']).lerp(mintColor, w.approved);
        light.spill.material.color.copy(color);
        light.core.material.color.copy(hot).lerp(color, 0.75 * limit(w['needs-you'] + w.approved));
        const pulse = live ? sin(t * 2.2 + i * 2) : 0;
        light.halo.material.opacity = 0.55 + 0.3 * f.night + 0.08 * pulse + 0.25 * voice + 0.2 * beat;
        light.halo.scale.setScalar(0.135 + 0.025 * f.night + 0.05 * w['needs-you'] * (1 + 0.3 * pulse) + 0.04 * w.approved);
      });
    },
  };
}
