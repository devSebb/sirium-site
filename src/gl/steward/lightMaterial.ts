import { BackSide, Color, DoubleSide, FrontSide, ShaderMaterial, Vector2, Vector3 } from 'three';
import { look } from '../../tokens';

/**
 * The Steward is a fluted glass lantern. Its face is pale, like the stone
 * around the mint light on the agents' deck. The two sides of the glass
 * share a shader and are composited around the solid core.
 */
const vertexShader = /* glsl */ `
attribute float around;
uniform vec3 uDrag;
uniform vec2 uHang;
uniform float uMantle;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vObj;
varying float vAround;
void main() {
  vObj = position;
  vAround = around;
  // Trailing glass. Curve both the silhouette and the reflected light.
  float low = clamp((uHang.x - position.y) / (uHang.x - uHang.y), 0.0, 1.0);
  vec3 bend = vec3(uDrag.x, length(uDrag.xz) * 0.3, uDrag.z) * uMantle;
  vec3 p = position + bend * low * low;
  vec3 n = normal;
  n.y += dot(n, bend) * 2.0 * low / (uHang.x - uHang.y);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uBody;
uniform vec3 uRim;
uniform vec3 uLine;
uniform vec3 uCoreColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uShell;
uniform vec3 uBrass;
uniform float uCoreGlow;
uniform float uNight;
uniform float uOpacity;
uniform float uPleats;
uniform float uMantle;
uniform float uChest;
uniform float uBack;
uniform float uThink;
uniform float uClimb;
uniform vec2 uHang;
uniform float uOpen;
uniform vec2 uFade;
uniform float uCoreY;

varying vec3 vNormalW;
varying vec3 vPosW;
varying float vAround;
varying vec3 vObj;
const float TAU = 6.2831853;

// Subpixel lines lose energy with distance instead of aliasing.
float stroke(float d, float w) {
  float pixel = max(fwidth(d), 0.00001);
  return (1.0 - smoothstep(max(w - pixel * 0.5, 0.0), w + pixel * 0.65, abs(d))) * min(1.0, 2.0 * w / pixel);
}
float gauss(float v) {
  return exp(-v*v);
}

void main() {
  vec3 N = normalize(vNormalW) * (1.0 - 2.0 * uBack);
  vec3 V = normalize(cameraPosition - vPosW);
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
  vec3 R = reflect(-V, N);
  vec3 reflection = mat3(viewMatrix) * R;
  vec3 normalV = mat3(viewMatrix) * N;
  float window = gauss((reflection.x + 0.58) / 0.175) * smoothstep(-0.15, 0.32, reflection.y);
  float slit = gauss((reflection.x - 0.72) / 0.115) * smoothstep(-0.8, -0.25, reflection.y);
  float sky = smoothstep(0.18, 0.92, reflection.y);
  float lit = max(0.0, dot(N, normalize(uSunDir)));
  float key = clamp(dot(normalV, vec3(-0.74, 0.49, 0.44)), 0.0, 1.0);
  vec3 pearl = mix(uShell, uRim, 0.04 + 0.47 * uNight);
  vec3 glint = uSunColor * (window * 0.56 + slit * 0.46 + pow(lit, 8.0) * 0.16) + uLine * sky * 0.1;
  vec3 brass = uBrass * (0.28 + 1.8 * key + 1.45 * sky) + uSunColor * (window + slit + 0.35 * fres);
  vec3 rgb;
  float alpha;
  float y = vObj.y;
  float x = abs(vObj.x);

  if (uMantle < 0.5) {
    // A carved marble mask. The crown is engraved into the same
    // surface as the face so the lines follow its tilt and curvature.
    float edge = x - 0.071 - max(0.0, y - 0.18) * 0.26 + max(0.0, 0.113 - y) * 0.36;
    float rim = smoothstep(-0.001, 0.006, edge);
    float front = smoothstep(-0.028, 0.015, vObj.z);
    float mask = front * (1.0 - rim);
    float sculpt = dot(normalV, normalize(vec3(-0.54, 0.58, 0.56)));
    float light = 0.13 + 0.89 * smoothstep(-0.31, 1.1, sculpt) + 0.08 * lit * (1.0 - uNight);
    vec3 stone = mix(pearl, uShell, 0.56) * (light + fres * 0.12) + glint * 0.18;
    float eye = (x - 0.035) / 0.020;
    float lid = y - (0.129 + 0.004 * eye + 0.004 * eye * eye);
    float brow = y - (0.154 + 0.005 * eye - 0.006 * eye * eye);
    float seam = y - (0.054 + 0.004 * (x / 0.028) * (x / 0.028));
    float almond = 1.0 - smoothstep(0.62, 1.04, abs(eye));
    stone *= 1.0 - 0.32 * gauss((y - 0.135) / 0.012) * gauss(eye / 1.12);
    stone *= 1.0 - 0.62 * gauss(seam / 0.0021) * gauss(x / 0.023);
    stone *= 1.0 - 0.51 * gauss(lid / 0.002) * almond;
    stone *= 1.0 - 0.35 * gauss((brow + 0.001) / 0.004) * almond;
    stone = mix(stone, brass * 0.86, stroke(brow, 0.002) * almond);
    stone += (uLine + 0.28) * stroke(lid - 0.0012, 0.0012) * almond * (0.55 + 0.87 * uOpen);
    vec3 temple = uBody * (0.35 + light) + uRim * (0.08 + 1.6 * fres) + glint * 0.9;
    float flute = cos(vAround * 38.0 * TAU + y * 26.0);
    temple += uLine * (0.16 * flute + 0.17) * smoothstep(0.12, 0.23, y);
    rgb = mix(temple, stone, mask) + uRim * (0.022 + 0.37 * fres);
    // Gold traces around the temples join the branches at the ears.
    float frame = stroke(edge, 0.00125) + 0.7 * stroke(edge - 0.005, 0.0007);
    rgb = mix(rgb, brass, frame * front * smoothstep(0.026, 0.082, y));
    float diadem = y - 0.191 - 0.37 * x;
    float inlay = stroke(diadem, 0.003) + stroke(diadem - 0.011, 0.0009);
    float jewel = length(vec2(vObj.x * 1.65, y - 0.204));
    float border = stroke(jewel - 0.013, 0.003) * front;
    rgb *= 1.0 - 0.48 * gauss((diadem + 0.001) / 0.007);
    rgb = mix(rgb, temple, smoothstep(0.001, 0.023, diadem));
    rgb = mix(rgb, brass, clamp(inlay + border, 0.0, 1.0));
    rgb += (uRim + 0.36) * gauss(jewel / 0.009) * front;
    alpha = 0.985;
  } else {
    float front = smoothstep(0.0, 0.055, vObj.z);
    float fold = 1.0 - smoothstep(uChest - 0.38, uChest, y);
    float flutes = vAround * uPleats;
    float crest = 0.5 + 0.5 * cos(flutes * TAU);
    float ridge = pow(crest, 8.0) * fold;
    float pleat = mix(1.0, 0.18 + 0.82 * crest, fold);
    float hung = clamp((y - uHang.y) / (uHang.x - uHang.y), 0.0, 1.0);
    float climb = uThink * gauss((hung - uClimb) / 0.086) * (0.18 + 0.82 * crest);

    // The core sits behind the chest. As the figure listens the aperture
    // lengthens, opening the drapery around it.
    vec2 q = vec2(vObj.x, y - uCoreY);
    float d = length(q);
    float iris = length(q / mix(vec2(0.055), vec2(0.071, 0.173), uOpen));
    float opening = front * (1.0 - smoothstep(0.82, 1.02, iris));
    float lip = stroke(iris - 1.04, 0.032) * front;
    float glow = uCoreGlow * gauss(d / 0.092) * front;
    float spoke = atan(q.y, q.x + 0.00001);
    float sunburst = 0.5 + 0.5 * cos(spoke * 36.0) * (1.0 - smoothstep(0.055, 0.18, fwidth(spoke)));
    float ray = stroke(sin(spoke * 6.0), 0.051) * (1.0 - smoothstep(0.083, 0.098, d))
      * smoothstep(0.078, 0.08, d);
    float dial = (stroke(d - 0.077, 0.001) + stroke(d - 0.068, 0.004) * sunburst + ray)
      * (1.0 - uOpen) * front;

    // A succession of scooped folds, like the drape between the clasps
    // of a chiton. The pleats below catch the reflected ceiling slits.
    float shawl = y - 0.93 - 0.465 * smoothstep(0.0, 0.24, x);
    float mantle = smoothstep(0.0, 0.052, shawl) * (1.0 - smoothstep(1.39, 1.485, y));
    float ribs = 0.5 + 0.5 * cos(shawl * 96.0);
    float edging = stroke(shawl, 0.0024) + stroke(shawl - 0.017, 0.0009);
    float bands = stroke(y - 1.492, 0.004) + stroke(y - 1.507, 0.0015);
    float opacity = mix(0.89, 0.67, uNight) + 0.15 * fres + 0.12 * crest;
    vec3 jade = uBody * (0.36 + 1.18 * key) * pleat;
    jade += glint * (0.32 + 0.36 * pleat);
    jade += uRim * (0.78 * fres + (0.135 + 0.16 * uNight) * pleat);
    jade += pearl * (0.093 + 0.08 * uNight) * (0.45 + 0.55 * key) * (1.0 - 0.52 * crest * fold);
    jade += uLine * (0.16 + 0.13 * uNight) * (1.0 - hung) * (1.0 - hung);
    float fine = pow(0.5 + 0.5 * cos(flutes * TAU * 3.0), 6.0) *
      (1.0 - smoothstep(0.08, 0.18, fwidth(flutes)));
    jade += uLine * (0.71 + 0.86 * uNight) * ridge;
    jade += (uLine + pearl) * fold * fine * (0.11 + 0.16 * crest);
    jade += uBrass * 0.16 * ridge * (0.5 + 0.5 * cos(flutes * TAU / 3.0));
    jade += mantle * uRim * (0.12 * ribs + 0.24 * pow(ribs, 6.0));
    jade *= 1.0 - 0.66 * gauss((y - 1.48) / 0.062);
    jade *= 1.0 - 0.54 * gauss((shawl - 0.006) / 0.02);
    jade *= 1.0 - 0.65 * gauss((d - 0.065) / 0.016) * front * (1.0 - uOpen);
    rgb = mix(jade, brass, clamp(edging + bands + dial, 0.0, 1.0));
    rgb += uCoreColor * (glow * 0.94 + lip * 0.75 * uCoreGlow);
    rgb += uLine * (1.38 * climb + 0.36 * lip * uOpen);
    rgb = mix(rgb, uBody * 0.58 + uCoreColor * glow, opening);

    // Each fold tapers to its own point. Keep this in model space so
    // the desk miniature and the full-height figure fade identically.
    float fringe = uFade.x + 0.048 + 0.094 * (1.0 - crest) + 0.045 * cos(vAround * TAU * 3.0);
    float fade = smoothstep(fringe, fringe + (uFade.y - uFade.x), y);
    float assembled = 1.0 - smoothstep(0.49, 1.05, d);
    float reach = mix(assembled, 1.0, smoothstep(0.5, 1.0, uOpacity));
    alpha = opacity * fade * reach * (1.0 - opening * 0.95) * mix(1.0, 0.47, uBack);
  }

  gl_FragColor = vec4(max(rgb, 0.0), clamp(alpha * uOpacity, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSharedUniforms() {
  return {
    uBody: { value: new Color() },
    uRim: { value: new Color() },
    uLine: { value: new Color() },
    uCoreColor: { value: new Color() },
    uSunDir: { value: new Vector3(0.8, 0.4, 0.4) },
    uSunColor: { value: new Color() },
    uShell: { value: new Color(look.day.hermesShell) },
    uBrass: { value: new Color(look.day.inlayBrass) },
    uCoreGlow: { value: 0.5 },
    uNight: { value: 0 },
    uOpacity: { value: 1 },
    uPleats: { value: 24 },
    uChest: { value: 1.35 },
    uHang: { value: new Vector2(1.4, 0.3) },
    uDrag: { value: new Vector3() },
    uWind: { value: 0 },
    uThink: { value: 0 },
    uClimb: { value: 0 },
    uOpen: { value: 0 },
    uCoreY: { value: 0 },
    uFade: { value: new Vector2() },
  };
}

type SharedUniforms = ReturnType<typeof createSharedUniforms>;

export function createBodyMaterial(shared: SharedUniforms, part: 'mask' | 'back' | 'mantle') {
  return new ShaderMaterial({
    name: 'Steward-' + part,
    vertexShader,
    fragmentShader,
    uniforms: {
      ...shared,
      uMantle: { value: part === 'mask' ? 0 : 1 },
      uBack: { value: part === 'back' ? 1 : 0 },
    },
    transparent: true,
    depthWrite: false,
    side: part === 'back' ? BackSide : FrontSide,
  });
}

/** The mind is visible through the open chest and shines through the glass at rest. */
export function createCoreMaterial(shared: SharedUniforms) {
  return new ShaderMaterial({
    name: 'StewardCore',
    uniforms: shared,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      void main() {
        vNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCoreColor;
      uniform float uCoreGlow;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        float edge = pow(1.0 - abs(n.z), 2.0);
        float fire = max(0.0, dot(n, vec3(-0.26, 0.31, 0.91)));
        vec3 glass = uCoreColor * (0.12 + edge * 1.75 + pow(fire, 4.0) * (0.9 + uCoreGlow));
        glass += vec3(1.0) * (pow(fire, 24.0) * 0.95 + 0.25 * edge);
        gl_FragColor = vec4(glass, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** A small double arc behind the mask, cut with the five lights of the standing team. */
export function createCrownMaterial(shared: SharedUniforms) {
  return new ShaderMaterial({
    name: 'StewardCrown',
    side: DoubleSide,
    forceSinglePass: true,
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vPoint;
      void main(){
        vPoint = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uNight;
      uniform vec3 uBrass;
      uniform vec3 uLine;
      uniform float uOpen;
      varying vec2 vPoint;
      float stroke(float d, float width) {
        float aa = max(fwidth(d), 0.00001);
        return (1.0 - smoothstep(max(width - 0.5*aa, 0.0), width + 0.65*aa, abs(d))) * min(1.0, 2.0*width/aa);
      }
      void main() {
        float a = atan(vPoint.x, vPoint.y);
        float r = length(vPoint);
        float edge = smoothstep(1.9, 2.42, abs(a));
        float rings = stroke(r - 0.188, 0.0012) + stroke(r - 0.176, 0.002);
        float split = stroke(cos(a * 3.5), 0.10);
        float radial = stroke(r - 0.182, 0.006);
        float spot = length(vec2(0.182 * sin(a * 3.5) / 3.5, r - 0.182));
        float bead = stroke(spot, 0.0048);
        float lines = stroke(cos(a * 35.0), 0.34);
        float strength = clamp(rings * (1.0 - split) + bead + radial * (0.065 + 0.31 * lines), 0.0, 1.0);
        vec3 light = uBrass * (1.2 + 0.65 * cos(3.7 * a - 0.5));
        light += uLine * (0.38 + 0.34 * uNight + 0.36 * uOpen + 1.2 * bead);
        gl_FragColor = vec4(light, strength * (1.0 - edge) * uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
