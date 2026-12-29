import { Color, Vector3 } from 'three';
import { clamp, pchip, smoothstep } from '../math';
import type { Stage } from './Stage';
import type { Study } from './auditions/cast';
import type { Understudy } from './candidates/roster';
import { glowTexture } from './candidates/kit';
import { AGENT_COUNT, Attendants, STANDING } from './steward/Attendants';
import { Companion, HEART, STATE_WORD, type StewardState } from './steward/Companion';
import { PLAN } from './world/Building';
import { HALL } from './world/Plan';
import { DeskSet } from './world/DeskSet';
import { Doors, RELEASE_SHIPPING } from './world/Doors';
import { IdeaRoom } from './world/IdeaRoom';
import { Model, type RoomName } from './world/Model';
import { Shop } from './world/Shop';
import { TradingFloor } from './world/TradingFloor';
import { YourRoom } from './world/YourRoom';

/**
 * Who is where, when. The Steward goes where you go; its agents go where
 * they are sent; each room's instrument moves as you move through the room.
 * All of it follows the walk's time, and your own presses.
 */
interface Mark {
  t: number;
  at: [number, number, number];
  scale: number;
}

const DESK = PLAN.desk;
/** Where it stands on your desk: at the front, clear of what stands behind it. */
const DOCK: [number, number, number] = [DESK.x + 0.72, DESK.top, DESK.z + 0.22];
const LEVEL = PLAN.trading.level;
const PIT = LEVEL - PLAN.trading.tiers * PLAN.trading.drop;
const RIM = PIT + PLAN.trading.drop;
const GALLERY = PLAN.idea.gallery;
/** Before the row of doors it keeps a little ahead of you. */
const ROW = PLAN.doors.face - 1.1;
/** Just inside an arch of the row, to its near side. */
const BAY = PLAN.doors.face + 1;
/** Where it stands in the empty hall: ahead of you and to the left, clear of whatever is drawn. */
const STAND: [number, number, number] = [HALL.west + 6.6, 0, HALL.axis - 1.87];
/** The room you ask for: when its drawing begins and ends, and when it has become solid. */
const DRAWN = { from: 9.21, to: 9.56, solid: 9.7 };

const MARKS: Mark[] = [
  // At the door, then ahead of you through the vault.
  { t: 0, at: [-.39, 0, 26.38], scale: 1 },
  { t: 0.52, at: [-.16, 0, 26.22], scale: 1 },
  { t: 0.78, at: [0.34, 0, 24.4], scale: 1 },
  { t: 1, at: [0.66, 0, 20.9], scale: 1 },
  { t: 1.18, at: [0.82, 0, 13.3], scale: 1 },
  { t: 1.29, at: [0.4, 0, 8.5], scale: 1 },
  { t: 1.4, at: [0.9, 0, 2.6], scale: 1 },
  // Into the hall, to stand on the left while you look about; then by the table.
  { t: 1.6, at: [-1.4, 0, -5.52], scale: 1 },
  { t: 2.02, at: [-1.4, 0, -5.52], scale: 1 },
  { t: 2.2, at: [-1.75, 0, -8.26], scale: 1.34 },
  { t: 2.88, at: [-1.75, 0, -8.26], scale: 1.34 },
  // Below the wall dial. Ease back as the camera approaches for the model choice.
  { t: 3.04, at: [-6.04, 0, -3.34], scale: 1.18 },
  { t: 3.68, at: [-6.04, 0, -3.34], scale: 1.18 },
  { t: 4, at: [-6.55, 0, -3.42], scale: 1.16 },
  { t: 4.71, at: [-6.55, 0, -3.42], scale: 1.16 },
  // The trading floor: round the stair's low wall and down, well before you, to the table; up again before you.
  { t: 4.77, at: [-2.5, 0, -4.4], scale: 1 },
  { t: 4.82, at: [-2.9, 0, -6.2], scale: 1 },
  { t: 4.88, at: [-5.6, -1.25, -6.4], scale: 1 },
  { t: 4.96, at: [-8.4, -3.0, -6.4], scale: 1 },
  { t: 5.05, at: [-11.5, -4.9, -6.4], scale: 1 },
  { t: 5.12, at: [-13.6, LEVEL, -6.4], scale: 1 },
  { t: 5.17, at: [-15.2, LEVEL - 0.5, -6.8], scale: 1 },
  // Follow the far rim of the relief, a tier above the pins.
  { t: 5.24, at: [-24.6, RIM, -7.2], scale: 1.24 },
  { t: 5.36, at: [-24.6, RIM, -4.0], scale: 1.24 },
  { t: 5.4, at: [-23.5, RIM, -2.2], scale: 1.24 },
  { t: 5.55, at: [-16.7, RIM, -2.2], scale: 1.24 },
  { t: 5.6, at: [-16.2, RIM, -5.2], scale: 1.24 },
  { t: 5.73, at: [-18.4, RIM, -10.6], scale: 1.24 },
  { t: 5.85, at: [-19.55, RIM, -10.6], scale: 1.24 },
  { t: 5.9, at: [-13.8, LEVEL, -6.4], scale: 1 },
  { t: 5.96, at: [-9.2, -3.5, -6.4], scale: 1 },
  { t: 6.02, at: [-4.0, -0.2, -6.5], scale: 1 },
  // The shop: down the hall on your left hand, stopping at the order that stopped.
  { t: 6.09, at: [-1.6, 0, -9.8], scale: 1 },
  { t: 6.17, at: [-1.0, 0, -15.0], scale: 1 },
  { t: 6.25, at: [-0.45, 0, -21.55], scale: 1 },
  { t: 6.34, at: [-0.52, 0, -25.6], scale: 1 },
  { t: 6.46, at: [-0.9, 0, -30.4], scale: 1 },
  { t: 6.6, at: [-0.9, 0, -30.4], scale: 1 },
  { t: 6.7, at: [1.57, 0, -37.75], scale: 0.91 },
  { t: 6.78, at: [1.39, 0, -38.65], scale: 0.9 },
  { t: 6.82, at: [1.39, 0, -38.55], scale: 0.9 },
  { t: 6.87, at: [2.6, 0, -35.8], scale: 1 },
  { t: 6.92, at: [5.6, 0, -34.8], scale: 1 },
  // The idea room: in under the gallery, then up onto it, by the wall.
  { t: 7.0, at: [8.4, 0, -34.33], scale: 1.42 },
  { t: 7.1, at: [10.85, 0, -34.0], scale: 1.21 },
  { t: 7.2, at: [13.1, 0, -32.85], scale: 1.28 },
  { t: 7.3, at: [12.35, 0.7, -31.9], scale: 1.16 },
  { t: 7.4, at: [11.95, GALLERY, -31.4], scale: 1 },
  { t: 7.78, at: [11.95, GALLERY, -31.4], scale: 1 },
  { t: 7.83, at: [14.4, 0.3, -33.4], scale: 1 },
  { t: 7.88, at: [18.4, 0, -34.0], scale: 1 },
  { t: 7.94, at: [21.2, 0, -34.6], scale: 1 },
  // The row of doors: into each arch as you come to it, and on along the arcade to the next.
  { t: 8.05, at: [ROW, 0, -34.6], scale: 1 },
  { t: 8.14, at: [BAY, 0, -35], scale: 1 },
  { t: 8.25, at: [BAY, 0, -35], scale: 1 },
  { t: 8.29, at: [ROW, 0, -36.4], scale: 1 },
  { t: 8.36, at: [BAY, 0, -41.15], scale: 1 },
  { t: 8.46, at: [BAY, 0, -41.15], scale: 1 },
  { t: 8.5, at: [ROW, 0, -42.4], scale: 1 },
  { t: 8.58, at: [BAY, 0, -47], scale: 1 },
  { t: 8.68, at: [BAY, 0, -47], scale: 1 },
  { t: 8.72, at: [ROW, 0, -48.4], scale: 1 },
  { t: 8.8, at: [BAY, 0, -53], scale: 1 },
  { t: 8.88, at: [BAY, 0, -53], scale: 1 },
  // Yours: into the mouth of the last arch, before you through its bay, to stand in the hall while the room is drawn; then out with you.
  { t: 8.92, at: [ROW, 0, -55.2], scale: 1 },
  { t: 9.0, at: [26.9, 0, -59.0], scale: 1 },
  { t: 9.1, at: [34.0, 0, -59.5], scale: 1 },
  { t: 9.2, at: STAND, scale: 1 },
  { t: 9.77, at: STAND, scale: 1 },
  { t: 9.86, at: [35.6, 0, -59.6], scale: 1 },
  { t: 9.94, at: [27.4, 0, -59.1], scale: 1 },
  // Your desk, then the last arch.
  { t: 10.06, at: DOCK, scale: 0.2 },
  { t: 10.72, at: DOCK, scale: 0.2 },
  { t: 11.0, at: [PLAN.end.x + 0.9, 0, PLAN.end.z + 2.6], scale: 1 },
  { t: 11.1, at: [18.52, 0, -69.35], scale: 1 },
  { t: 12.0, at: [18.52, 0, -69.8], scale: 1 },
];

const times = MARKS.map((m) => m.t);
const mark = {
  x: pchip(times, MARKS.map((m) => m.at[0])),
  y: pchip(times, MARKS.map((m) => m.at[1])),
  z: pchip(times, MARKS.map((m) => m.at[2])),
  scale: pchip(times, MARKS.map((m) => m.scale)),
};

/** Which room on the table each of the five agents keeps, while you stand at it. */
const KEPT: RoomName[] = ['trading', 'engineering', 'shop', 'ideas', 'memory'];
/** Which agent looks into each of the four further rooms as you pass. The one that waits on you has Engineering. */
const LOOKS_IN = [1, 0, 2, 3];

/** Seconds, on the same clock the stage's frames use. */
const now = (): number => performance.now() / 1000;

export interface Label {
  x: number;
  y: number;
  text: string;
  tone: 'plain' | 'waiting' | 'approved' | 'unbound';
  visible: boolean;
}

export class Director {
  readonly steward: Label = { x: 0, y: 0, text: '', tone: 'plain', visible: false };
  readonly agent: Label = { x: 0, y: 0, text: STATE_WORD['needs-you'], tone: 'waiting', visible: false };
  approved = false;

  private readonly companion: Companion;
  private readonly attendants: Attendants;
  private readonly model: Model;
  private readonly trading: TradingFloor;
  private readonly shop: Shop;
  private readonly idea: IdeaRoom;
  private readonly doors: Doors;
  private readonly yours: YourRoom;
  private readonly desk: DeskSet;
  private readonly table = new Vector3(PLAN.hub.x, 1.1, PLAN.hub.z);
  private readonly ring = new Vector3(PLAN.end.x + 8, 9, PLAN.end.z - 38);
  private readonly bay = new Vector3();
  private readonly v = new Vector3();
  private readonly offered = new Vector3();
  private readonly forward = new Vector3();
  private readonly across = new Vector3();
  private readonly agentTone = new Color();
  private night = 0;
  private approvedAt = -100;
  private swapUntil = -100;
  private summonedAt = Number.NaN;
  private first = true;
  private reduced = false;
  private lastMass = -1;

  constructor(private readonly stage: Stage, study?: Study | Understudy) {
    const { rig, scene, building } = stage;
    const glow = glowTexture();
    this.companion = new Companion(glow, stage.camera.position, study);
    this.attendants = new Attendants(glow);
    scene.add(this.companion.group, this.attendants.group);

    rig.level({ day: 0, dusk: 0.5, night: 1 }, (v) => (this.night = v));
    rig.bind(this.agentTone, (r) => r.inlayLight);

    this.model = new Model(rig, building);
    this.trading = new TradingFloor(rig, building);
    this.shop = new Shop(rig, building);
    this.idea = new IdeaRoom(rig, building);
    this.doors = new Doors(rig, building);
    this.yours = new YourRoom(rig, building);
    this.desk = new DeskSet(rig, building);
    scene.add(this.model.group, this.trading.group, this.shop.group, this.idea.group, this.doors.group, this.yours.group, this.desk.group);

    void document.fonts?.ready.then(() => {
      for (const set of [this.model, this.trading, this.shop, this.idea, this.doors, this.yours, this.desk]) set.draw();
      stage.invalidate();
    });

    stage.add((dt, time) => this.update(dt, time));
  }

  /** Snap all moving objects together on a direct chapter change. */
  cut(): void {
    this.first = true;
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
    this.companion.setReducedMotion(reduced);
    this.attendants.setReducedMotion(reduced);
  }

  /** You approve what was waiting on you. */
  approve(): void {
    if (this.approved) return;
    this.approved = true;
    this.approvedAt = now();
    this.model.setState('engineering', 'working');
    this.doors.release.set(RELEASE_SHIPPING);
    this.stage.invalidate();
  }

  /** The line rests while the visitor switches models. */
  chooseMind(): void {
    this.swapUntil = now() + 0.9;
    this.stage.invalidate();
  }

  /** You choose which of the two rooms is built. */
  choosePlan(index: number): void {
    this.yours.choose(index);
    this.stage.invalidate();
  }

  /** You call it. It comes to you, wherever it was, and stays until you walk on. */
  get canSummon(): boolean {
    const t = this.stage.time;
    const incline = this.stage.camera.getWorldDirection(this.forward).y;
    return t > 1.02 && t < 9.86 && Math.abs(incline) < .56;
  }

  get summoned(): boolean {
    return Number.isFinite(this.summonedAt);
  }

  summon(): void {
    this.summonedAt = this.summoned ? Number.NaN : this.stage.time;
    if (this.summoned) this.companion.summon();
    this.stage.invalidate();
  }

  private update(dt: number, time: number): boolean {
    const { stage, companion, attendants, trading, shop, idea, doors, yours } = this;
    const t = stage.time;
    const camera = stage.camera;
    const mass = stage.mass;
    const onDesk = t > 9.97 && t < 10.9;
    if (Math.abs(t - this.summonedAt) > 0.08 || onDesk || !this.canSummon) this.summonedAt = Number.NaN;
    const summoned = !Number.isNaN(this.summonedAt);
    const swapping = time < this.swapUntil;
    let moving = swapping || time < this.approvedAt + 2.4;

    // The same rooms have two sight lines. They reappear when we look back from the water.
    // Exclude the sealed rooms from the portico reflection and the directional shadow pass.
    const aerial = t > 11.26;
    this.model.group.visible = t > .47 && t < 6.33;
    this.trading.group.visible = t > 1.49 && t < 6.29;
    this.shop.group.visible = (t > .48 && t < 7.9) || aerial;
    this.idea.group.visible = (t > 1.37 && t < 9.36) || aerial;
    this.doors.group.visible = (t > 1.4 && t < 10.97) || aerial;
    this.yours.group.visible = (t > 7.88 && t < 10.96) || aerial;
    this.desk.group.visible = t > 7.86;
    // From the water the whole figure is a few pixels, too small to read as a line. It leaves while it is behind you.
    companion.group.visible = !aerial;

    // Each room's instrument moves as you move through the room.
    trading.set(clamp((t - 5.22) / 0.69));
    shop.set(clamp((t - 6.26) / 0.56));
    const growth = clamp((t - 7.24) / 0.36);
    idea.set(growth, smoothstep(7.62, 7.8, t));
    const drawing = clamp((t - DRAWN.from) / (DRAWN.to - DRAWN.from));
    const built = smoothstep(DRAWN.to + 0.02, DRAWN.solid, t);
    yours.set(drawing, built);
    doors.walk(camera.position.z, smoothstep(8.96, 9.18, t), built);

    const inTrading = t >= 5.2 && t < 5.9;
    const crossed = inTrading && trading.crossed;
    const inShop = t >= 6.3 && t < 6.9;
    const atParcel = t >= 6.4 && t < 6.64;
    const inIdeas = t >= 7.24 && t < 7.88;
    const inRow = t >= 8.04 && t < 8.96;

    // Where the Steward is.
    if (summoned) {
      camera.getWorldDirection(this.forward);
      const incline = this.forward.y;
      this.forward.y = 0;
      this.forward.normalize();
      const reach = 2.22 + Math.max(0, incline);
      this.v.copy(camera.position).addScaledVector(this.forward, reach);
      // Leave the copy side of the frame clear. Portrait puts the text below the figure.
      if (camera.aspect > 1) {
        const side = (t > 1.8 && t < 3.96) || (t >= 6 && t < 7) || t >= 8 ? -1 : 1;
        this.across.set(1, 0, 0).applyQuaternion(camera.quaternion);
        this.v.addScaledVector(this.across, side * Math.min(1, 0.38 * reach / camera.projectionMatrix.elements[0]));
      }
      const sight = camera.position.y + reach * incline - 0.2;
      // On the stairs the floor ahead is lower or higher than yours. Keep it on the sight line, clear of the beam.
      const floor =
        t < 4.82 || t > 6.09 ? 0 : Math.max(clamp(camera.position.y - 1.62, sight - 1.2 * HEART, sight - 0.92 * HEART), PIT);
      // Follow the sight line without lifting the pool off the floor.
      const scale = clamp((sight - floor) / HEART, 0.92, 1.76);
      companion.setGoal(this.v.x, floor, this.v.z, scale);
    } else {
      // It hovers over whatever is beneath it: the floor, a gallery, or your desk.
      companion.setGoal(mark.x(t), mark.y(t), mark.z(t), mark.scale(t));
    }

    // What it looks at.
    if (summoned || t < 1.9 || (t >= 2.94 && t < 4.9) || onDesk) companion.setGaze(camera.position);
    else if (t < 2.94) companion.setGaze(this.table);
    else if (t < 5.9) companion.setGaze(crossed ? trading.crossing : trading.focus);
    else if (t < 6.06) companion.setGaze(this.table);
    else if (t < 6.86) companion.setGaze(atParcel ? shop.stopped : shop.focus);
    else if (t < 7.9) companion.setGaze(growth >= 1 ? idea.ripe : idea.focus);
    else if (t < 8.96) companion.setGaze(this.bay.set(PLAN.doors.back - 2, 1.8, camera.position.z));
    else if (t < 9.97) companion.setGaze(drawing > 0 && t < 9.78 ? yours.focus : camera.position);
    else companion.setGaze(this.ring);

    // What it is doing.
    let state: StewardState = 'idle';
    if (swapping) state = 'unbound';
    else if (time < this.approvedAt + 1.8) state = 'approved';
    else if (summoned) state = 'listening';
    else if (t >= 2.96 && t < 3.95 && !this.approved) {
      state = t < 3.14 ? 'listening' : t < 3.3 ? 'speaking' : 'needs-you';
    } else if (drawing > 0 && drawing < 1) state = 'thinking';
    else if (t >= 9.1 && t < DRAWN.from) state = 'speaking';
    companion.setState(state);
    companion.setNight(this.night);
    companion.setGhost(1 - mass);

    if (this.first || this.reduced) companion.snap();
    else {
      companion.update(dt);
      moving = true;
    }

    // The one that waits on you is held out toward you, between the Steward and where you stand.
    this.v.copy(camera.position).sub(companion.heart).setY(0).normalize();
    // It changes hands as the words change sides, so it never sits behind the model choice.
    const other = smoothstep(3.74, 4, t);
    const hand = (0.45 - 0.75 * other) * companion.scale;
    this.offered.copy(companion.heart).addScaledVector(this.v, 0.32 * companion.scale);
    this.offered.x -= this.v.z * hand;
    this.offered.z += this.v.x * hand;
    this.offered.y -= (0.25 + 0.14 * other) * companion.scale;

    // Where its agents are. At the table each keeps one room of the model;
    // in a room they go to that room's work; in the last arch they draw.
    attendants.followWalk(t);
    const atTable = t >= 2.12 && t < 2.96;
    const asking = t >= 2.96 && t < 4.9 && !this.approved;
    for (let i = 0; i < STANDING; i++) {
      let place: Vector3 | null = null;
      const pen = yours.tip(i);
      if (pen && t >= 9.0 && t < 9.97) place = pen;
      else if (i === 1 && asking) place = this.offered;
      else if (atTable) place = this.model.posts.get(KEPT[i]) ?? null;
      else if (inTrading) place = i === 0 ? trading.posts[crossed ? 0 : 1] : i === 2 ? trading.posts[2] : null;
      else if (inShop) place = i === 2 ? shop.posts[0] : i === 0 ? shop.posts[1] : i === 4 ? shop.posts[2] : null;
      else if (inIdeas) place = i === 3 ? idea.posts[growth >= 1 ? 0 : 1] : i === 0 ? idea.posts[2] : null;
      else if (inRow) {
        const room = LOOKS_IN.indexOf(i);
        if (room >= 0 && Math.abs(camera.position.z - PLAN.doors.rooms[room]) < 3.2) place = doors.posts[room];
      }
      attendants.send(i, place);
    }
    // Amber is for what needs you: the release until you approve it, the line the market crossed, the order that stopped.
    attendants.setWaiting(0, crossed);
    attendants.setWaiting(1, !this.approved && (atTable || asking || (inRow && Math.abs(camera.position.z - PLAN.doors.rooms[0]) < 3.2)));
    attendants.setWaiting(2, inShop);
    attendants.setTone(this.agentTone, this.night);

    // The team it raises when you approve: they gather by it, then each goes to a room.
    // The full-size team stays in the rooms during the XR simulation.
    const since = time - this.approvedAt;
    const raised = [trading.raised, shop.raised, idea.raised];
    for (let i = STANDING; i < AGENT_COUNT; i++) {
      const k = i - STANDING;
      attendants.setPresent(i, this.approved && mass > 0.5);
      attendants.send(i, this.approved && (this.reduced || since > 1.2 + k * 0.3) ? raised[k] : null);
    }

    if (this.first || this.reduced) {
      attendants.snap(companion.heart, companion.yaw, companion.scale);
      yours.snap();
      // Schedule the first live pose after a direct chapter cut.
      moving = moving || !this.reduced;
      this.first = false;
    } else {
      moving = attendants.update(dt, companion.heart, companion.yaw, companion.scale) || moving;
      moving = yours.update(dt) || moving;
    }

    // The desk gets a miniature of each instrument. Keep its surroundings in the same light.
    if (mass !== this.lastMass) {
      this.lastMass = mass;
      this.desk.set(1 - mass);
    }

    this.place(this.steward, companion.labelAnchor, 0);
    const word = STATE_WORD[companion.getState()];
    this.steward.text = word;
    this.steward.tone =
      state === 'needs-you' ? 'waiting' : state === 'unbound' || state === 'approved' ? state : 'plain';
    this.steward.visible = this.steward.visible && word !== '';
    // The word goes with the colour: beside whichever agent waits on you in the room you are in.
    const amber = crossed ? 0 : atParcel ? 2 : inRow && !this.approved && Math.abs(camera.position.z - PLAN.doors.rooms[0]) < 3.2 ? 1 : -1;
    if (amber >= 0) this.place(this.agent, attendants.positionOf(amber), 0.12);
    else this.agent.visible = false;
    return moving;
  }

  /** Finds where a point in the world falls on the page, a little to its right. */
  private place(label: Label, point: Vector3, aside: number): void {
    const camera = this.stage.camera;
    this.v.copy(point).project(camera);
    const behind = this.v.z > 1;
    const x = this.v.x;
    const y = this.v.y;
    // The same point, moved aside in the camera's own frame.
    this.forward.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.v.copy(point).addScaledVector(this.forward, aside).project(camera);
    label.x = (this.v.x * 0.5 + 0.5) * innerWidth;
    label.y = (-y * 0.5 + 0.5) * innerHeight;
    label.visible = !behind && Math.abs(x) < 1.1 && Math.abs(y) < 1.1;
  }
}
