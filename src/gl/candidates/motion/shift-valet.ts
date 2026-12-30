import {
  Bone, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, ExtrudeGeometry,
  Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, Object3D, Path,
  Quaternion, ShaderMaterial, Shape, Skeleton, SkinnedMesh, SphereGeometry, TubeGeometry, Uint16BufferAttribute,
  Vector2, Vector3, type Material, type MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, Follow, glow, MOODS, Spring, TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { ink, light } from './instrument';

/**
 * Valet keeps the lift. The coat, limbs and jointed hands are one skinned figure, posed by IK from
 * a table of eight attitudes. The head is a convex mirror: its shader traces a vaulted room with
 * real depth, so the arches slide past each other as the mirror or the viewer moves.
 * -X is the hand that keeps the door. +X carries the linen and offers the palm.
 */

const smooth = MathUtils.smoothstep;
const mix = MathUtils.lerp;
const UP = new Vector3(0, 1, 0);

/** An open parametric patch. u runs from the front towards +X, v runs up, normals point out. */
function sheet(nu: number, nv: number, at: (u: number, v: number, p: Vector3) => void) {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const p = new Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    at(i / nu, j / nv, p);
    position.push(p.x, p.y, p.z);
    uv.push(i / nu, j / nv);
    if (i === nu || j === nv) continue;
    const a = j * (nu + 1) + i, b = a + nu + 1;
    index.push(a, a + 1, b + 1, a, b + 1, b);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Monotone-ish spline through tailoring stations: height, half width, half depth, centre z. */
function stations(rows: number[][]) {
  return (y: number, column: number) => {
    let i = 0;
    while (i < rows.length - 2 && y > rows[i + 1][0]) i++;
    const a = rows[Math.max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[Math.min(rows.length - 1, i + 2)];
    const h = c[0] - b[0], k = limit((y - b[0]) / h);
    const from = (c[column] - a[column]) * h / (c[0] - a[0]), to = (d[column] - b[column]) * h / (d[0] - b[0]);
    return b[column] + k * (from + k * (3 * (c[column] - b[column]) - 2 * from - to
      + k * (2 * (b[column] - c[column]) + from + to)));
  };
}

const tube = (points: Vector3[], radius: number, sides = 6, steps = points.length * 3) =>
  new TubeGeometry(new CatmullRomCurve3(points), steps, radius, sides);
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

// ---------------------------------------------------------------- the room in the mirror

const ROOM = /* glsl */ `
  uniform float clock, voice, align, hush, amber, mint, dim, dusk;
  varying vec3 at, eye, viewN, viewP;
  const float SPRING = .42, FLOOR = -.78, BAY = 1.12, RIB = .26, FIRST = 1.02, INNER = .8;
  float arch(vec2 q, float w, float spring) {
    return q.y < spring ? abs(q.x) - w : length(q - vec2(0., spring)) - w;
  }
  // Distance along a ray to the inside of a barrel vault of half width w.
  float vault(vec3 o, vec3 d, float w) {
    float t = (sign(d.x) * w - o.x) / (abs(d.x) < 1e-4 ? 1e-4 * (d.x < 0. ? -1. : 1.) : d.x);
    if (t < 0. || o.y + d.y * t > SPRING) {
      vec2 q = o.xy - vec2(0., SPRING);
      float a = dot(d.xy, d.xy) + 1e-6, b = dot(q, d.xy), c = dot(q, q) - w * w;
      t = (-b + sqrt(max(0., b * b - a * c))) / a;
    }
    return t;
  }
  // The arcade on the sunny side, one opening in each bay.
  float window(float y, float z) {
    float bay = fract((-z - FIRST - RIB) / BAY) * BAY - (BAY - RIB) * .5;
    return 1. - smoothstep(-.012, .012, max(arch(vec2(bay, y), .27, .2), -.5 - y));
  }
  float sunAt(vec3 p) {
    vec3 s = vec3(1., .74, .3);
    vec3 h = p + s * ((1. - p.x) / s.x);
    return window(h.y, h.z);
  }
  vec3 room(vec2 disc) {
    vec3 ray = normalize(at - eye);
    vec3 o = vec3(disc * .3, 0.);
    vec3 d = normalize(vec3(disc.x * .66 + ray.x * .75 + align, disc.y * .66 + ray.y * .6 - .03, -1.));
    float shell = vault(o, d, 1.);
    float ground = d.y < 0. ? (FLOOR - o.y) / d.y : 1e3;
    float t = min(shell, ground), inner = vault(o, d, INNER);
    float kind = ground < shell ? 1. : 0., order = -1.;
    float zi = -(o.z + d.z * inner);
    if (inner < t && zi > FIRST && fract((zi - FIRST) / BAY) * BAY < RIB) {
      t = inner; kind = 2.; order = floor((zi - FIRST) / BAY);
    }
    for (int i = 0; i < 9; i++) {
      float tn = (FIRST + float(i) * BAY - o.z) / -d.z;
      if (tn > t) break;
      if (arch(o.xy + d.xy * tn, INNER, SPRING) > 0.) { t = tn; kind = 3.; order = float(i); break; }
    }
    vec3 p = o + d * t;
    vec3 stone = vec3(.41, .25, .13), c;
    float sun = p.x < .97 ? sunAt(p) : 0.;
    float vein = .5 + .5 * sin(p.y * 41. + 2. * sin(p.z * 3.) + 1.3 * sin(p.x * 7.));
    if (kind == 1.) {
      vec2 tile = abs(fract(vec2(p.x * 2., p.z * 2.)) - .5);
      float joint = smoothstep(.47, .5, max(tile.x, tile.y)) * exp(-t * .4);
      c = stone * (.3 + .16 * (1. - abs(p.x))) * (1. - .3 * joint);
      c += vec3(1.05, .69, .35) * sun * .72;
      // Polished stone returns the far daylight.
      c += vec3(.8, .58, .34) * .3 * exp(-abs(p.x) * 3.2) * smoothstep(1., 6., t);
    } else if (kind == 0.) {
      float open = p.x > .9 && p.y < SPRING + .2 ? window(p.y, p.z) : 0.;
      float niche = p.x < -.9 ? window(p.y, p.z) : 0.;
      c = stone * (.3 + .08 * vein + .2 * smoothstep(1.4, .2, p.y)) * (1. - .35 * niche);
      c += vec3(.95, .58, .28) * sun * .5;
      c = mix(c, mix(vec3(.42, .5, .24), vec3(1.05, .9, .66), smoothstep(-.4, .1, p.y)), open);
    } else {
      float lip = arch(p.xy, INNER, SPRING);
      float line = kind == 3. ? exp(-pow((lip - .035) / (.009 + .003 * t), 2.)) : 0.;
      c = stone * (kind == 3. ? .58 + .08 * vein : .8 + .5 * step(p.x, 0.));
      c *= kind == 3. ? .78 + .22 * smoothstep(0., .1, lip) : 1.;
      c += vec3(1., .69, .38) * sun * .36;
      // Phrases walk down the arcade, one arch after the other.
      float pass = pow(.5 + .5 * sin(clock * 5.2 - order * 1.25), 5.);
      vec3 signal = mix(mix(vec3(1.5, .96, .45), vec3(1.7, .84, .14), amber), vec3(.3, 1.5, .95), mint);
      float called = voice * pass * 1.3 + hush * exp(-order * .8) * .75
        + (amber * (.65 + .35 * sin(clock * 2.3 - order)) + mint) * 1.05;
      c += signal * (line * (.16 + called) + called * .13);
    }
    // A walnut bench waits under the first niche.
    vec3 lo = (vec3(-.95, -.61, -2.02) - o) / d, hi = (vec3(-.62, -.54, -1.36) - o) / d;
    vec3 near = min(lo, hi), far = max(lo, hi);
    float tb = max(near.x, max(near.y, near.z));
    if (tb > 0. && tb < min(far.x, min(far.y, far.z)) && tb < t) {
      c = near.y > near.x && near.y > near.z ? vec3(.5, .24, .11) : vec3(.2, .085, .04);
      t = tb;
    }
    vec3 morning = mix(vec3(1., .83, .58), vec3(1.25, .8, .3), amber * .6);
    morning = mix(morning, vec3(.72, 1.2, .92), mint * .5);
    c = mix(morning, c, exp(-pow(t * .092, 2.)));
    c = mix(c, c * c * 1.25, .55);
    return c * mix(1., .28, dim);
  }
  void main() {
    // Four samples keep the distant voussoirs still.
    vec2 q = at.xy / .127, dx = dFdx(q), dy = dFdy(q);
    vec3 c = (room(q + .125 * dx + .375 * dy) + room(q - .375 * dx + .125 * dy)
      + room(q + .375 * dx - .125 * dy) + room(q - .125 * dx - .375 * dy)) * .25;
    float r = length(q);
    vec3 n = normalize(viewN), v = normalize(-viewP);
    float fresnel = pow(1. - max(0., dot(n, v)), 3.);
    c *= 1. - .5 * smoothstep(.8, 1., r);
    // Silvered glass: a crescent of the hall and a soft lamp on the shoulder of the curve.
    float crescent = smoothstep(.86, .93, r) * (1. - smoothstep(.95, .99, r)) * smoothstep(-.1, .9, dot(normalize(q + 1e-4), vec2(-.6, .8)));
    c += vec3(1., .86, .66) * (.42 * crescent + .3 * fresnel);
    c += vec3(1., .95, .86) * .2 * exp(-dot(q - vec2(-.5, .56), q - vec2(-.5, .56)) * 26.);
    gl_FragColor = vec4(c * mix(1., .9, dusk), 1.);
    #include <colorspace_fragment>
  }`;

function mirrorGlass() {
  return new ShaderMaterial({
    uniforms: {
      clock: { value: 0 }, voice: { value: 0 }, align: { value: 0 }, hush: { value: 0 },
      amber: { value: 0 }, mint: { value: 0 }, dim: { value: 0 }, dusk: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 at, eye, viewN, viewP;
      void main() {
        at = position;
        eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        viewN = normalMatrix * normal;
        viewP = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: ROOM,
  });
}

// ---------------------------------------------------------------- cloth, graphite and brass

const shared = () => ({ uCut: { value: 2 }, uDusk: { value: 0 } });
type Shared = ReturnType<typeof shared>;

/** Studio materials with a woven face, a satin lining, a grazing edge and the gold arrival line. */
function dress(material: MeshStandardMaterial, uniforms: Shared, kind: 'twill' | 'linen' | 'plain', edge: number, lining?: number) {
  const back = new Color(lining ?? 0);
  if (lining !== undefined) material.side = DoubleSide;
  material.customProgramCacheKey = () => ['valet', kind, edge, lining].join();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uLining: { value: back } });
    shader.vertexShader = 'varying vec3 vRest, vFigure;\n' + shader.vertexShader.replace('#include <skinning_vertex>',
      '#include <skinning_vertex>\n vRest = position; vFigure = transformed;');
    const weave = kind === 'twill'
      ? `float q = (vRest.x + vRest.z * .8 + vRest.y) * 1150.;
         diffuseColor.rgb *= 1. + .07 * sin(q) * smoothstep(.06, .25, fwidth(q)) * (1. - smoothstep(.5, 1.5, fwidth(q)));`
      : kind === 'linen'
        ? `vec2 q = vRest.xy * vec2(1500., 1500.);
           vec2 f = 1. - smoothstep(vec2(.7), vec2(2.6), fwidth(q));
           diffuseColor.rgb *= 1. + .1 * sin(q.x) * f.x + .1 * sin(q.y) * f.y;` : '';
    shader.fragmentShader = 'uniform float uCut, uDusk; uniform vec3 uLining; varying vec3 vRest, vFigure;\n'
      + shader.fragmentShader
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vFigure.y > uCut) discard;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          ${weave}
          ${lining !== undefined ? 'if (!gl_FrontFacing) diffuseColor.rgb = uLining;' : ''}`)
        .replace('#include <opaque_fragment>', `
          float graze = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.7);
          vec3 sky = mix(vec3(.3, .36, .56), vec3(1., .63, .29), .5 + normal.x * .45);
          outgoingLight += sky * graze * ${edge.toFixed(3)} * (.42 + .75 * uDusk) + diffuseColor.rgb * uDusk * .13;
          outgoingLight += vec3(1.6, 1., .46) * exp(-abs(uCut - vFigure.y) * 85.) * step(uCut, 1.95);
          #include <opaque_fragment>`);
  };
  return material;
}

// ---------------------------------------------------------------- attitudes

// bow, lean, twist, hip | mirror yaw, pitch, roll | A palm, fingers, palm normal, curl, pointing
// | B palm, fingers, palm normal, curl | hand on door, hand on rim
const attitudes: Record<Mood, number[]> = {
  idle: [.2, -.17, .04, -.045, .02, .04, -.05, -.468, 1.3, .16, -1, .1, .02, .05, 0, -1, .62, 0,
    .405, 1.12, .19, .84, .1, .5, -.12, 1, .12, .2, 1, 0],
  listening: [.36, .05, .02, .02, 0, .1, .2, -.05, 1.0, -.205, .86, .1, -.12, 0, .2, -1, .45, 0,
    .35, 1.05, .25, .8, .05, .6, -.1, 1, .1, .32, 0, 0],
  thinking: [.03, .035, -.1, .02, -.08, -.2, 0, -.2, 1.5, .14, .5, .85, -.1, .6, -.4, -.5, .42, .5,
    .28, 1.05, .27, .3, .1, .9, -.3, 1, 0, .4, 0, 1],
  speaking: [.1, -.05, .06, -.015, .03, .02, .03, -.27, .9, .13, -.12, -.93, .32, .9, 0, .2, .4, 0,
    .36, 1.23, .3, .66, .36, .62, -.3, .9, .16, .1, 0, 0],
  'needs-you': [.08, .07, -.06, .03, -.12, .05, -.08, -.425, 1.4, .24, -.12, 1, .06, .25, .05, 1, 1.35, 1,
    .1, 1.09, .265, -.86, .06, .4, 0, 1, .1, .35, 0, 0],
  approved: [.12, 0, 0, 0, 0, .12, 0, -.25, .87, .05, -.06, -1, .16, 1, 0, .1, .4, 0,
    .2, 1.27, .29, -.3, .72, .5, -.5, .35, .7, 1.5, 0, 0],
  unbound: [.03, 0, 0, 0, 0, .04, 0, -.24, .86, .03, -.05, -1, .12, 1, 0, .1, .35, 0,
    .16, 1.08, .26, -.5, .06, .8, 0, 1, .1, .35, 0, 0],
};
const N = attitudes.idle.length;

export function create(): Candidate {
  const root = new Group(), figure = new Group();
  root.add(figure);
  const uniforms = shared();

  // ---------------------------------------------------------------- skeleton
  const bones: Bone[] = [], rest: Vector3[] = [];
  function bone(parent: Bone | undefined, x: number, y: number, z: number) {
    const b = new Bone(), at = v3(x, y, z);
    b.position.copy(at);
    if (parent) {
      b.position.sub(rest[bones.indexOf(parent)]);
      parent.add(b);
    } else figure.add(b);
    bones.push(b);
    rest.push(at);
    return b;
  }
  const id = (b: Bone) => bones.indexOf(b);
  const HIP = .95, SHOULDER = v3(.16, 1.386, -.004), UPPER = .29, FORE = .27, THIGH = .43, SHIN = .405;
  const hips = bone(undefined, 0, HIP, 0), spine = bone(hips, 0, 1.03, 0), chest = bone(spine, 0, 1.19, 0);
  const neck = bone(chest, 0, 1.528, .004);
  const tails = [-1, 1].map((s) => bone(hips, s * .1, .96, -.03));
  const legs = [-1, 1].map((s) => {
    const thigh = bone(hips, s * .08, .92, 0), shin = bone(thigh, s * .08, .92 - THIGH, 0);
    return { s, thigh, shin, foot: bone(shin, s * .08, .92 - THIGH - SHIN, 0) };
  });
  const arms = [-1, 1].map((s) => {
    const x = s * SHOULDER.x, y = SHOULDER.y, z = SHOULDER.z;
    const upper = bone(chest, x, y, z), fore = bone(upper, x, y - UPPER, z), hand = bone(fore, x, y - UPPER - FORE, z);
    const w = y - UPPER - FORE;
    const fingers = [.0295, .0098, -.0098, -.0285].map((dz, i) => {
      const length = [.081, .09, .083, .066][i], top = w - .09 + [.002, 0, .002, .007][i];
      const a = bone(hand, x, top, z + dz), b = bone(a, x, top - length * .44, z + dz);
      return { bones: [a, b, bone(b, x, top - length * .75, z + dz)], length, wide: i === 3 ? .0074 : .0085 };
    });
    const ta = bone(hand, x - s * .008, w - .026, z + .026);
    const tb = bone(ta, x - s * .008, w - .062, z + .026), tc = bone(tb, x - s * .008, w - .094, z + .026);
    return { s, upper, fore, hand, fingers, thumb: [ta, tb, tc] };
  });

  // ---------------------------------------------------------------- pattern pieces, gathered by cloth
  type Weigh = (x: number, y: number, z: number) => number[];
  const bolt = { coat: [], trouser: [], linen: [], graphite: [], brass: [], shoe: [] } as Record<string, BufferGeometry[]>;
  function sew(to: keyof typeof bolt, g: BufferGeometry, weigh: Weigh | Bone) {
    const p = g.getAttribute('position'), index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4);
    const fixed = weigh instanceof Bone ? [id(weigh), 1] : undefined;
    for (let i = 0; i < p.count; i++) {
      const w = fixed ?? (weigh as Weigh)(p.getX(i), p.getY(i), p.getZ(i));
      for (let k = 0; k < w.length; k += 2) {
        index[i * 4 + k / 2] = w[k];
        weight[i * 4 + k / 2] = w[k + 1];
      }
    }
    g.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
    bolt[to].push(g);
  }
  const [iHips, iSpine, iChest] = [hips, spine, chest].map(id), [iLeft, iRight] = tails.map(id);
  const torso: Weigh = (x, y) => {
    if (y > 1.03) {
      const k = smooth(y, 1.05, 1.27);
      const low = 1 - smooth(y, .98, 1.12);
      return [iSpine, (1 - k) * (1 - low), iChest, k * (1 - low), iHips, low];
    }
    const low = 1 - smooth(y, .98, 1.12), fall = smooth(.97 - y, 0, .2), side = smooth(x, -.07, .07);
    return [iSpine, (1 - low) * (1 - fall), iHips, low * (1 - fall), iLeft, fall * (1 - side), iRight, fall * side];
  };

  // The frock: double breasted to the waist, then cut away to the knee.
  const HEM = .555, NAPE = 1.482, WAIST = 1.075;
  const form = stations([
    [HEM, .212, .176, -.034], [.68, .203, .164, -.026], [.82, .189, .146, -.014], [.93, .172, .131, -.006],
    [1.01, .144, .117, -.002], [1.085, .127, .102, -.003], [1.18, .144, .112, .002], [1.29, .173, .121, .006],
    [1.37, .194, .110, .001], [1.415, .197, .092, -.006], [1.438, .182, .078, -.01], [1.455, .13, .069, -.012], [1.469, .088, .063, -.013],
    [NAPE, .064, .057, -.013],
  ]);
  function onCoat(a: number, y: number, p: Vector3, out = 0) {
    const fall = limit((.95 - y) / (.95 - HEM));
    const pleat = 1 + fall * (.034 * cos(5 * a + .6) + .012 * sin(11 * a));
    const flat = 1 - .05 * bell((y - 1.29) / .09) * bell(sin(a) / .3) * Math.max(0, cos(a));
    const w = form(y, 1) * pleat + out, d = form(y, 2) * pleat * flat + out;
    p.set(sin(a) * w, y, form(y, 3) + cos(a) * d);
    // Cloth gathers at the closed waist and falls into a centre vent behind.
    p.z += .0024 * cos(88 * y + 30 * p.x) * bell((y - 1.075) / .05);
    p.z += .02 * fall * bell((a - pi) / .13);
    p.y -= .012 * bell((y - 1.44) / .03) * smooth(Math.abs(p.x), .07, .18);
    // Room for the thigh inside the front panels.
    p.z += .034 * limit((1.0 - y) / .16) * Math.max(0, cos(a)) ** .7;
    return p;
  }
  const over = (y: number) => mix(-.34, 1.12, smooth(WAIST - y, .0, .62) ** .72);
  const under = (y: number) => mix(.2, -1.02, smooth(WAIST - y, .0, .6) ** .72);
  const coatAt = (u: number, y: number, p: Vector3, out = 0) => {
    const a = mix(over(y), 2 * pi + under(y), u);
    return onCoat(a, y, p, .0045 * (1 - smooth(u, .06, .2)) + out);
  };
  const height = (v: number) => mix(HEM, NAPE, v);
  sew('coat', sheet(96, 72, (u, v, p) => coatAt(u, height(v), p)), torso);
  const run = (n: number, at: (k: number, p: Vector3) => void) =>
    Array.from({ length: n + 1 }, (_, i) => { const p = new Vector3(); at(i / n, p); return p; });
  // A rolled edge gives the cut its thickness. A gold thread is laid just inside it.
  for (const u of [0, 1]) {
    sew('coat', tube(run(44, (k, p) => coatAt(u, height(k * .985), p)), .0031), torso);
    sew('brass', tube(run(44, (k, p) => coatAt(u ? .985 : .015, height(k * .97), p, .0016)), .00085, 5), torso);
  }
  sew('coat', tube(run(72, (k, p) => coatAt(k, HEM, p)), .0033, 6, 144), torso);
  // Princess seams, vent and a breast welt.
  for (const [a, b, lo, hi] of [[.72, .62, .9, 1.39], [-.72, -.62, .9, 1.39], [pi - .5, pi - .62, .7, 1.42],
    [pi + .5, pi + .62, .7, 1.42], [pi, pi, .57, 1.46]]) {
    sew('coat', tube(run(26, (k, p) => onCoat(mix(a, b, k), mix(lo, hi, k), p, .0009)), .0014, 5), torso);
  }
  sew('coat', tube(run(6, (k, p) => onCoat(mix(.5, .84, k), 1.318 + k * .009, p, .001)), .0036, 6), torso);
  for (const [a, y] of [[-.37, 1.225], [.37, 1.225], [-.33, 1.135], [.33, 1.135]]) {
    const at = onCoat(a, y, new Vector3(), .0065), normal = v3(sin(a), 0, cos(a) * 1.3).normalize();
    const button = new LatheGeometry([[0, .0052], [.005, .0049], [.0082, .0058], [.0105, .0046], [.0112, .0015], [.0102, 0]]
      .reverse().map(([x, z]) => new Vector2(x, z)), 22);
    button.applyQuaternion(new Quaternion().setFromUnitVectors(UP, normal)).translate(at.x, at.y, at.z);
    sew('brass', button, torso);
  }
  // Stand collar with an open throat, lined in brass.
  const collar = (u: number, v: number, p: Vector3, inside = 0) => {
    const a = mix(.17 + .13 * v, 2 * pi - .17 - .13 * v, u), front = Math.max(0, cos(a)) ** 2;
    const r = .067 + .006 * v - inside;
    p.set(sin(a) * r, 1.462 + .05 * v - .017 * front * (1 - .4 * v), -.012 + cos(a) * (r + .003) + .008 * front * (1 - v));
  };
  sew('coat', sheet(56, 8, (u, v, p) => collar(u, v, p)), chest);
  sew('coat', tube(run(40, (k, p) => collar(k, 1, p)), .0026), chest);
  sew('brass', tube(run(40, (k, p) => collar(k, .97, p, .006)), .0016), chest);
  for (const u of [0, 1]) sew('coat', tube(run(8, (k, p) => collar(u, k, p)), .0026), chest);

  // Sleeves: a roped head, soft breaks at the elbow, linen showing at the wrist.
  for (const { s, upper, fore } of arms) {
    const { y: top, z } = SHOULDER, x = s * SHOULDER.x, elbow = top - UPPER, wrist = elbow - FORE;
    const rows: Section[] = [[wrist + .024, .0385, .0405], [wrist + .028, .0425, .0445], [wrist + .036, .043, .045],
      [wrist + .11, .0445, .047], [elbow - .05, .0475, .051], [elbow, .0495, .0535], [elbow + .06, .0515, .056],
      [elbow + .17, .0545, .062], [top - .035, .054, .065], [top - .004, .051, .062], [top + .022, .041, .051],
      [top + .036, .024, .031], [top + .041, 0, 0]];
    const iU = id(upper), iF = id(fore);
    const sleeve: Weigh = (_x, y) => {
      const k = smooth(y, elbow - .055, elbow + .055), root = .35 * smooth(y, top - .02, top + .035);
      return [iF, 1 - k, iU, k * (1 - root), iChest, k * root];
    };
    sew('coat', cut(rows.map(([y, w, d]) => [y, w, d, z, x] as Section), (p, a) => {
      const fold = bell((p.y - elbow) / .062);
      const r = 1 + .05 * fold * sin(104 * p.y + 1.6 * cos(a)) * (.55 + .45 * cos(a)) + .012 * sin(46 * p.y + 2 * a);
      p.x = x + (p.x - x) * r;
      p.z = z + (p.z - z) * r;
    }, 28, 4), sleeve);
    sew('linen', cut([[wrist + .012, .034, .036, z, x], [wrist + .0135, .0375, .0395, z, x], [wrist + .036, .038, .04, z, x]],
      undefined, 28, 2), fore);
    sew('brass', cut([[wrist + .017, .0374, .0394, z, x], [wrist + .0185, .0388, .0408, z, x], [wrist + .02, .0374, .0394, z, x]],
      undefined, 28, 1), fore);
    for (const dy of [.047, .063]) {
      sew('brass', new SphereGeometry(.0042, 10, 7).translate(x + s * .0435, wrist + dy, z - .012), fore);
    }
  }

  // Trousers: high waist, pressed crease, a single break over the shoe.
  sew('trouser', cut([[.84, 0, 0], [.85, .06, .045], [.885, .125, .088], [.94, .152, .108], [1.02, .134, .101], [1.1, .124, .094], [1.115, .11, .08]],
    undefined, 40, 3), hips);
  for (const { s, thigh, shin } of legs) {
    const knee = .92 - THIGH, iT = id(thigh), iS = id(shin), x = s * .08;
    const rows: Section[] = [[.066, .042, .057, .008], [.074, .0455, .061, .008], [.12, .0455, .06, .005], [.28, .049, .063, -.004],
      [knee - .06, .0525, .064, -.001], [knee, .0545, .066, .003], [knee + .07, .059, .07, .002], [.7, .069, .081, 0], [.82, .079, .092, -.003],
      [.9, .079, .097, -.004], [.945, .06, .075, -.003], [.96, 0, 0]];
    sew('trouser', cut(rows.map(([y, w, d, z]) => [y, w, d, z ?? 0, x] as Section), (p, a) => {
      const c = cos(a);
      p.z += (c > 0 ? .0065 : -.004) * bell(sin(a) / .13) * smooth(p.y, .06, .12);
      p.z += .0032 * bell((p.y - knee) / .05) * sin(120 * p.y + 2 * a) + .003 * bell((p.y - .105) / .03) * sin(150 * p.y + a);
      p.x += .0025 * bell((p.y - .13) / .05) * sin(96 * p.y + 3 * a);
    }, 32, 3), (_x, y) => {
      const k = smooth(y, knee - .06, knee + .06), h = .55 * smooth(y, .86, .95);
      return [iS, 1 - k, iT, k * (1 - h), iHips, k * h];
    });
  }

  // Oxfords, drawn along the last from heel to toe.
  const last = stations([[-.072, .012, .05], [-.066, .025, .066], [-.04, .0325, .082], [0, .032, .084], [.04, .035, .073], [.085, .0425, .055],
    [.125, .0445, .043], [.16, .039, .036], [.184, .027, .029], [.196, .012, .019]]);
  for (const { s, foot } of legs) {
    const x = s * .08, ground = .012;
    const upperAt = (u: number, l: number, p: Vector3, out = 0) => {
      const a = pi * u, w = last(l, 1) + out, h = last(l, 2) + out;
      const c = cos(a), q = Math.abs(c) ** .72 * Math.sign(c);
      p.set(x + q * w + s * .006 * smooth(l, .05, .19), ground + h * sin(a) ** .85, l);
    };
    const upperPatch = sheet(26, 44, (u, v, p) => upperAt(1 - u, mix(-.072, .196, v), p));
    // The patch runs along z, so turn its faces outward.
    const faces = upperPatch.index!.array;
    for (let i = 0; i < faces.length; i += 3) [faces[i], faces[i + 1]] = [faces[i + 1], faces[i]];
    upperPatch.computeVertexNormals();
    sew('shoe', upperPatch, foot);
    const outline = Array.from({ length: 48 }, (_, i) => {
      const a = i / 48 * 2 * pi, l = .062 + .139 * cos(a);
      return new Vector2(x + Math.sign(sin(a)) * (last(limit((l + .072) / .268) * .268 - .072, 1) + .0035)
        * Math.min(1, Math.abs(sin(a)) * 3.2) + s * .006 * smooth(l, .05, .19), -l);
    });
    const sole = new ExtrudeGeometry(new Shape(outline), { depth: .009, bevelEnabled: true, bevelSize: .0015, bevelThickness: .0015, bevelSegments: 2 });
    sole.rotateX(-pi / 2).translate(0, .0035, 0);
    const n = sole.getAttribute('position').count;
    sole.setIndex(Array.from({ length: n }, (_, i) => i));
    sew('shoe', sole, foot);
    sew('shoe', tube(run(18, (k, p) => upperAt(mix(.03, .97, k), .143 - .012 * sin(pi * k), p, .0004)), .0014, 5), foot);
    for (let i = 0; i < 4; i++) {
      sew('shoe', tube(run(6, (k, p) => upperAt(mix(.38, .62, k), .032 + i * .0135, p, .002)), .0019, 5), foot);
    }
    sew('graphite', cut([[.06, .027, .031, .0, x], [.1, .025, .029, 0, x], [.15, .027, .031, 0, x]], undefined, 20, 2), foot);
  }

  // Graphite hands. Every phalanx is its own shell around a brass pin.
  const phalanx = (x: number, y: number, z: number, length: number, r: number, tip: boolean) =>
    cut((tip
      ? [[-length, 0, 0], [-length + .0016, r * .42, r * .42], [-length * .78, r * .8, r * .78], [-length * .34, r * .92, r * .9], [-.0035, r * .84, r * .84], [-.001, r * .5, r * .5]]
      : [[-length + .001, r * .5, r * .5], [-length + .004, r * .86, r * .86], [-length * .5, r * .93, r * .9], [-.005, r * 1.02, r], [-.001, r * .6, r * .6]]
    ).map(([dy, w, d]) => [y + dy, w, d, z, x] as Section), undefined, 12, 3);
  for (const { s, hand, fingers, thumb } of arms) {
    const w = rest[id(hand)], { x, y, z } = w;
    sew('graphite', cut([[y - .012, .0215, .0235, z, x], [y + .004, .0225, .0245, z, x], [y + .03, .024, .026, z, x]], undefined, 22, 2), hand);
    sew('graphite', cut([[y - .095, 0, 0, z, x], [y - .093, .0095, .034, z, x], [y - .084, .0125, .039, z, x], [y - .055, .0145, .0405, z, x],
      [y - .026, .016, .034, z, x], [y - .01, .0165, .025, z, x], [y - .003, .012, .018, z, x]] as Section[], (p) => {
      // Hollow the palm and raise the tendons over the back.
      const inside = (p.x - x) * -s;
      if (inside > 0) p.x += s * .0042 * bell((p.z - z) / .02) * bell((p.y - y + .055) / .026);
      else p.x += s * .0015 * cos((p.z - z) * 320) * bell((p.y - y + .062) / .03);
    }, 32, 4), hand);
    sew('brass', cut([[y - .0175, .0165, .0262, z, x], [y - .015, .0182, .0278, z, x], [y - .0125, .0165, .0262, z, x]] as Section[], undefined, 24, 1), hand);
    for (const finger of fingers) {
      const spans = [.44, .31, .25];
      finger.bones.forEach((b, i) => {
        const at = rest[id(b)];
        sew('graphite', phalanx(at.x, at.y, at.z, finger.length * spans[i], finger.wide * (1 - i * .09), i === 2), b);
        const pin = new SphereGeometry(finger.wide * (.74 - i * .05), 10, 7);
        pin.scale(.9, .9, 1.16).translate(at.x, at.y, at.z);
        sew('brass', pin, b);
      });
    }
    thumb.forEach((b, i) => {
      const at = rest[id(b)];
      sew('graphite', phalanx(at.x, at.y, at.z, [.038, .033, .029][i], [.0128, .0104, .0094][i], i === 2), b);
      sew('brass', new SphereGeometry([.0098, .0082, .0072][i], 10, 7).translate(at.x, at.y, at.z), b);
    });
  }

  // Neck: a turned graphite column between two slender rods, ending in a ball joint.
  sew('graphite', cut([[1.41, .034, .034, -.01], [1.47, .03, .03, -.01], [1.486, .021, .021, -.008], [1.507, .019, .019, -.004], [1.516, .012, .012, 0]],
    undefined, 28, 3), chest);
  for (const s of [-1, 1]) {
    sew('brass', tube([v3(s * .034, 1.44, .012), v3(s * .032, 1.48, .013), v3(s * .016, 1.52, .008)], .0034, 8, 12), chest);
  }
  sew('brass', new SphereGeometry(.0165, 22, 14).translate(0, 1.528, .004), neck);

  // The mirror: a turned bezel, a fluted shell behind it and one swan-necked stay.
  const GLASS = v3(0, .116, .038), CENTRE = GLASS.clone().add(rest[id(neck)]);
  const turn = (points: number[][]) => new LatheGeometry(points.map(([r, z]) => new Vector2(r, z)), 96).rotateX(pi / 2).translate(CENTRE.x, CENTRE.y, CENTRE.z);
  sew('brass', turn([[.1265, .001], [.1262, .0075], [.128, .0105], [.1315, .0108], [.1352, .0085], [.1372, .003], [.1372, -.008], [.1355, -.0125], [.131, -.014]].reverse()), neck);
  sew('graphite', sheet(144, 18, (u, v, p) => {
    // Flutes open like a shell from the joint towards the rim.
    const a = 2 * pi * u, r = .133 * (1 - v), k = r / .133;
    const flute = .0022 * cos(a * 24) * smooth(k, .3, .62) * (1 - smooth(k, .88, 1));
    p.set(CENTRE.x + r * sin(a), CENTRE.y + r * cos(a), CENTRE.z - .011 - .034 * Math.sqrt(Math.max(0, 1 - k * k)) - flute);
  }), neck);
  sew('brass', tube([v3(0, 1.532, 0), v3(0, 1.55, -.026), v3(0, 1.59, -.036), v3(0, 1.625, -.026), v3(0, CENTRE.y, CENTRE.z - .046)], .0068, 10, 28), neck);
  sew('brass', new SphereGeometry(.019, 22, 12).scale(1, 1, .5).translate(CENTRE.x, CENTRE.y, CENTRE.z - .047), neck);

  figure.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);
  const cloth: Record<string, Material> = {
    coat: dress(finish(0x282931, .8), uniforms, 'twill', .42, 0x6b3a22),
    trouser: dress(finish(0x202127, .8), uniforms, 'twill', .34),
    linen: dress(finish(0xe6d8bd, .9), uniforms, 'linen', .16),
    graphite: dress(finish(0x5c5e64, .36, .62), uniforms, 'plain', .34),
    brass: dress(finish(TONE.gilt, .27, .82, TONE.brass, .13), uniforms, 'plain', .5),
    shoe: dress(finish(0x15141a, .17, .12), uniforms, 'plain', .3),
  };
  for (const [name, pieces] of Object.entries(bolt)) {
    const mesh = new SkinnedMesh(mergeGeometries(pieces), cloth[name]);
    for (const piece of pieces) piece.dispose();
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    figure.add(mesh);
    mesh.bind(skeleton);
  }

  const glass = mirrorGlass(), u = glass.uniforms;
  const lens = new Mesh(sheet(64, 14, (a, v, p) => {
    const r = .1268 * (1 - v), t = -2 * pi * a;
    p.set(r * sin(t), r * cos(t), .023 * (1 - (r / .1268) ** 2));
  }), glass);
  lens.position.copy(GLASS);
  const halo = glow(TONE.light, .5, .16);
  halo.position.set(0, GLASS.y, GLASS.z - .07);
  neck.add(lens, halo);

  // ---------------------------------------------------------------- the linen, draped over the forearm each frame
  const ACROSS = 22, DROP = 44;
  const plies = [
    { from: .06, to: .95, front: .3, back: .33, r: .0575, phase: 0 },
    { from: .22, to: .93, front: .385, back: .25, r: .0525, phase: 1.9 },
  ];
  const linen = mergeGeometries(plies.map(() => sheet(ACROSS, DROP, (a, b, p) => p.set(a, b, 0))));
  const linenAt = linen.getAttribute('position') as BufferAttribute;
  linenAt.setUsage(DynamicDrawUsage);
  (linen.getAttribute('normal') as BufferAttribute).setUsage(DynamicDrawUsage);
  const napkin = finish(0xe9dcc3, .92);
  dress(napkin, uniforms, 'plain', .12, 0xd3c3a4);
  const towel = new Mesh(linen, napkin);
  towel.frustumCulled = false;
  towel.castShadow = towel.receiveShadow = true;
  figure.add(towel);
  const along = v3(1, 0, 0), across = v3(0, 0, 1), spot = new Vector3();
  function drape(elbow: Vector3, wrist: Vector3, swing: number, slide: number, t: number) {
    spot.subVectors(wrist, elbow).setY(0);
    if (spot.lengthSq() > .0016) along.copy(spot).normalize();
    across.crossVectors(along, UP);
    let k = 0;
    for (const { from, to, front, back, r, phase } of plies) {
      const total = front + back;
      for (let j = 0; j <= DROP; j++) {
        const d = -front + total * j / DROP, s = Math.sign(d), q = Math.abs(d);
        const bend = Math.min(q / r, pi / 2), fall = Math.max(0, q - r * pi / 2);
        const depth = limit(fall / .22), hem = smooth(fall, .0, .3);
        for (let i = 0; i <= ACROSS; i++) {
          const a = i / ACROSS, c = mix(from, to, a) + slide - (a - .5) * .03 * depth;
          spot.lerpVectors(elbow, wrist, c);
          const fold = (.0125 * sin(a * 11.5 + phase + s * 1.1) + .004 * sin(a * 23 + phase * 2 + .5 * t)) * depth;
          spot.addScaledVector(across, s * r * sin(bend) + fold + s * .02 * depth + swing * hem * (1 + .3 * a));
          spot.y += r * cos(bend) - fall + .004 * sin(a * 9 + phase) * depth;
          linenAt.setXYZ(k++, spot.x, spot.y, spot.z);
        }
      }
    }
    linenAt.needsUpdate = true;
    linen.computeVertexNormals();
  }

  // ---------------------------------------------------------------- the lift: six telescoping leaves to a side
  const LEAVES = 6, WIDE = 16 * pi / 180, TALL = 1.79, TRACK = .548, STOWED = 84 * pi / 180;
  const half = .0755, slit = .021;
  const panel = new Shape([new Vector2(-half, 0), new Vector2(half, 0), new Vector2(half, TALL), new Vector2(-half, TALL)]);
  // The window in each leaf is one tall arch. Stacked leaves line their arches up.
  const opening = new Path();
  opening.moveTo(-slit, 1.0).lineTo(-slit, 1.55).absarc(0, 1.55, slit, pi, 0, true).lineTo(slit, 1.0).lineTo(-slit, 1.0);
  panel.holes.push(opening);
  const leafShape = new ExtrudeGeometry(panel, { depth: .0026, bevelEnabled: true, bevelSize: .0011, bevelThickness: .0011, bevelSegments: 1, curveSegments: 18 });
  const brushed = finish(0xc99e60, .29, .86, 0x8a5a26, .09);
  brushed.customProgramCacheKey = () => 'valet-lift';
  brushed.onBeforeCompile = (shader) => {
    shader.uniforms.uDusk = uniforms.uDusk;
    shader.vertexShader = 'attribute float aSlot; varying float vSlot; varying vec3 vLeaf;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLeaf = position; vSlot = aSlot;');
    shader.fragmentShader = 'varying vec3 vLeaf; varying float vSlot; uniform float uDusk;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float grain = fract(sin(floor(vLeaf.x * 1900.) * 91.7) * 4375.5);
        float fine = 1. - smoothstep(.4, 1.6, fwidth(vLeaf.x * 1900.));
        roughnessFactor += .12 * (grain - .5) * fine;
        diffuseColor.rgb *= 1. + .16 * (grain - .5) * fine;
        float inset = min(.0755 - abs(vLeaf.x), min(vLeaf.y, 1.79 - vLeaf.y));
        diffuseColor.rgb *= 1. - .55 * exp(-pow((inset - .011) / .0016, 2.));
        // Walnut marquetry inside one great arch, with two gold inlays following it.
        vec2 door = vec2(vSlot + vLeaf.x, vLeaf.y);
        float span = door.y < .98 ? abs(door.x) - .66 : length(door - vec2(0., .98)) - .66;
        float wood = smoothstep(.0015, -.0015, max(span + .035, .13 - door.y)) * smoothstep(.0035, .0055, inset);
        float figureLine = .5 + .5 * sin(vLeaf.x * 520. + 7. * sin(door.y * 5. + vSlot * 31.) + 2. * sin(door.y * 23. + vSlot * 9.));
        float frame = length(max(abs(vec2(vLeaf.x, vLeaf.y - clamp(vLeaf.y, 1.0, 1.55))) - 0., 0.)) - .0265;
        wood *= smoothstep(-.001, .001, frame);
        vec3 walnut = mix(vec3(.052, .02, .009), vec3(.115, .046, .02), figureLine * .6 * (1. - smoothstep(.5, 1.8, fwidth(vLeaf.x * 520.))) + .4 * fract(vSlot * 17.3));
        diffuseColor.rgb = mix(diffuseColor.rgb, walnut, wood);
        roughnessFactor = mix(roughnessFactor, .42, wood);
        float inlaid = exp(-pow((span + .017) / .0022, 2.)) + .8 * exp(-pow((span + .1) / .0016, 2.)) + .6 * exp(-pow((span + .19) / .0013, 2.));
        inlaid *= step(.13, door.y) * smoothstep(.001, .003, inset) * step(0., frame);`)
      // Rolled brass is never optically flat: bow each leaf so it carries a full vertical highlight.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normal + vec3(vLeaf.x * 7.5, (vLeaf.y - .9) * .22, 0.) * step(abs(vLeaf.x), .0752));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 1. - wood;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.), wood) + vec3(1., .6, .24) * inlaid * (.75 + .3 * uDusk);')
      .replace('#include <opaque_fragment>', `
        float graze = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.2);
        outgoingLight += vec3(1., .62, .27) * graze * (.1 + .3 * uDusk) + diffuseColor.rgb * uDusk * .1;
        #include <opaque_fragment>`);
  };
  const leaves = new InstancedMesh(leafShape, brushed, LEAVES * 2);
  leafShape.setAttribute('aSlot', new InstancedBufferAttribute(new Float32Array(Array.from({ length: LEAVES * 2 },
    (_, i) => (i < LEAVES ? -1 : 1) * (i % LEAVES + .5) * .1535)), 1));
  leaves.frustumCulled = false;
  leaves.castShadow = leaves.receiveShadow = true;
  leaves.instanceMatrix.setUsage(DynamicDrawUsage);
  const beamShape = new ExtrudeGeometry(new Shape([new Vector2(-.0011, .02), new Vector2(.0011, .02), new Vector2(.0011, TALL - .02), new Vector2(-.0011, TALL - .02)]),
    { depth: .0055, bevelEnabled: false });
  const beamInk = ink(TONE.light);
  const beams = new InstancedMesh(beamShape, beamInk, 2);
  beams.frustumCulled = false;
  beams.instanceMatrix.setUsage(DynamicDrawUsage);
  // The sill is a grooved threshold on the same arc.
  const groove = [[.503, .0], [.505, .006], [.514, .007], [.516, .003], [.523, .003], [.525, .007], [.54, .007], [.542, .003], [.549, .003], [.551, .007], [.559, .006], [.561, 0]];
  const sill = new Mesh(new LatheGeometry(groove.map(([r, y]) => new Vector2(r, y)).reverse(), 72, -STOWED - .17, 2 * STOWED + .34), cloth.brass.clone());
  dress(sill.material as MeshStandardMaterial, uniforms, 'plain', .3);
  sill.material.side = DoubleSide;
  sill.receiveShadow = true;
  const inlay = new Mesh(new LatheGeometry([new Vector2(.5345, .0074), new Vector2(.5315, .0074)], 72, -STOWED - .1, 2 * STOWED + .2), ink(TONE.light));
  inlay.material.side = DoubleSide;
  const threshold = new Group();
  threshold.add(sill, inlay);
  root.add(leaves, beams, threshold);

  const stamp = new Object3D();
  stamp.rotation.order = 'YXZ';
  function slideDoors(open: number, tall: number) {
    leaves.visible = beams.visible = threshold.visible = tall > .012;
    threshold.scale.set(.35 + .65 * tall, 1, .35 + .65 * tall);
    let i = 0;
    for (const s of [-1, 1]) for (let k = 0; k < LEAVES; k++) {
      // The leading leaf travels furthest and draws the others after it.
      const a = mix((k + .5) * WIDE, STOWED + (k - 2.5) * .006, open), r = TRACK - .0072 * (LEAVES - 1 - k);
      stamp.position.set(s * sin(a) * r, .006, cos(a) * r);
      stamp.rotation.y = s * a;
      stamp.scale.set(1, Math.max(.001, tall), 1);
      stamp.updateMatrix();
      leaves.setMatrixAt(i++, stamp.matrix);
      if (k) continue;
      stamp.translateX(-s * (half + .0014));
      stamp.updateMatrix();
      beams.setMatrixAt(s > 0 ? 1 : 0, stamp.matrix);
    }
    leaves.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- signals
  const amber = light(.017, TONE.amber), mint = light(.0135, TONE.mint);
  amber.signal(1, 0);
  mint.signal(0, 1);
  figure.add(amber, mint);
  const spill = glow(TONE.mint, .3, 0);
  figure.add(spill);

  // ---------------------------------------------------------------- two-bone solver, in the space of the parent bone
  const trunk = new Matrix4(), pelvis = new Matrix4(), crown = new Matrix4(), back = new Matrix4(), basis = new Matrix4();
  const goal = new Vector3(), dir = new Vector3(), pole = new Vector3(), first = new Vector3(), second = new Vector3();
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), joint = new Vector3(), end = new Vector3();
  const qa = new Quaternion(), qb = new Quaternion(), qc = new Quaternion();
  const elbowAt = [new Vector3(), new Vector3()], wristAt = [new Vector3(), new Vector3()];
  function frameOf(down: Vector3, hinge: Vector3, out: Quaternion) {
    Y.copy(down).negate();
    X.copy(hinge).addScaledVector(Y, -hinge.dot(Y)).normalize();
    Z.crossVectors(X, Y);
    out.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
  }
  const hinge = new Vector3();
  /** Leaves the lower bone's orientation in qb, so a hand or foot can be set against it. */
  function reach(a: Bone, b: Bone, l1: number, l2: number, knee: boolean) {
    dir.subVectors(goal, a.position);
    const d = MathUtils.clamp(dir.length(), .13, (l1 + l2) * .996);
    dir.normalize();
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    joint.copy(a.position).addScaledVector(dir, x).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - x * x)));
    end.copy(a.position).addScaledVector(dir, d);
    first.subVectors(joint, a.position).normalize();
    second.subVectors(end, joint).normalize();
    if (knee) hinge.crossVectors(first, second); else hinge.crossVectors(second, first);
    hinge.normalize();
    frameOf(first, hinge, qa);
    frameOf(second, hinge, qb);
    a.quaternion.copy(qa);
    b.quaternion.copy(qa).invert().multiply(qb);
  }

  const palm = new Vector3(), point = new Vector3(), face = new Vector3();
  function place(i: number, curl: number, pointing: number, spread: number) {
    const { s, upper, fore, hand, fingers, thumb } = arms[i];
    point.normalize();
    face.addScaledVector(point, -face.dot(point)).normalize();
    goal.copy(palm).addScaledVector(point, -.055).applyMatrix4(back);
    // Elbows rest low and slightly behind, never flared.
    // The linen arm tucks its elbow in as the hand is offered out.
    pole.set(s * mix(.5, i ? -.75 : .5, smooth(Math.abs(palm.x), .2, .38)), -.8, -.5).transformDirection(back);
    reach(upper, fore, UPPER, FORE, false);
    elbowAt[i].copy(joint).applyMatrix4(trunk);
    wristAt[i].copy(end).applyMatrix4(trunk);
    first.copy(point).transformDirection(back);
    hinge.copy(face).transformDirection(back).multiplyScalar(-s);
    frameOf(first, hinge, qc);
    hand.quaternion.copy(qb).invert().multiply(qc);
    fingers.forEach((finger, n) => {
      const c = n === 0 ? curl * (1 - pointing) + .04 : curl * (1 + .07 * n);
      finger.bones[0].rotation.set((n - 1.4) * -.075 * spread, 0, -s * c * .72);
      finger.bones[1].rotation.z = -s * (c * .98 + .05);
      finger.bones[2].rotation.z = -s * (c * .62 + .03);
    });
    const c = Math.min(1.1, curl);
    thumb[0].rotation.set(-.78 + .36 * c, 0, -s * (.25 + .52 * c));
    thumb[1].rotation.set(.2 + .1 * c, 0, -s * .3 * c);
    thumb[2].rotation.set(.12 + .1 * c, 0, -s * .38 * c);
  }

  // ---------------------------------------------------------------- performance
  const pose = new Float32Array(N);
  const followers = Array.from({ length: N }, () => new Follow(0, .13));
  const doors = new Follow(1, .2), stand = new Follow(1, .16), facing = new Follow(0, .2), pace = new Follow(0, .1);
  const swing = new Spring(0, 60, 6.5), tail = new Spring(0, 70, 9), search = new Follow(0, .16);
  const lastWrist = new Vector3();
  let settled = false, walk = 0, phase = 0, previous: Mood = 'idle';

  return {
    root,
    update(f) {
      const { weight: w } = f, live = !f.reduced, t = live ? f.time : 0;
      const dt = live && settled ? f.dt : 0;
      settled = true;
      if (f.mood !== previous) phase = 0;
      previous = f.mood;
      phase = live && f.dt > 0 ? phase + f.dt : 4;
      root.visible = f.presence > .001;
      const moving = pace.to(live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 2) : 0, dt);
      const voice = live ? f.voice : .4 * w.speaking, beat = live ? f.beat : 0;
      const breath = sin(t * 1.55), slow = sin(t * .62 + .4);

      // The leaves rise, part, and only then does Valet step out and bow.
      const rise = smooth(f.presence, 0, .26), parted = smooth(f.presence, .26, .8), out = smooth(f.presence, .4, .92);
      const greeting = live ? sin(pi * smooth(f.presence, .62, 1)) : 0;
      const away = smooth(w.unbound, .02, .98);
      const open = doors.to(parted * (1 - smooth(w.unbound, .35, 1)), f.presence < 1 ? 0 : dt);
      const tall = rise * stand.to(1 - smooth(moving, .03, .32) * (1 - away), moving > .03 ? dt : dt * .4);
      slideDoors(open, tall);
      beamInk.color.setHex(TONE.light).multiplyScalar(.62 + .3 * f.night + .4 * w.thinking + .5 * (1 - open));
      uniforms.uCut.value = mix(-.05, 2, smooth(f.presence, .16, .42));
      uniforms.uDusk.value = f.night;
      figure.visible = f.presence > .16;
      lens.visible = halo.visible = uniforms.uCut.value > 1.7;

      // Every number of the attitude eases, so a change of mind is one gesture.
      const p = pose;
      for (let i = 0; i < N; i++) {
        let sum = 0;
        for (const m of MOODS) sum += attitudes[m][i] * w[m];
        // On the move the door hand falls to the side.
        if (i >= 7 && i <= 17) sum = mix(sum, attitudes.unbound[i], moving);
        if (i === 28) sum *= 1 - moving;
        p[i] = followers[i].to(sum, dt);
      }
      // Now and then, two fingertips put the linen straight.
      const cycle = t % 15;
      const tidy = w.idle ** 2 * (1 - moving) * smooth(cycle, 5.6, 7) * (1 - smooth(cycle, 10, 11.4));
      const nudge = smooth(cycle, 7.6, 8.4) * tidy;
      const quest = search.to(w.thinking * (.42 * Math.exp(-phase * .75) * cos(phase * 1.5) + .03 * sin(t * .8)) + .2 * w.idle * (1 - .5 * slow), dt);

      const attention = .45 * w.idle + w.listening + .8 * w.speaking + .7 * w['needs-you'] + .6 * w.approved;
      const bow = p[0] + .3 * greeting + .013 * breath + .08 * beat * w.approved + .05 * moving + .03 * voice;
      const lean = p[1] * (1 - .7 * moving) * mix(.3, 1, out) + .008 * slow + .035 * sin(walk) * moving;
      const twist = p[2] + .22 * attention * f.look.yaw + .05 * sin(t * .9) * w.speaking + .07 * tidy;

      facing.to(MathUtils.clamp(f.travel.x * 1.5, -.95, .95) * Number(live), dt);
      figure.rotation.y = facing.value + pi * away - .12 * greeting;
      figure.position.z = mix(-.09, 0, out) - .03 * away;

      hips.position.set(p[3] * (1 - moving) + .004 * slow, HIP - .009 - .012 * bow + .008 * Math.abs(cos(walk)) * moving, -.13 * bow);
      hips.rotation.set(bow * .22, twist * .2, lean * .12);
      spine.rotation.set(bow * .42, twist * .35, lean * .5);
      chest.rotation.set(bow * .36 - .008 * breath, twist * .45, lean * .38);
      hips.updateMatrix(); spine.updateMatrix(); chest.updateMatrix();
      pelvis.copy(hips.matrix);
      trunk.multiplyMatrices(pelvis, spine.matrix).multiply(chest.matrix);

      // The mirror keeps its own level. The body bows beneath it.
      const nod = .34 * beat * w.approved, dip = .3 * tidy;
      neck.rotation.set(
        p[5] - bow * .86 + nod + dip + .34 * greeting + f.look.pitch * attention * .8 - .035 * voice + .22 * Math.abs(quest) * w.thinking,
        p[4] + f.look.yaw * attention - twist * .8 + .4 * tidy + .55 * quest * w.thinking + .03 * slow + .05 * sin(t * 2.1) * w.speaking,
        p[6] - lean * .75 - .5 * quest * w.thinking + .012 * breath, 'YXZ');
      neck.updateMatrix();
      crown.multiplyMatrices(trunk, neck.matrix);

      // Feet: a crossed, easy stance, or a measured walk.
      walk += dt * 7 * moving;
      back.copy(pelvis).invert();
      for (const { s, thigh, shin, foot } of legs) {
        const cycleStep = sin(walk + (s > 0 ? pi : 0)), lift = Math.max(0, cos(walk + (s > 0 ? pi : 0))) * moving;
        goal.set(mix(s > 0 ? .07 : -.052, s * .05, moving), .087 + .045 * lift, mix(s > 0 ? -.062 : .072, .13 * cycleStep, moving));
        goal.applyMatrix4(back);
        pole.set(s * .14, 0, 1).transformDirection(back);
        reach(thigh, shin, THIGH, SHIN, true);
        qc.setFromAxisAngle(UP, s * .2 - (s > 0 ? 0 : .06)).premultiply(qa.setFromAxisAngle(X.set(1, 0, 0), .3 * lift));
        foot.quaternion.copy(qb).invert().multiply(qa.copy(hips.quaternion).invert()).multiply(qc);
      }

      // The offering arm first: the linen hangs from it.
      back.copy(trunk).invert();
      const turn = w.speaking * (live ? .55 * sin(t * 2.3) + .5 * voice : .3);
      palm.set(p[18], p[19] + .006 * breath + .035 * voice + .02 * beat, p[20]);
      point.set(p[21], p[22], p[23]);
      face.set(p[24] - .75 * turn, p[25], p[26] + .35 * turn);
      palm.x += .03 * turn;
      const close = w.approved * (live ? smooth(phase, .25, .85) : 1);
      place(1, mix(p[27], w.approved > .5 ? mix(.25, 1.5, close) : p[27], w.approved), 0, 1 - .8 * w.approved);
      const grip = spot.copy(palm).addScaledVector(face, .03).addScaledVector(point, .022);
      mint.position.copy(grip);
      spill.position.copy(grip).addScaledVector(face, .05);
      const glowMint = smooth(w.approved, .1, .8);
      mint.visible = spill.visible = glowMint > .01 && figure.visible;
      mint.scale.setScalar(Math.max(.0001, .017 * glowMint * (1 + .6 * beat)));
      spill.material.opacity = glowMint * (.42 + .3 * beat + .05 * breath);

      const speed = dt > 0 ? MathUtils.clamp((wristAt[1].z - lastWrist.z + wristAt[1].x - lastWrist.x) / dt, -1.5, 1.5) : 0;
      lastWrist.copy(wristAt[1]);
      const sway = swing.to(-.05 * speed + .006 * sin(t * 1.2) - .035 * moving * cos(walk), dt);
      drape(elbowAt[1], wristAt[1], MathUtils.clamp(sway, -.06, .06), .035 * nudge * sin(cycle * 4.2) + .02 * nudge, t);

      // The door hand: brass edge, mirror rim, linen, or the attitude itself.
      palm.set(p[7], p[8], p[9]);
      point.set(p[10], p[11], p[12]);
      face.set(p[13], p[14], p[15]);
      const hold = p[28] * open;
      if (hold < .999) palm.x += (1 - hold) * p[28] * .2;
      palm.y += .012 * slow * hold + .008 * breath * (1 - hold);
      if (p[29] > .001) {
        spot.set(-.118, GLASS.y - .082, GLASS.z + .006).applyMatrix4(crown).addScaledVector(face.normalize(), -.012);
        point.normalize();
        palm.lerp(spot.addScaledVector(point, -.09), p[29]);
      }
      if (tidy > .001) {
        spot.lerpVectors(elbowAt[1], wristAt[1], .5);
        spot.x += -.1 + .012 * nudge * sin(cycle * 4.2); spot.y += .115; spot.z += .062;
        palm.lerp(spot, tidy);
        // Clear the lapels on the way across.
        palm.z += .13 * sin(pi * tidy);
        point.lerp(spot.set(.72, -.62, -.28), tidy);
        face.lerp(spot.set(-.5, -.75, .3), tidy);
      }
      place(0, mix(p[16], .5, tidy), p[17] * (1 - tidy), 1 - .7 * tidy);
      const call = smooth(w['needs-you'], .1, .85);
      amber.visible = call > .01 && figure.visible;
      amber.position.copy(palm).addScaledVector(point, .147 + .004 * sin(t * 2.4)).addScaledVector(face, .004);
      amber.scale.setScalar(Math.max(.0001, .017 * call * (1.1 + .16 * sin(t * 2.4) + .5 * beat)));

      // Tails follow the hips a moment late.
      tail.to(.13 * moving - .3 * bow + .015 * slow, dt);
      tails.forEach((b, i) => {
        const s = i ? 1 : -1;
        b.rotation.set(tail.value + .06 * moving * sin(walk + i * pi), 0, s * (.02 + .012 * breath + .03 * moving));
      });

      u.clock.value = t;
      u.voice.value = voice;
      u.align.value = quest * .8;
      u.hush.value = w.listening * (.8 + .2 * sin(t * 1.9));
      u.amber.value = w['needs-you'];
      u.mint.value = w.approved * (.75 + .25 * beat);
      u.dim.value = away * .75;
      u.dusk.value = f.night;
      halo.material.color.setHex(TONE.light).lerp(tintAmber, w['needs-you']).lerp(tintMint, w.approved);
      halo.material.opacity = (.1 + .2 * f.night + .12 * voice + .08 * w.thinking) * (1 - .7 * away);
    },
  };
}
const tintAmber = new Color(TONE.amber), tintMint = new Color(TONE.mint);
