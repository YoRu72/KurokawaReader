// The top of Discover: a few of the works in demand, one at a time — the banner behind, the cover beside the title, what it
// is, its synopsis, «Read» and «+ Library». It turns by itself, never while somebody is at it, and not where movement is
// switched off; a swipe or a dot turns it too.
import { getLang, localDigits, t } from '../../i18n';
import { h, icon, onLongPress } from '../../ui/dom';
import { continueReading } from '../../manga/library';
import { coverOf } from '../../manga/policy';
import { readingLangs } from '../../manga/prefs';
import { pickSynopsis } from '../../manga/synopsis';
import type { Work } from '../../manga/types';
import { art, coverArt, facts, genresOf, goOn, inLibrary, kindOf, num, titleOf, toggleLibrary, workMenu } from './ui';
import { openWork } from './work';

const EVERY = 9000;
const still = (): boolean => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion'); } catch { return false; } };

export interface Hero { el: HTMLElement; set(works: readonly Work[]): void; marks(): void; stop(): void }
export function mangaHero(): Hero {
  let list: Work[] = [], at = 0, timer = 0, busy = false; const stage = h('div', { class: 'mgs-hero-stage' }), dots = h('div', { class: 'mgs-dots', role: 'group' });
  const el = h('section', { class: 'mgs-hero wait', 'aria-label': t('mgsTrending') }, stage, dots);
  const bones = (): void => { stage.replaceChildren(h('div', { class: 'mgs-hero-in', 'aria-hidden': 'true' }, h('span', { class: 'mgs-hero-cover mgs-bone' }), h('div', { class: 'mgs-hero-text' }, h('i', { class: 'mgs-bone w60 tall' }), h('i', { class: 'mgs-bone w40' }), h('i', { class: 'mgs-bone' }), h('i', { class: 'mgs-bone w80' })))); }; bones();

  function slide(w: Work): HTMLElement {
    const title = titleOf(w), syn = pickSynopsis(w.synopses, { app: getLang(), user: readingLangs() }), read = continueReading().find((r) => r.workKey === w.key || (r.work.ids.al && r.work.ids.al === w.ids.al)); const how = coverOf(w, 'browse'), open = (): void => openWork(w.key, w);
    const s = h('div', { class: 'mgs-hero-slide', 'data-key': w.key }, art(w.banner ?? w.cover, w.key, `mgs-hero-back${w.banner ? '' : ' soft'}`, how),
      h('div', { class: 'mgs-hero-in' },
        h('button', { type: 'button', class: 'mgs-hero-cover', 'aria-label': title, onclick: open }, coverArt(w)),
        h('div', { class: 'mgs-hero-text' }, h('h2', { dir: 'auto' }, h('button', { type: 'button', onclick: open }, title)), h('p', { class: 'mgs-hero-facts' }, facts(kindOf(w), ...genresOf(w, 3), w.year && localDigits(String(w.year)))), syn ? h('p', { class: 'mgs-hero-syn', dir: 'auto', lang: syn.lang }, syn.text) : null),
        h('div', { class: 'mgs-hero-btns' }, h('button', { type: 'button', class: 'mgs-pill main', onclick: () => (read ? void goOn(read) : open()) }, icon('book'), t('mgsRead')), libButton(w))));
    onLongPress(s, (e) => workMenu(w, e)); return s;
  }
  const libButton = (w: Work): HTMLElement => { const mine = inLibrary(w); return h('button', { type: 'button', class: `mgs-pill lib${mine ? ' on' : ''}`, 'aria-pressed': String(mine), 'aria-label': t(mine ? 'mgsRemove' : 'mgsAdd'), title: t(mine ? 'mgsRemove' : 'mgsAdd'), onclick: () => toggleLibrary(w) }, icon(mine ? 'check' : 'plus'), t('mwAdd')); };
  function show(i: number, quiet = false): void {
    at = (i + list.length) % list.length; const s = slide(list[at]); if (!quiet && !still()) s.classList.add('come'); stage.replaceChildren(s);
    [...dots.children].forEach((d, k) => { d.classList.toggle('on', k === at); if (k === at) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); }); again();
  }
  function again(): void { clearTimeout(timer); if (list.length > 1 && !still()) timer = window.setTimeout(() => { if (!el.isConnected || busy || document.hidden || document.querySelector('.sheet') || el.getBoundingClientRect().bottom < 80) again(); else show(at + 1); }, EVERY); }
  const rest = (on: boolean): void => { busy = on; again(); };
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') rest(true); }); el.addEventListener('pointerleave', () => rest(false)); el.addEventListener('focusin', () => { busy = true; }); el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget as Node | null)) busy = false; });
  let from: { x: number; y: number } | null = null; el.addEventListener('touchstart', (e) => { const p = e.touches[0]; from = e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : null; clearTimeout(timer); }, { passive: true });
  el.addEventListener('touchend', (e) => { const p = e.changedTouches[0], x = p.clientX - (from?.x ?? p.clientX), y = p.clientY - (from?.y ?? p.clientY); from = null; if (list.length > 1 && Math.abs(x) > 48 && Math.abs(x) > Math.abs(y) * 1.6) show(at + ((x < 0) === (document.documentElement.dir !== 'rtl') ? 1 : -1)); else again(); }, { passive: true });
  return {
    el,
    set(works) {
      const was = list[at]?.key; list = works.slice(0, 6); el.hidden = !list.length; el.classList.toggle('wait', false); if (!list.length) { clearTimeout(timer); return; }
      dots.hidden = list.length < 2; dots.replaceChildren(...list.map((w, i) => h('button', { type: 'button', class: 'mgs-dot', 'aria-label': `${num(i + 1)} · ${titleOf(w)}`, onclick: () => show(i) })));
      show(Math.max(0, list.findIndex((w) => w.key === was)), true);
    },
    marks() { const w = list[at], b = stage.querySelector('.mgs-pill.lib'); if (w && b && b.classList.contains('on') !== inLibrary(w)) { const had = document.activeElement === b, n = libButton(w); b.replaceWith(n); if (had) n.focus({ preventScroll: true }); } },
    stop() { clearTimeout(timer); },
  };
}
