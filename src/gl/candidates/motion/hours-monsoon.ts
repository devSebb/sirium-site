import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Group,
  InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix4, Mesh, MeshStandardMaterial,
  PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Follow, glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, limit, pi, sin } from './form';

/** Monsoon: a woman in a storm coat, caught mid-step as she draws the rain aside.
 *
 * She is solid, cut by hand from lofted sections. Every free drop of water is one instance in a
 * single buffer: the rain, the curtain her palm turns, the hem breaking up, the spray that
 * winds up her back and the beads strung through her curls. */

const { sqrt, abs, max, min, hypot, floor } = Math;
const { lerp, smoothstep } = MathUtils;
const TAU = pi * 2;
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const hash = (n: number) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); };
const fract = (n: number) => n - floor(n);

// ── Surfaces ───────────────────────────────────────────────────────────────

/** A grid with its own metric coordinates, so beads keep their size on every part. */
function sheet(cols: number, rows: number, draw: (u: number, v: number, p: Vector3) => void,
  width: number, height: number, closed = false) {
  const count = (cols + 1) * (rows + 1);
  const position = new Float32Array(count * 3), metric = new Float32Array(count * 2);
  const index: number[] = [];
  const p = v3();
  for (let j = 0, k = 0; j <= rows; j++) for (let i = 0; i <= cols; i++, k++) {
    draw(i / cols, j / rows, p);
    p.toArray(position, k * 3);
    metric[k * 2] = (i / cols) * width;
    metric[k * 2 + 1] = (j / rows) * height;
    if (i < cols && j < rows) index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('metric', new BufferAttribute(metric, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (closed) weld(g, cols);
  return g;
}

/** Share normals across the seam of a closed loft. */
function weld(g: BufferGeometry, cols: number) {
  const n = g.getAttribute('normal');
  for (let k = 0; k < n.count; k += cols + 1) {
    const e = k + cols;
    const x = n.getX(k) + n.getX(e), y = n.getY(k) + n.getY(e), z = n.getZ(k) + n.getZ(e);
    const l = hypot(x, y, z) || 1;
    n.setXYZ(k, x / l, y / l, z / l);
    n.setXYZ(e, x / l, y / l, z / l);
  }
}

/** A tapered strand on a transported frame: fingers, curls, piping. */
function strand(points: Vector3[], radius: (t: number) => number, steps: number, sides: number) {
  const path = new CatmullRomCurve3(points).getPoints(steps);
  const tangent = v3(), side = v3(.31, .52, .8), up = v3();
  let row = -1;
  return sheet(sides, steps, (u, v, p) => {
    const j = Math.round(v * steps);
    if (j !== row) {
      row = j;
      tangent.subVectors(path[min(steps, j + 1)], path[max(0, j - 1)]).normalize();
      side.addScaledVector(tangent, -side.dot(tangent)).normalize();
      up.crossVectors(tangent, side);
    }
    const r = radius(v);
    p.copy(path[j]).addScaledVector(side, r * cos(u * TAU)).addScaledVector(up, r * sin(u * TAU));
  }, .03, .1, true);
}

type Row = readonly number[];
/** Catmull–Rom through a table whose first column increases. */
function table(rows: readonly Row[], y: number, n: number) {
  let k = 0;
  while (k < rows.length - 2 && y > rows[k + 1][0]) k++;
  const a = rows[max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[min(rows.length - 1, k + 2)];
  const h = c[0] - b[0], t = limit((y - b[0]) / h);
  const m0 = (c[n] - a[n]) * h / (c[0] - a[0]), m1 = (d[n] - b[n]) * h / (d[0] - b[0]);
  return b[n] + t * (m0 + t * (3 * (c[n] - b[n]) - 2 * m0 - m1 + t * (2 * (b[n] - c[n]) + m0 + m1)));
}

/** Rounded sections stacked in y, seam at the back. Angle 0 is the front. */
function loft(rows: readonly Row[], cols: number, steps: number, girth: number,
  shape?: (p: Vector3, a: number) => void) {
  const y0 = rows[0][0], y1 = rows[rows.length - 1][0];
  return sheet(cols, steps, (u, v, p) => {
    const a = (u * 2 - 1) * pi, y = lerp(y0, y1, v);
    p.set(sin(a) * table(rows, y, 1), y, table(rows, y, 3) + cos(a) * table(rows, y, 2));
    shape?.(p, a);
  }, girth, y1 - y0, true);
}

// ── Wet materials ──────────────────────────────────────────────────────────

const shared = () => ({
  uForm: { value: 1 }, uDusk: { value: 0 }, uClock: { value: 0 }, uMint: { value: 0 },
  uToRig: { value: new Matrix4() },
  uBlink: { value: 0 }, uMouth: { value: 0 }, uSway: { value: v3() },
});
type Shared = ReturnType<typeof shared>;

const COMMON = /* glsl */ `
  float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  // One staggered layer of standing drops: slope in xy, coverage in z.
  vec3 dew(vec2 m, float cell, float fill, float px){
    vec2 g=m/cell; g.x+=.5*mod(floor(g.y),2.);
    vec2 id=floor(g), q=fract(g)-.5;
    float a=h21(id), b=h21(id+17.3), e=h21(id+41.9);
    float r=.09+.2*a*a*a;
    q-=(vec2(e,b/fill)-.5)*(.94-2.*r);
    q.x*=1.+.2*q.y/r;
    q.y*=.86;
    float d=length(q)/r;
    float on=step(b,fill)*(1.-smoothstep(.72,1.,d))*(1.-smoothstep(.22,.62,px/cell));
    return vec3(q/r*on,on);
  }
  // The almond of the eye in face millimetres. Positive inside.
  float almond(vec3 p, float blink){
    float u=(abs(p.x)-31.)/15.4, s=max(0.,1.-u*u);
    float mid=132.6+1.9*u;
    float lo=mid-3.3*s, hi=mid+5.7*pow(s,.72);
    hi=mix(hi,lo-.3,blink);
    return min(hi-p.y,p.y-lo);
  }`;

type Kind = 'cloth' | 'skin' | 'face' | 'hair' | 'boot';
function wet(kind: Kind, uniforms: Shared) {
  const look = {
    cloth: [0x0e182f, .52, .1], skin: [0x965729, .46, .04], face: [0x9c5c2c, .5, .02],
    hair: [0x23130d, .62, .04], boot: [0x0b1220, .3, .15],
  }[kind];
  const m = new MeshStandardMaterial({ color: look[0], roughness: look[1], metalness: look[2], side: DoubleSide });
  const face = kind === 'face', warm = face || kind === 'skin', hair = kind === 'hair';
  // Large drops first, then a finer dew that only resolves in a close view.
  const layers = hair ? '' : warm
    ? 'vec3 w1=dew(vMetric,.0092,.88,px), w2=dew(vMetric+3.7,.0044,.9,px);'
    : 'vec3 w1=dew(vMetric,.0235,.6,px), w2=dew(vMetric+3.7,.0094,.55,px);';
  m.customProgramCacheKey = () => 'monsoon-' + kind;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = `attribute vec2 metric; uniform mat4 uToRig; uniform float uMouth; uniform vec3 uSway;
      varying vec2 vMetric; varying vec3 vRest, vRig;\n` + s.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vMetric=metric; vRest=position*1000.;
        ${face ? 'transformed.y-=uMouth*.0042*smoothstep(72.5,66.,vRest.y)*smoothstep(15.,50.,vRest.z);' : ''}
        ${hair ? 'transformed+=uSway*(clamp((position.y-.2)*9.,0.,1.)+clamp((-position.z-.08)*9.,0.,1.));' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vRig=(uToRig*modelMatrix*vec4(transformed,1.)).xyz;`);
    s.fragmentShader = `uniform float uForm,uDusk,uClock,uMint,uBlink,uMouth;
      varying vec2 vMetric; varying vec3 vRest, vRig;\n` + COMMON + "\n" + s.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        // She condenses drop by drop, face first, and leaves the same way.
        // Round drops swell on the surface until they touch and close it.
        vec2 fg=vMetric/.0135; fg.x+=.5*mod(floor(fg.y),2.);
        float grain=h21(floor(fg)+3.1);
        float order=.4*grain+.6*clamp(abs(vRig.y-1.55)/1.55,0.,1.);
        float swell=(uForm*1.62-order)*1.25-length(fract(fg)-.5);
        if(uForm<.999 && swell<0.) discard;
        float px=length(fwidth(vMetric));
        ${kind === 'cloth' ? `if(vMetric.y>.655){
          vec2 hg=vMetric/.0105; hg.x+=.5*mod(floor(hg.y),2.); vec2 hi=floor(hg), hq=fract(hg)-.5;
          float gone=smoothstep(.665,.805,vMetric.y+.02*sin(vMetric.x*31.));
          if(h21(hi)<gone*1.05 && length(hq)>.46*(1.-gone*.55)*step(.25,h21(hi+9.))) discard;
        }` : ''}
        ${face ? 'float lid=almond(vRest,uBlink); if(vRest.z>35. && lid>0.) discard;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${layers || 'vec3 w1=vec3(0.),w2=vec3(0.);'}
        float bead=max(w1.z,w2.z);
        ${face ? FACE : ''}
        ${warm ? 'diffuseColor.rgb*=mix(1.,1.3,bead);' : hair
          ? 'float fibre=.5+.5*sin(vMetric.x*1250.+vMetric.y*60.); diffuseColor.rgb*=.62+.8*fibre;'
          : 'float weave=.5+.5*sin((vMetric.x+vMetric.y*.45)*2600.); diffuseColor.rgb*=1.-.22*weave*(1.-smoothstep(.0003,.0011,px)); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.7,bead);'}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.11,bead);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 smoothN=normal;
        vec2 slope=w1.xy+w2.xy*(1.-w1.z);
        {
          vec3 e1=dFdx(-vViewPosition), e2=dFdy(-vViewPosition);
          vec2 d1=dFdx(vMetric), d2=dFdy(vMetric);
          vec3 a=cross(e2,normal), b=cross(normal,e1);
          vec3 T=a*d1.x+b*d2.x, B=a*d1.y+b*d2.y;
          float k=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));
          normal=normalize(normal*mix(1.,.62,bead)+(T*slope.x+B*slope.y)*k*.85);
        }`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 V=normalize(vViewPosition);
          float turn=1.-clamp(abs(dot(smoothN,V)),0.,1.);
          float rim=pow(turn,${warm ? '2.2' : '2.7'});
          // Low sun from her open hand, moonlight from the trailing side.
          float sunSide=smoothstep(.35,-.75,smoothN.x), moonSide=smoothstep(-.25,.8,smoothN.x+.35*smoothN.y);
          vec3 sunC=vec3(1.,.6,.22), moonC=vec3(.34,.56,1.);
          vec3 edge=sunC*sunSide+moonC*moonSide;
          outgoingLight+=edge*rim*(${warm ? '.42+.3*uDusk' : hair ? '.3+.34*uDusk' : '.5+.3*uDusk'});
          // The far wall of each drop collects the light its near wall let in.
          float well=max(0.,dot(slope,normalize(vec2(.55,-.83))));
          float pin=smoothstep(.76,.97,dot(normal,normalize(vec3(-.42,.62,.66))));
          outgoingLight+=mix(sunC,moonC,${warm ? '.12' : '.5+.5*sin(vMetric.x*61.+vMetric.y*23.)'})*well*bead*${warm ? '.2' : '.34'};
          outgoingLight+=vec3(1.,.95,.86)*pin*bead*${warm ? '.46' : '.62'};
          outgoingLight+=diffuseColor.rgb*(${warm ? '.16+.5*uDusk' : '.05+.4*uDusk'});
          ${warm ? 'outgoingLight+=vec3(.5,.22,.05)*(.05+.12*uDusk);' : ''}
          float front=smoothstep(.13,0.,swell)*step(uForm,.999);
          outgoingLight+=mix(moonC,sunC,grain)*front*1.1;
          outgoingLight+=vec3(.25,1.,.7)*uMint*(rim*.5+bead*.18);
        }
        #include <opaque_fragment>`);
  };
  return m;
}

/** Everything drawn on the face is drawn in face millimetres, sharp at any distance. */
const FACE = /* glsl */ `
  {
    vec3 f=vRest; float ax=abs(f.x), front=smoothstep(28.,48.,f.z);
    vec3 skin=diffuseColor.rgb;
    float warmth=exp(-dot(vec2(ax-39.,f.y-108.)/vec2(19.,14.),vec2(ax-39.,f.y-108.)/vec2(19.,14.)));
    skin=mix(skin,skin*vec3(1.16,.8,.7),warmth*.42);
    skin*=1.-.2*exp(-pow((ax-31.)/19.,2.)-pow((f.y-139.)/9.,2.));
    // Lips: a cupid's bow over a fuller lower lip, parting on the voice.
    float line=70.+5.6*pow(ax/22.5,2.)-.7*exp(-pow(f.x/4.5,2.));
    float span=max(0.,1.-pow(ax/23.5,2.));
    float up=6.8*pow(span,.7)*(1.-.2*exp(-pow(f.x/3.6,2.))), down=8.8*pow(span,.62);
    float dy=f.y-line;
    float lip=smoothstep(-.55,.45,min(up-dy,dy+down))*step(.001,span);
    vec3 rose=vec3(.24,.028,.026);
    skin=mix(skin,mix(rose,rose*1.35,smoothstep(0.,-5.,dy)),lip*front*.92);
    float gap=uMouth*2.6*span;
    float parting=1.-smoothstep(gap+.28,gap+1.05,abs(dy+gap*.5));
    skin=mix(skin,vec3(.045,.012,.01),parting*front*step(ax,24.)*(.8+.2*span));
    skin*=1.-.45*front*exp(-pow((ax-24.6)/1.9,2.)-pow((f.y-76.6)/2.2,2.));
    // Nostrils, only from below.
    skin*=1.-.72*front*exp(-pow((ax-6.6)/2.9,2.)-pow((f.y-93.6)/1.5,2.));
    // Brows, brushed up at the inner corner and out along the arch.
    float t=(ax-13.5)/38.;
    float arch=149.+6.4*sin(clamp(t,0.,1.)*2.5)-2.4*t;
    float thick=mix(3.1,.7,smoothstep(.15,1.,t));
    float hairs=.5+.5*sin(ax*(3.1-.8*t)-(f.y-arch)*(1.7-t*2.2)+.7*sin(ax*.9));
    float brow=(1.-smoothstep(thick*.55,thick*1.12,abs(f.y-arch)+.75*hairs*.8))*smoothstep(-.03,.06,t)*smoothstep(1.02,.9,t);
    skin=mix(skin,vec3(.03,.013,.009),brow*front*.93);
    // Lash line with a small lift at the corner, then the fold above it.
    float u=(ax-31.)/15.4;
    float out1=-lid;
    float upper=step(132.6+1.9*u-1.2,f.y);
    float lash=1.-smoothstep(mix(.35,1.15+.75*smoothstep(-.6,1.,u),upper),mix(.9,1.9+.9*smoothstep(-.4,1.,u),upper),out1);
    lash*=smoothstep(1.24,1.02,abs(u));
    float wing=(1.-smoothstep(.5,1.35,abs(f.y-(134.3+(ax-45.)*.62))))*smoothstep(43.5,45.,ax)*smoothstep(51.5,47.,ax);
    skin=mix(skin,vec3(.018,.009,.008),max(lash,wing)*front*.96);
    float foldY=132.6+1.9*u+6.3*pow(max(0.,1.-u*u*.8),.72)+3.7;
    skin*=1.-.42*front*exp(-pow((f.y-foldY)/.8,2.))*smoothstep(1.12,.8,abs(u));
    diffuseColor.rgb=skin;
    bead*=1.-front*max(max(brow,lash),.75*lip);
    float quiet=1.-front*max(max(lash,brow),lip*.8);
    // Keep the drops off the eyes, so that they can be read.
    quiet*=1.-.8*front*exp(-pow((ax-31.)/17.,2.)-pow((f.y-134.)/9.,2.));
    w1*=quiet; w2*=quiet; bead=max(w1.z,w2.z);
  }`;

// ── Head ───────────────────────────────────────────────────────────────────

// Height, half width, front and back of the skull, in millimetres above the neck.
const SKULL: readonly Row[] = [
  [26, 1, 58, 40], [28, 12, 71, 38], [33, 20, 77, 24], [42, 28, 79, 2], [56, 40, 79, -38],
  [69, 49.5, 79, -60], [84, 58.5, 80, -82], [101, 66, 80, -106], [115, 69.5, 79.5, -116], [128, 70, 78, -121],
  [139, 70, 79.5, -122], [151, 70, 82, -122], [165, 70, 82, -120], [188, 69, 76, -116], [205, 64, 66, -104],
  [225, 50, 45, -84], [235, 30, 20, -58], [240, .2, -18, -19],
];
const EYE = { x: 31, y: 132.8, z: 55.5, r: 12.6 };

function skull(a: number, y: number, out: Vector3, relief = true) {
  const w = table(SKULL, y, 1), front = table(SKULL, y, 2), back = table(SKULL, y, 3);
  const x = w * sin(a), c = cos(a), q = abs(x);
  const cap = limit((67 - y) / 39) + limit((y - 189) / 44);
  const side = -11 + cap * ((front + back) * .5 + 11) + 13 * bell((y - 55) / 28);
  let z: number;
  if (c < 0) z = side + (side - back) * c;
  else {
    let r = 17 * (1 - c * c) * bell((y - 122) / 82);
    if (relief) {
      const mouth = 70 + 5.6 * (q / 22.5) ** 2;
      // Orbit, brow, high smiling cheek, then a small straight nose with a rounded tip.
      r += -6.4 * bell((q - 30) / 16) * bell((y - 134) / 12) + 2.2 * bell((q - 27) / 21) * bell((y - 151) / 7);
      r += 6 * bell((q - 39) / 17) * bell((y - 109) / 14) - 1.5 * bell((q - 50) / 14) * bell((y - 84) / 15);
      r += 18.5 * bell(q / (7.4 + .05 * (142 - y))) * (.52 * bell((y - 121) / 22) + .69 * bell((y - 102) / 10) + .12 * bell((y - 143) / 15));
      r += 4.6 * bell((q - 9.4) / 4.4) * bell((y - 99) / 5.2) - 2.2 * bell((q - 7) / 3.4) * bell((y - 93.5) / 2.4);
      r += 5.6 * bell(q / 19) * (bell((y - mouth - 3.2) / 3) + 1.18 * bell((y - mouth + 4) / 3.7))
        - 2 * bell(q / 21) * bell((y - mouth) / 1.3) - 1.9 * bell((q - 24.5) / 4) * bell((y - 75) / 4.4);
      r -= 1.35 * bell((q - 21 - (92 - y) * .34) / 3.2) * bell((y - 86) / 11);
      r += 2.2 * bell(q / 17) * bell((y - 43) / 8) - 2 * bell(q / 15) * bell((y - 57.5) / 4);
      r += 1.5 * bell(q / 24) * bell((y - 83) / 14) - 1.1 * bell(q / 3) * bell((y - 85) / 7);
    }
    z = side + (front - side) * c + c * r;
  }
  if (relief && c > 0) {
    const d = hypot(q - EYE.x, y - EYE.y);
    // Both lids wrap the eyeball.
    if (d < EYE.r + 1.6) {
      const ball = EYE.z + sqrt(max(0, (EYE.r + 1.6) ** 2 - d * d));
      const k = 2.2, h = limit(.5 + .5 * (ball - z) / k);
      z = lerp(z, ball, h) + k * h * (1 - h) * .5;
    }
  }
  out.set(x * .001, y * .001, (z < 0 ? z * .806 : z) * .001);
}

function headGeometry() {
  const main = sheet(118, 106, (u, v, p) => {
    const y = v < .68 ? 26 + v * 198 : 160.64 + (240 - 160.64) * sin((v - .68) * pi / .64);
    const t = u * 2 - 1;
    skull(pi * (.6 * t + .4 * t ** 3), y, p);
  }, .44, .25, true);
  const parts = [main];
  for (const s of [-1, 1]) {
    // Helix, bowl and lobe in one turned shell.
    parts.push(sheet(30, 11, (u, v, p) => {
      const a = u * TAU, top = cos(a), edge = sin(a);
      const r = v;
      const y = 117 + 23.5 * r * top * (1 - .1 * edge);
      const z = -3 + 13.5 * r * edge * (1 + .24 * top) - 5.5 * r * top;
      const helix = 5.4 * bell((r - .84) / .15) - 3 * bell((r - .5) / .24) * (top > -.55 ? 1 : .2);
      p.set(s * (66.5 + helix - .22 * z + 2.4 * bell((y - 97) / 7) - 13 * limit((r - .92) / .08)), y, z).multiplyScalar(.001);
    }, .05, .02, true));
  }
  return merge(parts);
}

function merge(parts: BufferGeometry[]) {
  const out = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return out;
}

const BUN = v3(.004, .226, -.044), BUN_R = v3(.082, .057, .079);

/** Pinned curls: a combed cap, a high mass of loops, and loose strands at the temples.
 * Returns the seats of the beads as well, in the space of the head. */
function curls() {
  const parts: BufferGeometry[] = [], seats: number[] = [];
  const p = v3(), n = v3(), q = v3();
  const hairline = (a: number) => {
    const c = cos(a), b = abs(a);
    return 84 + 112 * limit((c + .3) / 1.12) ** .8 + 40 * bell((b - 1.62) / .34) - 7 * bell((b - 1.2) / .16) + 2.5 * sin(a * 9);
  };
  const cap = (a: number, v: number, lift: number, out: Vector3) => {
    const h = hairline(a), y = h + (239.6 - h) * sin(v * pi / 2);
    skull(a, y, out, false);
    n.set(sin(a), .35 + v * 1.6, cos(a)).normalize();
    return out.addScaledVector(n, .001 * lift);
  };
  parts.push(sheet(80, 20, (u, v, o) => {
    const a = (u * 2 - 1) * pi;
    cap(a, v, 1 + 7.5 * (1 - (1 - v) ** 5) + 1.7 * sin(a * 17 + v * 9 + sin(v * 7)) * (1 - v), o);
  }, .45, .2, true));
  // Core of the mass. The loops cover it.
  parts.push(sheet(36, 18, (u, v, o) => {
    const a = u * TAU, t = v * pi;
    const r = .93 + .07 * sin(a * 5 + t * 4) * sin(t * 6 - a * 2);
    o.set(BUN.x + BUN_R.x * r * sin(t) * sin(a), BUN.y - BUN_R.y * r * cos(t), BUN.z + BUN_R.z * r * sin(t) * cos(a));
  }, .4, .2, true));
  const bead = (at: Vector3, size: number) => { seats.push(at.x, at.y, at.z, size); };

  for (let i = 0; i < 46; i++) {
    const a = (i / 46 * 2 - 1) * pi + .05 * sin(i * 5.3), h = hash(i + 2);
    const pts: Vector3[] = [];
    for (let j = 0; j <= 9; j++) {
      const v = j / 9;
      const wave = sin(j * 2.1 + h * 6);
      pts.push(cap(a * (1 - .1 * v) + .055 * wave + .25 * v * (h - .5), v * .82, 3.6 + 6 * v + 2.4 * cos(j * 2.1 + h * 6), v3()));
    }
    parts.push(strand(pts, t => .0044 * (.45 + .55 * sin(pi * min(1, t * 1.2 + .1))), 26, 5));
    for (let j = 1; j < 9; j++) if (hash(i * 13 + j) > .4) bead(p.copy(pts[j]).addScaledVector(n.set(pts[j].x, .03, pts[j].z + .02).normalize(), .004), .0014 + .0018 * hash(i * 7 + j * 3));
  }
  // Each loop lies on the mass, lifts off, and winds in on itself.
  const count = 176, crown = 118, side = v3(), up = v3();
  for (let i = 0; i < count; i++) {
    if (i < crown) {
      const y = 1 - 1.72 * (i + .5) / crown, r = sqrt(1 - y * y), a = i * 2.39996;
      n.set(r * sin(a), y, r * cos(a));
      p.copy(BUN).add(q.copy(n).multiply(BUN_R));
      n.divide(BUN_R).normalize();
    } else {
      // Soften the hairline all the way round with smaller escaping curls.
      const e = (i - crown) / (count - crown), a = (e * 2 - 1) * pi * .97;
      cap(a, .07 + .42 * hash(i + 401), 9, p);
      n.set(sin(a), .45, cos(a)).normalize();
    }
    side.set(hash(i) - .5, hash(i + 90) - .5, hash(i + 180) - .5).cross(n).normalize();
    up.crossVectors(n, side);
    // An open corkscrew: it leaves the scalp, leans over and tightens to its tip.
    const free = i < crown ? 1 : .72, size = (.0062 + .0052 * hash(i + 31)) * free, turns = 1.7 + 1.3 * hash(i + 57);
    const length = (.03 + .034 * hash(i + 77)) * free, lean = .55 + .5 * hash(i + 113);
    const pts: Vector3[] = [], along = v3().copy(n).multiplyScalar(.62).addScaledVector(side, lean);
    along.y -= .12; along.z -= .22;
    along.normalize();
    side.crossVectors(along, n).normalize();
    up.crossVectors(along, side);
    for (let j = 0; j <= 12; j++) {
      const t = j / 12, b = t * turns * TAU, k = size * (.55 + 1.1 * t - .95 * t * t);
      pts.push(v3().copy(p).addScaledVector(along, length * t - .004).addScaledVector(side, k * cos(b)).addScaledVector(up, k * sin(b))
        .addScaledVector(n, -.014 * t * t));
    }
    parts.push(strand(pts, t => .0046 * sqrt(1.02 - t), 27, 5));
    for (let j = 1; j <= 12; j++) if (hash(i * 17 + j) > .36) bead(q.copy(pts[j]).addScaledVector(n, .0042), .0013 + .0023 * hash(i * 5 + j * 11) ** 2);
  }
  // Loose strands in front of the ears and at the nape.
  for (const [x, y, z, drop, s] of [
    [-59, 178, 42, 74, -1], [-66, 164, 22, 66, -1], [57, 180, 44, 66, 1], [67, 160, 20, 78, 1],
    [-34, 204, 62, 38, -1], [30, 205, 63, 34, 1], [44, 84, -72, 46, 1], [-44, 84, -72, 44, -1], [8, 78, -88, 42, 1],
  ]) {
    const pts: Vector3[] = [];
    for (let j = 0; j <= 14; j++) {
      const t = j / 14, b = t * 15 + x;
      pts.push(v3(x + s * (12 * sin(t * 2.2) + 5.4 * t * sin(b)), y - drop * t, z + 6 * sin(t * 2.6) + 5 * t * cos(b)).multiplyScalar(.001));
    }
    parts.push(strand(pts, t => .0021 * (1 - .55 * t), 42, 5));
    for (let j = 1; j <= 14; j++) bead(q.copy(pts[j]).setZ(pts[j].z + .002), .0013 + .0017 * hash(j * 3 + x));
  }
  return { geometry: merge(parts), seats: new Float32Array(seats) };
}

function eyeMaterial(uniforms: Shared) {
  return new ShaderMaterial({
    uniforms,
    vertexShader: `varying vec3 q,n,e; void main(){ q=position; n=normalMatrix*normal; vec4 p=modelViewMatrix*vec4(position,1.); e=-p.xyz; gl_Position=projectionMatrix*p; }`,
    fragmentShader: `varying vec3 q,n,e; uniform float uDusk,uForm;
      void main(){
        if(uForm<.6) discard;
        vec3 N=normalize(n);
        float d=length(q.xy)*12.6, a=atan(q.y,q.x);
        float aa=fwidth(d);
        vec3 white=vec3(.56,.46,.38)*(.62+.38*smoothstep(-.5,.9,N.z));
        float ray=.5+.5*sin(a*31.+3.*sin(a*7.));
        vec3 iris=mix(vec3(.12,.042,.013),vec3(.42,.17,.04),smoothstep(-2.,-6.,q.y*12.6+d*.2)*.8+.24*ray*smoothstep(6.,3.,d));
        iris*=1.-.8*smoothstep(5.8,7.3,d);
        iris=mix(vec3(.008,.005,.006),iris,smoothstep(2.6-aa*.5,3.1+aa*.5,d));
        vec3 c=mix(iris,white,smoothstep(7.1-aa*.5,7.7+aa*.5,d));
        // The upper lid throws a soft shadow.
        c*=1.-.6*smoothstep(1.2,6.2,q.y*12.6);
        vec3 V=normalize(e);
        vec3 h=N-normalize(vec3(-.3,.36,.88));
        c+=vec3(1.,.93,.8)*smoothstep(.17,.1,length(h));
        vec3 g=N-normalize(vec3(.32,-.18,.93));
        c+=vec3(.3,.5,1.)*.4*smoothstep(.2,.06,length(g));
        c+=vec3(.5,.66,1.)*.12*pow(1.-max(0.,dot(N,V)),3.);
        gl_FragColor=vec4(c*(1.-.22*uDusk),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// ── Coat ───────────────────────────────────────────────────────────────────

const WAIST = 1.05;
const TRUNK: readonly Row[] = [
  [1.02, .127, .103, -.002], [1.055, .119, .096, 0], [1.1, .119, .097, .002], [1.17, .127, .102, .006],
  [1.235, .136, .109, .012], [1.29, .143, .108, .01], [1.335, .149, .095, .001], [1.368, .149, .081, -.009],
  [1.396, .131, .07, -.014], [1.417, .098, .063, -.016], [1.434, .072, .058, -.015], [1.45, .06, .055, -.014],
];
/** The wrap runs from the throat to a gather above one hip. */
const KNOT = { a: .72, y: 1.083 };
const wrapLine = (y: number) => lerp(KNOT.a, -.3, smoothstep(y, 1.07, 1.43));

function trunk(a: number, y: number, out: Vector3, lift = 0) {
  const dx = (a - KNOT.a) * .125, dy = y - KNOT.y, d = hypot(dx, dy);
  const ray = Math.atan2(dy, dx);
  // Folds pull into the gather and fade across the ribs.
  const pull = .0052 * sin(ray * 11 + d * 14) * smoothstep(d, .012, .05) * (1 - smoothstep(d, .1, .24)) + .012 * bell(d / .022);
  const drape = .0022 * sin(y * 74 + a * 5) * bell((abs(a) - 1.6) / .5) * bell((y - 1.2) / .1);
  const wrap = .0055 * smoothstep(wrapLine(y) - a, -.045, .03) * smoothstep(a, -2.4, -1.2);
  const r = pull + drape + wrap + lift;
  const bust = .011 * bell((abs(a) - .5) / .36) * bell((y - 1.262) / .044);
  out.set(sin(a) * (table(TRUNK, y, 1) + r), y, table(TRUNK, y, 3) + cos(a) * (table(TRUNK, y, 2) + r) + bust);
}

function bodice() {
  const parts = [sheet(92, 48, (u, v, p) => trunk((u * 2 - 1) * pi, 1.02 + v * .43, p), .84, .43, true)];
  // Turned front edge, corded from the throat down to the gather.
  const seam = Array.from({ length: 15 }, (_, i) => { const p = v3(); const y = 1.43 - i / 14 * .345; trunk(wrapLine(y) + .01, y, p, .0065); return p; });
  parts.push(strand(seam, () => .0026, 44, 6));
  // High storm collar. It spirals, so one front wing stands proud of the other.
  const edge: Vector3[] = [];
  const stand = (u: number, v: number, p: Vector3) => {
    const a = lerp(-.4, TAU + .2, u);
    const c = cos(a), front = max(0, c) ** 2;
    const wing = bell((u - 1) / .13) + .75 * bell(u / .12);
    const base = 1.407 - .024 * front, top = 1.503 + .012 * (1 - front) - .028 * front + .02 * wing;
    const flare = .064 + .008 * u + v * .013 + v * v * (.017 + .017 * wing);
    p.set(sin(a) * flare * 1.03, lerp(base, top, v), -.012 + c * (flare * 1.02 + .01 * front * (1 - v)));
    p.y -= .006 * v * v * v;
  };
  parts.push(sheet(76, 12, stand, .5, .1));
  for (let i = 0; i <= 38; i++) { const p = v3(); stand(i / 38, 1, p); edge.push(p); }
  for (const side of [0, 1]) for (let i = 1; i <= 6; i++) {
    const p = v3(); stand(side, 1 - i / 6, p);
    if (side) edge.push(p); else edge.unshift(p);
  }
  parts.push(strand(edge, () => .0021, 130, 6));
  return { geometry: merge(parts), stand };
}

/** A sleeve or trouser leg. One cloth surface bends through three joints. */
function limb(parent: Group, material: MeshStandardMaterial, rows: readonly Row[], split: number, cols: number, steps: number, girth: number, folds: number) {
  const g = sheet(cols, steps, () => undefined, girth, .52);
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const position = g.getAttribute('position') as BufferAttribute;
  position.setUsage(DynamicDrawUsage);
  const array = position.array;
  const rx = new Float32Array(steps + 1), rz = new Float32Array(steps + 1);
  for (let j = 0; j <= steps; j++) { rx[j] = table(rows, j / steps, 1); rz[j] = table(rows, j / steps, 2); }
  const c = v3(), c2 = v3(), t1 = v3(), t2 = v3(), t = v3(), s = v3(), f = v3();
  return (a: Vector3, k: Vector3, b: Vector3, ref: Vector3) => {
    t1.subVectors(k, a); t2.subVectors(b, k);
    for (let j = 0, i = 0; j <= steps; j++) {
      const v = j / steps, w = smoothstep(v, split - .13, split + .13);
      c.copy(a).addScaledVector(t1, v / split);
      c2.copy(k).addScaledVector(t2, (v - split) / (1 - split));
      c.lerp(c2, w);
      t.copy(t1).normalize().lerp(f.copy(t2).normalize(), w).normalize();
      f.copy(ref).addScaledVector(t, -ref.dot(t)).normalize();
      s.crossVectors(t, f);
      const crush = folds * bell((v - split) / .16), ripple = folds * .45 * bell((v - .93) / .09);
      for (let h = 0; h <= cols; h++, i += 3) {
        const q = h / cols * TAU, sq = sin(q), cq = cos(q);
        const r = 1 + crush * sin(v * 88 + 2 * sq) + ripple * sin(v * 105 + q);
        const x = sq * rx[j] * r, z = cq * rz[j] * r;
        array[i] = c.x + s.x * x + f.x * z;
        array[i + 1] = c.y + s.y * x + f.y * z;
        array[i + 2] = c.z + s.z * x + f.z * z;
      }
    }
    position.needsUpdate = true;
    g.computeVertexNormals();
    weld(g, cols);
  };
}

/** Middle joint of a two-bone chain, bent towards the pole. */
const reach = v3(), bend = v3();
function joint(a: Vector3, b: Vector3, upper: number, lower: number, pole: Vector3, out: Vector3) {
  reach.subVectors(b, a);
  let d = reach.length();
  const most = (upper + lower) * .997;
  if (d > most) { b.copy(a).addScaledVector(reach, most / d); reach.multiplyScalar(most / d); d = most; }
  reach.divideScalar(d);
  const x = (upper * upper - lower * lower + d * d) / (2 * d);
  bend.copy(pole).addScaledVector(reach, -pole.dot(reach)).normalize();
  return out.copy(a).addScaledVector(reach, x).addScaledVector(bend, sqrt(max(0, upper * upper - x * x)));
}

/** Fingers along +Y, palm towards +Z. `side` 1 puts the thumb at +X. */
function hand(side: number, curl: number) {
  const parts = [sheet(20, 12, (u, v, p) => {
    const a = (u * 2 - 1) * pi, end = sqrt(max(0, 1 - max(0, (v - .86) / .14) ** 2));
    const w = lerp(.0195, .0345, smoothstep(v, .1, .62)) * end, d = lerp(.0165, .0115, v) * end;
    p.set(side * -sin(a) * w, -.022 + v * .108, cos(a) * d * (cos(a) > 0 ? .82 + .3 * bell((abs(sin(a)) - .6) / .3) : 1));
  }, .12, .1, true)];
  const finger = (base: Vector3, dir: Vector3, inward: Vector3, length: number, width: number, bendBy: number) => {
    const pts = [base.clone().addScaledVector(dir, -.014), base.clone()];
    let angle = .12 * bendBy;
    const at = base.clone();
    for (const part of [.44, .31, .25]) {
      angle += bendBy;
      at.addScaledVector(dir, cos(angle) * length * part).addScaledVector(inward, sin(angle) * length * part);
      pts.push(at.clone());
    }
    parts.push(strand(pts, t => width * (1 - .3 * t + .06 * bell((t - .55) / .07)) * sqrt(max(0, 1 - max(0, (t - .86) / .14) ** 2)), 18, 9));
  };
  const inward = v3(0, 0, 1);
  for (let i = 0; i < 4; i++) {
    const x = side * (1.5 - i) * .0163;
    finger(v3(x, .078 - .0042 * abs(i - 1.2), .001), v3(x * 3.1 * (1.15 - curl), 1, -.02).normalize(), inward,
      [.069, .077, .072, .057][i], [.0082, .0084, .0079, .007][i], curl * (.75 + .16 * i));
  }
  finger(v3(side * .024, .02, .006), v3(side * .72, .72, .22).normalize(), v3(-side * .3, .4, .8).normalize(), .068, .0098, .2 + curl * .3);
  return merge(parts);
}

function boot() {
  // The foot is lofted along its length, then its underside is trodden flat.
  const outline: readonly Row[] = [
    [-.062, .004, .004, .04], [-.054, .026, .03, .043], [-.03, .033, .043, .045], [.004, .034, .049, .049], [.04, .035, .041, .041],
    [.08, .04, .03, .03], [.115, .041, .023, .023], [.143, .033, .019, .019], [.16, .018, .013, .014], [.166, .001, .002, .012],
  ];
  const foot = sheet(28, 34, (u, v, p) => {
    const z = -.062 + .228 * v, a = u * TAU;
    p.set(sin(a) * table(outline, z, 1), max(.013, table(outline, z, 3) + cos(a) * table(outline, z, 2)), z);
  }, .16, .22, true);
  const sole = sheet(28, 5, (u, v, p) => {
    const a = u * TAU, r = v < .15 ? .01 : v > .85 ? .01 : 1;
    const zz = .052 + .112 * cos(a);
    p.set(sin(a) * (.035 + .009 * smoothstep(zz, .02, .1)) * r, v < .5 ? .004 : .015, .052 + (zz - .052) * r);
    if (p.z > .03) p.y += .004 * smoothstep(p.z, .1, .16);
  }, .2, .05, true);
  const heel = sheet(20, 5, (u, v, p) => {
    const a = u * TAU, r = v < .15 || v > .85 ? .01 : 1, y = v < .5 ? 0 : .024;
    p.set(sin(a) * .031 * r, y, -.03 + cos(a) * .03 * r);
  }, .16, .03, true);
  const shaft = loft([
    [.045, .034, .046, -.003], [.08, .036, .046, -.007], [.12, .039, .046, -.01], [.18, .047, .053, -.013], [.235, .053, .058, -.016], [.245, .052, .057, -.016],
  ], 26, 20, .3, (p, a) => { p.z += .0028 * sin(p.y * 180 + a * 2) * bell((p.y - .095) / .028); });
  const g = merge([foot, sole, heel, shaft]);
  g.translate(0, -.085, 0);
  return g;
}

// ── Water ──────────────────────────────────────────────────────────────────

const SUN = [1, .67, .3], MOON = [.42, .66, 1], CLEAR = [.86, .9, .96];
const CAPACITY = 5600;

/** Round or drawn-out drops. Each is a lens: it turns the sun and the moon upside down. */
function water(root: Group) {
  const g = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(2, 2);
  g.setAttribute('position', plane.getAttribute('position'));
  g.setIndex(plane.getIndex());
  const make = () => {
    const a = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    a.setUsage(DynamicDrawUsage);
    return a;
  };
  const place = make(), axis = make(), tint = make();
  g.setAttribute('place', place);
  g.setAttribute('axis', axis);
  g.setAttribute('tint', tint);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    uniforms: { dusk: { value: 0 } },
    vertexShader: `
      attribute vec4 place, axis, tint;
      varying vec2 at, lens; varying vec4 hue; varying float slender;
      void main(){
        vec4 c=modelViewMatrix*vec4(place.xyz,1.);
        vec2 d=(modelViewMatrix*vec4(axis.xyz,0.)).xy;
        float l=length(d);
        d=l>1e-5?d/l:vec2(0.,1.);
        vec2 across=vec2(d.y,-d.x);
        float r=place.w;
        at=position.xy;
        lens=d*at.y+across*at.x;
        c.xy+=d*at.y*(r+l)+across*at.x*r;
        c.z+=r*.7;
        hue=tint; slender=clamp(l/r*.12,0.,1.);
        gl_Position=projectionMatrix*c;
      }`,
    fragmentShader: `
      varying vec2 at, lens; varying vec4 hue; varying float slender;
      uniform float dusk;
      void main(){
        float d=length(at);
        if(d>1.) discard;
        float w=fwidth(d);
        float cover=1.-smoothstep(1.-min(.8,w*1.4),1.,d);
        vec3 sun=vec3(1.,.63,.25), moon=vec3(.36,.6,1.);
        // Refraction flips the scene: gold gathers on the right wall, blue on the left.
        float flip=smoothstep(-.65,.65,lens.x-.35*lens.y);
        vec3 image=mix(moon,sun,flip);
        float wall=smoothstep(.35,.88,d)*smoothstep(-.5,.75,dot(lens,vec2(.55,-.83)));
        float edge=smoothstep(.6,.95,d);
        float pin=exp(-dot(at-vec2(-.33,.38),at-vec2(-.33,.38))*16.);
        vec3 bead=image*(.17+1.1*wall)+vec3(1.,.97,.9)*pin*1.15+hue.rgb*(.13+.34*edge);
        // A falling streak is a bright thread with a colder tail.
        float core=pow(1.-abs(at.x),1.6)*pow(max(0.,1.-abs(at.y)),.55);
        vec3 streak=(hue.rgb*.72+image*.3)*core*1.25;
        vec3 c=mix(bead*(.55+.6*hue.rgb),streak,slender);
        float a=mix(.2+.5*edge,core*.34,slender);
        c*=1.+.12*dusk;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*cover*hue.a,a*cover*hue.a);
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  root.add(mesh);
  let n = 0;
  const p = place.array, x = axis.array, c = tint.array;
  return {
    material,
    begin() { n = 0; },
    put(px: number, py: number, pz: number, r: number, ax: number, ay: number, az: number, color: readonly number[], alpha: number, wave = 0) {
      if (n >= CAPACITY || alpha < .015 || r < 1e-4) return;
      // Nothing leaves her cylinder.
      const far = hypot(px, pz), k = far > .585 ? .585 / far : 1;
      const i = n++ * 4;
      p[i] = px * k; p[i + 1] = min(1.836, max(.006, py)); p[i + 2] = pz * k; p[i + 3] = r * (1 + wave * .7);
      x[i] = ax; x[i + 1] = ay; x[i + 2] = az;
      c[i] = lerp(color[0], .2, wave); c[i + 1] = lerp(color[1], 1.15, wave); c[i + 2] = lerp(color[2], .72, wave);
      c[i + 3] = alpha;
    },
    end() {
      g.instanceCount = n;
      for (const a of [place, axis, tint]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    },
  };
}

function pool(root: Group) {
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    uniforms: { clock: { value: 0 }, level: { value: 1 }, mint: { value: 0 }, ring: { value: 0 }, amber: { value: 0 } },
    vertexShader: 'varying vec2 q; void main(){ q=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 q; uniform float clock,level,mint,ring,amber;
      float h(float n){ return fract(sin(n*91.7)*4375.5); }
      void main(){
        float r=length(q); if(r>.58) discard;
        float s=0.;
        for(int i=0;i<9;i++){
          float k=float(i), t=clock*.62+h(k+3.)*7., n=floor(t), f=fract(t);
          vec2 c=vec2(h(k+n*3.1),h(k*2.3+n*1.7))*.84-.42;
          float d=length(q-c), w=max(.0035,fwidth(d)*.8);
          float x=(d-f*.17)/w, y=(d-f*.17+.025)/w;
          s+=(exp(-x*x)+.45*exp(-y*y))*(1.-f)*(1.-f);
        }
        float fade=1.-smoothstep(.42,.58,r);
        vec3 light=mix(vec3(.3,.5,.95),vec3(1.,.62,.25),smoothstep(.2,-.35,q.x));
        light=mix(light,vec3(1.,.66,.2),amber*.7);
        vec3 c=light*(s*.62+.045)*fade;
        float x=(r-ring*.56)/.016;
        c+=vec3(.3,1.,.72)*mint*(exp(-x*x)*.9+.035)*(1.-smoothstep(.54,.58,r));
        gl_FragColor=vec4(c*level,.24*fade*level);
        #include <colorspace_fragment>
      }`,
  });
  const disc = new Mesh(new PlaneGeometry(1.17, 1.17), material);
  disc.rotation.x = -pi / 2;
  disc.position.y = .005;
  disc.renderOrder = 2;
  root.add(disc);
  return material.uniforms;
}

/** The sheet of falling water between the strands of the curtain. */
function veil(root: Group) {
  const COLS = 10, ROWS = 46;
  const g = sheet(COLS, ROWS, () => undefined, 1, 1);
  const position = g.getAttribute('position') as BufferAttribute;
  position.setUsage(DynamicDrawUsage);
  const material = new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true,
    uniforms: { clock: { value: 0 }, level: { value: 0 }, voice: { value: 0 }, tone: { value: new Color(1, 1, 1) } },
    vertexShader: `attribute vec2 metric; varying vec2 m; varying vec3 e; void main(){ m=metric; vec4 p=modelViewMatrix*vec4(position,1.); e=p.xyz; gl_Position=projectionMatrix*p; }`,
    fragmentShader: `varying vec2 m; varying vec3 e; uniform float clock,level,voice; uniform vec3 tone;
      void main(){
        vec3 n=normalize(cross(dFdx(e),dFdy(e)));
        float rim=pow(1.-abs(dot(n,normalize(e))),1.6);
        float x=m.x+.03*sin(m.y*13.-clock*2.2);
        float a=.5+.5*sin(x*61.+2.*sin(m.y*5.-clock*3.)), b=.5+.5*sin(x*137.+m.y*7.-clock*5.);
        float thread=pow(a,7.)*.8+pow(b,12.)*.7;
        float run=.45+.55*pow(.5+.5*sin(m.y*29.+x*23.-clock*8.5),3.);
        float ends=smoothstep(0.,.1,m.y)*smoothstep(1.,.8,m.y)*smoothstep(0.,.14,m.x)*smoothstep(1.,.86,m.x);
        vec3 light=mix(vec3(1.,.67,.32),vec3(.42,.65,1.),smoothstep(.15,.85,m.x+.25*sin(m.y*6.)));
        vec3 c=light*tone*(thread*run*(.72+.7*voice)+.16*rim+.045);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*ends*level,(.05+.2*thread*run+.1*rim)*ends*level);
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  root.add(mesh);
  return { mesh, material, position, COLS, ROWS };
}

// ── Poses ──────────────────────────────────────────────────────────────────

// Wrist, finger direction and palm, in the space of the torso. Her own right hand is at -X.
type Pose = readonly [number, number, number, number, number, number, number, number, number];
const LEAD: Record<Mood, Pose> = {
  idle: [-.395, 1.185, .13, -.95, .13, .22, .05, .62, .78],
  listening: [-.335, 1.07, .19, -.85, -.02, .5, .1, .85, .5],
  thinking: [-.3, 1.2, .23, -.62, .5, .55, .2, .72, .62],
  speaking: [-.375, 1.2, .17, -.86, .32, .36, .12, .62, .76],
  'needs-you': [-.28, 1.0, .18, -.7, -.3, .6, .1, .85, .4],
  approved: [-.31, 1.285, .21, -.42, .87, .22, .05, -.12, .98],
  unbound: [-.29, .93, .07, -.4, -.9, .1, .8, 0, .5],
};
const REST: Record<Mood, Pose> = {
  idle: [.242, .868, -.005, .2, -.97, .1, -.82, -.1, .5],
  listening: [.205, 1.4, .115, -.33, .93, -.12, -.62, -.1, .78],
  thinking: [.05, 1.1, .205, -.97, .14, .02, -.05, .1, -1],
  speaking: [.3, 1.04, .17, .55, .1, .82, -.3, .9, .1],
  'needs-you': [.315, 1.315, .13, .3, .92, .22, -.25, -.1, .96],
  approved: [.24, .9, .05, .15, -.97, .15, -.85, 0, .4],
  unbound: [.25, .88, -.03, .1, -.98, 0, -.9, 0, .3],
};

// ── Actor ──────────────────────────────────────────────────────────────────

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group(), trunkSpace = new Group(), head = new Group();
  root.add(figure);
  figure.add(torso);
  torso.position.y = WAIST;
  torso.add(trunkSpace);
  trunkSpace.position.y = -WAIST;
  trunkSpace.add(head);
  head.position.set(0, 1.449, .002);
  head.scale.setScalar(1.035);

  const uniforms = shared();
  const cloth = wet('cloth', uniforms), skin = wet('skin', uniforms), leather = wet('boot', uniforms);
  const project = () => { uniforms.uToRig.value.copy(root.matrixWorld).invert(); };
  const attach = (parent: Group, geometry: BufferGeometry, material: MeshStandardMaterial | ShaderMaterial) => {
    const mesh = new Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };

  const coat = bodice();
  attach(trunkSpace, coat.geometry, cloth);
  attach(trunkSpace, loft([
    [1.39, .056, .052, -.014], [1.43, .049, .047, -.016], [1.47, .0445, .045, -.014], [1.51, .0445, .046, -.012], [1.55, .045, .046, -.012],
  ], 40, 18, .28, (p, a) => {
    const ridge = bell((abs(a) - .35 - 9 * (p.y - 1.41)) / .3);
    p.x *= 1 + .06 * ridge; p.z += .003 * ridge;
  }), skin);
  attach(head, headGeometry(), wet('face', uniforms));
  const hair = curls();
  attach(head, hair.geometry, wet('hair', uniforms));
  const eyeball = new SphereGeometry(1, 28, 20), eyeMat = eyeMaterial(uniforms);
  const eyes = [-1, 1].map(s => {
    const e = attach(head, eyeball, eyeMat);
    e.position.set(s * EYE.x, EYE.y, EYE.z).multiplyScalar(.001);
    e.scale.setScalar(EYE.r * .001);
    return e;
  });

  const SLEEVE: readonly Row[] = [
    [0, .002, .002], [.012, .02, .022], [.04, .036, .04], [.1, .045, .051], [.18, .048, .054], [.32, .045, .049], [.5, .042, .046], [.7, .04, .043], [.88, .041, .042], [.985, .042, .043], [1, .034, .035],
  ];
  const LEG: readonly Row[] = [[0, .07, .078], [.12, .077, .084], [.3, .067, .073], [.5, .053, .057], [.68, .05, .054], [.88, .045, .048], [1, .043, .046]];
  const sleeves = [limb(trunkSpace, cloth, SLEEVE, .52, 22, 34, .3, .05), limb(trunkSpace, cloth, SLEEVE, .52, 22, 34, .3, .05)];
  const hands = [attach(trunkSpace, hand(1, .17), skin), attach(trunkSpace, hand(-1, .33), skin)];
  const trousers = [limb(figure, leather, LEG, .515, 20, 30, .36, .03), limb(figure, leather, LEG, .515, 20, 30, .36, .03)];
  const shoe = boot();
  const boots = [attach(figure, shoe, leather), attach(figure, shoe, leather)];

  // Skirt of the coat, solved each frame around both legs.
  const SC = 104, SR = 26;
  const skirt = sheet(SC, SR, () => undefined, 1.5, .8);
  const skirtMesh = attach(figure, skirt, cloth);
  skirtMesh.frustumCulled = false;
  const hemline = skirt.getAttribute('position') as BufferAttribute;
  hemline.setUsage(DynamicDrawUsage);

  for (const m of [cloth, skin, leather]) m.userData.wet = true;
  figure.traverse(node => { if (node instanceof Mesh && node.material instanceof MeshStandardMaterial) node.onBeforeRender = project; });

  const drops = water(root), floorLight = pool(root), curtain = veil(root);
  const amber = glow(TONE.amber, .34, 0);
  root.add(amber);

  const hips = [v3(), v3()], knees = [v3(), v3()], ankles = [v3(), v3()], forward = v3(0, 0, 1);
  const shoulder = [v3(-.126, 1.372, -.012), v3(.126, 1.372, -.012)];
  const elbow = v3(), wrist = v3(), fingers = v3(), palm = v3(), cross = v3(), cuff = v3();
  const poles = [v3(-.45, -.9, -.45), v3(.5, -.8, -.55)];
  const basis = new Matrix4(), target = new Quaternion();
  const palmAt = v3(), otherAt = v3(), p = v3(), q = v3();
  const headToRoot = new Matrix4(), torsoToRoot = new Matrix4(), figureToRoot = new Matrix4();
  const heading = new Follow(-.86, .2), moving = new Follow(0, .16), drift = new Follow(0, .18);
  let mood: Mood = 'idle', phase = 9, gait = .3, clock = 4;

  const blend = (poses: Record<Mood, Pose>, weight: Record<Mood, number>, n: number) => {
    let s = 0;
    for (const m of MOODS) s += poses[m][n] * weight[m];
    return s;
  };

  /** A point on the curtain. s runs down the fall, k across it. */
  function fall(s: number, k: number, t: number, lift: number, open: number, out: Vector3) {
    const wave = .012 * sin(t * 2.1 - s * 9 + k * 3) + .022 * lift * sin(s * 13 - t * 6);
    // From behind her head it leans out over the palm, then drops past her boots.
    const x0 = lerp(-.33, .12, k), z0 = lerp(-.2, -.4, k), y0 = 1.83 - .1 * k * (1 - k);
    const x1 = palmAt.x - .05 + .12 * k, z1 = palmAt.z - .04 - .1 * k, y1 = palmAt.y + .06 + .11 * lift + .075 * k;
    const x2 = lerp(-.55, -.3, k), z2 = lerp(.16, -.2, k);
    // One tangent runs through the palm, so the water turns instead of folding.
    const tx = -.2 + .1 * k, ty = -.52;
    if (s < .38) {
      const u = s / .38, u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = u3 - 2 * u2 + u, c = 3 * u2 - 2 * u3, d = u3 - u2;
      out.set(a * x0 + b * -.42 + c * x1 + d * tx, a * y0 + b * -.12 + c * y1 + d * ty, a * z0 + b * .2 + c * z1 + d * .16);
    } else {
      const u = (s - .38) / .62, u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = u3 - 2 * u2 + u, c = 3 * u2 - 2 * u3, d = u3 - u2;
      out.set(a * x1 + b * tx * 1.6 + c * x2 + d * .02, a * y1 + b * ty * 1.6 + c * .01 + d * -1.5, a * z1 + b * .2 + c * z2);
    }
    out.x += wave; out.z += wave * .8;
    out.x = lerp(-.42 + .2 * k, out.x, open);
  }

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, dt = live ? f.dt : 0, t = live ? f.time : 1.3;
    const wait = w['needs-you'], yes = w.approved, hear = w.listening, think = w.thinking, say = w.speaking;
    if (mood !== f.mood) { mood = f.mood; phase = 0; }
    phase = live ? phase + f.dt : .62;
    const voice = live ? f.voice : .5 * say, beat = live ? f.beat : 0;
    const arrival = smoothstep(f.presence, 0, 1);
    const form = arrival * (1 - smoothstep(w.unbound, .08, .96));
    const breath = sin(t * 1.55);
    root.visible = f.presence > .001;

    const speed = live ? hypot(f.travel.x, f.travel.z) : 0;
    const move = moving.to(min(1, speed * 2.2), live ? f.dt : 0);
    const wish = speed > .08 ? Math.atan2(f.travel.x, max(.22, f.travel.z + .3)) : -.86;
    const yaw = heading.to(lerp(-.86, wish, min(1, speed * 3)) * (1 - .2 * hear), live ? f.dt : 0);
    const wind = drift.to(lerp(.26, -f.travel.x * .55, live ? min(1, speed * 3) : 0), live ? f.dt : 0);
    clock += dt * (1 - .8 * hear - .45 * think);

    // ── Stride. At rest she holds the landed step, heel just off the floor behind her.
    if (speed > .08) gait += dt * (2.5 + 6.2 * speed);
    else { const settle = Math.round((gait - .3) / TAU) * TAU + .3; gait += (settle - gait) * (1 - Math.exp(-dt * 7)); }
    figure.position.set(.035 + .008 * sin(t * .8) * (1 - move), 0, 0);
    figure.rotation.y = yaw;
    figure.visible = form > .02;
    const sway = .012 * sin(t * .8);
    const S = .19 - .05 * hear - .05 * yes, hipY = .897 + .004 * breath - .012 * yes * beat + .012 * hear + .01 * move * cos(gait * 2);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, ph = ((gait + (i ? pi : 0)) % TAU + TAU) % TAU;
      const air = ph > pi ? sin(ph - pi) : 0;
      const z = S * cos(ph);
      const roll = ph < pi ? .62 * smoothstep(ph, 1.7, pi) : lerp(.62, -.12, smoothstep(ph, pi + .3, TAU - .3));
      const pitch = roll > 0 ? roll : 0;
      ankles[i].set(s * .062 + sway * .2, .085 * cos(pitch) + .151 * sin(pitch) + .07 * air * move + .002, z);
      hips[i].set(s * .08 + sway, hipY, .01 + .012 * cos(ph));
      joint(hips[i], ankles[i], .425, .415, forward, knees[i]);
      boots[i].position.copy(ankles[i]);
      boots[i].rotation.set(roll, s * .13, 0, 'YXZ');
      cuff.set(0, .1, -.012).applyEuler(boots[i].rotation).add(ankles[i]);
      trousers[i](hips[i], knees[i], cuff, forward);
    }

    // ── Torso opens back towards the guest.
    const twist = -yaw * .6 + .07 * sin(t * .62) * (1 - move) + .16 * hear - .1 * wait + .1 * say * sin(t * 1.4) * (live ? 1 : 0);
    torso.rotation.set(.035 + .06 * hear + .03 * move + .1 * yes * beat - .02 * breath * .4, twist, .035 * sin(t * .8 + .5) - .03 + .07 * wait - .04 * think, 'YXZ');
    torso.position.set(sway, WAIST + .004 * breath + hipY - .897, .008);

    // ── Skirt.
    const array = hemline.array;
    const billow = .205 + .02 * move + .025 * sin(t * 1.3) - .03 * hear;
    for (let j = 0, i = 0; j <= SR; j++) {
      const v = j / SR, y0 = lerp(1.066, .235, v), flow = smoothstep(v, .12, 1);
      const rx = v < .19 ? lerp(.124, .168, sin(v / .19 * pi / 2)) : lerp(.168, .235, (v - .19) / .81);
      const rz = v < .19 ? lerp(.1, .137, sin(v / .19 * pi / 2)) : lerp(.137, .215, (v - .19) / .81);
      const gap = .02 + 1.02 * smoothstep(v, .27, 1.02) ** 1.1;
      const spin = twist * (1 - smoothstep(v, 0, .42)), cs = cos(spin), sn = sin(spin);
      for (let h = 0; h <= SC; h++, i += 3) {
        const u = h / SC;
        const a = .42 + lerp(gap - .17 * (1 - v), TAU - gap + .1 * (1 - v), u);
        const back = .5 - .5 * cos(a);
        const fold = sin(a * 9 + 2.2 * v + .8 * sin(a * 2 - t * .9)) + .4 * sin(a * 17 - v * 3);
        const ripple = sin(v * 6.5 - t * 2.6 + a * 1.5);
        // Soft gathers in from the waist, deepening to the hem.
        let r = 1 + (.018 + .085 * flow) * fold * (.35 + .65 * back) + .006 * sin(a * 23) * (1 - flow);
        const sa = sin(a), ca = cos(a);
        const free = flow * flow;
        let x = sa * rx, z = ca * rz;
        for (let l = 0; l < 2; l++) {
          // The cloth rides over the leg inside it.
          const up = y0 > knees[l].y;
          const from = up ? hips[l] : knees[l], to = up ? knees[l] : ankles[l];
          const m = limit((from.y - y0) / max(.05, from.y - to.y));
          const lx = lerp(from.x, to.x, m), lz = lerp(from.z, to.z, m);
          const need = lx * sa + lz * ca + .098, have = x * sa + z * ca;
          if (need > have) { const push = (need - have) * smoothstep(v, .08, .3); x += sa * push; z += ca * push; }
        }
        r += u < .5 ? .05 * (1 - u * 2) ** 8 * (1 - v) : 0;
        x = x * r + (sway + wind * .06 * free);
        z = z * r - billow * back * free - .03 * free + .026 * ripple * free * back;
        x += .02 * sin(v * 5 - t * 2.1 + a) * free * back;
        const y = y0 + (.018 * ripple + .075 * billow * 4 * back) * free * back + .012 * sin(a * 9 + 1) * free;
        array[i] = x * cs + z * sn; array[i + 1] = y; array[i + 2] = z * cs - x * sn;
      }
    }
    hemline.needsUpdate = true;
    skirt.computeVertexNormals();

    // ── Arms.
    for (let i = 0; i < 2; i++) {
      const poses = i ? REST : LEAD;
      wrist.set(blend(poses, w, 0), blend(poses, w, 1), blend(poses, w, 2));
      fingers.set(blend(poses, w, 3), blend(poses, w, 4), blend(poses, w, 5)).normalize();
      palm.set(blend(poses, w, 6), blend(poses, w, 7), blend(poses, w, 8));
      if (i === 0) {
        wrist.y += .012 * sin(t * 1.1) + say * (.14 * voice + .06 * beat) - .1 * move;
        wrist.x += .012 * sin(t * .8 + 1) + .05 * move;
        fingers.y += .32 * say * voice;
      } else {
        wrist.z += .1 * sin(gait) * move + .012 * sin(t * .9);
        wrist.y += say * .05 * voice + .02 * wait * sin(t * 1.4);
      }
      fingers.normalize();
      palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
      joint(shoulder[i], wrist, .275, .242, poles[i], elbow);
      sleeves[i](shoulder[i], elbow, wrist, poles[i]);
      cross.crossVectors(fingers, palm);
      hands[i].quaternion.copy(target.setFromRotationMatrix(basis.makeBasis(cross, fingers, palm)));
      hands[i].position.copy(wrist).addScaledVector(fingers, .012);
    }

    // ── Head. Attention leads, the eyes arrive first.
    const nod = yes * (live ? sin(pi * limit(phase / .9)) : .4);
    const climb = live ? fract(phase * .3) : .62;
    const facing = lerp(-.3, 0, hear + .75 * say + .5 * wait + .8 * yes) - .3 * think + .3 * wait + f.look.yaw * (.45 + .45 * hear) + .04 * sin(t * .53) * (1 - hear) + .35 * clampYaw(yaw + .86) * move;
    const net = yaw + twist;
    head.rotation.set(.02 + f.look.pitch * .6 + .2 * nod + think * lerp(.12, -.2, climb) - .05 * voice + .02 * breath * .4,
      facing - net, -.05 + .17 * hear - .05 * wait + .05 * think + .03 * say * sin(t * 2.2), 'YXZ');
    const blinkAt = fract(t / 4.3 + .4);
    uniforms.uBlink.value = live ? bell((blinkAt - .5) / .013) : 0;
    uniforms.uMouth.value = say * (.15 + .85 * voice);
    const gazeYaw = lerp(-facing * .75 + f.look.yaw * .4, -.32, think) + .2 * wait * sin(t * .7);
    const gazePitch = lerp(.02, lerp(.3, -.34, climb), think) + f.look.pitch * .25;
    for (const e of eyes) e.rotation.set(gazePitch, MathUtils.clamp(gazeYaw, -.5, .5), 0, 'YXZ');

    uniforms.uForm.value = form;
    uniforms.uDusk.value = f.night;
    uniforms.uClock.value = t;
    uniforms.uSway.value.set(.006 * sin(t * 1.7) + wind * .02, .003 * sin(t * 2.3), .005 * sin(t * 1.3));

    // ── Where everything is, for the water.
    root.updateWorldMatrix(false, false);
    figure.updateMatrix(); torso.updateMatrix(); trunkSpace.updateMatrix(); head.updateMatrix();
    figureToRoot.copy(figure.matrix);
    torsoToRoot.multiplyMatrices(figureToRoot, torso.matrix).multiply(trunkSpace.matrix);
    headToRoot.multiplyMatrices(torsoToRoot, head.matrix);
    palmAt.set(0, .07, .02).applyQuaternion(hands[0].quaternion).add(hands[0].position).applyMatrix4(torsoToRoot);
    otherAt.set(0, .2, .02).applyQuaternion(hands[1].quaternion).add(hands[1].position).applyMatrix4(torsoToRoot);

    const ring = live ? limit(phase / 1.5) : .55;
    const ripple = yes * (live ? 1 - .75 * smoothstep(phase, 1.1, 2) : 1);
    uniforms.uMint.value = yes * (.25 + .75 * sin(pi * limit(ring)));
    const mintAt = (x: number, y: number, z: number) => {
      const d = hypot(x - palmAt.x, y - palmAt.y, z - palmAt.z);
      return ripple * bell((d - ring * 1.15) / .085) + yes * .16;
    };

    drops.material.uniforms.dusk.value = f.night;
    drops.begin();

    // Rain. She keeps a dry place in it, and it closes when she goes.
    const still = hear * .9;
    for (let i = 0; i < 620; i++) {
      const h = hash(i), h2 = hash(i + 700), h3 = hash(i + 1400), deep = .7 + .6 * h3;
      const a = 1.02 + (TAU - 2.04) * h;
      const r = lerp(.57 * sqrt(h2), .4 + .175 * h2, form), aa = lerp(h * TAU, a, form);
      const y = 1.83 * (1 - fract(h3 * 7.3 + clock * .92 * deep));
      const x = sin(aa) * r + .025 * wind * (y - .9), z = cos(aa) * r;
      const len = (.03 + .026 * h2) * (1 - .82 * still);
      const top = smoothstep(1.83 - y, 0, .1);
      drops.put(x, y, z, .0014 + .0008 * h3 + .0014 * still, -.03 * wind * len, len, 0,
        h2 > .74 ? SUN : h2 > .45 ? CLEAR : MOON, (.42 + .4 * h) * top * (.35 + .65 * arrival), mintAt(x, y, z));
    }
    // Small crowns where it lands.
    for (let i = 0; i < 90; i++) {
      const g = floor(i / 6), c = clock * .85 + hash(g + 40), n = floor(c), age = fract(c);
      const a = lerp(1.1, TAU - 1.1, hash(g * 3.1 + n)), r = .3 + .22 * hash(g + n * 1.7), out = i * TAU / 6 + g;
      drops.put(sin(a) * r + sin(out) * .045 * age, .008 + .17 * age * (1 - age) * (.6 + .8 * hash(i)), cos(a) * r + cos(out) * .045 * age,
        .0021 * (1 - age * .5), 0, .004, 0, i % 3 ? MOON : SUN, .8 * (1 - age) * arrival * (1 - hear * .7));
    }

    if (form > .02) {
      // ── The curtain her palm turns.
      const lift = say * (.25 + .75 * voice) + .3 * beat * yes, open = 1;
      const strength = form * (1 - .3 * hear - .4 * wait) * (1 - .35 * move);
      const mist = curtain.position;
      for (let j = 0, k = 0; j <= curtain.ROWS; j++) for (let i = 0; i <= curtain.COLS; i++, k++) {
        fall(j / curtain.ROWS, i / curtain.COLS, t, lift, open, p);
        const far = hypot(p.x, p.z), c = far > .57 ? .57 / far : 1;
        mist.setXYZ(k, p.x * c, p.y, p.z * c);
      }
      mist.needsUpdate = true;
      curtain.mesh.visible = true;
      curtain.material.uniforms.clock.value = clock * 1.1;
      curtain.material.uniforms.level.value = strength * .6;
      curtain.material.uniforms.voice.value = lift;
      curtain.material.uniforms.tone.value.setRGB(1 - .55 * yes * ripple, 1 + .25 * yes * ripple, 1);
      for (let i = 0; i < 760; i++) {
        const lane = floor(hash(i + 60) * 17) / 16, jit = hash(i + 300) - .5;
        const s = fract(hash(i + 900) + clock * (.24 + .05 * hash(lane * 40)));
        const k = limit(lane + jit * .05);
        fall(s, k, t, lift, open, p);
        fall(min(1, s + .012), k, t, lift, open, q);
        q.sub(p);
        const large = hash(i + 77) ** 5;
        const stretch = lerp(1.15, .12, min(1, large * 3 + still));
        drops.put(p.x + jit * .012, p.y, p.z + jit * .02, .0014 + .0036 * large + .0008 * lift, q.x * stretch, q.y * stretch, q.z * stretch,
          k < .5 ? SUN : i % 3 ? MOON : CLEAR, .86 * strength * sin(pi * min(1, s * 1.02)) ** .4, mintAt(p.x, p.y, p.z));
      }

      // ── The hem lets go of its cloth.
      for (let i = 0; i < 560; i++) {
        const u = .16 + .74 * hash(i + 5), h = floor(u * SC), row = SR - floor(hash(i + 21) ** 2 * 4);
        const k = (row * (SC + 1) + h) * 3;
        p.set(array[k], array[k + 1], array[k + 2]);
        const age = fract(hash(i + 41) + clock * .34), back = bell((u - .52) / .3);
        const n = hypot(p.x, p.z) || 1;
        const go = age * (.045 + .15 * back * hash(i + 8));
        p.x += p.x / n * go; p.z += p.z / n * go - .05 * age * back;
        p.y += .11 * back * age * sin(1 + age * 3.4 + u * 9) - .07 * age * age + .012 * sin(u * 40 + t * 2);
        p.applyMatrix4(figureToRoot);
        const big = hash(i + 61) ** 4;
        drops.put(p.x, p.y, p.z, (.002 + .0052 * big) * (1 - .4 * age), 0, .003 * age, 0, i % 5 < 2 ? SUN : i % 5 === 2 ? CLEAR : MOON,
          .95 * form * smoothstep(age, 0, .06) * (1 - age ** 3), mintAt(p.x, p.y, p.z));
      }

      // ── Spray winds up from the hem, turns behind her back and dances into her hair.
      q.copy(BUN).applyMatrix4(headToRoot);
      // It swings across, never jumps, when she changes direction.
      const side = MathUtils.clamp(wind * 6, -1, 1);
      for (let i = 0; i < 780; i++) {
        const s = fract(i / 780 + clock * .055), lane = i % 3;
        const a = side * (1.0 + 2.25 * s ** .9), bulge = sin(pi * s);
        const r = lerp(.44, .1, s ** 1.6) + .07 * bulge;
        const turn = s * 11.5 + lane * TAU / 3 - t * .8;
        // Each ribbon is a loose skein: a dense line of drops with a mist thrown off it.
        const stray = (hash(i + 311) - .5) * (i % 4 === 0 ? 2.6 : .5);
        const coil = (.012 + (.034 + .012 * lane) * bulge) * (1 + .5 * voice) * (1 + .5 * stray);
        const e = s ** 3;
        const x = lerp(sin(a) * (r + coil * cos(turn)), q.x + sin(a) * (.07 + coil), e);
        const z = lerp(cos(a) * (r + coil * cos(turn)), q.z + cos(a) * (.07 + coil), e);
        const y = lerp(.3, q.y + .02, s ** .92) + coil * sin(turn) + .014 * stray * bulge;
        const big = hash(i + 11) ** 4;
        drops.put(x, y, z, .0026 + .006 * big, 0, 0, 0, lane === 0 ? SUN : lane === 1 ? MOON : CLEAR,
          .9 * form * smoothstep(s, 0, .08) * (1 - .3 * hear), mintAt(x, y, z));
      }

      // ── Beads seated in the curls.
      const seats = hair.seats, sv = uniforms.uSway.value;
      for (let i = 0; i < seats.length; i += 4) {
        const k = limit((seats[i + 1] - .2) * 9) + limit((-seats[i + 2] - .08) * 9);
        p.set(seats[i] + sv.x * k, seats[i + 1] + sv.y * k, seats[i + 2] + sv.z * k).applyMatrix4(headToRoot);
        const flash = .62 + .38 * sin(t * 1.4 + i);
        drops.put(p.x, p.y, p.z, seats[i + 3], 0, 0, 0, i % 20 === 0 ? MOON : SUN, form * flash, mintAt(p.x, p.y, p.z));
      }
      // ── Loose curls let go into the air behind her.
      for (let c = 0; c < 11; c++) {
        const h = hash(c + 3), h2 = hash(c + 23), length = (.17 + .17 * h) * (1 - .25 * think);
        const n = 38;
        p.set(BUN.x + side * BUN_R.x * (.3 + .6 * h2), BUN.y + BUN_R.y * (.95 - 1.5 * c / 11), BUN.z - BUN_R.z * (.1 + .7 * h)).applyMatrix4(headToRoot);
        for (let j = 0; j < n; j++) {
          const s = j / (n - 1), b = s * (7.5 + 3 * h2) + c * 1.9 - t * .55, k = .058 * s ** 1.3 * (1.1 - .45 * s);
          const x = p.x + side * length * s * (.88 + .12 * cos(b)) + k * cos(b);
          const y = p.y + (.26 * (h - .55)) * s * (1.2 - s * .5) + .03 * sin(t * .9 + c + s * 3) * s + k * sin(b);
          const z = p.z - .1 * s * h + k * .6 * sin(b * .7);
          drops.put(x, y, z, (.0052 - .0024 * s) * (.5 + .9 * hash(c * 31 + j)), 0, 0, 0, c % 4 === 3 ? MOON : SUN, form * (1 - .45 * s), mintAt(x, y, z));
        }
      }
      // ── Beads roll along the rim of the collar and drop from its point.
      for (let i = 0; i < 34; i++) {
        const s = fract(i / 34 + clock * .016 * (i % 2 ? 1 : .6));
        coat.stand(s, 1, p);
        p.y += .0035;
        p.applyMatrix4(torsoToRoot);
        const r = .0026 + .0026 * hash(i + 9);
        drops.put(p.x, p.y, p.z, r, 0, 0, 0, i % 3 ? SUN : MOON, form * sin(pi * s) ** .3, mintAt(p.x, p.y, p.z));
      }

      // ── Listening: the drops beside her ear stop, in two waiting arcs.
      if (hear > .02) for (let i = 0; i < 64; i++) {
        const lane = i % 3, a = lerp(-1.15, 1.15, floor(i / 3) / 21), r = .05 + lane * .024;
        p.set(.058 + r * cos(a) * .8, .118 + r * sin(a) * 1.15, .02 + .02 * lane).applyMatrix4(headToRoot);
        drops.put(p.x, p.y, p.z, (.0032 + .0024 * hash(i + 4)) * cos(a * .9), 0, 0, 0, lane === 1 ? SUN : MOON, hear * form);
      }
      // ── Thinking: one drop climbs against the rain, trailing its own thread.
      if (think > .02) for (let i = 0; i < 20; i++) {
        const s = max(0, climb - i * .012);
        const y = lerp(palmAt.y + .03, 1.78, s), x = palmAt.x + .035 * sin(s * 7) + .03 * s, z = palmAt.z + .03 * cos(s * 7);
        const fade = smoothstep(climb, 0, .08) * (1 - smoothstep(climb, .9, 1));
        drops.put(x, y, z, i ? .0044 * (1 - i / 21) : .0145, 0, i ? .004 : .004, 0, i ? SUN : CLEAR, think * form * fade * (i ? .8 : 1));
      }
      // ── Needs you: a single amber drop, held beyond her shoulder.
      amber.position.copy(otherAt);
      amber.position.y = min(1.76, otherAt.y + .035 + .008 * sin(t * 1.6));
      amber.material.opacity = wait * form * (.62 + .2 * sin(t * 2.2));
      if (wait > .02) {
        drops.put(amber.position.x, amber.position.y, amber.position.z, .029 * wait, 0, .007, 0, [1.5, .74, .12], wait * form);
        for (let i = 0; i < 40; i++) {
          const a = i / 40 * TAU + t * .22;
          drops.put(amber.position.x + .062 * cos(a), amber.position.y + .062 * sin(a), amber.position.z + .012 * sin(a * 2), .0017 + .0013 * (i % 4 === 0 ? 1 : 0), 0, 0, 0, [1.25, .68, .16], .8 * wait * form);
        }
      }

      // ── Arriving and leaving, the drops that make her are in the air.
      const loose = 4 * form * (1 - form);
      if (loose > .03) for (let i = 0; i < 1100; i++) {
        const h = hash(i + 7), h2 = hash(i + 507), a = h2 * TAU;
        const y = i % 5 < 2 ? 1.48 + .29 * h : .1 + 1.36 * h;
        const r = y > 1.47 ? .085 * sqrt(max(.05, 1 - ((y - 1.61) / .17) ** 2)) : y > 1.05 ? .13 + .05 * bell((y - 1.33) / .1) : lerp(.14, .3, (1.05 - y) / .95);
        const seat = .3 * hash(i + 97) + .55 * abs(y - 1.55) / 1.55, away = limit((seat - form) * 1.7 + .1);
        const out = r + away * (.3 + .2 * h), yy = y + away * (w.unbound > .05 ? -1.1 * away : .5) + .02 * sin(a * 3 + t * 3) * away;
        drops.put(sin(a + away) * out + .02, yy, cos(a + away) * out, .0018 + .0018 * hash(i + 3), 0, .024 * away, 0, i % 3 ? SUN : MOON, loose * (away > 0 ? 1 : .15));
      }
    } else {
      curtain.mesh.visible = false;
      amber.material.opacity = 0;
    }
    drops.end();

    floorLight.clock.value = clock;
    floorLight.level.value = arrival;
    floorLight.mint.value = yes;
    floorLight.ring.value = ring;
    floorLight.amber.value = wait;
  } };
}

const clampYaw = (n: number) => MathUtils.clamp(n, -1.2, 1.2);
