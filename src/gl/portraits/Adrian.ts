import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Material,
} from 'three';

/** The study is modelled in millimetres, with the neck socket at the origin. */
type XYZ = [number, number, number];
type Section = [height: number, width: number, centre: number, front: number, back: number, shape: number];
const { PI, sin, cos, exp, abs, max, min, pow } = Math;
const tau = 2 * PI;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function smooth(a: number, b: number, x: number) {
  const t = min(1, max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function g(x: number) {
  return exp(-x * x);
}
function bump(x: number, y: number) {
  return exp(-x * x - y * y);
}

class Surface {
  readonly positions: number[] = [];
  readonly colours: number[] = [];
  readonly triangles: number[] = [];

  point(x: number, y: number, z: number, c: Color) {
    this.positions.push(x, y, z);
    this.colours.push(c.r, c.g, c.b);
  }

  /** The vertices in each row form a strip, with optional wrapping around a ring. */
  grid(rows: number, cols: number, loop: boolean, add: (u: number, v: number) => void, flip = false) {
    const base = this.positions.length / 3;
    const width = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < width; i++) {
        add(i / cols, j / rows);
        if (j === rows || i === cols) continue;
        const a = base + j * width + i;
        const b = base + j * width + ((i + 1) % width);
        if (flip) this.triangles.push(a, a + width, b, b, a + width, b + width);
        else this.triangles.push(a, b, a + width, b, b + width, a + width);
      }
    }
  }

  attach(parent: Group, material: Material, label: string) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colours), 3));
    geometry.setIndex(this.triangles);
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, material);
    mesh.name = label;
    parent.add(mesh);
  }
}

function cubic(a: number, b: number, c: number, d: number, t: number) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** The outline falls quite steeply from the cheekbones to the angle of the jaw,
 * then turns under the chin. The rear follows the occiput into the nape. */
const outline: Section[] = [
  [20, 0.04, 86, 86.1, 85.9, 2],
  [21, 17, 84, 99, 69, 2],
  [25, 36, 66, 114, 35, 2.1],
  [32, 52, 42, 122, 9, 2.18],
  [44, 71, 20, 124, -26, 2.27],
  [57, 84, 5, 120, -49, 2.32],
  [71, 88, 0, 118, -74, 2.34],
  [86, 91, -1, 119, -92, 2.35],
  [103, 94, -3, 120, -111, 2.36],
  [122, 98, -4, 117, -123, 2.36],
  [142, 102, -5, 114, -131, 2.38],
  [164, 101, -7, 111, -136, 2.39],
  [184, 100, -8, 114, -139, 2.33],
  [206, 101, -9, 115, -137, 2.28],
  [227, 99, -10, 111, -128, 2.21],
  [249, 92, -10, 101, -117, 2.1],
  [266, 79, -10, 86, -103, 2.08],
  [282, 61, -8, 66, -80, 2.04],
  [294, 38, -7, 40, -54, 2],
  [300, 0.04, -5, -4.9, -5.1, 2],
];

function section(y: number, rings = outline): Section {
  let k = 0;
  while (k + 2 < rings.length && rings[k + 1][0] < y) k++;
  const a = rings[max(0, k - 1)],
    b = rings[k],
    c = rings[k + 1],
    d = rings[min(rings.length - 1, k + 2)];
  const t = min(1, max(0, (y - b[0]) / (c[0] - b[0])));
  const at = (i: number) => cubic(a[i], b[i], c[i], d[i], t);
  return [y, at(1), at(2), at(3), at(4), at(5)];
}

function front(x: number, r: Section) {
  return r[2] + (r[3] - r[2]) * pow(max(0, 1 - pow(abs(x) / r[1], r[5])), 1 / r[5]);
}

const seam = (x: number) => 83 + 5.9 * (x / 36) ** 2 + 0.93 * g(x / 6) + (0.76 * x) / 36;
const cheekLine = (y: number) => 24 + 0.61 * (116 - y) - 0.006 * (116 - y) ** 2;
const brow = (x: number) => 190.6 + 3.3 * g((x - 42) / 19) - 8.7 * ((x - 32) / 38) ** 2;
const beardLine = (x: number) => 68 + 24 * smooth(21, 57, x) + 56 * smooth(57, 99, x);

function sculpt(signed: number, y: number) {
  const x = abs(signed);
  const u = (x - 42) / 22;
  const ridge = brow(x);
  const crease = cheekLine(y);
  const dy = y - seam(signed);
  // Malar pads, hollow temples, plane of the masseter, and a soft cheek fold.
  let depth = 9.8 * bump((x - 61) / 28, (y - 138) / 21);
  depth += 4.7 * bump((x - 49) / 23, (y - 117) / 24);
  depth -= 7.2 * bump((x - 72) / 18, (y - 100) / 23);
  depth -= 4.5 * bump((x - 84) / 16, (y - 174) / 26);
  depth -= 3.6 * bump((x - crease) / 4.7, (y - 102) / 17);
  depth -= 2.5 * bump((x - 37) / 4, (y - 89) / 5);
  // Recess the orbit under the brow bone, then build up the globe and lower lid.
  depth -= 10.8 * bump((x - 41) / 29, (y - 166) / 20);
  depth += 11.3 * bump(u / 1.02, (y - 165.4) / 12.9);
  depth -= 1.7 * bump(u / 0.98, (y - 179.8 + 8 * u * u) / 2.9);
  depth += 7.2 * bump((x - 40) / 33, (y - ridge) / 11);
  depth += 2.6 * bump(u, (y - (151.2 + 3.3 * u * u)) / 5.4);
  depth -= 1.4 * bump(u, (y - (146.8 + 4.2 * u * u)) / 4.3);
  depth += 2.3 * bump(x / 16, (y - 182) / 13);
  // A continuous bridge and tip, paired alae and the philtral columns.
  depth +=
    (9 + 10.6 * smooth(182, 131, y)) *
    smooth(107, 131, y) *
    smooth(197, 170, y) *
    g(x / (11.9 + 1.2 * smooth(150, 118, y)));
  depth += 16.1 * bump(x / 15.9, (y - 121.6) / 12.4);
  depth += 5.5 * bump(x / 11.9, (y - 116.4) / 7.7);
  depth += 11.4 * bump((x - 16.9) / 7.6, (y - 116) / 8.9);
  depth -= 2.4 * bump((x - 23.6) / 3.2, (y - 117) / 8.8);
  depth += 4 * bump(x / 4, (y - 111) / 6);
  depth -= 3.6 * bump((x - 11.5) / 5.4, (y - 111.6) / 2.9);
  depth += 2.1 * bump((x - 5.6) / 3.5, (y - 101) / 7);
  // The upper lip peaks either side of the centre. A shallow plane separates
  // the lower lip from the rounder chin.
  depth += 4.7 * bump((x - 9) / 17, (dy - 4) / 4.8);
  depth += 6.1 * bump(x / 23, (dy + 4.6) / 5.3);
  depth -= 2.5 * bump(x / 29, dy / 2.1);
  depth -= 3.1 * bump(x / 22, (y - 69) / 5.6);
  depth += 1.4 * bump(x / 32, (y - 48) / 18);
  return depth;
}

function faceDepth(x: number, y: number, r = section(y)) {
  return front(x, r) + sculpt(x, y) * smooth(1, 0.81, abs(x) / r[1]);
}

const complexion = 0xb67857;
const bronze = new Color(complexion);
const blush = new Color(0xbd5846);
const creaseTint = new Color(0x62312b);
const lipTint = new Color(0x854133);
const chinColour = new Color(0x353131);
const whisker = new Color(0x635b55);

function paint(signed: number, y: number, z: number, r: Section) {
  const x = abs(signed);
  const face = smooth(22, 86, z);
  const skin = bronze.clone();
  const lip = y - seam(signed);
  const cheek = bump((x - 57) / 29, (y - 134) / 23);
  const nose = bump(x / 22, (y - 118) / 14);
  const shadow = bump((x - 43) / 32, (y - 172) / 19);
  const fiveOClock = smooth(-4, 4, beardLine(x) - y) * smooth(16, 35, z) * (1 - 0.98 * bump(x / 33, (lip + 3) / 13));
  const jaw = smooth(83, 51, y) * smooth(12, 32, z);
  skin.lerp(blush, face * (0.49 * cheek + 0.44 * nose));
  skin.lerp(creaseTint, face * (0.67 * shadow + 0.29 * bump((x - cheekLine(y)) / 3.9, (y - 105) / 15)));
  skin.lerp(lipTint, face * smooth(33, 17, x) * smooth(9.7, 3.6, abs(lip + 0.4)));
  skin.lerp(chinColour, max(fiveOClock * 0.99, jaw * 0.99));
  const whiskers = smooth(108.6, 99.6, y) * smooth(3, 6, lip) * smooth(41, 29, x);
  const ends = bump((x - 37.4) / 6.9, (y - 85.6) / 12.5);
  skin.lerp(chinColour, face * max(0.22 * ends, 0.26 * whiskers));
  skin.lerp(whisker, 0.67 * fiveOClock * smooth(39, 94, x));
  const hollow = bump((x - 73) / 18, (y - 104) / 24);
  const valley = bump((x - 15) / 8, (y - 133) / 26);
  const shade = 0.18 * valley + 0.29 * hollow + 0.26 * bump((x - 57) / 29, (y - 172) / 21);
  skin.multiplyScalar(1 - shade * face);
  const side = abs(x) / r[1];
  return skin.multiplyScalar((0.76 + 0.24 * face) * (1 - 0.22 * smooth(0.7, 1, side)));
}

function headForm() {
  const form = new Surface();
  let last = NaN;
  let ring: Section;
  form.grid(200, 192, true, (u, v) => {
    // Spend most of the tessellation on the face and the curve of the jaw.
    const a = (u - 0.5) * 2;
    const theta = a * (0.95 + 0.9 * a * a + (PI - 1.85) * a ** 6);
    const y = 20 + (v < 0.75 ? v * 240 : 180 + (v - 0.75) * 400);
    if (last !== y) {
      ring = section(y);
      last = y;
    }
    const x = ring[1] * sin(theta);
    const z = abs(theta) <= PI / 2 ? faceDepth(x, y, ring) : ring[2] + (ring[2] - ring[4]) * cos(theta);
    form.point(x, y, z, paint(x, y, z, ring));
  });
  return form;
}

type Expression = {
  blink: { value: number };
  warmth: { value: number };
  gaze: { value: number };
};

const movement = /* glsl */ `
uniform float warmth;
float pad(vec2 d) { return exp(-dot(d,d)); }
vec3 poseFace(vec3 rest) {
  vec2 p = vec2(abs(rest.x), rest.y);
  float corner = pad((p - vec2(34., 86.)) / vec2(21.,19.));
  float cheek = pad((p - vec2(58., 134.)) / vec2(30.,25.));
  float brow = pad((p - vec2(38., 191.)) / vec2(32.,15.));
  vec3 shift = vec3(sign(rest.x)*3.1*corner, 6.3*corner + 3.9*cheek + 1.4*brow, 2.3*cheek);
  return rest + shift * warmth * smoothstep(51.,85.,rest.z);
}
`;

const makeUp = /* glsl */ `
varying vec3 vPortrait;
uniform float blink;
uniform float warmth;
uniform float gaze;
float weight(float v) { return exp(-v*v); }
// Evaluate derivatives before branching by feature.
float strokeAA;
float paintLine(float v, float width) {
  float aa = strokeAA;
  return (1. - smoothstep(max(0.,width-aa),width+aa,abs(v))) * min(1.,width/aa);
}
void detailFace(inout vec3 tint, inout vec3 glow) {
  float x = abs(vPortrait.x), y = vPortrait.y;
  strokeAA = max(0.18, 0.52*fwidth(y));
  // Fine bristles follow the sweep of the jaw, breaking up the larger clumps.
  float fringe = 67.+24.*smoothstep(21.,57.,x)+56.*smoothstep(57.,99.,x);
  float beard = (1.-smoothstep(fringe-7.,fringe+1.,y))*smoothstep(6.,53.,vPortrait.z);
  float track = x - .28*y*smoothstep(0.,58.,x);
  float grain = sin(4.31*track+.078*y) + .69*sin(6.678*track+.24*y) + .59*sin(2.51*track-.24*y);
  tint *= 1. + beard*.15*grain;
  // A quiet change of warmth across the temples and jaw.
  float pore = sin(x*3.22+.63*sin(y*1.9)) * cos(2.8*y-.65*x);
  tint *= 1. + .018*pore*(1.-smoothstep(.23,1.38,fwidth(x)));
  if (vPortrait.z < 48.) return;
  if (y>204.) {
    float sweep = y - 213.3 + x*x*.0017;
    float age = paintLine(sweep + sin(.15*x),.55) + paintLine(sweep - 10.1 + .6*sin(.11*x),.53);
    tint *= 1. - .079 * age * weight(x/42.);
    return;
  }
  if (y>70. && y<129.) {
    float lip = y - 83. - 5.9*pow(x/36.,2.) - .93*weight(x/6.) - .76*vPortrait.x/36.;
    float corners = 1. - smoothstep(31.,37.,x);
    tint = mix(tint,vec3(.05,.011,.009),paintLine(lip,.81)*corners*.83);
    float nostril = length(vec2((x-12.4)/6.1,(y-111.8-.19*(x-12.4))/2.05));
    tint = mix(tint,vec3(.04,.011,.009),1. - smoothstep(.42,1.14,nostril));
    float slit = x - (24. + .61*(116.-y) - .006*(116.-y)*(116.-y));
    tint *= 1. - .15*paintLine(slit, .54)*weight((y-103.)/15.);
    return;
  }
  if (y < 134. || y > 204.) return;
  float u = (x-42.) / 21.2;
  float almond = pow(max(0.,1.-u*u),.78);
  float base = 165.14 + 1.*u;
  float lower = base - (6.4 - 2.06*warmth - 1.41*blink)*almond;
  float upper = mix(base + (8.96 - 1.02*warmth - 1.28*u)*almond,lower,blink);
  float aa = max(.26,strokeAA);
  float distanceToLid = min(y-lower,upper-y);
  float eye = smoothstep(-aa,aa,distanceToLid)*(1.-smoothstep(.97,1.,blink));
  float outer = 1.-smoothstep(.96,1.08,abs(u));
  float fold = base + (13.94 - warmth*.92 - 1.9*u) * pow(max(0.,1.-.78*u*u),.68);
  float crease = paintLine(y-fold,.81)*weight(u*1.04);
  float trough = paintLine(y - 148. - 4.6*u*u,.57)*weight(u);
  float laugh = weight((x - 68.)/7.);
  float marks = paintLine(y - 162. + (x-62.)*.31,.63) + paintLine(y - 164.8 + (x-62.)*.05,.44);
  tint *= 1. - .32*crease - .17*trough - .119*laugh*marks;
  tint = mix(tint,vec3(.116,.038,.024),paintLine(y-lower,.8)*outer*.46);
  // A fine dark upper lid and a glancing reflection on the lower tear line.
  float line = paintLine(y-upper-.42,1.26)*outer;
  tint = mix(tint,vec3(.031,.012,.009), line);
  if (eye <= .001 || abs(u) > 1.) return;
  vec2 q = vec2(vPortrait.x-sign(vPortrait.x)*40.53 + .32 - gaze*2.65,y-165.91);
  float d = length(q)*.845;
  float angle = atan(q.y,q.x);
  float white = .66 - .29*u*u - .32*exp(-max(0.,upper-y)*.23);
  vec3 sclera = vec3(1.,.88,.74)*white;
  float edge = smoothstep(5.,8.7,d);
  float fibre = .83 + .11*sin(32.*angle + .45*d) + .06*sin(54.*angle - .4*d);
  vec3 iris = mix(vec3(.253,.132,.051),vec3(.035,.1,.084),smoothstep(4.9,7.3,d));
  iris *= fibre * (.64 - .051*q.y) * (1.-edge*.92);
  vec3 ink = vec3(.006,.0035,.004);
  iris = mix(ink,iris,smoothstep(5.,5.8,d));
  iris = mix(iris,ink,smoothstep(8.0,8.9,d));
  vec3 lens = mix(iris,sclera,smoothstep(9.1-aa,9.1+aa,d));
  lens *= 1. - .26*exp(-distanceToLid*.4);
  // The same softbox reflected in both corneas. Highlights follow the gaze.
  float catchlight = 1.-smoothstep(1.52-aa,1.52+aa,length(q-vec2(-3.1,3.25)));
  float pin = 1.-smoothstep(.66-aa,.66+aa,length(q-vec2(.7,4.05)));
  float reflection = .06*weight((q.y-3.3)/2.6)*(1.-smoothstep(6.5,9.5,d));
  vec3 wet = vec3(.94,1.,1.)*(catchlight+.69*pin+reflection);
  wet += .22*paintLine(y-lower-.42,.44)*weight(u*.88);
  tint = mix(tint,lens*.4,eye);
  glow += (lens*.57 + wet)*eye;
}
`;

function faceMaterial(state: Expression) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.61 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, state);
    shader.vertexShader =
      'varying vec3 vPortrait;\n' +
      movement +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        'vPortrait = position; vec3 transformed = poseFace(position);',
      );
    shader.fragmentShader =
      makeUp +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n detailFace(diffuseColor.rgb,totalEmissiveRadiance);',
      );
  };
  return material;
}

function fibreMaterial(state: Expression) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.61, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.warmth = state.warmth;
    shader.vertexShader =
      movement + shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = poseFace(position);');
  };
  return material;
}

function randomSequence() {
  let seed = 127;
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** A tapered stroke following the relief, used for the brows and beard. */
function stroke(surface: Surface, path: XYZ[], width: number, thickness: number, colour: Color, steps = 6) {
  const curve = new CatmullRomCurve3(path.map((p) => new Vector3(...p)));
  const point = new Vector3(),
    tangent = new Vector3();
  let previous = -1;
  surface.grid(steps, 2, false, (u, t) => {
    if (previous !== t) {
      curve.getPoint(t, point);
      curve.getTangent(t, tangent);
      previous = t;
    }
    const w = (u * 2 - 1) * width * (0.05 + pow(sin(PI * t), 0.53));
    const x = point.x + tangent.y * w;
    const y = point.y - tangent.x * w;
    const height = point.z + (u === 0.5 ? thickness * sin(PI * t) : 0);
    surface.point(x, y, faceDepth(x, y) + height, colour);
  });
}

function brows(surface: Surface) {
  const random = randomSequence();
  for (const s of [-1, 1]) {
    const path: XYZ[] = [];
    for (let i = 0; i <= 6; i++) {
      const x = 15 + (55 * i) / 6;
      path.push([s * x, brow(x) + 1.13 * s, 0.48]);
    }
    stroke(surface, path, 4.8, 2.2, new Color(0x413633), 18);
    for (let i = 0; i < 58; i++) {
      const t = random();
      const x = 15 + 44 * t;
      const d = 6.2 + random() * 7;
      const y = brow(x) + 1.13 * s + (random() - 0.5) * 6;
      const lift = 4.3 * (1 - t) - 5.2 * t * t;
      const shade = random();
      stroke(
        surface,
        [
          [s * x, y - 2, 0.4],
          [s * (x + d * 0.43), y + 1.1, 2.97],
          [s * (x + d), y + lift, 1.4],
        ],
        0.35 + random() * 0.61,
        0.26,
        new Color(shade < 0.14 ? 0x76665a : shade < 0.66 ? 0x463933 : 0x30282a),
        4,
      );
    }
  }
}

function ears(surface: Surface) {
  const inner = new Color(0x893b32);
  for (const s of [-1, 1]) {
    // The outer rim and the folded inner cartilage share a continuous surface.
    surface.grid(
      27,
      42,
      true,
      (u, v) => {
        const a = u * tau;
        const radius = sin(v * PI);
        const h = radius * sin(a);
        const f = radius * cos(a) * (1 + h * 0.25) + 0.26 * h;
        const y = 143 + 37.5 * h;
        const bowl = bump((f + 0.16) / 0.47, (h + 0.09) / 0.49);
        const edge = g((radius - 0.868) / 0.121);
        const lobe = bump(f / 0.7, (h + 0.77) / 0.24);
        const shell = g((f - 0.38 + 0.37 * h) / 0.16) * g((h - 0.13) / 0.53);
        const projection = -11 * cos(v * PI) + smooth(0.47, 0.7, v) * (6.5 * edge + 2 * lobe - 7.6 * bowl + 3 * shell);
        const x = 97 + 14.1 * f + 0.82 * projection;
        const z = 2 - 16.3 * f + 0.61 * projection;
        const tint = bronze
          .clone()
          .lerp(blush, 0.35)
          .lerp(inner, 0.88 * bowl);
        surface.point(s * x, y, z, tint.multiplyScalar(0.83 + edge * 0.19));
      },
      s < 0,
    );
  }
}

function beard(surface: Surface) {
  const random = randomSequence();
  const soot = new Color(0x302b29),
    deep = new Color(0x413834),
    ash = new Color(0x504944);
  const steel = new Color(0x68625f),
    white = new Color(0x958f88);
  // A short cut, combed towards the chin. Work in azimuth so each stroke
  // stays on the jaw even where the surface turns steeply under the face.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 1320; i++) {
      const a = random() * 1.32;
      const y = 29 + random() * 114;
      const x = sin(a) * section(y)[1];
      if (y > beardLine(x) + random() * 2.7 - 0.9 || (x < 29 && y > 68)) continue;
      const length = 5.5 + random() * 9;
      const turn = (0.015 + random() * 0.069) * smooth(0, 0.8, a);
      const width = 0.0022 + random() * 0.0071;
      const silver = random() + 0.21 * smooth(0.67, 1.32, a) + 0.1 * g((x - 22) / 12);
      const tint = silver > 1.16 ? white : silver > 0.97 ? steel : silver > 0.7 ? ash : silver > 0.51 ? deep : soot;
      const raised = 0.12 + random() * 0.77;
      let r: Section;
      surface.grid(
        4,
        2,
        false,
        (u, t) => {
          const h = max(20.2, y - length * t);
          if (u === 0) r = section(h);
          const sweep = a - turn * t + (2 * u - 1) * width * pow(sin(t * PI), 0.52);
          const px = sin(sweep) * r[1];
          const pz = faceDepth(px, h, r);
          const depth = 0.2 + raised * sin(t * PI) * (u === 0.5 ? 1 : 0.39);
          surface.point(s * (px + depth * sin(sweep)), h - depth * 0.29, pz + depth * cos(sweep), tint);
        },
        s > 0,
      );
    }
    // The two halves of the moustache part above the cupid's bow.
    surface.grid(
      9,
      31,
      false,
      (u, v) => {
        const t = u * u;
        const x = s * (u * 38.1);
        const top = 106.4 - t * 16.2 - 3 * smooth(0.87, 1, u);
        const bottom = 89.1 + 5.9 * t - 8 * smooth(0.73, 1, u);
        const y = mix(bottom, top, v);
        const lift = (0.46 + 2.56 * sin(PI * v)) * (0.47 + 0.53 * smooth(0, 0.15, u));
        surface.point(x, y, faceDepth(x, y) + lift, deep);
      },
      s < 0,
    );
    for (let i = 0; i < 117; i++) {
      const t = random();
      const start = s * (0.25 + t * 29.5);
      const end = s * (t * 38.6 + random() * 2.7);
      const high = 106.2 + 2 * random() - t * t * 9.2;
      const low = 89.5 + random() * 2 + 4.2 * t * t - 9 * smooth(0.73, 1, t);
      const shade = random();
      stroke(
        surface,
        [
          [start, high, 0.35],
          [mix(start, end, 0.48), mix(low, high, 0.56), 3.6],
          [end, low, 1.3],
        ],
        0.34 + random() * 0.74,
        0.79,
        shade > 0.948 ? steel : shade > 0.67 ? ash : shade > 0.45 ? deep : soot,
      );
    }
  }
}

const coiffure: Section[] = [
  [78, 100, -10, 121, -109, 2.34],
  [114, 103, -9, 123, -129, 2.3],
  [151, 109, -9, 125, -142, 2.31],
  [180, 109, -10, 122, -148, 2.32],
  [213, 110, -9, 124, -146, 2.29],
  [239, 108, -8, 124, -136, 2.2],
  [257, 105, -7, 119, -126, 2.17],
  [283, 97, -4, 106, -108, 2.13],
  [301, 81, 0, 82, -86, 2.09],
  [314, 53, 1, 55, -59, 2.03],
  [320, 18, 0, 21, -21, 2],
  [321, 0.03, 0, 0.05, -0.05, 2],
];

function hairline(angle: number) {
  const a = abs(angle);
  const temples =
    241 +
    9 * smooth(0.1, 0.59, a) -
    42 * smooth(0.66, 0.99, a) -
    11 * smooth(0.98, 1.14, a) -
    73 * smooth(1.03, 1.24, a);
  return (
    temples +
    7 * g((angle + 0.46) / 0.14) +
    3 * sin(4 * angle) +
    62 * smooth(1.29, 1.44, a) -
    99 * smooth(1.79, 2.33, a) -
    5 * smooth(2.33, 3, a)
  );
}

/** Two directions of growth meet at the part. Large bundles change the
 * silhouette, finer ridges are shaded on the same continuous surface. */
function hair(parent: Group) {
  const surface = new Surface();
  const base = new Color(0x393334),
    silver = new Color(0xaaa69f);

  const n = new Vector3();
  const colour = new Color();
  const grouping = (value: number) =>
    0.53 * sin(value * 0.34 + 0.73 * sin(value * 0.2)) + 0.26 * sin(value * 0.56) + 0.18 * cos(value * 0.12);
  surface.grid(84, 176, true, (u, v) => {
    const a = (u - 0.5) * tau;
    const line = hairline(a);
    const y = mix(line, 321, sin((v * PI) / 2));
    const outer = section(y, coiffure);
    const scalp = section(y);
    const px = sin(a) * outer[1];
    const pz = abs(a) < PI / 2 ? front(px, outer) : outer[2] + (outer[2] - outer[4]) * cos(a);
    const sx = sin(a) * scalp[1];
    const sz = abs(a) < PI / 2 ? front(sx, scalp) : scalp[2] + (scalp[2] - scalp[4]) * cos(a);
    const rise = smooth(240, 320, y);
    const sweep = px - rise * 49 + 0.3 * (pz - 100) * rise + 3.6 * sin((y + pz) / 35);
    const side = y - 34 * g((pz + 11) / 81) - 9 * sin(pz / 51);
    const high = smooth(229, 298, y) * smooth(-128, 39, pz);
    const crest = mix(grouping(side), grouping(sweep), high);
    const part = g((px + 46 + rise * 8) / 4.6) * smooth(5, 92, pz) * smooth(219, 253, y);
    const wave = bump((px - 15) / 73, (pz - 48) / 69) * rise;
    const distance = mix(1.55, 3.6, high) * crest + 8.6 * wave - 5.1 * part;
    const blend = 1 - exp(-(y - line) / 8.2);
    const x = mix(sx * 0.976, px, blend);
    const z = mix(sz * 0.971, pz, blend);
    n.set(x, max(0, (y - 194) * 1.21), z + 11)
      .normalize()
      .multiplyScalar(blend * distance);
    const frost = smooth(0.52, 1.48, abs(a)) * smooth(291, 151, y) * smooth(-145, 6, pz);
    const lock = g((sweep + 17) / 5) * high * 0.14 + g((side - 191) / 7) * (1 - high) * 0.22;
    colour.copy(base).lerp(silver, 0.018 + 0.41 * frost + lock + 0.08 * crest);
    colour.multiplyScalar((0.86 + crest * 0.27) * (1 - 0.61 * part) * (0.52 + 0.48 * blend));
    surface.point(x + n.x + 6.8 * rise, y + n.y, z + n.z, colour);
  });
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.58 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 comb;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n comb = position;');
    shader.fragmentShader =
      /* glsl */ `
      varying vec3 comb;
      float thread(float t) {
        float thin = 1. - smoothstep(0.36, 2.05, fwidth(t));
        float fibre = .22*sin(2.02*t) + .28*cos(t*4.7) + .14*sin(t*5.51);
        return 1. + .095*cos(.9*t) + thin*fibre*.77;
      }
      float flow() {
        float rise = smoothstep(240.,320.,comb.y);
        float top = comb.x - rise*49. + .3*(comb.z-100.)*rise + 3.6*sin((comb.y+comb.z)/35.);
        float side = comb.y - 34.*exp(-pow(abs((comb.z+11.)/81.),2.)) - 9.*sin(comb.z/51.);
        float high = smoothstep(217.,279.,comb.y)*smoothstep(-123.,69.,comb.z);
        side += 4.7*sin(comb.x*.074+comb.y*.048) + 1.6*sin(comb.z/12.);
        float a = thread(side), b = thread(top);
        return mix(a,b,high);
      }
    ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n diffuseColor.rgb *= flow();',
      );
  };
  surface.attach(parent, material, 'Adrian · Silver temples');
}

/** The neck and body are supplied by the portrait stage. Expressions are driven
 * by three uniforms, so no geometry needs rebuilding during a blink or smile. */
export function adrian() {
  const root = new Group();
  const study = new Group();
  root.add(study);
  study.scale.setScalar(0.001);
  const skin = new MeshStandardMaterial({ color: 0xac6f52, roughness: 0.7 });
  const state: Expression = { blink: { value: 0 }, warmth: { value: 0 }, gaze: { value: 0 } };
  const face = headForm();
  ears(face);
  face.attach(study, faceMaterial(state), 'Adrian · Face');
  const accents = new Surface();
  brows(accents);
  beard(accents);
  hair(study);
  accents.attach(study, fibreMaterial(state), 'Adrian · Grooming');
  const express = (blink: number, warmth: number, gaze: number) => {
    state.blink.value = blink;
    state.warmth.value = warmth;
    state.gaze.value = gaze;
  };
  return { root, skin, express };
}
