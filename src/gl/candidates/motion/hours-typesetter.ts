import {
  BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, DoubleSide, DynamicDrawUsage, Euler,
  Float32BufferAttribute, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, TubeGeometry, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Mood } from '../kit';
import { add, bell, cos, cut, limit, pi, sin, type Section } from './form';
import { Engraving } from './etch';
import { sculpt } from './sculpt';
import { projection } from './projection';
import { leg } from './tailor';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const smooth = MathUtils.smoothstep;
const noise = (n: number) => { const s = sin(n * 91.7 + 4.1) * 43758.55; return s - Math.floor(s); };

/** A tapered sweep with its uv in metres, so the halftone keeps one grain everywhere. */
function sweep(points: Vector3[], radius: (t: number) => number, sides = 10, steps = 24, flat = 1) {
  const curve = new CatmullRomCurve3(points), length = curve.getLength();
  const frames = curve.computeFrenetFrames(steps, false);
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const p = V();
  for (let j = 0; j <= steps; j++) {
    const t = j / steps, r = radius(t);
    curve.getPointAt(t, p);
    const n = frames.normals[j]!, b = frames.binormals[j]!;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 2 * pi;
      position.push(p.x + r * (cos(a) * n.x + sin(a) * b.x), p.y + r * (cos(a) * n.y + sin(a) * b.y),
        p.z + r * (cos(a) * n.z + sin(a) * b.z) * flat);
      uv.push((i / sides) * 2 * pi * r, t * length);
      if (i === sides || j === steps) continue;
      const k = j * (sides + 1) + i;
      index.push(k, k + 1, k + sides + 2, k, k + sides + 2, k + sides + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
const tube = (points: Vector3[], width: number, steps = 40) =>
  new TubeGeometry(new CatmullRomCurve3(points), steps, width, 5);
function metres(g: BufferGeometry, around: number, up: number) {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * around, uv.getY(i) * up);
  return g;
}

export function create(): Candidate {
  const root = new Group(), figure = new Group(), body = new Group(), head = new Group();
  root.add(figure);
  figure.add(body);
  body.add(head);

  const m = projection('slice', 0.019, 1);
  m.shared.body.value.setHex(0xc9843c);
  const shared = { top: m.shared.top, dusk: m.shared.dusk, voice: m.shared.voice, toRig: m.shared.toRig };

  /** Cloth is a graded halftone. Skin (lines = 1) carries continuous contours. */
  function weave(base: number, dot: number, cell: number, lines = 0) {
    return new ShaderMaterial({
      side: DoubleSide,
      uniforms: { ...shared, base: { value: new Color(base) }, gilt: { value: new Color(dot) },
        cell: { value: cell }, lines: { value: lines } },
      vertexShader: /* glsl */ `
        uniform mat4 toRig;
        varying vec3 vN, vE; varying vec2 vUv; varying float vY;
        void main(){
          vec4 p = modelViewMatrix * vec4(position,1.);
          vY = (toRig * modelMatrix * vec4(position,1.)).y;
          vUv = uv; vN = normalMatrix * normal; vE = -p.xyz;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 base, gilt; uniform float cell, lines, top, dusk, voice;
        varying vec3 vN, vE; varying vec2 vUv; varying float vY;
        void main(){
          if (vY > top) discard;
          vec3 n = normalize(vN), v = normalize(vE);
          if (!gl_FrontFacing) n = -n;
          float facing = clamp(abs(dot(n,v)),0.,1.);
          float sun = max(0., dot(n, normalize(vec3(-.6,.65,.45))));
          float fill = max(0., dot(n, normalize(vec3(.85,.15,.3))));
          float rim = pow(1.-facing, 2.6);
          vec2 q = vUv / cell;
          q.x += .5 * mod(floor(q.y), 2.);
          float size = .13 + .2*(1.-sun) * .5 + .14*sun + .08*rim;
          float aa = max(.02, fwidth(q.y));
          float d = 1. - smoothstep(size-aa, size+aa, length(fract(q)-.5));
          d = mix(d, .2, smoothstep(.3,.75,aa));
          float s = vUv.y / cell, fw = max(.001, fwidth(s));
          float line = mix(1.-smoothstep(.08, .08+fw*1.4, abs(fract(s)-.5)), .2, smoothstep(.25,.7,fw));
          float mark = mix(d, line, lines);
          vec3 c = base * (.3 + .62*sun + .28*fill + .12*facing);
          c = mix(c, gilt*(.55+.6*sun+.3*fill), mark*(.66+.2*rim));
          c += gilt * (rim*.55 + voice*.06*mark);
          c += vec3(1.,.82,.5) * exp(-abs(top-vY)*60.) * 1.5;
          gl_FragColor = vec4(c*(1.-.12*dusk) + gilt*mark*.16*dusk, 1.);
          #include <colorspace_fragment>
        }`,
    });
  }
  const coatCloth = weave(0xa98b65, 0xffe0ad, 0.0085);
  const shirt = weave(0x34200f, 0xc08a50, 0.006);
  const skin = weave(0xa45e24, 0xffbd66, 0.0046, 1);
  const trouser = weave(0x4b3424, 0xb98a55, 0.008);
  const hem = new MeshBasicMaterial({ color: 0xffd79a, toneMapped: false });
  const rimBrass = finish(0x6e4a24, 0.3, 0.75, 0x6e4a24, 0.35);
  const shoe = finish(0x6b371b, 0.35, 0.2, 0x3a1a0a, 0.5);
  const silver = finish(0xc7bfae, 0.5, 0.25, 0x756650, 0.34);

  // The long coat: one tailored envelope, parted below the fastening.
  const rows: Section[] = [
    [0.43, 0.235, 0.158, -0.012], [0.445, 0.236, 0.159, -0.012], [0.66, 0.225, 0.158, -0.006],
    [0.9, 0.195, 0.141, -0.006], [1.06, 0.153, 0.11, -0.008], [1.2, 0.166, 0.12, -0.002],
    [1.31, 0.192, 0.128, 0.002], [1.385, 0.219, 0.112, -0.006], [1.428, 0.2, 0.094, -0.012],
    [1.462, 0.133, 0.078, -0.016], [1.487, 0.066, 0.062, -0.014],
  ];
  const coatShape = cut(rows, (p, a) => {
    const fall = limit((1.02 - p.y) / 0.59);
    const fold = 1 + fall * 0.05 * cos(9 * a + 2 * p.y) + 0.012 * bell((p.y - 1.14) / 0.08) * sin(60 * p.y + 3 * a);
    p.x *= fold;
    p.z *= fold;
    const front = Math.atan2(sin(a), cos(a));
    p.y += 0.13 * fall ** 3 * bell(front / 0.3);
    p.z -= 0.018 * fall * bell(front / 0.09);
  }, 96, 5);
  add(body, metres(coatShape, 1.05, 1.06), coatCloth);

  /** Find the front of the cut at a height, to lay seams and lapels on it. */
  const cp = coatShape.getAttribute('position');
  const ringCount = cp.count / 96;
  function onCoat(a: number, y: number, lift: number) {
    const turn = ((a / (2 * pi) + 1) % 1) * 96;
    const column = (s: number) => {
      let j = 0;
      while (j < ringCount - 2 && cp.getY((j + 1) * 96 + s) < y) j++;
      const k = j * 96 + s, n = k + 96;
      const f = limit((y - cp.getY(k)) / Math.max(1e-5, cp.getY(n) - cp.getY(k)));
      return V(MathUtils.lerp(cp.getX(k), cp.getX(n), f), y, MathUtils.lerp(cp.getZ(k), cp.getZ(n), f));
    };
    const s = Math.floor(turn);
    return column(s % 96).lerp(column((s + 1) % 96), turn - s).add(V(sin(a) * lift, 0, cos(a) * lift));
  }

  const seams: BufferGeometry[] = [];
  // Shirt placket showing in the open V, then the two turned lapels over it.
  const vee: number[] = [], veeUv: number[] = [], veeIndex: number[] = [];
  for (let j = 0; j <= 16; j++) {
    const t = j / 16, y = 1.2 + 0.282 * t;
    for (let i = 0; i <= 8; i++) {
      const u = i / 4 - 1, p = onCoat(u * (0.02 + 0.5 * t ** 0.8), y, 0.004);
      vee.push(p.x, p.y, p.z);
      veeUv.push(u * 0.06, y);
      if (i === 8 || j === 16) continue;
      const k = j * 9 + i;
      veeIndex.push(k, k + 1, k + 10, k, k + 10, k + 9);
    }
  }
  const placket = new BufferGeometry();
  placket.setAttribute('position', new Float32BufferAttribute(vee, 3));
  placket.setAttribute('uv', new Float32BufferAttribute(veeUv, 2));
  placket.setIndex(veeIndex);
  placket.computeVertexNormals();
  add(body, placket, shirt);
  const lapelPath: Vector3[][] = [];
  for (const side of [-1, 1]) {
    const pos: number[] = [], uv: number[] = [], index: number[] = [];
    const outer: Vector3[] = [], inner: Vector3[] = [];
    for (let j = 0; j <= 24; j++) {
      const t = j / 24, y = 1.18 + 0.302 * t;
      const notch = 1 - 0.45 * bell((t - 0.73) / 0.045);
      const width = (0.05 + 0.56 * sin(pi * Math.min(0.92, t * 0.94)) ** 0.8) * notch;
      for (let i = 0; i <= 6; i++) {
        const u = i / 6, a = side * (0.03 + 0.5 * t ** 0.8 + u * width);
        const p = onCoat(a, y, 0.008 + 0.012 * sin(pi * u) * t + 0.004 * (1 - u));
        pos.push(p.x, p.y, p.z);
        uv.push(u * 0.075, y);
        if (i === 0) inner.push(p);
        if (i === 6) outer.push(p);
        if (i === 6 || j === 24) continue;
        const k = j * 7 + i;
        index.push(k, k + 1, k + 8, k, k + 8, k + 7);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    add(body, g, coatCloth);
    lapelPath.push(outer);
    seams.push(tube(outer, 0.0018), tube(inner, 0.0012));
    // Coat fronts, patch pockets and a sleeve-head seam.
    seams.push(tube([1.17, 1.05, 0.9, 0.74, 0.6].map((y) => onCoat(side * (0.04 + 0.1 * limit((0.9 - y) / 0.3)), y, 0.002)), 0.0014));
    seams.push(tube([0.38, 0.6, 0.82, 1.04].map((a) => onCoat(side * a, 0.875, 0.004)), 0.0016, 16));
    seams.push(tube([1.14, 1.25, 1.34, 1.43].map((y, i) => onCoat(side * (2.55 - i * 0.04), y, 0.001)), 0.001, 16));
  }
  seams.push(tube(Array.from({ length: 49 }, (_, i) => {
    const s = Math.round((i / 48) * 95) % 96;
    return V(cp.getX(s), cp.getY(s) + 0.004, cp.getZ(s));
  }), 0.0019, 96));
  seams.push(tube([-2.4, -1.9, -1.5].map((a) => onCoat(a, 1.03, 0.003)), 0.0016, 16));
  seams.push(tube([1.5, 1.9, 2.4].map((a) => onCoat(a, 1.03, 0.003)), 0.0016, 16));
  add(body, mergeGeometries(seams), hem);
  for (const y of [1.14, 1.04]) {
    const b = add(body, new SphereGeometry(0.0095, 14, 10), rimBrass);
    b.position.copy(onCoat(0.06, y, 0.004));
    b.scale.z = 0.5;
  }
  // Neck and a standing shirt collar, open at the throat.
  add(body, metres(cut([[1.44, 0.07, 0.056, -0.016], [1.5, 0.052, 0.052, -0.012],
    [1.555, 0.047, 0.047, -0.006], [1.6, 0.038, 0.036, 0]], undefined, 40, 4), 0.31, 0.16), skin);
  add(body, metres(cut([[1.455, 0.075, 0.066, -0.014], [1.51, 0.061, 0.062, -0.012]], (p, a) => {
    p.y -= 0.04 * Math.max(0, cos(a)) ** 6 * limit((p.y - 1.455) / 0.055);
  }, 48, 3), 0.43, 0.06), shirt);

  // The head: an etched bald crown, then silver side hair, brows and a short beard.
  head.position.set(0, 1.499, 0.003);
  head.scale.set(0.987, 0.97, 0.982);
  const pen = new Engraving();
  const bust = sculpt('folio', pen);
  const stretch = pen.stretch;
  pen.mount(head, m, 0, false);
  const mm = (x: number, y: number, z: number) =>
    V(x * 0.001, (y - (stretch - 1) * Math.max(0, 138 - y)) * 0.001, (z < 0 ? z * 0.806 : z) * 0.001);
  const skin3 = (a: number, y: number, off: number) => {
    const [x, , z] = bust.skull(a, y);
    return mm(x + sin(a) * off, y, z + cos(a) * off);
  };
  const strands: Matrix4[] = [];
  const up = V(0, 1, 0), flow = V(), q = new Quaternion();
  function tuft(at: Vector3, dir: Vector3, length: number, width: number) {
    q.setFromUnitVectors(up, flow.copy(dir).normalize());
    strands.push(new Matrix4().compose(at.clone().addScaledVector(flow, length * 0.42), q, V(width, length, width)));
  }
  function mat3(cols: number, rowsN: number, at: (u: number, v: number) => Vector3) {
    const g = new PlaneGeometry(1, 1, cols, rowsN), p = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const s = at(uv.getX(i), uv.getY(i));
      p.setXYZ(i, s.x, s.y, s.z);
    }
    g.computeVertexNormals();
    add(head, g, silver);
  }
  silver.side = DoubleSide;
  // Beard runs from sideburn to sideburn, leaving the mouth open.
  const beardAt = (u: number, v: number, off: number) => {
    const a = (u * 2 - 1) * 1.38;
    const side = smooth(Math.abs(a), 0.35, 1.3);
    const high = 58 + 8 * smooth(Math.abs(a), 0.22, 0.55) + 55 * side ** 2.2;
    const low = 29 + 24 * side;
    const y = MathUtils.lerp(low, high, v);
    const p = skin3(a, y, off * (0.35 + 0.65 * sin(pi * limit(v * 0.9 + 0.05))) * (1 - 0.6 * side));
    p.y -= 0.011 * (1 - v) ** 2 * bell(a / 0.65);
    return p;
  };
  mat3(52, 12, (u, v) => beardAt(u, v, 3.2));
  for (let i = 0; i < 620; i++) {
    const u = noise(i), v = noise(i + 700);
    const a = (u * 2 - 1) * 1.38;
    tuft(beardAt(u, v * 0.96, 3.6), V(sin(a) * 0.35, -1, cos(a) * 0.3 + 0.1), 0.01 + 0.008 * noise(i + 9), 0.0011);
  }
  // Moustache: two soft wings combed away from the philtrum.
  const lipHairs: BufferGeometry[] = [];
  for (const s of [-1, 1]) for (let k = 0; k < 7; k++) {
    const d = k * 0.55;
    lipHairs.push(sweep([bust.surface(s * 2, 86 - d, 4), bust.surface(s * 12, 83 - d, 5),
      bust.surface(s * 22, 79 - d, 4), bust.surface(s * 30, 78 - d * 0.6, 2)].map(([x, y, z]) => mm(x, y, z)),
      (t) => 0.0015 * sin(pi * (0.08 + 0.9 * t)), 5, 14));
  }
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
    lipHairs.push(sweep([12, 27, 40, 53].map((x, i) => {
      const [px, py, pz] = bust.surface(s * x, [146, 153, 153, 146][i]! + k * 1.1, 2.4);
      return mm(px, py, pz);
    }), (t) => 0.0007 * sin(pi * (0.08 + 0.86 * t)), 5, 12));
  }
  add(head, mergeGeometries(lipHairs), silver);
  // A horseshoe of hair behind the ears. The crown stays bare.
  for (let i = 0; i < 760; i++) {
    const s = i % 2 ? 1 : -1, a = s * (1.45 + noise(i + 31) * (pi - 1.45));
    const low = 108 - 20 * smooth(Math.abs(a), 1.9, 2.8);
    const y = low + noise(i + 77) * (190 - low - 20 * bell((Math.abs(a) - 1.5) / 0.25));
    const clearEar = Math.abs(a) < 1.95 && y < 147;
    const angle = clearEar ? s * (2 + 0.3 * noise(i)) : a;
    tuft(skin3(angle, y, 1), V(sin(angle) * 0.34, -0.35 + noise(i + 3) * 0.5, cos(angle) * 0.34 - 0.75),
      0.017 + 0.014 * noise(i + 5), 0.0012);
  }
  const hair = new InstancedMesh(new ConeGeometry(1, 1, 4), silver, strands.length);
  strands.forEach((s, i) => hair.setMatrixAt(i, s));
  head.add(hair);
  // A warm catchlight in each eye keeps the gaze present.
  for (const x of [-bust.span, bust.span]) {
    const [px, py, pz] = bust.surface(x - 1.5, 132.3, 2.9);
    add(head, new SphereGeometry(0.00125, 8, 6), hem).position.copy(mm(px, py, pz));
  }
  // Half-moon reading glasses, low on the nose.
  const frames: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const rim = Array.from({ length: 33 }, (_, i) => {
      const a = (i / 32) * 2 * pi;
      return mm(s * (26 + 19 * cos(a)), 115 + (sin(a) > 0 ? 6 : 10) * sin(a), 103 - 5 * cos(a));
    });
    frames.push(tube(rim, 0.0012, 48));
    frames.push(tube([mm(s * 45, 117, 96), mm(s * 66, 125, 72), mm(s * (bust.width + 4), 137, 16),
      mm(s * (bust.width + 4), 139, -8), mm(s * (bust.width + 1), 121, -24)], 0.0011, 30));
  }
  frames.push(tube([mm(-8, 118, 105), mm(0, 123, 108), mm(8, 118, 105)], 0.0012, 12));
  add(head, mergeGeometries(frames), rimBrass);

  // Trousers and laced shoes.
  const legCloth = { cloth: trouser, dark: trouser, hem: rimBrass, skin: shoe, cable: trouser };
  const rightLeg = leg(figure, 1, false, legCloth), leftLeg = leg(figure, -1, false, legCloth);
  figure.children.forEach((child) => {
    if (child instanceof Mesh && child.material === trouser) metres(child.geometry as BufferGeometry, 0.45, 0.86);
  });

  // Arms: unit-length tubes aimed between joints each frame.
  const limb = (r0: number, r1: number, r2: number) => {
    const g = sweep([V(0, 0, 0), V(0, 0.5, 0), V(0, 1, 0)],
      (t) => (t < 0.5 ? MathUtils.lerp(r0, r1, t * 2) : MathUtils.lerp(r1, r2, t * 2 - 1)) *
        (1 + 0.04 * sin(t * 37) * bell((t - 0.8) / 0.18)), 18, 24);
    return metres(g, 1, 0.29);
  };
  const delta = V(), pole = V(), elbow = V(), wrist = V(), shoulder = V();
  const aim = (mesh: Mesh, from: Vector3, to: Vector3) => {
    delta.subVectors(to, from);
    mesh.position.copy(from);
    mesh.scale.y = delta.length();
    mesh.quaternion.setFromUnitVectors(up, delta.normalize());
  };
  function makeArm(side: number) {
    const upper = add(body, limb(0.052, 0.048, 0.042), coatCloth);
    const fore = add(body, limb(0.044, 0.039, 0.031), coatCloth);
    const shoulderCap = add(body, metres(new SphereGeometry(0.05, 18, 12), 0.31, 0.15), coatCloth);
    const joint = add(body, metres(new SphereGeometry(0.043, 16, 10), 0.27, 0.13), coatCloth);
    const cuff = add(body, new TubeGeometry(new CatmullRomCurve3(
      Array.from({ length: 16 }, (_, i) => V(0.033 * cos((i / 16) * 2 * pi), 0, 0.033 * sin((i / 16) * 2 * pi))), true), 40, 0.0035, 6), hem);
    shoulderCap.position.set(side * 0.172, 1.37, -0.012);
    shoulderCap.scale.set(0.95, 1.1, 0.95);
    return (target: Vector3) => {
      shoulder.set(side * 0.172, 1.37, -0.012);
      delta.subVectors(target, shoulder);
      const reach = delta.length();
      delta.normalize();
      const a = Math.max(0.285, reach * 0.52), b = Math.max(0.255, reach * 0.483);
      const along = (a * a - b * b + reach * reach) / (2 * reach);
      pole.set(side * 0.8, -1, -0.45);
      pole.addScaledVector(delta, -pole.dot(delta)).normalize();
      elbow.copy(shoulder).addScaledVector(delta, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
      wrist.copy(target);
      aim(upper, shoulder, elbow);
      aim(fore, elbow, wrist);
      joint.position.copy(elbow);
      cuff.position.copy(elbow).lerp(wrist, 0.9);
      cuff.quaternion.copy(fore.quaternion);
    };
  }
  const rightArm = makeArm(1), leftArm = makeArm(-1);

  /** A hand built around its own pinch point (origin). The sheet lies in XY:
   * thumb on +Z, fingers cradling from -Z. `point` frees the index finger. */
  function handShape(s: number, point = false) {
    const P = (x: number, y: number, z: number) => V(s * x, y, z);
    const finger = (pts: Vector3[], r: number) =>
      sweep(pts, (t) => r * (1 - 0.3 * t + 0.08 * bell((t - 0.6) / 0.09)) * (t > 0.93 ? Math.sqrt(Math.max(0.05, 1 - ((t - 0.93) / 0.07) ** 2)) : 1), 10, 22);
    const parts = [
      sweep([P(0.083, -0.052, -0.006), P(0.064, -0.038, -0.012), P(0.045, -0.025, -0.019), P(0.033, -0.018, -0.02)],
        (t) => 0.022 + 0.006 * sin(pi * t), 16, 16, 0.55),
      finger([P(0.066, -0.047, 0), P(0.043, -0.035, 0.014), P(0.019, -0.016, 0.014), P(-0.002, -0.002, 0.01)], 0.0112),
      finger(point ? [P(0.04, -0.011, -0.018), P(0.014, 0.002, -0.012), P(-0.012, 0.012, -0.004), P(-0.036, 0.02, 0.006)]
        : [P(0.04, -0.011, -0.018), P(0.022, 0.009, -0.022), P(0.003, 0.012, -0.016), P(-0.015, 0.008, -0.01)], 0.0095),
    ];
    for (let i = 1; i < 4; i++) {
      const y = -0.011 - i * 0.017;
      parts.push(finger(point
        ? [P(0.043, y, -0.018), P(0.017, y + 0.004, -0.028), P(0.014, y - 0.002, -0.006), P(0.033, y - 0.002, 0)]
        : [P(0.043, y, -0.019), P(0.022, y + 0.007, -0.031), P(0.001, y + 0.007, -0.025), P(-0.011 + i * 0.006, y + 0.005, -0.012)],
        0.0095 - i * 0.0006));
    }
    return mergeGeometries(parts);
  }
  const rightHand = add(body, handShape(1), skin);
  const leftHand = add(body, handShape(-1), skin);
  const leftPoint = add(body, handShape(-1, true), skin);

  // Two glass leaves: curved, edged, printed with a flowing halftone contour.
  const W = 0.19, H = 0.235;
  function leaf() {
    const uniforms = {
      tint: { value: new Color(0xffc477) }, curl: { value: 0 }, glint: { value: -1 }, show: { value: 1 }, alarm: { value: 0 },
      clock: m.shared.clock,
    };
    const material = new ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: DoubleSide,
      vertexShader: /* glsl */ `
        uniform float curl;
        varying vec2 vUv;
        void main(){
          vUv = uv; vec3 p = position;
          p.z += .016*p.x*p.x*90. ;
          float c = max(0., uv.x + uv.y - 1.05);
          p.z -= curl*.13*c*c;
          p.y += curl*.04*c;
          gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 tint; uniform float glint, show, clock, curl, alarm;
        varying vec2 vUv;
        void main(){
          vec2 e = min(vUv, 1.-vUv) * vec2(${W}, ${H});
          float edge = 1.-smoothstep(.0015,.0035,min(e.x,e.y));
          vec2 q = vUv*vec2(30.,37.);
          float wave = exp(-pow((vUv.y - .5 - .2*sin(vUv.x*5.+.6))*6.,2.));
          float aa = fwidth(q.x);
          float d = (1.-smoothstep(.1+.22*wave-aa, .1+.22*wave+aa, length(fract(q)-.5)));
          d *= step(.07,vUv.x)*step(vUv.x,.93)*step(.07,vUv.y)*step(vUv.y,.93);
          float g = glint < 0. ? 0. : exp(-pow((vUv.x+vUv.y*.4 - glint*1.7 + .15)*6.,2.));
          float corner = curl*smoothstep(1.45,1.85,vUv.x+vUv.y);
          vec3 c = tint*(.55+.45*vUv.y) + vec3(1.,.9,.68)*(edge*.6 + d*(.2+.55*wave) + corner*.5);
          c = mix(c, vec3(.3,1.,.68), g);
          c = mix(c, tint*(.95+.3*edge+.2*d), alarm);
          float a = .24 + .45*alarm + .72*edge + d*(.3+.55*wave) + .7*g + .3*corner;
          gl_FragColor = vec4(c, min(1.,a)*show);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = add(body, new PlaneGeometry(W, H, 20, 24), material);
    mesh.renderOrder = 2;
    return { mesh, uniforms };
  }
  const top = leaf(), under = leaf();

  // Where the proofs are set down: a slim walnut and brass rest.
  const stand = new Group();
  stand.position.set(0.31, 0, 0.27);
  root.add(stand);
  const walnut = finish(TONE.walnut, 0.6, 0.05, TONE.walnut, 0.3);
  add(stand, mergeGeometries([
    sweep([V(0, 0.01, 0), V(0, 0.45, 0), V(0, 0.9, 0)], () => 0.011, 8, 4),
    sweep([V(-0.09, 0.012, 0), V(0, 0.03, 0), V(0.09, 0.012, 0)], () => 0.008, 8, 8),
    sweep([V(0, 0.012, -0.09), V(0, 0.03, 0), V(0, 0.012, 0.09)], () => 0.008, 8, 8),
  ]), rimBrass);
  add(stand, sweep([V(-0.11, 0.905, 0), V(0, 0.9, 0), V(0.11, 0.905, 0)], () => 0.018, 8, 8), walnut);

  // Gold motes gather from the air into the lapel and climb toward the neck.
  const MOTES = 110;
  const motes = new InstancedMesh(new SphereGeometry(1, 6, 4), hem, MOTES);
  motes.instanceMatrix.setUsage(DynamicDrawUsage);
  motes.frustumCulled = false;
  body.add(motes);
  const homes = Array.from({ length: MOTES }, (_, i) => {
    const edge = lapelPath[i % 2]!, t = noise(i + 11);
    return edge[Math.floor(t * (edge.length - 1))]!.clone().add(V((i % 2 ? -1 : 1) * noise(i) * 0.015, noise(i + 2) * 0.01, 0.009));
  });
  const lamp = glow(TONE.light, 0.34, 0.2);
  lamp.position.set(0, 1.3, 0.3);
  body.add(lamp);

  figure.traverse((node) => {
    if (node instanceof Mesh && (node.material as Material & { isShaderMaterial?: boolean }).isShaderMaterial)
      node.onBeforeRender = () => { m.shared.toRig.value.copy(root.matrixWorld).invert(); };
  });

  // Leaf poses in body space: x, y, z, pitch, yaw, roll.
  const a = new Float32Array(6), b = new Float32Array(6);
  const mix = (out: Float32Array, k: number, ...to: number[]) => {
    for (let i = 0; i < 6; i++) out[i] = MathUtils.lerp(out[i]!, to[i]!, k);
  };
  const set = (out: Float32Array, ...to: number[]) => mix(out, 1, ...to);
  const euler = new Euler(), gripQ = new Quaternion(), matrix = new Matrix4(), one = V(1, 1, 1);
  const grip = V(), at = V(), off = V(), rightAt = V(), leftAt = V(), rightQ = new Quaternion(), leftQ = new Quaternion();
  const restQ = [new Quaternion().setFromEuler(new Euler(0.2, -0.5, -1.25)), new Quaternion().setFromEuler(new Euler(0.2, 0.5, 1.25))];
  const onLeaf = (pose: Float32Array, x: number, y: number, outPos: Vector3, outQ: Quaternion) => {
    outQ.setFromEuler(euler.set(pose[3]!, pose[4]!, pose[5]!, 'YXZ'));
    matrix.compose(at.set(pose[0]!, pose[1]!, pose[2]!), outQ, one);
    outPos.set(x, y, 0.016 * x * x * 90).applyMatrix4(matrix);
  };
  const dummy = new Matrix4(), mote = V(), honey = new Color(0xffc477), amber = new Color(TONE.amber).multiplyScalar(1.1);
  const WRIST = [V(0.083, -0.052, -0.006), V(-0.083, -0.052, -0.006)];
  let previous: Mood = 'idle', phase = 0, walk = 0, speed = 0;

  return { root, update(f) {
    const w = f.weight, live = !f.reduced, t = live ? f.time : 0;
    if (previous !== f.mood) phase = 0;
    previous = f.mood;
    phase = live && f.dt > 0 ? phase + f.dt : 6;
    const wait = w['needs-you'], away = w.unbound, listen = w.listening, think = w.thinking, speak = w.speaking, ok = w.approved;
    const voice = live ? f.voice : 0.6 * speak;
    const key = live ? f.beat : 0;
    const arrive = limit(f.presence);

    // Departure: set the proofs down, turn, walk to the back of the circle, dissolve.
    const u = f.reduced ? 2.25 : f.mood === 'unbound' ? (f.dt > 0 ? phase : 6) : 6;
    const down = away * smooth(u, 0.05, 0.85);
    const turned = away * smooth(u, 0.9, 1.65);
    const gone = away * smooth(u, 1.45, 3.1);
    const vanish = away * (f.reduced ? 0 : smooth(u, 2.5, 3.5));
    const cutLine = Math.min(smooth(arrive, 0, 0.82), 1 - vanish) * 2;
    m.shared.top.value = cutLine;
    m.shared.clock.value = t;
    m.shared.dusk.value = f.night;
    m.shared.voice.value = voice;
    silver.emissiveIntensity = 0.34 + 0.55 * f.night;
    root.visible = f.presence > 0;
    figure.visible = cutLine > 0.03;
    head.visible = cutLine > 1.68;
    motes.visible = cutLine > 1.2 || arrive > 0.05;

    const moving = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
    speed = f.dt > 0 && live ? MathUtils.damp(speed, moving, 12, f.dt) : moving;
    const stepping = Math.max(speed, away * sin(pi * limit((u - 1.45) / 1.65)) * 0.9, f.reduced ? away * 0.7 : 0);
    walk = f.reduced ? 1.2 : walk + stepping * f.dt * 7;
    const step = sin(walk) * stepping;
    rightLeg(step, Math.max(0, cos(walk)) * stepping, 0.04 * ok * key, 0.035);
    leftLeg(-step, Math.max(0, -cos(walk)) * stepping, 0.04 * ok * key, 0.025);

    const breath = live ? sin(t * 1.7) : 0;
    figure.position.set(0, 0, -0.3 * gone);
    figure.rotation.y = pi * turned - 0.15 * (1 - arrive);
    body.position.set(0.008 * (live ? sin(t * 0.6) : 0) * (1 - listen), 0.003 * breath + 0.009 * step * step, 0);
    body.rotation.set(0.025 * listen + 0.035 * ok * key - 0.02 * f.travel.z * Number(live),
      0.07 * think - 0.1 * wait + 0.18 * listen * f.look.yaw, -0.012 * think - 0.015 * f.travel.x * Number(live));

    // Idle: every few breaths the pair is knocked square against the thumb.
    const cycle = (t % 7.5) / 7.5;
    const tap = live ? sin(pi * limit((cycle - 0.08) / 0.34)) ** 2 : 0;
    const knock = tap * sin(t * 11) * w.idle;
    const lift = live ? sin(pi * limit((cycle - 0.55) / 0.4)) ** 0.8 * w.idle * (1 - moving) : 0;
    set(a, 0.045, 1.225 + 0.008 * breath * (1 - listen) + 0.008 * Math.abs(knock), 0.3, 0.3, -0.12, -0.05 + 0.025 * knock);
    set(b, -0.04, 1.215 + 0.008 * breath * (1 - listen), 0.29, 0.3, 0.12, 0.08 - 0.045 * knock);
    // Glass to eye: the near leaf rises into the light beside his glasses.
    mix(a, lift * 0.9, 0.195, 1.475, 0.27, 0.05, -0.36, -0.1);
    mix(a, listen, 0.05, 1.17, 0.29, 0.5, -0.06, -0.02);
    mix(b, listen, -0.045, 1.165, 0.28, 0.5, 0.08, 0.04);
    mix(a, think, 0.16, 1.45, 0.3, 0.07, -0.3, -0.08);
    mix(b, think, 0.148, 1.442, 0.29, 0.07, -0.3, -0.03);
    mix(a, speak, 0.075, 1.29, 0.31, 0.24, -0.2, -0.06);
    mix(a, wait, 0.390, 1.35, 0.11, 0, -0.12, -0.08);
    mix(b, wait, -0.105, 1.11, 0.25, 0.6, 0.15, 0.2);
    mix(a, ok, 0.11, 1.33, 0.3, 0.16, -0.22, -0.04);
    mix(b, ok, 0.02, 1.31, 0.29, 0.16, -0.12, 0.03);
    const rise = smooth(arrive, 0.55, 1);
    a[1] = a[1]! - 0.2 * (1 - rise);
    b[1] = b[1]! - 0.2 * (1 - rise);
    mix(a, down, 0.315, 0.934, 0.27, -1.5, 0, 0.04);
    mix(b, down, 0.3, 0.926, 0.27, -1.52, 0, -0.08);
    // The rest stays in the circle while he turns, so express its pose in body space.
    for (const pose of [a, b]) if (down > 0) {
      at.set(pose[0]!, pose[1]!, pose[2]!);
      off.set(at.x, at.y, at.z + 0.3 * gone).applyAxisAngle(up, -pi * turned);
      at.lerp(off, down);
      pose[0] = at.x; pose[1] = at.y; pose[2] = at.z;
      pose[4] = pose[4]! - pi * turned * down;
    }
    for (const [sheet, pose] of [[top, a], [under, b]] as const) {
      sheet.mesh.position.set(pose[0]!, pose[1]!, pose[2]!);
      sheet.mesh.rotation.set(pose[3]!, pose[4]!, pose[5]!, 'YXZ');
      sheet.uniforms.show.value = smooth(arrive, 0.45, 0.8) * (away > 0.5 && down > 0.98 ? 1 : 1 - vanish);
    }
    stand.visible = away > 0.02;
    stand.scale.setScalar(Math.max(0.001, smooth(away, 0, 0.7)));
    top.uniforms.tint.value.copy(honey).lerp(amber, wait);
    under.uniforms.tint.value.copy(honey);
    top.uniforms.alarm.value = wait;
    top.uniforms.curl.value = speak * limit(voice * 1.25);
    top.uniforms.glint.value = ok > 0.2 ? (f.reduced ? 0.55 : phase < 1.5 ? limit((phase - 0.15) / 1.15) : -1) : -1;
    under.uniforms.glint.value = -1;

    // Hands ride the sheets, so the pinch never comes apart.
    onLeaf(a, W / 2 - 0.012, -0.055, rightAt, rightQ);
    onLeaf(b, -W / 2 + 0.012, -0.07, leftAt, leftQ);
    const trace = 0.5 - 0.5 * cos(live ? t * 1.5 : 1.9);
    if (think > 0.001) {
      onLeaf(a, -W / 2 + 0.004 + 0.085 * smooth(trace, 0.6, 1), -0.055 + 0.17 * smooth(trace, 0, 0.65), grip, gripQ);
      // Offset so that the extended fingertip, not the palm, lands on the edge.
      grip.add(off.set(0.034, -0.02, -0.006).applyQuaternion(gripQ));
      leftAt.lerp(grip, think);
      leftQ.slerp(gripQ, think);
    }
    const release = down;
    rightAt.lerp(at.set(0.31, 0.82, 0.03 - 0.1 * step), release);
    leftAt.lerp(at.set(-0.31, 0.82, 0.03 + 0.1 * step), release);
    rightQ.slerp(restQ[0]!, release);
    leftQ.slerp(restQ[1]!, release);
    rightHand.position.copy(rightAt);
    rightHand.quaternion.copy(rightQ);
    leftHand.position.copy(leftAt);
    leftHand.quaternion.copy(leftQ);
    leftPoint.position.copy(leftAt);
    leftPoint.quaternion.copy(leftQ);
    leftPoint.visible = think > 0.5;
    leftHand.visible = !leftPoint.visible;
    rightArm(off.copy(WRIST[0]!).applyQuaternion(rightQ).add(rightAt));
    leftArm(off.copy(WRIST[1]!).applyQuaternion(leftQ).add(leftAt));

    // He reads through the lower lenses and looks up over them for you.
    const nod = ok * (f.reduced ? 0.6 : sin(pi * limit(phase / 0.9)) ** 2);
    const glance = live ? smooth(sin(t * 0.47), 0.2, 0.8) : 1;
    const reading = w.idle * (1 - 0.75 * glance * (1 - lift));
    head.rotation.set(
      0.02 + 0.25 * reading + 0.06 * think + 0.27 * nod + 0.05 * listen - 0.035 * voice * speak + f.look.pitch * (listen + speak * 0.7),
      0.1 * reading + 0.29 * lift + 0.33 * think + 0.62 * wait * (1 - glance * 0.7) + f.look.yaw * (0.9 * listen + 0.6 * speak + 0.2 * w.idle) + 0.2 * listen - 0.05 * ok,
      -0.19 * listen + 0.04 * think + 0.035 * speak * (live ? sin(t * 2.2) : 0),
      'YXZ');

    const gather = smooth(arrive, 0.15, 0.95);
    for (let i = 0; i < MOTES; i++) {
      const home = homes[i]!;
      mote.copy(home);
      const scatter = 1 - gather;
      mote.x += scatter * 0.3 * sin(i * 2.4);
      mote.y += scatter * (0.22 * cos(i * 1.7) - 0.15);
      mote.z += scatter * 0.2 * noise(i + 8);
      let size = 0.0017 + 0.0013 * noise(i + 4);
      if (live && i % 4 === 0) {
        const p = (t * 0.16 + noise(i + 6)) % 1;
        mote.lerp(off.set((i % 2 ? 1 : -1) * 0.028, 1.535, 0.035), p * p * gather);
        size *= 1 - p * 0.7;
      }
      size *= Number(mote.y < cutLine || gather < 1) * (1 - vanish) * (1 + 0.5 * voice);
      motes.setMatrixAt(i, dummy.makeScale(size, size, size).setPosition(mote));
    }
    motes.instanceMatrix.needsUpdate = true;
    lamp.material.opacity = (0.1 + 0.14 * f.night + 0.08 * ok) * (1 - away) * arrive;
  } };
}
