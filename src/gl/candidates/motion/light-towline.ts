import {
  AdditiveBlending, BackSide, BufferGeometry, Color, ConeGeometry, CustomBlending, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, FrontSide, Group, InstancedMesh, MathUtils, Matrix4, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, Points, Quaternion, ShaderMaterial, Vector2, Vector3,
  type IUniform, type Side,
} from 'three';
import { TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, limit, pi, sin } from './form';

/**
 * Towline, a deep-sea rescue android drawn in light. His hull is clinker built: lapped strakes
 * of projected brass with air between them, warm outside and sea blue within. A Fresnel beacon
 * is the head. In the open chest a flat spiral reel hauls a braided line hand over spiral, and
 * the small lamps strung along it ride home into berths around the reel.
 *
 * One rigid batch per moving part. The line is a single tube laid each frame through the
 * fairlead and the guiding hand, so its lamps, the reel and the braid share one hauled length.
 */

const { smoothstep: smooth, lerp, clamp } = MathUtils;
const { max, min, floor, exp, abs, sqrt, atan2 } = Math;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
type P3 = [number, number, number];
type Sheet = (u: number, v: number) => P3;

// What a surface is, for the shader.
const PLANK = 0, TRIM = 1, CORE = 2, ROPE = 3, SPOKE = 4, HULL = 5, LENS = 6, LAMP = 7, SKIN = 8;

// The hull, measured from the waist. The port is cut in the shader and framed in the mesh.
const PORT = { y: .212, r: .13, back: .094 };
const REEL = V(0, PORT.y, .072);
const REEL_R = .094;
const TORSO = [[0, .128, .1], [.07, .162, .128], [.17, .214, .158], [.28, .258, .172], [.37, .262, .158], [.425, .19, .128], [.45, .104, .092]];
const SHOULDER: P3 = [.284, .366, -.004];
const NECK = .632;
const HIP = .884, WAIST = .1, HIP_X = .102;
const THIGH = .425, SHIN = .392, UPPER = .285, FORE = .272, ANKLE = .085;

function along(rows: number[][], t: number, i: number) {
  const n = rows.length - 1, f = limit(t) * n, k = min(n - 1, floor(f)), a = f - k;
  const p = rows[max(0, k - 1)][i], q = rows[k][i], r = rows[k + 1][i], s = rows[min(n, k + 2)][i];
  return q + .5 * a * (r - p + a * (2 * p - 5 * q + 4 * r - s + a * (3 * (q - r) + s - p)));
}

// ------------------------------------------------------------------ joinery

class Yard {
  private pos: number[] = [];
  private tag: number[] = [];
  private wide: number[] = [];
  private index: number[] = [];
  /** Where the next piece is fastened. */
  at = new Matrix4();
  private p = V();

  private put(p: Vector3, u: number, v: number, id: number, kind: number, width: number) {
    this.p.copy(p).applyMatrix4(this.at);
    this.pos.push(this.p.x, this.p.y, this.p.z);
    this.tag.push(u, v, id, kind);
    this.wide.push(width);
  }

  /** One strake. It follows a sheet, stands proud along one edge and turns a lip at both. */
  strake(sheet: Sheet, id: number, { kind = PLANK, cols = 20, rows = 4, lap = .007, lip = .006, centre = (p: P3): P3 => [0, p[1], 0] } = {}) {
    const a = V(), du = V(), dv = V(), n = V(), q = V(), last = V();
    const e = .002;
    const normal = (u: number, v: number) => {
      a.set(...sheet(u, v));
      du.set(...sheet(min(1, u + e), v)).sub(q.set(...sheet(max(0, u - e), v)));
      dv.set(...sheet(u, min(1, v + e))).sub(q.set(...sheet(u, max(0, v - e))));
      return n.crossVectors(du, dv).normalize();
    };
    normal(.5, .5);
    const c = centre([a.x, a.y, a.z]);
    const face = n.dot(q.set(a.x - c[0], a.y - c[1], a.z - c[2])) < 0 ? -1 : 1;
    const width = q.set(...sheet(.5, 0)).distanceTo(last.set(...sheet(.5, 1)));
    const start = this.pos.length / 3, stride = cols + 1, total = rows + 3;
    const run = new Array<number>(cols + 1).fill(0);
    for (let i = 1; i <= cols; i++) run[i] = run[i - 1] + q.set(...sheet(i / cols, .5)).distanceTo(last.set(...sheet((i - 1) / cols, .5)));
    for (let j = 0; j < total; j++) {
      const v = clamp((j - 1) / rows, 0, 1), edge = j === 0 || j === total - 1;
      for (let i = 0; i <= cols; i++) {
        normal(i / cols, v).multiplyScalar(face);
        a.addScaledVector(n, lap * (1 - v) - (edge ? lip : 0));
        this.put(a, run[i], v, id, kind, width);
        if (i === cols || j === total - 1) continue;
        const k = start + j * stride + i;
        if (face > 0) this.index.push(k, k + 1, k + stride + 1, k, k + stride + 1, k + stride);
        else this.index.push(k, k + stride + 1, k + 1, k, k + stride, k + stride + 1);
      }
    }
  }

  /** Long boat-shaped staves around a limb, drawn in towards both ends. */
  staves(rows: number[][], count: number, id: number, { turn = 0, gap = .13, taper = .55, keel = 0, lap = .005 } = {}) {
    for (let k = 0; k < count; k++) {
      const mid = turn + 2 * pi * k / count;
      this.strake((u, v) => {
        const fine = 1 - taper * (2 * u - 1) ** 4;
        const a = mid + (v - .5) * 2 * pi / count * (1 - gap) * fine;
        const r = 1 + keel * bell(atan2(sin(a), cos(a)) / .42);
        return [along(rows, u, 1) * sin(a), along(rows, u, 0), along(rows, u, 3) + along(rows, u, 2) * r * cos(a)];
      }, id + k, { cols: 16, rows: 4, lap });
    }
  }

  /** Turned work. Rows are distance along the axis and radius. */
  turned(axis: 'x' | 'y' | 'z', rows: number[][], kind: number, id = 0, around = 24) {
    const start = this.pos.length / 3, p = V();
    rows.forEach(([d, r], j) => {
      for (let i = 0; i <= around; i++) {
        const a = 2 * pi * i / around, s = r * sin(a), c = r * cos(a);
        if (axis === 'y') p.set(s, d, c); else if (axis === 'x') p.set(d, c, s); else p.set(c, s, d);
        this.put(p, a * .05, j / (rows.length - 1), id, kind, .05);
        if (i === around || j === rows.length - 1) continue;
        const k = start + j * (around + 1) + i, w = around + 1;
        this.index.push(k, k + 1, k + w + 1, k, k + w + 1, k + w);
      }
    });
  }

  /** A bent rod. */
  rod(points: Vector3[], r: number | ((t: number) => number), kind: number, id = 0, n = 7) {
    const start = this.pos.length / 3, last = points.length - 1;
    const t = V(), a = V(0, 0, 1), b = V(), p = V();
    let run = 0;
    for (let j = 0; j <= last; j++) {
      t.subVectors(points[min(last, j + 1)], points[max(0, j - 1)]).normalize();
      if (abs(a.dot(t)) > .98) a.set(1, 0, 0);
      b.crossVectors(t, a).normalize();
      a.crossVectors(b, t);
      if (j) run += points[j].distanceTo(points[j - 1]);
      const w = typeof r === 'number' ? r : r(j / last);
      for (let i = 0; i <= n; i++) {
        const h = 2 * pi * i / n;
        p.copy(points[j]).addScaledVector(a, w * cos(h)).addScaledVector(b, w * sin(h));
        this.put(p, run, i / n, id, kind, w * 6);
        if (i === n || j === last) continue;
        const k = start + j * (n + 1) + i, s = n + 1;
        this.index.push(k, k + s + 1, k + 1, k, k + s, k + s + 1);
      }
    }
  }

  /** A grooved pulley, the joint everywhere a limb bends. */
  sheave(r: number, half: number) {
    this.turned('x', [[-half, .004], [-half, r * .5], [-half - .004, r * .55], [-half - .003, r * .94], [-half + .003, r], [-half * .5, r * .97],
      [-half * .2, r * .74], [half * .2, r * .74], [half * .5, r * .97], [half - .003, r], [half + .003, r * .94], [half + .004, r * .55], [half, r * .5], [half, .004]].reverse(), SPOKE);
    for (const s of [-1, 1]) this.rod(circle(28, h => V(s * (half + .004), r * .8 * cos(h), r * .8 * sin(h))), .0022, TRIM, 0, 5);
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('tag', new Float32BufferAttribute(this.tag, 4));
    g.setAttribute('wide', new Float32BufferAttribute(this.wide, 1));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

const circle = (n: number, f: (a: number) => Vector3) => Array.from({ length: n + 1 }, (_, i) => f(2 * pi * i / n));
const sampled = (n: number, f: (t: number) => Vector3) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

// ------------------------------------------------------------------ light

const uniforms = () => ({
  toRoot: { value: new Matrix4() },
  sweep: { value: 3 }, open: { value: 0 }, clock: { value: 0 }, energy: { value: 1 }, night: { value: 0 },
  voice: { value: 0 }, lamp: { value: 1 }, reel: { value: 1 }, wave: { value: -1 },
  gold: { value: new Color(TONE.light) }, signal: { value: new Color(TONE.light) },
  chest: { value: V(0, 1.2, .1) }, beacon: { value: V(0, 1.6, .1) }, gaze: { value: new Vector2() },
  haul: { value: 0 }, pay: { value: 99 },
});
type Lights = ReturnType<typeof uniforms>;

const COMMON = /* glsl */ `
  varying vec4 vTag; varying float vWide; varying vec3 vN, vE, vP, vR, vNR, vTint;`;
const VERTEX = /* glsl */ `
  attribute vec4 tag; attribute float wide;
  uniform mat4 toRoot; uniform float open, sweep; uniform vec3 chest;
  ${COMMON}
  void main() {
    vec3 p = position, n = normal;
    mat4 m = modelMatrix;
    vTint = vec3(1.);
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vTint = instanceColor;
    #endif
    float y = length((toRoot * m * vec4(p, 1.)).xyz - chest);
    // The strakes float on their own light, and draw together from the reel outwards on arrival.
    bool plank = tag.w < .5 || abs(tag.w - 5.) < .5;
    float loose = open + .05 * (1. - smoothstep(0., .5, sweep - y)) * step(sweep, 2.2);
    if (plank) p += n * loose * (.55 + .45 * sin(tag.z * 2.4));
    vTag = tag; vWide = wide; vP = p;
    vec4 r = toRoot * m * vec4(p, 1.);
    vR = r.xyz;
    vNR = mat3(toRoot) * mat3(m) * n;
    vN = mat3(viewMatrix) * mat3(m) * n;
    vec4 e = viewMatrix * m * vec4(p, 1.);
    vE = -e.xyz;
    gl_Position = projectionMatrix * e;
  }`;
const FRAGMENT = /* glsl */ `
  ${COMMON}
  uniform float sweep, clock, energy, night, voice, lamp, reel, wave, haul, pay;
  uniform vec3 gold, signal, chest, beacon;
  uniform vec2 gaze;
  const vec3 HOT = vec3(1., .885, .66), BRONZE = vec3(.36, .135, .035), SEA = vec3(.05, .29, .43);
  float line(float q, float width) {
    float w = fwidth(q), d = abs(fract(q - .5) - .5);
    return (1. - smoothstep(width, width + max(w, .001) * 1.4, d)) * (1. - smoothstep(.3, .8, w));
  }
  void main() {
    float born = length(vR - chest);
    if (born > sweep) discard;
    float kind = floor(vTag.w + .5), v = vTag.y;
    vec3 n = normalize(vN), e = normalize(vE), r = normalize(vNR);
    // Back faces have their own pass, where the renderer has already turned the winding over.
    bool outer = gl_FrontFacing;
    #ifdef FLIP_SIDED
      outer = false;
    #endif
    if (!outer) { n = -n; r = -r; }
    if (kind == 5.) {
      float d = length(vec2(vP.x, vP.y - ${PORT.y}));
      if (d < (vP.z > 0. ? ${PORT.r} : ${PORT.back})) discard;
    }
    float face = clamp(dot(n, e), 0., 1.), fres = pow(1. - face, 2.2);
    float key = max(0., dot(r, normalize(vec3(-.5, .74, .46))));
    float glint = pow(max(0., dot(reflect(-e, n), normalize(vec3(-.42, .62, .66)))), 22.);
    // The reel lights the hull from inside, the beacon lights shoulders and hands.
    vec3 lc = chest - vR, lb = beacon - vR;
    float inner = reel * (.35 + .65 * max(0., dot(r, normalize(lc)))) / (1. + 26. * dot(lc, lc));
    float above = lamp * max(0., dot(r, normalize(lb))) / (1. + 17. * dot(lb, lb));
    float front = exp(-60. * abs(sweep - born)) * step(sweep, 2.2);
    float ripple = exp(-70. * pow(length(lc) - wave, 2.));
    vec3 c; float a;
    if (kind == 0. || kind == 5. || kind == 8.) {
      float side = min(v, 1. - v) * vWide;
      float px = max(fwidth(v) * vWide, .0002);
      float edge = 1. - smoothstep(.0011, .0011 + 1.3 * px, side);
      float spill = exp(-side * 170.);
      float lapped = pow(1. - v, 2.6);
      float grain = line(v * vWide / .0072, .1);
      vec2 rq = vec2((fract(vTag.x / .031) - .5) * .031, side - .0068);
      float rivet = 1. - smoothstep(.0015, .0015 + 1.2 * px, length(rq));
      rivet *= 1. - smoothstep(.0012, .003, px);
      if (kind == 8.) { rivet = 0.; lapped = .25; edge *= .35; }
      // A swell of light travels the length of the planking.
      float swell = pow(.5 + .5 * sin(vTag.x * 15. - clock * 1.15 + vTag.z * 1.7 + vR.y * 5.), 5.);
      if (outer) {
        c = BRONZE * vec3(1., .82, .6) * (.12 + .34 * key * key + .22 * lapped);
        c += gold * vec3(1., .66, .34) * (.3 * fres + .085 * grain * (.3 + key + 1.6 * swell) + .12 * spill * (.4 + key) + .05 * swell * lapped);
        c += gold * vec3(1., .74, .46) * (.2 * inner + .5 * above) + mix(gold * vec3(1., .9, .72), HOT, .25 + .6 * key) * (1.02 * edge * (.6 + .4 * key + .6 * swell) + .24 * rivet + .22 * glint);
        c += gold * voice * (.16 * grain + .22 * edge) * exp(-3. * length(lc));
        a = .1 + .3 * fres + .62 * edge + .05 * key + .12 * lapped;
        if (kind == 8.) { a = .8; c = c * 1.25 + BRONZE * .3 + gold * .05; }
      } else {
        c = SEA * (.1 + .55 * fres + .8 * spill + .2 * grain) + vec3(.05, .38, .7) * edge * .7;
        c += gold * vec3(1., .7, .4) * inner * .26;
        a = .3 + .4 * edge;
      }
      a *= mix(1., .8, night);
    } else if (kind == 1.) {
      c = mix(gold * vec3(1., .78, .5), HOT, key) * (.42 + .4 * key + .5 * glint + .2 * fres) + gold * .16 * inner;
      a = 1.;
    } else if (kind == 2.) {
      float beat = pow(.5 + .5 * sin(vTag.x * 52. - clock * 2.), 6.);
      c = mix(gold * vec3(.62, .34, .12), gold * 1.15, face * (.3 + .7 * beat));
      a = .9;
    } else if (kind == 3.) {
      // Three strands laid over each other, moving with the haul.
      float s = vTag.x;
      if (s > pay) discard;
      float q = (s - haul) / .034, w = v * 2.;
      float over = abs(fract(q + w) - .5) * 2., under = abs(fract(q - w + .5) - .5) * 2.;
      float weave = max(smoothstep(.12, .75, over), .84 * smoothstep(.16, .8, under));
      weave = mix(weave, .72, smoothstep(.3, .9, fwidth(q)));
      float pulse = pow(.5 + .5 * sin((s - haul) * 9.), 8.) + voice * pow(.5 + .5 * sin(s * 11. - clock * 7.), 3.);
      c = mix(signal * vec3(.8, .46, .16), mix(signal, HOT, .5 + .35 * face), smoothstep(.1, .62, weave * (.5 + .5 * face))) * (1. + .32 * pulse);
      a = 1.;
    } else if (kind == 4.) {
      c = BRONZE * (.22 + .85 * key) + gold * vec3(1., .8, .55) * (.22 * fres + .5 * glint + .14 * inner + .08 * key);
      a = 1.;
    } else if (kind == 6.) {
      // Each prism of the Fresnel bends the same small flame by a different amount.
      vec2 q = vP.xy / .116;
      float d = length(q), step7 = d * 7., f = fract(step7), ringId = floor(step7);
      vec2 dir = q / max(d, .001);
      vec2 bent = q - gaze * (1. - .35 * d) - dir * (f - .5) * .17 * step(1., ringId);
      float flame = exp(-dot(bent, bent) * 2.3);
      // The filament is a shallow upturned curve, so at rest the lamp looks content.
      vec2 g = (q - gaze) * vec2(1., 1.1);
      float arc = abs(length(g - vec2(0., -.17)) - .3);
      float wire = exp(-arc * arc * 520.) * smoothstep(-.1, .05, g.y);
      float groove = smoothstep(0., .13, f) * (1. - .5 * smoothstep(.72, 1., f));
      float spokes = .93 + .07 * cos(atan(q.y, q.x) * 48.);
      c = mix(vec3(.27, .085, .014), mix(signal, gold, .3) * vec3(1., .74, .42), limit01(flame * 1.15 + .12)) * (.4 + .6 * groove) * spokes;
      c += HOT * (pow(flame, 3.) * .34 * groove + wire * .8);
      c += vec3(.95, .88, .75) * (.5 * glint + .22 * fres);
      c = mix(vec3(.10, .085, .08) + .25 * fres * gold, c * (1. + .14 * voice), .12 + .88 * min(1., lamp));
      a = 1.;
    } else {
      c = vTint * (.42 + .75 * face) + HOT * (.36 * pow(face, 3.) + .3 * glint);
      a = 1.;
    }
    if (kind != 3. && kind != 6. && kind != 7.) c = mix(c, signal * (c.g * 1.25 + .16), clamp(ripple * .85, 0., 1.));
    c = c * energy + HOT * front * 1.1;
    gl_FragColor = vec4(c, clamp(a, 0., 1.) * mix(.35, 1., min(1., energy)));
    #include <colorspace_fragment>
    // Projected light: broad faces thin out to a veil and the drawn edges keep their full strength.
    if (kind == 0. || kind == 5.) {
      float m = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
      gl_FragColor.rgb *= (outer ? .26 : .62) + (outer ? .74 : .38) * smoothstep(.34, 1., m);
    }
  }`.replace('limit01(flame * 1.15 + .12)', 'clamp(flame * 1.05 + .06, 0., 1.)');

function beamed(shared: Lights, transparent: boolean, side: Side) {
  return new ShaderMaterial({
    uniforms: shared as unknown as Record<string, IUniform>, vertexShader: VERTEX, fragmentShader: FRAGMENT, side, transparent,
    ...(transparent && {
      depthWrite: side === FrontSide, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    }),
  });
}

// ------------------------------------------------------------------ parts

function torso() {
  const shell = new Yard(), bones = new Yard();
  const sheer = (a: number, t: number) => -.052 * cos(a) * sin(pi * min(1, t * 1.02)) - .012 * abs(sin(a)) * t;
  const skin = (a: number, t: number): P3 => {
    const w = along(TORSO, t, 1), d = along(TORSO, t, 2);
    const s = sin(a), c = cos(a);
    // A little square in plan, with a flatter back.
    const k = 1 / Math.pow(Math.pow(abs(s), 2.5) + Math.pow(abs(c), 2.5), 1 / 2.5);
    return [w * s * k, along(TORSO, t, 0) + sheer(a, t), d * c * k * (c < 0 ? .88 : 1)];
  };
  const n = 6;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    // Port and starboard planks meet at a glowing stem and at the spine.
    shell.strake((u, v) => skin(s * lerp(.035, pi - .05, u), (i + .05 + .9 * v) / n), i * 2 + (s > 0 ? 1 : 0), { kind: HULL, cols: 34, rows: 5, lap: .009 });
  }
  // The port frame lies on the planking.
  const frontZ = (x: number, y: number) => {
    let t = .5;
    for (let i = 0; i < 22; i++) t += (y + .045 - along(TORSO, t, 0)) * 1.2;
    t = limit(t);
    const w = along(TORSO, t, 1), d = along(TORSO, t, 2), q = min(.98, abs(x) / w);
    return d * Math.pow(1 - Math.pow(q, 2.5), 1 / 2.5);
  };
  const rim = (r: number, out: number, back = false) => circle(64, h => {
    const x = r * sin(h), y = PORT.y + r * cos(h);
    return V(x, y, (back ? -.88 : 1) * (frontZ(x, y) + out));
  });
  bones.rod(rim(PORT.r + .002, .01), .0058, TRIM, 0, 8);
  bones.rod(rim(PORT.r + .015, .011), .0022, TRIM, 0, 6);
  bones.rod(rim(PORT.back, .005, true), .004, TRIM, 0, 7);
  for (let i = 0; i < 12; i++) {
    const h = (i + .5) * pi / 6, x = (PORT.r + .0085) * sin(h), y = PORT.y + (PORT.r + .0085) * cos(h);
    bones.at.makeTranslation(x, y, frontZ(x, y) + .011);
    bones.turned('z', [[0, .0056], [.004, .005], [.0062, .0001]], SPOKE, 0, 10);
  }
  // Fairlead: a flared bell where the line leaves the chest.
  bones.at.makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(V(0, 0, 1), V(.62, -.34, .7).normalize())).setPosition(.113, .088, .148);
  bones.turned('z', [[-.012, .012], [.006, .013], [.018, .019], [.024, .025], [.021, .027], [.012, .02], [-.012, .017]], SPOKE, 0, 20);
  bones.rod(circle(24, h => V(.026 * cos(h), .026 * sin(h), .0235)), .002, TRIM, 0, 5);
  bones.at.identity();
  // Three knees carry the reel, a spine carries the lot.
  for (let i = 0; i < 3; i++) {
    const h = pi / 6 + i * 2 * pi / 3, x = cos(h), y = sin(h);
    bones.rod(sampled(8, t => V(x * lerp(.015, .15, t), PORT.y + y * lerp(.015, .15, t), lerp(.02, -.02 + .04 * t, t))), t => .0045 + .003 * t, SPOKE);
  }
  bones.rod(sampled(18, t => V(0, lerp(-.05, .45, t), -.112 - .02 * sin(pi * t))), .009, CORE);
  bones.turned('y', [[.42, .092], [.446, .1], [.456, .099], [.462, .09], [.458, .06]], SPOKE, 0, 40);
  bones.rod(circle(48, h => V(.1 * sin(h), .451, .1 * cos(h))), .0035, TRIM);
  // Fork for the lantern.
  bones.rod(sampled(28, t => {
    const h = pi * (t - .5);
    return V(.158 * sin(h), NECK - .006 - .145 * Math.pow(max(0, cos(h)), .7), -.012);
  }), t => .0085 + .004 * sin(pi * t), SPOKE, 0, 10);
  bones.rod([V(0, .44, -.012), V(0, .47, -.012), V(0, .495, -.012)], .025, SPOKE, 0, 16);
  // Shoulders like a pair of ventilator cowls: lapped crescents around a tilted pole.
  for (const s of [-1, 1]) {
    const pole = V(s * .66, .75, .08).normalize(), x = V(0, 0, 1), y = V().crossVectors(pole, x).normalize();
    x.crossVectors(y, pole);
    const centre: P3 = [s * SHOULDER[0], SHOULDER[1], SHOULDER[2]], p = V();
    for (let i = 0; i < 4; i++) {
      shell.strake((u, v) => {
        const h = 2 * pi * u, b = .1 + (i + 1 - .92 * v) * .4;
        p.copy(pole).multiplyScalar(cos(b)).addScaledVector(x, sin(b) * cos(h)).addScaledVector(y, sin(b) * sin(h));
        return [centre[0] + p.x * .104, centre[1] + p.y * .1, centre[2] + p.z * .118];
      }, 20 + i, { cols: 34, rows: 4, lap: .009, lip: .007, centre: () => centre });
    }
    bones.at.makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), pole)).setPosition(centre[0] + pole.x * .098, centre[1] + pole.y * .103, centre[2] + pole.z * .11);
    bones.turned('y', [[-.004, .017], [.003, .016], [.007, .009], [.008, .0001]], TRIM, 0, 18);
    bones.at.identity();
  }
  return { shell: shell.build(), bones: bones.build() };
}

function reel() {
  const y = new Yard();
  for (const [z, turns, phase] of [[.017, 4.6, 0], [-.017, 4.6, pi]]) {
    y.rod(sampled(210, t => {
      const a = phase - t * turns * 2 * pi, r = lerp(.03, REEL_R, t);
      return V(r * cos(a), r * sin(a), z);
    }), .0054, ROPE, 0, 7);
  }
  for (const z of [-.031, .031]) y.rod(circle(60, h => V(.106 * cos(h), .106 * sin(h), z)), .0032, TRIM, 0, 6);
  for (let i = 0; i < 6; i++) {
    const h = i * pi / 3;
    // Swept spokes behind the coil, a berth at the end of each.
    y.rod(sampled(12, t => { const a = h - .62 * (1 - t); const r = lerp(.02, .106, t); return V(r * cos(a), r * sin(a), -.032); }), t => .0056 - .002 * t, SPOKE);
    y.rod([V(.106 * cos(h), .106 * sin(h), -.031), V(.108 * cos(h), .108 * sin(h), 0), V(.106 * cos(h), .106 * sin(h), .031)], .003, SPOKE);
  }
  y.turned('z', [[-.036, .001], [-.036, .024], [.03, .024], [.037, .019], [.041, .009], [.042, .0001]], SPOKE, 0, 24);
  y.rod(circle(24, h => V(.0195 * cos(h), .0195 * sin(h), .037)), .0016, TRIM, 0, 5);
  return y.build();
}

function lantern() {
  const shell = new Yard(), solid = new Yard(), lid = new Yard();
  // The barrel narrows astern like a launch, with light escaping between its petals.
  const body = [[.052, .138], [.02, .14], [-.03, .13], [-.08, .1], [-.118, .056], [-.132, .024]];
  for (let k = 0; k < 9; k++) {
    const mid = 2 * pi * k / 9 + pi / 2;
    shell.strake((u, v) => {
      const a = mid + (v - .5) * 2 * pi / 9 * .88, r = along(body, u, 1);
      return [r * cos(a), r * sin(a), along(body, u, 0)];
    }, k, { cols: 14, rows: 4, lap: .006, centre: p => [0, 0, p[2]] });
  }
  // The stepped lens, bullseye forward.
  const rows: number[][] = [[.036, .1165]];
  for (let i = 6; i >= 1; i--) {
    const r0 = .1165 * (i + 1) / 7, r1 = .1165 * i / 7;
    rows.push([.038 + (6 - i) * .0015, r0 - .0004], [.05 + (6 - i) * .0015, r1 + .0008]);
  }
  for (let i = 0; i <= 4; i++) rows.push([.05 + .013 * sin(i * pi / 8), .0166 * cos(i * pi / 8) + .0001]);
  solid.turned('z', rows, LENS, 0, 64);
  solid.rod(circle(64, h => V(.1215 * cos(h), .1215 * sin(h), .05)), .0058, TRIM, 0, 8);
  solid.rod(circle(64, h => V(.137 * cos(h), .137 * sin(h), .054)), .003, TRIM, 0, 6);
  solid.turned('z', [[-.142, .0001], [-.14, .014], [-.126, .024], [-.112, .02]], SPOKE, 0, 20);
  for (const s of [-1, 1]) {
    solid.at.makeTranslation(s * .152, 0, -.012);
    solid.sheave(.029, .012);
  }
  solid.at.identity();
  // A storm hood that doubles as an eyelid: two lapped blades hung on the pivots.
  for (let i = 0; i < 2; i++) lid.strake((u, v) => {
    const a = lerp(.17 + .11 * i, pi - .17 - .11 * i, u), out = Math.pow(sin(a), .75);
    const r = .1475 + .006 * i;
    return [r * cos(a), r * sin(a) * .985, lerp(-.045, .05, (i + v) / 2) * out + (i ? .018 * out * v : 0)];
  }, 30 + i, { cols: 32, rows: 4, lap: -.003, lip: .004, centre: p => [0, 0, p[2]] });
  return { shell: shell.build(), solid: solid.build(), lid: lid.build() };
}

function pelvis() {
  const shell = new Yard(), bones = new Yard();
  const rows = [[-.105, .045, .055], [-.06, .108, .088], [-.005, .152, .11], [.05, .142, .104], [.092, .122, .094]];
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) shell.strake((u, v) => {
    const a = s * lerp(.05, pi - .05, u), t = (i + .06 + .88 * v) / 4;
    return [along(rows, t, 1) * sin(a), along(rows, t, 0) - .024 * cos(2 * a) * sin(pi * t), along(rows, t, 2) * cos(a)];
  }, i + 40, { cols: 22, rows: 4, lap: .008 });
  bones.rod(circle(48, h => V(.121 * sin(h), .092, .096 * cos(h))), .005, TRIM);
  bones.rod(sampled(8, t => V(0, lerp(-.06, .13, t), -.02)), .016, CORE);
  // A cleat for a buckle, with two horns.
  bones.rod(sampled(14, t => V(lerp(-.04, .04, t), .072 + .012 * (2 * t - 1) ** 2, .108)), t => .003 + .004 * sin(pi * t), TRIM);
  return { shell: shell.build(), bones: bones.build() };
}

function limb(length: number, rows: number[][], count: number, joint: [number, number], options: Parameters<Yard['staves']>[3], id: number) {
  const shell = new Yard(), bones = new Yard();
  shell.staves(rows, count, id, options);
  bones.rod(sampled(14, t => V(0, -length * t, 0)), t => .009 + .004 * bell((t - .5) / .2), CORE, id);
  if (joint[0]) bones.sheave(joint[0], joint[1]);
  return { shell: shell.build(), bones: bones.build() };
}

function foot() {
  const shell = new Yard(), bones = new Yard();
  // A small round-bottomed boat, prow forward.
  const plan = (a: number, v: number): P3 => {
    const c = cos(a), fore = max(0, c);
    return [sin(a) * (.07 - .016 * v * v) * (1 - .3 * fore ** 3), -ANKLE + .012 + .1 * v + .012 * fore ** 3 * (1 - v) - .034 * v * fore,
      .04 + c * lerp(c > 0 ? .15 : .11, c > 0 ? .07 : .08, v * v)];
  };
  for (let i = 0; i < 2; i++) shell.strake((u, v) => plan(2 * pi * u, (i + .03 + .92 * v) / 2), 50 + i, { cols: 36, rows: 3, lap: .007, centre: p => [0, p[1], .04] });
  bones.rod(circle(44, h => { const p = plan(h, 0); return V(p[0] * 1.07, -ANKLE + .0065, p[2]); }), .0055, TRIM);
  bones.sheave(.03, .022);
  return { shell: shell.build(), bones: bones.build() };
}

function palm(s: number) {
  const y = new Yard();
  const rows = [[.012, .021, .02, 0], [-.012, .029, .019, 0], [-.05, .04, .0165, -.001], [-.084, .039, .0135, -.002]];
  for (let i = 0; i < 2; i++) y.strake((u, v) => {
    const a = i * pi + lerp(-pi * .5, pi * .5, v), r = [0, 1, 2, 3].map(k => along(rows, u, k));
    return [r[1] * sin(a), r[0], r[3] + r[2] * cos(a)];
  }, 60 + i, { kind: SKIN, cols: 10, rows: 8, lap: 0, lip: .001 });
  y.rod(circle(26, h => V(.031 * sin(h), .012, .029 * cos(h))), .0042, TRIM);
  // The heel of the thumb.
  y.rod([V(s * .018, -.012, .006), V(s * .032, -.026, .012), V(s * .043, -.038, .017)], t => .013 - .0025 * t, SKIN, 62, 10);
  return y.build();
}

function digit(length: number, r0: number, r1: number, tip: boolean) {
  const y = new Yard();
  y.rod(sampled(10, t => V(0, .002 - (length + (tip ? .003 : 0)) * t, .0015 * sin(pi * t))),
    t => lerp(r0, r1, t) * (tip ? sqrt(max(.01, 1 - Math.pow(t, 6))) : 1), SKIN, 64, 10);
  y.turned('x', [[-r0 * .95, .001], [-r0 * .95, r0 * .72], [r0 * .95, r0 * .72], [r0 * .95, .001]].reverse(), TRIM, 0, 12);
  return y.build();
}

function buoy() {
  const y = new Yard();
  y.turned('y', [[-.0165, .0001], [-.012, .0065], [-.004, .0115], [.004, .0115], [.012, .0065], [.0165, .0001]], LAMP, 0, 8);
  y.rod(circle(22, h => V(.0165 * cos(h), 0, .0165 * sin(h))), .0016, TRIM, 0, 5);
  return y.build();
}

// ------------------------------------------------------------------ performance

interface Hand { at: P3; fingers: P3; palm: P3; pole: P3; curl: number }
const pose = (at: P3, fingers: P3, palm: P3, pole: P3, curl: number): Hand => ({ at, fingers, palm, pole, curl });
// The line hand is on +X, the free hand on -X.
const LINE: Record<Mood, Hand> = {
  idle: pose([.375, 1.02, .235], [-.12, .1, 1], [-1, -.12, .05], [.75, -.55, -.5], .74),
  listening: pose([.36, 1.0, .25], [-.12, .04, 1], [-1, -.12, .05], [.75, -.6, -.5], .86),
  thinking: pose([.335, .985, .28], [-.3, .16, .9], [-.85, .28, -.3], [.9, -.35, -.4], .5),
  speaking: pose([.39, 1.06, .26], [.1, .2, 1], [-1, .12, .05], [.8, -.55, -.5], .62),
  'needs-you': pose([.36, 1.2, .265], [.14, .1, 1], [-.1, 1, -.1], [.7, -.9, -.3], .15),
  approved: pose([.18, 1.045, .285], [-.86, .06, .36], [-.05, .95, -.3], [.95, -.3, -.4], .3),
  unbound: pose([.36, .86, .06], [-.06, -1, .16], [-1, .05, -.1], [.5, 0, -1], .32),
};
const FREE: Record<Mood, Hand> = {
  idle: pose([-.375, .885, .1], [.02, -1, .24], [1, .05, -.1], [-.6, 0, -1], .33),
  listening: pose([-.315, 1.475, .2], [.22, .95, .12], [.68, -.1, .72], [-.66, -.8, -.05], .2),
  thinking: pose([-.335, 1.0, .28], [.3, .16, .9], [.85, .28, -.3], [-.9, -.35, -.4], .5),
  speaking: pose([-.375, 1.13, .2], [-.4, .24, .86], [.2, .95, -.12], [-.5, -.9, -.4], .14),
  'needs-you': pose([-.225, 1.0, .235], [.86, .34, .12], [.1, .1, -1], [-1, -.3, -.3], .16),
  approved: pose([-.18, 1.045, .285], [.86, .06, .36], [.05, .95, -.3], [-.95, -.3, -.4], .3),
  unbound: pose([-.36, .86, .06], [.06, -1, .16], [1, .05, -.1], [-.5, 0, -1], .32),
};
const ALL: Mood[] = ['idle', 'listening', 'thinking', 'speaking', 'needs-you', 'approved', 'unbound'];

const TAIL = 13, KNOTS = TAIL + 4, SAMPLES = 280, SIDES = 7, LAMPS = 6;

/** The free part of the line for each mood, k from the hand to the far end. */
function lay(mood: Mood, k: number, t: number, voice: number, out: Vector3) {
  const f = k / (TAIL - 1);
  const orbit = (a: number, r: number, y: number) => out.set(r * sin(a), y, r * cos(a));
  if (mood === 'thinking' && k < 9) {
    // One open loop, held between the hands and rocked.
    const h = k / 8, rock = .012 * sin(t * 1.7);
    return out.set(.29 * (1 - 2 * h) - .245 * sin(2 * pi * h), .885 + .1 * (1 - cos(2 * pi * h)) + rock * (1 - 2 * h), .4 + .1 * h * (1 - h) + .06 * (h - .5));
  }
  if (mood === 'thinking') return orbit(-.85 - (k - 8) * .95, .5, lerp(.86, .05, Math.pow((k - 8) / 4, .7)));
  if (mood === 'needs-you') return orbit(1 - 8.6 * f, lerp(.53, .4, f), .028 + .85 * Math.pow(1 - f, 5));
  if (mood === 'approved') {
    const a = .8 - 9.6 * f;
    return orbit(a, .53 - .02 * f, .99 - .2 * cos(a + .35 + .3 * sin(t * .5)) - .06 * f);
  }
  const a = .72 - 7.7 * f;
  const wave = mood === 'listening' ? 0 : sin(a * 2 + t * .9) * .022 + voice * .06 * sin(k * 1.7 - t * 5);
  const low = mood === 'speaking' ? .16 : .07;
  return orbit(a, .515 + .02 * sin(f * 9), lerp(.93, low, Math.pow(f, .82)) + wave * min(1, f * 6));
}

export function create(): Candidate {
  const root = new Group(), figure = new Group();
  root.name = 'Towline';
  root.add(figure);
  const u = uniforms();
  const solid = beamed(u, false, DoubleSide), outside = beamed(u, true, FrontSide), inside = beamed(u, true, BackSide);

  function mount(parent: Group, geometry: { shell?: BufferGeometry; bones?: BufferGeometry }) {
    const g = new Group();
    parent.add(g);
    if (geometry.bones) g.add(new Mesh(geometry.bones, solid));
    if (geometry.shell) {
      const back = new Mesh(geometry.shell, inside), front = new Mesh(geometry.shell, outside);
      back.renderOrder = 1; front.renderOrder = 3;
      g.add(back, front);
    }
    return g;
  }

  const hips = mount(figure, pelvis());
  const hull = mount(figure, torso());
  hull.rotation.order = 'YXZ';
  const spool = mount(hull, { bones: reel() });
  spool.position.copy(REEL);
  spool.rotation.order = 'XYZ';
  const lamp = lantern();
  const head = mount(hull, { shell: lamp.shell, bones: lamp.solid });
  head.position.set(0, NECK, 0);
  head.rotation.order = 'YXZ';
  const lid = mount(head, { shell: lamp.lid });

  const upperArm = limb(UPPER, [[-.05, .047, .05, 0], [-.105, .06, .062, 0], [-.18, .055, .056, 0], [-.25, .038, .04, 0]], 4, [0, 0], { turn: pi / 4 }, 70);
  const foreArm = limb(FORE, [[-.026, .046, .046, 0], [-.08, .062, .062, 0], [-.16, .061, .059, 0], [-.215, .055, .052, 0], [-.252, .06, .056, 0]], 5, [.037, .021], { taper: .42 }, 76);
  const thigh = limb(THIGH, [[-.006, .066, .076, 0], [-.095, .088, .096, .004], [-.22, .078, .084, .006], [-.33, .06, .066, .004], [-.385, .05, .056, 0]], 5, [.046, .03], { turn: 0, taper: .45 }, 82);
  const shin = limb(SHIN, [[-.022, .049, .056, .004], [-.095, .064, .069, -.008], [-.2, .056, .06, -.004], [-.29, .048, .05, 0], [-.35, .056, .06, .004]], 5, [.045, .028], { turn: 0, taper: .4, keel: .24 }, 88);
  const boot = foot();
  const legs = [-1, 1].map(s => ({ s, upper: mount(figure, thigh), lower: mount(figure, shin), foot: mount(figure, boot), hip: V(), knee: V(), ankle: V() }));
  const arms = [-1, 1].map(s => ({
    s, upper: mount(figure, upperArm), lower: mount(figure, foreArm), hand: mount(figure, { shell: palm(s) }),
    shoulder: V(), elbow: V(), wrist: V(), fingers: V(), palm: V(), pole: V(), curl: 0,
  }));
  const phalanx = [digit(.041, .0098, .0086, false), digit(.043, .0086, .0066, true)].map(g => {
    const m = new InstancedMesh(g, outside, 10);
    m.renderOrder = 3; m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    figure.add(m);
    return m;
  });

  // Lamps on the line, and one more for the open hand.
  const lamps = new InstancedMesh(buoy(), solid, LAMPS * 2 + 1);
  lamps.frustumCulled = false;
  const amber = new Color(TONE.amber), mint = new Color(TONE.mint), gold = new Color(TONE.light), deep = new Color(0xffa63e);
  const tint = new Color(), hue = new Color();
  for (let i = 0; i < lamps.count; i++) lamps.setColorAt(i, gold);
  figure.add(lamps);

  // The line itself.
  const ropeGeo = new BufferGeometry();
  const ropePos = new Float32BufferAttribute(new Float32Array(SAMPLES * (SIDES + 1) * 3), 3).setUsage(DynamicDrawUsage) as Float32BufferAttribute;
  const ropeNor = new Float32BufferAttribute(new Float32Array(SAMPLES * (SIDES + 1) * 3), 3).setUsage(DynamicDrawUsage) as Float32BufferAttribute;
  const ropeTag = new Float32BufferAttribute(new Float32Array(SAMPLES * (SIDES + 1) * 4), 4).setUsage(DynamicDrawUsage) as Float32BufferAttribute;
  const ropeIndex: number[] = [];
  for (let j = 0; j < SAMPLES; j++) for (let i = 0; i <= SIDES; i++) {
    ropeTag.setXYZW(j * (SIDES + 1) + i, 0, i / SIDES, 0, ROPE);
    if (i === SIDES || j === SAMPLES - 1) continue;
    const k = j * (SIDES + 1) + i, w = SIDES + 1;
    ropeIndex.push(k, k + w + 1, k + 1, k, k + w, k + w + 1);
  }
  ropeGeo.setAttribute('position', ropePos);
  ropeGeo.setAttribute('normal', ropeNor);
  ropeGeo.setAttribute('tag', ropeTag);
  ropeGeo.setAttribute('wide', new Float32BufferAttribute(new Float32Array(SAMPLES * (SIDES + 1)).fill(.05), 1));
  ropeGeo.setIndex(ropeIndex);
  const rope = new Mesh(ropeGeo, solid);
  rope.frustumCulled = false;
  figure.add(rope);

  // Halos, all in one draw.
  const HALOS = LAMPS * 2 + 4, haloGeo = new BufferGeometry();
  const haloPos = new Float32BufferAttribute(new Float32Array(HALOS * 3), 3).setUsage(DynamicDrawUsage) as Float32BufferAttribute;
  const haloCol = new Float32BufferAttribute(new Float32Array(HALOS * 4), 4).setUsage(DynamicDrawUsage) as Float32BufferAttribute;
  haloGeo.setAttribute('position', haloPos);
  haloGeo.setAttribute('halo', haloCol);
  const viewport = new Vector2();
  const halos = new Points(haloGeo, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { viewport: { value: viewport } },
    vertexShader: /* glsl */ `
      attribute vec4 halo; uniform vec2 viewport; varying vec3 tone;
      void main() {
        tone = halo.rgb;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        p.z += .02;
        gl_Position = projectionMatrix * p;
        gl_PointSize = min(500., halo.a * viewport.y * projectionMatrix[1][1] / (-2. * p.z));
        if (halo.a < .002) gl_Position = vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 tone;
      void main() {
        float d = length(gl_PointCoord - .5) * 2.;
        float f = exp(-d * d * 7.) * .5 + exp(-d * d * 60.) * .6;
        gl_FragColor = vec4(tone * f * smoothstep(1., .6, d), 1.);
      }`,
  }));
  halos.frustumCulled = false;
  halos.renderOrder = 5;
  halos.onBeforeRender = renderer => { renderer.getDrawingBufferSize(viewport); };
  figure.add(halos);

  // A soft shaft from the lens, with drifting motes in it.
  const cone = new ConeGeometry(1, 1, 48, 12, true).translate(0, -.5, 0).rotateX(-pi / 2);
  const shaft = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    uniforms: { level: { value: 0 }, clock: u.clock, tone: { value: new Color(TONE.light) } },
    vertexShader: /* glsl */ `
      varying float along; varying float edge; varying vec3 q;
      void main() {
        along = clamp(position.z, 0., 1.);
        float r = mix(.112, .225, along);
        vec2 round = normalize(position.xy + vec2(1e-5, 0.));
        vec3 p = vec3(round * r, .05 + along * .5);
        q = p;
        vec4 e = modelViewMatrix * vec4(p, 1.);
        vec3 n = normalize(normalMatrix * vec3(round, -.22));
        edge = abs(dot(n, normalize(e.xyz)));
        gl_Position = projectionMatrix * e;
      }`,
    fragmentShader: /* glsl */ `
      varying float along; varying float edge; varying vec3 q;
      uniform float level, clock; uniform vec3 tone;
      void main() {
        float a = atan(q.y, q.x);
        float rays = .72 + .28 * sin(a * 9. + sin(a * 4. + clock * .3) * 1.6);
        float f = pow(1. - along, 1.7) * smoothstep(0., .75, edge) * rays;
        gl_FragColor = vec4(tone * f * level, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const beam = new Mesh(cone, shaft);
  beam.renderOrder = 6;
  beam.frustumCulled = false;
  head.add(beam);

  // Light through water, thrown on the floor under him.
  const pool = new Mesh(new PlaneGeometry(1.18, 1.18).rotateX(-pi / 2), new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { level: { value: 0 }, clock: u.clock, tone: u.signal },
    vertexShader: 'varying vec2 q; void main(){ q = position.xz / .59; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      varying vec2 q; uniform float level, clock; uniform vec3 tone;
      void main() {
        float d = length(q);
        vec2 p = q * 5.2; float t = clock * .32, c = 0.;
        for (int i = 0; i < 3; i++) {
          p += vec2(sin(p.y * 1.3 + t), cos(p.x * 1.2 - t * .8)) * .62;
          c += 1. / (1. + 34. * abs(sin(p.x) * cos(p.y)));
          p = mat2(.8, -.6, .6, .8) * p * 1.17;
        }
        float f = pow(c / 3., 1.4) * smoothstep(1., .25, d);
        gl_FragColor = vec4(mix(vec3(.14, .5, .66), tone, .35 + .4 * c / 3.) * f * level, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  pool.position.y = .004;
  root.add(pool);

  // ---------------------------------------------------------------- scratch
  const knots = Array.from({ length: KNOTS }, () => V());
  const path = Array.from({ length: SAMPLES }, () => V());
  const run = new Float32Array(SAMPLES);
  const a = V(), b = V(), c = V(), d = V(), e = V(), grip = V(), token = V(), m = new Matrix4(), m2 = new Matrix4();
  const q = new Quaternion(), size = V(), toRoot = new Matrix4(), DOWN = V(0, -1, 0);
  let hauled = 0, stride = 0, facing = 0, going = 0, approvedAt = 0;

  /** Stand a limb between two joints with its front towards `front`. */
  function bone(g: Group, from: Vector3, to: Vector3, front: Vector3) {
    b.subVectors(from, to).normalize();
    a.crossVectors(b, front).normalize();
    c.crossVectors(a, b);
    g.quaternion.setFromRotationMatrix(m.makeBasis(a, b, c));
    g.position.copy(from);
  }
  function bend(from: Vector3, to: Vector3, l1: number, l2: number, pole: Vector3, joint: Vector3) {
    a.subVectors(to, from);
    const reach = a.length(), span = clamp(reach, abs(l1 - l2) + .01, l1 + l2 - .0015);
    a.divideScalar(reach || 1);
    to.copy(from).addScaledVector(a, span);
    const near = (l1 * l1 - l2 * l2 + span * span) / (2 * span);
    b.copy(pole).addScaledVector(a, -pole.dot(a)).normalize();
    joint.copy(from).addScaledVector(a, near).addScaledVector(b, sqrt(max(0, l1 * l1 - near * near)));
  }
  function halo(i: number, p: Vector3, color: Color, level: number, diameter: number) {
    haloPos.setXYZ(i, p.x, p.y, p.z);
    haloCol.setXYZW(i, color.r * level, color.g * level, color.b * level, level > .004 ? diameter : 0);
  }
  /** Point on the laid line, a hauled distance from the reel. */
  function onLine(s: number, out: Vector3) {
    let lo = 0, hi = SAMPLES - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (run[mid] < s) lo = mid; else hi = mid; }
    return out.lerpVectors(path[lo], path[hi], limit((s - run[lo]) / max(1e-5, run[hi] - run[lo])));
  }

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, dt = live ? min(f.dt, .05) : 0, t = live ? f.time : 2.4;
    const hear = w.listening, think = w.thinking, talk = w.speaking, wait = w['needs-you'], yes = w.approved, away = w.unbound;
    const here = f.presence, beat = live ? f.beat : 0, voice = live ? f.voice : talk * .35;
    approvedAt = yes > .05 ? approvedAt + dt : 0;

    // ---- haul. Long easy pulls at rest, still for listening, a rocking doubt in thought.
    const pull = Math.pow(.5 + .5 * sin(t * 1.25), 2);
    hauled += dt * ((.035 + .15 * pull) * w.idle + .24 * cos(t * 1.7) * think - .11 * (.4 + voice) * talk + .42 * yes * exp(-approvedAt) + .5 * away * (1 - smooth(away, .9, 1)));

    // ---- travel: he turns towards where he is going and walks there.
    const speed = Math.hypot(f.travel.x, f.travel.z);
    const k = 1 - exp(-dt * 7);
    going += (smooth(speed, .03, .3) - going) * (live ? k : 1);
    facing += ((speed > .03 ? clamp(atan2(f.travel.x, f.travel.z), -1.15, 1.15) : 0) * smooth(speed, .03, .3) - facing) * (live ? k : 1);
    stride += dt * speed * 9.2;
    const breath = live ? sin(t * 1.05) : 0, swayX = live ? sin(t * .52) : .35;
    const heave = pull * w.idle * Number(live);
    figure.rotation.y = facing + .5 * away + .1 * think;

    // ---- trunk
    const settle = .5 + .5 * breath;
    const drop = .005 * settle + .012 * hear + .016 * wait + .012 * heave + .004 * away + .02 * beat * yes;
    hips.position.set(.019 * swayX * (1 - going) + .012 * hear - .01 * wait, HIP - drop + .008 * going * abs(sin(stride)), -.012 * hear - .008 * heave);
    hips.rotation.set(0, .05 * swayX + .1 * going * cos(stride), -.022 * swayX);
    hull.position.set(hips.position.x, hips.position.y + WAIST, hips.position.z);
    hull.rotation.set(
      .025 + .085 * hear + .05 * think + .1 * wait - .055 * heave - .025 * talk * (1 - voice) + .075 * going + .09 * away + .03 * yes + .05 * beat * yes,
      -.07 * swayX * w.idle - .1 * hear + .07 * talk * (live ? sin(t * .9) : 0) + .1 * wait - .12 * going * cos(stride) + .32 * f.look.yaw * (hear + talk + wait),
      .025 * swayX + .035 * hear - .03 * think);
    hull.updateMatrix();

    // ---- lantern. At rest it follows the line down and out, then checks on you.
    const glance = live ? smooth(sin(t * .37 - .9), .55, .9) * w.idle : 0;
    const task = w.idle * (1 - glance), met = hear + talk + wait + yes + glance;
    head.rotation.set(
      .23 * task + .47 * think - .06 * hear - .06 * wait + .12 * yes + .46 * away + f.look.pitch * met + .1 * voice * talk + .17 * beat * (hear + yes) - hull.rotation.x * .6 * met + .012 * breath,
      (-.46 + .22 * swayX) * task + .1 * think * sin(t * .85) + (f.look.yaw - hull.rotation.y) * met + .15 * away,
      0);
    // The fork is rigid, so a tilt of the head comes from the whole neck.
    head.rotation.z = .11 * hear - .05 * think + .03 * talk * sin(t * 1.4);
    const blink = live ? bell((((t + 1.3) % 5.7) - .16) / .075) : 0;
    const shut = clamp(.1 * w.idle - .1 * hear + .24 * think + .04 * talk - .16 * wait + .24 * yes + .95 * away + .62 * blink * (1 - away), -.2, 1);
    lid.rotation.x = .06 + shut * .8;
    lid.position.z = .012;

    // ---- arms
    const swing = going * sin(stride) * .1;
    for (const arm of arms) {
      const set = arm.s > 0 ? LINE : FREE;
      arm.wrist.set(0, 0, 0); arm.fingers.set(0, 0, 0); arm.palm.set(0, 0, 0); arm.pole.set(0, 0, 0); arm.curl = 0;
      for (const mood of ALL) {
        const g = w[mood], p = set[mood];
        if (g < .0005) continue;
        arm.wrist.addScaledVector(a.set(...p.at), g);
        arm.fingers.addScaledVector(a.set(...p.fingers), g);
        arm.palm.addScaledVector(a.set(...p.palm), g);
        arm.pole.addScaledVector(a.set(...p.pole), g);
        arm.curl += p.curl * g;
      }
      const still = Number(live);
      if (arm.s > 0) {
        // Draw back with each pull, open slightly to reach again.
        arm.wrist.z += (.045 - .1 * pull) * w.idle * still * .8;
        arm.wrist.y += (.03 * pull - .01) * w.idle * still;
        arm.curl += (.16 * pull - .1) * w.idle * still;
        arm.wrist.y += .012 * wait * sin(t * 1.9) * still;
        arm.wrist.z += .012 * wait * sin(t * .95) * still;
      } else {
        arm.wrist.y += (.055 * voice + .018 * sin(t * 1.5) * still) * talk;
        arm.wrist.x -= .015 * voice * talk;
        arm.wrist.z += .018 * swayX * w.idle;
      }
      arm.wrist.x += arm.s * .012 * think * sin(t * 1.7) * still;
      arm.wrist.y += arm.s * .016 * think * sin(t * 1.7) * still + .012 * breath * yes;
      arm.wrist.z += arm.s * swing;
      arm.wrist.y -= drop;
      arm.shoulder.set(arm.s * SHOULDER[0], SHOULDER[1], SHOULDER[2]).applyMatrix4(hull.matrix);
      bend(arm.shoulder, arm.wrist, UPPER, FORE, arm.pole, arm.elbow);
      e.copy(arm.pole).negate();
      bone(arm.upper, arm.shoulder, arm.elbow, e);
      bone(arm.lower, arm.elbow, arm.wrist, e);
      // Hand: fingers down local -Y, palm towards local +Z.
      b.copy(arm.fingers).normalize().negate();
      c.copy(arm.palm).addScaledVector(b, -arm.palm.dot(b)).normalize();
      a.crossVectors(b, c);
      arm.hand.quaternion.setFromRotationMatrix(m.makeBasis(a, b, c));
      arm.hand.position.copy(arm.wrist);
      arm.hand.updateMatrix();
      for (let i = 0; i < 5; i++) {
        const thumb = i === 4, at = (arm.s > 0 ? 0 : 5) + i;
        const ease = live ? .035 * sin(t * 1.3 + i * .8 + arm.s) : 0;
        const curl = arm.curl + ease + (thumb ? 0 : (arm.s > 0 ? .02 : .05) * (3 - i) * -1 + .06);
        if (thumb) {
          a.set(arm.s * lerp(.75, .15, limit(arm.curl)), -.72, lerp(.3, .72, limit(arm.curl))).normalize();
          q.setFromUnitVectors(DOWN, a);
          m.compose(a.set(arm.s * .042, -.037, .016), q, size.set(1.12, .88, 1.12));
        } else {
          const x = arm.s * (.029 - .0193 * i);
          m.makeRotationZ(-x * 2.2 * (1 - arm.curl)).multiply(m2.makeRotationX(-1.25 * curl));
          m.scale(size.setScalar(1).setY([.95, 1.06, 1, .8][i])).setPosition(x, -.083 + (i === 3 ? .006 : i === 1 ? -.002 : 0), 0);
        }
        m.premultiply(arm.hand.matrix);
        phalanx[0].setMatrixAt(at, m);
        m2.makeRotationX(thumb ? -.35 * arm.curl : -1.5 * curl).setPosition(0, -.0405, 0);
        phalanx[1].setMatrixAt(at, m.multiply(m2));
      }
    }
    for (const p of phalanx) p.instanceMatrix.needsUpdate = true;

    // ---- legs. Feet stay planted while the weight moves over them.
    for (const leg of legs) {
      const phase = stride + (leg.s > 0 ? pi : 0);
      leg.hip.set(leg.s * HIP_X, -.012, 0).applyEuler(hips.rotation).add(hips.position);
      const lift = max(0, -sin(phase)) * going;
      leg.ankle.set(leg.s * lerp(.142, .1, going), ANKLE + .06 * lift + .024 * going * abs(cos(phase)), leg.s * -.032 * (1 - going) + .15 * cos(phase) * going);
      const toe = leg.s * lerp(.2, .06, going);
      leg.foot.rotation.set(-.3 * going * cos(phase) * (1 - .4 * lift) * .5, toe, 0);
      leg.foot.position.copy(leg.ankle);
      d.set(sin(toe) * .6, 0, 1);
      bend(leg.hip, leg.ankle, THIGH, SHIN, d, leg.knee);
      bone(leg.upper, leg.hip, leg.knee, d);
      bone(leg.lower, leg.knee, leg.ankle, d);
      leg.foot.position.copy(leg.ankle);
    }

    // ---- the line: reel, fairlead, hand, then the open water around him.
    const right = arms[1];
    grip.set(0, -.082, .026).applyMatrix4(right.hand.matrix);
    knots[0].set(REEL.x + REEL_R * .3, REEL.y - REEL_R * .95, REEL.z + .017).applyMatrix4(hull.matrix);
    knots[1].set(.113, .088, .15).applyMatrix4(hull.matrix);
    knots[3].copy(grip);
    knots[2].lerpVectors(knots[1], grip, .5);
    knots[2].y -= .03 + .02 * sin(t * 1.25) * w.idle - .02 * hear;
    knots[2].z += .035;
    for (let i = 0; i < TAIL; i++) {
      const p = knots[i + 4].set(0, 0, 0);
      for (const mood of ALL) if (w[mood] > .0005) p.addScaledVector(lay(mood, i, t, voice, a), w[mood]);
      // Drawn close while he walks.
      p.x *= 1 - .1 * going; p.z *= 1 - .1 * going;
      const r = Math.hypot(p.x, p.z);
      if (r > .57) { p.x *= .57 / r; p.z *= .57 / r; }
    }
    const spans = KNOTS - 1;
    for (let j = 0; j < SAMPLES; j++) {
      const s = j / (SAMPLES - 1) * spans, i = min(spans - 1, floor(s)), h = s - i, h2 = h * h, h3 = h2 * h;
      path[j].set(0, 0, 0)
        .addScaledVector(knots[max(0, i - 1)], -.5 * h + h2 - .5 * h3).addScaledVector(knots[i], 1 - 2.5 * h2 + 1.5 * h3)
        .addScaledVector(knots[i + 1], .5 * h + 2 * h2 - 1.5 * h3).addScaledVector(knots[min(spans, i + 2)], -.5 * h2 + .5 * h3);
      run[j] = j ? run[j - 1] + path[j].distanceTo(path[j - 1]) : 0;
    }
    a.set(0, 0, 1);
    for (let j = 0, n = 0; j < SAMPLES; j++) {
      b.subVectors(path[min(SAMPLES - 1, j + 1)], path[max(0, j - 1)]).normalize();
      if (abs(a.dot(b)) > .98) a.set(1, 0, 0);
      c.crossVectors(b, a).normalize();
      a.crossVectors(c, b);
      for (let i = 0; i <= SIDES; i++, n++) {
        const h = 2 * pi * i / SIDES, x = cos(h), y = sin(h);
        d.set(a.x * x + c.x * y, a.y * x + c.y * y, a.z * x + c.z * y);
        ropePos.setXYZ(n, path[j].x + d.x * .0082, path[j].y + d.y * .0082, path[j].z + d.z * .0082);
        ropeNor.setXYZ(n, d.x, d.y, d.z);
        ropeTag.setX(n, run[j]);
      }
    }
    ropePos.needsUpdate = ropeNor.needsUpdate = ropeTag.needsUpdate = true;

    // ---- light
    const total = run[SAMPLES - 1], woken = smooth(here, .72, 1);
    const paid = total * (1 - .985 * smooth(away, .15, .95)) * smooth(here, .55, 1);
    u.pay.value = paid;
    u.haul.value = -hauled;
    u.clock.value = t;
    u.night.value = f.night;
    u.sweep.value = here > .995 ? 3 : here * 1.45;
    u.open.value = .0018 + .0016 * breath + .006 * hear + .004 * voice * talk + .009 * away;
    u.energy.value = lerp(1, .5, away) * (1 + .12 * f.night);
    u.voice.value = voice * talk;
    u.lamp.value = (.86 + .16 * hear + .22 * voice * talk + .1 * yes - .22 * think + .08 * wait * sin(t * 1.9)) * (1 - .82 * away) * woken * (1 - .35 * blink * (1 - away));
    u.reel.value = (.8 + .35 * heave + .3 * think + .3 * yes) * (1 - .75 * away) * woken;
    u.gaze.value.set(f.look.yaw * .35 * met + .05 * swayX, -f.look.pitch * .35 * met + .02 * breath - .1 * think);
    tint.copy(gold).lerp(amber, .4 * wait).lerp(deep, .35 * wait).lerp(mint, yes * .92);
    u.signal.value.copy(tint);
    // Mint runs once through the planking, and a trace stays in the chest.
    u.wave.value = yes > .02 ? (live ? (approvedAt < 1.7 ? approvedAt * 1.05 : .1) : .22) : wait > .4 ? -1 : -1;
    spool.rotation.z = hauled / .075;

    // ---- lamps on the line, evenly spaced and carried by the haul.
    const gap = total / LAMPS;
    for (let i = 0; i < LAMPS; i++) {
      const s = ((i + .5) * gap - hauled) % total, at = s < 0 ? s + total : s;
      onLine(at, a);
      const near = smooth(at, .1, .3) * (1 - smooth(at, total - .3, total)) * Number(at < paid);
      const bob = live ? 1 + .1 * sin(t * 1.6 + i) : 1;
      q.setFromAxisAngle(c.set(0, 1, 0), t * .5 + i);
      lamps.setMatrixAt(i, m.compose(a, q, size.setScalar(max(.0001, near * 1.12 * bob))));
      hue.copy(tint);
      lamps.setColorAt(i, hue);
      halo(i, a, hue, .8 * near * (1 - .45 * wait), .15 + .03 * bob);
      // Its berth beside the reel lights as it comes in.
      const h = i * pi / 3 + spool.rotation.z;
      b.set(REEL.x + .107 * cos(h), REEL.y + .107 * sin(h), REEL.z).applyMatrix4(hull.matrix);
      const home = max(yes, .38 + .62 * exp(-(((total - at) % total) / total) * 3)) * woken * (1 - .6 * away);
      lamps.setMatrixAt(LAMPS + i, m.compose(b, q, size.setScalar(max(.0001, .52 * woken))));
      lamps.setColorAt(LAMPS + i, hue.multiplyScalar(.45 + .55 * home));
      halo(LAMPS + i, b, tint, .5 * home, .085);
    }
    // The one he offers, and the one he has brought in.
    const offered = Math.max(wait, yes);
    token.set(0, -.075, .06).applyMatrix4(right.hand.matrix);
    b.set(0, 1.135 + .01 * breath - .03 * (1 - yes), .36);
    token.lerp(b, yes / max(.001, wait + yes));
    q.setFromAxisAngle(c.set(0, 1, 0), t * .7);
    const throb = live ? .5 + .5 * sin(t * 2.4) : .7;
    lamps.setMatrixAt(LAMPS * 2, m.compose(token, q, size.setScalar(max(.0001, smooth(offered, .1, .9) * (2.05 + .15 * throb)))));
    hue.copy(yes > wait ? mint : amber);
    if (yes <= wait) hue.lerp(deep, .5);
    lamps.setColorAt(LAMPS * 2, hue);
    halo(LAMPS * 2, token, hue, offered * (.75 + .35 * throb), .3 + .06 * throb);
    lamps.instanceMatrix.needsUpdate = true;
    lamps.instanceColor!.needsUpdate = true;

    a.set(0, 0, .075).applyEuler(head.rotation).add(head.position).applyMatrix4(hull.matrix);
    halo(LAMPS * 2 + 1, a, tint, .3 * u.lamp.value * (1 + .3 * f.night), .56);
    b.copy(REEL).applyMatrix4(hull.matrix);
    halo(LAMPS * 2 + 2, b, tint, .16 * u.reel.value * (1 + .5 * f.night), .5);
    halo(LAMPS * 2 + 3, grip, tint, .3 * woken * (1 - away) * (1 - yes), .11);
    haloPos.needsUpdate = haloCol.needsUpdate = true;
    shaft.uniforms.level.value = .3 * u.lamp.value * (1 + .5 * f.night);
    shaft.uniforms.tone.value.copy(tint);
    (pool.material as ShaderMaterial).uniforms.level.value = (.42 + .3 * f.night) * woken * (1 - .7 * away);

    // Lamp positions for the relight, in the frame of the character.
    figure.updateMatrix();
    u.chest.value.copy(b).applyMatrix4(figure.matrix);
    u.beacon.value.copy(a).applyMatrix4(figure.matrix);
    root.updateMatrixWorld(true);
    u.toRoot.value.copy(toRoot.copy(root.matrixWorld).invert());
  } };
}
