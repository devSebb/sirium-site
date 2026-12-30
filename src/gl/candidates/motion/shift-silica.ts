import {
  BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LatheGeometry, MathUtils,
  Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry,
  TubeGeometry, CatmullRomCurve3, Vector2, Vector3, type Camera, type Material, type Side,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, Follow, glow, Spring, TONE, type Candidate, type Frame, type Mood } from '../kit';

/**
 * Silica, the clockmaker. A float glass bell jar where a head would be, and in it a working
 * hourglass. The sand is a real quantity: it finds its own level as the glass rocks, drains
 * through the waist and leaves by a brass spout, in an arc, for the open hand to catch.
 *
 * +X is the offering hand. Everything above the waist lives in `torso`, in the same metres.
 */

const { sin, cos, PI, max, min, abs, sqrt, exp } = Math;
const TAU = 2 * PI;
const { smoothstep, lerp, clamp } = MathUtils;
const bell = (d: number) => exp(-d * d);
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

const WOOL = 0x35322f, BURGUNDY = 0x330f17, ALUMINIUM = 0xb5b1aa, THREAD = 0xa38a6a, SAND = 0xe9ac3f;

// ---------------------------------------------------------------- surfaces

/** Rows of [station, ...values], read anywhere between with a smooth curve. */
function curve(rows: readonly (readonly number[])[]) {
  return (at: number, n: number) => {
    let k = 0;
    while (k < rows.length - 2 && at > rows[k + 1][0]) k++;
    const a = rows[max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[min(rows.length - 1, k + 2)];
    const span = c[0] - b[0], t = clamp((at - b[0]) / span, 0, 1);
    const from = (c[n] - a[n]) * span / (c[0] - a[0]), to = (d[n] - b[n]) * span / (d[0] - b[0]);
    return b[n] + t * (from + t * (3 * (c[n] - b[n]) - 2 * from - to + t * (2 * (b[n] - c[n]) + from + to)));
  };
}

/** A grid of cloth or metal. The seam is doubled for the weave, but its normals are continuous. */
class Sheet {
  readonly geometry = new BufferGeometry();
  readonly at: Float32Array;
  private readonly normal: Float32Array;
  private readonly uv: Float32Array;
  constructor(readonly nu: number, readonly nv: number, private readonly closed: boolean, moving = false) {
    const n = (nu + 1) * (nv + 1), index: number[] = [];
    this.at = new Float32Array(n * 3);
    this.normal = new Float32Array(n * 3);
    this.uv = new Float32Array(n * 2);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const k = j * (nu + 1) + i, up = k + nu + 1;
      index.push(k, k + 1, up + 1, k, up + 1, up);
    }
    const position = new BufferAttribute(this.at, 3), normal = new BufferAttribute(this.normal, 3);
    if (moving) for (const a of [position, normal]) a.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', position);
    this.geometry.setAttribute('normal', normal);
    this.geometry.setAttribute('uv', new BufferAttribute(this.uv, 2));
    this.geometry.setIndex(index);
  }
  put(i: number, j: number, x: number, y: number, z: number) {
    const k = (j * (this.nu + 1) + i) * 3;
    this.at[k] = x; this.at[k + 1] = y; this.at[k + 2] = z;
  }
  /** Thread coordinates, in metres. */
  thread(i: number, j: number, u: number, v: number) {
    const k = (j * (this.nu + 1) + i) * 2;
    this.uv[k] = u; this.uv[k + 1] = v;
  }
  seal() {
    const { nu, nv, at, normal, closed } = this, w = nu + 1;
    for (let j = 0; j <= nv; j++) {
      const below = max(0, j - 1) * w, above = min(nv, j + 1) * w;
      for (let i = 0; i <= nu; i++) {
        const l = (j * w + (i > 0 ? i - 1 : closed ? nu - 1 : 0)) * 3;
        const r = (j * w + (i < nu ? i + 1 : closed ? 1 : nu)) * 3;
        const d = (below + i) * 3, u = (above + i) * 3, k = (j * w + i) * 3;
        const ax = at[r] - at[l], ay = at[r + 1] - at[l + 1], az = at[r + 2] - at[l + 2];
        const bx = at[u] - at[d], by = at[u + 1] - at[d + 1], bz = at[u + 2] - at[d + 2];
        const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
        const s = 1 / (sqrt(x * x + y * y + z * z) || 1);
        normal[k] = x * s; normal[k + 1] = y * s; normal[k + 2] = z * s;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.normal.needsUpdate = true;
    return this.geometry;
  }
}

function sheet(nu: number, nv: number, closed: boolean, shape: (u: number, v: number, p: Vector3) => void, width = 1, height = 1) {
  const s = new Sheet(nu, nv, closed), p = v3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    shape(i / nu, j / nv, p);
    s.put(i, j, p.x, p.y, p.z);
    s.thread(i, j, i / nu * width, j / nv * height);
  }
  return s.seal();
}

/** Turned work: [radius, height] around Y. */
const turned = (points: number[][], sides = 64) => new LatheGeometry(points.map(([r, y]) => new Vector2(max(r, .00001), y)), sides);
const rod = (r: number, ...points: number[][]) =>
  new TubeGeometry(new CatmullRomCurve3(points.map(([x, y, z]) => v3(x, y, z))), points.length * 8, r, 10);
const fuse = (...parts: BufferGeometry[]) => mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p))!;

// ---------------------------------------------------------------- light and materials

function lighting() {
  return {
    uRig: { value: new Matrix4() }, uTop: { value: 9 }, uDusk: { value: 0 }, uClock: { value: 0 },
    uLamp: { value: v3() }, uLampLevel: { value: 1 }, uLampTint: { value: new Color(TONE.light) },
  };
}
type Lighting = ReturnType<typeof lighting>;
type Grain = 'wool' | 'suiting' | 'metal' | 'gold' | 'sand' | 'plain';

const PATTERN: Record<Grain, string> = {
  wool: `float rib = sin((vThread.x + vThread.y) * 2300.);
    float slub = grit(vThread * 620.) * .62 + grit(vThread * 190.) * .3 + grit(vThread * 23.) * .08;
    diffuseColor.rgb *= .74 + .42 * slub + .16 * rib * (1. - smoothstep(.7, 2.6, fwidth((vThread.x + vThread.y) * 2300.)));`,
  suiting: `float rib = sin((vThread.x * 1.6 + vThread.y) * 2600.);
    float slub = grit(vec2(vThread.x * 420., vThread.y * 60.));
    float press = vThread.x < 1.9 ? 1. : min(abs(vThread.x - 2.), min(abs(vThread.x - 2.6), abs(vThread.x - 2.3)));
    diffuseColor.rgb *= 1. + .4 * exp(-pow(press * 380., 2.)) - .3 * exp(-pow((press - .009) * 170., 2.));
    diffuseColor.rgb *= .84 + .25 * slub + .12 * rib * (1. - smoothstep(.7, 2.6, fwidth((vThread.x * 1.6 + vThread.y) * 2600.)));`,
  metal: `diffuseColor.rgb *= .9 + .16 * grit(vec2(vRig.x * 90., vRig.y * 1300.) + vRig.z * 40.);`,
  gold: '',
  sand: `vec3 cell = floor(vLocal * 1150.);
    float grainTone = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
    diffuseColor.rgb *= .62 + .62 * grainTone;`,
  plain: '',
};

/** One treatment for the whole figure: material grain, the warm lamp in the jar, a cool night
 * contour, and the arrival, which pours the figure in from the floor up. */
function dress(material: MeshStandardMaterial, grain: Grain, light: Lighting) {
  material.customProgramCacheKey = () => 'silica-' + grain;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, light);
    shader.vertexShader = 'uniform mat4 uRig; varying vec3 vRig, vLocal; varying vec2 vThread;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
      vec4 placed = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        placed = instanceMatrix * placed;
      #endif
      vRig = (uRig * modelMatrix * placed).xyz; vLocal = transformed; vThread = uv;`);
    shader.fragmentShader = `
      uniform float uTop, uDusk, uClock, uLampLevel; uniform vec3 uLamp, uLampTint;
      varying vec3 vRig, vLocal; varying vec2 vThread;
      float dice(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float grit(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x), mix(dice(i + vec2(0, 1)), dice(i + vec2(1, 1)), f.x), f.y);
      }
      ` + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float pour = uTop - vRig.y - .06 * dice(floor(vRig.xy * 260.) + floor(vRig.z * 260.));
        if (pour < 0.) discard;`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PATTERN[grain])
      .replace('#include <opaque_fragment>', `
        vec3 toEye = normalize(vViewPosition);
        float rim = pow(1. - clamp(dot(normal, toEye), 0., 1.), 2.6);
        vec3 contour = mix(vec3(.26, .36, .68), vec3(.95, .6, .27), .5 - normal.x * .5);
        outgoingLight += contour * rim * (.05 + .3 * uDusk) * (gl_FrontFacing ? 1. : .1) * smoothstep(-.85, -.1, normal.y) + diffuseColor.rgb * uDusk * ${grain === 'metal' ? '(.02 + .13 * max(0., normal.y * .6 - normal.x * .5 + .25))' : grain === 'wool' ? '.62' : grain === 'suiting' ? '.24' : '.12'};
        vec3 ray = uLamp + vViewPosition; float far = length(ray);
        float fall = max(0., dot(normal, ray / far) * .85 + .15) / (1. + pow(far / .17, 2.)) * smoothstep(.05, .2, far)${grain === 'gold' ? ' * .5' : ''};
        outgoingLight += uLampTint * uLampLevel * fall * (diffuseColor.rgb + .03);
        ${grain === 'sand' ? `float flash = step(.93, fract(grainTone * 17. + dot(toEye, vec3(5., 3., 1.)) + uClock * .21));
        outgoingLight += diffuseColor.rgb * .34 + vec3(1., .82, .45) * flash * (.75 + .3 * uDusk);` : ''}
        outgoingLight += vec3(1., .66, .24) * .9 * (1. - smoothstep(0., .05, pour)) * step(uTop, 2.);
        #include <opaque_fragment>`);
  };
  return material;
}

/** Float glass: almost nothing face on, a tall arched window sliding round the wall, a smoked
 * turning edge and the faint sea-green that only shows where you look through its thickness. */
function glass(light: Lighting, side: Side, strength: number, smoke: number, order: number) {
  const material = new ShaderMaterial({
    uniforms: { ...light, strength: { value: strength }, smoke: { value: smoke } },
    vertexShader: `
      uniform mat4 uRig; varying vec3 vN, vEye, vRig;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vN = normalMatrix * normal; vEye = -p.xyz; vRig = (uRig * modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float uTop, uDusk, strength, smoke; uniform vec3 uLampTint; varying vec3 vN, vEye, vRig;
      float slot(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) * (1. - smoothstep(b - s, b + s, x)); }
      void main() {
        if (vRig.y > uTop) discard;
        vec3 v = normalize(vEye), n = normalize(vN);
        if (dot(n, v) < 0.) n = -n;
        float facing = clamp(dot(n, v), 0., 1.), turn = 1. - facing;
        float fresnel = .035 + .965 * pow(turn, 4.2);
        vec3 r = reflect(-v, n);
        // The hall, reflected: one tall window with its glazing bar, one narrow bounce opposite.
        float window = slot(r.x, -.9, -.7, .012) * slot(r.y, -.6, .62 - 5. * pow(r.x + .8, 2.), .015);
        window *= 1. - .8 * slot(r.x, -.806, -.794, .004);
        float bounce = slot(r.x, .9, .955, .012) * slot(r.y, -.7, .5, .1);
        float crown = slot(r.y, .74, .92, .05) * slot(r.x, -.5, .34, .1);
        float lip = smoothstep(.80, .93, turn) * (1. - .55 * smoothstep(.95, 1., turn));
        vec3 day = vec3(1., .94, .84), night = vec3(.55, .66, 1.);
        vec3 c = mix(day, night, .75 * uDusk) * (window * .3 + crown * .13) + vec3(1., .74, .42) * bounce * .34;
        c += mix(vec3(.82, .97, .9), vec3(.62, .78, 1.), uDusk * .7) * (lip * .5 + fresnel * .22);
        c += uLampTint * .05 * pow(turn, 1.6);
        c *= strength * (1. - .25 * uDusk) * ${side === BackSide ? '.4' : '1.'};
        float body = smoke * (.03 + .5 * pow(turn, 2.6));
        // Tuned by eye on screen, so convert to scene light before the shared output step.
        gl_FragColor = vec4(pow(c + vec3(.05, .06, .065) * body, vec3(2.2)), clamp(body + .3 * max(c.r, c.b), 0., .9));
        #include <colorspace_fragment>
      }`,
    side, transparent: true, depthWrite: false, premultipliedAlpha: true,
  });
  return (parent: Object3D, geometry: BufferGeometry) => {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  };
}

/** Grains in flight. Each is a lit speck on its own ballistic path, stretched by its speed. */
function shower(light: Lighting, count: number, order: number) {
  const geometry = new InstancedBufferGeometry();
  // The corners are nearly coincident, so any pass that ignores this shader draws nothing.
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0].map(n => n * 1e-5)), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) for (let k = 0; k < 4; k++) seed[i * 4 + k] = (i * [.754878, .569840, .819173, .671044][k] + k * .37) % 1;
  geometry.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
  geometry.instanceCount = count;
  const own = {
    from: { value: v3() }, speed: { value: v3() }, pull: { value: v3() }, tint: { value: new Color(SAND) },
    span: { value: .3 }, spread: { value: v3(.001, .02, 1) }, size: { value: .0009 }, least: { value: .00108 }, gain: { value: 1 }, level: { value: 0 }, rate: { value: 1 },
  };
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms: { ...light, ...own },
    vertexShader: `
      attribute vec4 seed;
      uniform mat4 uRig; uniform vec3 from, speed, pull, spread; uniform float span, size, least, level, rate, uClock, uTop;
      varying vec2 at; varying float tone;
      void main() {
        float beat = uClock * rate / span + seed.x, life = fract(beat), t = life * span;
        float again = fract(seed.y * 7.13 + floor(beat) * .618);
        vec3 stray = vec3(sin(seed.y * 6.283), seed.z - .5, cos(seed.y * 6.283)) * pow(seed.z, 1.7);
        vec3 p = from + stray * spread.x + (speed + stray * spread.y) * t + .5 * pull * t * t;
        vec3 v = speed + pull * t;
        vec4 q = modelViewMatrix * vec4(p, 1.);
        vec2 dir = (modelViewMatrix * vec4(v, 0.)).xy; dir /= max(length(dir), .0001);
        float s = max(size * (.6 + .8 * again), -q.z * least / projectionMatrix[1][1]);
        s *= step(seed.w, level) * mix(1., 1. - smoothstep(.55, 1., life), spread.z);
        if ((uRig * modelMatrix * vec4(p, 1.)).y > uTop) s = 0.;
        at = position.xy * 1e5;
        q.xy += (dir * at.y * (1. + .9 * min(1., length(v))) + vec2(-dir.y, dir.x) * at.x) * s;
        tone = .5 * again + .5 * pow(.5 + .5 * sin(uClock * (9. + 11. * seed.z) + seed.x * 40.), 5.);
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: `
      uniform vec3 tint; uniform float gain; varying vec2 at; varying float tone;
      void main() {
        float d = dot(at, at); if (d > 1.) discard;
        float lit = .55 + .45 * clamp(dot(vec3(at, sqrt(1. - d)), vec3(-.5, .6, .62)), 0., 1.);
        gl_FragColor = vec4(tint * lit * (.75 + tone) + vec3(1., .86, .58) * tone * tone * .8, 1.) * vec4(vec3(gain), 1.);
        #include <colorspace_fragment>
      }`,
    transparent: true, side: DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return Object.assign(mesh, { own });
}

// ---------------------------------------------------------------- the hourglass

const BULB = .084, NECK = .003;
const bulbRadius = (() => {
  const r = curve([[0, .0036], [.07, .0046], [.19, .013], [.37, .033], [.55, .0465], [.72, .051], [.88, .0475], [1, .035]]);
  return (h: number) => r(h, 1);
})();

/** One bulb's worth of sand. Take the inside of the glass, find the height below which this much
 * sand fits for the present direction of gravity, and press every point above it onto that lid. */
class Sand {
  readonly geometry: BufferGeometry;
  readonly mesh: Mesh;
  /** Height of the lid on the stream's own line, along gravity. */
  crest = 0;
  private readonly body: Sheet;
  private readonly rest: Float32Array;
  private readonly wall: Float32Array;
  private readonly volume: Float32Array;
  private readonly keys: Float32Array;
  private heap = 0;
  constructor(private readonly sign: number, material: Material) {
    this.body = new Sheet(40, 26, true, true);
    for (let j = 0; j <= 26; j++) for (let i = 0; i <= 40; i++) {
      const v = j / 26, h = sign > 0 ? v : 1 - v, a = i / 40 * TAU;
      const end = j === 0 || j === 26 ? .02 : 1;
      this.body.put(i, j, sin(a) * bulbRadius(h) * .955 * end, sign * (NECK + h * (BULB - .002)), cos(a) * bulbRadius(h) * .955 * end);
    }
    this.geometry = this.body.seal();
    this.rest = this.body.at.slice();
    this.wall = (this.geometry.attributes.normal.array as Float32Array).slice();
    const points: number[] = [];
    for (let i = 1; points.length < 1200; i++) {
      const h = i * .754878 % 1, x = (i * .569840 % 1) * 2 - 1, z = (i * .819173 % 1) * 2 - 1, r = bulbRadius(h) * .955;
      if (x * x + z * z < (r / .051) ** 2) points.push(x * .051, sign * (NECK + h * BULB), z * .051);
    }
    this.volume = new Float32Array(points);
    this.keys = new Float32Array(points.length / 3);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
  }
  update(amount: number, up: Vector3, flow: number, dt: number) {
    this.mesh.visible = amount > .006;
    const below = up.y * this.sign < 0;
    const slope = (below ? .62 : -.75 * flow) * smoothstep(abs(up.y), .3, .85);
    this.heap = dt > 0 ? MathUtils.damp(this.heap, slope, 5, dt) : slope;
    const reach = below ? .044 : .03, k = this.heap;
    const mound = (s: number) => k * (sqrt((reach - min(s, reach)) ** 2 + .000004) - .002);
    const { volume, keys, rest, wall } = this, { x: ux, y: uy, z: uz } = up;
    let low = 1, high = -1;
    for (let i = 0; i < keys.length; i++) {
      const x = volume[i * 3], y = volume[i * 3 + 1], z = volume[i * 3 + 2], h = x * ux + y * uy + z * uz;
      const q = h - mound(sqrt(max(0, x * x + y * y + z * z - h * h)));
      keys[i] = q; low = min(low, q); high = max(high, q);
    }
    for (let n = 0; n < 13; n++) {
      const middle = (low + high) / 2;
      let under = 0;
      for (let i = 0; i < keys.length; i++) if (keys[i] < middle) under++;
      if (under < amount * keys.length) low = middle; else high = middle;
    }
    const level = (low + high) / 2, at = this.body.at, normal = this.geometry.attributes.normal.array as Float32Array;
    this.crest = level + mound(0);
    for (let i = 0; i < rest.length; i += 3) {
      const x = rest[i], y = rest[i + 1], z = rest[i + 2], h = x * ux + y * uy + z * uz;
      const s = sqrt(max(1e-9, x * x + y * y + z * z - h * h)), lid = level + mound(s), drop = min(0, lid - h);
      at[i] = x + ux * drop; at[i + 1] = y + uy * drop; at[i + 2] = z + uz * drop;
      const lean = drop < 0 && s < reach ? k / s : 0;
      const own = drop < 0 ? 0 : 1, top = 1 - own;
      const nx = own * wall[i] + top * (ux + lean * (x - ux * h));
      const ny = own * wall[i + 1] + top * (uy + lean * (y - uy * h));
      const nz = own * wall[i + 2] + top * (uz + lean * (z - uz * h));
      const f = 1 / sqrt(nx * nx + ny * ny + nz * nz);
      normal[i] = nx * f; normal[i + 1] = ny * f; normal[i + 2] = nz * f;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.normal.needsUpdate = true;
  }
}

function escapeWheel() {
  const parts: BufferGeometry[] = [new TorusGeometry(.0165, .0011, 6, 40), new TorusGeometry(.0045, .0014, 6, 20)];
  for (let i = 0; i < 15; i++) {
    // Raked teeth, each leaning into the direction of travel.
    const tooth = new BoxGeometry(.0016, .0058, .0016);
    tooth.translate(0, .0195, 0).rotateZ(-.12);
    parts.push(tooth.rotateZ(i * TAU / 15));
  }
  for (let i = 0; i < 5; i++) {
    const spoke = new BoxGeometry(.0013, .013, .0012);
    parts.push(spoke.translate(0, .0105, 0).rotateZ(i * TAU / 5));
  }
  return fuse(...parts);
}

function bellJar(light: Lighting) {
  const jar = new Group(), timer = new Group();
  const metal = dress(finish(ALUMINIUM, .3, .78), 'metal', light);
  const gold = dress(finish(0xdcae56, .2, .86, 0x7d5614, .2), 'gold', light);
  const sandy = dress(finish(SAND, .56, .22), 'sand', light);

  // A thin machined ring with a shadow gap, and the neck's yoke beneath it.
  const collar = new Mesh(turned([[.03, -.004], [.074, .002], [.108, .006], [.117, .009], [.1205, .012], [.1205, .0165],
    [.1185, .018], [.1185, .0195], [.1215, .021], [.1215, .0275], [.1195, .0295], [.114, .0295], [.112, .026], [0, .025]], 96), metal);
  jar.add(collar);

  // Walls dead straight, then one continuous turn into the crown.
  const wall: number[][] = [[.1125, .0265], [.1155, .0275], [.1165, .031]];
  for (let i = 0; i <= 8; i++) wall.push([.1165, .036 + i * .0225]);
  for (let i = 1; i <= 26; i++) {
    const a = i / 26 * PI / 2;
    wall.push([.1165 * cos(a) ** .86, .216 + .106 * sin(a) ** .94]);
  }
  const dome = turned(wall, 96);
  glass(light, BackSide, .8, .5, 1)(jar, dome);
  const front = glass(light, FrontSide, 1, .85, 6)(jar, dome);

  // The hourglass turns on one rear bearing, carried by a rib that follows the glass.
  timer.position.y = .15;
  jar.add(timer);
  const plate = (s: number) => {
    const g = turned([[0, .0855], [.040, .0855], [.047, .0862], [.0525, .0875], [.0535, .0892], [.0512, .0905],
      [.0512, .0918], [.0535, .0932], [.0525, .0953], [.043, .0963], [.040, .0952], [.022, .0952], [.019, .0972], [0, .0976]], 72);
    return s > 0 ? g : g.rotateX(PI);
  };
  const frame: BufferGeometry[] = [plate(1), plate(-1)];
  for (const s of [-1, 1]) {
    const rail = turned([[.0021, -.087], [.0021, -.05], [.0034, -.047], [.0021, -.044], [.0019, -.012], [.0046, -.009],
      [.0052, 0], [.0046, .009], [.0019, .012], [.0021, .044], [.0034, .047], [.0021, .05], [.0021, .087]], 14);
    frame.push(rail.translate(s * .0465, 0, -.0195));
    frame.push(rod(.0016, [s * .0465, 0, -.0195], [s * .026, 0, -.034], [0, 0, -.036]));
  }
  // Finely milled edges on both end plates.
  for (const s of [-1, 1]) for (let i = 0; i < 48; i++) {
    const a = i / 48 * TAU, notch = new BoxGeometry(.0016, .0022, .0012);
    frame.push(notch.translate(0, s * .0911, .0522).rotateY(a));
  }
  timer.add(new Mesh(fuse(...frame), gold));
  const wheel = new Mesh(escapeWheel(), gold);
  wheel.position.z = -.047;
  timer.add(wheel);

  const stand = new Mesh(fuse(
    rod(.0032, [0, .026, -.092], [0, .06, -.104], [0, .11, -.103], [0, .143, -.088], [0, .15, -.06]),
    rod(.0018, [-.03, .026, -.09], [-.012, .075, -.101], [0, .118, -.101]),
    rod(.0018, [.03, .026, -.09], [.012, .075, -.101], [0, .118, -.101]),
    turned([[0, -.007], [.008, -.007], [.0095, -.004], [.0095, .004], [.008, .007], [0, .007]], 28).rotateX(PI / 2).translate(0, .15, -.061),
    // The catch basin that feeds the spout.
    turned([[.012, .0262], [.05, .0275], [.071, .0335], [.074, .0375], [.0725, .0385], [.069, .0355], [.047, .0305], [0, .0285]], 64),
  ), gold);
  jar.add(stand);
  const ruby = new Mesh(new SphereGeometry(.0046, 16, 10), dress(finish(0xb01238, .12, .1, 0x7a0420, .8), 'plain', light));
  ruby.position.set(0, .15, -.0405);
  jar.add(ruby);

  // The spout, set on the offering side. The arc begins at `mouth`.
  const az = .93, ax = sin(az), zz = cos(az), mouth = v3(ax * .1475, .0205, zz * .1475);
  jar.add(new Mesh(fuse(
    rod(.0056, [ax * .112, .022, zz * .112], [ax * .128, .0245, zz * .128], [ax * .139, .0245, zz * .139], [mouth.x, .0205, mouth.z]),
    new TorusGeometry(.0061, .0013, 8, 24).rotateX(.62).rotateY(az).translate(mouth.x, mouth.y, mouth.z),
    new TorusGeometry(.0072, .0016, 8, 24).rotateY(az).translate(ax * .1215, .0235, zz * .1215),
  ), gold));

  // One blown vessel, drawn as one profile through the waist.
  const blown: number[][] = [];
  for (let i = -24; i <= 24; i++) {
    const h = abs(i) / 24;
    blown.push([bulbRadius(h) + .0011, Math.sign(i) * (NECK * min(1, h * 24) + h * BULB)]);
  }
  const vessel = turned(blown, 64);
  glass(light, BackSide, .7, .35, 2)(timer, vessel);
  glass(light, FrontSide, 1.25, .5, 5)(timer, vessel);

  const upper = new Sand(1, sandy), lower = new Sand(-1, sandy);
  timer.add(upper.mesh, lower.mesh);
  const fall = shower(light, 230, 3);
  fall.own.span.value = .42;
  timer.add(fall);
  const thread = new Mesh(new CylinderGeometry(.0009, .0014, 1, 10, 1).translate(0, -.5, 0), sandy);
  timer.add(thread);
  return { jar, timer, wheel, upper, lower, fall, thread, mouth, front, metal, gold, sandy };
}

// ---------------------------------------------------------------- tailoring

const jacketRow = curve([
  // height, half width, half depth, centre z
  [.918, .186, .124, .002], [.96, .187, .125, .002], [1.06, .182, .121, 0], [1.16, .184, .123, .002], [1.26, .194, .129, .004],
  [1.33, .2, .125, .002], [1.375, .198, .112, -.003], [1.405, .176, .096, -.008], [1.428, .132, .082, -.012], [1.446, .084, .07, -.014], [1.456, .062, .062, -.014],
]);
const square = (n: number) => Math.sign(n) * abs(n) ** .84;

/** The jacket as one analytic surface, so the placket, pocket and every stitch sit on it. */
function jacketAt(a: number, y: number, lift: number, p: Vector3) {
  const s = sin(a), c = cos(a), w = jacketRow(y, 1), d = jacketRow(y, 2);
  const side = abs(s);
  // Drag lines from the armhole, a soft break at the waist, and weight in the skirt.
  const drag = .0062 * sin(52 * y - 10 * side + 2.2 * s) * bell((y - 1.19) / .12) * side ** 2
    + .0048 * sin(34 * y + 15 * s) * bell((y - 1.09) / .09) * (1 - bell(s / .22))
    + .0045 * bell((side - .72 - (1.4 - y) * .55) / .07) * smoothstep(y, 1.1, 1.3);
  const skirt = .0068 * sin(5 * a + .8) * (1 - bell(s / .2)) * smoothstep(-y, -1.06, -.93);
  const back = .004 * bell(s / .12) * (c < 0 ? -1 : 0) * smoothstep(-y, -1.34, -1.2);
  const r = 1 + (lift + drag + skirt + back) / .15;
  p.set(square(s) * w * r, y, jacketRow(y, 3) + square(c) * d * r);
}

function jacket() {
  const parts: BufferGeometry[] = [];
  // The hem turns up inside, so the cloth has a thickness from below.
  parts.push(sheet(96, 66, true, (u, v, p) => {
    const inner = v < .06;
    const y = inner ? .918 + (.06 - v) * .55 : .918 + (v - .06) / .94 * .538;
    jacketAt(u * TAU, y, inner ? -.009 : -.003 * bell((v - .06) / .014), p);
  }, 1.02, .54));
  function panel(a0: number, a1: number, y0: number, y1: number, height: number) {
    parts.push(sheet(16, 40, false, (u, v, p) => {
      const edge = min(1, min(u, 1 - u) * 9, min(v, 1 - v) * 26);
      jacketAt(lerp(a0, a1, u), lerp(y0, y1, v), height * sqrt(edge * (2 - edge)) - .0004, p);
    }, (a1 - a0) * .16, y1 - y0));
  }
  panel(-.13, .15, .917, 1.447, .0082);
  panel(.42, .93, 1.185, 1.312, .006);
  panel(.41, .94, 1.287, 1.313, .0094);
  // A short standing collar with a small honest gap at the throat.
  parts.push(sheet(80, 14, false, (u, v, p) => {
    const outside = v < .5, h = outside ? v * 2 : 2 - v * 2, a = .03 + .05 * h + u * (TAU - .06 - .1 * h);
    const roll = .0032 * sqrt(max(0, 1 - ((v - .5) / .5) ** 8));
    const r = (outside ? roll : -roll) + .067 - .003 * h;
    const front = max(0, cos(a)) ** 3;
    p.set(sin(a) * r * 1.03, 1.436 + .045 * h - .010 * front * (1 - h) - .005 * front * h, -.013 + cos(a) * (r + .001));
  }, .43, .1));
  return fuse(...parts);
}

function stitching() {
  const stamps: Matrix4[] = [], p = v3(), q = v3(), o = new Object3D();
  function run(steps: number, trace: (t: number, out: Vector3) => void) {
    for (let i = 0; i < steps; i++) {
      trace((i + .2) / steps, p); trace((i + .8) / steps, q);
      o.position.lerpVectors(p, q, .5);
      o.lookAt(q);
      o.updateMatrix();
      stamps.push(o.matrix.clone());
    }
  }
  for (const a of [-.108, .128]) run(92, (t, out) => jacketAt(a, lerp(.93, 1.435, t), .0084, out));
  run(190, (t, out) => jacketAt(.17 + t * (TAU - .32), .944, .0004, out));
  for (const a of [.45, .9]) run(20, (t, out) => jacketAt(a, lerp(1.192, 1.284, t), .0063, out));
  run(18, (t, out) => jacketAt(lerp(.45, .9, t), 1.193, .0063, out));
  run(18, (t, out) => jacketAt(lerp(.44, .91, t), 1.293, .0097, out));
  return stamps;
}

/** Hip to hem in one piece of heavy cloth, with a pressed crease and two waist pleats. */
class Trouser {
  readonly sheet = new Sheet(44, 34, true, true);
  constructor(private readonly side: number) {
    for (let j = 0; j <= 34; j++) for (let i = 0; i <= 44; i++) this.sheet.thread(i, j, 2 + i / 44 * .6, j / 34 * .86);
  }
  update(hip: Vector3, knee: Vector3, ankle: Vector3, yaw: number, stir: number) {
    const cy = cos(yaw), sy = sin(yaw), bend = clamp((knee.z - (hip.z + ankle.z) / 2) * 9, 0, 1);
    for (let j = 0; j <= 34; j++) {
      // From the inside of the turned hem, out, and up to the hip.
      const inside = j === 0, v = inside ? .03 : max(0, (j - 1) / 33);
      const h = v * v * (.35 + .65 * v) + v * (1 - v) * .9;
      const low = h < .5, t = low ? h * 2 : h * 2 - 1;
      // A quadratic through the knee, since wool does not hinge.
      const a = (1 - h) * (1 - 2 * h), b = 4 * h * (1 - h), c = h * (2 * h - 1);
      const soft = .55, la = low ? 1 - t : 0, lb = low ? t : 1 - t, lc = low ? 0 : t;
      const x = lerp(la * ankle.x + lb * knee.x + lc * hip.x, a * ankle.x + b * knee.x + c * hip.x, soft);
      const y = lerp(la * ankle.y + lb * knee.y + lc * hip.y, a * ankle.y + b * knee.y + c * hip.y, soft) - .052 * (1 - h) ** 3;
      const z = lerp(la * ankle.z + lb * knee.z + lc * hip.z, a * ankle.z + b * knee.z + c * hip.z, soft);
      const wide = lerp(.102, .087, smoothstep(h, 0, .62)) + .006 * smoothstep(h, .6, .95) - (inside ? .006 : 0);
      const deep = lerp(.122, .1, smoothstep(h, 0, .62)) + .014 * smoothstep(h, .55, .95) - (inside ? .006 : 0);
      const breakFold = .010 * bell((h - .085) / .035) - .006 * bell((h - .15) / .03);
      for (let i = 0; i <= 44; i++) {
        const an = i / 44 * TAU, s = sin(an), k = cos(an);
        const wrap = an > PI ? an - TAU : an;
        const crease = (.026 * exp(-abs(wrap) * 4.4) + .018 * exp(-(PI - abs(wrap)) * 4.4)) * (1 - .55 * smoothstep(h, .8, 1));
        const pleat = smoothstep(h, .62, .98) * (.007 * bell((wrap - this.side * .5) / .1) - .007 * bell((wrap - this.side * .7) / .1));
        const swing = (.011 * sin(3 * an + 1.4 * this.side + 4 * h + .5 * sin(stir)) * (1 - h) ** 1.3 + .005 * sin(5 * an - 7 * h) * bell((h - .45) / .3)) * (1 - bell(wrap / .4));
        const knees = bend * .008 * sin(46 * h + 2 * s) * bell((h - .47) / .1) * (k < 0 ? 1 : .35);
        const tuck = smoothstep(h, .87, .955);
        const extra = (crease + pleat + swing + knees + breakFold * max(0, k) ** 2) * (1 - tuck) - .02 * tuck;
        const px = s * (wide + extra), pz = k * (deep + extra);
        this.sheet.put(i, j, x + px * cy + pz * sy, y - .012 * k * (1 - h) ** 8 * -1 + (inside ? .012 : 0), z - px * sy + pz * cy);
      }
    }
    this.sheet.seal();
  }
}

// [distance along the sleeve, radius, metres pushed past that station]
const SLEEVE: number[][] = [[-.09, .008, 0], [-.085, .024, 0], [-.066, .042, 0], [-.036, .053, 0]];
for (let i = 0; i <= 26; i++) {
  const s = i / 26;
  SLEEVE.push([s * .83, lerp(.0585, .0535, smoothstep(s, .1, .9)) + .004 * bell((s - .22) / .16), 0]);
}
SLEEVE.push([.832, .0555, 0], [.834, .0605, 0], [.842, .0628, 0], [.88, .063, 0], [.93, .0634, 0], [.985, .064, 0], [.998, .0634, 0],
  [1, .061, 0], [.992, .0585, 0], [.94, .055, 0], [.86, .04, 0], [.83, .018, 0]);

class Sleeve {
  readonly sheet = new Sheet(32, SLEEVE.length - 1, true, true);
  private readonly t1 = v3(); private readonly t2 = v3(); private readonly t = v3();
  private readonly b = v3(); private readonly n = v3(); private readonly c = v3();
  constructor() {
    SLEEVE.forEach(([s], j) => { for (let i = 0; i <= 32; i++) this.sheet.thread(i, j, i / 32 * .38, s * .5); });
  }
  update(shoulder: Vector3, elbow: Vector3, wrist: Vector3, pole: Vector3) {
    const { t1, t2, t, b, n, c } = this, R = .062;
    const l1 = t1.subVectors(elbow, shoulder).length(), l2 = t2.subVectors(wrist, elbow).length() - .036;
    t1.normalize(); t2.normalize();
    b.crossVectors(pole, t.subVectors(wrist, shoulder)).normalize();
    const fold = clamp(1 - t1.dot(t2), 0, 1);
    SLEEVE.forEach(([s, r], j) => {
      const d = s * (l1 + l2), k = clamp((d - l1 + R) / (2 * R), 0, 1);
      if (d < l1 - R) c.copy(shoulder).addScaledVector(t1, d);
      else if (d > l1 + R) c.copy(elbow).addScaledVector(t2, d - l1);
      else c.copy(elbow).addScaledVector(t1, -R * (1 - k) ** 2).addScaledVector(t2, R * k * k);
      t.copy(t1).lerp(t2, k * k * (3 - 2 * k)).normalize();
      n.crossVectors(t, b);
      const near = bell((d - l1) / .075), level = sqrt(max(0, 1 - t.y * t.y));
      const cuff = s > .831 ? 1 : 0;
      for (let i = 0; i <= 32; i++) {
        const a = i / 32 * TAU, ca = cos(a), sa = sin(a);
        // Gathered on the inside of the elbow, pulled smooth over the point of it.
        const gather = fold * near * (.0105 * sin(104 * (d - l1) + 1.3 * sa) * (.5 - .5 * ca) + .006 * ca);
        const twist = .0042 * sin(44 * d + 2 * a) * (1 - cuff) * smoothstep(s, .06, .2);
        const q = r + gather + twist;
        const x = n.x * ca - b.x * sa, y = n.y * ca - b.y * sa, z = n.z * ca - b.z * sa;
        const sag = level * .009 * max(0, -y) * smoothstep(s, .15, .5);
        this.sheet.put(i, j, c.x + x * q, c.y + y * (q + sag), c.z + z * q);
      }
    });
    this.sheet.seal();
  }
}

// ---------------------------------------------------------------- hands

// Four fingers from the thumb side: across, base height, three lengths, thickness.
const FINGERS = [
  [.0285, .087, .043, .027, .022, 1], [.0098, .091, .047, .030, .023, 1.03],
  [-.0092, .089, .043, .028, .022, .98], [-.0270, .082, .034, .021, .019, .87],
];
// Three curls for each finger, then the thumb's splay, opposition and two curls, then the fan.
type Grip = readonly number[];
const CUP: Grip = [.12, .3, .2, .16, .34, .22, .24, .4, .26, .36, .46, .3, .95, .22, .15, .15, .07];
const REST: Grip = [.2, .4, .24, .28, .46, .28, .34, .5, .3, .42, .54, .32, .42, .3, .25, .2, .02];
const CLASP: Grip = [.45, .6, .4, .5, .62, .4, .55, .66, .42, .6, .7, .44, .5, .5, .4, .3, .01];
const POISE: Grip = [.3, .42, .28, .34, .46, .3, .4, .5, .3, .46, .54, .32, .5, .72, .34, .3, .04];
const SHUT: Grip = [1.2, 1.45, .8, 1.24, 1.48, .82, 1.28, 1.5, .84, 1.32, 1.5, .84, .42, .8, .5, .5, .01];
// Where thumb and fingertip really meet: three finger curls, then splay, opposition and two thumb curls.
const TOUCH = [
  [1.08, .67, .31, .45, .94, .37, .02], [1.05, .85, .47, .25, .94, .41, .14],
  [1.01, .87, .5, .03, .79, .54, .09], [1.25, .77, .34, -.05, .6, .87, .34],
];
const PINCH: Grip = [1.08, .67, .31, .42, .5, .3, .28, .4, .24, .14, .3, .2, .45, .94, .37, .02, .05];
const FIST: Grip = [1.45, 1.62, 1.0, 1.48, 1.64, 1.0, 1.5, 1.64, 1.0, 1.5, 1.6, 1.0, .3, 1.0, .62, .66, 0];
const LINKS = 15;

function palmShape(thumb: number) {
  const row = curve([
    // height, half width, half depth, z
    [-.024, .001, .001, 0], [-.0225, .0095, .009, 0], [-.017, .0165, .0155, 0], [-.009, .0205, .019, 0], [-.004, .0205, .0185, 0], [-.002, .0178, .0158, 0],
    [.001, .026, .0165, 0], [.018, .0345, .0165, -.001], [.05, .0395, .0145, -.002], [.078, .038, .0115, -.002], [.088, .034, .009, -.001], [.091, .02, .004, 0],
  ]);
  return sheet(48, 72, true, (u, v, p) => {
    const a = u * TAU, y = lerp(-.024, .091, v), s = sin(a), c = cos(a);
    const w = row(y, 1), d = row(y, 2), body = smoothstep(y, .002, .02);
    let x = Math.sign(s) * abs(s) ** lerp(1, .72, body) * w, z = Math.sign(c) * abs(c) ** lerp(1, .8, body) * d + row(y, 3);
    const across = x * thumb;
    if (c > 0) z += body * (.006 * bell((across - .024) / .013) * bell((y - .03) / .024) - .006 * bell(across / .017) * bell((y - .05) / .024));
    // Shut lines between the four metacarpal plates on the back of the hand.
    else for (const g of [.019, .0004, -.018]) z += .0016 * bell((across - g) / .0011) * smoothstep(y, .034, .044);
    p.set(x, y, z);
  }, .2, .16);
}

function phalanx(tip: boolean) {
  // Along Y from 0 to 1, a shell with a flat back and a soft pad.
  const r = curve(tip
    ? [[.04, .0052, .0050], [.1, .0074, .0068], [.3, .0077, .007], [.62, .0070, .0062], [.86, .0052, .0046], [.96, .003, .0028], [1, .0004, .0004]]
    : [[.05, .0050, .0048], [.1, .0073, .0068], [.18, .0082, .0074], [.5, .0074, .0068], [.84, .0079, .0072], [.9, .0072, .0066], [.95, .005, .0048]]);
  return sheet(18, 16, true, (u, v, p) => {
    const a = u * TAU, y = lerp(tip ? .04 : .05, tip ? 1 : .95, v), c = cos(a);
    p.set(Math.sign(sin(a)) * abs(sin(a)) ** .85 * r(y, 1), y, (c > 0 ? c : -(abs(c) ** .7) * .92) * r(y, 2));
  }, .05, .03);
}

class Hand {
  readonly group = new Group();
  readonly tips = Array.from({ length: 5 }, () => v3());
  readonly grip = new Float32Array(17);
  private readonly thumb: number;
  private readonly q = new Quaternion(); private readonly turn = new Quaternion();
  private readonly at = v3(); private readonly o = new Object3D(); private readonly step = v3();
  constructor(readonly side: number, private readonly kit: { plate: InstancedMesh; tip: InstancedMesh; pin: InstancedMesh }) {
    this.thumb = -side;
  }
  private bend(axis: Vector3, angle: number) { this.q.multiply(this.turn.setFromAxisAngle(axis, angle)); }
  /** Solve five digits in the hand's own space, then stamp them through its matrix. */
  pose() {
    const { grip: g, q, at, o, thumb, kit } = this, first = this.side > 0 ? 0 : 1;
    this.group.updateMatrix();
    for (let f = 0; f < 5; f++) {
      const digit = FINGERS[f];
      q.identity();
      if (digit) {
        at.set(thumb * digit[0], digit[1], -.001);
        this.bend(Z, -thumb * (1.5 - f) * g[16]);
      } else {
        at.set(thumb * .027, .018, .006);
        this.bend(Z, -thumb * g[12]);
        this.bend(X, g[13] * .8);
        this.bend(Y, -thumb * (.75 + .5 * g[13]));
      }
      for (let k = 0; k < 3; k++) {
        const length = digit ? digit[2 + k] : [.044, .034, .027][k], thick = digit ? digit[5] : 1.16 - .06 * k;
        this.bend(X, digit ? g[f * 3 + k] : k === 0 ? 0 : g[13 + k]);
        o.position.copy(at);
        o.quaternion.copy(q);
        o.scale.set(thick, length, thick);
        o.updateMatrix();
        o.matrix.premultiply(this.group.matrix);
        if (k < 2) kit.plate.setMatrixAt(first * 10 + f * 2 + k, o.matrix); else kit.tip.setMatrixAt(first * 5 + f, o.matrix);
        o.scale.setScalar(thick);
        o.updateMatrix();
        o.matrix.premultiply(this.group.matrix);
        kit.pin.setMatrixAt(first * LINKS + f * 3 + k, o.matrix);
        at.add(this.step.set(0, length, 0).applyQuaternion(q));
      }
      this.tips[f].copy(at);
    }
    for (const m of [kit.plate, kit.tip, kit.pin]) m.instanceMatrix.needsUpdate = true;
  }
}
const X = v3(1), Y = v3(0, 1), Z = v3(0, 0, 1);

// ---------------------------------------------------------------- performance

/** Where a wrist goes, which way the fingers point, and which way the palm faces. */
type Reach = readonly [wrist: Vector3, fingers: Vector3, palm: Vector3, grip: Grip, behind: number];
const reach = (w: number[], f: number[], p: number[], grip: Grip, behind = 0): Reach => [v3(...w), v3(...f), v3(...p), grip, behind];
type Beat = Mood | 'clasp';
const BEATS: readonly Beat[] = ['idle', 'clasp', 'listening', 'thinking', 'speaking', 'needs-you', 'approved', 'unbound'];

const TUCKED = reach([-.045, 1.0, -.182], [.93, -.3, -.05], [.05, .12, -1], CLASP, 1);
const OFFER: Record<Beat, Reach> = {
  idle: reach([.305, 1.15, .19], [.76, .1, .62], [-.12, 1, .06], CUP),
  clasp: reach([.05, .985, -.208], [-.92, -.34, .04], [.05, .1, -1], CLASP, 1),
  listening: reach([.082, 1.055, .206], [-.94, -.28, .06], [.05, -.1, -1], CLASP),
  thinking: reach([.232, 1.2, .235], [-.12, .95, .24], [-.62, -.12, .76], POISE),
  speaking: reach([.3, 1.19, .225], [.42, .5, .76], [-.34, .84, -.3], SHUT),
  'needs-you': reach([.37, 1.335, .2], [.66, .48, .5], [-.62, -.1, .72], PINCH),
  approved: reach([.235, 1.19, .24], [-.1, .97, .16], [-.3, -.1, .94], FIST),
  unbound: reach([.262, .872, .02], [.04, -1, .12], [-1, 0, -.15], REST),
};
const OTHER: Record<Beat, Reach> = {
  idle: TUCKED, clasp: TUCKED, thinking: TUCKED, 'needs-you': TUCKED,
  listening: reach([-.086, 1.035, .172], [.94, -.26, .1], [.05, -.1, -1], CLASP),
  speaking: reach([-.262, .885, .06], [-.02, -1, .22], [1, .05, -.1], REST),
  approved: reach([-.258, .872, .03], [-.04, -1, .12], [1, 0, -.15], REST),
  unbound: reach([-.262, .872, .02], [-.04, -1, .12], [1, 0, -.15], REST),
};

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group();
  root.add(figure);
  figure.add(torso);
  const light = lighting();
  const wool = dress(finish(WOOL, .92, .02), 'wool', light), suiting = dress(finish(BURGUNDY, .84, .02), 'suiting', light);
  const rubber = dress(finish(0x2a2927, .8, .05), 'plain', light), dark = dress(finish(0x35322f, .42, .6), 'plain', light);
  suiting.side = DoubleSide;
  wool.side = DoubleSide;

  // Head and hourglass.
  const { jar, timer, wheel, upper, lower, fall, thread, mouth, metal, gold, sandy } = bellJar(light);
  const PIVOT = 1.489;
  jar.position.set(0, PIVOT, -.012);
  torso.add(jar);
  torso.add(new Mesh(turned([[.036, 1.42], [.036, 1.446], [.031, 1.45], [.031, 1.456], [.0335, 1.458], [.0335, 1.468], [.03, 1.471],
    [.026, 1.473], [.029, 1.478], [.03, 1.484], [.027, 1.49], [0, 1.494]], 40).translate(0, 0, -.012), metal));
  const lamp = new Object3D();
  lamp.position.y = .14;
  jar.add(lamp);
  const halo = glow(TONE.light, .5, .2), heart = glow(TONE.light, .15, .3);
  halo.position.y = heart.position.y = .14;
  halo.renderOrder = heart.renderOrder = 7;
  jar.add(halo, heart);

  // Tailoring.
  torso.add(new Mesh(jacket(), wool));
  const stitches = stitching();
  const seams = new InstancedMesh(new BoxGeometry(.0009, .0007, .0034), dress(finish(THREAD, .7), 'plain', light), stitches.length);
  stitches.forEach((m, i) => seams.setMatrixAt(i, m));
  torso.add(seams);
  const seat = curve([[.828, .015, .03], [.836, .06, .064], [.86, .12, .084], [.89, .15, .1], [.94, .16, .108], [.985, .15, .1]]);
  const pelvis = new Mesh(sheet(64, 22, true, (u, v, p) => {
    const a = u * TAU, y = lerp(.828, .985, v), w = a > PI ? a - TAU : a;
    const pleat = .005 * (bell((abs(w) - .42) / .06) - bell((abs(w) - .56) / .06)) + .004 * exp(-abs(w) * 30);
    p.set(sin(a) * (seat(y, 1) + pleat), y, cos(a) * (seat(y, 2) + pleat));
  }, .9, .21), suiting);
  figure.add(pelvis);

  const trousers = [1, -1].map(side => {
    const cloth = new Trouser(side);
    const mesh = new Mesh(cloth.sheet.geometry, suiting);
    mesh.frustumCulled = false;
    figure.add(mesh);
    return cloth;
  });

  // Feet: a cast heel and instep, a flexing three-plate toe, rubber beneath. Origin at the ball.
  const last = (rows: number[][], from: number, to: number, toes: boolean) => {
    const row = curve(rows);
    return sheet(36, 30, true, (u, v, p) => {
      const a = u * TAU, z = lerp(from, to, v), s = sin(a), c = cos(a), top = max(0, c);
      let h = row(z, 1), w = row(z, 2);
      if (toes) for (const g of [-.0135, .0135]) h -= .004 * bell((s * w - g) / .0016) * top;
      p.set(-Math.sign(s) * abs(s) ** .7 * w, .017 + (c > 0 ? c ** .8 * h : c * .004), z);
    });
  };
  const instep = last([[-.158, .004, .008], [-.154, .03, .024], [-.14, .055, .032], [-.105, .076, .035], [-.075, .07, .036], [-.035, .05, .041], [-.006, .038, .045], [-.001, .028, .042]], -.158, -.001, false);
  const toe = last([[.002, .027, .042], [.007, .035, .0455], [.03, .031, .046], [.058, .024, .041], [.076, .013, .029], [.083, .002, .008]], .002, .083, true);
  const tread = (from: number, to: number) => sheet(40, 5, true, (u, v, p) => {
    const a = u * TAU, z0 = (from + to) / 2, half = (to - from) / 2, s = sin(a), c = cos(a);
    const k = [.2, .97, 1, 1, .97, .2][Math.round(v * 5)];
    const z = z0 + Math.sign(c) * abs(c) ** .55 * half, wide = .049 - .5 * max(0, z - .02) ** 1.25 * 1.6 - .1 * max(0, -.05 - z);
    p.set(s * wide * k, [0, 0, .003, .014, .0175, .0175][Math.round(v * 5)], lerp(z0, z, k));
  });
  const feet = ([[instep, metal], [tread(-.163, .001), rubber], [toe, metal], [tread(-.001, .089), rubber]] as const).map(([g, m]) => {
    const mesh = new InstancedMesh(g, m, 2);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    figure.add(mesh);
    return mesh;
  });

  // Arms and hands.
  const parts = {
    plate: new InstancedMesh(phalanx(false), metal, 20), tip: new InstancedMesh(phalanx(true), metal, 10),
    pin: new InstancedMesh(fuse(new CylinderGeometry(.0052, .0052, .0136, 14).rotateZ(PI / 2), new SphereGeometry(.0056, 12, 8)), dark, 30),
  };
  const bones = new InstancedMesh(turned([[0, .06], [.0125, .065], [.0175, .09], [.0205, .1], [.0205, .2], [.0172, .215], [.0172, .24], [.0195, .25], [.0195, 1], [0, 1]], 32), metal, 2);
  for (const m of [...Object.values(parts), bones]) {
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    torso.add(m);
  }
  const arms = [1, -1].map(side => {
    const sleeve = new Sleeve(), hand = new Hand(side, parts);
    const mesh = new Mesh(sleeve.sheet.geometry, wool);
    mesh.frustumCulled = false;
    hand.group.add(new Mesh(palmShape(-side), metal));
    torso.add(mesh, hand.group);
    return {
      side, sleeve, hand, plan: side > 0 ? OFFER : OTHER, shoulder: v3(side * .162, 1.358, -.008),
      wrist: v3(), fingers: v3(), palm: v3(), elbow: v3(), pole: v3(),
    };
  });
  const [offer] = arms;

  // What the hand holds.
  const pile = new Mesh(sheet(32, 12, true, (u, v, p) => {
    const a = u * TAU, r = (1 - v) * (1 + .09 * sin(3 * a + 1) + .05 * sin(5 * a)), h = .0135 * (1 - r ** 1.5) - .003;
    p.set(sin(a) * r * .024, cos(a) * r * .027, max(h, -.003));
  }), sandy);
  sandy.side = DoubleSide;
  offer.hand.group.add(pile);
  const arc = shower(light, 460, 3), spill = shower(light, 46, 3);
  arc.own.size.value = .0012; arc.own.least.value = .0017; arc.own.gain.value = 1.25;
  torso.add(arc, spill);
  spill.own.spread.value.set(.004, .05, 1);
  spill.own.span.value = .3;
  const bead = new Mesh(new SphereGeometry(1, 20, 14), new MeshStandardMaterial({ color: TONE.amber, emissive: TONE.amber, emissiveIntensity: 1.4, roughness: .3 }));
  const beadHalo = glow(TONE.amber, .2, 0), spark = glow(TONE.mint, .2, 0), ember = glow(TONE.lightHot, .05, 0);
  torso.add(bead, beadHalo, spark, ember);
  for (const s of [beadHalo, spark, ember]) s.renderOrder = 7;

  // Resolve light and clipping at draw time, wherever the hall has put and scaled the figure.
  const lampAt = v3();
  const resolve = (_r: unknown, _s: unknown, camera: Camera) => {
    light.uRig.value.copy(root.matrixWorld).invert();
    light.uLamp.value.copy(lampAt.setFromMatrixPosition(lamp.matrixWorld)).applyMatrix4(camera.matrixWorldInverse);
  };
  figure.traverse(o => { if (o instanceof Mesh) o.onBeforeRender = resolve; });

  const share = Object.fromEntries(BEATS.map(b => [b, 0])) as Record<Beat, number>;
  const turnTo = new Spring(0, 34, 8.2), tiltZ = new Spring(-.16, 70, 11), tiltX = new Spring(.04, 80, 12), tick = new Spring(0, 900, 26);
  const heading = new Follow(0, .13), stepping = new Follow(0, .1), pour = new Follow(1, .16), heldSand = new Follow(1, .35), aside = new Follow(0, .3);
  const up = v3(), q = new Quaternion(), m = new Matrix4(), o = new Object3D(), a = v3(), b = v3(), c = v3(), land = v3(), start = v3();
  const hip = v3(), knee = v3(), ankle = v3(), tint = new Color();
  let top = .4, bottom = .27, turns = 0, walk = 1.1, phase = 0, before: Mood = 'idle';

  function digits(g: Float32Array, phase: number, t: number, live: boolean) {
    // Thinking: the thumb visits each fingertip in turn.
    if (share.thinking > .001) {
      const n = live ? t * 1.5 : .5, k = Math.floor(n) % 4, f = [0, 1, 2, 1][k], press = live ? sin(PI * (n % 1)) ** .32 : 1, w = share.thinking * press;
for (let i = 0; i < 7; i++) { const k = i < 3 ? f * 3 + i : 9 + i; g[k] += (TOUCH[f][i] - POISE[k]) * w; }
    }
    // Speaking: one finger opens with each point made, then the hand gathers for the next set.
    if (share.speaking > .001) {
      const n = live ? (phase * 1.25 + .4) % 6.4 : 3.2;
      for (let f = 0; f < 5; f++) {
        const open = share.speaking * smoothstep(n, f + .1, f + .55) * (1 - smoothstep(n, 5.8, 6.35));
        // The thumb opens first, then from the forefinger outward.
        if (f === 0) for (let i = 12; i < 16; i++) g[i] += (CUP[i] - SHUT[i]) * open;
        else for (let i = 0; i < 3; i++) g[(f - 1) * 3 + i] += (CUP[(f - 1) * 3 + i] * .6 - SHUT[(f - 1) * 3 + i]) * open;
      }
      return min(4, max(0, Math.floor(n - .3)));
    }
    return 1;
  }

  return { root, update(f: Frame) {
    root.visible = f.presence > .001;
    if (!root.visible) return;
    const w = f.weight, live = !f.reduced, dt = live ? f.dt : 0, t = live ? f.time : 1.2;
    if (before !== f.mood) phase = 0;
    before = f.mood;
    phase += dt;
    const wait = w['needs-you'], yes = w.approved, away = w.unbound, beat = live ? f.beat : 0, voice = live ? f.voice : .5 * w.speaking;
    const here = smoothstep(f.presence, 0, 1);
    light.uTop.value = f.presence > .55 ? 9 : lerp(.02, 1.95, smoothstep(f.presence, 0, .54));
    light.uDusk.value = f.night;
    light.uClock.value = t;

    // At leisure it catches sand for a while, then folds both hands behind its back.
    const round = t % 21, fold = live ? smoothstep(round, 12.5, 13.6) * (1 - smoothstep(round, 19.6, 20.8)) : 0;
    aside.to(fold, dt);
    for (const k of BEATS) share[k] = k === 'clasp' ? w.idle * aside.value : k === 'idle' ? w.idle * (1 - aside.value) : w[k];

    // ---- stance and gait
    const pace = live ? min(1, Math.hypot(f.travel.x, f.travel.z) * 2.2) : 0;
    const leave = live ? smoothstep(away, .2, .9) * (1 - smoothstep(phase, 1.5, 2.3)) : 0;
    const enter = live ? (1 - here) * .9 : 0;
    const go = stepping.to(max(pace, leave, enter), dt);
    walk += dt * go * 6.6;
    const bearing = pace > .02 ? Math.atan2(f.travel.x, max(.12, f.travel.z)) * .8 * pace : 0;
    const sway = sin(t * .83), breath = sin(t * 1.6);
    figure.rotation.y = heading.to(bearing + .1 * w.idle - .06 * w.thinking + .34 * f.look.yaw * w.listening - .12 * wait + (PI - .42) * away, dt);
    figure.position.z = -.12 * away - .16 * (1 - here);
    const drop = .012 * go * abs(cos(walk)) + .006 * w.thinking + .008 * yes * beat;
    const shift = .010 * sway * (1 - go) + .012 * w.listening;
    pelvis.position.set(shift, -drop, 0);
    pelvis.rotation.set(0, .09 * go * sin(walk + PI / 2), .012 * sway);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1, p = walk + (i ? PI : 0), swing = max(0, sin(p));
      const stand = side > 0 ? .085 : -.085, near = Math.atan2(sin(p), cos(p));
      const z = lerp(stand, -.145 * cos(p), go) + .045, x = side * lerp(.098, .07, go);
      const heel = go * .62 * bell((near - .1) / .62) - go * .2 * bell((near - 2.75) / .5) + (1 - go) * (side < 0 ? .05 + .03 * w.listening + .1 * wait : 0);
      const lift = go * .042 * swing ** 1.3, splay = side * lerp(.2, .06, go), toeFlat = near < .35 || heel < 0 ? 1 : 1 - clamp(swing * 2, 0, 1);
      o.position.set(x, lift + (heel < 0 ? -heel * .1 : 0), z);
      o.rotation.set(heel, splay, 0, 'YXZ');
      o.scale.setScalar(1);
      o.updateMatrix();
      feet[0].setMatrixAt(i, o.matrix); feet[1].setMatrixAt(i, o.matrix);
      ankle.set(0, .078, -.102).applyMatrix4(o.matrix);
      // The toe stays on the floor until the foot is high enough to carry its angle.
      if (heel > 0) o.rotation.x = min(heel * (1 - toeFlat), lift * 9);
      o.updateMatrix();
      feet[2].setMatrixAt(i, o.matrix); feet[3].setMatrixAt(i, o.matrix);
      hip.set(side * .083 + shift, .94 - drop, side * .02 * go * sin(walk + PI / 2) + .004);
      solve(hip, ankle, .442, .432, a.set(side * .12, 0, 1), knee);
      trousers[i].update(hip, knee, ankle, splay * .6, t * .9 + walk);
    }
    for (const part of feet) part.instanceMatrix.needsUpdate = true;

    // ---- torso, pivoting at the waist
    torso.rotation.set(.012 * breath + .055 * w.listening + .035 * w.thinking + .05 * go * (1 - away) + .06 * yes * beat,
      -.08 * go * sin(walk + PI / 2) + .05 * sway * w.idle + .1 * w.speaking * sin(t * 1.3) + .06 * wait,
      .014 * sway - .03 * w.listening - .02 * wait, 'YXZ');
    torso.position.set(shift, .0025 * breath - drop, 0);
    a.set(0, .94, 0).applyEuler(torso.rotation);
    torso.position.x -= a.x; torso.position.y += .94 - a.y; torso.position.z -= a.z;

    // ---- the jar: inquisitive, attentive, absorbed, courteous
    const nod = yes * beat;
    jar.rotation.set(
      tiltX.to(.05 * w.idle + .13 * w.listening + .17 * w.thinking + .03 * w.speaking - .05 * wait + .1 * away + .42 * nod + f.look.pitch * (.3 + .4 * w.listening), dt) + .035 * voice,
      .5 * f.look.yaw * (.35 + .65 * w.listening + .5 * w.speaking) + .1 * w.idle * sin(t * .47) - .16 * w.thinking + .16 * wait,
      tiltZ.to(-.15 * share.idle - .05 * share.clasp - .33 * w.listening + .12 * w.thinking - (.05 + .05 * sin(t * 1.9)) * w.speaking - .2 * wait - .03 * away, dt) + .012 * sin(t * .9), 'YXZ');

    // ---- the hourglass
    const upright = turns * PI + PI * (1 - smoothstep(f.presence, .4, .98));
    const angle = turnTo.to(upright + w.thinking * .62 * sin(t * 1.75) + away * PI / 2, dt);
    timer.rotation.z = angle;
    up.set(0, 1, 0).applyQuaternion(q.multiplyQuaternions(jar.quaternion, timer.quaternion).invert());
    const running = smoothstep(abs(up.y), .3, .62), high = up.y > 0 ? top : bottom;
    const flow = running * smoothstep(high, .004, .03);
    const moved = min(high, dt * flow / 46) * (up.y > 0 ? 1 : -1);
    top = clamp(top - moved, 0, 1);
    bottom = clamp(bottom + moved, 0, 1);
    if (high < .008 && running > .95 && here > .99 && w.idle > .9) turns++;
    upper.update(top, up, up.y > 0 ? flow : 0, dt);
    lower.update(bottom, up, up.y < 0 ? flow : 0, dt);
    const depth = -(up.y > 0 ? lower.crest : upper.crest);
    thread.visible = flow > .05 && depth > .004;
    thread.quaternion.setFromUnitVectors(Y, up);
    thread.scale.set(flow, max(.001, depth), flow);
    fall.visible = flow > .02;
    fall.own.level.value = flow;
    fall.own.speed.value.copy(up).multiplyScalar(-.05);
    fall.own.pull.value.copy(up).multiplyScalar(-2 * max(.004, depth - .021) / .42 ** 2);
    fall.own.spread.value.set(.0022, .036, 0);
    // The escapement releases one tooth at a time.
    wheel.rotation.z = tick.to(-Math.floor(t * 2) * TAU / 15 * (1 - .9 * away), dt);

    // ---- arms
    let point = 1;
    for (const arm of arms) {
      const { wrist, fingers, palm, hand, pole, side } = arm;
      wrist.set(0, 0, 0); fingers.set(0, 0, 0); palm.set(0, 0, 0);
      hand.grip.fill(0);
      let behind = 0;
      for (const k of BEATS) {
        const n = share[k];
        if (n < .0005) continue;
        const [at, along, face, grip, back] = arm.plan[k];
        wrist.addScaledVector(at, n); fingers.addScaledVector(along, n); palm.addScaledVector(face, n);
        for (let i = 0; i < 17; i++) hand.grip[i] += grip[i] * n;
        behind += back * n;
      }
      // A free arm swings against the leg on its own side.
      const loose = (1 - behind) * (side > 0 ? away : 1 - share.idle - share.thinking - wait), carry = side < 0 ? go * w.idle * (1 - away) : 0;
      if (carry > .001) {
        const [at, along, face, grip] = OTHER.unbound;
        wrist.lerp(at, carry); fingers.lerp(along, carry); palm.lerp(face, carry);
        for (let i = 0; i < 17; i++) hand.grip[i] += (grip[i] - hand.grip[i]) * carry;
        behind *= 1 - carry;
      }
      const swing = go * max(loose, carry) * cos(walk + (side > 0 ? 0 : PI));
      wrist.z += .13 * swing; wrist.y += .03 * abs(swing); fingers.z += .3 * swing;
      wrist.y += .004 * breath * (1 - behind);
      if (side > 0) {
        wrist.y += w.speaking * (.022 * voice + .01 * sin(t * 2.1)) + .012 * share.idle * sin(t * 1.1) - .03 * yes * beat;
        wrist.x += .012 * w.speaking * sin(t * 1.7);
        wrist.z += .02 * wait * sin(t * 2.2) * Number(live);
        point = digits(hand.grip, phase, t, live);
      }
      // Go round the jacket, never through it.
      const inside = Math.hypot(wrist.x / .236, wrist.z / .172);
      if (inside < 1 && wrist.y < 1.36) { const push = 1 / max(.2, inside); wrist.x *= push; wrist.z *= push; }
      fingers.normalize();
      palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
      pole.set(side * lerp(.62, 1, behind), lerp(-1, -.25, behind), lerp(-.42, -.62, behind)).normalize();
      solve(arm.shoulder, wrist, .272, .262, pole, arm.elbow);
      arm.sleeve.update(arm.shoulder, arm.elbow, wrist, pole);
      hand.group.position.copy(wrist);
      hand.group.quaternion.setFromRotationMatrix(m.makeBasis(a.crossVectors(fingers, palm), fingers, palm));
      hand.pose();
      o.position.copy(wrist);
      o.quaternion.setFromUnitVectors(Y, a.subVectors(arm.elbow, wrist).normalize());
      o.scale.set(1, .15, 1);
      o.updateMatrix();
      bones.setMatrixAt(side > 0 ? 0 : 1, o.matrix);
    }
    bones.instanceMatrix.needsUpdate = true;

    // ---- the sand in the hand
    const held = heldSand.to(share.idle > .6 ? 1 : w.speaking > .5 ? .62 : 0, dt);
    pile.visible = held > .03;
    pile.position.set(0, .05, .0045);
    pile.scale.set(held ** .5, held ** .5, held);
    // The arc runs only when there is an open palm under it.
    const open = pour.to(share.idle > .82 && here > .97 ? 1 : 0, dt) * smoothstep(share.idle, .7, .95) * (1 - away);
    jar.updateMatrix();
    start.copy(mouth).applyMatrix4(jar.matrix);
    land.set(0, .05, .012).applyMatrix4(offer.hand.group.matrix);
    arc.visible = open > .02;
    const G = 6.2, time = sqrt(max(.02, 2 * (start.y - land.y) / G));
    arc.own.from.value.copy(start);
    arc.own.span.value = time;
    arc.own.speed.value.subVectors(land, start).setY(0).divideScalar(time);
    arc.own.pull.value.set(0, -G, 0);
    arc.own.spread.value.set(.0045, .026, 0);
    arc.own.level.value = open;
    // Strays: from between two fingertips while offering, from each finger as it opens in speech.
    const loose = max(share.idle * held, w.speaking);
    spill.visible = loose > .1 && here > .97;
    a.copy(offer.hand.tips[1]);
    if (w.speaking > .5) a.copy(offer.hand.tips[(point + 4) % 5]); else a.lerp(offer.hand.tips[2], .5);
    spill.own.from.value.copy(a.applyMatrix4(offer.hand.group.matrix));
    spill.own.speed.value.set(0, -.05, 0);
    spill.own.pull.value.set(0, -3.4, 0);
    spill.own.level.value = loose * (w.speaking > .5 ? .85 : .6);

    // ---- one grain, waiting on you
    b.copy(offer.hand.tips[0]).lerp(offer.hand.tips[4], .5).applyMatrix4(offer.hand.group.matrix);
    const pulse = live ? .5 + .5 * sin(t * 3.1) : .7;
    bead.visible = beadHalo.visible = wait > .02;
    bead.position.copy(b); beadHalo.position.copy(b);
    bead.scale.setScalar(.0078 * wait);
    beadHalo.scale.setScalar(.15 + .06 * pulse);
    beadHalo.material.opacity = wait * (.55 + .35 * pulse);
    // ---- and one mint spark, closed in the fist
    c.set(0, .072, .034).applyMatrix4(offer.hand.group.matrix);
    spark.visible = ember.visible = yes > .02;
    spark.position.copy(c); ember.position.copy(c);
    spark.scale.setScalar(.17 + .2 * beat);
    spark.material.opacity = yes * (.72 + .28 * beat);
    ember.scale.setScalar(.045 + .05 * beat);
    ember.material.color.setHex(TONE.mint).lerp(tint.setHex(TONE.lightHot), .5);
    ember.material.opacity = yes * .85;

    // ---- the lamp the sand makes
    tint.setHex(TONE.light).lerp(c0, wait * .8).lerp(c1, yes * .35);
    light.uLampTint.value.copy(tint);
    const level = (1 - .78 * away) * (.86 + .14 * sin(t * 1.3) + .5 * voice + .12 * beat);
    light.uLampLevel.value = level * lerp(.42, 2.3, f.night);
    halo.material.color.copy(tint); heart.material.color.copy(tint);
    halo.material.opacity = smoothstep(here, .5, .8) * level * lerp(.07, .22, f.night);
    heart.material.opacity = smoothstep(here, .5, .8) * level * lerp(.1, .26, f.night);
    gold.emissiveIntensity = (.2 + .35 * f.night) * (1 - .6 * away);
  } };
}
const c0 = new Color(TONE.amber), c1 = new Color(TONE.mint);

const along = v3(), out = v3();
/** Two bones. Shortens the reach rather than tearing the joint. `end` may be pulled in. */
function solve(from: Vector3, end: Vector3, first: number, second: number, pole: Vector3, joint: Vector3) {
  const d = min(along.subVectors(end, from).length(), (first + second) * .998);
  along.normalize();
  end.copy(from).addScaledVector(along, d);
  out.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  const x = (first * first - second * second + d * d) / (2 * d);
  joint.copy(from).addScaledVector(along, x).addScaledVector(out, sqrt(max(0, first * first - x * x)));
}
