// The home's hero (the Discover pages of TV & Movies and of Anime): one title at a time over its own artwork.
//   · Computer: the artwork edge to edge behind the top of the page and under the first row; the title's logo (its name
//     when there is none), a line of facts, chips (status, rating, score), three lines of synopsis, «Play/Open»,
//     «Details», «Add to list». The slides cross-fade. It follows the card under the pointer or the focus in the rows
//     that feed it, after a short dwell; otherwise it turns by itself every 8 s, waiting while the user is on it (pointer,
//     focus, a finger) and while the window is hidden. Pill dots show where it is.
//   · Phone: the same content stacked over the artwork — logo or name, facts, chips, a pill «Details» and «Play» —,
//     swiped from one title to the next (with the dots).
//   · The bottom fade takes its colour from the artwork, sampled from a small copy of the picture once it has loaded
//     (after the first paint, when the browser is idle) and kept, so the page reads as one surface with the art.
// The hero's titles come from `pickHeroItems` (the rows chosen as its source), the one place that decides it.
import { layout } from '../library/homeLayout';
import { h, icon } from './dom';
import { t } from '../i18n';
import { getSettings } from '../settings';
import { chainImg } from './artChain';

export type HeroChip = string | { text: string; kind?: 'rating' | 'status' | 'score' | 'plain' };
export interface HeroItem {
  /** The title's key (the same `data-key` its card carries in the rows, so the hero can follow that card). */ key?: string;
  image?: string; /** tried in turn when `image` fails (ui/artChain.ts) */ fallbacks?: (string | undefined)[]; logo?: string; title: string; facts: string[]; chips?: HeroChip[]; text?: string; color?: string;
  /** The whole hero clicked (the phone), and «Details». */ onClick: () => void;
  /** The primary button, when there is something to play or go on with (its label). */ play?: { label?: string; run: () => void };
  /** «Add to list»: `on` once it is there; `run` adds it and answers whether it is there now. */ list?: { on: boolean; run: () => boolean | Promise<boolean> };
  /** (Older callers: one button.) */ action?: { label: string; icon: string; run: () => void };
}
export interface HeroApi { go: (i: number) => void; show: (key: string) => boolean; at: () => number; count: () => number; pause: (why: string, on: boolean) => void; paused: () => boolean; follow: (row: HTMLElement) => void }

/** How long a turn lasts, and how long the pointer or the focus rests on a card before the hero follows it. */
export const HERO_EVERY = 8000; export const HERO_DWELL = 450;
const apis = new WeakMap<HTMLElement, HeroApi>();
/** The hero's controls (for its rows and the tests): null for anything that is not a hero. */
export const heroApi = (el: Element | null | undefined): HeroApi | null => (el ? apis.get(el as HTMLElement) ?? null : null);

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion'); } catch { return false; } };
const isPc = () => document.documentElement.classList.contains('pc');

// ---- the heroes on screen, held weakly; each one's clock is armed again when the page or the window comes back
const live: WeakRef<HTMLElement>[] = []; let wired = false;
function syncAll(): void {
  for (let i = live.length - 1; i >= 0; i--) { const el = live[i].deref(); if (!el) { live.splice(i, 1); continue; } (apis.get(el) as HeroApi & { sync?: () => void })?.sync?.(); }
}
function register(el: HTMLElement): void {
  live.push(new WeakRef(el));
  if (wired) return; wired = true;
  document.addEventListener('visibilitychange', syncAll);
  window.addEventListener('hashchange', () => window.setTimeout(syncAll, 0));
}

// ---- the fade's colour: a small copy of the picture, its mean colour (the lower half counts double), kept by address
const FADE_KEY = 'kt.hero.fade'; let fades: Record<string, string> | null = null;
const fadeTable = (): Record<string, string> => { if (fades) return fades; try { fades = JSON.parse(localStorage.getItem(FADE_KEY) ?? '{}') ?? {}; } catch { fades = {}; } return fades!; };
const keepFade = (url: string, c: string) => { const f = fadeTable(); delete f[url]; f[url] = c; const ks = Object.keys(f); for (const k of ks.slice(0, Math.max(0, ks.length - 240))) delete f[k]; try { localStorage.setItem(FADE_KEY, JSON.stringify(f)); } catch { /* full */ } };
/** The colour kept for a picture, if it was sampled before. */
export const keptFade = (url: string | undefined): string | null => (url ? fadeTable()[url] ?? null : null);
/** A picture's colour for the fade: its mean colour, the warm (yellow-orange) hues greyed, the lightness kept in a
 *  band that a white text and the page's own colours can both stand on. `#rrggbb`; null when it cannot be read (a
 *  picture from a server that does not allow it: the hero then keeps the title's own colour or the theme's). */
export function sampleFade(url: string): Promise<string | null> {
  const had = keptFade(url); if (had) return Promise.resolve(had);
  return new Promise((done) => {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
    im.onerror = () => done(null);
    im.onload = () => {
      try {
        const W = 24, H = 14; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); if (!g) { done(null); return; }
        g.drawImage(im, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data; let r = 0, gg = 0, b = 0, n = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (d[i + 3] < 128) continue; const w = y >= H / 2 ? 2 : 1; r += d[i] * w; gg += d[i + 1] * w; b += d[i + 2] * w; n += w; }
        if (!n) { done(null); return; }
        const out = tone(r / n, gg / n, b / n); keepFade(url, out); done(out);
      } catch { done(null); }
    };
    im.src = url;
  });
}
/** rgb (0..255) → the fade's tone, as hex. */
export function tone(r: number, g: number, b: number): string {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let hh = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const dd = mx - mn; s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn); hh = mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4; hh *= 60; }
  if (hh >= 18 && hh <= 72) s *= 0.22; // (never a yellow, amber or orange band across the page)
  s = Math.min(s, 0.62); const L = Math.min(0.34, Math.max(0.16, l * 0.55));
  const k = (n: number) => (n + hh / 30) % 12; const a = s * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

/** Whether a title is not out yet: its release date in the future, else its release line's date, else a year in that
 *  line later than this one. Anything that cannot be read counts as out. */
export function isUnreleased(released?: string, releaseInfo?: string, now = Date.now()): boolean {
  const when = (s?: string) => { if (!s) return NaN; const v = Date.parse(s.trim()); return Number.isFinite(v) && /^\d{4}-\d{2}-\d{2}/.test(s.trim()) ? v : NaN; };
  const a = when(released); if (Number.isFinite(a)) return a > now;
  const b = when(releaseInfo); if (Number.isFinite(b)) return b > now;
  const y = /\b(\d{4})\b/.exec(releaseInfo ?? ''); return !!y && Number(y[1]) > new Date(now).getFullYear();
}
/** «Hide unreleased» (Settings): off by default. */
/** Per profile (its home layout; the old shared setting seeded the first profile's: library/profiles.ts migrate). */
export const hideUnreleased = (): boolean => layout().hideUnreleased;

/** Where the hero's titles come from. «first-rows»: the first rows of titles (on TV & Movies the popular series and
 *  films, on Anime what is trending), up to two, taken in turn; «off»: no hero. A list of row keys: those rows.
 *  (Settings will offer the choice later; this is the one place that reads it.) */
export type HeroSource = 'first-rows' | 'off' | string[];
export function heroSource(): HeroSource { return (getSettings().homeHeroSource as HeroSource | undefined) ?? 'first-rows'; }
/** The hero's titles from the page's rows: the source rows (at most two) taken in turn, each title once, those with
 *  artwork first, then those without; not-yet-released titles left out when «Hide unreleased» is on; at most `limit`. */
export function pickHeroItems<T>(rows: { key: string; items: T[] }[], o: { id: (x: T) => string; art: (x: T) => boolean; unreleased?: (x: T) => boolean; limit?: number; source?: HeroSource }): T[] {
  const src = o.source ?? heroSource(); if (src === 'off') return [];
  const from = (Array.isArray(src) ? rows.filter((r) => src.includes(r.key)) : rows).filter((r) => r.items.length).slice(0, Array.isArray(src) ? 4 : 2); // (rows the profile chose: up to four; else the first two)
  const hide = hideUnreleased() && o.unreleased; const seen = new Set<string>(); const withArt: T[] = []; const without: T[] = [];
  const longest = Math.max(0, ...from.map((r) => r.items.length));
  for (let i = 0; i < longest; i++) for (const r of from) { const x = r.items[i]; if (x === undefined) continue; const k = o.id(x); if (seen.has(k) || (hide && o.unreleased!(x))) continue; seen.add(k); (o.art(x) ? withArt : without).push(x); }
  return [...withArt, ...without].slice(0, o.limit ?? 8);
}

const chipOf = (c: HeroChip) => (typeof c === 'string' ? { text: c, kind: 'plain' as const } : { text: c.text, kind: c.kind ?? 'plain' });
const fed = new WeakMap<HTMLElement, HTMLElement>(); const wiredRows = new WeakSet<HTMLElement>();
type Inner = HeroApi & { want: (k: string) => void; leave: () => void };
function wireFollow(row: HTMLElement): void {
  if (wiredRows.has(row)) return; wiredRows.add(row);
  const cur = () => { const el = fed.get(row); return el?.isConnected ? (apis.get(el) as Inner | undefined) ?? null : null; };
  const keyOf = (n: EventTarget | null) => (n instanceof Element ? n.closest<HTMLElement>('.kc[data-key]')?.dataset.key ?? '' : '');
  row.addEventListener('pointerover', (e) => { if (e.pointerType !== 'mouse') return; const a = cur(); if (!a) return; a.pause('row', true); a.want(keyOf(e.target)); });
  row.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'mouse') return; const a = cur(); if (!a) return; a.leave(); a.pause('row', false); });
  row.addEventListener('focusin', (e) => { const a = cur(); if (!a) return; a.pause('rowfocus', true); a.want(keyOf(e.target)); });
  row.addEventListener('focusout', (e) => { if (row.contains(e.relatedTarget as Node | null)) return; const a = cur(); if (!a) return; a.leave(); a.pause('rowfocus', false); });
}
/** The hero's text block of one title: logo (or name), facts, chips, synopsis, buttons. */
function textOf(it: HeroItem): HTMLElement {
  const name = () => h('h2', { class: 'dc-hero-title', dir: 'auto' }, it.title);
  const logo = it.logo ? h('img', { class: 'dc-hero-logo', src: it.logo, alt: it.title, decoding: 'async', onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(name()); } }) : name();
  const stop = (f: () => void) => (e: Event) => { e.stopPropagation(); f(); };
  const listBtn = it.list ? (() => {
    const b = h('button', { type: 'button', class: 'btn dc-hero-btn dc-hero-list', 'aria-pressed': String(it.list!.on) }) as HTMLButtonElement;
    const paint = (on: boolean) => { b.setAttribute('aria-pressed', String(on)); b.replaceChildren(icon(on ? 'check' : 'plus'), h('span', null, on ? t('heroInList') : t('heroAddList'))); b.disabled = on; };
    paint(it.list!.on);
    b.addEventListener('click', (e) => { e.stopPropagation(); b.disabled = true; void Promise.resolve().then(() => it.list!.run()).then((on) => { it.list!.on = on; paint(on); }, () => { b.disabled = false; }); });
    return b;
  })() : null;
  // (Nothing to play or go on with: «Details» alone, the main button — not «Open» beside it, which leads to the same page.)
  const play = it.play?.label ? it.play : it.action ? { label: it.action.label, run: it.action.run } : null;
  return h('div', { class: 'dc-hero-text' }, h('div', { class: 'dc-hero-name' }, logo),
    it.facts.length ? h('p', { class: 'dc-hero-facts' }, ...it.facts.flatMap((f, k) => (k ? [h('span', { class: 'dot', 'aria-hidden': 'true' }, '•'), h('span', { dir: 'auto' }, f)] : [h('span', { dir: 'auto' }, f)]))) : null,
    it.chips?.length ? h('p', { class: 'dc-hero-chips' }, ...it.chips.map(chipOf).map((c) => h('span', { class: `dc-chip k-${c.kind}`, dir: 'auto', role: c.kind === 'rating' ? 'img' : null, 'aria-label': c.kind === 'rating' ? t('ratingAria', { n: c.text }) : null }, c.kind === 'rating' || c.kind === 'score' ? icon('star') : null, c.text))) : null,
    it.text ? h('p', { class: 'dc-hero-desc', dir: 'auto' }, it.text) : null,
    h('div', { class: 'dc-hero-btns' },
      play ? h('button', { type: 'button', class: 'btn primary dc-hero-btn dc-hero-play', onclick: stop(play.run) }, icon('play'), h('span', null, play.label!)) : null,
      h('button', { type: 'button', class: `btn dc-hero-btn dc-hero-details${play ? '' : ' primary'}`, onclick: stop(it.onClick) }, icon('info'), h('span', null, t('heroDetails'))),
      listBtn));
}

/** The hero. `items` empty: its placeholder (the same box, a quiet pulse). `itemFor` builds a title that is in the rows
 *  but not among the hero's own, so following a card further along a row still shows it. */
export function hero(items: HeroItem[], o: { itemFor?: (key: string) => HeroItem | null } = {}): HTMLElement {
  const track = h('div', { class: 'dc-hero-track' });
  const dots = h('div', { class: 'dc-hero-dots', role: 'tablist', 'aria-label': t('heroDots') });
  const el = h('section', { class: 'dc-hero', 'aria-roledescription': 'carousel', 'aria-label': t('heroLabel') }, track, dots);
  if (!items.length) { el.classList.add('skeleton'); el.setAttribute('aria-busy', 'true'); return el; }
  let at = 0; let timer = 0; let dwell = 0; const why = new Set<string>(); let extra: HTMLElement | null = null; let extraKey = '';
  const slides: HTMLElement[] = [];
  const slideOf = (it: HeroItem, i: number) => {
    const im = chainImg([it.image, ...(it.fallbacks ?? [])], 'hero', { class: 'dc-hero-img', defer: true });
    const s = h('div', { class: 'dc-hero-slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': it.title, 'data-i': String(i), 'data-key': it.key ?? '', style: it.color ? { '--dc-tint': it.color } : undefined, onclick: () => { if (!isPc()) it.onClick(); } },
      im, h('div', { class: 'dc-hero-shade' }), textOf(it));
    return s;
  };
  items.forEach((it, i) => {
    const s = slideOf(it, i); slides.push(s); track.append(s);
    dots.append(h('button', { type: 'button', role: 'tab', class: 'dc-dot' + (i === 0 ? ' on' : ''), 'aria-selected': String(i === 0), 'aria-label': t('heroDotN', { n: i + 1, all: items.length }), onclick: (e: Event) => { e.stopPropagation(); go(i); } }));
  });
  if (items.length < 2) dots.hidden = true;
  // (Only the shown title's picture and its two neighbours' are asked for: the rest wait.)
  const load = (s: HTMLElement | null | undefined) => { const im = s?.querySelector<HTMLImageElement>('img.dc-hero-img[data-src]'); if (im) { im.src = im.dataset.src!; im.removeAttribute('data-src'); } };
  const fadeFor = (s: HTMLElement, it: HeroItem | undefined) => {
    const url = it?.image; const kept = keptFade(url);
    if (kept) { el.style.setProperty('--dc-fade', kept); return; }
    if (it?.color) el.style.setProperty('--dc-fade', it.color); else el.style.removeProperty('--dc-fade');
    if (!url) return;
    // (After the first paint, when the browser is idle: the sampling never holds the page up.)
    const later = (f: () => void) => ((window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback ?? ((g: () => void) => window.setTimeout(g, 120)))(f, { timeout: 1500 });
    later(() => void sampleFade(url).then((c) => { if (c && s.classList.contains('on')) el.style.setProperty('--dc-fade', c); }));
  };
  const itemAt = (i: number) => (i < 0 ? xItem : items[i]); let xItem: HeroItem | undefined;
  const mark = () => {
    const cur = at < 0 ? extra : slides[at];
    for (const s of [...slides, ...(extra ? [extra] : [])]) { const on = s === cur; s.classList.toggle('on', on); s.setAttribute('aria-hidden', String(!on)); s.inert = !on && isPc(); }
    [...dots.children].forEach((d, k) => { d.classList.toggle('on', k === at); d.setAttribute('aria-selected', String(k === at)); });
    if (cur) { load(cur); if (at >= 0) { load(slides[(at + 1) % slides.length]); load(slides[(at - 1 + slides.length) % slides.length]); } fadeFor(cur, itemAt(at)); }
    el.dataset.at = String(at);
  };
  const rtl = () => getComputedStyle(el).direction === 'rtl';
  let scrolling = false;
  const go = (i: number) => {
    at = ((i % items.length) + items.length) % items.length;
    if (!isPc()) { const left = (rtl() ? -1 : 1) * at * track.clientWidth; if (Math.abs(track.scrollLeft - left) > 1) { scrolling = true; window.setTimeout(() => { scrolling = false; }, 900); track.scrollTo({ left, behavior: reduced() ? 'auto' : 'smooth' }); } }
    mark(); arm();
  };
  const show = (key: string): boolean => {
    const i = items.findIndex((x) => x.key === key);
    if (i >= 0) { if (i !== at) go(i); return true; }
    if (!isPc() || !o.itemFor) return false;
    if (at < 0 && extraKey === key) return true;
    const it = o.itemFor(key); if (!it) return false;
    const s = slideOf(it, -1); s.classList.add('dc-hero-extra'); extra?.remove(); extra = s; extraKey = key; xItem = it; track.append(s);
    at = -1; mark(); arm(); return true;
  };
  // (The clock: one turn of 8 s, armed again after every change; none while the user is on the hero or its rows, the
  // window is hidden, the hero is not in the page, motion is to be reduced, or there is one title.)
  const arm = () => {
    window.clearTimeout(timer); timer = 0;
    if (!el.isConnected || document.hidden || why.size || reduced() || items.length < 2) { el.dataset.clock = 'stopped'; return; }
    el.dataset.clock = 'running';
    timer = window.setTimeout(() => { timer = 0; if (!el.isConnected) { el.dataset.clock = 'stopped'; return; } go(at < 0 ? 0 : at + 1); }, HERO_EVERY);
  };
  const pause = (w: string, on: boolean) => { const had = why.size; if (on) why.add(w); else why.delete(w); if (!!had !== !!why.size || !on) arm(); el.dataset.paused = why.size ? [...why].join(' ') : ''; };
  track.addEventListener('scroll', () => { if (isPc() || scrolling) return; const w = track.clientWidth || 1; const i = Math.round(Math.abs(track.scrollLeft) / w); if (i !== at && i < items.length) { at = i; mark(); arm(); } }, { passive: true });
  // (The turn's own scroll is not a swipe; it ends with its scroll, or when a finger takes over.)
  track.addEventListener('scrollend', () => { scrolling = false; });
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') pause('pointer', true); });
  el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') pause('pointer', false); });
  el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { scrolling = false; pause('touch', true); } }, { passive: true });
  const up = (e: PointerEvent) => { if (e.pointerType !== 'mouse') pause('touch', false); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('focusin', () => pause('focus', true));
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget as Node | null)) pause('focus', false); });
  // (A row that feeds the hero: the card under the pointer, or focused, shown after a short rest; the clock waits while
  // the user is in that row. The row's listeners are added once and act on whichever hero now feeds from it.)
  const want = (k: string) => { window.clearTimeout(dwell); if (!k || !isPc()) return; dwell = window.setTimeout(() => { if (el.isConnected) show(k); }, HERO_DWELL); };
  const leave = () => window.clearTimeout(dwell);
  const follow = (row: HTMLElement) => { fed.set(row, el); wireFollow(row); };
  const api: HeroApi & { sync: () => void; want: (k: string) => void; leave: () => void } = { go, show, at: () => at, count: () => items.length, pause, paused: () => why.size > 0, follow, sync: () => arm(), want, leave };
  apis.set(el, api); register(el);
  mark();
  // (It is put into the page just after this returns: the clock starts then.)
  requestAnimationFrame(() => arm());
  return el;
}
