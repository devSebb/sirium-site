import {
  BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, ExtrudeGeometry, Float32BufferAttribute,
  Group, MathUtils, Mesh, Path, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glow, TONE, type Candidate } from '../kit';
import { bell, cos, cut, limit, pi, sin } from './form';
import { Engraving } from './etch';
import { projection, type Finish } from './projection';
import { sculpt, type Bust } from './sculpt';
import { arm } from './tailor';

/** Foldout: a silver-haired guide in a folded ivory wrap, reading a rotunda into being. */

type Sheet = (u: number, v: number) => Vector3;

/** Ivory paper lit from within. Shares the clip plane and dusk of the portrait. */
function paper(m: Finish, color: number, o: { glow?: number; grain?: number; flow?: number } = {}) {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      toRig: m.shared.toRig, top: m.shared.top, dusk: m.shared.dusk,
      tint: { value: new Color(color) }, self: { value: o.glow ?? 0 }, grain: { value: o.grain ?? 0 },
      flow: { value: new Vector2() }, flows: { value: o.flow ?? 0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      uniform vec2 flow;
      uniform float flows;
      varying vec3 local, normalV, eye;
      varying float level;
      void main() {
        vec3 q = position;
        float fall = clamp((1.08 - q.y) / .85, 0., 1.);
        q.xz += flows * flow * fall * fall;
        vec4 p = modelViewMatrix * vec4(q, 1.);
        local = position;
        level = (toRig * modelMatrix * vec4(q, 1.)).y;
        normalV = normalMatrix * normal;
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float top, dusk, self, grain;
      varying vec3 local, normalV, eye;
      varying float level;
      void main() {
        if (level > top) discard;
        vec3 n = normalize(normalV), v = normalize(eye);
        if (dot(n, v) < 0.) n = -n;
        float key = max(0., dot(n, normalize(vec3(-.55, .62, .56))));
        float fill = max(0., dot(n, normalize(vec3(.85, .12, .3))));
        float rim = pow(1. - clamp(dot(n, v), 0., 1.), 2.6);
        float q = (local.y + .16 * local.x + .11 * local.z) * 210.;
        float line = (1. - smoothstep(.25, .8, fwidth(q))) * pow(.5 + .5 * cos(6.2832 * q), 6.);
        vec3 c = tint * (.2 + .06 * n.y + .66 * key + .2 * fill);
        c *= 1. - grain * .13 * line;
        c += vec3(1., .52, .16) * rim * .48;
        c += tint * vec3(1., .72, .42) * grain * .07 * exp(-abs(local.y - 1.16) * 4.);
        c = mix(c, c * vec3(.7, .62, .62) + vec3(1., .57, .2) * (.5 * rim + .035), dusk);
        c = mix(c, tint * (1.05 + .25 * rim), self);
        c += vec3(1., .78, .45) * exp(-abs(level - top) * 70.) * 1.4;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

function sheet(cols: number, rows: number, draw: Sheet) {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const p = draw(i / cols, j / rows);
    position.push(p.x, p.y, p.z);
    uv.push(i / cols, j / rows);
    if (i === cols || j === rows) continue;
    const k = j * (cols + 1) + i;
    index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
const tube = (points: Vector3[], radius: number, steps = points.length * 4, sides = 5) =>
  new TubeGeometry(new CatmullRomCurve3(points), steps, radius, sides);
const along = (n: number, f: (t: number) => Vector3) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
const merge = (parts: BufferGeometry[]) => {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
};
function put(parent: Group, geometry: BufferGeometry, material: ShaderMaterial) {
  const mesh = new Mesh(geometry, material);
  parent.add(mesh);
  return mesh;
}

/* ---------- The wrap ---------- */

const WAIST = 1.075;

const RIDGE = 17 / 23;
/** The skirt as a surface of angle (0 is front) and fall (0 waist, 1 hem). `out` lifts a panel off it. */
function skirt(a: number, v: number, out = 0) {
  const hem = .245 + .055 * cos(a) * cos(a) - .035 * sin(a) + .025 * sin(3 * a + .8);
  const y = MathUtils.lerp(WAIST, hem, v);
  const flare = Math.pow(v, .82);
  // Bias folds: a sharp ridge and a long return, winding down the fall.
  const k = (11 * a / (2 * pi) + 2.1 * v) % 1;
  const phase = k < 0 ? k + 1 : k;
  const fold = (phase < RIDGE ? phase / RIDGE : (1 - phase) / (1 - RIDGE)) - .5;
  const depth = .034 * Math.pow(v, 1.15) * (.72 + .28 * sin(2 * a + 1));
  const rx = .126 + .17 * flare + fold * depth + out;
  const rz = .092 + .14 * flare + fold * depth + out;
  return new Vector3(sin(a) * rx, y, -.012 - .018 * v + cos(a) * rz);
}

/* [height, half width, half depth, centre z] */
const chestRows = [
  [1.04, .128, .093, -.01], [1.092, .122, .092, -.009], [1.18, .137, .108, -.001], [1.29, .158, .125, .006],
  [1.375, .184, .108, -.002], [1.418, .176, .088, -.012], [1.447, .136, .074, -.015], [1.475, .071, .06, -.016],
  [1.492, .047, .047, -.014],
];
function chest(a: number, y: number, out = 0) {
  let k = 0;
  while (k < chestRows.length - 2 && y > chestRows[k + 1][0]) k++;
  const b = chestRows[k], c = chestRows[k + 1];
  const t = limit((y - b[0]) / (c[0] - b[0]));
  const w = MathUtils.lerp(b[1], c[1], t) + out, d = MathUtils.lerp(b[2], c[2], t) + out;
  return new Vector3(sin(a) * w, y, MathUtils.lerp(b[3], c[3], t) + cos(a) * d);
}

function dress(skirtRoot: Group, torso: Group, ivory: ShaderMaterial, lining: ShaderMaterial, skin: ShaderMaterial, edge: ShaderMaterial) {
  put(skirtRoot, sheet(253, 46, (u, v) => skirt((u - 2.1 * v / 11) * 2 * pi, v)).toNonIndexed(), ivory).geometry.computeVertexNormals();
  const panels: BufferGeometry[] = [], seams: BufferGeometry[] = [];
  // Three turned leaves of the wrap. Each has a root on the skirt, a free point and a lifted edge.
  const leaf = (from: number, to: number, high: number, point: number, low: number, lift: number) => {
    const at = (u: number, v: number) => {
      const top = high + .05 * u;
      const bottom = u < .72 ? MathUtils.lerp(low, point, u / .72) : MathUtils.lerp(point, top + .06, (u - .72) / .28);
      return skirt(MathUtils.lerp(from, to, u) + .09 * v * sin(pi * u), MathUtils.lerp(top, bottom, v),
        .009 + lift * Math.pow(u, 1.4) * (.3 + .7 * sin(pi * v * .9)));
    };
    panels.push(sheet(30, 20, at));
    seams.push(tube(along(20, t => at(t, 1)), .0022, 60), tube(along(16, t => at(1, t)), .0016, 40));
  };
  leaf(-.62, 1.05, .012, .66, .07, .038);
  leaf(-1.15, .7, .19, .86, .27, .028);
  leaf(-.3, -1.9, .012, .6, .08, .032);
  put(skirtRoot, merge(panels), lining);
  for (let i = 0; i < 11; i++) {
    seams.push(tube(along(24, t => {
      const v = .2 + .8 * t;
      // The ridge of fold i: solve 11a/2π + 2.1v = i + .74.
      return skirt((i + RIDGE - 2.1 * v) * 2 * pi / 11, v, .0015);
    }), .00085, 46, 4));
  }
  seams.push(tube(along(120, t => skirt(t * 2 * pi - pi, 1, .002)), .0022, 220));
  put(skirtRoot, merge(seams), edge);

  put(torso, sheet(72, 36, (u, v) => chest(u * 2 * pi - pi, MathUtils.lerp(1.04, 1.492, v))), ivory);
  const trims: BufferGeometry[] = [];
  // The open throat.
  put(torso, sheet(14, 20, (u, v) => {
    const y = MathUtils.lerp(1.305, 1.488, v);
    const half = .02 + .46 * Math.pow(v, 1.1);
    return chest((u * 2 - 1) * half, y, .0025);
  }), skin);
  const lapels: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const at = (u: number, v: number) => {
      const y = MathUtils.lerp(1.105, 1.478, v);
      // Inner edge crosses the body below the breast, then opens to the throat.
      const inner = v < .54 ? s * MathUtils.lerp(-.34, .03, v / .54) : s * MathUtils.lerp(.03, .52, (v - .54) / .46);
      const breadth = .1 + .72 * bell((v - .7) / .27) - .2 * bell((v - .74) / .035) * u;
      const roll = .006 + .019 * bell((v - .7) / .3) * sin(pi * (.2 + .8 * u)) + (s > 0 ? .004 : 0);
      return chest(inner + s * breadth * u, y + .014 * u * bell((v - .76) / .2), roll);
    };
    lapels.push(sheet(10, 36, at));
    trims.push(tube(along(24, t => at(0, t)), .0019, 60), tube(along(24, t => at(1, t)), .0013, 60));
  }
  // A collar that stands behind the neck and falls onto the shoulders.
  const collar = (u: number, v: number) => {
    const a = .66 + u * (2 * pi - 1.32);
    const back = .5 - .5 * cos(a);
    const r = .049 + .04 * v;
    return new Vector3(sin(a) * r * 1.15, 1.488 + .036 * back * (1 - .6 * v) - .026 * v, -.014 + cos(a) * r);
  };
  lapels.push(sheet(40, 6, collar));
  trims.push(tube(along(40, t => collar(t, 1)), .0012, 80));
  put(torso, merge(lapels), lining);
  // Obi: a wide tucked band with two crisp creases.
  const sash = (u: number, v: number) => chest(u * 2 * pi - pi, 1.055 + .062 * v + .008 * sin(u * 2 * pi), .008 + .003 * sin(pi * v));
  put(torso, sheet(72, 6, sash), lining);
  for (const v of [0, .55, 1]) trims.push(tube(along(60, t => sash(t, v)), .0014, 120, 4));
  put(torso, merge(trims), edge);

  put(torso, cut([[1.44, .075, .058, -.016], [1.485, .047, .046, -.016], [1.53, .042, .043, -.01],
    [1.575, .041, .04, -.004], [1.605, .03, .03, 0]], undefined, 32, 4), skin);
}

/* ---------- Head ---------- */

/** Warm skin over the engraved planes: lashes and lids stay drawn, lips take colour. */
function complexion(m: Finish) {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { toRig: m.shared.toRig, top: m.shared.top, dusk: m.shared.dusk },
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      attribute vec3 pattern;
      varying vec3 local, normalV, eye;
      varying vec2 grainUV;
      varying float level, kind;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        local = position * 1000.;
        grainUV = uv;
        kind = pattern.x;
        level = (toRig * modelMatrix * vec4(position, 1.)).y;
        normalV = normalMatrix * normal;
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float top, dusk;
      varying vec3 local, normalV, eye;
      varying vec2 grainUV;
      varying float level, kind;
      void main() {
        if (level > top) discard;
        vec3 n = normalize(normalV), v = normalize(eye);
        if (dot(n, v) < 0.) n = -n;
        float key = max(0., dot(n, normalize(vec3(-.55, .62, .56))));
        float fill = max(0., dot(n, normalize(vec3(.85, .12, .3))));
        float rim = pow(1. - clamp(dot(n, v), 0., 1.), 2.6);
        vec3 tint = vec3(.66, .34, .15);
        vec2 lips = vec2(local.x / 21., (local.y - 70.) / 8.);
        vec2 cheek = vec2((abs(local.x) - 43.) / 18., (local.y - 104.) / 15.);
        float front = smoothstep(45., 70., local.z);
        tint = mix(tint, vec3(.5, .13, .08), exp(-dot(lips, lips) * 1.6) * front);
        tint = mix(tint, vec3(.7, .24, .12), .45 * exp(-dot(cheek, cheek)) * front);
        vec3 c = tint * (.34 + .07 * n.y + .66 * key + .28 * fill) + vec3(1., .52, .16) * rim * .42;
        c = mix(c, c * .76 + vec3(1., .57, .2) * (.45 * rim + .035), dusk);
        if (kind > 2.5 && kind < 3.5) c = vec3(.09, .03, .012);
        if (kind > 5.5) {
          vec2 q = (grainUV - .5) * vec2(3.3, 1.);
          float iris = 1. - smoothstep(.34, .46, length(q));
          c = mix(vec3(.72, .55, .36), vec3(.07, .028, .012), iris);
          c += vec3(1., .9, .7) * exp(-dot(q - vec2(-.13, .14), q - vec2(-.13, .14)) * 160.);
        }
        c += vec3(1., .78, .45) * exp(-abs(level - top) * 70.) * 1.4;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

function portraitHead(head: Group, m: Finish, silver: ShaderMaterial, shine: ShaderMaterial, brass: ShaderMaterial) {
  const pen = new Engraving();
  const bust: Bust = sculpt('index', pen);
  pen.mount(head, m, 5, false);
  // Keep the sculpted surface, and give it the same soft light as her hands.
  const [face, aura] = head.children as Mesh[];
  head.remove(aura);
  face.material = complexion(m);
  const S = pen.stretch;
  const mm = (x: number, y: number, z: number) =>
    new Vector3(x, y - (S - 1) * Math.max(0, 138 - y), z < 0 ? z * .806 : z).multiplyScalar(.001);
  const height = bust.height;
  const hairline = (a: number) => {
    const d = Math.abs(a);
    return 88 + 124 * limit((cos(a) + .3) / 1.1) + 38 * bell((d - 1.55) / .36) + 7 * bell((d - .72) / .2) - 6 * bell((d - 1.18) / .12);
  };
  const scalp = (a: number, v: number, lift: number) => {
    const h = hairline(a);
    const y = h + (height - h) * sin(v * pi / 2);
    const [x, , z] = bust.skull(a, Math.min(y, height - .5));
    const r = lift * cos(v * pi / 2);
    return mm(x + r * sin(a), y + lift * .9 * sin(v * pi / 2), z + r * cos(a));
  };
  const volume = (a: number, v: number) => 6 + 17 * sin(pi * Math.min(1, v * 1.1)) + 13 * bell(a / .9) * sin(pi * v);
  put(head, sheet(80, 20, (u, v) => scalp(u * 2 * pi - pi, v, volume(u * 2 * pi - pi, v) + 1.3 * sin(38 * u * pi + 9 * v))), silver);
  const locks: BufferGeometry[] = [], wisps: BufferGeometry[] = [];
  // Every strand is brushed up and back into the knot.
  for (let i = 0; i < 54; i++) {
    const a = i / 54 * 2 * pi - pi;
    const sweep = a > 0 ? .75 : .45;
    const path = along(9, t => {
      const v = .02 + .93 * t;
      const turn = a + sweep * sin(pi * t * .8) * (Math.abs(a) > 2.4 ? .2 : 1);
      return scalp(turn, v, volume(turn, v) + 1.8 + 2.4 * sin(pi * t) * (.5 + .5 * sin(i * 2.7)));
    });
    (i % 3 ? locks : wisps).push(tube(path, i % 3 ? .0021 : .0008, 22, 4));
  }
  // The knot: two interlaced coils high on the back of the crown.
  const centre = (x: number, y: number, z: number) => mm(x, y, z);
  const knot = new SphereGeometry(1, 28, 18);
  knot.scale(.049, .04, .044);
  const c = centre(2, 238, -78);
  knot.translate(c.x, c.y, c.z);
  put(head, knot, silver);
  for (let i = 0; i < 16; i++) {
    const tilt = i * 2.4;
    const path = along(20, t => {
      const a = t * pi * 1.65 + tilt;
      const lat = .85 * sin(tilt * 1.7) + .35 * sin(a);
      return centre(2 + 51 * cos(lat) * cos(a), 238 + 42 * sin(lat) + 4 * sin(2 * a), -78 + 57 * cos(lat) * sin(a));
    });
    (i % 4 ? locks : wisps).push(tube(path, i % 4 ? .0025 : .001, 34, 4));
  }
  // Soft loose curls in front of the ears.
  for (const s of [-1, 1]) {
    wisps.push(tube([mm(s * 58, 196, 52), mm(s * 80, 168, 33), mm(s * 79, 136, 27), mm(s * 85, 110, 30),
      mm(s * 78, 94, 36), mm(s * 73, 105, 39)], .0009, 34, 4));
  }
  put(head, merge(locks), silver);
  put(head, merge(wisps), shine);

  // Brows and the fine lines of a long, amused life.
  const fine: BufferGeometry[] = [], brows: BufferGeometry[] = [];
  const on = (x: number, y: number, out = .9) => {
    const [px, py, pz] = bust.surface(x, y, out);
    return mm(px, py, pz);
  };
  for (const s of [-1, 1]) {
    brows.push(tube(along(9, t => on(s * (13 + 39 * t), 149 + 5 * sin(pi * (.12 + .8 * t)) + (s > 0 ? 1.5 * t : 0), 1.6)), .001, 20, 4));
    for (const k of [-1, 1]) fine.push(tube(along(5, t => on(s * (49 + 9 * t), 129 + k * (2 + 5 * t))), .00034, 10, 3));
    fine.push(tube(along(7, t => on(s * (15 + 15 * t), 101 - 29 * t + 4 * sin(pi * t))), .00042, 14, 3));
  }
  put(head, merge(brows), silver);
  fine.push(tube(along(11, t => on((t * 2 - 1) * 23, 71.5 + 5.5 * (t * 2 - 1) ** 4, 1.5)), .00062, 24, 3));
  put(head, merge(fine), paper(m, 0x8a4c22));

  // Half-moon spectacles, low on the nose so she can look over them.
  const z = bust.surface(0, 118, 0)[2] + 6;
  const gold: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const x = s * (bust.span + 1);
    const rim = along(29, t => {
      const a = t * 2 * pi;
      const sy = sin(a);
      return mm(x + 19 * cos(a), 119 + (sy > 0 ? 3.5 : 12) * sy, z - 5 * Math.abs(cos(a)) * (s * cos(a) > 0 ? 1.7 : .3));
    });
    gold.push(tube(rim, .0014, 56, 5));
    gold.push(tube([mm(x + s * 19, 120, z - 8), mm(s * 70, 126, 66), mm(s * 80, 134, 8), mm(s * 77, 116, -14)], .0011, 28, 5));
  }
  gold.push(tube([mm(-13, 121, z), mm(0, 126, z + 3), mm(13, 121, z)], .0009, 16, 5));
  // Drop earrings.
  for (const s of [-1, 1]) {
    const drop = new SphereGeometry(.0058, 10, 8);
    const p = mm(s * 75, 90, 0);
    drop.translate(p.x, p.y, p.z);
    gold.push(drop);
  }
  put(head, merge(gold), brass);
}

/* ---------- Legs and shoes ---------- */

function leg(parent: Group, side: number, skin: ShaderMaterial, leather: ShaderMaterial) {
  const hip = new Group();
  hip.position.set(side * .066, .87, -.02);
  parent.add(hip);
  put(hip, cut([[-.815, .025, .028, -.012], [-.77, .023, .025, -.008], [-.68, .037, .043, -.014],
    [-.57, .046, .051, -.012], [-.46, .033, .036], [-.4, .041, .043], [-.15, .058, .06], [0, .05, .05]], undefined, 24, 3), skin);
  // A low-heeled court shoe, cut from cross sections along the foot.
  const stations = [[-.052, .002, .06, .062], [-.043, .027, .052, .091], [-.012, .033, .047, .086],
    [.025, .034, .025, .065], [.07, .04, .002, .051], [.11, .032, .002, .033], [.136, .002, .004, .012]];
  const shoe = sheet(24, stations.length - 1, (u, v) => {
    const [z, w, low, high] = stations[Math.round(v * (stations.length - 1))];
    const a = u * 2 * pi;
    return new Vector3(w * sin(a), low + (high - low) * (.5 + .5 * cos(a)), z);
  });
  const heel = cut([[0, .016, .015, -.031], [.015, .013, .013, -.031], [.06, .023, .022, -.028]], undefined, 16, 2);
  const foot = put(hip, merge([shoe, heel]), leather);
  foot.position.y = -.868;
  foot.rotation.y = side * .24;
  return { hip, foot };
}

/* ---------- Book and rotunda ---------- */

const LEAF = .178, DEEP = .19, BAYS = 8, DRUM = .084;

function volume(book: Group, page: ShaderMaterial, cover: ShaderMaterial, edge: ShaderMaterial) {
  return [-1, 1].map(s => {
    const half = new Group();
    book.add(half);
    const leaves: BufferGeometry[] = [], lines: BufferGeometry[] = [];
    const curve = (u: number, lift: number) => .006 + lift * (.3 + .7 * sin(pi * Math.min(1, u * .78 + .08)));
    for (let k = 0; k < 6; k++) {
      const lift = .005 + k * .0052;
      const at = (u: number, v: number) => new Vector3(s * (.002 + u * (LEAF - .004 * (5 - k))), curve(u, lift), (v - .5) * (DEEP - .003 * (5 - k)));
      leaves.push(sheet(16, 2, at));
      lines.push(tube(along(12, t => at(t, 1)), k === 5 ? .0012 : .00055, 20, 3), tube(along(5, t => at(1, t)), .00055, 6, 3));
    }
    const board = (u: number, v: number) => new Vector3(s * u * (LEAF + .01), -.002 + .006 * sin(pi * u), (v - .5) * (DEEP + .016));
    put(half, merge([sheet(10, 2, board), sheet(10, 2, (u, v) => board(u, v).setY(board(u, v).y - .007))]), cover);
    lines.push(tube([board(0, 1), board(.5, 1), board(1, 1), board(1, .5), board(1, 0), board(.5, 0), board(0, 0)], .0022, 60, 4));
    put(half, merge(leaves), page);
    put(half, merge(lines), edge);
    return half;
  });
}

/** One bay of the arcade: a paper wall with a tall arch cut through it. */
function bay() {
  const w = 2 * DRUM * Math.tan(pi / BAYS), h = .07;
  const wall = new Shape([new Vector2(-w / 2, 0), new Vector2(w / 2, 0), new Vector2(w / 2, h), new Vector2(-w / 2, h)]);
  const door = new Path();
  door.moveTo(-.017, .008);
  door.lineTo(-.017, .04);
  door.absarc(0, .04, .017, pi, 0, true);
  door.lineTo(.017, .008);
  door.lineTo(-.017, .008);
  wall.holes.push(door);
  const g = new ExtrudeGeometry(wall, { depth: .003, bevelEnabled: false, curveSegments: 10 });
  const trim = [
    tube(along(14, t => new Vector3(-.0172 * cos(pi * t), .04 + .0172 * sin(pi * t), .0042)), .00105, 20, 4),
    tube([new Vector3(-w / 2, h, .003), new Vector3(0, h, .004), new Vector3(w / 2, h, .003)], .0022, 8, 4),
    tube([new Vector3(-w / 2, 0, .004), new Vector3(-w / 2, h / 2, .004), new Vector3(-w / 2, h, .004)], .0018, 8, 4),
  ];
  return { wall: g, trim: merge(trim) };
}

function rotunda(book: Group, ivory: ShaderMaterial, edge: ShaderMaterial) {
  const root = new Group();
  root.position.y = .045;
  book.add(root);
  const { wall, trim } = bay();
  const step = 2 * pi / BAYS;
  const bays = Array.from({ length: BAYS }, (_, i) => {
    const turn = new Group(), hinge = new Group();
    turn.rotation.y = i * step;
    hinge.position.z = DRUM;
    root.add(turn);
    turn.add(hinge);
    put(hinge, wall, ivory);
    put(hinge, trim, edge);
    return hinge;
  });
  const dome = (a: number, t: number, out = 0) => {
    const r = (DRUM + out) * cos(t * 1.36), y = (DRUM + out) * .92 * sin(t * 1.36);
    return new Vector3(sin(a) * r, y, cos(a) * r - DRUM);
  };
  const gore = sheet(5, 12, (u, v) => dome((u - .5) * step * .97, v));
  const ribs = merge([-.5, 0].map(k => tube(along(14, t => dome(k * step * .97, t, .001)), k ? .0012 : .00065, 24, 4)));
  const eye = tube(along(5, t => dome((t - .5) * step, 1, .001)), .0022, 8, 4);
  const crownRibs = merge([ribs, eye]);
  const gores = Array.from({ length: BAYS }, (_, i) => {
    const turn = new Group(), hinge = new Group();
    turn.rotation.y = i * step;
    hinge.position.set(0, .071, DRUM);
    root.add(turn);
    turn.add(hinge);
    put(hinge, gore, ivory);
    put(hinge, crownRibs, edge);
    return hinge;
  });
  return { root, bays, gores };
}

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group(), skirtRoot = new Group(), head = new Group();
  root.add(figure);
  figure.add(skirtRoot, torso);
  torso.add(head);
  const m = projection('porcelain', .019, 1.12);
  m.shared.gold.value.setHex(0xffe6c4);
  m.shared.body.value.setHex(0xffdcb4);
  const ivory = paper(m, 0xf1ddb8, { grain: 1, flow: 1 });
  const wrapLeaf = paper(m, 0xf8e8c8, { grain: .75, flow: 1 });
  const seam = paper(m, 0xfff0c9, { glow: .72, flow: 1 });
  const skin = paper(m, 0xd59a68);
  const leather = paper(m, 0x9a5d2c);
  const silver = paper(m, 0xd9ccb6, { grain: .25 });
  const shine = paper(m, 0xfff2d8, { glow: .7 });
  const brass = paper(m, 0xffd27a, { glow: .9 });
  dress(skirtRoot, torso, ivory, wrapLeaf, skin, seam);
  portraitHead(head, m, silver, shine, brass);
  head.position.set(0, 1.486, -.002);
  head.scale.set(.93, .95, .94);

  const sleeveIvory = paper(m, 0xf1ddb8, { grain: 1 });
  const edge = paper(m, 0xffe7b4, { glow: .68 });
  const fabric = { cloth: sleeveIvory, dark: sleeveIvory, hem: edge, skin, cable: sleeveIvory };
  // Deep turned-back cuffs ride on each forearm.
  const cuffGeometry = cut([[.64, .048, .049], [.8, .054, .056], [.965, .056, .058]],
    (p, a) => { p.y += .045 * cos(a) * limit((p.y - .8) / .16); }, 28, 3);
  const cuffLip = tube(along(33, t => {
    const a = t * 2 * pi;
    return new Vector3(.0565 * sin(a), .965 + .045 * cos(a), .0585 * cos(a));
  }), .0017, 64, 4);
  const armOf = (side: number) => {
    const from = torso.children.length;
    const pose = arm(torso, side, false, true, fabric as unknown as Parameters<typeof arm>[4]);
    const lower = torso.children[from + 1] as Mesh;
    lower.add(new Mesh(cuffGeometry, wrapLeaf), new Mesh(cuffLip, edge));
    // The deep cuff replaces the rig's elbow band, and each hand draws once.
    torso.children[from + 2].visible = false;
    const hand = torso.children[from + 4] as Group;
    const fingers = merge((hand.children as Mesh[]).map(part => {
      part.updateMatrix();
      return part.geometry.applyMatrix4(part.matrix);
    }));
    hand.clear();
    hand.add(new Mesh(fingers, skin));
    return pose;
  };
  const rightArm = armOf(1), leftArm = armOf(-1);
  const rightLeg = leg(figure, 1, skin, leather), leftLeg = leg(figure, -1, skin, leather);

  const book = new Group();
  book.scale.setScalar(1.13);
  torso.add(book);
  const pageMat = paper(m, 0xfff0cd, { glow: .24, grain: .5 });
  const coverMat = paper(m, 0xb77c45);
  const domeMat = paper(m, 0xffe4ae, { glow: .5 });
  const domeEdge = paper(m, 0xfff6dc, { glow: 1 });
  const halves = volume(book, pageMat, coverMat, edge);
  const hall = rotunda(book, domeMat, domeEdge);
  const bookLight = glow(TONE.light, .42, .3);
  bookLight.position.y = .08;
  book.add(bookLight);

  // The loose page, and the small arch her fingertips raise.
  const looseGeometry = sheet(14, 4, (u, v) => new Vector3(u * .16, 0, (v - .5) * .178));
  const loosePositions = looseGeometry.getAttribute('position') as Float32BufferAttribute;
  loosePositions.setUsage(DynamicDrawUsage);
  const loose = put(new Group(), looseGeometry, pageMat);
  loose.frustumCulled = false;
  book.add(loose);
  const arch = new Group();
  book.add(arch);
  const archCurve = (r: number) => along(20, t => new Vector3(-r * cos(pi * t), r * 1.35 * sin(pi * t), 0));
  put(arch, merge([tube(archCurve(.05), .0045, 36), tube(archCurve(.038), .0022, 36),
    tube([new Vector3(-.055, 0, 0), new Vector3(0, 0, 0), new Vector3(.055, 0, 0)], .0035, 8)]), domeEdge);
  arch.position.set(.13, .045, .055);

  // The amber page she holds out to one side.
  const ask = new Group();
  torso.add(ask);
  const amberMat = paper(m, TONE.amber, { glow: .85 });
  const askAt = (u: number, v: number) => new Vector3((u - .5) * .125, v * .17, .014 * sin(u * pi * 1.4) + .02 * v * v);
  put(ask, sheet(12, 12, askAt), amberMat);
  put(ask, merge([tube(along(10, t => askAt(t, 1)), .002), tube(along(10, t => askAt(0, t)), .0015),
    tube(along(10, t => askAt(1, t)), .0015), ...[.3, .45, .6, .75].map(v => tube(along(8, t => askAt(.18 + .64 * t, v)), .0011))]), shine);
  const askGlow = glow(TONE.amber, .38, 0);
  askGlow.position.y = .09;
  ask.add(askGlow);

  const rippleMat = paper(m, TONE.mint, { glow: 1 });
  const ripple = put(new Group(), new TorusGeometry(1, .022, 6, 72), rippleMat);
  ripple.rotation.x = -pi / 2;
  book.add(ripple);
  const mintGlow = glow(TONE.mint, .42, 0);
  mintGlow.position.y = .09;
  book.add(mintGlow);

  // A brass inlay in the floor, broken where she steps.
  const inlayMat = paper(m, TONE.brass, { glow: .5 });
  const inlay = put(new Group(), new TorusGeometry(.43, .0035, 6, 90, 1.72 * pi), inlayMat);
  inlay.rotation.set(-pi / 2, 0, -1.2);
  inlay.position.y = .005;
  // The floor stays when she does not: its own clip height.
  inlayMat.uniforms.top = { value: 2 };
  root.add(inlay);
  const halo = glow(TONE.light, .85, .13);
  halo.position.set(0, .95, -.14);
  figure.add(halo);

  const project = () => { m.shared.toRig.value.copy(root.matrixWorld).invert(); };
  root.traverse(node => { if (node instanceof Mesh) node.onBeforeRender = project; });

  const right = new Vector3(), left = new Vector3(), askPoint = new Vector3();
  const flows = [ivory, wrapLeaf, seam].map(s => s.uniforms.flow.value as Vector2);
  let walk = 0;

  return { root, update(f) {
    const w = f.weight, wait = w['needs-you'], away = w.unbound, listen = w.listening, think = w.thinking,
      speak = w.speaking, yes = w.approved;
    const live = !f.reduced;
    const t = live ? f.time : 0;
    const voice = live ? f.voice : .45;
    const breath = live ? sin(t * 1.7) : 0;
    const beat = live ? f.beat : 0;
    const present = MathUtils.smoothstep(f.presence, 0, 1);
    root.visible = f.presence > 0;
    m.shared.top.value = present * 2;
    m.shared.dusk.value = f.night;
    m.shared.clock.value = t;
    m.shared.voice.value = live ? f.voice : 0;

    const speed = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
    const leaving = live ? 4 * away * (1 - away) : 0;
    const stride = Math.max(speed, leaving);
    walk += f.dt * stride * 6.8;
    const step = sin(walk) * stride;

    figure.rotation.y = -.16 + .12 * listen + 2.75 * away - .35 * (1 - present);
    figure.position.set(.01 * sin(t * .83), .006 * step * step, -.09 * away);
    torso.rotation.set(.025 * listen + .04 * think - .02 * wait + .004 * breath,
      .025 * sin(t * .53) + .05 * speak * sin(t * 2.1), .009 * breath + .02 * wait - .016 * think);
    torso.position.set(1.06 * sin(torso.rotation.z), .003 * breath, -1.06 * sin(torso.rotation.x));
    skirtRoot.rotation.y = .03 * step + .012 * sin(t * .9);
    for (const flow of flows) {
      flow.set(-.03 * (live ? f.travel.x : 0) + .009 * sin(t * 1.25) + .012 * step, -.04 * (live ? f.travel.z : 0) + .006 * sin(t * 1.7) - .022 * away);
    }

    // Contrapposto with one foot forward; walking swings from the hip.
    for (const [limb, side] of [[rightLeg, 1], [leftLeg, -1]] as const) {
      const swing = step * side;
      limb.hip.rotation.x = -swing * .24 - (side > 0 ? .085 : -.04) * (1 - stride);
      limb.hip.position.y = .871 + .035 * Math.max(0, swing) + .002 * (side > 0 ? 1 - stride : 0);
      limb.foot.rotation.x = -limb.hip.rotation.x + Math.max(0, swing) * .22;
    }

    // Book: cradled below the chin, closed and lowered to her side as she leaves.
    const open = 1 - MathUtils.smoothstep(away, .05, .55);
    const arrive = MathUtils.smoothstep(f.presence, .42, 1);
    // Closed, it hangs spine-up from the hand at her side.
    const tuck = MathUtils.smoothstep(away, .15, .85);
    book.position.set(.055 + .21 * tuck, 1.165 + .006 * breath + .014 * listen - .235 * tuck, .285 - .245 * tuck);
    book.rotation.set((.14 + .04 * listen - .05 * speak) * (1 - tuck), (-.13 + .1 * think) * (1 - tuck),
      .025 * sin(t * .8) * w.idle + pi * tuck);
    const spread = .17 + 1.36 * (1 - open * MathUtils.smoothstep(f.presence, .35, .65)) + .05 * think;
    halves[0].rotation.z = -spread;
    halves[1].rotation.z = spread;

    // The rotunda opens bay by bay, then gore by gore.
    const stand = arrive * open;
    const half = think * (.85 + (live ? .12 * sin(t * 1.25) : 0));
    for (let i = 0; i < BAYS; i++) {
      const up = MathUtils.smoothstep(stand * 1.7 - i / BAYS * .7, 0, .6);
      hall.bays[i].rotation.x = -1.5 * (1 - up) - half * (i % 2 ? .8 : .45);
      const lid = MathUtils.smoothstep(stand * 2.2 - .9 - i / BAYS * .7, 0, .6);
      // A folded gore lies out over the pages, then swings up into the vault.
      hall.gores[i].rotation.x = 2.2 * (1 - lid) + half * (i % 2 ? .95 : .55);
      hall.gores[i].position.y = .071 * cos(hall.bays[i].rotation.x);
      hall.gores[i].position.z = DRUM + .071 * sin(hall.bays[i].rotation.x);
      hall.gores[i].scale.setScalar(Math.max(.001, lid));
    }
    hall.root.visible = stand > .01;
    hall.root.scale.setScalar(.92 + .08 * stand + .012 * speak * voice);
    hall.root.rotation.y = .12 * sin(t * .34);
    bookLight.material.opacity = (.14 + .2 * f.night + .12 * speak * voice) * stand;

    // Loose page: lifts and settles under her thumb; held still when she listens.
    const lift = live ? Math.pow(.5 + .5 * sin(t * 1.15), 3) : .35;
    const turn = .42 + .72 * lift * (w.idle + .4 * speak) + .2 * listen + .12 * think;
    for (let i = 0; i < loosePositions.count; i++) {
      const u = (i % 15) / 14, v = Math.floor(i / 15) / 4;
      const bend = turn + .5 * u * u * (live ? sin(t * 1.15 + .9) * (w.idle + speak) : .3) + .06 * v * u;
      loosePositions.setXYZ(i, .004 + cos(bend) * u * .172, .036 + sin(bend) * u * .172, (v - .5) * .176);
    }
    loosePositions.needsUpdate = true;
    looseGeometry.computeVertexNormals();
    loose.visible = open > .65;

    const raise = speak * (.55 + .45 * voice);
    arch.visible = raise > .03;
    arch.scale.set(1, Math.max(.001, raise), 1);
    arch.position.y = .045 + .06 * raise;

    ripple.visible = yes > .02;
    const run = live ? (t * .48) % 1 : .5;
    ripple.scale.setScalar(.09 + .085 * run);
    ripple.position.y = .05 + .09 * run;
    ripple.scale.z = .09 + .5 * (1 - run) * .11;
    mintGlow.material.opacity = yes * (.18 + .25 * beat);
    rippleMat.uniforms.tint.value.setHex(TONE.mint).multiplyScalar(1.05 - .55 * run);

    // Hands. Both under the boards at rest.
    const under = askPoint.set(.055, 1.165 + .006 * breath + .014 * listen, .285);
    right.set(under.x + .125, under.y - .018, under.z - .035);
    left.set(under.x - .142, under.y - .016, under.z - .03);
    // Thinking: a fingertip follows a crease across the page.
    const trace = live ? sin(t * 1.5) : .3;
    right.x += think * (.015 + .045 * trace); right.y += think * .062; right.z += think * (.005 - .02 * trace);
    // Speaking: the outer hand draws the arch upward.
    right.x += speak * .055; right.y += speak * (.135 + .04 * voice); right.z += speak * .02;
    // Needs you: one hand takes the weight, the other offers the page out wide.
    right.x -= wait * .065;
    askPoint.set(-.37, 1.19 + .008 * breath, .2);
    left.lerp(askPoint, wait);
    right.lerp(askPoint.set(.215, .91, .03), away);
    left.lerp(askPoint.set(-.245, .83, .03 + .12 * step), away);
    rightArm(right);
    leftArm(left);

    ask.visible = wait > .04;
    ask.position.set(left.x - .018, left.y - .012, left.z + .05);
    ask.rotation.set(-.04, .22, .12 + .025 * sin(t * 2.1));
    ask.scale.setScalar(Math.max(.001, wait));
    askGlow.material.opacity = wait * (.2 + .12 * sin(t * 2.6) + .15 * f.night);

    // Over her spectacles at you; down to the page when working.
    const attention = .45 * w.idle + listen + speak * .85 + wait * .9 + yes * .7;
    head.rotation.set(
      .045 * w.idle + .02 * listen + .36 * think + .02 * speak - .035 * voice * speak + .15 * yes + .1 * beat * yes + .09 * away + f.look.pitch * attention,
      .25 * w.idle + .14 * listen - .18 * think + .12 * speak + .1 * wait + .08 * yes - .2 * away + f.look.yaw * attention + .025 * sin(t * .67),
      -.07 * w.idle - .11 * listen + .04 * think - .025 * speak + .012 * breath, 'YXZ');
    head.visible = present > .8;
    halo.material.opacity = (.07 + .1 * f.night) * present * (1 - .7 * away);
    inlayMat.uniforms.tint.value.setHex(TONE.brass).lerp(amberMat.uniforms.tint.value, wait).lerp(mintTone, yes);
    book.visible = present > .42;
  } };
}
const mintTone = new Color(TONE.mint);
