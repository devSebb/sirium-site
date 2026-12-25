import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Group,
  LOD,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import { approach, clamp } from '../../math';
import type { Audition, Study } from '../auditions/cast';
import type { Projection } from '../portraits/Persona';
import { identity, stateColour, STEP_EASE } from '../../tokens';
import { regalia } from './Regalia';
import { drape, mantleMaterial } from './Mantle';
import { buildBody, buildHead, FIGURE } from './figure';
import { createBodyMaterial, createCoreMaterial, createCrownMaterial, createSharedUniforms } from './lightMaterial';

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

interface Pose {
  open: number;
  pitch: number;
  /** How much it thinks: light climbs its pleats. */
  spin: number;
  glow: number;
  /** 1 when a mind is connected. */
  mind: number;
  /** 1 when it waits on you: the mind, and only the mind, turns amber. */
  waiting: number;
  presence: number;
}

const POSES: Record<StewardState, Pose> = {
  idle: { open: 0, pitch: 0, spin: 0, glow: 0.55, mind: 1, waiting: 0, presence: 1 },
  listening: { open: 1, pitch: 0.2, spin: 0, glow: 0.9, mind: 1, waiting: 0, presence: 1 },
  thinking: { open: 0, pitch: 0.06, spin: 1.2, glow: 0.62, mind: 1, waiting: 0, presence: 1 },
  speaking: { open: 0.3, pitch: 0.13, spin: 0, glow: 0.75, mind: 1, waiting: 0, presence: 1 },
  'needs-you': { open: 0, pitch: 0.16, spin: 0, glow: 0.95, mind: 1, waiting: 1, presence: 1 },
  unbound: { open: 0, pitch: -0.04, spin: 0, glow: 0, mind: 0, waiting: 0, presence: 0.5 },
};

const MAX_DRAG = 0.26;
const KEYS = ['open', 'pitch', 'spin', 'glow', 'mind', 'waiting', 'presence'] as const;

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

/** Drop subpixel relief in the wide shots. Hysteresis keeps a slow scroll
 * near the crossover from switching meshes back and forth. */
function relief(build: (distant: boolean) => BufferGeometry, material: Material): LOD {
  const model = new LOD();
  const near = new Mesh(build(false), material);
  const far = new Mesh(build(true), material);
  near.renderOrder = far.renderOrder = 3;
  model.addLevel(near, 0);
  model.addLevel(far, 6, 0.1);
  return model;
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
  private climb = 0;
  private wind = 0;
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
  private readonly headPivot = new Group();
  private readonly shared = createSharedUniforms();
  private readonly trim = regalia();
  private readonly core = new Mesh(new SphereGeometry(0.036, 28, 18), createCoreMaterial(this.shared));
  private readonly halo: Sprite;
  private readonly pool: Mesh;
  private readonly poolMaterial: MeshBasicMaterial;
  private readonly shade: Mesh;
  private readonly shadeMaterial: MeshBasicMaterial;
  private readonly crown = new Mesh(
    new RingGeometry(0.163, 0.201, 72, 1, -0.85, Math.PI + 1.7),
    createCrownMaterial(this.shared),
  );

  private readonly cBody = new Color();
  private readonly cRim = new Color();
  private readonly cLine = new Color();
  private readonly cCore = new Color();
  private readonly tmp = new Color();
  private readonly v = new Vector3();
  private readonly white = new Color('#ffffff');
  /** The body by day: mint, smoked. */
  private readonly smoke = new Color('#1c4a40');
  private readonly mint = new Color(identity.mint);
  private readonly mintDay = new Color(identity.mintDay);
  private readonly amber = new Color(stateColour.waiting);
  private readonly unbound = new Color(stateColour.unbound);

  private readonly study?: Audition;
  private readonly projection?: Projection;

  constructor(glow: Texture, study?: Study) {
    this.shared.uFade.value.set(...FIGURE.fade);
    const bodyGeometry = buildBody();
    const bodyFar = new Mesh(bodyGeometry, createBodyMaterial(this.shared, 'back'));
    const bodyLight = new Mesh(bodyGeometry, createBodyMaterial(this.shared, 'mantle'));
    const headLight = relief(buildHead, createBodyMaterial(this.shared, 'mask'));
    // Composite over the model and the translucent drawing, then the
    // face, the core spill and the agents. Opaque depth still occludes it.
    bodyFar.renderOrder = 1;
    bodyLight.renderOrder = 2;

    // Keep the moving hem inside the culling volume, and skip both
    // layers of glass entirely when the camera looks away.
    bodyGeometry.computeBoundingSphere();
    bodyGeometry.boundingSphere!.radius += Math.hypot(MAX_DRAG, 0.3 * MAX_DRAG);

    this.headPivot.position.set(0, FIGURE.neck, 0);
    const headOffset = new Group();
    headOffset.position.set(FIGURE.chin[0], FIGURE.chin[1] - FIGURE.neck, FIGURE.chin[2]);
    headOffset.add(headLight, this.trim.wreath);
    this.headPivot.add(headOffset);
    this.crown.position.set(0, 1.667, -0.064);

    this.core.position.set(...FIGURE.core);

    this.halo = new Sprite(
      new SpriteMaterial({ map: glow, blending: AdditiveBlending, depthWrite: false, transparent: true }),
    );
    this.halo.position.set(FIGURE.core[0], FIGURE.core[1], FIGURE.core[2]);
    this.halo.renderOrder = 4;

    const mantle = relief(drape, mantleMaterial(this.shared));
    const original = new Group();
    original.add(this.core, bodyFar, bodyLight, this.headPivot, this.crown, this.trim.pins, this.halo, mantle);
    this.turn.add(original);
    // The private review build keeps the same position, gaze and swarm anchors for each study.
    if (study) {
      original.visible = false;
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
    }
    this.lean.add(this.turn);

    // On the ground it hovers over: by day the shade of it, by night the light it throws.
    this.shadeMaterial = new MeshBasicMaterial({ map: glow, color: 0x000000, depthWrite: false, transparent: true });
    this.shade = new Mesh(new PlaneGeometry(0.95, 0.95), this.shadeMaterial);
    this.poolMaterial = new MeshBasicMaterial({
      map: glow,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.pool = new Mesh(new PlaneGeometry(1.7, 1.7), this.poolMaterial);
    this.shade.rotation.x = this.pool.rotation.x = -Math.PI / 2;
    this.shade.renderOrder = this.pool.renderOrder = 1;

    if (this.projection) this.group.add(this.lean);
    else this.group.add(this.lean, this.shade, this.pool);

    this.shared.uPleats.value = FIGURE.pleats;
    this.shared.uChest.value = FIGURE.chest;
    this.shared.uHang.value.set(FIGURE.shoulder, FIGURE.hem);
    this.shared.uCoreY.value = FIGURE.core[1];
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

  setSun(direction: Vector3, colour: Color): void {
    this.shared.uSunDir.value.copy(direction);
    this.shared.uSunColor.value.copy(colour);
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  /** Puts it where it should be, at once. */
  snap(): void {
    this.response = 0;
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
    // Thinking: the light that climbs its pleats goes on climbing for as long as it thinks.
    if (this.pose.spin > 0.001 && !this.reduced) {
      this.climb = (this.climb + dt * 0.42) % 1.3;
      moving = true;
    }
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
    this.wind = (this.wind + dt * 5.2) % (2 * Math.PI);
    this.apply(voice);
    if (this.study && !this.reduced) {
      this.study.pose(time, Math.sin(Math.PI * this.response) ** 2);
      return true;
    }
    return moving;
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

  /** Turns body and head toward what it looks at. */
  private aim(k: number): boolean {
    const dx = this.gaze.x - this.position.x;
    const dz = this.gaze.z - this.position.z;
    const headY = this.position.y + FIGURE.neck * this.scale;
    const flat = Math.hypot(dx, dz);
    const wantYaw = Math.atan2(dx, dz);
    const wantPitch = clamp(-Math.atan2(this.gaze.y - headY, Math.max(flat, 0.01)), -0.4, 0.4);

    let turn = wantYaw - this.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    // The head leads in motion. In a cut both must face the target on the first frame.
    const bodyStep = turn * (k === 1 ? 1 : k * 0.7);
    this.yaw += bodyStep;
    const headWant = clamp(turn - bodyStep, -0.7, 0.7);
    const dy = headWant - this.headYaw;
    const dp = wantPitch - this.headPitch;
    this.headYaw += dy * k;
    this.headPitch += dp * k;
    return Math.abs(turn) > 0.002 || Math.abs(dy) > 0.002 || Math.abs(dp) > 0.002;
  }

  private apply(voice: number): void {
    const { pose, shared } = this;
    const night = Math.max(this.night, this.ghost);
    const dim = 1 - pose.mind;
    // A single nod of acknowledgment. Ease both ends so the pose comes to rest.
    const beat = Math.sin(Math.PI * this.response) ** 2;
    const nod = 0.12 * beat * (0.5 + this.response);

    this.group.position.set(0, 0, 0);
    this.lean.position.copy(this.position);
    this.lean.position.y += (0.027 * beat + 0.007 * voice) * this.scale;
    this.lean.scale.setScalar(this.scale);
    // It leans a little into its travel, and its pleats stream out behind: most at the hem, not at all at the shoulder.
    const max = 0.07;
    this.lean.rotation.set(clamp(this.velocity.z * 0.03, -max, max), 0, clamp(-this.velocity.x * 0.03, -max, max));
    this.turn.rotation.y = this.yaw;
    this.headPivot.rotation.set(
      FIGURE.restTilt + pose.pitch + this.headPitch + nod,
      this.headYaw,
      0.065 * beat * (pose.open - pose.waiting),
    );
    this.crown.rotation.y = this.headYaw * 0.56;
    this.crown.scale.setScalar(1 + pose.open * 0.055 + voice * 0.025 + 0.045 * beat);
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    this.drag
      .set(this.velocity.x * cos - this.velocity.z * sin, 0, this.velocity.x * sin + this.velocity.z * cos)
      .multiplyScalar(-0.085);
    this.drag.clampLength(0, MAX_DRAG);
    shared.uDrag.value.copy(this.drag);
    shared.uWind.value = this.wind;
    shared.uThink.value = this.reduced ? 0 : clamp(pose.spin);
    shared.uClimb.value = this.climb - 0.15;

    // Colour. The body keeps its identity; only the mind takes a state colour.
    this.tmp.copy(this.unbound).multiplyScalar(0.5);
    this.cBody
      .copy(this.smoke)
      .lerp(this.mint, 0.015 + 0.08 * night)
      .lerp(this.tmp, dim);
    this.cRim
      .copy(this.mintDay)
      .lerp(this.mint, 0.25 + 0.75 * night)
      .lerp(this.unbound, dim);
    this.tmp.copy(this.mint).lerp(this.white, 0.45);
    this.cLine.copy(this.mintDay).multiplyScalar(0.8).lerp(this.tmp, night).lerp(this.unbound, dim);
    this.cCore.copy(this.mintDay).lerp(this.mint, night).lerp(this.amber, pose.waiting);

    shared.uBody.value.copy(this.cBody);
    shared.uRim.value.copy(this.cRim);
    shared.uLine.value.copy(this.cLine);
    shared.uCoreColor.value.copy(this.cCore);
    shared.uNight.value = night;
    shared.uOpacity.value = pose.presence;
    shared.uOpen.value = pose.open;
    const glow = pose.glow * (1 + voice * 0.7 + 0.24 * beat);
    shared.uCoreGlow.value = glow * pose.mind;

    // The mind itself.
    this.core.scale.setScalar(Math.max(pose.mind, 0.0001) * (1 + voice * 0.06));
    this.core.visible = pose.mind > 0.01;
    this.core.getWorldPosition(this.heart);

    const halo = this.halo.material;
    halo.color.copy(this.cCore);
    halo.opacity = pose.mind * glow * (0.24 + 0.27 * night);
    this.halo.scale.setScalar(0.29 + 0.16 * glow + 0.09 * pose.open);

    this.trim.gold.emissiveIntensity = pose.presence * (0.31 + 0.64 * night + 0.15 * voice);

    // Beneath it: its shade by day, a pool of its own light by night.
    this.shade.position.set(this.position.x, this.ground + 0.01, this.position.z);
    this.shade.scale.setScalar(this.scale);
    this.shadeMaterial.opacity = pose.presence * 0.5 * (1 - night);
    this.pool.position.set(this.position.x, this.ground + 0.012, this.position.z);
    this.pool.scale.setScalar(this.scale);
    this.poolMaterial.color.copy(this.cRim);
    this.poolMaterial.opacity = pose.presence * (0.1 + 0.35 * night) * (0.5 + 0.5 * pose.mind);

    this.labelAnchor.set(0, (FIGURE.crown + 0.06) * this.scale, 0).add(this.lean.position);
  }
}
