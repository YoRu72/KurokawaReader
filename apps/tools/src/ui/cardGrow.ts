// A card that grows into its title's page, and back into the card (Anime, TV). The picture of the card tapped flies to
// the place of the page's cover while the page fades in around it; Back flies it home to the card it came from. What
// flies is a copy over the page, moved by transform alone, so it keeps moving while the page is still being drawn, and
// nothing under it waits: a tap in the meantime is the page's. Until the title's facts come the page shows what the card
// already said — its picture and its name — in the very shape they will have, not an empty page with a spinner. With
// reduced motion only that. A wide card, whose picture is not the cover's shape, grows toward the page's banner and fades.
// (Not document.startViewTransition: it stops taps while it runs and photographs both whole pages first, which on a slow
// phone is itself the wait it means to hide.)
import { h, iconButton } from './dom';
import { skeletonRows } from './cards';
import { t } from '../i18n';
import { back, lastMove, onRoute, routerInternals, type Route } from '../router';
import { canMove } from './motion';
import { zoomOf } from './zoomOf';

const EASE = 'cubic-bezier(.2, .7, .2, 1)'; const GROW = 270; const SHRINK = 230;
/** The pages a card grows into: each with an `.anime-head` holding the cover (`.anime-cover.big`) and the name. */
const TITLES = new Set<Route['name']>(['animeEntry', 'tvTitle']);
interface Box { x: number; y: number; w: number; h: number }
interface Tapped { card: HTMLElement; key: string; src: string; name: string; from: Box; radius: string; color: string; at: number }
const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const inSight = (b: Box): boolean => b.w > 8 && b.h > 8 && b.y + b.h > 24 && b.y < innerHeight - 24 && b.x + b.w > 8 && b.x < innerWidth - 8;
const picOf = (card: HTMLElement): HTMLElement | null => (card.matches('.kc-pic') ? card : card.querySelector<HTMLElement>('.kc-pic'));
/** Whether a picture of this shape is a cover (it can become the page's), not a wide still. */
export const coverShaped = (b: { w: number; h: number }): boolean => b.w / b.h < 1.1;
/** The transform that puts a box laid out at `to` where `from` is (both on the screen; `z` the zoom it is drawn at). */
export const over = (from: Box, to: Box, z = 1): string => `translate(${((from.x - to.x) / z).toFixed(2)}px, ${((from.y - to.y) / z).toFixed(2)}px) scale(${(from.w / to.w).toFixed(4)}, ${(from.h / to.h).toFixed(4)})`;

let tapped: Tapped | null = null; let shown = ''; let stop: (() => void) | null = null;
const cameFrom = new Map<string, { card: WeakRef<HTMLElement>; key: string }>();
let leaving: { path: string; at: Box; src: string } | null = null;

/** The picture in flight: laid out where it lands, so that its corners and its sharpness are the landing's. */
function flyer(src: string, at: Box, radius: string): HTMLElement {
  const f = h('div', { class: 'card-fly', 'aria-hidden': 'true' }, h('img', { src, alt: '' })); document.body.append(f); lay(f, at); f.style.borderRadius = radius; return f;
}
const lay = (f: HTMLElement, at: Box): void => { const z = zoomOf(f); Object.assign(f.style, { left: `${at.x / z}px`, top: `${at.y / z}px`, width: `${at.w / z}px`, height: `${at.h / z}px` }); };

/** The head of the page as the card knows it, in the place and shape of the real one that takes its place. */
const stub = (c: Tapped): HTMLElement => h('section', { class: 'anime-head head-stub', style: c.color ? { '--cover-color': c.color } : undefined }, h('div', { class: 'anime-banner' }),
  h('div', { class: 'anime-head-row' }, h('div', { class: 'anime-cover big' }, h('img', { src: c.src, alt: '' })), h('div', { class: 'anime-head-text' }, h('h2', { dir: 'auto' }, c.name))));
const rows = (): HTMLElement => h('section', { class: 'card stub-rows' }, skeletonRows(4));

function grow(root: HTMLElement, c: Tapped): void {
  const cover = coverShaped(c.from) && !!c.src;
  // (The page is put up in three steps — its place, its own frame, its facts —: the head stands in each until the real one
  // comes, over rows of placeholders. The page's own sign of waiting is hidden meanwhile; what it says of a failure is not.)
  const dress = (): void => {
    if (!cover) return; const waits = root.querySelector('.spinner:not(.small), .kc-grid-skel, .entry-wait');
    if (root.querySelector('.anime-head:not(.entry-wait *)')) { const r = root.querySelector<HTMLElement>('.stub-rows'); if (r && r.hidden !== !waits && !root.querySelector(':scope > .growing-frame')) r.hidden = !waits; return; }
    if (!waits) return; const body = root.querySelector<HTMLElement>('.anime-entry-view > .body');
    if (body) { body.prepend(stub(c), rows()); return; }
    root.replaceChildren(h('div', { class: 'view anime-entry-view growing-frame' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back()), h('div', { class: 'title' })), h('div', { class: 'body anime-entry' }, stub(c), rows())));
  };
  dress();
  let land = root.querySelector<HTMLElement>(cover ? '.anime-cover.big' : '.anime-head');
  let fly: HTMLElement | null = null; let run: Animation | null = null; let until = 0; let last: Box | null = land && cover ? box(land) : null; let flown = false; let real = false;
  const ended = (): void => { if (stop === ended) stop = null; mo.disconnect(); landed(); run?.cancel(); };
  const landed = (): void => { if (!flown) { flown = true; root.classList.remove('growing'); fly?.remove(); fly = null; } done(); };
  // (Watched until the page's own picture is there: each part that comes draws the head anew.)
  const done = (): void => { const im = real ? land?.querySelector('img') : null; if (flown && im?.complete && im.naturalWidth) { mo.disconnect(); if (stop === ended) stop = null; } };
  const mo = new MutationObserver(() => {
    dress(); if (!cover) return;
    const now = root.querySelector<HTMLElement>('.anime-cover.big'); if (!now || now === land) return;
    const first = !real; land = now; real = !now.closest('.head-stub');
    // (The page's own cover is a larger picture: the card's stays under it until it has come.)
    if (real) { now.style.background = `center / cover no-repeat url("${c.src.replace(/["\\\n]/g, encodeURIComponent)}")`; now.querySelector('img')?.addEventListener('load', done, { once: true }); }
    if (first || !flown) {
      const at = box(now); const was = last; last = at; const dy = was ? was.y - at.y : 0;
      if (fly && run && !flown) {
        if (was && Math.abs(was.x - at.x) + Math.abs(dy) + Math.abs(was.w - at.w) > 1) { const from = box(fly); run.onfinish = null; run.cancel(); lay(fly, at); go(from, at, Math.max(140, until - performance.now())); }
      } else if (was && canMove() && Math.abs(dy) > 1 && Math.abs(dy) < innerHeight / 2) now.animate([{ transform: `translate(0, ${dy / zoomOf(now)}px)` }, { transform: 'none' }], { duration: 180, easing: EASE });
    }
    done();
  });
  const go = (from: Box, to: Box, ms: number): void => {
    until = performance.now() + ms; run = fly!.animate([{ transform: over(from, to, zoomOf(fly)) }, { transform: 'none' }], { duration: ms, easing: EASE, fill: 'backwards' });
    run.onfinish = landed;
  };
  mo.observe(root, { childList: true, subtree: true }); stop = ended;
  // (Watched until the page's own head is there, or the page is left: an answer — or a failure, whose words take the
  // place of the rows of placeholders — may come only after half a minute.)
  if (!canMove()) { flown = true; return; }
  root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  if (!c.src || !inSight(c.from)) { flown = true; return; }
  window.setTimeout(landed, 800); // (never a page whose cover stays hidden, should the browser not say that it landed)
  if (cover && land) { root.classList.add('growing'); fly = flyer(c.src, last!, getComputedStyle(land).borderRadius); go(c.from, last!, GROW); return; }
  // (A wide picture: over the page's top, at its own shape, gone before it lands.)
  const v = box(root); const w = v.w; const to = { x: v.x, y: v.y + 56, w, h: (w * c.from.h) / c.from.w }; fly = flyer(c.src, to, c.radius);
  run = fly.animate([{ transform: over(c.from, to, zoomOf(fly)), opacity: 1 }, { opacity: 0.85, offset: 0.4 }, { transform: 'none', opacity: 0 }], { duration: GROW, easing: EASE, fill: 'both' }); run.onfinish = landed;
}

/** Back on the list: the cover flies home to its card, wherever the list shows it now; a card out of sight, nothing. */
function shrink(root: HTMLElement, from: { at: Box; src: string }, home: { card: WeakRef<HTMLElement>; key: string }): void {
  if (!canMove()) return;
  // (The list is put back where it was scrolled to in this same frame, before it is painted: read after that.)
  requestAnimationFrame(() => {
    if (!root.isConnected) return;
    const own = home.card.deref(); const card = own && root.contains(own) ? own : root.querySelector<HTMLElement>(`.kc[data-key="${CSS.escape(home.key)}"]`); const pic = card && picOf(card); if (!pic) return;
    const at = box(pic); if (!coverShaped(at) || !inSight(at)) return;
    const fly = flyer(from.src, at, getComputedStyle(pic).borderRadius); pic.classList.add('grown-away');
    root.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    const run = fly.animate([{ transform: over(from.at, at, zoomOf(fly)) }, { transform: 'none' }], { duration: SHRINK, easing: EASE, fill: 'backwards' });
    const ended = (): void => { if (stop === ended) stop = null; pic.classList.remove('grown-away'); fly.remove(); run.cancel(); };
    run.onfinish = ended; stop = ended; window.setTimeout(ended, SHRINK + 200);
  });
}

let wired = false;
/** Follows the taps on cards and the pages that come and go. Called once, after the first screen. */
export function wireCardGrow(): void {
  if (wired) return; wired = true; shown = location.hash;
  document.addEventListener('click', (e) => {
    tapped = null; if (document.documentElement.classList.contains('pc')) return; // (a tablet turned wide since)
    const card = (e.target as Element | null)?.closest?.<HTMLElement>('.kc[data-key]'); const pic = card && picOf(card); if (!card || !pic) return;
    const im = pic.querySelector('img'); const from = box(pic);
    tapped = { card, key: card.dataset.key!, src: im?.complete && im.naturalWidth ? im.currentSrc || im.src : '', name: card.querySelector('.kc-title, .anime-title, .dc-tile-label, b')?.textContent?.trim() ?? '', from, radius: getComputedStyle(pic).borderRadius, color: card.style.getPropertyValue('--cover-color'), at: performance.now() };
  }, true);
  // (Asked before every other: where the cover stands is read while its page is still there, and a flight still going ends.
  // Not by a listener of the address: on the window those run in the order they were added, the router's own first.)
  // (Neither may ever keep the page itself from changing: whatever goes wrong here, the page is shown without the flight.)
  const safely = <A extends unknown[]>(f: (...a: A) => void) => (...a: A): void => { try { f(...a); } catch (e) { stop = null; leaving = null; document.querySelectorAll('.card-fly').forEach((x) => x.remove()); document.querySelectorAll('.growing').forEach((x) => x.classList.remove('growing')); console.warn('card', e); } };
  const before = safely((): void => {
    stop?.(); stop = null; leaving = null; if (!cameFrom.has(shown)) return;
    const im = document.querySelector<HTMLImageElement>('#app .anime-entry-view .anime-head .anime-cover.big img'); if (!im || !im.complete || !im.naturalWidth) return;
    const at = box(im); if (inSight(at)) leaving = { path: shown, at, src: im.currentSrc || im.src };
  });
  const { listeners } = routerInternals; const rest = [...listeners]; listeners.clear(); listeners.add(before); for (const f of rest) listeners.add(f);
  onRoute(safely((r: Route) => {
    const from = leaving; const was = shown; leaving = null; shown = location.hash; const c = tapped; tapped = null; const root = [...document.querySelectorAll<HTMLElement>('#app > .view')].pop(); if (!root) return;
    const mv = lastMove();
    if (TITLES.has(r.name) && mv === 'push' && c && performance.now() - c.at < 700) {
      cameFrom.delete(shown); cameFrom.set(shown, { card: new WeakRef(c.card), key: c.key }); if (cameFrom.size > 12) cameFrom.delete(cameFrom.keys().next().value!);
      grow(root, c);
    } else if (from && mv !== 'push' && !TITLES.has(r.name)) { const home = cameFrom.get(was); if (home) shrink(root, from, home); }
  }));
}
