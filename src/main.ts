import { ACCESS_ENDPOINT } from './config';
import { clamp, lerp, smoothstep } from './math';
import type { Director, Label } from './gl/Director';
import type { Stage } from './gl/Stage';
import { LIGHT_ORDER, type LightState } from './tokens';

const root = document.documentElement;
const query = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const canvas = $<HTMLCanvasElement>('#stage');
const sections = [...document.querySelectorAll<HTMLElement>('section[data-act]')];
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => query.has('still') || motion.matches;
root.classList.toggle('still', reduced());
const parts = [...document.querySelectorAll<HTMLElement>('.pin[data-from]')].map((element) => ({
  element,
  from: Number(element.dataset.from),
  to: Number(element.dataset.to),
  right: !!element.querySelector('.right'),
}));
const stop = (section: HTMLElement) => Number(section.dataset.stop);
const lastStop = stop(sections.at(-1)!);
const hours = [...document.querySelectorAll<HTMLButtonElement>('[data-hour]')];

// Measure just once per resize. Native scroll, named links and playback use the same timeline.
let spans: { top: number; length: number }[] = [];
function measure(): void {
  spans = sections.map((section, i) => ({
    top: section.offsetTop,
    length: Math.max(1, section.offsetHeight - (i === sections.length - 1 ? innerHeight : 0)),
  }));
}

function timeAt(y: number): number {
  let i = spans.length - 1;
  while (i > 0 && spans[i].top > y) i--;
  return i + clamp((y - spans[i].top) / spans[i].length);
}

function scrollFor(t: number): number {
  const i = clamp(Math.floor(t), 0, spans.length - 1);
  return spans[i].top + clamp(t - i) * spans[i].length;
}

function setHour(hour: LightState): void {
  root.dataset.light = hour;
  for (const button of hours) button.setAttribute('aria-pressed', String(button.dataset.hour === hour));
}

// The illustrated and live tours share navigation and the access form.
let stage: Stage | undefined;
let director: Director | undefined;
let playing = false;
const playButton = $('#playback');
let playbackFrame = 0;
let previousTick = 0;
let cursor = 0;
let flight = 0;
function stopFlight(): void {
  cancelAnimationFrame(flight);
  flight = 0;
}

// Native smooth scrolling completes the 30-metre approach in under a second.
// Drive the two long camera moves in tour time so short screens get the same pace.
function travel(from: number, to: number, seconds: number) {
  const start = performance.now();
  const step = (now: number) => {
    const u = clamp((now - start) / (1000 * seconds));
    scrollTo(0, scrollFor(lerp(from, to, smoothstep(0, 1, u))));
    flight = u < 1 ? requestAnimationFrame(step) : 0;
  };
  flight = requestAnimationFrame(step);
}

function setPlaying(next: boolean): void {
  if (next === playing) return;
  playing = next;
  cancelAnimationFrame(playbackFrame);
  if (next) {
    stopFlight();
    cursor = timeAt(scrollY);
    previousTick = performance.now();
    playbackFrame = requestAnimationFrame(advance);
  }
  root.classList.toggle('playing', next);
  playButton.setAttribute('aria-label', next ? 'Pause tour' : 'Play tour');
  playButton.querySelector('use')!.setAttribute('href', next ? '#pause' : '#play');
}

function jump(section: HTMLElement): void {
  setPlaying(false);
  stopFlight();
  const t = stop(section);
  // Jump over distant rooms. Only travel through the entrance and the adjoining hall.
  const current = timeAt(scrollY);
  const enter = t === stop(sections[1]) && current < 0.86;
  const returnView = t === lastStop && current >= 10 && current < 11.5;
  if (!reduced() && (enter || returnView)) {
    history.replaceState(null, '', '#' + section.id);
    travel(current, t, (t - current) * (enter ? 2.33 : 2.92));
    return;
  }
  const cut = reduced() || Math.max(current, t) > 3 || Math.abs(current - t) > 1.55;
  if (cut) {
    stage?.setGoal(t, true);
    director?.cut();
  }
  scrollTo({ top: scrollFor(t), behavior: cut ? 'instant' : 'smooth' });
  history.replaceState(null, '', '#' + section.id);
}

function setupNavigation(): void {
  const menu = $('#menu');
  const roomToggle = $('#room-toggle');
  const roomList = $('#room-list');
  function rooms(open: boolean) {
    roomToggle.setAttribute('aria-expanded', String(open));
    roomList.hidden = !open;
  }
  roomToggle.onclick = () => rooms(!!roomList.hidden);
  const toggle = (open: boolean) => {
    rooms(false);
    root.classList.toggle('menu-open', open);
    menu.setAttribute('aria-expanded', String(open));
  };
  menu.onclick = () => toggle(!root.classList.contains('menu-open'));
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!roomList.hidden) {
      rooms(false);
      roomToggle.focus();
    } else if (root.classList.contains('menu-open')) {
      toggle(false);
      menu.focus();
    }
  });
  const dismiss = (event: Event) => {
    const element = event.target as Element;
    if (!element.closest('.bar')) toggle(false);
    else if (!element.closest('.room-nav')) rooms(false);
  };
  document.addEventListener('pointerdown', dismiss);
  document.addEventListener('focusin', dismiss);
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    const target = document.getElementById(link.hash.slice(1));
    if (!target?.dataset.act) continue;
    link.onclick = (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      toggle(false);
      if (!root.classList.contains('live')) return;
      event.preventDefault();
      jump(target);
    };
  }
  for (const button of hours) {
    button.onclick = () => {
      const hour = button.dataset.hour as LightState;
      setHour(hour);
      stage?.setLight(hour);
    };
  }
  addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.toLowerCase() === 'n') {
      const next = (LIGHT_ORDER.indexOf(root.dataset.light as LightState) + 1) % hours.length;
      hours[next].click();
    }
  });
  $('#watch').onclick = () => setPlaying(true);
  playButton.onclick = () => {
    if (!playing && timeAt(scrollY) >= lastStop - 0.01) jump(sections[0]);
    setPlaying(!playing);
  };
  $('#previous').onclick = () => jump(sections[Math.max(0, Math.floor(timeAt(scrollY)) - 1)]);
  $('#next').onclick = () => jump(sections[Math.min(sections.length - 1, Math.floor(timeAt(scrollY)) + 1)]);
  const pause = () => {
    stopFlight();
    if (playing) setPlaying(false);
  };
  addEventListener('wheel', pause, { passive: true });
  addEventListener('touchmove', pause, { passive: true });
  addEventListener('keydown', (event) => {
    if (event.target !== playButton && event.key !== 'Tab') pause();
    if (event.key === 'Escape') pause();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!(event.target as Element).closest('#playback, #watch, .hours')) pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
}

function setupAccess(): void {
  if (!ACCESS_ENDPOINT) return;
  const form = $<HTMLFormElement>('#access-form');
  const input = $<HTMLInputElement>('#email');
  const button = form.querySelector('button')!;
  const note = $('#access-note');
  form.hidden = false;
  $('#build-link').hidden = true;
  $('#access-link').textContent = 'Request access';
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    note.textContent = 'Sending…';
    try {
      const response = await fetch(ACCESS_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: input.value.trim() }),
      });
      if (!response.ok) throw new Error(String(response.status));
      note.textContent = 'Request received. We’ll be in touch when access opens.';
      form.reset();
    } catch {
      note.textContent = 'We couldn’t confirm your request. Please try again.';
    } finally {
      button.disabled = false;
    }
  };
}

/** One scroll axis for playback and user input. Pause on interaction and when the tab is hidden. */
function advance(now: number): void {
  if (!playing) return;
  const dt = Math.min(0.1, Math.max(0, (now - previousTick) / 1000));
  previousTick = now;
  if (stage) {
    const part = parts.find((p) => cursor >= p.from && cursor <= p.to);
    const duration = cursor >= 3 && cursor < 4 ? 9 : cursor < 1 ? 2 : 5.7;
    const speed = part ? (part.to - Math.max(0, part.from)) / duration : cursor > 10.74 ? 0.094 : cursor > 4.7 && cursor < 6.29 ? 0.126 : 0.19;
    cursor = Math.min(cursor + speed * dt, lastStop);
    if (!reduced()) scrollTo(0, scrollFor(cursor));
    else {
      // In reduced motion, show one still per passage. Keep the previous still between passages.
      const next = parts.find((p) => cursor >= p.from && cursor <= p.to);
      if (next && next !== part) {
        const section = sections[Math.floor(cursor)];
        const frame = clamp(stop(section), next.from + 0.04, next.to - 0.04);
        scrollTo(0, scrollFor(frame));
      }
    }
  }
  if (cursor >= lastStop) setPlaying(false);
  else playbackFrame = requestAnimationFrame(advance);
}

function setupInteractions(director: Director): void {
  const approve = $<HTMLButtonElement>('#approve');
  let hold = 0;
  const release = () => {
    clearTimeout(hold);
    approve.classList.remove('holding');
  };
  const commit = () => {
    release();
    if (director.approved) return;
    director.approve();
    approve.classList.add('done');
    approve.setAttribute('aria-disabled', 'true');
    $('#approve-word').textContent = 'Approved';
    $('#needs').textContent = 'Release 2.4 is shipping. I’ve assigned three agents to the rollout.';
    $('#overview').textContent = 'Engineering is shipping your release. The shop is running. The model shows the latest state of each room.';
    $('#release-status').textContent =
      'You approved release 2.4. Three agents are shipping it now, and the board in Engineering shows their progress.';
    $('#review').hidden = true;
  };
  approve.onpointerdown = (event) => {
    if (director.approved || event.button !== 0 || !event.isPrimary) return;
    approve.classList.add('holding');
    hold = window.setTimeout(commit, 850);
  };
  for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) approve.addEventListener(type, release);
  addEventListener('blur', release);
  addEventListener('scroll', release, { passive: true });
  approve.onclick = (event) => {
    if (event.detail === 0) commit();
  };

  for (const mind of document.querySelectorAll<HTMLInputElement>('input[name="mind"]')) {
    mind.onchange = () => {
      director.chooseMind();
      $('#model-info').textContent =
        mind.value === 'cloud' ? 'Your Steward uses a connected cloud model.' : 'Your Steward runs the model on your Mac.';
    };
  }
  for (const plan of document.querySelectorAll<HTMLInputElement>('input[name="plan"]')) {
    plan.onchange = () => {
      director.choosePlan(Number(plan.value));
      $('#plan-info').textContent =
        plan.value === '0' ? 'A shared worktable and a gallery of desks.' : 'A central hearth, sleeping berths and a long counter.';
    };
  }
  $('#summon').onclick = () => director.summon();
}

function wireScene(stage: Stage, director: Director): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.steps a[data-step]')];
  const progress = $('#progress');
  const summon = $('#summon');
  const chips: [HTMLElement, Label][] = [
    [$('#chip-steward'), director.steward],
    [$('#chip-agent'), director.agent],
  ];
  let act = -1;
  let visible: (typeof parts)[number] | undefined;
  let lastSummon = false;
  stage.add(() => {
    const t = stage.time;
    const part = parts.find((p) => t >= p.from && t <= p.to);
    if (visible !== part || act < 0) {
      visible = part;
      for (const p of parts) {
        p.element.classList.toggle('is-on', p === part);
        p.element.inert = p !== part;
      }
      root.dataset.side = part ? (part.right ? 'right' : 'left') : '';
    }
    const now = Math.min(Math.floor(t), sections.length - 1);
    if (now !== act) {
      act = now;
      root.dataset.scene = sections[now].id;
      for (const link of links) {
        if (link.dataset.step === sections[now].dataset.step) link.setAttribute('aria-current', 'step');
        else link.removeAttribute('aria-current');
      }
      $('#truth').textContent = now === 10 ? 'XR simulation' : now === 0 ? 'Interactive concept' : 'Concept · ✱ Sample data';
    }
    progress.style.transform = 'scaleX(' + clamp(t / lastStop) + ')';
    if (stage.light !== root.dataset.light) setHour(stage.light);
    summon.hidden = !director.canSummon;
    if (director.summoned !== lastSummon) {
      lastSummon = director.summoned;
      summon.setAttribute('aria-pressed', String(lastSummon));
      const action = lastSummon ? 'Send back' : 'Call Steward';
      summon.querySelector('span')!.textContent = action;
      summon.setAttribute('aria-label', action);
    }
    for (const [chip, label] of chips) {
      const centre = chip.classList.contains('above');
      const show =
        label.visible && label.text && (centre || !director.summoned) &&
        t >= 1 && t < 10 && label.y > (centre ? 50 : 88) && label.y < innerHeight * 0.86;
      chip.hidden = !show;
      if (!show) continue;
      if (chip.dataset.tone !== label.tone) chip.dataset.tone = label.tone;
      const word = chip.lastElementChild!;
      if (word.textContent !== label.text) word.textContent = label.text;
      const x = clamp(label.x, centre ? 70 : 8, innerWidth - (centre ? 70 : 145));
      // Keep the state just below the navigation when the figure fills a short screen.
      const y = Math.round(label.y) + 'px';
      const top = centre ? 'max(var(--bar) + 2.6rem, ' + y + ')' : y;
      chip.style.transform = 'translate3d(' + Math.round(x) + 'px,' + top + ',0)';
    }
    return false;
  });
  function syncPosition() {
    let t = timeAt(scrollY);
    if (motion.matches && !query.has('still')) {
      // Trackpad flings should cut between readable frames, including during a manual tour.
      const passage = parts.find((p) => t <= p.to)!;
      t = clamp(stop(passage.element.closest<HTMLElement>('.act')!), passage.from + 0.04, passage.to - 0.04);
    }
    stage.setGoal(t);
  }
  addEventListener('scroll', syncPosition, { passive: true });
  addEventListener('resize', () => {
    const at = timeAt(scrollY);
    measure();
    scrollTo(0, scrollFor(at));
    stage.resize(innerWidth, innerHeight);
    syncPosition();
  });
  function applyMotion() {
    if (reduced()) stopFlight();
    root.classList.toggle('still', reduced());
    stage.setReducedMotion(reduced());
    director.setReducedMotion(reduced());
    syncPosition();
  }
  // A small change in viewpoint reveals the depth between the foreground leaves
  // and the portal. Never take control of touch or native scroll.
  addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || reduced() || stage.time > 0.55) return;
    stage.parallax((2 * event.clientX) / innerWidth - 1, (2 * event.clientY) / innerHeight - 1);
  });
  document.documentElement.addEventListener('pointerleave', () => stage.parallax(0, 0));
  motion.addEventListener('change', applyMotion);
  applyMotion();
  setupInteractions(director);
}

async function start(): Promise<void> {
  root.classList.add('scripts');
  measure();
  setupNavigation();
  setupAccess();
  if (!root.classList.contains('live')) return;
  const arrival = $('#arrival');
  const read = $<HTMLAnchorElement>('#arrival-read');
  read.hash = location.hash;
  function milestone(message: string, amount: number) {
    $('#arrival-step').textContent = message;
    arrival.style.setProperty('--loaded', String(amount));
  }
  const asked = query.has('t') ? Number(query.get('t')) : NaN;
  const target = sections.find((s) => '#' + s.id === location.hash);
  const entry = Number.isFinite(asked) ? clamp(asked, 0, 12) : target ? stop(target) : undefined;
  if (entry !== undefined) history.scrollRestoration = 'manual';
  try {
    milestone('Opening the gates', 0.24);
    const [{ Stage }, { Director }, studio] = await Promise.all([
      import('./gl/Stage'),
      import('./gl/Director'),
      import.meta.env.DEV || import.meta.env.MODE === 'studio'
        ? query.has('guide')
          ? import('./gl/portraits/review')
          : query.has('steward')
            ? // The newest studies first, then the first six.
              Promise.all([import('./gl/candidates/roster'), import('./gl/auditions/cast')]).then(([now, then]) => ({
                review: (id: string, stage: Stage) => now.review(id, stage) ?? then.review(id, stage),
              }))
            : undefined
        : undefined,
    ]);
    if (!root.classList.contains('live')) return;
    milestone('Preparing the atrium', 0.48);
    // Let the illustration paint before constructing the world on the main thread.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    measure();
    if (entry !== undefined) scrollTo(0, scrollFor(entry));
    stage = new Stage(canvas, entry ?? timeAt(scrollY));
    if (root.dataset.light !== 'day') stage.setLight(root.dataset.light as LightState);
    milestone('Preparing the rooms', 0.68);
    director = new Director(stage, studio?.review(query.get('guide') ?? query.get('steward')!, stage));
    milestone('Lighting the hall', 0.84);
    await Promise.all([stage.portico.loaded, document.fonts.ready]);
    if (!root.classList.contains('live')) return;
    measure();
    // Start the first stroke with the reveal, even on a slow connection.
    wireScene(stage, director);
    if (import.meta.env.DEV) Object.assign(window, { sirium: { stage, director } });
    stage.resize(innerWidth, innerHeight);
    // A browser can scroll a new tab to the raw fragment while the modules load.
    // The readable stop is a little further into each chapter, past its camera move.
    if (entry !== undefined) {
      scrollTo(0, scrollFor(entry));
      stage.setGoal(entry, true);
      director.cut();
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    arrival.style.setProperty('--loaded', '1');
    root.classList.add('ready');
    if (document.activeElement === read) $('.brand').focus({ preventScroll: true });
  } catch (error) {
    console.warn('Sirium: showing the illustrated tour without WebGL.', error);
    setPlaying(false);
    $('.live-link').hidden = true;
    root.classList.remove('live', 'playing');
    canvas.remove();
    for (const part of parts) part.element.inert = false;
    if (target) target.scrollIntoView();
    else scrollTo(0, 0);
  }
}
void start();
