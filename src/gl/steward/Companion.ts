import { AdditiveBlending, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Texture } from 'three';
import { approach, clamp, smoothstep } from '../../math';
import type { Audition, Study } from '../auditions/cast';
import { aureole } from '../candidates/Aureole';
import { Moods, voiceLevel, type Candidate, type Frame, type Mood } from '../candidates/kit';
import type { Understudy } from '../candidates/roster';
import type { Projection } from '../portraits/Persona';

/** The walk and the visitor's decisions supply all seven moods. */
export type StewardState = Mood;

export const STATE_WORD: Record<StewardState, string> = {
  idle: '',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  'needs-you': 'Waiting on you',
  approved: 'Approved',
  unbound: 'Unbound',
};

/** In local metres, measured from Aureole's pool on the floor. */
export const HEART = 1.25;

export class Companion {
  readonly group = new Group();
  readonly position = new Vector3();
  readonly labelAnchor = new Vector3();
  /** Centre of the figure, in the world, where the agents gather. */
  readonly heart = new Vector3();
  yaw = 0;
  scale = 1;

  private readonly figure?: Candidate;
  private readonly moods = new Moods();
  private readonly frame: Frame = {
    mood: 'idle', weight: this.moods.weight, beat: 0, time: 0, dt: 0, voice: 0,
    night: 0, look: { yaw: 0, pitch: 0 }, travel: { x: 0, y: 0, z: 0 },
    presence: 0, reduced: false,
  };
  private night = 0;
  private ghost = 0;
  private stroke = 0;
  private withdrawing = false;

  private readonly goal = new Vector3();
  private goalScale = 1;
  private readonly gaze = new Vector3(0, 1.5, 100);
  private readonly velocity = new Vector3();
  private readonly v = new Vector3();

  // The three review galleries are loaded only by the development and studio entries.
  private readonly study?: Audition;
  private readonly projection?: Projection;
  private readonly understudy?: Understudy;
  private readonly shade?: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly pool?: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor(glow: Texture, private readonly viewer: Vector3, study?: Study | Understudy) {
    if (!study) {
      this.figure = aureole();
      this.group.add(this.figure.root);
      return;
    }
    this.group.add(study.root);
    if ('relay' in study) {
      this.projection = study;
      study.root.scale.setScalar(1.29);
      study.root.position.y = 1.53 - 1.645 * study.root.scale.y;
    } else if ('drive' in study) {
      this.understudy = study;
    } else {
      // Only the first six studies lack their own floor light.
      this.study = study;
      study.root.scale.setScalar(0.94);
      this.shade = new Mesh(new PlaneGeometry(0.95, 0.95), new MeshBasicMaterial({
        map: glow, color: 0x000000, depthWrite: false, transparent: true,
      }));
      this.pool = new Mesh(new PlaneGeometry(1.7, 1.7), new MeshBasicMaterial({
        map: glow, color: 0xffb35c, blending: AdditiveBlending, depthWrite: false, transparent: true,
      }));
      this.shade.rotation.x = this.pool.rotation.x = -Math.PI / 2;
      this.shade.position.y = 0.01;
      this.pool.position.y = 0.012;
      this.shade.renderOrder = this.pool.renderOrder = 1;
      this.group.add(this.shade, this.pool);
    }
  }

  setGoal(x: number, y: number, z: number, scale: number): void {
    this.goal.set(x, y, z);
    this.goalScale = scale;
  }

  setGaze(point: Vector3): void {
    this.gaze.copy(point);
  }

  setState(state: StewardState): void {
    this.moods.set(state);
  }

  getState(): StewardState {
    return this.moods.mood;
  }

  setNight(amount: number): void {
    this.night = amount;
  }

  /** In XR the Steward remains entirely light, even in daylight. */
  setGhost(amount: number): void {
    this.ghost = amount;
  }

  setReducedMotion(reduced: boolean): void {
    this.frame.reduced = reduced;
  }

  /** Erase the old stroke in flight before drawing it again at the visitor. */
  summon(): void {
    this.withdrawing = !this.frame.reduced;
  }

  /** A camera cut starts a new drawing. A still always gets the entire figure. */
  snap(): void {
    this.position.copy(this.goal);
    this.scale = this.goalScale;
    this.velocity.set(0, 0, 0);
    this.withdrawing = false;
    this.stroke = this.frame.reduced ? 1 : 0;
    this.moods.snap();
    this.apply(0);
  }

  update(dt: number): void {
    // Stay ahead of the moving camera through the doorways.
    const k = approach(dt, 0.1);
    this.v.copy(this.goal).sub(this.position).multiplyScalar(k);
    this.position.add(this.v);
    this.velocity.lerp(this.v.divideScalar(Math.max(dt, 1e-4)), approach(dt, 0.08));
    this.scale += (this.goalScale - this.scale) * k;
    this.moods.step(dt);
    if (this.withdrawing) {
      this.stroke = Math.max(0, this.stroke - dt / 0.18);
      if (!this.stroke) this.withdrawing = false;
    } else {
      this.stroke = Math.min(1, this.stroke + dt / 0.9);
    }
    this.apply(dt);
  }

  private apply(dt: number): void {
    const { frame, moods, position, scale } = this;
    frame.dt = dt;
    frame.time += dt;
    frame.mood = moods.mood;
    frame.beat = moods.beat;
    frame.voice = !frame.reduced && frame.mood === 'speaking' ? voiceLevel(frame.time) : 0;
    frame.night = Math.max(this.night, this.ghost);
    frame.presence = smoothstep(0, 1, this.stroke);
    if (this.projection) {
      this.project(this.projection, dt, dt === 0);
      return;
    }

    // Keep the line legible from every approach. It turns towards its work in local space.
    const dx = this.gaze.x - position.x;
    const dz = this.gaze.z - position.z;
    const target = Math.atan2(dx, dz);
    this.yaw = this.study ? target : Math.atan2(this.viewer.x - position.x, this.viewer.z - position.z);
    this.group.position.copy(position);
    this.group.scale.setScalar(scale);
    this.group.rotation.y = this.yaw;
    this.heart.copy(position);
    this.heart.y += HEART * scale;
    this.labelAnchor.copy(this.heart);
    // The label comes down with the line as it settles, not ahead of it.
    const gap = 0.43 - 0.25 * moods.weight.unbound;
    this.labelAnchor.y += (this.figure ? gap : 0.67) * scale;

    const turn = target - this.yaw;
    frame.look.yaw = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -0.7, 0.7);
    frame.look.pitch = clamp(Math.atan2(this.heart.y - this.gaze.y, Math.hypot(dx, dz)), -0.4, 0.4);
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    frame.travel.x = (this.velocity.x * cos - this.velocity.z * sin) / scale;
    frame.travel.y = this.velocity.y / scale;
    frame.travel.z = (this.velocity.x * sin + this.velocity.z * cos) / scale;

    if (this.figure) this.figure.update(frame);
    else if (this.understudy) {
      const { voice, night, look, travel, presence, reduced } = frame;
      this.understudy.drive(frame.mood, dt, { voice, night, look, travel, presence, reduced });
    } else if (this.study && this.shade && this.pool) {
      this.study.pose(frame.reduced ? 0.4 : frame.time, frame.beat);
      this.shade.material.opacity = 0.5 * (1 - frame.night);
      this.pool.material.opacity = 0.19 + 0.45 * frame.night;
    }
  }

  /** A portrait has a fixed mark and facing. Only the light crosses the room. */
  private project(guide: Projection, dt: number, snap: boolean) {
    const { relay } = guide;
    if (snap) relay.snap(this.goal, this.goalScale);
    else relay.advance(dt, this.goal, this.goalScale);
    this.position.copy(relay.position);
    this.scale = relay.size;
    this.group.position.copy(this.position);
    this.group.scale.setScalar(this.scale);

    const dx = this.gaze.x - this.position.x;
    const dz = this.gaze.z - this.position.z;
    const facing = Math.atan2(dx, dz);
    if (snap || relay.presence === 0) this.yaw = facing;
    this.group.rotation.y = this.yaw;
    const delta = facing - this.yaw;
    const tracking = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -0.24, 0.24);
    const dy = this.gaze.y - this.position.y - 1.53 * this.scale;
    const pitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.13, 0.13);
    const intent =
      this.moods.mood === 'listening'
        ? 'listen'
        : this.moods.mood === 'speaking'
          ? 'call'
          : this.moods.mood === 'thinking'
            ? 'brief'
            : 'rest';
    guide.pose(intent, dt, relay.presence, snap, tracking, pitch);

    // Keep orbiting agents anchored at the travelling light, below the face.
    guide.root.localToWorld(this.heart.set(0, 1.28, 0));
    this.labelAnchor.set(0, 1.92 * this.scale, 0).add(this.position);
  }
}
