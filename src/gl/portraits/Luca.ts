import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  type Material,
} from 'three';

// The sculpt is in millimetres, from the point where the neck meets the skull.
type Point = [number, number, number];
type Surface = (u: number, v: number) => Point;
const { abs, sin, cos, exp, PI } = Math;
const τ = PI * 2;
const mix = (a: number, b: number, t: number) => a + t * (b - a);
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const sq = (t: number) => t * t;
const gauss = (t: number, width: number) => exp(-sq(t / width));
const paint = (color: number, roughness = 0.62) => new MeshStandardMaterial({ color, roughness });

function place(parent: Group, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function line(parent: Group, material: Material, radius: number, points: Point[], segments = 24) {
  const path = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  return place(parent, new TubeGeometry(path, segments, radius, 7), material);
}

/** A common surface topology lets the eye and lip contours move without remeshing. */
function patch(parent: Group, material: Material, cols: number, rows: number, at: Surface) {
  const g = new BufferGeometry();
  const n = (cols + 1) * (rows + 1);
  const positions = new BufferAttribute(new Float32Array(n * 3), 3);
  const uv = new BufferAttribute(new Float32Array(n * 2), 2);
  const faces: number[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const k = j * (cols + 1) + i;
      uv.setXY(k, i / cols, j / rows);
      if (j < rows && i < cols) faces.push(k, k + 1, k + cols + 1, k + cols + 1, k + 1, k + cols + 2);
    }
  g.setIndex(faces);
  g.setAttribute('position', positions);
  g.setAttribute('uv', uv);
  function update() {
    let k = 0;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        positions.setXYZ(k++, ...at(i / cols, j / rows));
      }
    positions.needsUpdate = true;
    g.computeVertexNormals();
  }
  update();
  const mesh = place(parent, g, material);
  return { g, positions, uv, update, mesh };
}

// Horizontal sections through chin, jaw hinge, temples, forehead and occiput.
// Height, half width, leading plane and back of skull.
const sections = [
  [20, 0.1, 86, 85.9],
  [21.5, 24, 95, 60],
  [25, 35, 98, 39],
  [31, 47, 100, 14],
  [39, 60, 101, -9],
  [51, 74, 99, -34],
  [65, 82, 97, -61],
  [81, 86, 95, -77],
  [98, 91, 92, -89],
  [115, 94, 91, -99],
  [135, 97, 93, -109],
  [151, 98, 94, -114],
  [167, 97, 95, -118],
  [182, 97, 97, -119],
  [195, 98, 98, -118],
  [210, 98, 97, -116],
  [225, 96, 94, -111],
  [242, 90, 89, -104],
  [260, 80, 80, -93],
  [276, 64, 63, -76],
  [287, 45, 43, -56],
  [294, 23, 18, -32],
  [297, 0.1, -7, -7.1],
];

function section(y: number): Point {
  let i = 0;
  while (i < sections.length - 2 && y > sections[i + 1][0]) ++i;
  const a = sections[Math.max(i - 1, 0)],
    b = sections[i],
    c = sections[i + 1];
  const d = sections[Math.min(i + 2, sections.length - 1)];
  const h = c[0] - b[0],
    t = clamp((y - b[0]) / h),
    s = 1 - t;
  const point = (j: number) => {
    const left = (c[j] - a[j]) / (c[0] - a[0]),
      right = (d[j] - b[j]) / (d[0] - b[0]);
    return mix(b[j], c[j], t * t * (3 - 2 * t)) + h * t * s * (left * s - right * t);
  };
  return [point(1), point(2), point(3)];
}

function smileLine(u: number, warmth: number, side: number) {
  return 78.5 + 0.56 * gauss(u, 0.159) + (5.72 + 5.38 * warmth + side * 1.02) * u ** 2.64;
}

/** Relief normal to the portrait plane. The lids, brow and cheek pieces use the same
 * landmarks, so the silhouette of the nose and cheeks is continuous in profile. */
function plane(x: number, y: number, warmth: number, profile = section(y)): number {
  const [width, front, back] = profile;
  const a = abs(x);
  const egg = Math.max(0, 1 - sq(a / width));
  const mask = 1 - gauss(egg, 0.24);
  const base = (front + back) / 2 + ((front - back) / 2) * egg ** 0.443;
  // The mouth sits on a shallow cylinder, behind the forward plane of the chin.
  const chin = 2.63 * gauss(x, 32) * gauss(y - 42, 15) - 2.15 * gauss(x, 24) * gauss(y - 59, 5.3);
  const cheek =
    (5.98 + warmth * 3.11) * gauss(a - 52, 29) * gauss(y - 130 - warmth * 6, 24) +
    3.61 * gauss(a - 38, 24) * gauss(y - 110, 29);
  const eye =
    -6.4 * gauss(a - 40, 24) * gauss(y - 166, 14.9) +
    4.97 * gauss(a - 36, 31) * gauss(y - 185 + 0.076 * (a - 40), 8.9) -
    3.41 * gauss(a - 79, 17) * gauss(y - 178, 20);
  // Dorsum, tip, wings, columella and the hollow between the philtral ridges.
  const nose =
    16.53 * gauss(x, 13.92) * gauss(y - 140, 32) +
    20.22 * gauss(x, 13.92) * gauss(y - 121, 13.11) +
    5.79 * gauss(x, 5.76) * gauss(y - 110, 6.7) +
    11.15 * gauss(a - 15.38, 6.79) * gauss(y - 115.33, 7.84) -
    1.9 * gauss(a - 22.1, 3.34) * gauss(y - 115, 6.2);
  const mouth =
    6.22 * gauss(x, 36) * gauss(y - 84, 19) -
    1.21 * gauss(x, 4) * gauss(y - 95, 8.7) +
    1.06 * gauss(a - 5.3, 3.9) * gauss(y - 94, 8.55) -
    (2.26 + 1.2 * warmth) * gauss(a - 35.5 - 4.8 * warmth, 5.3) * gauss(y - 84 - 5 * warmth, 5.7) -
    (0.96 + 1.42 * warmth) * gauss(a - 42 + (y - 83) * 0.58, 4.51) * gauss(y - 98, 17);
  return base + mask * (chin + cheek + eye + nose + mouth);
}

function colour(g: BufferGeometry, tint: (x: number, y: number, z: number) => Color) {
  const p = g.getAttribute('position');
  const rgb = new BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let k = 0; k < p.count; k++) {
    const c = tint(p.getX(k), p.getY(k), p.getZ(k));
    rgb.setXYZ(k, c.r, c.g, c.b);
  }
  g.setAttribute('color', rgb);
}

function sculpt(root: Group, skin: MeshStandardMaterial) {
  const porcelain = skin.clone();
  // Fine tonal variation and sparse freckles are painted in the head's own UVs.
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const field = ctx.createImageData(1024, 512);
  let sequence = 832151;
  const random = () => {
    sequence = (Math.imul(1664525, sequence) + 1013904223) >>> 0;
    return sequence / 4294967296;
  };
  for (let i = 0; i < field.data.length; i += 4) {
    const value = 251 + (random() - 0.5) * 8;
    field.data[i] = field.data[i + 1] = field.data[i + 2] = value;
    field.data[i + 3] = 255;
  }
  ctx.putImageData(field, 0, 0);
  for (let i = 0; i < 120; i++) {
    const x = 512 + (i % 2 ? -1 : 1) * (24 + 108 * random());
    const y = 296 + 35 * (random() + random() - 1);
    ctx.fillStyle = 'rgba(90,46,26,' + (0.028 + 0.12 * random()) + ')';
    ctx.beginPath();
    ctx.arc(x, y, 0.51 + 1.75 * random(), 0, τ);
    ctx.fill();
  }
  porcelain.map = new CanvasTexture(canvas);
  porcelain.map.anisotropy = 4;
  porcelain.color.multiplyScalar(1.017);
  porcelain.vertexColors = true;
  let expression = 0;
  // Concentrate the sampling on the nose, hollows and mouth, leaving a coarser
  // mesh beneath the hair. Preserve the projected skin UVs through that remapping.
  const head = patch(root, porcelain, 166, 164, (u, v) => {
    const y = 20 + v * 277;
    const p = section(y);
    const phi = (u - 0.5) * τ;
    const t = phi - 0.47 * sin(phi);
    const x = p[0] * sin(t);
    const z = cos(t) > 0 ? plane(x, y, expression, p) : (p[1] + p[2] + (p[1] - p[2]) * cos(t)) / 2;
    return [x, y, z];
  });
  for (let i = 0; i < head.uv.count; ++i) {
    const u = head.uv.getX(i);
    head.uv.setX(i, u - (0.47 / τ) * sin((u - 0.5) * τ));
  }
  const neutral = head.positions.clone();
  const normal = head.g.getAttribute('normal').clone();
  expression = 1;
  head.update();
  head.g.morphAttributes.position = [head.positions];
  head.g.morphAttributes.normal = [head.g.getAttribute('normal')];
  head.g.setAttribute('position', neutral);
  head.g.setAttribute('normal', normal);
  head.mesh.updateMorphTargets();
  const pink = new Color(0xffaaa8),
    shaded = new Color(0x946244),
    jaw = new Color(0xd5ddec);
  colour(head.g, (x, y, z) => {
    const a = abs(x),
      c = new Color(0xffffff);
    if (z < 0) return c;
    c.lerp(pink, 0.41 * gauss(a - 55, 29) * gauss(y - 127, 23));
    c.lerp(pink, 0.3 * gauss(x, 20) * gauss(y - 119, 13));
    c.lerp(shaded, 0.38 * gauss(a - 41, 26) * gauss(y - 171, 15));
    c.lerp(shaded, 0.46 * gauss(x, 20) * gauss(y - 107, 4.9));
    c.lerp(shaded, 0.31 * gauss(x, 23) * gauss(y - 61, 6.3));
    c.lerp(jaw, 0.19 * gauss(y - 51, 32));
    return c;
  });
  return (warmth: number) => {
    head.mesh.morphTargetInfluences![0] = warmth;
  };
}

/** A hand-painted limbus, fine radial iris fibres and two small catchlights.
 * Gaze shifts the mapping under the sculpted lid margins. */
function eyeMap() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const c = canvas.getContext('2d')!;
  c.scale(12, 12);
  c.translate(32, 21.33);
  const globe = c.createRadialGradient(0, 0, 8, 0, 0, 23);
  globe.addColorStop(0, '#fff6e8');
  globe.addColorStop(0.69, '#f7e3db');
  globe.addColorStop(1, '#c58f85');
  c.fillStyle = globe;
  c.fillRect(-32, -22, 64, 44);
  const disc = (x: number, y: number, r: number, fill: string | CanvasGradient) => {
    c.fillStyle = fill;
    c.beginPath();
    c.arc(x, y, r, 0, τ);
    c.fill();
  };
  const iris = c.createLinearGradient(0, -8, 0, 10);
  iris.addColorStop(0, '#27170f');
  iris.addColorStop(0.56, '#7b4b20');
  iris.addColorStop(0.85, '#ac7336');
  iris.addColorStop(1, '#564936');
  disc(0, 0, 10.83, '#291a14');
  disc(0, 0, 9.68, iris);
  for (let i = 0; i < 152; i++) {
    const a = (τ * i) / 152,
      r = 7.92 + 1.23 * sin(i * 313);
    c.strokeStyle = i % 3 === 0 ? 'rgba(255,211,136,.33)' : 'rgba(48,20,14,.38)';
    c.lineWidth = 0.14;
    c.beginPath();
    c.moveTo(5.8 * cos(a), 5.8 * sin(a));
    c.lineTo(r * cos(a + 0.07), r * sin(a + 0.07));
    c.stroke();
  }
  disc(0, 0, 6.64, '#2d180d');
  disc(0, 0, 6.18, '#0d0d12');
  const shine = c.createRadialGradient(-3.38, -4.28, 0.38, -3.38, -4.28, 4.6);
  shine.addColorStop(0, '#ffffff');
  shine.addColorStop(0.26, '#fffbf1');
  shine.addColorStop(0.44, 'rgba(223,240,255,.23)');
  shine.addColorStop(1, 'rgba(197,226,255,0)');
  disc(-3.38, -4.28, 4.6, shine);
  disc(3.1, 3.8, 0.64, '#f9e5c9');
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Sample the exact contour once at each expression extreme. The animated mesh
 * can then blend both its vertices and their normals without rebuilding the surface. */
function poses(p: ReturnType<typeof patch>, targets: (() => void)[]) {
  const base = p.positions.clone();
  const normal = p.g.getAttribute('normal').clone();
  const shapes: BufferAttribute[] = [],
    normals: BufferAttribute[] = [];
  for (const target of targets) {
    target();
    p.update();
    shapes.push(p.positions.clone());
    normals.push(p.g.getAttribute('normal').clone() as BufferAttribute);
  }
  p.g.morphAttributes.position = shapes;
  p.g.morphAttributes.normal = normals;
  p.g.setAttribute('position', base);
  p.g.setAttribute('normal', normal);
  p.mesh.updateMorphTargets();
  return p.mesh.morphTargetInfluences!;
}

function eyes(parent: Group, side: number, map: CanvasTexture, skin: MeshStandardMaterial) {
  const white = new MeshStandardMaterial({
    map,
    color: 0xe8e1dd,
    roughness: 0.43,
    emissiveMap: map,
    emissive: new Color(0x403935),
    vertexColors: true,
  });
  const upper = paint(0x3d211b),
    lower = paint(0x975435),
    crease = paint(0x965736);
  const brow = paint(0x291b18, 0.74);
  const shade = skin.clone();
  shade.color.multiplyScalar(0.95);
  const pieces: ReturnType<typeof patch>[] = [];
  let blink = 0,
    warmth = 0;
  const arch = (u: number) => Math.max(0, sin(u * PI)) ** 0.762;
  const corners = (u: number) => 164.82 + 1.65 * u + 1.76 * u * warmth;
  const upperY = (u: number) => corners(u) + arch(u) * ((1 - blink) * (10.52 - u * 4.12) - 3.25 * blink);
  const lowerY = (u: number) => corners(u) - arch(u) * ((1 - blink) * (6.29 - warmth * 2.26) + 3.25 * blink);
  const at = (u: number) => 17.45 + u * 44.1;
  const cols = 42,
    rows = 13;
  const eye = patch(parent, white, cols, rows, (u, v) => {
    const x = at(u),
      y = mix(lowerY(u), upperY(u), v);
    return [x, y, plane(x, y, warmth) + 0.59 + arch(u) * (1.25 + 2.82 * sin(PI * v) * (1 - blink))];
  });
  colour(eye.g, (x, y) => {
    const u = clamp((x - 17.45) / 44.1);
    return new Color(0xffffff).lerp(new Color(0x806760), 0.91 * gauss(y - upperY(u), 3.34));
  });
  function ribbon(
    mat: Material,
    radius: number,
    path: (u: number, v: number) => number,
    bulge: (u: number, v: number) => number,
  ) {
    const p = patch(parent, mat, cols, radius, (u, v) => {
      const x = at(u),
        y = path(u, v);
      return [x, y, plane(x, y, warmth) + bulge(u, v)];
    });
    pieces.push(p);
  }
  // Blend each lid into the orbital plane. The lash lines follow the aperture all the way down.
  ribbon(
    shade,
    6,
    (u, v) => upperY(u) + v * (1 + arch(u) * (6.5 + blink * 7)),
    (u, v) => 0.69 - v + arch(u) * (1.39 * (1 - v) + 1.04 * sin(v * PI)),
  );
  ribbon(
    skin,
    5,
    (u, v) => lowerY(u) - (1 - v) * (1 + arch(u) * 9.62),
    (u, v) => v - 0.31 + arch(u) * (1.4 * v + 0.64 * sin(v * PI)),
  );
  ribbon(
    upper,
    2,
    (u, v) => upperY(u) + (v - 0.37) * (0.1 + arch(u) * (1.88 + u)),
    (u) => 1.2 + arch(u) * 2.03,
  );
  ribbon(
    lower,
    2,
    (u, v) => lowerY(u) + (v - 0.6) * (0.15 + arch(u) * 0.95),
    (u) => 0.98 + arch(u) * 1.74,
  );
  ribbon(
    crease,
    2,
    (u, v) => upperY(u) + arch(u) * (4.57 + blink * 8.46 + v * 0.62),
    (u) => 0.44 + arch(u) * 1.9,
  );
  const browPatch = patch(parent, brow, 50, 7, (u, v) => {
    u = u * (1.62 - 0.62 * u) * (0.32 + 0.68 * (1 - (1 - u) ** 3));
    const x = 13.09 + 58.9 * u + 0.777 * (v - 0.5) * (1 - u);
    const t = Math.max(0, sin(u * PI));
    const height = 10.42 * t ** 0.338 * (1.4 - 0.911 * u);
    const y =
      192.33 +
      sin(PI * (u - 0.158)) * 4.16 -
      8.01 * u ** 5 +
      (v - 0.5) * height +
      warmth * (side > 0 ? 2.49 : 1.42) * (1 - u) +
      0.64 * side;
    return [x, y, plane(x, y, warmth) + 0.29 + 2.27 * t ** 0.48 * sin(PI * v)];
  });
  brow.vertexColors = true;
  colour(browPatch.g, (x, y) => {
    const end = gauss(x - 13, 4.8) + gauss(x - 72, 6.2);
    const comb = 0.18 * sin(x * 8.35 - y * 0.63) + 0.07 * cos(x * 6 - y * 0.31);
    return new Color(0xffffff).multiplyScalar(1 + 1.9 * end + comb);
  });
  const brows = poses(browPatch, [
    () => {
      warmth = 1;
    },
  ]);
  const weights = [eye, ...pieces].map((p) =>
    poses(p, [
      () => {
        blink = 0;
        warmth = 1;
      },
      () => {
        blink = 1;
        warmth = 0;
      },
      () => {
        blink = 1;
        warmth = 1;
      },
    ]),
  );
  return (closed: number, expression: number, gaze: number) => {
    blink = closed;
    warmth = expression;
    eye.mesh.visible = closed < 0.992;
    brows[0] = warmth;
    for (const w of weights) {
      w[0] = (1 - blink) * warmth;
      w[1] = blink * (1 - warmth);
      w[2] = blink * warmth;
    }
    // The iris stays round behind the moving lids.
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        x = at(u),
        low = lowerY(u),
        high = upperY(u);
      for (let j = 0; j <= rows; j++) {
        const y = mix(low, high, j / rows);
        eye.uv.setXY(j * (cols + 1) + i, 0.5 + ((x - 38.75) * side - gaze * 4.2) / 64, 0.5 + (y - 166.6) / 42.666);
      }
    }
    eye.uv.needsUpdate = true;
  };
}

function lips(parent: Group, skin: MeshStandardMaterial) {
  const lipSurface = skin.clone();
  lipSurface.vertexColors = true;
  lipSurface.roughness = 0.46;
  const seam = paint(0x5f2a20);
  let strength = 0;
  function onMouth(u: number, v: number, part: number): Point {
    const q = 2 * u - 1,
      a = abs(q);
    const width = 34.56 + 5.3 * strength;
    const x = width * q;
    const contour = smileLine(a, strength, Math.sign(q)) - 1.97 * gauss(a - 1, 0.081);
    const fade = (1 - sq(q)) ** 1.13;
    const cupid = 6.05 - 1.73 * gauss(q, 0.12) + 0.81 * gauss(a - 0.214, 0.095);
    let y: number, h: number;
    if (part > 0) {
      y = contour + fade * (0.233 + cupid * v);
      h = 1.97 * (1 - v) + 1.49 * sin(PI * v);
    } else if (part < 0) {
      y = contour - fade * (0.29 + 7.36 * (1 - v));
      h = 1.83 * v + 2.04 * sin(PI * v);
    } else {
      y = contour + (v - 0.5) * (1.27 * fade + 0.52);
      h = 3.14;
    }
    return [x, y, plane(x, y, strength) + h * fade + (part === 0 ? 0.37 : 0.09)];
  }
  const parts = [-1, 0, 1].map((part) => {
    const p = patch(parent, part ? lipSurface : seam, 76, part === 0 ? 2 : 9, (u, v) => onMouth(u, v, part));
    if (part) {
      const tint = new Color(part === 1 ? 0xcca199 : 0xf4c6bb);
      const rgb = new BufferAttribute(new Float32Array(p.uv.count * 3), 3);
      for (let k = 0; k < p.uv.count; k++) {
        const v = p.uv.getY(k),
          q = p.uv.getX(k) * 2 - 1;
        const grade = (1 - (part === 1 ? v : 1 - v) ** 3) * (1 - q ** 8);
        const c = new Color(0xffffff).lerp(tint, grade);
        rgb.setXYZ(k, c.r, c.g, c.b);
      }
      p.g.setAttribute('color', rgb);
    }
    return p;
  });
  const weights = parts.map((p) =>
    poses(p, [
      () => {
        strength = 1;
      },
    ]),
  );
  return (warmth: number) => {
    for (const w of weights) w[0] = warmth;
  };
}

function features(parent: Group, skin: MeshStandardMaterial) {
  const ear = skin.clone();
  ear.color.lerp(new Color(0xb55841), 0.36);
  const hollow = ear.clone();
  hollow.color.multiplyScalar(0.51);
  const nostril = paint(0x692e22);
  patch(parent, nostril, 24, 7, (u, v) => {
    const x = 6.97 + u * 9.33;
    const y = 109.12 + sin(u * PI) ** 0.64 * (0.24 + 2.59 * v) + 0.58 * sin(PI * u) - u * 1.21;
    return [x, y, plane(x, y, 0) + 0.74];
  });
  const pinna = new Group();
  pinna.position.set(96, 132, -4);
  pinna.rotation.y = 0.745;
  pinna.rotation.z = -0.193;
  parent.add(pinna);
  place(pinna, new SphereGeometry(1, 32, 22).scale(19, 34, 9), ear);
  place(pinna, new SphereGeometry(1, 26, 16).scale(12.4, 21, 4.72), hollow, 1, 3, 4.62);
  const helix: Point[] = [
    [-10, 10, 9],
    [-8, 22, 7],
    [-1, 29, 6],
    [9, 28, 6],
    [16, 20, 5],
    [16, 8, 6],
    [13, -5, 6],
    [9, -17, 6],
    [4, -24, 5],
  ];
  line(pinna, ear, 3.78, helix, 37);
  place(pinna, new SphereGeometry(3.8, 12, 8), ear, ...helix[0]);
  line(
    pinna,
    ear,
    2.12,
    [
      [-7, 14, 10],
      [1, 11, 10],
      [5, 6, 11],
      [6, -4, 10],
      [1, -12, 9],
    ],
    23,
  );
  line(
    pinna,
    ear,
    1.83,
    [
      [7, 17, 8],
      [4, 10, 10],
      [5, 6, 11],
    ],
    12,
  );
  place(pinna, new SphereGeometry(1, 18, 12).scale(5, 7, 4), ear, -8, -3, 9);
  place(pinna, new SphereGeometry(1, 20, 14).scale(9, 12, 6), ear, 2, -21, 2.2);
}

interface Lock {
  path: Point[];
  width: number;
  depth: number;
  axis?: Point;
  tint?: number;
}

/** A lock is a swept, fluted oval that narrows to both ends. Its long grooves
 * drift independently, catching different highlights as the head turns. */
function hair(root: Group) {
  const crop = paint(0x191516, 0.58);
  const sweep = paint(0x211a19, 0.5);
  const warm = paint(0x2b201d, 0.49);
  crop.side = sweep.side = warm.side = DoubleSide;
  // Fine directional grooves run from root to tip in each swept lock's own coordinates.
  const fibres = document.createElement('canvas');
  fibres.width = 512;
  fibres.height = 256;
  const brush = fibres.getContext('2d')!;
  brush.fillStyle = '#eaeaea';
  brush.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 256; i++) {
    brush.beginPath();
    const x = i * 2;
    const kink = sin(i * 0.126) * 7;
    brush.moveTo(x, 0);
    brush.bezierCurveTo(x + kink + 6, 88, x - kink, 140, x, 256);
    brush.lineWidth = 1.12 + 0.89 * cos(41 * i);
    brush.strokeStyle = i % 5 === 0 ? 'rgba(51,47,44,.53)' : 'rgba(255,248,239,.4)';
    brush.stroke();
  }
  const map = new CanvasTexture(fibres);
  map.anisotropy = 4;
  for (const mat of [crop, sweep, warm]) {
    mat.map = mat.bumpMap = map;
    mat.bumpScale = 0.183;
  }
  const cap = patch(root, crop, 144, 36, (u, v) => {
    const t = (u - 0.5) * τ;
    const a = abs(t);
    const edge =
      252 -
      27 * gauss(a - 1, 0.32) -
      33 * gauss(a - 1.32, 0.16) -
      101 * clamp((a - 0.91) / 1.12) -
      52 * clamp((a - 1.71) / 1.02);
    const y = mix(edge, 310, v);
    const [r, f, b] = section(mix(edge, 297, v));
    const fade = clamp(v * 10);
    const thickness =
      (6.1 + 6.85 * sin(v * PI)) * (1 - v ** 8) * fade + 2 * (1 - fade) + 0.886 * sin(41 * a + 3 * v) * (1 - v);
    const z = (f + b) / 2 + ((f - b) / 2 + thickness) * cos(t);
    return [(r + thickness) * sin(t), y, z];
  });
  cap.mesh.name = 'Cropped sides';
  function lock({ path, width, depth, axis = [0, 0, 1], tint = 0 }: Lock, seed: number) {
    const curve = new CatmullRomCurve3(path.map((p) => new Vector3(...p)));
    const A = new Vector3(...axis);
    let centre: Vector3,
      normal: Vector3,
      across: Vector3,
      radius = 0;
    const count = path.length * 5;
    patch(root, [sweep, crop, warm][tint], 32, count, (u, v) => {
      if (u === 0) {
        centre = curve.getPoint(v);
        const along = curve.getTangent(v);
        across = new Vector3().crossVectors(along, A).normalize();
        normal = new Vector3().crossVectors(across, along).normalize();
        radius = Math.max(0, sin(v * PI)) ** 0.47 * (1.19 - 0.32 * v);
      }
      const a = τ * u;
      const ripple = 1 + 0.057 * sin(5 * a + 1.66 * sin(v * 5 + seed)) + 0.039 * cos(12 * a - 2 * v);
      const w = width * radius * cos(a) * ripple,
        d = depth * radius * sin(a) * ripple;
      return [
        centre.x + across.x * w + normal.x * d,
        centre.y + across.y * w + normal.y * d,
        centre.z + across.z * w + normal.z * d,
      ];
    });
  }
  const tresses: Lock[] = [
    // Crown to nape.
    {
      path: [
        [34, 249, 65],
        [35, 284, 20],
        [14, 296, -24],
        [-28, 277, -64],
        [-63, 243, -70],
      ],
      width: 46,
      depth: 18,
      axis: [0, 1, -0.16],
    },
    {
      path: [
        [-52, 264, 24],
        [-80, 259, -9],
        [-74, 249, -61],
        [-28, 230, -99],
        [16, 189, -105],
      ],
      width: 28,
      depth: 14,
      axis: [-0.5, 0.6, -0.5],
    },
    {
      path: [
        [47, 259, 50],
        [74, 276, 4],
        [75, 248, -48],
        [42, 226, -93],
        [6, 179, -114],
      ],
      width: 27,
      depth: 15,
      axis: [0.6, 0.75, -0.36],
      tint: 1,
    },
    // Main sweep, from a low side part across the forehead.
    {
      path: [
        [52, 241, 62],
        [29, 293, 64],
        [-12, 303, 52],
        [-63, 283, 41],
        [-91, 237, 17],
        [-99, 201, -19],
      ],
      width: 29,
      depth: 30,
      axis: [0, 0.41, 0.95],
    },
    {
      path: [
        [49, 240, 67],
        [23, 279, 89],
        [-14, 284, 94],
        [-55, 267, 83],
        [-89, 238, 50],
        [-99, 209, 12],
      ],
      width: 24,
      depth: 16,
      tint: 2,
    },
    {
      path: [
        [39, 250, 78],
        [15, 264, 97],
        [-13, 259, 104],
        [-42, 245, 99],
        [-69, 238, 77],
        [-88, 216, 43],
      ],
      width: 16,
      depth: 11,
    },
    {
      path: [
        [-23, 254, 98],
        [-49, 241, 96],
        [-64, 228, 84],
        [-66, 216, 74],
        [-61, 211, 73],
      ],
      width: 5.58,
      depth: 4.87,
      tint: 1,
    },
    {
      path: [
        [38, 251, 73],
        [29, 263, 98],
        [7, 264, 108],
        [-13, 254, 110],
        [-41, 247, 102],
      ],
      width: 5.27,
      depth: 5.8,
      tint: 2,
    },
    {
      path: [
        [-18, 262, 95],
        [-48, 252, 99],
        [-69, 232, 78],
        [-79, 220, 60],
      ],
      width: 9,
      depth: 6.15,
    },
    {
      path: [
        [-5, 276, 99],
        [-27, 272, 108],
        [-60, 253, 92],
        [-86, 233, 62],
        [-101, 216, 24],
      ],
      width: 8.9,
      depth: 6.42,
      tint: 1,
    },
    {
      path: [
        [37, 269, 78],
        [16, 293, 94],
        [-15, 294, 101],
        [-55, 277, 89],
        [-82, 249, 50],
      ],
      width: 11.3,
      depth: 7.18,
    },
    {
      path: [
        [44, 269, 31],
        [5, 298, 23],
        [-42, 295, 3],
        [-73, 261, -39],
        [-81, 245, -43],
      ],
      width: 27,
      depth: 16,
      axis: [0, 0.86, 0.23],
    },
    // Smaller waves sweep back on the opposite temple.
    {
      path: [
        [42, 238, 69],
        [55, 265, 75],
        [80, 260, 59],
        [97, 230, 26],
        [99, 199, -13],
      ],
      width: 22,
      depth: 21,
      axis: [0.57, 0.12, 0.86],
    },
    {
      path: [
        [47, 243, 65],
        [57, 250, 84],
        [81, 241, 66],
        [98, 218, 36],
        [98, 188, 12],
      ],
      width: 13,
      depth: 11,
      axis: [0.52, 0, 0.85],
      tint: 1,
    },
  ];
  for (const side of [-1, 1]) {
    const axis: Point = [side, 0, 0.31];
    tresses.push({
      path: [
        [side * 41, 265, 3],
        [side * 69, 265, 13],
        [side * 89, 239, 0],
        [side * 90, 224, -44],
        [side * 77, 193, -74],
      ],
      axis: [side * 0.887, 0.48, -0.16],
      width: 26,
      depth: 17,
      tint: 1,
    });
    tresses.push(
      {
        path: [
          [side * 74, 243, 49],
          [side * 93, 218, 47],
          [side * 99, 185, 29],
          [side * 96, 147, 22],
        ],
        axis,
        width: 15,
        depth: 7,
        tint: 1,
      },
      {
        path: [
          [side * 86, 239, 38],
          [side * 99, 226, 14],
          [side * 105, 195, -22],
          [side * 90, 160, -54],
        ],
        axis,
        width: 17,
        depth: 7,
      },
    );
  }
  tresses.forEach(lock);
}

/** Fine panto frames, fitted to the temples and the bridge of the nose. */
function spectacles(root: Group) {
  const brass = new MeshStandardMaterial({ color: 0xf3bc6d, metalness: 0.78, roughness: 0.24 });
  const bronze = new MeshStandardMaterial({ color: 0x744425, metalness: 0.67, roughness: 0.3 });
  const horn = paint(0x362120, 0.29);
  const silica = new MeshStandardMaterial({
    color: 0xb7e1f4,
    opacity: 0.046,
    transparent: true,
    roughness: 0.19,
    depthWrite: false,
  });
  const ringPoint = (t: number): Point => {
    const dx = cos(t),
      dy = sin(t);
    const x = 43.1 + 32.35 * dx * (1 + 0.087 * dy);
    const y = 161.08 + (dy > 0 ? 24.62 : 28.85) * dy + 0.759 * dx;
    return [x, y, 110.12 - 9.3 * dx - 2.63 * sq(dx) + 1.7 * dy];
  };
  for (const side of [-1, 1]) {
    const frame = new Group();
    frame.scale.x = side;
    root.add(frame);
    const points = Array.from({ length: 64 }, (_, i) => new Vector3(...ringPoint((i * τ) / 64)));
    const arc = new CatmullRomCurve3(points, true);
    place(frame, new TubeGeometry(arc, 90, 1.19, 8, true), brass);
    line(
      frame,
      bronze,
      1.49,
      Array.from({ length: 33 }, (_, i) => ringPoint((i / 32) * PI)),
      51,
    );
    const lens = patch(frame, silica, 64, 4, (u, v) => {
      const [x, y, z] = ringPoint(-u * τ);
      return [mix(43.1, x, v), mix(161.08, y, v), mix(112, z, v)];
    });
    lens.mesh.castShadow = false;
    line(
      frame,
      brass,
      0.954,
      [
        [11.2, 160, 116],
        [11.4, 157, 112],
        [9.7, 153, 104],
      ],
      12,
    );
    place(frame, new SphereGeometry(1, 14, 10).scale(1.53, 5.61, 3.69), bronze, 9.7, 151, 103.2).rotation.z = 0.32;
    line(
      frame,
      bronze,
      1.62,
      [
        [74, 168, 99],
        [82, 169, 96],
        [87, 167, 82],
      ],
      15,
    );
    line(
      frame,
      brass,
      1.31,
      [
        [85.6, 167.1, 87],
        [92, 165, 65],
        [100, 165, 37],
        [104, 166.7, 13],
      ],
      24,
    );
    line(
      frame,
      horn,
      2.15,
      [
        [101, 165, 34],
        [104.3, 166.7, 14],
        [104, 167, -4],
        [100, 153, -22],
      ],
      19,
    );
    place(frame, new SphereGeometry(1, 12, 8).scale(3.9, 2.46, 1.97), bronze, 78, 169, 97);
    place(frame, new SphereGeometry(1.47, 12, 8), brass, 78, 169.3, 98.7);
    place(frame, new SphereGeometry(2.04, 12, 8), brass, 86, 167.1, 86);
  }
  line(
    root,
    brass,
    1.474,
    [
      [-11.81, 170, 116.04],
      [-8.61, 172.68, 117.4],
      [0, 174.61, 119],
      [8.61, 172.68, 117.4],
      [11.81, 170, 116.04],
    ],
    31,
  );
}

export function luca() {
  const anchor = new Group();
  const root = new Group();
  anchor.name = 'Luca';
  root.scale.setScalar(0.001);
  anchor.add(root);
  const skin = paint(0xad704d, 0.673);
  const mouth = lips(root, skin);
  const cheeks = sculpt(root, skin);
  const map = eyeMap();
  const look = [-1, 1].map((side) => {
    const g = new Group();
    g.scale.x = side;
    root.add(g);
    features(g, skin);
    return eyes(g, side, map, skin);
  });
  hair(root);
  spectacles(root);
  function express(blink: number, warmth: number, gaze: number) {
    cheeks(warmth);
    mouth(warmth);
    for (const eye of look) eye(blink, warmth, gaze);
  }
  express(0, 0, 0);
  return { root: anchor, skin, express };
}
