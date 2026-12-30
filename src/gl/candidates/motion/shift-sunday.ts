import {
  AdditiveBlending, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry,
  DoubleSide, DynamicDrawUsage, ExtrudeGeometry, Float32BufferAttribute, Group,
  InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  OctahedronGeometry, Quaternion, RepeatWrapping, ShaderMaterial, Shape, SphereGeometry, SRGBColorSpace, TetrahedronGeometry,
  TorusGeometry, TubeGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, glow, TONE, type Candidate } from '../kit';
import { bell, limit, pi } from './form';
import { Engraving, Hair, Inlay, Shade, Skin, type Point } from './etch';
import { sculpt } from './sculpt';

/**
 * Sunday. A host in an ivory linen suit, at home in a rigid active wheelchair. An acoustic fan of
 * peach felt turns on a brass hinge behind his right elbow (-X). His left hand (+X) makes the offer.
 *
 * The seat, wheels, limbs and fan are laid out in chair space: metres, floor at 0, facing +Z.
 * He enters and leaves through a curved gate of light on the edge of his own circle.
 */

const { sin, cos, abs, max, min, sqrt } = Math;
const mix = MathUtils.lerp;
/** A smooth step that also runs downhill, when `a` is above `b`. */
const ease = (x: number, a = 0, b = 1) => { const t = limit((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

const GATE = 0.598;
const WHEEL = 0.305, AXLE_Z = -0.1, TRACK = 0.262, CAMBER = 0.045;
const RIM = 0.262, RIM_OUT = 0.036;
const HIP = v3(0, 0.55, -0.13);
const HINGE = v3(-0.214, 0.742, -0.296);
const VANES = 6;

// ---------------------------------------------------------------- surfaces

/** A lofted surface written ring by ring, so the same cloth can be static or follow a joint. */
class Loft {
  readonly geometry = new BufferGeometry();
  private readonly at: Float32BufferAttribute;
  private readonly p = v3();
  constructor(readonly sides: number, readonly rows: number, dynamic = false, spanU = 1, spanV = 1) {
    const n = (sides + 1) * (rows + 1);
    this.at = new Float32BufferAttribute(new Float32Array(n * 3), 3);
    if (dynamic) this.at.setUsage(DynamicDrawUsage);
    const uv: number[] = [], index: number[] = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= sides; i++) {
      uv.push((i / sides) * spanU, (j / rows) * spanV);
      if (i === sides || j === rows) continue;
      const a = j * (sides + 1) + i, b = a + sides + 1;
      index.push(a, a + 1, b + 1, a, b + 1, b);
    }
    this.geometry.setAttribute('position', this.at);
    this.geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    this.geometry.setIndex(index);
  }
  private checked = false;
  /** A path can run either way through its rings. Wind the faces outward once, so shadows sit cleanly. */
  private outward() {
    this.checked = true;
    const j = (this.rows >> 1) * (this.sides + 1), n = this.geometry.getAttribute('normal'), half = this.sides >> 1;
    let sum = 0;
    for (let i = 0; i < half; i++) {
      const a = j + i, b = a + half;
      for (const k of ['getX', 'getY', 'getZ'] as const) sum += (this.at[k](a) - this.at[k](b)) * (n[k](a) - n[k](b));
    }
    if (sum > 0) return;
    const index = this.geometry.index!;
    for (let i = 0; i < index.count; i += 3) { const a = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, a); }
    this.geometry.computeVertexNormals();
  }
  /** Angle 0 lies along `front`, a quarter turn lies along `side`. */
  ring(j: number, c: Vector3, side: Vector3, front: Vector3, w: number, d: number, shape?: (p: Vector3, a: number) => void) {
    for (let i = 0; i <= this.sides; i++) {
      const a = (i / this.sides) * 2 * pi;
      this.p.copy(c).addScaledVector(side, sin(a) * w).addScaledVector(front, cos(a) * d);
      shape?.(this.p, a);
      this.at.setXYZ(j * (this.sides + 1) + i, this.p.x, this.p.y, this.p.z);
    }
  }
  settle(loop = true) {
    this.at.needsUpdate = true;
    this.geometry.computeVertexNormals();
    if (!this.checked) this.outward();
    if (loop) {
      const n = this.geometry.getAttribute('normal');
      for (let j = 0; j <= this.rows; j++) {
        const a = j * (this.sides + 1), b = a + this.sides;
        const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
        const l = 1 / (Math.hypot(x, y, z) || 1);
        n.setXYZ(a, x * l, y * l, z * l);
        n.setXYZ(b, x * l, y * l, z * l);
      }
    }
    return this.geometry;
  }
}

/** An open sheet, for lapels, collars and panels. */
function sheet(cols: number, rows: number, draw: (u: number, v: number) => Vector3, spanU = 1, spanV = 1, flip = false) {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const p = draw(i / cols, j / rows);
    pos.push(p.x, p.y, p.z);
    uv.push((i / cols) * spanU, (j / rows) * spanV);
    if (i === cols || j === rows) continue;
    const a = j * (cols + 1) + i, b = a + cols + 1;
    if (flip) index.push(a, b + 1, a + 1, a, b, b + 1);
    else index.push(a, a + 1, b + 1, a, b + 1, b);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Paint a flat or varying colour into the vertices. */
function paint(g: BufferGeometry, tone: number | ((x: number, y: number, z: number, i: number, c: Color) => void)) {
  const p = g.getAttribute('position'), out = new Float32Array(p.count * 3), c = new Color();
  for (let i = 0; i < p.count; i++) {
    if (typeof tone === 'number') c.setHex(tone);
    else tone(p.getX(i), p.getY(i), p.getZ(i), i, c);
    c.toArray(out, i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(out, 3));
  return g;
}

function fuse(parts: BufferGeometry[]) {
  for (const g of parts) {
    if (g.index) continue;
    g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
  }
  return mergeGeometries(parts);
}

const tube = (r: number, points: number[][], steps = points.length * 7, sides = 10) =>
  new TubeGeometry(new CatmullRomCurve3(points.map(p => v3(...p)), false, 'centripetal'), steps, r, sides);
/** A turned part along X. */
const turned = (profile: number[][], segments = 28) =>
  new LatheGeometry(profile.map(([r, x]) => new Vector2(r, x)), segments).rotateZ(-pi / 2);
const rod = (r: number, a: Vector3, b: Vector3, sides = 6) => {
  const d = b.clone().sub(a), l = d.length();
  return new CylinderGeometry(r, r, l, sides, 1).applyQuaternion(new Quaternion().setFromUnitVectors(v3(0, 1), d.normalize()))
    .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
};
function slab(points: number[][], depth: number, bevel: number, curve = 10) {
  const outline = new CatmullRomCurve3(points.map(([x, y]) => v3(x, y)), true, 'centripetal').getPoints(points.length * curve);
  return new ExtrudeGeometry(new Shape(outline.map(p => new Vector2(p.x, p.y))), {
    depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, steps: 1,
  });
}

/** Catmull sections in height, shared by the shirt, the jacket and everything pinned to it. */
type Rows = readonly (readonly number[])[];
function section(rows: Rows, y: number, n: number) {
  let k = 0;
  while (k < rows.length - 2 && y > rows[k + 1][0]) k++;
  const a = rows[max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[min(rows.length - 1, k + 2)];
  const h = c[0] - b[0], t = limit((y - b[0]) / h);
  const m0 = ((c[n] - a[n]) * h) / (c[0] - a[0]), m1 = ((d[n] - b[n]) * h) / (d[0] - b[0]);
  return b[n] + t * (m0 + t * (3 * (c[n] - b[n]) - 2 * m0 - m1 + t * (2 * (b[n] - c[n]) + m0 + m1)));
}

// ---------------------------------------------------------------- finishes

function tile(size: number, draw: (x: number, y: number) => number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255 * limit(draw(x, y));
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
const grain = (x: number, y: number) => {
  const s = sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function finishes() {
  const shared = {
    toRig: { value: new Matrix4() }, dusk: { value: 0 }, gate: { value: 0 },
  };
  /** Every surface shares the gate and a soft edge light at night. */
  function dress<T extends MeshStandardMaterial>(m: T, rim = 1) {
    m.customProgramCacheKey = () => 'sunday' + rim;
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = 'uniform mat4 toRig;\nvarying vec3 vRig;\n' + s.vertexShader.replace('#include <project_vertex>',
        `#include <project_vertex>
         vec4 rigPoint = vec4(transformed, 1.);
         #ifdef USE_INSTANCING
           rigPoint = instanceMatrix * rigPoint;
         #endif
         vRig = (toRig * modelMatrix * rigPoint).xyz;`);
      s.fragmentShader = 'uniform float dusk, gate;\nvarying vec3 vRig;\n' + s.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
         float reach = length(vRig.xz);
         if (vRig.z < 0. && reach > ${GATE}) discard;`)
        .replace('#include <opaque_fragment>', `
         float turn = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 2.6);
         vec3 lamp = mix(vec3(.30,.36,.62), vec3(1.,.66,.32), smoothstep(-.7,.5,-normal.x + normal.y*.4));
         outgoingLight += dusk * ${rim.toFixed(2)} * (lamp * .42 * turn + diffuseColor.rgb * (.13 + .10*max(0.,normal.y)));
         outgoingLight += vec3(1.,.74,.40) * gate * step(vRig.z, 0.) * (exp((reach-${GATE})*95.)*2.4 + exp((reach-${GATE})*17.)*.22);
         #include <opaque_fragment>`);
    };
    return m;
  }
  const weave = tile(128, (x, y) => {
    const warp = .5 + .5 * sin((x / 128) * 2 * pi * 32), weft = .5 + .5 * sin((y / 128) * 2 * pi * 32);
    const slub = grain(Math.floor(x / 4), 3) * .07 + grain(5, Math.floor(y / 4)) * .09;
    return .9 + .045 * (((x >> 2) + (y >> 2)) % 2 ? warp : weft) + slub * .35 - .03 * grain(x, y);
  });
  const twill = tile(64, (x, y) => ((x + y) % 16 < 8 ? .62 : .98) - .1 * grain(x, y));
  const felt = tile(128, (x, y) => {
    // Two staggered perforations to a tile.
    const hole = min(Math.hypot(x - 32, y - 32), Math.hypot(x - 96, y - 96));
    return mix(.34, .93 + .07 * grain(x, y), ease(hole, 10, 15));
  });
  const mat = (o: ConstructorParameters<typeof MeshStandardMaterial>[0], rim?: number) => dress(new MeshStandardMaterial(o), rim);
  return {
    shared, dress,
    linen: mat({ color: 0xdccdb3, roughness: .86, map: weave, bumpMap: weave, bumpScale: .5, side: DoubleSide }),
    silk: mat({ color: 0x6b1560, roughness: .4, side: DoubleSide }),
    skin: mat({ color: 0xffffff, roughness: .53, vertexColors: true }, 2.1),
    detail: mat({ color: 0xffffff, roughness: .5, vertexColors: true, side: DoubleSide }, 2.1),
    hair: mat({ color: 0xffffff, roughness: .82 }),
    leather: mat({ color: 0xffffff, roughness: .3, vertexColors: true }),
    carbon: mat({ color: 0x292b2f, roughness: .36, metalness: .35, map: twill }),
    rubber: mat({ color: 0x17171a, roughness: .78 }),
    steel: mat({ color: 0x57585d, roughness: .3, metalness: .85 }),
    brass: mat({ color: 0xcb9b4e, roughness: .25, metalness: .92, emissive: 0x4a2c0c, emissiveIntensity: .4 }, 1.3),
    seat: mat({ color: 0xa28e78, roughness: .95, map: weave, side: DoubleSide }),
    felt: mat({ color: 0xf0947a, roughness: .96, map: felt, bumpMap: felt, bumpScale: 1.3, emissive: 0x6d2415, emissiveIntensity: .16 }, 1.5),
  };
}
type Finishes = ReturnType<typeof finishes>;

// ---------------------------------------------------------------- chair

function chair(parent: Group, m: Finishes) {
  const carbon: BufferGeometry[] = [], brass: BufferGeometry[] = [], seat: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // One continuous side tube: seat rail, knee bend, then down to the footplate.
    carbon.push(tube(.0135, [[s*.193,.452,-.245],[s*.195,.452,-.1],[s*.195,.455,.08],[s*.192,.44,.168],[s*.182,.385,.222],
      [s*.166,.27,.262],[s*.15,.16,.302],[s*.141,.104,.335],[s*.137,.088,.375],[s*.136,.086,.47]], 60, 12));
    carbon.push(tube(.0118, [[s*.193,.446,-.238],[s*.194,.58,-.252],[s*.194,.7,-.267],[s*.19,.815,-.285]], 20, 12));
    carbon.push(tube(.0105, [[s*.16,.305,AXLE_Z],[s*.178,.37,-.085],[s*.193,.446,-.05]], 12));
    carbon.push(tube(.01, [[s*.166,.27,.262],[s*.196,.238,.262],[s*.228,.222,.25]], 14));
    // The clothing guard follows the top of the tyre.
    const guard: number[][] = [];
    for (let i = 0; i <= 8; i++) { const a = -.86 + i * .2; guard.push([sin(a) * .312, cos(a) * .312 + .003]); }
    guard.push([.205, .158], [.08, .15], [-.1, .15], [-.19, .16]);
    carbon.push(slab(guard, .003, .0015, 4).rotateY(-pi / 2).translate(s * .221, WHEEL, AXLE_Z));
    // Clamps, collars and the caster housings.
    brass.push(rod(.0165, v3(s*.1685,.283,.257), v3(s*.1655,.267,.263), 20));
    brass.push(rod(.0165, v3(s*.1475,.146,.309), v3(s*.1455,.134,.314), 20));
    brass.push(rod(.0148, v3(s*.1905,.80,-.2825), v3(s*.1895,.82,-.286), 20));
    brass.push(rod(.0165, v3(s*.193,.448,.03), v3(s*.194,.449,.046), 20));
    brass.push(new LatheGeometry([[0,.045],[.008,.045],[.0125,.041],[.0125,.006],[.0165,.004],[.0165,-.004],[.012,-.006],[0,-.006]]
      .map(([r, y]) => new Vector2(r, y)), 24).translate(s * .235, .194, .25));
    brass.push(turned([[0,-.012],[.021,-.012],[.021,.004],[.016,.008],[.0125,.03],[0,.03]]).scale(-s,1,1).translate(s * .222, WHEEL, AXLE_Z));
  }
  carbon.push(rod(.018, v3(-.225, WHEEL, AXLE_Z), v3(.225, WHEEL, AXLE_Z), 20));
  carbon.push(rod(.0105, v3(-.194,.45,.1), v3(.194,.45,.1), 12), rod(.0105, v3(-.193,.52,-.247), v3(.193,.52,-.247), 12));
  // Footplate, slightly dished between two tubes.
  carbon.push(slab([[-.142,.33],[-.147,.42],[-.14,.505],[-.11,.522],[0,.526],[.11,.522],[.14,.505],[.147,.42],[.142,.33],[0,.335]], .005, .0025)
    .rotateX(pi / 2).translate(0, .097, 0));
  // Contoured cushion: a shallow well under the hips, a rounded waterfall edge at the knee.
  const pad = new Loft(40, 18, false, 7, 6);
  for (let j = 0; j <= 18; j++) {
    const t = j / 18, end = max(.02, sqrt(1 - Math.pow(abs(2 * t - 1), 9)));
    const z = mix(-.243, .172, t);
    pad.ring(j, v3(0, .48 + .004 * t, z), v3(1), v3(0, 1), .186, .026 * end, (p, a) => {
      const c = cos(a), s = sin(a);
      p.x = Math.sign(s) * Math.pow(abs(s), .32) * .187 * (.93 + .07 * end);
      p.y = .48 + Math.sign(c) * Math.pow(abs(c), .5) * .026 * end - (c > 0 ? .007 * bell((abs(p.x) - .085) / .06) : 0);
    });
  }
  seat.push(pad.settle());
  for (const k of [0, 1]) {
    seat.push(sheet(28, 18, (u, v) => {
      const x = (u - .5) * .385, y = mix(.51, .808 - .02 * sin(pi * u), v);
      const quilt = .003 * sqrt(abs(sin(v * pi * 4)));
      return v3(x, y, -.246 - (y - .51) * .125 - .031 * cos((x / .385) * pi) + (k ? -.013 : .003 + quilt) * sin(pi * limit(u)) ** .3);
    }, 5, 4, k === 1));
  }
  seat.push(tube(.0065, Array.from({ length: 13 }, (_, i) => {
    const u = i / 12, x = (u - .5) * .385, y = .808 - .02 * sin(pi * u);
    return [x, y, -.251 - (y - .51) * .125 - .031 * cos((x / .385) * pi)];
  }), 40, 8));
  parent.add(new Mesh(fuse(carbon), m.carbon), new Mesh(fuse(brass), m.brass), new Mesh(fuse(seat), m.seat));

  // Driving wheels. The profile is turned: rounded tread, shoulders, bead and a deep black rim.
  const tyre = turned([[.2805,-.0095],[.288,-.0128],[.297,-.0118],[.3022,-.0072],[.3022,-.0056],[.3042,-.005],[.305,0],[.3042,.005],
    [.3022,.0056],[.3022,.0072],[.297,.0118],[.288,.0128],[.2805,.0095]], 72);
  const felly = turned([[.281,-.0095],[.274,-.0098],[.265,-.0062],[.2625,0],[.265,.0062],[.274,.0098],[.281,.0095]], 72);
  const tyres = fuse([tyre, felly]);
  const spokes: BufferGeometry[] = [], metal: BufferGeometry[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * 2 * pi, lean = (i % 4 < 2 ? 1 : -1) * 1.15, face = i % 2 ? 1 : -1;
    spokes.push(rod(.00115, v3(face * .017, .0225 * cos(a + lean), .0225 * sin(a + lean)), v3(face * .002, .266 * cos(a), .266 * sin(a)), 5));
  }
  spokes.push(rod(.0021, v3(0, .264, .004), v3(0, .232, .004), 8));
  metal.push(new TorusGeometry(RIM, .0092, 12, 80).rotateY(pi / 2).translate(RIM_OUT, 0, 0));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 2 * pi + .26, r = v3(0, cos(a), sin(a));
    metal.push(rod(.0042, r.clone().multiplyScalar(.271).setX(.004), r.clone().multiplyScalar(RIM).setX(RIM_OUT), 10));
    metal.push(rod(.0072, r.clone().multiplyScalar(.2695).setX(.007), r.clone().multiplyScalar(.268).setX(.0135), 12));
  }
  metal.push(turned([[0,-.03],[.012,-.03],[.012,-.0205],[.0265,-.0195],[.0265,-.0155],[.0125,-.013],[.0115,.011],[.0265,.0155],[.0265,.0195],
    [.018,.022],[.018,.034],[.0145,.037],[.0145,.043],[.0115,.0455],[.004,.0455],[.003,.0435],[0,.0435]], 32));
  const spokeSet = fuse(spokes), wheelBrass = fuse(metal);
  const wheels = [-1, 1].map(s => {
    const hub = new Group(), spin = new Group();
    hub.position.set(s * TRACK, WHEEL, AXLE_Z);
    // Mirror by turning, so the pushrim is always outboard.
    hub.rotation.set(0, 0, s * CAMBER);
    const flip = new Group();
    flip.rotation.y = s < 0 ? pi : 0;
    flip.add(new Mesh(tyres, m.rubber), new Mesh(spokeSet, m.steel), new Mesh(wheelBrass, m.brass));
    spin.add(flip);
    hub.add(spin);
    parent.add(hub);
    return spin;
  });

  // Casters trail behind their stems.
  const R = .058, forks: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    forks.push(tube(.0058, [[s*.004,.187,0],[s*.017,.18,-.003],[s*.0225,.158,-.009],[s*.0225,.11,-.019],[s*.0215,R,-.028]], 22, 8));
    forks.push(turned([[0,.019],[.0095,.019],[.0095,.026],[.006,.0285],[0,.0285]], 16).scale(s, 1, 1).translate(0, R, -.028));
  }
  const fork = fuse(forks);
  const smallTyre = turned([[.0405,-.0125],[.05,-.0135],[.0565,-.0095],[.058,0],[.0565,.0095],[.05,.0135],[.0405,.0125]], 36);
  const smallHub: BufferGeometry[] = [turned([[.0415,-.011],[.037,-.011],[.0365,0],[.037,.011],[.0415,.011]], 32),
    turned([[0,-.016],[.0105,-.016],[.0105,.016],[0,.016]], 18)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 2 * pi;
    smallHub.push(rod(.0036, v3(0, .008 * cos(a), .008 * sin(a)), v3(0, .038 * cos(a), .038 * sin(a)), 8));
  }
  const hubGeometry = fuse(smallHub);
  const casters = [-1, 1].map(s => {
    const swivel = new Group(), spin = new Group();
    swivel.position.set(s * .235, 0, .25);
    spin.position.set(0, R, -.028);
    spin.add(new Mesh(smallTyre, m.rubber), new Mesh(hubGeometry, m.brass));
    swivel.add(new Mesh(fork, m.brass), spin);
    parent.add(swivel);
    return { swivel, spin };
  });
  return { wheels, casters, small: R };
}

// ---------------------------------------------------------------- tailoring

const JACKET: Rows = [
  [-.035,.203,.150,.012],[.03,.201,.151,.009],[.09,.188,.147,.002],[.16,.171,.134,-.003],[.245,.176,.132,0],[.35,.186,.139,.007],
  [.43,.192,.125,.001],[.472,.187,.105,-.009],[.502,.158,.086,-.016],[.527,.104,.081,-.022],[.545,.088,.078,-.024],
];
const opening: Rows = [[-.035,1.06],[.03,.94],[.09,.72],[.16,.5],[.21,.4],[.35,.43],[.45,.52],[.507,.7],[.545,.95]];
const jacketAt = (a: number, y: number, out = 0, tight = 1) => {
  const w = section(JACKET, y, 1) * tight, d = section(JACKET, y, 2) * tight, z = section(JACKET, y, 3);
  const s = sin(a), c = cos(a);
  // Drag lines run from the closed waist to the hips. Long vertical folds collect at each side.
  const drape = .0032 * sin(7 * a + 26 * y) * ease(y, .2, 0) + .0022 * bell((y - .15) / .04) * sin(95 * y + 7 * abs(a - pi));
  return v3(s * (w + out + drape), y, z + c * (d + out + drape) + .006 * bell((y - .33) / .08) * max(0, c) ** 2);
};

function suit(torso: Group, lap: Group, m: Finishes) {
  const linen: BufferGeometry[] = [], silk: BufferGeometry[] = [], trim: BufferGeometry[] = [];
  const top = .545, bottom = -.035;
  // The jacket is one open shell with a turned edge.
  linen.push(sheet(62, 40, (u, v) => {
    const y = mix(bottom, top, v), g = section(opening, y, 1);
    const edge = bell(min(u, 1 - u) / .012);
    return jacketAt(mix(g, 2 * pi - g, u), y, -.004 * edge);
  }, 26, 14));
  const facing = (s: number, y: number, metres: number, out: number) => {
    const g = section(opening, y, 1);
    return jacketAt(s * (g + metres / section(JACKET, y, 1)), y, out);
  };
  for (const s of [-1, 1]) {
    // Peak lapel, rolled at the fold and lifting towards its point.
    const lapel = (u: number, v: number) => {
      const y = mix(.185, .472, v);
      const wide = .006 + .075 * ease(v, 0, .82) - .012 * ease(v, .86, 1);
      const roll = sin(pi * min(1, u * 1.15));
      const p = facing(s, min(.5, y + .034 * u * u * ease(v, .55, .95)), (u - .06) * wide, .005 + .010 * roll * ease(v, 0, .3) + .003 * (1 - u));
      return p;
    };
    linen.push(sheet(12, 30, lapel, 3, 9, s < 0));
    // The upper collar meets the lapel at an open notch and runs round the neck.
    linen.push(sheet(8, 26, (u, v) => {
      const a = s * mix(.74, pi, v), y0 = mix(.494, .549, ease(v, 0, .5));
      const fall = .042 * mix(.9, 1, v);
      return jacketAt(a + s * .04 * u, y0 - fall * u * (1 - .15 * v) + .012 * sin(pi * u), .008 + .008 * sin(pi * u) - .005 * u);
    }, 3, 9, s < 0));
    trim.push(paint(tube(.0009, Array.from({ length: 16 }, (_, i) => lapel(.93, .04 + i * .0625).toArray()), 40, 5), 0xc3b293));
    // Topstitching sets off the front edge and the hem.
    trim.push(paint(tube(.0008, Array.from({ length: 22 }, (_, i) => facing(s, mix(bottom + .004, .19, i / 21), .004, .0012).toArray()), 44, 5), 0xc3b293));
    // Flap pocket on each hip.
    linen.push(sheet(10, 5, (u, v) => jacketAt(s * mix(1.12, 1.78, u), .083 - .008 * u - .042 * v, .003 + .004 * v), 4, 2, s > 0));
  }
  // Breast pocket and a pressed square with three points.
  linen.push(sheet(10, 3, (u, v) => jacketAt(mix(.76, 1.08, u), .325 + .008 * u + .013 * v, .0036), 3, .7));
  for (let i = 0; i < 3; i++) {
    trim.push(paint(sheet(6, 6, (u, v) => jacketAt(.79 + i * .05 + (u * .19) * (1 - v * .88) + .07 * v, .334 + (.041 - .006 * i) * v, .003 + .0022 * (3 - i) + .003 * sin(pi * v))), 0xfffcf4));
  }
  const button = (a: number, y: number, r: number, tone: number, tight = 1, out = .004) => {
    const p = jacketAt(a, y, out, tight);
    trim.push(paint(new SphereGeometry(r, 14, 8).scale(1, 1, .42).rotateY(a).translate(p.x, p.y, p.z), tone));
  };
  button(-.56, .166, .0078, 0x9a713c);
  torso.add(new Mesh(fuse(linen), m.linen));

  // Silk shirt. The placket opens from the breastbone to the collar.
  const slit = (y: number) => .56 * ease(y, .335, .53) ** 1.25;
  silk.push(sheet(50, 32, (u, v) => {
    const y = mix(.05, .532, v), g = slit(y), a = mix(g, 2 * pi - g, u);
    const pull = .0026 * sin(58 * y + 5 * abs(sin(a))) * max(0, cos(a)) * bell((y - .15) / .09);
    return jacketAt(a, y, pull + .004 * bell(min(u, 1 - u) / .03), .925);
  }, 1, 1));
  for (const s of [-1, 1]) {
    // The leaf rises round the neck, rolls over and falls to a long soft point.
    silk.push(sheet(10, 24, (u, v) => {
      const front = (1 - v) ** 2.2, a = s * (mix(.42, pi, v) + front * (.13 * ease(u, .26, 0) + .26 * max(0, u - .4)));
      const stand = .574 - .034 * front, fall = .036 + .05 * front;
      const turn = u * 1.3, up = turn < .3 ? turn / .3 : 1 - (turn - .3) * .98;
      const y = turn < .3 ? stand - .028 + .028 * up : stand - fall * (turn - .3);
      const r = .0665 + (turn < .3 ? .001 : .002 + .008 * sin(min(1, turn - .3) * pi * .56)) + .017 * front * u;
      return v3(sin(a) * r * 1.06, y, -.022 + cos(a) * r * (1.05 + .38 * front) + .004 * front);
    }, 1, 1, s < 0));
  }
  for (const y of [.12, .19, .26, .325]) button(.02, y, .0048, 0xd9a5c6, .925, .004);
  torso.add(new Mesh(fuse(silk), m.silk), new Mesh(fuse(trim), m.detail));

  // Trousers. The seat of the trousers, then one uninterrupted length of cloth over each knee.
  const cloth: BufferGeometry[] = [];
  const seat = new Loft(40, 14, false, 12, 3);
  for (let j = 0; j <= 14; j++) {
    const t = j / 14, y = mix(.497, .648, t), r = sqrt(max(0, 1 - (2 * t - 1) ** 8)) * .06 + .94 * min(1, t * 9 + .72);
    seat.ring(j, v3(0, y, -.117 - .012 * t), v3(1), v3(0, 0, 1), mix(.181, .158, t * t) * r, mix(.145, .135, t) * r);
  }
  cloth.push(seat.settle());
  const X = v3(1), C = v3(), T = v3(), F = v3();
  for (const s of [-1, 1]) {
    const hip = v3(s*.086,.573,-.15), knee = v3(s*.101,.603,.302), hem = v3(s*.083,.182,.347);
    const u1 = knee.clone().sub(hip), l1 = u1.length(); u1.normalize();
    const u2 = hem.clone().sub(knee), l2 = u2.length(); u2.normalize();
    const n = 62, leg = new Loft(30, n + 2, false, 9, 18), b = .086;
    for (let j = 0; j <= n + 2; j++) {
      const d = min(1, j / n) * (l1 + l2);
      bend(C, T, hip, knee, u1, u2, d, l1, b);
      F.crossVectors(T, X).normalize();
      const thigh = d / l1, shin = (d - l1) / l2;
      let w = shin < 0 ? mix(.089, .069, ease(thigh, .1, 1)) : mix(.069, .074, ease(shin, .15, 1));
      let h = shin < 0 ? mix(.081, .067, ease(thigh, .1, 1)) : mix(.067, .078, ease(shin, .1, 1));
      if (j > n) { w -= .004 * (j - n); h -= .004 * (j - n); if (j === n + 2) C.y += .035; }
      leg.ring(j, C, X, F, w, h, (p, a) => {
        const c = cos(a), q = sin(a);
        const k = d - l1;
        // Stacked folds behind the knee, tension fanning off the kneecap, a pressed crease below it.
        const fold = .0055 * max(0, -c) * bell((k - .01) / .06) * sin(k * 150)
          + .0034 * sin(k * 74 + 4 * q * s) * bell((k + .13) / .09) * (.4 + .6 * abs(q))
          + .0045 * max(0, shin) * sin(3 * a + 5 * shin + s) * ease(shin, .05, .5)
          + .0032 * bell(a > pi ? (a - 2 * pi) / .13 : a / .13) * ease(shin, .06, .3)
          + .004 * bell((k - .045) / .05) * bell((abs(q) - .7) / .3) * sin(k * 90);
        p.addScaledVector(F, c * fold).addScaledVector(X, q * fold);
        // The cushion supports the underside of the thigh.
        if (shin < 0) p.y = max(p.y, .4985 + .012 * ease(thigh, .7, 1));
      });
    }
    cloth.push(leg.settle());
  }
  lap.add(new Mesh(fuse(cloth), m.linen));

  // Loafers: lasted uppers, a raised apron, a saddle strap, welt, sole and heel.
  const last: Rows = [[-.078,.012,.03],[-.07,.0275,.055],[-.045,.034,.064],[0,.0345,.064],[.045,.038,.069],[.085,.0455,.060],[.125,.0475,.047],
    [.16,.041,.038],[.184,.026,.029],[.195,.006,.014]];
  const shoes: BufferGeometry[] = [], ankles: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const parts: BufferGeometry[] = [];
    const upper = (from: number, to: number, rows: number, out: number, arc: number) => sheet(26, rows, (u, v) => {
      const z = mix(from, to, v), a = (u - .5) * arc;
      const w = section(last, z, 1) + out, h = section(last, z, 2) + out;
      const c = cos(a), q = sin(a);
      const swing = s * .009 * ease(z, .03, .19);
      const apron = .0028 * bell((abs(q) - .66) / .1) * ease(z, .02, .07) * ease(z, .175, .14);
      return v3(-swing + Math.sign(q) * abs(q) ** .78 * w, .011 + max(0, c) ** .72 * h + apron, z);
    }, 1, 1, true);
    parts.push(paint(upper(-.078, .195, 44, 0, pi), 0x3d0e15));
    parts.push(paint(upper(.043, .071, 5, .0027, pi * .94), 0x320b12));
    parts.push(paint(upper(.052, .061, 3, .0042, pi * .28), 0x240a0e));
    const outline = (grow: number, from: number, to: number) => {
      const pts: number[][] = [];
      for (let i = 0; i <= 12; i++) { const z = mix(from, to, i / 12); pts.push([section(last, z, 1) + grow - s * .009 * ease(z, .03, .19), z]); }
      for (let i = 12; i >= 0; i--) { const z = mix(from, to, i / 12); pts.push([-section(last, z, 1) - grow - s * .009 * ease(z, .03, .19), z]); }
      return pts;
    };
    parts.push(paint(slab(outline(.0022, -.079, .196), .005, .001, 2).rotateX(pi / 2).translate(0, .0125, 0), 0x1d1010));
    parts.push(paint(slab(outline(.001, -.078, -.018), .0065, .001, 2).rotateX(pi / 2).translate(0, .0075, 0), 0x140c0b));
    for (const g of parts) {
      g.rotateY(s * .07).translate(s * .076, .1005, .345);
      shoes.push(g);
    }
    const ankle = new Loft(18, 8);
    for (let j = 0; j <= 8; j++) {
      const t = j / 8;
      ankle.ring(j, v3(s * .078, mix(.262, .147, t), mix(.341, .347, t)), X, v3(0, 0, 1), mix(.043, .031, t), mix(.047, .043, t), (p, a) => {
        p.x += .004 * sin(a) * bell((p.y - .176) / .014);
      });
    }
    ankles.push(paint(ankle.settle(), SKIN));
  }
  lap.add(new Mesh(fuse(shoes), m.leather), new Mesh(fuse(ankles), m.skin));

  // Neck, collarbones and the open throat.
  const throat = new Loft(48, 26);
  const N: Rows = [[.33,.15,.112,.004],[.42,.17,.104,0],[.47,.142,.083,-.01],[.507,.09,.067,-.017],[.535,.0625,.0605,-.019],[.57,.0565,.0575,-.012],
    [.61,.054,.055,-.005],[.65,.049,.05,0],[.675,.04,.042,.002]];
  for (let j = 0; j <= 26; j++) {
    const y = mix(.33, .675, j / 26);
    throat.ring(j, v3(0, y, section(N, y, 3)), X, v3(0, 0, 1), section(N, y, 1), section(N, y, 2), (p, a) => {
      const w = abs(Math.atan2(sin(a), cos(a)));
      const cord = bell((w - .22 - 3.2 * max(0, y - .5)) / .2) * ease(y, .47, .54) * ease(y, .66, .6);
      const bone = bell((y - .482 - .02 * w) / .009) * ease(w, .08, .3) * ease(w, 1.3, .8);
      p.z += .0038 * cord + .0038 * bone - .004 * bell(w / .13) * bell((y - .488) / .013) - .003 * bell(w / .12) * bell((y - .39) / .06)
        + .0045 * bell(w / .2) * bell((y - .592) / .014);
      p.x += sin(a) * .003 * cord;
    });
  }
  torso.add(new Mesh(paint(throat.settle(), SKIN), m.skin));
}

/** A point and tangent along two bones, turning through a soft joint. */
const B0 = v3(), B2 = v3();
function bend(c: Vector3, t: Vector3, from: Vector3, joint: Vector3, u1: Vector3, u2: Vector3, d: number, l1: number, b: number) {
  const k = d - l1;
  if (k <= -b) { c.copy(from).addScaledVector(u1, d); t.copy(u1); return; }
  if (k >= b) { c.copy(joint).addScaledVector(u2, k); t.copy(u2); return; }
  const q = (k + b) / (2 * b);
  B0.copy(joint).addScaledVector(u1, -b);
  B2.copy(joint).addScaledVector(u2, b);
  c.copy(B0).multiplyScalar((1 - q) ** 2).addScaledVector(joint, 2 * q * (1 - q)).addScaledVector(B2, q * q);
  t.copy(u1).lerp(u2, q).normalize();
}

// ---------------------------------------------------------------- hands

const SKIN = 0x5f3c2c, SKIN_WARM = 0x704032, PALM = 0xb57a5c, NAIL = 0xb98672, LIP = 0x693832;

/** One hand, palm toward +Z and fingers along +Y, drawn at a given curl. The three drawings share a
 * topology, so the grip and the open palm are morphs of the resting hand. */
function handShape(side: number, curl: number, splay: number, thumb: number) {
  const parts: BufferGeometry[] = [];
  const X = v3(1), Y = v3(0, 1), Z = v3(0, 0, 1);
  const palmRows: Rows = [[-.03,.0265,.0205,0],[-.008,.0275,.0195,0],[.012,.032,.0185,.001],[.04,.0395,.0175,.001],[.068,.0425,.0155,0],
    [.088,.0415,.0128,-.001],[.1,.036,.0085,-.001],[.1045,.024,.003,-.001]];
  const palm = new Loft(28, 20);
  const cup = .012 * curl;
  for (let j = 0; j <= 20; j++) {
    const y = mix(-.03, .1045, j / 20);
    palm.ring(j, v3(0, y, section(palmRows, y, 3)), X, Z, section(palmRows, y, 1), section(palmRows, y, 2), (p, a) => {
      const c = cos(a), x = p.x * side;
      p.z += (c > 0 ? .0085 * bell((x - .024) / .015) * bell((y - .032) / .024) + .005 * bell((x + .026) / .013) * bell((y - .036) / .03)
        - .0035 * bell(x / .012) * bell((y - .05) / .022) : -.0022 * cos(x * 330) ** 2 * bell((y - .088) / .013));
      p.z += cup * (p.x / .04) ** 2 * ease(y, .02, .09);
    });
  }
  parts.push(paint(palm.settle(), (x, y, z, i, c) => {
    void x; void y; void z;
    c.setHex(SKIN).lerp(new Color(PALM), ease(cos(((i % 29) / 28) * 2 * pi), -.05, .5));
  }));
  const digit = (base: Vector3, lengths: number[], radius: number, bends: number[], lean: number, across: Vector3, rows: number) => {
    const points = [base.clone()], dirs: Vector3[] = [];
    let angle = 0;
    // Curl turns the finger about its own hinge, from +Y towards the palm.
    const straight = Y.clone().applyAxisAngle(Z, -lean), palmward = v3().crossVectors(across, straight).normalize();
    lengths.forEach((l, i) => {
      angle += bends[i];
      const dir = straight.clone().multiplyScalar(cos(angle)).addScaledVector(palmward, sin(angle));
      dirs.push(dir);
      points.push(points[i].clone().addScaledVector(dir, l));
    });
    const path = new CatmullRomCurve3([points[0].clone().addScaledVector(straight, -.017).addScaledVector(palmward, .001), points[0],
      points[0].clone().lerp(points[1], .55), points[1], points[1].clone().lerp(points[2], .5), points[2], points[2].clone().lerp(points[3], .55), points[3]], false, 'centripetal');
    const loft = new Loft(12, rows), c = v3(), t = v3(), f = v3(), s = v3();
    for (let j = 0; j <= rows; j++) {
      const v = j / rows, q = v < .82 ? v : .82 + .18 * sin(((v - .82) / .18) * pi / 2);
      path.getPointAt(q, c);
      path.getTangentAt(q, t);
      f.crossVectors(across, t).normalize();
      s.crossVectors(t, f).normalize();
      const joint = bell((q - .44) / .05) + .8 * bell((q - .71) / .04);
      const r = radius * (1.08 - .26 * q + .055 * joint + .16 * ease(q, .34, .1)) * sqrt(max(.0004, 1 - limit((q - .9) / .1) ** 2.2));
      loft.ring(j, c, s, f, r, r * (.93 + .1 * bell((q - .87) / .08)));
    }
    parts.push(paint(loft.settle(), (_x, _y, _z, i, col) => {
      const ring = Math.floor(i / 13), a = ((i % 13) / 12) * 2 * pi, v = ring / rows, front = cos(a);
      col.setHex(SKIN).lerp(new Color(PALM), ease(front, -.1, .5));
      if (front < -.8 && v > .84 && v < .97) col.lerp(new Color(NAIL), .55);
      if (front < -.3) col.multiplyScalar(1 - .2 * (bell((v - .46) / .035) + .7 * bell((v - .71) / .03)));
    }));
  };
  // Index next to the thumb.
  const lengths = [[.043,.026,.021],[.047,.03,.022],[.044,.028,.022],[.034,.021,.019]];
  for (let i = 0; i < 4; i++) {
    const x = side * (.0305 - i * .0198), k = curl * (1 + .07 * i);
    digit(v3(x, [.089,.094,.091,.081][i], cup * (x / .04) ** 2 - .001), lengths[i], [.0092,.0095,.009,.0079][i],
      [.12 + .92 * k, .1 + 1.2 * k, .06 + .72 * k], side * (.10 - .075 * i) * splay, X, 24);
  }
  const across = v3(.52, -side * .28, -side * .8).normalize();
  digit(v3(side * .023, .018, .008), [.041,.033,.027], .0122, [.05 + thumb * .2, .1 + thumb * .35, .06 + thumb * .4],
    side * (.86 - .32 * thumb), side > 0 ? across : across.clone().set(.52, .28, .8).normalize(), 24);
  return fuse(parts);
}

function hand(body: number, m: Finishes) {
  // With the palm facing you, the thumb of his left hand is on the -X edge.
  const side = -body;
  const rest = handShape(side, .3, .55, .5), open = handShape(side, .05, .9, -.1), grip = handShape(side, 1.03, .12, 1.15);
  rest.morphAttributes.position = [open.getAttribute('position'), grip.getAttribute('position')] as Float32BufferAttribute[];
  rest.morphAttributes.normal = [open.getAttribute('normal'), grip.getAttribute('normal')] as Float32BufferAttribute[];
  const mesh = new Mesh(rest, m.skin);
  mesh.updateMorphTargets();
  return mesh;
}

/** Jacket sleeve, shirt cuff and hand over a two-bone arm. Shoulder and wrist arrive in chair space. */
function limb(parent: Group, side: number, m: Finishes) {
  const upper = .29, fore = .262;
  const rows = 40, sleeve = new Loft(22, rows, true, 6, 12);
  const cloth = new Mesh(sleeve.geometry, m.linen);
  cloth.frustumCulled = false;
  const cuff = new Mesh(new LatheGeometry([[.030,-.05],[.0335,-.045],[.0345,-.012],[.0338,.004],[.0312,.005],[.029,-.004]].map(([r, y]) => new Vector2(r, y)), 24), m.silk);
  const palm = hand(side, m);
  // The forearm continues inside the cuff, so a bent wrist never shows an empty sleeve.
  const wristSkin = new Loft(16, 8);
  for (let j = 0; j <= 8; j++) wristSkin.ring(j, v3(0, mix(-.055, .022, j / 8), 0), v3(1), v3(0, 0, 1), .0268 * sqrt(1 - (max(0, j - 4) / 4.02) ** 2), .0232 * sqrt(1 - (max(0, j - 4) / 4.02) ** 2));
  cuff.add(new Mesh(paint(wristSkin.settle(), SKIN), m.skin));
  parent.add(cloth, cuff, palm);
  const profile: Rows = [[-.066,.002],[-.058,.032],[-.04,.052],[-.012,.0665],[.05,.0685],[.15,.0625],[.26,.0565],[.3,.0565],[.36,.053],[.46,.0455],[.545,.0415]];
  const L = v3(), P = v3(), S = v3(), F = v3(), C = v3(), T = v3(), E = v3(), U = v3(), V = v3(), W = v3();
  const hx = v3(), hy = v3(), hz = v3(), basis = new Matrix4(), up = v3(0, 1);
  return (shoulder: Vector3, wrist: Vector3, along: Vector3, facing: Vector3, pole: Vector3, open: number, grip: number) => {
    L.subVectors(wrist, shoulder);
    const reach = min(L.length(), (upper + fore) * .995);
    L.normalize();
    W.copy(shoulder).addScaledVector(L, reach);
    P.copy(pole).addScaledVector(L, -pole.dot(L)).normalize();
    const k = (upper * upper - fore * fore + reach * reach) / (2 * reach);
    E.copy(shoulder).addScaledVector(L, k).addScaledVector(P, sqrt(max(0, upper * upper - k * k)));
    U.subVectors(E, shoulder).normalize();
    V.subVectors(W, E).normalize();
    S.crossVectors(P, L).normalize();
    const flex = 1 - max(0, U.dot(V));
    const end = upper + fore - .012;
    for (let j = 0; j <= rows; j++) {
      const t = min(1, j / (rows - 2));
      const d = mix(-.066, end, t < .16 ? t * .62 : mix(.0992, 1, (t - .16) / .84));
      bend(C, T, shoulder, E, U, V, d, upper, .098);
      F.crossVectors(T, S).normalize();
      let r = section(profile, d, 1);
      if (j > rows - 2) { r -= .006 * (j - rows + 2); if (j === rows) C.addScaledVector(T, -.03); }
      const q = d - upper;
      sleeve.ring(j, C, S, F, r, r * 1.03, (p, a) => {
        const c = cos(a), s = sin(a);
        const fold = flex * (.0048 * max(0, -c) * sin(q * 165) * bell(q / .062) + .0042 * abs(s) * sin(q * 105 + 2.4 * c) * bell(q / .1)
          + .003 * max(0, c) * bell(q / .035) - .009 * max(0, -c) * bell(q / .05)) + .0024 * sin(q * 62 + 2 * a) * ease(q, -.29, -.2);
        p.addScaledVector(S, s * fold).addScaledVector(F, c * fold);
      });
    }
    sleeve.settle();
    cuff.position.copy(W);
    cuff.quaternion.setFromUnitVectors(up, V);
    hy.copy(along).normalize();
    hz.copy(facing).addScaledVector(hy, -facing.dot(hy)).normalize();
    hx.crossVectors(hy, hz);
    palm.position.copy(W);
    palm.quaternion.setFromRotationMatrix(basis.makeBasis(hx, hy, hz));
    palm.morphTargetInfluences![0] = open;
    palm.morphTargetInfluences![1] = grip;
  };
}

// ---------------------------------------------------------------- head

/** Keeps the sculptor's raw millimetres, so the same face can be cast at rest and mid-word. */
class Cast extends Engraving {
  readonly raw: number[] = [];
  readonly kind: number[] = [];
  readonly faces: number[] = [];
  readonly eyes: number[] = [];
  override patch(kind: number, cols: number, rows: number, draw: (u: number, v: number) => Point, _grooves = 1, loop = false) {
    if (kind === Skin && cols === 144) { cols = 104; rows = 102; }
    const start = this.kind.length, count = loop ? cols : cols + 1;
    const into = kind === Inlay ? this.eyes : this.faces;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < count; i++) {
      this.raw.push(...draw(i / cols, j / rows));
      this.kind.push(kind);
      if (j === rows || i === cols) continue;
      const a = start + j * count + i, b = start + j * count + ((i + 1) % count);
      into.push(a, b, b + count, a, b + count, a + count);
    }
  }
}

const Lip = 20, Teeth = 21, Brow = 22;
const MOUTH = 70;
const smileLine = (x: number) => (x / 25) ** 2 * (x > 0 ? 7.4 : 5.8);

function headpiece(parent: Group, m: Finishes) {
  const pen = new Cast();
  const bust = sculpt('concourse', pen);
  const { surface, skull, span, height } = bust;
  // Mouth: teeth on a shallow arc behind two full lips. The second value says how far a point drops in speech.
  const arc = (x: number) => surface(0, 80)[2] - 1.5 - (x * x) * .0135;
  const upperEdge = (x: number) => MOUTH + 3.2 + smileLine(x) - 1.3 * limit(abs(x) / 25);
  const gape = (x: number) => 6.4 * sqrt(max(0, 1 - (x / 25.5) ** 2));
  pen.patch(Teeth, 34, 6, (u, v) => {
    const x = (u - .5) * 50;
    return [x, upperEdge(x) + .6 - (gape(x) + 1.2) * v, arc(x) - .8 * v];
  });
  const lip = (low: boolean) => {
    const pts: Point[] = [];
    for (let i = 0; i <= 14; i++) {
      const x = (i / 14 - .5) * 53, c = 1 - (abs(x) / 26.5) ** 2;
      const bow = low ? 0 : .9 * bell((abs(x) - 5) / 4) - .5 * bell(x / 2.5);
      pts.push([x, low ? upperEdge(x) - gape(x) - 1.9 * c : upperEdge(x) + 1.5 * c + bow, arc(x) + (low ? 1.8 : 2.1) * c + .7]);
    }
    pen.stroke(Lip, pts, low ? 3.5 : 2.7, low ? 3 : 2.6, .5, [0, 0, 1], 1, 30);
  };
  lip(false);
  lip(true);
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    // Brows are three overlapping strokes with a lifted tail.
    const pts: Point[] = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7, x = span - 17 + 38 * t;
      const p = surface(x, 150.5 + 4.6 * sin(pi * min(1, t * .92 + .05)) - 3.4 * t * t + (k - 1) * 1.35 * (1 - .6 * t) + (s > 0 ? 1.3 : 0), .8);
      pts.push([p[0] * s, p[1], p[2]]);
    }
    pen.stroke(Brow, pts, 1.7, 1.25, .5, [0, 0, 1], 1, 16);
  }
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    // Laugh lines.
    pen.stroke(Shade, [0, .5, 1].map((t): Point => {
      const p = surface(span + 19 + 8 * t, 131.5 + (k - 1) * 3.4 * (.5 + t), .02);
      return [p[0] * s, p[1], p[2]];
    }), .34, .3, .6);
  }

  /** Character first, then expression. `say` opens the mouth for speech. */
  const warp = (x: number, y: number, z: number, kind: number, say: number, out: Vector3) => {
    const w = abs(x), front = ease(z, 20, 55);
    const side = Math.sign(x);
    // Open the lids. Shared by the lid strokes, the socket and the eye itself.
    if (z > 40 && kind !== Brow) y += .42 * (y - 131.6) * bell((w - span) / 19) * bell((y - 131.6) / 6.5);
    if (kind === Skin || kind === Shade) {
      // Broader nostrils and bridge, lifted cheeks, a crease that runs from nose to smile.
      x += side * front * 4.2 * bell((w - 13) / 9) * bell((y - 100) / 9);
      z += front * (3.6 * bell((w - 42) / 14) * bell((y - 105) / 12) - 1.7 * bell((w - 25 - (98 - y) * .5) / 3.4) * bell((y - 87) / 11));
      const line = upperEdge(x), inside = ease(w, 27, 22);
      const low = line - gape(min(25, w)) - 4 * say * inside;
      // Everything between the lips falls away behind the teeth.
      z -= front * 8.5 * inside * ease(y, line + 3, line + .5) * ease(y, low - 3.5, low - .8);
      z -= front * 1.6 * bell((w - 28) / 3.4) * bell((y - line - .6) / 4);
      y -= say * front * 2.6 * ease(y, 66, 48);
    } else if (kind === Lip || kind === Teeth) {
      const drop = kind === Lip ? ease(y, upperEdge(x) - .3 * gape(min(25, w)), upperEdge(x) - gape(min(25, w))) : limit((upperEdge(x) - y) / 7);
      y -= 4 * say * drop * limit(1 - (w / 26) ** 2);
    }
    out.set(x, y - (pen.stretch - 1) * max(0, 138 - y), z < 0 ? z * .806 : z).multiplyScalar(.001);
  };
  const p = v3(), count = pen.kind.length;
  const cast = (say: number) => {
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      warp(pen.raw[i * 3], pen.raw[i * 3 + 1], pen.raw[i * 3 + 2], pen.kind[i], say, p);
      p.toArray(out, i * 3);
    }
    return new Float32BufferAttribute(out, 3);
  };
  const still = cast(0), talk = cast(1);
  const face = new BufferGeometry();
  face.setAttribute('position', still);
  face.setIndex(pen.faces);
  face.computeVertexNormals();
  const base = new Color(SKIN), warm = new Color(SKIN_WARM), shade = new Color(0x2f190f);
  paint(face, (_x, _y, _z, i, c) => {
    const x = pen.raw[i * 3], y = pen.raw[i * 3 + 1], z = pen.raw[i * 3 + 2], kind = pen.kind[i], w = abs(x);
    if (kind === Lip) c.setHex(LIP);
    else if (kind === Brow || kind === Hair) c.setHex(0x1b1513);
    else if (kind === Shade) c.copy(shade);
    else if (kind === Teeth) {
      const v = limit((upperEdge(x) - y) / 7), gap = .93 + .07 * abs(sin(x * .37));
      c.setHex(0xefe5d6).multiplyScalar(gap * (1 - .8 * ease(w, 17, 24.5)) * (1 - .93 * ease(v, .74, .9)) * (1 - .3 * ease(v, .12, 0)));
    } else {
      const f = ease(z, 15, 60);
      c.copy(base).lerp(warm, f * (.75 * bell((w - 42) / 18) * bell((y - 106) / 15) + .5 * bell(x / 14) * bell((y - 101) / 11)));
      // Quiet occlusion in the sockets, under the nose and inside the mouth.
      const socket = bell((w - span) / 17) * bell((y - 135) / 8), nostril = bell((w - 8.5) / 4) * bell((y - 95) / 3);
      const line = upperEdge(x), inner = ease(w, 27, 22) * ease(y, line + 1, line - 1) * ease(y, line - gape(min(25, w)) - 5, line - gape(min(25, w)));
      c.multiplyScalar(1 - f * (.27 * socket + .5 * nostril + .85 * inner));
      // The shadow of a close beard under the curls.
      c.lerp(new Color(0x231813), .7 * beard(x, y, z));
      c.lerp(new Color(0x1a1311), .9 * ease(y - hairline(Math.atan2(x, z + 18)), -3, 5));
    }
  });
  face.morphAttributes.position = [talk];
  const head = new Mesh(face, m.detail);
  head.updateMorphTargets();
  parent.add(head);

  // Eyes: painted in millimetres on the sculptor's almond, with wet highlights and a lid that can close.
  const eyeGeometry = new BufferGeometry();
  const map = new Map<number, number>(), ep: number[] = [], ei: number[] = [], home: number[] = [];
  for (const i of pen.eyes) {
    if (!map.has(i)) {
      map.set(i, ep.length / 3);
      ep.push(still.getX(i), still.getY(i), still.getZ(i));
      const s = Math.sign(pen.raw[i * 3]);
      home.push(pen.raw[i * 3] - s * span, (pen.raw[i * 3 + 1] - 131.6) * 1.38);
    }
    ei.push(map.get(i)!);
  }
  eyeGeometry.setAttribute('position', new Float32BufferAttribute(ep, 3));
  eyeGeometry.setAttribute('home', new Float32BufferAttribute(home, 2));
  eyeGeometry.setIndex(ei);
  eyeGeometry.computeVertexNormals();
  const eyes = { gaze: { value: new Vector2() }, lid: { value: 0 } };
  const eye = m.dress(new MeshStandardMaterial({ color: 0xffffff, roughness: .22, side: DoubleSide }));
  const outer = eye.onBeforeCompile;
  eye.customProgramCacheKey = () => 'sunday-eye';
  eye.onBeforeCompile = (s, r) => {
    outer.call(eye, s, r);
    Object.assign(s.uniforms, eyes);
    s.vertexShader = 'attribute vec2 home;\nvarying vec2 vHome;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHome = home;');
    s.fragmentShader = 'uniform vec2 gaze;\nuniform float lid;\nvarying vec2 vHome;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `
        vec2 q = vHome - gaze;
        float r = length(q), aa = max(.12, fwidth(r));
        vec3 white = vec3(.66,.57,.50) * (1. - .55*smoothstep(8.,15.,abs(vHome.x))) * (1. - .42*smoothstep(.9,4.,vHome.y));
        vec3 iris = mix(vec3(.13,.05,.018), vec3(.045,.016,.007), smoothstep(3.6,5.7,r)) * (1. + .5*smoothstep(1.,-4.,q.y));
        vec3 seen = mix(iris, white, smoothstep(5.5-aa,5.5+aa,r));
        seen = mix(vec3(.006), seen, smoothstep(2.2-aa,2.2+aa,r));
        float shut = smoothstep(-.25,.25, vHome.y - mix(4.4,-3.8,lid));
        diffuseColor.rgb = mix(seen, vec3(.095,.037,.02), shut);`)
      .replace('#include <opaque_fragment>', `
        float spark = 1. - smoothstep(.55-aa*.5,.95+aa*.5, length(vHome - gaze*.6 - vec2(-1.7,1.35)));
        outgoingLight += (1.-shut) * vec3(1.,.93,.82) * spark * .95;
        #include <opaque_fragment>`);
  };
  parent.add(new Mesh(eyeGeometry, eye));

  // Tight curls, each a small knot, silvering at the temples.
  const dummy = new Object3D(), tint = new Color(), n = v3();
  const curls = new InstancedMesh(new OctahedronGeometry(1, 0), m.hair, 1800);
  smooth(curls.geometry);
  const golden = .6180339887;
  for (let i = 0; i < 1800; i++) {
    const a = ((i * golden) % 1) * 2 * pi - pi, t = (i + .5) / 1800;
    const h = hairline(a), y = h + (height - 1 - h) * t;
    const [x, , z] = skull(a, y);
    warp(x, y, z, Hair, 0, p);
    n.set(x, (y - 158) * .95, z + 22).normalize();
    const edge = ease(y - h, 0, 15), r = mix(.0024, .0063, edge) * (.72 + .28 * ease(y, 165, 215)) * (.8 + .4 * grain(i, 3));
    dummy.position.copy(p).addScaledVector(n, r * .35 + .0045 * edge * grain(i, 9));
    dummy.scale.set(r * 1.12, r * .82, r * 1.05);
    dummy.rotation.set(i * 1.7, i * 2.9, i * .7);
    dummy.updateMatrix();
    curls.setMatrixAt(i, dummy.matrix);
    const silver = limit(bell((abs(a) - 1.38) / .42) * ease(y, 212, 150) * 1.05 + .16 * grain(i, 5) - .05) * (.35 + .65 * grain(i, 7));
    curls.setColorAt(i, tint.setHex(0x211815).lerp(new Color(0xb9b1a7), silver));
  }
  // The beard is groomed close and brighter at the chin.
  const spots: [Point, number, number][] = [];
  for (let i = 0; i < 7000 && spots.length < 2000; i++) {
    const a = (((i * golden) % 1) - .5) * 3.5, y = 29 + 96 * ((i * .7548776662) % 1);
    const q = skull(a, y), k = beard(q[0], q[1], q[2]);
    if (k > .3 + .3 * grain(i, 1)) spots.push([q, k, i]);
  }
  const whiskers = new InstancedMesh(new TetrahedronGeometry(1, 0), m.hair, spots.length);
  smooth(whiskers.geometry);
  spots.forEach(([q, k, i], j) => {
    warp(q[0], q[1], q[2], Skin, 0, p);
    n.set(q[0], (q[1] - 88) * .7, q[2] + 12).normalize();
    const r = mix(.0011, .0021, k) * (.8 + .4 * grain(i, 2));
    dummy.position.copy(p).addScaledVector(n, r * .45);
    dummy.scale.set(r * 1.25, r * 1.9, r * 1.25);
    dummy.rotation.set(.3 * sin(i), i, q[0] * .012 + .5 * sin(i * 3.1));
    dummy.updateMatrix();
    whiskers.setMatrixAt(j, dummy.matrix);
    const silver = limit(.72 * bell(q[0] / 25) * bell((q[1] - 42) / 16) + .32 * bell((abs(q[0]) - 60) / 14) + .1) * (.25 + .85 * grain(i, 8));
    whiskers.setColorAt(j, tint.setHex(0x1d1613).lerp(new Color(0xc4bcb1), limit(silver)));
  });
  parent.add(curls, whiskers);
  return { head, eyes };

  function hairline(a: number) {
    const w = abs(Math.atan2(sin(a), cos(a)));
    return 204 - 5 * bell(w / .3) + 5 * bell((w - .72) / .2) - 78 * ease(w, .80, 1.3) + 34 * bell((w - 1.62) / .2) - 34 * ease(w, 1.75, 2.5);
  }
  function beard(x: number, y: number, z: number) {
    const w = abs(x);
    if (z < -26) return 0;
    // From the sideburn down the jaw, under the smile and over the chin.
    const cheekLine = 62 + .0125 * max(0, w - 22) ** 2 + 13 * ease(w, 30, 55) + 22 * ease(w, 62, 72);
    const jaw = ease(y, cheekLine + 5, cheekLine - 4) * ease(z, -26, -14) * ease(y, 126, 118);
    const line = upperEdge(x);
    const moustache = bell((y - line - 7 + .10 * w) / 4.6) * ease(w, 33, 27) * ease(z, 30, 50) * (1 - .5 * bell(x / 2.2));
    const corner = bell((w - 30.5) / 4.2) * ease(y, line + 8, line + 2) * ease(z, 20, 40);
    const mouth = ease(w, 30, 26) * ease(y, line - gape(min(25, w)) - 7.5, line - gape(min(25, w)) - 5) * ease(y, line + 5, line + 3.4);
    return limit(max(jaw, moustache * 1.15, corner)) * (1 - mouth);
  }
}
/** Shared normals make a coarse knot read as a soft one. */
function smooth(g: BufferGeometry) {
  const p = g.getAttribute('position'), q = v3();
  for (let i = 0; i < p.count; i++) {
    q.fromBufferAttribute(p, i).normalize();
    g.getAttribute('normal').setXYZ(i, q.x, q.y, q.z);
  }
}

// ---------------------------------------------------------------- fan

function acousticFan(parent: Group, m: Finishes) {
  const root = new Group();
  root.position.copy(HINGE);
  parent.add(root);
  const L = .29;
  const outline = [[-.0085,.012],[-.0125,.07],[-.027,.15],[-.0405,.215],[-.0425,.248],[-.031,.274],[0,L],[.031,.274],[.0425,.248],[.0405,.215],[.027,.15],[.0125,.07],[.0085,.012],[0,.004]];
  const blade = slab(outline, .0046, .0018, 4).translate(0, 0, -.0023);
  // Extrusions carry their outline as UV. Set the perforation pitch in metres.
  const uv = blade.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / .0165, uv.getY(i) / .0165);
  const ribs = fuse([
    tube(.0019, [[-.0095,.014,.0032],[-.0138,.07,.0032],[-.0283,.15,.0032],[-.0418,.215,.0032],[-.0438,.249,.0032],[-.032,.2755,.0032],[0,L+.0015,.0032]], 44, 7),
    tube(.0012, [[0,.012,.0044],[0,.09,.0048],[0,.16,.0046]], 12, 6),
    tube(.0012, [[0,.012,-.0044],[0,.09,-.0048],[0,.17,-.0046],[0,.24,-.0044]], 14, 6),
    new CylinderGeometry(.0125, .0125, .0052, 24).rotateX(pi / 2),
  ]);
  const felt = new InstancedMesh(blade, m.felt, VANES), rib = new InstancedMesh(ribs, m.brass, VANES);
  const lampMaterial = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const tip = new InstancedMesh(new SphereGeometry(1, 10, 8).scale(.0105, .0026, .0036), lampMaterial, VANES);
  for (const mesh of [felt, rib, tip]) { mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(DynamicDrawUsage); }
  root.add(felt, rib, tip);
  // The hinge bolts to the backrest upright: a clamp, a spindle and a jewelled cap at either end.
  parent.add(new Mesh(fuse([
    rod(.0175, v3(-.194,.725,-.271), v3(-.193,.76,-.276), 24),
    rod(.0085, v3(-.193,.742,-.273), v3(HINGE.x,HINGE.y,HINGE.z + .004), 14),
    new LatheGeometry([[0,-.034],[.011,-.034],[.0145,-.031],[.0145,-.027],[.007,-.026],[.007,.022],[.0205,.023],[.0225,.026],[.0225,.031],[.019,.034],[.0135,.0345],[.0125,.0325],[0,.0325]]
      .map(([r, y]) => new Vector2(r, y)), 32).rotateX(pi / 2).translate(HINGE.x, HINGE.y, HINGE.z),
    // The same spindle repeats outboard, beside the elbow, where a guest can see it.
    turned([[0,.031],[.0135,.031],[.0165,.028],[.0175,.024],[.0175,.018],[.0125,.016],[.0125,0],[0,0]], 28).scale(-1,1,1).translate(-.193,.742,-.273),
  ]), m.brass));
  const pins = new InstancedMesh(new SphereGeometry(.0017, 8, 6), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 9);
  const at = new Matrix4();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 2 * pi;
    pins.setMatrixAt(i, at.makeTranslation(.0165 * cos(a), .0165 * sin(a), .0345));
    pins.setColorAt(i, new Color(TONE.lightHot));
  }
  root.add(pins);
  const jewel = new Mesh(new SphereGeometry(.0085, 16, 10).scale(1, 1, .6), new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false }));
  jewel.position.z = .034;
  const halo = glow(TONE.light, .16, .5), alert = glow(TONE.amber, .16, 0);
  halo.position.z = .05;
  root.add(jewel, halo, alert);
  const joint = new Object3D(), colour = new Color(), amber = new Color(TONE.amber), mint = new Color(TONE.mint), gold = new Color(TONE.light), hot = new Color(TONE.lightHot);
  return (angles: number[], light: { level: number; wait: number; yes: number; voice: number }, cup: number, lean: number) => {
    root.rotation.set(lean, cup, 0, 'YXZ');
    for (let i = 0; i < VANES; i++) {
      joint.position.set(0, 0, .015 - i * .0066);
      joint.rotation.set(0, 0, angles[i]);
      joint.scale.setScalar(1);
      joint.updateMatrix();
      felt.setMatrixAt(i, joint.matrix);
      rib.setMatrixAt(i, joint.matrix);
      const out = L - .0035;
      joint.position.x -= sin(angles[i]) * out;
      joint.position.y += cos(angles[i]) * out;
      joint.position.z += .0046;
      const single = i === VANES - 1 ? light.wait : 0;
      joint.scale.setScalar(1 + .75 * single);
      joint.updateMatrix();
      tip.setMatrixAt(i, joint.matrix);
      const near = light.level * (.34 + .5 * light.voice) * (1 - light.wait) * (1 - .8 * light.yes) + single * 1.15;
      tip.setColorAt(i, colour.copy(gold).lerp(amber, single).multiplyScalar(.4 + near));
      if (i === VANES - 1) alert.position.copy(joint.position).setZ(joint.position.z + .012);
    }
    felt.instanceMatrix.needsUpdate = rib.instanceMatrix.needsUpdate = tip.instanceMatrix.needsUpdate = true;
    tip.instanceColor!.needsUpdate = true;
    alert.material.opacity = .95 * light.wait;
    jewel.material.color.copy(hot).lerp(amber, light.wait).lerp(mint, light.yes);
    jewel.scale.setScalar(1 + .55 * light.yes);
    halo.material.color.copy(gold).lerp(amber, light.wait).lerp(mint, light.yes);
    halo.material.opacity = light.level * (.34 + .3 * light.voice + .6 * light.yes);
    halo.scale.setScalar(.13 + .2 * light.yes + .04 * light.voice);
  };
}

// ---------------------------------------------------------------- performance

/** The doorway he comes through: a curved veil on the back edge of his circle. */
function doorway(root: Group) {
  const level = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { level }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: 'varying vec2 q; void main(){ q=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 q; uniform float level;
      void main(){
        float edge = pow(sin(3.14159*q.x), .8), fall = pow(1.-q.y, 2.2);
        float reed = .93+.07*sin(q.x*190.);
        gl_FragColor = vec4(vec3(1.,.70,.36)*level*edge*(fall*.17*reed + exp(-q.y*150.)*1.3), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const veil = new Mesh(new CylinderGeometry(GATE - .002, GATE - .002, 1.36, 72, 1, true, pi * .5, pi), material);
  veil.position.y = .684;
  root.add(veil);
  return (value: number) => { level.value = value; veil.visible = value > .004; };
}

export function create(): Candidate {
  const m = finishes();
  const root = new Group(), figure = new Group(), torso = new Group(), lap = new Group(), head = new Group();
  root.add(figure);
  figure.add(torso, lap);
  torso.position.copy(HIP);
  torso.add(head);
  head.name = 'portrait-focus';
  head.userData.eyeHeight = 0.11;
  head.position.set(0, .538, .008);
  head.scale.setScalar(1.045);
  const rolling = chair(figure, m);
  suit(torso, lap, m);
  const face = headpiece(head, m);
  const setFan = acousticFan(figure, m);
  const rightArm = limb(figure, -1, m), leftArm = limb(figure, 1, m);
  const setDoor = doorway(root);
  const rig = () => { m.shared.toRig.value.copy(root.matrixWorld).invert(); };
  figure.traverse(node => { if (node instanceof Mesh && (node.material as Material).type === 'MeshStandardMaterial') node.onBeforeRender = rig; });

  const heading = new Follow(.36, .2), pace = new Follow(0, .12), turnRate = new Follow(0, .1), swivel = new Follow(0, .16);
  const vanes = Array.from({ length: VANES }, (_, i) => new Follow(.2 + i * .2, .13 + .012 * i));
  const angles = new Array<number>(VANES).fill(0);
  const shoulder = v3(), wrist = v3(), along = v3(), palm = v3(), pole = v3(), radial = v3(), tangent = v3();
  const wrist2 = v3(), along2 = v3(), palm2 = v3();
  let away = 0, enter = 1, distance = 0, stroke = 0, previousYaw = .36, first = true;

  /** A hand closed on the pushrim, `phi` radians forward of the top of the wheel. */
  function onRim(side: number, phi: number, lift: number) {
    radial.set(0, cos(phi), sin(phi));
    tangent.set(0, -sin(phi), cos(phi));
    const x = side * (TRACK + RIM_OUT - RIM * cos(phi) * CAMBER);
    along.copy(radial).multiplyScalar(-1).addScaledVector(tangent, .34).setX(-side * .1).normalize();
    palm.set(-side, -.12, 0).addScaledVector(along, side * along.x).normalize();
    // The rim sits where the fingers begin.
    wrist.copy(radial).multiplyScalar(RIM + lift).add(pole.set(x + side * lift * .6, WHEEL, AXLE_Z))
      .addScaledVector(along, -.084).addScaledVector(palm, -.0265);
  }
  const offer = { wrist: v3(.352,.80,.135), along: v3(.70,.10,.66), palm: v3(-.12,.98,-.1) };
  const thigh = { wrist: v3(.155,.69,.09), along: v3(-.3,-.05,.95), palm: v3(.1,-.99,-.05) };
  const upturned = { wrist: v3(.182,.708,.11), along: v3(.16,.02,.98), palm: v3(.1,.99,-.03) };
  const heart = { wrist: v3(.142,.842,.062), along: v3(-.9,.42,.02), palm: v3(-.1,-.05,-1) };
  function blend(to: typeof offer, k: number) {
    wrist2.addScaledVector(to.wrist, k);
    along2.addScaledVector(to.along, k);
    palm2.addScaledVector(to.palm, k);
  }

  return {
    root,
    update(f) {
      const w = f.weight, live = !f.reduced, t = live ? f.time : 0, dt = live ? f.dt : 0;
      const wait = w['needs-you'], yes = w.approved, beat = live ? f.beat : 0;
      const voice = live ? f.voice : .5 * w.speaking;

      // Leaving takes longer than a mood change, so it keeps its own clock.
      if (!live) { away = w.unbound > .5 ? .43 : 0; enter = 1; }
      else if (f.mood === 'unbound') away = min(1, away + dt / 2.3);
      else if (away > .8) { away = 0; enter = 0; }
      else { away = max(0, away - dt / 1.2); enter = min(1, enter + dt / 1.5); }
      const here = min(ease(f.presence) ** .36, ease(enter) ** .36);
      const fold = ease(away, 0, .3), turn = ease(away, .1, .56), go = max(0, (away - .5) / .5) ** 1.7;
      figure.visible = f.presence > .001 && here > .004 && away < .995;
      m.shared.dusk.value = f.night;
      const crossing = max(ease(here, 1, .8) * ease(here, 0, .06), ease(away, .5, .66) * ease(away, 1, .93));
      m.shared.gate.value = crossing;
      setDoor(max(crossing * .8, .3 * ease(away, .9, 1)));

      // He steers into travel. A chair can't slide sideways.
      const tx = live ? f.travel.x : 0, tz = live ? f.travel.z : 0;
      const speed = Math.hypot(tx, tz);
      const settled = mix(.36, f.look.yaw * .8 + .03, w.listening) * (1 - .3 * w.speaking) + .1 * wait - .12 * w.thinking;
      const steer = limit(speed * 3.2);
      const wanted = mix(settled + .015 * sin(t * .43), Math.atan2(tx, max(.12, tz + .16)), steer);
      const course = heading.to(wanted, live && !first ? f.dt : 0);
      const yaw = mix(course, pi * .94, turn) - .5 * (1 - here);
      distance += speed * dt * (tz < -.2 ? -1 : 1);
      const rock = live ? .010 * sin(t * .83) * (1 - steer) * w.idle : 0;
      const roll = -1.24 * (1 - here) + 1.3 * go + rock;
      figure.rotation.y = yaw;
      figure.position.set(sin(yaw) * roll, 0, cos(yaw) * roll);

      const travelled = distance + roll;
      const spin = f.dt > 0 && live && !first ? (yaw - previousYaw) / f.dt : 0;
      previousYaw = yaw;
      const veer = turnRate.to(MathUtils.clamp(spin, -3, 3), f.dt);
      rolling.wheels.forEach((wheel, i) => { wheel.rotation.x = (travelled - (i ? 1 : -1) * TRACK * yaw) / WHEEL; });
      const forward = pace.to(speed + (here < .98 ? .8 * here ** .3 : 0) + (go > 0 && go < 1 ? .9 : 0), live ? f.dt : 0);
      const cast = swivel.to(MathUtils.clamp(Math.atan2(veer * .25, max(.1, forward + .05)), -1.1, 1.1), live ? f.dt : 0);
      for (const c of rolling.casters) {
        c.swivel.rotation.y = cast;
        c.spin.rotation.x = (travelled + .25 * abs(yaw)) / rolling.small;
      }

      // Fan. Each vane has its own weight, so an opening always travels from the first to the last.
      const breath = sin(t * 1.55), open = 1 - fold;
      for (let i = 0; i < VANES; i++) {
        const k = i / (VANES - 1);
        const tuck = (n: number) => .10 + .012 * i + n;
        // One by one: a slow wave passes through the closed set while he thinks.
        const step = live ? limit(1.35 * (.5 - .5 * cos(t * .62)) * VANES - (VANES - 1 - i)) : Number(i > 2);
        const idle = .16 + 1.16 * k + .022 * breath * k;
        const thinking = mix(.14 + 1.12 * k, tuck(.05), step);
        const listening = -.27 + 1.05 * k + .015 * breath;
        const speaking = .12 + (1.42 + .42 * voice + .05 * sin(t * 1.9)) * k;
        const waiting = i === VANES - 1 ? 1.6 : tuck(-.02);
        const closed = tuck(.02);
        const target = (w.idle * idle + w.thinking * thinking + w.listening * listening + w.speaking * speaking + wait * waiting + yes * closed
          + w.unbound * tuck(0)) * open + fold * (-.72 + .012 * i);
        const greet = ease(here, .78 + .02 * i, .93 + .014 * i);
        angles[i] = vanes[i].to(mix(-.1 + .012 * i, target, greet), live && !first ? f.dt : 0);
      }
      setFan(angles, { level: (1 - .85 * fold) * (.7 + .3 * f.night), wait, yes, voice }, .30 * w.listening, -.03 + .11 * w.listening);

      // Body. The trunk leads, the chair carries it.
      const nod = yes * beat;
      const push = limit(forward * 2) * (1 - fold * .2);
      stroke += dt * min(1.1, max(forward, abs(veer) * .3)) * 8.6;
      const effort = sin(stroke) * push;
      const breathing = live ? breath : 0;
      torso.rotation.set(.012 + .008 * breathing + .10 * w.listening + .05 * w.thinking + .05 * nod + .05 * wait + .1 * push + .06 * effort,
        (-.11 * w.idle - .16 * w.speaking + .06 * w.listening - .04 * yes) * (1 - steer) + .02 * sin(t * .51),
        -.018 - .012 * w.speaking + .035 * w.listening + .02 * wait - .05 * MathUtils.clamp(veer, -1, 1), 'YXZ');
      torso.scale.set(1, 1 + .0025 * breathing, 1 + .008 * breathing);
      torso.position.y = HIP.y + .0015 * breathing;
      torso.updateMatrix();

      // Meet the guest's eyes, whatever the chair is doing.
      const guest = f.look.yaw * (1 - turn) + (turn > 0 ? yaw * turn : 0);
      const lookYaw = MathUtils.clamp((guest - yaw) * .84 - torso.rotation.y * .8, -.95, .95) * (1 - .45 * w.thinking) + .10 * w.thinking;
      const lookPitch = f.look.pitch * .75 + .02 + .31 * w.thinking - .05 * w.speaking * (.4 + voice) + .30 * nod - torso.rotation.x * .6;
      head.rotation.set(lookPitch + .012 * breathing, lookYaw + .025 * sin(t * .67),
        -.065 * w.idle - .05 * w.speaking - .085 * yes + .155 * w.listening + .05 * w.thinking - .03 * wait + .012 * sin(t * .9), 'YXZ');
      face.head.morphTargetInfluences![0] = limit(voice * 1.15);
      const cycle = (t + 1.1) % 4.3, blink = live ? bell((cycle - .12) / .055) + .9 * bell((cycle - 2.75) / .05) * Number(sin(t * .37) > .4) : 0;
      face.eyes.lid.value = limit(max(blink, .06 + .5 * w.thinking + .08 * yes - .06 * wait));
      face.eyes.gaze.value.set(MathUtils.clamp((guest - yaw - lookYaw) * 5, -2.6, 2.6) + .35 * sin(t * .47) * Number(live), .35 - 1.8 * w.thinking - f.look.pitch * 2);

      // His right hand keeps the chair. It pushes, brakes and rests on the brass.
      const swing = .2 + rock / WHEEL + .5 * effort + MathUtils.clamp(veer, -1, 1) * .12;
      const recover = max(0, -cos(stroke)) * push;
      onRim(-1, swing, .028 * recover);
      shoulder.set(-.172, .448, -.012).applyMatrix4(torso.matrix);
      pole.set(-.62, -.2, -.66);
      rightArm(shoulder, wrist, along, palm, pole, 0, 1 - .6 * recover);

      // The left leaves the rim to offer, to listen, to rest and to thank.
      const busy = max(push, fold, 1 - ease(here, .8, 1));
      const free = 1 - busy;
      const lifted = beat * .5 * w.idle * free;
      const kOffer = (w.speaking + wait * .0) * free + lifted, kUp = (w.listening + wait) * free, kThigh = w.thinking * free, kHeart = yes * free;
      const kRim = max(0, 1 - kOffer - kUp - kThigh - kHeart);
      onRim(1, .2 + rock / WHEEL + .5 * effort - MathUtils.clamp(veer, -1, 1) * .12, .028 * recover);
      wrist2.copy(wrist).multiplyScalar(kRim);
      along2.copy(along).multiplyScalar(kRim);
      palm2.copy(palm).multiplyScalar(kRim);
      blend(offer, kOffer); blend(upturned, kUp); blend(thigh, kThigh); blend(heart, kHeart);
      wrist2.y += kOffer * (.018 * voice + .006 * breathing);
      wrist2.x += kOffer * .012 * sin(t * 1.3);
      // Keep the hand clear of the wheel and lap while it changes task.
      const between = 1 - max(kRim, kOffer, kUp, kThigh, kHeart);
      wrist2.y += .12 * between;
      wrist2.x += .05 * between;
      shoulder.set(.172, .448, -.012).applyMatrix4(torso.matrix);
      pole.set(.62, -.2 - .75 * (1 - kRim), -.66);
      leftArm(shoulder, wrist2, along2, palm2, pole, limit(kOffer + .55 * kUp + .35 * kHeart), kRim * (1 - .6 * recover));
      first = false;
    },
  };
}
