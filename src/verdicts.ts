export const choices = ['love', 'maybe', 'no'] as const;
export type Vote = typeof choices[number];
interface Feedback { verdict: Vote | null; note: string }
const endpoint = '/__workshop/verdicts';

/** Keep the grid responsive. Coalesce typing and serialize edits so an old value can't arrive last. */
export function verdicts(refresh: () => void) {
  const rows = new Map<string, Feedback>();
  const pending = new Map<string, Partial<Feedback>>();
  let busy = false;
  let timer = 0;
  let loaded = false;

  function status(label: string, retry?: () => void) {
    for (const el of document.querySelectorAll<HTMLButtonElement>('.sync')) {
      el.textContent = label;
      el.disabled = !retry;
      el.onclick = retry ?? null;
    }
  }
  function get(id: string) {
    return rows.get(id) ?? { verdict: null, note: '' };
  }
  async function load() {
    status('Loading verdicts…');
    try {
      const response = await fetch(endpoint);
      if (!response.ok) throw new Error();
      const records: Record<string, Feedback> = await response.json();
      for (const [id, value] of Object.entries(records)) rows.set(id, value);
      loaded = true;
      status('Saved to file');
      refresh();
    } catch {
      status('Load failed · Retry', load);
    }
  }
  async function flush() {
    if (busy || !pending.size) return;
    busy = true;
    status('Saving…');
    try {
      while (pending.size) {
        const [id, patch] = pending.entries().next().value!;
        const response = await fetch(endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, ...patch }), keepalive: true,
        });
        if (!response.ok) throw new Error();
        // An edit may have replaced this patch while the request was in flight.
        if (pending.get(id) === patch) pending.delete(id);
      }
      status('Saved to file');
    } catch {
      status('Unsaved · Retry', flush);
    } finally {
      busy = false;
    }
  }
  function edit(id: string, patch: Partial<Feedback>) {
    rows.set(id, { ...get(id), ...patch });
    pending.set(id, { ...pending.get(id), ...patch });
    status('Saving…');
    clearTimeout(timer);
    if (patch.note !== undefined) timer = window.setTimeout(flush, 250);
    else void flush();
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); });
  return { get, edit, load, flush, get loaded() { return loaded; } };
}
