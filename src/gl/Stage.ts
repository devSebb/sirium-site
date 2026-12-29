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
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { approach, clamp, lerp, pchip, smoothstep } from '../math';
import { Finish } from './look/Finish';
import { ui, type LightState } from '../tokens';
import { LookRig } from './look/LookRig';
import { Building } from './world/Building';
import { Grove } from './world/Grove';
import { Acropolis } from './world/Acropolis';
import { Portico } from './world/Portico';
import { Water } from './world/Water';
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
  // Cross the pool, line up with the portico, then look down the colonnade.
  { t: 0, eye: [-13.35, 1.05, 47.0], look: [-6.65, 4.4, 26], fov: 41.6, tall: [-1.96, 4.12, 26] },
  { t: 0.38, eye: [-10.84, 1.17, 44.3], look: [-6.15, 3.63, 26], fov: 41, tall: [-0.92, 3.58, 26] },
  { t: 0.68, eye: [-3.75, 1.36, 36.7], look: [-1.1, 2.84, 26], fov: 43, tall: [0, 3.16, 26] },
  { t: 0.88, eye: [-0.6, 1.42, 31.5], look: [-0.25, 2.55, 25], fov: 48 },
  { t: 1, eye: [0, 1.55, 26.8], look: [-0.62, 2.3, 16.8], fov: 49, tall: [0, 2.1, 16.8] },
  { t: 1.18, eye: [0, 1.61, 18.6], look: [-1.36, 1.92, 10], fov: 45, tall: [0, 2, 10] },
  { t: 1.29, eye: [0, 1.62, 13.8], look: [-1.16, 1.85, 6], fov: 42, tall: [0, 1.9, 6] },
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
  { t: 4.0, eye: [-3.9, 1.5, -2.9], look: [-9.6, 1.3, -2.91], fov: 36, tall: [-6.0, 1.45, -3.4] },
  { t: 4.62, eye: [-4.0, 1.5, -3.0], look: [-9.6, 1.3, -2.96], fov: 36, tall: [-6.0, 1.45, -3.4] },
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
  { t: 10.1, eye: [22.49, 1.47, -61.64], look: [20.57, 0.84, -63.365], fov: 41, tall: [20.95, 0.98, -63.7] },
  { t: 10.7, eye: [22.36, 1.35, -61.71], look: [20.57, 0.84, -63.365], fov: 41, tall: [20.95, 0.98, -63.7] },
  // Leave through the last aperture, rise above the balcony, look back across the campus.
  { t: 10.88, eye: [19.25, 1.63, -59.7], look: [17.8, 2.3, -66], fov: 44 },
  { t: 11, eye: [18.1, 1.64, -62.2], look: [17.98, 2.25, -69], fov: 48 },
  { t: 11.14, eye: [18, 1.76, -67.5], look: [17.14, 2.9, -78], fov: 51 },
  { t: 11.26, eye: [18, 3.1, -71.8], look: [10, 5.1, -81], fov: 56 },
  { t: 11.39, eye: [23.2, 9, -78.9], look: [6, 7.3, -76], fov: 57 },
  { t: 11.52, eye: [35.6, 20, -86.8], look: [13.5, 7.8, -56.7], fov: 56, tall: [13, 7.5, -51] },
  { t: 11.7, eye: [69, 36, -127], look: [37, 8.2, -24], fov: 51, tall: [11, 6.2, -29] },
  { t: 12, eye: [90, 38, -134], look: [44, 8.2, -21], fov: 48, tall: [12, 6.3, -28] },
];

export const LAST_ACT = SHOTS[SHOTS.length - 1].t;

function track(pick: (shot: Shot) => number): (t: number) => number {
  return pchip(
    SHOTS.map((s) => s.t),
    SHOTS.map(pick),
  );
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

/** Steward scale and instrument handoff between the physical rooms and the XR desk. */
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
  readonly portico: Portico;
  private readonly roofs: Acropolis;
  private readonly grove: Grove;
  readonly water: Water;
  readonly building: Building;
  /** Where the camera looks, for anything that wants to face you. */
  readonly lookTarget = new Vector3();
  /** The walk's time now, eased toward where the scroll is. */
  time = 0;

  private goal = 0;
  private override: LightState | null = null;
  private reduced = false;
  private readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly sunAim = new Vector3(1, 1, 1);
  private readonly updaters: Updater[] = [];
  private raf = 0;
  private sized = false;
  /** When the last frame was drawn, on the frames' own clock. NaN after a rest: there is no interval to measure. */
  private last = Number.NaN;
  private massNow = 1;
  private elapsed = 0;
  private readonly pointer = new Vector3();
  private readonly offset = new Vector3();
  private quality = 1;
  private sampleCount = 0;
  private sampleDuration = 0;
  private fastWindows = 0;
  private lastFrame = -1;
  private lastLightChanging = false;
  private readonly graphite = new Color(ui.graphite);
  private film: Finish | null = null;
  private readonly size = { width: 1, height: 1 };

  constructor(canvas: HTMLCanvasElement, start: number) {
    this.time = this.goal = start;
    this.rig = new LookRig(lightAt(start));

    const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // Neutral keeps a lit surface at its token colour, which is the point of having tokens.
    renderer.toneMapping = NeutralToneMapping;
    this.renderer = renderer;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    if (new URLSearchParams(location.search).has('film')) {
      const film = new Finish(renderer);
      film.focus.set(0.45, 0.12, 70, 200);
      film.softness = 0.0019;
      film.glow = 0.55;
      film.grain = 0.018;
      this.film = film.supported ? film : null;
    }

    this.scene.background = this.graphite;
    const pmrem = new PMREMGenerator(renderer);
    const studio = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(studio, 0.04).texture;
    studio.dispose();
    pmrem.dispose();

    const rig = this.rig;
    this.sky = new Sky(rig, { peakAzimuth: 76, peakElevation: 22, hubAzimuth: -47 });
    // Warm diffuse light in the distance separates the long enfilade of arches.
    const air = (this.scene.fog = new FogExp2(0xffffff, 0.014));
    const horizon = rig.bind(new Color(), (r) => r.sky.horizon);
    rig.level({ day: 0.54, dusk: 0.24, night: 0.23 }, (gain) => air.color.copy(horizon).multiplyScalar(gain));
    this.building = new Building(rig);
    this.roofs = new Acropolis(rig, this.building);
    this.grove = new Grove(rig, this.building);
    this.scene.add(this.roofs.group, this.grove.group);
    this.portico = new Portico(rig, this.building);
    this.water = new Water(rig, this.sky.sunDirection);
    this.scene.add(this.sky.mesh, this.building.group, this.portico.group, this.water.sea, this.water.mirror);
    this.portico.loaded.then(() => this.invalidate());

    // Light. The sun through the colonnade, and the soft light of sky and coffers.
    const hemisphere = new HemisphereLight(0xffffff, 0xffffff, 1);
    // The tokens say how a surface looks in each light, so the soft light stays near white
    // and only leans toward the sky's colour.
    const skyTone = rig.bind(new Color(), (r) => r.sky.horizon);
    const white = new Color(0xffffff);
    rig.level({ day: 0.6, dusk: 0.4, night: 0.3 }, (v) => {
      hemisphere.color.copy(white).lerp(skyTone, v);
      hemisphere.groundColor
        .copy(white)
        .lerp(skyTone, v * 0.5)
        .multiplyScalar(0.8);
    });
    rig.level({ day: 0.84, dusk: 1.36, night: 1.9 }, (v) => (hemisphere.intensity = v));
    this.scene.add(hemisphere);

    const sun = this.sun;
    rig.bind(sun.color, (r) => r.sky.sun);
    rig.level({ day: 5.35, dusk: 3.2, night: 0.7 }, (v) => (sun.intensity = v));
    rig.level({ day: 0.84, dusk: 0.86, night: 0.35 }, (v) => (this.sunAim.x = v));
    rig.level({ day: 0.32, dusk: 0.17, night: 0.62 }, (v) => (this.sunAim.y = v));
    rig.level({ day: 0.48, dusk: 0.14, night: -0.7 }, (v) => (this.sunAim.z = v));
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

  parallax(x: number, y: number): void {
    this.pointer.set(clamp(x, -1, 1), clamp(y, -1, 1), 0);
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  /** Steps the light by hand, as N does in Sirium. A manual choice stays in force for the rest of the visit. */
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
    this.sized = true;
    this.size.width = width;
    this.size.height = height;
    // Cap fragment work on Retina displays and avoid reallocating render targets on scroll.
    const ratio = this.quality * Math.min(devicePixelRatio, 2, Math.sqrt(2_700_000 / (width * height)));
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.pose();
    this.invalidate();
  }

  /** Adapt only the scene resolution. Leave type, controls and chapter measurements at native resolution. */
  private budget(interval: number): void {
    if (this.reduced || interval <= 0 || interval > 0.28) return;
    this.sampleDuration += interval;
    if (++this.sampleCount < 60) return;
    const fps = this.sampleCount / this.sampleDuration;
    this.sampleDuration = this.sampleCount = 0;
    this.fastWindows = fps > 54 ? this.fastWindows + 1 : 0;
    const next = fps < 28 ? Math.max(0.7, this.quality - 0.15) : this.fastWindows >= 4 ? Math.min(1, this.quality + 0.15) : this.quality;
    if (next === this.quality) return;
    this.fastWindows = 0;
    this.quality = next;
    this.resize(this.size.width, this.size.height);
  }

  invalidate(): void {
    // Assets and fonts can settle before the character is ready. In that
    // case the first resize draws everything together. A failed load that
    // falls back to the illustrated page never starts a detached render loop.
    if (this.raf || !this.sized) return;
    this.last = Number.NaN;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    // One clock only: a frame's time is compared with the frame before it, never with the time of
    // the event that asked for it, which can be later than the frame's own and run the walk backwards.
    const interval = Number.isNaN(this.last) ? 1 / 60 : (now - this.last) / 1000;
    const dt = clamp(interval, 0, 0.066);
    this.budget(interval);
    this.last = now;
    let moving = false;

    const gap = this.goal - this.time;
    if (Math.abs(gap) > 0.0004) {
      this.time += this.reduced ? gap : gap * approach(dt, 0.085);
      moving = true;
    } else {
      this.time = this.goal;
    }

    // Reuse shadows while stopped, except where the visitor can change the room geometry.
    const lighting = this.rig.state;
    const scheduled = lightAt(this.time);
    this.rig.set(this.override ?? scheduled, this.reduced);
    const changing = this.rig.update(dt);
    this.renderer.shadowMap.needsUpdate =
      this.reduced ||
      changing ||
      (this.time >= 9.1 && this.time <= 9.96) ||
      this.lastLightChanging ||
      lighting !== this.rig.state ||
      this.lastFrame !== this.time;
    this.lastLightChanging = changing;
    this.lastFrame = this.time;
    moving = changing || moving;

    if (!this.reduced) {
      this.elapsed += dt;
      this.offset.lerp(this.pointer, approach(dt, 0.21));
    }
    this.pose();
    for (const update of this.updaters) moving = update(dt, now / 1000) || moving;

    if (this.film) this.film.render(this.renderer, this.scene, this.camera, 1);
    else this.renderer.render(this.scene, this.camera);
    if (!this.reduced && (this.time < 1.4 || this.time > 10.75)) moving = true;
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
    if (!this.reduced) {
      const drift = 1 - smoothstep(0.06, 0.7, t) + smoothstep(11.55, 11.99, t);
      const entrance = 1 - smoothstep(0.04, 0.55, t);
      camera.position.x += this.offset.x * 0.19 * entrance;
      camera.position.y -= this.offset.y * 0.083 * entrance;
      camera.position.x += Math.sin(this.elapsed * 0.22) * drift * 0.085;
      camera.position.y += Math.sin(this.elapsed * 0.36) * drift * 0.028;
    }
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

    // The miniature instruments join the desk. The building, sky and sun remain in place.
    this.massNow = massAt(t);
    this.building.setDesk(1 - this.massNow);
    this.building.lightWalk(camera.position, this.lookTarget);
    (this.scene.fog as FogExp2).density = 0.014 - 0.007 * (1 - smoothstep(0.1, 1.45, t)) - 0.0096 * smoothstep(11.1, 11.63, t);
    this.sky.update(this.elapsed);
    this.portico.update(t, this.elapsed);
    this.roofs.update(t, this.elapsed);
    this.grove.update(t, this.elapsed);
    this.water.update(t, this.elapsed, this.reduced || this.renderer.shadowMap.needsUpdate);

    // The sun, and a shadow box that travels with you.
    const direction = this.sky.sunDirection.copy(this.sunAim).normalize();
    const aerial = smoothstep(11.28, 11.64, t);
    const extent = 30 + 48 * aerial;
    const box = this.sun.shadow.camera;
    if (box.top !== extent) {
      box.left = box.bottom = -extent;
      box.right = box.top = extent;
      box.updateProjectionMatrix();
    }
    const snap = 2;
    const cx = Math.round((camera.position.x * 0.5 + this.lookTarget.x * 0.5) / snap) * snap;
    const cz = Math.round((camera.position.z * 0.5 + this.lookTarget.z * 0.5) / snap) * snap;
    this.sun.target.position.set(lerp(cx, 13, aerial), 0, lerp(cz, -24, aerial));
    this.sun.position.copy(this.sun.target.position).addScaledVector(direction, 100);
  }
}
