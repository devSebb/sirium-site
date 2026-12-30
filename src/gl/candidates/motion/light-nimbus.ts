import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, DoubleSide,
  Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh, ShaderMaterial, Vector3,
  type Material,
} from 'three';
import { TONE, finish, type Candidate } from '../kit';

const { sin, cos, PI, pow, abs, sqrt } = Math;
const { lerp, smoothstep: step, clamp } = MathUtils;
const turn = 2 * PI;
const point = (x: number, y: number, z: number) => new Vector3(x, y, z);
type Path = (t: number) => Vector3;
type Surface = (u: number, v: number) => Vector3;
const path = (...knots: number[][]): Path => {
  const curve = new CatmullRomCurve3(knots.map(([x, y, z]) => point(x, y, z)));
  return t => curve.getPoint(t);
};
const group = (parent: Group, x = 0, y = 0, z = 0) => {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};

const Silk = 0, Brass = 1, Ice = 2, Awning = 3, Paper = 4, Drop = 5, Ray = 6, Fold = 7, Opal = 8;

// Cut all panels and piping that move together from one indexed mesh.
class Cut {
  private positions: number[] = [];
  private ink: number[] = [];
  private normals: number[] = [];
  private triangles: number[] = [];

  panel(across: number, along: number, kind: number, surface: Surface) {
    const data = this.positions, start = data.length / 3;
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) {
      const u = i / across, v = j / along;
      const p = surface(u, v);
      data.push(p.x, p.y, p.z);
      this.ink.push(u, v, kind);
      if (j && i) {
        const a = start + j * (across + 1) + i;
        this.triangles.push(a - across - 2, a - across - 1, a, a - across - 2, a, a - 1);
      }
    }
    // Grid tangents keep highlights smooth across a seam, including a rolled
    // cuff or the back of a rib. No second walk over the indexed triangles.
    const stride = 3 * (across + 1);
    for (let j = 0; j <= along; j++) {
      const row = 3 * start + j * stride, end = row + stride - 3;
      const loop = abs(data[row] - data[end]) + abs(data[row+1] - data[end+1])
        + abs(data[row+2] - data[end+2]) < 1e-6;
      for (let k = row; k <= end; k += 3) {
        const a = k > row ? k - 3 : loop ? end - 3 : k;
        const b = k < end ? k + 3 : loop ? row + 3 : k;
        const c = j === 0 ? k : k - stride, d = j === along ? k : k + stride;
        const x = data[b] - data[a], y = data[b+1] - data[a+1], z = data[b+2] - data[a+2];
        const dx = data[d] - data[c], dy = data[d+1] - data[c+1], dz = data[d+2] - data[c+2];
        const nx = y * dz - z * dy, ny = z * dx - x * dz, nz = x * dy - y * dx;
        const length = sqrt(nx * nx + ny * ny + nz * nz);
        if (length < 1e-11) this.normals.push(0, j ? 1 : -1, 0);
        else this.normals.push(nx / length, ny / length, nz / length);
      }
    }
  }

  cord(spine: Path, radius: number | ((v: number) => number), kind = Brass, n = 24, sides = 5, flat = 1) {
    let side = point(0, 0, 1), up = point(0, 0, 0), p = up;
    this.panel(typeof radius === 'number' && radius <= .0026 ? 4 : sides, Math.max(1, Math.ceil(n * .83)), kind, (u, v) => {
      if (u === 0) {
        p = spine(v);
        const tangent = spine(Math.min(1, v + .0002)).sub(spine(Math.max(0, v - .0002))).normalize();
        if (abs(tangent.dot(side)) > .999) side = point(0, 1, 0);
        up.crossVectors(tangent, side).normalize();
        side.crossVectors(up, tangent).normalize();
      }
      const r = typeof radius === 'number' ? radius : radius(v);
      return p.clone().addScaledVector(side, flat * r * cos(turn * u)).addScaledVector(up, r * sin(turn * u));
    });
  }

  bead(p: Vector3, x: number, y = x, z = x, kind = Brass, taper = 0) {
    const fine = x > .021;
    this.panel(fine ? 16 : 9, fine ? 12 : 6, kind, (u, v) => {
      const a = turn * u, h = -cos(PI * v), w = sin(PI * v) * (1 - h * taper);
      return point(p.x + x * sin(a) * w, p.y + h * y, p.z + z * cos(a) * w);
    });
  }

  sew(parent: Group, material: Material, order: number) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('ink', new Float32BufferAttribute(this.ink, 3));
    geometry.setIndex(this.triangles);
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    parent.add(mesh);
  }
}

const uniforms = () => ({
  clock: { value: 0 }, arrival: { value: 1 }, night: { value: 0 },
  amber: { value: 0 }, mint: { value: 0 }, word: { value: 0 },
  wind: { value: 0 }, draft: { value: 0 }, fold: { value: 0 }, spread: { value: 0 },
  curl: { value: 0 }, rest: { value: 0 }, gather: { value: 0 },
  fanTip: { value: new Vector3() }, local: { value: new Matrix4() }, eaves: { value: new Matrix4() },
  gold: { value: new Color(TONE.light) }, pearl: { value: new Color(TONE.lightHot) },
  yes: { value: new Color(TONE.mint) },
});
type Lighting = ReturnType<typeof uniforms>;
const shared = /* glsl */`
  uniform float clock, arrival, night, amber, mint, word, wind, draft, fold, spread, curl, rest, gather;
  uniform vec3 gold, pearl, yes, fanTip;
  uniform mat4 local;
  vec3 weather(vec3 c) {
    c = mix(c, vec3(1., .32, .028), amber);
    return mix(c, yes, mint);
  }
  float reveal(float y) {
    return smoothstep(-.23, .04, arrival * 2.13 - .22 - y);
  }`;

// 'cut' identifies a moving piece. The sleeve turns at a soft elbow and the
// ribs of the fan rotate around their own pin, keeping the paper pleated.
function projection(light: Lighting, cut = 0) {
  const material = new ShaderMaterial({
    uniforms: light, defines: { CUT: cut }, transparent: true, side: DoubleSide,
    depthWrite: false, toneMapped: false,
    vertexShader: shared + /* glsl */`
      attribute vec3 ink;
      varying vec3 stitch, P, N, eye;
      varying float front;
      mat2 roll(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
      void main() {
        vec3 p = position, n = normal;
        front = 1.;
        #if CUT == 1
          float drape = 1. - smoothstep(.11, 1.12, p.y);
          p.x += drape * (.042 * sin(2.8 * p.y + clock * 1.55 + p.z * 4.) - wind * .066);
          p.z += drape * (.024 * sin(5. * p.x + clock * 1.92 + p.y * 4.) - draft * .044);
          p.xz *= 1. - drape * fold * .46;
        #elif CUT == 2
          float bend = smoothstep(.27, .56, ink.y);
          p.yz = roll(curl * bend) * p.yz;
          n.yz = roll(curl * bend) * n.yz;
        #elif CUT == 3
          float a = atan(p.x, p.y);
          p.xy = roll(a * (1. - spread)) * p.xy;
          n.xy = roll(a * (1. - spread)) * n.xy;
          p.z *= .44 + spread * .56;
        #endif
        vec4 view = modelViewMatrix * vec4(p, 1.);
        stitch = ink;
        #if CUT == 1
          if (p.z > .06) front = .22 + .78 * smoothstep(-.38,.4,normalize(normalMatrix[2]).z);
        #elif CUT == 3
          if (ink.z == 4.) stitch.x = .5 + a / 2.28;
        #endif
        P = (local * modelMatrix * vec4(p, 1.)).xyz;
        N = normalize(normalMatrix * n);
        eye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: shared + /* glsl */`
      varying vec3 stitch, P, N, eye;
      varying float front;
      float glint(float x, float width) {
        return 1. - smoothstep(0., width, abs(fract(x) - .5));
      }
      void main() {
        vec3 n = normalize(N), e = normalize(eye);
        if (dot(n,e) < 0.) n *= -1.;
        float rim = pow(1. - clamp(dot(n, e),0.,1.), 2.);
        float lit = .5 + .5 * dot(n, normalize(vec3(-.74,.62,.35)));
        float spec = pow(max(0., dot(n, normalize(vec3(-.42,.22,1.)))), 16.);
        float h = P.y;
        float u = stitch.x, v = stitch.y, k = stitch.z;
        float wave = glint(h * .86 - clock * .205 + .045 * sin(P.x * 8. + clock), .09);
        float run = glint(v * 1.18 - clock * .32 + u * .035, .13);
        float hem = min(min(u, 1.-u), min(v, 1.-v));
        float edge = 1. - smoothstep(.001, .003 + fwidth(hem), hem);
        #if CUT == 1
          if (k < .5 && h > .99) edge *= .15;
        #endif
        vec3 cold = vec3(.36,.91,1.);
        vec3 hot = weather(gold);
        vec3 col;
        float alpha;
        if (k > 7.5) {
          // Honey-coloured glass around the light inside the crook.
          float spot = pow(max(0.,dot(n,normalize(vec3(-.53,.39,.85)))),38.);
          float core = exp(-10. * (v - .41) * (v - .41));
          col = weather(mix(vec3(.89,.24,.025),pearl, .35 + .52 * core)) * (.58 + .46 * lit);
          col += hot * (rim + .27 * wave + .17 * word) + pearl * (spot + .23 * pow(rim,.32));
          alpha = .93;
        } else if (k < .5 || abs(k - 3.) < .5 || k > 6.5) {
          bool awning = k > 2.5 && k < 3.5;
          bool lapel = k > 6.5;
          float weft = sin((h - clock * .024) * 550.);
          float fibre = glint(u * (awning ? 16. : 68.) + .14 * sin(v * 10. - clock), .058);
          float density = .072 + .65 * lit * lit + .063 * weft + wave * .39 + fibre * .215;
          float lustre = spec * .55 + rim * 1.35 + edge * .71;
          float hue = .5 + .5 * sin(9. * h + 4. * P.z + sin(7. * P.x - clock));
          vec3 body = mix(vec3(.026,.115,.34), vec3(.032,.51,.63), hue);
          col = body * density + vec3(.011,.023,.057);
          col += cold * (lustre * .78 + density * .14 + .14 * word);
          if (lapel) col = col * .8 + vec3(.01,.042,.067);
          if (awning) {
            col += hot * (.37 * pow(v, 5.) + .2 * run);
            col *= .64 + .5 * v;
          }
          col = mix(col, weather(col), .47);
          alpha = (awning ? .37 : lapel ? .83 : .49) + .38 * lustre + wave * .16 + density * .14;
          #if CUT == 1
            alpha *= .82 + .18 * smoothstep(.26, .77, h);
          #endif
        } else if (k < 2.5) {
          vec3 core = k < 1.5 ? hot : weather(cold);
          col = core * (.64 + .63 * lit + wave + run + word) + (spec + run * .4 + .27 * rim) * pearl;
          alpha = .76 + run * .2;
        } else if (k < 4.5) {
          vec3 creases = normalize(cross(dFdx(eye),dFdy(eye)));
          float pleat = .15 + .83 * abs(dot(creases,normalize(vec3(.82,.32,.45))));
          float print = glint(v * 3.35 + .18 * cos(u * 75.398), .045);
          float chase = glint(u * .87 - clock * .39, .12);
          col = mix(vec3(.7,.16,.027), pearl, pleat) + hot * (print + chase + word + .12);
          col = mix(col, weather(col), .74);
          alpha = .51 + .21 * pleat + .2 * print + .18 * chase;
        } else if (k < 5.5) {
          col = mix(weather(pearl), hot, rim) * (1.15 + word + wave);
          alpha = .98;
        } else {
          float shaft = pow(max(0., sin(3.14159 * u)), 2.);
          float fleck = glint(u * 4.3 + .13 * sin(clock + h), .1);
          alpha = shaft * (.035 + .065 * wave + .091 * fleck) * sin(v * 2.96);
          col = mix(weather(cold), hot, smoothstep(1., 1.68, h));
        }
        float crest = (1. - smoothstep(0., .15, abs(h + .22 - arrival * 2.13))) * (1. - smoothstep(.93,1.,arrival));
        // A rain-lit outline precedes the rising sheet of light.
        float outline = smoothstep(.18,.78,arrival) * (k > .5 && k < 2.5 ? .72 : .24);
        gl_FragColor = vec4(col * (1. + night * .12) + crest * hot,
          clamp(alpha, 0., 1.) * max(reveal(h),outline) * front * (1. - rest * .35));
        #include <colorspace_fragment>
      }`,
  });
  material.forceSinglePass = true;
  return material;
}

// A continuous spring of burnished metal carries both the rail and the awning.
function stand(frame: Group, dome: Group, hanger: Group, metal: Material, silk: Material) {
  const foot = new Cut(), spine = new Cut(), gilt = new Cut(), eaves = new Cut();
  const back = path([-.266,.034,-.112],[-.236,.125,-.186],[-.281,.343,-.241],
    [-.41,.747,-.194],[-.431,1.082,-.072],[-.365,1.357,-.081],
    [-.205,1.575,-.068],[0,1.764,0]);
  const width = (v: number) => .014 + .014 * sin(PI * v) + .047 * pow(1 - v, 12);
  spine.cord(back, width, Brass, 88, 18, .56);
  for (const s of [-1, 1]) {
    gilt.cord(v => back(v).add(point(.55 * s * width(v), 0, .5 * width(v))), .0017, Brass, 70);
    gilt.cord(v => back(v).add(point(0, 0, s * .584 * width(v))), .0025, Ice, 70);
  }
  foot.bead(point(-.26,.027,-.11), .123,.026,.115);
  foot.bead(point(-.26,.045,-.11), .076,.028,.074);
  for (let j = 0; j < 3; j++) {
    const w = .16 + .112 * j;
    const arc = (v: number) => turn * (.07 + v * .8 + .19 * j);
    gilt.cord(v => point(-.237 + j * .085 + w * sin(arc(v)), .012 + .004 * j,
      -.1 + .02 * j + .71 * w * cos(arc(v))), v => .0026 * sin(PI * v), j === 1 ? Ice : Brass, 56);
  }
  spine.cord(t => point(-.016 * (1 - t), 1.606 + .16 * t, -.025 * (1 - t)), .0085, Brass, 1, 12);
  spine.bead(point(-.016,1.655,-.025),.028,.028,.017);
  foot.sew(frame, metal, 0);
  spine.sew(frame, metal, 0);
  gilt.sew(frame, silk, 6);

  const canopy = new Cut(), struts = new Cut();
  const count = 9, gap = .99;
  const sail = (i: number, u: number, v: number) => {
    const a = gap + (turn - 2 * gap) * (i + u) / count;
    const scallop = sin(u * PI);
    const r = v * (.522 - .032 * scallop * v);
    return point(r * sin(a), -.246 * pow(v, 1.99) - .03 * v + scallop * v * (.048 - .021 * v)
      + .058 * v * sin(a) + .021 * v * cos(a), r * cos(a));
  };
  for (let i = 0; i < count; i++) {
    const gore: Surface = (u, v) => sail(i, u, .036 + .955 * v);
    canopy.panel(16, 23, Awning, gore);
    for (const r of [1, .96, .932]) {
      eaves.cord(t => sail(i, t, r), r === 1 ? .003 : .00115, r === .96 ? Ice : Brass, 22);
    }
    for (let j = 1; j < 4; j++) {
      const u = j / 4;
      eaves.cord(v => sail(i, u, .64 + v * .28), .00075, Ice, 8, 4);
    }
  }
  for (let i = 0; i <= count; i++) {
    const rib = (t: number) => sail(i, 0, t);
    const tip = rib(1);
    struts.cord(rib, v => .007 - v * .004, Brass, 28, 8);
    const support = rib(.572);
    if (i % 3 === 0) struts.cord(v => point(0,-.104,0).lerp(support, v), .0023, Brass, 1);
    eaves.cord(t => rib(t).add(point(0,.005,0)), .0024, Brass, 26);
    eaves.bead(tip, .008,.012,.008);
    eaves.bead(tip.clone().add(point(0,-.024,0)), .0048,.012,.0048, Drop, .68);
  }
  struts.bead(point(0,-.012,0), .048,.021,.048);
  struts.bead(point(0,.013,0),.024,.02,.024);
  eaves.bead(point(0,.035,0),.013,.029,.013, Drop, .7);
  canopy.sew(dome, silk, 2);
  struts.sew(dome, metal, 0);
  eaves.sew(dome, silk, 7);

  // An open crook frames a single suspended drop. Its split tails form the
  // two shoulder blades, with the folded side exposed above the storm flap.
  const rail = new Cut(), inlay = new Cut();
  const hook = path([-.03,1.403,0],[-.031,1.428,0],[-.1,1.506,0],
    [-.106,1.57,0],[-.069,1.624,-.008],[-.016,1.64,-.024],
    [.052,1.609,-.008],[.069,1.545,0],[.046,1.51,.011],[.024,1.519,.014]);
  rail.cord(hook, v => .009 + .007 * (1-v) + .002 * cos(v * turn), Brass, 68, 14);
  inlay.cord(v => hook(v).add(point(0,0,.01 + .009 * (1-v))), .00275, Brass, 60);
  rail.bead(hook(1),.014);
  rail.bead(point(-.03,1.419,0),.039,.023,.035);
  inlay.cord(v => point(-.023, 1.585 + v * .047, 0), .0018, Brass, 2);
  inlay.bead(point(-.023,1.552,0),.029,.048,.029, Opal, .61);
  for (const s of [-1, 1]) {
    const arm = path([-.03,1.42,0],[-.03 + .063*s,1.385,-.004],
      [-.03 + .174*s,1.355,-.011],[-.03 + .226*s,1.32,-.008],[-.03 + .222*s,1.291,.004]);
    rail.cord(arm, v => .013 + .009 * sin(PI * v), Brass, 31, 14, .78);
    inlay.cord(v => arm(v).add(point(0,.003,.016)), .002, Brass, 26);
    rail.bead(arm(1), .018,.017,.02);
  }
  rail.cord(t => point(-.255 + t * .447,1.292 - .018 * sin(PI * t),-.01), .006, Brass, 16);
  rail.sew(hanger, metal, 0);
  inlay.sew(hanger, silk, 7);
}

function tailor(hanger: Group, silk: Material) {
  const cloth = new Cut(), seams = new Cut(), collar = new Cut(), hardware = new Cut();
  // The open circumference pinches under the belt, then turns inside out
  // along the two front edges. The long side collects in the lee of the rail.
  function wrap(u: number, v: number, ease = 0) {
    const skirt = step(v, .33, 1), waist = step(v, 0, .34);
    const gap = .54 - .83 * step(v, 0, .266) + .71 * skirt;
    const a = PI + (u * 2 - 1) * (PI - gap) - .19 * skirt;
    const x = sin(a), z = cos(a);
    const creases = (.012 + .03 * skirt) * (.68 * sin(8 * a + 1.8 * v) + .35 * cos(13 * a - 2 * v)
      + .24 * sin(5 * a + v * 7)) * (.26 + .74 * abs(waist - skirt - 1));
    const pinch = sin(v * PI * 9 + a * 3) * .008 * (1 - step(v, .3, .48));
    const radius = creases + ease + pinch;
    const rx = .215 - .062 * waist + .126 * skirt;
    const rz = .088 + .018 * sin(v * PI * 2) + .085 * skirt;
    const hem = .125 * x + .04 * z + .022 * sin(a * 5 + 1.2);
    return point(-.031 + .008 * v - .047 * sin(v * 1.59 * PI) + x * (rx + radius),
      1.337 - 1.012 * v - .035 * x * x * (1 - waist) + skirt * hem + .022 * sin(a + 1.3) * v,
      -.009 - .018 * v + .027 * sin(v * turn) + z * (rz + radius) + .035 * x * skirt);
  }
  cloth.panel(92, 48, Silk, wrap);
  for (const h of [.974, 1]) seams.cord(u => wrap(u,h,.001), h === 1 ? .0027 : .0011, h === 1 ? Ice : Brass, 144);
  for (const u of [0,.237,.49,.51,.763,1]) {
    const edge = u === 0 || u === 1;
    const from = u === 0 ? .616 : edge ? .37 : .185;
    seams.cord(t => wrap(u,lerp(from,1,t),.002), edge ? .0027 : .0011, edge ? Brass : Ice, 40);
  }
  // A second projected lining floats clear of the shell at the vent.
  for (const s of [0, 1]) {
    const lining: Surface = (u,v) => {
      const t = .41 + .59 * v;
      const p = wrap(s === 0 ? u * .32 : 1 - u * .32,t,-.027);
      p.y -= (.057 + .025 * sin(u * PI * 5)) * v;
      p.x -= (s === 0 ? .044 : .082) * v;
      return p;
    };
    cloth.panel(32, 20, Silk, lining);
    seams.cord(u => lining(u, 1),.0019,Ice,56);
  }
  // The hanging belt has its own curl and a turned-back end.
  const tie = path([-.181,.977,.096],[-.207,.94,.11],[-.22,.83,.163],
    [-.265,.74,.172],[-.346,.647,.124],[-.368,.54,.096]);
  const tail: Surface = (u, v) => {
    const a = 1.4 * sin(v * 6 + .7);
    return tie(v).add(point(.046 * (u - .5) * cos(a), .011 * (u - .5), .046 * (u - .5) * sin(a)));
  };
  cloth.panel(6,32,Fold,tail);
  for (const u of [0,1]) seams.cord(t => tail(u,t),.0019,Brass,40);
  seams.cord(t => tail(t,1),.0026,Brass,6);

  const belt: Surface = (u, v) => wrap(u, .32 + .053 * v, .015);
  collar.panel(92, 5, Fold, belt);
  for (const v of [0,1]) seams.cord(t => belt(t,v), .0023,Brass,108);
  const buckle = (t: number) => {
    const a = turn * t;
    const box = (q: number) => Math.sign(q) * pow(abs(q),.38);
    return point(-.102 + .049 * box(cos(a)),.975 + .032 * box(sin(a)), .151);
  };
  hardware.cord(buckle,.005,Brass,40,8);
  hardware.cord(t => point(-.143 + t * .054,.975,.154),.0028,Brass,2);

  // Back yoke, left storm shield and right epaulet turn over the shoulder.
  for (const [start, end, length] of [[.20,.80,.158], [0,.256,.189], [.75,1,.128]]) {
    const flap: Surface = (u,v) => {
      const a = lerp(start, end, u), q = v * (length + .038 * sin(u * PI));
      return wrap(a, q, .008 + .017 * v * v);
    };
    collar.panel(42,12,Silk,flap);
    const from = start === 0 ? .43 : 0, to = end === 1 ? .56 : 1;
    seams.cord(u => flap(lerp(from,to,u),1), .0021,Ice,36);
  }
  const band: Surface = (u,v) => {
    const a = (.255 + 1.49 * u) * PI;
    return point(-.03 + (.099 + .059 * v) * sin(a), 1.398 - .094 * v - .017 * cos(a),
      (.082 + .032 * v) * cos(a));
  };
  collar.panel(55, 12, Fold, band);
  seams.cord(t => band(t,0), .003,Brass,54);
  seams.cord(t => band(t,1), .002,Ice,54);

  for (const s of [-1,1]) {
    const cap: Surface = (u,v) => {
      const d = .062 + .159 * u;
      const a = PI * v;
      return point(-.03 + s * d, 1.35 - .048 * u + .026 * sin(a) - .023 * cos(a) ** 2,
        (.092 - .054 * u * u) * cos(a));
    };
    collar.panel(14,16,Silk,cap);
    seams.cord(v => cap(1,v), .0023, Ice, 24);
    const notch = (d: number, y: number, z: number) => [-.03 + s * d, y, z];
    const inner = path(notch(.057,1.387,.055), notch(.065,1.309,.109),
      notch(.042,1.196,.136), notch(.009,1.14,.148), notch(s * -.038,1.066,.14));
    const outer = path(notch(.116,1.366,.027), notch(.159,1.262,.084),
      notch(.111,1.276,.109), notch(.149,1.229,.113), notch(s * -.038,1.066,.14));
    const lapel: Surface = (u,v) => {
      const p = inner(v).lerp(outer(v),u);
      p.z += (.038 * sin(PI * u) * (1-v) + (s === -1 ? .016 : .004)) * (1 - v * .24);
      return p;
    };
    collar.panel(12,48,Fold,lapel);
    for (const u of [0,1]) seams.cord(v => lapel(u,v), .0027, u === 0 ? Brass : Ice,60);
    seams.cord(u => lapel(u,0),.0029, Brass,14);

    // Raised button lips with a tiny pearl inset.
    for (const v of [.235,.304,.425,.523,.621]) {
      const p = wrap(s < 0 ? .104 : .896, v, .005);
      p.z += .012;
      hardware.bead(p,.013,.013,.006,Brass);
      hardware.bead(p.clone().add(point(0,0,.006)),.006,.006,.002,Drop);
    }
    const tab: Surface = (u,v) => point(-.03 + s * (.097 + v * .136),
      1.365 - .057 * v + .012 * sin(v * PI) - .018 * pow(2 * u - 1, 2),
      -.072 + u * .148 + .009 * sin(v * PI));
    collar.panel(9, 15, Fold, tab);
    for (const u of [0,1]) seams.cord(v => tab(u,v),.002,Brass,20);
    hardware.bead(tab(.5,.23),.015,.008,.014);
  }
  cloth.sew(hanger,silk,3);
  collar.sew(hanger,silk,5);
  seams.sew(hanger,silk,6);
  hardware.sew(hanger,silk,7);
}

function offer(elbow: Group, wrist: Group, fan: Group, light: Lighting, metal: Material, silk: Material) {
  const sleeve = new Cut(), band = new Cut(), pin = new Cut();
  // Sleeve cap, compressed elbow folds and a flared cuff, cut on the bias.
  const centre = path([-.078,.378,.015],[-.065,.338,.016],[-.053,.227,.014],
    [-.021,.091,.006],[-.004,.026,.013],[0,.002,.064],[0,0,.114],[0,0,.179],[0,0,.232],[0,0,.26]);
  const surface: Surface = (u,v) => {
    const p = centre(v);
    const a = turn * u, b = .5 * PI * step(v,.34,.584);
    const dart = .007 * sin(5 * a + 4 * v) + .003 * cos(a * 9 - v * 2.5);
    const elbowPleat = .011 * sin(v * 62 + sin(a) * 2.4) * Math.exp(-120 * (v - .46) ** 2);
    const width = (.094 - .029 * step(v,.15,.56) + .012 * step(v,.63,.96) + dart + elbowPleat)
      * sqrt(1 - (1 - step(v,0,.146)) ** 2);
    return p.add(point(width * sin(a), width * cos(a) * sin(b), width * cos(a) * cos(b)));
  };
  sleeve.panel(36,64,Silk,surface);
  for (const u of [.16,.66]) sleeve.cord(t => surface(u,t), .0021,Ice,52);
  for (const [z,r,w] of [[.19,.077,.034],[.25,.082,.019]]) {
    const cuff: Surface = (u,v) => point(r * sin(turn * u),r * cos(turn * u),z + (v - .5) * w);
    band.panel(40,4,Fold,cuff);
    for (const v of [0,1]) band.cord(t => cuff(t,v),.0025,Brass,44);
  }
  band.bead(point(.076,.019,.19),.009,.016,.016);
  const stalk = path([0,0,.19],[0,0,.267],[0,-.016,.301],[0,0,.324]);
  pin.cord(stalk,.009,Brass,22,10);
  pin.bead(stalk(1),.031,.031,.022);
  band.bead(point(0,0,.344),.016,.016,.006,Drop);
  sleeve.sew(elbow,projection(light,2),4);
  band.sew(wrist,silk,7);
  pin.sew(wrist,metal,0);

  const vanes = new Cut(), ribs = new Cut();
  const at = (u: number, r: number, d: number) => {
    const a = (u - .5) * 2.28;
    return point(sin(a) * r, cos(a) * r, d * r + .024 * sin(PI * r / .218));
  };
  const blades = 12;
  for (let i = 0; i < blades; i++) {
    const paper: Surface = (u,v) => at((i + u) / blades, .063 + v * (.143 + .008 * sin(PI * u)),
      .058 * (1 - 2 * abs(2 * u - 1)));
    vanes.panel(2,12,Paper,paper);
    for (const v of [0,.88,1]) ribs.cord(t => paper(t,v),v === 1 ? .00185 : .0011, v === .88 ? Ice : Brass,8,4);
  }
  for (let i = 0; i <= blades; i++) {
    const radial = (v: number) => at(i / blades, .013 + .199 * v,-.055);
    ribs.cord(radial, i === 0 || i === blades ? .0037 : .0018,Brass,12,6);
    ribs.bead(radial(1), .0039,.005,.0039,Drop);
  }
  const paper = projection(light,3);
  vanes.sew(fan,paper,8);
  ribs.sew(fan,paper,9);
}

// Water leaves the floor in narrow parabolic streams. An outer curtain feeds
// the open gores, and the shorter showers meet the moving fan at its hinge.
function shower(parent: Group, light: Lighting) {
  const rain = new BufferGeometry(), random: number[] = [], triangles: number[] = [], corners: number[] = [];
  let seed = 435;
  const next = () => ((seed = Math.imul(1664525,seed) + 1013904223 >>> 0) / 4294967296);
  for (let i = 0; i < 730; i++) {
    const a = next(), b = next(), c = next(), j = i * 4;
    for (let k = 0; k < 4; k++) {
      corners.push(k % 2 ? 1 : -1,k < 2 ? 0 : 1,0);
      random.push(a,b,c,i / 730);
    }
    triangles.push(j,j+1,j+2,j+2,j+1,j+3);
  }
  rain.setAttribute('position',new Float32BufferAttribute(corners,3));
  rain.setAttribute('seed',new Float32BufferAttribute(random,4));
  rain.setIndex(triangles);
  const mat = new ShaderMaterial({
    uniforms:light, transparent:true, depthWrite:false, toneMapped:false, side: DoubleSide,
    vertexShader:shared + /* glsl */`
      uniform mat4 eaves;
      attribute vec4 seed;
      varying vec4 drop;
      vec3 trajectory(float t) {
        float a = .99 + 4.303185 * seed.x;
        float w = sin(3.14159 * t);
        float s = sin(a);
        float r = .44 + .085 * seed.y - .092 * w + .028 * sin(6.283 * t + a + clock * .61);
        r += w * w * .043 * sin(3.4 * t + seed.z * 6.28);
        vec3 p;
        if (seed.w > .63 && seed.w < .88) {
          float phi = 6.283185 * seed.x;
          vec3 source = vec3(.31 + .158 * cos(phi), .03, .19 + .12 * sin(phi));
          p = mix(source, fanTip, vec3(t * t, t, t * t));
          p.xz += (.044 + .045 * gather) * w * vec2(sin(4. * t + phi + clock),cos(4. * t + phi + clock));
        } else if (seed.w >= .88) {
          float phi = seed.x * 6.283185;
          p = vec3(-.083 + .301 * cos(phi),.015 + t * (.38 + .16 * cos(phi)), -.02 + .155 * sin(phi));
          p.x -= wind * .058 * t;
        } else {
          float scallop = sin(3.141593 * fract(9. * seed.x));
          float radius = .522 - .032 * scallop;
          float h = -.276 + .027 * scallop + .058 * s + .021 * cos(a);
          vec3 tip = (eaves * vec4(s * radius, h, cos(a) * radius, 1.)).xyz;
          p.xz = mix(vec2(s * r, cos(a) * r - .023), tip.xz, smoothstep(.55, 1., t));
          p.y = mix(.028, tip.y, t);
        }
        return p;
      }
      void main() {
        float t = fract(seed.z + clock * (.15 + seed.y * .23));
        float width = (.00156 + .0028 * pow(seed.y, 3.)) * length(modelViewMatrix[0].xyz);
        float len = mix(.018, .093, pow(seed.z, 1.4)) * (.64 + seed.y * .75);
        if (seed.w > .63) len *= .75;
        float along = position.y;
        float x = position.x;
        vec3 p = trajectory(max(0., t - (1. - along) * len));
        vec4 q = modelViewMatrix * vec4(p,1.);
        vec2 tangent = (modelViewMatrix * vec4(trajectory(t) - trajectory(t - .004),0.)).xy;
        vec2 side = normalize(vec2(tangent.y, -tangent.x));
        q.xy += x * side * width * (.39 + .61 * along);
        drop = vec4(x, along, seed.y,
          smoothstep(.0,.08,t) * (1. - smoothstep(.964,1.,t)) * reveal(p.y - arrival * .68) * (.9 - .59 * rest));
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader:shared + /* glsl */`
      varying vec4 drop;
      void main() {
        float head = smoothstep(.88,.96,drop.y);
        float alpha = (.51 + .48 * drop.z + head) * drop.w * pow(drop.y,1.03);
        vec3 col = mix(weather(vec3(1.,.54,.135)),pearl, head * .9);
        gl_FragColor = vec4(col, alpha * (1. - .57 * drop.x * drop.x));
        #include <colorspace_fragment>
      }`,
  });
  mat.forceSinglePass = true;
  const drops = new Mesh(rain,mat);
  drops.frustumCulled = false;
  drops.renderOrder = 2;
  parent.add(drops);
}

function radiance(parent: Group, light: Lighting, p: Vector3, size: number, cool = false) {
  const flare = new Cut();
  flare.panel(1,1,0,(u,v) => point((u - .5) * size,(v - .5) * size,0));
  const m = new ShaderMaterial({
    uniforms: light, transparent:true, depthWrite:false, blending:AdditiveBlending,
    defines:{ COOL:cool ? 1 : 0 },
    vertexShader:shared + /* glsl */`
      attribute vec3 ink;
      varying vec2 st;
      varying float h;
      void main(){
        st = ink.xy * 2. - 1.;
        h = (local * modelMatrix[3]).y;
        vec4 view = modelViewMatrix[3];
        view.xy += position.xy * length(modelViewMatrix[1].xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader:shared + /* glsl */`
      varying vec2 st;
      varying float h;
      void main(){
        float r = length(st);
        float level = pow(max(0.,1.-r),3.) * (.47 + .065 * sin(clock * 2.9 + h) + .3 * word);
        vec3 tint = COOL == 1 ? vec3(.16,.68,1.) : vec3(1.,.46,.10);
        gl_FragColor = vec4(weather(tint), level * reveal(h) * (1. - .79 * rest));
        #include <colorspace_fragment>
      }`,
  });
  flare.sew(group(parent,p.x,p.y,p.z),m,11);
}

export function create(): Candidate {
  const root = new Group(), frame = group(root);
  const dome = group(frame,0,1.771,0), hanger = group(frame);
  const elbow = group(hanger,.225,.96,.006), wrist = group(elbow), fan = group(wrist,0,0,.324);
  fan.rotation.order = 'YXZ';
  const light = uniforms(), silk = projection(light);
  const metal = finish(TONE.brass,.2,.94,TONE.bronze,.19);
  metal.transparent = true;
  stand(frame,dome,hanger,metal,silk);
  tailor(hanger,projection(light,1));
  offer(elbow,wrist,fan,light,metal,silk);
  shower(root,light);
  const rays = new Cut();
  for (let i = 0; i < 11; i++) {
    const a = .93 + i * .443;
    rays.panel(7,14,Ray,(u,v) => {
      const d = (u - .5) * .41 + a;
      const r = .473 - .211 * v + .032 * sin(PI * v);
      return point(sin(d) * r, .018 + v * (1.63 + .045 * sin(a)), cos(d) * r - .036);
    });
  }
  rays.sew(frame,silk,1);
  radiance(hanger,light,point(-.023,1.547,.02),.33);
  radiance(fan,light,point(0,.058,0),.32);
  radiance(hanger,light,point(-.06,1.15,-.046),.54,true);
  radiance(frame,light,point(-.26,.068,-.111),.48,true);
  radiance(dome,light,point(0,-.01,0),.4);

  return {
    root,
    update(f) {
      const w = f.weight, away = w.unbound, wait = w['needs-you'];
      const t = f.reduced ? 2.15 : f.time, beat = f.reduced ? 0 : f.beat;
      const voice = f.reduced ? .46 * w.speaking : f.voice;
      const breeze = f.reduced ? 0 : clamp(f.travel.x * 1.45,-1,1);
      const sway = sin(t * 1.31), breath = sin(t * 1.84), think = w.thinking * sin(t * 2.42);
      const look = f.reduced ? 0 : f.look.yaw, pitch = f.reduced ? 0 : f.look.pitch;
      const p = f.presence;
      root.visible = p > .001;
      metal.opacity = step(p, .035, .74);
      metal.emissiveIntensity = .17 + f.night * .55;
      light.clock.value = t;
      light.night.value = f.night;
      light.arrival.value = p;
      light.amber.value = wait;
      light.mint.value = w.approved;
      light.word.value = voice;
      light.wind.value = breeze;
      light.draft.value = f.reduced ? 0 : clamp(f.travel.z,-1,1);
      light.fold.value = away + (1 - p) * .7;
      light.rest.value = away;
      light.gather.value = w.thinking;
      frame.rotation.y = .072 * breeze + .037 * sway;
      const open = 1 - .58 * away - .72 * (1-p) * (1-away);
      dome.rotation.y = .088 * sway + .18 * think + .33 * look;
      dome.rotation.z = .044 * breath - .17 * w.listening + .095 * wait - .052 * breeze;
      dome.rotation.x = -.065 + pitch * .19 + .146 * (w.approved + beat) + .031 * sway;
      // Give the lower eave room to swing out as the canopy tips.
      const reach = open * (1 - .61 * Math.max(0, Math.hypot(dome.rotation.x,dome.rotation.z) - .11));
      dome.scale.set(reach,1,reach);
      hanger.rotation.y = .37 * look - .118 * breeze + .062 * sin(t * 1.17) + .19 * w.listening
        - .29 * w.thinking - .91 * away + .14 * w.approved;
      hanger.position.y = .006 * breath - .029 * (w.approved + beat * .6) - .012 * pitch;
      elbow.rotation.y = .15 + .059 * sway - .39 * w.listening - .64 * w.thinking
        - .22 * wait - .14 * w.approved - 1.3 * away + .08 * look;
      wrist.rotation.x = light.curl.value = .082 + .108 * breath - .694 * w.listening
        - .212 * w.thinking - .245 * w.speaking - voice * .126 - .35 * wait
        + .211 * w.approved - .158 * beat + .786 * away;
      fan.rotation.y = .045 + .31 * w.listening + .34 * w.thinking + .23 * look;
      fan.rotation.x = -wrist.rotation.x - .105 + pitch * .37 + .08 * sway + .39 * w.approved;
      fan.rotation.z = -.075 + .118 * sway + .46 * w.listening + .51 * think + .27 * wait
        + .1 * voice + .52 * away;
      light.spread.value = (.655 + .075 * sway - .33 * w.listening - .34 * w.thinking
        + .16 * think + .114 * w.speaking + .142 * voice + .218 * wait
        + .275 * w.approved - .54 * away) * (.1 + .9 * step(p, .22, .92));
      // The rain is measured in the base's local space, independent of travel.
      const target = light.fanTip.value.set(0,0,0);
      fan.localToWorld(target);
      target.applyMatrix4(light.local.value.copy(root.matrixWorld).invert());
      dome.updateWorldMatrix(false,false);
      light.eaves.value.multiplyMatrices(light.local.value,dome.matrixWorld);
    },
  };
}
