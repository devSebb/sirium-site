import {
  BackSide,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { aurora, type LookRoles } from '../../tokens';
import type { LookRig } from '../look/LookRig';

/** Seeded, tileable value field shared by high cloud, the mountain faces and the Orbital. */
function weather() {
  let seed = 729;
  const values = new Uint8Array(256 * 256);
  for (let i = 0; i < values.length; ++i) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    values[i] = seed >>> 24;
  }
  const field = new DataTexture(values, 256, 256, RedFormat);
  field.wrapS = field.wrapT = RepeatWrapping;
  field.magFilter = LinearFilter;
  field.minFilter = LinearMipmapLinearFilter;
  field.generateMipmaps = true;
  field.needsUpdate = true;
  return field;
}

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
  gl_Position = p.xyww;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uTop, uMid, uHor, uSun, uGnd, uAcc, uShade, uSpire, uLights, uAurA, uAurB;
uniform vec3 uCloud, uShadow, uSunDir;
uniform sampler2D uField;
uniform float uSunSize, uStars, uLamps, uOpacity, uTime, uDusk;
uniform vec2 uRingU, uRingV;
uniform float uIncline;
uniform vec2 uHub;
varying vec3 vDir;

const float TURN = 6.2831853;
const mat2 ROT = mat2(0.8,0.6,-0.6,0.8);
float grain(vec2 p) { return texture2D(uField, p/256.).r; }
float noise(vec2 p) {
  vec2 f = fract(p);
  return grain(floor(p) + f*f*(3.-2.*f) + .5);
}
float fbm(vec2 p) {
  float v = noise(p) * .46;
  p = ROT*p*2.04; v += noise(p)*.24;
  p = ROT*p*2.11; v += noise(p)*.14;
  p = ROT*p*2.03; v += grain(p)*.085;
  p = ROT*p*2.17; v += grain(p)*.05;
  p = ROT*p*2.05; v += grain(p)*.025;
  return v;
}
float sq(float x) { return x*x; }
float line(float v, float r, float aa) {
  return (1. - smoothstep(max(0., r-aa), r+aa, abs(v))) * min(1., r/aa);
}

// A stereographic star field, with a soft blue-green veil at high elevations.
vec3 firmament(vec3 d, float px) {
  vec2 p = d.xz / (d.y + 1.);
  vec2 cell = floor(p * 48.) + .5;
  vec2 j = vec2(grain(cell),grain(cell+17.))-.5;
  float dist = length(p*48.-cell-.82*j)*(1.+d.y)/48.;
  float mag = grain(cell+31.);
  float bright = pow(mag, 24.);
  float spot = exp(-sq(dist / (px*.7 + .00065*bright)));
  vec3 tint = mix(uLights, uSun, .16+.84*grain(cell+61.));
  vec3 stars = tint * (spot*(.12+bright*2.5) + .11*bright*exp(-sq(dist/.0026)));
  float band = d.y + .22*d.x -.47 - .32*(fbm(p*7.)-.5);
  vec3 aurora = mix(uAurA,uAurB,smoothstep(-.21,.18,band));
  float veil = .02 * exp(-sq(band*6.)) * fbm(vec2(p.x*70.,p.y*24.));
  return uStars * (stars + aurora*veil) * smoothstep(.04,.31,d.y);
}

// The Orbital follows a curved path over the two opposite horizons. Compute
// its phase in world space so even the lit settlements stay fixed through turns.
vec3 orbital(vec3 sky, vec3 d) {
  if(d.y<0. || d.y>.57) return sky;
  vec2 v = normalize(vec2(dot(d.xz,uRingU),dot(d.xz,uRingV)));
  // The lit edge rises to the east above the portico and sinks toward the
  // far mountains. Its width narrows on the opposite side of the habitat.
  float rise = max(0.,v.y);
  float slope = uIncline - .64*sq(v.x) - .049*v.x - .228*max(0.,-v.y);
  slope += (.206*v.x - .023)*rise;
  float q = (d.y-length(d.xz)*slope)/(.035+.002*v.y);
  // Place the angular seam on the buried side, clear of the two visible arcs.
  float u = atan(-v.y, v.x) / TURN + .25;
  float aq = abs(q);
  float aa = clamp(fwidth(q)*.74,.002,.25);
  float du = clamp(fwidth(u),.00001,.002);
  if(aq>1.65) return sky;

  float fade = smoothstep(.035,.32,d.y);
  float seen = mix(.36,.91,fade)*mix(.96,1.,uLamps);
  vec3 light = mix(uSun,uLights,.35+.6*uLamps);
  // The upper and lower edge have different finishes, like a brass inlay in stone.
  float trim = line(aq-.975,.025,aa);
  float filament = line(aq-1.12,.008,aa);
  float guide = line(aq-1.18,.004,aa);
  float halo = .19*exp(-sq((aq-.963)*8.))+.05*exp(-sq((aq-1.)*3.));
  float arc = u*32.;
  float bay = fract(arc);
  float join = min(bay,1.-bay);
  float id = floor(arc);
  float gates = line(join,.006,du*26.);
  float rib = line(join,.022,du*26.);
  float strut = line(fract(arc*8.+.5)-.5,.025,du*195.);
  float end = smoothstep(.755,.78,aq);
  float section = grain(vec2(id,1.)+.5);

  // Glaciers, islands, reservoirs and fine luminous settlement along a shore.
  vec2 uv = vec2(u*512., q*2.8);
  float height = fbm(uv + 2.);
  float coast = smoothstep(.47,.52,height);
  float city = smoothstep(.475,.58,height)*(1.-smoothstep(.6,.67,height));
  float tiles = grain(uv*9.);
  vec3 sea = mix(uShade,uMid,.3)*(.55 + .6*height);
  vec3 land = mix(uGnd,uShade,.64)*(.55 + .65*grain(uv*12.));
  vec3 ground = mix(sea,land,coast);
  float mist = smoothstep(.48,.75,fbm(uv*vec2(.56,.85)+20.));
  ground = mix(ground,uAcc,mist*(.45-.38*uStars));
  ground *= 1.-.36*smoothstep(.5,.75,q);
  ground += light*(.19+2.15*uLamps)*city*pow(tiles,3.);
  vec3 rail = mix(uShade,uAcc,step(0.,q))*(.8 + section*.4);
  ground = mix(ground,rail,end*.76);
  // Recessed ribs each cast a line of shade on the habitat.
  float lintel = line(join,.038,du*27.);
  ground *= 1.-.24*lintel;
  ground = mix(ground,uShade*.53,rib*.7);
  ground = mix(ground,uAcc,gates*.79);
  ground += uAcc*strut*(.17+.37*end);
  ground += light*line(aq-.82,.01,aa)*(.49+.61*uLamps);
  ground += uAcc * line(aq-.72,.015,aa)*.58;
  ground += uAcc * line(aq-.89,.009,aa)*.32;
  // On the unfinished side, only the trusses span the two rails.
  float frame = line(fract(arc*8.+.45*q)-.5,.051,du*180.+aa*.5);
  float open = smoothstep(.415,.42,u)*(1.-smoothstep(.451,.455,u));
  float opacity = mix(1.,clamp(end+frame+strut+rib,0.,1.),open);
  float body = line(q,1.,aa);
  vec3 col = mix(sky,ground,body*opacity*seen);
  col += (uAcc*.48*guide + light*(.91*trim + .68*filament + halo)) * seen;

  // Paired beacons and the occasional reflection passing along the sunward rail.
  vec2 toLamp = vec2((bay-.5)*5.61,aq-.95);
  float spot = length(toLamp);
  float glint = pow(.5+.5*cos(uTime*.62+section*28.),5.);
  float glow = (.7+glint)*exp(-sq(spot*5.)) + 3.*exp(-sq(spot*23.));
  glow += .44*glint*exp(-abs(toLamp.x)*2.-abs(toLamp.y)*32.);
  float trace = fract(arc*.25 + uTime*.016);
  float runner = exp(-sq((trace-.5)*21.)-sq((q+.817)*17.));
  return col + light*(glow+runner)*seen;
}

// Two heights of cloud. Project both onto a curved deck to compress them
// toward the horizon without a seam at the zenith or the back of the sky.
vec3 clouds(vec3 col, vec3 d, float sunward) {
  vec2 p = d.xz / (d.y+.16);
  vec2 wind = vec2(.004,.001)*uTime;
  vec2 high = p * vec2(2.1,4.8) - wind*.6;
  float streak = fbm(high+noise(high*.49)*.75);
  col = mix(col,uCloud,smoothstep(.44,.79,streak)*.36);
  vec2 uv = p*2.56 + vec2(17.,11.) - wind;
  vec2 furl = vec2(noise(uv*3.),noise(uv*3.1+6.))-.5;
  float roll = fbm(uv + furl*.29) + .048*(grain(uv*24.)-.5);
  float edge = noise(uv*2.+.85);
  float mass = smoothstep(.53,.79,roll+.046*(edge-.5));
  float opacity = smoothstep(.465,.745,roll) * (.45 + .37*mass);
  float front = smoothstep(.1,.93,noise(uv*.92 + uSunDir.xz*.28));
  vec3 lit = mix(uCloud,uShadow,.25*front + .52*mass);
  float rim = smoothstep(.23,.85,noise(uv*2.+uSunDir.xz*.32));
  lit += uCloud * (.14+.26*rim+.46*sunward) * (1.-mass);
  return mix(col,lit,opacity*smoothstep(.015,.135,d.y));
}

// Each far range has a separate silhouette, sharp eroded folds and a thin,
// sun-facing snowline. Haze gathers in the valleys between the layers.
vec3 range(vec3 col, vec2 dir, float y, float layer, float px) {
  vec2 uv = dir*(5.3+layer*1.7) + layer*32.;
  float n = fbm(uv);
  float top = .063-.038*layer+(n-.48)*(.21-layer*.052);
  if(y>top+px) return col;
  float depth = top-y;
  vec2 face = vec2(length(uv - 2.7)*9.,y*83.);
  float cracks = noise(face*2.4)*.63 + grain(face*4.7)*.37;
  float fold = fbm(face+vec2(y*34.+cracks*.51,0.));
  float crest = smoothstep(.078,.14,y+.095*(fold-.5)-.06*cracks);
  float facet = smoothstep(.26,.78,.72*fold+.28*cracks);
  float ridge = smoothstep(.6,.86,fold);
  vec3 mountain = mix(uShade,uSpire,.08+layer*.42)*(.5+.74*facet);
  mountain = mix(mountain,uCloud,crest*.62);
  mountain += .027*ridge*uCloud*(1.-uStars);
  vec3 haze = mix(uHor,uMid,.47);
  mountain = mix(mountain,haze,.45-.155*layer+.38*smoothstep(0.,.117,depth));
  if(layer>.5 && uLamps>0.) {
    // Points of light gather at the foot of the inhabited ranges.
    float road = exp(-sq((y+.008*layer+.011*(fold-.5))*230.));
    float homes = pow(grain(face*10.),7.) * smoothstep(.21,.89,cracks);
    mountain += uLights*.84*road*homes*uLamps;
  }
  return mix(col,mountain,smoothstep(-px,px,depth));
}

// Distant sister gate, seen between ridges to the west.
vec3 gate(vec3 col, vec2 dir, float y, float px) {
  float x = length(dir-uHub);
  if (x>.06 || y>.2) return col;
  float edge = length(vec2(x,max(y-.108,0.)));
  float arch = line(edge-.033,.005,px);
  float glint = line(edge-.027,.0012,px);
  return mix(col,mix(uSpire,uHor,.36),arch)+uLights*glint*(.17+.58*uLamps);
}

void main() {
  vec3 d = normalize(vDir);
  float px = max(length(dFdx(d)),length(dFdy(d)));
  float y = max(d.y,0.);
  float r = length(d-uSunDir);
  float sunward = max(0.,1.-.52*r);
  vec3 zenith = mix(uMid,uTop,smoothstep(.07,.565,y));
  vec3 col = mix(zenith,uHor,exp(-y*6.7));
  col += uSun * (.08+.17*uDusk) * sunward * exp(-y*4.3) * (1.-uStars*.93);
  col += uSun * (.36+.73*uDusk-.32*uStars)*exp(-r*4.4);
  col += uSun * .33 * exp(-r*15.);
  float disk = line(r,uSunSize,px);
  col += uSun * (1.3+.64*uDusk) * disk;
  if (uStars>.001 && y>.035) col += firmament(d,px);
  col = orbital(col,d);
  if (y>.01) col = clouds(col,d,sunward);
  if (d.y<-.06) {
    col = uHor*.82+uMid*.041;
  } else if (d.y<.19) {
    vec2 dir = normalize(d.xz);
    col = range(col,dir,d.y,0.,px);
    col = gate(col,dir,d.y,px);
    col = range(col,dir,d.y,1.,px);
    col = range(col,dir,d.y,2.,px);
    // Fade into the same atmospheric colour as the far edge of the sea.
    col = mix(col,uHor*.82+uMid*.041,smoothstep(.013,.056,-d.y));
    col = mix(col,uHor,.15*exp(-abs(d.y)*26.)*smoothstep(-.06,-.03,d.y));
  }
  gl_FragColor = vec4(col,uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Subpixel dither keeps the sky gradient smooth on 8-bit screens.
  float dither = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  gl_FragColor.rgb += (dither-.5)/255.;
}
`;

export interface SkyComposition {
  /** Direction of the elevated side of the Orbital, measured from +X toward -Z. */
  peakAzimuth: number;
  /** Inclination of its plane in degrees. */
  peakElevation: number;
  /** Azimuth of the far Hub, degrees. */
  hubAzimuth: number;
}

const DEG = Math.PI / 180;

export class Sky {
  readonly mesh: Mesh;
  /** Shared with the directional light casting the shadows. */
  readonly sunDirection = new Vector3(0, 1, 0);
  private readonly material: ShaderMaterial;

  constructor(rig: LookRig, composition: SkyComposition) {
    // Measure the crown of the arc from the eastern horizon.
    const az = (90 - composition.peakAzimuth) * DEG;
    const el = composition.peakElevation * DEG;
    const hub = composition.hubAzimuth * DEG;
    const colour = (key: keyof LookRoles['sky']) => ({
      value: rig.bind(new Color(), (r) => r.sky[key]),
    });
    this.material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: BackSide,
      depthWrite: false,
      transparent: true,
      uniforms: {
        uTop: colour('top'),
        uMid: colour('mid'),
        uHor: colour('horizon'),
        uGnd: colour('ground'),
        uSun: colour('sun'),
        uAcc: colour('ring'),
        uShade: colour('ringShade'),
        uSpire: colour('spire'),
        uLights: colour('lights'),
        uCloud: colour('cloud'),
        uShadow: colour('cloudShadow'),
        uAurA: { value: new Color(aurora.from) },
        uAurB: { value: new Color(aurora.to) },
        uSunDir: { value: this.sunDirection },
        uField: { value: weather() },
        uSunSize: { value: 0 },
        uDusk: { value: 0 },
        uStars: { value: 0 },
        uLamps: { value: 0 },
        uOpacity: { value: 1 },
        uTime: { value: 0 },
        uRingU: { value: [Math.cos(az), Math.sin(az)] },
        uRingV: { value: [Math.sin(az), -Math.cos(az)] },
        uIncline: { value: Math.sin(el) },
        uHub: { value: [Math.sin(hub), -Math.cos(hub)] },
      },
    });
    const u = this.material.uniforms;
    rig.level({ day: 0.023, dusk: 0.038, night: 0.019 }, (v) => (u.uSunSize.value = v));
    rig.level({ day: 0, dusk: 1, night: 0 }, (v) => (u.uDusk.value = v));
    rig.level({ day: 0, dusk: 0.06, night: 1 }, (v) => (u.uStars.value = v));
    rig.level({ day: 0, dusk: 0.44, night: 1 }, (v) => (u.uLamps.value = v));

    this.mesh = new Mesh(new SphereGeometry(1, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  update(elapsedSeconds: number): void {
    this.material.uniforms.uTime.value = elapsedSeconds;
  }

  setOpacity(amount: number): void {
    this.material.uniforms.uOpacity.value = amount;
  }
}
