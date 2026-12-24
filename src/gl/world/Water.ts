import { Color, Mesh, Path, Shape, ShapeGeometry, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { LookRig } from '../look/LookRig';

const vertexShader = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 projected;
  varying vec3 world;
  void main() {
    world = (modelMatrix * vec4(position,1.)).xyz;
    projected = textureMatrix * vec4(position,1.);
    gl_Position = projectionMatrix * viewMatrix * vec4(world,1.);
  }
`;

const waves = /* glsl */ `
  varying vec3 world;
  uniform vec3 sky, line, sun, sunDir;
  uniform float clockTime, night;
  float hash(vec2 p) {
    vec3 p3 = fract(p.xyx * vec3(.1031,.103,.0973));
    p3 += dot(p3,p3.yzx + 33.33);
    return fract((p3.x + p3.y)*p3.z);
  }
  float noise(vec2 p) {
    vec2 f = fract(p), i = floor(p);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  vec2 swell(vec2 p) {
    float t = clockTime;
    vec2 a = vec2(.74*p.x + .51*p.y, -.46*p.x + .86*p.y);
    float w1 = noise(a * vec2(1.15,10.) + vec2(t*.27,t*.99));
    float w2 = noise(p * vec2(2.,16.) + vec2(t*.35,-t*1.2));
    float w3 = noise(a * vec2(7.,33.) + vec2(-t*.21,t*1.23));
    float bend = sin(a.y * 4.3 + w2 + w3 - t*1.15);
    return vec2(w2-.5 + .21*bend, w1-.5 + (w3-.5)*.62 + .14*bend + .23*(w2-.5));
  }
  vec3 glimmer(vec3 v, vec2 n) {
    vec3 reflected = reflect(-v,normalize(vec3(n.x*.145,1.,n.y*.22)));
    float source = max(0.,dot(reflected,normalize(sunDir)));
    return sun * (pow(source,1400.) * 2.5 + pow(source,56.) * .15);
  }
`;

const reflectionShader = /* glsl */ `
  varying vec4 projected;
  uniform sampler2D tDiffuse;
  uniform float coast;
  ${waves}
  void main() {
    vec3 v = normalize(cameraPosition-world);
    vec2 n = swell(world.xz * mix(1.,.27,coast));
    vec2 uv = projected.xy / projected.w;
    float distanceToEdge = min(1.,min(uv.y,1.-uv.y)*15.);
    uv += n * vec2(.0075,.0245) * max(distanceToEdge,0.);
    vec3 view = texture2D(tDiffuse,uv).rgb;
    float depth = smoothstep(122.,249.,length(cameraPosition-world));
    view = mix(view, sky*.68, depth*coast*.66);
    float fresnel = pow(1.-max(0.,v.y),3.);
    vec3 bottom = mix(vec3(.041,.073,.068), vec3(.005,.011,.019),night);
    vec3 color = mix(bottom,view * vec3(.9,.88,.82), .49+.47*fresnel);
    // Converge on the same haze as the lower sky before the camera's far plane.
    // The reflection target ends before the horizon on elevated shots.
    float mist = smoothstep(120.,315.,length(cameraPosition-world));
    color = mix(color, line*.82 + sky*.041, coast*mist);
    color *= 1. + n.y*.061*(1.-mist);
    color += glimmer(v,n)*(1.-mist);
    gl_FragColor = vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const seaShader = /* glsl */ `
  ${waves}
  void main() {
    vec3 v = cameraPosition-world;
    float dist = length(v);
    v /= dist;
    vec2 n = swell(world.xz*.16);
    float f = pow(1.-clamp(v.y+n.y*.045,0.,1.),6.);
    vec3 deep = mix(vec3(.027,.095,.116),vec3(.003,.01,.028),night);
    vec3 color = mix(deep,sky*.51, .18+f*.65);
    color += glimmer(v,n);
    color *= max(.05,1.+.16*n.y);
    color = mix(color,line, smoothstep(100.,340.,dist)*.82);
    gl_FragColor = vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** One planar reflection target serves the approach pool and the open water on the return flight. */
export class Water {
  readonly sea: Mesh;
  readonly mirror: Reflector;
  private readonly coast = { value: 0 };
  private lastReflection = -1;
  private refresh = true;
  private readonly clock = { value: 0 };

  constructor(rig: LookRig, direction: Vector3) {
    const uniforms = {
      clockTime: this.clock,
      coast: this.coast,
      sunDir: { value: direction },
      sun: { value: rig.bind(new Color(), (r) => r.sky.sun) },
      sky: { value: rig.bind(new Color(), (r) => r.sky.mid) },
      line: { value: rig.bind(new Color(), (r) => r.sky.horizon) },
      night: { value: 0 },
    };
    rig.level({ day: 0, dusk: 0.34, night: 1 }, (n) => (uniforms.night.value = n));
    const compact = innerWidth < 800;
    this.mirror = new Reflector(new PlaneGeometry(54, 31), {
      textureWidth: compact ? 576 : 1056,
      textureHeight: compact ? 576 : 624,
      multisample: 0,
      clipBias: 0.002,
      shader: {
        uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
        vertexShader,
        fragmentShader: reflectionShader,
      },
    });
    // Reuse the last reflection between updates on a stationary view. Ripples still run
    // at the display rate. Any camera travel or lighting change refreshes it immediately.
    const draw = this.mirror.onBeforeRender.bind(this.mirror);
    this.mirror.onBeforeRender = (...args) => {
      if (!this.refresh && this.clock.value - this.lastReflection < 0.065) return;
      draw(...args);
      this.lastReflection = this.clock.value;
    };
    this.mirror.rotation.x = -Math.PI / 2;
    this.mirror.position.set(0, -0.807, 36.5);
    Object.assign((this.mirror.material as ShaderMaterial).uniforms, uniforms);
    const sea = new ShaderMaterial({ uniforms, vertexShader, fragmentShader: seaShader });
    // Cut out the stair and subterranean gallery before turning the waterline horizontal.
    // Their floors lie below sea level. Looking down the stair must never show open water.
    const ocean = new Shape();
    ocean.moveTo(-405, -405).lineTo(405, -405).lineTo(405, 405).lineTo(-405, 405).closePath();
    const pit = new Path();
    pit.moveTo(-29, -2).lineTo(-29, 15).lineTo(-3, 15).lineTo(-3, -2).closePath();
    ocean.holes.push(pit);
    this.sea = new Mesh(new ShapeGeometry(ocean).rotateX(-Math.PI / 2), sea);
    this.sea.position.y = -3.22;
  }

  update(t: number, elapsed: number, refresh: boolean): void {
    this.refresh = refresh;
    this.clock.value = elapsed;
    const coast = t > 10.72;
    this.mirror.visible = t < 1.12 || coast;
    this.coast.value = coast ? 1 : 0;
    this.mirror.position.set(0, coast ? -3.22 : -0.807, coast ? 0 : 36.5);
    this.mirror.scale.set(coast ? 14 : 1, coast ? 24 : 1, 1);
    this.sea.visible = !coast;
  }
}
