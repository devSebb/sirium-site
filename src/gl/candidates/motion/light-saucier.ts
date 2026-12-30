import {
  BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Euler, Float32BufferAttribute, Group,
  InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial,
  Quaternion, RGBADepthPacking, ShaderMaterial, Vector3, type Material, type Object3D,
} from 'three';
import { Follow, Spring, TONE as T, glow, type Candidate, type Frame, type Mood } from '../kit';

/**
 * Saucier. A tea trolley with the carriage of a heron.
 *
 * The body frame sits at the waist of a hammered copper dish, long axis Z, prow at +Z. An alabaster
 * reservoir rides in the stern and the gooseneck leaves its collar, always the same length whatever
 * the pose. The cup hangs in a gimbal, so it stays level when the dish bows. Three two-bone legs are
 * planted in the floor's frame with their hocks folded backward. Steam from the cup carries twelve
 * stars, joined by one stroke, and every mood is a different figure drawn with the same line.
 */
const { PI, sin, cos, min, max, abs, sqrt, exp, hypot } = Math;
const TAU = PI * 2;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
type P3 = [number, number, number];

const STAND = 0.8, ANKLE = 0.043, TIBIA = 0.37, TARSUS = 0.455, REACH = (TIBIA + TARSUS) * 0.992;
const HIPS: P3[] = [[0.115, -0.088, 0.09], [-0.115, -0.088, 0.09], [0, -0.094, -0.2]];
const HOME: [number, number][] = [[0.235, 0.17], [-0.235, 0.17], [0, -0.31]];
const POLES: P3[] = [[0.62, 0, -0.8], [-0.62, 0, -0.8], [0, 0, -1]];
const CUP: P3 = [0, 0.092, 0.215];
const EGG: P3 = [0, 0.06, -0.15];
const NECK = new Vector3(0, 0.226, -0.165), LENGTH = 0.65;
const STARS = 12, STANCE = 0.5;

// Solids ---------------------------------------------------------------------------------------

/** Gathers closed surfaces into one buffer. The object position doubles as the grain. */
class Work {
  private at: number[] = [];
  private uv: number[] = [];
  private index: number[] = [];
  private seams: [number, number][] = [];

  grid(cols: number, rows: number, draw: (u: number, v: number) => P3) {
    const base = this.at.length / 3, first = this.index.length, c = [0, 0, 0], n = (cols + 1) * (rows + 1);
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const p = draw(i / cols, j / rows);
      this.at.push(...p);
      this.uv.push(i / cols, j / rows);
      for (let k = 0; k < 3; k++) c[k] += p[k] / n;
      if (i === cols) this.seams.push([base + j * (cols + 1), base + j * (cols + 1) + cols]);
      if (i === cols || j === rows) continue;
      const a = base + j * (cols + 1) + i, d = a + cols + 1;
      this.index.push(a, a + 1, d + 1, a, d + 1, d);
    }
    let volume = 0;
    const q = (m: number, k: number) => this.at[this.index[m] * 3 + k] - c[k];
    for (let m = first; m < this.index.length; m += 3) {
      volume += q(m, 0) * (q(m + 1, 1) * q(m + 2, 2) - q(m + 1, 2) * q(m + 2, 1))
        + q(m, 1) * (q(m + 1, 2) * q(m + 2, 0) - q(m + 1, 0) * q(m + 2, 2))
        + q(m, 2) * (q(m + 1, 0) * q(m + 2, 1) - q(m + 1, 1) * q(m + 2, 0));
    }
    if (volume < 0) for (let m = first; m < this.index.length; m += 3) {
      [this.index[m], this.index[m + 1]] = [this.index[m + 1], this.index[m]];
    }
    return this;
  }

  /** Turned work, [radius, height] about its own upright axis. */
  turn(profile: [number, number][], place: (p: P3) => P3 = p => p, sides = 36) {
    return this.grid(sides, profile.length - 1, (u, v) => {
      const [r, y] = profile[Math.round(v * (profile.length - 1))];
      return place([r * sin(u * TAU), y, r * cos(u * TAU)]);
    });
  }

  /** A drawn bar with rounded ends. `size` gives its half width and half depth along the way. */
  bar(points: P3[], size: (t: number) => [number, number], sides = 14, rows = 30, ref: P3 = [1, 0, 0]) {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)), false, 'centripetal');
    const x = new Vector3(), y = new Vector3(), at = new Vector3(), tan = new Vector3(), side = new Vector3(...ref);
    return this.grid(sides, rows + 10, (u, v) => {
      const j = Math.round(v * (rows + 10));
      const t = clamp((j - 5) / rows), end = j < 5 ? (5 - j) / 5 : j > rows + 5 ? (j - rows - 5) / 5 : 0;
      curve.getPoint(t, at);
      curve.getTangent(t, tan);
      x.copy(side).addScaledVector(tan, -side.dot(tan)).normalize();
      y.crossVectors(tan, x);
      const [a, b] = size(t), k = cos(end * PI / 2);
      at.addScaledVector(tan, (j < 5 ? -1 : 1) * sin(end * PI / 2) * min(a, b) * 0.8)
        .addScaledVector(x, cos(u * TAU) * a * k).addScaledVector(y, sin(u * TAU) * b * k);
      return [at.x, at.y, at.z];
    });
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.at, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    // Close the shading across the seam of every wrapped surface.
    const n = g.getAttribute('normal'), p = this.at, a = new Vector3(), b = new Vector3();
    for (const [i, k] of this.seams) {
      if (abs(p[i * 3] - p[k * 3]) + abs(p[i * 3 + 1] - p[k * 3 + 1]) + abs(p[i * 3 + 2] - p[k * 3 + 2]) > 1e-5) continue;
      a.fromBufferAttribute(n, i).add(b.fromBufferAttribute(n, k)).normalize();
      n.setXYZ(i, a.x, a.y, a.z);
      n.setXYZ(k, a.x, a.y, a.z);
    }
    return g;
  }
}

/** The dish: `u` around it from starboard, `s` from the keel to the lip, both ends swept up. */
function dish(u: number, s: number, lift = 0): P3 {
  const c = cos(u * TAU), q = sin(u * TAU), long = q > 0 ? 0.405 : 0.385;
  const y = -0.112 * (1 - s ** 2.7) + (q > 0 ? 0.118 : 0.09) * abs(q) ** 2.6 * s ** 2.4;
  return [c * s * 0.212 * (1 - (q > 0 ? 0.24 : 0.1) * abs(q) * s), y + lift, q * s * long];
}

// Surfaces -------------------------------------------------------------------------------------

const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float fbm(vec3 p) { return .54*noise(p)+.29*noise(p*2.03+7.1)+.17*noise(p*4.1+3.7); }`;

/** Each writes `tone`, `rough`, `relief` in millimetres, and any light of its own to `lit`. */
const CRAFT = {
  hammered: /* glsl */ `
    vec3 g = vP*82.; vec3 cell = floor(g), f = fract(g); float near = 9.;
    for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) for (int z=-1;z<=1;z++) {
      vec3 o = vec3(x,y,z), h = vec3(hash(cell+o),hash(cell+o+19.7),hash(cell+o+41.3));
      vec3 d = o+.15+.7*h-f; near = min(near,dot(d,d));
    }
    float wear = fbm(vP*21.);
    tone = mix(vec3(.80,.27,.085),vec3(.36,.095,.03),smoothstep(.45,.95,wear));
    tone *= .8+.4*min(near,1.);
    rough = .15+.12*wear; relief = 1.5*min(near,1.);`,
  copper: /* glsl */ `
    float wear = fbm(vP*70.+vSeed*9.);
    tone = mix(vec3(.86,.31,.10),vec3(.52,.16,.05),smoothstep(.45,.95,wear));
    rough = .15+.18*wear; relief = 0.;`,
  neck: /* glsl */ `
    // Overlapping quills, chased into one continuous skin.
    vec2 q = vec2(vAt.x*12.,vAt.y*46.); float row = floor(q.y);
    float edge = 0., tip = 0.;
    for (int i=0;i<2;i++) {
      float r = row+float(i), x = fract(q.x+.5*mod(r,2.))-.5, y = q.y-r+1.;
      float d = y-(1.12-2.6*x*x)*.92;
      if (d<0.||i==1) { tip = clamp(1.+d*.62,0.,1.); edge = exp(-d*d*90.); if (d<0.) break; }
    }
    float wear = fbm(vP*30.+vAt.y*8.);
    tone = mix(vec3(.30,.075,.025),vec3(.88,.34,.12),tip);
    tone = mix(tone,vec3(1.,.66,.28),.6*edge)*(.86+.25*wear);
    rough = .23+.14*wear;
    // No bump where one quill gives way to the next, or the edge would glitter.
    relief = .5*tip*step(fwidth(tip),.15);`,
  brass: /* glsl */ `
    float wear = fbm(vP*90.+vSeed*3.);
    tone = mix(vec3(.86,.60,.27),vec3(.55,.33,.13),smoothstep(.4,.8,wear));
    rough = .2+.2*wear; relief = 0.;`,
  alabaster: /* glsl */ `
    vec3 g = vP*13.+vSeed*5.;
    float warp = fbm(g*.8+2.);
    float cloud = fbm(g+1.7*warp);
    float vein = exp(-abs(fbm(vec3(g.x*.7,g.y*1.6,g.z*.7)+2.3*warp)-.5)*34.);
    tone = mix(vec3(.70,.60,.47),vec3(.50,.31,.17),.65*vein+.35*cloud);
    rough = .27; relief = 0.;
    float through = pow(clamp(dot(normalize(normal),normalize(vViewPosition)),0.,1.),1.25);
    float under = 1.-smoothstep(-.004,.006,vP.y-fill-.0025*sin(vP.x*46.+clock*1.7)-.002*sin(vP.z*61.-clock*2.1));
    vec3 pale = mix(vec3(1.,.74,.44),vec3(1.,.86,.64),cloud), tea = mix(vec3(1.,.36,.06),vec3(1.,.53,.14),cloud);
    tone = mix(tone,mix(vec3(.60,.22,.05),vec3(.42,.12,.02),vein),under*hasFill*.85);
    lit = mix(pale*mix(1.,mix(.5,.85,night),hasFill),tea*1.12,under*hasFill)*(.24+.86*through)*(.6+.75*cloud)*(1.-mix(.55,.36,night)*vein);
    lit = mix(lit,lit.r*accent*1.15,accented)*shine;`,
  glaze: /* glsl */ `
    // Porcelain thin enough to show the tea behind it.
    float under = 1.-smoothstep(.012,.022,vP.y);
    tone = vec3(.90,.84,.74); rough = .14; relief = 0.;
    lit = mix(vec3(1.,.80,.52)*.22,vec3(1.,.50,.14)*.62,under)*shine;
    lit = mix(lit,lit.r*accent,accented*.7);`,
  tea: /* glsl */ `
    float r = length(vP.xz);
    float swirl = fbm(vec3(vP.xz*70.+.7*sin(r*90.+clock*.4),clock*.16));
    float ringing = sin(r*520.-clock*9.)*ripple;
    tone = vec3(.45,.16,.03); rough = .08; relief = ringing*.5;
    lit = mix(vec3(1.,.47,.10),vec3(1.,.83,.45),smoothstep(.35,.75,swirl+.2*ringing))*shine*1.15;
    lit = mix(lit,lit.r*accent*1.1,accented*.75);`,
};
type Craft = keyof typeof CRAFT;
interface Uniforms { [name: string]: { value: unknown } }

const PLACE = /* glsl */ `
  #include <project_vertex>
  vec4 rigAt = vec4(transformed,1.);
  #ifdef USE_INSTANCING
    rigAt = instanceMatrix*rigAt;
  #endif
  vRig = (toRig*modelMatrix*rigAt).xyz;`;

function crafted(kind: Craft, rig: Uniforms, own: Uniforms = {}) {
  const metal = kind === 'hammered' || kind === 'copper' || kind === 'neck' || kind === 'brass';
  const m = new MeshStandardMaterial({ metalness: metal ? 1 : 0, envMapIntensity: metal ? 3.2 : 0.9 });
  m.customProgramCacheKey = () => 'saucier-' + kind;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, rig, { shine: { value: 0 }, fill: { value: 0 }, hasFill: { value: 0 } }, own);
    s.vertexShader = ('uniform mat4 toRig; varying vec3 vP,vRig,vFace; varying vec2 vAt; varying float vSeed;\n' + s.vertexShader)
      .replace('#include <project_vertex>', PLACE + /* glsl */ `
        vP = position; vAt = uv; vSeed = 0.;
        vec3 rigN = objectNormal;
        #ifdef USE_INSTANCING
          rigN = mat3(instanceMatrix)*rigN; vSeed = float(gl_InstanceID);
        #endif
        vFace = mat3(toRig*modelMatrix)*rigN;`);
    s.fragmentShader = (/* glsl */ `
      uniform vec3 accent,cupAt,cupTint,eggAt,eggTint; uniform float accented,cut,clock,ripple,night,shine,fill,hasFill;
      varying vec3 vP,vRig,vFace; varying vec2 vAt; varying float vSeed;
      vec3 tone,lit; float rough,relief;
      ${NOISE}
      ` + s.fragmentShader)
      .replace('#include <color_fragment>', 'if (vRig.y > cut) discard;')
      .replace('#include <roughnessmap_fragment>', '')
      .replace('#include <metalnessmap_fragment>', '')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        lit = vec3(0.);
        ${CRAFT[kind]}
        diffuseColor.rgb = tone;
        float roughnessFactor = rough, metalnessFactor = metalness;
        vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition);
        vec3 r1 = cross(sy,normal), r2 = cross(normal,sx);
        float det = dot(sx,r1)*faceDirection;
        vec3 slope = sign(det)*(dFdx(relief)*r1+dFdy(relief)*r2)*-.001;
        slope *= min(1.,.75*abs(det)/max(length(slope),1e-12));
        normal = normalize(abs(det)*normal-slope);`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        vec3 face = normalize(vFace);
        // Tea and alabaster are the lamps. Everything close to them takes a little of their colour.
        vec3 way = cupAt-vRig; float d2 = dot(way,way);
        lit += mix(tone,vec3(.4),.12)*cupTint*(.2+.8*max(0.,dot(face,way/sqrt(d2))))*.0085/(d2+.006);
        way = eggAt-vRig; d2 = dot(way,way);
        lit += mix(tone,vec3(.4),.12)*eggTint*(.12+.88*max(0.,dot(face,way/sqrt(d2))))*.012/(d2+.012);
        float turned = 1.-abs(dot(normal,normalize(vViewPosition)));
        lit += ${metal ? 'mix(vec3(1.,.50,.24),accent,accented*.5)*(.05+.42*night)' : 'vec3(1.,.72,.42)*.18*night'}*pow(turned,2.6);
        ${metal ? `// After dark the lamps of the hall are still somewhere overhead, and polished copper finds them.
        vec3 seen = reflect(-normalize(vViewPosition),normal);
        lit += mix(tone,accent*tone.r,accented*.35)*night*(.10+.75*smoothstep(.25,.85,seen.y)*smoothstep(1.3,.6,seen.y+abs(seen.x)*.5));` : ''}
        lit += vec3(1.,.66,.3)*2.*exp(-abs(vRig.y-cut)*110.);
        totalEmissiveRadiance += lit;`);
  };
  return m;
}

function shadow(rig: Uniforms) {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  m.customProgramCacheKey = () => 'saucier-shadow';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { toRig: rig.toRig, cut: rig.cut });
    s.vertexShader = ('uniform mat4 toRig; varying vec3 vRig;\n' + s.vertexShader).replace('#include <project_vertex>', PLACE);
    s.fragmentShader = ('uniform float cut; varying vec3 vRig;\n' + s.fragmentShader)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vRig.y > cut) discard;');
  };
  return m;
}

/** A hairline of light let into the metal. A soft pulse runs from `uv.y` 0 to 1. */
function seam(rig: Uniforms, level: { value: number }, run: number) {
  return new ShaderMaterial({
    uniforms: { ...rig, level },
    vertexShader: /* glsl */ `
      uniform mat4 toRig; varying float along,high;
      void main() {
        vec4 p = vec4(position,1.);
        #ifdef USE_INSTANCING
          p = instanceMatrix*p;
        #endif
        along = uv.y; high = (toRig*modelMatrix*p).y;
        gl_Position = projectionMatrix*modelViewMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 accent; uniform float accented,level,clock,cut; varying float along,high;
      void main() {
        if (high > cut) discard;
        float d = fract(along-clock*${run.toFixed(2)}+.5)-.5;
        float b = level*(.8+.95*exp(-d*d*70.));
        vec3 c = mix(vec3(1.,.66,.27),accent,accented)*b;
        gl_FragColor = vec4(c+vec3(1.,.95,.84)*.55*smoothstep(.8,1.8,b),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// The projection -------------------------------------------------------------------------------

/** Every figure is one unbroken stroke through the same twelve stars: x, y, depth. */
const FIGURES: Record<Mood, P3[]> = (() => {
  const plot = (draw: (i: number, t: number) => P3) => Array.from({ length: STARS }, (_, i) => draw(i, i / (STARS - 1)));
  const flat = (points: [number, number][]) => points.map(([x, y], i): P3 => [x, y, 0.32 * sin(i * 2.4)]);
  // A ladle, which is what the Dipper has always been.
  const ladle = flat([[-1.12, 0.74], [-0.84, 0.76], [-0.55, 0.62], [-0.3, 0.38], [-0.12, 0.1], [-0.02, -0.3], [0.26, -0.56],
    [0.62, -0.55], [0.9, -0.28], [0.98, 0.14], [0.5, 0.2], [0.02, 0.13]]);
  return {
    idle: ladle,
    // The outer and inner curve of an ear.
    listening: plot(i => {
      if (i < 7) { const a = mix(-1.1, 1.75, i / 6); return [0.78 * cos(a) - 0.05, 0.9 * sin(a), 0.2]; }
      const a = mix(1.65, -1.0, (i - 7) / 4);
      return [0.38 * cos(a) - 0.06, 0.45 * sin(a), -0.25];
    }),
    thinking: plot((_, t) => { const a = t * TAU * 1.62, r = 0.1 + 0.86 * t; return [r * cos(a), r * sin(a), 0.7 * (0.5 - t)]; }),
    speaking: plot((i, t) => [mix(-0.72, 1.18, t), 0.3 * sin(i * 1.57), 0.25 * cos(i * 1.2)]),
    // The bell on a hotel desk.
    'needs-you': flat([[-0.92, -0.42], [-0.66, -0.2], [-0.56, 0.3], [-0.33, 0.72], [0, 0.88], [0.33, 0.72], [0.56, 0.3], [0.66, -0.2],
      [0.92, -0.42], [0.24, -0.44], [0, -0.78], [-0.24, -0.44]]),
    approved: plot(i => {
      const corner = (n: number): [number, number] => { const a = PI / 2 - n * PI / 5, r = n % 2 ? 0.43 : 1; return [r * cos(a), r * sin(a)]; };
      if (i < 10) return [...corner(i), i % 2 ? 0.25 : -0.1];
      const p = corner(9), q = corner(10), k = (i - 9) / 3;
      return [mix(p[0], q[0], k), mix(p[1], q[1], k), 0];
    }),
    unbound: ladle.map(([x, y], i): P3 => [x * 1.25 + 0.2 * sin(i * 5), y * 0.8 + 0.5 + 0.35 * sin(i * 3.1), sin(i * 1.7)]),
  };
})();
const CLOSED: Record<Mood, number> = { idle: 0, listening: 0, thinking: 0, speaking: 0, 'needs-you': 1, approved: 1, unbound: 0 };

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
function marks(count: number) {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(QUAD, 3));
  g.setAttribute('order', new InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => i), 1));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = count;
  return g;
}

/** Laid over the scene rather than purely added, so gold ink still holds in front of pale stone. */
const veil = (uniforms: Uniforms, vertexShader: string, fragmentShader: string) => new ShaderMaterial({
  uniforms, vertexShader, fragmentShader, transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide,
});

const STAR_AT = /* glsl */ `
  uniform vec3 stars[${STARS}]; uniform float size,drawn,clock; attribute float order;
  vec3 star(int i) { return stars[i]*size; }`;

function strokes(sky: Uniforms) {
  return veil(sky, /* glsl */ `
    ${STAR_AT}
    uniform float closed; varying vec2 at; varying float reach,reveal,runner,last;
    void main() {
      int i = int(order), j = i == ${STARS - 1} ? 0 : i+1;
      vec3 a = star(i), b = star(j), way = b-a; float len = max(length(way.xy),.0001);
      vec2 along = way.xy/len, across = vec2(-along.y,along.x);
      // Stop short of each star, as a chart does.
      float k = clamp((position.x*.5+.5)*(len+.008)-.004,0.,len), inset = min(.008,len*.2);
      k = mix(inset,len-inset,k/len);
      vec4 p = modelViewMatrix*vec4(0.,0.,0.,1.);
      p.xyz += a+way*(k/len); p.xy += across*position.y*.0095;
      at = vec2(k/len,position.y); reach = position.x*.5+.5;
      reveal = drawn*float(${STARS})-order-at.x;
      runner = fract((order+at.x)/float(${STARS})-clock*.085+.5)-.5;
      last = i == ${STARS - 1} ? closed : 1.;
      gl_Position = projectionMatrix*p;
    }`, /* glsl */ `
    uniform vec3 tint; uniform float level,night; varying vec2 at; varying float reach,reveal,runner,last;
    void main() {
      float core = exp(-at.y*at.y*42.), soft = exp(-at.y*at.y*5.)*(1.-abs(at.y));
      float on = smoothstep(0.,.12,reveal)*last*level;
      float hot = exp(-runner*runner*260.)+1.4*exp(-reveal*reveal*3.);
      float ends = smoothstep(0.,.14,reach)*smoothstep(0.,.14,1.-reach);
      float a = (core*(.78+.5*hot)+soft*(.16+.35*hot)*ends)*on*(ends*(2.-ends));
      vec3 c = mix(tint,vec3(1.,.96,.86),clamp(.25*core+.45*hot*core,0.,1.));
      gl_FragColor = vec4(c*a,min(1.,a)*mix(.8,.2,night));
      #include <colorspace_fragment>
    }`);
}

function points(sky: Uniforms) {
  return veil(sky, /* glsl */ `
    ${STAR_AT}
    varying vec2 at; varying float shown,big;
    float h(float n) { return fract(sin(n*91.7)*4375.5); }
    void main() {
      at = position.xy; big = mod(order,3.) < .5 ? 1. : .68;
      shown = smoothstep(-.3,.5,drawn*float(${STARS})-order)*(.82+.18*sin(clock*(1.1+h(order))+order*2.4));
      vec4 p = modelViewMatrix*vec4(0.,0.,0.,1.);
      p.xyz += star(int(order)); p.z += .003; p.xy += position.xy*.034*big*(.8+.2*shown);
      gl_Position = projectionMatrix*p;
    }`, /* glsl */ `
    uniform vec3 tint; uniform float level,night; varying vec2 at; varying float shown,big;
    void main() {
      float r = length(at), fade = smoothstep(1.,.35,r);
      float core = smoothstep(.2,.12,r), halo = .055/(r*r+.06)*fade;
      float ray = (exp(-abs(at.x)*30.)+exp(-abs(at.y)*30.))*fade*fade*big;
      float a = (core*1.2+halo*.62+ray*.75)*shown*level;
      vec3 c = mix(tint,vec3(1.,.98,.92),clamp(core+.35*ray,0.,1.));
      gl_FragColor = vec4(c*a,min(1.,a)*mix(.82,.2,night));
      #include <colorspace_fragment>
    }`);
}

/** The rising ray: a soft shaft, three curling threads and fine sparks climbing toward the stars. */
function vapour(sky: Uniforms, rise: { value: number }) {
  return veil({ ...sky, rise, sway: { value: 0 } }, /* glsl */ `
    uniform float rise; varying vec2 at;
    void main() {
      at = position.xy*vec2(1.,.5)+vec2(0.,.5);
      vec4 p = modelViewMatrix*vec4(0.,at.y*rise,0.,1.);
      p.x += at.x*.2; gl_Position = projectionMatrix*p;
    }`, /* glsl */ `
    uniform vec3 tint; uniform float level,clock,night,sway,drawn; varying vec2 at;
    ${NOISE}
    void main() {
      float y = at.y, x = at.x-sway*y*y, a = 0.;
      float wide = mix(.23,.8,y*y*(3.-2.*y));
      float ray = exp(-pow(x/wide,2.)*3.6)*(.23+.12*noise(vec3(x*7.,y*2.-clock*.25,clock*.1)));
      ray *= .7+.6*smoothstep(.35,.7,noise(vec3(x/wide*5.,clock*.12,3.)));
      for (int i=0;i<3;i++) {
        float k = float(i);
        float path = (.05+.62*y)*(noise(vec3(y*2.3-clock*.34,k*7.3,clock*.09))-.5)*1.9+(k-1.)*.09*(1.-y);
        float w = .018+.075*y*noise(vec3(y*3.-clock*.4,k*3.1,2.)), d = (x-path)/w;
        a += exp(-d*d)*(.3+.7*noise(vec3(y*4.-clock*.7,k*5.,8.)))*(.8-.17*k);
      }
      float spark = 0.;
      for (int i=0;i<16;i++) {
        float k = float(i), life = fract(clock*(.075+.03*hash(vec3(k,1.,2.)))+hash(vec3(k,4.,1.)));
        vec2 q = vec2((hash(vec3(k,7.,3.))-.5)*mix(.3,1.25,life)+.07*sin(life*9.+k),life);
        vec2 d = (vec2(x,y)-q)*vec2(.2,.54); spark += exp(-dot(d,d)*260000.)*sin(life*3.14159);
      }
      float ends = smoothstep(0.,.045,y)*smoothstep(.97,.3,y)*smoothstep(1.,.72,abs(at.x));
      float v = ((ray+a*.75)*ends+spark*.9*smoothstep(1.,.8,y))*level;
      vec3 c = mix(tint,vec3(1.,.93,.78),clamp(.3*a+spark,0.,.8));
      gl_FragColor = vec4(c*v,min(1.,v)*mix(.62,.12,night));
      #include <colorspace_fragment>
    }`);
}

// Performance ----------------------------------------------------------------------------------

/** Height of the dish, bow of the dish, head y and z, head pitch, crest, sideways lean. */
const POSES: Record<Mood, number[]> = {
  idle: [0, 0, 0.595, -0.045, 0.2, 0, 0],
  listening: [0.022, 0.03, 0.655, 0.0, 0.02, 1, 0.026],
  thinking: [-0.085, 0.13, 0.425, 0.085, 0.98, 0.12, 0],
  speaking: [0.012, -0.015, 0.625, -0.02, 0.06, 0.45, 0],
  'needs-you': [0.02, -0.035, 0.665, -0.075, 0.03, 0.8, 0],
  approved: [0.03, -0.02, 0.61, -0.01, 0.16, 1, 0],
  unbound: [-0.33, 0.02, 0.425, -0.02, 1.2, -0.25, 0],
};
const SHUT = POSES.unbound;

interface Foot { x: number; z: number; fromX: number; fromZ: number; u: number; lift: number }

export function create(): Candidate {
  // It stands at three quarters to the visitor, so the bill and the stars never cover one another.
  const actor = new Group(), root = new Group(), body = new Group(), head = new Group(), crest = new Group(), cup = new Group();
  root.rotation.y = STANCE;
  actor.add(root);
  actor.position.y = .009;
  root.add(body);
  body.add(head, cup);
  const rig = {
    toRig: { value: new Matrix4() }, cut: { value: 9 }, clock: { value: 0 }, ripple: { value: 0 }, night: { value: 0 },
    accent: { value: new Color(T.amber) }, accented: { value: 0 },
    cupAt: { value: new Vector3() }, cupTint: { value: new Color() }, eggAt: { value: new Vector3() }, eggTint: { value: new Color() },
  };
  const hammered = crafted('hammered', rig), copper = crafted('copper', rig), brass = crafted('brass', rig);
  const eggGlow = { value: 1 }, headGlow = { value: 1 }, jointGlow = { value: 1 }, cupGlow = { value: 1 }, fill = { value: 0 };
  const line = { value: 1 }, throat = { value: 1 }, eye = { value: 1 };
  const depth = shadow(rig), depthMany = shadow(rig);
  const locate = () => { rig.toRig.value.copy(root.matrixWorld).invert(); };
  const place = <M extends Mesh>(mesh: M, parent: Object3D) => {
    mesh.onBeforeRender = locate;
    mesh.onBeforeShadow = locate;
    mesh.customDepthMaterial = mesh instanceof InstancedMesh ? depthMany : depth;
    parent.add(mesh);
    return mesh;
  };
  const solid = (parent: Object3D, material: Material, build: (s: Work) => void) => {
    const s = new Work();
    build(s);
    return place(new Mesh(s.geometry(), material), parent);
  };
  const many = (count: number, material: Material, build: (s: Work) => void) => {
    const s = new Work();
    build(s);
    const mesh = new InstancedMesh(s.geometry(), material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    return place(mesh, root);
  };

  // The dish: raised copper outside, a skin of alabaster inside, with a line of light under the lip.
  const shell = (outer: number, inner: number, reach: number) => (u: number, v: number) =>
    v < 0.5 ? dish(u, v * 2 * reach, outer) : dish(u, (1 - v) * 2 * reach, inner);
  solid(body, hammered, s => s.grid(96, 48, shell(0, 0.005, 1)));
  solid(body, crafted('alabaster', rig, { shine: line }), s => s.grid(96, 44, shell(0.006, 0.0125, 0.955)));
  solid(body, seam(rig, line, 0.1), s => {
    s.grid(8, 128, (u, v) => {
      const p = dish(v, 0.972, 0.0125), a = u * TAU;
      const out = hypot(p[0] / 0.2, p[2] / 0.39) || 1;
      return [p[0] * (1 + 0.0032 * cos(a) / 0.2 / out), p[1] + 0.0032 * sin(a), p[2] * (1 + 0.0032 * cos(a) / 0.39 / out)];
    });
  });
  solid(body, brass, s => {
    // The rolled lip.
    s.grid(12, 128, (u, v) => {
      const p = dish(v, 1, 0.004), a = u * TAU, k = hypot(p[0], p[2]);
      return [p[0] * (1 + 0.0062 * cos(a) / k), p[1] + 0.0062 * sin(a), p[2] * (1 + 0.0062 * cos(a) / k)];
    });
    // Collar where the neck leaves the reservoir.
    s.turn([[0, -0.03], [0.058, -0.026], [0.062, -0.02], [0.058, -0.015], [0.047, -0.011], [0.041, -0.003], [0.042, 0.003], [0.046, 0.006],
      [0.044, 0.011], [0.036, 0.015], [0.033, 0.022], [0.028, 0.024], [0, 0.024]], ([x, y, z]) => [x, NECK.y - 0.012 + y - z * 0.18, NECK.z + z]);
    // The spine under the dish that takes the three hips.
    s.bar([[0.115, -0.083, 0.09], [0.05, -0.108, 0.04], [0, -0.116, -0.06], [0, -0.112, -0.2]], () => [0.013, 0.012], 14, 24, [0, 0, 1]);
    s.bar([[-0.115, -0.083, 0.09], [-0.05, -0.108, 0.04], [0, -0.116, -0.06]], () => [0.013, 0.012], 14, 20, [0, 0, 1]);
    // The push handle sweeps up at the stern like tail feathers.
    for (const x of [1, -1]) s.bar([[x * 0.122, 0.018, -0.262], [x * 0.116, 0.06, -0.35], [x * 0.104, 0.15, -0.425], [x * 0.094, 0.232, -0.487], [x * 0.09, 0.262, -0.53]],
      t => [0.0055 + 0.003 * (1 - t), 0.0078 + 0.006 * sin(PI * t)], 14, 34);
  });
  solid(body, crafted('alabaster', rig, { shine: jointGlow }), s => s.turn(
    [[0, -0.09], [0.0095, -0.088], [0.0115, -0.082], [0.0105, -0.074], [0.0135, -0.04], [0.0145, 0], [0.0135, 0.04], [0.0105, 0.074], [0.0115, 0.082], [0.0095, 0.088], [0, 0.09]],
    ([x, y, z]) => [y, 0.24 + x, -0.499 + z], 24));

  // The reservoir. Its glow shows how much tea is left.
  const egg: [number, number][] = Array.from({ length: 33 }, (_, i) => {
    const a = -PI / 2 + PI * i / 32;
    return [0.127 * cos(a) ** 0.92 * (1 - 0.13 * sin(a)), 0.157 * sin(a)];
  });
  const pot = solid(body, crafted('alabaster', rig, { shine: eggGlow, fill, hasFill: { value: 1 } }), s => s.turn(egg, p => p, 60));
  pot.position.set(...EGG);
  solid(body, hammered, s => {
    // Five sepals hold it in the dish.
    for (let n = 0; n < 5; n++) {
      const turn = n * TAU / 5 + PI / 5;
      s.grid(16, 28, (u, v) => {
        const a = mix(-1.3, 0.42, v), wide = 0.6 * (1 - smooth((v - 0.35) / 0.65) ** 1.4) + 0.012, off = 0.0042 + 0.0022 * sin(u * TAU) + 0.012 * smooth((v - 0.86) / 0.14);
        const r = 0.127 * cos(a) ** 0.92 * (1 - 0.13 * sin(a)) + off, th = turn + wide * cos(u * TAU);
        return [EGG[0] + r * sin(th), EGG[1] + 0.157 * sin(a), EGG[2] + r * cos(th)];
      });
    }
  });

  // The cup hangs in a yoke. The yoke rides on a post that can offer it forward.
  const yoke = new Group();
  yoke.position.set(...CUP);
  body.add(yoke);
  solid(yoke, brass, s => {
    s.bar([[-0.081, 0.004, 0], [-0.079, -0.04, 0], [-0.052, -0.078, 0], [0, -0.092, 0], [0.052, -0.078, 0], [0.079, -0.04, 0], [0.081, 0.004, 0]],
      () => [0.0062, 0.0036], 12, 48, [0, 0, 1]);
    s.turn([[0, -0.25], [0.005, -0.248], [0.0072, -0.243], [0.0072, -0.1], [0.012, -0.096], [0.012, -0.088], [0, -0.086]], p => p, 20);
    for (const x of [1, -1]) s.turn([[0, -0.007], [0.0085, -0.006], [0.0105, 0], [0.0085, 0.006], [0, 0.007]], ([x0, y, z]) => [x * 0.083 + y, 0.004 + x0, z], 20);
  });
  solid(body, brass, s => s.turn([[0, 0], [0.024, 0], [0.026, 0.004], [0.014, 0.011], [0.0105, 0.03], [0.0115, 0.033], [0.0095, 0.036], [0, 0.036]], ([x, y, z]) => [x, y - 0.09, z + CUP[2]], 26));
  yoke.add(cup);
  solid(cup, brass, s => s.grid(10, 64, (u, v) => {
    const a = v * TAU, r = 0.0735 + 0.0036 * cos(u * TAU);
    return [r * sin(a), 0.004 + 0.005 * sin(u * TAU), r * cos(a)];
  }));
  solid(cup, crafted('glaze', rig, { shine: cupGlow }), s => s.turn([[0, -0.056], [0.024, -0.056], [0.026, -0.053], [0.026, -0.048], [0.043, -0.04], [0.06, -0.022], [0.0685, 0.004],
    [0.0705, 0.03], [0.0735, 0.041], [0.0728, 0.0428], [0.0712, 0.0422], [0.067, 0.028], [0.065, 0.004], [0.056, -0.02], [0.038, -0.036], [0, -0.042]], p => p, 64));
  const tea = solid(cup, crafted('tea', rig, { shine: cupGlow }), s => s.turn([[0, -0.004], [0.0655, -0.004], [0.066, -0.001], [0.064, 0], [0.045, 0], [0.02, 0], [0, 0]], p => p, 48));

  // The gooseneck: one skin, bent every frame.
  const ROWS = 72, SIDES = 20, neckGeometry = new BufferGeometry();
  const neckAt = new Float32BufferAttribute(new Float32Array((ROWS + 1) * (SIDES + 1) * 3), 3).setUsage(DynamicDrawUsage);
  const neckN = new Float32BufferAttribute(new Float32Array((ROWS + 1) * (SIDES + 1) * 3), 3).setUsage(DynamicDrawUsage);
  const throatRows = 72, throatAt = new Float32BufferAttribute(new Float32Array((throatRows + 1) * 7 * 3 * 2), 3).setUsage(DynamicDrawUsage);
  const throatGeometry = new BufferGeometry();
  {
    const uv: number[] = [], index: number[] = [], uv2: number[] = [], index2: number[] = [];
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= SIDES; i++) {
      uv.push(i / SIDES, j / ROWS);
      if (i === SIDES || j === ROWS) continue;
      const a = j * (SIDES + 1) + i, d = a + SIDES + 1;
      index.push(a, a + 1, d + 1, a, d + 1, d);
    }
    for (let n = 0; n < 2; n++) for (let j = 0; j <= throatRows; j++) for (let i = 0; i <= 6; i++) {
      uv2.push(i / 6, j / throatRows);
      if (i === 6 || j === throatRows) continue;
      const a = (n * (throatRows + 1) + j) * 7 + i, d = a + 7;
      index2.push(a, a + 1, d + 1, a, d + 1, d);
    }
    neckGeometry.setAttribute('position', neckAt).setAttribute('normal', neckN).setAttribute('uv', new Float32BufferAttribute(uv, 2)).setIndex(index);
    throatGeometry.setAttribute('position', throatAt).setAttribute('uv', new Float32BufferAttribute(uv2, 2)).setIndex(index2);
  }
  const neck = place(new Mesh(neckGeometry, crafted('neck', rig)), body);
  const lines = place(new Mesh(throatGeometry, seam(rig, throat, 0.22)), body);
  neck.frustumCulled = lines.frustumCulled = false;

  // The head: an alabaster skull, a copper hood and a long pouring bill cut on the slant.
  const lay = ([x, y, z]: P3): P3 => [x * 0.9, z, y];
  solid(head, crafted('alabaster', rig, { shine: headGlow }), s => s.turn([[0, -0.058], [0.016, -0.0555], [0.029, -0.047], [0.038, -0.033], [0.0425, -0.014],
    [0.0425, 0.004], [0.039, 0.022], [0.032, 0.039], [0.025, 0.054], [0.0205, 0.068], [0, 0.07]], lay, 40));
  solid(head, copper, s => {
    s.grid(20, 40, (u, v) => {
      // Hood: it runs from the nape over the crown and becomes the ridge of the bill.
      const z = mix(-0.067, 0.09, v), k = clamp((z + 0.0585) / 0.128);
      const r = 0.0445 * (z < 0 ? sqrt(max(0, 1 - (z / 0.068) ** 2)) : mix(1, 0.5, smooth(z / 0.095)));
      const wide = mix(1.32, 1.02, smooth(k * 1.15)), a = wide * cos(u * TAU), off = 0.0012 + 0.0019 * (1 + sin(u * TAU));
      return [(r + off) * sin(a) * 0.92, (r + off) * cos(a) - 0.009 * smooth(z / 0.1), z];
    });
  });
  const bill: P3[] = [[0, -0.002, 0.018], [0, -0.005, 0.075], [0, -0.011, 0.13], [0, -0.023, 0.175], [0, -0.041, 0.213]];
  const TIP = new Vector3(0, -0.042, 0.212);
  solid(head, copper, s => {
    const curve = new CatmullRomCurve3(bill.map(p => new Vector3(...p)));
    const at = new Vector3(), tan = new Vector3();
    // Out along the outside, over the lip, and a little way back in.
    s.grid(28, 40, (u, v) => {
      const t = v < 0.88 ? v / 0.88 : 1 - (v - 0.88) * 1.4, inside = v >= 0.88 ? 0.0021 : 0;
      curve.getPoint(t, at);
      curve.getTangent(t, tan);
      const r = mix(0.0245, 0.0086, smooth(t * 1.02)) - 0.006 * (1 - smooth(t / 0.3)) + 0.0016 * smooth((t - 0.9) / 0.1) - inside, a = u * TAU;
      const slant = 0.014 * smooth((t - 0.8) / 0.2) * cos(a);
      return [r * sin(a) * 0.92, at.y + tan.z * cos(a) * r + tan.y * slant, at.z - tan.y * cos(a) * r + tan.z * slant];
    });
  });
  solid(head, brass, s => {
    s.turn([[0, -0.02], [0.02, -0.02], [0.0255, -0.016], [0.0265, -0.009], [0.024, -0.004], [0.0245, 0.002], [0.021, 0.006], [0, 0.007]],
      ([x, y, z]) => [x, z * 0.95 - 0.012 + y * 0.12, y - 0.047], 28);
    for (const x of [1, -1]) s.turn([[0, 0], [0.0088, 0], [0.0095, 0.002], [0.0072, 0.005], [0, 0.0062]], ([a, y, b]) => [x * (0.0368 + y), 0.017 + a, -0.017 + b], 24);
  });
  // A calm closed eye: one drawn stroke on each cheek.
  const lid = (x: number): P3[] => Array.from({ length: 13 }, (_, i) => {
    const t = i / 12, z = mix(-0.012, 0.027, t), r = z < 0.004 ? 0.0428 : mix(0.0428, 0.0322, (z - 0.004) / 0.035);
    const y = 0.0045 - 0.0052 * sin(PI * t) + 0.002 * t;
    return [x * 0.9 * (sqrt(r * r - y * y) + 0.0006), y, z];
  });
  solid(head, seam(rig, eye, 0), s => { for (const x of [1, -1]) s.bar(lid(x), t => [0.0006 + 0.0011 * sin(PI * t), 0.0006 + 0.0011 * sin(PI * t)], 8, 18, [0, 1, 0]); });
  crest.position.set(0, 0.034, -0.036);
  head.add(crest);
  const plume = (x: number, long: number): P3[] => [[x * 0.3, 0, 0.008], [x * 0.55, 0.014, -0.03 * long], [x * 0.95, 0.016, -0.075 * long], [x * 1.5, 0.004, -0.125 * long], [x * 1.9, -0.016, -0.168 * long]];
  solid(crest, copper, s => {
    for (const [x, long] of [[0, 1.06], [0.013, 0.86], [-0.013, 0.86]]) s.bar(plume(x, long), t => [0.0052 * sin(PI * mix(0.2, 0.97, t)) + 0.0006, 0.0021], 10, 26);
  });
  solid(crest, seam(rig, throat, 0.22), s => s.bar(plume(0, 1.06).map(([x, y, z]): P3 => [x, y + 0.0024, z]), t => [0.0011 * (1.1 - t), 0.0011], 6, 26));

  // Legs. +Z in each bone points toward the back of the hock.
  const tibia = many(3, hammered, s => s.bar([[0, 0, 0], [0, -0.09, -0.008], [0, -0.2, -0.006], [0, -0.3, 0], [0, -TIBIA, 0]],
    t => { const k = 0.0125 + 0.0235 * exp(-(((t - 0.2) / 0.27) ** 2)); return [k * 0.82, k]; }, 20, 40));
  const inlays = many(3, seam(rig, jointGlow, 0.16), s => {
    for (const x of [1, -1]) s.bar(Array.from({ length: 9 }, (_, i): P3 => {
      const t = mix(0.12, 0.88, i / 8), k = 0.0125 + 0.0235 * exp(-(((t - 0.2) / 0.27) ** 2));
      return [x * (k * 0.82 + 0.0002), -TIBIA * t, -0.0045 * sin(PI * t)];
    }), t => [0.0018 * sin(PI * mix(0.12, 0.95, t)), 0.0018], 6, 30, [0, 0, 1]);
  });
  const tarsus = many(3, copper, s => s.bar([[0, 0, 0], [0, -0.1, 0.004], [0, -0.25, 0.007], [0, -0.38, 0.003], [0, -TARSUS, 0]],
    t => { const k = 0.0088 + 0.0052 * (1 - smooth(t * 4)) + 0.003 * smooth((t - 0.86) / 0.14); return [k * 0.86, k]; }, 16, 40));
  const tendon = many(3, brass, s => {
    s.bar([[0, -0.012, 0.02], [0, -0.1, 0.0205], [0, -0.3, 0.0205], [0, -0.41, 0.0135]], () => [0.0027, 0.0027], 8, 26);
    for (const y of [-0.13, -0.33]) s.bar([[0, y, -0.006], [0, y - 0.001, 0.0225]], () => [0.0068, 0.0032], 12, 6);
  });
  const boss = (r: number, w: number): [number, number][] => [[0, -w], [r * 0.72, -w], [r * 0.9, -w * 0.9], [r, -w * 0.66], [r, -w * 0.3], [r * 0.88, -w * 0.22],
    [r * 0.88, w * 0.22], [r, w * 0.3], [r, w * 0.66], [r * 0.9, w * 0.9], [r * 0.72, w], [0, w]];
  const across = ([x, y, z]: P3): P3 => [y, x, z];
  const hocks = many(3, brass, s => s.turn(boss(0.0205, 0.0165), across, 28));
  const hips = many(3, brass, s => s.turn(boss(0.03, 0.026), across, 32));
  const caps = many(6, crafted('alabaster', rig, { shine: jointGlow }), s => {
    for (const x of [1, -1]) s.turn([[0, 0], [0.0246, 0], [0.024, 0.0036], [0.0165, 0.0072], [0, 0.0087]], ([a, y, b]) => [x * (0.026 + y), a, b], 24);
  });
  const ankles = many(3, brass, s => s.turn([[0, -0.011], [0.0085, -0.0085], [0.0118, 0], [0.0095, 0.0085], [0, 0.013]], p => p, 20));
  const toes = many(12, copper, s => s.bar([[0, 0, 0], [0, -0.007, 0.022], [0, -0.0225, 0.05], [0, -0.034, 0.078], [0, -0.0365, 0.1]],
    t => { const k = mix(0.0084, 0.0052, t) + 0.0016 * exp(-(((t - 0.62) / 0.09) ** 2)); return [k, k * 0.92]; }, 12, 26));

  // Light in the air.
  const stars = FIGURES.idle.map(p => new Vector3(...p));
  const sky = {
    stars: { value: stars }, size: { value: 0.17 }, drawn: { value: 1 }, clock: rig.clock, night: rig.night,
    tint: { value: new Color() }, level: { value: 1 }, closed: { value: 0 },
  };
  const chart = new Group(), rise = { value: 0.5 };
  const mist = vapour(sky, rise), wisp = new Mesh(marks(1), mist);
  const drawing = new Mesh(marks(STARS), strokes(sky)), lights = new Mesh(marks(STARS), points(sky));
  wisp.renderOrder = 4; drawing.renderOrder = 5; lights.renderOrder = 6;
  for (const m of [wisp, drawing, lights]) m.frustumCulled = false;
  chart.add(drawing, lights);
  root.add(wisp, chart);
  const halo = glow(T.light, 0.34, 0.2), potHalo = glow(T.light, 0.62, 0.15);
  root.add(halo, potHalo);

  // The thread of tea.
  const pourFrom = { value: new Vector3() }, pourTo = { value: new Vector3() }, flow = { value: 0 };
  const thread = new Work().grid(10, 40, (u, v) => [cos(u * TAU), v, sin(u * TAU)]).geometry();
  const stream = new Mesh(thread, new ShaderMaterial({
    uniforms: { from: pourFrom, to: pourTo, flow, clock: rig.clock },
    vertexShader: /* glsl */ `
      uniform vec3 from,to; uniform float flow,clock; varying vec3 n,eye; varying float v;
      void main() {
        v = position.y; float w = (.0048-.0019*v)*flow*(1.+.13*sin(v*26.-clock*17.));
        vec3 p = mix(from,to,vec3(1.-(1.-v)*(1.-v),v*mix(.55,1.,v),1.-(1.-v)*(1.-v)));
        p.xz += position.xz*w; vec4 q = modelViewMatrix*vec4(p,1.);
        n = normalMatrix*vec3(position.x,0.,position.z); eye = -q.xyz; gl_Position = projectionMatrix*q;
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock; varying vec3 n,eye; varying float v;
      void main() {
        float f = abs(dot(normalize(n),normalize(eye)));
        vec3 c = mix(vec3(1.,.36,.05),vec3(1.,.80,.36),f*f)+vec3(1.,.9,.7)*.4*pow(.5+.5*sin(v*22.-clock*17.),6.)*f;
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
  stream.frustumCulled = false;
  root.add(stream);

  // State ---------------------------------------------------------------------------------------
  const feet: Foot[] = HOME.map(([x, z]) => ({ x, z, fromX: x, fromZ: z, u: 1, lift: 0 }));
  const poseNow = POSES.idle.map((v, i) => new Follow(v, i < 2 ? 0.16 : i === 5 ? 0.1 : 0.2));
  const yaw = new Follow(0, 0.18), roll = new Follow(0, 0.18), offer = new Spring(0, 60, 11), pouring = new Follow(0, 0.24), nodding = new Spring(0, 90, 13);
  const crestSpring = new Spring(0, 130, 12), leanX = new Follow(0, 0.16), leanZ = new Follow(0, 0.16), tuck = new Follow(0, 0.16), stir = new Follow(0, 0.3), voice = new Follow(0, 0.045);
  const gold = new Color(T.light).lerp(new Color(0xffa63d), 0.5), amber = new Color(0xffa01e), mint = new Color(T.mint), tint = new Color(), warm = new Color(1, 0.55, 0.2);
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), pole = new Vector3(), hip = new Vector3(), foot = new Vector3(), knee = new Vector3(), way = new Vector3();
  const p1 = new Vector3(), p2 = new Vector3(), p3 = new Vector3(), at = new Vector3(), prev = new Vector3(), tan = new Vector3(), v3 = new Vector3(), ax = new Vector3(), ay = new Vector3();
  const m = new Matrix4(), scale = new Vector3(), q = new Quaternion(), euler = new Euler();
  // It arrives in the middle of the round, so the first thing it does is fill its cup.
  let previous: Mood = 'idle', since = 9.6, stepping = -1, next = 0, level = 0.7;

  const bend = (k: number, t: number, out: Vector3) => {
    const s = 1 - t, a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t;
    out.copy(NECK).multiplyScalar(a + b).addScaledVector(p1, b * k).addScaledVector(p3, c + d).addScaledVector(p2, c * k);
    return out;
  };

  const go = { x: 0, z: 0 };
  function walk(f: Frame, still: boolean, moving: number) {
    if (still || f.dt <= 0) {
      feet.forEach((p, i) => { [p.x, p.z] = HOME[i]; p.u = 1; p.lift = 0; });
      stepping = -1;
      return;
    }
    const fast = mix(2.6, 5.4, moving);
    let worst = 0.03, pick = -1;
    feet.forEach((p, i) => {
      // Planted feet belong to the floor, which slides back beneath the traveller.
      const dx = go.x * f.dt, dz = go.z * f.dt;
      p.x -= dx; p.z -= dz; p.fromX -= dx; p.fromZ -= dz;
      const gap = hypot(HOME[i][0] - p.x, HOME[i][1] - p.z) + (i === next ? 0.012 : 0);
      if (gap > worst) { worst = gap; pick = i; }
      // It can never be left behind the reach of its leg.
      const over = hypot(p.x - HOME[i][0], p.z - HOME[i][1]);
      if (over > 0.16) { p.x = HOME[i][0] + (p.x - HOME[i][0]) * 0.16 / over; p.z = HOME[i][1] + (p.z - HOME[i][1]) * 0.16 / over; }
    });
    if (stepping < 0 && pick >= 0) {
      stepping = pick; next = (pick + 1) % 3;
      const p = feet[pick];
      p.fromX = p.x; p.fromZ = p.z; p.u = 0;
    }
    if (stepping >= 0) {
      const p = feet[stepping], [hx, hz] = HOME[stepping];
      p.u = min(1, p.u + f.dt * fast);
      const k = smooth(p.u), lead = 0.13;
      p.x = mix(p.fromX, hx + clamp(go.x * lead, -0.09, 0.09), k);
      p.z = mix(p.fromZ, hz + clamp(go.z * lead, -0.09, 0.09), k);
      p.lift = sin(PI * p.u) * mix(0.035, 0.06, moving);
      if (p.u >= 1) { p.lift = 0; stepping = -1; }
    }
  }

  function update(f: Frame) {
    // Its velocity, seen from the way it stands.
    go.x = f.travel.x * cos(STANCE) - f.travel.z * sin(STANCE);
    go.z = f.travel.x * sin(STANCE) + f.travel.z * cos(STANCE);
    const w = f.weight, still = f.reduced, dt = still ? 0 : f.dt, t = still ? 4 : f.time;
    root.visible = f.presence > 0.002;
    if (f.mood !== previous) { previous = f.mood; since = 0; }
    since = still ? 10 : since + dt;
    const here = f.presence, open = smooth((here - 0.34) / 0.62), awake = 1 - w.unbound;
    const moving = still ? 0 : clamp(hypot(go.x, go.z) * 2.2);
    const ask = w['needs-you'], yes = w.approved, talk = voice.to(still ? 0.45 * w.speaking : f.voice, dt);
    const breath = still ? 0 : sin(t * 1.25), drift = still ? 0 : sin(t * 0.47);

    // Between visitors it tops up its own cup. Thinking is one long unhurried pour.
    const cycle = since % 19;
    const top = f.mood === 'idle' && !still && moving < 0.1 ? smooth((cycle - 9) / 1.4) * smooth((14.4 - cycle) / 1.3) : 0;
    const pour = pouring.to(max(w.thinking, top * w.idle) * open, dt);

    walk(f, still, moving);

    // Blend the poses, then fold or unfold the whole of it with its arrival.
    const v = poseNow.map((follow, i) => {
      let sum = 0;
      for (const mood in POSES) sum += POSES[mood as Mood][i] * w[mood as Mood];
      sum = mix(sum, POSES.thinking[i], top * w.idle);
      return follow.to(mix(SHUT[i], sum, open), dt);
    });
    const nod = nodding.to(yes * f.beat * 0.34 + 0.15 * talk * w.speaking, dt);
    const lift = tuck.to(w.listening * (1 - moving) * smooth((here - 0.95) / 0.05), dt);
    const height = STAND + v[0] + breath * 0.006 * awake + 0.006 * talk - 0.012 * moving - 0.03 * yes * f.beat;
    const bx = leanX.to(v[6] + 0.006 * drift + clamp(go.x * 0.05, -0.04, 0.04), dt);
    const bz = leanZ.to(-0.016 * w.listening - 0.012 * pour + 0.006 * breath * w.idle + clamp(go.z * 0.05, -0.04, 0.04), dt);
    const sway = stepping < 0 ? 0 : sin(PI * feet[stepping].u) * [-1, 1, 0][stepping];
    body.position.set(bx + 0.008 * sway, height, bz);
    body.rotation.set(v[1] + 0.006 * drift, 0.014 * drift, -clamp(go.x * 0.07, -0.06, 0.06) * moving + 0.012 * sway - 0.03 * lift, 'YXZ');
    body.updateMatrix();

    // Legs.
    for (let i = 0; i < 3; i++) {
      const p = feet[i], held = i === 0 ? lift : 0;
      hip.set(...HIPS[i]).applyMatrix4(body.matrix);
      foot.set(mix(p.x, 0.16, held), ANKLE + p.lift + held * (0.15 + 0.006 * breath), mix(p.z, 0.135, held));
      way.subVectors(foot, hip);
      const d = clamp(way.length(), 0.14, REACH);
      way.normalize();
      foot.copy(hip).addScaledVector(way, d);
      pole.set(...POLES[i]);
      pole.addScaledVector(way, -pole.dot(way)).normalize();
      const k = clamp((TIBIA * TIBIA + d * d - TARSUS * TARSUS) / (2 * TIBIA * d), -1, 1);
      knee.copy(hip).addScaledVector(way, TIBIA * k).addScaledVector(pole, TIBIA * sqrt(1 - k * k));
      const bone = (from: Vector3, to: Vector3) => {
        Y.subVectors(from, to).normalize();
        Z.set(...POLES[i]).addScaledVector(Y, -Y.dot(Z.set(...POLES[i]))).normalize();
        X.crossVectors(Y, Z);
        return m.makeBasis(X, Y, Z).setPosition(from);
      };
      bone(hip, knee);
      tibia.setMatrixAt(i, m);
      inlays.setMatrixAt(i, m);
      hips.setMatrixAt(i, m);
      caps.setMatrixAt(i, m.scale(scale.set(1, 1, 1)));
      bone(knee, foot);
      tarsus.setMatrixAt(i, m);
      tendon.setMatrixAt(i, m);
      hocks.setMatrixAt(i, m);
      caps.setMatrixAt(i + 3, m.scale(scale.set(0.64, 0.68, 0.68)));
      // Toes spread to take the weight and gather as the foot comes up.
      const air = clamp((p.lift + held * 0.15) / 0.05), out = [0.35, -0.35, 0][i];
      for (let n = 0; n < 4; n++) {
        const back = n === 3, fan = [0, 0.62, -0.62, PI][n] * (back ? 1 : mix(1, 0.4, air));
        q.setFromEuler(euler.set(back ? -0.45 * air : 0.75 * air, out + fan, 0, 'YXZ'));
        toes.setMatrixAt(i * 4 + n, m.compose(foot, q, scale.set(1, 1, back ? 0.62 : n ? 0.88 : 1)));
      }
      ankles.setMatrixAt(i, m.makeTranslation(foot.x, foot.y, foot.z));
    }
    for (const mesh of [tibia, inlays, hips, caps, tarsus, tendon, hocks, ankles, toes]) mesh.instanceMatrix.needsUpdate = true;

    // The cup stays level, and comes forward when it is offered.
    const given = offer.to(ask * open, dt);
    yoke.position.set(0, CUP[1] + 0.085 * given - 0.02 * (1 - open), CUP[2] + 0.012 * given);
    cup.rotation.set(-body.rotation.x, 0, -body.rotation.z);
    const full = clamp(0.62 + 0.38 * smooth(since / 6) * w.thinking + 0.2 * smooth((cycle - 10) / 4) * w.idle);
    tea.position.y = 0.012 + 0.02 * full;

    // Where the head goes, and how it turns.
    const look = f.look.yaw, visitor = clamp(look - STANCE, -0.95, 0.75);
    const aim = w.idle * (1 - top) * (0.4 * look - 0.16 + (still ? 0 : 0.13 * sin(t * 0.39))) + w.listening * visitor + w.speaking * (0.85 * visitor + 0.09 * (still ? 0 : sin(t * 1.3)))
      + ask * visitor + yes * 0.8 * visitor - w.unbound * 0.12;
    const headYaw = yaw.to(mix(-0.12, aim, open) + clamp(go.x * 0.5, -0.3, 0.3) * moving, dt);
    const pitch = v[4] + nod + 0.02 * breath + 0.5 * f.look.pitch * (w.listening + w.speaking + ask + 0.4 * w.idle * (1 - top));
    head.rotation.set(pitch, headYaw, roll.to(0.24 * w.listening - 0.07 * ask + 0.05 * w.speaking * (still ? 0 : sin(t * 0.9)), dt), 'YXZ');
    head.position.set(0.1 * sin(headYaw), v[2] + 0.006 * breath - 0.05 * nod, v[3] + 0.03 * nod);
    crest.rotation.x = crestSpring.to(0.27 * v[5] + 0.3 * talk * w.speaking + 0.16 * f.beat, dt) + 0.02 * breath;
    head.updateMatrix();

    // Bend the neck. Its handles open or close until the length is right.
    p3.set(0, -0.012, -0.056).applyMatrix4(head.matrix);
    p1.set(0, 0.3, mix(-0.2, -0.12, pour));
    p2.set(0, 0.07, -0.27).applyQuaternion(q.setFromEuler(head.rotation));
    let lo = 0.1, hi = 2.6;
    for (let n = 0; n < 12; n++) {
      const k = (lo + hi) / 2;
      let len = 0;
      prev.copy(NECK);
      for (let i = 1; i <= 14; i++) { bend(k, i / 14, at); len += at.distanceTo(prev); prev.copy(at); }
      if (len > LENGTH) hi = k; else lo = k;
    }
    const k = (lo + hi) / 2;
    ax.set(1, 0, 0);
    for (let j = 0; j <= ROWS; j++) {
      const s = j / ROWS;
      bend(k, s, at);
      bend(k, min(1, s + 0.004), tan).sub(bend(k, max(0, s - 0.004), v3)).normalize();
      ax.addScaledVector(tan, -ax.dot(tan)).normalize();
      ay.crossVectors(tan, ax);
      if (j === 0) at.addScaledVector(tan, -0.03);
      const r = mix(0.031, 0.0205, smooth(s * 1.15)) + 0.004 * exp(-(((s - 0.02) / 0.05) ** 2));
      for (let i = 0; i <= SIDES; i++) {
        const a = i / SIDES * TAU, c = cos(a), d = sin(a), n = j * (SIDES + 1) + i;
        v3.set(0, 0, 0).addScaledVector(ax, c).addScaledVector(ay, d);
        neckN.setXYZ(n, v3.x, v3.y, v3.z);
        neckAt.setXYZ(n, at.x + v3.x * r, at.y + v3.y * r, at.z + v3.z * r);
      }
      for (let e = 0; e < 2; e++) for (let i = 0; i <= 6; i++) {
        const a = i / 6 * TAU, wide = 0.0021 * sin(PI * mix(0.06, 0.94, s)), side = e ? -1 : 1, n = (e * (throatRows + 1) + j) * 7 + i;
        const o = r + wide * 0.8 * cos(a), h = wide * sin(a);
        throatAt.setXYZ(n, at.x + ax.x * o * side + ay.x * h, at.y + ax.y * o * side + ay.y * h, at.z + ax.z * o * side + ay.z * h);
      }
    }
    neckAt.needsUpdate = neckN.needsUpdate = throatAt.needsUpdate = true;

    // Tea falls under its own weight, whichever way the bill points.
    flow.value = smooth((pour - 0.86) / 0.12);
    stream.visible = flow.value > 0.02;
    m.multiplyMatrices(body.matrix, head.matrix);
    pourFrom.value.copy(TIP).applyMatrix4(m);
    at.copy(yoke.position).applyMatrix4(body.matrix);
    pourTo.value.set(mix(at.x, pourFrom.value.x, 0.4), at.y + tea.position.y, mix(at.z, pourFrom.value.z, 0.4));
    level = mix(0.78, 0.6, pour);
    fill.value = mix(-0.157, 0.157, level) + 0.002 * breath;

    // Colour and light. Amber waits, mint agrees.
    const pulse = still ? 1 : 0.86 + 0.14 * sin(t * 2.4), lamp = smooth((here - 0.45) / 0.45) * mix(0.3, 1, awake), n = f.night;
    rig.accent.value.copy(amber).lerp(mint, yes / (yes + ask + 1e-4));
    rig.accented.value = clamp(ask + yes) * 0.94;
    tint.copy(gold).lerp(amber, ask).lerp(mint, yes);
    const flash = 0.5 * f.beat * yes;
    eggGlow.value = lamp * (mix(0.6, 0.86, n) + 0.05 * breath + 0.22 * talk + flash) * mix(1, 0.72, clamp(ask + yes));
    headGlow.value = lamp * (mix(0.3, 0.68, n) + 0.1 * w.listening + 0.5 * talk + flash);
    jointGlow.value = lamp * (mix(0.62, 0.8, n) + flash);
    cupGlow.value = lamp * (0.86 + 0.18 * pour + 0.25 * ask * pulse + flash);
    line.value = lamp * mix(0.34, 0.4, n) * (1 + 0.5 * talk + 0.3 * ask * pulse + flash);
    throat.value = lamp * (0.72 + 0.25 * w.listening + 0.5 * talk + 0.35 * pour + flash);
    eye.value = mix(0.35, 1.35, awake) * smooth((here - 0.5) / 0.4);
    rig.cupTint.value.copy(warm).lerp(tint, clamp(ask + yes) * 0.8).multiplyScalar(cupGlow.value);
    rig.eggTint.value.copy(warm).lerp(tint, clamp(ask + yes) * 0.6).multiplyScalar(eggGlow.value * 0.8);
    rig.cupAt.value.set(at.x, at.y + 0.06, at.z);
    rig.eggAt.value.set(...EGG).applyMatrix4(body.matrix);
    rig.night.value = n;
    rig.clock.value = t;
    rig.ripple.value = stir.to(flow.value * 0.7 + 0.35 * talk + 0.3 * f.beat, dt);
    rig.cut.value = here < 0.5 ? 1.12 * smooth(here / 0.5) : 9;

    // The constellation, redrawn as one stroke at every change.
    const shown = smooth((here - 0.7) / 0.3);
    chart.position.set(at.x, 1.455 + 0.008 * breath, at.z + 0.055);
    wisp.position.set(at.x, at.y + 0.036, at.z);
    rise.value = 1.58 - wisp.position.y;
    mist.uniforms.sway.value = clamp(go.x * 0.9, -0.5, 0.5) * moving;
    const figure = FIGURES[f.mood], ease = still ? 1 : 1 - exp(-dt * 5.2), turn = still ? 0.2 : f.mood === 'thinking' ? t * 0.42 : 0, sy = still ? 0.22 : 0.34 * sin(t * 0.5);
    for (let i = 0; i < STARS; i++) {
      let [x, y, z] = figure[i];
      if (f.mood === 'speaking') y *= 0.35 + 2.5 * talk * sin(PI * (i + 0.6) / STARS);
      if (f.mood === 'needs-you' && !still) { const a = 0.13 * sin(t * 2.4); [x, y] = [x * cos(a) - (y - 0.9) * sin(a), 0.9 + x * sin(a) + (y - 0.9) * cos(a)]; }
      if (turn) [x, y] = [x * cos(turn) + y * sin(turn), y * cos(turn) - x * sin(turn)];
      if (!still) { x += 0.018 * sin(t * 0.7 + i * 2.1); y += 0.024 * sin(t * 0.6 + i * 1.3); }
      [x, z] = [x * cos(sy) + z * sin(sy), z * cos(sy) - x * sin(sy)];
      v3.set(x - go.x * 0.35 * moving, y, z);
      stars[i].lerp(v3, ease);
    }
    sky.drawn.value = still ? 1.1 : min(1.1, 0.12 + since / 1.7) * shown;
    sky.closed.value = CLOSED[f.mood];
    sky.tint.value.copy(tint);
    sky.level.value = shown * awake * mix(0.98, 0.9, n) * (1 + 0.3 * flash);
    chart.visible = wisp.visible = sky.level.value > 0.01;
    halo.position.set(at.x, at.y + 0.05, at.z);
    halo.material.color.copy(tint);
    halo.material.opacity = 0.34 * cupGlow.value * (0.6 + 0.4 * n);
    potHalo.position.copy(rig.eggAt.value);
    potHalo.material.color.copy(tint);
    potHalo.material.opacity = eggGlow.value * mix(0.14, 0.3, n);
  }
  return { root: actor, update };
}
