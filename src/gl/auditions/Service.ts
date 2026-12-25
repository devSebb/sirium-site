import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';

type Material = MeshStandardMaterial;
type Point = [number, number, number];
type Section = [height: number, radiusX: number, radiusZ: number, depthOffset?: number];
const { PI, sin, cos } = Math;
const up = new Vector3(0, 1, 0);
const direction = new Vector3();
const sides = [-1, 1];

function finish(color: number, metalness = 0.1, roughness = 0.33, emissive = 0) {
  return new MeshStandardMaterial({ color, metalness, roughness, emissive });
}

function atelier() {
  return {
    ivory: finish(0xffefcf, 0.12, 0.26),
    snow: finish(0xfffbec, 0.04, 0.42),
    black: finish(0x141a21, 0.44, 0.26),
    face: finish(0x05141b, 0.24, 0.31),
    carbon: finish(0x273039, 0.54, 0.31),
    brass: finish(0xc38337, 0.76, 0.33),
    gold: finish(0xffc567, 0.74, 0.23),
    jade: finish(0x12736d, 0.36, 0.24),
    mint: finish(0xa1ffed, 0.08, 0.27, 0x67ead8),
    peach: finish(0xff9d60, 0.16, 0.31, 0xed5226),
  };
}

function part(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function make(parent: Group, m: Material, geometry: BufferGeometry, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, m);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function oval(parent: Group, m: Material, x: number, y: number, z: number, w: number, h = w, d = w) {
  const n = Math.max(w, h, d) < 0.045 ? 12 : 24;
  const mesh = make(parent, m, new SphereGeometry(1, n, (n * 2) / 3), x, y, z);
  mesh.scale.set(w, h, d);
  return mesh;
}

function hoop(parent: Group, m: Material, x: number, y: number, z: number, r: number, tube: number) {
  return make(parent, m, new TorusGeometry(r, tube, 7, r < 0.05 ? 22 : 40), x, y, z);
}

function rim(parent: Group, m: Material, x: number, y: number, z: number, r: number, tube: number) {
  const ring = hoop(parent, m, x, y, z, r, tube);
  ring.rotation.x = PI / 2;
  return ring;
}

function cord(parent: Group, m: Material, r: number, path: Point[], caps = false) {
  const curve = new CatmullRomCurve3(path.map((p) => new Vector3(...p)));
  if (caps) {
    oval(parent, m, ...path[0], r);
    oval(parent, m, ...path[path.length - 1], r);
  }
  return make(parent, m, new TubeGeometry(curve, 4 * path.length, r, 7, false));
}

/** A shell of elliptical sections. Low exponents flatten the sides into soft corners. */
function shell(parent: Group, m: Material, sections: Section[], power = 1, count = 36) {
  const pos: number[] = [];
  const indices: number[] = [];
  const soft = (n: number) => Math.sign(n) * Math.abs(n) ** power;
  for (let j = 0; j < count; j++) {
    const a = (j * 2 * PI) / count;
    const x = soft(sin(a)),
      z = soft(cos(a));
    const stride = sections.length;
    sections.forEach(([y, rx, rz, offset = 0], i) => {
      pos.push(x * rx, y, z * rz + offset);
      if (i === 0) return;
      const b = j * stride + i;
      const c = ((j + 1) % count) * stride + i;
      indices.push(b - 1, c - 1, b, b, c - 1, c);
    });
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // At a closed pole the ring vertices coincide. A common pole normal
  // keeps a moving studio highlight smooth across the faceplate.
  const normals = geo.getAttribute('normal');
  for (const i of [0, sections.length - 1]) {
    if (sections[i][1] || sections[i][2]) continue;
    for (let j = 0; j < count; j++) normals.setXYZ(j * sections.length + i, 0, i ? 1 : -1, 0);
  }
  return make(parent, m, geo);
}

/** A softly convex enamel panel facing forwards, described by its half extents. */
function panel(
  parent: Group,
  m: Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  corner = 0.58,
) {
  const geo = shell(
    parent,
    m,
    [
      [-d, 0, 0],
      [-0.93 * d, 0.72 * w, 0.72 * h],
      [-0.67 * d, 0.92 * w, 0.92 * h],
      [-0.37 * d, 0.99 * w, 0.99 * h],
      [0.15 * d, w, h],
      [0.56 * d, 0.96 * w, 0.96 * h],
      [0.82 * d, 0.85 * w, 0.85 * h],
      [0.94 * d, 0.61 * w, 0.61 * h],
      [d, 0, 0],
    ],
    corner,
    w > 0.22 ? 48 : 28,
  );
  geo.rotation.x = PI / 2;
  geo.position.set(x, y, z);
  return geo;
}

function cut(parent: Group, m: Material, points: Point[]) {
  const shape = new ShapeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))));
  const position = shape.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const v = points.find(([x, y]) => Math.abs(x - position.getX(i)) + Math.abs(y - position.getY(i)) < 1e-5);
    position.setZ(i, v![2]);
  }
  shape.computeVertexNormals();
  return make(parent, m, shape);
}

/** Bake the fixed trim in each articulated part into one draw per finish. */
function tailor(g: Group) {
  const buckets = new Map<Material, Mesh[]>();
  for (const child of g.children) {
    if (child instanceof Group) tailor(child);
    if (!(child instanceof Mesh)) continue;
    const bucket = buckets.get(child.material) ?? [];
    bucket.push(child);
    buckets.set(child.material, bucket);
  }
  for (const [m, pieces] of buckets) {
    if (pieces.length < 2) continue;
    const positions: number[] = [],
      normals: number[] = [],
      index: number[] = [];
    for (const piece of pieces) {
      piece.updateMatrix();
      const geo = piece.geometry.applyMatrix4(piece.matrix);
      const base = positions.length / 3;
      const xyz = geo.getAttribute('position'),
        n = geo.getAttribute('normal');
      for (let i = 0; i < xyz.count; i++) {
        positions.push(xyz.getX(i), xyz.getY(i), xyz.getZ(i));
        normals.push(n.getX(i), n.getY(i), n.getZ(i));
      }
      for (let i = 0; i < (geo.index?.count ?? xyz.count); i++) index.push(base + (geo.index ? geo.index.getX(i) : i));
      g.remove(piece);
      geo.dispose();
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
    geo.setIndex(index);
    make(g, m, geo);
  }
}

/** The little arch stamp, raised on a hat or pressed into sealing wax. */
function stamp(parent: Group, m: Material, x: number, y: number, z: number, r: number) {
  for (const k of [0.5, 0.86]) {
    const a = r * k;
    cord(parent, m, r * 0.07, [
      [x - a, y - 0.66 * r, z],
      [x - a, y, z],
      [x - 0.707 * a, y + 0.707 * a, z],
      [x, y + a, z],
      [x + 0.707 * a, y + 0.707 * a, z],
      [x + a, y, z],
      [x + a, y - 0.66 * r, z],
    ]);
  }
  cord(parent, m, r * 0.075, [
    [x - r, y - 0.88 * r, z],
    [x + r, y - 0.88 * r, z],
  ]);
}

function blink(time: number, period: number) {
  const wave = Math.cos((2 * PI * (time - 2.2)) / period);
  return 1 - 0.91 * Math.max(0, wave) ** 115;
}

/** The two lamps change from attentive ovals to cheerful upward arcs. */
function expression(head: Group, palette: ReturnType<typeof atelier>, porter: boolean) {
  const gap = porter ? 0.147 : 0.112;
  const depth = porter ? 0.405 : 0.265;
  const height = porter ? -0.036 : -0.006;
  const lamp = porter ? finish(0xffdf7f, 0.04, 0.25, 0xffa238) : palette.mint;
  const eyes = sides.map((s) => {
    const eye = part(head, gap * s, height, depth);
    const open = part(eye),
      happy = part(eye);
    oval(open, lamp, 0, 0, 0, porter ? 0.037 : 0.025, porter ? 0.067 : 0.053, 0.013);
    oval(open, palette.snow, -0.007, 0.024, 0.012, 0.009);
    cord(
      happy,
      lamp,
      porter ? 0.013 : 0.01,
      [
        [-0.038, -0.002, 0],
        [-0.021, 0.024, 0],
        [0, 0.034, 0],
        [0.021, 0.024, 0],
        [0.038, -0.002, 0],
      ],
      true,
    );
    if (porter) {
      for (let k = 0; k < 3; k++) {
        const x = s * (gap + 0.038 + 0.025 * k);
        cord(
          head,
          palette.peach,
          0.0055,
          [
            [x - 0.006, -0.138, 0.395],
            [x + 0.006, -0.113, 0.395],
          ],
          true,
        );
      }
    } else {
      cord(
        head,
        palette.gold,
        0.006,
        [
          [s * 0.074, 0.091, 0.262],
          [s * 0.114, 0.1, 0.258],
          [s * 0.154, 0.084, 0.253],
        ],
        true,
      );
    }
    return { eye, open, happy, s };
  });
  const smile = part(head, 0, height - (porter ? 0.069 : 0.058), depth + 0.003);
  cord(
    smile,
    lamp,
    0.0065,
    [
      [-0.034, 0, 0],
      [-0.014, -0.012, 0],
      [0, -0.014, 0],
      [0.014, -0.012, 0],
      [0.034, 0, 0],
    ],
    true,
  );
  return (t: number, greet: number) => {
    const openness = blink(t, porter ? 3.85 : 4.62);
    const squint = Math.min(1, greet * 1.46);
    for (const { eye, open, happy, s } of eyes) {
      eye.position.x = s * gap + 0.016 * sin(t * 0.91) * (1 - greet);
      eye.position.y = height + sin(t * 1.51) * 0.003 + greet * 0.006;
      open.scale.y = Math.max(0.001, openness * (1 - squint));
      happy.scale.set(0.8 + 0.2 * squint, Math.max(0.001, squint), 1);
      open.visible = squint < 0.995;
      happy.visible = squint > 0.05;
    }
    smile.scale.set(1 + greet * 0.23, 1 + greet * 0.56, 1);
  };
}

/** A joint-to-joint sleeve. The glove and tray at its end have independent pivots. */
function reach(segment: Group, start: Vector3, end: Vector3) {
  segment.position.copy(start);
  const delta = direction.subVectors(end, start);
  segment.scale.y = delta.length();
  segment.quaternion.setFromUnitVectors(up, delta.normalize());
}

/** Hand-thrown cup, saucer and a spun brass service tray. */
function service(root: Group, p: ReturnType<typeof atelier>) {
  const tray = part(root);
  const tea = finish(0x642606, 0.35, 0.14);
  shell(
    tray,
    p.brass,
    [
      [-0.033, 0.001, 0.001],
      [-0.03, 0.133, 0.133],
      [-0.02, 0.193, 0.193],
      [0.007, 0.222, 0.222],
      [0.011, 0.215, 0.215],
      [0, 0.195, 0.195],
      [0, 0.001, 0.001],
    ],
    1,
    48,
  );
  rim(tray, p.gold, 0, 0.012, 0, 0.219, 0.006);
  rim(tray, p.gold, 0, -0.021, 0, 0.19, 0.004);
  oval(tray, p.jade, 0, 0, 0, 0.193, 0.006, 0.193);
  oval(tray, p.ivory, 0, 0.016, 0, 0.155, 0.017, 0.155);
  rim(tray, p.gold, 0, 0.022, 0, 0.145, 0.005);
  shell(tray, p.snow, [
    [0.031, 0.049, 0.049],
    [0.04, 0.049, 0.049],
    [0.051, 0.065, 0.065],
    [0.069, 0.083, 0.083],
    [0.116, 0.099, 0.099],
    [0.159, 0.105, 0.105],
    [0.159, 0.098, 0.098],
    [0.118, 0.091, 0.091],
  ]);
  rim(tray, p.gold, 0, 0.159, 0, 0.102, 0.005);
  rim(tray, p.jade, 0, 0.128, 0, 0.1, 0.006);
  rim(tray, p.gold, 0, 0.119, 0, 0.099, 0.0024);
  rim(tray, p.gold, 0, 0.038, 0, 0.051, 0.004);
  oval(tray, tea, 0, 0.143, 0, 0.098, 0.002, 0.098);
  cord(tray, p.gold, 0.011, [
    [-0.099, 0.133, 0],
    [-0.142, 0.142, 0],
    [-0.157, 0.114, 0],
    [-0.138, 0.085, 0],
    [-0.082, 0.07, 0],
  ]);
  stamp(tray, p.brass, 0, 0.094, 0.096, 0.016);
  // The palm, thumb and four curled fingertips hold the underside.
  oval(tray, p.snow, 0.011, -0.095, 0, 0.083, 0.063, 0.083);
  oval(tray, p.snow, 0.061, -0.059, 0.016, 0.053, 0.029, 0.037);
  for (let i = 0; i < 4; i++) {
    oval(tray, p.snow, -0.07, -0.061, 0.061 - 0.041 * i, 0.08 - 0.006 * i, 0.026, 0.022).rotation.z = -0.18;
  }
  return tray;
}

function dinnerJacket(g: Group, p: ReturnType<typeof atelier>) {
  const wool = finish(0x26313d, 0.13, 0.64);
  const satin = finish(0x182732, 0.39, 0.33);
  shell(
    g,
    wool,
    [
      [-0.091, 0.02, 0.02],
      [-0.086, 0.18, 0.134],
      [-0.056, 0.212, 0.155],
      [0.064, 0.191, 0.142],
      [0.144, 0.185, 0.136],
      [0.363, 0.226, 0.163],
      [0.494, 0.254, 0.163],
      [0.54, 0.241, 0.15],
      [0.592, 0.166, 0.119],
      [0.609, 0.093, 0.093],
    ],
    0.77,
  );
  // Pleated swallowtails, flared behind the legs.
  for (const s of sides) {
    const tail = part(g, s * 0.102, -0.051, -0.111);
    tail.rotation.z = s * 0.127;
    tail.rotation.x = 0.2;
    shell(
      tail,
      satin,
      [
        [-0.383, 0.006, 0.007, -0.074],
        [-0.331, 0.095, 0.021, -0.052],
        [-0.211, 0.13, 0.031, -0.029],
        [0.034, 0.105, 0.044],
        [0.147, 0.075, 0.039],
      ],
      0.63,
    );
    oval(tail, p.brass, 0, 0.038, -0.043, 0.017);
    cord(tail, p.black, 0.004, [
      [0, 0.038, -0.044],
      [0, -0.208, -0.059],
      [0, -0.37, -0.08],
    ]);
  }
  cut(g, p.snow, [
    [-0.121, 0.564, 0.174],
    [0, 0.614, 0.175],
    [0.121, 0.564, 0.174],
    [0, 0.183, 0.171],
  ]);
  for (const s of sides) {
    const fold: Point[] = [
      [s * 0.115, 0.593, 0.159],
      [s * 0.222, 0.526, 0.113],
      [s * 0.158, 0.482, 0.169],
      [s * 0.211, 0.482, 0.145],
      [s * 0.001, 0.153, 0.161],
      [s * 0.078, 0.444, 0.197],
    ];
    cut(g, p.ivory, fold);
    cut(g, p.ivory, [fold[0], fold[1], [s * 0.142, 0.57, 0.103]]);
    cord(g, p.ivory, 0.005, [fold[0], fold[5], fold[4]]);
    cord(g, p.gold, 0.004, [fold[3], [s * 0.109, 0.32, 0.155], fold[4]]);
    // Interlocking bow loops and folded edges.
    const loop = panel(g, p.gold, 0.059 * s, 0.525, 0.206, 0.055, 0.05, 0.029);
    loop.rotateX(-0.18 * s);
    cord(g, p.brass, 0.005, [
      [0.031 * s, 0.524, 0.234],
      [0.068 * s, 0.535, 0.233],
    ]);
    for (const y of [0.09, 0.001]) {
      oval(g, p.gold, 0.074 * s, y, 0.141, 0.016, 0.016, 0.009);
    }
  }
  for (const y of [0.297, 0.365, 0.433]) oval(g, p.black, 0, y, 0.182, 0.011);
  panel(g, p.brass, 0, 0.525, 0.228, 0.03, 0.033, 0.018);
  oval(g, p.jade, 0, 0.525, 0.245, 0.017, 0.022, 0.01);
  cord(g, p.gold, 0.0045, [
    [-0.073, 0.09, 0.146],
    [-0.114, 0.046, 0.143],
    [-0.171, 0.045, 0.104],
    [-0.197, 0.127, 0.021],
  ]);
  cord(
    g,
    satin,
    0.012,
    [
      [-0.134, 0.282, 0.146],
      [-0.207, 0.302, 0.082],
    ],
    true,
  );
  cut(g, p.jade, [
    [-0.14, 0.29, 0.14],
    [-0.163, 0.321, 0.129],
    [-0.171, 0.303, 0.124],
    [-0.192, 0.337, 0.102],
    [-0.202, 0.302, 0.091],
  ]);
  shell(g, p.ivory, [
    [0.554, 0.144, 0.144],
    [0.621, 0.134, 0.134],
    [0.625, 0.074, 0.074],
  ]);
  shell(g, p.black, [
    [0.622, 0.091, 0.091],
    [0.711, 0.092, 0.092],
  ]);
  rim(g, p.gold, 0, 0.634, 0, 0.094, 0.008);
  return wool;
}

function valetSleeve(root: Group, p: ReturnType<typeof atelier>, wool: Material) {
  const upper = part(root),
    lower = part(root);
  shell(upper, wool, [
    [-0.16, 0.001, 0.001],
    [-0.1, 0.072, 0.072],
    [0.01, 0.096, 0.096],
    [0.15, 0.099, 0.099],
    [0.72, 0.079, 0.079],
    [0.96, 0.071, 0.071],
    [1, 0.001, 0.001],
  ]);
  shell(lower, wool, [
    [0, 0.069, 0.069],
    [0.3, 0.081, 0.081],
    [0.8, 0.079, 0.079],
  ]);
  shell(lower, p.ivory, [
    [0.8, 0.075, 0.075],
    [0.96, 0.074, 0.074],
    [1, 0.06, 0.06],
    [1.005, 0, 0],
  ]);
  shell(lower, p.gold, [
    [0.725, 0.081, 0.081],
    [0.753, 0.081, 0.081],
  ]);
  shell(lower, p.black, [
    [0.78, 0.082, 0.082],
    [0.81, 0.082, 0.082],
    [0.82, 0.071, 0.071],
  ]);
  const joint = part(root);
  oval(joint, p.carbon, 0, 0, 0, 0.083);
  return (shoulder: Vector3, elbow: Vector3, wrist: Vector3) => {
    joint.position.copy(elbow);
    reach(upper, shoulder, elbow);
    reach(lower, elbow, wrist);
  };
}

/** A courteous maître d' with an articulated bow and a steady tea service. */
export function valet() {
  const root = new Group(),
    p = atelier();
  const body = part(root, 0, 0.77, 0);
  const wool = dinnerJacket(body, p);
  for (const s of sides) {
    const leg = part(root, s * 0.115, 0);
    leg.rotation.y = s * 0.137;
    shell(
      leg,
      wool,
      [
        [0.1, 0.081, 0.08],
        [0.193, 0.09, 0.089],
        [0.419, 0.083, 0.081],
        [0.56, 0.094, 0.094],
        [0.69, 0.105, 0.111],
        [0.75, 0.088, 0.136],
      ],
      0.83,
    );
    cord(leg, p.black, 0.006, [
      [0, 0.136, 0.086],
      [0, 0.4, 0.081],
      [0, 0.67, 0.108],
    ]);
    shell(
      leg,
      p.black,
      [
        [0, 0.09, 0.155, 0.056],
        [0.008, 0.107, 0.178, 0.06],
        [0.042, 0.105, 0.178, 0.06],
        [0.057, 0.1, 0.17, 0.06],
        [0.061, 0.08, 0.15, 0.06],
        [0.062, 0.001, 0.001, 0.06],
      ],
      0.66,
    );
    oval(leg, p.black, 0, 0.072, 0.079, 0.106, 0.066, 0.157);
    oval(leg, p.carbon, 0, 0.11, -0.006, 0.089, 0.092, 0.113);
    cord(leg, p.brass, 0.005, [
      [-0.087, 0.107, 0.112],
      [0, 0.146, 0.125],
      [0.087, 0.107, 0.112],
    ]);
  }
  const head = part(body, 0, 0.922, 0);
  panel(head, p.ivory, 0, 0, -0.02, 0.33, 0.257, 0.258, 0.69);
  panel(head, p.gold, 0, -0.007, 0.156, 0.309, 0.204, 0.091, 0.67);
  panel(head, p.face, 0, -0.009, 0.174, 0.3, 0.191, 0.087, 0.69);
  for (const s of sides) {
    oval(head, p.black, s * 0.319, 0, -0.015, 0.043, 0.111, 0.116);
    oval(head, p.gold, s * 0.347, 0, -0.014, 0.028, 0.087, 0.088);
    oval(head, p.jade, s * 0.364, 0, -0.014, 0.017, 0.056, 0.056);
    hoop(head, p.mint, s * 0.377, 0, -0.014, 0.039, 0.004).rotation.y = (s * PI) / 2;
  }
  // A small maker's seal on the back of the porcelain.
  oval(head, p.gold, 0, -0.014, -0.274, 0.086, 0.086, 0.012);
  oval(head, p.jade, 0, -0.014, -0.285, 0.072, 0.072, 0.006);
  stamp(head, p.gold, 0, -0.014, -0.291, 0.045);
  const emote = expression(head, p, false);
  const pour = valetSleeve(root, p, wool),
    salute = valetSleeve(root, p, wool);
  const tray = service(root, p);
  const shoulder = new Vector3(),
    elbow = new Vector3(),
    wrist = new Vector3();
  const glove = part(root);
  oval(glove, p.snow, 0, 0, 0, 0.086, 0.07, 0.048);
  for (let i = 0; i < 4; i++) {
    oval(glove, p.snow, -0.08 + 0.006 * i, 0.056 - i * 0.036, 0.01, 0.075 - 0.004 * i, 0.021, 0.027);
  }
  oval(glove, p.snow, 0.005, 0.066, -0.009, 0.057, 0.032, 0.035).rotation.z = -0.28;
  tailor(root);
  const pose = (t: number, welcome: number) => {
    const live = sin(t * 1.68);
    const bow = 0.29 * welcome;
    body.position.y = 0.77 + 0.004 * live;
    body.rotation.x = bow;
    head.rotation.set(
      0.014 * sin(t * 2) + 0.105 * welcome,
      0.083 * sin(t * 0.81),
      -0.05 + 0.023 * live - 0.053 * welcome,
    );
    emote(t, welcome);
    body.updateMatrix();
    // The tray moves forward to offer the tea but always stays level.
    tray.position.set(-0.467, 1.058 + 0.007 * live + 0.047 * welcome, 0.407 + 0.131 * welcome);
    shoulder.set(-0.254, 0.49, 0).applyMatrix4(body.matrix);
    elbow.set(-0.391, 0.907 + 0.026 * welcome, 0.067 + 0.125 * welcome);
    wrist.set(0.024, -0.105, -0.044).add(tray.position);
    pour(shoulder, elbow, wrist);
    glove.position.set(0.122 - 0.026 * welcome, 0.919 + 0.147 * welcome + 0.006 * live, 0.233 + 0.081 * welcome);
    glove.rotation.z = -0.15 - 0.25 * welcome;
    shoulder.set(0.254, 0.49, 0).applyMatrix4(body.matrix);
    elbow.set(0.376, 0.889 + 0.057 * welcome, 0.048 + 0.12 * welcome);
    wrist.set(0.051, -0.022, -0.003).add(glove.position);
    salute(shoulder, elbow, wrist);
  };
  pose(0, 0);
  return { root, pose };
}

/** The dispatch pouch and its little packet of folded, sealed correspondence. */
function postbag(body: Group, p: ReturnType<typeof atelier>) {
  const saddle = finish(0x994826, 0.08, 0.51);
  const umber = finish(0x46231e, 0.14, 0.45);
  const hide = finish(0xbf6b35, 0.08, 0.52);
  const vellum = finish(0xffebc5, 0, 0.59);
  const crease = finish(0xbf8650, 0.04, 0.5);
  const sealingWax = finish(0xc23122, 0.17, 0.27);
  // Twin cords flatten the shoulder strap, with a picked stitch on both edges.
  for (const offset of [-0.018, 0.018]) {
    cord(body, saddle, 0.029, [
      [-0.294 + offset, 0.107, 0.049],
      [-0.29 + offset, 0.162, -0.205],
      [-0.167 + offset, 0.216, -0.277],
      [-0.084 + offset, 0.261, -0.329],
      [offset, 0.321, -0.329],
      [0.119 + offset, 0.393, -0.266],
      [0.2 + offset, 0.418, -0.202],
      [0.245 + offset, 0.508, -0.104],
      [0.232 + offset, 0.553, 0.036],
      [0.199 + offset, 0.497, 0.199],
      [0.127 + offset, 0.428, 0.271],
      [-0.184 + offset, 0.218, 0.327],
    ]);
  }
  const pouch = part(body, -0.089, 0.185, 0.29);
  pouch.rotation.z = -0.155;
  pouch.rotation.y = -0.12;
  panel(pouch, umber, 0, 0, 0, 0.306, 0.19, 0.113, 0.36);
  panel(pouch, saddle, 0, -0.023, 0.053, 0.298, 0.161, 0.085, 0.34);
  for (let i = 0; i < 3; i++) {
    const letter = part(pouch, -0.008 * i, 0.201 - 0.024 * i, 0.035 + 0.035 * i);
    letter.rotation.z = 0.15 - i * 0.087;
    panel(letter, i === 0 ? p.ivory : vellum, 0, 0, 0, 0.221, 0.134, 0.015, 0.235);
    // A crease across the triangular flap and a wax medallion on the foremost letter.
    cord(letter, crease, 0.003, [
      [-0.212, 0.119, 0.013],
      [-0.103, 0.061, 0.016],
      [0, 0.008, 0.016],
      [0.103, 0.061, 0.016],
      [0.212, 0.119, 0.013],
    ]);
    if (i === 2) {
      oval(letter, sealingWax, 0, 0.022, 0.021, 0.043, 0.043, 0.012);
      hoop(letter, sealingWax, 0, 0.022, 0.031, 0.036, 0.005);
      stamp(letter, p.gold, 0, 0.022, 0.034, 0.022);
    }
  }
  panel(pouch, hide, 0, -0.043, 0.117, 0.294, 0.111, 0.04, 0.42);
  const piping: Point[] = [
    [-0.278, 0.042, 0.133],
    [-0.239, -0.086, 0.149],
    [-0.132, -0.112, 0.154],
    [0, -0.12, 0.157],
    [0.132, -0.112, 0.154],
    [0.239, -0.086, 0.149],
    [0.278, 0.042, 0.133],
  ];
  cord(pouch, umber, 0.006, piping);
  const seam = new CatmullRomCurve3(piping.map((point) => new Vector3(...point)));
  for (let i = 1; i < 26; i++) {
    const a = seam.getPointAt(i / 27),
      b = seam.getPointAt((i + 0.52) / 27);
    cord(pouch, p.ivory, 0.0019, [
      [a.x, a.y + 0.014, a.z + 0.005],
      [b.x, b.y + 0.014, b.z + 0.005],
    ]);
  }
  for (const s of sides) {
    panel(pouch, umber, 0.179 * s, -0.053, 0.159, 0.032, 0.12, 0.012, 0.47);
    panel(pouch, p.gold, 0.179 * s, -0.052, 0.173, 0.046, 0.04, 0.011, 0.33);
    panel(pouch, saddle, 0.179 * s, -0.052, 0.182, 0.027, 0.023, 0.007, 0.32);
    oval(pouch, p.gold, 0.179 * s, 0.022, 0.171, 0.009);
    oval(pouch, p.gold, 0.179 * s, -0.125, 0.171, 0.009);
  }
  // Messenger's brass nameplate.
  panel(pouch, p.brass, 0, -0.019, 0.156, 0.076, 0.045, 0.012, 0.39);
  panel(pouch, p.black, 0, -0.019, 0.168, 0.068, 0.037, 0.006, 0.39);
  stamp(pouch, p.gold, 0, -0.019, 0.174, 0.027);
  for (const s of sides) oval(pouch, p.brass, 0.052 * s, -0.019, 0.173, 0.005);
  return pouch;
}

function porterHat(head: Group, p: ReturnType<typeof atelier>, pumpkin: Material) {
  const hat = part(head, 0, 0.279, -0.008);
  // Pillbox with piped crown, peaked visor and the Sirium arch over the brow.
  shell(
    hat,
    pumpkin,
    [
      [0, 0.325, 0.279],
      [0.061, 0.406, 0.332],
      [0.134, 0.448, 0.363],
      [0.172, 0.444, 0.359],
      [0.213, 0.385, 0.326],
      [0.244, 0.271, 0.23],
      [0.263, 0.001, 0.001],
    ],
    0.83,
    56,
  );
  shell(
    hat,
    p.black,
    [
      [-0.036, 0.3, 0.27],
      [-0.011, 0.41, 0.374],
      [0.008, 0.411, 0.38],
      [0.099, 0.432, 0.356],
    ],
    0.83,
    56,
  );
  for (const [h, w, d] of [
    [0.011, 0.415, 0.385],
    [0.092, 0.433, 0.357],
    [0.136, 0.451, 0.366],
  ]) {
    shell(
      hat,
      p.gold,
      [
        [h, w, d],
        [h + 0.01, w + 0.004, d + 0.003],
      ],
      0.83,
      56,
    );
  }
  oval(hat, p.gold, 0, 0.259, 0, 0.065, 0.022, 0.065);
  // A downturned leather peak, gold along its outer seam.
  oval(hat, p.brass, 0, -0.006, 0.213, 0.426, 0.04, 0.267).rotation.x = 0.126;
  oval(hat, p.black, 0, 0.002, 0.214, 0.43, 0.042, 0.268).rotation.x = 0.126;
  oval(hat, p.gold, 0, 0.107, 0.368, 0.105, 0.105, 0.021);
  oval(hat, p.jade, 0, 0.107, 0.386, 0.087, 0.087, 0.014);
  stamp(hat, p.gold, 0, 0.107, 0.403, 0.056);
  for (const s of sides) oval(hat, p.gold, s * 0.354, 0.05, 0.21, 0.025);
  return hat;
}

function porterArm(g: Group, p: ReturnType<typeof atelier>, pumpkin: Material, left: boolean) {
  const upper = part(g),
    lower = part(g),
    hand = part(g);
  const pivot = part(g);
  oval(pivot, p.black, 0, 0, 0, 0.097);
  shell(upper, p.black, [
    [0, 0.086, 0.086],
    [1, 0.077, 0.077],
  ]);
  for (let i = 1; i < 6; i++) {
    shell(
      upper,
      p.carbon,
      [
        [0.164 * i, 0.091, 0.091],
        [0.164 * i + 0.068, 0.091, 0.091],
      ],
      1,
      24,
    );
  }
  shell(lower, pumpkin, [
    [-0.062, 0.061, 0.061],
    [0.04, 0.094, 0.094],
    [0.19, 0.106, 0.106],
    [0.63, 0.11, 0.11],
    [0.78, 0.093, 0.093],
    [0.818, 0.068, 0.068],
  ]);
  shell(lower, p.brass, [
    [0.63, 0.109, 0.109],
    [0.695, 0.106, 0.106],
  ]);
  shell(lower, p.black, [
    [0.786, 0.083, 0.083],
    [1, 0.081, 0.081],
    [1.01, 0, 0],
  ]);
  oval(hand, p.ivory, 0, 0, 0, 0.107, 0.107, 0.065);
  oval(hand, p.jade, 0, 0, 0.054, 0.051, 0.051, 0.016);
  hoop(hand, p.gold, 0, 0, 0.069, 0.039, 0.004);
  for (const i of [-1, 0, 1]) {
    const h = 0.078 - Math.abs(i) * 0.012;
    oval(hand, p.ivory, 0.064 * i, 0.103, 0.005, 0.036, h, 0.047).rotation.z = -i * 0.15;
  }
  oval(hand, p.ivory, left ? 0.096 : -0.096, 0.025, 0.02, 0.043, 0.069, 0.044).rotation.z = left ? -0.6 : 0.6;
  const shoulder = new Vector3(left ? -0.336 : 0.336, 0.389, 0);
  const knuckle = new Vector3();
  return (elbow: Vector3, wrist: Vector3, rotation: number) => {
    pivot.position.copy(elbow);
    reach(upper, shoulder, elbow);
    hand.position.copy(wrist);
    hand.rotation.set(left ? -0.27 : 0, left ? -0.24 : 0, rotation);
    knuckle.set(0, -0.065, 0).applyQuaternion(hand.quaternion).add(wrist);
    reach(lower, elbow, knuckle);
  };
}

/** A short, spring-loaded porter with a satchel of sealed messages. */
export function page() {
  const root = new Group(),
    p = atelier();
  const pumpkin = finish(0xe96226, 0.17, 0.31);
  const teal = finish(0x0e4445, 0.31, 0.28);
  const body = part(root, 0, 0.356, 0);
  for (const s of sides) {
    const foot = part(root, s * 0.199, 0);
    foot.rotation.y = s * 0.147;
    shell(
      foot,
      p.black,
      [
        [0, 0.129, 0.171, 0.038],
        [0.024, 0.174, 0.215, 0.038],
        [0.076, 0.179, 0.216, 0.041],
        [0.09, 0.172, 0.206, 0.041],
      ],
      0.61,
    );
    shell(
      foot,
      p.ivory,
      [
        [0.069, 0.176, 0.216, 0.041],
        [0.103, 0.18, 0.22, 0.04],
        [0.127, 0.179, 0.221, 0.038],
      ],
      0.62,
    );
    shell(
      foot,
      pumpkin,
      [
        [0.124, 0.18, 0.222, 0.038],
        [0.164, 0.175, 0.217, 0.038],
        [0.216, 0.154, 0.196, 0.041],
        [0.236, 0.132, 0.177, 0.044],
        [0.25, 0.088, 0.134, 0.054],
        [0.254, 0.001, 0.001, 0.062],
      ],
      0.62,
    );
    shell(
      foot,
      p.brass,
      [
        [0.119, 0.181, 0.222, 0.038],
        [0.132, 0.181, 0.223, 0.038],
      ],
      0.62,
    );
    for (const k of [-1, 0, 1]) {
      cord(
        foot,
        teal,
        0.006,
        [
          [0.036 * k, 0.168, 0.254],
          [0.036 * k, 0.207, 0.244],
        ],
        true,
      );
    }
    shell(foot, teal, [
      [0.191, 0.136, 0.136],
      [0.278, 0.129, 0.129],
      [0.315, 0.108, 0.108],
    ]);
    shell(foot, p.black, [
      [0.31, 0.1, 0.1],
      [0.53, 0.106, 0.106],
    ]);
    for (const y of [0.326, 0.357, 0.389]) rim(foot, p.brass, 0, y, 0, 0.107, 0.01);
    rim(foot, p.gold, 0, 0.269, 0, 0.132, 0.011);
    oval(foot, p.gold, s * 0.133, 0.207, -0.035, 0.032, 0.044, 0.044);
    oval(body, pumpkin, s * 0.345, 0.396, -0.013, 0.128, 0.124, 0.129);
  }
  shell(
    body,
    teal,
    [
      [-0.011, 0.079, 0.068],
      [0.004, 0.209, 0.185],
      [0.067, 0.322, 0.257],
      [0.155, 0.369, 0.291],
      [0.33, 0.36, 0.282],
      [0.469, 0.314, 0.244],
      [0.529, 0.251, 0.208],
      [0.568, 0.121, 0.122],
    ],
    0.82,
    48,
  );
  shell(
    body,
    p.brass,
    [
      [0.117, 0.356, 0.28],
      [0.133, 0.366, 0.289],
    ],
    0.82,
    48,
  );
  rim(body, p.black, 0, 0.517, 0, 0.226, 0.064);
  rim(body, p.gold, 0, 0.564, 0, 0.226, 0.014);
  shell(body, p.black, [
    [0.527, 0.164, 0.164],
    [0.67, 0.16, 0.16],
  ]);
  // A maintenance hatch and indicator lamps on the back.
  oval(body, p.carbon, 0, 0.279, -0.263, 0.183, 0.178, 0.034);
  hoop(body, p.brass, 0, 0.279, -0.284, 0.137, 0.009);
  for (const i of [-1, 0, 1]) {
    oval(body, i === 0 ? p.mint : p.gold, 0.043 * i, 0.214, -0.297, 0.014);
  }
  const head = part(body, 0, 0.973, 0);
  panel(head, p.ivory, 0, 0, -0.014, 0.513, 0.404, 0.389, 0.84);
  // Both halves of the visor share the exact rim, including at the corners.
  const edge: Section = [0.328, 0.438, 0.266];
  const surround = shell(
    head,
    p.brass,
    [
      [0.119, 0.349, 0.226],
      [0.222, 0.451, 0.279],
      [0.264, 0.459, 0.286],
      [0.297, 0.457, 0.285],
      [0.319, 0.448, 0.275],
      edge,
    ],
    0.81,
    64,
  );
  const screen = shell(
    head,
    p.face,
    [
      edge,
      [0.342, 0.435, 0.265],
      [0.367, 0.41, 0.253],
      [0.385, 0.363, 0.216],
      [0.395, 0.286, 0.172],
      [0.399, 0.172, 0.093],
      [0.4, 0, 0],
    ],
    0.81,
    64,
  );
  surround.rotation.x = screen.rotation.x = PI / 2;
  surround.position.y = screen.position.y = -0.041;
  for (const s of sides) {
    oval(head, p.black, 0.484 * s, -0.024, -0.015, 0.078, 0.163, 0.162);
    oval(head, pumpkin, 0.526 * s, -0.024, -0.015, 0.076, 0.146, 0.143);
    oval(head, teal, 0.574 * s, -0.024, -0.015, 0.039, 0.093, 0.092);
    hoop(head, p.gold, 0.603 * s, -0.024, -0.015, 0.064, 0.009).rotation.y = PI / 2;
    oval(head, p.mint, 0.612 * s, -0.024, -0.015, 0.009, 0.036, 0.036);
  }
  // A row of brass sound vents set into the rear half of the shell.
  for (let i = -2; i <= 2; i++) {
    const depth = -0.401 + 0.0028 * i * i;
    const h = 0.058 - 0.008 * Math.abs(i);
    cord(
      head,
      p.brass,
      0.009,
      [
        [i * 0.038, -h, depth],
        [i * 0.038, h, depth],
      ],
      true,
    );
  }
  const hat = porterHat(head, p, pumpkin);
  const receiver = part(head, -0.531, 0.047, -0.028);
  cord(receiver, p.brass, 0.014, [
    [0, 0, 0],
    [-0.045, 0.121, 0],
    [-0.066, 0.267, -0.014],
  ]);
  oval(receiver, p.gold, -0.067, 0.272, -0.014, 0.062);
  oval(receiver, p.mint, -0.067, 0.276, 0.019, 0.043);
  const emote = expression(head, p, true);
  const pouch = postbag(body, p);
  const hold = porterArm(body, p, pumpkin, true);
  const wave = porterArm(body, p, pumpkin, false);
  const elbow = new Vector3(),
    wrist = new Vector3();
  hold(elbow.set(-0.48, 0.212, 0.134), wrist.set(-0.413, 0.18, 0.413), -0.951);
  tailor(root);
  const pose = (t: number, welcome: number) => {
    const bob = sin(t * 2.39);
    const excited = welcome * sin(t * 9.21);
    body.position.y = 0.356 + 0.013 * bob + 0.046 * welcome + 0.007 * excited;
    head.rotation.set(0.018 * cos(t * 1.4) + 0.088 * welcome, 0.086 * sin(t * 1.18), 0.037 * bob + 0.079 * welcome);
    hat.rotation.z = -0.044 + 0.016 * sin(t * 2.31);
    receiver.rotation.z = 0.094 * cos(t * 2.4) + 0.14 * excited;
    emote(t, welcome);
    pouch.rotation.z = -0.155 + 0.019 * sin(t * 2.39 - 0.41);
    elbow.set(0.481 + 0.043 * welcome, 0.208 + 0.126 * welcome, 0.07 + 0.106 * welcome);
    wrist.set(0.397 + 0.17 * welcome, 0.163 + 0.391 * welcome + 0.017 * bob, 0.354 + 0.081 * welcome);
    wave(elbow, wrist, 1.0 - 1.03 * welcome + 0.326 * excited);
  };
  pose(0, 0);
  return { root, pose };
}
