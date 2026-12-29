import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Sphere,
  Vector3,
} from 'three';

// The strips and the loose sparks sample the same moving surface. The first
// 91 px follow the jacket's hem, then the two tails can roll independently.
const surface = /* glsl */ `
uniform float uTime;
uniform vec3 uDrag;

vec3 coat(float across, float s, float side) {
  bool left = side < 0.0;
  float free = smoothstep(0.06, 0.31, s);
  float lag = s*s*(2.0 - s);
  float curl = free * (1.0 - smoothstep(0.73, 1.0, s));
  float phase = 6.7*s - uTime*1.48;
  float spread = (left ? 221.0 : 253.5)
    + (left ? 139.0 : 97.0) * sin(5.4*s) * exp(-1.55*s);
  float x = side * 0.00064 * spread * (1.0 - smoothstep(0.145, 0.98, s));
  // Both hems describe a common S, then catch up separately as he stops.
  x += curl * (0.046*sin(phase + 0.4) - 0.092*sin(6.45*s-0.8));
  x -= side * curl * 0.052;
  x += curl * side * 0.024 * sin(phase + 0.42*side);

  float roll = free * (4.3*s + 0.46*sin(uTime*1.21 + side));
  float width = (left ? 0.04544 : 0.03104) * (1.0 - pow(s, 1.78))
    * (1.0 + free * (left ? 1.18 : 1.66))
    * (1.0 + 0.28*curl*sin(phase + side));
  float z = 0.052 * curl * sin(5.4*s - uTime*1.36 + side*1.6);
  x += across * width * (0.88 + 0.12*cos(roll*1.68));
  z += width * sin(roll) * (across + 0.32 * (1.0 - across*across));
  float y = mix(0.8992, 0.069, s);
  vec3 trail = vec3(uDrag.x, length(uDrag)*0.27, uDrag.z);
  return vec3(x, y, z) + trail * lag * (0.92 + side*0.08);
}
`;

// Extra room at each edge for the falloff of the incandescent piping.
function tails() {
  const rows = 80;
  const columns = 6;
  const positions: number[] = [];
  const indices: number[] = [];
  for (const side of [0, -1, 1]) {
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= columns; j++) {
        const k = positions.length / 3;
        positions.push(3.2 * (j / columns - 0.5), i / rows, side);
        if (i === rows || j === columns) continue;
        const b = k + columns + 1;
        indices.push(k, b, k + 1, b, b + 1, k + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.boundingSphere = new Sphere(new Vector3(0, 0.45, 0), 0.95);
  return geometry;
}

const light = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform float uOpacity;
const vec3 amber = vec3(1.0, 0.30, 0.041);
const vec3 champagne = vec3(1.0, 0.69, 0.31);

float bell(float x) { return exp(-x*x); }
// Broaden unresolved threads and conserve their integrated light.
float line(float offset, float width, float pixel) {
  float radius = length(vec2(width, 0.56*pixel));
  return bell(offset / radius) * width / radius;
}
`;

export function filaments() {
  const root = new Group();
  root.name = 'Aurelio · filaments';
  const uniforms = {
    uTime: { value: 0 },
    uDrag: { value: new Vector3() },
    uOpacity: { value: 1 },
    uNight: { value: 0 },
  };
  const shared = { uniforms, transparent: true, depthWrite: false };
  const ribbons = new Mesh(tails(), new ShaderMaterial({
    ...shared,
    name: 'Aurelio · silk',
    side: DoubleSide,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      ${surface}
      varying vec3 vSilk;
      void main() {
        vSilk = position;
        vec3 p;
        if (position.z == 0.0) {
          // The inner lining spans both lapels, dissolving into light below the waistcoat.
          float u = 0.5 + 0.5 * position.x;
          vec3 a = coat(0.0, position.y, -1.0);
          vec3 b = coat(0.0, position.y, 1.0);
          p = mix(a, b, u);
          p.z -= 0.03 * (1.0 - position.x*position.x);
        } else {
          p = coat(position.x, position.y, position.z);
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${light}
      varying vec3 vSilk;
      void main() {
        float s = vSilk.y;
        float side = vSilk.z;
        float x = vSilk.x;
        if (abs(side) < 0.5) {
          float pleat = x * 13.0 + 0.6*sin(s*7.0 + uTime);
          float silk = line(fract(pleat) - 0.5, 0.032, fwidth(pleat));
          float edge = 1.0 - smoothstep(0.82, 1.01, abs(x));
          float lining = (1.0 - smoothstep(0.065, 0.51 + 0.16*x, s))
            * smoothstep(0.0, 0.037, s);
          vec3 shade = vec3(0.012,0.003,0.0008) + amber * (0.09*silk + 0.08*s + 0.03*x*x);
          gl_FragColor = vec4(shade,edge*lining*uOpacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
        float pixel = max(0.0001, fwidth(x));
        float edge = abs(x) - 0.965;
        float fabric = 1.0 - smoothstep(-0.64*pixel, 0.64*pixel, edge);
        float phase = 5.8*s - uTime*1.28 + side*0.9;
        float fold = x + 0.61*sin(phase) + 0.17*side;
        float ridge = bell(fold / 0.22);
        float flare = 0.5 + 0.5*cos(phase*1.62 + 2.8*x);

        // A few illuminated hems cross a finer warp. As the view recedes,
        // resolve the warp to its mean instead of letting the lines flicker.
        float thread = (x + 0.11*sin(3.5*x + phase) + 0.05*cos(phase*1.4 - x))*7.5;
        float spacing = fwidth(thread);
        float yarn = mix(0.082, line(fract(thread) - 0.5, 0.046, spacing),
          1.0 - smoothstep(0.3, 0.9, spacing));
        float trim = line(edge, 0.046, pixel);
        float inset = line(edge + 0.15, 0.017, pixel);
        float seam = line(fold, 0.022, fwidth(fold)) * fabric;
        float halo = bell(edge / 0.24);
        float tips = smoothstep(0.64, 0.98, s);
        float gleam = (0.82 + 0.62*flare) * (1.0 + 0.36*uNight);
        vec3 silk = vec3(0.028, 0.009, 0.003);
        silk += amber * (0.036 + 0.124*ridge + 0.12*flare*flare + 0.28*tips);
        silk += amber * yarn * (0.31 + 0.44*flare + 0.82*ridge);
        silk += amber * (halo*0.51 + inset*0.67 + seam*0.86) * gleam;
        silk += champagne * (trim*1.62 + seam*0.36 + inset*0.16) * gleam;
        float body = mix(0.96, 0.72 - 0.15*uNight, smoothstep(0.06, 0.58, s));
        float alpha = fabric * body + 0.42*halo + trim + 0.32*seam;
        float fade = smoothstep(0.0, 0.046, s) * (1.0 - smoothstep(0.95, 1.0, s));
        gl_FragColor = vec4(silk, min(alpha, 1.0)*uOpacity*fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  ribbons.renderOrder = 2;

  // Stable seeds keep a paused or reduced-motion frame deterministic.
  const seeds = new Float32Array(590 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = (i * 0.754877666 + i*i * 0.0013267) % 1;
  const sparks = new BufferGeometry();
  sparks.setAttribute('position', new Float32BufferAttribute(seeds, 3));
  sparks.boundingSphere = new Sphere(new Vector3(0, 0.93, 0), 1.18);
  const dust = new Points(sparks, new ShaderMaterial({
    ...shared,
    name: 'Aurelio · sparks',
    vertexShader: /* glsl */ `
      ${surface}
      varying float vSpark;
      void main() {
        float s = fract(position.x + uTime*(0.083 + 0.12*position.y));
        float side = sign(position.z - 0.5);
        float across = position.y < 0.5 ? -1.0 : 1.0;
        vec3 p = coat(across, s, side);
        // A second stream follows the shoulder and lifts away from the hair.
        bool crest = position.x < 0.36;
        if (crest) {
          float sweep = 0.31 - 0.19*smoothstep(0.03,0.34,s) + 0.052*sin(4.5*s);
          float height = 1.25 + 0.61*s;
          p = vec3(side*sweep, height, -0.012);
        }
        float spread = 0.01 + 0.087*pow(fract(position.y*19.0), 2.0);
        p.xz += spread * vec2(sin(position.z*213.0 + 2.6*s), cos(position.y*124.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        float scale = length(modelViewMatrix[0].xyz) / max(0.1, gl_Position.w);
        float glint = 0.52 + 0.48*sin(position.x*300.0 + uTime*2.2);
        gl_PointSize = clamp((6.4 + 6.0*glint)*scale, 1.5, 6.0);
        vSpark = (crest ? 0.6 : 1.0) * smoothstep(0.01, 0.16, s) * (1.0 - smoothstep(0.73, 1.0, s))
          * (0.26 + 0.65*glint) * smoothstep(0.045, 0.25, scale);
      }
    `,
    fragmentShader: /* glsl */ `
      ${light}
      varying float vSpark;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(mix(amber, champagne, vSpark), bell(5.2*d)*vSpark*uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  dust.renderOrder = 2;

  const ring = new Mesh(new PlaneGeometry(0.78, 0.78), new ShaderMaterial({
    ...shared,
    name: 'Aurelio · orbit',
    side: DoubleSide,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      varying vec2 vPoint;
      void main() {
        vPoint = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${light}
      varying vec2 vPoint;
      void main() {
        float r = length(vPoint);
        float pixel = fwidth(r);
        float d = r - 0.265;
        float arc = 0.86 + 0.14*cos(atan(vPoint.y, vPoint.x + 0.0001)*3.0 - uTime);
        float rim = line(d, max(0.00155, min(0.28*pixel, 0.009)), pixel) * arc;
        float glow = 0.26*bell(d/0.015) + 0.59*bell(r/0.123);
        float core = bell(r/0.046);
        vec3 rgb = amber*(0.67 + 0.28*uNight) + champagne*(core + 1.6*rim);
        gl_FragColor = vec4(rgb, min(1.0, 1.62*rim + glow + core)*uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  ring.renderOrder = 1;
  ring.rotation.x = -1.44;
  ring.position.y = 0.064;
  root.add(ring, ribbons, dust);

  function update(time: number, drag: Vector3, night: number, opacity: number, reduced: boolean) {
    uniforms.uTime.value = reduced ? 0 : time;
    uniforms.uNight.value = night;
    uniforms.uOpacity.value = opacity;
    if (reduced) uniforms.uDrag.value.set(0, 0, 0);
    else uniforms.uDrag.value.copy(drag);
    root.visible = opacity > 0.001;
  }
  return { root, update };
}
