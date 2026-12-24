import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Texture,
} from 'three';
import { approach } from '../../math';
import { stateColour } from '../../tokens';

/**
 * Your other agents: small lights that keep station round the Steward until
 * one is sent somewhere. Each light is one agent at work.
 *
 * They hold still when nothing is asked of them. They move when they are sent,
 * and while one moves it draws a short tail behind it, which is gone the moment it stops.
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

/** How long a tail is for the speed it is going, in seconds of travel, and the longest it gets, in metres at full size. */
const TAIL = { seconds: 0.1, longest: 0.46, width: 0.02 };

/**
 * Every tail in one draw: a thin blade from each light back along the way it came,
 * turned to face you in the shader. By day it covers a little, like the Steward's
 * body, so it shows on pale concrete; by night it is only light.
 */
const tailVertex = /* glsl */ `
attribute vec3 trail;
attribute vec2 corner;
attribute vec4 tint;
varying vec4 vTint;
void main() {
  vec4 head = viewMatrix * vec4(position, 1.0);
  vec4 end = viewMatrix * vec4(position + trail, 1.0);
  vec2 along = end.xy - head.xy;
  float length2 = dot(along, along);
  vec2 across = length2 > 1e-10 ? vec2(-along.y, along.x) * inversesqrt(length2) : vec2(0.0);
  vec4 p = mix(head, end, corner.y);
  p.xy += across * corner.x * tint.a;
  vTint = vec4(tint.rgb, (1.0 - abs(corner.x)) * (1.0 - corner.y));
  gl_Position = projectionMatrix * p;
}
`;

const tailFragment = /* glsl */ `
uniform float uCover;
varying vec4 vTint;
void main() {
  float a = vTint.a * vTint.a * 0.7;
  gl_FragColor = vec4(vTint.rgb * a, a * uCover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Four corners a tail: either side of the light, the light itself, and the tip. */
const CORNERS = [-1, 0, 0, 0, 1, 0, 0, 1];

interface Agent {
  glow: Sprite;
  spark: Sprite;
  position: Vector3;
  goal: Vector3;
  /** From the light back to the tip of its tail. Nothing when it is still. */
  trail: Vector3;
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
  private readonly tails = new BufferGeometry();
  private readonly tailMaterial = new ShaderMaterial({
    name: 'AgentTails',
    vertexShader: tailVertex,
    fragmentShader: tailFragment,
    uniforms: { uCover: { value: 0 } },
    transparent: true,
    premultipliedAlpha: true,
    blending: NormalBlending,
    depthWrite: false,
  });

  constructor(glow: Texture) {
    const corners = new Float32Array(AGENT_COUNT * 8);
    const index: number[] = [];
    for (let i = 0; i < AGENT_COUNT; i++) {
      corners.set(CORNERS, i * 8);
      index.push(i * 4, i * 4 + 1, i * 4 + 3, i * 4 + 1, i * 4 + 2, i * 4 + 3);
    }
    this.tails.setAttribute('position', new BufferAttribute(new Float32Array(AGENT_COUNT * 12), 3));
    this.tails.setAttribute('trail', new BufferAttribute(new Float32Array(AGENT_COUNT * 12), 3));
    this.tails.setAttribute('tint', new BufferAttribute(new Float32Array(AGENT_COUNT * 16), 4));
    this.tails.setAttribute('corner', new BufferAttribute(corners, 2));
    this.tails.setIndex(index);
    const tails = new Mesh(this.tails, this.tailMaterial);
    // The lights go wherever they are sent, so the mesh has no fixed bounds to cull by.
    tails.frustumCulled = false;
    tails.renderOrder = 5;
    this.group.add(tails);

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
        trail: new Vector3(),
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
      agent.trail.set(0, 0, 0);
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
        this.v.set(0, 0, 0);
      }
      // Its tail is how fast it is going, drawn behind it: none when it is still, and none where motion is reduced.
      if (this.reduced || dt <= 0) agent.trail.set(0, 0, 0);
      else {
        this.v.multiplyScalar((-k / dt) * TAIL.seconds).clampLength(0, TAIL.longest * agent.size);
        agent.trail.lerp(this.v, approach(dt, 0.07));
        if (agent.trail.lengthSq() > 1e-6) moving = true;
        else agent.trail.set(0, 0, 0);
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
    const position = this.tails.getAttribute('position') as BufferAttribute;
    const trail = this.tails.getAttribute('trail') as BufferAttribute;
    const tint = this.tails.getAttribute('tint') as BufferAttribute;
    this.tailMaterial.uniforms.uCover.value = 0.7 * (1 - this.night);
    this.agents.forEach((agent, i) => {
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
      const colour = agent.spark.material.color;
      for (let c = i * 4; c < i * 4 + 4; c++) {
        position.setXYZ(c, agent.position.x, agent.position.y, agent.position.z);
        trail.setXYZ(c, agent.trail.x, agent.trail.y, agent.trail.z);
        tint.setXYZW(c, colour.r, colour.g, colour.b, TAIL.width * size);
      }
    });
    position.needsUpdate = trail.needsUpdate = tint.needsUpdate = true;
  }
}

const WHITE = new Color('#ffffff');
