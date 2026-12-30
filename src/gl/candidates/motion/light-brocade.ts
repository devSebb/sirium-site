import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide,
  DynamicDrawUsage, Group, Matrix4, Mesh, ShaderMaterial, Vector3,
} from 'three';
import type { Candidate } from '../kit';
import { add, bell, cut, limit } from './form';

const { PI, sin, cos, abs, min, max, sqrt, pow } = Math;
const turn = 2 * PI;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
function ease(a: number, b: number, x: number) {
  const f = limit((x - a) / (b - a));
  return f * f * (3 - 2 * f);
}
const gold = 0xffba4c, pearl = 0xfff2b0, pool = 0x57fcff, teal = 0x04bcbf;
const cobalt = 0x4144ce, iris = 0x895aff, rose = 0xff5597, lilac = 0xe9b8ff;
const ink = 0x1b154d, violet = 0x572081, lapis = 0x164992;

function lighting() {
  return {
    rig: { value: new Matrix4() }, time: { value: 0 }, day: { value: 1 }, grow: { value: 1 },
    wind: { value: V() }, pick: { value: 0 }, mint: { value: 0 }, amber: { value: 0 },
    blink: { value: 1 }, lips: { value: 0 }, away: { value: 0 }, smile: { value: 0 },
  };
}
type Light = ReturnType<typeof lighting>;

// The light starts in the shuttles. Individual ends catch at slightly different times.
const projection = /* glsl */ `
  uniform mat4 rig;
  uniform float time, grow, away;
  varying float arrival;
  void projectThread(vec3 q, float delay) {
    vec4 world = modelMatrix * vec4(q, 1.);
    float y = (rig * world).y;
    arrival = 1.30*grow - .90*abs(y-1.14) - delay;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const flare = /* glsl */ `
  varying float arrival;
  uniform float day, time, mint, amber;
  vec3 ignite(vec3 rgb) {
    if (arrival < 0.) discard;
    return rgb + vec3(1.,.83,.44)*1.65*exp(-arrival*28.);
  }
`;

// Each course has a transported cross-section. Only courses attached to two
// independently moving joints need their vertices rewritten on the CPU.
type Trace = (u: number, out: Vector3) => number;
type Course = {
  trace: Trace; steps: number; sides: number; start: Color; end: Color;
  power: number; kind: number; glow: number;
};
type Point = [number, number, number];

class Threads {
  private courses: Course[] = [];
  constructor(private parent: Group, private light: Light, private drift = 0) {}
  add(trace: Trace, steps: number, start: number, end = start, power = 1, kind = 0, glow = 0, sides = 5) {
    this.courses.push({ trace, steps, sides, start: new Color(start), end: new Color(end), power, kind, glow });
  }
  stroke(points: Point[], radius: number, start: number, end = start, power = 1,
    taper = .45, steps = 18, kind = 0, glow = 0, sides = 6) {
    const curve = new CatmullRomCurve3(points.map(p => V(...p)));
    this.add((u, out) => {
      curve.getPoint(u, out);
      return radius * (.03 + .97 * pow(sin(PI * u), taper));
    }, steps, start, end, power, kind, glow, sides);
  }

  mount(moving = false) {
    let n = 0, haloCount = 0, faces = 0, strips = 0, longest = 0;
    for (const c of this.courses) {
      n += (c.steps + 1) * c.sides;
      faces += c.steps * c.sides;
      longest = max(longest, c.steps);
      if (c.glow) {
        haloCount += (c.steps + 1) * 2;
        strips += c.steps;
      }
    }
    const geometry = new BufferGeometry(), haze = new BufferGeometry();
    function attribute(g: BufferGeometry, key: string, size: number) {
      const a = new BufferAttribute(new Float32Array((g === haze ? haloCount : n) * size), size);
      if (moving) a.setUsage(DynamicDrawUsage);
      g.setAttribute(key, a);
      return a;
    }
    const pos = attribute(geometry, 'position', 3), normal = attribute(geometry, 'normal', 3);
    const color = attribute(geometry, 'dye', 3), silk = attribute(geometry, 'silk', 4);
    const base = attribute(haze, 'position', 3), tangent = attribute(haze, 'tangentV', 3);
    const aura = attribute(haze, 'aura', 4), uv = attribute(haze, 'uv', 2);
    const idx = new Uint16Array(faces * 6), border = new Uint16Array(strips * 6);
    let v = 0, h = 0, at = 0, edge = 0;
    const tint = new Color();
    const angles = new Map<number, number[]>();
    for (const [i, c] of this.courses.entries()) {
      const { steps, sides, kind, power, start, end, glow } = c;
      if (!angles.has(sides)) {
        const table = [];
        for (let k = 0; k < sides; k++) table.push(cos(k * turn / sides), sin(k * turn / sides));
        angles.set(sides, table);
      }
      const seed = (i * .618034) % 1;
      for (let j = 0; j <= steps; j++) {
        const u = j / steps;
        tint.copy(start).lerp(end, ease(.08, .94, u));
        for (let k = 0; k < sides; k++) {
          color.setXYZ(v + k, tint.r, tint.g, tint.b);
          silk.setXYZW(v + k, u, seed, power, kind);
          if (j === steps) continue;
          const a = v + k, b = v + (k + 1) % sides;
          idx[at++] = a; idx[at++] = b; idx[at++] = b + sides;
          idx[at++] = a; idx[at++] = b + sides; idx[at++] = a + sides;
        }
        v += sides;
        if (glow) {
          for (let k = 0; k < 2; k++) {
            aura.setXYZW(h + k, tint.r, tint.g, tint.b, glow * ease(0, .1, min(u,1-u)));
            uv.setXY(h + k, k * 2 - 1, seed);
          }
          if (j < steps) {
            border[edge++] = h; border[edge++] = h + 1; border[edge++] = h + 2;
            border[edge++] = h + 1; border[edge++] = h + 3; border[edge++] = h + 2;
          }
          h += 2;
        }
      }
    }
    geometry.setIndex(new BufferAttribute(idx, 1));
    const count = longest + 1;
    const path = Array.from({ length: count }, () => V()), radii = new Float32Array(count);
    const axis = V(), side = V(), front = V();
    const refresh = () => {
      let v = 0, h = 0;
      for (const { steps, sides, trace, glow } of this.courses) {
        const table = angles.get(sides)!;
        for (let j = 0; j <= steps; j++) radii[j] = trace(j / steps, path[j]);
        front.set(0, 0, 1);
        for (let j = 0; j <= steps; j++) {
          const p = path[j], r = radii[j];
          axis.subVectors(path[min(j + 1, steps)], path[max(j - 1, 0)]).normalize();
          side.crossVectors(front, axis);
          if (side.lengthSq() < 1e-7) side.set(1, 0, 0);
          side.normalize();
          front.crossVectors(axis, side).normalize();
          for (let k = 0; k < sides; k++) {
            const a = table[2 * k], b = table[2 * k + 1];
            const x = side.x * a + front.x * b, y = side.y * a + front.y * b, z = side.z * a + front.z * b;
            pos.setXYZ(v, p.x + x * r, p.y + y * r, p.z + z * r);
            normal.setXYZ(v++, x, y, z);
          }
          if (glow) {
            for (let k = 0; k < 2; k++) {
              base.setXYZ(h, p.x, p.y, p.z);
              tangent.setXYZ(h++, axis.x, axis.y, axis.z);
            }
          }
        }
      }
      pos.needsUpdate = normal.needsUpdate = base.needsUpdate = tangent.needsUpdate = true;
    };
    const uniforms = { ...this.light, drift: { value: this.drift } };
    const motion = /* glsl */ `
      uniform float drift;
      uniform vec3 wind;
      vec3 wave(vec3 q, float seed) {
        float k = drift*pow(clamp(1.-q.y,0.,1.),1.6);
        float a = 1.32*time + 5.*q.y + 2.4*q.x + q.z + seed*.32;
        q.xz += k*(vec2(.034*sin(a),.025*cos(a*1.22)) - wind.xz*.039);
        q.y += k*(.019*sin(1.05*time + q.x*7. + q.z*5.) + .13*away*seed);
        q.xz *= 1.+drift*.034*away;
        return q;
      }
    `;
    const mat = new ShaderMaterial({
      uniforms, transparent: true, depthWrite: true, side: DoubleSide, forceSinglePass: true,
      vertexShader: projection + motion + /* glsl */ `
        attribute vec3 dye;
        attribute vec4 silk;
        varying vec3 n, eye, tint;
        varying vec4 s;
        void main() {
          vec3 q = wave(position, silk.y);
          n = normalMatrix * normal;
          eye = -(modelViewMatrix * vec4(q,1.)).xyz;
          s = silk;
          tint = dye;
          projectThread(q, .065 + silk.y*.18);
        }`,
      fragmentShader: flare + /* glsl */ `
        varying vec3 n, eye, tint;
        varying vec4 s;
        uniform float pick;
        void main() {
          vec3 N = normalize(n);
          float facing = abs(dot(normalize(eye), N));
          float spec = pow(abs(dot(N, normalize(vec3(-.41,.54,.74)))), 9.);
          float lit = .5+.5*dot(N, normalize(vec3(-.65,.57,.55)));
          float rim = pow(1.-min(1., facing), 2.);
          float phase = s.x*1.6 + time*.21 + s.y*.35;
          float sweep = pow(.5+.5*cos(6.283*phase), 14.);
          float spark = pow(.5+.5*cos(6.283*(s.x*2.7 + time*.35+s.y)), 39.);
          vec3 pale = mix(tint, vec3(1.),.48);
          float l = s.z;
          vec3 c = tint*(.25+.64*lit+.32*spec+.43*sweep)*l;
          c += pale*l*(.19*spec+.13*rim+.26*spark);
          float alpha = .925;
          float axial = pow(min(1.,facing),15.);
          float spangle = pow(.5+.5*cos(6.283*(s.x*5.8+time*.22+.19*s.y)),27.);
          float channel = smoothstep(.94,1.26,l);
          c *= .69;
          c += tint*channel*(.52+.7*axial+.56*rim);
          c += pale*(.18*axial+.55*spangle*axial)*(.21+.79*channel);
          float cutEnd = pow(s.x,92.);
          c += tint*l*cutEnd*(.83+.39*cos(time*1.46+s.y*9.));
          if (s.w > .5 && s.w < 1.5) {
            // Brass shuttle rails and leaf-shaped fittings.
            float sheen = pow(.5+.5*sin(10.*N.y+3.*N.x),4.);
            c = tint*(.062+lit*lit*.52+sheen*.69) + vec3(1.,.75,.38)*(.62*spec+.37*rim);
            alpha = 1.;
          } else if (s.w == 2.) {
            c = vec3(1.,.37,.016)*(.89+.8*lit) + vec3(.98,.7,.12)*axial;
          } else if (s.w > 1.5 && s.w < 2.5) {
            // Crossing wefts turn over the warp. The two faces have different lustres.
            vec2 cloth = s.w >= 2. ? vec2(s.x, (s.w-2.01)/.46) : vec2((s.w-1.51)/.46,s.x);
            float x = abs(fract((cloth.x-.5)*5.+.5)-.5);
            float y = abs(cloth.y-.5);
            float field = smoothstep(.166,.19,min(cloth.x,1.-cloth.x));
            float motif = 1.-smoothstep(.032,.066,abs(x+y-.344));
            float broderie = max(motif,1.-smoothstep(.1,.154,x+y));
            float lace = max(1.-smoothstep(.014,.035,abs(y-.396)),step(.478,y));
            float flash = pow(.5+.5*cos(6.283*(cloth.x-pick*.32)), 6.);
            vec3 thread = mix(tint,vec3(1.,.31,.009),amber*.78);
            thread = mix(thread*vec3(1.,.61,.15),vec3(1.1,.94,.54),max(broderie*field,lace));
            thread = mix(thread,vec3(.08,1.,.64)*(.41+.77*max(broderie,lace)),mint*.91);
            c = thread*l*(.39+.57*lit+.23*spec+.41*flash) + pale*l*.12*spec;
            alpha = 1.;
          } else if (s.w > 2.5 && s.w < 3.5) {
            // Shadow side of a coil of hair.
            c *= .52 + .34*lit;
            c += pale*(.18*spec+.19*rim)*l;
            alpha = 1.;
          } else if (s.w > 3.5) {
            c = tint*(.42+.52*lit+.21*spec)+vec3(.68,.8,1.)*rim;
            alpha = .97;
          }
          gl_FragColor = vec4(ignite(c * (1.09-day*.12)), alpha);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new Mesh(geometry, mat);
    mesh.frustumCulled = false;
    this.parent.add(mesh);
    if (haloCount) {
      haze.setIndex(new BufferAttribute(border, 1));
      const veil = new Mesh(haze, new ShaderMaterial({
        uniforms, transparent: true, depthWrite: false, side: DoubleSide,
        forceSinglePass: true, blending: AdditiveBlending,
        vertexShader: projection + motion + /* glsl */ `
          attribute vec3 tangentV;
          attribute vec4 aura;
          varying vec4 beam;
          varying float edge;
          void main() {
            vec3 q = wave(position,uv.y);
            vec3 view = normalize(-(modelViewMatrix * vec4(q,1.)).xyz);
            vec3 dir = normalize(normalMatrix*tangentV);
            vec3 wing = normalize(cross(view,dir)+vec3(.00001));
            projectThread(q,.065+uv.y*.18);
            float unit = length(modelViewMatrix[0].xyz);
            gl_Position += projectionMatrix * vec4((wing*.026*uv.x+view*.004)*unit,0.);
            beam = vec4(aura.rgb, aura.a*smoothstep(.02,.24,length(cross(view,dir))));
            edge = uv.x;
          }`,
        fragmentShader: flare + /* glsl */ `
          varying vec4 beam;
          varying float edge;
          void main() {
            vec3 c = ignite(beam.rgb);
            gl_FragColor = vec4(c,beam.a*exp(-5.*edge*edge)*(1.14-.2*day));
            #include <colorspace_fragment>
          }`,
      }));
      veil.renderOrder = 4;
      veil.frustumCulled = false;
      this.parent.add(veil);
    }
    if (!moving) refresh();
    return refresh;
  }
}

// Face in millimetres about a pivot just behind the cheekbones. The light
// follows the relief, including the eyelid, nostril and lip planes in profile.
function likeness(head: Group, light: Light) {
  const face = cut([
    [-.109,.002,.003,.054],[-.105,.020,.021,.051],[-.094,.033,.037,.041],
    [-.076,.050,.063,.019],[-.057,.060,.079,.004],[-.037,.068,.089,-.005],
    [-.017,.074,.094,-.010],[.004,.076,.096,-.013],[.019,.075,.097,-.014],
    [.034,.077,.099,-.013],[.055,.077,.097,-.015],[.080,.072,.088,-.017],
    [.099,.060,.073,-.019],[.113,.040,.051,-.020],[.122,.004,.005,-.020],
  ], (p, a) => {
    const x = abs(p.x) * 1000, y = p.y * 1000, f = cos(a);
    if (f <= 0) return;
    const u = (x - 32) / 17, lid = y - 6 - 2.3 * u;
    const sockets = (-6 * bell(lid / 13) + 4.4 * bell(lid / 6.4)) * bell(u * .73);
    const brow = 3.8 * bell((y - 23 + 2 * u * u) / 7.5) * bell(u * .7);
    const nasal = (10.4 * bell((y + 6) / 21) + 13.2 * bell((y + 20) / 8)) * bell(x / 8.7);
    const wing = (6 * bell((x - 10) / 4.8) + 4 * bell(x / 5)) * bell((y + 25) / 4.6);
    const cheek = 6.1 * bell((x - 43) / 19) * bell((y + 12) / 13);
    const l = y + 51 - 4 * (x / 24) ** 2;
    const lips = (4.9 * bell((l - 2.6) / 2.8) + 5.5 * bell((l + 3.5) / 3.8) + 3.3) *
      bell(x / 19) * bell(l / 14);
    const chin = 4.8 * bell((y + 88) / 9) * bell(x / 20);
    p.z += .001 * f * (sockets + brow + nasal + wing + cheek + lips + chin + 16 * (1 - f * f));
  }, 98, 5);
  const porcelain = new ShaderMaterial({
    uniforms: light, transparent: true, depthWrite: true,
    vertexShader: projection + /* glsl */ `
      varying vec3 local, n, eye;
      uniform float lips;
      void main() {
        vec3 q = position;
        q.y -= .0035*lips*smoothstep(.049,.059,-q.y)*smoothstep(.044,.07,q.z);
        local = position * 1000.;
        eye = -(modelViewMatrix*vec4(q,1.)).xyz;
        n = normalMatrix * normal;
        projectThread(q,.113);
      }`,
    fragmentShader: flare + /* glsl */ `
      varying vec3 local, n, eye;
      uniform float blink, lips, smile;
      float gauss(float d) { return exp(-d*d); }
      float band(float x, float w) {
        float a = max(.14,.53*fwidth(x));
        return 1.-smoothstep(w-a,w+a,abs(x));
      }
      void main() {
        float x = abs(local.x), y = local.y, z = local.z;
        float gate = smoothstep(30.,55.,z);
        vec3 N = normalize(n);
        float light = .5+.5*dot(N, normalize(vec3(-.77,.66,.42)));
        float rim = pow(1.-clamp(dot(normalize(eye),N),0.,1.),2.7);
        float gleam = pow(max(0.,dot(N,normalize(vec3(-.34,.5,.83)))),17.);
        vec3 ink = vec3(.022,.007,.052), plum = vec3(.31,.046,.155);
        vec3 c = mix(vec3(.154,.058,.26),vec3(1.,.562,.445),light*light);
        c += vec3(.46,.235,.167)*light+.19*gleam;
        float blush = gauss((x-46.)/19.)*gauss((y+17.)/11.)*gate;
        c = mix(c,vec3(1.,.22,.29),.44*blush);
        c += vec3(.27,.64,1.)*rim*2.;
        float u = (x-32.)/17.8;
        float d = y-5.-2.35*u;
        float arch = max(0.,1.-u*u);
        float opening = blink*(1.-.14*smile);
        float upper = (6.65*opening-1.)*arch;
        float lower = (-3.95*opening-1.)*arch;
        vec3 made = c;
        float shade = gauss((d-upper-2.)/6.)*gauss(u*.85);
        c = mix(c,plum,shade*.49);
        float shape = smoothstep(0.,1.3,d-lower)*(1.-smoothstep(-1.,.15,d-upper))*smoothstep(0.,.17,arch);
        vec3 white = vec3(.94,.811,.746)*(.51+.49*smoothstep(-1.,3.,upper-d));
        float r = length(vec2((x-31.7)/6.9,(d-1.)/7.));
        vec3 iris = mix(vec3(.02,.044,.15),vec3(.04,.79,.88),smoothstep(-2.,5.,-d));
        iris = mix(ink,iris,smoothstep(.39,.55,r)*(1.-smoothstep(.81,1.,r)));
        vec3 eyeColor = mix(white,iris,1.-smoothstep(.92,1.06,r));
        eyeColor += vec3(1.4)*band(length(vec2(local.x-sign(local.x)*31.7+2.3,d-2.2)),1.56);
        c = mix(c,eyeColor,shape);
        c = mix(c,plum,.68*band(d-lower,.61)*smoothstep(0.,.32,arch));
        float lash = d-upper-6.4*max(0.,u-.86);
        float wing = smoothstep(-1.04,-.62,u)*(1.-smoothstep(.91,1.35,u));
        c = mix(c,ink,band(lash,.2+1.63*wing)*wing);
        c = mix(c,plum,.52*band(d-upper-4.2,.54)*arch);
        float brow = y-24.2-1.1*u+3.58*u*u - 2.*smile;
        float lengthB = smoothstep(-1.09,-.77,u)*(1.-smoothstep(.48,1.38,u));
        c = mix(c,ink,.92*band(brow,.28+2.02*lengthB)*lengthB);
        c = mix(c,plum,.7*band(y+26.-.31*(x-8.),.95)*gauss((x-8.)/3.2));
        float mouth = y+51.-(3.1+2.4*smile)*pow(x/23.,2.)-.51*sin(.35*x);
        float lip = 1.-smoothstep(15.,25.,x);
        float curve = 4.8+.72*gauss((x-6.)/2.8)+1.3*lips;
        c = mix(c,vec3(.71,.084,.161),.77*band(mouth,curve*lip)*lip);
        c = mix(c,ink,.91*band(mouth+.46,lips*3.2*lip+.87)*smoothstep(0.,.26,lip));
        c += vec3(.59,.29,.32)*band(mouth+3.6+2.*lips,.73)*gauss((x-6.)/7.);
        c = mix(made,c,gate);
        float scalp = smoothstep(69.,81.,y+max(0.,63.-z)*.98+x*.18);
        c = mix(c,ink+vec3(.045,.09,.31)*rim,scalp);
        // Fine, curved warp at the temples, three gold picks below each eye.
        float comb = x+.073*y+.0018*y*y+.27*z+.67*sin(time*.69+y*.061);
        float thread = band(sin(comb*.64),.126);
        c += vec3(.38,.67,1.)*thread*(.025+.27*smoothstep(38.,73.,x));
        float beads = band(length(vec2(mod(x-41.,4.9)-2.45,y+9.-.27*(x-46.))),.91);
        c += vec3(1.,.75,.2)*beads*step(41.,x)*step(x,55.6)*gate;
        gl_FragColor = vec4(ignite(c),.99);
        #include <colorspace_fragment>
      }`,
  });
  add(head, face, porcelain);
  const hair = new Threads(head, light);
  // Swept part with two trailing locks. Both banks meet in the loop of a skein.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 19; i++) {
      const f = i/18, w = sin(PI*f*.5), back = f*f;
      const rake = s < 0 ? -.012 : .004;
      const shade = [ink,0x332a82,0x28308d,0x30277b,0x302166][i%5];
      hair.stroke([
        [.024-.021*w-s*.01,.076+.058*w,.06-.091*back],
        [s*(.044+.01*f),.068+.061*w+rake,.081-.143*back],
        [s*(.083+.009*sin(f*PI)),.025+.085*f,.048-.124*f],
        [s*(.088-.039*back),-.017+.138*f,-.042-.075*f],
        [s*(.062-.025*f),-.049+.175*f,-.091-.03*f],
        [0,-.033+.168*f,-.117],
      ],.0126,shade,i%4 === 1 ? lapis : violet,.79,.08,23,3,0,5);
    }
    // Fine comb strokes ride the outside of the denser locks.
    for (let i = 0; i < 10; i++) {
      const f = i/9, rake = s < 0 ? -.013 : .006;
      hair.stroke([
        [.025-s*.008,.079+.037*f,.07-.014*f],
        [s*.026,.068+rake+.042*f,.091-.016*f],
        [s*.074,.044+rake+.056*f,.073-.036*f],
        [s*(.092+.011*f),.003+.059*f,.016-.034*f],
        [s*.083,-.024+.077*f,-.063],[s*.041,.018+.081*f,-.109],
      ],i%3 ? .0031 : .0011,i===3 ? gold : i%3 ? ink : pool,
      i%3 ? cobalt : iris,i%3 ? .68 : 1.24,.53,24,3,i%3 ? 0 : .053,4);
    }
    // Turn the hair up from the nape, leaving the earrings free.
    for (let j = 0; j < 8; j++) {
      const b = j/7*PI*.5;
      hair.stroke([[s*.066*sin(b),-.055,-.027-.066*cos(b)],
        [s*.079*sin(b),-.012,-.029-.094*cos(b)],
        [s*.061*sin(b),.05,-.063-.062*cos(b)],
        [s*.033*sin(b),.111,-.105-.028*cos(b)]],
      .0114,ink,j%3 ? cobalt : teal,.73,.24,14,3,0,5);
    }
    for (let i = 0; i < 5; i++) {
      const k = i * .0028;
      hair.stroke([[s*.071,.047,.048],[s*(.084+k),.012,.039],[s*(.078+k),-.044,.042],
        [s*(.088+k),-.089,.052],[s*(.078+k),-.133+.01*i,.077]],i === 1 ? .0014 : .0048,
      i === 1 ? pearl : ink,i % 2 ? pool : iris,1,.59,21,3,i === 1 ? .09 : 0,5);
    }
    // Open gold drops, with a bright cut strand down the centre.
    hair.stroke([[s*.079,-.019,.004],[s*.1,-.033,.012],[s*.112,-.081,.02],
      [s*.103,-.115,.025],[s*.096,-.078,.024],[s*.1,-.033,.012]],.00165,gold,pearl,1,.1,25,1);
    hair.stroke([[s*.102,-.042,.02],[s*.103,-.075,.025],[s*.103,-.098,.025]],
      .005,pool,pearl,1.4,1.8,12,0,.31);
  }
  for (let i = 0; i < 20; i++) {
    const f = i / 20, a = turn * f;
    hair.add((u, p) => {
      const b = turn * u, r = .065 + .02 * sin(a + 1.7 * b);
      p.set(-.016 + r * sin(b) + .018 * cos(b),.116 + r * cos(b),
        -.096 + .031 * cos(a + 1.7 * b) - .032 * sin(b));
      return i % 6 ? .0078 : .002;
    },30,i % 6 ? i % 3 ? ink : violet : gold,i % 6 ? i % 3 ? lapis : cobalt : pearl,
    i % 6 ? .83 : 1.26,3,i % 6 ? 0 : .14,5);
  }
  // A loop sweeps across the part and tucks into the left temple.
  for (let j = 0; j < 13; j++) {
    const k = j/12, fire = j === 1 || j === 9;
    hair.stroke([[.067,.079,-.034],[.056,.112,.041],[.029,.105+.013*k,.081],
      [.004,.071+.034*k,.105-.013*k],[-.056,.057+.026*k,.094-.019*k],
      [-.089,.042+.015*k,.047],[-.087,.011,-.016]],
    fire ? .00126 : .0048,fire ? pool : [lapis,ink,cobalt][j%3],
    fire ? lilac : ink,fire ? 1.29 : .72,.55,31,3,fire ? .16 : 0,5);
  }
  for (let j = 0; j < 4; j++) {
    const k = j / 3;
    hair.stroke([[.026,.101,.063],[.043,.082+.016*k,.092-.008*k],
      [.079,.057+.012*k,.063],[.098,.018+.024*k,.022],[.074,-.005,-.071]],
    j === 0 ? .0014 : .0036,j === 0 ? pearl : cobalt,j === 0 ? gold : iris,.97,.46,19,3,0,5);
  }
  // Needle and hanging eye through the knot.
  hair.stroke([[-.146,.085,-.079],[-.05,.128,-.103],[.11,.198,-.092]],.0037,gold,pearl,1,.22,15,1,.1);
  hair.stroke([[.08,.185,-.093],[.112,.184,-.094],[.141,.211,-.092],
    [.101,.206,-.091],[.08,.185,-.093]],.0026,pearl,gold,1,.16,18,1,.16);
  hair.stroke([[.095,.191,-.091],[.118,.199,-.092],[.128,.205,-.092]],.006,pool,pearl,1.35,1.2,8,0,.42);
  // Temple to temple, a fine chain dips to the forehead.
  for (const s of [-1,1]) hair.stroke([[s*.081,.067,.041],[s*.055,.056,.071],[s*.028,.05,.085],
    [0,.042,.09]],.0016,gold,pearl,1,.07,19,1,.08);
  hair.stroke([[0,.064,.091],[0,.046,.092],[0,.031,.091]],.0059,pearl,gold,1.4,1.25,14,0,.16);
  hair.mount();
}

// The outer banks cross in front like a wrap, then separate into cut ends.
// Their inner counter-warp falls nearly straight through the open spaces.
function train(body: Group, light: Light) {
  const loom = new Threads(body, light, 1);
  const dyes = [0x06ffeb,0x009cf4,0x5651ef,0xa546ee,0xff47b1,0xfd2879,0xa836ff,0x2782dd];
  for (let i = 0; i < 46; i++) {
    const a = turn * i / 46;
    const len = min(.915,.793+.112*cos(2*a-.5)+.028*sin(15*a)+.064*sin(a));
    loom.add((u, p) => {
      const b = a - .61 * u, r = .126 + .026 * sin(u * turn) + .067 * u;
      p.set(r*sin(b)+.048*sin(5*u)*u,1.022-len*u,.72*r*cos(b)-.049*u);
      return (.0054+.0012*cos(7*a)) * (1-.62*u+.59*bell((u-.988)/.013));
    },17,ink,i % 4 ? dyes[i%8] : pool,i%4 ? .71 : 1.13,0,i%4 ? 0 : .098,4);
  }
  for (let bank = 0; bank < 8; bank++) {
    const a = (bank-.39)*turn/8;
    for (let j = 0; j < 12; j++) {
      const f = j/11, k = f-.5;
      const edge = j === 0 || j === 11, tracer = j === 2 || j === 9;
      const len = min(.953,.813-.127*cos(a-.68)+.061*sin(2*a)+.102*k+.033*sin(1.6*j+bank));
      const base = bank % 3 ? ink : 0x211981;
      const dye = dyes[bank];
      loom.add((u, p) => {
        const bend = .81*u+.23*sin(PI*1.41*u);
        const b = a+k*(.78-.21*u)+bend+.105*k*sin(turn*u);
        const w = .126+.074*ease(0,.23,u) + .178*u*u + .024*cos(turn*f+3*u)*sin(PI*u);
        const ripple = .034*sin(3*a+6*u)*u;
        p.set((w+ripple)*sin(b) - .032*u*u,1.062-len*u,
          (.76*w+ripple)*cos(b) - .007-.082*u*u);
        return (edge ? .00235 : tracer ? .0021 : .0064) *
          (1-.42*u+.74*bell((u-.985)/.017))*(1-.8*ease(.983,1,u));
      },24,edge ? gold : tracer ? dye : base, edge ? pearl : tracer ? bank%2 ? lilac : pool : dye,
      edge ? 1.17 : tracer ? 1.35 : .54+.53*(.5+.5*cos(1.4*j)),0,edge ? .15 : tracer ? .21 : 0,4);
    }
  }
  // Sparse weft follows the bias of the skirt, breaking into scallops.
  for (let j = 0; j < 5; j++) {
    for (const s of [-1,1]) {
      loom.add((u,p) => {
        const a = u*PI, b = s*a + .4;
        const h = .18+.031*j + (.22+.036*j)*sin(PI*u+.27);
        const r = .216+.2*h*h + .008*j;
        p.set(r*sin(b)-.043*h*h,1.06-h,r*.81*cos(b)-.042*h);
        return .0018 * (.72+.26*sin(u*turn*9)+.51*bell((u-.5)/.022));
      },30,j === 0 ? gold : dyes[2+j],j === 4 ? pearl : dyes[j],1.04,0,j % 3 ? 0 : .106,4);
    }
  }
  loom.mount();
}

function bodice(body: Group, light: Light) {
  const loom = new Threads(body, light);
  for (let i = 0; i < 23; i++) {
    const a = turn*i/23;
    loom.add((u,p) => {
      const r = .044 + .009*pow(u,3);
      p.set(r*sin(a),1.543-.105*u,.006+r*.9*cos(a));
      return (.0062+.0016*u)*(1-ease(.88,1,u));
    },6,0xffba9b,i%5 ? 0xb471de : pool,.97,4,0,5);
  }
  // The two banks of the neckline cross above the sash.
  for (const s of [-1,1]) {
    for (let j = 0; j <= 34; j++) {
      const f = j/34, a = PI * f, seam = j === 0 || j === 2;
      const accent = j === 5 || j === 12 || j === 19 || j === 32;
      const start = seam ? pearl : accent ? pool : [0x155ebd,lapis,ink,cobalt,0x019bba,violet][j%6];
      const end = seam ? gold : accent ? rose : [ink,violet,0x3a1c72][j%3];
      loom.add((u,p) => {
        const b = a - (.73+.09*s)*ease(.1,.94,u);
        const shoulder = 1-pow(1-min(1,u/.317),2.32);
        const w = .057+.117*shoulder-.063*ease(.30,.919,u)+.02*ease(.85,1,u);
        const r = .058 + .044*shoulder+.034*bell((u-.422)/.194)-.019*ease(.59,.9,u);
        p.set(s*(w*sin(b)+.024*sin(a)*bell((u-.206)/.16)),1.454-.446*u-.046*cos(a)*sin(PI*u),
          -.004+r*cos(b)+.013*cos(b)*s*shoulder-.004*u);
        return (seam ? .0037 : accent ? .0031 : .0078)*(.47+.51*shoulder);
      },21,start,end,seam ? 1.34 : accent ? 1.07 : .77,0,seam || accent ? .115 : 0,4);
    }
    // A lifted arc of split threads from collar to shoulder edge.
    for (let j = 0; j < 8; j++) {
      const u = j/7;
      loom.stroke([[s*.053,1.469-.041*u,-.022],[s*.104,1.468-.03*u,-.027-.02*u],
        [s*.181,1.443-.057*u,-.039-.047*u],[s*.231,1.392-.081*u,-.077],
        [s*.191,1.32-.082*u,-.127]],j%4 ? .0039 : .0021,
      j%4 ? iris : pearl,j%4 ? teal : gold,1.09,.59,18,0,j%4 ? 0 : .13,4);
    }
  }
  for (let j = 0; j < 8; j++) {
    loom.add((u,p) => {
      const a = u*turn;
      p.set(.138*sin(a),1.016+j*.0078+.027*sin(a-.64),.102*cos(a)-.013);
      return .0044;
    },30,j%4 ? violet : gold,j%4 ? ink : pearl,.91,j%4 ? 0 : 1,0,4);
  }
  for (let j = 0; j < 4; j++) {
    loom.add((u,p) => {
      const a = turn*u, r = .061+.0055*j;
      p.set(r*sin(a),1.473-.009*j-.019*cos(a),.009+r*cos(a));
      return .0022;
    },30,j === 2 ? pool : gold,pearl,1.2,1,.08,5);
  }
  loom.stroke([[0,1.443,.087],[0,1.412,.1],[0,1.365,.122]],.0103,pearl,pool,1.52,1.1,16,0,.32);
  loom.mount();
}

// Hand and shuttle share a pivot at the carpal joint. The thumb bears on
// the near rail while the fingertips curl from behind the far one.
function shuttle(grip: Group, light: Light, side: number) {
  const palm = new Threads(grip,light);
  const s = side;
  for (let j = 0; j < 7; j++) {
    const x = s*(j-3)*.0092;
    palm.stroke([[x*.66,-.042,-.048],[x,-.013,-.036],[x,.022,-.029],[x*.87,.044,-.021]],
      .0113,0xb172db,0xffceae,1,.29,9,4);
  }
  for (let j = 0; j < 4; j++) {
    const x = s*(-.024+.015*j), y = [.077,.081,.075,.065][j];
    palm.stroke([[x,.016,-.029],[x,.044,-.025],[x-s*.005,y,-.008],
      [x-s*.012,y+.003,.016],[x-s*.018,y-.009,.027]],
    .0088,0xffaf99,0xffd79f,1,.23,15,4,0,7);
  }
  palm.stroke([[s*.019,-.027,-.028],[s*.038,.001,-.007],[s*.032,.027,.018],
    [s*.003,.037,.034],[-s*.014,.036,.034]],.0106,0xe598be,0xffdaaa,1,.25,17,4,0,7);

  // Split brass boat with a lit bobbin running down the slot.
  for (const k of [-1,1]) {
    palm.stroke([[s*.014,-.127,.024],[k*.031,-.056,.035],[k*.035,0,.033],
      [k*.023,.068,.031],[-s*.015,.118,.014]],.0087,0xb36923,0xf4b54c,1,.42,28,1,0,7);
    palm.stroke([[s*.014,-.127,.023],[k*.038,-.056,.034],[k*.041,0,.033],
      [k*.029,.068,.032],[-s*.015,.118,.015]],.00155,gold,pearl,1.38,.33,24,0,.06);
  }
  palm.stroke([[s*.008,-.1,.027],[0,-.016,.032],[0,.056,.034],[-s*.009,.096,.025]],
    .0126,0x6f321b,gold,1.18,.69,22,1);
  for (let i = 0; i < 7; i++) {
    const y = (i-3)*.009;
    palm.stroke([[-.015,y-.001,.031],[0,y,.043],[.015,y+.001,.031]],.0039,
      i%2 ? pool : gold,pearl,1.12,.13,6,0,i%2 ? .07 : 0,5);
  }
  palm.mount();
}

function arm(parent: Group, light: Light, s: number, loose: Threads) {
  const shoulder = V(s*.176,1.354,-.012), elbow = V(), wrist = V(), grip = new Group();
  const upper = new Group(), fore = new Group();
  parent.add(grip,upper,fore);
  shuttle(grip,light,s);
  const a = .281, b = .253;
  for (const piece of [upper,fore]) {
    const sleeve = new Threads(piece, light);
    const top = piece === upper, span = top ? a : b;
    for (let i = 0; i < 26; i++) {
      const f = i/26, angle = f*turn, hem = i%5 === 0;
      sleeve.add((u,p) => {
        const z = angle + s*(top ? -.86 : 1.29)*u;
        const t = u*(span+(top ? .104 : .059))-(top ? .054 : .049);
        const cap = sqrt(max(.001,1-min(1,(t < 0 ? t/(top ? .054 : .049) : top ? max(0,t-span)/.05 : 0)**2)));
        const r = cap*(top ? .052+.018*sin(PI*u)+.009*sin(PI*u*2) : .056-.027*u+.011*sin(PI*u));
        p.set(r*sin(z),t,r*cos(z));
        return (hem ? .0031 : .0082-.0031*(top ? 0 : u))*(.27+.73*cap);
      },17,hem ? (i%2 ? pearl : pool) : [violet,lapis,cobalt,0x0167a2][i%4],
      hem ? gold : top ? 0x328cdc : 0x9b4ad4,hem ? 1.22 : .88,0,hem ? .101 : 0,5);
    }
    if (!top) {
      for (let j = 0; j < 5; j++) {
        sleeve.add((u,p) => {
          const angle = u*turn, r = .039+.0015*j;
          p.set(r*sin(angle),b-.022-.009*j+.006*cos(angle),r*cos(angle));
          return .004;
        },22,gold,pearl,1,j === 2 ? 0 : 1,j === 2 ? .12 : 0,5);
      }
    }
    sleeve.mount();
  }

  const dir = V(), pole = V(), x = V(), y = V(), z = V(), basis = new Matrix4();
  const orient = (part: Group, start: Vector3, end: Vector3) => {
    y.subVectors(end,start).normalize();
    x.set(y.y,-y.x,0).normalize();
    z.crossVectors(x,y);
    part.quaternion.setFromRotationMatrix(basis.makeBasis(x,y,z));
    part.position.copy(start);
  };
  // A second open sleeve hangs like a folded fan between the elbow and cuff.
  for (let i = 0; i < 14; i++) {
    const f = i/13;
    loose.add((u,p) => {
      const drop = sin(PI*u), k = .5-.5*cos(u*PI);
      p.lerpVectors(elbow,wrist,k);
      p.x += s*(.016*cos(PI*u*.5)+.026*drop*sin(turn*u+.6)+.024*f*drop);
      p.y -= (.105+.26*f)*drop;
      p.z += .054*cos(f*PI)-.04*drop+.045*sin(turn*u)*drop;
      return i%4 ? .0048 : .0027;
    },18,i%4 ? i%2 ? teal : cobalt : pearl,i%4 ? i%2 ? iris : rose : gold,
    i%4 ? .84 : 1.1,0,i%4 ? 0 : .1,4);
  }
  const rail = V();
  return {
    s, elbow, rail,
    place(px: number, py: number, pz: number, angle: number) {
      grip.rotation.set(-.11,s*-.15,angle,'ZXY');
      grip.position.set(px,py,pz);
      wrist.set(0,-.031,-.048).applyQuaternion(grip.quaternion).add(grip.position);
      rail.set(0,0,.049).applyQuaternion(grip.quaternion).add(grip.position);
      dir.subVectors(wrist,shoulder);
      const reach = min(dir.length(),a+b-.001);
      dir.normalize();
      pole.set(s,-.78,-.5);
      pole.addScaledVector(dir,-dir.dot(pole)).normalize();
      const l = (a*a-b*b+reach*reach)/(2*reach);
      elbow.copy(shoulder).addScaledVector(dir,l).addScaledVector(pole,sqrt(max(0,a*a-l*l)));
      orient(upper,shoulder,elbow);
      orient(fore,elbow,wrist);
    },
  };
}
type Arm = ReturnType<typeof arm>;

function brocade(bundle: Threads, left: Arm, right: Arm, light: Light) {
  let sag = 0, wide = 1, turnOver = 0, open = 1, ripple = 0;
  const up = V();
  const lanes = 12, picks = 30, selvage = .178;
  function ribbon(p: Vector3, u: number, v: number, depth: number) {
    const k = sin(PI*u);
    const h = .069*wide*(.49+.51*ease(0,selvage,min(u,1-u)));
    const angle = .11+turnOver*(2*u-1)+.13*sin(u*turn+light.time.value);
    p.lerpVectors(left.rail,right.rail,u);
    p.y -= sag*k;
    p.z += .037*k + .013*ripple*sin(3*PI*u-light.pick.value)*k;
    p.addScaledVector(up,v*h*cos(angle));
    p.z += v*h*sin(angle) + depth;
  }
  // Use exactly the same endpoint on both sides of each brass eye.
  function warp(p: Vector3, u: number, lane: number) {
    const w = (u-selvage)/(1-2*selvage)*picks;
    const k = ease(0,.14,min(u,1-u)), sign = lane%2 ? -1 : 1;
    ribbon(p,u,2*lane/lanes-1,sign*(.0036*cos(w*PI)*k+.013*(1-k)*sin(light.pick.value)));
    return k;
  }
  for (let i = 0; i <= lanes; i++) {
    const f = i/lanes, edge = i === 0 || i === lanes;
    const tint = edge ? pearl : i%2 ? 0xee7620 : 0xffbf29;
    bundle.add((u,p) => {
      const k = warp(p,u,i);
      return (.0025+(edge ? .0024 : .0018)*k)*open;
    },91,tint,edge ? pearl : gold,edge ? 1.46 : 1,2.01+.46*f,edge ? .24 : 0,4);
  }
  for (let j = 0; j <= picks; j++) {
    const u = selvage+j/picks*(1-2*selvage), sign = j%2 ? -1 : 1;
    bundle.add((v,p) => {
      ribbon(p,u,2*v-1,-sign*.0036*cos(v*lanes*PI));
      return .00485*open;
    },24,j%2 ? 0xffd261 : gold,j%2 ? gold : pearl,1,1.51+.46*u,0,4);
  }
  // Sleeves feed the rails directly. The two sheds part as the wrists turn.
  const spool = V();
  for (const hand of [left,right]) {
    for (let i = 0; i < 8; i++) {
      const f = i/7, a = hand.s, dye = [pool,gold,rose,pearl,teal,iris,gold,pool][i];
      const lane = Math.round(f*lanes);
      bundle.add((u,p) => {
        if (u === 0) warp(spool,a < 0 ? 0 : 1,lane);
        p.lerpVectors(hand.elbow,spool,u);
        p.z += .046*(1-u)+(.058+.033*f)*sin(PI*u);
        p.x += a*(.017*(1-u)+(.04+.009*f)*sin(PI*u));
        p.y += (.037-.074*f)*(1-u) - (.046+.111*f+.021*sin(light.pick.value+i*.42))*sin(PI*u);
        return i%3 ? .0024 : .0031;
      },23,dye,i%2 ? pearl : dye,1.28,0,i%3 ? .043 : .115,4);
    }
  }
  // When a choice is pending, a single open lozenge lifts out of the pattern.
  const waiting = V();
  for (const s of [-1,1]) {
    for (let j = 0; j < 3; j++) {
      bundle.add((u,p) => {
        const h = light.amber.value, a = .14*h*(1-j*.14);
        ribbon(waiting,.5,1,.006);
        p.copy(waiting);
        p.x += s*a*(.49-abs(.5-u));
        p.y += u*a;
        p.z += .02*h*sin(PI*u);
        return .0036*h;
      },10,j === 1 ? pearl : gold,gold,1.28,2,0,5);
    }
  }
  return (drop: number, breadth: number, twist: number, stretch: number, voice: number) => {
    sag = drop;
    wide = breadth;
    turnOver = twist;
    open = stretch;
    ripple = voice;
    up.set(left.rail.y-right.rail.y,right.rail.x-left.rail.x,0).normalize();
  };
}

export function create(): Candidate {
  const root = new Group(), body = new Group(), head = new Group();
  const light = lighting();
  root.add(body);
  body.add(head);
  head.position.set(0,1.577,.005);
  likeness(head,light);
  train(body,light);
  bodice(body,light);
  const working = new Threads(body,light);
  const left = arm(body,light,-1,working), right = arm(body,light,1,working);
  const draw = brocade(working,left,right,light);
  const refresh = working.mount(true);
  return { root, update(frame) {
    const { weight: w, reduced, presence, travel, look } = frame;
    const hear = w.listening, think = w.thinking, tell = w.speaking, need = w['needs-you'];
    const yes = w.approved, gone = w.unbound, rest = w.idle;
    const t = reduced ? 1.31 : frame.time;
    const beat = reduced ? 0 : frame.beat, voice = reduced ? .52*tell : frame.voice;
    const arrive = ease(0,.94,presence);
    root.visible = presence > .001;
    root.updateWorldMatrix(true,false);
    light.rig.value.copy(root.matrixWorld).invert();
    light.day.value = 1-frame.night;
    light.grow.value = arrive;
    light.time.value = t;
    light.mint.value = yes;
    light.amber.value = need;
    light.away.value = gone;
    light.lips.value = voice;
    light.wind.value.set(reduced ? 0 : Math.tanh(travel.x),0,reduced ? 0 : Math.tanh(travel.z));
    const air = sin(t*1.68), shuttle = sin(1.79*t+.7), quick = sin(t*3.26);
    light.pick.value = t*1.3 + .51*shuttle + .92*think*quick + .96*voice;
    light.blink.value = (1-(reduced ? 0 : .99*bell(((t+.3)%4.93-4.29)/.076)))*(1-.76*gone-.32*think);
    light.smile.value = .23+.67*yes+.21*tell;
    body.position.y = .007*air+.009*beat-.031*(1-arrive);
    body.rotation.set(.024*hear+.019*think+.025*light.wind.value.z,
      .049*sin(t*.66)*rest+(reduced ? 0 : .22*hear*look.yaw)-.14*think+.091*need+2.42*gone-.31*(1-arrive),
      -.008*air-.024*light.wind.value.x+.016*hear,'YXZ');
    const gaze = reduced ? 0 : .21*rest+.79*hear+.59*tell+.47*yes+.62*need;
    head.rotation.set(
      .055+.067*rest+.043*air*rest+.28*think+.09*gone+.14*yes*beat-.054*voice+look.pitch*gaze,
      -.079+.11*shuttle*rest+.25*think+.18*quick*think-.08*need+look.yaw*gaze,
      -.042-.145*hear+.089*think+.067*need+.02*air,'YXZ');

    const spread = .294+.027*shuttle*rest+.06*hear-.082*think+.057*tell+.033*voice
      -.047*need+.057*yes-.241*gone-.13*(1-arrive)*(1-gone);
    const mid = .018*shuttle*rest-.048*think+.026*tell-.153*gone;
    const y = 1.14+.022*air*rest-.052*hear+.063*think+.039*tell+.058*voice+.018*need
      +.108*yes+.043*beat*yes-.103*gone;
    const slope = (.092+.048*cos(t*1.79))*rest-.022*hear+(.169+.043*quick)*think
      +(-.092+.027*shuttle)*tell+.012*need-.014*yes-.044*gone;
    const z = .269+.012*air-.048*hear-.01*think+.071*need+.019*yes-.115*gone;
    const tilt = Math.atan2(slope,spread);
    left.place(mid-spread,y-slope,z-.024*shuttle-.038*think,tilt-.096-.1*shuttle*rest);
    right.place(mid+spread,y+slope,z+.015*shuttle+.037*think,tilt+.092+.1*shuttle*rest);
    draw((.096-.031*shuttle)*rest+.025*hear+.049*think+.061*tell-.054*voice+.077*need
      -.093*yes-.013*yes*beat+.026*gone,
    (1+.19*need+.16*yes-.21*think-.72*gone)*(.68+.32*arrive),.33*rest*shuttle+.63*think*quick+.3*tell,
    1-ease(.53,.99,gone),voice);
    refresh();
  } };
}
