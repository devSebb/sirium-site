import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, InstancedMesh, MathUtils, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector3, Vector4, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MOODS, TONE, glow, type Candidate, type Frame, type Mood } from '../kit';

/**
 * Aperture kneels on the terrace and sends out one working star at a time.
 *
 * The head is a true four-ring gimbal: each hoop is carried by the pins of the one outside it, so the
 * rings can cross freely, or fold into one flat halo for walking. The legs and arms are solved from
 * their contacts. The coat was draped by a cloth solver over this skeleton: standing, halfway and
 * kneeling. The three drapes below are blended on the GPU and pushed clear of the moving legs.
 */

const { smoothstep, lerp, damp, clamp } = MathUtils;
const { sin, cos, PI, max, min, abs, sqrt, hypot } = Math;
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const THIGH = .48, SHIN = .52, UPPER = .32, FORE = .285;
/** The figure is modelled a little large. This brings the halo under 1.85 m when it stands. */
const SCALE = .95;
/** Where the kneeling body points: three-quarters to the right, as in the portrait. */
const BEARING = .82;
const BRONZE = new Color(0x4b3427), DEEP = new Color(0x271b16), GOLD = new Color(0xc79a57), PALE = new Color(0xe6c17c);

type Tint = Color | ((t: number, a: number) => Color);
type Radius = number | ((t: number, a: number) => number);

/** A closed organic form swept along a path. Radius may vary along it and around it. */
function sweep(path: Vector3[], radius: Radius, tint: Tint, segs = 14, around = 12): BufferGeometry {
  const curve = new CatmullRomCurve3(path);
  const frames = curve.computeFrenetFrames(segs, false);
  // One steady frame: +Z leads (+Y on a part that runs forward), so an angle always means the same side of a limb.
  const position: number[] = [], colour: number[] = [], index: number[] = [];
  const p = v3(), side = v3(), front = v3(), w = around + 1;
  const run = v3().subVectors(path[path.length - 1], path[0]).normalize(), lead = abs(run.z) > .8 ? v3(0, 1, 0) : v3(0, 0, 1);
  for (let i = -1; i <= segs + 1; i++) {
    const k = clamp(i, 0, segs), t = k / segs, end = i < 0 || i > segs;
    curve.getPoint(t, p);
    const tangent = frames.tangents[k];
    side.crossVectors(tangent, lead).normalize();
    front.crossVectors(side, tangent).normalize();
    for (let j = 0; j <= around; j++) {
      const a = j / around * PI * 2;
      const r = end ? 0 : typeof radius === 'number' ? radius : radius(t, a);
      const c = tint instanceof Color ? tint : tint(t, a);
      position.push(p.x + r * (side.x * sin(a) + front.x * cos(a)), p.y + r * (side.y * sin(a) + front.y * cos(a)),
        p.z + r * (side.z * sin(a) + front.z * cos(a)));
      colour.push(c.r, c.g, c.b);
      if (j < around && i <= segs) {
        const n = (i + 1) * w + j;
        index.push(n, n + 1, n + w, n + 1, n + w + 1, n + w);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < segs + 3; i++) {
    const a = i * w, b = a + around;
    p.fromBufferAttribute(n, a).add(side.fromBufferAttribute(n, b)).normalize();
    n.setXYZ(a, p.x, p.y, p.z);
    n.setXYZ(b, p.x, p.y, p.z);
  }
  return g;
}

function blob(x: number, y: number, z: number, rx: number, ry: number, rz: number, tint: Color, detail = 14): BufferGeometry {
  const g = new SphereGeometry(1, detail, detail - 4);
  g.deleteAttribute('uv');
  g.scale(rx, ry, rz).translate(x, y, z);
  return paint(g, tint);
}
function paint(g: BufferGeometry, tint: Color): BufferGeometry {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tint.toArray(c, i * 3);
  g.setAttribute('color', new BufferAttribute(c, 3));
  return g;
}

/** A turned pin housing: stepped shoulder, dark groove, domed centre. Its axis is X. */
function boss(x: number, y: number, z: number, r: number, deep: number, dir: number): BufferGeometry {
  const profile: [number, number][] = [[0, .8], [.12, 1], [.3, 1], [.34, .93], [.36, .74], [.44, .72], [.46, .6], [.62, .55], [.78, .38], [.86, .001]];
  return sweep([v3(x, y, z), v3(x + dir * deep * .5, y, z), v3(x + dir * deep, y, z)], (t) => {
    let i = 0;
    while (i < profile.length - 2 && profile[i + 1][0] < t) i++;
    const [a, ra] = profile[i], [b, rb] = profile[i + 1];
    return r * lerp(ra, rb, clamp((t - a) / (b - a), 0, 1));
  }, (t) => t > .33 && t < .45 ? DEEP : t > .5 ? PALE : GOLD, 18, 14);
}

/** One hoop: a flat band with bevelled lips and its pair of inner bearings. */
function hoop(radius: number, width: number, pin: number, reach: number): BufferGeometry {
  const h = width / 2, d = .0036;
  const section: [number, number, number][] = [[d, -h * .72, 0], [d, h * .72, 0], [d * .5, h * .94, 1], [-d * .1, h, 1],
    [-d, h * .8, 1], [-d, -h * .8, 0], [-d * .1, -h, 1], [d * .5, -h * .94, 1]];
  const n = 144, position: number[] = [], colour: number[] = [], index: number[] = [];
  const shade = new Color();
  for (let e = 0; e < section.length; e++) {
    const a = section[e], b = section[(e + 1) % section.length], lip = a[2] + b[2] > 1;
    const base = position.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n * PI * 2;
      for (const q of [a, b]) position.push(cos(t) * (radius + q[0]), sin(t) * (radius + q[0]), q[1]);
      shade.copy(BRONZE).lerp(DEEP, .42 + .3 * sin(t * 3 + radius * 90)).lerp(GOLD, lip ? .72 : 0);
      for (let k = 0; k < 2; k++) colour.push(shade.r, shade.g, shade.b);
      if (i < n) {
        const q = base + i * 2;
        index.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  if (!reach) return g;
  const parts = [g];
  for (const s of [-1, 1]) {
    const bearing = mergeGeometries([boss(s * (radius + .001), 0, 0, .0125, .012, s),
      sweep([v3(s * (radius - .001), 0, 0), v3(s * (radius - reach), 0, 0)], .0042, PALE, 3, 10),
      boss(s * (radius - .002), 0, 0, .0095, .007, -s)])!;
    parts.push(bearing.rotateZ(pin));
  }
  return mergeGeometries(parts)!;
}

/* ---------- Cloth ---------- */

const curveKey = (table: number[][], y: number) => {
  let i = 0;
  while (i < table.length - 2 && table[i + 1][0] < y) i++;
  const a = table[max(0, i - 1)], b = table[i], c = table[i + 1], d = table[min(table.length - 1, i + 2)];
  const t = clamp((y - b[0]) / (c[0] - b[0]), 0, 1), h = c[0] - b[0];
  const m = (c[1] - a[1]) / (c[0] - a[0]) * h, n = (d[1] - b[1]) / (d[0] - b[0]) * h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b[1] + (t3 - 2 * t2 + t) * m + (3 * t2 - 2 * t3) * c[1] + (t3 - t2) * n;
};
const HALF = [[.14, .128], [.2, .115], [.3, .127], [.4, .15], [.46, .162], [.51, .163], [.545, .135], [.575, .092], [.605, .064]];
const DEPTH = [[.14, .1], [.2, .088], [.3, .099], [.39, .113], [.46, .104], [.51, .086], [.545, .072], [.575, .062], [.605, .055]];
const SPINE = [[.14, -.012], [.2, -.004], [.3, .002], [.4, .002], [.5, -.008], [.605, -.014]];
const power = (y: number) => 2 + .5 * smoothstep(y, .16, .34);
/** Front of the torso at a given x and height. */
function chestZ(x: number, y: number) {
  const n = power(y), q = min(.995, abs(x) / curveKey(HALF, y));
  return curveKey(SPINE, y) + curveKey(DEPTH, y) * Math.pow(1 - Math.pow(q, n), 1 / n);
}

interface Sheet { a: Float32Array; b: Float32Array; m: Float32Array; cols: number; rows: number; grip: (row: number) => number; hang: (row: number) => number }

/** Turn a grid into tailored cloth: two faces, a finished edge, and soft shade in the valleys. */
function tailored({ a, b, m, cols, rows, grip, hang }: Sheet, thick: number): BufferGeometry {
  const n = cols * rows, total = n * 2;
  const make = (src: Float32Array, out: Float32Array, normal: Float32Array, shade?: Float32Array) => {
    const du = v3(), dv = v3(), nn = v3(), lap = v3();
    const at = (i: number, j: number, k: number) => src[(clamp(j, 0, rows - 1) * cols + clamp(i, 0, cols - 1)) * 3 + k];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const q = j * cols + i;
      du.set(at(i + 1, j, 0) - at(i - 1, j, 0), at(i + 1, j, 1) - at(i - 1, j, 1), at(i + 1, j, 2) - at(i - 1, j, 2));
      dv.set(at(i, j + 1, 0) - at(i, j - 1, 0), at(i, j + 1, 1) - at(i, j - 1, 1), at(i, j + 1, 2) - at(i, j - 1, 2));
      nn.crossVectors(dv, du).normalize();
      if (shade) {
        const R = 3;
        lap.set(at(i + R, j, 0) + at(i - R, j, 0) - 2 * at(i, j, 0), at(i + R, j, 1) + at(i - R, j, 1) - 2 * at(i, j, 1),
          at(i + R, j, 2) + at(i - R, j, 2) - 2 * at(i, j, 2));
        const hollow = clamp(lap.dot(nn) / .022, -1, 1);
        shade[q] = 1 - .52 * max(0, hollow) + .06 * max(0, -hollow);
        shade[q + n] = .62 - .2 * max(0, -hollow);
      }
      for (let k = 0; k < 3; k++) {
        const c = nn.getComponent(k), m = at(i, j, k);
        out[q * 3 + k] = m + c * thick / 2;
        out[(q + n) * 3 + k] = m - c * thick / 2;
        normal[q * 3 + k] = c;
        normal[(q + n) * 3 + k] = -c;
      }
    }
  };
  const position = new Float32Array(total * 3), normal = new Float32Array(total * 3), shade = new Float32Array(total);
  const stand = new Float32Array(total * 3), standNormal = new Float32Array(total * 3), hold = new Float32Array(total * 2);
  make(a, position, normal, shade);
  make(b, stand, standNormal);
  const half = new Float32Array(total * 3), halfNormal = new Float32Array(total * 3);
  make(m, half, halfNormal);
  const index: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = j * cols + i;
    for (const k of [q, q + n]) { hold[k * 2] = grip(j / (rows - 1)); hold[k * 2 + 1] = hang(j / (rows - 1)); }
    if (i < cols - 1 && j < rows - 1) index.push(q, q + cols, q + 1, q + 1, q + cols, q + cols + 1,
      q + n, q + n + 1, q + n + cols, q + n + 1, q + n + cols + 1, q + n + cols);
    if (j < rows - 1 && (i === 0 || i === cols - 1)) {
      const d = q + cols;
      if (i) index.push(q, d, q + n, d, d + n, q + n); else index.push(q, q + n, d, d, q + n, d + n);
    }
    if (i < cols - 1 && (j === 0 || j === rows - 1)) {
      const d = q + 1;
      if (j) index.push(q, q + n, d, d, q + n, d + n); else index.push(q, d, q + n, d, d + n, q + n);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setAttribute('stand', new BufferAttribute(stand, 3));
  g.setAttribute('standNormal', new BufferAttribute(standNormal, 3));
  g.setAttribute('half_', new BufferAttribute(half, 3));
  g.setAttribute('halfNormal', new BufferAttribute(halfNormal, 3));
  g.setAttribute('hold', new BufferAttribute(hold, 2));
  g.setAttribute('shade', new BufferAttribute(shade, 1));
  g.setAttribute('outside', new BufferAttribute(new Float32Array(total).fill(1).fill(-1, n), 1));
  g.setIndex(index);
  return g;
}

function unpack(text: string): Float32Array {
  const raw = atob(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return Float32Array.from(new Int16Array(bytes.buffer), (n) => n / 20000);
}

/** One tail of the skirt, at twice the solver's resolution. */
function tail(source: Float32Array, right: boolean): { points: Float32Array; cols: number; rows: number } {
  const C = 72, R = 40, V = 36;
  const w = right ? C - V + 1 : V;
  const base = new Float32Array(w * R * 3);
  for (let j = 0; j < R; j++) for (let i = 0; i < w; i++) for (let k = 0; k < 3; k++) {
    const at = (c: number) => source[(j * C + c) * 3 + k];
    // The tails share a centre back seam to the hip, then part.
    base[(j * w + i) * 3 + k] = !right ? at(i) : i ? at(V + i - 1) : lerp(at(V - 1), at(V), smoothstep(j, 14, 18));
  }
  const cols = w * 2 - 1, rows = R * 2 - 1, points = new Float32Array(cols * rows * 3);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (let k = 0; k < 3; k++) {
    const x = i >> 1, y = j >> 1;
    const at = (c: number, r: number) => base[(clamp(r, 0, R - 1) * w + clamp(c, 0, w - 1)) * 3 + k];
    const across = (r: number) => i & 1 ? (9 * (at(x, r) + at(x + 1, r)) - at(x - 1, r) - at(x + 2, r)) / 16
      : .7 * at(x, r) + .15 * (at(x - 1, r) + at(x + 1, r)) + (x === 0 || x === w - 1 ? .15 * (2 * at(x, r) - at(x - 1, r) - at(x + 1, r)) : 0);
    points[(j * cols + i) * 3 + k] = j & 1 ? (9 * (across(y) + across(y + 1)) - across(max(0, y - 1)) - across(min(R - 1, y + 2))) / 16 : across(y);
  }
  return { points, cols, rows };
}

function patch(cols: number, rows: number, f: (u: number, v: number, out: Vector3) => void, thick: number, grip: (v: number) => number = () => 1) {
  const a = new Float32Array(cols * rows * 3), p = v3();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    f(i / (cols - 1), j / (rows - 1), p);
    p.toArray(a, (j * cols + i) * 3);
  }
  return tailored({ a, b: a, m: a, cols, rows, grip, hang: () => 0 }, thick);
}

/** A corded edge that moves with the bodice. */
function cord(path: Vector3[], r: number): BufferGeometry {
  const g = sweep(path, r, PALE, path.length * 2, 8), n = g.attributes.position.count;
  g.deleteAttribute('color');
  g.setAttribute('stand', g.attributes.position);
  g.setAttribute('standNormal', g.attributes.normal);
  g.setAttribute('half_', g.attributes.position);
  g.setAttribute('halfNormal', g.attributes.normal);
  const hold = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) hold[i * 2] = holdAt(g.attributes.position.getY(i));
  g.setAttribute('hold', new BufferAttribute(hold, 2));
  g.setAttribute('shade', new BufferAttribute(new Float32Array(n).fill(.8), 1));
  g.setAttribute('outside', new BufferAttribute(new Float32Array(n).fill(1), 1));
  return g;
}
/** The chest carries the bodice. The hips keep the skirt. The waist gives between them. */
const holdAt = (y: number) => smoothstep(y, .12, .33);
const ARMHOLE = { y: .5, z: -.008, ry: .07, rz: .058 };

function coat(): BufferGeometry {
  const kneel = unpack(KNEEL), stand = unpack(STAND), mid = unpack(MID);
  const parts = [false, true].map((right) => {
    const a = tail(kneel, right), b = tail(stand, right), m = tail(mid, right);
    return tailored({ a: a.points, b: b.points, m: m.points, cols: a.cols, rows: a.rows, grip: (v) => holdAt(.14 - .8 * v), hang: (v) => v }, .0046);
  });
  // Bodice, from the waist over the shoulder to the neck.
  parts.push(patch(73, 42, (u, v, p) => {
    const y = lerp(.605, .138, v), f = u * PI * 2 + PI, n = power(y);
    const s = sin(f), c = cos(f), e = 2 / n;
    const pull = smoothstep(y, .15, .22) * (1 - smoothstep(y, .3, .43));
    // Long tension folds that gather at the pin.
    const dx = s * .12 + .02, dy = y - .245, reach = hypot(dx, dy);
    const fold = max(0, c) * .0042 * pull * sin(Math.atan2(dy, dx) * 9 + reach * 14) * smoothstep(reach, .015, .09)
      + .0028 * pull * max(0, -c) * sin(y * 70 + s * 6) + .0016 * sin(y * 46 + f * 3) * smoothstep(y, .3, .4) * (1 - smoothstep(y, .48, .54));
    p.set(Math.sign(s) * Math.pow(abs(s), e) * (curveKey(HALF, y) + fold), y,
      curveKey(SPINE, y) + Math.sign(c) * Math.pow(abs(c), e) * (curveKey(DEPTH, y) + fold));
  }, .004, (v) => holdAt(lerp(.605, .138, v))));
  // The two lapels roll from one crossing. The far one is cut wide to a point.
  const lapel = (side: number, inner: number[][], outer: number[][], lift: number) => patch(17, 34, (u, v, p) => {
    const t = side > 0 ? u : 1 - u;
    const y0 = lerp(inner[0][1], inner[inner.length - 1][1], v);
    const at = (line: number[][], q: number, k: number) => {
      const x = q * (line.length - 1), i = min(line.length - 2, x | 0);
      return lerp(line[i][k], line[i + 1][k], x - i);
    };
    const x = lerp(curveKey(inner.map((q) => [q[1], q[0]]).reverse(), y0), at(outer, v, 0), t);
    const y = lerp(y0, at(outer, v, 1), t);
    p.set(x, y, chestZ(x, min(.6, y)) + .0045 + (lift * sin(t * PI * .7) + .010 * t * t) * (1 - v * .75));
  }, .0038, (v) => holdAt(lerp(.6, .25, v)));
  const wide = [[.074, .604], [.118, .556], [.152, .474], [.096, .41], [.042, .335], [-.018, .245]];
  const slim = [[-.074, .604], [-.1, .56], [-.108, .5], [-.076, .42], [-.05, .335], [-.026, .245]];
  parts.push(lapel(1, [[.056, .6], [.03, .5], [.006, .42], [-.02, .25]], wide, .013));
  parts.push(lapel(-1, [[-.056, .6], [-.03, .5], [.0, .42], [-.024, .25]], slim, .010));
  // A rolled edge draws each lapel, and leaves a shadow under it.
  for (const line of [wide, slim]) parts.push(cord(line.map(([x, y], i) => v3(x, y, chestZ(x, min(.6, y)) + .0055 + .015 * (1 - i * .15))), .0032));
  // A tall open collar, higher at the nape.
  parts.push(patch(49, 11, (u, v, p) => {
    const f = lerp(.66, PI * 2 - .66, u), back = .5 - .5 * cos(f), t = 1 - v;
    const flare = .010 * t + .024 * t * t;
    p.set(sin(f) * (.064 + flare), .598 + t * (.026 + .034 * back) - .02 * (1 - back) * (1 - t), -.014 + cos(f) * (.055 + flare));
  }, .0042));
  const hole = (s: number) => {
    const line: Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const a = i / 28 * PI * 2, y = ARMHOLE.y + sin(a) * ARMHOLE.ry, z = ARMHOLE.z + cos(a) * ARMHOLE.rz;
      const n = power(y), q = min(.98, abs(z - curveKey(SPINE, y)) / curveKey(DEPTH, y));
      line.push(v3(s * (curveKey(HALF, y) * Math.pow(1 - Math.pow(q, n), 1 / n) + .001), y, z));
    }
    return cord(line, .0042);
  };
  parts.push(hole(1), hole(-1));
  const placket: Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const y = lerp(.25, .135, i / 8), x = lerp(-.022, -.018, i / 8);
    placket.push(v3(x, y, chestZ(x, max(.14, y)) + .002));
  }
  parts.push(cord(placket, .0028));
  return mergeGeometries(parts)!;
}

/* ---------- Materials ---------- */

function materials() {
  const u = {
    uStar: { value: v3() }, uStarTint: { value: new Color() }, uCore: { value: v3() }, uCoreTint: { value: new Color() },
    uNight: { value: 0 }, uGone: { value: 0 }, uTime: { value: 0 }, uStand: { value: 0 }, uClear: { value: 0 },
    uChest: { value: new Matrix4() }, uBob: { value: v3() }, uDrag: { value: v3() },
    uFrom: { value: [0, 1, 2, 3].map(() => new Vector4()) }, uTo: { value: [0, 1, 2, 3].map(() => new Vector4()) },
  };
  const gone = /* glsl */ `
    uniform float uGone, uTime; varying vec3 vSpot;
    float grainAt(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float cloud(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
      return mix(mix(mix(grainAt(i),grainAt(i+vec3(1,0,0)),f.x),mix(grainAt(i+vec3(0,1,0)),grainAt(i+vec3(1,1,0)),f.x),f.y),
        mix(mix(grainAt(i+vec3(0,0,1)),grainAt(i+vec3(1,0,1)),f.x),mix(grainAt(i+vec3(0,1,1)),grainAt(i+vec3(1,1,1)),f.x),f.y),f.z); }
    float leaving(){ return .62*vSpot.y/1.85+.38*cloud(vSpot*34.) - uGone*1.08 + .02; }\n`;
  const cloth = {
    head: /* glsl */ `attribute vec3 stand, standNormal, half_, halfNormal; attribute vec2 hold; attribute float shade;
      uniform float uStand, uTime, uClear; attribute float outside; uniform mat4 uChest; uniform vec3 uBob, uDrag; uniform vec4 uFrom[4], uTo[4];
      varying float vShade, vHang; varying vec3 vRest;
      vec3 draped(vec3 n){
        vec3 q=uStand<.5?mix(position,half_,uStand*2.):mix(half_,stand,uStand*2.-1.); float h=hold.y;
        q=mix(q,(uChest*vec4(q,1.)).xyz,hold.x);
        float air=h*mix(max(0.,1.-h)*1.5,h,uStand);
        q+=air*.009*vec3(sin(uTime*.92+q.y*7.+q.z*5.),0.,cos(uTime*.77+q.x*8.+q.y*4.));
        q+=uDrag*h*h-uBob*smoothstep(.1,.95,h);
        n=normalize(n*.35+vec3(q.x,0.,q.z)/max(.02,length(q.xz)));
        if(h>.02) for(int i=0;i<4;i++){
          vec3 a=uFrom[i].xyz, d=uTo[i].xyz-a; float t=clamp(dot(q-a,d)/dot(d,d),0.,1.);
          vec3 e=q-a-d*t; float r=mix(uFrom[i].w,uTo[i].w,t), l=max(length(e),.0001);
          float grip=smoothstep(.02,.12,h), out_=dot(e,n), side=length(e-n*out_);
          q+=e/l*max(0.,r-l)*grip*(1.-uClear);
          // Mid-stride a leg can pass a fold entirely. Carry the cloth over it along its own outside.
          r*=1.22;
          if(side<r) q+=n*max(0.,sqrt(r*r-side*side)-out_)*smoothstep(-.27,-.17,out_)*grip*uClear;
        }
        return q;
      }\n`,
    normal: `vec3 objectNormal=normalize(uStand<.5?mix(normal,halfNormal,uStand*2.):mix(halfNormal,standNormal,uStand*2.-1.)); objectNormal=normalize(mix(objectNormal,mat3(uChest)*objectNormal,hold.x));`,
    place: `vec3 face=outside*normalize(uStand<.5?mix(normal,halfNormal,uStand*2.):mix(halfNormal,standNormal,uStand*2.-1.)); vec3 transformed=draped(face); vShade=shade; vHang=hold.y; vRest=position;`,
  };
  const holes = `if(vHang<.001){ float x=abs(vRest.x);
      vec2 e=(vRest.yz-vec2(${ARMHOLE.y},${ARMHOLE.z}))/vec2(${ARMHOLE.ry},${ARMHOLE.rz}); if(x>.078&&dot(e,e)<1.)discard;
      if(vRest.z>.03&&vRest.y>.455&&vRest.y<.6055&&x<(vRest.y-.455)*.3)discard; }`;
  const spot = `#include <project_vertex>
    vec4 spot=vec4(transformed,1.);
    #ifdef USE_INSTANCING
      spot=instanceMatrix*spot;
    #endif
    vSpot=(modelMatrix*spot).xyz;`;
  const dress = (material: Material, fabric: boolean, depth: boolean) => {
    material.customProgramCacheKey = () => 'aperture-' + fabric + depth;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      let v = 'varying vec3 vSpot;\n' + (fabric ? cloth.head : '') + shader.vertexShader;
      if (fabric) v = v.replace('#include <beginnormal_vertex>', cloth.normal).replace('#include <begin_vertex>', cloth.place);
      shader.vertexShader = v.replace('#include <project_vertex>', spot);
      let f = gone + (fabric ? 'varying float vShade, vHang; varying vec3 vRest;\n' : '') + shader.fragmentShader;
      f = f.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float left=leaving(); if(uGone>.001&&left<0.)discard; ${fabric ? holes : ''}`);
      if (!depth) {
        f = 'uniform vec3 uStar,uStarTint,uCore,uCoreTint; uniform float uNight;\n' + f;
        f = f.replace('#include <color_fragment>', fabric ? `#include <color_fragment>
          float warp=cloud(vRest*vec3(900.,130.,900.)), weft=cloud(vRest*vec3(160.,1100.,160.)), slub=cloud(vRest*vec3(38.,150.,38.));
          float close=1.-smoothstep(.0012,.0045,length(fwidth(vRest)));
          diffuseColor.rgb*=vShade*(.93+.11*slub+close*.17*(warp+weft-1.));
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.05,.94,.8),1.-min(1.,vShade));`
          : `#include <color_fragment>
          float wear=cloud(vSpot*vec3(31.,17.,31.))*.65+cloud(vSpot*140.)*.35;
          float gilt=smoothstep(.12,.36,vColor.r);
          diffuseColor.rgb*=mix(.72+.62*wear,.86+.24*wear,gilt);`);
        if (!fabric) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor=mix(.31+.2*wear,.23+.12*wear,gilt);`);
        f = f.replace('#include <opaque_fragment>', `
          vec3 here=-vViewPosition, eye=normalize(vViewPosition);
          vec3 toStar=(viewMatrix*vec4(uStar,1.)).xyz-here, toCore=(viewMatrix*vec4(uCore,1.)).xyz-here;
          float ds=dot(toStar,toStar), dc=dot(toCore,toCore); toStar*=inversesqrt(ds); toCore*=inversesqrt(dc);
          vec3 lit=uStarTint/(1.+ds*62.), glowed=uCoreTint/(1.+dc*30.);
          float ns=max(0.,dot(normal,toStar)), nc=max(0.,dot(normal,toCore));
          ${fabric ? `outgoingLight+=diffuseColor.rgb*(lit*(ns+.12)*.8+glowed*(nc+.1)*.8);`
            : `float hs=pow(max(0.,dot(normal,normalize(toStar+eye))),38.), hc=pow(max(0.,dot(normal,normalize(toCore+eye))),30.);
          outgoingLight+=(diffuseColor.rgb*1.5+.035)*(lit*ns+glowed*nc)+mix(vec3(.4,.27,.18),vec3(1.,.8,.5),gilt)*(lit*hs+glowed*hc);`}
          float rim=pow(1.-clamp(dot(normal,eye),0.,1.),${fabric ? '2.6' : '2.9'});
          vec3 edge=mix(vec3(.2,.3,.62),vec3(1.,.6,.24),smoothstep(-.6,.7,-normal.x+.35*normal.y));
          outgoingLight+=edge*rim*mix(${fabric ? '.07,.3' : '.17,.52'},uNight)+diffuseColor.rgb*uNight*${fabric ? '.13' : '.1'};
          outgoingLight+=vec3(1.,.68,.3)*2.4*exp(-max(0.,left)*46.)*step(.001,uGone);
          #include <opaque_fragment>`);
      }
      shader.fragmentShader = f;
    };
    return material;
  };
  return {
    u,
    metal: dress(new MeshStandardMaterial({ vertexColors: true, metalness: .82, roughness: .4 }), false, false),
    cloth: dress(new MeshStandardMaterial({ color: 0xb79f79, roughness: .86 }), true, false),
    metalDepth: dress(new MeshDepthMaterial(), false, true),
    clothDepth: dress(new MeshDepthMaterial(), true, true),
  };
}

/** The cloud of waiting stars. Each is a small camera-facing point with its own life. */
function cloudOfStars() {
  const count = 340, home = new Float32Array(count * 4), trait = new Float32Array(count * 4);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    // A loose diagonal drift with two denser knots, and no centre.
    const u = random() * 2 - 1, spread = (.5 + .5 * random()) * (1 - .55 * u * u);
    const a = random() * PI * 2, r = .074 * Math.pow(random(), .7) * spread;
    const knot = i % 5 === 0;
    const x = knot ? (i % 2 ? -.045 : .05) + (random() - .5) * .05 : u * .118;
    home.set([x, (knot ? .4 : 1) * r * sin(a) - x * .42 + .014 * sin(u * 5), r * cos(a) + .02 * sin(u * 4 + 1),
      random() * PI * 2], i * 4);
    const size = Math.pow(random(), 7);
    trait.set([.0027 + .0135 * size, i % 2 ? 1 : -1, random(), .5 + .5 * random()], i * 4);
  }
  const quad = new PlaneGeometry(1, 1), g = new InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('home', new InstancedBufferAttribute(home, 4));
  g.setAttribute('trait', new InstancedBufferAttribute(trait, 4));
  g.instanceCount = count;
  const uniforms = {
    clock: { value: 0 }, orbit: { value: 0 }, flat_: { value: 0 }, level: { value: 1 }, voice: { value: 0 },
    tint: { value: new Color(TONE.light) }, spin: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 home, trait; uniform float clock, orbit, flat_, voice, spin; varying vec2 vUv2; varying float vLife, vBig;
      void main(){
        float s=home.w; vec3 p=home.xyz;
        float c=cos(spin*.35), n=sin(spin*.35); p.xz=mat2(c,-n,n,c)*p.xz;
        p+=.007*vec3(sin(clock*.61+s*3.),sin(clock*.47+s*5.),cos(clock*.53+s*4.))*(1.+voice*1.3);
        // Two orbits that cross through one another, one for each half of the cloud.
        float a=s+spin*trait.y*(1.1+.12*trait.z), r=.094+.016*(trait.z-.5);
        vec3 q=vec3(cos(a)*r, sin(a)*r*.78, sin(a)*r*.62*trait.y)+(home.xyz*.1);
        p=mix(p,q,orbit); p=mix(p,vec3(p.x*1.05,p.y*.14,p.z*1.7),flat_);
        vLife=trait.w*(.72+.28*sin(clock*(1.1+trait.z*1.7)+s*9.)); vBig=smoothstep(.007,.014,trait.x);
        vec4 m=modelViewMatrix*vec4(p,1.); m.xy+=position.xy*trait.x*(3.2+1.4*vBig); vUv2=position.xy*2.;
        gl_Position=projectionMatrix*m;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level; varying vec2 vUv2; varying float vLife, vBig;
      void main(){
        float r=length(vUv2); if(r>1.)discard;
        float core=exp(-r*r*38.), halo=pow(1.-r,3.)*.10;
        float ray=vBig*(exp(-abs(vUv2.x)*34.)+exp(-abs(vUv2.y)*34.))*pow(1.-r,2.)*.55;
        float e=(core*1.1+halo+ray*.8)*vLife*level;
        vec3 c=mix(tint,vec3(1.,.96,.86),clamp(core*1.2,0.,1.));
        gl_FragColor=vec4(c*e,clamp(core*level,0.,1.)*.8);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, uniforms };
}

/** The star being sent: a hot point with fine diffraction rays. */
function workingStar() {
  const uniforms = { tint: { value: new Color(TONE.light) }, level: { value: 1 }, size: { value: .2 }, turn: { value: 0 } };
  const mesh = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `uniform float size; varying vec2 q;
      void main(){ vec4 m=modelViewMatrix*vec4(0.,0.,0.,1.); m.xy+=position.xy*size; q=position.xy*2.; gl_Position=projectionMatrix*m; }`,
    fragmentShader: /* glsl */ `uniform vec3 tint; uniform float level, turn; varying vec2 q;
      float ray(vec2 p,float w,float l){ return exp(-abs(p.x)*w)*exp(-abs(p.y)*l); }
      void main(){
        float r=length(q); if(r>1.)discard;
        float fade=pow(1.-r,1.6); vec2 d=mat2(.7071,-.7071,.7071,.7071)*q;
        float rays=ray(q,90.,3.4)+ray(q.yx,90.,4.4)+.34*(ray(d,110.,9.)+ray(d.yx,110.,9.))*(.8+.2*sin(turn));
        float core=exp(-r*r*560.), halo=.34*exp(-r*r*34.)+.1*exp(-r*r*7.);
        float e=(core*2.2+rays*.95+halo)*fade*level;
        gl_FragColor=vec4(mix(tint,vec3(1.,.97,.9),clamp(core*1.4+rays*.3,0.,1.))*e,clamp(core*1.3+rays*.2,0.,1.)*min(1.,level));
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return { mesh, uniforms };
}

/* ---------- Body ---------- */

const lump = (t: number, at: number, wide: number) => Math.exp(-(((t - at) / wide) ** 2));

function thigh(): BufferGeometry {
  return mergeGeometries([
    sweep([v3(0, .03, 0), v3(0, -.15, .006), v3(0, -.32, .004), v3(0, -THIGH + .012, 0)], (t, a) =>
      lerp(.071, .047, smoothstep(t, .15, .95)) + .008 * lump(t, .38, .28) * max(0, cos(a)) + .004 * lump(t, .3, .25) * max(0, -cos(a))
      - .012 * lump(t, 0, .06), BRONZE, 24, 22),
    // A drawn seam and its inlay along the outside.
    ...[-1, 1].map((s) => sweep([v3(s * .066, -.07, -.006), v3(s * .068, -.2, -.004), v3(s * .055, -.34, -.002), v3(s * .049, -.42, 0)], (t) => .0005 + .0022 * sin(t * PI), GOLD, 16, 6)),
    blob(0, -THIGH, 0, .043, .044, .043, BRONZE, 18),
  ])!;
}
function shin(): BufferGeometry {
  return mergeGeometries([
    sweep([v3(0, .022, .004), v3(0, -.1, .002), v3(0, -.26, -.004), v3(0, -SHIN + .035, 0)], (t, a) =>
      lerp(.05, .0235, smoothstep(t, .12, .95)) * lerp(.4, 1, smoothstep(t, -.02, .075)) + .018 * lump(t, .3, .2) * max(0, -cos(a)) + .005 * lump(t, .28, .22) * abs(sin(a))
      + .004 * lump(t, .5, .4) * Math.pow(max(0, cos(a)), 8), BRONZE, 26, 22),
    // Kneecap, with a soft crease above it.
    blob(0, .004, .019, .046, .056, .04, BRONZE, 20),
    // Forked ankle collar.
    sweep([v3(0, -SHIN + .075, 0), v3(0, -SHIN + .035, 0)], (t, a) => .0265 + .003 * t + .003 * lump(t, .9, .16) - .004 * (1 - t) * cos(a * 2), (t) => t > .55 && t < .72 ? DEEP : GOLD, 10, 20),
    ...[-1, 1].flatMap((s) => [
      sweep([v3(s * .024, -SHIN + .05, 0), v3(s * .032, -SHIN + .02, -.002), v3(s * .031, -SHIN, 0)], .0072, GOLD, 8, 10),
      boss(s * .03, -SHIN, 0, .0155, .012, s),
    ]),
    sweep([v3(0, -SHIN + .13, -.03), v3(0, -SHIN + .05, -.034), v3(0, -SHIN - .02, -.046)], .0048, GOLD, 8, 8),
  ])!;
}
const TOES = [[-.030, .046, .0125], [-.012, .042, .0095], [.003, .038, .009], [.017, .033, .0085], [.029, .028, .008]];
/** Foot from the ankle to the ball. `s` puts the great toe on the inside. */
function foot(s: number): BufferGeometry {
  const parts = [
    blob(0, 0, 0, .025, .024, .026, DEEP),
    sweep([v3(0, -.004, -.018), v3(0, -.044, -.05), v3(0, -.062, -.046)], (t) => lerp(.022, .0285, smoothstep(t, 0, .7)), BRONZE, 10, 16),
    // Instep.
    sweep([v3(0, -.012, .0), v3(0, -.036, .045), v3(0, -.056, .092), v3(0, -.066, .124)], (t, a) => {
      const wide = lerp(.024, .043, smoothstep(t, .05, .95)), high = lerp(.026, .0155, t);
      return wide * high / hypot(high * sin(a), wide * cos(a));
    }, BRONZE, 14, 20),
    sweep([v3(-s * .018, -.062, -.05), v3(-s * .026, -.052, .02), v3(-s * .035, -.068, .1)], (t) => .004 + .004 * sin(t * PI), GOLD, 10, 8),
    sweep([v3(s * .018, -.07, -.05), v3(s * .028, -.066, .02), v3(s * .036, -.071, .1)], .0085, BRONZE, 8, 8),
  ];
  for (const [x] of TOES) parts.push(sweep([v3(x * s * .45, -.004, .022), v3(x * s * .8, -.026, .07), v3(x * s, -.049, .122)], .0031, GOLD, 8, 6));
  return mergeGeometries(parts)!;
}
function toes(s: number): BufferGeometry {
  return mergeGeometries(TOES.flatMap(([x, l, r]) => [
    blob(x * s, 0, 0, r * 1.06, r * 1.06, r, GOLD, 10),
    sweep([v3(x * s, 0, .003), v3(x * s * 1.03, .003, l * .5), v3(x * s * 1.05, -.003, l)], (t) => r * (1 - .16 * lump(t, .5, .2) - .3 * t * t), BRONZE, 10, 10),
  ]))!;
}

function upperArm(): BufferGeometry {
  return mergeGeometries([
    blob(0, 0, 0, .049, .053, .05, BRONZE, 22),
    sweep([v3(0, .012, 0), v3(0, -.1, .003), v3(0, -.21, .002), v3(0, -UPPER + .03, 0)], (t, a) =>
      lerp(.043, .0265, smoothstep(t, .05, .95)) + .006 * lump(t, .42, .24) * max(0, cos(a)) + .004 * lump(t, .5, .24) * max(0, -cos(a)), BRONZE, 20, 18),
    sweep([v3(0, -UPPER + .06, 0), v3(0, -UPPER + .026, 0)], (t, a) => .0283 + .002 * lump(t, .8, .2) - .003 * (1 - t) * cos(a * 2), GOLD, 8, 18),
    ...[-1, 1].flatMap((s) => [
      sweep([v3(s * .024, -UPPER + .045, 0), v3(s * .03, -UPPER + .015, 0), v3(s * .028, -UPPER, 0)], .0075, GOLD, 8, 10),
      boss(s * .025, -UPPER, 0, .0205, .015, s),
    ]),
  ])!;
}
function forearm(): BufferGeometry {
  return mergeGeometries([
    blob(0, 0, 0, .0235, .024, .024, DEEP),
    sweep([v3(0, -.008, 0), v3(0, -.08, .002), v3(0, -.18, 0), v3(0, -FORE + .03, 0)], (t, a) =>
      lerp(.03, .0165, smoothstep(t, .15, 1)) + .0065 * lump(t, .26, .2) * (.6 + .4 * cos(a)) - .006 * lump(t, 0, .08), BRONZE, 20, 18),
    sweep([v3(0, -FORE + .044, 0), v3(0, -FORE + .012, 0)], (t, a) => .0185 + .0015 * lump(t, .85, .2) - .002 * (1 - t) * cos(a * 2), (t) => t > .5 && t < .68 ? DEEP : GOLD, 9, 16),
    ...[0, 1, 2, 3, 4, 5].map((i) => {
      const a = i / 6 * PI * 2;
      return sweep([v3(sin(a) * .0195, -FORE + .1, cos(a) * .0195), v3(sin(a) * .0205, -FORE + .04, cos(a) * .0205), v3(sin(a) * .013, -FORE - .006, cos(a) * .013)], .0019, GOLD, 8, 6);
    }),
  ])!;
}
const KNUCKLES = [[.0315, .004, .087, .078], [.0105, .002, .092, .086], [-.0105, .003, .088, .080], [-.029, .007, .080, .064]];
/** Palm faces +Y, fingers run +Z. The thumb is on `s`. */
function palm(s: number): BufferGeometry {
  const parts = [
    blob(0, 0, 0, .0165, .015, .0165, PALE, 14),
    boss(.012, 0, 0, .0095, .009, 1), boss(-.012, 0, 0, .0095, .009, -1),
    sweep([v3(0, .001, .012), v3(0, .001, .05), v3(0, .003, .084)], (t, a) => {
      const wide = lerp(.017, .036, smoothstep(t, 0, .8)), high = lerp(.0115, .0085, t);
      return wide * high / hypot(high * sin(a), wide * cos(a));
    }, DEEP, 10, 18),
    sweep([v3(s * .012, .004, .016), v3(s * .026, .010, .03), v3(s * .034, .011, .045)], (t) => .0118 - .002 * t, BRONZE, 8, 12),
  ];
  for (const [x, y, z] of KNUCKLES) {
    parts.push(sweep([v3(x * s * .42, -.002, .014), v3(x * s * .82, -.004, z * .55), v3(x * s, y - .002, z - .003)], (t) => .0086 + .0014 * lump(t, .95, .2) - .001 * lump(t, .5, .3), (_t, a) => cos(a) < -.1 ? GOLD : BRONZE, 9, 14));
    parts.push(sweep([v3(x * s * .34, -.011, .006), v3(x * s * .8, -.0125, z * .55), v3(x * s, y - .0095, z)], .0017, PALE, 8, 6));
  }
  return mergeGeometries(parts)!;
}
/** One bone of a finger, unit length along +Z: a gold hinge, a fine waist and a full pad. */
function phalanx(): BufferGeometry {
  return mergeGeometries([
    sweep([v3(0, 0, 0), v3(0, -.05, .5), v3(0, 0, 1)], (t, a) => (.92 - .2 * lump(t, .42, .2) - .07 * t + .1 * lump(t, .74, .2) * max(0, cos(a))) * (t > .97 ? .62 : 1),
      (t, a) => t > .93 || cos(a) < .15 ? GOLD : BRONZE, 9, 10),
    sweep([v3(-.98, 0, 0), v3(.98, 0, 0)], (t) => abs(t - .5) > .42 ? .5 : .8, PALE, 5, 8).scale(1, 1, .24),
    sweep([v3(0, -.98, .02), v3(0, -.86, .45), v3(0, -.93, .95)], .2, PALE, 6, 5).scale(1, 1, 1),
  ])!;
}

function torso(): BufferGeometry {
  const parts = [
    sweep([v3(0, .13, -.012), v3(0, .3, 0), v3(0, .45, -.006), v3(0, .575, -.014)], (t, a) => {
      const y = lerp(.13, .575, t), wide = curveKey(HALF, max(.14, y)) * .9, deep = curveKey(DEPTH, max(.14, y)) * .86;
      return wide * deep / hypot(deep * sin(a), wide * cos(a));
    }, DEEP, 22, 28),
    // Sternum and collarbones, seen in the open neck.
    sweep([v3(0, .43, .096), v3(0, .5, .075), v3(0, .56, .044)], (t) => .009 - .003 * t, BRONZE, 8, 10),
    ...[-1, 1].map((s) => sweep([v3(s * .012, .553, .046), v3(s * .06, .567, .034), v3(s * .1, .558, .01)], .0068, GOLD, 10, 8)),
  ];
  return mergeGeometries(parts)!;
}
const NECK = .722;
function neck(): BufferGeometry {
  const parts = [
    sweep([v3(0, .55, -.022), v3(0, .61, -.022), v3(0, .67, -.010), v3(0, NECK - .006, 0)], (t, a) =>
      lerp(.031, .0165, smoothstep(t, 0, .85)) * (1 + .05 * sin(t * 44)) + .003 * max(0, -cos(a)), DEEP, 34, 16),
  ];
  for (let i = 0; i < 9; i++) {
    const a = (i + .5) / 9 * PI * 2, x = sin(a), z = cos(a), low = .555 - .012 * z;
    parts.push(sweep([v3(x * .046, low, -.018 + z * .036), v3(x * .031, .62, -.02 + z * .028), v3(x * .0195, .68, -.007 + z * .019), v3(x * .019, NECK - .01, z * .019)],
      (t) => .0054 - .0024 * t, i % 3 ? BRONZE : GOLD, 14, 8));
  }
  parts.push(sweep([v3(0, NECK - .024, -.002), v3(0, NECK + .004, 0)], (t) => .021 + .004 * lump(t, .5, .25), (t) => abs(t - .5) < .08 ? DEEP : GOLD, 12, 20));
  return mergeGeometries(parts)!;
}
function pelvis(): BufferGeometry {
  return mergeGeometries([
    blob(0, .035, -.012, .108, .082, .08, DEEP, 20),
    sweep([v3(0, .02, -.01), v3(0, .1, -.012), v3(0, .2, -.004)], .062, DEEP, 8, 18),
    ...[-1, 1].map((s) => blob(s * .082, 0, 0, .062, .064, .064, BRONZE, 16)),
  ])!;
}

/* ---------- Performance ---------- */

// Hands are in pelvis space: wrist, finger direction, palm normal, and how far the fingers are closed.
// Then the chest (yaw, pitch, roll) and the head (yaw, pitch, roll).
type Pose = number[];
const REST_R = [.045, .182, .392, .62, -.3, .72, -.2, -.95, -.22, .34];
const POSES: Record<Mood | 'stand', Pose> = {
  idle: [.215, .668, .292, .06, .42, .9, -.12, .9, -.42, .2, ...REST_R, .05, .045, -.02, -.1, -.13, -.09],
  listening: [.12, .455, .305, -.42, .2, .88, .1, .97, -.17, .5, ...REST_R, -.24, .10, .05, -.5, .1, .17],
  thinking: [.125, .575, .245, -.34, .86, .36, -.35, .22, -.9, .95, ...REST_R, -.02, .10, -.03, -.2, .22, -.14],
  speaking: [.19, .515, .335, -.16, .3, .94, -.12, .94, -.3, .25, ...REST_R, -.13, .02, .02, -.4, -.04, .03],
  'needs-you': [.105, .47, .47, -.12, .06, 1, .0, .99, -.1, .04, ...REST_R, -.22, .085, .03, -.42, .06, .07],
  approved: [.225, .815, .215, .1, .78, .62, -.08, .62, -.78, .02, ...REST_R, .06, -.04, -.03, -.16, -.28, -.05],
  unbound: [.25, -.02, .03, -.02, -.99, .1, -1, 0, 0, .42, -.25, -.02, .03, .02, -.99, .1, 1, 0, 0, .42, 0, .03, 0, 0, .05, 0],
  stand: [.25, -.02, .03, -.02, -.99, .1, -1, 0, 0, .42, -.25, -.02, .03, .02, -.99, .1, 1, 0, 0, .42, 0, .03, 0, 0, .05, 0],
};
const LENGTH = POSES.idle.length;
const Y = v3(0, 1, 0);

export function create(): Candidate {
  const root = new Group(), figure = new Group(), hips = new Group(), chest = new Group(), head = new Group();
  root.add(figure);
  figure.add(hips);
  figure.scale.setScalar(SCALE);
  const { u, metal, cloth, metalDepth, clothDepth } = materials();
  const solid = (g: BufferGeometry, parent: Group) => {
    const m = new Mesh(g, metal);
    m.customDepthMaterial = metalDepth;
    parent.add(m);
    return m;
  };
  const joint = (parent: Group) => { const g = new Group(); parent.add(g); return g; };

  hips.add(chest);
  solid(pelvis(), hips);
  // The chest turns about the waist.
  const WAIST = .19;
  chest.position.y = WAIST;
  const above = joint(chest);
  above.position.y = -WAIST;
  solid(torso(), above);
  solid(neck(), above);
  const pin = solid(mergeGeometries([boss(0, 0, 0, .0085, .008, 1).rotateY(-PI / 2), blob(0, 0, 0, .0095, .0095, .003, GOLD, 12)])!, above);
  pin.position.set(-.021, .252, chestZ(-.021, .252) + .009);
  const coatMesh = new Mesh(coat(), cloth);
  coatMesh.customDepthMaterial = clothDepth;
  coatMesh.frustumCulled = false;
  hips.add(coatMesh);

  // Head. Every ring turns on the pins of its parent.
  above.add(head);
  head.name = 'portrait-focus';
  head.userData.eyeHeight = .144;
  head.position.set(0, NECK, 0);
  const RINGS = [.2, .1815, .163, .1455], PIN = [.0, .42, 1.88, .95];
  const rings = RINGS.map((r, i) => {
    const next = i < 3 ? PIN[i + 1] : 0;
    return solid(hoop(r, [.0215, .019, .0175, .0155][i], next, i < 3 ? .018 : 0), new Group());
  });
  const mounts = rings.map((m) => m.parent as Group);
  head.add(mounts[0]);
  for (let i = 1; i < 4; i++) mounts[i - 1].add(mounts[i]);
  const PIN_AXIS = PIN.map((a) => v3(cos(a), sin(a), 0));
  const stem = solid(mergeGeometries([sweep([v3(0, 0, 0), v3(0, 0, 1)], .0058, GOLD, 3, 10)])!, head);
  const saddle = solid(mergeGeometries([blob(0, 0, 0, .012, .009, .0165, GOLD, 14), boss(.008, 0, 0, .0085, .008, 1), boss(-.008, 0, 0, .0085, .008, -1)])!, head);
  const cloud = cloudOfStars(), haze = glow(TONE.light, .34, .2);
  const heart = joint(head);
  heart.add(cloud.mesh, haze);

  // Limbs.
  const thighShape = thigh(), shinShape = shin(), upperShape = upperArm(), foreShape = forearm(), bone = phalanx();
  const leg = (s: number) => {
    const top = joint(figure), low = joint(figure), sole = joint(figure), tip = joint(sole);
    solid(thighShape, top); solid(shinShape, low); solid(foot(s), sole); solid(toes(s), tip);
    tip.position.set(0, -.071, .127);
    return { top, low, sole, tip, hip: v3(), knee: v3(), ankle: v3() };
  };
  const legs = [leg(1), leg(-1)];
  const arm = (s: number) => {
    const top = joint(hips), low = joint(hips), hand = joint(hips);
    solid(upperShape, top); solid(foreShape, low); solid(palm(s), hand);
    const fingers = new InstancedMesh(bone, metal, 15);
    fingers.instanceMatrix.setUsage(DynamicDrawUsage);
    fingers.customDepthMaterial = metalDepth;
    fingers.frustumCulled = false;
    hand.add(fingers);
    return { s, top, low, hand, fingers, shoulder: v3(), elbow: v3(), wrist: v3(), curl: [0, 0, 0, 0, 0] };
  };
  const arms = [arm(1), arm(-1)];
  const star = workingStar();
  root.add(star.mesh);

  // Scratch space, so a frame allocates nothing.
  const a = v3(), b = v3(), c = v3(), d = v3(), q = new Quaternion(), basis = new Matrix4(), chain = new Matrix4(), local = new Matrix4();
  const scale = v3(), core = v3(), hover = v3(), drawn = v3(), size = v3();
  const pose: Pose = POSES.idle.slice(), goal: Pose = POSES.idle.slice();
  const champagne = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint), tint = new Color();

  /** Solve the middle joint of a two-part limb, then point both parts along it. */
  function limb(from: Vector3, to: Vector3, pole: Vector3, l1: number, l2: number, mid: Vector3, top: Group, low: Group) {
    a.subVectors(to, from);
    let l = a.length();
    a.divideScalar(l);
    if (l > l1 + l2 - .002) { l = l1 + l2 - .002; to.copy(from).addScaledVector(a, l); }
    b.copy(pole).addScaledVector(a, -pole.dot(a)).normalize();
    const k = (l1 * l1 - l2 * l2 + l * l) / (2 * l), h = sqrt(max(0, l1 * l1 - k * k));
    mid.copy(from).addScaledVector(a, k).addScaledVector(b, h);
    const hinge = d.crossVectors(b, a).normalize();
    // `b` leads on a leg, and trails behind an elbow. Both keep the hinge on X.
    top.position.copy(from);
    aim(top, c.subVectors(from, mid).normalize(), hinge);
    low.position.copy(mid);
    aim(low, c.subVectors(mid, to).normalize(), hinge);
  }
  function aim(g: Group, up: Vector3, side: Vector3) {
    scale.crossVectors(side, up).normalize();
    basis.makeBasis(side, up, scale);
    g.quaternion.setFromRotationMatrix(basis);
  }

  function finger(mesh: InstancedMesh, n: number, x: number, y: number, z: number, spread: number, roll: number, lengths: number[], r: number, curl: number[]) {
    chain.makeRotationFromQuaternion(q.setFromAxisAngle(Y, spread));
    if (roll) chain.multiply(local.makeRotationZ(roll));
    chain.setPosition(x, y, z);
    for (let i = 0; i < 3; i++) {
      chain.multiply(local.makeRotationX(-curl[i]));
      const thin = r * (1 - .1 * i);
      mesh.setMatrixAt(n + i, local.copy(chain).scale(size.set(thin, thin, lengths[i])));
      chain.multiply(local.makeTranslation(0, 0, lengths[i]));
    }
  }
  const lengths = KNUCKLES.map((k) => [k[3] * .46, k[3] * .3, k[3] * .24]), THUMB = [.036, .032, .027], bend = [0, 0, 0];

  let stance = 1, moodClock = 9, last: Mood = 'idle', gone = 0, stride = 0, gait = 0, moving = 0, yaw = BEARING, away = 0, cycle = 0;
  let spin = 0, orbit = 0, beat = 0, glowLevel = 1, started = false, nod = 0;
  const starAt = v3(), starTint = new Color(TONE.light);
  const inward = v3(0, 0, 1);

  function update(f: Frame) {
    const live = !f.reduced, snap = f.reduced || f.dt <= 0 || !started, dt = min(f.dt, .05), t = live ? f.time : 0, w = f.weight;
    started = true;
    if (f.mood !== last) { moodClock = 0; last = f.mood; }
    moodClock = snap && f.reduced ? 9 : moodClock + dt;
    const ease = (from: number, to: number, rate: number) => snap ? to : damp(from, to, rate, dt);
    const toward = (from: number, to: number, seconds: number) => snap ? to : from + clamp(to - from, -dt / seconds, dt / seconds);

    // Stand for a journey, kneel for the work.
    const speed = hypot(f.travel.x, f.travel.z), going = live && speed > .06 ? 1 : 0;
    moving = snap ? going : going > moving ? damp(moving, 1, 9, dt) : damp(moving, 0, 1.5, dt);
    const leaving = f.mood === 'unbound';
    const landing = smoothstep(f.presence, .3, .98);
    stance = toward(stance, leaving || moving > .3 ? 0 : 1, 1.25);
    const kneel = smoothstep(min(stance, landing), 0, 1), stand = 1 - kneel;
    const open = smoothstep(kneel, .5, 1), fold = 1 - open;
    const walkAway = live && leaving ? smoothstep(moodClock, 1.0, 1.7) : 0;
    away = ease(away, leaving ? 1 : 0, 2.6);
    const out = live && leaving ? smoothstep(moodClock, 2.5, 4.1) : 0;
    gone = out > gone ? out : toward(gone, out, 1.1);
    u.uGone.value = max(gone, 1 - smoothstep(f.presence, .02, .4));
    root.visible = u.uGone.value < .995;
    if (!root.visible) return;

    // Heading. A journey faces its own direction; leaving turns the back to us.
    const heading = leaving ? PI * .9 : moving > .3 && speed > .06 ? Math.atan2(f.travel.x, f.travel.z) * .82 : moving > .3 ? yaw : BEARING;
    yaw = ease(yaw, heading, leaving ? 2.7 : 4.2);
    figure.rotation.y = yaw;
    const gone2 = live ? .2 * smoothstep(moodClock, 1.2, 3.8) : .08;
    const back = leaving ? gone2 : 0;
    drawn.set(sin(yaw), 0, cos(yaw)).multiplyScalar(back);
    figure.position.lerp(drawn, snap ? 1 : 1 - Math.exp(-6 * dt));

    // Mood pose, then the standing pose over it. The follower makes one long, soft gesture of each change.
    for (let i = 0; i < LENGTH; i++) {
      let sum = 0;
      for (const m of MOODS) sum += POSES[m][i] * w[m];
      goal[i] = lerp(sum, POSES.stand[i], smoothstep(stand, .05, .8));
      pose[i] = ease(pose[i], goal[i], 5.2);
    }
    const breath = sin(t * 1.35), slow = sin(t * .53 + .6), look = 1 - stand;
    nod = f.mood === 'approved' && live ? sin(PI * clamp(moodClock / 1.0, 0, 1)) ** 2 : 0;
    beat = ease(beat, live ? f.voice : .4 * w.speaking, 16);

    // Feet.
    const pace = max(moving * min(1, speed * 1.7), walkAway * (1 - .3 * gone));
    gait = ease(gait, pace, 7);
    stride += dt * 5.6 * (.35 + .65 * gait) * Number(live);
    const sway = gait * sin(stride);
    const bob = u.uBob.value.set(.004 * slow + .012 * sway * stand, .0028 * breath - .012 * gait * sin(stride) ** 2, .004 * sin(t * .41));
    hips.position.set(0, lerp(1.045, .548, kneel), lerp(0, -.09, kneel)).add(bob);
    hips.rotation.y = 0;
    const slide = smoothstep(kneel, 0, .75);
    for (let i = 0; i < 2; i++) {
      const g = legs[i], s = i ? -1 : 1, phase = stride + (i ? PI : 0);
      g.hip.set(s * .082, 0, 0).add(hips.position);
      const swing = .12 * gait * sin(phase) * stand, lift = .055 * gait * max(0, cos(phase)) * stand;
      if (i) g.ankle.set(lerp(-.082, -.11, slide), lerp(.085, .15, smoothstep(kneel, .2, 1)) + .05 * sin(PI * slide) + lift, lerp(0, -.52, slide) + swing);
      else g.ankle.set(lerp(.082, .085, slide), .085 + .04 * sin(PI * slide) + lift, lerp(.02, .345, slide) + swing);
      const tuck = i ? smoothstep(kneel, .25, 1) : 0, heel = i ? 1.52 * tuck : 0;
      const roll = gait * stand * (.34 * max(0, -sin(phase)) * (cos(phase) > -.2 ? 1 : .6) - .12 * max(0, sin(phase)));
      // Whichever part of the sole is lowest rests on the floor.
      const tread = heel + max(0, roll);
      g.ankle.y = max(g.ankle.y, .016 + .071 * cos(tread) + .127 * sin(tread), .085 + .085 * sin(max(0, -roll)));
      if (i) c.set(-.04, -.3 * kneel, 1); else c.set(.1, .2 * kneel, 1);
      inward.copy(c);
      limb(g.hip, g.ankle, inward, THIGH, SHIN, g.knee, g.top, g.low);
      g.sole.position.copy(g.ankle);
      g.sole.rotation.set(heel + roll, i ? -.04 : .12 * kneel, 0);
      g.tip.rotation.x = -heel * .98 - max(0, roll) * .7;
      // The coat needs to know where the legs are, in the space of the hips.
      const from = u.uFrom.value, to = u.uTo.value;
      a.subVectors(g.hip, hips.position); from[i * 2].set(a.x, a.y, a.z, .083);
      a.subVectors(g.knee, hips.position); to[i * 2].set(a.x, a.y, a.z, .066);
      from[i * 2 + 1].set(a.x, a.y, a.z, .064);
      a.subVectors(g.ankle, hips.position); to[i * 2 + 1].set(a.x, a.y, a.z, .04);
    }

    // Torso and head.
    const P = 20, attend = w.listening + .7 * w.speaking + .8 * w['needs-you'];
    chest.rotation.set(pose[P + 1] + .012 * breath + .05 * nod, pose[P] + .02 * slow + attend * .22 * f.look.yaw * look - .13 * sway * stand, pose[P + 2] + .01 * slow, 'YXZ');
    chest.updateMatrix();
    above.updateMatrix();
    u.uChest.value.multiplyMatrices(chest.matrix, above.matrix);
    head.rotation.set(pose[P + 4] + .026 * sin(t * .8) + (.15 + .6 * attend) * f.look.pitch + .34 * nod - .07 * beat,
      pose[P + 3] + .05 * sin(t * .47) + (.12 + .72 * attend) * f.look.yaw * look, pose[P + 5] + .02 * slow, 'YXZ');

    // The rings. Thought spins the inner pair against each other, then they coast back to rest.
    orbit = ease(orbit, w.thinking * open, 3.4);
    if (w.thinking > .4 && live) spin += dt * 1.15 * w.thinking;
    else spin = ease(spin, Math.round(spin / (PI * 2)) * PI * 2, 2.2);
    const tip = w.listening;
    const turn1 = (-.1 + .05 * slow) * open, lean1 = lerp(lerp(.16, .62, tip), 1.42, fold);
    mounts[0].rotation.set(lean1, turn1, 0, 'YXZ');
    // Open, it leans on its saddle at the neck. Folded, it floats level as a halo.
    mounts[0].position.set(0, RINGS[0], 0).applyQuaternion(mounts[0].quaternion);
    mounts[0].position.y += .012;
    mounts[0].position.lerp(a.set(0, .052, 0), fold);
    const angles = [
      0,
      (1.02 + .06 * sin(t * .6) - .35 * tip + .1 * w.approved) * open,
      (-.86 + .05 * sin(t * .5 + 2) + .2 * w['needs-you']) * open + spin,
      (1.12 + .2 * sin(t * .9) * w.idle + .52 * beat + .5 * nod - .3 * tip) * open - spin * 2,
    ];
    for (let i = 1; i < 4; i++) mounts[i].quaternion.setFromAxisAngle(PIN_AXIS[i], angles[i]);
    // One telescoping stem always joins the outer ring to the neck.
    a.set(0, -RINGS[0], 0).applyQuaternion(mounts[0].quaternion).add(mounts[0].position);
    saddle.position.copy(a);
    saddle.quaternion.copy(mounts[0].quaternion);
    stem.scale.set(1, 1, max(.004, a.length()));
    stem.quaternion.setFromUnitVectors(inward.set(0, 0, 1), a.normalize());
    heart.position.copy(mounts[0].position);

    // Arms.
    for (let i = 0; i < 2; i++) {
      const g = arms[i], o = i * 10, s = g.s;
      g.shoulder.set(s * .174, .507, -.008).applyMatrix4(u.uChest.value);
      g.wrist.set(pose[o], pose[o + 1], pose[o + 2]);
      g.wrist.x += s * .05 * sin(PI * stand);
      if (!i) {
        g.wrist.y += (.007 * breath + .02 * beat * w.speaking) * look;
        g.wrist.x += .006 * slow * look;
      }
      g.wrist.z += -s * .11 * sway * stand;
      g.wrist.y += .012 * abs(sway) * stand;
      // A planted palm stays on the knee while the body breathes.
      if (i) g.wrist.addScaledVector(bob, -look);
      c.set(s * .42, -1, -.25 - .6 * stand);
      inward.copy(c);
      limb(g.shoulder, g.wrist, inward, UPPER, FORE, g.elbow, g.top, g.low);
      g.hand.position.copy(g.wrist);
      a.set(pose[o + 3], pose[o + 4], pose[o + 5]).normalize();
      b.set(pose[o + 6], pose[o + 7], pose[o + 8]);
      b.addScaledVector(a, -a.dot(b)).normalize();
      c.crossVectors(b, a);
      g.hand.quaternion.setFromRotationMatrix(basis.makeBasis(c, b, a));
      const closed = pose[o + 9];
      for (let k = 0; k < 5; k++) {
        // Speech opens the fingers in turn, one to a phrase beat.
        const count = (t * .78) % 1.6, unfold = live ? smoothstep(count, k * .2, k * .2 + .24) * (1 - smoothstep(count, 1.34, 1.6)) : k < 3 ? 1 : 0;
        const spoken = i ? 0 : w.speaking * look * (1 - unfold) * .95;
        g.curl[k] = closed + spoken + .03 * sin(t * .9 + k * .8) * (i ? .3 : 1);
      }
      for (let k = 0; k < 4; k++) {
        const [x, y, z] = KNUCKLES[k], q3 = g.curl[k + 1] + k * .055;
        bend[0] = q3 * .8 - .06; bend[1] = q3 * .95 + .1; bend[2] = q3 * .6 + .08;
        finger(g.fingers, k * 3, x * s, y, z, s * (.13 - k * .085) * (1 - .6 * min(1, q3)), 0, lengths[k], .0091 - (k === 3 ? .001 : 0), bend);
      }
      bend[0] = .3 + g.curl[0] * .22; bend[1] = .1 + g.curl[0] * .4; bend[2] = .08 + g.curl[0] * .4;
      finger(g.fingers, 12, s * .034, .011, .045, s * (.82 - .45 * min(1, g.curl[0])), s * -.5, THUMB, .0104, bend);
      g.fingers.instanceMatrix.needsUpdate = true;
    }

    // The star. It slips out between the rings, waits above the palm, and is sent.
    root.updateWorldMatrix(true, true);
    core.setFromMatrixPosition(heart.matrixWorld);
    hover.set(0, .03, .118).applyMatrix4(arms[0].hand.matrixWorld);
    root.worldToLocal(hover);
    root.worldToLocal(drawn.copy(core));
    const near = .135 - .075 * w.listening - .02 * w.speaking;
    hover.y += near + .008 * sin(t * 1.1) * (1 - w['needs-you']);
    cycle = live ? (f.mood === 'idle' ? (cycle + dt) % 13 : damp(cycle % 13, 3, 4, dt)) : 3;
    const send = smoothstep(cycle, 7.4, 10.2), fresh = smoothstep(cycle, 10.4, 12.8);
    let level = 1, held = open * (1 - w.thinking * smoothstep(orbit, .05, .8));
    a.copy(hover);
    if (cycle > 10.3) {
      held *= fresh;
      level = smoothstep(cycle, 10.4, 10.9);
    } else {
      a.y += .3 * send * send;
      a.x += .11 * send;
      a.z += .06 * sin(send * PI);
      level = 1 - smoothstep(send, .72, 1);
    }
    const release = live ? smoothstep(moodClock, .35, 2.1) : .8;
    a.y += w.approved * .13 * release;
    a.x += w.approved * .03 * release;
    a.lerpVectors(drawn, a, held);
    a.y += .05 * sin(held * PI);
    a.y = min(a.y, 1.77);
    const far = hypot(a.x, a.z);
    if (far > .57) { a.x *= .57 / far; a.z *= .57 / far; }
    if (snap) starAt.copy(a); else starAt.lerp(a, 1 - Math.exp(-(held < .99 ? 14 : 9) * dt));
    star.mesh.position.copy(starAt);
    tint.copy(champagne).lerp(amber, w['needs-you']).lerp(mint, w.approved);
    if (snap) starTint.copy(tint); else starTint.lerp(tint, 1 - Math.exp(-6 * dt));
    if (w['needs-you'] > .5) starTint.lerp(amber, .1);
    const here = 1 - u.uGone.value, pulse = w['needs-you'] * (.12 + .12 * sin(t * 2.1));
    level *= here * smoothstep(held, .0, .22);
    star.uniforms.tint.value.copy(starTint);
    star.uniforms.level.value = level * (1 + pulse);
    star.uniforms.size.value = .2 * (1 + .25 * w.approved + .3 * w['needs-you'] - .3 * w.listening + .12 * beat + .12 * sin(PI * send));
    star.uniforms.turn.value = t * 2.3;
    star.mesh.visible = level > .01;

    glowLevel = ease(glowLevel, (.95 + .22 * w.listening + .5 * beat + .2 * orbit) * (1 - .25 * fold), 7);
    const cu = cloud.uniforms;
    cu.clock.value = t; cu.orbit.value = orbit; cu.flat_.value = fold; cu.voice.value = beat;
    cu.spin.value = spin; cu.level.value = glowLevel * here * (.62 + .2 * f.night);
    haze.material.opacity = (.1 + .1 * f.night) * glowLevel * here;
    haze.scale.set(.34, lerp(.34, .13, fold), 1);

    u.uTime.value = t; u.uNight.value = f.night; u.uStand.value = stand;
    u.uClear.value = max(gait * stand, smoothstep(sin(stand * PI * 2) ** 2, .0, .35));
    u.uDrag.value.set(0, 0, -.1 * gait * stand);
    star.mesh.getWorldPosition(u.uStar.value);
    u.uCore.value.copy(core);
    u.uStarTint.value.copy(starTint).multiplyScalar(level * (1.5 + .7 * f.night));
    u.uCoreTint.value.copy(champagne).multiplyScalar(glowLevel * here * (.75 + .5 * f.night));
  }
  return { root, update };
}

// Pelvis-space drape, 72 x 40 points, int16 at 20,000 units a metre. Simulated against this exact skeleton.
const KNEEL =
  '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';
const MID =
  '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';
const STAND =
  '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';
