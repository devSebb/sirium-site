import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Enamel, Hair, Gold, type Point } from './etch';
import { bell, cos, cut, limit, pi, piping, sin } from './form';
import { ring } from './instrument';
import { projection, type Finish } from './projection';
import { sculpt, type Bust } from './sculpt';

const { lerp, smoothstep, damp } = MathUtils;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/** Opaque woven cloth which assembles from the floor with the rest of her, and keeps a warm edge. */
function fabric(m: Finish, color: number, roughness: number, glowing: number, sway?: { value: number }) {
  const material = finish(color, roughness, .02, color, glowing);
  material.side = DoubleSide;
  material.customProgramCacheKey = () => (sway ? 'swifts-swing' : 'swifts-cloth');
  material.onBeforeCompile = shader => {
    shader.uniforms.toRig = m.shared.toRig;
    shader.uniforms.uTop = m.shared.top;
    shader.uniforms.uDusk = m.shared.dusk;
    if (sway) shader.uniforms.uSway = sway;
    shader.vertexShader = 'uniform mat4 toRig; varying float vHeight; varying vec3 vCloth;\n' +
      (sway ? 'uniform float uSway;\n' : '') + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       ${sway ? 'float swing = 1.-smoothstep(.93,1.23,position.y); transformed.x -= uSway*swing*swing; transformed.z -= .55*abs(uSway)*swing*swing;' : ''}
       vHeight = (toRig * modelMatrix * vec4(transformed,1.)).y; vCloth = position;`);
    shader.fragmentShader = 'uniform float uTop, uDusk; varying float vHeight; varying vec3 vCloth;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vHeight > uTop) discard;
        float warp = sin(vCloth.x*900.+vCloth.z*900.)*sin(vCloth.y*900.);
        float fade = 1.-smoothstep(1.,3.,fwidth(vCloth.y*900.));
        diffuseColor.rgb *= 1. + .13*warp*fade + .06*sin(vCloth.y*71.+vCloth.x*53.)*sin(vCloth.z*67.);`)
      .replace('#include <opaque_fragment>',
        `float rim = pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),3.);
         outgoingLight += vec3(1.,.48,.14)*rim*(.2+.18*uDusk) + diffuseColor.rgb*uDusk*.16;
         outgoingLight += vec3(1.,.72,.35)*exp(-abs(uTop-vHeight)*70.)*step(uTop,1.9);
         #include <opaque_fragment>`);
  };
  return material;
}

/** A soft tube through a few joints, re-posed in place. Used for sleeves and the wide pleated legs. */
function loft(parent: Group, material: MeshStandardMaterial, joints: number, rows: number, sides: number, pleat = 0, folds = .02) {
  const positions = new Float32Array((rows + 1) * sides * 3);
  const index: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) {
    const a = j * sides + i, b = j * sides + (i + 1) % sides;
    index.push(a, b, b + sides, a, b + sides, a + sides);
  }
  const geometry = new BufferGeometry();
  const attribute = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', attribute);
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const centre = V(), tangent = V(), front = V(), side = V(), before = V(), after = V();
  const at = (p: Vector3[], s: number, out: Vector3) => {
    const i = Math.min(joints - 2, Math.floor(s)), k = s - i;
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(joints - 1, i + 2)];
    const k2 = k * k, k3 = k2 * k;
    const f = (a0: number, b0: number, c0: number, d0: number) =>
      .5 * (2 * b0 + (c0 - a0) * k + (2 * a0 - 5 * b0 + 4 * c0 - d0) * k2 + (3 * b0 - a0 - 3 * c0 + d0) * k3);
    return out.set(f(a.x, b.x, c.x, d.x), f(a.y, b.y, c.y, d.y), f(a.z, b.z, c.z, d.z));
  };
  return (points: Vector3[], radii: number[], depth = 1) => {
    for (let j = 0; j <= rows; j++) {
      const v = j / rows, s = v * (joints - 1);
      at(points, s, centre);
      at(points, Math.max(0, s - .06), before);
      at(points, Math.min(joints - 1, s + .06), after);
      tangent.subVectors(after, before).normalize();
      front.set(0, 0, 1).addScaledVector(tangent, -tangent.z).normalize();
      side.crossVectors(tangent, front);
      const i0 = Math.min(joints - 2, Math.floor(s));
      const r = lerp(radii[i0], radii[i0 + 1], s - i0);
      for (let i = 0; i < sides; i++) {
        const a = i / sides * 2 * pi;
        // Sharp accordion creases open towards the hem, sleeves gather at the elbow.
        const fold = pleat
          ? 1 + pleat * (.25 + .75 * v) * (Math.abs(sin(a * 6)) - .6)
          : 1 + folds * sin(v * 47 + a * 2) * bell((v - .53) / .17);
        const c = cos(a) * r * fold * depth, t = sin(a) * r * fold;
        const n = (j * sides + i) * 3;
        positions[n] = centre.x + front.x * c + side.x * t;
        positions[n + 1] = centre.y + front.y * c + side.y * t;
        positions[n + 2] = centre.z + front.z * c + side.z * t;
      }
    }
    attribute.needsUpdate = true;
    geometry.computeVertexNormals();
  };
}

function merged(parent: Group, material: Mesh['material'], build: (bin: Group) => void) {
  const bin = new Group();
  build(bin);
  const parts = bin.children.map(child => {
    const mesh = child as Mesh;
    mesh.updateMatrix();
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g.computeVertexNormals();
    return g;
  });
  const result = new Mesh(mergeGeometries(parts)!, material);
  parts.forEach(p => p.dispose());
  parent.add(result);
  return result;
}

/** Jacket surface. Angle 0 is centre front, positive towards +X. */
const TORSO = [
  // y, half width, half depth, centre z
  [.93, .205, .15, -.012], [1.01, .172, .122, -.012], [1.1, .147, .107, -.006], [1.2, .158, .119, .002],
  [1.29, .179, .13, .006], [1.37, .2, .114, -.004], [1.415, .187, .094, -.012], [1.45, .125, .076, -.017],
  [1.47, .068, .066, -.016],
];
function shell(a: number, y: number, lift = 0): Vector3 {
  let k = 0;
  while (k < TORSO.length - 2 && y > TORSO[k + 1][0]) k++;
  const p = TORSO[k], q = TORSO[k + 1], t = limit((y - p[0]) / (q[0] - p[0]));
  const flare = 1 - smoothstep(y, .93, 1.11);
  const ripple = 1 + .045 * flare * cos(5 * a + .7);
  return V(sin(a) * (lerp(p[1], q[1], t) + lift) * ripple, y - .025 * flare * sin(a),
    lerp(p[3], q[3], t) + cos(a) * (lerp(p[2], q[2], t) + lift) * ripple);
}
const gap = (y: number) => .34 + .19 * bell((y - 1.45) / .12) + .14 * (1 - smoothstep(y, .93, 1.1));

function sheet(cols: number, rows: number, draw: (u: number, v: number) => Vector3) {
  const p: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const q = draw(i / cols, j / rows);
    p.push(q.x, q.y, q.z);
    if (i === cols || j === rows) continue;
    const a = j * (cols + 1) + i;
    index.push(a, a + 1, a + cols + 2, a, a + cols + 2, a + cols + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function jacket(body: Group, m: Finish, sway: { value: number }) {
  const rust = fabric(m, 0x70321a, .88, .16, sway);
  const thread = fabric(m, 0xe0a050, .55, .42, sway);
  const tee = fabric(m, 0x33211a, .9, .15);
  body.add(new Mesh(cut([[.99, .14, .098, -.008], [1.1, .134, .094, -.006], [1.22, .148, .11, .002],
    [1.31, .158, .116, .004], [1.39, .145, .096, -.008], [1.44, .09, .066, -.014], [1.462, .057, .055, -.012]],
    (p, a) => p.y -= .022 * Math.max(0, cos(a)) ** 8 * limit((p.y - 1.4) / .06), 48, 3), tee));
  const across = (u: number, y: number) => gap(y) + (2 * pi - 2 * gap(y)) * u;
  body.add(new Mesh(sheet(80, 36, (u, v) => {
    const y = .93 + .54 * v;
    return shell(across(u, y), y);
  }), rust));
  // Turned pointed collar.
  for (const s of [-1, 1]) {
    const inner = [V(s * .043, 1.478, .035), V(s * .048, 1.44, .09), V(s * .058, 1.395, .122)];
    const outer = [V(s * .07, 1.482, .02), V(s * .136, 1.432, .085), V(s * .1, 1.36, .14)];
    const a = V(), b = V();
    const blend = (list: Vector3[], v: number, out: Vector3) =>
      v < .5 ? out.lerpVectors(list[0], list[1], v * 2) : out.lerpVectors(list[1], list[2], v * 2 - 1);
    const flap = (u: number, v: number) => blend(inner, v, a).lerp(blend(outer, v, b), u).add(V(0, 0, .008 * sin(pi * u)));
    body.add(new Mesh(sheet(8, 16, flap), rust));
  }
  body.add(new Mesh(cut([[1.45, .069, .066, -.016], [1.487, .058, .058, -.018]],
    (p, a) => { if (cos(a) > .55) p.y -= .03 * (cos(a) - .55); }, 40, 1), rust));
  const pocket = (u: number, v: number, lift = .004) => {
    const a = .5 + .56 * u;
    const low = 1.225 + .022 * Math.abs(u * 2 - 1);
    return shell(a, lerp(low, 1.322, v), lift);
  };
  body.add(new Mesh(sheet(14, 8, (u, v) => pocket(u, v)), rust));
  merged(body, thread, bin => {
    const line = (w: number, trace: (t: number) => Vector3, n = 18) =>
      piping(bin, thread, w, ...Array.from({ length: n + 1 }, (_, i) => trace(i / n).toArray()));
    for (const s of [-1, 1]) {
      for (const inset of [0, .08]) line(inset ? .0013 : .0026, t => {
        const y = .93 + .52 * t;
        return shell(s * (gap(y) + inset), y, .003);
      });
      line(.0014, t => shell(s * (.85 + .25 * t), 1.0 + .38 * t, .002));
      line(.0014, t => shell(s * (.5 + 1.1 * t), 1.4 + .035 * sin(pi * t), .003));
      // Collar edges.
      const corners = [[s * .07, 1.482, .022], [s * .136, 1.432, .087], [s * .1, 1.36, .142], [s * .058, 1.395, .124]];
      for (let i = 0; i < 3; i++) piping(bin, thread, .0018, corners[i], corners[i + 1]);
    }
    for (const y of [.944, .982]) line(y < .96 ? .0024 : .0015, t => shell(across(t, y), y, .003), 56);
    for (const lift of [0, .12]) {
      line(.0013, t => pocket(lift + t * (1 - 2 * lift), lift, .006));
      line(.0013, t => pocket(lift + t * (1 - 2 * lift), 1 - lift, .006));
      line(.0013, t => pocket(lift, lift + t * (1 - 2 * lift), .006), 8);
      line(.0013, t => pocket(1 - lift, lift + t * (1 - 2 * lift), .006), 8);
    }
    for (const y of [1.05, 1.15, 1.25]) {
      const button = new Mesh(new SphereGeometry(.0065, 10, 8), thread);
      button.position.copy(shell(-gap(y) - .04, y, .004));
      bin.add(button);
    }
  });
}

/** A relaxed, open hand. Fingers +Y, palm +Z. `thumb` is the side of the thumb. */
function hand(parent: Group, m: Finish, thumb: number, open: number) {
  const group = new Group();
  parent.add(group);
  merged(group, m.face, bin => {
    bin.add(new Mesh(cut([[-.012, .021, .015], [.012, .027, .016], [.045, .038, .015], [.075, .036, .011],
      [.086, .026, .008], [.089, 0, 0]], undefined, 20), m.face));
    for (let i = 0; i < 4; i++) {
      const slot = (1.5 - i) * thumb; // index sits beside the thumb
      const length = [.068, .076, .072, .056][i];
      const curl = (.006 + .007 * i) * open;
      const finger = new Mesh(cut([[0, .0092, .0092], [length * .36, .0082, .0082, curl * .3],
        [length * .68, .0072, .007, curl], [length * .92, .0062, .006, curl * 1.9], [length, 0, 0, curl * 2.2]],
        undefined, 12, 3), m.face);
      finger.position.set(slot * .0182, .077, 0);
      finger.rotation.z = -slot * .085;
      bin.add(finger);
    }
    piping(bin, m.face, .0105, [thumb * .022, .012, .004], [thumb * .044, .042, .014], [thumb * .056, .07, .022]);
    const tip = new Mesh(new SphereGeometry(.0094, 10, 8), m.face);
    tip.position.set(thumb * .056, .07, .022);
    bin.add(tip);
  });
  return group;
}

/** Short, swept, tousled pixie cut, lock by lock in the sculptor's millimetres. */
function pixie(b: Bust, pen: Engraving) {
  const { skull, height } = b;
  const hairline = (a: number) => {
    const d = Math.abs(a);
    const keys = [[0, 207], [.55, 201], [1, 176], [1.25, 143], [1.45, 152], [1.85, 147], [2.15, 112], [2.6, 90], [pi, 84]];
    let k = 0;
    while (k < keys.length - 2 && d > keys[k + 1][0]) k++;
    return lerp(keys[k][1], keys[k + 1][1], limit((d - keys[k][0]) / (keys[k + 1][0] - keys[k][0])));
  };
  const crown = (a: number, v: number, lift: number): Point => {
    const h = hairline(a), theta = v * pi * .5, y = h + (height - h) * sin(theta);
    const [x, , z] = skull(a, y);
    const r = (2.5 + 11 * (1 - (1 - v) ** 4) + lift) * cos(theta);
    return [x + r * sin(a), y + 12 * v + lift * sin(theta), z + r * cos(a)];
  };
  pen.patch(Hair, 80, 16, (u, v) => crown((u * 2 - 1) * pi, v, .6 * sin(31 * u * pi + 9 * v)), 96, true);
  const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i < 112; i++) {
    const a = ((i * .618034) % 1 * 2 - 1) * pi, v = .03 + .9 * ((i * .381966 + hash(i) * .1) % 1);
    // Locks travel back and round the head, with their tips flicking free.
    const turn = (a < -.2 ? -1 : 1) * (.34 + .18 * hash(i + 3));
    const flick = 3 + 13 * hash(i + 7) * v;
    const at = (t: number): Point => crown(a + turn * t, limit(v + (.17 - .19 * limit((Math.abs(a) - 1.6))) * t),
      1.5 + 5 * sin(pi * t) + flick * t * t * t);
    pen.stroke(Hair, [at(0), at(.33), at(.67), at(1)], 4.2 + 2.6 * hash(i + 1), 2.8, .65, [sin(a), .5, cos(a)], 4, 9);
  }
  // The lifted forelock, combed up from the brow and over to one side.
  for (let i = 0; i < 24; i++) {
    const t = i / 23, x = -42 + 78 * t, f = hash(i + 40);
    pen.stroke(Hair, [[x * .8 + 8, 204 - 12 * t * t, 66 - 20 * t * t], [x * .9 - 5, 237 + 9 * f, 72 - 22 * t],
      [x - 24, 254 + 14 * f - 7 * t, 36 - 24 * t], [x - 40, 248 + 25 * f - 10 * t, -12 - 34 * f]],
      5 + 3 * f, 3.4, .7, [0, .7, 1], 4, 16);
  }
  // Feathery points break the outline: spiky at the crown, soft at the nape.
  for (let i = 0; i < 34; i++) {
    const a = (hash(i + 140) * 2 - 1) * 2.9, v = .5 + .45 * hash(i + 150), high = 16 + 17 * hash(i + 160);
    pen.stroke(Hair, [crown(a, v, 3), crown(a - .12, limit(v + .06), high * .7), crown(a - .3, limit(v + .04), high)],
      4.2, 2.4, .9, [sin(a), .4, cos(a)], 3, 9);
  }
  for (let i = 0; i < 44; i++) {
    const a = (hash(i + 80) * 2 - 1) * 2.8, v = .4 + .55 * hash(i + 90);
    const p = crown(a, v, 4), q = crown(a + .2, limit(v + .08), 18 + 14 * hash(i));
    const tip = crown(a + .42, limit(v + .05), 25 + 18 * hash(i + 2));
    pen.stroke(i % 5 ? Hair : Gold, [p, q, tip], .8, .8, .8, [0, 1, 0], 1, 8);
  }
  for (const s of [-1, 1]) {
    pen.stroke(Hair, [[s * 66, 176, 36], [s * 76, 157, 20], [s * 73, 132, 25], [s * 71, 112, 28]], 3.5, 2, .7, [s, 0, 0], 4, 14);
    // Ear stud and, on one cheek, a little mole.
    pen.stroke(Gold, [[s * 76, 98, 5], [s * 79, 98, 7], [s * 80, 98, 9]], 3.2, 3.2, .4, [s, 0, 0]);
  }
  const mole = b.surface(39, 108, .5);
  pen.stroke(Enamel, [[mole[0], mole[1] - 1.6, mole[2]], mole, [mole[0], mole[1] + 1.6, mole[2]]], 1.5, .8, .4);
}

/** Folded paper-metal swift: nose +Z, up +Y. Facet tones are baked into the vertices. */
function swiftParts() {
  const make = (faces: [number[], number[], number[], number][]) => {
    const p: number[] = [], c: number[] = [], tint = new Color();
    for (const [a, b, d, hex] of faces) {
      tint.setHex(hex);
      p.push(...a, ...b, ...d);
      for (let i = 0; i < 3; i++) c.push(tint.r, tint.g, tint.b);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setAttribute('color', new Float32BufferAttribute(c, 3));
    return g;
  };
  const nose = [0, .01, .34], crest = [0, .085, .06], keel = [0, -.075, .06], rump = [0, .01, -.2];
  const left = [.062, .005, .07], right = [-.062, .005, .07];
  const body = make([
    [nose, crest, left, 0xfff0c4], [nose, right, crest, 0xffd276], [nose, left, keel, 0xc98a32], [nose, keel, right, 0x8f561d],
    [left, crest, rump, 0xf0b552], [crest, right, rump, 0xd59a3e], [left, rump, keel, 0x9a6224], [right, keel, rump, 0x754416],
    [rump, [.035, .012, -.2], [.2, .025, -.62], 0xffd885], [rump, [.2, .025, -.62], [.015, -.012, -.27], 0x9a6224],
    [[-.035, .012, -.2], rump, [-.2, .025, -.62], 0xeab04e], [[-.2, .025, -.62], rump, [-.015, -.012, -.27], 0x84501b],
  ]);
  // One sickle wing along +X: a lit leading fold over two shadowed sheets.
  const lead = [[.02, 0, .16], [.2, .045, .2], [.43, .06, .11], [.64, .045, -.08], [.82, .02, -.36]];
  const fold = [[.03, .012, .05], [.21, .018, .075], [.4, .026, .005], [.6, .024, -.15], [.82, .02, -.36]];
  const trail = [[.025, 0, -.12], [.19, -.005, -.065], [.37, .002, -.11], [.57, .008, -.22], [.82, .02, -.36]];
  const faces: [number[], number[], number[], number][] = [];
  for (let i = 0; i < 4; i++) {
    faces.push([lead[i], lead[i + 1], fold[i + 1], i % 2 ? 0xfff4cf : 0xffe29a], [lead[i], fold[i + 1], fold[i], 0xf6c163],
      [fold[i], fold[i + 1], trail[i + 1], i % 2 ? 0xc4832d : 0xa86b22], [fold[i], trail[i + 1], trail[i], i % 2 ? 0x8d571c : 0xb77828]);
  }
  const wing = make(faces);
  const other = wing.clone().applyMatrix4(new Matrix4().makeScale(-1, 1, 1));
  return [body, wing, other];
}

const COUNT = 7;

export function create(): Candidate {
  const root = new Group(), figure = new Group(), lower = new Group(), upper = new Group(), head = new Group();
  root.add(figure);
  figure.add(lower, upper);
  upper.add(head);
  const m = projection('slice', .017, .98);
  m.shared.body.value.setHex(0xc96f2e);
  const sway = { value: .03 };
  const walnut = fabric(m, 0x3d1e14, .84, .2);
  const ivory = fabric(m, 0xeadcc0, .6, .16);
  const gum = fabric(m, 0xa8713c, .8, .15);
  const rust = fabric(m, 0x70321a, .88, .16);
  const honey = fabric(m, 0xe0a050, .55, .4);

  jacket(upper, m, sway);
  const neck = new Mesh(cut([[1.418, .075, .06, -.02], [1.458, .052, .051, -.02], [1.505, .045, .045, -.011],
    [1.56, .045, .044, -.003], [1.605, .036, .035, .004]], undefined, 48, 5), m.face);
  upper.add(neck);

  head.position.set(0, 1.499, .003);
  head.scale.set(.98, .965, .98);
  const pen = new Engraving();
  const bust = sculpt('index', pen);
  pixie(bust, pen);
  const action = pen.mount(head, m, 0, false);

  // Waist and hips under the trouser legs.
  lower.add(new Mesh(cut([[.905, .02, .02], [.935, .1, .065], [.965, .138, .086, -.006], [1.0, .132, .092, -.008],
    [1.055, .128, .09, -.006]], (p, a) => { p.z *= 1 + .02 * Math.abs(sin(9 * a)); }, 56, 3), walnut));
  lower.add(new Mesh(cut([[1.013, .136, .1, -.007], [1.056, .133, .098, -.006]], undefined, 48, 1), walnut));

  const legs = [1, -1].map(side => {
    const set = loft(lower, walnut, 5, 32, 48, .16);
    const points = [V(side * .055, 1.035), V(side * .074, .87), V(), V(), V()];
    const shoe = new Group();
    figure.add(shoe);
    merged(shoe, ivory, bin => {
      bin.add(new Mesh(cut([[.018, .052, .122, .032], [.045, .05, .117, .028], [.066, .045, .09, .014],
        [.086, .037, .056, -.018], [.108, .034, .044, -.03], [.11, 0, 0, -.03]], undefined, 32), ivory));
      for (let i = 0; i < 4; i++) {
        const z = .035 + i * .019, y = .091 - i * .008;
        piping(bin, ivory, .0028, [-.028, y - .01, z], [0, y + .006, z + .012], [.028, y - .01, z]);
        piping(bin, ivory, .0028, [.028, y - .01, z], [0, y + .008, z + .012], [-.028, y - .01, z]);
      }
    });
    shoe.add(new Mesh(cut([[0, 0, 0, .032], [.002, .05, .122, .032], [.02, .056, .129, .032], [.024, .052, .124, .032],
      [.026, 0, 0, .032]], undefined, 32), gum));
    return { side, set, points, shoe };
  });
  const legRadii = [.078, .098, .093, .105, .124];

  const arms = [1, -1].map(side => {
    const set = loft(upper, rust, 5, 34, 24, 0, .07);
    const cuff = loft(upper, rust, 2, 3, 24);
    const stitch = loft(upper, honey, 2, 1, 24);
    const forearm = loft(upper, m.face as unknown as MeshStandardMaterial, 3, 12, 20, 0, 0);
    const palm = hand(upper, m, -side, side > 0 ? .7 : 1.3);
    return {
      side, set, cuff, stitch, forearm, palm,
      shoulder: V(side * .165, 1.392, -.012), elbow: V(), wrist: V(), fingers: V(), normal: V(),
      points: [V(side * .11, 1.385, -.016), V(), V(), V(), V()], end: [V(), V()], edge: [V(), V()], skin: [V(), V(), V()],
    };
  });

  // The folded wing that lifts out of the shoulder seam.
  const [bodyShape, wingShape, otherShape] = swiftParts();
  const metal = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: false });
  const seam = new Group();
  seam.position.set(.135, 1.43, .012);
  upper.add(seam);
  const pinion = new Mesh(wingShape, metal);
  pinion.scale.set(.19, .42, .15);
  seam.add(pinion);
  const pinion2 = new Mesh(wingShape, metal);
  pinion2.scale.set(.14, .3, .12);
  pinion2.position.set(-.012, -.004, .035);
  seam.add(pinion2);
  piping(seam, honey, .0026, [-.02, 0, -.06], [.015, .012, 0], [.05, -.008, .065]);

  const flock = [bodyShape, wingShape, otherShape].map(g => {
    const mesh = new InstancedMesh(g, metal, COUNT);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color(1, 1, 1));
    for (let i = 1; i < COUNT; i++) mesh.setColorAt(i, new Color(1, 1, 1));
    mesh.frustumCulled = false;
    figure.add(mesh);
    return mesh;
  });
  const birds = Array.from({ length: COUNT }, () => ({ at: V(), next: V(), size: 0 }));
  const sparks = Array.from({ length: COUNT }, () => {
    const s = glow(TONE.light, .13, .25);
    figure.add(s);
    return s;
  });

  // A calligrapher's stroke from the seam through the flock: broad in the turn, hair-thin at the tips.
  const STEPS = 96;
  const ink = [0, 1].map(k => {
    const xyz = new Float32Array((STEPS + 1) * 6), tone = new Float32Array((STEPS + 1) * 6);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(xyz, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(tone, 3).setUsage(DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < STEPS; i++) index.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
    g.setIndex(index);
    const material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: false,
      transparent: true, opacity: k ? .5 : .88, depthWrite: false });
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    figure.add(mesh);
    return { g, xyz, tone, material };
  });

  const surround = ring(.375, .0032, TONE.brass);
  surround.position.y = .006;
  const floorSpark = glow(TONE.light, .18, .6);
  const halo = glow(0xffa84e, 1.0, .14);
  halo.position.set(0, 1.55, -.14);
  halo.material.blending = AdditiveBlending;
  root.add(surround, floorSpark, halo);

  const project = () => { m.shared.toRig.value.copy(root.matrixWorld).invert(); };
  figure.traverse(node => {
    if (node instanceof Mesh && !(node.material instanceof MeshBasicMaterial)) node.onBeforeRender = project;
  });

  const seamPoint = V(), spot = V(), other = V(), tipPoint = V(), dir = V(), side3 = V(), basisX = V(), basisY = V(), basisZ = V();
  const basis = new Matrix4(), dummy = new Object3D();
  const gold = new Color(1, 1, 1), amber = new Color(1.05, .72, .28), mint = new Color(.42, 1.2, 1.15), tint = new Color();
  const inkGold = new Color(0xffc45e), inkAmber = new Color(TONE.amber), inkMint = new Color(TONE.mint), inkTint = new Color();
  // The open spiral she sends them along, from the seam, past her cheek and up above her palm.
  const spiral = [[.165, 1.45, .03], [.245, 1.52, .13], [.335, 1.575, .12], [.34, 1.665, .02], [.245, 1.73, .03],
    [.285, 1.79, .12], [.43, 1.775, .06]].map(p => V(...p as [number, number, number]));
  const along = (s: number, out: Vector3) => {
    const x = limit(s) * (spiral.length - 1), i = Math.min(spiral.length - 2, Math.floor(x)), k = x - i;
    const a = spiral[Math.max(0, i - 1)], b = spiral[i], c = spiral[i + 1], d = spiral[Math.min(spiral.length - 1, i + 2)];
    const k2 = k * k, k3 = k2 * k;
    const f = (a0: number, b0: number, c0: number, d0: number) =>
      .5 * (2 * b0 + (c0 - a0) * k + (2 * a0 - 5 * b0 + 4 * c0 - d0) * k2 + (3 * b0 - a0 - 3 * c0 + d0) * k3);
    return out.set(f(a.x, b.x, c.x, d.x), f(a.y, b.y, c.y, d.y), f(a.z, b.z, c.z, d.z));
  };
  const inside = (p: Vector3, radius: number, top: number) => {
    const r = Math.hypot(p.x, p.z);
    if (r > radius) { p.x *= radius / r; p.z *= radius / r; }
    p.y = Math.min(p.y, top);
  };
  let walk = 0, speed = 0, phase = 0, previous: Mood = 'idle';

  return { root, update(f) {
    const w = f.weight, ask = w['needs-you'], yes = w.approved, away = w.unbound, listen = w.listening, think = w.thinking, talk = w.speaking;
    const live = !f.reduced, t = live ? f.time : 0;
    const voice = talk * (live ? f.voice : .5);
    if (previous !== f.mood) phase = 0;
    previous = f.mood;
    phase = live ? phase + f.dt : 1.1;
    const breath = sin(t * 1.7), key = live ? f.beat : 0;
    const look = f.look;

    // Departure: she turns, strides off and dissolves. Reduced motion holds the first steps.
    const gone = live && f.mood === 'unbound' ? smoothstep(phase, 3.2, 4.2) * smoothstep(away, .5, .98) : 0;
    const present = smoothstep(f.presence, 0, .75) * (1 - gone);
    root.visible = f.presence > 0;
    figure.visible = f.presence > .01;
    m.shared.top.value = present >= .995 ? 2 : present * 1.86;
    m.shared.clock.value = t;
    m.shared.dusk.value = f.night;
    m.shared.voice.value = voice * .25;
    action.value = think + .5 * ask;
    head.visible = present > .9;
    seam.visible = present > .79;

    const moving = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
    speed = f.dt > 0 && live ? damp(speed, moving, 10, f.dt) : moving;
    const stroll = Math.max(speed, away);
    walk += live ? stroll * f.dt * 6.4 : 0;
    const gait = live ? walk : .8;

    // Mid-turn stance: weight on the forward foot, the trailing heel lifted.
    const turning = live ? sin(t * .56) : .3;
    figure.rotation.y = .035 * turning * (1 - away) - 2.55 * away - .3 * (1 - smoothstep(f.presence, 0, 1));
    figure.position.z = -.16 * away;
    figure.position.y = .006;
    const bob = .004 * breath * (1 - stroll) + .012 * Math.abs(sin(gait)) * stroll - .012 * key * yes;
    lower.position.set(.012 * turning * (1 - stroll), bob, 0);
    lower.rotation.y = -.14 * (1 - stroll) + .07 * sin(gait) * stroll;
    upper.position.set(lower.position.x, bob, .007 * listen);
    upper.rotation.set(.03 * listen + .025 * think + .04 * key * yes - .012 * breath * .5,
      .1 * (1 - away) + .045 * turning - .06 * listen - .06 * sin(gait) * stroll, -.018 - .012 * breath * .3 + .02 * think);
    upper.position.x += 1.0 * sin(upper.rotation.z);
    upper.position.z -= 1.0 * sin(upper.rotation.x);
    sway.value = .028 + .012 * sin(t * 1.3 + 1) * (live ? 1 : 0) + .018 * stroll * sin(gait) + .012 * talk * sin(t * 2.6);

    for (const leg of legs) {
      const s = leg.side;
      const step = sin(gait + (s > 0 ? 0 : pi)), lift = Math.max(0, cos(gait + (s > 0 ? 0 : pi)));
      const fx = lerp(s > 0 ? .17 : -.205, s * .095, stroll);
      const fz = lerp(s > 0 ? .13 : -.17, .19 * step, stroll);
      const heel = lerp(s > 0 ? -.05 : .62 + .05 * turning, lift * .45 - .14 * Math.max(0, step), stroll);
      const fy = lerp(0, .06 * lift, stroll);
      leg.shoe.position.set(fx, fy + Math.max(0, .15 * sin(heel)) + Math.max(0, -.1 * sin(heel)), fz);
      leg.shoe.rotation.set(heel, s > 0 ? .34 * (1 - stroll) : -.3 * (1 - stroll), 0, 'YXZ');
      const ankleY = leg.shoe.position.y + .09;
      const ankleZ = fz - .02;
      const knee = .035 + .08 * lift * stroll + (s < 0 ? .03 * (1 - stroll) : 0);
      leg.points[2].set(lerp(s * .085, fx, .47), .53 + .5 * bob, ankleZ * .46 + knee);
      leg.points[3].set(lerp(s * .085, fx, .77), .3 + .3 * fy, ankleZ * .76 + knee * .3);
      leg.points[4].set(fx - s * .004, ankleY + .005, ankleZ + .012);
      leg.points[1].x = s * .078 + lower.position.x * .5;
      leg.set(leg.points, legRadii, 1.02);
    }

    const flash = live && f.mood === 'approved' ? smoothstep(phase, .02, .25) : 1;
    const tuck = yes * (live && f.mood === 'approved' ? smoothstep(phase, .55, 1.7) : live ? 1 : .45);

    for (const a of arms) {
      const s = a.side;
      if (s > 0) {
        // Offering arm. Each mood gives it a different reach.
        a.elbow.set(.325, 1.345, .03);
        a.wrist.set(.415, 1.49, .09);
        a.fingers.set(.72, .5, .35);
        a.normal.set(-.35, .82, .35);
        const pose = (k: number, e: Point, wr: Point, fi: Point) => {
          if (k <= 0) return;
          a.elbow.x += (e[0] - .325) * k; a.elbow.y += (e[1] - 1.345) * k; a.elbow.z += (e[2] - .03) * k;
          a.wrist.x += (wr[0] - .415) * k; a.wrist.y += (wr[1] - 1.49) * k; a.wrist.z += (wr[2] - .09) * k;
          a.fingers.x += (fi[0] - .72) * k; a.fingers.y += (fi[1] - .5) * k; a.fingers.z += (fi[2] - .35) * k;
        };
        pose(listen, [.29, 1.17, -.02], [.36, 1.02, .12], [.35, -.55, .7]);
        pose(think, [.27, 1.16, .09], [.13, 1.27, .23], [-.6, .75, .15]);
        pose(talk, [.3, 1.22, .08], [.37, 1.26, .23], [.45, .35, .8]);
        pose(ask, [.34, 1.29, .1], [.36, 1.33, .25], [.3, .3, .9]);
        pose(yes, [.27, 1.16, .03], [.3, 1.03, .2], [.2, -.2, .95]);
        pose(stroll, [.25, 1.14, -.02 - .05 * sin(gait)], [.29, .9, .02 - .15 * sin(gait)], [.12, -.98, .1]);
        const phrase = live ? sin(t * 2.3) : .6;
        a.wrist.y += .008 * breath + talk * (.065 * voice + .035 * phrase);
        a.wrist.x += talk * .03 * sin(t * 1.3) * (live ? 1 : 0);
        a.elbow.y += .004 * breath;
      } else {
        const swing = stroll * .16 * sin(gait);
        a.elbow.set(-.285, 1.16, -.055 + swing * .35);
        a.wrist.set(-.39 + .09 * stroll + .05 * listen, .95 - .025 * stroll, .0 + swing + .03 * turning);
        a.fingers.set(-.5 + .4 * stroll, -.82, .22);
        a.normal.set(.45, -.1, .88);
      }
      a.fingers.normalize();
      const elbow = a.points[2].copy(a.elbow);
      a.points[1].lerpVectors(a.shoulder, elbow, .08).y += .004;
      a.points[3].lerpVectors(elbow, a.wrist, .55);
      a.points[4].lerpVectors(elbow, a.wrist, .9);
      a.set(a.points, [.05, .066, .053, .046, .043]);
      a.end[0].lerpVectors(elbow, a.wrist, .8);
      a.end[1].lerpVectors(elbow, a.wrist, .97);
      a.cuff(a.end, [.05, .048]);
      a.edge[0].lerpVectors(elbow, a.wrist, .825);
      a.edge[1].lerpVectors(elbow, a.wrist, .842);
      a.stitch(a.edge, [.0512, .0509]);
      a.skin[0].lerpVectors(elbow, a.wrist, .78);
      a.skin[1].lerpVectors(elbow, a.wrist, .95);
      a.skin[2].copy(a.wrist).addScaledVector(a.fingers, .012);
      a.forearm(a.skin, [.033, .024, .022], .82);
      basisY.copy(a.fingers);
      basisZ.copy(a.normal).addScaledVector(basisY, -a.normal.dot(basisY)).normalize();
      basisX.crossVectors(basisY, basisZ);
      a.palm.quaternion.setFromRotationMatrix(basis.makeBasis(basisX, basisY, basisZ));
      a.palm.position.copy(a.wrist);
      a.palm.visible = a.wrist.y < m.shared.top.value;
    }

    // Head: up and after the flock at rest, round to you when addressed.
    const attend = limit(listen + .85 * talk + ask + .8 * yes);
    const circle = live ? t * 2.1 : .6;
    const eyes = sin(circle);
    const restYaw = .78 + .05 * sin(t * .43) * (live ? 1 : 0);
    const yaw = restYaw * (1 - attend) * (1 - away) + look.yaw * attend + .18 * ask + .08 * think * eyes + .1 * away;
    const pitch = -.2 * (1 - attend) * (1 - away) - .03 * talk + look.pitch * attend - .12 * think
      + .045 * think * cos(circle) + .2 * key * yes + .03 * voice * sin(t * 5);
    head.rotation.set(pitch, yaw - upper.rotation.y, -.11 * listen + .04 * ask - .03 * talk * sin(t * 1.4), 'YXZ');

    // Flock.
    seamPoint.set(.165, 1.435, .025);
    const arm = arms[0];
    tipPoint.copy(arm.wrist).addScaledVector(arm.fingers, .13);
    seam.rotation.set(0, .15, .5 + .09 * breath + .14 * listen + .22 * key - .28 * tuck - .15 * ask);
    pinion2.rotation.z = .18 + .14 * (live ? sin(t * 1.7 - .8) : 0);

    const birdAt = (i: number, time: number, out: Vector3) => {
      const u = i / (COUNT - 1);
      const drift = live ? time : 0;
      along(.1 + .88 * u + .025 * sin(drift * .9 + i * 1.9), out);
      out.x += .009 * sin(drift * 1.3 + i * 2.4);
      out.y += .012 * sin(drift * 1.7 + i * 1.7);
      const blend = (k: number, x: number, y: number, z: number) => { if (k > 0) out.lerp(other.set(x, y, z), k); };
      // Gathered by her ear.
      blend(listen, .17 + .2 * u + .02 * sin(drift * 2 + i), 1.565 + .17 * u + .018 * cos(i * 2.6), .04 + .09 * sin(i * 2.1));
      // Two circle each other. The rest wait along the seam.
      if (think > 0) {
        if (i < 2) {
          const angle = (live ? drift * 2.1 : .6) + i * pi;
          blend(think, .31 + .095 * cos(angle), 1.68 + .062 * sin(angle), .17 + .05 * sin(angle));
        } else blend(think, .15 + .055 * (i - 2), 1.455 + .018 * (i - 2) * (i - 2) * .4 + .03 * (i - 2), -.02 - .02 * i);
      }
      if (talk > 0) {
        const lag = i * .72 - drift * 2.3;
        blend(talk, tipPoint.x - .024 * i + .045 * cos(lag), tipPoint.y + .06 + .052 * i + .035 * sin(lag),
          tipPoint.z - .025 * i + .05 * sin(lag));
      }
      if (ask > 0) {
        if (i === 0) blend(ask, .28, 1.53 + .012 * sin(drift * 2.2), .3);
        else blend(ask, .16 + .035 * i, 1.465 + .046 * i, -.055 - .008 * i);
      }
      // Approval folds them into a neat feathered row on the shoulder seam.
      blend(tuck, .15 + .014 * i, 1.445 + .009 * i, .065 - .022 * i);
      if (away > 0) {
        // The flock goes on ahead. The last one trails behind her shoulder.
        if (i === 0) blend(away, -.19 + .03 * sin(drift * 2), 1.69 + .03 * sin(drift * 3), -.25);
        else blend(away, -.05, 1.45, -.02);
      }
      inside(out, .5, 1.805);
      return out;
    };

    for (let i = 0; i < COUNT; i++) {
      const u = i / (COUNT - 1), bird = birds[i];
      birdAt(i, t, bird.at);
      birdAt(i, t + .07, bird.next);
      const born = smoothstep(f.presence, .5 + .055 * i, .66 + .055 * i);
      let size = (.14 - .065 * u) * born * (1 - .48 * tuck);
      if (i === 0) size *= 1 + .38 * ask + .15 * think;
      if (i === 1) size *= 1 + .15 * think;
      size *= i === 0 ? 1 - gone * .6 : 1 - smoothstep(away, .05, .6);
      // Unfolding: each one lifts out of the seam.
      spot.lerpVectors(seamPoint, bird.at, born);
      bird.size = size;
      dir.subVectors(bird.next, bird.at).multiplyScalar(14);
      // Nose along the spiral, but presented broadside enough to read as a swift.
      const tangentLength = dir.length();
      along(.14 + .88 * u, side3).sub(along(.06 + .88 * u, other)).normalize();
      dir.addScaledVector(side3, Math.max(0, .6 - tangentLength));
      dir.x += .5 + .2 * talk;
      if (i === 0 && ask > .01) dir.lerp(other.set(-.7, .05, .3), ask);
      if (i === 0 && away > .01) dir.lerp(other.set(-.2, .1, -1), away);
      dir.normalize();
      dummy.position.copy(spot);
      dummy.rotation.set(0, 0, 0);
      dummy.lookAt(other.copy(spot).add(dir));
      // Roll the back towards the hall.
      dummy.rotateZ(.25 * sin(t * 1.2 + i) - .15);
      dummy.rotateX(-.55 * (1 - think * .5));
      dummy.scale.setScalar(Math.max(1e-5, size));
      dummy.updateMatrix();
      flock[0].setMatrixAt(i, dummy.matrix);
      const urgent = i === 0 ? ask : 0;
      const beat = live ? sin(t * (5.2 - 2 * listen + 2.4 * urgent) - i * 1.3) : .45;
      const flap = lerp(.18 + .42 * beat, .02, tuck);
      for (let k = 0; k < 2; k++) {
        const hinge = k ? -1 : 1;
        dummy.updateMatrix();
        dummy.rotateZ(hinge * flap);
        dummy.updateMatrix();
        flock[k + 1].setMatrixAt(i, dummy.matrix);
        dummy.rotateZ(-hinge * flap);
      }
      tint.copy(gold).multiplyScalar(1 - .08 * f.night).lerp(amber, urgent).lerp(mint, yes * flash);
      for (const mesh of flock) mesh.setColorAt(i, tint);
      const spark = sparks[i];
      spark.position.copy(spot);
      spark.material.color.setHex(TONE.light).lerp(inkAmber, urgent).lerp(inkMint, yes * flash);
      spark.material.opacity = born * (.1 + .12 * f.night + .5 * urgent + .45 * yes * key + .08 * voice);
      spark.scale.setScalar(Math.max(1e-5, size * (1.3 + 1.3 * urgent)));
      spark.visible = size > .004;
    }
    for (const mesh of flock) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }

    // Ink strokes follow the birds in order, with a second, finer companion winding round them.
    inkTint.copy(inkGold).lerp(inkMint, yes * flash);
    ink.forEach((stroke, k) => {
      stroke.material.opacity = (k ? .5 : .85) * smoothstep(f.presence, .6, 1) * (1 - away) * (1 - .8 * tuck) * (1 - .55 * ask);
      for (let i = 0; i <= STEPS; i++) {
        const u = i / STEPS;
        const x = u * COUNT, j = Math.min(COUNT - 1, Math.floor(x)), q = x - j;
        const a = j === 0 ? seamPoint : birds[j - 1].at, b = birds[j].at;
        const before = j < 2 ? seamPoint : birds[j - 2].at, after = birds[Math.min(COUNT - 1, j + 1)].at;
        const q2 = q * q, q3 = q2 * q;
        const c = (p0: number, p1: number, p2: number, p3: number) =>
          .5 * (2 * p1 + (p2 - p0) * q + (2 * p0 - 5 * p1 + 4 * p2 - p3) * q2 + (3 * p1 - p0 - 3 * p2 + p3) * q3);
        spot.set(c(before.x, a.x, b.x, after.x), c(before.y, a.y, b.y, after.y) - .022 * sin(pi * q), c(before.z, a.z, b.z, after.z) - .02);
        const turn = u * 19 - (live ? t * 1.4 : 0);
        if (k) { spot.x += .025 * sin(turn) * sin(pi * u); spot.y += .02 * cos(turn) * sin(pi * u); }
        const nib = .25 + .75 * Math.abs(sin(u * 10.5 + k * 2 - (live ? t * .7 : 0)));
        const width = (k ? .0022 : .0062) * sin(pi * Math.min(.98, u * .92 + .02)) * nib * (1 - .4 * u);
        const n = i * 6;
        inside(spot, .53, 1.82);
        stroke.xyz[n] = spot.x - width * .6; stroke.xyz[n + 1] = spot.y + width; stroke.xyz[n + 2] = spot.z;
        stroke.xyz[n + 3] = spot.x + width * .6; stroke.xyz[n + 4] = spot.y - width; stroke.xyz[n + 5] = spot.z;
        stroke.tone[n] = inkTint.r; stroke.tone[n + 1] = inkTint.g; stroke.tone[n + 2] = inkTint.b;
        stroke.tone[n + 3] = inkTint.r * .7; stroke.tone[n + 4] = inkTint.g * .55; stroke.tone[n + 5] = inkTint.b * .4;
      }
      stroke.g.attributes.position.needsUpdate = true;
      stroke.g.attributes.color.needsUpdate = true;
    });

    surround.scale.setScalar(.75 + .25 * smoothstep(f.presence, 0, 1) + .06 * listen + .05 * ask);
    floorSpark.position.set(.375 * surround.scale.x * sin(t * .5), .012, .375 * surround.scale.x * cos(t * .5));
    floorSpark.material.opacity = .25 + .3 * smoothstep(f.presence, 0, 1) + .25 * key;
    halo.material.opacity = (.07 + .12 * f.night) * present;
  } };
}
