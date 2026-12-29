import {
  AdditiveBlending, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry,
  SRGBColorSpace, Vector3, type Texture,
} from 'three';
import { approach, clamp, smoothstep } from '../../math';
import type { Audition, Study } from '../auditions/cast';
import type { Projection } from '../portraits/Persona';
import { STEP_EASE } from '../../tokens';
import { filaments } from './Filaments';
import { solstice } from './Solstice';

/**
 * What the Steward is doing. In the product each comes from a real signal;
 * on this page the walk and your own presses are the signal.
 */
export type StewardState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'needs-you' | 'unbound';

/** The word that goes with each state. Colour never carries a state alone. */
export const STATE_WORD: Record<StewardState, string> = {
  idle: '',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  'needs-you': 'Waiting on you',
  unbound: 'Unbound',
};

const POSES = {
  idle: { pitch: 0, tilt: 0, energy: 0, focus: 0, thinking: 0, presence: 1 },
  listening: { pitch: 0.052, tilt: -0.075, energy: 0.55, focus: 0.94, thinking: 0, presence: 1 },
  thinking: { pitch: 0.034, tilt: 0.03, energy: 0.28, focus: 0.2, thinking: 1, presence: 1 },
  speaking: { pitch: -0.024, tilt: -0.018, energy: 0.64, focus: 0.7, thinking: 0, presence: 1 },
  'needs-you': { pitch: 0.026, tilt: -0.035, energy: 0.42, focus: 0.58, thinking: 0, presence: 1 },
  unbound: { pitch: 0.089, tilt: 0, energy: 0, focus: 0, thinking: 0, presence: 0.48 },
} satisfies Record<StewardState, object>;
type Pose = typeof POSES.idle;
const KEYS = Object.keys(POSES.idle) as (keyof Pose)[];

/** A soft round glow, drawn once. Glow is drawn; nothing blooms. */
export function glowTexture(): Texture {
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
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export class Companion {
  readonly group = new Group();
  /** Where it is now, in the world. */
  readonly position = new Vector3();
  /** A point just above its head, in the world, for a label. */
  readonly labelAnchor = new Vector3();
  /** The centre of its chest, in the world: where its agents gather. */
  readonly heart = new Vector3();
  /** Which way it faces, radians about y. */
  yaw = 0;
  scale = 1;

  private state: StewardState = 'idle';
  private readonly pose: Pose = { ...POSES.idle };
  private night = 0;
  private ghost = 0;
  private elapsed = 0;
  private response = 0;
  private readonly drag = new Vector3();
  private reduced = false;

  private readonly goal = new Vector3();
  private goalScale = 1;
  private ground = 0;
  private readonly gaze = new Vector3(0, 1.5, 100);
  private readonly velocity = new Vector3();
  private headYaw = 0;
  private headPitch = 0;

  private readonly lean = new Group();
  private readonly turn = new Group();
  private readonly figure?: ReturnType<typeof solstice>;
  private readonly tails?: ReturnType<typeof filaments>;
  readonly loaded: Promise<void>;
  private readonly pool: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly shade: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly v = new Vector3();

  private readonly study?: Audition;
  private readonly projection?: Projection;

  constructor(glow: Texture, private readonly viewer: Vector3, study?: Study) {
    if (study) {
      this.loaded = Promise.resolve();
      this.turn.add(study.root);
      if ('relay' in study) {
        this.projection = study;
        // Put the eyes on the same sight line as the standing Steward.
        study.root.scale.setScalar(1.29);
        study.root.position.y = 1.53 - 1.645 * study.root.scale.y;
      } else {
        this.study = study;
        study.root.scale.setScalar(0.94);
        study.pose(0.4, 0);
      }
    } else {
      const aurelio = new Group();
      aurelio.name = 'Aurelio';
      this.figure = solstice();
      this.tails = filaments();
      aurelio.add(this.figure.root, this.tails.root);
      this.turn.add(aurelio);
      this.loaded = this.figure.loaded;
    }
    this.lean.add(this.turn);

    this.shade = new Mesh(new PlaneGeometry(0.95, 0.95), new MeshBasicMaterial({
      map: glow, color: 0x000000, depthWrite: false, transparent: true,
    }));
    this.pool = new Mesh(new PlaneGeometry(1.7, 1.7), new MeshBasicMaterial({
      map: glow, color: 0xffb35c, blending: AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.shade.rotation.x = this.pool.rotation.x = -Math.PI / 2;
    this.shade.renderOrder = this.pool.renderOrder = 1;

    if (this.projection) this.group.add(this.lean);
    else this.group.add(this.lean, this.shade, this.pool);

    this.snap();
  }

  /** Where it should be, and how big. It gets there on its own; it does not jump. */
  setGoal(x: number, y: number, z: number, scale: number, ground: number): void {
    this.goal.set(x, y, z);
    this.goalScale = scale;
    this.ground = ground;
  }

  /** What it looks at. */
  setGaze(point: Vector3): void {
    this.gaze.copy(point);
  }

  setState(state: StewardState): void {
    // A rapid sequence of state changes shares one gesture.
    if (!this.reduced && this.response === 0 && this.state !== state && state !== 'idle' && state !== 'unbound') {
      this.response = 1;
    }
    this.state = state;
    if (this.reduced) Object.assign(this.pose, POSES[state]);
  }

  getState(): StewardState {
    return this.state;
  }

  /** 0 by day, 1 by night. */
  setNight(amount: number): void {
    this.night = amount;
  }

  /** 1 in the glasses: nothing of it is mass, so all of it stays. */
  setGhost(amount: number): void {
    this.ghost = amount;
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  /** Puts it where it should be, at once. */
  snap(): void {
    this.response = 0;
    if (this.reduced) this.elapsed = 0;
    if (this.projection) {
      this.project(this.projection, 0, true);
      return;
    }
    this.position.copy(this.goal);
    this.scale = this.goalScale;
    this.velocity.set(0, 0, 0);
    Object.assign(this.pose, POSES[this.state]);
    this.aim(1);
    this.apply(0);
  }

  /** Advances it. Returns true while anything is still changing. */
  update(dt: number, time: number): boolean {
    if (this.projection) {
      this.project(this.projection, dt, this.reduced);
      return !this.reduced;
    }
    let moving = false;

    // Follow.
    if (this.reduced) {
      this.position.copy(this.goal);
      this.scale = this.goalScale;
      this.velocity.set(0, 0, 0);
    } else {
      const k = approach(dt, 0.16);
      this.v.copy(this.goal).sub(this.position);
      if (this.v.lengthSq() > 1e-7) {
        this.v.multiplyScalar(k);
        this.position.add(this.v);
        this.velocity.lerp(this.v.divideScalar(Math.max(dt, 1e-4)), approach(dt, 0.08));
        moving = true;
      } else {
        this.position.copy(this.goal);
        if (this.velocity.lengthSq() > 1e-5) {
          this.velocity.multiplyScalar(1 - approach(dt, 0.1));
          moving = true;
        } else {
          this.velocity.set(0, 0, 0);
        }
      }
      const ds = this.goalScale - this.scale;
      if (Math.abs(ds) > 0.0005) {
        this.scale += ds * k;
        moving = true;
      } else {
        this.scale = this.goalScale;
      }
    }

    // Its state.
    const target = POSES[this.state];
    const rate = this.reduced ? 1 : approach(dt, STEP_EASE / 4);
    for (const key of KEYS) {
      const delta = target[key] - this.pose[key];
      if (Math.abs(delta) > 0.0005) {
        this.pose[key] += delta * rate;
        moving = true;
      } else {
        this.pose[key] = target[key];
      }
    }
    if (!this.reduced) this.elapsed += dt;
    // A stand-in for the level of a real voice.
    let voice = 0;
    if (this.state === 'speaking' && !this.reduced) {
      voice = 0.5 + 0.3 * Math.sin(time * 9.1) + 0.2 * Math.sin(time * 23.7 + 1.3);
      voice *= 0.5 + 0.5 * Math.sin(time * 2.3);
      moving = true;
    }

    moving = this.aim(this.reduced ? 1 : approach(dt, 0.14)) || moving;
    if (this.response > 0) {
      this.response = this.reduced ? 0 : Math.max(0, this.response - dt / 1.05);
      moving = true;
    }
    this.apply(voice);
    if (this.study && !this.reduced) {
      this.study.pose(time, Math.sin(Math.PI * this.response) ** 2);
      return true;
    }
    return moving || !this.reduced;
  }

  /** A portrait has a fixed mark and facing. Only the light crosses the room. */
  private project(guide: Projection, dt: number, snap: boolean) {
    const { relay } = guide;
    if (snap) relay.snap(this.goal, this.goalScale);
    else relay.advance(dt, this.goal, this.goalScale);
    this.position.copy(relay.position);
    this.scale = relay.size;
    this.lean.position.copy(this.position);
    this.lean.scale.setScalar(this.scale);

    const dx = this.gaze.x - this.position.x;
    const dz = this.gaze.z - this.position.z;
    const facing = Math.atan2(dx, dz);
    if (snap || relay.presence === 0) this.yaw = facing;
    this.turn.rotation.y = this.yaw;
    const delta = facing - this.yaw;
    const tracking = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -0.24, 0.24);
    const dy = this.gaze.y - this.position.y - 1.53 * this.scale;
    const pitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.13, 0.13);
    const intent =
      this.state === 'listening'
        ? 'listen'
        : this.state === 'speaking'
          ? 'call'
          : this.state === 'thinking'
            ? 'brief'
            : 'rest';
    guide.pose(intent, dt, relay.presence, snap, tracking, pitch);

    // Keep orbiting agents anchored at the travelling light, below the face.
    guide.root.localToWorld(this.heart.set(0, 1.28, 0));
    this.labelAnchor.set(0, 1.92 * this.scale, 0).add(this.position);
  }

  // The tour approaches from many directions. Keep the illustrated relief in
  // its frontal viewing cone and let the eyes and head turn to the active room.
  private aim(k: number): boolean {
    const dx = this.gaze.x - this.position.x;
    const dz = this.gaze.z - this.position.z;
    const target = Math.atan2(dx, dz);
    const facing = this.study ? target : Math.atan2(this.viewer.x - this.position.x, this.viewer.z - this.position.z);
    const delta = target - facing;
    const turn = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -1, 1);
    const pitch = -Math.atan2(this.gaze.y - this.position.y - 1.62 * this.scale, Math.hypot(dx, dz));
    this.yaw = facing;
    const dy = turn - this.headYaw;
    const dp = clamp(pitch, -0.13, 0.14) - this.headPitch;
    this.headYaw += dy * k;
    this.headPitch += dp * k;
    return Math.abs(dy) > 0.002 || Math.abs(dp) > 0.002;
  }

  private apply(voice: number): void {
    const { pose, elapsed: t } = this;
    const night = Math.max(this.night, this.ghost);
    const beat = Math.sin(Math.PI * this.response) ** 2;
    const hover = 0.011 * Math.sin(1.72 * t) + 0.004 * Math.sin(0.79 * t);
    this.lean.position.copy(this.position);
    this.lean.position.y += (0.018 * beat + hover + 0.006 * voice) * this.scale;
    this.lean.scale.setScalar(this.scale);
    this.lean.rotation.set(clamp(this.velocity.z * 0.024, -0.06, 0.06), 0, clamp(-this.velocity.x * 0.024, -0.06, 0.06));
    this.turn.rotation.y = this.yaw;

    if (this.figure && this.tails) {
      const cos = Math.cos(this.yaw);
      const sin = Math.sin(this.yaw);
      this.drag.set(this.velocity.x * cos - this.velocity.z * sin, 0, this.velocity.x * sin + this.velocity.z * cos)
        .multiplyScalar(-0.124).clampLength(0, 0.38);
      this.tails.update(t, this.drag, night, pose.presence, this.reduced);

      const { head, uniforms } = this.figure;
      const breath = Math.sin(1.83 * t);
      head.rotation.set(
        0.125 * beat + pose.pitch + this.headPitch * 0.54 + 0.015 * breath + voice * 0.04,
        this.headYaw * 0.145 + 0.025 * Math.sin(t * 0.87),
        pose.tilt + 0.018 * Math.sin(t * 1.15),
      );
      const cycle = t % 9.2;
      const blink = (at: number) => 1 - smoothstep(0.018, 0.119, Math.abs(cycle - at));
      uniforms.blink.value = Math.max(blink(2.05), blink(5.92), blink(8.68));
      uniforms.glance.value = 0.88 * this.headYaw + 0.12 * Math.sin(1.35 * t);
      uniforms.attention.value = pose.focus + 0.4 * beat;
      uniforms.seconds.value = t;
      uniforms.night.value = night;
      uniforms.radiance.value = pose.energy + 0.42 * beat + 0.32 * voice;
      uniforms.presence.value = pose.presence;
      uniforms.thinking.value = pose.thinking;
    }

    this.turn.localToWorld(this.heart.set(0, 1.245, 0.083));
    this.shade.position.set(this.position.x, this.ground + 0.01, this.position.z);
    this.shade.scale.setScalar(this.scale);
    this.shade.material.opacity = pose.presence * 0.5 * (1 - night);
    this.pool.position.set(this.position.x, this.ground + 0.012, this.position.z);
    this.pool.scale.setScalar(this.scale);
    this.pool.material.opacity = pose.presence * (0.19 + 0.45 * night);
    this.labelAnchor.set(0, 1.92 * this.scale, 0).add(this.lean.position);
  }
}
