import {
  BufferAttribute,
  BufferGeometry,
  Color,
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
 * They hold still when nothing is asked of them. They move when they are sent,
 * and while one moves it draws a short tail behind it, which is gone the moment it stops.
 *
 * Five are always with it. When a job is too big for one, it raises more:
 * the last three are not there until it does.
 */

/** Where each keeps station, relative to the Steward's chest, before it is turned to face. */
const STATIONS: [number, number, number][] = [
  [0.305, 0.42, -0.1],
  [-0.465, -0.02, 0.18],
  [-0.455, 0.237, -0.07],
  [0.415, 0.045, -0.24],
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
  float a = vTint.a * vTint.a * 0.65;
  gl_FragColor = vec4(vTint.rgb, a * uCover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a;
}
`;

/** Four corners a tail: either side of the light, the light itself, and the tip. */
const CORNERS = [-1, 0, 0, 0, 1, 0, 0, 1];

/**
 * The lights share one set of camera-facing quads. Each has a pearl
 * inside a tilted meridian, with a second circle for the waiting light.
 * Size, centre and colour come from the same buffers as their tails.
 */
const lightVertex = /* glsl */ `
attribute vec4 tint;
attribute vec4 orbit;
attribute vec2 corner;
varying vec2 vPos;
varying vec3 vTint;
varying vec4 vOrbit;
void main() {
  vec4 p = viewMatrix * vec4(position, 1.0);
  float size = tint.a * 9.0;
  // The walk sometimes passes through an agent as it leaves the table.
  p.xy += corner * size * smoothstep(0.1, 0.37, -p.z);
  vPos = corner;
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
  float spark = exp(-length(vec2(q.x * 0.25, q.y)) * 26.0);
  float glow = texture2D(uGlow, 0.5 + 0.5*p).a;
  float lineCover = max(ring, orbit * 0.86);
  vec3 metal = vTint * (0.55 + 0.45 * smoothstep(-0.13, 0.2, q.y));
  float alpha = max(body, lineCover);
  gl_FragColor = vec4(mix(metal, glass, body), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Premultiply in display space; add the spill without masking the building.
  gl_FragColor.rgb *= alpha;
  gl_FragColor.rgb += tint * (glow * (0.36 + 0.31*uNight) + spark) * (1.0 - body*0.7);
  gl_FragColor *= vOrbit.w;
}
`;

interface Agent {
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
  private readonly curve = new Vector3();
  private readonly orbit = new BufferAttribute(new Float32Array(AGENT_COUNT * 16), 4);
  private readonly night = { value: 0 };
  private reduced = false;
  private phase = 0;

  /** The walk advances a shallow elliptical orbit. Agents with a task always leave it. */
  followWalk(t: number): void {
    this.phase = this.reduced ? 0 : t * Math.PI * 2;
  }
  private readonly tails = new BufferGeometry();
  private readonly tailMaterial = new ShaderMaterial({
    name: 'AgentTails',
    vertexShader: tailVertex,
    fragmentShader: tailFragment,
    uniforms: { uCover: { value: 0 } },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });

  constructor(glow: Texture) {
    const corners = new Float32Array(AGENT_COUNT * 8);
    const squares = new Float32Array(AGENT_COUNT * 8);
    const faces: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < AGENT_COUNT; i++) {
      const offset = i * 4;
      squares.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      faces.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
      corners.set(CORNERS, i * 8);
      index.push(offset, offset + 1, offset + 3, offset + 1, offset + 2, offset + 3);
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

    const lights = new BufferGeometry();
    lights.setIndex(faces);
    lights.setAttribute('corner', new BufferAttribute(squares, 2));
    lights.setAttribute('position', this.tails.getAttribute('position'));
    lights.setAttribute('tint', this.tails.getAttribute('tint'));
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
        const drift = this.reduced || i >= STANDING ? 0 : .065;
        const a = this.phase + i * 2.4;
        const dx = x + drift * Math.cos(a);
        const dy = y + drift * Math.sin(a);
        const dz = z + drift * Math.sin(a + .5) * 1.8;
        agent.goal.set(heart.x + (dx * cos + dz * sin) * scale, heart.y + dy * scale, heart.z + (-dx * sin + dz * cos) * scale);
        agent.wantSize = scale;
      }
    });
  }

  private apply(): void {
    const position = this.tails.getAttribute('position') as BufferAttribute;
    const trail = this.tails.getAttribute('trail') as BufferAttribute;
    const tint = this.tails.getAttribute('tint') as BufferAttribute;
    this.tailMaterial.uniforms.uCover.value = 0.7 * (1 - this.night.value);
    this.agents.forEach((agent, i) => {
      this.tmp.copy(this.warm).lerp(this.amber, agent.waiting);
      const size = agent.size * (1 + 0.48 * agent.waiting) * agent.present;
      const tilt = i * 1.85 - 0.42 + agent.trail.y + agent.trail.x;
      const cos = Math.cos(tilt);
      const sin = Math.sin(tilt);
      for (let c = i * 4; c < i * 4 + 4; c++) {
        position.setXYZ(c, agent.position.x, agent.position.y, agent.position.z);
        trail.setXYZ(c, agent.trail.x, agent.trail.y, agent.trail.z);
        tint.setXYZW(c, this.tmp.r, this.tmp.g, this.tmp.b, TAIL.width * size);
        this.orbit.setXYZW(c, cos, sin, agent.waiting, agent.present);
      }
    });
    position.needsUpdate = trail.needsUpdate = tint.needsUpdate = this.orbit.needsUpdate = true;
  }
}
