import {
  AdditiveBlending,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
} from 'three';
import { Follow, Spring, TONE, glow, glowTexture, type Candidate } from './kit';

/**
 * Ember: a small star with a soul.
 *
 * Three things make it: a soft body of gold light that can lean, swell and gather to a flame;
 * two dark eyes that give it a gaze; and the glint, the four-pointed flare a bright star throws
 * in a lens, which is its silhouette across a hall. Each state reshapes the glint.
 *
 * Light that only adds vanishes on sunlit stone, so the body and the glint also cover a little
 * of what is behind them by day (premultiplied blending: colour adds, alpha hides).
 */

const HEART = 1.25;
const RADIUS = 0.15;
const QUARTER = Math.PI / 2;

const bodyVertex = /* glsl */ `
uniform float time;
uniform float tip;
uniform float wobble;
uniform vec2 drag;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
void main() {
  vec3 p = position;
  float up = max(p.y, 0.0);
  // Gather the top into a flame and let it lick from side to side.
  p.y += tip * up * up * up * 1.15;
  p.xz *= 1.0 - 0.34 * tip * up * up;
  p.x += tip * up * up * 0.16 * sin(time * 2.3 + p.y * 3.0);
  p += normal * wobble * sin(p.y * 5.0 + time * 2.1) * sin(p.x * 4.0 - time * 1.7 + p.z * 3.0);
  // What is below the heart trails behind when it moves.
  float low = max(-p.y, 0.0);
  p.xz += drag * (0.25 + low * low);
  vHeight = position.y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const bodyFragment = /* glsl */ `
uniform vec3 hot;
uniform vec3 tint;
uniform vec3 deep;
uniform float level;
uniform float cover;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
void main() {
  float facing = clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
  float rim = 1.0 - facing;
  // White-hot heart, gold body, a deeper edge so the shape holds against a pale wall.
  float heart = pow(facing, 5.0) * smoothstep(-0.9, 0.5, vHeight);
  vec3 colour = mix(tint, hot, 0.06 + 0.86 * heart);
  colour = mix(colour, mix(tint, deep, 0.7), pow(rim, 1.2) * 0.9);
  colour *= level * (0.78 + 0.22 * smoothstep(-1.0, 0.6, vHeight));
  float alpha = cover * (0.62 + 0.38 * pow(facing, 0.5));
  gl_FragColor = vec4(colour * (0.55 + 0.45 * facing), alpha);
  #include <colorspace_fragment>
}`;

/** The glint, the rings and the ripples are one sheet of light that always faces you. */
const auraVertex = /* glsl */ `
uniform float size;
varying vec2 vPoint;
void main() {
  vPoint = position.xy * size;
  vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  centre.xy += position.xy * size * length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * centre;
}`;

const auraFragment = /* glsl */ `
uniform float time;
uniform vec3 tint;
uniform vec3 ringTint;
uniform vec3 arms;      // half lengths: upright, level, diagonal
uniform float width;
uniform float turn;
uniform float level;
uniform float cover;
uniform float halo;
uniform vec3 ring;      // radius, strength, how far it opens at top and bottom
uniform float chase;    // three lights running round: thinking
uniform vec2 ripple;    // strength, phase: speaking
varying vec2 vPoint;

float arm(float along, float across, float len) {
  float t = max(0.0, 1.0 - abs(along) / max(len, 0.001));
  float w = width * (0.18 + 0.82 * t * t);
  return pow(t, 1.5) * exp(-across * across / (w * w));
}
void main() {
  float c = cos(turn), s = sin(turn);
  vec2 p = vec2(c * vPoint.x + s * vPoint.y, -s * vPoint.x + c * vPoint.y);
  vec2 d = vec2(p.x + p.y, p.y - p.x) * 0.7071;
  float r = length(vPoint);

  float star = arm(p.y, p.x, arms.x) + arm(p.x, p.y, arms.y) + arm(d.y, d.x, arms.z) + arm(d.x, d.y, arms.z);
  float glowing = halo * exp(-r * r / 0.035);

  float sides = smoothstep(0.35, 0.7, abs(vPoint.x) / max(r, 0.001));
  float band = exp(-pow((r - ring.x) / 0.011, 2.0)) * ring.y * mix(1.0, sides, ring.z);
  float waves = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = fract(ripple.y + float(i) / 3.0);
    waves += exp(-pow((r - (0.19 + 0.42 * f)) / 0.012, 2.0)) * (1.0 - f) * (1.0 - f);
  }
  waves *= ripple.x;
  float runners = 0.0;
  for (int i = 0; i < 3; i++) {
    float a = time * 3.1 - float(i) * 0.55;
    vec2 q = vPoint - 0.275 * vec2(cos(a), sin(a));
    runners += exp(-dot(q, q) / (0.00042 * (1.0 - 0.27 * float(i)))) * (1.0 - 0.3 * float(i));
  }
  runners *= chase;

  float lines = band + waves + runners;
  vec3 colour = tint * level * (star * 1.5 + glowing) + ringTint * level * lines;
  float alpha = cover * clamp(star + lines * 0.8, 0.0, 1.0);
  gl_FragColor = vec4(colour, alpha);
  #include <colorspace_fragment>
}`;

const eyeFragment = /* glsl */ `
uniform vec3 ink;
uniform vec3 hot;
uniform float open;
uniform float smile;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float lid = max(open, 0.13);
  float oval = length(vec2(p.x / 0.64, p.y / (0.94 * lid)));
  float shape = 1.0 - smoothstep(0.86, 1.0, oval);
  // A happy eye is the top of the oval: cut the rest away with a second one from below.
  float under = length(vec2(p.x / 0.74, (p.y + 0.5) / 0.86));
  shape *= mix(1.0, smoothstep(0.92, 1.02, under), smile);
  float spark = 1.0 - smoothstep(0.1, 0.2, length(p - vec2(-0.2, 0.4 * lid)));
  spark *= smoothstep(0.35, 0.8, open) * (1.0 - smile);
  gl_FragColor = vec4(mix(ink, hot, spark), shape);
  #include <colorspace_fragment>
}`;

const plainVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export function ember(): Candidate {
  const root = new Group();
  const float = new Group();
  root.add(float);

  const gold = new Color(TONE.light);
  const mint = new Color(TONE.mint);
  const amber = new Color(TONE.amber);

  const body = new Mesh(
    new SphereGeometry(1, 48, 32),
    new ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        tip: { value: 0.5 },
        wobble: { value: 0.03 },
        drag: { value: [0, 0] },
        hot: { value: new Color(TONE.lightHot) },
        tint: { value: gold.clone() },
        deep: { value: new Color(TONE.felt) },
        level: { value: 1 },
        cover: { value: 0.9 },
      },
      vertexShader: bodyVertex,
      fragmentShader: bodyFragment,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    }),
  );
  body.renderOrder = 3;

  const aura = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: {
        size: { value: 0.72 },
        time: { value: 0 },
        tint: { value: gold.clone() },
        ringTint: { value: gold.clone() },
        arms: { value: [0.4, 0.24, 0] },
        width: { value: 0.03 },
        turn: { value: 0 },
        level: { value: 1 },
        cover: { value: 0.7 },
        halo: { value: 0.5 },
        ring: { value: [0.3, 0, 0] },
        chase: { value: 0 },
        ripple: { value: [0, 0] },
      },
      vertexShader: auraVertex,
      fragmentShader: auraFragment,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    }),
  );
  aura.frustumCulled = false;
  aura.renderOrder = 2;

  const face = new Group();
  const eyeMaterial = new ShaderMaterial({
    uniforms: {
      ink: { value: new Color(TONE.graphite) },
      hot: { value: new Color(TONE.lightHot) },
      open: { value: 1 },
      smile: { value: 0 },
    },
    vertexShader: plainVertex,
    fragmentShader: eyeFragment,
    transparent: true,
    depthWrite: false,
  });
  const eyes = [-1, 1].map((side) => {
    const eye = new Mesh(new PlaneGeometry(0.062, 0.088), eyeMaterial);
    const spread = 0.36;
    eye.position.set(Math.sin(side * spread) * RADIUS * 0.97, 0.012, Math.cos(side * spread) * RADIUS * 0.97);
    eye.rotation.y = side * spread;
    eye.renderOrder = 4;
    face.add(eye);
    return eye;
  });

  const bloom = glow(TONE.light, 0.8, 0.3);
  bloom.renderOrder = 1;
  float.add(aura, body, face, bloom);

  const pool = new Mesh(
    new PlaneGeometry(1.5, 1.5),
    new MeshBasicMaterial({
      map: glowTexture(),
      color: TONE.light,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.012;
  root.add(pool);

  const lift = new Follow(HEART, 0.14);
  const squash = new Spring(0, 150, 9);
  const dragX = new Spring(0, 60, 9);
  const dragZ = new Spring(0, 60, 9);
  const gazeYaw = new Follow(0, 0.1);
  const gazePitch = new Follow(0, 0.1);
  const tint = new Color();
  const ringTint = new Color();
  let turn = 0;
  let lastY = HEART;

  return {
    root,
    update(frame) {
      const { weight: w, time: t, dt, beat, voice, night } = frame;
      const alive = frame.reduced ? 0 : 1;
      const awake = 1 - w.unbound;
      // Two quick beats, then a rest: the pulse of something waiting on you.
      const beatT = (t * 0.85) % 1;
      const heart = Math.exp(-((beatT - 0.12) ** 2) / 0.004) + 0.7 * Math.exp(-((beatT - 0.36) ** 2) / 0.005);
      const waiting = w['needs-you'] * alive * heart;
      const arrive = Math.min(1, frame.presence);
      const formed = arrive * arrive * (3 - 2 * arrive);

      // Where it floats.
      const height = lift.to(
        HEART +
          0.05 * w['needs-you'] +
          0.03 * w.approved -
          0.3 * w.unbound +
          alive * awake * (0.02 * Math.sin(1.7 * t) + 0.007 * Math.sin(0.8 * t)) +
          0.02 * waiting +
          0.07 * beat * w.approved,
        dt,
      );
      const bounce = squash.to(dt > 0 ? clamp((height - lastY) / dt, -1, 1) * 0.35 : 0, dt);
      lastY = height;
      float.position.set(0, height, 0.06 * w.listening + 0.13 * w['needs-you']);
      float.rotation.z = -0.1 * dragX.to(frame.travel.x, dt);

      // Its body.
      const swell =
        1 + 0.16 * w.listening - 0.1 * w.thinking + 0.1 * voice + 0.07 * waiting + 0.16 * beat - 0.42 * w.unbound;
      const size = RADIUS * swell * (0.25 + 0.75 * formed);
      body.scale.set(size * (1 - 0.5 * bounce), size * (1 + bounce), size * (1 - 0.5 * bounce));
      const u = body.material.uniforms;
      u.time.value = t * alive;
      u.tip.value =
        0.5 * w.idle + 0.14 * w.listening + 0.82 * w.thinking + (0.42 + 0.5 * voice) * w.speaking +
        0.62 * w['needs-you'] + 0.3 * w.approved + 0.05 * w.unbound;
      u.wobble.value = 0.03 + 0.03 * voice;
      u.drag.value[0] = -0.5 * dragX.value;
      u.drag.value[1] = -0.5 * dragZ.to(frame.travel.z, dt);
      const energy = (0.42 + 0.58 * awake) * (1 + 0.2 * voice + 0.25 * beat + 0.16 * waiting);
      tint.copy(gold).lerp(mint, w.approved);
      u.tint.value.copy(tint);
      u.level.value = energy;
      u.cover.value = (0.92 - 0.4 * night) * formed;

      // Its eyes.
      const yaw = gazeYaw.to(frame.look.yaw * 0.85 + 0.34 * w.thinking, dt);
      const pitch = gazePitch.to(frame.look.pitch * 0.8 - 0.3 * w.thinking - 0.1 * w.listening, dt);
      face.rotation.set(pitch, yaw, 0);
      face.scale.setScalar(swell * (1 + 0.5 * bounce) * formed);
      const cycle = t % 5.4;
      const blink = alive * Math.max(Math.exp(-((cycle - 2.1) ** 2) / 0.004), Math.exp(-((cycle - 4.7) ** 2) / 0.004));
      const wide = 1 + 0.2 * w.listening + 0.14 * w['needs-you'] - 0.24 * w.thinking;
      eyeMaterial.uniforms.open.value = Math.max(0, (1 - blink) * (1 - 0.96 * w.unbound) * (1 - 0.3 * w.thinking));
      eyeMaterial.uniforms.smile.value = Math.max(w.approved, 0.55 * w.speaking * voice);
      for (const eye of eyes) eye.scale.set(wide * (1 + 0.25 * w.approved + 0.2 * w.unbound), wide, 1);

      // The glint.
      const a = aura.material.uniforms;
      turn += dt * alive * (0.9 * w.thinking + 5.2 * beat * w.approved);
      const rest = Math.round(turn / QUARTER) * QUARTER;
      turn += (rest - turn) * (1 - w.thinking) * (1 - w.approved) * (dt > 0 ? 1 - Math.pow(0.5, dt / 0.18) : 1);
      const breath = alive * 0.025 * Math.sin(1.3 * t);
      const flare = 1 + 1.4 * Math.sin(Math.PI * arrive);
      a.arms.value[0] =
        flare *
        ((0.4 + breath) * w.idle + 0.15 * w.listening + 0.27 * w.thinking + (0.26 + 0.24 * voice) * w.speaking +
          (0.44 + 0.1 * waiting) * w['needs-you'] + 0.5 * w.approved + 0.04 * w.unbound);
      a.arms.value[1] =
        flare *
        ((0.23 + breath) * w.idle + 0.36 * w.listening + 0.27 * w.thinking + (0.2 + 0.16 * voice) * w.speaking +
          0.2 * w['needs-you'] + 0.5 * w.approved + 0.1 * w.unbound);
      a.arms.value[2] = 0.34 * w.approved + 0.12 * w.thinking;
      a.width.value = 0.027 + 0.01 * voice + 0.012 * w.approved;
      a.turn.value = turn;
      a.time.value = t * alive;
      a.level.value = energy * arrive;
      a.cover.value = (0.75 - 0.45 * night) * arrive;
      a.halo.value = 0.16 + 0.3 * night;
      a.tint.value.copy(tint);
      ringTint.copy(gold).lerp(amber, w['needs-you']).lerp(mint, w.approved);
      a.ringTint.value.copy(ringTint);
      a.ring.value[0] = 0.29 + 0.05 * waiting + 0.2 * beat * w.approved;
      a.ring.value[1] = 0.85 * w.listening + (0.55 + 0.45 * waiting) * w['needs-you'] + w.approved * (1 - beat * 0.5);
      a.ring.value[2] = w.listening;
      a.chase.value = w.thinking;
      a.ripple.value[0] = w.speaking * (0.3 + 0.7 * voice);
      a.ripple.value[1] = t * 0.8 * alive;

      bloom.material.color.copy(tint);
      bloom.material.opacity = (0.1 + 0.34 * night) * energy * arrive;
      bloom.scale.setScalar(0.8 * swell);
      pool.material.color.copy(tint);
      pool.material.opacity = (0.08 + 0.42 * night) * energy * arrive;
    },
  };
}

function clamp(x: number, a: number, b: number) {
  return Math.min(Math.max(x, a), b);
}
