import {
  BackSide, BufferGeometry, CircleGeometry, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, FrontSide, Group, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OctahedronGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector2, Vector3,
  type BufferAttribute, type Material, type Object3D, type Side,
} from 'three';
import { glow, TONE, type Candidate, type Frame } from '../kit';
import { Engraving } from './etch';
import { add, cos, cut, limit, pi, sin } from './form';
import { projection } from './projection';
import { sculpt, type Bust } from './sculpt';
import { arm, leg } from './tailor';

/** Turndown: the gentleman who puts the office to bed. One long sleeved coat whose
 * two fronts open on a night sky; everything he says is said with the lining. */

const smooth = MathUtils.smoothstep;
const mix = MathUtils.lerp;
const COLS = 46, ROWS = 46;

/** Every solid surface shares the rising arrival cut and a grazing night rim. */
interface Stage { top: { value: number }; dusk: { value: number }; toRig: { value: Matrix4 } }
function cloth(stage: Stage, color: number, roughness: number, pattern: string, side: Side = FrontSide, metalness = 0) {
  const material = new MeshStandardMaterial({ color, roughness, metalness, side });
  material.customProgramCacheKey = () => 'turndown' + pattern;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uTop: stage.top, uDusk: stage.dusk, uToRig: stage.toRig });
    shader.vertexShader = 'uniform mat4 uToRig; varying vec3 vCloth; varying float vLevel;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vCloth = position; vLevel = (uToRig * modelMatrix * vec4(position,1.)).y;');
    shader.fragmentShader = 'uniform float uTop, uDusk; varying vec3 vCloth; varying float vLevel;\n' +
      shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vLevel > uTop) discard;
          ${pattern}`)
        .replace('#include <opaque_fragment>', `
          float rim = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 2.8);
          outgoingLight += rim * mix(vec3(.035,.04,.065), vec3(.13,.14,.27), uDusk)
            + diffuseColor.rgb * .12 * uDusk;
          outgoingLight += vec3(1.,.72,.36) * exp(-abs(uTop - vLevel) * 70.);
          #include <opaque_fragment>`);
  };
  return material;
}
const WOOL = `float wf = 1. - smoothstep(.4, 1.6, fwidth(vCloth.y * 900.));
  diffuseColor.rgb *= 1. + wf * .16 * sin(vCloth.y*900. + vCloth.x*640.) * sin(vCloth.x*850. - vCloth.z*700.);`;
const KNIT = `float rib = vCloth.x * 760.;
  diffuseColor.rgb *= 1. + (1.-smoothstep(.8,2.6,fwidth(rib))) * .2 * sin(rib + .7*sin(vCloth.y*520.));`;
/** Champagne contour lines sculpted over warm umber hands and throat. */
const SKIN = `float q = (vCloth.y + .35*vCloth.z + .2*vCloth.x) * 230.;
  float h = abs(fract(q) - .5);
  float line = (1. - smoothstep(.04, .04 + fwidth(q)*1.5, h)) * (1. - smoothstep(.25,.7,fwidth(q)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.,.66,.3), line*.8);`;

const NIGHT_VERTEX = /* glsl */ `
  uniform mat4 toRig;
  varying vec2 sky;
  varying vec3 vN, vEye;
  varying float level;
  uniform float side;
  void main(){
    // uv carries metres of fabric from the back seam, so the stars never stretch.
    sky = uv;
    vec4 p = modelViewMatrix * vec4(position,1.);
    vN = normalMatrix * normal;
    vEye = -p.xyz;
    level = (toRig * modelMatrix * vec4(position,1.)).y;
    gl_Position = projectionMatrix * p;
  }`;
const NIGHT_FRAGMENT = /* glsl */ `
  varying vec2 sky;
  varying vec3 vN, vEye;
  varying float level;
  uniform float top, clock, dusk, voice, side, trace, amberWait, approve;
  uniform vec2 path[5];
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+1.),f.x), f.y);
  }
  float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*noise(p); p = p*2.13+7.1; a *= .5; } return s; }
  vec3 stars(vec2 p, float scale, float keep, float size){
    vec2 g = p*scale, id = floor(g);
    float r = hash(id);
    if (r < keep) return vec3(0.);
    vec2 at = .25 + .5*vec2(hash(id+3.7), hash(id+9.2));
    vec2 d = fract(g) - at;
    float fw = max(fwidth(g.x), fwidth(g.y));
    float rad = max(size*(.5+hash(id+1.3)), fw*.8);
    float dot_ = exp(-dot(d,d)/(rad*rad)) * min(1., size*1.6/rad);
    float twinkle = .75 + .25*sin(clock*(.6+2.*hash(id+5.)) + r*40.);
    return mix(vec3(.72,.82,1.), vec3(1.,.82,.54), step(.55,hash(id+2.2))) * dot_ * twinkle * (1.-smoothstep(.3,.75,fw));
  }
  float segment(vec2 p, vec2 a, vec2 b){
    vec2 q = p-a, d = b-a; float t = clamp(dot(q,d)/dot(d,d),0.,1.); return length(q-d*t);
  }
  void main(){
    if (level > top) discard;
    vec3 n = normalize(vN), v = normalize(vEye);
    // Parallax: deeper layers slide as you move, so the lining has no back.
    vec2 shift = v.xy * .6;
    vec2 far = sky + shift*.09, mid = sky + shift*.045, near = sky + shift*.012;
    // The galaxy climbs from his near hip to the held corner.
    vec2 axis = normalize(vec2(.8,.6));
    vec2 rel = far - vec2(.25,.64);
    float along = dot(rel,axis), across = dot(rel, vec2(-axis.y,axis.x));
    across += .035*sin(along*7.) + (fbm(far*7.)-.5)*.07;
    float band = exp(-across*across/.0065);
    float cloud = fbm(far*13. + 4.);
    float grain = fbm(far*38.);
    float lane = exp(-pow((across - .012 + (fbm(far*19.)-.5)*.07)/.022, 2.));
    float heart = exp(-(pow(along-.18,2.)/.035 + across*across/.004));
    vec3 c = mix(vec3(.0016,.0026,.011), vec3(.005,.008,.034), fbm(far*3.2));
    c += vec3(.05,.025,.11) * pow(fbm(far*4.5+11.),3.) * .8;
    c += vec3(.02,.07,.12) * pow(fbm(mid*5.5+23.),4.) * .7;
    vec3 milk = mix(vec3(.035,.045,.13), vec3(.46,.29,.17), smoothstep(.3,.8,cloud));
    c += milk * band * (.2 + 2.3*cloud*cloud*cloud) * (.3 + 1.5*grain*grain);
    c += vec3(1.,.72,.42) * heart * cloud * grain * 1.7;
    c *= 1. - .78*lane*smoothstep(.25,.65,fbm(far*24.+2.));
    c += stars(far, 190., .87, .065) * (.22 + 1.2*band);
    c += stars(far+3.1, 120., .95 - .45*band, .08) * (.3 + .8*band);
    c += stars(mid, 52., .89, .058);
    c += stars(near, 17., .88, .036) * 1.8;
    // A few close, bright stars carry fine diffraction points.
    vec2 g = mid*9.; vec2 id = floor(g); vec2 d = fract(g) - .3 - .4*vec2(hash(id+4.), hash(id+8.));
    if (hash(id+19.) > .86) {
      float spike = exp(-abs(d.x)*90.)*exp(-abs(d.y)*13.) + exp(-abs(d.y)*90.)*exp(-abs(d.x)*13.);
      c += vec3(1.,.86,.62) * (spike*.7 + exp(-dot(d,d)*900.)) * (.7+.3*sin(clock*1.3+id.x*5.));
    }
    // Thinking draws a route from star to star under his fingertip.
    if (side > 0. && trace > 0.) {
      for (int i=0;i<4;i++) {
        float shown = clamp(trace*4. - float(i), 0., 1.);
        if (shown > 0.) c += vec3(1.,.75,.4) * exp(-pow(segment(sky, path[i], mix(path[i],path[i+1],shown))/.0035,2.)) * 1.3;
      }
      for (int i=0;i<5;i++) if (trace*4.+.05 >= float(i)) {
        float r = length(sky-path[i]);
        c += vec3(1.,.9,.66) * (exp(-r*r/.00008)*1.6 + exp(-r*r/.0007)*.3);
      }
    }
    c += vec3(.5,.28,.09) * band * voice * .22;
    c += vec3(.19,.1,.015) * amberWait * exp(-dot(sky-vec2(-.25,.72),sky-vec2(-.25,.72))/.03);
    c += vec3(.02,.19,.11) * approve * exp(-dot(sky-vec2(-.22,.8),sky-vec2(-.22,.8))/.035);
    // Velvet nap: folds cross the radiance as soft silhouettes.
    float facing = abs(dot(n,v));
    c *= .3 + .78*smoothstep(.05,.95,facing);
    c += vec3(.035,.045,.13) * pow(1.-facing, 3.);
    c += vec3(1.,.72,.36) * exp(-abs(top-level)*70.);
    gl_FragColor = vec4(c*(1.+.3*dusk), 1.);
    #include <colorspace_fragment>
  }`;

/** A grid rewritten in place each frame. Front faces are the lining. */
function sheet(side: number, cols: number, rows: number) {
  const geometry = new BufferGeometry();
  const positions = new Float32Array((cols + 1) * (rows + 1) * 3);
  const uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    uv.push(i / cols, j / rows);
    if (i === cols || j === rows) continue;
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    if (side > 0) index.push(a, c, b, b, c, d);
    else index.push(a, b, c, b, d, c);
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3).setUsage(DynamicDrawUsage));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** A fine piped edge following a moving polyline. */
function cord(count: number, radius: number, material: Material) {
  const sides = 5;
  const points = Array.from({ length: count }, () => new Vector3());
  const geometry = new BufferGeometry();
  const index: number[] = [];
  for (let j = 0; j < count - 1; j++) for (let i = 0; i < sides; i++) {
    const a = j * sides + i, b = j * sides + (i + 1) % sides;
    index.push(a, b, b + sides, a, b + sides, a + sides);
  }
  const attribute = new Float32BufferAttribute(new Float32Array(count * sides * 3), 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', attribute);
  geometry.setAttribute('normal', new Float32BufferAttribute(new Float32Array(count * sides * 3), 3).setUsage(DynamicDrawUsage));
  geometry.setIndex(index);
  const normal = geometry.getAttribute('normal') as BufferAttribute;
  const tangent = new Vector3(), across = new Vector3(), other = new Vector3(), axis = new Vector3(.43, .27, .86).normalize();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, points, update() {
    for (let j = 0; j < count; j++) {
      tangent.subVectors(points[Math.min(count - 1, j + 1)], points[Math.max(0, j - 1)]).normalize();
      across.crossVectors(tangent, axis).normalize();
      other.crossVectors(tangent, across);
      for (let i = 0; i < sides; i++) {
        const a = i / sides * 2 * pi, c = cos(a), s = sin(a);
        const nx = across.x * c + other.x * s, ny = across.y * c + other.y * s, nz = across.z * c + other.z * s;
        const p = points[j], k = j * sides + i;
        attribute.setXYZ(k, p.x + nx * radius, p.y + ny * radius, p.z + nz * radius);
        normal.setXYZ(k, nx, ny, nz);
      }
    }
    attribute.needsUpdate = normal.needsUpdate = true;
  } };
}

function spline(p: Vector3[], t: number, out: Vector3) {
  const n = p.length - 1;
  const i = Math.min(n - 1, Math.floor(t * n)), k = t * n - i;
  const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n, i + 2)];
  const k2 = k * k, k3 = k2 * k;
  const wa = .5 * (-k3 + 2 * k2 - k), wb = .5 * (3 * k3 - 5 * k2 + 2);
  const wc = .5 * (-3 * k3 + 4 * k2 + k), wd = .5 * (k3 - k2);
  return out.set(a.x * wa + b.x * wb + c.x * wc + d.x * wd, a.y * wa + b.y * wb + c.y * wc + d.y * wd,
    a.z * wa + b.z * wb + c.z * wc + d.z * wd);
}

/** Tapered locks merged into one buffer. */
class Locks {
  private p: number[] = [];
  private i: number[] = [];
  add(path: Vector3[], width: number, steps = 18, sides = 5) {
    const base = this.p.length / 3;
    const at = new Vector3(), next = new Vector3(), tangent = new Vector3(), across = new Vector3(), other = new Vector3();
    for (let j = 0; j <= steps; j++) {
      const v = j / steps;
      spline(path, v, at);
      spline(path, Math.min(1, v + .02), next).sub(spline(path, Math.max(0, v - .02), tangent));
      tangent.copy(next).normalize();
      across.set(0, .3, 1).cross(tangent).normalize();
      other.crossVectors(tangent, across);
      const r = width * (.12 + .88 * Math.sin(pi * (.08 + .9 * v)) ** .7);
      for (let k = 0; k < sides; k++) {
        const a = k / sides * 2 * pi;
        this.p.push(at.x + (across.x * cos(a) + other.x * sin(a)) * r,
          at.y + (across.y * cos(a) + other.y * sin(a)) * r, at.z + (across.z * cos(a) + other.z * sin(a)) * r);
        if (j === steps) continue;
        const q = base + j * sides + k, u = base + j * sides + (k + 1) % sides;
        this.i.push(q, u, u + sides, q, u + sides, q + sides);
      }
    }
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setIndex(this.i);
    g.computeVertexNormals();
    return g;
  }
}

/** Swept-back silver hair, flyaways at the temples and one raised brow. */
function silver(head: Group, bust: Bust, stretch: number, stage: Stage) {
  const metre = (x: number, y: number, z: number) =>
    new Vector3(x * .001, (y - (stretch - 1) * Math.max(0, 138 - y)) * .001, (z < 0 ? z * .806 : z) * .001);
  const scalp = (a: number, y: number, lift: number) => {
    const [x, , z] = bust.skull(a, Math.min(y, bust.height - .5));
    return metre(x + lift * sin(a), y, z + lift * cos(a));
  };
  const hairline = (a: number) => {
    const k = Math.abs(a);
    return 96 + 112 * limit((cos(a) + .35) / 1.2) + 26 * Math.exp(-(((k - 1.5) / .34) ** 2))
      + 9 * Math.exp(-(((k - .72) / .24) ** 2));
  };
  const under = cloth(stage, 0x8f8d8c, .55, '', DoubleSide, .25);
  const bright = cloth(stage, 0xd9d6d0, .38, '', FrontSide, .35);
  bright.emissive.setHex(0x34302b);
  // Cap, thin over the temples.
  const cap: number[] = [], index: number[] = [];
  const cols = 72, rows = 16;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const a = (i / cols * 2 - 1) * pi, v = j / rows, h = hairline(a);
    const p = scalp(a, h + (bust.height + 1 - h) * sin(v * pi / 2), 1.5 + 8 * sin(v * pi * .8));
    cap.push(p.x, p.y, p.z);
    if (i === cols || j === rows) continue;
    const q = j * (cols + 1) + i;
    index.push(q, q + 1, q + cols + 2, q, q + cols + 2, q + cols + 1);
  }
  const shell = new BufferGeometry();
  shell.setAttribute('position', new Float32BufferAttribute(cap, 3));
  shell.setIndex(index);
  shell.computeVertexNormals();
  add(head, shell, under);
  const locks = new Locks();
  for (let i = 0; i < 150; i++) {
    const f = i / 149 * 2 - 1, a = f * 2.05, h = hairline(a) + 1;
    const wave = sin(i * 2.7), lift = 6 + 3.5 * wave;
    const crown = metre(sin(a) * (58 + 3 * wave), bust.height + 9 - 26 * f * f + 5 * sin(i * 1.7), -18 + 10 * cos(i));
    locks.add([scalp(a, h, 2), scalp(a * 1.04, h + (bust.height - h) * .68, lift + 4), crown,
      scalp(pi - a * .75, 222 - 24 * f * f, lift), scalp(pi - a * .66, 164 - 8 * f * f, lift * .8),
      scalp(pi - a * .58 + .12 * wave, 108 + 7 * wave, 3 + 4 * Math.abs(wave))], .0021 + .0012 * Math.abs(sin(i * 3.3)), 28);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 17; i++) {
    const t = i / 16, y = 112 + 72 * t;
    const flick = sin(i * 2.4);
    locks.add([scalp(s * 1.45, y + 14, 3), scalp(s * 1.95, y + 9, 7 + 2 * flick), scalp(s * 2.35, y + 2, 9 + 3 * flick),
      scalp(s * 2.6, y - 3 + 5 * flick, 15 + 7 * Math.abs(flick))], i % 3 ? .0013 : .0007, 14, 4);
  }
  // Brows: fine silver hairs. His left one sits quizzically higher.
  for (const s of [-1, 1]) for (let i = 0; i < 17; i++) {
    const t = i / 16, x = s * (11 + 43 * t);
    const y = 143.5 + 6.5 * sin(pi * (t * .8 + .05)) + (s > 0 ? 4.5 * sin(pi * Math.min(1, t * 1.2)) : -.5);
    const point = (dx: number, dy: number) => {
      const [px, py, pz] = bust.surface(x + s * dx, y + dy, 2);
      return metre(px, py, pz);
    };
    locks.add([point(-1.5, -1.6), point(3, .4), point(8, 1)], .00065, 5, 4);
  }
  add(head, locks.geometry(), bright);
  const iris = cloth(stage, 0x170a06, .08, '', FrontSide, .2);
  const catchlight = new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false });
  const bead = new SphereGeometry(1, 14, 10);
  const lines = new Locks();
  const on = (x: number, y: number, lift = 1.3) => {
    const [px, py, pz] = bust.surface(x, y, lift);
    return metre(px, py, pz);
  };
  for (const s of [-1, 1]) {
    const eye = add(head, bead, iris);
    eye.position.copy(on(s * bust.span, 131.3, 1.5));
    eye.scale.set(.0046, .0033, .0018);
    const spark = add(head, bead, catchlight);
    spark.position.copy(on(s * bust.span + 1.4, 132.6, 3.7));
    spark.scale.setScalar(.00085);
    lines.add([-13, -8, -1, 7, 13].map((d, k) => on(s * bust.span + d, 131 + [-.3, 3.6, 5, 3.4, .2][k], 2.6)), .00075, 12, 4);
    for (let k = -1; k <= 1; k++) lines.add([on(s * (bust.span + 17), 131 + k * 2, .8), on(s * (bust.span + 27), 131 + k * 7, .8)], .00035, 5, 3);
    lines.add([on(s * 14, 100, .7), on(s * 23, 88, .7), on(s * 28, 73, .7)], .00045, 8, 3);
  }
  lines.add([-23, -12, 0, 12, 23].map((x, k) => on(x, [75, 71.5, 71, 71.8, 77.5][k], 1.6)), .0009, 16, 4);
  add(head, lines.geometry(), cloth(stage, 0x2b150c, .6, ''));
}

/** Torso shell, open down the front. `open` returns the half angle of the opening. */
function shell(rows: [number, number, number, number][], open: (y: number) => number, cols = 60) {
  const positions: number[] = [], index: number[] = [], edges: Vector3[][] = [[], []];
  const steps = (rows.length - 1) * 4;
  const scratch = rows.map(([y, w, d]) => new Vector3(y, w, d)), depth = rows.map(([, , , z]) => new Vector3(z, 0, 0));
  const at = new Vector3(), zz = new Vector3();
  for (let j = 0; j <= steps; j++) {
    spline(scratch, j / steps, at);
    spline(depth, j / steps, zz);
    const gap = open(at.x);
    for (let i = 0; i <= cols; i++) {
      const a = gap + (2 * pi - 2 * gap) * i / cols;
      const fold = 1 + .022 * cos(a * 16) * Math.max(0, cos(a)) * limit((at.x - 1.16) / .2);
      const p = new Vector3(sin(a) * at.y * fold, at.x, zz.x + cos(a) * at.z * fold);
      positions.push(p.x, p.y, p.z);
      if (i === 0) edges[0].push(p);
      if (i === cols) edges[1].push(p);
      if (i === cols || j === steps) continue;
      const q = j * (cols + 1) + i;
      index.push(q, q + 1, q + cols + 2, q, q + cols + 2, q + cols + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, edges };
}

function starGeometry() {
  const g = new OctahedronGeometry(1, 0);
  const spikes = [g.clone().scale(.006, .033, .006), g.clone().scale(.033, .006, .006),
    g.clone().scale(.006, .006, .025), g.clone().scale(.013, .013, .013)];
  const p: number[] = [];
  for (const s of spikes) p.push(...s.getAttribute('position').array);
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(p, 3));
  return out;
}

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group(), head = new Group(), desk = new Group();
  root.add(figure, desk);
  figure.add(torso);
  torso.add(head);
  const m = projection('slice', .019);
  m.shared.body.value.setHex(0x8c4a2e);
  m.shared.gold.value.setHex(0xe0a066);
  const stage: Stage = { top: m.shared.top, dusk: m.shared.dusk, toRig: m.shared.toRig };

  const wool = cloth(stage, 0x171c2c, .9, WOOL);
  const outer = cloth(stage, 0x171c2c, .9, WOOL, BackSide);
  const inside = cloth(stage, 0x0b0f22, .95, '', BackSide);
  const trouser = cloth(stage, 0x14151c, .86, WOOL);
  const knit = cloth(stage, 0x77736f, .93, KNIT);
  const skin = cloth(stage, 0x8d5c3d, .55, SKIN);
  skin.emissive.setHex(0x482410);
  const leather = cloth(stage, 0x0a0c15, .2, '', FrontSide, .35);
  const champagne = cloth(stage, 0xc9a46a, .35, '', DoubleSide, .55);
  champagne.emissive.setHex(0x80582a);

  // Head: the sculpted, contour-etched face of a long, mature profile.
  const pen = new Engraving();
  const bust = sculpt('folio', pen);
  pen.mount(head, m, 0, false);
  const project = () => { m.shared.toRig.value.copy(root.matrixWorld).invert(); };
  silver(head, bust, pen.stretch, stage);
  head.scale.set(1.04, 1.01, 1.02);

  // Pearl-grey knit, throat, coat shoulders and a narrow folded collar.
  add(torso, cut([[.93, .13, .085], [1.02, .112, .078], [1.14, .125, .09], [1.27, .15, .104],
    [1.37, .157, .09, -.006], [1.43, .12, .072, -.012], [1.47, .065, .058, -.016], [1.482, .055, .052, -.014]]), knit);
  add(torso, cut([[1.452, .056, .053, -.016], [1.49, .05, .05, -.014], [1.54, .044, .043, -.006],
    [1.59, .04, .039, .002], [1.615, .025, .025, .004]]), skin);
  const gape = (y: number) => y > 1.42 ? .66 - (y - 1.42) * 1.5 : .62 - .12 * sin(pi * limit((y - 1.05) / .37)) + 1.6 * limit(1.1 - y);
  const jacket = shell([[.94, .162, .122, -.01], [1.0, .148, .114, -.009], [1.08, .137, .108, -.01], [1.2, .156, .122, -.004],
    [1.31, .183, .131, 0], [1.39, .209, .114, -.01], [1.432, .19, .098, -.018], [1.462, .12, .082, -.022],
    [1.49, .067, .066, -.02]], gape);
  add(torso, jacket.geometry, wool);
  add(torso, jacket.geometry, inside);
  for (const edge of jacket.edges) {
    const trim = cord(edge.length, .0024, champagne);
    edge.forEach((p, i) => trim.points[i].copy(p));
    trim.update();
    torso.add(trim.mesh);
  }
  const collar = shell([[1.468, .073, .071, -.018], [1.506, .063, .064, -.016], [1.533, .066, .067, -.016]], () => .8, 40);
  add(torso, collar.geometry, cloth(stage, 0x1d2336, .85, WOOL, DoubleSide));
  // The breast pocket welt, and trousers closed over the hips.
  add(torso, cut([[.875, .146, .082], [.925, .147, .092], [.978, .127, .086], [1.0, .108, .074]]), trouser);
  const welt = cord(3, .0022, champagne);
  welt.points[0].set(.108, 1.291, .11); welt.points[1].set(.13, 1.293, .1); welt.points[2].set(.152, 1.297, .084);
  welt.update();
  torso.add(welt.mesh);

  // Sleeved arms, each in its own group so the hand can be posed after the IK.
  const sleeves = { cloth: wool, dark: trouser, hem: champagne, skin, cable: wool } as unknown as Parameters<typeof arm>[4];
  const limbs = [-1, 1].map(side => {
    const group = new Group();
    torso.add(group);
    const solve = arm(group, side, false, true, sleeves);
    const hand = group.children[group.children.length - 1] as Group;
    hand.scale.setScalar(1.04);
    const fingers = hand.children.slice(1, 5) as Object3D[];
    return { side, solve, hand, fingers };
  });
  const near = limbs[0];
  const shod = { ...sleeves, dark: trouser, skin: leather };
  const rightLeg = leg(figure, 1, false, shod), leftLeg = leg(figure, -1, false, shod);

  // The two fronts of the coat and their night lining.
  const skyShared = {
    ...m.shared, side: { value: 1 }, trace: { value: 0 }, amberWait: { value: 0 }, approve: { value: 0 },
    path: { value: [] as Vector2[] },
  };
  const route = [[.93, .1], [.78, .07], [.82, .2], [.66, .18], [.7, .31]];
  route.forEach((_, i) => { skyShared.path.value[i] = new Vector2(); });

  const wings = [-1, 1].map(side => {
    const geometry = sheet(side, COLS, ROWS);
    (geometry.getAttribute('uv') as BufferAttribute).setUsage(DynamicDrawUsage);
    const lining = new ShaderMaterial({
      uniforms: { ...skyShared, side: { value: side } }, vertexShader: NIGHT_VERTEX, fragmentShader: NIGHT_FRAGMENT,
    });
    lining.onBeforeRender = project;
    for (const material of [lining, outer]) {
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      figure.add(mesh);
    }
    const front = cord(ROWS + 1, .0027, champagne), hem = cord(COLS + 1, .0027, champagne),
      lip = cord(COLS / 2 + 1, .0022, champagne);
    figure.add(front.mesh, hem.mesh, lip.mesh);
    const curve = () => [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    return { side, geometry, front, hem, lip, top: curve(), bottom: curve(), drop: curve(), seam: curve(),
      grip: new Vector3(), flutter: 0, swing: 0, trail: new Vector3(), open: 1 };
  });
  type Wing = typeof wings[number];

  const t0 = new Vector3(), t1 = new Vector3(), t2 = new Vector3(), t3 = new Vector3();
  let clock = 0;
  /** A Coons patch between seam, top edge, hem and the hanging front, then fluted. */
  function cloth3(w: Wing, u: number, v: number, out: Vector3) {
    const s = w.side, A = w.top[0], H = w.top[4], B = w.bottom[0], C = w.bottom[4];
    spline(w.top, u, t0); spline(w.bottom, u, t1); spline(w.seam, v, t2); spline(w.drop, v, t3);
    const a = (1 - u) * (1 - v), b = u * (1 - v), c = (1 - u) * v, d = u * v;
    out.set(
      t0.x * (1 - v) + t1.x * v + t2.x * (1 - u) + t3.x * u - (A.x * a + H.x * b + B.x * c + C.x * d),
      t0.y * (1 - v) + t1.y * v + t2.y * (1 - u) + t3.y * u - (A.y * a + H.y * b + B.y * c + C.y * d),
      t0.z * (1 - v) + t1.z * v + t2.z * (1 - u) + t3.z * u - (A.z * a + H.z * b + B.z * c + C.z * d));
    const open = w.open;
    const across = sin(pi * u), down = sin(pi * v);
    const body = v ** .55 * (.3 + .7 * across);
    const phase = u * pi * (9 - 2 * open) + 2.1 * v * u + s * .7;
    const flute = sin(phase) + .28 * sin(phase * 2.2 + v * 3);
    out.z += flute * body * (.022 + .008 * v) * (1 - .25 * u) - .075 * across * down * open;
    out.x += s * .012 * cos(phase) * body;
    // The loose weight of the hem keeps settling after the hand has stopped.
    const wave = sin(clock * 1.7 - v * 3.4 + u * 4 + s) * v * v * w.flutter;
    out.z += wave * .022 * (.4 + u);
    out.x += wave * .009 * s + w.swing * v * v * u * s;
    out.addScaledVector(w.trail, v * v);
    // Keep the whole sweep inside the stage.
    const r = Math.hypot(out.x, out.z);
    if (r > .575) { out.x *= .575 / r; out.z *= .575 / r; }
    out.y = Math.max(.012, out.y);
    return out;
  }
  const vertex = new Vector3(), last = new Vector3();
  function drape(w: Wing) {
    const s = w.side, o = w.open, H = w.grip, wide = s > 0 ? 1 : .88;
    w.top[0].set(s * .002, 1.14, -.118);
    w.top[1].set(s * .13, 1.14, -.094);
    w.top[2].set(s * .172, 1.19, .004);
    w.top[3].set(mix(s * .092, H.x, .3), mix(1.25, H.y, .42) - .02 * o, mix(.116, H.z, .42));
    w.top[4].copy(H);
    w.seam[0].copy(w.top[0]);
    w.seam[1].set(s * .002, .86, -.15 - .025 * o);
    w.seam[2].set(s * .002, .6, -.17 - .05 * o);
    w.seam[3].set(s * .002, .34, -.18 - .075 * o);
    w.seam[4].set(s * .002, .11, -.185 - .095 * o);
    const C = w.bottom[4].set(s * mix(.018, .45 * wide, o), mix(.13, s > 0 ? .17 : .08, o), mix(.19, .17, o));
    w.bottom[0].copy(w.seam[4]);
    w.bottom[1].set(s * mix(.1, .17, o), mix(.11, .055, o), mix(-.17, s > 0 ? -.19 : -.27, o));
    w.bottom[2].set(s * mix(.19, .34 * wide, o), mix(.11, .045, o), mix(-.07, s > 0 ? -.11 : -.2, o));
    w.bottom[3].set(s * mix(.14, .45 * wide, o), mix(.11, .05, o), mix(.13, s > 0 ? .03 : -.04, o));
    w.drop[0].copy(H);
    for (let i = 1; i < 4; i++) {
      const k = i / 4;
      w.drop[i].lerpVectors(H, C, k);
      w.drop[i].x += s * o * [0, .045, .065, .045][i];
      w.drop[i].z += o * [0, .015, .02, .012][i] + (1 - o) * .012;
    }
    w.drop[4].copy(C);
    const positions = w.geometry.getAttribute('position') as BufferAttribute;
    const chart = w.geometry.getAttribute('uv') as BufferAttribute;
    let run = 0;
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
      cloth3(w, i / COLS, j / ROWS, vertex);
      run = i ? run + vertex.distanceTo(last) : 0;
      last.copy(vertex);
      chart.setXY(j * (COLS + 1) + i, s * run, vertex.y);
      positions.setXYZ(j * (COLS + 1) + i, vertex.x, vertex.y, vertex.z);
      if (i === COLS) w.front.points[j].copy(vertex);
      if (j === ROWS) w.hem.points[i].copy(vertex);
      if (j === 0 && i >= COLS / 2) w.lip.points[i - COLS / 2].copy(vertex);
    }
    positions.needsUpdate = chart.needsUpdate = true;
    w.geometry.computeVertexNormals();
    w.front.update(); w.hem.update(); w.lip.update();
  }

  // The stars he takes out of the lining.
  const spikes = starGeometry();
  const mote = (color: number) => {
    const mesh = new Mesh(spikes, new MeshBasicMaterial({ color, toneMapped: false, side: DoubleSide }));
    const halo = glow(color, .17, .85);
    mesh.add(halo);
    figure.add(mesh);
    return mesh;
  };
  const amber = mote(TONE.amber), mint = mote(TONE.mint);

  // A rounded walnut desk corner, its last strip of task light going out.
  const walnut = cloth(stage, TONE.walnut, .48, `float g = vCloth.x*170. + 2.8*sin(vCloth.y*9. + vCloth.z*24.);
    diffuseColor.rgb *= .82 + .2*sin(g) + .09*sin(g*3.7);`);
  const corner = (p: Vector3, angle: number) => {
    const x = sin(angle), z = cos(angle);
    if (Math.abs(x) > 1e-6) p.x *= Math.abs(x) ** -.6;
    if (Math.abs(z) > 1e-6) p.z *= Math.abs(z) ** -.6;
  };
  add(desk, cut([[.003, .088, .088], [.012, .095, .095], [.69, .095, .095], [.694, .088, .088]], corner, 64, 1), walnut);
  add(desk, cut([[.694, 0, 0], [.696, .11, .11], [.72, .114, .114], [.73, .106, .106], [.731, 0, 0]], corner, 64, 2), walnut);
  const task = new MeshBasicMaterial({ color: TONE.light, toneMapped: false });
  add(desk, cut([[.683, .097, .097], [.69, .097, .097]], corner, 64, 1), task);
  const lamp = glow(TONE.light, .34, .4);
  lamp.position.set(-.05, .71, .11);
  desk.add(lamp);
  desk.position.set(.365, 0, -.255);

  const shadow = new Mesh(new CircleGeometry(.3, 40), new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { level: { value: 1 } },
    vertexShader: 'varying vec2 q; void main(){ q = position.xy/.3; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float level; varying vec2 q; void main(){ gl_FragColor = vec4(0.,0.,0., level*.42*pow(max(0.,1.-length(q)),1.4)); }',
  }));
  shadow.rotation.x = -pi / 2;
  shadow.position.y = .003;
  figure.add(shadow);
  // Starlight spilling on the floor out of the open coat.
  const spill = glow(0x8796ff, .75, .2);
  spill.position.set(.08, .14, -.12);
  figure.add(spill);

  const goal = [new Vector3(), new Vector3()];
  const onLining = new Vector3(), offer = new Vector3(), tip = new Vector3(), palm = new Vector3();
  const fingersAt = new Vector3(), facing = new Vector3(), side = new Vector3(), axis = new Vector3();
  const basis = new Matrix4(), turned = new Quaternion(), inverse = new Matrix4();
  const hip = new Vector3(0, .93, 0), moved = new Vector3();
  let phase = 0, previous = '', walk = 0, speed = 0;

  /** Turn a solved hand toward a chosen finger direction and palm normal. */
  function orient(hand: Group, fingers: Vector3, normal: Vector3, amount: number) {
    axis.copy(fingers).normalize();
    facing.copy(normal).addScaledVector(axis, -normal.dot(axis)).normalize();
    side.crossVectors(axis, facing);
    turned.setFromRotationMatrix(basis.makeBasis(side, axis, facing));
    hand.quaternion.slerp(turned, amount);
  }
  const forward = new Vector3(), up = new Vector3(0, 1, 0);

  function update(f: Frame) {
    const w = f.weight, live = !f.reduced;
    const wait = w['needs-you'], done = w.approved, think = w.thinking, hear = w.listening,
      talk = w.speaking, away = w.unbound;
    const t = live ? f.time : 0;
    const voice = live ? f.voice : .6 * talk;
    if (previous !== f.mood) phase = 0;
    previous = f.mood;
    phase = live ? phase + f.dt : 6;
    clock = t;
    const breath = sin(t * 1.6);
    const beat = live ? f.beat : 0;

    const presence = limit(f.presence);
    const arrive = smooth(presence, .3, 1);
    const leave = smooth(away, .05, .95);
    root.visible = presence > 0;
    m.shared.top.value = presence >= 1 ? 3 : presence * 1.95;
    m.shared.clock.value = t;
    m.shared.dusk.value = f.night;
    m.shared.voice.value = voice;

    const moving = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
    speed = live && f.dt > 0 ? MathUtils.damp(speed, moving, 10, f.dt) : moving;
    // He keeps walking while he arrives, and again as he takes his leave.
    const stepping = live ? Math.max(speed, sin(pi * arrive) * .9, sin(pi * leave), .45 * away) : 0;
    walk += live ? f.dt * 5.8 * Math.min(1, stepping * 2) : 0;
    const step = sin(walk) * stepping;
    // Contrapposto: one foot half a step ahead of the other.
    const still = 1 - limit(stepping);
    rightLeg(step * .8 - .3 * still - away * .25, Math.max(0, cos(walk)) * stepping, .015, .02);
    leftLeg(-step * .8 + .62 * still + away * .45, Math.max(0, -cos(walk)) * stepping + (live ? 0 : .35 * away), .015, .0);

    figure.position.set(0, 0, -.14 * (1 - arrive) - .1 * leave);
    figure.rotation.y = pi * leave - .1 * (1 - hear) + .12 * hear * f.look.yaw - .05 * hear + .012 * sin(t * .5);

    // A courteous stoop from the hips.
    const stoop = .12 + .06 * hear + .11 * beat * done + .045 * done + .02 * think - .08 * away;
    torso.rotation.set(stoop + .05 + .006 * breath, (.3 * think) + .09 * hear * f.look.yaw + .06 * (1 - hear), -.085 - .01 * think + .03 * hear + .02 * talk * sin(t * 1.3));
    moved.copy(hip).applyEuler(torso.rotation);
    torso.position.copy(hip).sub(moved);
    torso.position.y += .003 * breath;
    torso.updateMatrix();
    inverse.copy(torso.matrix).invert();

    // Where each front is held, in the figure's space.
    const free = limit(think + wait + done); // his near hand leaves its fold
    const settle = .006 * sin(t * .9) * (1 - hear);
    const [a, b] = wings;
    const openness = arrive * (1 - leave);
    b.open = openness;
    a.open = openness * (1 - .26 * free - .08 * hear);
    const phrase = talk * (live ? voice : .7);
    b.grip.set(.475 + .012 * phrase - .025 * hear - .03 * think, .955 + .09 * think + settle + .12 * phrase - .05 * hear + .03 * wait, .19 + .03 * phrase + .07 * think);
    a.grip.set(-.245 - .05 * phrase - .02 * hear, 1.005 - settle + .085 * phrase - .045 * hear, .185);
    onLining.set(-.23, .88, .09);
    a.grip.lerp(onLining, free);
    for (const wing of wings) {
      onLining.set(wing.side * .055, 1.02, .2);
      wing.grip.lerp(onLining, 1 - wing.open);
      wing.flutter = live ? (.45 + .5 * talk) * (1 - (wing.side < 0 ? .97 : .7) * hear) + .7 * stepping : 0;
      wing.swing = live ? .009 * sin(t * 1.15 + wing.side) * (1 - hear) + .02 * beat * talk : 0;
      wing.trail.set(live ? -f.travel.x * .075 : 0, 0, live ? -f.travel.z * .075 - .06 * sin(pi * arrive) : 0);
      drape(wing);
    }
    spill.material.opacity = (.08 + .18 * f.night + .08 * voice) * openness;

    // Hands. Thumbs rest in the folds unless there is a task.
    goal[1].copy(b.grip);
    goal[0].copy(a.grip);

    // Thinking: one fingertip walks the path from star to star.
    const progress = live ? (phase % 6.4) / 6.4 : .78;
    const along = smooth(progress, .06, .86);
    skyShared.trace.value = think > .35 ? along : 0;
    const k = Math.min(3, Math.floor(along * 4)), q = along * 4 - k;
    cloth3(b, mix(route[k][0], route[k + 1][0], q), mix(route[k][1], route[k + 1][1], q), tip);
    route.forEach(([u, v], i) => {
      const chart = b.geometry.getAttribute('uv');
      const at = Math.round(v * ROWS) * (COLS + 1) + Math.round(u * COLS);
      skyShared.path.value[i].set(chart.getX(at), chart.getY(at));
    });
    fingersAt.set(.8, -.05, -.55).normalize();
    offer.copy(tip).addScaledVector(fingersAt, -.135);
    offer.z += .03;
    goal[0].lerp(offer, think);

    // Needs-you: pluck an amber star and hold it out on an open palm.
    const pluck = live ? smooth(phase, .35, 1.35) : 1;
    cloth3(a, .66, .4, onLining);
    onLining.z += .06;
    offer.set(-.215 + .006 * sin(t * 1.2), 1.17 + .014 * breath, .375);
    palm.lerpVectors(onLining, offer, pluck);
    goal[0].lerp(palm, wait);

    // Approved: a mint star goes into his breast pocket.
    const tuck = live ? smooth(phase, .45, 1.25) : 1;
    offer.set(.085, 1.29, .185).applyMatrix4(torso.matrix);
    palm.lerpVectors(onLining, offer, tuck);
    palm.z += .1 * sin(pi * tuck);
    goal[0].lerp(palm, done);

    for (let i = 0; i < 2; i++) {
      goal[i].applyMatrix4(inverse);
      limbs[i].solve(goal[i]);
    }
    // Grip: fingers curl over the piped edge.
    for (const limb of limbs) {
      limb.fingers.forEach((finger, i) => {
        let curl = mix(.85 + i * .16, .12 + i * .05, away);
        if (limb === near) curl = mix(curl, i === 0 ? 0 : 1.6, think);
        if (limb === near) curl = mix(curl, .08 + i * .05, wait);
        finger.rotation.x = curl;
      });
    }
    for (const limb of limbs) {
      forward.set(limb.side * .25, -.55, .8).transformDirection(inverse);
      facing.set(-limb.side * .35, -.45, -.8).transformDirection(inverse);
      orient(limb.hand, forward, facing, .9 * (1 - away));
    }
    if (think > .001) {
      forward.copy(fingersAt).transformDirection(inverse);
      facing.set(.2, -1, .1);
      orient(near.hand, forward, facing, think);
    }
    if (wait > .001) {
      forward.set(-.3, .08, 1).transformDirection(inverse);
      palm.copy(up).transformDirection(inverse);
      orient(near.hand, forward, palm, wait * pluck);
    }
    if (done > .001) {
      forward.set(.9, .25, -.25);
      palm.set(0, -.15, -1);
      orient(near.hand, forward, palm, done * tuck);
    }

    // The stars.
    amber.visible = wait > .04;
    if (amber.visible) {
      amber.position.copy(palm.lerpVectors(onLining, offer.set(-.225, 1.232 + .012 * sin(t * 2), .46), pluck));
      // Follow the solved hand once it is out.
      tip.set(0, .065, .06).applyQuaternion(near.hand.quaternion).add(near.hand.position).applyMatrix4(torso.matrix);
      amber.position.lerp(tip, pluck);
      amber.rotation.set(0, t * .7, .25 * sin(t * .9));
      amber.scale.setScalar(Math.max(.001, wait) * (1.12 + .12 * sin(t * 3.1)));
    }
    mint.visible = done > .04;
    if (mint.visible) {
      tip.set(0, .09, .025).applyQuaternion(near.hand.quaternion).add(near.hand.position).applyMatrix4(torso.matrix);
      offer.set(.133, 1.307, .125).applyMatrix4(torso.matrix);
      const inPocket = live ? smooth(phase, 1.15, 1.6) : 1;
      mint.position.lerpVectors(tip, offer, inPocket);
      mint.rotation.set(0, 0, t * .25);
      mint.scale.setScalar(Math.max(.001, done) * mix(1, .7, inPocket));
    }
    skyShared.amberWait.value = wait * (.7 + .3 * sin(t * 3.1));
    skyShared.approve.value = done;

    // He meets your eye, tipping his head; the stoop is undone at the neck.
    const attend = .55 + .45 * hear + .2 * talk;
    head.position.set(0, 1.497, .002 + .012 * hear);
    head.rotation.set(
      -stoop * .8 + f.look.pitch * attend * (1 - think) + .3 * think + .2 * beat * done + .09 * done - .03 * voice,
      (f.look.yaw * attend - torso.rotation.y) * (1 - think) + .35 * think - .28 * wait - .06 * talk - .1 * away,
      .17 + .1 * hear + .045 * sin(t * .43) - .07 * wait, 'YXZ');

    // The desk stays with the office.
    const home = arrive * (1 - leave) * (1 - limit(speed * 2.5));
    desk.visible = home > .02 && presence > .5;
    desk.scale.set(1, Math.max(.001, home), .9);
    const dim = 1 - .8 * smooth(openness, .6, 1) * (1 - done * .7);
    task.color.setHex(TONE.light).multiplyScalar(.25 + .75 * dim);
    lamp.material.opacity = (.12 + .4 * f.night) * dim * home;
  }

  return { root, update };
}
