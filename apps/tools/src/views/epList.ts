// The episode lists' shared tools (an anime's page, a series' page): the search box, the oldest/newest order, the hidden
// episodes kept on the device, the spoiler mask from the settings, each episode's watched share and when, and the list
// opened at the next episode. Loaded with those pages only (their chunks), never at start.
import { h, icon, iconButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { hiddenKeys, withHidden, spoilerMaskFor, agoUnit, progressMap, type SpoilerMask, type EpProgress, type Mem } from '../tv/epLogic';

/* ---------- hidden episodes ---------- */
const HIDDEN_KEY = 'kt.hiddenEps.v1';
const hiddenList = (): string[] => { try { const x = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]'); return Array.isArray(x) ? x.filter((k): k is string => typeof k === 'string') : []; } catch { return []; } };
/** A show's hidden episodes as «season:episode» (an anime's are season 1). */
export const hiddenOf = (show: string): Set<string> => hiddenKeys(hiddenList(), show);
export function setHidden(show: string, season: number, ep: number, on: boolean): void {
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(withHidden(hiddenList(), show, season, ep, on))); } catch { /* full */ }
}

/* ---------- order ---------- */
export type EpSort = 'oldest' | 'newest';
export const epSort = (): EpSort => (getSettings().epSort === 'newest' ? 'newest' : 'oldest');

/* ---------- search ---------- */
/** The search box (number or title) — in the page's direction, not the text's, so its padding stays clear of the count
 *  and the clear button on an Arabic screen: the input kept across the page's redraws so typing is never interrupted; the
 *  count of matches and a clear button beside it while something is typed. */
export function searchBox(onQuery: (q: string) => void): { el: HTMLElement; input: HTMLInputElement; setCount: (n: number | null) => void; value: () => string } {
  let timer = 0;
  const input = h('input', { type: 'search', class: 'search-input ep-search-in', enterkeyhint: 'search', placeholder: t('epSearchPh'), 'aria-label': t('epSearchPh'),
    oninput: () => { window.clearTimeout(timer); timer = window.setTimeout(() => fire(), 150); },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; fire(); } } }) as HTMLInputElement;
  const count = h('span', { class: 'ep-search-n src', role: 'status' });
  const clear = iconButton('close', t('epSearchClear'), () => { input.value = ''; fire(); input.focus(); });
  const el = h('div', { class: 'ep-search' }, icon('search'), input, count, clear);
  const fire = () => { el.classList.toggle('has', !!input.value.trim()); const at = input.selectionStart; const had = document.activeElement === input; onQuery(input.value); if (had && document.activeElement !== input) { input.focus(); try { input.setSelectionRange(at, at); } catch { /* none */ } } };
  el.hidden = true; // (behind the list's search button: views/titleHead.ts)
  return { el, input, value: () => input.value, setCount: (n) => { count.textContent = n === null ? '' : t('psFound', { n: localDigits(n) }); } };
}

/* ---------- spoilers ---------- */
/** The mask of one episode from the «Hide spoilers» settings (pictures, titles and descriptions on unless turned off). */
export function maskOf(watched: boolean, nextUp: boolean): SpoilerMask {
  const s = getSettings(); const p = s.spoilerParts ?? {};
  return spoilerMaskFor({ on: !!s.animeHideSpoilers, thumb: p.thumb !== false, title: p.title !== false, desc: p.desc !== false, skipNext: !!p.skipNext }, { watched, nextUp });
}
/** A row's classes for its mask; a tap on its blurred picture (or a hover on a computer) shows it. */
export function maskRow(row: HTMLElement, m: SpoilerMask): void {
  if (!m.thumb && !m.title && !m.desc) return;
  row.classList.add('spoil'); if (m.thumb) row.classList.add('spoil-thumb'); if (m.title) row.classList.add('spoil-title');
  const pic = row.querySelector<HTMLElement>('.ep-pic');
  if (pic) pic.addEventListener('click', (e) => { if (row.classList.contains('revealed')) return; e.stopPropagation(); row.classList.add('revealed'); }, true);
}
/** A text masked (an episode's description in its sheet): blurred, shown on a tap. */
export function maskText(el: HTMLElement, on: boolean): HTMLElement {
  if (!on) return el;
  el.classList.add('spoil-text'); el.setAttribute('role', 'button'); el.tabIndex = 0; el.title = t('spoilerTapReveal');
  const show = (e: Event) => { if (!el.classList.contains('spoil-text')) return; e.stopPropagation(); el.classList.remove('spoil-text'); el.removeAttribute('role'); el.removeAttribute('title'); };
  el.addEventListener('click', show, true); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') show(e); });
  return el;
}

/* ---------- watched progress ---------- */
/** How long ago, in words. */
export function agoText(at: number, now = Date.now()): string {
  const a = agoUnit(now - at); return t(a.unit === 'min' ? 'followMinutesAgo' : a.unit === 'h' ? 'followHoursAgo' : 'followDaysAgo', { n: localDigits(a.n) });
}
/** The player's memories of a show's episodes: an anime's by its AniList id (keys «n»), a series' by its tt id («s:e»). */
export async function progressOf(by: { anilistId: number } | { imdbId: string }): Promise<Map<string, EpProgress>> {
  const P = await import('../player/prefs');
  return progressMap(Object.values(P.memories()) as Mem[], (m) => m.episode === undefined ? null
    : 'anilistId' in by ? (m.anilistId === by.anilistId ? String(m.episode) : null)
      : m.imdbId === by.imdbId && m.season !== undefined ? `${m.season}:${m.episode}` : null);
}
/** How much of a film was watched (0–1), by its tt id. */
export async function shareOf(imdbId: string): Promise<number> {
  const P = await import('../player/prefs'); const m = (Object.values(P.memories()) as Mem[]).filter((x) => x.imdbId === imdbId && x.episode === undefined).sort((a, b) => b.at - a.at)[0];
  const r = m?.duration && !m.watched ? m.pos / m.duration : 0; return r > 0.02 && r < 0.93 ? r : 0;
}
/** The words of an episode's progress for its row: «Watched 3 d ago», or «40% watched · 2 h ago»; '' for none. */
export function progressWords(p: EpProgress | undefined, seenAt: number | undefined, seen: boolean): string {
  if (seen || p?.watched) { const at = Math.max(seenAt ?? 0, p?.watched ? p.at : 0); return at ? t('epWatchedAgo', { ago: agoText(at) }) : ''; }
  if (p && p.ratio > 0.01) return `${t('epPctWatched', { pct: localDigits(Math.round(p.ratio * 100)) })} · ${agoText(p.at)}`;
  return '';
}
/** The thin bar at the foot of an episode's picture: how much of it was watched (none when nothing or all of it). */
export function watchBar(pic: HTMLElement, p: EpProgress | undefined, seen: boolean): void {
  if (!p || seen || p.watched || p.ratio <= 0.01) return;
  pic.append(h('span', { class: 'ep-watch', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.round(p.ratio * 100)}%` } })));
}

/** Draws a title's page anew (`change`) with its episode rows as high as they were: a phone lays out only the rows near
 *  the screen (styles/motion.css) and takes a new row out of sight for its usual height, so the page would jump under the
 *  reader by the difference at every late answer. */
export function keepHeights(body: HTMLElement, change: () => void): void {
  const rowsOf = (): HTMLElement[] => [...body.querySelectorAll<HTMLElement>('.ep-row')]; const key = (r: HTMLElement): string => r.dataset.se ?? r.dataset.ep ?? '';
  const old = rowsOf(); if (!old.length || document.documentElement.classList.contains('pc')) { change(); return; }
  const cs = getComputedStyle(old[old.length - 1]); const pad = [cs.paddingTop, cs.paddingBottom, cs.borderTopWidth, cs.borderBottomWidth].reduce((a, x) => a + (parseFloat(x) || 0), 0);
  // (The row at the top of the screen stays where it is too: with its cards replaced the browser has nothing left to hold
  // on to, and each redraw — a download's step, a video starting — moved the page up by a little more than a row.)
  const sc = scroller(old[0]); const top = !sc || sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top; const y0 = sc?.scrollTop ?? 0;
  const seen = y0 > 0 ? old.find((r) => { const b = r.getBoundingClientRect(); return b.bottom > top && b.top < innerHeight; }) : undefined; const held = seen && { key: key(seen), y: seen.getBoundingClientRect().top };
  const was = new Map(old.map((r) => [key(r), r.offsetHeight - pad])); change();
  for (const r of rowsOf()) { const hh = was.get(key(r)); if (hh && hh > 0) r.style.setProperty('contain-intrinsic-height', `auto ${hh}px`); }
  const now = held && rowsOf().find((r) => key(r) === held.key); if (!sc || !now) return;
  const off = now.getBoundingClientRect().top - held.y; if (Math.abs(off) > 1) sc.scrollTop += off;
}

/* ---------- opened at the next episode (off until it is turned on: the head's button says which one is next) ---------- */
/** The nearest scrolling box of an element. */
const scroller = (el: HTMLElement): HTMLElement | null => { for (let x = el.parentElement; x; x = x.parentElement) { const o = getComputedStyle(x).overflowY; if ((o === 'auto' || o === 'scroll') && x.scrollHeight > x.clientHeight) return x; } return document.scrollingElement as HTMLElement | null; };
/** Scrolls a page's list to one row once, the first time it is drawn — not when the reader has already scrolled — and
 *  keeps it there a few seconds while pictures and late data move the rows, until the reader touches the page. */
export function autoScroller(root: HTMLElement): { go: (sel: string | null) => void; again: () => void; dispose: () => void } {
  let done = false; let hold: { sel: string; until: number } | null = null;
  const release = () => { hold = null; };
  const evs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  for (const e of evs) root.addEventListener(e, release, { passive: true, capture: true });
  const align = () => { if (!hold) return; if (performance.now() > hold.until) { hold = null; return; } const row = root.querySelector<HTMLElement>(hold.sel); if (!row) return; const sc = scroller(row); if (!sc) return;
    const r = row.getBoundingClientRect(); const box = sc === document.scrollingElement ? { top: 0, height: innerHeight } : sc.getBoundingClientRect(); const off = r.top + r.height / 2 - (box.top + box.height / 2); if (Math.abs(off) > 2) sc.scrollTop += off; };
  return {
    go: (sel) => {
      // (A card about where the series was left, at the top — views/recap.ts —: the page stays there.)
      if (done || getSettings().epAutoScroll !== true || root.querySelector('.rcp-slot.due')) return; if (!sel) return; done = true;
      requestAnimationFrame(() => { const row = root.querySelector<HTMLElement>(sel); const sc = row && scroller(row); if (!row || !sc || sc.scrollTop > 240) return; hold = { sel, until: performance.now() + 4000 }; align(); requestAnimationFrame(align); }); // (again once the rows now near the screen have their real height)
    },
    again: () => { if (hold) requestAnimationFrame(align); },
    dispose: () => { hold = null; for (const e of evs) root.removeEventListener(e, release, { capture: true }); },
  };
}
