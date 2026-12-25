import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LatheGeometry,
  LinearFilter,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';

const π = Math.PI;
const τ = 2 * π;
type Point = [number, number, number];
type Profile = [number, number][];
const finish = (color: number, roughness: number, metalness = 0) =>
  new MeshStandardMaterial({ color, roughness, metalness });

// Collect parts directly, before allocating meshes or creating a draw call for each detail.
const pending = new WeakMap<Group, Map<Material, BufferGeometry[]>>();

function fit(parent: Group, mat: Material, g: BufferGeometry, x = 0, y = 0, z = 0) {
  if (!pending.has(parent)) pending.set(parent, new Map());
  const finishes = pending.get(parent)!;
  if (!finishes.has(mat)) finishes.set(mat, []);
  finishes.get(mat)!.push(g.translate(x, y, z));
}

/** The static fittings on each moving part share one draw per finish. */
function assemble(parent: Group): void {
  for (const child of parent.children) if (child instanceof Group) assemble(child);
  const finishes = pending.get(parent);
  if (!finishes) return;
  for (const [mat, parts] of finishes) {
    let vertices = 0,
      indices = 0;
    for (const g of parts) {
      const n = g.getAttribute('position').count;
      vertices += n;
      indices += g.index?.count ?? n;
    }
    const positions = new Float32Array(3 * vertices),
      normals = new Float32Array(3 * vertices);
    const faces = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    let offset = 0,
      cursor = 0;
    for (const g of parts) {
      const p = g.getAttribute('position');
      positions.set(p.array, 3 * offset);
      normals.set(g.getAttribute('normal').array, 3 * offset);
      for (let i = 0; i < (g.index?.count ?? p.count); i++) faces[cursor++] = offset + (g.index?.getX(i) ?? i);
      offset += p.count;
      g.dispose();
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setAttribute('normal', new BufferAttribute(normals, 3));
    g.setIndex(new BufferAttribute(faces, 1));
    parent.add(new Mesh(g, mat));
  }
  pending.delete(parent);
}

function group(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  parent.add(g);
  g.position.set(x, y, z);
  return g;
}

const oval = (w: number, h: number, d: number, n = 20) => new SphereGeometry(1, n, n / 2).scale(w, h, d);
const ring = (r: number, wire: number, n = 48) => new TorusGeometry(r, wire, 7, n);
const turned = (section: Profile, n = 48) =>
  new LatheGeometry(
    section.map((p) => new Vector2(...p)),
    n,
  );
const cord = (path: Point[], r: number, segments = 18) =>
  new TubeGeometry(new CatmullRomCurve3(path.map((p) => new Vector3(...p))), segments, r, 6);
const jewel = (x: number, y: number, z: number) => new OctahedronGeometry(1).scale(x, y, z);

function metals() {
  return {
    chalk: finish(0xffecd2, 0.29, 0.065),
    bone: finish(0xe8c99d, 0.37, 0.13),
    ink: finish(0x182338, 0.29, 0.27),
    slate: finish(0x364863, 0.32, 0.28),
    gold: finish(0xe8a53e, 0.245, 0.74),
    gilt: finish(0xffd982, 0.215, 0.64),
    bronze: finish(0x8e4a1f, 0.36, 0.59),
    enamel: finish(0x0b101b, 0.215, 0.24),
  };
}
type Finishes = ReturnType<typeof metals>;

/** Flattened turned porcelain. The spine rises off the surface and the tip curls back under. */
function plume(w: number, h: number, d: number, bow = 0, point = 0) {
  const section: Profile = [];
  for (let i = 0; i <= 12; i++) {
    const t = 1 - i / 12;
    const width = Math.sin(t * π) ** 0.56 * (1 + (0.42 - point) * (t - 0.5));
    section.push([width, -h * t]);
  }
  const g = turned(section, 12).scale(w, 1, d);
  if (bow !== 0) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + bow * (-p.getY(i) / h) ** 2);
    g.computeVertexNormals();
  }
  return g;
}

function books(root: Group, m: Finishes) {
  const wine = finish(0x632c22, 0.58),
    paper = finish(0xe6c898, 0.72),
    leaf = finish(0xb08c64, 0.57);
  for (const [index, cover] of [m.ink, wine, m.slate].entries()) {
    const b = group(root, [0, -0.042, 0.015][index], index * 0.135, [0, -0.03, 0.02][index]);
    b.rotation.y = [0.126, -0.15, 0.047][index];
    const x = [0.563, 0.517, 0.49][index],
      z = [0.382, 0.367, 0.344][index];
    fit(b, paper, new BoxGeometry(2 * x - 0.046, 0.105, 2 * z - 0.047), 0.004, 0.0675);
    fit(b, cover, new CylinderGeometry(0.062, 0.062, 2 * z, 16).rotateX(π / 2), -x + 0.034, 0.0675);
    for (const y of [0.01, 0.125]) {
      fit(b, cover, new BoxGeometry(2 * x, 0.02, 2 * z), 0, y);
      for (const a of [-1, 1])
        for (const c of [-1, 1]) {
          fit(b, m.gold, new BoxGeometry(0.087, 0.014, 0.076), a * (x - 0.042), y, c * (z - 0.037));
        }
      fit(b, m.gold, new BoxGeometry(2 * x - 0.026, 0.003, 0.002), 0, y, z);
    }
    for (let line = 0; line < 7; line++) {
      const y = 0.03 + line * 0.012;
      fit(b, leaf, new BoxGeometry(2 * x - 0.08, 0.0016, 0.004), 0.013, y, z - 0.023);
      fit(b, leaf, new BoxGeometry(0.006, 0.0016, 2 * z - 0.071), x - 0.019, y, 0);
    }
    for (const c of [-0.86, -0.76, -0.18, 0.18, 0.76, 0.86]) {
      fit(b, m.gold, new CylinderGeometry(0.067, 0.067, 0.018, 14).rotateX(π / 2), -x + 0.034, 0.0675, c * z);
    }
    fit(b, m.gold, ring(0.041, 0.004, 22), -x + 0.034, 0.0675, z + 0.001);
    fit(b, m.gold, jewel(0.019, 0.028, 0.004), -x + 0.034, 0.0675, z + 0.002);
    const bookmark = (index % 2 === 0 ? 1 : -1) * x * 0.596;
    fit(b, index % 2 ? m.ink : wine, new BoxGeometry(0.062, 0.005, 0.098), bookmark, 0.055, z + 0.021);
    fit(b, m.gilt, new BoxGeometry(0.062, 0.005, 0.008), bookmark, 0.055, z + 0.064);
  }
}

/** Spherical shutters hinge about the same centre as the glass eye. */
function eye(head: Group, m: Finishes, side: number) {
  const x = side * 0.218;
  const amber = finish(0xc86b13, 0.28, 0.32);
  const pupil = finish(0x080918, 0.137, 0.08);
  const spark = new MeshBasicMaterial({ color: 0xfff6df, toneMapped: false });
  const socket = group(head, x, -0.013, 0.374);
  socket.rotation.y = side * 0.115;
  fit(socket, m.ink, oval(0.216, 0.221, 0.089, 32));
  fit(socket, m.gold, ring(0.205, 0.013), 0, 0, 0.035);
  fit(socket, m.gilt, ring(0.19, 0.005), 0, 0, 0.056);
  const globe = group(socket, 0, 0, 0.042);
  globe.scale.z = 0.542;
  const iris = group(globe);
  fit(iris, m.enamel, oval(0.191, 0.191, 0.191, 32));
  const cap = (r: number, a: number) => new SphereGeometry(r, 40, 9, 0, τ, 0, a).rotateX(π / 2);
  fit(iris, amber, cap(0.194, 1.064));
  fit(iris, m.gilt, ring(0.156, 0.0045), 0, 0, 0.116);
  for (let i = 0; i < 44; i++) {
    fit(
      iris,
      i % 4 === 0 ? m.gilt : m.gold,
      jewel(0.0037, 0.025, 0.0025)
        .rotateX(-0.826)
        .translate(0, 0.144, 0.134)
        .rotateZ((i * τ) / 44),
    );
  }
  fit(iris, m.bronze, cap(0.198, 0.766));
  fit(iris, pupil, cap(0.2, 0.69));
  const reflections = group(iris);
  fit(reflections, spark, oval(0.036, 0.032, 0.011, 14), -0.052, 0.07, 0.179);
  fit(reflections, spark, oval(0.016, 0.014, 0.009, 10), 0.008, 0.095, 0.179);
  fit(reflections, m.gilt, oval(0.018, 0.015, 0.007, 10), 0.062, -0.071, 0.179);
  const lips = [-1, 1].map((sign) => {
    const hinge = group(globe);
    const lid = new SphereGeometry(0.214, 30, 16, 0, π / 2).rotateZ(π / 2);
    // Three's azimuth runs from -x to +z. This quarter-sphere covers -y through +z.
    if (sign > 0) lid.rotateZ(π);
    fit(hinge, m.chalk, lid);
    fit(hinge, m.bronze, new TorusGeometry(0.214, 0.005, 5, 26, π).rotateX(π / 2));
    return hinge;
  });
  return (t: number, closed: number) => {
    reflections.visible = closed < 0.52;
    iris.rotation.y = -side * 0.11 + 0.069 * Math.sin(0.94 * t);
    iris.rotation.x = -0.055 + 0.047 * Math.sin(1.56 * t);
    lips[0].rotation.x = 1.535 * (1 - closed);
    lips[1].rotation.x = -1.46 * (1 - closed);
  };
}

function wing(body: Group, m: Finishes, side: number) {
  const pivot = group(body, side * 0.361, 0.212, 0.005);
  const panel = group(pivot);
  panel.scale.x = side;
  fit(panel, m.ink, oval(0.115, 0.226, 0.232), 0.041, -0.146, -0.036);
  // Enamel flight feathers fan out behind porcelain coverts.
  for (let i = 0; i < 5; i++) {
    const x = 0.116 + 0.018 * Math.sin((i * π) / 4),
      z = -0.233 + i * 0.103;
    const length = 0.571 - i * 0.039;
    const tilt = 0.42 - i * 0.078;
    const pinion = (width: number, depth: number, h: number) =>
      plume(width, h, depth, -0.052, 0.55)
        .rotateY(1.25 - i * 0.139)
        .rotateX(tilt);
    fit(panel, i % 2 ? m.ink : m.slate, pinion(0.098, 0.054, length), x, -0.02, z);
    fit(panel, m.gold, pinion(0.005, 0.009, length * 0.854), x + 0.048, -0.064, z + 0.018);
  }
  for (let i = 0; i < 4; i++) {
    fit(
      panel,
      i % 2 ? m.bone : m.chalk,
      plume(0.108, 0.286, 0.043, -0.036)
        .rotateY(1.26 - 0.158 * i)
        .rotateX(0.2),
      0.141,
      -0.018,
      -0.123 + i * 0.101,
    );
  }
  const y = -0.043;
  fit(panel, m.bronze, oval(0.166, 0.151, 0.169), 0.037, y, 0.053);
  for (const [r, thick, dist, mat] of [
    [0.122, 0.047, 0.177, m.gold],
    [0.099, 0.027, 0.204, m.ink],
    [0.068, 0.027, 0.216, m.gilt],
    [0.044, 0.018, 0.237, m.slate],
  ] as const) {
    fit(
      panel,
      mat,
      new CylinderGeometry(r, r, thick, 28).rotateZ(-π / 2).rotateY(-0.762),
      dist * 0.724,
      y,
      0.058 + dist * 0.69,
    );
  }
  fit(panel, m.gilt, jewel(0.014, 0.039, 0.023).rotateY(-0.762), 0.181, y, 0.229);
  return pivot;
}

/** Glaux, patron of the library. A double blink, a curious head tilt and a little bow. */
export function owl() {
  const root = new Group(),
    m = metals();
  root.name = 'Glaux';
  books(root, m);
  const body = group(root, 0, 0.907, 0);
  fit(body, m.ink, oval(0.448, 0.43, 0.392, 36));
  fit(body, m.bone, oval(0.385, 0.38, 0.329, 32), 0, -0.022, 0.101);
  for (let row = 0; row < 5; row++) {
    const count = [4, 5, 6, 7, 6][row];
    const h = -0.221 + row * 0.113;
    for (let i = 0; i < count; i++) {
      const angle = (i - (count - 1) / 2) * 0.347;
      const x = Math.sin(angle) * 0.354,
        z = 0.094 + Math.cos(angle) * 0.334;
      const top = h + 0.042 * Math.abs(Math.sin(angle));
      const tilt = 0.027 + 0.192 * (2 - row);
      const offset = 0.046 - Math.abs(h - 0.05) * 0.245;
      const plate = plume(0.093, 0.196, 0.052, -0.028).rotateX(tilt).rotateY(angle);
      fit(body, (row + i) % 3 ? m.chalk : m.bone, plate, x, top, z + offset);
      if (row === 2 || (row === 1 && i === 2)) {
        fit(
          body,
          m.gold,
          jewel(0.016, 0.042, 0.009).translate(0, -0.117, 0.041).rotateX(tilt).rotateY(angle),
          x,
          top,
          z + offset,
        );
      }
    }
  }
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.242;
    fit(
      body,
      i % 2 ? m.slate : m.ink,
      plume(0.12, 0.44, 0.052, 0.06, 0.82).rotateX(0.83).rotateZ(a),
      i * 0.064,
      -0.025,
      -0.263,
    );
  }
  const wings = [-1, 1].map((side) => {
    const x = side * 0.165;
    fit(root, m.bronze, new CylinderGeometry(0.067, 0.044, 0.168, 14), x, 0.505, 0.088);
    fit(root, m.gold, ring(0.053, 0.016, 22).rotateX(π / 2), x, 0.494, 0.088);
    fit(root, m.gold, oval(0.116, 0.057, 0.094), x, 0.461, 0.145);
    for (const toe of [-1, 0, 1]) {
      const u = x + toe * 0.084;
      fit(root, m.gold, oval(0.038, 0.054, 0.099, 16).rotateY(0.19 * toe), u, 0.457, 0.223);
      fit(root, m.bronze, oval(0.028, 0.032, 0.049, 12), u + toe * 0.017, 0.438, 0.298);
    }
    return wing(body, m, side);
  });
  const head = group(body, 0, 0.56, 0.017);
  fit(head, m.ink, oval(0.532, 0.401, 0.431, 44));
  const eyes = [-1, 1].map((side) => {
    fit(head, m.bone, oval(0.298, 0.298, 0.219, 48), side * 0.219, -0.024, 0.21);
    fit(head, m.chalk, oval(0.278, 0.281, 0.189, 48), side * 0.218, -0.026, 0.26);
    // Inlaid eyebrows and eyelash-like accents radiate out from the glass.
    for (const a of [-0.61, -0.305, 0, 0.305, 0.61]) {
      const mark = jewel(0.009, 0.029, 0.006)
        .rotateX(-0.671)
        .translate(0, 0.246, 0.354)
        .rotateZ(-side * (π / 2 + a));
      fit(head, m.gold, mark, side * 0.218, -0.026, 0);
    }
    const crown: Point[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = 0.37 + i * 0.208;
      const radius = 0.45 - (i / 12) ** 2 * 0.45;
      crown.push([
        side * Math.sin(radius) * 0.532,
        0.403 * Math.cos(radius) * Math.sin(a),
        0.433 * Math.cos(radius) * Math.cos(a),
      ]);
    }
    fit(head, m.gold, cord(crown, 0.006, 32));
    // A fan of three swept ceramic tufts above each brow.
    for (let i = 0; i < 3; i++) {
      fit(
        head,
        i === 2 ? m.slate : m.ink,
        plume(0.086, 0.316 - i * 0.012, 0.073, -0.047, 1.42).rotateZ(side * (2.509 - 0.247 * i)),
        side * (0.282 + i * 0.028),
        0.175 - i * 0.031,
        0.023 - i * 0.034,
      );
    }
    fit(
      head,
      m.gilt,
      cord(
        [
          [side * 0.108, 0.218, 0.321],
          [side * 0.235, 0.266, 0.263],
          [side * 0.388, 0.252, 0.178],
          [side * 0.48, 0.378, 0.016],
        ],
        0.014,
      ),
    );
    return eye(head, m, side);
  });

  const beak = turned(
    [
      [0, -0.224],
      [0.012, -0.199],
      [0.024, -0.17],
      [0.039, -0.141],
      [0.055, -0.111],
      [0.069, -0.088],
      [0.073, -0.071],
      [0.066, -0.048],
      [0.045, -0.024],
      [0, -0.018],
    ],
    24,
  ).scale(1, 1, 1.07);
  const points = beak.getAttribute('position');
  for (let i = 0; i < points.count; i++) {
    const v = points.getY(i);
    points.setZ(i, points.getZ(i) + 0.079 * Math.sin(-12.8 * v));
  }
  beak.computeVertexNormals();
  fit(head, m.gold, beak, 0, -0.007, 0.41);
  fit(head, m.gold, jewel(0.054, 0.093, 0.036).rotateX(-0.522), 0, 0.183, 0.391);
  fit(head, m.gilt, jewel(0.029, 0.058, 0.026).rotateX(-0.522), 0, 0.183, 0.41);
  // A winding key and a little scalloped mantle carry the engraving round the back.
  fit(head, m.gold, ring(0.067, 0.009, 32).rotateX(0.277), 0, 0.105, -0.418);
  fit(head, m.slate, oval(0.067, 0.067, 0.022).rotateX(0.277), 0, 0.105, -0.425);
  fit(head, m.gilt, jewel(0.021, 0.049, 0.009).rotateX(0.277), 0, 0.105, -0.449);
  fit(head, m.gilt, jewel(0.049, 0.016, 0.009).rotateX(0.277), 0, 0.105, -0.449);
  for (let i = -4; i <= 4; i++) {
    const a = π + i * 0.242;
    const dx = 0.398 * Math.sin(a),
      dz = 0.368 * Math.cos(a);
    fit(body, i % 2 ? m.slate : m.ink, plume(0.08, 0.249, 0.028, 0.04).rotateY(a), dx, 0.196, dz);
    fit(body, m.bronze, jewel(0.013, 0.045, 0.009).translate(0, -0.162, 0.045).rotateY(a), dx, 0.196, dz);
  }
  // A narrow torque and engraved sun seal.
  fit(body, m.gold, ring(0.355, 0.026).rotateX(π / 2), 0, 0.253, 0.046);
  fit(body, m.bronze, oval(0.096, 0.093, 0.043), 0, 0.203, 0.483);
  fit(body, m.gold, ring(0.081, 0.014, 30), 0, 0.203, 0.511);
  fit(body, m.ink, oval(0.075, 0.075, 0.026), 0, 0.203, 0.521);
  fit(body, m.gilt, jewel(0.037, 0.063, 0.012), 0, 0.203, 0.547);
  fit(body, m.gilt, jewel(0.062, 0.02, 0.012), 0, 0.203, 0.547);
  assemble(root);
  function pose(t: number, welcome: number) {
    const blink = (d: number) => Math.exp(-((d / 0.076) ** 2));
    const beat = t % 6.9;
    const shut = Math.min(1, blink(beat - 2.21) + blink(beat - 2.52) * 0.81 + blink(beat - 5.4));
    body.rotation.x = welcome * 0.104;
    body.position.y = 0.907 + 0.009 * Math.sin(2.3 * t) - 0.01 * welcome;
    head.rotation.y = 0.168 * Math.sin(0.88 * t) * (1 - welcome);
    head.rotation.z = 0.061 * Math.sin(1.12 * t) + welcome * 0.158;
    head.rotation.x = -0.034 + 0.027 * Math.cos(0.87 * t) + welcome * 0.084;
    eyes.forEach((eye) => eye(t, shut));
    wings[0].rotation.z = -0.144 - 0.492 * welcome - 0.027 * Math.sin(2.3 * t);
    wings[1].rotation.z = 0.144 + 0.492 * welcome + 0.027 * Math.sin(2.3 * t);
  }
  pose(0, 0);
  return { root, pose };
}

/** A fluted alabaster plinth, with a graduated dial just under the levitating compass. */
function pedestal(root: Group, m: Finishes, light: Material) {
  fit(
    root,
    m.ink,
    turned(
      [
        [0, 0],
        [0.405, 0],
        [0.422, 0.012],
        [0.422, 0.031],
        [0.406, 0.045],
        [0.34, 0.056],
        [0, 0.056],
      ],
      72,
    ),
  );
  fit(
    root,
    m.gold,
    turned(
      [
        [0.42, 0.03],
        [0.429, 0.036],
        [0.429, 0.047],
        [0.422, 0.052],
        [0.377, 0.069],
        [0.352, 0.071],
      ],
      72,
    ),
  );
  fit(
    root,
    m.chalk,
    turned(
      [
        [0.324, 0.047],
        [0.365, 0.064],
        [0.36, 0.078],
        [0.312, 0.092],
        [0.29, 0.206],
        [0.335, 0.224],
        [0.342, 0.245],
        [0.322, 0.251],
        [0, 0.251],
      ],
      64,
    ),
  );
  for (let i = 0; i < 48; i++) {
    fit(
      root,
      m.chalk,
      new CylinderGeometry(0.014, 0.018, 0.12, 8)
        .rotateX(-0.176)
        .translate(0, 0.146, 0.302)
        .rotateY((i * τ) / 48),
    );
  }
  for (const [r, y, wire] of [
    [0.369, 0.074, 0.007],
    [0.33, 0.09, 0.008],
    [0.302, 0.209, 0.009],
    [0.342, 0.23, 0.008],
  ]) {
    fit(root, m.gold, ring(r, wire, 64).rotateX(π / 2), 0, y, 0);
  }
  fit(
    root,
    m.ink,
    turned(
      [
        [0.317, 0.247],
        [0.335, 0.253],
        [0.335, 0.29],
        [0.311, 0.306],
        [0, 0.306],
      ],
      64,
    ),
  );
  fit(root, m.gilt, ring(0.331, 0.008, 64).rotateX(π / 2), 0, 0.289, 0);
  fit(root, light, ring(0.279, 0.003, 64).rotateX(π / 2), 0, 0.308, 0);
  for (let i = 0; i < 84; i++) {
    const major = i % 7 === 0;
    fit(
      root,
      major ? light : m.gold,
      new BoxGeometry(major ? 0.012 : 0.006, major ? 0.024 : 0.012, 0.006)
        .translate(0, 0.266, 0.334)
        .rotateY((i * τ) / 84),
    );
  }
  fit(
    root,
    m.gold,
    turned([
      [0.227, 0.305],
      [0.23, 0.312],
      [0.22, 0.322],
      [0.146, 0.332],
      [0.107, 0.351],
      [0.088, 0.383],
      [0.086, 0.396],
      [0, 0.396],
    ]),
  );
  fit(root, m.gilt, ring(0.151, 0.009).rotateX(π / 2), 0, 0.34, 0);
  fit(root, light, oval(0.064, 0.013, 0.064), 0, 0.398, 0);
  for (let i = 0; i < 3; i++) {
    fit(
      root,
      m.gold,
      jewel(0.057, 0.091, 0.018)
        .translate(0, 0.14, 0.33)
        .rotateY((i * τ) / 3),
    );
    fit(
      root,
      m.ink,
      jewel(0.039, 0.067, 0.015)
        .translate(0, 0.14, 0.345)
        .rotateY((i * τ) / 3),
    );
    fit(
      root,
      light,
      jewel(0.012, 0.029, 0.008)
        .translate(0, 0.14, 0.357)
        .rotateY((i * τ) / 3),
    );
  }
}

/** The outer limb of the astrolabe has an enameled edge and an engraved scale on both faces. */
function compass(frame: Group, m: Finishes, light: Material) {
  const r = 0.7;
  fit(
    frame,
    m.ink,
    turned(
      [
        [r - 0.021, -0.036],
        [r + 0.02, -0.036],
        [r + 0.026, -0.03],
        [r + 0.026, 0.03],
        [r + 0.02, 0.036],
        [r - 0.021, 0.036],
        [r - 0.021, -0.036],
      ],
      96,
    ).rotateX(π / 2),
  );
  for (const side of [-1, 1]) {
    fit(frame, m.gold, ring(r + 0.025, 0.011, 96), 0, 0, side * 0.033);
    fit(frame, m.gilt, ring(r - 0.024, 0.008, 96), 0, 0, side * 0.033);
  }
  fit(frame, m.gold, ring(r + 0.026, 0.0037, 96));
  for (let i = 0; i < 144; i++) {
    const main = i % 12 === 0;
    const b = (i * τ) / 144;
    if (main) {
      fit(frame, m.gold, jewel(0.026, 0.045, 0.039).translate(0, r, 0).rotateZ(b));
      fit(frame, light, jewel(0.008, 0.013, 0.009).translate(0, r, 0.038).rotateZ(b));
      fit(frame, m.gilt, new BoxGeometry(0.027, 0.009, 0.07).translate(0, r + 0.026, 0).rotateZ(b));
    } else {
      const length = i % 3 === 0 ? 0.031 : 0.015;
      fit(frame, m.gilt, new BoxGeometry(0.005, length, 0.075).translate(0, r + 0.015 - length * 0.5, 0).rotateZ(b));
    }
  }
  for (const side of [-1, 1]) {
    // The trunnions are aligned with the axle of the first gimbal.
    fit(frame, m.gold, new CylinderGeometry(0.057, 0.064, 0.052, 24).rotateZ(π / 2), side * 0.721, 0, 0);
    fit(frame, m.chalk, oval(0.066, 0.056, 0.055), side * 0.725, 0, 0);
    fit(frame, m.gold, ring(0.037, 0.006, 22).rotateY(π / 2), side * 0.773, 0, 0);
    fit(frame, m.gold, jewel(0.011, 0.023, 0.015), side * 0.789, 0, 0);
    fit(frame, m.gold, new CylinderGeometry(0.021, 0.021, 0.093, 16).rotateZ(π / 2), side * 0.651, 0, 0);
    fit(frame, m.bronze, ring(0.034, 0.01, 20), side * 0.71, 0, 0.045);
    fit(frame, m.ink, oval(0.029, 0.029, 0.015), side * 0.71, 0, 0.054);
    fit(frame, m.gilt, jewel(0.017, 0.017, 0.008), side * 0.71, 0, 0.07);
  }
  // The north mark echoes the arch and three light courses of the building.
  fit(frame, m.gold, new TorusGeometry(0.061, 0.009, 7, 28, π), 0, 0.743, 0);
  for (const side of [-1, 1]) fit(frame, m.gold, new CylinderGeometry(0.009, 0.009, 0.034, 8), side * 0.061, 0.726);
  fit(frame, m.gilt, jewel(0.018, 0.043, 0.009), 0, 0.752, 0);
  fit(frame, m.gilt, jewel(0.037, 0.01, 0.009), 0, 0.752, 0);
}

/** Tiny gas giants made of fine, irregularly spaced bands of glazed mineral. */
function world(holder: Group, radius: number, palettes: MeshStandardMaterial[], stripes: number[]) {
  fit(holder, palettes[0], oval(radius, radius, radius, 28));
  for (let j = 0; j < stripes.length; j += 2) {
    const latitude = π / 2 - stripes[j],
      width = stripes[j + 1];
    const band = new SphereGeometry(radius * 1.014, 36, 4, 0, τ, latitude, width);
    fit(holder, palettes[1 + ((j / 2) % (palettes.length - 1))], band);
  }
}

/** A many-pointed heliostat. Each folded ray has a bright glass facet and a gilt back. */
function heliostat(core: Group, m: Finishes, light: Material) {
  const amber = finish(0xff941a, 0.25, 0.29);
  amber.emissive.set(0xe34d05).multiplyScalar(0.63);
  const warm = finish(0xffc34b, 0.28, 0.21);
  warm.emissive.set(0xff7711).multiplyScalar(0.87);
  const white = new MeshBasicMaterial({ color: new Color(0xffe692).multiplyScalar(1.66) });
  for (let i = 0; i < 24; i++) {
    const angle = (i * τ) / 24;
    const pole = i % 6 === 0;
    const diagonal = i % 3 === 0;
    const h = pole ? 0.361 : diagonal ? 0.257 : i % 2 ? 0.158 : 0.183;
    const w = pole ? 0.077 : diagonal ? 0.054 : 0.022;
    const depth = pole ? 0.071 : diagonal ? 0.054 : 0.025;
    const ray = (length: number, width: number, z: number, turn = 0) =>
      jewel(width, length / 2, depth)
        .translate(0, length * 0.5, z)
        .rotateY(turn)
        .rotateZ(angle);
    fit(core, diagonal ? m.gold : m.gilt, ray(h, w, 0));
    fit(core, diagonal ? warm : amber, ray(h * 0.922, w * 0.68, 0.026, 0.18));
    if (diagonal)
      fit(
        core,
        light,
        jewel(0.012, h * 0.315, 0.015)
          .translate(0, 0.441 * h, depth + 0.016)
          .rotateZ(angle),
      );
  }
  // A second set of rays gives the sun a silhouette in profile too.
  for (let i = 0; i < 8; i++) {
    const blade = jewel(0.041, 0.11, 0.044)
      .translate(0, 0.094, 0)
      .rotateZ((i * π) / 4 + π / 8)
      .rotateY(π / 2);
    fit(core, i % 2 ? warm : amber, blade);
  }
  fit(core, amber, jewel(0.142, 0.138, 0.14).rotateY(π / 4));
  fit(core, white, jewel(0.104, 0.132, 0.074), 0, 0, 0.087);
  fit(core, white, jewel(0.129, 0.079, 0.073), 0, 0, 0.093);
}

/** A small living observatory. The axes precess slowly around an independent solar heart. */
export function orrery() {
  const root = new Group(),
    m = metals();
  root.name = 'Orrery';
  const light = new MeshBasicMaterial({ color: new Color(0xffd886).multiplyScalar(1.45) });
  const turquoise = finish(0x1b6d78, 0.28, 0.31);
  const ocean = finish(0x1c426b, 0.22, 0.29);
  const copper = finish(0xb95a31, 0.285, 0.53);
  const base = group(root);
  pedestal(base, m, light);
  base.scale.y = 0.827;
  const machine = group(root, 0, 1.156);
  const frame = group(machine);
  compass(frame, m, light);
  const ecliptic = group(frame);
  // The ivory ecliptic carries twelve golden studs and a pair of concentric wire tracks.
  fit(
    ecliptic,
    m.chalk,
    turned(
      [
        [0.585, -0.043],
        [0.611, -0.043],
        [0.617, -0.037],
        [0.617, 0.037],
        [0.611, 0.043],
        [0.585, 0.043],
        [0.585, -0.043],
      ],
      80,
    ).rotateX(π / 2),
  );
  for (const s of [-1, 1]) {
    fit(ecliptic, m.gold, ring(0.61, 0.0095, 80), 0, 0, s * 0.041);
    fit(ecliptic, m.gold, ring(0.586, 0.006, 80), 0, 0, s * 0.041);
    fit(ecliptic, m.gilt, ring(0.627, 0.0045, 80), 0, 0, s * 0.068);
  }
  for (let i = 0; i < 60; i++) {
    const b = ((i + 0.5) * τ) / 60;
    if (i % 5 === 0) {
      fit(ecliptic, m.bronze, jewel(0.036, 0.014, 0.045).translate(0, 0.62, 0).rotateZ(b));
      fit(ecliptic, m.ink, jewel(0.024, 0.011, 0.027).translate(0, 0.627, 0).rotateZ(b));
    } else {
      fit(ecliptic, m.gold, new BoxGeometry(0.006, 0.006, 0.028).translate(0, 0.616, 0).rotateZ(b));
    }
  }
  const meridian = group(machine);
  fit(meridian, m.gold, ring(0.508, 0.012, 80));
  fit(meridian, m.gilt, ring(0.479, 0.005, 80));
  const track = group(machine);
  track.scale.setScalar(0.73);
  fit(track, m.gold, ring(0.556, 0.008, 80));
  const ringed = group(track);
  const a = group(ringed, 0.556);
  a.rotation.z = 0.43;
  world(
    a,
    0.113,
    [copper, m.gilt, m.chalk, m.bronze],
    [0.58, 0.14, 0.289, 0.118, 0.13, 0.055, -0.145, 0.143, -0.52, 0.068],
  );
  const glaze = new MeshStandardMaterial({
    color: 0xffb547,
    metalness: 0.32,
    roughness: 0.22,
    side: DoubleSide,
    transparent: true,
    opacity: 0.47,
  });
  fit(
    a,
    glaze,
    turned(
      [
        [0.138, 0],
        [0.187, 0],
      ],
      48,
    ),
  );
  for (const r of [0.136, 0.167, 0.187, 0.202]) fit(a, m.gilt, ring(r, 0.0035, 40).rotateX(π / 2));
  const b = group(ringed, -0.556);
  world(b, 0.06, [m.chalk, m.gold], [0.12, 0.22]);
  const blue = group(meridian);
  const c = group(blue, 0.504);
  c.rotation.z = -0.4;
  world(
    c,
    0.073,
    [ocean, turquoise, m.chalk, m.slate],
    [0.84, 0.21, 0.498, 0.044, 0.18, 0.115, -0.25, 0.179, -0.586, 0.035],
  );
  fit(blue, m.gold, oval(0.033, 0.033, 0.033), -0.503, 0);
  const core = group(machine);
  heliostat(core, m, light);
  // Camera-facing amber bloom, computed once from a radial falloff. No external maps.
  const size = 96;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5);
      const alpha = Math.max(0, 1 - r * 2) ** 2;
      pixels.set([255, 142, 38, Math.round(238 * alpha)], (y * size + x) * 4);
    }
  const map = new DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  const halo = new Sprite(
    new SpriteMaterial({ map, opacity: 0.55, blending: AdditiveBlending, transparent: true, depthWrite: false }),
  );
  halo.position.z = 0.152;
  halo.scale.setScalar(0.87);
  core.add(halo);
  const sparks = group(machine);
  for (let i = 0; i < 18; i++) {
    const b = (i * 2.399) % τ;
    const r = 0.332 + Math.cos(i * 1.36) * 0.081;
    const z = Math.cos(i * 4.77) * 0.224;
    const w = i % 4 === 0 ? 0.017 : 0.008;
    fit(
      sparks,
      light,
      jewel(w, w * 1.91, w)
        .translate(0, r, z)
        .rotateZ(b),
    );
    if (i % 4 === 0)
      fit(
        sparks,
        m.gilt,
        jewel(w * 1.82, w * 0.65, w)
          .translate(0, r, z)
          .rotateZ(b),
      );
  }
  assemble(root);
  function pose(t: number, welcome: number) {
    machine.position.y = 1.143 + Math.sin(t * 1.61) * 0.015 + 0.023 * welcome;
    // A greeting brings all three independently precessing tracks into one plane.
    const free = 1 - welcome;
    frame.rotation.y = (-0.47 + 0.195 * Math.sin(0.49 * t)) * free;
    frame.rotation.z = (-0.18 + 0.092 * Math.sin(0.811 * t)) * free;
    const alignment = 0.552 * welcome;
    ecliptic.rotation.x = (0.793 + 0.111 * Math.cos(0.68 * t)) * free + alignment;
    meridian.rotation.order = 'ZXY';
    meridian.rotation.z = (0.938 + 0.2 * Math.sin(t * 0.41)) * free;
    meridian.rotation.x = (-0.721 - 0.136 * Math.cos(0.63 * t)) * free + alignment;
    track.rotation.order = 'ZXY';
    track.rotation.z = (-0.741 + 0.183 * Math.sin(t * 0.33)) * free;
    track.rotation.x = (0.78 + 0.144 * Math.sin(t * 0.483)) * free + alignment;
    ringed.rotation.z = 3.924 + 0.308 * t + welcome * 0.71;
    blue.rotation.z = -0.265 - 0.407 * t - welcome * 0.926;
    halo.material.opacity = 0.55 + 0.16 * welcome;
    core.rotation.y = 0.33 * Math.cos(t) + 0.429 * welcome;
    core.rotation.z = 0.138 * Math.sin(t * 1.47) + π * 0.5 * welcome;
    core.scale.setScalar(0.867 + 0.021 * Math.sin(t * 2.73) + 0.085 * welcome);
    sparks.rotation.z = -0.24 * t - 0.16 * welcome;
    sparks.rotation.y = 0.163 * t;
    sparks.scale.setScalar(1 + 0.053 * Math.cos(t * 2.1) + 0.35 * welcome);
  }
  pose(0, 0);
  return { root, pose };
}
