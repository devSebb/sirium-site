import { CylinderGeometry, Group, Mesh } from 'three';
import type { Stage } from '../Stage';
import { picker } from '../auditions/review';
import { Moods, TONE, finish, type Candidate, type Frame, type Mood } from './kit';

// Each design loads on its own, so one file that is mid-edit cannot take the studio down.
const files = import.meta.glob<Record<string, () => Candidate>>(['./*.ts', '!./kit.ts', '!./roster.ts']);
const lazy = (file: string, name: string) => async () => (await files['./' + file + '.ts']())[name]();

export type Family = 'Robot' | 'Humanoid' | 'Drone' | 'Light' | 'Hologram' | 'Creature' | 'Object' | 'Abstract';

export const GROUPS = ['Reference: best of the earlier rounds', 'In production'];
type Group_ = string;

export interface Entry {
  id: string;
  create: () => Promise<Candidate>;
  name: string;
  family: Family;
  /** One word for the feeling. */
  tone: string;
  /** The idea in a sentence. */
  idea: string;
  /** How it behaves, for the detail page. */
  copy: string;
  /** A sample line in its voice. */
  line: string;
  /** Why it belongs in this building. */
  fits: string;
  /** How the final asset would be made. */
  build: string;
  /** Backdrop tint for its card. */
  light: string;
  /** Portrait framing: the height the lens centres on and the height it shows, in metres. */
  frame: [centre: number, height: number];
  /** Resting turn for the portrait, radians. */
  angle: number;
  /** Where it stands in the studio. */
  group?: Group_;
  /** Passed over in review. Kept for comparison, out of the line-up. */
  shelved?: boolean;
  /** The earlier design this one reimagines. */
  redo?: string;
  /** The lead it was drawn from: anime, used-future, realist and so on. */
  style?: string;
  /** The one going into the v1 tour. */
  chosen?: boolean;
  /** The take is still a draft or its module has not landed yet. */
  pending?: boolean;
}

/** A new take describes itself in takes/<id>.json, so each can be written without touching this file. */
interface Take extends Omit<Entry, 'create' | 'group'> {
  batch: string;
  order: number;
  file: string;
  export: string;
}
export const roster: Entry[] = Object.values(import.meta.glob<Take>('./takes/*.json', { eager: true, import: 'default' }))
  .sort((a, b) => a.order - b.order)
  .map(({ file, export: name, batch, ...entry }): Entry => ({
    ...entry,
    create: lazy(file, name),
    group: batch,
    chosen: entry.id === 'aureole',
    pending: entry.idea === 'In progress.' || !files['./' + file + '.ts'],
  }));

export function blankFrame(moods: Moods): Frame {
  return {
    time: 0,
    dt: 0,
    mood: moods.mood,
    weight: moods.weight,
    beat: 0,
    voice: 0,
    night: 0,
    look: { yaw: 0, pitch: 0 },
    travel: { x: 0, y: 0, z: 0 },
    presence: 1,
    reduced: false,
  };
}

/** What the hall asks of a candidate. The Companion supplies the state it already tracks. */
export interface Understudy {
  root: Group;
  drive(mood: Mood, dt: number, more: Pick<Frame, 'voice' | 'night' | 'look' | 'travel' | 'presence' | 'reduced'>): void;
}

/** Local review only: put a candidate in the hall, with the same picker as the earlier studies. */
export function review(id: string, stage: Stage): Understudy | undefined {
  const first = roster.findIndex((entry) => entry.id === id);
  if (first < 0) return;
  const root = new Group();
  // Small floor-standers would hide behind the model table, so the hall stands them on a stone drum.
  const drum = new Group();
  const stone = new Mesh(new CylinderGeometry(0.3, 0.33, 1, 48), finish(TONE.travertine, 0.85));
  const band = new Mesh(new CylinderGeometry(0.335, 0.335, 0.02, 48), finish(TONE.brass, 0.4, 0.9));
  drum.add(stone, band);
  const seat = new Group();
  const models = new Map<number, Candidate>();
  const moods = new Moods();
  const frame = blankFrame(moods);
  let active: Candidate | undefined;
  let chosen = first;
  picker('steward', roster, first, stage, (i) => {
    chosen = i;
    const show = (model: Candidate) => {
      if (chosen !== i) return;
      active = model;
      active.update({ ...frame, dt: 0 });
      const lift = roster[i].frame[0] < 0.9 ? 1.25 - roster[i].frame[0] : 0;
      stone.scale.y = lift || 1;
      stone.position.y = lift / 2;
      band.position.y = lift - 0.03;
      seat.position.y = lift;
      seat.clear();
      seat.add(active.root);
      root.clear();
      root.add(seat);
      if (lift) root.add(drum);
      stage.invalidate();
    };
    const ready = models.get(i);
    if (ready) show(ready);
    else
      void roster[i].create().then((model) => {
        models.set(i, model);
        show(model);
      });
  });
  return {
    root,
    drive(mood, dt, more) {
      moods.set(mood);
      if (more.reduced) moods.snap();
      else moods.step(dt);
      Object.assign(frame, more);
      frame.mood = mood;
      frame.time += dt;
      frame.dt = dt;
      frame.beat = moods.beat;
      active?.update(frame);
    },
  };
}
