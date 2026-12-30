import { BufferGeometry, CatmullRomCurve3, DoubleSide, Float32BufferAttribute, Mesh,
  ShaderMaterial, Vector3, type Group } from 'three';
import type { Finish } from './projection';
import { pi, sin, cos } from './form';

export type Point = [number, number, number];
type Sheet = (u: number, v: number) => Point;
export const Skin = 0, Hair = 1, Ink = 2, Gold = 3, Shade = 4, Enamel = 5, Light = 6, Bronze = 7;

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
        this.positions.push(x * .001, (y - (this.stretch-1)*Math.max(0,138-y)) * .001, z * .001);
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
    const action = { value: 0 };
    const mat = new ShaderMaterial({
      side: DoubleSide,
      uniforms: { ...finish.shared, action, mode: { value: mode }, lunar: {value: Number(lunar)} },
      vertexShader: `
        uniform mat4 toRig;
        uniform float clock, action, voice;
        attribute vec3 pattern;
        varying vec2 grainUV, code;
        varying vec3 local, normalV, eye;
        varying float level;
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
          normalV = normalMatrix * normal;
          eye = -p.xyz;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec2 grainUV, code;
        varying vec3 local, normalV, eye;
        varying float level;
        uniform float top, clock, dusk, voice, mode, deep, lunar;
        uniform vec3 gold, body;
        float engraving(float s) {
          float fw = max(.001, fwidth(s));
          float t = abs(fract(s + .5) - .5);
          float stroke = 1. - smoothstep(.015, .095 + fw*.46, t);
          return mix(stroke, .09, smoothstep(.24,.82,fw));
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
          float rim = pow(1.-facing, 2.4);
          float grazing = pow(1.-facing, .71);
          float sun = max(0., dot(n, normalize(vec3(-.62,.74,.37))));
          float bounce = max(0., dot(n, normalize(vec3(.72,.2,.16))));
          float satin = pow(max(0.,dot(n, normalize(vec3(-.48,.58,.65)))), 15.);
          vec3 straw = mix(gold, vec3(1.,.84,.51), .46);
          vec3 pearl = vec3(1.,.89,.65);
          vec3 tint = mix(mix(gold, vec3(1.,.37,.085), .44), mix(body, vec3(.49,.52,1.),.44), deep);
          vec3 glint = mix(straw, vec3(.68,.79,1.), deep*.67);
          vec3 dark = mix(vec3(.028,.009,.003), vec3(.009,.015,.056), deep);
          // A section follows cheek and brow relief and turns with the sitter.
          float line = engraving((p.y + .105*p.z + .016*p.x + .7*sin(p.z*.09)) / 5.4);
          float pin = 0.;
          if (mode == 1.) line = engraving((p.x + .145*p.z + 2.6*sin(.041*p.y+.012*p.x))/4.);
          if (mode == 2.) {
            vec2 cell = grainUV * vec2(145.,69.);
            float r = dust(floor(cell));
            float dist = length(fract(cell) - .28 - .43*vec2(r, fract(31.*r)));
            pin = (1.-smoothstep(.045,.18,dist)) * (.25 + 1.55*r);
            line = .17*line + mix(pin,.06,smoothstep(.3,.82,fwidth(cell.y)));
          }
          if (mode == 3.) line *= .065;
          float mouth = exp(-pow(abs(p.y-66.)/30.,2.)-pow(abs(p.x)/42.,2.));
          line *= (1.-.79*mouth);
          float edge = (.27*grazing + .96*rim);
          float halo = .32 + .14*sin(.63*clock + .021*p.x + .033*p.y);
          vec3 c = dark + tint*(.029+.335*sun+.074*bounce);
          c += glint*(.093*satin + .059*bounce + .81*line*(.34+.59*sun) + .82*edge);
          if(kind > .5 && kind < 1.5) {
            float grain = engraving(grainUV.x*code.y + .25*sin(grainUV.y*9. + grainUV.x*5.));
            c = dark*.62 + tint*(.039+.18*sun+.07*bounce);
            c += glint*(.15*satin + .04*bounce + .51*edge + grain*(.13+.37*sun+.29*grazing));
            c += straw*.09*pow(1.-abs(2.*grainUV.y-1.),2.);
          }
          if(kind > 1.5 && kind < 2.5) c = dark*.62 + tint*(.009+.02*sun+.071*rim);
          if(kind > 2.5 && kind < 3.5) c = straw*(.52+.63*sun+.7*rim+.33*satin);
          if(kind > 3.5 && kind < 4.5) c = dark + tint*(.02+.062*sun+.061*rim+.019*bounce);
          if(kind > 4.5 && kind < 5.5) c = dark*.62 + glint*(.018+.042*sun+.13*satin+.4*edge);
          if(kind > 5.5) c = pearl*(.98 + halo + .75*voice);
          if(kind > 6.5) c = dark + tint*(.16+.13*sun) + glint*.055;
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
    head.add(new Mesh(geo, mat));
    return action;
  }
}
