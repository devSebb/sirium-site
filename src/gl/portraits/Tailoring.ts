import {
  BufferGeometry,
  CatmullRomCurve3,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Material,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Style = 'adrian' | 'luca' | 'cael';
// Pattern dimensions are in millimetres. The second coordinate is the drop
// measured down from the base of the skull.
type Point = [x: number, drop: number, front: number];
type Surface = (across: number, down: number) => Point;
const { PI, sin, cos, abs, max, min, pow, exp } = Math;
const tau = 2 * PI;
const sides = [-1, 1];
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const bell = (t: number) => exp(-t * t);
const unit = (t: number) => max(0, min(1, t));

// Smoothly sample a pattern at any drop. Darts, facings and pockets follow the
// very same surface as the cloth under them, including the turn of the chest.
function pattern(rows: number[][]) {
  return (d: number) => {
    let i = 0;
    while (i < rows.length - 2 && d > rows[i + 1][0]) i++;
    const p = rows[max(0, i - 1)],
      a = rows[i],
      b = rows[i + 1],
      q = rows[min(rows.length - 1, i + 2)];
    const span = b[0] - a[0],
      u = unit((d - a[0]) / span);
    const values = [];
    for (let k = 1; k < a.length; k++) {
      const l = (span * (b[k] - p[k])) / (b[0] - p[0]);
      const r = (span * (q[k] - a[k])) / (q[0] - a[0]);
      values.push(lerp(a[k], b[k], u * u * (3 - 2 * u)) + u * (1 - u) * (l * (1 - u) - r * u));
    }
    return values;
  };
}

const chest = pattern([
  // Drop, half width, front and back depth.
  [37, 68, 52, 88],
  [53, 78, 57, 95],
  [69, 106, 62, 101],
  [91, 164, 73, 109],
  [111, 233, 84, 117],
  [126, 258, 93, 123],
  [166, 269, 111, 135],
  [223, 252, 132, 142],
  [283, 232, 142, 144],
  [351, 220, 138, 141],
  [458, 197, 124, 128],
  [533, 190, 123, 119],
  [630, 199, 130, 113],
]);
const arm = pattern([
  // Drop, centre, half width, depth, forward pitch.
  [112, 230, 2, 2, -11],
  [118, 237, 23, 33, -12],
  [132, 247, 42, 61, -12],
  [158, 253, 56, 83, -13],
  [201, 256, 65, 101, -13],
  [246, 260, 69, 104, -14],
  [300, 265, 67, 97, -13],
  [374, 270, 59, 87, -16],
  [427, 271, 55, 84, -17],
  [486, 274, 56, 83, -15],
  [521, 278, 56, 84, -5],
  [563, 280, 61, 88, 5],
  [630, 278, 65, 92, 25],
]);

function front(x: number, d: number) {
  const [w, f, b] = chest(d);
  const section = pow(max(0, 1 - pow(abs(x) / w, 2.38)), 1 / 2.38);
  const underarm = bell((abs(x) - 196) / 45) * bell((d - 266) / 97);
  const seam = bell((abs(x) - 121 + 0.075 * (d - 280)) / 5) * bell((d - 393) / 124);
  const tension = sin(0.17 * (d - 0.56 * abs(x))) * bell((d - 455 - 0.48 * abs(x)) / 69);
  return (
    (f - b + (f + b) * section) * 0.5 - seam * 1.1 + 2.6 * underarm * sin(0.091 * d - 0.072 * abs(x)) + 1.4 * tension
  );
}

function textile(knit: boolean, stripe = false) {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  // Interlaced twill; the rib knit has alternating raised and recessed wales.
  for (let x = 0; x < n; x++)
    for (let y = 0; y < n; y++) {
      const i = 4 * (y * n + x);
      const thread = cos((PI * x) / 2) * cos((PI * y) / 2);
      const rib = cos((x * PI) / 8);
      const yarn = knit
        ? 204 + 32 * rib + 12 * thread + 6 * cos((y * PI) / 4 + rib * PI)
        : 234 + 10 * thread + 10 * sin(((x + y) * PI) / 4);
      const tone = stripe ? yarn - 26 + 42 * bell(((x % 32) - 15) / 1.63) : yarn;
      data[i] = data[i + 1] = data[i + 2] = min(255, tone);
      data[i + 3] = 255;
    }
  const map = new DataTexture(data, n, n);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function tailor(style: Style, skin: Material): Group {
  const root = new Group();
  root.name = style + ' / tailoring';
  const adrian = style === 'adrian',
    luca = style === 'luca';
  const pieces = new Map<Material, BufferGeometry[]>();
  const twill = textile(false);
  const wool = (color: number, roughness = 0.8, map = twill) =>
    new MeshStandardMaterial({
      color,
      roughness,
      map,
      bumpMap: map,
      bumpScale: luca && map !== twill ? 0.0011 : 0.00036,
      side: DoubleSide,
      vertexColors: true,
    });
  const metal = (color: number, metalness = 0.78, roughness = 0.29) =>
    new MeshStandardMaterial({ color, metalness, roughness, side: DoubleSide, vertexColors: true });
  const coat = wool(adrian ? 0x1a2c45 : luca ? 0xd9cbb4 : 0x141c23, 0.82, adrian ? textile(false, true) : twill);
  const facing = wool(adrian ? 0x24354c : luca ? 0xe9dcc9 : 0x232f39, 0.615);
  const seam = wool(adrian ? 0x0b1120 : luca ? 0x91816a : 0x080e13);
  const thread = wool(adrian ? 0x516074 : luca ? 0xf5eddf : 0x516064);
  const shirt = wool(adrian ? 0xf1e6d0 : luca ? 0x114443 : 0x182728, 0.71, luca ? textile(true) : twill);
  const gold = metal(0xedbd73);
  const rim = metal(0xffdfa1, 0.66, 0.24);
  const black = metal(0x101c25, 0.3, 0.31);
  const jewel = new MeshStandardMaterial({
    color: 0x0c7461,
    roughness: 0.19,
    metalness: 0.25,
    emissive: 0x63ffdd,
    emissiveIntensity: style === 'cael' ? 1.5 : 0.18,
    vertexColors: true,
  });

  // A single draw for each finish, including the stitching, piping and hardware.
  function put(m: Material, g: BufferGeometry) {
    if (!g.getAttribute('color')) {
      const data = new Float32Array(g.getAttribute('position').count * 3);
      data.fill(1);
      g.setAttribute('color', new Float32BufferAttribute(data, 3));
    }
    const list = pieces.get(m) ?? [];
    list.push(g);
    pieces.set(m, list);
  }

  function cut(
    m: Material,
    cols: number,
    rows: number,
    sample: Surface,
    shadow?: (u: number, v: number, p: Point) => number,
    flip = false,
  ) {
    const pos: number[] = [],
      uv: number[] = [],
      tint: number[] = [],
      triangles: number[] = [];
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= cols; x++) {
        const u = x / cols,
          v = y / rows;
        const p = sample(u, v);
        const shade = shadow?.(u, v, p) ?? 1;
        pos.push(p[0], -p[1], p[2]);
        tint.push(shade, shade, shade);
        uv.push(p[0] / 47, p[1] / 47);
        if (x && y) {
          const j = y * (cols + 1) + x;
          const a = j - cols - 2,
            b = j - cols - 1,
            c = j - 1;
          if (flip) triangles.push(a, b, c, b, j, c);
          else triangles.push(a, c, b, b, c, j);
        }
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(tint, 3));
    g.setIndex(triangles);
    g.computeVertexNormals();
    put(m, g);
  }

  function line(m: Material, radius: number, points: Point[], closed = false) {
    const path = new CatmullRomCurve3(
      points.map(([x, d, z]) => new Vector3(x, -d, z)),
      closed,
    );
    put(m, new TubeGeometry(path, max(4, Math.round(points.length * 1.25)), radius, 5, closed));
  }
  function trace(m: Material, r: number, fn: (t: number) => Point, n = 13, closed = false) {
    line(
      m,
      r,
      Array.from({ length: n + (closed ? 0 : 1) }, (_, i) => fn(i / n)),
      closed,
    );
  }
  function bead(m: Material, [x, d, z]: Point, w: number, h = w, f = w) {
    put(m, new SphereGeometry(1, 14, 9).scale(w, h, f).translate(x, -d, z));
  }

  // Horizontal sections of the neck and collars. The back stands higher than
  // the front so the chin stays clear when the wearer looks down.
  function band(
    m: Material,
    top: number,
    dip: number,
    base: number,
    w: number,
    r: number,
    flare: number,
    offset = -12,
  ) {
    const surface: Surface = (u, v) => {
      const a = tau * u,
        c = cos(a);
      const d = lerp(top + dip * pow(0.5 + 0.5 * c, 1.7), base, v);
      const shape = flare * v * v;
      return [(w + shape) * sin(a), d, offset + (r + shape) * c];
    };
    cut(m, 56, 12, surface, (_u, v) => 0.86 + 0.14 * sin(v * PI));
    rollIn(m, surface);
    return surface;
  }
  function rollIn(m: Material, outer: Surface) {
    cut(
      m,
      56,
      5,
      (u, t) => {
        const [x, d, z] = outer(u, 0);
        const arch = sin(PI * t);
        return [x * (1 - 0.26 * t), d - 3 * arch + 3 * t, z - (z + 12) * 0.26 * t];
      },
      (_u, t) => 0.91 - 0.55 * t,
    );
  }

  const throat = pattern([
    [-95, 60, 64, -13],
    [-42, 63, 68, -13],
    [-8, 63, 65, -12],
    [36, 65, 67, -10],
    [66, 69, 67, -9],
    [130, 94, 78, -8],
  ]);
  const neckSkin = skin.clone();
  neckSkin.vertexColors = true;
  cut(
    neckSkin,
    48,
    22,
    (u, v) => {
      const d = lerp(-95, 130, v),
        a = (u - 0.5) * tau;
      const [w, r, z] = throat(d);
      const tendon = 2.2 * bell((abs(a) - 0.73 + d * 0.005) / 0.12) * bell((d - 12) / 51);
      const larynx = 3 * bell(a / 0.28) * bell((d - 15) / 14);
      return [(w + tendon) * sin(a), d, z + (r + tendon) * cos(a) + larynx];
    },
    (_, v) => 0.295 + 0.58 * bell((v - 0.59) / 0.118),
  );

  cut(
    coat,
    72,
    50,
    (u, v) => {
      const d = 37 + v * 593,
        [w, f, b] = chest(d);
      const a = (u - 0.5) * tau,
        x = w * sin(a);
      return [x, d, cos(a) > 0 ? front(x, d) : f - b - front(x, d)];
    },
    (_, __, [x, d]) => {
      const armhole = bell((abs(x) - 212) / 24) * bell((d - 255) / 109);
      const shade = bell(x / (luca ? 153 : 134)) * bell((d - 100) / 154);
      const underRoll =
        bell((abs(x) - (luca ? 143 : 161) + (d - 168) * (luca ? 0.19 : 0.467)) / 17) * bell((d - 238) / 119);
      return 1 - 0.49 * armhole - 0.32 * shade - 0.29 * underRoll;
    },
  );

  for (const side of sides) {
    const sleeve: Surface = (u, v) => {
      const a = (u - 0.5) * tau,
        d = 112 + 518 * v;
      const [cx, w, r, z] = arm(d);
      const elbow = bell((d - 516 - 26 * sin(a)) / 52);
      const wrinkle =
        elbow * (2.8 * sin(d * 0.15 + 2.9 * sin(a)) + 1.4 * cos(d * 0.24 + 4 * sin(a))) +
        2.3 * bell((d - 244) / 80) * sin(6 * a + 0.025 * d) +
        2.7 * bell((d - 296) / 82) * sin(d * 0.097 + 3.2 * a) * bell((a + 0.76) / 0.58);
      return [side * (cx + (w + wrinkle) * sin(a)), d, z + (r + wrinkle) * cos(a)];
    };
    cut(coat, 32, 44, sleeve, (u, v) => 1 - 0.49 * bell((u - 0.28) / 0.103) * bell((v - 0.34) / 0.34), side < 0);
    trace(seam, 0.79, (t) => sleeve(0.764 - 0.036 * t, t), 30);
    trace(thread, 0.39, (t) => sleeve(0.756 - 0.036 * t, t), 30);
  }

  // Raised facings are cut as ruled strips. The roll lifts off the chest,
  // folding back into its seam on either side.
  function panel(m: Material, side: number, rows: number[][], lift: number, roll: number, count = 32) {
    const width = pattern(rows);
    const sample: Surface = (u, v) => {
      const d = lerp(rows[0][0], rows[rows.length - 1][0], v);
      const [a, b, extra = 0] = width(d);
      const x = side * lerp(a, b, u);
      return [x, d, front(x, d) + lift + extra + roll * sin(PI * u)];
    };
    cut(
      m,
      m === shirt && luca ? 18 : 10,
      count,
      sample,
      (u, v, [x, d]) => {
        const hem = 0.76 + 0.24 * pow(max(0, sin(PI * u)), 0.33) - 0.09 * (1 - v);
        if (m !== shirt || lift > 4) return hem;
        if (luca) return hem - 0.37 * bell((d - 86) / 11);
        const wing = bell((abs(x) - 0.57 * d + 17) / 13) * bell((d - 109) / 34);
        const tie = bell((abs(x) - 18) / 8) * bell((d - 157) / 95);
        return hem - 0.36 * wing - 0.23 * tie - 0.093;
      },
      side < 0,
    );
    for (const edge of [0, 1])
      cut(
        m,
        1,
        count,
        (u, v) => {
          const [x, d, z] = sample(edge, v);
          return [x, d, lerp(z, front(x, d) - 1, u)];
        },
        () => 0.47,
      );
    return sample;
  }

  // Pin in the shape of Sirium's stepped portal, laid tangent to the lapel.
  function pin(x: number, d: number, z: number, scale: number, lit = false) {
    const slope = (front(x + 1, d) - front(x - 1, d)) * 0.38;
    const pt = (a: number, b: number, h: number): Point => [x + a * scale, d + b * scale, z + (a * slope + h) * scale];
    bead(black, pt(0, 0, 0), 13 * scale, 13 * scale, 2.3 * scale);
    trace(gold, 0.9 * scale, (t) => pt(13 * cos(t * tau), 13 * sin(t * tau), 1.7), 32, true);
    for (const r of [4.25, 6.58]) {
      trace(r > 5 ? rim : gold, 0.82 * scale, (t) => pt(-r * cos(PI * t), -2 - r * sin(PI * t), 3.1), 15);
      for (const s of sides) line(r > 5 ? rim : gold, 0.82 * scale, [pt(r * s, -2, 3.1), pt(r * s, 3.14, 3.1)]);
    }
    for (let i = 0; i < 3; i++)
      line(i === 1 ? rim : gold, 0.65 * scale, [pt(-5.2 - i, 4.25 + i * 2, 3.1), pt(5.2 + i, 4.25 + i * 2, 3.1)]);
    bead(lit ? jewel : rim, pt(0, -1, 3.3), 1.51 * scale);
  }

  function lapels() {
    const open = luca;
    // The undercollar is rolled right around the nape. Its two ends dive
    // through the cloth into the notch instead of meeting at a square edge.
    const stand: Surface = (u, v) => {
      const a = lerp(1.02, tau - 1.02, u);
      const c = cos(a);
      return [(79 + v * 37) * sin(a), 8 + 35 * (1 + c) * 0.5 + v * 70, -15 + (85 + v * 28) * c];
    };
    cut(facing, 48, 10, stand, (_u, v) => 1 - 0.35 * v);
    trace(thread, 0.65, (t) => stand(t, 0.049), 43);
    for (const s of sides) {
      // Keep the gorge continuous so there is no split when seen in profile.
      const lapel = panel(
        facing,
        s,
        open
          ? [
              [31, 64, 65, -8],
              [51, 69, 76, 4],
              [72, 72, 97, 2],
              [99, 77, 128, 1],
              [108, 79, 135, 0],
              [111, 79, 134, 0],
              [124, 80, 114, 0],
              [126, 80, 114, 0],
              [145, 82, 154, 0],
              [147, 82, 154, 0],
              [185, 88, 145, 1],
              [257, 91, 129, 0],
              [376, 94, 111, 0],
              [504, 95, 99, 0],
              [630, 100, 104, 0],
            ]
          : [
              [31, 62, 63, -4],
              [51, 64, 76, 4],
              [72, 67, 98, 2],
              [94, 72, 125, 1],
              [109, 74, 144, 1],
              [111, 74, 143, 1],
              [122, 73, 119, 0],
              [124, 73, 119, 0],
              [142, 69, 163, 0],
              [144, 69, 163, 0],
              [182, 63, 145, 1],
              [247, 52, 116, 1],
              [339, 31, 73, 0],
              [418, 7, 27, 0],
              [465, -7, -5, 0],
            ],
        12.3,
        6.1,
        open ? 130 : 109,
      );
      const at = (u: number, d: number) => lapel(u, (d - 31) / (open ? 599 : 434));
      trace(seam, 0.93, (t) => lapel(1, t), 126);
      trace(thread, 0.55, (t) => lapel(0.937, t), 126);
      trace(open ? seam : gold, open ? 1.12 : 0.79, (t) => lapel(0.01, t), 42);
      trace(seam, 0.97, (t) => at(t, lerp(103, open ? 125 : 123, t)));
      trace(thread, 0.48, (t) => at(t, lerp(106, open ? 128 : 126, t)));
      const anchor = at(open ? 0.475 : 0.56, open ? 183 : 174);
      if (s === 1) {
        const [x, d, z] = anchor;
        pin(x, d, z + 3.5, open ? 0.85 : 1, true);
      } else if (!open) {
        const [x, d, z] = anchor;
        line(seam, 1.54, [
          [x - 14, d - 4, z - 3],
          [x, d, z + 0.45],
          [x + 13, d + 4, z + 4],
        ]);
        line(thread, 0.45, [
          [x - 14, d - 2, z - 3],
          [x, d + 2, z + 0.45],
          [x + 13, d + 6, z + 4],
        ]);
      }
      trace(seam, 0.53, (t) => {
        const d = 280 + 310 * t,
          x = s * (121 - 0.075 * (d - 280));
        return [x, d, front(x, d) + 0.65];
      });
    }
  }

  function breastPocket(square: boolean) {
    const at = (u: number, v: number, height: number): Point => {
      const x = 120 + u * 88,
        d = 262 - 14 * u + v;
      return [x, d, front(x, d) + height];
    };
    cut(seam, 20, 3, (u, v) => at(u, -3 + v * 15, 2));
    if (square) {
      // Three overlapping handkerchief folds, caught by the welt.
      for (const [from, to, peak, h, rise] of [
        [0.33, 0.98, 0.72, 24, 3.4],
        [0.09, 0.64, 0.16, 16, 4.1],
        [0.24, 0.83, 0.45, 21, 5.2],
      ]) {
        cut(
          shirt,
          13,
          7,
          (u, v) => {
            const x = lerp(from, to, u),
              top = -h * (x < peak ? (x - from) / (peak - from) : (to - x) / (to - peak));
            return at(x, lerp(top - 2, 6, v), rise + 0.89 * sin(u * 2 * PI));
          },
          (u, v) => 0.84 + 0.13 * sin(PI * u) - 0.18 * v,
        );
      }
    } else {
      trace(gold, 2.12, (v) => at(0.76, -21 + v * 31, 5));
      trace(black, 1.23, (v) => at(0.83, -18 + v * 28, 5));
      bead(rim, at(0.76, -21, 5), 2.28, 1.16, 2.28);
    }
    cut(coat, 20, 6, (u, v) => at(u, v * 13, 6 + sin(v * PI)));
    trace(thread, 0.53, (t) => at(t, 2, 6.79));
    trace(seam, 0.89, (t) => at(t, 13, 5));
  }

  if (adrian) {
    const silk = wool(0x0c4045, 0.46);
    const waistcoat = wool(0x36465a, 0.71);
    band(shirt, 5, 51, 98, 69, 75, 7);
    panel(
      shirt,
      1,
      [
        [48, -43, 43],
        [72, -69, 69],
        [145, -90, 90],
        [257, -70, 70],
        [336, -4, 4],
      ],
      3,
      1.6,
    );
    for (const s of sides) {
      // Turn-down collar points bow away from the knot.
      const collar = panel(
        shirt,
        s,
        [
          [20, 58, 59, 4],
          [36, 41, 68, 5],
          [56, 23, 70, 5],
          [68, 18, 70, 4],
          [96, 34, 66, 2],
          [135, 57, 58, 0],
        ],
        10,
        5.2,
        32,
      );
      trace(shirt, 0.82, (t) => collar(0.022, t), 23);
      trace(shirt, 0.78, (t) => collar(0.976, t), 23);
      const vest = panel(
        waistcoat,
        s,
        [
          [115, 75, 81],
          [150, 64, 76],
          [220, 44, 66],
          [298, 16, 55],
          [337, 0.5, 45],
          [410, 0.5, 25],
          [466, 0.5, 3],
        ],
        9.9,
        1.25,
      );
      trace(seam, 0.99, (t) => vest(0, t));
      trace(thread, 0.47, (t) => vest(0.091, t));
    }
    // A four-in-hand knot. A shallow central hollow flows into the silk blade.
    const blade: Surface = (u, v) => {
      const d = 96 + 234 * v;
      const x = (u * 2 - 1) * (13 + min(18, v * 25));
      const pleat = 4.3 * bell((u - 0.49) / 0.138) * bell((v - 0.097) / 0.108);
      return [x, d, front(x, d) + 6.4 + (6 - 4 * v) * sin(PI * u) - pleat - 2.7 * unit((d - 229) / 89)];
    };
    cut(
      silk,
      20,
      34,
      blade,
      (u, v) => 0.68 + 0.3 * sin(PI * u) - 0.14 * bell((u - 0.5) / 0.13) * bell((v - 0.1) / 0.1),
    );
    for (let k = 0; k < 7; k++) {
      for (const offset of [0, 0.012]) {
        trace(offset ? thread : gold, offset ? 0.44 : 0.62, (u) => blade(u, 0.115 + k * 0.117 + offset - u * 0.068));
      }
    }
    const knot = panel(
      silk,
      1,
      [
        [62, -12, 14, 0],
        [67, -23, 24, 1],
        [77, -23, 22, 4],
        [97, -16, 15, 2],
        [104, -11, 12, 0],
      ],
      13,
      9,
      18,
    );
    trace(silk, 1.31, (u) => knot(u, 0.87 - 0.5 * u));
    trace(gold, 1.9, (t) => {
      const x = lerp(-28, 19, t);
      return [x, 210, front(x, 210) + 14 + sin(t * PI)];
    });
    bead(rim, [14, 210, front(14, 210) + 15], 1.65);
    for (const d of [355, 410, 467, 544]) {
      const z = front(0, d) + 12;
      bead(black, [0, d, z], 8, 8, 3.4);
      trace(gold, 0.78, (t) => [7.5 * cos(t * tau), d + 7.5 * sin(t * tau), z + 1.35], 24, true);
      for (const s of sides) bead(rim, [2 * s, d, z + 3.5], 0.73);
    }
    lapels();
    breastPocket(true);
  } else if (luca) {
    panel(
      shirt,
      1,
      [
        [43, -68, 68, 3.2],
        [82, -86, 86, 0.3],
        [200, -103, 103, 0],
        [425, -104, 104, 0],
        [630, -106, 106, 0],
      ],
      3,
      1.1,
      64,
    );
    const neck: Surface = (u, v) => {
      const a = tau * u,
        c = cos(a);
      const d = 25 + 8 * c + v * 57 + 1.45 * sin(3 * a + v);
      const fold = 2 * sin(2 * PI * v + 1.17 * sin(a)) + 1.1 * sin(PI * v * 5 + a) + 0.54 * cos(81 * a);
      // Flare the bottom of the rolled neck onto the chest. A simple
      // cylinder would disappear into the front of the knit at the sides.
      const x = (73 + fold + 9 * v * v) * sin(a);
      const wrap = unit((v - 0.32) / 0.62) * unit((c - 0.12) / 0.46);
      const z = -9 + (80 + fold + 6 * v) * c;
      const lip = 2.4 + 8 * bell((v - 0.81) / 0.165);
      return [x, d, lerp(z, front(x, d) + lip, wrap * wrap * (3 - 2 * wrap))];
    };
    cut(shirt, 138, 20, neck, (_u, v) => 0.83 + 0.17 * sin(v * PI) - 0.22 * bell((v - 1) / 0.13));
    rollIn(shirt, neck);
    for (const v of [0.016, 0.068]) trace(shirt, v === 0.068 ? 0.69 : 2.36, (t) => neck(t, v), 68, true);
    lapels();
    breastPocket(false);
  } else {
    const champagne = wool(0xd6be91, 0.56);
    const high = band(facing, 9, 32, 103, 75, 78, 13);
    for (const [v, m, r] of [
      [0.018, gold, 2.1],
      [0.12, rim, 0.78],
      [0.76, gold, 0.93],
      [0.85, jewel, 0.71],
    ] as const)
      trace(m, r, (t) => high(t, v), 64, true);
    for (const s of sides) {
      const placket = panel(
        facing,
        s,
        [
          [41, 1, 51],
          [78, 1, 94],
          [118, 2, 117],
          [204, 2, 151],
          [293, 2, 154],
          [630, 2, 138],
        ],
        5,
        4,
      );
      trace(gold, 1.34, (t) => placket(0.012, t));
      trace(seam, 1.28, (t) => placket(0.98, t));
      trace(thread, 0.52, (t) => placket(0.94, t));
    }
    // A diagonal mantle. Each fold has a broad illuminated face and a
    // narrow trough; the fixed clasp draws them together over one clavicle.
    const drape: Surface = (u, t) => {
      // Start behind the clavicle. Carry the pleats right over the shoulder
      // and tuck the far end behind the opposite sleeve.
      const v = (t - 0.13) / 0.87;
      const start = 63 + 65 * u;
      const d = lerp(start, 610, max(0, v));
      const x0 = -73 - 139 * u;
      const raw = x0 + (d - start) * (0.74 + 0.125 * u) + 16 * sin(v * PI) * v;
      const width = chest(d)[0] - 1;
      const x = width - 12 * Math.log1p(exp((width - raw) / 12));
      const wave = u * 3 + 0.12 * sin(v * PI) * (1.1 - u);
      const ripple = 0.5 + 0.5 * cos(2 * PI * wave);
      const z =
        front(x, d) + 12 + (14 + 7 * sin(v * PI)) * pow(ripple, 0.61) + 1.9 * sin(PI * wave * 6) - max(0, raw - width);
      if (t < 0.13) {
        const a = PI * (1 - t / 0.13);
        return [x - 9 * sin(a), d - (26 + 5 * ripple) * sin(a), lerp(z, -97, 0.5 - 0.5 * cos(a))];
      }
      return [x, d, z];
    };
    cut(champagne, 46, 69, drape, (u, v) => 0.7 + 0.24 * cos(u * PI * 6) - 0.18 * bell((v - 0.21) / 0.1), true);
    for (const u of [0, 0.043, 0.087, 0.94, 0.987])
      trace(u === 0.043 ? jewel : gold, u === 0 ? 2.01 : 1.16, (t) => drape(u, t), 68);
    for (const side of [0, 1]) {
      cut(
        champagne,
        3,
        67,
        (u, v) => {
          const [x, d, z] = drape(side, v);
          return [x, d + 3 * u, z - 16 * u];
        },
        () => 0.42,
      );
    }
    const x = -108,
      d = 140,
      z = front(x, d) + 34;
    bead(gold, [x, d, z + 1], 29, 29, 5);
    bead(black, [x, d, z + 4], 25, 25, 4);
    trace(rim, 1.22, (t) => [x + 27.6 * cos(t * tau), d + 27.6 * sin(t * tau), z + 4.8], 40, true);
    trace(jewel, 0.86, (t) => [x + 23.3 * cos(t * tau), d + 23.3 * sin(t * tau), z + 6.46], 36, true);
    pin(x, d, z + 8, 1.38, true);
    // Slim paired piping picks up the collar on the free shoulder.
    for (const y of [0, 6])
      trace(y ? gold : rim, y ? 0.7 : 1.09, (t) => {
        const x = 81 + 147 * t,
          d = 69 + t * 57 + y;
        return [x, d, front(x, d) + 2.25];
      });
    for (let i = 0; i < 3; i++) {
      const x = 159 + i * 5;
      trace(i === 0 ? jewel : gold, i === 0 ? 1.05 : 0.62, (t) => {
        const d = 191 + 31 * t - i * 5;
        return [x, d, front(x, d) + 1.5];
      });
    }
  }

  for (const [material, geos] of pieces) {
    const merged = mergeGeometries(geos);
    merged.scale(0.001, 0.001, 0.001);
    root.add(new Mesh(merged, material));
    for (const piece of geos) piece.dispose();
  }
  return root;
}
