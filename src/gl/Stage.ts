import {
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { approach, clamp, lerp, pchip, smoothstep } from '../math';
import { Finish } from './look/Finish';
import { ui, type LightState } from '../tokens';
import { LookRig } from './look/LookRig';
import { Building } from './world/Building';
import { Sky } from './world/Sky';

/**
 * The walk. Time is measured in acts: 0 the approach, 1 enter, 2 see, 3 ask,
 * 4 the mind, 5 the trading floor, 6 the shop, 7 the idea room, 8 more doors,
 * 9 yours, 10 carry, 11 the ring. Scroll sets the time; nothing else does.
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
  // The approach: the door from the forecourt, then square on to it.
  { t: 0.0, eye: [-3.2, 1.25, 21], look: [-1.8, 2.4, 10], fov: 37, tall: [0, 3.4, 10] },
  { t: 0.55, eye: [-1.4, 1.32, 18], look: [-0.55, 2.1, 10], fov: 38, tall: [0, 3.1, 10] },
  { t: 1.0, eye: [0, 1.38, 15.9], look: [0, 1.9, 9], fov: 43 },
  // Enter: up the steps and through the low vault.
  { t: 1.2, eye: [0, 1.45, 12.6], look: [0, 1.75, 2], fov: 42 },
  { t: 1.38, eye: [0, 1.62, 8.0], look: [0, 1.9, -6], fov: 44 },
  { t: 1.47, eye: [0, 1.62, 3.4], look: [0, 6.5, -6.4], fov: 52 },
  // The hall opens overhead. Stand under the eye and look straight up, long enough to take it in, turning a little.
  { t: 1.55, eye: [-1.0, 1.62, -1.7], look: [-0.5, 16.8, -6.0], fov: 62, tall: [0, 16.8, -6.4] },
  { t: 1.66, eye: [-0.2, 1.62, -2.3], look: [-0.5, 16.8, -6.1], fov: 62, tall: [0, 16.8, -6.4] },
  { t: 1.77, eye: [0.7, 1.62, -2.1], look: [-0.5, 16.8, -6.0], fov: 62, tall: [0, 16.8, -6.4] },
  // Then down again, to the hall at eye level: the stair to trading on the left, the shop ahead, the garden on the right.
  { t: 1.86, eye: [0.5, 1.62, 0.6], look: [-1.2, 2.6, -16], fov: 58, tall: [0, 2.6, -16] },
  { t: 2.0, eye: [0.7, 1.62, -0.2], look: [-1.0, 2.4, -16], fov: 56, tall: [0, 2.4, -16] },
  // See: down to the table, where the whole headquarters stands in small.
  { t: 2.3, eye: [1.5, 2.05, -2.4], look: [0.85, 1.25, -6.6], fov: 44, tall: [0, 1.3, -6.4] },
  { t: 2.62, eye: [1.7, 2.26, -3.3], look: [0.75, 1.2, -6.7], fov: 40, tall: [0, 1.3, -6.4] },
  { t: 2.88, eye: [1.2, 2.1, -3.7], look: [0.7, 1.25, -6.6], fov: 40, tall: [0, 1.3, -6.4] },
  // Ask: the Steward, before the west wall, the stair to the trading floor beside it.
  { t: 3.06, eye: [-1.9, 1.6, -3.4], look: [-9.6, 0.62, -5.2], fov: 42, tall: [-6.0, 1.06, -3.4] },
  { t: 3.62, eye: [-2.1, 1.6, -3.5], look: [-9.6, 0.62, -5.1], fov: 42, tall: [-6.0, 1.06, -3.4] },
  // The mind: closer.
  { t: 4.0, eye: [-3.9, 1.5, -2.9], look: [-9.6, 1.3, -2.6], fov: 36, tall: [-6.0, 1.45, -3.4] },
  { t: 4.62, eye: [-4.0, 1.5, -3.0], look: [-9.6, 1.3, -2.65], fov: 36, tall: [-6.0, 1.45, -3.4] },
  // The trading floor: down the stair in the hub's floor, out onto the gallery, once round the table.
  { t: 4.78, eye: [0.2, 1.6, -3.3], look: [-9.6, 0.6, -5.2], fov: 40 },
  { t: 4.9, eye: [-1.7, 1.6, -5.6], look: [-12, -3.0, -6.4], fov: 42 },
  { t: 5.0, eye: [-3.6, 1.6, -6.4], look: [-13.2, -4.8, -6.4], fov: 46 },
  { t: 5.1, eye: [-8.4, -1.4, -6.4], look: [-20.4, -6.2, -6.4], fov: 46 },
  { t: 5.18, eye: [-12.6, -4.0, -6.4], look: [-20.4, -6.2, -6.0], fov: 50 },
  { t: 5.25, eye: [-14.2, -4.38, -6.3], look: [-20.4, -6.1, -4.6], fov: 52, tall: [-20.4, -5.7, -6.4] },
  { t: 5.35, eye: [-15.9, -4.65, -10.6], look: [-19.72, -5.9, -5.67], fov: 50, tall: [-20.4, -5.6, -6.4] },
  { t: 5.45, eye: [-20.6, -4.8, -11.9], look: [-18.9, -5.8, -6.4], fov: 48, tall: [-20.4, -5.5, -6.4] },
  { t: 5.54, eye: [-24.7, -4.8, -10.5], look: [-19.4, -5.8, -7.4], fov: 48, tall: [-20.4, -5.5, -6.4] },
  { t: 5.62, eye: [-25.9, -4.8, -6.2], look: [-20.4, -5.8, -7.9], fov: 48, tall: [-20.4, -5.5, -6.4] },
  { t: 5.7, eye: [-24.4, -4.8, -2.2], look: [-21.3, -5.8, -7.3], fov: 46, tall: [-20.4, -5.5, -6.4] },
  { t: 5.78, eye: [-21.2, -4.8, -1.0], look: [-20.8, -5.85, -6.4], fov: 44, tall: [-19.6, -5.5, -6.4] },
  { t: 5.86, eye: [-20.4, -4.78, -1.05], look: [-20.6, -5.85, -6.4], fov: 44, tall: [-19.4, -5.5, -6.4] },
  { t: 5.92, eye: [-15.6, -4.5, -4.6], look: [-13.2, -4.0, -6.4], fov: 46 },
  // Up the stair to the hub again, the garden beyond its columns; then south, to the shop.
  { t: 5.97, eye: [-12.8, -4.1, -6.4], look: [-3.6, 1.2, -6.4], fov: 46 },
  { t: 6.03, eye: [-8.4, -1.4, -6.4], look: [0, 2.2, -6.4], fov: 46 },
  { t: 6.09, eye: [-3.2, 1.62, -6.6], look: [9.6, 2.6, -7.4], fov: 48 },
  { t: 6.17, eye: [-1.4, 1.62, -11.4], look: [0, 2.3, -43.6], fov: 40 },
  { t: 6.25, eye: [0, 1.6, -17.6], look: [0, 2.4, -43.6], fov: 44 },
  { t: 6.34, eye: [0.4, 1.62, -21.4], look: [1.8, 2.5, -43.6], fov: 52, tall: [0, 2.5, -43.6] },
  // The order that stopped, and the agent beside it: stand over it for a moment.
  { t: 6.46, eye: [0.8, 1.6, -25.4], look: [0.5, 1.2, -31.0], fov: 48, tall: [-0.55, 0.9, -29.6] },
  { t: 6.52, eye: [1.1, 1.6, -25.9], look: [0.25, 0.7, -30.2], fov: 44, tall: [-0.55, 0.8, -29.6] },
  { t: 6.62, eye: [1.0, 1.55, -26.3], look: [0.25, 0.7, -30.3], fov: 44, tall: [-0.55, 0.8, -29.6] },
  { t: 6.7, eye: [0.8, 1.62, -31.6], look: [2.2, 2.5, -43.6], fov: 44, tall: [0, 2.9, -43.6] },
  { t: 6.8, eye: [0.6, 1.62, -33.4], look: [2.4, 2.6, -43.6], fov: 40, tall: [0, 2.9, -43.6] },
  { t: 6.92, eye: [2.2, 1.62, -34.0], look: [13.9, 3.4, -34], fov: 44 },
  // The idea room: across the walk, in under the gallery, and up.
  { t: 7.0, eye: [5.4, 1.62, -34.0], look: [13.9, 4.2, -35.4], fov: 46, tall: [13.9, 4.6, -34] },
  { t: 7.12, eye: [8.0, 1.55, -34.0], look: [13.9, 1.7, -34], fov: 46 },
  { t: 7.2, eye: [10.2, 1.55, -34.1], look: [14.4, 2.2, -33], fov: 48 },
  { t: 7.32, eye: [11.8, 1.58, -35.4], look: [13.9, 5.0, -29.2], fov: 54 },
  { t: 7.46, eye: [13.4, 1.5, -37.9], look: [13.9, 5.8, -29.2], fov: 54 },
  { t: 7.62, eye: [13.9, 1.5, -38.0], look: [13.9, 6.6, -29.2], fov: 54 },
  { t: 7.78, eye: [14.2, 1.5, -37.2], look: [13.9, 11.5, -31.0], fov: 58 },
  { t: 7.9, eye: [15.8, 1.55, -34.3], look: [26, 2.4, -34], fov: 48 },
  // More doors: out to the row, and south along it, square on to each room in turn.
  { t: 8.0, eye: [19.1, 1.55, -34.0], look: [30, 2.3, -34.2], fov: 46 },
  { t: 8.14, eye: [22.3, 1.62, -34.4], look: [30.4, 1.9, -33], fov: 44, tall: [30.4, 2.4, -34] },
  { t: 8.25, eye: [22.5, 1.62, -34.6], look: [30.4, 1.9, -33.1], fov: 44, tall: [30.4, 2.4, -34] },
  { t: 8.36, eye: [22.4, 1.62, -40.2], look: [30.4, 1.9, -39], fov: 44, tall: [30.4, 2.4, -40] },
  { t: 8.46, eye: [22.6, 1.62, -40.4], look: [30.4, 1.9, -39.1], fov: 44, tall: [30.4, 2.4, -40] },
  { t: 8.58, eye: [22.4, 1.62, -46.2], look: [30.4, 1.9, -45], fov: 44, tall: [30.4, 2.4, -46] },
  { t: 8.68, eye: [22.6, 1.62, -46.4], look: [30.4, 1.9, -45.1], fov: 44, tall: [30.4, 2.4, -46] },
  { t: 8.8, eye: [22.4, 1.62, -52.2], look: [30.4, 1.9, -51], fov: 44, tall: [30.4, 2.4, -52] },
  { t: 8.89, eye: [22.6, 1.62, -52.4], look: [30.4, 1.9, -51.1], fov: 44, tall: [30.4, 2.4, -52] },
  // Yours: stand back from the last arch, its name over it; then in through its bay, to the hall behind the row.
  { t: 9.0, eye: [20.6, 1.62, -57.8], look: [30.0, 3.7, -58.0], fov: 54, tall: [30.0, 3.4, -58] },
  { t: 9.1, eye: [28.6, 1.62, -58.2], look: [51.2, 3.0, -57.6], fov: 52, tall: [51.2, 3.8, -58] },
  // Stand at the mouth of it and look down its length while the room is drawn: the plan on the floor, then up.
  { t: 9.2, eye: [34.6, 1.62, -58.6], look: [51.2, 2.2, -55.8], fov: 58, tall: [51.2, 3.4, -58] },
  { t: 9.36, eye: [35.0, 1.62, -58.7], look: [51.2, 2.6, -55.7], fov: 58, tall: [51.2, 3.6, -58] },
  { t: 9.56, eye: [35.6, 1.62, -58.8], look: [51.2, 4.2, -55.6], fov: 58, tall: [51.2, 4.4, -58] },
  { t: 9.7, eye: [36.2, 1.62, -58.9], look: [51.2, 3.9, -55.5], fov: 55, tall: [51.2, 4.2, -58] },
  { t: 9.76, eye: [36.2, 1.62, -58.9], look: [51.2, 3.9, -55.5], fov: 55, tall: [51.2, 4.2, -58] },
  // And out the way you came, to see it whole behind its arch, under its new name.
  { t: 9.94, eye: [20.4, 1.62, -58.6], look: [30.0, 3.7, -58.0], fov: 54, tall: [30.0, 3.4, -58] },
  // Carry: your desk, in the glasses.
  { t: 10.1, eye: [22.3, 1.49, -61.55], look: [20.52, 0.86, -63.46], fov: 40, tall: [20.95, 0.98, -63.7] },
  { t: 10.7, eye: [22.15, 1.41, -61.65], look: [20.52, 0.86, -63.46], fov: 40, tall: [20.95, 0.98, -63.7] },
  // The ring, through the last arch.
  { t: 11.0, eye: [19.0, 1.65, -58.0], look: [16.0, 2.8, -66.0], fov: 40, tall: [18.2, 2.5, -66.0] },
  { t: 12.0, eye: [18.9, 1.68, -59.6], look: [16.1, 2.9, -66.0], fov: 40, tall: [18.2, 2.6, -66.0] },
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
  if (t < 2.9) return 'day';
  if (t < 7.6) return 'dusk';
  return 'night';
}

/** How much of the building the glasses leave, by the walk: all of it, except at Carry. */
export function massAt(t: number): number {
  return 1 - smoothstep(9.97, 10.1, t) + smoothstep(10.74, 10.94, t);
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
  private study?: Texture<HTMLImageElement>;
  private readonly graphite = new Color(ui.graphite);
  private film: Finish | null = null;
  private readonly size = { width: 1, height: 1 };

  constructor(canvas: HTMLCanvasElement, start: number) {
    this.time = this.goal = start;
    this.scheduled = lightAt(start);
    this.rig = new LookRig(this.scheduled);

    const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // Neutral keeps a lit surface at its token colour, which is the point of having tokens.
    renderer.toneMapping = NeutralToneMapping;
    this.renderer = renderer;
    if (new URLSearchParams(location.search).has('film')) {
      const film = new Finish(renderer);
      this.film = film.supported ? film : null;
    }

    // What the glasses show in place of the building: a stand-in for your own room.
    this.scene.background = this.graphite;
    new TextureLoader().load('/orbital/study.webp', texture => {
      texture.colorSpace = SRGBColorSpace;
      this.study = texture;
      this.invalidate();
    });
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const rig = this.rig;
    this.sky = new Sky(rig, { peakAzimuth: 73, peakElevation: 55, hubAzimuth: 3 });
    // Warm diffuse light in the distance separates the long enfilade of arches.
    const air = this.scene.fog = new FogExp2(0xffffff, 0.014);
    const horizon = rig.bind(new Color(), r => r.sky.horizon);
    rig.level({ day: 0.54, dusk: 0.24, night: 0.23 }, gain => air.color.copy(horizon).multiplyScalar(gain));
    this.building = new Building(rig, () => this.invalidate());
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
    rig.level({ day: 0.84, dusk: 1.36, night: 1.9 }, (v) => (hemisphere.intensity = v));
    this.scene.add(hemisphere);

    const sun = this.sun;
    rig.bind(sun.color, (r) => r.sky.sun);
    rig.level({ day: 5.35, dusk: 3.2, night: 0.7 }, (v) => (sun.intensity = v));
    rig.level({ day: 0.8, dusk: 0.86, night: 0.35 }, (v) => (this.sunAim.x = v));
    rig.level({ day: 0.32, dusk: 0.17, night: 0.62 }, (v) => (this.sunAim.y = v));
    rig.level({ day: 0.42, dusk: -0.22, night: -0.7 }, (v) => (this.sunAim.z = v));
    sun.castShadow = true;
    const shadowSize = innerWidth < 800 ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.radius = 2;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.03;
    const box = sun.shadow.camera;
    box.left = box.bottom = -38;
    box.right = box.top = 38;
    box.near = 1;
    box.far = 200;
    this.scene.add(sun, sun.target);

    rig.level({ day: 0.23, dusk: 0.16, night: 0.1 }, (v) => (this.scene.environmentIntensity = v));
    rig.level({ day: 1.0, dusk: 1.0, night: 1.0 }, (v) => (renderer.toneMappingExposure = v));

    this.pose();
  }

  /** Something that moves with the walk. It returns true while it is still moving. */
  add(updater: Updater): void {
    this.updaters.push(updater);
  }

  /** Where the scroll says the walk is. */
  setGoal(t: number, cut = false): void {
    if (cut) this.time = t;
    this.goal = t;
    this.invalidate();
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  /** Steps the light by hand, as N does in Sirium. It holds until the walk next changes the light. */
  stepLight(): LightState {
    const order: LightState[] = ['day', 'dusk', 'night'];
    return this.setLight(order[(order.indexOf(this.rig.state) + 1) % order.length]);
  }

  setLight(light: LightState): LightState {
    this.override = light;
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
    // Cap fragment work on Retina displays and avoid reallocating render targets on scroll.
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(3_000_000 / (width * height)));
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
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

    // Behind the opaque opening there is no reason to spend GPU time drawing the building.
    if (this.time >= .56) {
      if (this.film) this.film.render(this.renderer, this.scene, this.camera, 1);
      else this.renderer.render(this.scene, this.camera);
    }
    // Still moving: draw the next frame, and keep this one's time to measure it by.
    if (moving && !this.raf) this.raf = requestAnimationFrame(this.frame);
  };

  private pose(): void {
    const t = this.time;
    const camera = this.camera;
    this.building.atrium.show(t);
    camera.position.set(path.eye[0](t), path.eye[1](t), path.eye[2](t));
    // A tall window puts the words under the subject, so it looks straight at the subject
    // and lifts it into the upper part of the frame, as a shift lens would.
    const tall = 1 - smoothstep(0.95, 1.06, camera.aspect);
    this.lookTarget.set(
      lerp(path.look[0](t), path.tall[0](t), tall),
      lerp(path.look[1](t), path.tall[1](t), tall),
      lerp(path.look[2](t), path.tall[2](t), tall),
    );
    camera.lookAt(this.lookTarget);
    // A narrow window sees less of the room at the same angle, so open it a little.
    const narrow = Math.max(0, 1.5 - camera.aspect);
    const desk = 1 - massAt(t);
    const fov = path.fov(t) * (1 + narrow * (0.55 + 0.6 * desk * tall));
    const shift = 0.39 * tall;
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

    if (this.study && mass < 1) {
      const aspect = camera.aspect / (this.study.image.width / this.study.image.height);
      this.study.repeat.set(Math.min(1, aspect), Math.min(1, 1 / aspect));
      this.study.offset.set((1 - this.study.repeat.x) * .53, (1 - this.study.repeat.y) / 2);
      this.scene.background = this.study;
    } else this.scene.background = this.graphite;

    // The sun, and a shadow box that travels with you.
    const direction = this.sky.sunDirection.copy(this.sunAim).normalize();
    const snap = 2;
    const cx = Math.round((camera.position.x * 0.5 + this.lookTarget.x * 0.5) / snap) * snap;
    const cz = Math.round((camera.position.z * 0.5 + this.lookTarget.z * 0.5) / snap) * snap;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx, 0, cz).addScaledVector(direction, 100);
  }
}
