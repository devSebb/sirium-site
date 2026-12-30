import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler,
  Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, MathUtils, Matrix4, Mesh, MeshPhysicalMaterial,
  Quaternion, ShaderMaterial, SphereGeometry, TubeGeometry, Vector3, Vector4, type MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Hair, Skin } from './etch';
import { abs, bell, cos, cut, limit, pi, sin, type Section } from './form';
import { ink } from './instrument';
import { projection } from './projection';
import { sculpt } from './sculpt';

/**
 * Interval. Glazed ivory from the jaw down, with a harp carved out of the breastplate.
 * The soundboard is a lapis hollow; its strings run straight across the hollow, so they are the
 * only taut lines on a body made of curves. His face is light, thrown up from the brass neck ring.
 */

const STRINGS = 19;
const smooth = MathUtils.smoothstep;
const random = (n: number) => { const f = sin(n * 127.1 + 3.7) * 43758.5453; return f - Math.floor(f); };

/** Cubic through uneven stations, for sections that must be asked for at any height. */
function stations(rows: number[][]) {
  return (y: number, n: number) => {
    let k = 0;
    while (k < rows.length - 2 && y > rows[k + 1][0]) k++;
    const a = rows[Math.max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[Math.min(rows.length - 1, k + 2)];
    const t = limit((y - b[0]) / (c[0] - b[0]));
    const from = (c[n] - a[n]) * (c[0] - b[0]) / (c[0] - a[0]);
    const to = (d[n] - b[n]) * (c[0] - b[0]) / (d[0] - b[0]);
    return b[n] + t * (from + t * (3 * (c[n] - b[n]) - 2 * from - to + t * (2 * (b[n] - c[n]) + from + to)));
  };
}

const trunk = stations([
  [.792, .014, .018, -.004], [.803, .046, .050, -.004], [.835, .102, .079, -.006], [.875, .145, .097, -.008],
  [.92, .162, .103, -.009], [.965, .157, .099, -.008], [1.02, .139, .089, -.004], [1.075, .127, .083, .001],
  [1.135, .132, .088, .003], [1.205, .150, .098, .003], [1.285, .171, .107, .001], [1.345, .180, .105, -.004],
  [1.388, .179, .091, -.011], [1.416, .163, .077, -.016], [1.438, .127, .066, -.018], [1.454, .091, .060, -.016], [1.468, .068, .057, -.014],
]);

/** The breastplate. Angle 0 is the sternum and increases towards +X. x is exact, so any point
 * drawn on the front elevation can be laid on the surface. */
function torso(a: number, y: number, out: Vector3) {
  const s = sin(a), c = cos(a), w = trunk(y, 1), x = w * s, u = abs(x);
  let z = trunk(y, 3) + trunk(y, 2) * Math.sign(c) * Math.pow(abs(c), .8);
  const k = Math.min(1, abs(c) * 1.7);
  if (c > 0) {
    z += k * (.015 * bell((u - .078) / .055) * bell((y - 1.325) / .052) - .006 * bell(x / .013) * bell((y - 1.31) / .08)
      - .006 * bell((u - .07) / .05) * bell((y - 1.252) / .022) + .005 * bell(x / .055) * bell((y - 1.0) / .07)
      - .0025 * bell(x / .009) * bell((y - 1.09) / .08)
      - .005 * bell((u - .052 - .9 * (y - .855)) / .017) * bell((y - .915) / .05));
  } else {
    z += k * (.010 * bell(x / .017) * bell((y - 1.17) / .2) - .010 * bell((u - .088) / .045) * bell((y - 1.325) / .062)
      - .027 * bell((u - .073) / .052) * bell((y - .872) / .055) + .006 * bell(x / .012) * bell((y - .86) / .05));
  }
  return out.set(x, y, z);
}
const pa = new Vector3(), pb = new Vector3(), pc = new Vector3();
function outward(a: number, y: number, out: Vector3) {
  torso(a, y, pa);
  torso(a + .012, y, pb).sub(pa);
  torso(a, y + .002, pc).sub(pa);
  return out.crossVectors(pb, pc).normalize();
}
const facing = (x: number, y: number) => Math.asin(MathUtils.clamp(x / trunk(y, 1), -.985, .985));

type Sheet = (u: number, v: number, out: Vector3) => Vector3;
/** One smooth sheet. `keep` drops cells, which is how the harp is cut out of the shell. */
function sheet(cols: number, rows: number, loop: boolean, draw: Sheet, keep?: (cell: number[]) => boolean) {
  const xyz: number[] = [], uv: number[] = [], index: number[] = [], p = new Vector3();
  const n = loop ? cols : cols + 1;
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) {
    draw(i / cols, j / rows, p);
    xyz.push(p.x, p.y, p.z);
    uv.push(i / cols, j / rows);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * n + i, b = j * n + (i + 1) % n;
    index.push(a, b, b + n, a, b + n, a + n);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (keep) {
    // Normals come from the whole shell, so its edge under the frame stays quiet.
    const left: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      const t = index.slice(i, i + 3);
      if (keep(t)) left.push(t[0], t[1], t[2]);
    }
    g.setIndex(left);
  }
  return g;
}

function tube(points: Vector3[], radius: number, closed = false, sides = 6) {
  return new TubeGeometry(new CatmullRomCurve3(points, closed), Math.min(120, Math.ceil(points.length * 1.4)), radius, sides, closed);
}
/** A flush bearing with a turned dish and a small boss, facing +Z. */
function bearing(r: number, h: number) {
  return cut([[0, r * .98, r * .98], [h * .55, r, r], [h, r * .93, r * .93], [h * .92, r * .82, r * .82],
    [h * .62, r * .66, r * .66], [h * .6, r * .3, r * .3], [h * .85, r * .2, r * .2], [h * .95, 0, 0]], undefined, 24, 1)
    .rotateX(pi / 2);
}
const face = (g: BufferGeometry, at: Vector3, to: Vector3) =>
  g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), to)).translate(at.x, at.y, at.z);

/* ---------- the harp, drawn on the front elevation in metres ---------- */
const elevation = (points: number[][]) => {
  const n = points.length - 1;
  return (s: number, axis: number) => {
    const k = Math.min(n - 1, Math.max(0, Math.floor(s * n))), t = s * n - k;
    const at = (i: number) => i < 0 ? 2 * points[0][axis] - points[1][axis]
      : i > n ? 2 * points[n][axis] - points[n - 1][axis] : points[i][axis];
    const a = at(k - 1), b = at(k), c = at(k + 1), d = at(k + 2);
    return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  };
};
const neckRail = elevation([[-.138, 1.388], [-.083, 1.392], [-.022, 1.365], [.036, 1.316], [.086, 1.252], [.122, 1.176]]);
const footRail = elevation([[-.121, 1.166], [-.072, 1.138], [-.020, 1.113], [.032, 1.092], [.079, 1.076], [.115, 1.067]]);

function harp() {
  // Round the four corners by relaxing the outline, so the opening reads as carved by hand.
  let loop: number[][] = [];
  const side = 64;
  for (let i = 0; i < side; i++) loop.push([neckRail(i / side, 0), neckRail(i / side, 1), 1]);
  for (let i = 0; i < 20; i++) loop.push([MathUtils.lerp(neckRail(1, 0), footRail(1, 0), i / 20) + .006 * sin(pi * i / 20), MathUtils.lerp(neckRail(1, 1), footRail(1, 1), i / 20), 0]);
  for (let i = 0; i < side; i++) loop.push([footRail(1 - i / side, 0), footRail(1 - i / side, 1), 0]);
  for (let i = 0; i < 40; i++) loop.push([MathUtils.lerp(footRail(0, 0), neckRail(0, 0), i / 40) - .004 * sin(pi * i / 40), MathUtils.lerp(footRail(0, 1), neckRail(0, 1), i / 40), 0]);
  const n = loop.length;
  for (let pass = 0; pass < 14; pass++) loop = loop.map((p, i) => p.map((v, k) => .5 * v + .25 * (loop[(i + 1) % n][k] + loop[(i + n - 1) % n][k])));

  const inside = (x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = loop[i], b = loop[j];
      if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  };

  // The frame swells into the pin rail along the top, and turns down into the hollow.
  const at = new Vector3(), normal = new Vector3(), along = new Vector3(), away = new Vector3();
  const profile = [[1, -.004], [.97, .0012], [.86, .0048], [.62, .0066], [.34, .0062], [.1, .0068], [-.05, .0046], [-.1, 0], [-.1, -.018], [-.1, -.044]];
  const frame = sheet(n, profile.length - 1, true, (u, v, out) => {
    const i = (n - Math.round(u * n)) % n, [x, y, top] = loop[i], [across, height] = profile[Math.round(v * (profile.length - 1))];
    const next = loop[(i + 1) % n], last = loop[(i + n - 1) % n], a = facing(x, y);
    torso(a, y, at);
    outward(a, y, normal);
    along.set(next[0] - last[0], next[1] - last[1], 0);
    away.set(-along.y, along.x, 0).normalize();
    away.addScaledVector(normal, -away.dot(normal)).normalize();
    return out.copy(at).addScaledVector(away, across * (.0125 + .012 * top)).addScaledVector(normal, height);
  });

  const lay = (rail: typeof neckRail, s: number, up: number, lift: number, out: Vector3) => {
    const x = rail(s, 0), y = rail(s, 1) + up, a = facing(x, y);
    outward(a, y, normal);
    return torso(a, y, out).addScaledVector(normal, lift);
  };
  const high = new Vector3(), low = new Vector3();
  const board = sheet(40, 24, false, (u, v, out) => {
    const s = -.035 + 1.07 * u;
    lay(footRail, s, -.004, 0, low);
    lay(neckRail, s, .004, 0, high);
    out.lerpVectors(low, high, v);
    out.z -= .012 + .017 * Math.pow(sin(pi * v), .8) + .003 * sin(pi * u);
    return out;
  });
  const chords = Array.from({ length: STRINGS }, (_, i) => {
    const s = .045 + .905 * Math.pow(i / (STRINGS - 1), .94);
    const pin = lay(neckRail, s, .010, .0105, new Vector3());
    const pinNormal = normal.clone();
    return { pin, pinNormal, foot: lay(footRail, s, -.003, .0085, new Vector3()) };
  });
  return { frame, board, chords, inside };
}

/* ---------- light on glaze ---------- */
function lighting() {
  const u = {
    toRig: { value: new Matrix4() }, rise: { value: 3 }, night: { value: 0 }, lamp: { value: 1 }, chest: { value: 0 },
  };
  /** Every solid part shares a rising cut for arrival, the warm spill of the face on the collar,
   * and a grazing edge at night. */
  function glaze<T extends MeshStandardMaterial>(material: T, kind: 'ivory' | 'brass' | 'lapis' | 'seam') {
    material.customProgramCacheKey = () => 'interval-' + kind;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = 'uniform mat4 toRig; varying vec3 vRig, vCut;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec4 rigPoint = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          rigPoint = instanceMatrix * rigPoint;
        #endif
        vRig = (toRig * modelMatrix * rigPoint).xyz;
        vCut = position;`);
      const stone = kind !== 'lapis' ? '' : `
        vec3 q = vCut * 31.;
        float cloud = grain(q) * .55 + grain(q * 2.3 + 4.) * .3 + grain(q * 5.1) * .15;
        float vein = 1. - smoothstep(0., .055, abs(grain(q * vec3(.62, 1.05, .8) + cloud * 1.7) - .5));
        diffuseColor.rgb = mix(vec3(.010, .026, .165), vec3(.016, .058, .35), smoothstep(.25, .78, cloud));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.15, .25, .56), .34 * vein * smoothstep(.45, .7, cloud));
        float pyrite = (1. - smoothstep(.5, 1.6, fwidth(vCut.y) * 610.)) * smoothstep(.80, .87, grain(vCut * 610.)) * smoothstep(.40, .66, grain(q * 1.4 + 9.));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.95, .62, .22), .8 * pyrite);`;
      shader.fragmentShader = `
        uniform float rise, night, lamp, chest;
        varying vec3 vRig, vCut;
        float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float grain(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        ` + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vRig.y > rise) discard;` + stone)
        .replace('#include <opaque_fragment>', `
          float turn = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
          float edge = pow(turn, 2.6);
          vec3 cool = mix(vec3(.25, .31, .55), vec3(1., .62, .27), .5 - normal.x * .45);
          outgoingLight += night * (cool * .74 * edge + diffuseColor.rgb * vec3(.19, .155, .12));
          vec3 fromFace = vRig - vec3(0., 1.60, .035);
          float under = exp(-dot(fromFace, fromFace) * 46.);
          outgoingLight += vec3(1., .60, .22) * diffuseColor.rgb * under * lamp * (.55 + .5 * night);
          vec3 fromHarp = vRig - vec3(0., 1.23, .19);
          outgoingLight += vec3(1., .60, .24) * diffuseColor.rgb * exp(-dot(fromHarp, fromHarp) * 34.) * chest * (.22 + .5 * night);
          outgoingLight += vec3(1., .74, .38) * exp(-abs(rise - vRig.y) * 90.) * 1.7;
          #include <opaque_fragment>`);
    };
    return material;
  }
  return { u, glaze };
}

/* ---------- limbs ---------- */
interface Limb { upper: Group; lower: Group }
const down = new Vector3(), bend = new Vector3(), axis = new Vector3(), joint = new Vector3(), front = new Vector3(), basis = new Matrix4();
/** Two rigid bones. +Y runs down each bone and +Z is the side the pole points to. */
function solve(limb: Limb, root: Vector3, end: Vector3, pole: Vector3, a: number, b: number) {
  down.subVectors(end, root);
  const reach = MathUtils.clamp(down.length(), .12, a + b - .002);
  down.normalize();
  end.copy(root).addScaledVector(down, reach);
  bend.copy(pole).addScaledVector(down, -pole.dot(down)).normalize();
  const k = (a * a - b * b + reach * reach) / (2 * reach);
  joint.copy(root).addScaledVector(down, k).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - k * k)));
  for (const [part, from, to] of [[limb.upper, root, joint], [limb.lower, joint, end]] as const) {
    down.subVectors(to, from).normalize();
    front.copy(bend).addScaledVector(down, -bend.dot(down)).normalize();
    axis.crossVectors(down, front);
    part.position.copy(from);
    part.quaternion.setFromRotationMatrix(basis.makeBasis(axis, down, front));
  }
}

const UPPER = .276, FORE = .252, THIGH = .422, SHIN = .416, ANKLE = .088;
type Hand = { wrist: Vector3; fingers: Vector3; palm: Vector3; pole: Vector3; curl: number };
const hand = (wrist: number[], fingers: number[], palm: number[], pole: number[], curl: number): Hand => ({
  wrist: new Vector3(...wrist), fingers: new Vector3(...fingers).normalize(), palm: new Vector3(...palm).normalize(),
  pole: new Vector3(...pole).normalize(), curl,
});
// The offering hand is the one on the harp's long side. The other tunes, listens and rests.
const offering: Record<Mood, Hand> = {
  idle: hand([-.392, 1.172, .165], [-.84, .20, .34], [.12, .95, .22], [-.25, -1, -.32], .42),
  listening: hand([-.318, 1.045, .235], [-.42, .12, .86], [.22, .95, .05], [-.45, -1, -.5], .50),
  thinking: hand([-.262, .892, .055], [-.02, -1, .14], [.96, 0, -.2], [-.35, 0, -1], .55),
  speaking: hand([-.340, 1.205, .208], [-.70, .36, .58], [.24, .88, .28], [-.35, -1, -.35], .26),
  'needs-you': hand([-.338, 1.312, .205], [-.52, .30, .74], [.1, .95, -.2], [-.5, -1, -.15], .36),
  approved: hand([-.336, 1.02, .19], [-.72, -.10, .62], [.2, .93, .3], [-.4, -1, -.5], .34),
  unbound: hand([-.262, .876, .012], [.02, -1, .05], [1, 0, -.08], [-.3, 0, -1], .52),
};
const resting: Record<Mood, Hand> = {
  idle: hand([.272, .882, .030], [.02, -1, .13], [-.96, 0, -.2], [.4, 0, -1], .55),
  listening: hand([.184, 1.312, .134], [-.72, .66, -.06], [.03, .02, -1], [.9, -.8, -.1], .16),
  thinking: hand([.196, 1.196, .222], [-.80, .30, -.42], [-.35, -.35, -.85], [.9, -.8, -.15], .72),
  speaking: hand([.312, 1.052, .222], [.40, .14, .88], [-.30, .93, .05], [.45, -1, -.55], .34),
  'needs-you': hand([.270, .884, .040], [.04, -1, .16], [-.9, 0, -.3], [.4, 0, -1], .50),
  approved: hand([.172, .995, .134], [-.96, .10, -.02], [.02, .10, -1], [1, -.35, -.3], .20),
  unbound: hand([.262, .876, .012], [-.02, -1, .05], [-1, 0, -.08], [.3, 0, -1], .52),
};
const moods = Object.keys(offering) as Mood[];
const fingers = [ // across, along, three lengths, radius, extra curl
  [.027, .083, .041, .026, .021, .0084, .86], [.0092, .087, .045, .029, .022, .0087, .96],
  [-.0088, .084, .042, .027, .021, .0083, 1.06], [-.0260, .076, .033, .020, .018, .0074, 1.18],
  [.0255, .018, .043, .032, .026, .0100, .55],
];

export function create(): Candidate {
  const root = new Group(), figure = new Group(), body = new Group(), head = new Group();
  root.add(figure);
  figure.add(body);
  body.add(head);
  const { u: lit, glaze } = lighting();
  const ivory = glaze(new MeshPhysicalMaterial({ color: 0xd3c4aa, roughness: .42, clearcoat: .5, clearcoatRoughness: .2 }), 'ivory');
  const brass = glaze(finish(0xcda25c, .25, .9, 0xb0813f, .10), 'brass');
  const lapis = glaze(new MeshPhysicalMaterial({ color: 0x16348c, roughness: .30, clearcoat: .8, clearcoatRoughness: .1, side: DoubleSide }), 'lapis');
  const dark = glaze(finish(0x8a6b48, .6, .3), 'seam');
  const put = (parent: Group, geometry: BufferGeometry, material: MeshStandardMaterial) => {
    const mesh = new Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };
  const join = (parts: BufferGeometry[]) => {
    const flat = parts.map(p => { p.deleteAttribute('uv'); return p; });
    const merged = mergeGeometries(flat);
    for (const p of flat) p.dispose();
    return merged;
  };

  /* breastplate and harp */
  const { frame, board, chords, inside } = harp();
  const angleAt = (u: number) => 2 * pi * u - .46 * sin(2 * pi * u);
  const cols = 104, rows = 88;
  const cell = (k: number) => {
    const a = angleAt((k % cols) / cols), y = MathUtils.lerp(.792, 1.468, Math.floor(k / cols) / rows);
    return cos(a) > 0 && inside(trunk(y, 1) * sin(a), y);
  };
  const cutaway = new Uint8Array(cols * (rows + 1)).map((_, k) => Number(cell(k)));
  const shell = sheet(cols, rows, true, (u, v, out) => torso(angleAt(u), MathUtils.lerp(.792, 1.468, v), out),
    t => !t.some(k => cutaway[k]));
  const collar = cut([[1.436, .088, .070, -.016], [1.450, .080, .068, -.015], [1.470, .069, .066, -.012], [1.492, .0650, .0660, -.009],
    [1.507, .0632, .0642, -.007], [1.511, .0612, .0622, -.007], [1.506, .0585, .0595, -.007], [1.480, .0575, .058, -.008]],
    (p, a) => { p.y -= .007 * cos(a) * smooth(p.y, 1.44, 1.5); }, 48, 3);
  put(body, join([shell, collar]), ivory);
  put(body, board, lapis);

  const trace = (points: number[][], back = false) => new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0))).getPoints(points.length * 6).map(({ x, y }) => {
    const a = facing(x, y);
    return torso(back ? pi - a : a, y, new Vector3());
  });
  // A lapis blade down the spine answers the harp from behind.
  const bladeWidth = (v: number) => .0165 * Math.pow(sin(pi * (.03 + .94 * v)), .7) * (.62 + .5 * v);
  const bladeAt = (across: number, v: number, lift: number, out: Vector3) => {
    const y = 1.0 + .39 * v, a = pi - across * bladeWidth(v) / trunk(y, 1);
    torso(a, y, out);
    out.z -= lift + .003 * (1 - across * across);
    return out;
  };
  put(body, sheet(10, 44, false, (u, v, out) => bladeAt(2 * u - 1, v, .0040, out)), lapis);
  const metal: BufferGeometry[] = [frame, tube([...Array.from({ length: 16 }, (_, i) => bladeAt(-1, i / 15, .0040, new Vector3())),
    ...Array.from({ length: 16 }, (_, i) => bladeAt(1, 1 - i / 15, .0040, new Vector3()))], .0021, true)];
  for (const { foot } of chords) metal.push(new IcosahedronGeometry(.0030, 1).translate(foot.x, foot.y, foot.z));
  for (const side of [-1, 1]) {
    const to = new Vector3(side * .64, .20, .74).normalize();
    metal.push(face(bearing(.0205, .006), new Vector3(side * .181, 1.366, -.010).addScaledVector(to, .0545), to));
  }
  put(body, join(metal.map(g => g.index ? g.toNonIndexed() : g)), brass);
  const seams = [
    tube(trace([[.043, 1.446], [.072, 1.405], [.112, 1.355], [.140, 1.29], [.1415, 1.21], [.129, 1.13], [.117, 1.06], [.104, 1.0], [.092, .945]]), .0008, false, 4),
    tube(trace([[-.128, 1.150], [-.112, 1.08], [-.106, 1.0], [-.098, .945]]), .0008, false, 4),
    tube(trace([[-.040, 1.452], [-.066, 1.428], [-.082, 1.412]]), .0008, false, 4),
  ];
  for (const side of [-1, 1]) {
    seams.push(tube(trace([[side * .157, .972], [side * .128, .925], [side * .083, .868], [side * .042, .824], [side * .012, .803]]), .0014),
      tube(trace([[side * .046, 1.448], [side * .056, 1.36], [side * .105, 1.27], [side * .112, 1.16], [side * .075, 1.05], [side * .062, .975]], true), .0010, false, 4),
      tube(trace([[side * .157, .970], [side * .11, .945], [side * .045, .955], [side * .008, .93]], true), .0010, false, 4));
  }
  put(body, join(seams), dark);

  /* pins: little harp levers, so a turn can be seen */
  const lever = join([
    cut([[-.004, .0044, .0044], [.003, .0044, .0044], [.0055, .003, .003], [.006, 0, 0]], undefined, 10, 2).toNonIndexed(),
    new SphereGeometry(1, 8, 6).scale(.0068, .0026, .0024).translate(.0024, .0062, 0).toNonIndexed(),
  ]);
  const pins = new InstancedMesh(lever, brass, STRINGS);
  pins.frustumCulled = false;
  body.add(pins);

  /* strings: a fine core, and the blur a plucked string leaves around itself */
  const state = Array.from({ length: STRINGS }, () => new Vector4());
  const wires = { state: { value: state }, clock: { value: 0 }, night: lit.night, toRig: lit.toRig, rise: lit.rise };
  const wire = (steps: number, sides: number) => {
    const at: number[] = [], out: number[] = [], id: number[] = [], index: number[] = [], p = new Vector3();
    chords.forEach(({ pin, foot }, i) => {
      for (let j = 0; j <= steps; j++) for (let h = 0; h < sides; h++) {
        const start = at.length / 3, a = 2 * pi * h / sides;
        p.lerpVectors(foot, pin, j / steps);
        at.push(p.x, p.y, p.z);
        if (sides === 2) out.push(h * 2 - 1, 0, .5); else out.push(cos(a), 0, sin(a));
        id.push(i, j / steps);
        if (j === steps || (sides === 2 && h)) continue;
        const next = start - h + (h + 1) % sides;
        index.push(start, next + sides, next, start, start + sides, next + sides);
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(at, 3));
    g.setAttribute('normal', new Float32BufferAttribute(out, 3));
    g.setAttribute('course', new Float32BufferAttribute(id, 2));
    g.setIndex(index);
    return g;
  };
  const wireVertex = (blur: boolean) => `
    uniform vec4 state[${STRINGS}]; uniform float clock; uniform mat4 toRig;
    attribute vec2 course;
    varying vec3 vN, vEye; varying vec4 vState; varying float vSide, vLevel, vT;
    void main() {
      vState = state[int(course.x + .5)];
      vT = course.y; vSide = normal.x;
      float belly = sin(3.14159 * vT);
      float shake = sin(clock * 37. + course.x * 1.7) * belly + .32 * sin(clock * 61. + course.x) * sin(6.28318 * vT);
      vec3 q = position;
      ${blur ? 'q.x += normal.x * (.0026 + vState.x * belly * 1.25); q.z -= .0008;'
    : 'q += normal * mix(.00132, .00086, course.x / 18.); q.x += vState.x * shake;'}
      vec4 p = modelViewMatrix * vec4(q, 1.);
      vN = normalMatrix * normal; vEye = -p.xyz;
      vLevel = (toRig * modelMatrix * vec4(q, 1.)).y;
      gl_Position = projectionMatrix * p;
    }`;
  const hue = `
    vec3 hue(vec4 s) { return mix(mix(vec3(1., .56, .13), vec3(1., .36, .03), s.w), vec3(.12, .95, .50), s.z); }`;
  const core = new Mesh(wire(20, 5), new ShaderMaterial({
    uniforms: wires, vertexShader: wireVertex(false), fragmentShader: `
      uniform float night, rise; varying vec3 vN, vEye; varying vec4 vState; varying float vLevel, vT;` + hue + `
      void main() {
        if (vLevel > rise) discard;
        vec3 n = normalize(vN);
        float sun = max(0., dot(n, normalize(vec3(-.5, .3, .8))));
        vec3 metal = vec3(.80, .50, .17) * (.30 + .85 * sun) * (1. - .45 * night);
        gl_FragColor = vec4(metal + hue(vState) * vState.y * (.85 + .4 * sin(3.14159 * vT)), 1.);
        #include <colorspace_fragment>
      }` }));
  const blur = new Mesh(wire(14, 2), new ShaderMaterial({
    uniforms: wires, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: wireVertex(true), fragmentShader: `
      uniform float night, rise; varying vec4 vState; varying float vSide, vLevel, vT;` + hue + `
      void main() {
        if (vLevel > rise) discard;
        float body = pow(1. - abs(vSide), 1.4) + .35 * exp(-pow((abs(vSide) - .8) * 8., 2.)) * smoothstep(0., .002, vState.x);
        gl_FragColor = vec4(hue(vState) * body * vState.y * (.15 + .30 * night), 1.);
        #include <colorspace_fragment>
      }` }));
  core.frustumCulled = blur.frustumCulled = false;
  body.add(core, blur);
  const order = chords.map(({ pin, foot }, i) => [pin.distanceTo(foot), i]).sort((a, b) => b[0] - a[0]);
  const rank = new Float32Array(STRINGS);
  order.forEach(([, i], k) => { rank[i] = k; });
  const longest = order[0][1], tuned = [11, 14], source = 4;

  /* neck ring */
  const neckRing = new Group();
  neckRing.position.set(0, 1.505, -.007);
  body.add(neckRing);
  const beads = Array.from({ length: 24 }, (_, i) => {
    // Every fourth bead stands proud, so the turn of the ring can be seen.
    const a = i * pi / 12;
    return new IcosahedronGeometry(i % 4 ? .0017 : .0029, 1).translate(.0552 * sin(a), .0085, .0552 * cos(a));
  });
  put(neckRing, join([cut([[-.012, .0525, .0525], [.001, .0530, .0530], [.003, .0555, .0555], [.0065, .0540, .0540], [.0105, .0540, .0540],
    [.0135, .0552, .0552], [.0155, .0530, .0530], [.0155, .0500, .0500], [.012, .0465, .0465], [.004, 0, 0]], undefined, 64, 2).toNonIndexed(), ...beads]), brass);

  /* the face of light */
  const light = projection('slice', .022);
  head.position.set(0, 1.516, .001);
  head.scale.set(.965, 1.0, .98);
  const pen = new Engraving();
  const bust = sculpt('murmuration', pen);
  pen.patch(Skin, 44, 16, (u, v) => {
    const a = 2 * pi * u, y = -22 + 104 * v;
    const muscle = bell((abs(Math.atan2(sin(a), cos(a))) - .34 - 1.35 * v) / .26);
    const r = 46.5 + 2.5 * v - 2 * sin(pi * v) + 2.2 * muscle * smooth(v, .3, .7), apple = 3.4 * bell(a > pi ? (a - 2 * pi) / .2 : a / .2) * bell((y - 26) / 11);
    return [r * sin(a), y, -9.5 + 11 * v + (r + 1 + apple) * cos(a)];
  }, 1, true);
  const hairline = stations([[0, 197], [.42, 196], [.72, 192], [.98, 176], [1.2, 156], [1.36, 138], [1.56, 153], [1.95, 143], [2.4, 104], [2.8, 91], [3.15, 89]]);
  const hairAt = (a: number) => {
    const arc = abs(Math.atan2(sin(a), cos(a)));
    return hairline(arc, 1) + 2.2 * sin(9 * a + 1) + 1.6 * sin(17 * a);
  };
  const centre = new Vector3(0, 158, -20), scalp = new Vector3(), lift = new Vector3();
  const place = (a: number, y: number, thick: number) => {
    scalp.set(...bust.skull(a, y));
    lift.subVectors(scalp, centre).normalize();
    return scalp.addScaledVector(lift, thick);
  };
  // Tapered at the temples, soft and high over the crown.
  const fullness = (a: number, y: number) => 1.2 + 6.5 * smooth(y, hairAt(a) - 8, hairAt(a) + 26) * smooth(y, 128, 196) + 10 * smooth(y, 196, 238);
  pen.patch(Hair, 72, 20, (u, v) => {
    const a = 2 * pi * u, h = hairAt(a), y = h + (bust.height - .2 - h) * sin(v * pi / 2);
    const p = place(a, y, fullness(a, y) * .60 + .9 * sin(23 * a + 9 * v) * v);
    return [p.x, p.y, p.z];
  }, 60, true);
  const e1 = new Vector3(), e2 = new Vector3(), up = new Vector3(0, 1, 0), coil = new Vector3();
  const total = 350;
  for (let i = 0; i < total; i++) {
    const a = i * 2.399963, y = 92 + (bust.height - 93) * Math.pow((i + .5) / total, .84), h = hairAt(a);
    if (y < h - 5 * bell(sin(a / 2) / .5)) continue;
    const full = fullness(a, y), centreOf = place(a, y, full).clone(), n = lift.clone();
    e1.crossVectors(up, n);
    if (e1.lengthSq() < .01) e1.set(1, 0, 0);
    e1.normalize();
    e2.crossVectors(n, e1);
    const r = (3.5 + 5.6 * limit(full / 13)) * (.74 + .56 * random(i)), turn = 2 * pi * random(i + 900), hand = random(i + 77) > .5 ? 1 : -1;
    const rise = 2 + full * .72;
    const path = Array.from({ length: 8 }, (_, k): [number, number, number] => {
      const f = k / 7, t = turn + hand * f * 2.45 * pi, q = r * (1.08 - .42 * f);
      coil.copy(centreOf).addScaledVector(e1, q * cos(t)).addScaledVector(e2, q * sin(t) * .86)
        .addScaledVector(n, rise * (f - .35) + .55 * r * sin(t + 6 * random(i + 31)));
      return [coil.x, coil.y, coil.z];
    });
    pen.stroke(Hair, path, 1.45, 1.3, .30, [n.x, n.y, n.z], 2, 10);
  }
  pen.mount(head, light, 0, false);
  const ember = { value: 1 };
  head.traverse(node => {
    const material = (node as Mesh).material as ShaderMaterial | undefined;
    if (!material?.isShaderMaterial) return;
    material.uniforms.ember = ember;
    material.fragmentShader = 'uniform float ember;\n' + material.fragmentShader
      .replace('/ 6.8);', '/ 4.1);')
      .replace('c += pearl*exp(-abs(level-top)*78.)*1.6;', `
          float ax = abs(p.x);
          if (kind < .5) {
            // Brows, lips and lashes are drawn in warm shadow, with the section lines still crossing them.
            float bu = (ax - 33.) / 17.;
            float arch = 151.5 - .7*bu - 2.7*bu*bu;
            float hairs = .72 + .28*sin(p.x*3.1*sign(p.x) - p.y*2.3);
            float brow = smoothstep(-1.15,-.85,bu)*(1.-smoothstep(.75,1.25,bu))*exp(-pow((p.y-arch)/(3.3-1.1*bu),4.))*hairs*step(40.,p.z);
            c = mix(c, vec3(.075,.026,.006) + .12*c, .88*brow);
            float fy = p.y > 138. ? p.y : (p.y - 15.18)/.89;
            float mouth = 71. + 3.2*pow(p.x/22.,2.);
            float lip = exp(-pow(p.x/(21.-.35*abs(fy-mouth)),6.))*exp(-pow((fy-mouth+.6)/7.4,4.))*step(60.,p.z);
            c = mix(c, c*vec3(1.05,.70,.55) + vec3(.13,.030,.012), .75*lip);
            float cheek = exp(-pow((ax-40.)/17.,2.)-pow((p.y-106.)/15.,2.))*step(20.,p.z);
            c += vec3(.12,.045,.010)*cheek;
          } else if (kind > 5.5) {
            vec2 e = (grainUV - vec2(.5,.53))*vec2(30.,6.4);
            float d = length(e);
            float iris = 1.-smoothstep(4.3,4.9,d), pupil = 1.-smoothstep(1.7,2.2,d);
            float ray = .8 + .2*sin(atan(e.y,e.x)*19.);
            c = vec3(.50,.34,.19)*(.72+.28*sun)*(1.-.45*smoothstep(8.,15.,abs(e.x)));
            c = mix(c, mix(vec3(.46,.20,.045)*ray, vec3(.07,.022,.005), smoothstep(2.3,4.3,d)), iris);
            c = mix(c, vec3(.018,.007,.003), pupil);
            c *= .55 + .45*smoothstep(1.,.62,grainUV.y);
            c += vec3(1.,.93,.78)*(1.-smoothstep(.45,.85,length(e-vec2(-1.35,1.15))));
          } else if (kind < 1.5) {
            c = mix(c*c*1.25, c, .45) * vec3(1.,.90,.72);
            if (code.y > 30.) c *= .52;
          }
          c += pearl*exp(-abs(level-top)*78.)*1.6;`)
      .replace('flux*(', 'ember*flux*(')
      .replace('vec4(c * (1.-.14*dusk), 1.)', 'vec4(c * (1.-.14*dusk) * ember, 1.)');
  });

  /* arms, hands, legs, shoes */
  const limb = (parent: Group, upper: Section[], lower: Section[], upperShape?: Parameters<typeof cut>[1], lowerShape?: Parameters<typeof cut>[1]): Limb => {
    const result = { upper: new Group(), lower: new Group() };
    parent.add(result.upper, result.lower);
    put(result.upper, cut(upper, upperShape, 28, 2), ivory);
    put(result.lower, cut(lower, lowerShape, 28, 2), ivory);
    return result;
  };
  const turned = (r: number, reach: number, disc: number) => [new SphereGeometry(r, 18, 12).toNonIndexed(),
    ...[-1, 1].map(s => face(bearing(disc, .005), new Vector3(s * reach, 0, 0), new Vector3(s, 0, 0)).toNonIndexed())];
  const arms = [-1, 1].map(side => {
    const part = limb(body,
      [[-.061, 0, 0], [-.056, .021, .023], [-.038, .044, .047], [-.004, .0555, .0585], [.045, .0525, .056], [.10, .043, .049, -.002],
        [.155, .0385, .046, -.004], [.205, .035, .040, -.002], [.238, .0325, .0345], [.247, .029, .031], [.243, 0, 0]],
      [[.020, 0, 0], [.014, .027, .028], [.022, .0325, .033], [.055, .0385, .038, -.002], [.10, .037, .0355, -.002], [.155, .0295, .0285],
        [.205, .0235, .0225], [.228, .0225, .021], [.233, .019, .018], [.231, 0, 0]]);
    put(part.lower, join([...turned(.0305, .0262, .0262), cut([[.230, .0175, .0165], [.234, .0205, .0195], [.246, .0205, .0195], [.250, .017, .016]],
      undefined, 24, 2).toNonIndexed()]), brass);
    const palm = put(body, cut([[-.012, 0, 0], [-.010, .015, .013], [.002, .0205, .0145], [.022, .0290, .0150], [.045, .0355, .0140],
      [.066, .0370, .0120], [.080, .0350, .0100], [.087, .027, .007], [.089, 0, 0]], (p, a) => {
      // A pad under the thumb and a hollow in the palm.
      const thumb = -side * p.x;
      p.z += cos(a) > 0 ? .006 * bell((thumb - .017) / .012) * bell((p.y - .026) / .02) - .004 * bell(p.x / .018) * bell((p.y - .048) / .022) : 0;
      p.y -= .0045 * limit(-thumb / .035) * smooth(p.y, .05, .09);
    }, 24, 2), ivory);
    return { ...part, side, palm, shoulder: new Vector3(side * .181, 1.366, -.010), wrist: new Vector3() };
  });
  const bones = new InstancedMesh(cut([[0, 0, 0], [.03, .62, .62], [.12, .96, .96], [.3, 1, 1], [.6, .90, .88], [.86, .90, .86], [.96, .62, .6], [1, 0, 0]],
    undefined, 8, 2), ivory, 30);
  const knuckles = new InstancedMesh(new IcosahedronGeometry(1, 1), brass, 30);
  for (const mesh of [pins, bones, knuckles]) mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  bones.frustumCulled = knuckles.frustumCulled = false;
  body.add(bones, knuckles);

  const last = stations([[-.070, .004, .020], [-.064, .021, .058], [-.045, .0325, .092], [-.012, .0355, .112], [.025, .0355, .098], [.065, .0395, .072],
    [.110, .0450, .053], [.150, .0420, .043], [.180, .0320, .034], [.198, .0180, .025], [.205, .003, .017]]);
  const legs = [-1, 1].map(side => {
    const part = limb(figure,
      [[-.075, 0, 0], [-.062, .040, .046], [-.02, .073, .080], [.04, .0815, .091, .001], [.12, .0755, .087, .004], [.21, .0635, .074, .005],
        [.30, .0525, .060, .002], [.362, .0475, .052], [.396, .0450, .049], [.406, .039, .043], [.398, 0, 0]],
      [[.022, 0, 0], [.014, .037, .038], [.024, .0440, .046], [.075, .0480, .054, -.006], [.135, .0490, .061, -.013], [.20, .0425, .051, -.011],
        [.28, .0320, .037, -.004], [.342, .0280, .031], [.376, .0295, .034, .001], [.386, .0275, .031, .001], [.382, 0, 0]]);
    const knee = turned(.0385, .0335, .0190);
    knee.push(face(bearing(.0185, .006), new Vector3(0, -.008, .0355), new Vector3(0, 0, 1)).toNonIndexed());
    knee.push(cut([[.374, .024, .026], [.379, .0275, .030], [.394, .0275, .030], [.399, .024, .026]], undefined, 28, 2).toNonIndexed());
    put(part.lower, join(knee), brass);
    const shoe = new Group();
    figure.add(shoe);
    put(shoe, sheet(24, 32, true, (u, v, out) => {
      const z = -.070 + .275 * (.5 - .5 * cos(pi * v)), a = 2 * pi * u, s = sin(a), w = last(z, 1), h = last(z, 2);
      const inner = 1 + .10 * -side * cos(a) * bell((z - .13) / .06);
      return out.set(w * cos(a) * inner * (s > 0 ? 1 - .28 * s * s * smooth(h, .05, .1) : 1), .013 + (s > 0 ? Math.pow(s, .82) * (h - .013) : 0), z);
    }), ivory);
    const sole = (from: number, to: number, high: number) => sheet(5, 34, true, (u, v, out) => {
      const z = MathUtils.lerp(from, to, .5 - .5 * cos(pi * v)), w = last(z, 1) + .0025, k = Math.round(u * 5);
      const ends = Math.pow(sin(pi * MathUtils.clamp(v, .001, .999)), .35);
      const [x, y] = [[-1, high], [-1, .001], [1, .001], [1, high], [0, high + .001]][k % 5];
      return out.set(x * w * (from > -.06 || to < .1 ? ends : 1), y, z);
    }).toNonIndexed();
    put(shoe, join([sole(-.074, -.012, .017), sole(.030, .209, .0145), tube([[-.03, .070, .058], [-.018, .084, .049], [0, .089, .046], [.018, .084, .049], [.03, .070, .058]].map(p => new Vector3(...p)), .0012).toNonIndexed()]), brass);
    return { ...part, side, shoe, hip: new Vector3(side * .086, .912, -.006), ankle: new Vector3() };
  });

  /* what he holds in the air: three notes, or one amber bead still tied to its string */
  const noteShape = join([
    new SphereGeometry(1, 14, 10).scale(.0125, .0088, .0060).rotateZ(.38).toNonIndexed(),
    new CylinderGeometry(.0016, .0016, .044, 7).translate(.0108, .024, 0).toNonIndexed(),
    tube([new Vector3(.0108, .045, 0), new Vector3(.014, .037, .001), new Vector3(.0225, .030, .002), new Vector3(.0205, .019, .001)], .0022).toNonIndexed(),
  ]);
  const noteInk = ink(0xffbf5e);
  const notes = [0, 1, 2].map(() => {
    const note = new Mesh(noteShape, noteInk), halo = glow(0xff9d33, .095, .5);
    halo.position.set(.004, .012, 0);
    note.add(halo);
    body.add(note);
    return { note, halo };
  });
  const bead = new Mesh(cut([[-.022, 0, 0], [-.017, .0115, .0115], [-.004, .0185, .0185], [.010, .0125, .0125], [.022, .0045, .0045], [.030, 0, 0]], undefined, 24, 4), ink(0xffb23a));
  const beadHalo = glow(TONE.amber, .21, .8);
  bead.add(beadHalo);
  body.add(bead);
  const leash = { from: { value: new Vector3().lerpVectors(chords[source].foot, chords[source].pin, .62) }, to: { value: new Vector3() }, level: { value: 0 } };
  const thread = new Mesh(new CylinderGeometry(1, 1, 1, 5, 40, true), new ShaderMaterial({
    uniforms: leash, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `uniform vec3 from, to; varying float vT;
      void main() {
        vT = position.y + .5;
        vec3 mid = mix(from, to, .5) + vec3(.03, .03, .13);
        vec3 q = mix(mix(from, mid, vT), mix(mid, to, vT), vT) + vec3(position.x, position.z * .7, position.z) * .0019;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
      }`,
    fragmentShader: `uniform float level; varying float vT;
      void main() { gl_FragColor = vec4(vec3(1., .55, .13) * level * (.35 + .65 * vT), 1.);
        #include <colorspace_fragment>
      }` }));
  thread.frustumCulled = false;
  body.add(thread);
  const floor = glow(TONE.light, .9, .0);
  floor.position.y = .03;
  root.add(floor);

  const project = () => {
    lit.toRig.value.copy(root.matrixWorld).invert();
    light.shared.toRig.value.copy(lit.toRig.value);
  };
  root.traverse(node => { if (node instanceof Mesh) node.onBeforeRender = project; });

  /* ---------- performance ---------- */
  const q = new Quaternion(), q2 = new Quaternion(), m = new Matrix4(), chain = new Matrix4(), size = new Matrix4(), turnM = new Matrix4();
  const one = new Vector3(1, 1, 1), v = new Vector3(), y3 = new Vector3(), z3 = new Vector3(), x3 = new Vector3(), pole = new Vector3();
  const pivot = new Vector3(0, .92, 0), euler = new Euler(), harpHeart = new Vector3(-.02, 1.24, .13), palmAt = new Vector3();
  const hover = new Vector3(-.385, 1.555, .235), kneePole = new Vector3();
  let phase = 0, previous: Mood = 'idle', walk = 0, speed = 0, ringTurn = 0, pinTurn = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, t = live ? f.time : 1.1;
    if (previous !== f.mood) phase = 0;
    previous = f.mood;
    phase = live ? phase + f.dt : 3;
    const listen = w.listening, think = w.thinking, speak = w.speaking, ask = w['needs-you'], yes = w.approved, away = w.unbound;
    const voice = live ? f.voice : .55 * speak, beat = live ? f.beat : 0;
    const breath = sin(t * 1.5), slow = sin(t * .62 + .8);

    // Arrival: the glaze rises from the floor, the ring turns up the face, and the strings light in order of length.
    const here = f.presence, risen = smooth(here, 0, .42), strung = limit((here - .34) / .58), faced = smooth(here, .30, .64);
    root.visible = here > .002;
    lit.rise.value = here > .995 ? 3 : -.03 + 1.62 * risen;
    light.shared.top.value = here > .995 ? 3 : 1.49 + .34 * faced;
    head.visible = faced > .001;
    pins.visible = neckRing.visible = risen > .5;
    lit.night.value = light.shared.dusk.value = f.night;
    light.shared.clock.value = t;
    light.shared.voice.value = voice * .6;
    const awake = 1 - away;
    ember.value = (.13 + .87 * awake) * (1 + .10 * voice + .06 * beat * yes);
    lit.lamp.value = faced * awake;
    floor.material.opacity = .10 * faced * awake * (.4 + .6 * f.night);
    ringTurn += f.dt * (2.4 * (1 - here) + .55 * think + .06 * awake);
    neckRing.rotation.y = live ? ringTurn - 3.2 * (1 - smooth(here, .3, 1)) : .3;

    /* weight on one leg, chest leading */
    const pace = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.7) : 0;
    speed = live && f.dt > 0 ? MathUtils.damp(speed, pace, 9, f.dt) : pace;
    walk += f.dt * 7 * speed;
    const stride = sin(walk) * speed, bow = yes * (.075 + .10 * (live ? Math.exp(-phase * 1.3) * smooth(phase, 0, .3) : .3));
    const accent = speak * (.55 * voice + .45 * (.5 + .5 * sin(t * 1.9)));
    euler.set(.018 + .045 * listen + .035 * think + bow + .025 * away + .08 * speed * Math.sign(f.travel.z || 0),
      -.05 + .035 * slow + .10 * think - .10 * ask + .30 * listen * f.look.yaw + .07 * speak * sin(t * 1.3) + .3 * speed * Math.sign(f.travel.x),
      .022 + .007 * breath + .040 * listen - .030 * think + .085 * accent - .035 * ask - .02 * away - .045 * f.travel.x * Number(live));
    body.quaternion.setFromEuler(euler);
    v.copy(pivot).applyQuaternion(body.quaternion);
    const sink = .010 * think + .022 * yes + .006 * away + .010 * speed * cos(walk * 2);
    body.position.set(.018 + .006 * slow - .008 * ask, -.004 + .0028 * breath - sink, .004 * breath - .01 * yes).add(pivot).sub(v);

    for (const leg of legs) {
      const { side, hip, ankle, shoe } = leg;
      const swing = side * stride, raise = Math.max(0, side * cos(walk)) * speed;
      const ahead = side < 0 ? .062 : -.040;
      const toe = side < 0 ? -.40 : .36;
      ankle.set(side < 0 ? -.140 : .098, ANKLE + .052 * raise, ahead * (1 - .5 * speed) + .13 * swing);
      if (abs(f.travel.x) > .05 && live) ankle.x += .075 * swing * Math.sign(f.travel.x);
      shoe.position.set(ankle.x, ankle.y - ANKLE, ankle.z);
      shoe.rotation.set(.19 * raise, toe * (1 - .35 * speed), 0);
      kneePole.set(sin(toe) * .75, .05, 1);
      v.copy(hip).applyQuaternion(body.quaternion).add(body.position);
      solve(leg, v, ankle, kneePole, THIGH, SHIN);
    }

    /* hands */
    const settle = smooth(here, .5, .95);
    let slot = 0;
    for (const arm of arms) {
      const { side, palm, wrist, shoulder } = arm, poses = side < 0 ? offering : resting;
      wrist.set(0, 0, 0); y3.set(0, 0, 0); z3.set(0, 0, 0); pole.set(0, 0, 0);
      let curl = 0;
      for (const mood of moods) {
        const pose = poses[mood], k = w[mood] * settle + (mood === 'unbound' ? 1 - settle : 0);
        if (k < .0005) continue;
        wrist.addScaledVector(pose.wrist, k);
        y3.addScaledVector(pose.fingers, k);
        z3.addScaledVector(pose.palm, k);
        pole.addScaledVector(pose.pole, k);
        curl += pose.curl * k;
      }
      // Walking gathers the offered hand back towards the hip.
      if (side < 0) wrist.lerp(offering.thinking.wrist, .5 * speed);
      const open = side < 0 ? w.idle : 0;
      wrist.y += .006 * breath * (1 - away) + .013 * open * slow;
      wrist.x += .010 * open * sin(t * .8);
      wrist.z += -side * .07 * stride;
      if (side < 0) {
        wrist.addScaledVector(v.set(-.020, .050, .012), speak * voice);
        wrist.y += .012 * ask * sin(t * 1.7) + .02 * beat * ask;
        curl += .10 * open * sin(t * 1.1) - .12 * speak * voice;
      } else {
        wrist.addScaledVector(v.set(.018, .034, .0), speak * (.5 + .5 * sin(t * 2.3 + 1)) * (live ? 1 : .5));
        z3.x += .30 * think * sin(pinTurn * .9);
        wrist.y += .004 * think * sin(pinTurn * .9);
      }
      const settled = shoulder.y;
      shoulder.y += .0035 * breath - .012 * side * accent * -1;
      solve(arm, shoulder, wrist, pole, UPPER, FORE);
      shoulder.y = settled;
      y3.normalize();
      z3.addScaledVector(y3, -z3.dot(y3)).normalize();
      x3.crossVectors(y3, z3);
      palm.position.copy(wrist);
      palm.quaternion.setFromRotationMatrix(m.makeBasis(x3, y3, z3));
      m.setPosition(wrist);
      if (side < 0) palmAt.copy(wrist).addScaledVector(y3, .075).addScaledVector(z3, .02);
      for (let i = 0; i < 5; i++) {
        const [across, along, l0, l1, l2, r, more] = fingers[i], thumb = i === 4;
        chain.copy(m).multiply(turnM.makeTranslation(-side * across, along, thumb ? .006 : .001));
        chain.multiply(turnM.makeRotationZ(side * (thumb ? .72 - .25 * curl : .085 * (1.4 - i) * (1.15 - curl))));
        if (thumb) chain.multiply(turnM.makeRotationY(side * .5));
        const lengths = [l0, l1, l2];
        for (let j = 0; j < 3; j++) {
          const wave = live ? .035 * sin(t * 1.3 + i * .7) * awake : 0;
          chain.multiply(turnM.makeRotationX((curl * more + wave) * (thumb ? [.5, .7, .6][j] : [.55, 1.05, .75][j]) + (thumb ? .10 : .04)));
          const taper = r * (1 - .09 * j);
          bones.setMatrixAt(slot, size.makeScale(taper, lengths[j] - .0012, taper).premultiply(chain));
          knuckles.setMatrixAt(slot++, size.makeScale(taper * .86, taper * .72, taper * .84).premultiply(chain));
          chain.multiply(turnM.makeTranslation(0, lengths[j], 0));
        }
      }
    }
    bones.instanceMatrix.needsUpdate = knuckles.instanceMatrix.needsUpdate = true;

    /* head: attention first, then the harp */
    const attend = .30 * w.idle + .92 * listen + .72 * speak + .85 * ask + .7 * yes;
    const nod = yes * (live ? .30 * sin(Math.min(phase, 1.5) / 1.5 * 2 * pi) ** 2 : .12);
    head.rotation.set(.01 + f.look.pitch * attend + .29 * think + .30 * away + nod - .35 * bow - .025 * voice + .012 * breath,
      f.look.yaw * attend + (-.10 + .10 * slow) * w.idle + .27 * think - .10 * ask - euler.y * .8 * (1 - think),
      -.085 * w.idle - .13 * listen - .055 * think + .05 * speak * sin(t * 1.7) - .8 * euler.z * speak + .03 * ask, 'YXZ');

    /* strings. x swing, y light, z mint, w amber */
    wires.clock.value = live ? t : .3;
    const drift = think * Math.exp(-phase * .42);
    pinTurn += f.dt * (.5 + 2.2 * drift) * think;
    const ripple = live ? -2 + phase * 8.5 : 9;
    let sum = 0;
    for (let i = 0; i < STRINGS; i++) {
      const order = rank[i], onset = smooth(strung * (STRINGS + 5) - order, 0, 5);
      const near = bell((i - longest) / .8), trail = .35 * bell((i - longest) / 2.4);
      const spectrum = .5 + .5 * sin(t * 5.3 + i * .83) * sin(t * 2.1 - i * .37);
      const pair = tuned.includes(i) ? .55 + .45 * abs(cos(t * (1.1 + 5 * drift) * (i === tuned[0] ? 1 : 1 - .3 * drift))) : 0;
      const phrase = .45 + .55 * bell((i - 9 - 7 * sin(t * 1.9)) / 5);
      const wave = bell((i - ripple) / 2.1), afterglow = .42 * smooth(ripple - i, 0, 3) * (live ? .4 + .6 * Math.exp(-Math.max(0, phase - 2.4) * .7) : 1);
      const flash = 2.2 * onset * (1 - onset);
      const call = i === source ? 1 : 0;
      const swing = w.idle * .0040 * near * (.45 + .55 * breath) + listen * .0044 * spectrum * spectrum + think * .0040 * pair
        + speak * .0058 * voice * phrase + ask * .0022 * call * (.6 + .4 * sin(t * 1.7)) + yes * .0058 * wave + .003 * flash;
      const shine = w.idle * (.24 + .62 * near * (.6 + .4 * breath) + trail * .4) + listen * (.20 + .80 * spectrum) + think * (.10 + .95 * pair)
        + speak * (.28 + .95 * voice * phrase) + ask * (.12 + .95 * call) + yes * (.20 + 1.0 * wave + afterglow) + .05 * away;
      state[i].set(swing * onset * (1 - .45 * i / STRINGS), shine * onset + flash, yes * limit(wave * 1.6 + afterglow * 2.6), ask * (.25 + .75 * call));
      sum += shine * onset;
      const chord = chords[i];
      const turn = -.5 + i * .11 + (i === tuned[0] ? pinTurn : i === tuned[1] ? -pinTurn * .8 : 0) + 1.6 * (1 - onset);
      q.setFromUnitVectors(up, chord.pinNormal).multiply(q2.setFromAxisAngle(up, turn));
      pins.setMatrixAt(i, m.compose(chord.pin, q, one));
    }
    pins.instanceMatrix.needsUpdate = true;
    lit.chest.value = sum / STRINGS;

    /* notes: resting over the palm, drawn in while he listens, given out as he speaks */
    const ready = smooth(here, .86, 1) * awake;
    for (let i = 0; i < 3; i++) {
      const { note, halo } = notes[i];
      const cycle = live ? (t * .34 + i / 3) % 1 : .28 + i * .2;
      const fade = sin(pi * cycle) ** .6;
      const over = v.copy(palmAt).add(x3.set([-.052, .040, -.006][i], [.112, .082, .030][i] + .010 * sin(t * 1.25 + i * 2.1), [.0, .018, .036][i]));
      const inward = z3.set(.30 * f.look.yaw + .16 * (i - 1), 1.30 + .07 * sin(i * 2.4), .40).lerp(harpHeart, cycle);
      const outwards = y3.copy(harpHeart).lerp(over, smooth(cycle, 0, .62));
      outwards.y += .13 * cycle * cycle + .05 * sin(pi * cycle);
      const still = w.idle + yes, sumOf = Math.max(.001, still + listen + speak);
      note.position.set(0, 0, 0).addScaledVector(over, still / sumOf).addScaledVector(inward, listen / sumOf).addScaledVector(outwards, speak / sumOf);
      const grown = ready * (w.idle + .55 * yes + listen * fade * .8 + speak * fade * (.8 + .3 * voice));
      note.scale.setScalar(Math.max(.0001, grown * (1.08 - .1 * i)));
      note.visible = grown > .02;
      note.rotation.set(0, .35 * sin(t * .9 + i) - euler.y, .10 * sin(t * 1.1 + i * 1.8));
      halo.material.opacity = .34 + .2 * f.night + .2 * voice;
    }
    noteInk.color.setRGB(1, .56, .13).lerp(mintInk, .85 * yes);

    const freed = ask * (live ? smooth(phase, .05, 1.25) : 1);
    v.copy(leash.from.value).lerp(hover, freed);
    v.z += .10 * sin(pi * freed);
    v.y += .013 * sin(t * 1.7) * freed;
    bead.position.copy(v);
    bead.scale.setScalar(Math.max(.0001, ask * ready * (.55 + .45 * freed + .06 * sin(t * 3.4) * Number(live))));
    bead.visible = ask * ready > .01;
    beadHalo.material.opacity = .62 + .2 * sin(t * 3.4) * Number(live);
    leash.to.value.copy(v);
    leash.level.value = ask * ready * .8;
    thread.visible = bead.visible;
  } };
}
const mintInk = new Color(TONE.mint);
