import {
  BackSide, BufferAttribute, CircleGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Group,
  InstancedBufferAttribute, InstancedBufferGeometry, LatheGeometry, Matrix4, Mesh, PlaneGeometry,
  ShaderMaterial, SplineCurve, TorusGeometry, Vector2, Vector3, Vector4, type IUniform,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

/**
 * A coat of wet ink with nobody in it, lit from inside, standing under a wide disc that the
 * rain breaks on. It carries its own night with it: fog, towers and signs, seen through the
 * downpour as if the cylinder it stands in were a window.
 */

const { PI, sin, cos, min, max, hypot, tanh, exp } = Math;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Repeatable noise for build-time scatter. */
const hash = (n: number) => {
  const x = sin(n * 127.1 + 3.7) * 43758.5453;
  return x - Math.floor(x);
};

const BRIM = 0.455;

function limitRadius(p: Vector3, radius: number) {
  const r = hypot(p.x, p.z);
  if (r > radius) {
    p.x *= radius / r;
    p.z *= radius / r;
  }
}

// A billboard can turn any corner towards the wall, floor or ceiling.
function haloSize(center: Vector3, size: number) {
  return max(0.001, min(size, 1.41 * min(center.y, 1.849 - center.y, 0.599 - hypot(center.x, center.z))));
}
/** The counter-light: Sirium's violet, taken further into neon. */
const VIOLET = new Color(TONE.violet).offsetHSL(-0.085, 0.3, 0.09);

type Act = Exclude<Mood, 'idle' | 'unbound'>;
const ACTS: readonly Act[] = ['listening', 'thinking', 'speaking', 'needs-you', 'approved'];

// ── Shared shader code ──────────────────────────────────────────────────────────────────
const NOISE = /* glsl */ `
  float square(float n){ return n*n; }
  float h1(float n){ return fract(sin(n*127.1+3.7)*43758.5453); }
  float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float vn(vec2 p){
    vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);
  }`;

// The coat is one function of an angle and a height. Its normals come from the function too,
// so wind, stride and collapse all light correctly.
const BOUNDS = /* glsl */ `
  vec3 bounded(vec3 p){
    p.xz*=.597/max(.597,length(p.xz));
    p.y=clamp(p.y,.009,1.847);
    return p;
  }`;
const TAILOR = /* glsl */ `
  ${BOUNDS}
  attribute vec3 cut; // around, along, part: 0 coat, 1 lamp sleeve, 2 palm sleeve, 3 cape
  uniform vec3 lean, arm[6];
  uniform vec2 wind;
  uniform float clock, twist, sink, open, flare, stride, gale;
  float square(float n){ return n*n; }
  float bump(float a,float b,float x){ return smoothstep(a,b,x); }
  float gapAt(float v){
    float g=.035+.26*pow(1.-bump(.0,.60,v),1.5)+.09*bump(.66,.80,v)-.095*bump(.82,.90,v)+.10*bump(.93,1.,v);
    return g*(1.-.96*sink)+open*(.17*(1.-bump(.0,.9,v))+.24*bump(.35,.85,v)*(1.-bump(.85,.97,v)));
  }
  vec3 coat(float u,float v){
    float y=mix(.075,1.485,v);
    float g=gapAt(v), th=mix(g,6.2831853-g,u); // 0 faces the front
    float front=.5+.5*cos(th), s=sin(th);
    // Hem, knee, a high nipped waist, chest, shoulder, throat, then a collar that opens like a calyx.
    float a=mix(.235,.172,bump(0.,.46,v)); a=mix(a,.134,bump(.40,.66,v));
    a=mix(a,.166,bump(.64,.80,v)); a=mix(a,.088,bump(.84,.925,v)); a=mix(a,.116,bump(.92,.975,v)); a=mix(a,.104,bump(.975,1.,v));
    float b=mix(.215,.150,bump(0.,.46,v)); b=mix(b,.108,bump(.40,.66,v));
    b=mix(b,.118,bump(.64,.78,v)); b=mix(b,.082,bump(.84,.925,v)); b=mix(b,.118,bump(.92,.975,v)); b=mix(b,.106,bump(.975,1.,v));
    float low=1.-bump(.05,.62,v), fly=low*low;
    float fold=.020*cos(th*6.+.8+v*2.)+.011*cos(th*4.+2.);
    fold+=gale*.026*sin(th*3.+v*13.-clock*11.)+(.004+.012*length(wind))*sin(th*2.+v*9.-clock*3.1);
    float k=1.+low*(fold/.2)+flare*.40*fly*(.7+.3*cos(th*6.+.8));
    // The tails are longer behind, the collar taller behind and cut to two points in front.
    y-=.055*(1.-front)*fly*(1.-sink);
    y+=bump(.88,1.,v)*(.040*(1.-front)-.062*pow(front,1.6));
    vec3 p=vec3(s*a*k,y,cos(th)*b*k-.012*bump(.5,.8,v));
    float knee=exp(-square((y-.52)/.26))*front;
    p.z+=knee*(.018+.085*max(0.,stride*s*2.2)+.03*abs(stride));
    p.x+=.018*(1.-bump(.0,.7,v)); // weight on one hip
    // Fallen: the empty coat spreads on the floor in soft radial folds.
    float heap=mix(.47,.05,pow(clamp(v,0.,1.),.85))*(1.+.10*(1.-v)*cos(th*5.+1.)+.05*(1.-v)*cos(th*9.+v*9.));
    vec3 q=vec3(s*heap,.014+.21*pow(clamp(v,0.,1.),.7)+(1.-v)*v*.09*cos(th*9.+v*8.),cos(th)*heap);
    p=mix(p,q,sink);
    float c=cos(twist*bump(.35,.8,v)), d=sin(twist*bump(.35,.8,v));
    p.xz=mat2(c,-d,d,c)*p.xz;
    p.xz+=lean.xz*pow(clamp(y/1.4,0.,1.2),1.6)*(1.-sink);
    p.y+=lean.y*bump(.2,.8,v)*(1.-sink);
    p.xz+=wind*fly*(1.+.22*sin(th*2.-clock*7.+v*6.))*(1.-sink);
    p.y+=length(wind)*.42*fly*max(0.,dot(normalize(p.xz+.0001),normalize(wind+.0001)));
    return p;
  }
  vec3 sleeve(float u,float v,int i){
    vec3 A=arm[i], C=arm[i+2], B=arm[i+1];
    // Round off the elbow between two straight lengths. Stop just short of the wrist.
    float t=mix(-.025,.94,v), h=clamp(2.*t-.5,0.,1.);
    vec3 p=mix(A,B,min(1.,2.*t))+max(0.,2.*t-1.)*(C-B);
    float roundOff=max(0.,.25-abs(t-.5));
    p+=roundOff*roundOff*(A+C-2.*B);
    vec3 d=normalize(mix(B-A,C-B,h)+vec3(0.,1.e-6,0.));
    vec3 side=normalize(cross(d,vec3(i==0?-.3:.3,.2,-1.))+1.e-6), up=cross(side,d);
    float th=u*6.2831853, r=mix(.060,.044,bump(0.,.5,v)); r=mix(r,.059,bump(.52,1.,v));
    r*=1.+.10*sin(v*30.+th*1.)*exp(-square((v-.5)/.17))+.05*cos(th*3.+v*4.);
    r*=smoothstep(-.12,.13,v)*(1.-.9*sink);
    vec3 q=p+(side*cos(th)+up*sin(th))*r;
    // Cloth hangs: the cuff is heavy and drops away from the wrist.
    float under=max(0.,-dot(normalize(q-p+1e-5),vec3(0.,1.,0.)));
    q.y-=under*(.038*bump(.3,1.,v)+.012*gale*sin(clock*13.+v*8.))*(1.-sink);
    q.xz+=wind*.22*under*bump(.3,1.,v);
    return q;
  }
  // A storm cape over the shoulders. Whichever arm rises lifts its side of the cloth.
  vec3 cape(float u,float v){
    float g=mix(.30,.17,v), th=mix(g,6.2831853-g,u), s=sin(th), front=.5+.5*cos(th), low=clamp(1.-v,0.,1.);
    float a=mix(.222,.176,bump(0.,.62,v)); a=mix(a,.094,bump(.55,1.,v));
    float b=mix(.182,.138,bump(0.,.62,v)); b=mix(b,.090,bump(.55,1.,v));
    float k=1.+low*(.05*cos(th*6.+2.)+.025*sin(th*3.+v*8.-clock*2.6)*(1.+3.*length(wind)))+gale*low*.07*sin(th*3.-clock*12.+v*6.)+flare*.12*low;
    // An arcade in section, longer at the back. The raised bays expose the moving sleeves.
    float bay=pow(abs(s),3.);
    float y=mix(1.032,1.375,1.-pow(low,1.25)) + low*low*(.105*bay-.102*(1.-front)+.022*cos(th*4.));
    vec3 p=vec3(s*a*k,y,cos(th)*b*k-.008);
    int i=s<0.?0:3; vec3 home=vec3(s<0.?-.262:.245,1.10,-.04), d=arm[i+1]-home;
    float hold=pow(abs(s),1.5)*pow(low,.8);
    p+=d*vec3(.62,.52,.66)*hold; p.y+=.025*hold*bump(0.,.07,length(d));
    float c=cos(twist),e=sin(twist); p.xz=mat2(c,-e,e,c)*p.xz;
    p.xz+=lean.xz*pow(y/1.4,1.6)*(1.-hold*.5); p.y+=lean.y; p.xz+=wind*.30*low*low;
    vec3 q=vec3(s*.2*low,.06,cos(th)*.2*low);
    return mix(p,q,sink);
  }
  vec3 shape(vec2 c,float part){
    return bounded(part<.5?coat(c.x,c.y):part>2.5?cape(c.x,c.y):sleeve(c.x,c.y,part<1.5?0:3));
  }`;

const coatVertex = /* glsl */ `
  ${TAILOR}
  varying vec3 at, nrm, view, wnrm; varying vec3 vc; varying float edge;
  void main(){
    vec2 e=vec2(.005,.0);
    vec3 p=shape(cut.xy,cut.z);
    vec3 du=shape(cut.xy+e.xy,cut.z)-shape(cut.xy-e.xy,cut.z);
    vec3 dv=shape(cut.xy+e.yx,cut.z)-shape(cut.xy-e.yx,cut.z);
    vec3 n=normalize(cross(du,dv)+1e-9);
    if(cut.z>.5&&cut.z<2.5) n=-n;
    at=p; vc=cut; wnrm=n; nrm=normalMatrix*n;
    edge=cut.z<.5||cut.z>2.5?min(cut.x,1.-cut.x)*6.28*max(.06,length(p.xz-lean.xz)):1.;
    vec4 m=modelViewMatrix*vec4(p,1.); view=-m.xyz;
    gl_Position=projectionMatrix*m;
  }`;

// Noir lighting, worked out in the viewer's frame: gold from one side, violet from the other,
// tall signs mirrored in anything wet.
const WET = /* glsl */ `
  uniform vec3 gold, cool, ink;
  vec3 neon(vec3 N,vec3 V){
    vec3 R=reflect(-V,N);
    float a=atan(R.x,-R.z+.0001), up=smoothstep(-.75,.1,R.y)*(1.-smoothstep(.35,.95,R.y));
    vec3 c=gold*1.5*exp(-square((a-1.15)/.10))+gold*.45*exp(-square((a-1.6)/.09));
    c+=cool*1.7*exp(-square((a+1.25)/.13))+cool*.7*exp(-square((a+1.75)/.05));
    c+=gold*.30*exp(-square((a-2.5)/.09))+cool*.35*exp(-square((a+2.6)/.12));
    return c*up;
  }
  vec3 rims(vec3 N,vec3 V){
    float f=max(0.,1.-abs(dot(N,V)));
    float r=pow(f,3.2);
    return gold*1.55*r*smoothstep(-.15,.75,N.x)+cool*1.75*r*smoothstep(-.15,.75,-N.x)+gold*.35*r*smoothstep(.2,1.,N.y);
  }`;

const APPEAR = /* glsl */ `
  uniform float presence;
  // It is poured in from the top, one thread of rain at a time.
  float poured(vec3 p){
    float col=floor(atan(p.x,p.z+.000001)*17.);
    float line=1.95-2.15*presence-.34*h1(col)*(1.-presence);
    return p.y-line;
  }`;

const coatFragment = /* glsl */ `
  varying vec3 at, nrm, view, wnrm; varying vec3 vc; varying float edge;
  uniform float clock, flow, night, heart, sink, wet, clear;
  uniform vec3 lamp, lampTint, offer, lean;
  uniform vec2 lampPower;
  ${NOISE}${WET}${APPEAR}
  void main(){
    float pour=poured(at); if(pour<0.) discard;
    vec3 V=normalize(view), N=normalize(nrm+1.e-8);
    bool body=vc.z<.5||vc.z>2.5, inside=!gl_FrontFacing;
    if(dot(N,V)<0.) N=-N;
    // Water running down the cloth: beads on wandering threads.
    float cells=body?34.:11.;
    float u=vc.x*cells+.18*sin(at.y*15.+vc.x*17.);
    float id=floor(u), x=fract(u)-.5, rate=.35+.65*h1(id+vc.z*71.);
    float drop=fract(at.y*(1.6+1.4*h1(id+9.))+flow*rate+h1(id+4.));
    float thread=exp(-x*x*120.)*step(.45,h1(id+20.));
    float run=thread*(exp(-drop*14.)+.05)*wet;
    N=normalize(N+vec3(x*thread*.9,.0,0.)*wet);
    vec3 c=ink*(.55+.45*wnrm.y)+vec3(.012,.013,.020)*(1.-.5*night);
    // The wet cloth catches two broad softboxes, broken up by falling water.
    vec3 R=reflect(-V,N);
    vec2 light=vec2(dot(R,vec3(.91,.12,-.395)),dot(R,vec3(-.94,.18,-.29)));
    vec2 sheen=exp((light-1.)*vec2(12.,22.));
    c+=(gold*.75*sheen.x+cool*1.45*sheen.y)*(.4+.44*vn(vec2(at.y*5.,vc.x*14.)));
    c+=cool*.05*max(0.,-N.x);
    c+=rims(N,V)*.73;
    c+=gold*run*(.55+.7*pow(max(0.,1.-abs(dot(N,V))),1.5));
    // Light falling from the disc on the shoulders, and from the lamp and the drop.
    c+=gold*.34*smoothstep(.25,1.,wnrm.y)*smoothstep(1.05,1.4,at.y);
    vec3 L=lamp-at; float q=dot(L,L);
    c+=lampTint*lampPower.x*max(0.,.25+.75*dot(wnrm,L*inversesqrt(q+1.e-8)))*.013/(q+.012);
    L=offer-at; q=dot(L,L);
    c+=lampTint*lampPower.y*max(0.,.25+.75*dot(wnrm,L*inversesqrt(q+1.e-8)))*.016/(q+.012);
    if(body){
      // Gold piping along the opening and the hem.
      float w=max(1.e-5,fwidth(edge));
      c+=gold*1.15*(1.-smoothstep(.004,.004+w*1.3,edge))*(1.-sink);
      // The back is worth following: an oculus on the cape, and one lit seam down to the hem.
      float bx=(vc.x-.5)*(vc.z<.5?.95:1.05);
      if(vc.z>2.5){
        float rr=length(vec2(bx,at.y-1.225-lean.y));
        c+=gold*1.2*(exp(-square((rr-.052)/.0034))+.7*exp(-square((rr-.036)/.0016))+.9*(1.-smoothstep(.009,.012,rr)))*(1.-sink);
        c+=gold*1.1*exp(-square(bx/.0022))*step(at.y,1.173+lean.y)*(1.-sink);
      } else c+=gold*exp(-square(bx/.0022))*step(at.y,1.2)*(.55+.8*exp(-square(fract(at.y*.8+clock*.16)-.5)*50.))*(1.-sink);
      float seam=vc.z<.5?.004:.013;
      c+=gold*.78*exp(-square((vc.y-.012)/seam));
      if(vc.z>2.5){
        float dial=pow(max(0.,cos(vc.x*452.38934)),6.);
        c+=gold*(.55*exp(-square((vc.y-.088)/.009))+
          .75*dial*smoothstep(.025,.042,vc.y)*(1.-smoothstep(.059,.073,vc.y)));
      }
    }
    if(!body){
      float cuff=smoothstep(.939,.951,vc.y)*(1.-smoothstep(.968,.98,vc.y));
      c+=gold*(.72*cuff+.46*smoothstep(.986,1.,vc.y));
    }
    if(inside){
      float y=at.y;
      float glow=vc.z<.5?(exp(-square((y-1.10)/.30))+.26*exp(-square((y-.42)/.40)))*(1.-.93*smoothstep(1.24,1.38,y)):.035+.12*smoothstep(.9,1.,vc.y);
      float pleat=vc.z>.5?1.:.91+.09*cos(vc.x*55.);
      float falling=vc.z>.5?1.:.8+.4*vn(vec2(vc.x*60.,y*5.+flow*1.6));
      c=mix(ink,mix(vec3(1.,.70,.40),vec3(.8,1.,1.),clear)*gold*mix(.7,1.3,glow)*pleat*falling*glow,heart);
      c+=gold*.45*pow(glow,4.)*heart*step(vc.z,.5);
      if(!body){
        float lip=smoothstep(.77,.998,vc.y);
        c=ink+gold*lip*(.08+.12*abs(wnrm.y)+.36*smoothstep(.98,1.,vc.y));
        c+=lampTint*lampPower.y*lip*.16*step(1.5,vc.z);
      }
    }
    c+=gold*1.4*exp(-pour*26.)*(1.-presence);
    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
  }`;

function garment(): BufferGeometry {
  const position: number[] = [], cut: number[] = [], index: number[] = [];
  const sheet = (part: number, nu: number, nv: number) => {
    const base = position.length / 3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        position.push(0, 0, 0);
        cut.push(i / nu, j / nv, part);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i, b = a + nu + 1;
        if (part === 1 || part === 2) index.push(a, b, a + 1, a + 1, b, b + 1);
        else index.push(a, a + 1, b, a + 1, b + 1, b);
      }
  };
  sheet(0, 100, 80);
  sheet(1, 24, 32);
  sheet(2, 24, 32);
  sheet(3, 104, 26);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('cut', new BufferAttribute(new Float32Array(cut), 3));
  g.setIndex(index);
  return g;
}

/** A tube that follows a smooth line and tapers, closed at the tip. */
function limb(points: Vector3[], radius: (t: number) => number, flat = 1): BufferGeometry {
  const RINGS = 22, SIDES = 14, curve = new CatmullRomCurve3(points), across = new Vector3(), up = new Vector3(), p = new Vector3(), d = new Vector3();
  const position: number[] = [], index: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    curve.getPoint(t, p);
    curve.getTangent(t, d);
    across.set(1, 0, 0).addScaledVector(d, -d.x).normalize();
    up.crossVectors(across, d);
    const r = radius(t) * Math.sqrt(max(0.0004, 1 - max(0, (t - 0.9) / 0.1) ** 2));
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * PI * 2, x = cos(a) * r, y = sin(a) * r * flat;
      position.push(p.x + across.x * x + up.x * y, p.y + across.y * x + up.y * y, p.z + across.z * x + up.z * y);
      if (i < RINGS) {
        const q = i * SIDES + k, n = i * SIDES + ((k + 1) % SIDES);
        index.push(q, q + SIDES, n, n, q + SIDES, n + SIDES);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A long porcelain hand, sculpted in one gesture. +Y runs along the fingers, +Z is the palm. */
function hand(side: number, curl: number): BufferGeometry {
  const at = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const parts = [
    // Wrist and palm are one swelling form.
    limb([at(0, -0.085, 0), at(0, -0.03, 0), at(0, 0.02, 0.001), at(0, 0.056, 0.001), at(0, 0.08, 0)], (t) =>
      0.0185 + 0.0185 * smooth(0.3, 0.72, t) - 0.006 * smooth(0.8, 1, t), 0.52),
  ];
  const finger = (x: number, y: number, z: number, length: number, r: number, splay: number, bend: number, first = 0) => {
    const p = at(x, y, z), path = [p.clone()];
    let a = first;
    for (let i = 0; i < 6; i++) {
      p.add(at(sin(splay) * 1, cos(splay) * cos(a), sin(a)).multiplyScalar(length / 6));
      path.push(p.clone());
      a += (bend * 2.1) / 6;
    }
    parts.push(limb(path, (t) => r * (1.08 - 0.42 * t + 0.05 * sin(t * PI * 3))));
  };
  [-1.5, -0.5, 0.5, 1.5].forEach((n, i) => {
    const o = side > 0 ? i : 3 - i;
    finger(n * 0.0158, 0.058 - 0.003 * n * n, 0, [0.083, 0.098, 0.094, 0.076][o], 0.0092, n * 0.07, curl * (1 + 0.14 * o));
  });
  finger(-side * 0.02, 0.008, 0.006, 0.088, 0.0112, -side * 0.72, curl * 0.4, 0.3);
  return mergeGeometries(parts)!;
}

// ── Signs in the fog ────────────────────────────────────────────────────────────────────
const GLYPH: Record<string, string> = {
  A: '0e11111f111111', D: '1e11111111111e', E: '1f10101e10101f', G: '0e11101711110f', H: '1111111f111111', I: '0e04040404040e',
  M: '111b1515111111', N: '11191513111111', O: '0e11111111110e', P: '1e11111e101010', R: '1e11111e141211', S: '0f10100e01011e',
  T: '1f040404040404', U: '1111111111110e', K: '11121418141211', Y: '11110a04040404', W: '11111115151b11', L: '1010101010101f',
};

/** Lit dot-matrix letters stacked down a strip, packed as a lookup the shader can sample. */
const SIGN_TEXT = 'SIRIUM OPEN ALL NIGHT IDEAS TRADING MEMORY STUDIO ';
function signGlyphs(): { value: Vector2[] } {
  const rows: Vector2[] = [];
  for (const letter of SIGN_TEXT.slice(0, 32)) {
    const code = GLYPH[letter] ?? '00000000000000';
    let hi = 0, lo = 0;
    for (let r = 0; r < 7; r++) {
      const bits = parseInt(code.slice(r * 2, r * 2 + 2), 16);
      if (r < 4) hi = hi * 32 + bits;
      else lo = lo * 32 + bits;
    }
    rows.push(new Vector2(hi, lo));
  }
  return { value: rows };
}

const RAY = /* glsl */ `
  varying vec3 at, eye;
  void main(){
    at=position; eye=(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`;

const CITY = /* glsl */ `
  uniform vec2 glyph[32];
  uniform float scroll;
  float bit(float value,float n){ return mod(floor(value/exp2(n)),2.); }
  // A vertical run of letters. q.x across the strip -.5 to .5, q.y in letter heights.
  float letters(vec2 q){
    float cell=floor(q.y); vec2 f=vec2(q.x+.5,fract(q.y))*vec2(7.,9.)-1.;
    if(f.x<0.||f.x>=5.||f.y<0.||f.y>=7.) return 0.;
    vec2 g=glyph[int(mod(-cell,32.))];
    float row=6.-floor(f.y), col=4.-floor(f.x); // row 0 is the top of the letter
    float on=row<4.?bit(g.x,(3.-row)*5.+col):bit(g.y,(6.-row)*5.+col);
    vec2 d=fract(f)-.5;
    return on*(1.-smoothstep(.12,.30,dot(d,d)*1.6));
  }`;

const cityFragment = /* glsl */ `
  varying vec3 at, eye;
  uniform vec3 lean;
  uniform float clock, flow, night, clear, still, amber, off, surge, voice, beat, gale;
  ${NOISE}${WET}${APPEAR}${CITY}
  uniform vec3 mint;
  void main(){
    vec3 ray=normalize(at-eye);
    vec2 dir=normalize(ray.xz+1e-6); float flat_=max(.05,length(ray.xz));
    float along=-dot(eye.xz,dir);
    vec3 mid=eye+ray*along/flat_;
    float s=dot(mid.xz,vec2(-dir.y,dir.x)), r=abs(s), h=mid.y;
    // The edge of this night is ragged: it ends in threads of rain, not at a wall.
    float slant=s+gale*.22*(h-.9);
    float fray=h1(floor(slant*92.)+7.), fray2=h1(floor(slant*37.)+3.);
    float side=1.-smoothstep(.27,.585,r+.16*(fray2-.3)*smoothstep(.2,.5,r)+.08*(fray-.4)*smoothstep(.2,.5,r)); side=mix(side*side,side,.5);
    float top=1.-smoothstep(1.42-.28*fray2,1.84-.12*fray,h);
    float base=smoothstep(-.02,.42,h+.16*fray2);
    float mask=side*top*base*smoothstep(-.05,.18,poured(vec3(slant,h,.3)));
    if(mask<.003) discard;
    // Backlit fog.
    vec3 deep=mix(vec3(.012,.012,.030),ink,.3);
    float halo=exp(-(s*s*9.+square(h-1.18)*2.6));
    float drift=.75+.5*vn(vec2(s*5.+clock*.05,h*2.6-clock*.10));
    vec3 c=deep+cool*(.07+.46*halo*drift)+gold*.30*exp(-(s*s*20.+square(h-1.05)*2.2))*drift;
    float beam=1.-smoothstep(.5,1.,r/(.10+.20*max(0.,1.62-h)));
    c+=gold*.16*beam*(1.-smoothstep(1.55,1.66,h))*smoothstep(.1,1.5,h);
    // Three depths of towers, each paler than the one in front.
    for(int i=0;i<3;i++){
      float n=float(i), R=3.4-1.15*n;
      float reach=sqrt(max(0.,R*R-s*s));
      vec2 hit=mid.xz+dir*reach;
      float phi=atan(hit.x,hit.y), y=h*(1.+.12*(2.-n))-.05*n;
      float width=.19-.02*n, cell=phi*R/width+n*7.3, id=floor(cell), f=(fract(cell)-.5)*width;
      float seed=h1(id+n*31.), tall=.62+.92*seed-.10*n;
      float body=smoothstep(.0,.012,width*(.46-.14*h1(id+5.))-abs(f))*(1.-smoothstep(tall,tall+.012,y));
      // Arched crowns, so that the skyline is this building's.
      body*=1.-smoothstep(-.01,.012,y-(tall-.07)-sqrt(max(0.,.0064-f*f)));
      vec3 wall=deep*(.9-.2*n)+cool*(.17-.06*n)*(.25+y*.7)+gold*.02;
      vec2 w=vec2(f/.021,y/.034); vec2 wi=floor(w), wf=fract(w)-.5;
      float lit=step(.80,h2(wi+vec2(id*3.,n)))*exp(-dot(wf*wf,vec2(9.,13.)));
      vec3 pane=mix(gold,cool*1.5,step(.72,h2(wi+id)));
      wall+=pane*lit*(.65+.25*n);
      c=mix(c,wall,body*(.72+.1*n));
      // A tall sign hung on some of them.
      float has=step(.60,h1(id+n*11.+2.)), sx=f-width*.28*(h1(id+8.)-.5);
      float span=smoothstep(.34,.40,y)*(1.-smoothstep(tall-.16,tall-.10,y));
      vec3 tube=mix(gold,cool*1.8,step(.5,h1(id+n*3.+6.)));
      float hum=.86+.14*sin(clock*2.+seed*40.);
      c+=tube*has*span*hum*(1.5*exp(-square(sx/.0045))+.38*exp(-abs(sx)/.022))*(1.-.6*still);
    }
    // Two signs can be read, and always face you. They run down in the quiet and climb when the Steward speaks.
    {
      for(int k=0;k<2;k++){
        float x=-s*(k==0?1.:-1.)-(k==0?.355:.40);
        float wide=k==0?.082:.05;
        vec2 q=vec2((k==0?-1.:1.)*x/wide,h/(wide*1.3)+scroll+float(k)*7.);
        if(abs(q.x)>.7) continue;
        float board=(1.-smoothstep(.55,.62,abs(q.x)))*smoothstep(.36,.42,h)*(1.-smoothstep(1.40,1.52,h));
        float l=letters(q)*board;
        vec3 t=k==0?mix(cool*2.1,gold*1.3,surge):gold;
        c=mix(c,c*.35,board*.55);
        c+=t*(l*(1.9+1.2*surge*voice)+.12*board)+t*.5*exp(-square((abs(q.x)-.6)/.035))*smoothstep(.36,.42,h)*(1.-smoothstep(1.40,1.52,h));
      }
    }
    // Fine distant rain over all of it.
    float col=floor(slant*230.), fall=fract(h*1.3+flow*(.8+.5*h1(col))+h1(col+2.));
    c+=(gold*.5+cool*.6)*exp(-fall*14.)*step(.55,h1(col+5.))*.28;
    c=mix(c,gold*dot(c,vec3(.45,.4,.15))*1.25+deep*.4,amber*.7);
    // The sky clears: a low mint dawn with the towers dissolving into it.
    float dawn=exp(-square((h-.42-.35*beat)/.42));
    c=mix(c,deep*.8+mint*(.03+.30*dawn*dawn*(.6+.6*vn(vec2(s*2.,h*9.-clock*.2)))+.10*beam)+c*.35,clear);
    float a=mask*mix(.93,.80,night)*(1.-off*.93)*(1.-.25*clear);

    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
    gl_FragColor*=a; gl_FragColor.a=a;
  }`;

// The wet floor. Each point mirrors the few things worth mirroring by tracing them directly.
const floorFragment = /* glsl */ `
  varying vec3 at, eye;
  uniform vec3 lean, lamp, lampTint, offer, disc; // disc: x, y, z of its centre
  uniform vec2 lampPower;
  uniform float clock, night, clear, still, off, heart, sink, voice, surge, beat, amber, rainAmount;
  uniform vec3 mint;
  ${NOISE}${WET}${APPEAR}
  float near(vec3 o,vec3 d,vec3 p){ vec3 w=p-o; return length(w-d*max(0.,dot(w,d))); }
  vec2 rings(vec2 p){
    vec2 n=vec2(0.);
    // Stagger three grids. Each wave dies before its front reaches the cell boundary.
    for(int k=0;k<3;k++){
      vec2 g=p*(5.+2.7*float(k))+float(k)*3.72;
      float s=h2(floor(g)+float(k)*17.);
      float e=fract(clock*(.72+.6*s)+s*9.);
      vec2 v=fract(g)-.5; float l=length(v)+1e-4;
      float w=l-e*.5;
      n+=v/l*sin(w*47.)*exp(-w*w*205.)*(1.-e)*(1.-smoothstep(.39,.5,l))*step(s,.25+.75*rainAmount);
    }
    return n;
  }
  void main(){
    float r=length(at.xz);
    float theta=atan(at.x,at.z+.000001);
    float shore=.549+.03*sin(theta*3.+1.)+.018*sin(theta*7.);
    float pool=1.-smoothstep(shore-.05,shore,r);
    if(pool<=0.) discard;
    vec2 n=rings(at.xz)*(1.-still)*.085;
    // Slow rings from the middle: the voice, or the one drop that is waiting.
    float call=max(voice*surge,amber*.65), w=sin(r*52.-clock*7.)*exp(-r*2.6);
    n+=at.xz/(r+.001)*w*.05*call;
    vec3 d=normalize(at-eye); d.y=abs(d.y)*3.4; d=normalize(d+vec3(n.x,0.,n.y));
    float fres=.30+.70*pow(max(0.,1.-d.y),3.);
    vec3 c=ink*.5+cool*.02*(1.-off);
    // The lit opening of the coat, as a broken column of gold.
    // Closest point of the lit seam to the reflected ray, in the plane normal to d.
    vec3 axis=vec3(lean.x*.6,1.,lean.z*.6), origin=vec3(0.,0.,.11)-at;
    vec3 proj=axis-d*dot(axis,d);
    float y=clamp(-dot(origin,proj)/max(1.e-5,dot(proj,proj)),.08,1.31);
    float best=near(at,d,at+origin+axis*y);
    c+=gold*heart*(1.-sink)*(1.0*exp(-best*best/.0022)+.22*exp(-best/.07))*fres*2.;
    // The disc.
    float t=(disc.y-at.y)/max(.02,d.y); vec2 q=(at+d*t).xz-disc.xz; float qr=length(q);
    c+=gold*(1.1*exp(-square((qr-${BRIM.toFixed(3)})/.02))+.16*(1.-smoothstep(.40,.46,qr)))*fres*(1.-.8*off);
    float l=near(at,d,lamp); c+=lampTint*lampPower.x*(exp(-l*l/.0012)*1.3+.12*exp(-l/.07));
    l=near(at,d,offer); c+=lampTint*lampPower.y*(exp(-l*l/.0012)*1.5+.2*exp(-l/.08));
    // Signs behind, smeared towards the viewer.
    float a=atan(d.x,d.z+.000001);
    c+=(cool*.9*exp(-square((sin(a*5.+1.)-.4)/.10))+gold*.5*exp(-square((sin(a*7.-.6)-.2)/.07)))*fres*(1.-off)*(1.-clear)*smoothstep(.1,.5,r);
    c+=(gold*.6+cool*.3)*square(length(n)*7.)*.6*(1.-.5*off);
    c+=gold*.35*call*max(0.,w);
    c=mix(c,c*.35+mint*(.05+.5*exp(-square((r-.16-.42*fract(clock*.45))*18.))+.10*fres),clear);
    c+=gold*.45*exp(-square((r-shore+.03)*90.))*(.4+.6*off);
    float al=pool*.94*smoothstep(0.,.35,presence);
    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
    gl_FragColor*=al; gl_FragColor.a=al;
  }`;

// ── Rain ────────────────────────────────────────────────────────────────────────────────
const rainVertex = /* glsl */ `
  ${BOUNDS}
  attribute vec4 seed; // angle, radius, phase, character
  attribute float kind; // 0 open rain, 1 pouring off the rim, 2 landing on the disc
  uniform mat4 canopy;
  uniform vec3 face, offer;
  uniform float amber;
  uniform vec2 wind;
  uniform float flow, still, gale, swirl, rainAmount, presence, burst;
  varying vec2 uvw; varying float level, bead, hue;
  void main(){
    float rate=.75+.7*seed.w, th=seed.x+swirl*(.7+.6*seed.w), R=kind>.5&&kind<1.5?${BRIM.toFixed(3)}:seed.y;
    vec3 top=vec3(sin(th)*R,1.775,cos(th)*R), foot=vec3(top.x,.0,top.z);
    vec3 rim=(canopy*vec4(sin(th)*R,-.03,cos(th)*R,1.)).xyz;
    if(kind>.5&&kind<1.5){ top=rim; foot=vec3(rim.x,0.,rim.z); }
    if(kind>1.5) foot=rim+vec3(0.,.035,0.);
    float t=fract(seed.z+flow*rate/(kind>1.5?.17:1.75));          // 0 at the top, 1 at the foot
    float y=mix(top.y,foot.y,t);
    if(kind>.5&&kind<1.5) y=mix(top.y,foot.y,mix(t,t*t,.45*(1.-still)));
    vec3 p=vec3(foot.x,y,foot.z);
    float lean=gale*.34; vec2 blow=wind*.9+vec2(-1.,.25)*lean*.55;
    float hang=kind>.5&&kind<1.5?(top.y-y):(1.-y);
    p.xz+=blow*hang*(kind>1.5?.3:1.);
    // Approval throws the last of it outward from the disc.
    p.xz*=1.+burst*.16*step(.5,kind);
    vec3 axis=normalize(vec3(-blow.x,1.,-blow.y));
    // Build the camera-facing streak in local space so even its tips stay in the rain column.
    vec3 eyeZ=vec3(modelViewMatrix[0].z,modelViewMatrix[1].z,modelViewMatrix[2].z);
    vec3 sd=normalize(cross(axis,eyeZ)+1.e-7);
    float len=mix((.06+.17*seed.w)*(1.+.5*gale)*(kind>1.5?.35:1.),.0050+.0100*seed.w*seed.w,still);
    len=min(len,max(0.,min(p.y,1.847-p.y))/.8);
    float wid=mix(.0019+.0014*seed.w*seed.w,.0045+.0085*seed.w*seed.w,still);
    bead=still; hue=step(.74,fract(seed.w*17.3+seed.z*5.));
    uvw=position.xy*2.;
    vec3 corner=bounded(p+axis*position.y*len*1.6+sd*position.x*wid*3.2);
    float r=length(p.xz);
    level=smoothstep(-.026,.026,rainAmount-fract(seed.z*31.7+seed.w*7.1))*(1.-smoothstep(.565,.598,r));
    vec3 toEye=(modelViewMatrix*vec4(p-face,0.)).xyz;
    float screenDist=length(toEye.xy)/max(.001,length(eyeZ));
    level*=.12+.88*smoothstep(.07,.23,screenDist);
    vec3 toOffer=(modelViewMatrix*vec4(p-offer,0.)).xyz;
    level*=1.-amber*(1.-smoothstep(.10,.24,length(toOffer.xy)/max(.001,length(eyeZ))));
    level*=smoothstep(0.,.05,t)*(1.-smoothstep(.96,1.,t));
    level*=smoothstep(1.95-2.3*presence-.2,2.05-2.3*presence,y+.001);
    level*=mix(.16+.84*pow(seed.w,2.5),.4+.6*seed.w,still);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(corner,1.);
  }`;
const rainFragment = /* glsl */ `
  varying vec2 uvw; varying float level, bead, hue;
  uniform vec3 gold, cool; uniform float rise;
  void main(){
    if(level<.003) discard;
    float tail=(uvw.y*(1.-2.*rise)+1.)*.5;
    float streak=exp(-uvw.x*uvw.x*7.)*pow(max(0.,1.-tail),1.4)*smoothstep(0.,.09,tail)*1.25;
    // Stopped, each drop is a small lens: dark body, bright crescent, one sharp glint.
    float d=length(uvw*1.25), ball=1.-smoothstep(.72,.9,d);
    float lens=ball*(.16+1.0*smoothstep(.35,.85,d)*smoothstep(-.4,.9,-uvw.y+uvw.x*.4))+1.8*exp(-dot(uvw-vec2(-.25,.35),uvw-vec2(-.25,.35))*26.);
    float l=mix(streak,lens,bead)*level;
    vec3 tint=mix(gold,cool*1.7,hue*.8);
    tint=mix(tint,vec3(1.,.94,.82),.35*smoothstep(.6,1.4,l));
    float a=clamp(max(l*.9,mix(streak*.8,ball*.62,bead)*level),0.,1.);
    gl_FragColor=vec4(tint*l*1.35,1.);
    #include <colorspace_fragment>
    gl_FragColor.a=a;
  }`;

function rainGeometry(): InstancedBufferGeometry {
  const quad = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  const seed: number[] = [], kind: number[] = [];
  for (let i = 0; i < 1150; i++) {
    const k = i < 470 ? 0 : i < 960 ? 1 : 2;
    // Rim water gathers at the ribs, so it falls in strings with gaps between them.
    const rib = (Math.floor(hash(i + 0.1) * 48) / 48) * PI * 2 + (hash(i + 0.7) - 0.5) * 0.02;
    seed.push(k === 1 ? rib : hash(i + 0.1) * PI * 2, k === 0 ? mix(0.475, 0.585, hash(i + 0.3)) : BRIM * Math.sqrt(hash(i + 0.4)), hash(i + 0.5), hash(i + 0.9));
    kind.push(k);
  }
  g.setAttribute('seed', new InstancedBufferAttribute(new Float32Array(seed), 4));
  g.setAttribute('kind', new InstancedBufferAttribute(new Float32Array(kind), 1));
  g.instanceCount = kind.length;
  return g;
}

// ── The disc ────────────────────────────────────────────────────────────────────────────
const discVertex = /* glsl */ `
  uniform float clock, voice, surge, beat;
  varying vec3 at, nrm, view, wat;
  void main(){
    vec3 p=position; float r=length(p.xz), e=.004;
    float amp=(.0025+.013*voice*surge+.008*beat)*smoothstep(.05,.2,r);
    p.y+=amp*sin(r*44.-clock*9.);
    vec3 n=normal; n.xz-=(p.xz/max(r,e))*amp*44.*cos(r*44.-clock*9.)*sign(normal.y+.0001); n=normalize(n);
    at=p; nrm=normalMatrix*n; wat=(modelMatrix*vec4(p,1.)).xyz;
    vec4 m=modelViewMatrix*vec4(p,1.); view=-m.xyz; gl_Position=projectionMatrix*m;
  }`;
const discFragment = /* glsl */ `
  varying vec3 at, nrm, view, wat;
  uniform float clock, night, heart, off, glowUnder, rainAmount, spin;
  ${NOISE}${WET}${APPEAR}
  void main(){
    if(1.-smoothstep(0.,.35,presence)>h2(floor(at.xz*90.))) discard;
    vec3 V=normalize(view), N=normalize(nrm+1.e-8); if(dot(N,V)<0.) N=-N;
    float r=length(at.xz), th=atan(at.x,at.z)+spin, under=gl_FrontFacing?0.:1.;
    float px=max(1.e-5,fwidth(r));
    vec3 c=ink*.9+neon(N,V)*.5+rims(N,V)*.55;
    // Rain landing on top.
    for(int k=0;k<3;k++){
      vec2 g=at.xz*(9.+4.*float(k))+float(k)*5.1, i=floor(g); float s=h2(i), t=clock*(1.1+s)+s*7., e=fract(t);
      float l=length(fract(g)-.5); 
      c+=gold*(1.-under)*rainAmount*exp(-square((l-e*.48)*26.))*(1.-e)*.28;
    }
    // Underneath: light seen through moving water, round a bright oculus, with a dial of
    // sixty fine marks at the rim.
    vec2 cp=at.xz*15.; float web=0.;
    for(int k=0;k<3;k++){ float kk=float(k); cp+=vec2(sin(cp.y*1.1+clock*(.8+.3*kk)+kk),cos(cp.x*1.2-clock*(.7+.2*kk)+kk*2.))*.75; web+=pow(1.-abs(sin(cp.x*.8+cp.y*.6+kk)),5.); }
    float marks=smoothstep(.86,.97,cos(th*60.))*smoothstep(.385,.39,r)*(1.-smoothstep(.418,.423,r));
    float ring=exp(-square((r-.112)/.004))+.7*exp(-square((r-.372)/.0025));
    float eye=1.-smoothstep(.078,.084,r);
    vec3 lit=gold*(.10+.55*exp(-r*7.)+.34*web*(1.-.7*r/.46)+.8*marks+ring+1.7*eye);
    c=mix(c,ink*.7+lit*glowUnder+rims(N,V)*.4,under);
    c+=gold*(1.-under)*(.5*exp(-square((r-.112)/.004))+.9*eye+.45*marks)*heart*(1.-.8*off);
    c+=gold*1.5*smoothstep(.445-px,.445+px,r)*(1.-.65*off);
    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
  }`;

// ── The face ────────────────────────────────────────────────────────────────────────────
const faceVertex = /* glsl */ `
  varying vec3 at, nrm, view;
  void main(){ at=position; nrm=normalMatrix*normal; vec4 m=modelViewMatrix*vec4(position,1.); view=-m.xyz; gl_Position=projectionMatrix*m; }`;
const faceFragment = /* glsl */ `
  varying vec3 at, nrm, view;
  uniform float clock, flow, focus, scatter, smile, off, voice, blink, lid;
  uniform vec3 eyes; uniform vec2 gaze;
  ${NOISE}${WET}${APPEAR}
  // An out-of-focus light: a flat disc with a brighter lip. In focus: a small hard point.
  float bokeh(vec2 p,float r){
    float d=length(p), e=mix(.0016,.0045,smoothstep(.01,.03,r));
    return (1.-smoothstep(r-e,r+e,d))*(.62+.55*smoothstep(r*.55,r,d));
  }
  void main(){

    vec3 V=normalize(view), N=normalize(nrm+1.e-8);
    float col=floor(at.x*150.), run=fract(at.y*7.+flow*(.5+h1(col))+h1(col+3.));
    float streak=exp(-square(fract(at.x*150.)-.5)*9.)*exp(-run*5.)*step(.5,h1(col+8.));
    // A window at night: lamplight low behind rain-streaked glass.
    float facing=max(0.,dot(N,V));
    // A drop turns its light upside down: dark crown, bright belly, a crescent under the skin.
    float belly=(1.-smoothstep(-.095,.06,at.y));
    vec3 c=ink*.6+neon(N,V)*.45+rims(N,V)*.9+cool*.30*(1.-off)*smoothstep(.0,.09,at.y)*pow(facing,1.5);
    c+=eyes*vec3(1.,.66,.36)*(1.-off)*(.06+.62*pow(belly,1.6)*(.35+.65*facing))*(1.+.5*voice)*(.85+.5*streak);
    c+=eyes*.75*(1.-off)*exp(-square((facing-.42)/.10))*(1.-smoothstep(-.75,-.1,N.y))*.45;
    c+=vec3(1.,.95,.86)*(.9*exp(-dot(N.xy-vec2(-.42,.46),N.xy-vec2(-.42,.46))*70.)+.35*exp(-dot(N.xy-vec2(-.30,.66),N.xy-vec2(-.30,.66))*160.));
    vec2 p=at.xy-gaze; p.x+=streak*.006*(1.-focus);
    float r=mix(.0225,.0165,focus), open=1.-blink;
    float l=0.;
    for(int k=0;k<2;k++){
      vec2 q=p-vec2(float(k)*.078-.039,-.012);
      vec2 bow=q; bow.y/=max(.08,mix(1.25,1.7,focus)*open);
      // A lid that falls away towards the temple: tired, kind, awake when it matters.
      float out_=k==0?-1.:1., lash=.0235*mix(.52,1.25,lid)-.38*(1.-lid)*out_*q.x;
      float under=1.-smoothstep(-.0014,.0014,q.y-lash);
      l+=bokeh(bow,r)*(1.-scatter)*under*(1.-smile);
      // Pleased: one clean arc.
      vec2 arc=q+vec2(0.,.014); float bend=abs(length(arc)-.0235)-.0045;
      l+=1.1*(1.-smoothstep(-.001,.0014,bend))*smoothstep(-.002,.004,arc.y-.003)*smile;
      // Thought: each eye breaks into a drift of smaller lights.
      for(int j=0;j<4;j++){
        float a=clock*(1.3+.3*float(j))+float(j)*1.6+float(k)*2.1, s=.012+.010*float(j);
        l+=bokeh(p-vec2(cos(a)*s*1.7,-.008+sin(a*1.3)*s),.0062+.003*sin(a*2.))*scatter*.9;
      }
      l+=.16*exp(-dot(q,q)/.0009)*(1.-scatter);
    }
    l*=step(0.,at.z)*(1.-off)*(.86+.35*voice);
    c+=mix(eyes,vec3(1.,.96,.88),.30*focus)*l*1.55;
    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
  }`;

const handFragment = /* glsl */ `
  varying vec3 at, nrm, view;
  uniform vec3 clay, lampTint; uniform float night, touch;
  ${NOISE}${WET}${APPEAR}
  void main(){

    vec3 V=normalize(view), N=normalize(nrm+1.e-8);
    float key=max(0.,dot(N,normalize(vec3(.65,.55,.5)))), soft=.5+.5*N.y;
    vec3 c=clay*(.10+.16*soft+.62*key*mix(1.,.6,night))+cool*.32*max(0.,-N.x)+rims(N,V)*.6;
    c+=lampTint*touch*(.25+.5*max(0.,N.y));
    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
  }`;

const dropFragment = /* glsl */ `
  varying vec3 at, nrm, view; uniform vec3 lampTint;
  void main(){
    vec3 N=normalize(nrm+1.e-8); float a=max(0.,dot(N,normalize(view)));
    float spec=pow(max(0.,dot(N,normalize(vec3(-.45,.45,.8)))),50.);
    float low=(1.-smoothstep(-.04,.04,at.y));
    vec3 c=lampTint*(.42+.75*low*a+1.1*pow(max(0.,1.-a),2.2))+vec3(1.,.93,.78)*(spec*1.6+.75*pow(a,5.)*low);
    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
  }`;

// ── Poses ───────────────────────────────────────────────────────────────────────────────
type P3 = readonly [number, number, number];
/** Elbow, wrist, then the direction the fingers point and the direction the palm faces. */
type Arm = readonly [P3, P3, P3, P3];
const POSE: Record<Act | 'idle', readonly [Arm, Arm]> = {
  idle: [
    [[-0.262, 1.1, -0.03], [-0.357, 0.955, 0.105], [-0.05, -1, 0.2], [0.9, 0, 0.3]],
    [[0.245, 1.09, -0.06], [0.232, 0.84, 0.02], [-0.02, -1, 0.12], [-0.8, 0, -0.3]],
  ],
  listening: [
    [[-0.285, 1.022, 0.087], [-0.212, 1.398, 0.168], [-0.97, 0.3, 0.38], [-0.15, -0.8, 0.2]],
    [[0.32, 1.035, 0.06], [0.145, 1.16, 0.205], [-1, 0.42, 0.05], [0.05, 0, -1]],
  ],
  thinking: [
    [[-0.27, 1.12, -0.06], [-0.33, 0.95, 0.03], [-0.3, -1, 0.1], [0.9, 0, 0.3]],
    [[0.345, 1.24, 0.08], [0.36, 1.398, 0.21], [-0.12, 1, 0.05], [-0.2, 0, -1]],
  ],
  speaking: [
    [[-0.325, 1.135, 0], [-0.427, 1.105, 0.1], [-0.05, -1, 0.3], [0.9, 0, 0.3]],
    [[0.32, 1.125, 0.055], [0.396, 1.255, 0.085], [0.58, 0.73, 0.34], [-0.2, 1, 0.1]],
  ],
  'needs-you': [
    [[-0.255, 1.1, -0.06], [-0.27, 0.88, 0], [-0.05, -1, 0.1], [0.9, 0, 0.3]],
    [[0.34, 1.005, 0.04], [0.433, 1.065, 0.294], [0.30, 0.095, 1], [0, 1, -0.1]],
  ],
  approved: [
    [[-0.29, 1.13, 0.02], [-0.35, 1.442, 0.125], [-0.94, 0.36, 0.27], [-0.2, -0.88, 0.22]],
    [[0.3, 1.18, 0.02], [0.39, 1.06, 0.13], [0.8, -0.1, 0.35], [-0.1, 1, 0.3]],
  ],
};

export function rainkeeper2(): Candidate {
  const root = new Group(), actor = new Group();
  root.add(actor);
  const gold = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  const arms = Array.from({ length: 6 }, () => new Vector3());
  const num = (value = 0) => ({ value });
  const u = {
    clock: num(), flow: num(), night: num(), presence: num(), voice: num(), beat: num(),
    lean: { value: new Vector3() }, arm: { value: arms }, wind: { value: new Vector2() },
    twist: num(), sink: num(), open: num(), flare: num(), stride: num(), gale: num(), wet: num(1),
    gold: { value: gold.clone() }, cool: { value: VIOLET.clone() }, ink: { value: new Color(0x0d0e18) }, mint: { value: mint.clone() },
    heart: num(1), lamp: { value: new Vector3() }, offer: { value: new Vector3() }, lampTint: { value: amber.clone() }, lampPower: { value: new Vector2(1, 0) },
    face: { value: new Vector3() }, disc: { value: new Vector3() }, canopy: { value: new Matrix4() }, glowUnder: num(1), spin: num(),
    still: num(), rise: num(), swirl: num(), rainAmount: num(), clear: num(), off: num(), burst: num(), amber: num(), surge: num(),
    scroll: num(), glyph: signGlyphs(),
    lid: num(), focus: num(), scatter: num(), smile: num(), blink: num(), eyes: { value: gold.clone() }, gaze: { value: new Vector2() },
    clay: { value: new Color(TONE.ceramic) }, touch: num(),
  } satisfies Record<string, IUniform>;

  const shader = (vertexShader: string, fragmentShader: string, more = {}) => new ShaderMaterial({ uniforms: u, vertexShader, fragmentShader, ...more });
  const light = { transparent: true, premultipliedAlpha: true, depthWrite: false };
  const add = <T extends Mesh>(mesh: T, order = 0, to: Group = actor) => {
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    to.add(mesh);
    return mesh;
  };

  add(new Mesh(new CylinderGeometry(0.598, 0.598, 1.844, 64, 1, true).translate(0, 0.925, 0), shader(RAY, cityFragment, { ...light, side: BackSide })), 1);
  add(new Mesh(new CircleGeometry(0.598, 72).rotateX(-PI / 2).translate(0, 0.008, 0), shader(RAY, floorFragment, light)), 2);
  const coat = add(new Mesh(garment(), shader(coatVertex, coatFragment, { side: DoubleSide })));
  coat.customDepthMaterial = shader(
    `${TAILOR} varying vec3 at;
    void main(){ at=shape(cut.xy,cut.z); gl_Position=projectionMatrix*modelViewMatrix*vec4(at,1.); }`,
    `#include <packing>
    ${NOISE}${APPEAR}
    varying vec3 at;
    void main(){ if(poured(at)<0.) discard; gl_FragColor=packDepthToRGBA(gl_FragCoord.z); }`,
    { side: DoubleSide },
  );
  const rain = shader(rainVertex, rainFragment, { ...light, side: DoubleSide });
  rain.forceSinglePass = true;
  add(new Mesh(rainGeometry(), rain), 6);

  // Disc: a shallow dish of standing water with a brass rim.
  const canopy = new Group();
  actor.add(canopy);
  const dish = [[0.0005, 0.004], [0.06, 0.003], [0.12, 0], [0.18, -0.003], [0.25, -0.007], [0.32, -0.013], [0.38, -0.019], [0.425, -0.025], [0.455, -0.031]];
  add(new Mesh(new LatheGeometry(dish.map(([x, y]) => new Vector2(x, y)).reverse(), 120), shader(discVertex, discFragment, { side: DoubleSide })), 0, canopy);
  const brass = finish(TONE.gilt, 0.28, 1, TONE.gilt, 0.22);
  add(new Mesh(mergeGeometries([
    new TorusGeometry(BRIM, 0.0062, 10, 120).rotateX(PI / 2).translate(0, -0.031, 0),
    new TorusGeometry(BRIM - 0.018, 0.0028, 8, 120).rotateX(PI / 2).translate(0, -0.021, 0),
    new TorusGeometry(0.088, 0.005, 8, 60).rotateX(PI / 2).translate(0, 0.003, 0),
  ])!, brass), 0, canopy);

  // Head: one great drop, just fallen from the eye of the disc, with lamplight somewhere behind it.
  const head = new Group();
  actor.add(head);
  const bead = [[0.0005, -0.1], [0.026, -0.0975], [0.05, -0.088], [0.07, -0.071], [0.084, -0.047], [0.0905, -0.02], [0.0895, 0.006], [0.083, 0.032], [0.072, 0.055], [0.056, 0.076], [0.038, 0.094], [0.022, 0.11], [0.011, 0.124], [0.0045, 0.136], [0.0005, 0.143]];
  add(new Mesh(new LatheGeometry(new SplineCurve(bead.map(([x, y]) => new Vector2(x, y))).getPoints(42), 48), shader(faceVertex, faceFragment)), 0, head);
  const stare = glow(TONE.light, 0.24);
  stare.position.set(0, -0.022, 0.1);
  head.add(stare);

  const clay = shader(faceVertex, handFragment);
  const hands = [add(new Mesh(hand(-1, 1), clay)), add(new Mesh(hand(1, 0.28), clay))];

  // The cape is held at the throat by a small brass oculus with its own drop of light.
  const clasp = new Group();
  actor.add(clasp);
  add(new Mesh(mergeGeometries([
    new TorusGeometry(0.0185, 0.0042, 10, 36),
    new TorusGeometry(0.0115, 0.0018, 8, 28).translate(0, 0, 0.002),
    ...[-1, 1].map((k) => new CylinderGeometry(0.0022, 0.0022, 0.03, 8).rotateZ(PI / 2).translate(k * 0.032, 0, -0.003)),
  ])!, brass), 0, clasp);
  const gem = add(new Mesh(new LatheGeometry([[0.0005, -0.0085], [0.006, -0.006], [0.0085, 0], [0.006, 0.006], [0.0005, 0.0085]].map(([x, y]) => new Vector2(x, y)), 20), shader(faceVertex, dropFragment)), 0, clasp);

  // A pocket rotunda. An arch carries the drop over a saucer of standing water.
  // Its oblique orbit stays with the light when it passes to the other hand.
  const lamp = new Group();
  actor.add(lamp);
  const arc = new TorusGeometry(0.065, 0.005, 8, 48, PI).translate(0, -0.104, 0);
  const saucer = new LatheGeometry([
    [0, -0.185], [0.024, -0.184], [0.064, -0.174], [0.071, -0.168], [0.071, -0.163], [0.056, -0.166], [0, -0.17],
  ].map(([x, y]) => new Vector2(x, y)), 48);
  const frame = mergeGeometries([
    arc, saucer,
    new TorusGeometry(0.023, 0.0035, 8, 32).translate(0, -0.017, 0),
    ...[-1, 1].map(k => new CylinderGeometry(0.005, 0.003, 0.065, 8).translate(k * 0.065, -0.136, 0)),
  ])!;
  add(new Mesh(frame, brass), 0, lamp);
  const orbit = new TorusGeometry(0.078, 0.0035, 8, 56).rotateX(PI / 2);
  const equator = add(new Mesh(orbit, brass), 0, lamp);
  equator.position.y = -0.116;
  const satellite = add(new Mesh(orbit, brass));
  const tear = new LatheGeometry(new SplineCurve([[0.0005, -0.036], [0.013, -0.033], [0.023, -0.023], [0.027, -0.009], [0.025, 0.006], [0.017, 0.024], [0.008, 0.042], [0.0005, 0.06]].map(([x, y]) => new Vector2(x, y))).getPoints(24), 28);
  const flame = add(new Mesh(tear, shader(faceVertex, dropFragment)), 0, lamp);
  flame.position.y = -0.115;
  const lampGlow = glow(TONE.amber, 0.4);
  lampGlow.position.y = -0.115;
  lamp.add(lampGlow);
  const drop = add(new Mesh(tear, flame.material));
  const dropGlow = glow(TONE.amber, 0.5);
  actor.add(dropGlow);
  for (const s of [stare, lampGlow, dropGlow]) s.renderOrder = 7;

  // ── Acting ──
  const springs = ACTS.map((m) => new Spring(0, m === 'approved' ? 90 : 105, m === 'approved' ? 9 : 14));
  const a: Record<Act, number> = { listening: 0, thinking: 0, speaking: 0, 'needs-you': 0, approved: 0 };
  const yawF = new Follow(0, 0.1), pitchF = new Follow(0, 0.1), bodyYaw = new Follow(0, 0.3), talk = new Follow(0, 0.05);
  const tiltX = new Spring(0, 70, 8), tiltZ = new Spring(0, 70, 8), lift = new Spring(0, 80, 9), swingX = new Spring(0, 45, 3.6), swingZ = new Spring(0, 45, 3.6);
  const windX = new Follow(0, 0.18), windZ = new Follow(0, 0.18), fall = new Follow(1, 0.12);
  const v = new Vector3(), w1 = new Vector3(), w2 = new Vector3(), w3 = new Vector3(), basis = new Matrix4(), lampAt = new Vector4();
  const out = [w1, w2, w3, v], resting = new Vector3();
  let clock = 0, flow = 0, swirl = 0, scroll = 0, walk = 0, spin = 0, last: Mood = 'idle', since = 9;

  /** The same bend the coat shader applies, for the things that ride on the coat. */
  const ride = (p: Vector3) => {
    const c = cos(u.twist.value), d = sin(u.twist.value), x = p.x, z = p.z;
    const k = clamp(p.y / 1.4, 0, 1.2) ** 1.6;
    p.set(c * x + d * z + u.lean.value.x * k, p.y + u.lean.value.y, -d * x + c * z + u.lean.value.z * k);
    return p;
  };

  return {
    root,
    update(f) {
      const { weight: w, night, travel, reduced, presence } = f;
      const dt = reduced ? 0 : f.dt;
      if (f.mood !== last) since = 0;
      last = f.mood;
      since += dt;
      for (let i = 0; i < ACTS.length; i++) {
        const m = ACTS[i];
        const windUp = (m === 'needs-you' || m === 'approved') && since < 0.14;
        a[m] = springs[i].to(dt <= 0 ? w[m] : f.mood !== m ? 0 : windUp ? -0.28 : 1, dt);
      }
      const off = w.unbound, on = 1 - off;
      const hear = a.listening, think = a.thinking, speak = a.speaking, ask = a['needs-you'], yes = a.approved;
      const beat = reduced ? 0 : f.beat;
      const gather = max(0, -ask) + max(0, -yes);
      const voice = talk.to(w.speaking * (reduced ? 0.6 : f.voice), dt);
      clock += dt;
      const t = reduced ? 2.1 : clock;

      const tx = tanh(travel.x), tz = tanh(travel.z), speed = min(1, 1.8 * hypot(tx, tz));
      walk += dt * speed * 6;
      const step = speed * (reduced ? 0.6 : sin(walk));

      // Weather. Rain keeps one running total, so that it can slow, stop and climb without a jump.
      const pace = fall.to(w.idle * 0.62 + w.thinking * 2.1 - w.speaking * (0.7 + 0.9 * voice) + w['needs-you'] * 0.07 + w.approved * 0.5 + off * 0.3, dt);
      flow += dt * pace;
      swirl += dt * w.thinking * 1.5;
      spin += dt * (0.05 + 1.6 * w.thinking) * on;
      scroll += dt * (0.22 * w.idle + 0.9 * w.thinking - w.speaking * (0.7 + 1.6 * voice) + 0.03);
      const gust = 0.72 + 0.28 * sin(2.3 * t) * sin(0.9 * t + 1);
      u.wind.value.set(
        windX.to(-0.17 * tx * on - 0.2 * think * gust + 0.012 * sin(0.7 * t) * (on - w.listening), dt),
        windZ.to(-0.17 * tz * on - 0.06 * think * gust - 0.02 * yes, dt),
      );

      const yaw = yawF.to(f.look.yaw * on, dt), pitch = pitchF.to(f.look.pitch * on, dt);
      u.twist.value = bodyYaw.to(0.42 * f.look.yaw * on, dt) - 0.12 * hear + 0.06 * ask + 0.14 * speak * (0.4 + voice) + 0.12 * think - 0.1 * yes;
      u.lean.value.set(
        0.012 * sin(0.8 * t) * w.idle - 0.123 * hear - 0.045 * ask + 0.045 * think + 0.06 * tx + 0.01 * voice,
        0.004 * sin(1.6 * t) * on + 0.012 * voice + 0.02 * yes - 0.092 * hear - 0.045 * ask - 0.012 * step * step - 0.14 * gather,
        0.095 * hear + 0.065 * ask - 0.11 * gather + 0.06 * tz - 0.03 * yes + 0.02 * think,
      );
      const sink = smooth(0.05, 0.95, off);

      // Head.
      head.position.set(0, 1.522, 0.02);
      ride(head.position);
      head.position.y = mix(head.position.y, 0.2, sink);
      head.position.x *= 1 - sink;
      head.position.z *= 1 - sink;
      head.scale.setScalar(max(0.001, (1 - sink) * smooth(0.13, 0.29, presence)));
      u.face.value.copy(head.position);
      head.rotation.set(0.8 * pitch - 0.02 * w.idle + 0.16 * think - 0.05 * speak - 0.06 * ask - 0.16 * yes + 0.05 * voice, 0.95 * yaw + 0.1 * think, 0.28 * hear - 0.05 * think + 0.05 * ask, 'YXZ');

      clasp.position.set(0, 1.352, 0.102);
      ride(clasp.position);
      clasp.position.lerp(resting.set(0, 0.195, 0), sink);
      clasp.rotation.set(-0.42, u.twist.value, 0, 'YXZ');
      clasp.scale.setScalar(max(0.001, (1 - sink) * smooth(0.3, 0.45, presence)));
      gem.scale.setScalar(1 + 0.45 * voice);

      // Disc: it has a will of its own, a beat behind the head.
      const rx = tiltX.to(-0.21 * w.idle - 0.11 * hear - 0.08 * think - 0.085 * speak - 0.36 * ask - 0.21 * yes + 0.4 * pitch + 0.14 * tz + 0.05 * voice, dt);
      const rz = tiltZ.to((-0.1 * w.idle + 0.32 * hear + 0.2 * think + 0.015 * speak + 0.1 * ask - 0.2 * yes + 0.15 * off) - 0.18 * tx + 0.03 * sin(5.1 * t) * w.thinking - 0.12 * yaw, dt);
      const up = lift.to(-0.003 * yes + 0.012 * voice + 0.008 * speak - 0.004 * w.idle, dt);
      canopy.position.set(head.position.x * 0.68, mix(1.7 - 0.026 * ask - 0.011 * yes + 0.008 * hear + up + u.lean.value.y + 0.004 * sin(1.1 * t), 0.262, sink), mix(head.position.z * 0.6 - 0.05 * ask, 0.01, sink));

      const settle = smooth(0, 0.35, presence);
      canopy.position.y += 0.05 * (1 - settle);
      canopy.scale.setScalar(max(0.001, 0.4 + 0.6 * settle));
      // The lip is 31 mm below the hub. Bound the hub and lip separately using
      // sin(inclination) <= hypot(rx, rz), including spring overshoot and travel.
      limitRadius(canopy.position, 0.13);
      const incline = clamp((1.841 - canopy.position.y) / (0.463 * canopy.scale.x * max(0.001, hypot(rx, rz))));
      canopy.rotation.set(rx * incline, 0, rz * incline);
      canopy.updateMatrix();
      u.canopy.value.copy(canopy.matrix);
      u.disc.value.copy(canopy.position);

      // Arms.
      for (let k = 0; k < 2; k++) {
        const base = POSE.idle[k];

        for (let n = 0; n < 4; n++) {
          let x = base[n][0], y = base[n][1], z = base[n][2];
          for (const m of ACTS) {
            const q = POSE[m][k][n];
            x += a[m] * (q[0] - base[n][0]);
            y += a[m] * (q[1] - base[n][1]);
            z += a[m] * (q[2] - base[n][2]);
          }
          out[n].set(x, y, z);
        }
        const s = k ? 1 : -1, m = k * 3;
        // The voice opens and lifts the free hand.
        if (k) {
          w1.y += 0.03 * voice;
          w2.y += 0.10 * voice + 0.024 * beat * w['needs-you'];
          w2.x += 0.02 * voice - 0.18 * gather;
        }
        w2.y += 0.005 * sin(1.6 * t - 0.6); w2.z -= s * 0.07 * step;
        ride(w1); ride(w2);
        // Whatever the springs do, the fingertips stay inside the space it is given.
        limitRadius(w2, k ? 0.411 : 0.39);
        w2.y = min(w2.y, k ? 1.413 : 1.49);
        arms[m].set(s * 0.118, 1.29, -0.008);
        ride(arms[m]);
        arms[m + 1].copy(w1);
        arms[m + 2].copy(w2);
        for (let n = 0; n < 3; n++) {
          const p = arms[m + n];
          p.lerp(resting.set(s * 0.03 * n, 0.07, 0), sink);
        }
        const mesh = hands[k];
        if (w3.lengthSq() < 1e-6) w3.set(0, -1, 0);
        w3.normalize();
        v.addScaledVector(w3, -v.dot(w3)).normalize();
        if (v.lengthSq() < 1e-6) {
          v.set(0, 0, 1);
          if (Math.abs(w3.z) > 0.9) v.set(1, 0, 0);
          v.addScaledVector(w3, -v.dot(w3)).normalize();
        }
        w1.crossVectors(w3, v);
        basis.makeBasis(w1, w3, v);
        mesh.quaternion.setFromRotationMatrix(basis);
        mesh.position.copy(arms[m + 2]).addScaledVector(w3, 0.012);
        mesh.scale.setScalar(max(0.001, 1.08 * (1 - sink) * smooth(0.35, 0.52, presence)));
      }

      // Lamp, on a swinging bail.
      const grip = hands[0];
      w3.set(0, 1, 0).applyQuaternion(grip.quaternion);
      lamp.position.copy(grip.position).addScaledVector(w3, 0.079);
      lamp.position.y -= 0.006;
      lamp.position.lerp(v.set(0.277, 0.212, 0.42), sink);
      lamp.position.y = max(0.204, lamp.position.y);
      lamp.rotation.set(
        swingX.to(0.35 * tz + 0.12 * think * sin(4.3 * t) + 0.1 * beat, dt) * (1 - sink), 0.30,
        swingZ.to(-0.35 * tx - 0.62 * think * gust + 0.05 * sin(1.5 * t) * on, dt) * (1 - sink),
      );
      // Project the radius of the swinging arch onto the floor.
      const swing = hypot(lamp.rotation.x, lamp.rotation.z);
      limitRadius(lamp.position, 0.514 - 0.186 * min(1, swing));
      equator.rotation.set(0.2, 0, 0.38 + 0.12 * sin(t * 1.8));
      const shown = smooth(0.44, 0.65, presence);
      lamp.scale.setScalar(max(0.001, shown));
      lamp.updateMatrix();
      lampAt.set(0, -0.115, 0, 1).applyMatrix4(lamp.matrix);
      u.lamp.value.set(lampAt.x, lampAt.y, lampAt.z);
      const held = clamp(ask);
      const burn = shown * (0.62 + 0.1 * w.listening + 0.2 * voice + 0.6 * w.approved - 0.55 * w['needs-you']) * (1 - 0.72 * off);
      // The drop is the lamp's own light, taken out and offered.
      flame.scale.setScalar(max(0.001, 1 - 0.95 * held) * (1 + 0.1 * voice));
      lampGlow.scale.setScalar(haloSize(u.lamp.value, 0.4) / lamp.scale.x);
      lampGlow.material.opacity = burn * (0.55 + 0.3 * night) * (1 - 0.9 * held);
      const palm = hands[1];
      w3.set(0, 1, 0).applyQuaternion(palm.quaternion);
      drop.position.copy(palm.position).addScaledVector(w3, 0.067);
      drop.position.y += 0.184 + 0.008 * sin(2.2 * t) + 0.029 * beat;
      drop.scale.setScalar(max(0.001, 2.55 * ask * shown));
      drop.visible = dropGlow.visible = ask > 0.02;
      satellite.position.copy(drop.position);
      satellite.scale.setScalar(1.13 * held * shown);
      satellite.rotation.set(0.18, 0, -0.33 + 0.12 * sin(t * 1.8));
      satellite.visible = drop.visible;
      equator.scale.setScalar(max(0.001, 1 - held));
      // Put the soft spill just inside the orbit, on the body side of the water.
      dropGlow.position.copy(drop.position);
      limitRadius(dropGlow.position, 0.369);
      dropGlow.scale.setScalar(haloSize(dropGlow.position, 0.46 + 0.05 * sin(2.2 * t) + 0.12 * beat));
      dropGlow.material.opacity = held * shown * (0.54 + 0.22 * night);
      u.offer.value.copy(drop.position);
      u.lampPower.value.set(burn, held * 1.5);
      u.touch.value = held * 0.9;

      // Light and colour.
      const green = clamp(w.approved);
      u.gold.value.copy(gold).lerp(amber, 0.6 * w['needs-you']).lerp(mint, green);
      u.lampTint.value.copy(amber).lerp(mint, green);
      u.cool.value.copy(VIOLET).lerp(mint, 0.55 * green);
      lampGlow.material.color.copy(u.lampTint.value);
      stare.material.color.copy(u.eyes.value.copy(gold).lerp(amber, w['needs-you']).lerp(mint, green));
      v.copy(stare.position).multiplyScalar(head.scale.x).applyQuaternion(head.quaternion).add(head.position);
      stare.scale.setScalar(haloSize(v, 0.24 * head.scale.x) / head.scale.x);
      stare.material.opacity = on * smooth(0.3, 0.6, presence) * (0.22 + 0.16 * night + 0.2 * voice) * (1 - 0.4 * w.listening);
      const bright = brass.emissive.setHex(TONE.gilt);
      bright.lerp(mint, green);
      brass.emissiveIntensity = mix(0.3, 0.6, night) * (1 - 0.7 * off) + 0.4 * green;

      // Everything else the shaders need.
      const blinkAt = t % 4.7;
      u.blink.value = reduced ? 0 : exp(-(((blinkAt - 4.4) / 0.07) ** 2)) * on;
      u.focus.value = clamp(hear + ask * 0.8 + 0.45 * w.speaking);
      u.scatter.value = clamp(think);
      u.lid.value = clamp(0.22 * w.idle + w.listening + 0.5 * w.speaking + 0.25 * voice + 0.72 * w['needs-you'] + w.approved + 0.3 * w.thinking);
      u.smile.value = clamp(yes);
      // Glance down to the question as the palm opens, then wait for eye contact.
      const glance = beat * w['needs-you'];
      u.gaze.value.set(0.017 * yaw + 0.012 * glance, -0.022 * pitch - 0.004 * w.idle - 0.012 * glance);
      u.clock.value = t;
      u.flow.value = reduced ? 0.4 : flow;
      u.night.value = night;
      u.presence.value = presence;
      u.voice.value = voice;
      u.beat.value = beat;
      u.sink.value = sink;
      u.open.value = clamp(0.7 * speak * (1 + 0.5 * voice) + 0.18 * ask + yes, -0.1, 1.2);
      u.flare.value = 0.9 * yes + 1.08 * speak - 0.33 * hear + 0.28 * voice + 0.5 * beat * w.approved;
      u.stride.value = step;
      u.gale.value = clamp(think);
      u.heart.value = clamp(1 - 0.97 * off + 0.25 * voice, 0, 1.3) * smooth(0.4, 0.9, presence);
      u.glowUnder.value = 1 - 0.85 * off;
      u.spin.value = reduced ? 0 : spin;
      u.still.value = clamp(hear);
      u.rise.value = w.speaking;
      u.swirl.value = reduced ? 0 : swirl;
      u.rainAmount.value = clamp(0.38 * w.idle + 0.61 * w.listening + 0.515 * w.thinking + 0.48 * w.speaking + 0.06 * w['needs-you'] + 0.03 * w.approved + 0.02 * off + 0.5 * beat * w.approved);
      u.clear.value = green;
      u.off.value = off;
      u.burst.value = beat * w.approved;
      u.amber.value = w['needs-you'];
      u.surge.value = w.speaking;
      u.scroll.value = reduced ? 0.3 : scroll;
      root.visible = presence > 0.001;
    },
  };
}
