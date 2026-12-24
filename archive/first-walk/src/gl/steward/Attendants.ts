import { AdditiveBlending, Color, Group, Sprite, SpriteMaterial, Vector3, type Texture } from 'three';
import { approach } from '../../math';
import { stateColour } from '../../tokens';

/**
 * Your other agents: small lights that keep station round the Steward until
 * one is sent somewhere. Each light is one agent at work.
 *
 * They hold still when nothing is asked of them. They move when they are sent.
 *
 * Five are always with it. When a job is too big for one, it raises more:
 * the last three are not there until it does.
 */

/** Where each keeps station, relative to the Steward's chest, before it is turned to face. */
const STATIONS: [number, number, number][] = [
  [0.5, 0.34, 0.02],
  [-0.52, 0.3, 0.05],
  [-0.4, -0.16, 0.16],
  [0.42, -0.12, 0.14],
  [0.16, 0.78, -0.04],
  // Where the ones it raises gather, before each goes to its work.
  [0.84, 0.06, 0.12],
  [-0.86, 0.02, 0.14],
  [-0.2, 1.0, 0.0],
];

export const AGENT_COUNT = STATIONS.length;
/** How many are always there. The rest are raised. */
export const STANDING = 5;

interface Agent {
  glow: Sprite;
  spark: Sprite;
  position: Vector3;
  goal: Vector3;
  /** 1 when it waits on you. */
  waiting: number;
  wantWaiting: number;
  size: number;
  wantSize: number;
  /** 0 until it is raised, 1 while it is there. */
  present: number;
  wantPresent: number;
}

export class Attendants {
  readonly group = new Group();
  private readonly agents: Agent[] = [];
  private readonly sent: (Vector3 | null)[] = STATIONS.map(() => null);
  private readonly warm = new Color();
  private readonly amber = new Color(stateColour.waiting);
  private readonly tmp = new Color();
  private readonly v = new Vector3();
  private night = 0;
  private reduced = false;

  constructor(glow: Texture) {
    for (let i = 0; i < AGENT_COUNT; i++) {
      const material = new SpriteMaterial({ map: glow, blending: AdditiveBlending, depthWrite: false, transparent: true });
      const sprite = new Sprite(material);
      // A small solid spark, so each still reads against sunlit concrete.
      const spark = new Sprite(new SpriteMaterial({ map: glow, depthWrite: false, transparent: true }));
      sprite.renderOrder = spark.renderOrder = 6;
      this.group.add(sprite, spark);
      this.agents.push({
        glow: sprite,
        spark,
        position: new Vector3(),
        goal: new Vector3(),
        waiting: 0,
        wantWaiting: 0,
        size: 1,
        wantSize: 1,
        present: i < STANDING ? 1 : 0,
        wantPresent: i < STANDING ? 1 : 0,
      });
    }
  }

  /** The colour of an agent's light at rest: the building's own inlay light. */
  setTone(colour: Color, night: number): void {
    this.warm.copy(colour);
    this.night = night;
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  /** Sends an agent to a place in the world, or calls it back with null. */
  send(index: number, place: Vector3 | null): void {
    this.sent[index] = place;
  }

  /** Marks an agent as waiting on you. Its word is shown beside it by the page. */
  setWaiting(index: number, waiting: boolean): void {
    this.agents[index].wantWaiting = waiting ? 1 : 0;
  }

  /** Raises an agent, or lets it go. One that is not there waits inside the Steward's own light. */
  setPresent(index: number, present: boolean): void {
    this.agents[index].wantPresent = present ? 1 : 0;
  }

  positionOf(index: number): Vector3 {
    return this.agents[index].position;
  }

  /** Puts every agent where it should be, at once. */
  snap(heart: Vector3, yaw: number, scale: number): void {
    this.aim(heart, yaw, scale);
    for (const agent of this.agents) {
      agent.position.copy(agent.goal);
      agent.waiting = agent.wantWaiting;
      agent.size = agent.wantSize;
      agent.present = agent.wantPresent;
    }
    this.apply();
  }

  update(dt: number, heart: Vector3, yaw: number, scale: number): boolean {
    this.aim(heart, yaw, scale);
    let moving = false;
    this.agents.forEach((agent, i) => {
      // Each has its own pace, so they string out behind and settle one by one.
      const k = this.reduced ? 1 : approach(dt, 0.2 + i * 0.035);
      this.v.copy(agent.goal).sub(agent.position);
      if (this.v.lengthSq() > 1e-7) {
        agent.position.addScaledVector(this.v, k);
        moving = true;
      } else {
        agent.position.copy(agent.goal);
      }
      const dw = agent.wantWaiting - agent.waiting;
      const ds = agent.wantSize - agent.size;
      const dp = agent.wantPresent - agent.present;
      if (Math.abs(dw) > 0.002 || Math.abs(ds) > 0.002 || Math.abs(dp) > 0.002) {
        agent.waiting += dw * (this.reduced ? 1 : approach(dt, 0.09));
        agent.size += ds * k;
        agent.present += dp * (this.reduced ? 1 : approach(dt, 0.14));
        moving = true;
      } else {
        agent.waiting = agent.wantWaiting;
        agent.size = agent.wantSize;
        agent.present = agent.wantPresent;
      }
    });
    this.apply();
    return moving;
  }

  private aim(heart: Vector3, yaw: number, scale: number): void {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    this.agents.forEach((agent, i) => {
      const place = this.sent[i];
      if (agent.wantPresent === 0 && agent.present < 0.02) {
        // Not raised: it is nowhere but in the Steward's chest, so that is where it comes from.
        agent.goal.copy(heart);
        agent.position.copy(heart);
        agent.wantSize = scale;
      } else if (place) {
        agent.goal.copy(place);
        agent.wantSize = 1;
      } else {
        const [x, y, z] = STATIONS[i];
        agent.goal.set(heart.x + (x * cos + z * sin) * scale, heart.y + y * scale, heart.z + (-x * sin + z * cos) * scale);
        agent.wantSize = scale;
      }
    });
  }

  private apply(): void {
    for (const agent of this.agents) {
      this.tmp.copy(this.warm).lerp(this.amber, agent.waiting);
      const size = agent.size * (1 + 0.5 * agent.waiting) * agent.present;
      agent.glow.visible = agent.spark.visible = agent.present > 0.01;
      agent.glow.position.copy(agent.position);
      agent.glow.scale.setScalar(0.3 * size);
      agent.glow.material.color.copy(this.tmp);
      agent.glow.material.opacity = 0.4 + 0.5 * this.night;
      agent.spark.position.copy(agent.position);
      agent.spark.scale.setScalar(0.075 * size);
      agent.spark.material.color.copy(this.tmp).lerp(WHITE, 0.55 * (1 - agent.waiting));
      agent.spark.material.opacity = 1;
    }
  }
}

const WHITE = new Color('#ffffff');
