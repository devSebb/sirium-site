import {
  Color,
  DirectionalLight,
  HemisphereLight,
  NeutralToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { approach, clamp, lerp, pchip, smoothstep } from '../math';
import { ui, type LightState } from '../tokens';
import { Finish } from './look/Finish';
import { LookRig } from './look/LookRig';
import { FINISH_EVERYWHERE, LOOK_TEST } from './look/quality';
import { Building } from './world/Building';
import { Sky } from './world/Sky';

/**
 * The walk. Time is measured in acts: 0 the approach, 1 enter, 2 see, 3 ask,
 * 4 the mind, 5 to 7 the three rooms, 8 build, 9 carry, 10 the ring.
 * Scroll sets the time; nothing else does.
 */
interface Shot {
  t: number;
  eye: [number, number, number];
  look: [number, number, number];
  fov: number;
  /** What a tall window looks at instead: the subject itself, since the words sit below it, not beside it. */
  tall?: [number, number, number];
}

const SHOTS: Shot[] = [
  { t: 0.0, eye: [-11.0, 0.3, 36.0], look: [-11.3, 5.0, 10], fov: 38, tall: [0, 3.4, 10] },
  { t: 0.55, eye: [-6.5, 0.5, 29.5], look: [-2.2, 3.9, 10], fov: 38, tall: [0, 3.1, 10] },
  { t: 1.0, eye: [0, 0.8, 20.0], look: [0, 2.2, 9], fov: 38 },
  { t: 1.55, eye: [0, 1.62, 11.4], look: [0, 1.8, 2], fov: 42, tall: [0.5, 1.6, 2] },
  { t: 2.0, eye: [0.9, 1.62, 7.6], look: [-2.8, 2.0, 2.2], fov: 46, tall: [-4.7, 2.0, 1.8] },
  { t: 2.55, eye: [1.6, 1.62, 3.4], look: [-4.8, 2.0, 0.6], fov: 46 },
  { t: 3.0, eye: [0.5, 1.6, -3.4], look: [0.75, 1.42, -8.4], fov: 40, tall: [-0.2, 1.35, -7.6] },
  { t: 3.55, eye: [0.7, 1.6, -3.9], look: [0.9, 1.42, -8.4], fov: 40, tall: [-0.2, 1.35, -7.6] },
  { t: 4.0, eye: [-0.3, 1.5, -5.7], look: [-0.78, 1.3, -8.4], fov: 36, tall: [-0.2, 1.45, -7.6] },
  { t: 4.62, eye: [-0.42, 1.5, -5.85], look: [-0.8, 1.3, -8.4], fov: 36, tall: [-0.2, 1.45, -7.6] },
  // On down the hall, with the first room coming into view through its arch.
  { t: 4.84, eye: [-0.9, 1.58, -10.4], look: [-8.2, 1.6, -15.4], fov: 40, tall: [-9.5, 1.8, -14.8] },
  // The rooms: one straight track past the arcade, square on to each room in turn.
  // A pier crosses the frame between rooms, and the words change behind it.
  { t: 5.0, eye: [-2.0, 1.6, -13.4], look: [-10.8, 1.4, -14.2], fov: 38, tall: [-10.8, 1.9, -14.4] },
  { t: 5.3, eye: [-2.6, 1.6, -14.2], look: [-10.8, 1.35, -14.4], fov: 38, tall: [-10.8, 1.9, -14.4] },
  { t: 5.8, eye: [-2.6, 1.6, -14.6], look: [-10.8, 1.35, -14.6], fov: 38, tall: [-10.8, 1.9, -14.4] },
  { t: 6.3, eye: [-2.6, 1.6, -19.0], look: [-10.8, 1.35, -19.2], fov: 38, tall: [-10.8, 1.9, -19.2] },
  { t: 6.8, eye: [-2.6, 1.6, -19.4], look: [-10.8, 1.35, -19.4], fov: 38, tall: [-10.8, 1.9, -19.2] },
  { t: 7.3, eye: [-2.6, 1.6, -23.8], look: [-10.8, 1.35, -24.0], fov: 38, tall: [-10.8, 1.9, -24.0] },
  { t: 7.8, eye: [-2.6, 1.6, -24.2], look: [-10.8, 1.35, -24.2], fov: 38, tall: [-10.8, 1.9, -24.0] },
  { t: 8.0, eye: [2.4, 1.7, -25.1], look: [-7.5, 1.5, -29.7], fov: 46 },
  { t: 8.6, eye: [1.0, 1.7, -27.3], look: [-8, 1.4, -29.7], fov: 46 },
  { t: 9.0, eye: [3.9, 1.2, -32.95], look: [2.8, 0.93, -34.5], fov: 40, tall: [3.12, 0.98, -34.4] },
  { t: 9.6, eye: [3.72, 1.17, -33.1], look: [2.8, 0.93, -34.5], fov: 40, tall: [3.12, 0.98, -34.4] },
  { t: 10.0, eye: [1.0, 1.65, -28.7], look: [-2.0, 2.8, -36.7], fov: 40, tall: [0.2, 2.5, -36.7] },
  { t: 11.0, eye: [0.9, 1.68, -30.3], look: [-1.9, 2.9, -36.7], fov: 40, tall: [0.2, 2.6, -36.7] },
];

export const LAST_ACT = SHOTS[SHOTS.length - 1].t;

function track(pick: (shot: Shot) => number): (t: number) => number {
  return pchip(SHOTS.map((s) => s.t), SHOTS.map(pick));
}

const path = {
  eye: [0, 1, 2].map((i) => track((s) => s.eye[i])),
  look: [0, 1, 2].map((i) => track((s) => s.look[i])),
  tall: [0, 1, 2].map((i) => track((s) => (s.tall ?? s.look)[i])),
  fov: track((s) => s.fov),
};

/** One building, three lights: which one each stretch of the walk is seen in. */
export function lightAt(t: number): LightState {
  if (t < 2.8) return 'day';
  if (t < 8.72) return 'dusk';
  return 'night';
}

/** How much of the building the glasses leave, by the walk: all of it, except at Carry. */
export function massAt(t: number): number {
  return 1 - smoothstep(8.82, 9.05, t) + smoothstep(9.72, 9.92, t);
}

export type Updater = (dt: number, time: number) => boolean;

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(38, 1, 0.1, 400);
  readonly rig: LookRig;
  readonly sky: Sky;
  readonly building: Building;
  /** Where the camera looks, for anything that wants to face you. */
  readonly lookTarget = new Vector3();
  /** The walk's time now, eased toward where the scroll is. */
  time = 0;

  private goal = 0;
  private override: LightState | null = null;
  private scheduled: LightState;
  private reduced = false;
  private readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly sunAim = new Vector3(1, 1, 1);
  private readonly updaters: Updater[] = [];
  private raf = 0;
  /** When the last frame was drawn, on the frames' own clock. NaN after a rest: there is no interval to measure. */
  private last = Number.NaN;
  private massNow = 1;
  /** The film finish, where it is asked for and the browser can carry it. */
  readonly finish: Finish | null;
  private readonly size = { width: 1, height: 1 };

  constructor(canvas: HTMLCanvasElement, start: number) {
    this.time = this.goal = start;
    this.scheduled = lightAt(start);
    this.rig = new LookRig(this.scheduled);

    const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    // Neutral keeps a lit surface at its token colour, which is the point of having tokens.
    renderer.toneMapping = NeutralToneMapping;
    this.renderer = renderer;
    const finish = LOOK_TEST ? new Finish(renderer) : null;
    this.finish = finish?.supported ? finish : null;

    // What the glasses show in place of the building: a stand-in for your own room.
    this.scene.background = new Color(ui.graphite);
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const rig = this.rig;
    this.sky = new Sky(rig, { peakAzimuth: 73, peakElevation: 55, hubAzimuth: 3 });
    this.building = new Building(rig);
    this.scene.add(this.sky.mesh, this.building.group);

    // Light. The sun through the colonnade, and the soft light of sky and coffers.
    const hemisphere = new HemisphereLight(0xffffff, 0xffffff, 1);
    // The tokens say how a surface looks in each light, so the soft light stays near white
    // and only leans toward the sky's colour.
    const skyTone = rig.bind(new Color(), (r) => r.sky.horizon);
    const white = new Color(0xffffff);
    rig.level({ day: 0.6, dusk: 0.4, night: 0.3 }, (v) => {
      hemisphere.color.copy(white).lerp(skyTone, v);
      hemisphere.groundColor.copy(white).lerp(skyTone, v * 0.5).multiplyScalar(0.8);
    });
    rig.level({ day: 1.2, dusk: 1.75, night: 2.3 }, (v) => (hemisphere.intensity = v));
    this.scene.add(hemisphere);

    const sun = this.sun;
    rig.bind(sun.color, (r) => r.sky.sun);
    rig.level({ day: 4.4, dusk: 2.3, night: 0.7 }, (v) => (sun.intensity = v));
    rig.level({ day: 0.8, dusk: 0.86, night: 0.35 }, (v) => (this.sunAim.x = v));
    rig.level({ day: 0.42, dusk: 0.17, night: 0.62 }, (v) => (this.sunAim.y = v));
    rig.level({ day: 0.42, dusk: -0.22, night: -0.7 }, (v) => (this.sunAim.z = v));
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.03;
    const box = sun.shadow.camera;
    box.left = box.bottom = -24;
    box.right = box.top = 24;
    box.near = 1;
    box.far = 160;
    this.scene.add(sun, sun.target);

    rig.level({ day: 0.16, dusk: 0.12, night: 0.08 }, (v) => (this.scene.environmentIntensity = v));
    rig.level({ day: 1.0, dusk: 1.0, night: 1.0 }, (v) => (renderer.toneMappingExposure = v));

    this.pose();
  }

  /** Something that moves with the walk. It returns true while it is still moving. */
  add(updater: Updater): void {
    this.updaters.push(updater);
  }

  /** Where the scroll says the walk is. */
  setGoal(t: number): void {
    this.goal = t;
    this.invalidate();
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  /** Steps the light by hand, as N does in Sirium. It holds until the walk next changes the light. */
  stepLight(): LightState {
    const order: LightState[] = ['day', 'dusk', 'night'];
    this.override = order[(order.indexOf(this.rig.state) + 1) % order.length];
    this.rig.set(this.override, this.reduced);
    this.invalidate();
    return this.override;
  }

  get light(): LightState {
    return this.rig.state;
  }

  get mass(): number {
    return this.massNow;
  }

  resize(width: number, height: number): void {
    this.size.width = width;
    this.size.height = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.pose();
    this.invalidate();
  }

  invalidate(): void {
    if (this.raf) return;
    this.last = Number.NaN;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    // One clock only: a frame's time is compared with the frame before it, never with the time of
    // the event that asked for it, which can be later than the frame's own and run the walk backwards.
    const dt = Number.isNaN(this.last) ? 1 / 60 : clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    let moving = false;

    const gap = this.goal - this.time;
    if (Math.abs(gap) > 0.0004) {
      this.time += this.reduced ? gap : gap * approach(dt, 0.085);
      moving = true;
    } else {
      this.time = this.goal;
    }

    const scheduled = lightAt(this.time);
    if (scheduled !== this.scheduled) {
      this.scheduled = scheduled;
      this.override = null;
    }
    this.rig.set(this.override ?? scheduled, this.reduced);
    moving = this.rig.update(dt) || moving;

    this.pose();
    for (const update of this.updaters) moving = update(dt, now / 1000) || moving;

    // The finish belongs to the trading room for now: it comes up as you turn to the room and goes as you leave.
    const finished = FINISH_EVERYWHERE ? 1 : smoothstep(4.66, 4.9, this.time) * (1 - smoothstep(5.9, 6.1, this.time));
    if (this.finish && finished > 0.002) this.finish.render(this.renderer, this.scene, this.camera, finished);
    else this.renderer.render(this.scene, this.camera);
    // Still moving: draw the next frame, and keep this one's time to measure it by.
    if (moving && !this.raf) this.raf = requestAnimationFrame(this.frame);
  };

  private pose(): void {
    const t = this.time;
    const camera = this.camera;
    camera.position.set(path.eye[0](t), path.eye[1](t), path.eye[2](t));
    // A tall window puts the words under the subject, so it looks straight at the subject
    // and lifts it into the upper part of the frame, as a shift lens would.
    const tall = 1 - smoothstep(0.85, 0.98, camera.aspect);
    this.lookTarget.set(
      lerp(path.look[0](t), path.tall[0](t), tall),
      lerp(path.look[1](t), path.tall[1](t), tall),
      lerp(path.look[2](t), path.tall[2](t), tall),
    );
    camera.lookAt(this.lookTarget);
    // A narrow window sees less of the room at the same angle, so open it a little.
    const narrow = Math.max(0, 1.5 - camera.aspect);
    const fov = path.fov(t) * (1 + narrow * 0.55);
    const shift = 0.44 * tall;
    if (shift > 0.001) {
      const { width, height } = this.size;
      camera.fov = (Math.atan(Math.tan((fov * Math.PI) / 360) * (1 + shift)) * 360) / Math.PI;
      camera.setViewOffset(width, height * (1 + shift), 0, height * shift, width, height);
    } else {
      camera.fov = fov;
      if (camera.view?.enabled) camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();

    // The glasses.
    const mass = massAt(t);
    if (mass !== this.massNow) {
      this.massNow = mass;
      this.building.setMass(mass);
      this.sky.setOpacity(mass);
      this.sun.castShadow = mass > 0.5;
    }

    // The sun, and a shadow box that travels with you.
    const direction = this.sky.sunDirection.copy(this.sunAim).normalize();
    const snap = 2;
    const cx = Math.round((camera.position.x * 0.5 + this.lookTarget.x * 0.5) / snap) * snap;
    const cz = Math.round((camera.position.z * 0.5 + this.lookTarget.z * 0.5) / snap) * snap;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx, 0, cz).addScaledVector(direction, 80);
  }
}
