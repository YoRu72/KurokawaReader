// One search for the whole app: its places and what is inside them, every setting (opened at its row), the downloads,
// the titles kept and watched, the files of the phone; then the same words carried over to a section's own search. What
// is on the device is there as one types; nothing is asked of the internet. Opened from «All places», from the bar's
// held Search, from a section's bar where it has no search of its own, and from the app's held icon.
import { h, icon, iconButton } from '../ui/dom';
import { t, getLang, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { navigate, openAt, replaceAddress, sectionOf } from '../router';
import { openBrowser } from '../browser';
import { navPlacesAll } from '../ui/navPlaces';
import { placesIn, placeLabel, loadVolumes } from '../ui/placeEnv';
import { historyChips, remember } from '../ui/searchHistory';
import { lockedPlaces } from '../library/parentalGate';
import { activeProfile } from '../library/profiles';
import { ktPlugin } from '../native';
import { getEngine, displayName } from '../engine';
import type { Task } from '../engine/types';
import { historyEntries } from './libraryHistory';
import { placeEnv } from '../ui/placeEnv';
import { pickBest, type Findable } from './findRank';
import type { SettingRow } from './findSettings';

const RECENT = 'everywhere'; const FEW = 5;
/** (The app's own browser opens over the app: it has no page to go to.) */
const goTo = (id: string, path: string): void => (id === 'browser' ? openBrowser() : openAt(id, path));
interface Find extends Findable { ic: string; small?: string; pic?: string; go: () => void }
type FileHit = { name: string; path: string; dir: boolean };
/** Each section's own search: its id, its address with the words. */
const OWN: [id: string, path: string][] = [['anime', '/anime?tab=search&q='], ['tv', '/tv?tab=search&q='], ['manga', '/manga/search?q='], ['search', '/search?q='], ['subs', '/subs?q=']];

/** Where the words can be carried over to. */
function ownSearches(q: string, places: ReturnType<typeof navPlacesAll>): Find[] {
  // (Both parts are kept apart, so the row cannot tell its direction from them: said by the page's.)
  const mark = document.documentElement.dir === 'rtl' ? '\u200f' : '\u200e';
  return OWN.flatMap(([id, path]) => { const p = places.find((x) => x[0] === id); return p ? [{ label: mark + t('findIn', { place: `\u2068${t(p[2] as 'navDownloads')}\u2069`, q: `\u2068${q}\u2069` }), ic: p[1], go: () => navigate(path + encodeURIComponent(q)) }] : []; });
}

export function findView(asked = ''): HTMLElement & { dispose?: () => void } {
  let gone = false; let q = asked.trim(); let settings: SettingRow[] = []; let files: FileHit[] = []; let looking = false; let seq = 0; let timer = 0; let tasks: Task[] = [];
  const locked = new Set(lockedPlaces(activeProfile().id)); const places = navPlacesAll(getSettings()).filter((p) => !locked.has(p[0])); const has = (id: string) => places.some((p) => p[0] === id);
  const input = h('input', { type: 'search', class: 'find-input', dir: asked ? 'auto' : null, placeholder: t('findHint'), 'aria-label': t('findTitle'), enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false', value: asked }) as HTMLInputElement;
  const clear = iconButton('close', t('findClear'), () => { input.value = ''; typed(); input.focus(); }); clear.classList.add('find-clear');
  const list = h('div', { class: 'find-list' });
  const body = h('div', { class: 'body find-body' }, list);
  const root = h('div', { class: 'view find-view' }, h('header', { class: 'topbar find-bar' }, iconButton('back', t('back'), () => void import('../ui/backnav').then((m) => m.leavePlace())), h('label', { class: 'find-field' }, icon('search'), input, clear)), body) as HTMLElement & { dispose?: () => void };

  const row = (x: Find): HTMLElement => h('button', { type: 'button', class: 'lk-row find-row', onclick: () => { if (q) remember(RECENT, q); x.go(); } },
    x.pic ? h('img', { class: 'find-pic', src: x.pic, alt: '', loading: 'lazy', onerror: (e: Event) => (e.currentTarget as HTMLElement).replaceWith(icon(x.ic)) }) : icon(x.ic),
    h('span', { class: 'grow' }, h('b', null, h('bdi', null, x.label)), x.small ? h('small', null, h('bdi', null, x.small)) : null), h('span', { class: 'lk-go' }, icon('chevronRight')));
  const group = (name: string, xs: Find[]): HTMLElement[] => (xs.length ? [h('h3', { class: 'find-head' }, name), h('div', { class: 'lk-card kt-join' }, ...xs.map(row))] : []);

  const placeFinds = (): Find[] => places.flatMap(([id, ic, key, path]) => {
    const name = t(key as 'navDownloads'); const inner = placesIn(id).filter((x) => !x.key.startsWith('q:') && x.path !== path && x.key !== 'home');
    return [{ label: name, ic, go: () => goTo(id, path) }, ...inner.map((x) => ({ label: placeLabel(x), more: name, small: name, ic: x.icon, go: () => openAt(id, x.path) }))];
  });
  const downloads = (): Find[] => (has('downloads') ? tasks.map((x) => ({ label: displayName(x), small: t('navDownloads'), ic: 'download', go: () => navigate(`/task/${encodeURIComponent(x.id)}`) })) : []);
  // (The reader's lists, watchlist, collections and manga: read a moment after the page is there.)
  let kept: Find[] = []; void import('../library/titleIndex').then((m) => m.keptTitles()).then((xs) => { kept = xs.map((x) => ({ label: x.label, more: x.words, small: x.sub, pic: x.image, ic: x.icon, go: x.run })); if (!gone && q) draw(); }).catch(() => undefined);
  const watched = (): Find[] => historyEntries().filter((e) => e.name && has(e.kind)).map((e) => ({ label: e.name, small: [t(e.kind === 'anime' ? 'navAnime' : 'navTv'), e.episode !== undefined ? t('episodeN', { n: localDigits(e.episode) }) : ''].filter(Boolean).join(' · '), pic: e.poster ?? e.cover, ic: 'history', go: () => navigate(e.kind === 'anime' ? `/anime/${e.id}` : `/tv/${e.type}/${encodeURIComponent(e.id)}${e.season !== undefined ? `?s=${e.season}` : ''}`) }));
  // (Only what the page holds is built, once a visit; the words are looked for in it as they are typed.)
  let local: { places: Find[]; downloads: Find[]; watched: Find[] } | null = null;
  const all = () => (local ??= { places: placeFinds(), downloads: downloads(), watched: watched() });

  // (A keyboard's shortcuts are settings too, a row each: after the others.)
  const setFinds = (): Find[] => { const of = (keys: boolean) => pickBest(q, settings.filter((s) => (s.sec === 'shortcuts') === keys).map((s): Find => ({ label: s.label, more: s.more, small: s.where, ic: 'settings', go: () => void import('./findSettings').then((m) => m.openSetting(s)) })), 6); return [...of(false), ...of(true)].slice(0, 6); };

  const draw = () => {
    if (gone) return; clear.hidden = !input.value;
    if (!q) {
      list.replaceChildren(...[historyChips(RECENT, (w) => { input.value = w; typed(); })].filter((x): x is HTMLElement => !!x),
        h('div', { class: 'tiles nav-places' }, ...places.map(([id, ic, key, path]) => h('button', { type: 'button', class: 'tile', onclick: () => goTo(id, path) }, h('span', { class: 'tile-ic' }, icon(ic)), h('span', { class: 'tile-name' }, t(key as 'navDownloads'))))));
      return;
    }
    const a = all(); const inKept = pickBest(q, kept, FEW); const names = new Set(inKept.map((x) => x.label));
    const found = [
      ...group(t('findPlaces'), pickBest(q, a.places, FEW)),
      ...group(t('navDownloads'), pickBest(q, a.downloads, FEW).map((x) => ({ ...x, small: undefined }))),
      ...group(t('animeLibrary'), inKept),
      ...group(t('findWatched'), pickBest(q, a.watched, FEW).filter((x) => !names.has(x.label))),
      ...group(t('navSettings'), setFinds()),
      ...group(t('navFiles'), pickBest(q, files.map((f) => ({ label: f.name, f })), 6).map(({ f }): Find => { const cut = f.path.lastIndexOf('/'); return { label: f.name, small: f.path.slice(0, cut).replace(/^\/storage\/emulated\/0/, '') || undefined, ic: f.dir ? 'folder' : 'file', go: () => navigate(f.dir ? `/files?p=${encodeURIComponent(f.path)}` : `/files?p=${encodeURIComponent(f.path.slice(0, cut))}&f=${encodeURIComponent(f.name)}`) }; })),
    ];
    const own = group(t('findElsewhere'), ownSearches(q, places));
    list.replaceChildren(...(found.length ? found : [h('p', { class: 'find-none', role: 'status' }, t('findNone'))]), ...(looking ? [h('p', { class: 'find-wait', role: 'status' }, h('span', { class: 'spinner small' }), t('findFiles'))] : []), ...own);
  };
  // (Every storage, one after another; the words changed or the page left: the search under way is stopped, not left to walk the card.)
  type Files = { filesSearch?(o: { id: string; path: string; q: string; limit: number }): Promise<{ entries?: FileHit[] }>; filesSearchStop?(o: { id: string }): Promise<unknown> };
  const plug = ktPlugin() as unknown as Files | null; const stopFiles = () => { clearTimeout(timer); seq++; if (looking) void plug?.filesSearchStop?.({ id: 'whole' })?.catch(() => undefined); looking = false; };
  const askFiles = () => {
    stopFiles(); const my = seq; const old = () => gone || my !== seq; files = [];
    if (!has('files') || q.length < 3 || !plug?.filesSearch) return;
    looking = true; const words = q;
    timer = window.setTimeout(() => void loadVolumes().then(async () => {
      for (const v of placeEnv().volumes ?? []) {
        if (old()) return; const r = await plug.filesSearch!({ id: 'whole', path: v.path, q: words, limit: 200 }).catch(() => null); if (old()) return;
        const got = (r?.entries ?? []).filter((x) => x && typeof x.path === 'string' && typeof x.name === 'string'); if (got.length) { files = [...files, ...got]; draw(); }
      }
    }).catch(() => undefined).then(() => { if (old()) return; looking = false; draw(); }), 300);
  };
  let readSet = false;
  const readSettings = () => { if (readSet) return; readSet = true; const put = (r: SettingRow[]) => { settings = r; if (!gone && q) draw(); }; void import('./findSettings').then((m) => { const k = `${getLang()}|${getSettings().addons.join()}`; if (k !== builtFor) { m.dropSettingRows(); builtFor = k; } return m.settingRows(put); }).then(put).catch(() => undefined); };
  const typed = () => { if (input.value) input.dir = 'auto'; else input.removeAttribute('dir'); q = input.value.trim(); replaceAddress(q ? `/find?q=${encodeURIComponent(q)}` : '/find'); body.scrollTop = 0; askFiles(); if (q) readSettings(); draw(); };
  input.addEventListener('input', typed);
  input.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (q) remember(RECENT, q); input.blur(); });
  // (Escape empties it, then leaves: Back does the leaving, ui/backnav.ts.)
  const vols = loadVolumes(); void vols.then(() => { local = null; if (!gone && q) draw(); });
  const heard = (l: Task[]) => { tasks = l.filter((x) => x.meta?.kind !== 'trailer'); if (local) local.downloads = downloads(); }; const off = getEngine().onChange(heard); void getEngine().list().then((l) => { if (gone) return; heard(l); if (q) draw(); }).catch(() => undefined);
  if (q) { askFiles(); readSettings(); } draw();
  requestAnimationFrame(() => { if (!gone && !asked && sectionOf(location.hash.slice(1)) === 'find') input.focus(); });
  root.dispose = () => { stopFiles(); gone = true; off(); };
  return root;
}
let builtFor = '';
