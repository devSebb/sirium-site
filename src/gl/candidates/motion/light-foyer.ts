import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh,
  PlaneGeometry, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4, type IUniform,
} from 'three';
import { glow, TONE, type Candidate, type Mood } from '../kit';

/**
 * Foyer: a host who is a doorway.
 *
 * One calligraphic arch has the stance of a tall adult, broad at the shoulder and drawn in at the
 * waist. Five real ribs stand behind it. The last one holds a window whose shader follows each eye
 * ray into a corridor several metres long, so the depth moves correctly from every angle while the
 * figure stays 30 cm thick. Two door leaves turn on curved hinges and two hands work them.
 *
 * Every vertex is laid out upright and then passed through fold(), which bends the whole host at
 * the waist. The corridor is traced in the upright space, so it folds with the bow.
 */

const { PI, sin, cos, max, min, exp, sqrt } = Math;
const smooth = MathUtils.smoothstep;
const mix = MathUtils.lerp;

const TOP = 1.765, SPRING = 1.2, WIDE = .33, REAL = 4, PITCH = .07;
const WAIST = .66, SPINE = .5;

/** Half the width of the doorway at a height. */
function half(y: number) {
  if (y > SPRING) return WIDE * sqrt(max(0, 1 - ((y - SPRING) / (TOP - SPRING)) ** 2));
  return .25 + .08 * smooth(y, .42, SPRING) + .035 * (1 - smooth(y, 0, .42));
}

const COMMON = /* glsl */ `
  uniform float bow, narrow, tilt, clock, voice, dusk, sway, twist, open, mint, amber, orbZ, level, wave;
  uniform vec2 drift;
  const vec3 GOLD = vec3(1., .49, .105);
  const vec3 HOT = vec3(1., .80, .44);
  const vec3 MINT = vec3(.20, .92, .56);
  const vec3 AMBER = vec3(1., .40, .045);
  float ribScale(float k) { return .8 + .2 * exp(-.35 * k); }
  float ribZ(float k) { return -${PITCH} * min(k, ${REAL}.) - .25 * max(k - ${REAL}., 0.); }
  const float HEART = .98;
  // Beyond the window the corridor narrows toward the heart, deeper than any room.
  float converge(float k) { return 1. / (1. + .155 * max(k - 4., 0.)); }
  // xy is where the rib stands, z its roll about the heart.
  vec3 ribPose(float k) {
    float d = min(k, 11.);
    float near = min(k * .25, 1.);
    return vec3(
      drift.x * d * .025 + sway * .0045 * d * sin(clock * .83 - k * .52),
      drift.y * d * .012 + voice * .010 * near * sin(clock * 8. + k * 1.05),
      twist * near * (.085 + .012 * d) * sin(k * 1.9 + clock * .72));
  }
  vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c*p.x - s*p.y, s*p.x + c*p.y); }
  vec2 onRib(vec2 p, float k) {
    vec3 q = ribPose(k);
    float puff = 1. + voice * .035 * min(k * .3, 1.) * sin(clock * 8. - k * .8);
    return turn(p * ribScale(k) * vec2(puff, 1.) - vec2(0., HEART), q.z) * converge(k) + vec2(0., HEART) + q.xy;
  }
  vec3 mood(vec3 c, float k) {
    float w = exp(-.06 * pow(k - wave, 2.));
    c = mix(c, MINT * dot(c, vec3(.5, .42, .08)) * 1.45, mint * min(1., .08 + .85 * smoothstep(1., 4., k) + .8 * w));
    return mix(c, AMBER * dot(c, vec3(.6, .35, .05)) * 1.25, amber * smoothstep(.5, 4., k) * .85);
  }`;

const VERTEX = /* glsl */ `
  vec3 fold(vec3 p, out float a) {
    p.x = p.x * narrow + tilt * p.y * p.y;
    float u = p.y - ${WAIST}, r = ${SPINE} / bow;
    a = bow * clamp(u / ${SPINE}, 0., 1.);
    if (u <= 0.) return p;
    float rest = max(0., u - ${SPINE});
    float s = sin(a), c = cos(a);
    return vec3(p.x, ${WAIST} + r*s + rest*c - s*p.z, r*(1.-c) + rest*s + c*p.z);
  }
  vec3 foldDir(vec3 n, float a) { return vec3(n.x, cos(a)*n.y - sin(a)*n.z, sin(a)*n.y + cos(a)*n.z); }
  vec3 unfoldDir(vec3 n, float a) { return vec3(n.x, cos(a)*n.y + sin(a)*n.z, -sin(a)*n.y + cos(a)*n.z); }`;

type Uniforms = Record<string, IUniform>;

function light(shared: Uniforms, vertex: string, fragment: string, own: Uniforms = {}, depthWrite = false) {
  return new ShaderMaterial({
    uniforms: { ...shared, ...own },
    vertexShader: COMMON + VERTEX + vertex,
    fragmentShader: COMMON + fragment,
    transparent: true, premultipliedAlpha: true, depthWrite, side: DoubleSide,
  });
}

/** Growing buffers for one draw. `a` carries what each shader needs to know about a vertex. */
class Build {
  p: number[] = []; n: number[] = []; a: number[] = []; b: number[] = []; i: number[] = [];
  get at() { return this.p.length / 3; }
  add(p: number[], n: number[], a: number[], b: number[] = [0, 0, 0, 0]) {
    this.p.push(...p); this.n.push(...n); this.a.push(...a); this.b.push(...b);
  }
  grid(start: number, rows: number, columns: number) {
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < columns - 1; c++) {
      const q = start + r * columns + c;
      this.i.push(q, q + columns, q + 1, q + 1, q + columns, q + columns + 1);
    }
  }
  make() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.n, 3));
    g.setAttribute('a', new Float32BufferAttribute(this.a, 4));
    g.setAttribute('b', new Float32BufferAttribute(this.b, 4));
    g.setIndex(this.i);
    return g;
  }
}

/** The right side of the doorway from foot to crown, evenly spaced along its length. */
const outline = (() => {
  const raw: Vector2[] = [];
  for (let i = 0; i <= 400; i++) {
    // An angle over the crown, a height below it: neither crowds nor starves the curve.
    const t = i / 400;
    if (t < .6) raw.push(new Vector2(half(SPRING * t / .6), SPRING * t / .6));
    else {
      const q = (t - .6) / .4 * PI / 2;
      raw.push(new Vector2(WIDE * cos(q), SPRING + (TOP - SPRING) * sin(q)));
    }
  }
  const run = [0];
  for (let i = 1; i < raw.length; i++) run.push(run[i - 1] + raw[i].distanceTo(raw[i - 1]));
  const total = run[run.length - 1];
  const sample = (s: number) => {
    let i = 1;
    while (i < raw.length - 1 && run[i] < s * total) i++;
    const k = (s * total - run[i - 1]) / (run[i] - run[i - 1]);
    return raw[i - 1].clone().lerp(raw[i], k);
  };
  return Array.from({ length: 97 }, (_, i) => {
    const s = i / 96, p = sample(s);
    const d = sample(min(1, s + .004)).sub(sample(max(0, s - .004))).normalize();
    // The mirrored halves meet with a level tangent at the crown.
    if (i === 96) d.set(-1, 0);
    return { s, x: p.x, y: p.y, nx: d.y, ny: -d.x };
  });
})();

interface Strand { out: (s: number) => number; z: (s: number) => number; r: (s: number) => number; flat?: number; tone: number }

/** A swept strand that follows both sides of the arch. */
function strand(b: Build, k: number, { out, z, r, flat = 1, tone }: Strand, sides = 7) {
  for (const side of [1, -1]) {
    const start = b.at;
    for (const o of outline) {
      const radius = r(o.s), e = out(o.s);
      for (let j = 0; j <= sides; j++) {
        const q = j / sides * PI * 2, c = cos(q), v = sin(q);
        b.add([side * (o.x + o.nx * (e + c * radius)), o.y + o.ny * (e + c * radius), z(o.s) + v * radius * flat],
          [side * o.nx * c, o.ny * c, v], [o.s, k, tone, side]);
      }
    }
    b.grid(start, outline.length, sides + 1);
  }
}

function gateGeometry() {
  const b = new Build();
  // The leading line swells at the shoulder like a pressed pen and thins to the floor and crown.
  strand(b, 0, { out: s => .014 + .006 * sin(PI * s), z: () => .034, r: s => .0068 + .0125 * sin(PI * min(1, s * 1.06)) ** 1.6, tone: 0 }, 11);
  strand(b, 0, { out: s => -.014 - .010 * sin(PI * s), z: s => .014 - .02 * s, r: () => .0032, tone: 1 }, 6);
  strand(b, 0, { out: () => .002, z: () => -.044, r: s => .0042 + .003 * sin(PI * s), tone: 1 }, 7);
  // A hollow reveal turns between them and catches a broad soft light.
  for (const side of [1, -1]) {
    const start = b.at;
    for (const o of outline) for (let j = 0; j <= 8; j++) {
      const v = j / 8, dip = sin(PI * v) * .019;
      const e = mix(.012 + .006 * sin(PI * o.s), .002, v) - dip;
      const nz = cos(PI * v) * .62, nr = -sqrt(1 - nz * nz);
      b.add([side * (o.x + o.nx * e), o.y + o.ny * e, mix(.034, -.044, v)],
        [side * o.nx * nr, o.ny * nr, nz], [o.s, 0, 2, v]);
    }
    b.grid(start, outline.length, 9);
  }
  // Each side carries on past the crown. The two free ends cross like a folded lapel.
  for (const side of [1, -1]) {
    const start = b.at;
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, q = PI / 2 + t * (side > 0 ? .74 : .52);
      const lift = .014 + (side > 0 ? .021 * smooth(t, 0, .7) : .004 * t);
      const nx = cos(q), ny = sin(q);
      const x = (WIDE + lift) * nx, y = SPRING + (TOP - SPRING + lift) * ny;
      const radius = .0082 * (1 - t) ** .6 + .0005;
      for (let j = 0; j <= 8; j++) {
        const a = j / 8 * PI * 2;
        b.add([side * (x + nx * cos(a) * radius), y + ny * cos(a) * radius, .034 + side * .010 * sin(PI * min(1, t * 2) / 2) + sin(a) * radius],
          [side * nx * cos(a), ny * cos(a), sin(a)], [1 + t * .12, 0, 0, side]);
      }
    }
    b.grid(start, 31, 9);
  }
  return b.make();
}

function ribGeometry() {
  const b = new Build();
  for (let k = 1; k <= REAL; k++) {
    strand(b, k, { out: () => 0, z: () => 0, r: s => .0036 + .0032 * sin(PI * s), flat: 2.1, tone: 0 }, 7);
    strand(b, k, { out: () => -.017, z: () => .004, r: () => .0014, tone: 1 }, 5);
  }
  return b.make();
}

/** Fine threads run from the front gate to the window and the light runs along them. */
function threadGeometry() {
  const b = new Build();
  for (const side of [1, -1]) for (let line = 0; line < 7; line++) {
    const o = outline[[3, 15, 27, 39, 50, 61, 71, 81, 90][line]];
    const start = b.at;
    for (let i = 0; i <= 16; i++) for (let j = 0; j <= 4; j++) {
      const q = j / 4 * PI * 2, r = .0019;
      b.add([side * (o.x + o.nx * cos(q) * r), o.y + o.ny * cos(q) * r + sin(q) * r * .3, sin(q) * r * .2],
        [side * o.nx * cos(q), o.ny * cos(q), sin(q)], [o.s, i / 16 * REAL, 3, line]);
    }
    b.grid(start, 17, 5);
  }
  return b.make();
}

function leafGeometry() {
  const b = new Build();
  for (const side of [1, -1]) {
    const start = b.at;
    // position = height, distance from the hinge, thickness
    for (const o of outline) for (let j = 0; j <= 20; j++) b.add([o.x, o.y, 0], [0, 0, 1], [o.s, j / 20, 0, side]);
    b.grid(start, outline.length, 21);
    const edge = b.at;
    for (const o of outline) for (let j = 0; j <= 6; j++) {
      const q = j / 6 * PI * 2;
      b.add([o.x, o.y, 0], [cos(q), 0, sin(q)], [o.s, 1, 1, side]);
    }
    b.grid(edge, outline.length, 7);
  }
  return b.make();
}

function windowGeometry() {
  const b = new Build(), start = b.at;
  for (const o of outline) for (let j = 0; j <= 12; j++) b.add([o.x * (j / 6 - 1), o.y, 0], [0, 0, 1], [o.s, REAL, 0, j / 6 - 1]);
  b.grid(start, outline.length, 13);
  return b.make();
}

/** A left hand, fingers up, palm forward. Each finger is a line whose curl is solved in the shader. */
function handGeometry() {
  const b = new Build();
  const digits = [
    // x, y, z, heading, length, radius, curl
    [-.0300, .087, .001, -.13, .079, .0086, .88], [-.0100, .094, 0, -.035, .089, .0089, 1],
    [.0105, .090, 0, .05, .083, .0085, 1.10], [.0290, .078, .001, .15, .065, .0074, 1.22],
    [-.0255, .026, .006, -.74, .078, .0099, .62],
  ];
  digits.forEach(([x, y, z, heading, length, radius, curl], d) => {
    const start = b.at, rows = 22, cols = 10;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      // Joints are felt as slight swellings. The last rows round the fingertip.
      const cap = t > .88 ? sqrt(max(0, 1 - ((t - .88) / .12) ** 2)) : 1;
      const joint = 1 + .07 * exp(-(((t - .42) / .07) ** 2)) + .05 * exp(-(((t - .73) / .06) ** 2));
      const r = radius * (1 - .33 * t) * joint * cap;
      for (let j = 0; j <= cols; j++) {
        const q = j / cols * PI * 2;
        // The root is buried in the palm so that no gap opens as it bends.
        b.add([x, y, z], [cos(q) * r, r, sin(q) * r * .92], [heading, (t - .13) * length, curl / length, d], [t, cos(q), sin(q), 0]);
      }
    }
    b.grid(start, rows + 1, cols + 1);
  });
  const start = b.at, sections = [
    // y, centre x, half width, half thickness
    [-.050, .001, .0165, .0125], [-.030, .001, .0172, .0125], [-.012, 0, .0200, .0128], [.006, -.001, .0275, .0138],
    [.026, -.002, .0350, .0142], [.048, -.001, .0385, .0125], [.070, 0, .0388, .0108], [.086, 0, .0370, .0095], [.097, 0, .0290, .0066], [.101, 0, .012, .002],
  ];
  sections.forEach(([y, x, w, thick], i) => {
    for (let j = 0; j <= 20; j++) {
      const q = j / 20 * PI * 2, c = cos(q), v = sin(q);
      const cx = Math.sign(c) * Math.abs(c) ** .8;
      b.add([x + cx * w, y + (i > 6 ? -.010 * (x + cx * w > .01 ? (cx * w) / .037 : 0) : 0), v * thick - .002 * (1 - c * c) * (v > 0 ? 1 : 0)],
        [c * .55, 0, v], [0, 0, 0, 9], [y, c, v, 0]);
    }
  });
  b.grid(start, sections.length, 21);
  return b.make();
}

function armGeometry() {
  const b = new Build();
  for (let lane = 0; lane < 3; lane++) {
    const start = b.at;
    for (let i = 0; i <= 44; i++) for (let j = 0; j <= 8; j++) {
      const q = j / 8 * PI * 2;
      b.add([i / 44, cos(q), sin(q)], [0, 0, 0], [lane, 0, 0, 0]);
    }
    b.grid(start, 45, 9);
  }
  return b.make();
}

const SKIN = /* glsl */ `
  varying vec3 vN, vV; varying vec4 vA; varying vec4 vB;
  // Light with a warm body, so its shape survives in front of pale stone.
  vec4 lit(float energy, float body, float edge) {
    vec3 n = normalize(vN), v = normalize(vV);
    float f = abs(dot(n, v));
    float rim = pow(1. - f, 2.2);
    float key = pow(max(0., dot(n, normalize(vec3(-.45, .72, .55)))), 5.);
    vec3 c = mix(vec3(.50, .165, .028), GOLD, .35 + .55 * f) * body;
    c += HOT * (rim * edge + key * .55) + mix(GOLD, HOT, .55) * energy;
    return vec4(c, 1.);
  }`;

const OUT = /* glsl */ `
  gl_FragColor = vec4(c.rgb * level, c.a);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;`;

interface HandPose { p: Vector3; f: Vector3; n: Vector3; curl: number; spread: number }

export function create(): Candidate {
  const root = new Group(), figure = new Group();
  root.add(figure);
  const u = {
    bow: { value: .002 }, narrow: { value: 1 }, tilt: { value: 0 }, clock: { value: 0 }, voice: { value: 0 },
    dusk: { value: 0 }, sway: { value: 1 }, twist: { value: 0 }, open: { value: 1 }, mint: { value: 0 }, amber: { value: 0 },
    orbZ: { value: 0 }, level: { value: 1 }, wave: { value: 0 }, drift: { value: new Vector2() },
    grow: { value: 1 }, deep: { value: 1 }, doors: { value: new Vector2(1, 1) }, leaf: { value: 1 }, orb: { value: new Vector4() },
  };
  const show = (geometry: BufferGeometry, material: ShaderMaterial, order: number, parent: Group = figure) => {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    // All movement happens in the vertex shader, outside the bounds Three can see.
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };

  // The corridor, traced per pixel from the last real rib.
  show(windowGeometry(), light(u, /* glsl */ `
    attribute vec4 a;
    varying vec3 vP, vD; varying vec2 vS;
    void main() {
      vec3 p = vec3(onRib(position.xy, ${REAL}.), ribZ(${REAL}.));
      p.y = max(p.y, .004);
      float bend;
      vec3 q = fold(p, bend);
      vec3 eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
      vP = p; vD = unfoldDir(q - eye, bend); vS = vec2(a.w, a.x);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
    }`, /* glsl */ `
    uniform float deep, grow;
    uniform vec4 orb;
    varying vec3 vP, vD; varying vec2 vS;
    // Signed distance to the doorway. Negative is inside.
    float door(vec2 p) {
      float x = abs(p.x);
      if (p.y > ${SPRING.toFixed(3)}) {
        vec2 r = vec2(${WIDE}, ${(TOP - SPRING).toFixed(3)}), q = vec2(x, p.y - ${SPRING.toFixed(3)}) / r;
        float l = max(length(q), .001);
        return (l - 1.) * l / max(length(q / r), .001);
      }
      return x - (.25 + .08 * smoothstep(.42, ${SPRING.toFixed(3)}, p.y) + .035 * (1. - smoothstep(0., .42, p.y)));
    }
    vec2 toRib(vec2 p, float k) {
      vec3 q = ribPose(k);
      return (turn(p - vec2(0., HEART) - q.xy, -q.z) / converge(k) + vec2(0., HEART)) / ribScale(k);
    }
    void main() {
      vec3 d = vD; d.z = -max(abs(d.z), .05);
      float dist = length(d);
      float pixel = max(length(vec2(dFdx(vP.x), dFdy(vP.x))), length(vec2(dFdx(vP.y), dFdy(vP.y))));
      vec3 c = vec3(0.); float see = 1., last = -.0001, lastZ = vP.z; vec2 lastQ = toRib(vP.xy, 4.); last = min(-.0001, max(door(lastQ), -lastQ.y));
      for (int i = 1; i <= 13; i++) {
        float j = float(i), k = ${REAL}. + j, z = ribZ(k), t = (z - vP.z) / d.z;
        vec2 p = vP.xy + d.xy * t, q = toRib(p, k);
        float narrowing = converge(k) * ribScale(k);
        float jamb = door(q), f = max(jamb, -q.y), fade = exp(-j * .085);
        float px = pixel * (1. + t) / narrowing;
        float near = exp(-pow((z - orbZ) / .32, 2.));
        float pulse = 1. + voice * 2.6 * pow(.5 + .5 * sin(clock * 6.5 + j * 1.1), 3.);
        // Where the ray leaves the corridor it lands on the wall or floor between two ribs.
        if (f > 0. && last <= 0.) {
          float m = last / (last - f), hz = mix(lastZ, z, m);
          vec2 h = mix(lastQ, q, m);
          float beside = exp(-abs(hz - orbZ) * 2.4);
          vec3 panel;
          if (-q.y > jamb) {
            // Polished floor: a runner down the middle, each rib mirrored at its own foot.
            float runner = smoothstep(.012 + px, 0., abs(abs(h.x) - .13));
            panel = GOLD * (.13 + .40 * pow(m, 3.) + .30 * pow(1. - m, 4.) + .42 * runner + .5 * exp(-h.x * h.x * 60.) * (.35 + beside));
          } else {
            float seam = smoothstep(.06 + px * 6., 0., abs(fract(h.y * 5.5) - .5)) * .16;
            panel = mix(GOLD, HOT, .2) * (.045 + .26 * pow(m, 4.) + seam + .13 * pow(1. - m, 5.));
          }
          c += see * fade * mood(panel * (.6 + 1.7 * beside), k);
          see *= .16;
        }
        float w = .0074 + px * .6;
        float line = smoothstep(w, w * .3, abs(f + .006)) * min(1., .010 / w + .3);
        float inner = smoothstep(px * 1.3 + .0014, 0., abs(f + .034)) * .4;
        float bloom = exp(-abs(f) * 30.) * .11;
        c += see * fade * pulse * mood(mix(GOLD, HOT, .30 + .5 * near) * ((line + inner) * (.95 + 1.5 * near) + bloom), k);
        last = f; lastZ = z; lastQ = q;
      }
      // Morning at the far end, with slow shafts that turn around the vanishing point.
      vec2 e = vP.xy + d.xy * ((-3.75 - vP.z) / d.z);
      vec2 g = (e - vec2(0., HEART + .08)) / vec2(.10, .25);
      float away = length(g), angle = atan(g.x, g.y);
      float shaft = .5 + .5 * sin(angle * 7. + clock * .21 + 1.7 * sin(angle * 3. - clock * .13));
      c += mood(HOT * exp(-away * away * 1.5) * .95 + GOLD * (.13 * exp(-away * .75) + shaft * shaft * exp(-away * .42) * .17), 12.);
      // The small companion light, wherever it has gone inside.
      vec3 to = orb.xyz - vP;
      float along = max(0., dot(to, d) / dot(d, d));
      float miss = length(to - d * along) / (1. + .12 * along * dist);
      c += orb.w * (HOT * 2.6 * exp(-miss * miss * 2600.) + GOLD * (.62 * exp(-miss * 17.)));
      float ready = smoothstep(1. - deep - .04, 1.04 - deep, 1. - abs(vS.x) * .5 - vS.y * .3);
      float alpha = ready * mix(.86, .80, dusk);
      // A dark amber distance gives the ribs something to shine against by day.
      vec4 o = vec4((c * mix(1.0, .92, dusk) + vec3(.050, .017, .006)) , alpha);
      o.rgb = o.rgb / (1. + .22 * max(o.r, max(o.g, o.b)));
      gl_FragColor = vec4(o.rgb * level, o.a);
      #include <colorspace_fragment>
      gl_FragColor.rgb *= gl_FragColor.a;
    }`), 1);

  // Gate, ribs and threads share a skin with a stroke of light that follows each contour.
  const frame = light(u, /* glsl */ `
    attribute vec4 a;
    varying vec3 vN, vV; varying vec4 vA, vB;
    void main() {
      float k = a.y;
      vec3 p = vec3(onRib(position.xy, k), ribZ(k) + position.z);
      p.y = max(p.y, .003);
      float bend; vec3 q = fold(p, bend);
      vec4 m = modelViewMatrix * vec4(q, 1.);
      vN = normalMatrix * foldDir(normal, bend); vV = -m.xyz; vA = a; vB = vec4(p, 0.);
      gl_Position = projectionMatrix * m;
    }`, SKIN + /* glsl */ `
    uniform float grow, deep;
    void main() {
      float s = vA.x, k = vA.y, tone = vA.z;
      float reach = k < .01 || tone > 2.5 ? grow * 1.14 : (deep * 1.9 - k * .2) * 1.05;
      if (s > reach) discard;
      if (tone > 2.5 && k > deep * 4.) discard;
      float head = grow < .999 ? exp(-(reach - s) * 24.) : 0.;
      // Two strokes leave the feet together and close at the crown.
      float beat = fract(clock * .13 - k * .055);
      float stroke = exp(-abs(s - beat * 1.35 + .12) * 15.);
      float near = exp(-pow((vB.z - orbZ) / .075, 2.));
      vec4 c;
      if (tone > 2.5) {
        float run = exp(-abs(fract(k * .25 - clock * .19 + vA.w * .37) - .5) * 13.);
        c = lit(.22 + run * .9 + near * .5, .7, .3); c.a = .34 + .5 * run;
      } else if (tone > 1.5) {
        // Hair-fine flutes wind through the hollow of the frame.
        float flute = pow(.5 + .5 * sin(vA.w * 44. + s * 9.), 5.);
        c = lit(stroke * .55 + flute * .16 + voice * .2, .36, .26);
        c.a = .60 + .22 * flute + .18 * stroke;
      } else if (k < .5) {
        // The leading line is a shell of light around a brighter filament, with a fine twist cut into it.
        float face = abs(dot(normalize(vN), normalize(vV)));
        float cut = smoothstep(.30, .0, abs(fract(s * 46. + face * .9) - .5)) * (1. - face * .5);
        float filament = smoothstep(.80, .985, face);
        c = lit((tone < .5 ? .10 + 1.25 * filament + .20 * cut : .30) + stroke * .9 + head + voice * .28, .80, .55); c.a = tone < .5 ? .97 : .9;
      } else {
        float order = exp(-k * .10);
        c = lit((.07 + near * .85 + stroke * .7 + voice * .25) * order, .60 * order, .50 * order);
        c.a = tone < .5 ? .84 : .62;
      }
      c.rgb = mood(c.rgb, k);
      c.rgb /= 1. + .14 * max(c.r, max(c.g, c.b));
      ${OUT}
    }`);
  show(threadGeometry(), frame, 2);
  show(ribGeometry(), frame, 3);
  show(gateGeometry(), frame, 5);

  // Doors turn about the curve of the frame, so each one opens like a page with a shaped spine.
  show(leafGeometry(), light(u, /* glsl */ `
    attribute vec4 a;
    uniform vec2 doors;
    varying vec3 vN, vV; varying vec4 vA, vB;
    void main() {
      float right = step(0., a.w), th = mix(doors.y, doors.x, right);
      // The lower hem follows late. It has the weight of cloth and none of the wrinkles.
      th += .10 * sin(clock * .9 + a.w + position.y * 2.1) * sway * (1. - a.x) + .13 * (1. - a.x) * a.x;
      float w = position.x * .985, r = w * a.y * .9;
      float curl = .10 * sin(3.14159 * a.y) * sin(th) * w;
      vec2 L = vec2(-cos(th), sin(th)), N = vec2(sin(th), cos(th));
      vec2 h = vec2(w, .018) + L * r + N * curl;
      vec3 n = vec3(N.x, 0., N.y);
      if (a.z > .5) {
        float fat = .0022 + .0030 * sin(3.14159 * min(a.x, 1.));
        h += (L * normal.x + N * normal.z) * fat;
        n = vec3(L.x * normal.x + N.x * normal.z, 0., L.y * normal.x + N.y * normal.z);
      }
      n.x *= a.w;
      vec3 p = vec3(h.x * a.w, max(position.y, .006), h.y);
      float bend; vec3 q = fold(p, bend);
      vec4 m = modelViewMatrix * vec4(q, 1.);
      vN = normalMatrix * foldDir(n, bend); vV = -m.xyz; vA = a; vB = vec4(p, w);
      gl_Position = projectionMatrix * m;
    }`, SKIN + /* glsl */ `
    uniform float leaf;
    uniform vec4 orb;
    void main() {
      if (vA.x > leaf * 1.2) discard;
      vec4 c;
      if (vA.z > .5) {
        float run = exp(-abs(fract(clock * .17 + .35) * 1.5 - .2 - vA.x) * 11.);
        c = lit(.42 + .8 * run + voice * .3, .9, .7); c.a = .96;
      } else {
        float f = abs(dot(normalize(vN), normalize(vV)));
        float x = vA.y * vB.w * .9;
        float w = fwidth(x) + .0007;
        // Reeded glass: close lines toward the free edge, wide ones near the hinge.
        float q = pow(vA.y, 1.55) * 13.;
        float reed = smoothstep(fwidth(q) * 1.2 + .035, 0., abs(fract(q) - .5));
        float border = smoothstep(w * 1.6, 0., abs(vB.w * .9 - x - .016)) + smoothstep(w * 1.6, 0., abs(x - .014));
        float lamp = exp(-distance(vB.xyz, orb.xyz) * 5.);
        float sheen = pow(.5 + .5 * sin(vB.y * 4.2 - clock * .55 + vA.y * 2.6), 6.);
        float glow = .05 + .17 * reed + .36 * border + .20 * sheen + .75 * lamp + .42 * pow(1. - f, 3.);
        c = vec4(mix(GOLD, HOT, .30 + .3 * lamp) * (glow * 1.35 + .22), .09 + .17 * reed + .36 * border + .12 * sheen + .17 * lamp + .22 * pow(1. - f, 3.));
      }
      c.rgb = mood(c.rgb, .8); c.rgb /= 1. + .14 * max(c.r, max(c.g, c.b));
      ${OUT}
    }`), 4);

  // Hands and arms.
  const handShape = handGeometry(), armShape = armGeometry();
  const sides = [1, -1].map(side => {
    const own = {
      place: { value: new Matrix4() }, curl: { value: .4 }, spread: { value: 0 }, bodyAlpha: { value: 1 }, lift: { value: 0 },
      p0: { value: new Vector3() }, p1: { value: new Vector3() }, p2: { value: new Vector3() }, p3: { value: new Vector3() },
      side: { value: side },
    };
    const skin = SKIN + /* glsl */ `
      uniform float bodyAlpha, lift;
      void main() {
        if (bodyAlpha < .01) discard;
        // Contours wrap each finger. The palm holds a faint pool of its own.
        float t = vB.x, arm = step(8.5, vA.w) * step(vA.w, 9.5);
        float mark = vA.w > 9.5 ? .0 : arm > .5 ? .13 * smoothstep(.2, 0., abs(fract(t * 95.) - .5)) : .22 * smoothstep(.22, 0., abs(fract(t * 10.) - .5));
        float run = vA.w > 9.5 ? exp(-abs(fract(clock * .21) * 1.6 - .2 - t) * 9.) : 0.;
        vec4 c = lit(.20 + mark + run * .65 + lift * smoothstep(-.2, 1., vB.z) * .5 + (vA.w < 5. ? t * .16 : 0.), .92, .95);
        c.a = bodyAlpha * .97;
        c.rgb = mood(c.rgb, .5); c.rgb /= 1. + .14 * max(c.r, max(c.g, c.b));
        ${OUT}
      }`;
    const hand = show(handShape, light(u, /* glsl */ `
      attribute vec4 a, b;
      uniform mat4 place; uniform float curl, spread;
      varying vec3 vN, vV; varying vec4 vA, vB;
      void main() {
        vec3 p = position, n = normal;
        if (a.w < 5.) {
          bool thumb = a.w > 3.5;
          float head = a.x * (thumb ? 1. + spread * .25 : 1. + spread * 1.5);
          vec3 F = vec3(sin(head), cos(head), 0.), X = vec3(F.y, -F.x, 0.);
          vec3 N = normalize(thumb ? vec3(.62, -.16, .76) : vec3(0., 0., 1.)); N = normalize(N - F * dot(N, F)); X = cross(F, N);
          // A small ripple through the fingers keeps a held pose alive.
          float bendy = max(.05, curl + .055 * sin(clock * 1.35 - a.w * .62) * sway) * a.z;
          float s = a.y, q = bendy * max(s, 0.);
          vec3 T = F * cos(q) + N * sin(q), M = N * cos(q) - F * sin(q);
          p += s < 0. ? F * s : (F * sin(q) + N * (1. - cos(q))) / bendy;
          p += X * normal.x + M * normal.z;
          n = X * b.y + M * b.z;
          n = normalize(n + T * smoothstep(.86, 1., b.x) * 1.3);
        }
        vec3 r = (place * vec4(p, 1.)).xyz;
        float bend; vec3 q = fold(r, bend);
        vec4 m = modelViewMatrix * vec4(q, 1.);
        vN = normalMatrix * foldDir(mat3(place) * n, bend); vV = -m.xyz; vA = a; vB = b;
        gl_Position = projectionMatrix * m;
      }`, skin, own, true), 7);
    const arm = show(armShape, light(u, /* glsl */ `
      attribute vec4 a;
      uniform vec3 p0, p1, p2, p3;
      varying vec3 vN, vV; varying vec4 vA, vB;
      void main() {
        float t = position.x, i = 1. - t;
        vec3 c = i*i*i*p0 + 3.*i*i*t*p1 + 3.*i*t*t*p2 + t*t*t*p3;
        vec3 T = normalize(3.*i*i*(p1-p0) + 6.*i*t*(p2-p1) + 3.*t*t*(p3-p2));
        vec3 A = normalize(cross(T, vec3(.21, .13, .97))), B = cross(T, A);
        // One sinew and two finer lines wind from the frame to the wrist.
        float turn = t * 5.2 + a.x * 3.14159 + .4, out1 = a.x < .5 ? 0. : .0165 * sin(3.14159 * t);
        float r = a.x < .5 ? mix(.0085, .0150, smoothstep(0., .92, t)) + .0035 * sin(3.14159 * t) : .0019;
        vec3 n = A * position.y + B * position.z;
        vec3 q = fold(c + (A * cos(turn) + B * sin(turn)) * out1 + n * r, turn);
        vec4 m = modelViewMatrix * vec4(q, 1.);
        vN = normalMatrix * foldDir(n, turn); vV = -m.xyz; vA = vec4(0., 0., 0., 10.); vB = vec4(t, 0., 0., 0.);
        gl_Position = projectionMatrix * m;
      }`, skin, own, true), 6);
    return { side, own, hand, arm, now: undefined as HandPose | undefined };
  });

  // The welcome mat: the doorway's own light, laid on the floor with the shadows of its ribs.
  const mat = new PlaneGeometry(1.02, .84, 1, 1).rotateX(-PI / 2).translate(0, .005, .14);
  show(mat, light(u, `
    varying vec2 vP;
    void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, position.y, position.z, 1.); }`, `
    uniform float leaf;
    varying vec2 vP;
    void main() {
      float z = max(0., vP.y) / .56, w = (.25 + .20 * z) * narrow * mix(.25, 1., open);
      float inside = smoothstep(.05 + z * .06, 0., abs(vP.x) - w + .05);
      float bars = .55 + .45 * sin(vP.y * 62. - clock * .8);
      float a = inside * (1. - smoothstep(.1, 1., z)) * (.30 + .24 * bars) * leaf;
      vec4 c = vec4(mood(mix(GOLD, HOT, .35), 1.), a * mix(.7, .85, dusk));
      ${OUT}
    }`), 0);

  // The companion light, when it is out in the room.
  const orb = new Group();
  const core = new Mesh(new SphereGeometry(.0165, 24, 16), new ShaderMaterial({
    uniforms: { tint: { value: new Color() }, level: { value: 1 } }, transparent: true,
    vertexShader: 'varying float f; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); f=abs(dot(normalize(normalMatrix*normal),normalize(-p.xyz))); gl_Position=projectionMatrix*p; }',
    fragmentShader: `uniform vec3 tint; uniform float level; varying float f;
      void main(){ gl_FragColor=vec4(mix(tint*1.1,vec3(1.,.97,.88),smoothstep(.0,.45,f)),level);
      #include <colorspace_fragment>
      }`,
  }));
  const halo = glow(TONE.light, .34, .8), flare = glow(TONE.lightHot, .10, .9);
  core.renderOrder = 9; halo.renderOrder = flare.renderOrder = 10;
  orb.add(core, halo, flare);
  figure.add(orb);
  const aura = glow(TONE.light, 1.5, .1);
  aura.position.set(0, 1.12, -.2);
  aura.renderOrder = -1;
  figure.add(aura);

  const foldPoint = (p: Vector3) => {
    const bow = u.bow.value, y = p.y - WAIST;
    p.x = p.x * u.narrow.value + u.tilt.value * p.y * p.y;
    if (y <= 0) return p;
    const a = bow * min(1, y / SPINE), r = SPINE / bow, rest = max(0, y - SPINE), z = p.z;
    p.y = WAIST + r * sin(a) + rest * cos(a) - sin(a) * z;
    p.z = r * (1 - cos(a)) + rest * sin(a) + cos(a) * z;
    return p;
  };

  // Pose book, for the side at +X. The other side is the same drawing mirrored.
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const pose = (p: Vector3, f: Vector3, n: Vector3, curl: number, spread: number): HandPose => ({ p, f, n, curl, spread });
  const hold = pose(v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), .62, .1);
  const book: Record<Mood, [HandPose, HandPose]> = {
    idle: [hold, hold],
    listening: [hold, pose(v(.385, 1.335, .075), v(.10, .97, .10), v(-.42, .05, .90), .52, -.35)],
    thinking: [
      pose(v(.088, .985, .315), v(-.30, .94, .06), v(-.80, -.22, .52), .34, .4),
      pose(v(.088, .985, .315), v(-.30, .94, .06), v(-.80, -.22, .52), .34, .4),
    ],
    speaking: [pose(v(.335, 1.10, .20), v(.52, .74, .30), v(-.42, .12, .90), .40, .8), hold],
    'needs-you': [pose(v(.318, 1.075, .15), v(.86, .20, .34), v(-.22, .95, .16), .42, .55), hold],
    approved: [
      pose(v(.395, .845, .03), v(.72, -.52, .22), v(.10, .28, .94), .28, .5),
      pose(v(.155, .955, .215), v(-.96, .13, .06), v(-.08, .05, -.98), .34, -.1),
    ],
    unbound: [hold, hold],
  };
  const doorsFor: Record<Mood, [number, number]> = {
    idle: [1.06, 1.06], listening: [1.72, 1.72], thinking: [.44, .44], speaking: [1.42, 1.18],
    'needs-you': [1.62, .42], approved: [2.02, 1.92], unbound: [.05, .05],
  };
  const MOODLIST = Object.keys(book) as Mood[];
  const target = pose(v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), 0, 0);
  const grip = pose(v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), 0, 0);
  const X = v(0, 0, 0), wrist = v(0, 0, 0), elbow = v(0, 0, 0), shoulder = v(0, 0, 0), light3 = v(0, 0, 0), place = v(0, 0, 0);
  const mirror = new Matrix4(), basis = new Matrix4();
  const gold = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint), tint = new Color();
  const state = { bow: .002, right: 1, left: 1, yaw: 0, tilt: 0, driftX: 0, driftY: 0, twist: 0, sway: 1 };
  let last: Mood = 'idle', since = 9, first = true;

  return { root, update(f) {
    const w = f.weight, still = f.reduced, t = still ? 3.1 : f.time, dt = still || first ? 0 : f.dt;
    if (f.mood !== last) since = 0; else since += f.dt;
    if (still) since = 9;
    last = f.mood; first = false;
    const ease = (now: number, to: number, rate: number) => dt <= 0 ? (still || f.dt === 0 ? to : now) : MathUtils.damp(now, to, rate, dt);
    const here = MathUtils.clamp(f.presence, 0, 1), away = w.unbound, ask = w['needs-you'], yes = w.approved;
    const voice = still ? .35 * w.speaking : f.voice;
    const beat = still ? 0 : f.beat;
    root.visible = here > .001;

    // Attention: the frame turns first, the doors settle after it.
    state.yaw = ease(state.yaw, f.look.yaw * (.2 * w.idle + .92 * w.listening + .7 * w.speaking + .45 * ask + .15 * w.thinking) + .10 * ask * -1 + .035 * sin(t * .47) * (still ? 0 : 1), 6);
    figure.rotation.y = state.yaw - .35 * away;
    const greeting = sin(PI * smooth(here, .5, 1)) * .34;
    state.bow = ease(state.bow, .035 + .018 * sin(t * .92) + .12 * w.listening + .11 * w.thinking + .05 * ask + .58 * yes
      + max(0, f.look.pitch) * .25 * (w.listening + w.speaking) - .03 * away, 5.2);
    u.bow.value = max(.003, state.bow + greeting + .05 * voice * w.speaking + .06 * beat * (w.listening + ask));
    // Hips travel back as the shoulders come forward.
    figure.position.z = -.23 * max(0, u.bow.value - .05);
    state.tilt = ease(state.tilt, (still ? 0 : -.075 * MathUtils.clamp(f.travel.x, -1, 1)) + .012 * sin(t * .61) * w.idle - .028 * w.listening + .030 * ask, 5);
    u.tilt.value = state.tilt;
    state.driftX = ease(state.driftX, still ? 0 : -f.travel.x, 4);
    state.driftY = ease(state.driftY, still ? 0 : -f.travel.y, 4);
    u.drift.value.set(state.driftX, state.driftY);
    state.twist = ease(state.twist, w.thinking * 1.0, 4);
    u.twist.value = state.twist;
    state.sway = ease(state.sway, .15 + .85 * (w.idle + .7 * w.speaking + .5 * w.thinking), 4);
    u.sway.value = state.sway;
    u.narrow.value = 1 - .90 * smooth(away, .15, 1);
    u.clock.value = t;
    u.voice.value = voice;
    u.dusk.value = f.night;
    u.mint.value = yes;
    u.amber.value = ask;
    u.wave.value = yes > .02 ? min(16, since * 9) : 0;
    u.level.value = mix(1, .92, away) * (1 + .08 * f.night);

    // Arrival is drawn in order: contour, depth, doors, hands.
    u.grow.value = smooth(here, 0, .55);
    u.deep.value = smooth(here, .28, .8);
    u.leaf.value = smooth(here, .42, .9);
    const handed = smooth(here, .55, .92) * (1 - smooth(away, .05, .5));

    let right = 0, left = 0;
    for (const m of MOODLIST) { right += w[m] * doorsFor[m][0]; left += w[m] * doorsFor[m][1]; }
    const breath = .065 * sin(t * .74) * (w.idle + w.speaking * .5);
    const shut = smooth(here, .55, 1);
    const sweep = still ? 0 : -f.travel.x * .22;
    state.right = ease(state.right, (right + breath) * mix(.12, 1, shut) + sweep, 5.5);
    state.left = ease(state.left, (left + breath) * mix(.12, 1, shut) - sweep, 4.8);
    u.doors.value.set(state.right, state.left);
    u.open.value = min(1, (state.right + state.left) * .5);

    for (const s of sides) {
      const i = s.side > 0 ? 0 : 1, th = i ? state.left : state.right;
      // Where this door's free edge is now, and how a hand lies across it.
      const y = 1.03, h = half(y) * .985, r = h * .9, c = cos(th), d = sin(th);
      grip.f.set(-c * .86, .50, d * .86).normalize();
      grip.n.set(-d, 0, -c);
      grip.p.set(h - c * r + d * .020, y, .018 + d * r + c * .020).addScaledVector(grip.f, -.112);
      grip.curl = .72; grip.spread = .15;
      target.p.set(0, 0, 0); target.f.set(0, 0, 0); target.n.set(0, 0, 0); target.curl = target.spread = 0;
      for (const m of MOODLIST) {
        const from = book[m][i] === hold ? grip : book[m][i], k = w[m];
        target.p.addScaledVector(from.p, k); target.f.addScaledVector(from.f, k); target.n.addScaledVector(from.n, k);
        target.curl += from.curl * k; target.spread += from.spread * k;
      }
      if (i === 0) {
        // The speaking hand marks a phrase, never every syllable.
        const phrase = still ? .4 : .5 + .5 * sin(t * 2.3);
        target.p.y += w.speaking * (.055 * phrase + .018 * voice);
        target.p.x += w.speaking * .02 * sin(t * 1.15);
        target.curl -= w.speaking * .18 * phrase;
        target.p.y += ask * .010 * sin(t * 1.5);
      } else target.p.y += w.listening * .006 * sin(t * 1.1);
      target.curl += w.thinking * .07 * sin(t * 2.1 + i);
      const now = s.now ??= pose(target.p.clone(), target.f.clone(), target.n.clone(), target.curl, target.spread);
      const k = still || f.dt === 0 ? 1 : 1 - exp(-7.5 * f.dt);
      now.p.lerp(target.p, k); now.f.lerp(target.f, k); now.n.lerp(target.n, k);
      now.curl = mix(now.curl, target.curl, k); now.spread = mix(now.spread, target.spread, k);
      target.f.copy(now.f).normalize();
      target.n.copy(now.n).addScaledVector(target.f, -now.n.dot(target.f)).normalize();
      X.crossVectors(target.f, target.n);
      const size = 1.16 * max(.001, mix(.55, 1, handed));
      basis.makeBasis(X, target.f, target.n).scale(place.setScalar(size)).setPosition(now.p);
      s.own.place.value.copy(mirror.makeScale(s.side, 1, 1)).multiply(basis);
      s.own.curl.value = now.curl; s.own.spread.value = now.spread;
      s.own.bodyAlpha.value = handed;
      s.own.lift.value = i === 0 ? ask : 0;
      s.hand.visible = s.arm.visible = handed > .01;

      // The arm leaves the frame at the shoulder and swings through a relaxed elbow.
      shoulder.set(half(1.27) + .012, 1.27, .034);
      wrist.copy(now.p).addScaledVector(target.f, -.045 * size);
      const span = shoulder.distanceTo(wrist), slack = sqrt(max(.0016, .245 ** 2 - (span / 2) ** 2));
      elbow.copy(shoulder).lerp(wrist, .5);
      elbow.x = min(.47, elbow.x + slack * .72); elbow.y -= slack * .72; elbow.z += .02;
      s.own.p0.value.copy(shoulder);
      s.own.p1.value.copy(shoulder).lerp(elbow, .92);
      s.own.p2.value.copy(wrist).addScaledVector(target.f, -min(.16, span * .55)).lerp(elbow, .45);
      s.own.p3.value.copy(wrist);
      for (const q of [s.own.p0.value, s.own.p1.value, s.own.p2.value, s.own.p3.value]) q.x *= s.side;
    }

    // The companion light waits at the threshold, then darts inside and comes back with news.
    const lap = (t * .115 + .12) % 1;
    const inside = smooth(lap, .52, .68) * (1 - smooth(lap, .80, .97));
    light3.set(.045 * sin(t * .9), 1.31 + .022 * sin(t * 1.4), .10).multiplyScalar(1);
    light3.z = mix(.10, -2.7, inside); light3.x += .10 * sin(inside * PI * 3); light3.y -= .16 * inside;
    light3.multiplyScalar(w.idle);
    const think = .5 - .5 * cos(t * 1.15);
    light3.x += w.thinking * .15 * sin(t * 2.3); light3.y += w.thinking * (1.18 + .20 * sin(t * 1.7)); light3.z += w.thinking * mix(-.42, -2.3, think);
    light3.y += w.listening * (1.43 + .006 * sin(t * 1.2)); light3.z += w.listening * .17; light3.x += w.listening * .05 * f.look.yaw;
    light3.y += w.speaking * (1.36 + .055 * voice); light3.z += w.speaking * (.11 + .05 * voice);
    light3.x += ask * .405; light3.y += ask * (1.245 + .014 * sin(t * 1.5)); light3.z += ask * .195;
    // On approval it carries the answer all the way down the corridor.
    const sent = smooth(since, .35, 1.7);
    light3.y += yes * mix(1.3, 1.0, sent); light3.z += yes * mix(.1, -2.4, sent);
    light3.y += away * .92; light3.z += away * .02;
    if (here < 1) { light3.z = mix(-2.6, light3.z, smooth(here, .45, .95)); light3.y = mix(1.05, light3.y, smooth(here, .45, .95)); }
    u.orbZ.value = light3.z;
    const outside = smooth(light3.z, -.36, -.20);
    u.orb.value.set(light3.x, light3.y, light3.z, (1 - outside) * smooth(here, .35, .6));
    orb.position.copy(foldPoint(light3));
    orb.visible = outside > .01;
    tint.copy(gold).lerp(amber, ask).lerp(mint, yes);
    core.material.uniforms.tint.value.copy(tint);
    core.material.uniforms.level.value = outside;
    core.scale.setScalar(1 + .30 * voice + .32 * ask - .35 * away);
    halo.material.color.copy(tint);
    halo.material.opacity = outside * (.62 + .22 * f.night + .3 * voice) * mix(1, .55, away);
    halo.scale.setScalar(.34 + .10 * voice + .05 * ask);
    flare.material.opacity = outside * .8;
    aura.material.color.copy(tint);
    aura.material.opacity = (.07 + .11 * f.night + .04 * voice) * here * (1 - .7 * away);
  } };
}
