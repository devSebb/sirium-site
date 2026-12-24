import { ACCESS_ENDPOINT } from './config';
import type { Director, Label } from './gl/Director';
import type { Stage } from './gl/Stage';

/**
 * The page. The scroll is the walk: each section is one act, and the scene
 * behind follows it. Everything you can read is HTML and reads without the scene.
 */
const root = document.documentElement;
const query = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const canvas = $<HTMLCanvasElement>('#stage');
const sections = [...document.querySelectorAll<HTMLElement>('section[data-act]')];
const motion = matchMedia('(prefers-reduced-motion: reduce)');
/** `?still` asks for the page as reduced motion shows it: cuts, no eases. For review and screenshots. */
const still = query.has('still');
if (still) root.classList.add('still');
const reduced = (): boolean => still || motion.matches;

/** When each act's words are up, in the walk's time. */
const WORDS: [from: number, to: number][] = [
  [-1, 0.46],
  [1.1, 1.84],
  [2.08, 2.86],
  [3.06, 3.9],
  [4.06, 4.7],
  [5.1, 5.86],
  [6.1, 6.86],
  [7.1, 7.84],
  [8.05, 8.84],
  [9.04, 9.8],
  [10.14, 99],
];

function span(i: number): number {
  const height = sections[i].offsetHeight;
  return i === sections.length - 1 ? Math.max(height - innerHeight, 1) : height;
}

/** The walk's time for a scroll position. */
function timeAt(scroll: number): number {
  for (let i = sections.length - 1; i >= 0; i--) {
    const top = sections[i].offsetTop;
    if (scroll >= top || i === 0) return i + Math.min(Math.max((scroll - top) / span(i), 0), 1);
  }
  return 0;
}

/** The scroll position for a time in the walk. */
function scrollFor(time: number): number {
  const i = Math.min(Math.max(Math.floor(time), 0), sections.length - 1);
  return sections[i].offsetTop + (time - i) * span(i);
}

function walkTo(time: number, smooth = true): void {
  scrollTo({ top: scrollFor(time), behavior: smooth && !reduced() ? 'smooth' : 'auto' });
}

/** Links to an act land where its words are up, not on its first frame. */
function wireLinks(): void {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    const target = document.getElementById(link.hash.slice(1));
    const act = target?.dataset.act;
    if (act === undefined) continue;
    link.addEventListener('click', (event) => {
      if (!root.classList.contains('live')) return;
      event.preventDefault();
      const i = Number(act);
      walkTo(i === 0 ? 0 : WORDS[i][0] + 0.2);
      history.replaceState(null, '', link.hash);
      if (i === sections.length - 1) $<HTMLInputElement>('#email').focus({ preventScroll: true });
    });
  }
}

function wireAccess(): void {
  const form = $<HTMLFormElement>('#access-form');
  const input = $<HTMLInputElement>('#email');
  const note = $('#access-note');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!input.checkValidity()) {
      note.textContent = 'That does not look like an email address.';
      input.focus();
      return;
    }
    if (!ACCESS_ENDPOINT) {
      // No list exists yet, so nothing leaves this page. Say so.
      note.textContent = 'The list is not open yet, so nothing was sent or kept.';
      return;
    }
    note.textContent = 'Sending.';
    try {
      const response = await fetch(ACCESS_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: input.value }),
      });
      if (!response.ok) throw new Error(String(response.status));
      note.textContent = 'Noted. We will write when there is a door for you.';
      form.reset();
    } catch {
      note.textContent = 'That did not go through. Nothing was kept; please try again.';
    }
  });
}

const HOUR_WORD = { day: 'Day', dusk: 'Dusk', night: 'Night' } as const;

function wireScene(stage: Stage, director: Director): void {
  const steps = [...document.querySelectorAll<HTMLElement>('.steps a')];
  const rail = [...document.querySelectorAll<SVGElement>('.mark [data-step]')];
  const hourWord = $('#hour-word');
  const truth = $('#truth');
  const summon = $<HTMLButtonElement>('#summon');
  const chips: [HTMLElement, Label][] = [
    [$('#chip-steward'), director.steward],
    [$('#chip-agent'), director.agent],
  ];
  let act = -1;
  let on = -2;
  let light = '';
  let glasses = false;
  const widths = new Map<HTMLElement, number>();

  const sync = (): boolean => {
    const t = stage.time;

    const now = Math.min(Math.max(Math.floor(t), 0), sections.length - 1);
    const showing = t >= WORDS[now][0] && t <= WORDS[now][1] ? now : -1;
    if (showing !== on) {
      on = showing;
      sections.forEach((section, i) => section.classList.toggle('is-on', i === showing));
    }
    if (now !== act) {
      act = now;
      // An act belongs to a step: the mind to the third, the rooms to the fourth.
      const step = Number(sections[now].dataset.step);
      for (const link of steps) {
        const own = Number(link.dataset.step);
        link.classList.toggle('now', own === step);
        link.classList.toggle('done', own < step);
        if (own === step) link.setAttribute('aria-current', 'step');
        else link.removeAttribute('aria-current');
      }
      for (const bar of rail) bar.classList.toggle('lit', Number(bar.dataset.step) <= step);
    }

    if (stage.light !== light) {
      light = stage.light;
      root.dataset.light = light;
      hourWord.textContent = HOUR_WORD[stage.light];
    }

    const inGlasses = stage.mass < 0.5;
    if (inGlasses !== glasses) {
      glasses = inGlasses;
      truth.textContent = glasses ? 'Glasses view, simulated' : 'Concept, drawn live';
      summon.disabled = glasses;
    }

    for (const [chip, label] of chips) {
      const show = label.visible && label.text !== '';
      if (chip.hidden === show) chip.hidden = !show;
      if (!show) continue;
      if (chip.dataset.tone !== label.tone) chip.dataset.tone = label.tone;
      const word = chip.lastElementChild!;
      if (word.textContent !== label.text) {
        word.textContent = label.text;
        widths.set(chip, chip.offsetWidth);
      }
      // A label never slides under the lintel or off the side, however close its figure comes.
      const width = widths.get(chip) ?? (widths.set(chip, chip.offsetWidth), chip.offsetWidth);
      const centred = chip.classList.contains('above');
      const least = centred ? width / 2 + 8 : 8;
      const most = innerWidth - (centred ? width / 2 : width) - 8;
      const x = Math.min(Math.max(label.x, least), most);
      const y = Math.max(label.y, 108);
      chip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    }
    return false;
  };
  stage.add(sync);

  addEventListener('scroll', () => stage.setGoal(timeAt(scrollY)), { passive: true });
  addEventListener('resize', () => {
    stage.resize(innerWidth, innerHeight);
    stage.setGoal(timeAt(scrollY));
  });

  // The light: N, as in Sirium, or the hour in the lintel.
  $('#hour').addEventListener('click', () => stage.stepLight());
  addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'n' || event.key === 'N') stage.stepLight();
  });

  // Approve: a press that is held. A look, or a brush, commits nothing.
  const approve = $<HTMLButtonElement>('#approve');
  let hold = 0;
  const release = (): void => {
    clearTimeout(hold);
    approve.classList.remove('holding');
  };
  const commit = (): void => {
    release();
    if (director.approved) return;
    director.approve();
    approve.classList.add('done');
    approve.setAttribute('aria-disabled', 'true');
    $('#approve-word').textContent = 'Approved';
    $('#needs').textContent = 'Approved. Release 2.4 is shipping. Three more agents raised, and sent to the rooms it touches.';
  };
  approve.addEventListener('pointerdown', (event) => {
    if (director.approved || event.button !== 0) return;
    if (reduced()) return commit();
    approve.classList.add('holding');
    hold = window.setTimeout(commit, 900);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) approve.addEventListener(type, release);
  // A keyboard or a screen reader presses once; that press is the commitment.
  approve.addEventListener('click', (event) => {
    if (event.detail === 0) commit();
  });

  for (const mind of document.querySelectorAll<HTMLInputElement>('input[name="mind"]')) {
    mind.addEventListener('change', () => director.chooseMind());
  }
  summon.addEventListener('click', () => director.summon());

  const reduce = (): void => {
    stage.setReducedMotion(reduced());
    director.setReducedMotion(reduced());
  };
  motion.addEventListener('change', reduce);
  reduce();
}

async function start(): Promise<void> {
  wireLinks();
  wireAccess();

  // `?t=3.4` opens the walk at that moment: for review.
  const asked = query.has('t') ? Number(query.get('t')) : NaN;
  if (!Number.isNaN(asked)) {
    history.scrollRestoration = 'manual';
    scrollTo(0, scrollFor(asked));
  }

  try {
    const [{ Stage }, { Director }] = await Promise.all([import('./gl/Stage'), import('./gl/Director')]);
    const stage = new Stage(canvas, Number.isNaN(asked) ? timeAt(scrollY) : asked);
    const director = new Director(stage);
    wireScene(stage, director);
    if (import.meta.env.DEV) {
      // For review, and for baking the trading room's light by hand: `await sirium.bake()`.
      const bake = async (options?: object) => {
        if (!director.trading) throw new Error('The sketch has no light to bake: open the page without ?look=off.');
        return (await import('./gl/bake/run')).bake(director.trading, options);
      };
      const baking = async () => (await import('./gl/bake/run')).progress();
      Object.assign(window, { sirium: { stage, director, bake, baking } });
    }
    stage.resize(innerWidth, innerHeight);
    requestAnimationFrame(() => root.classList.add('ready'));
  } catch (error) {
    // No scene: the page stands as a plain document, every word in place.
    console.warn('Sirium: the scene could not start; showing the page without it.', error);
    root.classList.remove('live');
    canvas.remove();
  }
}

void start();
