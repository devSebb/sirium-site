import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group,
  InstancedMesh, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, SphereGeometry,
  TubeGeometry, CatmullRomCurve3, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glow, TONE, type Candidate, type Frame } from '../kit';
import { add, bell, cos, cut, limit, pi, piping, sin, type Section } from './form';

/** Parasol: a gallery steward of about sixty-eight who carries her own shade.
 * Actor space is centred between her shoulders; the sail reaches toward +X, the empty seat. */
export function create(): Candidate {
  const dusk = { value: 0 };
  const clock = { value: 0 };

  /** Standard surface with a warm and violet grazing edge so she reads at night. */
  function cloth(color: number, roughness: number, metalness = 0, weave = 0) {
    const m = new MeshStandardMaterial({ color, roughness, metalness, side: DoubleSide });
    m.customProgramCacheKey = () => 'parasol-' + weave;
    m.onBeforeCompile = shader => {
      shader.uniforms.uDusk = dusk;
      shader.uniforms.uClock = clock;
      shader.vertexShader = 'varying vec2 vWeave; varying vec3 vPoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n vWeave = uv; vPoint = position;');
      let chunk = '';
      if (weave === 1) chunk = `
        float warp = vWeave.x * 620.0, weft = vWeave.y * 520.0;
        float fade = 1.0 - smoothstep(1.2, 3.2, fwidth(warp) + fwidth(weft));
        float basket = sin(warp) * sin(weft) * .17 + sin(weft * .31 + sin(warp * .07)) * .07;
        float fold = .09 * cos(vWeave.x * 6.2831853 * 7.0 * 2.0);
        diffuseColor.rgb *= 1.0 + basket * fade + fold;`;
      if (weave === 2) chunk = `
        float a = vPoint.x * 1900.0 + vPoint.z * 900.0, b = vPoint.y * 1900.0;
        float fade = 1.0 - smoothstep(1.2, 3.0, fwidth(a) + fwidth(b));
        diffuseColor.rgb *= 1.0 + (sin(a) * .05 + sin(b) * .07) * fade;`;
      shader.fragmentShader = 'uniform float uDusk, uClock; varying vec2 vWeave; varying vec3 vPoint;\n' +
        shader.fragmentShader
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + chunk)
          .replace('#include <opaque_fragment>', `
            float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.6);
            vec3 edge = mix(vec3(.95,.6,.25), vec3(.28,.3,.62), clamp(.5 + normal.x * .6, 0.0, 1.0));
            outgoingLight += diffuseColor.rgb * (.07 + uDusk * .12) + edge * rim * (.035 + uDusk * .3);
            #include <opaque_fragment>`);
    };
    return m;
  }

  const skin = cloth(0x6a3a28, .52);
  skin.emissive.setHex(0x6a3a28).multiplyScalar(.1);
  const lipTone = cloth(0x7d3532, .42);
  const linen = cloth(0xd9c9ac, .9, 0, 2);
  const linenFold = cloth(0xcdbb9b, .85, 0, 2);
  const ink = cloth(0x1f2a44, .85, 0, 2);
  const leather = cloth(0x87451f, .38, .1);
  const sole = cloth(0x3c2114, .7);
  const bronze = cloth(0xa87534, .34, .72);
  const brass = cloth(0xd0a35c, .27, .7);
  const silver = cloth(0xc9c5be, .6, .2);
  const brow = cloth(0x3b2a24, .8);
  const enamel = cloth(0xf4ead9, .3);
  const iris = cloth(0x25130c, .2);
  const catchlight = new MeshBasicMaterial({ color: TONE.lightHot });
  const gleam = new MeshBasicMaterial({ color: TONE.light });

  const root = new Group(), actor = new Group(), body = new Group(), head = new Group();
  root.add(actor);
  actor.add(body);
  body.add(head);

  const ball = new SphereGeometry(1, 18, 12);
  function pearl(parent: Group, material: Material, x: number, y: number, z: number, sx: number, sy = sx, sz = sx) {
    const mesh = add(parent, ball, material, x, y, z);
    mesh.scale.set(sx, sy, sz);
    return mesh;
  }
  function cord(parent: Group, material: Material, radius: number, points: number[][], taper = 0) {
    const path = new CatmullRomCurve3(points.map(p => new Vector3(p[0], p[1], p[2])));
    const rows = points.length * 7, sides = 7;
    const geometry = new TubeGeometry(path, rows, radius, sides);
    if (taper) {
      const at = geometry.getAttribute('position'), centre = new Vector3(), p = new Vector3();
      for (let j = 0; j <= rows; j++) {
        path.getPointAt(j / rows, centre);
        const k = 1 - taper + taper * sin(pi * (j / rows * .92 + .04));
        for (let i = 0; i <= sides; i++) {
          const n = j * (sides + 1) + i;
          p.fromBufferAttribute(at, n).sub(centre).multiplyScalar(k).add(centre);
          at.setXYZ(n, p.x, p.y, p.z);
        }
      }
      geometry.computeVertexNormals();
    }
    return add(parent, geometry, material);
  }

  /** Merge a group's still pieces into one draw per material. */
  function bake(group: Group, ...moving: Object3D[]) {
    const batches = new Map<Material, Mesh[]>();
    for (const child of group.children) {
      if (!(child instanceof Mesh) || child instanceof InstancedMesh || moving.includes(child)) continue;
      const material = child.material as Material;
      batches.set(material, [...(batches.get(material) ?? []), child]);
    }
    for (const [material, meshes] of batches) {
      if (meshes.length < 2) continue;
      const parts = meshes.map(mesh => {
        mesh.updateMatrix();
        return mesh.geometry.clone().applyMatrix4(mesh.matrix);
      });
      add(group, mergeGeometries(parts), material);
      for (const part of parts) part.dispose();
      group.remove(...meshes);
    }
  }

  /* ---------- torso ---------- */
  const trunkRows: Section[] = [
    [.89, .118, .088, -.008], [.95, .128, .09, -.01], [1.03, .098, .072, -.004], [1.09, .092, .068, 0],
    [1.17, .108, .085, .006], [1.25, .122, .092, .006], [1.31, .137, .075, -.006], [1.345, .14, .062, -.012],
    [1.372, .108, .052, -.014], [1.392, .058, .043, -.012], [1.415, .039, .039, -.008],
    [1.445, .036, .037, -.002], [1.475, .037, .038, .004],
  ];
  add(body, cut(trunkRows, undefined, 56, 4), skin);
  // The wrap top: cut close, a deep V, two pointed tails over the hip.
  const front = (a: number) => Math.atan2(sin(a), cos(a));
  const topRows: Section[] = [
    [.945, .14, .104, -.008], [.99, .12, .089, -.008], [1.035, .105, .08, -.004], [1.09, .098, .075, 0],
    [1.17, .115, .092, .006], [1.25, .128, .099, .006], [1.3, .137, .086, -.003], [1.335, .132, .071, -.011],
    [1.362, .112, .06, -.014],
  ];
  add(body, cut(topRows, (p, a, v) => {
    const t = front(a);
    p.y -= .098 * bell(t / .42) * v ** 5;
    p.y -= .05 * (1 - v) ** 6 * (bell((t - .3) / .6) + .3 * bell((t + .9) / .6));
    p.y -= .012 * bell((Math.abs(t) - 1.57) / .5) * v ** 8;
  }, 72, 5), linen);
  /** A flat folded band laid along the chest, from one (angle, height) to another. */
  function fold(a0: number, y0: number, a1: number, y1: number, width: number) {
    const rows = 24, positions: number[] = [], index: number[] = [], edge: number[][] = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      for (let i = 0; i <= 4; i++) {
        const u = i / 4;
        const a = MathUtils.lerp(a0, a1, t);
        const y = MathUtils.lerp(y0, y1, t) + width * (u - .5) - .012 * sin(pi * t);
        let k = 0;
        while (k < topRows.length - 2 && y > topRows[k + 1][0]) k++;
        const lo = topRows[k], hi = topRows[k + 1];
        const s = limit((y - lo[0]) / (hi[0] - lo[0]));
        const lift = .003 + .006 * u;
        const x = sin(a) * (MathUtils.lerp(lo[1], hi[1], s) + lift);
        const z = cos(a) * (MathUtils.lerp(lo[2], hi[2], s) + lift) + MathUtils.lerp(lo[3]!, hi[3]!, s);
        positions.push(x, y, z);
        if (i === 4) edge.push([x, y, z]);
        if (i < 4 && j < rows) {
          const n = j * 5 + i;
          index.push(n, n + 1, n + 6, n, n + 6, n + 5);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(new Array(positions.length / 3 * 2).fill(0), 2));
    g.setIndex(index);
    g.computeVertexNormals();
    add(body, g, linenFold);
    piping(body, linen, .0022, ...edge);
  }
  fold(-.95, 1.318, .7, 1.085, .04);
  fold(.82, 1.32, .05, 1.19, .032);
  fold(-1.5, 1.075, 1.3, 1.045, .034);
  // Trousers: one high waist over the hips.
  add(body, cut([[.835, .085, .066, -.01], [.875, .136, .096, -.012], [.93, .134, .095, -.01],
    [.985, .112, .083, -.008], [1.012, .106, .08, -.006]], undefined, 48, 4), ink);

  /* ---------- shoulder yoke, the sail's foundation ---------- */
  for (const s of [-1, 1]) {
    cord(body, leather, .0085, [[s * .105, 1.287, .079], [s * .112, 1.345, .062], [s * .11, 1.376, .012],
      [s * .104, 1.352, -.056], [s * .08, 1.29, -.082]]);
    pearl(body, brass, s * .106, 1.291, .086, .011, .011, .006);
  }
  // Flat saddle leather over each shoulder, cupping the strap.
  for (const s of [-1, 1]) pearl(body, leather, s * .112, 1.368, -.012, .036, .013, .05).rotation.z = -s * .32;
  cord(body, bronze, .01, [[-.09, 1.3, -.084], [0, 1.28, -.101], [.09, 1.3, -.084], [.135, 1.315, -.07]]);

  /* ---------- head ---------- */
  head.name = 'portrait-focus';
  head.userData.eyeHeight = 0.093;
  head.position.set(0, 1.427, .006);
  // Chin at y=0, crown at .205. Each station: height, half width, front, back.
  const planes = [
    [0, .006, .058, .042], [.006, .024, .07, .025], [.02, .038, .074, .004], [.038, .052, .076, -.024],
    [.06, .061, .079, -.05], [.085, .069, .078, -.07], [.105, .068, .077, -.08], [.128, .068, .079, -.084],
    [.155, .07, .076, -.083], [.178, .064, .064, -.072], [.195, .047, .042, -.052], [.205, .002, -.006, -.01],
  ];
  function face(x: number, y: number) {
    const ax = Math.abs(x);
    return .0125 * bell(x / .0095) * bell((y - .071) / .012) + .0075 * bell(x / .0075) * bell((y - .093) / .022)
      + .0048 * bell((ax - .012) / .0065) * bell((y - .068) / .0068)
      - .0085 * bell((ax - .029) / .015) * bell((y - .1) / .011)
      + .0042 * bell((ax - .027) / .023) * bell((y - .117) / .0075)
      + .0064 * bell((ax - .045) / .015) * bell((y - .074) / .015)
      + .0042 * bell(x / .025) * bell((y - .047) / .012)
      - .0022 * bell((ax - .032 - .25 * (y - .046)) / .0032) * bell((y - .056) / .016)
      + .0038 * bell(x / .019) * bell((y - .014) / .011);
  }
  function station(y: number) {
    let k = 0;
    while (k < planes.length - 2 && y > planes[k + 1][0]) k++;
    const a = planes[k], b = planes[k + 1], t = limit((y - a[0]) / (b[0] - a[0]));
    return [1, 2, 3].map(n => MathUtils.lerp(a[n], b[n], t));
  }
  function skull(a: number, y: number, lift = 0): [number, number, number] {
    const [w, f, b] = station(y);
    const c = cos(a), x = sin(a) * (w + lift);
    const side = -.006;
    const z = c > 0 ? side + (f - side) * c ** .82 + face(x, y) * c : side + (side - b) * c;
    return [x, y, z + c * lift];
  }
  const surface = (x: number, y: number, lift = 0): number[] => {
    const [w] = station(y);
    const p = skull(Math.asin(MathUtils.clamp(x / w, -1, 1)), y);
    return [p[0], p[1], p[2] + lift];
  };
  {
    const cols = 96, rows = 80, positions: number[] = [], index: number[] = [], uv: number[] = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        positions.push(...skull(i / cols * 2 * pi - pi, j / rows * .205));
        uv.push(i / cols, j / rows);
        if (i < cols && j < rows) {
          const n = j * (cols + 1) + i;
          index.push(n, n + 1, n + cols + 2, n, n + cols + 2, n + cols + 1);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    add(head, g, skin);
  }
  const lids: Group[] = [];
  for (const s of [-1, 1]) {
    const cx = s * .028, cz = surface(cx, .1)[2];
    const eye = new Group();
    eye.position.set(cx, .1, cz + .0012);
    eye.rotation.y = s * .22;
    head.add(eye);
    lids.push(eye);
    pearl(eye, enamel, 0, 0, -.0016, .0118, .0052, .0038);
    pearl(eye, iris, -s * .0006, .0002, .0017, .0052, .0049, .0022);
    pearl(eye, catchlight, .0017, .0017, .0039, .0011);
    cord(eye, brow, .00135, [[-.0135, -.0004, .001], [-.007, .0043, .0035], [0, .0056, .0043], [.007, .0044, .0035], [.0138, .0003, .001]], .5);
    cord(eye, skin, .0022, [[-.0135, .003, -.0004], [-.006, .0075, .0028], [.002, .0082, .0034], [.0125, .0046, .0008]], .5);
    // Lower lid lifted by the smile.
    cord(eye, skin, .0019, [[-.0125, -.0012, .0002], [-.005, -.0046, .0026], [.005, -.0045, .0026], [.0128, -.0008, .0002]], .5);
    for (let k = 0; k < 2; k++) {
      cord(head, brow, .00045, [surface(s * .043, .097 - k * .006, .0002), surface(s * .052, .096 - k * .009, .0002)], .8);
    }
    cord(head, brow, .0018, [surface(s * .012, .115, .0008), surface(s * .027, .122, .0012),
      surface(s * .04, .1215, .001), surface(s * .05, .115, .0006)], .65);
    pearl(head, iris, s * .0075, .0632, surface(s * .0075, .0635)[2] - .0012, .0029, .0017, .0022);
    // Ear, with a hammered bronze disc.
    const ex = s * .0695;
    cord(head, skin, .0046, [[ex, .074, -.004], [s * .077, .092, -.012], [s * .078, .112, -.016], [s * .072, .118, -.004], [ex, .102, .002]], .4);
    pearl(head, skin, s * .068, .093, -.007, .005, .018, .01);
    pearl(head, brass, s * .076, .053, -.002, .0035, .0125, .0125);
    pearl(head, bronze, s * .0795, .053, -.002, .0012, .007, .007);
    cord(head, brass, .0009, [[s * .074, .076, -.004], [s * .076, .064, -.002]]);
  }
  // A real smile: an open crescent, a row of teeth, two lips with turned-up corners.
  const mouthZ = (x: number, y: number, lift: number) => surface(x, y, lift);
  const lipLine = (y: (u: number) => number, lift: number) =>
    Array.from({ length: 9 }, (_, i) => { const u = i / 4 - 1; return mouthZ(u * .0255, y(u), lift - .0014 * u * u); });
  function crescent(material: Material, top: (u: number) => number, bottom: (u: number) => number, lift: number) {
    const positions: number[] = [], index: number[] = [];
    for (let i = 0; i <= 24; i++) {
      const u = (i / 12 - 1) * .96;
      for (let j = 0; j <= 3; j++) {
        positions.push(...mouthZ(u * .0255, MathUtils.lerp(bottom(u), top(u), j / 3), lift));
        if (i < 24 && j < 3) {
          const n = i * 4 + j;
          index.push(n, n + 4, n + 5, n, n + 5, n + 1);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(new Array(positions.length / 3 * 2).fill(0), 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return add(head, g, material);
  }
  const upper = (u: number) => .0462 + .0052 * u * u;
  const lower = (u: number) => .0365 + .0149 * u * u;
  crescent(iris, upper, lower, .0007);
  crescent(enamel, upper, u => upper(u) - .0054 * (1 - u * u), .0016);
  cord(head, lipTone, .0027, lipLine(u => upper(u) + .0014 - .0009 * bell(u / .17), .0022), .72);
  const jaw = cord(head, lipTone, .0034, lipLine(u => lower(u) - .0012 * (1 - u * u), .0022), .72);

  // Close silver curls, each a small open coil laid on the scalp.
  {
    const coil = new CatmullRomCurve3(Array.from({ length: 11 }, (_, i) => {
      const a = i / 10 * 3.3 * pi, r = 1 - .045 * i;
      return new Vector3(cos(a) * r, sin(a) * r, i * .075);
    }));
    const count = 490;
    const curls = new InstancedMesh(new TubeGeometry(coil, 12, .34, 4), silver, count);
    const stamp = new Object3D(), outward = new Vector3(), tint = new Color();
    const hairline = (a: number) => {
      const t = Math.abs(a);
      return t < .8 ? .158 - .005 * t : t < 1.9 ? MathUtils.lerp(.154, .1, limit((t - .8) / .55)) + .022 * bell((t - 1.65) / .28)
        : MathUtils.lerp(.116, .052, limit((t - 1.9) / .7));
    };
    let made = 0;
    for (let n = 0; made < count && n < 2400; n++) {
      const a = front(n * 2.39996);
      const h = .052 + .153 * ((n * .754878) % 1);
      if (h < hairline(a)) continue;
      const y = Math.min(h, .204);
      const p = skull(a, y, .0062);
      outward.set(p[0], (p[1] - .112) * 1.15, p[2] + .006).normalize();
      stamp.position.set(p[0], p[1] + (y > .19 ? .004 : 0), p[2]);
      stamp.lookAt(outward.add(stamp.position));
      stamp.rotateZ(n * 1.7);
      stamp.scale.setScalar(.0068 + .0024 * ((n * .377) % 1));
      stamp.updateMatrix();
      curls.setMatrixAt(made, stamp.matrix);
      curls.setColorAt(made++, tint.setScalar(.8 + .28 * ((n * .5698) % 1)));
    }
    curls.count = made;
    head.add(curls);
    const cap = new BufferGeometry(), positions: number[] = [], index: number[] = [];
    for (let i = 0; i <= 72; i++) {
      const a = i / 36 * pi - pi;
      for (let j = 0; j <= 12; j++) {
        positions.push(...skull(a, MathUtils.lerp(hairline(a) + .003, .205, j / 12), .0022));
        if (i < 72 && j < 12) {
          const k = i * 13 + j;
          index.push(k, k + 13, k + 14, k, k + 14, k + 1);
        }
      }
    }
    cap.setAttribute('position', new Float32BufferAttribute(positions, 3));
    cap.setAttribute('uv', new Float32BufferAttribute(new Array(positions.length / 3 * 2).fill(0), 2));
    cap.setIndex(index);
    cap.computeVertexNormals();
    add(head, cap, cloth(0xa29d96, .85));
  }

  bake(body);
  bake(head, jaw);
  for (const eye of lids) bake(eye);

  /* ---------- limbs ---------- */
  const T = new Vector3(), U = new Vector3(), V = new Vector3(), C = new Vector3(), P = new Vector3(), Q = new Vector3();
  const forward = new Vector3(0, 0, 1);
  /** One continuous surface swept along root → joint → end, rounded through the joint.
   * Each station: position along the limb (joint = .5), half width, half depth, rear swell. */
  function limb(parent: Group, material: Material, stations: number[][], sides = 24) {
    const rows = 40, first = stations[0][0], last = stations[stations.length - 1][0];
    const positions = new Float32Array((rows + 1) * sides * 3), uv: number[] = [], index: number[] = [];
    const shape: number[][] = [];
    for (let j = 0; j <= rows; j++) {
      const t = MathUtils.lerp(first, last, j / rows);
      let k = 0;
      while (k < stations.length - 2 && t > stations[k + 1][0]) k++;
      const a = stations[k], b = stations[k + 1], s = MathUtils.smoothstep(t, a[0], b[0]) * .5 + .5 * limit((t - a[0]) / (b[0] - a[0]));
      shape.push([t, MathUtils.lerp(a[1], b[1], s), MathUtils.lerp(a[2], b[2], s), MathUtils.lerp(a[3] ?? 0, b[3] ?? 0, s)]);
      for (let i = 0; i < sides; i++) {
        uv.push(i / sides, t);
        if (j < rows) {
          const n = j * sides + i, m = j * sides + (i + 1) % sides;
          index.push(n, n + sides, m + sides, n, m + sides, m);
        }
      }
    }
    const geometry = new BufferGeometry();
    const attribute = new Float32BufferAttribute(positions, 3);
    attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', attribute);
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const mesh = add(parent, geometry, material);
    mesh.frustumCulled = false;
    return (a: Vector3, b: Vector3, c: Vector3) => {
      const out = attribute.array;
      for (let j = 0; j <= rows; j++) {
        const [t, w, d, swell] = shape[j];
        const bend = limit((t - .4) / .2);
        if (t <= .4) { C.lerpVectors(a, b, t * 2); T.subVectors(b, a).normalize(); }
        else if (t >= .6) { C.lerpVectors(b, c, t * 2 - 1); T.subVectors(c, b).normalize(); }
        else {
          P.lerpVectors(a, b, .8); Q.lerpVectors(b, c, .2);
          C.copy(P).multiplyScalar((1 - bend) ** 2).addScaledVector(b, 2 * bend * (1 - bend)).addScaledVector(Q, bend * bend);
          T.subVectors(b, P).multiplyScalar(1 - bend).addScaledVector(U.subVectors(Q, b), bend).normalize();
        }
        U.crossVectors(T, forward).normalize();
        V.crossVectors(U, T).normalize();
        for (let i = 0; i < sides; i++) {
          const q = i / sides * 2 * pi, x = cos(q) * w, z = sin(q) * d - swell * Math.max(0, -sin(q));
          const n = (j * sides + i) * 3;
          out[n] = C.x + U.x * x + V.x * z;
          out[n + 1] = C.y + U.y * x + V.y * z;
          out[n + 2] = C.z + U.z * x + V.z * z;
        }
      }
      attribute.needsUpdate = true;
      geometry.computeVertexNormals();
    };
  }

  function makeHand(side: number) {
    const hand = new Group();
    body.add(hand);
    add(hand, cut([[-.012, .018, .012], [.008, .024, .012], [.04, .032, .012], [.07, .032, .0085], [.082, .024, .006], [.084, 0, 0]],
      undefined, 20), skin);
    const fingers = [-1.5, -.5, .5, 1.5].map((i, k) => {
      const len = [.056, .068, .064, .048][side > 0 ? k : 3 - k];
      const finger = add(hand, cut([[0, .0078, .0078], [len * .36, .0074, .0072], [len * .42, .0077, .0076],
        [len * .7, .0063, .0062], [len * .93, .0055, .005], [len, 0, 0]], undefined, 10, 2), skin, i * .0153, .074, 0);
      finger.rotation.z = -i * .075;
      return finger;
    });
    cord(hand, skin, .009, [[-side * .018, .012, .004], [-side * .038, .037, .012], [-side * .047, .062, .019], [-side * .05, .083, .023]], .3);
    bake(hand, ...fingers);
    return { hand, fingers };
  }

  const armShape = [[0, .022, .022], [.035, .039, .039], [.13, .037, .037], [.3, .032, .033], [.45, .0245, .0245], [.5, .025, .026],
    [.6, .03, .029], [.8, .022, .0195], [.96, .0175, .013], [1, .0175, .013]];
  const arms = [-1, 1].map(side => ({
    side, set: limb(body, skin, armShape), ...makeHand(side),
    shoulder: new Vector3(side * .137, 1.338, -.012), elbow: new Vector3(), wrist: new Vector3(), target: new Vector3(),
  }));
  for (const a of arms) pearl(body, skin, a.side * .128, 1.326, -.012, .03, .036, .03);

  const reach = new Vector3(), pole = new Vector3(), aim = new Vector3(), palm = new Vector3(), across = new Vector3();
  function solve(start: Vector3, end: Vector3, joint: Vector3, a: number, b: number) {
    reach.subVectors(end, start);
    const d = Math.min(reach.length(), a + b - .001);
    reach.normalize();
    end.copy(start).addScaledVector(reach, d);
    const along = (a * a - b * b + d * d) / (2 * d);
    pole.addScaledVector(reach, -pole.dot(reach)).normalize();
    joint.copy(start).addScaledVector(reach, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
  }
  const basisX = new Vector3(), basisZ = new Vector3();
  const orient = new Object3D();
  function poseHand(a: (typeof arms)[number], open: number) {
    aim.subVectors(a.wrist, a.elbow).normalize();
    aim.lerp(across.set(a.side * .9, -.12, .42), open * .75).normalize();
    palm.set(-a.side, 0, .25).lerp(across.set(0, 1, .2), open).normalize();
    basisZ.copy(palm).addScaledVector(aim, -palm.dot(aim)).normalize();
    basisX.crossVectors(aim, basisZ);
    orient.matrix.makeBasis(basisX, aim, basisZ);
    a.hand.position.copy(a.wrist);
    a.hand.quaternion.setFromRotationMatrix(orient.matrix);
    for (let i = 0; i < 4; i++) a.fingers[i].rotation.x = .12 + (1 - open) * (.2 + .09 * i);
  }

  /* ---------- legs: her left in linen and skin, her right a woven bronze prosthesis ---------- */
  const trouserShape = [[0, .062, .074], [.1, .079, .086], [.28, .064, .07], [.47, .051, .056], [.56, .052, .057], [.71, .055, .059], [.715, .05, .054]];
  const legs = [-1, 1].map(side => ({
    side, hip: new Vector3(), knee: new Vector3(), ankle: new Vector3(),
    trouser: limb(actor, ink, trouserShape, 32),
    calf: side > 0 ? limb(actor, skin, [[.66, .035, .038, .006], [.73, .036, .039, .014], [.84, .025, .028, .004], [.95, .02, .022], [1, .022, .024]]) : undefined,
    shin: new Group(), foot: new Group(),
  }));
  for (const leg of legs) {
    actor.add(leg.foot, leg.shin);
    // A cognac slip-on, long and low.
    add(leg.foot, cut([[0, .034, .098, .035], [.009, .042, .106, .035], [.014, .041, .104, .035]], undefined, 32), sole);
    add(leg.foot, cut([[.012, .04, .103, .035], [.033, .041, .098, .033], [.05, .037, .075, .02], [.064, .031, .048, -.002],
      [.072, .027, .035, -.008], [.074, 0, 0, -.008]], undefined, 32), leather);
    cord(leg.foot, sole, .0023, [[-.029, .057, .025], [0, .064, .05], [.029, .057, .025]]);
    if (leg.side > 0) add(leg.foot, cut([[.06, .025, .029, -.006], [.098, .02, .022, -.008]], undefined, 24), skin);
  }
  // The prosthesis, built one metre tall along +Y from ankle (0) to socket (1) and stretched between them.
  {
    const shin = legs[0].shin;
    for (let k = 0; k < 4; k++) {
      const points = Array.from({ length: 11 }, (_, i) => {
        const t = i / 10, a = k * pi / 2 + t * pi * 1.35;
        const r = .011 + .027 * sin(pi * t ** 1.25) + .012 * t * t;
        return [cos(a) * r, t, sin(a) * r - .006 * sin(pi * t)];
      });
      // Thickness is authored in x/z; the y stretch below is close to the leg's length.
      const path = new CatmullRomCurve3(points.map(p => new Vector3(p[0], p[1] * .33, p[2])));
      const strut = add(shin, new TubeGeometry(path, 40, k % 2 ? .0052 : .0072, 8), k % 2 ? brass : bronze);
      strut.scale.y = 1 / .33;
    }
    add(shin, cut([[.83, .04, .042], [.9, .044, .047], [1.06, .046, .049], [1.1, .042, .045]], undefined, 32), bronze);
    add(shin, cut([[.83, .042, .044], [.85, .042, .044]], undefined, 32, 1), brass);
    add(shin, cut([[-.03, .018, .019], [.03, .022, .023], [.075, .014, .015]], undefined, 24), bronze);
    add(shin, cut([[.035, .0235, .0245], [.055, .022, .023]], undefined, 24, 1), brass);
  }
  bake(legs[0].shin);
  for (const leg of legs) bake(leg.foot);
  const pins = [0, 1].map(() => pearl(actor, brass, 0, 0, 0, .007, .011, .011));

  /* ---------- the sail ---------- */
  const sail = new Group();
  actor.add(sail);
  // Rib angle and length from the hub, far-left tip first.
  const open = [[143, .605], [118, .49], [86, .43], [55, .44], [27, .48], [5, .54], [-12, .6], [-28, .665]];
  const ribs = open.length, panels = ribs - 1, across9 = 10, along = 14;
  const vertices = panels * (across9 + 1) * (along + 1);
  const sailGeometry = new BufferGeometry();
  const sailPosition = new Float32BufferAttribute(new Float32Array(vertices * 3), 3);
  sailPosition.setUsage(DynamicDrawUsage);
  {
    const uv: number[] = [], color: number[] = [], index: number[] = [];
    const blue = new Color(0x182a80), gold = new Color(0xe99a18), tint = new Color();
    for (let k = 0; k < panels; k++) {
      for (let j = 0; j <= along; j++) {
        for (let i = 0; i <= across9; i++) {
          uv.push((k + i / across9) / panels, j / along);
          tint.copy(k === 3 ? gold : blue).multiplyScalar(k % 2 ? 1.08 : .94);
          color.push(tint.r, tint.g, tint.b);
          if (i < across9 && j < along) {
            const n = k * (across9 + 1) * (along + 1) + j * (across9 + 1) + i;
            index.push(n, n + 1, n + across9 + 2, n, n + across9 + 2, n + across9 + 1);
          }
        }
      }
    }
    sailGeometry.setAttribute('position', sailPosition);
    sailGeometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    sailGeometry.setAttribute('color', new Float32BufferAttribute(color, 3));
    sailGeometry.setIndex(index);
  }
  const woven = cloth(0xffffff, .82, 0, 1);
  woven.vertexColors = true;
  const canopy = add(sail, sailGeometry, woven);
  canopy.frustumCulled = false;
  const rod = new CylinderGeometry(1, 1, 1, 10);
  const RIB = 7;
  const battens = new InstancedMesh(rod, brass, ribs * RIB);
  const selvage = new InstancedMesh(rod, cloth(0xe9a526, .6, .15), panels * across9);
  const filament = new InstancedMesh(rod, gleam, panels * across9);
  const caps = new InstancedMesh(ball, bronze, ribs);
  for (const mesh of [battens, selvage, filament, caps]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    sail.add(mesh);
  }
  const stamp = new Object3D(), up = new Vector3(0, 1, 0);
  const A = new Vector3(), B = new Vector3(), hub = new Vector3();
  function bar(mesh: InstancedMesh, n: number, a: Vector3, b: Vector3, radius: number) {
    stamp.position.addVectors(a, b).multiplyScalar(.5);
    U.subVectors(b, a);
    const length = U.length();
    stamp.quaternion.setFromUnitVectors(up, U.normalize());
    stamp.scale.set(radius, length, radius);
    stamp.updateMatrix();
    mesh.setMatrixAt(n, stamp.matrix);
  }
  const angle = new Float32Array(ribs), length = new Float32Array(ribs);
  /** A point on the sail: between rib k and k+1 by u, from hub to hem by v. */
  function cloths(out: Vector3, k: number, u: number, v: number, folded: number, flat: number) {
    const a = MathUtils.lerp(angle[k], angle[k + 1], u);
    const belly = sin(pi * u);
    const r = MathUtils.lerp(length[k], length[k + 1], u) * v * (1 - (.055 + .06 * folded) * belly * v * v);
    const pleat = (belly * (.022 + .028 * folded) + (k % 2 ? .006 : -.006) * folded) * v;
    out.set(hub.x + cos(a) * r, hub.y + sin(a) * r, hub.z + (.1 * v * v - pleat) * (1 - flat) - pleat * flat * .35);
    return out;
  }
  function stretch(folded: number, flat: number) {
    const out = sailPosition.array;
    let n = 0;
    for (let k = 0; k < panels; k++) {
      for (let j = 0; j <= along; j++) {
        for (let i = 0; i <= across9; i++) {
          cloths(A, k, i / across9, j / along * .985 + .015, folded, flat);
          out[n++] = A.x; out[n++] = A.y; out[n++] = A.z;
        }
      }
      for (let i = 0; i < across9; i++) {
        cloths(A, k, i / across9, 1, folded, flat);
        cloths(B, k, (i + 1) / across9, 1, folded, flat);
        bar(selvage, k * across9 + i, A, B, .0062);
        A.z += .0075; B.z += .0075;
        bar(filament, k * across9 + i, A, B, .0012);
      }
    }
    for (let k = 0; k < ribs; k++) {
      const panel = Math.min(k, panels - 1), u = k === ribs - 1 ? 1 : 0;
      for (let j = 0; j < RIB; j++) {
        cloths(A, panel, u, j / RIB, folded, flat);
        cloths(B, panel, u, (j + 1) / RIB, folded, flat);
        A.z += .006; B.z += .006;
        bar(battens, k * RIB + j, A, B, .0078 - .0034 * j / RIB);
      }
      stamp.position.copy(B);
      stamp.quaternion.identity();
      stamp.scale.setScalar(.011);
      stamp.updateMatrix();
      caps.setMatrixAt(k, stamp.matrix);
    }
    sailPosition.needsUpdate = true;
    sailGeometry.computeVertexNormals();
    battens.instanceMatrix.needsUpdate = selvage.instanceMatrix.needsUpdate =
      filament.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;
  }
  // Two-joint cantilever from the yoke to the hub.
  const links = [add(actor, rod, bronze), add(actor, rod, bronze)];
  const braces = [add(actor, rod, brass), add(actor, rod, brass)];
  function link(mesh: Mesh, a: Vector3, b: Vector3, radius: number, depth: number) {
    mesh.position.addVectors(a, b).multiplyScalar(.5);
    U.subVectors(b, a);
    mesh.scale.set(radius, U.length(), radius);
    mesh.quaternion.setFromUnitVectors(up, U.normalize());
    mesh.position.z += depth;
  }
  const anchor = new Vector3(), knuckle = new Vector3();
  const joints = [0, 1, 2].map(i => {
    const joint = new Group();
    actor.add(joint);
    const disc = add(joint, rod, brass);
    disc.rotation.x = pi / 2;
    const r = i === 2 ? .037 : .025;
    disc.scale.set(r, .036, r);
    pearl(joint, bronze, 0, 0, .02, r * .62, r * .62, .006);
    pearl(joint, i === 2 ? gleam : brass, 0, 0, .026, r * .3, r * .3, .005);
    return joint;
  });
  const bearing = glow(TONE.light, .15, .5);
  joints[2].add(bearing);
  bearing.position.z = .035;

  const amber = new MeshBasicMaterial({ color: TONE.amber, toneMapped: false });
  const mint = new MeshBasicMaterial({ color: TONE.mint, toneMapped: false });
  const beacon = pearl(sail, amber, 0, 0, 0, .025);
  const beaconGlow = glow(TONE.amber, 7, .95);
  beacon.add(beaconGlow);
  const seal = pearl(actor, mint, 0, 0, 0, .027);
  seal.add(glow(TONE.mint, 8, .9));
  const thread = add(sail, rod, amber);

  let phase = 0, speed = 0;
  const smooth = MathUtils.smoothstep;

  return {
    root,
    update(f: Frame) {
      const w = f.weight, live = !f.reduced;
      const t = live ? f.time : 0;
      const listen = w.listening, think = w.thinking, speak = w.speaking, wait = w['needs-you'], yes = w.approved, away = w.unbound;
      const beat = live ? f.beat : 0;
      const voice = live ? f.voice : .5 * speak;
      const presence = smooth(f.presence, 0, 1);
      dusk.value = f.night;
      clock.value = t;
      root.visible = f.presence > 0;

      const moving = live ? Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) : 0;
      const entering = live ? sin(pi * presence) : 0;
      const gait = Math.max(moving, entering, away * .85);
      speed = f.dt > 0 && live ? MathUtils.damp(speed, gait, 10, f.dt) : gait;
      if (live) phase += f.dt * 5.6 * speed;
      const stride = live ? sin(phase) * speed : .7 * away;
      const breath = sin(t * 1.55);

      // She turns her whole self away to leave, and only a little to attend.
      actor.position.set(-.279 + .2 * away, 0, -.13 * (1 - presence) - .05 * away);
      actor.rotation.y = .1 - .13 * listen + .05 * wait - 2.55 * away - .16 * (1 - presence);
      actor.scale.setScalar(Math.max(.001, smooth(f.presence, 0, .4)) * .995);

      const sway = .008 * sin(t * .47) * (1 - speed);
      body.position.set(.008 * (1 - away) + sway, .003 * breath - .011 * stride * stride - .007 * yes * beat, 0);
      body.rotation.set(.02 * listen + .025 * think + .035 * yes * beat + .03 * away, .05 * listen * f.look.yaw + .012 * sin(t * .39),
        -.012 * (1 - speed));
      body.position.x += 1 * sin(body.rotation.z);
      body.position.z -= 1 * sin(body.rotation.x);

      for (const leg of legs) {
        const s = leg.side, step = stride * s;
        const lift = live ? Math.max(0, cos(phase) * s) * speed * .055 : (s > 0 ? .025 * away : 0);
        leg.hip.set(s * .07 + body.position.x * .8, .935 + body.position.y, -.008);
        leg.ankle.set(s < 0 ? -.155 : .06, .09 + lift, (s < 0 ? .03 : -.012) + step * .13);
        pole.set(s * .08, 0, 1);
        solve(leg.hip, leg.ankle, leg.knee, .435, .425);
        leg.trouser(leg.hip, leg.knee, leg.ankle);
        leg.calf?.(leg.hip, leg.knee, leg.ankle);
        leg.foot.position.set(leg.ankle.x, leg.ankle.y - .09, leg.ankle.z);
        leg.foot.rotation.set(-lift * 2.5, s * (s < 0 ? .18 : .34), 0);
        if (s < 0) {
          // Socket ends under the cropped hem, 43% of the way down from the knee.
          A.lerpVectors(leg.knee, leg.ankle, .3);
          leg.shin.position.copy(leg.ankle);
          U.subVectors(A, leg.ankle);
          leg.shin.scale.set(1, U.length(), 1);
          leg.shin.quaternion.setFromUnitVectors(up, U.normalize());
          for (let i = 0; i < 2; i++) pins[i].position.set(leg.ankle.x + (i ? .022 : -.022), leg.ankle.y, leg.ankle.z);
        }
      }

      // Her near hand stays loose; the far hand offers the seat.
      const [loose, offer] = arms;
      loose.target.set(-.215 - .01 * breath, .815 + .01 * listen, .035 - stride * .13);
      offer.target.set(
        .385 - .04 * listen + .035 * wait - .1 * think - .15 * away,
        .93 + .03 * listen + .045 * wait - .02 * think + .012 * sin(t * .83) + .03 * voice * speak - .11 * away,
        .13 + .02 * voice - .07 * away + stride * .12 * away,
      );
      for (const a of arms) {
        pole.set(a.side * .5, a.side > 0 ? -.55 : -.1, -1);
        a.wrist.copy(a.target);
        solve(a.shoulder, a.wrist, a.elbow, .265, .25);
        a.set(a.shoulder, a.elbow, a.wrist);
        poseHand(a, a.side > 0 ? limit(1 - away - .45 * think) : 0);
      }

      // Gaze: up to the visitor, down to the ribs when she thinks, to the cushion now and then.
      const glance = live ? smooth(sin(t * .31 - 1.2), .72, .98) * w.idle : 0;
      const attend = .4 * w.idle + .85 * listen + .7 * speak + .6 * wait + .3 * yes;
      head.rotation.set(
        -.045 - .25 * think + .2 * glance + f.look.pitch * attend + .24 * yes * beat + .025 * voice * sin(t * 6) + .06 * away,
        f.look.yaw * attend + .5 * glance + .48 * think + .14 * w.idle - .04 * wait,
        .05 * w.idle - .13 * listen - .04 * wait + .02 * breath,
        'YXZ',
      );
      const blink = live ? Math.max(0, 1 - Math.abs((t % 4.3) - 2.1) / .09) : 0;
      for (const eye of lids) eye.scale.y = 1 - .82 * blink - .3 * yes;
      jaw.position.y = -.0032 * voice;

      // The sail: fan open with presence, fold by pairs to think, close for approval, lie along her back to leave.
      const opening = smooth(f.presence, .3, 1);
      const roll = .014 * sin(t * .63) + .007 * sin(t * 1.4)
        + .075 * listen - .05 * voice * speak - .05 * wait + .12 * (1 - opening) + .04 * beat * listen;
      const pairing = think * (live ? .76 + .22 * sin(t * 1.5) : .8);
      for (let k = 0; k < ribs; k++) {
        const [degrees, reachOut] = open[k];
        let a = degrees * pi / 180;
        const mate = open[k ^ 1][0] * pi / 180;
        a = MathUtils.lerp(a, (a + mate) / 2 + (a > mate ? .035 : -.035), pairing);
        const closed = (44 - k * 5) * pi / 180;
        a = MathUtils.lerp(a, closed, Math.max(yes * .88, (1 - opening) * .9));
        a = MathUtils.lerp(a + roll + (k === 0 ? .1 * listen : 0) - (k === 0 ? .06 * speak * voice : 0), (-80 - k * 3.4) * pi / 180, away);
        angle[k] = a;
        length[k] = MathUtils.lerp(reachOut * .96 * (1 - .1 * yes) * (.55 + .45 * opening), .46 + k * .012, away);
      }
      const folded = limit(Math.max(pairing, yes, away, 1 - opening));
      hub.set(
        .214 + .025 * wait - .06 * yes - .25 * away,
        1.395 + .004 * breath - .015 * wait - .075 * away,
        -.11 - .065 * away,
      );
      stretch(folded, away);

      anchor.set(.142 + body.position.x - .08 * away, 1.29 + body.position.y, -.09 - .02 * away);
      knuckle.set(.125 + .035 * wait - .1 * away, 1.345 + body.position.y - .02 * wait - .035 * away, -.11 - .05 * away);
      A.copy(hub);
      A.z -= .012;
      link(links[0], anchor, knuckle, .012, 0);
      link(links[1], knuckle, A, .012, 0);
      link(braces[0], anchor, knuckle, .004, .016);
      link(braces[1], knuckle, A, .004, .016);
      joints[0].position.copy(anchor);
      joints[1].position.copy(knuckle);
      joints[2].position.copy(hub);
      joints[2].position.z += .006;
      bearing.material.opacity = .28 + .3 * f.night + .25 * voice + .15 * beat;
      filament.visible = f.night > .05 || speak > .3 || listen > .3;

      // Amber waits at the far tip, over the open palm.
      beacon.visible = thread.visible = wait > .04;
      cloths(A, panels - 1, 1, 1, folded, away);
      B.copy(A);
      B.y -= .055;
      link(thread, A, B, .0025, 0);
      beacon.position.copy(B);
      beacon.scale.setScalar(.027 * Math.max(.001, wait) * (1 + .14 * (live ? sin(t * 3.1) : 0)));
      seal.visible = yes > .04;
      seal.position.copy(hub);
      seal.position.z += .052;
      seal.position.y += .012;
      seal.scale.setScalar(.026 * Math.max(.001, yes) * (1 + .3 * beat));
    },
  };
}
