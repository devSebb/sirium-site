import { CylinderGeometry, Group, InstancedMesh, Mesh, Points, Line, Sprite, Texture } from 'three';
import type { Stage } from '../Stage';
import { picker } from '../auditions/review';
import { MOODS, Moods, TONE, finish, type Candidate, type Frame, type Mood } from './kit';

// Each design loads on its own, so one file that is mid-edit cannot take the studio down.
const files = import.meta.glob<Record<string, () => Candidate>>(['./*.ts', './motion/*-*.ts', '!./kit.ts', '!./roster.ts']);
// Read text first. A half-written JSON document must only affect its own card.
const takes = import.meta.glob<string>('./takes/*.json', { query: '?raw', eager: true, import: 'default' });
const images = import.meta.glob<string>('./takes/*.{svg,png,jpg,jpeg,webp}', { query: '?url', eager: true, import: 'default' });

export interface Entry {
  id: string;
  name: string;
  date: string;
  batch: string;
  order: number;
  family: string;
  artStyle: string;
  movement: string;
  palette: string;
  agents: string;
  states: Partial<Record<Mood | 'arriving', string>>;
  tone: string;
  idea: string;
  copy: string;
  line: string;
  fits: string;
  build: string;
  light: string;
  frame: [centre: number, height: number];
  portraitFrame: [centre: number, height: number];
  artCenter: number;
  angle: number;
  redo: string;
  image?: string;
  /** A study can retain its illustration after gaining a live performance. */
  live: boolean;
  /** Optional second illustration of the same character, framed head to toe. */
  body?: string;
  tall: boolean;
  /** Centre in percent of the source, followed by magnification relative to its width. */
  face?: [x: number, y: number, zoom: number];
  artwork?: string;
  portrait: boolean;
  pending: boolean;
  create: () => Promise<Candidate>;
}

export const reference = 'Reference: best of the earlier rounds';
export const production = 'In production';
export const batchKey = (entry: Entry) => entry.date ? entry.date + ' · ' + entry.batch : entry.batch;
const rank = (entry: Entry) => entry.id === 'aureole' ? 3 : entry.batch === reference ? 2 : entry.date ? 0 : 1;

function readEntry([path, source]: [string, string]): Entry {
  const id = path.slice('./takes/'.length, -'.json'.length);
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(source) ?? {};
  } catch { /* Display the filename while a designer is writing the take. */ }
  const text = (key: string) => typeof data[key] === 'string' ? data[key].trim() : '';
  const file = files['./' + text('file') + '.ts'];
  const image = images['./takes/' + text('image')];
  const crop = data.face;
  const face: Entry['face'] = image && Array.isArray(crop) && crop.length === 3
    && crop.every(Number.isFinite) && crop[0] >= 0 && crop[0] <= 100 && crop[1] >= 0 && crop[1] <= 100
    && crop[2] > 1 && crop[2] <= 8 ? [crop[0], crop[1], crop[2]] : undefined;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text('date')) ? text('date') : '';
  const batch = id === 'aureole' ? production : text('batch');
  const framing = (value: unknown, centre: number, height: number): [number, number] =>
    Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && value[1] > 0
      ? [value[0], value[1]] : [centre, height];
  const states: Entry['states'] = {};
  if (data.states && typeof data.states === 'object') {
    for (const key of [...MOODS, 'arriving'] as const) {
      const line = (data.states as Record<string, unknown>)[key];
      if (typeof line === 'string' && line.trim()) states[key] = line.trim();
    }
  }
  const live = typeof file === 'function' && !!text('export');
  const ready = /^[a-z0-9][a-z0-9-]{0,79}$/.test(id) && (!data.id || data.id === id)
    && text('name') && text('idea') && text('idea') !== 'In progress.' && date && batch
    && !data.pending && (live || image);
  return {
    id, date, batch: batch || 'In progress', pending: !ready, live, image, artwork: images['./takes/' + text('artwork')],
    portrait: text('file').startsWith('motion/'), face, tall: data.tall === true,
    body: images['./takes/' + text('body')],
    name: text('name') || id, idea: text('idea'), family: text('family'), tone: text('tone'),
    artStyle: text('artStyle'), movement: text('movement'), palette: text('palette'), agents: text('agents'), states,
    copy: text('copy'), line: text('line'), fits: text('fits'), build: text('build'), redo: text('redo'),
    order: typeof data.order === 'number' ? data.order : 0,
    light: /^#[\da-f]{6}$/i.test(text('light')) ? text('light') : '#6f5a44',
    frame: framing(data.frame, .95, 2.1),
    portraitFrame: framing(data.portraitFrame, 1.566, .466),
    artCenter: typeof data.artCenter === 'number' && data.artCenter >= 0 && data.artCenter <= 100 ? data.artCenter : 50,
    angle: typeof data.angle === 'number' ? data.angle : 0,
    async create() {
      const factory = (await file())[text('export')];
      return factory();
    },
  };
}

export const roster = Object.entries(takes).map(readEntry).sort((a, b) =>
  rank(a) - rank(b) || b.date.localeCompare(a.date) || b.batch.localeCompare(a.batch)
  || a.order - b.order || a.name.localeCompare(b.name));

/** A long review can walk through hundreds of unique meshes in one context. */
export function disposeCandidate(model: Candidate) {
  model.root.removeFromParent();
  model.root.traverse((node) => {
    if (!(node instanceof Mesh || node instanceof Points || node instanceof Line || node instanceof Sprite)) return;
    if (node instanceof InstancedMesh) node.dispose();
    // Three shares sprite geometry. Mesh geometry and maps are rebuilt on demand.
    if (!(node instanceof Sprite)) node.geometry.dispose();
    for (const material of [node.material].flat()) {
      for (const value of Object.values(material)) if (value instanceof Texture) value.dispose();
      material.dispose();
    }
  });
}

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
  const modelsOnly = roster.filter((entry) => entry.live && !entry.pending);
  const first = modelsOnly.findIndex((entry) => entry.id === id);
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
  let failActive: () => void;
  picker('steward', modelsOnly, first, stage, (i) => {
    chosen = i;
    active = undefined;
    root.clear();
    delete document.body.dataset.steward;
    const failed = () => {
      if (chosen !== i) return;
      active = undefined;
      root.clear();
      document.body.dataset.steward = 'pending';
      stage.invalidate();
    };
    failActive = failed;
    const show = (model: Candidate) => {
      if (chosen !== i) return;
      active = model;
      active.update({ ...frame, dt: 0 });
      const lift = modelsOnly[i].frame[0] < 0.9 ? 1.25 - modelsOnly[i].frame[0] : 0;
      stone.scale.y = lift || 1;
      stone.position.y = lift / 2;
      band.position.y = lift - 0.03;
      seat.position.y = lift;
      seat.clear();
      seat.add(active.root);
      root.clear();
      root.add(seat);
      if (lift) root.add(drum);
      document.body.dataset.steward = modelsOnly[i].id;
      stage.invalidate();
    };
    const ready = models.get(i);
    void (ready ? Promise.resolve(ready) : modelsOnly[i].create()).then((model) => {
      if (chosen !== i) {
        if (!ready) disposeCandidate(model);
        return;
      }
      models.delete(i);
      models.set(i, model);
      const oldest = models.keys().next().value;
      if (models.size > 6 && oldest !== undefined) {
        disposeCandidate(models.get(oldest)!);
        models.delete(oldest);
      }
      show(model);
    }).catch(failed);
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
      try { active?.update(frame); } catch { failActive(); }
    },
  };
}
