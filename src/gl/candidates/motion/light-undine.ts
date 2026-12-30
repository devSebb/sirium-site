import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry,
  DoubleSide, DynamicDrawUsage, ExtrudeGeometry, FrontSide, GreaterDepth, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MathUtils, Path, Quaternion, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type IUniform, type Object3D,
} from 'three';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Gold, Hair, Shade, type Point } from './etch';
import { projection } from './projection';
import { sculpt } from './sculpt';

const { sin, cos, PI, max, min, abs, sqrt, hypot } = Math;
const { smoothstep, lerp, clamp } = MathUtils;
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/* ------------------------------------------------------------------ */
/* A body with no seams: one distance field, meshed once at start-up.   */
/* ------------------------------------------------------------------ */

type Field = (x: number, y: number, z: number) => number;
const melt = (a: number, b: number, k: number) => {
  const h = max(0, k - abs(a - b)) / k;
  return min(a, b) - h * h * k * .25;
};
/** A limb that tapers from one joint to the next. */
function bone(x: number, y: number, z: number, a: Vector3, b: Vector3, ra: number, rb: number) {
  const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z;
  const t = clamp(((x-a.x)*dx + (y-a.y)*dy + (z-a.z)*dz) / (dx*dx+dy*dy+dz*dz), 0, 1);
  return hypot(x-a.x-t*dx, y-a.y-t*dy, z-a.z-t*dz) - ra - (rb-ra)*t;
}
function egg(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const k0 = hypot(x/rx, y/ry, z/rz), k1 = hypot(x/(rx*rx), y/(ry*ry), z/(rz*rz));
  return k1 < 1e-6 ? -min(rx, ry, rz) : k0*(k0-1)/k1;
}

/** Naive surface nets. Blocks far from the skin are filled with a sign only. */
function mesh(field: Field, lo: Vector3, hi: Vector3, h: number) {
  const nx = Math.ceil((hi.x-lo.x)/h)+1, ny = Math.ceil((hi.y-lo.y)/h)+1, nz = Math.ceil((hi.z-lo.z)/h)+1;
  const value = new Float32Array(nx*ny*nz), at = (i: number, j: number, k: number) => i + nx*(j + ny*k);
  const block = 4, reach = h*block*1.05;
  for (let c=0; c<nz; c+=block) for (let b=0; b<ny; b+=block) for (let a=0; a<nx; a+=block) {
    const d = field(lo.x+(a+1.5)*h, lo.y+(b+1.5)*h, lo.z+(c+1.5)*h);
    const far = abs(d) > reach;
    for (let k=c; k<min(nz,c+block); k++) for (let j=b; j<min(ny,b+block); j++) for (let i=a; i<min(nx,a+block); i++) {
      value[at(i,j,k)] = far ? d : field(lo.x+i*h, lo.y+j*h, lo.z+k*h);
    }
  }
  const cell = new Int32Array(nx*ny*nz).fill(-1), pos: number[] = [], nor: number[] = [], index: number[] = [];
  for (let k=0; k<nz-1; k++) for (let j=0; j<ny-1; j++) for (let i=0; i<nx-1; i++) {
    let x=0, y=0, z=0, n=0, mask=0;
    for (let c=0; c<8; c++) if (value[at(i+(c&1), j+(c>>1&1), k+(c>>2))] < 0) mask |= 1<<c;
    if (mask === 0 || mask === 255) continue;
    for (let c=0; c<8; c++) for (let axis=1; axis<8; axis<<=1) {
      const e = c|axis;
      if (c & axis || (mask>>c & 1) === (mask>>e & 1)) continue;
      const p = value[at(i+(c&1),j+(c>>1&1),k+(c>>2))], q = value[at(i+(e&1),j+(e>>1&1),k+(e>>2))], t = p/(p-q);
      x += (c&1) + (axis===1?t:0); y += (c>>1&1) + (axis===2?t:0); z += (c>>2) + (axis===4?t:0); n++;
    }
    x = lo.x+(i+x/n)*h; y = lo.y+(j+y/n)*h; z = lo.z+(k+z/n)*h;
    const e = h*.6, d = field(x,y,z);
    let gx = field(x+e,y,z)-field(x-e,y,z), gy = field(x,y+e,z)-field(x,y-e,z), gz = field(x,y,z+e)-field(x,y,z-e);
    const g = hypot(gx,gy,gz) || 1;
    gx/=g; gy/=g; gz/=g;
    cell[at(i,j,k)] = pos.length/3;
    pos.push(x-gx*d, y-gy*d, z-gz*d); nor.push(gx,gy,gz);
  }
  const stepOf = [1, nx, nx*ny];
  for (let k=1; k<nz-1; k++) for (let j=1; j<ny-1; j++) for (let i=1; i<nx-1; i++) {
    const o = at(i,j,k), inside = value[o] < 0;
    for (let axis=0; axis<3; axis++) {
      if (inside === value[o+stepOf[axis]] < 0) continue;
      const u = stepOf[(axis+1)%3], v = stepOf[(axis+2)%3];
      const a = cell[o-u-v], b = cell[o-v], c = cell[o], d = cell[o-u];
      if (a<0 || b<0 || c<0 || d<0) continue;
      if (inside) index.push(a,b,c,a,c,d); else index.push(a,c,b,a,d,c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos),3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(nor),3));
  geometry.setIndex(index);
  return geometry;
}

const SHOULDER = v3(.146,1.378,-.014), ELBOW = v3(.236,1.117,.012), WRIST = v3(.151,1.112,.241);
const UPPER = SHOULDER.distanceTo(ELBOW), FORE = ELBOW.distanceTo(WRIST);

function torsoField(x: number, y: number, z: number) {
  const s = abs(x);
  let d = egg(x, y-1.262, z+.006, .121, .155, .088);
  d = melt(d, egg(x, y-1.09, z-.004, .094, .13, .071), .06);
  d = melt(d, egg(x, y-.93, z+.016, .14, .12, .108), .05);
  d = melt(d, egg(s-.056, y-1.262, z-.058, .056, .058, .047), .046);
  d = melt(d, bone(s,y,z, CLAVICLE[0], CLAVICLE[1], .046, .041), .06);
  d = melt(d, bone(x,y,z, NECK[0], NECK[1], .041, .037), .045);
  d = melt(d, bone(s,y,z, SLOPE[0], SLOPE[1], .026, .026), .06);
  // The collarbones and the two muscles that meet between them.
  d = melt(d, bone(s,y,z, COLLAR[0], COLLAR[1], .0085, .007), .016);
  return melt(d, bone(s,y,z, STERNO[0], STERNO[1], .0095, .012), .022);
}
const CLAVICLE = [v3(.012,1.364,-.022), v3(.122,1.375,-.021)], NECK = [v3(0,1.4,-.026), v3(0,1.575,-.004)];
const SLOPE = [v3(.014,1.475,-.032), v3(.125,1.4,-.028)];
const COLLAR = [v3(.018,1.408,.03), v3(.133,1.418,.007)], STERNO = [v3(.012,1.413,.03), v3(.034,1.55,-.012)];

function armField(s: number, y: number, z: number) {
  const upper = melt(bone(s,y,z,SHOULDER,ELBOW,.043,.0325), bone(s,y,z,SHOULDER,DELTOID,.046,.036), .02);
  return melt(upper, bone(s,y,z,ELBOW,WRIST,.034,.0215), .022);
}
const DELTOID = v3(.176,1.31,-.008);

function figureGeometry() {
  const geometry = mesh((x,y,z) => {
    const s = abs(x);
    return melt(torsoField(x,y,z), armField(s,y,z), .012 + .05*smoothstep(y,1.27,1.39));
  }, v3(-.3,.98,-.14), v3(.3,1.585,.29), .0128);
  const p = geometry.getAttribute('position'), bind = new Float32Array(p.count*2);
  const bend = ELBOW.clone().sub(SHOULDER).normalize().add(WRIST.clone().sub(ELBOW).normalize()).normalize();
  for (let i=0; i<p.count; i++) {
    const x = p.getX(i), s = abs(x), y = p.getY(i), z = p.getZ(i);
    const own = torsoField(x,y,z)-armField(s,y,z);
    bind[i*2] = smoothstep(own,-.022,.034);
    bind[i*2+1] = smoothstep((s-ELBOW.x)*bend.x+(y-ELBOW.y)*bend.y+(z-ELBOW.z)*bend.z,-.036,.036);
  }
  geometry.setAttribute('bind', new BufferAttribute(bind,2));
  return geometry;
}

/** Palm on +Z, fingers up, thumb on +X. The fingers carry a little natural
 * curl, more towards the smallest one. The shader closes them further. */
function handGeometry() {
  const joints: [Vector3, Vector3, number, number][] = [];
  const roots = [[.026,.087],[.0085,.092],[-.0095,.088],[-.0265,.079]], lengths = [.073,.081,.075,.058];
  roots.forEach(([x,y], i) => {
    let a = v3(x,y,-.001), angle = .1+.055*i;
    const lean = [.13,.02,-.07,-.2][i];
    for (let n=0; n<3; n++) {
      const l = lengths[i]*[.45,.31,.24][n];
      const b = a.clone().add(v3(sin(lean)*l, cos(angle)*l, sin(angle)*l));
      joints.push([a, b, .0082-.0009*n-.0004*i, .0076-.0011*n-.0004*i]);
      a = b; angle += .2+.05*i;
    }
  });
  const thumb = [v3(.018,.018,.004), v3(.044,.045,.016), v3(.059,.073,.024), v3(.064,.098,.027)];
  const field: Field = (x,y,z) => {
    let d = bone(x,y,z,HAND[0],HAND[1],.0186,.0186);
    // A thin palm between the heel, the ball of the thumb and four knuckles.
    d = melt(d, egg(x+.001,y-.056,z+.001,.0385,.047,.0135), .024);
    d = melt(d, bone(x,y,z,thumb[0],thumb[1],.0155,.0125), .018);
    let fingers = 1;
    for (const [a,b,p,q] of joints) fingers = min(fingers, melt(fingers, bone(x,y,z,a,b,p,q), .003));
    d = melt(d, fingers, .013);
    const t = melt(bone(x,y,z,thumb[1],thumb[2],.0112,.0092), bone(x,y,z,thumb[2],thumb[3],.0092,.0066), .004);
    return melt(d, t, .012);
  };
  return mesh(field, v3(-.06,-.034,-.032), v3(.084,.188,.076), .004);
}
const HAND = [v3(0,-.022,0), v3(0,.02,0)];

/* ------------------------------------------------------------------ */
/* Water                                                                */
/* ------------------------------------------------------------------ */

const common = `
  float ripple(vec3 p, float t) {
    return sin(p.x*31.+p.y*17.-t*1.1+1.7*sin(p.y*13.+t*.6))+.6*sin(p.y*43.-p.z*29.+t*1.5+1.3*sin(p.x*21.));
  }
  float caustic(vec2 p, float t) {
    vec2 q = mod(p,6.2831853)-250., i = q;
    float c = 1.;
    for (int n=0;n<4;n++) {
      float s = t*(1.-3.5/float(n+1));
      i = q+vec2(cos(s-i.x)+sin(s+i.y),sin(s-i.y)+cos(s+i.x));
      c += 1./length(vec2(q.x/(sin(i.x+s)/.005),q.y/(cos(i.y+s)/.005)));
    }
    return min(1.6,pow(abs(1.17-pow(c*.25,1.4)),8.));
  }
  // The room as the water bends it. Blue depth, one tall window, gold from the pool.
  vec3 room(vec3 d) {
    vec3 c = mix(vec3(.012,.06,.17),vec3(.055,.29,.52),smoothstep(-.7,.75,d.y));
    c += vec3(.74,.95,1.)*1.25*smoothstep(.77,.96,dot(d,normalize(vec3(-.55,.58,.6))));
    c += vec3(.3,.72,1.)*.75*smoothstep(.86,.98,dot(d,normalize(vec3(.82,.2,-.5))));
    c += vec3(1.,.55,.15)*.82*smoothstep(.72,.98,dot(d,normalize(vec3(.6,-.55,.58))));
    return c;
  }`;

const gownShape = `
  uniform vec2 drag;
  vec3 gown(float a, float v) {
    float open = smoothstep(.48,1.,v), fold = smoothstep(.06,.8,v);
    float r = .107+.05*smoothstep(0.,.17,v)-.04*smoothstep(.22,.66,v)+.235*open*open;
    float ph = 6.*a+6.4*v-clock*.42+.7*sin(2.*a);
    r *= 1.+fold*(.1*sin(ph+.55*sin(ph))+.034*sin(17.*a+15.*v-clock*.8));
    r *= layer;
    float b = a+.95*v*v;
    vec3 p = vec3(sin(b)*r,mix(1.079,.014,v),cos(b)*r*mix(.84,1.,smoothstep(0.,.4,v))-.002);
    p.z -= .012*exp(-pow((v-.17)/.12,2.))*(.6-.4*cos(b));
    p.x += .034*sin(3.14*v)-.052*v*v*v+.012*sin(clock*.7-v*4.)*v;
    p.z -= .035*v*v*v;
    p.xz += drag*v*v;
    return p;
  }`;

const vertexShader = `
  uniform mat4 toRig;
  uniform float clock;
  varying vec3 vP, vN, vV, vL;
  varying vec2 vUv, vCode;
  varying float vTail;
  invariant gl_Position;
  #ifdef BODY
    attribute vec2 bind;
    uniform mat4 bones[4];
  #endif
  #ifdef HEAD
    attribute vec3 pattern;
    attribute float exposure;
  #endif
  #ifdef HAND
    uniform float curl;
  #endif
  #ifdef GOWN
    uniform float layer;
    ${gownShape}
  #endif
  void main() {
    vec3 p = position, n = normal;
    vUv = uv; vTail = 0.; vCode = vec2(0.); vL = position;
    #ifdef BODY
      mat4 up = position.x>0. ? bones[0] : bones[2], fore = position.x>0. ? bones[1] : bones[3];
      vec4 q = vec4(position,1.);
      p = mix(p,mix((up*q).xyz,(fore*q).xyz,bind.y),bind.x);
      n = mix(n,mix(mat3(up)*n,mat3(fore)*n,bind.y),bind.x);
      vCode = bind;
    #endif
    #ifdef HEAD
      vCode = vec2(pattern.x,exposure);
      vTail = pattern.y>4.5&&pattern.y<5.5 ? uv.y : pattern.y>15. ? -1. : 0.;
      if (vTail>0.) p.y += .009*vTail*vTail*sin(clock*1.3-vTail*4.+uv.x);
      vL = position*1000.;
      if (pattern.x>.5&&pattern.x<1.5&&pattern.y<15.) p += normal*.0016*sin(position.y*60.+uv.y*9.-clock*1.7);
    #endif
    #ifdef HAND
      float finger = smoothstep(.07,.165,p.y)*(1.-smoothstep(.042,.052,p.x));
      float bend = curl*finger, c = cos(bend), s = sin(bend);
      vec2 q = p.yz-vec2(.078,0.);
      p.yz = vec2(.078,0.)+vec2(c*q.x-s*q.y,s*q.x+c*q.y);
      n.yz = vec2(c*n.y-s*n.z,s*n.y+c*n.z);
    #endif
    #ifdef GOWN
      float a = uv.x*6.2831853;
      p = gown(a,uv.y);
      n = normalize(cross(gown(a,uv.y+.004)-p,gown(a+.012,uv.y)-p));
    #endif
    #ifdef USE_INSTANCING
      p = (instanceMatrix*vec4(p,1.)).xyz;
    #endif
    vec4 world = modelMatrix*vec4(p,1.);
    vP = (toRig*world).xyz;
    vN = mat3(modelMatrix)*n;
    vV = cameraPosition-world.xyz;
    gl_Position = projectionMatrix*viewMatrix*world;
  }`;

const fragmentShader = `
  varying vec3 vP, vN, vV, vL;
  varying vec2 vUv, vCode;
  varying float vTail;
  uniform float clock, level, dusk, voice, hush, ghost;
  uniform vec3 accent, keyAt;
  ${common}
  void main() {
    float crest = level+.012*sin(vP.x*24.+clock*3.)+.009*sin(vP.z*31.-clock*4.);
    #ifndef FREE
      if (vP.y>crest) discard;
    #endif
    float foam = 0.;
    #ifdef BODY
      if (vL.y<1.066) discard;
    #endif
    #ifdef GOWN
      // Below the knee the sheet parts into tongues and rounded openings.
      float a = vUv.x*6.2831853, v = vUv.y;
      float tide = .875+.085*sin(5.*a+1.2-clock*.35)+.04*sin(11.*a+2.*sin(3.*a)+clock*.5);
      float cell = sin(9.*a+v*17.-clock*.5+sin(v*23.))*sin(5.*a-v*31.+clock*.7+1.4*sin(a*3.));
      float hole = cell-1.42+.93*smoothstep(.5,.98,v);
      if (v>tide || hole>0.) discard;
      foam = smoothstep(.035,.0,tide-v)+.8*smoothstep(-.13,0.,hole);
    #endif
    #ifdef HEAD
      if (vTail>.96) discard;
    #endif
    #ifdef PREPASS
      gl_FragColor = vec4(0.);
    #else
    vec3 n = normalize(vN), v3 = normalize(vV);
    if (dot(n,v3)<0.) n = -n;
    vec3 smoothN = n;
    float e = .004, w0 = ripple(vP,clock);
    vec3 slope = vec3(ripple(vP+vec3(e,0.,0.),clock)-w0,ripple(vP+vec3(0.,e,0.),clock)-w0,ripple(vP+vec3(0.,0.,e),clock)-w0)/e*.0042;
    n = normalize(n-RIPPLE*slope);
    float facing = clamp(dot(n,v3),0.,1.), rim = pow(1.-facing,3.), soft = 1.-facing;
    vec3 back = reflect(-v3,n), through = refract(-v3,n,.74);
    vec3 glass = vec3(room(refract(-v3,n,.72)).r,room(through).g,room(refract(-v3,n,.77)).b);
    vec3 mirror = room(back);
    float sun = max(0.,dot(smoothN,normalize(vec3(-.52,.62,.58))));
    float near = exp(-dot(vP-keyAt,vP-keyAt)*13.);
    vec2 cp = vec2(vP.x+.45*vP.z,vP.y-.3*vP.z)*17.+slope.xy*1.4;
    float net = caustic(cp,clock*.55+3.);
    vec3 pale = vec3(.72,.94,1.);
    vec3 c; float alpha;
    #if defined(BODY) || defined(HAND) || defined(HEAD)
      // Frosted water. Light enters, scatters a little and leaves blue at the edges.
      float wrap = .5+.5*dot(smoothN,normalize(vec3(-.52,.55,.65)));
      vec3 frost = mix(vec3(.012,.075,.21),vec3(.075,.31,.5),smoothstep(.2,.68,wrap));
      #ifdef HEAD
        frost = mix(frost,vec3(.55,.84,.92),smoothstep(.5,1.02,wrap)*.9);
      #else
        frost = mix(frost,vec3(.3,.64,.8),smoothstep(.55,1.05,wrap)*.8)+.2*glass*glass;
      #endif
      frost *= 1.-.42*smoothstep(.3,.72,soft)*(1.-rim);
      frost += .3*pale*smoothstep(.4,1.75,mirror.g)+.06*mirror+accent*.2*max(0.,dot(smoothN,normalize(vec3(.4,-.5,.7))));
      c = frost+pale*(.95*rim+.03*soft);
      alpha = .66+.12*wrap+.2*rim;
      float gild = net*(.16+1.25*near);
      #ifdef BODY
        // An off-shoulder bodice, tied by one drawn seam of gold.
        float x = vL.x, front = smoothstep(-.03,.05,vL.z);
        float neck = 1.318+.52*x*x*3.-.024*exp(-x*x*900.)*front+.012*(1.-front);
        float dress = (1.-smoothstep(-.0015,.0015,vL.y-neck))*(1.-smoothstep(.45,.55,vCode.x));
        float seam = exp(-pow((vL.y-neck)/.0032,2.))*(1.-smoothstep(.45,.6,vCode.x));
        float turn = atan(vL.x,vL.z+.03);
        float pleat = sin(turn*21.+vL.y*46.+1.1*sin(vL.y*19.-clock*.5));
        vec3 silk = .16*vec3(.1,.45,.85)+glass*.8+mirror*(.16+.8*rim)+pale*(.1*pow(.5+.5*pleat,6.)+.75*rim);
        c = mix(c,silk,dress);
        gild *= mix(.5,1.1,dress);
        c += accent*seam*1.3;
        alpha = mix(alpha,.76,dress);
      #endif
      #ifdef HAND
        c += accent*1.25*exp(-pow((vL.y+.006)/.0019,2.));
      #endif
      #ifdef HEAD
        float kind = vCode.x, open = .55+.45*smoothstep(.2,1.,vCode.y);
        open = max(open,smoothstep(150.,172.,vL.y)*smoothstep(20.,45.,vL.z)*(1.-step(.5,kind)));
        if (vTail<0.) open = 1.;
        c *= mix(.72,1.,open);
        gild *= .28;
        if (kind<.5) {
          vec2 lip = vec2(vL.x,vL.y-77.)/vec2(21.,6.5);
          float mouth = exp(-dot(lip,lip)*1.3)*smoothstep(55.,72.,vL.z);
          c = mix(c,c*vec3(.92,.69,.75),.62*mouth);
          vec2 cheek = vec2(abs(vL.x)-43.,vL.y-109.)/vec2(17.,13.);
          c += vec3(.14,.05,.02)*exp(-dot(cheek,cheek))*step(0.,vL.z);
          alpha = 1.;
        } else if (kind<1.5) {
          float u = vUv.x*6.2831853;
          float strand = pow(.5+.5*sin(u*5.+3.*sin(vUv.y*5.)+vL.y*.05),5.);
          float gloss = pow(max(0.,dot(n,normalize(vec3(-.4,.8,.42)))),9.);
          float flow = pow(.5+.5*sin(vUv.y*13.-clock*1.6+u),12.);
          // Silver: deep between the strands, with one bright band over the crown.
          vec3 scalp = c;
          float valley = .3+.7*smoothstep(.3,.88,vCode.y), band = pow(.5+.5*sin(vUv.y*8.5+.6+vL.x*.012),3.);
          c = mix(vec3(.045,.13,.27),vec3(.4,.6,.74),smoothstep(.2,.95,wrap)*valley);
          c += vec3(.9,.97,1.)*valley*(.42*gloss+.38*band*wrap+.16*strand)+pale*.5*rim+accent*flow*.16;
          if (vTail<0.) c = mix(scalp,c*.8,smoothstep(.0,.3,vUv.y));
          alpha = 1.-.5*smoothstep(.75,.96,vTail);
        } else if (kind<2.5) c = accent*(.75+.6*sun);
        else if (kind<4.5) c = mix(vec3(.035,.11,.22),c,.18);
        else {
          vec2 eye = (vUv-vec2(.5,.6))*vec2(1.,.27);
          float iris = 1.-smoothstep(.175,.2,length(eye)), pupil = 1.-smoothstep(.07,.095,length(eye));
          c = mix(vec3(.52,.74,.83)*open,vec3(.05,.26,.44)+accent*.22*smoothstep(.55,.2,vUv.y),iris);
          c = mix(c,vec3(.008,.035,.08),pupil);
          c += pale*1.1*exp(-dot(eye-vec2(-.05,.045),eye-vec2(-.05,.045))*1500.);
          c *= 1.-.55*smoothstep(.68,.95,vUv.y);
          gild = 0.; alpha = 1.;
        }
      #endif
      c = mix(c,accent*1.12+.12,clamp(gild,0.,.9));
    #else
      // Clear water: mostly the bent room, a bright skin and gold carried within.
      c = glass*.8+mirror*(.16+.84*rim)+vec3(.005,.045,.12);
      c += pale*(.8*rim+.13*soft*soft);
      c = mix(c,accent*vec3(1.2,1.12,.95)+.04,clamp(net*(DENSITY+near*.8)*1.25,0.,.92));
      alpha = .56+.4*rim+.2*net;
    #endif
    #ifdef GOWN
      float pulse = pow(.5+.5*sin(vUv.y*24.+a-clock*2.),16.);
      c += accent*pulse*.1+pale*foam*.95+accent*1.2*exp(-pow((vUv.y-.006)/.0035,2.));
      alpha = mix(.7,.52,smoothstep(.4,1.,vUv.y))+.38*rim+.3*foam;
      #ifdef INNER
        alpha *= .85*smoothstep(.02,.34,vUv.y);
      #endif
    #endif
    #ifdef STREAM
      // Blue and gold share the ribbon without quite mixing.
      float ore = smoothstep(.25,.95,sin(vUv.y*6.2831853+vUv.x*13.-clock*.5+.9*sin(vUv.x*21.+clock*.7)));
      c = mix(c,accent*(.5+.75*sun+.5*rim)+vec3(1.,.9,.65)*.35*mirror.g,ore*.78);
      float along = vUv.x*7., edge = pow(abs(cos(vUv.y*6.2831853)),9.);
      float fibre = pow(.5+.5*sin(vUv.y*6.2831853*3.+along*2.6+1.4*sin(along*2.-clock*1.5)),12.);
      float beat = voice*pow(.5+.5*sin(vUv.x*44.-clock*11.),4.);
      c += pale*edge*.42+accent*(fibre*.42+beat*1.2);
      alpha = .6+.32*max(rim,edge)+.2*fibre;
      alpha *= smoothstep(.01,.1,vUv.x);
      if (ghost>.5) { c = c*.55+pale*edge*.15; alpha = .2*smoothstep(.03,.17,vUv.x); }
    #endif
    #ifdef GEM
      alpha = .13+.8*rim+.4*smoothstep(.6,1.2,mirror.g);
      c = mirror*.7+pale*rim+accent*.3*soft;
    #endif
    #ifndef FREE
      float line = exp(-pow((vP.y-crest)/.009,2.));
      c += (pale+accent)*line*1.2*step(level,1.86); alpha = max(alpha,line);
      // The projector lays a slow sheet of light up through her.
      float scan = exp(-pow((fract(vP.y*.5-clock*.09)-.5)*26.,2.));
      c += pale*scan*.075;
    #endif
    c = max(vec3(0.),mix(vec3(dot(c,vec3(.3,.55,.15))),c,1.22));
    c *= 1.+.1*hush;
    c = c/(1.+.14*c);
    gl_FragColor = vec4(c*(1.-.1*dusk),clamp(alpha,0.,1.));
    #include <colorspace_fragment>
    #endif
  }`;

type Uniforms = Record<string, IUniform>;

/** Gold carried by the current. The bright part of each filament travels. */
function filament(shared: Uniforms, free: boolean) {
  return new ShaderMaterial({
    transparent:true, depthWrite:false, uniforms:{...shared, free:{value:Number(free)}},
    vertexShader:`
      uniform mat4 toRig; varying vec2 vUv; varying float y;
      void main() { vUv=uv; vec4 w=modelMatrix*vec4(position,1.); y=(toRig*w).y; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader:`
      uniform vec3 accent; uniform float clock, level, free, voice; varying vec2 vUv; varying float y;
      void main() {
        if (free<.5&&y>level) discard;
        float run = pow(.5+.5*sin(vUv.x*21.-clock*2.1),3.);
        float ends = smoothstep(0.,.08,vUv.x)*smoothstep(1.,.9,vUv.x);
        gl_FragColor = vec4(mix(accent,vec3(1.,.94,.8),.45*run)*(.72+.6*run+.6*voice),(.22+.78*run)*ends);
        #include <colorspace_fragment>
      }`,
  });
}

/* ------------------------------------------------------------------ */
/* The orbital tide                                                     */
/* ------------------------------------------------------------------ */

const ROWS = 112, SIDES = 14;
type Route = number[][];
const orbit: Route = [[-.06,1.715,-.1],[-.25,1.735,-.17],[-.44,1.6,-.13],[-.525,1.3,.03],[-.44,.985,.26],
  [-.13,.79,.455],[.25,.79,.425],[.485,.96,.2],[.45,1.09,.215],[.27,1.02,.35],[.02,.985,.435],[-.17,1.05,.4]];
// A shell of water leans in beside her as she listens.
const shell: Route = [[-.06,1.715,-.1],[-.23,1.77,-.11],[-.385,1.71,-.02],[-.46,1.52,.07],[-.465,1.27,.17],
  [-.32,1.0,.36],[.06,.83,.47],[.4,.88,.32],[.47,1.0,.2],[.24,.97,.36],[-.02,.96,.43],[-.19,1.03,.37]];
const bow: Route = [[-.06,1.715,-.1],[-.25,1.72,-.2],[-.47,1.54,-.17],[-.54,1.2,-.02],[-.49,.84,.2],
  [-.22,.62,.45],[.22,.6,.46],[.49,.8,.2],[.43,.99,.24],[.24,1.0,.42],[.0,1.0,.52],[-.17,1.08,.47]];
const still: Route = Array.from({length:12},(_,i) => {
  const a = -1.5+i*.98, r = .5-.026*i;
  return [r*sin(a),.1+.052*i,r*cos(a)];
});

function tide(shared: Uniforms) {
  const knots = orbit.map(p => v3(...p)), curve = new CatmullRomCurve3(knots,false,'centripetal');
  const spine = Array.from({length:ROWS+1},() => v3()), across = spine.map(() => v3()), out = spine.map(() => v3());
  const widths = new Float32Array(ROWS+1), tangent = v3();
  const geometry = new BufferGeometry(), count = (ROWS+1)*(SIDES+1);
  const position = new BufferAttribute(new Float32Array(count*3),3).setUsage(DynamicDrawUsage);
  const normal = new BufferAttribute(new Float32Array(count*3),3).setUsage(DynamicDrawUsage);
  const uv = new Float32Array(count*2), index: number[] = [];
  for (let i=0; i<=ROWS; i++) for (let j=0; j<=SIDES; j++) {
    const k = i*(SIDES+1)+j;
    uv[2*k] = i/ROWS; uv[2*k+1] = j/SIDES;
    if (i<ROWS && j<SIDES) index.push(k,k+1,k+SIDES+2,k,k+SIDES+2,k+SIDES+1);
  }
  geometry.setAttribute('position',position); geometry.setAttribute('normal',normal);
  geometry.setAttribute('uv',new BufferAttribute(uv,2)); geometry.setIndex(index);

  // Two loose golden threads wind around the outside of the current.
  const threads = [0,1].map(() => {
    const g = new BufferGeometry(), n = (ROWS+1)*4, map = new Float32Array(n*2), order: number[] = [];
    for (let i=0; i<=ROWS; i++) for (let j=0; j<4; j++) {
      map[2*(i*4+j)] = i/ROWS;
      if (i<ROWS) order.push(i*4+j,i*4+(j+1)%4,i*4+4+(j+1)%4, i*4+j,i*4+4+(j+1)%4,i*4+4+j);
    }
    g.setAttribute('position',new BufferAttribute(new Float32Array(n*3),3).setUsage(DynamicDrawUsage));
    g.setAttribute('uv',new BufferAttribute(map,2)); g.setIndex(order);
    const line = new Mesh(g,filament(shared,true));
    line.frustumCulled = false; line.renderOrder = 8;
    return line;
  });

  function sample(u: number, target: Vector3, side = 0, lift = 0) {
    const f = clamp(u,0,1)*ROWS, i = min(ROWS-1,Math.floor(f)), k = f-i;
    target.copy(spine[i]).lerp(spine[i+1],k);
    return target.addScaledVector(across[i],side*widths[i]).addScaledVector(out[i],lift*widths[i]);
  }
  function update(t: number, w: Record<Mood,number>, tail: Vector3, root: Vector3, grow: number, voice: number, lag: number, calm: number) {
    const awake = 1-calm, listen = w.listening*awake, ask = w['needs-you']*awake, hold = 1-listen-ask-calm;
    knots.forEach((p,i) => {
      const axis = (n: number) => orbit[i][n]*hold+shell[i][n]*listen+bow[i][n]*ask+still[i][n]*calm;
      p.set(axis(0),axis(1),axis(2));
      const free = sin(PI*i/11);
      p.y += free*.016*sin(t*.9-i*.8);
      p.x += free*(.01*sin(t*.63+i)-lag*.05);
      const end = i>7 ? (i-7)/3*(1-calm) : 0;
      p.addScaledVector(tail,end);
      if (i<2) p.addScaledVector(root,(1-i*.5)*(1-calm));
    });
    for (let i=0; i<=ROWS; i++) {
      const p = curve.getPoint(i/ROWS,spine[i]), hold = min(1,.53/hypot(p.x,p.z));
      p.x *= hold; p.z *= hold;
    }
    for (let i=0; i<=ROWS; i++) {
      const u = i/ROWS;
      tangent.subVectors(spine[min(ROWS,i+1)],spine[max(0,i-1)]).normalize();
      out[i].set(spine[i].x,.12,spine[i].z).addScaledVector(tangent,-out[i].dot(tangent)).normalize();
      across[i].crossVectors(tangent,out[i]).normalize();
      // The sheet rolls over at the crest and again where it meets her hands.
      const roll = .75*sin(u*8.2+.4)+.22*sin(t*.8-u*7.), c = cos(roll), s = sin(roll);
      const ax = across[i].x*c+out[i].x*s, ay = across[i].y*c+out[i].y*s, az = across[i].z*c+out[i].z*s;
      out[i].multiplyScalar(c).addScaledVector(across[i],-s);
      across[i].set(ax,ay,az);
      const taper = smoothstep(u,-.02,.24)*(.16+.84*smoothstep(1-u,-.01,.3));
      let width = (.0015+.0115*(1-smoothstep(u,.8,1))+.047*taper)*(1+.17*sin(u*17-t*1.7)+.35*voice*sin(u*44-t*11))*(1-.45*calm);
      width *= smoothstep(grow*1.12-u,0,.12);
      widths[i] = width;
      const thick = width*(.27+.1*sin(u*23-t*2.1));
      for (let j=0; j<=SIDES; j++) {
        const a = 2*PI*j/SIDES, x = cos(a), y = sin(a), cup = .38*width*x*x;
        const k = i*(SIDES+1)+j, A = across[i], O = out[i], P = spine[i];
        position.setXYZ(k,P.x+A.x*x*width+O.x*(y*thick-cup),P.y+A.y*x*width+O.y*(y*thick-cup),P.z+A.z*x*width+O.z*(y*thick-cup));
        const nx = x*.36+.5*x*y, ny = y;
        normal.setXYZ(k,A.x*nx+O.x*ny,A.y*nx+O.y*ny,A.z*nx+O.z*ny);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
    threads.forEach((line,n) => {
      const p = line.geometry.getAttribute('position') as BufferAttribute;
      for (let i=0; i<=ROWS; i++) {
        const u = i/ROWS, a = u*(n?15:-11)+n*2.4+t*(n?-.45:.38), r = widths[i]*(1.12+.3*sin(u*9+n*2));
        const x = cos(a)*r, y = sin(a)*r*.75, A = across[i], O = out[i], P = spine[i];
        const fine = widths[i]>.0001 ? .0017 : 0;
        for (let j=0; j<4; j++) {
          const dx = x+(j===0?fine:j===2?-fine:0), dy = y+(j===1?fine:j===3?-fine:0);
          const px = P.x+A.x*dx+O.x*dy, pz = P.z+A.z*dx+O.z*dy, hold = min(1,.578/hypot(px,pz));
          p.setXYZ(i*4+j,px*hold,P.y+A.y*dx+O.y*dy,pz*hold);
        }
      }
      p.needsUpdate = true;
    });
  }
  return {geometry,threads,sample,update};
}

/* ------------------------------------------------------------------ */
/* Head, hair and key                                                   */
/* ------------------------------------------------------------------ */

function headGeometry() {
  const pen = new Engraving(), bust = sculpt('murmuration',pen);
  const top = bust.height;
  const line = (a: number) => {
    const arc = abs(a), front = clamp((cos(a)+.24)/1.06,0,1);
    return 86+107*front+50*Math.exp(-(((arc-1.5)/.36)**2))+10*Math.exp(-(((arc-.9)/.22)**2))+5*sin(a+.5);
  };
  pen.patch(Hair,96,22,(u,v) => {
    const a = (u*2-1)*PI, h = line(a), theta = v*PI/2;
    const y = h+(top-h)*sin(theta), [x,,z] = bust.skull(a,y);
    const r = (-2.5+10.5*(1-(1-v)**5))*cos(theta);
    return [x+r*sin(a),y+8*v,z+r*cos(a)-3*v];
  },20,true);
  // Everything is combed up from the hairline and leans into one gather,
  // so each strand already points along the current it will become.
  const centre = v3(0,157,-12), gather = v3(-34,212,-92), begin = v3(), course = v3();
  const shellAt = (d: Vector3, lift: number) => {
    const q = 1/hypot(d.x/(79+lift),d.y/(90+lift),d.z/((d.z>0?90:113)+lift));
    return d.multiplyScalar(q).add(centre);
  };
  const comb = (a: number, lift: number, width: number, drift: number, kind = Hair) => {
    const h = line(a)+3, [x,,z] = bust.skull(a,h);
    begin.set(x,h,z).sub(centre).multiplyScalar(.945);
    const r0 = begin.length();
    begin.normalize();
    const goal = gather.clone().sub(centre).normalize(), angle = begin.angleTo(goal);
    const path = Array.from({length:9},(_,k): Point => {
      const f = k/8, g = f*.97;
      course.copy(begin).multiplyScalar(sin((1-g)*angle)).addScaledVector(goal,sin(g*angle)).divideScalar(sin(angle));
      course.x += drift*sin(PI*f); course.normalize();
      const flat = r0*course.length();
      const p = course.clone(); shellAt(course,2+lift*sin(PI*Math.pow(f,.8)));
      if (f<.13) course.copy(p.multiplyScalar(flat).add(centre)).lerp(course,f/.13);
      return [course.x,course.y,course.z];
    });
    pen.stroke(kind,path,width,kind===Hair?width*.48:width,.36,[begin.x,begin.y,begin.z],7,17);
  };
  for (let i=0; i<58; i++) {
    const f = i/57, a = -1.95+3.9*f, crown = cos(a*.8);
    comb(a,5+14*max(0,crown)+2.4*sin(i*2.1),5+1.5*sin(i*3.7),.12*sin(a*1.4+.5)+.035*sin(i*1.3));
  }
  for (let i=0; i<30; i++) comb(PI+(i/29-.5)*2.5,6+2*sin(i*1.7),5+sin(i*2.9),.06*sin(i));
  for (const a of [-1.2,-.52,.12,.78,1.34]) comb(a,17+9*max(0,cos(a)),.85,.12*sin(a*1.4+.5),Gold);
  // One turn binds the gather. Loose silver lengths leave it as the tide.
  for (let n=0; n<4; n++) pen.stroke(Hair,Array.from({length:22},(_,k): Point => {
    const a = k/21*2*PI+n*1.4, r = 21+2*sin(k*.6+n);
    return [-40-n*5+r*.5*cos(a),216+n*3+r*cos(a)*.75,-94-n*6+r*sin(a)];
  }),5.9,5,.3,[-.6,.4,-.5],7,30);
  for (let i=0; i<24; i++) {
    const f = i/23, c = cos(i*2.4), q = sin(i*2.4), r = 6+13*f;
    pen.stroke(Hair,[[-30+8*c,208+9*q,-88],[-58+r*c*.6,224+r*q,-112],[-100+r*c*.7,243+r*q*.9,-150],
      [-155+r*q*.8,249+r*c*.9,-188],[-214-26*f,234+r*q*1.2,-206+r*c],[-272-40*f,205+r*q*1.3-10*f,-198+r*c]],
      5.95-1.2*f,4.2-1.2*f,.5,[0,.4,-1],5,22);
  }
  // A long side-swept fringe crosses the brow and tucks behind one temple.
  for (let i=0; i<11; i++) {
    const f = i/10, over = (x: number, y: number, z: number): Point => bust.surface(x,y,z);
    pen.stroke(Hair,[over(-30+10*f,212+7*f,2),over(-8+10*f,208+9*f,8+3*f),over(20+7*f,195+15*f,9+3*f),
      over(46+4*f,176+20*f,8+2*f),[72+3*f,157+22*f,34-9*f],[83,143+20*f,4-14*f],[76,146+20*f,-40-9*f],[48,164+14*f,-84]],
      4.7+.8*sin(i*2.3),2.7,.42,[.2,.2,1],7,20);
  }
  // A soft lock falls in front of one ear, two more rest against the neck.
  const loose: Point[][] = [
    [[38,226,47],[69,191,48],[80,154,34],[82,114,25],[76,84,22],[80,60,18]],
    [[73,190,30],[83,150,14],[86,108,8],[79,70,8],[84,42,0]],
    [[-55,205,28],[-80,160,22],[-83,121,18],[-76,91,20],[-80,69,16]],
  ];
  loose.forEach((path,i) => pen.stroke(Hair,path,i===2?3.2:4.6,i===2?2.6:3.6,.62,[path[2][0],0,20],4,34));
  // Quiet brows, a few overlapping strokes along the ridge.
  for (const s of [-1,1]) for (let i=0; i<2; i++) {
    pen.stroke(Shade,Array.from({length:9},(_,k) => {
      const f = k/8;
      return bust.surface(s*(bust.span-18+37*f),148.6+i*.9+5.2*sin(PI*(.1+f*.74)),.35);
    }),1.25-.3*i,.6,.42,[0,0,1],1,24);
  }
  // A fine lash line, slightly longer at the outer corner.
  for (const s of [-1,1]) pen.stroke(Shade,Array.from({length:9},(_,k) => {
    const f = k/8;
    return bust.surface(s*(bust.span-15+33*f),131.2+3.7*sin(PI*min(1,f*1.02))+1.4*f*f,1.9);
  }),1.05,.8,.4,[0,0,1],1,24);
  const holder = new Group();
  pen.mount(holder,projection('glass',.02),3,false);
  const geometry = (holder.children[0] as Mesh).geometry, p = geometry.getAttribute('position');
  // Leave out the scalp beneath the hair and the undersides of its strands.
  const code = geometry.getAttribute('pattern'), n = geometry.getAttribute('normal'), kept: number[] = [];
  const faces = geometry.index!;
  for (let i=0; i<faces.count; i+=3) {
    let hidden = 0;
    for (let j=0; j<3; j++) {
      const k = faces.getX(i+j), x = p.getX(k), y = p.getY(k), z = p.getZ(k), kind = code.getX(k);
      if (kind===0) hidden += Number(y*1000>line(Math.atan2(x,z+.011))+15);
      if (kind===Hair && code.getY(k)===7) {
        const dx = x, dy = y-.157, dz = z+.012;
        hidden += Number((dx*n.getX(k)+dy*n.getY(k)+dz*n.getZ(k))/hypot(dx,dy,dz)<.1);
      }
    }
    if (hidden<3) kept.push(faces.getX(i),faces.getX(i+1),faces.getX(i+2));
  }
  geometry.setIndex(kept);
  // Open the eyes a little wider than the studio's usual sitter.
  for (let i=0; i<p.count; i++) {
    const z = p.getZ(i), y = p.getY(i)-.1318, u = (abs(p.getX(i))-.032)/.021;
    if (z>.045) p.setY(i,.1318+y*(1+.42*Math.exp(-u*u*u*u-(y/.0085)**2)));
  }
  return geometry;
}

function keyGeometry() {
  // The bow is an open wave folding back towards its own centre.
  const outline = new Shape();
  outline.moveTo(-.0045,.006);
  outline.bezierCurveTo(-.043,.013,-.041,.066,0,.069);
  outline.bezierCurveTo(.041,.066,.043,.013,.0045,.006);
  outline.lineTo(.0036,-.034); outline.lineTo(.0068,-.036); outline.lineTo(.0068,-.041); outline.lineTo(.0036,-.043);
  outline.lineTo(.0036,-.052); outline.lineTo(.023,-.052); outline.lineTo(.023,-.061); outline.lineTo(.0145,-.061);
  outline.lineTo(.0145,-.066); outline.lineTo(.021,-.066); outline.lineTo(.021,-.075); outline.lineTo(-.0036,-.075);
  outline.lineTo(-.0036,-.043); outline.lineTo(-.0068,-.041); outline.lineTo(-.0068,-.036); outline.lineTo(-.0036,-.034);
  outline.closePath();
  const eye = new Path();
  eye.moveTo(-.001,.0145);
  eye.bezierCurveTo(-.03,.018,-.029,.058,-.001,.06);
  eye.bezierCurveTo(.022,.058,.024,.034,.006,.032);
  eye.bezierCurveTo(-.006,.032,-.005,.045,.003,.045);
  eye.bezierCurveTo(-.017,.05,-.019,.024,.004,.0235);
  eye.bezierCurveTo(.016,.0235,.023,.027,.026,.031);
  eye.bezierCurveTo(.023,.021,.013,.015,-.001,.0145);
  outline.holes.push(eye);
  return new ExtrudeGeometry(outline,{depth:.004,bevelThickness:.0016,bevelSize:.0013,bevelSegments:3,curveSegments:18}).translate(0,0,-.002);
}

/* ------------------------------------------------------------------ */
/* Acting                                                               */
/* ------------------------------------------------------------------ */

// Wrist, direction of the fingers, direction of the palm, curl.
type Hold = [Point, Point, Point, number];
const holds: Record<Mood, [Hold, Hold]> = {
  idle:        [[[.137,1.1,.235],[-.8,-.06,.6],[-.12,.86,.48],.42],[[-.137,1.088,.24],[.8,-.05,.6],[.12,.86,.48],.42]],
  listening:   [[[.128,1.225,.2],[-.86,.42,-.16],[-.2,-.05,-.97],.22],[[-.125,1.05,.255],[.8,.02,.6],[.1,.9,.42],.46]],
  thinking:    [[[.265,1.3,.24],[-.2,.84,.46],[-.62,-.1,.72],.34],[[-.15,1.04,.24],[.78,.0,.62],[.1,.92,.36],.38]],
  speaking:    [[[.292,1.15,.235],[.42,.24,.86],[-.32,.9,.16],.18],[[-.285,1.09,.25],[-.3,.16,.92],[.3,.9,.2],.24]],
  'needs-you': [[[.135,1.215,.325],[-.42,.12,.86],[-.34,.92,.12],.26],[[-.135,1.215,.325],[.42,.12,.86],[.34,.92,.12],.26]],
  approved:    [[[.175,1.12,.31],[-.42,.05,.9],[-.05,.95,.2],.28],[[-.125,1.225,.2],[.86,.42,-.16],[.2,-.05,-.97],.2]],
  unbound:     [[[.24,.9,.15],[-.3,-.7,.6],[-.4,.2,.8],.2],[[-.24,.9,.15],[.3,-.7,.6],[.4,.2,.8],.2]],
};
const keyRest: Record<Mood, Point> = {
  idle:[0,1.222,.345], listening:[-.02,1.17,.36], thinking:[0,1.235,.345], speaking:[0,1.24,.35],
  'needs-you':[0,1.345,.45], approved:[.115,1.243,.405], unbound:[0,.42,0],
};

export function create(): Candidate {
  const root = new Group(), figure = new Group(), head = new Group();
  root.add(figure); figure.add(head);
  const accent = new Color(TONE.gilt), gold = new Color(0xffb649), amber = new Color(0xff9a1f), mint = new Color(TONE.mint);
  accent.copy(gold);
  const metal = gold.clone();
  const toRig = new Matrix4(), keyAt = v3(0,1.24,.34);
  const shared: Uniforms = {
    toRig:{value:toRig}, clock:{value:0}, level:{value:2}, dusk:{value:0}, voice:{value:0}, hush:{value:0},
    accent:{value:accent}, keyAt:{value:keyAt}, ghost:{value:0},
  };
  const project = () => { toRig.copy(root.matrixWorld).invert(); };
  function water(defines: Record<string,string|number>, extra: Uniforms = {}, side: typeof FrontSide | typeof DoubleSide = FrontSide) {
    return new ShaderMaterial({vertexShader,fragmentShader,side,transparent:true,depthWrite:false,
      defines:{RIPPLE:'.5',DENSITY:'.3',...defines},uniforms:{...shared,...extra}});
  }
  function add(parent: Object3D, item: Mesh, order: number) {
    item.renderOrder = order; item.frustumCulled = false; item.onBeforeRender = project;
    parent.add(item);
    return item;
  }
  // The skin settles depth first, so a clear body never shows its own far side
  // in fragments. Whatever is drawn before it remains suspended inside.
  function skin(parent: Object3D, geometry: BufferGeometry, defines: Record<string,string|number>, extra: Uniforms = {}, side: typeof FrontSide | typeof DoubleSide = FrontSide) {
    const depth = water({...defines,PREPASS:1},extra,side);
    depth.colorWrite = false; depth.depthWrite = true;
    add(parent,new Mesh(geometry,depth),3);
    return add(parent,new Mesh(geometry,water(defines,extra,side)),4);
  }

  const bones = Array.from({length:4},() => new Matrix4()), drag = new Vector2();
  skin(figure,figureGeometry(),{BODY:1,RIPPLE:'.22'},{bones:{value:bones}});
  head.position.set(0,1.496,.006); head.scale.setScalar(.95);
  // The face is dense enough to settle its own depth in a single pass.
  const visage = water({HEAD:1,RIPPLE:'.05'},{},DoubleSide);
  visage.depthWrite = true;
  add(head,new Mesh(headGeometry(),visage),3);
  const palm = handGeometry(), mirrored = palm.clone();
  mirrored.scale(-1,1,1);
  const order = mirrored.index!;
  for (let i=0; i<order.count; i+=3) { const a = order.getX(i); order.setX(i,order.getX(i+1)); order.setX(i+1,a); }
  const hands = [palm,mirrored].map(g => {
    const group = new Group(), curl = {value:.4};
    figure.add(group);
    skin(group,g,{HAND:1,RIPPLE:'.12'},{curl});
    return {group,curl};
  });

  const cols = 104, rows = 40, sheet = new BufferGeometry(), sheetUV = new Float32Array((cols+1)*(rows+1)*2), sheetIndex: number[] = [];
  for (let j=0; j<=rows; j++) for (let i=0; i<=cols; i++) {
    const k = j*(cols+1)+i;
    sheetUV[2*k] = i/cols; sheetUV[2*k+1] = j/rows;
    if (i<cols && j<rows) sheetIndex.push(k,k+cols+1,k+cols+2,k,k+cols+2,k+1);
  }
  sheet.setAttribute('position',new BufferAttribute(new Float32Array((cols+1)*(rows+1)*3),3));
  sheet.setAttribute('normal',new BufferAttribute(new Float32Array((cols+1)*(rows+1)*3),3));
  sheet.setAttribute('uv',new BufferAttribute(sheetUV,2)); sheet.setIndex(sheetIndex);
  add(figure,new Mesh(sheet,water({GOWN:1,INNER:1,RIPPLE:'.7',DENSITY:'.7'},{drag:{value:drag},layer:{value:.7}},DoubleSide)),1);
  skin(figure,sheet,{GOWN:1,RIPPLE:'.45',DENSITY:'.24'},{drag:{value:drag},layer:{value:1}},DoubleSide);

  // Currents rise from the pool, narrow through the waist and gather at the heart.
  for (let i=0; i<6; i++) {
    const path = new CatmullRomCurve3(Array.from({length:15},(_,j) => {
      const v = j/14, a = i*PI/3+v*4.7, r = lerp(.2,.045,smoothstep(v,0,.42))+.018*sin(v*PI*2+i);
      return v3(sin(a)*r-.04*(1-v)**3+.02*sin(PI*v),.05+v*(1.23+.022*i),cos(a)*r*.8);
    }));
    add(figure,new Mesh(new TubeGeometry(path,44,.0021,4),filament(shared,false)),2);
  }

  const current = tide(shared);
  const stream = water({STREAM:1,FREE:1,RIPPLE:'.8',DENSITY:'.55'},{});
  const behind = water({STREAM:1,FREE:1,RIPPLE:'.8',DENSITY:'.4'},{ghost:{value:1}});
  behind.depthFunc = GreaterDepth;
  add(figure,new Mesh(current.geometry,behind),5);
  stream.depthWrite = true;
  add(figure,new Mesh(current.geometry,stream),6);
  for (const line of current.threads) figure.add(line);

  const beads = new InstancedMesh(new SphereGeometry(1,6,5),water({FREE:1,RIPPLE:'0.',DENSITY:'.2'}),54);
  beads.instanceMatrix.setUsage(DynamicDrawUsage);
  add(figure,beads,7);

  const key = new Group();
  figure.add(key);
  const keySkin = new ShaderMaterial({
    uniforms:{...shared,accent:{value:metal}},
    vertexShader:`varying vec3 n,e; varying float h; void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;e=-p.xyz;h=position.y;gl_Position=projectionMatrix*p;}`,
    fragmentShader:`
      varying vec3 n,e; varying float h; uniform vec3 accent; uniform float clock;
      void main(){
        vec3 q=normalize(n); float f=abs(dot(q,normalize(e)));
        float s=pow(max(0.,dot(q,normalize(vec3(-.45,.6,.66)))),5.), run=pow(.5+.5*sin(h*55.-clock*2.6),10.);
        gl_FragColor=vec4(accent*(.62+.5*f)+vec3(1.,.93,.76)*(.55*s+.35*run+.4*pow(1.-f,3.)),1.);
        #include <colorspace_fragment>
      }`,
  });
  const blade = new Mesh(keyGeometry(),keySkin);
  blade.scale.setScalar(.92);
  key.add(blade);
  const gem = add(key,new Mesh(new SphereGeometry(.088,23,14),water({GEM:1,FREE:1,RIPPLE:'.12'})),9);
  const halo = glow(TONE.light,.42,.5), pin = glow(TONE.lightHot,.15,.35);
  halo.renderOrder = 10; pin.renderOrder = 10;
  key.add(halo,pin);
  // A question leaves the key in even rings. An answer sends one ring home.
  const calls = [0,1].map(() => {
    const ring = new Mesh(new TorusGeometry(1,.026,5,48),new MeshBasicMaterial({color:accent,transparent:true,depthWrite:false,opacity:0}));
    ring.renderOrder = 10; key.add(ring);
    return ring;
  });

  // The pool: ripples, gold light through them, and an edge that fades into the floor.
  const splash = {value:0}, breadth = {value:1};
  const pool = new Mesh(new CircleGeometry(.585,96),new ShaderMaterial({
    transparent:true, depthWrite:false, uniforms:{...shared,splash,breadth},
    vertexShader:`varying vec2 q; void main(){q=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec2 q; uniform float clock,splash,voice,breadth; uniform vec3 accent; ${common}
      void main(){
        float r=length(q)/breadth, a=atan(q.y,q.x);
        float bank=.545+.018*sin(a*3.+clock*.3)+.012*sin(a*7.-clock*.4);
        float d=r*78.-clock*2.4+.5*sin(a*4.);
        float wave=sin(d), ring=pow(.5+.5*wave,9.);
        float net=caustic(q*13.+.09*wave*normalize(q+.0001),clock*.6);
        float inside=smoothstep(bank,bank-.09,r), lip=exp(-pow((r-bank+.012)/.006,2.));
        float burst=splash*exp(-pow((r-.56*(1.-splash*.75))/.022,2.));
        vec3 c=vec3(.015,.11,.23)+vec3(.35,.75,.95)*(.2*ring+.8*lip)+accent*(1.35*net+burst+.3*voice*ring);
        gl_FragColor=vec4(c,clamp(inside*(.4+.75*net+.25*ring)+lip*.7+burst,0.,.96));
        #include <colorspace_fragment>
      }`,
  }));
  pool.rotation.x = -PI/2; pool.position.y = .005;
  root.add(pool);
  const shaft = add(root,new Mesh(new CylinderGeometry(.5,.3,1.55,72,1,true),new ShaderMaterial({
    transparent:true, depthWrite:false, side:DoubleSide, blending:AdditiveBlending, uniforms:shared,
    vertexShader:`varying vec2 u; varying vec3 n,e; void main(){u=uv;vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;e=p.xyz;gl_Position=projectionMatrix*p;}`,
    fragmentShader:`
      varying vec2 u; varying vec3 n,e; uniform float clock,dusk; uniform vec3 accent;
      void main(){
        float a=u.x*6.2831853, f=abs(dot(normalize(n),normalize(e)));
        float beam=pow(.5+.5*sin(a*9.+clock*.23+1.7*sin(a*4.-clock*.17)),4.)+.5*pow(.5+.5*sin(a*23.-clock*.3),7.);
        gl_FragColor=vec4(mix(accent,vec3(.25,.65,1.),.35+.5*u.y),beam*pow(1.-u.y,2.)*smoothstep(.0,.6,f)*(.11+.06*dusk));
        #include <colorspace_fragment>
      }`,
  })),0);
  shaft.position.y = .78;
  const aura = glow(0x3b8fd8,1.5,.2);
  aura.position.set(0,1.1,-.2); aura.renderOrder = -1;
  root.add(aura);

  const wrist = v3(), aim = v3(), face = v3(), shoulder = v3(), elbow = v3(), dir = v3(), pole = v3(), sideways = v3();
  const turn = new Quaternion(), basis = new Matrix4(), matrix = new Matrix4(), one = v3(1,1,1), spot = v3(), size = v3();
  const tail = v3(), anchor = v3(), nape = v3(-.06,.23,-.095), restKey = v3(), noTurn = new Quaternion(), ride = v3();
  const restUpper = ELBOW.clone().sub(SHOULDER).normalize(), restFore = WRIST.clone().sub(ELBOW).normalize();
  const from = v3(), pivot = v3();
  let lag = 0, rideAt = .06, last: Mood = 'idle';

  function limb(target: Matrix4, s: number, rest: Vector3, origin: Vector3, to: Vector3, heading: Vector3) {
    from.set(rest.x*s,rest.y,rest.z);
    pivot.set(origin.x*s,origin.y,origin.z);
    turn.setFromUnitVectors(from,heading);
    target.compose(to,turn,one).multiply(matrix.makeTranslation(-pivot.x,-pivot.y,-pivot.z));
  }

  return {root,update(f) {
    const w = f.weight, moving = !f.reduced, t = moving ? f.time : 1.4;
    const voice = moving ? f.voice : .5*w.speaking, beat = moving ? f.beat : 0;
    const wait = w['needs-you'], away = w.unbound;
    const arrive = smoothstep(f.presence,0,1), body = arrive*(1-smoothstep(away,.12,.94));
    root.visible = f.presence>.001;
    shared.clock.value = t; shared.dusk.value = f.night; shared.voice.value = voice; shared.hush.value = w.listening;
    shared.level.value = body>.998 ? 2.2 : body*1.95-.02;
    accent.copy(gold).lerp(amber,wait).lerp(mint,w.approved);
    metal.copy(gold).lerp(amber,wait);

    const breath = sin(t*1.35), sway = sin(t*.62);
    const travel = moving ? f.travel.x : 0;
    lag = f.dt>0 && moving ? MathUtils.damp(lag,travel,5,f.dt) : travel;
    figure.rotation.set(.018*w.listening+.03*beat*w.approved,.035*sway+.12*w.listening*f.look.yaw-.1*w.thinking,-.03*lag+.006*sway);
    figure.position.y = .004*breath;
    drag.set(-lag*.1,moving ? -f.travel.z*.08 : 0);

    // The head follows the thing in hand, then gives its full attention to you.
    const attend = .2*w.idle+.85*w.listening+.62*w.speaking+.7*wait+.55*w.approved;
    head.rotation.set(
      .1*w.idle+.03*w.listening-.05*w.thinking+.02*wait+.07*w.approved+.2*beat*w.approved-.05*voice+f.look.pitch*attend*.7+.012*breath,
      -.12*w.idle+.05*w.speaking*sin(t*1.7)+.3*w.thinking+f.look.yaw*attend+.03*sway,
      -.045*w.idle-.17*w.listening+.09*w.thinking+.05*wait+.012*sin(t*.8),'YXZ');
    anchor.copy(nape).multiplyScalar(.95).applyEuler(head.rotation);
    anchor.x -= nape.x*.95; anchor.y -= nape.y*.95; anchor.z -= nape.z*.95;

    tail.set(0,0,0);
    hands.forEach(({group,curl},i) => {
      const s = i ? -1 : 1;
      wrist.set(0,0,0); aim.set(0,0,0); face.set(0,0,0);
      let close = 0;
      for (const mood of MOODS) {
        const k = w[mood];
        if (k<.0005) continue;
        const [p,d,n,c] = holds[mood][i];
        wrist.x += p[0]*k; wrist.y += p[1]*k; wrist.z += p[2]*k;
        aim.x += d[0]*k; aim.y += d[1]*k; aim.z += d[2]*k;
        face.x += n[0]*k; face.y += n[1]*k; face.z += n[2]*k;
        close += c*k;
      }
      wrist.y += .005*sin(t*1.35-.5)+.004*s*sin(t*.8);
      if (i===0) {
        // One finger follows the key around while she considers where it belongs.
        wrist.x += w.thinking*.022*cos(t*1.4); wrist.y += w.thinking*.022*sin(t*1.4);
      }
      wrist.y += w.speaking*(.017*sin(t*2.1+i*1.7)+.028*voice*(i?.5:1));
      wrist.x += s*w.speaking*.016*sin(t*1.6+i);
      wrist.z += .012*beat*wait;
      curl.value = close+.05*sin(t*1.1+i)-.12*voice;

      shoulder.set(SHOULDER.x*s,SHOULDER.y+.003*breath,SHOULDER.z);
      dir.subVectors(wrist,shoulder);
      const reach = min(dir.length(),(UPPER+FORE)*.992);
      dir.normalize();
      wrist.copy(shoulder).addScaledVector(dir,reach);
      pole.set(s*.34,-1,-.3);
      pole.addScaledVector(dir,-pole.dot(dir)).normalize();
      const along = (UPPER*UPPER-FORE*FORE+reach*reach)/(2*reach);
      elbow.copy(shoulder).addScaledVector(dir,along).addScaledVector(pole,sqrt(max(0,UPPER*UPPER-along*along)));
      limb(bones[i*2],s,restUpper,SHOULDER,shoulder,dir.subVectors(elbow,shoulder).normalize());
      limb(bones[i*2+1],s,restFore,ELBOW,elbow,dir.subVectors(wrist,elbow).normalize());
      aim.normalize();
      face.addScaledVector(aim,-face.dot(aim)).normalize();
      sideways.crossVectors(aim,face);
      basis.makeBasis(sideways,aim,face);
      group.position.copy(wrist);
      group.quaternion.setFromRotationMatrix(basis);
      group.scale.setScalar(1.09);
    });

    restKey.set(0,0,0);
    for (const mood of MOODS) { const p = keyRest[mood], k = w[mood]; restKey.x += p[0]*k; restKey.y += p[1]*k; restKey.z += p[2]*k; }
    tail.set(restKey.x*.7,restKey.y-1.235,(restKey.z-.345)*.55).multiplyScalar(1-away);
    tail.y = clamp(tail.y,-.06,.04);
    current.update(t,w,tail,anchor,smoothstep(f.presence,.05,.62),voice,lag,max(away,1-smoothstep(f.presence,.42,.98)));

    // While she thinks, the key rides the full tide, then comes home.
    if (last!==f.mood && f.mood==='thinking') rideAt = .98;
    last = f.mood;
    if (moving && w.thinking>.01) rideAt = (rideAt-f.dt*.17*w.thinking+1)%1;
    const journey = moving ? .1+.86*(.5-.5*cos(rideAt*2*PI)) : .27;
    current.sample(journey,ride,0,.6);
    const inward = min(1,.49/hypot(ride.x,ride.z)); ride.x *= inward; ride.z *= inward;
    ride.y = min(ride.y,1.72);
    key.position.copy(restKey).lerp(ride,smoothstep(w.thinking,.05,.95));
    key.position.y += .009*sin(t*1.15)*(1-.8*w.approved)-.035*beat*w.approved;
    key.rotation.set(.12*sin(t*.7)-.18*w.approved,.5*sin(t*.55)*(1-wait)+.2,.28-.1*wait+.5*w.thinking*sin(t*1.3)+.45*w.approved);
    const shown = smoothstep(f.presence,.72,1);
    key.scale.setScalar(max(.0001,shown*(1-.12*w.thinking)*(1+.1*beat*wait)));
    gem.scale.set(1+.03*sin(t*2.1),1+.03*cos(t*2.1),1);
    halo.material.color.copy(accent); halo.material.opacity = .42-.27*w.approved+.1*sin(t*1.3)+.25*wait*(.5+.5*sin(t*2.6))+.35*beat;
    keyAt.copy(key.position);
    calls.forEach((ring,i) => {
      const u = moving ? (t*.42+i*.5)%1 : .25+.5*i, reply = w.approved*beat;
      ring.scale.setScalar(.096+.085*u); ring.rotation.z = -key.rotation.z; ring.rotation.y = -key.rotation.y;
      ring.material.color.copy(accent);
      ring.material.opacity = wait*(1-u)*smoothstep(u,0,.15)+(i ? 0 : reply*.9);
      ring.visible = ring.material.opacity>.003;
    });

    for (let i=0; i<beads.count; i++) {
      const q = (i*.618034)%1, r = (i*.7548777)%1;
      let s: number;
      if (i<30) {
        // Drops that keep pace beside the current.
        const u = (q+t*(.018+.012*r))%1;
        current.sample(u,spot,1.5*sin(i*2.1+t*.5),1.5*cos(i*1.3-t*.4));
        s = (.0028+.0062*r*r)*sin(PI*u)*smoothstep(f.presence*1.1-u,0,.1);
      } else {
        // And those the projection lifts out of the pool.
        const u = (q+t*(.05+.03*r))%1, a = i*2.4+t*.18+u*1.6, reach = lerp(.42,.27,u);
        spot.set(sin(a)*reach,.02+u*.82,cos(a)*reach);
        s = (.0025+.006*r*r)*sin(PI*u)*arrive;
      }
      const limit = min(1, .578 / max(.001, hypot(spot.x, spot.z)));
      spot.x *= limit;
      spot.z *= limit;
      size.set(s,s*(1+.25*sin(t*3+i)),s);
      beads.setMatrixAt(i,basis.compose(spot,noTurn,size));
    }
    beads.instanceMatrix.needsUpdate = true;
    const spread = lerp(.55,1,arrive);
    breadth.value = spread;
    splash.value = beat;
    pool.scale.setScalar(1);
    aura.material.opacity = .2*body+.05*arrive;
  }};
}
