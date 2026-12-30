import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, MathUtils, Matrix4, Mesh, Quaternion, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { glow, MOODS, TONE, type Candidate, type Mood } from '../kit';
import { Engraving, Hair, Shade, Skin, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import { projection } from './projection';
import { sculpt } from './sculpt';

/**
 * Cameo. A curved screen of brass fins, and the woman its ripples resolve into.
 *
 * Everything is one wave. It has a single source, the gathered shoulder of her tunic. The fins,
 * the pleats that join her to them, and the folds of the gown all measure distance from it, so
 * a ripple can start on the wall, run through the cloth and leave again.
 *
 * +X is her left, the gathered shoulder. Her right hand rests on the call button at the jamb.
 */

const smooth = MathUtils.smoothstep;
const lerp = MathUtils.lerp;
const WALL = .553, FROM = -1.66, TO = 1.06, FINS = 86;
const PITCH = (TO - FROM) / (FINS - 1);
const BUTTON = new Vector3(-.529, 1.035, -.045);

/** The body under the cloth: height, half width, half depth, centre z. */
const BODY = [
  [.10, .232, .186, -.012], [.30, .206, .166, -.010], [.52, .182, .148, -.006], [.74, .176, .137, -.006],
  [.88, .176, .134, -.010], [.98, .157, .118, -.006], [1.07, .131, .098, .000], [1.16, .137, .103, .004],
  [1.25, .150, .117, .009], [1.32, .160, .110, .003], [1.375, .170, .094, -.006], [1.415, .158, .078, -.014],
  [1.445, .112, .066, -.018], [1.472, .066, .056, -.017], [1.50, .050, .051, -.012], [1.55, .0465, .049, -.006],
  [1.60, .045, .046, 0],
];
function section(y: number): [number, number, number] {
  let i = 0;
  while (i < BODY.length - 2 && y > BODY[i + 1][0]) i++;
  const a = BODY[Math.max(0, i - 1)], b = BODY[i], c = BODY[i + 1], d = BODY[Math.min(BODY.length - 1, i + 2)];
  const t = limit((y - b[0]) / (c[0] - b[0])), h = c[0] - b[0];
  const at = (n: number) => {
    const from = (c[n] - a[n]) * h / (c[0] - a[0]), to = (d[n] - b[n]) * h / (d[0] - b[0]);
    return b[n] + t * (from + t * (3 * (c[n] - b[n]) - 2 * from - to + t * (2 * (b[n] - c[n]) + from + to)));
  };
  return [at(1), at(2), at(3)];
}

/** The neckline: a low, soft curve that climbs to both shoulders. */
const neckline = (a: number) => 1.446 - .086 * bell(a / .74) - .012 * bell((Math.abs(a) - pi) / .8) - .012 * Math.max(0, -sin(a));

/** Height of the cloth over the body, and how close this point is to the crest of a fold. */
function drape(a: number, y: number): [number, number] {
  const x = .165 * a;
  const front = smooth(cos(a), -.5, .1);
  const fan = (sx: number, sy: number, n: number, curve: number, shift: number) => {
    const dx = x - sx, dy = sy - y, r = Math.hypot(dx, dy);
    const theta = Math.atan2(dx, dy) + curve * Math.min(r, .8);
    return { r, phase: n * theta + .7 * sin(theta * 6 + shift) + shift };
  };
  let height = 0, ridge = 0;
  const lay = (phase: number, amount: number, amp: number, sharp: number) => {
    const c = cos(phase);
    height += amount * amp * (.5 + .5 * c) ** sharp;
    ridge = Math.max(ridge, smooth(amount, .1, .75) * (.5 + .5 * c));
  };
  const skirt = smooth(1.04 - y, 0, .3);
  // The cowl hangs from both shoulders. The long folds gather at one of them.
  const below = neckline(a) - y;
  const cowl = front * (1 - smooth(below, .055, .125)) * (1 - smooth(Math.abs(a), .95, 1.3));
  lay((below - .012 + .10 * x + .5 * Math.max(0, below) * bell(a / .5)) * 2 * pi / .043, cowl, .0105, 1.4);
  const chest = fan(.145, 1.45, 25, .66, .9);
  lay(chest.phase, front * (1 - cowl) * (1 - .8 * skirt) * smooth(chest.r, .03, .2), .0135, 1.7);
  const hip = fan(.215, 1.16, 43, .42, 2.2);
  lay(hip.phase, front * skirt * smooth(hip.r, .08, .34), .013 + .010 * skirt, 1.5);
  // Behind, the pleats fall straight, as the flutes of the wall do.
  lay(17 * a + .8 * sin(2 * a + y * 2), 1 - front, .009 + .013 * skirt, 1.4);
  const hem = smooth(.75 - y, 0, .55);
  height += hem * .015 * cos(7 * a + 1.2 + 1.5 * y);
  return [height, ridge];
}

/** Collects one mesh: position, and `trait` = material, fold crest, exposure to the light. */
class Clay {
  readonly at: number[] = [];
  readonly trait: number[] = [];
  readonly index: number[] = [];
  grid(cols: number, rows: number, loop: boolean, kind: number, draw: (u: number, v: number) => number[]) {
    const start = this.at.length / 3, n = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) {
      const [x, y, z, ridge = 0, open = 1] = draw(i / cols, j / rows);
      this.at.push(x, y, z);
      this.trait.push(kind, ridge, open);
      if (j === rows || i === cols) continue;
      const a = start + j * n + i, b = start + j * n + (i + 1) % n;
      this.index.push(a, b, b + n, a, b + n, a + n);
    }
  }
  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.at, 3));
    geometry.setAttribute('trait', new Float32BufferAttribute(this.trait, 3));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

function gown() {
  const clay = new Clay();
  clay.grid(148, 76, true, 0, (u, row) => {
    // Finer rows towards the collar, where the folds are close together.
    const v = 1 - (1 - row) ** 1.45;
    const a = u < .5 ? u * 2 * pi : (u - 1) * 2 * pi;
    const c = cos(a), s = sin(a);
    const neck = neckline(a);
    const hem = .165 + .045 * bell((a + .1) / .5) - .018 * s + .012 * cos(3 * a);
    const y = lerp(hem, neck, v);
    const [w, d, z] = section(y);
    const [height, ridge] = drape(a, y);
    const edge = Math.max(smooth(v, .9955, .9985), 1 - smooth(v, .001, .012));
    const r = .007 - .004 * smooth(v, .97, 1) + height * (1 - .55 * smooth(v, .93, 1)) - .006 * smooth(v, .985, 1);
    return [s * (w + r), y, z + c * (d + r), Math.max(ridge, edge), .34 + .66 * limit(height / .013)];
  });
  return clay.build();
}

/** Throat, collarbones and the top of the chest. */
function bust() {
  const clay = new Clay();
  clay.grid(56, 34, true, 1, (u, v) => {
    const a = u * 2 * pi, y = lerp(1.29, 1.60, v);
    const [w, d, z] = section(y);
    const turn = Math.abs(Math.atan2(sin(a), cos(a)));
    const cord = bell((turn - .28 - 9 * Math.max(0, y - 1.44)) / .22) * smooth(y, 1.43, 1.48);
    const x = sin(a) * w * .975;
    const clavicle = .0055 * bell((y - 1.418 - .14 * Math.abs(x)) / .009) * smooth(Math.abs(x), .012, .035) * Math.max(0, cos(a));
    const notch = -.005 * bell(x / .012) * bell((y - 1.428) / .014) * Math.max(0, cos(a));
    return [x * (1 + .05 * cord), y, z + cos(a) * d * .965 + .004 * cord + clavicle + notch, 0, 1 - .85 * smooth(y, 1.462, 1.525) * (.45 + .55 * Math.max(0, cos(a)))];
  });
  return clay.build();
}

/** Along +Y with the palm facing +Z. `curl` bends each finger, thumb first. */
function hand(side: number, curl: number[], spread: number) {
  const clay = new Clay();
  const palm = [[-.017, .0004, .0004, 0], [-.013, .0125, .010, 0], [-.004, .0195, .0145, 0], [.008, .0215, .0145, 0], [.022, .030, .0145, .001], [.05, .038, .0145, .002],
    [.074, .040, .0125, .001], [.090, .037, .0095, 0], [.098, .030, .006, 0]];
  clay.grid(20, palm.length * 2, true, 1, (u, v) => {
    const k = v * (palm.length - 1), i = Math.min(palm.length - 2, Math.floor(k)), t = k - i;
    const [y, w, d, z] = palm[i].map((n, j) => lerp(n, palm[i + 1][j], t * t * (3 - 2 * t)));
    const a = u * 2 * pi, c = cos(a), s = sin(a);
    // The ball of the thumb, and a hollow in the middle of the palm.
    const mound = c > 0 ? .006 * bell((s * w - side * .02) / .015) * bell((y - .034) / .024) - .004 * bell(s * w / .014) * bell((y - .054) / .02) : 0;
    return [Math.sign(s) * Math.abs(s) ** .8 * w, k === 0 ? y : lerp(palm[i][0], palm[i + 1][0], t), z + c * d + mound];
  });
  const finger = (base: number[], lean: number, forward: number, bones: number[], bend: number, girth: number) => {
    const total = bones[0] + bones[1] + bones[2], steps = 15;
    const spine: number[][] = [];
    let [x, y, z] = base, angle = forward;
    for (let j = 0; j <= steps; j++) {
      const s = j / steps * total;
      angle = forward + bend * (.75 * smooth(s, -.006, .012) + 1.05 * smooth(s, bones[0] - .009, bones[0] + .009)
        + .6 * smooth(s, bones[0] + bones[1] - .008, bones[0] + bones[1] + .008));
      spine.push([x, y, z, angle]);
      const step = total / steps;
      x += step * sin(lean) * cos(angle);
      y += step * cos(lean) * cos(angle);
      z += step * sin(angle);
    }
    clay.grid(9, steps, true, 1, (u, v) => {
      const [px, py, pz, q] = spine[Math.round(v * steps)];
      const a = u * 2 * pi, s = v * total;
      const joint = 1 + .07 * bell((s - bones[0]) / .006) + .05 * bell((s - bones[0] - bones[1]) / .005);
      const r = girth * joint * (1 - .27 * v) * Math.sqrt(Math.max(.0004, 1 - smooth(v, .8, 1) ** 2));
      const across = cos(a) * r, face = sin(a) * r * .92;
      return [px + across * cos(lean) - face * sin(q) * sin(lean), py - across * sin(lean) - face * sin(q) * cos(lean), pz + face * cos(q)];
    });
  };
  [[.0275, .087], [.0092, .093], [-.0092, .091], [-.0265, .083]].forEach(([x, y], i) => {
    const size = [.96, 1.05, .98, .79][i];
    finger([side * x, y - .008, .001], side * (1.5 - i) * spread, .06, [.043 * size, .027 * size, .023 * size], curl[i + 1], i === 3 ? .0077 : .0088);
  });
  finger([side * .021, .021, .007], side * .72, .36, [.042, .031, .025], curl[0], .0106);
  return clay.build();
}

/** Two poses of one hand share a topology, so the fingers can move between them. */
function hands(side: number, posed: number[], spread: number) {
  const rest = hand(side, [.16, .30, .40, .46, .52], .05), pose = hand(side, posed, spread);
  rest.setAttribute('pose', pose.getAttribute('position'));
  rest.setAttribute('poseNormal', pose.getAttribute('normal'));
  return rest;
}

/** A woven slipper on a thin sole, with the toes showing through the weave. Heel at the origin. */
function slipper() {
  const clay = new Clay();
  const width = (z: number) => .030 + .016 * smooth(z, .06, .15) - .003 * bell((z - .085) / .03);
  const plan = (z: number) => width(z) * Math.sqrt(limit(1 - limit((.028 - z) / .031) ** 2)) * Math.sqrt(limit(1 - limit((z - .185) / .047) ** 2.2));
  const top = (z: number) => .075 * bell((z - .028) / .052) + .022 + .026 * bell((z - .105) / .055);
  clay.grid(30, 40, true, 3, (u, v) => {
    const a = u * 2 * pi, z = -.002 + .234 * v, s = sin(a), c = cos(a);
    const w = plan(z), toe = smooth(z, .182, .20);
    const h = top(z) * limit(w / width(z)) ** .42;
    const x = s * w * .95;
    const toes = toe * .004 * Math.abs(cos(x * 170 + .4)) * Math.max(0, c);
    return [x, .011 + Math.max(0, c) ** .75 * h + toes, z, smooth(z, .182, .179) * smooth(z, .085, .09) * bell((z - .182) / .004), .5 + .5 * Math.max(0, c)];
  });
  clay.grid(36, 5, true, 0, (u, v) => {
    const a = u * 2 * pi, z = .1145 - .1175 * cos(a);
    const r = v < .1 ? 0 : v > .9 ? 0 : 1.09;
    const x = Math.sign(sin(a)) * plan(limit(z / .231) * .229 + .0005) * r;
    return [x, v < .5 ? 0 : .012, z, r, 1];
  });
  // Ankle and shin rise into the shadow of the gown.
  clay.grid(20, 16, true, 1, (u, v) => {
    const a = u * 2 * pi, y = lerp(.045, .42, v);
    const r = .031 + .021 * smooth(y, .13, .36);
    const bone = .0045 * bell((y - .083) / .014) * sin(a) ** 6;
    return [sin(a) * (r + bone), y, .032 + cos(a) * r * 1.12 - .012 * smooth(y, .14, .38), 0, 1 - .75 * smooth(y, .13, .26)];
  });
  return clay.build();
}

/** Where her lips meet, in millimetres above the pivot. */
const MOUTH = 78.4;

/** Her face is modelled in millimetres from the neck pivot, then softened and given open eyes. */
function likeness() {
  const pen = new Engraving();
  const face = sculpt('murmuration', pen);
  for (const s of [-1, 1]) {
    // Brows in short, overlapping hairs that follow the ridge.
    for (let i = 0; i < 17; i++) {
      const t = i / 16, x = 13 + 39 * t, y = 149.5 + 6.6 * sin(pi * Math.min(1, t * .83)) - 3 * t * t;
      const l = 6.5 - 2 * t, rise = 3.4 - 5.2 * t;
      pen.stroke(Shade, [face.surface(s * x, y - 1.2, .5), face.surface(s * (x + l * .5), y + rise * .6, 1.1),
        face.surface(s * (x + l), y + rise, .7)], 1.75 - .7 * t, 1, .5, [0, 0, 1], 1, 4);
    }
    // The wings of the nose turn under into shadow.
    pen.stroke(Shade, [face.surface(s * 4.5, 95.5, .35), face.surface(s * 8, 96.2, .5), face.surface(s * 12, 95.8, .35)], 1.5, 1, .5);
  }
  const holder = new Group();
  pen.mount(holder, projection('slice', .019), 0, false);
  const mesh = holder.children[0] as Mesh<BufferGeometry, ShaderMaterial>;
  const geometry = mesh.geometry;
  mesh.material.dispose();
  const p = geometry.getAttribute('position'), pattern = geometry.getAttribute('pattern'), open = geometry.getAttribute('exposure');
  const trait = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 1000, y = p.getY(i) * 1000, z = p.getZ(i) * 1000;
    x *= 1 + .20 * bell((y - 44) / 17) * smooth(z, 0, 40);
    if (z > 40) {
      const e = Math.abs(x) - face.span, d = y - 132.7;
      y += d * 1.12 * bell(e / 17) * bell(d / 8.8);
      const nose = bell((y - 105) / 11);
      x *= 1 + .22 * bell(x / 20) * nose;
      z += 2.4 * bell(x / 10) * nose + 2.2 * bell((Math.abs(x) - 14.5) / 5) * bell((y - 105) / 6);
      const m = y - MOUTH - 1.1 * (x / 22) ** 2;
      const lips = bell(x / 21);
      z += lips * (2.1 * bell((m - 4) / 3.1) + 2.9 * bell((m + 4.6) / 3.8) - 1.2 * bell(m / 1.2));
      y += m * .20 * lips * bell(m / 11) + 2.0 * Math.min(1.7, (x / 22) ** 2) * bell(m / 11);
      x *= 1 + .1 * bell(m / 9) * bell(x / 28);
    }
    p.setXYZ(i, x * .001, y * .001, z * .001);
    const kind = pattern.getX(i);
    trait.set([kind === Skin ? 1 : kind === Shade ? 4 : kind === Hair ? 2 : 6, 0, open.getX(i)], i * 3);
  }
  geometry.setAttribute('trait', new Float32BufferAttribute(trait, 3));
  geometry.computeVertexNormals();
  return { geometry, face, stretch: pen.stretch };
}

/** Where her curls start, by angle from the front. */
function hairline(a: number) {
  const stops = [[0, 211], [.45, 207], [.8, 189], [1.08, 160], [1.25, 142], [1.42, 150], [1.72, 150], [2.0, 112], [2.5, 84], [pi, 78]];
  const q = Math.abs(a);
  let i = 0;
  while (i < stops.length - 2 && q > stops[i + 1][0]) i++;
  return lerp(stops[i][1], stops[i + 1][1], smooth(q, stops[i][0], stops[i + 1][0]));
}

function curls(head: Group, cloth: ShaderMaterial, coil: ShaderMaterial, face: ReturnType<typeof sculpt>, stretch: number) {
  const place = ([x, y, z]: Point) => new Vector3(x, y - (stretch - 1) * Math.max(0, 138 - y), z < 0 ? z * .806 : z).multiplyScalar(.001);
  const root = (a: number, v: number, lift: number) => {
    const low = hairline(a), y = low + (face.height - .5 - low) * sin(v * pi / 2);
    const p = place(face.skull(a, y));
    const out = new Vector3(p.x * 1.1, (p.y - .135) * 1.05, p.z + .012).normalize();
    return { p: p.clone().addScaledVector(out, lift), out };
  };
  const cap = new Clay();
  cap.grid(80, 20, true, 2, (u, v) => {
    const a = (u * 2 - 1) * pi;
    const { p } = root(a, v, .001 + .011 * smooth(v, 0, .16) + .0016 * sin(a * 23 + v * 9) * sin(v * 31 + a * 5));
    return [p.x, p.y, p.z, 0, .32];
  });
  head.add(new Mesh(cap.build(), cloth));

  // One springy coil. Hundreds of them, each turned and scaled a little differently.
  const strand = new Clay(), centre = new Vector3(), next = new Vector3(), tangent = new Vector3(), side = new Vector3(), up = new Vector3();
  const helix = (t: number, to: Vector3) => {
    const a = t * 2 * pi * 1.55, r = .0074 * (1 - .32 * t);
    return to.set(cos(a) * r, -.006 + .017 * t, sin(a) * r);
  };
  strand.grid(3, 13, true, 5, (u, v) => {
    helix(v, centre);
    tangent.subVectors(helix(v + .01, next), centre).normalize();
    side.set(centre.x, 0, centre.z).normalize();
    up.crossVectors(tangent, side);
    const w = .00165 * Math.sqrt(Math.max(.02, sin(pi * (.04 + .92 * v)))), a = u * 2 * pi;
    return [centre.x + w * (cos(a) * side.x + sin(a) * up.x), centre.y + w * (cos(a) * side.y + sin(a) * up.y),
      centre.z + w * (cos(a) * side.z + sin(a) * up.z), 0, .35 + .65 * v];
  });
  const count = 320, fringe = 72;
  const mesh = new InstancedMesh(strand.build(), coil, count);
  const matrix = new Matrix4(), turn = new Quaternion(), twist = new Quaternion(), size = new Vector3(), y = new Vector3(0, 1, 0), jitter = new Vector3();
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    // Even over the dome: the sine of the elevation is uniform, the angle is golden.
    const edge = i < fringe, rise = (i - fringe + .5) / (count - fringe);
    const v = edge ? .035 * random() : Math.asin(Math.min(1, rise * .995)) / (pi / 2);
    const a = edge ? (i / fringe * 2 - 1) * pi : ((i * 2.39996) % (2 * pi)) - pi;
    const { p, out } = root(a, v, edge ? .005 : .010 + .006 * random() + .003 * v);
    jitter.set(random() - .5, random() - .5, random() - .5).multiplyScalar(1.5);
    turn.setFromUnitVectors(y, jitter.add(out).normalize());
    twist.setFromAxisAngle(y, random() * 6.28);
    const s = (.88 + .5 * random()) * (edge ? .66 : lerp(.80, 1.06, smooth(v, 0, .25)));
    mesh.setMatrixAt(i, matrix.compose(p, turn.multiply(twist), size.set(s, s, random() > .5 ? s : -s)));
  }
  mesh.frustumCulled = false;
  head.add(mesh);
}

const WAVE = /* glsl */ `
  uniform float time, waveR, waveA, voice, live, hold, calm;
  uniform vec3 waveC, amber, fan;
  uniform float wall;
  // A crest that has travelled waveR metres from the gathered shoulder.
  float ring(float d) { float q = (d - waveR) / .055; return waveA * exp(-q*q); }
  float chatter(float d) { return voice * pow(.5 + .5*cos(d*46. - time*7.5), 3.) * exp(-d*2.1); }`;

const DEFORM = /* glsl */ `
  uniform float twist, breath, swish;
  uniform vec2 shift, feet;
  vec3 deform(vec3 p) {
    float k = smoothstep(.55, 1.40, p.y);
    float j = 1. - smoothstep(.16, .86, p.y);
    float side = smoothstep(-.11, .11, p.x);
    float around = atan(p.x, p.z);
    p.z += mix(feet.x, feet.y, side) * j * .82;
    p.x += swish * j * j + .006 * j * sin(time*1.25 + around*3.);
    p.z += .007 * j * cos(time*1.05 + around*2.);
    float c = cos(twist*k), s = sin(twist*k);
    p.xz = vec2(p.x*c + p.z*s, p.z*c - p.x*s);
    p.z += breath * .0055 * exp(-pow((p.y-1.27)/.1, 2.)) * step(0., p.z);
    p.x += shift.x*k + shift.x*-.55*exp(-pow((p.y-.9)/.22, 2.));
    p.z += shift.y*k;
    p.y += breath * .0035 * k;
    return p;
  }`;

/** The light she is made of. One fragment program; the vertex stage bends each kind of part. */
function relief(shared: Record<string, { value: unknown }>, part: 'GOWN' | 'SLEEVE' | 'SHEET' | 'RIGID' | 'COIL' | 'HAND', own: Record<string, { value: unknown }> = {}) {
  return new ShaderMaterial({
    side: DoubleSide,
    defines: { [part]: 1 },
    uniforms: { ...shared, ...own },
    vertexShader: /* glsl */ `
      attribute vec3 trait;
      uniform mat4 toFigure;
      varying vec3 vTrait, vNormal, vEye, vRig, vLocal;
      varying vec2 vUv;
      ${WAVE}
      ${DEFORM}
      #ifdef HAND
        attribute vec3 pose, poseNormal;
        uniform float posed;
      #endif
      #ifdef SLEEVE
        uniform vec3 shoulder, elbow, wrist;
        uniform float side;
        float crease;
        vec3 surface(vec2 q) {
          float s = q.x, a = q.y;
          vec3 end = mix(elbow, wrist, .70);
          vec3 mid = 2.*elbow - .5*(shoulder + end);
          mid = mix(mid, elbow, .35);
          vec3 c = mix(mix(shoulder, mid, s), mix(mid, end, s), s);
          vec3 T = normalize(mix(mid - shoulder, end - mid, s) + vec3(0., -.0001, 0.));
          vec3 B = normalize(cross(T, vec3(0., .4, .917)));
          vec3 N = cross(B, T);
          vec3 r = B*cos(a) + N*sin(a);
          float level = 1. - T.y*T.y;
          float open = smoothstep(.38, 1., s);
          float girth = mix(.016, .062, sqrt(clamp(s/.13, 0., 1.))) + .046*open*open*(.22 + .78*smoothstep(-.5, .8, -r.y));
          // Folds spiral from the point of the shoulder, then catch at the bend of the arm.
          float phase = 3.*a*side + 15.*s + 1.3*sin(a + 5.*s);
          crease = cos(phase);
          girth += smoothstep(0., .12, s)*(.005 + .010*smoothstep(.1, .6, s)) * pow(.5 + .5*crease, 1.6);
          girth += .010*open*cos(4.*a + 1.);
          vec3 p = c + r*girth*vec3(1., 1., .92);
          float under = max(0., -r.y);
          p.y -= level * under * (.012 + .105*open*open);
          p += vec3(.009, 0., .007)*open*sin(time*1.4 + a + side);
          return p;
        }
      #endif
      #ifdef SHEET
        uniform mat4 stance;
        float crease;
        vec3 surface(vec2 q) {
          float u = q.x, v = q.y;
          vec3 from = (stance * vec4(deform(mix(vec3(.105, 1.447, -.052), vec3(.158, 1.12, -.092), v)), 1.)).xyz;
          float angle = .80 + .24*v*(1.-v) + .16*u;
          float top = 1.53, low = .93;
          vec3 to = vec3(sin(angle)*.531, mix(top, low, v), -cos(angle)*.531);
          float e = u*u*(3. - 2.*u);
          vec3 p = mix(from, to, vec3(u, mix(u, e, .7), pow(u, .8)));
          crease = cos(v*6.2832*6.);
          float swell = sin(3.1416*u);
          p.y -= .055*swell*(1. - .35*v);
          float run = sin(u*7. - time*1.7*calm - v*2.);
          p += vec3(-.35, .25, .9) * (.017*swell + .006) * pow(.5 + .5*crease, 1.5);
          p.y += (.012 + .02*voice + .024*waveA)*run*swell;
          p.z += .014*run*swell;
          return p;
        }
      #endif
      void main() {
        vec3 p = position, n = normal;
        vTrait = trait;
        vLocal = position;
        vUv = uv;
        #ifdef GOWN
          p = deform(position);
          vec3 lift = deform(position + normal*.002);
          n = normalize(lift - p);
        #endif
        #ifdef HAND
          p = mix(position, pose, posed);
          n = normalize(mix(normal, poseNormal, posed));
          vLocal = p;
        #endif
        #if defined(SLEEVE) || defined(SHEET)
          vec2 q = position.xy;
          p = surface(q);
          float peak = crease;
          vec3 du = surface(q + vec2(.006, 0.)) - p;
          vec3 dv = surface(q + vec2(0., .006)) - p;
          n = normalize(cross(du, dv) + vec3(0., 0., 1e-9));
          vTrait = vec3(0., max(trait.y, (.5 + .5*peak)*smoothstep(.03, .2, q.x)), .4 + .6*pow(.5 + .5*peak, 1.4));
        #endif
        #ifdef COIL
          p = (instanceMatrix * vec4(position, 1.)).xyz;
          n = normalize(mat3(instanceMatrix) * normal);
          vLocal = p;
        #endif
        vec4 view = modelViewMatrix * vec4(p, 1.);
        vRig = (toFigure * modelMatrix * vec4(p, 1.)).xyz;
        vNormal = normalMatrix * n;
        vEye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTrait, vNormal, vEye, vRig, vLocal;
      varying vec2 vUv;
      uniform float reveal, night, blink, lower;
      #ifdef SLEEVE
        uniform float side;
      #endif
      uniform vec2 gaze;
      ${WAVE}
      float groove(float q, float w) {
        float d = abs(fract(q) - .5), s = max(.12, w*.72);
        return exp(-d*d/(s*s)) * min(1., .19/s + .08);
      }
      // Horizontal sections. Their spacing doubles with distance, so they never shimmer.
      float sections(float q) {
        float w = fwidth(q), l = log2(max(1., w*3.4)), e = floor(l), k = exp2(e);
        return mix(groove(q/k, w/k), groove(q/k*.5, w/k*.5), fract(l));
      }
      void main() {
        vec3 n = normalize(vNormal), v = normalize(vEye);
        bool inside = dot(n, v) < 0.;
        if (inside) n = -n;
        float kind = vTrait.x, open = vTrait.z, fold = smoothstep(mix(.982, .945, smoothstep(.3, 1.1, vRig.y)), .999, vTrait.y);
        #ifdef SLEEVE
          // Trace the crest exactly, between the vertices.
          float crest0 = .5 + .5*cos(3.*vLocal.y*side + 15.*vLocal.x + 1.3*sin(vLocal.y + 5.*vLocal.x));
          fold = max(smoothstep(.95, .998, crest0)*smoothstep(.06, .25, vLocal.x), smoothstep(.972, .99, vLocal.x));
        #endif
        float d = distance(vRig, vec3(.15, 1.42, 0.));
        // She resolves out of vertical flutes, from the shoulder outward. Her face comes last.
        float late = d*.62 + .46*smoothstep(1.46, 1.58, vRig.y);
        float solid = clamp((reveal*2.15 - late)/.62, 0., 1.);
        float slat = abs(fract(vRig.x/.0172) - .5)*2.;
        #ifdef SHEET
          // The pleats become separate flutes before they reach the fins.
          solid = min(solid, 1.04 - .74*smoothstep(.40, .93, vUv.x));
          solid *= 1. - smoothstep(.90, 1., vUv.x);
          solid *= 1. - max(.85*hold, lower)*smoothstep(.28, .62, vUv.x);
          solid *= mix(1., smoothstep(0., .09, vUv.y)*(1. - smoothstep(.90, 1., vUv.y)), smoothstep(.05, .45, vUv.x));
        #endif
        if (slat > solid*1.02) discard;
        float cutEdge = smoothstep(solid - .22, solid, slat) * (1. - step(.999, solid));

        float facing = clamp(dot(n, v), 0., 1.);
        float rim = pow(1. - facing, 3.2), soft = pow(1. - facing, 1.25);
        float key = max(0., dot(n, normalize(vec3(-.66, .52, .54))));
        float back = max(0., dot(n, normalize(vec3(.86, .30, -.12))));
        float satin = pow(max(0., dot(n, normalize(vec3(-.42, .52, .74)))), 18.);
        vec3 deep = vec3(.046, .0145, .0028), honey = vec3(.48, .158, .019);
        vec3 gold = vec3(1., .53, .115), hot = vec3(1., .75, .33);

        vec3 at = vRig;
        float scale = 165.;
        if (kind > .5 && kind < 1.5) scale = 205.;
        #ifdef HAND
          at = vLocal.xyz; scale = 260.;
        #endif
        #if defined(RIGID) && defined(FACE)
          at = vLocal; scale = 290.;
        #endif
        #ifdef FACE
          float course = (at.y + .42*at.z + .03*at.x) * scale;
          float line = sections(course) * (1. - .5*smoothstep(.45, 1.3, fwidth(course)));
        #else
          float line = sections((at.y + .20*at.z + .035*at.x) * scale);
        #endif

        vec3 c = deep + honey*(.035 + .74*key*key + .11*back)*(.10 + .90*open);
        c += gold*line*(.04 + .46*key*key + .12*back + .24*soft)*(.22 + .78*open);
        c += gold*(.05*soft + .10*satin) + hot*rim*.80;
        c += mix(gold, hot, .55)*fold*(.14 + .46*key + .24*soft);
        #ifdef FACE
          // Hold the sections back around the eyes and mouth, where expression lives.
          vec2 eye = vec2(abs(vLocal.x) - .032, vLocal.y - .134)/vec2(.021, .012);
          vec2 lip = vec2(vLocal.x, vLocal.y - .078)/vec2(.025, .0115);
          float feature = max(exp(-dot(eye, eye)), exp(-dot(lip, lip)))*step(.03, vLocal.z);
          if (kind < 1.5) {
            c = deep*1.1 + honey*(.07 + 1.12*key*key + .22*back)*(.12 + .88*open);
            c += gold*line*(.035 + .30*key*key + .12*back + .20*soft)*(1. - .72*feature)*(.3 + .7*open);
            c += gold*(.06*soft + .17*satin) + hot*rim*.72;
            // The shape of the lips, a shade deeper than the skin around them.
            float across = clamp(1. - pow(abs(vLocal.x)/.0275, 2.), 0., 1.);
            float my = vLocal.y - .0784 - .0031*pow(vLocal.x/.022, 2.);
            float bow = .0074*pow(across, .8)*(1. - .16*exp(-pow(vLocal.x/.0035, 2.)));
            float edge = my > 0. ? my/max(bow, .0001) : -my/max(.0098*pow(across, .7), .0001);
            float mouth = (1. - smoothstep(.82, 1.06, edge))*step(.03, vLocal.z);
            c = mix(c, c*vec3(.74, .47, .38) + hot*satin*.12, mouth*.85);
          }
        #endif
        if (kind > 1.5 && kind < 2.5) c = deep*.72 + honey*(.05 + .16*key) + gold*rim*.3;
        if (kind > 2.5 && kind < 3.5) {
          // Basket weave: each strip passes over, then under.
          vec2 g = vec2(vLocal.x + vLocal.z, vLocal.x - vLocal.z)*92.;
          vec2 cell = floor(g), f = abs(fract(g) - .5);
          float over = mod(cell.x + cell.y, 2.);
          float strip = over > .5 ? f.x : f.y;
          float fade = 1. - smoothstep(.35, 1., fwidth(g.x));
          float bare = smoothstep(.180, .184, vLocal.z) + (1. - smoothstep(.086, .090, vLocal.z));
          c = deep + honey*(.24 + .66*key)*(1. - fade*(1. - bare)*.8*smoothstep(.2, .5, strip));
          c += gold*(.32*soft + .4*satin + .3*fold) + hot*rim*.6;
        }
        if (kind > 3.5 && kind < 4.5) c = deep*.42 + honey*.05*key;
        if (kind > 4.5 && kind < 5.5) {
          float crown = smoothstep(.09, .25, vLocal.y);
          c = deep*.7 + honey*(.08 + .42*key + .2*back)*open + gold*(.09 + .19*crown)*open*(.2 + 1.2*key*key + .5*back) + hot*(rim*.30 + satin*.32)*open*(.4 + .6*crown);
        }
        if (kind > 5.5) {
          vec2 e = (vUv - vec2(.5 + gaze.x, .54 + gaze.y))/vec2(.185, .66);
          float r = length(e);
          float iris = 1. - smoothstep(.92, 1.04, r), pupil = 1. - smoothstep(.38, .47, r);
          vec3 white = vec3(.42, .245, .105)*(.5 + .5*key)*(1. - .55*smoothstep(.55, 1., vUv.y));
          vec3 amberIris = mix(vec3(.34, .135, .018), vec3(.045, .013, .003), smoothstep(.55, 1., r) + .35*smoothstep(-.1, .8, e.y));
          c = mix(white, amberIris, iris);
          c = mix(c, vec3(.018, .007, .003), pupil);
          c += hot*1.0*exp(-dot(e - vec2(-.32, .34), e - vec2(-.32, .34))*34.);
          c += gold*.18*exp(-dot(e - vec2(.3, -.42), e - vec2(.3, -.42))*12.)*iris;
          float lid = step(1. - blink*1.05, vUv.y);
          c = mix(c, deep + honey*(.22 + .5*key*key), lid);
        }
        #if defined(GOWN) || defined(SLEEVE)
          if (inside) c *= .30;
        #endif
        // Ripples cross the cloth on the crests of its folds.
        float crest = .25 + .75*max(line, fold);
        float cloth = kind < .5 ? 1. : .38;
        c += waveC*ring(d)*crest*cloth*(inside ? .3 : .85);
        c += gold*chatter(d)*crest*cloth*.55;
        #ifdef SHEET
          c *= (1. - .45*vUv.x)*(.35 + .65*open);
          c += fan*fold*(.22 + .34*vUv.x);
        #endif
        #ifndef SHEET
          c += hot*cutEdge*.5;
        #endif
        c *= mix(1., .90, night);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** The brass screen. Each fin is a slender blade; the wave bends it and leaves light on its edge. */
function screen(shared: Record<string, { value: unknown }>) {
  const rows = 26;
  const at: number[] = [], index: number[] = [];
  // Cross section of a fin with a softened nose: x is tangential, z is towards her.
  const nose = [[-.0070, -.012], [-.0070, .006], [0, .012], [.0070, .006], [.0070, -.012]];
  for (let j = 0; j <= rows; j++) for (const [x, z] of nose) at.push(x, j / rows, z);
  for (let j = 0; j < rows; j++) for (let i = 0; i < 5; i++) {
    const a = j * 5 + i, b = j * 5 + (i + 1) % 5;
    index.push(a, b, b + 5, a, b + 5, a + 5);
  }
  const top = rows * 5;
  index.push(top, top + 1, top + 2, top, top + 2, top + 3, top, top + 3, top + 4);
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  geometry.setAttribute('station', new InstancedBufferAttribute(new Float32Array(Array.from({ length: FINS }, (_, i) => FROM + i * PITCH)), 1));
  geometry.instanceCount = FINS;
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute float station;
      uniform float lower, reveal;
      varying vec3 vPoint, vEye, vNormal;
      varying vec2 vWall;
      varying float vCrest, vNose, vTop;
      ${WAVE}
      void main() {
        float b = station;
        // The crest of the screen: full height behind her, falling to the jamb like a wave.
        float height = mix(1.19, 1.795, smoothstep(-1.62, -.42, b)) - .25*smoothstep(.12, 1.06, b);
        height *= 1. - lower*smoothstep(-1.45, -.75, b)*(.30 + .05*sin(b*5. - time*3.));
        float y = .03 + (height - .03)*position.y;
        vec2 w = vec2((b - .72)*${WALL.toFixed(3)}, y - 1.36);
        float d = length(w) + .12;
        float still = calm*live;
        float ripple = .5 + .5*cos(d*52. - time*2.1);
        float slow = sin(b*3.4 + y*2.2 - time*.9);
        float push = still*(.011*ripple*exp(-d*3.) + .007*slow) + .042*wall*ring(d) + .030*chatter(d);
        vec2 h = w - vec2(.02, 0.);
        float rings = hold*(.5 + .5*cos(length(h)*96.))*exp(-pow(length(h)/.115, 4.));
        push += .024*rings;
        float turn = still*.30*sin(b*3.4 + y*2.2 - time*.9 + .8)*(.35 + exp(-d*2.)) + 1.1*wall*ring(d);
        float ct = cos(turn), st = sin(turn);
        vec2 q = vec2(position.x*ct + position.z*st, position.z*ct - position.x*st);
        float bend = still*.010*sin(y*5. + b*2. - time*1.1)*exp(-d*2.2);
        float r = ${WALL.toFixed(3)} - q.y - push;
        float a = b + (q.x + bend)/${WALL.toFixed(3)};
        vec3 p = vec3(sin(a)*r, y, -cos(a)*r);
        vec2 face = normalize(vec2(position.x/.007, position.z > 0. ? .28 + 1.4*step(.01, position.z) : -.5));
        vNormal = normalMatrix * vec3(cos(b)*(face.x*ct + face.y*st) - sin(b)*(face.y*ct - face.x*st), 0., sin(b)*(face.x*ct + face.y*st) + cos(b)*(face.y*ct - face.x*st));
        vPoint = p;
        vWall = w;
        vCrest = ring(d);
        vNose = smoothstep(.004, .012, position.z);
        vTop = height - y;
        vec4 view = modelViewMatrix * vec4(p, 1.);
        vEye = view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPoint, vEye, vNormal;
      varying vec2 vWall;
      varying float vCrest, vNose, vTop;
      uniform float reveal, night;
      ${WAVE}
      void main() {
        vec3 n = normalize(vNormal), v = normalize(-vEye);
        if (dot(n, v) < 0.) n = -n;
        float key = max(0., dot(n, normalize(vec3(-.72, .42, .55))));
        float other = max(0., dot(n, normalize(vec3(.88, .16, .44))));
        float spec = pow(max(0., dot(n, normalize(vec3(-.35, .22, .91)))), 9.);
        float brush = .86 + .14*sin(vPoint.y*760. + 3.*sin(vPoint.y*91.))*(1. - smoothstep(.3, 1.4, fwidth(vPoint.y)*760.));
        vec3 bronze = vec3(.118, .043, .0095), gold = vec3(1., .53, .115), hot = vec3(1., .75, .33);
        float sky = .55 + .45*smoothstep(0., 1.7, vPoint.y);
        vec3 c = vec3(.006, .0022, .0007) + bronze*brush*sky*(.14 + .62*key*key + .30*other*other + .34*spec);
        c *= mix(1.12, .74, night);
        // Her light falls on the inner edges, and is gone when she is.
        float near = exp(-pow(length(vec2(vPoint.x*1.5, (vPoint.y - 1.12)*.8)), 2.)*2.);
        c += gold*near*reveal*(.010 + .085*vNose);
        c += gold*.26*exp(-vTop*170.) + gold*.012*vNose;
        // The folds of the tunic carry on over the fins as a fan of lines, then thin out.
        float u = (vWall.x + .16)/.40;
        float middle = -.035 - .075*sin(3.1416*clamp(u, 0., 1.2)*.8) + .05*u*u;
        float s = (vWall.y - middle)/(.07 + .17*clamp(u, 0., 1.2));
        float drift = .22*sin(time*.9*calm + u*3.);
        float q = s*3. + drift;
        float strand = exp(-pow((fract(q) - .5)/.13, 2.)) * exp(-s*s*1.3);
        float along = smoothstep(.0, .25, u)*(1. - smoothstep(.45, 1.12, u));
        float pulse = .62 + .38*cos(u*8. - time*2.*calm);
        c += mix(fan, hot, .2)*strand*along*pulse*live*reveal*(1. - .75*hold)*(.42 + .75*vNose);
        float d = length(vWall) + .12;
        c += waveC*wall*ring(d)*(.22 + .62*vNose);
        c += gold*chatter(d)*(.22 + .75*vNose);
        float h = length(vWall - vec2(.02, 0.));
        float rings = pow(.5 + .5*cos(h*96.), 2.5)*exp(-pow(h/.115, 4.));
        c += amber*hold*(rings*(.55 + .8*vNose) + .10*exp(-h*h*60.));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** The sill the fins stand in, the jamb and its call button. */
function joinery() {
  const clay = new Clay();
  const arc = (u: number, r: number, y: number) => {
    const b = lerp(FROM - .012, TO + .012, u);
    return [sin(b) * r, y, -cos(b) * r];
  };
  const profile = [[.530, 0], [.530, .026], [.534, .031], [.572, .031], [.576, .026], [.576, 0]];
  clay.grid(80, 5, false, 0, (u, v) => [...arc(u, profile[Math.round(v * 5)][0], profile[Math.round(v * 5)][1]), Math.round(v * 5) === 2 ? .5 : 0]);
  // A rounded plate, let into the fins where her finger meets it.
  const toward = new Vector3(-BUTTON.x, 0, .34).normalize(), across = new Vector3(-toward.z, 0, toward.x);
  const disc = (kind: number, shape: number[][], tall: number) => clay.grid(36, shape.length - 1, true, kind, (u, v) => {
    const [r, h] = shape[Math.round(v * (shape.length - 1))], a = u * 2 * pi;
    return [BUTTON.x + across.x * r * cos(a) + toward.x * h, BUTTON.y + r * tall * sin(a), BUTTON.z + across.z * r * cos(a) + toward.z * h];
  });
  disc(0, [[.036, -.03], [.036, -.004], [.034, -.001], [.026, 0], [.025, -.003]], 1.5);
  disc(1, [[.0215, -.004], [.0205, .001], [.016, .003], [.008, .0035], [.0004, .0035]], 1);
  return clay.build();
}

interface Pose { at: Vector3; along: Vector3; palm: Vector3; posed: number }
const pose = (at: number[], along: number[], palm: number[], posed = 0): Pose =>
  ({ at: new Vector3(...at), along: new Vector3(...along).normalize(), palm: new Vector3(...palm).normalize(), posed });
const pressing = pose([0, 0, 0], [-.94, -.10, -.06], [.05, -.96, .25], 1);

// Wrist, direction of the fingers and the way the palm faces, for each written pose.
const RIGHT: Record<Mood, Pose> = {
  idle: pressing,
  listening: pose([-.125, 1.205, .172], [.90, .42, -.03], [.05, 0, -1]),
  thinking: pose([-.082, 1.352, .180], [.26, .95, -.12], [.42, -.05, -.9]),
  speaking: pose([-.285, 1.105, .245], [-.74, .44, .50], [.22, .74, .62]),
  'needs-you': pose([-.262, .865, .055], [-.08, -.98, .16], [1, 0, .1]),
  approved: pressing,
  unbound: pose([-.255, .865, .03], [-.05, -1, .1], [1, 0, .1]),
};
const LEFT: Record<Mood, Pose> = {
  idle: pose([.272, .868, .005], [.10, -.98, .16], [-1, -.05, .15]),
  listening: pose([.258, .880, .070], [.02, -.95, .30], [-1, 0, .1]),
  thinking: pose([.030, 1.112, .186], [-.98, .05, .06], [0, .55, -.84]),
  speaking: pose([.265, 1.030, .215], [.72, .34, .58], [-.20, .80, .55], 1),
  'needs-you': pose([.350, 1.215, .060], [.62, .62, -.48], [-.35, .55, .76], 1),
  approved: pose([.110, 1.205, .172], [-.90, .42, -.03], [-.05, 0, -1]),
  unbound: pose([.265, .868, 0], [.05, -1, .1], [-1, 0, .1]),
};
const WALK = [pose([-.262, .875, .03], [-.06, -.98, .18], [1, 0, .1]), pose([.262, .875, .03], [.06, -.98, .18], [-1, 0, .1])];

export function create(): Candidate {
  const root = new Group(), figure = new Group(), head = new Group();
  root.add(figure);
  figure.add(head);
  const gold = new Color(1, .66, .27), amber = new Color(1, .50, .055), mint = new Color(.30, 1, .70);
  const shared = {
    toFigure: { value: new Matrix4() }, stance: { value: figure.matrix },
    time: { value: 0 }, waveR: { value: 0 }, waveA: { value: 0 }, waveC: { value: gold.clone() }, fan: { value: gold.clone() }, wall: { value: 1 },
    voice: { value: 0 }, live: { value: 1 }, hold: { value: 0 }, calm: { value: 1 }, amber: { value: amber },
    twist: { value: 0 }, breath: { value: 0 }, swish: { value: 0 }, shift: { value: new Vector2() }, feet: { value: new Vector2() },
    reveal: { value: 1 }, night: { value: 0 }, blink: { value: 0 }, gaze: { value: new Vector2() }, lower: { value: 0 },
  };
  const follow = () => { shared.toFigure.value.copy(figure.matrixWorld).invert(); };
  const put = (parent: Group, geometry: BufferGeometry, material: ShaderMaterial) => {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.onBeforeRender = follow;
    parent.add(mesh);
    return mesh;
  };

  const bodyLight = relief(shared, 'GOWN'), rigid = relief(shared, 'RIGID');
  put(figure, gown(), bodyLight);
  put(figure, bust(), bodyLight);

  const { geometry, face, stretch } = likeness();
  const faceLight = relief(shared, 'RIGID');
  faceLight.defines.FACE = 1;
  put(head, geometry, faceLight);
  curls(head, faceLight, relief(shared, 'COIL'), face, stretch);
  head.scale.setScalar(.985);

  const sheet = new Clay();
  sheet.grid(44, 60, false, 0, (u, v) => [u, v, 0, Math.max(1 - smooth(v, 0, .012), smooth(v, .988, 1))]);
  const pleats = sheet.build();
  pleats.setAttribute('uv', new Float32BufferAttribute(sheet.at.filter((_, i) => i % 3 !== 2), 2));

  const sleeveClay = new Clay();
  sleeveClay.grid(44, 38, false, 0, (u, v) => [v, u * 2 * pi, 0, smooth(v, .972, .99)]);
  const sleeveShape = sleeveClay.build();
  const foreClay = new Clay();
  foreClay.grid(18, 14, true, 1, (u, v) => {
    const a = u * 2 * pi, r = lerp(.036, .0205, smooth(v, .05, 1)) + .003 * bell((v - .25) / .2);
    const end = Math.sqrt(Math.max(.0001, 1 - smooth(v, .93, 1) ** 2));
    return [cos(a) * r * end, v * 1.035, sin(a) * r * end * lerp(1, .78, v)];
  });
  const foreShape = foreClay.build();

  const up = new Vector3(0, 1, 0), span = new Vector3(), pole = new Vector3();
  const axisX = new Vector3(), axisZ = new Vector3(), basis = new Matrix4();
  function limb(side: number, geometryOfHand: BufferGeometry, base: Vector3, bend: Vector3) {
    const shoulder = { value: new Vector3() }, elbow = { value: new Vector3() }, wrist = { value: new Vector3() };
    const posed = { value: 0 };
    put(figure, sleeveShape, relief(shared, 'SLEEVE', { shoulder, elbow, wrist, side: { value: side } }));
    const fore = put(figure, foreShape, rigid);
    const palm = put(figure, geometryOfHand, relief(shared, 'HAND', { posed }));
    return (target: Pose) => {
      const s = shoulder.value.copy(base), k = shared.twist.value;
      const x = s.x * cos(k) + s.z * sin(k), z = s.z * cos(k) - s.x * sin(k);
      s.set(x + shared.shift.value.x, s.y + .0035 * shared.breath.value, z + shared.shift.value.y);
      const upper = .282, lowerArm = .252;
      span.subVectors(target.at, s);
      const reach = Math.min(span.length(), upper + lowerArm - .002);
      span.normalize();
      const w = wrist.value.copy(s).addScaledVector(span, reach);
      const along = (upper * upper - lowerArm * lowerArm + reach * reach) / (2 * reach);
      pole.copy(bend).addScaledVector(span, -bend.dot(span)).normalize();
      const e = elbow.value.copy(s).addScaledVector(span, along).addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)));
      span.subVectors(w, e);
      fore.position.copy(e);
      fore.scale.y = span.length();
      fore.quaternion.setFromUnitVectors(up, span.normalize());
      axisZ.copy(target.palm).addScaledVector(target.along, -target.palm.dot(target.along)).normalize();
      axisX.crossVectors(target.along, axisZ);
      palm.quaternion.setFromRotationMatrix(basis.makeBasis(axisX, target.along, axisZ));
      palm.position.copy(w);
      posed.value = target.posed;
    };
  }
  // Pointing, for the call button. Open, for an offer.
  const rightArm = limb(-1, hands(1, [.42, .13, .70, .88, .98], .02), new Vector3(-.150, 1.392, -.012), new Vector3(-.55, -1, -.35));
  const leftArm = limb(1, hands(-1, [.02, .07, .10, .14, .18], .09), new Vector3(.150, 1.392, -.012), new Vector3(.55, -1, -.45));

  const shoe = slipper();
  const feet = [-1, 1].map(() => put(figure, shoe, rigid));
  // The joining pleats span the wall and the body, so they live in the wall's space.
  const joined = put(root, pleats, relief(shared, 'SHEET'));
  root.add(screen(shared));

  const brass = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...shared, lamp: { value: gold.clone() } },
    vertexShader: /* glsl */ `
      attribute vec3 trait;
      varying vec3 vTrait, vNormal, vEye;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.);
        vTrait = trait; vNormal = normalMatrix * normal; vEye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTrait, vNormal, vEye;
      uniform vec3 lamp;
      uniform float night;
      void main() {
        vec3 n = normalize(vNormal), v = normalize(vEye);
        if (dot(n, v) < 0.) n = -n;
        float key = max(0., dot(n, normalize(vec3(-.6, .62, .5))));
        float rim = pow(1. - max(0., dot(n, v)), 3.);
        vec3 c = vec3(.05, .023, .008) + vec3(.46, .25, .085)*(.16 + .8*key*key)*mix(1., .7, night) + vec3(1., .66, .26)*(.25*rim + .3*vTrait.y);
        if (vTrait.x > .5) c = lamp*(.72 + .35*max(0., dot(n, v)));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  put(root, joinery(), brass);
  const lamp = glow(TONE.light, .2, .5);
  lamp.position.copy(BUTTON).multiplyScalar(.97).setY(BUTTON.y);
  const aura = glow(TONE.light, 1.25, .16), halo = glow(TONE.light, .62, .2);
  aura.position.set(.03, 1.12, -.2);
  halo.position.set(0, 1.62, -.13);
  root.add(lamp);
  figure.add(aura, halo);

  const mixed = [pose([0, 0, 0], [0, 1, 0], [0, 0, 1]), pose([0, 0, 0], [0, 1, 0], [0, 0, 1])];
  const press = new Vector3();
  const hint = new Color();
  let phase = 0, previous: Mood = 'idle', speed = 0, walk = 0;

  return {
    root,
    update(f) {
      const w = f.weight, wait = w['needs-you'], live = Number(!f.reduced), t = f.time * live;
      if (previous !== f.mood) phase = 0;
      previous = f.mood;
      phase += f.dt;
      const present = smooth(f.presence, 0, 1) * (1 - smooth(w.unbound, .05, .97));
      const voice = live ? f.voice : .42 * w.speaking;
      const beat = f.beat * live;
      const moving = Math.min(1, Math.hypot(f.travel.x, f.travel.z) * 1.8) * live;
      speed = f.dt > 0 ? MathUtils.damp(speed, moving, 7, f.dt) : moving;
      walk += speed * f.dt * 6.4;
      const breath = sin(t * 1.55);
      const run = live ? limit(phase / 1.5) : .26;
      root.visible = f.presence > .001;
      figure.visible = joined.visible = present > .012;

      // One travelling crest. It arrives inward, thinks inward, and confirms outward.
      const coming = present > .001 && present < .999 ? sin(pi * present) : 0;
      const musing = live ? 1 - (f.time * .36) % 1 : .42;
      const nod = w.approved * (live ? sin(pi * limit(phase / 1.05)) : .5);
      const mintLevel = w.approved * (live ? 1 - smooth(run, .72, 1) : 1);
      const thinkLevel = w.thinking * .72 * (live ? smooth(musing, 0, .15) * (1 - smooth(musing, .85, 1)) : 1);
      const level = Math.max(coming * .9, mintLevel, thinkLevel);
      shared.waveA.value = level;
      shared.waveR.value = coming * .9 >= level ? 1.25 * (1 - present) + .05
        : mintLevel >= thinkLevel ? .06 + 1.25 * run : .04 + 1.1 * musing;
      shared.waveC.value.copy(gold).lerp(mint, limit(w.approved * 1.6));

      const u = shared;
      u.fan.value.copy(gold).lerp(amber, wait).lerp(mint, .85 * w.approved);
      u.wall.value = 1 - .8 * w.thinking;
      u.time.value = t;
      u.voice.value = voice * w.speaking;
      u.calm.value = 1 - .82 * w.listening - .75 * wait;
      u.live.value = present;
      u.hold.value = wait * present * (.92 + .08 * sin(t * 2.2));
      u.reveal.value = present;
      u.night.value = f.night;
      u.lower.value = speed;
      u.breath.value = breath * live;
      const blinkAt = (t + .6) % 4.3;
      u.blink.value = Math.max(live * bell((blinkAt - 4.1) / .055), .34 * w.thinking, .12 * w.speaking);

      // She stands out of the relief, turned a little to the jamb. Arriving, she is still shallow.
      const depth = smooth(present, .12, .95);
      const facing = -.30 * w.idle - .02 * w.listening - .16 * w.thinking - .05 * w.speaking + .20 * wait - .16 * w.approved;
      const heading = lerp(facing, 0, speed) * depth;
      figure.rotation.y = heading;
      figure.position.set(0, 0, lerp(-.36, .055, depth));
      figure.scale.set(1, 1, lerp(.16, 1, depth));
      figure.updateMatrix();
      u.twist.value = .12 * w.idle + .34 * f.look.yaw * w.listening + .10 * w.speaking * sin(t * 1.7) + .10 * wait - .08 * w.thinking
        + .03 * sin(t * .8) + .09 * sin(walk) * speed;
      u.shift.value.set(
        -.012 * w.idle + .012 * w.listening - .010 * w.thinking + .014 * wait + .006 * sin(t * .77) - .014 * f.travel.x * live,
        .004 * w.idle + .034 * w.listening + .010 * w.thinking + .010 * w.speaking + .014 * nod + .018 * speed);
      u.swish.value = .006 * sin(t * .9) - .05 * MathUtils.clamp(f.travel.x * live, -1, 1) + .012 * sin(walk) * speed;

      const stand = [.118, -.075];
      feet.forEach((foot, i) => {
        const a = walk + i * pi;
        const z = lerp(stand[i], .13 * cos(a), speed), lift = Math.max(0, -sin(a)) * speed;
        const heel = lerp(i ? .24 : 0, .5 * Math.max(0, -cos(a - .5)), speed);
        (i ? u.feet.value.setY(z) : u.feet.value.setX(z));
        // Turn about the ball of the foot, so a lifted heel leaves the toes on the floor.
        const ball = .155, side = i ? 1 : -1;
        foot.rotation.set(heel, side * .13, 0, 'YXZ');
        foot.position.set(side * (.078 - (1 - cos(heel)) * .02), .004 + ball * sin(heel) + .045 * lift, z - .075 + ball * (1 - cos(heel)));
      });

      // The button is part of the wall. Bring it into her frame before she reaches for it.
      const c = cos(heading), s = sin(heading);
      const bx = BUTTON.x - .002, bz = BUTTON.z - figure.position.z;
      press.set(bx * c - bz * s, BUTTON.y, bz * c + bx * s).addScaledVector(pressing.along, -.181 + .012 * (1 - nod));
      press.y += .010;
      [RIGHT, LEFT].forEach((set, i) => {
        const to = mixed[i], still = 1 - speed;
        to.at.set(0, 0, 0); to.along.set(0, 0, 0); to.palm.set(0, 0, 0); to.posed = 0;
        for (const mood of MOODS) {
          const k = w[mood] * still, from = set[mood];
          to.at.addScaledVector(from === pressing ? press : from.at, k);
          to.along.addScaledVector(from.along, k);
          to.palm.addScaledVector(from.palm, k);
          to.posed += from.posed * k;
        }
        to.at.addScaledVector(WALK[i].at, speed);
        to.along.addScaledVector(WALK[i].along, speed);
        to.palm.addScaledVector(WALK[i].palm, speed);
        const side = i ? 1 : -1;
        to.at.z += side * .10 * cos(walk) * speed;
        // Between two poses the hand travels in front of her, never through her.
        const mix = 1 - MOODS.reduce((most, mood) => Math.max(most, w[mood]), 0);
        to.at.z += .16 * mix;
        const talk = w.speaking * (.030 * sin(t * 2.3 + i * 1.9) + .035 * voice + .03 * beat);
        to.at.y += talk + .004 * breath * live + .018 * beat * wait * i;
        to.at.x += side * talk * .5;
        to.along.normalize();
        to.palm.normalize();
      });
      rightArm(mixed[0]);
      leftArm(mixed[1]);

      const k = u.twist.value;
      head.position.set(u.shift.value.x - .006 * sin(k), 1.476 + .0035 * u.breath.value, u.shift.value.y - .004);
      const attend = .45 * w.idle + w.listening + .72 * w.speaking + .55 * wait + .6 * w.approved;
      const toViewer = attend * f.look.yaw - heading * (1 - .35 * w.idle);
      head.rotation.set(
        .035 + attend * f.look.pitch * .8 + .31 * w.thinking + .05 * w.listening + .24 * nod + .025 * w.idle
          + w.speaking * (.085 * voice + .05 * beat + .02 * sin(t * 2.6)) + .012 * sin(t * .9) - .12 * (1 - depth),
        toViewer - .30 * w.thinking + .20 * wait * sin(t * .7) * live + .035 * sin(t * .53),
        -.085 * w.idle - .15 * w.listening + .08 * w.thinking - .045 * w.speaking * sin(t * 1.3) + .05 * wait + .010 * breath * live, 'YXZ');
      u.gaze.value.set(.05 * f.look.yaw * attend + .02 * sin(t * .41), -.24 * w.thinking);

      hint.copy(gold).lerp(amber, limit(wait + .35)).lerp(mint, w.approved);
      brass.uniforms.lamp.value.copy(hint).multiplyScalar(.35 + .65 * Math.max(present, .25 * f.presence));
      lamp.material.color.copy(hint);
      lamp.material.opacity = (.24 + .3 * w.idle + .55 * nod) * present;
      lamp.scale.setScalar(.15 + .07 * nod);
      aura.material.opacity = present * lerp(.07, .17, f.night);
      halo.material.opacity = present * lerp(.10, .22, f.night) * (1 + .4 * voice);
    },
  };
}
