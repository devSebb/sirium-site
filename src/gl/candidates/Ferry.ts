import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DynamicDrawUsage, Float32BufferAttribute,
  Group, LatheGeometry, Mesh, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, TONE, finish, glow, type Candidate } from './kit';

const { PI, cos, sin, min, max, abs, exp, hypot, tanh } = Math;
const tau = 2 * PI;
const up = new Vector3(0, 1, 0);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (a: number) => min(1, max(0, a));
const smooth = (a: number) => clamp(a) ** 2 * (3 - 2 * clamp(a));
function nest(parent: Group) {
  const child = new Group();
  parent.add(child);
  return child;
}
const turn = (profile: [number, number][], n = 56) =>
  new LatheGeometry(profile.map(p => new Vector2(...p)), n);
const loop = (r: number, tube: number, y: number, n = 56) =>
  new TorusGeometry(r, tube, 8, n).rotateX(PI / 2).translate(0, y, 0);
const bead = (x: number, y: number, z: number, n = 24) =>
  new SphereGeometry(1, n, n / 2).scale(x, y, z);
const piping = (p: Vector3[], r: number, closed = false) =>
  new TubeGeometry(new CatmullRomCurve3(p, closed), p.length * 2, r, 8, closed);
const sample = (n: number, fn: (u: number) => Vector3) => Array.from({length: n + 1}, (_, i) => fn(i / n));

// A section is height, half-width, half-depth, and fore/aft offset.
type Row = [number, number, number, number?];
function loft(rows: Row[], power = 1, warp?: (p: Vector3, angle: number) => void, n = 64) {
  const pos: number[] = [], index: number[] = [];
  const round = (x: number) => Math.sign(x) * abs(x) ** power;
  const p = new Vector3();
  for (const [y, width, depth, z = 0] of rows) {
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const a = i * tau / n;
      p.set(width * round(sin(a)), y, z + depth * round(cos(a)));
      warp?.(p, a);
      pos.push(p.x, p.y, p.z);
      if (!base) continue;
      const j = base + i, k = base + (i + 1) % n;
      index.push(j - n, k - n, j, k - n, k, j);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// The port is curved glass. Draw the lights under its reflection so they can
// look to the edge of the window without leaving the surface.
function port() {
  const glass = finish(TONE.ink, 0.225, 0.57);
  glass.envMapIntensity = 0.55;
  const eyes = {
    gaze: { value: new Vector2() }, squint: { value: 0 }, smile: { value: 0 },
    opening: { value: 1 }, strength: { value: 1 }, sun: { value: new Color(TONE.light) },
  };
  glass.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, eyes);
    shader.vertexShader = 'varying vec3 pane;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n pane = position;');
    shader.fragmentShader = /* glsl */ `
      varying vec3 pane;
      uniform vec3 sun;
      uniform vec2 gaze;
      uniform float smile, squint, opening, strength;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      vec2 q = pane.xy - gaze;
      float focus = squint * sign(q.x);
      q.x = abs(q.x) - .063;
      q.y -= smile * (.012 - .023 * pow(min(abs(q.x)/.03,1.),2.)) + .009*focus;
      float width = .019 + .012*smile;
      float height = max(.002,opening*(.037-.026*smile+.012*focus));
      float r = min(width,height);
      vec2 d = abs(q)-vec2(width,height)+r;
      float sd = length(max(d,0.)) + min(0.,max(d.x,d.y))-r;
      float aa = max(.0005, fwidth(sd)*.63);
      float iris = 1.-smoothstep(-aa,aa,sd);
      outgoingLight += sun * strength * (iris + .24*exp(-max(sd,0.)*72.));
      #include <opaque_fragment>
    `);
  };
  return { glass, eyes };
}

// A continuous sleeve. The cuff follows the tangent at the wrist, the elbow
// hangs below the line of action even when the hand slides up the shaft.
function sleeve(parent: Group, fabric: Material) {
  const n = 24, rings = 24;
  const geometry = new BufferGeometry();
  const buffer = () => new BufferAttribute(new Float32Array(n * (rings + 1) * 3), 3).setUsage(DynamicDrawUsage);
  const position = buffer(), normal = buffer();
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  const indices: number[] = [];
  const cx = new Float32Array(n), cy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    cx[i] = cos(tau * i / n);
    cy[i] = sin(tau * i / n);
    for (let j = 0; j < rings; j++) {
      const a = i + j * n, b = (i + 1) % n + j * n;
      indices.push(a, b, a + n, b, b + n, a + n);
    }
  }
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry, fabric);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const pivot = new Vector3(), p = new Vector3(), dx = new Vector3(), dy = new Vector3();
  const dir = new Vector3(), end = new Vector3(), v = new Vector3();
  return (a: Vector3, b: Vector3, cuff: Group, side: number) => {
    const slack = clamp((0.6 - a.distanceTo(b)) * 3.5);
    pivot.lerpVectors(a, b, 0.48);
    pivot.x += side * (0.08 + 0.084 * slack);
    pivot.y -= 0.09 + 0.24 * slack;
    pivot.z -= 0.078 + 0.036 * slack;
    // Lead with the elbow when reaching across the front of the coat.
    if (side < 0) {
      const cross = smooth((b.x + 0.19) / 0.4);
      pivot.z += 0.278 * cross;
      pivot.x -= 0.145 * cross;
    }
    dir.subVectors(b, pivot).normalize();
    cuff.position.copy(b);
    cuff.quaternion.setFromUnitVectors(up, dir);
    end.copy(b).addScaledVector(dir, -0.09);
    dx.set(1, 0, 0);
    for (let j = 0; j <= rings; j++) {
      const t = j / rings, s = 1 - t;
      p.copy(a).multiplyScalar(s * s).addScaledVector(pivot, 2 * t * s).addScaledVector(end, t * t);
      dir.subVectors(pivot, a).multiplyScalar(s).addScaledVector(v.subVectors(end, pivot), t).normalize();
      dy.crossVectors(dir, dx).normalize();
      dx.crossVectors(dy, dir);
      const r = 0.06 + 0.026 * (1 - smooth(2.15 * t)) + 0.005 * smooth(3 * t - 2);
      for (let i = 0; i < n; i++) {
        v.copy(dx).multiplyScalar(cx[i]).addScaledVector(dy, cy[i]);
        normal.setXYZ(j * n + i, v.x, v.y, v.z);
        position.setXYZ(j * n + i, p.x + r * v.x, p.y + r * v.y, p.z + r * v.z);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  };
}

export function ferry(): Candidate {
  const root = new Group(), rig = nest(root), body = nest(rig), head = nest(body);
  const hat = nest(head), coat = nest(body), pole = nest(rig), tube = nest(pole), handle = nest(pole);
  const clay = finish(TONE.ceramic, 0.34, 0.04, TONE.ceramic, 0);
  const linen = finish(TONE.ceramicShade, 0.54, 0.07, TONE.travertine, 0);
  const felt = finish(TONE.felt, 0.78, 0.02, TONE.felt, 0);
  const wood = finish(TONE.walnut, 0.44, 0.25);
  const dark = finish(TONE.graphite, 0.51, 0.23);
  const gold = finish(TONE.gilt, 0.23, 0.78, TONE.brass, 0);
  const brass = finish(TONE.brass, 0.32, 0.69, TONE.brass, 0);
  const lamp = finish(TONE.light, 0.24, 0.15, TONE.light);
  const sun = new Color(TONE.light), mint = new Color(TONE.mint), amber = new Color(TONE.amber);
  const { glass, eyes } = port();
  const batches = new Map<Group, Map<Material, BufferGeometry[]>>();
  function add(node: Group, mat: Material, ...parts: BufferGeometry[]) {
    let set = batches.get(node);
    if (!set) batches.set(node, set = new Map());
    const bucket = set.get(mat) ?? [];
    bucket.push(...parts);
    set.set(mat, bucket);
  }

  // Chin tucked under a broad boater. The brim turns up at both sides like a prow.
  add(head, clay, loft([
    [-0.15, 0, 0], [-0.146, 0.087, 0.077], [-0.128, 0.148, 0.126], [-0.1, 0.18, 0.156],
    [-0.05, 0.199, 0.17], [0.055, 0.202, 0.173], [0.106, 0.188, 0.159], [0.12, 0, 0],
  ], 0.88));
  const pane = (rows: Row[]) => loft(rows, 0.76, p => {p.y -= p.x * p.x * 1.89;}).rotateX(PI / 2);
  add(head, gold, pane([[0.1, 0.176, 0.114], [0.136, 0.19, 0.123], [0.164, 0.187, 0.119],
    [0.173, 0.18, 0.111], [0.174, 0.172, 0.104], [0.165, 0.166, 0.101]]));
  add(head, glass, pane([[0.154, 0.175, 0.105], [0.179, 0.172, 0.104], [0.19, 0.158, 0.097],
    [0.202, 0.13, 0.082], [0.211, 0.092, 0.058], [0.216, 0.045, 0.03], [0.217, 0, 0]]));
  for (const s of [-1, 1]) {
    const hinge = (g: BufferGeometry) => g.rotateZ(-s * PI / 2).translate(s * 0.195, -0.018, 0);
    add(head, brass, hinge(turn([[0, -0.017], [0.054, -0.015], [0.06, 0], [0.058, 0.014],
      [0.049, 0.018], [0, 0.018]], 36)));
    add(head, gold, hinge(loop(0.043, 0.004, 0.018, 32)));
    add(head, clay, hinge(bead(0.04, 0.012, 0.04).translate(0, 0.018, 0)));
  }
  const curl = (p: Vector3) => {p.y += 0.2 * p.x ** 2 + 0.025 * p.z;};
  const brim = (rows: Row[]) => loft(rows, 1, curl, 96);
  add(hat, gold, brim([[-0.015, 0.181, 0.165], [-0.008, 0.32, 0.287], [-0.004, 0.331, 0.298],
    [0.002, 0.334, 0.301], [0.008, 0.33, 0.297], [0.012, 0.313, 0.281]]));
  add(hat, clay, brim([[0.006, 0.33, 0.297], [0.014, 0.319, 0.287], [0.028, 0.225, 0.201], [0.034, 0, 0]]),
    loft([[0.016, 0.217, 0.188], [0.078, 0.206, 0.182], [0.12, 0.2, 0.175],
      [0.137, 0.191, 0.165], [0.145, 0.17, 0.146], [0.147, 0, 0]], 0.91));
  add(hat, felt, loft([[0.029, 0.221, 0.193], [0.037, 0.223, 0.195], [0.086, 0.215, 0.189],
    [0.091, 0.21, 0.184], [0.092, 0.198, 0.17]], 0.91));
  add(hat, gold, loop(0.215, 0.004, 0.08).scale(1, 1, 0.875));
  // A fluted brass clasp at the seam of the hatband echoes the hall doors.
  for (let i = -1; i <= 1; i++) {
    add(hat, gold, turn([[0, -0.023], [0.004, -0.02], [0.004, 0.019], [0, 0.022]], 12)
      .rotateZ(-0.055).translate(-0.076 + i * 0.014, 0.059, 0.182 + i * 0.004));
  }
  hat.position.y = 0.091;
  hat.rotation.x = -0.055;

  // Short shawl and double-breasted waist above a fan of long, lined tails.
  add(body, brass, turn([[0.104, 0.192], [0.105, 0.346], [0.088, 0.358], [0.084, 0.44], [0, 0.44]]));
  add(body, gold, loop(0.104, 0.007, 0.338), loop(0.099, 0.004, 0.35));
  add(body, clay, loft([[-0.067, 0.147, 0.124], [0.02, 0.155, 0.128], [0.1, 0.174, 0.147],
    [0.179, 0.207, 0.152], [0.216, 0.228, 0.144], [0.25, 0.204, 0.137], [0.26, 0.108, 0.094],
    [0.26, 0, 0]], 0.87));
  add(body, felt, loft([[0.196, 0.127, 0.132], [0.187, 0.243, 0.171], [0.198, 0.272, 0.185],
    [0.22, 0.272, 0.19], [0.259, 0.226, 0.181], [0.277, 0.203, 0.168],
    [0.302, 0.208, 0.177], [0.324, 0.192, 0.163], [0.327, 0.107, 0.096], [0.296, 0.096, 0.087]],
    1, (p, a) => {p.y -= 0.056 * max(0, cos(a)) ** 4 + 0.019 * sin(a);}));
  for (const s of [-1, 1]) {
    add(body, gold, piping([new Vector3(0.058 * s, -0.01, 0.121), new Vector3(0.071 * s, 0.12, 0.14),
      new Vector3(0.126 * s, 0.205, 0.124)], 0.004));
    for (let i = 0; i < 3; i++) {
      add(body, brass, bead(0.013, 0.013, 0.007, 16).translate(s * (0.039 + i * 0.003), 0.022 + 0.046 * i, 0.127 + 0.01 * i));
    }
  }
  add(body, gold, new TorusGeometry(0.038, 0.008, 10, 40).translate(0, 0.189, 0.183));
  add(body, lamp, bead(0.029, 0.029, 0.013).translate(0, 0.189, 0.184));
  add(body, wood, loft([[-0.053, 0.168, 0.142], [-0.046, 0.173, 0.146],
    [0.004, 0.166, 0.139], [0.012, 0.155, 0.13]], 0.88));
  add(body, gold, loop(0.166, 0.004, 0).scale(1, 1, 0.84),
    bead(0.046, 0.032, 0.012).translate(0, -0.022, 0.145));
  add(coat, dark, loft([[-0.79, 0, 0], [-0.777, 0.114, 0.145], [-0.703, 0.18, 0.19],
    [-0.27, 0.155, 0.14], [-0.016, 0.152, 0.125], [0, 0, 0]]));
  add(coat, brass, loft([[-0.839, 0, 0], [-0.828, 0.093, 0.129], [-0.796, 0.135, 0.18],
    [-0.78, 0.14, 0.189], [-0.772, 0.14, 0.188], [-0.766, 0, 0]], 1, p => {p.y += p.z ** 2 * 1.27;}));
  add(coat, lamp, loft([[-0.832, 0.096, 0.132], [-0.824, 0.108, 0.146], [-0.818, 0.11, 0.15]], 1, p => {p.y += p.z ** 2 * 1.27;}));
  function skirt(u: number, v: number, extra = 0) {
    const gap = 0.055 + 0.52 * v ** 1.75;
    const a = gap + (tau - 2 * gap) * u;
    const rise = 0.144 * max(0, cos(a)) ** 3 * v ** 3;
    const r = 0.16 + 0.086 * v + 0.068 * v ** 3 + v ** 1.4 * (0.016 * cos(10 * tau * u) + 0.004 * cos(20 * tau * u)) + extra;
    return new Vector3(r * sin(a), -0.03 - 0.735 * v + rise, r * 0.87 * cos(a) - 0.073 * v ** 2);
  }
  const cloth = (start: number, end: number, offset: number, rows: number, reverse = false) => {
    const pos: number[] = [], idx: number[] = [], n = 140;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= n; i++) {
        skirt(i / n, mix(start, end, j / rows), offset).toArray(pos, pos.length);
        if (!i || !j) continue;
        const a = j * (n + 1) + i, b = a - n - 1;
        if (reverse) idx.push(b - 1, b, a, a, a - 1, b - 1);
        else idx.push(b - 1, a, b, a, b - 1, a - 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  add(coat, clay, cloth(0, 1, 0, 24));
  add(coat, felt, cloth(0, 1, -0.006, 16, true), cloth(0.902, 0.975, 0.002, 4));
  add(coat, lamp, piping(sample(120, u => skirt(u, 0.976, 0.002)), 0.0035));
  add(coat, gold, piping(sample(120, u => skirt(u, 1, -0.003)), 0.008),
    piping(sample(120, u => skirt(u, 0.903, 0.003)), 0.004));
  for (const side of [0, 1]) {
    add(coat, gold, piping(sample(32, v => skirt(side, v)), 0.008),
      piping(sample(32, v => skirt(mix(side, 1 - side, 0.014), v, 0.001)), 0.003));
  }


  // Split ends of the scarf catch the wind aft of the sash.
  const streamers = [-1, 1].map(s => {
    const tail = nest(body);
    tail.position.set(-0.097, 0.238, -0.129);
    const length = s < 0 ? 0.47 : 0.342;
    const fold = (p: Vector3) => {
      const u = -p.y / length;
      p.z -= 0.1 * u + 0.023 * sin(tau * u) + 1.8 * p.x * p.x;
      p.y += s * 0.52 * p.x * u ** 3;
    };
    const ribbon = (a: number, b: number, extra: number, count: number) =>
      loft(Array.from({length: count + 1}, (_, i): Row => {
        const u = mix(a, b, i / count);
        return [-length * u, 0.038 + 0.009 * sin(PI * u) + extra, 0.007 + extra];
      }), 0.54, fold, 20);
    add(tail, felt, ribbon(1, 0, 0, 24));
    add(tail, gold, ribbon(1.004, 0.98, 0.001, 2), ribbon(0.917, 0.898, 0.001, 2));
    return tail;
  });
  add(body, gold, new TorusGeometry(0.039, 0.006, 8, 36).translate(-0.092, 0.242, -0.164));
  add(body, lamp, bead(0.022, 0.022, 0.01).translate(-0.092, 0.242, -0.165));
  add(head, gold, loop(0.187, 0.003, -0.087).scale(1, 1, 0.865));

  // The upper slide retracts into the lower ferrule. A lit float hangs in the
  // open grip, repeating the pin on the shawl.
  add(tube, gold, turn([[0.019, 0], [0.018, 0.34], [0.015, 0.36], [0.015, 1]], 32));
  add(pole, brass, turn([[0, 0], [0.034, 0], [0.038, 0.009], [0.037, 0.031],
    [0.026, 0.058], [0.022, 0.133], [0.024, 0.143], [0.02, 0.157], [0.017, 0.16]], 32));
  add(pole, lamp, loop(0.035, 0.005, 0.028, 32), loop(0.021, 0.003, 0.126, 32));
  add(handle, wood, turn([[0.018, -0.37], [0.025, -0.355], [0.022, -0.304],
    [0.021, -0.176], [0.026, -0.12], [0.026, -0.1]], 32));
  add(handle, gold, turn([[0.017, -0.41], [0.025, -0.383], [0.026, -0.36], [0.023, -0.349]], 32),
    turn([[0.025, -0.128], [0.031, -0.119], [0.028, -0.101], [0.018, -0.08], [0, -0.074]], 32),
    new TorusGeometry(0.07, 0.014, 12, 56).scale(1, 1.29, 1));
  for (let j = 0; j < 6; j++) add(handle, brass, loop(0.022, 0.002, -0.315 + j * 0.029, 24));
  add(handle, lamp, new TorusGeometry(0.055, 0.004, 8, 48).scale(1, 1.325, 1),
    bead(0.027, 0.027, 0.027), loop(0.026, 0.005, -0.366, 32));
  const beacon = glow(TONE.light, 0.32), contact = glow(TONE.light, 0.19), keel = glow(TONE.light, 0.48);
  handle.add(beacon);
  pole.add(contact);
  contact.position.y = 0.03;
  coat.add(keel);
  keel.position.y = -0.82;

  const arms = [-1, 1].map(s => {
    const cuff = nest(rig), hand = nest(rig);
    const hang = sleeve(rig, linen);
    add(body, clay, bead(0.097, 0.095, 0.094, 32).translate(s * 0.19, 0.175, 0));
    add(cuff, felt, turn([[0.061, -0.164], [0.081, -0.154], [0.084, -0.094],
      [0.079, -0.08], [0.052, -0.071], [0, -0.071]], 36));
    add(cuff, gold, loop(0.082, 0.006, -0.101, 36), loop(0.08, 0.003, -0.135, 36));
    add(cuff, dark, turn([[0.05, -0.08], [0.049, -0.03], [0, -0.03]], 24));
    if (s === 1) {
      add(hand, clay, loft([[-0.078, 0, 0], [-0.068, 0.044, 0.045], [-0.047, 0.064, 0.059],
        [0.032, 0.069, 0.061], [0.059, 0.058, 0.052], [0.068, 0, 0]], 0.74),
        bead(0.028, 0.048, 0.031).rotateZ(-0.63).translate(-0.049, 0.022, 0.038));
      for (const y of [-0.032, 0.006]) add(hand, linen, loop(0.063, 0.0025, y, 32).scale(1.055, 1, 0.99));
    } else {
      add(hand, clay, loft([[-0.062, 0, 0], [-0.05, 0.047, 0.034], [-0.02, 0.064, 0.042],
        [0.035, 0.069, 0.041, 0.006], [0.085, 0.059, 0.033, 0.018],
        [0.106, 0.033, 0.023, 0.03], [0.114, 0, 0, 0.03]], 0.86),
        bead(0.03, 0.061, 0.03).rotateZ(-0.65).translate(0.061, 0.015, 0.029));
      for (const x of [-0.019, 0.019]) add(hand, linen, piping([new Vector3(x, 0.057, -0.028),
        new Vector3(x, 0.093, -0.008), new Vector3(x, 0.11, 0.026), new Vector3(x, 0.096, 0.049)], 0.002));
    }
    return { s, cuff, hand, hang, shoulder: new Vector3() };
  });
  for (const [node, set] of batches) {
    for (const [mat, parts] of set) {
      for (const part of parts) part.deleteAttribute('uv');
      node.add(new Mesh(mergeGeometries(parts), mat));
    }
  }

  const aim = new Follow(0, 0.08), pitch = new Follow(0, 0.087), voice = new Follow(0, 0.063);
  const speed = new Follow(0, 0.075), bank = new Follow(0), surge = new Follow(0);
  const axis = new Vector3(), target = new Vector3(), brace = new Vector3();
  let phase = 0, age = 0, previous = '';
  return {
    root,
    update(f) {
      const { weight: w, travel, reduced, night, presence } = f;
      const { listening: hear, thinking: think, speaking: speak, approved: yes, unbound: off } = w;
      const ask = w['needs-you'], awake = 1 - off;
      const dt = reduced ? 0 : f.dt, t = reduced ? 0 : f.time, beat = reduced ? 0 : f.beat;
      const x = aim.to(f.look.yaw * awake, dt), y = pitch.to(f.look.pitch * awake, dt);
      const v = voice.to(speak * (reduced ? 0.5 : f.voice), dt);
      const pace = reduced ? 0 : hypot(travel.x, travel.z, travel.y);
      const go = speed.to(clamp(pace * 2.8) * awake, dt);
      const dx = bank.to(travel.x / max(0.1, pace), dt), dz = surge.to(travel.z / max(0.1, pace), dt);
      phase = reduced ? 0.33 : (phase + dt * min(1.8, pace) * 1.29) % 1;
      const drive = phase < 0.67 ? 1 - 2 * phase / 0.67 : 2 * smooth((phase - 0.67) / 0.33) - 1;
      const recovery = sin(PI * clamp((phase - 0.67) / 0.33)) ** 2;
      if (previous !== f.mood) {
        age = 0;
        previous = f.mood;
      }
      age = dt ? min(2, age + dt) : 2;
      const prepare = exp(-(((age - 0.13) / 0.075) ** 2));
      const release = exp(-(((age - 0.44) / 0.13) ** 2));
      const extend = ask * (release - 2.6 * prepare);
      const push = yes * (beat + 0.28 * release - 0.89 * prepare), breathe = awake * sin(t * 1.78);
      const sweep = speak * (0.78 + 0.28 * sin(t * 2.74) + 0.17 * beat);
      const dock = smooth(presence);
      root.visible = presence > 0.001;
      rig.rotation.y = (1 - dock) * -1.3 + 0.22 * x;
      rig.scale.setScalar(max(0.001, dock));
      body.position.set(0.071 * hear - 0.053 * yes + 0.036 * go * dx * (1 - hear),
        0.955 + 0.01 * breathe + 0.024 * push - 0.048 * hear - 0.031 * think - 0.115 * off + 0.012 * v + (reduced ? 0 : 0.008 * awake * tanh(travel.y)),
        0.053 * ask + 0.025 * extend + 0.026 * hear + 0.039 * go * dz * (1 - hear));
      body.rotation.set(0.19 * off + 0.08 * hear + 0.135 * think + 0.098 * ask + 0.062 * extend + 0.096 * go * dz * (1 - hear) + 0.09 * push,
        -0.17 * w.idle + 0.205 * think - 0.3 * sweep + 0.31 * go * drive,
        -0.132 * hear + 0.085 * yes - 0.096 * go * dx * (1 - hear) + 0.033 * sweep, 'YXZ');
      coat.rotation.set(0.094 * go * dz - 0.089 * hear - 0.11 * think - 0.19 * off, 0.04 * breathe, -0.13 * go * dx + 0.102 * hear);
      for (let i = 0; i < streamers.length; i++) {
        streamers[i].rotation.set(0.12 + 0.47 * go * dz + 0.17 * push + 0.053 * awake * sin(t * 2.2 + i),
          0.3, -0.41 + 0.53 * i - 0.43 * go * dx + 0.06 * breathe);
      }
      coat.scale.y = 1 - 0.023 * off;
      head.position.set(0.017 * hear, 0.479 + 0.007 * breathe - 0.029 * off + 0.013 * beat * ask,
        0.022 + 0.021 * hear + 0.022 * think);
      head.rotation.set((0.74 - 0.44 * think) * y + 0.68 * off - 0.087 - 0.13 * hear + 0.155 * think - 0.123 * yes + 0.127 * push + 0.065 * v,
        0.76 * x + 0.18 * w.idle + 0.213 * think + 0.22 * sweep - 0.12 * hear,
        -0.225 * hear + 0.14 * ask + 0.08 * think + 0.033 * breathe + 0.05 * beat, 'YXZ');

      // Solve from the ferrule to the grip, then slide the fist along that axis.
      // During the drive the ferrule travels backwards at floor speed.
      pole.position.set(mix(0.389 + 0.102 * hear - 0.678 * speak + 0.072 * think - 0.13 * ask + 0.02 * yes - 0.115 * off,
        0.296 + 0.26 * dx * drive, go), 0.001 + 0.138 * recovery * go,
        mix(0.256 + 0.111 * speak + 0.006 * think - 0.522 * yes - 0.146 * push - 0.14 * off,
          0.292 + 0.26 * dz * drive, go));
      target.set(mix(0.389 + 0.002 * hear + 0.034 * think - 0.65 * speak + 0.757 * sweep - 0.638 * ask + 0.042 * extend + 0.058 * yes - 0.115 * off,
        0.31 - 0.237 * dx * drive, go),
        mix(1.665 - 0.405 * hear - 0.376 * think - 0.359 * speak - 0.575 * ask - 0.18 * ask * prepare - 0.22 * yes - 0.56 * off + 0.046 * beat * (1 - ask - think) + 0.051 * v,
          1.223 + 0.102 * drive + 0.152 * recovery, go),
        mix(0.256 + 0.054 * hear - 0.03 * think + 0.041 * speak + 0.17 * ask + 0.078 * extend - 0.035 * yes + 0.07 * off,
          0.32 - 0.181 * dz * drive, go));
      const footLimit = 0.556 / max(0.556, hypot(pole.position.x, pole.position.z));
      pole.position.x *= footLimit;
      pole.position.z *= footLimit;
      const limit = 0.506 / max(0.506, hypot(target.x, target.z));
      target.x *= limit;
      target.z *= limit;
      axis.subVectors(target, pole.position);
      // Lift the tilted rim of the shoe just enough to keep its edge on the floor.
      pole.position.y += 0.036 * hypot(axis.x, axis.z) / axis.length();
      axis.subVectors(target, pole.position);
      const length = axis.length();
      pole.quaternion.setFromUnitVectors(up, axis.normalize());
      handle.position.y = length;
      tube.scale.y = length - 0.11;
      handle.rotation.y = -0.25 + 0.14 * ask + 0.45 * think;
      body.updateMatrix();
      for (let i = 0; i < arms.length; i++) {
        const { s, hand, hang, cuff, shoulder } = arms[i];
        shoulder.set(0.184 * s, 0.177, 0).applyMatrix4(body.matrix);
        if (s === 1) {
          const slide = mix(0.432 - 0.247 * hear - 0.167 * think - 0.061 * speak - 0.113 * ask - 0.176 * yes - 0.216 * off,
            0.256 - 0.062 * drive, go);
          hand.position.copy(target).addScaledVector(axis, -slide);
          hand.quaternion.copy(pole.quaternion);
        } else {
          hand.position.set(-0.277 + 0.265 * think + 0.644 * hear - 0.126 * speak + 0.095 * ask + 0.039 * extend - 0.099 * yes + 0.431 * off,
            0.763 + 0.411 * think + 0.164 * hear + 0.368 * speak + 0.104 * v + 0.18 * ask + 0.376 * yes + 0.081 * push + 0.125 * off,
            0.066 + 0.221 * think + 0.222 * hear + 0.123 * speak + 0.269 * ask + 0.069 * extend + 0.06 * yes + 0.237 * off);
          // Slide a second hand onto the pole below the grip for the drive.
          brace.copy(target).addScaledVector(axis, -0.46 + 0.062 * drive);
          hand.position.lerp(brace, go);
          hand.rotation.set(3.21 - 2.34 * off - 2.87 * think - 2.41 * hear - 1.39 * speak - 1.62 * ask - 2.61 * yes,
            -0.56 + 0.63 * ask, 0.13 - 1.12 * off - 1.19 * hear - 0.69 * think + 0.84 * yes + 0.94 * speak, 'ZXY');
        }
        if (s < 0) hand.quaternion.slerp(pole.quaternion, go);
        hang(shoulder, hand.position, cuff, s);
      }

      const color = lamp.emissive.copy(sun).lerp(amber, ask).lerp(mint, yes);
      lamp.color.copy(color).lerp(dark.color, off);
      lamp.emissiveIntensity = awake * (1.1 + 0.5 * beat + night * 0.32 + 0.47 * v);
      eyes.sun.value.copy(color);
      eyes.gaze.value.set(0.043 * x + 0.024 * think, -0.039 * y - 0.009 * think + 0.007 * hear);
      const blink = reduced ? 0 : exp(-(((t + 0.21) % 4.7 - 1.99) ** 2) / 0.004);
      eyes.opening.value = (1 + 0.23 * hear - 0.39 * think + 0.17 * ask - 0.9 * off) * (1 - blink);
      eyes.smile.value = yes + 0.28 * v;
      eyes.squint.value = think;
      eyes.strength.value = 0.07 + awake * (1.3 + 0.3 * beat);
      beacon.material.color.copy(color);
      beacon.material.opacity = awake * (0.27 + 0.48 * ask + 0.32 * night + 0.29 * beat);
      contact.material.color.copy(color);
      contact.material.opacity = awake * (0.43 + 0.36 * night + 0.49 * push) * (1 - go * recovery);
      keel.material.color.copy(color);
      keel.material.opacity = awake * (0.29 + 0.4 * night + 0.26 * push);
      clay.emissiveIntensity = linen.emissiveIntensity = 0.117 * night * awake;
      felt.emissiveIntensity = 0.24 * night * awake;
      brass.emissiveIntensity = gold.emissiveIntensity = 0.29 * night * awake;
    },
  };
}
