import {
  AdditiveBlending, BackSide, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, DoubleSide,
  Float32BufferAttribute, FrontSide, Group, LatheGeometry, MathUtils, Matrix4, Mesh, MeshBasicMaterial, OneFactor,
  OneMinusSrcAlphaFactor, Points, Quaternion, ShaderMaterial, SphereGeometry, TubeGeometry, Vector2,
  Vector3, Vector4, type Material, type Object3D, type Side, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow, TONE, type Candidate, type Frame } from '../kit';
import { Engraving, Hair, Shade, type Point } from './etch';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { projection } from './projection';
import { sculpt, type Bust } from './sculpt';

/** Nightingale: the night porter whose great coat is cut around a galaxy.
 * The far wall of the coat is dark. Thousands of separate stars turn in the real
 * space in front of it, seen through a thin cloth and an open, gold-edged front. */

const smooth = MathUtils.smoothstep, mix = MathUtils.lerp;
const HEART = new Vector3(0, 1.235, .012);
const REST = new Vector3(0, .62, 0);

// ---------------------------------------------------------------- the cut of the coat
// height, half width, half depth, centre depth
const COAT: Section[] = [
  [.285, .286, .222, -.018], [.36, .277, .212, -.016], [.52, .249, .188, -.011], [.70, .216, .162, -.006],
  [.86, .192, .143, -.003], [.98, .172, .124, 0], [1.07, .173, .121, .002], [1.17, .188, .127, .005],
  [1.27, .206, .130, .004], [1.345, .218, .120, -.002], [1.395, .207, .102, -.008], [1.428, .168, .086, -.012],
  [1.455, .108, .073, -.014], [1.475, .068, .062, -.013],
];
function section(y: number) {
  const last = COAT.length - 1;
  let i = 0;
  while (i < last - 1 && y > COAT[i + 1][0]) i++;
  const k = limit((y - COAT[i][0]) / (COAT[i + 1][0] - COAT[i][0]));
  return [1, 2, 3].map(n => {
    const h = COAT[i + 1][0] - COAT[i][0];
    const at = (j: number) => COAT[j][n] ?? 0;
    const slope = (j: number) => {
      const a = Math.max(0, j - 1), b = Math.min(last, j + 1);
      return (at(b) - at(a)) / (COAT[b][0] - COAT[a][0]) * h;
    };
    const p = at(i), q = at(i + 1), s = slope(i), e = slope(i + 1);
    return p + k * (s + k * (3 * (q - p) - 2 * s - e + k * (2 * (p - q) + s + e)));
  });
}
/** A point on the cloth. The skirt falls in deep, uneven folds behind the hips. */
function coatAt(a: number, y: number, off = 0, out = new Vector3()) {
  const [w, d, z] = section(y);
  const drop = limit((.96 - y) / .68);
  const fold = 1 + drop * (.044 * cos(9 * a + .5 * sin(2 * a)) + .018 * cos(17 * a + 1)) * (1 - .55 * bell(Math.sin(a / 2) / .3));
  return out.set(sin(a) * (w * fold + off), y, z + cos(a) * (d * fold + off));
}
function table(rows: number[][], y: number) {
  let i = 0;
  while (i < rows.length - 2 && y > rows[i + 1][0]) i++;
  return mix(rows[i][1], rows[i + 1][1], smooth(y, rows[i][0], rows[i + 1][0]));
}
const OPEN = [[.285, .15], [.5, .098], [.75, .043], [.95, .012], [1.045, .012], [1.2, .062], [1.34, .092], [1.43, .07], [1.475, .045]];
const front = (y: number) => Math.asin(Math.min(.96, table(OPEN, y) / section(y)[0]));

function grid(cols: number, rows: number, draw: (u: number, v: number) => Vector3, flip = false) {
  const p: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const q = draw(i / cols, j / rows);
    p.push(q.x, q.y, q.z);
    uv.push(i / cols, j / rows);
    if (i === cols || j === rows) continue;
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    if (flip) index.push(a, c, b, b, c, d); else index.push(a, b, d, a, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
function tube(points: Vector3[], radius: number, loop = false) {
  const path = new CatmullRomCurve3(points, loop);
  const length = path.getLength();
  const g = new TubeGeometry(path, Math.max(6, Math.round(length * 75)), radius, 6, loop);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * length);
  return g;
}
const trace = (n: number, draw: (t: number) => Vector3) => Array.from({ length: n + 1 }, (_, i) => draw(i / n));

// ---------------------------------------------------------------- light
const shared = () => ({
  uTop: { value: 2 }, uClock: { value: 0 }, uDusk: { value: 0 }, uVoice: { value: 0 }, uGather: { value: 1 },
  uRig: { value: new Matrix4() }, uPx: { value: 400 }, uLamp: { value: new Vector3(.3, 1.2, .3) },
  uLampTint: { value: new Color() }, uAccent: { value: new Color() }, uPulse: { value: 0 }, uTrail: { value: new Vector2() },
});

const COMMON = /* glsl */ `
  uniform float uTop, uClock, uDusk, uVoice, uGather, uPx, uPulse;
  uniform mat4 uRig;
  uniform vec3 uLamp, uLampTint, uAccent;
  uniform vec2 uTrail;
`;
/** Everything belonging to a sleeve is stored along a straight limb, then bent here. */
const PLACE = /* glsl */ `
  #ifdef LIMB
  uniform vec3 uS, uE, uW, uN;
  vec3 limbSide, limbAlong;
  vec3 place(vec3 q){
    float u = 2.*q.y - 1., r = sqrt(u*u + .035);
    float b = .5*(u + r), a = 2.*q.y - b, db = .5*(1. + u/r);
    limbAlong = normalize((uE-uS)*(1.-db) + (uW-uE)*db);
    limbSide = normalize(cross(limbAlong, uN));
    return uS + (uE-uS)*a + (uW-uE)*b + limbSide*q.x + uN*q.z;
  }
  vec3 turn(vec3 n){ return limbSide*n.x + limbAlong*n.y*.2 + uN*n.z; }
  #else
  vec3 place(vec3 q){
    float s = smoothstep(1.02, .28, q.y);
    q.x += s*s*(.011*sin(uClock*.9 + q.z*7. + q.y*3.) - uTrail.x);
    q.z += s*s*(.012*sin(uClock*.74 + q.x*8.) - uTrail.y);
    return q;
  }
  vec3 turn(vec3 n){ return n; }
  #endif
`;
const NOISE = /* glsl */ `
  float hash(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx + 31.32); return fract((p.x+p.y)*p.z); }
  float noise(vec3 p){
    vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x), f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x), f.y), f.z);
  }
  float fbm(vec3 p){ return .53*noise(p) + .29*noise(p*2.07+3.1) + .18*noise(p*4.3+7.7); }
  vec3 spin(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x+s*p.z, p.y, c*p.z-s*p.x); }
`;
const SURFACE = COMMON + PLACE + /* glsl */ `
  varying vec3 vP, vN, vEye, vQ;
  varying vec2 vUv;
  varying float vLevel;
  void main(){
    vec3 p = place(position);
    vQ = position; vP = p; vN = turn(normal); vUv = uv;
    vEye = (inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;
    vLevel = (uRig*modelMatrix*vec4(p,1.)).y;
    gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`;
const HEAD_FRAG = COMMON + NOISE + /* glsl */ `
  varying vec3 vP, vN, vEye, vQ;
  varying vec2 vUv;
  varying float vLevel;
  const vec3 GOLD = vec3(1.,.63,.24), HOT = vec3(1.,.86,.58);
  float frontier(){ return exp(-abs(uTop-vLevel)*60.); }
`;

/** The far inside wall: deep night, with clouds that lie well beyond the cloth. */
const WALL = HEAD_FRAG + /* glsl */ `
  void main(){
    if (vLevel > uTop) discard;
    vec3 d = normalize(vP - vEye);
    vec3 far = spin(vP + d*.32, -uClock*.05), mid = spin(vP + d*.1, -uClock*.1);
    float cloud = fbm(far*vec3(6.,4.4,6.)), wisp = fbm(mid*13. + cloud*2.2);
    float a = atan(vP.x, vP.z) - uClock*.1 - 5.*vP.y;
    float arm = pow(.5 + .5*cos(2.*a + (cloud-.5)*4.), 2.);
    vec3 c = mix(vec3(.0012,.002,.011), vec3(.005,.009,.046), cloud);
    c += vec3(.10,.022,.12)*pow(cloud,3.);
    c += vec3(.008,.055,.13)*pow(wisp,3.4);
    c += vec3(.62,.25,.07)*arm*pow(wisp,3.2)*(.3+.8*cloud)*mix(.45,1.,smoothstep(.75,1.1,vP.y));
    vec3 h = (vP - vec3(0.,1.235,-.09))/vec3(.13,.12,.12);
    c += vec3(.95,.44,.14)*exp(-dot(h,h))*(.1+.75*wisp)*(.62+.6*uVoice);
    vec3 l = vP - uLamp;
    c += uLampTint*exp(-dot(l,l)*9.)*.11;
    c += uAccent*uPulse*exp(-pow((vP.y-1.6+uPulse*1.2)/.13,2.))*.5;
    c += HOT*frontier()*1.2;
    float side = smoothstep(-.02,.2,vP.x);
    float a_ = mix(.97,.88,side);
    #ifdef LEG
      a_ *= smoothstep(.33,.25,vP.y); if (a_ < .04) discard;
    #endif
    gl_FragColor = vec4(c*a_, a_);
    #include <colorspace_fragment>
  }`;

/** Thin gas inside the coat, on turning surfaces with nothing between them. */
const GAS = HEAD_FRAG + /* glsl */ `
  uniform float uDepth;
  void main(){
    if (vLevel > uTop) discard;
    vec3 p = spin(vP, -uClock*(.09+.05*uDepth));
    float n = fbm(p*vec3(9.,6.,9.) + uDepth*9.);
    float a = atan(vP.x, vP.z) - uClock*.1 - 5.*vP.y;
    float arm = pow(.5 + .5*cos(2.*a + (n-.5)*5.), 3.);
    float f = abs(dot(normalize(vN), normalize(vEye-vP)));
    float m = smoothstep(.42,.86,n)*(.3+arm)*smoothstep(.05,.6,f);
    vec3 c = mix(vec3(.1,.16,.62), vec3(1.,.5,.19), smoothstep(.2,.9,arm + uDepth*.3));
    gl_FragColor = vec4(c*m*(.11+.16*uVoice)*mix(.4,1.,smoothstep(.8,1.1,vP.y))*smoothstep(1.4,1.28,vP.y), 1.);
    #include <colorspace_fragment>
  }`;

/** Cloth drawn with light: a dark sheer weave, pinstripes, and a hot turning edge. */
const CLOTH = HEAD_FRAG + /* glsl */ `
  uniform float uSatin;
  float stripe(float q, float w){ float fw = fwidth(q); float h = abs(fract(q)-.5);
    return (1.-smoothstep(w, w+fw*1.4, h))*(1.-smoothstep(.25,.6,fw)); }
  void main(){
    if (vLevel > uTop) discard;
    vec3 n = normalize(vN), v = normalize(vEye - vP);
    if (dot(n,v) < 0.) n = -n;
    float f = clamp(dot(n,v),0.,1.), rim = pow(1.-f,3.2), wide = pow(1.-f,1.4);
    vec3 l = uLamp - vP; float d2 = dot(l,l);
    float lamp = max(0.,dot(n,normalize(l))*.8+.2)/(1.+d2*26.);
    float key = pow(max(0.,dot(n,normalize(vec3(-.62,.55,.56)))),3.);
    #ifdef LIMB
      float lines = stripe(vUv.x*22., .035);
      float fade = smoothstep(.03,.22,vQ.y);
      float half_ = step(0., uS_.x);
    #else
      float lines = stripe(vUv.x*62., .035);
      float fade = 1.;
      float half_ = smoothstep(-.03,.16,vP.x);
    #endif
    // Shafts of light travel up the cloth as if he were walking past windows.
    float shaft = pow(.5+.5*sin(vP.y*4.2 - uClock*.55 + vP.x*3.), 9.);
    float alpha = mix(.52,.3,half_) + .3*rim;
    #ifdef LEG
      alpha = .84;
    #endif
    vec3 navy = mix(vec3(.0028,.0045,.02), vec3(.009,.014,.065), wide);
    vec3 c = navy*(1.+1.5*key);
    c += vec3(.02,.03,.12)*key;
    c += GOLD*lines*(.035+.13*key+.24*lamp+.24*shaft)*(1.-.35*half_);
    c += GOLD*(1.05*rim + .035*wide) + HOT*pow(1.-f,9.)*.9;
    c += uLampTint*lamp*.3;
    if (uSatin > .5) {
      float sheen = pow(.5+.5*sin(vUv.x*2.6 + vP.y*9. - uClock*.35), 3.);
      alpha = .9;
      c = mix(vec3(.0035,.005,.024), vec3(.035,.026,.075), sheen)*(.8+key) + GOLD*(.045*sheen + .6*rim + .05*key) + uLampTint*lamp*.4;
    }
    c += uAccent*uPulse*exp(-pow((vP.y-1.6+uPulse*1.2)/.1,2.))*.7;
    c += HOT*frontier()*1.4;
    #ifdef LEG
      fade = smoothstep(.33,.25,vP.y);
    #endif
    gl_FragColor = vec4(c*fade, alpha*fade);
    #include <colorspace_fragment>
  }`;

/** Gold edging. Solid along one side of him, resolving into beads of starlight on the other. */
const SEAM = HEAD_FRAG + /* glsl */ `
  uniform float uBead;
  void main(){
    if (vLevel > uTop) discard;
    float beads = max(uBead, smoothstep(.0,.12,vP.x)*step(-.5,uBead));
    float run = pow(.5+.5*sin(vUv.x*5.5 - uClock*1.15 + vP.y*3.), 12.);
    vec3 c = mix(GOLD*.86, HOT*1.2, .12 + .88*run + .3*uVoice);
    // On the far side the line dissolves into a string of stars.
    float q = vUv.x*95., id = floor(q), rnd = fract(sin(id*12.99)*4375.5);
    float pearl_ = exp(-pow((fract(q)-.5)*3.6,2.))*(.35+1.3*rnd)*(.7+.3*sin(uClock*(1.+2.*rnd)+id));
    c = mix(c, GOLD*.16 + HOT*1.7*pearl_, max(0.,beads)*.9);
    c = mix(c, uAccent*1.5, uPulse*.75);
    c += HOT*frontier();
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`;

/** Gloves, shoes, tie and brass: small finished objects in the same light. */
const SOLID = HEAD_FRAG + /* glsl */ `
  uniform vec3 uTint; uniform float uMetal;
  void main(){
    if (vLevel > uTop) discard;
    vec3 n = normalize(vN), v = normalize(vEye-vP);
    if (dot(n,v) < 0.) n = -n;
    float f = clamp(dot(n,v),0.,1.);
    float key = max(0.,dot(n,normalize(vec3(-.5,.72,.48))));
    float low = max(0.,dot(n,normalize(vec3(.8,-.1,.3))));
    float gloss = pow(max(0.,dot(reflect(-v,n),normalize(vec3(-.5,.75,.5)))), 22.);
    vec3 c = uTint*(mix(.44,.2,uMetal) + .6*key*key + .2*low + .1*f) + vec3(.01,.014,.05)*(1.-key);
    c += HOT*gloss*mix(.12,.95,uMetal) + GOLD*pow(1.-f,2.6)*.85;
    c += HOT*frontier();
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`;

const BEND = /* glsl */ `
  attribute vec2 bend; uniform float uCurl;
  varying vec3 vP, vN, vEye, vQ; varying vec2 vUv; varying float vLevel;
  void main(){
    vec3 p = position, n = normal;
    if (bend.x > 0.) {
      // Each finger rolls around a constant arc towards the palm.
      float k = uCurl*bend.y, a = k*bend.x/.07, r = .07/max(k,.001);
      float c = cos(a), s = sin(a), z = p.z;
      p.y = p.y - bend.x + r*s - z*s; p.z = r*(1.-c) + z*c;
      n = vec3(n.x, n.y*c-n.z*s, n.z*c+n.y*s);
    }
    vP = p; vN = n; vQ = p; vUv = uv;
    vEye = (inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;
    vLevel = (uRig*modelMatrix*vec4(p,1.)).y;
    gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`;

const FACE_VERTEX = COMMON + /* glsl */ `
  attribute vec3 pattern; attribute float exposure;
  varying vec3 vP, vN, vEye; varying vec2 vUv; varying float vLevel, vKind, vSky;
  void main(){
    vP = position; vN = normal; vUv = uv; vKind = pattern.x; vSky = exposure;
    vEye = (inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;
    vLevel = (uRig*modelMatrix*vec4(position,1.)).y;
    gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`;
/** A living face in lamplight. Its far side falls away into the same night as the coat. */
const FACE = COMMON + NOISE + /* glsl */ `
  uniform vec3 uGlow; uniform vec2 uGaze; uniform float uBlink;
  varying vec3 vP, vN, vEye; varying vec2 vUv; varying float vLevel, vKind, vSky;
  void main(){
    if (vLevel > uTop) discard;
    vec3 n = normalize(vN), v = normalize(vEye-vP), p = vP*1000.;
    if (dot(n,v) < 0.) n = -n;
    float f = clamp(dot(n,v),0.,1.);
    float open = .5 + .5*smoothstep(.2,.95,vSky);
    vec3 L = normalize(uGlow - vP);
    float lamp = max(0., dot(n,L)*.78+.22);
    float key = max(0., dot(n,normalize(vec3(-.5,.55,.68)))*.85+.15);
    float under = max(0., dot(n,normalize(vec3(-.8,.1,-.35))));
    float lit = clamp(lamp*lamp*.62 + key*key*.72, 0., 1.2);
    vec3 dusk = vec3(.018,.014,.062), umber = vec3(.17,.056,.026), honey = vec3(.46,.204,.129), cream = vec3(.81,.553,.408);
    vec3 skin = mix(dusk, umber, smoothstep(.03,.34,lit));
    skin = mix(skin, honey, smoothstep(.16,.62,lit));
    skin = mix(skin, cream, smoothstep(.5,1.05,lit)*.8);
    skin *= mix(.62,1.04,open);
    skin += vec3(.16,.025,.01)*(exp(-pow((abs(p.x)-42.)/16.,2.)-pow((p.y-104.)/15.,2.)))*lit*step(0.,p.z);
    skin += vec3(.13,.02,.015)*exp(-pow(p.x/20.,2.)-pow((p.y-70.)/5.5,2.))*step(30.,p.z);
    skin += uLampTint*lamp*lamp*.05;
    // Fine star grain appears only where the light has left the face.
    vec3 g = p/2.7, id = floor(g); float r = hash(id);
    float s = step(.93,r)*exp(-dot(fract(g)-.5,fract(g)-.5)*16.)*(1.-smoothstep(.12,.36,lit))*(1.-smoothstep(.35,.9,fwidth(g.y)));
    skin += vec3(.7,.75,1.)*s*(.55+.45*sin(uClock*1.4+r*400.));
    vec3 rim = vec3(1.,.66,.27)*pow(1.-f,3.1)*1.15 + vec3(.25,.33,.9)*under*pow(1.-f,1.6)*.6;
    vec3 c = skin + rim;
    if (vKind > .5 && vKind < 1.5) {
      float strand = vUv.x*13. + .5*sin(vUv.y*7.);
      float fibre = .5+.5*sin(strand*6.283);
      float gloss = pow(max(0.,dot(n,normalize(vec3(-.35,.86,.38)))),5.);
      vec3 silver = mix(vec3(.055,.065,.13), vec3(.68,.7,.8), clamp(.14+.62*key+.5*gloss,0.,1.));
      c = silver*(.62+.38*fibre)*mix(.55,1.05,open) + vec3(1.,.9,.74)*gloss*.32 + uLampTint*lamp*.26 + rim*.8;
    }
    if (vKind > 2.5 && vKind < 3.5) c = skin*vec3(.6,.5,.47);
    if (vKind > 5.5) {
      vec2 e = vec2(vUv.x-.5-uGaze.x*.16, (vUv.y-.47-uGaze.y*.3)*.24);
      float d = length(e);
      vec3 ball = mix(vec3(.42,.3,.24), vec3(.98,.86,.7), smoothstep(.5,.1,abs(vUv.x-.5)))*(.42+.62*lit);
      vec3 iris = mix(vec3(.5,.24,.07), vec3(.1,.035,.02), smoothstep(.06,.165,d));
      ball = mix(iris*(.8+.8*lit), ball, smoothstep(.15,.18,d));
      ball = mix(vec3(.015,.008,.012), ball, smoothstep(.055,.078,d));
      ball *= 1.-.55*smoothstep(.62,1.,vUv.y);
      vec2 h = e - vec2(.055,.035);
      ball += vec3(1.,.9,.72)*exp(-dot(h,h)*1500.)*1.1;
      c = mix(ball, skin*.8, smoothstep(1.-uBlink*1.15, 1.03-uBlink*1.15, vUv.y));
    }
    c += vec3(1.,.8,.5)*exp(-abs(uTop-vLevel)*60.);
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`;

// ---------------------------------------------------------------- stars
/** Every point is a separate star with its own depth, size, temperature and orbit. */
const STAR_VERTEX = COMMON + PLACE + /* glsl */ `
  attribute vec3 shape, disc; attribute vec4 trait;
  uniform vec3 uHand; uniform float uWrap, uFlow, uSwell; uniform mat3 uTilt;
  varying vec3 vC; varying float vI, vSpike;
  void main(){
    float seed = trait.z, kind = trait.w;
    vec3 p; float gain = 1.;
    #ifdef LIMB
      p = place(vec3(position.x, mod(position.y + uClock*.018, .97), position.z));
      gain = smoothstep(0.,.12,position.y);
    #elif defined(STREAM)
      // A spiral arm leaves his palm, passes behind him and becomes his other side.
      float s = fract(position.x + uFlow*(.75+.5*seed));
      gain = smoothstep(0.,.05,s)*(1.-smoothstep(.9,1.,s))*mix(.05,1.,smoothstep(0.,.8,uWrap));
      float k = s*uWrap, bow = sin(3.14159*k);
      float a0 = atan(uHand.x, uHand.z), r0 = length(uHand.xz);
      float a = a0 - 4.15*k;
      float r = mix(r0, .225, smoothstep(.62,1.,k)) + .07*bow;
      float y = mix(uHand.y, 1.42, k*k) - .56*bow*bow;
      float w = .012 + .092*pow(bow,.7) + uSwell;
      float turn_ = uClock*.4 + seed*6.283;
      vec2 loose = mat2(cos(turn_),-sin(turn_),sin(turn_),cos(turn_))*shape.xy;
      r = min(r + loose.x*w, .575);
      p = vec3(sin(a)*r, y + loose.y*w*1.25, cos(a)*r);
    #else
      if (kind < .5) {
        float a = position.x + uClock*.1;
        p = vec3(sin(a)*position.y*shape.x, position.z + .006*sin(uClock*.5+seed*40.), shape.z + cos(a)*position.y*shape.y);
        gain = mix(.5, 1., smoothstep(.75,1.08,position.z));
      } else {
        float a = position.x + uClock*.3;
        p = vec3(0.,1.235,.012) + uTilt*vec3(sin(a)*position.y, position.z, cos(a)*position.y);
        gain = 1. + .9*uVoice;
      }
      p = place(p);
    #endif
    // Gather and release: the same stars rest as a small level galaxy around the lamp.
    float g = smoothstep(seed*.45, seed*.45+.55, uGather);
    float da = disc.x + uClock*(.16+.05/(disc.y+.12)) ;
    vec3 rest = vec3(sin(da)*disc.y, .60 + disc.z + (.12*sin(da)-.5*cos(da))*disc.y, cos(da)*disc.y);
    gain *= mix(.34, 1., g);
    float whirl = (1.-g)*2.6, c = cos(whirl), sn = sin(whirl);
    p = vec3(c*p.x+sn*p.z, p.y, c*p.z-sn*p.x);
    p = mix(rest, p, g);
    vec4 q = modelViewMatrix*vec4(p,1.);
    gl_Position = projectionMatrix*q;
    float twinkle = .72 + .28*sin(uClock*(.7+2.3*seed) + seed*90.);
    float px = trait.x*length(modelViewMatrix[0].xyz)*projectionMatrix[1][1]*uPx/-q.z;
    vI = gain*twinkle*min(1., px*px/6.25);
    vSpike = step(.0195, trait.x);
    gl_PointSize = max(px, 2.5);
    float t = trait.y;
    vC = t < .3 ? mix(vec3(.42,.58,1.),vec3(.78,.88,1.),t/.3)
      : t < .62 ? mix(vec3(1.,.95,.85),vec3(1.,.8,.48),(t-.3)/.32)
      : mix(vec3(1.,.66,.26),vec3(1.,.42,.3),(t-.62)/.38);
    #ifdef STREAM
      vC = mix(vC, uAccent, clamp(uPulse*3.,0.,.9));
    #endif
    vec3 l = p-uLamp; vC += uLampTint*exp(-dot(l,l)*18.)*.5;
    if (vI < .004) gl_Position = vec4(2.,2.,2.,1.);
  }`;
const STAR = /* glsl */ `
  varying vec3 vC; varying float vI, vSpike;
  void main(){
    vec2 q = gl_PointCoord*2.-1.; float d = dot(q,q);
    if (d > 1.) discard;
    float edge = (1.-d)*(1.-d);
    float core = exp(-d*mix(5.,95.,vSpike)), halo = exp(-d*9.)*.2*vSpike;
    float spike = (exp(-abs(q.x)*38.)*exp(-abs(q.y)*3.6)+exp(-abs(q.y)*38.)*exp(-abs(q.x)*3.6))*.75*vSpike;
    float i = (core+halo+spike)*edge*vI;
    vec3 c = mix(vC, vec3(1.,.97,.9), clamp(core*.55,0.,1.))*i*1.35;
    gl_FragColor = vec4(.74*c, clamp(i*.8,0.,1.));
    #include <colorspace_fragment>
  }`;

/** The dust lane beneath the spiral arm gives it a body in full daylight. */
const LANE_VERTEX = COMMON + /* glsl */ `
  uniform vec3 uHand; uniform float uWrap, uSwell; varying vec2 vUv; varying vec3 vP;
  void main(){
    float k = uv.x*uWrap, bow = sin(3.14159*k);
    float a = atan(uHand.x,uHand.z) - 4.15*k;
    float r = mix(length(uHand.xz), .225, smoothstep(.62,1.,k)) + .07*bow;
    float y = mix(uHand.y,1.42,k*k) - .56*bow*bow;
    float w = .012 + .1*pow(bow,.7) + uSwell*.6, v = uv.y*2.-1.;
    r = min(r + v*w*.62, .575); y += v*w*1.1;
    vUv = uv; vP = vec3(sin(a)*r, y, cos(a)*r);
    gl_Position = projectionMatrix*modelViewMatrix*vec4(vP,1.);
  }`;
const LANE = COMMON + NOISE + /* glsl */ `
  uniform float uShow, uFlow; varying vec2 vUv; varying vec3 vP;
  void main(){
    float v = vUv.y*2.-1.;
    float n = fbm(vec3(vUv.x*15.-uFlow*13., v*2.1, uClock*.05)), m = fbm(vec3(vUv.x*34.-uFlow*30., v*5., 3.));
    float a = exp(-v*v*4.2)*smoothstep(.0,.06,vUv.x)*(1.-smoothstep(.84,1.,vUv.x))*smoothstep(.16,.62,n);
    vec3 c = mix(vec3(.02,.035,.17), vec3(.18,.08,.3), n);
    c += vec3(1.,.5,.17)*pow(m,2.2)*exp(-v*v*13.)*1.5;
    c = mix(c, uAccent*(.2+m), clamp(uPulse,0.,.6));
    a *= uShow*.74;
    gl_FragColor = vec4(c*a, a);
    #include <colorspace_fragment>
  }`;

function random(seed: number) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

class Sky {
  private at: number[] = []; private shape: number[] = []; private disc: number[] = []; private trait: number[] = [];
  constructor(private readonly r: () => number) {}
  gauss() { return (this.r() + this.r() + this.r() - 1.5) * 1.15; }
  star(at: number[], shape: number[], kind: number, warmth: number, scale = 1) {
    const { r } = this;
    // Many faint, some clear, a very few brilliant.
    const m = r();
    const size = (m > .986 ? .026 + .026 * r() : m > .87 ? .0085 + .006 * r() : .0034 + .0036 * r()) * scale;
    const rad = .07 + .44 * r() ** 1.05;
    const angle = 2.3 * Math.log(rad * 9) + (r() < .5 ? 0 : pi) + this.gauss() * .75;
    this.at.push(...at); this.shape.push(...shape);
    this.disc.push(angle, rad, this.gauss() * (.012 + .05 * bell(rad / .12)));
    this.trait.push(size, limit(warmth + .34 * (r() - .5)), r(), kind);
  }
  points(material: ShaderMaterial) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.at, 3));
    g.setAttribute('shape', new Float32BufferAttribute(this.shape, 3));
    g.setAttribute('disc', new Float32BufferAttribute(this.disc, 3));
    g.setAttribute('trait', new Float32BufferAttribute(this.trait, 4));
    const p = new Points(g, material);
    p.frustumCulled = false;
    p.renderOrder = 4;
    return p;
  }
}

// ---------------------------------------------------------------- the head
/** Long silver hair combed back from a high forehead, full brows and a trimmed moustache. */
function silver(pen: Engraving, b: Bust) {
  const over = (x: number, q: number, lift = 0): Point => {
    const r = Math.sqrt(1 - x * x);
    const wave = 13 * bell((q - .95) / .42) * (1 - .4 * x * x);
    const px = x * (81 + lift), py = 148 + r * sin(q) * (97 + lift + wave), pz = -20 + r * cos(q) * (98 + lift + wave * .4);
    // Comb over the real skull, so the temples stay full.
    const sk = b.skull(Math.atan2(px / 78, (pz + 20) / 98), Math.max(60, Math.min(b.height - 1, py)));
    const have = Math.hypot(px, pz + 20) + .01, want = Math.hypot(sk[0], sk[2] + 20) + 4.5 + lift;
    const k = Math.max(1, want / have);
    return [px * k, py, -20 + (pz + 20) * k];
  };
  const root = (x: number) => .53 + .16 * bell((Math.abs(x) - .55) / .2) - .25 * limit((Math.abs(x) - .72) / .2);
  pen.patch(Hair, 48, 40, (u, v) => {
    const x = (u * 2 - 1) * .985;
    return over(x, mix(root(x), 4.08, v), -1);
  }, 1);
  for (let i = 0; i < 45; i++) {
    const x = (i / 44 * 2 - 1) * .965, w = 4.1 + 1.3 * sin(i * 2.4);
    const path: Point[] = [];
    for (let j = 0; j <= 9; j++) {
      const t = j / 9;
      path.push(over(limit(.5 + .5 * (x * (1 - .13 * t) + .035 * sin(t * 5 + i))) * 2 - 1, mix(root(x) - .03, 4.02 + .08 * sin(i * 3.1), t), 1.4 + 1.6 * sin(i * 1.7)));
    }
    pen.stroke(Hair, path, w, 3.4, .38, [0, 0, 1], 1, 24);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      pen.stroke(Hair, [[s * (b.width - 1), 156 - 5 * t, 18 - 13 * t], [s * (b.width + 1.5), 138 - 5 * t, 17 - 13 * t], [s * (b.width - .5), 117 + 9 * t, 16 - 12 * t]], 3.4, 2.2, .5, [s, 0, 0]);
    }
    // Brows: short overlapping hairs, lifted at the outside in a kind arch.
    for (let i = 0; i < 17; i++) {
      const t = i / 16, x = 13 + 39 * t, y = 150.5 + 7.5 * sin(pi * (.12 + .74 * t)) - 5 * t * t;
      pen.stroke(Hair, [b.surface(s * x, y - 2.8, .6), b.surface(s * (x + 4), y + 1.2, 3.3 - t), b.surface(s * (x + 9), y + 2 - 4.2 * t, 1.4)],
        2.3 - .6 * t, 1.9, .5, [0, 0, 1], 1, 8);
    }
    for (let i = 0; i < 22; i++) {
      const t = i / 21, x = 1.5 + 21 * t, tip = 72 + 4.5 * t * t + 1.2 * sin(i * 2.7);
      pen.stroke(Hair, [b.surface(s * x, 90 - 5.5 * t, .6), b.surface(s * (x + 3.4), 84 - 5 * t, 5.4 - 2 * t), b.surface(s * (x + 8), 77 - 3.5 * t, 5 - 2 * t), b.surface(s * (x + 13 - 3 * t), tip, 1.8)],
        2 - .5 * t, 1.8, .42, [0, 0, 1], 1, 12);
    }
    // The marks of a long and mostly amused life.
    const line = (w: number, ...p: [number, number][]) => pen.stroke(Shade, p.map(([x, y]) => b.surface(s * x, y, .22)), w, w * .5, .7);
    line(.42, [54, 134], [60, 137], [65, 141]);
    line(.36, [55, 130], [61, 129.5], [66, 130]);
    line(.45, [54, 126], [59, 122.5], [63, 119]);
    line(.55, [20, 101], [27, 92], [32, 80]);
    line(.6, [22.5, 71.5], [26.5, 74], [29, 78.5]);
    line(.45, [21, 122], [30, 118.5], [40, 120]);
  }
  for (const y of [174, 185]) pen.stroke(Shade, [-32, -16, 0, 16, 32].map(x => b.surface(x, y + 2.4 * cos(x * .09), .1)), .4, .25, .7);
}

// ---------------------------------------------------------------- hands
function glove(side: number) {
  const parts: BufferGeometry[] = [];
  const add = (g: BufferGeometry, x = 0, y = 0, tilt = 0, curl = 0) => {
    const p = g.getAttribute('position'), n = p.count, bend: number[] = [];
    for (let i = 0; i < n; i++) bend.push(curl ? Math.max(0, p.getY(i)) : 0, curl);
    g.setAttribute('bend', new Float32BufferAttribute(bend, 2));
    if (tilt) g.rotateZ(tilt);
    g.translate(x, y, 0);
    parts.push(g);
  };
  add(cut([[-.03, .024, .02], [-.012, .025, .018], [.012, .031, .0165], [.045, .041, .0155], [.074, .042, .0135], [.092, .037, .0105], [.1, .025, .006], [.102, 0, 0]],
    (p, a) => { p.z += .004 * bell((p.x + side * .02) / .018) * Math.max(0, cos(a)); }, 24, 3));
  [.066, .076, .071, .056].forEach((l, i) => {
    const x = (i - 1.5) * .0205 * side;
    add(cut([[-.012, .0088, .0088], [l * .3, .0092, .009], [l * .48, .0088, .0085], [l * .8, .0078, .0074], [l * .95, .0055, .005], [l, 0, 0]], undefined, 12, 3),
      x, .092 - .1 * Math.abs(x) * Number(i > 1), 0, .85 + .1 * i);
  });
  const thumb = cut([[-.012, .014, .013], [.02, .0122, .0115], [.042, .0098, .0095], [.058, .0085, .008], [.067, .005, .005], [.069, 0, 0]], undefined, 12, 3);
  add(thumb, -side * .03, .024, side * .78, .55);
  return mergeGeometries(parts);
}

export function create(): Candidate {
  const root = new Group(), figure = new Group(), body = new Group(), head = new Group(), lamp = new Group();
  root.add(figure, lamp);
  figure.add(body);
  body.add(head);
  const u = shared();
  const r = random(1851);
  const make = (vertexShader: string, fragmentShader: string, uniforms = {}, side: Side = FrontSide, limb = false, kind: 'solid' | 'veil' | 'add' = 'solid', depthWrite = kind === 'solid') =>
    new ShaderMaterial({
      vertexShader, fragmentShader, side, defines: limb ? { LIMB: 1 } : {}, uniforms: { ...u, ...uniforms }, depthWrite,
      transparent: kind !== 'solid',
      ...(kind === 'add' ? { blending: AdditiveBlending } : kind === 'veil' ? { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } : {}),
    });
  const place = (parent: Object3D, g: BufferGeometry, m: Material, order = 0) => {
    const mesh = new Mesh(g, m);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  const wall = make(SURFACE, WALL, {}, BackSide, false, 'veil', true);
  const cloth = make(SURFACE, CLOTH, { uSatin: { value: 0 } }, FrontSide, false, 'veil');
  const satin = make(SURFACE, CLOTH, { uSatin: { value: 1 } }, DoubleSide, false, 'veil', true);
  const seam = make(SURFACE, SEAM, { uBead: { value: 0 } });
  const thread = make(SURFACE, SEAM, { uBead: { value: -1 } });
  const solid = (tint: number, metal: number, curl?: { value: number }) =>
    make(curl ? COMMON + BEND : SURFACE, SOLID, { uTint: { value: new Color(tint) }, uMetal: { value: metal }, ...(curl && { uCurl: curl }) }, DoubleSide);
  const brass = solid(0xe0a452, 1), pearl = solid(0xf6e4cc, .25), patent = solid(0x141a3c, 1);

  // --- coat
  const Y0 = COAT[0][0], Y1 = 1.47;
  place(body, grid(84, 42, (a, v) => coatAt(a * 2 * pi, mix(Y0, Y1, v), -.003)), wall, 1);
  place(body, grid(92, 48, (a, v) => {
    const y = mix(Y0, Y1, v), o = front(y);
    return coatAt(o + a * (2 * pi - 2 * o), y);
  }), cloth, 5);
  for (const depth of [.38, .7]) {
    place(body, grid(36, 24, (a, v) => {
      const y = mix(.3, 1.41, v), [w, d, z] = section(y);
      return new Vector3(sin(a * 2 * pi) * w * depth, y, z + cos(a * 2 * pi) * d * depth);
    }), make(SURFACE, GAS, { uDepth: { value: depth } }, DoubleSide, false, 'add'), 3);
  }
  const edges: BufferGeometry[] = [], fine: BufferGeometry[] = [], studs: BufferGeometry[] = [];
  const lapels: BufferGeometry[] = [];
  const outer = (v: number) => .016 + .092 * v ** .82 + .02 * bell((v - .8) / .09);
  for (const s of [-1, 1]) {
    // Front edge, from the bottom button to the hem and all the way round to the vent.
    edges.push(tube(trace(26, t => { const y = mix(1.045, Y0, t); return coatAt(s * front(y), y, .003); }), .0026));
    edges.push(tube(trace(60, t => coatAt(s * mix(front(Y0), pi, t), Y0, .002)), .0026));
    // A deep peaked lapel rolls clear of the chest, with a clean return at the notch.
    const roll = (q: number, v: number) => {
      const top = 1.405 - .052 * q - .03 * bell((q - .5) / .2);
      const y = mix(1.04, top, v), o = front(y);
      const wide = outer(v) / section(y)[0];
      return coatAt(s * (o + q * wide), y + .03 * q * smooth(v, .72, .95), .004 + .013 * sin(pi * Math.min(1, q * .8 + .1)) * smooth(v, 0, .25));
    };
    lapels.push(grid(12, 36, roll, s < 0));
    edges.push(tube([...trace(24, v => roll(0, v)), ...trace(5, q => roll(.12 + .88 * q, 1)), ...trace(24, v => roll(1, .97 - .97 * v))], .0025));
    // Collar, turned up against the night.
    const stand = (q: number, v: number) => {
      const a = mix(.62, pi, q), up = .5 - .5 * cos(a), rad = .079 + .022 * v + .012 * v * v;
      return new Vector3(s * sin(a) * rad * 1.06, 1.418 + .035 * up + v * (.045 + .045 * up), -.016 + cos(a) * (rad + .006));
    };
    lapels.push(grid(24, 8, stand, s < 0));
    edges.push(tube([...trace(6, v => stand(0, v)), ...trace(24, q => stand(.03 + .97 * q, 1))], .0024));
    // Shoulder, side and pocket seams.
    fine.push(tube(trace(12, t => coatAt(s * mix(1.2, 1.5, t), mix(1.462, 1.36, t), .002)), .0013));
    fine.push(tube(trace(24, t => coatAt(s * (2.35 + .12 * sin(pi * t)), mix(1.36, .29, t), .002)), .0011));
    edges.push(tube(trace(10, t => coatAt(s * mix(.62, 1.22, t), .865 + .022 * t, .005)), .0022));
    edges.push(tube(trace(14, t => coatAt(s * mix(1.45, pi, t), .985, .005)), .0024));
    for (const y of [1.0, .9, .8]) {
      const g = new SphereGeometry(.0105, 14, 8);
      g.scale(1, 1, .5);
      const a = .36 + (1 - y) * .16, p = coatAt(s * a, y, .006);
      g.rotateY(s * a);
      g.translate(p.x, p.y, p.z);
      studs.push(g);
    }
  }
  fine.push(tube(trace(16, t => coatAt(pi, mix(.98, Y0, t), .003)), .0018));
  place(body, mergeGeometries(lapels), satin, 6);
  place(body, mergeGeometries(edges), seam);
  place(body, mergeGeometries(fine), thread);
  place(body, mergeGeometries(studs), brass);

  // --- evening dress at the throat
  place(body, cut([[1.44, .05, .05, -.012], [1.5, .05, .05, -.01], [1.555, .049, .047, -.006], [1.58, .04, .04, 0]], (p, a) => { p.z += .004 * bell((Math.abs(Math.atan2(sin(a), cos(a))) - .45) / .25); }, 36, 4), solid(0xb06a3e, .05));
  const wing = (a: number, v: number) => {
    const n = Math.abs(a / pi), rad = .0535 + .003 * v + .012 * v * v * bell((n - .13) / .1);
    return new Vector3(sin(a) * rad * 1.03, 1.443 - .012 * bell(n / .2) + v * (.052 + .022 * n - .012 * bell(n / .12)), -.01 + cos(a) * (rad + .003));
  };
  const throat = .16;
  place(body, grid(60, 8, (q, v) => { const a = mix(throat, 2 * pi - throat, q); return wing(a > pi ? a - 2 * pi : a, v); }), pearl);
  place(body, tube(trace(60, q => { const a = mix(throat, 2 * pi - throat, q); return wing(a > pi ? a - 2 * pi : a, 1); }), .0012), thread);
  const bow: BufferGeometry[] = [];
  for (const s of [-1, 1]) bow.push(grid(12, 10, (q, v) => {
    const h = .008 + .015 * smooth(q, 0, .75), a = v * 2 * pi;
    return new Vector3(s * (.004 + .044 * q), 1.472 + h * cos(a), .062 - .014 * q + (.0055 + .003 * sin(q * pi)) * sin(a) + .0015 * cos(q * 9));
  }));
  const knot = new SphereGeometry(.0085, 12, 8);
  knot.scale(.9, 1.2, .8); knot.translate(0, 1.472, .067);
  bow.push(knot);
  place(body, mergeGeometries(bow), brass);

  // --- shoes and the ends of the trousers
  const legWall = make(SURFACE, WALL, {}, BackSide, false, 'veil', true), legCloth = make(SURFACE, CLOTH, { uSatin: { value: 0 } }, FrontSide, false, 'veil');
  legWall.defines.LEG = legCloth.defines.LEG = 1;
  const legs = [-1, 1].map(s => {
    const leg = new Group();
    figure.add(leg);
    const shin = cut([[.075, .047, .062, -.004], [.1, .046, .06, -.004], [.24, .05, .06, -.006], [.42, .056, .066, -.004]], (p, a) => { p.z += .004 * bell(sin(a) / .15); }, 32, 4);
    place(leg, shin, legWall, 1); place(leg, shin, legCloth, 5);
    place(leg, tube(trace(8, t => new Vector3(0, mix(.31, .08, t), .0605)), .0014), thread);
    place(leg, tube(Array.from({ length: 20 }, (_, i) => new Vector3(sin(i * pi / 10) * .048, .076, -.004 + cos(i * pi / 10) * .063)), .0016, true), seam);
    place(leg, cut([[0, 0, 0, .036], [.003, .042, .118, .042], [.014, .046, .126, .043], [.03, .045, .121, .041], [.05, .043, .096, .018], [.075, .039, .062, -.006], [.1, .036, .05, -.008], [.102, 0, 0, -.008]],
      (p, a) => { p.x *= 1 + .13 * cos(a); }, 36, 4), patent);
    leg.position.x = s * .095;
    leg.rotation.y = s * .16;
    return leg;
  });

  // --- head
  const pen = new Engraving(), bust = sculpt('concourse', pen);
  silver(pen, bust);
  const plate = new Group();
  pen.mount(plate, projection('slice', .02), 0, false);
  const gaze = new Vector2(), blink = { value: 0 }, glowAt = new Vector3(.3, 0, .3);
  place(head, (plate.children[0] as Mesh).geometry, make(FACE_VERTEX, FACE, { uGlow: { value: glowAt }, uGaze: { value: gaze }, uBlink: blink }, DoubleSide));
  head.position.set(0, 1.488, -.006);
  head.scale.setScalar(1.045);

  // --- sleeves
  const LIMB = .56;
  const sleeveR = (t: number) => table([[-.07, .02], [-.02, .058], [.1, .072], [.5, .063], [.85, .056], [1, .061]], t);
  const arms = [-1, 1].map(s => {
    const bone = { uS: { value: new Vector3(s * .166, 1.345, -.008) }, uE: { value: new Vector3() }, uW: { value: new Vector3() }, uN: { value: new Vector3(1, 0, 0) }, uTilt: { value: null } };
    const bones = { uS: bone.uS, uE: bone.uE, uW: bone.uW, uN: bone.uN };
    const g = grid(24, 32, (a, v) => {
      const t = mix(-.07, 1, v), rad = sleeveR(t) * (1 + .035 * bell((t - .52) / .16) * sin(t * 95 + 3 * cos(a * 2 * pi)));
      return new Vector3(sin(a * 2 * pi) * rad, t, cos(a * 2 * pi) * rad);
    });
    const n = g.getAttribute('normal'), p = g.getAttribute('position');
    for (let i = 0; i < n.count; i++) { const l = Math.hypot(p.getX(i), p.getZ(i)); n.setXYZ(i, p.getX(i) / l, 0, p.getZ(i) / l); }
    place(body, g, make(SURFACE, WALL, bones, BackSide, true, 'veil', true), 1);
    const veil = make(SURFACE, CLOTH.replace('uS_.x', s + '.'), { ...bones, uSatin: { value: 0 } }, FrontSide, true, 'veil');
    place(body, g, veil, 5);
    const ring = (t: number, w: number) => tube(Array.from({ length: 24 }, (_, i) =>
      new Vector3(sin(i * pi / 12) * (sleeveR(t) + .002), t * LIMB, cos(i * pi / 12) * (sleeveR(t) + .002))), w, true).scale(1, 1 / LIMB, 1);
    const line = (a: number, from: number, to: number, w: number) => tube(trace(20, v => {
      const t = mix(from, to, v), rad = sleeveR(t) + .002;
      return new Vector3(sin(a) * rad, t * LIMB, cos(a) * rad);
    }), w).scale(1, 1 / LIMB, 1);
    place(body, mergeGeometries([ring(1, .0032), ring(.86, .002)]), make(SURFACE, SEAM, { ...bones, uBead: { value: s > 0 ? 1 : 0 } }, FrontSide, true));
    place(body, mergeGeometries([line(1.2, .1, .86, .0012), line(-1.9, .1, .86, .0012)]), make(SURFACE, SEAM, { ...bones, uBead: { value: s > 0 ? 1 : -1 } }, FrontSide, true));
    const sky = new Sky(r);
    for (let i = 0; i < 900; i++) {
      const t = r() * .97, a = r() * 2 * pi, rad = Math.sqrt(r()) * .05;
      sky.star([sin(a) * rad, t, cos(a) * rad], [0, 0, 0], 0, .25 + .35 * r(), .9);
    }
    body.add(sky.points(make(STAR_VERTEX, STAR, bones, FrontSide, true, 'veil')));
    const hand = new Group(), curl = { value: .5 };
    body.add(hand);
    place(hand, glove(s), solid(0xffecd4, .2, curl));
    return { bone, hand, curl, side: s, wrist: new Vector3() };
  });

  // --- the galaxy inside him
  const tilt = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(.3, .62, .72).normalize());
  const m4 = new Matrix4().makeRotationFromQuaternion(tilt);
  const uTilt = { value: [0, 1, 2, 4, 5, 6, 8, 9, 10].map(i => m4.elements[i]) };
  const inside = new Sky(r);
  for (let i = 0; i < 7600;) {
    const y = mix(.3, 1.43, r()), [w, d, z] = section(y);
    if (r() > w * d / .062 + .22) continue;
    const rad = Math.sqrt(r()) * .91;
    const swirl = r() < .66;
    const a = swirl ? 5 * y - 1.1 * Math.log(rad + .15) + (r() < .5 ? 0 : pi) + inside.gauss() * .95 : r() * 2 * pi;
    inside.star([a, rad, y], [w, d, z], 0, (swirl ? .52 : .2) + .2 * bell((y - 1.24) / .16));
    i++;
  }
  for (let i = 0; i < 1500; i++) {
    const rad = .1 * r() ** .8;
    const a = 1.75 * Math.log(rad * 30 + .15) + (r() < .5 ? 0 : pi) + inside.gauss() * .62;
    inside.star([a, rad, inside.gauss() * (.003 + .02 * bell(rad / .025))], [0, 0, 0], 1, .78 - 5.6 * rad, .8);
  }
  body.add(inside.points(make(STAR_VERTEX, STAR, { uTilt }, FrontSide, false, 'veil')));
  const core = glow(0xffb765, .3, .6);
  core.position.copy(HEART);
  core.renderOrder = 4;
  body.add(core);

  // --- the arm of stars
  const palm = new Vector3(-.4, 1.1, .3), wrap = { value: 1 }, flow = { value: 0 }, swell = { value: 0 }, show = { value: 1 };
  const trail = { uHand: { value: palm }, uWrap: wrap, uFlow: flow, uSwell: swell };
  const sky = new Sky(r);
  for (let i = 0; i < 5200; i++) sky.star([r(), 0, 0], [sky.gauss(), sky.gauss(), 0], 0, .2 + .62 * r(), 1.12);
  const starry = make(STAR_VERTEX, STAR, trail, FrontSide, false, 'veil');
  starry.defines.STREAM = 1;
  body.add(sky.points(starry));
  const lane = place(body, grid(120, 8, (a, b) => new Vector3(a, b, 0)), make(LANE_VERTEX, LANE, { ...trail, uShow: show }, DoubleSide, false, 'veil'), 2);

  // --- one star to hold when he needs an answer
  const gift = new Group();
  const giftGlow = glow(TONE.amber, .42, 1), giftCore = glow(TONE.lightHot, .1, 1);
  const points: number[] = [];
  for (let i = 0; i < 16; i++) { const a = i * pi / 8, q = i % 4 === 0 ? .066 : i % 2 === 0 ? .026 : .013; points.push(sin(a) * q, cos(a) * q); }
  const flare = grid(16, 2, (q, v) => {
    const i = Math.round(q * 16) % 16, k = v === .5 ? 1 : 0;
    return new Vector3(points[i * 2] * k, points[i * 2 + 1] * k, v === 0 ? .009 : v === 1 ? -.009 : 0);
  });
  place(gift, flare, new MeshBasicMaterial({ color: 0xffc04d, side: DoubleSide, toneMapped: false }));
  gift.add(giftGlow, giftCore);
  gift.traverse(o => { o.renderOrder = 8; });
  body.add(gift);

  // --- the bird he draws while he thinks, a nightingale made of eleven stars
  const birdAt: [number, number, number][] = [[-.128, .062, 0], [-.066, .092, .004], [-.03, .068, .006], [.018, .032, .008], [.156, .066, 0], [.15, .034, 0], [.052, -.018, .004], [-.004, -.054, .008], [-.06, -.03, .01], [-.076, .066, .012], [.098, .004, .022]];
  const curve = (...p: number[][]) => new CatmullRomCurve3(p.map(([x, y, z = 0]) => new Vector3(x, y, z)), false, 'centripetal').getPoints(30);
  // One unbroken line around the bird, then its folded wing and two small feet.
  const birdLines = [
    curve([-.128, .062], [-.1, .078], [-.066, .092, .004], [-.03, .068, .006], [.018, .032, .008], [.075, .024], [.156, .066]),
    curve([.156, .066], [.15, .034]),
    curve([.15, .034], [.1, .0], [.052, -.018, .004], [-.004, -.054, .008], [-.06, -.03, .01], [-.084, .018, .006], [-.094, .056], [-.128, .062]),
    curve([-.036, .026, .016], [-.014, -.018, .024], [.04, -.012, .026], [.098, .004, .022], [.05, .02, .02], [.008, .034, .012]),
    curve([.002, -.053], [-.002, -.084], [-.02, -.09]), curve([.018, -.046], [.016, -.082], [-.002, -.09]),
  ];
  const draw = { value: 0 }, birdTint = { value: new Color() };
  const bird = new Group();
  const strokes = birdLines.map((path, i) => {
    const g = tube(path, .0024);
    const q = g.getAttribute('uv'), end = q.getX(q.count - 1) || 1;
    for (let j = 0; j < q.count; j++) q.setXY(j, (i + q.getX(j) / end) / birdLines.length, 0);
    return g;
  });
  const pen2 = new ShaderMaterial({
    uniforms: { uDraw: draw, uTint: birdTint, uClock: u.uClock },
    vertexShader: `uniform float uClock; varying float vS; void main(){ vS = uv.x; vec3 p = position; float w = smoothstep(.04,.16,p.x); p.y += w*.007*sin(uClock*1.7); gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform float uDraw; uniform vec3 uTint; varying float vS; void main(){ if (vS > uDraw) discard; gl_FragColor = vec4(uTint*(1.35+2.*exp(-(uDraw-vS)*26.)), 1.);
      #include <colorspace_fragment>
    }`,
  });
  place(bird, mergeGeometries(strokes), pen2);
  const birdStars = birdAt.map(p => { const g = glow(TONE.lightHot, .036, 1); g.position.set(...p); bird.add(g); return g; });
  body.add(bird);

  // --- the bedside light that never goes out
  const stand = new LatheGeometry([[0, 0], [.043, 0], [.045, .005], [.041, .011], [.018, .017], [.009, .028], [.0068, .05], [.012, .062], [.0068, .074], [.0055, .13], [0, .132]].map(([x, y]) => new Vector2(x, y)), 36);
  const free = { ...u, uTop: { value: 9 } };
  const lampBrass = brass.clone(); lampBrass.uniforms = { ...brass.uniforms, ...free };
  place(lamp, stand, lampBrass);
  const shadeTint = { value: new Color() };
  const shade = grid(96, 14, (a, v) => {
    const rad = mix(.078, .042, v ** .8) * (1 + .028 * cos(a * 2 * pi * 24));
    return new Vector3(sin(a * 2 * pi) * rad, .118 + .088 * v, cos(a * 2 * pi) * rad);
  });
  place(lamp, shade, new ShaderMaterial({
    side: DoubleSide, uniforms: { uTint: shadeTint },
    vertexShader: `varying vec2 vUv; varying vec3 vN, vE; void main(){ vUv = uv; vec4 p = modelViewMatrix*vec4(position,1.); vN = normalMatrix*normal; vE = -p.xyz; gl_Position = projectionMatrix*p; }`,
    fragmentShader: `uniform vec3 uTint; varying vec2 vUv; varying vec3 vN, vE; void main(){
      float f = abs(dot(normalize(vN),normalize(vE)));
      float pleat = .5+.5*cos(vUv.x*6.28318*24.);
      float bulb = exp(-pow((vUv.y-.36)/.36,2.))*(.35+.65*f*f);
      vec3 c = uTint*(.42+.22*pleat+.62*bulb) + vec3(1.,.9,.7)*bulb*.42;
      c = mix(c, uTint*1.25+.12, smoothstep(.04,.0,vUv.y)+smoothstep(.95,1.,vUv.y));
      gl_FragColor = vec4(c,1.);
      #include <colorspace_fragment>
    }`,
  }));
  const pool = place(lamp, new LatheGeometry([new Vector2(.07, .118), new Vector2(.15, -.05)], 40), new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTint: shadeTint },
    vertexShader: `varying float vY; varying vec3 vN, vE; void main(){ vY = (position.y+.05)/.168; vec4 p = modelViewMatrix*vec4(position,1.); vN = normalMatrix*normal; vE = -p.xyz; gl_Position = projectionMatrix*p; }`,
    fragmentShader: `uniform vec3 uTint; varying float vY; varying vec3 vN, vE; void main(){ float f = abs(dot(normalize(vN),normalize(vE))); gl_FragColor = vec4(uTint*vY*vY*f*f*.2,1.);
      #include <colorspace_fragment>
    }`,
  }), 7);
  const lampGlow = glow(TONE.light, .62, .5), bulb = glow(TONE.lightHot, .2, .6);
  lampGlow.position.y = bulb.position.y = .15;
  lamp.add(lampGlow, bulb);

  // Resolve pixel size and the reveal plane at the moment of drawing.
  const viewport = new Vector4();
  const before = (renderer: WebGLRenderer) => {
    u.uRig.value.copy(root.matrixWorld).invert();
    renderer.getCurrentViewport(viewport);
    u.uPx.value = viewport.w * .5;
  };
  root.traverse(o => { if (o instanceof Mesh || o instanceof Points) o.onBeforeRender = before as typeof o.onBeforeRender; });

  // ---------------------------------------------------------------- performance
  type Pose = [wrist: number[], fingers: number[], palm: number[], curl: number];
  const offer: Record<string, Pose> = {
    idle: [[-.335, 1.075, .19], [-.6, .16, .75], [.12, 1, .12], .42],
    listening: [[-.165, 1.487, .012], [.22, .97, .03], [.5, -.05, .86], .62],
    thinking: [[-.085, 1.372, .165], [.42, .86, -.18], [.1, .25, -1], 1.15],
    speaking: [[-.375, 1.235, .16], [-.52, .6, .56], [.35, .62, .7], .26],
    'needs-you': [[-.315, 1.2, .24], [-.22, .1, .97], [0, 1, -.1], .42],
    approved: [[-.115, 1.245, .163], [.96, .27, -.02], [0, .05, -1], .2],
    unbound: [[-.3, .9, .15], [-.3, -.7, .5], [.2, .6, .6], .4],
  };
  const carry: Record<string, Pose> = {
    idle: [[.3, 1.03, .19], [.5, 0, .87], [0, 1, 0], .5],
    listening: [[.3, 1.15, .2], [.35, .02, .93], [0, 1, 0], .5],
    thinking: [[.3, 1.06, .2], [.45, 0, .89], [0, 1, 0], .5],
    speaking: [[.31, 1.01, .17], [.6, 0, .8], [0, 1, 0], .5],
    'needs-you': [[.29, 1.12, .22], [.4, 0, .9], [0, 1, 0], .5],
    approved: [[.31, 1.0, .17], [.55, 0, .84], [0, 1, 0], .5],
    unbound: [[.26, .95, .15], [.4, 0, .9], [0, 1, 0], .5],
  };
  const d = new Vector3(), pole = new Vector3(), f3 = new Vector3(), p3 = new Vector3(), x3 = new Vector3(), basis = new Matrix4();
  const turnBack = new Quaternion(), light = new Color(), amber = new Color(TONE.amber), mint = new Color(TONE.mint), gold = new Color(0xffa548), held = new Vector3();
  function reach(a: typeof arms[number], poses: Record<string, Pose>, f: Frame, dx: number, dy: number, dz: number) {
    const w = a.wrist.set(0, 0, 0);
    f3.set(0, 0, 0); p3.set(0, 0, 0);
    let curl = 0;
    for (const key in poses) {
      const k = f.weight[key as keyof Frame['weight']], q = poses[key];
      w.x += k * q[0][0]; w.y += k * q[0][1]; w.z += k * q[0][2];
      f3.x += k * q[1][0]; f3.y += k * q[1][1]; f3.z += k * q[1][2];
      p3.x += k * q[2][0]; p3.y += k * q[2][1]; p3.z += k * q[2][2];
      curl += k * q[3];
    }
    w.x += dx; w.y += dy; w.z += dz;
    const S = a.bone.uS.value, E = a.bone.uE.value, up = .292, low = .272;
    d.subVectors(w, S);
    let l = d.length();
    d.multiplyScalar(1 / l);
    if (l > .555) { l = .555; w.copy(S).addScaledVector(d, l); }
    pole.set(a.side * (.85 - .35 * f.weight.listening * Number(a.side < 0)), -1, -.45 + 1.5 * f.weight.listening * Number(a.side < 0));
    pole.addScaledVector(d, -pole.dot(d)).normalize();
    const along = (up * up - low * low + l * l) / (2 * l);
    E.copy(S).addScaledVector(d, along).addScaledVector(pole, Math.sqrt(Math.max(0, up * up - along * along)));
    a.bone.uW.value.copy(w);
    a.bone.uN.value.crossVectors(d, pole).normalize();
    a.hand.position.copy(w);
    f3.normalize();
    p3.addScaledVector(f3, -p3.dot(f3)).normalize();
    x3.crossVectors(f3, p3);
    a.hand.quaternion.setFromRotationMatrix(basis.makeBasis(x3, f3, p3));
    a.curl.value = curl;
    // Leave the hand where the centre of the palm can carry something.
    held.copy(w).addScaledVector(f3, .068).addScaledVector(p3, .017);
  }

  let walk = 0, speed = 0, sinceThought = 0;
  return { root, update(f) {
    const w = f.weight, live = !f.reduced, t = live ? f.time : 4;
    const need = w['needs-you'], away = w.unbound;
    const voice = live ? f.voice : .45 * w.speaking;
    const beat = live ? f.beat : 0;
    const present = smooth(f.presence, 0, 1) * (1 - smooth(away, .12, .985));
    root.visible = f.presence > .001;
    body.visible = figure.visible = root.visible;
    u.uClock.value = t;
    u.uDusk.value = f.night;
    u.uVoice.value = voice;
    u.uGather.value = present;
    u.uTop.value = smooth(present, .28, 1) * 1.95 - .02;
    const solidNow = present > .3;
    head.visible = u.uTop.value > 1.45;
    legs.forEach(l => { l.visible = solidNow; });

    light.copy(gold).lerp(amber, need * .5).lerp(mint, w.approved * .82);
    u.uLampTint.value.copy(light);
    shadeTint.value.copy(light);
    u.uAccent.value.copy(amber).lerp(mint, limit(w.approved * 1.5));
    u.uPulse.value = Math.max(w.approved * (live ? .22 + .78 * beat : .5), need * (.13 + .05 * sin(t * 2.4)));

    // Weight, breath and travel.
    const moving = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.7) : 0;
    speed = f.dt > 0 && live ? MathUtils.damp(speed, moving, 9, f.dt) : moving;
    walk += speed * f.dt * 6.6;
    const breath = sin(t * 1.35), step = sin(walk) * speed;
    const calm = present;
    u.uTrail.value.set(live ? f.travel.x * .09 : 0, live ? f.travel.z * .09 : 0);
    figure.rotation.y = -.05 + .03 * sin(t * .41) + .3 * w.listening * f.look.yaw + .12 * need - .1 * w.thinking + (live ? .4 * f.travel.x : 0);
    body.position.y = .003 * breath + .007 * Math.abs(step) - .006 * beat * w.approved;
    body.rotation.set((.045 * w.listening + .035 * need + .03 * w.approved + .035 * beat * w.approved) * calm,
      .025 * breath + .05 * w.speaking * sin(t * 1.7), (-.014 + .008 * sin(t * .67) - .025 * w.listening + .02 * w.thinking) * calm);
    legs.forEach((l, i) => {
      const s = i ? 1 : -1, stride = s * step;
      l.position.set(s * .095, .035 * Math.max(0, cos(walk) * s) * speed, .012 + s * -.016 + .085 * stride);
    });

    // Hands: the offering arm keeps moving slowly, like someone smoothing a bedspread.
    const idle = w.idle, talk = w.speaking;
    reach(arms[0], offer, f, -.012 * idle * sin(t * .8) - .018 * talk * sin(t * 2.1) + .01 * w.thinking * sin(t * 1.1),
      .024 * idle * sin(t * .62) + .05 * talk * (voice - .3) + .018 * need * sin(t * 1.9) + .005 * breath,
      .012 * idle * cos(t * .8) - .06 * step);
    palm.copy(held);
    gift.position.copy(held); gift.position.y += .098 + .012 * sin(t * 1.9);
    gift.rotation.y = .5 * sin(t * .9);
    gift.scale.setScalar(Math.max(.0001, need * (1 + .06 * sin(t * 2.4)) * smooth(present, .6, 1)));
    gift.visible = need > .02;
    reach(arms[1], carry, f, 0, .008 * sin(t * .9) + .004 * breath + .012 * talk * voice, .05 * step);

    // He is still there as one warm light when everything else has gone.
    const carried = smooth(present, .5, 1);
    body.updateMatrix(); figure.updateMatrix();
    held.applyMatrix4(body.matrix).applyMatrix4(figure.matrix);
    lamp.position.copy(REST); lamp.position.y += -.12 + .012 * sin(t * .8);
    lamp.position.lerp(held, carried);
    const span = Math.hypot(lamp.position.x, lamp.position.z);
    if (span > .435) {
      lamp.position.x *= .435/span;
      lamp.position.z *= .435/span;
    }
    lamp.scale.setScalar(Math.max(.001, smooth(f.presence, 0, .16)) * (1 + .28 * (1 - carried)));
    const steady = .92 + .05 * sin(t * 2.3) * sin(t * 1.1);
    (lampGlow.material).opacity = (.34 + .16 * f.night + .12 * voice + .2 * beat) * steady;
    lampGlow.material.color.copy(light); bulb.material.color.copy(light).lerp(new Color(1, 1, 1), .45);
    bulb.material.opacity = .5 * steady;
    pool.visible = true;
    u.uLamp.value.copy(arms[1].wrist); u.uLamp.value.y += .17; u.uLamp.value.z += .08; u.uLamp.value.x += .04;

    // Stars: how far they travel is how much of himself he is giving away.
    flow.value = t * .035 + 0;
    wrap.value = Math.max(.02, idle + .5 * w.listening + .8 * w.thinking + talk + .1 * need + 1 * w.approved + away);
    swell.value = .022 * talk * voice + .018 * need + .012 * w.approved * beat;
    show.value = smooth(present, .72, 1) * (idle + .5 * w.listening + .7 * w.thinking + talk + .25 * need + .9 * w.approved);
    lane.visible = show.value > .01;
    core.material.opacity = (.34 + .06 * sin(t * 1.1) + .35 * voice + .2 * beat) * smooth(present, .6, 1);
    core.scale.setScalar(.24 + .06 * voice);

    // The bird is drawn stroke by stroke, then left to breathe.
    sinceThought = w.thinking > .3 || w.approved > .3 ? sinceThought + (live ? f.dt : 9) : 0;
    const seen = limit(w.thinking * 1.4 + w.approved * 1.4) * smooth(present, .7, 1);
    draw.value = w.approved > .3 ? 1.01 : 1.01 * limit(sinceThought / 1.9);
    bird.visible = seen > .02;
    bird.position.copy(arms[1].wrist); bird.position.x += .07; bird.position.z += .03;
    bird.position.y += .36 + .008 * sin(t * 1.3) + .03 * w.approved * beat;
    bird.rotation.y = .12 * sin(t * .7) + .1;
    bird.scale.setScalar(Math.max(.001, seen));
    birdTint.value.copy(gold).lerp(mint, limit(w.approved * 1.4));
    birdStars.forEach((s, i) => {
      s.material.color.copy(birdTint.value).lerp(new Color(1, 1, 1), .35);
      s.material.opacity = smooth(draw.value * 11 - i, 0, 1) * (.8 + .2 * sin(t * 2 + i * 2));
    });

    // Attention is carried by the eyes first and the head a little later.
    const heed = .25 * idle + .85 * w.listening + .7 * talk + .75 * need + .4 * w.approved;
    const yaw = f.look.yaw * heed - .2 * idle + .05 * sin(t * .37) * idle + .34 * w.thinking - .06 * need;
    head.rotation.set(.03 + f.look.pitch * heed * .8 + .05 * w.listening + .0 * w.thinking + .1 * w.approved + .22 * beat * w.approved - .03 * voice + .012 * sin(t * .5),
      yaw, .02 * sin(t * .43) + .11 * w.listening - .05 * w.thinking + .04 * need, 'YXZ');
    gaze.set(limit(.5 + .5 * (f.look.yaw * .8 - .15 * yaw)) * 2 - 1, -f.look.pitch * .5);
    const wink = live ? bell(((t + 1.1) % 4.7 - .12) / .07) : 0;
    blink.value = Math.max(wink, .3 * w.approved);
    glowAt.copy(u.uLamp.value).sub(head.position).applyQuaternion(turnBack.copy(head.quaternion).invert());
  } };
}
