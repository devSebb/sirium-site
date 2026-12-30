import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  Euler, Float32BufferAttribute, FrontSide, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
  type Side,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { glow, Spring, TONE, type Candidate, type Mood } from '../kit';
import { abs, cos, cut, limit, pi, sin } from './form';

/**
 * Bowline, a small harbour tug on legs. A winch fills the chest, a signal lantern is the head
 * and one lit tow line runs from the drum, through the fingers, to a socket in the floor.
 * The line leads: its slack and tension set the drum, the knees and the lean of the hull.
 *
 * Every rigid piece is one merged buffer. Colour, metalness, roughness and paint wear travel
 * with the vertices, so the whole machine shares a single material.
 */

const { smoothstep: smooth, lerp, damp } = MathUtils;

// ---------------------------------------------------------------- materials

type Coat = [color: number, metal: number, rough: number, wear: number];
const YELLOW: Coat = [0xc98f16, 0, .39, .4];
const IVORY: Coat = [0xcfc2a8, 0, .45, .34];
const RUBBER: Coat = [0x191a1b, 0, .74, 0];
const BRASS: Coat = [TONE.brass, .95, .29, 0];
const BRONZE: Coat = [0x8a6a48, .9, .4, 0];
const STEEL: Coat = [0xb4b6b8, .95, .2, 0];
const IRON: Coat = [0x34322f, .75, .46, 0];
const TICK: Coat = [0x1d1c1a, 0, .6, 0];
/** Yellow over ivory, divided in the shader where the rubbing strake runs. */
const HULL: Coat = [-1, 0, .37, .3];
const SEAM = .062;

const shared = () => ({
  toRoot: { value: new Matrix4() },
  sweep: { value: 3 },
  night: { value: 0 },
  headAt: { value: new Vector3() },
  chestAt: { value: new Vector3() },
  handAt: { value: new Vector3() },
  plugAt: { value: new Vector3() },
  headGlow: { value: 1 },
  lineGlow: { value: 1 },
  tint: { value: new Color(TONE.light) },
  plugTint: { value: new Color(TONE.light) },
  clock: { value: 0 },
  pulse: { value: 99 },
  gaze: { value: 0 },
});
type Shared = ReturnType<typeof shared>;

const NOISE = /* glsl */ `
  float hash3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float grain(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

const SWEEP = /* glsl */ `
  float edgeOfSweep(float y, float n) {
    float d = sweep + .05*(n - .5) - y;
    if (d < 0.) discard;
    return 1. - smoothstep(0., .03, d);
  }`;

function enamel(u: Shared, side: Side) {
  const material = new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1, side });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec3 surf; uniform mat4 toRoot;
        varying vec3 vSurf, vObj, vRoot, vRootN;`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        mat4 rig = toRoot * modelMatrix;
        #ifdef USE_INSTANCING
          rig = rig * instanceMatrix;
        #endif
        vSurf = surf; vObj = position;
        vRoot = (rig * vec4(transformed, 1.)).xyz;
        vRootN = mat3(rig) * objectNormal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform float sweep, night, headGlow, lineGlow;
        uniform vec3 headAt, chestAt, handAt, plugAt, tint, plugTint;
        varying vec3 vSurf, vObj, vRoot, vRootN;
        ${NOISE} ${SWEEP}
        float lampOn(vec3 at, vec3 n, float reach) {
          vec3 d = at - vRoot; float q = dot(d, d), r = reach*reach;
          float k = r / (r + q);
          return k * k * max(0., .86*dot(n, d) / sqrt(q + 1e-5) + .14);
        }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec3 paint = vColor.rgb;
        float wear = vSurf.z;
        if (paint.r < 0.) {
          float top = step(${SEAM}, vObj.y);
          paint = mix(vec3(.62, .54, .39), vec3(.584, .275, .008), top);
          wear += .22*exp(-abs(vObj.y - ${SEAM})*34.);
        }
        float broad = grain(vObj*27. + 3.7), fine = grain(vObj*96.), dust = grain(vObj*240.);
        float n = .55*broad + .3*fine + .15*dust;
        float seep = edgeOfSweep(vRoot.y, fine);
        float mMetal = vSurf.x, mRough = vSurf.y;
        if (mMetal < .5) {
          paint *= .9 + .17*grain(vObj*7.);
          // Paint lets go at the worked edges: a dark lip, grey primer, then bright metal.
          float worn = n - mix(.94, .46, wear);
          float chip = step(.001, wear)*smoothstep(0., .008, worn), bare = step(.001, wear)*smoothstep(.035, .05, worn);
          paint *= 1. - .35*step(.001, wear)*smoothstep(-.022, 0., worn)*(1. - chip);
          paint = mix(paint, vec3(.17, .165, .155), chip);
          paint = mix(paint, vec3(.36, .33, .29), bare);
          mMetal = mix(mMetal, .85, bare);
          mRough = mix(mRough + .12*(fine - .5), mix(.7, .36, bare), chip);
        } else {
          paint *= .74 + .5*n;
          mRough = clamp(mRough + .34*(n - .5), .12, 1.);
        }
        diffuseColor.rgb *= paint;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mMetal;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        vec3 rootN = normalize(vRootN) * (gl_FrontFacing ? 1. : -1.);
        vec3 relit = vec3(1., .77, .46) * headGlow * 1.5 * lampOn(headAt, rootN, .19)
          + tint * lineGlow * (1.1*lampOn(chestAt, rootN, .2) + .95*lampOn(handAt, rootN, .11))
          + plugTint * lineGlow * 1.2 * lampOn(plugAt, rootN, .12);
        totalEmissiveRadiance += diffuseColor.rgb * relit * mix(.8, 1.9, night);
        float turnAway = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.4);
        totalEmissiveRadiance += turnAway * (vec3(.12, .11, .2)*night + vec3(.05, .035, .015));
        totalEmissiveRadiance += seep * vec3(2.2, 1.35, .55);`);
  };
  return material;
}

/** Lit optical fibre. `run` is metres from the drum, so a pulse can travel off the reel. */
function fibre(u: Shared, wound: boolean) {
  return new ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      attribute float run; uniform mat4 toRoot;
      varying float vRun, vY, vX; varying vec3 vN, vV, vRootN;
      void main() {
        vRun = run; vX = position.x;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vN = normalMatrix * normal; vV = -p.xyz;
        vRootN = mat3(toRoot * modelMatrix) * normal;
        vY = (toRoot * modelMatrix * vec4(position, 1.)).y;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float clock, pulse, sweep, night, lineGlow;
      varying float vRun, vY, vX; varying vec3 vN, vV, vRootN;
      ${SWEEP}
      void main() {
        float seep = edgeOfSweep(vY, .5);
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float bead = fract(vRun*${wound ? '1.7' : '4.6'} - clock);
        bead = exp(-pow((bead - .5)*${wound ? '5.' : '11.'}, 2.));
        float mint = exp(-pow((vRun - pulse)/.075, 2.));
        vec3 warm = mix(tint, vec3(1., .95, .84), .62);
        ${wound ? /* glsl */ `
          float day = .5 + .3*max(0., normalize(vRootN).y) + .3*max(0., dot(normalize(vRootN), vec3(-.45, .3, .84)));
          vec3 c = mix(tint*vec3(.4, .29, .17), warm*(day - .1*night), pow(facing, 1.15)) * (.72 + .28*lineGlow) + tint*bead*.2 + tint*.22*exp(-pow(vX/.1, 2.));`
        : /* glsl */ `
          vec3 c = mix(tint*vec3(.8, .62, .42), warm*.98, smoothstep(.2, 1., facing)) * (.62 + .38*lineGlow) + vec3(1., .93, .8)*bead*.55;`}
        c = mix(c, vec3(.36, 1., .7)*(.7 + .5*facing), mint);
        gl_FragColor = vec4(c + seep*vec3(1., .6, .2), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** A soft sheath of light around the same line. */
function sheath(u: Shared) {
  return new ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      attribute float run; varying float vRun; varying vec3 vN, vV;
      void main() {
        vRun = run;
        vec4 p = modelViewMatrix * vec4(position + normal*.02, 1.);
        vN = normalMatrix * normal; vV = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float night, pulse, lineGlow; varying float vRun; varying vec3 vN, vV;
      void main() {
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 5.);
        float mint = exp(-pow((vRun - pulse)/.12, 2.));
        gl_FragColor = vec4(mix(tint, vec3(.3, 1., .66), mint) * f * lineGlow * (.26 + .2*night + .4*mint), 1.);
        #include <colorspace_fragment>
      }`,
    blending: AdditiveBlending, transparent: true, depthWrite: false,
  });
}

/** Ribbed signal glass. The hot part of the flame gathers where the lantern is looking. */
function lens(u: Shared) {
  return new ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      uniform mat4 toRoot; varying vec3 vP, vN, vV; varying float vY;
      void main() {
        vP = position; vec4 p = modelViewMatrix * vec4(position, 1.);
        vN = normalMatrix * normal; vV = -p.xyz;
        vY = (toRoot * modelMatrix * vec4(position, 1.)).y;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float headGlow, night, gaze, sweep; varying vec3 vP, vN, vV; varying float vY;
      ${SWEEP}
      void main() {
        float seep = edgeOfSweep(vY, .5);
        vec3 n = normalize(vN), v = normalize(vV);
        float facing = abs(dot(n, v));
        vec2 out2 = normalize(vP.xz);
        float ahead = atan(out2.x, out2.y), high = (vP.y - .099)/.052;
        float eye = exp(-ahead*ahead*mix(1.6, 3.4, gaze) - high*high*1.5);
        float column = pow(facing, 1.7);
        vec3 c = mix(vec3(.45, .2, .065), vec3(1., .72, .38), column) * (.52 + .3*headGlow);
        c += vec3(1., .86, .6) * eye * (.2 + .3*headGlow) * (.45 + .55*facing);
        // Each prism carries one clean reflected line from the sky.
        c += vec3(.8, .86, .95) * pow(max(0., dot(n, normalize(vec3(-.38, .62, .68)))), 26.) * mix(.42, .1, night);
        gl_FragColor = vec4(c + seep*vec3(1., .6, .2), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- shapes

const place = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));

/** Gathers finished parts into one buffer for one rigid body. */
class Mould {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private s: number[] = [];
  private i: number[] = [];

  add(g: BufferGeometry, coat: Coat, at?: Matrix4, wear?: (x: number, y: number, z: number) => number): this {
    if (at) g.applyMatrix4(at);
    const base = this.p.length / 3, P = g.getAttribute('position'), N = g.getAttribute('normal');
    const color = coat[0] < 0 ? new Color(-1, -1, -1) : new Color(coat[0]);
    for (let k = 0; k < P.count; k++) {
      this.p.push(P.getX(k), P.getY(k), P.getZ(k));
      this.n.push(N.getX(k), N.getY(k), N.getZ(k));
      this.c.push(color.r, color.g, color.b);
      this.s.push(coat[1], coat[2], wear ? wear(P.getX(k), P.getY(k), P.getZ(k)) : coat[3]);
    }
    const flip = at && at.determinant() < 0;
    const count = g.index ? g.index.count : P.count;
    for (let k = 0; k < count; k += 3) {
      const a = g.index ? g.index.getX(k) : k, b = g.index ? g.index.getX(k+1) : k+1, c = g.index ? g.index.getX(k+2) : k+2;
      if (flip) this.i.push(base+a, base+c, base+b); else this.i.push(base+a, base+b, base+c);
    }
    g.dispose();
    return this;
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.c, 3));
    g.setAttribute('surf', new Float32BufferAttribute(this.s, 3));
    g.setIndex(this.i);
    return g;
  }
}

/** Lathe work, profile from bottom to top. Hard corners get a real chamfer to catch the light. */
function turn(profile: [number, number][], sides = 36, bevel = .0022) {
  const line: [number, number][] = [];
  profile.forEach(([r, y], i) => {
    const a = profile[i-1], b = profile[i+1];
    if (!a || !b) { line.push([r, y]); return; }
    const la = Math.hypot(r-a[0], y-a[1]), lb = Math.hypot(b[0]-r, b[1]-y);
    const bend = ((r-a[0])*(b[0]-r) + (y-a[1])*(b[1]-y)) / (la*lb);
    if (bend > .8) { line.push([r, y]); return; }
    const ka = Math.min(bevel, la*.4)/la, kb = Math.min(bevel, lb*.4)/lb;
    line.push([r+(a[0]-r)*ka, y+(a[1]-y)*ka], [r+(b[0]-r)*kb, y+(b[1]-y)*kb]);
  });
  const normals = line.slice(1).map(([r, y], i) => {
    const dr = r-line[i][0], dy = y-line[i][1], l = Math.hypot(dr, dy) || 1;
    return [dy/l, -dr/l];
  });
  const p: number[] = [], n: number[] = [], index: number[] = [];
  normals.forEach((own, i) => {
    for (const end of [0, 1]) {
      const next = normals[i + (end ? 1 : -1)];
      let [nr, ny] = own;
      if (next && next[0]*nr + next[1]*ny > .78) { nr += next[0]; ny += next[1]; }
      const l = Math.hypot(nr, ny), [r, y] = line[i+end];
      for (let k = 0; k <= sides; k++) {
        const a = 2*pi*k/sides;
        p.push(r*sin(a), y, r*cos(a));
        n.push(nr/l*sin(a), ny/l, nr/l*cos(a));
      }
    }
    const row = sides+1, base = i*2*row;
    for (let k = 0; k < sides; k++) index.push(base+k, base+k+1, base+row+k+1, base+k, base+row+k+1, base+row+k);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(n, 3));
  g.setIndex(index);
  return g;
}

/** Pressed rubber pleats, fuller in the middle of the run. */
function bellows(r: number, low: number, high: number, folds: number, depth = .008) {
  const rows: [number, number][] = [];
  for (let i = 0; i <= folds*6; i++) {
    const v = i/(folds*6);
    rows.push([r*(1 + .07*sin(pi*v)) - depth*(.5 + .5*cos(2*pi*folds*v))**1.6, lerp(low, high, v)]);
  }
  return turn(rows, 32, 0);
}

function tube(points: number[][], width: number, closed = false, steps = points.length*4, sides = 8) {
  return new TubeGeometry(new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)), closed), steps, width, sides, closed);
}

const bolt = (r = .006) => new SphereGeometry(r, 8, 4, 0, 2*pi, 0, pi/2);
const block = (x: number, y: number, z: number, r = .006) => new RoundedBoxGeometry(x, y, z, 2, r);

/** Unnumbered tide marks, engraved around the front of a sleeve. */
function graduations(m: Mould, r: number, low: number, high: number, turnTo = 0) {
  const count = 9;
  for (let i = 0; i < count; i++) {
    const wide = i % 4 === 0 ? .4 : .22;
    m.add(new CylinderGeometry(r, r, .0024, 6, 1, true, turnTo - wide/2, wide), TICK, place(0, lerp(low, high, i/(count-1)), 0));
  }
  m.add(new CylinderGeometry(r, r, high-low, 1, 1, true, turnTo - .012, .024), TICK, place(0, (low+high)/2, 0));
}

// ---- the hull: a flattened buoy with a real window pressed through its front

const W = .418, TOP = .238, BOTTOM = .305, DEEP = .252, M = 2.3;
const hullN = (y: number) => y > 0 ? 3.05 : 2.1;
function shellQ(x: number, y: number) {
  const n = hullN(y);
  return (abs(x/W)**n + abs(y/(y > 0 ? TOP : BOTTOM))**n)**(1/n);
}
const shellZ = (x: number, y: number) => DEEP*Math.max(0, 1 - shellQ(x, y)**M)**(1/M);
/** Distance from the axis to the skin at one height, heading `a` from straight ahead. */
function girth(y: number, a: number) {
  let lo = 0, hi = .6;
  for (let i = 0; i < 24; i++) {
    const r = (lo+hi)/2;
    if (shellQ(r*sin(a), y)**M + abs(r*cos(a)/DEEP)**M < 1) lo = r; else hi = r;
  }
  return lo;
}
function crown(x: number, z: number) {
  let lo = 0, hi = TOP;
  for (let i = 0; i < 24; i++) {
    const y = (lo+hi)/2;
    if (shellQ(x, y)**M + abs(z/DEEP)**M < 1) lo = y; else hi = y;
  }
  return lo;
}

const WELL = { x: .012, z: .012, w: .142, d: .128, deep: .052 };
const windowEdge = (x: number, y: number) => {
  const r = .052, dx = abs(x) - .247 + r, dy = abs(y + .014) - .15 + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};

function hullShell() {
  const sides = 136, rows = 36, p: number[] = [], index: number[] = [], rim: number[][] = [];
  const g = new BufferGeometry();
  for (let i = 0; i < sides; i++) {
    const a = 2*pi*i/sides, c = cos(a), s = sin(a), n = s > 0 ? 3.05 : 2.1;
    const k = (abs(c)**n + abs(s)**n)**(-1/n);
    const cx = W*c*k, cy = (s > 0 ? TOP : BOTTOM)*s*k;
    let lo = 0, hi = 1;
    for (let j = 0; j < 22; j++) {
      const q = (lo+hi)/2;
      if (windowEdge(q*cx, q*cy) < 0) lo = q; else hi = q;
    }
    rim.push([lo*cx, lo*cy, shellZ(lo*cx, lo*cy)]);
    const start = Math.asin(Math.min(1, lo**(M/2)));
    for (let j = 0; j <= rows; j++) {
      const f = lerp(start, pi, j/rows), q = Math.max(0, sin(f))**(2/M);
      const z = Math.sign(cos(f))*DEEP*abs(cos(f))**(2/M), x = q*cx;
      let y = q*cy;
      if (y > 0) y -= WELL.deep*(1 - smooth(Math.hypot((x-WELL.x)/WELL.w, (z-WELL.z)/WELL.d), .84, 1));
      p.push(x, y, z);
      if (j < rows) {
        const v = i*(rows+1)+j, u = ((i+1) % sides)*(rows+1)+j;
        index.push(v, v+1, u+1, v, u+1, u);
      }
    }
  }
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return { g, rim };
}

function buildHull() {
  const m = new Mould();
  const { g, rim } = hullShell();
  m.add(g, HULL, undefined, (x, y, z) => .24 + (z > 0 ? .3*Math.exp(-28*Math.max(0, windowEdge(x, y))) : 0)
    + .2*smooth(abs(x), .2, .38) + .12*smooth(y, .1, .22));
  m.add(tube(rim.filter((_, i) => i % 2 === 0), .0095, true, 150, 10), HULL, undefined, () => .52);
  // The thickness of the casting, then a dark machinery space behind the drum.
  const liner = new BufferGeometry(), lp: number[] = [], li: number[] = [];
  rim.forEach(([x, y, z], i) => {
    lp.push(x, y, z, x, y, -.03, 0, -.014, -.03);
    const a = i*3, b = ((i+1) % rim.length)*3;
    li.push(a, a+1, b+1, a, b+1, b, a+1, a+2, b+1);
  });
  liner.setAttribute('position', new Float32BufferAttribute(lp, 3));
  liner.setIndex(li);
  const crisp = liner.toNonIndexed();
  crisp.computeVertexNormals();
  m.add(crisp, IRON);

  // Rubbing strake: a flattened bumper that breaks off cleanly at each side of the window.
  const belt: number[][] = [];
  const from = Math.atan2(.272, shellZ(.272, SEAM));
  for (let i = 0; i <= 40; i++) {
    const a = lerp(from, 2*pi-from, i/40), r = girth(SEAM, a) + .004;
    belt.push([r*sin(a), SEAM, r*cos(a)]);
  }
  for (const [dy, r] of [[.011, .0125], [-.011, .0125], [0, .0155]]) {
    m.add(tube(belt.map(([x, y, z]) => [x, y+dy, z]), r, false, 120, 8), RUBBER);
  }
  for (const end of [belt[0], belt[40]]) m.add(new SphereGeometry(.0205, 14, 10), RUBBER, place(end[0], end[1], end[2], 0, 0, 0, .8, 1.1, .8));

  // Lantern well with a rolled brass lip and a turntable.
  const lip: number[][] = [];
  for (let i = 0; i < 36; i++) {
    const a = 2*pi*i/36, x = WELL.x + WELL.w*sin(a), z = WELL.z + WELL.d*cos(a);
    lip.push([x, crown(x, z)+.001, z]);
  }
  m.add(tube(lip, .0085, true, 110, 8), YELLOW, undefined, () => .5);
  m.add(turn([[.0, .165], [.097, .165], [.097, .191], [.088, .196], [.088, .205], [0, .205]], 48), BRONZE, place(WELL.x, 0, WELL.z));

  for (const s of [-1, 1]) {
    // Lifting eyes stand fore and aft on the strong points.
    const y = crown(.268, 0);
    m.add(turn([[0, -.012], [.031, -.012], [.03, .006], [.017, .012], [.013, .022], [0, .022]], 24), BRASS, place(s*.268, y, 0));
    m.add(new TorusGeometry(.0275, .0088, 10, 28), BRASS, place(s*.268, y+.046, 0, 0, s*.35));
    // Shoulder: a deep yellow cuff around a dark ball housing.
    const axis = place(s*.352, .006, .012, 0, 0, -s*2.14);
    m.add(turn([[.066, .0], [.094, .0], [.102, .02], [.1, .058], [.09, .079], [.077, .083], [.07, .076], [.066, .03]], 40), YELLOW, axis.clone(), () => .46);
    m.add(new SphereGeometry(.064, 24, 16), IRON, place(s*.401, -.012, .012));
    // Hip castings disappear into the belly.
    m.add(turn([[0, -.05], [.066, -.05], [.078, -.035], [.082, .05], [0, .05]], 32), IRON, place(s*.142, -.226, 0));
    // Axle bearings inside the window.
    m.add(turn([[0, 0], [.056, 0], [.056, .012], [.038, .018], [.038, .03], [0, .03]], 28), BRASS, place(s*.246, 0, .15, 0, 0, s*pi/2));
  }

  // Guide rollers: two turned brass bars in forged side plates, bolted below the window.
  for (const [y, z] of [[-.147, .272], [-.187, .262]]) {
    m.add(turn([[0, -.137], [.0105, -.137], [.0105, -.122], [.0145, -.118], [.0125, 0], [.0145, .118], [.0105, .122], [.0105, .137], [0, .137]], 20),
      BRASS, place(0, y, z, 0, 0, pi/2));
  }
  for (const s of [-1, 1]) {
    m.add(block(.011, .082, .04, .005), BRONZE, place(s*.122, -.167, .262, .24));
    m.add(block(.034, .016, .05, .005), BRONZE, place(s*.122, -.206, .235, .3));
    for (const y of [-.147, -.187]) m.add(turn([[0, 0], [.013, 0], [.013, .007], [0, .009]], 6), BRASS, place(s*.137, y, y > -.16 ? .272 : .262, 0, 0, -s*pi/2));
  }

  // Quiet service side: pressed hatch, grab bar and two louvre slots.
  m.add(turn([[0, 0], [.106, 0], [.106, .01], [.094, .016], [.086, .012], [0, .02]], 48), IVORY, place(0, -.055, -DEEP+.009, -pi/2), () => .42);
  for (let i = 0; i < 8; i++) m.add(bolt(.0062), BRASS, place(.097*sin(i*pi/4+.39), -.055+.097*cos(i*pi/4+.39), -DEEP-.004, -pi/2));
  m.add(tube([[-.05, -.055, -.267], [-.046, -.055, -.294], [0, -.055, -.301], [.046, -.055, -.294], [.05, -.055, -.267]], .0075), BRASS);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const x = s*(.176+.012*i), y = -.02-.026*i;
    m.add(block(.075-.009*i, .009, .014, .004), IRON, place(x, y, -shellZ(x, y), 0, s*.42));
  }
  const pin = (x: number, y: number, side = 1) => {
    const z = side*shellZ(x, y), e = .004;
    const normal = new Vector3((shellQ(x+e, y)**M-shellQ(x-e, y)**M)/(2*e), (shellQ(x, y+e)**M-shellQ(x, y-e)**M)/(2*e), side*M*(abs(z)/DEEP)**(M-1)/DEEP).normalize();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), normal);
    m.add(bolt(.0068), BRONZE, new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(1, .7, 1)));
  };
  for (const s of [-1, 1]) for (const [x, y] of [[.282, -.015], [.282, -.105], [.215, -.2], [.1, -.236], [.1, .17], [.245, .16]]) pin(s*x, y);
  for (const s of [-1, 1]) for (const [x, y] of [[.3, .13], [.1, .15], [.3, -.11], [.14, -.21]]) pin(s*x, y, -1);
  return m.geometry();
}

const DRUM = { r: .098, half: .176, cord: .0056, turns: 33, y: 0, z: .15 };
function buildDrum() {
  const m = new Mould();
  for (const s of [-1, 1]) {
    const side = place(s*(DRUM.half+.002), 0, 0, 0, 0, -s*pi/2);
    m.add(turn([[0, 0], [.123, 0], [.13, .006], [.13, .021], [.123, .027], [.104, .027], [.098, .02], [.05, .02], [.046, .032], [0, .032]], 64), IVORY, side.clone(), () => .42);
    // Rim marks and bolts make a small rotation easy to see.
    for (let i = 0; i < 12; i++) {
      const a = i*pi/6;
      m.add(new BoxGeometry(.013, .0012, i % 3 ? .0028 : .0055), TICK, place(s*(DRUM.half+.0155), .1303*cos(a), .1303*sin(a), a));
      if (i % 2) m.add(bolt(.0068), BRASS, place(s*(DRUM.half+.022), .073*cos(a), .073*sin(a), 0, 0, -s*pi/2));
    }
  }
  m.add(turn([[DRUM.r-.004, -DRUM.half], [DRUM.r-.004, DRUM.half]], 32), BRONZE, place(0, 0, 0, 0, 0, pi/2));
  m.add(turn([[0, -.25], [.017, -.25], [.017, .25], [0, .25]], 20), STEEL, place(0, 0, 0, 0, 0, pi/2));
  return m.geometry();
}

/** One continuous helix. The fibre really is wound, so it advances sideways as the drum turns. */
function buildCoil() {
  const around = 30, sides = 5, steps = DRUM.turns*around, R = DRUM.r+DRUM.cord;
  const p: number[] = [], n: number[] = [], run: number[] = [], index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = 2*pi*i/around, x = lerp(-DRUM.half+.005, DRUM.half-.005, i/steps);
    for (let j = 0; j < sides; j++) {
      const b = 2*pi*j/sides, nr = cos(b), nx = sin(b);
      p.push(x+DRUM.cord*nx, (R+DRUM.cord*nr)*cos(a), (R+DRUM.cord*nr)*sin(a));
      n.push(nx, nr*cos(a), nr*sin(a));
      run.push(-R*2*pi*abs(i/around - DRUM.turns/2));
      if (i < steps) {
        const v = i*sides+j, u = i*sides+(j+1) % sides;
        index.push(v, u+sides, u, v, v+sides, u+sides);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(n, 3));
  g.setAttribute('run', new Float32BufferAttribute(run, 1));
  g.setIndex(index);
  return g;
}

function buildLantern() {
  const m = new Mould();
  m.add(turn([[0, 0], [.08, 0], [.083, .005], [.083, .016], [.074, .022], [.074, .032], [.079, .036], [.079, .044], [.06, .048], [0, .048]], 48), BRONZE);
  m.add(turn([[0, .149], [.071, .149], [.081, .153], [.082, .165], [.077, .171], [.069, .184], [.052, .191], [.05, .204], [.045, .209], [.018, .213], [.013, .219], [.013, .229], [.007, .234], [0, .234]], 48), BRONZE);
  for (let i = 0; i < 10; i++) m.add(bolt(.0042), BRASS, place(.0815*sin(i*.628), .159, .0815*cos(i*.628), pi/2, i*.628, 0));
  // Forged yoke: springs from the turntable, bows out around the glass, meets the cap.
  for (const s of [-1, 1]) {
    for (const z of [-.007, 0, .007]) m.add(tube([[s*.078, .012, z], [s*.096, .035, z], [s*.1, .09, z], [s*.096, .145, z], [s*.076, .176, z]], .0056, false, 18, 6), BRASS);
    m.add(turn([[0, 0], [.018, 0], [.018, .008], [.011, .012], [.011, s < 0 ? .034 : .017], [0, s < 0 ? .036 : .019]], 20), BRASS, place(s*.1, .092, 0, 0, 0, -s*pi/2));
  }
  // Locking wing nut on the working side.
  for (const s of [-1, 1]) m.add(new SphereGeometry(.0155, 14, 10), BRASS, place(-.13, .092+s*.017, 0, s*.0, 0, s*.35, .36, 1.05, .8));
  // Hinge knuckle for the reflector.
  m.add(turn([[0, -.026], [.0115, -.026], [.0115, .026], [0, .026]], 18), BRASS, place(0, .014, -.094, 0, 0, pi/2));
  m.add(block(.03, .018, .03, .004), BRONZE, place(0, .013, -.079));
  return m.geometry();
}

function buildLens() {
  const rows: [number, number][] = [], ribs = 8;
  for (let i = 0; i <= ribs*8; i++) {
    const v = i/(ribs*8), k = v*ribs % 1;
    rows.push([.0585 + .0066*sin(pi*k)**.65 + .003*sin(pi*v), lerp(.047, .151, v)]);
  }
  return turn(rows, 56, 0);
}

/** A beaten scallop. Open, it is a dish behind the light. Shut, its pleats gather over the glass. */
function scallop(open: number) {
  const pleats = 11, across = pleats*8, up = 20;
  const point = (u: number, t: number, lift = 0) => {
    const a = u*lerp(.36, 1.36, open), ridge = 2*abs(cos((u*pleats+1)*pi/2))**.8 - 1, len = lerp(.262, .292, open);
    const rho = t*len*cos(a)**.62*(1 + .024*t*t*ridge);
    const x = rho*sin(a), y = rho*cos(a);
    const r2 = (x*x + (y-.146)**2)/.0213;
    const dish = -.152 + .066*r2;
    const furled = -.098 - .055*sin(pi*Math.min(1, t*1.1)) + .115*t**3;
    const root = smooth(t, 0, .2);
    return new Vector3(x, .016+y, lerp(-.094, lerp(furled, dish, open), root) + lerp(.013, .0055, open)*t*ridge + lift);
  };
  const p: number[] = [], index: number[] = [];
  for (let j = 0; j <= up; j++) for (let i = 0; i <= across; i++) {
    const q = point(2*i/across-1, .03+.97*j/up);
    p.push(q.x, q.y, q.z);
    if (i < across && j < up) {
      const v = j*(across+1)+i, w = v+across+1;
      index.push(v, v+1, w+1, v, w+1, w);
    }
  }
  const sheet = new BufferGeometry();
  sheet.setAttribute('position', new Float32BufferAttribute(p, 3));
  sheet.setIndex(index);
  sheet.computeVertexNormals();
  const edge: number[][] = [];
  for (let i = 0; i <= across/2; i++) edge.push(point(4*i/across-1, 1).toArray());
  return new Mould().add(sheet, [0xc08a3c, .96, .24, 0]).add(tube(edge, .0033, false, across, 6), BRASS).geometry();
}

// ---- limbs. Each part hangs from its joint along -Y.

const THIGH = .322, SHIN = .33, UPPER = .215, FORE = .222;

function buildThigh() {
  const m = new Mould();
  m.add(turn([[0, -.115], [.063, -.115], [.063, -.012], [.057, 0], [0, .006]], 36), IRON);
  m.add(turn([[.061, -.176], [.0705, -.176], [.0735, -.17], [.0735, -.156], [.0705, -.151], [.0705, -.075], [.0665, -.066], [.061, -.066]], 40), IVORY, undefined, (_, y) => y < -.15 || y > -.08 ? .52 : .27);
  m.add(turn([[0, -.31], [.055, -.31], [.055, -.17], [.05, -.165]], 36), STEEL);
  m.add(turn([[.055, -.268], [.0595, -.268], [.0595, -.256], [.055, -.256]], 36), BRONZE);
  graduations(m, .0709, -.143, -.086);
  for (const s of [-1, 1]) {
    m.add(turn([[0, 0], [.045, 0], [.045, .011], [.035, .016], [.016, .016], [.013, .021], [0, .021]], 28), BRONZE, place(s*.054, -.028, 0, 0, 0, -s*pi/2));
  }
  return m.geometry();
}

function buildKnee() {
  const m = new Mould();
  m.add(bellows(.0655, -.052, .056, 6), RUBBER);
  for (const s of [-1, 1]) {
    m.add(turn([[0, 0], [.045, 0], [.047, .003], [.047, .012], [.036, .016], [.02, .016], [.017, .026], [0, .027]], 32), BRONZE, place(s*.058, 0, 0, 0, 0, -s*pi/2));
    m.add(block(.009, .108, .026, .004), BRASS, place(s*.064, 0, -.012));
  }
  return m.geometry();
}

function buildShin() {
  const m = new Mould();
  m.add(turn([[0, -.17], [.05, -.17], [.05, -.02], [0, -.02]], 32), STEEL);
  m.add(turn([[.056, -.226], [.073, -.226], [.077, -.22], [.077, -.206], [.071, -.2], [.0675, -.115], [.063, -.107], [.05, -.107]], 40), IVORY, undefined, (_, y) => y < -.196 || y > -.12 ? .54 : .27);
  graduations(m, .0702, -.19, -.126);
  m.add(bellows(.0565, -.328, -.222, 5, .007), RUBBER);
  // A pair of drag links and their pins, set behind the shin.
  for (const s of [-1, 1]) {
    m.add(tube([[s*.063, -.02, -.026], [s*.078, -.1, -.045], [s*.078, -.205, -.028]], .0075, false, 12), STEEL);
    m.add(turn([[0, 0], [.016, 0], [.016, .009], [.007, .014], [0, .014]], 16), BRASS, place(s*.074, -.207, -.024, 0, 0, -s*pi/2));
  }
  return m.geometry();
}

const ANKLE = new Vector3(0, .158, -.034);
function buildBoot() {
  const m = new Mould();
  const square = (n: number) => (p: Vector3, a: number) => {
    const k = (abs(sin(a))**n + abs(cos(a))**n)**(-1/n);
    return [p.x*k, k] as const;
  };
  const last = square(2.75);
  const plan = (p: Vector3, a: number, cz: number) => {
    const [x, k] = last(p, a);
    p.z = cz + (p.z-cz)*k;
    p.x = x*(1 - .13*smooth(-p.z, .02, .12));
  };
  // Oil-black lugged sole.
  m.add(cut([[0, 0, 0, .046], [0, .083, .155, .046], [.004, .087, .159, .046], [.019, .088, .16, .046], [.024, .092, .164, .046], [.039, .092, .164, .046], [.044, .087, .159, .046], [.044, 0, 0, .046]], (p, a) => {
    const low = p.y < .021;
    plan(p, a, .046);
    if (low && Math.hypot(p.x, p.z-.046) > .03 && sin(a*23) > .25) { p.x *= .915; p.z = .046+(p.z-.046)*.945; if (p.y < .002) p.y += .006; }
  }, 138, 1), RUBBER);
  // Forged upper: tall heel, a clean dip across the instep, then a full round toe.
  const upper = cut([
    [.04, .083, .154, .045], [.056, .086, .156, .045], [.078, .085, .152, .042], [.099, .08, .141, .034],
    [.117, .073, .121, .018], [.132, .067, .097, -.002], [.146, .064, .079, -.018], [.164, .064, .072, -.026],
    [.177, .066, .071, -.028], [.181, .061, .066, -.028], [.168, .053, .058, -.028],
  ], (p, a) => {
    plan(p, a, p.y > .14 ? -.026 : .03);
    p.y += .013*Math.exp(-(((p.z-.135)/.05)**2))*smooth(p.y, .06, .11);
  }, 72, 3);
  m.add(upper, YELLOW, undefined, (x, y, z) => .3 + .24*smooth(z, .13, .2) + .22*smooth(y, .155, .175) + .18*smooth(abs(x), .07, .086));
  // Seams of the toe cap and a brass instep plate that wraps over the boot.
  const ray = (z: number, width: number, top: number, grow: number, rake = 0) => Array.from({ length: 15 }, (_, i) => {
    const a = lerp(-1.5, 1.5, i/14), n = 2.5, k = (abs(sin(a))**n + abs(cos(a))**n)**(-1/n);
    return [(width+grow)*sin(a)*k, .05+(top-.05+grow)*cos(a)*k, z - rake*cos(a)];
  });
  m.add(tube(ray(.112, .0815, .1155, .0005, .022), .0022, false, 40, 6), TICK);
  const strap = new BufferGeometry(), sp: number[] = [], si: number[] = [];
  const bands = [ray(.036, .087, .163, -.006), ray(.036, .087, .163, .005), ray(.086, .089, .15, .005), ray(.086, .089, .15, -.006)];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 14; i++) {
    const base = sp.length/3;
    sp.push(...bands[j][i], ...bands[j][i+1], ...bands[j+1][i], ...bands[j+1][i+1]);
    si.push(base, base+2, base+1, base+1, base+2, base+3);
  }
  strap.setAttribute('position', new Float32BufferAttribute(sp, 3));
  strap.setIndex(si);
  strap.computeVertexNormals();
  m.add(strap, BRONZE);
  for (const s of [-1, 1]) {
    m.add(turn([[0, 0], [.017, 0], [.017, .008], [.008, .013], [0, .013]], 18), BRASS, place(s*.084, .078, .042, 0, 0, -s*pi/2));
    m.add(bolt(.006), BRASS, place(s*.04, .158, .06, .3));
  }
  m.add(tube([[-.026, .15, -.099], [-.024, .168, -.121], [.024, .168, -.121], [.026, .15, -.099]], .006), BRASS);
  return m.geometry();
}

function buildUpperArm() {
  const m = new Mould();
  m.add(turn([[0, -.17], [.036, -.17], [.036, -.01], [0, 0]], 28), IRON);
  m.add(turn([[.037, -.162], [.047, -.162], [.05, -.156], [.05, -.146], [.047, -.14], [.046, -.066], [.041, -.058], [.036, -.058]], 32), IVORY, undefined, () => .42);
  for (const s of [-1, 1]) {
    m.add(block(.013, .086, .034, .005), BRONZE, place(s*.034, -.196, 0));
    m.add(turn([[0, 0], [.032, 0], [.032, .009], [.022, .013], [.012, .013], [.01, .02], [0, .02]], 26), BRASS, place(s*.038, -UPPER, 0, 0, 0, -s*pi/2));
  }
  return m.geometry();
}

function buildForearm() {
  const m = new Mould();
  m.add(turn([[0, -.08], [.03, -.08], [.03, 0], [.022, .02], [0, .022]], 24), IRON);
  m.add(turn([[0, -.196], [.05, -.196], [.062, -.192], [.069, -.185], [.069, -.171], [.0635, -.166], [.0665, -.12], [.062, -.06], [.053, -.044], [.036, -.04], [0, -.04]], 40), IVORY, undefined, (_, y) => y < -.165 || y > -.056 ? .55 : .29);
  m.add(turn([[0, -.246], [.025, -.246], [.025, -.19]], 24), STEEL);
  m.add(turn([[.048, -.204], [.054, -.204], [.054, -.196], [.048, -.196]], 32), BRASS);
  m.add(bolt(.006), BRONZE, place(0, -.105, .0655, pi/2)).add(bolt(.006), BRONZE, place(0, -.105, -.0655, -pi/2));
  return m.geometry();
}

/** Fingers point down -Y, the palm faces +Z and the thumb sits on `s` X. */
function buildPalm(s: number) {
  const m = new Mould();
  m.add(turn([[0, -.03], [.03, -.03], [.03, -.012], [0, -.012]], 20), STEEL);
  m.add(new SphereGeometry(.036, 24, 14), BRONZE);
  m.add(block(.082, .074, .03, .011), IVORY, place(0, -.054, -.009), () => .46);
  m.add(block(.07, .06, .02, .008), RUBBER, place(0, -.056, .009));
  m.add(turn([[0, -.043], [.0125, -.043], [.0125, .043], [0, .043]], 16), BRASS, place(0, -.092, 0, 0, 0, pi/2));
  m.add(new SphereGeometry(.0185, 16, 12), BRONZE, place(s*.041, -.034, .009));
  return m.geometry();
}
function buildPhalanx(tip: boolean) {
  const m = new Mould();
  if (tip) {
    m.add(turn([[0, -.054], [.007, -.052], [.0125, -.046], [.0152, -.036], [.0157, -.016], [.0145, -.004], [.009, .002], [0, .003]], 18, 0), RUBBER);
    for (let i = 0; i < 3; i++) m.add(turn([[.0145, -.0025], [.0166, 0], [.0145, .0025]], 18, 0), RUBBER, place(0, -.019-.0085*i, 0));
  } else {
    m.add(turn([[0, -.041], [.0125, -.041], [.0145, -.035], [.0145, -.012], [.011, -.006], [0, -.006]], 16), IVORY, undefined, () => .5);
    m.add(turn([[0, -.0155], [.0105, -.0155], [.0105, .0155], [0, .0155]], 14), BRONZE, place(0, -.047, 0, 0, 0, pi/2));
  }
  return m.geometry();
}

function buildPlug() {
  const m = new Mould();
  m.add(turn([[0, -.062], [.0135, -.062], [.0155, -.056], [.0155, -.034], [.0255, -.034], [.0275, -.03], [.0275, -.016], [.0225, -.012], [.0225, .024], [.018, .03], [.0165, .058], [.0135, .062], [0, .062]], 32), BRASS);
  for (let i = 0; i < 22; i++) m.add(new BoxGeometry(.0022, .013, .003), BRONZE, place(.0275*sin(i*.2856), -.023, .0275*cos(i*.2856), 0, i*.2856));
  // Bayonet ears show the quarter turn.
  for (const s of [-1, 1]) m.add(block(.022, .011, .011, .004), BRASS, place(s*.031, .012, 0));
  return m.geometry();
}
function buildSocket() {
  const m = new Mould();
  m.add(turn([[0, .0005], [.076, .0005], [.076, .006], [.071, .013], [.047, .017], [.039, .013], [.037, .004]], 56), IVORY, undefined, () => .36);
  m.add(turn([[.0, .004], [.034, .004], [.034, .021], [.029, .026], [.019, .026], [.017, .006], [0, .006]], 40), BRONZE);
  for (let i = 0; i < 4; i++) {
    const a = i*pi/2+.5;
    m.add(turn([[0, 0], [.0085, 0], [.0085, .004], [0, .006]], 6), BRASS, place(.058*sin(a), .0145, .058*cos(a)));
  }
  return m.geometry();
}

// ---------------------------------------------------------------- posing

const ax = new Vector3(), ay = new Vector3(), az = new Vector3(), basis = new Matrix4();
/** Stand a part on its joint: +Y along `up`, X as near `side` as it can be. */
function orient(o: Object3D, at: Vector3, up: Vector3, side: Vector3) {
  ay.copy(up).normalize();
  ax.copy(side).addScaledVector(ay, -side.dot(ay)).normalize();
  az.crossVectors(ax, ay);
  o.position.copy(at);
  o.quaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));
}
const reach = new Vector3(), pole = new Vector3();
function bend(from: Vector3, to: Vector3, a: number, b: number, towards: Vector3, out: Vector3) {
  reach.subVectors(to, from);
  const far = reach.length() || 1e-4, d = MathUtils.clamp(far, abs(a-b)+.001, a+b-.0005);
  reach.divideScalar(far);
  const along = (a*a - b*b + d*d)/(2*d), away = Math.sqrt(Math.max(0, a*a - along*along));
  pole.copy(towards).addScaledVector(reach, -towards.dot(reach)).normalize();
  return out.copy(from).addScaledVector(reach, along).addScaledVector(pole, away);
}

/** The live tow line: three joined Hermite spans with a carried frame, written in place. */
class TowLine {
  static readonly steps = 72;
  static readonly sides = 9;
  readonly geometry = new BufferGeometry();
  readonly knots = Array.from({ length: 4 }, () => new Vector3());
  readonly slopes = Array.from({ length: 4 }, () => new Vector3());
  length = 0;
  private readonly p = new Float32BufferAttribute(new Float32Array((TowLine.steps+1)*TowLine.sides*3), 3);
  private readonly n = new Float32BufferAttribute(new Float32Array((TowLine.steps+1)*TowLine.sides*3), 3);
  private readonly run = new Float32BufferAttribute(new Float32Array((TowLine.steps+1)*TowLine.sides), 1);
  private readonly at = new Vector3();
  private readonly last = new Vector3();
  private readonly t = new Vector3();
  private readonly u = new Vector3();
  private readonly v = new Vector3();

  constructor() {
    const index: number[] = [], { steps, sides } = TowLine;
    for (let i = 0; i < steps; i++) for (let j = 0; j < sides; j++) {
      const a = i*sides+j, b = i*sides+(j+1) % sides;
      index.push(a, b, b+sides, a, b+sides, a+sides);
    }
    for (const a of [this.p, this.n, this.run]) a.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', this.p);
    this.geometry.setAttribute('normal', this.n);
    this.geometry.setAttribute('run', this.run);
    this.geometry.setIndex(index);
  }

  lay(hum: number, time: number) {
    const { steps, sides } = TowLine, { at, last, t, u, v, knots, slopes } = this;
    let length = 0;
    u.set(.31, .12, .94);
    for (let i = 0; i <= steps; i++) {
      const s = 3*i/steps, k = Math.min(2, Math.floor(s)), x = s-k, x2 = x*x, x3 = x2*x;
      const a = knots[k], b = knots[k+1], c = slopes[k], d = slopes[k+1];
      const h0 = 2*x3-3*x2+1, h1 = x3-2*x2+x, h2 = 3*x2-2*x3, h3 = x3-x2;
      at.set(0, 0, 0).addScaledVector(a, h0).addScaledVector(c, h1).addScaledVector(b, h2).addScaledVector(d, h3);
      t.set(0, 0, 0).addScaledVector(a, 6*x2-6*x).addScaledVector(c, 3*x2-4*x+1).addScaledVector(b, 6*x-6*x2).addScaledVector(d, 3*x2-2*x).normalize();
      // A plucked line shows a small standing wave between its two grips.
      if (k > 0) at.z += hum*sin(pi*x)*sin(time*31 + k);
      if (i) length += at.distanceTo(last);
      last.copy(at);
      u.addScaledVector(t, -u.dot(t)).normalize();
      v.crossVectors(t, u);
      for (let j = 0; j < sides; j++) {
        const q = 2*pi*j/sides, cu = cos(q), sv = sin(q), w = i*sides+j;
        const nx = u.x*cu+v.x*sv, ny = u.y*cu+v.y*sv, nz = u.z*cu+v.z*sv;
        this.n.setXYZ(w, nx, ny, nz);
        this.p.setXYZ(w, at.x+.0066*nx, at.y+.0066*ny, at.z+.0066*nz);
        this.run.setX(w, length);
      }
    }
    this.length = length;
    this.p.needsUpdate = this.n.needsUpdate = this.run.needsUpdate = true;
  }
}

/** A palm target: where the pinch goes, where the fingers point and where the thumb side faces. */
interface Grip { at: Vector3; fingers: Vector3; thumb: Vector3; curl: number; pinch: number }
const grip = (at: number[], fingers: number[], thumb: number[], curl: number, pinch: number): Grip =>
  ({ at: new Vector3(...at), fingers: new Vector3(...fingers).normalize(), thumb: new Vector3(...thumb).normalize(), curl, pinch });
const FIT = .93;
const PINCH = new Vector3(0, -.146, .05);

export function create(): Candidate {
  const u = shared();
  const root = new Group(), rig = new Group(), figure = new Group(), hull = new Group(), head = new Group(), drum = new Group();
  root.add(rig);
  rig.add(figure);
  // Fits the widest swing of the elbows inside the hall's 0.6 m cylinder.
  rig.scale.setScalar(FIT);
  figure.add(hull);
  hull.add(head, drum);
  const skin = enamel(u, FrontSide), sheet = enamel(u, DoubleSide);
  const solid: Mesh[] = [];
  const cast = (parent: Object3D, g: BufferGeometry, m: MeshStandardMaterial | ShaderMaterial = skin, shadow = true) => {
    const mesh = new Mesh(g, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = m instanceof MeshStandardMaterial;
    if (shadow) solid.push(mesh);
    parent.add(mesh);
    return mesh;
  };

  cast(hull, buildHull(), sheet);
  drum.position.set(0, DRUM.y, DRUM.z);
  cast(drum, buildDrum());
  cast(drum, buildCoil(), fibre(u, true), false);
  head.name = 'portrait-focus';
  head.userData.eyeHeight = 0.075;
  head.position.set(WELL.x, .203, WELL.z);
  head.scale.setScalar(1.27);
  head.rotation.order = 'YXZ';
  cast(head, buildLantern());
  cast(head, buildLens(), lens(u), false);
  const wide = scallop(1), shut = scallop(0);
  wide.morphAttributes.position = [shut.getAttribute('position')];
  wide.morphAttributes.normal = [shut.getAttribute('normal')];
  const reflector = cast(head, wide, sheet);

  const thighG = buildThigh(), kneeG = buildKnee(), shinG = buildShin(), bootG = buildBoot();
  const upperG = buildUpperArm(), foreG = buildForearm();
  const legs = [1, -1].map((s) => ({
    s, thigh: cast(figure, thighG), knee: cast(figure, kneeG, skin, false), shin: cast(figure, shinG), boot: cast(figure, bootG),
    home: new Vector3(s*.178, 0, s > 0 ? .07 : -.05), toe: s > 0 ? .14 : -.27,
    hip: new Vector3(), joint: new Vector3(), ankle: new Vector3(),
  }));
  for (const { thigh, knee, shin, boot } of legs) {
    for (const part of [thigh, knee, shin]) part.scale.set(1.13, 1, 1.13);
    boot.scale.set(1.13, 1.04, 1.06);
  }
  const knuckles = [new InstancedMesh(buildPhalanx(false), skin, 8), new InstancedMesh(buildPhalanx(true), skin, 8)];
  for (const k of knuckles) { k.frustumCulled = false; k.castShadow = k.receiveShadow = true; solid.push(k); figure.add(k); }
  const arms = [1, -1].map((s) => {
    const hand = new Group();
    figure.add(hand);
    cast(hand, buildPalm(s));
    const digits = [0, 1, 2, 3].map((i) => {
      const first = new Object3D(), second = new Object3D();
      first.add(second);
      second.position.y = -.047;
      hand.add(first);
      // Three broad fingers and one opposed thumb.
      if (i < 3) first.position.set((i-1)*-s*.0285, -.092, 0);
      else first.position.set(s*.043, -.036, .012);
      return { first, second };
    });
    return {
      s, hand, digits, upper: cast(figure, upperG), fore: cast(figure, foreG),
      shoulder: new Vector3(), elbow: new Vector3(), wrist: new Vector3(), pose: grip([0, 0, 0], [0, -1, 0], [0, 0, s], 0, 0),
    };
  });

  for (const { upper, fore } of arms) { upper.scale.set(1.12, 1, 1.12); fore.scale.set(1.1, 1, 1.1); }

  const line = new TowLine();
  const cord = cast(figure, line.geometry, fibre(u, false), false), haze = cast(figure, line.geometry, sheath(u), false);
  cord.frustumCulled = haze.frustumCulled = false;
  const plug = new Group(), socket = new Group();
  figure.add(plug);
  rig.add(socket);
  cast(plug, buildPlug());
  const collar = new Mesh(new TorusGeometry(.0232, .0052, 8, 36), new MeshBasicMaterial({ toneMapped: false }));
  collar.rotation.x = pi/2;
  collar.position.y = .003;
  plug.add(collar);
  const SOCKET = new Vector3(.402, 0, .27);
  socket.position.copy(SOCKET);
  cast(socket, buildSocket());
  const well = new Mesh(new TorusGeometry(.0435, .0024, 8, 56), collar.material);
  well.rotation.x = pi/2;
  well.position.y = .0165;
  socket.add(well);

  const lampHalo = glow(TONE.light, .62, .3), chestHalo = glow(TONE.light, .7, .14), plugHalo = glow(TONE.light, .22, .5), handHalo = glow(TONE.light, .17, .4);
  lampHalo.position.set(0, .1, .06);
  chestHalo.position.set(0, -.01, .29);
  plugHalo.position.y = .01;
  head.add(lampHalo);
  hull.add(chestHalo);
  plug.add(plugHalo);
  figure.add(handHalo);

  // Hall and studio both place the model after update, so resolve the lamps at draw time.
  const sync = () => { u.toRoot.value.copy(root.matrixWorld).invert(); };
  root.traverse((o) => { if (o instanceof Mesh) o.onBeforeRender = sync; });

  // Palm targets in the robot's own frame. The right hand owns the line.
  const R = {
    guide: grip([.372, .6, .3], [-.42, -.5, .76], [-.3, .9, .2], .62, 1),
    study: grip([.34, .87, .37], [-.68, .42, .6], [.5, .84, -.1], .66, 1),
    offer: grip([.375, 1.235, .4], [-.12, .5, .86], [-.34, .8, -.5], .6, 1),
    seat: grip([.402, .14, .27], [-.1, -.42, .9], [-.05, .9, .42], .7, 1),
    rest: grip([.475, .575, .06], [-.02, -1, .16], [0, .1, 1], .36, .2),
    carry: grip([.44, .63, .17], [-.12, -.62, .77], [0, .78, .62], .62, 1),
    salute: grip([.462, 1.16, .27], [.08, .93, .36], [-1, .05, .1], .2, .1),
  };
  const L = {
    rest: grip([-.478, .585, .04], [.02, -1, .16], [0, .1, -1], .34, .15),
    hear: grip([-.45, .7, .22], [.2, -.5, .84], [.3, -.8, -.5], .22, 0),
    touch: grip([-.3, .965, .352], [.74, .3, .5], [-.3, .9, 0], .34, .1),
    talk: grip([-.43, .93, .29], [.02, .4, .92], [.9, -.38, .1], .16, 0),
    brace: grip([-.21, .56, .3], [.3, -.62, .72], [.3, -.6, -.7], .5, .1),
    wait: grip([-.49, .61, -.03], [-.05, -.98, .05], [.1, .1, -1], .2, 0),
  };
  const rightSet = Object.values(R), leftSet = Object.values(L);
  const rightMix = rightSet.map(() => 0), leftMix = leftSet.map(() => 0);
  function mix(out: Grip, set: Grip[], by: number[]) {
    let sum = 0;
    out.at.set(0, 0, 0); out.fingers.set(0, 0, 0); out.thumb.set(0, 0, 0); out.curl = out.pinch = 0;
    for (let i = 0; i < set.length; i++) sum += by[i];
    for (let i = 0; i < set.length; i++) {
      const k = by[i]/(sum || 1);
      out.at.addScaledVector(set[i].at, k);
      out.fingers.addScaledVector(set[i].fingers, k);
      out.thumb.addScaledVector(set[i].thumb, k);
      out.curl += k*set[i].curl;
      out.pinch += k*set[i].pinch;
    }
  }

  const sag = new Spring(0, 95, 9), nod = new Spring(0, 80, 11), dishSpring = new Spring(1, 110, 13);
  const pelvis = new Vector3(), up = new Vector3(), side = new Vector3(), knee = new Vector3(), scratch = new Vector3();
  const seat = new Vector3(), seatUp = new Vector3(), plugUp = new Vector3(), end = new Vector3(), tangent = new Vector3();
  const spin = new Quaternion(), roll = new Quaternion(), Y = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0), toRig = new Matrix4(), knuckle = new Matrix4();
  const gold = new Color(TONE.light), amber = new Color(0xffa01c), mint = new Color(TONE.mint);
  let previous: Mood = 'idle', phase = 9, walk = 0, stepping = 0, trek = 0, heading = 0, yawWas = 0, held = 0, reel = 0, bead = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, dt = live ? f.dt : 0, t = live ? f.time : 0;
    const snap = !live || f.dt <= 0;
    if (previous !== f.mood) { phase = 0; previous = f.mood; }
    phase += dt;
    // In reduced motion each mood holds its telling instant: the plug home, the walk finished.
    const now = live ? phase : f.mood === 'approved' ? .95 : 9;
    const voice = live ? f.voice : .5*w.speaking;
    const think = w.thinking, hear = w.listening, wait = w['needs-you'], yes = w.approved, away = w.unbound, talk = w.speaking;
    const here = limit(f.presence), entry = smooth(here, 0, 1);
    root.visible = here > 0;

    // ---- the line's own clock. Slack gathers, then the pawl takes it up in three clicks.
    const cycle = (t/4.4 + .34) % 1;
    const click = (c: number) => smooth(cycle, c, c+.035);
    const take = (click(.72) + click(.79) + click(.86))/3;
    const slack = live ? smooth(cycle, 0, .66)*(1-take) : .15;
    const quiet = w.idle + .35*talk;
    const speedX = live ? f.travel.x : 0, speedZ = live ? f.travel.z : 0;
    const speed = Math.min(1, Math.hypot(speedX, speedZ)*2.2);
    trek = snap ? speed : damp(trek, speed > .06 ? 1 : 0, 4.5, dt);
    const aim = speed > .06 ? MathUtils.clamp(Math.atan2(speedX, Math.max(.12, speedZ)), -1.15, 1.15) : heading*(1-Math.min(1, dt*2.5));
    heading = snap ? aim : damp(heading, aim, 5, dt);

    // ---- approval: go down with the plug, turn it a quarter, let it run, stand up again.
    const down = yes*smooth(now, 0, .5)*(1-smooth(now, 1.35, 2.15));
    const twist = yes*smooth(now, .58, .98);
    const proud = yes*smooth(now, 1.45, 2.2);
    held = snap ? wait : damp(held, wait, wait > .5 ? 7 : 8.5, dt);
    reel = snap ? away : damp(reel, away*smooth(now, .05, .7), 7, dt);
    const carried = Math.max(trek*(1-reel), 1-smooth(here, .7, 1));
    const seated = (1-held)*(1-reel)*(1-carried);

    // ---- walking, turning, arriving
    const yaw = heading*trek + 2.62*away*smooth(now, .6, 2.1) - .12*(1-entry);
    const turning = dt > 0 ? Math.min(1, abs(yaw-yawWas)/dt*.55) : 0;
    yawWas = yaw;
    stepping = snap ? 0 : damp(stepping, Math.max(speed, turning), 9, dt);
    walk += dt*8.2*Math.min(1, stepping*2);
    figure.rotation.y = yaw;
    figure.position.set(0, 0, -.05*(1-entry) - .015*away*smooth(now, .9, 2.2));
    u.sweep.value = here >= 1 ? 3 : lerp(-.05, 1.85, smooth(here, 0, .62));
    for (const mesh of solid) mesh.castShadow = here > .5;

    const breath = live ? sin(t*1.45) : 0, sway = live ? sin(t*.62+.7) : 0;
    const stride = sin(walk)*stepping;
    // Settle a tick lower on every click of the pawl, then ease back up as slack returns.
    const tick = .021*quiet*(1-slack);
    const thud = live ? f.beat*(.012*hear + .014*wait) : 0;
    pelvis.set(
      .026*(1-trek)*(1-away) + .009*sway + .02*stride - .012*hear - .03*proud - .012*down,
      .764 - tick - .3*down - .024*think - .018*thud + .016*proud + .01*hear - .016*trek + .012*abs(cos(walk))*stepping - .05*sin(pi*entry)*(1-entry) + .0025*breath,
      .008 - .052*down - .014*wait + .012*think);
    const lean = .12*w.idle + .025*hear + .085*think + .055*talk + .075*wait + .56*down - .03*proud + .085*trek*speed + .05*away + .018*(1-slack)*quiet + .15*(1-entry);
    hull.rotation.set(
      lean + .008*breath,
      .1*w.idle + .4*hear*f.look.yaw + .12*think - .04*wait + .3*down + .05*sin(t*1.9)*talk + .07*stride,
      -.085*w.idle*(1-trek) - .012*sway + .02*hear - .07*think - .03*wait - .2*down + .045*stride - .02*talk, 'YXZ');
    up.set(0, .272, 0).applyQuaternion(hull.quaternion);
    hull.position.copy(pelvis).add(up);
    hull.updateMatrix();

    // ---- legs. Both soles stay planted unless he is walking or stepping over the sill.
    for (const leg of legs) {
      const beat = walk + (leg.s > 0 ? 0 : pi);
      const sill = leg.s > 0 ? smooth(here, .16, .4)*(1-smooth(here, .42, .66)) : smooth(here, .5, .7)*(1-smooth(here, .74, .97));
      const lift = Math.max(0, cos(beat))*.062*stepping + .1*sill;
      const { boot } = leg;
      boot.position.copy(leg.home);
      boot.position.z = leg.home.z*(1-.8*stepping) + .098*sin(beat)*Math.max(stepping*speed, .35*stepping) + .05*sill;
      boot.position.y = lift;
      boot.rotation.set(-.34*sill + .3*lift*sin(beat), leg.toe*(1-.6*stepping), 0, 'YXZ');
      leg.ankle.copy(ANKLE).applyQuaternion(boot.quaternion).add(boot.position);
      leg.hip.set(leg.s*.142, -.252, 0).applyMatrix4(hull.matrix);
      knee.set(leg.s*(.2+(leg.s > 0 ? .62 : .22)*down), .1, 1);
      bend(leg.hip, leg.ankle, THIGH, SHIN, knee, leg.joint);
      side.set(1, 0, -leg.s*.2);
      orient(leg.thigh, leg.hip, up.subVectors(leg.hip, leg.joint), side);
      orient(leg.shin, leg.joint, scratch.subVectors(leg.joint, leg.ankle), side);
      up.normalize().add(scratch.normalize());
      orient(leg.knee, leg.joint, up, side);
    }

    // ---- palms
    const armLine = 1-down;
    rightMix[0] = (w.idle + hear + talk*.9 + yes*(1-proud)*armLine)*(1-carried)*(1-reel);
    rightMix[1] = think*(1-carried);
    rightMix[2] = wait*(1-carried);
    rightMix[3] = down*1.6;
    rightMix[4] = away;
    rightMix[5] = carried*(1-away)*1.2;
    rightMix[6] = proud*(1-carried);
    leftMix[0] = w.idle + away + yes*(1-down) + trek;
    leftMix[1] = hear; leftMix[2] = think; leftMix[3] = talk; leftMix[4] = down*1.5; leftMix[5] = wait;
    const [right, left] = arms;
    mix(right.pose, rightSet, rightMix);
    mix(left.pose, leftSet, leftMix);
    const rubbing = live ? sin(t*2.6) : 0;
    right.pose.at.y += .017*(slack-.4)*quiet + .006*rubbing*think + .012*breath*wait;
    right.pose.at.x += .008*sway*quiet;
    right.pose.at.z -= .1*stride*trek;
    left.pose.at.y += .008*breath + .05*voice*talk + .02*proud;
    left.pose.at.z += .11*stride - .01*sway;
    left.pose.at.x += .03*talk*sin(t*1.7)*Number(live);
    // The quarter turn swings the wrist around the plug.
    const quarter = 1.05*(twist-.5)*down;
    right.pose.fingers.applyAxisAngle(Y, -quarter);
    right.pose.thumb.applyAxisAngle(Y, -quarter);

    // Resting place of the plug, seen from the turning figure.
    figure.updateMatrix();
    toRig.copy(figure.matrix).invert();
    seat.set(SOCKET.x, .084, SOCKET.z).applyMatrix4(toRig);
    seatUp.set(0, 1, 0);

    for (const arm of arms) {
      const { hand, pose, s } = arm;
      up.copy(pose.fingers).negate();
      orient(hand, scratch.set(0, 0, 0), up, pose.thumb);
      arm.wrist.copy(PINCH).applyQuaternion(hand.quaternion).negate().add(pose.at);
      arm.shoulder.set(s*.401, -.012, .012).applyMatrix4(hull.matrix);
      // The wrist ram pays out for the lowest reach.
      const far = arm.wrist.distanceTo(arm.shoulder), give = MathUtils.clamp(far-UPPER-FORE+.012, 0, .085);
      if (far > UPPER+FORE+.08) arm.wrist.sub(arm.shoulder).multiplyScalar((UPPER+FORE+.08)/far).add(arm.shoulder);
      hand.position.copy(arm.wrist);
      const raised = s > 0 ? Math.max(wait, proud) : 0;
      knee.set(s*lerp(.62+.2*think, .16, raised), lerp(-.25, -1.1, raised), lerp(-.75+.3*down, -.3, raised));
      bend(arm.shoulder, arm.wrist, UPPER, FORE+give, knee, arm.elbow);
      side.crossVectors(knee, reach.subVectors(arm.wrist, arm.shoulder)).normalize();
      orient(arm.upper, arm.shoulder, up.subVectors(arm.shoulder, arm.elbow), side);
      orient(arm.fore, arm.elbow, up.subVectors(arm.elbow, arm.wrist), side);
      arm.fore.position.addScaledVector(up.normalize(), -give*.5);
      arm.digits.forEach(({ first, second }, i) => {
        if (i < 3) {
          // The index leads the pinch; the others relax behind it.
          const relax = (i-1)*.13*(1-.4*pose.pinch), flutter = i === 0 && s > 0 ? .07*rubbing*think : 0;
          first.rotation.set(-(.08+.66*pose.curl+relax+flutter), 0, -s*(i-1)*.07*(1-pose.curl));
          second.rotation.x = -(.16+1.16*pose.curl+relax*.7-flutter);
        } else {
          up.set(lerp(s*.62, -s*.33, pose.pinch), -.83, lerp(.3, .36, pose.pinch)).normalize();
          first.quaternion.setFromUnitVectors(DOWN, up);
          second.rotation.set(-.12-.1*pose.pinch, 0, -s*.12*pose.pinch + (s > 0 ? .1*rubbing*think : 0));
        }
      });
      hand.updateMatrix();
      arm.digits.forEach(({ first, second }, i) => {
        const at = (s > 0 ? 0 : 4)+i;
        first.updateMatrix(); second.updateMatrix();
        knuckle.multiplyMatrices(hand.matrix, first.matrix);
        knuckles[0].setMatrixAt(at, knuckle);
        knuckles[1].setMatrixAt(at, knuckle.multiply(second.matrix));
      });
    }
    for (const k of knuckles) k.instanceMatrix.needsUpdate = true;

    // ---- plug: in the floor, in the hand, or drawn up to the rollers
    const pinch = scratch.copy(PINCH).applyQuaternion(right.hand.quaternion).add(right.hand.position);
    const inHand = Math.max(held, carried)*(1-reel);
    end.copy(seat).multiplyScalar(seated).addScaledVector(pinch, inHand);
    up.set(0, -.262, .288).applyMatrix4(hull.matrix);
    end.addScaledVector(up, reel);
    const total = seated+inHand+reel || 1;
    end.divideScalar(total);
    // Offered, the lit collar stands clear above his thumb.
    end.addScaledVector(ax.set(1, 0, 0).applyQuaternion(right.hand.quaternion), .058*held*inHand/total);
    plugUp.copy(seatUp).multiplyScalar(seated+reel).addScaledVector(ax.set(1, 0, 0).applyQuaternion(right.hand.quaternion), inHand).normalize();
    plug.position.copy(end);
    spin.setFromUnitVectors(Y, plugUp);
    plug.quaternion.copy(spin).multiply(roll.setFromAxisAngle(Y, .5+twist*pi/2));

    // ---- line: drum, rollers, fingers, plug. Tension straightens every span.
    const loose = sag.to(slack*quiet + .1*hear + .3*think + .55*wait + .35*talk + .5*carried - .3*down, live ? f.dt : 0);
    const windX = .05*sin((t*.12)*Number(live)) - .012;
    const onLine = (1-inHand)*(1-reel)*(1-proud)*(1-down);
    const [k0, k1, k2, k3] = line.knots, [s0, s1, s2, s3] = line.slopes;
    k0.set(windX, -.074, DRUM.z+.081).applyMatrix4(hull.matrix);
    k1.set(windX, -.169, .284).applyMatrix4(hull.matrix);
    k3.copy(end).addScaledVector(plugUp, .057);
    // Without a finger on it, the line hangs on its own between the rollers and the plug.
    tangent.lerpVectors(k1, k3, .52);
    tangent.y -= (.05+.09*loose)*(1-reel);
    tangent.x += .05*(1-reel)*seated;
    k2.lerpVectors(tangent, pinch, onLine);
    s0.set(0, -.12, .05);
    const span = k1.distanceTo(k2), drop = k2.distanceTo(k3);
    s1.set(.1, -1, .16).multiplyScalar(span*(1.05+.8*loose));
    s2.subVectors(k3, k1).normalize();
    tangent.copy(pose(right)).negate();
    s2.lerp(tangent, .55*onLine).normalize().multiplyScalar(Math.min(span, drop)*(1.05+.28*loose));
    s3.copy(plugUp).multiplyScalar(-drop*(.85+.5*loose));
    const hum = live ? .0032*quiet*(1-slack)*Math.exp(-Math.max(0, cycle-.72)*9)*step(cycle, .72) + .002*f.beat*yes : 0;
    line.lay(hum, t);

    // ---- reel. It answers the slack, rocks in thought and spins to bring the line home.
    drum.rotation.x = -1.15*(1-slack)*w.idle - .2*voice*talk + (live ? .55*sin(t*1.75) : .3)*think - 11*reel - 2.4*held + 1.3*carried;

    // ---- lantern: idle attention follows the line down; listening brings it to you.
    const glance = live ? smooth(sin(t*.53-2.9), .72, .95)*w.idle : 0;
    const task = w.idle*(1-glance)*(1-.7*trek);
    const turn = hear + .8*talk + .75*wait + .75*glance + .5*proud;
    const nodding = nod.to(.09*voice*talk + .16*(live ? f.beat : 0)*(yes+hear), live ? f.dt : 0);
    head.rotation.set(
      .3*task + .4*think + .42*down + .02*wait - .07*hear - .1*proud + .2*away + f.look.pitch*turn + nodding - lean*.75*turn + .02*breath,
      .62*task + .46*think + .1*wait + .25*down + (f.look.yaw - hull.rotation.y)*turn + .1*sway*w.idle,
      -.3*task - .17*think + .115*hear - .06*wait + .05*sin(t*1.3)*talk);
    const spread = (.8*w.idle + 1*hear + .62*think + (.22+1.05*voice)*talk + .88*wait + 1*yes)*(1-reel)*smooth(here, .6, 1);
    reflector.morphTargetInfluences![0] = MathUtils.clamp(1-dishSpring.to(spread, live ? f.dt : 0), 0, 1.04);

    // ---- light
    const flicker = live ? .03*sin(t*7.3)*sin(t*3.1) : 0;
    const flame = (.78 + .3*hear + .55*voice*talk + .12*wait + .3*proud - .16*think - .5*away + flicker)*smooth(here, .5, 1);
    u.headGlow.value = flame;
    u.gaze.value = hear + .6*wait;
    u.night.value = f.night;
    const ember = live ? .5+.5*sin(t*2.5) : .7;
    u.lineGlow.value = (.86 + .2*(1-slack)*w.idle + .2*yes - .42*away - .12*hear)*smooth(here, .5, .9);
    u.tint.value.copy(gold).lerp(amber, .85*held).lerp(mint, .34*yes*smooth(now, .9, 1.5));
    u.plugTint.value.copy(gold).lerp(amber, Math.min(1, held*1.1)).lerp(mint, yes*smooth(now, .8, 1));
    collar.material.color.copy(u.plugTint.value).multiplyScalar(wait > .02 ? lerp(1, .75+.65*ember, wait) : 1);
    socket.scale.setScalar(Math.max(.0001, (1-smooth(trek, .05, .6))*smooth(here, .1, .7)));
    // Beads run outward with work, and stop so he can listen.
    bead = (bead + dt*(.34*w.idle + .5*talk + .16*think + .9*yes + .1*wait)) % 1000;
    u.clock.value = bead;
    u.pulse.value = yes > .01 ? (live ? (now < .9 ? 99 : ((now-.9)*.62) % 1.9 - .15) : line.length*.45) : 99;

    root.updateMatrixWorld(true);
    // Lamp centres in root space for the relight term.
    toRig.copy(root.matrixWorld).invert();
    u.headAt.value.set(0, .1, .0).applyMatrix4(head.matrixWorld).applyMatrix4(toRig);
    u.chestAt.value.set(0, -.03, .27).applyMatrix4(hull.matrixWorld).applyMatrix4(toRig);
    u.handAt.value.copy(k2).applyMatrix4(figure.matrix).multiplyScalar(FIT);
    u.plugAt.value.copy(end).applyMatrix4(figure.matrix).multiplyScalar(FIT);
    handHalo.position.copy(k2);
    const dusk = .62+.5*f.night;
    lampHalo.material.opacity = .36*flame*dusk;
    chestHalo.material.opacity = .15*u.lineGlow.value*dusk;
    handHalo.material.opacity = .4*onLine*u.lineGlow.value*dusk;
    plugHalo.scale.setScalar(.2 + .22*wait*ember + .13*down*twist);
    plugHalo.material.opacity = (.42 + .75*wait*(.5+.5*ember) + .35*down)*(1-.7*reel)*u.lineGlow.value*dusk;
    plugHalo.material.color.copy(u.plugTint.value);
    chestHalo.material.color.copy(u.tint.value);
    handHalo.material.color.copy(u.tint.value);
  } };

  /** The thumb side of a hand: the direction a pinched line leaves it. */
  function pose(arm: { hand: Group }) { return az.set(1, 0, 0).applyQuaternion(arm.hand.quaternion); }
}

const step = (x: number, edge: number) => x >= edge ? 1 : 0;
