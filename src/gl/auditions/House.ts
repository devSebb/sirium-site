import {
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';

const pi = Math.PI;
const metal = (color: number, metalness = 0.1, roughness = 0.4) =>
  new MeshStandardMaterial({ color, metalness, roughness });
const gold = metal(0xeab261, 0.82, 0.25);
const rim = metal(0xffd894, 0.75, 0.31);
const ivory = metal(0xfff0d7, 0.12, 0.32);
const patina = metal(0x88502d, 0.72, 0.34);
const ink = metal(0x172832, 0.48, 0.26);
const verdigris = metal(0x156365, 0.36, 0.31);
const glass = metal(0x082736, 0.38, 0.2);
const mint = new MeshStandardMaterial({ color: 0xc2ffea, emissive: 0x65f4c7, emissiveIntensity: 1.45 });
const sphere = new SphereGeometry(1, 32, 20);
const cube = new BoxGeometry();

function group(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
function place(parent: Group, geometry: BufferGeometry, material: Material, x: number, y: number, z: number) {
  const m = new Mesh(geometry, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function oval(g: Group, m: Material, x: number, y: number, z: number, w: number, h = w, d = w) {
  const mesh = place(g, sphere, m, x, y, z);
  mesh.scale.set(w, h, d);
  return mesh;
}
function box(g: Group, m: Material, x: number, y: number, z: number, w: number, h: number, d: number) {
  const mesh = place(g, cube, m, x, y, z);
  mesh.scale.set(w, h, d);
  return mesh;
}
function drum(g: Group, m: Material, y: number, r: number, h: number, top = r) {
  return place(g, new CylinderGeometry(top, r, h, 64), m, 0, y, 0);
}
function wheel(g: Group, m: Material, r: number, gauge: number, y: number) {
  return place(g, new TorusGeometry(r, gauge, 10, 72), m, 0, y, 0);
}
function cord(g: Group, m: Material, points: number[][], radius: number) {
  const path = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
  return place(g, new TubeGeometry(path, 20, radius, 8), m, 0, 0, 0);
}
function profile(g: Group, m: Material, pairs: number[][]) {
  return place(
    g,
    new LatheGeometry(
      pairs.map(([x, y]) => new Vector2(x, y)),
      64,
    ),
    m,
    0,
    0,
    0,
  );
}

/** A miniature, inhabited version of the entrance. The face lives inside the door. */
export function archivist() {
  const root = new Group(),
    body = group(root);
  const head = group(body, 0, 1.17, 0);
  const book = group(body, 0, 0.73, 0.44);
  const leaves: Group[] = [];
  const eyes: Mesh[] = [];
  // A bell of pleated stone, with bronze threads set into its flutes.
  profile(body, ivory, [
    [0, 0.1],
    [0.31, 0.11],
    [0.365, 0.15],
    [0.368, 0.185],
    [0.36, 0.21],
    [0.28, 0.51],
    [0.24, 0.74],
    [0.245, 0.83],
    [0.16, 1.06],
    [0, 1.07],
  ]);
  for (let i = 0; i < 26; i++) {
    const p = group(body);
    p.rotation.y = (2 * pi * i) / 26;
    const reed = oval(p, i % 2 ? ivory : gold, 0, 0.48, 0.289, i % 2 ? 0.041 : 0.009, 0.307, i % 2 ? 0.029 : 0.007);
    reed.rotation.x = -0.224;
  }
  drum(body, ink, 0.148, 0.385, 0.066, 0.37);
  drum(body, gold, 0.2, 0.38, 0.038, 0.373);
  drum(body, rim, 0.115, 0.34, 0.02, 0.38);
  drum(body, patina, 0.09, 0.29, 0.028, 0.33);
  drum(body, mint, 0.062, 0.21, 0.023, 0.262);
  drum(body, verdigris, 0.908, 0.255, 0.35, 0.331);
  drum(body, ink, 1.116, 0.32, 0.145, 0.24);
  for (const y of [1.08, 1.115, 1.152]) wheel(body, rim, 0.299 - (y - 1.08), 0.018, y).rotation.x = pi / 2;
  const mantle = profile(body, verdigris, [
    [0.21, 0.61],
    [0.31, 0.68],
    [0.37, 0.81],
    [0.419, 0.99],
    [0.4, 1.02],
    [0.316, 1.08],
    [0.26, 1.11],
  ]);
  mantle.position.z = -0.033;
  mantle.scale.z = 0.93;
  const neck = wheel(body, gold, 0.418, 0.013, 1);
  neck.position.z = -0.033;
  neck.rotation.x = pi / 2;
  neck.scale.y = 0.973;
  for (let j = 0; j < 17; j++) {
    const a = (j - 8) * 0.32;
    oval(body, rim, 0.392 * Math.sin(a), 1.018, 0.394 * Math.cos(a) - 0.033, 0.014);
  }

  const pin = group(body, 0, 0.925, 0.345);
  pin.rotation.x = -0.33;
  for (const [i, m] of [gold, ink, rim, mint].entries()) {
    box(pin, m, 0, 0, 0.013 * i, 0.119 - 0.028 * i, 0.119 - 0.028 * i, 0.023).rotation.z = pi / 4;
  }
  // Stepped archivolts and a dark enamel inner arch.
  function arch(r: number, base: number, depth: number, z: number, m: Material) {
    const s = new Shape();
    s.moveTo(-r, base);
    s.lineTo(-r, 0.32);
    s.absarc(0, 0.32, r, pi, 0, true);
    s.lineTo(r, base);
    s.closePath();
    const geo = new ExtrudeGeometry(s, {
      depth,
      curveSegments: 32,
      bevelSegments: 4,
      bevelThickness: 0.018,
      bevelSize: 0.018,
    });
    return place(head, geo, m, 0, 0, z - depth);
  }
  arch(0.348, 0.022, 0.37, 0.19, ivory);
  arch(0.301, 0.056, 0.034, 0.218, patina);
  arch(0.279, 0.08, 0.032, 0.239, gold);
  arch(0.244, 0.105, 0.02, 0.26, glass);
  for (let i = -8; i <= 8; i++) {
    const a = i * 0.168;
    box(head, gold, Math.sin(a) * 0.337, 0.32 + Math.cos(a) * 0.337, 0.191, 0.004, 0.05, 0.005).rotation.z = -a;
  }
  for (const s of [-1, 1]) {
    for (const x of [0.313, 0.338]) box(head, gold, s * x, 0.174, 0.197, 0.007, 0.28, 0.012);
    const pin = group(head, s * 0.374, 0.248, 0);
    pin.rotation.z = pi / 2;
    drum(pin, gold, 0, 0.116, 0.053);
    drum(pin, ink, -s * 0.029, 0.093, 0.025);
    drum(pin, rim, -s * 0.046, 0.066, 0.014);
    drum(pin, verdigris, -s * 0.055, 0.044, 0.008);
    oval(pin, mint, 0, -s * 0.062, 0, 0.018);
    eyes.push(oval(head, mint, s * 0.101, 0.325, 0.281, 0.026, 0.058, 0.013));
    cord(
      head,
      rim,
      [
        [s * 0.06, 0.439, 0.282],
        [s * 0.11, 0.458, 0.282],
        [s * 0.145, 0.444, 0.282],
      ],
      0.007,
    );
    for (let j = 0; j < 3; j++)
      box(head, gold, s * (0.142 + 0.018 * j), 0.228, 0.281, 0.006, 0.025, 0.004).rotation.z = -0.32;
    // Articulated arms cradle a calfskin folio.
    oval(body, ivory, s * 0.373, 0.916, 0.014, 0.105, 0.145, 0.129).rotation.z = s * 0.47;
    cord(
      body,
      ink,
      [
        [s * 0.38, 0.892, 0.066],
        [s * 0.47, 0.649, 0.18],
        [s * 0.338, 0.651, 0.392],
      ],
      0.067,
    );
    oval(body, gold, s * 0.47, 0.655, 0.195, 0.08);
    oval(body, ivory, s * 0.341, 0.673, 0.443, 0.112, 0.086, 0.122);
    for (let i = 0; i < 3; i++) oval(body, ivory, s * (0.29 + 0.049 * i), 0.729, 0.562, 0.026, 0.05, 0.034);
    const leaf = group(book, 0, 0, 0);
    leaves.push(leaf);
    box(leaf, patina, 0.216 * s, -0.025, 0, 0.435, 0.032, 0.368);
    box(leaf, gold, 0.211 * s, -0.006, 0, 0.423, 0.01, 0.35);
    box(leaf, ivory, 0.208 * s, 0.019, 0, 0.415, 0.043, 0.335);
    for (let j = 0; j < 6; j++)
      box(leaf, j === 0 ? gold : patina, s * 0.212, 0.041, -0.108 + 0.04 * j, j === 0 ? 0.13 : 0.26, 0.003, 0.006);
    for (let j = 0; j < 3; j++) box(leaf, gold, 0.21 * s, 0.005 + 0.011 * j, 0.168, 0.401, 0.003, 0.003);
  }
  cord(
    head,
    mint,
    [
      [-0.051, 0.253, 0.282],
      [0, 0.231, 0.282],
      [0.051, 0.253, 0.282],
    ],
    0.008,
  );
  box(head, gold, 0, 0.669, 0.219, 0.087, 0.087, 0.022).rotation.z = pi / 4;
  box(head, verdigris, 0, 0.669, 0.235, 0.053, 0.053, 0.018).rotation.z = pi / 4;
  oval(head, mint, 0, 0.669, 0.246, 0.012);
  for (const [i, w] of [0.756, 0.791, 0.824].entries())
    box(head, i === 1 ? patina : gold, 0, 0.025 - i * 0.025, 0, w, 0.021, 0.415 + i * 0.024);
  box(book, verdigris, 0.103, 0.019, 0.207, 0.074, 0.011, 0.112).rotation.x = 0.26;
  box(book, gold, 0.103, 0.016, 0.245, 0.035, 0.016, 0.035).rotation.set(0.26, 0.76, 0);
  return {
    root,
    pose(t: number, w: number) {
      body.position.y = 0.038 + 0.025 * Math.sin(t * 1.55);
      head.rotation.set(0.015 + 0.23 * w + 0.037 * Math.cos(t * 1.2), 0.105 * Math.sin(t * 0.74), -0.055 - 0.082 * w);
      for (const eye of eyes)
        eye.scale.y = 0.058 * Math.max(0.09, 1 - 0.92 * Math.pow(Math.max(0, Math.cos(1.62 * t + 1.67)), 135));
      book.rotation.x = 0.29 + 0.26 * w;
      leaves.forEach((page, i) => (page.rotation.z = (i ? 1 : -1) * (0.207 - 0.123 * w)));
    },
  };
}

/** A small winged sun carries a model of the Orbital, with the planets following its bow. */
export function sol() {
  const root = new Group(),
    body = group(root),
    face = group(body, 0, 1.187, 0);
  const world = group(body, 0, 0.424, 0);
  const sky = new MeshStandardMaterial({
    color: 0xffbc44,
    roughness: 0.34,
    emissive: 0xff810a,
    emissiveIntensity: 0.19,
  });
  const coral = metal(0xe96c37, 0.08);
  const dark = metal(0x361e1b, 0.12, 0.3);
  const wings: Group[] = [];
  const eyes: Mesh[] = [];
  const rays = group(face, 0, 0, -0.02);
  const satellites = group(world);
  const rayShape = new Shape();
  rayShape.moveTo(-0.066, 0);
  rayShape.bezierCurveTo(-0.08, 0.073, -0.067, 0.105, 0, 0.264);
  rayShape.bezierCurveTo(0.067, 0.105, 0.08, 0.073, 0.066, 0);
  rayShape.closePath();
  const flame = new ExtrudeGeometry(rayShape, {
    depth: 0.029,
    bevelThickness: 0.023,
    bevelSize: 0.019,
    bevelSegments: 3,
    curveSegments: 10,
  });
  for (let j = 0; j < 18; j++) {
    const ray = group(rays);
    ray.rotation.z = (j * pi) / 9;
    const tongue = place(ray, flame, j % 2 ? gold : sky, 0, 0.343, -0.018);
    tongue.scale.y = j % 2 ? 0.77 : 1.12;
    if (j % 2 === 0) oval(ray, gold, 0, 0.508, 0.027, 0.022, 0.067, 0.014);
  }
  oval(face, sky, 0, 0, 0, 0.422, 0.418, 0.354);
  wheel(face, rim, 0.423, 0.021, 0);
  const back = wheel(face, gold, 0.31, 0.016, 0);
  back.position.z = -0.24;
  oval(face, gold, 0, 0, -0.356, 0.091, 0.091, 0.014);
  for (const s of [-1, 1]) {
    // The eyebrows and the eyes follow the curvature of the face.
    const eye = oval(face, dark, s * 0.155, 0.015, 0.329, 0.045, 0.071, 0.028);
    eye.rotation.y = s * 0.32;
    eyes.push(eye);
    oval(face, ivory, s * 0.152 - 0.008, 0.041, 0.354, 0.011);
    cord(
      face,
      patina,
      [
        [s * 0.104, 0.124, 0.326],
        [s * 0.165, 0.147, 0.297],
        [s * 0.217, 0.119, 0.287],
      ],
      0.014,
    );
    oval(face, coral, s * 0.235, -0.068, 0.289, 0.063, 0.036, 0.017).rotation.y = s * 0.55;
    const wing = group(world, s * 0.267, 0.028, 0);
    wings.push(wing);
    for (let i = 0; i < 4; i++) {
      const feather = group(wing, s * (0.18 - i * 0.023), 0.104 - i * 0.071, -0.012 * i);
      feather.rotation.z = -s * (0.93 + i * 0.164);
      oval(feather, ivory, 0, 0, 0, 0.068, 0.298 - i * 0.03, 0.077);
      oval(feather, rim, 0, 0.12, 0.061, 0.013, 0.092 - i * 0.013, 0.012);
    }
    oval(wing, gold, 0, 0, 0.04, 0.115);
  }
  cord(
    face,
    dark,
    [
      [-0.088, -0.071, 0.341],
      [-0.049, -0.114, 0.335],
      [0, -0.124, 0.337],
      [0.046, -0.113, 0.335],
      [0.088, -0.071, 0.341],
    ],
    0.014,
  );
  // Brass meridians and the equatorial track.
  const planet = group(world);
  planet.rotation.z = -0.25;
  oval(planet, verdigris, 0, 0, 0, 0.294);
  for (let j = 0; j < 6; j++) wheel(planet, gold, 0.294, 0.004, 0).rotation.y = (pi * j) / 6;
  for (const y of [-0.218, -0.127, 0, 0.127, 0.218]) {
    wheel(planet, rim, Math.sqrt(0.294 ** 2 - y * y), 0.005, y).rotation.x = pi / 2;
  }
  wheel(satellites, gold, 0.44, 0.013, 0).rotation.x = pi / 2;
  wheel(satellites, rim, 0.486, 0.005, 0).rotation.x = pi / 2;
  oval(satellites, coral, -0.44, 0, 0, 0.077);
  oval(satellites, ivory, 0.44, 0, 0, 0.051);
  oval(satellites, gold, 0, 0, 0.44, 0.029);
  for (const sign of [-1, 1]) {
    const orbit = group(body, 0, 1.178, 0);
    orbit.rotation.z = sign * 1.062;
    oval(orbit, gold, 0, 0.709, 0, 0.022);
  }
  return {
    root,
    pose(t: number, w: number) {
      body.position.y = 0.038 + 0.036 * Math.sin(1.82 * t);
      face.rotation.set(
        0.026 * Math.cos(t) + 0.38 * w,
        0.117 * Math.sin(0.91 * t),
        0.06 * Math.sin(1.55 * t) + 0.21 * w,
      );
      for (const eye of eyes) eye.scale.y = 0.071 - 0.036 * w;
      rays.rotation.z = 0.18 * t;
      satellites.rotation.set(0.31, 0.68 * t, -0.3);
      planet.rotation.y = -0.29 * t;
      wings.forEach((wing, i) => (wing.rotation.z = (i ? 1 : -1) * (0.135 * Math.sin(3.68 * t) + w * 0.63)));
    },
  };
}
