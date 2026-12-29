import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { concreteTexture } from '../world/concrete';
import { Follow, Spring, TONE, finish, glow, type Candidate, type Mood } from './kit';

const { PI, abs, sin, cos, min, max, sqrt, exp, tanh } = Math;
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);
const bell = (a: number) => exp(-a * a);
const sides = [-1, 1];
const smooth = (a: number, b: number, x: number) => {
  const k = min(1, max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

function group(parent: Group) {
  const node = new Group();
  parent.add(node);
  return node;
}

// Front elevation of an ashlar. Broad clipped corners, with a small radius
// on each arris. The front and back faces are inset one bevel from the plan.
function cut(shape: Shape, depth: number, bevel: number) {
  return new ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 12,
    steps: 1,
  }).translate(0, 0, bevel - depth / 2);
}
function block(w: number, h: number, d: number, corner = 0.019, taper = 0) {
  const b = min(0.014, corner * 0.42, d * 0.38, h * 0.24, w * 0.24);
  const x = w / 2 - b,
    y = h / 2 - b,
    c = min(x * 0.94, y * 0.94, corner - b);
  const path = new Shape();
  path.moveTo(-x + c, -y);
  path.lineTo(x - c, -y);
  path.lineTo(x, -y + c);
  path.lineTo(x, y - c);
  path.lineTo(x - c, y);
  path.lineTo(-x + c, y);
  path.lineTo(-x, y - c);
  path.lineTo(-x, -y + c);
  path.closePath();
  const geo = cut(path, d, b);
  if (taper) {
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const f = 1 + taper * (p.getY(i) / h - 0.5);
      p.setXYZ(i, p.getX(i) * f, p.getY(i), p.getZ(i) * (1 + (f - 1) * 0.53));
    }
    geo.computeVertexNormals();
  }
  return geo;
}

// An entry arch in elevation. Both the recess in his chest and the room he
// holds out to you are made from this profile.
function gate(r: number, leg: number, depth: number, border = 0) {
  const path = new Shape();
  const b = min(0.003, depth * 0.27);
  path.moveTo(-r, -leg);
  path.lineTo(-r, 0);
  path.absarc(0, 0, r, PI, 0, true);
  path.lineTo(r, -leg);
  if (border) {
    const j = r - border;
    path.lineTo(j, -leg);
    path.lineTo(j, 0);
    path.absarc(0, 0, j, 0, PI, false);
    path.lineTo(-j, -leg);
  }
  path.closePath();
  return cut(path, depth, b);
}

function tie() {
  const rows = [
    [0, 0.0005],
    [0.005, 0.0006],
    [0.008, 0.0026],
    [0.009, 0.0026],
    [0.011, 0],
    [0.011, -0.002],
  ];
  return new LatheGeometry(
    rows.reverse().map(([x, y]) => new Vector2(x, y)),
    16,
  ).rotateX(PI / 2);
}

// One circuit for the whole body. A horizontal wave in world space crosses
// every joint, including the fingers, even when a course has slid out of place.
function circuit() {
  return new ShaderMaterial({
    uniforms: {
      gold: { value: new Color(TONE.light) },
      mint: { value: new Color(TONE.mint) },
      power: { value: 1 },
      pulse: { value: 0 },
      front: { value: 0 },
      confirm: { value: 0 },
    },
    vertexShader: `
      #include <morphtarget_pars_vertex>
      varying float height;
      void main(){
        #include <begin_vertex>
        #include <morphtarget_vertex>
        vec4 p=modelMatrix*vec4(transformed,1.);
        height=p.y;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: `
      varying float height;
      uniform vec3 gold, mint;
      uniform float power, pulse, front, confirm;
      void main(){
        float wave = exp(-abs(height-front)*9.)*confirm;
        vec3 c=mix(gold,mint,confirm*(.67+.33*wave));
        float level = power + pulse*(.74+.26*cos(height*11.-front*5.));
        gl_FragColor=vec4(c*(level+3.7*wave),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Two blocks that never change length. Writes the joint between them, and pulls an impossible target into range. */
const along = vec(0, 0, 0),
  out = vec(0, 0, 0);
function bend(shoulder: Vector3, wrist: Vector3, a: number, b: number, pole: Vector3, elbow: Vector3) {
  along.subVectors(wrist, shoulder);
  const d = min((a + b) * 0.995, max(abs(a - b) + 0.02, along.length()));
  along.normalize();
  wrist.copy(shoulder).addScaledVector(along, d);
  const k = (a * a - b * b + d * d) / (2 * d);
  out.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  elbow
    .copy(shoulder)
    .addScaledVector(along, k)
    .addScaledVector(out, sqrt(max(0, a * a - k * k)));
}
/** Stand an object at a point with +Y along `up` and +Z as near `front` as it can be. */
const ax = vec(0, 0, 0),
  ay = vec(0, 0, 0),
  az = vec(0, 0, 0),
  frame = new Matrix4();
function stand(o: Object3D, at: Vector3, up: Vector3, front: Vector3) {
  ay.copy(up).normalize();
  az.copy(front).addScaledVector(ay, -front.dot(ay)).normalize();
  ax.crossVectors(ay, az);
  o.position.copy(at);
  o.quaternion.setFromRotationMatrix(frame.makeBasis(ax, ay, az));
}
const UPPER = 0.25,
  FORE = 0.415,
  SHIN = 0.17,
  THIGH = 0.172;
/** Where a hand goes, measured from the hips. x is outward, so one pose serves either side. */
interface Pose {
  wrist: number[];
  fingers: number[];
  palm: number[];
  pole: number[];
}
const pose = (wrist: number[], fingers: number[], palm: number[], pole: number[]): Pose => ({
  wrist,
  fingers,
  palm,
  pole,
});
const HANG = pose([0.388, 0.112, 0.055], [0, -1, 0.1], [-0.62, 0, 0.78], [0.1, 0, -1]);
const CARRY = pose([0.232, 0.42, 0.285], [-0.62, 0.02, 0.78], [-0.05, 1, 0.12], [0.35, -0.7, -0.6]);
const CHEER = pose([0.385, 0.905, 0.165], [0.02, 1, 0.02], [-0.25, 0, 1], [0, -1, 0.3]);
const STACK = pose([0.404, 0.087, -0.012], [0, -1, 0.02], [0, 0, -1], [0, 0, -1]);
/** Per mood: his right hand, then his left. */
const ACTS: Record<Mood, Pose[]> = {
  idle: [HANG, HANG],
  listening: [
    pose([0.3, 0.17, 0.215], [-0.12, -0.8, 0.55], [-0.2, -0.5, -0.8], [0.3, 0, -1]),
    pose([0.35, 0.835, 0.2], [-0.16, 1, -0.05], [-0.72, 0, 0.7], [0.05, -1, 0.12]),
  ],
  thinking: [
    pose([0.115, 0.632, 0.31], [-0.14, 1, -0.05], [-0.35, 0.1, -0.95], [0.35, -1, -0.1]),
    HANG,
  ],
  speaking: [
    pose([0.33, 0.25, 0.17], [-0.2, -0.45, 0.85], [-0.4, 0.75, 0.5], [0, -0.3, -1]),
    pose([0.37, 0.62, 0.17], [0.1, 0.95, 0.24], [-0.32, -0.1, 0.95], [0, -1, -0.2]),
  ],
  'needs-you': [CARRY, CARRY],
  approved: [CHEER, CHEER],
  unbound: [STACK, STACK],
};
const MOVES = Object.keys(ACTS) as Mood[];

export function atlas(): Candidate {
  const root = new Group(),
    rig = group(root),
    body = group(rig);
  const seams = circuit(),
    u = seams.uniforms;
  const metal = finish(TONE.ceramic, 0.34, 0.68);
  metal.color.setScalar(1);
  metal.vertexColors = true;
  const cast = finish(TONE.concrete, 0.87, 0, TONE.concrete, 0);
  // A shade below the hall's own travertine, so he stands off the columns behind him.
  cast.color.setScalar(0.74);
  cast.vertexColors = true;
  cast.map = concreteTexture('wall', 683);
  cast.map.repeat.set(0.96, 0.96);
  // Emphasise the edges left by the shuttering. Each board has a slightly
  // different value, with a fine bright lip below the recessed joint.
  const canvas = cast.map.image as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 12; i++) {
    const y = Math.round((i * canvas.height) / 12);
    ctx.fillStyle = '#' + TONE.graphite.toString(16);
    ctx.globalAlpha = 0.037 + 0.022 * sin(i * 4.5);
    ctx.fillRect(0, y, canvas.width, canvas.height / 12);
    ctx.globalAlpha = 0.29;
    ctx.fillRect(0, y, canvas.width, 1);
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = '#' + TONE.lightHot.toString(16);
    ctx.fillRect(0, y + 1, canvas.width, 1);
  }
  ctx.globalAlpha = 1;
  cast.bumpMap = cast.map;
  cast.bumpScale = 1.47;
  const stone = finish(TONE.travertine, 0.53, 0.04, TONE.travertine, 0);
  stone.color.multiplyScalar(0.9);
  stone.map = concreteTexture('stone', 116);
  stone.map.repeat.set(1.83, 1.83);
  stone.bumpMap = stone.map;
  stone.bumpScale = 0.46;
  const glass = finish(TONE.ink, 0.6, 0.1);
  glass.envMapIntensity = 0.1;
  const { gilt, brass, bronze, graphite, concrete, ceramicShade, travertine } = TONE;

  // Merge a moving assembly by finish. Each course gets a different cut out
  // of the board grain, aligned to its lower edge and wrapped over the ends.
  const batches = new Map<Group, Map<Material, BufferGeometry[]>>();
  let board = 0;
  function add(g: Group, m: Material, colour: number, ...pieces: BufferGeometry[]) {
    const batch = batches.get(g) ?? new Map();
    batches.set(g, batch);
    const list = batch.get(m) ?? [];
    batch.set(m, list);
    const tint = new Color(colour);
    for (const piece of pieces) {
      const part = piece.index ? piece.toNonIndexed() : piece;
      const p = part.getAttribute('position'),
        n = part.getAttribute('normal');
      const colors = new Float32Array(p.count * 3),
        uv = part.getAttribute('uv');
      const x0 = 0.092 * (board++ % 7);
      for (let i = 0; i < p.count; i++) {
        const nx = abs(n.getX(i)),
          ny = abs(n.getY(i)),
          nz = abs(n.getZ(i));
        const top = ny > nx && ny > nz;
        uv.setXY(i, x0 + (nx > nz && !top ? p.getZ(i) : p.getX(i)), 0.187 + (top ? p.getZ(i) : p.getY(i)));
        tint.toArray(colors, 3 * i);
      }
      if (m === cast || m === metal) part.setAttribute('color', new Float32BufferAttribute(colors, 3));
      list.push(part);
    }
  }
  const pour = (g: Group, ...pieces: BufferGeometry[]) => add(g, cast, concrete, ...pieces);
  const slab = (g: Group, ...pieces: BufferGeometry[]) => add(g, stone, travertine, ...pieces);
  const light = (g: Group, ...pieces: BufferGeometry[]) => add(g, seams, TONE.light, ...pieces);
  const trim = (g: Group, colour: number, ...pieces: BufferGeometry[]) => add(g, metal, colour, ...pieces);

  // Brass cramps across a hairline joint, with dovetailed ends like a bow tie.
  function cramp(g: Group, x: number, y: number, z: number, angle: number) {
    const path = new Shape();
    const outline = [
      [-0.036, -0.014],
      [0, -0.007],
      [0.036, -0.014],
      [0.036, 0.014],
      [0, 0.007],
      [-0.036, 0.014],
    ];
    for (const [i, [a, b]] of outline.entries()) {
      if (i) path.lineTo(a, b);
      else path.moveTo(a, b);
    }
    path.closePath();
    trim(g, gilt, cut(path, 0.005, 0.001).rotateZ(angle).translate(x, y, z));
  }
  function ties(g: Group, dx: number, y: number, z: number) {
    for (const s of sides) {
      trim(g, bronze, tie().translate(s * dx, y, z));
      trim(g, graphite, new SphereGeometry(0.0053, 12, 6).scale(1, 1, 0.22).translate(s * dx, y, z + 0.0007));
    }
  }

  // Two great sandals with projecting toes and a smaller plinth under the heel.
  const legs = sides.map((s) => {
    const foot = group(rig),
      shin = group(rig),
      thigh = group(rig),
      knee = group(rig);
    trim(foot, bronze, block(0.265, 0.047, 0.367, 0.022).translate(0, 0.024, 0.019));
    trim(foot, brass, block(0.287, 0.1, 0.404, 0.029).translate(0, 0.087, 0.035));
    trim(
      foot,
      gilt,
      block(0.289, 0.014, 0.406, 0.006).translate(0, 0.057, 0.035),
      block(0.256, 0.033, 0.073, 0.011).translate(0, 0.13, 0.204),
    );
    slab(foot, block(0.266, 0.11, 0.35, 0.03).translate(0, 0.177, 0.038));
    trim(foot, graphite, block(0.236, 0.039, 0.29, 0.015).translate(0, 0.237, 0));
    light(foot, block(0.234, 0.012, 0.292, 0.005).translate(0, 0.241, 0));
    // Two rigid stones and a brass hinge. The knee folds; nothing is ever squeezed.
    pour(shin, block(0.244, 0.142, 0.27, 0.032, 0.05).translate(0, 0.078, -0.004));
    trim(shin, brass, block(0.247, 0.016, 0.273, 0.006).translate(0, 0.137, -0.004));
    trim(
      knee,
      brass,
      new CylinderGeometry(0.052, 0.052, 0.226, 28).rotateZ(PI / 2),
      new CylinderGeometry(0.03, 0.03, 0.238, 24).rotateZ(PI / 2),
    );
    light(knee, new CylinderGeometry(0.0535, 0.0535, 0.012, 32).rotateZ(PI / 2), new CylinderGeometry(0.018, 0.018, 0.241, 20).rotateZ(PI / 2));
    pour(thigh, block(0.25, 0.146, 0.284, 0.034, 0.05).translate(0, 0.092, 0));
    trim(thigh, bronze, block(0.206, 0.05, 0.24, 0.018).translate(0, 0.168, 0));
    trim(thigh, brass, block(0.253, 0.016, 0.287, 0.006).translate(0, 0.031, 0));
    return { s, foot, shin, knee, thigh, hip: vec(0, 0, 0), ankle: vec(0, 0, 0), joint: vec(0, 0, 0) };
  });

  // The mass above the legs is a stack of interlocking piers. The narrow
  // middle one can turn on its bed and expose the luminous heart underneath.
  const courses = [0, 1, 2].map((i) => {
    const g = group(body);
    const w = [0.545, 0.451, 0.52][i],
      h = [0.139, 0.147, 0.154][i],
      d = [0.362, 0.333, 0.381][i];
    pour(g, block(w, h, d, 0.037, i === 0 ? 0 : 0.115));
    trim(g, bronze, block(w - 0.058, 0.042, d - 0.051, 0.02).translate(0, h * 0.5 + 0.012, 0));
    trim(g, brass, block(w - 0.007, 0.019, d - 0.007, 0.007).translate(0, h * 0.5 - 0.007, 0));
    light(g, block(w - 0.012, 0.015, d - 0.008, 0.005).translate(0, h * 0.5 + 0.013, 0));
    if (i === 0) {
      ties(g, 0.19, 0, d * 0.5);
      cramp(g, -0.108, 0.009, d * 0.5, 0.18);
    } else {
      trim(g, gilt, block(0.011, h - 0.018, 0.014, 0.004).translate(0, 0, d * 0.49));
    }
    return g;
  });
  const chest = group(body);
  pour(chest, block(0.595, 0.364, 0.402, 0.057, 0.133));
  slab(chest, block(0.563, 0.078, 0.415, 0.023).translate(0, 0.192, 0));
  trim(
    chest,
    brass,
    block(0.572, 0.015, 0.419, 0.006).translate(0, 0.151, 0),
    block(0.425, 0.055, 0.318, 0.016).translate(0, 0.245, 0),
  );
  light(
    chest,
    block(0.577, 0.011, 0.412, 0.005).translate(0, 0.136, 0),
    block(0.434, 0.014, 0.323, 0.006).translate(0, 0.248, 0),
  );
  for (const s of sides) {
    trim(
      chest,
      brass,
      block(0.023, 0.268, 0.018, 0.006)
        .rotateX(0.039)
        .translate(s * 0.186, -0.014, 0.193),
    );
    trim(
      chest,
      bronze,
      block(0.026, 0.282, 0.024, 0.008)
        .rotateX(-0.039)
        .translate(s * 0.132, -0.012, -0.19),
    );
    if (s === 1)
      for (let i = 0; i < 5; i++)
        trim(chest, graphite, block(0.014, 0.144, 0.017, 0.006).translate(i * 0.041 - 0.082, 0.017, -0.195));
  }
  ties(chest, 0.237, 0.096, 0.199);
  ties(chest, 0.214, -0.086, 0.193);
  cramp(chest, -0.159, -0.055, 0.196, 1.41);
  trim(chest, graphite, gate(0.13, 0.151, 0.05).translate(0, 0.013, 0.19));
  trim(
    chest,
    brass,
    gate(0.13, 0.153, 0.024, 0.017).translate(0, 0.015, 0.219),
    block(0.271, 0.024, 0.06, 0.009).translate(0, -0.144, 0.21),
  );
  trim(chest, gilt, gate(0.096, 0.137, 0.019, 0.01).translate(0, 0.012, 0.213));
  light(chest, gate(0.077, 0.124, 0.015, 0.006).translate(0, 0.011, 0.215));
  const core = group(body);
  slab(core, block(0.106, 0.171, 0.063, 0.019, 0.22));
  trim(core, gilt, block(0.017, 0.178, 0.014, 0.005).translate(0, 0, 0.029));
  light(core, block(0.012, 0.133, 0.01, 0.004).translate(0, 0, 0.036));
  const hearth = glow(TONE.light, 0.39, 0.34);
  hearth.position.z = 0.045;
  core.add(hearth);
  // Back of the lintel, with a bronze vent and a single inset dial.
  trim(chest, gilt, new TorusGeometry(0.051, 0.008, 8, 36).translate(0, 0.011, -0.206));
  light(chest, new TorusGeometry(0.033, 0.004, 6, 36).translate(0, 0.011, -0.212));

  const head = group(body);
  slab(head, block(0.352, 0.261, 0.314, 0.053));
  trim(
    head,
    brass,
    block(0.343, 0.017, 0.319, 0.008).translate(0, 0.108, 0.002),
    block(0.316, 0.168, 0.053, 0.062).translate(0, -0.022, 0.144),
  );
  add(head, glass, TONE.ink, block(0.294, 0.15, 0.047, 0.056).translate(0, -0.022, 0.15));
  // Two brass brows. They do most of the talking.
  const brows = sides.map((s) => {
    const brow = group(head);
    trim(brow, bronze, block(0.1, 0.026, 0.03, 0.01));
    return { s, brow };
  });
  // A stone eyelid. It comes down only when nobody has engaged him.
  const lid = group(head);
  slab(lid, block(0.3, 0.158, 0.022, 0.056).translate(0, -0.079, 0));
  trim(lid, brass, block(0.232, 0.012, 0.026, 0.005).translate(0, -0.147, 0));
  trim(head, bronze, block(0.287, 0.034, 0.261, 0.012).translate(0, -0.13, 0));
  const eyes = group(head);
  for (const s of sides) {
    trim(head, gilt, new TorusGeometry(0.041, 0.005, 8, 32).rotateY(PI / 2).translate(s * 0.174, -0.015, -0.022));
  }
  const gazeLight = glow(TONE.light, 0.26);
  gazeLight.position.z = 0.013;
  eyes.add(gazeLight);

  // Arms are mirrored complete assemblies. Palm axes are -Y down the fingers
  // and +Z out of the palm. Two bent fingers and one opposed thumb per hand.
  const arms = sides.map((s) => {
    const side = group(body),
      shoulder = group(side),
      fore = group(side),
      palm = group(side);
    side.scale.x = s;
    pour(shoulder, block(0.252, 0.285, 0.353, 0.05, 0.084).translate(0, -0.024, 0));
    slab(shoulder, block(0.252, 0.096, 0.357, 0.031).translate(0, 0.167, 0));
    trim(
      shoulder,
      brass,
      block(0.253, 0.016, 0.356, 0.007).translate(0, 0.124, 0),
      block(0.199, 0.175, 0.263, 0.035).translate(0, -0.212, 0),
    );
    trim(shoulder, graphite, block(0.222, 0.028, 0.288, 0.011).translate(0, -0.17, 0));
    light(
      shoulder,
      block(0.254, 0.013, 0.356, 0.005).translate(0, 0.108, 0),
      block(0.212, 0.015, 0.287, 0.005).translate(0, -0.182, 0),
    );
    ties(shoulder, 0.076, 0.061, 0.176);
    trim(shoulder, bronze, new TorusGeometry(0.084, 0.009, 8, 44).rotateY(PI / 2).translate(0.124, -0.003, 0));
    trim(shoulder, gilt, new TorusGeometry(0.062, 0.004, 8, 44).rotateY(PI / 2).translate(0.125, -0.003, 0));
    light(shoulder, new TorusGeometry(0.043, 0.006, 8, 44).rotateY(PI / 2).translate(0.126, -0.003, 0));
    if (s === -1) cramp(shoulder, 0.009, -0.038, 0.175, -0.32);

    trim(shoulder, bronze, tie().rotateY(PI).translate(0, 0.016, -0.181));
    trim(shoulder, brass, block(0.019, 0.191, 0.011, 0.006).translate(0, -0.017, -0.175));

    // Deep fluted cuffs and a pair of visible tie holes on the back.
    pour(fore, block(0.264, 0.333, 0.318, 0.046, -0.052).translate(0, -0.205, 0));
    trim(fore, bronze, block(0.209, 0.066, 0.254, 0.028).translate(0, -0.032, 0));
    light(
      fore,
      block(0.224, 0.017, 0.271, 0.007).translate(0, -0.021, 0),
      block(0.245, 0.016, 0.296, 0.007).translate(0, -0.411, 0),
    );
    trim(
      fore,
      brass,
      block(0.275, 0.059, 0.325, 0.022).translate(0, -0.373, 0),
      block(0.234, 0.05, 0.27, 0.012).translate(0, -0.414, 0),
    );
    trim(fore, gilt, block(0.276, 0.01, 0.326, 0.004).translate(0, -0.36, 0));
    for (let j = -2; j <= 2; j++)
      trim(fore, brass, block(0.011, 0.212, 0.014, 0.005).translate(0.136, -0.203, j * 0.045));
    ties(fore, 0.074, -0.101, 0.16);
    ties(fore, 0.076, -0.293, 0.163);
    trim(fore, bronze, block(0.194, 0.013, 0.244, 0.006).translate(0, -0.405, 0));
    trim(fore, gilt, block(0.011, 0.214, 0.017, 0.004).translate(0.003, -0.2, -0.159));
    if (s === 1) cramp(fore, 0.019, -0.187, 0.162, 0.41);

    trim(palm, bronze, block(0.204, 0.11, 0.159, 0.035).translate(0, -0.051, 0));
    add(palm, cast, ceramicShade, block(0.221, 0.124, 0.131, 0.038).translate(0, -0.053, -0.051));
    light(palm, block(0.185, 0.015, 0.133, 0.006).translate(0, -0.12, -0.018));
    for (const j of sides) {
      add(
        palm,
        cast,
        ceramicShade,
        block(0.097, 0.118, 0.115, 0.028)
          .rotateX(-0.29)
          .translate(j * 0.055, -0.175, -0.017),
      );
      trim(
        palm,
        brass,
        block(0.093, 0.085, 0.09, 0.026)
          .rotateX(-0.96)
          .translate(j * 0.055, -0.238, 0.036),
      );
    }
    add(
      palm,
      cast,
      ceramicShade,
      block(0.089, 0.159, 0.096, 0.033).rotateZ(-0.396).rotateX(-0.61).translate(-0.103, -0.092, 0.064),
    );
    trim(palm, gilt, block(0.078, 0.077, 0.093, 0.024).rotateX(-1.25).translate(-0.116, -0.149, 0.119));
    return {
      s,
      side,
      shoulder,
      fore,
      palm,
      elbow: vec(0, 0, 0),
      wrist: vec(0, 0, 0),
      goal: vec(0, 0, 0),
      up: vec(0, 0, 0),
      front: vec(0, 0, 0),
      pole: vec(0, 0, 0),
      x: new Spring(0, 62, 11),
      y: new Spring(0, 62, 11),
      z: new Spring(0, 62, 11),
    };
  });

  // What he holds out is his own hearth: the door from his chest, dark-framed so it reads in sun.
  const offering = group(body);
  const ember = finish(TONE.bronze, 0.28, 0.27, TONE.amber, 2.3);
  trim(offering, graphite, gate(0.114, 0.122, 0.05));
  add(offering, ember, TONE.amber, gate(0.066, 0.098, 0.03).translate(0, -0.004, 0.018));
  trim(
    offering,
    gilt,
    gate(0.118, 0.126, 0.056, 0.01),
    block(0.262, 0.022, 0.1, 0.008).translate(0, -0.128, 0.008),
    block(0.206, 0.02, 0.07, 0.008).translate(0, -0.147, 0.004),
  );
  const fire = glow(TONE.amber, 0.5);
  fire.position.z = 0.06;
  offering.add(fire);

  for (const [g, batch] of batches) for (const [m, pieces] of batch) g.add(new Mesh(mergeGeometries(pieces), m));

  // Lift the centres of both lights into little arches, keeping the outside
  // corners low. The visor remains a rigid block through the smile.
  const pair = mergeGeometries(
    sides.map((s) => new SphereGeometry(0.034, 28, 18).scale(1, 1.16, 0.24).translate(s * 0.068, 0, 0)),
  );
  const smile = pair.getAttribute('position').clone();
  for (let i = 0; i < smile.count; i++) {
    const x = (abs(smile.getX(i)) - 0.068) / 0.034;
    smile.setY(i, smile.getY(i) * 0.3 + 0.014 - 0.03 * x * x);
  }
  // At ease the lower lids come up a little, which is most of what makes him look kind.
  const kind = pair.getAttribute('position').clone();
  for (let i = 0; i < kind.count; i++) {
    const x = (abs(kind.getX(i)) - 0.068) / 0.034,
      y = kind.getY(i);
    if (y < 0) kind.setY(i, y * 0.5 + 0.006 * (1 - x * x));
  }
  pair.morphAttributes.position = [smile, kind];
  const lenses = new Mesh(pair, seams);
  eyes.add(lenses);

  const lookX = new Follow(0, 0.13),
    lookY = new Follow(0, 0.14),
    breath = new Follow(0, 0.07),
    // He is heavy. He sinks before he rises, and what lands takes a moment to stop.
    drop = new Spring(0, 70, 11),
    joy = new Spring(0, 95, 9),
    offer = new Spring(0, 58, 10.5),
    nap = new Spring(0, 60, 13),
    leanX = new Follow(0, 0.17),
    leanZ = new Follow(0, 0.17);
  const back = vec(0, 0, 0),
    DOWN = vec(0, 0, 0),
    AHEAD = vec(0, 0.2, 1),
    FORWARD = vec(0, 0, 1),
    ACROSS = vec(1, 0, 0),
    hinge = vec(0, 0, 0);
  const gold = new Color(TONE.light),
    mint = new Color(TONE.mint);
  let since = 9,
    last: Mood = 'idle';
  return {
    root,
    update(f) {
      const { weight: w, night, presence, reduced, travel } = f;
      const t = reduced ? 1 : f.time,
        dt = reduced ? 0 : f.dt,
        beat = reduced ? 0 : f.beat;
      if (f.mood !== last) {
        last = f.mood;
        since = 0;
      }
      since = dt <= 0 ? 9 : since + dt;
      const { listening: hear, thinking: think, speaking: speak, 'needs-you': ask, approved: yes } = w;
      const off = min(1.02, max(0, nap.to(f.mood === 'unbound' ? 1 : 0, dt))),
        live = 1 - min(1, off),
        moving = reduced ? 0 : live;
      const v = breath.to(reduced ? 0.55 * speak : f.voice, dt);
      const wind = (f.mood === 'needs-you' || f.mood === 'approved') && since < 0.24 ? sin((PI * since) / 0.24) : 0;
      const glad = joy.to(f.mood === 'approved' ? 1 : 0, dt),
        given = offer.to(f.mood === 'needs-you' ? 1 : 0, dt);
      const glance = ask * bell((since - 0.62) / 0.26);
      const bank = leanX.to(reduced ? 0 : tanh(travel.x), dt),
        lean = leanZ.to(reduced ? 0 : tanh(travel.z), dt);
      const yaw = lookX.to(f.look.yaw * live, dt),
        pitch = lookY.to(f.look.pitch * live, dt);
      const sway = moving * sin(t * 1.17),
        air = moving * sin(t * 1.56),
        dance = yes * moving * sin(t * 5.2);
      // One small hop of joy, and the floor feels it.
      const hop = f.mood === 'approved' ? 0.045 * bell((since - 0.36) / 0.09) - 0.03 * bell((since - 0.56) / 0.08) : 0;
      const pace = min(1, abs(bank) + abs(lean)),
        stride = moving * pace * sin(t * 5.1);
      const built = smooth(0.04, 0.86, presence),
        emerge = smooth(0.16, 0.85, presence);
      const dip = max(
        -0.012,
        drop.to(0.118 * hear + 0.03 * ask + 0.008 * think, dt) + 0.055 * wind - 0.03 * (glad - yes) + 0.006 * (1 - air) + 0.012 * abs(dance) - min(0, hop),
      );
      // Asleep, the body comes down over the legs like a lid on a box.
      const lift = 0.583 - dip * live - 0.318 * off;
      const shift = 0.008 * sway + 0.014 * bank + 0.018 * dance - 0.022 * hear;
      rig.visible = presence > 0.001;
      rig.rotation.y = 0.27 * yaw;
      rig.scale.setScalar(0.95 * smooth(0, 0.48, presence));
      rig.position.y = max(0, hop);
      body.position.set(shift, lift * (0.4 + 0.6 * emerge), -0.045 * hear - 0.02 * ask);
      body.scale.setScalar(max(0.001, built));
      body.rotation.set(
        0.09 * hear + 0.05 * lean + 0.07 * wind + 0.03 * ask - 0.03 * glad * live,
        0.05 * think * sin(t * 1.2) * moving + 0.06 * hear,
        -0.045 * hear - 0.04 * dance - 0.01 * sway - 0.03 * bank,
      );
      for (let i = 0; i < 2; i++) {
        const { foot, shin, knee, thigh, s, hip, ankle, joint } = legs[i];
        const raised =
          0.03 * max(0, s * dance) + 0.045 * max(0, s * stride) + (reduced ? 0 : 0.014 * max(0, tanh(travel.y)));
        foot.position.set(s * (0.161 - 0.01 * off), raised, 0.075 * hear + 0.03 * ask + 0.055 * s * stride);
        foot.rotation.set(0.12 * max(0, s * stride), s * 0.068 * live, 0);
        ankle.set(foot.position.x, 0.246 + raised, foot.position.z + 0.002 - 0.02 * live);
        const stand0 = 0.583 - dip * live + 0.006 * off;
        hip.set(s * 0.158 + shift * live, (0.246 + (stand0 - 0.246) * emerge) as number, body.position.z * live);
        bend(ankle, hip, SHIN, THIGH, AHEAD, joint);
        stand(shin, ankle, back.subVectors(joint, ankle), FORWARD);
        stand(thigh, joint, back.subVectors(hip, joint), FORWARD);
        knee.position.copy(joint);
        const tall = max(0.01, emerge);
        shin.scale.set(1 - 0.06 * off, tall, 1 - 0.06 * off);
        thigh.scale.copy(shin.scale);
        knee.visible = off < 0.6;
      }

      // During thought the first course slides out, the next turns, and only then does the key lift.
      for (let i = 0; i < 3; i++) {
        const g = courses[i],
          phase = t * 2.1 - i * 1.56;
        const slide = think * (reduced ? [0.9, 0.7, 0.2][i] : 0.1 + 0.9 * smooth(-0.76, 0.46, sin(phase)));
        const offset = i === 1 ? -1 : 1;
        g.position.set(
          offset * slide * 0.075,
          0.066 + i * 0.173 + 0.003 * sin(t * 1.56 - i * 0.38) * moving - 0.006 * i * off + 0.005 * v * i,
          0.045 * slide,
        );
        g.rotation.y = offset * (slide * 0.42 + 0.24 * (1 - emerge));
      }
      chest.position.set(0, 0.695 + 0.006 * air + 0.015 * v - 0.012 * off + 0.012 * (glad - yes), 0);
      const lent = min(1, max(0, given * 1.4));
      core.position.set(
        0.031 * think * sin(t * 2.36) * moving,
        chest.position.y - 0.037 + 0.035 * think * (reduced ? 1 : cos(t * 2.36)),
        0.225 + 0.04 * think * smooth(-0.55, 0.43, sin(t * 2.36)) - 0.05 * lent,
      );
      core.visible = lent < 0.9;

      head.position.set(
        0.03 * hear,
        1.078 + 0.008 * air + 0.012 * v - 0.012 * hear - 0.098 * off - 0.03 * wind + 0.02 * (glad - yes),
        0.05 + 0.055 * hear + 0.03 * ask - 0.05 * off,
      );
      head.rotation.set(
        0.7 * pitch + 0.17 * think + 0.02 * ask + 0.26 * glance + 0.07 * wind - 0.06 * hear - 0.03 * yes + 0.03 * v * sin(t * 4.6) + 0.02 * w.idle,
        0.73 * yaw - 0.2 * think + 0.1 * hear,
        -0.24 * hear + 0.12 * think + 0.12 * dance + 0.075 * ask + 0.012 * sway,
        'YXZ',
      );
      head.scale.setScalar(1.1 * max(0.001, emerge));
      head.position.y -= 0.27 * (1 - emerge);
      const blink = reduced ? 0 : bell((((t + 0.87) % 5.12) - 2.18) / 0.085);
      eyes.position.set(0.022 * yaw - 0.02 * think, -0.024 - 0.018 * pitch - 0.016 * think - 0.012 * glance, 0.1745);
      lenses.morphTargetInfluences![0] = yes;
      lenses.morphTargetInfluences![1] = 0.75 * w.idle + 0.8 * speak + 0.3 * think + 0.35 * ask;
      eyes.scale.set(1, max(0.03, (1 - 0.95 * blink) * (1 - 0.34 * think + 0.1 * hear + 0.05 * v)), 1);
      eyes.visible = off < 0.9;
      gazeLight.material.opacity = live * (0.28 + 0.17 * night) * (1 - 0.6 * yes) * (1 - 0.8 * blink);
      gazeLight.material.color.copy(gold).lerp(mint, yes);
      for (const { s, brow } of brows) {
        // Inner ends up is hope; one up and one level is a thought; high and round is joy.
        const high = 0.008 * hear + 0.012 * yes + 0.006 * v + 0.006 * ask + think * (s > 0 ? 0.012 : -0.007) - 0.006 * blink;
        brow.position.set(s * 0.074 + 0.008 * yaw, 0.0755 + high + 0.003 * air - 0.004 * w.idle, 0.168);
        brow.rotation.z = -s * (0.07 + 0.12 * hear + 0.2 * ask + 0.05 * yes) + think * (s > 0 ? 0.16 : 0.14);
        brow.visible = off < 0.75;
      }
      lid.position.set(0, 0.057, 0.176);
      lid.visible = off > 0.03;
      lid.scale.y = max(0.02, min(1, off * 1.15));

      for (let i = 0; i < 2; i++) {
        const h = arms[i];
        h.side.scale.x = h.s;
        h.goal.copy(DOWN);
        h.up.copy(DOWN);
        h.front.copy(DOWN);
        h.pole.copy(DOWN);
        for (const m of MOVES) {
          const k = w[m];
          if (k < 0.0005) continue;
          const a = ACTS[m][i];
          h.goal.x += k * a.wrist[0];
          h.goal.y += k * a.wrist[1];
          h.goal.z += k * a.wrist[2];
          h.up.x += k * a.fingers[0];
          h.up.y += k * a.fingers[1];
          h.up.z += k * a.fingers[2];
          h.front.x += k * a.palm[0];
          h.front.y += k * a.palm[1];
          h.front.z += k * a.palm[2];
          h.pole.x += k * a.pole[0];
          h.pole.y += k * a.pole[1];
          h.pole.z += k * a.pole[2];
        }
        const talk = speak * (i ? 1 : 0.35) * moving;
        h.goal.y += talk * (0.07 * v + 0.028 * sin(t * 2.1)) + 0.006 * air - 0.06 * wind + 0.02 * h.s * dance + 0.012 * ask * sin(t * 2) * moving;
        h.goal.z += 0.03 * v * talk - 0.04 * stride * h.s;
        h.wrist.set(h.x.to(h.goal.x, dt), h.y.to(h.goal.y, dt), h.z.to(h.goal.z, dt));
        h.shoulder.position.set(0.406, 0.763 + 0.006 * air + 0.012 * v + 0.016 * (glad - yes) * live - 0.034 * hear * (i ? 0 : 1) - 0.012 * off, -0.012);
        bend(h.shoulder.position, h.wrist, UPPER, FORE, h.pole, h.elbow);
        // The shoulder stone follows its elbow; the forearm is one stone, aimed, never stretched.
        back.subVectors(h.shoulder.position, h.elbow);
        // Both hinge about the line through his shoulders, so no corner ever swings out sideways.
        stand(h.shoulder, h.shoulder.position, back, hinge.crossVectors(ACROSS, back));
        back.subVectors(h.elbow, h.wrist);
        stand(h.fore, h.elbow, back, hinge.crossVectors(ACROSS, back));
        stand(h.palm, h.wrist, h.up.negate(), h.front);
      }

      // The door leaves his chest, travels to his hands and stands there.
      const ready = max(0, given) * emerge;
      offering.visible = ready > 0.03;
      const out = min(1.08, ready);
      offering.scale.setScalar(0.8 + 0.42 * out);
      offering.position.set(0, 0.7 + 0.01 * out + 0.008 * air, 0.215 + 0.165 * out);
      offering.rotation.set(-0.05 * out, 0.1 * sin(t * 1.1) * moving, 0);
      fire.material.opacity = min(1, ready) * (0.42 + 0.13 * sin(t * 3.1) * moving + 0.2 * night);
      ember.emissiveIntensity = 0.95 + 0.2 * sin(t * 3.1) * moving + 0.2 * night;

      u.front.value = reduced ? 1.14 : yes > 0.01 ? 2.3 * min(since, 40) - 0.38 : t * 1.57;
      u.power.value = (1.42 + 0.7 * night + 0.13 * air + 0.17 * beat) * live * smooth(0.22, 0.88, presence);
      u.pulse.value = 1.76 * v;
      u.confirm.value = yes;
      hearth.material.color.copy(gold).lerp(mint, yes);
      hearth.material.opacity = live * (1 - lent) * (0.127 + 0.34 * night + 0.54 * v + 0.29 * think);
      cast.emissiveIntensity = 0.24 * night * live;
      stone.emissiveIntensity = 0.24 * night * live;
    },
  };
}
