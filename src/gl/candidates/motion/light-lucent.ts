import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CapsuleGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide,
  Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, SphereGeometry,
  Vector2, Vector3, Vector4, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, glow, Spring, TONE, type Candidate } from '../kit';

/** Lucent: a standing book of red bentwood. Its reading lamp raises a forest from a page of light. */

const { sin, cos, PI, max, min, sqrt, acos, hypot } = Math;
const smooth = MathUtils.smoothstep;
const UP = new Vector3(0, 1, 0);

/** Every surface knows where the two lights are, so the forest warms the wood around it. */
const makeShared = () => ({
  night: { value: 0 },
  clock: { value: 0 },
  tint: { value: new Color(TONE.light) },
  pool: { value: new Vector3() },
  bulb: { value: new Vector3() },
  poolLevel: { value: 1 },
  bulbLevel: { value: 1 },
  vein: { value: 0.5 },
  flow: { value: 0 },
});
type Shared = ReturnType<typeof makeShared>;

type Kind = 'board' | 'ply' | 'leaf' | 'plain' | 'metal';
function surface(kind: Kind, color: number, roughness: number, metalness: number, shine: number, shared: Shared) {
  const material = new MeshStandardMaterial({ color, roughness, metalness });
  if (kind === 'leaf') material.side = DoubleSide;
  const panel = kind === 'board' || kind === 'ply' || kind === 'leaf';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { shine: { value: shine } });
    shader.vertexShader = `
      ${panel ? 'attribute vec4 aPanel; varying vec4 vPanel;' : ''}
      varying vec3 vWorld;
      ` + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      ${panel ? 'vPanel = aPanel;' : ''}`);
    shader.fragmentShader = `
      uniform float night, clock, poolLevel, bulbLevel, vein, flow, shine;
      uniform vec3 tint, pool, bulb;
      varying vec3 vWorld;
      ${panel ? 'varying vec4 vPanel;' : ''}
      float seam = 0.0, strands = 0.0;
      ` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      ${kind === 'board' ? `
        // Lacquer over veneer: long cathedral grain seen through the red.
        vec2 g = vPanel.xy;
        float w = g.x * 34.0 + 1.7 * sin(g.y * 4.1 + g.x * 9.0) + 0.5 * sin(g.y * 13.0 + 2.0);
        float grain = 0.5 + 0.5 * sin(w * 3.1 + 0.8 * sin(w * 1.7));
        float pore = 0.5 + 0.5 * sin(g.x * 1900.0 + 5.0 * sin(g.y * 17.0));
        diffuseColor.rgb *= 0.80 + 0.26 * grain + 0.07 * pore;
        float px = fwidth(vPanel.z);
        seam = smoothstep(0.0022 + px, 0.0008, abs(vPanel.z - 0.017));
        // Combed marbling, the traditional paper inside a fine binding.
        vec2 q = g * vec2(12.0, 7.5);
        q.x += 0.75 * sin(q.y * 1.35 + 0.4) + 0.32 * sin(q.y * 3.2 - q.x * 0.6);
        q.y += 0.95 * sin(q.x * 1.6) + 0.35 * sin(q.x * 3.7 + q.y * 0.8);
        float marble = sin(q.y * 1.35 + 1.2 * sin(q.x * 0.85)) * 1.9 + q.x * 0.55;
        float fw = fwidth(marble);
        float line = abs(fract(marble) - 0.5);
        strands = smoothstep(0.016 + fw * 0.9, 0.0, line) * (1.0 - smoothstep(0.3, 0.8, fw));
        float inside = vPanel.w * smoothstep(0.022, 0.030, vPanel.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.010, 0.014) * (0.8 + 0.5 * fract(marble)), inside * 0.78);
        strands *= inside;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.58, 0.29), max(seam, strands * 0.5));
      ` : ''}
      ${kind === 'ply' ? `
        float layer = vPanel.y * 7.0;
        float pale = step(0.5, fract(layer * 0.5 + 0.25));
        pale = mix(pale, 0.62, smoothstep(0.25, 0.7, fwidth(layer)));
        diffuseColor.rgb = mix(vec3(0.26, 0.035, 0.025), vec3(0.79, 0.55, 0.33), pale);
        diffuseColor.rgb *= 0.86 + 0.14 * sin(vPanel.x * 60.0 + layer);
      ` : ''}
      ${kind === 'leaf' ? `
        float rows = vPanel.y * 27.0;
        float words = step(0.22, fract(sin(floor(vPanel.x * 60.0) * 12.99 + floor(rows) * 78.2) * 43758.5));
        float row = smoothstep(0.16, 0.05, abs(fract(rows) - 0.5));
        strands = row * words * smoothstep(0.028, 0.036, vPanel.z);
        seam = smoothstep(0.005, 0.001, vPanel.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.30, 0.14), strands * 0.42);
      ` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 view = normalize(vViewPosition);
        vec3 r = (vec4(reflect(-view, normal), 0.0) * viewMatrix).xyz;
        vec3 n = (vec4(normal, 0.0) * viewMatrix).xyz;
        float az = atan(r.x, r.z);
        // Two tall arched windows and a warm ceiling, enough of a room for lacquer to hold.
        float arch = 0.62 - 3.2 * (az + 0.95) * (az + 0.95);
        float pane = smoothstep(0.24, 0.17, abs(az + 0.95)) * smoothstep(-0.3, -0.05, r.y) * smoothstep(arch + 0.05, arch - 0.05, r.y);
        float strip = smoothstep(0.10, 0.03, abs(az - 1.2)) * smoothstep(-0.35, 0.0, r.y) * smoothstep(0.8, 0.45, r.y);
        vec3 room = mix(vec3(0.14, 0.08, 0.05), vec3(0.98, 0.84, 0.66), smoothstep(-0.5, 0.8, r.y));
        vec3 sun = mix(vec3(1.0, 0.95, 0.87), vec3(0.42, 0.42, 0.78), night);
        vec3 metal = mix(vec3(1.0), diffuseColor.rgb * 2.1, metalnessFactor);
        float fresnel = 0.25 + 0.75 * pow(1.0 - abs(dot(view, normal)), 4.0);
        totalEmissiveRadiance += shine * metal * (room * mix(0.24, 0.07, night) * (fresnel * 0.34 + metalnessFactor)
          + sun * (pane * 0.42 + strip * 0.34) * mix(1.0, 0.45, night));
        // Light falling from the forest and from the lamp above it.
        vec3 p = pool + vec3(0.0, 0.16, 0.0) - vWorld, b = bulb - vWorld;
        float dp = dot(p, p), db = dot(b, b);
        float lit = poolLevel * (0.25 + 0.75 * max(0.0, dot(n, p) / sqrt(dp))) * 0.017 / (dp + 0.022)
          + bulbLevel * max(0.0, dot(n, b) / sqrt(db)) * 0.012 / (db + 0.012);
        totalEmissiveRadiance += (diffuseColor.rgb + 0.02) * tint * lit * mix(0.8, 1.3, night);
        totalEmissiveRadiance += diffuseColor.rgb * night * 0.10;
        ${kind === 'board' ? `
          float wave = 0.5 + 0.5 * sin(vPanel.y * 9.0 + vPanel.x * 5.0 - flow);
          totalEmissiveRadiance += tint * (seam * (0.42 + 0.5 * vein) + strands * vein * (0.10 + 0.72 * wave * wave * wave));
        ` : ''}
        ${kind === 'leaf' ? `
          float read = smoothstep(0.09, 0.0, abs(fract(vPanel.y * 0.9 + flow * 0.05) - 0.5));
          totalEmissiveRadiance += tint * (seam * (0.35 + 0.4 * vein) + strands * read * vein * 0.9) + diffuseColor.rgb * 0.05;
        ` : ''}
      }`);
  };
  material.customProgramCacheKey = () => 'lucent-' + kind;
  return material;
}

/** A thin bent sheet with rounded corners, a second face and a separate laminated edge. */
interface Sheet {
  side: number; height: number; thickness: number;
  outer: (v: number) => number;
  corners: [bottomInner: number, bottomOuter: number, topInner: number, topOuter: number];
  bend: (u: number, v: number) => number;
  slope?: number; single?: boolean; cols?: number; rows?: number;
}
function sheet(spec: Sheet) {
  const { side, height, thickness, single = false, cols = 20, rows = 54, slope = 0 } = spec;
  const [bi, bo, ti, to] = spec.corners;
  const inset = (d: number, r: number) => d >= r ? 0 : r - sqrt(max(0, r * r - (r - d) * (r - d)));
  const place = (u: number, v: number, out: Vector3) => {
    const y = v * height, w = spec.outer(v);
    const x0 = inset(y, bi) + inset(height - y, ti);
    const x1 = w - inset(y, bo) - inset(height - y, to);
    const x = x0 + (x1 - x0) * u;
    return out.set(side * x, y + slope * (x / w) * v, spec.bend(x / w, v));
  };
  const count = (cols + 1) * (rows + 1), layers = single ? 1 : 2;
  const position = new Float32Array(count * layers * 3), normal = new Float32Array(count * layers * 3);
  const panel = new Float32Array(count * layers * 4), index: number[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), here = new Vector3();
  // Rows gather toward both ends, where the corners turn.
  const row = (i: number) => .5 - .5 * cos(PI * MathUtils.lerp(i / rows, acos(1 - 2 * i / rows) / PI, .35));
  const normals: Vector3[] = [], points: Vector3[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const u = j / cols, v = row(i), k = i * (cols + 1) + j, e = .004;
    place(u, v, here);
    const x = Math.abs(here.x), w = spec.outer(v), y = v * height;
    const at = (dx: number, dy: number, out: Vector3) => {
      const vy = v + dy;
      return out.set(side * (x + dx * w), vy * height + slope * (x / w + dx) * vy, spec.bend(x / w + dx, vy));
    };
    at(e, 0, a).sub(at(-e, 0, c)); at(0, e, b).sub(at(0, -e, c));
    n.crossVectors(a, b).multiplyScalar(side).normalize();
    normals.push(n.clone()); points.push(here.clone());
    // True distance to the rounded outline keeps the inlaid line parallel to it.
    let rim = min(x, w - x, y, height - y);
    for (const [cx, cy, r] of [[bi, bi, bi], [w - bo, bo, bo], [ti, height - ti, ti], [w - to, height - to, to]]) {
      const ox = cx < w / 2 ? cx - x : x - cx, oy = cy < height / 2 ? cy - y : y - cy;
      if (ox > 0 && oy > 0) rim = min(rim, r - hypot(ox, oy));
    }
    for (let l = 0; l < layers; l++) {
      const s = l ? -1 : 1, o = k + l * count;
      here.addScaledVector(n, l ? -thickness : single ? 0 : thickness / 2).toArray(position, o * 3);
      normal.set([n.x * s, n.y * s, n.z * s], o * 3);
      panel.set([x, y, max(0, rim), l ? 0 : 1], o * 4);
      if (i < rows && j < cols) {
        const p = o, q = o + cols + 1;
        if ((side > 0) === (l === 0)) index.push(p, p + 1, q, q, p + 1, q + 1);
        else index.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
  }
  const make = (p: Float32Array, nn: Float32Array, q: Float32Array, id: number[]) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(p, 3));
    geometry.setAttribute('normal', new BufferAttribute(nn, 3));
    geometry.setAttribute('aPanel', new BufferAttribute(q, 4));
    geometry.setIndex(id);
    return geometry;
  };
  const face = make(position, normal, panel, index);
  if (single) return { face, edge: face };
  // Walk the outline once and stand a crowned, laminated strip along it.
  const loop: number[] = [];
  for (let j = 0; j < cols; j++) loop.push(j);
  for (let i = 0; i < rows; i++) loop.push(i * (cols + 1) + cols);
  for (let j = cols; j > 0; j--) loop.push(rows * (cols + 1) + j);
  for (let i = rows; i > 0; i--) loop.push(i * (cols + 1));
  const across = 6, m = loop.length;
  const ep = new Float32Array((m + 1) * (across + 1) * 3), en = new Float32Array(ep.length);
  const eq = new Float32Array((m + 1) * (across + 1) * 4), ei: number[] = [];
  let run = 0;
  for (let i = 0; i <= m; i++) {
    const k = loop[i % m], prev = points[loop[(i + m - 1) % m]], next = points[loop[(i + 1) % m]];
    a.subVectors(next, prev).normalize();
    n.copy(normals[k]);
    b.crossVectors(a, n).multiplyScalar(side).normalize();
    if (i) run += points[k].distanceTo(points[loop[i - 1]]);
    for (let j = 0; j <= across; j++) {
      const s = j / across * 2 - 1, o = i * (across + 1) + j;
      c.copy(points[k]).addScaledVector(n, s * thickness / 2).addScaledVector(b, .0022 * (1 - s * s)).toArray(ep, o * 3);
      c.copy(b).addScaledVector(n, s * .55).normalize().toArray(en, o * 3);
      eq.set([run, j / across, 0, 0], o * 4);
      if (i < m && j < across) {
        const p = o, q = o + across + 1;
        if (side > 0) ei.push(p, q, p + 1, q, q + 1, p + 1); else ei.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
  }
  return { face, edge: make(ep, en, eq, ei) };
}

const lathe = (profile: [number, number][], sides = 36, start = 0, sweep = PI * 2) =>
  new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides, start, sweep);

/** An alphabet no one has to read: a few strokes per letter, chosen by its seed. */
const GLYPH = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float stroke(vec2 p, vec2 a, vec2 b) {
    vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
  }
  float glyph(vec2 p, float id) {
    float a = hash(vec2(id, 1.0)), b = hash(vec2(id, 2.0)), c = hash(vec2(id, 3.0));
    float d = stroke(p, vec2(0.28 + 0.4 * step(0.6, a), 0.12), vec2(0.28 + 0.4 * step(0.6, a), 0.88));
    d = min(d, stroke(p, vec2(0.26, 0.2 + 0.6 * b), vec2(0.74, 0.2 + 0.6 * fract(b * 3.7))));
    vec2 q = p - vec2(0.5, 0.3 + 0.4 * c);
    d = min(d, max(abs(length(q) - 0.2), (c - 0.5) * q.x * 3.0));
    if (a * b > 0.3) d = min(d, length(p - vec2(0.78, 0.84)) - 0.02);
    float w = fwidth(p.y);
    return smoothstep(0.055 + w, 0.055 - w * 0.4, d) * (1.0 - smoothstep(0.35, 0.8, w));
  }`;

/** Premultiplied light. It glows against walnut and still covers a sunlit wall. */
const light = (shared: Shared, uniforms: Record<string, { value: unknown }>, vertexShader: string, fragmentShader: string) =>
  new ShaderMaterial({
    uniforms: { ...shared, ...uniforms }, vertexShader, side: DoubleSide, transparent: true, depthWrite: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    fragmentShader: `uniform float night, clock; uniform vec3 tint;\n${fragmentShader.replace('OUT', `
      gl_FragColor = vec4(ink, 1.0);
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * mix(0.96, 0.80, night));`)}`,
  });

export function create(): Candidate {
  const shared = makeShared();
  const red = surface('board', 0xa30f18, .18, .06, 1, shared);
  const ply = surface('ply', 0xffffff, .5, 0, .35, shared);
  const leaf = surface('leaf', 0xc9ab80, .7, 0, .12, shared);
  const lacquer = surface('plain', 0x74050b, .2, .3, .7, shared);
  const hide = surface('plain', 0x5d0f14, .5, 0, .45, shared);
  const brass = surface('metal', 0xcfae78, .27, .74, 1, shared);
  const rubber = surface('plain', TONE.graphite, .72, 0, .2, shared);
  const walnut = surface('plain', 0x2c1a12, .36, 0, .5, shared);
  const gilt = new MeshBasicMaterial({ color: TONE.light, toneMapped: false });
  const hot = new MeshBasicMaterial({ color: TONE.lightHot, toneMapped: false });

  const root = new Group(), actor = new Group(), body = new Group(), tray = new Group(), leafHinge = new Group(), wood = new Group();
  root.add(actor);
  actor.add(body, wood);
  const put = (parent: Object3D, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // The covers. Each swivels on its own brass pin at the foot of the spine and leans apart above it.
  const BASE = .53;
  const covers = [-1, 1].map((side) => {
    const lean = new Group(), swivel = new Group();
    lean.position.set(side * .048, BASE - .5, -.055);
    lean.add(swivel);
    body.add(lean);
    const bend = (u: number, v: number) => .070 * u * u - .020 * u + .036 * sin(PI * v) - .075 * v * v * v;
    const cover = sheet({ side, height: 1.03, thickness: .017, corners: [.02, .085, .03, .07], slope: .035,
      outer: v => .255 + .085 * v ** .85, bend });
    put(swivel, cover.face, red);
    put(swivel, cover.edge, ply);
    put(swivel, new CylinderGeometry(.0085, .0105, .80, 18), brass, side * -.002, .42, -.018);
    const pages = [0, 1, 2].map((i) => {
      const page = new Group();
      const curl = .008 + .007 * i, tall = .80 - .085 * i;
      const geometry = sheet({ side, height: tall, thickness: 0, single: true, corners: [.006, .03, .006, .02], cols: 14, rows: 36,
        outer: v => .138 - .026 * i + (.030 - .005 * i) * v,
        bend: (u, v) => bend(u * .4, v * tall / 1.03) + curl * sin(PI * MathUtils.clamp(u, 0, 1)) + .006 * v }).face;
      put(page, geometry, leaf);
      page.position.set(0, .035 + .006 * i, .014 + .006 * i);
      swivel.add(page);
      return page;
    });
    return { side, lean, swivel, pages, open: new Spring(.62, 62, 11), tilt: new Follow(.17, .16) };
  });

  // A rounded spine with raised bands, and the turned keel that carries it.
  const spine = lathe([[0, 0], [.04, 0], [.052, .012], [.052, .10], [.048, .3], [.040, .48], [.032, .50], [0, .505]], 32);
  spine.scale(1.05, 1, .82);
  put(body, spine, hide, 0, 0, -.085);
  const bandAt = (y: number) => {
    const r = .0535 - .011 * (y / .5) ** 1.6;
    return lathe([[r - .004, -.009], [r + .002, -.0085], [r + .0055, -.003], [r + .0055, .003], [r + .002, .0085], [r - .004, .009]], 32)
      .scale(1.05, 1, .82).translate(0, y, -.085);
  };
  put(body, mergeGeometries([.055, .155, .255, .355, .455].map(bandAt)), brass);
  put(body, lathe([[0, -.095], [.018, -.093], [.028, -.078], [.032, -.05], [.058, -.03], [.092, -.018], [.099, -.006], [.099, .006],
    [.09, .016], [.06, .024], [0, .026]], 44), brass, 0, 0, -.045);
  put(body, lathe([[.0985, -.0035], [.1015, 0], [.0985, .0035]], 44), gilt, 0, 0, -.045);

  // The reading dish, a dark page of walnut held out in front.
  const RAD = .172;
  body.add(leafHinge);
  leafHinge.add(tray);
  put(tray, lathe([[0, -.018], [.05, -.017], [.12, -.010], [RAD - .008, .001], [RAD - .004, .006], [RAD - .014, .003], [0, .0005]], 64), walnut);
  put(tray, lathe([[RAD - .009, -.001], [RAD, .001], [RAD + .003, .006], [RAD, .0105], [RAD - .005, .009], [RAD - .005, .005]], 72), brass);
  const bracket = new CapsuleGeometry(.009, .2, 6, 14);
  bracket.rotateX(PI / 2).translate(0, -.028, -.12);
  put(tray, bracket, brass);
  put(tray, lathe([[0, -.034], [.026, -.033], [.032, -.026], [.026, -.017], [0, -.014]], 28), brass);

  const words = light(shared, { level: { value: 1 } }, `
    varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  `${GLYPH}
    uniform float level; varying vec2 vP;
    void main() {
      float r = length(vP) / ${RAD.toFixed(3)};
      vec2 p = vec2(vP.x, -vP.y) * vec2(62.0, 40.0);
      float row = floor(p.y); p.x += clock * (0.22 + 0.2 * hash(vec2(row, 9.0)));
      vec2 id = floor(p);
      float mark = glyph(fract(p), hash(id) * 91.0) * step(0.16, hash(id + 4.0));
      float read = 0.35 + 0.65 * smoothstep(2.6, 0.0, abs(p.y + 5.5 * sin(clock * 0.42)));
      float ring = smoothstep(0.018, 0.0, abs(r - 0.93)) + 0.4 * smoothstep(0.012, 0.0, abs(r - 0.86));
      float wash = 0.22 * (1.0 - r * r);
      float a = clamp((mark * read * smoothstep(0.88, 0.78, r) + ring + wash) * level, 0.0, 1.0) * step(r, 0.96);
      vec3 ink = tint * (0.9 + 0.5 * mark); float alpha = a;
      OUT
    }`);
  put(tray, new CylinderGeometry(RAD * .96, RAD * .96, .0004, 64), words, 0, .0075, 0);

  // Two upright lines of text walk around the dish, readable from standing height.
  const script = light(shared, { level: { value: 1 } }, `
    varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  `${GLYPH}
    uniform float level; varying vec2 vUv;
    void main() {
      vec2 p = vec2(vUv.x * 46.0 + clock * 0.5, vUv.y);
      float id = mod(floor(p.x), 46.0);
      float mark = glyph(vec2(fract(p.x), p.y), hash(vec2(id, 5.0)) * 91.0) * step(0.2, hash(vec2(id, 8.0)));
      float alpha = clamp(mark * level, 0.0, 1.0) * (gl_FrontFacing ? 1.0 : 0.35);
      vec3 ink = tint * 1.25;
      OUT
    }`);
  const line = put(tray, new CylinderGeometry(RAD * .97, RAD * .97, .027, 72, 1, true), script, 0, .029, 0);

  // The forest. Three crossed cards per tree open from flat as it stands, exactly like a pop-up book.
  const TREES = 25;
  const cards = [0, 1, 2].map((i) => {
    const card = new PlaneGeometry(1, 1, 2, 5).translate(0, .5, 0);
    card.setAttribute('aFin', new BufferAttribute(new Float32Array(card.attributes.position.count).fill(i), 1));
    return card;
  });
  const cardGeometry = mergeGeometries(cards);
  const spot = new Float32Array(TREES * 4), kindOf = new Float32Array(TREES * 2);
  const noise = (i: number) => (sin(i * 91.7 + 4.1) * 43758.5453 % 1 + 1) % 1;
  for (let i = 0; i < TREES; i++) {
    const r = sqrt((i + .4) / TREES) * .150, a = i * 2.39996 + .5;
    let x = r * sin(a), z = r * cos(a);
    // A clearing opens toward the reader.
    if (z > .02 && Math.abs(x) < .05) x += (x < 0 ? -1 : 1) * .045;
    const tall = .20 + .16 * noise(i) + .10 * (1 - r / .15) - .85 * max(0, z);
    spot.set([x, z, max(.085, tall), noise(i + 60)], i * 4);
    kindOf.set([i === 0 ? 1 : 0, noise(i + 120)], i * 2);
  }
  spot.set([0, .062, .35, .15], 0);
  // Paint from the back of the page to the front.
  const order = Array.from({ length: TREES }, (_, i) => i).sort((a, b) => spot[a * 4 + 1] - spot[b * 4 + 1]);
  const spots = new Float32Array(order.flatMap(i => [...spot.subarray(i * 4, i * 4 + 4)]));
  const kinds = new Float32Array(order.flatMap(i => [...kindOf.subarray(i * 2, i * 2 + 2)]));
  cardGeometry.setAttribute('aSpot', new InstancedBufferAttribute(spots, 4));
  cardGeometry.setAttribute('aKind', new InstancedBufferAttribute(kinds, 2));
  const grow = { value: .7 }, ask = { value: 0 }, bloom = { value: 0 }, breeze = { value: 0 };
  const treeMaterial = light(shared, { grow, ask, bloom, breeze }, `
    attribute float aFin; attribute vec4 aSpot; attribute vec2 aKind;
    uniform float clock, grow, ask, breeze;
    varying vec2 vP; varying float vKind, vGrow, vAsk, vSeed, vFace;
    void main() {
      float g = smoothstep(aKind.y * 0.42, aKind.y * 0.42 + 0.58, grow);
      g = mix(g, aKind.x, ask);
      float a = aFin * 1.0472 * smoothstep(0.1, 0.9, g) + aKind.y * 6.28;
      float h = aSpot.z * g * (1.0 + 0.12 * ask + 0.20 * smoothstep(0.82, 1.0, grow) * (1.0 - ask));
      float w = h * mix(0.60, 0.78, step(0.72, aSpot.w)) * (aSpot.w > 0.52 && aSpot.w < 0.72 ? 0.55 : 1.0);
      vec3 p = vec3(cos(a) * position.x * w, position.y * h, sin(a) * position.x * w);
      float sway = position.y * position.y * h * (0.05 + 0.13 * breeze);
      p.x += sway * sin(clock * 1.3 + aSpot.x * 16.0 + aKind.y * 2.0);
      p.z += sway * 0.6 * cos(clock * 1.1 + aSpot.y * 14.0);
      p.xz += aSpot.xy;
      vP = vec2(position.x * 2.0, position.y); vKind = aSpot.w; vGrow = g; vAsk = aKind.x * ask; vSeed = aKind.y;
      vec4 m = modelViewMatrix * vec4(p, 1.0);
      vFace = abs(dot(normalize(normalMatrix * vec3(-sin(a), 0.0, cos(a))), normalize(m.xyz)));
      gl_Position = projectionMatrix * m;
    }`,
  `uniform float bloom, ask; varying vec2 vP; varying float vKind, vGrow, vAsk, vSeed, vFace;
    void main() {
      float y = vP.y, x = abs(vP.x), edge, vein;
      if (vKind < 0.52) {
        // Tiered spruce with drooping boughs.
        float tier = (y - 0.12) * 5.6, f = fract(tier);
        edge = (y < 0.12 ? 0.05 : (1.06 - y) * (0.98 - 0.52 * f)) - x;
        vein = abs(fract(tier + x * 1.1) - 0.5);
      } else if (vKind < 0.72) {
        // Slim cypress.
        float s = clamp((y - 0.08) / 0.92, 0.0, 1.0);
        edge = (y < 0.08 ? 0.09 : 0.92 * pow(sin(3.1416 * pow(s, 0.62)), 0.8)) - x;
        vein = abs(fract(y * 7.0 - x * 1.4) - 0.5);
      } else {
        // Round-headed broadleaf on a fine trunk.
        vec2 q = vec2(x, (y - 0.66) * 1.55);
        float lobes = 0.50 + 0.035 * sin(atan(q.y, q.x) * 9.0 + vSeed * 6.0);
        edge = max(lobes - length(q), (y < 0.5 ? 0.035 : 0.0) - x);
        vein = abs(fract((y - x * 0.8) * 6.0) - 0.5);
      }
      float turned = smoothstep(0.12, 0.75, vFace);
      float px = fwidth(vP.x) + 0.001;
      if (edge < -px) discard;
      float cover = smoothstep(-px, 0.0, edge);
      float outline = smoothstep(0.022 + px * 1.5, 0.006, edge);
      float ribs = smoothstep(0.09, 0.02, vein) * (1.0 - smoothstep(0.12, 0.35, fwidth(vein)));
      float trunk = smoothstep(0.03 + px, 0.012, x);
      float scan = smoothstep(0.035, 0.0, abs(y - fract(clock * 0.16 + vSeed)));
      float lines = clamp(max(max(outline, ribs * 0.34), trunk * 0.6) * mix(0.25, 1.0, turned) + scan * 0.35, 0.0, 1.0);
      vec3 deep = tint * mix(vec3(0.20, 0.070, 0.022), vec3(0.62, 0.31, 0.12), y * y) * mix(0.7, 1.0, turned);
      vec3 ink = mix(deep, tint * 1.18, lines);
      ink = mix(ink, vec3(1.0, 0.97, 0.88), 0.5 * scan + 0.30 * outline * y);
      ink = mix(ink, tint * 1.3, bloom * step(0.72, vKind) * 0.15);
      float alpha = cover * mix(0.62, 0.97, lines) * mix(0.25, 1.0, turned) * smoothstep(0.02, 0.18, vGrow);
      OUT
    }`);
  const forest = new InstancedMesh(cardGeometry, treeMaterial, TREES);
  const identity = new Matrix4();
  for (let i = 0; i < TREES; i++) forest.setMatrixAt(i, identity);
  forest.frustumCulled = false;
  forest.position.y = .009;
  tray.add(forest);

  // Letters leave the page, climb the beam and become a few birds over the trees.
  const LETTERS = 54;
  const letterGeometry = new PlaneGeometry(1, 1);
  const letterSeed = new Float32Array(LETTERS * 4);
  for (let i = 0; i < LETTERS; i++) letterSeed.set([noise(i + 7), noise(i + 31), noise(i + 77), i < 9 ? 1 : 0], i * 4);
  letterGeometry.setAttribute('aSeed', new InstancedBufferAttribute(letterSeed, 4));
  const speech = { value: 0 }, letterLevel = { value: 1 };
  const letterMaterial = light(shared, { speech, letterLevel }, `
    attribute vec4 aSeed; uniform float clock, speech, letterLevel; varying vec2 vUv; varying float vId, vA, vBird;
    void main() {
      vUv = uv; vId = floor(aSeed.x * 90.0); vBird = aSeed.w;
      float life = fract(clock * (0.045 + 0.03 * aSeed.y) + aSeed.z);
      float a = aSeed.x * 6.283 + clock * 0.22 + life * (2.2 + 2.6 * speech);
      float r = mix(0.05 + 0.115 * aSeed.y, 0.09 + 0.13 * speech, life);
      vec3 c = vec3(r * sin(a), 0.03 + life * (0.50 + 0.12 * speech), r * cos(a));
      float s = 0.013 + 0.007 * speech * sin(3.14 * life);
      vA = smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.7, life) * letterLevel * (0.55 + 0.45 * speech);
      if (vBird > 0.5) {
        a = aSeed.x * 1.6 + clock * 0.42 + floor(aSeed.z * 2.0) * 3.0;
        c = vec3((0.12 + 0.05 * aSeed.y) * sin(a), 0.36 + 0.10 * aSeed.z + 0.012 * sin(clock * 1.1 + aSeed.x * 9.0), (0.10 + 0.04 * aSeed.y) * cos(a));
        s = 0.034; vA = letterLevel;
      }
      vec4 m = modelViewMatrix * vec4(c, 1.0);
      m.xy += position.xy * s;
      gl_Position = projectionMatrix * m;
    }`,
  `${GLYPH}
    varying vec2 vUv; varying float vId, vA, vBird;
    void main() {
      float mark;
      if (vBird > 0.5) {
        vec2 p = vUv * 2.0 - 1.0; float x = abs(p.x);
        float flap = 0.42 * sin(clock * 5.2 + vId);
        float d = abs(p.y - flap * x * 1.3 + 0.38 * x * x) - 0.13 * (1.0 - x);
        mark = smoothstep(0.05, -0.03, d) * step(x, 0.96);
      } else mark = glyph(vUv, vId);
      float alpha = clamp(mark * vA, 0.0, 1.0);
      vec3 ink = mix(tint, vec3(1.0, 0.96, 0.86), 0.45) * 1.15;
      OUT
    }`);
  const letters = new InstancedMesh(letterGeometry, letterMaterial, LETTERS);
  for (let i = 0; i < LETTERS; i++) letters.setMatrixAt(i, identity);
  letters.frustumCulled = false;
  tray.add(letters);

  // The beam is stretched between the lamp and the page every frame.
  const beamFrom = { value: new Vector3() }, beamTo = { value: new Vector3() }, beamLevel = { value: .5 };
  const beamMaterial = new ShaderMaterial({
    uniforms: { ...shared, from: beamFrom, to: beamTo, level: beamLevel },
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: `
      uniform vec3 from, to; varying float vT, vA; varying vec3 vN, vV;
      void main() {
        float t = uv.y; vT = t; vA = uv.x;
        vec3 round = vec3(position.x, 0.0, position.z);
        vec3 p = mix(from + round * vec3(0.055, 0.0, 0.075), to + round * ${(RAD * .94).toFixed(3)}, 1.0 - t);
        vec4 m = modelViewMatrix * vec4(p, 1.0);
        vN = normalMatrix * round; vV = -m.xyz;
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: `
      uniform vec3 tint; uniform float level, clock, night; varying float vT, vA; varying vec3 vN, vV;
      void main() {
        float face = abs(dot(normalize(vN), normalize(vV)));
        float ang = vA * 6.28318;
        float shafts = 0.55 + 0.25 * sin(ang * 9.0 + clock * 0.31) + 0.20 * sin(ang * 23.0 - clock * 0.47);
        float a = face * face * shafts * (0.03 + 0.60 * pow(vT, 1.8));
        gl_FragColor = vec4(tint * a * level * mix(0.52, 0.40, night), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const beam = put(body, new CylinderGeometry(1, 1, 1, 64, 1, true), beamMaterial);
  beam.frustumCulled = false;
  beam.renderOrder = 3;

  // Slim articulated reading arm.
  const knuckleShape = lathe([[0, -.024], [.010, -.024], [.013, -.019], [.021, -.017], [.024, -.012], [.024, .012], [.021, .017], [.013, .019], [.010, .024], [0, .024]], 28);
  knuckleShape.rotateZ(PI / 2);
  const rod = lathe([[0, -.5], [.013, -.5], [.013, -.44], [.0075, -.41], [.0085, 0], [.0075, .41], [.013, .44], [.013, .5], [0, .5]], 18);
  const lower = put(body, rod, brass), upper = put(body, rod, brass);
  const shoulder = put(body, knuckleShape, brass), elbowPin = put(body, knuckleShape, brass);

  // Its head is a little open book laid face down, with the lamp along the fold.
  const head = new Group();
  body.add(head);
  head.scale.setScalar(1.22);
  put(head, knuckleShape, brass);
  const LONG = .205;
  const ridge = new CapsuleGeometry(.0085, LONG - .012, 6, 16).rotateX(PI / 2).translate(0, .003, .10);
  put(head, ridge, brass);
  const roof = [-1, 1].map((side) => {
    const flap = new Group();
    head.add(flap);
    const arch = (u: number) => .020 * u * u - .020 * sin(PI * min(1, u)) * .7;
    const shell = sheet({ side, height: LONG, thickness: .0085, corners: [.008, .022, .008, .026], cols: 14, rows: 26,
      outer: v => .132 + .012 * v, bend: arch });
    for (const g of [shell.face, shell.edge]) g.rotateX(PI / 2);
    put(flap, shell.face, lacquer);
    put(flap, shell.edge, ply);
    const block = sheet({ side, height: LONG - .018, thickness: .011, corners: [.004, .014, .004, .018], cols: 12, rows: 22,
      outer: v => .118 + .011 * v, bend: u => arch(u) + .0098 });
    for (const g of [block.face, block.edge]) g.rotateX(PI / 2).translate(0, 0, .009);
    return { side, flap, block, spring: new Spring(.5, 90, 9) };
  });
  const paper = new MeshStandardMaterial({ color: 0xf6e8cf, roughness: .6, emissive: TONE.light, emissiveIntensity: .8 });
  paper.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec4 aPanel; varying vec4 vPanel;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPanel = aPanel;');
    shader.fragmentShader = 'varying vec4 vPanel;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 0.38 + 1.5 * exp(-vPanel.x * 19.0);');
  };
  for (const r of roof) { put(r.flap, r.block.face, paper); put(r.flap, r.block.edge, paper); }
  put(head, mergeGeometries([
    new CapsuleGeometry(.0105, LONG - .05, 8, 18).rotateX(PI / 2).translate(0, -.019, .10),
    new SphereGeometry(.0185, 26, 18).translate(0, -.026, LONG - .026),
  ]), hot);
  const halo = glow(TONE.light, .23, .5);
  halo.position.set(0, -.03, LONG - .01);
  head.add(halo);
  const poolGlow = glow(TONE.light, .74, .3);
  poolGlow.position.y = .14;
  tray.add(poolGlow);

  // Three legs on casters. Knees bend whenever the book shifts its weight.
  const thighShape = lathe([[0, -.5], [.021, -.5], [.024, -.43], [.016, -.34], [.019, .1], [.024, .38], [.025, .46], [.020, .5], [0, .5]], 22);
  const shinShape = lathe([[0, -.5], [.014, -.5], [.016, -.42], [.0155, -.3], [.026, .14], [.024, .36], [.016, .47], [0, .5]], 22);
  const wheelRim = lathe([[.030, -.017], [.044, -.018], [.050, -.012], [.052, 0], [.050, .012], [.044, .018], [.030, .017]], 44).rotateZ(PI / 2);
  const spokes: BufferGeometry[] = [
    lathe([[0, -.022], [.009, -.022], [.012, -.017], [.012, .017], [.009, .022], [0, .022]], 22).rotateZ(PI / 2),
    lathe([[.0285, -.014], [.034, -.0185], [.034, .0185], [.0285, .014], [.0285, -.014]], 40).rotateZ(PI / 2),
  ];
  for (let i = 0; i < 5; i++) spokes.push(new CylinderGeometry(.0032, .0045, .022, 10).translate(0, .020, 0).rotateX(i * PI * .4));
  const hubShape = mergeGeometries(spokes.map(g => g.index ? g.toNonIndexed() : g));
  const guard = lathe([[.057, -.021], [.0605, -.021], [.064, -.012], [.0655, 0], [.064, .012], [.0605, .021], [.057, .021], [.060, .010], [.0612, 0], [.060, -.010], [.057, -.021]], 26, -1.25, 2.5)
    .rotateZ(PI / 2).rotateX(-PI / 2);
  const stemShape = mergeGeometries([
    new CylinderGeometry(.0085, .011, .05, 18).translate(0, .088, 0).toNonIndexed(),
    new CapsuleGeometry(.0042, .068, 5, 10).translate(.0255, .034, 0).toNonIndexed(),
    new CapsuleGeometry(.0042, .068, 5, 10).translate(-.0255, .034, 0).toNonIndexed(),
    new CylinderGeometry(.0042, .0042, .060, 12).rotateZ(PI / 2).toNonIndexed(),
    new CapsuleGeometry(.0045, .047, 5, 10).rotateZ(PI / 2).translate(0, .068, 0).toNonIndexed(),
  ]);
  const legs = [
    { hip: new Vector3(-.078, -.004, -.02), foot: new Vector3(-.30, 0, .19), pole: new Vector3(-.8, .5, .35), yaw: -.3 },
    { hip: new Vector3(.078, -.004, -.02), foot: new Vector3(.30, 0, .19), pole: new Vector3(.8, .5, .35), yaw: .3 },
    { hip: new Vector3(0, -.004, -.125), foot: new Vector3(0, 0, -.35), pole: new Vector3(0, .5, -1), yaw: 0 },
  ].map((leg) => {
    const caster = new Group(), wheel = new Group();
    wood.add(caster);
    caster.add(wheel);
    wheel.position.y = .052;
    put(wheel, wheelRim, rubber);
    put(wheel, hubShape, brass);
    put(caster, guard, lacquer, 0, .052, 0);
    put(caster, stemShape, brass, 0, .052, 0);
    return { ...leg, caster, wheel, thigh: put(wood, thighShape, lacquer), shin: put(wood, shinShape, brass),
      knee: put(wood, knuckleShape, brass), joint: put(wood, knuckleShape, brass), heading: new Follow(leg.yaw, .14) };
  });

  const poolSpot = new Object3D(), bulbSpot = new Object3D();
  tray.add(poolSpot);
  bulbSpot.position.set(0, -.03, .12);
  head.add(bulbSpot);
  const locate = () => {
    shared.pool.value.setFromMatrixPosition(poolSpot.matrixWorld);
    shared.bulb.value.setFromMatrixPosition(bulbSpot.matrixWorld);
  };
  root.traverse((node) => { if (node instanceof Mesh && node.material instanceof MeshStandardMaterial) node.onBeforeRender = locate; });

  // Joint solving, with every vector reused.
  const dir = new Vector3(), chord = new Vector3(), poleDir = new Vector3();
  const stretch = (mesh: Mesh, a: Vector3, b: Vector3) => {
    dir.subVectors(b, a);
    const length = dir.length() || 1;
    mesh.position.addVectors(a, b).multiplyScalar(.5);
    mesh.quaternion.setFromUnitVectors(UP, dir.divideScalar(length));
    mesh.scale.y = length;
  };
  const joint = (start: Vector3, end: Vector3, l1: number, l2: number, pole: Vector3, out: Vector3) => {
    chord.subVectors(end, start);
    const d = MathUtils.clamp(chord.length(), Math.abs(l1 - l2) + .001, l1 + l2 - .001);
    chord.normalize();
    end.copy(start).addScaledVector(chord, d);
    const a = acos(MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    poleDir.copy(pole).addScaledVector(chord, -pole.dot(chord)).normalize();
    out.copy(start).addScaledVector(chord, l1 * cos(a)).addScaledVector(poleDir, l1 * sin(a));
  };
  const hip = new Vector3(), ankle = new Vector3(), knee = new Vector3();
  const armBase = new Vector3(0, .49, -.085), reach = new Vector3(), elbow = new Vector3(), armPole = new Vector3(0, .25, -1);
  const warm = new Color(TONE.light), amber = new Color(0xffa62e), mint = new Color(TONE.mint);
  const gaze = new Vector4();
  const growth = new Follow(.72, .28), headY = new Follow(1.57, .17), headZ = new Follow(.085, .17), nod = new Follow(.2, .13);
  const turn = new Follow(0, .13), roll = new Follow(0, .16), drift = new Follow(0, .15), bodyTurn = new Follow(0, .2);
  let rolled = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, t = live ? f.time : 1.4, dt = live ? f.dt : 0;
    const beat = live ? f.beat : 0, voice = live ? f.voice : .45 * w.speaking;
    const away = w.unbound, wait = w['needs-you'], yes = w.approved;
    root.visible = f.presence > .001;
    // It arrives as a shut book, plants its casters and opens.
    const stand = smooth(f.presence, 0, .42), unfold = smooth(f.presence, .34, 1);
    const shut = max(away, 1 - unfold), awake = 1 - shut;
    actor.scale.setScalar(max(.0001, stand));
    actor.position.z = -.12 * (1 - stand);

    // While idle it reads for a while, then lifts its lamp to see who is there.
    const cycle = t % 12.5;
    const glance = live ? smooth(cycle, 7.6, 8.5) * (1 - smooth(cycle, 10.3, 11.3)) : 0;
    const meet = min(1, w.listening + .8 * w.speaking + .75 * wait + .55 * yes + w.idle * glance);
    const reading = (w.idle * (1 - glance) + w.thinking) * awake;
    const breath = sin(t * 1.25);

    const pace = live ? drift.to(f.travel.x, dt) : 0;
    const speed = live ? hypot(f.travel.x, f.travel.z) : 0;
    rolled += (speed * dt) / .052;
    const going = min(1, speed * 2.2);

    const facing = bodyTurn.to(f.look.yaw * (.42 * w.listening + .26 * w.speaking + .2 * wait) + .05 * sin(t * .37) * w.idle, dt);
    actor.rotation.y = facing + .45 * (1 - stand);
    const crouch = .020 * w.thinking + .034 * shut + .020 * beat * yes - .006 * w.listening;
    body.position.set(.008 * sin(t * .52) * awake - .02 * pace, .5 - crouch + .0035 * breath, .012 * w.listening + .012 * wait);
    body.rotation.set(.018 * w.listening + .015 * w.thinking - .02 * shut + .03 * beat * yes, 0,
      .010 * sin(t * .52) * awake + .022 * wait - .055 * MathUtils.clamp(pace, -1, 1));

    // Covers: wide to think, cupped to hear, one held open to ask, one soft clap to agree.
    for (const c of covers) {
      const offered = wait * (c.side > 0 ? -.20 : .16);
      const wave = .035 * sin(t * .83 + (c.side > 0 ? 0 : 1.1)) * awake;
      const target = .60 + wave + .27 * w.listening - .15 * w.thinking + offered + .05 * w.speaking * sin(t * 2.1 + c.side) - .07 * voice
        + .34 * beat * yes - .08 * yes + .12 * going + .03 * beat;
      const open = c.open.to(MathUtils.lerp(target, 1.40, shut), dt);
      c.swivel.rotation.y = -c.side * MathUtils.clamp(open, .34, 1.47);
      const lean = c.tilt.to(MathUtils.lerp(.170 + .012 * sin(t * .83 + .6) - .035 * w.listening + .012 * w.thinking - .02 * beat * yes, -.004, shut), dt);
      c.lean.rotation.z = -c.side * lean;
      c.lean.rotation.x = .035 * w.listening - .02 * w.thinking;
      c.pages.forEach((page, i) => {
        const flutter = (.030 + .05 * voice + .06 * going) * sin(t * (1.0 + .23 * i) - i * .95 + c.side * .6) * awake;
        page.rotation.y = -c.side * MathUtils.lerp(.075 + .10 * i + flutter + .05 * w.listening * i - .02 * w.thinking * i, .035 + .03 * i, shut);
      });
    }

    // The page and what grows on it.
    const wanted = (w.idle * (.70 - .22 * glance + .07 * sin(t * .5)) + .36 * w.listening + w.thinking + .74 * w.speaking + .8 * wait + yes) * awake;
    grow.value = growth.to(wanted, dt);
    ask.value = smooth(wait, .15, .95) * awake;
    bloom.value = yes;
    breeze.value = .25 + voice + going + beat * yes;
    leafHinge.position.set(0, .118 - .012 * w.thinking - .075 * shut, .062 + .045 * wait - .015 * w.listening);
    leafHinge.rotation.x = MathUtils.lerp(.10 + .05 * wait + .03 * meet, 1.44, shut);
    tray.position.set(0, .028, .185);
    line.rotation.y = -t * .10;
    line.position.y = .029 + .012 * w.listening * (1 + sin(t * 2.2)) + .02 * voice;
    speech.value = w.speaking;
    letterLevel.value = awake * (1 - .85 * wait) * (.4 + .6 * smooth(grow.value, .3, .8));
    const lit = awake * (.75 + .25 * grow.value) * (1 + .3 * beat);
    words.uniforms.level.value = lit;
    script.uniforms.level.value = lit * (.85 + .4 * voice);
    poolGlow.material.opacity = (.05 + .07 * grow.value + .08 * voice) * awake * MathUtils.lerp(1, .82, f.night);

    // The lamp reads along each line. Lifting it turns the light toward a visitor.
    const scan = live ? sin(t * .84) : .2;
    gaze.set(
      MathUtils.lerp(.17 * scan * reading, f.look.yaw * .72, meet) * awake,
      .13 * w.idle * (1 - glance) + .24 * w.thinking - .30 * w.listening - .20 * w.speaking - .20 * wait - .12 * yes - .24 * w.idle * glance
        + f.look.pitch * .5 * meet + .09 * voice + .30 * beat * yes + .07 * shut,
      -.13 * w.listening + .20 * wait + .03 * sin(t * .6) * awake, 0);
    reach.set(.018 * scan * reading, headY.to(1.575 - .055 * w.thinking + .040 * w.listening + .015 * w.speaking - .035 * beat * yes + .062 * shut + .006 * breath, dt) - .5,
      headZ.to(.095 + .015 * w.thinking + .035 * w.listening + .03 * wait - .065 * shut, dt));
    joint(armBase, reach, .385, .385, armPole, elbow);
    stretch(lower, armBase, elbow);
    stretch(upper, elbow, reach);
    shoulder.position.copy(armBase);
    elbowPin.position.copy(elbow);
    head.position.copy(reach);
    head.rotation.set(nod.to(gaze.y, dt), turn.to(gaze.x, dt), roll.to(gaze.z, dt), 'YXZ');
    for (const r of roof) {
      const droop = r.spring.to(.50 + .025 * sin(t * 1.25 + .4) - .20 * w.listening + .06 * w.thinking - .13 * voice
        - .14 * wait * (r.side > 0 ? 1 : .2) - .26 * beat + .50 * shut, dt);
      r.flap.rotation.z = -r.side * droop;
    }
    const lampLevel = MathUtils.lerp(.16, 1, awake) * (1 + .35 * voice);
    halo.material.opacity = (.42 + .3 * meet) * lampLevel;
    paper.emissiveIntensity = (.62 + .35 * meet) * lampLevel;
    hot.color.setHex(TONE.lightHot).multiplyScalar(MathUtils.lerp(.35, 1, awake));

    // Everything projected changes together, and no state relies on the colour alone.
    shared.tint.value.copy(warm).lerp(amber, wait).lerp(mint, yes);
    gilt.color.copy(shared.tint.value);
    halo.material.color.copy(warm).lerp(shared.tint.value, .6);
    poolGlow.material.color.copy(shared.tint.value);
    paper.emissive.copy(halo.material.color);
    shared.clock.value = t;
    shared.night.value = f.night;
    shared.poolLevel.value = lit * (.9 + .5 * voice);
    shared.bulbLevel.value = lampLevel;
    shared.vein.value = (.34 + .42 * w.listening + .5 * voice + .22 * w.thinking + .5 * yes + .1 * wait) * MathUtils.lerp(.12, 1, awake);
    // Listening draws light down toward the page. Speaking sends it back up.
    shared.flow.value = t * (w.listening > .5 ? -2.4 : 1.7);

    body.updateMatrix();
    head.updateMatrix();
    leafHinge.updateMatrix();
    tray.updateMatrix();
    beamFrom.value.set(0, -.035, .115).applyMatrix4(head.matrix);
    beamTo.value.set(0, .012, 0).applyMatrix4(tray.matrix).applyMatrix4(leafHinge.matrix);
    beamLevel.value = awake * (.42 + .58 * max(reading, .55 * wait)) * (1 + .3 * voice);

    const heading = going > .02 ? Math.atan2(f.travel.x, f.travel.z) : 0;
    legs.forEach((leg, i) => {
      const settle = .012 * sin(t * .52 + i * 2.1) * awake;
      ankle.copy(leg.foot).multiplyScalar(1 - .20 * shut + .04 * w.thinking);
      ankle.z += settle * .5;
      const quarter = Math.abs(heading) > PI / 2 ? heading - Math.sign(heading) * PI : heading;
      leg.caster.position.copy(ankle);
      leg.caster.rotation.y = leg.heading.to(MathUtils.lerp(leg.yaw + settle * 5, quarter, going), dt);
      leg.wheel.rotation.x = rolled * (Math.abs(heading) > PI / 2 ? -1 : 1) + settle * 9;
      ankle.y = .165;
      hip.copy(leg.hip).applyMatrix4(body.matrix);
      joint(hip, ankle, .225, .255, leg.pole, knee);
      stretch(leg.thigh, knee, hip);
      stretch(leg.shin, ankle, knee);
      leg.joint.position.copy(hip);
      leg.knee.position.copy(knee);
      leg.joint.rotation.y = leg.knee.rotation.y = leg.yaw * 1.6;
    });
  } };
}
