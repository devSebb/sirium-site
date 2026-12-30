import { BufferGeometry, CatmullRomCurve3, DoubleSide, Float32BufferAttribute, Mesh,
  ShaderMaterial, Vector3, type Group } from 'three';
import { exposure, radiance } from './radiance';
import type { Finish } from './projection';
import { pi, sin, cos } from './form';

export type Point = [number, number, number];
type Sheet = (u: number, v: number) => Point;
export const Skin = 0, Hair = 1, Gold = 2, Shade = 3, Enamel = 4, Light = 5, Inlay = 6;

/** A portrait is a single etched surface, including all of its fine strokes.
 * The sculptor's coordinates are millimetres relative to the neck pivot. */
export class Engraving {
  stretch = 1;
  // A positive group marks a course of Parallax's dome. Negative groups
  // mark the loose gold flecks and isolated stars riding on the outer rim.
  motion = 0;
  private positions: number[] = [];
  private index: number[] = [];
  private pattern: number[] = [];
  private uv: number[] = [];

  patch(kind: number, cols: number, rows: number, draw: Sheet, grooves = 1, loop = false) {
    const start = this.positions.length / 3;
    const count = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      for (let i = 0; i < count; i++) {
        const u = i / cols;
        const [x, y, z] = draw(u, v);
        this.positions.push(x * .001, (y - (this.stretch-1)*Math.max(0,138-y)) * .001, (z < 0 ? z*.806 : z) * .001);
        this.uv.push(u, v);
        this.pattern.push(kind, grooves, this.motion);
        if (j === rows || i === cols) continue;
        const a = start + j * count + i;
        const b = start + j * count + (i + 1) % count;
        this.index.push(a, b, b + count, a, b + count, a + count);
      }
    }
  }

  /** A tapered lock or pen stroke. A transported frame keeps a swept part
   * continuous when the tangent passes over the top of the skull. */
  stroke(kind: number, points: Point[], width: number, depth = width, taper = .45,
    normal: Point = [0, 0, 1], grooves = 1, steps = points.length * 4) {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
    const tangent = new Vector3(), across = new Vector3(), face = new Vector3(...normal);
    const path = curve.getPoints(steps);
    const sides = width < 2.5 ? 6 : width < 6 ? 8 : 14;
    let w = 0, d = 0, centre = path[0];
    this.patch(kind, sides, steps, (u, v) => {
      if (u === 0) {
        const j = Math.round(v * steps);
        centre = path[j];
        tangent.subVectors(path[Math.min(steps, j + 1)], path[Math.max(0, j - 1)]).normalize();
        across.crossVectors(face, tangent);
        if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
        across.normalize();
        face.crossVectors(tangent, across).normalize();
        const radius = .018 + .982 * Math.max(0, sin(pi * v)) ** taper;
        w = radius * width;
        d = radius * depth;
      }
      const a = cos(2*pi*u) * w, b = sin(2*pi*u) * d;
      return [centre.x + a * across.x + b * face.x, centre.y + a * across.y + b * face.y,
        centre.z + a * across.z + b * face.z];
    }, grooves);
  }

  mount(head: Group, finish: Finish, mode: number, lunar: boolean) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('pattern', new Float32BufferAttribute(this.pattern, 3));
    geo.setIndex(this.index);
    geo.computeVertexNormals();
    exposure(geo);
    const action = { value: 0 };
    const mat = new ShaderMaterial({
      side: DoubleSide,
      uniforms: { ...finish.shared, action, mode: { value: mode }, lunar: {value: Number(lunar)} },
      vertexShader: `
        uniform mat4 toRig;
        uniform float clock, action, voice;
        attribute vec3 pattern;
        attribute float exposure;
        varying vec2 grainUV, code;
        varying vec3 local, normalV, eye;
        varying float level, sky;
        void main() {
          vec3 q = position;
          float layer = pattern.z;
          if (layer > 0.) {
            q.y += layer * (.00045 + .002 * action);
            q.x += .0028 * layer * action * sin(1.65*clock + layer*.82);
          }
          if (layer < 0.) {
            float a = 1.19*clock + layer*1.87;
            q.xyz += vec3(.009*sin(a), .016*cos(a), .011*cos(a*.72)) * (.58 + action + voice);
          }
          vec4 p = modelViewMatrix * vec4(q, 1.);
          local = q * 1000.;
          level = (toRig * modelMatrix * vec4(q, 1.)).y;
          grainUV = uv;
          code = pattern.xy;
          sky = exposure;
          normalV = normalMatrix * normal;
          eye = -p.xyz;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec2 grainUV, code;
        varying vec3 local, normalV, eye;
        varying float level, sky;
        uniform float top, clock, dusk, voice, mode, deep, lunar;
        uniform vec3 gold, body;
        float engraving(float s) {
          float fw = max(.001, fwidth(s));
          float t = abs(fract(s + .5) - .5);
          float spread = sqrt(.0042 + .21*fw*fw);
          float core = .065/spread * exp(-t*t/(spread*spread));
          return mix(core + .19*exp(-t*t*23.), .18, smoothstep(.22,.74,fw));
        }
        float dust(vec2 cell) {
          vec3 q = fract(vec3(cell.xyx) * vec3(.1031,.1030,.0973));
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        void main() {
          if (level > top) discard;
          vec3 p = local, n = normalize(normalV), view = normalize(eye);
          if (dot(n,view) < 0.) n = -n;
          float kind = code.x;
          float facing = clamp(dot(n, view), 0., 1.);
          float rim = pow(1.-facing, 3.6);
          float grazing = pow(1.-facing, .81);
          float sun = max(0.,dot(n,normalize(vec3(-.74,.68,.08))));
          float bounce = max(0.,dot(n,normalize(vec3(.89,.22,-.19))));
          float satin = pow(max(0.,dot(n,normalize(vec3(-.57,.68,.49)))),14.);
          vec3 straw = vec3(1.,.61,.205);
          vec3 pearl = vec3(1.,.87,.56);
          vec3 tint = mix(mix(gold,vec3(1.,.29,.042),.76),mix(body,vec3(.38,.42,1.),.47),deep);
          vec3 glint = mix(straw, vec3(.69,.8,1.),deep*.78);
          vec3 dark = mix(vec3(.025,.006,.001), vec3(.009,.015,.056),deep);
          float access = smoothstep(.21,1.,sky);
          float occlusion = .61+.39*access;
          // Shape the thin section through the actual relief of the face.
          float line = engraving((p.y + .113*p.z + .022*p.x + .77*sin(p.z*.078)) / 6.8);
          if (mode == 1.) line = engraving((p.x + .31*p.z + 3.1*sin(.037*p.y+.016*p.x))/4.85);
          if (mode == 2.) {
            vec2 cell = grainUV * vec2(93.,48.);
            float r = dust(floor(cell));
            float dist = length(fract(cell) - .26 - .49*vec2(r, fract(31.*r)));
            float pin = (1.-smoothstep(.032,.19,dist))*(.36+4.4*r*r);
            line = .028*line + mix(pin,.065,smoothstep(.23,.83,fwidth(cell.y)));
          }
          if (mode == 3.) line = 0.;
          vec2 socket = vec2(abs(p.x)-32.,p.y-133.)/vec2(20.,9.);
          vec2 lips = vec2(p.x,p.y-70.)/vec2(24.,12.);
          float features = max(exp(-dot(socket,socket)),exp(-dot(lips,lips)))*smoothstep(37.,68.,p.z);
          float halo = .32 + .14*sin(.63*clock + .021*p.x + .033*p.y);
          float edge = .175*grazing + 1.73*rim;
          float tissue = .079 + .27*sun*sun + .15*bounce + .056*satin;
          vec3 c = dark + tint*tissue;
          c += glint*(.05*satin + .12*sun*sun*sun + .04*bounce + edge);
          c += glint*line*(.16+.21*sun+.15*bounce+.27*grazing)*(1.-.56*features);
          c *= occlusion * (1.-.17*features);
          c += pearl*(.4+.6*access)*pow(1.-facing,12.);
          if (mode==4.) c *= .53;
          if (mode==5.) c *= vec3(1.46,1.16,.78);
          if (mode==2.) c = c*.57 + glint*line*.32;
          if(kind > .5 && kind < 1.5) {
            // Follow the sweep of the lock. Keep the broad silk reflection
            // separate from the fine, irregular fibres within it.
            float u = grainUV.x*code.y, v = grainUV.y;
            float path = u + .16*sin(6.*v+1.4*u) + .08*sin(v*11.-u*2.4);
            float fibres = engraving(1.62*path) + .39*engraving(3.5*path+.26*sin(u*4.));
            float strand = .66+.34*sin(4.31*u+v*1.8);
            float gloss = pow(max(0.,dot(n,normalize(vec3(-.56,.82,.19)))),7.);
            float tip = 1.-smoothstep(.6,1.,abs(2.*v-1.));
            float lift = smoothstep(96.,260.,p.y);
            float sweep = .22+.78*pow(.5+.5*sin(.089*p.y+.023*p.x+.032*p.z),2.);
            float fire = .32*gloss + .41*rim + .14*sun*sun + .045*bounce;
            vec3 hair = dark + tint*(.057+.19*lift+.17*sun+.10*bounce);
            hair += glint*(fire + fibres*strand*(.12+.32*sun+.16*grazing+.27*gloss)*(.41+.59*tip));
            hair *= (.14+.86*occlusion)*(.53+.47*lift);
            hair += glint*sweep*pow(lift,3.)*(.14+.34*fibres);
            if(mode==3.) hair = mix(c*.77,hair*.62,.39)+glint*.11*gloss;
            if(mode==1.) {
              float crest = smoothstep(130.,260.,p.y);
              hair+=glint*(.21+.71*fibres)*crest*crest;
            }
            if(mode==4.) hair = mix(c, hair*.56, .1+.54*smoothstep(150.,230.,p.y));
            if(mode==5.) {
              float crop = smoothstep(130.,223.,p.y+11.*sin(.062*p.x));
              hair = mix(c, hair*vec3(1.17,.99,.72),.15+.77*crop);
            }
            if(mode==2.) hair = c*.79 + glint*line*.23;
            if(mode==1. || mode==0.) hair += glint*(.12*lift + .19*fibres)*lift;
            c = hair;
          }
          if(kind > 1.5 && kind < 2.5) c = straw*(.59+.67*sun+.93*rim+.41*satin);
          if(kind > 2.5 && kind < 3.5) c = dark + tint*(.025+.083*sun+.039*rim+.042*bounce);
          if(kind > 3.5 && kind < 4.5) c = dark*.62 + glint*(.018+.042*sun+.13*satin+.4*edge);
          if(kind > 4.5) c = pearl*(.98 + halo + .75*voice);
          if(kind > 5.5) {
            vec2 uv = grainUV - vec2(.5,.51);
            float pupil = 1.-smoothstep(.08,.16, length(uv*vec2(1.,.19)));
            float fleck = exp(-dot(uv-vec2(-.061,.13),uv-vec2(-.061,.13))*430.);
            c = dark+tint*(.11+.09*sun)*(1.-.86*pupil)+glint*(.39*fleck+.041*rim);
          }
          if (lunar > .5 && kind < .5) {
            float shadow = smoothstep(-25.,27.,p.x + .37*(p.y-120.) - 14.*sin(clock*.45));
            c *= mix(vec3(1.), vec3(.19,.23,.38), shadow);
            c += pearl * rim * .37;
          }
          c += pearl*exp(-abs(level-top)*78.)*1.6;
          gl_FragColor = vec4(c * (1.-.14*dusk), 1.);
          #include <colorspace_fragment>
        }`,
    });
    head.add(new Mesh(geo, mat), radiance(geo, finish));
    return action;
  }
}
