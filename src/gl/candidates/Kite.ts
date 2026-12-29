import {
  AdditiveBlending, Bone, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide,
  Group, LatheGeometry, Mesh, ShaderMaterial, Skeleton, SkinnedMesh, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Frame } from './kit';

const { sin, cos, PI, min, max, tanh, exp } = Math;
const turn = 2 * PI;
const span = 0.415;
const joints = 10;
const ease = (x: number) => x * x * (3 - 2 * x);
type Point = [number, number, number];
const cord = (p: Point[], r: number, steps = 28) =>
  new TubeGeometry(new CatmullRomCurve3(p.map(v => new Vector3(...v))), steps, r, 8);
const oval = (x: number, y: number, z: number, n = 24) => new SphereGeometry(1, n, n / 2).scale(x, y, z);
const bezel = (r: number, thickness: number, z: number) =>
  new TorusGeometry(r, thickness, 9, 72).scale(1, 0.746, 1).translate(0, 0, z);
const hull = (section: [number, number][]) =>
  new LatheGeometry(section.map(v => new Vector2(...v)), 72).rotateX(PI / 2).scale(1, 0.746, 1);

function finishes() {
  return {
    bone: finish(TONE.ceramic, 0.28, 0.09, TONE.ceramic, 0),
    warm: finish(TONE.ceramicShade, 0.38, 0.12, TONE.ceramicShade, 0),
    bronze: finish(TONE.bronze, 0.34, 0.68),
    gold: finish(TONE.gilt, 0.235, 0.8),
    ink: finish(TONE.ink, 0.17, 0.34),
    wick: finish(TONE.gilt, 0.27, 0.32, TONE.light, 2),
    eye: finish(TONE.light, 0.24, 0.18, TONE.lightHot, 2),
  };
}
type Palette = ReturnType<typeof finishes>;

/** The same airfoil coordinates drive the load-bearing core, enamel panels
 * and inlay. u runs out from the shoulder, angle goes over the leading edge. */
function airfoil(u: number, angle: number, offset = 0) {
  const taper = Math.sqrt(max(0, 1 - u ** 4));
  const half = (0.206 - 0.106 * u - 0.047 * u * u) * taper;
  const sweep = -0.006 + 0.045 * sin(u * PI) - 0.159 * u ** 2;
  const chord = cos(angle);
  const depth = (0.073 - 0.048 * u) * taper * (0.76 + 0.24 * chord);
  const camber = 0.012 + taper * (-0.019 * chord ** 2 + 0.027 * chord + 0.007 * sin(PI * u));
  return new Vector3(span * u, camber + (depth + offset) * sin(angle), sweep + (half + offset) * chord);
}

/** Bevel the panel edges back into the dark substrate. Borders lean with the sweep. */
function panel(lo: number, hi: number, start: number, end: number, skin: number, n = 30, m = 18) {
  const vertices: number[] = [], indices: number[] = [], uv: number[] = [];
  const bevel = skin > 0 ? 2 : 0;
  const rows = n + 2 * bevel, cols = m + 2 * bevel;
  for (let i = 0; i <= rows; i++) {
    const edge = min(i, rows - i);
    const dx = min(0.008, (hi - lo) * 0.12);
    const x = edge < bevel ? (edge === 0 ? 0 : dx * 0.35) : 0;
    const base = edge < bevel ? (i < n / 2 + bevel ? lo + x : hi - x)
      : lo + (bevel ? dx : 0) + (hi - lo - (bevel ? 2 * dx : 0)) * (i - bevel) / n;
    for (let j = 0; j <= cols; j++) {
      const border = min(j, cols - j);
      const da = min(0.045, (end - start) * 0.15);
      const y = border < bevel ? (border === 0 ? 0 : da * 0.35) : 0;
      const a = border < bevel ? (j < m / 2 + bevel ? start + y : end - y)
        : start + (bevel ? da : 0) + (end - start - (bevel ? 2 * da : 0)) * (j - bevel) / m;
      const u = base + 0.053 * sin(PI * base) * cos(a);
      const lip = min(edge, border);
      const p = airfoil(u, a, skin * (lip === 0 ? -0.23 : lip === 1 ? 0.78 : 1));
      vertices.push(p.x, p.y, p.z);
      uv.push(u, a / turn);
      const k = i * (cols + 1) + j;
      if (i && j) indices.push(k - cols - 2, k - 1, k, k - cols - 2, k, k - cols - 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function feathers(m: Palette) {
  const parts = new Map<Material, BufferGeometry[]>();
  function fit(material: Material, g: BufferGeometry) {
    if (!parts.has(material)) parts.set(material, []);
    parts.get(material)!.push(g);
  }
  fit(m.ink, panel(0, 0.941, 0, turn, 0, 56, 48));
  // Three flexible flights with separate darker trailing flaps.
  for (const [a, b] of [[0, 0.334], [0.342, 0.682], [0.691, 0.921]]) {
    fit(m.bone, panel(a, b, 0.31, 2.18, 0.005));
    fit(m.warm, panel(a, b, 3.99, turn - 0.33, 0.004));
    fit(m.warm, panel(a, b, 2.222, 3.95, 0.003));
    fit(m.gold, panel(a, b, 0.213, 0.284, 0.004, 16, 3));
    fit(m.gold, panel(a, b, 2.266, 2.32, 0.004, 16, 3));
    for (const u of [a + 0.021, b - 0.021]) {
      const p = airfoil(u, PI / 2, 0.005);
      fit(m.gold, oval(0.0035, 0.0017, 0.0035, 12).translate(p.x, p.y, p.z));
    }
  }
  fit(m.gold, panel(0, 0.926, -0.306, 0.192, 0.004, 52, 12));
  fit(m.wick, panel(0.035, 0.92, -0.079, 0.028, 0.006, 50, 4));
  fit(m.gold, panel(0.929, 1, -PI, PI, 0.003, 14, 36));
  fit(m.wick, panel(0.949, 0.977, -0.56, 2.94, 0.005, 4, 24));
  const surfaces = new Map<Material, BufferGeometry>();
  for (const [material, pieces] of parts) {
    const g = mergeGeometries(pieces);
    const p = g.getAttribute('position');
    const bones = new BufferAttribute(new Uint16Array(p.count * 4), 4);
    const weights = new BufferAttribute(new Float32Array(p.count * 4), 4);
    for (let i = 0; i < p.count; i++) {
      const s = max(0, min(joints, p.getX(i) / span * joints));
      const j = min(joints - 1, Math.floor(s));
      bones.setXYZW(i, j, j + 1, 0, 0);
      weights.setXYZW(i, 1 - (s - j), s - j, 0, 0);
    }
    g.setAttribute('skinIndex', bones);
    g.setAttribute('skinWeight', weights);
    surfaces.set(material, g);
  }
  return surfaces;
}

function wing(surfaces: Map<Material, BufferGeometry>, side: number) {
  const shoulder = new Group();
  const bones: Bone[] = [];
  for (let j = 0; j <= joints; j++) {
    const bone = new Bone();
    if (j) {
      bones[j - 1].add(bone);
      bone.position.x = span / joints;
    } else shoulder.add(bone);
    bones.push(bone);
  }
  shoulder.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);
  for (const [material, g] of surfaces) {
    const mesh = new SkinnedMesh(g, material);
    shoulder.add(mesh);
    mesh.bind(skeleton);
    mesh.frustumCulled = false;
  }
  shoulder.position.set(side * 0.062, 0.008, -0.023);
  shoulder.scale.x = side;
  const tip = glow(TONE.light, 0.139);
  tip.position.set(0, 0.016, -0.163);
  bones[joints].add(tip);
  return { shoulder, bones, side, tip };
}

function fuselage(m: Palette) {
  const body = new Group();
  const profile: [number, number][] = [
    [0.05,-0.178],[0.065,-0.174],[0.087,-0.15],[0.118,-0.096],[0.14,-0.027],
    [0.153,0.042],[0.155,0.081],[0.152,0.112],[0.145,0.139],[0.137,0.155],[0.131,0.159],
  ];
  const shell = [
    hull(profile),
    hull([[0.019,-0.279],[0.026,-0.265],[0.057,-0.19],[0.06,-0.181],[0.056,-0.176]]),
  ];
  const trim: BufferGeometry[] = [
    bezel(0.133,0.006,0.157), bezel(0.062,0.004,-0.178), bezel(0.024,0.004,-0.277),
    hull([[0.13,0.157],[0.131,0.163],[0.128,0.17],[0.122,0.174],[0.112,0.176]]),
    cord([[0,0.017,-0.277],[0,0.047,-0.18],[0,0.095,-0.084],[0,0.12,0.028],[0,0.118,0.086],[0,0.1,0.156]],0.012),
  ];
  const bronze: BufferGeometry[] = [
    hull([[0,-0.295],[0.018,-0.291],[0.022,-0.279],[0.022,-0.269],[0,-0.269]]),
    hull([[0.053,-0.185],[0.063,-0.179],[0.062,-0.159]]),
    hull([[0.135,0.15],[0.132,0.165],[0.129,0.171],[0.12,0.178],[0.113,0.18],[0.102,0.174]]),
  ];
  const inlay = [
    cord([[0,0.028,-0.276],[0,0.058,-0.18],[0,0.106,-0.084],[0,0.131,0.028],[0,0.129,0.086],[0,0.111,0.151]],0.0038),
    bezel(0.019,0.0027,-0.286),
  ];
  const glass: BufferGeometry[] = [
    hull([[0.118,0.17],[0.116,0.18],[0.109,0.189],[0.09,0.203],[0.064,0.214],[0.036,0.22],[0,0.223]]),
    bezel(0.137,0.002,0.154),
  ];
  // A recessed ventral lift port, with a small luminous ring inside its bezel.
  bronze.push(oval(0.049,0.008,0.054).translate(0,-0.114,0.058));
  glass.push(oval(0.038,0.006,0.041).translate(0,-0.118,0.058));
  trim.push(new TorusGeometry(0.041,0.003,7,36).rotateX(PI/2).translate(0,-0.12,0.058));
  inlay.push(new TorusGeometry(0.026,0.0025,7,36).rotateX(PI/2).translate(0,-0.123,0.058));
  for (const side of [-1, 1]) {
    // Gilded seams sweep back from the brow to the tail ferrule.
    for (const face of [-1, 1]) {
      const seam: Point[] = [];
      for (const [r, z] of profile) {
        const a = 0.41 + 0.24 * sin(PI * (z + 0.178) / 0.337);
        seam.push([side * r * sin(a), face * 0.746 * r * cos(a), z]);
      }
      trim.push(cord(seam, 0.0027, 44));
    }
    for (let i = 0; i < 3; i++) {
      const z = 0.047 - 0.025 * i;
      glass.push(oval(0.004,0.003,0.017,16).rotateY(side * 0.89)
        .translate(side * (0.049 - 0.002 * i),0.11 - i * 0.003,z));
    }
    for (let i = 0; i < 4; i++) {
      const a = (0.28 + i * 0.54);
      trim.push(oval(0.0037,0.0037,0.003,12).translate(side * 0.12 * sin(a),0.089 * cos(a),0.177));
    }
    inlay.push(cord([[side*0.08,0.026,0.205],[side*0.087,0.008,0.205],
      [side*0.087,-0.007,0.205],[side*0.082,-0.021,0.205]],0.002,12));
  }
  body.add(new Mesh(mergeGeometries(shell),m.bone), new Mesh(mergeGeometries(trim),m.gold),
    new Mesh(mergeGeometries(glass),m.ink), new Mesh(mergeGeometries(inlay),m.wick),
    new Mesh(mergeGeometries(bronze),m.bronze));
  const pupil = new Group();
  const aura = glow(TONE.light,0.233);
  aura.position.z = 0.032;
  pupil.add(new Mesh(oval(0.032,0.046,0.012,40),m.eye), aura);
  body.add(pupil);
  return { body, pupil, aura };
}

/** A tapered silk of light. The ferrule is rigidly attached to the spine, the
 * free end lags behind, even while the glider rolls or changes its heading. */
function streamer(body: Group) {
  const count = 54;
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array((count + 1) * 6), 3);
  const uv = new BufferAttribute(new Float32Array((count + 1) * 4), 2);
  const along = new BufferAttribute(new Float32Array((count + 1) * 6), 3);
  const width = new BufferAttribute(new Float32Array((count + 1) * 2), 1);
  const indices: number[] = [];
  for (let i = 0; i <= count; i++) {
    const k = i * 2;
    uv.setXY(k, i / count, -1);
    uv.setXY(k + 1, i / count, 1);
    if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
  }
  geometry.setAttribute('position', position);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('along', along);
  geometry.setAttribute('width', width);
  geometry.setIndex(indices);
  const uniforms = {
    tint: { value: new Color() }, level: { value: 1 }, clock: { value: 0 },
  };
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 along;
      attribute float width;
      varying vec2 v;
      void main() {
        v = uv;
        vec4 p = modelViewMatrix * vec4(position,1.);
        vec2 d = (modelViewMatrix * vec4(along,0.)).xy;
        p.xy += vec2(-d.y,d.x) / max(length(d),.00001) * uv.y * width * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 v;
      uniform float clock, level;
      uniform vec3 tint;
      void main() {
        float d = abs(v.y);
        float thread = .52 * (1. - smoothstep(.024,.093,abs(d-.44)));
        float core = 1. - smoothstep(.035,.18,d);
        float flash = pow(.5+.5*cos(18.*v.x-8.*clock),7.);
        float fade = (1.-smoothstep(.46,1.,v.x)) * (.84+.35*flash);
        gl_FragColor = vec4(tint, (core+thread+.52*pow(1.-d,2.))*fade*level);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  const start = new Vector3(), bend = new Vector3(), end = new Vector3(), target = new Vector3();
  const path = Array.from({ length: count + 1 }, () => new Vector3());
  const delta = new Vector3();
  let ready = false;
  function trail(f: Frame, t: number, tint: Color, power: number, voice: number) {
    const w = f.weight;
    const vx = f.reduced ? 0 : tanh(f.travel.x);
    const vy = f.reduced ? 0 : tanh(f.travel.y);
    const vz = f.reduced ? 0 : tanh(f.travel.z);
    uniforms.tint.value.copy(tint);
    uniforms.clock.value = t;
    uniforms.level.value = power;
    start.set(0,0,-0.286).applyQuaternion(body.quaternion).add(body.position);
    bend.set(0,0.012,-0.474).applyQuaternion(body.quaternion).add(body.position);
    target.set(-0.36 * vx + 0.176 * sin(1.91*t) - 0.17 * sin(body.rotation.y),
      body.position.y - 0.47 - 0.11 * vy + 0.24 * w.unbound, -0.393 - 0.12 * vz);
    end.lerp(target, !ready || f.reduced || f.dt <= 0 ? 1 : 1 - exp(-5 * f.dt));
    ready = true;
    for (let i = 0; i <= count; i++) {
      const u = i / count, v = 1 - u;
      const point = path[i];
      point.copy(start).multiplyScalar(v*v).addScaledVector(bend, 2*u*v).addScaledVector(end, u*u);
      point.x += u * (0.108 + 0.047 * voice) * sin(6.6*u - t*2.45);
      point.z += u * 0.044 * sin(6.5*u - t*2.45);
      const twist = 0.7 * sin(u * 9 - t * 2) + 0.7 * body.rotation.y;
      const half = (0.012 + 0.035 * sin(u * PI)) * (1 + voice * 0.55) * (0.7 + 0.3 * cos(twist*2));
      width.setX(i*2,half);
      width.setX(i*2+1,half);
      const r = Math.hypot(point.x, point.z);
      if (r + half > 0.592) {
        point.x *= (0.592 - half) / r;
        point.z *= (0.592 - half) / r;
      }
    }
    for (let i = 0; i <= count; i++) {
      const a = path[i];
      delta.subVectors(path[min(count,i+1)],path[max(0,i-1)]);
      for (let j = 2*i; j <= 2*i+1; j++) {
        along.setXYZ(j,delta.x,delta.y,delta.z);
        position.setXYZ(j,a.x,a.y,a.z);
      }
    }
    position.needsUpdate = along.needsUpdate = width.needsUpdate = true;
  }
  return { mesh, trail };
}

export function kite(): Candidate {
  const root = new Group(), rig = new Group();
  root.add(rig);
  const m = finishes();
  const { body, pupil, aura } = fuselage(m);
  const surfaces = feathers(m);
  const wings = [wing(surfaces, -1), wing(surfaces, 1)];
  for (const w of wings) body.add(w.shoulder);
  const ribbon = streamer(body);
  rig.add(body, ribbon.mesh);
  const mint = new Color(TONE.mint), amber = new Color(TONE.amber);
  const tint = new Color();
  let elapsed = 0, previous = '', rollTime = 1;
  return {
    root,
    update(f) {
      const w = f.weight, ask = w['needs-you'], sleep = w.unbound;
      const t = f.reduced ? 0.65 : f.time;
      const beat = f.reduced ? 0 : f.beat;
      const voice = f.reduced ? w.speaking * 0.62 : f.voice;
      const p = f.presence, awake = 1 - sleep;
      if (f.mood !== previous) {
        previous = f.mood;
        elapsed = 0;
        if (f.mood === 'approved' && rollTime >= 1) rollTime = 0;
      }
      elapsed = f.reduced || f.dt <= 0 ? 2 : elapsed + f.dt;
      // Finish a roll gracefully if another request comes in halfway round.
      rollTime = f.reduced || f.dt <= 0 ? 1 : min(1, rollTime + f.dt);
      const roll = turn * ease(min(1, max(0, (rollTime-0.085)/0.84)));
      const dip = ask * (0.5 - 0.5 * cos(4 * PI * min(1, elapsed / 1.05)));
      const bank = f.reduced ? 0 : tanh(f.travel.x);
      const climb = f.reduced ? 0 : tanh(f.travel.y);
      const thrust = f.reduced ? 0 : tanh(f.travel.z);
      const loop = t * 1.58;
      const stroke = sin(2.43 * t);
      const breath = 0.85 * w.idle + 0.12 * w.listening + 0.33 * w.speaking + 0.22 * ask + 0.4 * w.approved;
      rig.visible = p > 0.001;
      rig.position.y = 1.25 - (1 - p) * 0.27;
      rig.scale.setScalar(p);
      body.position.set(
        0.054 * sin(loop) * w.thinking,
        0.029 * breath * sin(2.43*t - 1.1) + 0.033 * w.thinking * cos(loop) + 0.023 * w.listening
          + 0.039 * beat * w.approved - 0.06 * dip - 0.235 * sleep + 0.017 * voice,
        0.134 * ask + 0.026 * dip + 0.03 * w.listening + 0.04 * w.thinking * cos(loop),
      );
      body.rotation.set(
        0.09 + 0.065 * stroke * breath - 0.54 * w.listening + 0.26 * ask + 0.25 * dip + 0.82 * sleep
          + 0.13 * thrust - 0.23 * climb - 0.52 * awake * f.look.pitch - 0.13 * beat,
        0.64 * awake * f.look.yaw + 0.38 * bank + w.thinking * (0.54 * cos(loop) - 0.24) + 0.55 * (1-p),
        roll - 0.91 * bank + 0.11 * breath * sin(t * 1.55) + w.thinking * (0.78 + 0.24 * sin(loop))
          + 0.17 * w.listening - 0.14 * ask, 'YXZ',
      );
      const flash = w.approved * (0.48 + beat * 0.52);
      tint.setHex(TONE.light).lerp(amber, ask).lerp(mint, min(1, 1.9 * flash));
      const power = (0.045 + 0.955 * awake) * (1 + 0.28 * f.night + 0.63 * beat + voice + 0.45 * dip);
      m.bone.emissiveIntensity = f.night * 0.125 * awake;
      m.warm.emissiveIntensity = f.night * 0.082 * awake;
      m.wick.color.setHex(TONE.gilt).lerp(mint, w.approved);
      m.wick.emissive.copy(tint);
      m.wick.emissiveIntensity = power * 1.94;
      m.eye.color.setHex(TONE.gilt).lerp(mint, w.approved);
      m.eye.emissive.copy(tint);
      m.eye.emissiveIntensity = power * 2.15;
      aura.material.color.copy(tint);
      aura.material.opacity = power * 0.77;
      const x = f.look.yaw * 0.051 * awake, y = f.look.pitch * 0.059 * awake;
      pupil.position.set(x, y, 0.219 - 2.6 * x*x - 4.3 * y*y);
      pupil.rotation.set(-y * 8, x * 5, 0);
      pupil.scale.set(1 + 0.32 * w.listening + 0.24 * voice, 1 - 0.46 * w.thinking + 0.21 * w.listening
        + 0.15 * beat - 0.93 * sleep - 0.22 * w.approved, 1);
      for (let side = 0; side < 2; side++) {
        const wing = wings[side];
        wing.tip.material.color.copy(tint);
        wing.tip.material.opacity = power * 0.83;
        let angle = 0, sweep = 0;
        for (let j = 0; j <= joints; j++) {
          const u = j / joints;
          const wave = sin(t * 2.43 - 2.44 * u);
          const dihedral = 0.43 - 0.64 * sin(PI * u) + 0.59 * u * u;
          const flight = dihedral + breath * (0.27 + 0.33 * u) * wave + 0.13 * beat
            - wing.side * (0.22 * bank + 0.21 * w.thinking) * u
            + w.listening * (0.38 + 0.64 * u) - ask * (0.89 - 0.25 * u)
            + w.speaking * (0.51 - 2.14 * u + 1.28 * u * voice) + w.approved * (0.63 + 0.32 * u);
          const z = flight * awake - sleep * (0.52 + 2.32 * u) - (1-p) * (0.69 + u);
          const a = -0.85 * u * w.listening + 0.38 * sleep * u;
          wing.bones[j].rotation.set(0, a - sweep, z - angle, 'ZYX');
          angle = z;
          sweep = a;
        }
      }
      ribbon.trail(f, t, tint, power, voice);
    },
  };
}
