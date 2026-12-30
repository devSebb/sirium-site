import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, Vector2,
} from 'three';
import { cos, sin } from './form';
import type { Finish } from './projection';

/**
 * Sample the open sky in head space once, at construction. Neighbouring curls,
 * brow ridges, ears and the bridge of the nose all intercept the same rays.
 * The depth grid is coarse (4 mm), so average on the surface before shading.
 */
export function exposure(geo: BufferGeometry) {
  const pos = geo.attributes.position.array;
  const nrm = geo.attributes.normal.array;
  const count = pos.length / 3;
  const light = new Float32Array(count), total = new Float32Array(count);
  const depth = new Float32Array(128*128);
  const cells = new Int32Array(count), z = new Float32Array(count);
  for (let ray = 0; ray < 16; ray++) {
    const az = ray * 2.399963, a = cos(az), b = sin(az);
    const h = (ray+.5)/12 - .35, r = Math.sqrt(1-h*h);
    depth.fill(-1);
    for (let i=0, k=0; i<count; i++, k+=3) {
      const x = pos[k], y = pos[k+1]-.146, f = pos[k+2]+.032;
      const along = x*a + f*b;
      const u = Math.floor(64 + (x*b-f*a)*250);
      const v = Math.floor(64 + (y*r-along*h)*250);
      const j = cells[i] = u + 128*v;
      const d = z[i] = along*r+y*h;
      if (depth[j] < d) depth[j] = d;
    }
    for (let i=0, k=0; i<count; i++, k+=3) {
      // The sculpt includes two-sided pen strokes with both windings.
      const weight = Math.max(.03, (nrm[k]*a+nrm[k+2]*b)*r+nrm[k+1]*h);
      const occluded = Math.min(1, Math.max(0, (depth[cells[i]] - z[i] - .0018)*250));
      light[i] += weight * (1-occluded);
      total[i] += weight;
    }
  }
  const sum = new Float32Array(count), area = new Float32Array(count);
  const idx = geo.index!.array;
  for (let i=0; i<count; i++) light[i] /= total[i];
  for (let i=0; i<idx.length; i+=3) {
    const a=idx[i], b=idx[i+1], c=idx[i+2];
    const f=light[a]+light[b]+light[c];
    sum[a]+=f; sum[b]+=f; sum[c]+=f;
    area[a]+=3; area[b]+=3; area[c]+=3;
  }
  for (let i=0; i<count; i++) light[i] = sum[i]/Math.max(1,area[i]);
  geo.setAttribute('exposure', new Float32BufferAttribute(light,1));
}

/** Small, depth-tested discs carry the light a few millimetres beyond
 * the actual silhouette. One emitter per 5 mm cell bounds the fill cost
 * and prevents denser parts of the mesh from glowing more brightly. */
export function radiance(geo: BufferGeometry, finish: Finish) {
  const pos = geo.attributes.position.array, nrm = geo.attributes.normal.array;
  const pattern = geo.attributes.pattern.array;
  const occupied = new Set<number>();
  const p: number[] = [], n: number[] = [];
  for (let k=0; k<pos.length; k+=3) {
    if (pattern[k]>1 || pattern[k+2]!==0) continue;
    const cell=Math.round(pos[k]*200)+128*Math.round(pos[k+1]*200)+16384*Math.round(pos[k+2]*200);
    if (occupied.has(cell)) continue;
    occupied.add(cell);
    p.push(pos[k],pos[k+1],pos[k+2]);
    n.push(nrm[k],nrm[k+1],nrm[k+2]);
  }
  const points = new BufferGeometry();
  points.setAttribute('position', new Float32BufferAttribute(p,3));
  points.setAttribute('normal', new Float32BufferAttribute(n,3));
  const viewport = new Vector2();
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { ...finish.shared, viewport:{value:viewport} },
    vertexShader: `
      uniform mat4 toRig;
      uniform vec2 viewport;
      uniform float top;
      varying float flux;
      void main(){
        vec4 p = modelViewMatrix * vec4(position,1.);
        vec3 n = normalize(normalMatrix * normal);
        float grazing = abs(dot(n,normalize(p.xyz)));
        float level = (toRig * modelMatrix * vec4(position,1.)).y;
        float diameter = .056 * viewport.y * projectionMatrix[1][1] * length(modelViewMatrix[0].xyz) / (-2.*p.z);
        flux = (1.-smoothstep(.04,.47,grazing))*smoothstep(2.,10.,diameter);
        p.z += .003;
        gl_Position = projectionMatrix*p;
        gl_PointSize = min(diameter,190.);
        if (flux < .01 || level > top) gl_Position = vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      varying float flux;
      uniform float deep;
      void main(){
        vec2 xy = gl_PointCoord-.5;
        float q = dot(xy,xy);
        vec3 tint = mix(vec3(1.,.61,.26),vec3(.46,.6,1.),deep);
        gl_FragColor = vec4(tint, flux*(.006*exp(-25.*q) + .021*exp(-221.*q)));
      }`,
  });
  const light = new Points(points, material);
  light.onBeforeRender = renderer => { renderer.getDrawingBufferSize(viewport); };
  return light;
}
