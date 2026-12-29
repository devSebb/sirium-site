import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide,
  Group, LatheGeometry, Mesh, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish, glow, TONE, type Candidate, type Mood } from './kit';

const { cos, sin, PI, min, max, tanh } = Math;
const turn = 2 * PI;
const ease = (x: number) => x * x * (3 - 2 * x);
const spun = (profile: [number, number][], n = 40, start = 0, arc = turn) =>
  new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), n, start, arc);
const rim = (r: number, wire: number) => new TorusGeometry(r, wire, 6, 40).rotateX(PI / 2);

/** A light thread through the lift coils. Expand in view space so the
 * bright core and softer edge stay visible as the formation turns edge on. */
function filament(points: Vector3[]) {
  const loop = new CatmullRomCurve3(points, true);
  const line = new CatmullRomCurve3(points);
  const square = new CatmullRomCurve3(points.slice(0, 4), true);
  const count = 100;
  const path = Array.from({ length: count + 1 }, () => new Vector3());
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array((count + 1) * 6), 3);
  const tangent = new BufferAttribute(new Float32Array((count + 1) * 6), 3);
  const uv = new BufferAttribute(new Float32Array((count + 1) * 4), 2);
  const faces: number[] = [];
  for (let i = 0; i <= count; i++) {
    const a = 2 * i;
    uv.setXY(a, i / count, -1);
    uv.setXY(a + 1, i / count, 1);
    if (i) faces.push(a - 2, a - 1, a, a, a - 1, a + 1);
  }
  geometry.setAttribute('position', position);
  geometry.setAttribute('direction', tangent);
  geometry.setAttribute('uv', uv);
  geometry.setIndex(faces);
  const uniforms = {
    tint: { value: new Color(TONE.light) }, level: { value: 1 }, clock: { value: 0 },
  };
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms, side: DoubleSide, depthWrite: false, transparent: true, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 direction;
      varying vec2 v;
      void main() {
        v = uv;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vec2 d = (modelViewMatrix * vec4(direction, 0.)).xy;
        p.xy += vec2(-d.y,d.x) / max(length(d), .0001) * uv.y * .022;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float level, clock;
      varying vec2 v;
      void main() {
        float pulse = pow(.5 + .5 * cos(v.x * 12.56637 - clock), 14.);
        float d = abs(v.y);
        float light = .85 * (1. - smoothstep(.055, .17, d)) + .28 * pow(1.-d, 3.);
        gl_FragColor = vec4(tint, light * level * (.68 + pulse));
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  const delta = new Vector3();
  function draw(mood: Mood, t: number, level: number, color: Color) {
    const curve = mood === 'needs-you' ? square : mood === 'idle' || mood === 'listening' ? loop : line;
    uniforms.tint.value.copy(color);
    uniforms.clock.value = t * 4;
    uniforms.level.value = level;
    mesh.visible = level > 0.01;
    if (!mesh.visible) return;
    for (let i = 0; i <= count; i++) curve.getPoint(i / count, path[i]);
    for (let i = 0; i <= count; i++) {
      const p = path[i];
      delta.subVectors(path[min(count, i + 1)], path[max(0, i - 1)]);
      for (let j = 2 * i; j < 2 * i + 2; j++) {
        position.setXYZ(j, p.x, p.y - 0.026, p.z);
        tangent.setXYZ(j, delta.x, delta.y, delta.z);
      }
    }
    position.needsUpdate = tangent.needsUpdate = true;
  }
  return { mesh, draw };
}

export function quorum(): Candidate {
  const root = new Group();
  const flight = new Group();
  root.add(flight);
  const ceramic = finish(TONE.ceramic, 0.29, 0.1, TONE.ceramic, 0);
  const metal = finish(TONE.gilt, 0.255, 0.78);
  const base = finish(TONE.bronze, 0.32, 0.64);
  const glass = finish(TONE.ink, 0.19, 0.32);
  const light = finish(TONE.gilt, 0.27, 0.32, TONE.light);
  const amber = new Color(TONE.amber), mint = new Color(TONE.mint);
  // A five-leaf cap above a smoked observation gallery. Leave a fine bronze
  // reveal between each pair of leaves and pierce the skirt with lift vents.
  const leaves: BufferGeometry[] = [];
  const gilding: BufferGeometry[] = [
    rim(0.097, 0.0034).translate(0, 0.013, 0), rim(0.089, 0.003).translate(0, -0.023, 0),
    spun([[0.045,-0.056],[0.059,-0.051],[0.061,-0.046],[0.061,-0.041]]),
    spun([[0.012,0.056],[0.022,0.057],[0.022,0.061],[0.018,0.064],[0.011,0.064]]),
  ];
  const crown: [number, number][] = [[0.093,0.015],[0.099,0.017],[0.1,0.02],[0.098,0.026],
    [0.089,0.038],[0.074,0.048],[0.052,0.056],[0.022,0.061],[0.017,0.059]];
  for (let i = 0; i < 5; i++) {
    const a = i * turn / 5;
    leaves.push(spun(crown, 10, a - PI / 5 + 0.012, turn / 5 - 0.024));
    gilding.push(new SphereGeometry(0.003, 10, 6).translate(0, 0.033, 0.093).rotateY(a));
  }
  for (let i = 0; i < 24; i++) {
    gilding.push(spun([[0.061,-0.043],[0.076,-0.034],[0.079,-0.03]], 3, i * turn / 24, 0.15));
  }
  const shell = mergeGeometries(leaves);
  const skirt = mergeGeometries([
    spun(crown).scale(0.977, 0.96, 0.977),
    spun([[0,-0.059],[0.047,-0.059],[0.058,-0.051],[0.06,-0.042],[0.086,-0.027],
      [0.09,-0.023],[0.088,-0.019],[0.075,-0.016],[0,-0.016]]),
  ]);
  const window = mergeGeometries([
    spun([[0.079,-0.023],[0.09,-0.02],[0.094,-0.013],[0.095,0.004],[0.093,0.016],[0.084,0.02]]),
    spun([[0.026,-0.003],[0.032,0.002],[0.033,0.008],[0.031,0.015],[0.026,0.019],[0,0.023]])
      .rotateX(PI / 2).translate(0, -0.004, 0.085),
  ]);
  gilding.push(new TorusGeometry(0.032, 0.0032, 8, 36).translate(0, -0.004, 0.096));
  const trim = mergeGeometries(gilding);
  const lamps = mergeGeometries([
    rim(0.047, 0.0045).translate(0,-0.058,0), rim(0.086,0.0016).translate(0,-0.026,0),
    new SphereGeometry(1, 20, 12).scale(0.012,0.005,0.012).translate(0,0.063,0),
    new SphereGeometry(1, 24, 14).scale(0.012,0.019,0.006).translate(0,-0.004,0.108),
  ]);
  const drones = Array.from({ length: 5 }, () => {
    const pod = new Group();
    const lamp = light.clone();
    const eye = glow(TONE.light, 0.105);
    const lift = glow(TONE.light, 0.19);
    eye.position.set(0, -0.004, 0.116);
    lift.position.y = -0.065;
    pod.add(new Mesh(shell, ceramic), new Mesh(skirt, base), new Mesh(window, glass),
      new Mesh(trim, metal), new Mesh(lamps, lamp), eye, lift);
    flight.add(pod);
    return { pod, lamp, eye, lift, start: new Vector3(), tilt: new Vector3(), last: new Vector3(), roll: 0 };
  });
  const thread = filament(drones.map(d => d.pod.position));
  const heart = glow(TONE.light, 0.42);
  const spark = glow(TONE.lightHot, 0.105);
  flight.add(thread.mesh, heart, spark);
  const bell = new Mesh(new TorusGeometry(0.136, 0.003, 6, 64), finish(TONE.amber, 0.32, 0.4, TONE.amber));
  drones[4].pod.add(bell);
  // The five ribs of the listening reflector converge behind the rim.
  const ribs: BufferGeometry[] = [new TorusGeometry(0.072, 0.0026, 6, 48)];
  for (let i = 0; i < 5; i++) {
    const curve = new CatmullRomCurve3([
      new Vector3(0, 0.072, 0), new Vector3(0, 0.163, 0.032),
      new Vector3(0, 0.24, 0.108), new Vector3(0, 0.316, 0.23),
    ]);
    ribs.push(new TubeGeometry(curve, 18, 0.0018, 5).rotateZ(i * turn / 5));
  }
  const dish = new Mesh(mergeGeometries(ribs), finish(TONE.gilt, 0.34, 0.4, TONE.light, 1.25));
  dish.material.transparent = true;
  dish.material.depthWrite = false;
  dish.material.blending = AdditiveBlending;
  dish.position.z = -0.11;
  flight.add(dish);
  const separation = new Vector3();
  const tint = new Color();
  let previous: Mood | undefined;
  let elapsed = 0;
  return {
    root,
    update(f) {
      const still = f.reduced || f.dt <= 0;
      const t = f.reduced ? 0.8 : f.time;
      const w = f.weight, beat = still ? 0 : f.beat;
      const ask = w['needs-you'], sleep = w.unbound, p = f.presence;
      const voice = f.reduced ? w.speaking * 0.55 : f.voice;
      if (previous !== f.mood) {
        elapsed = previous === undefined ? 2 : 0;
        for (let i = 0; i < 5; i++) {
          const d = drones[i], r = d.pod.rotation;
          d.start.copy(d.pod.position);
          d.tilt.set(r.x, r.y, Math.atan2(sin(r.z - d.roll), cos(r.z - d.roll)));
        }
        previous = f.mood;
      }
      elapsed = still ? 2 : elapsed + f.dt;
      const awake = 1 - sleep;
      const sway = f.reduced ? 0 : tanh(f.travel.x);
      flight.visible = p > 0.001;
      flight.scale.setScalar(p);
      flight.position.y = 1.25 - (1 - p) * 0.24 + awake * (0.017 * sin(2 * t) + beat * 0.031);
      flight.rotation.set(-0.44 * f.look.pitch * awake + (f.reduced ? 0 : 0.18 * tanh(f.travel.z) - 0.13 * tanh(f.travel.y)),
        awake * f.look.yaw * 0.72 + (1 - p) * 1.15, -0.27 * sway, 'YXZ');
      tint.setHex(TONE.light).lerp(mint, w.approved);
      ceramic.emissiveIntensity = 0.13 * f.night * awake;
      const spin = ease(min(1, max(0, (elapsed - 0.52) / 0.67))) * turn;
      const aperture = 0.316 + 0.036 * beat + 0.01 * sin(t * 2);
      const listenTurn = 0.05 * sin(t * 1.45);
      dish.visible = w.listening > 0.01 && elapsed > 0.46;
      dish.rotation.z = -listenTurn;
      dish.scale.set(aperture / 0.316, aperture / 0.316, 1 + 0.2 * beat);
      dish.material.opacity = w.listening * 0.75 * ease(min(1, max(0, (elapsed - 0.46) / 0.34)));
      for (let i = 0; i < 5; i++) {
        const d = drones[i], point = d.pod.position;
        d.last.copy(point);
        const k = i - 2, a = i * turn / 5, wave = sin(3 * t + a);
        let bank = 0, yaw = 0, pitch = 0;
        switch (f.mood) {
          case 'idle': {
            const u = a + t * 0.48;
            point.set(0.36 * sin(u), -0.151 * cos(u) + 0.018 * wave, 0.322 * cos(u));
            bank = -0.15 * sin(u);
            yaw = -0.32 * sin(u);
            break;
          }
          case 'listening': {
            const u = a - 2 * turn / 5 + listenTurn;
            point.set(aperture * sin(u), aperture * cos(u), 0.12 + 0.045 * beat);
            bank = -0.42 * sin(u);
            yaw = -0.65 * sin(u);
            pitch = 0.6 * cos(u);
            break;
          }
          case 'thinking': {
            const u = i * 1.97 + 1.55 * t;
            point.set(0.193 * sin(u), k * 0.187 + 0.014 * wave, 0.193 * cos(u));
            bank = 0.34 * cos(u);
            yaw = 0.5 * cos(u);
            break;
          }
          case 'speaking': {
            const note = sin(6.8 * t - 1.95 * i);
            point.set(k * 0.219, 0.065 - 0.029 * k * k + note * (0.084 + voice * 0.13), 0.09 - 0.044 * k * k);
            bank = -k * 0.13 + 0.2 * note * voice;
            yaw = -0.19 * k;
            break;
          }
          case 'needs-you': {
            const u = i * PI / 2 + PI / 4;
            if (i < 4) {
              point.set(0.335 * sin(u), 0.335 * cos(u), -0.14);
              bank = -0.28 * sin(u);
              yaw = -0.3 * sin(u);
            } else {
              point.set(0, 0.022 * sin(4 * t), 0.26 + beat * 0.061 + 0.025 * sin(4 * t));
              pitch = 0.15 * sin(4 * t) + beat * 0.28;
            }
            break;
          }
          case 'approved': {
            const x = k * 0.174, y = 0.18 - Math.abs(k) * 0.161;
            point.set(x * cos(spin) - y * sin(spin), y * cos(spin) + x * sin(spin), 0.04 * cos(a));
            bank = -k * 0.28 + spin;
            break;
          }
          case 'unbound':
            point.set(0.176 * sin(a), -0.326 - 0.062 * cos(a), 0.16 * cos(a));
            pitch = 0.68;
            yaw = -0.54 * sin(a);
            break;
        }
        const u = ease(max(0, min(1, (elapsed - 0.038 * i) / 0.63)));
        const lift = sin(PI * u);
        point.lerp(d.start, 1 - u);
        point.y += lift * (0.075 * cos(a) + 0.036);
        point.z += lift * 0.096 * sin(a);
        d.pod.rotation.set(
          d.tilt.x * (1 - u) + (pitch - 0.52 * f.look.pitch * awake) * u,
          d.tilt.y * (1 - u) + (yaw + 0.28 * f.look.yaw * awake) * u,
          d.tilt.z * (1 - u) + bank * u, 'YXZ',
        );
      }
      // Route around neighbours even when an in-flight change interrupts a gesture.
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < 5; i++) {
          const a = drones[i].pod.position;
          for (let j = i + 1; j < 5; j++) {
            const b = drones[j].pod.position;
            separation.subVectors(a, b);
            const length = separation.length();
            if (length < 0.204) {
              separation.multiplyScalar((0.204 - length) * 0.5 / max(length, 0.0001));
              a.add(separation);
              b.sub(separation);
            }
          }
          a.clampLength(0, i === 4 && ask > 0.1 ? 0.392 : 0.47);
        }
      }
      for (let i = 0; i < 5; i++) {
        const d = drones[i];
        const focus = i === 4 ? ask : 0;
        const speed = (d.pod.position.x - d.last.x) / max(0.001, f.dt);
        d.roll = still ? 0 : d.roll + (-0.43 * tanh(speed) - d.roll) * (1 - Math.exp(-13 * f.dt));
        d.pod.rotation.z += d.roll;
        d.pod.scale.setScalar(1 + focus * 0.24 - 0.07 * sleep);
        const level = (0.05 + 0.95 * awake) * (1 + beat * 0.36 + voice * 0.5 + f.night * 0.22
          + focus * (1 + 0.5 * sin(4 * t)) - (ask - focus) * 0.66);
        d.lamp.emissive.copy(tint).lerp(amber, focus);
        d.lamp.color.setHex(TONE.gilt).lerp(mint, w.approved);
        d.lamp.emissiveIntensity = level * 2.3;
        d.eye.material.color.copy(d.lamp.emissive);
        d.lift.material.color.copy(d.lamp.emissive);
        d.eye.material.opacity = level * 0.85;
        d.lift.material.opacity = level * 0.54;
      }
      bell.visible = ask > 0.1 && elapsed > 0.48;
      bell.scale.setScalar(ask * ease(min(1, max(0, (elapsed - 0.48) / 0.32))) * (0.87 + 0.076 * sin(4 * t)));
      bell.material.emissiveIntensity = 1.1 + 0.8 * sin(4 * t);
      heart.material.color.copy(tint);
      heart.position.z = spark.position.z = -0.11 * w.listening;
      spark.material.opacity = w.idle + w.listening;
      heart.material.opacity = 0.85 * spark.material.opacity + 0.35 * w.approved;
      spark.scale.setScalar(0.117 + 0.032 * sin(t * 2.3) + beat * 0.06);
      thread.draw(f.mood, t, (0.94 + 0.36 * f.night + w.speaking * voice) * awake * p *
        (0.18 + 0.82 * ease(min(1, elapsed / 0.77))), tint);
    },
  };
}
