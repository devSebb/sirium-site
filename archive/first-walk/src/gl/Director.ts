import { Color, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { clamp, pchip, smoothstep } from '../math';
import type { Stage } from './Stage';
import { AGENT_COUNT, Attendants, STANDING } from './steward/Attendants';
import { Companion, glowTexture, STATE_WORD, type StewardState } from './steward/Companion';
import { Board, type BoardContent } from './world/Boards';
import { PLAN } from './world/Building';
import { DrawnRoom } from './world/DrawnRoom';
import { Rooms } from './world/Rooms';
import { TradingRoom } from './world/TradingRoom';
import { LOOK_TEST } from './look/quality';

/**
 * Who is where, when. The Steward goes where you go; its agents go where
 * they are sent. All of it follows the walk's time, and your own presses.
 */
interface Mark {
  t: number;
  at: [number, number, number];
  scale: number;
}

const DESK = PLAN.desk;
/** Where it stands on your desk: at the front, beside the boards, not in front of them. */
const DOCK: [number, number, number] = [DESK.x + 0.56, DESK.top - 0.74 * 0.2 + 0.03, DESK.z + 0.2];
/** The middle of the empty bay, along the hall. */
const BAY = (PLAN.bay.north + PLAN.bay.south) / 2;
const [R1, R2, R3] = PLAN.arcade.rooms;
/** In a room it stands to one side, clear of the main board. */
const stand = (room: number): [number, number, number] => [PLAN.hall.west - PLAN.wall - 0.85, 0, room - 1.5];
/** Between two rooms it goes round the pier, by the hall. */
const round = (pier: number): [number, number, number] => [-3.7, 0, pier];

const MARKS: Mark[] = [
  { t: 0, at: [0.5, 0, 8.3], scale: 1 },
  { t: 1.0, at: [0.4, 0, 8.6], scale: 1 },
  { t: 1.55, at: [1.05, 0, 7.4], scale: 1 },
  { t: 2.0, at: [-2.5, 0, 4.3], scale: 1 },
  { t: 2.55, at: [-3.25, 0, 3.0], scale: 1 },
  { t: 3.0, at: [-0.2, 0, -7.6], scale: 1 },
  { t: 4.62, at: [-0.2, 0, -7.6], scale: 1 },
  // The rooms. It goes ahead of you into each one.
  { t: 4.8, at: [-3.9, 0, R1 + 1.5], scale: 1 },
  { t: 4.98, at: stand(R1), scale: 1 },
  { t: 5.72, at: stand(R1), scale: 1 },
  { t: 5.9, at: round((R1 + R2) / 2), scale: 1 },
  { t: 6.08, at: stand(R2), scale: 1 },
  { t: 6.72, at: stand(R2), scale: 1 },
  { t: 6.9, at: round((R2 + R3) / 2), scale: 1 },
  { t: 7.08, at: stand(R3), scale: 1 },
  { t: 7.8, at: stand(R3), scale: 1 },
  { t: 7.9, at: [-4.4, 0, R3 - 1.0], scale: 1 },
  { t: 8.0, at: [-3.3, 0, PLAN.bay.north + 1.1], scale: 1 },
  { t: 8.6, at: [-3.7, 0, PLAN.bay.north + 0.5], scale: 1 },
  { t: 9.0, at: DOCK, scale: 0.2 },
  { t: 9.6, at: DOCK, scale: 0.2 },
  { t: 10.0, at: [0.9, 0, PLAN.hall.south + 2.4], scale: 1 },
  { t: 11.0, at: [0.5, 0, PLAN.hall.south + 1.2], scale: 1 },
];

const times = MARKS.map((m) => m.t);
const mark = {
  x: pchip(times, MARKS.map((m) => m.at[0])),
  y: pchip(times, MARKS.map((m) => m.at[1])),
  z: pchip(times, MARKS.map((m) => m.at[2])),
  scale: pchip(times, MARKS.map((m) => m.scale)),
};

const BOARDS: BoardContent[] = [
  {
    title: 'Finance',
    state: 'working',
    lead: { label: 'Overnight', value: '+ 2,340.18' },
    rows: [
      { label: 'Cash on hand', value: '48,210.00' },
      { label: 'Invoices due this week', value: '3' },
    ],
  },
  {
    title: 'Engineering',
    state: 'waiting',
    lead: { label: 'Release 2.4', value: 'Ready' },
    rows: [
      { label: 'Assignments finished overnight', value: '2' },
      { label: 'Build', value: 'Passing' },
    ],
  },
  {
    title: 'Shop',
    state: 'working',
    lead: { label: 'Orders since midnight', value: '126' },
    rows: [
      { label: 'Failed at payment', value: '1' },
      { label: 'Stock alerts', value: '0' },
    ],
  },
];

const ENGINEERING_APPROVED: BoardContent = {
  title: 'Engineering',
  state: 'working',
  lead: { label: 'Release 2.4', value: 'Shipping' },
  rows: BOARDS[1].rows,
};

const NEW_ROOM: BoardContent = {
  title: 'Launch',
  state: 'unbound',
  lead: { label: 'Nothing bound yet', value: '—' },
  rows: [{ label: 'Bind a source to fill this board', value: '' }],
};

/** Seconds, on the same clock the stage's frames use. */
const now = (): number => performance.now() / 1000;

export interface Label {
  x: number;
  y: number;
  text: string;
  tone: 'plain' | 'waiting' | 'unbound';
  visible: boolean;
}

export class Director {
  readonly steward: Label = { x: 0, y: 0, text: '', tone: 'plain', visible: false };
  readonly agent: Label = { x: 0, y: 0, text: STATE_WORD['needs-you'], tone: 'waiting', visible: false };
  approved = false;

  private readonly companion: Companion;
  private readonly attendants: Attendants;
  private readonly boards: Board[];
  private readonly deskBoards: Mesh[];
  private readonly roomBoard: Board;
  private readonly room: DrawnRoom;
  private readonly rooms: Rooms;
  /** The trading room at the finished standard, unless the sketch was asked for. */
  readonly trading: TradingRoom | null;
  private readonly agentPosts: Vector3[];
  private readonly ring = new Vector3(8, 9, PLAN.hall.south - 38);
  private readonly bayView = new Vector3(PLAN.bay.west + 1, 1.3, BAY);
  private readonly v = new Vector3();
  private readonly offered = new Vector3();
  private readonly forward = new Vector3();
  private readonly sunColour = new Color();
  private readonly agentTone = new Color();
  private night = 0;
  private approvedAt = -100;
  private swapUntil = -100;
  private summonedAt = Number.NaN;
  private first = true;
  private reduced = false;
  private lastMass = -1;

  constructor(private readonly stage: Stage) {
    const { rig, scene, building } = stage;
    const glow = glowTexture();
    this.companion = new Companion(glow);
    this.attendants = new Attendants(glow);
    scene.add(this.companion.group, this.attendants.group);

    rig.level({ day: 0, dusk: 0.5, night: 1 }, (v) => (this.night = v));
    rig.bind(this.sunColour, (r) => r.sky.sun);
    rig.bind(this.agentTone, (r) => r.inlayLight);

    // The boards on the west wall, and their small twins for your desk.
    this.boards = BOARDS.map((content, i) => {
      const board = new Board(content);
      board.mesh.position.copy(building.boardCentres[i]);
      board.mesh.rotation.y = Math.PI / 2;
      scene.add(board.mesh);
      return board;
    });
    this.deskBoards = this.boards.map((board, i) => {
      const twin = board.twin(0.36);
      twin.renderOrder = 2;
      twin.position.set(DESK.x - 0.66 + i * 0.44, DESK.top + 0.125, DESK.z - 0.24 + Math.abs(i - 1) * 0.04);
      twin.rotation.y = 0.6 - (i - 1) * 0.14;
      twin.visible = false;
      scene.add(twin);
      return twin;
    });
    // Each agent's post: at the head of its board.
    this.agentPosts = building.boardCentres.map((c) => new Vector3(c.x + 0.4, c.y + 1.12, c.z - 1.35));

    this.room = new DrawnRoom(rig);
    this.roomBoard = new Board(NEW_ROOM, 2.9);
    this.roomBoard.mesh.position.copy(this.room.boardCentre);
    this.roomBoard.mesh.rotation.y = Math.PI / 2;
    scene.add(this.room.group, this.roomBoard.mesh);

    this.trading = LOOK_TEST ? new TradingRoom(rig, building, () => stage.invalidate()) : null;
    this.rooms = new Rooms(rig, building, glow, this.trading);
    scene.add(this.rooms.group);

    void document.fonts?.ready.then(() => {
      for (const board of [...this.boards, this.roomBoard]) board.draw();
      this.rooms.draw();
      stage.invalidate();
    });

    stage.add((dt, time) => this.update(dt, time));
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
    this.boards[1].set(ENGINEERING_APPROVED);
    this.stage.invalidate();
  }

  /** You seat another mind. The body waits, unbound, while it changes. */
  chooseMind(): void {
    this.swapUntil = now() + 0.9;
    this.stage.invalidate();
  }

  /** You call it. It comes to you, wherever it was, and stays until you walk on. */
  summon(): void {
    this.summonedAt = this.stage.time;
    this.stage.invalidate();
  }

  private update(dt: number, time: number): boolean {
    const { stage, companion, attendants } = this;
    const t = stage.time;
    const camera = stage.camera;
    const mass = stage.mass;
    const onDesk = t > 8.82 && t < 9.88;
    if (Math.abs(t - this.summonedAt) > 0.12 || onDesk) this.summonedAt = Number.NaN;
    const summoned = !Number.isNaN(this.summonedAt);
    const swapping = time < this.swapUntil;
    let moving = swapping || time < this.approvedAt + 2.4;

    // Which room you are before, if any, and whether you have stopped at it.
    const inRooms = t >= 4.68 && t < 7.92;
    const roomIndex = t < 5.9 ? 0 : t < 6.9 ? 1 : 2;
    const place = this.rooms.places[roomIndex];
    const atRoom = inRooms && t - (5 + roomIndex) > 0.14 && t - (5 + roomIndex) < 0.7;

    // Where the Steward is.
    if (summoned) {
      camera.getWorldDirection(this.forward);
      this.forward.y = 0;
      this.forward.normalize();
      const ground = t < 1.4 ? PLAN.forecourt + smoothstep(1.0, 1.4, t) * -PLAN.forecourt : 0;
      this.v.copy(camera.position).addScaledVector(this.forward, 2.3);
      companion.setGoal(this.v.x, ground, this.v.z, 1, ground);
    } else {
      // It hovers over whatever is beneath it: the floor, or your desk.
      companion.setGoal(mark.x(t), mark.y(t), mark.z(t), mark.scale(t), onDesk ? DESK.top : 0);
    }

    // What it looks at.
    if (summoned || t < 1.9 || (t >= 2.9 && t < 4.68) || (t >= 8.85 && t < 9.9)) companion.setGaze(camera.position);
    else if (t < 2.3) companion.setGaze(stage.building.boardCentres[0]);
    else if (t < 2.9) companion.setGaze(stage.building.boardCentres[1]);
    else if (inRooms) companion.setGaze(place.focus);
    else if (t < 8.85) companion.setGaze(this.bayView);
    else companion.setGaze(this.ring);

    // What it is doing.
    const drawing = clamp((t - 8.05) / 0.45);
    let state: StewardState = 'idle';
    if (swapping) state = 'unbound';
    else if (summoned) state = 'listening';
    else if (t >= 2.92 && t < 3.95) {
      if (this.approved) state = time < this.approvedAt + 1.4 ? 'speaking' : 'idle';
      else state = t < 3.1 ? 'listening' : t < 3.26 ? 'speaking' : 'needs-you';
    } else if (drawing > 0 && drawing < 1) state = 'thinking';
    companion.setState(state);
    companion.setNight(this.night);
    companion.setGhost(1 - mass);
    companion.setSun(stage.sky.sunDirection, this.sunColour);

    // The one that waits on you is held out toward you, between the Steward and where you stand.
    this.v.copy(camera.position).sub(companion.heart).setY(0).normalize();
    this.offered.copy(companion.heart).addScaledVector(this.v, 0.42 * companion.scale);
    this.offered.x += -this.v.z * 0.3 * companion.scale;
    this.offered.z += this.v.x * 0.3 * companion.scale;
    this.offered.y -= 0.02 * companion.scale;

    // Where its agents are. Three keep their boards from the moment you see them;
    // in a room, three go to that room's work while you stand before it.
    const posted = t >= 1.85 && t < 4.68;
    const waiting = t >= 1.85 && !this.approved;
    for (let i = 0; i < STANDING; i++) {
      const pen = this.room.tip(i);
      if (pen) attendants.send(i, pen);
      else if (i === 1 && t >= 2.9 && t < 4.68 && !this.approved) attendants.send(i, this.offered);
      else if (posted && i < 3) attendants.send(i, this.agentPosts[i]);
      else if (atRoom && i % 2 === 0) attendants.send(i, place.posts[i / 2]);
      else attendants.send(i, null);
    }
    attendants.setWaiting(1, waiting);
    attendants.setTone(this.agentTone, this.night);

    // The team it raises when you approve: they gather by it, then each goes to a room.
    // They are life-size and far off, so the glasses leave them out.
    const since = time - this.approvedAt;
    for (let i = STANDING; i < AGENT_COUNT; i++) {
      const k = i - STANDING;
      attendants.setPresent(i, this.approved && mass > 0.5);
      attendants.send(i, this.approved && (this.reduced || since > 1.2 + k * 0.3) ? this.rooms.places[k].raised : null);
    }

    if (this.first || this.reduced) {
      companion.snap();
      attendants.snap(companion.heart, companion.yaw, companion.scale);
      this.first = false;
    } else {
      moving = companion.update(dt, time) || moving;
      moving = attendants.update(dt, companion.heart, companion.yaw, companion.scale) || moving;
    }

    // The room in the bay.
    this.room.set(drawing, smoothstep(8.45, 8.75, t));
    this.roomBoard.setOpacity(smoothstep(8.6, 8.8, t));

    // The rooms behind the arcade.
    this.rooms.update(camera.position.z, this.agentTone, this.night, mass);
    if (this.trading) {
      const near = t > 4.3 && t < 6.5;
      moving = this.trading.update(stage.renderer, stage.scene, [companion.group, attendants.group], time, mass, near) || moving;
    }

    // The glasses: the building goes, and your boards stand on your desk.
    if (mass !== this.lastMass) {
      this.lastMass = mass;
      this.room.setMass(mass);
      for (const twin of this.deskBoards) {
        (twin.material as MeshBasicMaterial).opacity = 1 - mass;
        twin.visible = mass < 0.996;
      }
    }

    this.place(this.steward, companion.labelAnchor, 0);
    const word = STATE_WORD[companion.getState()];
    this.steward.text = word;
    this.steward.tone = state === 'needs-you' ? 'waiting' : state === 'unbound' ? 'unbound' : 'plain';
    this.steward.visible = this.steward.visible && word !== '';
    this.place(this.agent, attendants.positionOf(1), 0.12);
    this.agent.visible = this.agent.visible && waiting && t < 2.9;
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
