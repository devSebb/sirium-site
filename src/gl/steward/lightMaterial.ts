import { BackSide, Color, FrontSide, NormalBlending, ShaderMaterial, Vector2, Vector3 } from 'three';

/**
 * The material of the Steward's body.
 *
 * By day it is smoked glass, a tint that darkens what stands behind it, with light on
 * every crease and a denser edge, so it reads against pale concrete and takes the sun.
 * By night, and in the glasses, it is a lantern: the same creases and the same edge,
 * emitted. One uniform, uNight, moves between them.
 *
 * The far side is drawn first and the near side over it, so it reads as a volume with
 * light in it, not a card. The pleats are in the surface; here they are only lit.
 *
 * Output is premultiplied: alpha 0 with colour adds light, alpha 1 covers.
 * Nothing here moves on its own; every change comes in through a uniform.
 */

const vertexShader = /* glsl */ `
attribute float around;
uniform vec3 uDrag;
uniform vec2 uHang;
uniform float uSway;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vObj;
varying float vAround;

void main() {
  vObj = position;
  vAround = around;
  // The pleats trail behind as it travels: not at all at the shoulder, most at the hem.
  float low = clamp((uHang.x - position.y) / (uHang.x - uHang.y), 0.0, 1.0);
  vec3 p = position;
  p.xz += uDrag.xz * low * low * uSway;
  p.y += length(uDrag.xz) * low * low * 0.3 * uSway;
  vec4 world = modelMatrix * vec4(p, 1.0);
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

// How much of the body is here at all: it thins away toward its hem.
float bodyFade() {
  return smoothstep(uFade.x, uFade.y, vObj.y);
}
// The front pleats part when it listens, showing the mind.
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
uniform float uChest;
uniform float uPale;
uniform float uBack;
uniform float uThink;
uniform float uClimb;
uniform vec2 uHang;

varying vec3 vNormalW;
varying vec3 vPosW;
varying float vAround;
${shape}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 N = normalize(vNormalW) * (1.0 - 2.0 * uBack);
  vec3 V = normalize(cameraPosition - vPosW);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.4);

  // The pleats: light runs along each crest, and the folds between are in their own shade.
  float fold = uLines * (1.0 - smoothstep(uChest - 0.3, uChest, vObj.y));
  float crest = 0.5 + 0.5 * cos(vAround * uPleats * 6.2831853);
  float ridge = pow(crest, 5.0) * fold;
  float shade = 1.0 - 0.55 * (1.0 - crest) * fold;
  // Every fold has an edge of its own; together they must not outshine the shoulders.
  fres *= 1.0 - 0.5 * fold;

  // When it thinks, light climbs the pleats from the hem.
  float hung = clamp((vObj.y - uHang.y) / (uHang.x - uHang.y), 0.0, 1.0);
  float climb = uThink * uLines * exp(-pow((hung - uClimb) / 0.11, 2.0)) * (0.35 + 0.65 * crest);

  float open = chestOpen();
  float lip = chestLip();

  // The mind lights the body around it.
  float dc = distance(vPosW, uCore);
  float glow = uCoreGlow * exp(-dc * dc / (2.0 * 0.125 * 0.125));

  // Day: smoked glass that takes the room's light.
  float wrap = dot(N, normalize(uFillDir)) * 0.5 + 0.5;
  vec3 ground = mix(uBody, uRim, uPale);
  vec3 dayColour = mix(ground * (0.55 + 0.45 * wrap) * shade, uRim, clamp(fres * 0.85 + ridge * 0.5 + climb * 0.7, 0.0, 1.0));
  dayColour += uCoreColor * glow * 0.5;
  dayColour += uSunColor * pow(max(dot(N, normalize(uSunDir)), 0.0), 3.0) * 0.2 * (1.0 - uBack);
  float dayAlpha = clamp(mix(0.36, 0.92, fres) + ridge * 0.3 + climb * 0.3, 0.0, 1.0);

  // Night: a lantern.
  vec3 nightColour = uRim * (0.045 + uPale * 0.1 + 1.1 * fres) * shade + uLine * (ridge * 0.34 + climb) + uCoreColor * glow * 0.85;
  float nightAlpha = 0.08 + 0.18 * fres;

  vec3 rgb = mix(dayColour * dayAlpha, nightColour, uNight);
  float alpha = mix(dayAlpha, nightAlpha, uNight);

  // Without a mind it is only what is near where the mind sits; with one, it is whole. So it builds out from there.
  float reach = mix(smoothstep(1.2, 0.45, dc), 1.0, smoothstep(0.5, 1.0, uOpacity));
  float keep = uOpacity * bodyFade() * (1.0 - open) * reach * mix(1.0, 0.5, uBack);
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

// Depth only, for a part that is one layer: you never see the back of its head through its face.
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
    uPleats: { value: 26 },
    uChest: { value: 1.3 },
    /** The shoulder and the hem: what hangs between them trails, and light climbs it. */
    uHang: { value: new Vector2(1.4, 0.3) },
    /** How far the hem trails behind, in the body's own space. */
    uDrag: { value: new Vector3() },
    uThink: { value: 0 },
    uClimb: { value: 0 },
    uOpenSize: { value: new Vector2(0.056, 0.19) },
    uCoreY: { value: 0 },
  };
}

export type SharedUniforms = ReturnType<typeof createSharedUniforms>;

interface PartOptions {
  /** Whether this part is pleated: it trails, and light runs on its creases. */
  pleated: boolean;
  /** How far its ground is lifted from smoke toward the colour of its edge: the head is paler than the pleats. */
  pale: number;
  /** Whether this part can open at the chest. */
  opens: { value: number } | null;
  /** The height band over which this part fades in, in its own space. */
  fade: [number, number];
}

export interface BodyMaterials {
  /** The near side. */
  light: ShaderMaterial;
  /** The far side, seen through the near one. */
  far: ShaderMaterial;
  /** Depth alone, for a part that should be one layer. */
  depth: ShaderMaterial;
}

export function createBodyMaterials(shared: SharedUniforms, options: PartOptions): BodyMaterials {
  const own = {
    uLines: { value: options.pleated ? 1 : 0 },
    uSway: { value: options.pleated ? 1 : 0 },
    uPale: { value: options.pale },
    uOpen: options.opens ?? { value: 0 },
    uFade: { value: new Vector2(...options.fade) },
  };
  const make = (back: boolean): ShaderMaterial =>
    new ShaderMaterial({
      name: back ? 'StewardFar' : 'StewardLight',
      vertexShader,
      fragmentShader,
      uniforms: { ...shared, ...own, uBack: { value: back ? 1 : 0 } },
      transparent: true,
      premultipliedAlpha: true,
      blending: NormalBlending,
      depthWrite: false,
      side: back ? BackSide : FrontSide,
    });
  const depth = new ShaderMaterial({
    name: 'StewardDepth',
    vertexShader: depthVertex,
    fragmentShader: depthFragment,
    uniforms: { uOpenSize: shared.uOpenSize, uCoreY: shared.uCoreY, uOpen: own.uOpen, uFade: own.uFade },
    colorWrite: false,
    side: FrontSide,
  });
  return { light: make(false), far: make(true), depth };
}
