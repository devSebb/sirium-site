import { BufferAttribute, BufferGeometry, ShaderMaterial } from 'three';
import { pchip, smoothstep } from '../../math';
import type { createSharedUniforms } from './lightMaterial';

type Shared = ReturnType<typeof createSharedUniforms>;

/**
 * One continuous cloak, open at the front. Each cross section gives
 * height, width, depth and the half angle of the opening. The edges pass
 * outside the lens when the Steward draws breath to listen.
 */
const SECTIONS = [
  [1.485, 0.083, 0.074, 0.055],
  [1.46, 0.156, 0.113, 0.18],
  [1.418, 0.252, 0.143, 0.33],
  [1.385, 0.281, 0.155, 0.39],
  [1.325, 0.278, 0.163, 0.43],
  [1.254, 0.264, 0.169, 0.436],
  [1.181, 0.241, 0.158, 0.38],
  [1.09, 0.222, 0.149, 0.26],
  [0.986, 0.215, 0.144, 0.13],
  [0.88, 0.212, 0.154, 0.26],
  [0.72, 0.234, 0.171, 0.61],
  [0.48, 0.271, 0.188, 0.9],
  [0.24, 0.307, 0.226, 1.12],
  [0.12, 0.329, 0.235, 1.24],
].reverse();

const tau = Math.PI * 2;

export function drape(distant: boolean) {
  const rows = distant ? 25 : 45;
  const width = distant ? 72 : 108;
  const geometry = new BufferGeometry();
  const xyz: number[] = [];
  const panel: number[] = [];
  const triangles: number[] = [];
  const profile = (component: number) =>
    pchip(
      SECTIONS.map((p) => p[0]),
      SECTIONS.map((p) => p[component]),
    );
  const radius = profile(1);
  const depth = profile(2);
  const opening = profile(3);
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const y = 1.485 - 1.365 * (0.22 * t + 0.78 * t * t);
    const low = 1 - smoothstep(0.19, 1.39, y);
    const scoop = 1 - smoothstep(0, 0.6, Math.abs(y - 0.97));
    const collar = smoothstep(1.28, 1.47, y);
    const slit = opening(y);
    const rx = radius(y);
    const rz = depth(y);
    for (let j = 0; j <= width; j++) {
      const u = j / width;
      const side = j <= width / 2 ? 1 : -1;
      const border = Math.min(u, 1 - u);
      const angle = slit + (tau - 2 * slit) * u;
      const across = 1 - Math.cos(angle);
      // Each fold flares away from the neck and sags toward the centre.
      const pleat = u * 18 + 0.21 * Math.sin(2 * angle + 2.3 * t) * scoop;
      const crease = Math.cos(pleat * tau);
      const amplitude = (0.023 + low * 0.028) * (0.4 + 0.6 * Math.abs(Math.cos(angle)));
      const fullness = 1 + amplitude * crease * smoothstep(0, 0.05, border);
      const x = rx * Math.sin(angle) * fullness;
      const z = rz * Math.cos(angle) * fullness;
      const drop = (1 - Math.min(1, across * 1.75)) * (0.054 + 0.042 * side) * scoop;
      const sweep = low * (0.06 * Math.sin(3 * angle) - 0.08 * Math.cos(angle));
      xyz.push(x, y - drop + sweep - collar * 0.003 * crease, z - 0.064 * low);
      panel.push(u, pleat, side);
      if (row === rows || j === width) continue;
      const a = row * (width + 1) + j;
      const b = a + width + 1;
      triangles.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(xyz), 3));
  geometry.setAttribute('panel', new BufferAttribute(new Float32Array(panel), 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += 0.43;
  return geometry;
}

const vertexShader = /* glsl */ `
attribute vec3 panel;
uniform vec3 uDrag;
uniform float uOpen;
uniform float uWind;
varying vec3 vPanel;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
void main() {
  vPanel = panel;
  vHeight = position.y;
  vec3 p = position;
  float down = clamp((1.41 - p.y) / 1.25, 0.0, 1.0);
  float hem = down * down;
  float drift = length(uDrag);
  float ripple = sin(11.0 * down + panel.x * 12.56 - uWind);
  float seam = min(panel.x, 1.0 - panel.x);
  p.x += panel.z * uOpen * 0.035 * (1.0 - smoothstep(0.0,0.19,seam)) *
    (1.0 - smoothstep(0.07,0.27,abs(1.25 - p.y)));
  vec3 breeze = vec3(uDrag.x, 0.32 * drift, uDrag.z);
  p += breeze * hem * (1.19 + 0.17 * ripple);
  p.x += hem * drift * 0.19 * ripple;
  vec3 n = normal;
  n.y += 2.0 * down * dot(n, breeze);
  vNormal = normalMatrix * n;
  vec4 eye = modelViewMatrix * vec4(p,1.0);
  vView = -eye.xyz;
  gl_Position = projectionMatrix * eye;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uBody;
uniform vec3 uRim;
uniform vec3 uLine;
uniform vec3 uBrass;
uniform vec3 uShell;
uniform float uNight;
uniform float uOpacity;
uniform float uClimb;
uniform float uThink;
varying vec3 vPanel;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
float line(float d, float width) {
  float p = max(fwidth(d), 0.00001);
  return (1.0 - smoothstep(max(width-p*0.5,0.0),width+p*0.6,abs(d))) * min(1.0, 2.0*width/p);
}
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(vView);
  vec3 R = reflect(-V, N);
  float fresnel = pow(1.0 - clamp(dot(N,V),0.0,1.0), 2.0);
  float key = max(dot(N, vec3(-0.63,0.62,0.46)),0.0);
  float seam = min(vPanel.x, 1.0 - vPanel.x);
  float band = cos(6.283185 * vPanel.y) * 0.5 + 0.5;
  float glint = pow(1.0-abs(R.x*0.8+0.18),5.0) + pow(max(R.y,0.0),6.0);
  float shoulder = smoothstep(1.06, 1.48, vHeight);
  float lifted = 0.049 + 0.17 * shoulder + 0.082 * uNight;
  vec3 silk = mix(uBody * 0.28, mix(uRim, uShell, 0.37), lifted);
  silk *= 0.22 + 0.73 * key + 0.74 * band;
  float thread = 0.5 + 0.5 * cos(vPanel.y * 31.416);
  silk += thread * (1.0 - smoothstep(0.04, 0.095, fwidth(vPanel.y))) * 0.066 * uLine;
  silk += uShell * glint * 0.13 + uRim * fresnel * 0.44;
  silk += uLine * (0.13 + uNight * 0.10) * pow(band, 4.0);
  float bead = cos(vHeight * 213.0);
  float braid = line(seam - 0.022, 0.008);
  float trim = line(seam - 0.003,0.003) + line(seam - 0.036,0.0014) +
    line(seam - 0.011, 0.0017) + line(seam - 0.022 - 0.0042 * bead, 0.0016);
  float collar = line(vHeight - 1.479, 0.0025);
  float stripe = line(seam - 0.111, 0.0016) + line(seam - 0.118, 0.0011);
  trim += stripe * (1.0 - smoothstep(1.25,1.42,vHeight));
  vec3 bronze = uBrass * (0.26 + key * 1.5 + 1.46 * glint + 0.48 * band) + uShell * fresnel * 0.65;
  vec3 tint = mix(silk, uBody * 0.26, braid);
  tint = mix(tint, bronze, clamp(trim + collar, 0.0,1.0));
  float climb = (vHeight - 0.16 - uClimb * 1.26) * 11.0;
  tint += uLine * uThink * exp(-climb * climb) * (0.48 + 0.58 * band);
  // The distant silhouette catches the same mint as the inner lantern.
  float distanceFade = smoothstep(4.0, 14.0, length(vView));
  tint = mix(tint, uRim * (0.58 + 0.63 * band) + uShell * 0.23, distanceFade);
  float fade = smoothstep(0.11, 0.51, vHeight + 0.08 * band - 0.10 * seam);
  float alpha = mix(0.69, 1.0, smoothstep(0.31,1.14,vHeight)) * fade * uOpacity;
  gl_FragColor = vec4(tint, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function mantleMaterial(shared: Shared) {
  return new ShaderMaterial({
    name: 'StewardMantle',
    uniforms: shared,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  });
}
