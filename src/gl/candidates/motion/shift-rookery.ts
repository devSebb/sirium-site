import {
  BufferGeometry, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Euler, Float32BufferAttribute,
  Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshStandardMaterial, OctahedronGeometry, Quaternion,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glow, TONE, type Candidate, type Frame } from '../kit';
import { Engraving, Hair, Inlay, Shade, type Point } from './etch';
import { bell, cos, cut, limit, pi, sin, type Section } from './form';
import { sculpt } from './sculpt';

/* Rookery: a falconer whose stole is a folded flock. Five swallows leave the gap on her left
 * shoulder, cross her open palm, climb, and come home again. */

const OLIVE = 0x34361f, OLIVE_DEEP = 0x232516, SEAM = 0x4a4a2a, SKIN = 0x9c6247, LEATHER = 0x33231a;
const COPPER = [0x986840, 0x8b513a, 0x763d30, 0xa87b4b, 0x46595b, 0x825437];

const up = new Vector3(0, 1, 0);
const smooth = MathUtils.smoothstep;
const mix = MathUtils.lerp;

function seeded(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Give a geometry one flat colour and drop what the merge cannot share. */
function paint(geometry: BufferGeometry, color: number | ((p: Vector3) => Color)) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const at = g.getAttribute('position'), out = new Float32Array(at.count * 3);
  const flat = typeof color === 'number' ? new Color(color) : null, p = new Vector3();
  for (let i = 0; i < at.count; i++) {
    const c = flat ?? (color as (v: Vector3) => Color)(p.fromBufferAttribute(at, i));
    out.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(out, 3));
  g.deleteAttribute('uv');
  return g;
}

function tube(points: number[][], width: number, color: number, segments = points.length * 7) {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(p[0], p[1], p[2])));
  return paint(new TubeGeometry(curve, segments, width, 4), color);
}

/** Flat folded paper: a list of triangles with a colour each. */
function folded(faces: [number[], number[], number[], number][]) {
  const positions: number[] = [], colors: number[] = [], c = new Color();
  for (const [a, b, d, tone] of faces) {
    positions.push(...a, ...b, ...d);
    c.setHex(COPPER[tone]);
    for (let i = 0; i < 3; i++) colors.push(c.r, c.g, c.b);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/** +Y is the beak, +Z the back. */
function swallowBody() {
  const beak = [0, .058, .004], crown = [0, .041, .018], throat = [0, .034, -.002];
  const l = [-.012, .032, .006], r = [.012, .032, .006], keel = [0, .008, -.012], spine = [0, .006, .019];
  const wl = [-.017, .006, .004], wr = [.017, .006, .004], rump = [0, -.027, .006];
  return folded([
    [beak, l, crown, 3], [beak, crown, r, 0], [beak, throat, l, 1], [beak, r, throat, 2],
    [crown, l, spine, 0], [crown, spine, r, 3], [l, wl, spine, 5], [r, spine, wr, 1],
    [throat, keel, l, 3], [throat, r, keel, 0], [l, keel, wl, 1], [r, wr, keel, 5],
    [wl, rump, spine, 2], [wr, spine, rump, 4], [wl, keel, rump, 0], [wr, rump, keel, 1],
    [rump, [-.009, -.03, .006], [-.027, -.086, .008], 1], [rump, [-.027, -.086, .008], [0, -.044, .011], 3],
    [rump, [.027, -.086, .008], [.009, -.03, .006], 4], [rump, [0, -.044, .011], [.027, -.086, .008], 0],
  ]);
}

function swallowWing(side: number) {
  const v = (x: number, y: number, z: number) => [side * x, y, z];
  const root = v(0, .014, .002), aft = v(0, -.022, .002), elbow = v(.04, .02, .012), mid = v(.038, -.008, .005);
  const wrist = v(.071, .004, .006), tip = v(.112, -.047, .004), vane = v(.066, -.02, .001), fold = v(.022, -.026, 0);
  return folded([
    [root, elbow, mid, 0], [root, mid, aft, 1], [aft, mid, fold, 4], [elbow, wrist, mid, 3],
    [mid, wrist, vane, 2], [wrist, tip, vane, 5], [mid, vane, fold, 1],
  ]);
}

/** Catches the sculpted bust from the studio's sculptor, in ordinary paint. */
class Cast extends Engraving {
  readonly parts: { kind: number; geometry: BufferGeometry }[] = [];
  color: (kind: number, p: Point, u: number, v: number) => Color = () => new Color();

  override patch(kind: number, cols: number, rows: number, draw: (u: number, v: number) => Point,
    _grooves = 1, loop = false) {
    // The studio's face sheet is finer than painted skin needs.
    if (cols === 144) {
      cols = 104;
      rows = 92;
    }
    const positions: number[] = [], colors: number[] = [], index: number[] = [];
    const count = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      for (let i = 0; i < count; i++) {
        const u = i / cols, p = draw(u, v), [x, , z] = p;
        let y = p[1];
        // Open the eyes a little, lids and all.
        if (z > 35 && kind !== Hair) y += (y - 132) * .5 * bell((y - 132) / 8) * bell((Math.abs(x) - 32) / 16);
        positions.push(x * .001, (y - (this.stretch - 1) * Math.max(0, 138 - y)) * .001, (z < 0 ? z * .806 : z) * .001);
        const c = this.color(kind, p, u, v);
        colors.push(c.r, c.g, c.b);
        if (j === rows || i === cols) continue;
        const a = j * count + i, b = j * count + (i + 1) % count;
        index.push(a, b, b + count, a, b + count, a + count);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    this.parts.push({ kind, geometry });
  }
}

export function create(): Candidate {
  const show = { value: 1 };
  const night = { value: 0 };
  const random = seeded(8117);

  function surface(rough: number, metal: number, glowDay: number, glowNight: number, weave = false) {
    const material = new MeshStandardMaterial({ roughness: rough, metalness: metal, vertexColors: true, side: DoubleSide });
    material.onBeforeCompile = shader => {
      shader.uniforms.uShow = show;
      shader.uniforms.uNight = night;
      shader.uniforms.uDay = { value: glowDay };
      shader.uniforms.uDusk = { value: glowNight };
      shader.vertexShader = 'varying vec3 vCloth;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vCloth = position;');
      shader.fragmentShader = 'uniform float uShow, uNight, uDay, uDusk;\nvarying vec3 vCloth;\n' + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) >= uShow) discard;
          ${weave ? `vec2 thread = vec2(vCloth.x + vCloth.z, vCloth.y) * 1900.;
          float fade = 1. - smoothstep(1., 2.8, fwidth(thread.x) + fwidth(thread.y));
          diffuseColor.rgb *= 1. + fade * .26 * sin(thread.x) * sin(thread.y)
            + .07 * sin(vCloth.y * 610. + sin(vCloth.x * 230.) * 2.);` : ''}`)
        .replace('#include <opaque_fragment>', `
          float rim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.6);
          outgoingLight += diffuseColor.rgb * mix(uDay, uDusk, uNight) + vec3(.9, .55, .27) * rim * uNight * .2;
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => weave ? 'rookery-weave' : 'rookery-plain';
    return material;
  }
  const cloth = surface(.91, 0, .05, .2, true);
  const skin = surface(.62, 0, .09, .2);
  const hairMat = surface(.48, .12, .07, .22);
  const eyeMat = surface(.18, 0, .08, .2);
  const leather = surface(.55, .08, .08, .22);
  const brass = surface(.3, .7, .12, .26);
  brass.flatShading = true;

  const root = new Group(), figure = new Group(), torso = new Group(), head = new Group();
  root.add(figure);
  root.scale.set(.938, 1, .938);
  figure.add(torso);
  torso.add(head);

  const mesh = (parent: Group, geometry: BufferGeometry, material: MeshStandardMaterial) => {
    const m = new Mesh(geometry, material);
    parent.add(m);
    return m;
  };
  const merged = (parent: Group, material: MeshStandardMaterial, list: BufferGeometry[]) =>
    mesh(parent, mergeGeometries(list)!, material);

  // ---- jacket, belt, neck ----
  const chest: Section[] = [
    [1.015, .146, .104, -.004], [1.08, .122, .087, -.004], [1.13, .12, .087], [1.21, .136, .1, .006],
    [1.29, .154, .116, .012], [1.36, .174, .103, .002], [1.405, .181, .083, -.01], [1.435, .157, .071, -.015],
    [1.465, .098, .062, -.018], [1.488, .058, .055, -.018],
  ];
  const jacketShape = cut(chest, (p, a) => {
    p.z += .002 * sin(105 * p.y + 3 * a) * bell((p.y - 1.14) / .06);
  }, 64, 4);
  const at = jacketShape.getAttribute('position');
  /** A point on the jacket at height y and azimuth a, pushed out by `off`. */
  function onChest(y: number, a: number, off = 0): number[] {
    const rows = at.count / 64;
    let j = 0;
    while (j < rows - 2 && at.getY((j + 1) * 64) < y) j++;
    const t = limit((y - at.getY(j * 64)) / Math.max(.0001, at.getY((j + 1) * 64) - at.getY(j * 64)));
    const k = ((a / (2 * pi)) % 1 + 1) % 1 * 64, s = Math.floor(k), f = k - s;
    const value = (n: number) => mix(
      mix(at.array[(j * 64 + s % 64) * 3 + n], at.array[(j * 64 + (s + 1) % 64) * 3 + n], f),
      mix(at.array[((j + 1) * 64 + s % 64) * 3 + n], at.array[((j + 1) * 64 + (s + 1) % 64) * 3 + n], f), t);
    return [value(0) + sin(a) * off, y, value(2) + cos(a) * off];
  }
  const jacket = [paint(jacketShape, OLIVE)];
  // Cross front: the left panel laps over the right, then the belt closes it.
  for (const [side, lift] of [[-1, .004], [1, .008]]) {
    const edge: number[][] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      edge.push(onChest(mix(1.462, 1.13, t), side * mix(.62, -.55, t ** .9), lift));
    }
    jacket.push(tube(edge, .0038, SEAM));
    jacket.push(tube(edge.map((p, i) => onChest(p[1] - .004, side * (mix(.62, -.55, (i / 10) ** .9) + .17), lift - .002)), .0022, OLIVE_DEEP));
  }
  jacket.push(paint(cut([[1.052, .132, .098, -.004], [1.058, .137, .102, -.004], [1.118, .128, .097, -.002],
    [1.124, .123, .092, -.002]], undefined, 64, 2), OLIVE_DEEP));
  for (const y of [1.061, 1.115]) {
    jacket.push(tube(Array.from({ length: 33 }, (_, i) => {
      const a = i / 32 * 2 * pi;
      return [sin(a) * .137, y, cos(a) * .102 - .003];
    }), .0018, SEAM, 96));
  }
  jacket.push(tube([[.055, 1.118, .09], [.068, 1.07, .093], [.082, .99, .105]], .007, OLIVE_DEEP));
  // Stand collar, open at the throat.
  for (const side of [-1, 1]) {
    jacket.push(tube([[side * .012, 1.442, .068], [side * .048, 1.486, .036], [side * .056, 1.5, -.02], [0, 1.506, -.068]], .009, OLIVE_DEEP));
  }
  merged(torso, cloth, jacket);
  merged(torso, skin, [paint(cut([[1.425, .075, .045, .004], [1.466, .058, .048, -.008], [1.51, .046, .045, -.008],
    [1.57, .046, .044, -.002], [1.61, .03, .03, 0]], (p, a) => {
    p.z += .004 * bell((Math.abs(Math.atan2(sin(a), cos(a))) - .5) / .25);
  }, 40, 4), SKIN)]);

  // ---- head ----
  head.position.set(0, 1.48, .002);
  head.scale.set(.95, .965, .95);
  const cast = new Cast();
  const flesh = new Color(SKIN), warm = new Color(0xa35a45), lipTone = new Color(0x87443d), brow = new Color(0x3b2a24);
  const dark = new Color(0x39332f), silver = new Color(0xc9c5bc), steel = new Color(0x77706a), tint = new Color();
  cast.color = (kind, [x, y, z], u, v) => {
    const ax = Math.abs(x);
    if (kind === Inlay) {
      const iris = Math.hypot((u - .5) * 30, (v - .5) * 9.5);
      if (Math.hypot((u - .43) * 30, (v - .66) * 9.5) < .9) return tint.setHex(0xfff4dd);
      return tint.setHex(iris < 2 ? 0x0c0806 : iris < 4.6 ? 0x34190d : 0xbcaa9a);
    }
    if (kind === Shade) return tint.setHex(y < 90 ? 0x5e2d29 : y > 142 ? 0x8a5440 : 0x2e1c17);
    if (kind === Hair) return tint.copy(dark);
    tint.copy(flesh).lerp(warm, .55 * bell((ax - 43) / 17) * bell((y - 108) / 17) + .4 * bell(x / 9) * bell((y - 103) / 9));
    if (z > 45) {
      const mouth = 71 + 3.2 * (x / 22) ** 2;
      tint.lerp(lipTone, smooth(1 - Math.hypot(ax / 24, (y - mouth) / (6.6 - ax * .12)), 0, .4));
      // One brow tipped a little higher than the other.
      const u2 = (ax - 31) / 19, arch = 148.5 + 2.2 * u2 - 3.6 * u2 * u2 + (x > 0 ? 1.8 * bell(u2 - .3) : 0);
      tint.lerp(brow, .88 * bell((y - arch) / 2.6) * bell(u2 ** 3));
      tint.lerp(brow, .12 * bell((ax - 56) / 4) * bell((y - 127 - (ax - 56) * .8) / 1.2));
    }
    return tint;
  };
  const bust = sculpt('murmuration', cast);
  const bustCount = cast.parts.length;
  // Short salt-and-pepper pixie, silver where it sweeps back from the temples.
  const lines = [[0, 196], [.45, 194], [.85, 178], [1.12, 146], [1.35, 130], [1.45, 150], [1.75, 152], [2.05, 116], [2.6, 90], [pi, 84]];
  const hairline = (a: number) => {
    const arc = Math.abs(Math.atan2(sin(a), cos(a)));
    let k = 0;
    while (k < lines.length - 2 && arc > lines[k + 1][0]) k++;
    return mix(lines[k][1], lines[k + 1][1], limit((arc - lines[k][0]) / (lines[k + 1][0] - lines[k][0])));
  };
  const scalp = (a: number, v: number, lift: number): Point => {
    const h = hairline(a), theta = limit(v) * pi / 2, y = h + (bust.height - 1 - h) * sin(theta);
    const [x, , z] = bust.skull(a, y);
    const r = lift * cos(theta) * .8;
    return [x + r * sin(a), y + lift * sin(theta), z + r * cos(a)];
  };
  const hairTone = (a: number, v: number) => {
    const temple = bell((Math.abs(Math.atan2(sin(a), cos(a))) - 1.15) / .55) * (1 - .45 * v);
    const streak = bell((a - .45) / .28) * .65;
    const pick = limit(temple + streak + (random() - .62) * .9);
    return pick > .62 ? silver.clone().lerp(steel, .2 + random() * .6) : dark.clone().lerp(steel, pick * .8 + random() * .2);
  };
  const capTone = new Color();
  cast.color = (_kind, _p, u, v) => {
    const a = u * 2 * pi;
    const temple = bell((Math.abs(Math.atan2(sin(a), cos(a))) - 1.15) / .5) * (1 - v);
    return capTone.copy(dark).lerp(steel, limit(.35 * temple + .25 * bell(sin(a * 37 + v * 9) * 2)));
  };
  cast.patch(Hair, 120, 24, (u, v) => scalp(u * 2 * pi, v, 5 + 5 * sin(v * pi) + 1.2 * sin(u * 250 + v * 17)), 1, true);
  for (let i = 0; i < 460; i++) {
    const a = (random() * 2 - 1) * pi, v = random() ** .8 * .98;
    const front = limit(cos(a)), crest = front * smooth(v, .05, .65);
    const sweep = (.3 + .35 * random()) * (i % 7 === 0 ? -1 : 1) * (sin(a) < -.75 ? -1 : 1);
    const curl = random() * 2 * pi, size = 5 + 14 * crest + 4 * random();
    const path: Point[] = [];
    for (let j = 0; j <= 4; j++) {
      const t = j / 4;
      const p = scalp(a + sweep * t + .09 * sin(curl + t * 5), v + (crest > .2 ? .16 : -.1) * t + .035 * cos(curl + t * 5),
        6 + size * sin(t * pi * .82) + 3 * random());
      // Keep the fringe above the brow.
      if (cos(a) > .5) p[1] = Math.max(p[1], 188);
      path.push(p);
    }
    const tone = hairTone(a, v);
    cast.color = () => tone;
    cast.stroke(Hair, path, 1.7 + random() * 1.3, 1, .6, [sin(a), .5, cos(a)], 1, 8);
  }
  const face: BufferGeometry[] = [], eyes: BufferGeometry[] = [], locks: BufferGeometry[] = [];
  cast.parts.forEach((part, i) => (part.kind === Inlay ? eyes : part.kind === Hair || i >= bustCount ? locks : face).push(part.geometry));
  merged(head, skin, face);
  merged(head, eyeMat, eyes);
  merged(head, hairMat, locks);
  // Little brass studs.
  merged(head, brass, [-1, 1].map(s => paint(new SphereGeometry(.005, 8, 6).translate(s * .073, .094, .002), COPPER[3])));

  // ---- trousers and shoes ----
  function leg(side: number) {
    const sections: Section[] = [
      [.128, .072, .068, 0, 0], [.14, .076, .072], [.26, .098, .092], [.42, .114, .101, -.006],
      [.57, .108, .098], [.72, .098, .096], [.85, .086, .095], [.95, .079, .096], [1.02, .072, .095],
      [1.058, .066, .092], [1.064, .02, .05],
    ];
    const fullness = (y: number) => 1 - smooth(y, .72, 1.03);
    const shaped = cut(sections, (p, a) => {
      const f = fullness(p.y);
      const pleat = .13 * sin(a * 5 + side * 1.4 + p.y * 2.2) * f + .06 * bell(sin((a - side * .35) * 6) * 3) * smooth(p.y, .4, .9) * (1 - smooth(p.y, 1, 1.05));
      p.x *= 1 + pleat;
      p.z *= 1 + pleat;
      // The outer seam balloons and then turns in toward the cropped hem.
      p.x += side * .028 * bell((p.y - .46) / .2) * Math.max(0, side * sin(a));
      p.z += .006 * sin(62 * p.y + 3 * a) * bell((p.y - .2) / .07);
    }, 72, 4);
    const pos = shaped.getAttribute('position');
    const trace = (angle: (y: number) => number, from: number, to: number, width: number, color: number) => {
      const points: number[][] = [];
      for (let n = 0; n <= 18; n++) {
        const y = mix(from, to, n / 18), rows = pos.count / 72;
        let j = 0;
        while (j < rows - 2 && pos.getY((j + 1) * 72) < y) j++;
        const a = angle(y), s = Math.round(((a / (2 * pi)) % 1 + 1) % 1 * 72) % 72, i = j * 72 + s;
        points.push([pos.getX(i) + sin(a) * .0015, pos.getY(i), pos.getZ(i) + cos(a) * .0015]);
      }
      return tube(points, width, color, 54);
    };
    const parts = [
      trace(() => -side * .28, .13, 1.04, .0021, SEAM),
      trace(y => side * (.45 + .9 * smooth(y, .2, .9)), .132, .98, .0019, SEAM),
      trace(() => side * pi / 2, .132, 1.02, .0018, OLIVE_DEEP),
      trace(() => pi, .132, 1.02, .0019, OLIVE_DEEP),
      paint(shaped, p => tint.setHex(OLIVE).multiplyScalar(.9 + .16 * limit(p.y))),
    ];
    for (let i = 0; i < parts.length; i++) parts[i].translate(side * .066, 0, 0);
    const trousers = mergeGeometries(parts)!;
    const positions = trousers.getAttribute('position') as BufferAttribute;
    positions.setUsage(DynamicDrawUsage);
    const rest = Float32Array.from(positions.array);
    mesh(figure, trousers, cloth).frustumCulled = false;

    const foot = new Group();
    figure.add(foot);
    const upper = cut([[.008, .04, .112, .035], [.022, .048, .12, .036], [.045, .047, .108, .028],
      [.068, .041, .072, -.002], [.096, .033, .043, -.012], [.135, .031, .034, -.012]], (p, a) => {
      const toe = limit((p.z - .09) / .065);
      p.z -= .02 * toe * bell(sin(a) / .14);
      p.x *= 1 + .1 * cos(a);
    }, 40, 4);
    const shoe = [paint(upper, p => tint.setHex(p.y > .1 ? SKIN : LEATHER)),
      paint(cut([[0, .034, .108, .036], [.004, .046, .122, .036], [.015, .046, .122, .036], [.016, .02, .05, .036]], undefined, 40, 1), 0x17100c),
      tube([[0, .033, .156], [0, .051, .132], [0, .062, .095]], .002, 0x120c09)];
    for (let n = 0; n < 4; n++) {
      const z = .102 - n * .019, y = .064 + n * .0095;
      shoe.push(tube([[-.022, y - .007, z], [0, y + .004, z - .006], [.022, y - .004, z - .012]], .0018, 0x8d735a));
    }
    merged(foot, leather, shoe);

    let lastZ = 9, lastX = 9, lastLift = 9;
    return (x: number, z: number, lift: number) => {
      foot.position.set(x, lift, z);
      foot.rotation.set(lift * 3, side * .2, 0);
      if (Math.abs(z - lastZ) + Math.abs(x - lastX) + Math.abs(lift - lastLift) < .00004) return;
      lastZ = z; lastX = x; lastLift = lift;
      for (let i = 0; i < positions.count; i++) {
        const y = rest[i * 3 + 1], low = 1 - smooth(y, .13, 1), knee = sin(pi * limit((y - .13) / .87));
        positions.array[i * 3] = rest[i * 3] + (x - side * .066) * low;
        positions.array[i * 3 + 1] = y + lift * low;
        positions.array[i * 3 + 2] = rest[i * 3 + 2] + z * low + .022 * knee;
      }
      positions.needsUpdate = true;
    };
  }
  const legs = [leg(-1), leg(1)];

  // ---- arms and hands ----
  function hand(parent: Group, side: number) {
    const group = new Group();
    parent.add(group);
    merged(group, skin, [paint(cut([[-.012, .019, .014], [.012, .025, .016], [.04, .034, .014, .001],
      [.068, .036, .01], [.08, .028, .007], [.084, .004, .003]], (p, a) => {
      p.z -= .004 * Math.max(0, cos(a)) * bell((p.y - .045) / .022);
    }, 28, 3), SKIN)]);
    // +Y runs along the fingers, +Z leaves the palm, the thumb sits at -side.
    const digit = (x: number, y: number, length: number, r: number) => {
      const base = new Group(), tip = new Group();
      base.position.set(x, y, 0);
      group.add(base);
      base.add(tip);
      tip.position.y = length * .54;
      merged(base, skin, [paint(cut([[-.006, r * .8, r * .8], [.006, r, r], [length * .3, r * .86, r * .86],
        [length * .52, r * .94, r * .94], [length * .57, r * .5, r * .5]], undefined, 14, 2), SKIN)]);
      merged(tip, skin, [paint(cut([[-.004, r * .7, r * .7], [.003, r * .9, r * .9], [length * .3, r * .72, r * .72],
        [length * .44, r * .62, r * .55], [length * .49, .001, .001]], undefined, 14, 2),
      p => tint.setHex(p.z < -r * .5 && p.y > length * .24 ? 0xb07666 : SKIN))]);
      return { base, tip };
    };
    const fingers = [0, 1, 2, 3].map(i => digit(side * (i - 1.5) * .0172, .076 - .003 * Math.abs(i - 1.2), [.07, .079, .073, .058][i], .0086 - i * .0004));
    const thumb = digit(-side * .026, .022, .066, .0115);
    return { group, fingers, thumb };
  }

  function arm(side: number) {
    const shoulder = new Vector3(side * .162, 1.392, -.012);
    const limb = (material: MeshStandardMaterial, list: BufferGeometry[]) => merged(torso, material, list);
    const upper = limb(cloth, [paint(cut([[-.06, .012, .012], [-.01, .046, .05], [.12, .056, .058], [.45, .047, .049],
      [.8, .041, .042], [1, .042, .043], [1.08, .022, .022]], (p, a) => {
      const f = 1 + .08 * bell((p.y - .86) / .16) * sin(52 * p.y + a * 2);
      p.x *= f;
      p.z *= f;
    }, 32, 6), OLIVE)]);
    const roll = [paint(cut([[-.06, .022, .022], [.02, .042, .043], [.22, .041, .042], [.36, .038, .038], [.47, .034, .034]],
      (p, a) => { p.x *= 1 + .06 * sin(p.y * 75 + a * 3); }, 32, 5), OLIVE)];
    for (const y of [.39, .47]) {
      roll.push(paint(cut([[y - .045, .034, .034], [y - .02, .042, .042], [y + .018, .04, .04], [y + .035, .032, .032]], undefined, 32, 2), y > .4 ? OLIVE_DEEP : OLIVE));
    }
    const lower = limb(cloth, roll);
    const bare = limb(skin, [paint(cut([[.38, .03, .029], [.5, .034, .031], [.7, .028, .025], [.9, .019, .016],
      [1, .021, .0145], [1.04, .016, .012]], undefined, 24, 4), SKIN)]);
    const h = hand(torso, side);
    const wrist = new Vector3(), elbow = new Vector3(), dir = new Vector3(), pole = new Vector3();
    const x = new Vector3(), y = new Vector3(), z = new Vector3(), basis = new Matrix4();
    const link = (m: Mesh, a: Vector3, b: Vector3) => {
      dir.subVectors(b, a);
      m.position.copy(a);
      m.scale.set(1, dir.length(), 1);
      m.quaternion.setFromUnitVectors(up, dir.normalize());
    };
    return {
      shoulder, elbow, hand: h,
      /** Put the wrist at `target`, with the fingers along `point` and the palm facing `palm`. */
      pose(target: Vector3, point: Vector3, palm: Vector3) {
        wrist.copy(target);
        dir.subVectors(wrist, shoulder);
        const reach = Math.min(.548, dir.length());
        dir.normalize();
        wrist.copy(shoulder).addScaledVector(dir, reach);
        pole.set(side * .6, -1, -.45);
        pole.addScaledVector(dir, -pole.dot(dir)).normalize();
        const a = .29, b = .265, d = (a * a - b * b + reach * reach) / (2 * reach);
        elbow.copy(shoulder).addScaledVector(dir, d).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - d * d)));
        link(upper, shoulder, elbow);
        link(lower, elbow, wrist);
        link(bare, elbow, wrist);
        y.copy(point).normalize();
        z.copy(palm).addScaledVector(y, -palm.dot(y)).normalize();
        x.crossVectors(y, z);
        h.group.position.copy(wrist);
        h.group.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
      },
      curl(open: number, pointing: number) {
        h.fingers.forEach((f, i) => {
          const c = mix(mix(.34 + i * .09, .05 + i * .035, open), i === 0 ? .03 : 1.35, pointing);
          f.base.rotation.set(c, 0, -side * (i - 1.5) * .055 * open);
          f.tip.rotation.x = c * .85;
        });
        h.thumb.base.rotation.set(.25 + .5 * pointing, 0, side * (.55 + .35 * open - .35 * pointing));
        h.thumb.tip.rotation.x = .18 + .65 * pointing;
      },
    };
  }
  const rightArm = arm(-1), leftArm = arm(1);

  // ---- the folded flock ----
  const bodyGeo = swallowBody(), wingGeo = [swallowWing(-1), swallowWing(1)];
  const calm = (g: BufferGeometry) => {
    const soft = g.clone(), c = soft.getAttribute('color') as BufferAttribute, base = new Color(0xb9825a);
    const one = new Color();
    for (let i = 0; i < c.count; i++) {
      one.fromBufferAttribute(c, i).lerp(base, .62);
      c.setXYZ(i, one.r, one.g, one.b);
    }
    return soft;
  };
  const airBody = calm(bodyGeo), airWings = wingGeo.map(calm);
  interface Perch { p: Vector3; q: Quaternion; s: number; row: number; collar: number; seed: number; n: Vector3 }
  const ember = new MeshStandardMaterial({ color: 0x5a170c, emissive: 0xff4a1c, emissiveIntensity: .55, roughness: .7 });
  const pin = new MeshStandardMaterial({ color: 0xffc070, emissive: 0xff9a3c, emissiveIntensity: 1.6 });

  function flock(parent: Group, perches: Perch[]) {
    const make = (g: BufferGeometry, m: MeshStandardMaterial) => {
      const inst = new InstancedMesh(g, m, perches.length);
      inst.instanceMatrix.setUsage(DynamicDrawUsage);
      inst.frustumCulled = false;
      parent.add(inst);
      return inst;
    };
    const bodies = make(bodyGeo, brass), wings = wingGeo.map(g => make(g, brass));
    const sparks = make(new OctahedronGeometry(.0029), pin), seams = make(new OctahedronGeometry(1), ember);
    const sheen = new Color(), metals = [0xffffff, 0xe7a694, 0xc3b09a, 0xffdfb0, 0x93aebb];
    perches.forEach((b, i) => {
      sheen.setHex(metals[Math.floor(b.seed * metals.length)]);
      for (const m of [bodies, ...wings]) m.setColorAt(i, sheen);
    });
    const base = new Matrix4(), local = new Matrix4(), q = new Quaternion(), e = new Euler();
    const pos = new Vector3(), scale = new Vector3(), lift = new Quaternion();
    return (f: Frame, t: number, voice: number, landed: number) => {
      const w = f.weight;
      perches.forEach((b, i) => {
        const land = smooth(landed * 9 - b.row, 0, 1);
        pos.copy(b.p).addScaledVector(b.n, (1 - land) * .09);
        pos.y += (1 - land) * .11;
        e.set(b.collar * (.5 * w.listening + .12 * w['needs-you']), 0, 0);
        q.copy(b.q).multiply(lift.setFromEuler(e));
        base.compose(pos, q, scale.setScalar(b.s * Math.max(.0001, land)));
        bodies.setMatrixAt(i, base);
        const ripple = sin(t * 1.3 + b.seed * 6.3);
        const fan = .025 * ripple + voice * .48 * (.5 + .5 * sin(t * 7 - b.row * .9 + b.seed * 2)) + (1 - land) * .9;
        // One swallow at the collar stretches, then tucks back in.
        const stretch = i === 4 ? (w.idle * Math.max(0, sin(t * .9)) ** 6) : 0;
        wings.forEach((wing, k) => {
          const s = k ? 1 : -1, extra = k === 1 ? stretch : 0;
          e.set(0, -s * (fan * .7 + extra * .8), -s * (1.12 - fan * .45 - extra * .85), 'YXZ');
          local.compose(pos.set(s * .009, .012, .007), q.setFromEuler(e), scale.set(.92, .92, .92));
          wing.setMatrixAt(i, local.premultiply(base));
        });
        local.makeTranslation(0, .016, .022);
        sparks.setMatrixAt(i, local.premultiply(base));
        local.compose(pos.set(0, -.012, -.008), q.identity(), scale.set(.016, .037, .004));
        seams.setMatrixAt(i, local.premultiply(base));
      });
      for (const m of [bodies, ...wings, sparks, seams]) m.instanceMatrix.needsUpdate = true;
    };
  }
  const perch = (p: number[], normal: Vector3, downhill: Vector3, s: number, row: number, collar: number): Perch => {
    const n = normal.clone().normalize();
    const y = downhill.clone().negate().addScaledVector(n, downhill.dot(n)).normalize();
    const x = new Vector3().crossVectors(y, n).normalize();
    y.crossVectors(n, x);
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, n));
    // Each tail lifts a little off the course below, so the folds catch their own light.
    q.multiply(new Quaternion().setFromEuler(new Euler(-.2, (random() - .5) * .25, (random() - .5) * .3)));
    return { p: new Vector3(p[0], p[1], p[2]), q, s: s * (.9 + random() * .2), row, collar, seed: random(), n };
  };
  const collarPerches: Perch[] = [];
  for (let row = 0; row < 4; row++) {
    const count = 21 - row;
    for (let i = 0; i < count; i++) {
      const a = -pi + (i + (row % 2) * .5) / count * 2 * pi;
      const own = a < 0; // her right side carries the deep cascade
      const side = Math.abs(a);
      // Scalloped gap over the left shoulder, and a shallow V over the sternum.
      if (a > .75 && a < 2.35 && row < 3) continue;
      if (row === 3 && !(own && side > .55)) continue;
      if (side < .32 && row > 1) continue;
      if (a > .75 && a < 2.35) continue;
      const y = 1.456 - row * .033 - (own ? .012 * row * bell((side - 1.5) / .8) : 0) - .018 * bell(a / .5);
      const off = .018 + row * .003;
      const p = onChest(y, a, off);
      const n = new Vector3(sin(a), .65 - row * .14, cos(a));
      const down = new Vector3(sin(a) * .55 - (side < .6 ? sin(a) * .2 : 0), -1, cos(a) * .25);
      collarPerches.push(perch(p, n, down, .98 + .06 * row, row, row < 2 && cos(a) > 0 ? 1 : 0));
    }
  }
  const collarFlock = flock(torso, collarPerches);
  // The cascade rides the right upper arm in its own frame: +Y runs from shoulder to elbow.
  const cascade = new Group();
  torso.add(cascade);
  const armPerches: Perch[] = [];
  for (let row = 0; row < 7; row++) {
    for (let i = 0; i < 7; i++) {
      // Azimuth about the arm, zero facing out from the body.
      const a = -2.1 + (i + (row % 2) * .5) * .66;
      const y = -.012 + row * .041;
      const r = .07 - row * .0028;
      const n = new Vector3(-cos(a), -.12, sin(a));
      armPerches.push(perch([-cos(a) * r, y, sin(a) * r], n, new Vector3(-cos(a) * .18, 1, sin(a) * .18), 1.14 - row * .018, row + 1, 0));
    }
  }
  const armFlock = flock(cascade, armPerches);
  // Empty brass attachment loops where the five came from.
  const loops: BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = .95 + (i % 5) * .29 + (i > 4 ? .14 : 0), y = i > 4 ? 1.382 : 1.418;
    const p = onChest(y, a, .006);
    const loop = paint(new TorusGeometry(.009, .0018, 6, 14), COPPER[3]);
    loop.lookAt(new Vector3(sin(a), .45, cos(a))).translate(p[0], p[1], p[2]);
    loops.push(loop);
  }
  merged(torso, brass, loops);

  // ---- the five in the air ----
  const stations = [
    new Vector3(.25, 1.565, .2), new Vector3(.455, 1.625, .04), new Vector3(.235, 1.71, .07),
    new Vector3(.44, 1.76, .05), new Vector3(.34, 1.67, -.17),
  ];
  const gap = new Vector3(.19, 1.43, .035);
  const birds = stations.map((_, i) => {
    const group = new Group();
    figure.add(group);
    const mat = surface(.28, .68, .16, .32);
    mat.flatShading = true;
    mesh(group, airBody, mat);
    const wings = airWings.map((g, k) => {
      const wing = mesh(group, g, mat);
      wing.position.set((k ? 1 : -1) * .009, .012, .007);
      return wing;
    });
    const halo = glow(TONE.light, .075, .85);
    halo.position.set(0, .016, -.006);
    group.add(halo);
    return { group, wings, mat, halo, pos: new Vector3(), dir: new Vector3(0, 0, 1), seed: i * 1.37 };
  });

  const palm = new Vector3(), target = new Vector3(), goal = new Vector3(), ahead = new Vector3(), from = new Vector3();
  const forward = new Vector3(), back = new Vector3(), side = new Vector3(), orient = new Matrix4();
  const pointL = new Vector3(), palmL = new Vector3(), targetR = new Vector3();
  const pointR = new Vector3(), palmR = new Vector3(), armDir = new Vector3();
  const champagne = new Color(TONE.light), amber = new Color(TONE.amber), mint = new Color(TONE.mint), black = new Color(0);

  /** Loop of one swallow. 0–.56 aloft, .56–.72 home, .72–.78 folded, .78–1 out across the palm. */
  function circuit(out: Vector3, i: number, u: number, t: number) {
    const s = stations[i];
    from.set(s.x + .035 * sin(t * .8 + i * 2.1), s.y + .018 * sin(t * 1.5 + i), s.z + .045 * cos(t * .8 + i * 2.1));
    if (u < .56) return out.copy(from);
    if (u < .72) {
      const k = smooth(u, .56, .72);
      out.copy(from).lerp(gap, k);
      out.z += .2 * sin(pi * k);
      return out;
    }
    if (u < .78) return out.copy(gap);
    const k = (u - .78) / .22, j = 1 - k;
    goal.copy(palm).y += .055;
    // A quadratic sweep whose midpoint sits just over the open hand.
    ahead.copy(goal).multiplyScalar(2).addScaledVector(gap, -.5).addScaledVector(from, -.5);
    out.copy(gap).multiplyScalar(j * j).addScaledVector(ahead, 2 * j * k).addScaledVector(from, k * k);
    out.x = Math.min(out.x, .5);
    out.z = MathUtils.clamp(out.z, -.2, .34);
    return out;
  }

  let walk = 0, exit = 0;

  return {
    root,
    update(f) {
      const w = f.weight, live = !f.reduced;
      const t = live ? f.time : 2.2;
      const speaking = w.speaking, thinking = w.thinking, wait = w['needs-you'], yes = w.approved;
      const voice = live ? f.voice : .4 * speaking;
      const beat = live ? f.beat : 0;
      // The mood eases faster than anyone can walk, so leaving keeps its own slower pace.
      exit = live && f.dt > 0 ? MathUtils.damp(exit, w.unbound, 1.8, f.dt) : w.unbound;
      const away = exit;
      const arrive = smooth(f.presence, 0, 1);
      const leave = smooth(away, .55, .99);
      show.value = smooth(f.presence, 0, .55) * (1 - leave);
      night.value = f.night;
      root.visible = f.presence > 0 && show.value > .002;
      ember.emissiveIntensity = mix(.5, 1.05, f.night) + voice * .8 + .25 * beat;
      pin.emissiveIntensity = mix(1.3, 2.2, f.night) + voice;
      ember.visible = pin.visible = show.value > .5;

      const speed = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
      const leaving = live ? sin(pi * limit(away)) + away * .4 : 0;
      const gait = Math.max(speed, limit(leaving), live ? 1 - smooth(arrive, .5, 1) : 0);
      walk += (live ? f.dt : 0) * 6.2 * gait;
      const step = sin(walk) * gait;
      const breath = live ? sin(t * 1.7) : 0;

      figure.rotation.set(live ? .025 * f.travel.z : 0, -2.85 * away - .25 * (1 - arrive), live ? -.022 * f.travel.x : 0);
      figure.position.set(0, .005 * gait, -.13 * away - .12 * (1 - arrive));
      // Left foot steps lightly forward, the weight stays back on the right.
      legs[0](-.155 + .03 * gait, -.015 + .14 * step, .05 * Math.max(0, cos(walk)) * gait);
      legs[1](.16 - .04 * gait, mix(.075, 0, gait) - .14 * step, .05 * Math.max(0, -cos(walk)) * gait);
      torso.position.set(-.012 * (1 - gait), .004 * breath + .01 * step * step - .006, 0);
      torso.rotation.set(.025 * w.listening + .04 * yes * beat,
        -.06 + .2 * w.listening * f.look.yaw + .09 * thinking + .012 * breath, .012 * (1 - gait) - .008 * breath);

      head.rotation.set(
        .03 + .17 * thinking + .06 * yes + .26 * yes * beat - .03 * w.listening - .035 * voice + f.look.pitch * .7,
        .2 * w.idle + .3 * thinking - .02 * speaking + f.look.yaw * (.3 + .65 * w.listening + .4 * speaking + .4 * wait) + .025 * sin(t * .6),
        -.055 - .07 * w.listening + .02 * wait + .012 * breath, 'YXZ');

      // Every bird's place in its own circuit. One is always on its way out or home.
      const cycling = limit(w.idle + speaking + w.listening);
      let flick = 0;
      birds.forEach((_, i) => {
        const u = ((t / 15 + .5 - i * .2) % 1 + 1) % 1;
        flick = Math.max(flick, bell((u - .87) / .035) * cycling);
      });

      // The offering hand, by mood.
      const free = w.idle + speaking;
      const rest = w.listening, gone = away;
      target.set(0, 0, 0)
        .addScaledVector(goal.set(.415, 1.425, .17), free)
        .addScaledVector(goal.set(.37, 1.3, .2), rest)
        .addScaledVector(goal.set(.33, 1.36, .25), thinking)
        .addScaledVector(goal.set(.295, 1.31, .3), wait)
        .addScaledVector(goal.set(.33, 1.17, .22), yes)
        .addScaledVector(goal.set(.25, .87, .02), gone);
      target.y += .032 * flick + .006 * breath + .018 * speaking * voice;
      const trace = live ? t * 1.9 : .8;
      target.x += .042 * thinking * cos(trace);
      target.y += .042 * thinking * sin(trace);
      pointL.set(.75 - .5 * wait - .45 * thinking - .7 * gone, .18 + .55 * thinking + .5 * flick - 1.2 * gone, .45 + .4 * wait);
      palmL.set(-.12 - .8 * gone, 1 - .3 * thinking - gone, .28 - .4 * thinking);
      leftArm.pose(target, pointL, palmL);
      leftArm.curl(1 - .7 * gone, thinking);
      targetR.set(-.268, .875 + .008 * breath, .035 - .11 * step);
      pointR.set(-.06, -1, .16);
      palmR.set(1, 0, -.15);
      rightArm.pose(targetR, pointR, palmR);
      rightArm.curl(.25, 0);
      cascade.position.copy(rightArm.shoulder);
      armDir.subVectors(rightArm.elbow, rightArm.shoulder).normalize();
      cascade.quaternion.setFromUnitVectors(up, armDir);

      const landed = live ? smooth(f.presence, .15, 1) : 1;
      collarFlock(f, t, voice, landed);
      armFlock(f, t, voice, landed);

      // Palm centre in figure space, for the birds to cross.
      torso.updateMatrix();
      palm.set(0, .048, .012).applyQuaternion(leftArm.hand.group.quaternion).add(leftArm.hand.group.position).applyMatrix4(torso.matrix);

      birds.forEach((bird, i) => {
        const u = ((t / 15 + .5 - i * .2) % 1 + 1) % 1;
        circuit(bird.pos, i, u, t);
        circuit(forward, i, (u + .006) % 1, t + .09).sub(bird.pos);
        const aloft = u < .56 ? 1 : 0;
        // Hovering birds face out toward the colleague. Travelling birds face their path.
        if (aloft || forward.lengthSq() < 1e-6) forward.set(.9, .22 + .09 * i % .3, .28 + .12 * sin(t * .8 + i * 2.1));
        else forward.normalize();
        let folded = bell((u - .75) / .04) * cycling;
        let level = 1;
        bird.pos.multiplyScalar(cycling);
        ahead.set(0, 0, 0);

        // Thinking: two birds turn about each other, three settle into the gap.
        if (i < 2) {
          const a = (live ? t * 1.6 : .5) + i * pi;
          ahead.set(.35 + .13 * cos(a), 1.66 + .1 * sin(a), .2 + .045 * sin(a));
          bird.pos.addScaledVector(ahead, thinking);
          forward.lerp(goal.set(-sin(a), cos(a), .2), thinking);
        } else bird.pos.addScaledVector(gap, thinking), folded += thinking;
        // Needs you: one amber swallow waits above the palm.
        if (i === 0) {
          bird.pos.addScaledVector(goal.copy(palm).setY(palm.y + .075), wait);
          forward.lerp(goal.set(.9, .15, .4), wait);
        } else bird.pos.addScaledVector(gap, wait), folded += wait;
        // Approved: one mint swallow lifts and folds itself into the gap.
        if (i === 0) {
          const k = live ? smooth(beat, 0, 1) : 0;
          bird.pos.addScaledVector(goal.set(gap.x + .025, gap.y + .045 + .1 * k, gap.z + .065), yes);
          forward.lerp(goal.set(.85, .45, .3), yes);
          folded += yes * (.82 - .6 * k);
        } else bird.pos.addScaledVector(gap, yes), folded += yes;
        // Leaving: the flock strings out behind her.
        bird.pos.addScaledVector(goal.set(.13 + .11 * sin(t * 2 + i * 2), 1.34 + .085 * i + .03 * sin(t * 3 + i), .1 + .05 * i), gone);
        forward.lerp(goal.set(0, .1, -1), gone);

        folded = limit(folded);
        const perched = (i !== 0 ? Math.max(thinking * Number(i > 1), wait, yes) : 0);
        level *= 1 - smooth(perched, .65, .98);
        if (live) {
          bird.pos.x -= .045 * f.travel.x * aloft;
          bird.pos.z -= .045 * f.travel.z * aloft;
        }
        // They arrive as one of the flock, from above, then settle into their circuit.
        const come = live ? smooth(f.presence, .3 + i * .08, .7 + i * .07) : 1;
        bird.pos.lerp(gap, 1 - come);
        bird.pos.y += .2 * sin(pi * come);
        bird.pos.y = Math.min(1.717, bird.pos.y);
        // Wingtips included, the flock stays inside her circle.
        const reach = Math.hypot(bird.pos.x, bird.pos.z);
        if (reach > .44) {
          bird.pos.x *= .44 / reach;
          bird.pos.z *= .44 / reach;
        }

        forward.normalize();
        back.set(0, .65, .75 - .12 * (i % 3)).normalize();
        back.addScaledVector(forward, -back.dot(forward)).normalize();
        side.crossVectors(forward, back);
        bird.group.position.copy(bird.pos);
        bird.group.quaternion.setFromRotationMatrix(orient.makeBasis(side, forward, back));
        bird.group.scale.setScalar(Math.max(.0001, level * (.95 - .12 * folded)));
        const beatRate = live ? t * 7.5 + bird.seed * 4 : .9 + bird.seed * 4;
        const flap = mix(.12 + .55 * sin(beatRate), .1 + .65 * sin(t * 11 - i * .5) * voice + .18, speaking)
          * (1 - wait * .8) * (1 - yes * .8);
        bird.wings.forEach((wing, k) => {
          const s = k ? 1 : -1;
          wing.rotation.set(0, -s * flap * (1 - folded), -s * 1.13 * folded, 'YXZ');
        });
        const amberness = i === 0 ? wait : 0, mintness = i === 0 ? yes : 0;
        bird.mat.emissive.copy(black).lerp(amber, amberness * .42).lerp(mint, mintness * .42);
        bird.halo.material.color.copy(champagne).lerp(amber, amberness).lerp(mint, mintness);
        bird.halo.material.opacity = (.55 + .35 * f.night + .1 * voice) * show.value;
        bird.halo.scale.setScalar(.065 + .1 * (amberness + mintness) + .025 * f.night);
      });
    },
  };
}
