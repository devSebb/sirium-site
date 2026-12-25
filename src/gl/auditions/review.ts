import type { Stage } from '../Stage';

/** Local review only. The URL, selector and keyboard all name the same design. */
export function picker(
  key: 'guide' | 'steward',
  designs: readonly { id: string; name: string }[],
  initial: number,
  stage: Stage,
  choose: (index: number) => void,
) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Preview a Steward');
  select.title = 'Switch Steward with [ or ]';
  select.style.cssText =
    'font: 14px Inter, sans-serif;color:var(--gold);background:#1b1714e6;border:1px solid var(--hair);border-radius:5px;width:min(36vw,150px);padding:.65em;color-scheme:dark;';
  for (const s of designs) select.add(new Option(s.name.replace(/^The /, ''), s.id));
  const about = document.querySelector<HTMLElement>('.bar-end .about')!;
  about.hidden = true;
  about.after(select);

  function show(i: number) {
    choose(i);
    select.selectedIndex = i;
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.set(key, designs[i].id);
      history.replaceState(null, '', url);
    }
    stage.invalidate();
  }
  select.onchange = () => show(select.selectedIndex);
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement) return;
    if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      show((select.selectedIndex + (e.key === '[' ? -1 : 1) + designs.length) % designs.length);
    }
  });
  show(initial);
}
