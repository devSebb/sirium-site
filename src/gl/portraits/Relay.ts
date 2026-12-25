import { Vector3 } from 'three';
import { clamp, smoothstep } from '../../math';

/**
 * The figure never slides across the room. Fade it on its mark, move the light,
 * then wait until the destination is steady before resolving the new portrait.
 */
export class Relay {
  readonly position = new Vector3();
  size = 1;
  presence = 1;
  private phase: 'rest' | 'leaving' | 'moving' | 'arriving' = 'rest';
  private reveal = 1;
  private to = new Vector3();
  private path = new Vector3();
  private velocity = new Vector3();
  private delta = new Vector3();
  private rate = 0;
  private lastSize = 1;
  private duration = 0;
  private elapsed = 0;
  private still = 0;

  snap(goal: Vector3, size: number) {
    this.position.copy(goal);
    this.size = size;
    this.phase = 'rest';
    this.presence = this.reveal = 1;
  }

  private depart(goal: Vector3, size: number) {
    this.path.copy(this.position);
    this.to.copy(goal);
    this.lastSize = size;
    this.duration = clamp(0.45 + 0.059 * this.path.distanceTo(goal), 0.5, 1.05);
    this.phase = 'moving';
    this.velocity.set(0, 0, 0);
    this.rate = this.elapsed = this.still = 0;
  }

  advance(dt: number, goal: Vector3, size: number) {
    if (this.phase === 'moving') {
      this.elapsed += dt;
      if (this.to.distanceTo(goal) > 0.004 || Math.abs(this.lastSize - size) > 0.002) {
        this.to.copy(goal);
        this.lastSize = size;
        this.still = 0;
      } else this.still += dt;

      // Analytic, critically damped motion preserves the current velocity when
      // a second call redirects the light or scrolling changes the landing spot.
      const omega = 8.8 / this.duration,
        decay = Math.exp(-omega * dt);
      const delta = this.delta.subVectors(this.path, goal).multiplyScalar(omega).add(this.velocity).multiplyScalar(dt);
      this.path.add(delta).sub(goal).multiplyScalar(decay).add(goal);
      this.velocity.addScaledVector(delta, -omega).multiplyScalar(decay);
      const offset = this.size - size,
        adjust = (this.rate + omega * offset) * dt;
      this.size = size + (offset + adjust) * decay;
      this.rate = (this.rate - omega * adjust) * decay;
      this.position.copy(this.path);
      this.position.y += Math.sin(Math.PI * smoothstep(0, this.duration, this.elapsed)) * 0.115 * this.size;
      if (
        this.elapsed >= this.duration &&
        this.still >= 0.15 &&
        this.path.distanceTo(goal) < 0.005 &&
        Math.abs(this.size - size) < 0.002
      ) {
        this.position.copy(goal);
        this.size = size;
        this.phase = 'arriving';
      }
      return;
    }

    // The same reveal parameter runs both ways when a call is cancelled.
    const distant = this.position.distanceTo(goal) > 0.16 || Math.abs(this.size - size) > 0.05;
    if (distant) this.phase = 'leaving';
    else if (this.phase === 'leaving') this.phase = 'arriving';
    if (this.phase === 'leaving') {
      this.reveal = Math.max(0, this.reveal - dt / 0.32);
      if (this.reveal === 0) this.depart(goal, size);
    } else if (this.phase === 'arriving') {
      this.reveal = Math.min(1, this.reveal + dt / 0.47);
      if (this.reveal === 1) this.phase = 'rest';
    }
    this.presence = smoothstep(0, 1, this.reveal);
  }
}
