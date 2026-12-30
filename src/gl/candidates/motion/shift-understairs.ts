import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry,
  DoubleSide, DynamicDrawUsage, ExtrudeGeometry, Float32BufferAttribute, Group, InstancedMesh, LatheGeometry,
  Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, ShaderMaterial, Shape,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { TONE, glow, type Candidate, type Frame, type Mood } from '../kit';
import { cut } from './form';

/**
 * Understairs. A library ladder that kneels.
 *
 * The leading leg is a pair of enamel stringers with three bentwood treads pinned between them.
 * Standing, the treads hang down the thigh like a greave. Kneeling, the leg lies back into a flight
 * of steps and each tread swings level. One number, `kneel`, runs the whole sequence, and both legs
 * are solved from the feet, so every hinge stays pinned throughout.
 *
 * `stance` is the machine's own space: +Z is down the stairs, +X is the side with the dial.
 */

const { PI, sin, cos, sqrt, atan2, min, max, abs, hypot, exp } = Math;
const clamp = (n: number, a = 0, b = 1) => min(b, max(a, n));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (x: number, a: number, b: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * k * (k * (6 * k - 15) + 10);
};

const THIGH = .66, SHIN = .35, HAUNCH = .45, SHANK = .31, HOCK = .2;
const UPPER = .27, FORE = .26;
/** Where each tread is pinned along the stringer, lowest first. */
const PINS = [.58, .32, .06];
/** The hinge beside each tread, and the size of the line of light around it. */
const BOSS = [.66, .32, 0], HALO = [.0425, .038, .053];
const TREAD = .285, HALF = .152, SIDE = .172;
const ANKLE = .125;
const REST_YAW = -.86;
/** The wrist, when the book is standing on the top tread. */
const SHELF = new Vector3(.03, 1.062, .035);
const GRIP = .147;

/** Critically damped. It starts gently as well as stopping gently. */
class Glide {
  v = 0;
  constructor(public x: number, private readonly rate = 8) {}
  to(goal: number, dt: number, rate = this.rate) {
    if (dt <= 0) { this.x = goal; this.v = 0; return goal; }
    const e = exp(-rate * dt), d = this.x - goal, c = this.v + rate * d;
    this.x = goal + (d + c * dt) * e;
    this.v = (this.v - rate * c * dt) * e;
    return this.x;
  }
}
class Glide3 {
  readonly at = new Vector3();
  private readonly axes: Glide[];
  constructor(rate: number) { this.axes = [0, 1, 2].map(() => new Glide(0, rate)); }
  to(goal: Vector3, dt: number) {
    return this.at.set(this.axes[0].to(goal.x, dt), this.axes[1].to(goal.y, dt), this.axes[2].to(goal.z, dt));
  }
}

// ---------------------------------------------------------------- surfaces

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float grain(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;
const board = (along: string, across: string, ply: string) => /* glsl */ `
  float run = ${along}, over = ${across};
  float wander = grain(vec2(run * 5., over * 9.)) * .05;
  float ring = .5 + .5 * sin((over + wander * 1.6) * 88. + 4. * grain(vec2(run * 3., over * 14.)));
  float pore = grain(vec2(run * 55., over * 1500.));
  float layer = smoothstep(.1, .4, abs(fract(${ply} * 210.) - .5));
  diffuseColor.rgb *= mix(vec3(.7, .56, .4), vec3(1.06, 1.02, .95), .5 + .35 * ring) * (.84 + .2 * pore) * (.86 + .14 * layer);
  texture0 = .1 * (1. - ring) + .08 * pore;`;
const SURFACE = {
  plain: '',
  tread: board('vP.x', 'vP.z', 'vP.y'),
  limb: board('vP.y', 'vP.x', 'vP.z'),
  brass: /* glsl */ `
    float brush = grain(vec2(atan(vP.z, vP.y) * 3., length(vP.yz) * 2100.)) * .5 + grain(vP.xy * vec2(260., 40.)) * .5;
    diffuseColor.rgb *= .95 + .08 * brush; texture0 = .12 * brush;`,
  cork: /* glsl */ `
    float chip = grain(vec2(vP.z - vP.x * 1.3, vP.y * 1.2) * 250.);
    diffuseColor.rgb *= mix(.5, 1.15, smoothstep(.18, .62, chip));`,
  cloth: /* glsl */ `
    float weave = sin(vP.x * 2600.) * sin(vP.z * 2600.);
    diffuseColor.rgb *= .95 + .07 * weave + .1 * grain(vP.xz * 90.);`,
};

/** Shared by every solid part: how much has arrived, and the light of its own lamp and dial. */
function lighting() {
  return {
    reveal: { value: 3 }, floor: { value: 0 }, night: { value: 0 },
    lampAt: { value: new Vector3() }, lampTo: { value: new Vector3(0, -1, 0) }, lamp: { value: 0 },
    dialAt: { value: new Vector3() }, dialHue: { value: new Color() },
  };
}
type Lighting = ReturnType<typeof lighting>;

function dress<M extends MeshStandardMaterial>(material: M, shared: Lighting, kind: keyof typeof SURFACE = 'plain'): M {
  material.onBeforeCompile = shader => {
    // `floor` is a GLSL function, so that uniform travels under another name.
    Object.assign(shader.uniforms, shared, { floor_: shared.floor });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP; varying vec3 vW;')
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        vP = position;
        vec4 inRoom = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          inRoom = instanceMatrix * inRoom;
        #endif
        vW = (modelMatrix * inRoom).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vP; varying vec3 vW;
        uniform float reveal, floor_, night, lamp;
        uniform vec3 lampAt, lampTo, dialAt, dialHue;
        ${NOISE}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float line = reveal - (vW.y - floor_) - .05 * grain(vW.xz * 34. + vW.y * 21.);
        if (line < 0.) discard;
        float texture0 = 0.;
        ${SURFACE[kind]}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + texture0, .05, 1.);')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        vec3 toLamp = lampAt - vW; float far1 = length(toLamp); toLamp /= far1;
        float cone = smoothstep(.8, .965, dot(-toLamp, lampTo));
        float lit = max(0., dot(normal, normalize(mat3(viewMatrix) * toLamp)));
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .82, .54) * lamp * cone * lit / (.3 + far1 * far1);
        vec3 toDial = dialAt - vW; float far2 = length(toDial);
        lit = .25 + .75 * max(0., dot(normal, normalize(mat3(viewMatrix) * toDial)));
        totalEmissiveRadiance += (diffuseColor.rgb + .03) * dialHue * lit * .02 / (.006 + far2 * far2);
        float skim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.);
        totalEmissiveRadiance += (diffuseColor.rgb + vec3(.05, .055, .05)) * (skim * mix(.05, 1.15, night) + .035 * night);
        totalEmissiveRadiance += vec3(1., .67, .3) * 2.4 * exp(-line * 45.) * step(reveal, 2.4);`);
  };
  material.customProgramCacheKey = () => 'understairs-' + kind;
  return material;
}

// ---------------------------------------------------------------- joinery

type Piece = BufferGeometry;
const move = (g: Piece, x = 0, y = 0, z = 0) => g.translate(x, y, z);
function fuse(...pieces: Piece[]) {
  const flat = pieces.map(p => {
    const g = p.index ? p.toNonIndexed() : p;
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    return g;
  });
  return mergeGeometries(flat)!;
}

/** Cut a profile drawn in (z, y) from a board lying in the machine's side plane. */
function board3(profile: Shape, thick: number, bevel: number, curve = 10) {
  const g = new ExtrudeGeometry(profile, {
    depth: thick - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: curve,
  });
  g.translate(0, 0, bevel - thick / 2).rotateY(-PI / 2);
  return toCreasedNormals(g, .62);
}

/** A forged link hanging from its first pin: a slim web that swells around each pivot. */
function link(length: number, pins: [at: number, radius: number][], web: number, thick: number, bow = 0) {
  const top = -pins[0][1], end = length + pins[pins.length - 1][1];
  const left: Vector2[] = [], right: Vector2[] = [];
  const N = 84;
  for (let i = 0; i <= N; i++) {
    const s = mix(top, end, .5 - .5 * cos(PI * i / N));
    let w = s > 0 && s < length ? web : 0;
    for (const [at, r] of pins) {
      // A smooth union, so each boss grows out of the web with a fillet.
      const d = s - at, boss = sqrt(max(0, r * r - d * d));
      const k = .016 * min(1, w / .01), h = max(0, k - abs(w - boss)) / max(1e-6, k);
      w = max(w, boss) + h * h * k * .25;
    }
    const off = bow * sin(PI * clamp(s / length));
    left.push(new Vector2(off - w, -s));
    right.push(new Vector2(off + w, -s));
  }
  return board3(new Shape([...left, ...right.reverse().slice(1, -1)]), thick, .0065);
}

/** A turned hinge pin along X with a stepped, dished cap. */
function pin(r: number, half: number) {
  const rows: [number, number][] = [
    [0, half + .001], [r * .3, half + .001], [r * .34, half - .001], [r * .78, half], [r * .82, half + .003],
    [r * .94, half + .003], [r, half], [r, -half], [r * .94, -half - .003], [r * .8, -half - .003], [0, -half - .001],
  ];
  return toCreasedNormals(new LatheGeometry(rows.reverse().map(([a, b]) => new Vector2(a, b)), 36), .5).rotateZ(-PI / 2);
}
const lathe = (rows: [number, number][], sides = 36) =>
  toCreasedNormals(new LatheGeometry(rows.map(([r, y]) => new Vector2(r, y)), sides), .6);
const tube = (r: number, steps: number, ...points: [number, number, number][]) =>
  new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), steps, r, 16);

/** A bent-laminated step: waterfall nose, short return at the back. Its pin is the origin. */
function treadProfile() {
  const s = new Shape(), t = .03, nose = TREAD;
  s.moveTo(-.012, .018);
  s.lineTo(nose - .034, .018);
  s.quadraticCurveTo(nose, .018, nose, -.016);
  s.lineTo(nose - .004, -.05);
  s.quadraticCurveTo(nose - .012, -.06, nose - .022, -.05);
  s.lineTo(nose - .025, -.03);
  s.quadraticCurveTo(nose - .03, .018 - t, nose - .054, .018 - t);
  s.lineTo(.02, .018 - t);
  s.quadraticCurveTo(-.012, .018 - t, -.018, 0);
  s.quadraticCurveTo(-.02, .018, -.012, .018);
  return s;
}

/** The periscope's hood, open below its brow. u runs around from the crown, v from nape to mouth. */
function hoodPoint(u: number, v: number, inset: number, out: Vector3) {
  const a = u * 2 * PI, up = cos(a), across = sin(a);
  const k = sin(min(1, v * 1.32) * PI / 2) ** .62;
  const flare = 1 + .13 * v * v;
  const reach = .128 + .034 * up;
  const w = (.071 * flare - inset) * k, h = (.069 * flare - inset) * k;
  // A soft square: flat cheeks where the dial mounts.
  const box = (Math.abs(up) ** 2.7 + Math.abs(across) ** 2.7) ** (-1 / 2.7);
  return out.set(across * box * w, up * box * h + .012 * (1 - v), -.094 + inset * (1 - v) + (reach + .094) * v ** 1.18);
}
function hood(inset: number) {
  const us = 56, vs = 26, position: number[] = [], uv: number[] = [], index: number[] = [], p = new Vector3();
  for (let j = 0; j <= vs; j++) for (let i = 0; i <= us; i++) {
    hoodPoint(i / us, max(.0004, (j / vs) ** 1.4), inset, p);
    position.push(p.x, p.y, p.z);
    uv.push(i / us, j / vs);
    if (j === vs || i === us) continue;
    const a = j * (us + 1) + i, b = a + us + 1;
    if (inset > 0) index.push(a, a + 1, b, b, a + 1, b + 1);
    else index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Close the seam at the crown.
  const n = g.attributes.normal;
  for (let j = 0; j <= vs; j++) {
    const a = j * (us + 1), b = a + us;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

/** Nested brass tubes that slide and bend together along one curve. */
class Neck {
  readonly mesh: Mesh;
  private readonly rows: { seg: number; k: number; lip: number; r: number; slope: number }[] = [];
  private readonly sides = 22;
  private readonly count = 6;
  private readonly position: BufferAttribute;
  private readonly normal: BufferAttribute;
  private readonly table = new Float32Array(41);
  private readonly p = new Vector3();
  private readonly q = new Vector3();
  private readonly t = new Vector3();
  private readonly side = new Vector3();
  private readonly over = new Vector3();

  constructor(material: Material) {
    for (let seg = 0; seg < this.count; seg++) {
      const r = .0365 - .0036 * seg, lip = r + .0034;
      for (let k = 0; k <= 5; k++) this.rows.push({ seg, k: k / 5, lip: -.017, r, slope: 0 });
      for (const [at, radius, slope] of [
        [-.017, r, -1], [-.0165, lip - .001, -1], [-.0155, lip, 0], [-.0095, lip, 0], [-.0085, lip - .0012, 0],
        [-.0075, lip, 0], [-.0015, lip, 0], [-.0005, lip - .001, 1], [0, r - .0036, 1],
      ]) this.rows.push({ seg, k: 1, lip: at, r: radius, slope });
    }
    const n = this.rows.length * (this.sides + 1), index: number[] = [];
    this.position = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
    this.normal = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
    for (let j = 0; j < this.rows.length - 1; j++) for (let i = 0; i < this.sides; i++) {
      const a = j * (this.sides + 1) + i, b = a + this.sides + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setIndex(index);
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  private bezier(a: Vector3, b: Vector3, c: Vector3, d: Vector3, k: number, out: Vector3) {
    const m = 1 - k;
    return out.set(0, 0, 0).addScaledVector(a, m * m * m).addScaledVector(b, 3 * m * m * k)
      .addScaledVector(c, 3 * m * k * k).addScaledVector(d, k * k * k);
  }

  bend(a: Vector3, b: Vector3, c: Vector3, d: Vector3) {
    const { p, q, t, side, over, table, sides } = this;
    table[0] = 0;
    q.copy(a);
    for (let i = 1; i <= 40; i++) {
      this.bezier(a, b, c, d, i / 40, p);
      table[i] = table[i - 1] + p.distanceTo(q);
      q.copy(p);
    }
    const piece = table[40] / this.count;
    side.set(1, 0, 0);
    let cell = 0;
    for (let j = 0; j < this.rows.length; j++) {
      const row = this.rows[j];
      const s = clamp(row.seg * piece + max(0, row.k * piece + row.lip * (row.k === 1 ? 1 : row.k)), 0, table[40]);
      while (cell > 0 && table[cell] > s) cell--;
      while (cell < 39 && table[cell + 1] < s) cell++;
      const k = (cell + clamp((s - table[cell]) / max(1e-6, table[cell + 1] - table[cell]))) / 40;
      this.bezier(a, b, c, d, k, p);
      const m = 1 - k;
      t.set(0, 0, 0).addScaledVector(a, -m * m).addScaledVector(b, m * m - 2 * m * k)
        .addScaledVector(c, 2 * m * k - k * k).addScaledVector(d, k * k).normalize();
      side.addScaledVector(t, -side.dot(t)).normalize();
      over.crossVectors(t, side);
      const flat = row.slope ? .5 : 1;
      for (let i = 0; i <= sides; i++) {
        const h = i / sides * 2 * PI, x = cos(h), y = sin(h), v = j * (sides + 1) + i;
        const nx = side.x * x + over.x * y, ny = side.y * x + over.y * y, nz = side.z * x + over.z * y;
        this.position.setXYZ(v, p.x + nx * row.r, p.y + ny * row.r, p.z + nz * row.r);
        this.normal.setXYZ(v, nx * flat + t.x * row.slope, ny * flat + t.y * row.slope, nz * flat + t.z * row.slope);
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- the machine

export function create(): Candidate {
  const root = new Group(), stance = new Group();
  root.add(stance);
  const shared = lighting();
  const enamel = dress(new MeshPhysicalMaterial({ color: 0x0b4029, roughness: .34, metalness: 0, clearcoat: 1, clearcoatRoughness: .07, envMapIntensity: 1.15 }), shared);
  const brass = dress(new MeshStandardMaterial({ color: 0xc9a669, roughness: .2, metalness: .95, emissive: 0x2c1c0a, emissiveIntensity: .4, envMapIntensity: 2.2 }), shared, 'brass');
  const wood = { color: 0xb9823f, roughness: .4, clearcoat: .35, clearcoatRoughness: .3 };
  const ash = dress(new MeshPhysicalMaterial(wood), shared, 'tread');
  const limb = dress(new MeshPhysicalMaterial(wood), shared, 'limb');
  const cork = dress(new MeshStandardMaterial({ color: 0xb98a58, roughness: .95 }), shared, 'cork');
  const dark = dress(new MeshStandardMaterial({ color: 0x2b1d14, roughness: .5, metalness: .4, side: DoubleSide }), shared);
  const pad = dress(new MeshStandardMaterial({ color: 0x4a2c1c, roughness: .82 }), shared, 'cloth');
  const cloth = dress(new MeshStandardMaterial({ color: 0x9c1c18, roughness: .8, emissive: 0x2a0302, emissiveIntensity: .35 }), shared, 'cloth');
  const paper = dress(new MeshStandardMaterial({ color: 0xeadfc6, roughness: .9 }), shared);
  const put = (parent: Group, material: Material, ...pieces: Piece[]) => {
    const mesh = new Mesh(pieces.length > 1 ? fuse(...pieces) : pieces[0], material);
    parent.add(mesh);
    return mesh;
  };
  const part = (parent = stance) => { const g = new Group(); parent.add(g); return g; };
  const several = (geometry: Piece, material: Material, n: number) => {
    const mesh = new InstancedMesh(geometry, material, n);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    stance.add(mesh);
    return mesh;
  };

  // The leading leg: two stringers.
  const thigh = part();
  const axle = (r: number) => new CylinderGeometry(r, r, SIDE * 2, 14).rotateZ(PI / 2);
  const caps = (r: number, half: number) => fuse(move(pin(r, .014), half - .014), move(pin(r, .014), .014 - half), axle(.0115));
  const stringer = () => link(THIGH, [[0, .07], [PINS[1], .049], [THIGH, .058]], .0365, .03);
  put(thigh, enamel, move(stringer(), SIDE + .015), move(stringer(), -SIDE - .015));
  put(thigh, brass, caps(.046, SIDE + .035), move(caps(.032, SIDE + .034), 0, -PINS[1]), move(caps(.036, SIDE + .035), 0, -THIGH),
    ...[.19, .45].flatMap(s => [SIDE + .031, -SIDE - .031].map(x => move(new SphereGeometry(.006, 10, 6), x, -s, .012))));

  const shin = part();
  const rail1 = link(SHIN, [[0, .053], [SHIN, .036]], .031, .027);
  const lean = (g: Piece, sign: number) => {
    // The two sides draw in from the stringers to a single ankle.
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + sign * mix(SIDE - .015, .057, ease(-p.getY(i), .02, SHIN - .03)));
    return toCreasedNormals(g, .62);
  };
  put(shin, enamel, lean(rail1.clone(), 1), lean(rail1, -1));
  const slat = new Shape();
  slat.moveTo(-.115, -.1); slat.lineTo(.115, -.1);
  slat.bezierCurveTo(.085, -.17, .05, -.24, .046, -.325);
  slat.quadraticCurveTo(0, -.35, -.046, -.325);
  slat.bezierCurveTo(-.05, -.24, -.085, -.17, -.115, -.1);
  const slatBoard = new ExtrudeGeometry(slat, { depth: .012, bevelSize: .004, bevelThickness: .004, bevelSegments: 3, curveSegments: 14 });
  put(shin, limb, move(toCreasedNormals(slatBoard, .6), 0, 0, .012));

  // The bracing leg, in three parts like a hind leg.
  const haunch = part(), shank = part(), hock = part();
  const shell = (rows: Parameters<typeof cut>[0]) => cut(rows, (p, a) => {
    const n = (abs(sin(a)) ** 2.8 + abs(cos(a)) ** 2.8) ** (-1 / 2.8);
    p.x *= n; p.z = (p.z - .0) * mix(1, n, .7);
  }, 32, 5);
  put(haunch, limb, shell([[-.39, 0, 0], [-.388, .026, .024], [-.34, .034, .036], [-.22, .043, .06, -.012], [-.1, .046, .062, -.012], [-.045, .04, .04], [-.04, 0, 0]]));
  put(haunch, enamel, move(link(HAUNCH, [[0, .055], [HAUNCH, .04]], .023, .02), .054), move(link(HAUNCH, [[0, .055], [HAUNCH, .04]], .023, .02), -.054));
  put(haunch, brass, pin(.032, .068), move(pin(.025, .068), 0, -HAUNCH));
  put(shank, limb, shell([[-.265, 0, 0], [-.262, .024, .024], [-.2, .034, .042, .012], [-.12, .039, .052, .016], [-.055, .036, .036], [-.045, 0, 0]]));
  put(shank, enamel, link(SHANK, [[0, .037], [SHANK, .034]], .021, .05));
  put(shank, brass, move(pin(.023, .053), 0, -SHANK));
  put(hock, enamel, move(link(HOCK, [[0, .035], [HOCK, .03]], .022, .018), .036), move(link(HOCK, [[0, .035], [HOCK, .03]], .022, .018), -.036));
  put(hock, brass, move(pin(.019, .048), 0, -HOCK), tube(.006, 6, [0, -.04, -.012], [0, -.1, -.02], [0, -.17, -.014]));

  // Shoes, built from the ankle.
  const shoe = move(cut([
    [.026, .001, .001], [.027, .066, .116], [.045, .069, .119], [.066, .064, .112, -.003], [.09, .052, .084, -.024],
    [.11, .04, .055, -.042], [.128, .032, .036, -.048], [.134, .022, .026, -.048], [.134, 0, 0, -.048],
  ], (p, a) => { if (p.z > 0) p.x *= 1 - .16 * (p.z / .12) ** 2; p.y += .006 * max(0, cos(a)) * (p.y > .04 ? 1 : 0); }, 44, 5), 0, 0, .037);
  const sole = move(cut([[0, 0, 0], [.0005, .064, .114], [.005, .07, .121], [.022, .07, .121], [.028, .067, .117], [.0285, 0, 0]],
    p => { if (p.z > 0) p.x *= 1 - .16 * (p.z / .12) ** 2; }, 44, 4), 0, 0, .037);
  const welt = new TorusGeometry(1, .0022, 6, 60).rotateX(PI / 2);
  {
    const p = welt.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), l = hypot(x, z), out = l - 1;
      const zz = z / l * (.119 + out);
      p.setXYZ(i, x / l * (.069 + out) * (zz > 0 ? 1 - .16 * (zz / .12) ** 2 : 1), p.getY(i) + .029, zz + .037);
    }
  }
  const shoes = several(shoe, enamel, 2), soles = several(sole, cork, 2), welts = several(welt, brass, 2);

  // Three treads, their stays, and a fine line of light under each nose and around each hinge.
  const treads = several(board3(treadProfile(), HALF * 2, .006, 9), ash, 3);
  const bracket = (x: number) => fuse(move(new BoxGeometry(.01, .022, .06), x, -.02, .035), move(pin(.009, .01), x, -.026, TREAD * .58));
  const brackets = several(fuse(bracket(HALF - .012), bracket(-HALF + .012), pin(.012, SIDE)), brass, 3);
  const lines = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const strip = several(fuse(
    move(new BoxGeometry(HALF * 1.8, .0032, .0032), 0, -.0585, TREAD - .013),
  ), lines, 3);
  const halo = (sign: number) => new TorusGeometry(1, .036, 6, 56).rotateY(PI / 2).scale(.05, 1, 1).translate(sign * (SIDE + .031), 0, 0);
  const halos = several(fuse(halo(1), halo(-1)), lines, 3);
  const collar = several(fuse(new CylinderGeometry(.0065, .0065, 1, 12), new CylinderGeometry(.0085, .0085, .55, 12).translate(0, .22, 0)), brass, 6);

  // The handrail hangs from the yoke and comes down to a cup on the leading foot.
  const rail = part();
  const RAIL_END = new Vector3(0, -.78, .57);
  put(rail, brass, tube(.0125, 74, [0, 0, 0], [0, .022, .07], [0, .012, .17], [0, -.075, .32], [0, -.19, .465], [0, -.31, .55], [0, -.45, .57], [0, -.62, .57], [0, -.79, .57]),
    move(pin(.026, .016)), move(lathe([[0, 0], [.019, 0], [.021, .006], [.021, .03], [.017, .036], [.0125, .037]]), 0, -.797, .57));
  const stay = new Mesh(new CylinderGeometry(.008, .011, 1, 14), brass);
  stance.add(stay);

  // Shoulder yoke.
  const yoke = part();
  put(yoke, enamel, cut([
    [-.045, 0, 0], [-.044, .118, .092, -.012], [-.025, .13, .106, -.012], [.03, .128, .104, -.012], [.09, .108, .084, -.004],
    [.15, .08, .062, .006], [.205, .058, .053, .016], [.255, .05, .05, .024], [.262, .044, .044, .025], [.262, 0, 0, .025],
  ], (p, a, v) => {
    const n = (abs(sin(a)) ** 3.2 + abs(cos(a)) ** 3.2) ** (-1 / 3.2), k = 1 - clamp((v - .35) / .4);
    p.x *= mix(1, n, k); p.z *= mix(1, n, k);
  }, 60, 6));
  const belt = tube(.0035, 90, ...Array.from({ length: 29 }, (_, i): [number, number, number] => {
    const a = i / 28 * 2 * PI, n = (abs(sin(a)) ** 3.2 + abs(cos(a)) ** 3.2) ** (-1 / 3.2);
    return [sin(a) * .1305 * n, -.018, (-.012 + cos(a) * .1065) * n];
  }));
  const neckRing = lathe([[.034, .014], [.044, .014], [.049, .009], [.049, -.006], [.053, -.01], [.053, -.02], [.047, -.024]]);
  put(yoke, brass, belt, move(neckRing.rotateX(.2), 0, .272, .027),
    move(pin(.034, .015), .1, .115, .055), move(pin(.022, .02), -.13, .1, .04));

  const neck = new Neck(dress(brass.clone(), shared));
  stance.add(neck.mesh);

  // Periscope head.
  const head = part();
  head.name = 'portrait-focus';
  head.userData.eyeHeight = 0;
  head.scale.setScalar(1.17);
  put(head, enamel, hood(0));
  put(head, dark, hood(.0065), move(new CylinderGeometry(.066, .058, .012, 40).rotateX(PI / 2), 0, .002, .022));
  const lip = Array.from({ length: 49 }, (_, i): [number, number, number] => {
    const p = hoodPoint(i / 48, 1, .003, new Vector3());
    return [p.x, p.y, p.z];
  });
  put(head, brass, tube(.0042, 120, ...lip),
    move(lathe([[.03, 0], [.047, 0], [.05, .006], [.05, .018], [.045, .023], [.045, .036], [.047, .039], [.047, .044], [.041, .047], [.037, .04], [.036, .02]], 44).rotateX(PI / 2), 0, -.006, .026),
    move(lathe([[.018, -.03], [.024, -.03], [.026, -.024], [.026, -.005], [.032, .002], [.034, .014], [.03, .022]]).rotateX(-PI / 2 + .3), 0, .026, -.092));
  const lensUniforms = { iris: { value: .6 }, warmth: { value: 1 }, tint: { value: new Color(TONE.light) }, reveal: shared.reveal };
  const objective = new Mesh(new SphereGeometry(.056, 40, 16, 0, 2 * PI, 0, .74).rotateX(PI / 2).translate(0, -.006, .021), new ShaderMaterial({
    uniforms: lensUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vN, vE, vL; varying vec2 vXY;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vN = normalize(normalMatrix * normal); vE = normalize(-p.xyz);
        vL = vE * normalMatrix; vXY = (position.xy + vec2(0., .006)) / .0378;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float iris, warmth, reveal; uniform vec3 tint;
      varying vec3 vN, vE, vL; varying vec2 vXY;
      void main() {
        if (reveal < 1.5) discard;
        vec3 n = normalize(vN), e = normalize(vE);
        // The leaves of the iris sit well behind the glass, so they slide as you walk past.
        vec2 deep = vXY * .86 - vL.xy * .42;
        float r = length(deep), a = atan(deep.y, deep.x), leaf = 6.2831853 / 7.;
        float swirl = mod(a + (1. - iris) * 1.4 + r * .5, leaf) - leaf * .5;
        float gate = r * cos(swirl) / cos(leaf * .5);
        float open = 1. - smoothstep(iris * .66 - .025, iris * .66 + .025, gate);
        vec3 blades = mix(vec3(.055, .036, .022), vec3(.34, .2, .08), smoothstep(-.42, .42, swirl)) * (1. - .5 * r);
        vec3 well = tint * (.16 + 1.15 * exp(-r * r * 9.)) * warmth;
        vec3 c = mix(blades, well, open);
        c += tint * .3 * warmth * exp(-abs(gate - iris * .66) * 45.);
        float rim = pow(1. - abs(dot(n, e)), 2.);
        c += mix(vec3(.12, .3, .27), vec3(.5, .25, .4), .5 + .5 * sin(8. * length(vXY))) * (.1 + .5 * rim);
        vec3 h = normalize(e + normalize(vec3(-.5, .75, .7)));
        c += vec3(1., .95, .85) * (smoothstep(.985, .992, dot(n, h)) + .25 * smoothstep(.93, .99, dot(n, normalize(e + vec3(.6, -.5, .6)))));
        c *= smoothstep(1.06, .9, length(vXY)) * .85 + .15;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  head.add(objective);
  const task = new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false });
  put(head, task, ...[-2, -1, 0, 1, 2].map(i => move(new SphereGeometry(.0036, 10, 8), i * .0155, .057 - .0016 * i * i, .098 - .001 * i * i)));

  const dialArm = part(head), dialSpin = part(dialArm);
  dialArm.position.set(.068, .004, -.008);
  const knurl = new Shape();
  for (let i = 0; i < 128; i++) {
    const a = i / 128 * 2 * PI, r = .0335 + .0017 * clamp(1.6 * sin(a * 32), -1, 1);
    if (i) knurl.lineTo(cos(a) * r, sin(a) * r); else knurl.moveTo(r, 0);
  }
  const amber = dress(new MeshPhysicalMaterial({ color: 0xa85a0c, roughness: .16, clearcoat: 1 }), { ...shared, dialHue: { value: new Color(0) } });
  put(dialSpin, amber, toCreasedNormals(new ExtrudeGeometry(knurl, { depth: .013, bevelSize: .003, bevelThickness: .003, bevelSegments: 3 }), .5).rotateY(PI / 2).translate(.004, 0, 0));
  put(dialSpin, brass, lathe([[0, .022], [.009, .022], [.012, .0205], [.0125, .018]], 28).rotateZ(-PI / 2), move(new BoxGeometry(.0025, .017, .0034), .0208, .022, 0));
  put(dialArm, brass, lathe([[0, -.004], [.033, -.004], [.038, 0], [.039, .006], [.037, .008], [.03, .006]]).rotateZ(-PI / 2));
  const spindle = new Mesh(new CylinderGeometry(.011, .013, 1, 18).rotateZ(PI / 2).translate(-.5, 0, 0), brass);
  dialArm.add(spindle);
  const ticks = new MeshBasicMaterial({ color: TONE.amber, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, toneMapped: false });
  const tickRing = put(dialArm, ticks, ...Array.from({ length: 11 }, (_, i) => {
    const a = (i / 10 - .5) * 4.2;
    return new BoxGeometry(.002, i % 5 ? .008 : .014, .0024).translate(0, i % 5 ? .05 : .053, 0).rotateX(a).translate(.009, 0, 0);
  }));
  const dialGlow = glow(TONE.amber, .3, 0);
  dialGlow.position.x = .02;
  dialArm.add(dialGlow);

  // The lamp's faint beam.
  const beamLevel = { value: 0 };
  const beam = new Mesh(new CylinderGeometry(.045, .078, 1, 40, 1, true).translate(0, -.5, 0).rotateX(-PI / 2), new ShaderMaterial({
    uniforms: { level: beamLevel }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: /* glsl */ `varying vec3 vN, vE; varying float vK;
      void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vE = normalize(-p.xyz); vK = position.z; gl_Position = projectionMatrix * p; }`,
    fragmentShader: /* glsl */ `uniform float level; varying vec3 vN, vE; varying float vK;
      void main() { float f = abs(dot(normalize(vN), normalize(vE)));
        gl_FragColor = vec4(vec3(1., .78, .46) * level * f * f * pow(max(0., 1. - vK), 1.7), 1.);
        #include <colorspace_fragment>
      }`,
  }));
  beam.position.set(0, 0, .09);
  beam.scale.set(1, 1, .15);
  head.add(beam);

  // Arm and padded gripper.
  const upper = part(), fore = part(), hand = part();
  put(upper, enamel, link(UPPER, [[0, .036], [UPPER, .034]], .024, .042));
  put(upper, brass, pin(.023, .026), move(pin(.022, .036), 0, -UPPER));
  put(fore, enamel, lathe([[0, -.205], [.017, -.205], [.021, -.2], [.0225, -.13], [.0265, -.125], [.027, -.05], [.021, -.036], [0, -.034]].reverse() as [number, number][], 28),
    move(link(.06, [[0, .032], [.06, .022]], .02, .014), .021), move(link(.06, [[0, .032], [.06, .022]], .02, .014), -.021));
  put(fore, brass, lathe([[0, -.262], [.012, -.258], [.0135, -.205], [.024, -.203], [.025, -.192], [.0215, -.19]], 28), move(lathe([[.0225, -.004], [.029, -.003], [.029, .004], [.0265, .006]]), 0, -.128));
  put(hand, brass, new SphereGeometry(.021, 24, 16), lathe([[0, .014], [.022, .014], [.0265, .019], [.0265, .029], [.02, .034], [0, .034]], 28).rotateX(PI / 2),
    move(pin(.011, .032), 0, 0, .03));
  const jaw = (sign: number) => {
    const g = part(hand);
    const finger = (x: number) => tube(.0074, 18, [x, 0, .028], [x, sign * .021, .038], [x, sign * .026, .06], [x * .9, sign * .013, .083]);
    put(g, brass, finger(.017), finger(-.017));
    const cushion = new SphereGeometry(1, 26, 14);
    cushion.scale(.03, .0075, .026).translate(0, sign * .0075, .083);
    put(g, pad, cushion);
    return g;
  };
  const jaws = [jaw(1), jaw(-1)];

  // The book. Its own origin is its centre and it lies flat, spine at the outer end.
  const book = part();
  const cover = (y: number) => board3(new Shape([new Vector2(-.094, y - .0016), new Vector2(.094, y - .0016), new Vector2(.094, y + .0016), new Vector2(-.094, y + .0016)]), .142, .0008);
  const spine = cut([[-.094, 0, 0], [-.0938, .011, .0185], [.0938, .011, .0185], [.094, 0, 0]], undefined, 24, 2).rotateX(PI / 2).translate(.066, 0, 0);
  put(book, cloth, cover(.0165), cover(-.0165), spine);
  const leaves: Piece[] = [new BoxGeometry(.128, .0298, .18).translate(-.003, 0, 0)];
  put(book, paper, ...leaves);
  const gilt: Piece[] = [];
  for (const z of [-.07, -.058, .045, .07]) gilt.push(new TorusGeometry(.0188, .0009, 5, 20, PI).rotateZ(-PI / 2).scale(.6, 1, 1.6).translate(.0665, 0, z));
  for (const y of [.0184, -.0184]) for (const [w, d, x, z] of [[.1, .0012, -.004, .08], [.1, .0012, -.004, -.08], [.0012, .16, .046, 0], [.0012, .16, -.054, 0], [.034, .0012, -.004, .004], [.024, .0012, -.004, -.006]])
    gilt.push(new BoxGeometry(w, .0006, d).translate(x, y, z));
  put(book, brass, ...gilt);

  // -------------------------------------------------------------- motion

  const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1);
  const m = new Matrix4(), q = new Quaternion(), turned = new Quaternion(), a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();
  const e1 = new Vector3(), e2 = new Vector3(), e3 = new Vector3();
  const hue = new Color(), champagne = new Color(TONE.light), mint = new Color(TONE.mint), waiting = new Color(TONE.amber);
  const knee = { z: 0, y: 0 };
  function solve(az: number, ay: number, bz: number, by: number, la: number, lb: number, side: number) {
    const dz = bz - az, dy = by - ay, span = min(la + lb - 1e-4, max(abs(la - lb) + 1e-3, hypot(dz, dy)));
    const l = hypot(dz, dy), uz = dz / l, uy = dy / l;
    const along = (la * la - lb * lb + span * span) / (2 * span), h = side * sqrt(max(0, la * la - along * along));
    knee.z = az + uz * along - uy * h;
    knee.y = ay + uy * along + uz * h;
  }
  const swing = (g: Group, x: number, z0: number, y0: number, z1: number, y1: number) => {
    g.position.set(x, y0, z0);
    return g.rotation.x = atan2(z0 - z1, y0 - y1);
  };
  /** Stand a unit cylinder between two points. */
  const span = (from: Vector3, to: Vector3, out: Matrix4) => {
    d.subVectors(from, to);
    const l = d.length();
    turned.setFromUnitVectors(Y, d.multiplyScalar(1 / max(1e-5, l)));
    e1.addVectors(from, to).multiplyScalar(.5);
    return out.compose(e1, turned, e2.set(1, l, 1));
  };
  /** Hang a limb from one joint to the next, its hinge square to the plane of the elbow. */
  const aim = (g: Group, from: Vector3, to: Vector3, hinge: Vector3) => {
    e2.subVectors(from, to).normalize();
    e1.copy(hinge).addScaledVector(e2, -hinge.dot(e2)).normalize();
    e3.crossVectors(e1, e2);
    g.quaternion.setFromRotationMatrix(m.makeBasis(e1, e2, e3));
    g.position.copy(from);
  };

  const yaw = new Glide(REST_YAW, 5), away = new Glide(0, 2.6), stepping = new Glide(0, 9), walk = new Glide(0, 7);
  const reach = new Glide3(9.5), wristPitch = new Glide(PI / 2, 9), wristYaw = new Glide(0, 9), open = new Glide(0, 16);
  const perch = new Glide3(6.5), gazeYaw = new Glide(0, 7), gazePitch = new Glide(.3, 7), roll = new Glide(0, 6);
  const dialOut = new Glide(0, 7), dialTurn = new Glide(0, 9), iris = new Glide(.6, 11), lamp = new Glide(.5, 7), speech = new Glide(0, 18);
  const lit = [0, 1, 2].map(() => new Glide(.4, 9));
  const goal = new Vector3(), headGoal = new Vector3(), shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3();
  const pinAt = [new Vector3(), new Vector3(), new Vector3()];
  const f = new Vector3();
  let kneel = 1, gait = 0, since = 0, still = 0, last: Mood = 'idle', first = true;
  /** What the gripper is doing about the book: holding, rising clear, free, coming back above it, closing on it. */
  let grip: 'held' | 'clear' | 'free' | 'over' | 'down' = 'held';

  function update(frame: Frame) {
    const snap = first || frame.dt <= 0 || frame.reduced;
    const dt = snap ? 0 : min(frame.dt, .05);
    const { mood, presence } = frame;
    if (mood !== last || first) since = 0; else since += dt;
    last = mood;
    first = false;
    const t = frame.reduced ? 1.4 : frame.time;
    // A still of a mood shows the middle of its gesture.
    const age = snap && since === 0 ? .55 : since;
    root.visible = presence > .012;
    shared.reveal.value = presence > .5 ? 3 : 2.05 * ease(presence, 0, .5);
    shared.floor.value = root.matrixWorld.elements[13];
    shared.night.value = frame.night;

    // ---- where it is going
    const pace = frame.reduced ? 0 : hypot(frame.travel.x, frame.travel.z);
    still = pace > .03 ? .5 : max(0, still - dt);
    const moving = pace > .03 || still > 0;
    const leaving = mood === 'unbound';
    const wantsBook = mood !== 'speaking' || moving;
    const arrived = ease(presence, .12, 1);
    let kneelGoal = moving || leaving ? 0 : arrived;
    if (grip !== 'held' && !snap) kneelGoal = max(kneel, kneelGoal);
    // Walk back to the middle before going down again.
    if (away.x > .12) kneelGoal = min(kneelGoal, .12);
    if (snap) kneel = kneelGoal;
    else {
      const rate = moving ? 1.9 : leaving ? .85 : .62;
      kneel += clamp(kneelGoal - kneel, -rate * dt, rate * dt);
    }
    const down = ease(kneel, .16, .82);

    let heading = REST_YAW;
    if (pace > .03) heading = clamp(atan2(frame.travel.x, max(.001, frame.travel.z)), -1.45, 1.45);
    else if (moving) heading = clamp(yaw.x, -1.45, 1.45);
    else if (leaving && kneel < .5) heading = -2.5;
    const turn = yaw.to(heading, dt);
    const gone = away.to(leaving && kneel < .12 ? 1 : 0, dt, leaving ? 2.6 : 4.5);
    stance.rotation.y = turn;
    stance.position.set(sin(-2.5) * .2 * gone, 0, cos(-2.5) * .2 * gone);
    const ground = pace + abs(away.v) * .2 + abs(yaw.v) * .1 * (1 - down);
    gait = (gait + ground * dt / .42) % 1;
    const stride = stepping.to(clamp(ground / .13) * (1 - down), dt);
    const walking = walk.to(moving || leaving ? 1 : 0, dt);

    // ---- feet, hip, legs
    const foot = (phase: number) => {
      const p = phase % 1;
      if (p < .6) { knee.z = .126 * (1 - p / .3); knee.y = 0; }
      else { const k = (p - .6) / .4; knee.z = .126 * (2 * k * k * (3 - 2 * k) - 1); knee.y = sin(PI * k); }
    };
    const k1 = ease(kneel, 0, .4), k2 = ease(kneel, .1, .5);
    foot(gait);
    const fz = mix(.07 + knee.z * stride, .4, k1), fy = ANKLE + .05 * knee.y * stride + .075 * sin(PI * k1);
    const fPitch = -.3 * knee.y * stride - .28 * sin(PI * k1);
    foot(gait + .5);
    const bz = mix(-.15 + knee.z * stride, -.445, k2), by = ANKLE + .05 * knee.y * stride + .05 * sin(PI * k2);
    const bPitch = .32 * knee.y * stride + .22 * sin(PI * k2);
    // Breath is a slight give in the hips. The feet stay put.
    const breath = sin(t * 1.35);
    const nod = mood === 'approved' ? sin(PI * clamp(age / 1.25)) ** 2 : 0;
    const hipZ = mix(-.045, -.24, down) + .003 * sin(t * .7) * down;
    const hipY = mix(1.015 + .011 * cos(gait * 4 * PI) * stride, .858, down) + .0035 * breath - .012 * nod;

    solve(hipZ, hipY, fz, fy, THIGH, SHIN, -1);
    const kz = knee.z, ky = knee.y;
    const slope = swing(thigh, 0, hipZ, hipY, kz, ky);
    swing(shin, 0, kz, ky, fz, fy);
    const tilt = mix(.16, -.1, down) + .5 * bPitch;
    const hz = bz + sin(tilt) * HOCK, hy = by + cos(tilt) * HOCK;
    solve(hipZ - .02, hipY - .03, hz, hy, HAUNCH, SHANK, 1);
    swing(haunch, .02, hipZ - .02, hipY - .03, knee.z, knee.y);
    swing(shank, .02, knee.z, knee.y, hz, hy);
    swing(hock, .02, hz, hy, bz, by);
    for (let i = 0; i < 2; i++) {
      // The shoe pivots at the ankle.
      const p = i ? bPitch : fPitch;
      q.setFromAxisAngle(X, p);
      a.set(0, -ANKLE, 0).applyQuaternion(q).add(b.set(i ? .02 : 0, i ? by : fy, i ? bz : fz));
      m.compose(a, q, ONE);
      shoes.setMatrixAt(i, m); soles.setMatrixAt(i, m); welts.setMatrixAt(i, m);
    }
    shoes.instanceMatrix.needsUpdate = soles.instanceMatrix.needsUpdate = welts.instanceMatrix.needsUpdate = true;

    // ---- treads open from the bottom of the flight to the top
    for (let i = 0; i < 3; i++) {
      const k = ease(kneel, .4 + .13 * i, .7 + .13 * i);
      const p = pinAt[i].set(0, -PINS[i], .012).applyAxisAngle(X, slope).add(thigh.position);
      const angle = mix(slope + PI / 2 - .13, 0, k) - .045 * sin(PI * k) * k;
      q.setFromAxisAngle(X, angle);
      halos.setMatrixAt(i, m.compose(a.set(0, -BOSS[i], 0).applyAxisAngle(X, slope).add(thigh.position), q, b.set(1, HALO[i], HALO[i])));
      m.compose(p, q, ONE);
      treads.setMatrixAt(i, m); brackets.setMatrixAt(i, m); strip.setMatrixAt(i, m);
      for (let s = 0; s < 2; s++) {
        const x = (s ? 1 : -1) * (HALF - .012);
        a.set(x, -.026, TREAD * .58).applyQuaternion(q).add(p);
        b.set(x, -min(PINS[i] + .15, THIGH - .02), .008).applyAxisAngle(X, slope).add(thigh.position);
        collar.setMatrixAt(i * 2 + s, span(a, b, m));
      }
    }
    treads.instanceMatrix.needsUpdate = brackets.instanceMatrix.needsUpdate = strip.instanceMatrix.needsUpdate = halos.instanceMatrix.needsUpdate = collar.instanceMatrix.needsUpdate = true;

    // ---- yoke and rail
    yoke.position.set(0, hipY + .02, hipZ - .012);
    yoke.rotation.x = mix(.03 + .06 * stride, .1, down) + .012 * breath + .05 * nod;
    const swung = ease(kneel, .46, .94);
    rail.position.set(-.205, .1, .04).applyQuaternion(yoke.quaternion).add(yoke.position);
    rail.rotation.x = mix(.66, 0, swung) - .05 * sin(PI * swung) + .02 * sin(gait * 4 * PI) * stride;
    // The cup's stay reaches in to the ankle as the rail lands.
    a.copy(RAIL_END).applyQuaternion(rail.quaternion).add(rail.position);
    b.set(-.045, fy + .03, fz - .01);
    b.lerpVectors(c.set(a.x + .03, a.y, a.z), b, max(.02, ease(kneel, .8, 1)));
    span(a, b, stay.matrix);
    stay.matrix.decompose(stay.position, stay.quaternion, stay.scale);
    stay.visible = kneel > .78;

    // ---- book and gripper
    const voice = speech.to(frame.reduced && mood === 'speaking' ? .7 : frame.voice, dt);
    const settled = ease(kneel, .62, 1);
    const onShelf = b.copy(SHELF);
    onShelf.y += hipY - .858;
    let pitch = PI / 2, twist = 0, jawOpen = 0;
    if (snap) grip = wantsBook ? 'held' : 'free';
    const near = reach.at.distanceTo(onShelf);
    if (grip === 'held' && !wantsBook && near < .012 && wristPitch.x > 1.5) grip = 'clear';
    else if (grip === 'clear' && reach.at.y > onShelf.y + .055) grip = wantsBook ? 'over' : 'free';
    else if (grip === 'free' && wantsBook) grip = 'over';
    else if (grip === 'over' && abs(wristPitch.x - PI / 2) < .06 && hypot(reach.at.x - onShelf.x, reach.at.z - onShelf.z) < .012) grip = 'down';
    else if (grip === 'down' && near < .008) grip = 'held';
    goal.copy(onShelf);
    if (grip === 'held') {
      if (mood === 'listening' && wantsBook) {
        goal.set(.05, .985 + .008 * breath, .235);
        pitch = .12;
      } else if (mood === 'approved') {
        // Lowered into reach.
        const k = ease(age, 0, .5);
        goal.set(.06, mix(.985, .85, k), mix(.2, .25, k));
        pitch = mix(.3, .2, k);
      }
      // On its feet it carries the book against the yoke.
      if (settled < 1) {
        c.set(.06, hipY + .2, hipZ + .2);
        goal.lerpVectors(c, a.copy(goal), settled);
        pitch = mix(1.18, pitch, settled);
      }
    } else if (grip === 'free') {
      goal.set(.2 + .03 * sin(t * 1.1), 1.1 + .07 * voice, .22 + .03 * voice);
      pitch = -.32 - .28 * voice;
      twist = .32 + .14 * sin(t * .9);
      jawOpen = .2 + .8 * voice;
    } else {
      jawOpen = .75;
      if (grip !== 'down') goal.y += .085;
    }
    wrist.copy(reach.to(goal, dt));
    hand.position.copy(wrist);
    hand.rotation.set(wristPitch.to(pitch, dt), wristYaw.to(twist, dt), 0, 'YXZ');
    const gape = open.to(jawOpen, dt);
    jaws[0].position.y = .0185 + .022 * gape;
    jaws[1].position.y = -jaws[0].position.y;
    jaws[0].rotation.x = -.32 * gape;
    jaws[1].rotation.x = .32 * gape;
    if (grip === 'held') {
      book.quaternion.copy(hand.quaternion);
      book.position.set(0, 0, GRIP).applyQuaternion(hand.quaternion).add(hand.position);
    } else {
      book.rotation.set(PI / 2, 0, 0);
      book.position.set(onShelf.x, onShelf.y - GRIP, onShelf.z);
    }
    shoulder.set(.128, .115, .055).applyQuaternion(yoke.quaternion).add(yoke.position);
    a.subVectors(wrist, shoulder);
    const l = min(a.length(), UPPER + FORE - .001);
    a.normalize();
    const along = (UPPER * UPPER - FORE * FORE + l * l) / (2 * l), h = sqrt(max(0, UPPER * UPPER - along * along));
    c.set(.75, mix(-.9, .8, settled), mix(-.3, -.12, settled));
    c.addScaledVector(a, -c.dot(a)).normalize();
    elbow.copy(shoulder).addScaledVector(a, along).addScaledVector(c, h);
    c.cross(a).normalize();
    f.copy(c);
    aim(upper, shoulder, elbow, f);
    aim(fore, elbow, wrist, f);

    // ---- periscope
    const extend = ease(kneel, .3, .95);
    let gy = -.5 + .06 * sin(t * .53), gp = .24 + .03 * sin(t * .8), tip = .05 * sin(t * .47), eye = .6, beamGoal = .35;
    // Every so often it checks on the book.
    const glance = mood === 'idle' ? ease(sin(t * .42 - 1.7), .72, .95) : 0;
    headGoal.set(.02 + .012 * sin(t * .61), 1.55 + .008 * breath, .2 + .01 * sin(t * .47));
    let stop = -1, dialGoal = 0;
    if (mood === 'listening') {
      headGoal.set(.17, 1.385 + .006 * breath, .24);
      gy = 0; gp = .02; tip = -.24; eye = .92; beamGoal = .15;
    } else if (mood === 'thinking') {
      const phase = frame.reduced ? 1 : snap ? 1 : (since / 1.35) % 4;
      stop = min(3, Math.floor(phase));
      headGoal.set(.36, 1.15 + .11 * min(stop, 2), .25 - .05 * min(stop, 2));
      if (stop < 3) {
        c.set(HALF * .75, .02, .07).add(pinAt[stop]).sub(headGoal);
        gy = atan2(c.x, c.z) + turn;
        gp = atan2(-c.y, hypot(c.x, c.z));
        eye = .34; beamGoal = 1.5;
      } else { headGoal.set(.2, 1.44, .2); gy = -.1; gp = .05; tip = .16; eye = .7; beamGoal = .3; }
    } else if (mood === 'speaking') {
      headGoal.set(.0, 1.61 + .022 * voice, .08);
      gy = .05 * sin(t * 1.3); gp = .17 - .16 * voice; tip = .07 * sin(t * 1.9); eye = .55 + .3 * voice;
    } else if (mood === 'needs-you') {
      headGoal.set(.31, 1.4 + .006 * breath, -.17);
      gy = -.86; gp = .1; tip = -.1; eye = .75; dialGoal = 1; beamGoal = .12;
    } else if (mood === 'approved') {
      headGoal.set(.1, 1.5 - .11 * nod, .2 + .035 * nod);
      dialGoal = .75; gy = -.12; gp = .1 + .78 * nod; eye = .85 - .4 * nod;
    }
    if (glance) { gy = mix(gy, REST_YAW + .1, glance); gp = mix(gp, .95, glance); eye = mix(eye, .45, glance); headGoal.z += .03 * glance; }
    const watching = mood === 'thinking' && stop < 3 ? 0 : mood === 'needs-you' ? .3 : 1 - glance;
    gy += frame.look.yaw * watching;
    gp += frame.look.pitch * watching;
    if (extend < 1 || walking > .01) {
      const up = 1 - extend, tall = moving ? .15 : leaving ? .025 : .08;
      a.set(0, yoke.position.y + .335 + tall, hipZ + .12 + tall * .35);
      headGoal.lerp(a, up);
      gy = mix(gy, turn + (moving ? .3 * frame.look.yaw : 0), up);
      gp = mix(gp, leaving ? .28 : .1, up);
      tip *= extend;
      beamGoal = mix(beamGoal, .08, up);
    }
    head.position.copy(perch.to(headGoal, dt));
    const blink = frame.reduced || snap ? 0 : exp(-(((t % 4.7 - 4.2) / .07) ** 2));
    head.rotation.set(gazePitch.to(gp, dt), gazeYaw.to(gy, dt) - turn, roll.to(tip, dt), 'YXZ');
    lensUniforms.iris.value = max(.08, iris.to(eye, dt) * (1 - .9 * blink));

    a.set(0, .275, .025).applyQuaternion(yoke.quaternion).add(yoke.position);
    c.set(0, .045, -.118).multiply(head.scale).applyQuaternion(head.quaternion).add(head.position);
    const arc = a.distanceTo(c);
    b.set(0, 1, .16).applyQuaternion(yoke.quaternion).normalize().multiplyScalar(arc * .6).add(a);
    f.set(0, .5, -1).applyQuaternion(head.quaternion).normalize().multiplyScalar(arc * .4).add(c);
    neck.bend(a, b, f, c);

    // ---- dial and light
    const ask = dialOut.to(dialGoal, dt);
    // On a small hinge, so its face can come round to you.
    dialArm.position.x = .068 + .062 * ask;
    dialArm.rotation.y = -.62 * ask;
    dialArm.scale.setScalar(1 + .42 * ask);
    spindle.scale.x = .004 + .05 * ask;
    // It tries a detent, then waits.
    const beckon = frame.reduced ? .25 : .32 * ease(sin(t * 2.1), .1, .75);
    dialSpin.rotation.x = dialTurn.to(mood === 'needs-you' ? beckon : mood === 'approved' ? 1.57 : 0, dt);
    const flash = mood === 'approved' ? max(.22, ease(age, .1, .4) * (1 - ease(age, .8, 1.6))) : 0;
    const pulse = .72 + .28 * sin(t * 2.6);
    hue.copy(waiting).lerp(mint, mood === 'approved' ? ease(age, .05, .3) : 0);
    amber.emissive.set(0xe27d10).lerp(mint, mood === 'approved' ? ease(age, .05, .3) : 0);
    amber.color.set(0xa85a0c).lerp(mint, mood === 'approved' ? .75 * ease(age, .05, .3) : 0);
    amber.emissiveIntensity = .28 + .3 * frame.night + (mood === 'approved' ? 0 : .9) * ask * pulse + .85 * flash;
    ticks.color.copy(hue);
    ticks.opacity = clamp(ask * (.65 + .35 * pulse) + flash);
    tickRing.visible = ticks.opacity > .01;
    dialGlow.material.color.copy(hue);
    dialGlow.material.opacity = (.42 * ask * pulse + .62 * flash) * (.6 + .4 * frame.night) + .05 * frame.night;
    dialGlow.scale.setScalar(.3 + .14 * flash);

    const shine = lamp.to(beamGoal, dt) * ease(presence, .4, .8);
    beamLevel.value = shine * mix(.055, .17, frame.night);
    task.color.set(TONE.lightHot).multiplyScalar(.55 + .5 * min(1, shine + .3));
    lensUniforms.warmth.value = .7 + .5 * voice + .35 * frame.night;
    head.updateWorldMatrix(true, true);
    shared.lampAt.value.set(0, .03, .07).applyMatrix4(head.matrixWorld);
    shared.lampTo.value.set(0, -.03, 1).transformDirection(head.matrixWorld);
    shared.lamp.value = shine * mix(.42, .62, frame.night);
    shared.dialAt.value.set(.04, 0, 0).applyMatrix4(dialArm.matrixWorld);
    shared.dialHue.value.copy(hue).multiplyScalar(.1 * frame.night + .6 * ask * pulse + .7 * flash);

    for (let i = 0; i < 3; i++) {
      let level = .5 + .1 * sin(t * 1.35 - i * .7);
      if (mood === 'thinking') level = stop === i ? 1.7 : i < stop ? .8 : .22;
      else if (mood === 'speaking') level = .3 + 1.1 * clamp(voice * 2.2 - i * .4);
      else if (mood === 'needs-you') level = .3;
      else if (mood === 'approved') level = .6 + .9 * exp(-(((age - .25 - i * .17) / .22) ** 2));
      const lightUp = lit[i].to(level * ease(presence, .4, .9) * mix(.35, 1, settled), dt);
      hue.copy(champagne);
      if (mood === 'approved') hue.lerp(mint, ease(age, .1 + i * .17, .3 + i * .17));
      hue.multiplyScalar(lightUp * mix(.95, 1.15, frame.night));
      strip.setColorAt(i, hue); halos.setColorAt(i, hue);
    }
    strip.instanceColor!.needsUpdate = halos.instanceColor!.needsUpdate = true;
    strip.visible = halos.visible = presence > .4;
  }

  return { root, update };
}
