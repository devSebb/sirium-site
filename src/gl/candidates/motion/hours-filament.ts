import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry,
  Quaternion, ShaderMaterial, Vector2, Vector3, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MOODS, Spring, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Shade } from './etch';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { projection } from './projection';
import { sculpt } from './sculpt';

/**
 * Filament. One gold wire draws a woman in black silk. Light enters it at her hem, climbs the
 * open edge of the coat, combs back through her hair, leaves at the nape, runs down her sleeve
 * and becomes the circle she carries in her palm.
 */

const { smoothstep, clamp, lerp, damp } = MathUtils;
const gold = new Color(TONE.light), amber = new Color(0xff9d2e), mint = new Color(TONE.mint);

/** Shared by every material, so one write per frame reaches the whole figure. */
const uniformSet = () => ({
  toRig: { value: new Matrix4() },
  viewport: { value: new Vector2(1000, 1000) },
  time: { value: 0 },
  top: { value: 2 },
  night: { value: 0 },
  tint: { value: gold.clone() },
  lamp: { value: new Vector3() },
  lampPower: { value: 1 },
  // Cloth
  trail: { value: new Vector3() },
  slit: { value: .4 },
  kneeA: { value: new Vector3() },
  kneeB: { value: new Vector3() },
  // Hair
  lag: { value: new Vector3() },
  gather: { value: 0 },
  // Face
  gaze: { value: new Vector2() },
  blink: { value: 0 },
  voice: { value: 0 },
});
type Shared = ReturnType<typeof uniformSet>;

const SLIT = .74;

const DRAPE = /* glsl */ `
  uniform vec3 trail, kneeA, kneeB;
  uniform float time;
  vec3 drape(vec3 p) {
    float low = clamp((.99 - p.y) / .99, 0., 1.);
    float f = low * low;
    float a = atan(p.x, p.z + .03);
    float back = .5 - .5 * cos(a);
    vec3 q = p;
    q.x += f * (.009 * sin(1.15*time + 5.*p.y + 2.*a) + trail.x * (.35 + .65*low));
    q.z += f * (.011 * sin(.93*time - 4.*p.y + a) + trail.z * (.25 + .9*low*back));
    q.y += f * low * back * (trail.y + .006 * sin(1.3*time + 3.*a));
    vec3 d = (p - kneeA) * vec3(9., 4.2, 5.);
    q.z += .055 * exp(-dot(d,d)) * (1. - back);
    d = (p - kneeB) * vec3(9., 4.2, 5.);
    q.z += .055 * exp(-dot(d,d)) * (1. - back);
    return q;
  }`;

/** Black silk: nearly no body colour. The form is told by two long window reflections and an edge. */
function silk(shared: Shared, part: 'gown' | 'limb' | 'shoe', own: Record<string, { value: unknown }> = {}) {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...shared, ...own },
    defines: { [part.toUpperCase()]: 1 },
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      varying vec3 eye, nrm, rig, rigN;
      varying vec2 cloth;
      #ifdef GOWN
        ${DRAPE}
      #endif
      #ifdef LIMB
        uniform vec3 from, bend, to, hinge;
        attribute vec2 girth;
        float soft(float x) { return .055 * log(1. + exp(x / .055)); }
      #endif
      void main() {
        vec3 p = position, n = normal;
        cloth = vec2(uv.x * 6.2831853, position.y);
        #ifdef GOWN
          vec3 across = normalize(cross(vec3(0.,1.,0.), n) + vec3(1e-5,0.,0.));
          vec3 along = cross(n, across);
          p = drape(position);
          n = normalize(cross(drape(position + across*.006) - p, drape(position + along*.006) - p));
          if (dot(n, normal) < 0.) n = -n;
        #endif
        #ifdef LIMB
          // A soft hinge: the direction turns through the elbow instead of breaking at it.
          float s = position.y, g = soft(s - .5), k = 1. / (1. + exp(-(s - .5) / .055));
          vec3 a = bend - from, b = to - bend;
          vec3 axis = normalize(mix(a, b, k));
          vec3 side = normalize(cross(hinge, axis));
          vec3 radial = side * position.x + hinge * position.z;
          float crush = .0022 * exp(-pow((s-.5)/.1,2.)) * sin(150.*s + 2.*position.x)
            + .0011 * exp(-pow((s-.93)/.07,2.)) * sin(210.*s + 3.*position.z);
          p = from + a * (s - g) * 2. + b * g * 2. + radial * (girth.x + crush);
          n = normalize(radial - axis * girth.y);
        #endif
        vec4 world = toRig * modelMatrix * vec4(p, 1.);
        rig = world.xyz;
        rigN = mat3(toRig * modelMatrix) * n;
        vec4 view = modelViewMatrix * vec4(p, 1.);
        eye = -view.xyz;
        nrm = normalMatrix * n;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float top, night, slit, lampPower;
      uniform vec3 tint, lamp;
      varying vec3 eye, nrm, rig, rigN;
      varying vec2 cloth;
      void main() {
        if (rig.y > top) discard;
        float hem = 0.;
        #ifdef GOWN
          // The walking slit. Its edge is cut in the cloth's own coordinates.
          float a = cloth.x - ${SLIT.toFixed(2)};
          float open = slit * pow(clamp((.60 - cloth.y) / .60, 0., 1.), 1.2);
          if (abs(a) < open) discard;
          hem = 1. - smoothstep(0., .012 + fwidth(a), abs(a) - open);
          hem *= smoothstep(.60, .45, cloth.y);
        #endif
        vec3 n = normalize(nrm), v = normalize(eye), m = normalize(rigN);
        bool inside = !gl_FrontFacing;
        if (dot(n, v) < 0.) { n = -n; m = -m; }
        float facing = clamp(dot(n, v), 0., 1.);
        float fres = pow(1. - facing, 3.2);
        #ifdef LIMB
          // A foreshortened sleeve is all grazing angle. Keep it black.
          fres *= .34;
        #endif
        vec3 r = reflect(-v, n);
        // Tall window to the left, a low warm return from the travertine on the right.
        float window = smoothstep(.30, .72, -r.x) * smoothstep(1., .78, -r.x) * smoothstep(-.55, .5, r.y);
        float panel = smoothstep(.55, .8, r.x) * smoothstep(.99, .84, r.x) * smoothstep(-.8, .1, r.y);
        float key = max(0., dot(n, normalize(vec3(-.66, .52, .54))));
        vec3 warm = vec3(1., .56, .25);
        vec3 c = vec3(.0042, .0031, .0029);
        c += warm * (.0034 * key * key + .0105 * window * (.3 + .7*key) + .006 * panel + .030 * pow(key, 26.));
        float leftward = .5 - .5 * n.x;
        c += vec3(1., .57, .22) * fres * (.07 + .40 * leftward) * (1. + .5 * night);
        c += vec3(.30, .26, .56) * fres * (1. - leftward) * .22 * night;
        // The circle is the closest lamp she has. It slides over the silk as her hand moves.
        vec3 toLamp = lamp - rig;
        float fall = lampPower * min(.20, 1. / (1. + 42. * dot(toLamp, toLamp)));
        vec3 l = normalize(toLamp);
        c += tint * tint * fall * (.018 * max(0., dot(m, l)) + .045 * pow(max(0., dot(m, l)), 9.));
        c += warm * hem * .10;
        #ifdef SHOE
          c += warm * (.10 * window + .30 * pow(key, 30.));
        #endif
        if (inside) c = c * .3 + vec3(.004, .003, .003);
        c += vec3(1., .72, .36) * exp(-(top - rig.y) * 150.) * .8;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

const HAIRLINE = /* glsl */ `
  float bell(float d) { return exp(-d*d); }
  float hairline(float a) {
    a = abs(a);
    return 84. + 19.*bell((a-3.1416)/.7) + 105.*clamp((cos(a)+.24)/1.06,0.,1.)
      + 48.*bell((a-1.55)/.35) + 13.*bell((a-.9)/.22) - 10.*bell((a-1.2)/.125);
  }`;
const hairline = (a: number) => 84 + 19 * bell((Math.abs(a) - pi) / .7) + 105 * limit((cos(a) + .24) / 1.06)
  + 48 * bell((Math.abs(a) - 1.55) / .35) + 13 * bell((Math.abs(a) - .9) / .22) - 10 * bell((Math.abs(a) - 1.2) / .125);

/** Skin is wound from the same wire. Turns are 2.7 mm apart and hug the relief beneath. */
function wound(shared: Shared, part: 'head' | 'neck' | 'hand', curl = { value: 0 }) {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...shared, curl },
    defines: { [part.toUpperCase()]: 1 },
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      varying vec3 eye, nrm, rig, rigN, mm;
      varying vec2 patchUV;
      varying float kind, sky;
      #ifdef HEAD
        uniform float voice;
        attribute vec3 pattern;
        attribute float exposure;
      #endif
      #ifdef HAND
        uniform float curl, time;
        attribute vec4 finger;
      #endif
      void main() {
        vec3 p = position, n = normal;
        mm = position * 1000.;
        patchUV = uv;
        kind = 0.; sky = .85;
        #ifdef HEAD
          kind = pattern.x; sky = exposure;
          float jaw = smoothstep(77., 66., mm.y) * smoothstep(20., 62., mm.z);
          p.y -= .0052 * voice * jaw;
          p.z -= .0016 * voice * jaw;
        #endif
        #ifdef HAND
          float along = position.y - finger.y;
          if (finger.z > 0. && along > 0.) {
            float k = finger.z * (curl + .7*sin(time*.83 + finger.w*9.)) * 1.;
            k = abs(k) < .05 ? .05 : k;
            float a = k * along;
            float x = position.x - finger.x;
            p.y = finger.y + sin(a)/k - position.z*sin(a);
            p.z = (1.-cos(a))/k + position.z*cos(a);
            p.x = finger.x + x + finger.w * along;
            n = vec3(n.x, n.y*cos(a) - n.z*sin(a), n.y*sin(a) + n.z*cos(a));
          }
        #endif
        vec4 world = toRig * modelMatrix * vec4(p, 1.);
        rig = world.xyz;
        rigN = mat3(toRig * modelMatrix) * n;
        vec4 view = modelViewMatrix * vec4(p, 1.);
        eye = -view.xyz;
        nrm = normalMatrix * n;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float top, night, lampPower, blink, voice;
      uniform vec2 gaze;
      uniform vec3 tint, lamp;
      varying vec3 eye, nrm, rig, rigN, mm;
      varying vec2 patchUV;
      varying float kind, sky;
      ${HAIRLINE}
      float turn(float s) {
        float fw = max(.001, fwidth(s));
        float t = abs(fract(s) - .5);
        float w = sqrt(.011 + .16*fw*fw);
        return mix(.105/w * exp(-t*t/(w*w)), .19, smoothstep(.3, .72, fw));
      }
      void main() {
        if (rig.y > top) discard;
        vec3 n = normalize(nrm), v = normalize(eye), m = normalize(rigN);
        if (dot(n, v) < 0.) { n = -n; m = -m; }
        float facing = clamp(dot(n, v), 0., 1.);
        float graze = pow(1. - facing, 1.3), rim = pow(1. - facing, 4.);
        float key = max(0., dot(n, normalize(vec3(-.60, .50, .62))));
        float fill = .5 + .5*dot(n, normalize(vec3(.5, .1, .8)));
        float satin = pow(max(0., dot(n, normalize(vec3(-.42, .46, .78)))), 20.);
        float open = .42 + .58*smoothstep(.15, .95, sky);
        #ifdef HEAD
          float q = mm.y + .30*mm.z + 1.1*sin(mm.z*.07 + mm.y*.03);
        #else
          float q = mm.y + .26*mm.z;
        #endif
        // Every third turn is heavier, so the winding survives at full length.
        float line = .94*turn(q/2.3) + .22*turn(q/6.9);
        vec3 honey = vec3(.80, .285, .058), wire = vec3(1., .50, .145), hot = vec3(1., .62, .26);
        vec3 c = vec3(.020, .0075, .002);
        c += honey * (.075*fill*fill + .62*key*key + .12*satin);
        c += wire * line * (.10 + 1.0*key*key + .20*graze);
        c *= open;
        c += hot * (.13*satin + .60*rim*open*open*(.35 + .65*(.5-.5*n.x)));
        #ifdef NECK
          c *= 1. - .62*smoothstep(1500., 1556., mm.y) * smoothstep(-20., 30., mm.z);
        #endif
        #ifdef HEAD
          vec3 skin = c;
          if (kind < .5) {
            vec2 lip = vec2(mm.x, mm.y - 71. - .0065*mm.x*mm.x) / vec2(21., 6.6);
            float mouth = exp(-pow(dot(lip, lip), 1.6)) * smoothstep(55., 74., mm.z);
            c = mix(c, c*vec3(.92, .50, .40) + vec3(.045, .006, .003), .62*mouth);
            float part = exp(-pow((mm.y - 71. + 2.6*voice)/(1.0 + 2.6*voice), 2.)) * smoothstep(18., 12., abs(mm.x)) * smoothstep(60., 74., mm.z);
            c *= 1. - .84*part*smoothstep(.05, .3, voice);
            // Hair is drawn on the skull first. The free wires lie over this comb.
            float a = atan(mm.x/73., (mm.z < 0. ? mm.z/.806 + 11. : mm.z + 11.)/90.);
            float edge = mm.y - hairline(a) + 1.6*sin(a*61.);
            float hair = smoothstep(-5., 13., edge + 3.*sin(a*37.)) * step(abs(mm.x), 80.);
            float s = 15.*a + .035*mm.z + .5*sin(mm.z*.05 + a*2.) - .075*(mm.y - 190.)*tanh((a - .32)*5.)*smoothstep(-10., 60., mm.z);
            float comb = .7*turn(s*1.7) + .45*turn(s*.6 + .2);
            float gloss = pow(max(0., dot(n, normalize(vec3(-.5, .80, .33)))), 5.);
            vec3 dark = vec3(.022, .0085, .0025) + honey*(.03*fill + .16*gloss) + wire*comb*(.03 + .15*key + .42*gloss + .10*graze) + hot*.32*rim;
            c = mix(c, dark, hair);
          }
          if (kind > 2.5 && kind < 3.5) c = vec3(.030, .0085, .002) + honey*.05*key;
          if (kind > 5.5) {
            vec2 e = vec2((patchUV.x - .5)*30., (patchUV.y - .5)*5.6);
            vec2 g = e - gaze - vec2(0., .35);
            float d = length(g);
            float aa = max(fwidth(e.x), .12);
            float iris = 1. - smoothstep(5.3 - aa, 5.3 + aa, d);
            float pupil = 1. - smoothstep(2.1 - aa, 2.1 + aa, d);
            float fibre = .72 + .28*sin(atan(g.y, g.x)*23. + d);
            vec3 white = vec3(.46, .27, .12) * (.30 + .75*key + .16*fill) * (1. - .55*smoothstep(8., 15., abs(e.x)));
            vec3 amberIris = mix(vec3(.62, .26, .045), vec3(.13, .042, .008), smoothstep(3.4, 5.3, d)) * fibre * 1.1;
            c = mix(white, amberIris, iris);
            c = mix(c, vec3(.006, .002, .001), pupil);
            c *= 1. - .62*smoothstep(1.0, 2.9, e.y);
            float spark = 1. - smoothstep(.5, .85 + aa, length(g - vec2(-1.7, 1.15)));
            c += vec3(1., .92, .78) * spark * .95;
            float lid = 1. - blink*1.12;
            c = mix(c, skin*.72, smoothstep(lid - .02, lid + .05, patchUV.y));
          }
        #endif
        vec3 toLamp = lamp - rig;
        float fall = lampPower / (1. + 60.*dot(toLamp, toLamp));
        c += tint * tint * fall * max(0., dot(m, normalize(toLamp))) * (.12 + .34*line);
        c += hot * exp(-(top - rig.y)*110.) * 1.2;
        gl_FragColor = vec4(c * (1. - .10*night), 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** A wire keeps its real gauge up close and never falls below a pixel at a distance. */
function wire(shared: Shared, part: 'hair' | 'seam' | 'thread') {
  const own = {
    pulse: { value: -1 }, reveal: { value: 1 }, unravel: { value: 0 },
    level: { value: 1 }, sign: { value: 0 }, loop: { value: gold.clone() },
    sweep: { value: -1 }, detach: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms: { ...shared, ...own },
    defines: { [part.toUpperCase()]: 1, HALO: part === 'hair' ? 'step(.5, trait.z)' : '1.' },
    side: DoubleSide, transparent: true, depthWrite: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec3 course;
      attribute vec4 gauge; // distance along, side, half width, brightness
      attribute vec3 temper; // looseness, seed, kind
      uniform vec2 viewport;
      varying vec4 info;
      varying vec3 trait;
      varying float cover, profile;
      #ifdef SEAM
        ${DRAPE}
      #else
        uniform float time;
      #endif
      #ifdef HAIR
        uniform vec3 lag;
        uniform float gather, unravel;
        vec3 move(vec3 p) {
          float f = temper.x * temper.x;
          vec3 nape = vec3(0., .112, -.112);
          p = mix(p, nape + (p - nape)*vec3(.74,.60,.56), gather*f);
          p += lag * f * (.8 + .4*temper.y);
          float w = time*(.7 + .5*temper.y) + temper.y*17.;
          p += f * vec3(.0050*sin(w), .0060*sin(w*.83 + p.z*14.), .0050*cos(w*.71));
          p.y -= unravel * f * .10 * gauge.x;
          return p;
        }
      #endif
      void main() {
        vec3 p = position, ahead = position + course*.002;
        #ifdef SEAM
          p = drape(p); ahead = drape(ahead);
        #endif
        #ifdef HAIR
          p = move(p); ahead = move(ahead);
        #endif
        vec4 a = modelViewMatrix * vec4(p, 1.), b = modelViewMatrix * vec4(ahead, 1.);
        vec2 s = b.xy/b.z - a.xy/a.z;
        s = dot(s,s) > 1e-14 ? normalize(s) : vec2(1.,0.);
        float px = -a.z * 2. / (projectionMatrix[1][1] * viewport.y);
        float w = gauge.z * length(modelViewMatrix[0].xyz);
        float core = max(w, .60*px);
        cover = clamp(w/(.60*px), 0., 1.);
        cover = temper.z < .5 && w < .0004 ? .02 + .98*pow(cover, 1.3) : .36 + .64*cover;
        a.xy += vec2(-s.y, s.x) * gauge.y * core * 4.;
        a.z += .0012;
        info = gauge;
        trait = temper;
        profile = smoothstep(.60, .97, abs(normalize(modelViewMatrix[0].xyz).z));
        gl_Position = projectionMatrix * a;
      }`,
    fragmentShader: /* glsl */ `
      uniform float pulse, reveal, level, night, sign, sweep, detach;
      uniform vec3 tint, loop;
      varying vec4 info;
      varying vec3 trait;
      varying float cover, profile;
      void main() {
        float d = abs(info.y) * 4., s = info.x;
        float core = 1. - smoothstep(.62, 1.25, d);
        float halo = exp(-d*d*.42);
        float shown = 1. - smoothstep(reveal - .015, reveal, s);
        float gain = info.w * level;
        float flash = exp(-pow((s - pulse) * 8.5, 2.));
        vec3 colour = vec3(1., .60, .22);
        #ifdef HAIR
          if (trait.z < .5) colour = vec3(.92, .43, .115);
          gain *= smoothstep(0., .05, s) * mix((1. - .62*smoothstep(.42, .72, s))*(1. - smoothstep(.86, 1., s)), 1. - smoothstep(.80, 1., s)*step(trait.z, 1.5), step(.5, trait.z));
          if (trait.z > 1.5) gain *= max(profile, sign);
          flash *= .55 + 1.1*trait.z*step(trait.z, 1.5);
        #endif
        #ifdef THREAD
          // trait.z marks the circle at the end of the line.
          float ring = trait.z;
          colour = mix(colour, loop, ring);
          gain *= mix(1., 1. - smoothstep(.0,.2, detach) * smoothstep(.72, .80, trait.x), 1. - ring);
          gain *= 1. + .8*ring;
          float mintArc = ring * exp(-pow((trait.x - sweep)*5., 2.));
          colour = mix(colour, vec3(.32, 1., .70), clamp(mintArc*1.4, 0., 1.));
          gain += mintArc*1.5;
          flash *= 1.35;
        #endif
        gain += flash * .95 * info.w * level;
        vec3 hot = mix(colour, vec3(1., .93, .78), clamp(.10 + .5*flash, 0., 1.) * (1. - .9*sign));
        vec3 light = hot*core*gain*cover + colour*halo*(.10*gain + .24*flash*level)*cover*HALO;
        // A thin umber shadow keeps the line legible over pale stone by day.
        float body = core*min(1., gain*1.2) + (1. - night)*.34*(1. - smoothstep(1., 2.4, d))*min(1., gain);
        gl_FragColor = vec4(light * shown, clamp(body*cover*shown, 0., 1.));
        #include <colorspace_fragment>
      }`,
  });
  return { material, own };
}

type Strand = { points: Vector3[]; width: number; gain: number; kind: number; seed: number; loose: (s: number) => number; steps: number };

/** Two vertices per station. The shader opens them towards the viewer. */
function ribbons(strands: Strand[]) {
  const position: number[] = [], course: number[] = [], gauge: number[] = [], temper: number[] = [], index: number[] = [];
  for (const { points, width, gain, kind, seed, loose, steps } of strands) {
    const curve = new CatmullRomCurve3(points, false, 'centripetal');
    const path = Array.from({ length: steps + 1 }, (_, i) => curve.getPoint(i / steps));
    // Relax the freehand turns until there is no trace of a control point in them.
    if (kind < 2) for (let n = kind ? 60 : 8; n--;) for (let i = 1; i < steps; i++) {
      path[i].multiplyScalar(.5).addScaledVector(path[i - 1], .25).addScaledVector(path[i + 1], .25);
    }
    const total: number[] = [0];
    for (let i = 1; i <= steps; i++) total.push(total[i - 1] + path[i].distanceTo(path[i - 1]));
    for (let i = 0; i <= steps; i++) {
      const s = total[i] / total[steps];
      const t = path[Math.min(steps, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize();
      for (const side of [-1, 1]) {
        position.push(path[i].x, path[i].y, path[i].z);
        course.push(t.x, t.y, t.z);
        gauge.push(s, side, width, gain);
        temper.push(loose(s), seed, kind);
      }
      if (i === steps) continue;
      const k = position.length / 3 - 2;
      index.push(k, k + 1, k + 3, k, k + 3, k + 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('course', new Float32BufferAttribute(course, 3));
  geometry.setAttribute('gauge', new Float32BufferAttribute(gauge, 4));
  geometry.setAttribute('temper', new Float32BufferAttribute(temper, 3));
  geometry.setIndex(index);
  return geometry;
}

// ---- The coat --------------------------------------------------------------------------

/** Height, half width, half depth, centre z. A slim thigh, then a long sweep into the train. */
const COAT: number[][] = [
  [.012, .262, .292, -.118], [.10, .236, .246, -.086], [.24, .206, .198, -.051], [.42, .180, .160, -.027],
  [.62, .169, .140, -.017], [.80, .170, .134, -.015], [.90, .167, .129, -.014], [.985, .147, .114, -.008],
  [1.06, .121, .094, -.002], [1.115, .110, .085, .001], [1.18, .117, .089, .003], [1.255, .133, .098, .004],
  [1.32, .143, .093, -.001], [1.365, .154, .076, -.009], [1.394, .150, .060, -.014], [1.417, .118, .052, -.017],
  [1.438, .072, .050, -.018], [1.466, .0505, .049, -.017], [1.500, .0475, .0475, -.014],
];
function section(y: number, out: number[]) {
  let k = 0;
  while (k < COAT.length - 2 && y > COAT[k + 1][0]) k++;
  const a = COAT[Math.max(0, k - 1)], b = COAT[k], c = COAT[k + 1], d = COAT[Math.min(COAT.length - 1, k + 2)];
  const h = c[0] - b[0], t = limit((y - b[0]) / h);
  for (let n = 1; n < 4; n++) {
    const from = (c[n] - a[n]) * h / (c[0] - a[0]), to = (d[n] - b[n]) * h / (d[0] - b[0]);
    out[n] = b[n] + t * (from + t * (3 * (c[n] - b[n]) - 2 * from - to + t * (2 * (b[n] - c[n]) + from + to)));
  }
}
const cross: number[] = [];
function coat(a: number, y: number, out: Vector3, swell = 0) {
  section(y, cross);
  const [, w, d, z] = cross;
  const low = limit((.93 - y) / .93), s = sin(a), c = cos(a);
  const back = .5 - .5 * c;
  // Long folds hang from the hip and open towards the hem. They crowd at the back.
  const wrapped = a + .42 * low;
  const fold = .62 * cos(8 * wrapped + 1.1 * sin(2 * a)) + .38 * cos(13 * wrapped + 1.7);
  const r = 1 + low ** 1.5 * (.030 + .055 * back) * fold + swell;
  out.set(s * w * r, y, z + c * d * r);
  out.z -= .085 * low ** 5 * back ** 2;
  // Bust, shoulder blades, seat.
  const front = Math.max(0, c);
  out.z += .022 * front ** .7 * bell((Math.abs(out.x) - .054) / .052) * bell((y - 1.252 + .01 * front) / .066);
  out.z -= .009 * Math.max(0, -c) * bell((Math.abs(out.x) - .068) / .045) * bell((y - 1.31) / .07);
  out.z -= .017 * Math.max(0, -c) * bell((Math.abs(out.x) - .06) / .06) * bell((y - .905) / .075);
  // Weight sits on one hip, so the waist closes on that side and the ribs lean back over it.
  out.x += -.017 * bell((y - .90) / .20) + .007 * bell((y - 1.27) / .13);
  // The collar dips at the throat and the front hem clears the shoes.
  out.y -= .017 * front ** 2 * smoothstep(y, 1.45, 1.5);
  out.y += .055 * low ** 6 * smoothstep(c, -.35, .8);
  return out;
}

function coatGeometry() {
  const sides = 168, rows = 104;
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const p = new Vector3();
  for (let j = 0; j <= rows; j++) {
    const v = j / rows, y = lerp(.012, 1.5, v < .9 ? v * .97 : .873 + (v - .9) * 1.27);
    for (let i = 0; i <= sides; i++) {
      const u = i / sides;
      coat(u * 2 * pi, y, p);
      position.push(p.x, p.y, p.z);
      uv.push(u, v);
      if (i === sides || j === rows) continue;
      const k = j * (sides + 1) + i;
      index.push(k, k + 1, k + sides + 2, k, k + sides + 2, k + sides + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Close the shading across the seam at the centre front.
  const n = geometry.getAttribute('normal');
  for (let j = 0; j <= rows; j++) {
    const a = j * (sides + 1), b = a + sides;
    p.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, p.x, p.y, p.z);
    n.setXYZ(b, p.x, p.y, p.z);
  }
  return geometry;
}

/** The line rises along the slit, crosses the ribs under the arm and leaves at the nape. */
function seamGeometry() {
  const points: Vector3[] = [];
  for (let i = 0; i <= 46; i++) {
    const y = .02 + 1.462 * i / 46;
    const open = .40 * limit((.60 - y) / .60) ** 1.2;
    const a = SLIT + open + .02 + .30 * smoothstep(y, .7, 1.12) + .95 * smoothstep(y, 1.08, 1.36) + 1.1 * smoothstep(y, 1.32, 1.47);
    points.push(coat(a, y, new Vector3(), .012));
  }
  return ribbons([{ points, width: .00085, gain: .62, kind: 0, seed: 0, loose: () => 0, steps: 180 }]);
}

// ---- Limbs -----------------------------------------------------------------------------

function limbGeometry(rows: [number, number][]) {
  const sides = 22, fine = 4, position: number[] = [], normal: number[] = [], girth: number[] = [], uv: number[] = [], index: number[] = [];
  const steps = (rows.length - 1) * fine;
  const at = (j: number): [number, number] => {
    const i = Math.min(rows.length - 2, Math.floor(j / fine)), t = j / fine - i, k = t * t * (3 - 2 * t);
    return [lerp(rows[i][0], rows[i + 1][0], t), lerp(rows[i][1], rows[i + 1][1], .5 * (t + k))];
  };
  for (let j = 0; j <= steps; j++) {
    const [s, r] = at(j), a = at(Math.max(0, j - 1)), b = at(Math.min(steps, j + 1));
    const slope = clamp((b[1] - a[1]) / Math.max(.004, (b[0] - a[0]) * .54), -3, 3);
    for (let i = 0; i <= sides; i++) {
      const angle = 2 * pi * i / sides;
      position.push(cos(angle), s, sin(angle));
      normal.push(cos(angle), 0, sin(angle));
      girth.push(r, slope);
      uv.push(i / sides, s);
      if (i === sides || j === steps) continue;
      const k = j * (sides + 1) + i;
      index.push(k, k + 1, k + sides + 2, k, k + sides + 2, k + sides + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('girth', new Float32BufferAttribute(girth, 2));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

const work = new Vector3(), pole = new Vector3();
/** Shoulder to wrist, or hip to ankle. Two bones, solved in the parent's space. */
class Limb {
  readonly from = new Vector3();
  readonly bend = new Vector3();
  readonly to = new Vector3();
  readonly hinge = new Vector3(1, 0, 0);
  readonly mesh: Mesh;
  constructor(parent: Group, shared: Shared, geometry: BufferGeometry, private readonly upper: number, private readonly lower: number) {
    this.mesh = new Mesh(geometry, silk(shared, 'limb', {
      from: { value: this.from }, bend: { value: this.bend }, to: { value: this.to }, hinge: { value: this.hinge },
    }));
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  solve(px: number, py: number, pz: number) {
    const { from, bend, to, hinge, upper, lower } = this;
    work.subVectors(to, from);
    let reach = work.length();
    const most = (upper + lower) * .992;
    if (reach > most) {
      to.copy(from).addScaledVector(work, most / reach);
      reach = most;
    }
    work.normalize();
    pole.set(px, py, pz).addScaledVector(work, -pole.dot(work)).normalize();
    const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
    bend.copy(from).addScaledVector(work, along).addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)));
    hinge.crossVectors(work, pole).normalize();
  }
  /** The same soft hinge as the shader, for the thread that lies on the sleeve. */
  point(s: number, radius: number, outward: Vector3, out: Vector3) {
    const e = .055, g = e * Math.log(1 + Math.exp((s - .5) / e)), k = 1 / (1 + Math.exp(-(s - .5) / e));
    const { from, bend, to } = this;
    work.subVectors(bend, from).multiplyScalar(1 - k).addScaledVector(pole.subVectors(to, bend), k).normalize();
    pole.copy(outward).addScaledVector(work, -outward.dot(work)).normalize();
    return out.set(
      from.x + (bend.x - from.x) * (s - g) * 2 + (to.x - bend.x) * g * 2,
      from.y + (bend.y - from.y) * (s - g) * 2 + (to.y - bend.y) * g * 2,
      from.z + (bend.z - from.z) * (s - g) * 2 + (to.z - bend.z) * g * 2,
    ).addScaledVector(pole, radius);
  }
}

/** Fingers along +Y, palm towards +Z. `thumb` is the side of X the thumb leaves from. */
function handGeometry(thumb: number) {
  const parts: BufferGeometry[] = [];
  const tag = (g: BufferGeometry, x: number, y: number, curl: number, splay: number) => {
    const n = g.getAttribute('position').count, f = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) f.set([x, y, curl, splay], i * 4);
    g.setAttribute('finger', new BufferAttribute(f, 4));
    parts.push(g);
  };
  tag(cut([[-.030, .0165, .0135], [-.004, .0165, .0135], [.012, .021, .0145, .001], [.032, .030, .0150, .002], [.055, .0355, .0135, .001],
    [.076, .0365, .0110], [.090, .0335, .0085], [.0965, .024, .005], [.098, .001, .001]],
  (p, a) => {
    // Hollow the palm between the heel of the thumb and the outer edge.
    p.z -= .0055 * Math.max(0, cos(a)) * bell(p.x / .016) * bell((p.y - .055) / .025);
    p.z += .0045 * Math.max(0, cos(a)) * bell((p.x - thumb * .021) / .012) * bell((p.y - .030) / .020);
  }, 26, 4), 0, 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const length = [.071, .079, .073, .057][i], r = [.0082, .0084, .0079, .0068][i];
    const x = thumb * (1.5 - i) * .0178, y = [.086, .090, .087, .080][i];
    const rows: Section[] = [[0, .85], [.12, 1], [.36, .93], [.50, .97], [.68, .84], [.78, .85], [.92, .67], [.985, .35], [1, .02]]
      .map(([v, k]) => [y - .008 + v * (length + .008), r * k, r * k * .92, 0, x]);
    tag(cut(rows, undefined, 12, 3), x, y, [.8, 1, 1.15, 1.3][i], thumb * [.10, .025, -.045, -.12][i]);
  }
  const digit = cut([[-.012, .009, .009], [.008, .0135, .0120], [.030, .0110, .0100], [.044, .0092, .0085], [.058, .0092, .0080],
    [.071, .0068, .0060], [.077, .0032, .003], [.0785, .0003, .0003]], undefined, 14, 3);
  digit.applyMatrix4(new Matrix4().compose(new Vector3(thumb * .017, .014, .004),
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(thumb * .60, .74, .30).normalize()), new Vector3(1, 1, 1)));
  tag(digit, 0, 0, 0, 0);
  return mergeGeometries(parts);
}

function shoeGeometry() {
  const upper = cut([[.000, .024, .098, .036], [.004, .030, .108, .038], [.016, .0335, .108, .036], [.030, .032, .094, .022],
    [.046, .030, .066, -.006], [.066, .0285, .043, -.026], [.092, .0285, .034, -.031], [.100, .024, .028, -.031]], p => {
    const toe = limit((p.z - .03) / .115), heel = limit((-p.z + .01) / .08);
    p.x *= 1 - .52 * toe ** 2;
    p.y += .028 * limit((.055 - p.z) / .09) * (1 - .2 * heel);
  }, 32, 3);
  const heel = cut([[0, .011, .010, -.050], [.012, .0115, .011, -.050], [.034, .019, .020, -.047], [.040, .002, .002, -.047]], undefined, 16, 2);
  return mergeGeometries([upper, heel]);
}

// ---- Head and hair ---------------------------------------------------------------------

/** Lifts the corners of her mouth, rounds the cheek over it and gives the nose its bridge. */
function likeness(p: Vector3) {
  const x = Math.abs(p.x), front = smoothstep(p.z, 25, 62);
  p.y += front * (3.6 * bell((x - 25) / 11) * bell((p.y - 72) / 9) + 1.0 * bell((x - 40) / 14) * bell((p.y - 104) / 14));
  p.z += front * (3.4 * bell(x / 7.5) * bell((p.y - 122) / 12) + 2.0 * bell((x - 38) / 13) * bell((p.y - 103) / 11));
  // A softer temple and a little more jaw, so the face stays grown-up from the front.
  p.x *= 1 - .055 * smoothstep(p.y, 140, 205) + .075 * bell((p.y - 56) / 24);
  return p;
}

function bustGeometry() {
  const pen = new Engraving(), bust = sculpt('baton', pen);
  const lens = pen.stretch;
  // Brows and lashes are single strokes, laid in the direction a pencil would travel.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 17; i++) {
      const t = i / 16, x = 15 + 33 * t, y = 147.6 + 5.2 * sin(pi * t ** .8) - 2.6 * t * t;
      const l = 6.4 - 2.2 * t;
      const at = (k: number) => bust.surface(s * (x + l * k * (.55 + .45 * t)), y + (3.1 - 3.9 * t) * k, .55);
      pen.stroke(Shade, [at(-.5), at(0), at(.5)], 1.05 + .5 * sin(pi * t), .5, .5, [0, 0, 1], 1, 5);
    }
    for (let i = 0; i < 9; i++) {
      const t = .30 + .68 * i / 8, x = 31 + 30 * (t - .5), y = 131 + 2 * (t - .5) + 3.3 * sin(pi * t);
      const [a, b, c] = bust.surface(s * x, y, 1.5);
      const out = s * (t - .42) * 5.5;
      pen.stroke(Shade, [[a, b, c], [a + out * .5, b + .5, c + 2.8], [a + out, b + 2.7, c + 4.4]], .28, .28, .4, [1, 0, 0], 1, 5);
    }
  }
  const temporary = new Group();
  pen.mount(temporary, projection('slice', .02), 0, false);
  const [solid, points] = temporary.children as Mesh[];
  points.geometry.dispose();
  (points.material as ShaderMaterial).dispose();
  (solid.material as ShaderMaterial).dispose();
  const geometry = solid.geometry, position = geometry.getAttribute('position'), p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    likeness(p.fromBufferAttribute(position, i).multiplyScalar(1000)).multiplyScalar(.001);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.computeVertexNormals();
  const place = ([x, y, z]: readonly [number, number, number]) =>
    likeness(new Vector3(x, y - (lens - 1) * Math.max(0, 138 - y), z < 0 ? z * .806 : z)).multiplyScalar(.001);
  return { geometry, bust, place };
}

const noise = (n: number) => { const x = sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

function hairGeometry({ bust, place }: ReturnType<typeof bustGeometry>) {
  const strands: Strand[] = [];
  const heart = new Vector3(0, .148, -.014);
  /** Over the skull along a great arc, then into the turning mass behind it. */
  const comb = (a: number, seed: number, lift: number, loop: { c: Vector3; r: number; tall: number; turns: number; tilt: number; start: number; yaw: number }) => {
    const root = place(bust.skull(a, hairline(a) + 1));
    const from = root.clone().sub(heart).normalize();
    const to = new Vector3(.34 * sin(a) + .2 * (seed - .5), .50 - .34 * Math.abs(sin(a)), -.86).normalize();
    const angle = from.angleTo(to), points = [root];
    for (let i = 1; i <= 6; i++) {
      const v = i / 6.6;
      const d = from.clone().multiplyScalar(sin((1 - v) * angle)).addScaledVector(to, sin(v * angle)).normalize();
      d.y += .07 * sin(v * 5.2 + seed * 5 + a * 1.4) * sin(pi * v);
      // Combed away from a part over one eye.
      d.x += .44 * Math.tanh((a - .32) * 5) * sin(pi * Math.min(1, v * 1.15)) * Math.max(0, cos(a));
      d.normalize();
      const shell = 1 / Math.hypot(d.x / .0745, d.y / .0955, d.z / (d.z > 0 ? .088 : .0905));
      points.push(d.multiplyScalar(shell * (1.012 + lift * sin(pi * v ** .8) + .05 * v)).add(heart));
    }
    const n = Math.ceil(loop.turns * 9);
    for (let i = 0; i <= n; i++) {
      const phi = loop.start + 2 * pi * loop.turns * i / n, grow = 1 + .10 * sin(phi * .7 + seed * 6);
      const up = cos(phi) * loop.r * loop.tall * grow, back = sin(phi) * loop.r * grow;
      points.push(new Vector3(loop.c.x + loop.tilt * up + sin(loop.yaw) * back * Math.min(1, i / 3), loop.c.y + up - .22 * back, loop.c.z - cos(loop.yaw) * back));
    }
    return points;
  };
  const loose = (s: number) => smoothstep(s, .28, .85);
  for (let i = 0; i < 216; i++) {
    const seed = noise(i), other = noise(i + 311);
    const a = 1.62 * (2 * ((i + .5) / 216) - 1) + .02 * (seed - .5);
    strands.push({
      points: comb(a, seed, .07 + .22 * other + .05 * Math.abs(sin(a)), {
        c: new Vector3(.030 * sin(a) + .016 * (seed - .5), .142 + .016 * (other - .5), -.128 - .012 * other),
        r: .034 + .058 * seed, tall: .86 + .3 * other, turns: .36 + .56 * other, tilt: .42 * (seed - .5), start: .75, yaw: .62 * sin(a) + .5 * (other - .5),
      }),
      width: .00026, gain: .22 + .75 * seed ** 3, kind: 0, seed, loose, steps: 46,
    });
  }
  // The nape is gathered upwards into the same knot.
  for (let i = 0; i < 44; i++) {
    const seed = noise(i + 77), a = pi + 1.15 * (2 * i / 43 - 1);
    const root = place(bust.skull(a, hairline(a) - 2));
    const x = root.x;
    strands.push({
      points: [root, new Vector3(x * .92, root.y + .024, root.z - .010), new Vector3(x * .62, .128 + .02 * seed, -.128 - .012 * seed),
        new Vector3(x * .3, .172 + .02 * seed, -.172 - .02 * seed), new Vector3(-x * .2, .150, -.206 - .012 * seed), new Vector3(-x * .3, .108, -.176)],
      width: .00025, gain: .30 + .25 * seed, kind: 0, seed, loose: s => .75 * loose(s), steps: 26,
    });
  }
  // The signature: a few long, unhurried turns with dark air between them.
  const flourish: number[][] = [
    // root angle, centre x, centre y, centre z, radius, tall, turns, tilt
    [.48, .026, .166, -.146, .112, .94, 1.32, .10, .85], [-.10, -.016, .158, -.142, .100, .96, 1.45, -.14, -.62], [.86, .034, .146, -.140, .098, .74, 1.36, .22, 1.05],
    [-.70, -.026, .138, -.140, .090, .80, 1.40, -.20, -.98], [.22, .010, .176, -.140, .104, .78, 1.10, .06, .34], [1.18, .028, .126, -.132, .080, .78, 1.5, .16, .72],
    [-1.15, -.026, .124, -.134, .078, .76, 1.45, -.14, -.66],
  ];
  flourish.forEach(([a, x, y, z, r, tall, turns, tilt, yaw], i) => strands.push({
    points: comb(a, noise(i + 900), .17 - .012 * i, { c: new Vector3(x, y, z), r, tall, turns, tilt, start: .62, yaw }),
    width: .00072, gain: .98 - .05 * i, kind: 1, seed: noise(i + 40), loose, steps: 150,
  }));
  // Her profile, in one stroke from the chin to the knot. It shows when she is seen side on.
  const line: Vector3[] = [];
  for (let y = 30; y <= 236; y += 3.4) line.push(place(bust.surface(0, y, .9)));
  for (let i = 1; i <= 7; i++) line.push(place(bust.skull(pi, 243 - i * i * 1.55)).add(new Vector3(0, .003, -.002)));
  strands.push({ points: line, width: .0007, gain: .85, kind: 2, seed: .5, loose: () => 0, steps: 260 });
  return ribbons(strands);
}

// ---- The living thread -----------------------------------------------------------------

const RUN = 132, RING = 84, COUNT = RUN + RING;

function threadGeometry() {
  const make = (size: number) => new BufferAttribute(new Float32Array(COUNT * 2 * size), size).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry(), index: number[] = [];
  for (const [name, size] of [['position', 3], ['course', 3], ['gauge', 4], ['temper', 3]] as const) geometry.setAttribute(name, make(size));
  const gauge = geometry.getAttribute('gauge'), temper = geometry.getAttribute('temper');
  for (let i = 0; i < COUNT; i++) {
    const ring = i >= RUN, own = ring ? (i - RUN) / (RING - 1) : i / (RUN - 1);
    for (let k = 0; k < 2; k++) {
      gauge.setXYZW(i * 2 + k, i / (COUNT - 1), k * 2 - 1, ring ? .00115 : .00088, ring ? 1 : .86);
      temper.setXYZ(i * 2 + k, own, 0, Number(ring));
    }
    if (i < COUNT - 1) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
  }
  geometry.setIndex(index);
  return geometry;
}

// ---- Performance -----------------------------------------------------------------------

/** Authored in the room, not on the body, so the circle stays clear of her silhouette
 * however she turns. Order: body yaw, head yaw, share of the look, head pitch, palm xyz,
 * circle from palm xyz, radius, how far the fingers rise, circle's own turn. */
const POSES: Record<Mood, number[]> = {
  idle:        [-.98, -.66, .20, .05,  -.285, 1.075, .225,  -.050, .150, .040,  .090, .10, .20],
  listening:   [-.56, -.04, .90, .03,  -.255, .990, .270,   -.070, .120, .030,  .072, .02, -.30],
  thinking:    [-1.12, -.98, .06, .33, -.225, 1.170, .250,  -.035, .118, .030,  .066, .30, 1.02],
  speaking:    [-.70, -.18, .60, .00,  -.325, 1.110, .205,  -.050, .160, .030,  .094, .16, .10],
  'needs-you': [-.42, .02, .85, .04,   -.330, 1.235, .235,  -.055, .232, -.005, .104, .62, 0],
  approved:    [-.62, -.10, .60, .05,  -.300, 1.120, .240,  -.045, .165, .035,  .098, .20, 0],
  unbound:     [-1.75, -1.70, 0, .10,  -.270, .950, .120,   -.050, .110, .020,  .100, -.10, .5],
};
const FIELDS = POSES.idle.length;

export function create(): Candidate {
  const shared = uniformSet();
  const root = new Group(), figure = new Group(), body = new Group(), head = new Group();
  root.add(figure);
  figure.add(body);
  body.add(head);
  figure.scale.setScalar(.985);

  const gown = new Mesh(coatGeometry(), silk(shared, 'gown'));
  const seam = wire(shared, 'seam'), seamLine = new Mesh(seamGeometry(), seam.material);
  const skin = wound(shared, 'neck');
  const neck = new Mesh(cut([[1.462, .043, .043, -.017], [1.488, .0425, .0425, -.015], [1.515, .042, .043, -.011], [1.545, .0435, .046, -.008],
    [1.572, .045, .050, -.007], [1.592, .040, .044, -.008]], (p, a) => {
    // Two tendons fall from behind the ear to the pit of the throat.
    p.z += .0030 * bell((Math.abs(Math.atan2(sin(a), cos(a))) - .35 - (p.y - 1.47) * 9) / .24);
  }, 40, 4), skin);
  body.add(gown, seamLine, neck);

  const bust = bustGeometry();
  const face = new Mesh(bust.geometry, wound(shared, 'head'));
  const hair = wire(shared, 'hair'), hairLines = new Mesh(hairGeometry(bust), hair.material);
  head.add(face, hairLines);

  const sleeve = limbGeometry([[-.066, .001], [-.062, .014], [-.050, .026], [-.028, .0355], [.0, .0400], [.06, .0415], [.18, .039], [.34, .035], [.48, .0325],
    [.60, .0325], [.76, .0285], [.90, .0245], [.985, .0235], [1, .0225], [1.001, .0135]]);
  const arm = new Limb(body, shared, sleeve, .284, .252), other = new Limb(body, shared, sleeve, .284, .252);
  const trouser = limbGeometry([[-.04, .02], [0, .070], [.15, .072], [.35, .060], [.5, .052], [.65, .052], [.85, .045], [1, .046], [1.001, .036]]);
  const legs = [1, -1].map(() => new Limb(figure, shared, trouser, .408, .392));
  const leather = silk(shared, 'shoe'), last = shoeGeometry();
  const shoes = legs.map(() => {
    const shoe = new Mesh(last, leather);
    figure.add(shoe);
    return shoe;
  });

  const openCurl = { value: 5 }, restCurl = { value: 9 };
  const hand = new Mesh(handGeometry(-1), wound(shared, 'hand', openCurl));
  const rest = new Mesh(handGeometry(1), wound(shared, 'hand', restCurl));
  body.add(hand, rest);

  const thread = wire(shared, 'thread'), threadLine = new Mesh(threadGeometry(), thread.material);
  root.add(threadLine);
  for (const mesh of [gown, seamLine, hairLines, threadLine, hand, rest]) mesh.frustumCulled = false;

  // The floor darkens under the hem. Without it a black coat floats.
  const contact = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { power: { value: 1 } },
    vertexShader: 'varying vec2 q; void main(){ q = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 q; uniform float power; void main(){ float r = length(q); gl_FragColor = vec4(.012,.007,.004, power*.72*pow(max(0.,1.-r),1.35)); }',
  });
  const shade = new Mesh(new PlaneGeometry(.94, 1.10), contact);
  shade.rotation.x = -pi / 2;
  shade.position.set(0, .004, -.10);
  figure.add(shade);

  // Resolve the reveal and the wire gauge from the transform this frame is really drawn with.
  const drawn = (renderer: WebGLRenderer) => {
    shared.toRig.value.copy(root.matrixWorld).invert();
    renderer.getDrawingBufferSize(shared.viewport.value);
  };
  root.traverse(node => { if (node instanceof Mesh && node !== shade) node.onBeforeRender = drawn; });

  const pose = new Array<number>(FIELDS).fill(0);
  const nodes = Array.from({ length: 14 }, () => new Vector3());
  const path = new CatmullRomCurve3(nodes, false, 'centripetal');
  const stations = Array.from({ length: COUNT }, () => new Vector3());
  const toRoom = new Matrix4(), toBody = new Matrix4(), headRoom = new Matrix4(), basis = new Matrix4();
  const palm = new Vector3(), centre = new Vector3(), fingers = new Vector3(), up = new Vector3(), side = new Vector3();
  const lateral = new Vector3(1, .05, -.25).normalize(), raised = new Vector3(.25, 1, .1).normalize(), outward = new Vector3();
  const swingX = new Spring(0, 46, 6.2), swingY = new Spring(0, 60, 7), swingZ = new Spring(0, 40, 6);
  const trainX = new Spring(0, 26, 6), trainZ = new Spring(0, 24, 6.4);
  let flow = 0, walk = 0, pace = 0, bearing = 0, heading = 0, phase = 0, previous: Mood = 'idle', begun = false;

  return {
    root,
    update(f) {
      const w = f.weight, live = !f.reduced, t = live ? f.time : 0, dt = live ? f.dt : 0;
      const wait = w['needs-you'], away = w.unbound;
      const voice = live ? f.voice : .4 * w.speaking, beat = live ? f.beat : 0;
      if (previous !== f.mood) phase = 0;
      previous = f.mood;
      phase = live ? phase + dt : 5;
      pose.fill(0);
      for (const mood of MOODS) for (let i = 0; i < FIELDS; i++) pose[i] += POSES[mood][i] * w[mood];
      const still = 1 - .93 * wait;
      const breath = sin(t * 1.62), slow = sin(t * .57 + .8);

      // Arrival runs the wire first, then fills her in behind it.
      const here = limit(f.presence), gone = smoothstep(away, .12, .98);
      const drawnIn = smoothstep(here, 0, .92);
      const solid = smoothstep(here, .14, .86) * (1 - gone);
      root.visible = f.presence > .001;
      shared.top.value = solid > .995 ? 3 : -.03 + 1.90 * solid;
      const flesh = solid > .01;
      gown.visible = neck.visible = face.visible = hand.visible = rest.visible = shade.visible = flesh;
      for (const part of [arm, other, ...legs]) part.mesh.visible = flesh;
      for (const shoe of shoes) shoe.visible = flesh;
      contact.uniforms.power.value = solid;
      shared.time.value = t;
      shared.night.value = f.night;
      shared.voice.value = voice;

      // Travel. She turns to face where she is going, and the coat answers late.
      const vx = live ? f.travel.x : 0, vz = live ? f.travel.z : 0;
      const speed = Math.hypot(vx, vz), going = Math.min(1, speed * 2.2);
      pace = dt > 0 ? damp(pace, going, 7, dt) : going;
      if (speed > .06) heading = Math.atan2(vx, vz);
      const turnTo = pose[0] + .035 * slow * still;
      let across = heading - turnTo;
      across = Math.atan2(sin(across), cos(across));
      const facing = turnTo + across * .86 * pace;
      if (!begun || dt <= 0) bearing = facing;
      const before = bearing;
      let swing = facing - bearing;
      swing = Math.atan2(sin(swing), cos(swing));
      bearing += swing * (dt > 0 ? 1 - Math.exp(-6.5 * dt) : 1);
      begun = true;
      const spin = dt > 0 ? clamp((bearing - before) / dt, -4, 4) : 0;
      figure.rotation.y = bearing - .30 * (1 - here);
      const forward = vx * sin(bearing) + vz * cos(bearing), sideways = vx * cos(bearing) - vz * sin(bearing);
      trainX.to(clamp(-.10 * sideways - .035 * spin, -.10, .10), dt);
      trainZ.to(clamp(-.13 * forward, -.12, .10), dt);
      shared.trail.value.set(trainX.value, .035 * pace + .02 * beat, trainZ.value);

      // Feet. At rest she is caught between two steps, the back heel already lifted.
      walk += pace * dt * 6.6;
      const stride = .05 + .085 * pace;
      for (let i = 0; i < 2; i++) {
        const leg = legs[i], sign = i === 0 ? 1 : -1;
        const cycle = walk + (i === 0 ? 0 : pi);
        const z = lerp(sign * .075 + .035, stride * 1.5 * sin(cycle), pace);
        const lift = pace * .055 * Math.max(0, cos(cycle));
        const heel = lerp(i === 0 ? 0 : .30, .55 * Math.max(0, -sin(cycle)), pace);
        const x = sign * .052 + .004;
        const shoe = shoes[i];
        shoe.position.set(x, .004 + lift + .085 * sin(heel), z - .012 * heel);
        shoe.rotation.set(heel, .10 * sign, 0);
        leg.from.set(sign * .072 - .012, .885, -.004);
        leg.to.set(x, .098 + lift + .115 * sin(heel), z - .032 + .018 * heel);
        leg.solve(.1 * sign, 0, 1);
        (i === 0 ? shared.kneeA : shared.kneeB).value.copy(leg.bend).setY(leg.bend.y + .06);
      }
      shared.slit.value = .40 + .13 * pace * (.6 + .4 * sin(walk * 2)) + .03 * slow * still;

      // Torso
      const nod = w.approved * (live ? sin(pi * limit(phase / .95)) : .5);
      body.position.set(.004 * slow * still, .0028 * breath * still + .010 * pace * cos(walk * 2), 0);
      body.rotation.set(.020 + .060 * w.listening + .035 * w.thinking + .055 * pace + .025 * nod - .02 * wait,
        .05 * pace * sin(walk) + .03 * voice, .012 * slow * still - .022 * w.listening);
      figure.updateMatrix();
      body.updateMatrix();
      toRoom.multiplyMatrices(figure.matrix, body.matrix);
      toBody.copy(toRoom).invert();

      // Head. It leads, the hair follows.
      const stress = w.speaking * (.55 * voice + .45 * beat);
      const aim = pose[1] + pose[2] * f.look.yaw + .045 * sin(t * .43) * still * (1 - w.listening);
      const local = clamp(lerp(aim - figure.rotation.y, .12 * (aim - turnTo), pace), -1.02, 1.02);
      head.position.set(0, 1.492, .002);
      head.scale.set(.97, .985, .97);
      head.rotation.set(pose[3] + pose[2] * f.look.pitch - .085 * stress + .21 * nod + .008 * breath * still - .15 * (1 - here), local,
        -.085 * w.listening + .03 * w.speaking * sin(t * 1.9) - .035 * wait + .025 * w.idle, 'YXZ');
      head.updateMatrix();
      headRoom.multiplyMatrices(toRoom, head.matrix);
      const total = figure.rotation.y + local;
      swingX.to(total, dt);
      swingY.to(head.rotation.x, dt);
      swingZ.to(forward, dt);
      shared.lag.value.set(clamp((total - swingX.value) * .16, -.055, .055),
        clamp((head.rotation.x - swingY.value) * -.14 + .012 * pace, -.03, .03), clamp(-.05 * swingZ.value, -.03, .03));
      shared.gather.value = .95 * w.thinking;
      const wink = live ? t / 3.9 + .13 * sin(t * .31) : .5;
      const shut = (wink - Math.floor(wink)) * 3.9;
      shared.blink.value = Math.max(shut < .19 ? sin(pi * shut / .19) : 0, .30 * w.thinking, .16 * nod);
      // Her eyes finish the turn her neck does not.
      shared.gaze.value.set(clamp((aim - total) * 6 + 1.7 * sin(Math.floor(t * .6) * 2.4) * .35 * still, -3.4, 3.4), -1.0 * w.thinking - .25 * w.idle);

      // The offering hand and its circle, in room coordinates.
      const lift = .014 * breath * still + .030 * nod;
      palm.set(pose[4], pose[5] + lift + .036 * stress, pose[6]);
      palm.x -= .022 * stress;
      centre.set(palm.x + pose[7], palm.y + pose[8] + .010 * sin(t * 1.62 - .7) * still - .050 * stress, palm.z + pose[9]);
      if (pace > .001) {
        // On the move she carries it ahead of her.
        const a = figure.rotation.y;
        outward.set(.10 * cos(a) + .33 * sin(a), 1.06 + .012 * cos(walk * 2), -.10 * sin(a) + .33 * cos(a));
        palm.lerp(outward, pace);
        outward.set(outward.x + .05 * sin(a), outward.y + .150, outward.z + .05 * cos(a));
        centre.lerp(outward, pace);
      }
      const radius = pose[10] * (1 + .018 * breath * still + .06 * voice) * smoothstep(here, .55, 1);
      const gapped = clamp(.93 + .07 * w.approved * smoothstep(phase, 0, .55) + .07 * wait - .40 * gone, 0, 1);

      arm.from.set(.130, 1.354 + .010 * wait, -.013);
      palm.applyMatrix4(toBody);
      centre.applyMatrix4(toBody);
      fingers.subVectors(palm, arm.from).setY(0).normalize();
      fingers.y = pose[11] + .10 * pace - .04;
      fingers.normalize();
      up.set(0, 1, 0).addScaledVector(fingers, -fingers.y).normalize();
      side.crossVectors(fingers, up);
      arm.to.copy(palm).addScaledVector(fingers, -.062).addScaledVector(up, -.010);
      arm.solve(.62, -1, -.45);
      hand.position.copy(arm.to);
      hand.quaternion.setFromRotationMatrix(basis.makeBasis(side, fingers, up));
      openCurl.value = 4.6 + 2.2 * w.thinking - 2.4 * wait - 1.2 * w.speaking * voice + 1.4 * w.listening;

      // The quiet hand trails behind the hip and swings against the stride.
      other.from.set(-.130, 1.354, -.013);
      other.to.set(-.205 - .012 * w.speaking, .872 + .008 * breath * still + .035 * w.thinking, lerp(-.085 + .05 * w.listening, -.01 - .15 * sin(walk + pi), pace));
      // It comes to rest on her waist when she listens, and opens beside the words when she speaks.
      const heed = w.listening * (1 - pace), tell = w.speaking * (1 - pace);
      other.to.lerp(outward.set(-.085, 1.075, .150), heed);
      other.to.lerp(outward.set(-.262 - .02 * stress, 1.010 + .050 * stress, .155), tell);
      other.solve(lerp(-.55, -.8, heed + tell), lerp(-.2, -.8, heed + tell), -1);
      fingers.subVectors(other.to, other.bend).normalize().add(outward.set(.10 + .75 * heed - .20 * tell, .15 * tell, .12 - .35 * heed)).normalize();
      up.set(1 - heed - 1.1 * tell, 1.1 * tell, -.35 - .65 * heed).normalize();
      up.addScaledVector(fingers, -up.dot(fingers)).normalize();
      restCurl.value = 9 - 4 * tell - 3 * heed;
      side.crossVectors(fingers, up);
      rest.position.copy(other.to);
      rest.quaternion.setFromRotationMatrix(basis.makeBasis(side, fingers, up));

      // Lay the thread: knot, nape, shoulder, sleeve, wrist, palm.
      nodes[0].set(.004, .150, -.196).applyMatrix4(head.matrix);
      nodes[1].set(.012, .092, -.128).applyMatrix4(head.matrix);
      nodes[2].set(.030, 1.476, -.071);
      nodes[3].set(.082, 1.432, -.080);
      const rides = [.02, .20, .40, .60, .80, .975];
      for (let i = 0; i < 6; i++) {
        const s = rides[i];
        outward.copy(lateral).lerp(raised, smoothstep(s, .66, 1)).normalize();
        arm.point(s, lerp(.0465, .0285, smoothstep(s, .1, .95)), outward, nodes[4 + i]);
      }
      side.set(0, 0, 0).setFromMatrixColumn(basis.makeRotationFromQuaternion(hand.quaternion), 1);
      up.setFromMatrixColumn(basis, 2);
      nodes[10].copy(hand.position).addScaledVector(side, .026).addScaledVector(up, .021);
      nodes[11].copy(hand.position).addScaledVector(side, .078).addScaledVector(up, .022 + .004 * breath * still);
      for (let i = 0; i < 12; i++) nodes[i].applyMatrix4(toRoom);
      centre.applyMatrix4(toRoom);
      const turn = pose[12] + .16 * sin(t * .66) * still;
      const cx = cos(turn), cz = -sin(turn);
      // It meets the circle at its lowest point, already travelling along it.
      nodes[13].set(centre.x, centre.y - radius, centre.z);
      nodes[12].set(centre.x + .42 * radius * cx, centre.y - radius * 1.10, centre.z + .42 * radius * cz);
      nodes[12].lerp(nodes[11], .22);
      for (let i = 0; i < RUN; i++) path.getPoint(i / RUN, stations[i]);
      for (let i = 0; i < RING; i++) {
        const u = i / (RING - 1), a = -pi / 2 - 2 * pi * gapped * u;
        const r = radius * (1 + .75 * gone * u);
        stations[RUN + i].set(centre.x + cos(a) * r * cx, centre.y + sin(a) * r - .16 * gone * u * u, centre.z + cos(a) * r * cz);
      }
      if (gone > .001) {
        // Nobody is holding it now. The line keeps her outline and goes slack.
        for (let i = 0; i < COUNT; i++) {
          const u = i / (COUNT - 1);
          stations[i].y -= gone * .055 * sin(pi * u) * (1 + .3 * sin(t * .8 + u * 6));
          stations[i].x += gone * .010 * sin(t * .7 + u * 9);
        }
      }
      const geometry = threadLine.geometry, position = geometry.getAttribute('position'), course = geometry.getAttribute('course');
      for (let i = 0; i < COUNT; i++) {
        const p = stations[i];
        side.subVectors(stations[Math.min(COUNT - 1, i + 1)], stations[Math.max(0, i - 1)]).normalize();
        for (let k = i * 2; k < i * 2 + 2; k++) {
          position.setXYZ(k, p.x, p.y, p.z);
          course.setXYZ(k, side.x, side.y, side.z);
        }
      }
      position.needsUpdate = course.needsUpdate = true;

      // One travelling light: hem 0–1, hair 1–2, sleeve and circle 2–3, then a rest.
      flow += dt * (.62 + .22 * w.speaking - .22 * w.thinking - .60 * wait - .35 * away);
      const q = live ? (flow + .9) % 3.7 : 2.86;
      seam.own.pulse.value = q * 1.15 - .1;
      hair.own.pulse.value = (q - .9) * 1.05;
      thread.own.pulse.value = q - 1.9;
      const landed = Math.exp(-(((q - 2.88) / .28) ** 2)) * (1 - wait);

      thread.own.loop.value.copy(gold).lerp(amber, wait).lerp(mint, .96 * w.approved * (live ? 1 - .5 * smoothstep(phase, 1.4, 4) : 1));
      shared.tint.value.copy(thread.own.loop.value);
      thread.own.sweep.value = w.approved > .02 && live ? -.2 + 1.5 * phase / .95 : -1;
      thread.own.detach.value = wait;
      thread.own.sign.value = wait;
      thread.own.level.value = 1 - .42 * gone;
      thread.own.reveal.value = lerp(-.02, 1.03, smoothstep(here, .42, 1));
      seam.own.reveal.value = lerp(-.02, 1.03, smoothstep(here, 0, .42));
      seam.own.level.value = 1 - .25 * gone;
      hair.own.reveal.value = lerp(-.02, 1.03, smoothstep(here, .28, .92)) * (1 - .55 * gone);
      hair.own.level.value = drawnIn * (1 - .45 * gone);
      hair.own.unravel.value = gone;
      hair.own.sign.value = Math.max(gone, 1 - smoothstep(here, .6, .97));
      shared.lamp.value.copy(centre);
      shared.lampPower.value = smoothstep(here, .8, 1) * (1 - gone) * (.85 + .55 * landed + .5 * voice + .35 * wait);
    },
  };
}
