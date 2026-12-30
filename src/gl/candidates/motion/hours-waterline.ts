import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, DoubleSide, Float32BufferAttribute,
  FrontSide, Group, LatheGeometry, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry,
  ShaderMaterial, Sprite, TubeGeometry, Vector2, Vector3, Vector4,
} from 'three';
import { glow, TONE, type Candidate, type Frame } from '../kit';
import { Engraving, Hair, type Point } from './etch';
import { bell, cos, cut, limit, pi, sin } from './form';
import type { Gesture, Instrument } from './instrument';
import { perform } from './perform';
import type { Finish } from './projection';
import { sculpt } from './sculpt';

const { smoothstep, lerp } = MathUtils;

/** The still water, in root space. It stays level while he moves around it. */
const POOL = new Vector3(-.035, 1.165, .03);
const RADIUS = .48;

/** One wave drives everything. The pool samples it in its own plane and the body samples it in
 * space, so a crest that meets his tunic carries on up the cloth, the throat and the face. */
const WAVE = /* glsl */ `
  uniform float clock, swell, think, form, mint, mintAge, wait, dusk;
  uniform vec3 pool, gold;
  uniform vec4 pulses;
  float drop(float d, float age, float speed) {
    float x = d - speed*age;
    return exp(-x*x*620.)*cos(x*92.)*smoothstep(0.,.1,age)*exp(-.85*age);
  }
  float wave(vec3 p) {
    vec3 q = p - pool;
    float d = length(q);
    float s = .74*sin(101.*d-2.7*clock)*(.45+.55*sin(17.*d-.8*clock+.7)) + .26*sin(63.*d-1.9*clock+2.);
    float a = length(q-vec3(-.29,0.,.19)), b = length(q-vec3(.29,0.,.19));
    // Two separate trains of narrow crests, so they cross as arcs and not as spots.
    float crossed = .80*(pow(.5+.5*sin(66.*a-2.5*clock),5.)*exp(-.9*a)+pow(.5+.5*sin(66.*b-2.5*clock+.6),5.)*exp(-.9*b))-.12;
    s = mix(s, crossed, think)*swell*exp(-.75*d);
    s += 1.25*(drop(d,pulses.x,.36)+drop(d,pulses.y,.36)+drop(d,pulses.z,.36)+drop(d,pulses.w,.36));
    return s;
  }
  float mintRing(float d) {
    float x = d - .29*mintAge;
    return mint*exp(-x*x*1500.)*(1.-smoothstep(1.7,2.6,mintAge));
  }
  float web(vec2 x, float t) {
    vec2 p = mod(x,6.28318)-250., i = p;
    float c = 1.;
    for (int n=0; n<4; n++) {
      float a = t*(1.-3.5/float(n+1));
      i = p+vec2(cos(a-i.x)+sin(a+i.y), sin(a-i.y)+cos(a+i.x));
      c += 1./length(vec2(p.x/(sin(i.x+a)/.005), p.y/(cos(i.y+a)/.005)));
    }
    return min(1.4,pow(abs(1.17-pow(c/4.,1.4)),8.));
  }
  float stripe(float q) {
    float fw = max(.001,fwidth(q));
    float h = abs(fract(q+.5)-.5);
    float w = sqrt(.0038+.2*fw*fw);
    return mix(.062/w*exp(-h*h/(w*w)) + .1*exp(-h*h*30.), .15, smoothstep(.3,.9,fw));
  }`;

/** He forms outwards from the waterline: first the ripples alone, then what they wrap. */
const FORM = /* glsl */ `
  float edgeOf(vec3 p) {
    float up = p.y-pool.y;
    return form*1.14 - (up>0. ? up/.72 : -up/1.2) + .02*sin(31.*p.x+2.*clock)*(1.-form);
  }
  float laceOf(float e) { return (1.-smoothstep(.02,.34,e))*(1.-smoothstep(.86,1.,form)); }`;

const water = () => ({
  pool: { value: POOL.clone() }, swell: { value: 1 }, think: { value: 0 }, form: { value: 1 },
  mint: { value: 0 }, mintAge: { value: 0 }, wait: { value: 0 }, open: { value: 1 }, still: { value: 0 },
  pulses: { value: new Vector4(9, 9, 9, 9) }, slosh: { value: new Vector2() },
  steps: { value: new Vector2() }, gaze: { value: new Vector2() },
});
type Water = ReturnType<typeof water>;

const Cloth = 0, Trouser = 1, Flesh = 2, Leather = 3, Hem = 4;

function material(kind: number, m: Finish, w: Water, skirt = false) {
  return new ShaderMaterial({
    side: kind === Cloth ? DoubleSide : FrontSide,
    defines: skirt ? { SKIRT: 1 } : {},
    uniforms: { ...m.shared, ...w, kind: { value: kind } },
    vertexShader: /* glsl */ `
      uniform mat4 toRig;
      uniform vec2 steps;
      uniform float clock;
      varying vec3 rig, viewN, eye, obj;
      vec3 drape(vec3 p) {
        // A knee moves the front panel, a trailing calf moves the back one.
        float low = clamp((.93-p.y)/.45,0.,1.);
        float side = smoothstep(-.03,.03,p.z);
        vec2 at = vec2(p.x-.095,p.x+.085)/.082;
        vec2 near = exp(-at*at);
        vec2 ahead = mix(min(steps,0.),max(steps,0.),side);
        p.z += low*low*.56*dot(near,ahead);
        p.x += low*low*.004*sin(1.4*clock+4.*p.y+2.*p.z);
        return p;
      }
      void main() {
        vec3 q = position, n = normal;
        #ifdef SKIRT
          vec3 a = normalize(cross(n,vec3(.02,1.,.01))), b = cross(n,a);
          q = drape(position);
          n = normalize(cross(drape(position+a*.004)-q, drape(position+b*.004)-q));
          if (dot(n,normal)<0.) n = -n;
        #endif
        vec4 p = modelViewMatrix*vec4(q,1.);
        rig = (toRig*modelMatrix*vec4(q,1.)).xyz;
        obj = position;
        viewN = normalMatrix*n;
        eye = -p.xyz;
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: WAVE + FORM + /* glsl */ `
      uniform float kind, voice;
      varying vec3 rig, viewN, eye, obj;
      void main() {
        float reach = edgeOf(rig);
        if (reach < 0.) discard;
        float lace = laceOf(reach);
        vec3 n = normalize(viewN), v = normalize(eye);
        if (!gl_FrontFacing) n = -n;
        float facing = clamp(dot(n,v),0.,1.);
        float rim = pow(1.-facing,3.4), soft = pow(1.-facing,1.3);
        float key = max(0.,dot(n,normalize(vec3(-.62,.55,.56))));
        float back = max(0.,dot(n,normalize(vec3(.86,.36,-.12))));
        vec3 h3 = normalize(normalize(vec3(-.62,.55,.56))+v);
        float satin = pow(max(0.,dot(n,h3)),16.);

        float up = rig.y-pool.y, d = length(rig-pool);
        float echo = up>0. ? 1. : .5*exp(4.*up);
        float s = wave(rig)*echo;
        // The crest moves the woven contour as well as lighting it.
        float pitch = kind==2. ? .0062 : .0102;
        float level = rig.y + .07*obj.z*step(kind,1.5) + .0105*s + .0012*sin(31.*obj.x+9.*rig.y);
        float line = stripe(level/pitch);
        if (line < .16*lace) discard;
        float crest = smoothstep(.07,.58,s);
        vec3 light = mix(gold,vec3(1.,.49,.10),.8);
        vec3 c;
        if (kind < 1.5) {
          float worn = kind > .5 ? .72 : 1.;
          float weave = .93+.07*sin(rig.y*2600.)*(1.-smoothstep(.6,2.2,fwidth(rig.y*2600.)));
          c = vec3(.0036,.0056,.0155)*(.28+2.5*key*key*key+.7*back)*weave;
          c += vec3(.055,.030,.013)*satin + vec3(.008,.011,.030)*soft*.55;
          c += light*line*(.045+.13*key*key+.10*back+.34*rim+1.35*crest)*worn;
          c += light*crest*.06*exp(-1.6*max(0.,up));
          c += light*(.72*rim+.018*soft)*worn;
          // Two crossing trains leave a moving figure on the collar.
          float yoke = think*smoothstep(1.33,1.45,rig.y)*step(kind,.5);
          float cross1 = stripe((rig.y+.52*rig.x)/.021-.42*clock), cross2 = stripe((rig.y-.52*rig.x)/.021-.42*clock);
          c += light*yoke*(.13*(cross1+cross2)+1.25*cross1*cross2);
        } else if (kind < 2.5) {
          c = vec3(.40,.172,.048)*(.13+.92*key+.22*back) + vec3(.33,.19,.08)*satin*.35;
          c += light*line*(.15+.34*key+.18*back+.35*crest) + light*(.86*rim+.06*soft);
        } else if (kind < 3.5) {
          c = vec3(.030,.015,.0085)*(.55+1.9*key) + vec3(.58,.34,.15)*(satin*.42+pow(back,9.)*.3);
          c += light*.42*rim;
        } else c = light*(.62+.5*key+.45*crest);

        // Gold thrown off the water, broken up by its own surface.
        float near = exp(-7.5*abs(up));
        float angle = atan(rig.x,rig.z);
        float caustic = web(vec2(angle*3.,rig.y*17.+.3*s), 40.+.55*clock*(.25+.75*swell));
        c += light*near*caustic*(kind<1.5?.42:.2)*(.35+.65*swell)*step(kind,2.5);
        c += light*.55*exp(-up*up*110000.)*smoothstep(.2,.5,form);
        c += light*voice*.10*exp(-5.*abs(up-.2));
        c += vec3(.16,.95,.6)*mintRing(d)*echo*echo*(.18+.95*line);
        c *= gl_FrontFacing ? 1. : .42;
        c += light*lace*line*.9;
        c += vec3(1.,.8,.5)*exp(-reach*reach*900.)*(1.-smoothstep(.9,1.,form));
        c += dusk*light*line*.045*step(kind,2.5);
        gl_FragColor = vec4(c+vec3(.0025,.003,.007),1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** The head keeps the sculptor's relief and takes the same wave through the skin and hair. */
function likeness(material: ShaderMaterial, w: Water) {
  Object.assign(material.uniforms, w);
  material.vertexShader = /* glsl */ `
    uniform mat4 toRig;
    attribute vec3 pattern;
    attribute float exposure;
    varying vec2 grainUV, code;
    varying vec3 local, normalV, eye, rig;
    varying float sky;
    void main() {
      vec4 p = modelViewMatrix*vec4(position,1.);
      local = position*1000.;
      rig = (toRig*modelMatrix*vec4(position,1.)).xyz;
      grainUV = uv; code = pattern.xy; sky = exposure;
      normalV = normalMatrix*normal;
      eye = -p.xyz;
      gl_Position = projectionMatrix*p;
    }`;
  material.fragmentShader = WAVE + FORM + /* glsl */ `
    uniform vec2 gaze;
    uniform float voice;
    varying vec2 grainUV, code;
    varying vec3 local, normalV, eye, rig;
    varying float sky;
    void main() {
      float reach = edgeOf(rig);
      if (reach < 0.) discard;
      float lace = laceOf(reach);
      vec3 p = local, n = normalize(normalV), v = normalize(eye);
      if (dot(n,v) < 0.) n = -n;
      float kind = code.x;
      float facing = clamp(dot(n,v),0.,1.);
      float rim = pow(1.-facing,3.2), soft = pow(1.-facing,1.2);
      vec3 sun = normalize(vec3(-.58,.52,.63));
      float wrap = clamp((dot(n,sun)+.22)/1.22,0.,1.);
      float key = wrap*wrap;
      float back = max(0.,dot(n,normalize(vec3(.86,.3,-.05))));
      float satin = pow(max(0.,dot(n,normalize(sun+v))),22.);
      float open = .42+.58*smoothstep(.2,.95,sky);
      float s = wave(rig), crest = smoothstep(.05,.42,s);
      float line = stripe((p.y+.10*p.z+4.2*s+.8*sin(p.x*.05))/5.6);
      if (line < .16*lace) discard;
      vec3 light = mix(gold,vec3(1.,.49,.10),.8);
      vec2 socket = vec2(abs(p.x)-31.,p.y-133.)/vec2(19.,10.);
      vec2 mouth = vec2(p.x,p.y-68.)/vec2(22.,8.);
      float quiet = max(exp(-dot(socket,socket)),.8*exp(-dot(mouth,mouth)))*smoothstep(35.,62.,p.z);
      vec3 c = vec3(.47,.212,.066)*(.10+1.02*key+.20*back)*open;
      c = mix(c, c*vec3(.92,.66,.56), .8*exp(-dot(mouth*1.25,mouth*1.25))*smoothstep(50.,70.,p.z));
      c += vec3(.5,.3,.13)*satin*.17;
      c += light*line*(.10+.36*key+.18*back+.62*crest)*(1.-.72*quiet)*open;
      c += light*(.80*rim+.045*soft)*(.35+.65*open);
      if (kind > .5 && kind < 1.5) {
        float u = grainUV.x*code.y, t = grainUV.y;
        float path = u+.5*sin(5.*t+.31*u)+.22*sin(11.*t-.8*u);
        float fibre = stripe(path)+.5*stripe(2.3*path+.4*sin(6.*t));
        float gloss = pow(max(0.,dot(n,normalize(vec3(-.42,.83,.36)))),5.);
        float band = .55+.45*sin(9.*t+.7*sin(.6*u)+2.4*s);
        c = vec3(.36,.295,.24)*(.05+.95*key+.55*gloss*band+.25*back)*open*open;
        c += vec3(1.,.83,.62)*fibre*(.02+.26*key+.95*gloss*band+.24*back)*open;
        c += light*(.95*rim+.22*crest*fibre+.05*soft);
      }
      if (kind > 2.5 && kind < 3.5) c = vec3(.105,.040,.014)*(.35+.8*key)+light*.12*rim;
      if (kind > 5.5) {
        // Brown eyes under a relaxed lid, soft at the corners and lit from the water.
        float side = p.x < 0. ? -1. : 1.;
        vec2 e = vec2((grainUV.x-.5)*side, (grainUV.y-.53)*.235) - gaze*vec2(.10,.03);
        float r = length(e), aa = fwidth(r)+.012;
        float iris = 1.-smoothstep(.150-aa,.150+aa,r), pupil = 1.-smoothstep(.058-aa,.058+aa,r);
        float corner = smoothstep(0.,.2,grainUV.x)*smoothstep(1.,.8,grainUV.x);
        float shade = smoothstep(1.02,.62,grainUV.y);
        c = vec3(.42,.285,.165)*(.25+.75*key)*mix(.35,1.,corner)*mix(.3,1.,shade);
        vec3 brown = mix(vec3(.052,.019,.007),vec3(.24,.105,.028),smoothstep(.05,.14,r)*(.55-e.y*4.));
        c = mix(c,brown,iris)*(1.-.88*pupil);
        vec2 spark = e-vec2(-.045,.034);
        c += vec3(1.,.84,.6)*exp(-dot(spark,spark)*2600.)*.95;
      }
      c += light*voice*.05*exp(-dot(mouth,mouth)*.3);
      c += vec3(.16,.95,.6)*mintRing(length(rig-pool))*(.12+.7*line);
      c += light*lace*line*.9 + vec3(1.,.8,.5)*exp(-reach*reach*900.)*(1.-smoothstep(.9,1.,form));
      gl_FragColor = vec4(c*(1.+.10*dusk),1.);
      #include <colorspace_fragment>
    }`;
  material.needsUpdate = true;
}

/** Swept-back silver hair, combed on a pole-to-pole grid with the poles above the ears. Each
 * line of constant beta runs from the hairline, over the crown, to the nape. */
function hair(pen: Engraving, bust: ReturnType<typeof sculpt>) {
  const COLS = 28, ROWS = 32, from = -.6, to = 3.9, limitB = 1.34;
  const centre: Point = [0, 121, -5];
  const direction = (b: number, f: number): Point => [sin(b), cos(b) * sin(f), cos(b) * cos(f)];
  const table = new Float32Array((COLS + 1) * (ROWS + 1));
  for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
    const [x, y, z] = direction((i / COLS * 2 - 1) * limitB, lerp(from, to, j / ROWS));
    let near = 40, far = 170;
    for (let k = 0; k < 10; k++) {
      const r = (near + far) / 2, px = r * x, py = centre[1] + r * y, pz = centre[2] + r * z;
      let inside = py < bust.height && py > 30;
      if (inside) {
        const width = bust.skull(pi / 2, py)[0];
        if (Math.abs(px) >= width) inside = false;
        else {
          const a = Math.asin(px / width);
          inside = z > 0 ? pz < bust.skull(a, py)[2] : pz > bust.skull(pi - a, py)[2];
        }
      }
      if (inside) near = r; else far = r;
    }
    table[j * (COLS + 1) + i] = near;
  }
  const scalp = (b: number, f: number) => {
    const x = limit((b / limitB + 1) / 2) * COLS, y = limit((f - from) / (to - from)) * ROWS;
    const i = Math.min(COLS - 1, Math.floor(x)), j = Math.min(ROWS - 1, Math.floor(y));
    const u = x - i, v = y - j, k = j * (COLS + 1) + i;
    return lerp(lerp(table[k]!, table[k + 1]!, u), lerp(table[k + COLS + 1]!, table[k + COLS + 2]!, u), v);
  };
  const start = (b: number) => {
    const a = Math.abs(b);
    return .93 + .13 * bell((a - .66) / .22) - 1.12 * smoothstep(a, .90, 1.24) + .02 * sin(9 * b + 1);
  };
  const finish = (b: number) => 3.52 + .12 * bell((Math.abs(b) - .6) / .3) - .1 * smoothstep(Math.abs(b), 1, 1.28);
  /** Depth of the hair above the scalp: a lifted front, full crown and a close nape. */
  const body = (b: number, t: number) => {
    const top = cos(b) ** .7;
    return (2 + 4 * top * top) * limit(t * 9) ** .55 + 12 * top * top * bell((t - .19) / .15)
      + 2.4 * top * top * bell((t - .46) / .24) - 3.4 * smoothstep(t, .72, 1);
  };
  const at = (side: number, t: number, lift = 0): Point => {
    // Everything is combed up from the brow and across, then falls back in one long wave.
    const b = side + (.36 * sin(pi * t ** .8) + .09 * sin(3 * pi * t)) * cos(side) ** 2.6;
    const f = lerp(start(b), finish(b), t), d = direction(b, f);
    const wave = 2.6 * sin(11 * t + 2.6 * b + .7) * sin(pi * t) * cos(b);
    const r = scalp(b, f) + body(b, t) + wave + lift;
    return [centre[0] + r * d[0], centre[1] + r * d[1], centre[2] + r * d[2]];
  };
  pen.patch(Hair, 84, 38, (u, v) => {
    const b = (2 * u - 1) * 1.26;
    const comb = 1.25 * sin(38 * b + 5 * sin(4 * v + b)) * sin(pi * v) ** .5;
    return at(b, v, comb * cos(b) - 4 * smoothstep(Math.abs(b), 1.17, 1.26));
  }, 150);
  const noise = (i: number) => { const n = sin(i * 91.7 + 3.1) * 4375.5; return n - Math.floor(n); };
  // Full locks with an S-curve. They overlap towards one side, away from the parting.
  for (let i = 0; i < 48; i++) {
    const k = i / 47, b = lerp(-1.1, 1.1, k), r = noise(i);
    const t0 = .004 + .22 * noise(i + 60) * (i % 3 ? 0 : 1), t1 = .68 + .31 * noise(i + 20);
    const lock = Array.from({ length: 10 }, (_, j): Point => {
      const t = j / 9, drift = (.13 * sin(5.4 * t + 4 * r) * sin(pi * t) + .10 * t) * cos(b) ** 2.4;
      return at(MathUtils.clamp(b + drift, -1.2, 1.2), lerp(t0, t1, t), (.4 + 2.5 * r * cos(b)) * sin(pi * t) ** .5);
    });
    pen.stroke(Hair, lock, 2.3 + 2.2 * r * cos(b), 1.1 + 1.2 * r, .42, [sin(b), .4, cos(b)], 7, 21);
  }
  // Single silver hairs that have lifted out of the comb.
  for (let i = 0; i < 46; i++) {
    const r = noise(i + 9), b = lerp(-1.05, 1.05, noise(i + 33)), t0 = .6 * noise(i + 71), span = .26 + .3 * r;
    const wisp = Array.from({ length: 7 }, (_, j): Point => {
      const t = j / 6;
      return at(b + .22 * (r - .5) * t, Math.min(.99, t0 + span * t), 1.8 + (3 + 6 * r) * sin(pi * t * .8) * (.4 + .6 * cos(b)));
    });
    pen.stroke(Hair, wisp, .42, .42, .3, [0, 1, .3], 1, 14);
  }
  // Brows, one short hair at a time, lying along the ridge in an easy arch.
  for (const s of [-1, 1]) for (let i = 0; i < 34; i++) {
    const t = i / 33, x = 14 + 35 * t, y = 148 + 5 * sin(pi * (.10 + .70 * t)) - 1.2 * t + 1.7 * (noise(i) - .5) * (1 - t);
    const h = 3.4 * (1 - .8 * t);
    pen.stroke(Hair, [bust.surface(s * x, y - h * .5, .2), bust.surface(s * (x + 3), y + h * .3, .85),
      bust.surface(s * (x + 6.6), y + h * .35 - 1.2 * t, .25)], .46, .4, .3, [0, 0, 1], 1, 5);
  }
}

/** Build a mesh from a function and take its normals from the function, so seams stay smooth. */
function sheet(cols: number, rows: number, at: (u: number, v: number, out: Vector3) => void) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const p = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();
  const e = .0015;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = i / cols, v = j / rows;
    at(u, v, p);
    at(u + e, v, a); at(u - e, v, b); at(u, Math.min(1, v + e), c); at(u, Math.max(0, v - e), d);
    a.sub(b).cross(c.sub(d)).normalize();
    position.push(p.x, p.y, p.z); normal.push(a.x, a.y, a.z); uv.push(u, v);
    if (i === cols || j === rows) continue;
    const k = j * (cols + 1) + i;
    index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

// Height, half width, half depth, centre. Shoulders set wide, waist lightly shaped, long skirt.
const tunicRows = [
  [.478, .214, .196, -.004], [.62, .204, .184, -.004], [.78, .193, .166, -.005], [.93, .180, .143, -.006],
  [1.03, .160, .121, -.007], [1.10, .153, .113, -.006], [1.19, .165, .119, -.001], [1.29, .184, .129, .004],
  [1.365, .209, .119, 0], [1.408, .209, .101, -.008], [1.442, .176, .085, -.013], [1.471, .112, .073, -.015],
  [1.492, .074, .067, -.016],
] as const;

function tunicPoint(a: number, v: number, half: number, out: Vector3) {
  const last = tunicRows.length - 1, k = Math.min(last - 1e-6, Math.max(0, v * last)), i = Math.floor(k), t = k - i;
  const at = (n: 0 | 1 | 2 | 3) => {
    const p = tunicRows[Math.max(0, i - 1)]![n], q = tunicRows[i]![n], r = tunicRows[i + 1]![n], s = tunicRows[Math.min(last, i + 2)]![n];
    return q + .5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
  };
  const y0 = at(0), y = y0 - .038 * limit((y0 - 1.43) / .06) * Math.max(0, cos(a)) ** 2, low = limit((.96 - y) / .48), sa = sin(a), ca = cos(a);
  // Long drapes hang from the hip, drawn diagonally across towards the leading knee.
  const drape = low * (.0085 * cos(8 * a + 5 * y) + .0055 * cos(13 * a - 7 * y + 1));
  const waist = bell((y - 1.075) / .085) * .0032 * sin(74 * y + 5 * a + 2.2 * sin(2 * a));
  const chest = bell((y - 1.27) / .1) * bell((Math.abs(sa) - .82) / .28) * .0038 * sin(46 * y - 9 * Math.abs(a));
  const r = 1 + 6 * (drape + waist + chest);
  // Rounded pectoral and shoulder-blade planes, with a shallow spine between.
  const form = .008 * bell((y - 1.31) / .07) * bell((Math.abs(sa) - .5) / .3) - .006 * bell(sa / .2) * Number(ca < 0) * bell((y - 1.22) / .2);
  out.set(at(1) * sa * r, y, at(3) + at(2) * ca * r + form * Math.sign(ca));
  // The vents part the front and back panels below the hip.
  const vent = limit((.86 - y) / .38) ** 1.25 * Math.abs(sa) ** 7;
  out.z += half * .058 * vent;
  out.x += Math.sign(sa) * .016 * vent * (half < 0 ? 1.7 : .5);
}

function pipe(points: Vector3[], width: number) {
  return new TubeGeometry(new CatmullRomCurve3(points), points.length * 3, width, 6);
}

function shoe() {
  // Heel, waist of the sole, ball and a softly pointed toe, lofted from back to front.
  const last = [[-.078, .010, .052], [-.071, .029, .076], [-.045, .038, .095], [-.012, .037, .099], [.022, .037, .080],
    [.062, .044, .060], [.102, .046, .049], [.138, .037, .040], [.160, .021, .031], [.169, .004, .022]] as const;
  const at = (v: number, n: 0 | 1 | 2) => {
    const k = v * (last.length - 1), i = Math.min(last.length - 2, Math.floor(k)), t = k - i;
    const p = last[Math.max(0, i - 1)]![n], q = last[i]![n], r = last[i + 1]![n], s = last[Math.min(last.length - 1, i + 2)]![n];
    return q + .5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
  };
  return sheet(28, 34, (u, v, out) => {
    const a = -2 * pi * u, w = at(v, 1), h = at(v, 2), s = sin(a), c = cos(a);
    const sole = c < -.55 ? 1.09 : 1;
    const arch = .006 * bell((v - .42) / .12);
    const crease = .0011 * sin(v * 95) * bell((v - .63) / .07) * limit(c * 2);
    out.set(w * sole * Math.sign(s) * Math.abs(s) ** .72, Math.max(.002 + arch, .017 + (h - .017) * Math.max(c, -.2)
      - (c < -.2 ? .017 * (-c - .2) / .5 : 0)) + crease, at(v, 0));
  });
}

interface Stage {
  body: Group;
  figure: Group;
  head: Group;
  foot: Mesh;
}

function costume(rig: { body: Group; head: Group; figure: Group; finish: Finish }, w: Water): Stage {
  const { body, figure, head, finish: m } = rig;
  const cloth = material(Cloth, m, w), skirt = material(Cloth, m, w, true), trouser = material(Trouser, m, w);
  const flesh = material(Flesh, m, w), leather = material(Leather, m, w), hem = material(Hem, m, w), hemSkirt = material(Hem, m, w, true);
  // The rig's own coat sits between the head and prop groups and the ten arm parts. This one
  // has a different cut, so take that coat off and keep the arms.
  for (const part of body.children.slice(2, -10)) {
    body.remove(part);
    if (part instanceof Mesh) part.geometry.dispose();
  }
  const put = (geometry: BufferGeometry, mat: ShaderMaterial, parent: Group = body) => {
    const mesh = new Mesh(geometry, mat);
    parent.add(mesh);
    return mesh;
  };
  const arms = body.children.slice(-10);
  for (const first of [0, 5]) {
    const [sleeve, lower, cuff, elbow, hand] = arms.slice(first, first + 5) as [Mesh, Mesh, Mesh, Mesh, Group];
    const swap = (mesh: Mesh, geometry: BufferGeometry, mat: ShaderMaterial) => {
      mesh.geometry.dispose();
      mesh.geometry = geometry;
      mesh.material = mat;
    };
    const fold = (p: Vector3, a: number, y: number, amount: number) => {
      const r = 1 + amount * sin(47 * y + 2.4 * sin(a + first)) * (.6 + .4 * cos(a));
      p.x *= r; p.z *= r;
    };
    swap(sleeve, cut([[-.115, 0, 0], [-.10, .022, .030], [-.045, .044, .054], [.06, .058, .066], [.25, .062, .066],
      [.55, .055, .058], [.82, .050, .053], [1, .047, .050], [1.08, .036, .039], [1.12, 0, 0]],
      (p, a) => fold(p, a, p.y, .018 + .05 * bell((p.y - .9) / .2)), 32), cloth);
    swap(lower, cut([[-.14, 0, 0], [-.09, .034, .036], [0, .047, .050], [.2, .049, .051], [.55, .046, .047],
      [.85, .045, .046], [.96, .048, .049], [.975, .0485, .0495], [.98, .045, .046], [.93, .036, .037]],
      (p, a) => fold(p, a, p.y, .014 + .045 * bell((p.y - .08) / .16) + .02 * bell((p.y - .8) / .12)), 32), cloth);
    swap(cuff, cut([[.968, .0492, .0502], [.980, .0492, .0502]], undefined, 32, 1), hem);
    swap(elbow, elbow.geometry.clone(), cloth);
    hand.traverse(part => { if (part instanceof Mesh) part.material = flesh; });
  }
  for (const half of [1, -1]) {
    put(sheet(48, 82, (u, v, out) => tunicPoint((half > 0 ? 0 : pi) + (u - .5) * pi, v, half, out)), skirt);
    // A lit selvedge runs up one side of each panel, over the hem and down the other.
    const line: Vector3[] = [];
    const mark = (u: number, v: number) => {
      const p = new Vector3();
      tunicPoint((half > 0 ? 0 : pi) + (u - .5) * pi, v, half, p);
      line.push(p);
    };
    for (let i = 9; i > 0; i--) mark(0, i * .026);
    for (let i = 0; i <= 44; i++) mark(i / 44, 0);
    for (let i = 1; i < 10; i++) mark(1, i * .026);
    put(pipe(line, .00125), hemSkirt);
  }
  const placket: Vector3[] = [];
  for (let i = 0; i <= 60; i++) {
    const p = new Vector3();
    tunicPoint(.012, i / 60 * .925, 1, p);
    p.z += .0014;
    placket.push(p);
  }
  put(pipe(placket, .00135), hemSkirt);

  // A split standing collar. Its rounded front corners open around the throat.
  const collar = (u: number, v: number, out: Vector3) => {
    const end = Math.min(u, 1 - u), corner = 1 - .42 * bell(end / .032);
    const gap = .02 + .34 * v ** 1.7, a = gap + (2 * pi - 2 * gap) * u, front = Math.max(0, cos(a));
    const r = .077 - .0175 * v + .003 * v * v;
    out.set(r * .98 * sin(a), 1.476 - .026 * front ** 2 + .040 * v * corner + .004 * (1 - front) * v,
      -.016 + cos(a) * (r + .004) + .012 * front ** 3 * (1 - v));
  };
  put(sheet(88, 10, collar), cloth);
  const lip: Vector3[] = [];
  const trim = (u: number, v: number) => { const p = new Vector3(); collar(u, v, p); lip.push(p); };
  for (let i = 0; i < 8; i++) trim(0, i / 8);
  for (let i = 0; i <= 64; i++) trim(i / 64, 1);
  for (let i = 7; i >= 0; i--) trim(1, i / 8);
  put(pipe(lip, .00155), hem);
  put(cut([[1.44, .066, .058, -.02], [1.488, .059, .057, -.02], [1.519, .054, .056, -.014], [1.558, .052, .051, -.008],
    [1.58, .050, .048, -.003], [1.603, .034, .031, .003]], (p, a, v) => {
    const muscle = bell((Math.abs(Math.atan2(sin(a), cos(a))) - .3 - 1.5 * v) / .27);
    p.x *= .96 * (1 + .06 * muscle);
    p.z += .004 * muscle + .0028 * bell(sin(a) / .2) * bell((p.y - 1.535) / .014) * Number(cos(a) > 0);
  }, 48, 5), flesh);

  const [, legR, footR, legL, footL] = figure.children as [Group, Mesh, Mesh, Mesh, Mesh];
  legR.material = legL.material = trouser;
  const last = shoe();
  for (const foot of [footR, footL]) {
    foot.geometry.dispose();
    foot.geometry = last;
    foot.material = leather;
  }
  return { body, figure, head, foot: footR };
}

/** Water held together by its own surface: a bead at rest, a teardrop when it stretches. */
function bead(tint: number) {
  const outline = Array.from({ length: 25 }, (_, i) => {
    const a = pi * i / 24;
    return new Vector2(Math.max(.0001, sin(a) * (1 - .30 * smoothstep(-cos(a), -.2, 1))), -cos(a));
  });
  const uniforms = { tint: { value: new Color(tint) }, pull: { value: 0 }, power: { value: 1 } };
  const mesh = new Mesh(new LatheGeometry(outline, 28), new ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: /* glsl */ `
      uniform float pull;
      varying vec3 n, eye;
      varying float high;
      void main() {
        vec3 q = position;
        float up = smoothstep(-.1,1.,q.y);
        q.xz *= 1.-.62*pull*up;
        q.y += 1.15*pull*up*up;
        high = position.y;
        vec4 p = modelViewMatrix*vec4(q,1.);
        n = normalMatrix*normalize(vec3(normal.x,normal.y+.35*pull*up,normal.z));
        eye = -p.xyz;
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float power;
      varying vec3 n, eye;
      varying float high;
      void main() {
        vec3 m = normalize(n), v = normalize(eye);
        float edge = pow(1.-clamp(dot(m,v),0.,1.),2.);
        float window = pow(max(0.,dot(m,normalize(vec3(-.45,.6,.66)))),46.);
        float lens = pow(max(0.,dot(m,normalize(vec3(.4,-.62,.55)))),3.);
        vec3 c = tint*(.10+.82*edge+.95*lens)*power + vec3(1.,.95,.84)*window*1.3;
        gl_FragColor = vec4(c,clamp(.42+edge+lens+window,0.,1.));
        #include <colorspace_fragment>
      }`,
  }));
  return { mesh, uniforms };
}

function basin(root: Group, m: Finish, w: Water) {
  const inverse = m.shared.toRig;
  const premultiplied = { transparent: true, depthWrite: false, blending: CustomBlending,
    blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;
  const uniforms = { ...m.shared, ...w };
  const HEIGHT = /* glsl */ `
    uniform float open;
    uniform vec2 slosh;
    float heightOf(vec2 q) {
      return .0042*wave(pool+vec3(q.x,0.,q.y))*smoothstep(0.,.3,open) + dot(q,slosh);
    }`;
  const surface = new Mesh(sheet(100, 46, (u, v, out) => {
    // Pack more rings near the edge, where the meniscus curls up.
    const r = v ** .8;
    out.set(sin(2 * pi * u) * r, 0, cos(2 * pi * u) * r);
  }), new ShaderMaterial({
    ...premultiplied, side: DoubleSide, uniforms,
    vertexShader: WAVE.replace(/float stripe[\s\S]*$/, '') + HEIGHT + /* glsl */ `
      uniform mat4 toRig;
      varying vec3 at, camera;
      varying float radius;
      void main() {
        vec2 q = position.xz*open*${RADIUS.toFixed(3)};
        radius = length(position.xz);
        at = vec3(q.x, heightOf(q)+.004*smoothstep(.95,1.,radius)*open, q.y);
        camera = (toRig*vec4(cameraPosition,1.)).xyz;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(at,1.);
      }`,
    fragmentShader: WAVE + HEIGHT + /* glsl */ `
      uniform float still;
      varying vec3 at, camera;
      varying float radius;
      void main() {
        vec2 q = at.xz;
        float e = .0016, h = heightOf(q);
        vec3 n = normalize(vec3((h-heightOf(q+vec2(e,0.)))/e*1.35, 1., (h-heightOf(q+vec2(0.,e)))/e*1.35));
        vec3 v = normalize(camera-(pool+at));
        if (v.y < 0.) { n.xz = -n.xz; v.y = -v.y; }
        float graze = pow(1.-clamp(dot(n,v),0.,1.),3.);
        vec3 r = reflect(-v,n);
        float around = atan(r.x,r.z), compass = atan(q.x,q.y);
        // A colonnade of late windows, reflected and stretched by the surface.
        float window = pow(.5+.5*sin(around*9.+.8),5.)*smoothstep(.02,.22,r.y)*(1.-smoothstep(.34,.72,r.y))
          *smoothstep(.03,.22,length(n.xz));
        float s = wave(pool+vec3(q.x,0.,q.y));
        float crest = pow(max(0.,s),2.2);
        float hair = exp(-pow((s-.40)*fwidthSafe(s),2.));
        float broken = .32+.68*pow(.5+.5*sin(compass*3.+1.7*sin(compass*5.+.4*clock)+9.*radius),1.6);
        vec3 light = mix(gold,vec3(1.,.50,.11),.8);
        vec3 c = vec3(.0006,.0008,.0022)*(.7+graze);
        c += light*(.0012+.010*graze) + light*window*(.10+.62*graze);
        c += light*broken*(1.7*crest+1.2*hair);
        // Listening leaves a mirror with one quiet line of light inside its edge.
        float mirror = exp(-pow((radius-.86)*105.,2.))+.5*exp(-pow((radius-.52)*120.,2.));
        c += light*still*mirror*.75;
        float edge = exp(-(1.-radius)*34.);
        c += light*edge*.22;
        float d = length(q);
        c += vec3(.20,1.,.63)*mintRing(d)*1.65;
        float far = pow(max(0.,dot(normalize(q+.0001),normalize(vec2(.74,-.67)))),14.);
        c += vec3(1.,.46,.07)*wait*far*smoothstep(.45,1.,radius)*(.45+.35*sin(radius*42.-3.*clock));
        float alpha = clamp(.20+.22*graze+.1*edge+.3*crest*broken,0.,.62);
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb*smoothstep(0.,.06,open), alpha*smoothstep(0.,.06,open));
      }`.replace('fwidthSafe(s)', '(1./(.045+.7*fwidth(s)))'),
  }));
  surface.renderOrder = 2;

  // The meniscus: a bead of clear water whose thickness wanders as it travels round the rim.
  const lipGeometry = sheet(200, 10, (u, v, out) => out.set(u * 2 * pi, v * 2 * pi, 0));
  const lip = new Mesh(lipGeometry, new ShaderMaterial({
    ...premultiplied, side: DoubleSide, uniforms,
    vertexShader: WAVE.replace(/float stripe[\s\S]*$/, '') + HEIGHT + /* glsl */ `
      varying vec3 n, eye;
      varying float turn, tube;
      void main() {
        turn = position.x; tube = position.y;
        vec2 out2 = vec2(sin(turn),cos(turn));
        float r = open*${RADIUS.toFixed(3)};
        float fat = (.0043+.0011*sin(turn*5.+.5*clock)+.0008*sin(turn*13.-.8*clock))*smoothstep(.01,.3,open);
        vec3 dir = vec3(out2.x*cos(tube), .82*sin(tube), out2.y*cos(tube));
        vec3 q = vec3(out2.x*r, heightOf(out2*r)+.002, out2.y*r)+dir*fat;
        vec4 p = modelViewMatrix*vec4(q,1.);
        n = normalMatrix*dir; eye = -p.xyz;
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: WAVE + /* glsl */ `
      varying vec3 n, eye;
      varying float turn, tube;
      void main() {
        vec3 m = normalize(n), v = normalize(eye);
        float edge = pow(1.-abs(dot(m,v)),1.6);
        float glint = pow(.5+.5*sin(turn*11.+2.*sin(turn*4.-.6*clock)+.9*clock),9.);
        float top = pow(max(0.,dot(m,normalize(vec3(-.2,.86,.46)))),18.);
        float low = pow(max(0.,dot(m,normalize(vec3(.1,-.75,.6)))),5.);
        vec3 light = mix(gold,vec3(1.,.52,.14),.8);
        float reached = mint*smoothstep(1.35,1.7,mintAge)*(.3+.7*(1.-smoothstep(1.9,3.,mintAge)));
        light = mix(light,vec3(.22,1.,.64),reached);
        float far = pow(max(0.,dot(vec2(sin(turn),cos(turn)),normalize(vec2(.74,-.67)))),10.);
        light = mix(light,vec3(1.,.42,.05),wait*far);
        vec3 c = light*(.07+.60*edge+.45*low)+mix(vec3(1.,.93,.8),light,.35)*(top*(.55+1.3*glint)+.35*glint*edge);
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor.a = clamp(.22+.7*edge+top,0.,.95);
      }`,
  }));
  lip.renderOrder = 3;

  const group = new Group();
  group.add(surface, lip);
  // Late light through the pool, thrown onto the stone around his feet.
  const floor = new Mesh(new PlaneGeometry(1.16, 1.16), new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms,
    vertexShader: `varying vec2 at; void main(){ at=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: WAVE + /* glsl */ `
      uniform float open;
      varying vec2 at;
      void main() {
        float d = length(at), reach = .08+.49*open;
        float s = wave(pool+vec3(at.x,0.,at.y));
        float c = web(at*10.+.12*s, 60.+.5*clock*(.3+.7*swell));
        float fade = (1.-smoothstep(reach*.45,reach,d));
        vec3 light = mix(gold,vec3(1.,.50,.12),.8)*(.62*c+.03);
        light += vec3(.2,1.,.6)*mintRing(d)*.6;
        gl_FragColor = vec4(light*fade*(.75+.4*dusk),1.);
        #include <colorspace_fragment>
      }`,
  }));
  floor.rotation.x = -pi / 2;
  floor.position.set(POOL.x, .007, POOL.z);
  root.add(group, floor);
  for (const mesh of [surface, lip]) {
    mesh.frustumCulled = false;
    mesh.onBeforeRender = () => { inverse.value.copy(root.matrixWorld).invert(); };
  }
  return group;
}

export function create(): Candidate {
  const w = water();
  let stage: Stage | undefined, finish: Finish | undefined;
  let sent = 0;
  const ages = [9, 9, 9, 9];
  const hand = new Vector3(), other = new Vector3(), into = new Matrix4();

  /** Hands are placed against the level pool, then taken back into his swaying body. */
  const hold: Instrument = () => (g: Gesture) => {
    if (!stage) return;
    const { weight, reduced } = g, wait = weight['needs-you'], speak = weight.speaking;
    const breath = sin(g.t * 1.79 + .5);
    w.pool.value.set(POOL.x, POOL.y + .005 * breath + .012 * speak - .006 * weight.listening + .010 * weight.approved, POOL.z);

    // Each phrase starts one ring. Reduced motion holds two of them in flight.
    if (reduced) {
      ages[0] = speak > .5 ? .42 : weight.idle > .5 ? .8 : 9; ages[1] = speak > .5 ? 1.0 : 9; ages[2] = ages[3] = 9;
    } else {
      for (let i = 0; i < 4; i++) ages[i]! += g.dt;
      const due = speak > .3 ? g.voice > .22 && Math.min(...ages) > .85 : weight.idle > .7 && Math.min(...ages) > 3.5;
      if (due) { ages[sent] = 0; sent = (sent + 1) % 4; }
    }
    w.pulses.value.set(ages[0]!, ages[1]!, ages[2]!, ages[3]!);
    const age = Math.min(...ages);
    const chin = speak * Math.exp(-2.1 * age) * smoothstep(age, 0, .16);

    stage.figure.updateMatrix();
    stage.body.updateMatrix();
    into.multiplyMatrices(stage.figure.matrix, stage.body.matrix).invert();
    const pool = w.pool.value;
    hand.set(-.362, pool.y - .047 - .004 * weight.listening, .205).applyMatrix4(into);
    g.left.copy(hand);
    // The free hand comes up to the opposite rim to think, and opens to ask or explain.
    other.set(.340, pool.y - .040, .205).applyMatrix4(into);
    g.right.lerp(other, smoothstep(weight.thinking, 0, 1));
    other.set(.300, .985 + .035 * g.voice, .215).applyMatrix4(into);
    g.right.lerp(other, Math.max(.82 * speak, .9 * wait));

    g.yaw += .92 * wait + .12 * weight.approved;
    g.pitch += .03 * weight.idle - .115 * chin - .10 * weight.thinking - .02 * wait - .085 * weight.listening;
    w.gaze.value.set(MathUtils.clamp(g.look.yaw * .6 + .10 * weight.thinking * sin(g.t * .8), -.6, .6), -.35 * weight.thinking);
  };

  const actor = perform({
    cut: 'shirt', sitter: 'contour', finish: 'slice', anchor: 'orbit', bearing: -.72, lean: -.10, stride: .078,
    trim: 0xffbd66,
    headpiece(head, m) {
      const pen = new Engraving();
      hair(pen, sculpt('concourse', pen));
      pen.mount(head, m, 4, false);
      head.traverse(part => {
        if (part instanceof Mesh && part.material instanceof ShaderMaterial) likeness(part.material, w);
      });
    },
    fittings(rig) {
      finish = rig.finish;
      stage = costume(rig, w);
      const { foot, figure } = stage;
      // The second, smaller curl of water follows his leading ankle.
      const curl = new Mesh(pipe(Array.from({ length: 41 }, (_, i) => {
        const a = .4 + i / 40 * 2 * pi * 1.12, r = .098 + .010 * sin(a * .5);
        return new Vector3(r * sin(a), .010 * sin(a + 1) + .011 * i / 40, r * cos(a));
      }), .0021), material(Hem, rig.finish, w));
      figure.add(curl);
      return g => {
        w.steps.value.set(foot.position.z, (figure.children[4] as Mesh).position.z);
        curl.position.set(foot.position.x, foot.position.y + .155 + .006 * sin(1.3 * g.t), foot.position.z + .004);
        curl.rotation.y = .5 * g.t;
        curl.scale.setScalar(1 + .05 * sin(1.79 * g.t));
      };
    },
  }, hold);
  const { root } = actor;
  // The rig's floor ring and orbiting spark give way to light through the water.
  for (const extra of root.children.slice(1)) root.remove(extra);
  const lamps: Sprite[] = [];
  stage!.body.traverse(part => { if (part instanceof Sprite) { part.material.color.multiplyScalar(.42); lamps.push(part); } });

  const pool = basin(root, finish!, w);
  const heart = bead(TONE.light), brim = bead(TONE.light), call = bead(0xff9a24);
  const heartGlow = glow(TONE.light, .26, .5), callGlow = glow(0xff9626, .30, .8);
  const trail = [0, 1, 2].map(() => bead(0xff9a24));
  root.add(heart.mesh, heartGlow, brim.mesh, call.mesh, callGlow, ...trail.map(b => b.mesh));
  for (const b of [heart, brim, call, ...trail]) b.mesh.renderOrder = 4;
  const rim = new Vector3(), aloft = new Vector3(.365, 1.555, -.045);
  let since = 0, previous = '';

  return {
    root,
    update(f: Frame) {
      const { weight, reduced } = f, wait = weight['needs-you'], away = weight.unbound;
      const t = reduced ? 0 : f.time;
      since = previous === f.mood ? since + f.dt : 0;
      previous = f.mood;
      const arrival = smoothstep(f.presence, 0, 1);
      const present = arrival * (1 - smoothstep(away, .23, .995));
      const open = smoothstep(present, .02, .52), form = smoothstep(present, .16, 1);
      const opening = 4 * open * (1 - open);
      w.open.value = open;
      w.form.value = form;
      w.still.value = weight.listening;
      w.think.value = weight.thinking;
      w.wait.value = wait;
      w.mint.value = weight.approved;
      w.mintAge.value = reduced ? 1.05 : since;
      w.swell.value = (.86 * weight.idle + .035 * weight.listening + .92 * weight.thinking + .30 * weight.speaking
        + .42 * wait + .14 * weight.approved) * (1 + .22 * sin(1.79 * t)) + .8 * opening;
      const tip = reduced ? 0 : .035;
      w.slosh.value.set(-tip * MathUtils.clamp(f.travel.x, -1, 1), -tip * MathUtils.clamp(f.travel.z, -1, 1));

      actor.update(f);
      // The likeness arrives by its own waterline, so the head is never switched on.
      for (const lamp of lamps) lamp.material.opacity *= smoothstep(form, .6, 1);
      stage!.head.visible = true;
      stage!.figure.visible = form > .001;
      finish!.shared.top.value = form > .985 ? 2 : w.pool.value.y + .72 * 1.14 * form;

      pool.position.copy(w.pool.value);
      pool.visible = open > .001;
      const still = (1 - smoothstep(open, 0, .35)) * smoothstep(f.presence, .01, .16);
      heart.mesh.visible = heartGlow.visible = still > .004;
      heart.mesh.position.copy(w.pool.value);
      heart.mesh.scale.setScalar(Math.max(.0001, .034 * still));
      heart.uniforms.pull.value = .42;
      heartGlow.position.copy(heart.mesh.position);
      heartGlow.material.opacity = .5 * still;

      // A bead gathers under the rim at his fingertips and swells with his breath.
      const gather = .5 + .5 * sin(1.79 * t - .6);
      rim.set(-.80, 0, .60).multiplyScalar(RADIUS * open).add(w.pool.value);
      brim.mesh.visible = open > .4;
      brim.mesh.position.copy(rim);
      brim.mesh.position.y -= .013 + .006 * gather;
      brim.mesh.scale.setScalar(Math.max(.0001, .0066 + .0016 * gather) * smoothstep(open, .4, 1));
      brim.uniforms.pull.value = .55 + .45 * gather;

      // The request: one amber drop, drawn up from the far rim and left hanging in clear air.
      const rise = wait * (reduced ? 1 : smoothstep(since, .1, 1.45));
      const asked = wait * present;
      rim.set(.74, 0, -.67).multiplyScalar(RADIUS).add(w.pool.value);
      call.mesh.visible = callGlow.visible = asked > .01;
      call.mesh.position.lerpVectors(rim, aloft, rise);
      call.mesh.position.y += .008 * sin(2.1 * t) * rise;
      call.mesh.scale.setScalar(Math.max(.0001, .034 * asked * (.55 + .45 * rise)));
      call.uniforms.pull.value = .55 + .9 * sin(pi * rise);
      call.uniforms.power.value = 1.15 + .25 * sin(2.1 * t);
      callGlow.position.copy(call.mesh.position);
      callGlow.material.opacity = asked * (.62 + .16 * sin(2.1 * t));
      for (let i = 0; i < 3; i++) {
        const follow = trail[i]!, u = rise * (.30 + .20 * i);
        follow.mesh.visible = asked > .01;
        follow.mesh.position.lerpVectors(rim, aloft, u);
        follow.mesh.position.x += .012 * sin(pi * u);
        follow.mesh.position.y += .004 * sin(2.1 * t - i);
        follow.mesh.scale.setScalar(Math.max(.0001, asked * (.0052 + .0022 * i)));
      }
    },
  };
}
