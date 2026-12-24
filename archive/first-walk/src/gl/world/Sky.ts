import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { aurora } from '../../tokens';
import type { LookRig } from '../look/LookRig';

/**
 * The Orbital outside.
 *
 * A port of Sirium's own vista: a real ring in space, seen from a place inside
 * it. The eye's ray meets the ring's cylinder; where it lands on the band is
 * land. Ribs divide it into Plates, each with one small lamp, and one stretch
 * is not built yet. Far off stands the Hub, cut with the mark's doorway.
 *
 * Nothing here reads a clock. The ring never turns.
 */

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  gl_Position = p.xyww;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uTop, uMid, uHor, uGnd, uSun, uAcc, uAcc2, uSpire, uLights, uAurA, uAurB;
uniform vec3 uSunDir;
uniform float uSunSize, uBands, uStars, uAurora, uLightsGain, uOpacity, uRingSolid;
uniform vec3 uRingN, uRingU, uRingV, uRingEye;
uniform float uRingHalf;
uniform vec2 uPlates, uOpen;
uniform vec3 uHub;
varying vec3 vDir;

const float PI = 3.14159265;
const float TURN = 6.2831853;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float hash3(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}
// Value noise that repeats every "period" cells in x, so nothing breaks where the azimuth wraps.
float noiseP(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period);
  float x1 = mod(i.x + 1.0, period);
  return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), f.x),
             mix(hash(vec2(x0, i.y + 1.0)), hash(vec2(x1, i.y + 1.0)), f.x), f.y);
}
float fbmP(vec2 p, float period) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noiseP(p, period);
    p *= 2.0;
    period *= 2.0;
    a *= 0.5;
  }
  return v / 0.875;
}
float tri(float x) {
  return abs(fract(x) - 0.5) * 2.0;
}
float wrapPi(float a) {
  return a - TURN * floor((a + PI) / TURN);
}
float cells(float az, float n) {
  return (az / TURN + 0.5) * n;
}

vec3 ringWorld(vec3 col, vec3 d, float py) {
  float dn = dot(d, uRingN);
  float a = max(1.0 - dn * dn, 1e-4);
  float en = dot(uRingEye, uRingN);
  float b = dot(uRingEye, d) - en * dn;
  float c = dot(uRingEye, uRingEye) - en * en - 1.0;
  float dist = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  vec3 rel = uRingEye + dist * d;
  float q = dot(rel, uRingN) / uRingHalf;
  float aq = abs(q);
  float ang = atan(dot(rel, uRingU), dot(rel, uRingV));
  float aaQ = clamp(fwidth(q) * 1.2, 0.002, 0.4);
  float aaA = clamp(fwidth(ang) * 1.2, 0.0005, 0.05);
  if (py < -0.02) return col;

  float seen = smoothstep(-0.01, 0.04, py) * mix(0.5, 1.0, smoothstep(0.0, 0.22, py));
  vec3 air = mix(mix(uHor, uMid, 0.35), uAcc, 0.45);
  float outside = max(aq - 1.0, 0.0) * uRingHalf / dist;
  float halo = exp(-outside * 70.0) * 0.09 * seen;
  if (aq > 1.0 + aaQ) return col + air * halo;

  float body = 1.0 - smoothstep(1.0 - aaQ, 1.0 + aaQ, aq);
  float open = smoothstep(uOpen.x - aaA, uOpen.x + aaA, ang) * (1.0 - smoothstep(uOpen.y - aaA, uOpen.y + aaA, ang));
  float farness = clamp(dist * 0.5, 0.0, 1.0);

  // Land: three long terraces that follow the ring's length.
  float cl = ang * (352.0 / TURN) + 176.0;
  float land = noiseP(vec2(cl * 0.25, q * 0.8 + 3.0), 88.0);
  float wisp = noiseP(vec2(cl * 0.125 + 17.0, q * 1.2 + 5.0), 44.0);
  float k = (q * 0.5 + 0.5 + (land - 0.5) * 0.12) * 3.0;
  float level = clamp(floor(k), 0.0, 2.0);
  float f = k - level;
  float forest = step(0.5, abs(level - 1.0));
  vec3 meadow = mix(uGnd * 1.5, uAcc, 0.08) * (0.94 + 0.12 * land);
  vec3 ground = mix(meadow, uGnd * 0.72, forest);
  ground *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.1 + aaQ, min(f, 1.0 - f))) * clamp(1.6 - dist, 0.0, 1.0);
  ground *= mix(vec3(1.0), uSun * 1.15, 0.4);
  ground = mix(ground, mix(uHor, vec3(1.0), 0.5) * (1.0 - 0.7 * uStars), smoothstep(0.64, 0.84, wisp) * 0.2);
  vec2 cell = vec2(cl * 1.5, q * 4.0);
  float homes = (1.0 - smoothstep(0.06, 0.2, length(fract(cell) - 0.5))) * step(0.66, hash(floor(cell)))
    * (1.0 - forest) * (1.0 - smoothstep(0.5, 0.62, q));

  // Structure: ribs between the eight Plates, a wall along each edge.
  float span = max(uPlates.y - uPlates.x, 0.01);
  float u = (ang - uPlates.x) / span * 8.0;
  float index = clamp(floor(u), 0.0, 7.0);
  float inArc = step(-0.02, u) * step(u, 8.02);
  float rib = (1.0 - smoothstep(0.0025, 0.0025 + aaA, abs(u - floor(u + 0.5)) * span / 8.0)) * inArc;
  float wall = smoothstep(0.92 - aaQ, 0.92 + aaQ, aq);
  vec3 structure = mix(uAcc2 * 0.6, uAcc * (1.02 + 0.5 * uStars), step(0.0, q));
  float centre = uPlates.x + (index + 0.5) * span / 8.0;
  float water = (1.0 - smoothstep(0.03, 0.03 + aaQ, abs(q + 0.05))) * (1.0 - smoothstep(0.38, 0.44, abs(u - index - 0.5))) * inArc;
  ground = mix(ground, mix(mix(uMid, uHor, 0.6), uSun, 0.3), water * 0.8);
  homes *= 1.0 - water;
  ground = mix(ground, uAcc2 * 0.75, rib * 0.85);
  ground = mix(ground, structure, wall);

  // The stretch not built yet: two rails, ribs and bracing.
  float rails = 1.0 - smoothstep(0.05, 0.05 + aaQ, abs(aq - 0.93));
  float x = cl * 0.375;
  float truss = max(rails, max(1.0 - smoothstep(0.1, 0.1 + aaA * 6.0, tri(x)),
    (1.0 - smoothstep(0.08, 0.08 + aaA * 6.0, tri(x + q * 0.5))) * 0.7));

  vec3 ring = mix(ground, uAcc2 * 0.8, open);
  float alpha = body * mix(0.97, truss * 0.85, open);
  ring = mix(air, ring, mix(1.0, 0.5, farness));
  // By day there is a great deal of air between here and there.
  col = mix(col + air * halo, ring, alpha * seen * uRingSolid);
  col += mix(uLights, vec3(1.0), 0.5) * 0.85 * uLightsGain * homes * (1.0 - open) * (1.0 - wall) * body * seen * mix(1.0, 0.55, farness);

  // One small lamp per Plate, on the lit wall. Always the same cool pale white,
  // so it can never be read as the amber that means waiting.
  float lampDist = length(vec2(ang - centre, (q - 0.9) * uRingHalf));
  float lamp = 1.0 - smoothstep(0.14 * uRingHalf, 0.14 * uRingHalf + aaA, lampDist);
  return mix(col, vec3(0.807, 0.855, 0.913), lamp * inArc * (1.0 - open) * body * seen * mix(uRingSolid, 1.0, 0.5));
}

// The Hub: one tall slab that tapers upward and ends in the mark's round-headed
// outline, pierced by the doorway. Under the sill, the mark's five bars.
vec3 hubSpire(vec3 col, vec2 p, float aaY) {
  float s = uHub.z;
  vec2 m = vec2(wrapPi(p.x - uHub.x) / s, (p.y - uHub.y) / s);
  if (abs(m.x) > 4.0 || m.y > 4.0) return col;
  float aa = aaY / s;
  float ax = abs(m.x);
  float head = 1.78;
  float door = m.y > head ? length(vec2(m.x, m.y - head)) - 1.0 : max(ax - 1.0, -m.y);
  float edge = m.y > head ? length(vec2(m.x, m.y - head)) - 1.34 : ax - (1.34 + (head - m.y) * 0.05);
  float mass = (1.0 - smoothstep(-aa, aa, edge)) * smoothstep(-aa, aa, door);
  float lit = smoothstep(-0.2, 0.6, m.x) * 0.16;
  vec3 stone = mix(uSpire * (0.9 + lit), uHor, 0.28);
  float bars = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float y = -0.3 - fi * 0.34;
    float half_ = 0.52 + fi * 0.16;
    bars += (1.0 - smoothstep(0.07, 0.07 + aa, abs(m.y - y))) * (1.0 - smoothstep(half_, half_ + aa, ax));
  }
  stone = mix(stone, mix(uAcc, uLights, uLightsGain), clamp(bars, 0.0, 1.0) * (0.35 + 0.65 * uLightsGain));
  float reveal = (1.0 - smoothstep(0.0, 0.12, door)) * step(m.y, head + 1.0);
  stone = mix(stone, uAcc, reveal * 0.35 * mass);
  return mix(col, stone, mass);
}

vec3 ridge(vec3 col, vec2 p, float layer, float aa) {
  float n = fbmP(vec2(cells(p.x, 10.0 + layer * 6.0), layer * 7.0), 10.0 + layer * 6.0);
  float top = 0.105 - layer * 0.062 + (n - 0.5) * (0.13 - layer * 0.012);
  float inside = 1.0 - smoothstep(top - aa, top + aa, p.y);
  float grove = noiseP(vec2(cells(p.x, 80.0), p.y * 40.0 + layer * 3.0), 80.0);
  vec3 tone = mix(mix(uHor, uMid, 0.2), uGnd, (layer + 1.0) / 4.5);
  tone *= 0.92 + 0.14 * grove;
  tone *= mix(vec3(1.0), uSun, 0.25);
  return mix(col, tone, inside);
}

void main() {
  vec3 d = normalize(vDir);
  vec2 p = vec2(atan(d.x, -d.z), clamp(d.y / max(length(d.xz), 1e-4), -6.0, 6.0));

  float aaY = fwidth(p.y) * 1.2;

  vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.24, p.y));
  col = mix(col, uTop, smoothstep(0.12, 0.8, p.y));

  if (p.y > 0.0) {
    // Stars. They do not move.
    float star = step(0.9972, hash3(floor(d * 210.0))) * smoothstep(0.1, 0.5, p.y) * uStars;
    col += vec3(1.1) * star;

    // The night aurora: one soft band from mint into a muted violet.
    float ax = cells(p.x, 24.0);
    float n = fbmP(vec2(ax, 1.7), 24.0);
    float yb = 0.52 + 0.2 * (n - 0.5) + 0.03 * sin(2.0 * p.x);
    float band = exp(-pow((p.y - yb) * 6.5, 2.0));
    float rays = 0.55 + 0.45 * noiseP(vec2(cells(p.x, 420.0), 0.3), 420.0);
    vec3 tint = mix(uAurA, uAurB, clamp(0.2 + (p.y - yb) * 3.0 + 0.45 * n, 0.0, 1.0));
    col += tint * band * rays * 0.34 * uAurora * smoothstep(0.12, 0.34, p.y);

    // The sun or moon. At dusk its lower half is banded.
    vec3 sd = normalize(uSunDir);
    float r = acos(clamp(dot(d, sd), -1.0, 1.0));
    float disc = 1.0 - smoothstep(uSunSize - 0.003, uSunSize, r);
    float sy = sd.y / max(length(sd.xz), 1e-4);
    float stripes = step(0.55, fract(p.y * 30.0));
    float lower = smoothstep(sy + uSunSize * 0.1, sy - uSunSize, p.y);
    disc *= 1.0 - lower * stripes * uBands;
    col += uSun * 0.3 * exp(-r * r / (uSunSize * uSunSize * 7.0));
    col = mix(col, uSun * 1.12, disc);

    // Soft clouds.
    float cloud = fbmP(vec2(cells(p.x, 18.0), p.y * 6.8), 18.0);
    col = mix(col, mix(uHor, vec3(1.0), 0.6 * (1.0 - uStars * 0.75)), smoothstep(0.55, 0.85, cloud) * smoothstep(0.0, 0.5, p.y) * 0.5);
  }

  col = ringWorld(col, d, p.y);

  if (p.y < 0.4) {
    col = ridge(col, p, 0.0, aaY);
    col = hubSpire(col, p, aaY);
    col = ridge(col, p, 1.0, aaY);
    col = ridge(col, p, 2.0, aaY);
    col = ridge(col, p, 3.0, aaY);
  }
  // Haze where land meets sky.
  col = mix(col, uHor, (1.0 - smoothstep(0.0, 0.16, abs(p.y))) * 0.3);

  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface SkyComposition {
  /** Azimuth of the ring's highest point, degrees; 0 looks along -z, positive toward +x. */
  peakAzimuth: number;
  /** How high the ring arches, degrees. */
  peakElevation: number;
  /** Azimuth of the far Hub, degrees. */
  hubAzimuth: number;
}

const DEG = Math.PI / 180;

export class Sky {
  readonly mesh: Mesh;
  /** The direction the sun or moon stands in. Shared with the light that casts its shadows. */
  readonly sunDirection = new Vector3(0, 1, 0);
  private readonly material: ShaderMaterial;

  constructor(rig: LookRig, composition: SkyComposition) {
    // The ring: a great hoop round the sky, the eye a little off its centre and beside its band.
    const az = composition.peakAzimuth * DEG;
    const el = composition.peakElevation * DEG;
    const toPeak = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    const along = new Vector3(Math.cos(az), 0, Math.sin(az));
    const axis = new Vector3().crossVectors(along, toPeak).normalize();
    // Angle 0 is the part of the ring nearest the eye; the peak is 140 degrees round from it.
    const peakAngle = -140 * DEG;
    const nearest = toPeak.clone().multiplyScalar(Math.cos(-peakAngle)).addScaledVector(along, -Math.sin(-peakAngle)).normalize();
    const ringV = nearest.clone();
    const ringU = new Vector3().crossVectors(axis, ringV).normalize();
    const half = 0.036;
    const eye = nearest.clone().multiplyScalar(0.15).addScaledVector(axis, half + 0.03);

    this.material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: BackSide,
      // Drawn at the far plane, so it only shows where nothing stands in front of it.
      depthWrite: false,
      transparent: true,
      uniforms: {
        uTop: { value: new Color() },
        uMid: { value: new Color() },
        uHor: { value: new Color() },
        uGnd: { value: new Color() },
        uSun: { value: new Color() },
        uAcc: { value: new Color() },
        uAcc2: { value: new Color() },
        uSpire: { value: new Color() },
        uLights: { value: new Color() },
        uAurA: { value: new Color(aurora.from) },
        uAurB: { value: new Color(aurora.to) },
        uSunDir: { value: this.sunDirection },
        uSunSize: { value: 0.045 },
        uBands: { value: 0 },
        uStars: { value: 0 },
        uAurora: { value: 0 },
        uLightsGain: { value: 0 },
        uOpacity: { value: 1 },
        uRingSolid: { value: 1 },
        uRingN: { value: axis },
        uRingU: { value: ringU },
        uRingV: { value: ringV },
        uRingEye: { value: eye },
        uRingHalf: { value: half },
        // The Plates stop short of the horizon you look at; below them the ring is still rails and bracing.
        uPlates: { value: [-178 * DEG, -58 * DEG] },
        uOpen: { value: [-56.5 * DEG, -10 * DEG] },
        uHub: { value: new Vector3(composition.hubAzimuth * DEG, 0.055, 0.036) },
      },
    });

    const u = this.material.uniforms;
    rig.bind(u.uTop.value, (r) => r.sky.top);
    rig.bind(u.uMid.value, (r) => r.sky.mid);
    rig.bind(u.uHor.value, (r) => r.sky.horizon);
    rig.bind(u.uGnd.value, (r) => r.sky.ground);
    rig.bind(u.uSun.value, (r) => r.sky.sun);
    rig.bind(u.uAcc.value, (r) => r.sky.ring);
    rig.bind(u.uAcc2.value, (r) => r.sky.ringShade);
    rig.bind(u.uSpire.value, (r) => r.sky.spire);
    rig.bind(u.uLights.value, (r) => r.sky.lights);
    rig.level({ day: 0.045, dusk: 0.15, night: 0.032 }, (v) => (u.uSunSize.value = v));
    rig.level({ day: 0, dusk: 1, night: 0 }, (v) => (u.uBands.value = v));
    rig.level({ day: 0, dusk: 0.15, night: 1 }, (v) => (u.uStars.value = v));
    rig.level({ day: 0, dusk: 0, night: 1 }, (v) => (u.uAurora.value = v));
    rig.level({ day: 0, dusk: 0.75, night: 1 }, (v) => (u.uLightsGain.value = v));
    rig.level({ day: 0.62, dusk: 0.86, night: 0.92 }, (v) => (u.uRingSolid.value = v));

    this.mesh = new Mesh(new SphereGeometry(1, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  /** 1 as built; 0 as the glasses show it: your own room in place of the sky. */
  setOpacity(amount: number): void {
    this.material.uniforms.uOpacity.value = amount;
  }
}
