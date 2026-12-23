// A grid of cards that goes on for as long as it is scrolled (TV's Browse, the empty search): each page asked for as the
// foot of the grid comes near, a page that failed asked again by itself, then by its button; the first page says why it
// did not come, with «Try again»; the end is a page with nothing new in it — never a short one.
import { h, icon, toast } from './dom';
import { t } from '../i18n';
import { skeletonGrid } from './cards';
import { netReason } from './netReason';
import { vgrid, whenNearEnd } from './vgrid';

export interface MoreWaits { on: () => void; off: () => void; failed: (e: unknown, tries: number, again: () => void) => void }
/** The next page of a list read by scrolling: the button at its foot turns while a page is on its way; a page that failed
 *  is asked again by itself (`wait`: how long after, null: not by itself), since nothing else would: the foot is already
 *  on screen, so no scrolling starts it again, and the list seemed to end there. Then the button says «Try again». */
export function moreWaits(more: HTMLButtonElement, o: { wait?: (e: unknown, tries: number) => number | null; reason?: (e: unknown) => string } = {}): MoreWaits {
  const label = more.textContent ?? ''; let tm = 0; const wait = o.wait ?? ((_e: unknown, n: number) => (navigator.onLine !== false && n < 3 ? 1500 * (n + 1) : null));
  const off = () => { window.clearTimeout(tm); more.disabled = false; more.classList.remove('waiting'); more.replaceChildren(label); };
  const on = () => { window.clearTimeout(tm); more.disabled = true; more.classList.add('waiting'); more.replaceChildren(h('span', { class: 'mini-spinner' }), label); };
  return { on, off, failed: (e, tries, again) => {
    const ms = wait(e, tries); if (ms !== null) { tm = window.setTimeout(again, ms); return; }
    off(); more.replaceChildren(icon('refresh'), t('animeNetRetry')); toast((o.reason ?? netReason)(e), 'error');
    if (navigator.onLine === false) window.addEventListener('online', () => { if (more.isConnected && !more.hidden && !more.disabled) again(); }, { once: true });
  } };
}
/** A list that did not come: why, and «Try again». */
export function netFail(e: unknown, retry: () => void): HTMLElement {
  return h('div', { class: 'empty net-fail' }, icon(navigator.onLine === false ? 'wifi' : 'alert'), h('p', { dir: 'auto' }, netReason(e)), h('button', { type: 'button', class: 'btn tonal net-btn', onclick: retry }, icon('refresh'), t('animeNetRetry')));
}

export interface PagedGrid { el: HTMLElement; /** From the first page. */ load: () => void; /** What `keep` lets through has changed. */ redraw: () => void }
export function pagedGrid<T>(o: { /** The next page (`first`: from the start). */ ask: (first: boolean) => Promise<{ items: T[]; more: boolean }>; id: (x: T) => string; card: (x: T) => HTMLElement; cls: string; keep?: (x: T) => boolean; none: (any: boolean) => HTMLElement; live: () => boolean }): PagedGrid {
  const box = h('div'); const more = h('button', { type: 'button', class: 'btn tonal small anime-more', hidden: true, onclick: () => void load(true) }, t('loadMore')) as HTMLButtonElement;
  const mw = moreWaits(more); const near = whenNearEnd(more, () => void load(true));
  let all: T[] = []; let have = new Set<string>(); let run = 0; let vg: ReturnType<typeof vgrid<T>> | null = null;
  const draw = () => {
    const xs = o.keep ? all.filter(o.keep) : all;
    if (!xs.length) { vg = null; box.replaceChildren(o.none(all.length > 0)); return; }
    if (vg?.isConnected) vg.vg!.set(xs); else { vg = vgrid(xs, { cls: o.cls, card: o.card }); box.replaceChildren(vg); }
  };
  const load = async (next = false, tries = 0): Promise<void> => {
    const mine = ++run; const live = () => mine === run && o.live();
    if (next) mw.on(); else { mw.off(); more.hidden = true; vg = null; box.replaceChildren(skeletonGrid()); }
    try {
      const r = await o.ask(!next); if (!live()) return;
      if (!next) { all = []; have = new Set(); }
      const fresh = r.items.filter((x) => { const k = o.id(x); if (have.has(k)) return false; have.add(k); return true; });
      all = all.concat(fresh); mw.off(); draw(); more.hidden = !r.more || !fresh.length; near.again();
    } catch (e) { if (!live()) return; if (next) mw.failed(e, tries, () => { if (live()) void load(true, tries + 1); }); else box.replaceChildren(netFail(e, () => void load())); }
  };
  return { el: h('div', null, box, more), load: () => void load(), redraw: () => { if (box.querySelector('.kc-grid-skel, .net-fail')) return; draw(); near.again(); } };
}
