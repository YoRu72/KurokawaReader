// The small «Dub» mark of an anime being dubbed in English now (anime/dubs.ts): on its cards, and on its page how far
// the dub has come and when the next one is out.
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { dubOf, dubbedSoFar, loadDubs } from '../anime/dubs';

const put = (card: HTMLElement, id: number): void => {
  const d = dubOf(id); const pic = card.querySelector('.kc-pic'); if (!d || !pic || dubbedSoFar(d) < 1 || card.querySelector('.dub-mark, .dc-badge')) return;
  pic.append(h('span', { class: 'dub-mark', title: t('dubMarkLong') }, t('dubMark')));
};
/** A card marked when its show is being dubbed; the timetable asked for once cards are drawn, those on screen marked when it comes. */
export function markDub<T extends HTMLElement>(card: T, id: number): T {
  put(card, id); loadDubs(() => document.querySelectorAll<HTMLElement>('.anime-card[data-key], [data-dub]').forEach((c) => { const n = Number(c.dataset.dub ?? c.dataset.key); if (n) put(c, n); }));
  return card;
}
/** The page's line: «English dub: up to episode 9», and the next one's time (kept ticking with the page's others). */
export function dubLine(id: number, until: (secs: number) => string): HTMLElement | null {
  const d = dubOf(id); if (!d) return null; const n = dubbedSoFar(d), soon = d.at - Date.now();
  return h('p', { class: 'dub-line' }, icon('mic'), h('span', null, [n > 0 ? t('dubOut', { n: localDigits(n) }) : t('dubStarts'), soon > 0 ? t('animeNextEp', { n: d.ep, t: until(soon / 1000) }) : ''].filter(Boolean).join(' · ')));
}
