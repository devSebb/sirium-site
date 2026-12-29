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
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MOODS, Moods, voiceLevel, type Candidate, type Frame, type Mood } from './gl/candidates/kit';
import { blankFrame, GROUPS, roster, type Entry } from './gl/candidates/roster';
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
}

interface Shot {
  yaw: number;
  pitch: number;
  night: number;
  far: boolean;
}

async function createActor(entry: Entry): Promise<Actor> {
  const model = await entry.create().catch((error) => {
    if (!soloId) throw error;
    console.warn(entry.name + ' did not load', error);
    return { root: new Group(), update() {} };
  });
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
  return { entry, model, moods, frame: blankFrame(moods), mount };
}

function studio(canvas?: OffscreenCanvas) {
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
  function backdrop(tint: string, night: number, wide: boolean): Texture {
    const name = tint + (night > 0.5 ? 'n' : 'd') + (wide ? 'w' : '');
    let texture = backdrops.get(name);
    if (!texture) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const context = canvas.getContext('2d')!;
      const centre = new Color(tint).multiplyScalar(night > 0.5 ? 0.3 : 1);
      const mid = new Color(night > 0.5 ? 0x14131a : 0x29241f);
      const rim = new Color(night > 0.5 ? 0x0c0c11 : 0x191715);
      const g = wide
        ? context.createLinearGradient(0, 0, 0, 256)
        : context.createRadialGradient(128, 112, 0, 128, 112, 190);
      if (wide) {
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

  const black = new Color(0);
  function portrait(actor: Actor, shot: Shot, w: number, h: number, mode: 'portrait' | 'hero' | 'strip' = 'portrait') {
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
    scene.background = mode === 'hero' ? black : backdrop(strip ? '#6f5a44' : actor.entry.light, shot.night, strip);
    const [centre, height] = strip ? [0.93, 2.3] : shot.far ? [1.05, 4.4] : actor.entry.frame;
    camera.fov = strip ? 7 : 17;
    const span = Math.max(height + Math.max(0, shot.pitch - 0.16) * 0.9, (shot.far ? 2 : 1.25) / camera.aspect);
    const d = span / (2 * Math.tan((camera.fov * Math.PI) / 360));
    camera.position.set(0, centre + Math.sin(shot.pitch) * d, Math.cos(shot.pitch) * d);
    camera.lookAt(0, centre, 0);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  return { step, run, portrait, copy, ratio };
}

// Review captures have their own deterministic clock, independent of archive loading and motion preferences.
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
type Mode = 'portrait' | 'hero' | 'strip';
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
      if (!actors.has(id)) actors.set(id, createActor(byId.get(id)!));
      const actor = await actors.get(id)!;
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
    void review(soloId);
    return;
  }
  const dialog = get<HTMLDialogElement>('dialog');
  const viewer = get('#viewer');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const chosen = roster.find((entry) => entry.chosen)!;
  const takes = roster.filter((entry) => entry.redo);
  const groups = [...GROUPS, 'Set aside'];
  const category = (entry: Entry) => entry.shelved ? 'Set aside' : entry.group!;
  const statusOf = (entry: Entry) => entry.pending ? 'In progress' : entry.chosen ? 'Chosen for v1'
    : entry.shelved ? 'Set aside' : entry.redo ? 'New take' : 'Reviewed';
  const lead = (entry: Entry) => entry.redo ? byId.get(entry.redo)?.name + ' → ' + entry.style : entry.tone;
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

  // Keep the picks local to this browser. On a plain HTTP LAN, the Clipboard API may be absent.
  interface PickRecord { star: boolean; note: string }
  const storageKey = 'sirium.steward.picks.v1';
  const picks = new Map<Entry, PickRecord>();
  function warning(message: string) {
    get('#warning').hidden = false;
    get('#warning').textContent = message;
  }
  function readPicks() {
    let stored: Record<string, PickRecord> = {};
    try {
      stored = JSON.parse(localStorage.getItem(storageKey) || '{}') ?? {};
    } catch {
      warning('Picks are available only until you reload this page.');
    }
    for (const entry of roster) {
      const value = stored[entry.id];
      picks.set(entry, { star: value?.star === true, note: typeof value?.note === 'string' ? value.note : '' });
    }
  }
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries([...picks].map(([e, value]) => [e.id, value]))));
    } catch {
      warning('Picks could not be saved. Copy them before leaving this page.');
    }
  }
  let noticeTimer = 0;
  function notice(message: string) {
    clearTimeout(noticeTimer);
    get('#notice').textContent = message;
    noticeTimer = window.setTimeout(() => get('#notice').textContent = '', 3000);
  }
  const starred = () => roster.filter((e) => picks.get(e)!.star);
  async function copyPicks() {
    const value = starred().map((e) => {
      const note = picks.get(e)!.note.trim();
      return e.name + (e.redo ? ' (' + lead(e) + ')' : '') + (note ? ' — ' + note : '');
    }).join('\n');
    if (!value) return notice('Star a design to add it to your picks.');
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        return notice('Picks copied');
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
      if (document.execCommand('copy')) return notice('Picks copied');
    } catch {
      // Offer a manual copy below.
    } finally {
      text.remove();
      get('#copy').focus();
    }
    window.prompt('Copy your picks', value);
  }

  const search = get<HTMLInputElement>('#search');
  const group = get<HTMLSelectElement>('#group');
  const family = get<HTMLSelectElement>('#family');
  const status = get<HTMLSelectElement>('#status');
  const row = get('#row');
  const hero = get<HTMLCanvasElement>('#hero canvas');
  let onlyStars = false;
  let matches = roster;
  let nightStrip = 0;
  const selection = new Set<Entry>();
  const cards: { entry: Entry; node: HTMLElement; reference: boolean }[] = [];
  const sections = new Map<string, HTMLElement>();

  function updatePicks() {
    const count = starred().length;
    get('#starred').textContent = '★ Starred · ' + count;
    pressed(get('#starred'), onlyStars);
    get('#copy').toggleAttribute('disabled', !count);
    for (const { entry, node } of cards) {
      const star = node.querySelector('button.star')!;
      const pick = picks.get(entry)!;
      star.textContent = pick.star ? '★' : '☆';
      star.setAttribute('aria-pressed', String(pick.star));
      node.querySelector('.note')!.textContent = pick.note;
      const add = node.querySelector<HTMLButtonElement>('.add')!;
      pressed(add, selection.has(entry));
      add.disabled = entry.pending || (selection.size === 3 && !selection.has(entry));
      add.textContent = selection.has(entry) ? '✓ Compare' : '+ Compare';
    }
    get('#tray').hidden = !selection.size;
    get('#selection').replaceChildren(...[...selection].map((e) => {
      const remove = button(e.name + ' ×', () => toggleCompare(e));
      remove.setAttribute('aria-label', 'Remove ' + e.name + ' from comparison');
      return remove;
    }));
    get<HTMLButtonElement>('#compare').disabled = selection.size < 2;
    get('#compare').textContent = selection.size === 1 ? 'Pick one more' : 'Compare ' + selection.size;
    if (dialog.open && current.length === 1) {
      const entry = current[0];
      const star = picks.get(entry)!.star;
      pressed(get('#favorite'), star);
      get('#favorite').textContent = star ? '★ Starred' : '☆ Star';
      pressed(get('#include'), selection.has(entry));
      get('#include').textContent = selection.has(entry) ? '✓ Compare' : '+ Compare';
      get<HTMLButtonElement>('#include').disabled = entry.pending || (selection.size === 3 && !selection.has(entry));
    }
  }

  function toggleStar(entry: Entry) {
    const pick = picks.get(entry)!;
    pick.star = !pick.star;
    save();
    updatePicks();
    if (onlyStars) filter();
  }
  function toggleCompare(entry: Entry) {
    if (!selection.delete(entry) && selection.size < 3) selection.add(entry);
    updatePicks();
  }

  function card(entry: Entry, reference = false) {
    const node = document.createElement('div');
    node.className = 'card';
    node.dataset.id = entry.id;
    const open = button('', () => navigate([entry]));
    open.className = 'open';
    open.setAttribute('aria-haspopup', 'dialog');
    open.innerHTML = '<span class="picture"></span><span class="name"></span><span class="meta"></span><span class="note"></span>';
    const pic = open.querySelector<HTMLElement>('.picture')!;
    still(pic, entry);
    open.querySelector('.name')!.textContent = entry.name;
    open.querySelector('.meta')!.textContent = reference ? 'Original' : entry.chosen ? 'Chosen for v1' : lead(entry);
    const star = button('', () => toggleStar(entry));
    star.className = 'star';
    star.setAttribute('aria-label', 'Star ' + entry.name);
    const add = button('', () => toggleCompare(entry));
    add.className = 'add';
    add.setAttribute('aria-label', 'Compare ' + entry.name);
    node.append(open, star, add);
    cards.push({ entry, node, reference });
    open.onpointerenter = (event) => {
      if (event.pointerType !== 'touch' && !motion.matches && !entry.pending && !dialog.open) preview(entry, pic);
    };
    open.onpointerleave = stopPreview;
    return node;
  }
  function buildGroups() {
    for (const name of groups) {
      const section = document.createElement('section');
      sections.set(name, section);
      const heading = document.createElement('h3');
      heading.textContent = name;
      heading.append(document.createElement('small'));
      section.append(heading);
      const grid = document.createElement('div');
      grid.className = 'grid';
      const entries = roster.filter((e) => category(e) === name);
      if (name === 'New takes') {
        grid.classList.add('takes');
        for (const id of new Set(takes.map((e) => e.redo!))) {
          const trio = document.createElement('div');
          trio.className = 'trio';
          trio.append(card(byId.get(id)!, true), ...entries.filter((e) => e.redo === id).map((e) => card(e)));
          grid.append(trio);
        }
      } else grid.append(...entries.map((e) => card(e)));
      section.append(grid);
      get('#groups').append(section);
    }
  }

  function lineup() {
    unwatchRow();
    row.replaceChildren();
    if (get('#strip').hidden) return;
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

  function filter() {
    stopPreview();
    const term = search.value.trim().toLowerCase();
    const narrow = !!(term || family.value || status.value || onlyStars);
    matches = roster.filter((e) => (!onlyStars || picks.get(e)!.star)
      && (!group.value || category(e) === group.value) && (!family.value || e.family === family.value)
      && (!status.value || statusOf(e) === status.value
        || (status.value === 'Reviewed' && !e.redo && !e.shelved)
        || (status.value === 'New take' && e.redo))
      && e.name.toLowerCase().includes(term));
    get('#results').hidden = !(narrow || group.value);
    get('#count').textContent = matches.length ? matches.length + ' of ' + roster.length + ' designs' : 'No matching designs';
    for (const { entry, node, reference } of cards) node.hidden = reference ? narrow : !matches.includes(entry);
    for (const [name, section] of sections) {
      const count = matches.filter((e) => category(e) === name).length;
      section.hidden = !count;
      section.querySelector('small')!.textContent = String(count);
      section.classList.toggle('narrow', narrow);
    }
    lineup();
  }

  function archive() {
    readPicks();
    const aside = roster.filter((entry) => entry.shelved).length;
    get('#guide').textContent = `${roster.length} designs · ${takes.length} new takes · ${roster.length - takes.length - aside} reviewed · ${aside} set aside`;
    get('#chosen').textContent = chosen.name;
    get('#concept').textContent = 'Sirium’s guide takes the form of a single line of light. Each state has its own shape, even from across the hall.';
    get('#inspect').onclick = get('#hero').onclick = () => navigate([chosen]);
    const mark = stateButtons('.hero .moods', (mood) => {
      heroMood = mood;
      mark(mood);
      drawSoon();
    });
    for (const name of groups) group.add(new Option(name));
    for (const name of [...new Set(roster.map((e) => e.family))].sort()) family.add(new Option(name));
    for (const name of ['Chosen for v1', 'New take', 'Reviewed', 'Set aside', 'In progress']) status.add(new Option(name));
    buildGroups();
    const applyFilters = () => {
      filter();
      const catalog = get('#catalog');
      if (catalog.getBoundingClientRect().top < 0) catalog.scrollIntoView({ block: 'start' });
    };
    search.oninput = group.onchange = family.onchange = status.onchange = applyFilters;
    get('#starred').onclick = () => {
      onlyStars = !onlyStars;
      updatePicks();
      applyFilters();
    };
    get('#clear').onclick = () => {
      search.value = group.value = family.value = status.value = '';
      onlyStars = false;
      updatePicks();
      applyFilters();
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
    new IntersectionObserver(([item]) => {
      heroVisible = item.isIntersecting;
      if (heroVisible) drawSoon();
    }).observe(hero);
    new ResizeObserver(drawSoon).observe(viewer);
    new ResizeObserver(drawSoon).observe(hero);
    motion.onchange = () => { stopPreview(); drawSoon(); };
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
    if (status.value) filter();
  }
  const paint = connect(makeWorker);
  async function render(job: Job) {
    try {
      const image = await paint(job);
      if (!image) failed(byId.get(job.id)!);
      return image;
    } catch {
      unavailable = true;
      warning('Turn on WebGL 2 to preview these designs. You can still browse and save picks.');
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

  function still(pic: HTMLElement, entry: Entry, stripNight?: number) {
    tiles.set(pic, { entry, stripNight });
    if (entry.pending) pending(pic);
    else observer.observe(pic);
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
        const key = entry.id + ':' + (stripNight ?? 'portrait');
        let image = snapshots.get(key);
        if (!image) {
          const strip = stripNight !== undefined;
          const result = await render({
            id: entry.id, width: strip ? 240 : 440, height: strip ? 400 : 352, mode: strip ? 'strip' : 'portrait',
            shot: { yaw: strip ? 0 : entry.angle, pitch: strip ? 0.045 : 0.113, night: stripNight ?? 0, far: false },
            mood: 'idle', dt: 0, reduced: motion.matches, presence: 1, moving: false, look: { yaw: 0, pitch: 0 }, still: true,
          });
          if (!result) return;
          image = document.createElement('canvas');
          paste(image, result);
          snapshots.set(key, image);
          if (!tiles.has(pic)) return;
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
  let heroVisible = false;
  let heroMood: Mood = 'idle';
  let hover: View | undefined;
  let current: Entry[] = [];
  let views: View[] = [];
  let yaw = 0;
  let pitch = 0.113;
  let mood: Mood = 'idle';
  let night = 0;
  let far = false;
  let moving = false;
  let presence = 1;
  let touring = -1;
  let frame = 0;
  let last = 0;
  const pointer = { x: 0, y: 0 };

  function live(entry: Entry, canvas: HTMLCanvasElement): View {
    return { entry, canvas };
  }
  const featured = live(chosen, hero);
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
    if (detail) {
      presence = motion.matches ? 1 : Math.min(1, presence + dt / 1.3);
      if (touring >= 0) {
        touring += dt;
        const next = MOODS[Math.floor(touring / 2.8)];
        if (!next) setMood('idle');
        else if (mood !== next) setMood(next, true);
      }
    }
    const active = detail ? views : [heroVisible ? featured : undefined, hover];
    let playing = false;
    await Promise.all(active.map(async (view) => {
      if (!view || view.entry.pending) return;
      const { canvas, entry } = view;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const feature = view === featured;
      const turn = entry.angle + (detail ? yaw : feature ? 0 : 0.28 * Math.sin(now * 0.0013));
      const look = Math.atan2(Math.sin(turn), Math.cos(turn));
      const scale = Math.min(devicePixelRatio, detail && current.length === 1 ? 1.75 : 1.5);
      const image = await render({
        id: entry.id, width: w * scale, height: h * scale, mode: feature ? 'hero' : 'portrait',
        shot: { yaw: turn, pitch: detail ? pitch : 0.113, night: detail ? night : 0, far: detail && far },
        mood: detail ? mood : feature ? heroMood : 'idle', reduced: motion.matches, dt: motion.matches ? 0 : dt,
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
  function setMood(value: Mood, play = false) {
    if (!play) touring = -1;
    mood = value;
    markMood(mood);
    pressed(get('#tour'), play);
    get('#tour').textContent = play ? 'Stop' : 'Play all';
    drawSoon();
  }
  function resetView() {
    pointer.x = pointer.y = yaw = 0;
    pitch = 0.113;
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
    get('#controls').hidden = current.every((e) => e.pending);
    const entry = current[0];
    get('#index').textContent = [statusOf(entry), entry.family, lead(entry)].join(' / ');
    get('#story').hidden = get('#try').hidden = !!entry.pending;
    get('#idea').textContent = entry.pending ? 'This study is still in progress.' : entry.idea;
  }

  const note = get<HTMLInputElement>('#note');
  let order: Entry[] = [];
  function show(entries: Entry[]) {
    stopPreview();
    const compare = entries.length > 1;
    const entry = entries[0];
    current = entries;
    order = matches.includes(entry) ? matches : roster;
    dialog.classList.toggle('comparing', compare);
    get('#place').textContent = (order.indexOf(entry) + 1) + ' / ' + order.length;
    get('.switch').hidden = compare || order.length === 1;
    get('#title').textContent = compare ? 'Compare designs' : entry.name;
    get('#bio').textContent = entry.copy;
    get('blockquote').textContent = '“' + entry.line + '”';
    get('#fits').textContent = entry.fits;
    get('#build').textContent = entry.build;
    get<HTMLAnchorElement>('#try').href = './?steward=' + entry.id + '#ask';
    note.value = picks.get(entry)!.note;
    const original = entry.redo && byId.get(entry.redo);
    get('#original').hidden = !original;
    if (original) {
      get('#original').textContent = 'View original · ' + original.name + ' →';
      get('#original').onclick = () => navigate([original]);
    }
    viewer.replaceChildren();
    views = entries.map((e) => {
      const panel = document.createElement('div');
      const picture = document.createElement('div');
      const canvas = document.createElement('canvas');
      picture.className = 'model';
      picture.append(canvas);
      panel.append(picture);
      if (compare) panel.append(button(e.name, () => navigate([e])));
      viewer.append(panel);
      return live(e, canvas);
    });
    showPending();
    resetView();
    if (!dialog.open) dialog.showModal();
    get('article').scrollTop = dialog.scrollTop = 0;
    updatePicks();
  }

  // Entering the viewer adds one history entry. Paging replaces it, so Back returns
  // directly to the filtered grid, and Forward restores the last design or comparison.
  function navigate(entries: Entry[]) {
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.set('id', entries.map((e) => e.id).join(','));
    if (dialog.open) history.replaceState(history.state, '', url);
    else history.pushState({ fromArchive: true }, '', url);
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
    if (history.state?.fromArchive) history.back();
    else {
      const url = new URL(location.href);
      url.searchParams.delete('id');
      url.hash = '';
      history.replaceState(null, '', url);
      restore();
    }
  }
  function turnPage(delta: number) {
    if (current.length === 1 && order.length > 1) navigate([order[(order.indexOf(current[0]) + delta + order.length) % order.length]]);
  }

  function setupViewer() {
    window.addEventListener('popstate', restore);
    window.addEventListener('hashchange', restore);
    markMood = stateButtons('dialog .moods', (m) => setMood(m));
    get('#favorite').onclick = () => toggleStar(current[0]);
    get('#include').onclick = () => toggleCompare(current[0]);
    note.oninput = () => {
      picks.get(current[0])!.note = note.value;
      save();
      for (const { node, entry } of cards) if (entry === current[0]) node.querySelector('.note')!.textContent = note.value;
    };
    get('#tour').onclick = () => {
      if (touring >= 0) setMood(mood);
      else {
        touring = 0;
        setMood('idle', true);
      }
    };
    get('#summon').onclick = () => {
      presence = 0;
      drawSoon();
    };
    get('#move').onclick = () => {
      pressed(get('#move'), moving = !moving);
      drawSoon();
    };
    get('#far').onclick = () => {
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
      if (event.key === 'Home') resetView();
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
      if (!event.isPrimary || event.button !== 0 || event.target instanceof HTMLButtonElement) return;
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

  archive();
}
