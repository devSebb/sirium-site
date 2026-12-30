import {
  Color, DoubleSide, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry,
} from 'three';
import { TONE, type Candidate } from '../kit';
import { Engraving, Hair, Gold, type Point } from './etch';
import { coiffure } from './locks';
import { sculpt } from './sculpt';
import { type Instrument } from './instrument';
import { perform } from './perform';

const sun = new Color(TONE.light);
const amber = new Color(TONE.amber);
const mint = new Color(TONE.mint);

const disc: Instrument = pivot => {
  const uniforms = {
    light: { value: sun.clone() },
    mintLight: { value: mint },
    width: { value: .13 },
    ripple: { value: -1 },
    pulse: { value: 0 },
  };
  // A closed, shallow lens. Its polished edge and window reflections move
  // with the view while the crescent stays in the glass.
  const glass = new Mesh(new SphereGeometry(1, 64, 32), new ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 point, normalV, eye;
      void main() {
        point = position;
        normalV = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 light, mintLight;
      uniform float width, ripple, pulse;
      varying vec3 point, normalV, eye;
      void main() {
        vec3 n = normalize(normalV), v = normalize(eye);
        vec3 reflected = reflect(-v, n);
        float rim = pow(1. - max(0., dot(n,v)), 2.5);
        vec2 p = point.xy;
        float radius = length(p);
        float inner = length(p - width * normalize(vec2(.76,-.65)));
        float aa = max(fwidth(inner), .009);
        float crescent = smoothstep(1.-aa, 1.+aa, inner);
        float limb = smoothstep(.957, 1., radius);
        float reflection = reflected.x * .71 + reflected.y * .42 + p.x * .27;
        float panes = smoothstep(.12,.16,reflection) * (1.-smoothstep(.42,.49,reflection));
        panes *= 1.-.67*smoothstep(.28,.46,abs(p.y+.14*p.x));
        panes *= .2+.8*smoothstep(.04,.14,abs(reflection-.27));
        float wave = exp(-210.*pow(p.x-.24*p.y-ripple,2.)) * pulse;
        vec3 c = mix(vec3(.009,.015,.054),vec3(.044,.076,.185),.5+.5*p.y);
        c += vec3(.19,.23,.33)*panes*.42 + vec3(.13,.22,.49)*(rim*.7+limb*.34);
        c += light * (crescent*(.82+limb*.64));
        c += mintLight*wave*.83;
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
  glass.scale.set(.272, .272, .024);
  pivot.add(glass);

  return g => {
    const w = g.weight;
    const wait = w['needs-you'];
    const presence = MathUtils.smoothstep(g.presence, 0, 1);
    const entry = 1 - presence;
    const drift = Math.sin(g.t * 1.36) * (1 - w.listening);
    const accent = w.speaking * (.45 * g.voice + .55 * (g.reduced ? .4 : g.beat));
    const nod = w.approved * (g.reduced ? .43 : Math.sin(Math.PI * MathUtils.clamp(g.phase / .96, 0, 1)));
    pivot.position.set(.171 + .106 * wait - .19 * entry + .012 * drift,
      1.414 + .008 * drift - .041 * w.thinking - .18 * w.unbound,
      -.187 - .048 * entry + .035 * wait);
    pivot.rotation.set(.09 + .46 * w.thinking, .35 + .24 * w.thinking - .29 * wait, -.12 + .09 * accent);
    uniforms.width.value = .115 - .085 * w.thinking + .136 * accent + .047 * wait;
    uniforms.light.value.copy(sun).lerp(amber, wait);
    uniforms.ripple.value = g.reduced ? .14 : -1.18 + 2.36 * MathUtils.clamp(g.phase / .96, 0, 1);
    uniforms.pulse.value = nod;
    // The free hand leads through the turn, the trailing hand follows the cloth.
    g.right.set(.258 + .036 * wait, .862 + .047 * w.listening, -.074);
    g.left.set(-.263 - .032 * w.speaking, .809 + .037 * w.thinking, .146);
    g.yaw += .13 * w.listening;
    g.pitch += .17 * w.thinking - .145 * accent + .16 * nod;
  };
};

export function create(): Candidate {
  return perform({
    balance: -0.9,
    cut: 'tunic', sitter: 'eclipse', finish: 'eclipse', anchor: 'orbit',
    lean: -.64, bearing: .72, slim: true, stride: .118,
    tone: 0x252748, trim: 0xffbd73,
    headpiece(head, finish) {
      const pen = new Engraving();
      const bust = sculpt('eclipse', pen);
      coiffure('eclipse', bust, pen);
      // Three strands wind into a single heavy plait, over one shoulder.
      for (let strand=0; strand<3; ++strand) {
        const points: Point[] = [];
        for (let j=0; j<=48; ++j) {
          const u=j/48, a=u*29+strand*2.094;
          const bend=Math.sin(u*Math.PI*.92);
          points.push([-25-81*bend+10*Math.cos(a),199-237*u,-64+135*u*u+9*Math.sin(a)]);
        }
        pen.stroke(Hair,points,10,6,.8,[0,0,1],7,80);
        pen.stroke(Gold,points.map(([x,y,z])=>[x-4,y,z+6]),1,.6,.88,[0,0,1],4,54);
      }
      const portraitFinish = { ...finish, shared: { ...finish.shared, deep: { value: 0 } } };
      pen.mount(head, portraitFinish, 3, false);
    },
    fittings({ body, finish }) {
      const uniforms = {
        toRig: finish.shared.toRig, top: finish.shared.top,
        time: { value: 0 }, pull: { value: 0 }, sweep: { value: 0 },
        accent: { value: 0 }, light: { value: sun.clone() },
      };
      // UVs run along the folds from the bias-cut shoulder to the scalloped hem.
      // The same surface is shaded on both sides, including its turned edge.
      const cape = new Mesh(new PlaneGeometry(1, 1, 64, 55), new ShaderMaterial({
        uniforms, side: DoubleSide,
        vertexShader: `
          uniform mat4 toRig;
          uniform float time, pull, sweep;
          varying vec2 cloth;
          varying vec3 eye, rig;
          void main() {
            cloth = vec2(uv.x, 1.-uv.y);
            float u = cloth.x, v = cloth.y;
            float a = mix(-2.03, 2.85, u);
            float tail = pow(v,.83);
            float shoulder = sin(3.14159*min(pow(v,.66)*2.04,1.));
            float flutter = sin(time*1.75 - v*5.5 + u*4.);
            float fold = cos(34.*u + 4.6*v + 1.3*sin(8.*u-3.*v));
            float deepFold = cos(17.*u + 3.1*v);
            float flare = .015*fold*sin(3.14159*v*.78) + .023*deepFold*tail;
            vec3 collar = vec3(.076*sin(a),1.482-.052*pow(abs(sin(a)),1.4),-.019-.076*cos(a));
            float hem = .45+.23*pow(abs(2.*u-1.),1.55)+.075*u+.025*deepFold;
            vec3 edge = vec3(-.372+.76*u, hem, -.282+.192*pow(abs(2.*u-1.),1.7));
            vec3 p = mix(collar,edge,tail);
            p.x += (.139*sin(a)+.095*smoothstep(.68,.97,u))*shoulder + (.065 + .051*sweep)*v*v + .018*tail*flutter;
            p.y += .012*fold*tail + (.033*flutter+.063*pull)*v*v;
            p.z -= (.111*cos(a)-.161*smoothstep(.59,.97,u))*shoulder + flare + .046*sin(3.14159*v);
            p.z += (.026*flutter-.049*abs(sweep))*v*v;
            vec4 local = vec4(p,1.);
            rig = (toRig * modelMatrix * local).xyz;
            eye = (modelViewMatrix * local).xyz;
            gl_Position = projectionMatrix * vec4(eye,1.);
          }`,
        fragmentShader: `
          uniform float top, accent;
          uniform vec3 light;
          varying vec2 cloth;
          varying vec3 eye, rig;
          void main() {
            if (rig.y>top) discard;
            vec3 n = normalize(cross(dFdx(eye),dFdy(eye)));
            float facing = abs(dot(n,normalize(eye)));
            float rim = pow(1.-facing,2.);
            float sky = abs(dot(n,normalize(vec3(-.55,.76,.35))));
            float fold = .5+.5*cos(34.*cloth.x+4.6*cloth.y+1.3*sin(8.*cloth.x-3.*cloth.y));
            float seam = min(min(cloth.x, 1.-cloth.x),1.-cloth.y);
            float piping = (1.-smoothstep(.001,.005+fwidth(seam),seam));
            vec2 grid = cloth*vec2(79.,117.);
            vec2 cell = floor(grid);
            float star = step(.982,fract(sin(dot(cell,vec2(53.71,91.33)))*17318.27));
            star *= 1.-smoothstep(.065,.2+length(fwidth(grid)),length(fract(grid)-.5));
            star *= 1.-smoothstep(.4,1.2,length(fwidth(grid)));
            float band = exp(-pow((cloth.x-.73+.29*cloth.y)/(.13+.052*accent),2.));
            vec3 c = vec3(.011,.016,.054)*(1.+sky*.73);
            c += vec3(.10,.17,.39)*(rim*.38 + pow(sky,3.)*.23 + star*.35);
            c += light * (band*pow(sky,4.)*pow(fold,3.)*(.244+.23*accent)+piping*(.13+.29*band));
            c += vec3(1.,.73,.4)*exp(-abs(top-rig.y)*76.);
            gl_FragColor = vec4(c,1.);
            #include <colorspace_fragment>
          }`,
      }));
      // The geometry is displaced outside its original XY plane in the shader.
      cape.frustumCulled = false;
      body.add(cape);
      return g => {
        const w = g.weight;
        uniforms.time.value = g.t;
        uniforms.pull.value = .49*w.listening + .66*w['needs-you'] - .5*w.thinking;
        uniforms.sweep.value = MathUtils.clamp(g.travel.x * Number(!g.reduced), -.8, .8)
          + .4 * (1-g.presence) + .22*w['needs-you'];
        uniforms.accent.value = w.speaking * (.56*g.voice+.44*(g.reduced ? .4 : g.beat)) + .7*w['needs-you'];
        uniforms.light.value.copy(sun).lerp(amber, w['needs-you']);
      };
    },
  }, disc);
}
