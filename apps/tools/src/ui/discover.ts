// The «Discover» pages' building blocks (Anime and TV): a hero carousel of wide pictures that turns by itself, rails
// that scroll sideways under a heading (with arrows on a computer), poster cards with a badge at the top — a rank, «new
// episode» — and a line of facts at the bottom, picture tiles with a big label (genres, seasons, decades, studios), and
// «continue watching» cards with their bar. Each rail is drawn at once with grey placeholders and filled when its
// data comes, so the page never waits on its slowest row.
import { h, icon } from './dom';
import { pageRow, wireArrows } from './homeRows';
import { t } from '../i18n';
import { shapeOfKind, skeletonCards, markWatched, progressBar } from './cards';
import { isOffline, offlineCard, failCard, onBackOnline, onNet } from './offline';

export interface PosterItem { /** the title's key (the hero follows a card by it) */ key?: string; /** «landscape»: the 16:9 card of the home rows — the wide picture, the logo (or the name) over it */ shape?: 'landscape'; backdrop?: string; logo?: string; image?: string; title: string; sub?: string; badge?: string; badgeKind?: 'rank' | 'new' | 'live' | 'soon' | 'plain'; overlay?: string; color?: string; /** seen to the end: the «Watched» mark */ watched?: boolean; /** part-watched (0..1): the bar */ progress?: number; onClick: () => void }
export interface TileItem { image?: string; label: string; sub?: string; color?: string; onClick: () => void }
export interface ContinueItem { image?: string; title: string; line?: string; chip?: string; progress?: number; watched?: boolean; onClick: () => void }

const img = (src: string | undefined, cls = '') => (src ? h('img', { class: cls, src, alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => { (e.target as HTMLElement).remove(); } }) : null);

/** The hero (ui/homeHero.ts): the home's big title over its artwork, following its rows, turning every 8 s. */
export { hero } from './homeHero';
export type { HeroItem } from './homeHero';

/** A rail: a heading (an icon, a title, «see all»), then the row itself, scrolling sideways. It is drawn at once with
 *  placeholders of the very shape of its cards; `fill` puts the cards in (an empty list hides the rail), `fail` says why
 *  it could not, and `offline` shows the offline card. Set `reload` to what asks for the row again: «Retry» runs it,
 *  and so does the connection coming back (a forced refresh) while the row shows a failure or the offline card. */
export interface Rail { el: HTMLElement; row: HTMLElement; fill: (cards: HTMLElement[]) => void; fail: (msg: string, e?: unknown) => void; offline: () => void; loading: () => void; reload?: () => void }
export function rail(title: string, ic?: string, opts: { seeAll?: () => void; kind?: 'poster' | 'tile' | 'wide' | 'square' | 'cont' | 'land'; count?: number } = {}): Rail {
  const kind = opts.kind ?? 'poster'; const shape = shapeOfKind(kind); const lines = kind === 'land'; const count = opts.count ?? 8;
  const row = h('div', { class: `dc-row kc-row dc-k-${kind}`, 'aria-busy': 'true' }, ...skeletonCards(shape, count, lines));
  const scrollBy = (dir: number) => pageRow(row, dir);
  const head = h('div', { class: 'dc-head' }, ic ? h('span', { class: 'dc-head-ic' }, icon(ic)) : null, h('h3', { class: 'dc-title' }, title), h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'icon-btn dc-arrow dc-prev pc-only', 'aria-label': t('previous'), onclick: () => scrollBy(-1) }, icon('chevronLeft')),
    h('button', { type: 'button', class: 'icon-btn dc-arrow dc-next pc-only', 'aria-label': t('next'), onclick: () => scrollBy(1) }, icon('chevronRight')),
    opts.seeAll ? h('button', { type: 'button', class: 'btn text small dc-all', onclick: opts.seeAll }, h('span', { class: 'dc-all-phone' }, t('seeAll')), h('span', { class: 'dc-all-pc' }, t('viewAll')), icon('chevronRight')) : null);
  const el = h('section', { class: 'dc-rail', 'data-state': 'loading', 'aria-label': title }, head, row);
  wireArrows(row, head.querySelector<HTMLButtonElement>('.dc-prev'), head.querySelector<HTMLButtonElement>('.dc-next'));
  const set = (state: string, ...kids: HTMLElement[]) => { el.dataset.state = state; row.setAttribute('aria-busy', String(state === 'loading')); row.replaceChildren(...kids); };
  const r: Rail = {
    el, row,
    fill: (cards) => { if (!cards.length) { el.hidden = true; return; } el.hidden = false; set('ready', ...cards); },
    loading: () => set('loading', ...skeletonCards(shape, count, lines)),
    offline: () => set('offline', offlineCard(() => again())),
    fail: (msg, e) => { if (isOffline() || (e as { kind?: string } | undefined)?.kind === 'offline') { r.offline(); return; } set('failed', failCard(msg, r.reload ? () => again() : undefined)); },
  };
  const again = () => { if (!r.reload) return; r.loading(); r.reload(); };
  onBackOnline(el, () => { if (el.dataset.state === 'offline' || el.dataset.state === 'failed') again(); });
  // (A row that failed, and then the connection went: it says so as offline — not as a fault that «Retry» would meet again.)
  onNet('offline', el, () => { if (el.dataset.state === 'failed') r.offline(); });
  return r;
}

/** A poster: the picture, a badge at its top, a dim line of facts over its foot, the title and a line under it. */
export function poster(p: PosterItem): HTMLElement {
  if (p.shape === 'landscape') return landCard(p);
  const pic = h('span', { class: 'dc-poster-pic kc-pic' }, img(p.image) ?? icon('film'), p.badge ? h('span', { class: `dc-badge k-${p.badgeKind ?? 'plain'}` }, p.badge) : null, p.overlay ? h('span', { class: 'dc-overlay' }, p.overlay) : null, p.progress !== undefined && !p.watched ? progressBar(p.progress) : null);
  const el = h('button', { type: 'button', class: 'dc-poster kc kc-poster kc-text', 'data-key': p.key, style: p.color ? { '--cover-color': p.color } : undefined, onclick: p.onClick },
    pic, h('span', { class: 'dc-poster-title kc-title', dir: 'auto' }, p.title), h('span', { class: 'dc-poster-sub kc-sub', dir: 'auto' }, p.sub ?? ''));
  if (p.watched) markWatched(el, pic);
  return el;
}
/** The home rows' card: 16:9, the title's wide picture (its cover, cropped, when it has none), its logo — or its name —
 *  over the foot of the picture, the name and a line of facts under it. */
function landCard(p: PosterItem): HTMLElement {
  const art = p.backdrop ?? p.image;
  const name = () => h('b', { class: 'dc-land-name', dir: 'auto' }, p.title);
  const mark = p.logo ? h('img', { class: 'dc-land-logo', src: p.logo, alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(name()); } }) : name();
  const pic = h('span', { class: 'dc-poster-pic kc-pic dc-land-pic' + (p.backdrop ? '' : ' cover') }, img(art) ?? icon('film'), h('span', { class: 'dc-land-shade' }), h('span', { class: 'dc-land-mark' }, mark),
    p.badge ? h('span', { class: `dc-badge k-${p.badgeKind ?? 'plain'}` }, p.badge) : null, p.progress !== undefined && !p.watched ? progressBar(p.progress) : null);
  const el = h('button', { type: 'button', class: 'dc-poster dc-land kc kc-landscape kc-text', 'data-key': p.key, style: p.color ? { '--cover-color': p.color } : undefined, onclick: p.onClick },
    pic, h('span', { class: 'dc-poster-title kc-title', dir: 'auto' }, p.title), h('span', { class: 'dc-poster-sub kc-sub', dir: 'auto' }, [p.sub, p.overlay].filter(Boolean).join(' • ')));
  if (p.watched) markWatched(el, pic);
  return el;
}
/** A picture tile with a big label (genres, seasons, decades) — `square` for the studios. */
export function tile(x: TileItem, square = false): HTMLElement {
  return h('button', { type: 'button', class: `dc-tile kc kc-pic ${square ? 'square kc-square' : 'kc-landscape'}`, style: x.color ? { '--dc-tint': x.color } : undefined, onclick: x.onClick },
    img(x.image, 'dc-tile-img'), h('span', { class: 'dc-tile-shade' }), h('span', { class: 'dc-tile-text' }, h('b', { class: 'dc-tile-label', dir: 'auto' }, x.label), x.sub ? h('small', { dir: 'auto' }, x.sub) : null));
}
/** A wide «continue watching» card: the picture, a chip at its corner, the episode, the title, its bar. */
export function continueCard(c: ContinueItem): HTMLElement {
  const el = h('button', { type: 'button', class: 'dc-cont kc kc-wide kc-pic', onclick: c.onClick },
    img(c.image, 'dc-cont-img'), h('span', { class: 'dc-tile-shade' }), c.chip ? h('span', { class: 'dc-badge k-plain dc-cont-chip' }, c.chip) : null,
    h('span', { class: 'dc-cont-text' }, c.line ? h('small', { dir: 'auto' }, c.line) : null, h('b', { dir: 'auto' }, c.title)),
    c.progress !== undefined && !c.watched ? progressBar(c.progress) : null);
  if (c.watched) markWatched(el);
  return el;
}
/** A colour from a name, the same each time (a tile with no picture yet). */
export function hueOf(s: string): string { let n = 0; for (const ch of s) n = (n * 31 + ch.charCodeAt(0)) >>> 0; let hue = n % 360; if (hue >= 20 && hue <= 70) hue += 60; /* never the warm yellow / orange range */ return `hsl(${hue} 45% 32%)`; }
/** An episode's picture, 16:9, its number over it; the number alone, on a tint, when there is none
 *  (or it would spoil). A picture that fails to load leaves the number. */
export function episodePic(src: string | undefined, label: string): HTMLElement {
  const pic = h('span', { class: 'ep-pic' + (src ? '' : ' none') }, h('b', { class: 'ep-pic-n' }, label));
  if (src) pic.prepend(h('img', { src, alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => { (e.target as HTMLElement).remove(); pic.classList.add('none'); } }));
  return pic;
}
