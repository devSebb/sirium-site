import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, EdgesGeometry, ExtrudeGeometry,
  Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, MathUtils, Mesh, MeshBasicMaterial, Quaternion, Shape,
  TubeGeometry, Vector3, type BufferAttribute, type Material, type MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { finish, TONE as T, type Candidate } from '../kit';
import { add, bell, cos, cut, limit, pi, piping, sin } from './form';
import { ink, light, type Gesture } from './instrument';
import { perform } from './perform';
import type { Finish } from './projection';

const { lerp: mix, smoothstep } = MathUtils;

/** Pitted stone: fine speckle and sedimentary bands, drawn in the surface itself. */
function travertine(color: number, glowLevel = .04) {
  const mat = finish(color, .84, .02, T.brass, glowLevel);
  mat.userData.day = glowLevel;
  mat.customProgramCacheKey = () => 'keystone-stone';
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 stoneP;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n stoneP = position;');
    shader.fragmentShader = 'varying vec3 stoneP;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
       float grit = fract(sin(dot(floor(stoneP*520.), vec3(12.9,78.2,37.7)))*4375.5);
       float band = sin(stoneP.y*430. + sin(stoneP.x*71.+stoneP.z*53.)*1.8);
       diffuseColor.rgb *= .94 + .07*band*band + .08*grit - .3*step(.93,grit);`);
  };
  return mat;
}

/** One draw for each material among a group's still parts. */
function bake(group: Group) {
  const batches = new Map<Material, BufferGeometry[]>();
  for (const child of [...group.children]) {
    if (!(child instanceof Mesh)) continue;
    child.updateMatrix();
    const source = child.geometry as BufferGeometry;
    const g = (source.index ? source.toNonIndexed() : source.clone()).applyMatrix4(child.matrix);
    const list = batches.get(child.material as Material) ?? [];
    batches.set(child.material as Material, [...list, g]);
    group.remove(child);
  }
  for (const [material, list] of batches) add(group, mergeGeometries(list)!, material);
}

/** A bevelled slab standing in XY, centred in depth. */
function slab(shape: Shape, depth: number, bevel = .0012) {
  const g = new ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel,
    bevelSegments: 2, curveSegments: 16,
  });
  g.translate(0, 0, -depth / 2 + bevel);
  return g;
}

function rect(w: number, h: number, door = 0, doorH = 0) {
  const s = new Shape();
  s.moveTo(-w / 2, 0);
  if (door) {
    s.lineTo(-door / 2, 0);
    s.lineTo(-door / 2, doorH - door / 2);
    s.absarc(0, doorH - door / 2, door / 2, pi, 0, true);
    s.lineTo(door / 2, 0);
  }
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h);
  s.lineTo(-w / 2, h);
  return s;
}

/** A radial stone. Angles are measured from the crown, positive toward +X. */
function voussoir(a: number, b: number, inner: number, outer: number) {
  const s = new Shape();
  s.absarc(0, 0, outer, pi / 2 - a, pi / 2 - b, true);
  s.absarc(0, 0, inner, pi / 2 - b, pi / 2 - a, false);
  return s;
}

const ARCH_X = .025, SPRING = .1, INNER = .058, OUTER = .082, GAP = .17;

/** The hall: two lit rooms, galleries, and an arch waiting for its stone. */
function hall(root: Group) {
  const stone = travertine(0xb99a76), pale = travertine(T.travertine, .07);
  const brass = finish(T.brass, .3, .7, T.bronze, .5), gilt = finish(T.gilt, .34, .55, T.bronze, .55);
  const edge = new LineBasicMaterial({ color: T.light, transparent: true, opacity: .4 });
  const stones: BufferGeometry[] = [], pales: BufferGeometry[] = [];
  const put = (list: BufferGeometry[], g: BufferGeometry, x: number, y: number, z: number) => {
    g.translate(x, y, z);
    list.push(g.index ? g.toNonIndexed() : g);
  };
  const box = (list: BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number) =>
    put(list, slab(rect(w, h), d), x, y, z);

  // Platform: walnut bed between two brass lips, with a lit reveal.
  const bed = (w: number, h: number, d: number, y: number, mat: Material) =>
    add(root, slab(rect(w, h), d, .0015), mat, 0, y, 0);
  bed(.55, .01, .172, -.012, finish(T.walnut, .5, .15, T.walnut, .35));
  bed(.562, .004, .182, -.003, brass);
  bed(.556, .0025, .176, -.0145, brass);
  bed(.552, .0012, .183, -.0075, ink(T.light));
  for (let i = -2; i <= 2; i++) add(root, new BoxGeometry(.0009, .0004, .16), ink(T.gilt), i * .105, .0014, 0);

  const panels: MeshBasicMaterial[] = [];
  /** Facades with real arched openings front and back; the lamp sits between them. */
  function room(x: number, z: number, w: number, h: number, d: number, door: number) {
    const lamp = new MeshBasicMaterial({ color: T.light, toneMapped: false, side: DoubleSide });
    panels.push(lamp);
    for (const s of [-1, 1]) {
      // A turned brass reveal and a mullion make the doorway read as a lit interior.
      const face = z + s * (d / 2 + .0004), spring = h * .62 - door / 2;
      const reveal = [[-door / 2, 0], [-door / 2, spring], [-door * .35, spring + door * .36], [0, spring + door / 2],
        [door * .35, spring + door * .36], [door / 2, spring], [door / 2, 0]];
      add(root, new TubeGeometry(new CatmullRomCurve3(reveal.map(([u, v]) => new Vector3(x + u, v, face)), false, 'catmullrom', .15), 40, .0013, 5), gilt);
      add(root, new BoxGeometry(.0016, h * .6, .0016), brass, x, h * .3, z + s * (d / 2 - .009));
      add(root, new BoxGeometry(door, .0016, .0016), brass, x, spring, z + s * (d / 2 - .009));
      put(stones, slab(rect(w, h, door, h * .62), .012), x, 0, z + s * (d / 2 - .006));
      add(root, new BoxGeometry(door * 1.15, h * .64, .001), lamp, x, h * .32, z + s * (d / 2 - .0125));
      box(pales, (w - door) / 2, h, d - .024, x + s * (w + door) / 4, 0, z);
    }
    box(pales, door, h * .36, d - .024, x, h * .64, z);
    box(pales, w + .006, .006, d + .006, x, h, z);
  }
  room(-.168, .022, .082, .106, .086, .032);
  room(.214, .026, .066, .074, .074, .027);
  // The fluted gallery beside the tall room.
  box(stones, .058, .106, .064, -.098, 0, .022);
  box(pales, .064, .006, .092, -.098, .106, .022);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1])
    box(pales, .0055, .098, .012, -.12 + i * .011, .004, .022 + s * .036);
  // Rear buildings and low colonnades seen through the arch.
  for (const [x, w, h] of [[-.245, .048, .06], [.095, .06, .072]]) {
    put(pales, slab(rect(w, h, .016, h * .5), .034), x, 0, -.052);
    box(stones, w + .005, .005, .039, x, h, -.052);
  }
  for (const [x, w] of [[.015, .09], [.152, .052], [-.078, .08]]) {
    box(stones, w, .04, .008, x, 0, -.066);
    box(pales, w + .004, .006, .026, x, .04, -.057);
    for (let i = 0; i <= w / .012; i++) box(pales, .0045, .04, .007, x - w / 2 + .003 + i * .012, 0, -.047);
  }
  // Hand-laid arch: coursed jambs and seven stones a side, open at the crown.
  for (const s of [-1, 1]) {
    for (let j = 0; j < 4; j++)
      box(pales, OUTER - INNER, SPRING / 4 - .0009, .036, ARCH_X + s * (INNER + OUTER) / 2, j * SPRING / 4, .018);
    for (let i = 0; i < 6; i++) {
      const step = (pi / 2 - GAP) / 6;
      const a = GAP + i * step, b = a + step - .012;
      put(pales, slab(voussoir(s > 0 ? a : -b, s > 0 ? b : -a, INNER, OUTER), .036), ARCH_X, SPRING, .018);
    }
    // Gilt archivolt laid into both faces.
    for (const face of [-.001, .037]) {
      const points = [new Vector3(ARCH_X + s * .07, .004, face)];
      for (let i = 0; i <= 10; i++) {
        const a = s * mix(pi / 2, GAP + .015, i / 10);
        points.push(new Vector3(ARCH_X + .07 * sin(a), SPRING + .07 * cos(a), face));
      }
      add(root, new TubeGeometry(new CatmullRomCurve3(points), 32, .0016, 5), gilt);
    }
  }
  for (const [list, mat] of [[stones, stone], [pales, pale]] as const) {
    const merged = mergeGeometries(list)!;
    add(root, merged, mat);
    root.add(new LineSegments(new EdgesGeometry(merged, 38), edge));
    for (const g of list) g.dispose();
  }

  bake(root);

  // The loose stone, cut to fill the crown exactly.
  const key = new Group();
  const wedge = slab(voussoir(-GAP + .012, GAP - .012, INNER - .001, OUTER + .008), .042, .0018);
  wedge.translate(0, -(INNER + OUTER) / 2, 0);
  add(key, wedge, travertine(0xdcc29c, .12));
  const keyEdge = new LineBasicMaterial({ color: T.lightHot });
  key.add(new LineSegments(new EdgesGeometry(wedge, 38), keyEdge));
  const seat = SPRING + (INNER + OUTER) / 2;
  root.add(key);

  const beacons = ([[-.182, .106, .022], [.214, .08, .026]] as const).map(([x, y, z]) => {
    add(root, new BoxGeometry(.0028, .026, .0028), gilt, x, y + .013, z);
    const lamp = light(.0075);
    lamp.position.set(x, y + .031, z);
    root.add(lamp);
    return lamp;
  });
  // Stone holds its own warmth after dark.
  const masonry = [stone, pale, key.children[0] instanceof Mesh ? key.children[0].material as MeshStandardMaterial : stone];
  const lamps = (night: number) => { for (const mat of masonry) mat.emissiveIntensity = mix(mat.userData.day as number, .52, night); };
  return { key, keyEdge, seat, beacons, panels, lamps };
}

const ember = new Color(T.light).lerp(new Color(T.felt), .34), hot = new Color(T.lightHot), amberC = new Color(T.amber), mintC = new Color(T.mint);

/** One supporting hand: palm under the plate end, fingers curled along it, thumb on the rim. */
function gripping(m: Finish, side: number) {
  const hand = new Group();
  const skin = m.face;
  const tube = (radius: number, taper: number, points: number[][]) => {
    const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
    const geometry = new TubeGeometry(curve, 20, radius, 12);
    const p = geometry.getAttribute('position'), c = new Vector3(), v = new Vector3();
    for (let i = 0; i <= 20; i++) {
      curve.getPointAt(i / 20, c);
      const k = (1 - (1 - taper) * i / 20) * (i === 20 ? .35 : i === 19 ? .8 : 1) * (1 + .09 * bell((i - 9) / 1.5));
      for (let j = 0; j <= 12; j++) {
        const n = i * 13 + j;
        v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k).add(c);
        p.setXYZ(n, v.x, v.y, v.z);
      }
    }
    add(hand, geometry, skin);
  };
  // Authored for the +X hand, then mirrored.
  tube(.027, .7, [[.304, -.041, -.014], [.29, -.033, .012], [.262, -.027, .038]]);
  tube(.018, .7, [[.305, -.038, -.004], [.29, -.027, .035], [.262, -.022, .064]]);
  tube(.0105, .72, [[.272, -.028, .032], [.238, -.027, .052], [.205, -.021, .058], [.188, -.012, .055]]);
  tube(.0112, .72, [[.272, -.028, .048], [.234, -.03, .073], [.196, -.025, .082], [.176, -.013, .079]]);
  tube(.0112, .72, [[.27, -.026, .063], [.238, -.029, .091], [.202, -.024, .1], [.181, -.012, .097]]);
  tube(.0098, .72, [[.29, -.03, .013], [.264, -.033, .022], [.232, -.028, .027], [.215, -.018, .027]]);
  tube(.0135, .66, [[.294, -.037, .012], [.313, -.017, .048], [.299, .008, .065], [.276, .012, .07]]);
  bake(hand);
  hand.scale.x = side;
  return hand;
}

/** Trouser legs posed hip, knee, ankle, so he can rise onto the step. */
function stride(figure: Group, m: Finish, side: number) {
  const geometry = cut([[0, .04, .045], [.05, .041, .048], [.14, .047, .055], [.3, .062, .07], [.43, .054, .061],
    [.5, .057, .065], [.57, .056, .064], [.75, .072, .083], [.9, .081, .088], [1, .064, .068]], (p, a) => {
    p.z += .0035 * bell((p.y - .48) / .07) * sin(150 * p.y + 3 * sin(a)) + .0028 * bell(sin(a) / .14) * bell(cos(a) - 1);
  }, 28, 3);
  geometry.scale(1.08, 1, 1.08);
  const mesh = add(figure, geometry, m.cloth);
  const positions = geometry.getAttribute('position') as BufferAttribute;
  positions.setUsage(DynamicDrawUsage);
  const rest = positions.array.slice();
  mesh.frustumCulled = false;
  const foot = new Group();
  figure.add(foot);
  add(foot, cut([[0, 0, 0, .038], [.004, .043, .112, .045], [.016, .048, .12, .045],
    [.034, .046, .114, .043], [.055, .043, .092, .019], [.08, .038, .06, -.005], [.108, .036, .048, -.008],
    [.126, 0, 0, -.008]], (p, a) => p.x *= 1 + .14 * cos(a)), m.face);
  piping(foot, m.hem, .0016, [-.05, .02, .04], [-.035, .02, .135], [0, .021, .167], [.035, .02, .135], [.05, .02, .04]);
  const hip = new Vector3(), knee = new Vector3(), ankle = new Vector3(), control = new Vector3();
  let held = '';
  return (walk: number, speed: number) => {
    const front = side > 0, stand = 1 - speed;
    const swing = side * sin(walk) * speed, up = Math.max(0, side * cos(walk)) * speed;
    const signature = `${swing.toFixed(4)} ${up.toFixed(4)} ${speed.toFixed(4)}`;
    if (signature === held) return;
    held = signature;
    hip.set(side * .082, .915, -.008);
    knee.set(side * mix(.09, front ? .165 : .135, stand), .5 + .025 * up,
      mix(.03 + swing * .07 + up * .06, front ? .155 : -.035, stand));
    ankle.set(side * mix(.1, front ? .185 : .19, stand), mix(.095 + .05 * up, front ? .165 : .145, stand),
      mix(swing * .15, front ? .14 : -.165, stand));
    control.copy(knee).multiplyScalar(2).addScaledVector(hip, -.5).addScaledVector(ankle, -.5);
    for (let i = 0; i < rest.length; i += 3) {
      const s = rest[i + 1], a = (1 - s) ** 2, b = 2 * s * (1 - s), c = s * s;
      positions.array[i] = rest[i] + a * ankle.x + b * control.x + c * hip.x;
      positions.array[i + 1] = a * ankle.y + b * control.y + c * hip.y - .025 * a;
      positions.array[i + 2] = rest[i + 2] + a * ankle.z + b * control.z + c * hip.z;
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    foot.position.set(ankle.x, ankle.y - (front ? .085 : mix(.085, .092, speed) + .004 * stand), ankle.z - .008);
    foot.rotation.set(front ? up * .25 : .36 * stand + up * .25, side * (.12 + (front ? .12 : .2) * stand), 0, 'YXZ');
  };
}

/** Hip-length wrap jacket front and its high open collar. */
function jacket(body: Group, m: Finish) {
  // The studio cut supplies the shell; its paired lapels give way to one diagonal wrap.
  const shell = body.children[2] as Mesh;
  for (const part of body.children.slice(3, 7)) part.visible = false;
  const surface = shell.geometry.getAttribute('position');
  const lined = m.cloth.clone();
  lined.side = DoubleSide;
  lined.uniforms = m.cloth.uniforms;
  // Same projection, with its chest source quietened so the floating stone reads.
  lined.fragmentShader = lined.fragmentShader.replace('1.21*exp', '.12*exp').replace('.38*exp', '.08*exp').replace('.72*line', '.2*line');
  shell.material = lined;
  const a = new Vector3(), b = new Vector3();
  const on = (row: number, angle: number, lift: number) => {
    const r = Math.min(47, Math.floor(row)), k = (angle / (2 * pi) + 1) % 1 * 80, s = Math.floor(k);
    const at = (j: number, out: Vector3) => out.fromBufferAttribute(surface, j * 80 + s % 80)
      .lerp(new Vector3().fromBufferAttribute(surface, j * 80 + (s + 1) % 80), k - s);
    const p = at(r, a).lerp(at(r + 1, b), row - r).clone();
    p.x += sin(angle) * lift;
    p.z += cos(angle) * lift;
    return p;
  };
  const rows = 44, cols = 20, field: number[] = [], index: number[] = [], lead: number[][] = [], hem: number[][] = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    // From the offering shoulder, across the breast, down to the far hip.
    // A straight diagonal in elevation, whatever the body's width at that height.
    const half = on(t * 33, pi / 2, 0).x, x = mix(-.108, .036, t);
    const from = Math.asin(MathUtils.clamp(x / half, -.96, .96)), to = mix(1.15, 1.25, t);
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const p = on(t * 33, mix(from, to, u), .0055 + .006 * bell(u / .09));
      // A long point falls below the hem on the leading corner.
      p.y -= .058 * (1 - u) ** 1.5 * (1 - smoothstep(t, 0, .2));
      field.push(p.x, p.y, p.z);
      if (i === 0) lead.push(p.toArray());
      if (j === 0) hem.push(p.toArray());
      if (i === cols || j === rows) continue;
      const v = j * (cols + 1) + i;
      index.push(v, v + 1, v + cols + 2, v, v + cols + 2, v + cols + 1);
    }
  }
  const panel = new BufferGeometry();
  panel.setAttribute('position', new Float32BufferAttribute(field, 3));
  panel.setIndex(index);
  panel.computeVertexNormals();
  add(body, panel, lined);
  // The leading edge starts at the throat, crosses the breast and falls to the far hip.
  piping(body, m.hem, .0024, ...lead.filter((_, i) => i % 6 === 0 || i === rows), [.013, 1.402, .118]);
  piping(body, m.hem, .0018, ...hem);
  const belt: number[][] = [];
  for (let i = 0; i <= 40; i++) belt.push(on(.2, i / 40 * 2 * pi, .002).toArray());
  piping(body, m.hem, .0012, ...belt);

  const points: number[] = [], faces: number[] = [], top: number[][] = [], ends: number[][][] = [[], []];
  for (let j = 0; j <= 14; j++) {
    const v = j / 14, gap = .14 + .55 * v;
    for (let i = 0; i <= 64; i++) {
      const angle = gap + (2 * pi - 2 * gap) * i / 64;
      const chest = Math.max(0, cos(angle)) ** 3;
      const radius = .081 + .032 * v * v;
      const p = [sin(angle) * radius,
        1.442 + .098 * v - chest * (1 - v) * .06 - .016 * cos(angle) + .012 * v ** 4 * bell((abs(angle) - .95) / .3),
        -.018 + cos(angle) * (radius + .008) + chest * .062 * (1 - v) ** 2];
      points.push(...p);
      if (j === 14) top.push(p);
      if (i === 0) ends[0].push(p);
      if (i === 64) ends[1].push(p);
      if (i === 64 || j === 14) continue;
      const k = j * 65 + i;
      faces.push(k, k + 1, k + 66, k, k + 66, k + 65);
    }
  }
  const collar = new BufferGeometry();
  collar.setAttribute('position', new Float32BufferAttribute(points, 3));
  collar.setIndex(faces);
  collar.computeVertexNormals();
  add(body, collar, lined);
  piping(body, m.hem, .0017, ...top);
  // One lapel runs on into the wrap; the other turns under it at the throat.
  piping(body, m.hem, .002, ...ends[0]);
  piping(body, m.hem, .0016, ...ends[1].slice(6));
}
/** abs() of a wrapped collar angle: distance from the throat. */
function abs(angle: number) {
  return Math.abs(Math.atan2(sin(angle), cos(angle)));
}

export function create(): Candidate {
  const hands: Group[] = [];
  const turn = new Quaternion(), wrist = new Vector3();
  return perform({
    cut: 'blazer', sitter: 'atrium', finish: 'slice', anchor: 'table',
    spacing: .022, lean: -.02, bearing: .2,
    fittings({ body, head, figure, finish: m }) {
      for (const part of figure.children.slice(1)) part.visible = false;
      // The studio's mitten hands give way to hands that grip the platform.
      for (const part of body.children) if (part !== head && part instanceof Group && part.children.length) part.visible = false;
      jacket(body, m);
      hands.push(gripping(m, 1), gripping(m, -1));
      const legs = [stride(figure, m, 1), stride(figure, m, -1)];
      // A shallow step, curved to the floor plate.
      const plan = new Shape();
      plan.moveTo(-.02, -.02);
      plan.lineTo(.4, -.02);
      plan.quadraticCurveTo(.43, .3, .15, .41);
      plan.quadraticCurveTo(.02, .43, -.08, .39);
      const step = new ExtrudeGeometry(plan, { depth: .07, bevelThickness: .005, bevelSize: .005, bevelSegments: 2, curveSegments: 24 });
      step.rotateX(pi / 2);
      step.translate(0, .075, 0);
      const ledge = new Group();
      figure.add(ledge);
      add(ledge, step, travertine(T.concrete, .05));
      const nose: number[][] = [[-.02, .08, -.02], [-.05, .08, .19], [-.08, .08, .39]];
      piping(ledge, ink(T.gilt), .002, ...nose);
      let walk = 0, speed = 0;
      return g => {
        const goal = g.reduced ? 0 : Math.min(1, Math.hypot(g.travel.x, g.travel.z) * 1.8);
        speed = g.dt > 0 && !g.reduced ? MathUtils.damp(speed, goal, 11, g.dt) : goal;
        if (speed < .002) speed = 0;
        walk += speed * g.dt * 7.4;
        for (const leg of legs) leg(walk, speed);
        ledge.scale.y = Math.max(.001, 1 - speed * 2);
        ledge.visible = speed < .5;
      };
    },
  }, root => {
    const model = hall(root);
    root.add(...hands);
    return (g: Gesture) => {
      const w = g.weight, wait = w['needs-you'], yes = w.approved, t = g.reduced ? 0 : g.t;
      const think = w.thinking, say = w.speaking;
      // Which room holds attention: +1 offering side, -1 the tall room.
      const turnT = g.reduced ? -.8 : sin(t * 2.1), turnS = g.reduced ? .8 : sin(t * 1.45);
      root.position.x = .045 * wait;
      root.position.y += .006 * sin(t * 1.3) * w.idle - .018 * w.listening + .065 * wait;
      root.position.z += .025 * wait - .012 * w.listening;
      root.rotation.set(.085 + .03 * think, -.035 * sin(t * .53) * w.idle - .12 * wait,
        .012 * sin(t * .8) * w.idle + .095 * say * turnS + .1 * wait);
      // Wrists follow the platform through every tilt.
      turn.setFromEuler(root.rotation);
      for (const side of [1, -1]) {
        wrist.set(side * .304, -.041, -.014).applyQuaternion(turn).add(root.position);
        wrist.x += side * .0144;
        wrist.y += .0018;
        wrist.z += .0489;
        (side > 0 ? g.right : g.left).copy(wrist);
      }
      // Head: meet the viewer, follow the lamps, attend.
      g.yaw = .2 + .045 * sin(t * .67) - .2 * w.listening + think * (turnT * .7 - .2) + say * turnS * .5 + .55 * wait;
      g.pitch = .06 + .02 * sin(t * .9) - .08 * w.listening + .3 * think - .02 * wait + .14 * yes + .1 * g.beat * yes;

      const arrive = smoothstep(g.presence, .7, 1);
      const hover = (.056 + .007 * sin(t * 1.7) + .012 * think * (.5 + .5 * sin(t * 3.1)) +
        .012 * w.listening + .016 * wait + .006 * say * g.voice) * arrive * (1 - yes);
      model.key.position.set(ARCH_X + .004 * sin(t * .9) * (1 - yes), model.seat + hover, .018);
      model.key.rotation.set(0, (.24 * sin(t * .74) + think * sin(t * 1.4) * .5) * (1 - yes), .05 * sin(t * 1.1) * (1 - yes));
      model.keyEdge.color.copy(hot).lerp(amberC, wait).lerp(mintC, yes);

      model.lamps(g.night);
      const lit = 1 - w.unbound;
      model.beacons.forEach((beacon, i) => {
        const side = i ? 1 : -1;
        const attention = think * limit(.5 + .8 * side * turnT) + say * limit(.5 + .8 * side * turnS) * (.6 + .4 * g.voice);
        const amber = i ? wait : 0;
        beacon.signal(amber, yes);
        beacon.scale.setScalar(Math.max(.0001, (.007 + .004 * attention + .011 * amber + .005 * yes * (.4 + g.beat) - .002 * (i ? 0 : wait)) * lit));
        const level = (.7 + .5 * attention - .25 * (think + say) - (i ? 0 : .35 * wait) + .35 * amber + .5 * yes * g.beat) * lit;
        model.panels[i].color.copy(ember).lerp(amberC, amber).lerp(mintC, yes).multiplyScalar(Math.max(.08, level));
      });
    };
  });
}
