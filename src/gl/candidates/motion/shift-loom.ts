import {
  BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, TubeGeometry, Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glow, TONE, type Candidate } from '../kit';
import { add, bell, cut, limit, type Section } from './form';

/** Loom: a weaver in cobalt wool. Her right forearm is an open copper loom; five gold
 * threads run from the shoulder seam, through it, and are braided by a shuttle in the
 * span between her two hands. Her right is -X. */

const { PI, sin, cos, sqrt, abs, min, max } = Math;
const TAU = PI * 2;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const ease = (a: number, b: number, x: number) => {
  const t = limit((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

type Paint = (x: number, y: number, z: number, out: Color) => void;

/** A grid surface; `draw` writes the point for (u, v). */
function sheet(cols: number, rows: number, draw: (u: number, v: number, p: Vector3) => void, paint?: Paint) {
  const pos: number[] = [], col: number[] = [], uv: number[] = [], index: number[] = [];
  const p = V(), c = new Color();
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      draw(i / cols, j / rows, p);
      pos.push(p.x, p.y, p.z);
      uv.push(i / cols, j / rows);
      if (paint) {
        paint(p.x, p.y, p.z, c);
        col.push(c.r, c.g, c.b);
      }
      if (i === cols || j === rows) continue;
      const a = j * (cols + 1) + i, b = a + cols + 1;
      index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  if (paint) g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A tube through points whose radius may swell and taper. */
function lock(points: number[][], radius: number, taper = .5, steps = 20, sides = 6) {
  const curve = new CatmullRomCurve3(points.map(([x, y, z]) => V(x, y, z)));
  const geometry = new TubeGeometry(curve, steps, radius, sides);
  const position = geometry.getAttribute('position');
  const centre = V(), p = V();
  for (let j = 0; j <= steps; j++) {
    curve.getPointAt(j / steps, centre);
    const k = .12 + .88 * max(0, sin(PI * (.04 + .92 * j / steps))) ** taper;
    for (let i = 0; i <= sides; i++) {
      const n = j * (sides + 1) + i;
      p.fromBufferAttribute(position, n).sub(centre).multiplyScalar(k).add(centre);
      position.setXYZ(n, p.x, p.y, p.z);
    }
  }
  return geometry;
}

function merged(parts: BufferGeometry[]) {
  const g = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return g;
}

/** A live thread: a tube whose centre line is rewritten each frame without allocating. */
class Thread {
  readonly mesh: Mesh;
  private readonly centres: Vector3[];
  private readonly position: Float32BufferAttribute;
  private readonly normal: Float32BufferAttribute;
  private readonly t = V();
  private readonly a = V();
  private readonly b = V();
  constructor(parent: Group, private readonly steps: number, private readonly sides: number, material: Material) {
    this.centres = Array.from({ length: steps + 1 }, () => V());
    const count = (steps + 1) * sides;
    this.position = new Float32BufferAttribute(new Float32Array(count * 3), 3);
    this.normal = new Float32BufferAttribute(new Float32Array(count * 3), 3);
    this.position.setUsage(DynamicDrawUsage);
    this.normal.setUsage(DynamicDrawUsage);
    const index: number[] = [];
    for (let j = 0; j < steps; j++) for (let i = 0; i < sides; i++) {
      const p = j * sides + i, q = j * sides + (i + 1) % sides;
      index.push(p, q, q + sides, p, q + sides, p + sides);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setIndex(index);
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  set(radius: number, path: (u: number, out: Vector3) => void) {
    const { steps, sides, centres, t, a, b } = this;
    for (let j = 0; j <= steps; j++) path(j / steps, centres[j]);
    for (let j = 0; j <= steps; j++) {
      t.subVectors(centres[min(steps, j + 1)], centres[max(0, j - 1)]).normalize();
      a.set(0, 0, 1).addScaledVector(t, -t.z).normalize();
      b.crossVectors(t, a);
      const r = radius * (j === 0 || j === steps ? .25 : 1);
      for (let i = 0; i < sides; i++) {
        const w = i * TAU / sides, x = cos(w), y = sin(w);
        const nx = a.x * x + b.x * y, ny = a.y * x + b.y * y, nz = a.z * x + b.z * y;
        const n = j * sides + i, c = centres[j];
        this.position.setXYZ(n, c.x + nx * r, c.y + ny * r, c.z + nz * r);
        this.normal.setXYZ(n, nx, ny, nz);
      }
    }
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }
}

// ── Head: metres about its own centre. ───────────────────────────────────────
const SKULL: Section[] = [
  // y, half width, half depth, centre z
  [-.108, .004, .004, .052], [-.103, .025, .026, .045], [-.092, .040, .050, .028], [-.074, .055, .068, .015],
  [-.050, .066, .079, .006], [-.022, .074, .086, .001], [.008, .077, .089, -.002], [.038, .079, .092, -.005],
  [.068, .075, .088, -.008], [.090, .062, .072, -.009], [.105, .040, .047, -.009], [.113, .002, .002, -.009],
];
function station(y: number, n: 1 | 2 | 3) {
  let i = 0;
  while (i < SKULL.length - 2 && y > SKULL[i + 1][0]) i++;
  const a = SKULL[max(0, i - 1)], b = SKULL[i], c = SKULL[i + 1], d = SKULL[min(SKULL.length - 1, i + 2)];
  const k = limit((y - b[0]) / (c[0] - b[0]));
  const av = a[n]!, bv = b[n]!, cv = c[n]!, dv = d[n]!;
  return bv + .5 * k * (cv - av + k * (2 * av - 5 * bv + 4 * cv - dv + k * (3 * (bv - cv) + dv - av)));
}
const smile = (x: number) => -.052 + .011 * (x / .029) ** 2;
function relief(x: number, y: number) {
  const s = abs(x);
  const nose = .019 * bell(x / (.0075 + .004 * ease(.01, -.022, y))) * ease(.032, -.02, y) * ease(-.035, -.022, y);
  const wing = .0065 * bell((s - .0115) / .006) * bell((y + .024) / .0065);
  const socket = -.0085 * bell((s - .030) / .017) * bell((y - .010) / .012);
  const brow = .0048 * bell((s - .029) / .026) * bell((y - .030) / .008);
  const cheek = .0072 * bell((s - .045) / .019) * bell((y + .022) / .017);
  const muzzle = .0042 * bell(x / .026) * bell((y + .052) / .016);
  const fold = -.0018 * bell((s - .030 - (-y - .03) * .25) / .0035) * bell((y + .045) / .016);
  const chin = .0045 * bell(x / .02) * bell((y + .089) / .013);
  return nose + wing + socket + brow + cheek + muzzle + fold + chin;
}
function face(x: number, y: number, lift = 0): number[] {
  const w = station(y, 1), c = sqrt(max(0, 1 - (x / w) ** 2));
  return [x, y, station(y, 3)! + station(y, 2) * c + relief(x, y) * min(1, c * 1.6) + lift];
}
function skull(angle: number, y: number, offset: number, p: Vector3) {
  const w = station(y, 1), d = station(y, 2), s = sin(angle), c = cos(angle);
  const x = w * s;
  p.set(x + s * offset, y, station(y, 3)! + d * c + (c > 0 ? relief(x, y) * min(1, c * 1.6) : 0) + c * offset);
}
const hairline = (a: number) => {
  const m = abs(Math.atan2(sin(a), cos(a)));
  return .071 - .052 * ease(.55, 1.25, m) - .09 * ease(1.7, 2.6, m) + .022 * bell((m - 1.55) / .2) + .0025 * sin(a * 9);
};

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group(), body = new Group(), head = new Group();
  root.add(figure);
  root.position.y = .009;
  figure.add(torso);
  torso.position.y = .95;
  torso.add(body);
  body.position.y = -.95;
  body.add(head);

  const top = { value: 100 }, dusk = { value: 0 };
  /** Every solid shares one night lift and one rising line of light for arrival and exit. */
  function solid(color: number, roughness: number, metalness = 0, options: { vertex?: boolean; weave?: number; side?: boolean } = {}) {
    const m = new MeshStandardMaterial({ color, roughness, metalness });
    if (options.vertex) m.vertexColors = true;
    if (options.side) m.side = DoubleSide;
    const weave = options.weave ?? 0;
    m.onBeforeCompile = shader => {
      shader.uniforms.uTop = top;
      shader.uniforms.uDusk = dusk;
      shader.uniforms.uWeave = { value: weave };
      shader.vertexShader = 'varying vec3 loomW, loomL;\n' + shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n loomW = (modelMatrix * vec4(transformed, 1.0)).xyz; loomL = position;');
      shader.fragmentShader = 'varying vec3 loomW, loomL;\nuniform float uTop, uDusk, uWeave;\n' + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (loomW.y > uTop) discard;
          if (uWeave > 0.0) {
            float u = (loomL.x + loomL.z * 0.73) * 620.0, v = loomL.y * 560.0;
            float fade = 1.0 - smoothstep(1.2, 3.0, max(fwidth(u), fwidth(v)));
            float check = sin(u) * sin(v);
            float slub = sin(loomL.y * 173.0 + loomL.x * 41.0) * sin(loomL.x * 219.0 - loomL.z * 190.0);
            diffuseColor.rgb *= 1.0 + uWeave * (fade * check * 0.42 + slub * 0.13);
          }`)
        .replace('#include <opaque_fragment>', `
          float loomRim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
          outgoingLight += diffuseColor.rgb * (0.012 + uDusk * 0.16);
          outgoingLight += mix(vec3(0.10, 0.09, 0.08), mix(vec3(0.16, 0.22, 0.5), vec3(0.6, 0.36, 0.14), 0.5 - normal.x * 0.5), uDusk) * loomRim * 0.55;
          outgoingLight += vec3(1.0, 0.66, 0.26) * smoothstep(0.035, 0.0, uTop - loomW.y) * 2.0;
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'loom-solid';
    return m;
  }

  const wool = solid(0x19237c, .95, 0, { weave: .55, side: true });
  const woolLight = solid(0x222f93, .93, 0, { weave: .55, side: true });
  const trouser = solid(0x1d1b20, .9, 0, { weave: .3, side: true });
  const trouserFold = solid(0x28252c, .84, 0, { weave: .3, side: true });
  const skin = solid(0xa8694a, .62);
  const painted = solid(0xffffff, .6, 0, { vertex: true });
  const hair = solid(0xffffff, .5, .12, { vertex: true, side: true });
  const copper = solid(0xbd7047, .32, .7);
  const brass = solid(0xc59a52, .3, .76);
  const dark = solid(0x35231b, .55, .3, { side: true });
  const white = solid(0xe9e3d8, .66);
  const sole = solid(0xd6cbb9, .78);
  const walnut = solid(0x8a4a27, .45, .08);
  const ceramic = solid(0xf0e6d4, .34);
  const lightGold = new MeshBasicMaterial({ color: 0xffc456, toneMapped: false });
  const lightCore = new MeshBasicMaterial({ color: 0xffedb8, toneMapped: false });
  const seamGold = solid(0xd9a94e, .35, .65);

  // ── Trousers, shoes ──────────────────────────────────────────────────────
  const legs = [-1, 1].map(side => {
    const leg = new Group();
    leg.position.set(side * .086, .91, 0);
    figure.add(leg);
    const shin = new Group();
    leg.add(shin);
    const hem = side < 0 ? .115 : .17;
    add(shin, cut([
      [hem - .91, .085, .083, .006, side * .044], [hem - .9, .087, .086, .006, side * .043], [-.5, .078, .083, 0, side * .026],
      [-.27, .083, .088, 0, side * .01], [-.08, .092, .104, -.004, 0], [.025, .082, .1, -.006, -side * .012], [.05, .06, .08, -.006, -side * .02],
    ], (p, a) => {
      const low = limit(-p.y / .75);
      const pleat = 1 + .075 * low * sin(a * 5 + side) + .03 * low * sin(a * 9 + p.y * 7);
      p.x = side * .03 * low + (p.x - side * .03 * low) * pleat;
      p.z *= pleat;
    }, 48, 5), trouser);
    // Ankle and sneaker.
    add(shin, cut([[-.86, .031, .033, -.006], [-.78, .029, .032, -.006], [-.69, .037, .039]], undefined, 18, 3), skin, side * .044);
    const shoe = new Group();
    shoe.position.set(side * .046, -.91, .012);
    shoe.rotation.y = side * .2;
    shin.add(shoe);
    const last = (p: Vector3, a: number) => { p.x *= 1 + .13 * cos(a) - .06 * cos(2 * a); };
    add(shoe, cut([[0, .040, .100, .028], [.006, .054, .122, .03], [.026, .055, .123, .03], [.033, .050, .118, .029]], last, 40, 3), sole);
    add(shoe, cut([[.03, .049, .116, .029], [.052, .048, .108, .024], [.072, .044, .082, .001], [.092, .038, .052, -.026],
      [.108, .035, .042, -.031], [.111, .029, .035, -.031]], last, 40, 3), white);
    add(shoe, merged([0, 1, 2, 3].map(i => {
      const z = .066 - i * .022, y = .066 + i * .0085;
      return lock([[-.028, y - .006, z], [0, y + .006, z - .005], [.028, y - .006, z - .011]], .0032, .2, 8);
    })), sole);
    return { leg, shin };
  });
  add(figure, cut([[.82, .155, .1, -.006], [.9, .166, .112, -.008], [.96, .15, .105, -.008], [1.04, .13, .09, -.005]],
    undefined, 48, 4), trouser);
  // The wrap: one long panel folded from the left hip down her right side.
  const drape = sheet(36, 40, (u, v, p) => {
    const a = .5 - u * (1.45 + .75 * sin(PI * min(1, v * 1.15)));
    const y = .925 - v * (.66 + .12 * u), out = ease(0, .22, v);
    const fold = .012 * sin(u * 17 + v * 2.5) * v;
    const rx = .157 + out * (.012 + .075 * sin(PI * v * .8) * u + .035 * v + fold);
    const rz = .108 + out * (.016 + .02 * v + fold);
    p.set(sin(a) * rx - .012 * v, y - .1 * v * v * bell((u - .82) / .28), cos(a) * rz - .004 + .022 * out * sin(PI * v) * (1 - u));
  });
  add(figure, drape, trouserFold);

  // ── Jacket ───────────────────────────────────────────────────────────────
  const COAT: Section[] = [
    [.902, .19, .132, -.004], [.915, .191, .133, -.004], [1.0, .165, .116, -.006], [1.09, .146, .106, -.004],
    [1.19, .158, .118, .002], [1.29, .17, .124, .004], [1.355, .187, .108, -.004], [1.392, .17, .092, -.01],
    [1.428, .112, .075, -.014], [1.45, .056, .057, -.014],
  ];
  const coatAt = (y: number, n: 1 | 2 | 3) => {
    let i = 0;
    while (i < COAT.length - 2 && y > COAT[i + 1][0]) i++;
    const k = limit((y - COAT[i][0]) / (COAT[i + 1][0] - COAT[i][0]));
    return COAT[i][n]! + (COAT[i + 1][n]! - COAT[i][n]!) * k;
  };
  const chest = (x: number, y: number, lift: number) =>
    coatAt(y, 3) + coatAt(y, 2) * sqrt(max(.05, 1 - (x / coatAt(y, 1)) ** 2)) + lift;
  add(body, cut(COAT, (p, a) => {
    const low = limit((1.07 - p.y) / .17);
    p.x *= 1 + .022 * low * cos(7 * a);
    p.z *= 1 + .022 * low * cos(7 * a);
    p.y -= .026 * low * bell((a - TAU + .3) / .5) + .024 * low * bell((a - .1) / .35);
  }, 72, 5), wool);
  // Asymmetric front: the panel crosses from her left shoulder toward her right hem.
  const edge = (v: number) => .075 - .12 * ease(0, .72, v);
  add(body, sheet(14, 36, (u, v, p) => {
    const y = 1.39 - v * .49;
    const x = edge(v) + u * (.092 - .03 * v);
    p.set(x, y - .012 * v * u, chest(x, y, .009 - .006 * u));
  }), woolLight);
  add(body, lock(Array.from({ length: 12 }, (_, i) => {
    const v = i / 11, x = edge(v), y = 1.39 - v * .49;
    return [x, y, chest(x, y, .011)];
  }), .0034, .15, 48), woolLight);
  // The deep shawl collar: stands behind the neck, falls in two unequal revers.
  for (const side of [-1, 1]) {
    const fall = side > 0 ? 1 : .72;
    const collar = (u: number, v: number, p: Vector3) => {
      // u runs from the nape round to the point of the revers.
      const a = side * (PI - u * (PI - .42));
      const neck = V(sin(a) * .056, 1.497 - .02 * u - .075 * ease(.3, 1, u), cos(a) * .054 - .012);
      if (u > .45) neck.z = max(neck.z, chest(neck.x, neck.y, .014));
      const wide = sin(min(PI * .5, u * 2.2));
      const ox = side * (.078 + (.05 + .012 * fall) * wide - .07 * ease(.68, 1, u));
      const oy = 1.458 - .048 * ease(0, .5, u) - .15 * fall * ease(.45, 1, u);
      const oz = u < .3 ? cos(a) * .096 - .016 : max(cos(a) * .096 - .016, chest(ox, oy, .03));
      p.set(ox, oy, oz).lerp(neck, 1 - v);
      p.z += .02 * sin(PI * v) * ease(.25, .6, u);
      p.y += .022 * sin(PI * v) * (1 - ease(.3, .7, u));
    };
    add(body, sheet(36, 10, collar), woolLight);
    const q = V();
    add(body, lock(Array.from({ length: 19 }, (_, i) => { collar(i / 18, 1, q); return q.toArray(); }), .0042, .15, 60), woolLight);
  }
  const clasp = add(body, lock([[.028, 1.287, chest(.03, 1.287, .02)], [.062, 1.271, chest(.062, 1.271, .02)]], .006, .2, 8), dark);
  clasp.renderOrder = 1;
  // Five gold seam lines over the right shoulder, the start of every thread.
  add(body, merged([0, 1, 2, 3, 4].map(i => {
    const x = -.074 - i * .02;
    return lock([[x * .72, 1.437 - i * .005, -.064], [x * .9, 1.449 - i * .011, -.008], [x * 1.04, 1.425 - i * .012, .058],
      [x - .044, 1.362 - i * .012, .092 - i * .006]], .0021, .12, 24, 5);
  })), seamGold);
  add(body, cut([[1.4, .052, .048, -.012], [1.45, .044, .042, -.01], [1.505, .039, .039, -.004], [1.545, .042, .042, .002]],
    undefined, 32, 4), skin);

  // ── Head ─────────────────────────────────────────────────────────────────
  head.position.set(0, 1.455, -.002);
  const skullGroup = new Group();
  skullGroup.position.set(0, .128, .008);
  skullGroup.scale.setScalar(1.075);
  head.add(skullGroup);
  const base = new Color(0xa8694a), blush = new Color(0xb4584a), lipTone = new Color(0x97463f), shade = new Color(0x6b3a29);
  add(skullGroup, sheet(128, 120, (u, v, p) => skull((u - .5) * TAU, -.108 + .221 * v, 0, p), (x, y, z, c) => {
    c.copy(base);
    if (z <= .02) return;
    const s = abs(x);
    c.lerp(blush, .42 * bell((s - .044) / .018) * bell((y + .023) / .016) + .22 * bell(x / .011) * bell((y + .02) / .01));
    c.lerp(shade, .34 * bell((s - .030) / .017) * bell((y - .014) / .008) + .7 * bell((s - .0085) / .0035) * bell((y + .031) / .0025)
      + .2 * bell((s - .033 - (-y - .03) * .25) / .0028) * bell((y + .047) / .013));
  }), painted);
  const eyes = [-1, 1].map(side => {
    const eye = new Group();
    const cx = side * .0305, cy = .0105;
    eye.position.set(cx, cy, 0);
    skullGroup.add(eye);
    const upper = (t: number) => .0062 * sin(PI * t) + .0012 * t * side;
    const lower = (t: number) => -.0027 * sin(PI * t) + .0012 * t * side;
    const local = (x: number, y: number, lift: number) => {
      const [, , z] = face(cx + x, cy + y, lift);
      return [x, y, z];
    };
    add(eye, sheet(24, 8, (u, v, p) => {
      const x = (u - .5) * .026;
      const [a, b, c] = local(x, lower(u) + (upper(u) - lower(u)) * v, .0016 + .0012 * sin(PI * u));
      p.set(a, b, c);
    }, (x, y, _z, c) => {
      const r = Math.hypot(x, (y - .0016) * 1.05);
      c.set(r < .0026 ? 0x140b08 : r < .0055 ? 0x4a2513 : 0xcdb5a4);
    }), painted);
    const rim = (f: (t: number) => number, lift: number, dy: number) => Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      return local((t - .5) * .028, f(t) + dy, lift);
    });
    add(eye, lock(rim(upper, .0032, .0004), .00145, .35, 24), dark);
    add(eye, merged([lock(rim(upper, .0023, .0034), .0018, .5, 24), lock(rim(lower, .0023, -.0006), .0012, .5, 24)]), skin);
    const spark = add(eye, new SphereGeometry(.0009, 8, 6), lightCore);
    spark.position.fromArray(local(-.0016, .0033, .0035));
    return eye;
  });
  const tint = (g: BufferGeometry, color: number) => {
    const c = new Color(color), n = g.getAttribute('position').count, data = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(data, i * 3);
    g.setAttribute('color', new Float32BufferAttribute(data, 3));
    return g;
  };
  const stroke = (points: number[][], radius: number, color: number, taper = .5, steps = 24) =>
    tint(lock(points, radius, taper, steps), color);
  const across = (half: number, f: (x: number) => number[]) => Array.from({ length: 11 }, (_, i) => f((i / 5 - 1) * half));
  add(skullGroup, merged([
    ...[-1, 1].map(s => stroke([.012, .023, .034, .045, .053].map((x, i) =>
      face(s * x, [.027, .0325, .0342, .0322, .026][i], .001)), .00175, 0x35201a, .6)),
    stroke(across(.029, x => face(x, smile(x) + .0026 + .0013 * bell((abs(x) - .007) / .006) * (1 - (x / .029) ** 2), .0012)), .0022, lipTone.getHex(), .65),
    // The teeth of an open, easy smile.
    tint(sheet(30, 3, (u, v, p) => {
      const x = (u - .5) * .044, open = 1 - (2 * u - 1) ** 2;
      p.fromArray(face(x, smile(x) + .0012 - .0062 * open * v, .0014));
    }), 0xe7d8c4),
  ]), painted);
  const lowerLip = add(skullGroup, merged([
    stroke(across(.027, x => face(x, smile(x) - .0064 * (1 - (x / .029) ** 2), .0012)), .003, lipTone.getHex(), .75),
  ]), painted);
  const ears = [-1, 1].map(s => {
    const curl = lock([[s * .074, -.022, .004], [s * .081, -.012, -.006], [s * .086, .012, -.016], [s * .083, .027, -.008],
      [s * .076, .022, .002]], .0052, .25, 28, 8);
    const lobe = new SphereGeometry(1, 14, 10);
    lobe.scale(.0045, .02, .012);
    lobe.translate(s * .0765, .002, -.006);
    return [curl, lobe];
  }).flat();
  add(skullGroup, merged(ears), skin);
  add(skullGroup, merged([-1, 1].map(s => lock([[s * .08, -.022, .005], [s * .086, -.037, .006], [s * .082, -.045, -.001],
    [s * .077, -.033, -.001]], .0028, .2, 18))), brass);

  // ── Hair: swept up, silver at the temples, a braided crown. ──────────────
  const coal = new Color(0x241a18), umber = new Color(0x4a332b), silver = new Color(0xa49b93);
  const grey = (a: number, y: number, c: Color) => {
    const band = .5 + .5 * sin(a * 41 + y * 190 + 2 * sin(a * 7));
    const temple = bell((abs(Math.atan2(sin(a), cos(a))) - .95) / .55);
    c.copy(coal).lerp(umber, band * .45).lerp(silver, temple * band ** 5 * .75 + band ** 18 * .25);
  };
  add(skullGroup, sheet(128, 40, (u, v, p) => {
    const a = (u - .5) * TAU, low = hairline(a);
    const y = low + (.1128 - low) * v;
    const ridge = .0014 * sin(a * 46 + v * 9) * sin(PI * v);
    skull(a, y, .0016 + .0085 * sin(min(1, v * 1.4) * PI * .5) + ridge, p);
    p.y += .009 * v * v;
  }, (x, y, z, c) => grey(Math.atan2(x, z), y, c)), hair);
  const locks: BufferGeometry[] = [];
  const p = V();
  for (let i = 0; i < 30; i++) {
    const a = (i / 30 - .5) * TAU + .05;
    const path = [0, .25, .5, .75, 1].map(v => {
      const low = hairline(a) + .004, y = low + (.108 - low) * v;
      const turn = a + (a > 0 ? 1 : -1) * v * v * .55;
      skull(turn, y, .0095 + .005 * sin(PI * v), p);
      return [p.x, p.y + .009 * v * v, p.z];
    });
    locks.push(stroke(path, .0026, [0x2a1d1a, 0x34241f, 0x5f544f][i % 9 === 4 ? 2 : i % 2], .5, 16));
  }
  // Two tiers of a three-strand plait, coiled on the crown.
  [[.052, .111, -.022, .0125], [.033, .143, -.026, .0115]].forEach(([r, y, z, thick], tier) => {
    for (let k = 0; k < 3; k++) {
      const points = Array.from({ length: 97 }, (_, i) => {
        const t = i / 96 * TAU, w = t * (tier ? 8 : 11) + k * TAU / 3;
        const radial = r + sin(w) * thick * .72;
        return [sin(t) * radial, y + sin(w * 2) * thick * .48 + cos(t) * -.006, z + cos(t) * radial];
      });
      locks.push(stroke(points, thick * .72, [0x241a18, 0x372822, 0x55453e][k], 0, 180));
    }
  });
  locks.push(tint(new SphereGeometry(.034, 20, 12).translate(0, .14, -.026), 0x2a1d1a));
  for (const s of [-1, 1]) {
    locks.push(stroke([[s * .047, .074, .066], [s * .07, .044, .052], [s * .081, .002, .028], [s * .083, -.04, .022],
      [s * .076, -.064, .03]], .0017, 0x5a4a43, .6, 30));
    locks.push(stroke([[s * .02, .085, .078], [s * .056, .064, .064], [s * .079, .032, .018], [s * .08, .035, -.04],
      [s * .045, .075, -.085]], .0055, 0x3b2a24, .5, 30));
  }
  add(skullGroup, merged(locks), hair);

  // ── Arms and hands ───────────────────────────────────────────────────────
  const UP = V(0, 1, 0);
  function hand(parent: Group, thumb: number, robot: boolean) {
    const g = new Group();
    parent.add(g);
    const flesh: BufferGeometry[] = [], pins: BufferGeometry[] = [];
    flesh.push(cut([[-.012, .022, .016], [.012, .029, .017], [.046, .037, .015], [.07, .035, .011], [.08, .02, .006]], undefined, 24, 3));
    const digit = (pts: number[][], r: number) => {
      if (!robot) {
        flesh.push(lock(pts, r, .14, 24, 10), new SphereGeometry(r * .5, 8, 6).translate(pts[3][0], pts[3][1], pts[3][2]));
        return;
      }
      for (let i = 0; i < 3; i++) {
        const a = V(...pts[i] as [number, number, number]), b = V(...pts[i + 1] as [number, number, number]);
        const d = b.clone().sub(a), length = d.length();
        const q = new Quaternion().setFromUnitVectors(UP, d.normalize());
        const bone = cut([[length * .08, r * .5, r * .5], [length * .2, r * (1 - i * .08), r * (1 - i * .08)],
          [length * .8, r * (.88 - i * .08), r * (.88 - i * .08)], [length * .94, r * .45, r * .45]], undefined, 12, 2);
        bone.applyMatrix4(new Matrix4().compose(a, q, V(1, 1, 1)));
        flesh.push(bone);
        pins.push(new SphereGeometry(r * .72, 10, 8).translate(a.x, a.y, a.z));
      }
    };
    for (let i = 0; i < 4; i++) {
      const x = (1.5 - i) * .0175 * thumb, s = [.94, 1, .95, .8][i];
      // The index meets the thumb; the others curl behind it.
      const curl = robot ? .004 + i * .005 : .01 + i * .004;
      digit([[x, .072, 0], [x * 1.08, .072 + .031 * s, curl], [x * 1.1, .072 + .052 * s, curl * 2.5], [x * 1.08, .072 + .062 * s, curl * 4.3]], .0094);
    }
    digit([[thumb * .024, .018, .006], [thumb * .048, .048, .018], [thumb * .048, .075, .034], [thumb * .033, .094, .043]], .0112);
    add(g, merged(flesh), robot ? copper : skin);
    if (pins.length) add(g, merged(pins), brass);
    return g;
  }
  function arm(side: number) {
    const shoulder = V(side * .162, 1.365, -.012);
    const upper = new Group(), lower = new Group();
    body.add(upper, lower);
    const L1 = .265, L2 = .235;
    add(upper, cut([[-.045, .005, .005], [-.025, .044, .046], [.02, .058, .06], [.1, .053, .055], [.2, .047, .05], [L1, .051, .053], [L1 + .035, .03, .032]],
      (q, a) => { q.x *= 1 + .06 * bell((q.y - .23) / .045) * sin(q.y * 190 + a * 2); }, 32, 4), wool);
    add(lower, cut([[-.03, .028, .03], [0, .05, .052], [.07, .053, .056], [.16, .048, .05], [.208, .044, .046], [.218, .044, .046]],
      undefined, 32, 4), wool);
    if (side < 0) {
      add(lower, cut([[.205, .034, .035], [.215, .039, .04], [.23, .035, .036], [L2, .028, .028]], undefined, 24, 2), brass);
    } else {
      add(lower, cut([[.2, .048, .05], [.214, .05, .052], [.22, .046, .048]], undefined, 32, 2), woolLight);
      add(lower, cut([[.19, .028, .026], [L2 + .012, .024, .019]], undefined, 18, 3), skin);
    }
    const palm = hand(body, -side, side < 0);
    const d = V(), pole = V(), elbow = V(), y = V(), z = V(), x = V(), basis = new Matrix4();
    const orient = (g: Group, from: Vector3, to: Vector3, front: Vector3) => {
      y.subVectors(to, from).normalize();
      z.copy(front).addScaledVector(y, -front.dot(y)).normalize();
      x.crossVectors(y, z);
      g.position.copy(from);
      g.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
    };
    const front = V(side * .4, .22, 1).normalize();
    const wrist = V();
    return {
      shoulder, elbow, upper, lower, palm, wrist,
      solve(target: Vector3, fingers: Vector3, normal: Vector3) {
        wrist.copy(target);
        d.subVectors(wrist, shoulder);
        const reach = min(d.length(), L1 + L2 - .004);
        d.normalize();
        wrist.copy(shoulder).addScaledVector(d, reach);
        const along = (L1 * L1 - L2 * L2 + reach * reach) / (2 * reach);
        pole.set(side, -.42, -.22);
        pole.addScaledVector(d, -pole.dot(d)).normalize();
        elbow.copy(shoulder).addScaledVector(d, along).addScaledVector(pole, sqrt(max(0, L1 * L1 - along * along)));
        orient(upper, shoulder, elbow, front);
        orient(lower, elbow, wrist, front);
        y.copy(fingers).normalize();
        z.copy(normal).addScaledVector(y, -normal.dot(y)).normalize();
        x.crossVectors(y, z);
        palm.position.copy(wrist);
        palm.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
      },
    };
  }
  const right = arm(-1), left = arm(1);

  // The loom cassette set into the front of the right forearm.
  const oval = (rx: number, ry: number, z: number, t: number) => [sin(t) * rx, .108 + cos(t) * ry, z];
  add(right.lower, sheet(48, 3, (u, v, q) => { q.fromArray(oval(.036 * v, .1 * v, .056 + .004 * v * v, u * TAU)); }), dark);
  add(right.lower, merged([
    lock(Array.from({ length: 33 }, (_, i) => oval(.038, .103, .061, i / 32 * TAU)), .0052, 0, 72, 8),
    lock([[-.026, .045, .066], [-.026, .175, .066]], .0028, 0, 8),
    lock([[.026, .045, .066], [.026, .175, .066]], .0028, 0, 8),
    lock([[-.033, .062, .067], [.033, .062, .067]], .0033, 0, 8),
    lock([[-.033, .157, .067], [.033, .157, .067]], .0033, 0, 8),
  ]), brass);
  add(right.lower, merged([0, 1, 2, 3, 4].map(i => new SphereGeometry(.0062, 12, 8).translate((i - 2) * .0115, .062, .073))), ceramic);

  // ── Shuttle, threads, braid, loops and knot ──────────────────────────────
  function shuttle(parent: Group) {
    const g = new Group();
    parent.add(g);
    add(g, cut([[-.05, .001, .001], [-.035, .010, .006], [0, .016, .008], [.035, .010, .006], [.05, .001, .001]], undefined, 20, 5), walnut);
    add(g, cut([[-.022, .001, .001], [-.015, .0075, .0055], [.015, .0075, .0055], [.022, .001, .001]], undefined, 16, 4), lightGold, 0, 0, .0065);
    add(g, merged([-1, 1].map(s => lock([[0, s * .034, 0], [0, s * .052, 0]], .0042, .6, 6))), brass);
    return g;
  }
  const stored = shuttle(right.lower);
  stored.position.set(0, .11, .069);
  stored.scale.setScalar(.82);
  const flying = shuttle(body);
  const shuttleGlow = glow(TONE.light, .11, .6);
  flying.add(shuttleGlow);

  const strandTones = [0xffb93e, 0xffd475, 0xf6a62e, 0xffe39a, 0xffc24f];
  const strandInk = strandTones.map(color => new MeshBasicMaterial({ color, toneMapped: false }));
  const feeds = strandInk.map(m => new Thread(body, 44, 5, m));
  const braid = strandInk.map(m => new Thread(body, 120, 6, m));
  const weft = new Thread(body, 18, 5, lightCore);
  const loopInk = new MeshBasicMaterial({ color: TONE.amber, toneMapped: false });
  const loops = [0, 1].map(() => new Thread(body, 64, 6, loopInk));
  const loopGlow = [0, 1].map(() => { const g = glow(TONE.amber, .17, 0); body.add(g); return g; });
  const knot = new Group();
  body.add(knot);
  const knotInk = new MeshBasicMaterial({ color: TONE.mint, toneMapped: false });
  add(knot, merged([0, 1].map(k => lock(Array.from({ length: 97 }, (_, i) => {
    const t = i / 96 * TAU, s = 1 - k * .18;
    return [(sin(t) + 2 * sin(2 * t)) * .0135 * s, (cos(t) - 2 * cos(2 * t)) * .0135 * s, -sin(3 * t) * .014 + k * .004];
  }), .0052 - k * .0015, 0, 140, 8))), knotInk);
  const knotGlow = glow(TONE.mint, .2, .5);
  knot.add(knotGlow);
  const beads = Array.from({ length: 6 }, () => { const g = glow(TONE.light, .085, .34); body.add(g); return g; });

  const floorGlow = glow(TONE.light, .5, .12);
  floorGlow.position.set(0, .02, 0);
  root.add(floorGlow);

  // Scratch space: nothing below allocates per frame.
  const rt = V(), lt = V(), rf = V(), rn = V(), lf = V(), ln = V(), A = V(), B = V(), span = V(), up = V(), W = V(), q = V(), c = V();
  const pegs = [0, 1, 2, 3, 4].map(() => V());
  const mix = (out: Vector3, x: number, y: number, z: number, k: number) =>
    out.set(out.x + (x - out.x) * k, out.y + (y - out.y) * k, out.z + (z - out.z) * k);
  let weaveClock = 0, flow = 0, walk = 0;

  return { root, update(f) {
    const w = f.weight, listen = w.listening, think = w.thinking, speak = w.speaking, need = w['needs-you'], yes = w.approved, away = w.unbound;
    const live = !f.reduced;
    const t = live ? f.time : 0;
    const voice = live ? f.voice : .5 * speak;
    const beat = live ? f.beat : 0;
    const arrive = ease(0, 1, f.presence);
    const exit = ease(.62, 1, away);
    root.visible = f.presence > .001 && exit < .995;
    dusk.value = f.night;
    const gone = min(ease(0, .85, f.presence), 1 - exit);
    top.value = gone > .995 ? 100 : root.matrixWorld.elements[13] + gone * 1.86 * root.matrixWorld.getMaxScaleOnAxis();

    const moving = live ? min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
    const leaving = live ? sin(PI * limit(away)) + (f.mood === 'unbound' ? .5 * away : 0) : 0;
    const gait = min(1, max(moving, leaving, live ? sin(PI * arrive) : 0));
    walk += live ? f.dt * 6.2 * gait : 0;
    const step = sin(walk) * gait;
    legs.forEach(({ leg, shin }, i) => {
      const side = i ? 1 : -1;
      leg.rotation.x = -step * side * .25 + (side > 0 ? -.025 : .015);
      leg.rotation.z = side * .012;
      leg.position.y = .91 + .025 * max(0, cos(walk) * side) * gait;
      shin.rotation.x = max(0, cos(walk) * side) * gait * .1;
    });

    const breath = live ? sin(t * 1.7) : 0;
    figure.position.set(.01 * sin(t * .55) * w.idle, .008 * step * step, -.13 * (1 - arrive) - .08 * away);
    figure.rotation.y = .12 - .06 * listen + .3 * listen * f.look.yaw + 2.5 * ease(.08, .9, away) - .25 * (1 - arrive);
    torso.rotation.set(.045 * listen + .035 * think + .04 * f.travel.z * (live ? 1 : 0), .09 * think - .08 * need + .2 * listen * f.look.yaw,
      .009 * breath + .025 * listen - .025 * need - .025 * f.travel.x * (live ? 1 : 0));
    torso.scale.set(1 + .004 * breath, 1 + .003 * breath, 1 + .008 * breath);

    // Where the hands are, mood by mood.
    rt.set(-.2, 1.055, .185); lt.set(.265, 1.205, .2);
    mix(rt, -.205, 1.0, .12, w.idle); mix(lt, .235, 1.12, .2, w.idle);
    mix(rt, -.19, 1.075, .2, listen); mix(lt, .25, 1.21, .21, listen);
    mix(rt, -.17, 1.19, .2, think); mix(lt, .26, 1.24, .2, think);
    mix(rt, -.2, 1.08, .2, speak); mix(lt, .25 + .08 * voice, 1.2 + .055 * voice, .22, speak);
    mix(rt, -.13, 1.08, .21, need); mix(lt, .37, 1.3, .17, need);
    mix(rt, -.18, 1.21, .22, yes); mix(lt, .22, 1.04, .14, yes);
    mix(rt, -.19, 1.02, .09, away); mix(lt, -.01, 1.04, .15, away);
    rt.y += .006 * breath + .045 * beat * yes;
    lt.y += .009 * sin(t * 1.3 + 1) * (1 - listen) * (live ? 1 : 0);
    lt.x += .02 * (1 - arrive);
    rt.z -= .02 * step; lt.z += .02 * step;

    rf.set(.93, .12, .33); rn.set(-.1, .38, .92);
    mix(rf, .5, .15, .85, yes); mix(rn, .02, 1, .15, yes);
    lf.set(-.83, -.38, .36); ln.set(.16, -.2, .97);
    mix(lf, -.55, .2, .81, need);
    right.solve(rt, rf, rn);
    left.solve(lt, lf, ln);

    // The head: an easy tilt, attention to the speaker, eyes on the shuttle while thinking.
    const attend = .15 * w.idle + .85 * listen + .7 * speak + .5 * need + .6 * yes;
    head.rotation.set(
      f.look.pitch * attend + .26 * think + .03 * need - .03 * voice + .06 * beat * yes,
      f.look.yaw * attend - .34 * think + .2 * need - .06 * listen + .05 * (live ? sin(t * .43) : 0) * w.idle,
      -.04 - .075 * listen + .04 * think + .012 * breath, 'YXZ');
    const blink = live ? 1 - .9 * bell(((t + 1.4) % 4.6 - 4.3) / .06) : 1;
    for (const eye of eyes) eye.scale.y = blink * (1 - .22 * yes);
    lowerLip.position.y = -.0038 * voice;

    // Weaving span: from the copper fingers to the pinch of the other hand.
    body.updateMatrixWorld(true);
    A.set(0, .1, .034).applyQuaternion(right.palm.quaternion).add(right.palm.position);
    B.set(.004, .097, .046).applyQuaternion(left.palm.quaternion).add(left.palm.position);
    // Reeling in: the far end returns into the loom.
    B.lerp(A, ease(.05, .7, away));
    span.subVectors(B, A);
    const length = max(.001, span.length());
    up.set(-span.y, span.x, 0).normalize();
    if (up.y < 0) up.negate();
    const sag = .085 * w.idle + .026 * listen + .012 * think + .02 * speak + .04 * need + .05 * yes;
    const weaving = f.reduced ? 0 : (.55 * w.idle + 2.1 * think + .8 * speak + .4 * need + .45 * yes + .9 * (1 - arrive)) * (1 - listen) * (1 - away);
    weaveClock = f.reduced ? .9 : weaveClock + f.dt * weaving * 3.1;
    flow = f.reduced ? 0 : flow + f.dt * (.6 * w.idle + 2 * think + (1 + 4 * voice) * speak + .4 * yes) * (1 - listen);
    const shed = f.reduced ? .5 * think - .3 * yes : sin(weaveClock) * (1 - listen);
    const knee = .34;
    const thread = 1 - ease(.55, .95, away);
    /** Centre line of the cord. */
    const spine = (u: number, out: Vector3) => {
      out.copy(A).addScaledVector(span, u);
      out.y -= sag * 4 * u * (1 - u) * (length / .4);
      out.z += .02 * sin(PI * u) + .004 * sin(u * 8 - t * 1.6) * u * (1 - u);
      out.x -= .02 * f.travel.x * sin(PI * u) * (live ? 1 : 0);
    };
    const open = 1 + .65 * (1 - arrive) + .25 * think;
    braid.forEach((strand, i) => {
      const lane = (i - 2) * .025 * open;
      strand.set(.0043 * max(.01, thread), (u, out) => {
        const s = knee * .55 + u * (1 - knee * .55);
        spine(s, out);
        const plait = ease(knee - .11, knee + .12, s);
        const phase = s * length * 100 - flow * 2.4 + i * TAU / 5;
        // Before the weft: five separate warp threads, parting for the shuttle.
        const warp = lane * sin(PI * .5 * min(1, s / (knee * .7))) * (1 - plait);
        const tuck = 1 - .6 * ease(.93, 1, s);
        out.addScaledVector(up, warp + plait * tuck * .0205 * sin(phase));
        out.z += (1 - plait) * (i % 2 ? 1 : -1) * .009 * shed + plait * tuck * .011 * sin(phase * 2);
      });
    });
    const at = knee * .42;
    spine(at, c);
    flying.position.copy(c).addScaledVector(up, shed * .078);
    flying.position.z += .004 + .019 * cos(weaveClock) * (1 - listen);
    flying.rotation.z = Math.atan2(-up.x, up.y) - .18 * cos(weaveClock) * (1 - listen);
    flying.scale.setScalar(max(.001, thread * .92));
    shuttleGlow.material.opacity = .32 + .25 * think + .2 * voice;
    stored.visible = away > .5;
    spine(knee, W);
    weft.set(.0024 * max(.01, thread), (u, out) => {
      out.lerpVectors(flying.position, W, u);
      out.y -= .014 * sin(PI * u);
      out.z += .012 * sin(PI * u) * cos(weaveClock);
    });

    // Five threads: shoulder seam, elbow, loom pegs, then through the copper fingers.
    spine(knee * .55, q);
    feeds.forEach((feed, i) => {
      const peg = pegs[i].set((i - 2) * .0115, .062, .078).applyMatrix4(right.lower.matrixWorld);
      body.worldToLocal(peg);
      const x = -.118 - i * .02;
      const lane = (i - 2) * .025 * open * sin(PI * .5 * min(1, .55 / .7));
      feed.set(.0021, (u, out) => {
        if (u < .5) {
          // A cubic over the outside of the sleeve.
          const k = u * 2, m = 1 - k;
          const a = m * m * m, b = 3 * m * m * k, d = 3 * m * k * k, e = k * k * k;
          const ex = right.elbow.x + (i - 2) * .008, ey = right.elbow.y + .05, ez = right.elbow.z + .066;
          out.set(
            a * x + b * (x - .075) + d * ex + e * peg.x,
            a * (1.362 - i * .012) + b * (1.27 - i * .008) + d * ey + e * peg.y,
            a * (.092 - i * .006) + b * (.11 - i * .006) + d * ez + e * peg.z);
          return;
        }
        const k = (u - .5) * 2;
        out.lerpVectors(peg, A, min(1, k / .6));
        out.z += .026 * sin(PI * min(1, k / .6));
        if (k > .6) {
          const s = (k - .6) / .4;
          out.lerpVectors(A, q, s).addScaledVector(up, lane * s * s * thread);
        }
      });
    });

    beads.forEach((bead, i) => {
      spine(.14 + i * .165, bead.position);
      bead.material.opacity = (.2 + .16 * f.night + .25 * voice * bell((i / 5 - (t * .8) % 1) / .25) + .07 * think) * thread;
    });

    // Needs you: two amber loops held out to one side, one high and long, one low.
    loops.forEach((loop, i) => {
      const s = i ? 1 : -1;
      const size = need * (1 + .12 * sin(t * 2.2 + i * PI) * (live ? 1 : 0));
      const dx = s > 0 ? .055 : -.035, drop = s > 0 ? .17 : .22;
      loop.mesh.visible = need > .03;
      loop.set(.0065 * size, (u, out) => {
        const a = u * TAU, h = (1 - cos(a)) * .5;
        out.copy(B);
        out.x += (dx * h + sin(a) * .045 * sqrt(h)) * size;
        out.y -= drop * h * size;
        out.z += (.02 * s * h + .006 * sin(a * 2)) * size;
      });
      const g = loopGlow[i];
      g.position.set(B.x + dx * size, B.y - drop * size, B.z + .02 * s);
      g.material.opacity = .45 * need;
    });
    knot.visible = yes > .03;
    knot.position.set(.004, .085, .085).applyQuaternion(right.palm.quaternion).add(right.palm.position);
    knot.scale.setScalar(max(.001, yes * (1.12 + .3 * beat)));
    knot.rotation.y = live ? .35 * sin(t * .9) : 0;
    knotGlow.material.opacity = .38 + .3 * beat;
    floorGlow.material.opacity = (.07 + .14 * f.night + .5 * sin(PI * gone)) * (1 - exit);
  } };
}
