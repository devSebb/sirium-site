import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group,
  ExtrudeGeometry, LatheGeometry, Mesh, MeshStandardMaterial, Shape, SphereGeometry, Vector2,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Follow, TONE, finish, glow, type Candidate } from './kit';

const { PI, sin, cos, max, min, exp, abs, atan2, tanh } = Math;
const clamp = (v: number) => max(0, min(1, v));
function smooth(v: number) {
  const x = clamp(v);
  return x * x * (3 - 2 * x);
}

function group(parent: Group) {
  const g = new Group();
  parent.add(g);
  return g;
}

// Batch the fixed fittings within each moving part, keeping all pivots on the spindle.
function stock(parent: Group) {
  const parts = new Map<MeshStandardMaterial, BufferGeometry[]>();
  return {
    add(m: MeshStandardMaterial, geometry: BufferGeometry) {
      if (!parts.has(m)) parts.set(m, []);
      geometry.deleteAttribute('uv');
      parts.get(m)!.push(geometry.index ? geometry.toNonIndexed() : geometry);
    },
    build() {
      for (const [mat, list] of parts) parent.add(new Mesh(mergeGeometries(list), mat));
    },
  };
}

type Point = [number, number];
function turned(profile: Point[]) {
  return new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 64);
}
const block = (w: number, h: number, d: number, x: number, y: number, z = 0) =>
  new BoxGeometry(w, h, d).translate(x, y, z);
const axle = (r: number, length: number, x: number, y = 0, z = 0) =>
  new CylinderGeometry(r, r, length, 32).rotateZ(PI / 2).translate(x, y, z);

// A moulding with a chamfer on all four long edges. Sweep the profile around the
// arch centre, including a radial end cap on each voussoir.
function sweep(r: number, width: number, depth: number, z = 0, a = 0, b = PI, bevel = 0.002) {
  const lo = r - width / 2, hi = r + width / 2, back = z - depth / 2, front = z + depth / 2;
  const d = min(bevel, width * 0.42, depth * 0.42);
  const profile = [
    [lo, back + d], [lo + d, back], [hi - d, back], [hi, back + d],
    [hi, front - d], [hi - d, front], [lo + d, front], [lo, front - d],
  ];
  const pos: number[] = [], indices: number[] = [];
  const count = Math.ceil((b - a) * 32);
  for (let i = 0; i <= count; i++) {
    const angle = a + (b - a) * i / count;
    for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      for (const p of [profile[j], profile[k]]) pos.push(p[0] * cos(angle), p[0] * sin(angle), p[1]);
      const n = (i * 8 + j) * 2;
      if (i > 0) indices.push(n - 16, n, n - 15, n, n + 1, n - 15);
    }
  }
  for (const end of [0, 1]) {
    const c = end ? b : a;
    const base = pos.length / 3;
    for (const p of profile) pos.push(p[0] * cos(c), p[0] * sin(c), p[1]);
    for (let i = 1; i < 7; i++) {
      if (end) indices.push(base, base + i + 1, base + i);
      else indices.push(base, base + i, base + i + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Four flared points, cut from the same die as the light above the visor.
function seal(size: number, depth: number) {
  const shape = new Shape();
  shape.moveTo(0, size);
  shape.quadraticCurveTo(0.17 * size, 0.21 * size, 0.77 * size, 0);
  shape.quadraticCurveTo(0.17 * size, -0.21 * size, 0, -size);
  shape.quadraticCurveTo(-0.17 * size, -0.21 * size, -0.77 * size, 0);
  shape.quadraticCurveTo(-0.17 * size, 0.21 * size, 0, size);
  return new ExtrudeGeometry(shape, {
    depth, curveSegments: 8, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2,
  }).translate(0, 0, -depth / 2);
}

const idle = [-0.86, -1.06, -1.25, -1.48];
const listen = [1.02, 0.81, 0.5, 0.24];
const think = [-1.4, -0.85, -0.4, 0.12];
const speak = [-1.22, -0.96, -0.73, -0.44];

/**
 * Portico. Each nested bay has two independent bearings on the horizontal axle.
 * The curved head swings above it, the piers below. Two more pins at the feet
 * let the split sill drop as organ pipes or swing forward like a pair of doors.
 * The entire axle can roll around the lantern, which has its own gimbal.
 */
export function fold2(): Candidate {
  const root = new Group();
  const body = group(root);
  const stage = group(body);
  stage.rotation.order = 'ZXY';
  const lamp = group(body);
  const stone = finish(TONE.travertine, 0.68);
  // Grain follows each cut stone as the bays move. A diffuse band of pores breaks
  // up the pale skyline, even at the low sun angle in the hall.
  stone.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 localStone;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nlocalStone = position;');
    shader.fragmentShader = `
      varying vec3 localStone;
      float fleck(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float pores(vec2 p) {
        vec2 a = floor(p), b = smoothstep(vec2(0.), vec2(1.), fract(p));
        return mix(mix(fleck(a),fleck(a + vec2(1, 0)),b.x),
          mix(fleck(a + vec2(0, 1)),fleck(a + 1.),b.x),b.y);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      vec2 p = localStone.xy + vec2(.4,.18) * localStone.z;
      p.y += .011 * pores(p * 17.) + .125 * p.x;
      float vein = pores(p * vec2(17.,240.));
      float pit = smoothstep(.71,.94, pores(p * vec2(260.,510.)));
      diffuseColor.rgb *= (.66 + .26 * vein - .23 * pit + .08 * pores(p * 330.));
      diffuseColor.rgb *= .72 + .28 * smoothstep(.037,.094, abs(localStone.y));
    `);
  };
  const gold = finish(TONE.brass, 0.28, 0.78);
  const bronze = finish(TONE.bronze, 0.36, 0.65);
  const ink = finish(0x17212a, 0.38, 0.42);
  const glass = finish(0x090d16, 0.22, 0.33);
  const fire = finish(TONE.light, 0.36, 0.22, TONE.light, 1.6);
  const line = finish(TONE.ink, 0.31, 0.12, TONE.light);
  type Leaf = { knuckle: Group; leaf: Group };
  const jambs: {
    arch: Group;
    sill: Group;
    leaves: Leaf[];
    light: MeshStandardMaterial;
    flare: ReturnType<typeof glow>;
  }[] = [];
  const frame = stock(stage);
  for (const s of [-1, 1]) {
    frame.add(ink, axle(0.027, 0.397, s * 0.294));
    frame.add(bronze, axle(0.031, 0.038, s * 0.154));
    frame.add(gold, axle(0.04, 0.006, s * 0.164));
    frame.add(gold, axle(0.018, 0.025, s * 0.502));
    frame.add(line, axle(0.011, 0.027, s * 0.503));
    frame.add(gold, axle(0.035, 0.018, s * 0.5));
    frame.add(ink, axle(0.024, 0.022, s * 0.5));
  }
  frame.build();
  for (let i = 0; i < 4; i++) {
    const r = 0.467 - 0.081 * i, h = 0.322 - 0.045 * i;
    const arch = group(stage), sill = group(stage);
    const top = stock(arch), bottom = stock(sill);
    const light = line.clone();
    light.color.copy(ink.color);
    const leaves: Leaf[] = [];
    top.add(ink, sweep(r, 0.054, 0.068, 0, 0.055, PI - 0.055, 0.005));
    for (let j = 0; j < 9; j++) {
      const a = 0.09 + j * (PI - 0.18) / 9;
      top.add(i % 2 ? ink : stone, sweep(r + 0.005, 0.041, 0.094, 0, a + 0.004, a + (PI - 0.18) / 9 - 0.004, 0.004));
    }
    top.add(gold, sweep(r - 0.018, 0.006, 0.102));
    top.add(light, sweep(r - 0.026, 0.008, 0.093));
    top.add(ink, sweep(r - 0.03, 0.005, 0.054));
    top.add(gold, sweep(r - 0.033, 0.003, 0.014));
    top.add(ink, sweep(r + 0.027, 0.005, 0.07));
    for (const side of [-1, 1]) {
      top.add(gold, sweep(r + 0.03, 0.006, 0.007, side * 0.028));
      top.add(bronze, sweep(r + 0.03, 0.003, 0.006, side * 0.009));
    }
    const span = 0.022 / r;
    top.add(gold, sweep(r, 0.063, 0.109, 0, PI / 2-span, PI / 2 + span));
    top.add(ink, sweep(r, 0.066, 0.111, 0, PI / 2-span * 0.72, PI / 2 + span * 0.72));
    top.add(light, sweep(r, 0.068, 0.113, 0, PI / 2-span * 0.22, PI / 2 + span * 0.22));
    for (const s of [-1, 1]) {
      const x = s * r;
      top.add(gold, axle(0.049, 0.069, x));
      top.add(ink, axle(0.05, 0.043, x));
      top.add(bronze, axle(0.051, 0.03, x));
      bottom.add(ink, block(0.056, h - 0.032, 0.087, x, -h / 2 - 0.016));
      bottom.add(i % 2 ? ink : stone, block(0.04, h - 0.07, 0.108, x + s * 0.007, -h / 2 + 0.016));
      for (const face of [-1, 1]) {
        for (const offset of [-0.008, 0, 0.008]) {
          bottom.add(i % 2 ? gold : bronze, block(0.0016, h - 0.111, 0.0012,
            x + s * 0.007 + offset, -h / 2 + 0.016, face * 0.054));
        }
      }
      bottom.add(gold, block(0.006, h - 0.04, 0.104, x - s * 0.018, -h / 2 - 0.02));
      bottom.add(light, block(0.005, h - 0.04, 0.094, x - s * 0.024, -h / 2 - 0.02));
      bottom.add(gold, block(0.059, 0.009, 0.113, x, -h + 0.044));
      bottom.add(gold, new CylinderGeometry(0.027, 0.027, 0.112, 24).rotateX(PI / 2).translate(x, -h + 0.016, 0));
      bottom.add(ink, new CylinderGeometry(0.019, 0.019, 0.116, 24).rotateX(PI / 2).translate(x, -h + 0.016, 0));
      bottom.add(gold, new CylinderGeometry(0.006, 0.006, 0.118, 16).rotateX(PI / 2).translate(x, -h + 0.016, 0));
      // A cross pin turns the inner part of the barrel about the second axis.
      const knuckle = group(sill);
      const leaf = group(knuckle);
      leaves.push({ leaf, knuckle });
      knuckle.position.set(x, -h + 0.016, 0);
      const tread = stock(leaf);
      tread.add(gold, new CylinderGeometry(0.018, 0.018, 0.044, 16).translate(-s * 0.024, 0, 0));
      tread.add(ink, block(r - 0.014, 0.036, 0.072, -s * (r + 0.007) / 2, 0));
      tread.add(gold, block(r - 0.03, 0.006, 0.083, -s * (r + 0.021) / 2, -0.016));
      tread.add(gold, block(0.014, 0.041, 0.084, -s * (r - 0.009), 0));
      tread.add(light, block(r - 0.049, 0.013, 0.078, -s * (r + 0.012) / 2, 0.008));
      tread.add(light, block(r - 0.067, 0.04, 0.013, -s * (r + 0.014) / 2, 0));
      tread.add(ink, block(0.004, 0.029, 0.066, -s * (r - 0.0027), 0));
      tread.add(light, block(0.005, 0.016, 0.037, -s * (r - 0.0027), 0));
      tread.build();
    }
    top.build();
    bottom.build();
    const flare = glow(TONE.light, 0.26);
    flare.position.set(0, r, 0.06);
    arch.add(flare);
    jambs.push({ arch, sill, light, leaves, flare });
  }

  const bell = stock(lamp);
  bell.add(glass, turned([[0, -0.111],[0.062, -0.111],[0.095, -0.1],[0.116, -0.075],[0.122, -0.04],
    [0.122, 0.006],[0.119, 0.043],[0.107, 0.07],[0.081, 0.092],[0.04, 0.108],[0, 0.11]]));
  bell.add(gold, turned([[0.076, -0.116],[0.105, -0.097],[0.117, -0.076],[0.119, -0.067],[0.108, -0.06]]));
  bell.add(stone, turned([[0.105, 0.047],[0.126, 0.047],[0.126, 0.058],[0.113, 0.084],
    [0.091, 0.105],[0.062, 0.119],[0.027, 0.127],[0, 0.127]]));
  bell.add(gold, turned([[0.11, 0.032],[0.131, 0.037],[0.131, 0.045],[0.125, 0.049],[0.11, 0.049]]));
  bell.add(line, turned([[0.105, 0.029],[0.124, 0.029],[0.124, 0.035],[0.105, 0.035]]));
  bell.add(ink, turned([[0, -0.123],[0.072, -0.119],[0.101, -0.099],[0.099, -0.09]]));
  bell.add(line, turned([[0.04, -0.122],[0.071, -0.121],[0.086, -0.113],[0.05, -0.111]]));
  bell.add(gold, turned([[0.005, 0.121],[0.038, 0.123],[0.034, 0.132],[0.015, 0.137],[0, 0.137]]));
  for (const s of [-1, 1]) {
    const plate = new CylinderGeometry(0.026, 0.026, 0.016, 40).rotateX(PI / 2);
    bell.add(gold, plate.translate(0, 0.061, s * 0.121));
    bell.add(ink, new CylinderGeometry(0.021, 0.021, 0.006, 40).rotateX(PI / 2).translate(0, 0.061, s * 0.13));
    bell.add(line, seal(0.016, 0.003).translate(0, 0.061, s * 0.135));
  }
  bell.build();
  lamp.scale.setScalar(1.1);
  const offering = group(body);
  const stamp = stock(offering);
  const enamel = finish(TONE.ink, 0.29, 0.18, TONE.amber, 1.3);
  enamel.emissive.g *= 0.67;
  enamel.emissive.b *= 0.16;
  stamp.add(gold, seal(0.074, 0.022));
  for (const s of [-1, 1]) {
    stamp.add(ink, seal(0.061, 0.005).translate(0, 0, s * 0.015));
    stamp.add(enamel, seal(0.046, 0.004).translate(0, 0, s * 0.021));
  }
  stamp.build();
  const gleam = glow(TONE.amber, 0.29);
  gleam.position.z = 0.03;
  offering.add(gleam);

  const eyes = [-1, 1].map(s => {
    const g = group(lamp);
    g.position.set(s * 0.047, -0.013, 0.112);
    g.rotation.y = s * 0.4;
    const bulb = new Mesh(new SphereGeometry(1, 24, 16).scale(0.017, 0.03, 0.009), fire);
    const smile = new Mesh(sweep(0.027, 0.012, 0.009, 0.006, 0.48, PI - 0.48, 0.003), fire);
    smile.position.y = -0.023;
    g.add(smile);
    const halo = glow(TONE.light, 0.178, 0.57);
    halo.position.z = 0.012;
    g.add(bulb, halo);
    return { g, halo, smile, bulb };
  });
  const goldLight = new Color(TONE.light), mint = new Color(TONE.mint), amber = new Color(TONE.amber);
  const yaw = new Follow(0), pitch = new Follow(0);
  const bank = new Follow(0, 0.09), lean = new Follow(0, 0.1);
  const voiceEnvelope = new Follow(0, 0.042);
  const spill = glow(TONE.light, 0.72);
  spill.position.z = -0.17;
  body.add(spill);
  let last = '', elapsed = 0, bearing = 0;
  let spin = 0;
  return {
    root,
    update(f) {
      const { night, weight: w, reduced } = f;
      const dt = reduced ? 0 : f.dt;
      const t = reduced ? 1 : f.time;
      const beat = reduced ? 0 : f.beat;
      const voice = voiceEnvelope.to(reduced ? 0.45 : f.voice, dt);
      if (last !== f.mood) {
        last = f.mood;
        elapsed = 0;
      }
      elapsed = dt ? elapsed + dt : 10;
      const gather = sin(PI * smooth(elapsed / 0.2));
      const lock = exp(-(((elapsed - 0.42) / 0.12) ** 2));
      const bow = exp(-(((elapsed - 0.53) / 0.16) ** 2));
      const wait = w['needs-you'], yes = w.approved;
      const awake = (1 - w.unbound) * smooth((f.presence - 0.15) / 0.82);
      body.visible = f.presence > 0.001;
      body.scale.setScalar(max(0.001, smooth(f.presence / 0.35)));
      body.position.y = 1.19 + 0.053 * w.speaking + 0.042 * yes * lock - 0.036 * gather + 0.018 * sin(1.7 * t) * awake - 0.1 * (1 - awake);
      pitch.to(f.look.pitch * awake, dt);
      yaw.to(f.look.yaw * awake, dt);
      lean.to(reduced ? 0 : 0.085 * tanh(f.travel.z), dt);
      bank.to(reduced ? 0 : -0.085 * tanh(f.travel.x), dt);
      body.rotation.set(-0.13 * w.speaking + 0.22 * pitch.value + lean.value, 0.54 * yaw.value, bank.value, 'YXZ');
      lamp.rotation.set(
        0.72 * pitch.value + 0.06 * beat + 0.29 * yes * bow - 0.14 * wait * beat,
        0.4 * yaw.value, -0.16 * w.listening - bank.value,
      );

      // Retract the long shutters before the spindle turns. The lantern stays
      // upright on its own bearing. Return from a spin by the shorter route.
      if (dt && f.mood === 'thinking') spin = (spin + dt * (1.27 + 0.35 * sin(t * 2.3))) % (2 * PI);
      else spin = 0;
      const target = f.mood === 'thinking' ? spin - 0.52 : -0.315 * w.listening;
      const delta = target - bearing;
      if (!dt) bearing = target;
      else bearing += atan2(sin(delta),cos(delta)) * (1 - exp(-dt * 9 * smooth((elapsed - 0.08) / 0.22)));
      bearing = atan2(sin(bearing), cos(bearing));
      stage.rotation.z = bearing;
      stage.rotation.x = -w.listening * 0.27 - (1 - awake) * 1.37;

      // The star leaves the lamp and waits between the outstretched doors.
      const show = smooth((wait * awake - 0.44) / 0.53);
      offering.visible = show > 0.001;
      offering.position.set(0, -0.12 - 0.116 * show + 0.012 * sin(t * 2.6),
        0.05 + 0.338 * show + 0.045 * beat);
      offering.rotation.set(0, 0.28 * sin(t * 2.1), 0.23 * beat);
      offering.scale.setScalar(max(0.001, show * (1 + 0.13 * beat)));
      gleam.material.opacity = 0.48 + 0.21 * sin(t * 2.6) + 0.14 * night;

      const blink = reduced ? 1 : 1 - 0.96 * exp(-((sin(0.78 * t - 0.34) * 18) ** 2));
      fire.emissive.copy(goldLight).lerp(amber, wait).lerp(mint, yes);
      fire.emissiveIntensity = (2 + 0.6 * beat) * awake;
      stone.emissive.copy(fire.emissive);
      stone.emissiveIntensity = night * (0.022 + 0.13 * awake);
      spill.material.color.copy(fire.emissive);
      spill.material.opacity = awake * (0.07 + night * 0.29 + 0.24 * yes * lock);
      gold.emissive.copy(fire.emissive);
      gold.emissiveIntensity = night * (0.02 + 0.065 * awake);
      line.emissive.copy(fire.emissive);
      line.emissiveIntensity = (0.62 + night + yes) * awake;
      for (let j = 0; j < eyes.length; j++) {
        const eye = eyes[j];
        eye.g.rotation.z = (j ? -1 : 1) * (0.08 * wait);
        eye.smile.visible = yes > 0.6;
        eye.bulb.visible = !eye.smile.visible;
        eye.g.scale.y = max(0.03, awake * blink * (1 + w.listening * 0.25 + 0.1 * yes));
        eye.halo.material.color.copy(fire.emissive);
      }

      // Only let the full-length pipes drop once the axle is level.
      const upright = 1 - smooth((abs(stage.rotation.z) - 0.01) / 0.105);
      const drop = smooth((awake - 0.7) / 0.3) * upright;
      const reach = 0.062 * beat + 0.027 * sin(t * 2.6);
      for (let i = 0; i < jambs.length; i++) {
        const { arch, sill, light, leaves, flare } = jambs[i];
        const ripple = sin(5 * t - 1.36 * i);
        const strike = exp(-(((elapsed - 0.22 - i * 0.096) / 0.103) ** 2));
        const deploy = smooth((f.presence - 0.23 - i * 0.082) / 0.52);
        arch.rotation.x = awake * (idle[i] * (w.idle + w.unbound) + listen[i] * w.listening
          + think[i] * w.thinking + (speak[i] + voice * ripple * 0.17) * w.speaking
          + (0.05 + 0.12 * beat - 0.12 * gather) * wait
          + (0.12 * i - 0.18) * yes * lock - 0.12 * beat * w.listening
          + strike * (0.22 * w.listening - 0.18 * w.speaking + 0.23 * yes) - 0.32 * (1 - deploy)
          + 0.026 * sin(t * 1.6 - i * 0.53) * w.idle);
        sill.rotation.x = awake * ((0.39 - 0.12 * i) * w.idle - (0.55 - 0.12 * i) * w.listening - think[i] * w.thinking * 0.5
          + (0.095 + i * 0.08 - 0.065 * voice * ripple) * w.speaking - (0.03 + 0.045 * i) * wait + 0.11 * beat * w.listening - 0.12 * wait * bow);
        const open = awake * (w.idle * (0.296 - i * 0.06) + w.listening * (0.07 - i * 0.02)
          + (0.28 + drop * deploy * (1.15 - 0.08 * i + 0.075 * ripple * voice - 0.31 * strike)) * w.speaking
          + (0.12 - i * 0.03 + reach) * wait + 0.125 * yes * lock);
        const door = wait * awake * (0.835 - i * 0.05 + reach - 0.24 * gather);
        leaves[0].knuckle.rotation.z = -open;
        leaves[1].knuckle.rotation.z = open;
        leaves[0].leaf.rotation.y = -door;
        leaves[1].leaf.rotation.y = door;
        flare.material.color.copy(fire.emissive);
        flare.material.opacity = awake * (0.05 + night * 0.25 + yes * (0.25 + 0.42 * lock)
          + w.speaking * (0.25 + ripple * 0.25) * (0.43 + voice));
        light.emissive.copy(fire.emissive);
        light.emissive.g *= 1 - 0.45 * wait;
        light.emissive.b *= 1 - 0.86 * wait;
        light.emissiveIntensity = awake * (0.56 + night * 0.43 + 0.94 * yes + 0.67 * wait
          + 0.68 * strike + w.speaking * ((1 + ripple) ** 3 * (0.17 + 0.46 * voice) - 0.31));
      }
    },
  };
}
