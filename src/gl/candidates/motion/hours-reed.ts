import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Group,
  LatheGeometry, MathUtils, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry,
  Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Shade, Skin, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import { light } from './instrument';
import { projection } from './projection';
import { exposure } from './radiance';
import { sculpt } from './sculpt';

/**
 * Reed: a fluted brass host in a pleated moss coat. The survey dial on her right shoulder is
 * the instrument. A pinprick on its lower rim throws a fan of light to the floor, and the loop
 * it draws there is the same journey the glint makes around the arch engraved on the dial.
 *
 * She faces +Z. Her right, with the dial, is -X.
 */

const MOSS = 0x7c7a48, MOSS_DEEP = 0x35361f, BRASS = 0xc9954c, GILT = 0xe6b465, JOINT = 0x5d4326;
const { smoothstep: ease, lerp, damp, clamp } = MathUtils;
const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
type Vec = [number, number, number];

// ── Surfaces ───────────────────────────────────────────────────────────────

/** A sheet of quads. A loop shares its normals across the seam but keeps its own uv there. */
function sheet(cols: number, rows: number, draw: (u: number, v: number, p: Vector3) => void, loop = false,
  groove: (u: number, v: number) => [number, number] = () => [0, 0]) {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const p = v3();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    draw(i / cols, j / rows, p);
    pos.push(p.x, p.y, p.z);
    uv.push(...groove(i / cols, j / rows));
    if (i === cols || j === rows) continue;
    const k = j * (cols + 1) + i;
    index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (loop) {
    const n = g.getAttribute('normal'), a = v3(), b = v3();
    for (let j = 0; j <= rows; j++) {
      const k = j * (cols + 1);
      a.fromBufferAttribute(n, k).add(b.fromBufferAttribute(n, k + cols)).normalize();
      n.setXYZ(k, a.x, a.y, a.z);
      n.setXYZ(k + cols, a.x, a.y, a.z);
    }
  }
  return g;
}

/** height, half width, half depth, centre z, centre x. Heights ascend. */
type Row = [y: number, w: number, d: number, z?: number, x?: number];
function section(rows: Row[], v: number, out: number[]) {
  const last = rows.length - 1, f = v * last, i = Math.min(last - 1, Math.floor(f)), k = f - i;
  for (let n = 0; n < 5; n++) {
    const a = rows[Math.max(0, i - 1)][n] ?? 0, b = rows[i][n] ?? 0;
    const c = rows[i + 1][n] ?? 0, d = rows[Math.min(last, i + 2)][n] ?? 0;
    out[n] = b + .5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
  }
  return out;
}
function loft(rows: Row[], cols = 24, detail = 3, flutes = 0, depth = 1) {
  const s: number[] = [];
  return sheet(cols, (rows.length - 1) * detail, (u, v, p) => {
    section(rows, v, s);
    const a = u * 2 * pi;
    p.set(s[4] + sin(a) * Math.max(0, s[1]), s[0], s[3] + cos(a) * Math.max(0, s[2]));
  }, true, (u, v) => [u * flutes, flutes ? depth * ease(v, .06, .2) * (1 - ease(v, .8, .94)) : 0]);
}

/** A swept strip with an elliptical section: hair, piping, wire and relief. */
function lock(points: Vec[], width: number, depth = width, taper = .5, face: Vec = [0, 0, 1], strands = 0,
  steps = points.length * 5, sides = strands ? 10 : 6) {
  const path = new CatmullRomCurve3(points.map(p => v3(...p))).getPoints(steps);
  const t = v3(), across = v3(), n = v3(...face), c = v3();
  let w = 0, d = 0;
  return sheet(sides, steps, (u, v, p) => {
    if (u === 0) {
      const j = Math.round(v * steps);
      c.copy(path[j]);
      t.subVectors(path[Math.min(steps, j + 1)], path[Math.max(0, j - 1)]).normalize();
      across.crossVectors(n, t);
      if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
      across.normalize();
      n.crossVectors(t, across).normalize();
      const r = taper ? .02 + .98 * Math.max(0, sin(pi * v)) ** taper : 1;
      w = r * width; d = r * depth;
    }
    const a = 2 * pi * u;
    p.copy(c).addScaledVector(across, cos(a) * w).addScaledVector(n, sin(a) * d);
  }, true, u => [u * strands, strands ? 1 : 0]);
}

function ball(x: number, y: number, z: number, rx: number, ry = rx, rz = rx, w = 14, h = 10) {
  const g = new SphereGeometry(1, w, h);
  g.scale(rx, ry, rz).translate(x, y, z);
  return plain(g);
}
/** Three's own solids carry texture coordinates. Here uv means groove and depth. */
function plain(g: BufferGeometry) {
  const uv = g.getAttribute('uv') as BufferAttribute;
  (uv.array as Float32Array).fill(0);
  return g;
}
/** A turned part about X, for hinges at the knee, elbow and ankle. */
function hub(x: number, y: number, z: number, radius: number, half: number) {
  const profile = [[0, -half * 1.05], [radius * .3, -half * 1.05], [radius * .36, -half * .86], [radius * .7, -half * .86],
    [radius * .78, -half], [radius * .93, -half], [radius, -half * .82], [radius, half * .82], [radius * .93, half],
    [radius * .78, half], [radius * .7, half * .86], [radius * .36, half * .86], [radius * .3, half * 1.05], [0, half * 1.05]];
  const g = new LatheGeometry(profile.map(([a, b]) => new Vector2(a, b)), 22);
  return plain(g.rotateZ(-pi / 2).translate(x, y, z));
}

// ── The coat ───────────────────────────────────────────────────────────────

const HEM = .485;
const TRUNK: Row[] = [
  [HEM, .278, .232, -.014], [.6, .254, .21, -.012], [.72, .225, .183, -.008], [.84, .195, .155, -.003],
  [.95, .165, .131, 0], [1.05, .135, .108, .003], [1.13, .133, .107, .006], [1.22, .146, .12, .011],
  [1.3, .16, .123, .008], [1.36, .168, .11, -.001], [1.404, .157, .09, -.011], [1.44, .108, .077, -.017],
  [1.468, .074, .067, -.017],
];
const trunkAt: number[] = [];
function trunk(y: number) {
  let i = 0;
  while (i < TRUNK.length - 2 && y > TRUNK[i + 1][0]) i++;
  const k = limit((y - TRUNK[i][0]) / (TRUNK[i + 1][0] - TRUNK[i][0]));
  return section(TRUNK, (i + k) / (TRUNK.length - 1), trunkAt);
}
/** The wrap runs straight up from the hem, then breaks across the chest to her right collarbone. */
const wrapEdge = (y: number) => .2 - .62 * ease(y, 1.13, 1.44);
function onCoat(a: number, y: number, off: number, p: Vector3) {
  const s = trunk(y);
  const drop = ease(1.03 - y, 0, .5);
  // Knife pleats. A plain panel at the front, then a slow rise and a sharp return.
  const angle = Math.atan2(sin(a), cos(a));
  const q = (angle / (2 * pi)) * 26, f = q - Math.floor(q);
  const knife = f < .8 ? f / .8 : (1 - f) / .2;
  const clear = ease(Math.abs(angle - .02), .36, .62);
  let r = off + .034 * drop ** .8 * (knife - .45) * clear;
  // The upper leaf of the wrap stands proud of the one below it.
  r += .0065 * ease(wrapEdge(y) - angle, -.015, .02) * ease(angle, -.75, -.3);
  const sx = sin(a), cz = cos(a);
  p.set(Math.sign(sx) * Math.abs(sx) ** .94 * (s[1] + r), y, s[3] + Math.sign(cz) * Math.abs(cz) ** .94 * (s[2] + r));
}

// ── Light ──────────────────────────────────────────────────────────────────

interface Trail { head: { value: number }; level: { value: number }; tint: { value: Color } }
/** A flat ribbon that is drawn from its foot to `head`, hottest where it is being drawn. */
function ribbon(points: [number, number][], width: number, trail: Trail, tension = .5) {
  const path = new CatmullRomCurve3(points.map(([x, y]) => v3(x, y)), false, 'catmullrom', tension).getSpacedPoints(points.length * 8);
  const last = path.length - 1, t = v3();
  const g = sheet(1, last, (u, v, p) => {
    const j = Math.round(v * last);
    t.subVectors(path[Math.min(last, j + 1)], path[Math.max(0, j - 1)]).normalize();
    p.set(path[j].x - t.y * (.5 - u) * width, path[j].y + t.x * (.5 - u) * width, 0);
  }, false, (u, v) => [u, v]);
  const mesh = new Mesh(g, new ShaderMaterial({
    uniforms: { ...trail }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `
      varying vec2 q; uniform float head, level; uniform vec3 tint;
      void main(){
        if (q.y > head) discard;
        float x = abs(q.x-.5)*2.;
        float line = exp(-x*x*22.) + .24*exp(-x*x*3.2)*(1.-x);
        float hot = exp(-(head-q.y)*13.);
        gl_FragColor = vec4(mix(tint, vec3(1.,.95,.84), .3*line+.45*hot)*line*(.72+1.1*hot)*level, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = 3;
  return { mesh, path };
}

/** The point at a fraction of an evenly spaced path, without allocating. */
function along(path: Vector3[], t: number, out: Vector3) {
  const f = limit(t) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(f));
  return out.lerpVectors(path[i], path[i + 1], f - i);
}

// ── Poses ──────────────────────────────────────────────────────────────────

/** Wrist, direction of the fingers, direction the palm faces, and the curl of the fingers. */
interface Hand { at: Vec; point: Vec; palm: Vec; curl: number }
interface Pose { right: Hand; left: Hand; turn: number; pitch: number; roll: number; nod: number; tilt: number; gaze: number }
const hangRight: Hand = { at: [-.258, .872, .035], point: [-.04, -1, .12], palm: [1, 0, -.15], curl: .42 };
const hangLeft: Hand = { at: [.258, .872, .035], point: [.04, -1, .12], palm: [-1, 0, -.15], curl: .42 };
const POSES: Record<Mood, Pose> = {
  // One low, open hand toward the route. She looks back over the dial.
  idle: { right: { at: [-.385, .985, .09], point: [-.72, -.48, .4], palm: [.12, .74, .6], curl: .2 }, left: hangLeft,
    turn: .62, pitch: .006, roll: .012, nod: .02, tilt: -.03, gaze: 0 },
  // Hands gathered at the waist, the head inclined.
  listening: { right: { at: [-.092, 1.035, .196], point: [.93, -.3, .12], palm: [.05, .25, -1], curl: .42 },
    left: { at: [.102, 1.0, .214], point: [-.95, -.16, .1], palm: [-.1, .3, -1], curl: .5 },
    turn: .2, pitch: .062, roll: .03, nod: .05, tilt: -.13, gaze: 1 },
  // Her left hand crosses to turn the bezel.
  thinking: { right: { at: [-.25, .885, -.045], point: [-.03, -1, .16], palm: [1, 0, -.15], curl: .5 },
    left: { at: [-.098, 1.3, .176], point: [-.9, .16, -.36], palm: [-.3, .05, -1], curl: .42 },
    turn: .5, pitch: .03, roll: -.022, nod: .3, tilt: .05, gaze: 0 },
  speaking: { right: { at: [-.365, 1.08, .17], point: [-.6, .16, .62], palm: [.25, .92, -.1], curl: .26 },
    left: { at: [.225, 1.015, .2], point: [.12, -.12, 1], palm: [-.72, .68, .1], curl: .38 },
    turn: .24, pitch: .02, roll: 0, nod: -.02, tilt: 0, gaze: .7 },
  // The hand comes up beneath the amber point and holds it there for you.
  'needs-you': { right: { at: [-.385, 1.165, .165], point: [-.5, .4, .55], palm: [.3, .85, -.1], curl: .3 }, left: hangLeft,
    turn: .24, pitch: .02, roll: .02, nod: .02, tilt: -.08, gaze: .5 },
  approved: { right: { at: [-.135, 1.205, .172], point: [.86, .4, .02], palm: [0, .05, -1], curl: .24 }, left: hangLeft,
    turn: .32, pitch: .035, roll: 0, nod: .1, tilt: .03, gaze: .5 },
  unbound: { right: hangRight, left: hangLeft, turn: 2.62, pitch: .012, roll: 0, nod: .06, tilt: 0, gaze: 0 },
};

export function create(): Candidate {
  const root = new Group(), figure = new Group(), torso = new Group(), head = new Group();
  root.add(figure);
  figure.add(torso);
  torso.position.y = .95;
  const body = new Group();
  body.position.y = -.95;
  torso.add(body);
  body.add(head);
  head.position.set(0, 1.49, -.004);
  head.scale.setScalar(1.05);

  const filament = projection('slice', .022, .92);
  filament.shared.body.value.setHex(0xc78436);
  filament.shared.gold.value.setHex(0xffd08a);
  const shared = filament.shared;
  const sway = { value: v3() }, knees = { value: new Vector2() };
  const project = () => { shared.toRig.value.copy(root.matrixWorld).invert(); };

  /** Physical surface with fine machined grooves (uv: turn, depth), a night rim and the arrival's edge. */
  function surface(color: number, roughness: number, metalness: number, kind: 'part' | 'coat' | 'hair' = 'part') {
    const m = new MeshStandardMaterial({ color, roughness, metalness, side: kind === 'part' ? 0 : DoubleSide });
    if (metalness > .3) { m.emissive.setHex(0x8a4f14); m.emissiveIntensity = .2; }
    m.customProgramCacheKey = () => 'reed-' + kind;
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uDusk: shared.dusk, uTop: shared.top, uRig: shared.toRig, uSway: sway, uKnees: knees });
      s.vertexShader = `uniform mat4 uRig; uniform vec3 uSway; uniform vec2 uKnees;
        varying vec2 vGroove; varying float vRig, vOpen;
        ${kind === 'hair' ? 'attribute float exposure;' : ''}\n` + s.vertexShader
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vGroove = uv; vOpen = ${kind === 'hair' ? 'exposure' : '1.'};
          ${kind === 'coat' ? `
          float fall = clamp((1.0-position.y)/.5, 0., 1.); fall *= fall;
          transformed.xz += uSway.xz*fall;
          transformed.xz *= 1. + uSway.y*fall;
          transformed.z += fall*mix(uKnees.x, uKnees.y, smoothstep(-.1,.1,position.x));` : ''}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vRig = (uRig*modelMatrix*vec4(transformed,1.)).y;`);
      s.fragmentShader = `uniform float uDusk, uTop; varying vec2 vGroove; varying float vRig, vOpen;\n` + s.fragmentShader
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float turn = vGroove.x*6.28318;
          vec2 dG = vec2(dFdx(turn), dFdy(turn));
          float seen = vGroove.y*(1.-smoothstep(1.1,3.,length(dG)));
          {
            vec2 dH = cos(turn)*dG*seen*${kind === 'hair' ? '.00033' : '.0011'};
            vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
            vec3 r1 = cross(sy,normal), r2 = cross(normal,sx);
            float det = dot(sx,r1);
            normal = normalize(abs(det)*normal - sign(det)*(dH.x*r1+dH.y*r2));
          }`)
        .replace('#include <opaque_fragment>', `
          if (vRig > uTop) discard;
          float open = .3 + .7*smoothstep(.2,.95,vOpen);
          outgoingLight *= open*(1.-seen*.42*(.5-.5*sin(turn)));
          float rim = pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),3.);
          vec3 warm = mix(vec3(.34,.36,.6), vec3(1.,.6,.24), clamp(.55-normal.x*.7,0.,1.));
          outgoingLight += warm*rim*(.1+.38*uDusk)*open + diffuseColor.rgb*(.02+.1*uDusk)*open;
          outgoingLight += vec3(1.,.67,.3)*exp(-abs(uTop-vRig)*60.)*1.5;
          #include <opaque_fragment>`);
    };
    return m;
  }
  const moss = surface(MOSS, .44, .04), cloth = surface(MOSS, .5, .03, 'coat'), brass = surface(BRASS, .29, .78);
  const trim = surface(GILT, .24, .8, 'coat'), joint = surface(JOINT, .42, .7), curls = surface(0xd29d50, .27, .8, 'hair');

  function solid(parent: Group, material: Material, ...parts: BufferGeometry[]) {
    const mesh = new Mesh(parts.length > 1 ? mergeGeometries(parts)! : parts[0], material);
    if (parts.length > 1) for (const g of parts) g.dispose();
    mesh.onBeforeRender = project;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  }

  // ── Coat ─────────────────────────────────────────────────────────────────
  const p = v3();
  const shell = sheet(182, 46, (u, v, q) => {
    const a = u * 2 * pi - pi;
    // The first two rows turn the hem under, so the cloth has a thickness.
    const w = Math.max(0, (v * 46 - 2) / 44);
    onCoat(a, HEM + (1.468 - HEM) * w + (v < .01 ? .02 : 0), v < .01 ? -.009 : v < .03 ? -.004 : 0, q);
  }, true);
  const collarTop: Vec[] = [];
  const collar = sheet(72, 8, (u, v, q) => {
    const a = -.36 + .13 * v + (2 * pi - .3 * v) * u, front = limit(cos(a)) ** 2;
    const r = .071 - .008 * v + .005 * v * v + (u > .93 ? .0035 : 0);
    q.set(sin(a) * r, 1.452 + .078 * v - .021 * v * front + .008 * v * (1 - front), -.017 + cos(a) * (r - .003));
    if (v === 1) collarTop.push([q.x, q.y, q.z]);
  });
  solid(body, cloth, shell, collar);
  const edge: Vec[] = [], seams: Vec[][] = [[], []];
  for (let i = 0; i <= 26; i++) {
    const y = lerp(HEM, 1.452, i / 26);
    onCoat(wrapEdge(y) - .01, y, .001, p);
    edge.push([p.x, p.y, p.z]);
    if (y > 1.02) [-1, 1].forEach((s, k) => {
      onCoat(s * (.62 + .42 * ease(y, 1.15, 1.4)), y, .0006, p);
      if (y < 1.4) seams[k].push([p.x, p.y, p.z]);
    });
  }
  solid(body, trim, lock(edge, .0013, .0013, 0), lock(collarTop, .0014, .0014, 0, [0, 1, 0], 0, 72));
  solid(body, surface(MOSS_DEEP, .7, .02, 'coat'), ...seams.map(s => lock(s, .0011, .0011, .2)));

  // ── Head ─────────────────────────────────────────────────────────────────
  const pen = new Engraving();
  const bust = sculpt('eclipse', pen);
  const { span } = bust;
  // The neck carries the same filaments down inside the collar.
  pen.patch(Skin, 48, 14, (u, v): Point => {
    const a = 2 * pi * u, y = -58 + 128 * v;
    const r = 57 - 13 * ease(v, 0, .5) + 2 * v;
    const cord = 2.4 * bell((Math.abs(Math.atan2(sin(a), cos(a))) - .4 - 1.3 * v) / .25);
    return [sin(a) * (r + cord), y, -18 + 9 * v + cos(a) * (r + cord + 3)];
  }, 1, true);
  for (const s of [-1, 1]) {
    const mark = (w: number, depth: number, ...at: Vec[]) =>
      pen.stroke(Shade, at.map(([x, y, o]) => bust.surface(s * x, y, o)), w, depth, .55, [0, 0, 1], 1, 18);
    // A full, calm brow. It rises from the bridge and settles beyond the eye.
    mark(2.5, .8, [span - 17, 148.5, .5], [span - 8, 152.5, .6], [span + 5, 155, .6], [span + 16, 152.6, .5], [span + 24, 147, .4]);
    // Smile lines and the small creases of someone who has greeted people for years.
    mark(.19, .16, [22, 91, .05], [27, 84, .05], [29.5, 77, .05], [29, 71, .05]);
    mark(.22, .2, [span + 20, 134, .05], [span + 24, 135.5, .05], [span + 27, 138, .05]);
    mark(.22, .2, [span + 20, 131, .05], [span + 24, 130.3, .05], [span + 27, 129, .05]);
  }
  pen.mount(head, filament, 5, false);
  for (const child of head.children) child.onBeforeRender = (i => {
    const before = child.onBeforeRender;
    return i ? function (this: typeof child, ...args: Parameters<typeof before>) { project(); before.apply(this, args); } : project;
  })(child instanceof Mesh ? 0 : 1);

  /** Head space in metres, with the same correction the engraving makes behind the ears. */
  const place = (q: Vector3) => q.set(q.x, q.y - (pen.stretch - 1) * Math.max(0, 138 - q.y), q.z < 0 ? q.z * .806 : q.z).multiplyScalar(.001);

  // Living eyes: one inlaid lens a side with an amber iris, a lash and a lid that closes.
  const eye = { gaze: { value: new Vector2() }, lid: { value: 0 }, top: shared.top };
  const lens = (s: number) => sheet(20, 10, (u, v, q) => {
    const arc = sin(pi * u), t = u - .5;
    q.set(...bust.surface(s * (span + 31 * t), 131.2 + 4 * t - 4.6 * arc + v * 12.4 * arc, .9 + 1.7 * arc * sin(pi * v)));
    place(q);
  }, false, (u, v) => [s * (u - .5) * 2, v * 2 - 1]);
  const eyes = solid(head, new ShaderMaterial({
    uniforms: eye, side: DoubleSide,
    vertexShader: 'varying vec2 q; varying vec3 n; void main(){ q=uv; n=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying vec2 q; varying vec3 n; uniform vec2 gaze; uniform float lid, top;
      void main(){
        if (top < 1.6) discard;
        float width = sqrt(max(0.,1.-q.x*q.x));
        vec2 e = vec2(q.x*14.5, q.y*6.*width) - vec2(gaze.x*4.6, .5+gaze.y*2.);
        float r = length(e), aa = fwidth(r)+.12;
        vec3 white = vec3(.6,.36,.16)*(.7+.5*width);
        float fibres = .76+.24*sin(atan(e.y,e.x)*23.);
        vec3 iris = mix(vec3(1.05,.55,.13), vec3(.32,.12,.025), smoothstep(2.4,5.1,r))*fibres;
        vec3 c = mix(iris, white, smoothstep(5.-aa,5.+aa,r));
        c = mix(vec3(.018,.008,.003), c, smoothstep(2.-aa,2.+aa,r));
        c += vec3(1.,.9,.72)*(1.-smoothstep(.55,1.05,length(e-vec2(-1.7,1.9))));
        c *= .5+.5*smoothstep(1.,.15,q.y);
        float shut = 1.-2.*lid;
        float lash = smoothstep(shut-.34, shut-.12, q.y);
        c = mix(c, vec3(.03,.012,.004), max(lash, smoothstep(.9,1.,abs(q.x))*.8));
        if (q.y > shut) c = vec3(.4,.22,.075)*(.8+.25*sin(q.y*9.));
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }), lens(-1), lens(1));
  eyes.castShadow = false;

  // Softly closed lips in a rosier brass, turned up at the corners.
  const lip = (upper: boolean) => sheet(28, 7, (u, v, q) => {
    const x = 46 * (u - .5), k = Math.abs(2 * u - 1), arc = Math.max(0, 1 - k * k);
    const line = 70.6 + 2.6 * k * k - .5 * bell(x / 6), rise = upper ? 5.6 * arc ** .8 - 1.7 * bell(x / 4.2) : -6.8 * arc ** .75;
    q.set(...bust.surface(x, line + rise * v, .3 + (upper ? 1.2 : 1.8) * sin(pi * Math.min(1, v * .9 + .06)) * arc));
    place(q);
  }, false, (u, v) => [u * 2 - 1, upper ? v : -v]);
  const mouth = solid(head, new ShaderMaterial({
    uniforms: { top: shared.top, voice: shared.voice }, side: DoubleSide,
    vertexShader: 'varying vec2 q; varying vec3 n, e; void main(){ q=uv; n=normalMatrix*normal; vec4 p=modelViewMatrix*vec4(position,1.); e=-p.xyz; gl_Position=projectionMatrix*p; }',
    fragmentShader: `
      varying vec2 q; varying vec3 n, e; uniform float top, voice;
      void main(){
        if (top < 1.6) discard;
        vec3 m = normalize(n); if (dot(m,e) < 0.) m = -m;
        float shine = pow(max(0.,dot(m,normalize(vec3(-.35,.5,.8)))),16.);
        float seam = exp(-q.y*q.y*160.);
        vec3 c = vec3(.36,.125,.048)*(.62+.38*m.y+.3*m.z) + vec3(1.,.62,.32)*shine*.17;
        c = mix(c*(.94+.06*sin(q.x*74.)), vec3(.06,.018,.006), seam*.85);
        c += vec3(1.,.6,.25)*seam*voice*.55;
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }), lip(true), lip(false));
  mouth.castShadow = false;

  // ── Finger waves ─────────────────────────────────────────────────────────
  // One continuous cap, set in ridges that cross the flow of the strands, then loose sculpted locks.
  const hairline = (a: number) => 92 + 106 * ease(cos(a), -.2, .68) + 47 * bell((Math.abs(a) - 1.5) / .36);
  const cap = (a: number, v: number, lift: number, q: Vector3) => {
    const h = hairline(a), y = h + (bust.height - h) * sin(v * pi / 2);
    const [x, , z] = bust.skull(a, y);
    const n = p.set(x / 74, (y - 150) / 90, (z + 20) / 100).normalize();
    const wave = (.5 + .5 * cos(ripple(a, v))) ** .75;
    const r = lift + (2 + 6 * ease(v, 0, .16) + 9 * wave * ease(v, .02, .2) * (1 - .7 * ease(v, .72, 1)));
    q.set(x + n.x * r, y + n.y * r, z + n.z * r);
  };
  const ripple = (a: number, v: number) => 2 * pi * 2.7 * v + 1.15 * sin(1.5 * a + .4) + .3 * sin(4 * a);
  const hair: BufferGeometry[] = [sheet(112, 46, (u, v, q) => {
    cap(u * 2 * pi - pi, v, 0, q);
    place(q);
  }, true, (u, v) => [u * 60 + 2.6 * sin(ripple(u * 2 * pi - pi, v) + 1.4), 1 - ease(v, .75, .98)])];
  const tress = (at: Vec[], width: number, depth: number, face: Vec, strands = 11, taper = .45) => {
    const g = lock(at, width, depth, taper, face, strands, at.length * 4);
    const pos = g.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      place(p.fromBufferAttribute(pos, i));
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    g.computeVertexNormals();
    hair.push(g);
  };
  // The forelock leaves a part above her left brow and rolls in two waves to the right temple.
  for (let i = 0; i < 7; i++) {
    const f = i / 6;
    tress([[36 - 8 * f, 231 + 14 * f, 52 - 42 * f], [16 - 8 * f, 241 + 15 * f, 78 - 44 * f], [-16 - 8 * f, 231 + 24 * f, 91 - 48 * f],
      [-44 - 6 * f, 204 + 38 * f, 80 - 46 * f], [-68 - 2 * f, 184 + 42 * f, 55 - 46 * f], [-88 + 2 * f, 180 + 34 * f, 22 - 46 * f],
      [-93 + 5 * f, 162 + 38 * f, -8 - 44 * f], [-84 + 4 * f, 145 + 40 * f, -38 - 40 * f], [-86 + 14 * f, 142 + 32 * f, -72 - 30 * f]], 11, 8.5, [-.3, .8, .6], 12);
  }
  for (let i = 0; i < 6; i++) {
    const f = i / 5;
    tress([[34 - 8 * f, 232 + 14 * f, 52 - 42 * f], [55 - 4 * f, 222 + 20 * f, 58 - 44 * f], [73 - f, 194 + 34 * f, 44 - 44 * f],
      [89 - 3 * f, 183 + 31 * f, 14 - 42 * f], [92 - 6 * f, 164 + 34 * f, -14 - 42 * f], [82 - 4 * f, 146 + 38 * f, -42 - 38 * f], [84 - 14 * f, 140 + 32 * f, -76 - 26 * f]],
      10.5, 8, [.7, .7, .3], 11);
  }
  // Pin curls: true scrolls wound flat behind each ear, and a low roll that joins them at the nape.
  const scroll = (x: number, y: number, z: number, r: number, turns: number, start: number, width: number, side: number) => {
    const at: Vec[] = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12, a = start + t * turns * 2 * pi, q = r * (1 - .8 * t);
      return [x + side * 7 * t, y + q * cos(a), z - q * sin(a) * 1.15];
    });
    tress(at, r * .2, width, [0, cos(start), -sin(start)], 9, .22);
  };
  for (const s of [-1, 1]) {
    scroll(s * 76, 140, -58, 23, 1.6, -.9, 12, s);
    scroll(s * 63, 93, -84, 25, 1.75, .3, 14, s);
  }
  // Between them the waves fall to the nape and turn under, each lock over the next.
  for (let i = 0; i < 9; i++) {
    const f = i / 8, a = pi + (f - .5) * 2.05, dip = 5 * sin(i * 2.4);
    const at = ([[168, 5], [142, 13], [116, 8], [92, 18], [71, 15], [63, 1], [74, -10], [88, -7]] as const).map(([y, r]): Vec => {
      const [x, , z] = bust.skull(a, Math.max(98, y));
      const sweep = 7 * sin(y * .075 + .5);
      return [x + sin(a) * r + sweep, y + dip, z + cos(a) * r * 1.2];
    });
    tress(at, 13.5, 6.5, [sin(a), 0, cos(a)], 10, .3);
  }
  const coiffed = mergeGeometries(hair)!;
  for (const g of hair) g.dispose();
  exposure(coiffed);
  solid(head, curls, coiffed);

  // ── Arms ─────────────────────────────────────────────────────────────────
  const UPPER = .285, FORE = .262, GRILLE = 1.02;
  const voiceGlow = { level: { value: 0 }, spark: { value: 1 }, heat: { value: 0 }, dark: { value: 0 }, tint: { value: new Color(TONE.light) } };
  const ember = new ShaderMaterial({
    uniforms: { ...voiceGlow, top: shared.top, toRig: shared.toRig },
    vertexShader: `uniform mat4 toRig; varying float y, rig; void main(){ y=position.y; rig=(toRig*modelMatrix*vec4(position,1.)).y;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float level, spark, heat, dark, top; uniform vec3 tint; varying float y, rig;
      void main(){ if (rig>top) discard;
        float d=(y-spark)/.026;
        float bars=.55+.45*sin(y*150.);
        vec3 c=vec3(.045,.02,.007)+tint*(.1*(1.-dark)+level*(.35+.65*bars)+heat*exp(-d*d)*1.5);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  function makeArm(s: number) {
    const upper = new Group(), fore = new Group(), hand = new Group(), fingers = new Group(), tips = new Group();
    body.add(upper, fore, hand);
    hand.add(fingers);
    fingers.position.y = -.078;
    fingers.add(tips);
    tips.position.set(0, -.04, 0);
    // The shoulder shell opens in a tall arch over the grille, and closes at the elbow.
    const rows: Row[] = [[-.252, .041, .043], [-.225, .046, .048], [-.17, .05, .052], [-.1, .053, .057], [-.045, .056, .061],
      [0, .055, .06], [.026, .046, .051], [.042, .026, .031], [.048, 0, 0]];
    const at: number[] = [];
    const opening = (v: number) => {
      const y = section(rows, v, at)[0];
      return .98 * Math.sqrt(Math.max(0, 1 - Math.abs((y + .152) / .071) ** 2.6));
    };
    const rim: Vec[] = [], back: Vec[] = [];
    solid(upper, moss, sheet(40, 40, (u, v, q) => {
      const gap = opening(v), a = s * GRILLE + gap + (2 * pi - 2 * gap) * u;
      section(rows, v, at);
      q.set(sin(a) * Math.max(0, at[1]), at[0], cos(a) * Math.max(0, at[2]));
      if (gap > 0 && u === 0) rim.push([q.x, q.y, q.z]);
      if (gap > 0 && u === 1) back.unshift([q.x, q.y, q.z]);
    }));
    const rods: BufferGeometry[] = [];
    for (let i = -5; i <= 5; i++) {
      const a = s * GRILLE + i * .175, h = .069 * Math.sqrt(Math.max(.1, 1 - Math.abs(i * .175 / .98) ** 2.4));
      const point = (y: number, r: number): Vec => [sin(a) * r, y, cos(a) * (r + .002)];
      rods.push(lock([point(-.152 - h, .044), point(-.152, .0475), point(-.152 + h, .052)], .0036, .0036, .12, [sin(a), 0, cos(a)], 0, 8, 8));
    }
    solid(upper, brass, ...rods, lock([...rim, ...back, rim[0]], .0017, .0017, 0, [s, 0, 0], 0, 80));
    solid(upper, ember, loft([[-.236, .034, .035], [-.15, .039, .041], [-.07, .045, .047]], 24, 3));
    solid(upper, joint, hub(0, -UPPER, 0, .034, .03), ball(0, -UPPER + .028, 0, .032, .034, .034));

    solid(fore, moss, loft([[-FORE + .03, .024, .025], [-FORE + .031, .0325, .0335], [-FORE + .037, .034, .035], [-FORE * .62, .039, .041],
      [-FORE * .3, .0435, .046], [-.045, .042, .045], [-.026, .036, .039], [-.024, .02, .02]], 28, 4));
    solid(fore, brass, loft([[-FORE - .004, .018, .017], [-FORE - .002, .027, .026], [-FORE + .008, .0285, .0275], [-FORE + .013, .025, .024],
      [-FORE + .017, .0285, .0275], [-FORE + .031, .0285, .0275]], 28, 2), hub(0, 0, 0, .026, .036), ball(0, -.02, 0, .03, .03, .032));

    // Fingers run along -Y, the palm faces +Z and the thumb lies on the outside.
    const wide: Row[] = [[-.086, 0, 0, .004], [-.084, .026, .009, .003], [-.07, .036, .0125, .002], [-.045, .035, .0145], [-.018, .027, .0145],
      [0, .019, .0145], [.012, .015, .013], [.014, 0, 0]];
    const bone = (x: number, y: number, z: number, r: number, l: number, tip: boolean) => {
      const g = loft(tip ? [[-l, 0, 0, .001], [-l * .95, r * .52, r * .5, .001], [-l * .72, r * .86, r * .82], [-l * .2, r, r * .94], [-.001, r * .8, r * .8], [0, 0, 0]]
        : [[-l, 0, 0], [-l * .97, r * .82, r * .82], [-l * .8, r * .94, r * .9], [-l * .2, r, r], [-.001, r * .82, r * .82], [0, 0, 0]], 10, 2);
      return g.translate(x, y, z);
    };
    const thumb = [bone(0, 0, 0, .0105, .043, false), bone(0, 0, 0, .0092, .034, true)];
    thumb[1].rotateX(-.22).translate(0, -.043, 0);
    for (const g of thumb) g.rotateX(-.35).rotateZ(s * .62).translate(s * .024, -.022, .008);
    solid(hand, brass, loft(wide, 24, 3), ball(s * .024, -.028, .008, .014, .02, .012), ...thumb);
    const near: BufferGeometry[] = [], far: BufferGeometry[] = [], pins: BufferGeometry[] = [], nibs: BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const x = s * (.0265 - i * .0175), drop = [-.001, -.004, -.001, .006][i], size = [.95, 1.04, .98, .8][i], r = [.0086, .0088, .0084, .0074][i];
      near.push(bone(x, drop, 0, r, .04 * size, false));
      pins.push(ball(x, drop, 0, r * .92, r * .92, r * .92, 10, 7));
      const y = drop + .04 - .04 * size;
      const end = bone(0, 0, 0, r * .86, .024 * size, true);
      end.rotateX(-.3).translate(0, -.027 * size, 0);
      far.push(bone(x, y, 0, r * .93, .027 * size, false), end.translate(x, y, 0));
      nibs.push(ball(x, y, 0, r * .84, r * .84, r * .84, 10, 7));
    }
    solid(fingers, brass, ...near, ...pins);
    solid(tips, brass, ...far, ...nibs);
    return { s, upper, fore, hand, fingers, tips, shoulder: v3(s * .172, 1.366, -.008), at: v3(), point: v3(), palm: v3(), curl: 0 };
  }
  const right = makeArm(-1), left = makeArm(1);

  const ex = v3(), ey = v3(), ez = v3(), elbow = v3(), reach = v3(), pole = v3(), basis = new Matrix4();
  function aim(g: Group, from: Vector3, to: Vector3, side: Vec) {
    ey.subVectors(from, to).normalize();
    ex.set(...side).addScaledVector(ey, -ey.dot(ex)).normalize();
    ez.crossVectors(ex, ey);
    g.position.copy(from);
    g.quaternion.setFromRotationMatrix(basis.makeBasis(ex, ey, ez));
  }
  const across: Vec = [1, 0, 0], hinge: Vec = [1, 0, 0];
  function poseArm(arm: typeof right, forward: number) {
    const { shoulder, at } = arm;
    reach.subVectors(at, shoulder);
    const d = Math.min(reach.length(), (UPPER + FORE) * .9985);
    reach.normalize();
    at.copy(shoulder).addScaledVector(reach, d);
    pole.set(arm.s * .52, -.62, -.72 + forward);
    pole.addScaledVector(reach, -pole.dot(reach)).normalize();
    const a = (UPPER * UPPER - FORE * FORE + d * d) / (2 * d);
    elbow.copy(shoulder).addScaledVector(reach, a).addScaledVector(pole, Math.sqrt(Math.max(0, UPPER * UPPER - a * a)));
    aim(arm.upper, shoulder, elbow, across);
    // The hinge stands square to the bend, so both halves of the elbow stay in line.
    ez.crossVectors(pole, reach);
    if (ez.x < 0) ez.negate();
    hinge[0] = ez.x; hinge[1] = ez.y; hinge[2] = ez.z;
    aim(arm.fore, elbow, at, hinge);
    ey.copy(arm.point).normalize().negate();
    ez.copy(arm.palm).addScaledVector(ey, -arm.palm.dot(ey)).normalize();
    ex.crossVectors(ey, ez);
    arm.hand.position.copy(at).addScaledVector(ey, -.012);
    arm.hand.quaternion.setFromRotationMatrix(basis.makeBasis(ex, ey, ez));
    arm.fingers.rotation.x = -arm.curl;
    arm.tips.rotation.x = -arm.curl * 1.15;
  }

  // ── The survey dial ──────────────────────────────────────────────────────
  const dial = new Group();
  right.upper.add(dial);
  dial.position.set(sin(-GRILLE) * .053, -.03, cos(GRILLE) * .057);
  dial.rotation.set(-.1, -GRILLE, 0, 'YXZ');
  const plate = new LatheGeometry([[0, .0062], [.029, .0062], [.0298, .0075], [.0312, .0075], [.032, .0062], [.0358, .0062],
    [.0366, .0092], [.0392, .0092], [.0405, .0072], [.0405, -.012]].map(([a, b]) => new Vector2(a, b)).reverse(), 56);
  plain(plate).rotateX(pi / 2);
  solid(dial, brass, plate);
  // The engraved face hangs on its own pivot and stays level as the arm moves.
  const face = new Group(), upright = new Quaternion();
  dial.add(face);
  // Engraved elevation: an entablature, flanking columns and the arch between them.
  const arch: [number, number][] = [[-.0265, -.0105], [-.0265, -.001], [-.0185, -.001], [-.0185, .0035], [-.009, .0035], [-.009, .0085],
    [-.0064, .0149], [0, .0175], [.0064, .0149], [.009, .0085], [.009, .0035], [.0185, .0035], [.0185, -.001], [.0265, -.001], [.0265, -.0105]];
  const wire = (at: [number, number][], w: number) => lock(at.map(([x, y]): Vec => [x, y, .0066]), w, .0009, 0);
  const relief: BufferGeometry[] = [];
  const bar = (x: number, y: number, w: number, h: number) => relief.push(plain(new BoxGeometry(w, h, .0016)).translate(x, y, .0068));
  bar(0, -.0113, .055, .0013); bar(0, -.0148, .049, .0008);
  for (const s of [-1, 1]) {
    bar(s * .018, .0036, .0185, .001); bar(s * .0228, -.001, .0085, .0009);
    for (let i = 0; i < 5; i++) bar(s * (.0115 + i * .0031), -.0038, .001, .0142);
    bar(s * .009, -.0014, .0014, .0195); bar(s * .0055, -.003, .0009, .0165);
  }
  const curve = (r: number): [number, number][] => Array.from({ length: 13 }, (_, i) => [-r * cos(pi * i / 12), .0082 + r * sin(pi * i / 12)]);
  relief.push(wire(curve(.009), .00075), wire(curve(.0055), .0005));
  solid(face, surface(0x4a2c10, .5, .5), ...relief);
  const bezel = new Group();
  dial.add(bezel);
  solid(bezel, joint, ...Array.from({ length: 48 }, (_, i) => {
    const long = i % 12 === 0 ? .0034 : i % 4 === 0 ? .0026 : .0016;
    return plain(new BoxGeometry(i % 12 === 0 ? .0011 : .0006, long, .001)).translate(0, .0338, .0064).rotateZ(i * pi / 24);
  }));
  const tint = new Color(TONE.light);
  const dialTrail: Trail = { head: { value: 0 }, level: { value: 1 }, tint: { value: tint } };
  const etched = ribbon(arch, .0036, dialTrail, 0);
  etched.mesh.position.z = .0083;
  face.add(etched.mesh);
  const glint = light(.0021), lensLight = light(.0026);
  face.add(glint, lensLight);
  lensLight.position.set(0, -.0379, .0095);

  // ── Legs ─────────────────────────────────────────────────────────────────
  const THIGH = .425, SHANK = .39;
  function makeLeg(s: number) {
    const thigh = new Group(), shank = new Group(), foot = new Group();
    figure.add(thigh, shank, foot);
    solid(thigh, brass, loft([[-THIGH + .012, .03, .034], [-THIGH + .04, .042, .046, .003], [-THIGH + .09, .046, .051], [-.2, .056, .062], [0, .062, .066]], 32, 5, 22, .8));
    solid(shank, brass, loft([[-SHANK + .012, .022, .026, -.004], [-SHANK + .05, .025, .029, -.006], [-SHANK * .68, .034, .039, -.011], [-SHANK * .4, .045, .051, -.017],
      [-SHANK * .2, .045, .05, -.012], [-.045, .04, .043, -.001], [-.018, .034, .037, .004], [-.008, .022, .024, .004]], 36, 5, 24, 1),
      hub(0, 0, 0, .033, .044), ball(0, .002, .02, .026, .034, .02));
    solid(shank, joint, ball(0, .012, 0, .034, .034, .034), ball(0, -SHANK, -.002, .024, .026, .026), hub(0, -SHANK, 0, .02, .0315));
    // A low walking shoe, modelled from heel to toe over one sole outline.
    const outline = (t: number) => {
      const cap = Math.max(0, 1 - Math.abs(2 * t - 1) ** 4.5) ** .5;
      return cap * (.033 + .0125 * bell((t - .7) / .22) - .003 * bell((t - .42) / .14));
    };
    const top = (t: number) => .02 + (.067 * (1 - ease(t, .22, .72)) + .034 * ease(t, .2, .7)) * Math.max(0, 1 - Math.abs(2 * t - 1) ** 7) ** .5;
    const inset = (t: number) => .006 * bell((t - .68) / .2) * -s;
    solid(foot, moss, sheet(26, 30, (u, v, q) => {
      const a = pi * (.5 - u), c = Math.max(0, cos(a)) ** .62;
      q.set(inset(v) + sin(a) * outline(v) * 1.0, .018 + (top(v) - .018) * c, -.068 + .238 * v);
    }), sheet(2, 1, (u, v, q) => q.set((u - .5) * .001, .02, v * .001)));
    solid(foot, brass, sheet(40, 5, (u, v, q) => {
      const a = u * 2 * pi, t = .5 + .5 * cos(a), k = Math.round(v * 5);
      const r = Math.max(0, outline(t) + .0034) * [0, .95, 1, 1, .96, .4][k];
      const end = [0, .985, 1, 1, .99, .5][k];
      q.set(inset(t) + Math.sign(sin(a)) * r * Number(Math.abs(sin(a)) > .001), [.001, .001, .003, .015, .0185, .0185][k], .05 + (t - .5) * .244 * end);
    }, true), loft([[.05, .029, .036, -.004], [.066, .029, .034, -.005], [.084, .025, .029, -.005], [.09, .018, .02, -.005]], 28, 3));
    return { s, thigh, shank, foot };
  }
  const legs = [makeLeg(-1), makeLeg(1)];
  const hip = v3(), knee = v3(), ankle = v3();
  function poseLeg(leg: (typeof legs)[number], x: number, z: number, lift: number, drop: number, toe: number) {
    hip.set(leg.s * .082, .9 - drop, 0);
    leg.foot.position.set(x, lift, z);
    leg.foot.rotation.set(toe, leg.s * .17, 0, 'YXZ');
    ankle.set(x, .088 + lift, z - .002);
    reach.subVectors(ankle, hip);
    const d = Math.min(reach.length(), (THIGH + SHANK) * .9995);
    reach.normalize();
    pole.set(leg.s * .12, 0, 1).addScaledVector(reach, -reach.z).normalize();
    const a = (THIGH * THIGH - SHANK * SHANK + d * d) / (2 * d);
    knee.copy(hip).addScaledVector(reach, a).addScaledVector(pole, Math.sqrt(Math.max(0, THIGH * THIGH - a * a)));
    aim(leg.thigh, hip, knee, across);
    aim(leg.shank, knee, ankle, across);
    return knee.z;
  }

  // ── The floor ────────────────────────────────────────────────────────────
  const floor = new Group();
  floor.position.set(-.262, .0045, .285);
  root.add(floor);
  const PLAN = .205;
  const plan = { reveal: { value: 1 }, level: { value: 1 }, pulse: { value: 0 }, clock: { value: 0 }, tint: { value: tint } };
  const drawing = new Mesh(new PlaneGeometry(PLAN * 2.06, PLAN * 2.06), new ShaderMaterial({
    uniforms: plan, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: 'varying vec2 q; void main(){ q=(uv-.5)*2.06; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying vec2 q; uniform float reveal, level, pulse, clock; uniform vec3 tint;
      float ink(float d, float w){ float aa=fwidth(d)*.75+.0015; return (1.-smoothstep(w,w+aa,abs(d))) + .13*exp(-abs(d)*52.); }
      void main(){
        float r=length(q), a=atan(q.x,-q.y);
        // Eight bays, measured from the entrance. The bay lines keep their width in metres.
        float bay=mod(a+.3927,.7854)-.3927, off=bay*r;
        float hall=step(abs(q.x),.17)*step(q.y,0.);
        float walls=0.;
        float gate=smoothstep(.055,.065,abs(off));
        walls+=(ink(r-.86,.004)+ink(r-.8,.003))*(1.-hall);
        walls+=(ink(r-.62,.0035)+ink(r-.565,.0025))*gate*(1.-hall*step(.3,r));
        walls+=ink(r-.37,.003)*(.4+.6*gate);
        walls+=ink(r-.2,.003)+.6*ink(r-.165,.002);
        float spoke=step(.62,r)*step(r,.8)*(1.-hall);
        walls+=ink(abs(off)-.03,.0025)*spoke;
        float inner=step(.37,r)*step(r,.565)*(1.-hall);
        float half8=mod(a,.7854)-.3927;
        walls+=.55*ink(half8*r,.002)*inner;
        // Buttresses on the outer wall.
        vec2 b=abs(vec2(off,r-.905))-vec2(.085,.045);
        float box=max(b.x,b.y);
        walls+=ink(box,.003)*step(.862,r)*(1.-hall);
        // Entrance hall and threshold.
        vec2 e=abs(q-vec2(0.,-.77))-vec2(.13,.2);
        walls+=ink(max(e.x,e.y),.004)*step(q.y,-.58);
        vec2 st=abs(q-vec2(0.,-.965))-vec2(.2,.012);
        walls+=.8*ink(max(st.x,st.y),.002);
        // Fine graduations between the two outer walls.
        float tick=mod(a+.0436,.08727)-.0436;
        walls+=.35*ink(tick*r,.0016)*step(.8,r)*step(r,.832)*(1.-hall);
        float shown=smoothstep(0.,.06,reveal*1.1-r);
        float edge=exp(-abs(reveal*1.1-r)*24.)*step(reveal,.985);
        float wave=exp(-pow((r-fract(clock*.32)*1.15)*9.,2.))*pulse;
        float grain=.86+.14*sin(q.x*311.+sin(q.y*173.)*3.);
        float pool=.05*exp(-r*r*2.6);
        vec3 c=tint*(walls*grain*(.62+1.1*wave)+pool+.07*wave)*shown + tint*edge*(.2+walls)*shown;
        gl_FragColor=vec4(c*level*(1.-smoothstep(1.,1.03,max(abs(q.x),abs(q.y)))),1.);
        #include <colorspace_fragment>
      }`,
  }));
  drawing.renderOrder = 2;
  // In from the threshold, once around the gallery, then in to the place she has in mind.
  const loop: [number, number][] = [[0, -.965], [0, -.8], [0, -.62]];
  for (let i = 1; i <= 27; i++) {
    const t = i / 27, a = -pi / 2 + 2 * pi * 1.42 * t;
    const r = .468 - .26 * ease(t, .66, 1);
    loop.push([cos(a) * r, sin(a) * r]);
  }
  const floorTrail: Trail = { head: { value: 1 }, level: { value: 1 }, tint: { value: tint } };
  const route = ribbon(loop.map(([x, y]): [number, number] => [x * PLAN, y * PLAN]), .0145, floorTrail);
  route.mesh.position.z = .0008;
  const flat = new Group();
  flat.rotation.x = -pi / 2;
  flat.add(drawing, route.mesh);
  floor.add(flat);
  const walker = light(.0036);
  floor.add(walker);

  // The fan: every ray ends on the outer wall of the plan or on the travelling point.
  const beam = { source: { value: v3() }, target: { value: v3() }, focus: { value: 0 }, level: { value: 1 }, clock: { value: 0 }, tint: { value: tint } };
  const fan = new Mesh(sheet(72, 1, (u, v, q) => {
    const a = u * 2 * pi;
    q.set(floor.position.x + sin(a) * PLAN * .88, v, floor.position.z + cos(a) * PLAN * .88);
  }, false, (u, v) => [u, v]), new ShaderMaterial({
    uniforms: beam, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: `uniform vec3 source, target; uniform float focus; varying vec2 q; varying vec3 at;
      void main(){ q=uv; vec3 foot=mix(vec3(position.x,.005,position.z), target, focus);
        at=mix(source,foot,uv.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(at,1.); }`,
    fragmentShader: `varying vec2 q; varying vec3 at; uniform float level, clock; uniform vec3 tint;
      void main(){
        float rays=pow(.5+.5*sin(q.x*226.+2.*sin(q.x*37.)),3.)*(.5+.5*sin(q.x*61.+clock*.3));
        float dust=.75+.25*sin(at.y*31.-clock*.5+sin(at.x*40.+clock*.2)*2.);
        float fall=exp(-q.y*2.1)*.55+.12*(1.-q.y);
        gl_FragColor=vec4(tint*level*fall*dust*(.11+.5*rays),1.);
        #include <colorspace_fragment>
      }`,
  }));
  fan.frustumCulled = false;
  fan.renderOrder = 4;
  root.add(fan);

  // The one thing she needs from you leaves the dial and waits over her palm.
  const request = light(.0125, TONE.amber);
  const requestHalo = glow(TONE.amber, .2, 0);
  root.add(request, requestHalo);
  const spill = glow(TONE.light, .1, .5);
  root.add(spill);

  // ── Performance ──────────────────────────────────────────────────────────
  const amber = new Color(TONE.amber), mint = new Color(TONE.mint), warm = new Color(TONE.light);
  const tmp = v3(), lamp = v3(), palmAt = v3(), rest = v3();
  let phase = 0, previous: Mood = 'idle', stride = 0, walk = 0, facing: number = POSES.idle.turn, heading = 0, swing = 0, swingV = 0;
  let bezelTurn = 0;

  const mixHand = (arm: typeof right, key: 'right' | 'left', w: Record<Mood, number>) => {
    arm.at.set(0, 0, 0); arm.point.set(0, 0, 0); arm.palm.set(0, 0, 0); arm.curl = 0;
    for (const m of MOODS) {
      const h = POSES[m][key], k = w[m];
      if (k < 1e-4) continue;
      arm.at.addScaledVector(tmp.set(...h.at), k);
      arm.point.addScaledVector(tmp.set(...h.point), k);
      arm.palm.addScaledVector(tmp.set(...h.palm), k);
      arm.curl += h.curl * k;
    }
  };

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, dt = live ? f.dt : 0;
    const t = live ? f.time : 1.4;
    const wait = w['needs-you'], yes = w.approved, away = w.unbound, talk = w.speaking, think = w.thinking, hear = w.listening;
    const voice = live ? f.voice : .5 * talk, beat = live ? f.beat : 0;
    if (f.mood !== previous) { phase = 0; previous = f.mood; }
    phase = live ? phase + dt : 6;
    root.visible = f.presence > .002;
    if (!root.visible) return;

    // Arrival: the body is drawn up from the floor, the spark climbs the grille, then the map opens.
    const formed = ease(f.presence, 0, .44), settled = ease(f.presence, .6, .88), mapped = ease(f.presence, .74, 1) * (1 - ease(away, .1, .75));
    shared.top.value = formed >= 1 ? 3 : -.02 + formed * 1.86;
    shared.clock.value = t;
    shared.dusk.value = f.night;
    shared.voice.value = voice;

    // ── Stance and walk
    const speed = live ? Math.hypot(f.travel.x, f.travel.z) : 0;
    const going = limit(speed * 3.2);
    let turn = 0, pitch = 0, roll = 0, nod = 0, tilt = 0, gaze = 0;
    for (const m of MOODS) {
      const q = POSES[m], k = w[m];
      turn += q.turn * k; pitch += q.pitch * k; roll += q.roll * k; nod += q.nod * k; tilt += q.tilt * k; gaze += q.gaze * k;
    }
    turn += .35 * hear * f.look.yaw + .22 * talk * f.look.yaw;
    if (speed > .02) heading = clamp(Math.atan2(f.travel.x, Math.max(.02, f.travel.z + .28 * speed)), -1.15, 1.15);
    const wanted = lerp(turn, heading, going) - .5 * (1 - formed);
    const before = facing;
    facing = dt > 0 ? damp(facing, wanted, 5.2, dt) : wanted;
    const pivot = dt > 0 ? Math.min(1, Math.abs(facing - before) / dt * .55) : 0;
    const stepping = Math.max(going, .5 * pivot, live ? .7 * bell((f.presence - .5) / .22) * Number(f.presence < 1) : 0);
    stride = dt > 0 ? damp(stride, stepping, 9, dt) : going;
    walk += dt * (stride > .02 ? 3.1 + 5.2 * Math.max(speed, .35 * stride) : 0) * Math.min(1, stride * 3);

    const breath = live ? sin(t * 1.5) : 0, drift = live ? sin(t * .43) : 0;
    figure.rotation.y = facing + .018 * drift;
    figure.position.set(0, 0, -.1 * (1 - ease(f.presence, 0, .8)) - .07 * ease(away, .2, 1));
    const bob = stride * .011 * (1 - cos(2 * walk)) * .5;
    let kneeR = 0, kneeL = 0;
    for (const leg of legs) {
      const c = walk + (leg.s > 0 ? pi : 0), up = Math.max(0, cos(c));
      const lift = .052 * stride * up ** 1.5;
      const standX = leg.s < 0 ? -.092 : .088, standZ = leg.s < 0 ? .062 : -.052;
      const x = lerp(standX, leg.s * .062, stride), z = lerp(standZ, .125 * sin(c), stride);
      const front = poseLeg(leg, x, z, lift, .006 + .016 * stride - bob + .003 * breath * (1 - stride), stride * (.24 * up * -sin(c)));
      if (leg.s < 0) kneeR = front; else kneeL = front;
    }
    // Cloth lags the body, then settles.
    const push = -(facing - before) / Math.max(dt, 1 / 120) * .02 * Number(dt > 0);
    if (dt > 0) {
      const h = Math.min(dt, 1 / 30);
      swingV += (70 * (push - swing) - 9 * swingV) * h;
      swing += swingV * h;
    } else swing = swingV = 0;
    sway.value.set(clamp(swing, -.05, .05) + .004 * drift, .012 * Math.min(1, Math.abs(swing) * 24) + .012 * stride + .003 * breath, -.034 * stride);
    knees.value.set(.55 * Math.max(-.05, kneeR - .05) * (.25 + stride), .55 * Math.max(-.05, kneeL - .05) * (.25 + stride));

    // ── Torso
    torso.position.set(.012 * (1 - stride) + .004 * drift * (1 - stride), .95 + bob - .002, .008 * hear);
    torso.rotation.set(pitch + .03 * stride + .05 * beat * yes + .008 * voice, (-.05 * stride * sin(walk)) + .02 * talk * (live ? sin(t * 1.3) : 0),
      roll + .006 * drift - .02 * stride * sin(walk), 'YXZ');
    body.scale.set(1 + .0022 * breath, 1, 1 + .004 * breath);

    // ── Arms
    mixHand(right, 'right', w);
    mixHand(left, 'left', w);
    // While she walks or arrives, both arms hang and swing.
    const loose = Math.max(ease(stride, .3, .85) * Math.max(going, 1 - settled), 1 - settled);
    right.at.lerp(rest.set(...hangRight.at), loose); right.point.lerp(rest.set(...hangRight.point), loose); right.palm.lerp(rest.set(...hangRight.palm), loose);
    left.at.lerp(rest.set(...hangLeft.at), loose); left.point.lerp(rest.set(...hangLeft.point), loose); left.palm.lerp(rest.set(...hangLeft.palm), loose);
    const pump = .085 * stride * sin(walk);
    right.at.z -= pump * loose; left.at.z += pump * loose;
    right.at.y += .004 * breath + (live ? .008 * w.idle * sin(t * .8) : 0) + talk * (.05 * voice + .012 * drift) + .02 * wait * breath * .4;
    right.at.x += (live ? .01 * w.idle * sin(t * .55) : 0) - .02 * talk * voice;
    right.point.y += .22 * talk * voice;
    left.at.y += .003 * breath + .022 * talk * voice;
    right.curl += .05 * breath - .1 * talk * voice;
    // The bezel turns under her fingertips, a few degrees at a time.
    const ratchet = live ? Math.floor(phase * .8) + ease(phase * .8 % 1, .25, .7) : 1;
    left.at.y += think * .012 * (live ? sin(phase * 5.03) : 0);
    poseArm(right, .1 * talk);
    poseArm(left, .55 * think);
    tmp.set(0, 1, 0).applyQuaternion(upright.multiplyQuaternions(right.upper.quaternion, dial.quaternion).invert());
    face.rotation.z = Math.atan2(-tmp.x, tmp.y);

    // ── Head. It keeps its attention on you while the body does the pointing.
    const worldYaw = gaze * f.look.yaw + .12 * drift * w.idle;
    const local = clamp(worldYaw - facing, -.98, .98);
    const chin = live ? -.075 * voice + .02 * sin(t * 2.1) * talk : -.03 * talk;
    head.rotation.set(
      nod + gaze * f.look.pitch * .8 + chin + .2 * beat * yes - pitch,
      local * (1 - away) * (1 - .82 * think * 1) * (1 - .35 * going) - .62 * think,
      tilt + .012 * breath, 'YXZ');
    const cycle = t % 4.7, blink = live ? Math.max(bell((cycle - 3.9) / .075), .9 * bell((cycle - 1.3) / .07) * Number(sin(t * .21) > .3)) : 0;
    eye.lid.value = limit(.15 + .27 * think + .1 * yes + .05 * talk + blink);
    eye.gaze.value.set(clamp((worldYaw - facing - local) * 1.2 + .1 * (live ? sin(Math.floor(t * .9) * 7.3) : 0) * w.idle, -.7, .7) - .5 * think,
      -.35 * think);

    // ── Light
    tint.copy(warm).lerp(amber, wait).lerp(mint, yes);
    const lit = settled * (1 - ease(away, 0, .7));
    // One journey drives the dial and the floor.
    let journey: number;
    if (f.mood === 'approved') journey = live ? ease(phase, .1, 1.5) : 1;
    else if (f.mood === 'needs-you') journey = live ? .62 * ease(phase, 0, 1.2) : .62;
    else if (f.mood === 'thinking') journey = live ? .5 - .5 * cos(phase * .75) : .55;
    else if (f.mood === 'listening') journey = live ? 1 - .93 * ease(phase, 0, .8) : .07;
    else journey = live ? ease((t * .115) % 1, .02, .72) : 1;
    const wane = f.mood === 'idle' || f.mood === 'speaking' ? (live ? 1 - ease((t * .115) % 1, .9, 1) : 1) : 1;
    floorTrail.head.value = Math.max(.001, journey);
    floorTrail.level.value = 1.6 * mapped * wane * (1 - .3 * f.night) * (1 - .55 * going);
    dialTrail.head.value = Math.max(.001, journey);
    dialTrail.level.value = lit * wane * (.75 + .8 * yes + .35 * think);
    along(route.path, journey, tmp);
    walker.position.set(tmp.x, .003, -tmp.y);
    floor.visible = mapped > .01;
    walker.visible = mapped > .02;
    walker.scale.setScalar(.0036 * Math.max(.001, mapped) * (.4 + .6 * wane) * (1 + .7 * think + .5 * yes + .5 * wait * (live ? .5 + .5 * sin(t * 3) : .5)));
    walker.signal(wait, yes);
    along(etched.path, journey, tmp);
    glint.position.set(tmp.x, tmp.y, .0092);
    glint.scale.setScalar(.0021 * Math.max(.001, lit) * (1 + .5 * think + .8 * yes));
    glint.signal(wait, yes);
    lensLight.scale.setScalar(.0026 * Math.max(.001, lit) * (1 + .5 * voice));
    lensLight.signal(wait, yes);
    if (dt > 0) bezelTurn = damp(bezelTurn, think * ratchet * .13 + yes * .52 + wait * -.26, 9, dt);
    else bezelTurn = think * .13 + yes * .52 - wait * .26;
    bezel.rotation.z = bezelTurn;

    voiceGlow.level.value = lit * (.95 * voice + .1 * talk) + .05 * lit * (1 + breath);
    voiceGlow.dark.value = away;
    const climb = ease(f.presence, .4, .74);
    voiceGlow.spark.value = f.presence < 1 ? lerp(-.24, -.04, climb) : live ? -.15 + .07 * sin(t * .9) : -.08;
    voiceGlow.heat.value = f.presence < 1 ? 1 : lit * (.16 + .2 * think);

    plan.reveal.value = mapped;
    plan.level.value = mapped * (.5 - .12 * f.night) * (1 - .55 * going) * (1 - .3 * hear);
    plan.pulse.value = hear * Number(live) + .35 * talk * voice;
    plan.clock.value = t;

    // ── World positions the light needs
    root.updateWorldMatrix(true, false);
    figure.updateMatrixWorld(true);
    root.worldToLocal(lamp.setFromMatrixPosition(lensLight.matrixWorld));
    beam.source.value.copy(lamp);
    beam.target.value.copy(walker.position).add(floor.position);
    beam.focus.value = .9 * think + .8 * hear + .55 * wait;
    beam.level.value = mapped * (.46 - .06 * f.night) * (1 - .6 * going) * (1 - .35 * hear) * (1 + .5 * voice);
    beam.clock.value = t;
    fan.visible = beam.level.value > .01;
    spill.position.copy(lamp);
    spill.material.opacity = .5 * lit * (1 + .4 * voice);
    spill.material.color.copy(tint);

    root.worldToLocal(palmAt.set(0, -.07, .02).applyMatrix4(right.hand.matrixWorld));
    const rise = live && f.mood === 'needs-you' ? ease(phase, .1, 1.1) : ease(wait, .1, .9);
    palmAt.y += .15 + (live ? .012 * sin(t * 2.2) : 0);
    request.position.lerpVectors(lamp, palmAt, rise);
    request.position.y += .06 * sin(pi * rise);
    request.visible = wait > .02;
    request.scale.setScalar(.0125 * Math.max(.001, wait) * (1 + (live ? .1 * sin(t * 3) : 0)));
    request.signal(1, 0);
    requestHalo.position.copy(request.position);
    requestHalo.material.opacity = .55 * wait;
  } };
}
