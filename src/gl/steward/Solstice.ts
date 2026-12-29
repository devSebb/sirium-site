import {
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { lerp, pchip, smoothstep } from '../../math';
import portrait from './solstice.webp';

// The motion study uses the illustrated plate as a projection. Keep its pixel
// coordinates throughout the sculpt and anchor the finished figure in metres.
const UNIT = 0.00064;
const jaw = pchip(
  [218, 336, 388, 399, 402, 407, 414, 424, 453, 480, 508, 536, 558, 566, 583, 601, 623, 639, 675, 784],
  [467, 460, 454, 452, 393, 403, 430, 446, 471, 496, 515, 523, 521, 517, 494, 467, 447, 445, 427, 409],
);

function skull(x: number, y: number) {
  const relief = (u: number, v: number, w: number, h: number) =>
    Math.exp(-(((x - u) / w) ** 2 + ((y - v) / h) ** 2));
  const dome = 194 * Math.sqrt(Math.max(0.024, 1 - ((x - 500) / 255) ** 2 - ((y - 267) / 296) ** 2));
  const hair = 37 * relief(619, 140, 126, 84) + 33 * relief(432, 118, 137, 96);
  const temples = 38 * relief(602, 317, 96, 165) - 47 * relief(353, 330, 45, 114);
  const brow = 14 * relief(510, 258, 94, 23) + 16 * relief(625, 276, 42, 19);
  const orbits = 16 * relief(490, 301, 44, 22) + 20 * relief(612, 320, 31, 24);
  const cheeks = 14 * relief(471, 357, 53, 32) + 12 * relief(619, 377, 36, 31);
  const nose = 52 * relief(572, 371, 29, 56) + 19 * relief(565, 392, 40, 24);
  const chin = 36 * relief(553, 425, 79, 43) + 58 * relief(534, 488, 74, 51) + 53 * relief(639, 406, 48, 49);
  return dome + hair + temples + brow - orbits + cheeks + nose + chin;
}

function jacket(x: number, y: number) {
  const rib = smoothstep(454, 722, y);
  const arm = smoothstep(226, 304, Math.abs(x - 507)) * smoothstep(705, 1080, y);
  const radius = 116 + rib * (242 - 107 * smoothstep(816, 1226, y) + 84 * smoothstep(1240, 1500, y));
  const chest = (110 + rib * 78) * Math.sqrt(Math.max(0.026, 1 - ((x - 521) / radius) ** 2));
  const knot = 33 * Math.exp(-(((x - 520) / 82) ** 2 + ((y - 642) / 110) ** 2));
  const lapel = 23 * Math.exp(-(((x - 466 - 0.55 * (y - 750)) / 21) ** 2 + ((y - 748) / 110) ** 2));
  const sleeve = 93 * Math.sqrt(Math.max(0.06, 1 - ((Math.abs(x - 510) - 377) / 116) ** 2));
  return lerp(chest + knot + lapel, sleeve - 66 * smoothstep(951, 1343, y), arm);
}

function surface(head: boolean) {
  const mesh = head ? new PlaneGeometry(1, 1, 96, 68) : new PlaneGeometry(1, 1, 72, 68);
  const { position, uv } = mesh.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = head ? 218 + 566 * uv.getX(i) : 1024 * uv.getX(i);
    const v = 1 - uv.getY(i);
    const y = head ? v * jaw(x) : lerp(362, 1536, v);
    const depth = head ? skull(x, y) : jacket(x, y);
    position.setXYZ(i, (x - 512) * UNIT, (2850 - y) * UNIT, depth * UNIT);
    uv.setXY(i, x, y);
  }
  return mesh;
}

const vertexShader = /* glsl */ `
uniform float seconds;
uniform float attention;
varying vec2 pixel;
void main() {
  pixel = uv;
  vec3 p = position;
  #ifdef PORTRAIT
    vec2 brow = (pixel - vec2(509.,260.)) / vec2(62.,28.);
    p.y += .0032 * attention * exp(-dot(brow,brow));
    float hair = 1. - smoothstep(108.,210.,pixel.y);
    p.x += .0023 * hair * sin(seconds*2.72 + pixel.x*.007);
    p.y += .0015 * hair * sin(seconds*2.25 + pixel.x*.013);
  #else
    float breath = (1.-smoothstep(532.,1300.,pixel.y)) * sin(seconds*1.83);
    p.x *= 1. + .007 * breath;
    p.y += .0032 * breath;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;

const fragmentShader = /* glsl */ `
uniform sampler2D plate;
uniform float seconds;
uniform float blink;
uniform float glance;
uniform float presence;
uniform float radiance;
uniform float night;
uniform float thinking;
varying vec2 pixel;

float bell(float x) { return exp(-x*x); }

// The iris moves beneath the upper eyelid. Preserve the original drawing at rest.
vec3 eye(vec3 original, bool farEye) {
  vec2 d = pixel - (farEye ? vec2(610.,321.) : vec2(496.,301.));
  float x = d.x / (farEye ? 23.6 : 30.);
  float y = d.y - x*(farEye ? 4. : 5.);
  float arch = max(0.,1.-x*x);
  float bottom = 10.65 * pow(arch,.65)+.95;
  float top = mix(-10.5*sqrt(arch)-.6, bottom-1., blink);
  vec2 irisPos = d + vec2(1.5-8.4*glance,1.25-2.3*abs(glance));
  if (farEye) irisPos.x /= .93;
  float r = length(irisPos);
  vec3 iris = mix(vec3(.056,.018,.012),vec3(.373,.163,.045),clamp((irisPos.y+4.)/14.,0.,1.));
  iris = mix(vec3(.032,.012,.011),iris,smoothstep(5.,6.35,r)) * (1.-.45*smoothstep(10.,13.,r));
  vec3 sclera = mix(iris, vec3(.79,.50,.283), smoothstep(11.9,13.55,r));
  sclera *= .69 + .31*smoothstep(top,top+6.,y);
  sclera += vec3(1.,.89,.55)*1.33*bell(length(irisPos-vec2(2.6,-3.8))/1.25);
  vec3 skin = vec3(.36,.154,.059) + vec3(.33,.188,.092)*bell((y+2.)/9.)*sqrt(arch);
  vec3 col = mix(skin,sclera,smoothstep(top-1.,top+.42,y)*(1.-smoothstep(bottom-.4,bottom+1.,y)));
  col = mix(col,vec3(.119,.046,.019),.98*bell((y-top+.28)/1.72));
  float mask = (1.-smoothstep(.89,1.11,abs(x))) * smoothstep(-12.9*sqrt(arch)-2.,-10.*sqrt(arch)-1.,y)
             * (1.-smoothstep(bottom+.15,bottom+2.,y));
  return mix(original,col,mask*max(blink,abs(glance)));
}

void main() {
  vec3 ink = texture2D(plate, vec2(pixel.x/1024.,1.-pixel.y/1536.)).rgb;
  float x = pixel.x;
  float y = pixel.y;
  float opacity = presence;
  #ifdef PORTRAIT
    if (y > 279. && y < 343. && x > 450. && x < 645.) ink = eye(ink,x>560.);
    // A bright reflection travels across the two rims when he looks up.
    float sweep = 402. + 346. * smoothstep(.04,.36,fract(seconds*.134));
    ink += vec3(.42,.37,.26)*smoothstep(.61,.95,ink.r)*bell((x-sweep)/10.)*bell((y-346.)/51.);
    ink *= 1. + .024*cos(x*.017+seconds*1.85);
  #else
    // Fill behind the moving chin, ending inside the high collar.
    if (y < 565.) {
      if (x >= 401. && x < 586.) {
        float shadow = .23+.085*sin((x-420.)*.047)+.045*sin(x*.118+y*.059);
        float rim = .39*bell((x-405.+(y-450.)*.14)/6.4)+.16*bell((x-581.+(y-472.)*.15)/5.);
        float neck = 561. - .0068*(x-511.)*(x-511.);
        ink = mix(vec3(1.,.445,.18)*(shadow+rim),ink,smoothstep(neck-24.,neck,y));
      } else if (y < 465.) discard;
    }
    opacity *= 1. - smoothstep(1420.,1508.,y)*smoothstep(266.,324.,x)*(1.-smoothstep(710.,746.,x));
    opacity *= 1. - smoothstep(1458.,1535.,y);
    float rush = bell((y-1640.+1380.*fract(seconds*.54))/96.);
    ink *= 1. + .052*cos(x*.007+seconds*2.+y*.001) + .36*thinking*rush;
  #endif
  // The plate stores display-referred colour on optical black. Key it before
  // linearising, so fine dark strands survive mip filtering on distant shots.
  // Lift the reflected light around the silhouette without cutting holes in
  // deep folds or the pupils. A coarser mip supplies the local light level.
  vec3 light = texture2D(plate,vec2(x/1024.,1.-y/1536.),2.5).rgb;
  float spill = smoothstep(.13,.48,light.r) * (1.-smoothstep(.05,.3,ink.r));
  float edge = smoothstep(.013,.10,ink.r);
  opacity *= edge;
  ink += spill*light*vec3(.65,.45,.24);
  if (opacity < .005) discard;
  ink *= (1.04 + .075*night + .12*radiance);
  ink += vec3(.036,.019,.008) * (night + radiance) * ink.r;
  gl_FragColor = sRGBTransferEOTF(vec4(min(ink,vec3(1.)), opacity));
  #include <colorspace_fragment>
}`;

export function solstice() {
  const root = new Group();
  const pivot = new Vector3(-26, 2850 - 434, 40).multiplyScalar(UNIT);
  const uniforms = {
    plate: { value: null as Texture | null },
    seconds: { value: 0 },
    blink: { value: 0 },
    glance: { value: 0 },
    attention: { value: 0 },
    night: { value: 0 },
    radiance: { value: 0 },
    thinking: { value: 0 },
    presence: { value: 1 },
  };
  function part(head: boolean) {
    const material = new ShaderMaterial({
      name: head ? 'SolsticeFace' : 'SolsticeJacket',
      uniforms, vertexShader, fragmentShader,
      defines: head ? { PORTRAIT: 1 } : {},
      transparent: true, depthWrite: false, toneMapped: false,
    });
    const mesh = new Mesh(surface(head), material);
    mesh.name = head ? 'Solstice · head' : 'Solstice · coat';
    mesh.renderOrder = head ? 4 : 3;
    root.add(mesh);
    return mesh;
  }
  part(false);
  const head = part(true);
  head.geometry.translate(-pivot.x, -pivot.y, -pivot.z);
  head.position.copy(pivot);
  root.visible = false;
  const loaded = new TextureLoader().loadAsync(portrait).then((texture) => {
    uniforms.plate.value = texture;
    root.visible = true;
  });
  return { root, loaded, head, uniforms };
}
