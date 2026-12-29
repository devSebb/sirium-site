import {
  Bone,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  TorusGeometry,
  Uint16BufferAttribute,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { PI, sin, cos, sqrt, abs, min, max, exp } = Math;
const turn = PI * 2;
const clamp = (x: number) => min(1, max(0, x));
function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const sq = (a: number) => a * a;
const bell = (a: number) => exp(-a * a);
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);
function group(parent: Group, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function fit(parent: Group, m: Material, ...parts: BufferGeometry[]) {
  for (const g of parts) g.deleteAttribute('uv');
  const mesh = new Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts), m);
  parent.add(mesh);
  return mesh;
}

function surface(n: number, rows: number, point: (u: number, v: number) => Vector3, closed = true) {
  const p: number[] = [],
    index: number[] = [];
  const stride = closed ? n : n + 1;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < stride; i++) {
      const a = p.length / 3,
        b = j * stride + ((i + 1) % stride);
      const v = point(i / n, j / rows);
      p.push(v.x, v.y, v.z);
      if (j && i < n) index.push(a - stride, b - stride, b, a - stride, b, a);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Each station is [height, half width, half depth, fore/aft, lateral offset].
function loft(rows: number[][], n = 64, carve?: (p: Vector3, a: number, v: number) => void) {
  return surface(n, rows.length - 1, (u, v) => {
    const [y, w, d = w, z = 0, x = 0] = rows[Math.round(v * (rows.length - 1))];
    const a = u * turn,
      p = vec(x + w * sin(a), y, z + d * cos(a));
    carve?.(p, a, v);
    return p;
  });
}

function cord(points: Vector3[], radius: number | ((t: number) => number), steps = 36, facets = 8) {
  const path = new CatmullRomCurve3(points);
  const { normals, binormals } = path.computeFrenetFrames(steps, false);
  const centres = path.getSpacedPoints(steps);
  return surface(facets, steps, (u, v) => {
    const i = Math.round(v * steps),
      r = typeof radius === 'number' ? radius : radius(v);
    return centres[i]
      .clone()
      .addScaledVector(normals[i], r * cos(turn * u))
      .addScaledVector(binormals[i], r * sin(turn * u));
  });
}
const ring = (r: number, t: number) => new TorusGeometry(r, t, 8, 80).deleteAttribute('uv');

// Object-space strata flow uninterrupted across the turned sections. Sporadic
// lens-shaped vugs are shaded darker along the top lip, like undercut stone.
function limestone(base: number) {
  const m = finish(base, 0.64, 0.025, TONE.travertine, 0);
  if (base === TONE.concrete) m.color.lerp(new Color(TONE.walnut), 0.42);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 quarry;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n quarry = position;');
    shader.fragmentShader =
      /* glsl */ `
      varying vec3 quarry;
      float hashRock(vec2 p) {
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float grain(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hashRock(i),hashRock(i+vec2(1,0)),f.x),
          mix(hashRock(i+vec2(0,1)),hashRock(i+1.),f.x),f.y);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
      #include <color_fragment>
      vec2 s=vec2(quarry.x+.72*quarry.z,quarry.y+.13*quarry.x-.055*quarry.z);
      s.y+=.057*grain(s*6.)+.009*grain(s*29.);
      float bed=grain(s*vec2(6.,78.));
      float grit=grain(s*420.);
      vec2 cell=s*vec2(94.,151.);
      float seed=hashRock(floor(cell));
      vec2 delta=fract(cell)-.5;
      float pit=(1.-smoothstep(.04,.225,length(delta)))*smoothstep(.87,.99,seed);
      float fade=1.-smoothstep(.4,1.2,length(fwidth(cell)));
      diffuseColor.rgb*=.8+.12*bed+.102*grain(s*vec2(26.,350.))+.07*grit
        -fade*pit*(.31+delta.y*2.5);
    `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
      #include <emissivemap_fragment>
      // By night the guardian's own staves light it: high and to one side, so the carving models.
      totalEmissiveRadiance *= .3 + 1.25 * pow(max(0., dot(normal, normalize(vec3(-.42,.5,.76)))), 1.6);
      totalEmissiveRadiance += diffuseColor.rgb * (.028 + .12 * pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.));
    `,
        );
  };
  return m;
}

// Back of hand at -Z. A shallow cup in the palm continues into four
// individually tapered fingers. Their tips make one descending arc.
function palm() {
  const parts = [
    loft(
      [
        [-0.023, 0],
        [-0.014, 0.032, 0.023],
        [0.015, 0.043, 0.023],
        [0.051, 0.057, 0.024],
        [0.079, 0.055, 0.021],
        [0.087, 0.05, 0.017],
        [0.094, 0],
      ],
      32,
      (p) => (p.z += 3.6 * sq(p.x)),
    ),
  ];
  for (let k = 0; k < 4; k++) {
    const x = (k - 1.5) * 0.023,
      l = [0.07, 0.092, 0.101, 0.091][k];
    parts.push(
      surface(12, 14, (u, t) => {
        const r = (0.0125 + k * 0.00052) * (1 - 0.34 * t) * sqrt(max(0, 1 - sq(max(0, (t - 0.9) * 10))));
        return vec(
          x * (1 + 0.38 * t) + r * sin(turn * u),
          0.067 + l * t,
          0.004 + 3.6 * x * x + 0.022 * t * t + 0.017 * t * (1 - k / 3) + r * cos(turn * u),
        );
      }),
    );
  }
  parts.push(
    cord(
      [vec(0.018, 0.014, 0.002), vec(0.048, 0.029, 0.015), vec(0.08, 0.056, 0.028), vec(0.087, 0.088, 0.036)],
      (t) => 0.022 * (1 - 0.46 * t) * sqrt(1 - sq(max(0, 8 * t - 7))),
      20,
      12,
    ),
  );
  return mergeGeometries(parts);
}

/** Two bones that never change length. Writes the elbow, and pulls an impossible target into range. */
const along = vec(0, 0, 0),
  out = vec(0, 0, 0);
function bend(shoulder: Vector3, wrist: Vector3, a: number, b: number, pole: Vector3, elbow: Vector3) {
  along.subVectors(wrist, shoulder);
  const d = min((a + b) * 0.995, max(abs(a - b) + 0.02, along.length()));
  along.normalize();
  wrist.copy(shoulder).addScaledVector(along, d);
  const k = (a * a - b * b + d * d) / (2 * d);
  out.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  elbow
    .copy(shoulder)
    .addScaledVector(along, k)
    .addScaledVector(out, sqrt(max(0, a * a - k * k)));
}
/** Stand an object at a point with +Y along `up` and +Z as near `front` as it can be. */
const ax = vec(0, 0, 0),
  ay = vec(0, 0, 0),
  az = vec(0, 0, 0),
  frame = new Matrix4();
function stand(o: Object3D, at: Vector3, up: Vector3, front: Vector3) {
  ay.copy(up).normalize();
  az.copy(front).addScaledVector(ay, -front.dot(ay)).normalize();
  ax.crossVectors(ay, az);
  o.position.copy(at);
  o.quaternion.setFromRotationMatrix(frame.makeBasis(ax, ay, az));
}
function mirror(g: BufferGeometry) {
  g.scale(-1, 1, 1);
  const ix = g.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i);
    ix.setX(i, ix.getX(i + 1));
    ix.setX(i + 1, a);
  }
  return g;
}

// The thumb is the last sweep in a hand and stays with the palm when the fingers fold.
const THUMB = 21 * 12;
const UPPER = 0.205,
  FORE = 0.2,
  HAND = 0.78,
  L = UPPER + FORE;
/** Sleeve and hand in one skin: a narrow upper arm opening to a wide bell above the wrist. */
function limb(side: number) {
  const rows = [
    [-0.03, 0.03],
    [-0.02, 0.05],
    [0.02, 0.06],
    [0.09, 0.056],
    [0.16, 0.051],
    [0.2, 0.05],
    [0.23, 0.052],
    [0.27, 0.058],
    [0.31, 0.066],
    [0.345, 0.075],
    [0.366, 0.0815],
    [0.37, 0.078],
    [0.36, 0.069],
    [0.32, 0.05],
    [0.31, 0.026],
    [0.35, 0.025],
    [L + 0.012, 0.0255],
  ];
  const sleeve = loft(rows, 48, (p, a, v) => {
    const k = 1 + smooth(0.25, 0.65, v) * (1 - smooth(0.68, 0.82, v)) * 0.035 * cos(10 * a);
    p.x *= k;
    p.z *= k * 0.94;
  });
  const g = mergeGeometries([sleeve, palm().scale(HAND, HAND, HAND).translate(0, L + 0.01, 0)]);
  if (side > 0) mirror(g);
  const p = g.getAttribute('position'),
    knuckle = L + 0.01 + 0.074 * HAND,
    ids: number[] = [],
    amounts: number[] = [];
  const stops = [UPPER - 0.024, UPPER + 0.024, L - 0.002, knuckle + 0.005],
    widths = [0.023, 0.023, 0.022, 0.011];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    let a = 0,
      w = 0;
    for (let k = 0; k < (i >= p.count - THUMB ? 3 : 4); k++) {
      const e = smooth(stops[k] - widths[k], stops[k] + widths[k], y);
      if (e > 0) {
        a = k;
        w = e;
      }
    }
    ids.push(a, a + 1, 0, 0);
    amounts.push(1 - w, w, 0, 0);
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(ids, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(amounts, 4));
  return g;
}

/** Where a hand goes. x is measured outward from the midline, so one pose serves either side. */
interface Pose {
  wrist: number[];
  fingers: number[];
  palm: number[];
  pole: number[];
  curl: number;
}
const DOWN = vec(0, -1, 0);
const pose = (wrist: number[], fingers: number[], palm: number[], pole: number[], curl: number): Pose => ({
  wrist,
  fingers,
  palm,
  pole,
  curl,
});
const EASY = pose([0.285, 0.945, 0.12], [0.16, -1, 0.3], [-0.5, 0.1, 0.8], [0.7, 0, -1], 0.22);
const HEART = pose([0.07, 1.16, 0.195], [-0.86, 0.42, 0.02], [0, 0, -1], [1, -0.7, 0], 0.12);
const OPEN = pose([0.29, 1.075, 0.225], [0.62, 0.2, 0.72], [-0.2, 0.9, 0.35], [0.7, -1, -0.2], 0.15);
const JOY = pose([0.345, 1.3, 0.14], [0.5, 0.86, 0.12], [-0.15, 0.1, 1], [0.8, -1, 0], 0.06);
const TUCK = pose([0.15, 0.93, 0.08], [-0.1, -1, 0.05], [-1, 0, 0.1], [0.4, 0, -1], 0.3);
const ACTS: Record<Mood, Pose[]> = {
  idle: [EASY, EASY],
  listening: [HEART, EASY],
  thinking: [
    pose([0.055, 1.27, 0.2], [-0.25, 0.95, -0.2], [-0.45, 0.1, -0.9], [1, -0.7, 0.2], 0.95),
    pose([-0.035, 1.095, 0.2], [-1, 0.06, -0.04], [0, 0.35, -0.9], [1, -0.7, 0.1], 0.3),
  ],
  speaking: [OPEN, OPEN],
  'needs-you': [HEART, pose([0.33, 1.01, 0.2], [0.45, 0.1, 0.9], [0, 1, 0], [0.7, -0.6, -0.6], 0.3)],
  approved: [JOY, JOY],
  unbound: [TUCK, TUCK],
};
const MOVES = Object.keys(ACTS) as Mood[];

/** The rotunda's own doorway, as a closed line: straight jambs, a round head and a flat sill. */
function doorway(u: number, r: number, foot: number, spring: number): [number, number] {
  const jamb = spring - foot,
    arc = PI * r,
    sill = 2 * r,
    d = ((u % 1) + 1) % 1 * (2 * jamb + arc + sill);
  if (d < jamb) return [-r, foot + d];
  if (d < jamb + arc) {
    const a = PI - (d - jamb) / r;
    return [r * cos(a), spring + r * sin(a)];
  }
  if (d < 2 * jamb + arc) return [r, spring - (d - jamb - arc)];
  return [r - (d - 2 * jamb - arc), foot];
}

/** A stave: one sixth of a fluted column, cut to an arch at its outer end. Outer end at -Y. */
const FOOT = 0.27,
  HEAD = -0.205,
  WIDE = 0.086;
const half = (y: number) =>
  y < HEAD ? sqrt(max(0, sq(WIDE) - sq(y - HEAD))) : WIDE - 0.013 * smooth(HEAD + 0.05, FOOT, y);
const bow = (x: number) => sqrt(0.16 * 0.16 - x * x) - 0.16;
const channel = (x: number, y: number) => {
  const inside = smooth(1, 0.72, abs(x) / max(0.001, half(y))) * smooth(FOOT - 0.055, FOOT - 0.09, y);
  return -0.009 * inside * sqrt(0.5 - 0.5 * cos((x / 0.043) * turn + PI)) * smooth(HEAD - 0.062, HEAD - 0.03, y);
};
function stave() {
  const stations: number[] = [];
  for (let i = 0; i <= 16; i++) stations.push(HEAD - WIDE * cos((PI / 2) * (i / 16)));
  for (let i = 1; i <= 22; i++) stations.push(HEAD + ((FOOT - HEAD) * i) / 22);
  const body = surface(88, stations.length + 1, (u, v) => {
    const j = Math.round(v * (stations.length + 1));
    const end = j === 0 || j === stations.length + 1;
    const y = stations[min(stations.length - 1, max(0, j - 1))];
    // Round the loop: across the front, then back along the reverse.
    const front = u < 0.62,
      t = front ? (u / 0.62) * 2 - 1 : 1 - ((u - 0.62) / 0.38) * 2;
    const x = end ? 0 : t * half(y) * (front ? 1 : 0.985);
    const lip = 0.011 * (1 - sq(sq(sq(t))));
    return vec(x, y, bow(x) + (front ? lip + channel(x, y) : -lip * 0.7));
  });
  const edge: Vector3[] = [],
    inner: Vector3[] = [];
  for (let i = 0; i <= 72; i++) {
    const [x, y] = rim(i / 72, 0);
    edge.push(vec(x, y, bow(x) + 0.001));
  }
  for (let i = 0; i <= 60; i++) {
    const [x, y] = rim(i / 60, 0.017);
    inner.push(vec(x, y, bow(x) + 0.0125));
  }
  // An open line up one side, round the arch and down the other.
  function rim(t: number, inset: number): [number, number] {
    const top = FOOT - inset * 1.6,
      jamb = top - HEAD,
      r = WIDE - inset,
      whole = 2 * jamb + PI * r,
      d = t * whole;
    if (d < jamb) return [-(half(top - d) - inset), top - d];
    if (d < jamb + PI * r) {
      const a = PI + (d - jamb) / r;
      return [r * cos(a), HEAD + r * sin(a)];
    }
    const y = HEAD + (d - jamb - PI * r);
    return [half(y) - inset, y];
  }
  const brass = mergeGeometries([
    cord(edge, 0.0064, 110, 8),
    // Foot: a small moulded shoe that clasps the root, and a spine down the reverse.
    loft(
      [
        [FOOT - 0.032, 0.0665, 0.021, -0.004],
        [FOOT - 0.028, 0.0725, 0.026, -0.004],
        [FOOT - 0.012, 0.0725, 0.026, -0.004],
        [FOOT - 0.006, 0.069, 0.023, -0.004],
        [FOOT + 0.006, 0.069, 0.023, -0.004],
        [FOOT + 0.012, 0.063, 0.019, -0.004],
        [FOOT + 0.014, 0, 0, -0.004],
      ],
      36,
    ),
    cord([vec(0, FOOT, -0.009), vec(0, 0.05, -0.01), vec(0, HEAD, -0.0095), vec(0, HEAD - 0.06, -0.008)], 0.0055, 24),
    ring(0.024, 0.0045).translate(0, FOOT - 0.07, 0.013),
  ]);
  const line = mergeGeometries([
    cord(inner, 0.0036, 100, 6),
    loft(
      [
        [-0.017, 0],
        [0, 0.012, 0.007],
        [0.017, 0],
      ],
      6,
    ).translate(0, FOOT - 0.07, 0.013),
  ]);
  // The door that opens in one stave when a decision is waiting: dark within, lit beyond.
  const opening = (inset: number, sill: number, lift: number) =>
    surface(
      12,
      26,
      (u, v) => {
        const top = HEAD - WIDE + inset,
          y = top + (sill - top) * sq(v),
          x = (u * 2 - 1) * max(0, (y < HEAD ? sqrt(max(0, sq(WIDE - inset) - sq(y - HEAD))) : half(y) - inset));
        return vec(x, y, bow(x) + lift);
      },
      false,
    );
  const panel = opening(0.021, 0.155, 0.0132),
    room = opening(0.042, 0.13, 0.0142);
  return { body, brass, line, panel, room };
}

/** Where a stave stands: centre, then the way its arch points, the way its face looks, and its length. */
interface Station {
  at: Vector3;
  turn: Quaternion;
  long: number;
  wide: number;
}
function station(at: number[], arch: number[], face: number[], long: number, wide = 1): Station {
  const o = new Object3D();
  stand(o, vec(at[0], at[1], at[2]), vec(-arch[0], -arch[1], -arch[2]), vec(face[0], face[1], face[2]));
  return { at: o.position, turn: o.quaternion, long: long / 0.56, wide };
}
/** A stave radiating from a hub: `a` is measured from straight up, outward. */
function ray(hub: number[], a: number, start: number, long: number, forward = 0, face = [0, 0, 1]): Station {
  const d = vec(sin(a), cos(a), forward).normalize(),
    m = start + long / 2;
  return station([hub[0] + d.x * m, hub[1] + d.y * m, hub[2] + d.z * m], d.toArray(), face, long);
}

/** Seraph. A herm: the old kind of guardian, a bust growing out of a tapering pillar. Its face
 * looks out of a doorway, and its six wings are the staves of a column that can close round it. */
export function seraph(): Candidate {
  const root = new Group(),
    rig = group(root),
    figure = group(rig);
  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint),
    amber = new Color(TONE.amber);
  const robe = limestone(TONE.ceramic),
    rock = limestone(TONE.travertine);
  // Low enough that direct sun in the hall still leaves the flutes some shade to be drawn with.
  robe.color.lerp(new Color(TONE.travertine), 0.5).multiplyScalar(0.66);
  rock.color.multiplyScalar(0.72);
  robe.roughness = 0.5;
  // The staves are cut from a deeper bed of the same stone, so the figure stands off them.
  const pier = limestone(TONE.travertine);
  pier.color.lerp(new Color(TONE.concrete), 0.55).multiplyScalar(0.62);
  const gilt = finish(TONE.gilt, 0.26, 0.76, TONE.light, 0),
    bronze = finish(TONE.bronze, 0.4, 0.55),
    ink = finish(TONE.ink, 0.22, 0.47);
  ink.envMapIntensity = 0.5;
  ink.roughness = 0.34;
  const wick = finish(TONE.brass, 0.3, 0.2, TONE.light, 2);

  // ── Head: a dark face standing in a travertine niche.
  const head = group(figure, 0, 1.545, 0);
  const R = 0.158,
    SILL = -0.142,
    SPRING = 0.012;
  const FACE = 0.139;
  const swell = (x: number, y: number) =>
    0.074 + 0.058 * sqrt(max(0, 1 - 0.8 * sq(x / FACE) - 0.62 * sq((y - 0.005) / 0.15)));
  fit(
    head,
    ink,
    surface(120, 18, (u, v) => {
      const [x0, y0] = doorway(u, FACE, SILL + 0.018, SPRING),
        k = sin((min(1, v / 0.94) * PI) / 2);
      const x = x0 * k,
        y = -0.01 + (y0 + 0.01) * k;
      return vec(x, y, v > 0.95 ? 0.05 : swell(x, y) - 0.02 * smooth(0.9, 1, k));
    }),
  );
  // The hood closes behind like an apse, ribbed as a scallop shell from the crown down.
  const shell = (u: number, v: number) => {
    const wrap = v < 0.2 ? [1, 1.07, 1.075, 1.05, 1.02][Math.round(v * 24)] : 0;
    const [x, y] = doorway(u, R, SILL, SPRING);
    if (v < 0.19) return vec(x * wrap, -0.03 + (y + 0.03) * wrap, [0.066, 0.068, 0.092, 0.094, 0.07][Math.round(v * 24)]);
    const t = (v - 0.19) / 0.81,
      a = (t * PI) / 2,
      k = cos(a) ** 0.62;
    const rib = 1 + 0.035 * smooth(0.02, 0.3, t) * smooth(1, 0.7, t) * (abs(cos(turn * 5.5 * (u - 0.4) * 1.35)) - 0.5) * smooth(SILL + 0.02, SILL + 0.09, y);
    return vec(x * 1.03 * k * rib, -0.03 + (y + 0.03) * 1.03 * k * rib, 0.07 - 0.225 * sin(a));
  };
  fit(head, rock, surface(150, 24, shell));
  // A dark lining, so the gap round the glass never shows the room behind.
  fit(head, ink, surface(60, 10, (u, v) => shell(u, 0.21 + 0.79 * v)).scale(0.975, 0.975, 0.975));
  // Archivolt: wedge-cut stones round the opening, a brass bead inside, and a keystone.
  const wedges: BufferGeometry[] = [],
    bead: Vector3[] = [];
  for (let k = 0; k < 11; k++) {
    if (k === 5) continue;
    const a0 = PI - ((k + 0.045) * PI) / 11,
      a1 = PI - ((k + 0.955) * PI) / 11;
    wedges.push(
      surface(20, 4, (u, v) => {
        const a = a0 + (a1 - a0) * v,
          b = turn * u,
          q = (n: number) => Math.sign(n) * abs(n) ** 0.35;
        const end = v === 0 || v === 1 ? 0.86 : 1;
        const r = R + 0.0155 + 0.0205 * q(cos(b)) * end;
        return vec(r * cos(a), SPRING + r * sin(a), 0.09 + 0.019 * q(sin(b)) * end);
      }),
    );
  }
  fit(head, rock, ...wedges);
  for (let i = 0; i <= 120; i++) {
    const [x, y] = doorway(i / 120, R - 0.004, SILL, SPRING);
    bead.push(vec(x, y, 0.105));
  }
  const key = loft(
    [
      [-0.03, 0.0001, 0.0001],
      [-0.03, 0.019, 0.022],
      [-0.024, 0.021, 0.026],
      [0.032, 0.03, 0.03],
      [0.04, 0.028, 0.026],
      [0.04, 0.0001, 0.0001],
    ],
    4,
  )
    .rotateY(PI / 4)
    .scale(1.25, 1, 1.1)
    .translate(0, SPRING + R + 0.018, 0.092);
  const ears: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // Pilaster caps where the arch springs, and a sill that turns up at either end.
    ears.push(
      loft(
        [
          [-0.012, 0],
          [-0.012, 0.024, 0.026],
          [-0.004, 0.0275, 0.029],
          [0.006, 0.0275, 0.029],
          [0.012, 0.023, 0.025],
          [0.012, 0],
        ],
        24,
      ).translate(s * (R + 0.0145), SPRING - 0.012, 0.086),
      loft(
        [
          [-0.012, 0],
          [-0.012, 0.024, 0.026],
          [-0.004, 0.027, 0.029],
          [0.012, 0.024, 0.026],
          [0.012, 0],
        ],
        24,
      ).translate(s * (R + 0.012), SILL + 0.006, 0.086),
    );
    fit(
      head,
      rock,
      loft(
        [
          [SILL + 0.012, 0.0195, 0.021],
          [SPRING - 0.02, 0.0195, 0.021],
        ],
        28,
      ).translate(s * (R + 0.014), 0, 0.086),
    );
  }
  fit(head, gilt, key, cord(bead, 0.0058, 160, 8), ...ears);

  // Two lights for eyes. They open, narrow, close and smile.
  const lensShape = surface(26, 12, (u, v) => {
    const a = PI * v,
      b = turn * u;
    return vec(0.023 * sin(a) * sin(b), -0.041 * cos(a), 0.008 * sin(a) * cos(b));
  });
  const smile = lensShape.getAttribute('position').clone();
  for (let j = 0; j < smile.count; j++) {
    const x = smile.getX(j) / 0.023;
    smile.setY(j, smile.getY(j) * 0.2 + 0.014 - 0.024 * x * x);
  }
  lensShape.deleteAttribute('uv');
  lensShape.morphAttributes.position = [smile];
  const lens = finish(TONE.graphite, 0.3, 0.1, TONE.light, 2);
  const eyes = [-1, 1].map((s) => {
    const eye = group(head);
    eye.rotation.set(-0.04, s * 0.2, 0);
    const lamp = new Mesh(lensShape, lens);
    eye.add(lamp);
    const light = glow(TONE.light, 0.12, 0.37);
    light.position.z = 0.012;
    eye.add(light);
    return { s, eye, light, lamp };
  });

  // A solar dial for a halo: the one under the oculus, at the size of a head.
  const halo = group(figure);
  const ticks: BufferGeometry[] = [];
  for (let i = 0; i < 48; i++) {
    const tall = i % 6 ? 0.0055 : 0.015;
    ticks.push(
      loft(
        [
          [-tall, 0],
          [0, i % 6 ? 0.003 : 0.007, 0.004],
          [tall, 0],
        ],
        6,
      )
        .translate(0, 0.247, 0)
        .rotateZ((i * turn) / 48),
    );
  }
  fit(halo, gilt, ring(0.262, 0.006), ring(0.232, 0.004), ...ticks);
  const haloLine = fit(halo, wick, ring(0.239, 0.003));

  // The large dial that opens behind the staves on a yes.
  const dial = group(rig);
  const marks: BufferGeometry[] = [];
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    marks.push(
      loft(
        [
          [major ? -0.03 : -0.009, 0],
          [0, major ? 0.009 : 0.0035, 0.004],
          [major ? 0.03 : 0.009, 0],
        ],
        6,
      )
        .translate(0, 0.42, 0)
        .rotateZ((i * turn) / 60),
    );
  }
  fit(dial, wick, ring(0.445, 0.0055), ring(0.395, 0.0035), ...marks);

  // ── Body: a mantle with an arcaded hem over a fluted, tapering pillar.
  fit(
    figure,
    bronze,
    loft([
      [1.33, 0],
      [1.335, 0.075, 0.07],
      [1.365, 0.062, 0.058],
      [1.43, 0.058, 0.055],
      [1.45, 0],
    ]),
  );
  fit(
    figure,
    rock,
    loft(
      [
        [1.03, 0],
        [1.04, 0.112, 0.094],
        [1.1, 0.124, 0.1],
        [1.17, 0.136, 0.106],
        [1.25, 0.14, 0.1],
        [1.25, 0],
      ],
      240,
      (p, a) => {
        const k = 1 - 0.07 * sqrt(0.5 - 0.5 * cos(20 * a));
        p.x *= k;
        p.z *= k;
      },
    ),
  );
  const HEM = 1.118;
  // Ten round arches along the hem, one of them centred on the front.
  const arcade = (a: number) => {
    const across = abs(((abs(a / turn) * 10 + 0.5) % 1) - 0.5) * 2;
    return 0.044 * sqrt(max(0, 1 - sq(min(1, across / 0.8))));
  };
  const mantleRows = [
    [1.395, 0.062, 0.058],
    [1.398, 0.075, 0.069],
    [1.388, 0.092, 0.08],
    [1.37, 0.132, 0.096],
    [1.348, 0.18, 0.113],
    [1.318, 0.222, 0.13],
    [1.28, 0.247, 0.145],
    [1.24, 0.257, 0.154],
    [1.2, 0.261, 0.16],
    [1.16, 0.264, 0.165],
    [HEM, 0.267, 0.169],
    [HEM, 0.258, 0.16],
    [1.2, 0.247, 0.147],
    [1.27, 0.225, 0.13],
  ];
  const mantlePoint = (u: number, row: number) => {
    const [y, w, d] = mantleRows[row],
      a = -turn * u; // The rows run from the collar down, so go round the other way.
    const low = smooth(1.33, 1.17, y),
      pleat = 1 + 0.018 * low * -cos(10 * a);
    return vec(w * sin(a) * pleat, y + arcade(a) * smooth(1.25, HEM, y), d * cos(a) * pleat);
  };
  fit(figure, robe, surface(252, mantleRows.length - 1, (u, v) => mantlePoint(u, Math.round(v * (mantleRows.length - 1)))));
  const hem: Vector3[] = [],
    second: Vector3[] = [];
  for (let i = 0; i <= 252; i++) {
    const p = mantlePoint(i / 252, 10);
    hem.push(p);
    const q = mantlePoint(i / 252, 5);
    q.x *= 1.006;
    q.z *= 1.006;
    second.push(q);
  }
  fit(
    figure,
    gilt,
    cord(hem, 0.0062, 336, 7),
    cord(second, 0.0036, 160, 6),
    // Collar.
    loft([
      [1.39, 0.064, 0.06],
      [1.392, 0.079, 0.073],
      [1.404, 0.081, 0.075],
      [1.41, 0.07, 0.066],
      [1.426, 0.068, 0.064],
      [1.43, 0.073, 0.069],
      [1.437, 0.066, 0.063],
      [1.437, 0.055, 0.053],
    ]),
    // Belt: two mouldings with a light between them.
    loft([
      [1.03, 0.11, 0.093],
      [1.034, 0.132, 0.112],
      [1.046, 0.135, 0.114],
      [1.052, 0.124, 0.104],
      [1.064, 0.122, 0.103],
      [1.07, 0.129, 0.109],
      [1.08, 0.127, 0.107],
      [1.084, 0.11, 0.09],
    ]),
  );
  // The pillar. Twenty flutes that stop short of a plain band at each end.
  const COUNT = 20;
  const pillarRows = [
    [0.342, 0],
    [0.342, 0.103, 0.092],
    [0.348, 0.109, 0.098],
    [0.382, 0.111, 0.1],
    [0.39, 0.111, 0.1],
    [0.45, 0.1135, 0.1015],
    [0.55, 0.1175, 0.104],
    [0.65, 0.122, 0.107],
    [0.75, 0.128, 0.111],
    [0.84, 0.136, 0.117],
    [0.91, 0.144, 0.123],
    [0.955, 0.148, 0.126],
    [0.985, 0.146, 0.124],
    [1.005, 0.139, 0.118],
    [1.03, 0.128, 0.108],
    [1.034, 0],
  ];

  const pillar = loft(pillarRows, COUNT * 12, (p, a) => {
    const on = smooth(0.388, 0.42, p.y) * smooth(0.985, 0.95, p.y);
    const k = 1 - 0.1 * on * sqrt(0.5 - 0.5 * cos(COUNT * a));
    p.x *= k;
    p.z *= k;
  });
  fit(figure, robe, pillar);
  const shaftGlow: BufferGeometry[] = [];
  for (const k of [-2, -1, 0, 1, 2]) {
    // Fine brass reeds stand in the five front flutes, tallest in the middle.
    const a = (k * turn) / COUNT;
    const path: Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const y = 0.43 + ((0.86 - 0.075 * abs(k) - 0.43) * i) / 14;
      let j = 1;
      while (pillarRows[j + 1][0] < y) j++;
      const f = (y - pillarRows[j][0]) / (pillarRows[j + 1][0] - pillarRows[j][0]);
      const w = pillarRows[j][1] + (pillarRows[j + 1][1] - pillarRows[j][1]) * f,
        d = pillarRows[j][2] + (pillarRows[j + 1][2] - pillarRows[j][2]) * f;
      path.push(vec(w * sin(a) * 1.004, y, d * cos(a) * 1.004));
    }
    shaftGlow.push(cord(path, 0.0034, 30, 6));
  }
  fit(figure, wick, ...shaftGlow);
  // Base mouldings hang below the shaft on a gap of light.
  const base = group(figure);
  const shoe = [
    [0.206, 0],
    [0.206, 0.118, 0.108],
    [0.212, 0.126, 0.116],
    [0.23, 0.13, 0.119],
    [0.246, 0.126, 0.116],
    [0.252, 0.116, 0.106],
    [0.262, 0.109, 0.099],
    [0.276, 0.109, 0.099],
    [0.284, 0.114, 0.104],
    [0.296, 0.118, 0.108],
    [0.308, 0.114, 0.104],
    [0.312, 0.1, 0.092],
    [0.312, 0],
  ];
  fit(base, rock, loft(shoe, 72));
  fit(
    base,
    gilt,
    loft([[0.246, 0.122, 0.112], [0.25, 0.1235, 0.1135], [0.256, 0.119, 0.109], [0.258, 0.112, 0.102]], 72),
    loft([[0.198, 0], [0.198, 0.104, 0.095], [0.203, 0.121, 0.111], [0.21, 0.121, 0.111]], 64),
  );
  fit(base, wick, loft([[0.31, 0], [0.31, 0.088, 0.08], [0.344, 0.088, 0.08], [0.344, 0]], 48), loft([[0.19, 0], [0.19, 0.085, 0.077], [0.2, 0.09, 0.082], [0.2, 0]], 48));
  const tail = glow(TONE.light, 0.34);
  tail.position.set(0, 0.327, 0.05);
  base.add(tail);

  // The heart: her diamond in a little doorway of brass.
  const badge = group(figure, 0, 1.232, 0.166);
  badge.rotation.x = -0.12;
  const frameLine: Vector3[] = [];
  for (let i = 0; i <= 64; i++) {
    const [x, y] = doorway(i / 64, 0.036, -0.044, 0.008);
    frameLine.push(vec(x, y, 0.004));
  }
  fit(badge, gilt, cord(frameLine, 0.0055, 90, 8));
  fit(
    badge,
    ink,
    surface(64, 2, (u, v) => {
      const [x, y] = doorway(u, 0.036, -0.044, 0.008);
      return vec(x * v, y * v, 0.002);
    }),
  );
  ink.side = 2;
  fit(badge, wick, loft([[-0.031, 0], [0, 0.017, 0.01], [0.031, 0]], 6).translate(0, -0.002, 0.008));
  const heart = glow(TONE.light, 0.22);
  heart.position.z = 0.03;
  badge.add(heart);

  // ── Arms.
  const arms = [-1, 1].map((s) => {
    const bones = Array.from({ length: 5 }, () => new Bone());
    [0, UPPER, UPPER, L, L + 0.01 + 0.074 * HAND].forEach((y, i) => {
      bones[i].position.y = y;
      figure.add(bones[i]);
    });
    const mesh = new SkinnedMesh(limb(s), robe);
    mesh.frustumCulled = false;
    figure.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new Skeleton(bones));
    fit(
      bones[2] as unknown as Group,
      gilt,
      ring(0.0815, 0.0048)
        .rotateX(PI / 2)
        .scale(1, 1, 0.94)
        .translate(0, 0.366 - UPPER, 0),
      ring(0.0705, 0.0026)
        .rotateX(PI / 2)
        .scale(1, 1, 0.94)
        .translate(0, 0.322 - UPPER, 0),
    );
    return {
      s,
      bones,
      shoulder: vec(s * 0.186, 1.262, 0.004),
      elbow: vec(0, 0, 0),
      wrist: vec(0, 0, 0),
      goal: vec(0, 0, 0),
      up: vec(0, 0, 0),
      front: vec(0, 0, 0),
      pole: vec(0, 0, 0),
      x: new Spring(0, 110, 13),
      y: new Spring(0, 110, 13),
      z: new Spring(0, 110, 13),
    };
  });

  // ── Six staves. Every formation is written for the right-hand three and mirrored.
  const folded = [0.17, 0.5, 0.86].map((a, i) =>
    ray([0.085, 1.335, -0.24 + 0.032 * i], PI - a, 0.045, [0.63, 0.6, 0.55][i], 0.08 * i, [0.1 + 0.12 * i, 0, 1]),
  );
  const ear = [0.12, 0.72, 1.3].map((a, i) => ray([0.235, 1.375, -0.075], a, 0.05, [0.4, 0.4, 0.36][i], 0.42, [-0.75, 0.1, 1]));
  const fan = [0.56, 1.02, 1.5].map((a, i) => ray([0.02, 1.235, -0.175], a, [0.1, 0.09, 0.09][i], 0.5));
  const burst = [0.5, PI / 2, PI - 0.55].map((a, i) => ray([0, 1.21, -0.19], a, 0.07, [0.56, 0.5, 0.56][i]));
  const shut = [PI / 6, PI / 2, (5 * PI) / 6].map((a) =>
    station([0.268 * sin(a), 1.075, 0.255 * cos(a)], [0, 1, 0], [sin(a), 0, cos(a)], 0.74, 1.74),
  );
  const tablet = station([0.405, 1.31, 0.245], [0.05, 1, -0.1], [-0.12, 0.08, 1], 0.56, 1.08);
  const FORMATIONS: Record<Mood, Station[][]> = {
    idle: [folded, folded],
    listening: [folded, ear],
    thinking: [folded, folded],
    speaking: [fan, fan],
    'needs-you': [folded, [folded[0], folded[1], tablet]],
    approved: [burst, burst],
    unbound: [shut, shut],
  };
  const q = stave();
  const panelLight = finish(TONE.felt, 0.5, 0, TONE.amber, 0);
  panelLight.side = 2;
  const staves = Array.from({ length: 6 }, (_, i) => {
    const s = i < 3 ? 1 : -1,
      k = i % 3;
    const side = group(rig),
      wing = group(side);
    side.scale.x = s;
    const edge = wick.clone();
    wing.add(new Mesh(q.body, pier), new Mesh(q.brass, gilt), new Mesh(q.line, edge));
    const gleam = glow(TONE.light, 0.15);
    gleam.position.set(0, FOOT - 0.07, 0.03);
    wing.add(gleam);
    const stiff = 95 - 17 * k;
    return {
      side,
      wing,
      s,
      k,
      edge,
      gleam,
      x: new Spring(0, stiff, 12),
      y: new Spring(0, stiff, 12),
      z: new Spring(0, stiff, 12),
      long: new Spring(1, stiff, 14),
      wide: new Follow(1, 0.1),
    };
  });
  const panel = new Group();
  panel.add(new Mesh(q.panel, ink), new Mesh(q.room, panelLight));
  staves[2].wing.add(panel);
  const asking = glow(TONE.amber, 0.62, 0);
  asking.position.set(0, -0.04, 0.05);
  staves[2].wing.add(asking);
  // Points that bound a stave, for keeping the outer ends inside the figure's own cylinder.
  const limits = [
    [0, -0.292],
    [0.078, -0.23],
    [-0.078, -0.23],
    [0.075, 0],
    [-0.075, 0],
    [0.05, 0.28],
    [-0.05, 0.28],
  ];

  const gaze = new Follow(0, 0.14),
    pitch = new Follow(0, 0.13),
    lean = new Follow(),
    bank = new Follow(),
    voice = new Follow(0, 0.06),
    bloom = new Spring(0, 90, 10),
    held = new Spring(0, 110, 12);
  const reachDir = vec(0, 0, 0),
    foreDir = vec(0, 0, 0),
    hint = vec(0, 0, 0),
    point = vec(0, 0, 0),
    dynamic = new Object3D(),
    still = new Quaternion(),
    ACROSS = vec(1, 0, 0);
  let since = 9,
    last: Mood = 'idle';
  return {
    root,
    update(f) {
      const { weight: w, reduced, night, presence, travel } = f;
      const dt = reduced ? 0 : f.dt,
        t = reduced ? 0.6 : f.time,
        b = reduced ? 0 : f.beat;
      const { listening: hear, thinking: think, speaking: speak, approved: yes, unbound: off, 'needs-you': ask } = w;
      if (f.mood !== last) {
        last = f.mood;
        since = 0;
      }
      since = dt <= 0 ? 9 : since + dt;
      const v = voice.to(reduced ? 0.45 * speak : f.voice, dt),
        live = 1 - off,
        moving = reduced ? 0 : live;
      const wind = (f.mood === 'needs-you' || f.mood === 'approved') && since < 0.2 ? sin((PI * since) / 0.2) : 0;
      const glance = ask * bell((since - 0.5) / 0.22);
      const yaw = gaze.to(live * f.look.yaw, dt),
        nod = pitch.to(live * f.look.pitch, dt);
      const dx = bank.to(reduced ? 0 : Math.tanh(travel.x), dt),
        dz = lean.to(reduced ? 0 : Math.tanh(travel.z), dt);
      const breath = moving * sin(t * 1.7);
      const rise = smooth(0, 0.8, presence),
        open = smooth(0.1, 0.75, presence);
      const lift = 0.012 * breath - 0.012 * hear - 0.02 * wind - 0.11 * off + (reduced ? 0 : 0.009 * Math.tanh(travel.y));
      rig.visible = presence > 0.001;
      rig.position.y = 0.5 * (1 - rise) + lift * rise;
      rig.scale.set(open, max(0.001, rise), open);
      rig.rotation.y = 0.3 * yaw + (1 - rise) * 1.6;
      figure.rotation.set(0.07 * dz + 0.03 * ask - 0.035 * yes + 0.03 * wind, 0.07 * hear, -0.08 * dx - 0.045 * hear + 0.03 * think - 0.03 * ask);
      base.position.set(-0.02 * dx, -0.004 * breath + 0.012 * off - 0.006 * v, -0.02 * dz);

      head.position.set(0, 1.545 + 0.005 * breath - 0.018 * off, 0.004 + 0.02 * hear + 0.018 * ask);
      head.rotation.set(
        0.75 * nod + 0.05 * ask + 0.16 * think + 0.2 * off + 0.1 * wind + 0.07 * glance - 0.09 * yes + 0.035 * v * sin(t * 5.1),
        0.66 * yaw + 0.3 * think + 0.42 * glance,
        -0.2 * hear + 0.1 * think + 0.09 * ask + 0.055 * yes * sin(t * 3.4 + 0.5),
        'YXZ',
      );
      halo.position.set(0, 1.557 - 0.03 * off, -0.165);
      halo.rotation.set(-0.1 - 0.25 * think, 0.2 * yaw + 0.3 * think, (0.12 * t + 0.6 * think * sin(t * 0.8)) * moving + 0.25 * b);
      halo.scale.setScalar(max(0.01, (1 + 0.03 * v) * (1 - 0.35 * off)));
      halo.visible = off < 0.97;
      const spread = bloom.to(f.mood === 'approved' ? 1 : 0, dt);
      dial.visible = spread > 0.01;
      dial.scale.setScalar(max(0.01, 0.35 + 0.65 * spread));
      dial.position.set(0, 1.21, -0.225);
      dial.rotation.z = 0.7 * (1 - spread) + 0.05 * t * moving;

      const tint = wick.emissive.copy(gold).lerp(mint, yes);
      wick.emissiveIntensity = live * (1.25 + 0.5 * night + 1.1 * v + 0.7 * b * yes + 0.3 * think);
      haloLine.visible = live > 0.1;
      lens.emissive.copy(tint);
      lens.emissiveIntensity = live * (1.9 + 0.4 * night);
      robe.emissiveIntensity = 0.32 * night * live;
      rock.emissiveIntensity = 0.36 * night * live;
      pier.emissiveIntensity = 0.3 * night * live;
      gilt.emissiveIntensity = night * live * 0.16;
      heart.material.color.copy(tint);
      heart.material.opacity = (0.17 + 0.3 * night + 0.5 * v + 0.3 * b) * live;
      tail.material.color.copy(tint);
      tail.material.opacity = live * (0.34 + 0.3 * night + 0.2 * v);

      const blink = reduced ? 0 : bell((((t + 1.21) % 4.74) - 2.68) / 0.08);
      for (let i = 0; i < 2; i++) {
        const { eye, s, light, lamp } = eyes[i];
        const gx = 0.02 * yaw + 0.016 * glance + 0.016 * think,
          gy = -0.016 * nod - 0.012 * think;
        eye.position.set(s * 0.061 + gx, -0.012 + gy, 0.134 - 0.85 * sq(s * 0.061 + gx));
        eye.scale.set(1 + 0.4 * yes, max(0.02, (1 - 0.95 * blink) * (1 + 0.16 * hear - 0.42 * think + 0.07 * v - 0.93 * off)), 1);
        lamp.morphTargetInfluences![0] = yes;
        lamp.visible = off < 0.8;
        light.material.color.copy(tint);
        light.material.opacity = live * (0.36 + 0.24 * night) * (1 - 0.8 * blink);

        // Arms.
        const h = arms[i];
        h.goal.set(0, 0, 0);
        h.up.set(0, 0, 0);
        h.front.set(0, 0, 0);
        h.pole.set(0, 0, 0);
        let curl = 0;
        for (const m of MOVES) {
          const k = w[m];
          if (k < 0.0005) continue;
          const a = ACTS[m][i];
          h.goal.x += k * a.wrist[0];
          h.goal.y += k * a.wrist[1];
          h.goal.z += k * a.wrist[2];
          h.up.x += k * a.fingers[0];
          h.up.y += k * a.fingers[1];
          h.up.z += k * a.fingers[2];
          h.front.x += k * a.palm[0];
          h.front.y += k * a.palm[1];
          h.front.z += k * a.palm[2];
          h.pole.x += k * a.pole[0];
          h.pole.y += k * a.pole[1];
          h.pole.z += k * a.pole[2];
          curl += k * a.curl;
        }
        const lilt = speak * moving * sin(t * 2.3 + i * 1.7);
        h.goal.x += 0.022 * lilt + 0.012 * breath * w.idle;
        h.goal.y += speak * (0.05 * v * (i ? 1 : 0.7)) + 0.022 * lilt - 0.05 * wind + 0.006 * breath;
        h.wrist.set(h.s * h.x.to(h.goal.x, dt), h.y.to(h.goal.y, dt), h.z.to(h.goal.z, dt));
        h.up.x *= h.s;
        h.front.x *= h.s;
        h.pole.x *= h.s;
        bend(h.shoulder, h.wrist, UPPER, FORE, h.pole, h.elbow);
        const [upper, mid, fore, hand, digits] = h.bones;
        reachDir.subVectors(h.elbow, h.shoulder);
        foreDir.subVectors(h.wrist, h.elbow);
        stand(upper, h.shoulder, reachDir, h.pole);
        stand(hand, h.wrist, h.up, h.front);
        hint.crossVectors(hint.crossVectors(h.up, h.front), foreDir);
        stand(fore, h.elbow, foreDir, hint);
        mid.position.copy(h.elbow);
        mid.quaternion.slerpQuaternions(upper.quaternion, fore.quaternion, 0.5);
        digits.quaternion.setFromAxisAngle(ACROSS, curl + 0.05 * sin(t * 1.1 + i) * moving).premultiply(hand.quaternion);
        digits.position.set(0, 0.01 + 0.074 * HAND, 0).applyQuaternion(hand.quaternion).add(h.wrist);
      }

      const offered = held.to(f.mood === 'needs-you' ? 1 : 0, dt);
      const lamp = max(0, offered) * smooth(0.6, 1, presence);
      panel.visible = lamp > 0.02;
      panelLight.emissiveIntensity = lamp * (0.74 + 0.16 * sin(t * 3.2) * moving + 0.16 * night);
      asking.material.opacity = lamp * (0.2 + 0.1 * sin(t * 3.2) * moving + 0.25 * night);
      for (let i = 0; i < 6; i++) {
        const { wing, s, k, edge, gleam, x, y, z, long, wide } = staves[i];
        const plan = FORMATIONS[f.mood][s > 0 ? 1 : 0][k];
        let px = plan.at.x,
          py = plan.at.y,
          pz = plan.at.z,
          stretch = plan.long;
        still.copy(plan.turn);
        if (f.mood === 'thinking') {
          // A colonnade behind it, like the pipes of an organ. A wave runs from end to end: each
          // stave rises, turns once on its own axis and settles before the next has finished.
          const phase = t * 1.9 - (s > 0 ? k : -1 - k) * 0.8,
            go = smooth(-0.1, 0.9, sin(phase));
          dynamic.position.set([0.205, 0.345, 0.485][k], 1.02 - 0.045 * k + 0.13 * go, -0.2 + 0.03 * k);
          hint.set(sin(0.95 * go), 0, cos(0.95 * go));
          stand(dynamic, dynamic.position, DOWN, hint);
          px = dynamic.position.x;
          py = dynamic.position.y;
          pz = dynamic.position.z;
          still.copy(dynamic.quaternion);
          stretch = 0.96;
        }
        const idle = moving * sin(t * 1.7 - 0.5 - k * 0.55);
        py += 0.008 * idle;
        px += 0.007 * idle * (1 - ask);
        if (speak > 0.01) {
          const beat = v * (1 - 0.16 * k);
          px += speak * 0.045 * beat;
          py += speak * 0.03 * beat;
          stretch += 0.05 * beat * speak;
        }
        // Gather in before the two gestures that matter.
        px -= 0.05 * wind;
        pz -= 0.05 * dz * moving;
        wing.position.set(x.to(px, dt), y.to(py, dt), z.to(pz, dt));
        if (dt <= 0) wing.quaternion.copy(still);
        else wing.quaternion.slerp(still, 1 - Math.exp(-dt * (10.5 - 1.7 * k)));
        wing.scale.set(wide.to(f.mood === 'thinking' ? 0.8 : plan.wide, dt), long.to(stretch, dt), 1);
        for (const [lx, ly] of limits) {
          point.set(lx, ly, 0).multiply(wing.scale).applyQuaternion(wing.quaternion).add(wing.position);
          const d = Math.hypot(point.x, point.z),
            over = max(0, d - 0.58) / max(d, 0.001);
          wing.position.x -= point.x * over;
          wing.position.z -= point.z * over;
          wing.position.y -= max(0, point.y + lift - 1.838);
        }

        const reach = i === 2 ? ask : 0;
        edge.emissive.copy(tint).lerp(amber, reach);
        const turnTake = think * smooth(0.2, 0.95, sin(t * 1.9 - (s > 0 ? k : -1 - k) * 0.8));
        edge.emissiveIntensity = live * (1.2 + 0.7 * night + 1.5 * v + 1.2 * yes * b + 1.4 * turnTake + 0.5 * reach);
        gleam.material.color.copy(edge.emissive);
        gleam.material.opacity = live * (0.16 + 0.2 * night + 0.3 * v + 0.4 * turnTake + 0.4 * yes * b);
      }
    },
  };
}
