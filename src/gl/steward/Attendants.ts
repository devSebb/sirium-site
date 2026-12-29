import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  ShaderMaterial,
  Vector3,
  type Texture,
} from 'three';
import { approach } from '../../math';
import { stateColour } from '../../tokens';

/**
 * Your other agents: small lights that keep station round the Steward until
 * one is sent somewhere. Each light is one agent at work.
 *
 * They orbit the Steward at rest. A departing agent draws a short tail
 * behind it which disappears as it settles at its destination.
 *
 * Five are always with it. When a job is too big for one, it raises more:
 * the last three are not there until it does.
 */

/** Where each keeps station, relative to the Steward's chest, before it is turned to face. */
const STATIONS: [number, number, number][] = [
  [0.305, 0.42, -0.1],
  [-0.465, -0.02, 0.18],
  [-0.455, 0.237, -0.07],
  [0.466, 0.045, -0.24],
  [-0.31, 0.475, -0.3],
  // Where the ones it raises gather, before each goes to its work.
  [0.84, 0.06, 0.12],
  [-0.86, 0.02, 0.14],
  [0.35, -0.29, 0.15],
];

export const AGENT_COUNT = STATIONS.length;
/** How many are always there. The rest are raised. */
export const STANDING = 5;

/** How long a tail is for the speed it is going, in seconds of travel, and the longest it gets, in metres at full size. */
const TAIL = { seconds: 0.18, longest: 0.46, width: 0.02 };

/**
 * Every tail in one draw: a curved ribbon from each light back along the way it came,
 * turned to face you in the shader. By day it covers a little, like the Steward's
 * body, so it shows on pale concrete; by night it is only light.
 */
const tailVertex = /* glsl */ `
attribute vec3 origin;
attribute vec3 trail;
attribute vec3 history;
attribute vec4 tint;
varying vec4 vTint;
varying float vAcross;
void main() {
  vec4 head = viewMatrix * vec4(origin, 1.0);
  vec3 velocity = mat3(viewMatrix) * trail;
  vec3 bend = mat3(viewMatrix) * (history - trail);
  float t = position.y;
  vec3 along = velocity + bend * (2.0 * t - 1.0);
  vec2 right = vec2(-along.y, along.x) * inversesqrt(max(dot(along.xy,along.xy), 1e-9));
  vec4 p = head;
  p.xyz += t * (velocity + bend * (t - 1.0));
  p.xy += right * position.x * tint.a * (1.28 - 0.92 * t);
  vAcross = position.x;
  vTint = vec4(tint.rgb, (1.0 - t) * smoothstep(0.0, 0.035, length(velocity)));
  gl_Position = projectionMatrix * p;
}
`;

const tailFragment = /* glsl */ `
uniform float uCover;
varying vec4 vTint;
varying float vAcross;
void main() {
  float falloff = vAcross * vAcross;
  float a = vTint.a * (0.24 * exp(-4.0 * falloff) + 0.62 * exp(-65.0 * falloff));
  gl_FragColor = vec4(vTint.rgb, a * uCover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a;
}
`;

/**
 * The lights share one set of camera-facing quads. Each has a pearl
 * inside a tilted meridian, with a second circle for the waiting light.
 * Size, centre and colour come from the same buffers as their tails.
 */
const lightVertex = /* glsl */ `
attribute vec4 tint;
attribute vec4 orbit;
attribute vec3 origin;
varying vec2 vPos;
varying vec3 vTint;
varying vec4 vOrbit;
void main() {
  vec4 p = viewMatrix * vec4(origin, 1.0);
  // Lift distant sparks above a pixel when viewed across the court.
  float size = tint.a * 9.0 * (1.0 + 1.45 * smoothstep(5.0, 24.0, -p.z));
  // The walk sometimes passes through an agent as it leaves the table.
  p.xy += position.xy * size * smoothstep(0.1, 0.37, -p.z);
  vPos = position.xy;
  vTint = tint.rgb;
  vOrbit = orbit;
  gl_Position = projectionMatrix * p;
}
`;

const lightFragment = /* glsl */ `
uniform sampler2D uGlow;
uniform float uNight;
varying vec2 vPos;
varying vec3 vTint;
varying vec4 vOrbit;
float line(float d, float width) {
  float aa = max(fwidth(d), 0.00001);
  return (1.0 - smoothstep(max(width - 0.5*aa, 0.0), width + 0.57*aa, abs(d))) * min(1.0, 2.0*width/aa);
}
void main(){
  vec2 p = vPos;
  vec2 q = mat2(vOrbit.x, -vOrbit.y, vOrbit.y, vOrbit.x) * p;
  float waiting = vOrbit.z;
  float r = length(p);
  float aa = max(fwidth(r), 0.00001);
  float body = 1.0 - smoothstep(0.14 - 0.5*aa, 0.14 + 0.5*aa, r);
  vec2 focus = p + vec2(0.03, -0.03);
  float highlight = exp(-dot(focus, focus) * 160.0);
  float lens = pow(clamp(r/0.14, 0.0, 1.0), 3.0);
  float ring = line(length(q * vec2(1.0, 1.78)) - 0.287, 0.008);
  float orbit = line(r - 0.321, 0.005) * waiting;
  float rim = line(r - 0.136, 0.014);
  vec3 tint = mix(vTint, vTint*vTint, waiting * 0.70);
  vec3 glass = tint * (0.12 + 1.5*highlight + 0.65*rim + 0.56*lens);
  glass += vec3(0.75 - 0.22*waiting) * highlight * highlight;
  float spark = exp(-length(vec2(q.x * 0.16, q.y)) * 28.0);
  float crossLight = exp(-length(vec2(q.x, q.y * 0.18)) * 38.0);
  float star = 0.4 * exp(-length(q - vec2(0.287,0.0)) * 46.0);
  float glow = texture2D(uGlow, 0.5 + 0.5*p).a;
  float lineCover = max(ring, orbit * 0.86);
  vec3 metal = vTint * (0.55 + 0.45 * smoothstep(-0.13, 0.2, q.y));
  float alpha = max(body, lineCover);
  gl_FragColor = vec4(mix(metal, glass, body), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Premultiply in display space; add the spill without masking the building.
  gl_FragColor.rgb *= alpha;
  gl_FragColor.rgb += tint * (glow * (0.40 + 0.31*uNight) + spark + crossLight + star) * (1.0 - body*0.7);
  gl_FragColor *= vOrbit.w;
}
`;

interface Agent {
  position: Vector3;
  goal: Vector3;
  /** From the light back to the tip of its tail. Nothing when it is still. */
  trail: Vector3;
  /** Previous direction of flight. Retained for the gentle bend in the tail. */
  history: Vector3;
  /** Seconds since the Steward raised this agent. */
  age: number;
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
  private readonly curve = new Vector3();
  private readonly origin = new InstancedBufferAttribute(new Float32Array(AGENT_COUNT * 3), 3);
  private readonly trail = new InstancedBufferAttribute(new Float32Array(AGENT_COUNT * 3), 3);
  private readonly history = new InstancedBufferAttribute(new Float32Array(AGENT_COUNT * 3), 3);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(AGENT_COUNT * 4), 4);
  private readonly orbit = new InstancedBufferAttribute(new Float32Array(AGENT_COUNT * 4), 4);
  private readonly night = { value: 0 };
  private reduced = false;
  private phase = 0;
  private elapsed = 0;

  private readonly tailMaterial = new ShaderMaterial({
    name: 'AgentTails',
    side: DoubleSide,
    forceSinglePass: true,
    vertexShader: tailVertex,
    fragmentShader: tailFragment,
    uniforms: { uCover: { value: 0 } },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });

  constructor(glow: Texture) {
    // Both meshes share the position and tint of each of the eight lights.
    const instances = (points: number[], index: number[]) => {
      const geometry = new InstancedBufferGeometry();
      geometry.instanceCount = AGENT_COUNT;
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
      geometry.setAttribute('origin', this.origin);
      geometry.setAttribute('tint', this.tint);
      geometry.setIndex(index);
      return geometry;
    };
    const segments = 12;
    const strip: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      strip.push(-1, t, 0, 1, t, 0);
      const a = i * 2;
      if (i < segments) index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    const ribbons = instances(strip, index);
    ribbons.setAttribute('trail', this.trail);
    ribbons.setAttribute('history', this.history);
    const tails = new Mesh(ribbons, this.tailMaterial);
    // The lights go wherever they are sent, so the mesh has no fixed bounds to cull by.
    tails.frustumCulled = false;
    tails.renderOrder = 5;
    this.group.add(tails);

    const lights = instances([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [0, 1, 2, 0, 2, 3]);
    lights.setAttribute('orbit', this.orbit);
    const lightMaterial = new ShaderMaterial({
      name: 'AgentLights',
      vertexShader: lightVertex,
      fragmentShader: lightFragment,
      uniforms: { uGlow: { value: glow }, uNight: this.night },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
    const lightMesh = new Mesh(lights, lightMaterial);
    lightMesh.frustumCulled = false;
    lightMesh.renderOrder = 6;
    this.group.add(lightMesh);

    for (let i = 0; i < AGENT_COUNT; i++) {
      this.agents.push({
        position: new Vector3(),
        goal: new Vector3(),
        trail: new Vector3(),
        history: new Vector3(),
        age: 0,
        waiting: 0,
        wantWaiting: 0,
        size: 1,
        wantSize: 1,
        present: i < STANDING ? 1 : 0,
        wantPresent: i < STANDING ? 1 : 0,
      });
    }
  }

  /** The walk advances a shallow elliptical orbit. Agents with a task always leave it. */
  followWalk(t: number): void {
    this.phase = this.reduced ? 0 : t * Math.PI * 2;
  }

  /** The colour of an agent's light at rest: the building's own inlay light. */
  setTone(colour: Color, night: number): void {
    this.warm.copy(colour);
    this.night.value = night;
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
      agent.history.set(0, 0, 0);
      agent.age = agent.wantPresent ? 1 : 0;
      agent.waiting = agent.wantWaiting;
      agent.size = agent.wantSize;
      agent.present = agent.wantPresent;
    }
    this.apply();
  }

  update(dt: number, heart: Vector3, yaw: number, scale: number): boolean {
    if (!this.reduced) this.elapsed += dt;
    this.aim(heart, yaw, scale);
    let moving = false;
    this.agents.forEach((agent, i) => {
      // Helpers depart from the heart a beat apart, then converge on their rooms.
      agent.age = agent.wantPresent ? agent.age + dt : 0;
      if (!this.reduced && i >= STANDING && agent.wantPresent && agent.age < (i - STANDING) * 0.145) {
        agent.position.copy(heart);
        agent.trail.set(0, 0, 0);
        agent.history.set(0, 0, 0);
        moving = true;
        return;
      }
      // Each has its own pace, so they string out behind and settle one by one.
      const k = this.reduced ? 1 : approach(dt, 0.14 + i * 0.016);
      this.v.copy(agent.goal).sub(agent.position);
      if (this.v.lengthSq() > 1e-7) {
        // Curve into position in alternating directions. The offset shrinks
        // with the remaining journey, including when a target moves again.
        if (!this.reduced) {
          this.curve.set(this.v.z, 0.25 * Math.hypot(this.v.x, this.v.z), -this.v.x).clampLength(0, 1.65);
          this.v.addScaledVector(this.curve, i % 2 === 0 ? 0.49 : -0.39);
        }
        agent.position.addScaledVector(this.v, k);
        moving = true;
      } else {
        agent.position.copy(agent.goal);
        this.v.set(0, 0, 0);
      }
      // Its tail is how fast it is going, drawn behind it: none when it is still, and none where motion is reduced.
      if (this.reduced || dt <= 0) {
        agent.trail.set(0, 0, 0);
        agent.history.set(0, 0, 0);
      } else {
        this.v.multiplyScalar((-k / dt) * TAIL.seconds).clampLength(0, TAIL.longest * agent.size);
        agent.history.lerp(agent.trail, approach(dt, 0.078));
        agent.trail.lerp(this.v, approach(dt, 0.041));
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
        const drift = this.reduced || i >= STANDING ? 0 : 0.083;
        const a = this.phase + i * 2.4 + this.elapsed * (0.41 + i * 0.024);
        const dx = x + drift * 0.7 * Math.cos(a);
        const dy = y + drift * 1.22 * Math.sin(a);
        const dz = z + drift * Math.sin(a + 0.5) * 1.8;
        agent.goal.set(heart.x + (dx * cos + dz * sin) * scale, heart.y + dy * scale, heart.z + (-dx * sin + dz * cos) * scale);
        agent.wantSize = scale;
      }
    });
  }

  private apply(): void {
    this.tailMaterial.uniforms.uCover.value = 0.7 * (1 - this.night.value);
    this.agents.forEach((agent, i) => {
      this.tmp.copy(this.warm).lerp(this.amber, agent.waiting);
      const size = agent.size * (1 + 0.48 * agent.waiting) * agent.present;
      const orbit = this.reduced ? 0 : 0.29 * Math.sin(this.elapsed * 0.74 + i);
      const tilt = i * 1.85 - 0.42 + agent.trail.y + agent.trail.x + this.phase * 0.53 + orbit;
      agent.position.toArray(this.origin.array, i * 3);
      agent.trail.toArray(this.trail.array, i * 3);
      agent.history.toArray(this.history.array, i * 3);
      this.tint.setXYZW(i, this.tmp.r, this.tmp.g, this.tmp.b, TAIL.width * size);
      this.orbit.setXYZW(i, Math.cos(tilt), Math.sin(tilt), agent.waiting, agent.present);
    });
    this.origin.needsUpdate = this.trail.needsUpdate = this.history.needsUpdate = true;
    this.tint.needsUpdate = this.orbit.needsUpdate = true;
  }
}
