import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  FrontSide,
  Group,
  MeshStandardMaterial,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Side,
  type Texture,
} from 'three';

/**
 * Steward studies, Vol. 03: the non-human round.
 *
 * Every candidate is a small procedural character that answers one question: what does the
 * Steward look like when it is not a person? Each lives in its own file, exports one factory
 * and is driven only through `Frame`, so the studio and the hall can show any of them.
 *
 * Conventions
 * - Metres. The origin is the floor directly under the character. +Y is up. It faces +Z.
 * - It must stay inside a cylinder 0.6 m in radius and 1.85 m tall. A hovering character keeps
 *   its heart near y = 1.25, which is where its agents orbit and where a person's eyes meet it.
 * - Glow is drawn with additive sprites and shaders. Nothing blooms in post.
 * - A state is never colour alone. Each mood needs its own shape or motion.
 */

export type Mood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'needs-you' | 'approved' | 'unbound';

export const MOODS: readonly Mood[] = ['idle', 'listening', 'thinking', 'speaking', 'needs-you', 'approved', 'unbound'];

export interface Frame {
  /** Seconds since the character was made. Monotonic. */
  time: number;
  /** Seconds since the previous frame. 0 on a snapped pose. */
  dt: number;
  /** The mood it is in or moving to. */
  mood: Mood;
  /** How much of each mood is showing. Eased, and the seven values sum to 1. */
  weight: Record<Mood, number>;
  /** One gesture per change of mood: rises 0 → 1 → 0 over about a second. */
  beat: number;
  /** The level of the voice, 0 to 1. Only above 0 while speaking. */
  voice: number;
  /** 0 by day, 1 by night. By day it must read against pale stone, by night as light. */
  night: number;
  /** Where the thing it attends to is, relative to straight ahead. Radians, within ±0.7 and ±0.4.
   * Positive yaw is toward +X. Positive pitch is down. */
  look: { yaw: number; pitch: number };
  /** Its own velocity in its own frame, metres per second. Lean into it, trail behind it. */
  travel: { x: number; y: number; z: number };
  /** 0 not there, 1 fully arrived. How it appears and leaves is part of the design. */
  presence: number;
  /** Reduced motion: hold a clear still pose for the mood. No idle drift. */
  reduced: boolean;
}

export interface Candidate {
  root: Group;
  update(frame: Frame): void;
}

/** Sirium's materials. Cite a role; keep new colours out of the character files. */
export const TONE = {
  /** The Steward's shell: warm unglazed ceramic. */
  ceramic: 0xe2d6c4,
  ceramicShade: 0xb9a78f,
  travertine: 0xd3b999,
  concrete: 0x9c8977,
  brass: 0xb08d57,
  gilt: 0xe2b566,
  bronze: 0x7a4a26,
  walnut: 0x5a3a26,
  felt: 0x864529,
  graphite: 0x1b1a18,
  /** Dark glass for a visor or lens. Never pure black. */
  ink: 0x14161c,
  /** Its own light: champagne gold. */
  light: 0xffcf8a,
  lightHot: 0xfff1d6,
  /** Mint confirms. Use it for approval and for the working core, not as decoration. */
  mint: 0x7df5c4,
  /** Amber waits on you. */
  amber: 0xf2be62,
  /** The cool counter-light of the night aurora. */
  violet: 0x6a5a9a,
} as const;

export const finish = (color: number, roughness: number, metalness = 0, emissive = 0x000000, emissiveIntensity = 1) =>
  new MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

let soft: Texture | undefined;

/** One soft round falloff, shared by every glow. */
export function glowTexture(): Texture {
  if (soft) return soft;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.16, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.14)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  soft = new CanvasTexture(canvas);
  soft.colorSpace = SRGBColorSpace;
  return soft;
}

/** An additive halo that always faces the viewer. Scale it for size, set material.opacity for level. */
export function glow(color: number, size: number, opacity = 1): Sprite {
  const sprite = new Sprite(
    new SpriteMaterial({
      map: glowTexture(),
      color,
      opacity,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  sprite.scale.setScalar(size);
  return sprite;
}

/**
 * Light with an edge: brightest where the surface turns away from you. Use it for a shell of
 * energy, a projected body or a rim on glass. `level` is the overall brightness, `core` how much
 * of the face-on surface also glows, `power` how tight the rim is.
 */
export function rimLight(color: number, { level = 1, core = 0.12, power = 2.4, side = FrontSide as Side } = {}) {
  return new ShaderMaterial({
    uniforms: {
      tint: { value: new Color(color) },
      level: { value: level },
      core: { value: core },
      power: { value: power },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-p.xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float level;
      uniform float core;
      uniform float power;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float rim = pow(1.0 - facing, power);
        gl_FragColor = vec4(tint * level * (core + rim), 1.0);
        #include <colorspace_fragment>
      }`,
    blending: AdditiveBlending,
    depthWrite: false,
    transparent: true,
    side,
  });
}

const HALF_LIFE = 0.11;
const GESTURE = 1.05;

/** Eases between moods and times the one gesture that marks each change. */
export class Moods {
  mood: Mood = 'idle';
  readonly weight = Object.fromEntries(MOODS.map((m) => [m, m === 'idle' ? 1 : 0])) as Record<Mood, number>;
  private gesture = 0;

  set(mood: Mood, gesture = true): void {
    if (mood === this.mood) return;
    this.mood = mood;
    if (gesture && mood !== 'idle' && mood !== 'unbound') this.gesture = 1;
  }

  /** Play the gesture again without changing mood: a greeting. */
  nudge(): void {
    this.gesture = 1;
  }

  /** Jump to the settled pose. */
  snap(): void {
    for (const m of MOODS) this.weight[m] = m === this.mood ? 1 : 0;
    this.gesture = 0;
  }

  step(dt: number): void {
    const k = 1 - Math.pow(0.5, dt / HALF_LIFE);
    let sum = 0;
    for (const m of MOODS) {
      this.weight[m] += ((m === this.mood ? 1 : 0) - this.weight[m]) * k;
      sum += this.weight[m];
    }
    for (const m of MOODS) this.weight[m] /= sum;
    this.gesture = Math.max(0, this.gesture - dt / GESTURE);
  }

  get beat(): number {
    return Math.sin(Math.PI * this.gesture) ** 2;
  }
}

/** A stand-in for the level of a real voice: syllables inside phrases. */
export function voiceLevel(time: number): number {
  const syllable = 0.5 + 0.3 * Math.sin(time * 9.1) + 0.2 * Math.sin(time * 23.7 + 1.3);
  return Math.max(0, syllable * (0.5 + 0.5 * Math.sin(time * 2.3)));
}

/** A critically damped follower, for anything that should arrive without overshoot. */
export class Follow {
  value: number;
  constructor(initial = 0, private readonly halfLife = 0.12) {
    this.value = initial;
  }
  to(target: number, dt: number): number {
    this.value += (target - this.value) * (dt <= 0 ? 1 : 1 - Math.pow(0.5, dt / this.halfLife));
    return this.value;
  }
}

/** A sprung follower, for anything that should overshoot and settle: ears, antennae, squash. */
export class Spring {
  value: number;
  velocity = 0;
  constructor(initial = 0, private readonly stiffness = 120, private readonly damping = 12) {
    this.value = initial;
  }
  to(target: number, dt: number): number {
    if (dt <= 0) {
      this.value = target;
      this.velocity = 0;
      return target;
    }
    // Two half steps keep it stable at a low frame rate.
    for (let i = 0; i < 2; i++) {
      const h = Math.min(dt, 1 / 30) / 2;
      this.velocity += (this.stiffness * (target - this.value) - this.damping * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}
