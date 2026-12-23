// What the Anime screens show while the catalogue is slow, busy or away. One rule for every list: the last good answer
// of that list is painted at once when there is one (a small quiet «refreshing» mark; anime/listCache.ts) and replaced
// when the new one comes; the mirror's answer stands in when nothing is kept and AniList is held or slow (anilist.ts
// hybrid). A rate limit is silent while anything is on screen: no countdown, no message — the list is asked again by
// itself once the pause is over. With nothing to show, a failed list is asked again by itself 5 s and 15 s after it was
// first asked: the first failure says nothing; the second is said, in plain words, with «Try again», while the last
// re-ask is waited for. A spinner alone never stays for good.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';
import { skeletonGrid } from '../ui/cards';
import { moreWaits as waits, type MoreWaits } from '../ui/pagedGrid';
import * as al from '../anilist';
import { cached, keep, fresh, warmed, ready } from '../anime/listCache';

/** Why a request failed, in plain words (the catalogue's own message when it is none of the usual faults). */
export function reasonOf(e: unknown): string {
  switch (al.faultKind(e)) {
    case 'offline': return t('animeNetOffline');
    case 'timeout': return t('animeNetTimeout');
    case 'cut': return t('animeNetCut');
    case 'busy': return t('animeNetBusy');
    case 'server': return t('animeNetServer');
    case 'bad': return t('animeNetBad');
    case 'cancelled': return t('animeNetCancelled');
    // (AniList's own words are English and meant for programmers — «Max query complexity…» —: said in the user's language.)
    default: { const own = (e as { own?: number })?.own; if (own !== undefined) return t(own === 404 ? 'animeNetGone' : 'animeNetRefused'); const m = String((e as Error)?.message ?? e ?? '').trim(); return m && m !== 'cancelled' ? m : t('animeNetBad'); }
  }
}

/** The failure of a plain request (TV's catalogue, an add-on: «HTTP 503», «timeout») told apart as AniList's are, so that it
 *  is said in the same words. */
export function plainFault(e: unknown): unknown {
  const m = String((e as Error)?.message ?? e); if (al.faultKind(e)) return e;
  // (An answer with a status came over the network, whatever the system says of it.)
  const kind: al.FaultKind | undefined = /^HTTP 429|too many requests/i.test(m) ? 'busy' : /^HTTP 5/.test(m) ? 'server' : /^HTTP |JSON|unexpected token/i.test(m) ? 'bad' : navigator.onLine === false ? 'offline' : /time(d)?[\s_-]?out|abort/i.test(m) ? 'timeout' : /fetch|network|load failed|connect/i.test(m) ? 'cut' : undefined;
  return kind ? Object.assign(new Error(m), { kind }) : e;
}

/** Waits that can all be stopped at once (leaving the tab): `next()` stops the previous request of the screen and gives
 *  the signal of the new one. */
export function scope(): { next: () => AbortSignal; stop: () => void } {
  let c = new AbortController();
  return { next: () => { c.abort(); c = new AbortController(); return c.signal; }, stop: () => { c.abort(); c = new AbortController(); } };
}

/** The failure of a list that has nothing else to show: why, and a «Try again» button. */
export function failBlock(e: unknown, retry: () => void): HTMLElement {
  return h('div', { class: 'empty net-fail' }, icon(al.faultKind(e) === 'offline' ? 'wifi' : 'alert'), h('p', { dir: 'auto' }, reasonOf(e)), h('button', { type: 'button', class: 'btn tonal net-btn', onclick: retry }, icon('refresh'), t('animeNetRetry')));
}
const spinner = (): HTMLElement => skeletonGrid();
/** Placeholders alone stay at most this long: a list still waited for — AniList held for a minute, a request that never
 *  ends — then says so, with «Try again»; the request goes on, and its answer takes the message's place when it comes. */
export const SLOW_MS = 15000;
/** Why nothing has come yet (see SLOW_MS): AniList holds us — its pause, or its minute that is used up —, or it is slow. */
export const slowFault = (held = false): Error => Object.assign(new Error('slow'), { kind: held || al.heldFor() > 0 ? 'busy' : 'timeout' });
/** A failed list with nothing on screen is asked again by itself at these times after it was first asked. */
export const REASK = [5000, 15000];
/** The wait before the n-th re-ask (0, 1) of a list first asked at `t0` — never before a pause is over —, or null
 *  after the last, or for a fault no re-ask mends (offline: asked when back online; a bad answer). */
export function reaskIn(n: number, t0: number, e: unknown): number | null {
  const at = REASK[n]; const k = al.faultKind(e); if (at === undefined || k === 'offline' || k === 'bad' || (e as { own?: number })?.own === 404) return null;
  return Math.max(al.scaled(at) - (Date.now() - t0), k === 'busy' || al.isLimited(e) ? al.heldFor(e) + 400 : 0, al.scaled(300));
}

/** The strip above a list: the quiet «refreshing» mark, the mirror's mark, or the failure kept beside what is shown
 *  (with Try again). Hidden when there is nothing to say. (Tools 0.26.7) The refreshing mark is a thin line laid over
 *  the top edge of the list — it takes no room, so nothing moves — and only after REFRESH_DELAY, so a quick refresh
 *  shows nothing at all; its words are for screen readers only. «Could not refresh» is said once per list until it
 *  succeeds again (`key`), not each time the tab is opened. */
export interface Notice { el: HTMLElement; refreshing(): void; mirror(): void; failed(e: unknown, partial: boolean, retry: () => void, key?: string, words?: string): void; plain(e: unknown, retry: () => void): void; clear(): void }
export const REFRESH_DELAY = 1500;
const told = new Set<string>();
// (A list whose refresh just failed is not asked again on every return to its tab: a minute's pause first.)
const failedAt = new Map<string, number>();
const backoff = (key: string): void => { failedAt.set(key, Date.now()); };
/** Whether a kept list is shown without asking: new enough, or its refresh failed a moment ago. */
export const restFor = (key: string): boolean => fresh(key) || (cached(key) !== null && Date.now() - (failedAt.get(key) ?? -1e12) < 60000);
/** The list of this name refreshed fine: its next failure is said again. */
export const refreshedOk = (key?: string): void => { if (key) { told.delete(key); failedAt.delete(key); } };
export function notice(): Notice {
  const el = h('div', { class: 'net-note', role: 'status', hidden: true });
  let tm = 0; const stopWait = () => { if (tm) { window.clearTimeout(tm); tm = 0; } };
  const set = (cls: string, text: string, ...acts: HTMLElement[]) => { stopWait(); el.hidden = false; el.className = `net-note ${cls}`; el.removeAttribute('aria-label'); el.setAttribute('role', 'status'); el.replaceChildren(cls.startsWith('busy') ? h('span', { class: 'mini-spinner' }) : icon(cls === 'bad' ? 'alert' : 'refresh'), h('span', { class: 'net-text', dir: 'auto' }, text), ...acts); };
  const btn = (label: string, on: () => void, ic: string) => h('button', { type: 'button', class: 'btn tonal net-btn', onclick: on }, icon(ic), label);
  const bar = () => { tm = 0; el.hidden = false; el.className = 'net-note net-bar'; el.setAttribute('role', 'progressbar'); el.setAttribute('aria-label', t('animeNetRefreshing')); el.replaceChildren(h('i')); el.parentElement?.classList.add('net-host'); };
  return {
    el,
    refreshing: () => { if (tm || el.classList.contains('net-bar')) return; if (!el.hidden && !el.classList.contains('net-bar')) return; tm = window.setTimeout(bar, REFRESH_DELAY); },
    mirror: () => { stopWait(); el.hidden = false; el.setAttribute('role', 'status'); el.removeAttribute('aria-label'); el.className = 'net-note quiet mirror'; el.replaceChildren(h('span', { class: 'net-badge' }, t('animeNetMirrorBadge')), h('span', { class: 'net-text', dir: 'auto' }, t('animeNetMirror'))); },
    failed: (e, partial, retry, key, words) => { if (key) backoff(key); if (key && told.has(key)) { stopWait(); el.hidden = true; el.replaceChildren(); return; } if (key) told.add(key); set('bad', `${partial ? t('animeNetPartial') : words ?? t('animeNetKept')} ${reasonOf(e)}`, btn(t('animeNetRetry'), () => { if (key) told.delete(key); retry(); }, 'refresh')); },
    plain: (e, retry) => set('bad', reasonOf(e), btn(t('animeNetRetry'), retry, 'refresh')),
    clear: () => { stopWait(); el.hidden = true; el.replaceChildren(); },
  };
}

/** The «more» button of an AniList list (ui/pagedGrid.ts): a page AniList held or that timed out is asked again by itself
 *  after the pause, three times. */
export const moreWaits = (more: HTMLButtonElement): MoreWaits => waits(more, { reason: reasonOf, wait: (e, n) => {
  const k = al.faultKind(e); if (n >= 3 || k === 'bad' || k === 'offline') return null;
  return Math.max(al.scaled(2000 * (n + 1)), k === 'busy' || al.isLimited(e) ? al.heldFor(e) + 400 : 0);
} });

export interface LoadOpts<T> {
  /** The list's place: filled with the strip and the content. */
  host: HTMLElement;
  /** Stops the request and every wait of it when aborted (see scope()). */
  signal: AbortSignal;
  /** Still the list wanted (the tab's and the reload's own tokens). */
  live?: () => boolean;
  /** The name the last good answer is kept under; none: nothing is kept. */
  key?: string;
  /** The request. `part` paints what is already there (a first page) while the rest is asked for. */
  ask: (net: al.Net, part: (v: T) => void) => Promise<T>;
  /** Draws the answer into the box (it may throw: the list is then taken as failed, not blank). */
  show: (v: T, box: HTMLElement) => void;
  /** An answer with nothing in it is not kept. */
  empty?: (v: T) => boolean;
  /** For a part of a page, where a grid of posters and a big notice would be out of place: its own placeholder, its own
   *  failure (with the class «net-fail»), its own words for «the last one we have». */
  look?: { wait?: () => HTMLElement; fail?: (e: unknown, retry: () => void) => HTMLElement; kept?: string };
  /** (Internal) the mirror's answer on screen, drawn in place of the kept list when the list is asked again (and merged
   *  under AniList's answer). */
  seed?: T;
  /** (Internal) what is on screen, drawn again with the quiet mark when the list is asked again after a pause. */
  held?: T;
  /** (Internal) the re-asks made by themselves, and when the list was first asked. */
  tries?: number; t0?: number;
}
// (Each host keeps its strip and its box across loads: a retry, a refresh or a wait asks again for the same list into
// what is already painted — kept on screen, updated in place — instead of a placeholder in its stead.)
const slots = new WeakMap<HTMLElement, { note: Notice; box: HTMLElement; key?: string; shown: boolean; ctl?: AbortController }>();
/** Runs the request into the host. Returns nothing: the caller's signal is the way to stop it. */
export function netLoad<T>(o: LoadOpts<T>): void {
  // (The kept lists read into memory first — a moment, once a session —: the kept one is then painted in one go.)
  const holder = o.look?.wait ?? spinner; const failure = o.look?.fail ?? failBlock;
  if (!warmed()) { if (!o.host.firstElementChild) o.host.replaceChildren(holder()); void ready().then(() => { if (!o.signal.aborted && (o.live?.() ?? true)) netLoad(o); }); return; }
  let slot = slots.get(o.host);
  if (!slot || slot.box.parentElement !== o.host) { slot = { note: notice(), box: h('div', { class: 'net-box' }), shown: false }; o.host.replaceChildren(slot.note.el, slot.box); slots.set(o.host, slot); }
  const same = slot.shown && o.key !== undefined && slot.key === o.key; const sl = slot;
  sl.key = o.key; if (!same) sl.shown = false; if (!same || !sl.note.el.classList.contains('net-bar')) sl.note.clear();
  const { note, box } = sl;
  const t0 = o.t0 ?? Date.now(); const ctl = new AbortController(); sl.ctl?.abort(); sl.ctl = ctl;
  const live = (): boolean => !o.signal.aborted && sl.ctl === ctl && (o.live?.() ?? true);
  let done = false; let painted = false; let kept = false; let last: T | undefined;
  const timers: number[] = [];
  const onAbort = () => { ctl.abort(); for (const x of timers) window.clearTimeout(x); }; o.signal.addEventListener('abort', onAbort);
  const stop = () => { done = true; o.signal.removeEventListener('abort', onAbort); window.removeEventListener('offline', onOffline); window.removeEventListener('online', onOnline); };
  const again = (x: Partial<LoadOpts<T>> = {}) => { stop(); ctl.abort(); netLoad({ ...o, seed: undefined, held: undefined, tries: undefined, t0: undefined, ...x }); };
  const later = (ms: number, f: () => void) => { const tm = window.setTimeout(() => { if (live()) f(); }, ms); timers.push(tm); o.signal.addEventListener('abort', () => window.clearTimeout(tm), { once: true }); };
  const pauseLeft = (e?: unknown): number => al.heldFor(e); let waits = false;   // (its own request still waits in the queue)
  const draw = (v: T): boolean => { try { o.show(v, box); painted = true; sl.shown = true; last = v; return true; } catch { return false; } };
  const fail = (e: unknown) => {
    if (done) return; stop(); if (!live()) return;
    if (al.faultKind(e) === 'cancelled') return;
    const busy = al.faultKind(e) === 'busy' || al.isLimited(e);
    // (Something on screen and AniList only asked to slow down: nothing said; asked again once the pause is over.)
    if (painted && busy) { note.refreshing(); later(Math.max(al.scaled(1500), pauseLeft(e) + 400), () => again({ held: last })); return; }
    // (Offline: the list is asked for again by itself once the phone is back online.)
    const whenOnline = () => { if (al.faultKind(e) !== 'offline') return; window.addEventListener('online', onOnline); o.signal.addEventListener('abort', () => window.removeEventListener('online', onOnline), { once: true }); };
    if (painted) { note.failed(e, !kept, () => again(), o.key, o.look?.kept); whenOnline(); return; }
    // (Nothing to show: asked again by itself at 5 s — nothing said before — and at 15 s, the failure said meanwhile.)
    const n = o.tries ?? 0; const wait = reaskIn(n, t0, e);
    if (wait !== null && n === 0) { later(wait, () => again({ tries: 1, t0 })); return; }
    sl.shown = false; box.replaceChildren(failure(e, () => again()));
    if (wait !== null) later(wait, () => again({ tries: n + 1, t0 }));
    whenOnline();
  };
  function onOnline() { if (live()) again(); }
  function onOffline() { if (done || !live()) return; fail(Object.assign(new Error('offline'), { kind: 'offline' as al.FaultKind })); ctl.abort(); }
  window.addEventListener('offline', onOffline);

  const had = o.seed !== undefined ? { v: o.seed } : o.held !== undefined ? { v: o.held } : o.key ? cached<T>(o.key) : null;
  // (A list fetched a short while ago: shown as it is, nothing asked, nothing said — coming back to a tab.)
  if (o.key && o.seed === undefined && o.held === undefined && had && restFor(o.key) && draw(had.v)) { stop(); return; }
  if (had && draw(had.v)) { kept = o.seed === undefined; if (o.seed === undefined) note.refreshing(); else note.mirror(); } else if (same) painted = true; else if (!o.tries || !box.querySelector(':scope > .net-fail')) box.replaceChildren(holder());
  if (!painted) later(Math.max(al.scaled(300), al.scaled(SLOW_MS) - (Date.now() - t0)), () => { if (!done && !painted && !box.querySelector(':scope > .net-fail')) box.replaceChildren(failure(slowFault(waits), () => again())); });
  let source: 'anilist' | 'mirror' = 'anilist';
  const net: al.HybridNet = { signal: ctl.signal, have: kept, mirrorSeed: o.seed, onSource: (s) => { source = s; if (s === 'mirror' && painted && !done) note.mirror(); },
    onKept: () => { kept = true; if (!done && live() && painted) note.refreshing(); },
    onWait: (n) => { waits = n > 0; if (!done && live() && painted && n > 0) note.refreshing(); } };
  let first = true;
  o.ask(net, (v) => { if (done || !live()) return; if (draw(v) && first) { first = false; if (!kept) note.clear(); } }).then((v) => {
    if (done) return; if (!live()) { stop(); return; }
    if (!draw(v)) { fail(Object.assign(new Error('bad'), { kind: 'bad' as al.FaultKind })); return; }
    stop(); note.clear();
    // (The mirror's answer: shown, marked, not kept; AniList asked again by itself once it is free.)
    if (source === 'mirror') { note.mirror(); later(pauseLeft() > 0 ? pauseLeft() + 400 : 30000, () => again({ seed: v })); return; }
    if (o.key && !o.empty?.(v)) keep(o.key, v);
    refreshedOk(o.key);
  }, fail);
}
