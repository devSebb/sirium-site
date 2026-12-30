import {
  AdditiveBlending, BackSide, BoxGeometry, BufferGeometry, CustomBlending, Data3DTexture, DoubleSide,
  Float32BufferAttribute, Group, LinearFilter, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  PlaneGeometry, RepeatWrapping, RGFormat, ShaderMaterial, SphereGeometry, Vector2, Vector3,
  type IUniform, type Side,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MOODS, type Candidate } from '../kit';
import { Engraving } from './etch';
import { bell, cos, cut, limit, pi, sin } from './form';
import { projection } from './projection';
import { sculpt } from './sculpt';

/** Cirrus: a host condensed out of weather.
 *
 * Her hair, her stole and the foot of her gown are one ray-marched cloud, lit from the sky on one
 * side and by the sunrise in her palm on the other. The figure inside it is a thin luminous skin
 * with more cloud drifting at several depths behind it. A crescent of light slices the bank at her
 * shoulders. Waiting is a sun held at the horizon. Approval is the green flash as it clears. */

const { smoothstep, damp, lerp } = MathUtils;
type Uniforms = Record<string, IUniform>;
type P3 = [number, number, number];
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const random = (n: number) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

// ── Weather ────────────────────────────────────────────────────────────────

let vapour: Data3DTexture | undefined;
/** A small tiling volume. Red holds rounded billows, green holds slow drift. */
function weather() {
  if (vapour) return vapour;
  const size = 40, cells = 5, step = cells / size;
  const data = new Uint8Array(size ** 3 * 2);
  const at = (x: number, y: number, z: number) =>
    ((x + cells) % cells) + cells * (((y + cells) % cells) + cells * ((z + cells) % cells));
  const seeds = Array.from({ length: cells ** 3 }, (_, i) =>
    [random(i * 3 + 1), random(i * 3 + 2), random(i * 3 + 3), random(i * 7 + 5)]);
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let k = 0, o = 0; k < size; k++) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++, o += 2) {
    const x = i * step, y = j * step, z = k * step;
    const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
    let near = 9;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
      const s = seeds[at(cx + a, cy + b, cz + c)];
      const dx = cx + a + s[0] - x, dy = cy + b + s[1] - y, dz = cz + c + s[2] - z;
      near = Math.min(near, dx * dx + dy * dy + dz * dz);
    }
    const fx = ease(x - cx), fy = ease(y - cy), fz = ease(z - cz);
    let drift = 0;
    for (let n = 0; n < 8; n++) {
      const a = n & 1, b = (n >> 1) & 1, c = n >> 2;
      drift += seeds[at(cx + a, cy + b, cz + c)][3] * (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz);
    }
    data[o] = 255 * limit(1 - near * .92);
    data[o + 1] = 255 * drift;
  }
  vapour = new Data3DTexture(data, size, size, size);
  vapour.format = RGFormat;
  vapour.minFilter = vapour.magFilter = LinearFilter;
  vapour.wrapS = vapour.wrapT = vapour.wrapR = RepeatWrapping;
  vapour.unpackAlignment = 1;
  vapour.needsUpdate = true;
  return vapour;
}

const sky = `
uniform highp sampler3D vapour;
uniform float clock, form, dusk, voice, wait, pass, swirl, hush;
uniform vec3 sun, accent;
uniform vec2 drift;
const vec3 AZURE = vec3(.055,.30,.74), DAY = vec3(.30,.61,.96), PEARL = vec3(1.,.965,.91), APRICOT = vec3(1.,.55,.27);
float billow(vec3 p) {
  vec2 a = texture(vapour, p*1.55).rg;
  float b = texture(vapour, p*3.7+vec3(.31,.17,.63)).r;
  float c = texture(vapour, p*8.3+vec3(.77,.41,.09)).r;
  return a.r*.54 + b*.29 + c*.17 + (a.g-.5)*.34;
}
vec3 wind(vec3 p) { return p*vec3(1.,1.25,1.) + clock*vec3(.021,-.011,.007); }`;

// ── The projected figure ───────────────────────────────────────────────────

const vertex = `
uniform mat4 toBody;
uniform vec3 A, B, C, bend;
uniform vec2 drift;
uniform float twist, curl;
varying vec3 P, N, E, Q, viewN, viewE;
varying vec2 grain;
varying float kind;
#ifdef HAND
attribute vec3 closed, closedN;
#endif
#ifdef HEAD
attribute vec3 pattern;
#endif
#ifdef LIMB
float girth(float s) {
  float r = mix(.043,.0375,smoothstep(0.,.34,s));
  r = mix(r,.0325,smoothstep(.3,.5,s));
  r += .0045*exp(-pow((s-.62)/.1,2.));
  return mix(r,.0215,smoothstep(.62,.99,s));
}
void spine(float s, out vec3 p, out vec3 t) {
  const float h = .13;
  if (s < .5-h) { p = mix(A,B,s*2.); t = B-A; }
  else if (s > .5+h) { p = mix(B,C,s*2.-1.); t = C-B; }
  else {
    float k = (s-.5+h)/(2.*h);
    vec3 a = mix(A,B,1.-2.*h), b = mix(B,C,2.*h);
    p = mix(mix(a,B,k),mix(B,b,k),k);
    t = mix(B-a,b-B,k);
  }
  t = normalize(t);
}
#endif
void main() {
  vec3 p = position, n = normal;
  grain = uv;
  kind = 0.;
#ifdef HAND
  p = mix(position,closed,curl);
  n = mix(normal,closedN,curl);
#endif
#ifdef HEAD
  kind = pattern.x;
#endif
#ifdef LIMB
  vec3 c, t;
  spine(position.z,c,t);
  vec3 side = normalize(cross(t,bend));
  float flat_ = mix(1.,.8,smoothstep(.7,1.,position.z));
  n = side*normal.x*flat_ + bend*normal.y + t*normal.z;
  p = c + (side*position.x + bend*position.y*flat_)*girth(max(0.,position.z))*uv.x;
#endif
#if defined(GOWN) || defined(VEIL)
  float q = twist*smoothstep(.86,1.30,p.y);
  mat2 turn = mat2(cos(q),-sin(q),sin(q),cos(q));
  p.xz = turn*p.xz;
  n.xz = turn*n.xz;
  p.xz += drift*pow(smoothstep(.98,0.,p.y),1.5);
#endif
  Q = position;
  vec4 body = toBody*vec4(p,1.);
  P = body.xyz;
  N = mat3(toBody)*n;
  mat4 rig = modelMatrix*inverse(toBody);
  E = (inverse(rig)*vec4(cameraPosition,1.)).xyz - P;
  vec4 mv = modelViewMatrix*vec4(p,1.);
  viewN = normalMatrix*n;
  viewE = -mv.xyz;
  gl_Position = projectionMatrix*mv;
}`;

const fragment = `
varying vec3 P, N, E, Q, viewN, viewE;
varying vec2 grain;
varying float kind;
uniform vec2 gaze;
uniform float blink, warmth;
${sky}
float stripe(float s, float width) {
  float fw = max(.0005,fwidth(s));
  float h = abs(fract(s+.5)-.5);
  return (1.-smoothstep(width*.5,width*.5+fw*1.3,h))*min(1.,(width+.3*fw)/(fw+width));
}
void main() {
  vec3 n = normalize(N), v = normalize(E);
  float order = P.y/1.9 + .20*(texture(vapour,P*2.3).r-.5);
#ifdef LIMB
  order = .72+.17*Q.z+.12*(texture(vapour,P*2.3).r-.5);
#endif
#ifdef HAND
  order = .93+Q.y*.5;
#endif
  float edge = form*1.35 - .13 - order;
  if (edge < 0.) discard;
#ifdef DEPTH
  if (edge < .07) discard;
#endif
  float skin = 1.;
#ifdef VEIL
  float hang = grain.y;
  float threads = billow(vec3(grain.x*1.5+hang*.24,hang*.30-clock*.010,.37));
  float fine = billow(vec3(grain.x*7.+hang*.8,hang*.42-clock*.018,.61));
  float hemline = smoothstep(1.,.62,hang+.30*(threads-.4));
  float sides = smoothstep(0.,.012,grain.x)*smoothstep(1.,.988,grain.x);
#endif
#ifdef GOWN
  // One strap crosses her collarbone. The other shoulder is left clear.
  float line = P.y - (1.318 + .30*max(0.,-P.x-.012) - .10*max(0.,P.x) - .22*bell_(P.x/.05)*0.);
  skin = smoothstep(-.001,.001,line);
  float hem = texture(vapour,P*2.7+vec3(0.,clock*.018,0.)).r*.62 + texture(vapour,P*6.1).r*.38;
  float frayed = hem-smoothstep(.44,.19,P.y)*1.12+.12;
  if (frayed < 0.) discard;
#ifdef DEPTH
  if (frayed < .28 && P.y < .48) discard;
#endif
#endif
#ifdef DEPTH
  gl_FragColor = vec4(0.);
#else
  if (dot(n,v) < 0.) n = -n;
  float facing = clamp(dot(n,v),0.,1.);
  float rim = pow(1.-facing,2.6), veil = pow(1.-facing,1.1);
  float key = max(0.,dot(n,normalize(vec3(-.55,.72,.50))));
  vec3 toSun = sun-P;
  float reach = length(toSun);
  float dawn = max(0.,dot(n,toSun/reach)*.75+.25)/(1.+pow(reach/.21,2.));
  // March on through the surface. Each step meets the same weather deeper in.
  vec3 ray = -normalize(mix(v,n,.33));
  float mist = 0., crest = 0., clear_ = 1.;
  for (int i=0; i<6; i++) {
    vec3 q = P+ray*(.006+.024*float(i));
    q = q*vec3(.62,1.70,.62)+vec3(clock*.016,q.x*.35,clock*.004);
    float b0 = billow(q);
    float d = smoothstep(.40,.74,b0);
    crest += clear_*d*smoothstep(-.10,.12,b0-billow(q+vec3(-.012,.034,.012)));
    mist += clear_*d;
    clear_ *= 1.-d*.44;
  }
  crest = min(1.,crest*.75);
  mist = 1.-clear_;
  vec3 c; float a;
  float glove = 0.;
#ifdef LIMB
  glove = smoothstep(.47,.70,Q.z+.05*mist);
#endif
#ifdef HAND
  glove = 1.;
#endif
  // Isobars: contour lines of the slow field, walking down the gown.
  vec3 chart = P*vec3(1.,.52,1.);
  float field = texture(vapour,chart*.62+vec3(clock*.004,-clock*.006,0.)).g*2.6 + P.y*8.5+P.x*2.2;
  float isobar = stripe(field,.045);
  float travel = pow(.5+.5*sin(field*1.05-clock*1.5),5.);
  float low = smoothstep(.98,.34,P.y+.05*mist);
  vec3 cloth = mix(vec3(.10,.36,.82),vec3(.36,.62,.97),smoothstep(0.,.85,low));
  cloth = mix(cloth,vec3(1.,.70,.50),smoothstep(.52,1.,low)*.86);
  cloth *= .70+.40*key;
  cloth = mix(cloth,mix(vec3(.50,.69,.98),PEARL,crest),mist*.62);
  cloth += PEARL*isobar*(.10+.42*travel+.7*voice*exp(-abs(P.y-1.2)*5.));
  vec3 flesh = mix(vec3(.74,.47,.43),vec3(.99,.85,.74),.10+.90*key);
  flesh = mix(flesh,mix(vec3(.62,.73,.96),PEARL,crest),mist*.22);
  flesh = mix(flesh,vec3(.47,.56,.90),.50*(1.-key)*veil);
  c = mix(cloth,flesh,skin);
  a = mix(.80,.93,skin);
#ifndef HEAD
  c = mix(c,cloth*.42+flesh*.62,glove*.62);
#endif
#ifdef GOWN
  c += PEARL*.7*exp(-abs(line)*480.);
  c += APRICOT*.42*exp(-abs(line)*70.)*(1.-skin);
  a *= smoothstep(0.,.30,frayed);
  c += vec3(.20,.10,.03)*low;
#endif
#ifdef HEAD
  vec3 m = Q*1000.;
  if (m.y < 138.) m.y = (m.y-138.*(1.-STRETCH))/STRETCH;
  if (m.z < 0.) m.z /= .806;
  float x = abs(m.x), s = sign(m.x), px = max(.12,length(vec2(dFdx(m.x),dFdy(m.x)))+length(vec2(dFdx(m.y),dFdy(m.y)))*.5);
  float front = smoothstep(34.,52.,m.z);
  // Lips and a little sunrise in the cheeks.
  float smile = 70.7+3.1*(m.x/22.)*(m.x/22.);
  float bow = 5.6-.55*exp(-m.x*m.x/9.)*2.4;
  float lx = m.x/20.5, half_ = max(0.,1.-lx*lx);
  float my = m.y-smile;
  float lips = smoothstep(-.7,.7,bow*sqrt(half_)*.92-my)*smoothstep(-.7,.7,my+6.9*half_)*step(abs(lx),1.)*front;
  c = mix(c,vec3(.86,.33,.29)*(.70+.48*key),lips*.68);
  c = mix(c,vec3(.36,.12,.19),front*step(abs(lx),1.)*.62*(1.-smoothstep(.35,.45+px,abs(my))));
  c = mix(c,vec3(1.,.52,.38),front*.23*exp(-pow((x-45.)/14.,2.)-pow((m.y-104.)/11.,2.)));
  // Open eyes painted on the sculpted lids.
  float u = (x-EYE)/14.6;
  float arch = max(0.,1.-u*u);
  float upper = 131.6 + .9*u + mix(-2.2,5.7,blink)*pow(arch,.72);
  float lower = 131.0 + .9*u - 3.7*arch;
  float open = smoothstep(-px,px,upper-m.y)*smoothstep(-px,px,m.y-lower)*step(abs(u),1.)*front;
  vec2 e = vec2(m.x-s*EYE-gaze.x*6.4, m.y-131.9-gaze.y*2.2);
  float r = length(e);
  vec3 iris = mix(vec3(.10,.36,.72),vec3(.44,.80,.98),smoothstep(3.,-4.5,e.y));
  iris = mix(iris,vec3(1.,.66,.34),.60*(1.-smoothstep(2.0,3.8,r)));
  iris = mix(vec3(.025,.045,.13),iris,smoothstep(1.9,1.9+px,r)*(1.-.85*smoothstep(4.9,5.9,r)));
  vec3 eye = mix(vec3(.95,.95,.97),iris,1.-smoothstep(5.8-px*.4,5.8+px*.7,r));
  eye *= mix(.63,1.,smoothstep(0.,3.4,upper-m.y));
  eye += PEARL*1.3*(1.-smoothstep(.85,.95+px,length(e-vec2(-1.8,2.1))));
  c = mix(c,eye,open);
  float lash = (1.-smoothstep(.55+.55*max(0.,u),.75+.55*max(0.,u)+px,abs(m.y-upper-.35)))*smoothstep(-1.02,-.7,u)*(1.-smoothstep(1.06,1.22,u))*front;
  c = mix(c,vec3(.055,.07,.20),lash*.94);
  c = mix(c,vec3(.52,.29,.33),front*.42*(1.-smoothstep(.2,.5+px,abs(m.y-lower)))*step(abs(u),.95));
  c = mix(c,vec3(.66,.36,.36),front*.38*(1.-smoothstep(.2,.7+px,abs(m.y-upper-4.1+u)))*step(abs(u),.92));
  float w = (x-EYE-1.)/19.;
  float brow = 149.6-.5*w-4.4*w*w;
  c = mix(c,vec3(.36,.34,.50),front*.62*step(abs(w),1.)*(1.-smoothstep(.2,1.25,abs(m.y-brow)/(1.65-.85*w))));
  // The scalp carries the first layer of cloud under the marched hair.
  float hair = smoothstep(0.,9.,m.y-(188.-.012*m.x*m.x)+max(0.,34.-m.z)*1.35+7.*(billow(P*2.6)-.5));
  vec3 roots = mix(vec3(.40,.63,.96),PEARL,.30+.70*key);
  roots *= .90+.14*billow(vec3(P.x*3.+P.y,P.y*.8,P.z)*1.6);
  c = mix(c,roots,hair);
  // Her throat takes the shade.
  c *= 1.-.22*smoothstep(66.,30.,m.y)*(1.-key);
#endif
  c += APRICOT*dawn*(.62+.4*mist)*warmth;
  c += accent*(wait*.04+pass*.06)*(.4+veil);
#ifdef LIMB
  rim *= smoothstep(.02,.24,Q.z);
#endif
  c += mix(DAY,PEARL,.55+.45*key)*rim*(.46+.26*dusk);
  c += PEARL*exp(-edge*30.)*.6*(1.-smoothstep(.96,1.,form));
#ifdef VEIL
  float selvedge = exp(-min(grain.x,1.-grain.x)*150.);
  c = mix(vec3(.38,.66,1.),PEARL,smoothstep(.38,.70,fine));
  c = mix(c,vec3(1.,.74,.56),smoothstep(.35,1.,hang)*.6)+APRICOT*dawn*.5;
  a = (.05+.42*smoothstep(.34,.66,threads)*(.35+.65*fine)+.22*veil+.75*selvedge)*hemline*smoothstep(0.,.10,hang)*sides;
  rim = 0.; mist = 0.;
#endif
  a = clamp(a+.4*rim+.08*mist,0.,1.)*smoothstep(0.,.09,edge);
  gl_FragColor = vec4(pow(max(min(c,vec3(1.25))*(1.-.08*dusk),0.),vec3(2.2)),1.);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a;
  gl_FragColor.a = a;
#endif
}`;

const over = {
  transparent: true, depthWrite: false, blending: CustomBlending,
  blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true,
} as const;

/** The near surface is found first so the limbs stay clean where they overlap. */
function project(parent: Group, geometry: BufferGeometry, part: string, shared: Uniforms, own: Uniforms = {}, side: Side = DoubleSide) {
  const uniforms = { ...shared, toBody: { value: new Matrix4() }, ...own };
  const constants = `const float EYE = 33.; const float STRETCH = .944; float bell_(float x){return exp(-x*x);}\n`;
  const make = (depth: boolean) => new ShaderMaterial({
    ...over, side, uniforms, defines: { [part]: '', ...(depth && { DEPTH: '' }) },
    vertexShader: vertex, fragmentShader: constants + fragment, depthWrite: depth, colorWrite: !depth,
  });
  const first = new Mesh(geometry, make(true)), second = new Mesh(geometry, make(false));
  first.renderOrder = 2;
  second.renderOrder = 3;
  first.frustumCulled = second.frustumCulled = false;
  parent.add(second);
  if (part !== 'VEIL') parent.add(first);
  return uniforms;
}

function gown() {
  const g = cut([
    [.10, .262, .225, -.050, -.012], [.22, .226, .200, -.040, -.006], [.38, .186, .170, -.024, .002],
    [.55, .160, .146, -.010, .010], [.72, .160, .137, -.006, .015], [.86, .172, .134, -.014, .016],
    [.94, .169, .128, -.016, .014], [1.03, .137, .105, -.010, .006], [1.105, .110, .087, -.004, 0],
    [1.18, .117, .092, .001, -.001], [1.265, .138, .100, .003, -.001], [1.335, .152, .087, -.003, 0],
    [1.378, .150, .070, -.010, 0], [1.408, .118, .058, -.014, 0], [1.436, .070, .050, -.014, 0],
    [1.475, .049, .046, -.010, 0], [1.54, .045, .044, -.004, 0], [1.60, .034, .034, .002, 0],
  ], (p, a) => {
    const front = Math.max(0, cos(a));
    // The bust is one soft plane with a shallow parting.
    p.z += .020 * front * (bell((p.x - .062) / .044) + bell((p.x + .062) / .044)) * bell((p.y - 1.262) / .050);
    // Weight sits on one hip. The other knee comes forward under the cloth.
    p.z += .046 * front * bell((p.x + .066) / .062) * bell((p.y - .60) / .20);
    p.x -= .016 * bell((p.y - .60) / .22) * front;
    const fall = limit((.98 - p.y) / .88);
    const fold = fall ** 1.3 * (.030 * cos(9 * a + 2.4 * p.y) + .017 * cos(17 * a - 4 * p.y));
    p.x *= 1 + fold;
    p.z *= 1 + fold;
    // Drapery runs diagonally from the high strap to the working hip.
    p.z += .0026 * front * cos(74 * (p.y + .55 * p.x)) * bell((p.y - 1.10) / .11);
    // Collarbones and the two cords of the throat.
    p.z += .0045 * front * bell((p.y - 1.395 - .10 * Math.abs(p.x)) / .010) * bell((Math.abs(p.x) - .07) / .05);
  }, 88, 4);
  return g;
}

/** An open outer veil stands clear of the gown, so the two skies slide past each other. */
function veil() {
  const position: number[] = [], uv: number[] = [], index: number[] = [], cols = 110, rows = 44;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const x = i / cols, v = j / rows, a = .62 + 5.02 * x;
    const y = 1.035 - (.90 - .20 * bell((x - 1) / .30)) * v + .05 * sin(a * 1.5) * (1 - v);
    const fold = v * (.020 * cos(13 * a + 2 * v) + .012 * cos(23 * a - 3 * v));
    const r = .178 + .032 * smoothstep(v, 0, .28) + .165 * v ** 1.7 + fold + .025 * v * (bell(x / .06) + bell((x - 1) / .06));
    position.push(r * sin(a) * 1.02, y, r * cos(a) * .90 - .016 - .045 * v * v);
    uv.push(x, v);
    if (j === rows || i === cols) continue;
    const k = j * (cols + 1) + i;
    index.push(k, k + cols + 1, k + 1, k + 1, k + cols + 1, k + cols + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Unit cross sections. The shader wraps them round a curved line from shoulder to wrist. */
function limb() {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const sides = 20, rows = 44;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= sides; i++) {
    const s = -.09 + 1.10 * j / rows, a = 2 * pi * i / sides;
    const cap = s < .04 ? Math.sqrt(Math.max(0, 1 - ((.04 - s) / .13) ** 2)) : 1;
    position.push(cos(a), sin(a), s);
    normal.push(cos(a) * cap, sin(a) * cap, s < .04 ? (s - .04) / .13 : 0);
    uv.push(cap, 0);
    if (j === rows || i === sides) continue;
    const k = j * (sides + 1) + i;
    index.push(k, k + 1, k + sides + 2, k, k + sides + 2, k + sides + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** A long, quiet hand. Fingers point along +Y, the palm looks along +Z. */
function hand(side: number) {
  const thumb = -side;
  const digit = (base: P3, splay: number, length: number, r: number, bend: number, roll = 0) => {
    const sides = 12, rows = 18, position: number[] = [], uv: number[] = [], index: number[] = [];
    const k = Math.max(.001, bend);
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, along = length * sin(k * t) / k, lift = length * (1 - cos(k * t)) / k;
      const tip = t > .84 ? Math.sqrt(Math.max(0, 1 - ((t - .84) / .16) ** 2)) : 1;
      const radius = r * (1 - .26 * t + .07 * bell((t - .42) / .08) + .05 * bell((t - .70) / .07)) * tip;
      for (let i = 0; i < sides; i++) {
        const a = 2 * pi * i / sides;
        const x = cos(a) * radius, z = sin(a) * radius * .92;
        const y = along - z * sin(k * t), forward = lift + z * cos(k * t);
        const across = x * cos(roll) + forward * sin(roll), out = forward * cos(roll) - x * sin(roll);
        position.push(base[0] + across * cos(splay) + y * sin(splay), base[1] + y * cos(splay) - across * sin(splay), base[2] + out);
        uv.push(i / sides, t);
        if (j === rows) continue;
        const q = j * sides + i, w = j * sides + (i + 1) % sides;
        index.push(q, w, w + sides, q, w + sides, q + sides);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  const pose = (curl: number) => {
    const palm = cut([[-.016, .0195, .0160], [.004, .0205, .0150], [.024, .0280, .0150, .001], [.048, .0345, .0135, .001],
      [.070, .0350, .0110, .001], [.084, .0320, .0088, .001], [.092, .018, .005, .001]], (p, a) => {
      p.z += .0045 * Math.max(0, cos(a)) * bell((p.x - thumb * .020) / .013) * bell((p.y - .030) / .022);
      p.z -= .0035 * Math.max(0, cos(a)) * bell(p.x / .014) * bell((p.y - .052) / .022);
    }, 28, 4);
    const fingers = [0, 1, 2, 3].map(i => {
      const x = (1.5 - i) * .0170 * thumb;
      return digit([x, .080 - .0022 * (i - 1.2) ** 2, .001], x * 2.6 + thumb * .02, [.071, .080, .075, .059][i],
        [.0083, .0085, .0081, .0070][i], curl * (.75 + .17 * i));
    });
    return mergeGeometries([palm, ...fingers,
      digit([thumb * .021, .018, .003], thumb * (.83 - .30 * curl), .073, .0098, .28 + .34 * curl, thumb * -.45)]);
  };
  const open = pose(.36), closed = pose(1.30);
  open.setAttribute('closed', closed.getAttribute('position'));
  open.setAttribute('closedN', closed.getAttribute('normal'));
  return open;
}

// ── Cloud ──────────────────────────────────────────────────────────────────

const cloud = `
varying vec3 P;
flat varying vec3 eye;
uniform mat4 bodyClip, toHead, toMoon;
uniform vec3 A, B, C, A2, B2, C2;
uniform float gather, part, crescent, lift, warmth;
${sky}
float blend(float a, float b, float k) { float h = max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float capsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 q = p-a, d = b-a;
  return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.))-r;
}
float egg(vec3 p, vec3 r) { float k = length(p/r); return (k-1.)*min(r.x,min(r.y,r.z)); }
// Where the figure is solid enough to stop a ray.
float solid(vec3 p, vec3 h) {
  float w = .105+.050*smoothstep(1.06,.90,p.y)+.034*exp(-pow((p.y-1.32)/.075,2.))+.075*smoothstep(.55,.10,p.y);
  w = mix(w,.036,smoothstep(1.375,1.44,p.y));
  float d = max((length((p.xz-drift*smoothstep(.98,0.,p.y)+vec2(0.,.008))/vec2(1.,.76))-w)*.76,p.y-1.56);
  d = mix(d,.2,smoothstep(.42,.22,p.y));
  d = min(d,egg(h-vec3(0.,.135,-.014),vec3(.066,.104,.084)));
  d = min(d,min(capsule(p,A,B,.032),capsule(p,B,C,.022)));
  return min(d,min(capsule(p,A2,B2,.032),capsule(p,B2,C2,.022)))+(1.-form)*.4;
}
vec4 mass(vec3 p, vec3 h, vec3 m) {
  // Hair: a crown, a deep wave at the nape and one long plume on the wind.
  float sway = .016*sin(clock*.8+h.x*9.);
  float hair = egg(h-vec3(-.004,.196,-.044),vec3(.082,.068,.096));
  hair = blend(hair,egg(h-vec3(-.040,.160,-.118),vec3(.098,.100,.078)),.05);
  hair = blend(hair,egg(h-vec3(-.130,.142+sway,-.128),vec3(.086,.066,.066)),.06);
  hair = blend(hair,capsule(h,vec3(-.16,.125,-.13),vec3(-.265,.075+sway*1.6,-.105),.034),.06);
  hair = blend(hair,capsule(h,vec3(.068,.150,-.050),vec3(.060,.045,-.070),.018),.04);
  // Keep the brow, the cheek and the near ear clear.
  hair = max(hair,-egg(h-vec3(.010,.098,.082),vec3(.080,.112,.100)));
  // The bank lies behind her and rises higher on the crescent's side.
  vec3 q = p; q.xz -= drift*smoothstep(1.3,0.,p.y);
  float bank = egg(q-vec3(-.200,1.400+lift,-.150),vec3(.150,.062,.085));
  bank = blend(bank,egg(q-vec3(-.355,1.385+lift,-.130),vec3(.100,.046,.070)),.05);
  bank = blend(bank,egg(q-vec3(-.265,1.455+lift*1.3,-.165),vec3(.074,.060,.062)),.05);
  bank = blend(bank,egg(q-vec3(.170,1.385+lift*.6,-.150),vec3(.130,.044,.075)),.06);
  bank = blend(bank,egg(q-vec3(.225,1.425+lift,-.165),vec3(.062,.046,.055)),.05);
  bank = blend(bank,egg(q-vec3(.345,1.380+lift*.6,-.125),vec3(.080,.030,.055)),.05);
  bank = blend(bank,egg(q-vec3(-.165,1.420+lift*.4,-.030),vec3(.062,.026,.066)),.05);
  // A front winds from the left shoulder behind her waist and across the gown.
  float turn = (1.40-q.y)*6.1 + 2.55 + swirl;
  float radius = .172+.05*smoothstep(1.0,.3,q.y)+.018*smoothstep(1.0,1.4,q.y);
  vec3 spiral = vec3(cos(turn)*radius,q.y,-sin(turn)*radius*.86);
  float front = length((q-spiral).xz)*.62-(.004+.024*smoothstep(1.25,.45,q.y));
  front = max(front,q.y-1.38-min(0.,lift));
  // The hem opens into a ground bank.
  float ground = (length((q.xz-vec2(-.02,-.03))*vec2(1.,1.06))-mix(.405,.17,pow(smoothstep(.0,.27,q.y),.55)))*.80;
  ground = max(ground,(q.y-.205-.05*sin(atan(q.z,q.x)*2.+.7+clock*.12))*.8);
  float d = blend(blend(bank,front,.07),ground,.10);
  // A cup of weather under the small sun.
  vec3 s = p-sun;
  float cup = egg(s+vec3(0.,.036+.012*part,0.),vec3(.080+.05*gather,.024+.026*gather,.070+.04*gather));
  float circle = length(vec2(length(s.xz)-.084,s.y+.022))-.004-.022*gather;
  cup = blend(cup,circle,.03);
  d = min(d,cup+(1.-form)*.2);
  // Parted air. The gap is a window, not an eraser.
  d = max(d,-(length(s*vec3(1.,.9,.8)-vec3(0.,.045,.02))-.055-.03*part));
  // The crescent passes through the bank and leaves a clean kerf.
  float kerf = length(vec2(length(m.xy)-RADIUS,m.z*.62))-.036;
  d = max(d,-kerf-.6*(1.-crescent));
  float amount = .072+.026*smoothstep(.6,.1,p.y);
  amount = mix(amount,.030,smoothstep(.03,-.01,cup-d));
  hair += .34*(1.-smoothstep(.35,.95,form));
  if (hair < d) amount = .062;
  return vec4(min(d,hair)+max(0.,-p.y+.004)*3.,amount*(1.-.30*hush),step(hair,d),kerf);
}
void main() {
  vec3 ray = normalize(P-eye);
  // The box and the .58 m cylinder the character may occupy.
  vec3 inv = 1./ray, lo = (vec3(-.59,.0,-.59)-eye)*inv, hi = (vec3(.59,1.85,.59)-eye)*inv;
  vec3 n0 = min(lo,hi), f0 = max(lo,hi);
  float near = max(max(n0.x,n0.y),n0.z), far = min(min(f0.x,f0.y),f0.z);
  float a = dot(ray.xz,ray.xz), b = dot(eye.xz,ray.xz), k = b*b-a*(dot(eye.xz,eye.xz)-.336);
  if (k <= 0.) discard;
  k = sqrt(k);
  near = max(max(near,(-b-k)/a),0.); far = min(far,(-b+k)/a);
  if (near >= far) discard;
  float noise = fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float t = near, first = -1., open_ = 1.;
  bool begun = false;
  vec3 sum = vec3(0.);
  vec3 L = normalize(vec3(-.50,.74,.44));
  mat3 toHead3 = mat3(toHead);
  for (int i=0; i<84; i++) {
    vec3 p = eye+ray*t;
    if (t > far || open_ < .03) break;
    vec3 h = (toHead*vec4(p,1.)).xyz, m = (toMoon*vec4(p,1.)).xyz;
    if (solid(p,h) < 0.) break;
    vec4 g = mass(p,h,m);
    float shell = g.x-g.y*.62;
    if (shell > .012) { t += max(.012,shell*.86); begun = false; continue; }
    if (!begun) { begun = true; t += noise*.010; p = eye+ray*t; }
    // Hair is combed along the wind, so its billows are drawn out sideways.
    vec3 w = wind(p);
    if (g.z > .5) w = vec3(h.x*.62+h.y*.38,h.y*1.45-h.x*.5,h.z*.9)*1.18+clock*vec3(.030,.006,.004);
    if (g.z < .5) w *= mix(.72,1.,smoothstep(.25,.9,p.y));
    float n = billow(w);
    float d = g.x-(n-.40)*g.y*2.1;
    float low = g.z > .5 ? 0. : smoothstep(.34,.12,p.y);
    float density = smoothstep(.008+.010*low,-.034-.034*low,d);
    if (g.z > .5) density *= smoothstep(-.004,.014,egg(h-vec3(.004,.092,.082),vec3(.071,.098,.085)));
    float thick = .0095+.004*(1.-density);
    if (density > .002) {
      vec3 o = p+L*.034;
      vec4 g2 = mass(o,(toHead*vec4(o,1.)).xyz,m+mat3(toMoon)*L*.034);
      float n2 = billow(w+L*vec3(.034,.042,.034));
      float d2 = g2.x-(n2-.40)*g.y*2.1;
      float lit = smoothstep(-.030-.030*low,.040+.030*low,d2-d);
      lit = lit*lit*.35+lit*.65;
      float deep = smoothstep(.0,-.055,d);
      vec3 shade = mix(vec3(.42,.61,.95),vec3(.17,.39,.84),deep*.45+.40*smoothstep(1.2,.1,p.y));
      shade = mix(shade,vec3(.64,.66,.95),low*.5);
      vec3 c = mix(shade,PEARL,lit*.97);
      vec3 s = sun-p;
      float r = length(s);
      float warm = (.28+.72*(1.-lit)+.3*max(0.,dot(ray,-s/r)))*min(1.,warmth)/(1.+pow(r/.135,2.));
      vec3 fire = mix(APRICOT,accent,max(wait,pass)*.86);
      c = mix(c,fire*1.12,clamp(warm*1.35,0.,.88));
      // A second band of apricot sits low in every bank, as it does at first light.
      c += APRICOT*.20*(1.-lit)*smoothstep(.0,.9,-dot(normalize(vec3(s.x,.0,s.z)),L)+.35)*exp(-r*1.7);
      float cutGlow = exp(-max(0.,g.w)*48.)*crescent;
      c += mix(vec3(1.,.80,.56),accent,.75*max(wait,pass))*cutGlow*.28;
      c += PEARL*voice*.22*exp(-abs(p.y-1.42)*7.);
      c *= mix(1.,.90,dusk);
      if (first < 0. && density > .10) first = t-.004-.012*g.z;
      float alpha = 1.-exp(-density*thick*(g.z > .5 ? 120. : mix(78.,50.,low)));
      sum += open_*alpha*c;
      open_ *= 1.-alpha;
    }
    t += thick;
  }
  float cover = 1.-open_;
  if (cover < .004) discard;
  vec4 clip = bodyClip*vec4(eye+ray*(first < 0. ? min(t,far) : first),1.);
  gl_FragDepth = clamp(clip.z/clip.w*.5+.5,0.,1.);
  gl_FragColor = vec4(pow(max(sum/cover,0.),vec3(2.2)),1.);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= cover;
  gl_FragColor.a = cover;
}`;

// ── Drawn light ────────────────────────────────────────────────────────────

const RADIUS = .395;
interface Stroke { path: P3[]; width: number; level: number; sway?: number; tone?: number }

/** Every drawn line is a ribbon that turns to the eye and carries a travelling stroke. */
function strokes(parent: Group, list: Stroke[], shared: Uniforms, own: Uniforms = {}, order = 5) {
  const position: number[] = [], along: number[] = [], info: number[] = [], look: number[] = [], index: number[] = [];
  list.forEach((s, id) => {
    const start = position.length / 3, last = s.path.length - 1;
    s.path.forEach((p, j) => {
      const a = s.path[Math.max(0, j - 1)], b = s.path[Math.min(last, j + 1)];
      for (const side of [-1, 1]) {
        position.push(...p);
        along.push(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        info.push(j / last, side, random(id + 3), s.width);
        look.push(s.level, s.sway ?? 0, s.tone ?? 0);
      }
      if (j < last) { const k = start + j * 2; index.push(k, k + 1, k + 3, k, k + 3, k + 2); }
    });
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('along', new Float32BufferAttribute(along, 3));
  g.setAttribute('info', new Float32BufferAttribute(info, 4));
  g.setAttribute('look', new Float32BufferAttribute(look, 3));
  g.setIndex(index);
  const uniforms = { ...shared, reveal: { value: 1 }, strength: { value: 1 }, flow: { value: 1 }, look0: { value: .02 }, ...own };
  const mesh = new Mesh(g, new ShaderMaterial({
    ...over, side: DoubleSide, uniforms,
    vertexShader: `
      attribute vec3 along, look; attribute vec4 info;
      uniform float clock, hush;
      varying vec4 I; varying vec3 K; varying float thin;
      void main() {
        vec3 p = position;
        float t = info.x;
        p += look.y*t*t*(1.-.6*hush)*vec3(.35*sin(clock*.9+info.z*6.+t*3.),sin(clock*1.15+info.z*5.-t*4.6),.5*cos(clock*.8+info.z*6.));
        vec4 mv = modelViewMatrix*vec4(p,1.);
        vec3 tangent = normalize((modelViewMatrix*vec4(along,0.)).xyz+1e-6);
        vec3 side = normalize(cross(tangent,normalize(-mv.xyz)));
        float w = info.w*(.12+.88*pow(max(0.,sin(3.14159*min(1.,t*.94+.04))),.6))*length(modelViewMatrix[0].xyz);
        float least = -mv.z*.00042;
        thin = min(1.,w/least);
        mv.xyz += side*info.y*max(w,least);
        mv.z += .0015;
        I = info; K = look;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      varying vec4 I; varying vec3 K; varying float thin;
      uniform float clock, reveal, strength, flow, voice, wait, pass, look0;
      uniform vec3 accent;
      void main() {
        if (I.x > reveal*1.02) discard;
        float core = 1.-I.y*I.y;
        float run = fract(I.x*.8-clock*.17*flow+I.z);
        float pulse = exp(-pow((run-.5)*7.,2.));
        vec3 cold = mix(vec3(.45,.74,1.),vec3(1.,.97,.92),.55+.45*pulse);
        vec3 c = mix(cold,vec3(1.,.67,.38),K.z);
        c = mix(c,accent,max(wait,pass)*(.25+.65*K.z));
        float a = K.x*core*thin*strength*(.42+.75*pulse+.5*voice)*smoothstep(1.,.86,I.x)*smoothstep(0.,look0,I.x+.001);
        a *= smoothstep(0.,.06,reveal*1.02-I.x);
        a = min(a,1.);
        gl_FragColor = vec4(pow(max(c*1.08,0.),vec3(2.2)),1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= a; gl_FragColor.a = a*.82;
      }`,
  }));
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return uniforms;
}

function spline(points: P3[], steps: number): P3[] {
  const out: P3[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps * (points.length - 1), k = Math.min(points.length - 2, Math.floor(f)), t = f - k;
    const a = points[Math.max(0, k - 1)], b = points[k], c = points[k + 1], d = points[Math.min(points.length - 1, k + 2)];
    out.push([0, 1, 2].map(n => b[n] + .5 * t * (c[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]
      + t * (3 * (b[n] - c[n]) + d[n] - a[n])))) as P3);
  }
  return out;
}

/** Mares' tails. Cirrus takes its name from a lock of hair, and these are both. */
function mareTails(): Stroke[] {
  // A looser lock leaves the part and curls behind the near cheek.
  const lock = Array.from({ length: 22 }, (_, i): Stroke => {
    const q = random(i + 300), r = random(i + 420), o = .011 * (q - .5);
    return {
      path: spline([[-.012 + .02 * r, .240, .030], [.040 + o, .236 + o, .040], [.080 + o, .182, .022 + .012 * r],
        [.088 + .016 * q, .122, -.008], [.078 + .012 * r, .066, -.018], [.094 + .026 * q, .022 - .02 * r, -.020],
        [.128 + .018 * q, .030 + .012 * r, -.026]], 26),
      width: .0009 + .0015 * r * r, level: .40 + .45 * q, sway: .010, tone: i % 5 === 0 ? .85 : 0,
    };
  });
  return [...lock, ...tails()];
}
function tails(): Stroke[] {
  return Array.from({ length: 74 }, (_, i) => {
    const r = random(i + 40), q = random(i + 140), a = -1.35 + 2.7 * ((i * .618) % 1);
    const high = .210 + .030 * cos(a) * r + .014 * q;
    const start: P3 = [.071 * sin(a), high - .040 * Math.abs(sin(a)) ** 3, -.014 + (.040 + .024 * (1 - r)) * cos(a)];
    const lane = r * 2 - 1;
    const end: P3 = [-.205 - .085 * q, .055 + .12 * lane - .05 * q, -.125 + .05 * (q - .5)];
    return {
      path: spline([start, [start[0] * .92 - .008, .252 + .012 * r, start[2] - .055],
        [start[0] * .5 - .062, .222 + .018 * lane, -.148], [-.142, .142 + .062 * lane, -.158 + .03 * r],
        end, [end[0] - .012, end[1] + .040 + .022 * r, end[2] + .016]], 26),
      width: .0011 + .0016 * q * q, level: .42 + .5 * r, sway: .021, tone: i % 7 === 0 ? .85 : 0,
    };
  });
}

function moonShape() {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const rows = 120, sides = 14;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= sides; i++) {
    const t = j / rows, a = (72 + 236 * t) * pi / 180, turn = 2 * pi * i / sides;
    const swell = Math.max(0, sin(pi * t)) ** 1.35;
    // Keep the inner edge truer than the outer one, as a lit limb would be.
    const r = RADIUS + .012 * swell + cos(turn) * (.0012 + .030 * swell), z = sin(turn) * (.0010 + .0085 * swell);
    position.push(r * cos(a), r * sin(a), z);
    uv.push(t, cos(turn) * .5 + .5);
    if (j === rows || i === sides) continue;
    const k = j * (sides + 1) + i;
    index.push(k, k + 1, k + sides + 2, k, k + sides + 2, k + sides + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const arc = (radius: number, from: number, to: number, z = 0): P3[] => Array.from({ length: 73 }, (_, i) => {
  const a = (from + (to - from) * i / 72) * pi / 180;
  return [radius * cos(a), radius * sin(a), z];
});

// ── Acting ─────────────────────────────────────────────────────────────────

/** One row per mood. The weights sum to one, so every change passes through a real pose. */
interface Pose {
  right: P3; rightWay: P3; rightPalm: P3; rightCurl: number;
  left: P3; leftWay: P3; leftPalm: P3; leftCurl: number;
  twist: number; turn: number; tilt: P3; lean: P3;
  sun: number; part: number; gather: number; lift: number; moon: number;
}
const poses: Record<(typeof MOODS)[number], Pose> = {
  idle: {
    right: [.300, 1.085, .235], rightWay: [.42, .10, .90], rightPalm: [-.10, 1, -.06], rightCurl: .22,
    left: [-.262, .800, .070], leftWay: [-.16, -.97, .20], leftPalm: [.86, -.05, -.35], leftCurl: .34,
    twist: .10, turn: .17, tilt: [.05, .10, -.045], lean: [0, 0, .012],
    sun: .50, part: .35, gather: 0, lift: 0, moon: 0,
  },
  listening: {
    right: [.225, 1.010, .225], rightWay: [-.30, .06, .95], rightPalm: [-.12, 1, 0], rightCurl: .48,
    left: [-.185, 1.500, .085], leftWay: [.30, .92, -.12], leftPalm: [.42, -.05, .90], leftCurl: .30,
    twist: -.12, turn: .02, tilt: [.05, .05, .15], lean: [.030, 0, -.020],
    sun: .18, part: .1, gather: .1, lift: -.020, moon: -.16,
  },
  thinking: {
    right: [.148, 1.120, .262], rightWay: [-.62, .10, .77], rightPalm: [-.25, .93, -.20], rightCurl: .55,
    left: [-.128, 1.322, .250], leftWay: [.80, -.02, .60], leftPalm: [.10, -1, -.05], leftCurl: .50,
    twist: .06, turn: -.10, tilt: [.30, .10, -.08], lean: [.020, 0, .010],
    sun: .12, part: 0, gather: 1, lift: .012, moon: .30,
  },
  speaking: {
    right: [.345, 1.200, .210], rightWay: [.60, .42, .68], rightPalm: [-.42, .86, -.10], rightCurl: .12,
    left: [-.285, 1.075, .195], leftWay: [-.55, .22, .80], leftPalm: [.30, .92, -.05], leftCurl: .24,
    twist: .04, turn: .04, tilt: [-.01, .02, -.03], lean: [-.008, 0, 0],
    sun: .72, part: .7, gather: 0, lift: .022, moon: .08,
  },
  'needs-you': {
    right: [.155, 1.185, .420], rightWay: [.02, .16, .98], rightPalm: [0, 1, -.15], rightCurl: .16,
    left: [-.120, 1.215, .135], leftWay: [.78, .46, .40], leftPalm: [-.30, -.10, -.95], leftCurl: .28,
    twist: -.20, turn: 0, tilt: [.07, .04, .075], lean: [.028, 0, -.012],
    sun: .50, part: 1, gather: 0, lift: -.012, moon: .52,
  },
  approved: {
    right: [.268, 1.335, .250], rightWay: [.30, .62, .72], rightPalm: [-.20, .80, -.55], rightCurl: .10,
    left: [-.150, 1.060, .165], leftWay: [.82, .25, .52], leftPalm: [-.05, .98, -.20], leftCurl: .30,
    twist: .13, turn: .06, tilt: [.06, .12, -.05], lean: [-.012, 0, .014],
    sun: 1.18, part: 1, gather: 0, lift: .034, moon: -.42,
  },
  unbound: {
    right: [.225, .900, .160], rightWay: [.20, -.70, .68], rightPalm: [-.40, .70, .50], rightCurl: .30,
    left: [-.255, .800, .040], leftWay: [-.16, -.97, .10], leftPalm: [.86, -.05, -.35], leftCurl: .34,
    twist: .30, turn: .12, tilt: [.10, .30, 0], lean: [0, 0, 0],
    sun: -.10, part: 0, gather: .2, lift: -.40, moon: 1.0,
  },
};
const copyPose = (): Pose => structuredClone(poses.idle);
const fields = Object.keys(poses.idle) as (keyof Pose)[];
function mix(out: Pose, weight: Record<(typeof MOODS)[number], number>) {
  for (const key of fields) {
    const slot = out[key];
    if (Array.isArray(slot)) for (let i = 0; i < 3; i++) {
      slot[i] = 0;
      for (const mood of MOODS) slot[i] += (poses[mood][key] as P3)[i] * weight[mood];
    } else {
      let n = 0;
      for (const mood of MOODS) n += (poses[mood][key] as number) * weight[mood];
      (out[key] as number) = n;
    }
  }
}

export function create(): Candidate {
  const root = new Group(), body = new Group(), head = new Group(), moon = new Group(), dawn = new Group();
  root.add(body);
  body.add(moon, head, dawn);
  const u = {
    vapour: { value: weather() }, clock: { value: 0 }, form: { value: 1 }, dusk: { value: 0 }, voice: { value: 0 },
    wait: { value: 0 }, pass: { value: 0 }, swirl: { value: 0 }, hush: { value: 0 },
    sun: { value: v3() }, accent: { value: v3(1, .62, .2) }, drift: { value: new Vector2() },
    twist: { value: 0 }, warmth: { value: 1 }, gaze: { value: new Vector2() }, blink: { value: 1 },
  };
  const blank = () => ({ A: { value: v3() }, B: { value: v3() }, C: { value: v3() }, bend: { value: v3(0, 0, 1) }, curl: { value: 0 } });

  project(body, gown(), 'GOWN', u, blank());
  project(body, veil(), 'VEIL', u, blank());

  // The etched bust supplies the skull, ears, nose and lids. The light on it is hers.
  const pen = new Engraving();
  sculpt('eclipse', pen);
  const plate = new Group();
  pen.mount(plate, projection('porcelain', .02), 3, false);
  const face = (plate.children[0] as Mesh).geometry as BufferGeometry;
  for (const child of plate.children) {
    if (!(child instanceof Mesh)) (child as Mesh).geometry.dispose();
    ((child as Mesh).material as ShaderMaterial).dispose();
  }
  const kinds = face.getAttribute('pattern'), order = face.index!, kept: number[] = [];
  for (let i = 0; i < order.count; i += 3) if (kinds.getX(order.getX(i)) < .5)
    kept.push(order.getX(i), order.getX(i + 1), order.getX(i + 2));
  face.setIndex(kept);
  const bust = project(head, face, 'HEAD', u, blank());
  head.scale.set(.93, .955, .955);
  const tails = strokes(head, mareTails(), u, { look0: { value: .30 } }, 5);

  const arms = [1, -1].map(side => {
    const own = blank(), palm = new Group();
    project(body, limb(), 'LIMB', u, own);
    body.add(palm);
    const surface = project(palm, hand(side), 'HAND', u, { ...own, curl: own.curl });
    return { side, own, palm, surface };
  });

  // Crescent: a solid lens of light with finer arcs flying either side of it.
  const limbLight = new Mesh(moonShape(), new ShaderMaterial({
    ...over, side: DoubleSide, uniforms: { ...u, reveal: { value: 1 } },
    vertexShader: `varying vec2 q; varying vec3 n, e;
      void main(){ q=uv; vec4 p=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; e=-p.xyz; gl_Position=projectionMatrix*p; }`,
    fragmentShader: `varying vec2 q; varying vec3 n, e;
      uniform float clock, reveal, wait, pass, voice, dusk; uniform vec3 accent;
      void main(){
        if (abs(q.x-.5)*2. > reveal) discard;
        float facing = abs(dot(normalize(n),normalize(e)));
        float inner = 1.-q.y;
        float run = exp(-pow((fract(q.x-clock*.075)-.5)*9.,2.));
        vec3 warm = mix(vec3(1.,.62,.34),accent,max(wait,pass)*.9);
        vec3 c = mix(vec3(.40,.69,1.),warm,smoothstep(.05,.62,inner));
        c = mix(c,vec3(1.,.97,.90),smoothstep(.42,.90,inner)*(.92-.35*max(wait,pass)));
        float fine = .5+.5*sin(q.y*46.+sin(q.x*21.+clock*.5)*1.2);
        c *= .90+.13*fine+.25*run+.18*voice;
        float a = (.50+.50*smoothstep(.0,.5,inner))*smoothstep(0.,.34,facing+.12);
        gl_FragColor = vec4(pow(max(c,0.),vec3(2.2)),1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= a; gl_FragColor.a = a*.96;
      }`,
  }));
  limbLight.renderOrder = 0;
  moon.add(limbLight);
  const orbitLines = strokes(moon, [
    { path: arc(RADIUS - .048, 96, 262, .018), width: .0014, level: .85 },
    { path: arc(RADIUS - .064, 128, 236, .034), width: .0011, level: .6, tone: 1 },
    { path: arc(RADIUS + .062, 112, 252, -.022), width: .0012, level: .7 },
    { path: arc(RADIUS + .078, 150, 226, -.036), width: .0010, level: .55, tone: 1 },
    { path: arc(RADIUS + .012, -52, 72, 0), width: .0010, level: .6 },
  ], u, {}, 1);

  // Sunrise. A real half-submerged ball, halo arcs with sun dogs and a fan of shafts.
  const disc = new Mesh(new SphereGeometry(.043, 36, 22), new ShaderMaterial({
    uniforms: { ...u, level: { value: 1 } }, ...over, depthWrite: true,
    vertexShader: `varying vec3 n,e,p; void main(){ p=position; vec4 m=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; e=-m.xyz; gl_Position=projectionMatrix*m; }`,
    fragmentShader: `varying vec3 n,e,p; uniform float wait,pass,clock,level; uniform vec3 accent;
      void main(){ float f=max(0.,dot(normalize(n),normalize(e)));
        float band=.5+.5*sin(p.y*340.-clock*1.6);
        vec3 c=mix(vec3(1.,.50,.22),vec3(1.,.93,.74),smoothstep(-.030,.030,p.y)*.55+.55*f*f);
        c=mix(c,accent*(.72+.5*f),max(wait*.55,pass*.8)); c*=1.+.05*band;
        gl_FragColor=vec4(pow(max(c*1.08,0.),vec3(2.2)),1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb*=level; gl_FragColor.a=level; }`,
  }));
  disc.renderOrder = 4;
  dawn.add(disc);
  const halo = new Group();
  dawn.add(halo);
  const haloLines = strokes(halo, [
    { path: arc(.088, 8, 172), width: .0016, level: 1, tone: 1 },
    { path: arc(.104, 24, 156, -.006), width: .0009, level: .75 },
    { path: arc(.122, 40, 140, -.012), width: .0008, level: .55, tone: 1 },
    ...[-1, 1].map((s): Stroke => ({ path: [[s * .088, -.004, 0], [s * .0885, .010, 0], [s * .088, .024, 0]], width: .0042, level: 1.4, tone: 1 })),
  ], u, {}, 7);
  const shaft = (width: number, height: number, own: Uniforms, additive: boolean) => {
    const mesh = new Mesh(new PlaneGeometry(width, height), new ShaderMaterial({
      ...over, ...(additive && { blending: AdditiveBlending }), uniforms: { ...u, ...own },
      vertexShader: `varying vec2 q; uniform float near_;
        void main(){ q=uv*2.-1.; vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.); float k=length(modelViewMatrix[0].xyz);
          p.xy+=position.xy*k; p.z+=near_*k; gl_Position=projectionMatrix*p; }`,
      fragmentShader: `varying vec2 q; uniform float clock,power,rays,voice,wait,pass; uniform vec3 accent;
        void main(){ float r=length(q); if(r>1.)discard; float a=atan(q.y,q.x);
          float fan=.5+.5*sin(a*9.+clock*.32+sin(a*4.-clock*.2)*1.5); fan*=.55+.45*sin(a*23.-clock*.45);
          float skyward=smoothstep(-.12,.35,sin(a));
          float g=.55*exp(-r*r*16.)+.20*exp(-r*r*3.6)*(1.-r);
          g+=rays*skyward*max(0.,fan)*pow(1.-r,1.35)*(.34+.42*voice)*smoothstep(.05,.2,r);
          vec3 c=mix(vec3(1.,.66,.36),accent,max(wait,pass)*.9);
          g*=power; gl_FragColor=vec4(c*g,g*.35); }`,
    }));
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    dawn.add(mesh);
  };
  const rays = { power: { value: 1 }, rays: { value: 1 }, near_: { value: .03 } };
  shaft(.62, .62, rays, true);

  const uniforms = {
    ...u, bodyClip: { value: new Matrix4() }, toHead: { value: new Matrix4() }, toMoon: { value: new Matrix4() },
    A: arms[0].own.A, B: arms[0].own.B, C: arms[0].own.C, A2: arms[1].own.A, B2: arms[1].own.B, C2: arms[1].own.C,
    gather: { value: 0 }, part: { value: 0 }, crescent: { value: 1 }, lift: { value: 0 },
  };
  const volume = new Mesh(new BoxGeometry(1.18, 1.85, 1.18).translate(0, .925, 0), new ShaderMaterial({
    ...over, side: BackSide, uniforms,
    vertexShader: `varying vec3 P; flat varying vec3 eye;
      void main(){ P=position; eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `#define RADIUS ${RADIUS}\n` + cloud,
  }));
  volume.renderOrder = 4;
  volume.frustumCulled = false;
  volume.onBeforeRender = (_, __, camera) => {
    uniforms.bodyClip.value.multiplyMatrices(camera.matrixWorldInverse, volume.matrixWorld).premultiply(camera.projectionMatrix);
  };
  body.add(volume);

  const pose = copyPose();
  const shoulder = v3(), wrist = v3(), elbow = v3(), axis = v3(), pole = v3(), way = v3(), palmN = v3(), across = v3();
  const basis = new Matrix4(), amber = v3(1, .60, .12), mint = v3(.38, 1, .74);
  const drift = v3();
  let swirl = 0, wander = 0;

  return { root, update(f) {
    const w = f.weight, wait = w['needs-you'], pass = w.approved, away = w.unbound, live = !f.reduced;
    const t = live ? f.time : 2.4;
    const key = live ? f.beat : 0, voice = live ? f.voice : .4 * w.speaking;
    const arrive = smoothstep(f.presence, 0, 1);
    mix(pose, w);
    root.visible = f.presence > .004;

    const breath = sin(t * 1.35), slow = sin(t * .53 + .8);
    swirl = live ? (swirl + f.dt * (.10 + 1.25 * w.thinking + .5 * (1 - arrive))) % (2 * pi) : .4;
    wander = live ? damp(wander, limit(Math.hypot(f.travel.x, f.travel.z)), 5, f.dt) : 0;
    drift.x = live ? damp(drift.x, -.085 * MathUtils.clamp(f.travel.x, -1, 1), 4, f.dt) : 0;
    drift.z = live ? damp(drift.z, -.085 * MathUtils.clamp(f.travel.z, -1, 1), 4, f.dt) : 0;

    u.clock.value = t;
    u.dusk.value = f.night;
    u.voice.value = voice;
    u.wait.value = wait;
    u.pass.value = pass;
    u.hush.value = w.listening;
    u.swirl.value = swirl;
    u.form.value = arrive * (1 - smoothstep(away, .06, .96));
    u.accent.value.copy(amber).lerp(mint, pass / Math.max(.001, pass + wait));
    u.drift.value.set(drift.x + .008 * slow, drift.z);
    u.twist.value = pose.twist + .030 * slow + .05 * voice * sin(t * 2.1);

    body.position.y = .004 * breath;
    body.rotation.set(pose.lean[0] + .10 * drift.z * -4 * .5, pose.turn * (1 - .25 * w.idle) + .035 * slow - .5 * (1 - arrive),
      pose.lean[2] + .006 * slow + drift.x * -.35);

    const twist = u.twist.value, look = .35 + .65 * w.listening - .2 * w.thinking;
    head.position.set(0, 1.468 + .003 * breath, -.004);
    head.rotation.set(pose.tilt[0] + f.look.pitch * look + .22 * key * pass - .035 * voice,
      pose.tilt[1] + twist * .5 + f.look.yaw * look + .035 * sin(t * .41), pose.tilt[2] + .010 * breath, 'YXZ');
    head.updateMatrix();
    bust.toBody.value.copy(head.matrix);
    uniforms.toHead.value.copy(head.matrix).invert();
    // The eyes lead the head, then rest on whoever is there.
    u.gaze.value.set(MathUtils.clamp(-head.rotation.y - body.rotation.y + f.look.yaw, -.55, .55) * (1 - .6 * w.thinking) + .30 * w.thinking,
      MathUtils.clamp(-f.look.pitch * .6, -.4, .4) - .75 * w.thinking + .1 * (head.rotation.x));
    const cycle = (t * .23 + .35) % 1;
    u.blink.value = live ? (1 - .97 * bell((cycle - .5) / .018)) * (1 - .22 * w.thinking) : 1 - .2 * w.thinking;

    moon.position.set(-.035, 1.375 - .72 * away * away + .004 * slow, -.135);
    moon.rotation.set(-.10 + .05 * slow * (1 - wait), .22 - .20 * wait, pose.moon + .055 * sin(t * .37) + .5 * (1 - arrive), 'YXZ');
    moon.scale.setScalar(1 - .16 * away);
    moon.updateMatrix();
    uniforms.toMoon.value.copy(moon.matrix).invert();
    const shown = smoothstep(arrive, .12, .75);
    limbLight.material.uniforms.reveal.value = shown;
    orbitLines.reveal.value = smoothstep(arrive, .4, 1);
    orbitLines.strength.value = 1 - .3 * w.listening + .3 * voice;
    uniforms.crescent.value = shown;
    tails.reveal.value = smoothstep(u.form.value, .72, 1);
    tails.strength.value = .92 + .25 * voice;

    for (const arm of arms) {
      const lead = arm.side > 0, place = lead ? pose.right : pose.left;
      const cs = cos(twist), sn = sin(twist);
      shoulder.set(arm.side * .140 * cs - .010 * sn, 1.366 - .008 + .003 * breath + .012 * (place[1] - 1), -arm.side * .140 * sn - .010 * cs);
      wrist.fromArray(place);
      // The offering hand keeps parting the air. The free hand answers half a beat late.
      const q = t * 1.05 - (lead ? 0 : 1.1);
      wrist.x += (lead ? .014 : .008) * sin(q) * (1 - .7 * wait) + voice * .022 * arm.side;
      wrist.y += .010 * cos(q * .9) * (1 - .6 * wait) + voice * (lead ? .035 : .018);
      wrist.z += w.thinking * .020 * sin(swirl * 2 + (lead ? 0 : pi)) + .018 * key * wait;
      if (w.thinking > .01) wrist.x += w.thinking * .026 * cos(swirl * 2 + (lead ? 0 : pi));
      way.fromArray(lead ? pose.rightWay : pose.leftWay).normalize();
      palmN.fromArray(lead ? pose.rightPalm : pose.leftPalm);
      palmN.addScaledVector(way, -palmN.dot(way)).normalize();
      across.crossVectors(way, palmN);
      basis.makeBasis(across, way, palmN);
      wrist.addScaledVector(way, -.05);
      axis.subVectors(wrist, shoulder);
      let span = axis.length();
      const upper = .284, fore = .254;
      if (span > upper + fore - .004) { wrist.copy(shoulder).addScaledVector(axis, (upper + fore - .004) / span); span = upper + fore - .004; }
      axis.normalize();
      pole.set(arm.side * .55, -1, -.50);
      pole.addScaledVector(axis, -pole.dot(axis)).normalize();
      const run = (upper * upper - fore * fore + span * span) / (2 * span);
      elbow.copy(shoulder).addScaledVector(axis, run).addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - run * run)));
      arm.own.A.value.copy(shoulder);
      arm.own.B.value.copy(elbow);
      arm.own.C.value.copy(wrist);
      arm.own.bend.value.crossVectors(axis, pole).normalize();
      arm.own.curl.value = lead ? pose.rightCurl : pose.leftCurl;
      arm.palm.position.copy(wrist);
      arm.palm.quaternion.setFromRotationMatrix(basis);
      arm.palm.updateMatrix();
      arm.surface.toBody.value.copy(arm.palm.matrix);
      if (lead) {
        u.sun.value.copy(wrist).addScaledVector(way, .072).addScaledVector(palmN, .034);
        u.sun.value.y += .060;
      }
    }
    if (w.thinking > .001) {
      // Thought gathers midway between the two palms.
      const a = arms[0].own.C.value, b = arms[1].own.C.value;
      u.sun.value.x = lerp(u.sun.value.x, (a.x + b.x) * .5, w.thinking * .8);
      u.sun.value.y = lerp(u.sun.value.y, (a.y + b.y) * .5 - .008, w.thinking * .6);
      u.sun.value.z = lerp(u.sun.value.z, (a.z + b.z) * .5 + .065, w.thinking * .8);
    }

    // The horizon sits at u.sun. The disc climbs through it.
    const height = pose.sun + .05 * sin(t * .8) * (1 - wait) + .10 * voice + .16 * key * pass;
    dawn.position.copy(u.sun.value);
    disc.position.y = -.044 + .070 * height;
    disc.scale.setScalar(.92 + .10 * pass + .05 * voice);
    halo.rotation.y = -body.rotation.y * .6;
    halo.position.y = .004 + .012 * pass;
    halo.scale.setScalar(.84 + .22 * wait + .16 * pass + .10 * voice - .34 * w.thinking);
    const lit = arrive * (1 - smoothstep(away, .2, .9));
    dawn.visible = lit > .01;
    disc.material.uniforms.level.value = lit;
    haloLines.reveal.value = lit * limit(.40 + .62 * pose.sun + .5 * wait - .3 * w.listening);
    haloLines.strength.value = lit;
    haloLines.flow.value = 1.4 + 2 * w.speaking;
    rays.power.value = lit * (.62 + .36 * limit(pose.sun) + .55 * key * pass);
    rays.rays.value = limit(pose.sun * 1.2) + .3 * voice;
    u.warmth.value = lit * (.72 + .4 * limit(pose.sun));
    uniforms.part.value = pose.part;
    uniforms.gather.value = pose.gather;
    uniforms.lift.value = pose.lift - .16 * (1 - arrive) + .006 * slow + .010 * voice;
  } };
}
