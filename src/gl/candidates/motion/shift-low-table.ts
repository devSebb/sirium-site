import {
  AdditiveBlending, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshStandardMaterial, Object3D, PlaneGeometry,
  RGBADepthPacking, ShaderMaterial, Vector3, type Material,
} from 'three';
import { Follow, Spring, TONE as T, glow, type Candidate, type Frame, type Mood } from '../kit';

/**
 * Low Table. A walnut, leather and travertine side table that walks.
 *
 * The body frame has its origin at the centre of the stone's upper face. The long axis is Z, the
 * neck stands at the far (-Z) end and the head reaches forward over the cup. It rests at three
 * quarters to the visitor. The top never tilts: every foot is planted in the floor's frame and
 * four two-bone legs take up the difference. The bronze rod beside each thigh is a true
 * parallelogram, so its length is constant and the rocker at the knee always stays level.
 */
const { PI, sin, cos, min, max, abs, sqrt, hypot, sign, exp, atan2 } = Math;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

type P3 = [number, number, number];
const WIDE = 0.2, LONG = 0.37, ROUND = 0.14;
const HIP = { x: 0.227, y: -0.086, z: 0.25 };
const THIGH = 0.27, SHIN = 0.325, ANKLE = 0.034, REACH = (THIGH + SHIN) * 0.992;
const CRANK: P3 = [0, -0.012, -0.047];
const LUG: P3 = [0, -0.158, -0.017];
const NECK = { y: 0.264, z: -0.314 };
const CUP = { x: -0.045, z: 0.17 };
const PIVOT = { x: 0.15, z: -0.15 }, TONGUE = 0.125;
const STANCE = -0.7;

// Surfaces -------------------------------------------------------------------------------------

/** Collects closed surfaces. `grain` is the position in the board, hide or block it was cut from. */
class Solid {
  private at: number[] = [];
  private grain: number[] = [];
  private uv: number[] = [];
  private index: number[] = [];

  patch(cols: number, rows: number, draw: (u: number, v: number) => P3, grain?: (p: P3, v: number) => P3) {
    const base = this.at.length / 3, first = this.index.length, c: P3 = [0, 0, 0];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const p = draw(i / cols, j / rows);
      this.at.push(...p);
      this.grain.push(...(grain ? grain(p, j / rows) : p));
      this.uv.push(i / cols, j / rows);
      for (let k = 0; k < 3; k++) c[k] += p[k] / ((cols + 1) * (rows + 1));
      if (i === cols || j === rows) continue;
      const a = base + j * (cols + 1) + i, b = a + 1, d = a + cols + 1;
      this.index.push(a, b, d + 1, a, d + 1, d);
    }
    // Wind every solid outward, whichever way it was drawn.
    let volume = 0;
    const q = (n: number, k: number) => this.at[this.index[n] * 3 + k] - c[k];
    for (let n = first; n < this.index.length; n += 3) {
      volume += q(n, 0) * (q(n + 1, 1) * q(n + 2, 2) - q(n + 1, 2) * q(n + 2, 1))
        + q(n, 1) * (q(n + 1, 2) * q(n + 2, 0) - q(n + 1, 0) * q(n + 2, 2))
        + q(n, 2) * (q(n + 1, 0) * q(n + 2, 1) - q(n + 1, 1) * q(n + 2, 0));
    }
    if (volume < 0) for (let n = first; n < this.index.length; n += 3) {
      [this.index[n], this.index[n + 1]] = [this.index[n + 1], this.index[n]];
    }
    return this;
  }

  /** Turned work. The profile is [radius, height]; `place` maps it from its own upright axis. */
  turn(profile: [number, number][], place: (p: P3) => P3 = p => p, sides = 36) {
    return this.patch(sides, profile.length - 1, (u, v) => {
      const [r, y] = profile[Math.round(v * (profile.length - 1))];
      return place([r * sin(u * 2 * PI), y, r * cos(u * 2 * PI)]);
    });
  }

  /** Shaped timber. Rows are [y, z, half thickness in x, half depth], splined, in the YZ plane.
   * `eyes` rounds an end into the knuckle of a joint; otherwise it is cut off with a small bevel. */
  limb(rows: number[][], { x = 0, eyes = [0, 0], square = 3.2, flat = 1, sides = 28, detail = 5, bevel = 0.0025 } = {}) {
    const line: number[][] = [];
    const last = rows.length - 1;
    for (let j = 0; j <= last * detail; j++) {
      const i = min(last - 1, Math.floor(j / detail)), k = j / detail - i;
      line.push(rows[0].map((_, n) => {
        const b = rows[i][n], c = rows[i + 1][n];
        const a = i ? rows[i - 1][n] : 2 * b - c, d = i + 2 <= last ? rows[i + 2][n] : 2 * c - b;
        return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
      }));
    }
    const heading = line.map((_, j) => {
      const a = line[max(0, j - 1)], b = line[min(line.length - 1, j + 1)];
      const l = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    });
    // [y, z, a, b, ty, tz]
    const all = line.map((r, j) => [...r, ...heading[j]]);
    const cap = (end: number[], out: number, eye: number) => {
      const [y, z, a, b, ty, tz] = end;
      const rows: number[][] = [];
      const push = (s: number, ka: number, kb: number) => rows.push([y + ty * s * out, z + tz * s * out, a * ka, b * kb, ty, tz]);
      if (eye) for (let k = 1; k <= 7; k++) push(b * sin(k * PI / 14), k === 7 ? 0.9 : 1, max(0.02, cos(k * PI / 14)));
      else {
        push(bevel * 0.7, 1 - 0.3 * bevel / a, 1 - 0.3 * bevel / b);
        push(bevel, 1 - bevel / a, 1 - bevel / b);
      }
      push(eye ? b : bevel, 0, 0);
      return rows;
    };
    const path = [...cap(all[0], -1, eyes[0]).reverse(), ...all, ...cap(all[all.length - 1], 1, eyes[1])];
    const travelled = [0];
    for (let j = 1; j < path.length; j++) travelled.push(travelled[j - 1] + hypot(path[j][0] - path[j - 1][0], path[j][1] - path[j - 1][1]));
    let along = 0, across = 0, deep = 0;
    return this.patch(sides, path.length - 1, (u, v) => {
      const j = Math.round(v * (path.length - 1));
      const [y, z, a, b, ty, tz] = path[j];
      const c = cos(u * 2 * PI), s = sin(u * 2 * PI);
      across = a * sign(c) * abs(c) ** (2 / square);
      deep = max(-flat * b, b * sign(s) * abs(s) ** (2 / square));
      along = travelled[j];
      return [x + across, y + tz * deep, z - ty * deep];
    }, () => [along, across + x, deep]);
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.at, 3));
    g.setAttribute('grain', new Float32BufferAttribute(this.grain, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

/** The plan of the table: [x, z, normal x, normal z] at even steps around the edge. */
const PLAN = (() => {
  const out: number[][] = [];
  const cx = WIDE - ROUND, cz = LONG - ROUND, arc = ROUND * PI / 2;
  const total = 4 * (cx + cz + arc);
  for (let i = 0; i <= 144; i++) {
    let s = i / 144 * total, q = 0;
    for (; q < 3 && s > (q % 2 ? 2 * cz : 2 * cx) + arc; q++) s -= (q % 2 ? 2 * cz : 2 * cx) + arc;
    // Sides in turn: front (+Z), right (+X), back, left. Each is a straight and then its corner.
    const half = q % 2 ? cz : cx, t = min(s, 2 * half) - half, a = max(0, s - 2 * half) / ROUND;
    const x = t + ROUND * sin(a), z = (q % 2 ? cx : cz) + ROUND * cos(a);
    const c = [1, 0, -1, 0][q], d = [0, 1, 0, -1][q];
    out.push([x * c + z * d, -x * d + z * c, sin(a) * c + cos(a) * d, -sin(a) * d + cos(a) * c]);
  }
  return { points: out, total };
})();

/** A slab with the table's plan. Rows are [offset from the edge, height]. It closes over both faces. */
function slab(solid: Solid, rows: [number, number][]) {
  const all: [number, number, number][] = [
    [0, rows[0][1], 0], [-0.1, rows[0][1], 1], ...rows.map(([o, y]): [number, number, number] => [o, y, 1]),
    [-0.1, rows[rows.length - 1][1], 1], [0, rows[rows.length - 1][1], 0],
  ];
  return solid.patch(144, all.length - 1, (u, v) => {
    const [x, z, nx, nz] = PLAN.points[Math.round(u * 144)];
    const [o, y, k] = all[Math.round(v * (all.length - 1))];
    return [(x + nx * o) * k, y, (z + nz * o) * k];
  }, ([x, y, z]) => [z, x, y]);
}

// Materials ------------------------------------------------------------------------------------

const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float fbm(vec3 p) { return .54*noise(p)+.29*noise(p*2.03+7.1)+.17*noise(p*4.1+3.7); }`;

/** What each material does with its own millimetres. Sets `tone`, `rough` and `relief` (mm). */
const CRAFT = {
  walnut: /* glsl */ `
    vec3 g = vGrain*1000. + vSeed*vec3(311.,17.,29.);
    float warp = 9.*(noise(vec3(g.x*.009,g.yz*.03))-.5) + 2.2*noise(vec3(g.x*.03,g.yz*.11));
    float r = length(g.yz+vec2(31.,57.))+warp;
    float fw = fwidth(r)/3.6;
    float ring = fract(r/3.6+.35*noise(vec3(g.x*.02,g.yz*.3))), late = smoothstep(.25,.93,ring)*(1.-smoothstep(.93,1.,ring));
    late = mix(late,.42,smoothstep(.25,.8,fw));
    float fibre = noise(vec3(g.x*.05,g.yz*1.5));
    float pore = smoothstep(.71,.86,noise(vec3(g.x*.085,g.yz*2.2+9.)))*(1.-smoothstep(.3,.9,fwidth(g.y)+fwidth(g.z)));
    float cloud = noise(vec3(g.x*.006,g.yz*.02+4.));
    tone = mix(vec3(.15,.062,.031),vec3(.083,.031,.0155),(.3+.4*cloud)*late);
    tone *= .7+.55*cloud+.42*(fibre-.5);
    tone *= 1.-.6*pore;
    rough = .4+.16*fibre+.2*pore;
    relief = -.09*pore-.012*late;`,
  leather: /* glsl */ `
    vec3 g = vGrain*1000.;
    float cell = noise(g*.85)*.6+noise(g*1.9)*.4;
    float wear = fbm(g*.021);
    float fade = 1.-smoothstep(.3,1.1,fwidth(g.x)+fwidth(g.y));
    tone = mix(vec3(.068,.0085,.0105),vec3(.1,.0145,.0145),smoothstep(.3,.75,wear));
    tone *= .84+.32*cell*fade;
    rough = .43+.2*(1.-wear);
    relief = .1*cell*fade+.25*wear;`,
  hide: /* glsl */ `
    float wear = fbm(vGrain*160.);
    tone = mix(vec3(.022,.011,.009),vec3(.055,.026,.018),wear);
    rough = .62; relief = .3*wear;`,
  stone: /* glsl */ `
    vec3 g = vGrain*1000.;
    float drift = 16.*fbm(vec3(g.x*.006,g.y*.02,g.z*.02));
    float vein = fbm(vec3(g.x*.007,(g.y+drift)*.12,g.z*.12+3.));
    float fine = noise(vec3(g.x*.018,(g.y+drift)*.52,g.z*.5));
    float open = smoothstep(.60,.7,noise(vec3(g.x*.045,(g.y+drift)*.24,g.z*.25)));
    float pit = open*smoothstep(.64,.8,noise(vec3(g.x*.13,g.y*.42,g.z*.42)+11.));
    tone = mix(vec3(.56,.435,.31),vec3(.33,.215,.135),smoothstep(.34,.68,vein));
    tone = mix(tone,vec3(.68,.575,.45),.42*smoothstep(.5,.85,fine));
    tone *= 1.-.5*pit;
    rough = .33+.4*pit+.12*fine;
    relief = -.32*pit;`,
  brass: /* glsl */ `
    float wear = fbm(vGrain*90.+vSeed*3.);
    tone = mix(vec3(.62,.395,.155),vec3(.40,.225,.088),smoothstep(.4,.8,wear));
    rough = .24+.24*wear; relief = 0.;`,
  dial: /* glsl */ `
    float r = length(vGrain.xz)*1000.;
    float lathe = noise(vec3(r*2.6,0.,0.));
    float a = atan(vGrain.x,vGrain.z);
    tone = mix(vec3(.72,.46,.17),vec3(.46,.27,.10),.5+.5*cos(2.*a+.7))*(.86+.26*lathe);
    rough = .25+.12*lathe; relief = .025*lathe;`,
  porcelain: /* glsl */ `
    tone = vec3(.82,.775,.69); rough = .16; relief = 0.;`,
  coffee: /* glsl */ `
    float r = length(vGrain.xz)*1000.;
    float swirl = fbm(vec3(vGrain.xz*120.+.6*sin(r*.2+clock*.12),clock*.05));
    tone = mix(vec3(.21,.075,.018),vec3(.47,.215,.062),smoothstep(.35,.7,swirl+.018*(r-18.)));
    rough = .13; relief = ripple*.5*sin(r*.7-clock*15.);`,
};

interface Rig { [name: string]: { value: unknown } }

const PLACE = /* glsl */ `
  #include <project_vertex>
  vec4 rigAt = vec4(transformed,1.);
  #ifdef USE_INSTANCING
    rigAt = instanceMatrix*rigAt;
  #endif
  vRig = (toRig*modelMatrix*rigAt).xyz;`;

function crafted(kind: keyof typeof CRAFT, rig: Rig) {
  const metal = kind === 'brass' || kind === 'dial';
  const m = new MeshStandardMaterial({ metalness: kind === 'dial' ? 0.55 : metal ? 0.88 : 0, envMapIntensity: metal ? 1.5 : 1 });
  m.customProgramCacheKey = () => 'low-table-' + kind;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, rig);
    s.vertexShader = ('uniform mat4 toRig; attribute vec3 grain; varying vec3 vGrain,vRig,vFace; varying float vSeed;\n' + s.vertexShader)
      .replace('#include <project_vertex>', PLACE + /* glsl */ `
        vGrain = grain; vSeed = 0.;
        vec3 rigN = objectNormal;
        #ifdef USE_INSTANCING
          rigN = mat3(instanceMatrix)*rigN; vSeed = float(gl_InstanceID);
        #endif
        vFace = mat3(toRig*modelMatrix)*rigN;`);
    s.fragmentShader = (/* glsl */ `
      uniform vec3 lampA,lampB,lampDown,lampTint,sparkAt,sparkTint;
      uniform float lampFocus,lampTight,cut,clock,ripple;
      varying vec3 vGrain,vRig,vFace; varying float vSeed;
      vec3 tone; float rough,relief;
      ${NOISE}
      ` + s.fragmentShader)
      .replace('#include <color_fragment>', `if (vRig.y > cut) discard;\n${CRAFT[kind]}\ndiffuseColor.rgb = tone;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition);
        vec3 r1 = cross(sy,normal), r2 = cross(normal,sx);
        float det = dot(sx,r1)*faceDirection;
        vec3 slope = sign(det)*(dFdx(relief)*r1+dFdy(relief)*r2)*-.001;
        normal = normalize(abs(det)*normal-slope);`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        // The lamp in the head is a line. It lights whatever the head passes over.
        vec3 face = normalize(vFace), ab = lampB-lampA;
        float t = clamp(dot(vRig-lampA,ab)/dot(ab,ab),0.,1.);
        vec3 way = lampA+ab*t-vRig; float d2 = dot(way,way); way /= sqrt(d2);
        float aim = smoothstep(.05,.8,dot(-way,lampDown));
        float pull = (t-lampFocus)/.2;
        float power = mix(1.,2.3*exp(-pull*pull),lampTight);
        totalEmissiveRadiance += mix(tone,vec3(.25),.15)*lampTint*power*aim*max(0.,dot(face,way))*.03/(d2+.012);
        way = sparkAt-vRig; d2 = dot(way,way); way /= sqrt(d2);
        totalEmissiveRadiance += mix(tone,vec3(.3),.6)*sparkTint*${kind === 'dial' ? '.12' : '1.'}*(.25+.75*max(0.,dot(face,way)))*.0035/(d2+.0018);
        totalEmissiveRadiance += vec3(1.,.66,.3)*1.8*exp(-abs(vRig.y-cut)*110.);`);
  };
  return m;
}

function shade(rig: Rig) {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  m.customProgramCacheKey = () => 'low-table-shade';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { toRig: rig.toRig, cut: rig.cut });
    s.vertexShader = ('uniform mat4 toRig; varying vec3 vRig;\n' + s.vertexShader).replace('#include <project_vertex>', PLACE);
    s.fragmentShader = ('uniform float cut; varying vec3 vRig;\n' + s.fragmentShader)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vRig.y > cut) discard;');
  };
  return m;
}

/** A strip of light. A bead of brightness can gather anywhere along it, or it can carry a voice. */
function inlay(rig: Rig, loop: boolean) {
  const own = {
    tint: { value: new Color(T.light) }, level: { value: 1 }, focus: { value: 0.5 }, tight: { value: 0 }, wave: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms: { ...own, toRig: rig.toRig, cut: rig.cut, clock: rig.clock },
    vertexShader: /* glsl */ `
      uniform mat4 toRig; varying vec2 at; varying float high;
      void main() { at = uv; high = (toRig*modelMatrix*vec4(position,1.)).y;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float level,focus,tight,wave,cut,clock; varying vec2 at; varying float high;
      void main() {
        if (high > cut) discard;
        float u = ${loop ? 'at.x' : 'at.y'}, d = ${loop ? 'abs(fract(u-focus+.5)-.5)/.085' : '(u-focus)/.15'};
        float b = level*mix(1.,.24+2.1*exp(-d*d),tight);
        b *= 1.+wave*(.75*sin(u*${loop ? '37.699' : '19.'}-clock*8.)+.25);
        vec3 c = tint*b+vec3(1.,.93,.8)*.5*smoothstep(.75,2.2,b);
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  return { material, own };
}

function steam(rig: Rig) {
  return new ShaderMaterial({
    uniforms: { clock: rig.clock, strength: { value: 1 }, sway: { value: 0 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 at;
      void main() { at = uv;
        vec4 p = modelViewMatrix*vec4(0.,position.y,0.,1.); p.x += position.x;
        gl_Position = projectionMatrix*p; }`,
    fragmentShader: /* glsl */ `
      uniform float clock,strength,sway; varying vec2 at;
      ${NOISE}
      void main() {
        float y = at.y, x = at.x-.5, a = 0.;
        for (int i=0;i<3;i++) {
          float k = float(i);
          float path = (.05+.3*y)*(noise(vec3(y*2.7-clock*.42,k*7.3,clock*.13))-.5)*1.5+(k-1.)*.05*(1.-y)-sway*y*y;
          float w = .012+.06*y*noise(vec3(y*3.-clock*.5,k*3.1,2.));
          float d = (x-path)/w;
          a += exp(-d*d)*(.35+.65*noise(vec3(y*4.-clock*.8,k*5.,8.)))*(.62-.12*k);
        }
        a *= smoothstep(0.,.1,y)*pow(1.-y,1.35)*smoothstep(.5,.36,abs(x))*strength;
        gl_FragColor = vec4(vec3(.95,.86,.75)*a,a);
        #include <colorspace_fragment>
      }`,
  });
}

// Performance ---------------------------------------------------------------------------------

interface Foot { x: number; z: number; fromX: number; fromZ: number; u: number; lift: number; load: number }
const LEGS = [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
/** Legs that swing together at a walk: front right with back left, front left with back right. */
const PAIR = [0, 1, 1, 0];

export function create(): Candidate {
  const root = new Group(), body = new Group();
  root.add(body);
  const rig = {
    toRig: { value: new Matrix4() }, cut: { value: 9 }, clock: { value: 0 }, ripple: { value: 0 },
    lampA: { value: new Vector3() }, lampB: { value: new Vector3(0, 0, 1) }, lampDown: { value: new Vector3(0, -1, 0) },
    lampTint: { value: new Color() }, lampFocus: { value: 0.5 }, lampTight: { value: 0 },
    sparkAt: { value: new Vector3() }, sparkTint: { value: new Color() },
  };
  const walnut = crafted('walnut', rig), leather = crafted('leather', rig), brass = crafted('brass', rig);
  const hide = crafted('hide', rig), depth = shade(rig), depthMany = shade(rig);
  const locate = () => { rig.toRig.value.copy(root.matrixWorld).invert(); };
  const place = <M extends Mesh>(mesh: M, parent: Object3D) => {
    mesh.onBeforeRender = locate;
    mesh.onBeforeShadow = locate;
    mesh.customDepthMaterial = mesh instanceof InstancedMesh ? depthMany : depth;
    parent.add(mesh);
    return mesh;
  };
  const solid = (parent: Object3D, material: Material, build: (s: Solid) => void) => {
    const s = new Solid();
    build(s);
    return place(new Mesh(s.geometry(), material), parent);
  };
  const many = (count: number, material: Material, build: (s: Solid) => void, parent: Object3D = root) => {
    const s = new Solid();
    build(s);
    const mesh = new InstancedMesh(s.geometry(), material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    return place(mesh, parent);
  };

  // The top: vein-cut travertine with an eased edge, over a hand-stitched apron.
  solid(body, crafted('stone', rig), s => slab(s, [
    [-0.004, -0.026], [-0.0012, -0.0248], [0, -0.022], [0, -0.012], [-0.0006, -0.0055], [-0.0024, -0.0018], [-0.006, 0],
  ]));
  solid(body, leather, s => slab(s, [
    [-0.011, -0.033], [-0.0065, -0.0325], [-0.0045, -0.035], [-0.0048, -0.038], [-0.0062, -0.0405], [-0.0052, -0.05],
    [-0.0046, -0.07], [-0.0052, -0.092], [-0.0062, -0.1015], [-0.0048, -0.104], [-0.0046, -0.107], [-0.0068, -0.1095], [-0.012, -0.11],
  ]));
  const seam = inlay(rig, true), strip = inlay(rig, false);
  solid(body, seam.material, s => slab(s, [[-0.0085, -0.0335], [-0.0075, -0.0325], [-0.0075, -0.027], [-0.0085, -0.0255]]));

  // Walnut that rides with the top: the reveal under the apron and the swept neck.
  solid(body, walnut, s => {
    slab(s, [[-0.034, -0.126], [-0.022, -0.1255], [-0.014, -0.121], [-0.011, -0.115], [-0.012, -0.109]]);
    s.limb([
      [-0.112, -0.384, 0.027, 0.024], [-0.05, -0.394, 0.0265, 0.031], [0.04, -0.4, 0.0235, 0.0315], [0.125, -0.395, 0.0195, 0.0265],
      [0.19, -0.368, 0.0165, 0.0215], [0.236, -0.322, 0.0155, 0.018],
    ], { square: 2.7, detail: 7 });
  });
  const across = (x: number, y: number, z: number, way: number) => ([a, b, c]: P3): P3 => [x + way * b, y + a, z + c];
  const PIN: [number, number][] = [[0, 0.0052], [0.0036, 0.0052], [0.0042, 0.0036], [0.0062, 0.0036], [0.0068, 0.0056],
    [0.0128, 0.0056], [0.0148, 0.0044], [0.0158, 0.002], [0.0158, -0.004], [0, -0.004]];
  solid(body, brass, s => {
    // Arched housings let into the leather carry the shoulders.
    for (const [x, z] of LEGS) {
      s.limb([[-0.121, z * HIP.z, 0.0055, 0.041], [-0.1, z * HIP.z, 0.0055, 0.041], [HIP.y, z * HIP.z, 0.0055, 0.041]],
        { x: x * 0.2, eyes: [0, 1], square: 6, detail: 2 });
      s.turn([[0, 0], [0.02, 0], [0.021, 0.002], [0.021, 0.01], [0, 0.01]], across(x * 0.2, HIP.y, z * HIP.z, x));
    }
    s.limb([[-0.117, -0.383, 0.03, 0.026], [-0.103, -0.385, 0.03, 0.0275]], { square: 2.9, detail: 2 });
    s.turn([[0, -0.034], [0.0165, -0.033], [0.0175, -0.03], [0.0175, -0.017], [0.0155, -0.0155], [0.0155, -0.0135], [0.0175, -0.012],
      [0.0175, 0], [0.016, 0.002], [0, 0.002]], ([x, y, z]) => [x, NECK.y + y, NECK.z + z]);
    s.turn([[0, 0], [0.0145, 0], [0.0155, 0.001], [0.0155, 0.006], [0.0145, 0.0074], [0.006, 0.0074], [0.0052, 0.0094], [0, 0.0098]],
      ([x, y, z]) => [PIVOT.x + x, y, PIVOT.z + z]);
  });

  // Saddle stitching: two courses around the apron, and one over every shoulder.
  const stamp = new Object3D();
  const rowLength = Math.round(PLAN.total / 0.0112), arc = 13;
  const thread = new MeshStandardMaterial({ color: 0xc9a070, roughness: 0.8 });
  const stitches = new InstancedMesh(new Solid().turn(
    [[0, -0.0037], [0.0008, -0.0031], [0.001, 0], [0.0008, 0.0031], [0, 0.0037]], p => p, 6).geometry(), thread, rowLength * 2 + arc * 4);
  let sewn = 0;
  const sew = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => {
    stamp.position.set(x, y, z);
    stamp.quaternion.setFromUnitVectors(Object3D.DEFAULT_UP, new Vector3(dx, dy, dz).normalize());
    stamp.updateMatrix();
    stitches.setMatrixAt(sewn++, stamp.matrix);
  };
  for (let i = 0; i < rowLength; i++) {
    const f = i / rowLength * 144, a = PLAN.points[Math.floor(f)], b = PLAN.points[Math.floor(f) + 1], k = f % 1;
    const [x, z, nx, nz] = a.map((v, n) => mix(v, b[n], k));
    for (const y of [-0.0445, -0.0975]) sew(x - nx * 0.0052, y, z - nz * 0.0052, nz, 0.18, -nx);
  }
  for (const [x, z] of LEGS) for (let i = 0; i < arc; i++) {
    const a = mix(-1.5, 1.5, i / (arc - 1));
    sew(x * 0.1955, HIP.y - 0.004 + 0.047 * cos(a), z * HIP.z + 0.047 * sin(a), 0, -sin(a), cos(a));
  }
  body.add(stitches);

  // The espresso.
  const handle: number[][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = mix(-1.25, 1.35, i / 8);
    handle.push([0.0375 + 0.0165 * sin(a), 0.027 + 0.021 * cos(a), 0.0034 + 0.0012 * abs(sin(a)), 0.0026]);
  }
  solid(body, crafted('porcelain', rig), s => {
    const at = ([x, y, z]: P3): P3 => [CUP.x + x, y, CUP.z + z];
    s.turn([[0, 0], [0.026, 0], [0.028, 0.0015], [0.03, 0.0035], [0.045, 0.0062], [0.058, 0.0108], [0.0598, 0.0122], [0.0592, 0.0134],
      [0.057, 0.0132], [0.044, 0.0088], [0.028, 0.0062], [0.0225, 0.0062], [0.0215, 0.0052], [0, 0.0052]], at, 56);
    s.turn([[0, 0.006], [0.0175, 0.006], [0.0185, 0.0075], [0.0185, 0.0095], [0.0225, 0.0135], [0.0275, 0.023], [0.0305, 0.036],
      [0.0325, 0.05], [0.0338, 0.0615], [0.0336, 0.0628], [0.0326, 0.0628], [0.0316, 0.0605], [0.03, 0.046], [0.026, 0.026], [0.018, 0.016], [0, 0.014]], at, 56);
    // Its handle is turned to the reader's hand.
    const h = new Solid().limb(handle, { square: 2, sides: 12, detail: 3, bevel: 0.001 }).geometry().getAttribute('position');
    const cols = 12, rows = h.count / (cols + 1) - 1, turn = -1.15;
    s.patch(cols, rows, (u, v) => {
      const n = Math.round(v * rows) * (cols + 1) + Math.round(u * cols), x = h.getX(n), z = h.getZ(n);
      return at([x * cos(turn) + z * sin(turn), h.getY(n), z * cos(turn) - x * sin(turn)]);
    });
  });
  const coffee = solid(body, crafted('coffee', rig), s => s.turn([[0, -0.003], [0.0308, -0.003], [0.0312, 0], [0.024, 0], [0.016, 0], [0.008, 0], [0, 0]]));
  coffee.position.set(CUP.x, 0.0555, CUP.z);
  const wisp = steam(rig);
  const vapour = new Mesh(new PlaneGeometry(0.13, 0.21).translate(0, 0.105, 0), wisp);
  vapour.position.set(CUP.x, 0.058, CUP.z);
  body.add(vapour);

  // The task disc on its pivoting tongue. The arm lies along +Z.
  const arm = new Group(), dial = new Group();
  arm.position.set(PIVOT.x, 0.0032, PIVOT.z);
  dial.position.set(0, 0, TONGUE);
  arm.add(dial);
  body.add(arm);
  solid(arm, brass, s => {
    s.limb([[0.0015, 0, 0.0058, 0.0014], [0.0015, 0.03, 0.0042, 0.0014], [0.0015, TONGUE - 0.045, 0.0052, 0.0014], [0.0015, TONGUE - 0.02, 0.0075, 0.0014]],
      { square: 4, sides: 16, bevel: 0.0008 });
  });
  solid(dial, crafted('dial', rig), s => s.turn([[0, 0.001], [0.044, 0.001], [0.0485, 0.0022], [0.05, 0.0042], [0.05, 0.0092], [0.0488, 0.0108], [0.0465, 0.0112],
    [0.0452, 0.0102], [0.0392, 0.0102], [0.038, 0.0108], [0.02, 0.0108], [0.0045, 0.0108], [0.004, 0.0098], [0, 0.0098]], undefined, 72));
  const mark = inlay(rig, true);
  mark.own.wave.value = 0;
  // An enamel channel in the face, and a hairline round the edge so it reads from table height.
  solid(dial, mark.material, s => {
    s.turn([[0.0394, 0.0095], [0.0395, 0.0109], [0.045, 0.0109], [0.0451, 0.0095], [0.0394, 0.0095]], undefined, 72);
    s.turn([[0.0495, 0.0055], [0.0507, 0.0058], [0.0507, 0.0076], [0.0495, 0.0079], [0.0495, 0.0055]], undefined, 72);
  });
  const spark = glow(T.amber, 0.3, 0);
  spark.position.y = 0.016;
  dial.add(spark);

  // The head: one long shuttle of walnut with a line of light let into its underside.
  const swivel = new Group(), head = new Group();
  swivel.position.set(0, NECK.y, NECK.z);
  swivel.add(head);
  body.add(swivel);
  solid(head, walnut, s => s.limb([
    [0.036, -0.018, 0.036, 0.0305], [0.0375, 0.03, 0.041, 0.0345], [0.039, 0.14, 0.0405, 0.0345], [0.0405, 0.3, 0.036, 0.0315], [0.042, 0.468, 0.029, 0.0265],
  ], { square: 2.55, flat: 0.8, sides: 44, detail: 7, bevel: 0.0045 }));
  solid(head, brass, s => {
    s.limb([[0.0352, -0.036, 0.0335, 0.0275], [0.0355, -0.028, 0.0368, 0.0308], [0.0358, -0.019, 0.0384, 0.0325], [0.036, -0.0125, 0.0385, 0.0325]],
      { square: 2.55, flat: 0.86, sides: 48, bevel: 0.006 });
    s.turn([[0, 0], [0.0165, 0], [0.0175, 0.0015], [0.0155, 0.006], [0.012, 0.012], [0, 0.014]]);
    for (const x of [-1, 1]) s.turn(PIN.map(([r, y]) => [r * 0.62, y * 0.7]), across(x * 0.0372, 0.034, -0.027, x), 24);
  });
  solid(head, strip.material, s => s.limb([[0.0068, 0.03, 0.0085, 0.0034], [0.0095, 0.2, 0.0095, 0.0034], [0.0185, 0.448, 0.006, 0.0034]],
    { square: 2.4, sides: 18, bevel: 0.001 }));
  const halo = glow(T.light, 0.2, 0);
  head.add(halo);

  // Four legs. Local frames: Y up the link, Z out towards the knee, X along the pins.
  const thigh = many(4, walnut, s => s.limb([
    [0, 0, 0.0155, 0.0305], [-0.045, -0.0035, 0.0165, 0.0285], [-0.1, -0.007, 0.0155, 0.024], [-0.16, -0.002, 0.0135, 0.0205],
    [-0.215, 0.0045, 0.0105, 0.0205], [-THIGH, 0, 0.0085, 0.025],
  ], { eyes: [1, 1] }));
  const shin = many(4, walnut, s => {
    s.limb([[-0.034, 0.0015, 0.0155, 0.0225], [-0.075, 0.009, 0.0155, 0.0225], [-0.14, 0.0135, 0.0135, 0.0185], [-0.21, 0.0095, 0.0112, 0.0143], [-SHIN + 0.034, 0.0015, 0.0098, 0.0108]]);
    for (const x of [-1, 1]) s.limb([[0, 0, 0.0036, 0.0255], [-0.035, 0.0018, 0.0036, 0.0232], [-0.07, 0.0082, 0.0036, 0.019], [-0.11, 0.012, 0.0024, 0.0095]],
      { x: x * 0.0132, eyes: [1, 1] });
  });
  const thighPins = many(4, brass, s => {
    for (const x of [-1, 1]) s.turn(PIN, across(x * 0.0165, 0, 0, x));
  });
  const shinPins = many(4, brass, s => {
    for (const x of [-1, 1]) s.turn(PIN.map(([r, y]) => [r * 0.84, y]), across(x * 0.0172, 0, 0, x), 30);
    s.turn([[0, 0.038], [0.0118, 0.038], [0.0135, 0.0365], [0.0135, 0.032], [0.0125, 0.031], [0.0125, 0.0165], [0.0138, 0.0155], [0.0138, 0.0105],
      [0.012, 0.009], [0.009, 0.004], [0.0085, -0.002], [0, -0.006]], ([x, y, z]) => [x, y - SHIN, z], 28);
    s.limb([[LUG[1], LUG[2], 0.0032, 0.0065], [LUG[1], LUG[2] + 0.016, 0.0032, 0.0085]], { eyes: [1, 0], square: 5, sides: 16 });
  });
  // The same rocker sits at the shoulder and at the knee, four of each.
  const rockers = many(8, brass, s => {
    for (const x of [-1, 1]) s.limb([[0, 0, 0.0016, 0.0125], [CRANK[1] * 0.5, CRANK[2] * 0.5, 0.0016, 0.008], [CRANK[1], CRANK[2], 0.0016, 0.0078]],
      { x: x * 0.0118, eyes: [1, 1], square: 6, sides: 16, detail: 3 });
    s.turn([[0, 0.015], [0.0045, 0.015], [0.0052, 0.0142], [0.0052, -0.0142], [0.0045, -0.015], [0, -0.015]], across(0, CRANK[1], CRANK[2], 1), 18);
  });
  const ROD: [number, number][] = [[0, 0.009], [0.006, 0.008], [0.0074, 0.004], [0.0074, -0.004], [0.0058, -0.012], [0.0031, -0.018]];
  const rods = many(4, brass, s => s.turn([...ROD, ...ROD.map(([r, y]): [number, number] => [r, -THIGH - y]).reverse()], undefined, 14));
  const plungers = many(4, brass, s => s.turn([...ROD, [0.0029, -0.09], [0, -0.09]], undefined, 14));
  const sleeves = many(4, brass, s => s.turn([[0, -0.007], [0.0055, -0.006], [0.0062, 0], [0.0052, 0.009], [0.0056, 0.013], [0.0056, 0.07], [0.0064, 0.071], [0.0064, 0.078], [0.004, 0.08], [0, 0.08]], undefined, 16));
  const glides = many(4, hide, s => s.turn([[0, 0.032], [0.01, 0.032], [0.0125, 0.029], [0.0145, 0.02], [0.0195, 0.01], [0.0222, 0.0055], [0.0222, 0.0015], [0.021, 0], [0, 0]], undefined, 32));
  // A bead in each shoulder pin glows with the weight that leg is carrying.
  const loads = new InstancedMesh(new Solid().turn([[0, 0.0012], [0.0022, 0.0009], [0.0034, 0], [0, -0.001]], ([a, b, c]) => [b, a, c], 14).geometry(), new MeshBasicMaterial(), 8);
  loads.frustumCulled = false;
  root.add(loads);

  // State.
  const time = { mood: 'idle' as Mood, since: 9, clock: 0 };
  const top = new Spring(0.645, 46, 12.5), yaw = new Spring(0, 62, 13), pitch = new Spring(-0.12, 70, 13), roll = new Spring(0, 60, 13);
  const swing = new Spring(0, 52, 11.5), voice = new Spring(0, 190, 21), leanX = new Follow(0, 0.2), leanZ = new Follow(0, 0.2);
  const going = new Follow(0, 0.13), rate = new Follow(0, 0.12), away = new Follow(0, 0.35), stir = new Follow(0, 0.3);
  const focus = new Follow(0.6, 0.14), tight = new Follow(0, 0.16);
  let turn = STANCE, run = 0, lastWay = 0, lastPair = 0, limit = 0.68;
  const feet: Foot[] = LEGS.map(() => ({ x: 0, z: 0, fromX: 0, fromZ: 0, u: 1, lift: 0, load: 1 }));
  const home = LEGS.map(() => ({ x: 0, z: 0, vx: 0, vz: 0 }));

  // Scratch. Nothing below allocates per frame.
  const hip = new Vector3(), foot = new Vector3(), knee = new Vector3(), way = new Vector3(), pole = new Vector3(), out = new Vector3();
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), a = new Vector3(), b = new Vector3(), m = new Matrix4();
  const frameX = new Vector3(), frameY = new Vector3(), frameZ = new Vector3();
  const tint = new Color(), mint = new Color(T.mint), amber = new Color(0xffa62e), warm = new Color(T.light), ember = new Color(0xb5622a), cool = new Color(0x2fe0b4);
  /** A link whose top is at `from`, pointing down to `to`. */
  function link(mesh: InstancedMesh, i: number, from: Vector3, to: Vector3) {
    Y.subVectors(from, to).normalize();
    Z.crossVectors(frameX, Y).normalize();
    X.crossVectors(Y, Z);
    mesh.setMatrixAt(i, m.makeBasis(X, Y, Z).setPosition(from));
  }
  const inFrame = (v: Vector3, origin: Vector3, p: P3) => v.copy(origin).addScaledVector(frameX, p[0]).addScaledVector(frameY, p[1]).addScaledVector(frameZ, p[2]);

  /** Decide which feet move. At a walk, diagonal pairs swing. Settling, one foot goes at a time. */
  function walk(dt: number, moving: number) {
    let swinging = -1, busy = 0;
    for (let i = 0; i < 4; i++) {
      if (feet[i].u < 1) swinging = PAIR[i];
      busy = max(busy, hypot(home[i].vx, home[i].vz));
    }
    const brisk = busy > 0.16;
    if (swinging < 0) {
      let worst = -1, need = 0;
      for (let i = 0; i < 4; i++) {
        const e = hypot(feet[i].x - home[i].x, feet[i].z - home[i].z) + (brisk && PAIR[i] !== lastPair ? 0.04 : 0);
        if (e > need) { need = e; worst = i; }
      }
      if (need > (brisk ? 0.055 : 0.012)) {
        lastPair = PAIR[worst];
        for (let i = 0; i < 4; i++) if (i === worst || (brisk && PAIR[i] === lastPair)) {
          feet[i].u = 0;
          feet[i].fromX = feet[i].x;
          feet[i].fromZ = feet[i].z;
        }
      }
    }
    const length = brisk ? 0.31 : 0.4;
    for (let i = 0; i < 4; i++) {
      const f = feet[i], h = home[i];
      if (f.u >= 1) { f.lift = 0; continue; }
      f.u = min(1, f.u + dt / length);
      const k = smooth(f.u), lead = length * (1 - f.u) + 0.15;
      f.x = mix(f.fromX, h.x + clamp(h.vx * lead, -0.12, 0.12), k);
      f.z = mix(f.fromZ, h.z + clamp(h.vz * lead, -0.12, 0.12), k);
      f.lift = (brisk ? 0.034 + 0.014 * moving : 0.026) * sin(PI * f.u ** 0.85) ** 1.2;
    }
  }

  function update(f: Frame) {
    const w = f.weight, still = f.reduced, dt = still ? 0 : f.dt;
    if (f.mood !== time.mood) { time.mood = f.mood; time.since = 0; }
    time.since = still ? 9 : time.since + dt;
    const t = time.clock = still ? 2.4 : f.time, since = time.since;
    root.visible = f.presence > 0.001;
    if (!root.visible) return;
    const here = clamp(f.presence), coming = 1 - here, awake = 1 - w.unbound, ask = w['needs-you'], yes = w.approved;

    // Heading. It walks along its own length and is as happy in reverse, until the way is long.
    const speed = still ? 0 : hypot(f.travel.x, f.travel.z), moving = going.to(clamp(speed * 2.6), dt);
    if (speed > 0.05) {
      const h = atan2(f.travel.x, f.travel.z), flipped = abs(Math.atan2(sin(h - lastWay), cos(h - lastWay))) > 1.6;
      run = flipped ? 0 : run + speed * dt;
      lastWay = h;
    } else run = 0;
    const left = away.to(w.unbound * (1 - moving), dt);
    let goal = mix(STANCE, STANCE - 2.15, smooth(w.unbound));
    if (moving > 0.02 && speed > 0.05) {
      let d = atan2(sin(lastWay - goal), cos(lastWay - goal));
      if (run < 1.1 && abs(d) > PI / 2) d -= sign(d) * PI;
      goal += d * 0.8 * moving;
    }
    const error = atan2(sin(goal - turn), cos(goal - turn));
    if (dt <= 0) { turn = goal; rate.value = 0; } else turn += rate.to(clamp(error * 3.4, -1.25, 1.25), dt) * dt;
    const c = cos(turn), s = sin(turn);

    // Where the top rides. It shifts over whichever feet are down and never tips.
    const breathe = still ? 0 : sin(t * 1.05);
    const poise = still ? 0.8 : smooth(1.9 * sin(t * 0.62 - 0.35) - 0.45);
    const lifted = (0.75 * w.idle + w.listening) * poise * (1 - moving) * smooth((here - 0.92) / 0.08) * 0.024;
    let height = 0.643 * w.idle + 0.662 * w.listening + 0.648 * w.thinking + 0.655 * w.speaking + 0.668 * ask + 0.674 * yes + 0.622 * w.unbound;
    height += breathe * (0.0085 * w.idle + 0.004 * (1 - w.idle)) + 0.004 * w.speaking * voice.value + 0.012 * moving - 0.018 * yes * f.beat;
    const rise = smooth(here / 0.5) - 0.25 * smooth((here - 0.62) / 0.38) * smooth((1.4 - here) / 0.4);
    height = mix(0.57, height, coming > 0 ? clamp(rise + 0.25 * smooth((here - 0.75) / 0.25)) : 1);
    const forward = 0.024 * w.listening + 0.01 * w.speaking - 0.012 * w.thinking + 0.012 * yes + 0.075 * left - 0.062 * (1 - smooth((here - 0.3) / 0.65));
    const side = 0.012 * ask - 0.45 * lifted + (still ? 0 : 0.007 * sin(t * 0.52) * w.idle);
    const bx = leanX.to(side * c + forward * s, dt), bz = leanZ.to(-side * s + forward * c, dt);

    // Feet are fixed to the floor, so the floor slides back beneath the character as it travels.
    const stride = 0.075 * left, spin = rate.value;
    for (let i = 0; i < 4; i++) {
      const x = LEGS[i][0] * (HIP.x + 0.012), z = LEGS[i][1] * (HIP.z + 0.014) + stride, h = home[i];
      h.x = x * c + z * s;
      h.z = z * c - x * s;
      h.vx = (still ? 0 : f.travel.x) + spin * h.z;
      h.vz = (still ? 0 : f.travel.z) - spin * h.x;
      feet[i].x -= f.travel.x * dt;
      feet[i].z -= f.travel.z * dt;
      feet[i].fromX -= f.travel.x * dt;
      feet[i].fromZ -= f.travel.z * dt;
    }
    if (dt <= 0 || coming > 0) for (let i = 0; i < 4; i++) {
      // Arrival is two steps, one diagonal pair and then the other.
      const k = coming > 0 ? clamp((here - (PAIR[i] ? 0.62 : 0.32)) / 0.32) : 1, back = -0.12 * (1 - smooth(k));
      feet[i].x = home[i].x + back * s;
      feet[i].z = home[i].z + back * c;
      feet[i].u = 1;
      feet[i].lift = 0.05 * sin(PI * k);
    } else walk(dt, moving);

    // Never ask a leg for more than it has.
    let most = 0.7;
    for (let i = 0; i < 4; i++) {
      const [lx, lz] = LEGS[i], x = lx * HIP.x, z = lz * HIP.z;
      const gap = hypot(bx + x * c + z * s - feet[i].x, bz + z * c - x * s - feet[i].z);
      most = min(most, ANKLE + feet[i].lift + sqrt(max(0.04, REACH * REACH - gap * gap)) - HIP.y);
    }
    limit = dt <= 0 ? most : min(most, limit + 0.12 * dt);
    const y = min(limit, top.to(height, dt));
    body.position.set(bx, y, bz);
    body.rotation.y = turn;

    // Legs.
    let shock = 0;
    for (let i = 0; i < 4; i++) {
      const [lx, lz] = LEGS[i], x = lx * HIP.x, z = lz * HIP.z, p = feet[i];
      const lift = p.lift + (i === 0 && p.u >= 1 ? lifted : 0);
      const load = clamp(1 - lift / 0.012);
      if (load > p.load + 0.02 && dt > 0) shock = max(shock, 1);
      p.load = mix(p.load, load, dt <= 0 ? 1 : 1 - exp(-dt * 16));
      hip.set(bx + x * c + z * s, y + HIP.y, bz + z * c - x * s);
      foot.set(p.x, ANKLE + lift, p.z);
      pole.set(lz * s, 0, lz * c);
      way.subVectors(foot, hip);
      const d = min(REACH, way.length());
      way.normalize();
      foot.copy(hip).addScaledVector(way, d);
      out.copy(pole).addScaledVector(way, -pole.dot(way)).normalize();
      const k = clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1);
      knee.copy(hip).addScaledVector(way, THIGH * k).addScaledVector(out, THIGH * sqrt(1 - k * k));
      // The plane of the leg, with Z level and pointing out along the table.
      frameX.crossVectors(out, way).normalize();
      frameZ.copy(pole).addScaledVector(frameX, -pole.dot(frameX)).normalize();
      frameY.crossVectors(frameZ, frameX);
      link(thigh, i, hip, knee);
      thighPins.setMatrixAt(i, m);
      for (const n of [0, 1]) {
        a.copy(hip).addScaledVector(X, (n ? 1 : -1) * 0.0218);
        loads.setMatrixAt(i * 2 + n, b.set(0, 0, 0) && m.makeBasis(way.copy(X).multiplyScalar(n ? 1 : -1), Y, Z).setPosition(a));
        loads.setColorAt(i * 2 + n, tint.copy(ember).multiplyScalar(0.25).lerp(warm, p.load * (0.35 + 0.65 * awake)));
      }
      link(shin, i, knee, foot);
      shinPins.setMatrixAt(i, m);
      b.copy(knee).addScaledVector(Y, LUG[1]).addScaledVector(Z, LUG[2]);
      rockers.setMatrixAt(i * 2, m.makeBasis(frameX, frameY, frameZ).setPosition(hip));
      rockers.setMatrixAt(i * 2 + 1, m.setPosition(knee));
      inFrame(a, hip, CRANK);
      inFrame(way, knee, CRANK);
      link(rods, i, a, way);
      link(plungers, i, way, b);
      m.setPosition(b);
      sleeves.setMatrixAt(i, m);
      // The glide stays flat until its foot is off the floor, then trails a little.
      const trail = clamp(lift * 7, 0, 0.3) * lz;
      stamp.position.copy(foot).y -= ANKLE;
      stamp.rotation.set(trail, turn, 0, 'YXZ');
      stamp.updateMatrix();
      glides.setMatrixAt(i, stamp.matrix);
    }
    for (const mesh of [thigh, thighPins, shin, shinPins, rockers, rods, plungers, sleeves, glides, loads]) mesh.instanceMatrix.needsUpdate = true;
    loads.instanceColor!.needsUpdate = true;
    loads.visible = here > 0.55;

    // The head. Aim it at the visitor, who is at +Z whichever way the table stands.
    const v = voice.to(f.voice, dt), visitor = clamp(-turn + f.look.yaw, -1.05, 1.05), look = f.look.yaw, down = f.look.pitch;
    const sweep = still ? 0.35 : sin(t * 0.95), phrase = still ? 0 : sin(t * 1.15);
    const nod = since < 1.1 ? sin(PI * since / 1.1) ** 2 : 0;
    const aim = w.idle * (0.12 + 0.35 * look + (still ? 0 : 0.085 * sin(t * 0.41))) + w.listening * 0.66 * visitor + w.thinking * (0.29 + 0.4 * sweep)
      + w.speaking * (0.72 * visitor + 0.1 * phrase) + ask * mix(0.62, 0.4 * visitor + 0.42, still ? 0.5 : smooth(sin(t * 1.1) * 1.5 + 0.5)) + yes * 0.8 * visitor;
    const tip = w.idle * (-0.13 + 0.5 * down + 0.022 * breathe) + w.listening * (-0.3 + 0.5 * down + 0.02 * breathe) + w.thinking * (0.15 - 0.05 * sweep * sweep)
      + w.speaking * (-0.17 + 0.5 * down + 0.21 * v) + ask * -0.04 + yes * (-0.2 + 0.36 * nod) + w.unbound * 0.36;
    const folded = smooth((0.95 - here) / 0.35);
    const lead = moving * clamp(f.travel.x * c * 0.25 - spin * -0.18, -0.2, 0.2);
    swivel.rotation.y = yaw.to(mix(aim * awake + lead, 0, folded), dt);
    head.rotation.x = pitch.to(mix(tip, 0.34, folded), dt);
    head.rotation.z = roll.to(-0.13 * w.listening * sign(visitor || 1) + 0.05 * phrase * w.speaking, dt);

    // The disc. Approval gives one flash at the edge of the table, then it goes home.
    const held = f.mood === 'approved' && since < 0.42 ? 0.9 : 0;
    const o = swing.to(max(ask, held * yes), dt), turned = smooth((o - 0.72) / 0.26);
    arm.rotation.y = mix(-0.69, 1.6, clamp(o, -0.03, 1.06));
    dial.rotation.z = 0.86 * turned;
    const flash = still ? 0.35 : f.mood === 'approved' ? exp(-(((since - 0.4) / 0.24) ** 2)) + 0.32 * smooth(since * 2) : 0;
    const pulse = still ? 1 : 0.82 + 0.18 * sin(t * 2.6);
    const lit = 0.42 * awake + 0.2 * w.thinking + ask * 1.15 * pulse + yes * (0.75 + 1.5 * flash);
    tint.copy(warm).lerp(amber, clamp(ask * 1.5)).lerp(mint, clamp(yes * 1.6));
    mark.own.tint.value.copy(tint);
    mark.own.level.value = lit;
    const shine = ask * 0.55 * pulse + yes * (0.1 + 0.36 * flash);
    spark.material.color.copy(tint);
    spark.material.opacity = shine * 0.42;
    spark.scale.setScalar(0.17 + 0.12 * shine);
    rig.sparkTint.value.copy(tint).lerp(cool, 0.6 * yes).multiplyScalar(shine * (1.3 - 0.4 * f.night));

    // Light in the head and round the stone.
    const lamp = (0.62 * w.idle + 0.95 * w.listening + 0.9 * w.thinking + (0.55 + 0.75 * v) * w.speaking + 0.6 * ask + (0.8 + 0.5 * flash) * yes + 0.1 * w.unbound)
      * smooth((here - 0.4) / 0.5);
    tint.copy(warm).lerp(amber, 0.35 * ask).lerp(mint, yes * clamp(0.18 + 0.7 * flash)).lerp(ember, w.unbound);
    const bead = w.listening * 0.97 + w.thinking * (0.5 + 0.42 * (still ? 0.4 : sin(t * 1.9))) + (1 - w.listening - w.thinking) * 0.55;
    strip.own.tint.value.copy(tint);
    strip.own.level.value = 0.12 + 1.35 * lamp;
    rig.lampFocus.value = strip.own.focus.value = focus.to(bead, dt);
    rig.lampTight.value = strip.own.tight.value = tight.to(0.78 * w.listening + 0.9 * w.thinking, dt);
    strip.own.wave.value = w.speaking * (0.25 + 0.6 * v);
    rig.lampTint.value.copy(tint).multiplyScalar(lamp * mix(3.4, 2.7, f.night));
    seam.own.tint.value.copy(warm).lerp(amber, ask).lerp(mint, yes).lerp(ember, w.unbound);
    seam.own.level.value = (0.58 * w.idle + 0.42 * w.listening + 0.42 * w.thinking + (0.26 + 0.5 * v) * w.speaking + 0.5 * ask * pulse + (0.45 + 0.8 * flash) * yes + 0.05 * w.unbound) * (0.75 + 0.35 * f.night);
    // The plan begins at the front left corner and runs through +X. Listening gathers light at the near end.
    seam.own.focus.value = w.thinking > 0.02 && !still ? (t * 0.16) % 1 : mix(0.09, 0.33, ask);
    seam.own.tight.value = 0.85 * w.thinking + 0.75 * w.listening + 0.7 * ask;
    halo.position.set(0, 0.004, mix(0.05, 0.45, focus.value));
    halo.material.color.copy(tint);
    halo.material.opacity = lamp * (0.09 + 0.12 * tight.value + 0.1 * f.night);
    halo.scale.setScalar(0.13 + 0.07 * tight.value);

    // The cup. The liquid shows the footfalls only as a fine ring.
    rig.ripple.value = stir.to(shock, dt) * 0.8 + 0.1 * v;
    rig.clock.value = t;
    wisp.uniforms.strength.value = (0.62 + 0.3 * v - 0.3 * w.unbound) * smooth((here - 0.6) / 0.4);
    wisp.uniforms.sway.value = clamp(f.travel.x * 0.45 * moving, -0.3, 0.3);
    vapour.visible = here > 0.6;

    // It is drawn up from the floor by a line of light, already crouched.
    rig.cut.value = here < 0.42 ? 0.98 * smooth(here / 0.42) : 9;

    // The lamp as a line in the root's frame, for the materials.
    body.updateMatrix(); swivel.updateMatrix(); head.updateMatrix(); arm.updateMatrix(); dial.updateMatrix();
    m.multiplyMatrices(body.matrix, swivel.matrix).multiply(head.matrix);
    rig.lampA.value.set(0, 0.006, 0.03).applyMatrix4(m);
    rig.lampB.value.set(0, 0.014, 0.448).applyMatrix4(m);
    rig.lampDown.value.set(0, -1, 0).transformDirection(m);
    m.multiplyMatrices(body.matrix, arm.matrix).multiply(dial.matrix);
    rig.sparkAt.value.set(0, 0.02, 0).applyMatrix4(m);
  }

  return { root, update };
}
