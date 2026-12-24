// The «Discover» pages' building blocks (Anime and TV): a hero carousel of wide pictures that turns by itself, rails
// that scroll sideways under a heading (with arrows on a computer), poster cards with a badge at the top — a rank, «new
// episode» — and a line of facts at the bottom, picture tiles with a big label (genres, seasons, decades, studios), and
// «continue watching» cards with their bar. Each rail is drawn at once with grey placeholders and filled when its
// data comes, so the page never waits on its slowest row.
import { h, icon, patchKids, fadeIn } from './dom';
import { slide, stagger } from './motion';
import { pageRow, wireArrows } from './homeRows';
import { t } from '../i18n';
import { shapeOfKind, skeletonCards, markWatched, progressBar, withRating } from './cards';
import { myRateMark } from '../ratings/peek';
import { isOffline, offlineCard, failCard, onBackOnline, onNet } from './offline';
import { chainImg, type CardKind } from './artChain';
import { nativePlatform } from '../native';

/** (`fallbacks`: the pictures tried, in order, when the card's own fails — ui/artChain.ts.) */
export interface PosterItem { /** the title's key (the hero follows a card by it) */ key?: string; fallbacks?: (string | undefined)[]; /** «landscape»: the 16:9 card of the home rows — the wide picture, the logo (or the name) over it */ shape?: 'landscape'; backdrop?: string; logo?: string; image?: string; title: string; sub?: string; badge?: string; badgeKind?: 'rank' | 'new' | 'live' | 'soon' | 'plain' | 'top'; overlay?: string; color?: string; /** seen to the end: the «Watched» mark */ watched?: boolean; /** part-watched (0..1): the bar */ progress?: number; onClick: () => void }
export interface TileItem { /** kept across repaints (the label by default) */ key?: string; image?: string; fallbacks?: (string | undefined)[]; label: string; sub?: string; color?: string; onClick: () => void }
export interface ContinueItem { key?: string; image?: string; fallbacks?: (string | undefined)[]; title: string; line?: string; chip?: string; /** «+2»: new episodes since last watched, at the other corner, `count.label` saying it in words */ count?: { text: string; label: string }; progress?: number; watched?: boolean; onClick: () => void }

import { hero as pcHero, type HeroItem, type HeroChip } from './homeHero';
export type { HeroItem } from './homeHero';
const isPc = () => document.documentElement.classList.contains('pc');
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion'); } catch { return false; } };
/** The phone's hero (the compact one it always had): the picture, the title, the facts and chips, swiped. */
interface ClassicHeroItem { image?: string; fallbacks?: (string | undefined)[]; logo?: string; title: string; facts: string[]; chips?: HeroChip[]; text?: string; color?: string; onClick: () => void; action?: { label: string; icon: string; run: () => void } }
/** A chip of the hero: a rating or a score as a star and its number (named «Rating: 7.0»), never a site's name. */
const chipEl = (c: HeroChip): HTMLElement => { const x = typeof c === 'string' ? { text: c, kind: 'plain' as const } : { text: c.text, kind: c.kind ?? 'plain' }; const star = x.kind === 'rating' || x.kind === 'score'; return h('span', { class: `dc-chip k-${x.kind}`, dir: 'auto', role: x.kind === 'rating' ? 'img' : null, 'aria-label': x.kind === 'rating' ? t('ratingAria', { n: x.text }) : null }, star ? icon('star') : null, x.text); };
/** The hero: the big backdrop one on a computer (homeHero.ts); on a phone the compact one that swipes (as before). */
export function hero(items: HeroItem[], opts?: Parameters<typeof pcHero>[1]): HTMLElement {
  if (isPc()) return pcHero(items, opts);
  return classicHero(items.map((x) => ({ image: x.image, fallbacks: x.fallbacks, logo: x.logo, title: x.title, facts: x.facts, chips: x.chips, text: x.text?.slice(0, 260), color: x.color, onClick: x.onClick })));
}

/** A card's picture: the first of `src` that loads, sized for a card of `kind` (ui/artChain.ts); none left → removed, `failed`. */
const img = (src: string | undefined | (string | undefined)[], cls = '', failed?: () => void, kind: CardKind = 'poster', loaded?: (im: HTMLImageElement) => void) =>
  chainImg(Array.isArray(src) ? src : [src], kind, { class: `${cls} fade`.trim(), onload: (e: Event) => { fadeIn(e); loaded?.(e.target as HTMLImageElement); } }, failed);
/** A poster's picture through the small copies kept on the disk (posterCache.ts) where the app has its own request
 *  path and the cache is on; else — and when that copy fails — straight from the site, the card's other pictures after. */
const posterImg = (srcs: (string | undefined)[], failed: () => void) => {
  const src = srcs.find((x) => !!x); let on = false; try { on = !!src && /^https?:/i.test(src) && nativePlatform() !== 'web' && localStorage.getItem('kt.posterCache') !== '0'; } catch { /* no storage */ }
  if (!on) return img(srcs, '', failed);
  const el = h('img', { class: 'fade', alt: '', decoding: 'async', onload: fadeIn, onerror: () => { const next = img(srcs, '', failed); if (next) el.replaceWith(next); else { el.remove(); failed(); } } }) as HTMLImageElement;
  void import('./posterCache').then((m) => m.fillPoster(el, src!)).catch(() => { el.src = src!; });
  return el;
};
/** A card's plate while its picture is not there (none, it failed, or it is still coming and the card has no colour of
 *  its own): soft glows of a hue drawn from its name, the
 *  same each time — never the yellow / orange range. */
export function plateOf(seed: string): string {
  let n = 0; for (let i = 0; i < seed.length; i++) n = (n << 5) - n + seed.charCodeAt(i); n = Math.abs(Math.imul(n, 0x9E3779B1) >> 7);
  const safe = (hue: number): number => { const x = hue % 360; return x >= 30 && x < 145 ? (x + 115) % 360 : x; };
  const a = safe(n % 360), b = safe((a + 140) % 360), c = safe((a + 60) % 360);
  return `radial-gradient(ellipse at 25% 30%, oklch(0.45 0.14 ${a}) 0%, transparent 55%), radial-gradient(ellipse at 75% 75%, oklch(0.32 0.10 ${b}) 0%, transparent 55%), linear-gradient(135deg, oklch(0.20 0.05 ${c}), oklch(0.10 0.02 ${b}))`;
}
/** Puts the plate on a picture's box (under the picture, which covers it once loaded). */
export const putPlate = (box: HTMLElement, seed: string): void => { box.style.background = plateOf(seed); box.classList.add('plate'); };


// One shared seven-second clock for every hero on screen, so none outlives its view: it runs only while some hero is in
// the page and the document is visible, and is cleared at once when the page changes (hashchange), the tab is hidden, or
// no hero is left in the page. A view kept aside for a tab (out of the page, not torn down) starts again on its return.
// The two listeners are added once, for the life of this (lazily loaded) module; heroes are held weakly.
// (How each turns is kept under the hero itself, so the list keeps none.)
const turners: WeakRef<HTMLElement>[] = []; const turnOf = new WeakMap<HTMLElement, () => void>();
let clock = 0; let wired = false;
function syncTurners(): void {
  for (let i = turners.length - 1; i >= 0; i--) if (!turners[i].deref()) turners.splice(i, 1);
  const live = !document.hidden && turners.some((x) => x.deref()?.isConnected);
  if (live && !clock) clock = window.setInterval(() => { syncTurners(); if (!clock) return; for (const x of turners) { const el = x.deref(); if (!el?.isConnected) continue; const r = el.getBoundingClientRect(); if (r.bottom > 0 && r.top < window.innerHeight) turnOf.get(el)?.(); } }, 7000); // (one scrolled out of sight stands still)
  else if (!live && clock) { window.clearInterval(clock); clock = 0; }
  if (!wired) { wired = true; window.addEventListener('hashchange', () => { window.setTimeout(syncTurners, 0); }); document.addEventListener('visibilitychange', syncTurners); }
}

/** The hero: wide pictures, one at a time, turned by a swipe, the dots, or by itself every seven seconds. */
function classicHero(items: ClassicHeroItem[]): HTMLElement {
  const track = h('div', { class: 'dc-hero-track' });
  const dots = h('div', { class: 'dc-hero-dots' });
  const el = h('section', { class: 'dc-hero', 'aria-roledescription': 'carousel' }, track, dots);
  if (!items.length) { el.classList.add('skeleton'); return el; }
  items.forEach((it, i) => {
    track.append(h('div', { class: 'dc-hero-slide', role: 'group', 'aria-label': it.title, style: it.color ? { '--dc-tint': it.color } : undefined, onclick: it.onClick },
      img([it.image, ...(it.fallbacks ?? [])], 'dc-hero-img', undefined, 'hero'), h('div', { class: 'dc-hero-shade' }),
      h('div', { class: 'dc-hero-text' },
        it.logo ? h('img', { class: 'dc-hero-logo', src: it.logo, alt: it.title, onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(h('h2', { class: 'dc-hero-title', dir: 'auto' }, it.title)); } }) : h('h2', { class: 'dc-hero-title', dir: 'auto' }, it.title),
        it.facts.length ? h('p', { class: 'dc-hero-facts' }, ...it.facts.flatMap((f, k) => (k ? [h('span', { class: 'dot' }, '•'), h('span', { dir: 'auto' }, f)] : [h('span', { dir: 'auto' }, f)]))) : null,
        it.chips?.length ? h('p', { class: 'dc-hero-chips' }, ...it.chips.map(chipEl)) : null,
        it.text ? h('p', { class: 'dc-hero-desc', dir: 'auto' }, it.text) : null,
        it.action ? h('button', { type: 'button', class: 'btn primary small dc-hero-btn', onclick: (e: Event) => { e.stopPropagation(); it.action!.run(); } }, icon(it.action.icon), it.action.label) : null)));
    dots.append(h('button', { type: 'button', class: 'dc-dot' + (i === 0 ? ' on' : ''), 'aria-label': `${i + 1} / ${items.length}`, onclick: () => go(i) }));
  });
  let at = 0; let touched = 0;
  const rtl = () => getComputedStyle(el).direction === 'rtl';
  const go = (i: number, smooth = true) => { at = (i + items.length) % items.length; track.scrollTo({ left: (rtl() ? -1 : 1) * at * track.clientWidth, behavior: smooth && !reduced() ? 'smooth' : 'auto' }); mark(); };
  const mark = () => [...dots.children].forEach((d, k) => d.classList.toggle('on', k === at));
  track.addEventListener('scroll', () => { const w = track.clientWidth || 1; const i = Math.round(Math.abs(track.scrollLeft) / w); if (i !== at) { at = i; mark(); } }, { passive: true });
  track.addEventListener('pointerdown', () => { touched = Date.now(); }, { passive: true });
  // (Turning by itself — not while a finger was on it a moment ago, nor when motion is to be reduced, nor while the page is hidden.)
  turners.push(new WeakRef(el)); turnOf.set(el, () => { if (reduced() || Date.now() - touched < 12000) return; go(at + 1); });
  window.setTimeout(syncTurners, 0); // (it is put into the page just after this returns)
  return el;
}

const sameKeys = (row: HTMLElement, kids: HTMLElement[]): boolean => row.children.length === kids.length && kids.every((k, i) => k.dataset.key === (row.children[i] as HTMLElement).dataset.key);
/** A rail: a heading (an icon, a title, «see all»), then the row itself, scrolling sideways. It is drawn at once with
 *  placeholders of the very shape of its cards; `fill` puts the cards in (an empty list hides the rail), `fail` says why
 *  it could not, and `offline` shows the offline card. Set `reload` to what asks for the row again: «Retry» runs it,
 *  and so does the connection coming back (a forced refresh) while the row shows a failure or the offline card. */
export interface Rail { el: HTMLElement; row: HTMLElement; fill: (cards: HTMLElement[]) => void; fail: (msg: string, e?: unknown) => void; offline: () => void; loading: () => void; reload?: () => void }
export function rail(title: string, ic?: string, opts: { seeAll?: () => void; kind?: 'poster' | 'tile' | 'wide' | 'square' | 'cont' | 'land'; count?: number } = {}): Rail {
  // (The landscape rows are the computer's; a phone keeps the poster rows.)
  const kind = opts.kind === 'land' && !isPc() ? 'poster' : opts.kind ?? 'poster'; const shape = shapeOfKind(kind); const lines = kind === 'land' ? true : undefined; const count = opts.count ?? 8;
  const row = h('div', { class: `dc-row kc-row dc-k-${kind}`, 'aria-busy': 'true' }, ...skeletonCards(shape, count, lines));
  const scrollBy = (dir: number) => pageRow(row, dir);
  const head = h('div', { class: 'dc-head' }, ic ? h('span', { class: 'dc-head-ic' }, icon(ic)) : null, h('h3', { class: 'dc-title' }, title), h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'icon-btn dc-arrow dc-prev pc-only', 'aria-label': t('previous'), onclick: () => scrollBy(-1) }, icon('chevronLeft')),
    h('button', { type: 'button', class: 'icon-btn dc-arrow dc-next pc-only', 'aria-label': t('next'), onclick: () => scrollBy(1) }, icon('chevronRight')),
    opts.seeAll ? h('button', { type: 'button', class: 'btn text small dc-all', onclick: opts.seeAll }, isPc() ? h('span', { class: 'dc-all-pc' }, t('viewAll')) : h('span', { class: 'dc-all-phone' }, t('seeAll')), isPc() ? icon('chevronRight') : null) : null);
  const el = h('section', { class: 'dc-rail', 'data-state': 'loading', 'aria-label': title }, head, row);
  wireArrows(row, head.querySelector<HTMLButtonElement>('.dc-prev'), head.querySelector<HTMLButtonElement>('.dc-next'));
  // (A row keeps its height while it goes from cards or placeholders to the offline or failure card and back, so the
  // rows under it never move; cards already shown are kept, not drawn again.)
  // (Its first cards come in one after another, once: when they take the place of placeholders that were seen. Cards
  // there from the start — an answer kept from before — are simply there. Later, those that stay slide.)
  const born = performance.now(); let shown = false;
  const set = (state: string, ...kids: HTMLElement[]) => {
    const was = el.dataset.state; const hold = state === 'offline' || state === 'failed' ? row.offsetHeight : 0; row.style.minHeight = hold ? `${hold}px` : '';
    el.dataset.state = state; row.setAttribute('aria-busy', String(state === 'loading'));
    if (state !== 'ready') { row.replaceChildren(...kids); return; }
    if (was === 'ready' && sameKeys(row, kids)) patchKids(row, kids); else if (was === 'ready') slide(row, () => patchKids(row, kids)); else { patchKids(row, kids); if (!shown && was === 'loading' && performance.now() - born > 60) stagger(row); }
    shown = true;
  };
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
  if (p.shape === 'landscape' && isPc()) return landCard(p);
  const pic: HTMLElement = h('span', { class: 'dc-poster-pic kc-pic' }, posterImg([p.image, ...(p.fallbacks ?? [])], () => putPlate(pic, p.key ?? p.title)) ?? icon('film'), p.badge ? h('span', { class: `dc-badge k-${p.badgeKind ?? 'plain'}` }, p.badge) : null, p.overlay ? h('span', { class: 'dc-overlay' }, ...withRating(p.overlay)) : null, p.progress !== undefined && !p.watched ? progressBar(p.progress) : null, myRateMark(p.key));
  const el = h('button', { type: 'button', class: 'dc-poster kc kc-poster kc-text', 'data-key': p.key, style: p.color ? { '--cover-color': p.color } : undefined, onclick: p.onClick },
    pic, h('span', { class: 'dc-poster-title kc-title', dir: 'auto' }, p.title), h('span', { class: 'dc-poster-sub kc-sub', dir: 'auto' }, ...withRating(p.sub ?? '')));
  if (!p.image || !p.color) putPlate(pic, p.key ?? p.title);
  if (p.watched) markWatched(el, pic);
  return el;
}
/** The home rows' card: 16:9, the title's wide picture (its cover, cropped, when it has none), its logo — or its name —
 *  over the foot of the picture, the name and a line of facts under it. */
function landCard(p: PosterItem): HTMLElement {
  const art = p.backdrop ?? p.image;
  const name = () => h('b', { class: 'dc-land-name', dir: 'auto' }, p.title);
  const mark = p.logo ? h('img', { class: 'dc-land-logo', src: p.logo, alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(name()); } }) : name();
  const pic: HTMLElement = h('span', { class: 'dc-poster-pic kc-pic dc-land-pic' + (p.backdrop ? '' : ' cover') }, img([p.backdrop, p.image, ...(p.fallbacks ?? [])], '', () => putPlate(pic, p.key ?? p.title), 'landscape', (im) => { if (p.backdrop && im.dataset.pick !== '0') pic.classList.add('cover'); }) ?? icon('film'), h('span', { class: 'dc-land-shade' }), h('span', { class: 'dc-land-mark' }, mark),
    p.badge ? h('span', { class: `dc-badge k-${p.badgeKind ?? 'plain'}` }, p.badge) : null, p.progress !== undefined && !p.watched ? progressBar(p.progress) : null, myRateMark(p.key));
  const el = h('button', { type: 'button', class: 'dc-poster dc-land kc kc-landscape kc-text', 'data-key': p.key, style: p.color ? { '--cover-color': p.color } : undefined, onclick: p.onClick },
    pic, h('span', { class: 'dc-poster-title kc-title', dir: 'auto' }, p.title), h('span', { class: 'dc-poster-sub kc-sub', dir: 'auto' }, ...withRating([p.sub, p.overlay].filter(Boolean).join(' • '))));
  if (!art || !p.color) putPlate(pic, p.key ?? p.title);
  if (p.watched) markWatched(el, pic);
  return el;
}
/** A picture tile with a big label (genres, seasons, decades) — `square` for the studios. */
export function tile(x: TileItem, square = false): HTMLElement {
  return h('button', { type: 'button', class: `dc-tile kc kc-pic ${square ? 'square kc-square' : 'kc-landscape'}`, 'data-key': x.key ?? x.label, style: x.color ? { '--dc-tint': x.color } : undefined, onclick: x.onClick },
    img([x.image, ...(x.fallbacks ?? [])], 'dc-tile-img', undefined, square ? 'square' : 'landscape'), h('span', { class: 'dc-tile-shade' }), h('span', { class: 'dc-tile-text' }, h('b', { class: 'dc-tile-label', dir: 'auto' }, x.label), x.sub ? h('small', { dir: 'auto' }, x.sub) : null));
}
/** A wide «continue watching» card: the picture, a chip at its corner, the episode, the title, its bar. */
export function continueCard(c: ContinueItem): HTMLElement {
  const el = h('button', { type: 'button', class: 'dc-cont kc kc-wide kc-pic', 'data-key': c.key, onclick: c.onClick },
    img([c.image, ...(c.fallbacks ?? [])], 'dc-cont-img', undefined, 'wide'), h('span', { class: 'dc-tile-shade' }), c.chip ? h('span', { class: 'dc-badge k-plain dc-cont-chip' }, c.chip) : null,
    c.count ? h('span', { class: 'dc-badge k-rank dc-cont-new', role: 'img', 'aria-label': c.count.label, title: c.count.label }, h('bdi', { dir: 'ltr' }, c.count.text)) : null,
    h('span', { class: 'dc-cont-text' }, c.line ? h('small', { dir: 'auto' }, c.line) : null, h('b', { dir: 'auto' }, c.title)),
    c.progress !== undefined && !c.watched ? progressBar(c.progress) : null);
  if (c.watched) markWatched(el);
  return el;
}
/** A colour from a name, the same each time (a tile with no picture yet). */
export function hueOf(s: string): string { let n = 0; for (const ch of s) n = (n * 31 + ch.charCodeAt(0)) >>> 0; let hue = n % 360; if (hue >= 20 && hue <= 70) hue += 60; /* never the warm yellow / orange range */ return `hsl(${hue} 45% 26%)`; /* (UIHUNT2: 26 % — white text on the greenest hue still ≥ 4.5:1) */ }
/** An episode's picture, 16:9, its number over it; the number alone, on a tint, when there is none
 *  (or it would spoil). A picture that fails to load leaves the number. */
export function episodePic(src: string | undefined, label: string): HTMLElement {
  const pic = h('span', { class: 'ep-pic' + (src ? '' : ' none') }, h('b', { class: 'ep-pic-n' }, label));
  if (src) pic.prepend(h('img', { src, alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => { (e.target as HTMLElement).remove(); pic.classList.add('none'); } }));
  return pic;
}
