import {
  BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group,
  InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, BoxGeometry, Object3D, Points, Quaternion, ShaderMaterial,
  SphereGeometry, Sprite, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Frame, type Mood } from '../kit';
import { Engraving, Gold, Hair, Shade, type Point } from './etch';
import { add, bell, cos, cut, limit, pi, piping, sin, type Section } from './form';
import { ink, type Gesture } from './instrument';
import { perform } from './perform';
import type { Finish } from './projection';
import { sculpt, type Bust } from './sculpt';

/**
 * Meridian. A silver-haired astronomer drawn in light, and one real thing: his shawl.
 * An orbit is couched into the weave. It lifts off the cloth, carries three planets around
 * his shoulder, and lies flat and dark on the empty shawl while he is away.
 *
 * +X is the shawl shoulder. The -X hand works the near end of the orbit.
 */

const { smoothstep, lerp } = MathUtils;
type Knots = readonly (readonly [number, number])[];
/** A smooth reading from a table of [input, value]. */
function read(knots: Knots, x: number) {
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [b, q] = knots[i], [a, p] = knots[i - 1];
    if (x <= b) return lerp(p, q, smoothstep(x, a, b) * .55 + .45 * (x - a) / (b - a));
  }
  return knots[knots.length - 1][1];
}
/** Repeatable scatter, so every visit has the same head of hair. */
function scatter(seed: number) {
  let n = seed;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}

// ---------------------------------------------------------------- the kurta

const trunk: Section[] = [
  [.455, .204, .160, -.010], [.466, .205, .161, -.010], [.66, .208, .166, -.007],
  [.90, .190, .154, -.005], [1.02, .170, .131, -.004], [1.10, .165, .126, .000],
  [1.19, .170, .126, .003], [1.29, .184, .129, .005], [1.375, .213, .113, .000],
  [1.418, .206, .094, -.009], [1.447, .172, .082, -.013], [1.481, .069, .064, -.015], [1.487, .012, .012, -.017],
];
const profile = [1, 2, 3].map(n => trunk.map(row => [row[0], row[n] ?? 0] as const));
function onTrunk(target: Vector3, angle: number, y: number, off = 0) {
  return target.set(sin(angle) * (read(profile[0], y) + off), y, read(profile[2], y) + cos(angle) * (read(profile[1], y) + off));
}

function kurta(coat: Mesh, neck: Mesh, body: Group, m: Finish) {
  coat.geometry.dispose();
  coat.geometry = cut(trunk, (p, a) => {
    const fall = limit((1.0 - p.y) / .5);
    // Soft box pleats from the hip, two side vents and a crease across the waist.
    const fold = .036 * cos(9 * a + .7 * sin(2 * a)) + .015 * cos(17 * a + 1.3);
    p.x *= 1 + fall * fold;
    p.z *= 1 + fall * fold;
    // Room for the knee on the shawl side, where his weight moves as he tips.
    p.x += fall * .020 * limit(sin(a) * 1.5);
    p.z += fall * .022 * Math.max(0, cos(a));
    p.z += .003 * cos(76 * p.y + 31 * p.x) * bell((p.y - 1.04) / .07);
    p.y += .010 * fall ** 4 * cos(2 * a);
  }, 72, 3);
  neck.material = m.face;
  // The skirt hangs from the hip and stays over the feet when the shoulders tip.
  const swing = { value: new Vector3() }, skirt = m.cloth.clone();
  skirt.uniforms = { ...m.cloth.uniforms, swing };
  skirt.vertexShader = skirt.vertexShader.replace('uniform mat4 toRig;', 'uniform mat4 toRig;\n uniform vec3 swing;')
    .replaceAll('vec4(position,1.)', 'vec4(position+swing*smoothstep(1.08,.40,position.y),1.)');
  coat.material = skirt;
  const lining = m.cloth.clone();
  lining.uniforms = m.cloth.uniforms;
  lining.side = DoubleSide;
  const cols = 60, rows = 8, field: number[] = [], index: number[] = [], rim: number[][] = [];
  const front: number[][][] = [[], []];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows, gap = .13 + .17 * v;
    for (let i = 0; i <= cols; i++) {
      const a = gap + (2 * pi - 2 * gap) * i / cols;
      const r = .077 - .008 * v + .003 * v * v;
      const p = [sin(a) * r, 1.447 + .070 * v - .016 * cos(a) * (1 - .3 * v), -.012 + cos(a) * (r + .006)];
      field.push(...p);
      if (j === rows) rim.push(p);
      if (i === 0) front[0].push(p);
      if (i === cols) front[1].push(p);
      if (i === cols || j === rows) continue;
      const k = j * (cols + 1) + i;
      index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
    }
  }
  const collar = new BufferGeometry();
  collar.setAttribute('position', new Float32BufferAttribute(field, 3));
  collar.setIndex(index);
  collar.computeVertexNormals();
  add(body, collar, lining);
  piping(body, m.hem, .0015, ...rim);
  const p = new Vector3();
  for (const s of [0, 1]) {
    const placket = [1.29, 1.33, 1.37, 1.405, 1.43].map(y => onTrunk(p, (s ? -.05 : .05) * (y - 1.27) * 7, y, .006 + .006 * smoothstep(y, 1.38, 1.43)).toArray());
    piping(body, m.hem, .0013, ...placket, ...front[s]);
  }
  return swing.value;
}

// ---------------------------------------------------------------- the shawl

const HAND = new Vector3(.225, .950, .200);
const upper: Knots = [[-1.5 * pi, 1.458], [-3.7, 1.440], [-pi, 1.350], [-2.3, 1.205], [-pi / 2, 1.125], [-.85, 1.205],
  [0, 1.360], [.42, 1.440], [pi / 2, 1.458]];
const lower: Knots = [[-1.5 * pi, 1.24], [-3.7, 1.18], [-pi, 1.055], [-2.3, .955], [-pi / 2, .885], [-.85, .945],
  [0, 1.065], [.6, 1.165], [pi / 2, 1.24]];
const hem: Knots = [[-.62, .400], [-.30, .470], [-.08, .565], [.12, .520], [.40, .640], [.62, .595], [1.0, .735],
  [1.6, .775], [2.2, .700], [2.9, .640], [3.8, .690]];
const breadth: Knots = [[-.62, .142], [.2, .160], [.9, .188], [1.5, .198], [2.1, .164], [3.1, .146], [3.8, .152]];

/** How open the last sampled point is to the sky, for the shading of the folds. */
let crease = 1;

/** The first turn: across the chest, under the far arm and up over the back. */
function sash(u: number, v: number, p: Vector3) {
  const a = -1.5 * pi + u * 2 * pi;
  const hi = read(upper, a), lo = read(lower, a);
  const y = lerp(hi, lo, v);
  const tight = .5 + .5 * sin(a);
  const ridge = 1 - Math.abs(sin(pi * (4.2 * v + .55 * sin(a * 1.3 + .8) + .3 * v * sin(2.1 * a))));
  const wrinkle = sin(19 * v + 3.1 * a) * sin(pi * v);
  onTrunk(p, a, y, .013 + (.019 - .015 * tight) * ridge ** 1.6 * smoothstep(v, 0, .12) + .0024 * wrinkle);
  crease = lerp(.12, 1, ridge ** .8);
  p.y -= .010 * ridge * sin(pi * v);
  return hi - lo;
}

/** The second turn: over the shoulder and the sleeve, gathered in the hand, then loose. */
function fall(u: number, v: number, p: Vector3) {
  // The front edge crosses the chest on the bias before it hangs.
  const a = lerp(-.62 + .98 * (1 - smoothstep(v, .02, .42)), 3.8, u);
  const end = read(hem, a) + .012 * sin(13 * a), r = read(breadth, a);
  const reach = 1.492 - end;
  // Over the shoulder the cloth turns through a quarter ellipse, then falls plumb.
  const s = v * (reach + .10), bend = .235;
  const q = Math.min(1, s / bend) * pi / 2;
  let y = 1.494 - .150 * (1 - cos(q)) - Math.max(0, s - bend) * (reach - .150) / (reach + .10 - bend);
  const drop = limit((1.40 - y) / .8);
  const out = sin(q) ** 1.05;
  const pleats = sin(7.4 * a + 1.8 * drop + .5 * sin(3 * a)) + .45 * sin(15.1 * a - 2.4 * drop + 1);
  const depth = r * out + (.006 + .033 * drop ** .7) * pleats * smoothstep(v, .06, .3) - .022 * drop * sin(a) ** 2;
  crease = smoothstep(pleats, -1.2, 1.0) * smoothstep(v, .05, .3) + (1 - smoothstep(v, .05, .3)) * .8;
  let x = .135 + .055 * out + sin(a) * depth, z = -.012 + cos(a) * depth * (.90 + .10 * drop);
  // The hand draws the front edge together. The tail opens again underneath.
  const front = 1 - smoothstep(a, .7, 1.5);
  const pinch = front * bell((y - HAND.y + .015) / .13);
  x = lerp(x, HAND.x - .012, .56 * pinch);
  z = lerp(z, HAND.z - .052, .74 * pinch) + .062 * front * drop * (1 - pinch);
  y += .030 * pinch * bell((a - .2) / .5);
  p.set(x, y, z);
  return reach;
}

function weave() {
  const position: number[] = [], thread: number[] = [], index: number[] = [];
  const p = new Vector3();
  const sheet = (draw: typeof sash, cols: number, rows: number, girth: number, layer: number) => {
    const start = position.length / 3;
    const first: number[] = [];
    for (let j = 0; j <= rows + 1; j++) for (let i = 0; i <= cols; i++) {
      const v = Math.min(1, j / rows), length = draw(i / cols, v, p);
      if (j > rows) {
        // Turn the hem under, so the edge has a thickness.
        p.x -= .006 * Math.sign(p.x);
        p.z -= .007 * Math.sign(p.z);
        p.y += .003;
      }
      position.push(p.x, p.y, p.z);
      // Along the cloth, distance to the hem, distance to the front edge, layer.
      thread.push(girth * i / cols, (1 - v) * length, layer ? girth * i / cols : 9, crease);
      if (j === 0) first.push(i);
      if (j > rows || i === cols) continue;
      const k = start + j * (cols + 1) + i;
      index.push(k, k + cols + 1, k + cols + 2, k, k + cols + 2, k + 1);
    }
  };
  sheet(sash, 104, 32, 1.02, 0);
  sheet(fall, 96, 54, .84, 1);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('thread', new Float32BufferAttribute(thread, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const drape = /* glsl */ `
  uniform float clock, breath, stir;
  uniform vec3 wind, swing;
  vec3 drape(vec3 p) {
    float loose = smoothstep(1.02, .45, p.y);
    float side = smoothstep(.02, .30, p.x);
    float chest = smoothstep(1.0, 1.3, p.y);
    p += vec3(p.x*.4, .30, p.z) * .016 * breath * chest;
    p.x += loose * (.012*sin(1.15*clock + 5.*p.y + 3.*p.z) + .010*breath) * (.6 + stir);
    p.z += loose * (.014*sin(.93*clock + 6.*p.y + 7.*p.x)) * (.6 + stir);
    p += swing * loose * .8;
    p -= wind * (loose + .22*side*(1.-chest)) * .085;
    return p;
  }`;

function cloth() {
  const uniforms = {
    clock: { value: 0 }, breath: { value: 0 }, stir: { value: 0 }, wind: { value: new Vector3() }, swing: { value: new Vector3() },
    reveal: { value: 1 }, night: { value: 0 }, lit: { value: 1 }, clasp: { value: new Vector3() },
    accent: { value: new Color(TONE.light) },
  };
  const material = new ShaderMaterial({
    side: DoubleSide, uniforms,
    vertexShader: `
      attribute vec4 thread;
      varying vec4 yarn;
      varying vec3 n, eye, rest, world;
      ${drape}
      void main() {
        rest = position;
        yarn = thread;
        vec4 p = modelViewMatrix * vec4(drape(position), 1.);
        n = normalMatrix * normal;
        world = mat3(modelMatrix) * normal;
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec4 yarn;
      varying vec3 n, eye, rest, world;
      uniform float reveal, night, lit;
      uniform vec3 clasp, accent;
      float knot(vec2 q) { q = fract(q)-.5; return 1.-smoothstep(.1,.5,length(q)); }
      void main() {
        // It weaves itself outward from the clasp, thread by thread.
        float away = length(rest-clasp) + .018*sin(yarn.x*310.) + .012*sin(yarn.y*190.);
        float edge = reveal*1.32 - away;
        if (edge < 0.) discard;
        vec3 N = normalize(n), V = normalize(eye), W = normalize(world);
        if (!gl_FrontFacing) { N = -N; W = -W; }
        // Twill, faded before it can shimmer.
        vec2 q = yarn.xy * 330.;
        float fine = 1.-smoothstep(.3, 1.1, fwidth(q.x)+fwidth(q.y));
        float twill = mix(.5, knot(vec2(q.x+q.y*.5, q.y)), fine);
        float slub = .5+.5*sin(yarn.x*610.+2.*sin(yarn.y*23.));
        slub = mix(.5, slub, 1.-smoothstep(.5,1.6,fwidth(yarn.x*610.)));
        float valley = smoothstep(-.1, .95, yarn.w);
        float key = max(0., dot(W, normalize(vec3(-.55,.62,.56))));
        float fill = .5+.5*W.y;
        float rim = pow(1.-abs(dot(N,V)), 2.6);
        vec3 indigo = mix(vec3(.0060,.0066,.022), vec3(.030,.033,.088), key);
        vec3 c = indigo*(.42+.95*key+.34*fill)*(.72+.42*twill+.14*slub)*(.30+.90*valley);
        c += vec3(.060,.072,.185)*rim*(.55+.35*night);
        // He is made of light, and it warms the folds which face him.
        float spill = exp(-10.*max(0., rest.x+.10))*smoothstep(.8,1.3,rest.y);
        c += vec3(.30,.13,.028)*lit*spill*(.02+.4*rim)*valley;
        // A narrow embroidered selvedge: two rules and a run of linked diamonds.
        float d = min(yarn.y, yarn.z);
        float s = yarn.y < yarn.z ? yarn.x : yarn.y;
        float band = smoothstep(.004,.006,d)*(1.-smoothstep(.034,.036,d));
        float rule = (1.-smoothstep(.0012,.0026,abs(d-.0062)))+(1.-smoothstep(.0012,.0026,abs(d-.0338)));
        float lane = (d-.020)/.0105, cell = abs(fract(s*36.)-.5)*2.;
        float diamond = abs(cell+abs(lane)*.8-.82);
        float motif = (1.-smoothstep(.07,.21,diamond)) + (1.-smoothstep(.16,.3,length(vec2(cell,lane))));
        motif = mix(motif*step(abs(lane),1.1), .42, smoothstep(.25,.9,fwidth(s*36.)));
        vec3 thread = vec3(.62,.32,.085)*(.24+.86*key+.18*fill+.6*rim);
        c = mix(c, c*.55+vec3(.012,.005,.004), band);
        c = mix(c, thread, clamp(band*motif*.86+rule*.9,0.,1.));
        // The working edge glows while he arrives.
        c += accent*exp(-edge*52.)*(1.-smoothstep(.97,1.,reveal))*1.5;
        c *= mix(.62, 1., lit);
        if (!gl_FrontFacing) c *= .55;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  return { material, uniforms };
}

// ---------------------------------------------------------------- the head

const HAIRLINE: Knots = [[0, 215], [.42, 218], [.80, 224], [1.02, 196], [1.20, 160], [1.36, 126], [1.52, 132], [1.72, 150],
  [1.95, 122], [2.3, 98], [pi, 80]];

function hair(b: Bust, pen: Engraving) {
  const roll = scatter(4117);
  const grow = (a: number, y: number, off: number): Point => {
    const [x, , z] = b.skull(a, Math.min(b.height - .6, y));
    return [x + off * sin(a), y + off * .16, z + off * cos(a)];
  };
  // Hair over the vault, thin enough to keep the shape of the skull.
  pen.patch(Hair, 96, 26, (u, v) => {
    const a = (2 * u - 1) * pi, base = read(HAIRLINE, Math.abs(a));
    const y = base + (b.height - base) * sin(v * pi / 2);
    const side = smoothstep(Math.abs(a), .9, 1.35);
    const [x, , z] = b.skull(a, y);
    const off = (.5 + (4 + 6 * side) * (1 - (1 - v) ** 3) + 1.1 * v * sin(23 * a + 9 * v)) * cos(v * pi / 2);
    return [x + off * sin(a), y + 6 * v * v, z + off * cos(a)];
  }, 104, true);
  // Loose silver waves, combed back from the temple and lifting off behind the ear.
  for (const s of [-1, 1]) for (let i = 0; i < 90; i++) {
    const k = (i + roll()) / 90;
    const a = 1.0 + 2.15 * k;
    const base = read(HAIRLINE, a), y = base + (223 - base) * roll() ** .8;
    const turn = (.62 - .30 * k) * (.7 + .5 * roll()), lift = 8 + 12 * roll() * (1.15 - .5 * k), wave = 2.5 + 4 * roll(), phase = 6 * roll();
    const lock = Array.from({ length: 7 }, (_, j): Point => {
      const t = j / 6;
      return grow(s * Math.min(pi + .3, a + turn * t), y + 9 * sin(pi * t) - (17 + 9 * k) * t * t + 2.5 * sin(9 * t + phase),
        2 + lift * t ** .7 + wave * sin(8 * t + phase) * t);
    });
    pen.stroke(Hair, lock, 1.6 + 1.7 * roll(), 1.4 + 1.2 * roll(), .5, [s * sin(a), .3, cos(a)], 4, 8);
  }
  // The top is swept back in long strands from a high, uneven hairline.
  const vault = (x: number, z: number, off: number): Point => {
    const f = (Math.abs(x) / 80) ** 2.6 + (Math.abs(z + 19) / (z > -19 ? 97 : 108)) ** 2.6;
    return [x, 148 + 93 * Math.max(0, 1 - f) ** (1 / 2.6) + off, z];
  };
  for (let i = 0; i < 104; i++) {
    const k = (i + .9 * roll()) / 104, x = 116 * k - 58, wave = 3 + 3.5 * roll(), phase = 5 * k + 2.2 * roll(), z = 55 - .009 * x * x - 30 * roll() ** 1.5;
    const reach = 100 + 28 * roll(), rise = 3 + 8 * roll();
    const strand = Array.from({ length: 7 }, (_, j): Point => {
      const t = j / 6;
      return vault(x * (1 + .22 * t) + 13 * t + wave * sin(7 * t + phase), z - reach * t, 2 + rise * sin(pi * Math.min(1, t * 1.2)) + 1.9 * sin(8 * t + phase));
    });
    pen.stroke(Hair, strand, 1.0 + 1.2 * roll(), .9 + .8 * roll(), .5, [0, 1, .2], 3, 9);
  }
  // Flyaways catch the light outside the silhouette.
  for (let i = 0; i < 44; i++) {
    const s = i % 2 ? 1 : -1, a = 1.0 + 2 * roll(), y = 135 + 88 * roll(), out = 13 + 13 * roll(), bend = roll();
    pen.stroke(Hair, [grow(s * a, y, 5), grow(s * (a + .10), y + 7 + 6 * bend, out * .72), grow(s * (a + .24), y + 9 - 9 * bend, out),
      grow(s * (a + .37), y - 4 - 8 * bend, out * .84)], .42, .42, .5, [0, 1, 0], 1, 6);
  }
}

function beard(b: Bust, pen: Engraving) {
  const roll = scatter(911);
  const top = (a: number) => read([[0, 57], [.13, 58], [.30, 67], [.44, 80], [.8, 82], [1.1, 92], [1.35, 122], [1.5, 128]], Math.abs(a));
  const jaw = (a: number, y: number, off: number): Point => {
    const [x, , z] = b.skull(a, Math.max(27.5, y));
    // Keep the same undercut as the mandible, so the beard hangs from the jaw.
    const down = 3 * bell((y - 62) / 27) * bell((z + 8) / 25) * bell((Math.abs(x) - 59) / 19);
    return [x + off * sin(a), y - down - .22 * off * bell((y - 32) / 16), z + off * cos(a)];
  };
  pen.patch(Hair, 72, 16, (u, v) => {
    const a = (2 * u - 1) * 1.46, y = lerp(25, top(a), v);
    const full = sin(pi * Math.min(1, .16 + .84 * v)) ** .6 * (1 - smoothstep(Math.abs(a), .9, 1.46) * .65);
    return jaw(a, y, .2 + 4.6 * full + .5 * sin(37 * a + 8 * v));
  }, 90);
  for (let i = 0; i < 270; i++) {
    const a = (2 * roll() - 1) * 1.44, high = top(a), y = lerp(33, high, roll() ** .8), curl = (roll() - .5) * .10;
    const length = 9 + 8 * roll(), off = 2 + 2.6 * roll();
    pen.stroke(Hair, [jaw(a, y, off * .5), jaw(a + curl * .5 - .03 * a, y - length * .5, off + 1.6), jaw(a + curl - .07 * a, y - length, off + 2.4 * roll() + .9)],
      .72 + .5 * roll(), .7, .5, [sin(a), 0, cos(a)], 2, 3);
  }
  // Moustache: two wings from the philtrum, clear of the upper lip.
  for (const s of [-1, 1]) for (let i = 0; i < 52; i++) {
    const k = roll(), h = roll(), x = 1.5 + 21 * k;
    const y = 88 - 5 * k - 7 * h, reach = 8 + 6 * roll();
    pen.stroke(Hair, [b.surface(s * x, y, 1.6), b.surface(s * (x + reach * .5), y - 3 - 2 * k, 4.6 - h),
      b.surface(s * (x + reach), y - 6 - 1.5 * k, 2.7)], 1.0 + .5 * roll(), 1.1, .5, [0, 0, 1], 2, 4);
  }
}

/** Almond eyes with a lower lid, a wet highlight and a blink. They follow the look. */
function eyes(head: Group, b: Bust, pen: Engraving) {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const cols = 22, rows = 12;
  const lid = (s: number, t: number, h: number, off: number) => b.surface(s * (b.span + 30 * (t - .5)), 131 - (t - .5) + h, off);
  const brim = (t: number) => sin(pi * t) ** .74;
  for (const s of [-1, 1]) {
    const start = position.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i / cols, v = j / rows, h = lerp(-3.7 * brim(u), 4.6 * brim(u), v);
      const [x, y, z] = lid(s, u, h, 1.7 + 1.7 * sin(pi * u) * sin(pi * v));
      position.push(x * .001, (y - (pen.stretch - 1) * Math.max(0, 138 - y)) * .001, z * .001);
      uv.push((u - .5) * 30 * s, h);
      if (i === cols || j === rows) continue;
      const k = start + j * (cols + 1) + i;
      index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
    }
    const line = (kind: number, width: number, off: number, h: (t: number) => number) =>
      pen.stroke(kind, Array.from({ length: 11 }, (_, i) => lid(s, .02 + .96 * i / 10, h(.02 + .96 * i / 10), off)), width, width * .7, .5, [0, 0, 1], 1, 18);
    line(Shade, .95, 2.4, t => 4.7 * brim(t));
    line(Shade, .42, 2.0, t => -3.8 * brim(t));
    line(Shade, .40, .5, t => -8.3 * sin(pi * t) - .8);
    // Laughter lines, and brows with the shawl-side one lifted by a question.
    for (let i = 0; i < 4; i++) {
      const t = i / 3 - .5;
      pen.stroke(Shade, [b.surface(s * 48, 131 + 7 * t, .5), b.surface(s * 53, 130 + 13 * t, .5), b.surface(s * 57, 128.5 + 19 * t, .2)], .26, .24, .6, [s * .6, 0, 1], 1, 7);
    }
    const roll = scatter(63 + s), ask = s > 0 ? 3.6 : 0;
    for (let i = 0; i < 36; i++) {
      const t = (i + roll()) / 36, x = 12 + 39 * t, y = 145.5 + ask * sin(pi * (.25 + .6 * t)) + 7 * sin(pi * (.15 + .67 * t)) - 5 * t + 3.4 * (roll() - .5);
      pen.stroke(Hair, [b.surface(s * x, y - 1.2, .8), b.surface(s * (x + 4), y + 1.6 - 1.2 * t, 3.1), b.surface(s * (x + 9), y + 1.2 - 3.4 * t, 1.7)], .88, .85, .5, [0, 0, 1], 1, 4);
    }
  }
  for (const [y, bow] of [[170, 4], [180, 5]]) {
    pen.stroke(Shade, Array.from({ length: 11 }, (_, i) => {
      const x = (i - 5) * 7;
      return b.surface(x, y - bow * (x / 35) ** 2 + 1.3 * sin(x * .12), .3);
    }), .24, .22, .5, [0, 0, 1], 1, 20);
  }
  // The wings of the nose, where it turns into the cheek.
  for (const s of [-1, 1]) pen.stroke(Shade, [b.surface(s * 6, 92.5, .5), b.surface(s * 12, 93.5, .6), b.surface(s * 17, 98, .5), b.surface(s * 17.5, 105, .3)],
    .8, .6, .5, [0, 0, 1], 1, 10);
  // The corners of the mouth tuck upward into the beard.
  for (const s of [-1, 1]) pen.stroke(Shade, [b.surface(s * 13, 71.4, 1.1), b.surface(s * 20, 73, 1.5), b.surface(s * 25, 76, 1.4), b.surface(s * 28, 79.5, .8)],
    .95, .7, .5, [0, 0, 1], 1, 10);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const uniforms = { gaze: { value: new Vector2() }, shut: { value: 0 } };
  head.add(new Mesh(geometry, new ShaderMaterial({
    side: DoubleSide, uniforms,
    vertexShader: 'varying vec2 q; void main(){ q=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying vec2 q;
      uniform vec2 gaze;
      uniform float shut;
      void main() {
        float w = 1.-pow(abs(q.x)/15.,2.);
        float lid = mix(4.6, -3.4, shut)*pow(max(w,0.),.6);
        vec2 d = q-gaze-vec2(0.,.35);
        float r = length(d), px = fwidth(r)+.08;
        vec3 c = vec3(.40,.27,.155)*(.42+.58*w)*(1.-.38*smoothstep(0.,4.6,q.y));
        float iris = 1.-smoothstep(4.25-px,4.25+px,r);
        float ray = .72+.28*sin(atan(d.y,d.x)*23.);
        c = mix(c, vec3(.165,.066,.020)*(.55+.9*smoothstep(3.,-4.,d.y))*ray, iris);
        c *= 1.-.75*iris*smoothstep(3.3,4.2,r);
        c *= 1.-.94*(1.-smoothstep(1.7-px,1.7+px,r));
        c += vec3(1.,.90,.70)*(1.-smoothstep(.55,1.05+px,length(q-gaze-vec2(-1.45,1.95))));
        c += vec3(.22,.12,.05)*(1.-smoothstep(.3,.9+px,length(q-gaze-vec2(1.6,-1.6))));
        float closed = smoothstep(lid-.3, lid+.2, q.y)*step(.03,shut);
        c = mix(c, vec3(.33,.165,.060)*(.75+.25*w), closed);
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  })));
  return uniforms;
}

function astronomer(head: Group, m: Finish) {
  const pen = new Engraving();
  // The beard hides much of the jaw, so the skull can spend fewer facets than a bare face.
  const patch = pen.patch.bind(pen);
  pen.patch = (kind, cols, rows, draw, grooves, loop) =>
    cols === 144 ? patch(kind, 112, 98, draw, grooves, loop) : patch(kind, cols, rows, draw, grooves, loop);
  const bust = sculpt('armillary', pen);
  const look = eyes(head, bust, pen);
  hair(bust, pen);
  beard(bust, pen);
  // A fine gold stud, the only ornament above the shawl.
  pen.stroke(Gold, [[bust.width + 1, 98, 1], [bust.width + 4, 97, 2], [bust.width + 5, 96, 2]], 1.9, 1.9, .4);
  const action = pen.mount(head, m, 0, false);
  head.traverse(part => {
    if (part instanceof Points) part.renderOrder = 1;
    if (!(part instanceof Mesh) || !(part.material instanceof ShaderMaterial) || !part.geometry.getAttribute('pattern')) return;
    const shader = part.material;
    shader.fragmentShader = shader.fragmentShader.replace('c += pearl*exp(-abs(level-top)*78.)*1.6;', `
      float key = max(0., dot(n, normalize(vec3(-.43,.62,.65))));
      if (kind < .5) {
        c = c*.60 + vec3(.43,.19,.060)*(.10+.88*key*key+.10*bounce)*occlusion;
        c *= 1.-.16*features;
      } else if (kind < 1.5) {
        float shine = dot(c, vec3(.34,.56,.10));
        float strand = .80+.20*sin(grainUV.x*31.+3.*sin(grainUV.y*7.));
        c = vec3(.92,.90,.87)*(.075+.92*shine+.86*key*access)*strand + vec3(.60,.40,.20)*(.24*rim+.05*bounce);
        // Let the scalp show where the hair is thinnest.
        if (code.y > 100.) c = mix(vec3(.43,.19,.060)*(.12+.8*key*key), c*.62, smoothstep(.0,.42,grainUV.y+.05*sin(grainUV.x*190.)));
      }
      c += pearl*exp(-abs(level-top)*78.)*1.6;`);
  });
  return (g: Gesture) => {
    action.value = g.weight.thinking;
    const blink = g.reduced ? 0 : Math.max(bell(((g.t + .9) % 4.7 - 4.2) / .075), .9 * bell(((g.t + 3) % 11.3 - 9.1) / .07));
    look.shut.value = Math.max(blink, .22 * g.weight.thinking, .26 * g.weight.approved, .10 * g.weight.speaking);
    const focus = 1 - .5 * g.weight.thinking;
    look.gaze.value.set(limit(.5 + g.look.yaw * .45) * 5.4 - 2.7, -g.look.pitch * 2.2)
      .multiplyScalar(focus).add(aside.set(1.9 * g.weight.thinking + .9 * g.weight['needs-you'], -.5 * g.weight.thinking));
  };
}
const aside = new Vector2();

// ---------------------------------------------------------------- the hands

/** A working hand: bent knuckles, a thumb which meets the index, nails left unlit.
 * +Y runs along the fingers and +Z leaves the palm. */
const PINCH = new Vector3(.024, .104, .046);
function hand(group: Group, side: number, m: Finish) {
  group.clear();
  const parts: BufferGeometry[] = [cut([[-.034, .021, .017], [-.010, .025, .018], [.018, .036, .0185, .001], [.046, .041, .0165, .002],
    [.072, .040, .0135, .002], [.086, .034, .010, .003], [.093, 0, 0, .004]], undefined, 20, 3)];
  const digit = (width: number, ...points: number[][]) => {
    const path = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(-side * x, y, z)));
    const tube = new TubeGeometry(path, 14, 1, 10);
    const pos = tube.getAttribute('position'), c = new Vector3(), p = new Vector3();
    for (let j = 0; j <= 14; j++) {
      const t = j / 14;
      path.getPointAt(t, c);
      const tip = Math.sqrt(Math.max(0, 1 - limit((t - .86) / .14) ** 2));
      const r = width * (1 - .24 * t + .09 * bell((t - .42) / .08) + .06 * bell((t - .74) / .07)) * tip;
      for (let i = 0; i <= 10; i++) {
        const k = j * 11 + i;
        p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
        pos.setXYZ(k, p.x, p.y, p.z);
      }
    }
    tube.computeVertexNormals();
    parts.push(tube);
  };
  // Index and thumb close on the filament. The others follow in a relaxed fan.
  digit(.0098, [.027, .076, .003], [.031, .103, .006], [.030, .118, .024], [.025, .108, .044]);
  digit(.0100, [.009, .082, .003], [.010, .116, .006], [.009, .134, .026], [.007, .128, .049]);
  digit(.0096, [-.010, .080, .003], [-.011, .111, .006], [-.011, .127, .026], [-.010, .119, .048]);
  digit(.0084, [-.027, .073, .003], [-.031, .096, .006], [-.031, .109, .022], [-.028, .103, .040]);
  digit(.0118, [.020, .012, .004], [.040, .036, .018], [.043, .066, .033], [.029, .094, .046]);
  const merged = mergeGeometries(parts.map(p => {
    const solid = p.toNonIndexed();
    solid.deleteAttribute('uv');
    p.dispose();
    return solid;
  }));
  group.add(new Mesh(merged, m.face));
}
function facing(along: Vector3, palm: Vector3) {
  const y = along.normalize(), x = new Vector3().crossVectors(y, palm).normalize(), z = new Vector3().crossVectors(x, y);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

// ---------------------------------------------------------------- the orbit

const COUNT = 144, SIDES = 6, CLASP = 1.62;
const CENTRE = new Vector3(.205, 1.418, .078);
const LONG = new Vector3(.735, .545, -.402).normalize();
const SHORT = new Vector3(.60, -.55, .50).addScaledVector(LONG, -new Vector3(.60, -.55, .50).dot(LONG)).normalize();
const UP = new Vector3().crossVectors(SHORT, LONG).normalize();
const A = .310, B = .138;

function planet(radius: number, bands: number, tint: number) {
  const uniforms = { tint: { value: new Color(tint) }, signal: { value: new Color(TONE.light) }, heat: { value: 0 }, lit: { value: 1 } };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: `varying vec3 p, n, w, eye; void main(){ p=normalize(position); vec4 q=modelViewMatrix*vec4(position,1.);
      n=normalMatrix*normal; w=mat3(modelMatrix)*normal; eye=-q.xyz; gl_Position=projectionMatrix*q; }`,
    fragmentShader: `
      varying vec3 p, n, w, eye;
      uniform vec3 tint, signal;
      uniform float heat, lit;
      void main(){
        float key = max(0.,dot(normalize(w),normalize(vec3(-.5,.66,.56))));
        float rim = pow(1.-abs(dot(normalize(n),normalize(eye))),2.2);
        float belt = .5+.5*sin(p.y*${bands.toFixed(1)}+.5*sin(atan(p.x,p.z)*3.));
        vec3 c = tint*(.24+.92*key)*(.62+.38*belt)+vec3(1.,.84,.55)*(pow(key,16.)*.8+rim*.42);
        c = mix(c, signal*(.62+.5*key+.4*rim), heat);
        gl_FragColor = vec4(c*mix(.20,1.,lit),1.);
        #include <colorspace_fragment>
      }`,
  });
  const node = new Group(), globe = new Mesh(new SphereGeometry(radius, 26, 18), material);
  const halo = glow(TONE.light, radius * 7, .5);
  node.add(globe, halo);
  return { node, globe, halo, uniforms, radius };
}

function orrery(parent: Group, surface: (x: number, y: number) => number) {
  // The sewn path, sampled on the finished cloth, and the same path in the air.
  const spare = new Vector3();
  const flat: Vector3[] = [], air: Vector3[] = [], live: Vector3[] = [];
  for (let i = 0; i < COUNT; i++) {
    const a = 2 * pi * i / COUNT;
    air.push(new Vector3().copy(CENTRE).addScaledVector(LONG, A * cos(a)).addScaledVector(SHORT, B * sin(a)));
    const x = .105 + .112 * cos(a) + .026 * sin(a), y = 1.262 + .084 * cos(a) - .034 * sin(a);
    flat.push(new Vector3(x, y, surface(x, y) + .005));
    live.push(new Vector3());
  }
  // Carry the far arc clear of him: forward of the breastbone, then over the shoulder beside the collar.
  for (const p of air) for (let n = 0; n < 60; n++) {
    const girth = .034, y = Math.min(p.y - .022, 1.486);
    const dx = p.x / (read(profile[0], y) + girth), dz = (p.z - read(profile[2], y)) / (read(profile[1], y) + girth);
    const throat = p.y < 1.545 && Math.hypot(p.x, p.z + .012) < .100;
    if (throat) p.x += .004;
    else if (dx * dx + dz * dz > 1 || p.y > 1.52) break;
    else if (p.z > .055) p.z += .004;
    else p.y += .004;
  }
  const wrap = (i: number) => ((i % COUNT) + COUNT) % COUNT;
  for (let pass = 0; pass < 70; pass++) for (let i = 0; i < COUNT; i++) {
    air[i].lerp(spare.addVectors(air[wrap(i - 1)], air[wrap(i + 1)]).multiplyScalar(.5), .5);
  }
  // Relax the sewn line, so it bridges the valleys between folds.
  for (let pass = 0; pass < 5; pass++) for (let i = 0; i < COUNT; i++) {
    flat[i].z = Math.max(flat[i].z, (flat[wrap(i - 2)].z + flat[wrap(i + 2)].z) / 2);
  }

  const position = new Float32BufferAttribute(new Float32Array(COUNT * SIDES * 3), 3).setUsage(DynamicDrawUsage);
  const along: number[] = [], index: number[] = [];
  for (let i = 0; i < COUNT; i++) for (let j = 0; j < SIDES; j++) {
    along.push(i / COUNT);
    const n = wrap(i + 1), k = (j + 1) % SIDES;
    index.push(i * SIDES + j, n * SIDES + k, n * SIDES + j, i * SIDES + j, i * SIDES + k, n * SIDES + k);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('along', new Float32BufferAttribute(along, 1));
  geometry.setIndex(index);
  const rail = {
    head: { value: 0 }, mint: { value: 0 }, lit: { value: 1 }, amber: { value: 0 }, pulse: { value: 0 },
  };
  const wire = new Mesh(geometry, new ShaderMaterial({
    side: DoubleSide, uniforms: rail,
    vertexShader: 'attribute float along; varying float s; void main(){ s=along; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying float s;
      uniform float head, mint, lit, amber, pulse;
      void main(){
        vec3 c = mix(vec3(.17,.105,.055), vec3(1.,.72,.36), lit);
        c = mix(c, vec3(.62,.36,.12), amber*.7);
        c += vec3(1.,.85,.6)*pulse*.6;
        float d = fract(head-s+1.);
        float tail = exp(-d*7.)+.9*exp(-pow(min(d,1.-d)*42.,2.));
        c = mix(c, vec3(.42,1.,.74)*(1.+.3*tail), clamp(mint*tail*1.4,0.,1.));
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
  wire.frustumCulled = false;
  parent.add(wire);

  // Graduations, long at every sixth, stand on the rail and lie down with it.
  const ticks = new InstancedMesh(new BoxGeometry(1, 1, 1), ink(TONE.light), 72);
  ticks.instanceMatrix.setUsage(DynamicDrawUsage);
  ticks.frustumCulled = false;
  parent.add(ticks);

  // The clasp is an astrolabe: a stepped mater, a pierced star map and a sighting rule.
  const clasp = new Group();
  const brass = finish(0xc08a45, .30, .72, 0x6b3d12, .42), dark = finish(0x241a2c, .5, .3, 0x120d20, .5);
  const mater = new LatheGeometry([[0, 0], [.030, 0], [.0315, .003], [.0305, .008], [.027, .0088], [.0255, .0058], [0, .0058]].map(([x, y]) => new Vector2(x, y)), 48);
  mater.rotateX(pi / 2);
  clasp.add(new Mesh(mater, brass));
  const plate = new Mesh(new LatheGeometry([new Vector2(0, .0062), new Vector2(.0252, .0062)], 40).rotateX(pi / 2), dark);
  dark.side = DoubleSide;
  clasp.add(plate);
  const rete = new Group(), rule = new Group();
  const filigree: BufferGeometry[] = [new TorusGeometry(.0125, .0009, 5, 34).translate(0, .0072, .0082)];
  for (let i = 0; i < 7; i++) {
    const a = i * 2 * pi / 7 + .3, r = .023;
    filigree.push(new TubeGeometry(new CatmullRomCurve3([new Vector3(.006 * cos(a - 1), .006 * sin(a - 1), .0082),
      new Vector3(.015 * cos(a - .35), .015 * sin(a - .35), .0090), new Vector3(r * cos(a), r * sin(a), .0084)]), 9, .00095, 5));
  }
  rete.add(new Mesh(mergeGeometries(filigree), brass));
  const pointer = cut([[-.034, .0004, .0008], [-.026, .0030, .0010], [-.006, .0018, .0011], [0, .0052, .0014], [.006, .0018, .0011],
    [.026, .0030, .0010], [.036, .0004, .0008]], undefined, 10, 2).translate(0, 0, .0108);
  rule.add(new Mesh(pointer, ink(TONE.lightHot)));
  const gem = new Mesh(new SphereGeometry(.0046, 14, 10), ink(TONE.lightHot));
  gem.position.z = .0128;
  const flare = glow(TONE.light, .12, .4);
  flare.position.z = .022;
  clasp.add(rete, rule, gem, flare);
  parent.add(clasp);

  const globes = [planet(.0150, 7, 0xd98f43), planet(.0225, 15, 0xf0bd6a), planet(.0115, 4, 0xe8d3ae)];
  const saturn = new Mesh(new TorusGeometry(.0335, .0021, 6, 48).scale(1, 1, .4), ink(0xffdfa6));
  saturn.rotation.set(1.22, .28, 0);
  globes[1].node.add(saturn);
  for (const g of globes) parent.add(g.node);
  const glint = glow(TONE.mint, .17, 0);
  parent.add(glint);
  const tether = new Mesh(new BoxGeometry(.0016, 1, .0016), ink(TONE.amber));
  parent.add(tether);

  const theta = [.10, 1.98, 5.55], speed = [.26, .13, .37];
  const p = new Vector3(), q = new Vector3(), n = new Vector3(), o = new Vector3(), axis = new Vector3(0, 1, 0);
  const stamp = new Object3D(), basis = new Matrix4(), tint = new Color();
  const amber = new Color(TONE.amber), mint = new Color(TONE.mint), pale = new Color(TONE.lightHot), warm = new Color(TONE.light);
  const post = new Vector3(.385, 1.665, .135);
  const seat = new Vector3();
  const sample = (a: number, target: Vector3) => {
    const s = a / (2 * pi) * COUNT, i = Math.floor(s);
    return target.lerpVectors(live[wrap(i)], live[wrap(i + 1)], s - i);
  };

  function update(f: Frame, t: number, phase: number, lift: number, voice: number) {
    const w = f.weight, wait = w['needs-you'], think = w.thinking, yes = w.approved;
    const drift = f.reduced ? 0 : f.dt * (1 - .985 * w.listening) * (1 - .8 * wait) * (1 + .7 * w.speaking + 1.2 * yes);
    // The air path tips with the voice and leans open while he attends.
    const dip = voice * .034 + .010 * sin(t * .8) * (1 - w.listening), open = .030 * w.listening - .018 * think;
    for (let i = 0; i < COUNT; i++) {
      const c = cos(2 * pi * i / COUNT), s = sin(2 * pi * i / COUNT);
      p.copy(air[i]);
      const far = .5 + .5 * c;
      p.y += far * (.8 * open - dip) - .3 * dip * s;
      p.addScaledVector(UP, .0035 * sin(3 * 2 * pi * i / COUNT + 1.3 * t) * (.4 + voice));
      // The end furthest from the clasp leaves the cloth last.
      const rise = smoothstep(lift * 1.55 - .55 * Math.abs(sin(pi * i / COUNT - CLASP / 2)), 0, 1);
      live[i].lerpVectors(flat[i], p, rise);
    }
    const r = lerp(.0016, .0022, lift);
    for (let i = 0; i < COUNT; i++) {
      p.subVectors(live[wrap(i + 1)], live[wrap(i - 1)]).normalize();
      n.copy(UP).addScaledVector(p, -UP.dot(p)).normalize();
      q.crossVectors(p, n);
      for (let j = 0; j < SIDES; j++) {
        const a = 2 * pi * j / SIDES, c = r * cos(a), s = r * sin(a), v = live[i];
        position.setXYZ(i * SIDES + j, v.x + n.x * c + q.x * s, v.y + n.y * c + q.y * s, v.z + n.z * c + q.z * s);
      }
      if (i % 2) continue;
      const k = i / 2, tall = (k % 6 ? .0085 : .019) * (.45 + .55 * lift);
      basis.makeBasis(p, n, q);
      stamp.quaternion.setFromRotationMatrix(basis);
      stamp.position.copy(live[i]);
      stamp.scale.set(.0013, tall, .0013);
      stamp.updateMatrix();
      ticks.setMatrixAt(k, stamp.matrix);
    }
    position.needsUpdate = true;
    ticks.instanceMatrix.needsUpdate = true;
    ticks.material.color.setHex(0x3a2718).lerp(warm, lift * (1 - .45 * wait));

    // Approval makes one full circuit and ends where it began, on the clasp.
    const lap = f.reduced ? .72 : limit(phase / 1.75);
    const eased = lap * lap * (3 - 2 * lap);
    rail.head.value = CLASP / (2 * pi) + eased;
    rail.mint.value = yes * (f.reduced ? 1 : 1 - smoothstep(phase, 1.6, 2.5));
    sample(rail.head.value * 2 * pi, glint.position);
    glint.material.opacity = .95 * rail.mint.value * lift;
    rail.lit.value = lift;
    rail.amber.value = wait;
    rail.pulse.value = voice;
    const landed = yes * (f.reduced ? .6 : smoothstep(phase, 1.45, 1.8) * (1 - .55 * smoothstep(phase, 2.1, 3.4)));

    for (let i = 0; i < 3; i++) {
      theta[i] = (theta[i] + drift * speed[i]) % (2 * pi);
      // Thinking draws them into conjunction on the near arc, evenly spaced.
      let gap = 2.28 + i * .34 - theta[i];
      gap -= 2 * pi * Math.round(gap / (2 * pi));
      const body = globes[i], a = theta[i] + gap * smoothstep(think, 0, 1);
      sample(a, p);
      const asks = i === 0 ? smoothstep(wait, 0, 1) : 0;
      if (i === 0) {
        sample(.42, q);
        o.copy(post);
        o.y += .009 * sin(2.1 * t);
        p.lerp(o, asks * lift);
        n.subVectors(p, q);
        const length = n.length();
        tether.visible = asks > .04 && length > .01;
        tether.position.addVectors(p, q).multiplyScalar(.5);
        tether.scale.set(1, Math.max(.001, length), 1);
        if (length > .001) tether.quaternion.setFromUnitVectors(axis, n.divideScalar(length));
      }
      body.node.position.copy(p);
      body.node.scale.setScalar((.62 + .38 * lift) * (1 + 1.0 * asks * (1 + .07 * sin(4.2 * t)) + .16 * think));
      body.globe.rotation.y = t * (.5 + .2 * i);
      body.node.rotation.z = -.35;
      tint.copy(warm).lerp(amber, asks);
      body.uniforms.signal.value.copy(tint);
      body.uniforms.heat.value = asks * .9;
      body.uniforms.lit.value = lift * (i ? 1 - .5 * wait : 1);
      body.halo.material.color.copy(tint);
      body.halo.material.opacity = lift * (.36 + .5 * asks + .22 * think + .25 * voice) * (i ? 1 - .6 * wait : 1);
    }
    saturn.material.color.setHex(0x4a3524).lerp(pale, lift * (1 - .5 * wait));

    sample(CLASP, seat);
    clasp.position.copy(seat);
    clasp.position.z -= .004;
    rete.rotation.z = .12 * t + .8 * think;
    p.subVectors(globes[think > .5 ? 1 : 0].node.position, seat);
    const aim = Math.atan2(-p.x, p.y);
    rule.rotation.z = lerp(.5 * sin(.35 * t) - .9, aim, Math.max(think, wait));
    gem.material.color.copy(pale).lerp(amber, wait).lerp(mint, landed).multiplyScalar(.25 + .75 * lift);
    flare.material.color.copy(warm).lerp(amber, wait).lerp(mint, landed);
    flare.material.opacity = lift * (.26 + .3 * voice + .72 * landed);
    flare.scale.setScalar(.12 + .12 * landed);
  }
  return { update, air, clasp };
}

// ---------------------------------------------------------------- the performance

export function create(): Candidate {
  const wool = cloth(), fabric = weave();
  const shawl = new Group();
  shawl.matrixAutoUpdate = false;
  const drapery = new Mesh(fabric, wool.material);
  drapery.frustumCulled = false;
  shawl.add(drapery);
  // Read the front of the finished folds on a 6 mm grid.
  const grid = new Map<number, number>(), points = fabric.getAttribute('position');
  const key = (x: number, y: number) => Math.round(x / .006) + 1000 * Math.round(y / .006);
  for (let i = 0; i < points.count; i++) {
    const k = key(points.getX(i), points.getY(i));
    grid.set(k, Math.max(grid.get(k) ?? -1, points.getZ(i)));
  }
  const surface = (x: number, y: number) => {
    let z = .10;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) z = Math.max(z, grid.get(key(x + i * .006, y + j * .006)) ?? 0);
    return z;
  };
  const sky = orrery(shawl, surface);

  // Where the working hand goes. Fingertips first, then the wrist behind them.
  const across = facing(new Vector3(.90, .22, .30), new Vector3(.18, -.42, -.90));
  const offer = facing(new Vector3(-.16, .30, .94), new Vector3(.20, .95, -.10));
  const ponder = facing(new Vector3(.42, .86, .10), new Vector3(.18, -.05, -.98));
  const heart = facing(new Vector3(.93, .30, .12), new Vector3(.10, -.06, -.99));
  const gather = facing(new Vector3(-.50, -.80, .20), new Vector3(-.30, .0, -.95));
  const near = sky.air[COUNT / 2];
  const turn = new Quaternion(), tip = new Vector3(), spot = new Vector3(), offset = new Vector3();
  const rigAxis = new Vector3(-.32, .04, 1.085).normalize();
  let fingers: Group | undefined, holding: Group | undefined;
  let figure: Group | undefined, torso: Group | undefined, swing = new Vector3();

  const play = () => (g: Gesture) => {
    const w = g.weight, wait = w['needs-you'];
    turn.copy(across).slerp(heart, w.approved).slerp(ponder, w.thinking).slerp(offer, limit(.92 * w.speaking + wait));
    tip.copy(near);
    tip.y += .004 * sin(1.79 * g.t + .5);
    tip.lerp(spot.set(-.050, 1.175, .235), w.listening);
    tip.lerp(spot.set(-.022, 1.492, .150), w.thinking);
    tip.lerp(spot.set(-.205, 1.205 + .055 * g.voice, .345 + .02 * g.voice), w.speaking);
    tip.lerp(spot.set(-.235, 1.215, .375), wait);
    tip.lerp(spot.set(.015, 1.290, .205), w.approved);
    offset.copy(PINCH).applyQuaternion(turn);
    g.left.copy(tip).sub(offset).addScaledVector(rigAxis, .051);
    g.right.copy(HAND);
    g.right.x += .006 * sin(.9 * g.t);
    g.yaw += -.10 * w.thinking;
    g.pitch += -.03 - .10 * w.thinking + .10 * g.voice * w.speaking;
  };

  const actor = perform({
    cut: 'tunic', sitter: 'ephemeris', finish: 'slice', anchor: 'orbit', bearing: -.10, spacing: .020, stride: .055, lean: .10,
    headpiece: astronomer,
    fittings({ body, head, figure: whole, finish: m }) {
      figure = whole;
      torso = body;
      const meshes = body.children.filter((c): c is Mesh => c instanceof Mesh);
      const hands = body.children.filter((c): c is Group => c instanceof Group && c !== head && c.children.length > 3);
      swing = kurta(meshes[0], meshes[2], body, m);
      meshes[1].visible = false;
      [holding, fingers] = hands;
      hand(holding, 1, m);
      hand(fingers, -1, m);
      const leather = finish(0x5a2f1c, .42, .08, 0x2a130a, .55);
      for (const part of whole.children) {
        if (!(part instanceof Mesh)) continue;
        if (part.material === m.hair) part.material = m.cloth;
        else if (part.material === m.face) part.material = leather;
      }
    },
  }, play);
  actor.root.add(shawl);

  const gatherAxis = new Quaternion(), wind = new Vector3(), vertical = new Vector3(0, 1, 0);
  let mood: Mood = 'idle', phase = 0;
  return {
    root: actor.root,
    update(f) {
      actor.update(f);
      if (!figure || !torso) return;
      const w = f.weight, live = !f.reduced, t = live ? f.time : 0;
      if (mood !== f.mood) phase = 0;
      mood = f.mood;
      phase = live ? phase + f.dt : 5;
      const voice = (live ? f.voice : .5) * w.speaking;
      const breath = sin(t * 1.79 + .5);
      const away = smoothstep(w.unbound, .1, .95);

      // He tips the shoulder which carries the orbit. The whole upper body goes with it.
      const roll = -.020 - .040 * w.thinking - .024 * voice + .018 * w.listening - .008 * breath;
      torso.rotation.z += roll;
      torso.position.x += .998 * sin(roll);
      const nod = live ? f.beat * w.approved * .10 : .05 * w.approved;
      torso.rotation.x += .5 * nod;
      torso.position.z -= .499 * sin(nod);
      fingers?.quaternion.copy(turn);
      holding?.quaternion.copy(gatherAxis.copy(gather));

      // The cloth keeps his shape while he is gone, turned a little less than he was.
      figure.rotation.y += .74 * w.unbound;
      figure.updateMatrix();
      torso.updateMatrix();
      offset.set(0, .46, 0).applyMatrix4(torso.matrix);
      swing.set(.012 - offset.x, 0, .004 - offset.z).applyAxisAngle(vertical, -torso.rotation.y).multiplyScalar(.9);
      wool.uniforms.swing.value.copy(swing);
      // Keep the rig's halo lamps inside the body, so it never washes over his back.
      for (const part of torso.children) if (part instanceof Sprite) part.position.z = 0;
      shawl.matrix.multiplyMatrices(figure.matrix, torso.matrix);
      shawl.matrixWorldNeedsUpdate = true;

      const u = wool.uniforms;
      u.clock.value = t;
      u.breath.value = breath * (1 - away);
      u.stir.value = Math.min(1.4, Math.hypot(f.travel.x, f.travel.z) + .6 * w.speaking * voice);
      const k = f.dt > 0 && live ? 1 - Math.exp(-6 * f.dt) : 1;
      wind.lerp(offset.set(live ? f.travel.x : 0, 0, live ? f.travel.z : 0).clampLength(0, 1.5), k);
      u.wind.value.copy(wind);
      u.reveal.value = smoothstep(f.presence, 0, .72);
      u.night.value = f.night;
      u.lit.value = 1 - away;
      const lift = smoothstep(f.presence, .62, 1) * (1 - away);
      sky.update(f, t, phase, lift, voice);
      u.clasp.value.copy(sky.clasp.position);
      const shown = f.presence > .12;
      for (const part of shawl.children) if (part !== drapery && part.type !== 'Mesh') part.visible = shown;
    },
  };
}
