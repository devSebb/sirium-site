import { Color, FrontSide, NormalBlending, ShaderMaterial, Vector2, Vector3 } from 'three';

/**
 * The material of the Steward's body.
 *
 * By day it is a frosted solid with a denser edge, so it reads against pale
 * concrete and takes the sun. By night, and in the glasses, it is light: the
 * same edge and the same lines, emitted. One uniform, uNight, moves between them.
 *
 * Output is premultiplied: alpha 0 with colour adds light, alpha 1 covers.
 * Nothing here moves on its own; every change comes in through a uniform.
 */

const vertexShader = /* glsl */ `
attribute float around;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vObj;
varying float vAround;

void main() {
  vObj = position;
  vAround = around;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const shape = /* glsl */ `
uniform float uOpen;
uniform vec2 uOpenSize;
uniform vec2 uFade;
uniform float uCoreY;
varying vec3 vObj;

// How much of the body is here at all: it thins away toward its foot.
float bodyFade() {
  return smoothstep(uFade.x, uFade.y, vObj.y);
}
// The chest opens when it listens, showing the mind.
float chestOpen() {
  vec2 q = vec2(vObj.x / uOpenSize.x, (vObj.y - uCoreY) / uOpenSize.y);
  return uOpen * (1.0 - smoothstep(0.8, 1.0, length(q))) * smoothstep(0.0, 0.03, vObj.z);
}
float chestLip() {
  vec2 q = vec2(vObj.x / uOpenSize.x, (vObj.y - uCoreY) / uOpenSize.y);
  float r = length(q);
  return uOpen * smoothstep(0.78, 0.96, r) * (1.0 - smoothstep(0.96, 1.14, r)) * smoothstep(0.0, 0.03, vObj.z);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uBody;
uniform vec3 uRim;
uniform vec3 uLine;
uniform vec3 uCoreColor;
uniform vec3 uCore;
uniform vec3 uFillDir;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uCoreGlow;
uniform float uNight;
uniform float uOpacity;
uniform float uPleats;
uniform float uLines;
uniform vec2 uPleatY;

varying vec3 vNormalW;
varying vec3 vPosW;
varying float vAround;
${shape}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.4);

  // The lines of its robe: they follow the form and gather where it narrows.
  float band = uLines
    * smoothstep(uPleatY.x, uPleatY.x + 0.1, vObj.y)
    * (1.0 - smoothstep(uPleatY.y - 0.1, uPleatY.y, vObj.y));
  float pu = vAround * uPleats;
  float f = abs(fract(pu) - 0.5);
  float aa = fwidth(pu) * 1.25;
  float line = (1.0 - smoothstep(0.05, 0.05 + aa, f)) * band * (1.0 - smoothstep(0.25, 0.6, aa));

  float open = chestOpen();
  float lip = chestLip();

  // The mind lights the body around it.
  float dc = distance(vPosW, uCore);
  float glow = uCoreGlow * exp(-dc * dc / (2.0 * 0.115 * 0.115));

  // Day: a frosted solid that takes the room's light.
  float wrap = dot(N, normalize(uFillDir)) * 0.5 + 0.5;
  vec3 dayColour = mix(uBody * (0.72 + 0.3 * wrap), uRim, clamp(fres * 0.9 + line * 0.42, 0.0, 1.0));
  dayColour += uCoreColor * glow * 0.4;
  dayColour += uSunColor * pow(max(dot(N, normalize(uSunDir)), 0.0), 3.0) * 0.16;
  float dayAlpha = clamp(mix(0.4, 0.95, fres) + line * 0.22, 0.0, 1.0);

  // Night: light.
  vec3 nightColour = uRim * (0.07 + 1.15 * fres) + uLine * line * 0.5 + uCoreColor * glow * 0.8;
  float nightAlpha = 0.1 + 0.2 * fres;

  vec3 rgb = mix(dayColour * dayAlpha, nightColour, uNight);
  float alpha = mix(dayAlpha, nightAlpha, uNight);

  float keep = uOpacity * bodyFade() * (1.0 - open);
  rgb *= keep;
  alpha *= keep;
  rgb += uRim * lip * uOpacity * mix(0.55, 1.4, uNight);
  alpha += lip * uOpacity * (1.0 - uNight) * 0.5;

  rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(max(rgb, 0.0), clamp(alpha, 0.0, 1.0));

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Depth only, so the body is one layer: you never see its back through its front.
const depthFragment = /* glsl */ `
${shape}
void main() {
  if (bodyFade() < 0.5 || chestOpen() > 0.5) discard;
  gl_FragColor = vec4(0.0);
}
`;

const depthVertex = /* glsl */ `
varying vec3 vObj;
void main() {
  vObj = position;
  gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(position, 1.0));
}
`;

export function createSharedUniforms() {
  return {
    uBody: { value: new Color() },
    uRim: { value: new Color() },
    uLine: { value: new Color() },
    uCoreColor: { value: new Color() },
    uCore: { value: new Vector3() },
    uFillDir: { value: new Vector3(-0.35, 0.85, 0.4) },
    uSunDir: { value: new Vector3(0.8, 0.4, 0.4) },
    uSunColor: { value: new Color() },
    uCoreGlow: { value: 0.5 },
    uNight: { value: 0 },
    uOpacity: { value: 1 },
    uPleats: { value: 34 },
    uPleatY: { value: new Vector2() },
    uOpenSize: { value: new Vector2(0.085, 0.13) },
    uCoreY: { value: 0 },
  };
}

export type SharedUniforms = ReturnType<typeof createSharedUniforms>;

interface PartOptions {
  /** Whether the robe's lines are drawn on this part. */
  lines: boolean;
  /** Whether this part can open at the chest. */
  opens: { value: number } | null;
  /** The height band over which this part fades in, in its own space. */
  fade: [number, number];
}

export function createBodyMaterials(shared: SharedUniforms, options: PartOptions): { light: ShaderMaterial; depth: ShaderMaterial } {
  const own = {
    uLines: { value: options.lines ? 1 : 0 },
    uOpen: options.opens ?? { value: 0 },
    uFade: { value: new Vector2(...options.fade) },
  };
  const light = new ShaderMaterial({
    name: 'StewardLight',
    vertexShader,
    fragmentShader,
    uniforms: { ...shared, ...own },
    transparent: true,
    premultipliedAlpha: true,
    blending: NormalBlending,
    depthWrite: false,
    side: FrontSide,
  });
  const depth = new ShaderMaterial({
    name: 'StewardDepth',
    vertexShader: depthVertex,
    fragmentShader: depthFragment,
    uniforms: { uOpenSize: shared.uOpenSize, uCoreY: shared.uCoreY, ...own },
    colorWrite: false,
    side: FrontSide,
  });
  return { light, depth };
}
