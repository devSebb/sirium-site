import {
  CanvasTexture,
  PlaneGeometry,
  MeshBasicMaterial,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { studies } from './gl/auditions/cast';

const get = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const guide = get('#guide');
const dialog = get<HTMLDialogElement>('dialog');
const viewer = get('#viewer');
const spin = get<HTMLButtonElement>('#spin');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const index = (i: number) => String(i + 1).padStart(2, '0');

function start() {
  // Only one WebGL context. The six thumbnails use the same lens and light as the larger portrait.
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const studio = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  studio.environment = pmrem.fromScene(room, 0.04).texture;
  studio.environmentIntensity = 0.44;
  room.dispose();
  pmrem.dispose();
  const camera = new PerspectiveCamera(17, 1, 0.1, 20);
  const key = new DirectionalLight(0xffead3, 2.6);
  key.position.set(-3.5, 5, 4.3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { top: 2.5, bottom: -1, left: -1.6, right: 1.6, near: 0.2, far: 14 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.006;
  key.shadow.bias = -0.00025;
  key.shadow.radius = 2.8;
  const edge = new DirectionalLight(0xffcf91, 3.4);
  edge.position.set(1.6, 2.4, -2.4);
  const fill = new DirectionalLight(0xcadfff, 0.86);
  fill.position.set(2, 0.6, 1.2);
  studio.add(key, edge, fill, new HemisphereLight(0xfaf3ff, 0xd3a676, 0.38));
  for (const [width, h, y, color] of [
    [0.78, 0.055, -0.077, 0x282522],
    [0.771, 0.017, -0.047, 0xd0a465],
    [0.755, 0.041, -0.022, 0x342e2c],
    [0.735, 0.004, -0.003, 0x473b35],
  ]) {
    const platform = new Mesh(
      new CylinderGeometry(width, width, h, 112),
      new MeshStandardMaterial({ color, metalness: h < 0.02 ? 0.62 : 0.27, roughness: 0.37 }),
    );
    platform.position.y = y;
    platform.receiveShadow = true;
    studio.add(platform);
  }

  // A feathered contact shadow under objects at rest and the hovering designs.
  const patch = document.createElement('canvas');
  patch.width = patch.height = 128;
  const brush = patch.getContext('2d')!;
  const grad = brush.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#000d');
  grad.addColorStop(0.5, '#0007');
  grad.addColorStop(1, '#0000');
  brush.fillStyle = grad;
  brush.fillRect(0, 0, 128, 128);
  const contact = new Mesh(
    new PlaneGeometry(1.42, 1.25),
    new MeshBasicMaterial({
      map: new CanvasTexture(patch),
      transparent: true,
      depthWrite: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.002;
  studio.add(contact);
  const holder = new Group();
  studio.add(holder);
  const models = studies.map((s) => s.create());
  for (const m of models)
    m.root.traverse((child) => {
      if (child instanceof Mesh) {
        child.castShadow = !child.material.transparent;
        child.receiveShadow = true;
      }
    });
  viewer.append(renderer.domElement);
  function render(i: number, yaw: number, time: number, welcome: number, pitch = 0.113) {
    const model = models[i];
    if (holder.children[0] !== model.root) {
      holder.clear();
      holder.add(model.root);
    }
    holder.rotation.y = yaw;
    model.pose(time, welcome);
    const frame = Math.max(2.54 + Math.max(0, pitch - 0.16) * 0.9, 1.86 / camera.aspect);
    const d = frame / (2 * Math.tan((camera.fov * Math.PI) / 360));
    camera.position.set(0, 0.891 + Math.sin(pitch) * d, Math.cos(pitch) * d);
    camera.lookAt(0, 0.891, 0);
    renderer.render(studio, camera);
  }
  function fit(el: HTMLElement) {
    const ratio = Math.min(2, Math.max(1.4, devicePixelRatio));
    const w = Math.max(1, Math.round(el.clientWidth * ratio));
    const h = Math.max(1, Math.round(el.clientHeight * ratio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const buttons = studies.map((study, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'card';
    el.style.setProperty('--light', study.light);
    el.setAttribute('aria-haspopup', 'dialog');
    el.innerHTML =
      '<span class="picture"><canvas aria-hidden="true"></canvas></span><span class="label">' +
      index(i) +
      '</span><span class="plus" aria-hidden="true">+</span>' +
      '<span class="title">' +
      study.name +
      '<span class="tone">' +
      study.tone +
      '</span></span>';
    get('.grid').append(el);
    const dot = document.createElement('button');
    dot.setAttribute('aria-label', study.name);
    get('.dots').append(dot);
    el.onclick = dot.onclick = () => open(i);
    return { dot, portrait: el.querySelector('canvas')! };
  });
  function sheet() {
    fit(buttons[0].portrait);
    const src = renderer.domElement;
    buttons.forEach(({ portrait }, i) => {
      portrait.width = src.width;
      portrait.height = src.height;
      render(i, studies[i].angle, 0.4, 0);
      portrait.getContext('2d')!.drawImage(src, 0, 0);
    });
  }

  let current = 0;
  let yaw = 0,
    pitch = 0.113,
    turning = false,
    time = 0,
    greeting = -2,
    raf = 0,
    last = 0;
  const stop = () => {
    turning = false;
    spin.setAttribute('aria-pressed', 'false');
  };
  function reset() {
    yaw = studies[current].angle;
    pitch = 0.113;
    last = time = 0;
    greeting = -2;
    stop();
  }
  function open(i: number) {
    current = (i + studies.length) % studies.length;
    const design = studies[current];
    reset();
    get('#index').textContent = index(current) + '  /  ' + design.tone;
    get('#title').textContent = design.name;
    get('#bio').textContent = design.copy;
    get('blockquote').textContent = '“' + design.line + '”';
    get('.stage').style.setProperty('--light', design.light);
    const link = get<HTMLAnchorElement>('#try');
    // The two offline review files can be opened together without a server.
    link.href = (location.protocol === 'file:' ? 'Sirium-Continuum.html' : './') + '?steward=' + design.id + '#ask';
    for (const [i, button] of buttons.entries()) {
      if (i === current) button.dot.setAttribute('aria-current', 'true');
      else button.dot.removeAttribute('aria-current');
    }
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    fit(viewer);
    draw();
  }
  function draw(now = performance.now()) {
    cancelAnimationFrame(raf);
    if (!dialog.open) return;
    const dt = last ? Math.min(0.077, (now - last) / 1000) : 0;
    last = now;
    if (!motion.matches || turning || greeting >= 0) time += dt;
    if (turning) yaw += dt * 0.62;
    const u = (time - greeting) / 1.68;
    const welcome = u < 1 ? Math.sin(u * Math.PI) ** 2 : 0;
    if (u >= 1) greeting = -2;
    render(current, yaw, time, welcome, pitch);
    if (!motion.matches || turning || greeting >= 0) raf = requestAnimationFrame(draw);
  }
  get('#next').onclick = () => open(current + 1);
  get('#prev').onclick = () => open(current - 1);
  get('#close').onclick = () => dialog.close();
  get('#reset').onclick = () => {
    reset();
    draw();
  };
  spin.onclick = () => {
    turning = !turning;
    spin.setAttribute('aria-pressed', String(turning));
    draw();
  };
  get('#greet').onclick = () => {
    greeting = time;
    draw();
  };
  viewer.onkeydown = (e) => {
    if (e.key === 'Home') reset();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      stop();
      yaw += e.key === 'ArrowLeft' ? -0.24 : 0.24;
    } else return;
    e.preventDefault();
    draw();
  };
  let x = 0,
    y = 0;
  viewer.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    stop();
    viewer.setPointerCapture(e.pointerId);
    x = e.clientX;
    y = e.clientY;
  };
  viewer.onpointermove = (e) => {
    if (!viewer.hasPointerCapture(e.pointerId)) return;
    yaw += (e.clientX - x) * 0.012;
    pitch = Math.min(0.52, Math.max(-0.12, pitch + (e.clientY - y) * 0.006));
    x = e.clientX;
    y = e.clientY;
    draw();
  };
  let dirty = false;
  dialog.onclose = () => {
    cancelAnimationFrame(raf);
    stop();
    if (dirty) sheet();
    dirty = false;
  };
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
  motion.onchange = () => {
    stop();
    draw();
  };
  let resizeFrame = 0;
  window.onresize = () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (dialog.open) {
        dirty = true;
        fit(viewer);
        draw();
      } else sheet();
    });
  };
  sheet();
  guide.textContent = 'Choose a portrait to turn it, greet it or see it in the hall.';
  const requested = studies.findIndex((s) => location.hash === '#' + s.id);
  if (requested >= 0) open(requested);
}
try {
  start();
} catch (err) {
  console.warn('Steward gallery unavailable', err);
  guide.textContent = 'This studio needs WebGL 2. Open the gallery in a browser with graphics acceleration enabled.';
}
