import {
  AdditiveBlending, BufferGeometry, Color, DataTexture, DataUtils, DoubleSide, Float32BufferAttribute,
  Group, HalfFloatType, LinearFilter, Matrix4, Mesh, NormalBlending, OctahedronGeometry, Points,
  Quaternion, RepeatWrapping, RGBAFormat, ShaderMaterial, Vector2, Vector3, type WebGLRenderer,
} from 'three';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';

const { PI, sin, cos, exp, abs, min, max, sqrt } = Math;
const tau = PI * 2;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const smooth = (a: number, b: number, x: number) => {
  const k = max(0, min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
type Row = [at: number, rx: number, rz: number, x?: number, z?: number];

/** Monotone reading of a tailor's table, so no section bulges between two rows. */
function reader(rows: Row[]) {
  const out = [0, 0, 0, 0];
  return (at: number) => {
    let i = 0;
    while (i < rows.length - 2 && rows[i + 1][0] < at) i++;
    const a = rows[i], b = rows[i + 1], c = rows[max(0, i - 1)], d = rows[min(rows.length - 1, i + 2)];
    const h = b[0] - a[0], k = max(0, min(1, (at - a[0]) / h));
    for (let j = 1; j < 5; j++) {
      const p = a[j] ?? 0, q = b[j] ?? 0;
      const slope = (q - p) / h;
      const before = a === c ? slope : (p - (c[j] ?? 0)) / (a[0] - c[0]);
      const after = b === d ? slope : ((d[j] ?? 0) - q) / (d[0] - b[0]);
      const tangent = (s: number) => s * slope <= 0 ? 0 : 2 * s * slope / (s + slope);
      const m = tangent(before) * h, n = tangent(after) * h;
      out[j - 1] = p + k * (m + k * (3 * (q - p) - 2 * m - n + k * (m + n - 2 * (q - p))));
    }
    return out;
  };
}

const WAIST = 1.035, COLLAR = 1.525, UPPER = .285, LOWER = .262;
const bodyLine = reader([
  [0, .33, .3, -.035, -.07], [.035, .268, .245, -.012, -.055], [.16, .186, .172, .012, -.03],
  [.4, .139, .132, .004, .002], [.66, .142, .128, -.035, .006], [.84, .153, .122, -.06, -.002],
  [.95, .128, .101, -.066, 0], [WAIST, .087, .07, -.06, .004], [1.12, .104, .08, -.042, .006],
  [1.22, .137, .1, -.018, .006], [1.31, .164, .101, -.005, 0], [1.375, .18, .085, .001, -.006],
  [1.415, .158, .07, .002, -.01], [1.445, .102, .06, .002, -.011], [1.468, .061, .052, .002, -.008],
  [1.495, .045, .046, .002, -.002], [COLLAR, .043, .044, .002, .003],
]);
const armLine = reader([
  [-.036, .004, .004], [-.022, .034, .034], [.012, .05, .05], [.08, .045, .047], [.17, .037, .039],
  [.265, .031, .032], [.3, .032, .033, 0, -.002], [.36, .034, .032], [.46, .026, .023], [UPPER + LOWER, .021, .017],
]);
const palmLine = reader([
  [-.008, .02, .015], [.02, .027, .015, 0, 0], [.055, .037, .014], [.088, .041, .0115], [.105, .037, .009], [.112, .02, .004],
]);

const SHEETS = 16, AROUND = 64, ALONG = 64;

/** Every surface the sand runs over, baked as flow coordinates. S follows the current and A
 * crosses it. The pleats are wound into A, so a grain on a ridge remains on that ridge. */
function atlas() {
  const open = new Uint16Array(AROUND * ALONG * SHEETS * 4), closed = new Uint16Array(open.length);
  const half = DataUtils.toHalfFloat, p = V();
  const bell = (x: number, w: number) => exp(-x * x / (w * w));
  const turn = (a: number, b: number) => Math.atan2(sin(a - b), cos(a - b));
  const body = (sheet: number, s: number, a: number) => {
    const down = sheet === 0;
    const y = down ? WAIST * (1 - s) : WAIST + (COLLAR - WAIST) * s;
    const [rx, rz, cx, cz] = bodyLine(y);
    const theta = a * tau + (down ? 2.1 * Math.pow(s, .8) : -1.5 * (1 - s) ** 2);
    let r = 1, lift = 0;
    if (down) {
      // Deep pleats spring from the pinch, open around the free knee and break on the floor.
      const wave = sin(a * tau * 6 + .8 * sin(a * tau * 2) + s * 1.2);
      const pleat = 1 - 2 * Math.pow(abs(wave), .72);
      r += pleat * (.03 + .12 * smooth(.1, .95, s)) * smooth(0, .12, s);
      r += .24 * bell(y - .5, .17) * bell(turn(theta, .5), .55);
      r += .07 * bell(y - .83, .1) * bell(turn(theta, -1.5), .7);
    } else {
      // Rib cage, collarbones, the hollow of the spine and two shoulder blades.
      const fold = sin(a * tau * 6);
      r += .05 * fold * smooth(0, .1, s) * (1 - smooth(1.1, 1.32, y));
      for (const side of [-1, 1]) {
        r += .1 * bell(y - 1.275, .055) * bell(turn(theta, side * .56), .42);
        r += .085 * bell(y - 1.33, .055) * bell(turn(theta, PI + side * .62), .32);
        r += .1 * bell(y - 1.418 - .012 * abs(theta), .011) * bell(turn(theta, side * .75), .5);
      }
      r -= .11 * bell(turn(theta, PI), .2) * smooth(1.05, 1.2, y) * (1 - smooth(1.38, 1.45, y));
      r -= .1 * bell(y - 1.41, .025) * bell(turn(theta, 0), .2);
      lift = .012 * abs(sin(theta)) * bell(y - 1.38, .045);
    }
    p.set(cx + rx * r * sin(theta), y + lift, cz + rz * r * cos(theta));
  };
  const hand = (piece: number, side: number, s: number, a: number, shut: number) => {
    const sa = sin(a * tau), ca = cos(a * tau);
    if (piece === 0) {
      const y = -.008 + .12 * s, [rx, rz] = palmLine(y);
      const heel = .006 * bell(y - .034, .025) * bell(rx * sa - side * .023, .017);
      p.set(rx * sa, y, (rz + heel) * ca + .15 * rx * rx * sa * sa / .04);
      return;
    }
    const thumb = piece === 5;
    // Index to little finger. The dancer leaves space around the third finger.
    const k = piece - 1;
    const length = thumb ? .073 : [.079, .087, .081, .066][k];
    const spread = thumb ? side * .74 : side * [.13, .035, -.06, -.17][k];
    const bow = thumb ? .22 + .5 * shut : [.12, .3, .43, .28][k] * (1 - shut) + shut * [2.5, 2.75, 2.8, 2.7][k];
    const raise = thumb ? .24 + .4 * shut : [-.16, -.04, .03, -.13][k] * (1 - shut) + .35 * shut;
    let along = 0, deep = 0;
    const n = 8, d = length * s / n;
    for (let i = 0; i < n; i++) {
      const bend = raise + bow * s * (i + .5) / n;
      along += cos(bend) * d; deep += sin(bend) * d;
    }
    const q = raise + bow * s;
    const radius = (thumb ? .0112 : .0093) * (1 - .34 * s + .08 * bell(s - .48, .09)) * sqrt(max(.0004, 1 - Math.pow(s, 9)));
    const baseX = thumb ? side * .027 : side * [.031, .0105, -.0105, -.030][k];
    const baseY = thumb ? .029 : [.092, .098, .094, .084][k];
    const forward = along - radius * ca * sin(q);
    p.set(baseX + forward * sin(spread) + radius * sa * cos(spread), baseY + forward * cos(spread) - radius * sa * sin(spread),
      (thumb ? .006 : .002) + deep + radius * ca * cos(q));
  };
  for (let sheet = 0, o = 0; sheet < SHEETS; sheet++) for (let j = 0; j < ALONG; j++) for (let i = 0; i < AROUND; i++, o += 4) {
    const s = j / (ALONG - 1), a = (i + .5) / AROUND;
    if (sheet < 2) body(sheet, s, a);
    else if (sheet < 4) {
      const y = -.036 + (UPPER + LOWER + .036) * s, [rx, rz, cx, cz] = armLine(y);
      p.set(cx + rx * sin(a * tau), y, cz + rz * cos(a * tau));
    } else hand((sheet - 4) % 6, sheet < 10 ? -1 : 1, s, a, 0);
    open[o] = half(p.x); open[o + 1] = half(p.y); open[o + 2] = half(p.z);
    if (sheet >= 4) hand((sheet - 4) % 6, sheet < 10 ? -1 : 1, s, a, 1);
    closed[o] = half(p.x); closed[o + 1] = half(p.y); closed[o + 2] = half(p.z);
  }
  return [open, closed].map(data => {
    const map = new DataTexture(data, AROUND, ALONG * SHEETS, RGBAFormat, HalfFloatType);
    map.wrapS = RepeatWrapping;
    map.minFilter = map.magFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
  });
}

// Grains with an analytic course instead of a baked surface.
const CORE = 20, VEIL = 21, HALO = 22, DUNE = 23, GLASS = 24, SLEEVE = 25, CUFF = 26, ARC = 27;

function supply() {
  let state = 71993;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function grains(share: number) {
  const random = supply(), seed: number[] = [], course: number[] = [];
  const pour = (kind: number, count: number) => {
    for (let i = count * share; i > 0; i--) {
      seed.push(random(), random(), random());
      course.push(kind, random());
    }
  };
  pour(0, 52000); pour(1, 27000); pour(2, 7000); pour(3, 7000);
  for (const hand of [4, 10]) {
    pour(hand, 1300);
    for (let i = 1; i < 6; i++) pour(hand + i, 520);
  }
  pour(CORE, 2600); pour(VEIL, 11000); pour(HALO, 1700); pour(DUNE, 9000);
  pour(GLASS, 5200); pour(SLEEVE, 4600); pour(CUFF, 1700); pour(ARC, 1500);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(seed, 3));
  geometry.setAttribute('course', new Float32BufferAttribute(course, 2));
  return geometry;
}
function membrane() {
  const seed: number[] = [], course: number[] = [], index: number[] = [];
  for (let sheet = 0; sheet < SHEETS; sheet++) {
    const n = sheet === 0 ? 108 : sheet === 1 ? 72 : sheet < 4 ? 20 : 12;
    const rows = sheet < 2 ? 52 : sheet < 4 ? 34 : 13;
    const base = seed.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= n; i++) {
      seed.push(j / rows, i / n, 0);
      course.push(sheet, 0);
      if (j === rows || i === n) continue;
      const k = base + j * (n + 1) + i;
      index.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(seed, 3));
  geometry.setAttribute('course', new Float32BufferAttribute(course, 2));
  geometry.setIndex(index);
  return geometry;
}

const bulb = (y: number) => {
  const k = abs(y) / .112;
  return .0075 + .078 * Math.pow(sin(PI * .5 * min(1, k * 1.42)), 1.65) * (1 - .22 * smooth(.72, 1, k));
};

/** Common flow and skeleton. All joints are in the actor's own metres. */
const course = /* glsl */ `
  attribute vec2 course;
  uniform sampler2D openHand, closedHand;
  uniform mat4 bones[9];
  uniform vec4 stance, ring, tide;
  uniform vec2 trail, grip;
  uniform float flow, clock, form, breath, arcs;
  varying vec3 vN, vP;
  varying float vSpark, vHeight, vKind;
  const float TAU = 6.2831853;

  vec3 sheet(float k, float s, float a) {
    vec2 uv = vec2(a, (k*64. + .5 + clamp(s,0.,1.)*63.)/1024.);
    vec3 p = texture2D(openHand, uv).xyz;
    if (k < 3.5) return p;
    return mix(p, texture2D(closedHand, uv).xyz, k < 9.5 ? grip.x : grip.y);
  }
  float q01(float y) { return smoothstep(.98,1.36,y)*(1.-.75*smoothstep(1.44,1.52,y)); }
  vec3 bend(vec3 p) {
    float q = stance.x*smoothstep(.86,1.36,p.y), c = cos(q), s = sin(q);
    p.xz = vec2(c*p.x+s*p.z, c*p.z-s*p.x);
    p.y += stance.w*(p.x+.03)*q01(p.y);
    float l = max(0.,p.y-.76), b = max(0.,1.-p.y/.96);
    p.xz *= 1. + breath*exp(-pow((p.y-1.28)*8.,2.));
    p.xz += stance.yz*l - trail*b*b;
    return p;
  }
  // Follow a grain on the garment or a limb.
  vec3 place(float k, float s, float a, out vec3 n) {
    vec3 p = sheet(k,s,a);
    float ds = s > .97 ? -.02 : .02;
    vec3 u = sheet(k,s,a+.012)-p, v = (sheet(k,s+ds,a)-p)*sign(ds);
    n = cross(u,v);
    if (k < .5) n = -n;
    n = normalize(n + vec3(0.,0.,1e-8));
    if (k < 1.5) {
      float q = stance.x*smoothstep(.86,1.36,p.y);
      n.xz = vec2(cos(q)*n.x+sin(q)*n.z, cos(q)*n.z-sin(q)*n.x);
      return bend(p);
    }
    if (k < 3.5) {
      int b = k < 2.5 ? 0 : 3;
      float w = smoothstep(${(UPPER - .055).toFixed(3)},${(UPPER + .055).toFixed(3)},p.y);
      n = normalize(mix(mat3(bones[b])*n, mat3(bones[b+1])*n, w));
      return mix((bones[b]*vec4(p,1.)).xyz, (bones[b+1]*vec4(p-vec3(0.,${UPPER},0.),1.)).xyz, w);
    }
    mat4 h = k < 9.5 ? bones[2] : bones[5];
    n = mat3(h)*n;
    return (h*vec4(p,1.)).xyz;
  }
  float dune(float r) {
    return .006 + .055*exp(-r*r*17.)*tide.x + .19*exp(-r*r*21.)*(1.-form)
      + .0045*sin(r*92. - flow*1.6)*smoothstep(.13,.27,r)*(1.-smoothstep(.42,.54,r));
  }
  float standing(float y, float r) {
    float h = clamp(y/1.86,0.,1.)*.72 + r*.09;
    return smoothstep(h,h+.19,form);
  }
`;

const sand = (soft: boolean) => /* glsl */ `
  uniform vec2 viewport;
  varying float vHot, vFade;
  ${course}
  void main() {
    float s0 = position.x, a0 = position.y, r1 = position.z, r2 = course.y, k = course.x;
    float s = s0, a = a0, dia = .0021 + .0021*r1*r1*r1, hot = 0., fade = 1.;
    vec3 p, n = vec3(0.,0.,1.);
    if (k < 15.5) {
      float lanes = k < .5 ? 150. : k < 1.5 ? 96. : k < 3.5 ? 22. : 11.;
      float pace = k < .5 ? .036 : k < 1.5 ? .075 : k < 3.5 ? .11 : .25;
      s = fract(s0 + flow*pace*(.8+.4*fract(floor(a0*lanes)*.618)));
      // Most grains keep to a stream line. The rest fill the shallow troughs.
      float lane = (floor(a0*lanes)+.5)/lanes;
      if (r2 < .72) a = lane + (r1-.5)*.27/lanes + .0016*sin(s*31.+lane*50.);
      // Gather the current along the raised folds, leaving clear channels between.
      if (k < .5) { float f = a*TAU*6.+.8*sin(a*TAU*2.)+s*1.2; a -= .37*sin(2.*f)/(6.*TAU); }
      else if (k < 1.5) { float f = a*TAU*6.; a += .3*cos(f)/(6.*TAU)*(1.-smoothstep(.2,.8,s)); }
      // Two crossed bands of brighter sand make the wrapped front of the bodice.
      bool wrap = k > .5 && k < 1.5 && r2 > .74;
      if (wrap) {
        float side = a0 < .56 ? 1. : -1., down = 1.-s, strand = floor(fract(a0*37.)*7.);
        float theta = side*(mix(-1.02,.62,smoothstep(.06,.94,down)) + (strand-3.)*.052*(.6+down)) + (r1-.5)*.02;
        a = (theta+1.5*down*down)/TAU;
        if (side < 0. && down > .43) fade = 0.;
      }
      p = place(k,s,a,n);
      if (wrap) { p += n*(a0 < .56 ? .011 : .006); hot += .5; dia *= 1.15; }
      if (k > 1.5 && k < 3.5) fade *= smoothstep(-.01,.06,s);
      float rough = pow(r2,14.)*.02 + (r1-.5)*.0025;
      p += n*rough;
      if (k > 3.5) dia *= .76;
      if (k < 1.5) hot = .85*exp(-s*(k < .5 ? 19. : 8.));
      dia *= .82 + .3*sin(PI_*s);
      hot += .55*step(.965,r1)*(.6+.4*sin(clock*2.+r2*80.));
      // At rest a soft gust crosses the pleats as a wave of slightly raised grains.
      if (k < .5) { float gust = pow(.5+.5*sin(a0*TAU*2.+s*6.-flow*.75),12.); hot += gust*.24; p += n*gust*.004; }
    } else if (k < 20.5) {
      s = fract(s0+flow*.19);
      float y = mix(${WAIST - .05},1.555,s);
      float w = floor(a0*3.)/3.*TAU + y*24. - flow*1.4;
      float r = (.005+.009*sin(PI_*s))*(.72+.5*r1);
      p = bend(vec3(mix(-.052,.002,smoothstep(0.,.62,s))+r*sin(w), y, .003+r*cos(w)));
      n = normalize(vec3(sin(w),.1,cos(w))); hot = .8+.5*r2; dia *= 1.12;
      p.x += (bones[6][3].x-p.x)*smoothstep(.93,1.,s); p.z += (bones[6][3].z-p.z)*smoothstep(.93,1.,s);
    } else if (k < 21.5) {
      // The return current leaves through the rear crown and falls as a long loose veil.
      s = fract(s0+flow*.062);
      float lanes = 34., v = (floor(a0*lanes)+.5)/lanes*2.-1. + (r1-.5)*.026;
      float width = .021 + .07*smoothstep(0.,.42,s) + .05*s;
      float sway = sin(s*7.2-clock*.92)*.026*s;
      float curve = v*width*(1.-.18*s);
      vec3 from = (bones[8]*vec4(curve*1.5, .107-.12*s*s, -.062-.12*sin(min(s*4.4,1.57)),1.)).xyz;
      vec3 to = bend(vec3(-.165*smoothstep(.1,.85,s)+curve+sway, 1.785-.95*pow(s,1.2)-.025*v*v,
        -.155-.055*sin(s*4.)+.045*v*v+.018*sin(v*8.+s*5.-clock*.65)));
      p = mix(from,to,smoothstep(.03,.34,s));
      p += (vec3(r2,fract(r2*17.),fract(r2*53.))-.5)*.035*s*s*step(.7,r2);
      n = normalize(vec3(v*.75+.5*cos(v*8.+s*5.),.12,-1.));
      if (dot(normalMatrix*n,-(modelViewMatrix*vec4(p,1.)).xyz) < 0.) n = -n;
      fade = smoothstep(0.,.05,s)*(1.-smoothstep(.62,1.,s+.2*(r2-.5)));
      dia *= 1.05; hot = .12+.5*exp(-s*6.);
    } else if (k < 22.5) {
      // A handheld halo. An open question has a gap at its crown.
      float turn = s0 + (1.-ring.y)*flow*.045;
      a = TAU*(.25 + mix(fract(turn), .075+.85*s0, ring.y));
      float branch = step(.5,a0)*2.-1., tube = (r1-.5)*(.007+.005*(1.-ring.y));
      float r = ring.x*(1.+.13*step(.82,r2)) + tube;
      p = vec3(cos(a)*r, sin(a)*r, (r2-.5)*.007 + ring.z*(.016*sin(a*5.+clock*7.)+.008*sin(a*9.-clock*5.)));
      float q = branch*ring.w*1.03; p.yz = vec2(cos(q)*p.y-sin(q)*p.z,sin(q)*p.y+cos(q)*p.z);
      p = (bones[7]*vec4(p,1.)).xyz; n = normalize(mat3(bones[7])*vec3(cos(a),sin(a),.6));
      hot = .7+.5*r2; dia *= 1.12;
    } else if (k < 23.5) {
      s = fract(s0+flow*.017);
      float r = mix(.03,.2,form)+(.54-mix(.03,.2,form))*pow(s,.85), q = a0*TAU+.35*s;
      p = vec3(sin(q)*r,dune(r)+r1*.004,cos(q)*r-.02);
      n = normalize(vec3(sin(q)*.4*cos(r*92.-flow*1.6),1.,cos(q)*.4*cos(r*92.-flow*1.6)));
      fade = smoothstep(0.,.08,s)*(1.-smoothstep(.35,1.,s))*(.55+.45*sin(r*92.-flow*1.6));
    } else if (k < 24.5) {
      // Sand gathers on the ceiling of the glass. A thread rises through the eye.
      float q = a0*TAU, y, r;
      if (r2 < .16) {
        y = mix(-.077,.07,fract(s0+flow*.52)); r = .0034*sqrt(r1)*(1.+abs(y)*7.); hot = 1.25;
      } else {
        bool upper = r2 < .67;
        float h = pow(s0,.72), full = upper ? .063 : .04;
        y = .106-h*full;
        r = bulbR(y)*.91*sqrt(r1);
        y += (upper ? -.016 : .012)*(1.-r/.07)*(1.-h);
        q += flow*(upper ? .09 : -.07)*(1.+h);
        if (!upper) y = -y;
        hot = .22+.35*step(.9,fract(r1*31.));
      }
      p = (bones[6]*vec4(r*sin(q),y,r*cos(q),1.)).xyz;
      n = mat3(bones[6])*normalize(vec3(sin(q),.45,cos(q))); dia *= .84;
    } else if (k < 26.5) {
      bool right = k < 25.5;
      mat4 b = right ? bones[1] : bones[4];
      float f = fract(s0+flow*.17*(.75+.4*r2));
      float lane = (floor(a0*29.)+.5)/29. + (r1-.5)*.008;
      float reach = (right ? .29 : .13)*(.3+.7*sin(PI_*pow(lane,1.35)));
      p = (b*vec4(0.,lane*${LOWER},-.004,1.)).xyz;
      p.y -= .018+f*f*reach;
      p.x += .016*sin(lane*17.+f*3.-clock*.7)*f; p.z += .024*cos(lane*13.-clock*.6+f*2.)*f;
      n = normalize(vec3(.6*cos(lane*17.),.2,1.));
      fade = smoothstep(0.,.05,f)*(1.-smoothstep(.45,1.,f)); hot = .25*(1.-f);
    } else {
      s = fract(s0+flow*.24);
      vec3 r = (bones[2]*vec4(0.,.07,.026,1.)).xyz, l = (bones[5]*vec4(0.,.07,.026,1.)).xyz;
      vec3 c = vec3((r.x+l.x)*.5, max(r.y,l.y)+.20+.13*ring.z, .47);
      p = mix(mix(r,c,s),mix(c,l,s),s);
      float w = s*21.-clock*3.+floor(a0*3.)*2.1;
      p += vec3(0.,sin(w),cos(w))*(.003+.017*sin(PI_*s)*(.4+ring.z))*(.7+.5*r1);
      fade = arcs*smoothstep(0.,.05,s)*(1.-smoothstep(.95,1.,s)); hot = .85; dia *= 1.1;
    }
    // Arrival and departure pour the same grains through the same bright floor.
    float here = k > 22.5 && k < 23.5 ? 1. : k > 23.5 && k < 24.5 ? smoothstep(.02,.22,form+tide.z) : standing(p.y,r2);
    if (k < 22.5 || k > 24.5) {
      float q = a0*TAU+r2*2.+4.*(1.-here), r = .5*pow(fract(r1*7.31+s0),.68);
      vec3 low = vec3(sin(q)*r,dune(r)+r2*.004,cos(q)*r);
      float falling = here*(1.-here);
      p = mix(low,p,here);
      p.xz *= 1.-.9*falling;
      n = normalize(mix(vec3(0.,1.,0.),n,here));
      hot = mix(hot*.25,hot,here)+falling*3.;
      if (k > 19.5) fade *= here;
    }
    vec4 view = modelViewMatrix*vec4(p,1.);
    vN = normalize(normalMatrix*n); vP = -view.xyz;
    if (k < 15.5) fade *= mix(1.,step(fract(r2*43.+r1),.3)*.85,smoothstep(.02,-.2,dot(vN,normalize(vP)))*here);
    vHeight = p.y; vSpark = r1; vHot = hot; vFade = fade*tide.y; vKind = k;
    gl_Position = projectionMatrix*view;
    float px = dia*fade*tide.y*viewport.y*projectionMatrix[1][1]*length(modelViewMatrix[0].xyz)/(-2.*view.z);
    ${soft ? 'px *= 8.; if (px > 90.) px = 90.;' : 'px = min(px, 26.);'}
    gl_PointSize = max(px, 1.);
    if (px < ${soft ? '2.' : '.45'}) gl_Position = vec4(2.,2.,2.,1.);
  }`.replace(/PI_/g, '3.14159265').replace('attribute vec2 course;', `attribute vec2 course;
  float bulbR(float y) {
    float k = abs(y)/.112;
    return .0075+.078*pow(sin(1.5707963*min(1.,k*1.42)),1.65)*(1.-.22*smoothstep(.72,1.,k));
  }`);

const tint = /* glsl */ `
  uniform vec3 accent;
  uniform float signal, sweep, dusk;
  varying vec3 vN, vP;
  varying float vSpark, vHeight, vKind;
  float marked() {
    float held = vKind > 21.5 && vKind < 22.5 ? 1. : vKind > 23.5 && vKind < 24.5 ? .55 : vKind > 19.5 && vKind < 20.5 ? .7 : .06;
    return clamp(signal*held + exp(-pow((vHeight-sweep)*8.5,2.)),0.,1.);
  }`;

export function create(): Candidate {
  const root = new Group();
  const [openHand, closedHand] = atlas();
  const viewport = new Vector2(1, 1);
  const bones = Array.from({ length: 9 }, () => new Matrix4());
  const wrist = { stance: new Float32Array(4), ring: new Float32Array(4), tide: new Float32Array(4) };
  const shared = {
    openHand: { value: openHand }, closedHand: { value: closedHand }, bones: { value: bones },
    stance: { value: wrist.stance }, ring: { value: wrist.ring }, tide: { value: wrist.tide },
    trail: { value: new Vector2() }, grip: { value: new Vector2() }, viewport: { value: viewport },
    flow: { value: 0 }, clock: { value: 0 }, form: { value: 1 }, breath: { value: 0 }, arcs: { value: 0 },
    accent: { value: new Color(TONE.light) }, signal: { value: 0 }, sweep: { value: 9 }, dusk: { value: 0 },
  };
  const measure = (renderer: WebGLRenderer) => { renderer.getDrawingBufferSize(viewport); };
  const cloud = (share: number, soft: boolean) => {
    const points = new Points(grains(share), new ShaderMaterial({
      uniforms: shared, vertexShader: sand(soft),
      transparent: soft, depthWrite: !soft, blending: soft ? AdditiveBlending : NormalBlending,
      fragmentShader: /* glsl */ `
        varying float vHot, vFade;
        ${tint}
        void main() {
          vec2 q = gl_PointCoord-.5;
          float r = dot(q,q)*4.;
          if (r > 1.) discard;
          vec3 n = normalize(vN), v = normalize(vP);
          float mark = marked();
          ${soft ? `
          vec3 c = mix(vec3(1.,.49,.13),accent,mark);
          float level = (.022+.034*min(vHot,1.6)+.05*mark)*(.62+.6*dusk);
          gl_FragColor = vec4(c, level*pow(1.-r,2.));` : `
          float face = dot(n,v), turned = 1.-abs(face);
          vec3 l = normalize(vec3(-.62,.65,.48));
          float sun = max(0.,dot(n,l)), kick = pow(max(0.,dot(n,normalize(vec3(.88,.12,-.18)))),2.);
          // Near grains carry gold. The far side is a cool, quieter image behind them.
          vec3 c = mix(vec3(.31,.085,.014),vec3(1.,.47,.09),.1+.9*sun);
          c = mix(c,vec3(1.,.77,.4),clamp(.7*sun*sun*vSpark+.8*pow(turned,2.2),0.,1.));
          c += vec3(.2,.2,.55)*kick*.42;
          float far = smoothstep(.12,-.3,face);
          c = mix(c,vec3(.23,.15,.29)+.12*c,far*.78);
          c += vec3(1.,.66,.28)*vHot*(1.-.45*far);
          c = mix(c,accent*(.65+.65*sun+.4*vHot),mark);
          // Every speck has a lit upper facet when seen up close.
          c *= 1.14-.42*r-.38*q.y+.12*dusk;
          gl_FragColor = vec4(c,1.);`}
          #include <colorspace_fragment>
        }`,
    }));
    points.frustumCulled = false;
    points.onBeforeRender = measure;
    root.add(points);
    return points;
  };
  cloud(1, false);
  cloud(.15, true).renderOrder = 6;

  const veil = new Mesh(membrane(), new ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vFlow; varying float vHere;
      ${course}
      void main() {
        vec3 n, p = place(course.x,position.x,position.y,n);
        vHere = pow(standing(p.y,1.),3.); vFlow = position.xy; vKind = course.x; vHeight = p.y; vSpark = 0.;
        p.xz *= .994;
        vec4 view = modelViewMatrix*vec4(p,1.);
        vN = normalize(normalMatrix*n); vP = -view.xyz;
        gl_Position = projectionMatrix*view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float flow;
      varying vec2 vFlow; varying float vHere;
      ${tint}
      void main() {
        vec3 n = normalize(vN), v = normalize(vP);
        float face = dot(n,v), rim = pow(1.-abs(face),2.1), front = step(0.,face);
        // Nine drawn seams run from the pinch, each with a stroke travelling along it.
        float lanes = vKind < 1.5 ? 6. : vKind < 3.5 ? 3. : 0.;
        float q = abs(fract(vFlow.y*lanes+.25)-.5), w = max(fwidth(vFlow.y*lanes),.0001);
        float seam = lanes > 0. ? 1.-smoothstep(.7*w,1.9*w,q) : 0.;
        float stroke = pow(.5+.5*sin(vFlow.x*5.-flow*.8+floor(vFlow.y*lanes+.25)*2.4),5.);
        float a = (vKind > 1.5 && vKind < 3.5 ? smoothstep(.1,.24,vFlow.x) : 1.)*(mix(.27,.13,dusk)+.52*rim+seam*(.12+.68*stroke))*mix(.3,1.,front);
        vec3 c = mix(vec3(.34,.105,.022),vec3(1.,.64,.25),clamp(rim*1.25+seam*stroke,0.,1.));
        c = mix(vec3(.13,.16,.4),c,.3+.7*front);
        c = mix(c,accent,marked()*.8);
        gl_FragColor = vec4(c,a*vHere*(1.-.16*dusk));
        #include <colorspace_fragment>
      }`,
  }));
  veil.frustumCulled = false;
  veil.renderOrder = 1;
  root.add(veil);

  // The head is one cut glass vessel in an openwork cage. Its front bay has no column.
  const head = new Group();
  root.add(head);
  const cut = 14, levels = [-.112, -.099, -.07, -.043, -.021, -.007, .007, .021, .043, .07, .099, .112];
  const facets: number[] = [], facetUv: number[] = [];
  for (let j = 0; j < levels.length - 1; j++) for (let i = 0; i < cut; i++) {
    const at = (u: number, v: number) => {
      const y = levels[j + v], a = (i + u + (j + v) % 2 * .5) / cut * tau;
      return [bulb(y) * sin(a), y, bulb(y) * cos(a)];
    };
    const tri = (...c: [number, number][]) => c.forEach(([u, v], k) => {
      facets.push(...at(u, v)); facetUv.push(Number(k === 0), Number(k === 1), Number(k === 2));
    });
    if (j % 2 === 0) { tri([0, 0], [1, 0], [0, 1]); tri([1, 0], [1, 1], [0, 1]); }
    else { tri([0, 0], [1, 0], [1, 1]); tri([0, 0], [1, 1], [0, 1]); }
  }
  const crystal = new BufferGeometry();
  crystal.setAttribute('position', new Float32BufferAttribute(facets, 3));
  crystal.setAttribute('edge', new Float32BufferAttribute(facetUv, 3));
  crystal.computeVertexNormals();
  const headLight = { ...shared, lamp: { value: 1 } };
  const glass = new Mesh(crystal, new ShaderMaterial({
    uniforms: headLight, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: false,
    vertexShader: /* glsl */ `
      attribute vec3 edge; varying vec3 vEdge, vN, vP, vL;
      void main() {
        vec4 p = modelViewMatrix*vec4(position,1.);
        vEdge = edge; vN = normalMatrix*normal; vP = -p.xyz; vL = position;
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 accent; uniform float signal, clock, dusk, lamp;
      varying vec3 vEdge, vN, vP, vL;
      void main() {
        vec3 n = normalize(vN), v = normalize(vP);
        if (!gl_FrontFacing) n = -n;
        float rim = pow(1.-abs(dot(n,v)),2.);
        vec3 fw = fwidth(vEdge), e = smoothstep(vec3(0.),fw*1.35,vEdge);
        float line = 1.-min(e.x,min(e.y,e.z));
        vec3 h = normalize(v+normalize(vec3(-.6,.7,.55)));
        float flash = pow(max(0.,dot(n,h)),42.);
        vec3 h2 = normalize(v+normalize(vec3(.8,.1,.5)));
        flash += .6*pow(max(0.,dot(n,h2)),30.);
        float eye = exp(-abs(vL.y)*36.);
        vec3 c = mix(vec3(.5,.63,1.),vec3(1.,.83,.56),clamp(.38+eye+line*.5+n.x*.5,0.,1.));
        c = mix(c,accent,signal*.25)+flash;
        float a = .075+.43*rim+.36*line+.9*flash+.34*eye;
        gl_FragColor = vec4(c,min(.96,a*(gl_FrontFacing ? 1. : .55))*lamp);
        #include <colorspace_fragment>
      }`,
  }));
  glass.renderOrder = 4;
  head.add(glass);

  const metalP: number[] = [], metalI: number[] = [], metalG: number[] = [];
  const skin = (rows: number, n: number, point: (t: number, a: number) => [number, number, number], shine = 0) => {
    const base = metalP.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) {
      metalP.push(...point(j / rows, i / n * tau)); metalG.push(shine);
      if (j === rows) continue;
      const a = base + j * n + i, b = base + j * n + (i + 1) % n;
      metalI.push(a, b, a + n, b, b + n, a + n);
    }
  };
  for (const end of [-1, 1]) {
    // A scalloped sill, a pierced gallery and a small lantern crown.
    const lip: [number, number][] = [[.06, .1095], [.085, .1095], [.092, .1115], [.092, .1135], [.086, .1155], [.06, .1165], [.05, .121], [.034, .1225], [.022, .129], [.012, .1305], [.0001, .1315]];
    skin(lip.length - 1, 84, (t, a) => {
      const [r, y] = lip[Math.round(t * (lip.length - 1))];
      const petal = r > .07 ? 1 + .034 * abs(cos(a * 7)) : r > .045 ? 1 + .045 * cos(a * 14) : 1;
      return [r * petal * sin(a * end), y * end, r * petal * cos(a * end)];
    });
    // Seven open arches lace each sill to the shoulder of its bulb.
    for (let k = 0; k < 7; k++) skin(14, 6, (t, b) => {
      const a = (k + t) / 7 * tau, y = .108 - .021 * sin(PI * t), r = .086 + .0015 * sin(PI * t);
      return [(r + .0013 * cos(b)) * sin(a), (y + .0013 * sin(b) * end) * end, (r + .0013 * cos(b)) * cos(a)];
    }, .6);
  }
  for (const a of [1.02, 2.12, PI, -2.12, -1.02]) skin(44, 9, (t, b) => {
    const y = -.109 + .218 * t, m = abs(t - .5) * 2;
    const r = .0017 + .0017 * exp(-((m - .82) ** 2) * 190) + .0022 * exp(-m * m * 130) + .0014 * exp(-((m - .2) ** 2) * 600);
    const out = .0835 + .005 * (1 - m * m), w = r * (1 + .16 * cos(3 * b + t * 40));
    return [out * sin(a) + w * sin(b), y, out * cos(a) + w * cos(b)];
  });
  skin(10, 28, (t, a) => {
    const b = t * tau, r = .0135 + .0024 * cos(b) + .0011 * cos(a * 7);
    return [r * sin(a), -.0032 * sin(b), r * cos(a)];
  }, .8);
  const gilded = new BufferGeometry();
  gilded.setAttribute('position', new Float32BufferAttribute(metalP, 3));
  gilded.setAttribute('shine', new Float32BufferAttribute(metalG, 1));
  gilded.setIndex(metalI);
  gilded.computeVertexNormals();
  const luminous = (faceted: boolean) => new ShaderMaterial({
    uniforms: headLight, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute float shine; varying vec3 vN, vP, vL; varying float vS;
      void main() {
        vec4 p = modelViewMatrix*vec4(position,1.);
        vN = normalMatrix*normal; vP = -p.xyz; vL = position; vS = ${faceted ? '1.' : 'shine'};
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 accent; uniform float signal, dusk;
      varying vec3 vN, vP, vL; varying float vS;
      void main() {
        vec3 n = normalize(vN), v = normalize(vP);
        if (dot(n,v) < 0.) n = -n;
        float sun = max(0.,dot(n,normalize(vec3(-.6,.7,.5)))), rim = pow(1.-abs(dot(n,v)),2.2);
        float glint = pow(max(0.,dot(n,normalize(v+vec3(-.6,.7,.5)))),24.);
        float chase = ${faceted ? '0.' : '.5+.5*sin(atan(vL.x,vL.z)*42.)'};
        vec3 c = mix(vec3(.13,.038,.012),vec3(.68,.29,.06),.06+.94*sun*sun)*(.72+.4*chase);
        float lipEdge = smoothstep(.0885,.0915,length(vL.xz))*(1.-vS);
        c += vec3(1.,.66,.28)*(.24*rim+.6*vS+.8*lipEdge) + vec3(1.,.94,.78)*glint*.85;
        c = mix(c,accent*(.55+.6*sun+rim+glint),signal*${faceted ? '1.' : '.32'});
        gl_FragColor = vec4(c*(1.+.1*dusk),1.);
        #include <colorspace_fragment>
      }`,
  });
  head.add(new Mesh(gilded, luminous(false)));
  // One warm point in the open front bay tells the visitor where attention rests.
  const jewel = new Mesh(new OctahedronGeometry(.0085, 0), luminous(true));
  jewel.position.set(0, 0, .021);
  jewel.scale.set(.78, 1.35, .6);
  head.add(jewel);
  const answer = new Mesh(new OctahedronGeometry(.0165, 0), luminous(true));
  root.add(answer);

  const lamps = { waist: glow(TONE.light, .34, .2), head: glow(TONE.light, .4, .2), eye: glow(TONE.lightHot, .07, .6), hand: glow(TONE.light, .3, .2) };
  root.add(lamps.waist, lamps.head, lamps.hand);
  jewel.add(lamps.eye);

  // Whole-body keys. Every row is one deliberate dancer's pose.
  // wrist R, fingers R, palm R, wrist L, fingers L, palm L, halo normal, head yaw/pitch/roll, twist/sway x/sway z,
  // grip R/L, halo radius/lift, elbow poles R/L (outward, down, back)
  const width = 37, NORMAL = 18, HEAD = 21, LEAN = 24, GRIP = 27, RING = 29, POLES = 31;
  const key = (...rows: number[][]) => {
    const flat = rows.flat();
    if (flat.length !== width) throw new Error('A pose needs ' + width + ' numbers, not ' + flat.length);
    return flat;
  };
  const poses: Record<Mood, number[]> = {
    idle: key([.345, 1.145, .205], [.8, .1, .5], [-.1, 1, .1], [-.31, .965, .1], [-.42, -.86, .25], [.75, -.2, .5],
      [.12, .9, .38], [.3, .06, -.09], [-.1, .035, 0], [0, .1], [.068, .085], [.55, -.8, -.45], [-.85, -.2, -.5]),
    listening: key([.292, 1.425, .15], [.22, .9, .12], [-.42, .1, .9], [-.255, .945, .165], [-.05, -.85, .5], [.8, -.1, .3],
      [-.12, .08, 1], [0, .06, -.27], [.2, .055, .06], [.04, .16], [.078, .062], [.8, -.7, -.1], [-.85, -.2, -.5]),
    thinking: key([.105, 1.385, .195], [-.32, .92, .16], [-.5, .1, -.8], [.055, 1.135, .19], [.9, .1, .2], [0, .6, -.75],
      [.2, .5, .85], [-.12, .2, .06], [-.24, -.035, .03], [.42, .12], [.066, .2], [.55, -.9, .1], [-.7, -.65, .1]),
    speaking: key([.375, 1.2, .185], [.72, .34, .5], [-.35, .9, .25], [-.37, 1.155, .17], [-.72, .28, .5], [.35, .9, .25],
      [.1, .62, .78], [0, .01, .04], [.04, .01, .045], [0, 0], [.074, .1], [.6, -.8, -.3], [-.6, -.8, -.3]),
    'needs-you': key([.275, 1.225, .3], [.45, .16, .72], [-.05, 1, -.1], [-.045, 1.255, .165], [.72, .48, .05], [-.2, .15, -.95],
      [0, .04, 1], [.12, .1, .07], [-.16, .02, .075], [0, .06], [.088, .135], [.75, -.7, -.2], [-.8, -.6, -.1]),
    approved: key([.205, 1.165, .255], [-.55, .12, .62], [.12, 1, -.05], [-.215, 1.15, .25], [.55, .12, .62], [-.12, 1, -.05],
      [0, .72, .7], [.04, .2, .05], [.02, .01, .045], [.12, .12], [.096, .13], [.85, -.6, -.15], [-.85, -.6, -.15]),
    unbound: key([.3, .95, .1], [.3, -.9, .2], [-.6, 0, .4], [-.3, .94, .08], [-.3, -.9, .2], [.6, 0, .4],
      [0, 1, .1], [-.75, -.08, 0], [-.4, 0, 0], [.2, .2], [.07, .08], [.6, -.8, -.4], [-.8, -.3, -.5]),
  };
  const now = new Float32Array(width);
  const read = (to: Vector3, i: number) => to.set(now[i], now[i + 1], now[i + 2]);
  const amber = new Color(0xffa22b), mint = new Color(TONE.mint), champagne = new Color(TONE.light);
  const S = V(), W = V(), E = V(), Y = V(), Z = V(), X = V(), pole = V(), centre = V(), one = V(1, 1, 1);
  const q = new Quaternion(), roll = new Quaternion(), axisZ = V(0, 0, 1);
  const bent = (p: Vector3) => {
    const [twist, sx, sz] = wrist.stance, a = twist * smooth(.86, 1.36, p.y), c = cos(a), s = sin(a);
    const l = max(0, p.y - .76), x = c * p.x + s * p.z, z = c * p.z - s * p.x;
    const rise = wrist.stance[3] * (x + .03) * smooth(.98, 1.36, p.y) * (1 - .75 * smooth(1.44, 1.52, p.y));
    return p.set(x + sx * l, p.y + rise, z + sz * l);
  };
  const basis = (m: Matrix4, origin: Vector3) => {
    // Y runs along the limb. Z is made square to it.
    Y.normalize();
    X.crossVectors(Y, Z).normalize();
    Z.crossVectors(X, Y);
    m.makeBasis(X, Y, Z).setPosition(origin);
  };
  const limb = (side: number, first: number, at: number, poleAt: number) => {
    bent(S.set(side * .16, 1.385, -.004));
    read(W, at); read(pole, poleAt);
    Y.subVectors(W, S);
    const d = min(Y.length(), UPPER + LOWER - .004);
    Y.normalize();
    W.copy(S).addScaledVector(Y, d);
    const u = (UPPER * UPPER - LOWER * LOWER + d * d) / (2 * d), h = sqrt(max(0, UPPER * UPPER - u * u));
    pole.addScaledVector(Y, -pole.dot(Y)).normalize();
    E.copy(S).addScaledVector(Y, u).addScaledVector(pole, h);
    Y.subVectors(E, S); Z.copy(pole).negate(); basis(bones[first], S);
    Y.subVectors(W, E); Z.copy(pole).negate(); basis(bones[first + 1], E);
    read(Y, at + 3); read(Z, at + 6); basis(bones[first + 2], W);
  };

  let flow = 8, phase = 9, flip = 0, previous: Mood = 'idle';
  const trail = new Vector2();
  return { root, update(f) {
    const w = f.weight, wait = w['needs-you'], live = !f.reduced;
    const t = live ? f.time : 2.4, voice = live ? f.voice : .5 * w.speaking;
    if (f.mood !== previous) { phase = 0; previous = f.mood; }
    phase = live ? phase + f.dt : 9;
    // Sand holds its breath for a decision, and quickens for a word or an answer.
    if (live) flow += f.dt * (1 + 1.1 * w.speaking + .7 * w.approved + .35 * w.thinking - .92 * wait - .55 * w.unbound);
    now.fill(0);
    for (const mood of MOODS) {
      const row = poses[mood], share = w[mood];
      if (share > .0005) for (let i = 0; i < width; i++) now[i] += row[i] * share;
    }
    const drift = (1 - .85 * wait) * Number(live), slow = sin(t * .83), late = sin(t * .83 - .9);
    now[1] += .011 * late * drift + .024 * voice; now[0] += .005 * slow * drift;
    now[10] += .009 * sin(t * .83 - 1.6) * drift + .03 * voice * sin(t * 2.1 + 1);
    now[LEAN] += .03 * slow * drift + .3 * w.listening * f.look.yaw + .05 * w.speaking * sin(t * 1.3);
    now[LEAN + 1] += .012 * slow * drift;
    const speed = min(1, Math.hypot(f.travel.x, f.travel.z) * 1.5) * Number(live);
    const lag = live && f.dt > 0 ? 1 - Math.pow(.5, f.dt / .13) : 1;
    trail.x += ((live ? f.travel.x : 0) * .11 - trail.x) * lag;
    trail.y += ((live ? f.travel.z : 0) * .11 - trail.y) * lag;
    trail.clampLength(0, .11);
    wrist.stance.set([now[LEAN], now[LEAN + 1] + trail.x * .35, now[LEAN + 2] + trail.y * .35, .17 - .14 * w.speaking - .05 * w.approved]);
    shared.trail.value.copy(trail);
    shared.breath.value = .012 * sin(t * 1.5) * drift + .02 * voice;
    shared.grip.value.set(now[GRIP] + .035 * slow * drift, now[GRIP + 1] + .05 * late * drift);

    limb(1, 0, 0, POLES);
    limb(-1, 3, 9, POLES + 3);

    const presence = smooth(0, 1, f.presence), away = smooth(.08, .98, w.unbound);
    const form = presence * 1.02 * (1 - away);
    shared.form.value = form;
    wrist.tide.set([.35 + .65 * min(1, form * 2), smooth(0, .22, f.presence), away, 0]);

    // The glass turns over once at a time while it considers, then stays for a breath.
    const cycle = phase % 5.4, target = f.mood === 'thinking' && live ? Math.floor(phase / 5.4) + smooth(.25, 2.3, cycle) : 0;
    if (f.mood === 'thinking' || !live) flip = live ? target : .5 * w.thinking * .86;
    else flip += (Math.round(flip) - flip) * lag;
    const attend = .2 * w.idle + .85 * w.listening + .6 * w.speaking + .5 * wait + .4 * w.approved;
    const nod = f.beat * w.approved * .22;
    centre.set(.002, 1.679, .008);
    bent(centre);
    centre.y += .003 * slow * drift + .004 * voice;
    const lying = away;
    centre.lerp(W.set(.02, .2, .03), max(away, 1 - smooth(.12, .92, presence)));
    head.rotation.set(now[HEAD + 1] + f.look.pitch * attend + nod - .05 * voice,
      now[HEAD] + f.look.yaw * attend + .07 * sin(t * .47) * drift + .35 * lying, now[HEAD + 2] + .018 * late * drift - f.travel.x * .1 * speed + .62 * away, 'YXZ');
    const size = max(.0001, smooth(.06, .5, f.presence));
    // The veil keeps falling from the crown while the vessel turns beneath it.
    q.setFromEuler(head.rotation);
    bones[8].compose(centre, q, one.setScalar(size));
    q.multiply(roll.setFromAxisAngle(axisZ, flip * PI));
    head.quaternion.copy(q);
    head.position.copy(centre);
    head.scale.setScalar(size);
    bones[6].compose(centre, q, one.setScalar(size));

    // The halo is balanced from the actual palm after the arm has solved.
    const e = bones[2].elements;
    W.set(e[12] + e[4] * .075, e[13] + e[5] * .075, e[14] + e[6] * .075);
    W.y += now[RING + 1] + .006 * sin(t * 1.25) * drift + .018 * voice;
    // Approval gathers the answer between both open palms.
    W.lerp(S.set(-.005, 1.315, .375), w.approved);
    // Keep the whole ring inside the visitor's clearance.
    const radius = now[RING] * (1 + .1 * voice + .22 * f.beat * w.approved), reach = Math.hypot(W.x, W.z), most = .585 - radius;
    if (reach > most) { W.x *= most / reach; W.z *= most / reach; }
    read(Y, NORMAL); Y.normalize();
    Z.copy(Y); Y.set(0, 1, -.02);
    X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X);
    bones[7].makeBasis(X, Y, Z).setPosition(W);
    wrist.ring.set([radius, wait, voice, w.thinking]);
    answer.position.copy(W);
    answer.rotation.set(0, .4 + (live ? .18 * sin(t * .7) : 0), 0);
    answer.scale.setScalar(max(.0001, (wait * 1.15 + w.approved * .85) * smooth(.8, 1, form)));
    answer.scale.y *= 1.35;
    shared.arcs.value = smooth(.3, .95, w.speaking);

    shared.flow.value = flow;
    shared.clock.value = t;
    shared.dusk.value = f.night;
    shared.accent.value.copy(champagne).lerp(amber, wait).lerp(mint, w.approved);
    shared.signal.value = max(wait, w.approved);
    // The answer reaches the crown first and travels down into the floor.
    shared.sweep.value = f.mood === 'approved' && live && phase < 2.6 ? 2.05 - phase * .95 : 9;
    for (const lamp of Object.values(lamps)) lamp.material.color.copy(shared.accent.value);
    const day = .55 + .45 * f.night;
    lamps.waist.position.set(-.052 + wrist.stance[1] * .27, WAIST, .02);
    lamps.waist.material.opacity = day * (.26 + .05 * slow * drift) * smooth(.45, .7, form);
    lamps.head.position.copy(centre);
    lamps.head.material.opacity = day * (.24 + .3 * voice - .12 * away) * size;
    lamps.eye.material.opacity = (.62 + .3 * voice + .25 * w.listening - .4 * away) * size;
    lamps.hand.position.copy(W);
    lamps.hand.material.opacity = day * (.2 + .22 * wait + .3 * w.approved + .12 * voice) * smooth(.8, 1, form);
    root.visible = f.presence > 0;
  } };
}
