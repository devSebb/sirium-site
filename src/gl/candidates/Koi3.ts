import {
  BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Euler, Float32BufferAttribute,
  Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  OctahedronGeometry, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, finish, glow, type Candidate } from './kit';

const { sin, cos, abs, hypot, PI, min, max, exp, sqrt, sign } = Math;
const tau = 2 * PI;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const bell = (x: number) => exp(-x * x);
type XYZ = [number, number, number];
const sides = [-1, 1];

function group(parent: Group) {
  const g = new Group();
  parent.add(g);
  return g;
}
/** Merge parts, whether or not every one of them is indexed. */
function join(parts: BufferGeometry[]) {
  if (parts.length === 1) return parts[0];
  return mergeGeometries(parts.some((g) => !g.index) ? parts.map((g) => (g.index ? g.toNonIndexed() : g)) : parts);
}
function fit(parent: Group, mat: Material, ...parts: BufferGeometry[]) {
  const mesh = new Mesh(join(parts), mat);
  parent.add(mesh);
  return mesh;
}
function surface(n: number, m: number, point: (u: number, v: number) => XYZ) {
  const p: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const u = i / n, v = j / m, a = p.length / 3;
      p.push(...point(u, v));
      uv.push(u, v);
      if (i && j) idx.push(a - m - 2, a - 1, a, a - m - 2, a, a - m - 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(p, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return geometry;
}
const oval = (x: number, y: number, z: number, a: number, b: number, c: number) =>
  new SphereGeometry(1, 24, 14).scale(a, b, c).translate(x, y, z);
const gem = (r: number, a: number, b: number, c: number) => new OctahedronGeometry(r).scale(a, b, c);
/** A tube through points whose radius may change along its length. */
function wire(points: XYZ[], radius: number | ((u: number) => number), n = 36, m = 7) {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const { normals, binormals } = curve.computeFrenetFrames(n);
  const p = new Vector3();
  return surface(n, m, (u, v) => {
    const i = Math.round(u * n), a = tau * v, r = typeof radius === 'number' ? radius : radius(u);
    curve.getPointAt(u, p).addScaledVector(normals[i], r * cos(a)).addScaledVector(binormals[i], r * sin(a));
    return [p.x, p.y, p.z];
  });
}
const hoop = (r: number, w: number, z = 0) => new TorusGeometry(r, w, 8, r > 0.25 ? 132 : 40).translate(0, 0, z);

/** Cubic interpolation through a table of [x, y]. */
function track(table: [number, number][]) {
  const slope = table.map((_, i) => {
    const a = table[max(0, i - 1)], b = table[min(table.length - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x: number) => {
    let i = 0;
    while (i < table.length - 2 && x > table[i + 1][0]) i++;
    const [x0, y0] = table[i], [x1, y1] = table[i + 1], h = x1 - x0, t = clamp((x - x0) / h), k = 1 - t;
    return y0 * (1 + 2 * t) * k * k + y1 * t * t * (3 - 2 * t) + h * k * t * (slope[i] * k - slope[i + 1] * t);
  };
}

// ---------------------------------------------------------------- the skull
// One function describes the whole head, so every plate, fillet and eye sits on the same form.
// z runs from the nape (-0.25) to the tip of the nose (0.245). The angle a runs from the crown
// (0) round the cheek (half pi) to the chin (pi).
const NOSE = 0.245, VIOLET = 0x8f78ff;
const wide = track([[-0.25, 0.092], [-0.16, 0.106], [-0.08, 0.116], [0, 0.113], [0.05, 0.101], [0.1, 0.076], [0.15, 0.058], [0.19, 0.051], [0.22, 0.047], [NOSE, 0.04]]);
const crown = track([[-0.25, 0.088], [-0.16, 0.104], [-0.08, 0.122], [-0.02, 0.131], [0.04, 0.121], [0.09, 0.096], [0.13, 0.071], [0.17, 0.056], [0.205, 0.053], [0.225, 0.05], [NOSE, 0.042]]);
const chin = track([[-0.25, 0.088], [-0.16, 0.096], [-0.08, 0.104], [-0.01, 0.108], [0.04, 0.098], [0.1, 0.08], [0.15, 0.071], [0.19, 0.066], [0.22, 0.058], [NOSE, 0.042]]);
const browLine = (z: number) => 1.02 - 3.1 * (z + 0.02);
function skull(z: number, a: number, lift = 0): XYZ {
  const s = sin(a), c = cos(a), end = z > 0.19 ? sqrt(max(0, 1 - ((z - 0.19) / (NOSE - 0.19)) ** 2)) : 1;
  const face = abs(a);
  const brow = 0.017 * bell((face - browLine(z)) / 0.17) * smooth((z + 0.09) / 0.09) * smooth((0.158 - z) / 0.06);
  const socket = -0.012 * bell((face - browLine(z) - 0.42) / 0.24) * smooth((z + 0.03) / 0.05) * smooth((0.15 - z) / 0.05);
  const bone = 0.006 * bell((face - 1.62) / 0.2) * smooth((z + 0.1) / 0.1) * smooth((0.2 - z) / 0.12);
  const d = brow + socket + bone + lift;
  const x = (wide(z) * end + d) * sign(s) * abs(s) ** 0.92;
  const y = c > 0 ? (crown(z) * end + d) * c ** 0.94 : -(chin(z) * end + d) * (-c) ** 0.9;
  return [x, y - 0.024 * smooth((z - 0.04) / 0.2), z];
}
/** Where the lips meet: level along the muzzle, with the corner held under the eye. */
const lip = (z: number) => 1.62 + 0.3 * smooth((0.235 - z) / 0.11) - 0.13 * smooth((0.095 - z) / 0.07);

// ---------------------------------------------------------------- the body
const COUNT = 20, LENGTH = 1.3, STEP = LENGTH / COUNT, NAPE = -0.15;
const girth = (u: number) => 0.0985 * (1 - 0.8 * u ** 1.08) * (1 + 0.05 * sin(PI * min(1, u * 2.4)));
/** Rear edge of a plate: a point over the spine and one on each flank. */
const sweep = (a: number) => 0.3 * bell(a / 0.3) + 0.2 * bell((abs(a) - 1.28) / 0.34);
function cuff(profile: number[][], from: number, to: number, point = 1, m = 48) {
  return surface(profile.length - 1, m, (u, v) => {
    const [z, r] = profile[Math.round(u * (profile.length - 1))], a = from + (to - from) * v;
    const back = smooth((0.35 - z) / 0.9);
    return [r * sin(a), r * cos(a), z - point * back * sweep(a)];
  });
}

// The line of the spine from nape to tail for each mood, in the order of MOODS. Only its
// directions are used, at a fixed length, so the animal bends between moods and never stretches.
const spiral = (n: number, f: (k: number) => XYZ) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
const ROUTES: XYZ[][] = [
  [[-0.13, 0.14, 0.19], [-0.03, 0.05, 0.16], [0.06, -0.1, 0.1], [0.19, -0.2, 0.02], [0.34, -0.14, -0.06], [0.4, 0.02, -0.12], [0.37, 0.19, -0.14], [0.25, 0.31, -0.13]],
  [[0, 0, 0.14], [0.005, 0, -0.02], [0.03, -0.05, -0.17], [0.12, -0.19, -0.27], [0.17, -0.36, -0.26], [0.04, -0.49, -0.2], [-0.15, -0.47, -0.16], [-0.29, -0.34, -0.14]],
  spiral(12, (k) => [0.18 * sin(0.45 + 6.9 * k), 0.32 - 0.74 * k, 0.18 * cos(0.45 + 6.9 * k)]),
  [[-0.02, 0.26, 0.07], [-0.07, 0.12, 0], [-0.04, -0.04, -0.05], [0.05, -0.18, -0.06], [0.08, -0.33, -0.03], [-0.02, -0.46, 0], [-0.19, -0.47, 0.02], [-0.32, -0.36, 0.02]],
  [[-0.31, 0.14, 0.03], [-0.29, 0.29, -0.05], [-0.15, 0.42, -0.1], [0.05, 0.45, -0.12], [0.23, 0.36, -0.12], [0.34, 0.2, -0.09], [0.38, 0.02, -0.05], [0.37, -0.15, -0.02]],
  [[0.17, 0.2, 0.06], [0.08, 0.04, 0.04], [0, -0.12, 0.02], [-0.07, -0.28, 0], [-0.13, -0.37, -0.02], [-0.21, -0.36, -0.03], [-0.28, -0.24, -0.04], [-0.34, -0.09, -0.05]],
  spiral(12, (k) => [0.26 * sin(0.75 + 5.3 * k), 0.13 * sin(PI * min(1, k * 1.25)) - 0.05 * k, 0.26 * cos(0.75 + 5.3 * k)]),
];
//                       idle   hear  think   talk    ask    yes  sleep
const HEAD_YAW = [-0.98, 0.0, -1.05, 0.62, 0.72, 0.95, -1.2];
const HEAD_PITCH = [0.14, 0.16, -0.1, -0.1, 0.42, -0.86, 0.1];
const HEAD_ROLL = [0.05, 0.17, 0.1, -0.05, -0.12, 1.05, -0.12];
const GATE_AT = [8.6, 2.2, 9, 10.2, 15, 6.4, 9];
const GATE_SIZE = [0.68, 0.86, 1, 0.62, 0.46, 0.72, 1];
const FREE = [0, 0, 1, 0, 0, 0, 1];

export function koi3(): Candidate {
  const root = new Group(), sky = group(root), animal = group(sky), head = group(animal);
  const gate = group(sky), dial = group(gate), tail = group(animal);
  const light = { value: new Color(TONE.light) }, flow = { value: 0 }, surge = { value: 0 }, dark = { value: 0 }, life = { value: 1 };
  const voiceU = { value: 0 }, joy = { value: 0 }, time = { value: 0 }, shown = { value: 1 };

  // ---- materials
  const ivory = finish(0xefe8e0, 0.24, 0.08, 0xd4d4ff, 0.05);
  const mask = finish(0xefe8e0, 0.24, 0.08, 0xd4d4ff, 0.05);
  const bone = finish(0xcdbfb2, 0.34, 0.14, 0xc6bdff, 0.05);
  const pale = finish(0xe0d6cc, 0.26, 0.1, 0xd4d4ff, 0.05);
  const ink = finish(0x14172e, 0.26, 0.5, 0x26294f, 0.24);
  const gold = finish(TONE.gilt, 0.22, 0.8, TONE.gilt, 0.12);
  const beam = new MeshBasicMaterial({ color: TONE.light });
  // The same violet energy as the vanes runs under the armour.
  const plasma = { value: new Color(VIOLET) }, seam = new MeshBasicMaterial({ color: VIOLET });
  for (const mat of [ivory, mask, bone, pale, ink, gold, beam, seam]) mat.side = DoubleSide;
  // By night there is no key light in the hall, so the forms carry their own: moon from above, violet below.
  const moonlit = /* glsl */ `
    outgoingLight+=dark*life*diffuseColor.rgb*(vec3(.62,.70,1.22)*pow(max(0.,dot(normal,vec3(-.42,.74,.52))),2.3)
      +vec3(.34,.15,.72)*pow(max(0.,dot(normal,vec3(.45,-.8,.25))),2.));`;
  // Koi markings in indigo lacquer with a gilt edge, a cool rim against sunlit stone, and light
  // that spills from under each plate on to the next.
  const porcelain = (mat: typeof ivory, body: boolean) => {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { light: plasma, flow, surge, dark, life });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vKoi; varying float vSeg;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKoi=position; vSeg=float(gl_InstanceID);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vKoi; varying float vSeg;
          uniform vec3 light; uniform float flow,surge,dark,life;
          float blob(vec3 p){return sin(p.x*1.7+sin(p.z*.9))*cos(p.y*1.9-p.z*.63)+.6*sin(p.z*1.31+p.x*2.3+1.4)+.25*sin(p.x*7.+p.z*3.1);}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          ${body
    ? 'float mark=blob(vec3(vKoi.xy,vSeg*1.02-vKoi.z))+.75*vKoi.y-.92;'
    : `float zz=vKoi.z,xx=abs(vKoi.x);
          float mark=.5-xx/(.018+.05*smoothstep(.12,-.12,zz))-9.*max(0.,zz-.075)+.12*sin(zz*60.);
          mark=min(mark,(vKoi.y-.05)*14.);
          float line_=1.-abs(vKoi.y-.024-.2*max(0.,.03-zz))/(.009+.025*smoothstep(.15,.06,zz)*smoothstep(-.075,.03,zz));
          mark=max(mark,min(line_,min((.138-zz)*14.,(zz+.055)*9.)));`}
          ${body ? '' : 'if(!gl_FrontFacing) diffuseColor.rgb=vec3(.012,.013,.04);'}
          float lac=smoothstep(-.03,.03,mark);
          float away=abs(mark)/max(1e-5,length(vec2(dFdx(mark),dFdy(mark))))*length(vec2(length(dFdx(vKoi)),length(dFdy(vKoi))))*.7;
          float kin=(gl_FrontFacing||${body})?1.-smoothstep(${body ? '.016' : '.0013'},${body ? '.026' : '.0021'},away):0.;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.032,.034,.135),lac);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.47,.13),kin);`)
        .replace('#include <opaque_fragment>', `
          float rim=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
          outgoingLight=mix(outgoingLight,vec3(.055,.06,.17),.72*pow(rim,2.2));
          outgoingLight+=vec3(.2,.3,.74)*pow(rim,4.5)*(.8+dark);
          ${moonlit}
          ${body ? `float run=pow(.5+.5*cos(vSeg*.52-flow),6.);
          float spill=smoothstep(.02,.5,vKoi.z);
          outgoingLight+=light*spill*spill*life*(.26+.3*dark+.7*run*(.5+dark*.5)+1.3*surge*run);` : ''}
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => (body ? 'koi3-body' : 'koi3-head');
  };
  porcelain(ivory, true);
  porcelain(mask, false);

  for (const mat of [bone, pale, gold, ink]) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { dark, life });
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float dark,life;')
        .replace('#include <opaque_fragment>', `${moonlit}\n#include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'koi3-moon';
  }

  // The vanes: violet energy held between gilt spars. Alpha hides the wall by day, light adds by night.
  const sails = new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true,
    uniforms: { time, life, voice: voiceU, joy, night: dark, shown },
    vertexShader: /* glsl */ `
      varying vec2 st; varying vec3 eye;
      uniform float time,life,voice,shown;
      void main(){
        st=uv;
        vec3 p=position;
        float flap=life*uv.x*uv.x*smoothstep(0.,.35,uv.y)*(.012+.014*voice);
        #ifdef USE_INSTANCING
          float k=float(gl_InstanceID);
          p.y=1.+(p.y-1.)*(.35+1.25*exp(-pow((k-5.)/3.6,2.))+.55*exp(-pow((k-15.)/3.,2.)));
          p.x+=.16*life*uv.x*sin(time*2.4-k*.55);
          vec4 q=modelViewMatrix*instanceMatrix*vec4(p,1.);
        #else
          p+=normal*flap*sin(time*3.1-uv.x*4.2+uv.y*4.);
          vec4 q=modelViewMatrix*vec4(p,1.);
        #endif
        eye=q.xyz;
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 st; varying vec3 eye;
      uniform float time,life,voice,joy,night;
      void main(){
        float u=st.x,v=st.y;
        vec3 n=normalize(cross(dFdx(eye),dFdy(eye)));
        float graze=pow(1.-abs(dot(n,normalize(eye))),2.);
        float ray=abs(fract(v*5.)-.5)*2.;
        float rib=smoothstep(.86,.98,ray)*(1.-.5*u);
        float rimU=smoothstep(.958,.985,u), rimV=1.-smoothstep(.012,.03,min(v,1.-v)), bloom=pow(u,7.);
        float weave=pow(.5+.5*sin(u*46.-time*2.4+sin(v*31.4)*1.6),6.)*smoothstep(.25,.9,u);
        float pulse=pow(.5+.5*cos(9.*u-3.2*time+1.2*sin(v*9.)),9.);
        vec3 deep=mix(vec3(.018,.014,.12),vec3(.0,.09,.085),joy);
        vec3 mid=mix(vec3(.20,.13,.86),vec3(.02,.62,.43),joy);
        vec3 tip=mix(vec3(.55,.50,1.),vec3(.36,1.,.72),joy);
        vec3 hot=mix(vec3(1.,.93,.98),vec3(.80,1.,.90),joy);
        vec3 c=mix(deep,mid,smoothstep(.02,.55,u));
        c=mix(c,tip,smoothstep(.55,1.,u)*.75);
        c+=tip*(.34*rib+.62*pulse*(.3+.7*u)*(.7+1.5*voice)+.2*weave+.42*bloom);
        c=mix(c,hot,max(rimU,.5*rimV)*.92);
        c+=tip*graze*.55;
        float a=mix(.97,.56,smoothstep(.05,.6,u)*(1.-ray*.45))+.3*bloom+.2*pulse;
        a=max(min(a,1.),max(max(rimU,rimV),.9*graze));
        c*=(.22+.78*life)*(1.+.25*night);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*a,a);
      }`,
  });

  // ---- the head
  // Upper shell, throat and a jaw that opens on the voice.
  fit(head, mask, surface(92, 72, (u, v) => {
    const z = NAPE - 0.02 + (NOSE - NAPE + 0.02) * sin(u * PI / 2), e = lip(z);
    return skull(z, -e + 2 * e * v);
  }));
  fit(head, bone, surface(20, 40, (u, v) => {
    const z = NAPE - 0.02 + 0.215 * u, e = lip(z);
    return skull(z, e + (tau - 2 * e) * v > PI ? e + (tau - 2 * e) * v - tau : e + (tau - 2 * e) * v, -0.001 - 0.012 * smooth(u * 3 - 2));
  }));
  fit(head, ink, oval(0, -0.016, 0.05, 0.062, 0.03, 0.155));
  const jaw = group(head);
  jaw.position.set(0, -0.03, 0.03);
  const jawPoint = (z: number, a: number, lift = 0): XYZ => {
    const p = skull(z + 0.004, a > PI ? a - tau : a, lift);
    return [p[0], p[1] + 0.028, z - 0.034];
  };
  fit(jaw, pale, surface(48, 44, (u, v) => {
    const z = -0.005 + 0.246 * sin(u * PI / 2), e = lip(z) + 0.045, p = jawPoint(z, e + (tau - 2 * e) * v, 0.002);
    return [p[0], p[1], p[2] * 0.915];
  }));
  fit(jaw, ink, surface(24, 28, (u, v) => {
    const z = 0.246 * sin(u * PI / 2), e = lip(z) + 0.05, p = jawPoint(z, e + (tau - 2 * e) * v, -0.004);
    return [p[0], p[1] + 0.001, p[2] * 0.9];
  }));
  const jawTrim: BufferGeometry[] = [];
  // A chin keel, like the beard on a statue.
  jawTrim.push(gem(0.018, 0.3, 1.1, 1.9).rotateX(0.5).translate(0, -0.074, 0.142));
  fit(jaw, gold, ...jawTrim);
  const breath = fit(head, beam, oval(0, -0.038, 0.075, 0.03, 0.014, 0.03));

  const on = (s: number, pts: [number, number, number?][], r: number | ((u: number) => number), n = 36) =>
    wire(pts.map(([z, a, h]) => {
      const p = skull(z, a, h ?? 0.002);
      return [s * p[0], p[1], p[2]];
    }), r, n);
  const headGold: BufferGeometry[] = [], headLight: BufferGeometry[] = [], headInk: BufferGeometry[] = [];
  const antlers: Group[] = [], eyes: ShaderMaterial[] = [];
  const eyeAxis: Vector3[][] = [];
  for (const s of sides) {
    // Brow: a gilt blade from the bridge of the nose to the root of the antler.
    headGold.push(on(s, [[0.18, 0.2], [0.155, 0.38], [0.122, 0.56, 0.003], [0.07, 0.74, 0.004], [0.01, 0.93, 0.004], [-0.05, 1.05, 0.003]], (u) => 0.0014 + 0.0036 * sin(PI * u) ** 0.7));
    // Upper lip.
    headGold.push(on(s, spiral(12, (k) => [0.236 - 0.19 * k, lip(0.236 - 0.19 * k) - 0.014, 0.002]), 0.0021));
    // Nostril.
    headInk.push(on(s, [[0.224, 0.72, 0], [0.214, 0.9, 0.001], [0.2, 0.96, 0]], (u) => 0.0045 * sin(PI * u) + 0.0004, 12));
    headLight.push(on(s, [[0.221, 0.76, 0.002], [0.213, 0.89, 0.004], [0.204, 0.94, 0.002]], (u) => 0.002 * sin(PI * u) + 0.0002, 12));

    // Two layered gill plates swing back over the neck, with light between them.
    const gill = (z0: number, z1: number, point: number, h0: number, h1: number, a0: number, a1: number) => (u: number, v: number): XYZ => {
      const a = a0 + (a1 - a0) * v, front = z0 - 0.05 * (2 * v - 1) ** 2, back = z1 - point * bell((v - 0.42) / 0.3);
      const p = skull(front + (back - front) * u, a, h0 + (h1 - h0) * u ** 1.6 * sin(PI * v) ** 0.6);
      return [s * p[0], p[1], p[2]];
    };
    const outer = gill(-0.015, -0.1, 0.09, 0.0005, 0.02, 0.92, 2.35), inner = gill(-0.06, -0.125, 0.115, -0.004, 0.012, 0.8, 2.5);
    fit(head, bone, surface(14, 26, inner));
    // Wind the plate outward on both sides: the inside of the shell is drawn as dark lining.
    fit(head, mask, surface(18, 30, s > 0 ? (u, v) => outer(u, 1 - v) : outer));
    headGold.push(wire(spiral(16, (k) => outer(1, k)), (u) => 0.0036 * sin(PI * clamp(u, 0.04, 0.96)) ** 0.35), wire(spiral(16, (k) => inner(1, k)), (u) => 0.0028 * sin(PI * clamp(u, 0.03, 0.97)) ** 0.35));
    headLight.push(wire(spiral(16, (k) => {
      const p = inner(0.86, 0.12 + 0.76 * k);
      return [p[0] + s * 0.002, p[1], p[2]];
    }), 0.0036));

    // The eye is one lens on the skull. Lid, iris and gaze are drawn in the shader.
    const eye = new ShaderMaterial({
      side: DoubleSide,
      uniforms: { gaze: { value: new Vector3() }, lid: { value: 0 }, tint: light, night: dark, life },
      vertexShader: 'varying vec2 e; void main(){ e=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        varying vec2 e; uniform vec3 gaze,tint; uniform float lid,night,life;
        void main(){
          float x=e.x, arch=1.-x*x;
          float top=.98*pow(max(arch,0.),.72)*(1.-.12*x), low=-.86*pow(max(arch,0.),.95);
          float inside=min(top-e.y,e.y-low);
          if(inside<0.) discard;
          vec2 p=vec2(e.x*1.75,e.y)-gaze.xy;
          float r=length(p), pupil=length(p*vec2(1.7,.8));
          vec3 c=mix(vec3(.012,.014,.05),vec3(.05,.045,.16),smoothstep(-.6,.9,-e.y));
          vec3 iris=mix(tint*vec3(1.,.62,.28),tint*1.12,smoothstep(.62,.36,r));
          iris*=.86+.2*sin(atan(p.y,p.x)*22.)*smoothstep(.3,.6,r);
          iris+=tint*.45*smoothstep(.0,-.55,p.y);
          c=mix(c,iris*(.3+.7*life),1.-smoothstep(.69,.75,r));
          c=mix(c,vec3(.008,.008,.03),1.-smoothstep(.31,.37,pupil));
          c=mix(c,vec3(1.,.97,.9),(1.-smoothstep(.13,.18,length(p-vec2(-.2,.27))))*life);
          c=mix(c,vec3(.8,.82,1.),(1.-smoothstep(.05,.09,length(p-vec2(.2,-.26))))*life);
          float shut=mix(top,low+.1,clamp(lid+.2*x*(1.-lid)*step(.02,lid),0.,1.));
          float skin=smoothstep(shut-.02,shut+.02,e.y);
          c=mix(c,mix(vec3(.055,.055,.18),vec3(.16,.15,.38),smoothstep(shut,1.,e.y))*(1.-night*.6*(1.-life)),skin);
          c=mix(c,vec3(.82,.54,.2),1.-smoothstep(.03,.06,abs(e.y-shut)));
          c=mix(c,vec3(.82,.54,.2)*(1.+night*.2),1.-smoothstep(.07,.13,inside));
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    });
    const lens = (u: number, v: number): XYZ => {
      const e1 = 2 * u - 1, e2 = 2 * v - 1, z = 0.074 + 0.052 * e1, bulge = (1 - e1 * e1) * (1 - e2 * e2);
      const p = skull(z, browLine(z) + 0.47 - 0.36 * e2 + 0.06 * e1, 0.006 + 0.01 * bulge);
      return [s * p[0], p[1], p[2]];
    };
    fit(head, eye, surface(20, 14, lens));
    eyes.push(eye);
    const c = new Vector3(...lens(0.5, 0.5));
    eyeAxis.push([new Vector3(...lens(0.7, 0.5)).sub(c).normalize(), new Vector3(...lens(0.5, 0.7)).sub(c).normalize()]);

    // Antlers: swept antennae in dark lacquer, ringed in gilt, lit at the tips.
    const antler = group(head);
    antler.position.set(s * 0.066, 0.102, -0.022);
    antlers.push(antler);
    const beamLine: XYZ[] = [[0, -0.012, 0.03], [s * 0.012, 0.028, -0.022], [s * 0.034, 0.062, -0.09], [s * 0.05, 0.098, -0.162], [s * 0.05, 0.158, -0.222]];
    const tine: XYZ[] = [[s * 0.022, 0.044, -0.052], [s * 0.05, 0.078, -0.068], [s * 0.066, 0.12, -0.092]];
    fit(antler, ink, wire(beamLine, (u) => 0.0135 * (1 - u) ** 0.7 + 0.0012, 40, 9), wire(tine, (u) => 0.0068 * (1 - u) ** 0.7 + 0.001, 18, 7));
    const line = new CatmullRomCurve3(beamLine.map((p) => new Vector3(...p)));
    const rings = [0.2, 0.36, 0.5].map((k, i) => {
      const p = line.getPointAt(k), d = line.getTangentAt(k), q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), d);
      return new TorusGeometry(0.0128 - i * 0.0018, 0.0026, 6, 20).applyQuaternion(q).translate(p.x, p.y, p.z);
    });
    fit(antler, gold, ...rings, wire([beamLine[3], [s * 0.052, 0.128, -0.196], beamLine[4]], (u) => 0.0058 * (1 - u) + 0.0012, 16));
    fit(antler, beam, gem(0.009, 0.7, 1.9, 0.7).translate(s * 0.05, 0.164, -0.226), gem(0.006, 0.7, 1.8, 0.7).translate(s * 0.066, 0.124, -0.094));
  }
  // The star on its forehead, carried over from the first Sidera.
  const star = (r: number, h: number) => gem(r, 0.62, 1.75, 0.3).rotateX(-0.82).translate(0, 0.107 + h, 0.08 + h * 0.8);
  headGold.push(star(0.027, 0.001));
  headInk.push(star(0.021, 0.006));
  headLight.push(star(0.013, 0.011));
  headGold.push(wire(spiral(10, (k) => skull(0.236 - 0.13 * k, 0.0001, 0.0015)), (u) => 0.0014 + 0.0022 * u));
  fit(head, gold, ...headGold);
  fit(head, beam, ...headLight);
  fit(head, ink, ...headInk);

  /** A fin: curved rays from one root. u runs out along a ray, v from the leading edge back. */
  function vane(reach: number, from: number, to: number, curl: number, taper: number, cup: number, rays = 5) {
    const point = (u: number, v: number): XYZ => {
      const a = from + (to - from) * v, l = reach * (1 - taper * v ** 0.75) * (1 - 0.055 * (1 - cos(rays * tau * v)));
      return [l * (sin(a + curl * u) - sin(a)) / curl, l * (cos(a) - cos(a + curl * u)) / curl, cup * (sin(PI * v) * u * 0.6 - u * u)];
    };
    return { skin: surface(16, rays * 12, point), spar: wire(spiral(12, (k) => point(k * 0.97, 0)), (u) => 0.0058 * (1 - u) ** 0.8 + 0.0013, 28), tips: [0, 0.2, 0.4, 0.6, 0.8, 1].flatMap((v) => [point(1, v), point(0.6, v)]) };
  }
  function fan(parent: Group, blade: ReturnType<typeof vane>) {
    const g = group(parent);
    fit(g, sails, blade.skin);
    fit(g, gold, blade.spar);
    return { g, tips: blade.tips.map((p) => new Vector3(...p)) };
  }
  const crest = fan(head, vane(0.17, 1.35, 0.35, -0.5, 0.35, 0.0001, 4));
  crest.g.position.set(0, 0.108, 0.01);

  const wings = sides.map(() => fan(animal, vane(0.37, 0.62, -0.95, -0.42, 0.5, 0.05)));
  const hips = sides.map(() => fan(animal, vane(0.14, 0.2, -0.85, -0.5, 0.4, 0.02, 3)));
  const lobes = [fan(tail, vane(0.265, 0.92, 0.02, -0.5, 0.52, 0.045)), fan(tail, vane(0.265, 0.92, 0.02, -0.5, 0.52, 0.045)),
    fan(tail, vane(0.15, 0.85, 0.1, -0.5, 0.4, 0.02, 3)), fan(tail, vane(0.15, 0.85, 0.1, -0.5, 0.4, 0.02, 3))];

  // ---- the armour, one draw per finish for the whole animal
  const matrices = new InstancedBufferAttribute(new Float32Array(COUNT * 16), 16);
  matrices.setUsage(DynamicDrawUsage);
  function train(g: BufferGeometry, mat: Material) {
    const mesh = new InstancedMesh(g, mat, COUNT);
    mesh.instanceMatrix = matrices;
    mesh.frustumCulled = false;
    animal.add(mesh);
  }
  train(cuff([[-0.85, 0], [-0.8, 0.6], [-0.6, 0.84], [0.5, 0.88], [0.7, 0.7], [0.8, 0]], 0, tau, 0, 28), ink);
  train(cuff([[-0.56, 0.86], [-0.56, 1.0], [-0.645, 0.995], [-0.67, 0.86]], -1.84, 1.84), seam);
  train(cuff([[0.52, 0.84], [0.5, 0.91], [0.4, 0.94], [0.1, 0.985], [-0.25, 1.025], [-0.5, 1.055], [-0.55, 1.05], [-0.55, 0.98]], -1.86, 1.86), ivory);
  train(cuff([[-0.51, 1.045], [-0.52, 1.074], [-0.57, 1.076], [-0.585, 1.04], [-0.57, 0.99]], -1.88, 1.88), gold);
  train(cuff([[0.48, 0.84], [0.44, 0.9], [-0.3, 0.98], [-0.46, 0.985], [-0.48, 0.9]], 1.91, tau - 1.91, 0, 22), bone);
  train(cuff([[-0.41, 0.98], [-0.43, 1.012], [-0.475, 1.012], [-0.49, 0.95]], 1.96, tau - 1.96, 0, 22), gold);
  // The lateral line, lit like the ports along a hull.
  const wells: BufferGeometry[] = [], ports: BufferGeometry[] = [];
  for (const s of sides) {
    wells.push(gem(1, 0.06, 0.15, 0.26).rotateZ(-s * 0.2).translate(s * 0.985, 0.17, -0.1));
    ports.push(gem(1, 0.05, 0.085, 0.15).rotateZ(-s * 0.2).translate(s * 1.02, 0.176, -0.1));
  }
  // Down the belly, a column of lights that carries the voice.
  wells.push(gem(1, 0.24, 0.05, 0.32).translate(0, -0.985, -0.02));
  ports.push(gem(1, 0.15, 0.06, 0.2).translate(0, -1.005, -0.02));
  train(join(wells), gold);
  train(join(ports), beam);
  // Solar vanes along the spine. Their height swells at the shoulder and again before the tail.
  train(surface(8, 10, (u, v) => {
    const h = 0.95 + 0.62 * u * (1 - 0.35 * v);
    return [0, h, 0.42 - 0.9 * v - 1.05 * u * u * (1 - 0.3 * v)];
  }), sails);

  // ---- engines: one at each shoulder, one at the root of the tail
  const engines: Group[] = [], flares: ReturnType<typeof glow>[] = [];
  for (let i = 0; i < 2; i++) {
    const g = group(animal);
    fit(g, ink, oval(0, 0, 0, 0.034, 0.034, 0.02));
    fit(g, gold, hoop(0.03, 0.005, 0.01), hoop(0.017, 0.0024, 0.02));
    fit(g, beam, oval(0, 0, 0.012, 0.013, 0.013, 0.011), hoop(0.0235, 0.0026, 0.0155));
    engines.push(g);
  }
  fit(tail, ink, surface(8, 28, (u, v) => [(0.017 + 0.009 * sin(u * 2.4)) * sin(tau * v), (0.017 + 0.009 * sin(u * 2.4)) * cos(tau * v), 0.02 - 0.062 * u]));
  fit(tail, gold, hoop(0.024, 0.0036, -0.042), hoop(0.026, 0.0022, -0.012));
  fit(tail, beam, oval(0, 0, -0.036, 0.016, 0.016, 0.009));
  const plume = new ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true, side: DoubleSide,
    uniforms: { tint: light, time, life, voice: voiceU, shown },
    vertexShader: 'varying vec2 st; void main(){ st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */ `
      varying vec2 st; uniform vec3 tint; uniform float time,life,voice,shown;
      void main(){
        float k=pow(1.-st.x,1.7)*(.75+.25*sin(st.x*34.-time*22.))*life*shown;
        gl_FragColor=vec4(mix(tint,vec3(1.,.96,.88),pow(1.-st.x,5.)),1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*k,k*.55);
      }`,
  });
  const jet = { g: group(tail), tips: [new Vector3(0, 0, -0.2), new Vector3(0, 0, -0.1)] };
  fit(jet.g, plume, surface(14, 18, (u, v) => {
    const r = 0.021 * (1 - u) ** 0.6 * (1 + 0.25 * sin(u * 3));
    return [r * sin(tau * v), r * cos(tau * v), -0.042 - 0.15 * u];
  }));
  for (const [parent, size, z] of [[engines[0], 0.17, 0.03], [engines[1], 0.17, 0.03], [tail, 0.24, -0.06]] as [Group, number, number][]) {
    const flare = glow(TONE.light, size);
    flare.position.z = z;
    parent.add(flare);
    flares.push(flare);
  }

  // ---- the gate
  const R = 0.425;
  const band = (section: number[][]) => surface(section.length - 1, 144, (u, v) => {
    const [r, z] = section[Math.round(u * (section.length - 1))];
    return [r * sin(tau * v), r * cos(tau * v), z];
  });
  fit(dial, ink, band([[R - 0.012, -0.012], [R - 0.012, 0.012], [R + 0.012, 0.012], [R + 0.012, -0.012], [R - 0.012, -0.012]]));
  fit(dial, beam, hoop(R, 0.0042, 0.012), hoop(R, 0.0042, -0.012));
  const gateGold: BufferGeometry[] = [hoop(R + 0.013, 0.0058, 0.009), hoop(R + 0.013, 0.0058, -0.009), hoop(R - 0.013, 0.0046, 0.009), hoop(R - 0.013, 0.0046, -0.009)];
  for (let i = 0; i < 48; i++) {
    const major = i % 12 === 0, mid = i % 4 === 0;
    gateGold.push(major ? gem(0.03, 1.35, 0.9, 0.9).translate(0, R, 0).rotateZ(i * tau / 48)
      : gem(0.01, 0.34, mid ? 2.2 : 0.9, 0.7).translate(0, R - 0.02, 0).rotateZ(i * tau / 48));
  }
  fit(dial, gold, ...gateGold);
  const lamps: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) for (const s of sides) lamps.push(gem(0.012, 1.4, 0.8, 0.6).translate(0, R, s * 0.026).rotateZ(i * PI / 2));
  fit(dial, beam, ...lamps);
  // A skin of light inside the rail, only strong when it is crossed.
  const film = new ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true, side: DoubleSide,
    uniforms: { tint: light, time, surge, life },
    vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */ `
      varying vec2 p; uniform vec3 tint; uniform float time,surge,life;
      void main(){
        float r=length(p)/${R};
        float k=pow(r,9.)*.34+surge*.5*pow(r,3.)*pow(.5+.5*sin(r*30.+time*9.),4.);
        gl_FragColor=vec4(tint,1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*k*life,k*life*.25);
      }`,
  });
  fit(gate, film, new CircleGeometry(R - 0.012, 72));

  // ---- whiskers, rebuilt each frame so they trail
  const HAIR = 22, HSIDE = 6;
  const hair = surface(2 * HAIR + 1, HSIDE, () => [0, 0, 0]);
  {
    const keep: number[] = [], index = hair.index!;
    for (let i = 0; i < index.count; i += 6) if (Math.floor(i / 6 / HSIDE) !== HAIR) for (let j = 0; j < 6; j++) keep.push(index.getX(i + j));
    hair.setIndex(keep);
  }
  const hairPos = hair.getAttribute('position') as Float32BufferAttribute, hairNormal = hair.getAttribute('normal') as Float32BufferAttribute;
  hairPos.setUsage(DynamicDrawUsage);
  hairNormal.setUsage(DynamicDrawUsage);
  const whiskers = fit(head, gold, hair);
  whiskers.frustumCulled = false;
  const beads = sides.map(() => fit(head, beam, gem(0.0085, 0.75, 0.75, 1.7)));

  // ---- the pearl
  const pearl = group(sky);
  const amber = new ShaderMaterial({
    uniforms: { honey: { value: new Color(TONE.amber) }, time },
    vertexShader: `
      varying vec3 n,o;
      void main(){ o=position; n=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform vec3 honey; uniform float time; varying vec3 n,o;
      void main(){
        vec3 N=normalize(n);
        float l=dot(N,normalize(vec3(-.38,.72,.62)));
        float swirl=sin(o.y*46.+4.*sin(o.x*22.+time*.8)+3.*sin(o.z*25.-time*.6));
        vec3 c=mix(vec3(.62,.13,.008),honey*1.08,.55+.42*l+.09*swirl);
        c+=vec3(1.,.9,.68)*(pow(max(0.,l),30.)+.75*pow(1.-abs(N.z),3.));
        c+=honey*.8*pow(max(0.,-N.y),3.);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  fit(pearl, amber, new SphereGeometry(0.083, 40, 28));
  const orbit = group(pearl);
  fit(orbit, gold, hoop(0.112, 0.0045), gem(0.014, 1, 1, 1).translate(0.112, 0, 0), gem(0.01, 1, 1, 1).translate(-0.112, 0, 0));
  const halo = glow(TONE.amber, 0.5);
  halo.position.z = -0.03;
  pearl.add(halo);

  // ---- star-dust shed by the tail
  const DUST = 150, LIFE = 1.7;
  const dust = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(2, 2);
  dust.index = quad.index;
  dust.setAttribute('position', quad.getAttribute('position'));
  const mote = new InstancedBufferAttribute(new Float32Array(DUST * 4), 4);
  mote.setUsage(DynamicDrawUsage);
  dust.setAttribute('mote', mote);
  dust.instanceCount = DUST;
  const wake = new Mesh(dust, new ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    uniforms: { tint: light },
    vertexShader: `
      attribute vec4 mote; varying vec2 p;
      void main(){ p=position.xy; vec4 q=modelViewMatrix*vec4(mote.xyz,1.); q.xy+=p*mote.w; gl_Position=projectionMatrix*q; }`,
    fragmentShader: /* glsl */ `
      varying vec2 p; uniform vec3 tint;
      void main(){
        vec2 a=abs(p);
        float s=smoothstep(.22,.0,a.x*a.y*9.+.22*max(a.x,a.y)-.0);
        s*=smoothstep(1.,.7,max(a.x,a.y));
        float core=smoothstep(.3,.08,length(p));
        float k=max(s,core);
        gl_FragColor=vec4(mix(tint,vec3(1.,.97,.9),core),1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*k,k*.8);
      }`,
  }));
  wake.frustumCulled = false;
  sky.add(wake);
  const birth = new Float32Array(DUST * 6), age = Float32Array.from({ length: DUST }, (_, i) => LIFE * i / DUST);

  // ---- rig
  const bones = ROUTES.map((route) => {
    const curve = new CatmullRomCurve3(route.map((p) => new Vector3(...p)));
    curve.arcLengthDivisions = 80;
    const nodes = curve.getSpacedPoints(COUNT), mid = new Vector3();
    // The centre is that of the fixed-length chain, scaled about the drawn one.
    for (const n of nodes) mid.addScaledVector(n, 1 / (COUNT + 1));
    return { mid, dir: Array.from({ length: COUNT }, (_, i) => nodes[i + 1].clone().sub(nodes[i]).normalize()) };
  });
  const N = MOODS.length;
  const springs = MOODS.map((_, i) => new Spring(i ? 0 : 1, 88, 13.5));
  const w = new Float32Array(N), lag = new Float32Array(COUNT * N);
  const nodes = Array.from({ length: COUNT + 1 }, () => new Vector3());
  const spine = Array.from({ length: COUNT }, () => new Vector3());
  const frames = Array.from({ length: COUNT }, () => new Quaternion());
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), p = new Vector3(), q3 = new Vector3(), size = new Vector3();
  const centre = new Vector3(), back = new Vector3(), normal = new Vector3(0.6, 0, 0.8), aim = new Vector3(), front = new Vector3(0, 0, 1);
  const q = new Quaternion(), headQ = new Quaternion(), roll = new Quaternion(), m = new Matrix4(), base = new Matrix4(), joint = new Matrix4();
  const euler = new Euler(0, 0, 0, 'YXZ'), axis = new Vector3(-0.12, 0.16, 1).normalize();
  const probes = [new Vector3(0, -0.02, NOSE), new Vector3(0, -0.12, 0.2), ...sides.flatMap((s) => [new Vector3(s * 0.118, 0.27, -0.25), new Vector3(s * 0.13, 0.22, -0.11), new Vector3(s * 0.13, 0, -0.18)])];
  const yaw = new Follow(0, 0.1), pitch = new Follow(0, 0.1), vx = new Follow(0, 0.16), vy = new Follow(0, 0.16), vz = new Follow(0, 0.16);
  const perk = new Spring(0, 130, 11), spread = new Spring(0, 90, 10), offerS = new Spring(0, 95, 9.5), swing = new Spring(0, 40, 6), turnLag = new Follow(0, 0.2);
  const tint = new Color(TONE.light), mint = new Color(TONE.mint), warm = new Color(TONE.amber);
  let last = '', clock = 0, leap = 9, spin = 0, dialPhase = 0, started = false;

  /** Leaves x alone until it nears the limit, then rounds off. */
  const knee = (x: number, limit: number) => (x < limit - 0.09 ? x : limit - 0.09 + 0.09 * Math.tanh((x - limit + 0.09) / 0.09));
  const mix = (a: number[]) => {
    let v = 0;
    for (let j = 0; j < N; j++) v += w[j] * a[j];
    return v;
  };
  /** Shorten a fin, never the pose, when its tip would leave the Steward's cylinder. */
  function fold(fin: { g: Group; tips: Vector3[] }, parent: Matrix4 | null) {
    fin.g.updateMatrix();
    if (parent) joint.multiplyMatrices(base, parent).multiply(fin.g.matrix);
    else joint.multiplyMatrices(base, fin.g.matrix);
    p.setFromMatrixPosition(joint);
    const r0 = hypot(p.x, p.z), y0 = p.y, top = 1.815 - sky.position.y, safe = 0.572;
    let reach = 1;
    for (const tip of fin.tips) {
      q3.copy(tip).applyMatrix4(joint);
      const r = hypot(q3.x, q3.z);
      if (r > safe && r > r0) reach = min(reach, max(0, safe - r0) / (r - r0));
      if (q3.y > top && q3.y > y0) reach = min(reach, max(0, top - y0) / (q3.y - y0));
    }
    fin.g.scale.multiplyScalar(max(0.001, reach));
  }

  return {
    root,
    update(f) {
      const { reduced, night, presence } = f;
      const still = reduced || f.dt <= 0, dt = reduced ? 0 : f.dt, t = reduced ? 3.6 : f.time;
      const beat = reduced ? 0 : f.beat, voice = reduced ? 0.55 * f.weight.speaking : f.voice;
      if (last !== f.mood) { last = f.mood; clock = 0; if (last === 'thinking' && w[2] < 0.05) spin = 2; }
      clock += dt;
      leap = last === 'approved' ? clock : leap + dt;
      for (let j = 0; j < N; j++) w[j] = springs[j].to(f.weight[MOODS[j]], still ? 0 : dt);
      const [idle, hear, think, talk, ask, yes, sleep] = w as unknown as number[];
      const awake = clamp(1 - sleep);
      // Each vertebra takes its cue from the one ahead of it.
      const k = still ? 1 : 1 - Math.pow(0.5, dt / 0.017);
      for (let i = 0; i < COUNT; i++) for (let j = 0; j < N; j++) {
        const a = i * N + j;
        lag[a] += ((i ? lag[a - N] : w[j]) - lag[a]) * k;
        if (still) lag[a] = w[j];
      }
      const turn = yaw.to(f.look.yaw, dt) * awake, nod = pitch.to(f.look.pitch, dt) * awake;
      const late = turnLag.to(turn, dt);
      const dx = vx.to(reduced ? 0 : clamp(f.travel.x, -1, 1), dt), dy = vy.to(reduced ? 0 : clamp(f.travel.y, -1, 1), dt), dz = vz.to(reduced ? 0 : clamp(f.travel.z, -1, 1), dt);
      const drift = sin(t * 1.15) * awake;

      // Approval: gather, throw a full loop down the length of the body, settle.
      const loopAt = (i: number) => {
        if (still || leap > 3) return 0;
        const s = leap - 0.2 - 0.034 * i, go = smooth(s / 0.92);
        const a = -0.42 * sin(PI * clamp((s + 0.2) / 0.26)) * (s < 0.06 ? 1 : 0) + tau * go + 0.2 * sin(PI * smooth((s - 0.86) / 0.5));
        return a;
      };

      sky.visible = presence > 0.001;
      const breathe = reduced ? 0 : sin(t * 1.05) * sleep;
      sky.position.y = 1.232 + 0.008 * breathe + 0.018 * drift - 0.16 * sleep - 0.01 * hear;
      const arrive = smooth((presence - 0.12) / 0.8), reveal = arrive * (COUNT + 5) - 1.5;
      const present = presence > 0.995;

      // ---- head direction
      const nudge = ask * (still ? 0 : max(0, sin(clock * 1.9 - 1.1)) ** 8);
      const helix = still ? 0.6 : spin;
      if (!still) spin -= dt * think * (1.5 - 1.05 * cos(spin - 0.95));
      euler.set(
        mix(HEAD_PITCH) + 0.75 * nod + 0.035 * drift - 0.06 * voice - 0.2 * beat * hear + 0.12 * nudge - 0.12 * dy,
        mix(HEAD_YAW) + turn * (0.75 - 0.25 * think) + 0.45 * dx + 0.05 * sin(t * 0.61) * idle,
        mix(HEAD_ROLL) + 0.05 * sin(t * 0.8) * hear - 0.22 * dx + 0.05 * voice * sin(t * 2.1),
      );
      headQ.setFromEuler(euler);
      headQ.premultiply(roll.setFromAxisAngle(axis, loopAt(0)));
      back.set(0, 0, -1).applyQuaternion(headQ);

      // ---- spine: blend directions, keep the length
      centre.set(0, 0, 0);
      nodes[0].set(0, 0, 0);
      const swim = awake * (1 - 0.75 * hear - 0.35 * ask);
      for (let i = 0; i < COUNT; i++) {
        const d = spine[i], u = i / COUNT;
        d.set(0, 0, 0);
        for (let j = 0; j < N; j++) d.addScaledVector(bones[j].dir[i], lag[i * N + j]);
        if (i) d.addScaledVector(spine[i - 1], 0.22);
        d.normalize();
        const wave = (0.08 + 0.24 * u) * swim, a = 2.1 * t - i * 0.42;
        const s = wave * sin(a) + 0.12 * voice * sin(5 * t - i * 0.6) * u, c = 0.7 * wave * cos(a);
        d.set(d.x - d.y * s, d.y + d.x * s, d.z + c * 0.7);
        d.x -= (dx * 1.15 + late * 0.35) * u;
        d.y -= dy * 0.7 * u;
        d.z -= dz * 0.7 * u;
        d.normalize();
        if (leap < 3) d.applyAxisAngle(axis, loopAt(i + 1));
        d.lerp(back, 0.85 * (1 - smooth(i / 3.4))).normalize();
        nodes[i + 1].copy(nodes[i]).addScaledVector(d, STEP);
        centre.addScaledVector(nodes[i + 1], 1 / (COUNT + 1));
      }
      p.set(0, 0, 0);
      for (let j = 0; j < N; j++) p.addScaledVector(bones[j].mid, w[j]);
      p.sub(centre);
      p.z -= 0.16 * (1 - arrive);
      p.x += 0.05 * dx;
      p.y -= 0.03 * beat * yes;
      for (const n of nodes) n.add(p);

      animal.rotation.y = Math.atan2(sin(helix), cos(helix)) * think;
      animal.rotation.x = 0.62 * sleep;
      animal.scale.setScalar(1 - 0.06 * sleep + 0.012 * breathe);
      animal.visible = arrive > 0.001;
      const placeHead = () => head.position.set(0, 0.004, -NAPE - 0.012).applyQuaternion(headQ).add(nodes[0]);
      placeHead();
      // Ease the whole animal inward if the nose or an antler would leave the cylinder.
      let px = 0, pz = 0, py = 0;
      for (const probe of probes) {
        p.copy(probe).applyQuaternion(headQ).add(head.position).applyQuaternion(animal.quaternion).multiplyScalar(animal.scale.x);
        const r = hypot(p.x, p.z), over = r - 0.556, high = p.y - (1.782 - sky.position.y);
        if (over > 0) { px = abs(p.x / r * over) > abs(px) ? p.x / r * over : px; pz = abs(p.z / r * over) > abs(pz) ? p.z / r * over : pz; }
        py = max(py, high);
      }
      p.set(px, py, pz).applyQuaternion(q.copy(animal.quaternion).invert());
      for (let i = 0; i <= COUNT; i++) {
        const n = nodes[i].sub(p), u = i / COUNT;
        const r = hypot(n.x, n.z), wall = 0.55 - 1.15 * girth(u);
        const s = knee(r, wall) / (r || 1);
        n.x *= s; n.z *= s;
        n.y = n.y > 0 ? knee(n.y, 1.7 - sky.position.y - girth(u)) : -knee(-n.y, sky.position.y - 0.42);
      }
      placeHead();
      head.quaternion.copy(headQ);
      head.scale.setScalar(present ? 1 : max(0.001, smooth((reveal + 2) / 2.5)));

      // ---- plates
      X.set(1, 0, 0).applyQuaternion(headQ);
      for (let i = 0; i < COUNT; i++) {
        Z.subVectors(nodes[i], nodes[i + 1]);
        const len = Z.length();
        Z.divideScalar(len || 1);
        Y.crossVectors(Z, X).normalize();
        X.crossVectors(Y, Z).normalize();
        q.setFromRotationMatrix(m.makeBasis(X, Y, Z));
        frames[i].copy(q);
        const r = girth((i + 0.5) / COUNT) * (present ? 1 : max(0.0001, smooth((reveal - i) / 2)));
        m.compose(p.lerpVectors(nodes[i], nodes[i + 1], 0.5), q, size.set(r, r * 0.94, len * (0.98 + 0.05 * voice * sin(i - t * 8))));
        m.toArray(matrices.array, i * 16);
      }
      matrices.needsUpdate = true;

      // ---- tail, turned so its broad side stays towards the front
      tail.position.copy(nodes[COUNT]);
      Y.set(-Z.y, Z.x, 0).addScaledVector(q3.set(0, 1, 0).applyQuaternion(frames[COUNT - 1]), 0.3);
      Y.addScaledVector(Z, -Y.dot(Z)).normalize();
      X.crossVectors(Y, Z);
      tail.quaternion.setFromRotationMatrix(m.makeBasis(X, Y, Z));
      tail.rotateZ(0.16 * sin(2.1 * t - 8) * awake);
      tail.rotateY(0.2 * sin(2.1 * t - 9.2) * swim);
      const rear = present ? 1 : max(0.001, smooth((reveal - COUNT) / 2.5));
      tail.scale.setScalar(rear);
      const open = 1 - 0.75 * sleep - 0.2 * think + 0.18 * yes + 0.1 * talk + 0.06 * sin(2.1 * t - 9) * awake;
      for (let i = 0; i < 4; i++) {
        const { g } = lobes[i], up = i % 2 ? -1 : 1;
        g.position.z = -0.018;
        g.rotation.set(0, PI / 2, i > 1 ? PI / 2 : 0, 'ZYX');
        g.scale.set(1, up * open, 1);
      }

      // ---- wings: placed on the shoulder, aimed for the audience
      const flare = spread.to(mix([0, 0.1, -0.25, 0.55, -0.1, 0.6, 0]) + 0.7 * voice + 0.35 * beat, dt);
      const shoulder = frames[1];
      for (let i = 0; i < 2; i++) {
        const s = sides[i], stroke = sin(2.1 * t - 0.6 + 0.4 * i) * awake;
        const place = (g: Group, node: number, out: number, down: number) => {
          const r = girth(node / COUNT);
          g.position.set(s * r * out, -r * down, 0).applyQuaternion(frames[node]).add(nodes[node]);
        };
        const engine = engines[i], wing = wings[i].g, hip = hips[i].g;
        const grown = present ? 1 : max(0.001, smooth((reveal - 3) / 3));
        place(engine, 2, 1.0, 0.3);
        engine.quaternion.copy(shoulder).multiply(roll.setFromEuler(euler.set(0.25, s * PI / 2, 0)));
        engine.scale.setScalar(grown);
        place(wing, 2, 1.02, 0.32);
        //                       idle   hear  think   talk    ask    yes  sleep
        euler.set(
          mix([0.35, 0.1, 0.3, 0.05, 0.4, 0.05, 0.9]) + 0.1 * stroke,
          s * (mix([0.85, -0.35, 1.0, 0.1, 0.75, 0.05, 1.3]) + 0.12 * stroke * idle),
          s * (mix([-0.75, -0.1, -0.55, 0.12, -0.85, -0.55, -0.9]) + 0.42 * flare + 0.12 * stroke) - 0.61 * yes,
        );
        wing.quaternion.setFromEuler(euler);
        if (leap < 3) wing.quaternion.premultiply(roll.setFromAxisAngle(axis, loopAt(3)));
        wing.scale.set(s, 1 - 0.55 * sleep - 0.2 * think, 1).multiplyScalar(grown * (1 - 0.35 * sleep - 0.22 * think - 0.15 * ask));
        place(hip, 11, 0.95, 0.45);
        hip.quaternion.copy(frames[11]).multiply(roll.setFromEuler(euler.set(0.5, s * (1.02 + 0.3 * sleep), s * (-0.5 + 0.2 * stroke))));
        hip.scale.set(s, 1, 1).multiplyScalar(present ? 1 : max(0.001, smooth((reveal - 12) / 3)));
      }

      // ---- face
      const ears = perk.to(mix([0, 1, -0.45, 0.25, 0.35, 0.3, -0.8]) + 0.4 * beat, dt);
      const lash = swing.to(-1.4 * dx - 1.1 * (turn - late), dt);
      for (let i = 0; i < 2; i++) {
        const s = sides[i];
        antlers[i].rotation.set(0.34 * ears + 0.03 * sin(2.3 * t + s), 0.12 * lash, -s * (0.16 * ears + 0.02 * drift), 'YXZ');
        // Eyes find the person even when the head is turned away.
        aim.set(sin(turn) * cos(nod), -sin(nod), cos(turn) * cos(nod));
        if (think > 0.01) aim.y += 0.5 * think;
        if (ask > 0.01) aim.lerp(q3.set(0.1, -0.7, 0.7), 0.35 * ask * (0.5 + 0.5 * sin(t * 1.3)));
        aim.applyQuaternion(q.copy(headQ).invert());
        const g = eyes[i].uniforms.gaze.value as Vector3;
        g.set(clamp(aim.dot(eyeAxis[i][0]) * 0.75, -0.55, 0.55), clamp(aim.dot(eyeAxis[i][1]) * 0.45, -0.22, 0.25), 0);
        const blink = reduced ? 0 : max(0, 1 - abs(((t + 1.2) % 4.9) - 2.45) * 8.5);
        eyes[i].uniforms.lid.value = clamp(max(blink * awake, 0.3 - 0.24 * hear + 0.32 * think + 0.02 * ask + 0.1 * yes + 0.9 * sleep));
      }
      jaw.rotation.x = 0.03 + 0.34 * voice + 0.05 * talk + 0.1 * beat * yes;
      breath.scale.setScalar(max(0.001, 0.5 * talk + 0.8 * voice));
      crest.g.rotation.set(0, PI / 2, -0.62 + 0.5 * ears + 0.05 * sin(3 * t) * awake, 'YXZ');
      crest.g.scale.set(1, 1, 1);

      // ---- whiskers
      const contain = (v: Vector3, wall: number) => {
        v.applyQuaternion(headQ).add(head.position);
        const r = knee(hypot(v.x, v.z), wall) / (hypot(v.x, v.z) || 1);
        v.x *= r; v.z *= r;
        v.y = min(v.y, 1.82 - sky.position.y);
        v.sub(head.position).applyQuaternion(q.copy(headQ).invert());
      };
      const flowOut = 0.1 * hear + 0.05 * talk;
      for (let i = 0; i < 2; i++) {
        const s = sides[i];
        for (let a = 0; a <= HAIR; a++) {
          const u = a / HAIR, r = 0.0033 * (1 - u) ** 0.6 + 0.001;
          const wag = u * u * awake;
          const at = (v: number, out: Vector3) => out.set(
            s * (0.046 + 0.135 * v ** 0.8 + 0.02 * sin(v * 3) + flowOut * v + 0.02 * wag * sin(2.6 * t - v * 4 + i)) + 0.12 * lash * v * v,
            -0.04 - (0.034 * sin(v * 4.2) + 0.075 * v - 0.07 * v ** 3) * (1 - 0.8 * hear) + 0.12 * v * v * hear + 0.026 * wag * cos(2.3 * t - v * 4.5 + i),
            0.175 + 0.045 * sin(v * 3) - 0.4 * v ** 1.7 + 0.14 * hear * v,
          );
          at(u, p);
          at(u + 0.02, q3);
          contain(p, 0.578);
          contain(q3, 0.578);
          q3.sub(p).normalize();
          X.set(0, 1, 0).cross(q3).normalize();
          Y.crossVectors(q3, X);
          for (let b = 0; b <= HSIDE; b++) {
            const o = (i * (HAIR + 1) + a) * (HSIDE + 1) + b, c = cos(tau * b / HSIDE), e = sin(tau * b / HSIDE);
            hairNormal.setXYZ(o, X.x * c + Y.x * e, X.y * c + Y.y * e, X.z * c + Y.z * e);
            hairPos.setXYZ(o, p.x + r * hairNormal.getX(o), p.y + r * hairNormal.getY(o), p.z + r * hairNormal.getZ(o));
          }
          if (a === HAIR) {
            beads[i].position.copy(p);
            beads[i].quaternion.setFromUnitVectors(front, q3);
          }
        }
      }
      hairPos.needsUpdate = hairNormal.needsUpdate = true;

      // ---- keep the fins inside
      animal.updateMatrix();
      base.copy(animal.matrix);
      head.updateMatrix();
      tail.updateMatrix();
      fold(crest, head.matrix);
      jet.g.scale.set(1, 1, 0.7 + 0.35 * yes + 0.3 * voice + 0.4 * hypot(dx, dy, dz));
      fold(jet, tail.matrix);
      for (const lobe of lobes) fold(lobe, tail.matrix);
      for (const wing of wings) fold(wing, null);
      for (const hip of hips) fold(hip, null);

      // ---- the gate rides the spine, except where the body coils inside it
      let at = mix(GATE_AT);
      if (!present) at = arrive < 0.8 ? clamp(reveal, 0, COUNT - 1) : COUNT - 1 + (at - COUNT + 1) * smooth((arrive - 0.8) / 0.2);
      at = clamp(at, 0, COUNT - 0.01);
      const i0 = Math.floor(at), free = clamp(mix(FREE)) * (present ? 1 : arrive);
      p.lerpVectors(nodes[i0], nodes[i0 + 1], at - i0);
      Z.copy(spine[i0]).lerp(spine[min(COUNT - 1, i0 + 1)], at - i0);
      p.applyMatrix4(animal.matrix);
      Z.applyQuaternion(animal.quaternion);
      if (Z.dot(normal) < 0) Z.negate();
      q3.set(0.16 * sin(t * 0.9) * think, 1, 0.12 * think + 0.72 * sleep).multiplyScalar(normal.y < 0 ? -1 : 1);
      Z.lerp(q3, free).normalize();
      if (still || !started) normal.copy(Z);
      else normal.lerp(Z, 1 - Math.pow(0.5, dt / 0.05)).normalize();
      q3.set(0, think * (0.23 * sin(still ? 0.4 : clock * 1.15) - 0.08) - 0.05 * sleep, 0);
      gate.position.copy(p).lerp(q3, free);
      gate.quaternion.setFromUnitVectors(front, normal);
      let ring = mix(GATE_SIZE) * smooth(presence * 3.2) * (1 + 0.05 * beat + 0.012 * drift);
      // It closes to a collar while it changes role, so the rail never sweeps through the head.
      ring *= 1 - 0.56 * smooth(5 * free * (1 - free));
      // Horizontal reach of a tilted ring.
      const offset = hypot(gate.position.x, gate.position.z);
      const lean = offset > 1e-4 ? (normal.x * gate.position.x + normal.z * gate.position.z) / offset : 0;
      ring = min(ring, max(0.05, (0.56 - offset * sqrt(max(0, 1 - lean * lean)) - 0.25 * offset * abs(lean)) / 0.452));
      gate.scale.setScalar(max(0.001, ring));
      dialPhase += dt * (0.14 - 0.5 * think + 2.2 * beat * (yes + hear));
      dial.rotation.z = reduced ? 0.27 : dialPhase;

      // ---- pearl
      const offer = offerS.to(ask > 0.4 ? 1 : 0, dt);
      pearl.position.set(0.05, -0.17 + 0.012 * drift + 0.03 * nudge, 0.09 + 0.26 * offer + 0.04 * nudge);
      pearl.scale.setScalar(max(0.001, clamp(ask, 0, 1.2) * (0.45 + 0.55 * offer + 0.1 * nudge) * arrive));
      pearl.visible = ask * arrive > 0.01;
      orbit.rotation.set(1.15 + 0.15 * sin(t * 0.7), 0.3 * sin(t * 0.5), t * 0.9, 'YXZ');
      const throb = 0.5 + 0.5 * cos(t * 3.2);
      halo.material.opacity = 0.42 + 0.3 * throb + 0.2 * night;

      // ---- star-dust
      const seed = !started || still;
      tail.updateMatrix();
      m.multiplyMatrices(animal.matrix, tail.matrix);
      p.set(0, 0, -0.05).applyMatrix4(m);
      Z.set(0, 0, -1).transformDirection(m);
      const dustLevel = awake * (0.75 + 0.9 * yes + 0.4 * talk + 0.4 * hypot(dx, dy, dz)) * (present ? 1 : rear);
      for (let i = 0; i < DUST; i++) {
        const b = i * 6;
        age[i] += dt;
        if (age[i] >= LIFE || seed) {
          if (!seed) age[i] %= LIFE;
          birth[b] = p.x; birth[b + 1] = p.y; birth[b + 2] = p.z;
          birth[b + 3] = Z.x; birth[b + 4] = Z.y; birth[b + 5] = Z.z;
        }
        const u = age[i] / LIFE, run = 0.3 * (1 - (1 - u) ** 2), a = i * 2.4 + 1.6 * u, d = 0.012 + 0.075 * u * (0.35 + abs(sin(i * 7.3)));
        let mx = birth[b] + birth[b + 3] * run + d * cos(a) - dx * 0.2 * u, mz = birth[b + 2] + birth[b + 5] * run + d * sin(a * 1.3);
        const my = clamp(birth[b + 1] + birth[b + 4] * run + d * sin(a) - 0.05 * u * u, 0.03 - sky.position.y, 1.83 - sky.position.y), r = hypot(mx, mz);
        const near = smooth((1.83 - sky.position.y - my) / 0.08);
        if (r > 0.565) { mx *= 0.565 / r; mz *= 0.565 / r; }
        mote.setXYZW(i, mx, my, mz, (0.005 + 0.014 * abs(sin(i * 83)) ** 5) * sin(PI * min(1, u * 1.15 + 0.12)) * dustLevel * near);
      }
      mote.needsUpdate = true;
      started = true;

      // ---- light
      const heart = (0.5 + 0.5 * cos(t * 2.6)) ** 4;
      light.value.copy(tint).lerp(warm, 0.55 * clamp(ask)).lerp(mint, clamp(yes));
      beam.color.copy(light.value).multiplyScalar((0.95 + 0.3 * heart + 0.5 * night + 0.6 * voice) * awake + 0.1);
      plasma.value.set(VIOLET).lerp(warm, smooth(ask)).lerp(mint, clamp(yes));
      seam.color.copy(plasma.value).multiplyScalar((1.15 + 0.3 * heart + 0.5 * night + 1.1 * voice + 0.5 * beat) * awake + 0.06);
      flow.value = still ? 1.2 : flow.value + dt * (2.2 + 1.6 * think - 7 * talk);
      surge.value = clamp(voice + 0.8 * beat);
      voiceU.value = voice;
      joy.value = clamp(yes);
      time.value = t;
      dark.value = night;
      life.value = awake;
      shown.value = arrive;
      for (let i = 0; i < 3; i++) {
        flares[i].material.color.copy(light.value);
        flares[i].material.opacity = (0.46 + 0.26 * heart + 0.3 * night + 0.5 * voice + 0.3 * beat) * awake * arrive * (i === 2 ? rear : 1);
      }
      
      const shade = 1 - 0.66 * sleep;
      ivory.color.set(0xefe8e0).multiplyScalar(shade);
      mask.color.copy(ivory.color);
      bone.color.set(0xcdbfb2).multiplyScalar(shade);
      pale.color.set(0xe0d6cc).multiplyScalar(shade);
      ivory.emissiveIntensity = mask.emissiveIntensity = pale.emissiveIntensity = (0.024 + 0.05 * night) * (1 - 0.7 * sleep);
      bone.emissiveIntensity = (0.014 + 0.04 * night) * (1 - 0.7 * sleep);
      gold.emissiveIntensity = (0.09 + 0.24 * night) * (1 - 0.5 * sleep);
    },
  };
}
