import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { cast, Persona, type Intent } from './gl/portraits/Persona';
import { approach, clamp, lerp, smoothstep } from './math';

const get = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const dialog = get<HTMLDialogElement>('dialog');
const viewer = get('#viewer');
const play = get('#play');
const zoom = get('#zoom');
const status = get('#status');
const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-action]')];
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const numeral = (index: number) => String(index + 1).padStart(2, '0');
const cues: Record<Intent, string> = {
  rest: 'Drag to turn',
  call: 'At your side',
  listen: 'Listening',
  brief: 'Reviewing the work',
  follow: 'Rejoined you',
  away: 'Standing by',
};
const sequence: ReadonlyArray<[Intent, number]> = [
  ['call', 2.5],
  ['listen', 2.5],
  ['brief', 2.5],
  ['follow', 2.7],
  ['away', 2.4],
  ['call', 2.6],
];

function start() {
  // Static portraits and both motion views share one scene and WebGL context.
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  viewer.append(renderer.domElement);
  const studio = new Scene();
  const holder = new Group();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  studio.environment = pmrem.fromScene(room, 0.04).texture;
  studio.environmentIntensity = 0.44;
  pmrem.dispose();
  room.dispose();
  const camera = new PerspectiveCamera(18, 1, 0.05, 20);
  const key = new DirectionalLight(0xffead6, 2.4);
  key.position.set(-3.2, 4.5, 4.2);
  key.target.position.y = 1.51;
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { top: 0.8, bottom: -1, left: -0.89, right: 0.89, near: 3, far: 10 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.00165;
  key.shadow.bias = -0.00013;
  key.shadow.radius = 2.8;
  const edge = new DirectionalLight(0xffdbaf, 3.2);
  edge.position.set(1.1, 2.1, -2.1);
  const fill = new DirectionalLight(0xc6deff, 0.72);
  fill.position.set(2, 0.8, 1.1);
  studio.add(key, key.target, edge, fill, new HemisphereLight(0xfff6ee, 0xd3aa8a, 0.42), holder);
  const models = cast.map((d) => {
    const model = new Persona(d);
    model.root.traverse((obj) => {
      if (obj instanceof Mesh && obj.material.isMeshStandardMaterial && !obj.material.transparent) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return model;
  });

  function frame(element: HTMLElement, portrait = false) {
    const w = element.clientWidth,
      h = element.clientHeight;
    if (w * h === 0) return;
    const ratio = Math.min(portrait ? Math.max(1.65, devicePixelRatio) : devicePixelRatio, 2, 1600 / Math.max(w, h));
    renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
    camera.aspect = w / h;
    lens(portrait);
  }
  function lens(portrait = false, wide = 0) {
    const y = portrait ? lerp(1.567, 1.349, wide) : lerp(1.349, 1.609, magnification);
    const height = portrait
      ? lerp(Math.max(0.742, 0.438 / camera.aspect), Math.max(1.265, 0.935 / camera.aspect), wide)
      : lerp(Math.max(1.256, 1.02 / camera.aspect), Math.max(0.633, 0.415 / camera.aspect), magnification);
    camera.position.set(0, y + 0.049, height / (2 * Math.tan(Math.PI / 20)));
    camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix();
  }

  let magnification = 0,
    close = false;
  let selected = 0,
    intent: Intent = 'rest',
    yaw = 0,
    size = 1,
    side = 1;
  let step = -1,
    elapsed = 0,
    previous = 0,
    animation = 0;
  const destination = new Vector3();

  function closeUp(on: boolean) {
    close = on;
    zoom.setAttribute('aria-pressed', String(on));
    zoom.textContent = on ? 'Full view' : 'Close up';
  }
  function act(next: Intent) {
    if (next === 'follow' || next === 'away') closeUp(false);
    if (next === 'call' && intent === 'call') models[selected].acknowledge();
    intent = next;
    buttons.forEach((button) => button.setAttribute('aria-pressed', String(next === button.dataset.action)));
    size = next === 'away' ? 0.68 : next === 'follow' ? 0.81 : 1;
    const x = next === 'away' ? -0.19 : next === 'follow' ? 0.188 * side : 0;
    if (next === 'follow') side *= -1;
    destination.set(x, 1.31 * (1 - size), 0);
  }
  function run(index: number) {
    step = index;
    elapsed = 0;
    play.textContent = index < 0 ? 'Play sequence' : 'Stop sequence';
    if (index >= 0) act(sequence[index][0]);
  }

  function draw(dt: number, snap = false) {
    const model = models[selected],
      r = model.relay;
    if (snap || reduce.matches) r.snap(destination, size);
    else r.advance(dt, destination, size);
    const desired = close ? 1 : 0;
    magnification = snap || reduce.matches ? desired : lerp(magnification, desired, approach(dt, 0.095));
    lens();
    model.root.position.copy(r.position);
    model.root.scale.setScalar(r.size);
    holder.rotation.y = yaw;
    // The first call attracts his attention in place. A call from a distant mark
    // brings the light across first. Once settled, he turns towards the visitor.
    model.pose(
      intent,
      dt,
      r.presence,
      snap || reduce.matches,
      intent === 'rest' ? -0.235 : -r.position.x * 0.68,
      intent === 'rest' ? 0.055 : 0,
    );
    const label =
      r.presence < 0.98
        ? intent === 'follow'
          ? 'Following you'
          : intent === 'away'
            ? 'Stepping back'
            : 'Coming closer'
        : cues[intent];
    if (label !== status.textContent) status.textContent = label;
    renderer.render(studio, camera);
  }
  function animate(time: number) {
    if (!reduce.matches || step >= 0) animation = requestAnimationFrame(animate);
    const dt = clamp((time - previous) / 1000, 0, 0.1);
    previous = time;
    elapsed += dt;
    if (step >= 0 && elapsed >= sequence[step][1]) run(step + 1 === sequence.length ? -1 : step + 1);
    draw(dt);
  }
  function resume() {
    cancelAnimationFrame(animation);
    if ((dialog.open || comparing) && !document.hidden) {
      previous = performance.now();
      animation = requestAnimationFrame(comparing ? compareFrame : animate);
    }
  }
  function open(index: number) {
    stopComparison();
    selected = (index + cast.length) % cast.length;
    const d = cast[selected];
    if (!dialog.open) {
      run(-1);
      act('rest');
      closeUp(false);
      side = 1;
      yaw = 0;
    }
    get('#name').textContent = d.name;
    get('#role').textContent = d.role;
    get('#description').textContent = d.description;
    get('blockquote').textContent = '“' + d.quote + '”';
    get('#index').textContent = numeral(selected) + ' / ' + numeral(cast.length - 1);
    get('.studio').style.setProperty('--tone', d.light);
    get<HTMLAnchorElement>('#visit').href =
      (location.protocol === 'file:' ? 'Sirium-Companions.html' : './') + '?guide=' + d.id + '#ask';
    holder.clear();
    holder.add(models[selected].root);
    if (!dialog.open) {
      dialog.showModal();
      dialog.scrollTop = 0;
    }
    frame(viewer);
    draw(0, true);
    resume();
  }
  const cards = cast.map((d, i) => {
    const card = document.createElement('button');
    card.className = 'card';
    card.style.setProperty('--tone', d.light);
    card.innerHTML =
      '<span class="picture"><span class="arch"></span><canvas aria-hidden="true"></canvas><span class="label number">' +
      numeral(i) +
      '</span></span>' +
      '<span class="identity"><span><strong>' +
      d.name +
      '</strong><span class="label">' +
      d.role +
      '</span></span><span class="circle" aria-hidden="true">↗</span></span>';
    card.onclick = () => open(i);
    get('#portraits').append(card);
    return card.querySelector('canvas')!;
  });

  // The comparison reuses the viewer's context. Draw three clipped views
  // directly over the cards so each frame stays on the GPU.
  const compare = get<HTMLButtonElement>('#compare');
  const wall = get('#portraits');
  const guide = get('#guide');
  const invitation = 'Choose a portrait to explore.';
  let comparing = false,
    comparisonTime = 0,
    comparisonIndex = 0;
  let panes: { x: number; y: number; w: number; h: number }[] = [];
  function arrange() {
    const slab = wall.getBoundingClientRect();
    const ratio = Math.min(1.5, devicePixelRatio, 2100 / Math.max(slab.width, slab.height));
    renderer.setSize(Math.round(slab.width * ratio), Math.round(slab.height * ratio), false);
    panes = cards.map((card) => {
      const rect = card.parentElement!.getBoundingClientRect();
      return {
        x: Math.round((rect.left - slab.left) * ratio),
        y: Math.round((slab.bottom - rect.bottom) * ratio),
        w: Math.round(rect.width * ratio),
        h: Math.round(rect.height * ratio),
      };
    });
  }
  function drawComparison(dt: number) {
    const active = sequence[comparisonIndex][0];
    const travel = active === 'follow' || active === 'away';
    const marker = travel ? (active === 'follow' ? 0.148 : -0.148) : 0;
    const scale = travel ? (active === 'follow' ? 0.81 : 0.68) : 1;
    destination.set(marker, 1.31 * (1 - scale), 0);
    const wide = travel || (comparisonIndex === sequence.length - 1 && comparisonTime < 1.48);
    const widen =
      active === 'brief'
        ? smoothstep(1.25, 2.43, comparisonTime)
        : wide
          ? 1
          : comparisonIndex === sequence.length - 1
            ? 1 - smoothstep(1.48, 2.57, comparisonTime)
            : 0;
    const returning = comparisonIndex === sequence.length - 1 ? smoothstep(1.77, 2.55, comparisonTime) : 0;
    const caption =
      comparisonIndex === sequence.length - 1
        ? 'Call back'
        : buttons.find((b) => b.dataset.action === active)!.textContent!;
    if (guide.textContent !== caption) guide.textContent = caption;
    models.forEach((model, i) => {
      const { x, y, w, h } = panes[i];
      const relay = model.relay;
      if (reduce.matches) relay.snap(destination, scale);
      else relay.advance(dt, destination, scale);
      holder.clear();
      holder.add(model.root);
      model.root.position.copy(relay.position);
      model.root.scale.setScalar(relay.size);
      const angle = model.design.angle;
      holder.rotation.y = angle;
      model.pose(
        returning > 0.35 ? 'rest' : active,
        dt,
        relay.presence,
        reduce.matches,
        -angle * lerp(0.96, 0.49, returning),
        lerp(-0.001, 0.047, returning),
      );
      renderer.setScissor(x, y, w, h);
      renderer.setViewport(x, y, w, h);
      camera.aspect = w / h;
      lens(true, reduce.matches ? Number(wide) : widen);
      renderer.render(studio, camera);
    });
  }
  function compareFrame(time: number) {
    const dt = clamp((time - previous) / 1000, 0, 0.1);
    previous = time;
    comparisonTime += dt;
    if (comparisonTime >= sequence[comparisonIndex][1]) {
      comparisonTime -= sequence[comparisonIndex][1];
      comparisonIndex++;
      if (comparisonIndex === sequence.length) {
        stopComparison();
        return;
      }
    }
    drawComparison(dt);
    animation = requestAnimationFrame(compareFrame);
  }
  function stopComparison() {
    if (!comparing) return;
    comparing = false;
    cancelAnimationFrame(animation);
    renderer.setScissorTest(false);
    viewer.append(renderer.domElement);
    wall.classList.remove('comparing');
    compare.textContent = 'Compare in motion';
    compare.setAttribute('aria-pressed', 'false');
    guide.textContent = invitation;
  }
  compare.onclick = () => {
    if (comparing) {
      stopComparison();
      return;
    }
    comparing = true;
    comparisonIndex = comparisonTime = 0;
    compare.textContent = 'Stop comparison';
    compare.setAttribute('aria-pressed', 'true');
    wall.append(renderer.domElement);
    wall.classList.add('comparing');
    arrange();
    renderer.setScissorTest(true);
    destination.set(0, 0, 0);
    for (const model of models) {
      model.relay.snap(destination, 1);
      model.pose('rest', 0, 1, true, -model.design.angle * 0.49, 0.047);
    }
    drawComparison(0);
    resume();
  };
  compare.disabled = false;

  function portraits() {
    if (dialog.open || comparing) return;
    cards.forEach((card, i) => {
      const model = models[i];
      frame(card, true);
      holder.clear();
      holder.add(model.root);
      model.root.scale.setScalar(1);
      model.root.position.set(0, 0, 0);
      holder.rotation.y = model.design.angle;
      model.pose('rest', 0, 1, true, -model.design.angle * 0.49, 0.047);
      renderer.render(studio, camera);
      card.width = renderer.domElement.width;
      card.height = renderer.domElement.height;
      card.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
    });
    holder.clear();
    guide.textContent = invitation;
  }
  portraits();
  let resize = 0,
    dirty = false;
  window.addEventListener('resize', () => {
    clearTimeout(resize);
    dirty = true;
    stopComparison();
    resize = window.setTimeout(() => {
      if (comparing) arrange();
      else if (dialog.open) {
        frame(viewer);
        resume();
      } else {
        portraits();
        dirty = false;
      }
    }, 90);
  });
  document.addEventListener('visibilitychange', resume);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') stopComparison();
  });
  reduce.addEventListener('change', resume);
  // Reduced-motion studies only need a new frame after input or a change of cue.
  for (const event of ['click', 'keydown', 'pointermove']) {
    dialog.addEventListener(event, () => {
      if (reduce.matches) resume();
    });
  }
  dialog.onclose = () => {
    resume();
    if (dirty) {
      portraits();
      dirty = false;
    }
  };
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
  get('#close').onclick = () => dialog.close();
  get('#prev').onclick = () => open(selected - 1);
  get('#next').onclick = () => open(selected + 1);
  zoom.onclick = () => {
    if (!close && (intent === 'away' || intent === 'follow')) {
      run(-1);
      act('listen');
    }
    closeUp(!close);
  };
  get('#reset').onclick = () => {
    yaw = 0;
    closeUp(false);
  };
  play.onclick = () => run(step < 0 ? 0 : -1);
  buttons.forEach(
    (button) =>
      (button.onclick = () => {
        run(-1);
        act(button.dataset.action as Intent);
      }),
  );

  let startX = 0,
    initialYaw = 0;
  viewer.onpointerdown = (e) => {
    viewer.setPointerCapture(e.pointerId);
    startX = e.clientX;
    initialYaw = yaw;
  };
  viewer.onpointermove = (e) => {
    if (viewer.hasPointerCapture(e.pointerId))
      yaw = initialYaw + ((e.clientX - startX) * Math.PI * 1.65) / viewer.clientWidth;
  };
  viewer.onkeydown = (e) => {
    if (e.key === 'ArrowRight') yaw += Math.PI / 12;
    else if (e.key === 'ArrowLeft') yaw -= Math.PI / 12;
    else if (e.key === 'Home') yaw = 0;
    else return;
    e.preventDefault();
  };
}

try {
  start();
} catch (error) {
  get('#guide').textContent = 'The portraits require WebGL 2. Try a browser with graphics acceleration enabled.';
  console.error(error);
}
