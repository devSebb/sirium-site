import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, Group, InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, Object3D, OneFactor,
  OneMinusSrcAlphaFactor, Points, Quaternion, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { Follow, glow, TONE, type Candidate } from '../kit';
import { Engraving, Hair, Inlay, Shade, Skin, type Point } from './etch';
import { bell, limit, pi } from './form';
import { exposure } from './radiance';
import { sculpt } from './sculpt';

/**
 * Amphitheatre. A silver-haired host in a velvet evening jacket, drawn entirely in light. The back of
 * his chair opens into a small theatre that wraps his shoulders. Its guests are lights, and he always
 * has a hand free to bring one forward.
 *
 * Body and chair are laid out in metres, floor at 0, facing +Z. The offering hand is his left (+X).
 * Solid light is drawn in three layers. A depth pass keeps it legible, a translucent inner volume
 * carries the modelling, and a second skin of moving threads floats a few millimetres outside it.
 */

const { sin, cos, abs, max, min, sqrt, sign } = Math;
const mix = MathUtils.lerp;
const ease = (x: number, a = 0, b = 1) => { const t = limit((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const both = [-1, 1];

// What a surface is made of. The shader keeps one recipe for each.
const FLESH = 0, SILVER = 1, GILT = 2, LINE = 3, VELVET = 4, SATIN = 5, LINEN = 6, CLOTH = 7, SHOE = 8, EYE = 9, BOW = 10, FRAME = 11, PAD = 12;

const HIP = V(0, .55, -.13);
const WHEEL = .305, AXLE = -.1, TRACK = .262, CAMBER = .05, RIM = .268, RIM_OUT = .034;

// ------------------------------------------------------------------ building

type Draw = (u: number, v: number) => Vector3;
type Rows = readonly (readonly number[])[];

/** Catmull sections. Column 0 is the running coordinate. */
function section(rows: Rows, y: number, n: number) {
  let k = 0;
  while (k < rows.length - 2 && y > rows[k + 1][0]) k++;
  const a = rows[max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[min(rows.length - 1, k + 2)];
  const h = c[0] - b[0], t = limit((y - b[0]) / h);
  const m0 = ((c[n] - a[n]) * h) / (c[0] - a[0]), m1 = ((d[n] - b[n]) * h) / (d[0] - b[0]);
  return b[n] + t * (m0 + t * (3 * (c[n] - b[n]) - 2 * m0 - m1 + t * (2 * (b[n] - c[n]) + m0 + m1)));
}

/** Collects patches that share one draw. `aux` is kind, thread count, second-skin weight and a free value. */
class Cut {
  readonly at: number[] = [];
  readonly uv: number[] = [];
  readonly aux: number[] = [];
  readonly index: number[] = [];
  constructor(private readonly bare = true, private readonly glow = 1) {}
  private readonly seams: [number, number][] = [];

  grid(kind: number, cols: number, rows: number, draw: Draw, threads = 0, closed = false, free: (u: number, v: number) => number = () => 0) {
    const start = this.at.length / 3, wide = cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i / cols, v = j / rows, p = draw(u, v);
      this.at.push(p.x, p.y, p.z);
      this.uv.push(u, v);
      this.aux.push(kind, threads, closed && (kind === VELVET || kind === CLOTH || !this.bare) ? this.glow : 0, free(u, v));
    }
    // Wind closed forms outwards, so the second skin always lifts away from the body.
    const mid = start + (rows >> 1) * wide, q = (i: number) => V().fromArray(this.at, i * 3);
    let out = true;
    if (closed) {
      const c = q(mid).add(q(mid + (cols >> 1))).multiplyScalar(.5), p = q(mid);
      out = q(mid + 1).sub(p).cross(q(mid + wide).sub(p)).dot(p.clone().sub(c)) > 0;
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = start + j * wide + i, b = a + wide;
      if (out) this.index.push(a, a + 1, b + 1, a, b + 1, b);
      else this.index.push(a, b + 1, a + 1, a, b, b + 1);
    }
    if (closed) for (let j = 0; j <= rows; j++) this.seams.push([start + j * wide, start + j * wide + cols]);
  }

  /** Horizontal or oblique rings: centre, side and front axes, two radii. */
  loft(kind: number, cols: number, rows: number, ring: (v: number, c: Vector3, s: Vector3, f: Vector3) => [number, number],
    threads = 0, shape?: (p: Vector3, a: number, v: number) => void, free?: (u: number, v: number) => number) {
    const c = V(), s = V(1), f = V(0, 0, 1), p = V();
    let w = 0, d = 0;
    this.grid(kind, cols, rows, (u, v) => {
      if (u === 0) { s.set(1, 0, 0); f.set(0, 0, 1); [w, d] = ring(v, c, s, f); }
      const a = 2 * pi * u;
      p.copy(c).addScaledVector(s, sin(a) * w).addScaledVector(f, cos(a) * d);
      shape?.(p, a, v);
      return p;
    }, threads, true, free);
  }

  wire(kind: number, r: number, points: readonly (readonly number[])[] | ((t: number) => number[]), steps = 24, sides = 6, taper = 0) {
    const path = typeof points === 'function' ? Array.from({ length: steps + 1 }, (_, i) => V(...points(i / steps)))
      : new CatmullRomCurve3(points.map(p => V(...p)), false, 'centripetal').getPoints(steps);
    // Hairline seams are under a pixel wide across a room. Three sides are plenty.
    if (r < .002) sides = 3;
    const t = V(), n = V(.31, .17, .93).normalize(), b = V(), p = V();
    let w = r;
    this.grid(kind, sides, steps, (u, v) => {
      const j = Math.round(v * steps);
      if (u === 0) {
        t.subVectors(path[min(steps, j + 1)], path[max(0, j - 1)]).normalize();
        b.crossVectors(t, n).normalize();
        n.crossVectors(b, t).normalize();
        w = r * (taper ? .03 + .97 * sin(pi * mix(.02, .98, v)) ** taper : 1);
      }
      return p.copy(path[j]).addScaledVector(b, cos(2 * pi * u) * w).addScaledVector(n, sin(2 * pi * u) * w);
    }, 0, true);
    // Fine wires carry their own light. They need no second skin.
    for (let i = this.aux.length - (sides + 1) * (steps + 1) * 4 + 2; i < this.aux.length; i += 4) this.aux[i] = 0;
  }

  /** A turned part on the X axle. */
  turned(kind: number, profile: number[][], cols = 48, side = 1) {
    this.grid(kind, cols, profile.length - 1, (u, v) => {
      const [r, x] = profile[Math.round(v * (profile.length - 1))], a = 2 * pi * u;
      return V(side * x, r * cos(a), r * sin(a));
    });
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.at, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aux', new Float32BufferAttribute(this.aux, 4));
    g.setIndex(this.index);
    g.computeVertexNormals();
    weld(g, this.seams);
    return g;
  }
  get pairs() { return this.seams; }
}

function weld(g: BufferGeometry, pairs: [number, number][]) {
  const n = g.getAttribute('normal');
  for (const [a, b] of pairs) {
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = 1 / (Math.hypot(x, y, z) || 1);
    n.setXYZ(a, x * l, y * l, z * l);
    n.setXYZ(b, x * l, y * l, z * l);
  }
  n.needsUpdate = true;
}

// ------------------------------------------------------------------ light

function lighting() {
  const shared = {
    toRig: { value: new Matrix4() }, clock: { value: 0 }, dusk: { value: 0 }, drape: { value: 2 }, voice: { value: 0 },
    wait: { value: 0 }, yes: { value: 0 }, lamp: { value: V(0, 1, .3) }, lampTint: { value: new Color(TONE.light) }, lampLevel: { value: 0 },
  };
  const vertex = (body: string) => `
    uniform mat4 toRig; uniform float lift;
    attribute vec4 aux;
    varying vec3 vRig, vN, vEye, vLocal; varying vec2 vUv; varying vec4 vAux; varying float vSky;
    #ifdef HEAD
      attribute float exposure; attribute vec4 home; uniform float talk; varying vec4 vHome;
    #endif
    #ifdef HAND
      attribute vec3 openP, openN, gripP, gripN; uniform vec2 pose;
    #endif
    void main(){
      vec3 q = position, n = normal;
      vSky = 1.;
      #ifdef HAND
        q += (openP-position)*pose.x + (gripP-position)*pose.y;
        n = normalize(n + (openN-normal)*pose.x + (gripN-normal)*pose.y);
      #endif
      #ifdef HEAD
        vHome = home; vSky = exposure;
        q.y -= .0062*talk*home.w; q.z -= .0022*talk*home.w;
      #endif
      ${body}
      vec4 rig = toRig * modelMatrix * vec4(q,1.);
      vRig = rig.xyz; vUv = uv; vAux = aux; vLocal = position;
      vec4 p = modelViewMatrix * vec4(q,1.);
      vN = normalMatrix * n; vEye = -p.xyz;
      gl_Position = projectionMatrix * p;
    }`;
  const head = `
    uniform float clock, dusk, drape, voice, wait, yes, lampLevel; uniform vec3 lamp, lampTint;
    varying vec3 vRig, vN, vEye, vLocal; varying vec2 vUv; varying vec4 vAux; varying float vSky;
    float strand(float q){
      float fw = max(.001, fwidth(q)), h = abs(fract(q+.5)-.5), w = sqrt(.0025+.25*fw*fw);
      return mix(.05/w*exp(-h*h/(w*w)), .09, smoothstep(.25,.8,fw));
    }`;
  const solid = (defines: Record<string, unknown> = {}, own: Record<string, { value: unknown }> = {}) => {
    const uniforms = { ...shared, ...own, lift: { value: 0 } };
    const common = { defines, uniforms, side: DoubleSide, transparent: true } as const;
    const depth = new ShaderMaterial({ ...common, colorWrite: false, vertexShader: vertex(''),
      fragmentShader: 'uniform float drape; varying vec3 vRig; void main(){ if (abs(vRig.x)+.012*sin(vRig.y*23.) > drape) discard; gl_FragColor = vec4(1.); }' });
    const colour = new ShaderMaterial({ ...common, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: vertex(''),
      fragmentShader: head + `
        #ifdef HEAD
          varying vec4 vHome; uniform vec2 gaze; uniform float lid;
        #endif
        void main(){
          if (abs(vRig.x)+.012*sin(vRig.y*23.) > drape) discard;
          vec3 n = normalize(vN), v = normalize(vEye);
          if (dot(n,v) < 0.) n = -n;
          float kind = floor(vAux.x+.5), facing = clamp(dot(n,v),0.,1.);
          float graze = 1.-facing, rim = pow(graze,2.7), sheen = pow(graze,1.35);
          float key = .5+.5*dot(n,normalize(vec3(-.55,.62,.56)));
          key = key*key;
          float cool = pow(max(0.,dot(n,normalize(vec3(.92,.18,-.06)))),1.8);
          vec3 h = normalize(normalize(vec3(-.5,.7,.62))+v);
          float gloss = pow(max(0.,dot(n,h)),38.), satin = pow(max(0.,dot(n,h)),9.);
          vec3 ivory = vec3(1.,.86,.65), apricot = vec3(1.,.53,.22), ice = vec3(.36,.55,1.);
          vec3 deep, lit; float alpha = .86, g = 0., edge = .8, chill = .30;
          if (kind < .5) {            // skin
            deep = vec3(.150,.040,.022); lit = vec3(1.06,.53,.285); g = .13*satin+.12*gloss; alpha = .95; edge = .62; chill=.26;
          } else if (kind < 1.5) {    // silver hair
            float f = strand(vUv.x*max(1.,vAux.y)+.25*sin(vUv.y*7.));
            deep = vec3(.040,.040,.095); lit = vec3(.40,.38,.44); g = .34*satin+.75*f*(.06+key); alpha = .95; edge = .7; chill=.42;
          } else if (kind < 2.5) {    // gilt seams
            deep = vec3(.75,.36,.12); lit = vec3(1.25,.82,.40); g = .5*satin; alpha = .9; chill=.0;
          } else if (kind < 3.5) {    // drawn shade
            deep = vec3(.10,.028,.016); lit = vec3(.42,.155,.075); alpha = .95; edge=.15; chill=.05;
          } else if (kind < 4.5) {    // velvet
            deep = vec3(.012,.007,.032); lit = vec3(.135,.040,.130); g = .05*satin; alpha = .62; edge = 1.; chill=.42;
          } else if (kind < 5.5) {    // satin facings
            deep = vec3(.075,.026,.016); lit = vec3(.66,.29,.115); g = .55*satin; alpha = .88; edge = .8;
          } else if (kind < 6.5) {    // shirt
            float f = strand(vUv.x*max(1.,vAux.y));
            deep = vec3(.22,.105,.070); lit = vec3(1.,.74,.51); g = .20*f*key; alpha = .92; edge=.4; chill=.2;
          } else if (kind < 7.5) {    // evening trousers
            deep = vec3(.010,.011,.036); lit = vec3(.070,.058,.165); alpha = .66; edge = .85; chill=.5;
          } else if (kind < 8.5) {    // polished leather
            deep = vec3(.018,.010,.022); lit = vec3(.22,.09,.10); g = .95*gloss+.30*satin; alpha = .88;
          } else if (kind < 9.5) {    // eyes
            deep = vec3(.30,.19,.15); lit = vec3(.72,.56,.45); alpha = .97; edge=.05; chill=.05;
          } else if (kind < 10.5) {   // bow
            deep = vec3(.018,.012,.036); lit = vec3(.15,.095,.21); g = .55*satin; alpha = .92; edge=.9;
          } else if (kind < 11.5) {   // chair frame
            deep = vec3(.030,.028,.075); lit = vec3(.24,.16,.19); g = .60*satin; alpha = .72; edge = .9; chill=.6;
          } else {                    // upholstery
            deep = vec3(.06,.022,.050); lit = vec3(.18,.045,.055); alpha = .60; edge = .7;
          }
          float occlusion = .45+.55*smoothstep(.15,.95,vSky);
          vec3 c = mix(deep,lit,key)*occlusion + ivory*g*occlusion;
          // On the side away from the key, the body resolves into fine contour lines.
          float hatch = strand((vRig.y+.16*vRig.z+.05*vRig.x)*(kind < .5 ? 310. : 175.)-clock*.10);
          float soft = kind < .5 || (kind > 3.5 && kind < 8.5 && abs(kind-6.) > .4) ? 1. : 0.;
          c *= 1.+soft*.16*(hatch*1.6-.5);
          c += mix(vec3(.80,.30,.10),vec3(.22,.36,.95),smoothstep(-.2,.7,n.x))*hatch*soft*smoothstep(.55,.08,key)*(kind < .5 ? .13 : .20);
          c += apricot*edge*(rim*1.6+(kind > 3.5 && kind < 4.5 ? .34 : .13)*sheen) + ice*chill*cool*(.25+.75*sheen);
          #ifdef HEAD
            if (kind < .5) {
              vec2 m = vHome.xy;
              float front = smoothstep(20.,55.,vHome.z);
              // Lips and cheeks hold a little more colour. The mouth opens onto warm shadow.
              float lips = exp(-pow(m.x/19.,4.)-pow((m.y-70.)/4.6,2.))*front;
              c = mix(c,c*vec3(1.02,.58,.56),.62*lips);
              c += vec3(.055,.006,.002)*front*exp(-pow((abs(m.x)-43.)/16.,2.)-pow((m.y-104.)/13.,2.));
            }
            if (kind > 8.5 && kind < 9.5) {
              vec2 q = vHome.xy-gaze; float r = length(q), aa = max(.15,fwidth(r));
              vec3 white = c*(1.-.5*smoothstep(7.,14.,abs(vHome.x)))*(1.-.5*smoothstep(.6,3.8,vHome.y));
              vec3 iris = mix(vec3(.150,.062,.022),vec3(.040,.014,.008),smoothstep(3.2,5.5,r))*(1.+.7*smoothstep(1.,-4.,q.y));
              vec3 seen = mix(iris,white,smoothstep(5.4-aa,5.4+aa,r));
              seen = mix(vec3(.012,.006,.008),seen,smoothstep(2.25-aa,2.25+aa,r));
              seen += ivory*1.1*(1.-smoothstep(.75-aa*.5,1.1+aa*.5,length(vHome.xy-gaze*.6-vec2(-1.6,1.5))));
              float shut = smoothstep(-.3,.3,vHome.y-mix(4.8,-4.2,lid));
              c = mix(seen,mix(vec3(.15,.045,.026),vec3(.72,.33,.18),key),shut);
            }
          #endif
          // The light he is holding falls across him.
          vec3 away = lamp-vRig; float d2 = dot(away,away);
          c += lampTint*lampLevel*(.018/(d2+.012))*(.35+.65*key)*(.10+lit*.5);
          // A scan rises through him once every few seconds, slower than a breath.
          float scan = exp(-pow((fract(vRig.y*.42-clock*.055)-.5)*24.,2.));
          c += apricot*scan*(.05+.22*sheen);
          c += vec3(.95,.60,.28)*voice*.10*sheen;
          float cut = exp(-(drape-abs(vRig.x)-.012*sin(vRig.y*23.))*75.);
          c += ivory*cut*1.5;
          alpha = mix(alpha,1.,rim*.5)*mix(1.,.93,dusk);
          alpha *= .80+.20*smoothstep(0.,.5,vRig.y);
          gl_FragColor = vec4(c*mix(1.12,1.,dusk),1.);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb*mix(alpha,1.,.35),alpha);
        }` });
    const skin = new ShaderMaterial({ ...common, uniforms: { ...uniforms, lift: { value: .0055 } }, depthWrite: false, blending: AdditiveBlending,
      vertexShader: vertex('q += n*lift*aux.z*(1.+.35*sin(clock*.9+position.y*9.));').replace('uniform float lift;', 'uniform float lift, clock;'),
      fragmentShader: head + `
        void main(){
          if (abs(vRig.x)+.012*sin(vRig.y*23.) > drape || vAux.z < .5 || vAux.y < 1.) discard;
          vec3 n = normalize(vN), v = normalize(vEye);
          float facing = dot(n,v);
          if (facing < 0.) discard;
          float q = vUv.x*vAux.y + .22*sin(vUv.y*11.+vUv.x*6.);
          float id = floor(q+.5), seed = fract(sin(id*12.9898+vAux.x*7.)*43758.5);
          // Each thread is written by a moving point of light and fades behind it.
          float run = fract(vUv.y*.72-clock*(.045+.05*seed)-seed);
          float stroke = smoothstep(.22,1.,run)*(1.-smoothstep(.985,1.,run));
          float line = strand(q)*(.02+1.25*stroke*stroke);
          vec3 tint = vAux.x > 6.5 ? mix(vec3(.34,.42,1.),vec3(1.,.58,.32),.35) : vec3(1.,.50,.26);
          tint = mix(tint,vec3(1.,.90,.72),smoothstep(.93,.985,run)*.8);
          float body = (.30+.70*pow(1.-facing,1.2))*smoothstep(1.,.84,vUv.y)*smoothstep(0.,.06,vUv.y);
          gl_FragColor = vec4(tint*line*body*(.34+.45*voice), 1.);
          #include <colorspace_fragment>
        }` });
    const aura = new ShaderMaterial({ ...common, uniforms: { ...uniforms, lift: { value: .024 } }, depthWrite: false, blending: AdditiveBlending,
      vertexShader: vertex('q += n*lift*aux.z;'),
      fragmentShader: head + `
        void main(){
          if (abs(vRig.x)+.012*sin(vRig.y*23.) > drape) discard;
          if (vAux.z < .25) discard;
          float f = -dot(normalize(vN),normalize(vEye));
          if (f < 0.) discard;
          float a = smoothstep(0.,.80,f); a *= a*(.5+.5*a);
          vec3 tint = vAux.x > 6.5 && vAux.x < 7.5 ? vec3(.42,.34,.85) : vec3(1.,.47,.19);
          gl_FragColor = vec4(tint*a*vAux.z*(.17+.10*dusk+.10*voice),1.);
          #include <colorspace_fragment>
        }` });
    return { depth, colour, skin, aura };
  };
  return { shared, solid };
}
type Lighting = ReturnType<typeof lighting>;
type Solid = ReturnType<Lighting['solid']>;

/** Order matters more than distance here. The theatre is drawn first, then the chair, then the man. */
function lay(parent: Group, g: BufferGeometry, m: Solid, order: number, layers: ('depth' | 'skin' | 'aura')[] = ['depth']) {
  const group = new Group(), aux = g.getAttribute('aux'), index = g.index!;
  // Seams need no depth of their own, and only cloth and hands carry a second skin.
  const part = (keep: (i: number) => boolean) => {
    const list: number[] = [];
    for (let i = 0; i < index.count; i += 3) if (keep(index.getX(i))) list.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    const shared = new BufferGeometry();
    for (const key in g.attributes) shared.setAttribute(key, g.attributes[key]);
    return shared.setIndex(list);
  };
  const body = layers.includes('depth') ? part(i => aux.getX(i) !== GILT) : g, shell = layers.length > 1 ? part(i => aux.getZ(i) > .25) : g;
  for (const key of ['colour', ...layers] as const) {
    const mesh = new Mesh(key === 'colour' ? g : key === 'depth' ? body : shell, m[key]);
    mesh.renderOrder = order + (key === 'depth' ? 0 : key === 'colour' ? 1 : 2);
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  parent.add(group);
  return group;
}

// ------------------------------------------------------------------ the man

const JACKET: Rows = [
  [-.04, .212, .158, .014], [.03, .207, .160, .013], [.09, .195, .157, .010], [.16, .182, .148, .006], [.245, .186, .142, .004], [.35, .194, .143, .006],
  [.43, .198, .127, 0], [.472, .190, .106, -.010], [.502, .158, .087, -.017], [.527, .106, .081, -.022], [.545, .089, .078, -.024],
];
const OPEN: Rows = [[-.04, .50], [.05, .20], [.13, .02], [.17, .05], [.24, .24], [.35, .45], [.45, .60], [.507, .78], [.545, .98]];
function cloth(a: number, y: number, out = 0, tight = 1) {
  const w = section(JACKET, y, 1) * tight, d = section(JACKET, y, 2) * tight, z = section(JACKET, y, 3), s = sin(a), c = cos(a);
  const drape = .003 * sin(6 * a + 22 * y) * ease(y, .2, 0) + .0024 * bell((y - .14) / .045) * sin(88 * y + 6 * abs(a - pi));
  return V(s * (w + out + drape), y, z + c * (d + out + drape));
}

function tailoring(torso: Cut, lap: Cut) {
  torso.grid(VELVET, 52, 30, (u, v) => {
    const y = mix(-.04, .545, v), g = section(OPEN, y, 1);
    return cloth(mix(g, 2 * pi - g, u), y);
  }, 46, true);
  const facing = (s: number, y: number, metres: number, out: number) =>
    cloth(s * (section(OPEN, y, 1) + metres / section(JACKET, y, 1)), y, out);
  for (const s of both) {
    // One uninterrupted shawl collar, from the button to the nape.
    const shawl: Draw = (u, v) => {
      const k = ease(v, .46, .86), y = mix(.150, .530, min(1, v / .72)), width = .004 + .066 * ease(v, 0, .42) - .022 * ease(v, .55, .8);
      const front = facing(s, min(.53, y), (u - .05) * width, .0065 + .012 * sin(pi * min(1, u * 1.12)) * ease(v, 0, .2));
      const a = s * mix(.92, pi, ease(v, .52, 1.04)), back = cloth(a, .552 - .040 * u + .010 * sin(pi * u), .008 + .009 * sin(pi * u) - .002 * u);
      return front.lerp(back, k);
    };
    torso.grid(SATIN, 10, 40, shawl);
    torso.wire(GILT, .00125, t => shawl(1, .02 + .97 * t).toArray(), 48, 5);
    torso.wire(GILT, .0009, t => facing(s, mix(-.036, .148, t), .001, .0016).toArray(), 20, 5);
    // Pocket flap, sleeve head and the long side seam.
    torso.wire(GILT, .0009, t => cloth(s * mix(1.08, 1.75, t), .080 - .008 * t, .0025).toArray(), 14, 5);
    torso.wire(GILT, .0007, t => cloth(s * (1.62 + .2 * sin(t * 2)), mix(-.03, .36, t), .0012).toArray(), 24, 5);
    torso.wire(GILT, .0008, t => cloth(s * mix(2.3, pi, .15 + .85 * t * .2), mix(-.03, .47, t), .0012).toArray(), 24, 5);
  }
  torso.wire(GILT, .001, t => cloth(mix(section(OPEN, -.04, 1), 2 * pi - section(OPEN, -.04, 1), t), -.039, .001).toArray(), 64, 5);
  // Folded square and a sprig in the lapel.
  for (let i = 0; i < 3; i++) torso.grid(LINEN, 5, 5, (u, v) =>
    cloth(.86 + i * .045 + u * .17 * (1 - v * .85) + .06 * v, .335 + (.036 - .005 * i) * v, .004 + .002 * (3 - i) + .003 * sin(pi * v)));
  const sprig = cloth(-.70, .372, .021);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * 2 * pi, r = .0135;
    torso.wire(GILT, .0024, [[sprig.x, sprig.y, sprig.z], [sprig.x + r * .55 * cos(a), sprig.y + r * .55 * sin(a), sprig.z + .005],
      [sprig.x + r * cos(a + .3), sprig.y + r * sin(a + .3), sprig.z + .003]], 8, 6, .7);
  }
  for (const y of [.128, .062]) torso.loft(GILT, 12, 5, (v, c) => {
    c.copy(cloth(y > .1 ? -.02 : .16, y, .003 + .004 * v)); return [.0075 * sqrt(1 - v * v * .99), .0075 * sqrt(1 - v * v * .99)];
  }, 0, (p) => { const z = cloth(0, y, .004).z; p.y += p.z - z; p.z = z + .003; });
  // A pleated shirt front under the jacket.
  torso.grid(LINEN, 44, 11, (u, v) => {
    const y = mix(.10, .535, v), a = mix(-1.15, 1.15, u);
    return cloth(a, y, .0014 * cos(u * 44 * pi) * bell(a / .6), .945);
  }, 22);
  for (const y of [.225, .285, .345, .405]) torso.loft(GILT, 8, 4, (v, c) => {
    c.copy(cloth(0, y, .0015 + .003 * v, .95)); const r = .0036 * sqrt(1 - v * v * .98); return [r, r];
  }, 0, (p) => { const z = cloth(0, y, .003, .95).z; p.y += p.z - z; p.z = z + .0015; });
  // Wing collar and a hand-tied bow.
  for (const s of both) {
    torso.grid(LINEN, 6, 20, (u, v) => {
      const a = s * mix(.0, pi, v), r = .066 + .003 * u + .010 * (1 - v) ** 3 * u;
      return V(sin(a) * r * 1.04, .574 - .038 * u - .012 * (1 - v) ** 2, -.021 + cos(a) * r * (1.04 + .22 * (1 - v) ** 2));
    });
    torso.loft(BOW, 16, 12, (v, c, side, front) => {
      const x = v * .062;
      c.set(s * (.004 + x), .521 + .004 * v * s, .078 - .020 * v * v);
      side.set(0, 1, 0); front.set(s * .25, 0, 1).normalize();
      const end = sqrt(max(.01, 1 - max(0, v - .86) ** 2 / .0196));
      return [mix(.0085, .025, ease(v, 0, .72)) * end, .0085 * end];
    }, 5, (p, a) => { p.z += .0025 * cos(5 * a); });
  }
  torso.loft(BOW, 14, 8, (v, c) => { const t = 2 * v - 1; c.set(0, .521 + t * .0145, .083); const r = sqrt(max(.02, 1 - t ** 4)); return [.0115 * r, .0095 * r]; });
  // Neck.
  const N: Rows = [[.45, .12, .080, -.012], [.507, .082, .066, -.017], [.535, .0615, .0605, -.018], [.57, .057, .0575, -.012], [.61, .0545, .055, -.005], [.65, .050, .050, 0], [.68, .040, .042, .002]];
  torso.loft(FLESH, 36, 16, (v, c) => { const y = mix(.45, .68, v); c.set(0, y, section(N, y, 3)); return [section(N, y, 1), section(N, y, 2)]; }, 0, (p, a) => {
    const w = abs(Math.atan2(sin(a), cos(a)));
    p.z += .0035 * bell((w - .3) / .2) * ease(p.y, .5, .56) + .003 * bell(w / .2) * bell((p.y - .60) / .014);
  });

  // Trousers: the seat, then one length of cloth over each knee.
  lap.loft(CLOTH, 36, 10, (v, c) => {
    const y = mix(.497, .655, v), r = sqrt(max(0, 1 - (2 * v - 1) ** 8)) * .06 + .94 * min(1, v * 9 + .72);
    c.set(0, y, -.117 - .012 * v);
    return [mix(.184, .164, v * v) * r, mix(.147, .14, v) * r];
  }, 34);
  const T = V(), X = V(1);
  for (const s of both) {
    const hip = V(s * .086, .573, -.15), knee = V(s * .108, .606, .300), hem = V(s * .088, .176, .342);
    const u1 = knee.clone().sub(hip), l1 = u1.length(), u2 = hem.clone().sub(knee), l2 = u2.length();
    u1.normalize(); u2.normalize();
    let d = 0;
    const axis = V();
    lap.loft(CLOTH, 22, 36, (v, c, side, front) => {
      d = v * (l1 + l2);
      bend(c, T, hip, knee, u1, u2, d, l1, .085);
      side.copy(X); front.crossVectors(T, X).normalize(); axis.copy(front);
      const thigh = d / l1, shin = (d - l1) / l2;
      return shin < 0 ? [mix(.088, .067, ease(thigh, .1, 1)), mix(.081, .066, ease(thigh, .1, 1))] : [mix(.067, .064, ease(shin, .15, 1)), mix(.066, .070, ease(shin, .1, 1))];
    }, 22, (p, a) => {
      const c = cos(a), q = sin(a), k = d - l1, shin = k / l2;
      const fold = .0055 * max(0, -c) * bell((k - .01) / .06) * sin(k * 150) + .0036 * sin(k * 70 + 4 * q * s) * bell((k + .13) / .09) * (.4 + .6 * abs(q))
        + .004 * max(0, shin) * sin(3 * a + 5 * shin + s) * ease(shin, .05, .5) + .0036 * bell((a > pi ? a - 2 * pi : a) / .13) * ease(shin, .04, .25);
      p.addScaledVector(axis, c * fold).addScaledVector(X, q * fold);
      if (shin < 0) p.y = max(p.y, .4985 + .012 * ease(d / l1, .7, 1));
    });
    // The evening stripe is a single line of light down the outside of the leg.
    lap.wire(GILT, .0021, t => {
      const c = V(); d = mix(.05, l1 + l2 - .004, t);
      bend(c, T, hip, knee, u1, u2, d, l1, .085);
      const shin = (d - l1) / l2, w = shin < 0 ? mix(.088, .067, ease(d / l1, .1, 1)) : mix(.067, .064, ease(shin, .15, 1));
      return [c.x + s * (w + .003), c.y + .002, c.z];
    }, 40, 6);
    lap.wire(GILT, .0012, t => { const a = 2 * pi * t; return [hem.x + sin(a) * .0655, hem.y + .001, hem.z + cos(a) * .0715]; }, 30, 5);
    shoe(lap, s);
  }
}

/** A plain evening shoe with a long last, a welt and a low heel. */
function shoe(lap: Cut, s: number) {
  const L: Rows = [[-.078, .012, .034], [-.07, .0275, .058], [-.045, .034, .067], [0, .0345, .066], [.045, .038, .070], [.085, .0445, .058], [.125, .046, .043], [.165, .037, .034], [.19, .022, .026], [.202, .005, .013]];
  const place = (x: number, y: number, z: number) => { const a = s * .09; return V(s * .084 + x * cos(a) + z * sin(a), .1 + y, .340 + z * cos(a) - x * sin(a)); };
  const swing = (z: number) => -s * .008 * ease(z, .03, .19);
  lap.grid(SHOE, 22, 34, (u, v) => {
    const z = mix(-.078, .202, v), a = (u - .5) * pi, q = sin(a), c = cos(a);
    return place(swing(z) + sign(q) * abs(q) ** .78 * section(L, z, 1), .010 + max(0, c) ** .72 * section(L, z, 2), z);
  });
  for (const [r, y, g] of [[.0024, .010, 1], [.0034, .004, 0]] as const) lap.wire(g ? GILT : SHOE, r, t => {
    const a = 2 * pi * t, z = .062 - .1395 * cos(a), side = sin(a) >= 0 ? 1 : -1;
    return place(swing(z) + side * (section(L, z, 1) + .0015), y, z).toArray();
  }, 54, 5);
  // Throat line, two rows of lacing.
  lap.wire(GILT, .0011, t => { const a = (t - .5) * 2.5, z = .036 - .02 * cos(a); return place(sin(a) * .037, .013 + max(0, cos(a)) ** .72 * (section(L, z, 2)), z).toArray(); }, 18, 5);
}

const B0 = V(), B2 = V();
/** A point and tangent along two bones, turning through a soft joint. */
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

// ------------------------------------------------------------------ hands and arms

/** Palm towards +Z, fingers along +Y. The three drawings share a topology, so one can become another. */
function handShape(side: number, curl: number, splay: number, thumb: number) {
  const g = new Cut(false, .5), X = V(1), Y = V(0, 1), Z = V(0, 0, 1);
  const P: Rows = [[-.05, .0245, .0195, 0], [-.03, .0255, .02, 0], [-.008, .0275, .0195, 0], [.012, .032, .0185, .001], [.04, .0395, .0175, .001], [.068, .0425, .0155, 0], [.088, .0415, .0128, -.001], [.1, .036, .0085, -.001], [.1045, .024, .003, -.001]];
  const cup = .012 * curl;
  g.loft(FLESH, 20, 14, (v, c) => { const y = mix(-.05, .1045, v); c.set(0, y, section(P, y, 3)); return [section(P, y, 1), section(P, y, 2)]; }, 0, (p, a) => {
    const c = cos(a), x = p.x * side, y = p.y;
    p.z += c > 0 ? .0085 * bell((x - .024) / .015) * bell((y - .032) / .024) + .005 * bell((x + .026) / .013) * bell((y - .036) / .03) - .0035 * bell(x / .012) * bell((y - .05) / .022)
      : -.0022 * cos(x * 330) ** 2 * bell((y - .088) / .013);
    p.z += cup * (p.x / .04) ** 2 * ease(y, .02, .09);
  });
  const digit = (base: Vector3, lengths: number[], radius: number, bends: number[], lean: number, across: Vector3) => {
    const points = [base.clone()], straight = Y.clone().applyAxisAngle(Z, -lean), inward = V().crossVectors(across, straight).normalize();
    let angle = 0;
    lengths.forEach((l, i) => { angle += bends[i]; points.push(points[i].clone().addScaledVector(straight, cos(angle) * l).addScaledVector(inward, sin(angle) * l)); });
    const path = new CatmullRomCurve3([points[0].clone().addScaledVector(straight, -.017).addScaledVector(inward, .001), points[0], points[0].clone().lerp(points[1], .55), points[1],
      points[1].clone().lerp(points[2], .5), points[2], points[2].clone().lerp(points[3], .55), points[3]], false, 'centripetal');
    const t = V();
    g.loft(FLESH, 9, 15, (v, c, s, f) => {
      const q = v < .82 ? v : .82 + .18 * sin(((v - .82) / .18) * pi / 2);
      path.getPointAt(q, c); path.getTangentAt(q, t);
      f.crossVectors(across, t).normalize(); s.crossVectors(t, f).normalize();
      const joint = bell((q - .44) / .05) + .8 * bell((q - .71) / .04);
      const r = radius * (1.08 - .26 * q + .055 * joint + .16 * ease(q, .34, .1)) * sqrt(max(.0004, 1 - limit((q - .9) / .1) ** 2.2));
      return [r, r * .96];
    });
  };
  const lengths = [[.044, .027, .021], [.048, .031, .022], [.045, .029, .022], [.035, .022, .019]];
  for (let i = 0; i < 4; i++) {
    const x = side * (.0305 - i * .0198), k = curl * (1 + .07 * i);
    digit(V(x, [.089, .094, .091, .081][i], cup * (x / .04) ** 2 - .001), lengths[i], [.0090, .0093, .0088, .0077][i], [.12 + .92 * k, .1 + 1.2 * k, .06 + .72 * k], side * (.10 - .075 * i) * splay, X);
  }
  digit(V(side * .023, .018, .008), [.041, .033, .027], .0119, [.05 + thumb * .2, .1 + thumb * .35, .06 + thumb * .4], side * (.86 - .32 * thumb),
    side > 0 ? V(.52, -.28, -.8).normalize() : V(.52, .28, .8).normalize());
  return g.build();
}

function arm(parent: Group, side: number, light: Lighting, cloth: Solid) {
  const upper = .29, fore = .262, cols = 20, rows = 36;
  const sleeve = new Cut(true, .6);
  sleeve.grid(VELVET, cols, rows, (u, v) => V(sin(u * 2 * pi) * .06, v, cos(u * 2 * pi) * .06), 20, true);
  const g = sleeve.build(), at = g.getAttribute('position') as Float32BufferAttribute;
  at.setUsage(DynamicDrawUsage);
  lay(parent, g, cloth, 20, ['depth', 'skin', 'aura']);
  // Turned-back cuff, a rim of shirt and a link.
  const trim = new Cut();
  trim.loft(SATIN, 22, 8, (v, c) => { c.set(0, mix(-.072, -.010, v), 0); const r = .0455 + .004 * v - .006 * bell((v - 1) / .1) - .008 * bell(v / .1); return [r, r]; });
  trim.loft(LINEN, 22, 5, (v, c) => { c.set(0, mix(-.03, .010, v), 0); const r = .0355 - .003 * bell((v - 1) / .15); return [r, r * .92]; }, 0);
  for (const y of [-.0125, -.069]) trim.wire(GILT, .0012, t => [sin(t * 2 * pi) * (y > -.02 ? .0492 : .046), y, cos(t * 2 * pi) * (y > -.02 ? .0492 : .046)], 30, 5);
  trim.wire(GILT, .0034, [[side * .033, -.004, 0], [side * .040, -.004, 0]], 3, 8);
  const cuff = lay(parent, trim.build(), cloth, 20);

  const pose = { value: new Vector2() };
  const rest = handShape(-side, .3, .55, .5), open = handShape(-side, .05, .9, -.1), grip = handShape(-side, 1.0, .12, 1.1);
  rest.setAttribute('openP', open.getAttribute('position')); rest.setAttribute('openN', open.getAttribute('normal'));
  rest.setAttribute('gripP', grip.getAttribute('position')); rest.setAttribute('gripN', grip.getAttribute('normal'));
  const palm = lay(parent, rest, light.solid({ HAND: 1 }, { pose }), 20, ['depth', 'aura']);

  const R: Rows = [[-.066, .002], [-.058, .034], [-.04, .055], [-.012, .069], [.05, .070], [.15, .064], [.26, .058], [.3, .058], [.36, .054], [.46, .047], [.545, .0435]];
  const L = V(), P = V(), S = V(), F = V(), C = V(), T = V(), E = V(), U = V(), W = V(), D = V(), q = V(), up = V(0, 1), hx = V(), hy = V(), hz = V(), basis = new Matrix4();
  return {
    palm,
    move(shoulder: Vector3, wrist: Vector3, along: Vector3, facing: Vector3, pole: Vector3, opened: number, closed: number) {
      L.subVectors(wrist, shoulder);
      const reach = MathUtils.clamp(L.length(), .13, (upper + fore) * .995);
      L.normalize();
      W.copy(shoulder).addScaledVector(L, reach);
      P.copy(pole).addScaledVector(L, -pole.dot(L)).normalize();
      const k = (upper * upper - fore * fore + reach * reach) / (2 * reach);
      E.copy(shoulder).addScaledVector(L, k).addScaledVector(P, sqrt(max(0, upper * upper - k * k)));
      U.subVectors(E, shoulder).normalize();
      D.subVectors(W, E).normalize();
      S.crossVectors(P, L).normalize();
      const flex = 1 - max(0, U.dot(D)), end = upper + fore - .03;
      for (let j = 0, i = 0; j <= rows; j++) {
        const t = j / rows, d = mix(-.066, end, t < .16 ? t * .62 : mix(.0992, 1, (t - .16) / .84));
        bend(C, T, shoulder, E, U, D, d, upper, .095);
        F.crossVectors(T, S).normalize();
        const r = section(R, d, 1), m = d - upper;
        for (let h = 0; h <= cols; h++, i++) {
          const a = (h / cols) * 2 * pi, c = cos(a), s = sin(a);
          const fold = flex * (.0048 * max(0, -c) * sin(m * 165) * bell(m / .062) + .0042 * abs(s) * sin(m * 105 + 2.4 * c) * bell(m / .1) - .009 * max(0, -c) * bell(m / .05))
            + .0024 * sin(m * 62 + 2 * a) * ease(m, -.29, -.2);
          q.copy(C).addScaledVector(S, s * (r + fold)).addScaledVector(F, c * (r * 1.03 + fold));
          at.setXYZ(i, q.x, q.y, q.z);
        }
      }
      at.needsUpdate = true;
      g.computeVertexNormals();
      // The sleeve frame can arrive mirrored. Keep its light on the outside.
      const nn = g.getAttribute('normal'), mid = (rows >> 1) * (cols + 1);
      q.fromBufferAttribute(at, mid).sub(F.fromBufferAttribute(at, mid + (cols >> 1)));
      if (q.x * nn.getX(mid) + q.y * nn.getY(mid) + q.z * nn.getZ(mid) < 0) for (let i = 0; i < nn.count; i++) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i));
      weld(g, sleeve.pairs);
      cuff.position.copy(W);
      cuff.quaternion.setFromUnitVectors(up, D);
      hy.copy(along).normalize();
      hz.copy(facing).addScaledVector(hy, -facing.dot(hy)).normalize();
      hx.crossVectors(hy, hz);
      palm.position.copy(W);
      palm.quaternion.setFromRotationMatrix(basis.makeBasis(hx, hy, hz));
      pose.value.set(opened, closed);
    },
  };
}

// ------------------------------------------------------------------ the head

/** Collects the shared sculptor's millimetres, so the face can be given its own character before casting. */
class Cast extends Engraving {
  readonly raw: number[] = [];
  readonly kind: number[] = [];
  readonly faces: number[] = [];
  readonly grain: number[] = [];
  override patch(kind: number, cols: number, rows: number, draw: (u: number, v: number) => Point, grooves = 1, loop = false) {
    if (kind === Skin && cols === 144) { cols = 80; rows = 78; }
    if (cols === 8 && kind === Hair) cols = 6;
    if (cols === 6 && kind !== Hair) cols = 4;
    if (kind === Skin && cols === 40) { cols = 26; rows = 10; }
    const start = this.kind.length, count = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < count; i++) {
      this.raw.push(...draw(i / cols, j / rows));
      this.kind.push(kind);
      this.grain.push(i / cols, j / rows, grooves);
      if (j === rows || i === cols) continue;
      const a = start + j * count + i, b = start + j * count + ((i + 1) % count);
      this.faces.push(a, b, b + count, a, b + count, a + count);
    }
  }
}
const Brow = 20, Lash = 21;

function portrait(parent: Group, light: Lighting) {
  const pen = new Cast(), { surface, skull, span } = sculpt('armillary', pen);
  // The hair is combed straight back from the brow. Each lock runs over the crown on its own meridian.
  const ray = (psi: number, theta: number) => [sin(psi) * 77, cos(psi) * sin(theta) * 90, cos(psi) * cos(theta) * 99];
  const inside = (x: number, y: number, z: number) => {
    if (y > 241) return false;
    const r = skull(pi / 2, y)[0], q = x / r;
    if (abs(q) >= 1) return false;
    const a = Math.asin(q);
    return z > -20 ? z < skull(a, y)[2] : z > skull(pi - a, y)[2];
  };
  // Measure the skull once on a coarse grid. Every lock then sits on bone instead of a guess.
  const NU = 18, NV = 20, reach = new Float32Array((NU + 1) * (NV + 1)), PSI = 1.36, T0 = -.2, T1 = pi + 1;
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const [x, y, z] = ray(mix(-PSI, PSI, i / NU), mix(T0, T1, j / NV));
    let lo = .7, hi = 1.4;
    for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; if (inside(x * m, 151 + y * m, -20 + z * m)) lo = m; else hi = m; }
    reach[j * (NU + 1) + i] = hi;
  }
  const crown = (psi: number, theta: number, rise: number): Point => {
    const u = limit((psi + PSI) / 2 / PSI) * NU, v = limit((theta - T0) / (T1 - T0)) * NV, i = min(NU - 1, Math.floor(u)), j = min(NV - 1, Math.floor(v)), o = j * (NU + 1) + i;
    const k = mix(mix(reach[o], reach[o + 1], u - i), mix(reach[o + NU + 1], reach[o + NU + 2], u - i), v - j) + rise / 90, [x, y, z] = ray(psi, theta);
    return [x * k, 151 + y * k, -20 + z * k];
  };
  const start = (psi: number) => .50 + .10 * bell((abs(psi) - .62) / .2) - .52 * ease(abs(psi), .86, 1.10);
  const finish = (psi: number) => pi + .92 - .55 * ease(abs(psi), .85, 1.3);
  const volume = (psi: number, t: number) => 1 + 9 * bell((t - .17) / .15) * bell((psi - .12) / .62) + 5 * sin(pi * min(1, t)) * (1 - .4 * abs(psi));
  pen.patch(Hair, 46, 30, (u, v) => { const psi = mix(-1.34, 1.34, u); return crown(psi, mix(start(psi) + .12, finish(psi), v), volume(psi, v) - 1.6 + .8 * sin(u * 120)); }, 60);
  for (let i = 0; i < 46; i++) {
    const f = (i + .5) / 46, psi = mix(-1.30, 1.30, f), seed = sin(i * 47.3) * .5 + .5;
    const pts: Point[] = [];
    for (let k = 0; k <= 9; k++) {
      const t = (k / 9) * (.80 + .20 * seed);
      pts.push(crown(psi * (1 - .10 * sin(pi * t)) + .20 * bell((t - .22) / .2) * (1 - .6 * abs(psi)) + .04 * sin(5.5 * t + seed * 5 + psi * 2), mix(start(psi) - .03 + .06 * seed, finish(psi), t), volume(psi, t) - 3.4 * bell(t / .05) + 1.6 * seed + 1.5 * sin(7 * t + seed * 6)));
    }
    pen.stroke(Hair, pts, 4.7 - 1.0 * abs(psi), 3.1, .36, [0, .5, 1], 4, 11);
  }
  for (const s of both) {
    // Sideburn, silver brow and a full moustache with a lifted end.
    for (let k = 0; k < 4; k++) pen.stroke(Hair, [0, .33, .66, 1].map((t): Point => {
      const p = surface(75 - k * 2.2 - 2 * t, 162 - k * 2 - (44 - k * 6) * t, 1.5); return [s * (abs(p[0]) + 1.8), p[1], min(p[2], 32 - k * -4) - 4];
    }), 3.6, 2.2, .5, [s, 0, .3], 3, 10);
    for (let k = 0; k < 4; k++) pen.stroke(Brow, Array.from({ length: 8 }, (_, i): Point => {
      const t = i / 7, p = surface(span - 18 + 41 * t, 149.5 + 5.6 * sin(pi * min(1, t * .9 + .06)) - 3 * t * t + (k - 1.5) * 1.5 * (1 - .55 * t) + (s < 0 ? 1.2 : 0), 1.7);
      return [p[0] * s, p[1], p[2]];
    }), 1.9, 1.7, .45, [0, 0, 1], 3, 14);
    for (let k = 0; k < 11; k++) {
      const f = k / 10;
      pen.stroke(Hair, Array.from({ length: 6 }, (_, i): Point => {
        const t = i / 5, x = mix(.8 + 15 * f, 5 + 31 * f, t ** .85), y = mix(86.5 - 1.5 * f, 74.5 - 4.5 * f * f, t ** 1.15);
        const p = surface(x, y, 1.6 + 3.3 * sin(pi * min(1, t * .8 + .12)));
        return [p[0] * s, p[1], p[2]];
      }), 2.3, 2.0, .34, [0, 0, 1], 3, 10);
    }
    // Upper lashes and the lines a long habit of smiling leaves.
    pen.stroke(Lash, Array.from({ length: 9 }, (_, i): Point => { const t = i / 8, p = surface(span + 31 * (t - .5), 131.2 + 3.3 * sin(pi * t) - .8 * t, 1.75); return [p[0] * s, p[1], p[2]]; }), .85, .8, .5, [0, 0, 1], 1, 12);
    for (let k = 0; k < 2; k++) pen.stroke(Shade, [0, .5, 1].map((t): Point => {
      const p = surface(span + 19 + 9 * t, 131 + (k - .5) * 4.6 * (.5 + t), -.05); return [p[0] * s, p[1], p[2]];
    }), .26, .24, .6);
  }
  const smile = (x: number, y: number, z: number, kind: number, out: Vector3) => {
    const w = abs(x), front = ease(z, 20, 55), s = sign(x);
    if (z > 40 && kind !== Brow) y += .68 * (y - 131.6) * bell((w - span) / 19) * bell((y - 131.6) / 7);
    if (kind === Skin || kind === Shade) {
      y += front * 5.8 * bell((w - 25) / 9) * bell((y - 71) / 9);
      x += s * front * 2.6 * bell((w - 22) / 9) * bell((y - 71) / 8);
      z += front * (4.4 * bell((w - 41) / 13) * bell((y - 104) / 12) - 2.0 * bell((w - 25 - (98 - y) * .5) / 3.4) * bell((y - 86) / 11));
    }
    out.set(x, y - (pen.stretch - 1) * max(0, 138 - y), z < 0 ? z * .82 : z).multiplyScalar(.001);
  };
  const count = pen.kind.length, at = new Float32Array(count * 3), home = new Float32Array(count * 4), aux = new Float32Array(count * 4), uv = new Float32Array(count * 2), p = V();
  for (let i = 0; i < count; i++) {
    const x = pen.raw[i * 3], y = pen.raw[i * 3 + 1], z = pen.raw[i * 3 + 2], kind = pen.kind[i];
    smile(x, y, z, kind, p);
    p.toArray(at, i * 3);
    const jaw = ease(z, 0, 45) * ease(y, 71.2, 69.6) * (.35 + .65 * bell(x / 24)) * (kind === Skin || kind === Shade ? 1 : 0);
    if (kind === Inlay) home.set([x - sign(x) * span, (y - 131.6) * 1.6, z, 0], i * 4);
    else home.set([x, y, z, jaw], i * 4);
    aux.set([kind === Skin ? FLESH : kind === Hair || kind === Brow ? SILVER : kind === Inlay ? EYE : LINE, pen.grain[i * 3 + 2], 1, 0], i * 4);
    uv.set([pen.grain[i * 3], pen.grain[i * 3 + 1]], i * 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setAttribute('home', new Float32BufferAttribute(home, 4));
  g.setAttribute('aux', new Float32BufferAttribute(aux, 4));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(pen.faces);
  g.computeVertexNormals();
  exposure(g);
  const face = { talk: { value: 0 }, lid: { value: 0 }, gaze: { value: new Vector2() } };
  lay(parent, g, light.solid({ HEAD: 1 }, face), 20, []);
  // His glow comes from one smooth form, so the locks stay crisp inside it.
  const glowing = new Cut(false);
  glowing.loft(FLESH, 30, 18, (v, o) => { o.set(0, 0, 0); return [0, v]; }, 0, (q, a, v) => {
    const y = mix(18, 243, v), k = skull(a, MathUtils.clamp(y, 28, 240)), hair = 6 * ease(y, 150, 190);
    q.set(k[0] + sin(a) * hair, k[1] - (pen.stretch - 1) * max(0, 138 - k[1]) + (y > 240 ? 5 : 0), (k[2] < 0 ? k[2] * .82 : k[2]) + cos(a) * hair).multiplyScalar(.001);
  });
  const shell = new Mesh(glowing.build(), light.solid().aura);
  shell.renderOrder = 22; shell.frustumCulled = false;
  parent.add(shell);
  return face;
}

// ------------------------------------------------------------------ the chair

function chair(parent: Group, m: Solid) {
  const c = new Cut();
  for (const s of both) {
    c.wire(FRAME, .0125, [[s * .193, .452, -.245], [s * .195, .452, -.1], [s * .195, .455, .08], [s * .192, .44, .168], [s * .182, .385, .222], [s * .166, .27, .262], [s * .15, .16, .302], [s * .141, .104, .335], [s * .137, .088, .375], [s * .136, .086, .47]], 44, 8);
    c.wire(GILT, .0016, [[s * .2065, .454, -.24], [s * .209, .455, .07], [s * .204, .437, .172], [s * .192, .38, .232], [s * .176, .27, .272], [s * .159, .16, .312], [s * .150, .10, .345], [s * .148, .088, .47]], 50, 5);
    c.wire(FRAME, .011, [[s * .193, .446, -.238], [s * .197, .58, -.254], [s * .199, .70, -.268], [s * .196, .85, -.292]], 14, 8);
    c.wire(FRAME, .0098, [[s * .15, .305, AXLE], [s * .178, .37, -.085], [s * .193, .446, -.05]], 12, 8);
    c.wire(FRAME, .0092, [[s * .166, .27, .262], [s * .196, .238, .262], [s * .232, .222, .25]], 12, 8);
    // Caster: stem, fork and a small spoked wheel.
    c.wire(GILT, .010, [[s * .235, .195, .25], [s * .235, .236, .25]], 4, 12);
    for (const k of both) c.wire(FRAME, .0052, [[s * .235 + k * .005, .19, .25], [s * .235 + k * .019, .175, .246], [s * .235 + k * .022, .11, .231], [s * .235 + k * .021, .058, .222]], 10, 6);
    for (const [r, w, kind] of [[.0525, .0052, FRAME], [.0445, .0017, GILT], [.013, .003, GILT]] as const)
      c.wire(kind, w, t => [s * .235, .058 + cos(2 * pi * t) * r, .222 + sin(2 * pi * t) * r], 32, 7);
    for (let i = 0; i < 9; i++) { const a = i / 9 * 2 * pi; c.wire(GILT, .0011, [[s * .235, .058 + cos(a) * .013, .222 + sin(a) * .013], [s * .235, .058 + cos(a) * .0445, .222 + sin(a) * .0445]], 2, 4); }
  }
  c.wire(FRAME, .015, [[-.225, WHEEL, AXLE], [.225, WHEEL, AXLE]], 3, 14);
  // Footplate, shaped like the lip of a stage.
  c.loft(FRAME, 40, 6, (v, o) => { o.set(0, mix(.088, .098, v), .425); const r = v === 0 || v === 1 ? .94 : 1; return [.150 * r, .108 * r]; }, 0, (p, a) => { if (cos(a) < 0) p.z = mix(p.z, .345, .7); });
  c.wire(GILT, .0021, t => { const a = (t - .5) * pi * 1.05; return [sin(a) * .152, .098, .425 + cos(a) * .110]; }, 34, 6);
  // Cushion and the curved back from which the theatre unfolds.
  c.loft(PAD, 34, 12, (v, o, side, front) => { o.set(0, .482, mix(-.245, .172, v)); side.set(1, 0, 0); front.set(0, 1, 0); const e = max(.03, sqrt(1 - abs(2 * v - 1) ** 9)); return [.187 * (.93 + .07 * e), .025 * e]; }, 0,
    (p) => { p.x = sign(p.x) * .187 * abs(p.x / .187) ** .4; });
  const back = (u: number, v: number, out: number) => { const a = pi + (u - .5) * 2.05, y = mix(.51, .86 + .045 * cos((u - .5) * pi), v); return V(sin(a) * (.205 + out), y, -.118 - (y - .51) * .13 + cos(a) * (.150 + out)); };
  for (const o of [0, .012]) c.grid(PAD, 30, 12, (u, v) => back(u, v, o));
  for (let i = 0; i < 4; i++) c.wire(i === 3 ? FRAME : GILT, i === 3 ? .0075 : .0013, t => back(t, .25 * (i + 1), .013).toArray(), 36, i === 3 ? 9 : 5);
  lay(parent, c.build(), m, 10, []);

  // Each wheel is a rose window in three rings. The rings can turn against one another.
  const outer = new Cut(), rose = new Cut(), hub = new Cut();
  const circle = (g: Cut, kind: number, r: number, w: number, x = 0, sides = 5) => g.wire(kind, w, t => [x, cos(2 * pi * t) * r, sin(2 * pi * t) * r], 64, sides);
  outer.turned(FRAME, [[.279, -.0085], [.289, -.0115], [.299, -.0095], [.3042, -.004], [.305, 0], [.3042, .004], [.299, .0095], [.289, .0115], [.279, .0085], [.277, 0], [.279, -.0085]], 60);
  circle(outer, GILT, .3015, .0014, .0085, 5);
  circle(outer, GILT, RIM, .0062, RIM_OUT, 9);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * pi + .2, y = cos(a), z = sin(a); outer.wire(GILT, .003, [[.004, y * .28, z * .28], [RIM_OUT, y * RIM, z * RIM]], 2, 7); }
  circle(outer, GILT, .240, .0018, .004);
  for (let i = 0; i < 40; i++) { const a = i / 40 * 2 * pi, y = cos(a), z = sin(a); outer.wire(GILT, .0009, [[.003, y * .240, z * .240], [0, y * .279, z * .279]], 1, 3); }
  // Tracery: pointed arches, each springing from the next but one.
  circle(rose, GILT, .232, .0016, .008); circle(rose, GILT, .142, .0019, .008);
  for (let i = 0; i < 16; i++) for (const k of both) {
    const a = i / 16 * 2 * pi, w = 2 * pi / 16;
    rose.wire(k > 0 ? GILT : FRAME, k > 0 ? .0014 : .0016, t => { const q = a + k * w * (1 - sqrt(max(0, 1 - t * t))) * 1.0 - k * w * .5, r = mix(.142, .232, t); return [.008, cos(q) * r, sin(q) * r]; }, 9, 4);
  }
  circle(hub, GILT, .134, .0016, .013); circle(hub, GILT, .064, .0018, .017);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * 2 * pi, w = 2 * pi / 12;
    hub.wire(GILT, .0015, t => { const r = .064 + .066 * sin(pi * t), q = a + (t - .5) * w * .98; return [.015, cos(q) * r, sin(q) * r]; }, 11, 4);
    hub.wire(FRAME, .0015, [[.017, cos(a) * .024, sin(a) * .024], [.017, cos(a) * .064, sin(a) * .064]], 2, 5);
  }
  hub.turned(GILT, [[.001, .046], [.007, .0455], [.013, .042], [.016, .034], [.0165, .026], [.025, .023], [.026, .018], [.018, .014], [.016, -.02]], 28);
  const parts = [outer.build(), rose.build(), hub.build()];
  const wheels = both.map(s => {
    const axle = new Group(), flip = new Group();
    axle.position.set(s * TRACK, WHEEL + .001, AXLE);
    axle.rotation.z = s * CAMBER;
    flip.rotation.y = s < 0 ? pi : 0;
    axle.add(flip);
    parent.add(axle);
    const rings = parts.map(g => { const spin = new Group(); lay(spin, g, m, 10, []); flip.add(spin); return spin; });
    return { side: s, rings };
  });
  return wheels;
}

// ------------------------------------------------------------------ the theatre

const TIERS = 6, SWEEP = 1.86, SEATS = [11, 13, 15, 17, 19];
const RADII = [.262, .309, .356, .403, .450, .497, .560], STEP = .031;
/** Shared by the guests on the CPU and the tiers on the GPU. Folded, the tiers stand behind the chair back. */
const house = { centre: V(0, 1.0, -.205), tilt: 1.12, open: new Float32Array(TIERS), turn: new Float32Array(TIERS), curl: 0 };
function seat(phi: number, r: number, n: number, tier: number, out: Vector3, h: typeof house) {
  const o = h.open[tier], a = phi * mix(.05, 1, o) + h.turn[tier] * o, k = mix(.19, r, o), m = n * o;
  const c = cos(a), x = k * sin(a), u = k * c * (c > 0 ? 1.24 : .9), s = sin(h.tilt), q = cos(h.tilt);
  return out.set(x, h.centre.y + u * s + m * q, h.centre.z - u * q + m * s + h.curl * x * x);
}

function theatre(parent: Group, shared: Lighting['shared']) {
  const h = { ...house, open: new Float32Array(TIERS), turn: new Float32Array(TIERS) };
  const at: number[] = [], data: number[] = [], index: number[] = [];
  const strip = (tier: number, type: number, cols: number, rows: number, draw: (v: number) => [r: number, n: number], tube = 0) => {
    const start = at.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const v = j / rows, [r, n] = draw(v);
      at.push(mix(-SWEEP, SWEEP, i / cols), r + tube * cos(v * 2 * pi), n + tube * sin(v * 2 * pi));
      data.push(tier, v, type, SEATS[min(tier, 4)]);
      if (i < cols && j < rows) { const a = start + j * (cols + 1) + i, b = a + cols + 1; index.push(a, a + 1, b + 1, a, b + 1, b); }
    }
  };
  for (let i = 0; i < 5; i++) {
    strip(i, 0, 72, 1, v => [mix(RADII[i], RADII[i + 1], v), i * STEP]);
    strip(i, 1, 72, 1, v => [RADII[i + 1], mix(i, i + 1, v) * STEP]);
    strip(i, 2, 84, 3, () => [RADII[i], i * STEP], i ? .0016 : .0026);
  }
  strip(5, 2, 84, 3, () => [RADII[5], 5 * STEP], .0022);
  strip(5, 3, 110, 1, v => [mix(RADII[5], RADII[6], v), 5 * STEP + .012 * v]);
  strip(5, 2, 96, 3, () => [RADII[6], 5 * STEP + .012], .0020);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setAttribute('aux', new Float32BufferAttribute(data, 4));
  g.setIndex(index);
  const uniforms = { ...shared, open: { value: h.open }, turn: { value: h.turn }, centre: { value: h.centre }, tilt: { value: h.tilt }, curl: { value: 0 },
    level: { value: 1 }, wave: { value: 0 }, face: { value: V() } };
  const mesh = new Mesh(g, new ShaderMaterial({
    uniforms, side: DoubleSide, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: `
      uniform mat4 toRig; uniform float open[${TIERS}], turn[${TIERS}], tilt, curl; uniform vec3 centre;
      attribute vec4 aux; varying vec4 vAux; varying vec3 vRig; varying float vPhi, vOpen;
      void main(){
        int t = int(aux.x+.5);
        float o = open[t], a = position.x*mix(.05,1.,o)+turn[t]*o, k = mix(.19,position.y,o), m = position.z*o;
        float c = cos(a), x = k*sin(a), u = k*c*(c > 0. ? 1.24 : .9), s = sin(tilt), q = cos(tilt);
        vec3 p = vec3(x, centre.y+u*s+m*q, centre.z-u*q+m*s+curl*x*x);
        vRig = (toRig*modelMatrix*vec4(p,1.)).xyz; vAux = aux; vPhi = position.x; vOpen = o;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform float clock, dusk, voice, wait, yes, level, wave; uniform vec3 face;
      varying vec4 vAux; varying vec3 vRig; varying float vPhi, vOpen;
      float line(float d, float w){ float f = fwidth(d); return 1.-smoothstep(w,w+max(f*1.3,.0001),abs(d)); }
      void main(){
        float t = vAux.x, v = vAux.y, type = vAux.z, w = vPhi/${SWEEP.toFixed(2)};
        vec3 gold = vec3(1.,.58,.24), ivory = vec3(1.,.86,.62), dusky = vec3(.040,.060,.165), haze = vec3(.15,.23,.62);
        // Sound leaves the stage and crosses one tier at a time.
        float swell = exp(-pow(fract((t+.5*v)/6.5-wave)-.5,2.)*70.);
        float aw = fwidth(w)*3.5, aisle = 1.-smoothstep(.035,.035+aw*1.3,abs(fract(w*3.5+.5)-.5));
        vec3 c; float a;
        if (type < .5) {
          float s = fract((w*.5+.5)*vAux.w)-.5;
          // Benches, with a fine division between one place and the next.
          float bench = line(v-.52,.018)*(1.-aisle), place = line(abs(s)-.5,.022)*step(.52,v);
          c = dusky*(.55+1.1*v)+haze*(.03+.13*v*v)+gold*(bench*.30+place*.24+.13*swell);
          c += ivory*aisle*.42*(1.-smoothstep(.14,.14+fwidth(v)*5.,abs(fract(v*4.)-.5)));
          c += vec3(1.,.42,.13)*.11*exp(-v*5.);
          a = .40+.12*v;
        } else if (type < 1.5) {
          c = mix(vec3(.30,.090,.030),dusky*.6,smoothstep(0.,.9,v))*(1.+1.9*swell*voice)+gold*.10*exp(-v*7.);
          a = .60;
        } else if (type < 2.5) {
          float run = pow(.5+.5*cos(w*7.-clock*(.32+.05*t)+t*1.7),10.);
          c = gold*(.62+.55*run)+ivory*(.12+.35*run+.9*swell*voice);
          a = .9;
        } else {
          // The arcade along the top of the house.
          float x = (fract((w*.5+.5)*37.)-.5), y = v*1.12;
          float d = y < .56 ? abs(x)-.31 : length(vec2(x,(y-.56)*.92))-.31;
          d = max(d,.10-y);
          float edge = line(d-.02,.026), stone = smoothstep(0.,.03,d);
          c = mix(vec3(.012,.014,.045),vec3(.19,.062,.028)*(.45+.75*v),stone)+ivory*edge*.60;
          c += vec3(1.,.44,.12)*(1.-stone)*.85*exp(-y*2.6)*(1.+voice);
          a = mix(.42,.66,stone);
        }
        c = mix(c,c*vec3(.55,.52,.60),wait*.75);
        c += vec3(.10,.85,.50)*yes*swell*(type > 1.5 ? .7 : .22);
        // Leave a quiet place behind his face.
        float quiet = mix(.42,1.,smoothstep(.10,.25,length((vRig.xy-face.xy)*vec2(1.,.85))));
        c += gold*smoothstep(.985,.992,abs(w))*.9;
        float show = smoothstep(.02,.5,vOpen)*level;
        c *= quiet*show; a *= show;
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb*mix(a,show,.25),a);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  parent.add(mesh);
  return { h, uniforms, mesh };
}

/** The guests: slender flames that sit, sway, stand and travel. */
function audience(parent: Group, h: typeof house, shared: Lighting['shared']) {
  const places: { tier: number; phi: number; r: number; n: number; seed: number }[] = [];
  SEATS.forEach((count, tier) => {
    for (let i = 0; i < count; i++) {
      const w = ((i + .5) / count) * 2 - 1, seed = abs(sin(tier * 71.3 + i * 12.9) * 43758.5) % 1;
      if (abs(((w * 3.5 + .5) % 1 + 1) % 1 - .5) < .07 || seed < .10) continue;
      places.push({ tier, phi: w * SWEEP, r: RADII[tier] + .021, n: tier * STEP + .009, seed });
    }
  });
  // The one who comes forward sits on the second tier, beside his offering hand.
  let chosen = 0;
  places.forEach((p, i) => { if (abs(p.phi - 1.0) + 2 * abs(p.tier - 1) < abs(places[chosen].phi - 1.0) + 2 * abs(places[chosen].tier - 1)) chosen = i; });
  const count = places.length, tint = new Color(), warm = new Color(1.25, .82, .44), amber = new Color(TONE.amber).multiplyScalar(1.3), mint = new Color(TONE.mint).multiplyScalar(1.15);
  const body = new InstancedMesh(new LatheGeometry([[0, -.0085], [.0036, -.0078], [.0052, -.004], [.0047, .0005], [.0028, .0058], [.0012, .0098], [0, .0125]].map(([x, y]) => new Vector2(x, y)), 10), new ShaderMaterial({
    transparent: true,
    vertexShader: `varying vec3 c; varying float f; void main(){ c = instanceColor; vec4 p = modelViewMatrix*instanceMatrix*vec4(position,1.);
      f = abs(dot(normalize(mat3(modelViewMatrix*instanceMatrix)*normal),normalize(p.xyz))); gl_Position = projectionMatrix*p; }`,
    fragmentShader: `varying vec3 c; varying float f; void main(){ gl_FragColor = vec4(mix(c,vec3(1.,.95,.84)*max(c.r,c.g),.35+.5*f),1.);
      #include <colorspace_fragment>
    }`,
  }), count);
  body.setColorAt(0, tint);
  body.instanceMatrix.setUsage(DynamicDrawUsage); body.instanceColor!.setUsage(DynamicDrawUsage);
  body.frustumCulled = false;
  body.renderOrder = 4;
  const g = new BufferGeometry(), where = new Float32BufferAttribute(new Float32Array(count * 3), 3), hue = new Float32BufferAttribute(new Float32Array(count * 4), 4);
  where.setUsage(DynamicDrawUsage); hue.setUsage(DynamicDrawUsage);
  g.setAttribute('position', where); g.setAttribute('hue', hue);
  const size = { value: new Vector2() };
  const halo = new Points(g, new ShaderMaterial({
    uniforms: { ...shared, size }, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `attribute vec4 hue; varying vec3 c; uniform vec2 size; void main(){ c = hue.rgb; vec4 p = modelViewMatrix*vec4(position,1.);
      gl_Position = projectionMatrix*p; gl_PointSize = min(200.,hue.a*size.y*projectionMatrix[1][1]*length(modelViewMatrix[0].xyz)/(-2.*p.z)); }`,
    fragmentShader: `varying vec3 c; void main(){ vec2 q = gl_PointCoord-.5; float d = dot(q,q); if (d > .25) discard;
      gl_FragColor = vec4(c*(.62*exp(-d*70.)+.26*exp(-d*17.))*smoothstep(.25,.12,d),1.);
      #include <colorspace_fragment>
    }`,
  }));
  halo.onBeforeRender = r => { r.getDrawingBufferSize(size.value); };
  halo.frustumCulled = false;
  halo.renderOrder = 5;
  parent.add(body, halo);
  const p = V(), q = V(), d = new Object3D(), lean = new Quaternion().setFromAxisAngle(V(1), .42), hub = V();
  return {
    count,
    update(s: { t: number; settle: number; hold: number; palm: Vector3; hush: number; wait: number; yes: number; voice: number; wave: number; night: number; quiet: Vector3 }) {
      for (let i = 0; i < count; i++) {
        const a = places[i], o = h.open[a.tier], one = i === chosen;
        // On arrival each light leaves a wheel hub and climbs to its own place.
        const here = ease(s.settle * 1.5 - a.seed * .5);
        const swell = bell(((((a.tier + .5) / 6.5 - s.wave) % 1 + 1) % 1 - .5) * 8.4);
        const stand = .013 * s.yes * swell + .007 * s.voice * swell;
        seat(a.phi, a.r, a.n + stand + .0016 * sin(s.t * 1.3 + a.seed * 40), a.tier, p, h);
        if (here < 1) {
          const side = a.phi < 0 ? -1 : 1, turn = here * 5 + a.seed * 6;
          hub.set(side * (TRACK + .03), WHEEL + .10 * sin(turn), AXLE + .10 * cos(turn));
          p.lerp(hub, 1 - here);
          p.x += side * .10 * sin(pi * here);
        }
        const k = one ? s.hold : 0;
        if (k > 0) {
          q.copy(s.palm); q.y += .055 + .007 * sin(s.t * 1.7);
          p.lerp(q, k); p.y += .07 * sin(pi * k); p.x += .05 * sin(pi * k); p.z += .10 * sin(pi * k);
        }
        const near = mix(.45, 1, ease(Math.hypot(p.x - s.quiet.x, (p.y - s.quiet.y) * .85), .10, .22));
        const flicker = .82 + .18 * sin(s.t * (1.1 + a.seed) + a.seed * 50);
        const level = one && k > .02 ? mix(1, 1.25, k) : near * flicker * (1 - .45 * s.hush) * (1 - .62 * s.wait) * (1 + .7 * s.voice * swell);
        tint.copy(warm).lerp(mint, one ? s.yes : s.yes * (.25 + .75 * swell));
        if (one) tint.lerp(amber, s.wait);
        tint.multiplyScalar(level);
        const show = one ? max(ease(o, .3, .8), k) : ease(o, .3, .8) * min(1, here * 8);
        d.position.copy(p);
        d.quaternion.copy(lean).slerp(q0, k);
        d.scale.setScalar(max(.0001, show * (.82 + .3 * a.seed) * (1 + (1.05 + .9 * s.wait) * k)));
        d.updateMatrix();
        body.setMatrixAt(i, d.matrix); body.setColorAt(i, tint);
        where.setXYZ(i, p.x, p.y, p.z);
        const g = show * (one ? mix(.34, .85, k) : .34);
        hue.setXYZW(i, tint.r * g, tint.g * g * .62, tint.b * g * .34, .075 + .17 * k);
      }
      body.instanceMatrix.needsUpdate = body.instanceColor!.needsUpdate = where.needsUpdate = hue.needsUpdate = true;
    },
  };
}
const q0 = new Quaternion();

interface Ray { from: Vector3; to: Vector3; near: number; far: number; power: number }
/** Shafts of light keep their full width to the viewer, so none of them collapses into a line. */
function beams(rays: Ray[], shared: Lighting['shared'], level: { value: number }) {
  const from: number[] = [], to: number[] = [], span: number[] = [], index: number[] = [];
  rays.forEach((ray, i) => {
    for (let j = 0; j <= 8; j++) for (const side of [-1, 1]) {
      from.push(...ray.from.toArray(), i); to.push(...ray.to.toArray(), ray.power); span.push(side, j / 8, ray.near, ray.far);
      const a = i * 18 + j * 2 + (side + 1) / 2;
      if (j < 8 && side < 0) index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array(from.length / 4 * 3), 3));
  g.setAttribute('from', new Float32BufferAttribute(from, 4)); g.setAttribute('to', new Float32BufferAttribute(to, 4)); g.setAttribute('span', new Float32BufferAttribute(span, 4));
  g.setIndex(index);
  const mesh = new Mesh(g, new ShaderMaterial({
    uniforms: { ...shared, level }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: `attribute vec4 from, to, span; varying vec4 s; varying float seed, power;
      void main(){
        vec4 a = modelViewMatrix*vec4(from.xyz,1.), b = modelViewMatrix*vec4(to.xyz,1.);
        vec2 d = normalize(b.xy-a.xy+vec2(1e-5)); vec4 p = mix(a,b,span.y);
        p.xy += vec2(-d.y,d.x)*span.x*mix(span.z,span.w,span.y)*length(modelViewMatrix[0].xyz);
        s = span; seed = from.w; power = to.w; gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: `uniform float clock, level, wait, yes, voice, dusk; varying vec4 s; varying float seed, power;
      void main(){
        vec3 gold = mix(mix(vec3(1.,.55,.22),vec3(1.,.50,.08),wait),vec3(.18,.95,.60),yes);
        float x = s.x, breathe = .68+.32*sin(clock*.6+seed*1.9);
        float dust = .78+.22*sin(x*8.+seed*3.+clock*.23)*sin(s.y*17.-clock*.5+seed);
        gl_FragColor = vec4(gold*pow(max(0.,1.-x*x),2.)*(power > .3 ? smoothstep(0.,.22,s.y)*smoothstep(1.,.72,s.y)*.55 : pow(1.-s.y,1.4)*smoothstep(0.,.03,s.y))*power*breathe*dust*level*(1.+voice)*(.75+.5*dusk),1.);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 31;
  return mesh;
}

/** Floor markings and footlights, with the shafts that carry the projection. */
function stage(root: Group, shared: Lighting['shared']) {
  const at: number[] = [], data: number[] = [], index: number[] = [];
  const add = (type: number, cols: number, rows: number, seed: number, draw: Draw) => {
    const start = at.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      draw(i / cols, j / rows).toArray(at, at.length); data.push(i / cols, j / rows, type, seed);
      if (i < cols && j < rows) { const a = start + j * (cols + 1) + i, b = a + cols + 1; index.push(a, a + 1, b + 1, a, b + 1, b); }
    }
  };
  add(0, 96, 1, 0, (u, v) => V(sin(u * 2 * pi) * mix(.30, .585, v), .006, cos(u * 2 * pi) * mix(.30, .585, v)));
  const rays: Ray[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * .36, x = sin(a) * .56, z = cos(a) * .56;
    rays.push({ from: V(x, .012, z), to: V(x * .45, 1.12, z * .1), near: .012, far: .15, power: .15 });
    add(2, 14, 1, i, (u, v) => V(x + sin(u * 2 * pi) * .011 * v, .010, z + cos(u * 2 * pi) * .011 * v));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3)); g.setAttribute('aux', new Float32BufferAttribute(data, 4)); g.setIndex(index);
  const own = { level: { value: 1 }, foot: { value: 1 } };
  root.add(beams(rays, shared, own.level));
  const mesh = new Mesh(g, new ShaderMaterial({
    uniforms: { ...shared, ...own }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: 'attribute vec4 aux; varying vec4 a; void main(){ a = aux; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float clock, foot, wait, yes; varying vec4 a;
      float line(float d,float w){ float f=fwidth(d); return 1.-smoothstep(w,w+f*1.4,abs(d)); }
      void main(){
        vec3 gold = mix(mix(vec3(1.,.55,.22),vec3(1.,.50,.08),wait),vec3(.18,.95,.60),yes); float c = 0.;
        if (a.z < .5) {
          float ring = line(a.y-.985,.012)*1.0+line(a.y-.72,.006)*.35+line(a.y-.40,.006)*.22;
          float tick = line(fract(a.x*72.)-.5,.05)*step(.76,a.y)*step(a.y,.93)*.26;
          float run = pow(.5+.5*cos((a.x-clock*.03)*12.566),18.);
          c = (ring*(.42+.9*run)+tick+.05*a.y*a.y)*foot;
        } else c = (1.-a.y*a.y)*1.25*foot;
        gl_FragColor = vec4(gold*c,1.);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = 30;
  root.add(mesh);
  return own;
}

// ------------------------------------------------------------------ performance

export function create(): Candidate {
  const light = lighting(), { shared } = light;
  const root = new Group(), figure = new Group(), torso = new Group(), head = new Group(), lap = new Group();
  root.add(figure);
  figure.add(torso, lap);
  torso.position.copy(HIP);
  torso.add(head);
  head.position.set(0, .540, .006);
  head.scale.setScalar(1.05);
  const cloth = light.solid(), jacket = new Cut(), legs = new Cut();
  const wheels = chair(figure, light.solid());
  tailoring(jacket, legs);
  lay(torso, jacket.build(), cloth, 20, ['depth', 'skin', 'aura']);
  lay(lap, legs.build(), cloth, 20, ['depth', 'skin', 'aura']);
  const face = portrait(head, light);
  const right = arm(figure, -1, light, cloth), left = arm(figure, 1, light, cloth);
  const bowl = theatre(figure, shared), guests = audience(figure, bowl.h, shared), floor = stage(root, shared);
  const project = () => { shared.toRig.value.copy(root.matrixWorld).invert(); };
  figure.traverse(node => { if (node instanceof Mesh && !(node instanceof InstancedMesh)) node.onBeforeRender = project; });
  // When he is away, one light stays on the stage to keep his place.
  const keeper = new Group(), flame = glow(TONE.light, .34, .9), spark = glow(TONE.lightHot, .085, 1);
  keeper.add(flame, spark);
  keeper.position.set(0, .30, 0);
  root.add(keeper);
  const held = glow(TONE.light, .30, 0);
  held.renderOrder = 40;
  figure.add(held);

  // A follow spot comes down from the arcade when something waits in his hand.
  const spotLevel = { value: 0 }, spot = beams([{ from: V(), to: V(), near: .010, far: .085, power: .62 }], shared, spotLevel), spotFrom = V();
  figure.add(spot);
  const spotStart = spot.geometry.getAttribute('from'), spotEnd = spot.geometry.getAttribute('to');

  const heading = new Follow(.40, .2), rate = new Follow(0, .12), carry = new Follow(1, .24), leaving = new Follow(0, .3), drift = new Follow(0, .3);
  const opening = Array.from({ length: TIERS }, (_, i) => new Follow(1, .13 + .035 * i));
  const gold = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const wrist = V(), along = V(), palm = V(), pole = V(), shoulder = V(), radial = V(), tangent = V(), cup = V(), look = V();
  let distance = 0, last = .40, first = true, wave = 0, stroke = 0;

  type Pose = { wrist: Vector3; along: Vector3; palm: Vector3; pole: Vector3; open: number; grip: number };
  const P = (w: number[], a: number[], p: number[], o: number[], open: number, grip = 0): Pose => ({ wrist: V(...w), along: V(...a), palm: V(...p), pole: V(...o), open, grip });
  // Left hand, in chair space.
  const L = {
    host: P([.262, .790, .130], [.40, .16, .90], [-.18, .98, -.12], [.8, -.9, -.6], .55),
    knee: P([.150, .702, .100], [-.12, -.10, .98], [.05, -.99, -.10], [.8, -.5, -.5], .12),
    chin: P([.082, 1.005, .070], [-.42, .80, -.42], [-.45, .25, -.86], [.55, -1, .25], 0, .45),
    speak: P([.330, .880, .120], [.62, .34, .70], [-.40, .80, .42], [.6, -.9, -.6], .95),
    offer: P([.232, .862, .252], [.22, .12, .97], [-.10, .99, -.10], [.8, -.9, -.5], .75),
    heart: P([.146, .862, .060], [-.90, .40, .05], [-.10, -.05, -1], [.7, -.8, -.4], .3),
  };
  // Right hand. It keeps the wheel unless the words need both.
  const R = {
    speak: P([-.318, .815, .115], [-.55, .22, .80], [.35, .88, .30], [-.6, -.9, -.6], .85),
    rest: P([-.150, .702, .095], [.14, -.10, .98], [-.05, -.99, -.10], [-.8, -.5, -.5], .12),
  };
  const sum = P([0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], 0);
  const clear = () => { sum.wrist.set(0, 0, 0); sum.along.set(0, 0, 0); sum.palm.set(0, 0, 0); sum.pole.set(0, 0, 0); sum.open = sum.grip = 0; };
  const mixIn = (p: Pose, k: number) => {
    sum.wrist.addScaledVector(p.wrist, k); sum.along.addScaledVector(p.along, k); sum.palm.addScaledVector(p.palm, k); sum.pole.addScaledVector(p.pole, k);
    sum.open += p.open * k; sum.grip += p.grip * k;
  };
  const rim: Pose = P([0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], 0, 1);
  function onRim(side: number, phi: number, lift: number) {
    radial.set(0, cos(phi), sin(phi)); tangent.set(0, -sin(phi), cos(phi));
    const x = side * (TRACK + RIM_OUT - RIM * cos(phi) * CAMBER);
    along.copy(radial).multiplyScalar(-1).addScaledVector(tangent, .34).setX(-side * .1).normalize();
    palm.set(-side, -.12, 0).addScaledVector(along, side * along.x).normalize();
    wrist.copy(radial).multiplyScalar(RIM + lift).add(pole.set(x + side * lift * .6, WHEEL, AXLE)).addScaledVector(along, -.084).addScaledVector(palm, -.0245);
    rim.wrist.copy(wrist); rim.along.copy(along); rim.palm.copy(palm); rim.pole.set(side * .62, -.2, -.66); rim.grip = lift > .01 ? .5 : .95;
    return rim;
  }

  return {
    root,
    update(f) {
      const w = f.weight, live = !f.reduced, t = live ? f.time : 0, dt = live && !first ? f.dt : 0;
      const wait = w['needs-you'], yes = w.approved, voice = live ? f.voice : .5 * w.speaking, beat = live ? f.beat : 0;
      const breath = live ? sin(t * 1.5) : 0;
      const away = limit(leaving.to(w.unbound > .5 ? 1.04 : 0, dt)), here = limit(f.presence) * (1 - away);
      root.visible = f.presence > .001;

      // Curtain. The chair is drawn first, then the man, then his house opens.
      const rise = ease(here, .04, .78);
      shared.drape.value = rise >= .999 ? 3 : -.02 + rise * .64;
      shared.clock.value = t; shared.dusk.value = f.night; shared.voice.value = voice; shared.wait.value = wait; shared.yes.value = yes;
      figure.visible = here > .02;

      // Steer into travel. A chair does not slide sideways.
      const tx = live ? f.travel.x : 0, tz = live ? f.travel.z : 0, speed = Math.hypot(tx, tz), steer = limit(speed * 3.2);
      const settled = mix(.40 + .02 * sin(t * .4), f.look.yaw * .8 + .06, w.listening) * (1 - .45 * w.speaking) * (1 - .35 * wait) + .10 * w.thinking;
      const yaw = heading.to(mix(settled, Math.atan2(tx, max(.12, tz + .16)), steer), dt);
      figure.rotation.y = yaw - .45 * (1 - ease(here, 0, .8));
      const veer = rate.to(f.dt > 0 && live && !first ? MathUtils.clamp((figure.rotation.y - last) / f.dt, -3, 3) : 0, dt);
      last = figure.rotation.y;
      distance += speed * dt * (tz < -.2 ? -1 : 1);
      stroke += dt * min(1.1, max(speed, abs(veer) * .3)) * 8.6;
      const push = limit(max(speed, abs(veer) * .25) * 2), effort = sin(stroke) * push, idleTurn = drift.to(w.thinking, dt);
      for (const { side, rings } of wheels) {
        const roll = (distance - side * TRACK * figure.rotation.y) / WHEEL * side;
        rings[0].rotation.x = roll;
        rings[1].rotation.x = -roll * .5 + side * (t * .10 + .16 * sin(t * .5) * idleTurn);
        rings[2].rotation.x = roll - side * t * .17;
      }

      // The house. Tiers open from the stage outwards and close in reverse.
      const h = bowl.h;
      for (let i = 0; i < TIERS; i++) {
        const cue = ease(here, .50 + .045 * i, .76 + .045 * i);
        h.open[i] = opening[i].to(cue * (1 - (.15 + .012 * i) * w.listening - .07 * steer) + .006 * sin(t * .8 - i * .7) * cue, dt);
        h.turn[i] = (i % 2 ? 1 : -1) * w.thinking * (.13 * sin(t * .55 + i * .5) + (live ? 0 : .10)) + .012 * sin(t * .37 + i);
      }
      h.curl = .95 * w.listening + .10 * wait + .03 * breath * w.idle;
      h.tilt = 1.12 + .20 * w.listening + .03 * w.speaking * sin(t * 1.1) - .10 * steer;
      wave = live ? (wave + f.dt * (.12 + .42 * w.speaking + .55 * yes)) % 1 : .5;
      Object.assign(bowl.uniforms.curl, { value: h.curl }); bowl.uniforms.tilt.value = h.tilt; bowl.uniforms.wave.value = wave;
      bowl.uniforms.level.value = (1 - .18 * w.listening) * ease(here, .45, .6);

      // Body.
      const nod = yes * beat;
      torso.rotation.set(-.02 + .008 * breath + .13 * w.listening + .10 * w.thinking + .05 * nod + .09 * wait + .10 * push + .05 * effort,
        (-.10 * w.idle - .06 * w.speaking + .08 * w.thinking) * (1 - steer) + .018 * sin(t * .5) + .05 * w.speaking * sin(t * 1.7),
        -.020 * w.idle + .03 * w.listening - .055 * w.thinking - .02 * wait - .04 * MathUtils.clamp(veer, -1, 1), 'YXZ');
      torso.position.y = HIP.y + .0015 * breath;
      torso.scale.set(1, 1 + .0025 * breath, 1 + .009 * breath);
      torso.updateMatrix();
      const guest = f.look.yaw, turn = MathUtils.clamp((guest - yaw) * .84 - torso.rotation.y * .8, -.95, .95) * (1 - .55 * w.thinking) + .16 * w.thinking;
      const pitch = f.look.pitch * .75 + .015 + .24 * w.thinking - .05 * w.speaking * (.3 + voice) + .30 * nod - torso.rotation.x * .6;
      head.rotation.set(pitch + .010 * breath, turn + .022 * sin(t * .66), -.045 * w.idle - .04 * w.speaking * sin(t * 1.3) + .15 * w.listening + .07 * w.thinking - .05 * yes - .05 * wait, 'YXZ');
      face.talk.value = limit(voice * 1.2);
      const cycle = (t + 1.3) % 4.7, blink = live ? bell((cycle - .12) / .055) + .9 * bell((cycle - 3.0) / .05) * Number(sin(t * .37) > .3) : 0;
      face.lid.value = limit(max(blink, .02 + .36 * w.thinking + .14 * yes - .05 * wait));
      face.gaze.value.set(MathUtils.clamp((guest - yaw - turn) * 5, -2.4, 2.4) + .3 * sin(t * .47) * Number(live), .2 - 1.5 * w.thinking - f.look.pitch * 2);
      look.set(0, .14, .02).applyEuler(head.rotation).add(head.position).applyMatrix4(torso.matrix).applyAxisAngle(V0, figure.rotation.y);
      bowl.uniforms.face.value.copy(look);

      // Hands. Weight moves between complete poses, and each passage lifts clear of the lap.
      const busy = max(push, 1 - ease(here, .35, .6)), free = 1 - busy;
      const recover = max(0, -cos(stroke)) * push, swing = .16 + .5 * effort;
      clear();
      const lk = [w.idle + w.unbound, w.listening, w.thinking, w.speaking, wait, yes].map(k => k * free);
      [L.host, L.knee, L.chin, L.speak, L.offer, L.heart].forEach((p, i) => mixIn(p, lk[i]));
      mixIn(onRim(1, swing, .028 * recover), busy);
      const passage = 1 - max(busy, ...lk);
      sum.wrist.y += .10 * passage + (w.speaking * (.030 * voice + .012 * sin(t * 1.9)) + w.idle * .006 * breath) * free;
      sum.wrist.z += .05 * passage; sum.wrist.x += (.018 * w.speaking * sin(t * 1.3) + .012 * w.idle * beat) * free;
      shoulder.set(.176, .450, -.012).applyMatrix4(torso.matrix);
      left.move(shoulder, sum.wrist, sum.along, sum.palm, sum.pole, limit(sum.open), limit(sum.grip));
      cup.set(0, .062, .012).applyQuaternion(left.palm.quaternion).add(left.palm.position);
      clear();
      const talk = w.speaking * free, lapHand = w.listening * free;
      mixIn(R.speak, talk); mixIn(R.rest, lapHand); mixIn(onRim(-1, swing, .028 * recover), 1 - talk - lapHand);
      const cross = 1 - max(talk, lapHand, 1 - talk - lapHand);
      sum.wrist.y += .10 * cross + talk * (.022 * voice + .010 * sin(t * 1.9 + 1.2)); sum.wrist.x -= .04 * cross;
      shoulder.set(-.176, .450, -.012).applyMatrix4(torso.matrix);
      right.move(shoulder, sum.wrist, sum.along, sum.palm, sum.pole, limit(sum.open), limit(sum.grip));

      // The guest in his palm goes back to its seat whenever he needs the hand.
      const hold = ease(carry.to((w.idle * .999 + wait + w.unbound) * free * ease(here, .8, .95), dt));
      guests.update({ t, settle: ease(here, .62, 1), hold, palm: cup, hush: w.listening, wait, yes, voice, wave, night: f.night, quiet: look });
      const lamp = shared.lamp.value.copy(cup);
      lamp.y += .055;
      spotLevel.value = wait * hold;
      spot.visible = spotLevel.value > .01;
      if (spot.visible) {
        seat(.78, RADII[6], 5 * STEP, 5, spotFrom, h);
        for (let i = 0; i < spotStart.count; i++) { spotStart.setXYZ(i, spotFrom.x, spotFrom.y, spotFrom.z); spotEnd.setXYZ(i, lamp.x * 1.03, lamp.y - .16, lamp.z * 1.06); }
        spotStart.needsUpdate = spotEnd.needsUpdate = true;
      }
      held.position.copy(lamp);
      held.material.color.copy(gold).lerp(amber, wait);
      held.material.opacity = hold * (.22 + .42 * wait);
      held.scale.setScalar(.26 + .16 * wait + .03 * wait * sin(t * 3));
      lamp.applyAxisAngle(V0, figure.rotation.y);
      if (yes > .02) lamp.lerp(look, yes * .6);
      shared.lampTint.value.copy(gold).lerp(amber, wait).lerp(mint, yes);
      shared.lampLevel.value = hold * (.36 + .5 * wait) + yes * (.35 + .9 * beat);

      floor.level.value = ease(here, .1, .6) * (1 - .5 * wait);
      floor.foot.value = .45 + .55 * here;
      const keep = ease(away, .55, 1) * limit(f.presence * 2);
      keeper.visible = keep > .01;
      keeper.position.y = .30 + .02 * sin(t * .9);
      flame.material.opacity = .75 * keep; spark.material.opacity = keep;
      first = false;
    },
  };
}
const V0 = V(0, 1, 0);
