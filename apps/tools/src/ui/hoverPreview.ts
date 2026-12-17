// A computer's hover preview of a title card (Harbor's hover preview): the pointer rests on a card for 450 ms and
// a panel opens over it — the wide picture, the title, a line of facts (year, genre, length, rating), three lines of
// the synopsis, the part already watched with its bar, and «Resume S1 E3» / «Details» with the watchlist beside them.
// What the panel shows is looked for from 150 ms on (the catalogue's or AniList's answer, kept by them; the picture
// decoded first), and the panel waits up to 250 ms more for it. Moving to another card while it is open moves the panel
// there (after 90 ms); leaving both card and panel closes it after 100 ms. Never on a phone or a touch screen, never
// while a sheet or a menu is open, never with a button held; off in Settings › Appearance («Card previews»).
// Loaded on the first hover only (views/libraryUi.ts withMenu).
import { h, icon } from './dom';
import { putPlate } from './discover';
import { t, localDigits, countMinutes, countEpisodes } from '../i18n';
import { getSettings } from '../settings';
import type { ColItem } from '../library/collections';

export const DWELL_MS = 450, FETCH_INTENT_MS = 150, DATA_GRACE_MS = 250, LEAVE_GRACE_MS = 100, MORPH_SETTLE_MS = 90;
const OPEN_MS = 260, CLOSE_MS = 140, GUTTER_PX = 20, TOPBAR_INSET_PX = 88, NAV_CLEAR_PX = 64, PANEL_W = 368;
const BAR_MIN_FRACTION = 0.04, FRESH_FRACTION = 0.95, CLICK_SHIELD_MS = 220;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

export type PreviewItem = Omit<ColItem, 'added'>;
export interface Resume { season?: number; episode?: number; fraction: number; leftMin: number }
/** listed: on the watchlist (TV), on the AniList list (an anime: planning: still in Planning, so it can come off). */
export interface PreviewData { art?: string; facts: string[]; synopsis: string | null; resume: Resume | null; listed: boolean; planning?: number }
interface Rect { left: number; top: number; width: number; height: number }

/* ---------- where the panel goes (Harbor's placePanel, «over»: centred on the card, kept in the window) ---------- */
export function placePanel(rect: Rect, w: number, hgt: number, vw: number, vh: number, topInset = TOPBAR_INSET_PX): { left: number; top: number; originX: number; originY: number } {
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2; const edge = Math.max(GUTTER_PX, NAV_CLEAR_PX);
  const left = Math.round(Math.max(edge, Math.min(cx - w / 2, vw - w - edge)));
  const maxTop = vh - hgt - GUTTER_PX;
  const top = Math.round(maxTop < topInset ? Math.max(GUTTER_PX, maxTop) : Math.max(topInset, Math.min(cy - hgt / 2, maxTop)));
  return { left, top, originX: Math.round(cx - left), originY: Math.round(cy - top) };
}

/* ---------- the part watched (the player's memory: player/prefs.ts) ---------- */
type Mem = { pos: number; duration: number; watched?: boolean; at: number; anilistId?: number; imdbId?: string; season?: number; episode?: number };
/** The latest video of this title left part-way (not just begun, not near its end). */
export function resumeOf(item: PreviewItem, history: Mem[]): Resume | null {
  const mine = history.filter((m) => (item.kind === 'anime' ? m.anilistId === Number(item.id) : m.imdbId === item.id)).sort((a, b) => b.at - a.at)[0];
  if (!mine || mine.watched || !(mine.duration > 0)) return null;
  const fraction = Math.min(1, mine.pos / mine.duration);
  if (fraction < BAR_MIN_FRACTION || fraction >= FRESH_FRACTION) return null;
  return { season: mine.season, episode: mine.episode, fraction, leftMin: Math.max(1, Math.round((mine.duration - mine.pos) / 60)) };
}

/* ---------- what the panel shows, gathered (Harbor's assemblePreviewData) ---------- */
interface Assembly { final: () => boolean; data: () => PreviewData; onFinal: (f: () => void) => void; cancel: () => void }
const primed = new Set<string>();
function prime(url: string): Promise<boolean> {
  if (primed.has(url)) return Promise.resolve(true);
  const img = new Image(); img.decoding = 'async'; img.src = url;
  return img.decode().then(() => { primed.add(url); return true; }, () => false);
}
const seasonsText = (n: number) => (n === 1 ? t('hpSeason1') : t('hpSeasons', { n: localDigits(n) }));
function assemble(item: PreviewItem): Assembly {
  let cancelled = false, done = false; const cbs: (() => void)[] = [];
  const d: PreviewData = { art: undefined, facts: [], synopsis: null, resume: null, listed: false };
  const settle = () => { if (cancelled || done) return; done = true; for (const f of cbs.splice(0)) f(); };
  void (async () => {
    const { history } = await import('../player/prefs'); d.resume = resumeOf(item, history());
    let art: string | undefined; const facts: (string | undefined)[] = [];
    if (item.kind === 'anime') {
      const al = await import('../anilist'); const a = await al.media(Number(item.id)).catch(() => null);
      if (a) { d.listed = !!a.entry; if (a.entry?.status === 'PLANNING' && a.entry.id) d.planning = a.entry.id; art = a.banner ?? a.cover; d.synopsis = a.description?.trim() || null; facts.push(a.seasonYear ? localDigits(a.seasonYear) : undefined, a.genres[0], a.episodes ? countEpisodes(a.episodes) : undefined, a.score ? `★ ${localDigits((a.score / 10).toFixed(1))}` : undefined); }
    } else {
      d.listed = (await import('../tv/library')).inWatchlist(item.id);
      const cm = await import('../tv/cinemeta'); const m = await cm.meta(item.type ?? 'series', item.id).catch(() => null);
      if (m) {
        art = m.background ?? m.poster; d.synopsis = m.description?.trim() || null;
        const seasons = new Set((m.videos ?? []).filter((v) => v.season >= 1).map((v) => v.season)).size;
        facts.push(m.year ?? m.releaseInfo, m.genres?.[0], m.type === 'series' ? (seasons ? seasonsText(seasons) : undefined) : m.runtime?.trim() || undefined, m.imdbRating ? `★ ${localDigits(m.imdbRating)}` : undefined);
      }
    }
    if (!art) art = item.poster;
    d.facts = facts.filter((x): x is string => !!x);
    if (art && !cancelled && await prime(art)) d.art = art;
    settle();
  })().catch(settle);
  return { final: () => done, data: () => d, onFinal: (f) => { if (done) f(); else cbs.push(f); }, cancel: () => { cancelled = true; cbs.length = 0; } };
}

/* ---------- the store: pending (dwell), open, moving to another card ---------- */
interface Card { item: PreviewItem; el: HTMLElement }
let pending: (Card & { a: Assembly | null; timers: number[] }) | null = null;
let open: (Card & { a: Assembly; at: number }) | null = null;
let morph: (Card & { timers: number[] }) | null = null;
let inAnchor = false, inPanel = false, grace = 0;
let frame: HTMLElement | null = null;

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion'); } catch { return false; } };
/** Whether a preview may open now. */
export function gatesPass(): boolean {
  const html = document.documentElement;
  let fine = false; try { fine = matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { /* old */ }
  return getSettings().hoverPreview !== false && html.classList.contains('pc') && fine && document.visibilityState === 'visible' && !document.querySelector('.sheet, .menu-pop, .lib-menu');
}
const clearAll = (ts: number[]) => { for (const x of ts) window.clearTimeout(x); ts.length = 0; };
function clearPending(): void { if (!pending) return; clearAll(pending.timers); pending.a?.cancel(); pending = null; }
function clearMorph(): void { if (!morph) return; clearAll(morph.timers); morph = null; }

/** The pointer came onto a card. */
export function hoverEnter(el: HTMLElement, item: PreviewItem, buttons = 0): void {
  if (buttons !== 0 || !gatesPass()) return;
  listen(true);
  if (open) {
    if (el === open.el) { inAnchor = true; union(); return; }
    if (morph?.el === el) return;
    clearMorph(); window.clearTimeout(grace); grace = 0;
    const m: NonNullable<typeof morph> = { item, el, timers: [] }; morph = m;
    m.timers.push(window.setTimeout(() => commitMorph(m), MORPH_SETTLE_MS)); return;
  }
  if (pending?.el === el) return;
  clearPending();
  const p: NonNullable<typeof pending> = { item, el, a: null, timers: [] }; pending = p;
  p.timers.push(window.setTimeout(() => { if (pending === p && !p.a) p.a = assemble(item); }, FETCH_INTENT_MS));
  p.timers.push(window.setTimeout(() => commit(p), DWELL_MS));
}
/** The pointer left a card. */
export function hoverLeave(el: HTMLElement): void {
  if (pending?.el === el) clearPending();
  if (morph?.el === el) { clearMorph(); union(); }
  if (open?.el === el) { inAnchor = false; union(); }
  if (!pending && !open) listen(false);
}
function commit(p: NonNullable<typeof pending>): void {
  if (pending !== p) return;
  if (!gatesPass()) { clearPending(); return; }
  if (!p.a) p.a = assemble(p.item);
  const a = p.a; if (a.final()) { doOpen(p); return; }
  p.timers.push(window.setTimeout(() => doOpen(p), DATA_GRACE_MS)); a.onFinal(() => { if (pending === p) doOpen(p); });
}
function doOpen(p: NonNullable<typeof pending>): void {
  if (pending !== p || !p.a) return;
  if (!gatesPass() || !p.el.isConnected) { clearPending(); return; }
  const r = p.el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) { clearPending(); return; }
  clearAll(p.timers); pending = null;
  open = { item: p.item, el: p.el, a: p.a, at: performance.now() }; inAnchor = true; inPanel = false;
  draw(true);
}
function commitMorph(m: NonNullable<typeof morph>): void {
  if (morph !== m || !open) return;
  if (!gatesPass() || !m.el.isConnected) { clearMorph(); union(); return; }
  const a = assemble(m.item);
  const fin = () => {
    if (morph !== m || !open) return; clearAll(m.timers); morph = null;
    if (!m.el.isConnected) { union(); return; }
    open.a.cancel(); open = { item: m.item, el: m.el, a, at: performance.now() }; inAnchor = true; draw(false);
  };
  if (a.final()) fin(); else { m.timers.push(window.setTimeout(fin, DATA_GRACE_MS)); a.onFinal(fin); }
}
/** Card or panel under the pointer keeps it open; neither — closed after a moment. */
function union(): void {
  if (!open) return;
  if (inAnchor || inPanel || morph) { window.clearTimeout(grace); grace = 0; return; }
  if (!grace) grace = window.setTimeout(() => { grace = 0; closePreview('soft'); }, LEAVE_GRACE_MS);
}
/** The panel closed (soft: it shrinks a little as it fades; hard: a quick fade). */
export function closePreview(mode: 'soft' | 'hard' = 'hard'): void {
  clearPending(); clearMorph(); window.clearTimeout(grace); grace = 0; inAnchor = inPanel = false;
  open?.a.cancel(); open = null; listen(false);
  const f = frame; frame = null; if (!f) return;
  f.style.pointerEvents = 'none';
  if (reduced() || !f.animate) { f.remove(); return; }
  const an = f.animate(mode === 'soft' ? [{ opacity: 1, transform: f.style.transform }, { opacity: 0, transform: `${f.style.transform} scale(0.975)` }] : [{ opacity: 1 }, { opacity: 0 }], { duration: mode === 'soft' ? CLOSE_MS : 90, easing: 'linear', fill: 'forwards' });
  an.onfinish = () => f.remove(); window.setTimeout(() => f.remove(), CLOSE_MS + 60);
}

/* ---------- dismissal: a scroll, a press elsewhere, Escape, the page hidden or changed ---------- */
let listening = false;
const onDown = (e: Event) => { if (frame && e.target instanceof Node && frame.contains(e.target)) return; closePreview('hard'); };
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { e.stopPropagation(); closePreview('hard'); } };
const onAway = () => closePreview('hard');
const onWheel = () => { if (open || pending || morph) closePreview('hard'); };
// (Only a scroll that moves the card: a carousel turning by itself elsewhere on the page leaves the panel be.)
const onScroll = (e: Event) => { const el = open?.el ?? pending?.el ?? morph?.el; const at = e.target; if (!el || at === document || (at instanceof Node && at.contains(el))) onWheel(); };
function listen(on: boolean): void {
  if (on === listening) return; listening = on;
  const f = on ? 'addEventListener' : 'removeEventListener';
  window[f]('pointerdown', onDown, true); window[f]('keydown', onKey as EventListener, true); window[f]('wheel', onWheel, { passive: true } as AddEventListenerOptions);
  // (A rail or the page scrolled by keys or its bar, and a resized window, too — Harbor's dismiss listeners.)
  document[f]('scroll', onScroll, true); window[f]('resize', onAway);
  window[f]('hashchange', onAway); window[f]('blur', onAway); document[f]('visibilitychange', onAway);
}

/* ---------- the panel ---------- */
function body(o: NonNullable<typeof open>): HTMLElement {
  const d = o.a.data(); const it = o.item; const r = d.resume;
  const verb = r ? (r.season !== undefined && r.episode !== undefined ? t('hpResumeSE', { s: localDigits(r.season), e: localDigits(r.episode) }) : r.episode !== undefined ? t('hpResumeE', { e: localDigits(r.episode) }) : t('hpResume')) : t('details');
  const crown = h('div', { class: 'hp-crown' + (d.art ? '' : ' plate') },
    d.art ? h('img', { src: d.art, alt: '', decoding: 'async' }) : null, h('span', { class: 'hp-shade' }),
    h('b', { class: 'hp-title', dir: 'auto' }, it.name),
    r ? h('span', { class: 'hp-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(r.fraction * 100)) }, h('i', { style: { width: `${(r.fraction * 100).toFixed(1)}%` } })) : null);
  if (!d.art) putPlate(crown, `${it.kind}:${it.id}`);
  const stop = (e: Event) => e.stopPropagation();
  const listBtn = (): HTMLElement | null => {
    if (r) return h('button', { type: 'button', class: 'hp-link hp-details', onpointerdown: stop, onclick: (e: Event) => { e.stopPropagation(); go(false); } }, t('details'));
    // (Harbor's watchlist toggle: shows whether the title is on the list; an anime past Planning stays as it is.)
    const on = d.listed; const fixed = on && it.kind === 'anime' && !d.planning;
    return h('button', { type: 'button', class: 'hp-link hp-list' + (on ? ' on' : ''), 'aria-pressed': String(on), disabled: fixed, onpointerdown: stop, onclick: (e: Event) => { e.stopPropagation(); void toggleList(it, d, e.currentTarget as HTMLElement); } }, icon(on ? 'check' : 'plus'), t('hpList'));
  };
  return h('div', { class: 'hp-body' }, crown,
    h('div', { class: 'hp-block' },
      d.facts.length || r ? h('p', { class: 'hp-facts' }, ...[...d.facts, ...(r ? [t('timeLeft', { t: countMinutes(r.leftMin) })] : [])].flatMap((f, k) => (k ? [h('span', { class: 'dot' }, '•'), h('span', { dir: 'auto' }, f)] : [h('span', { dir: 'auto' }, f)]))) : null,
      d.synopsis ? h('p', { class: 'hp-synopsis', dir: 'auto' }, d.synopsis) : null,
      h('div', { class: 'hp-foot' },
        h('button', { type: 'button', class: 'hp-link hp-go' + (r ? ' play' : ''), onpointerdown: stop, onclick: (e: Event) => { e.stopPropagation(); go(!!r); } }, icon(r ? 'play' : 'arrowRight'), verb),
        listBtn())));
}
/** Opening the title (its card's own click), or — resuming a series — its page at that season. */
function go(resume: boolean): void {
  const o = open; if (!o) return; closePreview('hard');
  const r = o.a.data().resume;
  if (resume && r && o.item.kind === 'tv' && o.item.type !== 'movie' && r.season !== undefined) { void import('../router').then((m) => m.navigate(`/tv/series/${encodeURIComponent(o.item.id)}?s=${r.season}`)); return; }
  o.el.click();
}
/** «+ List»: the watchlist (TV and films), AniList's Planning (an anime, with an account), else «Add to collection». */
async function toggleList(it: PreviewItem, d: PreviewData, btn: HTMLElement): Promise<void> {
  const { toast } = await import('./dom');
  const show = (on: boolean) => { d.listed = on; btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on)); btn.querySelector('svg')?.replaceWith(icon(on ? 'check' : 'plus')); };
  if (it.kind === 'tv') { const lib = await import('../tv/library'); const on = lib.toggleWatchlist({ id: it.id, type: it.type ?? 'series', name: it.name, poster: it.poster, year: it.year, imdbRating: it.rating, genres: [] }); toast(on ? t('tvAddedWl') : t('tvRemovedWl')); show(on); return; }
  const al = await import('../anilist');
  if (al.linked()) {
    try {
      if (d.listed) { if (d.planning) { await al.remove(d.planning); d.planning = undefined; toast(t('cmPlanRemoved')); show(false); } return; }
      const r = await al.saveOrQueue(Number(it.id), { status: 'PLANNING', progress: 0, score: 0 }, null); d.planning = r.entry.id; toast(r.sent ? t('apAddedPlanning') : t('cmQueued')); show(true);
    } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
    return;
  }
  closePreview('hard'); (await import('../views/libraryUi')).addToCollectionSheet(it);
}
function draw(fresh: boolean): void {
  const o = open; if (!o) return;
  const panel = h('div', { class: 'hp-panel', role: 'presentation' }, body(o));
  const shieldAt = performance.now();
  panel.addEventListener('pointerenter', () => { inPanel = true; union(); });
  panel.addEventListener('pointerleave', () => { inPanel = false; union(); });
  // (A click on the panel itself opens the title — not one that lands in the first moment, before the pointer moved.)
  let moved = 0; panel.addEventListener('pointermove', (e) => { moved += Math.abs(e.movementX) + Math.abs(e.movementY); });
  panel.addEventListener('click', () => { if (performance.now() - shieldAt < CLICK_SHIELD_MS && moved < 4) return; go(!!o.a.data().resume); });
  panel.addEventListener('contextmenu', (e) => { e.preventDefault(); const el = o.el; closePreview('hard'); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY })); });
  if (!frame || fresh) { frame?.remove(); frame = h('div', { class: 'hp-frame', dir: document.documentElement.dir || 'ltr' }); document.body.append(frame); }
  const f = frame; f.replaceChildren(panel); f.style.width = `${PANEL_W}px`; f.style.visibility = 'hidden';
  const r = o.el.getBoundingClientRect(); const pos = placePanel(r, PANEL_W, Math.round(panel.offsetHeight), innerWidth, innerHeight);
  f.style.transition = !fresh && !reduced() ? `transform 200ms ${EASE}` : '';
  f.style.transform = `translate3d(${pos.left}px, ${pos.top}px, 0)`; f.style.visibility = '';
  panel.style.transformOrigin = `${pos.originX}px ${pos.originY}px`;
  if (!panel.animate) return;
  if (reduced()) { panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'linear', fill: 'backwards' }); return; }
  if (fresh) panel.animate([{ opacity: 0, transform: 'translateY(6px) scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: OPEN_MS, easing: EASE, fill: 'backwards' });
  else panel.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' });
  panel.querySelectorAll<HTMLElement>('.hp-facts, .hp-synopsis, .hp-foot').forEach((x, k) => x.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: (k + 1) * 45, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }));
}
/** (Tests) the open panel's title, or null. */
export const openTitle = (): string | null => open?.item.name ?? null;
