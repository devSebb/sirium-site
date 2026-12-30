import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Euler,
  Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh, Quaternion, ShaderMaterial, TorusGeometry,
  TubeGeometry, Vector3, type IUniform,
} from 'three';
import { MOODS, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Hair, Shade, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import { light } from './instrument';
import { projection, type Finish } from './projection';
import { sculpt } from './sculpt';

/**
 * Transit. A courier caught in the push-off of a long stride, a sun between finger and thumb.
 *
 * The body is solved in `figure`, which strides along its own +Z and is turned across the view.
 * The three orbits live beside it in `wake`, so they can stay behind when he leaves. Their planes
 * are handed to the cloth, which lights up exactly where each orbit cuts through the jacket.
 */

const { smoothstep, damp, lerp } = MathUtils;
const THIGH = .425, SHIN = .415, UPPER = .285, FORE = .265;

type V3 = [number, number, number];
interface Pose {
  /** Heading of the stride, 0 towards you and positive to the right of frame. */
  turn: number;
  hipY: number; hipZ: number; lean: number; twist: number;
  lead: number; rear: number;
  /** Wrist, then the direction of the fingers and of the palm. */
  right: V3; rightUp: V3; rightPalm: V3;
  left: V3; leftUp: V3; leftPalm: V3;
  /** Head yaw against the room (1 = faces you), and its pitch. */
  meet: number; nod: number;
  /** How far hair and coat stream behind. */
  stream: number;
}

const POSES: Record<Mood, Pose> = {
  idle: {
    turn: 1.12, hipY: .70, hipZ: .085, lean: .43, twist: .10, lead: .36, rear: -.485,
    right: [-.17, 1.055, .455], rightUp: [-.10, .93, .34], rightPalm: [-.34, -.30, .9],
    left: [.29, .83, -.21], leftUp: [.22, -.58, -.78], leftPalm: [-.42, -.74, .5],
    meet: .16, nod: .06, stream: 1,
  },
  listening: {
    turn: .74, hipY: .79, hipZ: 0, lean: .20, twist: -.16, lead: .25, rear: -.35,
    right: [-.25, 1.07, .33], rightUp: [-.16, .97, .15], rightPalm: [-.1, -.15, .98],
    left: [.27, .79, -.05], leftUp: [.12, -.94, -.2], leftPalm: [-.85, -.1, .3],
    meet: 1, nod: .02, stream: .52,
  },
  thinking: {
    turn: .80, hipY: .83, hipZ: -.02, lean: .15, twist: .02, lead: .19, rear: -.24,
    right: [-.10, 1.21, .30], rightUp: [.05, .96, .22], rightPalm: [-.42, -.1, .9],
    left: [-.02, 1.03, .235], leftUp: [-.93, .22, .2], leftPalm: [.1, .82, -.5],
    meet: .30, nod: .27, stream: .42,
  },
  speaking: {
    turn: .60, hipY: .79, hipZ: 0, lean: .21, twist: -.08, lead: .26, rear: -.35,
    right: [-.34, 1.12, .27], rightUp: [-.18, .97, .12], rightPalm: [.12, -.1, .98],
    left: [.29, 1.00, .25], leftUp: [.42, .30, .84], leftPalm: [-.25, .93, -.1],
    meet: .93, nod: -.01, stream: .6,
  },
  'needs-you': {
    turn: .82, hipY: .78, hipZ: -.08, lean: .20, twist: .22, lead: .24, rear: -.37,
    right: [-.20, 1.20, .42], rightUp: [-.12, .66, .74], rightPalm: [-.18, -.62, .76],
    left: [.27, .77, -.17], leftUp: [.2, -.9, -.36], leftPalm: [-.8, -.2, .4],
    meet: 1, nod: .05, stream: .5,
  },
  approved: {
    turn: .78, hipY: .86, hipZ: -.01, lean: .06, twist: -.12, lead: .18, rear: -.25,
    right: [-.42, 1.30, .10], rightUp: [-.30, .95, .08], rightPalm: [.05, -.05, 1],
    left: [.31, .93, .05], leftUp: [.45, -.75, .35], leftPalm: [-.25, .3, .9],
    meet: .9, nod: -.05, stream: .5,
  },
  unbound: {
    turn: 2.62, hipY: .80, hipZ: 0, lean: .17, twist: .05, lead: .30, rear: -.34,
    right: [-.26, .85, .13], rightUp: [-.05, -.94, .3], rightPalm: [.85, 0, .3],
    left: [.27, .86, -.13], leftUp: [.05, -.94, -.25], leftPalm: [-.85, -.1, .3],
    meet: 0, nod: .05, stream: .7,
  },
};
const SCALARS = ['turn', 'hipY', 'hipZ', 'lean', 'twist', 'lead', 'rear', 'meet', 'nod', 'stream'] as const;
const VECTORS = ['right', 'rightUp', 'rightPalm', 'left', 'leftUp', 'leftPalm'] as const;

// ---------------------------------------------------------------- cloth

type Drape = 'coat' | 'limb' | 'shoe';
interface Wool { drape: Drape; pleats?: number; edge?: number; swirl?: number; uniforms?: Record<string, IUniform> }

/** Accordion-pleated cobalt. Each fold has a lit ridge and a real slope, the orbits score it in gold
 * and every sun that passes throws its own warm light across it. */
function weaver(m: Finish) {
  const shared = {
    top: m.shared.top, clock: m.shared.clock, dusk: m.shared.dusk, voice: m.shared.voice, toRig: m.shared.toRig,
    orbit: { value: [new Matrix4(), new Matrix4(), new Matrix4()] },
    heads: { value: new Vector3() },
    score: { value: 1 },
    suns: { value: Array.from({ length: 7 }, () => new Vector3(0, -9, 0)) },
    sunTint: { value: new Color(TONE.light) },
    stream: { value: 1 },
    dim: { value: 1 },
  };
  const make = ({ drape, pleats = 0, edge = 0, swirl = 0, uniforms = {} }: Wool) => new ShaderMaterial({
    side: DoubleSide,
    defines: { [drape.toUpperCase()]: 1 },
    uniforms: { ...shared, ...uniforms, pleats: { value: pleats }, edge: { value: edge }, swirl: { value: swirl } },
    vertexShader: `
      uniform mat4 toRig;
      uniform float clock, stream;
      varying vec3 rig, viewP, viewN;
      varying vec2 weave;
      #ifdef LIMB
        uniform vec3 jointA, jointB, jointC, hinge;
        uniform float slack;
        attribute vec3 limb; // distance along (0-1 upper, 1-2 lower), radius, slope
      #endif
      #ifdef SHOE
        uniform float toe;
      #endif
      void main() {
        vec3 p = position, n = normal;
        weave = uv;
        #ifdef COAT
          float f = clamp((-.01 - p.y) / .33, 0., 1.);
          float a = atan(p.x, p.z), back = .5 - .5*cos(a);
          float wave = sin(p.y*17. + 2.1*clock + a*2.) + .5*sin(p.y*29. + 3.3*clock - a*3.);
          float f2 = f*f;
          p.z -= f2 * (stream*(.05 + .13*back) + .012*wave*(.35+stream));
          p.y += f2 * back * stream * (.05 + .016*wave);
          p.x += f2 * (.010*sin(p.y*21. + 1.7*clock) + sign(p.x)*.02*stream);
        #endif
        #ifdef LIMB
          float l1 = distance(jointA, jointB), l2 = distance(jointB, jointC);
          vec3 d1 = (jointB-jointA)/l1, d2 = (jointC-jointB)/l2;
          float s = (limb.x - 1.) * (limb.x < 1. ? l1 : l2);
          float k = .062, q = sqrt(s*s + k*k);
          float after = .5*(s+q), mixT = .5*(1.+s/q);
          vec3 T = normalize(mix(d1, d2, mixT));
          vec3 B = normalize(cross(hinge, T));
          vec3 centre = jointB + d1*(s-after) + d2*after;
          float ang = uv.x * 6.2831853;
          vec3 dir = cos(ang)*hinge + sin(ang)*B;
          float bend = 1. - dot(d1,d2);
          // Cloth gathers on the inside of a bent joint and hangs away from the underside.
          float inner = max(0., dot(dir, normalize(d2-d1+1e-4)));
          float gather = exp(-s*s*190.) * (.25+bend) * inner;
          float r = limb.y * (1. + .055*gather*sin(s*105. + ang*2.) - .13*gather);
          r *= 1. + .035*sin(ang*3. + s*16.) * smoothstep(.1,.6,limb.x);
          r += slack * max(0.,-dir.y) * smoothstep(1.15,1.8,limb.x) * (1. + .16*sin(2.*clock + s*20.));
          p = centre + dir*r;
          n = normalize(dir - T*(limb.z + .40*gather*cos(s*105. + ang*2.)));
        #endif
        #ifdef SHOE
          // The sole flexes at the ball, so the toes stay on the floor through a push-off.
          float w = smoothstep(.070,.112,p.z), ta = -toe*w;
          vec2 h = p.yz - vec2(-.076,.09);
          p.yz = mix(p.yz, vec2(-.076,.09) + vec2(h.x*cos(ta)-h.y*sin(ta), h.x*sin(ta)+h.y*cos(ta)), step(.0001,w));
          n.yz = vec2(n.y*cos(ta)-n.z*sin(ta), n.y*sin(ta)+n.z*cos(ta));
        #endif
        rig = (toRig * modelMatrix * vec4(p,1.)).xyz;
        vec4 v = modelViewMatrix * vec4(p,1.);
        viewP = v.xyz;
        viewN = normalMatrix * n;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform float top, dusk, voice, pleats, edge, swirl, score, dim;
      uniform mat4 orbit[3];
      uniform vec3 heads, sunTint, suns[7];
      varying vec3 rig, viewP, viewN;
      varying vec2 weave;
      float ridge(float x, float w) {
        float fw = max(.0001, fwidth(x)), d = abs(fract(x+.5)-.5);
        float s = sqrt(w*w + .24*fw*fw);
        return mix(w/s*exp(-d*d/(s*s)), w*1.77, smoothstep(.3,.85,fw));
      }
      vec3 relief(vec3 n, float h) {
        vec3 dx = dFdx(viewP), dy = dFdy(viewP);
        vec3 r1 = cross(dy,n), r2 = cross(n,dx);
        float det = dot(dx,r1);
        vec3 g = sign(det)*(dFdx(h)*r1 + dFdy(h)*r2);
        return normalize(abs(det)*n - g + n*1e-12);
      }
      void main() {
        if (rig.y > top) discard;
        vec3 n = normalize(viewN), eye = normalize(-viewP);
        if (dot(n,eye) < 0.) n = -n;
        vec3 smoothN = n;
        float fold = weave.x*pleats + swirl*sin(weave.y*3.1)*1.4;
        float line = 0.;
        if (pleats > 0.) {
          float fine = 1.-smoothstep(.22,.6,fwidth(fold));
          n = relief(n, abs(fract(fold+.5)-.5)*-.0085*fine);
          line = ridge(fold,.05);
        }
        float facing = clamp(dot(smoothN,eye),0.,1.);
        float rim = pow(1.-facing,3.2);
        float key = max(0.,dot(n,normalize(vec3(-.52,.72,.46))));
        float back = max(0.,dot(n,normalize(vec3(.86,.30,-.22))));
        float sheen = pow(max(0.,dot(n,normalize(vec3(-.35,.62,.70)))),18.);
        vec3 cobalt = vec3(.012,.030,.285), vein = vec3(.085,.17,.88);
        vec3 c = vec3(.004,.006,.030) + cobalt*((.08 + .62*key*key*key + .16*back)*(.55+.45*facing));
        c += vein*(line*(.14+.62*key*key+.30*rim+.20*back) + .08*sheen + .34*rim);
        c += vec3(.6,.72,1.)*pow(1.-facing,9.)*.42;
        if (!gl_FrontFacing && edge < .5) c *= .42;
        c = mix(c, vec3(.27,.40,1.)*(.62+.55*key+.5*rim), step(.5,edge)*step(edge,1.5));
        c = mix(c, vec3(.80,.47,.15)*(.35+.75*key+.6*rim), step(1.5,edge));
        // Suns as moving point lights.
        for (int i=0; i<7; i++) {
          vec3 d = suns[i]-rig;
          float l = .00085/(dot(d,d)+.0016); l *= l*1.6+.35;
          c += sunTint*l*(.30+.9*line+.5*rim);
        }
        // The orbital planes score the cloth, brightest just behind each sun.
        for (int i=0; i<3; i++) {
          vec3 o = (orbit[i]*vec4(rig,1.)).xyz;
          float w = max(.0011, .62*fwidth(o.y));
          float inside = 1.-smoothstep(.97,1.,length(o.xz));
          float lag = fract((heads[i]-atan(o.z,o.x))/3.14159265);
          float hot = .30 + 1.25*exp(-3.4*lag);
          c += sunTint*inside*score*hot*(1.7*exp(-o.y*o.y/(w*w)) + .09*exp(-abs(o.y)*90.));
        }
        c += vein*voice*.10*line;
        c += vec3(1.,.82,.54)*exp(-abs(top-rig.y)*130.)*.85;
        gl_FragColor = vec4(c*dim*(1.-.10*dusk), 1.);
        #include <colorspace_fragment>
      }`,
  });
  return { shared, make };
}
type Weaver = ReturnType<typeof weaver>;

/** A grid with its own seam column, so pleats meet cleanly where a tube closes. */
function lattice(cols: number, rows: number, draw: (u: number, v: number) => V3) {
  const xyz: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    xyz.push(...draw(i / cols, j / rows));
    uv.push(i / cols, j / rows);
    if (i === cols || j === rows) continue;
    const a = j * (cols + 1) + i, b = a + cols + 1;
    index.push(a, a + 1, b + 1, a, b + 1, b);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth interpolation through a table whose first column is the station. */
function profile(rows: number[][]) {
  return (at: number, column: number) => {
    let i = 0;
    while (i < rows.length - 2 && at > rows[i + 1][0]) i++;
    const a = rows[Math.max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[Math.min(rows.length - 1, i + 2)];
    const h = c[0] - b[0], t = limit((at - b[0]) / h);
    const m0 = (c[column] - a[column]) / (c[0] - a[0]) * h, m1 = (d[column] - b[column]) / (d[0] - b[0]) * h;
    return b[column] + t * (m0 + t * (3 * (c[column] - b[column]) - 2 * m0 - m1 + t * (2 * (b[column] - c[column]) + m0 + m1)));
  };
}

const tube = (points: V3[], radius: number, closed = false) => new TubeGeometry(
  new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed), points.length * 2, radius, 5, closed);

/** The jacket in torso space: the hips are the origin and the spine is +Y. */
function tailor(torso: Group, { make }: Weaver) {
  const rows = profile([
    [-.34, .238, .165, -.075], [-.20, .212, .152, -.048], [-.06, .204, .146, -.020], [.06, .176, .127, -.006],
    [.15, .153, .114, .000], [.25, .165, .121, .006], [.35, .188, .126, .006], [.415, .192, .110, -.003],
    [.452, .168, .091, -.012], [.482, .115, .074, -.018], [.508, .078, .064, -.018], [.520, .066, .058, -.016],
  ]);
  const cloth = (a: number, v: number): V3 => {
    const y = -.34 + .86 * v;
    const f = limit((.02 - y) / .36), arc = Math.abs(Math.atan2(sin(a), cos(a)));
    const x = sin(a) * rows(y, 1), z = cos(a) * rows(y, 2) + rows(y, 3);
    const flute = 1 + .035 * f * cos(11 * a) + .010 * bell((y - .1) / .06) * sin(5 * a + 40 * y);
    // The fronts are cut away over the leading thigh. Two long points trail either side of the vent.
    const cutaway = .31 * f ** 1.5 * bell(arc / .92);
    const tails = -.055 * f * f * bell((arc - 2.25) / .42) + .085 * f ** 3 * bell((arc - pi) / .22);
    return [x * flute, y + cutaway + tails, z * flute];
  };
  torso.add(new Mesh(lattice(156, 48, (u, v) => cloth(u * 2 * pi, v)), make({ drape: 'coat', pleats: 62, swirl: .5 })));
  const hem: V3[] = Array.from({ length: 72 }, (_, i) => cloth(i / 72 * 2 * pi, 0));
  const front: V3[] = Array.from({ length: 20 }, (_, i) => {
    const v = lerp(.02, .945, i / 19);
    const [x, y, z] = cloth(.30 * (1 - v) * v * 2 + .02, v);
    return [x, y, z + .003];
  });
  const piping = make({ drape: 'coat', edge: 1 });
  torso.add(new Mesh(tube(hem, .0019, true), piping), new Mesh(tube(front, .0017), piping));

  // A broad collar, rolled over its own stand. It opens in a V under the throat.
  const fold = (u: number, v: number): V3 => {
    const a = lerp(.20, 2 * pi - .20, u), c = cos(a), chest = Math.max(0, c) ** 2;
    const stand = limit(v / .36), fall = limit((v - .30) / .70);
    const radius = .063 + .012 * stand + .046 * fall ** 1.1 + .010 * chest * fall;
    const roll = .008 * sin(pi * limit((v - .16) / .5));
    const y = .488 + .050 * stand - .074 * fall ** 1.2 + roll - chest * (.040 + .050 * fall) + .012 * (1 - c) * .5;
    return [sin(a) * (radius + .012 * fall), y, c * radius * (1 - .10 * chest) - .014 + .024 * chest * (1 + .75 * fall)];
  };
  torso.add(new Mesh(lattice(96, 14, fold), make({ drape: 'coat', pleats: 34 })));
  const lip: V3[] = [
    ...Array.from({ length: 9 }, (_, i): V3 => fold(0, i / 9)),
    ...Array.from({ length: 49 }, (_, i): V3 => fold(i / 48, 1)),
    ...Array.from({ length: 9 }, (_, i): V3 => fold(1, 1 - (i + 1) / 9)),
  ];
  torso.add(new Mesh(tube(lip, .0020), piping));
}

/** A sleeve or trouser leg. The vertex shader sweeps it around the live joints. */
function limb(parent: Group, { make }: Weaver, rows: number[][], pleats: number, slack: number, swirl: number) {
  const joints = {
    jointA: { value: new Vector3() }, jointB: { value: new Vector3() }, jointC: { value: new Vector3() },
    hinge: { value: new Vector3(1, 0, 0) }, slack: { value: slack },
  };
  const n = rows.length - 1, steps = n * 4, cols = 44;
  const line = profile(rows.map((row, i) => [i, ...row]));
  const geo = lattice(cols, steps, (u, v) => [u, v, 0]);
  const data: number[] = [];
  for (let j = 0; j <= steps; j++) {
    const at = j / steps * n, along = line(at, 1), r = line(at, 2), e = .04;
    const lo = Math.max(0, at - e), hi = Math.min(n, at + e);
    const run = (line(hi, 1) - line(lo, 1)) * .3;
    const slope = Math.abs(run) < 1e-5 ? 0 : MathUtils.clamp((line(hi, 2) - line(lo, 2)) / run, -3, 3);
    for (let i = 0; i <= cols; i++) data.push(along, r, slope);
  }
  geo.setAttribute('limb', new Float32BufferAttribute(data, 3));
  const mesh = new Mesh(geo, make({ drape: 'limb', pleats, swirl, uniforms: joints }));
  mesh.frustumCulled = false;
  parent.add(mesh);
  return { a: joints.jointA.value, b: joints.jointB.value, c: joints.jointC.value, hinge: joints.hinge.value };
}

function shoe(parent: Group, { make }: Weaver, side: number) {
  const toe = { value: 0 }, group = new Group();
  const ring = (rows: number[][], shape = 1) => {
    const at = profile(rows), low = rows[0][0], high = rows[rows.length - 1][0];
    return lattice(44, rows.length * 4, (u, v) => {
      const a = u * 2 * pi, y = lerp(low, high, v), c = cos(a);
      // Widest across the ball, a shaped waist on the inside of the arch, a rounder heel.
      const x = sin(a) * at(y, 1) * (1 + shape * (.13 * c - .12 * bell((c + .15) / .35)));
      return [x - side * .006 * c * shape, y, c * at(y, 2) + at(y, 3)];
    });
  };
  const leather = { drape: 'shoe' as const, uniforms: { toe } };
  group.add(
    new Mesh(ring([[-.070, .041, .124, .046], [-.056, .044, .126, .046], [-.040, .043, .115, .037],
      [-.022, .039, .092, .018], [-.004, .035, .067, -.002], [.012, .034, .053, -.010], [.018, .031, .049, -.010]]), make(leather)),
    new Mesh(ring([[-.079, .001, .002, .046], [-.0788, .038, .118, .046], [-.0775, .0425, .1255, .046], [-.0715, .0430, .1262, .046], [-.0695, .040, .122, .046]]),
      make({ ...leather, edge: 2 })),
    new Mesh(ring([[-.01, .029, .042, -.010], [.03, .028, .034, -.009], [.075, .029, .031, -.006]], 0), make({ ...leather, pleats: 26 })),
  );
  group.children.forEach(child => { child.frustumCulled = false; });
  parent.add(group);
  return { group, toe };
}

/** Amber glass turned on a lathe: a dark core, even gold sections around every form and a hot rim.
 * The suns light it, so the one between his fingers warms the hand and the near side of the face. */
function amberSkin({ shared }: Weaver, bust: boolean) {
  return new ShaderMaterial({
    side: DoubleSide,
    defines: bust ? { BUST: 1 } : {},
    uniforms: shared,
    vertexShader: `
      uniform mat4 toRig;
      varying vec3 rig, viewP, viewN, local;
      varying vec2 kind, grain;
      varying float sky;
      #ifdef BUST
        attribute vec3 pattern;
        attribute float exposure;
      #else
        attribute float course;
      #endif
      void main() {
        local = position * 1000.;
        #ifdef BUST
          kind = pattern.xy; grain = uv; sky = exposure;
        #else
          kind = vec2(0.); grain = vec2(course,0.); sky = 1.;
        #endif
        rig = (toRig * modelMatrix * vec4(position,1.)).xyz;
        vec4 v = modelViewMatrix * vec4(position,1.);
        viewP = v.xyz; viewN = normalMatrix * normal;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform float top, clock, dusk, dim;
      uniform vec3 sunTint, suns[7];
      varying vec3 rig, viewP, viewN, local;
      varying vec2 kind, grain;
      varying float sky;
      float cut(float x, float w) {
        float fw = max(.0001,fwidth(x)), d = abs(fract(x+.5)-.5), s = sqrt(w*w+.22*fw*fw);
        return mix(w/s*exp(-d*d/(s*s)), w*1.77, smoothstep(.35,.9,fw));
      }
      void main() {
        if (rig.y > top) discard;
        vec3 n = normalize(viewN), eye = normalize(-viewP);
        if (dot(n,eye) < 0.) n = -n;
        float facing = clamp(dot(n,eye),0.,1.);
        float rim = pow(1.-facing,3.);
        float key = max(0.,dot(n,normalize(vec3(-.46,.60,.62))));
        float side = max(0.,dot(n,normalize(vec3(.93,.18,.12))));
        float gloss = pow(max(0.,dot(n,normalize(vec3(-.30,.48,.82)))),24.);
        float open = .38+.62*smoothstep(.15,.95,sky);
        vec3 core = vec3(.045,.013,.002), amber = vec3(.78,.27,.045), gold = vec3(1.,.56,.17), white = vec3(1.,.84,.54);
        float shade = .030 + .56*key*key*key + .34*side*side*side;
        vec3 c = core + amber*shade*open;
        float line = 0.;
        #ifdef BUST
          line = cut((local.y+.10*local.z+.7*sin(local.z*.07))/3.9,.085);
        #else
          line = cut(grain.x*1.45,.085);
        #endif
        if (kind.x < .5) {
          c += gold*line*(.13+.78*key*key+.62*side*side+.40*rim)*open;
          c += white*(.13*gloss+.60*rim)*open;
        } else if (kind.x < 1.5) {
          float u = grain.x*kind.y, path = u + .17*sin(6.*grain.y+1.3*u);
          float fibre = cut(path,.15) + .5*cut(path*2.3+.3*sin(u),.15);
          float lustre = pow(max(0.,dot(n,normalize(vec3(-.34,.86,.38)))),5.);
          float sweep = .35+.65*pow(.5+.5*sin(.052*local.z-.03*local.y+.8*sin(u*.7)),2.);
          c = core + amber*(.05+.24*key*key+.15*side)*open;
          c += gold*fibre*(.07+.36*key*key+.28*side*side+.75*lustre)*sweep*open*1.15;
          c += white*(.30*rim+.10*lustre);
        } else if (kind.x > 2.5 && kind.x < 3.5) {
          c = core*.8 + amber*.05;
        } else if (kind.x > 5.5) {
          vec2 q = grain-vec2(.5,.51);
          float iris = 1.-smoothstep(.17,.21,length(q*vec2(1.,.24)));
          float pupil = 1.-smoothstep(.065,.095,length(q*vec2(1.,.24)));
          float spark = exp(-dot(q-vec2(-.05,.16),q-vec2(-.05,.16))*520.);
          c = mix(core+amber*.42*(.4+key), core+gold*.34, iris)*(1.-.92*pupil) + white*spark*.9;
        }
        for (int i=0; i<7; i++) {
          vec3 d = suns[i]-rig;
          vec3 dv = (viewMatrix*vec4(d,0.)).xyz;
          float lit = .25+.75*max(0.,dot(n,normalize(dv+1e-5)));
          c += sunTint*lit*(.40+1.1*line)*.0011/(dot(d,d)+.0036);
        }
        c += vec3(1.,.82,.54)*exp(-abs(top-rig.y)*130.)*.85;
        gl_FragColor = vec4(c*dim*(1.-.08*dusk),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- hands, neck and hair

/** Every soft form that bends lives in one mesh, rebuilt in place: palms, fingers, wrists and neck. */
class Flesh {
  private readonly parts: { start: number; rings: number; sides: number; joints: Vector3[]; radii: number[][]; face: Vector3 }[] = [];
  private count = 0;
  private readonly course: number[] = [];
  private readonly index: number[] = [];
  private xyz!: BufferAttribute;
  private nrm!: BufferAttribute;
  private readonly p = new Vector3();
  private readonly tangent = new Vector3();
  private readonly across = new Vector3();
  private readonly out = new Vector3();

  /** `radii` is [across, through] at each joint. `face` is the direction of "through". */
  part(radii: number[][], sides = 12, detail = 4, lines = 6) {
    const joints = radii.map(() => new Vector3()), face = new Vector3(0, 0, 1);
    const rings = (radii.length - 1) * detail + 1, start = this.count;
    this.parts.push({ start, rings, sides, joints, radii, face });
    for (let j = 0; j < rings - 1; j++) for (let i = 0; i < sides; i++) {
      const a = start + j * sides + i, b = start + j * sides + (i + 1) % sides;
      this.index.push(a, b, b + sides, a, b + sides, a + sides);
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) this.course.push(j / detail * lines + .5);
    this.count += rings * sides;
    return { joints, face };
  }

  mesh(material: ShaderMaterial) {
    const geo = new BufferGeometry();
    this.xyz = new BufferAttribute(new Float32Array(this.count * 3), 3).setUsage(DynamicDrawUsage);
    this.nrm = new BufferAttribute(new Float32Array(this.count * 3), 3).setUsage(DynamicDrawUsage);
    geo.setAttribute('position', this.xyz);
    geo.setAttribute('normal', this.nrm);
    geo.setAttribute('course', new Float32BufferAttribute(this.course, 1));
    geo.setIndex(this.index);
    const mesh = new Mesh(geo, material);
    mesh.frustumCulled = false;
    return mesh;
  }

  update() {
    const { p, tangent, across, out } = this;
    for (const { start, rings, sides, joints, radii, face } of this.parts) {
      const last = joints.length - 1;
      for (let j = 0; j < rings; j++) {
        const at = j / (rings - 1) * last, i = Math.min(last - 1, Math.floor(at)), t = at - i;
        const a = joints[Math.max(0, i - 1)], b = joints[i], c = joints[i + 1], d = joints[Math.min(last, i + 2)];
        const t2 = t * t, t3 = t2 * t;
        p.set(0, 0, 0).addScaledVector(a, .5 * (-t + 2 * t2 - t3)).addScaledVector(b, .5 * (2 - 5 * t2 + 3 * t3))
          .addScaledVector(c, .5 * (t + 4 * t2 - 3 * t3)).addScaledVector(d, .5 * (t3 - t2));
        tangent.set(0, 0, 0).addScaledVector(a, -1 + 4 * t - 3 * t2).addScaledVector(b, -10 * t + 9 * t2)
          .addScaledVector(c, 1 + 8 * t - 9 * t2).addScaledVector(d, 3 * t2 - 2 * t).normalize();
        across.crossVectors(tangent, face).normalize();
        out.crossVectors(across, tangent).normalize();
        const ease = t2 * (3 - 2 * t);
        const rx = lerp(radii[i][0], radii[i + 1][0], ease), rz = lerp(radii[i][1], radii[i + 1][1], ease);
        const slope = (radii[i][0] - radii[i + 1][0]) / Math.max(.004, b.distanceTo(c));
        for (let k = 0; k < sides; k++) {
          const w = k / sides * 2 * pi, x = cos(w), z = sin(w), n = start + j * sides + k;
          this.xyz.setXYZ(n, p.x + across.x * x * rx + out.x * z * rz, p.y + across.y * x * rx + out.y * z * rz,
            p.z + across.z * x * rx + out.z * z * rz);
          const nx = x * rz, nz = z * rx, len = Math.hypot(nx, nz) || 1;
          this.nrm.setXYZ(n, across.x * nx / len + out.x * nz / len + tangent.x * slope,
            across.y * nx / len + out.y * nz / len + tangent.y * slope, across.z * nx / len + out.z * nz / len + tangent.z * slope);
        }
      }
    }
    this.xyz.needsUpdate = this.nrm.needsUpdate = true;
  }
}

const FINGERS = [
  { x: .028, y: .087, bones: [.044, .027, .021], r: .0093 },
  { x: .0095, y: .092, bones: [.048, .030, .022], r: .0096 },
  { x: -.0095, y: .088, bones: [.044, .028, .021], r: .0091 },
  { x: -.027, y: .079, bones: [.035, .021, .018], r: .0080 },
];
const THUMB_OPEN: V3[] = [[.016, .012, .004], [.038, .040, .014], [.055, .071, .026], [.062, .091, .033], [.064, .098, .036]];
const THUMB_PINCH: V3[] = [[.016, .012, .006], [.039, .038, .024], [.045, .062, .051], [.035, .078, .070], [.031, .083, .076]];

/** One hand in its own frame: +Y along the fingers, +Z out of the palm, the thumb at +X × side. */
function hand(flesh: Flesh, side: number) {
  const wrist = flesh.part([[.024, .021], [.0245, .020], [.026, .0185], [.027, .017]], 18);
  const palm = flesh.part([[.022, .015], [.033, .0165], [.040, .0155], [.0415, .0125], [.034, .009], [.004, .002]], 22);
  const heel = flesh.part([[.006, .006], [.016, .012], [.0135, .011], [.004, .004]], 12);
  const digits = FINGERS.map(({ r }) => flesh.part([[r * .85, r * .8], [r * 1.05, r], [r * .97, r * .93], [r * .92, r * .86],
    [r * .72, r * .66], [r * .1, r * .1]], 12));
  const thumb = flesh.part([[.013, .012], [.0125, .0115], [.0108, .0100], [.0088, .0078], [.001, .001]], 12);
  const x = new Vector3(), y = new Vector3(), z = new Vector3(), origin = new Vector3();
  const place = (out: Vector3, a: number, b: number, c: number) =>
    out.copy(origin).addScaledVector(x, a * side).addScaledVector(y, b).addScaledVector(z, c);
  const tipA = new Vector3(), tipB = new Vector3();
  return {
    /** Where a sun sits between the finger and the thumb. */
    grip: new Vector3(),
    set(at: Vector3, up: Vector3, normal: Vector3, elbow: Vector3, pinch: number, lift: number, roll: number, breath: number) {
      origin.copy(at);
      y.copy(up).normalize();
      z.copy(normal).addScaledVector(y, -normal.dot(y)).normalize();
      x.crossVectors(y, z);
      for (let i = 0; i < 4; i++) {
        const f = i / 3;
        wrist.joints[i].copy(at).lerp(elbow, .30 * (1 - f));
      }
      place(wrist.joints[3], 0, .012, 0);
      wrist.face.copy(z);
      [[0, -.004, 0], [.001, .022, .001], [.001, .056, .001], [0, .082, 0], [-.001, .095, .001], [-.001, .101, .002]]
        .forEach(([a, b, c], i) => place(palm.joints[i], a, b, c));
      palm.face.copy(z);
      // The pad at the base of the little finger gives the palm its hollow.
      [[-.018, .008, .004], [-.022, .030, .007], [-.024, .055, .005], [-.023, .072, .003]]
        .forEach(([a, b, c], i) => place(heel.joints[i], a, b, c));
      heel.face.copy(z);
      FINGERS.forEach(({ x: bx, y: by, bones }, i) => {
        const { joints, face } = digits[i];
        const index = i === 0;
        const curl = index
          ? lerp(.22, .64, pinch) - .58 * lift : lerp(.26 + .07 * i, .60 + .17 * i, pinch) + .04 * breath;
        const mid = index ? lerp(.26, .86, pinch) - .62 * lift : lerp(.34 + .05 * i, .92 + .08 * i, pinch);
        const end = index ? lerp(.16, .44, pinch) - .30 * lift : lerp(.20, .50, pinch);
        const splay = (bx + .001) * lerp(3.4, 1.2, pinch);
        let a = 0, py = by, pz = 0, px = bx;
        place(joints[0], bx * .94, by - .020, 0);
        place(joints[1], px, py, pz);
        [curl, mid, end].forEach((flex, k) => {
          a += flex;
          px += bones[k] * splay * cos(a) + (index && k === 2 ? roll * .007 : 0);
          py += bones[k] * cos(a);
          pz += bones[k] * sin(a);
          place(joints[k + 2], px, py, pz);
        });
        if (index) tipA.copy(joints[4]);
        place(joints[5], px, py + .005 * cos(a), pz + .005 * sin(a));
        face.copy(y).multiplyScalar(-sin(a * .5)).addScaledVector(z, cos(a * .5));
      });
      for (let i = 0; i < 5; i++) {
        const o = THUMB_OPEN[i], c = THUMB_PINCH[i], k = i / 4;
        place(thumb.joints[i], lerp(o[0], c[0], pinch) - roll * .009 * k * k, lerp(o[1], c[1], pinch), lerp(o[2], c[2], pinch));
      }
      thumb.face.copy(z).addScaledVector(x, -.8 * side).normalize();
      tipB.copy(thumb.joints[3]);
      // The finger leaves on a phrase and the sun rests on the thumb until it returns.
      place(this.grip, .030 + roll * .002, .1005, .0765);
      this.grip.lerp(tipA.add(tipB).multiplyScalar(.5), .35 * (1 - lift) * pinch);
    },
  };
}

const TIE = new Vector3(0, .098, -.104);

/** Hair drawn straight back from a high forehead and gathered at the nape. */
function sweptHair(pen: Engraving, bust: ReturnType<typeof sculpt>) {
  const { skull, height } = bust;
  const hairline = (a: number) => {
    const arc = Math.abs(a);
    return 92 + 126 * limit((cos(a) + .24) / 1.12) + 44 * bell((arc - 1.52) / .36) + 17 * bell((arc - .72) / .26)
      - 9 * bell((arc - 1.17) / .12) + 1.6 * sin(9 * a);
  };
  const crown = (a: number, v: number, lift: number): Point => {
    const h = hairline(a), theta = v * pi * .5, y = h + (height - h) * sin(theta);
    const [x, , z] = skull(a, y);
    const r = (1.2 + 4.2 * (1 - (1 - v) ** 5) + lift) * cos(theta);
    return [x + r * sin(a), y + (4.5 * v + lift) * sin(theta), z + r * cos(a) - 3 * v];
  };
  pen.patch(Hair, 96, 14, (u, v) => crown((u * 2 - 1) * pi, v, .5 * sin(37 * u * 2 * pi)), 104, true);
  // Combed locks. Every root sits on the hairline and every end runs into the tie.
  for (const s of [-1, 1]) for (let i = 0; i < 25; i++) {
    const t = i / 24, a = s * (.03 + 1.62 * t), low = t * t;
    const [rx, ry, rz] = crown(a, .015, 1.5);
    const jig = sin(i * 12.9 + s) * 2.4, swell = 2.5 * sin(pi * limit(1.25 * t)) + 2;
    const side = s * lerp(9, 76, limit(t * 1.35) ** .8), high = lerp(247, 150, low) + jig * .6;
    const path: Point[] = [
      [rx, ry, rz],
      [lerp(rx, side, .42) + s * swell * .35, lerp(ry, high, .66) + swell * .8, lerp(rz, 8, .36)],
      [side + s * swell * .4, high + swell * .35, lerp(4, -22, t)],
      [side * lerp(.95, .90, t), lerp(224, 136, low) + jig, lerp(-86, -72, t)],
      [side * .48, lerp(158, 112, t), lerp(-134, -112, t)],
      [s * 5 * (1 - t), 99 + 4 * (1 - t), -129],
    ];
    pen.stroke(Hair, path, 4.9 + 1.0 * sin(i * 4.1), 3.4, .30, [s * t, 1 - .6 * t, .4], 9, 20);
    if (i % 2 === 0) {
      const wisp = path.map(([x, y, z], k): Point => [x + s * 1.7 * t + .8 * sin(k + i), y + 2.6 * (1 - t) + 1.1, z + 1.2]);
      pen.stroke(Hair, wisp, 1.15, 1.35, .5, [s * t, 1, .3], 2, 20);
    }
  }
  // The tie: three close turns of cord.
  for (let k = 0; k < 3; k++) pen.stroke(Shade, Array.from({ length: 13 }, (_, i): Point => {
    const a = i / 12 * 2 * pi;
    return [15 * cos(a), 96 + 14 * sin(a), -128 - 4 * k];
  }), 3, 3, .05, [0, 0, 1], 2, 30);
  // A mature face: a fine line at the eye, a strong brow.
  for (const s of [-1, 1]) {
    const on = (x: number, y: number): Point => bust.surface(s * x, y, .35);
    pen.stroke(Shade, [on(50, 131), on(56, 128), on(61, 124)], .38, .3, .6, [0, 0, 1], 1, 10);
    for (let i = 0; i < 9; i++) {
      const t = i / 8, x = 15 + 36 * t, y = 147.5 + 5.4 * sin(pi * (.18 + .66 * t)) - 2.4 * t;
      pen.stroke(Hair, [bust.surface(s * x, y - 1.6, .7), bust.surface(s * (x + 4), y + .5, 1.7), bust.surface(s * (x + 9), y + .9, .8)],
        1.05, .95, .6, [0, 0, 1], 1, 8);
    }
  }
}

/** The ponytail: loose filaments around a travelling core, long enough to show the wind. */
function ponytail(figure: Group, m: Finish, dim: IUniform<number>) {
  const count = 84, steps = 20, sides = 4, ring = steps + 1;
  const xyz = new BufferAttribute(new Float32Array(count * ring * sides * 3), 3).setUsage(DynamicDrawUsage);
  const nrm = new BufferAttribute(new Float32Array(count * ring * sides * 3), 3).setUsage(DynamicDrawUsage);
  const info: number[] = [], index: number[] = [];
  const noise = (n: number) => { const q = Math.sin(n * 127.1) * 43758.5453; return q - Math.floor(q); };
  const strands = Array.from({ length: count }, (_, i) => {
    const core = i < 22;
    return { a: noise(i + 1) * 2 * pi, r: Math.sqrt(noise(i + 71)) * (core ? .6 : 1), phase: noise(i + 31) * 2 - 1,
      length: (core ? .74 : .70) + .42 * noise(i + 11), width: core ? .0066 : .0014 + .0014 * noise(i + 5), stray: i % 9 === 8 ? 1 : 0 };
  });
  for (let s = 0; s < count; s++) for (let j = 0; j < ring; j++) for (let k = 0; k < sides; k++) {
    info.push(j / steps, noise(s + 3), s < 22 ? 0 : 1);
    if (j === steps) continue;
    const a = (s * ring + j) * sides + k, b = (s * ring + j) * sides + (k + 1) % sides;
    index.push(a, b, b + sides, a, b + sides, a + sides);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', xyz);
  geo.setAttribute('normal', nrm);
  geo.setAttribute('info', new Float32BufferAttribute(info, 3));
  geo.setIndex(index);
  const mesh = new Mesh(geo, new ShaderMaterial({
    uniforms: { top: m.shared.top, toRig: m.shared.toRig, dusk: m.shared.dusk, clock: m.shared.clock, dim },
    vertexShader: `
      uniform mat4 toRig;
      attribute vec3 info;
      varying vec3 n, eye, tag;
      varying float level;
      void main() {
        vec4 p = modelViewMatrix * vec4(position,1.);
        level = (toRig * modelMatrix * vec4(position,1.)).y;
        n = normalMatrix * normal; eye = -p.xyz; tag = info;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float top, dusk, clock, dim;
      varying vec3 n, eye, tag;
      varying float level;
      void main() {
        if (level > top) discard;
        vec3 N = normalize(n);
        float facing = clamp(dot(N,normalize(eye)),0.,1.);
        float key = max(0.,dot(N,normalize(vec3(-.45,.84,.3))));
        float band = pow(.5+.5*sin(tag.x*9. - clock*.9 + tag.y*2.6), 3.);
        vec3 c = vec3(.055,.018,.004) + vec3(1.,.47,.12)*(.04 + .26*key*key + .24*pow(1.-facing,2.4));
        c += vec3(1.,.72,.34)*tag.z*(.10 + .42*key*key + .55*band)*(.45+.55*tag.y);
        c *= 1. - .30*tag.x*(1.-tag.z);
        gl_FragColor = vec4(c*dim*(1.-.12*dusk),1.);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  figure.add(mesh);
  const p = new Vector3(), q = new Vector3(), dir = new Vector3(), across = new Vector3(), over = new Vector3();
  const point = (out: Vector3, root: Vector3, exit: Vector3, s: typeof strands[number], u: number, t: number, stream: number) => {
    const L = .50 * s.length, drop = 1 - stream;
    const wave = sin(4.4 * u - 2.1 * t + .5 * s.phase), ripple = sin(8.3 * u - 3.1 * t + 3 * s.phase);
    const grow = u * u * (3 - 2 * u), wide = .013 + .037 * sin(pi * Math.min(1, .72 * u)) * (.55 + .45 * stream);
    out.copy(root).addScaledVector(exit, .055 * u * (1 - u) * 2);
    out.y += -L * u * (.94 * drop + .10) + .030 * sin(pi * u) * stream + (.036 * wave + .014 * ripple * s.r) * grow * (.35 + .65 * stream)
      + sin(s.a) * s.r * wide * (1 + .5 * s.stray * u);
    out.z += -L * u * (.10 + .86 * stream) - .05 * drop * sin(pi * u * .8);
    out.x += cos(s.a) * s.r * wide * (1 + .5 * s.stray * u) + .018 * sin(3.6 * u - 1.4 * t + s.phase) * grow;
  };
  return (root: Vector3, exit: Vector3, t: number, stream: number) => {
    let n = 0;
    for (const s of strands) for (let j = 0; j <= steps; j++) {
      const u = j / steps;
      point(p, root, exit, s, u, t, stream);
      point(q, root, exit, s, u + .02, t, stream);
      dir.subVectors(q, p).normalize();
      across.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
      over.crossVectors(dir, across);
      const r = s.width * (.10 + .90 * sin(pi * Math.min(.985, .16 + .84 * u)) ** .7);
      for (let k = 0; k < sides; k++, n++) {
        const a = k / sides * 2 * pi, x = cos(a), y = sin(a);
        const nx = across.x * x + over.x * y, ny = across.y * x + over.y * y, nz = across.z * x + over.z * y;
        xyz.setXYZ(n, p.x + nx * r, p.y + ny * r, p.z + nz * r);
        nrm.setXYZ(n, nx, ny, nz);
      }
    }
    xyz.needsUpdate = nrm.needsUpdate = true;
  };
}

// ---------------------------------------------------------------- orbits

const ORBITS = [
  { long: .505, wide: .262, y: .335, pitch: .27, roll: .20, start: 3.75, rate: 1 },
  { long: .470, wide: .285, y: .245, pitch: .13, roll: -.24, start: 5.35, rate: -.82 },
  { long: .490, wide: .240, y: .130, pitch: .33, roll: .03, start: 4.40, rate: .68 },
];

function trails(wake: Group) {
  const geo = new TorusGeometry(1, .0046, 5, 144).rotateX(pi / 2).scale(1, .48, 1);
  return ORBITS.map(() => {
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { head: { value: 0 }, way: { value: 1 }, drawn: { value: 1 }, level: { value: 1 }, dusk: { value: 0 },
        tint: { value: new Color(TONE.light) }, pulse: { value: 0 }, front: { value: 0 }, mint: { value: new Color(TONE.mint) } },
      vertexShader: `
        varying vec3 at;
        void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `
        varying vec3 at;
        uniform float head, way, drawn, level, dusk, pulse, front;
        uniform vec3 tint, mint;
        void main() {
          float a = atan(at.z,at.x);
          float lag = fract(way*(head-a)/3.14159265);
          if (lag > drawn) discard;
          float tail = exp(-3.6*lag);
          float turn = fract((front-a)/6.2831853);
          float beam = pulse*(.35 + .9*exp(-5.*turn));
          vec3 day = tint*vec3(.80,.60,.42);
          vec3 c = mix(day, tint, .35+.65*dusk) + vec3(.5,.42,.28)*tail;
          c = mix(c, mint*1.15, clamp(beam,0.,1.));
          gl_FragColor = vec4(c, clamp((.46 + .54*tail + .5*beam)*level,0.,1.));
          #include <colorspace_fragment>
        }`,
    });
    const path = new Mesh(geo, material);
    path.matrixAutoUpdate = false;
    path.frustumCulled = false;
    wake.add(path);
    return { path, uniforms: material.uniforms };
  });
}

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group(), head = new Group(), wake = new Group();
  root.add(figure, wake);
  // The full push-off, heel to sun, spans just under 1.2 m.
  figure.scale.setScalar(.975);
  figure.add(torso, head);
  head.name = 'portrait-focus';
  head.userData.eyeHeight = 0.078;
  head.rotation.order = 'YXZ';

  const m = projection('slice', .0135);
  const wool = weaver(m), { shared } = wool;
  tailor(torso, wool);

  const sleeveRows = [[-.20, .004], [-.17, .034], [-.06, .058], [.14, .069], [.5, .067], [.85, .063], [1.0, .063], [1.25, .064],
    [1.55, .067], [1.80, .071], [1.83, .069], [1.80, .063], [1.55, .057], [1.2, .050]];
  const legRows = [[-.12, .020], [-.05, .066], [.10, .088], [.40, .087], [.75, .074], [1.0, .069], [1.25, .068], [1.6, .061],
    [1.90, .053], [1.92, .051], [1.90, .047], [1.75, .044]];
  const sleeves = [-1, 1].map(() => limb(figure, wool, sleeveRows, 24, .020, .55));
  const legs = [-1, 1].map(() => limb(figure, wool, legRows, 22, .004, .35));
  const shoes = [-1, 1].map(side => shoe(figure, wool, side));

  const flesh = new Flesh();
  const hands = [hand(flesh, 1), hand(flesh, -1)];
  const neck = flesh.part([[.060, .054], [.054, .053], [.050, .052], [.047, .050], [.040, .044]], 32, 4, 7);
  figure.add(flesh.mesh(amberSkin(wool, false)));

  const pen = new Engraving();
  sweptHair(pen, sculpt('ephemeris', pen));
  pen.mount(head, m, 0, false);
  (head.children[0] as Mesh).material = amberSkin(wool, true);
  head.scale.setScalar(.985);
  const tail = ponytail(figure, m, shared.dim);

  const paths = trails(wake);
  const suns = ORBITS.map((_, i) => [light(.0135 - .001 * i, 0xffb452), light(.0095, 0xffb452)]);
  wake.add(...suns.flat());
  const held = light(.0125, 0xffb452);
  figure.add(held);

  const project = () => { m.shared.toRig.value.copy(root.matrixWorld).invert(); };
  root.traverse(node => {
    if (node instanceof Mesh && node.material instanceof ShaderMaterial) node.onBeforeRender = project;
  });

  // Scratch space. Nothing below allocates vectors per frame.
  const now = { ...structuredClone(POSES.idle) };
  const v = Object.fromEntries(VECTORS.map(k => [k, new Vector3()])) as Record<typeof VECTORS[number], Vector3>;
  const axis = new Vector3(), pole = new Vector3(), exit = new Vector3(), tie = new Vector3(), at = new Vector3();
  const ankle = [new Vector3(), new Vector3()], pitch = [0, 0];
  const quat = new Quaternion(), euler = new Euler(), size = new Vector3(), spin = new Matrix4(), orbit = new Matrix4();
  const goldTint = new Color(0xffa93f), amber = new Color(TONE.amber), mint = new Color(TONE.mint), sunTint = new Color();
  const skinGold = m.shared.gold.value.clone(), skinBody = m.shared.body.value.clone();
  let walk = 0, speed = 0, heading = 0, drift = 0, since = 9, previous: Mood = 'idle';

  /** Two bones between fixed ends. Writes the joint and the hinge the cloth sweeps around. */
  function solve(joint: { a: Vector3; b: Vector3; c: Vector3; hinge: Vector3 }, l1: number, l2: number) {
    axis.subVectors(joint.c, joint.a);
    const span = Math.min(axis.length(), (l1 + l2) * .998);
    axis.normalize();
    joint.c.copy(joint.a).addScaledVector(axis, span);
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const along = (l1 * l1 - l2 * l2 + span * span) / (2 * span);
    joint.b.copy(joint.a).addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
    joint.hinge.crossVectors(axis, pole).normalize();
  }

  return {
    root,
    update(f) {
      const w = f.weight, live = !f.reduced, t = live ? f.time : 0;
      const wait = w['needs-you'], think = w.thinking, away = w.unbound, talk = w.speaking;
      const voice = live ? f.voice : .5 * talk, beat = live ? f.beat : 0;
      const present = smoothstep(f.presence, 0, 1);
      if (previous !== f.mood) since = 0;
      previous = f.mood;
      since = live ? since + f.dt : .5;

      for (const k of SCALARS) {
        now[k] = 0;
        for (const mood of MOODS) now[k] += w[mood] * POSES[mood][k];
      }
      for (const k of VECTORS) {
        v[k].set(0, 0, 0);
        for (const mood of MOODS) {
          const [x, y, z] = POSES[mood][k];
          v[k].x += w[mood] * x; v[k].y += w[mood] * y; v[k].z += w[mood] * z;
        }
      }

      // Travel opens the stride and swings him onto the line of motion.
      const pace = live ? Math.hypot(f.travel.x, f.travel.z) : 0, moving = Math.min(1, pace * 1.6);
      speed = f.dt > 0 ? damp(speed, moving, 7, f.dt) : moving;
      if (pace > .02) heading = f.dt > 0 ? damp(heading, Math.atan2(f.travel.x, f.travel.z), 9, f.dt) : Math.atan2(f.travel.x, f.travel.z);
      const rest = Math.round(walk / (2 * pi)) * 2 * pi;
      walk = !live ? 0 : speed > .08 ? walk + f.dt * (3.2 + 4.4 * speed) * Math.min(1, speed * 3) : damp(walk, rest, 5, f.dt);
      const breath = sin(t * 1.5), glide = sin(t * .75) * (1 - speed);
      const turn = lerp(now.turn, heading, speed);
      const lean = lerp(now.lean, .34, speed) + .012 * breath + .16 * (1 - present);
      const stream = Math.min(1, now.stream + .75 * speed);
      const lead = lerp(now.lead, .33, speed), rear = lerp(now.rear, -.42, speed);
      figure.rotation.y = turn;
      figure.visible = present > .012;
      wake.rotation.y = turn - away * (now.turn - POSES.idle.turn);

      // Feet first. The hips then drop as far as the longer leg needs.
      const middle = (lead + rear) / 2, reach = (lead - rear) / 2;
      let hipY = lerp(now.hipY, .75, speed) + .008 * breath + .012 * glide - .05 * (1 - present) + .035 * w.approved * beat;
      const hipZ = now.hipZ * (1 - speed) + .012 * glide;
      for (let i = 0; i < 2; i++) {
        // Index 0 is his right side, which trails at rest.
        const s = i ? 1 : -1, c = cos(walk) * s, swing = Math.max(0, -sin(walk) * s);
        const z = middle + reach * c;
        const heel = 1.02 * smoothstep(hipZ - z, .10, .50) * (1 - .35 * swing);
        pitch[i] = heel;
        ankle[i].set(s * .072, .079 * cos(heel) + .092 * sin(heel) + .075 * swing * Math.max(speed, .2), z);
        const dz = z - hipZ, limitY = Math.sqrt(Math.max(.05, ((THIGH + SHIN) * .985) ** 2 - dz * dz - .0004));
        hipY = Math.min(hipY, ankle[i].y + limitY + .012);
      }
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1, leg = legs[i];
        leg.a.set(s * .076, hipY - .012, hipZ);
        leg.c.copy(ankle[i]);
        pole.set(s * .10, .06, 1);
        solve(leg, THIGH, SHIN);
        const { group, toe } = shoes[i];
        group.position.copy(ankle[i]);
        group.rotation.set(pitch[i], s * .07, 0);
        toe.value = pitch[i];
      }

      torso.position.set(0, hipY, hipZ);
      const twist = now.twist * (1 - speed) + .08 * sin(walk) * speed + .02 * glide;
      torso.rotation.set(lean, twist, .012 * breath, 'XYZ');
      torso.updateMatrix();

      // Arms. The sun stays level while the body works underneath it: he is carrying something precious.
      const offerSway = .010 * sin(t * .9), phrase = talk * voice;
      v.right.x += .008 * sin(t * .6) - .012 * think * sin(t * 1.3);
      v.right.y += offerSway + .045 * phrase + .05 * w.approved * beat - .10 * (1 - present);
      v.right.z -= .02 * phrase;
      if (speed > 0) v.right.lerp(at.set(-.19, 1.13, .38), speed);
      v.left.y += .012 * breath + .03 * phrase;
      v.left.z += .012 * glide;
      if (speed > 0) {
        const swing = cos(walk);
        v.left.lerp(at.set(.27, .86 + .05 * Math.abs(swing), .02 - .20 * swing), speed);
        v.leftUp.lerp(at.set(.1, -.9, -.45 * swing), speed);
      }
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1, sleeve = sleeves[i];
        const wrist = i ? v.left : v.right, fingers = i ? v.leftUp : v.rightUp, palm = i ? v.leftPalm : v.rightPalm;
        sleeve.a.set(s * .160, .420, -.004).applyMatrix4(torso.matrix);
        sleeve.c.copy(wrist);
        pole.set(s * (i ? .30 : .55), -1, i ? -.2 : -.35);
        solve(sleeve, UPPER, FORE);
        const pinch = i ? .12 + .25 * away : (1 - .92 * away) * smoothstep(present, .62, .95);
        const lift = i ? 0 : Math.min(1, 1.25 * phrase + .5 * w.approved * beat);
        const roll = i ? 0 : think * (live ? sin(t * 2.3) : .4);
        hands[i].set(sleeve.c, fingers, palm, sleeve.b, pinch, lift, roll, breath);
      }

      // The head is carried level. It turns against the room, within what a neck can do.
      const toYou = MathUtils.clamp(-turn + f.look.yaw * (.35 + .65 * now.meet), -1.28, 1.28);
      const ahead = -.10 + .05 * sin(t * .43) + .25 * f.look.yaw * (1 - away);
      head.position.set(0, .520, .010).applyMatrix4(torso.matrix);
      head.rotation.set(now.nod + .30 * lean + f.look.pitch * now.meet * .8 + .05 * think * sin(t * 1.15) - .035 * voice
        + .15 * beat * w.approved, lerp(ahead, toYou, now.meet * (1 - .55 * speed)),
      .012 * breath - .085 * w.listening + .05 * think - .03 * wait);
      head.updateMatrix();
      neck.joints[0].set(0, .455, -.014).applyMatrix4(torso.matrix);
      neck.joints[1].set(0, .500, -.012).applyMatrix4(torso.matrix);
      neck.joints[4].set(0, .098, -.004).applyMatrix4(head.matrix);
      neck.joints[3].set(0, .066, -.008).applyMatrix4(head.matrix);
      neck.joints[2].addVectors(neck.joints[1], neck.joints[3]).multiplyScalar(.5);
      neck.face.set(sin(.5 * head.rotation.y), 0, cos(.5 * head.rotation.y));
      flesh.update();
      tie.copy(TIE).applyMatrix4(head.matrix);
      exit.set(0, -.15, -1).applyQuaternion(head.quaternion);
      tail(tie, exit, t, stream * (.9 + .1 * sin(t * .8)));

      // Light. He assembles from the floor, and dims to an outline of himself as he leaves.
      const hush = 1 - .52 * away;
      m.shared.top.value = present * 1.99;
      m.shared.clock.value = t;
      m.shared.dusk.value = f.night;
      m.shared.voice.value = voice * .5;
      m.shared.gold.value.copy(skinGold).multiplyScalar(hush);
      m.shared.body.value.copy(skinBody).multiplyScalar(hush);
      shared.dim.value = hush;
      shared.stream.value = stream * (.92 + .08 * breath);
      const nodMint = w.approved * (live ? Math.max(.50, beat, Math.exp(-since * .35)) : .8);
      sunTint.copy(goldTint).lerp(amber, wait).lerp(mint, .8 * nodMint);
      shared.sunTint.value.copy(sunTint);
      shared.score.value = (1 - away) * (1 - .55 * wait) * smoothstep(present, .55, 1);

      // Held sun.
      const hold = smoothstep(present, .60, .85) * (1 - away);
      held.position.copy(hands[0].grip);
      held.scale.setScalar(Math.max(1e-5, hold * (.0122 + .0095 * wait * (1 + .16 * sin(t * 2.4)) + .003 * phrase)));
      held.signal(wait, nodMint);
      held.visible = hold > .01;
      figure.updateMatrix();
      wake.updateMatrix();
      shared.suns.value[6].copy(held.position).applyMatrix4(figure.matrix);
      if (!held.visible) shared.suns.value[6].y = -9;
      spin.copy(wake.matrix).invert();
      at.copy(shared.suns.value[6]).applyMatrix4(spin);

      const rate = .55 * w.idle + .13 * w.listening + .42 * think + (.35 + 2.4 * voice) * talk + .05 * wait
        + (.6 + 1.5 * beat) * w.approved + 1.1 * speed;
      if (live) drift += f.dt * rate;
      const align = Math.max(think, .55 * w.approved);
      const draw = smoothstep(f.presence, .45, 1);
      for (let i = 0; i < 3; i++) {
        const o = ORBITS[i], { path, uniforms } = paths[i];
        const roll = lerp(o.roll + .035 * sin(t * .4 + i * 2), .06, align), tilt = lerp(o.pitch + .025 * sin(t * .33 + i), .20, align);
        const y = lerp(o.y, .245, think);
        const shrink = 1 - .085 * i * align;
        const cz = lerp(-.065, -.02, align);
        euler.set(tilt, 0, roll);
        quat.setFromEuler(euler);
        path.matrix.compose(axis.set(0, lerp(hipY, .80, away) + y, cz), quat, size.set(o.wide * shrink, 1, o.long * shrink));
        path.matrixWorldNeedsUpdate = true;
        orbit.multiplyMatrices(wake.matrix, path.matrix).invert();
        shared.orbit.value[i].copy(orbit);
        const way = Math.sign(o.rate), theta = o.start + drift * o.rate + (i === 0 ? .9 * phrase : 0);
        shared.heads.value.setComponent(i, theta);
        uniforms.head.value = theta;
        uniforms.way.value = way;
        uniforms.drawn.value = Math.max(.001, draw * 1.001);
        uniforms.dusk.value = f.night;
        uniforms.level.value = draw * (1 - .62 * wait) * (1 - .66 * away);
        (uniforms.tint.value as Color).copy(goldTint).lerp(amber, wait);
        uniforms.pulse.value = nodMint;
        uniforms.front.value = live ? since * 4.4 - .5 * i : 1.2;
        for (let j = 0; j < 2; j++) {
          const sun = suns[i][j], slot = shared.suns.value[i * 2 + j], a = theta + j * pi;
          sun.position.set(cos(a), 0, sin(a)).applyMatrix4(path.matrix);
          // On arrival every sun leaves from the opening hand.
          const leave = smoothstep(f.presence, .42 + .05 * (i + 3 * j), .72 + .05 * (i + 3 * j));
          sun.position.lerp(at, 1 - leave);
          const glow = smoothstep(present, .5, .7) * (1 - away) * (1 - .92 * wait);
          sun.scale.setScalar(Math.max(1e-5, glow * (j ? .0088 : .0128) * (1 + .3 * phrase * Number(i === 0) + .25 * nodMint)));
          sun.signal(wait, nodMint);
          sun.visible = glow > .01;
          slot.copy(sun.position).applyMatrix4(wake.matrix);
          if (!sun.visible || wait > .5) slot.y = -9;
        }
      }
      root.visible = f.presence > 0;
    },
  };
}
