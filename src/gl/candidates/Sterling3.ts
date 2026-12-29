import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler,
  ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Path, Quaternion, Shape, SphereGeometry,
  SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, MOODS, Spring, TONE, finish, glow, type Candidate } from './kit';

/**
 * Caper, a pneumatic-post dispatch bird that has been repaired more often than it has been cleaned.
 *
 * All shop dimensions are in millimetres, in the space of the chest. A paper reel on one side of the
 * head feeds the brass beak. A tool arm takes what the beak prints. Everything solid shares one
 * material: colour, finish, wear and lamp circuit travel per vertex, so each joint is one draw.
 */

const { PI, sin, cos, abs, max, min, tanh, sqrt, atan2, exp, floor } = Math;
const TAU = PI * 2;
const { ceramic, ceramicShade, brass, gilt, bronze, ink, light, mint, amber } = TONE;
const red = 0xa3260f, steel = 0x596066, iron = 0x2c3034, copper = 0xa9592f, stock = 0xf0d9a4;
const SCALE = 0.00092, HOVER = 1.108;
type Point = [number, number, number];
/** Station along the axis, half width, half depth, then the centre of the section. */
type Row = [t: number, w: number, d?: number, cx?: number, cd?: number];

const clamp = (x: number) => min(1, max(0, x));
const ease = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Up and back down again between a and b. */
const bump = (a: number, b: number, x: number) => sin(PI * clamp((x - a) / (b - a))) ** 2;

function pivot(parent: Group, x = 0, y = 0, z = 0) {
  const joint = new Group();
  joint.position.set(x, y, z);
  parent.add(joint);
  return joint;
}

function build(points: number[], index: number[], edge?: number[]) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setIndex(index);
  if (edge) g.setAttribute('edge', new Float32BufferAttribute(edge, 1));
  g.computeVertexNormals();
  return g;
}

/** A closed skin over superelliptical sections: round at power 1, square-shouldered below it. */
function loft(rows: Row[], power = 1, axis: 'y' | 'z' = 'y', n = 40) {
  const p: number[] = [], f: number[] = [];
  const curve = (v: number) => Math.sign(v) * abs(v) ** power;
  rows.forEach(([t, w, d = w, cx = 0, cd = 0], i) => {
    for (let j = 0; j < n; j++) {
      const a = TAU * j / n, x = cx + w * curve(sin(a)), q = cd + d * curve(cos(a));
      if (axis === 'y') p.push(x, t, q); else p.push(x, q, t);
      if (!i) continue;
      const u = i * n + j, v = i * n + (j + 1) % n;
      if (axis === 'y') f.push(u - n, v - n, u, u, v - n, v); else f.push(u - n, u, v - n, u, v, v - n);
    }
  });
  return build(p, f);
}
const turned = (rows: Row[], n = 32) => loft(rows, 1, 'z', n);

/** Part of such a skin, cut out with real thickness. Its boundary carries the wear. */
function panel(rows: Row[], power: number, axis: 'y' | 'z', from: number, to: number, thick = 9, n = 30) {
  const p: number[] = [], f: number[] = [], e: number[] = [];
  const curve = (v: number) => Math.sign(v) * abs(v) ** power;
  const at = (i: number, j: number, inset: number) => {
    const [t, w, d = w, cx = 0, cd = 0] = rows[i], a = from + (to - from) * j / n;
    const x = cx + (w - inset) * curve(sin(a)), q = cd + (d - inset) * curve(cos(a));
    if (axis === 'y') p.push(x, t, q); else p.push(x, q, t);
  };
  const m = rows.length, flip = axis === 'z';
  const tri = (a: number, b: number, c: number) => flip ? f.push(a, c, b) : f.push(a, b, c);
  for (const inset of [0, thick]) {
    const o = p.length / 3;
    for (let i = 0; i < m; i++) for (let j = 0; j <= n; j++) {
      at(i, j, inset);
      e.push(!i || i === m - 1 || !j || j === n ? 1 : 0);
      if (!i || !j) continue;
      const v = o + i * (n + 1) + j, u = v - 1, k = n + 1;
      if (inset) { tri(u - k, u, v - k); tri(u, v, v - k); } else { tri(u - k, v - k, u); tri(u, v - k, v); }
    }
  }
  const strip = (count: number, get: (k: number) => [number, number], turn: boolean) => {
    const o = p.length / 3;
    for (let k = 0; k < count; k++) {
      const [i, j] = get(k);
      at(i, j, 0); at(i, j, thick);
      e.push(1, .5);
      if (!k) continue;
      const b = o + k * 2;
      if (turn) { tri(b - 2, b, b - 1); tri(b - 1, b, b + 1); } else { tri(b - 2, b - 1, b); tri(b - 1, b + 1, b); }
    }
  };
  strip(n + 1, (j) => [0, j], false);
  strip(n + 1, (j) => [m - 1, j], true);
  strip(m, (i) => [i, 0], true);
  strip(m, (i) => [i, n], false);
  return build(p, f, e);
}

/** Sheet metal: a cut outline with a broken edge, centred on z. */
function plate(outline: Shape, depth: number, bevel = 2) {
  const g = new ExtrudeGeometry(outline, { depth: depth - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 12 });
  g.translate(0, 0, bevel - depth / 2);
  const normal = g.attributes.normal, edge = new Float32Array(normal.count);
  for (let i = 0; i < edge.length; i++) { const z = abs(normal.getZ(i)); edge[i] = z > .15 && z < .97 ? .8 : 0; }
  g.setAttribute('edge', new Float32BufferAttribute(edge, 1));
  return g;
}
function outline(points: [number, number][], holes: [number, number, number][] = []) {
  const shape = new Shape();
  points.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y));
  for (const [x, y, r] of holes) shape.holes.push(new Path().absarc(x, y, r, 0, TAU, true));
  return shape;
}
function gear(r: number, teeth: number, depth: number, spokes: number) {
  const points: [number, number][] = [];
  for (let i = 0; i < teeth; i++) for (const [k, q] of [[0, .86], [.22, 1], [.5, 1], [.72, .86]]) {
    const a = TAU * (i + k) / teeth;
    points.push([r * q * cos(a), r * q * sin(a)]);
  }
  const holes: [number, number, number][] = [];
  for (let i = 0; i < spokes; i++) holes.push([r * .52 * cos(TAU * i / spokes), r * .52 * sin(TAU * i / spokes), r * .19]);
  return plate(outline(points, holes), depth, 1.4);
}
const box = (w: number, h: number, d: number, r = 4) => new RoundedBoxGeometry(w, h, d, 2, r);
const ring = (r: number, b: number, n = 40) => new TorusGeometry(r, b, 8, n);
const oval = (w: number, h = w, d = w) => new SphereGeometry(1, 20, 14).scale(w, h, d);
const hose = (radius: number, ...p: Point[]) =>
  new TubeGeometry(new CatmullRomCurve3(p.map((a) => new Vector3(...a))), p.length * 7, radius, 8);
const UP = new Vector3(0, 1, 0);
/** A round or flat bar between two points. */
function bar(a: Point, b: Point, w: number, d = 0) {
  const from = new Vector3(...a), to = new Vector3(...b), run = to.clone().sub(from), n = run.length();
  const g = d ? box(w, n, d, min(w, d) * .3) : new CylinderGeometry(w, w, n, 14);
  return g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, run.normalize()))
    .translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}
/** Hex heads around a flange that faces +z. */
const bolts = (count: number, radius: number, size: number, z: number, phase = 0) =>
  Array.from({ length: count }, (_, i) => new CylinderGeometry(size, size * 1.1, size, 6).rotateX(PI / 2)
    .translate(radius * cos(TAU * i / count + phase), radius * sin(TAU * i / count + phase), z));
function coil(radius: number, wire: number, height: number, turns: number) {
  const p: Vector3[] = [];
  for (let i = 0; i <= turns * 12; i++) p.push(new Vector3(radius * cos(i * TAU / 12), height * i / turns / 12, radius * sin(i * TAU / 12)));
  return new TubeGeometry(new CatmullRomCurve3(p), turns * 14, wire, 6);
}

/** Lamp circuits. 0 is not a lamp. */
const enum Lamp { status = 1, meter = 2, jet = 6, throat = 7, beacon = 8 }
const FINISH = {
  paint: [.52, .03, 1, 0], metal: [.33, .78, .45, 0], rubber: [.62, .08, .12, 0],
} as const;
type Coat = keyof typeof FINISH | Lamp;

/** One coat for the whole machine: enamel chipped at the edges, oily seams, worn metal and lamps. */
function workshop() {
  const m = new MeshStandardMaterial({ vertexColors: true, metalness: 1 });
  const uniforms = { dusk: { value: 0 }, lampTint: { value: new Color(light) }, lampLevel: { value: new Float32Array(9) } };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'attribute vec4 coat;\nattribute float edge;\nvarying vec4 vCoat;\nvarying float vEdge;\nvarying vec3 vShop;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoat = coat; vEdge = edge; vShop = position;');
    shader.fragmentShader = `
      uniform float dusk; uniform vec3 lampTint; uniform float lampLevel[9];
      varying vec4 vCoat; varying float vEdge; varying vec3 vShop;
      float grit(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float grain(vec3 p){
        vec3 a = floor(p), u = fract(p); u = u*u*(3.-2.*u); vec2 o = vec2(0,1);
        return mix(mix(mix(grit(a),grit(a+o.yxx),u.x),mix(grit(a+o.xyx),grit(a+o.yyx),u.x),u.y),
          mix(mix(grit(a+o.xxy),grit(a+o.yxy),u.x),mix(grit(a+o.xyy),grit(a+1.),u.x),u.y),u.z);
      }
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float big = grain(vShop * .021 + 7.), mid = grain(vShop * .083), fine = grain(vShop * .41);
        float streak = grain(vec3(vShop.x * .11, vShop.y * .012, vShop.z * .11));
        float rub = clamp(vEdge, 0., 1.), seam = clamp(-vEdge, 0., 1.);
        float bite = .44 * mid + .30 * big + .26 * fine + .34 * rub * (.35 + big);
        float chip = smoothstep(.745, .765, bite) * step(.9, vCoat.z);
        float under = smoothstep(.795, .82, bite) * chip;
        diffuseColor.rgb *= mix(1., .80 + .14 * big + .12 * streak, min(1., vCoat.z * 1.4));
        diffuseColor.rgb *= 1. - .30 * smoothstep(.56, .82, streak) * vCoat.z - .55 * seam;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .5 + vec3(.17,.12,.075), chip);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12,.105,.095), under);
        float bare = (1. - step(.9, vCoat.z)) * smoothstep(.3, .9, rub) * step(.3, vCoat.z);
        diffuseColor.rgb *= 1. + .55 * bare;
        int lampId = int(vCoat.w + .5);
        float lit = lampId > 0 ? lampLevel[lampId] : 0.;
        if (lampId > 0) diffuseColor.rgb = lampTint * .16 + .02;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vCoat.x + .22 * (fine - .5) + .16 * streak * vCoat.z - .1 * bare, .16, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vCoat.y, .7, under);')
      .replace('#include <emissivemap_fragment>', `
        float turnAway = 1. - abs(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += lit * lampTint * (1. - .25 * turnAway);
        totalEmissiveRadiance += dusk * (.34 * diffuseColor.rgb + .38 * pow(turnAway, 2.6) * vec3(.62,.60,1.) * (.25 + diffuseColor.rgb));`);
  };
  return { coat: m, uniforms };
}

/** Collects painted parts per joint, then presses each joint into a single mesh. */
function press(material: MeshStandardMaterial) {
  const bins = new Map<Group, BufferGeometry[]>(), color = new Color();
  /** How far each vertex stands proud of its neighbours. Worn if it does, greasy if it sinks. */
  function relief(g: BufferGeometry) {
    const p = g.attributes.position, n = g.attributes.normal, at = g.index!.array, out = new Float32Array(p.count), hits = new Float32Array(p.count);
    for (let i = 0; i < at.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = at[i + k], b = at[i + (k + 1) % 3];
      const x = p.getX(a) - p.getX(b), y = p.getY(a) - p.getY(b), z = p.getZ(a) - p.getZ(b), l = sqrt(x * x + y * y + z * z);
      if (l < 1e-4) continue;
      out[a] += (n.getX(a) * x + n.getY(a) * y + n.getZ(a) * z) / l;
      hits[a]++;
    }
    for (let i = 0; i < out.length; i++) {
      const v = hits[i] ? out[i] / hits[i] : 0;
      out[i] = v > 0 ? clamp((v - .16) * 4) : -clamp((-v - .06) * 3);
    }
    return new Float32BufferAttribute(out, 1);
  }
  function fit(node: Group, coat: Coat, paint: number, ...list: BufferGeometry[]) {
    let pieces = bins.get(node);
    if (!pieces) bins.set(node, pieces = []);
    color.setHex(paint);
    const [r, m, w, id] = typeof coat === 'string' ? FINISH[coat] : [.4, 0, 0, coat];
    for (const g of list) {
      const count = g.attributes.position.count, c = new Float32Array(count * 3), k = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) { c.set([color.r, color.g, color.b], i * 3); k.set([r, m, w, id], i * 4); }
      g.deleteAttribute('uv');
      if (!g.index) g.setIndex(Array.from({ length: count }, (_, i) => i));
      if (!g.attributes.edge) g.setAttribute('edge', relief(g));
      g.setAttribute('color', new Float32BufferAttribute(c, 3));
      g.setAttribute('coat', new Float32BufferAttribute(k, 4));
      pieces.push(g);
    }
  }
  function close() {
    for (const [joint, parts] of bins) {
      joint.add(new Mesh(mergeGeometries(parts), material));
      for (const g of parts) g.dispose();
    }
    bins.clear();
  }
  return { fit, close };
}

/** Coated optics: a ring of light and seven aperture blades, seen at depth through the front glass. */
function lens(radius: number) {
  const m = finish(0x0b0d13, .09, .3);
  m.envMapIntensity = .8;
  const u = {
    gaze: { value: new Vector3() }, aperture: { value: .3 }, level: { value: 1 }, joy: { value: 0 }, twist: { value: 0 },
    tint: { value: new Color(light) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = 'varying vec3 vBall; varying vec3 vEye;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vBall = position / ${radius.toFixed(1)};
      vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz / ${radius.toFixed(1)};`);
    shader.fragmentShader = `varying vec3 vBall; varying vec3 vEye;
      uniform vec3 gaze; uniform float aperture, level, joy, twist; uniform vec3 tint;
    ` + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      vec3 inward = normalize(vEye - vBall);
      vec2 q = vBall.xy - inward.xy / max(inward.z, .3) * (vBall.z - .62) * .62;
      vec2 e = q - gaze.xy;
      float r = length(e), soft = fwidth(r) + .004, seg = 6.28318 / 7.;
      float a = atan(e.y, e.x) + twist;
      float blade = r * cos(mod(a, seg) - seg * .5);
      float hole = smoothstep(aperture - soft, aperture + soft, blade);
      float disc = 1. - smoothstep(.60 - soft, .60 + soft, r);
      // Each blade edge runs on from a side of the opening.
      float leaf = abs(fract((a + 1.9 * (r - aperture)) / seg) - .5) * seg * r;
      // Every leaf is a bent sheet: it catches light along one edge and falls away under the next.
      float bend = fract((a + 1.9 * (r - aperture)) / seg);
      float iris = hole * disc * (.20 + .62 * bend * bend + .55 * smoothstep(.10, .0, blade - aperture) + .30 * smoothstep(.46, .60, r));
      iris *= .35 + .65 * smoothstep(.004, .022, leaf);
      float rim = smoothstep(.036, .02, abs(r - .67));
      float ticks = step(.80, fract(a * 24. / 6.28318)) * smoothstep(.045, .03, abs(r - .75));
      vec2 h = q - vec2(0., -.20) - gaze.xy * .5;
      float smile = smoothstep(.10, .075, abs(length(h) - .46)) * smoothstep(-.02, .06, h.y);
      float spark = smoothstep(.095, .07, length(q - vec2(-.21, .25) - gaze.xy * .5)) + .7 * smoothstep(.05, .03, length(q - vec2(.2, -.22) - gaze.xy * .5));
      vec3 beam = tint * mix(iris * 1.3 + rim * 1.05 + ticks * .35, smile * 1.7 + rim * .3, joy);
      beam += (1. - joy) * spark * vec3(1., .94, .84) * .95;
      totalEmissiveRadiance += beam * level;
      // Violet lens coating, strongest where the glass turns away.
      totalEmissiveRadiance += vec3(.16,.12,.30) * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.) * .5;`);
  };
  return { mesh: new Mesh(new SphereGeometry(radius, 40, 28), m), u };
}

const SLIP = 152, LONG = 438;
/** Continuous stationery: pin-feed holes, a header, five lines and a seal the shader can ink. */
function paper() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 738;
  const c = canvas.getContext('2d')!, dark = '#43200f';
  c.fillStyle = '#ffe2a6';
  c.fillRect(0, 0, 256, 738);
  c.fillStyle = dark;
  c.fillRect(0, 0, 256, 84);
  c.fillStyle = '#fff2cb';
  c.font = 'bold 38px monospace';
  c.textAlign = 'center';
  c.fillText('CAPER 07', 128, 56);
  c.fillStyle = dark;
  c.font = 'bold 56px monospace';
  c.fillText('ASKS', 128, 150);
  [168, 142, 171, 96].forEach((w, i) => c.fillRect(42, 184 + i * 29, w, 13));
  for (let i = 0; i < 13; i++) c.fillRect(6 + i * 19, 320, 10, 4);
  c.font = 'bold 34px monospace';
  c.fillText('SIGN HERE', 128, 370);
  c.fillRect(42, 676, 172, 7);
  c.font = 'bold 40px monospace';
  c.fillText('×', 56, 668);
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 23; i++) for (const x of [14, 242]) { c.beginPath(); c.arc(x, 17 + i * 32, 6.5, 0, TAU); c.fill(); }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const m = finish(0xffffff, .72, 0, 0xffffff);
  Object.assign(m, { map, emissiveMap: map, alphaTest: .5, side: DoubleSide });
  const u = { seal: { value: 0 }, stamp: { value: 0 }, amberInk: { value: new Color(amber) }, mintInk: { value: new Color(mint) } };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = 'uniform float seal, stamp; uniform vec3 amberInk, mintInk;\n' +
      'float stroke(vec2 p, vec2 a, vec2 b){ p -= a; b -= a; return length(p - b * clamp(dot(p,b)/dot(b,b), 0., 1.)); }\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 s = (vMapUv - vec2(.5, .292)) * vec2(1., 2.883) / .345;
        float d = length(s), w = fwidth(d) + .01;
        float pad = 1. - smoothstep(1. - w, 1. + w, d / max(.001, max(seal, stamp)));
        // An eight-point star waits. The stamp turns it into a tick.
        float a = abs(mod(atan(s.y, s.x) + .3927, .7854) - .3927);
        float arm = mix(.36, .72, step(abs(mod(atan(s.y, s.x) + .7854, 1.5708) - .7854), .3927));
        float star = 1. - smoothstep(-w, w, d - arm * .26 / (.26 + sin(a) * 1.6));
        float hoop = smoothstep(.055 + w, .055 - w, abs(d - .86));
        float tick = 1. - smoothstep(.13 - w, .13 + w, min(stroke(s, vec2(-.42,.02), vec2(-.10,-.34)), stroke(s, vec2(-.10,-.34), vec2(.46,.40))));
        vec3 figure = mix(amberInk * max(star, hoop), mintInk * max(tick, hoop), stamp);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.045,.02,.012) * (1. - stamp) + vec3(.008,.05,.04) * stamp + figure, pad);
        float hem = smoothstep(.40, .42, abs(vMapUv.x - .5)) * step(.1, diffuseColor.r);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(amberInk, mintInk, stamp), hem * max(seal, stamp) * .85);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= diffuseColor.rgb * (1. + 1.4 * pad * max(max(star, hoop) * (1. - stamp), max(tick, hoop) * stamp));');
  };
  const across = 6, along = 44, f: number[] = [];
  for (let i = 1; i <= along; i++) for (let j = 1; j <= across; j++) {
    const v = i * (across + 1) + j, k = across + 1;
    f.push(v - k - 1, v - 1, v, v - k - 1, v, v - k);
  }
  const g = new BufferGeometry(), size = (along + 1) * (across + 1);
  for (const [name, n] of [['position', 3], ['normal', 3], ['uv', 2]] as const)
    g.setAttribute(name, new Float32BufferAttribute(new Float32Array(size * n), n).setUsage(DynamicDrawUsage));
  g.setIndex(f);
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  return { mesh, u, along, across };
}

/** Cubic between four points, with the tangent. Shared by the paper and the loose cable. */
const spot = new Vector3(), tangent = new Vector3();
function trace(k: Vector3[], t: number) {
  const s = 1 - t, a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t;
  spot.set(0, 0, 0).addScaledVector(k[0], a).addScaledVector(k[1], b).addScaledVector(k[2], c).addScaledVector(k[3], d);
  tangent.set(0, 0, 0).addScaledVector(k[0], -3 * s * s).addScaledVector(k[1], 3 * s * s - 6 * s * t)
    .addScaledVector(k[2], 6 * s * t - 3 * t * t).addScaledVector(k[3], 3 * t * t).normalize();
}

/**
 * The acting, one row per control. Columns: idle, listening, thinking, speaking, needs-you, approved,
 * unbound, then folded into the carrier. Millimetres and radians. Wings: lift 0 is straight out,
 * -1.5 hangs; sweep turns the fan from the flank to the audience.
 */
const POSE = {
  rise:   [2, 22, -6, 16, 6, 34, -66, 0],
  lean:   [.02, .13, .08, -.1, .2, -.12, .07, 0],
  turn:   [0, -.16, .12, 0, 0, -.1, 0, 0],
  tilt:   [.03, .1, -.06, 0, 0, -.07, .07, 0],
  neck:   [104, 236, 118, 194, 156, 190, 92, 88],
  slide:  [0, -30, 10, 0, 0, 0, 6, 0],
  reach:  [30, 34, 44, 10, 68, 6, 30, 6],
  nod:    [.04, -.03, .26, -.14, .06, -.17, .5, 0],
  swivel: [0, .2, .5, 0, 0, .06, 0, 0],
  cock:   [.03, .27, -.12, 0, -.07, .1, .13, 0],
  jaw:    [.05, .02, .08, .32, .12, .04, 0, 0],
  crest:  [0, .35, -.25, .2, 1, .55, -.55, -.6],
  dish:   [0, 1, 0, 0, 0, 0, 0, 0],
  liftL:  [-1.42, -1.46, -1.3, .1, -.6, 1.02, -1.36, -1.45],
  fanL:   [.07, .03, .2, .95, .6, .8, .1, 0],
  sweepL: [1.1, 1.25, 1, -.05, .55, .05, .3, 1.3],
  liftR:  [-1.42, -1.46, -1.3, -.3, -.6, -.5, -1.36, -1.45],
  fanR:   [.07, .03, .2, .85, .6, .7, .1, 0],
  sweepR: [1.1, 1.25, 1, -.05, .55, .3, .3, 1.3],
  lidA:   [.74, 1, .5, .86, 1, .95, 0, .7],
  lidB:   [1, 1, .85, 1, 1, .7, .1, .9],
  lidC:   [.85, .8, 1, .9, 1, .95, 0, .7],
  brow:   [.05, -.12, .16, 0, -.2, -.1, 0, 0],
  loupe:  [0, 12, 62, 6, 24, 0, -14, -14],
  filter: [0, 0, 1, 0, 0, 0, 0, 0],
  splay:  [.08, .12, .05, .14, .1, .3, .42, .02],
} as const;
type Control = keyof typeof POSE;
const CONTROLS = Object.keys(POSE) as Control[];

export function sterling3(): Candidate {
  const root = new Group(), flight = pivot(root), chest = pivot(flight), neck = pivot(chest, 0, 84), rods = pivot(chest), head = pivot(chest);
  const { coat, uniforms } = workshop(), { fit, close } = press(coat);

  // --- Chest: a pressure drum with one door missing. ---------------------------------------------
  const drum: Row[] = [[-168, 122, 106], [-152, 138, 120], [-95, 156, 136], [-20, 171, 148], [30, 173, 150], [56, 166, 144]];
  const body = pivot(chest);
  body.scale.x = -1;
  fit(chest, 'rubber', ink, loft([[-190, 0], [-188, 90, 78], [-170, 104, 90], [-90, 114, 96], [0, 122, 102], [62, 122, 102], [84, 98, 88], [86, 0]], .8));
  fit(body, 'paint', ceramic, panel(drum, .78, 'y', -2.95, .2, 10, 44));
  fit(body, 'paint', red, panel(drum, .78, 'y', 1.27, 2.12, 8, 14));
  fit(body, 'paint', ceramicShade, panel(drum, .78, 'y', 2.17, 3.28, 10, 14));
  fit(chest, 'metal', brass, loft([[54, 150, 130], [54, 170, 148], [58, 177, 154], [69, 177, 154], [74, 168, 146], [74, 140, 124]], .78, 'y', 56),
    loft([[-184, 104, 92], [-180, 124, 108], [-176, 131, 115], [-166, 131, 115], [-162, 122, 106]], .78, 'y', 56));
  fit(chest, 'paint', red, loft([[72, 166, 144], [80, 162, 140], [96, 138, 122], [103, 116, 106], [103, 88, 84], [88, 84, 80]], .82, 'y', 56));
  fit(body, 'metal', steel, panel([[-74, 158, 138], [-62, 162, 141]], .78, 'y', .16, 1.31, 7, 14));
  for (const a of [.21, 1.26]) {
    const c = (v: number) => abs(v) ** .78;
    fit(body, 'metal', iron, bar([124 * c(sin(a)), -160, 108 * c(cos(a))], [170 * c(sin(a)), 54, 147 * c(cos(a))], 12, 12));
  }

  // The open side. A gear train and a relief spring drive the paper.
  const works = pivot(body, 88, 0, 80);
  works.rotation.y = .82;
  fit(works, 'metal', iron, box(96, 176, 14, 4).translate(0, -56, 6));
  fit(works, 'metal', copper, coil(13, 3.6, 72, 6).translate(-28, -146, 27));
  fit(works, 'metal', steel, bar([-28, -152, 27], [-28, -66, 27], 6), bar([22, -150, 24], [22, -88, 24], 13));
  fit(works, 'metal', gilt, bar([22, -90, 24], [22, -60, 24], 6), ring(14, 3).rotateX(PI / 2).translate(22, -90, 24));
  fit(works, 'rubber', red, hose(4.5, [40, 40, 14], [46, 4, 40], [34, -58, 44], [40, -118, 36], [22, -156, 16]));
  fit(works, 'rubber', stock, hose(3.5, [-44, 42, 12], [-48, -10, 34], [-42, -70, 42], [-10, -112, 42], [6, -158, 18]));
  fit(works, 'metal', brass, turned([[20, 24], [34, 25], [39, 23], [39, 20], [35, 19]]).translate(26, 26, 8));
  fit(works, 'paint', ceramic, turned([[34, 20], [36, 0]]).translate(26, 26, 8));
  fit(works, 'paint', red, bar([26, 26, 45], [37, 37, 45], 1.8));
  fit(works, Lamp.status, light, oval(5).translate(-34, 34, 26));
  const cogA = pivot(works, -14, -14, 26), cogB = pivot(works, 27, -49, 26);
  fit(cogA, 'metal', gilt, gear(37, 18, 9, 5));
  fit(cogA, 'metal', steel, turned([[-6, 9], [9, 9], [11, 6], [11, 0]], 12));
  fit(cogB, 'metal', steel, gear(20, 10, 9, 0));
  fit(cogB, 'metal', brass, turned([[-6, 7], [9, 7], [11, 0]], 6));

  // Speaker, serial, and a repair plate nobody bothered to paint.
  const register = pivot(chest, 56, -16, 143);
  register.rotation.y = .17;
  fit(register, 'rubber', ink, loft([[-20, 76, 34], [6, 78, 35], [8, 0]], .5, 'z'));
  fit(register, 'metal', brass, loft([[-6, 82, 38], [9, 82, 38], [13, 78, 35], [13, 73, 30], [7, 71, 28]], .5, 'z'));
  for (let i = -3; i <= 3; i++) {
    fit(register, (Lamp.meter + abs(i)) as Lamp, light, box(8, 50 - abs(i) * 7, 6, 3).translate(19 * i, 0, 9));
    if (i < 3) fit(register, 'metal', steel, box(5, 58, 9, 2).translate(19 * i + 9.5, 0, 9));
  }
  const serial = pivot(chest, 50, -101, 134);
  serial.rotation.set(.18, .14, 0);
  for (const [x, y, w, h] of [[-37, 0, 8, 44], [-13, 0, 8, 44], [-25, 19, 30, 8], [-25, -19, 30, 8], [22, 19, 34, 8]])
    fit(serial, 'rubber', iron, box(w, h, 3, 1).translate(x, y, 0));
  fit(serial, 'rubber', iron, bar([36, 19, 0], [17, -23, 0], 8, 3));
  const patch = pivot(body, -152, -34, 50);
  patch.rotation.set(0, -1.22, .1);
  fit(patch, 'metal', copper, plate(outline([[-34, -30], [30, -34], [36, 24], [22, 34], [-32, 28]]), 6));
  for (const [x, y] of [[-26, -22], [24, -26], [26, 20], [-24, 20]]) fit(patch, 'metal', steel, ...bolts(1, 0, 5, 5).map((g) => g.translate(x, y, 0)));

  // Pelvis, air lines, and the rack of brass message capsules on its back.
  fit(chest, 'rubber', ink, ring(84, 9).rotateX(PI / 2).translate(0, -192, 0), ring(78, 9).rotateX(PI / 2).translate(0, -205, 0));
  fit(chest, 'metal', iron, box(196, 30, 74, 8).translate(0, -220, -4));
  fit(chest, 'metal', brass, bar([-104, -220, -4], [104, -220, -4], 9));
  const pack = pivot(chest, 0, 0, -132);
  pack.rotation.y = PI;
  fit(pack, 'metal', iron, plate(outline([[-86, -150], [86, -150], [98, 40], [70, 62], [-70, 62], [-98, 40]]), 16));
  for (let i = 0; i < 3; i++) {
    const y = 26 - i * 64, tube = (g: BufferGeometry) => g.rotateY(PI / 2).translate(i * 6 - 6, y, 40);
    fit(pack, 'metal', i === 1 ? bronze : brass, tube(turned([[-96, 0], [-95, 17], [-90, 25], [-76, 29], [76, 29], [90, 25], [95, 17], [96, 0]])));
    fit(pack, 'rubber', iron, tube(turned([[-70, 29], [-68, 33], [-56, 33], [-54, 29]])), tube(turned([[54, 29], [56, 33], [68, 33], [70, 29]])));
    fit(pack, 'paint', [red, ceramic, red][i], tube(turned([[-14, 29], [-13, 31], [i * 10, 31], [i * 10 + 1, 29]])));
    for (const s of [-1, 1]) fit(pack, 'metal', steel, tube(ring(31, 4, 20).translate(0, 0, 36 * s)));
  }
  for (const s of [-1, 1]) fit(pack, 'metal', copper, hose(8, [112 * s, 54, 4], [122 * s, 0, 22], [116 * s, -90, 20], [92 * s, -160, 8], [60 * s, -196, -40]));

  const feather = (length: number, width: number) => plate(outline(
    [[-10, -15], [12, -20], [length * .4, -width * .5], [length * .86, -width * .5], [length, -width * .16], [length - 9, width * .3],
      [length * .8, width * .5], [length * .3, width * .44], [8, 19], [-10, 13]], [[length * .56, -2, width * .13], [length * .72, -2, width * .11]]), 8, 2);
  const tail = pivot(chest, 0, -168, -108);
  for (const [i, s] of [[0, -1], [1, 0], [2, 1]])
    fit(tail, 'paint', [red, iron, ceramic][i], feather(i === 1 ? 176 : 156, 58).rotateX(PI / 2).rotateY(PI / 2 + s * .42).rotateX(-.62).translate(s * 26, -s * s * 7, 0));
  fit(tail, 'metal', bronze, bar([-52, 0, 0], [52, 0, 0], 15));

  // Lift bells: real nozzles, gimballed, one with a borrowed shroud.
  const bells = [-1, 1].map((s) => {
    const bell = pivot(chest, s * 88, -262, -4);
    fit(bell, 'metal', bronze, loft([[-104, 60], [-106, 66], [-102, 70], [-84, 63], [-62, 49], [-44, 35], [-32, 27], [-24, 27], [-18, 36], [4, 38], [12, 30], [13, 0]], 1, 'y', 36));
    fit(bell, 'rubber', iron, loft([[-104, 60], [-78, 48], [-62, 36], [-61, 0]].map(([y, r]) => [y, r] as Row).reverse(), 1, 'y', 30));
    fit(bell, 'metal', s < 0 ? gilt : steel, ring(68, 4).rotateX(PI / 2).translate(0, -101, 0), ring(37, 5).rotateX(PI / 2).translate(0, -8, 0));
    for (let i = 0; i < 10; i++) {
      const a = TAU * i / 10;
      fit(bell, 'metal', brass, bar([33 * sin(a), -40, 33 * cos(a)], [66 * sin(a), -88, 66 * cos(a)], 3, 7));
    }
    if (s > 0) fit(bell, 'paint', red, panel([[-92, 71], [-78, 65], [-58, 52]], 1, 'y', -1.7, 1.9, 5, 24));
    fit(bell, Lamp.jet, light, loft([[-72, 0], [-70, 40], [-64, 42]], 1, 'y', 24));
    fit(bell, 'metal', steel, bar([s * 34, 34, 22], [s * 46, -62, 32], 6), bar([0, -10, 0], [0, 48, 0], 15), bar([-22, 0, 14], [-22, 46, 14], 7));
    fit(bell, 'metal', gilt, bar([s * 30, 44, 20], [s * 38, -14, 27], 9));
    const jet = glow(light, 230);
    jet.position.y = -132;
    bell.add(jet);
    return { bell, jet };
  });

  // --- Neck: a bellows between two rams, and one cable that was never tied back. -------------------
  const pleats: Row[] = [];
  for (let i = 0; i <= 8; i++) pleats.push([i * 12.5 - 4, 48], [i * 12.5, 61], [i * 12.5 + 3, 61]);
  fit(neck, 'rubber', iron, loft(pleats, 1, 'y', 32));
  for (const s of [-1, 1]) {
    fit(rods, 'metal', gilt, bar([s * 80, 12, -8 * s], [s * 80, -150, -8 * s], 7));
    fit(rods, 'metal', steel, bar([s * 80, 20, -8 * s], [s * 80, -8, -8 * s], 14));
    fit(chest, 'metal', s < 0 ? steel : brass, loft([[84, 19], [112, 19], [117, 16], [118, 0]].map(([y, r]) => [y, r, r, s * 88, -8 * s] as Row), 1, 'y', 20));
  }
  const cable = new Mesh(new TubeGeometry(new CatmullRomCurve3([new Vector3(), new Vector3(0, 1, 0)]), 22, 1, 6), finish(red, .55, .05));
  cable.frustumCulled = false;

  // --- Head: a flat-topped sorting box, wedge-shaped, with its printer on the outside. --------------
  const cowl: Row[] = [[-18, 199, 112, 0, 125], [-13, 206, 118, 0, 125], [4, 208, 120, 0, 125], [62, 207, 119, 0, 125], [106, 199, 113, 0, 125], [126, 184, 104, 0, 125]];
  const wrap = (from: number, to: number, n: number, out = 0, thick = 10, a = 0, b = cowl.length) =>
    panel(cowl.slice(a, b).map(([t, w, d, x, y]) => [t, w + out, d! + out, x, y] as Row), .6, 'z', from, to, thick, n);
  fit(head, 'paint', ceramicShade, loft([[-196, 0, 0, 0, 138], [-194, 82, 52, 0, 138], [-186, 98, 64, 0, 137], [-120, 158, 94, 0, 130], [-40, 194, 110, 0, 125], [-27, 196, 111, 0, 125], [-26, 176, 96, 0, 125]], .62, 'z', 56));
  fit(head, 'rubber', ink, loft([[-40, 186, 104, 0, 125], [60, 194, 108, 0, 125], [112, 180, 100, 0, 125], [118, 0, 0, 0, 125]], .6, 'z', 56));
  fit(head, 'paint', ceramic, wrap(-2.42, .3, 40), wrap(1.36, 2.3, 16));
  fit(head, 'paint', red, wrap(.35, 1.31, 16));
  fit(head, 'paint', ceramicShade, wrap(2.35, 3.81, 18, -2));
  fit(head, 'metal', brass, wrap(.24, .4, 4, 3, 5, 1, 5), loft([[-30, 197, 112, 0, 125], [-28, 201, 116, 0, 125], [-22, 201, 116, 0, 125], [-20, 196, 111, 0, 125]], .6, 'z', 56));
  for (let i = 0; i < 4; i++) {
    const a = .32, c = (v: number) => v ** .6;
    fit(head, 'metal', steel, oval(5, 4, 5).translate(209 * c(sin(a)), 125 + 122 * c(cos(a)), 4 + i * 27));
  }
  fit(head, 'metal', copper, plate(outline([[-26, -20], [28, -17], [24, 20], [-29, 17]]), 5, 1.5).rotateX(-PI / 2).rotateY(.2).translate(-116, 245, 30));

  // Left, the main optic under a heavy hood. Right, a jeweller's loupe on a sliding barrel.
  const eyeA = pivot(head, -92, 138, 100), eyeB = pivot(head, 118, 152, 100), slideB = pivot(eyeB);
  eyeA.rotation.y = -.07;
  eyeB.rotation.y = .07;
  fit(eyeA, 'rubber', iron, turned([[-60, 116], [24, 122], [40, 122], [40, 107]], 48));
  fit(eyeA, 'metal', steel, turned([[22, 121], [25, 128], [46, 128], [54, 122], [56, 116], [54, 112]], 56));
  fit(eyeA, 'metal', brass, turned([[50, 113], [58, 112], [58, 107], [50, 105], [20, 106]], 56));
  fit(eyeA, 'metal', steel, ...bolts(10, 117, 5, 56, .3));
  fit(eyeA, 'paint', red, panel([[6, 132], [12, 135], [66, 139], [82, 136]], 1, 'z', -1.32, 1.0, 7, 30));
  fit(eyeA, 'metal', bronze, bar([-126, 48, 0], [-126, 48, 60], 9));
  fit(eyeB, 'metal', bronze, turned([[-40, 80], [18, 84], [26, 88], [38, 87], [42, 80], [41, 72], [-30, 72]], 44));
  fit(eyeB, 'metal', steel, ...bolts(6, 80, 5, 41));
  fit(slideB, 'metal', steel, turned([[-70, 68], [30, 68], [34, 72], [44, 72], [48, 69], [52, 76], [70, 76], [76, 71], [76, 63], [68, 61], [40, 61]], 44));
  fit(slideB, 'paint', ceramic, turned([[55, 76], [57, 78], [65, 78], [67, 76]], 44));
  fit(slideB, 'metal', gilt, bar([-54, -54, -50], [-54, -54, 60], 6), box(24, 16, 26, 4).translate(0, 80, 60));
  const optics = ([[eyeA, 0, 108, brass, ceramic], [slideB, 50, 60, steel, red]] as const).map(([node, z, r, trim, paint], i) => {
    const glass = lens(r);
    glass.mesh.position.z = z;
    node.add(glass.mesh);
    const lid = (upper: number) => {
      const joint = pivot(node, 0, 0, z);
      joint.rotation.order = 'ZXY';
      fit(joint, 'paint', upper > 0 ? paint : ceramicShade, new SphereGeometry(r + 3.6, 36, 10, 0, TAU, upper > 0 ? 0 : PI / 2, PI / 2));
      fit(joint, 'metal', trim, ring(r + 1.8, 2.8, 48).rotateX(PI / 2).translate(0, upper, 0));
      return joint;
    };
    const halo = glow(light, i ? 210 : 290);
    halo.position.z = z + r + 6;
    node.add(halo);
    return { ...glass, top: lid(1), low: lid(-1), halo };
  });
  const filter = pivot(slideB, 0, 86, 72);
  const frame = outline([[-46, -34], [-34, -46], [46, -46], [46, 34], [34, 46], [-46, 46]]);
  frame.holes.push(new Path().moveTo(-36, -36).lineTo(-36, 36).lineTo(36, 36).lineTo(36, -36).closePath() as Path);
  fit(filter, 'paint', ceramic, plate(frame, 8, 1.6).translate(0, -84, 50));
  fit(filter, 'metal', iron, bar([0, -4, 6], [0, -42, 48], 14, 6), bar([-16, 0, 0], [16, 0, 0], 8), bar([-36, -84, 50], [-12, -84, 50], 1.8), bar([36, -84, 50], [12, -84, 50], 1.8), bar([0, -120, 50], [0, -96, 50], 1.8), bar([0, -48, 50], [0, -72, 50], 1.8));
  fit(filter, Lamp.status, light, box(14, 5, 6, 1).translate(26, -44, 54));

  // The beak: a brass print head. Tear bar above, sprung platen below, light in the throat.
  fit(head, 'metal', iron, loft([[104, 74, 40, 0, 14], [146, 84, 42, 0, 12], [150, 84, 42, 0, 12], [152, 70, 34, 0, 10]], .42, 'z', 44));
  fit(head, 'metal', brass, loft([[146, 74, 37, 0, 11], [150, 77, 39, 0, 11], [154, 77, 39, 0, 11], [196, 74, 31, 0, 5], [200, 73, 30, 0, 4], [252, 60, 15, 0, -7], [262, 57, 11, 0, -9], [268, 50, 7, 0, -11], [269, 0, 0, 0, -12]], .44, 'z', 56));
  fit(head, 'metal', gilt, bar([0, 50, 158], [0, 34, 200], 16, 8), bar([0, 34, 202], [0, 6, 256], 16, 8));
  fit(head, 'metal', iron, bar([-78, 34, 198], [78, 34, 198], 3.5));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) fit(head, 'rubber', ink, box(4, 20, 7, 1).rotateX(.3).translate(s * 76, 10, 162 + i * 12));
  fit(head, 'metal', steel, box(92, 7, 18, 2).translate(0, -20, 257));
  for (let i = -5; i <= 5; i++) fit(head, 'metal', steel, new CylinderGeometry(0, 4.6, 9, 4).rotateX(PI).translate(i * 8, -26, 262));
  for (const s of [-1, 1]) {
    fit(head, 'metal', steel, turned([[-5, 17], [5, 17], [9, 13], [9, 0]], 6).rotateY(s * PI / 2).translate(s * 79, 0, 142));
    fit(head, 'metal', gilt, bar([s * 90, 44, 96], [s * 88, 4, 138], 7));
  }
  const jaw = pivot(head, 0, -20, 138);
  fit(jaw, 'metal', bronze, loft([[-14, 58, 14, 0, -10], [0, 74, 19, 0, -10], [4, 74, 19, 0, -10], [60, 70, 15, 0, -10], [106, 56, 9, 0, -8], [114, 52, 6, 0, -7], [116, 0, 0, 0, -7]], .44, 'z', 48));
  fit(jaw, 'rubber', ink, box(98, 6, 92, 3).translate(0, 5, 50));
  fit(jaw, 'metal', steel, bar([-46, 8, 88], [46, 8, 88], 6), bar([0, -26, 14], [0, -20, 92], 12, 8));
  for (let i = -2; i <= 2; i++) fit(jaw, Lamp.throat, light, box(13, 5, 44, 2).translate(i * 18, 8, 48));

  // The door side: the reel, its fork, and the web running down to the print head.
  const rig = pivot(head, -6, 0, -10);
  rig.scale.x = -1;
  fit(rig, 'metal', iron, bar([196, 118, -44], [298, 118, -44], 11), bar([206, 34, 78], [288, 34, 78], 9),
    bar([294, 118, -44], [294, 118, -186], 15, 9), bar([294, 118, -182], [120, 128, -182], 15, 9), bar([208, 118, -44], [208, 34, 78], 9, 16));
  fit(rig, 'metal', brass, bar([222, 34, 78], [282, 34, 78], 14), turned([[-6, 24], [6, 24], [11, 18], [11, 0]], 6).rotateY(PI / 2).translate(296, 118, -44));
  fit(rig, 'paint', stock, bar([250, 78, 58], [250, 40, 91], 56, 2.4), bar([246, 21, 84], [74, 4, 118], 2.4, 46));
  fit(rig, 'metal', iron, bar([150, 24, 78], [150, 24, 132], 6), bar([150, 2, 74], [150, 2, 134], 6), box(24, 34, 62, 5).translate(92, 6, 112));
  const reel = pivot(rig, 250, 118, -44);
  const side = (g: BufferGeometry, x = 0) => g.rotateY(PI / 2).translate(x, 0, 0);
  fit(reel, 'paint', stock, side(turned([[-30, 34], [-30, 107], [-28, 109], [28, 109], [30, 107], [30, 34]], 48)));
  for (const r of [54, 68, 82, 96]) fit(reel, 'rubber', TONE.concrete, side(ring(r, .9, 48), 30));
  const holes: [number, number, number][] = [0, 1, 2, 3, 4].map((i) => [76 * cos(TAU * i / 5), 76 * sin(TAU * i / 5), 28]);
  const rim: [number, number][] = Array.from({ length: 48 }, (_, i) => [119 * cos(TAU * i / 48), 119 * sin(TAU * i / 48)]);
  fit(reel, 'metal', brass, side(plate(outline(rim, holes), 6, 1.6), 35), side(plate(outline(rim), 5, 1.4), -34));
  fit(reel, 'paint', red, side(turned([[36, 34], [42, 34], [46, 29], [46, 0]], 32)));
  fit(reel, 'metal', steel, ...bolts(5, 24, 4, 46).map((g) => side(g)), ...bolts(5, 108, 4, 39, .63).map((g) => side(g)));

  // Other side: a pleated receiver that opens like an umbrella.
  const ear = pivot(head);
  ear.scale.x = -1;
  fit(ear, 'metal', iron, side(turned([[-14, 66], [10, 66], [16, 60], [16, 0]], 32).rotateX(PI), 0).translate(-202, 122, -36));
  fit(ear, 'metal', brass, side(ring(58, 5), 0).translate(-218, 122, -36), ...bolts(6, 50, 5, 18).map((g) => side(g).rotateY(PI).translate(-202, 122, -36)));
  const receiver = pivot(ear, -226, 122, -36), dish = pivot(receiver);
  fit(receiver, 'metal', steel, oval(24), bar([0, 0, 0], [0, 0, 34], 11), bar([0, 0, 0], [60, 0, 0], 12));
  const horn = loft([[30, 12], [36, 42], [50, 84], [70, 122], [92, 150], [94, 150], [76, 118], [57, 82], [44, 42], [40, 0]], 1, 'z', 96);
  const hp = horn.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i), y = hp.getY(i), r = sqrt(x * x + y * y) / 150, fold = abs(cos(atan2(y, x) * 5));
    hp.setXYZ(i, x * (1 - .13 * fold * r), y * (1 - .13 * fold * r), hp.getZ(i) + 13 * fold * r * r);
  }
  horn.computeVertexNormals();
  fit(dish, 'paint', red, horn);
  for (let i = 0; i < 10; i++) {
    const a = PI * (i + .5) / 5;
    fit(dish, 'metal', brass, hose(2.6, [20 * cos(a), 20 * sin(a), 38], [84 * cos(a), 84 * sin(a), 59], [151 * cos(a), 151 * sin(a), 94]));
  }
  fit(receiver, 'metal', gilt, bar([0, 0, 30], [0, 0, 96], 4));
  fit(receiver, Lamp.status, light, oval(11, 11, 13).translate(0, 0, 100));

  // Back of the head: service hatch, vents, whip aerial.
  const hatch = pivot(head, 0, 137, -190);
  hatch.rotation.y = PI;
  fit(hatch, 'metal', iron, loft([[-14, 80, 50], [8, 80, 50], [12, 74, 45], [12, 0]], .55, 'z'));
  for (let i = -2; i <= 2; i++) fit(hatch, 'paint', i === 1 ? red : ceramic, box(118, 9, 10, 3).rotateX(.5).translate(0, i * 16, 13));
  fit(hatch, 'metal', brass, ...[[-66, 34], [66, 34], [-66, -34], [66, -34]].map(([x, y]) => bolts(1, 0, 6, 14)[0].translate(x, y, 0)));
  const aerial = pivot(head, -138, 226, -96);
  fit(aerial, 'metal', steel, loft([[-10, 17], [14, 15], [22, 6], [150, 2.6], [152, 0]], 1, 'y', 12));
  fit(aerial, 'metal', copper, coil(6, 2, 30, 6).translate(0, 22, 0));
  fit(aerial, Lamp.beacon, light, oval(8, 11, 8).translate(0, 156, 0));

  // The red crest is a semaphore. It lies back until there is something to raise it for.
  const crest = pivot(head, -28, 240, -30);
  fit(crest, 'metal', brass, bar([-30, 2, 0], [30, 2, 0], 14), box(26, 26, 26, 5).translate(0, 8, 0));
  const vane = (l: number, w: number) => plate(outline([[-w * .42, 0], [w * .42, 0], [w * .56, l * .42], [w * .3, l * .86], [-w * .1, l], [-w * .5, l * .72], [-w * .6, l * .35]], [[0, l * .3, w * .14], [-w * .02, l * .52, w * .12]]), 9, 2.2);
  fit(crest, 'paint', red, vane(172, 62).rotateY(-.5).rotateX(-.62).translate(0, 14, 4));
  fit(crest, 'metal', bronze, vane(136, 46).rotateY(-.5).rotateX(-.95).translate(8, 10, -8));
  fit(crest, 'paint', iron, vane(100, 36).rotateY(-.5).rotateX(-1.26).translate(14, 8, -16));
  fit(crest, Lamp.beacon, light, box(30, 8, 8, 3).translate(0, 24, 14));

  // --- Wings: a forged arm, a ram that really pushes it, and blades that fan from one hub. ----------
  const wings = [-1, 1].map((s) => {
    const base = pivot(chest, s * 188, 34, -14);
    base.scale.x = s;
    fit(base, 'metal', iron, box(40, 74, 66, 9).translate(-20, 0, 0));
    fit(base, 'metal', brass, turned([[-40, 26], [-38, 33], [38, 33], [40, 26], [40, 0]], 28));
    const arm = pivot(base);
    arm.rotation.order = 'YZX';
    fit(arm, 'metal', steel, plate(outline([[-20, -26], [84, -22], [96, 0], [84, 22], [-20, 26], [-32, 0]], [[24, 0, 9], [48, 0, 7]]), 26, 4).translate(0, 0, 22));
    fit(arm, 'paint', s < 0 ? red : ceramic, plate(outline([[-16, -34], [40, -30], [58, 0], [40, 30], [-16, 34], [-34, 14], [-34, -14]]), 14, 4).translate(0, 0, 44));
    fit(arm, 'metal', brass, turned([[48, 17], [54, 17], [58, 12], [58, 0]], 6).translate(-2, 0, 0), turned([[-30, 27], [30, 27], [38, 22], [40, 0]], 28).translate(78, 0, 4));
    fit(arm, 'metal', steel, ...bolts(6, 18, 4, 42).map((g) => g.translate(78, 0, 4)));
    fit(arm, 'metal', gilt, bar([44, -22, 24], [44, -22, 62], 7));
    const blades = (s < 0 ? [236, 230, 212, 186, 154] : [214, 210, 190, 160]).map((length, i) => {
      const blade = pivot(arm, 78, 0, 18 - i * 10);
      const odd = s < 0 ? i === 3 : i === 1;
      fit(blade, 'paint', odd ? (s < 0 ? ceramic : iron) : s < 0 ? red : i === 3 ? ceramicShade : ceramic, feather(length, 62));
      fit(blade, 'metal', brass, bar([18, -4, 5], [length * .46, -4, 5], 9, 5));
      if (s < 0 && i === 0) {
        fit(blade, 'metal', steel, box(22, 70, 13, 2).translate(length * .44, 0, 0), ...[-24, 24].map((y) => bolts(1, 0, 4, 8)[0].translate(length * .44, y, 0)));
      }
      if (!odd && i < 3) fit(blade, 'paint', s < 0 ? ceramic : red, plate(outline([[length * .86, -29], [length * .985, -10], [length - 14, 16], [length * .86, 26]]), 9.4, .6));
      return blade;
    });
    const sleeve = pivot(base, -34, -104, 56), rod = pivot(base);
    fit(base, 'metal', iron, box(26, 26, 40, 5).translate(-40, -104, 44));
    fit(sleeve, 'metal', steel, bar([0, -6, 0], [0, 64, 0], 12));
    fit(sleeve, 'metal', brass, ring(13, 3, 20).rotateX(PI / 2).translate(0, 62, 0), oval(13));
    fit(rod, 'metal', gilt, bar([0, 0, 0], [0, 92, 0], 6), oval(10));
    return { arm, blades, sleeve, rod };
  });

  // --- Tool arm: takes the slip out of the beak and puts it in front of you. ------------------------
  const socket = new Vector3(122, -122, 98), REACH = 152;
  fit(chest, 'metal', brass, oval(27).translate(122, -122, 92));
  fit(chest, 'metal', iron, turned([[-30, 24], [-6, 34], [6, 34], [8, 26]], 24).rotateY(.8).translate(116, -122, 86));
  const upper = pivot(chest), fore = pivot(chest), claws = [-1, 1].map((s) => pivot(fore, s * 9, REACH - 24, 0));
  fit(upper, 'metal', steel, bar([-9, 0, 0], [-9, REACH, 0], 7, 20), bar([9, 0, 0], [9, REACH, 0], 7, 20));
  fit(upper, 'metal', gilt, bar([0, 24, -15], [0, 124, -15], 6));
  fit(upper, 'paint', ceramic, box(29, 58, 27, 5).translate(0, 72, 2));
  fit(fore, 'metal', brass, bar([-17, 0, 0], [17, 0, 0], 16), box(26, 24, 22, 4).translate(0, REACH - 30, 0));
  fit(fore, 'metal', iron, bar([0, 0, 0], [0, REACH - 34, 0], 9));
  fit(fore, 'rubber', red, hose(4, [0, 6, -14], [8, 50, -22], [2, 92, -14], [0, 118, -10]));
  claws.forEach((claw, i) => {
    const s = i * 2 - 1;
    fit(claw, 'metal', steel, plate(outline(([[-4, -6], [10, -4], [24, 20], [20, 46], [4, 60], [2, 52], [9, 38], [9, 20]] as [number, number][])
      .map(([x, y]) => [x * s, y]) as [number, number][]), 15, 2));
    fit(claw, 'rubber', ink, box(6, 14, 17, 2).translate(s * 5, 52, 0));
  });

  // --- Perch, for when there is nobody to work for. In metres from the floor. -------------------------
  const perch = pivot(root), masts = [0, 1, 2].map((i) => {
    const mast = pivot(perch);
    fit(mast, 'metal', [brass, steel, iron][i], bar([0, 0, 0], [0, 1, 0], .013 + i * .006));
    return mast;
  });
  const tee = pivot(perch), foot = pivot(perch);
  fit(tee, 'metal', brass, bar([-.17, 0, 0], [.17, 0, 0], .014), oval(.02).translate(-.17, 0, 0), oval(.02).translate(.17, 0, 0));
  fit(tee, 'rubber', iron, bar([-.12, 0, 0], [-.04, 0, 0], .019), bar([.04, 0, 0], [.12, 0, 0], .019));
  fit(foot, 'metal', bronze, loft([[0, .15], [.008, .15], [.014, .14], [.02, .05], [.05, .032], [.052, 0]], 1, 'y', 40));

  // --- Carrier: the pneumatic canister it is posted in. ----------------------------------------------
  const carrier = pivot(root), lidTop = pivot(carrier), lidLow = pivot(carrier), cage = pivot(carrier);
  const cap: Row[] = [[-30, 0], [-30, 286], [-26, 292], [26, 292], [32, 286], [34, 250], [44, 238], [46, 120], [38, 112], [38, 0]];
  for (const [node, turn] of [[lidTop, 0], [lidLow, PI]] as const) {
    fit(node, 'paint', ceramic, loft(cap, 1, 'y', 64).rotateX(turn));
    for (const y of [-16, 16]) fit(node, 'rubber', y < 0 ? TONE.felt : iron, loft([[y - 9, 288], [y - 8, 304], [y + 8, 304], [y + 9, 288]], 1, 'y', 64).rotateX(turn));
    fit(node, 'metal', brass, ring(238, 6, 64).rotateX(PI / 2).translate(0, 40, 0).rotateX(turn));
    fit(node, Lamp.status, light, ring(270, 6, 64).rotateX(PI / 2).translate(0, turn ? 32 : -32, 0));
    for (let i = 0; i < 4; i++) fit(node, 'metal', steel, box(64, 74, 26, 5).translate(0, -6, 300).rotateY(PI * (i + .5) / 2).rotateX(turn));
  }
  fit(lidTop, 'paint', red, box(130, 14, 40, 5).translate(0, 66, 0), box(16, 40, 34, 4).translate(-52, 50, 0), box(16, 40, 34, 4).translate(52, 50, 0));
  for (let i = 0; i < 4; i++) fit(cage, 'metal', i % 2 ? steel : iron, box(34, 1, 12, .3).translate(0, .5, 290).rotateY(PI * (i + .5) / 2));
  const pane = finish(0xffe9c4, .06, 0, light, .05);
  Object.assign(pane, { transparent: true, opacity: .16, depthWrite: false, side: DoubleSide });
  cage.add(new Mesh(new CylinderGeometry(284, 284, 1, 56, 1, true).translate(0, .5, 0), pane));
  close();

  chest.add(cable);
  const slip = paper();
  chest.add(slip.mesh);
  const voiceGlow = glow(light, 260), slipGlow = glow(amber, 420), draught = glow(light, 1);
  voiceGlow.position.z = 40;
  register.add(voiceGlow);
  chest.add(slipGlow);
  carrier.add(draught);

  // --- Performance. ---------------------------------------------------------------------------------
  const springs = Object.fromEntries(CONTROLS.map((k) => [k, new Spring(0, /lift|fan|crest|dish/.test(k) ? 150 : 115, /lift|crest|dish/.test(k) ? 12 : 13)])) as Record<Control, Spring>;
  const p = {} as Record<Control, number>;
  const yaw = new Follow(0, .1), pitch = new Follow(0, .1), sideways = new Spring(0, 60, 9), onward = new Spring(0, 60, 9);
  const feedTo = new Follow(0, .035), heldTo = new Spring(0, 110, 14), hand = [0, 0, 0].map(() => new Spring(0, 120, 15));
  const warm = new Color(light), yes = new Color(mint), wait = new Color(amber), blend = Array.from({ length: 8 }, () => 0);
  const v3 = () => new Vector3();
  const beakTip = v3(), beakDir = v3(), broad = v3(), goal = v3(), elbow = v3(), aim = v3(), pole = v3(), half = v3(), normal = v3(), wide = v3(), top = v3(), tail3 = v3();
  const hang = [v3(), v3(), v3(), v3()], loop = [v3(), v3(), v3(), v3()], held = [v3(), v3(), v3(), v3()], path = [v3(), v3(), v3(), v3()], wire = [v3(), v3(), v3(), v3()];
  const flat = new Euler();
  let last = '', since = 99, wheel = 0, train = 0;

  function drawPaper(feed: number, broadTo: Vector3, flutter: number) {
    const { along, across, mesh } = slip, at = mesh.geometry.attributes, stride = across + 1;
    for (let i = 0; i <= along; i++) {
      const s = i / along;
      trace(path, s);
      wide.copy(broad).lerp(broadTo, s).addScaledVector(tangent, -wide.dot(tangent)).normalize();
      normal.crossVectors(tangent, wide).negate();
      for (let j = 0; j <= across; j++) {
        const u = j / across, k = i * stride + j, c = (u - .5) * 2;
        const dish = 5 * (c * c - .5) * s + flutter * sin(s * 5 - 2 * flutter) * s;
        at.position.setXYZ(k, spot.x + wide.x * c * SLIP / 2 + normal.x * dish, spot.y + wide.y * c * SLIP / 2 + normal.y * dish, spot.z + wide.z * c * SLIP / 2 + normal.z * dish);
        at.normal.setXYZ(k, normal.x, normal.y, normal.z);
        at.uv.setXY(k, u, feed * (1 - s));
      }
    }
    at.position.needsUpdate = at.normal.needsUpdate = at.uv.needsUpdate = true;
  }
  function drawCable() {
    const at = cable.geometry.attributes, sides = 7;
    for (let i = 0; i <= 22; i++) {
      trace(wire, i / 22);
      wide.set(.3, .2, .9).addScaledVector(tangent, -wide.dot(tangent)).normalize();
      normal.crossVectors(tangent, wide);
      for (let j = 0; j < sides; j++) {
        const a = -TAU * j / 6, x = cos(a), y = sin(a), k = i * sides + j;
        const nx = wide.x * x + normal.x * y, ny = wide.y * x + normal.y * y, nz = wide.z * x + normal.z * y;
        at.position.setXYZ(k, spot.x + 6.5 * nx, spot.y + 6.5 * ny, spot.z + 6.5 * nz);
        at.normal.setXYZ(k, nx, ny, nz);
      }
    }
    at.position.needsUpdate = at.normal.needsUpdate = true;
  }

  return {
    root,
    update(f) {
      const { listening: hear, thinking: think, speaking: talk, approved: ok, 'needs-you': ask, unbound: off, idle } = f.weight;
      const { night, reduced } = f, dt = reduced ? 0 : f.dt, t = reduced ? 0 : f.time;
      if (f.mood !== last) { since = last && dt ? 0 : 99; last = f.mood; } else since = dt ? since + dt : 99;
      const v = reduced ? talk * .6 : f.voice * talk, live = 1 - off;
      const here = clamp(f.presence), tuck = 1 - ease(.5, .84, here), flare = bump(.6, 1.02, here);
      const sx = sideways.to(reduced ? 0 : tanh(f.travel.x * 1.3), dt), sz = onward.to(reduced ? 0 : tanh(f.travel.z * 1.3), dt), speed = min(1, abs(sx) + abs(sz));

      // Anticipation belongs to the moment of change, so it is timed from it.
      const windup = ask * bump(0, .42, since), chatter = ask * ease(.24, .36, since) * (1 - ease(1.0, 1.12, since));
      const crouch = ok * bump(0, .36, since), nudge = ask * (since < 90 ? bump(0, .5, (since + 1) % 3.2) * ease(1.6, 2, since) : 0);
      MOODS.forEach((m, i) => { blend[i] = f.weight[m] * (1 - tuck); });
      blend[7] = tuck;
      for (const k of CONTROLS) {
        let sum = 0;
        for (let i = 0; i < 8; i++) sum += POSE[k][i] * blend[i];
        if (k === 'rise') sum += -64 * crouch - 26 * windup + 74 * ok * bump(.26, .8, since);
        else if (k === 'neck') sum += -70 * crouch + 52 * windup;
        else if (k === 'reach') sum += -52 * windup;
        else if (k === 'nod') sum += -.4 * windup + .3 * crouch;
        else if (k === 'lean') sum += -.36 * windup + .16 * crouch + .07 * nudge;
        else if (k === 'jaw') sum += .4 * crouch * (since > .16 ? -1 : 1);
        else if (k === 'liftL') sum += -.8 * crouch - .5 * windup + (.5 - sum) * flare + .12 * speed;
        else if (k === 'liftR') sum += -.5 * crouch - .5 * windup + (.5 - sum) * flare + .12 * speed;
        else if (k === 'fanL' || k === 'fanR') sum += (1 - sum) * flare + .22 * speed * (1 - talk);
        else if (k === 'sweepL' || k === 'sweepR') sum += (0 - sum) * flare;
        else if (k === 'crest') sum += .4 * flare - .35 * speed - .3 * windup;
        p[k] = springs[k].to(sum, dt);
      }

      // Machine behaviour: stepped, not swayed. Speech pumps the bellows, thought shuttles the tape.
      const bob = sin(2.1 * t) * live, notch = idle * ease(.86, .94, t * .31 % 1) * (1 - ease(.97, 1, t * .31 % 1)), sort = idle * (floor(t * .62) % 3 - 1) * .1;
      const scan = think * sin(t * 1.5), type = chatter * abs(sin(since * 19));
      const x = yaw.to(f.look.yaw * live, dt), y = pitch.to(f.look.pitch * live, dt);
      const conduct = talk * (reduced ? .4 : sin(t * 2.7)), conductB = talk * (reduced ? -.4 : sin(t * 2.7 + 2));

      flight.visible = here > .06;
      const thin = max(.02, ease(.02, .24, here)), big = SCALE * (.8 + .2 * ease(.52, .86, here));
      flight.scale.set(big * thin, big, big * thin);
      const drop = 1 - ease(.02, .44, here);
      flight.position.set(0, HOVER + .001 * (p.rise + 7 * bob + 210 * drop - 34 * flare + 5 * v + 24 * tuck), 0);
      flight.rotation.set(.14 * sz, .28 * x - 5 * drop, -.17 * sx, 'YXZ');
      chest.rotation.set(p.lean + .12 * sz + .012 * bob, p.turn, p.tilt - .05 * sx + .03 * conduct + .014 * bob);

      head.position.set(p.slide - 12 * sx, p.neck + 15 * v + 3 * bob - 7 * type, p.reach - 10 * sz);
      head.rotation.set(.75 * y + p.nod - .15 * v - .05 * type + .04 * scan - .5 * p.lean * live, .72 * x + p.swivel + sort + .07 * scan,
        p.cock + .11 * conductB - .06 * sx + .015 * sin(1.3 * t) * live, 'YXZ');
      aim.set(head.position.x, head.position.y - 76, head.position.z);
      const span = aim.length();
      aim.divideScalar(span);
      neck.quaternion.setFromUnitVectors(UP, aim);
      neck.scale.y = span / 100;
      rods.position.copy(head.position);
      rods.quaternion.copy(neck.quaternion);

      crest.rotation.x = p.crest * .9 + .1 * v + .05 * notch + .05 * bob - .12 * sz + .1 * nudge;
      crest.rotation.z = .16 * sx;
      aerial.rotation.set(-.3 - .7 * off - .9 * tuck - .22 * sz + .05 * type, 0, .34 + .05 * bob + .3 * sx + .05 * conduct);
      jaw.rotation.x = max(0, p.jaw + .36 * v + .1 * type);
      const open = p.dish;
      receiver.position.x = -226 - 46 * open;
      receiver.rotation.set(-.12 - .1 * open, -2.86 + 2.42 * open + .16 * hear * sin(t * .9) - .2 * sx, 0);
      dish.scale.set(.3 + .86 * open, .3 + .86 * open, 1.55 - .55 * open);

      // The slip. It advances a line at a time, and it is torn off, not switched off.
      const lines = since > 90 ? 1 : (floor(ease(.24, 1.04, since) * 7) + ease(.2, .8, ease(.24, 1.04, since) * 7 % 1)) / 7;
      const feed = clamp(feedTo.to((f.mood === 'needs-you' ? max(lines, .14 * (1 - ask)) : f.mood === 'approved' ? max(feedTo.value, ease(0, .2, since)) : max(ask * .9, .52 * think, .14 * idle)) * (1 - tuck), dt));
      const inHand = heldTo.to(ok * (since > .3 ? 1 : 0), dt), up = clamp(inHand);
      const stamp = ok * ease(.2, .3, since), proof = think * ease(.2, .9, think) * ease(.2, .42, feed);
      wheel += dt * (chatter * 9 * (.4 + type) + think * 2.6 * cos(t * 1.5) + (ok && since < .3 ? 8 : 0)) + (dt ? notch * dt * 3 : 0);
      train += dt * live * (.35 + 5 * chatter + 2.2 * think + 2.5 * v);
      reel.rotation.x = -wheel;
      cogA.rotation.z = train;
      cogB.rotation.z = -train * 1.85 + .2;

      head.updateMatrix();
      beakTip.set(0, -25, 252).applyMatrix4(head.matrix);
      beakDir.set(0, -.12, 1).transformDirection(head.matrix);
      broad.set(1, 0, 0).transformDirection(head.matrix);
      const length = max(6, LONG * feed), out = min(length * .6, 74);
      flat.set(chest.rotation.x, 0, 0);
      hang[0].copy(beakTip);
      hang[1].copy(beakTip).addScaledVector(beakDir, out);
      hang[2].copy(beakTip).addScaledVector(beakDir, out * 1.1);
      hang[2].y -= length * .5;
      hang[3].copy(beakTip).addScaledVector(beakDir, out * (.8 + .55 * ask));
      hang[3].y -= length * .96 - out * .4;
      hang[3].x -= (30 * sx + 14 * ask) * feed;
      hang[3].z += sin(p.lean) * length * -.6 * (1 - ask);
      // Reading: a slack loop from the beak to the claw, held up under the loupe.
      const grip = goal.copy(beakTip).addScaledVector(beakDir, 104).addScaledVector(broad, 74 + 12 * scan);
      grip.y += 92 + 9 * scan;
      loop[0].copy(beakTip);
      loop[1].copy(beakTip).addScaledVector(beakDir, 40);
      loop[1].y -= 190;
      loop[2].copy(grip);
      loop[2].y -= 230;
      loop[3].copy(grip);
      // Approved: up beside the head, face out.
      const wave = reduced ? 0 : ok * sin(t * 3.1);
      top.set(296 + 6 * wave, 318, 150);
      tail3.set(272, 318 - LONG * .74, 196);
      held[0].copy(top);
      held[1].copy(top).lerp(tail3, .33).z += 22;
      held[2].copy(top).lerp(tail3, .66).z += 26;
      held[3].copy(tail3);
      for (let i = 0; i < 4; i++) path[i].copy(hang[i]).lerp(loop[i], proof).lerp(held[i], up);
      wide.copy(broad);
      broad.lerp(half.set(.97, .05, -.2), up);
      slip.mesh.visible = feed > .012;
      if (slip.mesh.visible) drawPaper(feed, half.copy(wide).lerp(normal.set(1, 0, 0), .4 * ask).lerp(normal.set(.97, .05, -.2), up), (reduced ? 0 : 3 * sin(t * 2.3)) * (1 - up) + 8 * sx);
      slip.u.seal.value = clamp(ask * 1.6 + ok);
      slip.u.stamp.value = stamp;
      slip.mesh.material.emissive.setHex(0xffffff).lerp(wait, .9 * ask);
      slip.mesh.material.emissiveIntensity = .22 + .34 * night + .5 * ask * (1 - .5 * night);
      slipGlow.position.copy(path[2]).lerp(path[3], .4).z -= 30;
      slipGlow.material.color.copy(wait).lerp(yes, stamp);
      slipGlow.material.opacity = (ask * feed + ok * up) * (.16 + .26 * night);

      // Where the hand goes: stowed at the hip, up to the tape, onto the hem of the slip, or aloft.
      const present = ask * ease(.8, 1.1, since), chat = talk;
      goal.set(196, -196, 116).lerp(normal.set(206 + 14 * conductB, -58 + 34 * conduct + 24 * v, 214), chat);
      goal.lerp(normal.copy(loop[3]), proof);
      goal.lerp(normal.copy(hang[3]).addScaledVector(half, SLIP * .5).addScaledVector(UP, 222), present);
      goal.lerp(normal.copy(path[3]), up);
      goal.set(hand[0].to(goal.x, dt), hand[1].to(goal.y, dt), hand[2].to(goal.z, dt));
      aim.copy(goal).sub(socket);
      const far = min(aim.length(), REACH * 2 - 3), fold = far / 2;
      aim.normalize();
      goal.copy(socket).addScaledVector(aim, far);
      pole.set(.86, -.5, .1).addScaledVector(aim, -pole.dot(aim)).normalize();
      elbow.copy(socket).addScaledVector(aim, fold).addScaledVector(pole, sqrt(max(0, REACH * REACH - fold * fold)));
      upper.position.copy(socket);
      upper.quaternion.setFromUnitVectors(UP, half.copy(elbow).sub(socket).normalize());
      fore.position.copy(elbow);
      fore.quaternion.setFromUnitVectors(UP, half.copy(goal).sub(elbow).normalize());
      const pinch = max(proof, present, up);
      fore.rotateY(PI / 2 * pinch);
      claws.forEach((claw, i) => { claw.rotation.z = (i ? -1 : 1) * (.1 * pinch - .16 * (1 - pinch) - .2 * talk * (.5 + .5 * conduct)); });

      for (let i = 0; i < 2; i++) {
        const { arm, blades, sleeve, rod } = wings[i], s = i * 2 - 1;
        const lift = (i ? p.liftR : p.liftL) + talk * (i ? .46 * conductB : .5 * conduct) + .16 * v - .1 * s * sx + .025 * bob + (i ? 0 : .06 * wave);
        const fan = max(0, i ? p.fanR : p.fanL), sweep = i ? p.sweepR : p.sweepL;
        arm.rotation.set(0, sweep + .3 * sz, lift);
        for (let k = 0; k < blades.length; k++) blades[k].rotation.z = .1 * fan - fan * k * .27 + .03 * fan * sin(t * 4 - k) * (talk + ok + flare);
        // The ram follows the crank on the arm, so the hydraulics are honest.
        half.set(44, -22, 58).applyEuler(arm.rotation);
        aim.copy(half).sub(sleeve.position).normalize();
        sleeve.quaternion.setFromUnitVectors(UP, aim);
        rod.position.copy(half);
        rod.quaternion.setFromUnitVectors(UP, aim.negate());
        const { bell, jet } = bells[i];
        bell.rotation.set(.06 - .5 * sz - .3 * off, 0, s * p.splay + .5 * sx + .05 * conduct);
        bell.position.y = -262 + 60 * tuck + s * 5 * bob;
        jet.material.opacity = live * (.5 + .3 * night + .3 * flare + .2 * crouch) * ease(.4, .6, here);
        jet.scale.setScalar(200 + 60 * flare + 40 * ok * exp(-since));
      }
      tail.rotation.set(.1 * bob + .3 * talk * (v - .3) - .3 * ask + .22 * off - .35 * sz, .3 * sx, 0);

      // Lids are shutters: they carry the expression, the glass carries the attention.
      const wink = reduced ? 0 : max(0, 1 - abs((t + .4) % 4.7 - 2.3) * 11) * live * (1 - hear);
      const joy = ease(.4, .8, ok), focus = reduced ? 0 : .02 * sin(t * 5.3);
      optics.forEach(({ u, top: high, low, halo }, i) => {
        const a = max(0, (i ? p.lidC : p.lidA) * (1 - wink) * (1 - .55 * crouch) * (1 - .3 * windup)), b = max(0, (i ? .5 + .5 * p.lidB : p.lidB) * (1 - .6 * wink));
        high.rotation.set(-1.24 * min(1.04, a), 0, (i ? -1 : 1) * p.brow);
        low.rotation.set(1.24 * min(1.04, b), 0, 0);
        u.gaze.value.set(.24 * x + (i ? 0 : .12) * think, -.22 * y - .1 * think - .05 * ask, 0);
        u.aperture.value = .29 + .09 * hear - .1 * think * (i ? -1 : 1) + .05 * ask + focus * (think + .4 * idle) + .03 * v;
        u.twist.value = u.aperture.value * 5 + .3 * i;
        u.level.value = live * (1 + .35 * night) * ease(.2, .4, here);
        u.joy.value = joy;
        u.tint.value.copy(warm).lerp(wait, ask * .7).lerp(yes, ok);
        halo.material.color.copy(u.tint.value);
        halo.material.opacity = live * min(1, a) * (.03 + .15 * night + .05 * joy);
      });
      slideB.position.z = p.loupe + 8 * scan + 5 * notch;
      filter.rotation.x = -2.05 + 2.05 * clamp(p.filter);

      wire[0].set(-116, 44, -128).applyMatrix4(head.matrix);
      wire[3].set(-112, 74, -96);
      const slack = max(30, 190 - .8 * wire[0].distanceTo(wire[3]));
      wire[1].copy(wire[0]).add(normal.set(-slack * .75 - 16 * sx, -20, -slack * .55 - 12 * bob));
      wire[2].copy(wire[3]).add(normal.set(-slack * .85 - 22 * sx, slack * .15, -slack * .6));
      drawCable();

      // Perch: three telescoping stages down to the floor.
      const stand = ease(.15, .95, off) * ease(.8, 1, here);
      perch.visible = stand > .01;
      const seat = HOVER + .001 * p.rise - 382 * SCALE, tall = seat * stand;
      masts.forEach((mast, i) => { mast.scale.set(1, max(.001, tall / 3 + .012), 1); mast.position.y = seat - tall * (i + 1) / 3; });
      tee.position.y = seat;
      tee.scale.setScalar(max(.001, ease(0, .4, stand)));
      foot.position.y = seat - tall;
      foot.scale.setScalar(max(.001, stand));

      // Arrival: a thread of air, the canister drops and stops, the caps let go, the wings brake.
      const parted = ease(.44, .8, here), gone = ease(.66, .93, here);
      carrier.visible = here > .002 && here < .94;
      carrier.position.y = HOVER + .012 + .001 * 210 * drop;
      carrier.rotation.y = -5 * drop;
      carrier.scale.set(SCALE * thin, SCALE * (1 + .2 * (1 - thin)), SCALE * thin);
      lidTop.position.y = 330 + 190 * parted;
      lidLow.position.y = -330 - 130 * parted;
      lidTop.scale.set(max(.001, 1 - gone), 1 - .6 * gone, max(.001, 1 - gone));
      lidLow.scale.copy(lidTop.scale);
      cage.position.y = lidLow.position.y;
      cage.scale.set(max(.001, 1 - gone), max(.001, 660 * (1 - ease(.44, .72, here))), max(.001, 1 - gone));
      draught.scale.set(700, 900, 1);
      draught.material.opacity = bump(0, .5, here) * .5 + bump(.5, .95, here) * .35;

      const tint = uniforms.lampTint.value.copy(warm).lerp(wait, ask).lerp(yes, ok), lamps = uniforms.lampLevel.value, glowing = 1 + .7 * night;
      lamps[Lamp.status] = live * glowing;
      lamps[Lamp.jet] = live * (1.3 + .5 * night + flare);
      lamps[Lamp.throat] = live * glowing * (.12 + .9 * v + .5 * chatter + .5 * ok);
      lamps[Lamp.beacon] = live * glowing * (.7 + (reduced ? .6 : .6 * sin(t * 5)) * ask + .5 * ok);
      for (let j = 0; j < 4; j++) lamps[Lamp.meter + j] = live * glowing * min(1.4, .1 + 1.3 * clamp(4.4 * v - j + .3 * talk) +
        think * (.5 + .5 * cos(6 * t + j * 1.6)) * .8 + hear * (j === 0 ? .5 : .06) + ok * .8 + ask * .3);
      voiceGlow.material.color.copy(tint);
      voiceGlow.material.opacity = live * (.02 + .08 * night + .5 * v + .14 * ok);
      for (const { jet } of bells) jet.material.color.copy(warm).lerp(yes, ok);
      uniforms.dusk.value = night * (1 - .35 * off);
    },
  };
}
