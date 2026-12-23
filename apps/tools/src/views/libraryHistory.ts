// The library's History: every title watched on this profile — what the player remembers (where it stopped) and the
// watched marks (this device's and those a tracking service brought) — one entry a title, newest first
// (library/history.ts mergeHistory). Posters (one a title) or Episodes (wide: the episode, its picture, the time left or
// «Watched»); date groups (Today, This week, This month, each year) or one list; the type chips with their counts;
// the words (a computer: the toolbar's field; a phone: its own field here). A card opens the title where it was left;
// «Remove from history» (its menu; a computer: the button on the card) forgets the player's memory of it, with Undo.
import { h, icon, iconButton } from '../ui/dom';
import { t, localDigits, countMinutes } from '../i18n';
import { navigate } from '../router';
import { emptyPlace } from '../ui/emptyPlace';
import * as cm from '../tv/cinemeta';
import type { TvKind } from '../tv/cinemeta';
import { seen, watchlist } from '../tv/library';
import * as C from '../library/collections';
import { pk } from '../library/profiles';
import { history as memHistory, getPrefs, type VideoMemory } from '../player/prefs';
import { mergeHistory, groupByDate, countByType, filterHist, histPrefs, setHistPrefs, isHidden, type HistEntry, type HistPrefs, type DateGroup } from '../library/history';
import { continueCard } from '../ui/discover';
import { offerUndo } from '../ui/undo';
import { withMenu } from './libraryUi';
import type { FeatSrc } from './libraryHero';

type Card = (m: { id: string; type: TvKind; name: string; poster?: string; year?: string; imdbRating?: string }, extra?: HTMLElement | null) => HTMLElement;
const isPc = (): boolean => document.documentElement.classList.contains('pc');
const MEM = (): string => pk('kt.player.memory');
const NAMES = (): string => pk('kt.lib.histNames');
const readNames = (): Record<string, { name: string; poster?: string }> => { try { return JSON.parse(localStorage.getItem(NAMES()) ?? '{}') ?? {}; } catch { return {}; } };

/** A date group's heading. */
export function groupName(g: Pick<DateGroup<unknown>, 'b' | 'year'>): string {
  return g.b === 'today' ? t('histToday') : g.b === 'week' ? t('histWeek') : g.b === 'month' ? t('histMonth') : g.b === 'year' ? localDigits(String(g.year)) : t('histNoDate');
}
/** The merged history of this profile, the titles taken off it left out. */
export function historyEntries(): HistEntry[] {
  const wl = new Map(watchlist().map((x) => [`tv:${x.id}`, x])); const cols = new Map<string, { name: string; poster?: string }>();
  for (const c of C.collections()) for (const x of c.items) cols.set(`${x.kind}:${x.id}`, x);
  const kept = readNames(); const hidden = histPrefs().hidden;
  return mergeHistory(memHistory(), seen(), { watchedPct: getPrefs().watchedAt || 90, nameOf: (kind, id) => { const k = `${kind}:${id}`; const x = wl.get(k) ?? cols.get(k) ?? kept[k]; return x ? { name: x.name, poster: x.poster } : undefined; } })
    .filter((e) => !isHidden(e, hidden));
}
const hrefOf = (e: HistEntry): string => (e.kind === 'anime' ? `/anime/${e.id}` : `/tv/${e.type}/${encodeURIComponent(e.id)}${e.type === 'series' && e.season !== undefined ? `?s=${e.season}` : ''}`);
const epOf = (e: HistEntry): string => (e.episode !== undefined ? `S${localDigits(e.season ?? 1)} E${localDigits(e.episode)}` : '');
const leftOf = (e: HistEntry): string => (!e.watched && e.durationS > 0 && e.posS > 0 ? t('timeLeft', { t: countMinutes(Math.max(1, Math.round((e.durationS - e.posS) / 60))) }) : '');

/** The History pane drawn into `box`; `draw()` again when the words or the profile's data change. `hero` gets the
 *  titles shown (the featured titles over the library). */
export function historyPane(box: HTMLElement, o: { live: () => boolean; q: () => string; card: Card; hero: (src: FeatSrc[]) => void }): { draw: () => void } {
  const bar = h('div', { class: 'lib-bar hist-bar', role: 'toolbar', 'aria-label': t('libFilters') }); const list = h('div', { class: 'hist-list' });
  // (A phone has no toolbar field: its own here, kept while the pane is open.)
  const qIn = isPc() ? null : h('input', { type: 'search', class: 'search-input hist-q', placeholder: t('histSearchHint'), 'aria-label': t('histSearchHint'), enterkeyhint: 'search', oninput: () => drawList() }) as HTMLInputElement;
  box.replaceChildren(bar, list);
  let all: HistEntry[] = [];
  const words = () => (qIn ? qIn.value : o.q());
  const set = (p: Partial<HistPrefs>) => { setHistPrefs(p); drawBar(); drawList(); };
  const seg = (label: string, opts: [string, string, boolean, () => void][], cls: string) => h('div', { class: 'segmented lib-seg ' + cls, role: 'group', 'aria-label': label }, ...opts.map(([k, l, on, run]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(on), onclick: run }, l)));
  const drawBar = () => {
    const p = histPrefs(); const n = countByType(all);
    const chip = (k: HistPrefs['type'], label: string, count: number) => h('button', { type: 'button', class: 'chip hist-type' + (p.type === k ? ' on' : ''), 'data-type': k, 'aria-pressed': String(p.type === k), onclick: () => set({ type: k }) }, h('span', null, label), h('span', { class: 'lib-count' }, localDigits(count)));
    bar.replaceChildren(
      h('div', { class: 'chip-row hist-types', role: 'group', 'aria-label': t('libType') }, chip('all', t('tvAll'), n.all), chip('movie', t('tvFilmsPl'), n.movie), chip('series', t('tvSeriesPl'), n.series)),
      h('div', { class: 'lib-top hist-top' },
        seg(t('histView'), [['posters', t('histPosters'), p.view === 'posters', () => set({ view: 'posters' })], ['episodes', t('histEpisodes'), p.view === 'episodes', () => set({ view: 'episodes' })]], 'hist-view'),
        seg(t('libGrouping'), [['grouped', t('libGrouped'), !p.flat, () => set({ flat: false })], ['flat', t('libOneList'), p.flat, () => set({ flat: true })]], 'hist-flat')),
      ...(qIn ? [qIn] : []));
  };
  const remove = (e: HistEntry) => {
    // (Undo: the player's memories of it and the list of titles taken off, as they were.)
    const was = histPrefs().hidden; let mem: Record<string, VideoMemory> = {}; try { mem = JSON.parse(localStorage.getItem(MEM()) ?? '{}') ?? {}; } catch { /* none */ }
    const kept: Record<string, VideoMemory> = {}; for (const k of e.mems) if (mem[k]) kept[k] = mem[k];
    const go = () => { let m: Record<string, VideoMemory> = {}; try { m = JSON.parse(localStorage.getItem(MEM()) ?? '{}') ?? {}; } catch { /* none */ } for (const k of e.mems) delete m[k]; try { localStorage.setItem(MEM(), JSON.stringify(m)); } catch { /* full */ } setHistPrefs({ hidden: { ...histPrefs().hidden, [e.key]: Math.max(Date.now(), e.date ?? 0) } }); redraw(); };
    go();
    offerUndo(t('histRemoved', { name: `⁨${e.name || e.id}⁩` }), () => { let m: Record<string, VideoMemory> = {}; try { m = JSON.parse(localStorage.getItem(MEM()) ?? '{}') ?? {}; } catch { /* none */ } try { localStorage.setItem(MEM(), JSON.stringify({ ...m, ...kept })); } catch { /* full */ } setHistPrefs({ hidden: was }); redraw(); }, go);
  };
  const menuOf = (e: HistEntry) => [{ icon: 'trash', label: t('histRemove'), danger: true, run: () => remove(e) }];
  const withRemove = (card: HTMLElement, e: HistEntry): HTMLElement => {
    const item = { kind: e.kind, id: e.id, type: e.type, name: e.name || e.id, poster: e.poster };
    withMenu(card, item, () => menuOf(e));
    if (!isPc()) return card;
    // (A computer: the button over the card's corner, shown with the pointer or the focus on it.)
    const rm = iconButton('close', t('histRemove'), (ev) => { ev.stopPropagation(); remove(e); }); rm.classList.add('hist-rm');
    return h('div', { class: 'hist-cell', 'data-key': e.key }, card, rm);
  };
  const posterOf = (e: HistEntry): HTMLElement => {
    const line = [e.watched ? t('libWatched') : leftOf(e), epOf(e)].filter(Boolean).join(' · ');
    const extra = h('span', { class: 'hist-line' + (e.watched ? ' done' : '') }, line);
    const card = e.kind === 'tv' ? o.card({ id: e.id, type: e.type, name: e.name || e.id, poster: e.poster ?? e.cover }, extra)
      : h('button', { type: 'button', class: 'anime-card kc kc-poster', onclick: () => navigate(hrefOf(e)) }, h('span', { class: 'anime-cover kc-pic' }, e.poster ?? e.cover ? h('img', { src: e.poster ?? e.cover, alt: '', loading: 'lazy' }) : icon('film')), h('span', { class: 'anime-text' }, h('span', { class: 'anime-title', dir: 'auto' }, e.name || e.id), extra));
    // (Part watched: the card opens where it was left — the title's page at its season, the player's memory resumes it.)
    if (e.kind === 'tv' && e.type === 'series' && e.season !== undefined) card.addEventListener('click', (ev) => { ev.stopImmediatePropagation(); navigate(hrefOf(e)); }, { capture: true });
    card.dataset.hist = e.key;
    return withRemove(card, e);
  };
  const episodeOf = (e: HistEntry): HTMLElement => {
    const card = continueCard({ key: e.key, image: e.cover ?? e.poster, title: e.name || e.id, line: [epOf(e), e.date ? new Date(e.date).toLocaleDateString() : ''].filter(Boolean).join(' · ') || undefined, chip: e.watched ? undefined : leftOf(e) || undefined, progress: e.progress > 0 ? e.progress : undefined, watched: e.watched, onClick: () => navigate(hrefOf(e)) });
    card.dataset.hist = e.key; card.classList.add('hist-ep');
    return withRemove(card, e);
  };
  const drawList = () => {
    if (!o.live()) return;
    const p = histPrefs(); const shown = filterHist(all, p.type, words());
    o.hero(shown.filter((e) => e.name).map((e) => ({ kind: e.kind, id: e.id, type: e.type, name: e.name, poster: e.poster ?? e.cover, href: hrefOf(e), playLabel: !e.watched && e.progress > 0 ? t('histResume') : undefined })));
    if (!all.length) { const e = emptyPlace('clock', t('histEmpty'), t('histEmptyHint'), ['star', t('tvDiscover'), () => navigate('/tv?tab=discover')]); e.classList.add('hist-empty'); list.replaceChildren(e); return; }
    if (!shown.length) { list.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('history')), h('p', null, t('tvNoMatchFilters')))); return; }
    const groups: { label: string | null; items: HistEntry[] }[] = p.flat ? [{ label: null, items: shown }] : groupByDate(shown, (e) => e.date).map((g) => ({ label: groupName(g), items: g.items }));
    const make = p.view === 'episodes' ? episodeOf : posterOf;
    list.replaceChildren(h('p', { class: 'hist-count small', 'aria-live': 'polite' }, t('histCount', { n: localDigits(shown.length) })),
      ...groups.map((g) => h('section', { class: 'hist-group', 'aria-label': g.label ?? t('libOneList') },
        g.label ? h('h3', { class: 'lib-h hist-h' }, h('span', null, g.label), h('span', { class: 'lib-count' }, localDigits(g.items.length))) : null,
        h('div', { class: p.view === 'episodes' ? 'hist-eps' : 'anime-grid kc-grid hist-grid' }, ...g.items.map(make)))));
  };
  let naming = false;
  /** Titles known only by their watched marks: their names (and posters) from the catalogue, kept for next time. */
  const nameThem = async () => {
    if (naming) return; const want = all.filter((e) => !e.name && e.kind === 'tv').slice(0, 30); if (!want.length) return; naming = true;
    for (const e of want) {
      try { const m = await cm.meta(e.type, e.id); const n = readNames(); n[e.key] = { name: m.name, ...(m.poster ? { poster: m.poster } : {}) }; const ks = Object.keys(n); for (const k of ks.slice(0, Math.max(0, ks.length - 400))) delete n[k]; try { localStorage.setItem(NAMES(), JSON.stringify(n)); } catch { /* full */ } e.name = m.name; e.poster ??= m.poster; }
      catch { /* left as it is */ }
      if (!o.live()) { naming = false; return; }
    }
    naming = false; drawBar(); drawList();
  };
  const redraw = () => { if (!o.live()) return; all = historyEntries(); drawBar(); drawList(); void nameThem(); };
  redraw();
  return { draw: redraw };
}
