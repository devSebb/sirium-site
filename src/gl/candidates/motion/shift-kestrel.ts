import {
  AdditiveBlending, Bone, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler,
  ExtrudeGeometry, Float32BufferAttribute, Group, LatheGeometry, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Quaternion, ShaderMaterial, Shape, Skeleton, SkinnedMesh, SphereGeometry, TorusGeometry,
  TubeGeometry, Uint16BufferAttribute, Vector2, Vector3, type BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { Engraving, Inlay, Shade, type Point } from './etch';
import { sculpt } from './sculpt';

/**
 * Kestrel, the relay skater. A tailored adult figure on two hubless rings, solved from the
 * floor up: each ring rolls on its own contact, the boot rides in the ring, the knees and hips
 * follow, and the relay baton leads the right hand.
 *
 * Side -1 is Kestrel's right (the offering hand, screen left). Skates live in the heading frame.
 */

const COBALT = 0x24348f, ORANGE = 0xcf4309, CREAM = 0xf3e6cf, CHARCOAL = 0x3b3537, LEATHER = 0x2b2322;
const R = 0.212, SOLE = 0.09, THIGH = 0.43, SHIN = 0.42, UPPER = 0.29, FORE = 0.265, PALM = 0.066;

const lin = (hex: number) => `vec3(${new Color(hex).toArray().map(n => n.toFixed(4)).join(',')})`;
const mix = MathUtils.lerp, step = MathUtils.smoothstep;
const hash = (n: number) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

const GRAIN = Float32Array.from({ length: 1024 }, (_, i) => hash(i));
/** Value noise, for folds that never repeat from one sleeve to the next. */
function noise(x: number, y: number, z: number) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const e = (t: number) => t * t * (3 - 2 * t);
  const a = e(x - X), b = e(y - Y), c = e(z - Z);
  const h = (i: number, j: number, k: number) => GRAIN[((X + i) * 73 + (Y + j) * 157 + (Z + k) * 311) & 1023];
  return mix(mix(mix(h(0, 0, 0), h(1, 0, 0), a), mix(h(0, 1, 0), h(1, 1, 0), a), b),
    mix(mix(h(0, 0, 1), h(1, 0, 1), a), mix(h(0, 1, 1), h(1, 1, 1), a), b), c);
}
/** Crisp ridges between soft hollows: how nylon and cotton drill break. */
const fold = (x: number, y: number, z: number) => (1 - Math.abs(2 * noise(x, y, z) - 1)) ** 2 - .36;

// ---------------------------------------------------------------- materials

function atelier() {
  const shared = {
    uDusk: { value: 0 }, uGone: { value: 0 }, uClock: { value: 0 },
    uLamp: { value: new Vector3() }, uLampColor: { value: new Color(TONE.light) }, uLampLevel: { value: 1 },
    uWind: { value: new Vector3() },
  };
  let serial = 0;
  function cloth(color: number, roughness: number, { metal = 0, zone = '', relief = '', vertex = '', head = '', twoSided = false, tinted = false } = {}) {
    const material = new MeshStandardMaterial({ color, roughness, metalness: metal, vertexColors: tinted, side: twoSided ? DoubleSide : 0 });
    const key = 'kestrel-' + serial++;
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, shared);
      shader.vertexShader = 'varying vec3 vRest; uniform float uClock; uniform vec3 uWind;\n' + head +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position;\n' + vertex);
      shader.fragmentShader = `varying vec3 vRest;
        uniform float uDusk, uGone, uLampLevel, uClock; uniform vec3 uLamp, uLampColor;
        float h3(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
        float relief(vec3 p){ return ${relief || '0.'}; }
        ` + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float veil = .65*n3(vRest*34.) + .35*n3(vRest*91.);
          if (uGone > .001 && veil < uGone*1.02) discard;
          { vec3 p = vRest; ${zone} }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          ${relief ? `{
            vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
            vec3 r1 = cross(py, normal), r2 = cross(normal, px);
            float det = dot(px, r1), h = relief(vRest);
            vec2 d = vec2(relief(vRest + dFdx(vRest)) - h, relief(vRest + dFdy(vRest)) - h);
            normal = normalize(abs(det)*normal - sign(det)*(d.x*r1 + d.y*r2));
          }` : ''}`)
        .replace('#include <opaque_fragment>', `
          vec3 lampV = (viewMatrix*vec4(uLamp,1.)).xyz + vViewPosition;
          float lampD = length(lampV);
          float lampN = .3 + .7*max(0., dot(normal, lampV/max(lampD,.001)));
          outgoingLight += diffuseColor.rgb*uLampColor*uLampLevel*lampN*(.35+.65*uDusk)*1.5/(1.+lampD*lampD*75.);
          float grazing = pow(1.-clamp(dot(normal, normalize(vViewPosition)),0.,1.), 2.6);
          vec3 sheen = mix(vec3(.36,.45,.86), vec3(1.,.62,.27), .5-.5*normal.x);
          outgoingLight += sheen*grazing*(.035+.36*uDusk) + diffuseColor.rgb*uDusk*.17;
          outgoingLight += vec3(1.,.66,.26)*2.2*(1.-smoothstep(0.,.05,veil-uGone*1.02))*step(.001,uGone);
          #include <opaque_fragment>`);
    };
    return material;
  }
  return { shared, cloth };
}

// ---------------------------------------------------------------- geometry helpers

/** Tapered sweep with a fixed vertex count, so two poses of a hand can be morph targets. */
function sweep(points: Vector3[], radius: (t: number) => number, normal: Vector3, sides: number, steps: number, flat = 1) {
  const curve = new CatmullRomCurve3(points, false, 'centripetal');
  const at: number[] = [], index: number[] = [], uv: number[] = [];
  const p = new Vector3(), t = new Vector3(), n = normal.clone(), b = new Vector3();
  for (let j = 0; j <= steps; j++) {
    const v = j / steps;
    curve.getPoint(v, p); curve.getTangent(v, t);
    b.crossVectors(t, n).normalize(); n.crossVectors(b, t).normalize();
    const r = Math.max(1e-5, radius(v));
    for (let i = 0; i < sides; i++) {
      const a = 2 * pi * i / sides, x = cos(a) * r, z = sin(a) * r * flat;
      at.push(p.x + b.x * x + n.x * z, p.y + b.y * x + n.y * z, p.z + b.z * x + n.z * z);
      uv.push(i / sides, v);
      if (j === steps) continue;
      const k = j * sides + i, l = j * sides + (i + 1) % sides;
      index.push(k, l + sides, l, k, k + sides, l + sides);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
function wire(radius: number, ...p: number[][]) {
  const path = new CatmullRomCurve3(p.map(q => v3(q[0], q[1], q[2])));
  path.arcLengthDivisions = p.length * 6;
  return new TubeGeometry(path, p.length * 4, radius, 5);
}
function paint(g: BufferGeometry, color: number | ((p: Vector3, i: number) => Color)) {
  const pos = g.getAttribute('position'), p = new Vector3(), c = new Color(typeof color === 'number' ? color : 0);
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) (typeof color === 'number' ? c : color(p.fromBufferAttribute(pos, i), i)).toArray(out, i * 3);
  g.setAttribute('color', new Float32BufferAttribute(out, 3));
  return g;
}
function fuse(...parts: BufferGeometry[]) {
  const plain = parts.map(g => {
    const q = g.index ? g : g.clone();
    if (!q.index) q.setIndex(Array.from({ length: q.getAttribute('position').count }, (_, i) => i));
    for (const name of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) q.deleteAttribute(name);
    return q;
  });
  return mergeGeometries(plain)!;
}
/** Attach a limb authored in its straight rest pose, hanging down from the origin. */
function skin(g: BufferGeometry, material: MeshStandardMaterial, bones: Bone[], rest: Vector3[], weigh: (y: number) => number[]) {
  const pos = g.getAttribute('position'), ids: number[] = [], w: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = weigh(pos.getY(i));
    for (let j = 0; j < 4; j++) { ids.push(j < bones.length ? j : 0); w.push(k[j] ?? 0); }
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(ids, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(w, 4));
  const mesh = new SkinnedMesh(g, material);
  mesh.bind(new Skeleton(bones, rest.map(r => new Matrix4().makeTranslation(-r.x, -r.y, -r.z))), new Matrix4());
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- hands

type Digits = { curl: number[][]; spread: number; thumb: number[][] };
const HANDS: Digits[] = [
  // Open and offering. Relaxed. Closed round the baton. Flat, to roll it.
  { curl: [[.16, .2, .12], [.2, .24, .14], [.27, .3, .16], [.34, .34, .2]], spread: 1.25, thumb: [[.8, .52, .3], [.66, .72, .2], [.55, .82, .06]] },
  { curl: [[.3, .42, .22], [.4, .5, .26], [.48, .56, .28], [.54, .58, .3]], spread: .7, thumb: [[.6, .68, .42], [.4, .85, .32], [.26, .93, .24]] },
  { curl: [[1.0, 1.35, .7], [1.12, 1.4, .72], [1.18, 1.42, .74], [1.22, 1.4, .76]], spread: .2, thumb: [[.62, .55, .56], [.12, .72, .68], [-.42, .72, .54]] },
  { curl: [[.05, .07, .04], [.05, .07, .04], [.06, .08, .05], [.08, .1, .06]], spread: .35, thumb: [[.66, .74, .1], [.42, .9, .04], [.22, .97, 0]] },
];
function handShape(d: Digits, side: number) {
  const parts: BufferGeometry[] = [];
  parts.push(cut([[-.05, .022, .017], [-.03, .025, .019], [0, .028, .0195], [.026, .037, .019], [.058, .0425, .0165],
    [.084, .0425, .014], [.098, .037, .0105], [.103, .001, .001]], p => {
    const palm = limit(p.z / .012);
    p.z += palm * (.008 * bell((p.x - .024) / .015) * bell((p.y - .03) / .026) + .004 * bell((p.x + .026) / .014) * bell((p.y - .03) / .03)
      - .0045 * bell(p.x / .02) * bell((p.y - .058) / .022));
    for (let i = 0; i < 4; i++) if (p.z < 0) p.z -= .0022 * bell((p.x - (.0305 - i * .0205)) / .006) * bell((p.y - .09) / .01);
  }, 26, 3));
  const bones = [[.043, .026, .021], [.047, .030, .022], [.043, .028, .021], [.034, .021, .019]];
  for (let i = 0; i < 4; i++) {
    const x = .0305 - i * .0205, path = [v3(x, .066, .001)];
    const p = v3(x, .09 - .0042 * (i - 1) ** 2, .001);
    path.push(p.clone());
    let a = 0;
    const lean = (x - .002) * 3.4 * d.spread;
    for (let k = 0; k < 3; k++) {
      a += d.curl[i][k];
      const n = 3;
      for (let j = 0; j < n; j++) {
        const s = bones[i][k] / n, q = a - d.curl[i][k] * (j === 0 ? .36 : 0);
        p.add(v3(lean * s * cos(q), cos(q) * s, sin(q) * s));
        path.push(p.clone());
      }
    }
    const thick = i === 3 ? .0076 : .0088;
    parts.push(sweep(path, t => thick * (1 - .24 * t + .06 * bell((t - .47) / .05) + .04 * bell((t - .75) / .04)) * Math.sqrt(Math.max(0, 1 - limit((t - .9) / .1) ** 2)),
      v3(0, 0, 1), 10, 22, .95));
  }
  const p = v3(.013, .008, .004), path = [p.clone()];
  [.048, .034, .028].forEach((l, k) => {
    const dir = v3(d.thumb[k][0], d.thumb[k][1], d.thumb[k][2]).normalize();
    for (let j = 0; j < 2; j++) path.push(p.addScaledVector(dir, l / 2).clone());
  });
  parts.push(sweep(path, t => (.0152 - .0058 * t + .0008 * bell((t - .7) / .06)) * Math.sqrt(Math.max(0, 1 - limit((t - .9) / .1) ** 2)), v3(-.3, 0, 1), 10, 20, .9));
  const g = fuse(...parts), pos = g.getAttribute('position') as BufferAttribute;
  if (side > 0) {
    for (let i = 0; i < pos.count; i++) pos.setX(i, -pos.getX(i));
    const ix = g.index!;
    for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
  }
  g.computeVertexNormals();
  return g;
}
function hand(side: number, material: MeshStandardMaterial) {
  const shapes = HANDS.map(d => handShape(d, side)), g = shapes[0];
  g.morphAttributes.position = shapes.map(s => s.getAttribute('position') as BufferAttribute);
  g.morphAttributes.normal = shapes.map(s => s.getAttribute('normal') as BufferAttribute);
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- head

/** Takes the sculptor's sheets, but paints them as skin rather than engraved light. */
class Portrait extends Engraving {
  readonly at: number[] = [];
  readonly tri: number[] = [];
  readonly tone: number[] = [];
  eyes = false;
  tint: ((kind: number, p: Point, u: number, v: number) => Color) | undefined;
  override patch(kind: number, cols: number, rows: number, draw: (u: number, v: number) => Point, _grooves = 1, loop = false) {
    // The skater's eyes are modelled separately, a little more open than the engraved set.
    if (kind === Inlay && !this.eyes) return;
    if (cols === 144) { cols = 116; rows = 104; }
    const start = this.at.length / 3, n = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) {
      const p = draw(i / cols, j / rows), [x, y, z] = p;
      this.at.push(x * .001, (y - (this.stretch - 1) * Math.max(0, 138 - y)) * .001, (z < 0 ? z * .806 : z) * .001);
      (this.tint?.(kind, p, i / cols, j / rows) ?? new Color(1, 1, 1)).toArray(this.tone, this.tone.length);
      if (j === rows || i === cols) continue;
      const a = start + j * n + i, b = start + j * n + (i + 1) % n;
      this.tri.push(a, b, b + n, a, b + n, a + n);
    }
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.at, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.tone, 3));
    g.setIndex(this.tri);
    g.computeVertexNormals();
    return g;
  }
}

const HAIRLINE = [[0, 201], [.45, 199], [.8, 186], [1.05, 160], [1.25, 126], [1.42, 128], [1.55, 146], [1.85, 140], [2.15, 108], [2.6, 78], [3.2, 70]];
function hairline(a: number) {
  a = Math.abs(a);
  let i = 0;
  while (i < HAIRLINE.length - 2 && a > HAIRLINE[i + 1][0]) i++;
  const [p, q] = [HAIRLINE[i], HAIRLINE[i + 1]];
  return mix(p[1], q[1], step(a, p[0], q[0]));
}

function makeHead(cloth: ReturnType<typeof atelier>['cloth']) {
  const head = new Group(), pen = new Portrait();
  const base = new Color(0xc98d68), blush = new Color(0xc4634a), lipTone = new Color(0xa6503f), deep = new Color(0x7a4632);
  const c = new Color();
  pen.tint = (kind, [x, y, z], u, v) => {
    if (kind === Inlay) {
      const dx = (u - .5) * 30, dy = 8.2 * v - 4.1, r = Math.hypot(dx, dy);
      c.set(0xe9ddd0).lerp(deep, .55 * bell((Math.abs(u - .5) - .5) / .12) + .4 * limit((v - .68) / .3));
      if (r < 5.7) c.set(0x2a150c).lerp(new Color(0x7b4522), bell((r - 3.7) / 1.25) * (dy < 0 ? 1 : .55));
      if (r < 2.3) c.set(0x080506);
      if (Math.hypot(dx + 1.9, dy - 1.5) < .95) c.setRGB(1.7, 1.7, 1.7);
      return c;
    }
    if (kind === Shade) return c.set(y < 90 ? 0x5a2620 : Math.abs(y - 134) < 5 ? 0x1c1213 : 0x8a563f);
    const ax = Math.abs(x);
    c.copy(base);
    if (z > 0) {
      c.lerp(blush, .4 * bell((ax - 43) / 17) * bell((y - 110) / 13) + .3 * bell(x / 12) * bell((y - 102) / 9));
      c.lerp(deep, .32 * bell((ax - 32) / 17) * bell((y - 138) / 7) + .16 * bell((y - 50) / 14) * limit((ax - 20) / 30));
      const mouth = 71 + 1.6 * (x / 22) ** 2, up = y - mouth;
      const reach = Math.sqrt(Math.max(0, 1 - (x / 24) ** 2));
      const lips = limit((reach * (up > 0 ? 6.2 : 7.4) - Math.abs(up)) / 1.7);
      if (z > 45) c.lerp(lipTone, .72 * lips);
    } else c.lerp(deep, .12);
    return c;
  };
  const bust = sculpt('index', pen);
  // Almond eyes with a lash line that lifts at the outer corner.
  const eyelid = (s: number, u: number, rise: number, o: number) =>
    bust.surface(s * (bust.span + 30 * (u - .5)), 131 + 4 * (u - .5) + rise * sin(pi * u) ** .8, o);
  pen.eyes = true;
  for (const s of [-1, 1]) {
    pen.patch(Inlay, 44, 16, (u, v) => eyelid(s, u, -3.3 + 8.2 * v, .9 + 1.9 * sin(pi * u) * (.55 + .45 * sin(pi * v))));
    const line = (kind: number, w: number, rise: number, o: number, from = 0, to = 1, lift = 0) => pen.stroke(kind,
      Array.from({ length: 11 }, (_, i) => { const t = mix(from, to, i / 10), q = eyelid(s, Math.min(t, 1), rise, o + 1.6 * sin(pi * Math.min(t, 1))); q[1] += lift * t * t; return q; }), w, w * .6, .5, [0, 0, 1], 1, 22);
    line(Shade, 1.05, 4.9, 1.1, 0, 1, .5);
    line(0, 1.3, 6.3, .7);
    line(0, .8, -3.7, .6);
  }
  // Brows made of short, overlapping hairs that lift towards the temple.
  pen.tint = () => c.set(0x4b4142);
  for (const s of [-1, 1]) for (let i = 0; i < 17; i++) {
    const t = i / 16, x = bust.span - 17 + 35 * t, y = 150.4 + 4.6 * t - 6.5 * Math.max(0, t - .62) ** 1.2 * 2;
    pen.stroke(1, [bust.surface(s * x, y - 1.5, .5), bust.surface(s * (x + 2.6), y + .8, 1), bust.surface(s * (x + 6.4), y + 1.6 - 1.5 * t, .5)],
      1.75 - .7 * t, .55, .5, [0, 0, 1], 1, 5);
  }
  const g = pen.geometry();
  // Speech drops the lower lip and the chin. The dark mouth line opens between them.
  const pos = g.getAttribute('position'), open = new Float32Array(pos.count * 3);
  const lipY = (71 + .09 * 67) * .001;
  for (let i = 0; i < pos.count; i++) {
    // Settle the face into the beginning of a smile: corners up and back, cheeks full.
    const mx = Math.abs(pos.getX(i)), my = pos.getY(i);
    if (pos.getZ(i) > .02) {
      const corner = bell((mx - .025) / .010) * bell((my - lipY) / .011), apple = bell((mx - .040) / .014) * bell((my - .103) / .013);
      pos.setY(i, my + .0034 * corner + .0012 * apple);
      pos.setZ(i, pos.getZ(i) - .0016 * corner + .0026 * apple);
    }
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const under = step(lipY + .0004 + 3.2 * x * x - y, 0, .0012);
    const face = bell(x / .027) * step(z, .035, .065) * (y > .02 ? 1 : 0);
    open[i * 3] = 0;
    open[i * 3 + 1] = -.0052 * under * face * mix(1, .5, limit((lipY - y) / .04)) + .0009 * (1 - under) * face * bell((y - lipY - .003) / .005);
  }
  g.computeVertexNormals();
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [new Float32BufferAttribute(open, 3)];
  const skinMat = cloth(0xffffff, .54, {
    tinted: true, twoSided: true,
    relief: '.00007*n3(p*900.)',
    zone: `float cheek = exp(-pow((abs(p.x)-.034)/.02,2.)-pow((p.y-.114)/.013,2.)) + exp(-pow(p.x/.016,2.)-pow((p.y-.117)/.012,2.));
      float spot = smoothstep(.73,.84, n3(p*460.+7.));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.68,.5,.42), spot*min(1.,cheek)*.75*step(.02,p.z));`,
  });
  const face = new Mesh(g, skinMat);
  face.frustumCulled = false;
  head.add(face);

  // Eyelids: collapsed under the upper lash until they are needed.
  const shut: number[] = [], lidIdx: number[] = [], raised: number[] = [];
  const cols = 24, rows = 6;
  for (const s of [-1, 1]) {
    const start = shut.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i / cols, tilt = 4;
      const lid = (v: number, o: number) => {
        const [x, y, z] = bust.surface(s * (bust.span + 30 * (u - .5)), 131 + tilt * (u - .5) + (-3.4 + 8.5 * v) * sin(pi * u) ** .8, .95 + sin(pi * u) * o);
        return [x * .001, (y - (pen.stretch - 1) * Math.max(0, 138 - y)) * .001, z * .001];
      };
      const v = j / rows;
      raised.push(...lid(1, 1.2));
      shut.push(...lid(1 - v, 1.25 + 1.1 * sin(pi * v)));
      if (j === rows || i === cols) continue;
      const k = start + j * (cols + 1) + i, n = cols + 1;
      if (s > 0) lidIdx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      else lidIdx.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
    }
  }
  const lids = new BufferGeometry();
  lids.setAttribute('position', new Float32BufferAttribute(shut, 3));
  lids.setIndex(lidIdx); lids.computeVertexNormals();
  const closed = lids.getAttribute('position').clone();
  lids.setAttribute('position', new Float32BufferAttribute(raised, 3));
  lids.morphAttributes.position = [closed];
  lids.morphAttributes.normal = [lids.getAttribute('normal') as BufferAttribute];
  const lid = new Mesh(lids, cloth(0xb27853, .5, { twoSided: true }));
  head.add(lid);

  // --- Silver hair. A close undercut, then long locks integrated through a wind field.
  const at: number[] = [], tone: number[] = [], sway: number[] = [], tri: number[] = [];
  const roots = new Color(0x4a474d), steel = new Color(0x77757f), silver = new Color(0xc3c1c9), bright = new Color(0xffffff);
  const put = (p: Vector3, col: Color, s: number) => {
    at.push(p.x * .001, (p.y - (pen.stretch - 1) * Math.max(0, 138 - p.y)) * .001, p.z * .001);
    tone.push(col.r, col.g, col.b); sway.push(s);
  };
  const p = new Vector3(), q = new Vector3(), n = new Vector3(), col = new Color();
  const H = bust.height, A = 84, B = 16;
  for (let j = 0; j <= B; j++) for (let i = 0; i < A; i++) {
    const a = (i / A * 2 - 1) * pi, v = j / B, h = hairline(a);
    const y = h + (H - h) * sin(v * pi / 2);
    const [x, , z] = bust.skull(a, y);
    const grow = (1 + 9 * step(v, .22, .6)) * (.4 + .6 * step(v, 0, .06));
    p.set(x + sin(a) * grow * cos(v * pi / 2), y + grow * .8 * v, (z < 0 ? z * .806 : z) + cos(a) * grow * cos(v * pi / 2));
    col.copy(roots).lerp(steel, step(v, .25, .6) * .8 + .12 * hash(i * 3.1 + j));
    put(p, col, 0);
    if (j === B) continue;
    const k = j * A + i, l = j * A + (i + 1) % A;
    tri.push(k, l, l + A, k, l + A, k + A);
  }
  const centre = v3(0, 160, -14), radii = v3(80, 92, 96);
  const outward = (o: Vector3, from: Vector3) => o.subVectors(from, centre).divide(radii).divide(radii).normalize();
  const flow = new Vector3(), dir = new Vector3(), side = new Vector3(), up = new Vector3();
  const lock = (a: number, elevation: number, length: number, width: number, wind: Vector3, lift: number, curl: number, seed: number, light: number) => {
    const y = elevation;
    const [x, , z] = bust.skull(a, y);
    p.set(x, y, z < 0 ? z * .806 : z);
    outward(n, p);
    dir.copy(n).multiplyScalar(lift).add(wind).normalize();
    const start = at.length / 3, N = 11, S = 4;
    for (let j = 0; j <= N; j++) {
      const t = j / N;
      side.crossVectors(dir, n).normalize();
      if (side.lengthSq() < .5) side.set(0, 0, 1);
      up.crossVectors(side, dir).normalize();
      const w = width * (.42 + .58 * step(t, 0, .26)) * (1 - t ** 2.3) + .12;
      for (let i = 0; i < S; i++) {
        const b = 2 * pi * (i + .5) / S;
        q.copy(p).addScaledVector(side, cos(b) * w).addScaledVector(up, sin(b) * w * .42);
        const ridge = .5 + .5 * sin(b);
        col.copy(steel).lerp(silver, limit(.15 + .5 * ridge + .55 * t + light)).lerp(roots, .62 * (1 - step(t, 0, .3)) + .22 * hash(seed + i)).lerp(bright, .3 * ridge * bell((t - .55) / .2));
        put(q, col, t * t * (.6 + .8 * hash(seed)));
        if (j === N) continue;
        const k = start + j * S + i, l = start + j * S + (i + 1) % S;
        tri.push(k, l, l + S, k, l + S, k + S);
      }
      p.addScaledVector(dir, length / N);
      // Keep each lock outside the skull, riding on the layer beneath it.
      q.subVectors(p, centre).divide(radii);
      const d = q.length(), min = 1.05 + .13 * sin(pi * t);
      if (d < min) p.sub(centre).multiplyScalar(min / d).add(centre);
      outward(n, p);
      flow.copy(wind);
      flow.y += -.3 * t + .42 * sin(seed * 9 + t * 6.4);
      flow.z += .4 * sin(seed * 17 + t * 5.6);
      dir.lerp(flow, .2).normalize();
      dir.applyAxisAngle(side.set(.25, .1, 1).normalize(), curl * t * t);
    }
  };
  const COUNT = 236;
  for (let i = 0; i < COUNT; i++) {
    const r = hash(i * 1.37), s = hash(i * 2.71 + 4), k = hash(i * 5.13 + 9);
    const a = (i / COUNT * 2 - 1) * pi, ax = Math.abs(a), right = a > .5;
    const base = Math.max(hairline(a) + 1, right ? mix(200, 190, limit((ax - .9) / 1.4)) : mix(200, 158, limit((ax - .5) / 1.2)));
    const y = Math.min(H - 4, base + (H - base) * r ** 1.1 * .97);
    const front = cos(a) > .6 && y < 226;
    // The breeze crosses the crown from Kestrel's left and curls the ends back up.
    const wind = right && y < 214 ? v3(-.62 + .4 * s, .3 + .4 * k, -.62)
      : front ? v3(-.9, .25 - .75 * s, .34 - .3 * k) : v3(-.92, -.02 + .42 * s, -.4 + .5 * k);
    const length = right && y < 214 ? 48 + 30 * k : front ? 80 + 36 * k : 78 + 62 * k;
    lock(a, y, length, 3.4 + 3.4 * s, wind, (front ? .55 : .8) + .5 * k, (k < .55 ? -1 : 1) * (.12 + .34 * s), i * .731, .22 * s - .06);
  }
  // A forelock falls across the temple; its ends lift away from the eye.
  for (let i = 0; i < 26; i++) {
    const s = hash(i * 4.7 + 2), k = hash(i * 8.3 + 1), a = .55 - 1.35 * i / 25;
    lock(a, hairline(a) + 2 + 14 * s, 72 + 30 * k, 2.8 + 2.4 * s, v3(-.78, -.42 - .3 * k, .42 - .2 * s), .95, -(.1 + .24 * k), i * 1.37 + 40, .12 * s);
  }
  // Loose, fine strands break the outline.
  for (let i = 0; i < 44; i++) {
    const s = hash(i * 3.3), k = hash(i * 7.9), a = (s * 2 - 1) * 2.4;
    lock(a, Math.min(H - 3, Math.max(hairline(a) + 6, 200 + 36 * k)), 92 + 46 * k, 1.1, v3(-.9, -.05 + .4 * s, -.3 + .5 * k), .8, (i % 2 ? 1 : -1) * (.3 + .3 * k), i * 1.93, .3);
  }
  const hair = new BufferGeometry();
  hair.setAttribute('position', new Float32BufferAttribute(at, 3));
  hair.setAttribute('color', new Float32BufferAttribute(tone, 3));
  hair.setAttribute('sway', new Float32BufferAttribute(sway, 1));
  hair.setIndex(tri); hair.computeVertexNormals();
  const locks = new Mesh(hair, cloth(0xffffff, .47, {
    metal: .1, tinted: true, twoSided: true, head: 'attribute float sway;\n',
    vertex: `float gust = uClock*1.9 + position.x*24. + position.y*17.;
      transformed += sway*(uWind + vec3(.0055*sin(gust), .0045*sin(gust*1.27+1.), .005*cos(gust*.83)));`,
  }));
  locks.frustumCulled = false;
  head.add(locks);
  head.scale.setScalar(1.07);
  return { head, face, lid, skinMat };
}

// ---------------------------------------------------------------- skates

function skate(side: number, m: Record<'rubber' | 'metal' | 'leather' | 'sock' | 'line', MeshStandardMaterial>) {
  const root = new Group(), wheel = new Group();
  root.add(wheel);
  wheel.position.y = R;
  // Profile runs round the section: tread, cobalt shoulder, then a deep machined channel.
  const lathe = (profile: number[][], sides = 72): BufferGeometry =>
    new LatheGeometry(profile.map(([r, x]) => new Vector2(r, x)), sides).rotateZ(-pi / 2);
  const tread: BufferGeometry[] = [
    paint(lathe([[R - .0135, -.0205], [R - .005, -.0175], [R - .0012, -.011], [R, -.004], [R, .004], [R - .0012, .011], [R - .005, .0175], [R - .0135, .0205]]), 0x242327),
  ];
  for (const s of [-1, 1]) {
    const p = [[R - .029, .019 * s], [R - .022, .0222 * s], [R - .0135, .0205 * s]];
    tread.push(paint(lathe(s < 0 ? p : p.reverse()), COBALT));
  }
  wheel.add(new Mesh(fuse(...tread), m.rubber));
  const channel = [lathe([[R - .029, .0195], [R - .034, .0195], [R - .035, .0165], [R - .0315, .012], [R - .0315, -.012], [R - .035, -.0165], [R - .034, -.0195], [R - .029, -.0195]])];
  for (let i = 0; i < 24; i++) {
    const pin = new CylinderGeometry(.0024, .0024, .004, 8);
    pin.translate(0, R - .0335, 0).rotateX(i / 24 * 2 * pi);
    channel.push(pin);
  }
  wheel.add(new Mesh(fuse(...channel), m.metal));
  const pin = [-1, 1].map(s => new TorusGeometry(R - .0292, .0021, 5, 72).rotateY(pi / 2).translate(s * .0203, 0, 0));
  wheel.add(new Mesh(fuse(...pin), m.line));

  // The carriage: a footplate and two hooked arms on rollers in the channel.
  const inner = -side * .034;
  const metal: BufferGeometry[] = [];
  const slab = (shape: Shape, depth: number, bevel: number) =>
    new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 9 });
  for (const e of [-1, 1]) {
    // A claw from the channel, up past the edge of the boot, to its hinge.
    const claw = new Shape();
    claw.moveTo(.100, .052);
    claw.bezierCurveTo(.150, .062, .158, .128, .118, .136);
    claw.bezierCurveTo(.092, .140, .080, .122, .082, .096);
    claw.lineTo(.097, .096);
    claw.bezierCurveTo(.096, .116, .106, .122, .117, .119);
    claw.bezierCurveTo(.138, .112, .132, .076, .096, .068);
    claw.closePath();
    const g = slab(claw, .009, .002).rotateY(-pi / 2);
    if (e < 0) g.rotateY(pi);
    g.translate(side * .017 + (e > 0 ? .0045 : -.0045), -.012, 0);
    metal.push(g);
    for (const [y, z, r] of [[.086, .089, .0095], [.048, .1, .0105]]) {
      metal.push(new CylinderGeometry(r, r, .018, 18).rotateZ(pi / 2).translate(side * .017, y, e * z));
      metal.push(new CylinderGeometry(r * .45, r * .45, .022, 6).rotateZ(pi / 2).translate(side * .017, y, e * z));
    }
  }
  const footprint = (grow: number) => {
    const f = new Shape(), w = (x: number) => x + (x > 0 ? grow : -grow);
    f.moveTo(w(.001), .134 + grow);
    f.bezierCurveTo(w(.034), .134 + grow, w(.05), .1, w(.046), .06);
    f.bezierCurveTo(w(.043), .02, w(.034), -.03, w(.037), -.08);
    f.bezierCurveTo(w(.037), -.125 - grow, w(-.037), -.125 - grow, w(-.036), -.08);
    f.bezierCurveTo(w(-.034), -.03, w(-.04), .02, w(-.044), .06);
    f.bezierCurveTo(w(-.048), .1, w(-.034), .134 + grow, w(.001), .134 + grow);
    return f;
  };
  // Extrusions rise along +Y after the turn, with the toe towards +Z.
  const lay = (g: BufferGeometry, y: number) => g.rotateX(pi / 2).translate(inner, y, 0);
  metal.push(lay(slab(footprint(-.012), .003, .0015), SOLE - .02));
  root.add(new Mesh(fuse(...metal), m.metal));

  // Boot. Vamp lofted heel to toe, then a padded shaft, straps and crossed laces.
  const vamp = cut([[-.118, .001, .001, -.04], [-.112, .024, .028, -.042], [-.09, .035, .044, -.048], [-.045, .036, .057, -.06],
    [.005, .037, .05, -.053], [.045, .042, .037, -.04], [.085, .044, .03, -.033], [.112, .037, .026, -.029], [.128, .02, .016, -.022], [.133, .001, .001, -.02]],
    p => { p.z = Math.min(p.z, .002); p.x += .003 * step(p.y, 0, .1) * side * -1; p.z += .0016 * sin(p.y * 210) * bell((p.y - .045) / .03) * step(-p.z, .04, .07); }, 28, 3)
    .rotateX(pi / 2).translate(inner, SOLE, 0);
  const shaft = cut([[.035, .034, .044, -.058], [.08, .0385, .046, -.06], [.118, .0385, .045, -.061], [.15, .043, .05, -.062], [.166, .0465, .053, -.063],
    [.177, .042, .047, -.063], [.168, .034, .039, -.063]], (p, a) => { p.z += .0025 * bell((p.y - .1) / .02) * sin(p.y * 260) * Math.max(0, cos(a)); }, 28, 3).translate(inner, SOLE, 0);
  const leather = [paint(vamp, LEATHER), paint(shaft, LEATHER)];
  leather.push(paint(lay(slab(footprint(.001), .013, .0025), SOLE + .001), 0x171416));
  const welt = footprint(.003);
  leather.push(paint(wire(.0016, ...Array.from({ length: 29 }, (_, i) => {
    const p = new Vector2(); welt.getPoint((i % 28) / 28, p); return [p.x + inner, SOLE + .004, p.y];
  })), 0x8f6d4a));
  const instep = [[-.006, .118], [.008, .109], [.022, .097], [.036, .086], [.05, .076]];
  for (const [i, [z, y]] of instep.entries()) {
    const n = instep[Math.min(4, i + 1)], w = .019;
    for (const s of [-1, 1]) leather.push(paint(wire(.0019, [inner - s * w, SOLE + y - .009, z - .003], [inner, SOLE + (y + n[1]) / 2 + .002 + .001 * s, (z + n[0]) / 2], [inner + s * w, SOLE + n[1] - .009, n[0] - .003]), 0x5b504c));
  }
  for (const y of [.108, .148]) leather.push(paint(cut([[y - .008, .0405, .048, -.061], [y - .007, .0435, .051, -.061], [y + .007, .0445, .052, -.0615], [y + .008, .0415, .049, -.0615]], undefined, 30, 1).translate(inner, SOLE, 0), 0x3d302b));
  root.add(new Mesh(fuse(...leather), m.leather));
  const buckle = [.108, .148].map(y => new TorusGeometry(.0085, .0018, 6, 4).rotateZ(pi / 4).rotateY(side * pi / 2.6).translate(inner + side * .041, SOLE + y, -.042));
  root.add(new Mesh(fuse(...buckle), m.metal));
  // One lit valve makes the roll legible.
  const valve = glow(ORANGE, .05, .8);
  valve.position.set(side * .012, R - .036, 0);
  const bead = new Mesh(new SphereGeometry(.0045, 12, 8), new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false }));
  valve.position.z = 0;
  bead.position.copy(valve.position);
  wheel.add(valve, bead);
  return { root, wheel, valve, bead, inner };
}

// ---------------------------------------------------------------- poses

/** Everything a pose needs. Skate: x, z in the heading frame, own heading, lift, toe pitch. Hands
 * are in chest space: palm centre, finger direction, palm normal, then weights for the four shapes. */
interface Stance {
  heading: number[]; r: number[]; l: number[]; hip: number[]; pelvis: number[]; chest: number[]; head: number[];
  rh: number[]; lh: number[]; pocket: number[]; roll: number[]; hold: number[];
}
const OPEN = [1, 0, 0, 0], EASY = [0, 1, 0, 0], GRIP = [0, 0, 1, 0], FLAT = [0, 0, 0, 1];
const POSE: Record<Mood, Stance> = {
  idle: {
    heading: [-.62], r: [-.13, .2, -.04, 0, 0], l: [.155, -.2, .12, 0, 0], hip: [.02, .85, -.02], pelvis: [.06, -.3, .05], chest: [.08, -.14, .085], head: [.0, .06, .09],
    rh: [-.3, -.1, .1, 0, -1, .1, 1, 0, 0, ...EASY], lh: [.395, .03, .1, .5, -.78, .34, -.62, -.62, .2, ...EASY], pocket: [1], roll: [0], hold: [0, .065, .03],
  },
  listening: {
    heading: [-.3], r: [-.13, -.17, -.25, .075, .5], l: [.045, .05, .1, 0, 0], hip: [.045, .9, -.01], pelvis: [.08, -.2, -.05], chest: [.17, -.3, -.12], head: [.08, -.66, -.2],
    rh: [-.3, -.1, .1, 0, -1, .1, 1, 0, 0, ...EASY], lh: [.205, .53, .115, -.12, .95, .12, -.5, -.05, .85, ...FLAT], pocket: [1], roll: [0], hold: [0, .065, .03],
  },
  thinking: {
    heading: [-.16], r: [-.13, .06, .16, 0, 0], l: [.13, -.05, -.16, 0, 0], hip: [0, .885, -.05], pelvis: [.06, -.06, 0], chest: [.1, -.04, -.02], head: [.36, -.06, -.05],
    rh: [-.0285, .2, .285, .06, .34, .94, 1, 0, 0, ...FLAT], lh: [.0285, .2, .285, -.06, .34, .94, -1, 0, 0, ...FLAT], pocket: [0], roll: [1], hold: [0, .065, .03],
  },
  speaking: {
    heading: [-.42], r: [-.13, .13, -.05, 0, 0], l: [.15, -.13, .2, 0, 0], hip: [.02, .885, -.05], pelvis: [.03, -.16, .02], chest: [.03, -.06, .02], head: [-.02, .05, .05],
    rh: [-.2, .27, .29, .05, -.62, .78, 1, .12, .05, ...GRIP], lh: [.27, .13, .25, .42, .1, .9, -.2, .97, -.05, ...OPEN], pocket: [0], roll: [0], hold: [.052, .068, .031],
  },
  'needs-you': {
    heading: [-.78], r: [-.13, .235, .02, 0, 0], l: [.13, -.235, 1.0, 0, 0], hip: [.085, .8, -.125], pelvis: [-.03, -.42, .07], chest: [.1, -.34, .16], head: [.02, .12, .1],
    rh: [-.265, .27, .5, -.2, .06, .97, .1, .98, -.05, ...OPEN], lh: [.4, .06, -.03, .74, -.6, .1, -.5, -.72, .3, ...OPEN], pocket: [0], roll: [0], hold: [0, .07, .0305],
  },
  approved: {
    heading: [-.2], r: [-.115, .03, -.12, 0, 0], l: [.115, -.03, .12, 0, 0], hip: [0, .915, -.01], pelvis: [0, -.1, .02], chest: [-.05, -.02, .03], head: [.06, .05, .09],
    rh: [-.3, -.1, .1, 0, -1, .1, 1, 0, 0, ...EASY], lh: [.3, .16, .23, .5, .3, .8, -.2, .92, -.25, ...OPEN], pocket: [1], roll: [0], hold: [0, .065, .03],
  },
  unbound: {
    heading: [0], r: [-.12, .15, -.12, 0, 0], l: [.14, -.17, .2, 0, 0], hip: [0, .86, 0], pelvis: [.12, 0, 0], chest: [.2, .05, 0], head: [.02, .12, .03],
    rh: [-.3, -.1, .1, 0, -1, .1, 1, 0, 0, ...EASY], lh: [.4, .05, -.06, .62, -.75, -.1, -.6, -.6, .1, ...EASY], pocket: [1], roll: [0], hold: [0, .065, .03],
  },
};
const FIELDS = Object.keys(POSE.idle) as (keyof Stance)[];

export function create(): Candidate {
  const { shared, cloth } = atelier();
  const root = new Group(), figure = new Group();
  root.add(figure);

  const wrinkle = '.0052*abs(n3(p*vec3(21.,13.,21.)+vec3(p.y*9.,p.x*14.,3.))-.5) + .0024*abs(n3(p*vec3(48.,30.,48.)+vec3(p.y*20.,0.,p.x*20.))-.5)';
  const cream = lin(CREAM), orange = lin(ORANGE), cobalt = lin(COBALT);
  const jacketZone = `
    float line = p.x < 0. ? .212 - .56*p.x : .212 - .2*p.x;
    line = mix(.247-.38*p.x, line, smoothstep(-.03,.05,p.z));
    float d = p.y - line, aa = max(.0006, fwidth(d));
    diffuseColor.rgb = mix(${cobalt}, ${orange}, smoothstep(-aa,aa,d));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${cream}, 1.-smoothstep(.0032-aa,.0032+aa,abs(d)));
    diffuseColor.rgb *= 1.-.35*(1.-smoothstep(.0006,.0022,abs(p.y-.042)));
    diffuseColor.rgb *= .9+.2*n3(p*vec3(23.,14.,23.)); { float f1=abs(n3(p*vec3(21.,13.,21.)+vec3(p.y*9.,p.x*14.,3.))-.5); diffuseColor.rgb *= .8+.24*smoothstep(.0,.16,f1); }`;
  const sleeveZone = (edge: number) => `
    float d = p.y - (${edge.toFixed(3)}), aa = max(.0006, fwidth(d));
    diffuseColor.rgb = mix(${cobalt}, ${orange}, smoothstep(-aa,aa,d));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${cream}, 1.-smoothstep(.0032-aa,.0032+aa,abs(d)));
    diffuseColor.rgb *= .9+.2*n3(p*vec3(23.,14.,23.)); { float f1=abs(n3(p*vec3(21.,13.,21.)+vec3(p.y*9.,p.x*14.,3.))-.5); diffuseColor.rgb *= .8+.24*smoothstep(.0,.16,f1); }`;
  const shell = cloth(COBALT, .56, { zone: jacketZone, relief: wrinkle });
  const drill = cloth(CHARCOAL, .82, { relief: '.005*abs(n3(p*vec3(20.,15.,20.)+vec3(p.y*12.,p.x*11.,1.))-.5) + .0016*n3(p*vec3(60.,44.,60.))', zone: 'diffuseColor.rgb *= .8+.3*n3(p*vec3(26.,15.,26.)); diffuseColor.rgb *= .78+.28*smoothstep(0.,.16,abs(n3(p*vec3(20.,15.,20.)+vec3(p.y*12.,p.x*11.,1.))-.5));' });
  const knit = cloth(0x262328, .9, { relief: '.0009*sin(atan(p.x,p.z)*46.)' });
  const metal = cloth(0xd5d8dc, .24, { metal: .92 });
  const m = {
    rubber: cloth(0xffffff, .5, { tinted: true }), metal,
    leather: cloth(0xffffff, .44, { tinted: true, relief: '.00045*n3(p*330.)' }), sock: knit,
    line: cloth(ORANGE, .4),
  };
  m.line.emissive.setHex(ORANGE);
  const bone = () => { const b = new Bone(); figure.add(b); return b; };
  const pelvis = bone(), chest = bone();

  // --- Trousers. The folds are cut into the cloth: gathers at the cuff, breaks at the knee.
  const legCut: Section[] = [[-.7, .036, .04], [-.733, .044, .049], [-.728, .051, .056], [-.7, .05, .055], [-.672, .064, .07], [-.62, .073, .081],
    [-.52, .076, .086], [-.43, .08, .088], [-.33, .088, .096], [-.2, .098, .106], [-.08, .1, .115], [0, .092, .118], [.05, .07, .1], [.085, .001, .001]];
  const drape = (s: number, puff = 0) => (p: Vector3, a: number) => {
    const y = p.y, knee = bell((y + .43) / .13), hem = bell((y + .665) / .05), seat = bell((y + .03) / .1);
    const amount = .015 + .024 * knee + .012 * hem + .006 * seat;
    const free = step(y, -.7, -.66) * (1 - step(y, .03, .08));
    const f = free * amount * fold(p.x * 11 + y * 7 * s + 3 * s, y * 13 + p.x * 5, p.z * 12 + y * 5) + .003 * hem * cos(17 * a) + puff;
    p.x += sin(a) * f; p.z += cos(a) * f;
  };
  const legWeight = (y: number) => {
    const low = 1 - step(y, -.43 - .085, -.43 + .085), top = .8 * step(y, -.1, .06);
    return [top, (1 - top) * (1 - low), low];
  };
  const legRest = [v3(0, 0, 0), v3(0, 0, 0), v3(0, -THIGH, 0)];
  const legs = [-1, 1].map(s => {
    const upper = bone(), lower = bone();
    const g = cut(legCut, drape(s), 44, 5);
    // The bellows pocket is offset from the same cut, so it bends with the thigh.
    const pocket = (from: number, to: number, a0: number, a1: number, thick: number) => {
      const at: number[] = [], ix: number[] = [], U = 16, W = 16, src = g.getAttribute('position'), q = new Vector3(), o = new Vector3();
      const rows = src.count / 44;
      const sample = (a: number, y: number) => {
        let j = 0;
        while (j < rows - 2 && src.getY((j + 1) * 44) < y) j++;
        const y0 = src.getY(j * 44), y1 = src.getY((j + 1) * 44), t = limit((y - y0) / (y1 - y0));
        const k = ((a / (2 * pi)) % 1 + 1) % 1 * 44, i = Math.floor(k), f = k - i;
        q.fromBufferAttribute(src, j * 44 + i % 44).lerp(o.fromBufferAttribute(src, j * 44 + (i + 1) % 44), f);
        const r = q.clone().lerp(o.fromBufferAttribute(src, (j + 1) * 44 + i % 44), t);
        return r;
      };
      for (let j = 0; j <= W; j++) for (let i = 0; i <= U; i++) {
        const u = i / U, v = j / W, a = s * mix(a0, a1, u), y = mix(from, to, v) - .006 * sin(pi * u);
        const edge = Math.min(1, 9 * Math.min(u, 1 - u)) * Math.min(1, 9 * Math.min(v, 1 - v));
        const p = sample(a, y), h = -.004 + (thick + .004) * Math.sqrt(edge) + .002 * edge * fold(u * 3 + s, v * 3, thick * 90);
        at.push(p.x + sin(a) * h, y, p.z + cos(a) * h);
        if (i === U || j === W) continue;
        const k = j * (U + 1) + i, n = U + 1;
        if (s > 0) ix.push(k, k + 1, k + n + 1, k, k + n + 1, k + n); else ix.push(k, k + n + 1, k + 1, k, k + n, k + n + 1);
      }
      const b = new BufferGeometry();
      b.setAttribute('position', new Float32BufferAttribute(at, 3));
      b.setAttribute('uv', new Float32BufferAttribute(new Float32Array(at.length / 3 * 2), 2));
      b.setIndex(ix); b.computeVertexNormals();
      return b;
    };
    const o = s < 0 ? -.42 : 0;
    const parts = [g, pocket(-.345, -.165, .72 + o, 1.95 + o, .017), pocket(-.205, -.148, .66 + o, 2.01 + o, .0235), pocket(-.24, -.15, 1.2 + o, 1.42 + o, .027)];
    figure.add(skin(fuse(...parts), drill, [pelvis, upper, lower], legRest, legWeight));
    const sock = cut([[-.4, .03, .034], [-.355, .034, .038], [-.3, .036, .041], [-.26, .04, .045], [-.22, .038, .043]], (p, a) => {
      const f = .0022 * sin(p.y * 210 + sin(a * 2)); p.x += sin(a) * f; p.z += cos(a) * f;
    }, 40, 5);
    lower.add(new Mesh(sock, knit));
    return { s, upper, lower };
  });
  const seat = cut([[-.115, .001, .001, -.005], [-.108, .05, .075, -.006], [-.07, .125, .118, -.008], [-.02, .163, .134, -.01], [.03, .158, .126, -.006], [.075, .142, .11], [.088, .139, .108],
    [.092, .145, .114], [.118, .144, .112], [.12, .134, .103]], (p, a) => {
    const f = (.007 * fold(p.x * 10, p.y * 16 + p.x * 6, p.z * 10) + .0022 * cos(34 * a) * bell((p.y - .075) / .02)) * step(.092 - p.y, 0, .02);
    p.x += sin(a) * f; p.z += cos(a) * f;
  }, 52, 3);
  pelvis.add(new Mesh(seat, drill));
  const vest = cut([[.08, .13, .1], [.13, .128, .098], [.19, .133, .104], [.26, .14, .108]], undefined, 48, 5);
  figure.add(skin(vest, knit, [pelvis, chest], [v3(0, 0, 0), v3(0, .13, 0)], y => { const k = step(y, .09, .2); return [1 - k, k]; }));

  // --- Windbreaker: a boxy crop with a drawn hem, dropped shoulders and a wrapped yoke.
  const sides = 84;
  const coat = cut([[.06, .14, .11], [.028, .162, .13], [.014, .173, .139], [.02, .18, .145], [.045, .184, .149], [.09, .183, .15, .002], [.17, .187, .149, .004], [.25, .192, .14, .003],
    [.315, .188, .121, -.005], [.36, .155, .102, -.012], [.392, .108, .088, -.017], [.412, .084, .08, -.016]], (p, a) => {
    const side = Math.abs(sin(a)), arm = bell((p.y - .22) / .11) * side ** 3, low = bell((p.y - .03) / .07);
    const free = step(p.y, .02, .05) * (1 - step(p.y, .33, .4)) * (1 - .8 * bell(Math.atan2(sin(a), cos(a)) / .08));
    const drag = p.y * 9 + Math.abs(p.x) * 13;
    const f = free * (.015 + .021 * arm + .014 * low) * fold(p.x * 8 + drag * .35, drag, p.z * 9 + 5) + .0026 * low * cos(26 * a) * free;
    p.x += sin(a) * f; p.z += cos(a) * f;
    p.y -= .016 * Math.max(0, -cos(a)) * bell(p.y / .06);
  }, sides, 5);
  const jacket = new Mesh(coat, shell);
  chest.add(jacket);
  const front: number[][] = [], cp = coat.getAttribute('position');
  for (let j = 11; j < cp.count / sides - 4; j += 2) front.push([cp.getX(j * sides), cp.getY(j * sides), cp.getZ(j * sides) + .0015]);
  const zipLine = new CatmullRomCurve3(front.map(([x, y, z]) => v3(x, y, z)));
  const teeth: BufferGeometry[] = [];
  for (let i = 0; i < 62; i++) {
    const p = zipLine.getPointAt(i / 61);
    teeth.push(new CylinderGeometry(.0013, .0013, .0085, 5).rotateZ(pi / 2 + .24 * (i % 2 ? 1 : -1)).translate(p.x, p.y, p.z + .0032));
  }
  const top = zipLine.getPointAt(1);
  teeth.push(new CylinderGeometry(.005, .0065, .013, 6).scale(1, 1, .5).translate(top.x, top.y - .004, top.z + .006));
  teeth.push(new TorusGeometry(.0052, .0013, 6, 14).translate(top.x + .001, top.y - .015, top.z + .0085));
  teeth.push(new CylinderGeometry(.0032, .0045, .022, 4).scale(1, 1, .4).translate(top.x + .002, top.y - .03, top.z + .0085));
  chest.add(new Mesh(fuse(...teeth), metal));
  const trim = cloth(CREAM, .6);
  chest.add(new Mesh(new TubeGeometry(zipLine, 60, .0052, 6).translate(0, 0, -.0015), trim));

  // Storm collar, standing open. Both faces are modelled, joined by a rolled lip.
  const COLS = 64, ROWS = 14, band: number[] = [], bandIx: number[] = [], rim: number[][] = [];
  for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
    const w = j / ROWS * 2, v = w < 1 ? w : 2 - w, inside = w > 1 ? 1 : 0, u = i / COLS * 2 - 1;
    const gap = .06 + .5 * v * v, a = u * (pi - gap) + pi, fr = Math.max(0, cos(a));
    const roll = .0045 * (inside ? -1 : 1) * Math.sqrt(Math.max(0, 1 - v ** 8));
    const r = .083 + .017 * v + roll + .003 * v * fold(u * 5, v * 2, inside);
    band.push(sin(a) * r * 1.03, .397 + .088 * v - .022 * fr * (1 + .3 * v) + .004 * sin(u * 7) * v, -.014 + cos(a) * r + .02 * fr * v);
    if (j === ROWS / 2) rim.push(band.slice(-3));
    if (i === COLS || j === ROWS) continue;
    const k = j * (COLS + 1) + i, n = COLS + 1;
    bandIx.push(k, k + 1, k + n + 1, k, k + n + 1, k + n);
  }
  const collar = new BufferGeometry();
  collar.setAttribute('position', new Float32BufferAttribute(band, 3));
  collar.setIndex(bandIx); collar.computeVertexNormals();
  chest.add(new Mesh(collar, cloth(ORANGE, .5, { twoSided: true, relief: wrinkle, zone: `diffuseColor.rgb *= .9+.2*n3(p*24.);` })));
  chest.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(rim.filter((_, i) => i % 3 === 0 || i === COLS).map(([x, y, z]) => v3(x, y, z))), 80, .0022, 6), trim));

  // --- Sleeves. Blouson volume above an elastic cuff, with a winged orange cap.
  const armRest = [v3(0, 0, 0), v3(0, -UPPER, 0)];
  const sleeveCut: Section[] = [[-.51, .028, .026], [-.549, .033, .03], [-.547, .038, .035], [-.515, .038, .035], [-.488, .056, .053], [-.44, .068, .065],
    [-.36, .068, .067], [-.29, .066, .067], [-.2, .07, .071], [-.1, .071, .075], [-.03, .068, .078], [.015, .056, .066], [.04, .032, .042], [.05, .001, .001]];
  const makeArm = (s: number) => {
    const upper = bone(), lower = bone();
    const g = cut(sleeveCut, (p, a) => {
      const y = p.y, elbow = bell((y + .29) / .09), cuff = bell((y + .475) / .045);
      const free = step(y, -.515, -.485) * (1 - step(y, .0, .05));
      const f = free * (.015 + .02 * elbow + .013 * cuff) * fold(p.x * 13 + y * 9 * s, y * 17 + p.z * 6 + s * 4, p.z * 13) + .003 * cuff * cos(15 * a)
        + .0014 * cos(22 * a) * bell((y + .53) / .014);
      p.x += sin(a) * f; p.z += cos(a) * f;
    }, 44, 5);
    figure.add(skin(g, cloth(COBALT, .56, { zone: sleeveZone(s < 0 ? -.015 : -.085), relief: wrinkle }), [upper, lower], armRest, y => {
      const k = 1 - step(y, -UPPER - .07, -UPPER + .07); return [1 - k, k];
    }));
    return { s, upper, lower };
  };
  const arms = [makeArm(-1), makeArm(1)];

  // --- Head, neck and hands.
  const portrait = makeHead(cloth);
  const headBone = bone();
  headBone.add(portrait.head);
  const flesh = cloth(0xc58963, .52, { relief: '.00012*n3(p*620.)', zone: 'diffuseColor.rgb *= mix(vec3(1.),vec3(1.06,.9,.86),n3(p*70.));' });
  const neck = cut([[-.1, .12, .075, -.02], [-.055, .078, .064, -.022], [-.015, .057, .057, -.018], [.02, .051, .053, -.01], [.055, .049, .049, -.004], [.085, .044, .043, 0], [.105, .02, .02, .004]], (p, a, v) => {
    const cord = bell((Math.abs(Math.atan2(sin(a), cos(a))) - .3 - 1.5 * v) / .27);
    p.x *= 1 + .07 * cord; p.z += .004 * cord;
  }, 44, 5);
  figure.add(skin(neck, flesh, [chest, headBone], [v3(0, -.42, 0), v3(0, 0, 0)], y => { const k = step(y, -.03, .075); return [1 - k, k]; }));
  const hands = [hand(-1, flesh), hand(1, flesh)];
  figure.add(...hands);

  // --- Waist tie: orange webbing that streams behind the turn.
  const TIE = 16, tie = new BufferGeometry(), tieAt = new Float32BufferAttribute(new Float32Array((TIE + 1) * 6), 3);
  tieAt.setUsage(DynamicDrawUsage);
  tie.setAttribute('position', tieAt);
  tie.setAttribute('normal', new Float32BufferAttribute(new Float32Array((TIE + 1) * 6), 3));
  tie.setIndex(Array.from({ length: TIE }, (_, i) => [2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2]).flat());
  const ribbon = new Mesh(tie, cloth(ORANGE, .6, { twoSided: true }));
  ribbon.frustumCulled = false;
  figure.add(ribbon);

  // --- Relay baton: ceramic caps, a clear barrel and three lights.
  const baton = new Group(), LEN = .084;
  figure.add(baton);
  const cap = (s: number): BufferGeometry => new LatheGeometry([[0, 0], [.0105, 0], [.0132, .002], [.0142, .006], [.0142, .02], [.0128, .0225], [.0128, .025], [0, .025]].map(([r, y]) => new Vector2(r, y)), 28)
    .rotateX(s > 0 ? pi : 0).translate(0, s * LEN, 0);
  baton.add(new Mesh(fuse(cap(1), cap(-1)), cloth(0xe9ddcb, .5)));
  baton.add(new Mesh(fuse(...[-1, 1].map(s => new TorusGeometry(.0134, .0011, 6, 28).rotateX(pi / 2).translate(0, s * (LEN - .0265), 0))), cloth(TONE.brass, .3, { metal: .8 })));
  const glass = new Mesh(new CylinderGeometry(.0128, .0128, 2 * LEN - .05, 28, 1, true), new MeshStandardMaterial({ color: 0xfff1dc, roughness: .08, metalness: .1, transparent: true, opacity: .2, depthWrite: false }));
  baton.add(glass);
  const beads = [-1, 0, 1].map(i => {
    const core = new Mesh(new SphereGeometry(.0074, 16, 12), new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false }));
    const halo = glow(TONE.light, .1, .7);
    core.position.y = halo.position.y = i * .034;
    baton.add(core, halo);
    return { core, halo, home: i };
  });
  const aura = glow(TONE.light, .34, .3);
  baton.add(aura);

  // --- The carved line on the floor.
  const trail = new CatmullRomCurve3([[.155, -.2], [.165, -.36], [.09, -.5], [-.1, -.545], [-.32, -.44], [-.47, -.25], [-.52, -.03]].map(([x, z]) => v3(x, 0, z)));
  const T = 90, curlAt: number[] = [], curlUv: number[] = [], curlIx: number[] = [];
  for (let i = 0; i <= T; i++) {
    const p = trail.getPointAt(i / T), t = trail.getTangentAt(i / T);
    for (const s of [-1, 1]) { curlAt.push(p.x + s * t.z * .03, 0, p.z - s * t.x * .03); curlUv.push(i / T, s); }
    if (i < T) curlIx.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
  }
  const curlGeo = new BufferGeometry();
  curlGeo.setAttribute('position', new Float32BufferAttribute(curlAt, 3));
  curlGeo.setAttribute('uv', new Float32BufferAttribute(curlUv, 2));
  curlGeo.setIndex(curlIx);
  const curl = new Mesh(curlGeo, new ShaderMaterial({
    uniforms: { tint: { value: new Color(TONE.light) }, reach: { value: .7 }, level: { value: 1 }, clock: shared.uClock, chase: { value: 0 }, voice: { value: 0 } },
    vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vU; uniform vec3 tint; uniform float reach, level, clock, chase, voice;
      void main(){
        float u=vU.x, w=mix(.3,.06,smoothstep(0.,1.,u/max(reach,.01)))*(1.+voice*.8*sin(u*46.-clock*9.));
        float d=abs(vU.y), core=1.-smoothstep(w*.55,w,d), soft=exp(-d*d*9.)*(1.-smoothstep(.7,1.,d));
        float fade=smoothstep(reach,reach*.45,u)*smoothstep(0.,.03,u);
        float pulse=pow(.5+.5*cos((u*3.-clock*.55)*6.2832),10.);
        fade*=mix(.82+.18*sin(u*11.-clock*1.7),.18+1.3*pulse,chase);
        vec3 c=mix(tint,vec3(1.,.96,.86),core*.62);
        float a=(core+.36*soft)*fade*level;
        gl_FragColor=vec4(c*a,1.);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
  }));
  curl.position.y = .005;
  figure.add(curl);
  const curlMat = curl.material as ShaderMaterial;

  const skates = [-1, 1].map(s => skate(s, m));
  figure.add(...skates.map(s => s.root));
  const track = () => { shared.uLamp.value.setFromMatrixPosition(baton.matrixWorld); };
  figure.traverse(o => { if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) o.onBeforeRender = track; });

  // ---------------------------------------------------------------- the solve
  const now = Object.fromEntries(FIELDS.map(k => [k, POSE.idle[k].slice()])) as unknown as Stance;
  const euler = new Euler(0, 0, 0, 'YXZ'), basis = new Matrix4();
  const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), a = new Vector3(), b = new Vector3(), d = new Vector3(), pole = new Vector3(), joint = new Vector3();
  const q1 = new Quaternion(), q2 = new Quaternion();
  const hips = [new Vector3(), new Vector3()], ankles = [new Vector3(), new Vector3()], banks = [.12, .12];
  const palms = [new Vector3(), new Vector3()], wrists = [new Vector3(), new Vector3()];
  const turnQ = (out: Quaternion, y: Vector3, z: Vector3) => {
    Y.copy(y).normalize(); Z.copy(z).addScaledVector(Y, -z.dot(Y)).normalize(); X.crossVectors(Y, Z);
    return out.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
  };
  /** Two bones, exact lengths. `target` is pulled in if it is out of reach. */
  function solve(from: Vector3, target: Vector3, l1: number, l2: number, bend: Vector3, upper: Bone, lower: Bone) {
    d.subVectors(target, from);
    const len = MathUtils.clamp(d.length(), Math.abs(l1 - l2) + .02, (l1 + l2) * .997);
    d.normalize(); target.copy(from).addScaledVector(d, len);
    pole.copy(bend).addScaledVector(d, -bend.dot(d)).normalize();
    const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
    joint.copy(from).addScaledVector(d, along).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
    upper.position.copy(from); lower.position.copy(joint);
    turnQ(upper.quaternion, a.subVectors(from, joint), pole);
    turnQ(lower.quaternion, a.subVectors(joint, target), pole);
  }
  const forward = new Vector3(), lateral = new Vector3(), bend = new Vector3();
  const lampA = new Color(TONE.light), hot = new Color(TONE.lightHot), amber = new Color(TONE.amber), mint = new Color(TONE.mint), ember = new Color(ORANGE);
  const tint = new Color(), rollFrom = [0, 0];
  let away = 0, distance = 0, stride = 0, pace = 0, swing = 0, gust = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, t = live ? f.time : 1.2, dt = live ? f.dt : 0;
    const beat = live ? f.beat : 0, voice = live ? f.voice : .4 * w.speaking;
    away = f.mood === 'unbound' ? (live ? away + dt : 2.1) : live ? Math.max(0, Math.min(away, 3.4) - dt * 4.5) : 0;
    const leave = step(away, .1, 1.3), gone = step(away, 1.2, 4.6);
    const p = limit(f.presence), arrive = 1 - step(p, 0, 1), veil = Math.max(gone, 1 - step(p, .02, .62));
    root.visible = p > .001;

    for (const k of FIELDS) for (let i = 0; i < now[k].length; i++) {
      let sum = 0;
      for (const mood of MOODS) sum += w[mood] * POSE[mood][k][i];
      now[k][i] = sum;
    }
    // Arrive with the baton already offered, then pocket it.
    const offered = arrive * w.idle;
    for (const k of ['rh', 'pocket', 'hold'] as const) for (let i = 0; i < now[k].length; i++) now[k][i] = mix(now[k][i], POSE['needs-you'][k][i], offered);

    // Travel: the rings point where they are going, the chest stays with the visitor.
    const vx = live ? f.travel.x : 0, vz = live ? f.travel.z : 0, speed = Math.hypot(vx, vz);
    const ease = dt > 0 ? 1 - Math.pow(.5, dt / .13) : live ? 0 : 1;
    pace += (Math.min(1, speed * 1.9) - pace) * ease;
    swing += (MathUtils.clamp(vx * 1.9, -1.15, 1.15) - swing) * ease;
    gust += (vx - gust) * ease * .6;
    const push = Math.max(pace, leave * w.unbound, arrive * .6);
    distance += dt * (speed + .5 * leave * w.unbound + .7 * arrive);
    stride += dt * (3.1 + 1.6 * pace) * (push > .02 ? 1 : 0);
    const pivot = w.listening * (.13 * sin(t * .8) + .25 * beat);
    const yaw = swing + pi * leave * w.unbound - 1.9 * arrive * arrive + pivot;
    figure.rotation.set(0, yaw, 0);
    const lean = -.075 * swing + .13 * arrive;
    const scale = .97 * (1 - .24 * gone) * (1 - .16 * arrive);
    figure.scale.setScalar(scale);
    figure.position.set(-.1 * arrive, 0, -.14 * gone - .05 * arrive);

    // --- Skates
    const heading = now.heading[0] * (1 - pace) * (1 - .6 * arrive), rock = .026 * sin(t * 1.25) * w.idle * (1 - push);
    const breath = sin(t * 1.55);
    const sway = .012 * sin(t * 1.25 - .5) * (1 - .5 * w['needs-you']);
    const brake = beat * w['needs-you'];
    skates.forEach((k, i) => {
      const s = i ? 1 : -1, n = i ? now.l : now.r;
      const c = sin(stride + (i ? pi : 0)), back = Math.max(0, cos(stride + (i ? pi : 0)));
      const free = push * (1 - .4 * arrive);
      const x = n[0] + s * .035 * Math.max(0, -c) * free + s * .012 * brake;
      const z = n[1] * (1 - .35 * free) + rock * (1 - .35 * i) + .085 * c * free - (i ? .06 * arrive : 0) + .02 * brake * s;
      const own = heading + n[2] * (1 - .6 * pace) + s * .16 * Math.max(0, -c) * free;
      const lift = n[3] + .038 * back * free;
      const co = cos(heading), si = sin(heading);
      k.root.position.set(x * co + z * si, lift, -x * si + z * co);
      rollFrom[i] = (z + distance) / R;
      k.wheel.rotation.x = rollFrom[i];
      euler.set(n[4] + .16 * back * free, own, -s * banks[i]);
      k.root.quaternion.setFromEuler(euler);
      ankles[i].set(k.inner, SOLE + .105, -.061).applyQuaternion(k.root.quaternion).add(k.root.position);
    });

    // --- Pelvis. The hips never rise further than both legs can stretch.
    const n = now.hip;
    pelvis.position.set(n[0] + sway + lean * .4, n[1] - .006 * breath * w.idle - .028 * beat * (w.approved + w['needs-you'] * .5 + w.speaking * .3) - .03 * push + .016 * push * Math.abs(sin(stride)) - .05 * arrive,
      n[2] + .5 * rock + .012 * brake);
    euler.set(now.pelvis[0], now.pelvis[1] * (1 - pace) + .07 * push * sin(stride), now.pelvis[2] + .035 * sin(t * 1.25) * w.idle + lean);
    pelvis.quaternion.setFromEuler(euler);
    for (let i = 0; i < 2; i++) {
      hips[i].set(i ? .092 : -.092, -.012, 0).applyQuaternion(pelvis.quaternion);
      const dx = hips[i].x + pelvis.position.x - ankles[i].x, dz = hips[i].z + pelvis.position.z - ankles[i].z, reach = (THIGH + SHIN) * .988;
      pelvis.position.y = Math.min(pelvis.position.y, ankles[i].y + Math.sqrt(Math.max(.04, reach * reach - dx * dx - dz * dz)) - hips[i].y);
    }
    legs.forEach((leg, i) => {
      const s = leg.s, k = skates[i];
      hips[i].add(pelvis.position);
      forward.set(0, 0, 1).applyQuaternion(k.root.quaternion); forward.y = 0; forward.normalize();
      lateral.set(forward.z * s, 0, -forward.x * s);
      bend.copy(forward).multiplyScalar(.8).addScaledVector(lateral, .1);
      bend.add(a.set(0, 0, .45).applyQuaternion(pelvis.quaternion));
      // Bank each ring just outside its own shin, whatever the knee is doing.
      for (let pass = 0; pass < 3; pass++) {
        solve(hips[i], ankles[i], THIGH, SHIN, bend, leg.upper, leg.lower);
        b.subVectors(leg.lower.position, ankles[i]);
        const slope = b.dot(lateral) / Math.max(.12, b.y);
        const height = 2 * R - .02, foot = .034;
        const need = (.092 - foot + slope * (height - SOLE - .105)) / (height - SOLE - .105);
        banks[i] = MathUtils.clamp(Math.max(need, .05), -.1, .42);
        euler.setFromQuaternion(k.root.quaternion, 'YXZ'); euler.z = -s * banks[i];
        k.root.quaternion.setFromEuler(euler);
        ankles[i].set(k.inner, SOLE + .105, -.061).applyQuaternion(k.root.quaternion).add(k.root.position);
      }
      solve(hips[i], ankles[i], THIGH, SHIN, bend, leg.upper, leg.lower);
    });

    // --- Chest and head
    const look = .12 * w.idle + .3 * w.listening + .2 * w.speaking + .16 * w['needs-you'] + .1 * w.approved;
    chest.position.set(0, .13, 0).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    euler.set(now.chest[0] + .012 * breath + .07 * beat * w.approved + .05 * push + .02 * voice,
      now.chest[1] - .55 * swing + look * f.look.yaw + .05 * sin(t * 1.25 - .6) * w.idle + .035 * sin(t * 2.1) * w.speaking - .1 * push * sin(stride),
      now.chest[2] + .022 * sin(t * 1.25 - .9) * (w.idle + .5) + lean * .5);
    chest.quaternion.setFromEuler(euler);
    chest.scale.set(1 + .004 * breath, 1, 1 + .011 * breath);
    headBone.position.set(0, .42, .004).applyQuaternion(chest.quaternion).add(chest.position);
    const attend = .2 * w.idle + .35 * w.listening + .75 * w.speaking + .7 * w['needs-you'] + .7 * w.approved;
    euler.set(now.head[0] + f.look.pitch * attend + .26 * beat * w.approved + .035 * sin(t * 3.3) * w.speaking * (.4 + voice) + .02 * sin(t * .9) + .03 * sin(t * .55) * w.thinking,
      now.head[1] - .8 * swing + f.look.yaw * attend + .05 * sin(t * .47) * (w.idle + w.thinking) + 1.1 * arrive,
      now.head[2] - .02 * sin(t * 1.25 - 1.2) + .03 * voice - lean * .6);
    headBone.quaternion.setFromEuler(euler);
    portrait.face.morphTargetInfluences![0] = limit(voice * 1.35);
    const blink = live ? Math.max(0, 1 - Math.abs(((t + .7) % 4.3) - .12) / .085, 1 - Math.abs(((t + 2) % 11.7) - .1) / .08) : 0;
    portrait.lid.morphTargetInfluences![0] = Math.max(blink, .1 + .16 * w.thinking + .13 * w.approved);

    // --- Hands. In pocket poses the thigh leads. While rolling, both palms counter-slide.
    const twirl = sin(t * 2.4), slide = .021 * twirl * now.roll[0];
    const pocket = now.pocket[0], thigh = legs[0].upper;
    arms.forEach((arm, i) => {
      const h = i ? now.lh : now.rh, s = arm.s, palm = palms[i], mesh = hands[i];
      palm.set(h[0], h[1], h[2]);
      Y.set(h[3], h[4], h[5]).normalize();
      palm.addScaledVector(Y, i ? -slide : slide);
      if (!i) {
        // The tip draws small, unhurried figures on the stresses of a sentence.
        palm.x += w.speaking * (.026 * sin(t * 2.6) + .012 * voice); palm.y += w.speaking * (.022 * sin(t * 5.2) + .02 * voice); palm.z += .014 * w.speaking * cos(t * 2.6);
        palm.y += .008 * sin(t * 1.5) * w['needs-you']; palm.z += .018 * brake;
      } else {
        palm.y += .012 * sin(t * 1.25 + .8) * (1 - now.roll[0]) + .02 * voice + .02 * beat * w.approved + .05 * push * sin(stride);
        palm.z += .1 * push * sin(stride) * (1 - w.listening);
      }
      palm.applyQuaternion(chest.quaternion).add(chest.position);
      a.set(h[3], h[4], h[5]); b.set(h[6], h[7], h[8]);
      if (!i && w.speaking > .01) { euler.set(.2 * sin(t * 5.2) * w.speaking, 0, .24 * sin(t * 2.6) * w.speaking); q1.setFromEuler(euler); a.applyQuaternion(q1); b.applyQuaternion(q1); }
      turnQ(mesh.quaternion, a, b).premultiply(chest.quaternion);
      if (!i && pocket > .001) {
        // Resting on the thigh just behind the baton, thumb by the flap.
        const r = 1.72, out = .122;
        a.set(-sin(r) * out, -.115 + .012 * sin(t * 1.25) * w.idle - .02 * beat * w.approved, cos(r) * out).applyQuaternion(thigh.quaternion).add(thigh.position);
        palm.lerp(a, pocket);
        turnQ(q2, a.set(.1, -.95, .3), b.set(sin(r), .06, -cos(r))).premultiply(thigh.quaternion);
        mesh.quaternion.slerp(q2, pocket);
      }
      a.set(s * .164, .32 + .02 * limit(h[1] * 2), -.006).applyQuaternion(chest.quaternion).add(chest.position);
      const shoulder = joint.copy(a).clone();
      Y.set(0, 1, 0).applyQuaternion(mesh.quaternion);
      wrists[i].copy(palm).addScaledVector(Y, -PALM);
      bend.set(s * (.75 + .5 * now.roll[0]), -.8, -.6).applyQuaternion(chest.quaternion);
      solve(shoulder, wrists[i], UPPER, FORE, bend, arm.upper, arm.lower);
      // A free wrist trails its forearm.
      const loose = i ? .85 * (1 - now.roll[0]) * (1 - w.listening) : 0;
      if (loose > .01) {
        a.subVectors(wrists[i], arm.lower.position); b.set(0, 0, 1).applyQuaternion(mesh.quaternion);
        mesh.quaternion.slerp(turnQ(q2, a, b), loose);
      }
      mesh.position.copy(wrists[i]);
      for (let j = 0; j < 4; j++) mesh.morphTargetInfluences![j] = h[9 + j];
    });

    // --- Baton
    const grip = hands[0];
    baton.position.set(now.hold[0], now.hold[1], now.hold[2]).applyQuaternion(grip.quaternion).add(grip.position);
    baton.quaternion.setFromUnitVectors(a.set(0, 1, 0), b.set(1, 0, 0)).premultiply(grip.quaternion);
    if (pocket > .001) {
      const ang = .86, out = .129;
      a.set(-sin(ang) * out, -.098 - .035 * w.approved + .02 * beat * w.approved, cos(ang) * out).applyQuaternion(thigh.quaternion).add(thigh.position);
      baton.position.lerp(a, pocket);
      euler.set(-.05, 0, .1); q1.setFromEuler(euler).premultiply(thigh.quaternion);
      baton.quaternion.slerp(q1, pocket);
    }
    const roll = now.roll[0];
    if (roll > .001) {
      a.addVectors(palms[0], palms[1]).multiplyScalar(.5).add(b.set(0, .062, -.016).applyQuaternion(chest.quaternion));
      baton.position.lerp(a, roll);
      euler.set(-.32, 0, .12 * twirl); q1.setFromEuler(euler).premultiply(chest.quaternion);
      baton.quaternion.slerp(q1, roll);
      baton.rotateY(1.7 * twirl * roll);
    }

    // --- Light: gold at work, amber while it waits, one mint point when it is settled.
    const wait = w['needs-you'], yes = w.approved;
    tint.copy(lampA).lerp(amber, wait).lerp(mint, yes);
    const level = (1 - veil) * (.82 + .18 * sin(t * 1.9) * wait + .5 * voice + .4 * beat);
    beads.forEach(({ core, halo, home }, i) => {
      const chase = Math.max(0, cos(t * 4.2 - i * 2.094)) ** 3;
      const own = mix(1, .3 + 1.1 * chase, w.thinking) * (1 + .5 * voice * Math.max(0, sin(t * 6 + i * 1.7)));
      core.position.y = halo.position.y = mix(home * .034, .036, yes);
      core.scale.setScalar(Math.max(.001, mix(.8 + .25 * own, i === 1 ? 1.45 : .3, yes) * (1 - veil)));
      core.material.color.copy(hot).lerp(tint, .3 + .4 * wait + .65 * yes);
      halo.material.color.copy(tint);
      halo.material.opacity = .62 * own * level * (i === 1 ? 1 : 1 - .8 * yes);
      halo.scale.setScalar(.075 + .03 * own + .06 * yes * (i === 1 ? 1 : 0));
    });
    aura.material.color.copy(tint);
    aura.material.opacity = level * (.13 + .17 * f.night + .12 * wait);
    glass.material.opacity = .2 * (1 - veil);
    shared.uLampColor.value.copy(tint);
    shared.uLampLevel.value = level;
    shared.uGone.value = veil;
    shared.uDusk.value = f.night;
    shared.uClock.value = t;
    shared.uWind.value.set(-.010 * gust - .004, .003 * push, -.012 * push);
    m.line.emissive.copy(ember).lerp(amber, .75 * wait).lerp(mint, .85 * yes);
    m.line.emissiveIntensity = .3 + .75 * f.night + .35 * wait + .5 * yes + .8 * beat;
    for (const k of skates) {
      k.valve.material.color.copy(tint); k.valve.material.opacity = .7 * (1 - veil);
      k.bead.visible = veil < .5;
    }
    curl.rotation.y = heading;
    const last = step(away, 3.6, 7.5);
    curlMat.uniforms.tint.value.copy(tint);
    curlMat.uniforms.reach.value = Math.max(.02, (.74 * w.idle + .4 * w.listening + .95 * w.thinking + .7 * w.speaking + w['needs-you'] + .98 * yes + w.unbound * (1 - .72 * last)) * (1 - .3 * arrive) + .1 * beat);
    curlMat.uniforms.level.value = (.8 + .3 * f.night + .5 * beat) * (1 - .92 * last) * Math.max(step(p, 0, .3), 0);
    curlMat.uniforms.chase.value = w.thinking;
    curlMat.uniforms.voice.value = voice;

    // --- Waist tie, hung from the right hip and carried by the turn.
    a.set(-.15, .1, .035).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    const flow = .5 + .3 * push;
    for (let i = 0; i <= TIE; i++) {
      const u = i / TIE, wave = u * .022 * sin(t * 3.1 - u * 6.5), y = a.y - u * .15 * (1.15 - flow) - .018 * sin(u * 5);
      const x = a.x - .15 * flow * u - .02 * sin(u * pi) - .02 * gust * u, z = a.z - .06 * u + wave;
      const twist = .5 * sin(u * 4 - t * 2.1) * u, h = .0085;
      tieAt.setXYZ(2 * i, x - h * .25, y + h * cos(twist), z + h * sin(twist));
      tieAt.setXYZ(2 * i + 1, x + h * .25, y - h * cos(twist), z - h * sin(twist));
    }
    tieAt.needsUpdate = true;
    tie.computeVertexNormals();
  } };
}
