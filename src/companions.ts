import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  Vector3,
  type Object3D,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MOODS, Moods, voiceLevel, type Candidate, type Frame, type Mood } from './gl/candidates/kit';
import { choices, verdicts, type Vote } from './verdicts';
import { blankFrame, batchKey, disposeCandidate, roster, type Entry } from './gl/candidates/roster';
import { clamp, lerp } from './math';

const get = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

const query = new URLSearchParams(location.search);
const soloId = query.get('solo') ?? query.get('sheet');
const SHOWN: Mood[] = ['idle', 'listening', 'thinking', 'speaking', 'needs-you', 'approved'];

interface Actor {
  entry: Entry;
  model: Candidate;
  moods: Moods;
  frame: Frame;
  /** Where it stands on the shared floor. */
  mount: Group;
  focus?: Object3D;
}

interface Shot {
  yaw: number;
  pitch: number;
  night: number;
  far: boolean;
  close?: boolean;
}

export async function createActor(entry: Entry): Promise<Actor> {
  const model = await entry.create();
  model.root.traverse((child) => {
    if (child instanceof Mesh) {
      const material = child.material as MeshStandardMaterial;
      child.castShadow = !material.transparent && material.depthWrite;
      child.receiveShadow = child.castShadow;
    }
  });
  const moods = new Moods();
  const mount = new Group();
  mount.add(model.root);
  return { entry, model, moods, frame: blankFrame(moods), mount, focus: model.root.getObjectByName('portrait-focus') };
}

export function studio(canvas?: OffscreenCanvas | HTMLCanvasElement) {
  // One WebGL context for everything. Each view on the page is a 2D canvas that receives a copy.
  const renderer = new WebGLRenderer({ antialias: true, ...(canvas && { canvas }) });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();

  const camera = new PerspectiveCamera(17, 1, 0.1, 60);
  const key = new DirectionalLight(0xffead3, 2.6);
  key.position.set(-3.5, 5, 4.3);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(soloId ? 2048 : 1024);
  key.shadow.normalBias = 0.006;
  key.shadow.bias = -0.00025;
  key.shadow.radius = 2.8;
  const edge = new DirectionalLight(0xffcf91, 3.4);
  edge.position.set(1.6, 2.4, -2.4);
  const fill = new DirectionalLight(0xcadfff, 0.86);
  fill.position.set(2, 0.6, 1.2);
  const sky = new HemisphereLight(0xfaf3ff, 0xd3a676, 0.38);
  scene.add(key, edge, fill, sky);

  /** The hall by day is pale stone in sun. By night the character is most of the light. */
  function light(night: number, wide: boolean) {
    key.intensity = lerp(2.6, 0.16, night);
    key.color.set(0xffead3).lerp(new Color(0x9fb4e6), night);
    edge.intensity = lerp(3.4, 0.5, night);
    fill.intensity = lerp(0.86, 0.3, night);
    sky.intensity = lerp(0.38, 0.07, night);
    scene.environmentIntensity = lerp(0.44, 0.07, night);
    const span = wide ? 6.2 : 1.7;
    Object.assign(key.shadow.camera, { top: 3, bottom: -1, left: -span, right: span, near: 0.2, far: 16 });
    key.shadow.camera.updateProjectionMatrix();
  }

  const backdrops = new Map<string, Texture>();
  /** A lit wall behind the figure, drawn in screen space so turning the figure leaves it alone. */
  function backdrop(tint: string, night: number, wide: boolean, close = false): Texture {
    const name = (close ? 'walnut' : tint) + (night > 0.5 ? 'n' : 'd') + (wide ? 'w' : '');
    let texture = backdrops.get(name);
    if (!texture) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = close ? 768 : 256;
      const context = canvas.getContext('2d')!;
      if (close) context.scale(3,3);
      const centre = new Color(tint).multiplyScalar(night > 0.5 ? 0.3 : 1);
      const mid = new Color(night > 0.5 ? 0x14131a : 0x29241f);
      const rim = new Color(night > 0.5 ? 0x0c0c11 : 0x191715);
      const g = wide
        ? context.createLinearGradient(0, 0, 0, 256)
        : context.createRadialGradient(128, 112, 0, 128, 112, 190);
      if (close) {
        g.addColorStop(0, night > .5 ? '#342334' : '#754224');
        g.addColorStop(.65, night > .5 ? '#1d1821' : '#432414');
        g.addColorStop(1, night > .5 ? '#100f16' : '#2d170e');
      } else if (wide) {
        g.addColorStop(0, '#' + rim.getHexString());
        g.addColorStop(0.62, '#' + mid.clone().lerp(centre, 0.55).getHexString());
        g.addColorStop(1, '#' + mid.getHexString());
      } else {
        g.addColorStop(0, '#' + centre.getHexString());
        g.addColorStop(0.62, '#' + mid.getHexString());
        g.addColorStop(1, '#' + rim.getHexString());
      }
      context.fillStyle = g;
      context.fillRect(0, 0, 256, 256);
      if (close) {
        // Out-of-focus grain on the walnut wall, fixed as the sitter turns.
        for (let i = 0; i < 768; i++) {
          context.fillStyle = 'rgba(255,200,130,' + (.014 + .013*Math.sin(7.66*i+Math.cos(23.*i))) + ')';
          context.fillRect(i/3, 0, .45, 256);
        }
      }
      texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      backdrops.set(name, texture);
    }
    return texture;
  }

  // A round plinth for one figure, a continuous floor for the line-up.
  const plinth = new Group();
  const slab = new Group();
  const stone = (color: number, metalness: number) => new MeshStandardMaterial({ color, metalness, roughness: 0.37 });
  for (const [width, h, y, color] of [
    [0.78, 0.055, -0.077, 0x282522],
    [0.771, 0.017, -0.047, 0xd0a465],
    [0.755, 0.041, -0.022, 0x342e2c],
    [0.735, 0.004, -0.003, 0x473b35],
  ]) {
    const disc = new Mesh(new CylinderGeometry(width, width, h, 112), stone(color, h < 0.02 ? 0.62 : 0.27));
    disc.position.y = y;
    disc.receiveShadow = true;
    plinth.add(disc);
    const bar = new Mesh(new BoxGeometry(11.4 + width - 0.78, h, 1.5 + width - 0.78), disc.material);
    bar.position.y = y;
    bar.receiveShadow = true;
    slab.add(bar);
  }
  const patch = document.createElement('canvas');
  patch.width = patch.height = 128;
  const brush = patch.getContext('2d')!;
  const shade = brush.createRadialGradient(64, 64, 0, 64, 64, 64);
  shade.addColorStop(0, '#0009');
  shade.addColorStop(0.5, '#0004');
  shade.addColorStop(1, '#0000');
  brush.fillStyle = shade;
  brush.fillRect(0, 0, 128, 128);
  const contactTexture = new CanvasTexture(patch);
  const contact = () => {
    const m = new Mesh(
      new PlaneGeometry(1.1, 1.0),
      new MeshBasicMaterial({ map: contactTexture, transparent: true, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.002;
    return m;
  };
  plinth.add(contact());
  const holder = new Group();
  slab.add(contact());
  scene.add(plinth, slab, holder);

  /** Advance one actor by dt. Everything the candidate sees comes through here. */
  function step(actor: Actor, dt: number, more: Partial<Frame> = {}) {
    const { moods, frame } = actor;
    if (frame.reduced) moods.snap();
    else moods.step(dt);
    Object.assign(frame, more);
    frame.mood = moods.mood;
    frame.time += dt;
    frame.dt = dt;
    frame.beat = moods.beat;
    frame.voice = moods.mood === 'speaking' && !frame.reduced ? voiceLevel(frame.time) : 0;
    actor.model.update(frame);
  }
  function run(actor: Actor, seconds: number, more: Partial<Frame> = {}) {
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) step(actor, 1 / 60, more);
  }

  function copy(target: HTMLCanvasElement) {
    const src = renderer.domElement;
    if (target.width !== src.width || target.height !== src.height) {
      target.width = src.width;
      target.height = src.height;
    }
    target.getContext('2d')!.drawImage(src, 0, 0);
  }
  function size(w: number, h: number) {
    const width = Math.max(1, Math.round(w));
    const height = Math.max(1, Math.round(h));
    if (renderer.domElement.width !== width || renderer.domElement.height !== height) renderer.setSize(width, height, false);
    camera.aspect = w / h;
  }
  const ratio = () => Math.min(2, Math.max(1.4, devicePixelRatio));

  const target = new Vector3();
  function portrait(actor: Actor, shot: Shot, w: number, h: number, mode: 'portrait' | 'strip' = 'portrait') {
    size(w, h);
    const strip = mode === 'strip';
    slab.visible = strip;
    plinth.visible = mode === 'portrait';
    if (holder.children[0] !== actor.mount) {
      holder.clear();
      holder.add(actor.mount);
    }
    holder.rotation.y = shot.yaw;
    light(shot.night, strip);
    const close = shot.close && !strip && !shot.far && actor.moods.mood !== 'unbound';
    scene.background = backdrop(strip ? '#6f5a44' : actor.entry.light, shot.night, strip, close);
    const [centre, height] = strip ? [0.93, 2.3] : shot.far ? [1.05, 4.4] : close ? actor.entry.portraitFrame : actor.entry.frame;
    camera.fov = strip ? 7 : close ? 11 : 17;
    const width = close ? .435 : shot.far ? 2 : 1.25;
    const span = Math.max(height + Math.max(0, shot.pitch - 0.16) * 0.9, width / camera.aspect);
    const d = span / (2 * Math.tan((camera.fov * Math.PI) / 360));
    // On narrow views follow only the part of the path that would clip.
    // A seated or leaning figure can nominate the head joint as its close-up target.
    const travel = actor.model.root.position.x;
    const room = Math.max(0, (span * camera.aspect - width) / 2);
    const follow = close ? travel : travel - clamp(travel, -room, room);
    target.set(follow * Math.cos(shot.yaw), centre, -follow * Math.sin(shot.yaw));
    if (close && actor.focus) {
      actor.focus.getWorldPosition(target);
      target.y += actor.focus.userData.eyeHeight ?? 0;
    }
    camera.position.copy(target);
    camera.position.y += Math.sin(shot.pitch) * d;
    camera.position.z += Math.cos(shot.pitch) * d;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  // Count the actor's actual colour pass, including back faces and instancing.
  function measure() {
    const shadows = renderer.shadowMap.enabled;
    const visible = plinth.visible;
    try {
      plinth.visible = renderer.shadowMap.enabled = false;
      renderer.render(scene, camera);
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles };
    } finally {
      plinth.visible = visible;
      renderer.shadowMap.enabled = shadows;
    }
  }
  return { step, run, portrait, copy, ratio, measure, renderer };
}

// Review captures have their own deterministic clock, independent of workshop loading and motion preferences.
async function review(id: string) {
  const { step, run, portrait, copy, ratio } = studio();
  const entry = roster.find((e) => e.id === id);
  if (!entry) throw new Error('No design called ' + id);
  const actor = await createActor(entry);
  document.body.classList.add('solo');
  const canvas = get<HTMLCanvasElement>('#solo');
  canvas.hidden = false;
  const shot: Shot = {
    yaw: Number(query.get('yaw') ?? actor.entry.angle),
    pitch: Number(query.get('pitch') ?? 0.113),
    night: Number(query.get('night') ?? 0),
    far: query.has('far'),
    close: query.has('portrait'),
  };
  actor.frame.night = shot.night;
  if (query.has('sheet')) {
    const tiles: [string, Mood, Partial<Frame>][] = [
      ...SHOWN.map((m): [string, Mood, Partial<Frame>] => [m, m, {}]),
      ['unbound', 'unbound', {}],
      ['arriving', 'idle', { presence: 0.5 }],
    ];
    const tile = 480;
    canvas.width = 4 * tile;
    canvas.height = 2 * tile;
    canvas.style.cssText = 'width:100vw;height:auto;inset:0 auto auto 0';
    const context = canvas.getContext('2d')!;
    const scratch = document.createElement('canvas');
    tiles.forEach(([label, mood, more], i) => {
      actor.moods.set('idle');
      actor.moods.snap();
      run(actor, 1.2, { presence: 1 });
      actor.moods.set(mood);
      run(actor, Number(query.get('at') ?? 2.4), more);
      portrait(actor, shot, tile, tile);
      copy(scratch);
      context.drawImage(scratch, (i % 4) * tile, Math.floor(i / 4) * tile);
      context.font = '18px Tech, monospace';
      context.fillStyle = '#ebcb93';
      context.fillText(label.toUpperCase(), (i % 4) * tile + 18, Math.floor(i / 4) * tile + 32);
    });
    document.title = 'ready';
    return;
  }
  const mood = (query.get('mood') ?? 'idle') as Mood;
  const moving = query.has('move');
  const sway = (time: number): Partial<Frame> => {
    if (!moving) return {};
    actor.model.root.position.x = 0.4 * Math.sin(time * 1.6);
    return { travel: { x: 0.64 * Math.cos(time * 1.6), y: 0, z: 0 } };
  };
  const draw = () => {
    portrait(actor, shot, innerWidth * ratio(), innerHeight * ratio());
    copy(canvas);
  };
  if (query.has('t')) {
    run(actor, 1.2);
    actor.moods.set(mood);
    for (let t = 0; t < Number(query.get('t')); t += 1 / 60) step(actor, 1 / 60, sway(actor.frame.time));
    draw();
    document.title = 'ready';
    return;
  }
  actor.moods.set(mood);
  let last = performance.now();
  const loop = (now: number) => {
    step(actor, Math.min(0.05, (now - last) / 1000), sway(actor.frame.time));
    last = now;
    draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return;
}

// A render job contains only data. The same path runs locally when worker WebGL isn't available.
type Mode = 'portrait' | 'strip';
interface Job {
  id: string;
  width: number;
  height: number;
  mode: Mode;
  shot: Shot;
  mood: Mood;
  dt: number;
  reduced: boolean;
  presence: number;
  moving: boolean;
  look: Frame['look'];
  still?: boolean;
}

function painter(surface?: OffscreenCanvas) {
  const engine = studio(surface);
  const local = new Map<string, HTMLCanvasElement>();
  const actors = new Map<string, Promise<Actor>>();
  return async (job: Job) => {
    const { id, mood, shot, dt, moving, reduced, look, presence } = job;
    try {
      const pending = actors.get(id) ?? createActor(byId.get(id)!);
      actors.delete(id);
      actors.set(id, pending);
      // Preserve recent comparisons. Finished thumbnails live in the 2D cache.
      const oldest = actors.keys().next().value;
      if (actors.size > 9 && oldest !== undefined) {
        void actors.get(oldest)!.then(a => disposeCandidate(a.model), () => {});
        actors.delete(oldest);
        local.delete(oldest);
      }
      const actor = await pending;
      const t = actor.frame.time;
      actor.moods.set(mood, !job.still);
      if (job.still) actor.moods.snap();
      actor.frame.reduced = reduced;
      actor.model.root.position.x = moving ? 0.4 * Math.sin(t * 1.6) : 0;
      engine.step(actor, dt, {
        night: shot.night, presence, look,
        travel: { x: moving ? 0.64 * Math.cos(t * 1.6) : 0, y: 0, z: 0 },
      });
      engine.portrait(actor, shot, job.width, job.height, job.mode);
      if (surface) return surface.transferToImageBitmap();
      // Reuse a surface for each active view on browsers without worker WebGL.
      const key = job.still ? 'still' : id;
      const image = local.get(key) ?? document.createElement('canvas');
      local.set(key, image);
      engine.copy(image);
      return image;
    } catch {
      // A designer may be partway through a factory or update function.
      return null;
    }
  };
}

type Paint = ReturnType<typeof painter>;
type Reply = { index: number; image: ImageBitmap | null };
function startWorker() {
  // The existing candidate factories draw texture maps with document.createElement('canvas').
  // Give them equivalent offscreen surfaces without changing the hall or the review tools.
  const canvas = new OffscreenCanvas(1, 1);
  const scope = self as unknown as {
    fonts: FontFaceSet;
    postMessage(value: Reply | string, transfer?: Transferable[]): void;
  };
  Object.assign(self, { document: { createElement: () => new OffscreenCanvas(1, 1), fonts: scope.fonts } });
  if (scope.fonts && typeof FontFace !== 'undefined') {
    scope.fonts.add(new FontFace('Tech', 'url(/fonts/ShareTechMono-Regular.woff2)'));
  }
  let paint: Paint;
  try {
    paint = painter(canvas);
  } catch {
    scope.postMessage('unsupported');
    return;
  }
  self.onmessage = async ({ data }: MessageEvent<{index: number; job: Job}>) => {
    const image = await paint(data.job) as ImageBitmap | null;
    scope.postMessage({ index: data.index, image }, image ? [image] : []);
  };
}

function connect(makeWorker: () => Worker): Paint {
  // Initialize lazily so the controls are ready even on a browser that needs the main-thread path.
  let local: Paint | undefined;
  const fallback: Paint = (job) => (local ??= painter())(job);
  if (typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.transferToImageBitmap) return fallback;
  let worker: Worker;
  try {
    worker = makeWorker();
  } catch {
    return fallback;
  }
  const requests = new Map<number, (reply: ImageBitmap | null | undefined) => void>();
  let next = 0;
  let stopped = false;
  const stop = () => {
    stopped = true;
    worker.terminate();
    for (const done of requests.values()) done(undefined);
    requests.clear();
  };
  worker.onerror = stop;
  worker.onmessage = ({ data }: MessageEvent<Reply | string>) => {
    if (typeof data === 'string') return stop();
    requests.get(data.index)?.(data.image);
    requests.delete(data.index);
  };
  return async (job) => {
    if (stopped) return fallback(job);
    const result = await new Promise<ImageBitmap | null | undefined>((done) => {
      requests.set(++next, done);
      worker.postMessage({ index: next, job });
    });
    return result === undefined ? fallback(job) : result;
  };
}

const byId = new Map(roster.map((entry) => [entry.id, entry]));
if (typeof window === 'undefined') startWorker();

export function boot(makeWorker: () => Worker) {
  if (soloId) {
    void review(soloId).catch(() => { document.title = 'in progress'; });
    return;
  }
  const dialog = get<HTMLDialogElement>('dialog');
  const viewer = get('#viewer');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const pressed = (button: HTMLElement, on: boolean) => button.setAttribute('aria-pressed', String(on));
  function button(label: string, click: () => void) {
    const el = document.createElement('button');
    el.textContent = label;
    el.onclick = click;
    return el;
  }

  function stateButtons(selector: string, select: (mood: Mood) => void) {
    const labels = ['Idle', 'Listen', 'Think', 'Speak', 'Needs you', 'Approve', 'Away'];
    const buttons = MOODS.map((mood, i) => {
      const el = button(labels[i], () => select(mood));
      el.dataset.mood = mood;
      pressed(el, mood === 'idle');
      get(selector).append(el);
      return el;
    });
    return (mood: Mood) => buttons.forEach((el) => pressed(el, el.dataset.mood === mood));
  }

  function warning(message: string) {
    get('#warning').hidden = false;
    get('#warning').textContent = message;
  }
  let noticeTimer = 0;
  function notice(message: string) {
    clearTimeout(noticeTimer);
    get('#notice').textContent = message;
    noticeTimer = window.setTimeout(() => get('#notice').textContent = '', 3000);
  }
  async function copyPicks() {
    const value = roster.flatMap((e) => {
      const { verdict, note } = feedback.get(e.id);
      if (!verdict && !note.trim()) return [];
      return [batchKey(e) + ' | ' + e.name + ' (' + e.id + ') | ' + (verdict ?? 'unreviewed') + (note ? ' — ' + note : '')];
    }).join('\n');
    if (!value) return notice('Give a verdict or add a note first.');
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        return notice('Verdicts copied');
      }
    } catch { /* Try a selection in browsers that restrict async clipboard writes. */ }
    const text = document.createElement('textarea');
    text.value = value;
    text.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(text);
    text.focus();
    text.select();
    text.setSelectionRange(0, value.length);
    try {
      if (document.execCommand('copy')) return notice('Verdicts copied');
    } catch {
      // Offer a manual copy below.
    } finally {
      text.remove();
      get('#copy').focus();
    }
    window.prompt('Copy verdicts', value);
  }

  const search = get<HTMLInputElement>('#search');
  const group = get<HTMLSelectElement>('#group');
  const directions = (['family', 'artStyle', 'movement', 'palette', 'agents'] as const).map((key) => ({
    key, menu: get<HTMLSelectElement>('#' + key),
  }));
  const optionLabels: Record<string, string> = {
    Host: 'Human gestures', Impossible: 'Impossible motion', Precision: 'Mechanical precision',
    Organic: 'Organic flow', Separate: 'Works alone', Conduct: 'Directs lights', Assemble: 'Made of lights',
  };
  const status = get<HTMLSelectElement>('#status');
  const hide = get<HTMLInputElement>('#hide');
  let portraits = query.has('portrait');
  let bodies = query.get('bodies') !== '0' && !portraits;
  const portraitButton = get('#portraits');
  pressed(portraitButton, portraits);
  const row = get('#row');
  const note = get<HTMLInputElement>('#note');
  const selection = new Set<Entry>();
  const cards = new Map<Entry, HTMLElement>();
  const sections = new Map<string, HTMLElement>();
  const feedback = verdicts(() => { updatePicks(); filter(); });
  let matches = roster;
  let nightStrip = 0;

  function vote(entry: Entry, verdict: Vote | null) {
    if (!feedback.loaded || entry.pending) return;
    feedback.edit(entry.id, { verdict });
    updatePicks();
    filter();
  }

  function setupFeedback(container: HTMLElement, target: () => Entry, input: HTMLInputElement) {
    container.append(get<HTMLTemplateElement>('#votes').content.cloneNode(true));
    for (const el of container.querySelectorAll('button')) {
      const choice = el.dataset.vote as Vote;
      el.onclick = () => {
        const entry = target();
        vote(entry, choice === feedback.get(entry.id).verdict ? null : choice);
      };
    }
    input.oninput = () => {
      const entry = target();
      feedback.edit(entry.id, { note: input.value });
      if (input === note) cards.get(entry)!.querySelector('input')!.value = input.value;
    };
    input.onblur = feedback.flush;
    input.onkeydown = (event) => {
      if (event.key === 'Enter') { input.blur(); if (dialog.open) viewer.focus(); }
    };
  }

  function sync(container: HTMLElement, entry: Entry) {
    const record = feedback.get(entry.id);
    const disabled = !feedback.loaded || entry.pending;
    const input = container.querySelector('input')!;
    input.disabled = disabled;
    if (input.value !== record.note) input.value = record.note;
    for (const el of container.querySelectorAll<HTMLButtonElement>('[data-vote]')) {
      el.disabled = disabled;
      pressed(el, el.dataset.vote === record.verdict);
    }
    const add = container.querySelector<HTMLButtonElement>('.add, #include')!;
    pressed(add, selection.has(entry));
    add.disabled = entry.pending || (selection.size === 3 && !selection.has(entry));
  }

  function updatePicks() {
    for (const [entry, node] of cards) sync(node, entry);
    get('#tray').hidden = !selection.size;
    get('#selection').replaceChildren(...[...selection].map((e) => {
      const remove = button(e.name + ' ×', () => toggleCompare(e));
      remove.setAttribute('aria-label', 'Remove ' + e.name + ' from comparison');
      return remove;
    }));
    get<HTMLButtonElement>('#compare').disabled = selection.size < 2;
    get('#compare').textContent = selection.size === 1 ? 'Pick one more' : 'Compare ' + selection.size;
    if (dialog.open && current.length === 1) {
      sync(get('article'), current[0]);
      get('#include').textContent = selection.has(current[0]) ? '✓ Compare' : '+ Compare';
    }
  }

  function toggleCompare(entry: Entry) {
    if (!selection.delete(entry) && selection.size < 3) selection.add(entry);
    updatePicks();
  }

  function card(entry: Entry) {
    const node = get<HTMLTemplateElement>('#card').content.firstElementChild!.cloneNode(true) as HTMLElement;
    node.dataset.id = entry.id;
    node.classList.toggle('production', entry.id === 'aureole');
    const open = node.querySelector<HTMLButtonElement>('.open')!;
    open.setAttribute('aria-label', 'Open ' + entry.name);
    open.onclick = () => navigate([entry]);
    const pic = node.querySelector<HTMLElement>('.picture')!;
    still(pic, entry);
    node.querySelector('.name')!.textContent = entry.name;
    const study = !!entry.states.arriving && entry.live;
    if ((entry.image || study) && entry.order) {
      pic.dataset.number = String(entry.order).padStart(2, '0');
      node.querySelector<HTMLElement>('.meta')!.dataset.number = pic.dataset.number;
    }
    const attributes = [entry.family, entry.artStyle, entry.movement, entry.palette, entry.agents].filter(Boolean).join(' · ');
    node.querySelector('.meta')!.textContent = study ? '3D · ' + attributes : entry.image ? attributes || 'Concept' : entry.id === 'aureole'
      ? 'Current Steward' : entry.tone || entry.family || '3D study';
    if (entry.image || study || entry.id === 'aureole') node.querySelector('.summary')!.textContent = entry.idea;
    const add = node.querySelector<HTMLButtonElement>('.add')!;
    add.setAttribute('aria-label', 'Compare ' + entry.name);
    add.onclick = () => toggleCompare(entry);
    const input = node.querySelector('input')!;
    input.setAttribute('aria-label', 'Note for ' + entry.name);
    setupFeedback(node.querySelector('.votes')!, () => entry, input);
    cards.set(entry, node);
    open.onpointerenter = (event) => {
      if (event.pointerType !== 'touch' && !motion.matches && !entry.pending && entry.live && !dialog.open) preview(entry, pic);
    };
    open.onpointerleave = stopPreview;
    return node;
  }

  // The HD illustration and the live study share one identity and verdict.
  // Never swap a reference image for a preview when the pointer crosses it.
  const originals = get('#originals');
  const plates = new Map<Entry, HTMLElement>();
  let artOrder: Entry[] = [];
  function showOriginals() {
    const rank = (e: Entry) => {
      const v = feedback.get(e.id).verdict;
      return v === 'love' ? 0 : v === 'maybe' ? 1 : v === 'no' ? 3 : 2;
    };
    artOrder = matches.filter(e => e.artwork).sort((a,b) => rank(a)-rank(b));
    originals.hidden = !artOrder.length;
    originals.querySelector('small')!.textContent = String(artOrder.length).padStart(2, '0');
    originals.classList.toggle('portraits', portraits);
    for (const [entry, plate] of plates) {
      const index = artOrder.indexOf(entry);
      plate.hidden = index < 0;
      plate.style.order = String(index);
      plate.querySelector('.meta')!.textContent = ['Love', 'Maybe', '', 'No'][rank(entry)];
    }
  }

  function buildGroups() {
    for (const entry of roster) {
      if (entry.artwork) {
        const plate = button('', () => navigate([entry], 'art'));
        plate.setAttribute('aria-haspopup', 'dialog');
        plate.setAttribute('aria-label', 'Open original artwork for ' + entry.name);
        plate.dataset.source = entry.id;
        const pic = document.createElement('span');
        pic.className = 'picture plate';
        concept(pic, entry, entry.artwork);
        const name = document.createElement('span');
        name.textContent = entry.name;
        name.className = 'name';
        const vote = document.createElement('span');
        vote.className = 'meta';
        plate.append(pic, name, vote);
        originals.querySelector('.grid')!.append(plate);
        plates.set(entry, plate);
      }
      const key = batchKey(entry);
      let section = sections.get(key);
      if (!section) {
        section = document.createElement('section');
        sections.set(key, section);
        group.add(new Option(key));
        const heading = document.createElement('h3');
        heading.textContent = entry.batch;
        const date = document.createElement('time');
        date.textContent = entry.date;
        heading.append(document.createElement('small'));
        if (roster.some(e => batchKey(e) === key && e.body)) {
          const swap = button('Full figures', () => {
            if (portraits) portraitButton.click();
            else setBodies(!bodies);
          });
          swap.className = 'body-mode';
          heading.append(swap);
        }
        heading.append(date);
        const grid = document.createElement('div');
        grid.className = 'grid';
        section.append(heading, grid);
        get('#groups').append(section);
      }
      section.querySelector('.grid')!.append(card(entry));
    }
  }

  function lineup() {
    unwatchRow();
    row.replaceChildren();
    if (get('#strip').hidden) return;
    const concepts = matches.every((entry) => !entry.live);
    get('#strip .caption').textContent = concepts ? 'Concepts' : 'At one scale';
    for (const toggle of document.querySelectorAll<HTMLElement>('[data-night]')) toggle.hidden = concepts;
    row.classList.toggle('concepts', concepts);
    row.scrollLeft = 0;
    for (const entry of matches) {
      const slot = button(entry.name, () => navigate([entry]));
      const pic = document.createElement('span');
      pic.className = 'picture';
      slot.prepend(pic);
      row.append(slot);
      still(pic, entry, nightStrip);
    }
  }

  // A full figure and its earlier close-up use the same card, ID and feedback.
  function setBodies(next: boolean) {
    bodies = next;
    const url = new URL(location.href);
    if (bodies || portraits) url.searchParams.delete('bodies');
    else url.searchParams.set('bodies', '0');
    history.replaceState(history.state, '', url);
    for (const [pic, { entry, stripNight }] of tiles) {
      if (entry.body && !entry.pending && stripNight === undefined) showPrint(pic, entry, bodies);
    }
    filter();
  }

  function filter() {
    stopPreview();
    const term = search.value.trim().toLowerCase();
    get('#groups').classList.toggle('portraits', portraits);
    document.querySelectorAll<HTMLButtonElement>('.body-mode').forEach(b => {
      b.textContent = bodies ? 'Original portraits' : 'Full figures';
      pressed(b, bodies);
    });
    row.classList.toggle('portraits', portraits);
    const scope = roster.filter((e) => (!portraits || e.portrait || e.face) && (!group.value || batchKey(e) === group.value)
      && directions.every(({ key, menu }) => !menu.value || menu.value === e[key])
      && [e.name, e.id, e.family, e.tone, e.idea, e.artStyle, e.movement, e.palette, e.agents].join(' ').toLowerCase().includes(term));
    const ready = scope.filter((e) => !e.pending);
    const count = ready.filter((e) => feedback.get(e.id).verdict).length;
    const progress = get<HTMLProgressElement>('progress');
    progress.max = ready.length || 1;
    progress.value = count;
    get('#guide').textContent = count + ' / ' + ready.length + ' reviewed';
    matches = scope.filter((e) => {
      const value = feedback.get(e.id).verdict ?? 'unrated';
      if (status.value === 'shortlist') return value === 'love' || value === 'maybe';
      return (!hide.checked || value !== 'no') && (!status.value || status.value === value);
    });
    get('#results').hidden = !(portraits || term || group.value || status.value || hide.checked || directions.some(({ menu }) => menu.value));
    get('#count').textContent = matches.length ? matches.length + ' of ' + roster.length + ' designs' : 'No matching designs';
    const visible = new Set(matches);
    showOriginals();
    const counts = new Map<string, number>();
    for (const [entry, node] of cards) {
      node.hidden = !visible.has(entry);
      const key = batchKey(entry);
      if (!node.hidden) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [name, section] of sections) {
      section.hidden = !counts.has(name);
      section.querySelector('small')!.textContent = String(counts.get(name) ?? 0).padStart(2, '0');
    }
    get<HTMLButtonElement>('#review').disabled = !matches.some((e) => !e.pending);
    lineup();
  }

  function workshop() {
    buildGroups();
    // Keep earlier rejections off the landing grid. Explicit batch links show the complete round.
    hide.checked = !query.size;
    const verdict = query.get('verdict');
    if (verdict) status.value = verdict;
    const requested = roster.find((e) => e.batch === query.get('batch') || batchKey(e) === query.get('batch'));
    if (requested) group.value = batchKey(requested);
    function buildMenus() {
      const batch = roster.filter((e) => !group.value || group.value === batchKey(e));
      for (const { key, menu } of directions) {
        const values = new Set(batch.map((e) => e[key]).filter(Boolean));
        const previous = menu.value;
        menu.options.length = 1;
        for (const value of values) menu.add(new Option(optionLabels[value] ?? value, value));
        menu.hidden = values.size < 2;
        if (!menu.hidden && values.has(previous)) menu.value = previous;
      }
      get('#directions').hidden = directions.every(({ menu }) => menu.hidden);
    }
    buildMenus();
    for (const { key, menu } of directions) {
      const value = query.get(key);
      if (value && !menu.hidden && Array.from(menu.options).some((option) => option.value === value)) menu.value = value;
    }
    const applyFilters = () => {
      const url = new URL(location.href);
      if (portraits) url.searchParams.set('portrait', '1');
      else url.searchParams.delete('portrait');
      for (const { key, menu } of [{ key: 'batch', menu: group }, { key: 'verdict', menu: status }, ...directions]) {
        if (menu.value) url.searchParams.set(key, menu.value);
        else url.searchParams.delete(key);
      }
      history.replaceState(history.state, '', url);
      filter();
      const catalog = get('#catalog');
      if (catalog.getBoundingClientRect().top < 0) catalog.scrollIntoView({ block: 'start' });
    };
    search.oninput = filter;
    const changeFraming = (enabled: boolean) => {
      if (enabled === portraits) return;
      stopPreview();
      pressed(portraitButton, portraits = enabled);
      for (const [pic, tile] of tiles) {
        if (tile.entry.image || !tile.entry.portrait || tile.stripNight !== undefined || tile.entry.pending) continue;
        pic.replaceChildren();
        observer.unobserve(pic);
        observer.observe(pic);
      }
    };
    portraitButton.onclick = () => {
      changeFraming(!portraits);
      setBodies(!portraits);
      applyFilters();
    };
    group.onchange = () => { buildMenus(); applyFilters(); };
    for (const { menu } of directions) menu.onchange = applyFilters;
    status.onchange = () => {
      if (status.value === 'no') hide.checked = false;
      applyFilters();
    };
    hide.onchange = () => {
      if (hide.checked && status.value === 'no') status.value = '';
      applyFilters();
    };
    get('#clear').onclick = () => {
      changeFraming(false);
      if (!bodies) setBodies(true);
      search.value = group.value = status.value = '';
      for (const { menu } of directions) menu.value = '';
      buildMenus();
      hide.checked = false;
      applyFilters();
    };
    get('#review').onclick = () => {
      const ready = matches.filter((e) => !e.pending);
      navigate([ready.find((e) => !feedback.get(e.id).verdict) ?? ready[0]]);
    };
    get('#copy').onclick = copyPicks;
    get('#clear-selection').onclick = () => { selection.clear(); updatePicks(); };
    get('#compare').onclick = () => navigate([...selection]);
    get('#lineup').onclick = () => {
      const strip = get('#strip');
      strip.hidden = !strip.hidden;
      get('#lineup').setAttribute('aria-expanded', String(!strip.hidden));
      lineup();
      if (!strip.hidden) strip.scrollIntoView({ block: 'nearest' });
    };
    for (const el of document.querySelectorAll<HTMLElement>('[data-night]')) {
      el.onclick = () => {
        const left = row.scrollLeft;
        nightStrip = Number(el.dataset.night);
        for (const b of document.querySelectorAll<HTMLElement>('[data-night]')) pressed(b, el === b);
        lineup();
        row.scrollLeft = left;
      };
    }
    get('#left').onclick = () => row.scrollLeft -= row.clientWidth * 0.8;
    get('#right').onclick = () => row.scrollLeft += row.clientWidth * 0.8;
    updatePicks();
    filter();
    setupViewer();
    restore();
    new ResizeObserver(drawSoon).observe(viewer);
    void feedback.load().then(() => {
      if (dialog.open && current.length === 1) setOrder(current[0]);
    });
    motion.onchange = () => {
      stopPreview();
      if (motion.matches && dialog.open) {
        moving = false;
        pressed(get('#move'), false);
        setMood(mood);
      }
      drawSoon();
    };
  }

  // Portraits and line-up tiles have fixed aspect ratios. Neither closing a dialog nor resizing
  // invalidates them. The observer removes offscreen work, including cards skipped by a fast scroll.
  type Tile = { entry: Entry; stripNight?: number };
  const tiles = new Map<HTMLElement, Tile>();
  const queue = new Set<HTMLElement>();
  const snapshots = new Map<string, HTMLCanvasElement>();
  let unavailable = false;

  function pending(pic: HTMLElement) {
    pic.textContent = 'In progress';
    pic.classList.add('pending');
  }
  function failed(entry: Entry) {
    entry.pending = true;
    for (const [pic, tile] of tiles) if (tile.entry === entry) {
      observer.unobserve(pic);
      queue.delete(pic);
      pending(pic);
    }
    if (hover?.entry === entry) stopPreview();
    selection.delete(entry);
    updatePicks();
    if (current.includes(entry)) showPending();
    filter();
  }
  const paint = connect(makeWorker);
  async function render(job: Job) {
    try {
      const image = await paint(job);
      if (!image) failed(byId.get(job.id)!);
      return image;
    } catch {
      unavailable = true;
      warning('Turn on WebGL 2 to preview these designs. You can still browse and save verdicts.');
    }
  }
  function paste(canvas: HTMLCanvasElement, image: ImageBitmap | HTMLCanvasElement) {
    if (canvas.width !== image.width || canvas.height !== image.height) {
      canvas.width = image.width;
      canvas.height = image.height;
    }
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    if ('close' in image) image.close();
  }
  const observer = new IntersectionObserver((items) => {
    for (const item of items) {
      const pic = item.target as HTMLElement;
      if (item.isIntersecting && tiles.has(pic)) queue.add(pic);
      else queue.delete(pic);
    }
    scheduleTile();
  }, { rootMargin: '150px' });

  function showPrint(pic: HTMLElement, entry: Entry, body: boolean) {
    const src = body && entry.body || entry.image;
    if (pic.querySelector('img')?.getAttribute('src') === src) return;
    pic.replaceChildren();
    pic.classList.remove('face');
    pic.classList.toggle('tall', entry.tall || !!entry.body && body);
    concept(pic, entry, src);
  }
  function concept(pic: HTMLElement, entry: Entry, src = entry.image!) {
    if (pic.classList.contains('plate')) pic.style.setProperty('--cx', entry.artCenter + '%');
    const image = new Image();
    image.loading = pic.classList.contains('model') ? 'eager' : 'lazy';
    image.alt = entry.idea;
    image.onerror = () => {
      if (!pic.contains(image)) return;
      if (src === entry.body) {
        notice('Full figure unavailable. Showing the original portrait.');
        showPrint(pic, entry, false);
        return;
      }
      if (src !== entry.image) {
        image.remove();
        notice('Original art unavailable.');
        if (version !== 'live' && current[0] === entry) changeVersion('live');
        return;
      }
      pending(pic);
      failed(entry);
    };
    image.src = src;
    if (entry.face && src === entry.image) {
      // The detail viewport is square. Vertical art has 1.5 times as much height.
      // Clamp the origin so off-centre faces never pan past an edge.
      const [x, y, zoom] = entry.face;
      const origin = (centre: number, scale: number) => Math.max(0, Math.min(100, (centre * scale - 50) / (scale - 1))) + '%';
      pic.classList.add('face');
      pic.style.setProperty('--face-x', origin(x, zoom));
      pic.style.setProperty('--face-y', origin(y, entry.tall ? zoom * 1.5 : zoom));
      pic.style.setProperty('--face-zoom', String(zoom));
      const square = document.createElement('span');
      square.append(image);
      pic.append(square);
    } else pic.append(image);
  }
  function still(pic: HTMLElement, entry: Entry, stripNight?: number) {
    tiles.set(pic, { entry, stripNight });
    if (entry.pending) pending(pic);
    else if (entry.image && (!entry.live || stripNight === undefined)) showPrint(pic, entry, bodies);
    else {
      pic.classList.toggle('tall', entry.tall && stripNight === undefined);
      observer.observe(pic);
    }
  }
  function unwatchRow() {
    for (const [pic, tile] of tiles) {
      if (tile.stripNight === undefined) continue;
      observer.unobserve(pic);
      queue.delete(pic);
      tiles.delete(pic);
    }
  }

  let filling = false;
  function scheduleTile() {
    if (filling || !queue.size || dialog.open || unavailable) return;
    filling = true;
    requestAnimationFrame(async () => {
      try {
        const pic = queue.values().next().value;
        if (!pic || dialog.open) return;
        const { entry, stripNight } = tiles.get(pic)!;
        const close = portraits && entry.portrait && stripNight === undefined;
        const key = entry.id + ':' + (stripNight ?? (close ? 'head' : 'body'));
        let image = snapshots.get(key);
        if (!image) {
          const strip = stripNight !== undefined;
          const desired = Math.ceil(pic.clientWidth * Math.max(1.5, devicePixelRatio));
          const width = strip ? 240 : entry.tall ? clamp(desired, 440, 760) : clamp(desired, 640, 1120);
          const height = strip ? 400 : entry.tall ? (close ? width : width * 1.5) : width * .8;
          const result = await render({
            id: entry.id, width, height, mode: strip ? 'strip' : 'portrait',
            shot: { yaw: strip ? 0 : entry.angle, pitch: strip || close ? 0.045 : 0.113, night: stripNight ?? 0, far: false, close },
            mood: 'idle', dt: 0, reduced: motion.matches, presence: 1, moving: false, look: { yaw: 0, pitch: 0 }, still: true,
          });
          if (!result) return;
          image = document.createElement('canvas');
          paste(image, result);
          snapshots.set(key, image);
          if (!tiles.has(pic)) return;
          if (close !== (portraits && entry.portrait && !strip)) return;
        }
        const canvas = image.isConnected ? document.createElement('canvas') : image;
        if (canvas !== image) {
          canvas.width = image.width;
          canvas.height = image.height;
          canvas.getContext('2d')!.drawImage(image, 0, 0);
        }
        pic.prepend(canvas);
        observer.unobserve(pic);
        queue.delete(pic);
      } finally {
        filling = false;
        scheduleTile();
      }
    });
  }

  interface View {
    entry: Entry;
    canvas: HTMLCanvasElement;
  }
  let hover: View | undefined;
  let current: Entry[] = [];
  let views: View[] = [];
  let yaw = 0;
  let pitch = 0.113;
  let mood: Mood = 'idle';
  let night = 0;
  let far = false;
  let closeup = false;
  let moving = false;
  let presence = 1;
  let touring = -1;
  type Version = 'art' | 'pair' | 'live';
  let showingArt = false;
  let version: Version = 'live';
  const art = get<HTMLButtonElement>('#artwork');
  const pair = get('#pair');
  const cropArt = get('#crop-art');
  const atrium = byId.get('survey-atrium');
  const compareArt = get('#with-atrium');
  const zoomFace = get('#zoom-face');
  const figure = get('#figure');
  let showBody = false;
  function sourcePlate(entry: Entry, label?: string) {
    const source = document.createElement('div');
    source.className = 'source';
    source.dataset.source = entry.id;
    if (label) source.dataset.label = label;
    const surface = document.createElement('div');
    if (entry.image) {
      surface.className = 'model';
      showPrint(surface, entry, showBody && !closeup);
    } else {
      surface.className = 'model plate';
      concept(surface, entry, entry.artwork);
    }
    source.append(surface);
    viewer.prepend(source);
  }
  // The reference is read-only. Only the illustration on the right gets a vote.
  function framePrints(zoom: boolean, reference: boolean) {
    const useBody = showBody && !reference && current.some(e => e.body);
    const whole = useBody && !zoom;
    viewer.querySelectorAll<HTMLElement>(':scope > div:not(.source) .model').forEach((pic, i) => {
      if (current[i].body) showPrint(pic, current[i], whole);
    });
    const first = current[0];
    get<HTMLAnchorElement>('#full-print').href = (whole && first.body || first.image)!;
    figure.hidden = !current.some(e => e.body) || reference;
    pressed(figure, whole);
    figure.textContent = whole ? 'Original portrait' : 'Full figure';
    viewer.classList.toggle('portraits', zoom);
    pressed(zoomFace, zoom);
    zoomFace.textContent = zoom ? (useBody || first.tall ? 'Full figure' : 'Full portrait')
      : first.tall ? 'Detail' : 'Face detail';
    if (zoom && useBody) figure.hidden = true;
    const paired = reference && current.length === 1 && !!atrium?.artwork;
    pressed(compareArt, paired);
    compareArt.textContent = paired ? 'Hide Atrium' : 'Compare with Atrium';
    viewer.classList.toggle('paired', paired);
    const source = viewer.querySelector('.source');
    if (!paired) source?.remove();
    else if (!source && atrium) sourcePlate(atrium, atrium.name);
  }
  function frameArt() {
    viewer.classList.toggle('portraits', closeup);
    pressed(cropArt, closeup);
    const original = viewer.querySelector<HTMLElement>('.source .model');
    if (version === 'pair' && original && current[0].body) showPrint(original, current[0], showBody && !closeup);
  }
  function changeVersion(next: Version) {
    const entry = current[0];
    if (entry?.image && entry.live) {
      navigate(current, next);
      return;
    }
    if (!entry?.artwork || current.length > 1) return;
    version = next;
    showingArt = next === 'art';
    const paired = next === 'pair';
    art.textContent = showingArt ? 'View in 3D' : 'Original art';
    pressed(art, showingArt);
    pressed(pair, paired);
    pair.textContent = paired ? '3D only' : 'Side by side';
    cropArt.hidden = !showingArt;
    viewer.querySelector('.source')?.remove();
    const model = views[0].canvas.parentElement!.parentElement!;
    model.hidden = showingArt;
    if (next !== 'live') sourcePlate(entry);
    viewer.classList.toggle('paired', paired);
    showPending();
    frameArt();
    viewer.tabIndex = showingArt ? -1 : 0;
    viewer.setAttribute('aria-label', showingArt ? 'Original art' : 'Drag or use Shift and an arrow key to turn. Home resets the view.');
    const url = new URL(location.href);
    if (next === 'live') url.searchParams.delete('view');
    else url.searchParams.set('view', next);
    history.replaceState(history.state, '', url);
    setOrder(entry);
    if (!showingArt) drawSoon();
  }
  function toggleArt() { changeVersion(showingArt ? 'live' : 'art'); }
  let frame = 0;
  let last = 0;
  const pointer = { x: 0, y: 0 };

  function live(entry: Entry, canvas: HTMLCanvasElement): View {
    return { entry, canvas };
  }
  let hoverTimer = 0;
  function preview(entry: Entry, pic: HTMLElement) {
    stopPreview();
    hoverTimer = window.setTimeout(() => {
      const canvas = document.createElement('canvas');
      canvas.className = 'preview';
      pic.append(canvas);
      hover = live(entry, canvas);
      drawSoon();
    }, 110);
  }
  function stopPreview() {
    clearTimeout(hoverTimer);
    hover?.canvas.remove();
    hover = undefined;
  }

  // Keep at most one live frame in flight. Input still updates the next pose while
  // a heavy mesh is being constructed, without building up stale animation frames.
  let drawing = false;
  let dirty = false;
  function drawSoon() {
    dirty = true;
    if (!frame && !drawing) frame = requestAnimationFrame(draw);
  }
  async function draw(now: number) {
    frame = 0;
    dirty = false;
    if (unavailable) return;
    drawing = true;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    const detail = dialog.open;
    if (detail && showingArt) {
      drawing = false;
      last = 0;
      return;
    }
    if (detail) {
      const arriving = presence < 1;
      presence = motion.matches ? 1 : Math.min(1, presence + dt / 1.1);
      if (arriving && presence === 1) highlight(mood);
      if (touring >= 0) {
        touring += dt;
        const next = MOODS[Math.floor(touring / 2.8)];
        if (!next) setMood('idle');
        else if (mood !== next) setMood(next, true);
      }
    }
    const active = detail ? views : [hover];
    let playing = false;
    await Promise.all(active.map(async (view) => {
      if (!view || view.entry.pending || !view.entry.live) return;
      const { canvas, entry } = view;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const turn = entry.angle + (detail ? yaw : 0.28 * Math.sin(now * 0.0013));
      const look = Math.atan2(Math.sin(turn), Math.cos(turn));
      const scale = Math.min(Math.max(1.4, devicePixelRatio), 2, Math.sqrt(2_700_000 / (w*h)));
      const image = await render({
        id: entry.id, width: w * scale, height: h * scale, mode: 'portrait',
        shot: { yaw: turn, pitch: detail ? pitch : portraits ? 0.045 : 0.113, night: detail ? night : 0,
          far: detail && far, close: detail ? closeup : portraits && entry.portrait },
        mood: detail ? mood : 'idle', reduced: motion.matches, dt: motion.matches ? 0 : dt,
        presence: detail ? presence : 1, moving: detail && moving && !motion.matches,
        look: { yaw: detail ? clamp(-look + pointer.x * 0.55, -0.7, 0.7) : 0, pitch: detail ? pointer.y * 0.35 : 0 },
      });
      if (image) {
        paste(canvas, image);
        playing = true;
      }
    }));
    drawing = false;
    if (dirty || (playing && (!motion.matches || (dialog.open && touring >= 0)))) drawSoon();
    else last = 0;
  }

  let markMood: (mood: Mood) => void;
  function highlight(state: Mood | 'arriving') {
    for (const row of document.querySelectorAll<HTMLElement>('#poses [data-state]')) {
      if (row.dataset.state === state) row.setAttribute('aria-current', 'step');
      else row.removeAttribute('aria-current');
    }
  }
  function setMood(value: Mood, play = false) {
    if (!play) touring = -1;
    if (!play) presence = 1;
    mood = value;
    markMood(mood);
    highlight(presence < 1 ? 'arriving' : mood);
    pressed(get('#tour'), play);
    get('#tour').textContent = play ? 'Stop' : 'Play all';
    drawSoon();
  }
  function summon() {
    setMood('idle');
    if (!motion.matches) {
      presence = 0;
      highlight('arriving');
    }
  }
  function playAll() {
    touring = 0;
    presence = motion.matches || closeup ? 1 : 0;
    setMood('idle', true);
  }
  function resetView() {
    pointer.x = pointer.y = yaw = 0;
    const canFrame = current.every(e => e.portrait);
    get('#closeup').hidden = !canFrame;
    closeup = canFrame && portraits;
    pressed(get('#closeup'), closeup);
    frameArt();
    pitch = closeup ? .045 : .113;
    moving = far = false;
    presence = 1;
    pressed(get('#move'), false);
    pressed(get('#far'), false);
    setMood('idle');
  }

  function showPending() {
    for (const view of views) {
      if (view.entry.pending && view.canvas.parentElement) pending(view.canvas.parentElement);
    }
    get('#controls').hidden = showingArt || current.every((e) => e.pending || !e.live);
    const entry = current[0];
    const kind = showingArt ? 'Original artwork' : entry.pending ? 'In progress' : !entry.live ? entry.face ? 'Illustration' : 'Concept' :
      entry.id === 'aureole' ? 'In production' : '3D study';
    const traits = [entry.movement, entry.palette, entry.agents].map((v) => optionLabels[v] ?? v);
    get('#index').textContent = [kind, entry.family, entry.artStyle, entry.tone, ...traits].filter(Boolean).join(' / ');
    get('#story').hidden = entry.pending;
    get('.keys .cycle').hidden = entry.pending || (!entry.live && !get('#poses').childElementCount);
    get('.keys .cycle span').textContent = showingArt ? 'View in 3D' : !entry.live ? 'Next description' : 'Next state';
    get('#try').hidden = !entry.live || entry.pending;
    get('#idea').textContent = entry.pending ? 'This study is still in progress.' : entry.idea;
  }

  let order: Entry[] = [];
  function showPoses(entry: Entry) {
    const poses = get('#poses');
    poses.replaceChildren();
    const names = ['Arriving', 'Idle', 'Listening', 'Thinking', 'Speaking', 'Needs you', 'Approved', 'Away'];
    (['arriving', ...MOODS] as const).forEach((key, i) => {
      const line = entry.states[key];
      if (!line) return;
      const pair = document.createElement('div');
      const label = document.createElement('dt');
      const description = document.createElement('dd');
      if (!entry.live) label.textContent = names[i];
      else {
        pair.dataset.state = key;
        const action = button(names[i], () => {
          if (showingArt) toggleArt();
          if (key === 'arriving') summon();
          else setMood(key);
        });
        label.append(action);
      }
      description.textContent = line;
      pair.append(label, description);
      poses.append(pair);
    });
    poses.hidden = !poses.childElementCount;
  }
  function setOrder(entry: Entry) {
    const sources = artOrder.includes(entry) ? artOrder : roster.filter(e => e.artwork);
    order = (version !== 'live' && entry.artwork ? sources : matches.includes(entry) ? matches : roster)
      .filter((e) => !e.pending || e === entry);
    get('#place').textContent = (order.indexOf(entry) + 1) + ' / ' + order.length;
    get('.switch').hidden = current.length > 1 || order.length === 1;
  }
  function show(entries: Entry[]) {
    stopPreview();
    const compare = entries.length > 1;
    const entry = entries[0];
    current = entries;
    const requested = new URLSearchParams(location.search).get('view');
    const illustrated = entries.every(e => e.image && e.live && !e.pending);
    showingArt = illustrated && (requested === 'art' || requested === 'atrium');
    const paired = illustrated && !compare && requested === 'pair';
    version = showingArt ? 'art' : paired ? 'pair' : 'live';
    viewer.classList.remove('paired');
    pressed(art, showingArt);
    pressed(pair, paired);
    pair.hidden = compare;
    pair.textContent = paired ? '3D only' : 'Side by side';
    cropArt.hidden = true;
    art.textContent = showingArt ? 'View in 3D' : 'Original art';
    get('#versions').hidden = !illustrated && (!entry.artwork || compare);
    get<HTMLAnchorElement>('#full-art').hidden = illustrated;
    if (entry.artwork) get<HTMLAnchorElement>('#full-art').href = entry.artwork;
    const prints = entries.every(e => e.face && !e.pending && (!e.live || showingArt));
    get('#print-tools').hidden = !prints;
    compareArt.hidden = compare || !atrium?.artwork;
    const full = get<HTMLAnchorElement>('#full-print');
    full.hidden = compare;
    if (entry.image) full.href = entry.image;
    dialog.classList.toggle('comparing', compare);
    setOrder(entry);
    get('#title').textContent = compare ? 'Compare designs' : entry.name;
    get('#bio').textContent = entry.copy;
    get('blockquote').textContent = entry.line ? '“' + entry.line + '”' : '';
    showPoses(entry);
    get('#rationale').hidden = !entry.fits && !entry.build;
    get('#fits').previousElementSibling!.toggleAttribute('hidden', !entry.fits);
    get('#build').previousElementSibling!.toggleAttribute('hidden', !entry.build);
    get('#fits').textContent = entry.fits;
    get('#build').textContent = entry.build;
    get<HTMLAnchorElement>('#try').href = './?steward=' + entry.id + '#ask';
    const original = entry.redo && byId.get(entry.redo);
    get('#original').hidden = !original;
    if (original) {
      const pair = entry.image || entry.states.arriving;
      get('#original').textContent = entry.face ? 'Compare with earlier 3D · ' + original.name + ' →'
        : pair ? 'Compare with ' + original.name + ' →' : 'View original · ' + original.name + ' →';
      get('#original').onclick = () => navigate(pair ? [original, entry] : [original]);
    }
    // A framing change in the dialog follows arrow navigation without reloading the grid.
    if (!dialog.open) showBody = bodies;
    viewer.replaceChildren();
    views = entries.map((e) => {
      const panel = document.createElement('div');
      if (prints) panel.dataset.label = e.name;
      const picture = document.createElement('div');
      const canvas = document.createElement('canvas');
      picture.className = 'model';
      if (e.image && !e.pending && (!e.live || showingArt)) showPrint(picture, e, showBody);
      else picture.append(canvas);
      panel.append(picture);
      if (compare) panel.append(button(e.name, () => navigate([e])));
      viewer.append(panel);
      return live(e, canvas);
    });
    showPending();
    const staticView = get('#controls').hidden;
    viewer.tabIndex = staticView ? -1 : 0;
    viewer.setAttribute('aria-label', staticView ? 'Concept art' : 'Drag or press Shift and an arrow key to turn. Home resets the view.');
    resetView();
    if (prints) framePrints(portraits || requested === 'atrium', requested === 'atrium');
    else if (paired) {
      sourcePlate(entry);
      viewer.classList.add('paired');
    } else if (entry.artwork && (requested === 'art' || requested === 'pair')) changeVersion(requested);
    if (!motion.matches && !staticView && !showingArt && entries.some(e => e.live && e.states.arriving)) playAll();
    if (!dialog.open) dialog.showModal();
    // The comparison label that had focus may have been removed with its panel.
    // Keep arrow keys and verdict shortcuts inside the open dialog.
    if (!dialog.contains(document.activeElement) || compare) get('#close').focus({ preventScroll: true });
    get('article').scrollTop = dialog.scrollTop = 0;
    updatePicks();
  }

  // Entering the viewer adds one history entry. Paging replaces it, so Back returns
  // directly to the filtered grid, and Forward restores the last design or comparison.
  function navigate(entries: Entry[], display: Version | 'atrium' = 'live') {
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.set('id', entries.map((e) => e.id).join(','));
    if (display === 'live') url.searchParams.delete('view');
    else url.searchParams.set('view', display);
    if (dialog.open) history.replaceState(history.state, '', url);
    else history.pushState({ fromWorkshop: true }, '', url);
    show(entries);
  }
  function restore() {
    const value = new URLSearchParams(location.search).get('id') || location.hash.slice(1);
    const entries = [...new Set(value.split(','))].map((id) => byId.get(id)).filter((e): e is Entry => !!e).slice(0, 3);
    if (entries.length) {
      if (current.map((e) => e.id).join(',') !== value) show(entries);
    } else if (dialog.open) {
      dialog.close();
      current = [];
      views = [];
      scheduleTile();
      drawSoon();
    }
  }
  function closeViewer() {
    if (history.state?.fromWorkshop) history.back();
    else {
      const url = new URL(location.href);
      url.searchParams.delete('id');
      url.searchParams.delete('view');
      url.hash = '';
      history.replaceState(null, '', url);
      restore();
    }
  }
  function turnPage(delta: number) {
    if (current.length !== 1) return;
    // Keep the current position until the next arrow press, even if this vote
    // just removed the current card from the filtered grid.
    for (let i = 1; i <= order.length; i++) {
      const next = order[(order.indexOf(current[0]) + i * delta + order.length) % order.length];
      if (!next.pending && matches.includes(next)) {
        const keepPortrait = get('#print-tools').hidden && closeup !== portraits;
        const keepPrint = !get('#print-tools').hidden && current[0].face && next.face;
        const zoom = viewer.classList.contains('portraits');
        const compare = keepPrint && viewer.classList.contains('paired');
        navigate([next], compare ? 'atrium' : version);
        if (keepPrint && zoom !== viewer.classList.contains('portraits')) zoomFace.click();
        if (keepPortrait && !get('#closeup').hidden) get('#closeup').click();
        return;
      }
    }
    closeViewer();
  }

  function setupViewer() {
    window.addEventListener('popstate', restore);
    window.addEventListener('hashchange', restore);
    markMood = stateButtons('dialog .moods', (m) => setMood(m));
    setupFeedback(get('article .votes'), () => current[0], note);
    get('#include').onclick = () => toggleCompare(current[0]);
    art.onclick = toggleArt;
    pair.onclick = () => changeVersion(version === 'pair' ? 'live' : 'pair');
    cropArt.onclick = () => get('#closeup').click();
    figure.onclick = () => {
      showBody = !showBody;
      framePrints(false, false);
    };
    zoomFace.onclick = () => framePrints(!viewer.classList.contains('portraits'), viewer.classList.contains('paired'));
    compareArt.onclick = () => {
      const reference = !viewer.classList.contains('paired');
      framePrints(reference || viewer.classList.contains('portraits'), reference);
      const url = new URL(location.href);
      if (reference) url.searchParams.set('view', 'atrium');
      else url.searchParams.delete('view');
      history.replaceState(history.state, '', url);
    };
    get('#tour').onclick = () => {
      if (touring >= 0) setMood(mood);
      else playAll();
    };
    get('#summon').onclick = summon;
    get('#move').onclick = () => {
      pressed(get('#move'), moving = !moving);
      drawSoon();
    };
    get('#closeup').onclick = () => {
      pressed(get('#far'), far = false);
      pressed(get('#closeup'), closeup = !closeup);
      frameArt();
      pitch = closeup ? .045 : .113;
      drawSoon();
    };
    get('#far').onclick = () => {
      if (closeup) {
        pressed(get('#closeup'), closeup = false);
        frameArt();
        pitch = .113;
      }
      pressed(get('#far'), far = !far);
      drawSoon();
    };
    get('#night').onclick = () => {
      night = 1 - night;
      pressed(get('#night'), !!night);
      drawSoon();
    };
    get('#next').onclick = () => turnPage(1);
    get('#prev').onclick = () => turnPage(-1);
    get('#close').onclick = closeViewer;
    dialog.oncancel = (event) => {
      event.preventDefault();
      closeViewer();
    };
    dialog.onclick = (event) => {
      if (event.target === dialog) closeViewer();
    };
    dialog.onkeydown = (event) => {
      if (event.target === note || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === ' ' && showingArt) {
        toggleArt();
      } else if (event.key === ' ' && !get('#controls').hidden) {
        setMood(MOODS[(MOODS.indexOf(mood) + 1) % MOODS.length]);
      } else if (event.key === ' ' && current.length === 1 && !get('.keys .cycle').hidden) {
        const active = get('#poses [aria-current]');
        const next = active?.nextElementSibling ?? get('#poses').firstElementChild!;
        active?.removeAttribute('aria-current');
        next.setAttribute('aria-current', 'step');
        next.scrollIntoView({ block: 'nearest' });
      } else if (current.length === 1 && ['1', '2', '3'].includes(event.key)) {
        vote(current[0], choices[Number(event.key) - 1]);
      } else if (event.key === 'Home') {
        if (!get('#print-tools').hidden) framePrints(portraits, viewer.classList.contains('paired'));
        else resetView();
      }
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const delta = event.key === 'ArrowLeft' ? -1 : 1;
        if (event.shiftKey || current.length > 1) yaw += delta * 0.24;
        else turnPage(delta);
      } else return;
      event.preventDefault();
      drawSoon();
    };
    let x = 0;
    let y = 0;
    viewer.onpointerdown = (event) => {
      if (get('#controls').hidden || !event.isPrimary || event.button !== 0 || event.target instanceof HTMLButtonElement) return;
      viewer.setPointerCapture(event.pointerId);
      x = event.clientX;
      y = event.clientY;
    };
    viewer.onpointermove = (event) => {
      const box = viewer.getBoundingClientRect();
      pointer.x = clamp(((event.clientX - box.left) / box.width) * 2 - 1, -1, 1);
      pointer.y = clamp(((event.clientY - box.top) / box.height) * 2 - 1, -1, 1);
      if (viewer.hasPointerCapture(event.pointerId)) {
        yaw += (event.clientX - x) * 0.012;
        pitch = clamp(pitch + (event.clientY - y) * 0.006, -0.12, 0.52);
        x = event.clientX;
        y = event.clientY;
        drawSoon();
      }
    };
    viewer.onpointerleave = () => (pointer.x = pointer.y = 0);
  }

  workshop();
}
