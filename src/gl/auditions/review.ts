import { Group } from 'three';
import { studies, type Study } from './cast';
import type { Stage } from '../Stage';

/** Only imported for the local character review, never by the public build. */
export function review(id: string, stage: Stage): Study | undefined {
  const first = studies.findIndex((study) => study.id === id);
  if (first < 0) return;
  const root = new Group();
  const models = new Map<number, Study>();
  let active: Study;
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Preview a Steward');
  select.title = 'Switch Steward with [ or ]';
  select.style.cssText =
    'font: 14px Inter, sans-serif;color:var(--gold);background:#1b1714e6;border:1px solid var(--hair);border-radius:5px;width:min(36vw,150px);padding:.65em;color-scheme:dark;';
  for (const s of studies) select.add(new Option(s.name.replace(/^The /, ''), s.id));
  const about = document.querySelector<HTMLElement>('.bar-end .about')!;
  about.hidden = true;
  about.after(select);

  function show(i: number) {
    const design = studies[i];
    active = models.get(i) ?? design.create();
    models.set(i, active);
    active.pose(0.4, 0);
    root.clear();
    root.add(active.root);
    select.selectedIndex = i;
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.set('steward', design.id);
      history.replaceState(null, '', url);
    }
    stage.invalidate();
  }
  select.onchange = () => show(select.selectedIndex);
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement) return;
    if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      show((select.selectedIndex + (e.key === '[' ? -1 : 1) + studies.length) % studies.length);
    }
  });
  show(first);
  return { root, pose: (time, welcome) => active.pose(time, welcome) };
}
